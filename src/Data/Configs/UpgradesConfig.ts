import type { FormulaDefinition } from '../../Core/Formulas/FormulaDefinition.ts';
import type { ProcessedCurrencyType } from '../Enums/index.ts';
import type { Stage1BalanceConfig, UpgradeConfig } from './ConfigSchema.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import rawUpgrades from './upgrades.config.json' with { type: 'json' };

/**
 * Step 8 원본 수식 기반 업그레이드 8종 설정 (upgrades.config.json).
 * 사전 계산 결과 배열 없이 baseCost/growthRate/baseValue/factorOrStep만 보관한다.
 */

export const ALL_UPGRADE_IDS = Object.freeze([
  'ChiselPower',
  'ChiselAttackSpeed',
  'DroneBatteryMax',
  'ThermalCooling',
  'CargoCapacity',
  'MoveSpeed',
  'PartScannerRange',
  'RefineryYield',
] as const);

export type UpgradeId = (typeof ALL_UPGRADE_IDS)[number];

/** CycleRate(수정사항 #2): baseCycleDurationSec로 주기를 정하고, 값 = 초당 횟수 = 1 / (base / (1 + factor·(lv−1))). */
export type UpgradeFormulaType = 'LinearMultiplier' | 'AdditiveStep' | 'CycleRate';

export interface UpgradeCostDef {
  readonly currency: ProcessedCurrencyType;
  readonly baseCost: number;
  readonly growthRate: number;
}

export interface UpgradeMilestoneDef {
  readonly level: number;
  readonly label: string;
}

export interface UpgradeDefinitionConfig {
  readonly upgradeId: UpgradeId;
  readonly displayName: string;
  readonly description: string;
  readonly formulaType: UpgradeFormulaType;
  /** CycleRate면 1 / baseCycleDurationSec (런타임 계산). */
  readonly baseValue: number;
  /** CycleRate 전용: Lv.1 한 주기(초). */
  readonly baseCycleDurationSec?: number;
  readonly factorOrStep: number;
  readonly maxLevel: number;
  readonly costs: readonly UpgradeCostDef[];
  readonly milestones?: readonly UpgradeMilestoneDef[];
}

export interface UpgradesConfig {
  readonly upgrades: readonly UpgradeDefinitionConfig[];
}

const FORMULA_TYPES: readonly UpgradeFormulaType[] = Object.freeze(['LinearMultiplier', 'AdditiveStep', 'CycleRate']);
const FORBIDDEN_PRECOMPUTED_KEYS = ['costTable', 'costsByLevel', 'levelCosts', 'values', 'valueTable', 'statsByLevel', 'table'] as const;

type Json = unknown;

export function toEffectFormula(def: UpgradeDefinitionConfig): FormulaDefinition {
  if (def.formulaType === 'CycleRate') return { kind: 'cycleRate', baseCycleDurationSec: def.baseCycleDurationSec!, factorPerLevel: def.factorOrStep };
  return def.formulaType === 'LinearMultiplier'
    ? { kind: 'linearMultiplier', baseValue: def.baseValue, factorPerLevel: def.factorOrStep }
    : { kind: 'additiveStep', baseValue: def.baseValue, stepPerLevel: def.factorOrStep };
}

export function parseUpgradesConfig(raw: Json): UpgradesConfig {
  const v = new ConfigValidator();
  const root = v.section(raw, '(root)');
  const list = v.array(root.upgrades, 'upgrades');
  const seen = new Set<string>();

  const upgrades = list.map((item, i): UpgradeDefinitionConfig => {
    const path = `upgrades[${i}]`;
    const o = v.section(item, path);
    for (const badKey of FORBIDDEN_PRECOMPUTED_KEYS) {
      if (badKey in o) v.issues.push(`${path}.${badKey}: 사전 계산 결과 테이블은 금지됩니다 (원본 수식 파라미터만 허용)`);
    }
    for (const [key, val] of Object.entries(o)) {
      if (key !== 'costs' && key !== 'milestones' && Array.isArray(val)) {
        v.issues.push(`${path}.${key}: 레벨별 사전 계산 배열은 금지됩니다`);
      }
    }

    const upgradeId = v.string(o.upgradeId, `${path}.upgradeId`) as UpgradeId;
    if (!(ALL_UPGRADE_IDS as readonly string[]).includes(upgradeId)) {
      v.issues.push(`${path}.upgradeId: 알 수 없는 업그레이드 ID '${upgradeId}'`);
    }
    if (seen.has(upgradeId)) v.issues.push(`${path}.upgradeId: 중복된 ID '${upgradeId}'`);
    seen.add(upgradeId);

    const ft = v.string(o.formulaType, `${path}.formulaType`) as UpgradeFormulaType;
    if (!(FORMULA_TYPES as readonly string[]).includes(ft)) {
      v.issues.push(`${path}.formulaType: ${FORMULA_TYPES.join(' | ')} 중 하나여야 합니다`);
    }

    const maxLevel = Math.round(v.number(o.maxLevel, `${path}.maxLevel`, 2, 100));
    if (!Number.isInteger(v.number(o.maxLevel, `${path}.maxLevel`))) {
      v.issues.push(`${path}.maxLevel: 정수여야 합니다`);
    }

    const costs = v.array(o.costs, `${path}.costs`).map((c, j): UpgradeCostDef => {
      const cp = `${path}.costs[${j}]`;
      const co = v.section(c, cp);
      for (const badKey of FORBIDDEN_PRECOMPUTED_KEYS) {
        if (badKey in co) v.issues.push(`${cp}.${badKey}: 비용 사전 계산 배열은 금지됩니다`);
      }
      return {
        currency: v.currency(co.currency, `${cp}.currency`),
        baseCost: v.positive(co.baseCost, `${cp}.baseCost`),
        growthRate: v.number(co.growthRate, `${cp}.growthRate`, 1.0001, 10),
      };
    });
    if (costs.length === 0) v.issues.push(`${path}.costs: 최소 1개의 비용 수식이 필요합니다`);

    const milestones =
      o.milestones === undefined
        ? undefined
        : v.array(o.milestones, `${path}.milestones`).map((m, k): UpgradeMilestoneDef => {
            const mp = `${path}.milestones[${k}]`;
            const mo = v.section(m, mp);
            const level = Math.round(v.number(mo.level, `${mp}.level`, 2, maxLevel));
            return { level, label: v.string(mo.label, `${mp}.label`) };
          });

    return {
      upgradeId,
      displayName: v.string(o.displayName, `${path}.displayName`),
      description: v.string(o.description, `${path}.description`),
      formulaType: ft,
      // CycleRate는 baseValue 대신 baseCycleDurationSec를 적고, 기본 초당 횟수는 그 역수로 런타임에 계산한다
      ...(ft === 'CycleRate'
        ? (() => {
            if ('baseValue' in o) v.issues.push(`${path}.baseValue: CycleRate는 baseCycleDurationSec만 적습니다 (기본값은 역수로 계산)`);
            const baseCycleDurationSec = v.positive(o.baseCycleDurationSec, `${path}.baseCycleDurationSec`);
            return { baseCycleDurationSec, baseValue: 1 / baseCycleDurationSec };
          })()
        : { baseValue: v.number(o.baseValue, `${path}.baseValue`) }),
      factorOrStep: v.number(o.factorOrStep, `${path}.factorOrStep`, 0),
      maxLevel,
      costs,
      ...(milestones ? { milestones } : {}),
    };
  });

  for (const required of ALL_UPGRADE_IDS) {
    if (!seen.has(required)) v.issues.push(`upgrades: 필수 항목 '${required}'가 누락되었습니다`);
  }

  v.finish('upgrades.config.json');
  return deepFreeze({ upgrades });
}

let cached: UpgradesConfig | null = null;

export function loadUpgradesConfig(): UpgradesConfig {
  cached ??= parseUpgradesConfig(rawUpgrades);
  return cached;
}

export function findUpgradeDefinition(config: UpgradesConfig, upgradeId: string): UpgradeDefinitionConfig {
  const found = config.upgrades.find((u) => u.upgradeId === upgradeId);
  if (!found) throw new Error(`업그레이드 정의를 찾을 수 없습니다: ${upgradeId}`);
  return found;
}

/**
 * Step 1~7 기존 밸런스 스키마에 Step 8 공식 upgrades.config.json 수식을 덮어쓴다.
 * (Step1ArchitectureVerifier가 stage1.balance.json 원본을 검증하므로 파일 자체는 건드리지 않고 런타임에서만 합친다.)
 */
export function mergeUpgradesIntoBalance(balance: Stage1BalanceConfig, upgradesConfig: UpgradesConfig): Stage1BalanceConfig {
  const mapped: UpgradeConfig[] = upgradesConfig.upgrades.map((def) => {
    const existing = balance.upgrades.find((u) => u.id === def.upgradeId);
    return {
      id: def.upgradeId,
      displayName: def.displayName,
      effectKey: existing?.effectKey ?? def.upgradeId,
      effectFormula: toEffectFormula(def),
      costs: def.costs.map((c) => ({
        currency: c.currency,
        formula: { kind: 'exponentialCost', baseCost: c.baseCost, growthRate: c.growthRate },
      })),
      maxLevel: def.maxLevel,
      ...(def.milestones ? { visualTierLevels: [1, ...def.milestones.map((m) => m.level)] } : existing?.visualTierLevels ? { visualTierLevels: existing.visualTierLevels } : {}),
      provisional: false,
    };
  });
  return deepFreeze({
    ...balance,
    upgrades: mapped,
  });
}
