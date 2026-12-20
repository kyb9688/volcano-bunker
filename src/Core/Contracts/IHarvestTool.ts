import type { AudioFrequencyBand } from '../../Data/Enums/index.ts';
import type { ISignal } from '../Events/Signal.ts';
import type { HitResult, ShatterResult, StrikeContext } from './HarvestTypes.ts';

/** 1·2·3단계 타격 도구 추상화 (공압 치즐 → 파일 벙커 해머 → 지진 파일 드라이버). */
export interface IHarvestTool {
  readonly currentTier: number;
  readonly audioBand: AudioFrequencyBand;
  readonly hitstopDurationSec: number;

  triggerPrimaryStrike(): void;
  triggerSecondaryAction(): void;
  setUpgradeLevel(powerLevel: number, speedLevel: number): void;

  readonly onStrikeExecuted: ISignal<StrikeContext>;
  readonly onNodeDamaged: ISignal<HitResult>;
  readonly onNodeShattered: ISignal<ShatterResult>;
}
