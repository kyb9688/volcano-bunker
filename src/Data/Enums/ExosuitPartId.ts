/** 1단계 수집·복원·장착 대상 엑소슈트 핵심 파츠 5종. */
export const ExosuitPartId = {
  Legs: 'Legs',
  ChestArmor: 'ChestArmor',
  OxygenBackpack: 'OxygenBackpack',
  HelmetVisor: 'HelmetVisor',
  PileBunkerArm: 'PileBunkerArm',
} as const;

export type ExosuitPartId = (typeof ExosuitPartId)[keyof typeof ExosuitPartId];

export const ALL_EXOSUIT_PARTS: readonly ExosuitPartId[] = Object.freeze(Object.values(ExosuitPartId));
