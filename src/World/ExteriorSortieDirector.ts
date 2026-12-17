import type * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GAME_STATE_POLICIES, GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { ProcessedCurrencyType } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { DroneGaugeSystem } from './Gauge/DroneGaugeSystem.ts';
import type { ExosuitPartField } from './Parts/ExosuitPartField.ts';
import type { ReturnFeedOverrides } from './Return/SortieReturnController.ts';
import type { PartScannerSystem } from './Scanner/PartScannerSystem.ts';
import type { ExteriorZoneTracker } from './Terrain/ExteriorZoneTracker.ts';

export interface DirectorAudioSink {
  playLowGaugeBeep(): void;
  playCoolantHiss(): void;
}

export interface ExteriorSortieDirectorOptions {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly config: ExteriorZonesConfig;
  readonly gauge: DroneGaugeSystem;
  readonly zones: ExteriorZoneTracker;
  readonly scanner: PartScannerSystem;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly partField: ExosuitPartField;
  readonly overrides: ReturnFeedOverrides;
  /** 업그레이드 수식 ThermalCooling → CoolingResistFactor. */
  readonly coolingResist: () => number;
  /** 업그레이드 수식 DroneBatteryMax → MaxGauge. */
  readonly maxGauge: () => number;
  readonly setToolEnabled: (enabled: boolean) => void;
  /** 일반(파츠 아닌) 노드를 새 출격마다 되살린다. */
  readonly respawnRegularNodes: () => void;
  readonly audio?: () => DirectorAudioSink | null;
}

/**
 * 외부 출격 한 판의 흐름 지휘자.
 *  - 출격 시작(DRONE_SORTIE_FPV 진입): 게이지 가득·열 부하 0, 일반 노드 재생성, 파츠 필드를 수명 상태와 맞춤, 치즐 사용 허용
 *  - 출격 중(gaugeDrainActive 정책): 드론 z → 구역 → tickDrain(ZoneHeatMultiplier, CoolingResistFactor)
 *  - 경고(≤20%): 주기적 저전력 비프
 *  - 냉각제(C): CoolantCartridge 1개 소모 → applyCoolant, 1.0초 청록 성에
 *  - 스캐너(Q/우클릭)
 */
export class ExteriorSortieDirector {
  private readonly o: ExteriorSortieDirectorOptions;
  private readonly unsubscribers: Array<() => void> = [];
  private frostTimer = 0;
  private beepTimer = 0;

  constructor(options: ExteriorSortieDirectorOptions) {
    this.o = options;
    this.unsubscribers.push(
      options.bus.subscribe('GameStateChanged', (e) => {
        if (e.current === GameState.DRONE_SORTIE_FPV && e.previous === GameState.DRONE_LINK_TRANSITION) this.beginSortie();
        options.setToolEnabled(e.current === GameState.DRONE_SORTIE_FPV);
      }),
      options.bus.subscribe('UpgradeLevelChanged', (e) => {
        if (e.upgradeId === 'DroneBatteryMax') options.gauge.setMaxGauge(options.maxGauge());
      }),
    );
    options.setToolEnabled(options.gsm.current === GameState.DRONE_SORTIE_FPV);
  }

  /** 새 출격 준비. */
  beginSortie(): void {
    const o = this.o;
    o.gauge.setMaxGauge(o.maxGauge());
    o.gauge.resetToFull();
    o.respawnRegularNodes();
    o.partField.syncWithProgress(o.parts);
    o.scanner.reset();
    o.zones.announce();
    this.beepTimer = 0;
  }

  /** 치즐 타격 1회 (onStrikeExecuted). 출격 중에만 열 부하가 쌓인다. */
  onStrike(): void {
    if (this.o.gsm.current === GameState.DRONE_SORTIE_FPV) this.o.gauge.addActionHeat(this.o.config.gaugeFormulaParams.actionHeatCostPerStrike);
  }

  /** C 키: 냉각제 카트리지 사용. 카트리지가 없거나 게이지 가득이면 false. */
  useCoolant(): boolean {
    const o = this.o;
    if (o.gsm.current !== GameState.DRONE_SORTIE_FPV) return false;
    if (o.inventory.currency(ProcessedCurrencyType.CoolantCartridge) <= 0) return false;
    if (o.gauge.currentGauge >= o.gauge.maxGauge) return false;
    const before = o.gauge.currentGauge;
    const heatBefore = o.gauge.currentHeatLoad;
    if (!o.gauge.applyCoolant(o.config.gaugeFormulaParams.coolantRestoreRatio)) return false;
    o.inventory.trySpend([{ currency: ProcessedCurrencyType.CoolantCartridge, amount: 1 }]);
    this.frostTimer = o.config.returnSequence.coolantFrostDurationSec;
    o.audio?.()?.playCoolantHiss();
    o.bus.publish('CoolantUsed', {
      restoredGauge: o.gauge.currentGauge - before,
      clearedHeat: heatBefore - o.gauge.currentHeatLoad,
      cartridgesLeft: o.inventory.currency(ProcessedCurrencyType.CoolantCartridge),
    });
    return true;
  }

  /** Q / 우클릭: 스캔 파동. */
  scan(dronePosition: THREE.Vector3, yawRad = 0): boolean {
    if (this.o.gsm.current !== GameState.DRONE_SORTIE_FPV) return false;
    return this.o.scanner.trigger(dronePosition, yawRad);
  }

  /**
   * 매 프레임. simDt = 시뮬레이션 시간 (히트스톱 동안 0 → 게이지도 멈춘다), realDt = 연출 시간.
   */
  update(simDt: number, realDt: number, timeSec: number, dronePosition: THREE.Vector3): void {
    const o = this.o;
    const zone = o.zones.update(dronePosition.z);
    if (GAME_STATE_POLICIES[o.gsm.current].gaugeDrainActive) {
      o.gauge.tickDrain(simDt, zone.zoneHeatMultiplier, o.coolingResist());
      if (o.gauge.isWarningState && !o.gauge.isDepleted) {
        this.beepTimer -= realDt;
        if (this.beepTimer <= 0) {
          o.audio?.()?.playLowGaugeBeep();
          this.beepTimer = o.config.returnSequence.lowGaugeBeepIntervalSec;
        }
      } else {
        this.beepTimer = 0;
      }
    }
    // 냉각제 성에: 1.0초 동안 테두리부터 얼었다가 녹는다
    if (this.frostTimer > 0) {
      this.frostTimer = Math.max(0, this.frostTimer - realDt);
      const u = this.frostTimer / o.config.returnSequence.coolantFrostDurationSec;
      o.overrides.frost = Math.sin(Math.PI * Math.min(1, u * 1.25)) * Math.min(1, u * 3);
    } else {
      o.overrides.frost = 0;
    }
    o.scanner.update(timeSec, dronePosition);
  }

  get frostRemaining(): number {
    return this.frostTimer;
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
  }
}
