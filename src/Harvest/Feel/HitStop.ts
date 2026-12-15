import { MAX_HITSTOP_SEC } from '../../Data/Configs/ChiselHarvestConfig.ts';

/**
 * 마이크로 히트스톱. 파열 순간 게임 시뮬레이션 시간을 아주 잠깐(0.018s) 멈춰 '파직!'의 무게를 준다.
 * 실제 경과 시간에서 멈춘 만큼을 빼 시뮬레이션 dt를 돌려준다. 루프 템포를 해치지 않게 0.02초 상한.
 */
export class HitStop {
  private remaining = 0;
  private triggeredCount = 0;
  private lastDuration = 0;

  trigger(durationSec: number): void {
    if (!(durationSec > 0)) return;
    const d = Math.min(durationSec, MAX_HITSTOP_SEC);
    this.remaining = Math.max(this.remaining, d);
    this.lastDuration = d;
    this.triggeredCount++;
  }

  /** 실제 프레임 시간 → 시뮬레이션 시간 (멈춘 구간 제외). */
  consume(realDt: number): number {
    if (this.remaining <= 0) return realDt;
    const frozen = Math.min(this.remaining, realDt);
    this.remaining -= frozen;
    return realDt - frozen;
  }

  get isActive(): boolean {
    return this.remaining > 0;
  }

  get count(): number {
    return this.triggeredCount;
  }

  get lastDurationSec(): number {
    return this.lastDuration;
  }
}
