/** 1단계 게임 상태 7종. */
export const GameState = {
  BUNKER_FPS: 'BUNKER_FPS',
  DRONE_LINK_TRANSITION: 'DRONE_LINK_TRANSITION',
  DRONE_SORTIE_FPV: 'DRONE_SORTIE_FPV',
  DRONE_RETURN_NORMAL: 'DRONE_RETURN_NORMAL',
  DRONE_RETURN_EMERGENCY: 'DRONE_RETURN_EMERGENCY',
  PART_RESTORATION_VIEW: 'PART_RESTORATION_VIEW',
  STAGE1_FINALE_BOARDING: 'STAGE1_FINALE_BOARDING',
} as const;

export type GameState = (typeof GameState)[keyof typeof GameState];

export const ALL_GAME_STATES: readonly GameState[] = Object.freeze(Object.values(GameState));

/** 상태별 입력·시점 정책. 입력/카메라 모듈은 상태 변경 이벤트를 받아 이 정책을 적용한다. */
export interface GameStatePolicy {
  readonly cursorLocked: boolean;
  readonly movementEnabled: boolean;
  readonly view: 'HumanFPS' | 'ConsoleZoom' | 'DroneFPV' | 'WorkbenchFocus' | 'Sequence';
  /** 외부 게이지 소모가 도는 상태인지. */
  readonly gaugeDrainActive: boolean;
  /** 이 상태의 흐름을 스크립트 시퀀스가 제어하는지 (플레이어 자유 조작 아님). */
  readonly sequenceControlled: boolean;
}

export const GAME_STATE_POLICIES: Readonly<Record<GameState, GameStatePolicy>> = Object.freeze({
  BUNKER_FPS: { cursorLocked: true, movementEnabled: true, view: 'HumanFPS', gaugeDrainActive: false, sequenceControlled: false },
  DRONE_LINK_TRANSITION: { cursorLocked: true, movementEnabled: false, view: 'ConsoleZoom', gaugeDrainActive: false, sequenceControlled: true },
  DRONE_SORTIE_FPV: { cursorLocked: true, movementEnabled: true, view: 'DroneFPV', gaugeDrainActive: true, sequenceControlled: false },
  DRONE_RETURN_NORMAL: { cursorLocked: true, movementEnabled: false, view: 'DroneFPV', gaugeDrainActive: false, sequenceControlled: true },
  DRONE_RETURN_EMERGENCY: { cursorLocked: true, movementEnabled: false, view: 'DroneFPV', gaugeDrainActive: false, sequenceControlled: true },
  PART_RESTORATION_VIEW: { cursorLocked: false, movementEnabled: false, view: 'WorkbenchFocus', gaugeDrainActive: false, sequenceControlled: false },
  STAGE1_FINALE_BOARDING: { cursorLocked: true, movementEnabled: false, view: 'Sequence', gaugeDrainActive: false, sequenceControlled: true },
});
