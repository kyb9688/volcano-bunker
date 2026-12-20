import { FORMULA_KINDS } from '../../Core/Formulas/FormulaDefinition.ts';
import type { FormulaDefinition } from '../../Core/Formulas/FormulaDefinition.ts';
import { ALL_PROCESSED_CURRENCIES } from '../Enums/index.ts';
import type { ProcessedCurrencyType } from '../Enums/index.ts';

export class ConfigValidationError extends Error {
  readonly issues: readonly string[];

  constructor(source: string, issues: readonly string[]) {
    super(`${source} 설정 검증 실패 (${issues.length}건):\n- ${issues.join('\n- ')}`);
    this.name = 'ConfigValidationError';
    this.issues = issues;
  }
}

type Json = unknown;

/** JSON 설정 공용 검증기. 문제를 만나도 멈추지 않고 전부 모아 한 번에 보고한다. */
export class ConfigValidator {
  readonly issues: string[] = [];

  object(value: Json, path: string): Record<string, Json> | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      this.issues.push(`${path}: 객체여야 합니다`);
      return null;
    }
    return value as Record<string, Json>;
  }

  /** 객체를 꺼내되 없으면 빈 객체로 대신해 이후 검사가 계속 돌게 한다. */
  section(value: Json, path: string): Record<string, Json> {
    return this.object(value, path) ?? {};
  }

  array(value: Json, path: string): Json[] {
    if (!Array.isArray(value)) {
      this.issues.push(`${path}: 배열이어야 합니다`);
      return [];
    }
    return value;
  }

  string(value: Json, path: string): string {
    if (typeof value !== 'string' || value.length === 0) {
      this.issues.push(`${path}: 비어 있지 않은 문자열이어야 합니다`);
      return '';
    }
    return value;
  }

  number(value: Json, path: string, min = -Infinity, max = Infinity): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      this.issues.push(`${path}: 유한한 숫자여야 합니다`);
      return 0;
    }
    if (value < min || value > max) this.issues.push(`${path}: ${min} ~ ${max} 범위여야 합니다 (현재 ${value})`);
    return value;
  }

  positive(value: Json, path: string): number {
    const n = this.number(value, path);
    if (n <= 0 && typeof value === 'number') this.issues.push(`${path}: 0보다 커야 합니다 (현재 ${n})`);
    return n;
  }

  /** [최소, 최대] 두 숫자 배열. */
  range(value: Json, path: string): readonly [number, number] {
    const items = this.array(value, path);
    if (items.length !== 2) {
      this.issues.push(`${path}: [최소, 최대] 두 값이어야 합니다`);
      return [0, 0];
    }
    const lo = this.number(items[0], `${path}[0]`);
    const hi = this.number(items[1], `${path}[1]`);
    if (lo > hi) this.issues.push(`${path}: 최소(${lo})가 최대(${hi})보다 큽니다`);
    return [lo, hi];
  }

  boolean(value: Json, path: string): boolean {
    if (typeof value !== 'boolean') {
      this.issues.push(`${path}: true/false여야 합니다`);
      return false;
    }
    return value;
  }

  literal<T extends string | number>(value: Json, path: string, expected: T): T {
    if (value !== expected) this.issues.push(`${path}: ${String(expected)}이어야 합니다 (현재 ${String(value)})`);
    return expected;
  }

  formula(value: Json, path: string): FormulaDefinition {
    const o = this.object(value, path);
    const fallback: FormulaDefinition = { kind: 'additiveStep', baseValue: 0, stepPerLevel: 0 };
    if (!o) return fallback;
    const kind = o.kind;
    if (typeof kind !== 'string' || !(FORMULA_KINDS as readonly string[]).includes(kind)) {
      this.issues.push(`${path}.kind: ${FORMULA_KINDS.join(' | ')} 중 하나여야 합니다`);
      return fallback;
    }
    switch (kind) {
      case 'exponentialCost':
        return {
          kind,
          baseCost: this.number(o.baseCost, `${path}.baseCost`, 0),
          growthRate: this.number(o.growthRate, `${path}.growthRate`, Number.MIN_VALUE),
        };
      case 'linearMultiplier':
        return {
          kind,
          baseValue: this.number(o.baseValue, `${path}.baseValue`),
          factorPerLevel: this.number(o.factorPerLevel, `${path}.factorPerLevel`),
        };
      case 'cycleRate':
        return {
          kind,
          baseCycleDurationSec: this.number(o.baseCycleDurationSec, `${path}.baseCycleDurationSec`, Number.MIN_VALUE),
          factorPerLevel: this.number(o.factorPerLevel, `${path}.factorPerLevel`),
        };
      default:
        return {
          kind: 'additiveStep',
          baseValue: this.number(o.baseValue, `${path}.baseValue`),
          stepPerLevel: this.number(o.stepPerLevel, `${path}.stepPerLevel`),
        };
    }
  }

  currency(value: Json, path: string): ProcessedCurrencyType {
    if (typeof value !== 'string' || !(ALL_PROCESSED_CURRENCIES as readonly string[]).includes(value)) {
      this.issues.push(`${path}: ${ALL_PROCESSED_CURRENCIES.join(' | ')} 중 하나여야 합니다`);
      return ALL_PROCESSED_CURRENCIES[0];
    }
    return value as ProcessedCurrencyType;
  }

  /** 문제가 있으면 모아서 던진다. */
  finish(source: string): void {
    if (this.issues.length > 0) throw new ConfigValidationError(source, this.issues);
  }
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
