/**
 * 원본 수식 런타임 계산기. 사전 계산 테이블을 쓰지 않고 Base/Factor 파라미터로 매번 계산한다.
 * 잘못된 입력(유한하지 않은 수, 1 미만 레벨 등)은 조용히 넘기지 않고 RangeError를 던진다.
 */

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`${name}은(는) 유한한 숫자여야 합니다: ${value}`);
}

function assertLevel(level: number): void {
  if (!Number.isInteger(level) || level < 1) throw new RangeError(`level은 1 이상의 정수여야 합니다: ${level}`);
}

/**
 * UpgradeCost(lv) = Round(baseCost * growthRate^(lv - 1))
 * Round는 JS Math.round(0.5는 위로 올림)를 쓴다.
 */
export function evaluateExponentialCost(baseCost: number, growthRate: number, level: number): number {
  assertFinite('baseCost', baseCost);
  assertFinite('growthRate', growthRate);
  assertLevel(level);
  if (growthRate <= 0) throw new RangeError(`growthRate는 0보다 커야 합니다: ${growthRate}`);
  return Math.round(baseCost * Math.pow(growthRate, level - 1));
}

/** Value(lv) = baseValue * (1 + factorPerLevel * (lv - 1)) */
export function evaluateLinearMultiplier(baseValue: number, factorPerLevel: number, level: number): number {
  assertFinite('baseValue', baseValue);
  assertFinite('factorPerLevel', factorPerLevel);
  assertLevel(level);
  return baseValue * (1 + factorPerLevel * (level - 1));
}

/**
 * 수정사항 #2: 주기 기반 속도 수식.
 * CycleDuration(lv) = baseCycleDurationSec / (1 + factorPerLevel * (lv - 1)),
 * Rate(lv) = 1 / CycleDuration(lv) = (1 / baseCycleDurationSec) * (1 + factorPerLevel * (lv - 1)).
 */
export function evaluateCycleDuration(baseCycleDurationSec: number, factorPerLevel: number, level: number): number {
  assertFinite('baseCycleDurationSec', baseCycleDurationSec);
  assertFinite('factorPerLevel', factorPerLevel);
  assertLevel(level);
  if (baseCycleDurationSec <= 0) throw new RangeError(`baseCycleDurationSec는 0보다 커야 합니다: ${baseCycleDurationSec}`);
  return baseCycleDurationSec / (1 + factorPerLevel * (level - 1));
}

/** Rate(lv) = 1 / CycleDuration(lv) (초당 횟수). */
export function evaluateCycleRate(baseCycleDurationSec: number, factorPerLevel: number, level: number): number {
  return 1 / evaluateCycleDuration(baseCycleDurationSec, factorPerLevel, level);
}

/** Value(lv) = baseValue + stepPerLevel * (lv - 1) */
export function evaluateAdditiveStep(baseValue: number, stepPerLevel: number, level: number): number {
  assertFinite('baseValue', baseValue);
  assertFinite('stepPerLevel', stepPerLevel);
  assertLevel(level);
  return baseValue + stepPerLevel * (level - 1);
}

/** EffectiveDrainPerSec = baseDrainPerSec * zoneHeatMultiplier / (1 + coolingResistFactor) */
export function evaluateGaugeDrainPerSec(
  baseDrainPerSec: number,
  zoneHeatMultiplier: number,
  coolingResistFactor: number,
): number {
  assertFinite('baseDrainPerSec', baseDrainPerSec);
  assertFinite('zoneHeatMultiplier', zoneHeatMultiplier);
  assertFinite('coolingResistFactor', coolingResistFactor);
  if (zoneHeatMultiplier < 0) throw new RangeError(`zoneHeatMultiplier는 0 이상이어야 합니다: ${zoneHeatMultiplier}`);
  if (coolingResistFactor <= -1) throw new RangeError(`coolingResistFactor는 -1보다 커야 합니다: ${coolingResistFactor}`);
  return (baseDrainPerSec * zoneHeatMultiplier) / (1 + coolingResistFactor);
}

export interface LossSplit {
  readonly retained: number;
  readonly lost: number;
}

/** 부동소수 오차 보정값 (예: 20 * 0.35가 6.9999…로 계산되는 경우). */
const LOSS_EPSILON = 1e-9;

/**
 * 긴급 강제 회수 손실: Lost = Floor(amount * lossRatio), Retained = amount - Lost
 * 내림을 쓰므로 실제 손실은 항상 lossRatio 이하다 (작은 수량에서 플레이어에게 유리).
 */
export function evaluateRetainedAfterLoss(amount: number, lossRatio: number): LossSplit {
  assertFinite('amount', amount);
  assertFinite('lossRatio', lossRatio);
  if (!Number.isInteger(amount) || amount < 0) throw new RangeError(`amount는 0 이상의 정수여야 합니다: ${amount}`);
  if (lossRatio < 0 || lossRatio > 1) throw new RangeError(`lossRatio는 0~1 사이여야 합니다: ${lossRatio}`);
  const lost = Math.min(amount, Math.floor(amount * lossRatio + LOSS_EPSILON));
  return { retained: amount - lost, lost };
}
