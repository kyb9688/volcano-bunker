import { FORMULA_KINDS } from '../../Core/Formulas/FormulaDefinition.ts';
import type { FormulaDefinition } from '../../Core/Formulas/FormulaDefinition.ts';
import { ALL_PROCESSED_CURRENCIES } from '../Enums/index.ts';
import type { ProcessedCurrencyType } from '../Enums/index.ts';
import type {
  Stage1BalanceConfig,
  UpgradeConfig,
  UpgradeCostConfig,
  ZoneConfig,
} from './ConfigSchema.ts';
import rawStage1Balance from './stage1.balance.json' with { type: 'json' };

export class ConfigValidationError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`설정 파일 검증 실패 (${issues.length}건):\n- ${issues.join('\n- ')}`);
    this.name = 'ConfigValidationError';
    this.issues = issues;
  }
}

type Json = unknown;

class Validator {
  readonly issues: string[] = [];

  object(value: Json, path: string): Record<string, Json> | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      this.issues.push(`${path}: 객체여야 합니다`);
      return null;
    }
    return value as Record<string, Json>;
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

  boolean(value: Json, path: string): boolean {
    if (typeof value !== 'boolean') {
      this.issues.push(`${path}: true/false여야 합니다`);
      return false;
    }
    return value;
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
}

function parseZones(v: Validator, value: Json): ZoneConfig[] {
  const zones = v.array(value, 'zones').map((item, i): ZoneConfig => {
    const path = `zones[${i}]`;
    const o = v.object(item, path) ?? {};
    return {
      id: v.string(o.id, `${path}.id`),
      displayName: v.string(o.displayName, `${path}.displayName`),
      startDistanceM: v.number(o.startDistanceM, `${path}.startDistanceM`, 0),
      endDistanceM: v.number(o.endDistanceM, `${path}.endDistanceM`, 0),
      heatMultiplier: v.number(o.heatMultiplier, `${path}.heatMultiplier`, 0),
    };
  });
  if (zones.length === 0) v.issues.push('zones: 최소 1개 구역이 필요합니다');
  zones.forEach((zone, i) => {
    if (zone.endDistanceM <= zone.startDistanceM) v.issues.push(`zones[${i}]: endDistanceM은 startDistanceM보다 커야 합니다`);
    if (i > 0 && zone.startDistanceM !== zones[i - 1].endDistanceM) {
      v.issues.push(`zones[${i}]: 앞 구역 끝(${zones[i - 1].endDistanceM}m)과 이어져야 합니다 (현재 ${zone.startDistanceM}m)`);
    }
  });
  return zones;
}

function parseUpgrades(v: Validator, value: Json): UpgradeConfig[] {
  const seen = new Set<string>();
  return v.array(value, 'upgrades').map((item, i): UpgradeConfig => {
    const path = `upgrades[${i}]`;
    const o = v.object(item, path) ?? {};
    const id = v.string(o.id, `${path}.id`);
    if (seen.has(id)) v.issues.push(`${path}.id: 중복된 업그레이드 ID '${id}'`);
    seen.add(id);
    const costs = v.array(o.costs, `${path}.costs`).map((cost, j): UpgradeCostConfig => {
      const cp = `${path}.costs[${j}]`;
      const co = v.object(cost, cp) ?? {};
      const formula = v.formula(co.formula, `${cp}.formula`);
      if (formula.kind !== 'exponentialCost') v.issues.push(`${cp}.formula: 비용은 exponentialCost 수식이어야 합니다`);
      return { currency: v.currency(co.currency, `${cp}.currency`), formula };
    });
    if (costs.length === 0) v.issues.push(`${path}.costs: 비용이 최소 1개 필요합니다`);
    const config: UpgradeConfig = {
      id,
      displayName: v.string(o.displayName, `${path}.displayName`),
      effectKey: v.string(o.effectKey, `${path}.effectKey`),
      effectFormula: v.formula(o.effectFormula, `${path}.effectFormula`),
      costs,
      provisional: v.boolean(o.provisional, `${path}.provisional`),
      ...(o.maxLevel !== undefined ? { maxLevel: v.number(o.maxLevel, `${path}.maxLevel`, 1) } : {}),
      ...(o.visualTierLevels !== undefined
        ? {
            visualTierLevels: v
              .array(o.visualTierLevels, `${path}.visualTierLevels`)
              .map((lv, k) => v.number(lv, `${path}.visualTierLevels[${k}]`, 1)),
          }
        : {}),
      ...(o.provisionalNote !== undefined ? { provisionalNote: v.string(o.provisionalNote, `${path}.provisionalNote`) } : {}),
    };
    return config;
  });
}

/** JSON 원본을 검증해 강타입 설정으로 바꾼다. 문제가 하나라도 있으면 전부 모아서 던진다. */
export function parseStage1BalanceConfig(raw: unknown): Stage1BalanceConfig {
  const v = new Validator();
  const root = v.object(raw, '(root)') ?? {};
  if (root.schemaVersion !== 1) v.issues.push(`schemaVersion: 1이어야 합니다 (현재 ${String(root.schemaVersion)})`);
  const recovery = v.object(root.recovery, 'recovery') ?? {};
  const gauge = v.object(root.gauge, 'gauge') ?? {};
  const config: Stage1BalanceConfig = {
    schemaVersion: 1,
    recovery: {
      emergencyLossRatio: v.number(recovery.emergencyLossRatio, 'recovery.emergencyLossRatio', 0, 1),
      decontaminationDurationSec: v.number(recovery.decontaminationDurationSec, 'recovery.decontaminationDurationSec', 0),
    },
    gauge: { warningThresholdRatio: v.number(gauge.warningThresholdRatio, 'gauge.warningThresholdRatio', 0, 1) },
    zones: parseZones(v, root.zones),
    upgrades: parseUpgrades(v, root.upgrades),
  };
  if (v.issues.length > 0) throw new ConfigValidationError(v.issues);
  return deepFreeze(config);
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

let cached: Stage1BalanceConfig | null = null;

/** 기본 1단계 밸런스 설정 (stage1.balance.json)을 검증해 불러온다. */
export function loadStage1BalanceConfig(): Stage1BalanceConfig {
  cached ??= parseStage1BalanceConfig(rawStage1Balance);
  return cached;
}

export function findUpgrade(config: Stage1BalanceConfig, upgradeId: string): UpgradeConfig {
  const upgrade = config.upgrades.find((u) => u.id === upgradeId);
  if (!upgrade) throw new Error(`업그레이드 설정이 없습니다: ${upgradeId}`);
  return upgrade;
}

export function findZoneAtDistance(config: Stage1BalanceConfig, distanceM: number): ZoneConfig {
  const zones = config.zones;
  const zone = zones.find((z) => distanceM >= z.startDistanceM && distanceM < z.endDistanceM);
  if (zone) return zone;
  return distanceM < zones[0].startDistanceM ? zones[0] : zones[zones.length - 1];
}
