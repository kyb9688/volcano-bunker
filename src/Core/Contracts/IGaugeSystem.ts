import type { ISignal } from '../Events/Signal.ts';

/** 게이지 경고 기준 비율 (NormalizedRatio <= 0.2). */
export const GAUGE_WARNING_RATIO = 0.2;

export interface GaugeChange {
  readonly current: number;
  readonly max: number;
}

/** 배터리·과열 게이지, 향후 방독·내열 코어의 추상화. */
export interface IGaugeSystem {
  readonly maxGauge: number;
  readonly currentGauge: number;
  readonly normalizedRatio: number;
  readonly currentHeatLoad: number;
  /** normalizedRatio <= GAUGE_WARNING_RATIO */
  readonly isWarningState: boolean;

  resetToFull(): void;
  tickDrain(deltaTime: number, zoneHeatMultiplier: number, coolingResistFactor: number): void;
  addActionHeat(amount: number): void;
  applyCoolant(restoreOrMitigation: number): boolean;

  readonly onGaugeChanged: ISignal<GaugeChange>;
  readonly onWarningThresholdEntered: ISignal<void>;
  readonly onGaugeDepleted: ISignal<void>;
}
