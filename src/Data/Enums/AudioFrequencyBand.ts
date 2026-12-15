/**
 * 기체 단계별 오디오 대역.
 * - Stage1_HighCrispOnly: 초저음(Sub-bass) 차단, 중·고음역 경쾌한 파쇄음 위주
 * - Stage2_MidLowHeavy: 중저음 허용
 * - Stage3_SubBassSeismic: 초저음까지 전 대역
 */
export const AudioFrequencyBand = {
  Stage1_HighCrispOnly: 'Stage1_HighCrispOnly',
  Stage2_MidLowHeavy: 'Stage2_MidLowHeavy',
  Stage3_SubBassSeismic: 'Stage3_SubBassSeismic',
} as const;

export type AudioFrequencyBand = (typeof AudioFrequencyBand)[keyof typeof AudioFrequencyBand];

export const ALL_AUDIO_BANDS: readonly AudioFrequencyBand[] = Object.freeze(Object.values(AudioFrequencyBand));
