/**
 * Step 4 생존 게이지 원본 수식 (순수 함수, 상태 없음).
 *   EnvDrainPerSec   = BaseDrainPerSec × ZoneHeatMultiplier / (1 + CoolingResistFactor)   ← evaluateGaugeDrainPerSec
 *   타격 1회         : HeatLoad ← min(100, HeatLoad + ActionHeatCostPerStrike)
 *   매 프레임 냉각   : HeatLoad ← max(0, HeatLoad − HeatDecayPerSec · dt)
 *   TotalDrainPerSec = EnvDrainPerSec + (HeatLoad / 100) × BaseDrainPerSec × HeatToDrainMultiplier
 *   Gauge(t + dt)    = max(0, Gauge(t) − TotalDrainPerSec · dt)
 *   냉각제           : Gauge += MaxGauge × coolantRestoreRatio (상한 MaxGauge), HeatLoad −= HeatLoad × coolantHeatClearRatio
 */

/** 열 부하 상한 (백분율 척도). */
export const MAX_HEAT_LOAD = 100;

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`${name}는 유한한 숫자여야 합니다: ${value}`);
}

export function evaluateHeatLoadAfterStrike(heatLoad: number, actionHeatCostPerStrike: number): number {
  assertFinite('heatLoad', heatLoad);
  assertFinite('actionHeatCostPerStrike', actionHeatCostPerStrike);
  return Math.min(MAX_HEAT_LOAD, heatLoad + actionHeatCostPerStrike);
}

export function evaluateHeatLoadDecay(heatLoad: number, heatDecayPerSec: number, dt: number): number {
  assertFinite('heatLoad', heatLoad);
  return Math.max(0, heatLoad - heatDecayPerSec * dt);
}

export function evaluateTotalDrainPerSec(
  envDrainPerSec: number,
  heatLoad: number,
  baseDrainPerSec: number,
  heatToDrainMultiplier: number,
): number {
  assertFinite('envDrainPerSec', envDrainPerSec);
  assertFinite('heatLoad', heatLoad);
  return envDrainPerSec + (heatLoad / MAX_HEAT_LOAD) * baseDrainPerSec * heatToDrainMultiplier;
}

export function evaluateGaugeAfterDrain(gauge: number, totalDrainPerSec: number, dt: number): number {
  assertFinite('gauge', gauge);
  return Math.max(0, gauge - totalDrainPerSec * dt);
}

/** 냉각제 1개로 회복되는 게이지 양 (상한까지만). */
export function evaluateCoolantRestore(currentGauge: number, maxGauge: number, coolantRestoreRatio: number): number {
  return Math.max(0, Math.min(maxGauge, currentGauge + maxGauge * coolantRestoreRatio) - currentGauge);
}

/** 냉각제 1개로 즉시 제거되는 열 부하. */
export function evaluateCoolantHeatClear(heatLoad: number, coolantHeatClearRatio: number): number {
  return heatLoad * coolantHeatClearRatio;
}

/** 현재 상태 그대로라면 게이지가 0이 될 때까지 남은 초 (열 부하 냉각은 무시한 보수적 추정). */
export function evaluateSecondsToDepletion(gauge: number, totalDrainPerSec: number): number {
  return totalDrainPerSec > 0 ? gauge / totalDrainPerSec : Infinity;
}
