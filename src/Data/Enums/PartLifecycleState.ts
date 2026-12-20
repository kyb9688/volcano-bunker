/**
 * 엑소슈트 파츠 수명 주기.
 * BuriedInField → InDroneCargo → InBunkerRecoveryBin → ClampedOnBench → Stripped → PowerTested → MountedOnDock
 * 예외 경로: InDroneCargo → BuriedInField (긴급 강제 회수 시 원래 필드 좌표에 재스폰)
 */
export const PartLifecycleState = {
  BuriedInField: 'BuriedInField',
  InDroneCargo: 'InDroneCargo',
  InBunkerRecoveryBin: 'InBunkerRecoveryBin',
  ClampedOnBench: 'ClampedOnBench',
  Stripped: 'Stripped',
  PowerTested: 'PowerTested',
  MountedOnDock: 'MountedOnDock',
} as const;

export type PartLifecycleState = (typeof PartLifecycleState)[keyof typeof PartLifecycleState];

/** 허용된 파츠 상태 전이 (화이트리스트). */
export const PART_LIFECYCLE_TRANSITIONS: Readonly<Record<PartLifecycleState, readonly PartLifecycleState[]>> =
  Object.freeze({
    BuriedInField: Object.freeze([PartLifecycleState.InDroneCargo]),
    InDroneCargo: Object.freeze([PartLifecycleState.InBunkerRecoveryBin, PartLifecycleState.BuriedInField]),
    InBunkerRecoveryBin: Object.freeze([PartLifecycleState.ClampedOnBench]),
    ClampedOnBench: Object.freeze([PartLifecycleState.Stripped]),
    Stripped: Object.freeze([PartLifecycleState.PowerTested]),
    PowerTested: Object.freeze([PartLifecycleState.MountedOnDock]),
    MountedOnDock: Object.freeze([] as PartLifecycleState[]),
  });
