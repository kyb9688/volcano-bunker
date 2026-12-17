import { evaluateAdditiveStep, evaluateCycleRate, evaluateExponentialCost, evaluateLinearMultiplier } from './FormulaEvaluator.ts';

/**
 * 데이터 파일(JSON)에 적는 수식 정의. 레벨만 넣으면 런타임에 값이 나온다.
 * 새 수식 종류가 필요하면 kind를 하나 추가하고 evaluateFormula에 분기를 더한다.
 */
export type FormulaDefinition =
  | { readonly kind: 'exponentialCost'; readonly baseCost: number; readonly growthRate: number }
  | { readonly kind: 'linearMultiplier'; readonly baseValue: number; readonly factorPerLevel: number }
  | { readonly kind: 'additiveStep'; readonly baseValue: number; readonly stepPerLevel: number }
  /** 수정사항 #2: 주기 기반 속도. 값 = 초당 횟수 = (1 + factor·(lv−1)) / baseCycleDurationSec. */
  | { readonly kind: 'cycleRate'; readonly baseCycleDurationSec: number; readonly factorPerLevel: number };

export type FormulaKind = FormulaDefinition['kind'];

export const FORMULA_KINDS: readonly FormulaKind[] = Object.freeze(['exponentialCost', 'linearMultiplier', 'additiveStep', 'cycleRate']);

export function evaluateFormula(definition: FormulaDefinition, level: number): number {
  switch (definition.kind) {
    case 'exponentialCost':
      return evaluateExponentialCost(definition.baseCost, definition.growthRate, level);
    case 'linearMultiplier':
      return evaluateLinearMultiplier(definition.baseValue, definition.factorPerLevel, level);
    case 'additiveStep':
      return evaluateAdditiveStep(definition.baseValue, definition.stepPerLevel, level);
    case 'cycleRate':
      return evaluateCycleRate(definition.baseCycleDurationSec, definition.factorPerLevel, level);
    default: {
      const unknownKind: never = definition;
      throw new Error(`알 수 없는 수식 종류: ${JSON.stringify(unknownKind)}`);
    }
  }
}

/** 사람이 읽는 수식 문자열 (디버그·검증 리포트용). */
export function describeFormula(definition: FormulaDefinition): string {
  switch (definition.kind) {
    case 'exponentialCost':
      return `Round(${definition.baseCost} * ${definition.growthRate}^(lv-1))`;
    case 'linearMultiplier':
      return `${definition.baseValue} * (1 + ${definition.factorPerLevel} * (lv-1))`;
    case 'additiveStep':
      return `${definition.baseValue} + ${definition.stepPerLevel} * (lv-1)`;
    case 'cycleRate':
      return `1 / (${definition.baseCycleDurationSec} / (1 + ${definition.factorPerLevel} * (lv-1)))`;
  }
}
