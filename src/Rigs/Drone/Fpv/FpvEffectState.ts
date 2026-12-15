import type { GameEventBus } from '../../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../../Core/Events/Signal.ts';
import { dampScalar } from '../../../Core/Formulas/Damping.ts';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';

/** 게이지 표시 상태 (HUD 색·문구). 비율만으로 결정되는 순수 함수. */
export interface GaugeVisualState {
  readonly ratio: number;
  readonly isWarning: boolean;
  readonly color: string;
}

export function gaugeVisualState(current: number, max: number, warningRatio: number): GaugeVisualState {
  const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0;
  const isWarning = ratio <= warningRatio;
  return {
    ratio,
    isWarning,
    color: isWarning ? VolcanicPaletteTokens.HeatDangerOrange.hex.min : VolcanicPaletteTokens.RestorationCyan.hex.min,
  };
}

/**
 * 열기 구역 배율 → 열기 연출 강도 (0~1).
 *   intensity = clamp((heat − 1) / (maxHeat − 1), 0, 1)
 * 배율 1.0(외곽)은 0, 가장 뜨거운 구역(1-C, 2.5)은 1.
 */
export function heatIntensityFromMultiplier(heatMultiplier: number, maxHeatMultiplier: number): number {
  if (maxHeatMultiplier <= 1) return heatMultiplier > 1 ? 1 : 0;
  return Math.max(0, Math.min(1, (heatMultiplier - 1) / (maxHeatMultiplier - 1)));
}

/**
 * FPV 후처리 유니폼의 목표값과 현재값 (WebGL 없이 검증 가능한 순수 상태).
 * EventBus(GaugeState, ZoneHeatChanged)만 구독하고, 목표값으로 effectResponseLambda만큼 서서히 다가간다.
 */
export class FpvEffectState {
  heat = 0;
  warning = 0;
  heatTarget = 0;
  warningTarget = 0;
  pulse = 0;

  private readonly fpv: DroneRigConfig['fpv'];
  private readonly warningRatio: number;
  private readonly maxHeatMultiplier: number;
  private readonly unsubscribers: Unsubscribe[] = [];

  constructor(bus: GameEventBus, config: DroneRigConfig, maxHeatMultiplier: number) {
    this.fpv = config.fpv;
    this.warningRatio = config.gaugeWarningRatio;
    this.maxHeatMultiplier = maxHeatMultiplier;
    this.unsubscribers.push(
      bus.subscribe('GaugeState', (e) => {
        this.warningTarget = e.isDepleted || gaugeVisualState(e.current, e.max, this.warningRatio).isWarning ? 1 : 0;
      }),
      bus.subscribe('ZoneHeatChanged', (e) => {
        this.heatTarget = heatIntensityFromMultiplier(e.heatMultiplier, this.maxHeatMultiplier);
      }),
    );
  }

  update(dt: number, timeSec: number): void {
    const lambda = this.fpv.effectResponseLambda;
    this.heat = dampScalar(this.heat, this.heatTarget, lambda, dt);
    this.warning = dampScalar(this.warning, this.warningTarget, lambda, dt);
    this.pulse = 0.5 + 0.5 * Math.sin(2 * Math.PI * this.fpv.warningPulseHz * timeSec);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
  }
}
