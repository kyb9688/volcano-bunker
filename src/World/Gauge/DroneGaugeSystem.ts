import type { GaugeChange, IGaugeSystem } from '../../Core/Contracts/IGaugeSystem.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { Signal } from '../../Core/Events/Signal.ts';
import { evaluateGaugeDrainPerSec } from '../../Core/Formulas/FormulaEvaluator.ts';
import {
  evaluateCoolantHeatClear,
  evaluateCoolantRestore,
  evaluateGaugeAfterDrain,
  evaluateHeatLoadAfterStrike,
  evaluateHeatLoadDecay,
  evaluateTotalDrainPerSec,
} from '../../Core/Formulas/GaugeFormulas.ts';
import type { GaugeFormulaParams } from '../../Data/Configs/ExteriorZonesConfig.ts';

/** 마지막 tickDrain의 수식 내역 (HUD·검증용). */
export interface GaugeDrainBreakdown {
  readonly zoneHeatMultiplier: number;
  readonly coolingResistFactor: number;
  readonly envDrainPerSec: number;
  readonly heatDrainPerSec: number;
  readonly totalDrainPerSec: number;
}

/**
 * 1단계 드론 배터리·과열 게이지 (IGaugeSystem).
 * 매 프레임 활성 구역의 ZoneHeatMultiplier와 열 부하로 원본 수식을 평가해 깎고,
 * 경고(20%) 진입·고갈(0) 순간에 신호와 EventBus 이벤트를 한 번씩 발행한다.
 * MaxGauge는 업그레이드 수식(DroneBatteryMax) 결과를 setMaxGauge로 받는다.
 */
export class DroneGaugeSystem implements IGaugeSystem {
  readonly onGaugeChanged = new Signal<GaugeChange>('GaugeChanged');
  readonly onWarningThresholdEntered = new Signal<void>('GaugeWarningThresholdEntered');
  readonly onGaugeDepleted = new Signal<void>('GaugeDepleted');

  private readonly bus: GameEventBus;
  private readonly p: GaugeFormulaParams;
  private max: number;
  private gauge: number;
  private heatLoad = 0;
  private warned = false;
  private depleted = false;
  private breakdown: GaugeDrainBreakdown = { zoneHeatMultiplier: 1, coolingResistFactor: 0, envDrainPerSec: 0, heatDrainPerSec: 0, totalDrainPerSec: 0 };

  constructor(bus: GameEventBus, params: GaugeFormulaParams, maxGauge: number) {
    this.bus = bus;
    this.p = params;
    this.max = maxGauge;
    this.gauge = maxGauge;
  }

  // ───────────── IGaugeSystem ─────────────

  get maxGauge(): number {
    return this.max;
  }

  get currentGauge(): number {
    return this.gauge;
  }

  get normalizedRatio(): number {
    return this.max > 0 ? this.gauge / this.max : 0;
  }

  get currentHeatLoad(): number {
    return this.heatLoad;
  }

  get isWarningState(): boolean {
    return this.normalizedRatio <= this.p.warningThresholdRatio;
  }

  get isDepleted(): boolean {
    return this.depleted;
  }

  get lastDrain(): GaugeDrainBreakdown {
    return this.breakdown;
  }

  resetToFull(): void {
    this.gauge = this.max;
    this.heatLoad = 0;
    this.warned = false;
    this.depleted = false;
    this.publish();
  }

  tickDrain(deltaTime: number, zoneHeatMultiplier: number, coolingResistFactor: number): void {
    if (deltaTime <= 0 || this.depleted) return;
    const p = this.p;
    // 자연 냉각 먼저, 그다음 열 부하를 반영한 총 소모
    this.heatLoad = evaluateHeatLoadDecay(this.heatLoad, p.heatDecayPerSec, deltaTime);
    const env = evaluateGaugeDrainPerSec(p.baseDrainPerSec, zoneHeatMultiplier, coolingResistFactor);
    const total = evaluateTotalDrainPerSec(env, this.heatLoad, p.baseDrainPerSec, p.heatToDrainMultiplier);
    this.breakdown = { zoneHeatMultiplier, coolingResistFactor, envDrainPerSec: env, heatDrainPerSec: total - env, totalDrainPerSec: total };
    this.setGauge(evaluateGaugeAfterDrain(this.gauge, total, deltaTime));
  }

  /** 치즐 타격 1회마다 (amount = actionHeatCostPerStrike). */
  addActionHeat(amount: number = this.p.actionHeatCostPerStrike): void {
    if (this.depleted) return;
    this.heatLoad = evaluateHeatLoadAfterStrike(this.heatLoad, amount);
    this.publish();
  }

  /**
   * 냉각제 카트리지 효과. restoreOrMitigation = 회복 비율 (기본 coolantRestoreRatio).
   * 게이지가 이미 가득이거나 고갈(강제 회수 중)이면 쓰지 않고 false.
   */
  applyCoolant(restoreOrMitigation: number = this.p.coolantRestoreRatio): boolean {
    if (this.depleted || this.gauge >= this.max) return false;
    const restored = evaluateCoolantRestore(this.gauge, this.max, restoreOrMitigation);
    this.heatLoad -= evaluateCoolantHeatClear(this.heatLoad, this.p.coolantHeatClearRatio);
    this.setGauge(this.gauge + restored);
    return true;
  }

  // ───────────── 추가 ─────────────

  /** 업그레이드로 최대치가 바뀌면 같은 비율을 유지한 채 늘린다. */
  setMaxGauge(maxGauge: number): void {
    if (!(maxGauge > 0)) throw new RangeError(`MaxGauge는 0보다 커야 합니다: ${maxGauge}`);
    const ratio = this.normalizedRatio;
    this.max = maxGauge;
    this.gauge = maxGauge * ratio;
    this.publish();
  }

  /** 디버그: 게이지를 직접 지정 (경고·고갈 신호는 수식 경로와 같이 발행). */
  debugSetGauge(value: number): void {
    this.setGauge(Math.max(0, Math.min(this.max, value)));
  }

  /** 현재 상태를 다시 발행 (HUD가 새로 구독했을 때). */
  announce(): void {
    this.publish();
  }

  private setGauge(value: number): void {
    this.gauge = value;
    const warning = this.isWarningState;
    if (warning && !this.warned) {
      this.warned = true;
      this.onWarningThresholdEntered.emit();
      this.bus.publish('GaugeWarningEntered', { ratio: this.normalizedRatio });
    } else if (!warning) {
      this.warned = false;
    }
    this.publish();
    if (this.gauge <= 0 && !this.depleted) {
      this.depleted = true;
      this.onGaugeDepleted.emit();
      this.bus.publish('GaugeDepleted', { heatLoad: this.heatLoad });
    }
  }

  private publish(): void {
    this.onGaugeChanged.emit({ current: this.gauge, max: this.max });
    this.bus.publish('GaugeState', {
      current: this.gauge,
      max: this.max,
      isWarning: this.isWarningState,
      isDepleted: this.gauge <= 0,
      heatLoadRatio: this.heatLoad / 100,
    });
  }
}
