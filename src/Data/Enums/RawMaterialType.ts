/**
 * 외부 1차 원자재.
 * PetrifiedPart(석화 파츠 덩어리)는 일반 원자재가 아니다. 항상 ExosuitPartId와 쌍으로 관리하며,
 * 적재함에서는 별도 파츠 칸에 들어가고 긴급 귀환 손실 대상에서 제외된다.
 */
export const RawMaterialType = {
  VolcanicSlag: 'VolcanicSlag',
  CharredScrap: 'CharredScrap',
  RawObsidian: 'RawObsidian',
  MagmaCrystal: 'MagmaCrystal',
  SulfurDust: 'SulfurDust',
  PetrifiedPart: 'PetrifiedPart',
} as const;

export type RawMaterialType = (typeof RawMaterialType)[keyof typeof RawMaterialType];

export const ALL_RAW_MATERIALS: readonly RawMaterialType[] = Object.freeze(Object.values(RawMaterialType));

/** 손실 계산·가공 투입 대상이 되는 일반 원자재 (PetrifiedPart 제외). */
export const BULK_RAW_MATERIALS: readonly RawMaterialType[] = Object.freeze(
  ALL_RAW_MATERIALS.filter((type) => type !== RawMaterialType.PetrifiedPart),
);

export function isBulkRawMaterial(type: RawMaterialType): boolean {
  return type !== RawMaterialType.PetrifiedPart;
}
