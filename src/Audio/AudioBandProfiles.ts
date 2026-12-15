import { AudioFrequencyBand, RigStage } from '../Data/Enums/index.ts';

/**
 * 단계별 오디오 대역 프로필. 마스터 버스 앞의 필터 체인 설정이다.
 * - 1단계: 하이패스로 초저음(약 60Hz 이하)을 확실히 잘라 가볍고 경쾌하게 (탁, 바사삭, 칙)
 * - 2단계: 중저음까지 허용 (쾅, 철컥-펑)
 * - 3단계: 초저음까지 전 대역 (쿵, 우르릉)
 * 1단계에서 낮은 쪽을 두 번 겹쳐(24dB/oct) 자르는 이유: 한 번(12dB/oct)으로는 서브베이스가 새어 나온다.
 */
export interface AudioBandProfile {
  readonly band: AudioFrequencyBand;
  /** 하이패스 차단 주파수(Hz). 이보다 낮은 소리를 줄인다. */
  readonly highpassHz: number;
  /** 하이패스 필터를 몇 단 겹칠지 (1단 = 12dB/oct). */
  readonly highpassStages: number;
  /** 고역 차단(Hz). 무거운 단계일수록 날카로운 고음을 조금 줄인다. */
  readonly lowpassHz: number;
  /** 대역 마스터 음량 (0~1). */
  readonly gain: number;
}

export const AUDIO_BAND_PROFILES: Readonly<Record<AudioFrequencyBand, AudioBandProfile>> = Object.freeze({
  Stage1_HighCrispOnly: Object.freeze({
    band: AudioFrequencyBand.Stage1_HighCrispOnly,
    highpassHz: 140,
    highpassStages: 2,
    lowpassHz: 18000,
    gain: 0.9,
  }),
  Stage2_MidLowHeavy: Object.freeze({
    band: AudioFrequencyBand.Stage2_MidLowHeavy,
    highpassHz: 45,
    highpassStages: 1,
    lowpassHz: 14000,
    gain: 1,
  }),
  Stage3_SubBassSeismic: Object.freeze({
    band: AudioFrequencyBand.Stage3_SubBassSeismic,
    highpassHz: 18,
    highpassStages: 1,
    lowpassHz: 11000,
    gain: 1,
  }),
});

/** 활성 기체 단계 → 오디오 대역. 벙커 인간은 1단계 대역을 쓴다. */
export function bandForRigStage(stage: RigStage): AudioFrequencyBand {
  switch (stage) {
    case RigStage.HumanBunker:
    case RigStage.Stage1_Drone:
      return AudioFrequencyBand.Stage1_HighCrispOnly;
    case RigStage.Stage2_Exosuit:
      return AudioFrequencyBand.Stage2_MidLowHeavy;
    case RigStage.Stage3_Titan:
      return AudioFrequencyBand.Stage3_SubBassSeismic;
  }
}
