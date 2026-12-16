/**
 * 시점 레이어 격리 규칙 (한 곳에서만 정한다): 기체가 바뀌면 이전 기체의 화면 요소가 남지 않아야 한다.
 * - 드론 FPV 피드 셰이더(열기·스캔라인·동기화 글리치)와 치즐 뷰모델: 드론이 활성일 때만.
 * - 드론 FPV HUD(조준 레티클·게이지): 상태 정책 view가 DroneFPV일 때만 (FpvHud 자체 규칙과 같음).
 * - 벙커 조준점·라벨: 상태 정책 view가 HumanFPS일 때만 (BunkerHud 자체 규칙과 같음).
 * main.ts 렌더 루프와 Step 5 검증기가 같은 함수를 쓴다.
 */
import { GAME_STATE_POLICIES } from '../Core/StateMachine/GameState.ts';
import type { GameState } from '../Core/StateMachine/GameState.ts';

export interface ViewLayers {
  readonly fpvFeedPass: boolean;
  readonly droneViewmodel: boolean;
  readonly fpvHud: boolean;
  readonly bunkerHud: boolean;
  readonly exosuitViewmodel: boolean;
}

export function resolveViewLayers(state: GameState, droneActive: boolean, exosuitActive = false): ViewLayers {
  const view = GAME_STATE_POLICIES[state].view;
  return {
    fpvFeedPass: droneActive,
    droneViewmodel: droneActive,
    fpvHud: view === 'DroneFPV',
    bunkerHud: view === 'HumanFPS',
    exosuitViewmodel: exosuitActive || state === 'STAGE1_FINALE_BOARDING',
  };
}
