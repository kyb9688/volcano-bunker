/**
 * Step 6 2차 가공 산출 수식 (사전 계산 테이블 없음, 매 배치 런타임 계산).
 *  OutputMultiplier(lv) = baseMultiplier * (1 + factorPerLevel * (lv − 1))      ← evaluateLinearMultiplier
 *  exactOutput         = baseOutputPerBatch * OutputMultiplier + fractionalOutputRemainder
 *  wholeItems          = Floor(exactOutput)
 *  fractionalOutputRemainder' = exactOutput − wholeItems
 * 소수 버퍼를 다음 배치로 넘기므로 1.15·1.30 같은 배율도 버림으로 사라지지 않는다 (Lv.3 × 10배치 = 정확히 13개).
 */
import { evaluateLinearMultiplier } from './FormulaEvaluator.ts';

/** 부동소수 누적 오차 보정 (예: 0.3 × 10회 누적이 2.9999…가 되어 한 개를 잃는 경우). */
const YIELD_EPSILON = 1e-9;

export interface BatchYield {
  readonly exactOutput: number;
  readonly wholeItems: number;
  readonly fractionalOutputRemainder: number;
}

/** 정제 배율 (RefineryYield 업그레이드 레벨). */
export function evaluateOutputMultiplier(baseMultiplier: number, factorPerLevel: number, refineryYieldLevel: number): number {
  return evaluateLinearMultiplier(baseMultiplier, factorPerLevel, refineryYieldLevel);
}

/** 배치 1회 산출량: 정수 배출 수와 다음 배치로 넘길 소수 버퍼. */
export function evaluateBatchYield(baseOutputPerBatch: number, outputMultiplier: number, fractionalOutputRemainder: number): BatchYield {
  for (const [name, value] of [['baseOutputPerBatch', baseOutputPerBatch], ['outputMultiplier', outputMultiplier], ['fractionalOutputRemainder', fractionalOutputRemainder]] as const) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name}은(는) 0 이상의 유한한 숫자여야 합니다: ${value}`);
  }
  if (fractionalOutputRemainder >= 1) throw new RangeError(`fractionalOutputRemainder는 1 미만이어야 합니다: ${fractionalOutputRemainder}`);
  const exactOutput = baseOutputPerBatch * outputMultiplier + fractionalOutputRemainder;
  const wholeItems = Math.floor(exactOutput + YIELD_EPSILON);
  const remainder = exactOutput - wholeItems;
  // 보정으로 한 개를 올림했으면 남은 버퍼는 0 (음수 잔차 제거)
  return { exactOutput, wholeItems, fractionalOutputRemainder: remainder < YIELD_EPSILON ? 0 : remainder };
}
