import { GameState } from './GameState.ts';

/** 허용 전이 화이트리스트. 여기에 없는 전이는 모두 차단된다. */
export const STATE_TRANSITION_WHITELIST: Readonly<Record<GameState, readonly GameState[]>> = Object.freeze({
  BUNKER_FPS: Object.freeze([
    GameState.DRONE_LINK_TRANSITION,
    GameState.PART_RESTORATION_VIEW,
    GameState.STAGE1_FINALE_BOARDING,
  ]),
  DRONE_LINK_TRANSITION: Object.freeze([GameState.DRONE_SORTIE_FPV]),
  DRONE_SORTIE_FPV: Object.freeze([GameState.DRONE_RETURN_NORMAL, GameState.DRONE_RETURN_EMERGENCY]),
  DRONE_RETURN_NORMAL: Object.freeze([GameState.BUNKER_FPS]),
  DRONE_RETURN_EMERGENCY: Object.freeze([GameState.BUNKER_FPS]),
  PART_RESTORATION_VIEW: Object.freeze([GameState.BUNKER_FPS]),
  // 피날레 후 BUNKER_FPS로 돌아갈 때는 1.8m 엑소슈트가 활성 기체가 된다 (RigRegistry가 처리).
  STAGE1_FINALE_BOARDING: Object.freeze([GameState.BUNKER_FPS]),
});

export function isTransitionAllowed(from: GameState, to: GameState): boolean {
  return STATE_TRANSITION_WHITELIST[from].includes(to);
}
