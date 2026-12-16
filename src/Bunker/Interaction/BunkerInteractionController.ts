/**
 * 벙커 1인칭 시선 상호작용 (BUNKER_FPS 상태에서만).
 * - 매 프레임 눈 위치에서 시선 방향으로 반지름 raycastRadiusMeters 구(sphere)를 reachMeters까지 쏜다 (Rapier castShape).
 *   벽·바닥(World)도 질의 대상이라 벽 너머 설비는 잡히지 않는다.
 * - 맞은 콜라이더가 등록소에 있으면 포커스: 설비 onFocusEnter(하이라이트) + 조준점 아래 다이제틱 라벨(InteractionFocusChanged).
 * - E / 좌클릭: 맨손이면 물체 집기 또는 설비 Interact, 양손이 차 있으면 설비(받는 곳)에 놓기.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { InteractionContext } from '../../Core/Contracts/HarvestTypes.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { QUERY_HUMAN_SIGHT } from '../../Core/Physics/CollisionGroups.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { HumanRigConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import { RigStage } from '../../Data/Enums/index.ts';
import type { CarrySlotController } from '../Carry/CarrySlotController.ts';
import type { InteractionEntry, InteractionRegistry } from './InteractionRegistry.ts';

export interface SightSource {
  eyeRay(outOrigin: THREE.Vector3, outForward: THREE.Vector3): void;
  readonly physicsCollider: RAPIER.Collider | null;
  readonly isActive: boolean;
}

export interface BunkerInteractionOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly config: HumanRigConfig;
  readonly registry: InteractionRegistry;
  readonly carry: CarrySlotController;
  readonly sight: SightSource;
}

export interface FocusInfo {
  readonly entry: InteractionEntry | null;
  readonly prompt: string | null;
  readonly blocked: boolean;
  readonly distance: number;
}

export class BunkerInteractionController {
  private readonly o: BunkerInteractionOptions;
  private readonly ball: RAPIER.Ball;
  private focused: InteractionEntry | null = null;
  private focusDistance = Infinity;
  private lastPrompt: string | null = null;
  private lastBlocked = false;
  private readonly origin = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly identity = { x: 0, y: 0, z: 0, w: 1 };
  private timeSec = 0;

  constructor(options: BunkerInteractionOptions) {
    this.o = options;
    this.ball = new options.rapier.Ball(options.config.interaction.raycastRadiusMeters);
  }

  get focus(): FocusInfo {
    const p = this.promptFor(this.focused);
    return { entry: this.focused, prompt: p.prompt, blocked: p.blocked, distance: this.focusDistance };
  }

  /** 매 렌더 프레임 (물리 스텝 뒤). */
  update(dt: number): void {
    this.timeSec += dt;
    const enabled = this.o.gsm.current === GameState.BUNKER_FPS && this.o.sight.isActive;
    const hit = enabled ? this.probe() : null;
    this.setFocus(hit?.entry ?? null, hit?.distance ?? Infinity);
    this.publishIfChanged();
  }

  /** 시선 구 투사 (검증용으로도 쓴다). */
  probe(): { entry: InteractionEntry | null; distance: number; collider: RAPIER.Collider } | null {
    const R = this.o.rapier;
    this.o.sight.eyeRay(this.origin, this.forward);
    const hit = this.o.world.castShape(
      this.origin,
      this.identity,
      this.forward,
      this.ball,
      0,
      this.o.config.interaction.reachMeters,
      true,
      R.QueryFilterFlags.EXCLUDE_SENSORS,
      QUERY_HUMAN_SIGHT,
      this.o.sight.physicsCollider ?? undefined,
    );
    if (!hit) return null;
    const entry = this.o.registry.lookup(hit.collider.handle);
    return { entry, distance: hit.time_of_impact, collider: hit.collider };
  }

  /** E 키 / 좌클릭. 무엇을 했는지 돌려준다 (검증용). */
  press(): 'none' | 'pickup' | 'place' | 'interact' | 'denied' {
    if (this.o.gsm.current !== GameState.BUNKER_FPS) return 'none';
    const entry = this.focused;
    const carry = this.o.carry;
    if (!entry) return 'none';
    if (entry.kind === 'carryable') {
      return carry.pickUp(entry.item) ? 'pickup' : 'denied';
    }
    if (carry.isHoldingItem && entry.receiver) {
      return carry.placeInto(entry.receiver) ? 'place' : 'denied';
    }
    if (!entry.target.canInteract && !carry.isHoldingItem) return 'none';
    entry.target.interact(this.context());
    return 'interact';
  }

  /** 상태 전환 등으로 포커스를 강제로 비운다. */
  clearFocus(): void {
    this.setFocus(null, Infinity);
    this.publishIfChanged();
  }

  private context(): InteractionContext {
    return {
      actorStage: RigStage.HumanBunker,
      inputKind: 'press',
      timestampSec: this.timeSec,
      rayOrigin: { x: this.origin.x, y: this.origin.y, z: this.origin.z },
      rayDirection: { x: this.forward.x, y: this.forward.y, z: this.forward.z },
    };
  }

  private setFocus(entry: InteractionEntry | null, distance: number): void {
    this.focusDistance = distance;
    if (entry === this.focused || (entry && this.focused && entry.id === this.focused.id)) return;
    this.exit(this.focused);
    this.focused = entry;
    this.enter(entry);
  }

  private enter(entry: InteractionEntry | null): void {
    if (!entry) return;
    if (entry.kind === 'fixture') entry.target.onFocusEnter();
    else entry.item.setHighlight(true);
  }

  private exit(entry: InteractionEntry | null): void {
    if (!entry) return;
    if (entry.kind === 'fixture') entry.target.onFocusExit();
    else if (!entry.item.isDisposed) entry.item.setHighlight(false);
  }

  /** 포커스 대상과 손 상태에 따른 다이제틱 라벨. */
  private promptFor(entry: InteractionEntry | null): { prompt: string | null; blocked: boolean } {
    if (!entry) return { prompt: null, blocked: false };
    const carry = this.o.carry;
    if (entry.kind === 'carryable') {
      const check = carry.canPickUp(entry.item);
      return check.ok ? { prompt: entry.item.pickupPrompt, blocked: false } : { prompt: `${entry.item.displayName} — ${check.reason}`, blocked: true };
    }
    const held = carry.heldItem;
    if (held && entry.receiver) {
      const check = entry.receiver.canReceive(held);
      return check.ok ? { prompt: entry.receiver.receivePrompt(held), blocked: false } : { prompt: check.reason, blocked: true };
    }
    return { prompt: entry.target.diegeticPromptText, blocked: !entry.target.canInteract };
  }

  private publishIfChanged(): void {
    const { prompt, blocked } = this.promptFor(this.focused);
    if (prompt === this.lastPrompt && blocked === this.lastBlocked) return;
    this.lastPrompt = prompt;
    this.lastBlocked = blocked;
    this.o.bus.publish('InteractionFocusChanged', { targetId: this.focused?.id ?? null, prompt, blocked });
  }
}
