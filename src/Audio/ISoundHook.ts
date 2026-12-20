import type { Vec3Like } from '../Core/Contracts/CommonTypes.ts';
import type { AudioFrequencyBand } from '../Data/Enums/index.ts';

/** 사운드를 낼 때 넘기는 정보. */
export interface SoundCueContext {
  /** 지금 적용 중인 대역. 훅은 이 대역에 맞는 샘플·합성 파라미터를 고른다. */
  readonly band: AudioFrequencyBand;
  /** 0~1 세기 (예: 마지막 파열 타격은 1). */
  readonly intensity: number;
  readonly position?: Vec3Like;
  /** 반복 재생 피로를 줄이기 위한 음높이 흔들림 폭 (반음 단위). */
  readonly pitchJitterSemitones?: number;
}

/**
 * 사운드 훅 계약. 치즐 타격음, 압축 공기 배출음, 파쇄음 등을 각 모듈이 구현해 라우터에 등록한다.
 * 훅은 넘겨받은 destination(대역 필터가 걸린 버스)에만 연결해야 한다. 그래야 단계별 대역 규칙이 지켜진다.
 */
export interface ISoundHook {
  readonly cueId: string;
  play(audio: AudioContext, destination: AudioNode, context: SoundCueContext): void;
}
