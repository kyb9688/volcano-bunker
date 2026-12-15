import type { FormulaDefinition } from '../../Core/Formulas/FormulaDefinition.ts';
import type { ProcessedCurrencyType } from '../Enums/index.ts';

/** 1단계 밸런스 설정 스키마. 수치는 "결과값"이 아니라 수식 파라미터만 담는다. */

export interface RecoveryRulesConfig {
  /** 긴급 강제 회수 시 일반 원자재 손실 비율 (명세 고정 0.35). */
  readonly emergencyLossRatio: number;
  /** 정상 귀환 압축 공기 제염 연출 시간 (명세 1.5초). */
  readonly decontaminationDurationSec: number;
}

export interface GaugeRulesConfig {
  /** 경고 진입 비율 (명세 0.2). */
  readonly warningThresholdRatio: number;
}

export interface ZoneConfig {
  readonly id: string;
  readonly displayName: string;
  readonly startDistanceM: number;
  readonly endDistanceM: number;
  readonly heatMultiplier: number;
}

export interface UpgradeCostConfig {
  readonly currency: ProcessedCurrencyType;
  readonly formula: FormulaDefinition;
}

export interface UpgradeConfig {
  readonly id: string;
  readonly displayName: string;
  /** 효과가 무엇을 바꾸는지 (예: 'Damage', 'HitsPerSec'). */
  readonly effectKey: string;
  readonly effectFormula: FormulaDefinition;
  readonly costs: readonly UpgradeCostConfig[];
  readonly maxLevel?: number;
  /** 시각·모션이 바뀌는 레벨 (예: 치즐 Tier 2 = Lv.4, Tier 3 = Lv.7). */
  readonly visualTierLevels?: readonly number[];
  /**
   * true면 명세에 기본값이 없어 임시로 넣은 파라미터가 있다는 뜻.
   * 사용자 확정 전까지 밸런스 수치로 믿지 않는다.
   */
  readonly provisional: boolean;
  readonly provisionalNote?: string;
}

export interface Stage1BalanceConfig {
  readonly schemaVersion: 1;
  readonly recovery: RecoveryRulesConfig;
  readonly gauge: GaugeRulesConfig;
  readonly zones: readonly ZoneConfig[];
  readonly upgrades: readonly UpgradeConfig[];
}
