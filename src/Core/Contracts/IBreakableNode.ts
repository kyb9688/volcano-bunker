import type { HitResult, StrikePayload } from './HarvestTypes.ts';

/** 화산 파괴 오브젝트 추상화 (용암 기포, 잔해, 흑요석 기둥, 현무암 절벽 …). */
export interface IBreakableNode {
  readonly nodeId: string;
  readonly maxDurability: number;
  readonly currentDurability: number;
  readonly requiredToolTier: number;
  /** 0 ~ 3 */
  readonly crackStage: number;

  applyStrike(payload: StrikePayload): HitResult;
  canBeDamagedBy(toolTier: number): boolean;
}
