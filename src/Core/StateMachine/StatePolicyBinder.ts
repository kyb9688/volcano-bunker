import type { GameEventBus } from '../Events/EventBus.ts';
import type { Unsubscribe } from '../Events/Signal.ts';
import { GAME_STATE_POLICIES } from './GameState.ts';
import type { GameStateManager } from './GameStateManager.ts';
import type { RigRegistry } from './RigRegistry.ts';

/**
 * 상태 정책을 활성 기체에 적용한다: 상태가 바뀌거나 기체가 바뀌면
 * GAME_STATE_POLICIES[현재 상태].movementEnabled를 IPlayerRig.setMovementEnabled로 전달.
 * 별도의 "이동 가능" 상태 변수를 만들지 않고 상태 머신 정책 하나만 진실로 삼는다.
 */
export class StatePolicyBinder {
  private readonly unsubscribers: Unsubscribe[];
  private readonly gsm: GameStateManager;
  private readonly rigs: RigRegistry;

  constructor(bus: GameEventBus, gsm: GameStateManager, rigs: RigRegistry) {
    this.gsm = gsm;
    this.rigs = rigs;
    this.unsubscribers = [
      bus.subscribe('GameStateChanged', () => this.apply()),
      bus.subscribe('ActiveRigChanged', () => this.apply()),
    ];
  }

  apply(): void {
    this.rigs.activeRig?.setMovementEnabled(GAME_STATE_POLICIES[this.gsm.current].movementEnabled);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
  }
}
