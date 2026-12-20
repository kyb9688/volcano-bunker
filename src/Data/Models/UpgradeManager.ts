import { evaluateAdditiveStep, evaluateExponentialCost, evaluateLinearMultiplier } from '../../Core/Formulas/FormulaEvaluator.ts';
import type { UpgradeDefinitionConfig, UpgradeId, UpgradesConfig } from '../Configs/UpgradesConfig.ts';
import { findUpgradeDefinition, toEffectFormula } from '../Configs/UpgradesConfig.ts';
import { evaluateFormula } from '../../Core/Formulas/FormulaDefinition.ts';
import type { BunkerInventory, CurrencyCost } from './BunkerInventory.ts';
import type { UpgradeLevels } from './UpgradeLevels.ts';

export interface UpgradeStatusSnapshot {
  readonly upgradeId: UpgradeId;
  readonly displayName: string;
  readonly description: string;
  readonly level: number;
  readonly maxLevel: number;
  readonly isMaxLevel: boolean;
  readonly currentValue: number;
  readonly nextValue: number | null;
  readonly costs: readonly CurrencyCost[];
  readonly affordable: boolean;
  readonly definition: UpgradeDefinitionConfig;
}

export interface PurchaseResult {
  readonly ok: boolean;
  readonly reason: 'ok' | 'maxLevel' | 'insufficientFunds';
  readonly newLevel: number;
  readonly spent: readonly CurrencyCost[];
}

/**
 * Step 8 원본 수식 기반 업그레이드 관리자 (UpgradeManager).
 * - 각 항목의 현재 레벨 lv(초기값 1)만 상태로 보관한다 (UpgradeLevels 단일 진실).
 * - 비용(Round(baseCost * growthRate^(lv-1)))과 스탯(LinearMultiplier / AdditiveStep)은
 *   매 조회·구매 시점마다 FormulaEvaluator로 런타임 계산한다.
 */
export class UpgradeManager {
  private readonly config: UpgradesConfig;
  private readonly levels: UpgradeLevels;
  private readonly inventory: BunkerInventory;

  constructor(config: UpgradesConfig, levels: UpgradeLevels, inventory: BunkerInventory) {
    this.config = config;
    this.levels = levels;
    this.inventory = inventory;
  }

  get definitions(): readonly UpgradeDefinitionConfig[] {
    return this.config.upgrades;
  }

  levelOf(upgradeId: UpgradeId | string): number {
    return this.levels.levelOf(upgradeId);
  }

  maxLevelOf(upgradeId: UpgradeId | string): number {
    return findUpgradeDefinition(this.config, upgradeId).maxLevel;
  }

  isMaxLevel(upgradeId: UpgradeId | string): boolean {
    return this.levelOf(upgradeId) >= this.maxLevelOf(upgradeId);
  }

  evaluateEffectAt(upgradeId: UpgradeId | string, level: number = this.levelOf(upgradeId)): number {
    const def = findUpgradeDefinition(this.config, upgradeId);
    if (def.formulaType === 'CycleRate') return evaluateFormula(toEffectFormula(def), level);
    return def.formulaType === 'LinearMultiplier'
      ? evaluateLinearMultiplier(def.baseValue, def.factorOrStep, level)
      : evaluateAdditiveStep(def.baseValue, def.factorOrStep, level);
  }

  evaluateNextEffect(upgradeId: UpgradeId | string): number | null {
    const lv = this.levelOf(upgradeId);
    const max = this.maxLevelOf(upgradeId);
    if (lv >= max) return null;
    return this.evaluateEffectAt(upgradeId, lv + 1);
  }

  evaluateCostsAt(upgradeId: UpgradeId | string, level: number = this.levelOf(upgradeId)): readonly CurrencyCost[] {
    const def = findUpgradeDefinition(this.config, upgradeId);
    if (level >= def.maxLevel) return [];
    return def.costs.map((c) => ({
      currency: c.currency,
      amount: evaluateExponentialCost(c.baseCost, c.growthRate, level),
    }));
  }

  canPurchase(upgradeId: UpgradeId | string): boolean {
    const lv = this.levelOf(upgradeId);
    const def = findUpgradeDefinition(this.config, upgradeId);
    if (lv >= def.maxLevel) return false;
    return this.inventory.canAfford(this.evaluateCostsAt(upgradeId, lv));
  }

  snapshotOf(upgradeId: UpgradeId | string): UpgradeStatusSnapshot {
    const def = findUpgradeDefinition(this.config, upgradeId);
    const lv = this.levelOf(upgradeId);
    const isMax = lv >= def.maxLevel;
    const costs = isMax ? [] : this.evaluateCostsAt(upgradeId, lv);
    return {
      upgradeId: def.upgradeId,
      displayName: def.displayName,
      description: def.description,
      level: lv,
      maxLevel: def.maxLevel,
      isMaxLevel: isMax,
      currentValue: this.evaluateEffectAt(upgradeId, lv),
      nextValue: isMax ? null : this.evaluateEffectAt(upgradeId, lv + 1),
      costs,
      affordable: !isMax && this.inventory.canAfford(costs),
      definition: def,
    };
  }

  snapshotAll(): readonly UpgradeStatusSnapshot[] {
    return this.config.upgrades.map((u) => this.snapshotOf(u.upgradeId));
  }

  tryPurchaseUpgrade(upgradeId: UpgradeId | string): PurchaseResult {
    const def = findUpgradeDefinition(this.config, upgradeId);
    const lv = this.levelOf(upgradeId);
    if (lv >= def.maxLevel) {
      return { ok: false, reason: 'maxLevel', newLevel: lv, spent: [] };
    }
    const costs = this.evaluateCostsAt(upgradeId, lv);
    if (!this.inventory.trySpend(costs)) {
      return { ok: false, reason: 'insufficientFunds', newLevel: lv, spent: [] };
    }
    const nextLv = lv + 1;
    this.levels.setLevel(upgradeId, nextLv);
    return { ok: true, reason: 'ok', newLevel: nextLv, spent: costs };
  }
}
