import type { ILogger } from '../Contracts/CommonTypes.ts';
import type { GameEventBus } from '../Events/EventBus.ts';
import { GAME_STATE_POLICIES, GameState } from './GameState.ts';
import type { GameStatePolicy } from './GameState.ts';
import { isTransitionAllowed } from './TransitionTable.ts';

export interface TransitionRecord {
  readonly from: GameState;
  readonly to: GameState;
  readonly reason: string;
  readonly accepted: boolean;
}

const HISTORY_LIMIT = 64;

/**
 * 중앙 게임 상태 머신. 화이트리스트 전이만 통과시키고, 그 외 요청은 경고 로그를 남기고 차단한다.
 * 상태가 바뀌면 GameStateChanged 이벤트만 발행한다. 다른 모듈을 직접 호출하지 않는다.
 */
export class GameStateManager {
  private state: GameState;
  private transitioning = false;
  private readonly history: TransitionRecord[] = [];
  private readonly bus: GameEventBus;
  private readonly logger: ILogger;

  constructor(bus: GameEventBus, logger: ILogger = console, initialState: GameState = GameState.BUNKER_FPS) {
    this.bus = bus;
    this.logger = logger;
    this.state = initialState;
  }

  get current(): GameState {
    return this.state;
  }

  get policy(): GameStatePolicy {
    return GAME_STATE_POLICIES[this.state];
  }

  get transitionHistory(): readonly TransitionRecord[] {
    return this.history;
  }

  canTransition(to: GameState): boolean {
    return isTransitionAllowed(this.state, to);
  }

  /** 전이를 요청한다. 허용되면 true, 차단되면 경고 로그와 함께 false. */
  requestTransition(to: GameState, reason = ''): boolean {
    const from = this.state;
    if (this.transitioning) {
      this.logger.warn(`[GameStateManager] 전이 처리 중 중첩 요청 차단: ${from} → ${to} (${reason || '사유 없음'})`);
      this.record(from, to, reason, false);
      return false;
    }
    if (!isTransitionAllowed(from, to)) {
      this.logger.warn(`[GameStateManager] 허용되지 않은 전이 차단: ${from} → ${to} (${reason || '사유 없음'})`);
      this.record(from, to, reason, false);
      return false;
    }

    this.transitioning = true;
    try {
      this.state = to;
      this.record(from, to, reason, true);
      this.bus.publish('GameStateChanged', { previous: from, current: to });
    } finally {
      this.transitioning = false;
    }
    return true;
  }

  private record(from: GameState, to: GameState, reason: string, accepted: boolean): void {
    this.history.push(Object.freeze({ from, to, reason, accepted }));
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
  }
}
