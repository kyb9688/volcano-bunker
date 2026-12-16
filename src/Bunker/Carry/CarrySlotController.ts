/**
 * 1인칭 양손 운반 슬롯 (팝업 인벤토리 없음).
 * - 한 번에 하나만 든다: 양손이 차 있으면 다른 물체를 집을 수 없다.
 * - 집기: 물체 강체를 끄고 시각 메시를 뷰모델 카메라 앞 CarryAnchor(localOffset)로 pickupLiftDurationSec 동안 끌어온다.
 *   들고 걷는 동안 시선 회전 속도·보행 바운스에 따라 swayPosAmount 만큼 흔들리고 swayDampingLambda로 복귀한다.
 * - 설비에 놓기: ICarryReceiver.canReceive → receive (복원대 바이스·도크 슬롯·회수함·Step 6 투입구).
 * - G 내려놓기: 시선 앞 dropForwardMeters 지점 바닥을 레이로 찾고, 물체 상자가 겹치지 않으면 놓는다.
 *   막히면 dropMinForwardMeters로 한 번 더 시도하고, 그래도 막히면 다이제틱 안내만 띄운다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver } from '../../Core/Contracts/ICarryableItem.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import { QUERY_DROP_SURFACE } from '../../Core/Physics/CollisionGroups.ts';
import type { HumanRigConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import type { CarryProp } from './CarryProp.ts';

export interface CarryHolder {
  /** 시선 원점·전방 (월드). */
  eyeRay(outOrigin: THREE.Vector3, outForward: THREE.Vector3): void;
  readonly yaw: number;
  readonly yawRate: number;
  readonly pitchRate: number;
  readonly currentBobOffset: number;
  readonly physicsCollider: RAPIER.Collider | null;
}

export interface CarrySlotOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly config: HumanRigConfig;
  readonly holder: CarryHolder;
  /** 손에 든 물체가 붙는 1인칭 앵커 부모 (뷰모델 카메라: 벽에 파묻히지 않는다). */
  readonly anchorParent: THREE.Object3D;
  /** 메인 카메라: 집는 순간 물체의 화면 위치를 앵커 좌표로 옮길 때 쓴다. */
  readonly camera: THREE.Camera;
  readonly onPickup?: (item: CarryProp) => void;
  readonly onPutDown?: (item: CarryProp) => void;
  readonly onDeny?: () => void;
}

export type DropResult = { readonly ok: true; readonly forward: number } | { readonly ok: false; readonly reason: string };

/** 운반 흔들림 목표 오프셋: 시선 회전 반대 방향으로 밀리고, 보행 바운스만큼 위아래로. */
export function evaluateCarrySway(yawRate: number, pitchRate: number, bobOffset: number, amount: number): { x: number; y: number } {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  // yawRate > 0 = 왼쪽으로 회전 → 손의 물체는 늦게 따라와 화면 오른쪽(+x)으로 밀린다 (반대 방향 관성)
  return { x: clamp(yawRate * 0.35) * amount, y: clamp(pitchRate * 0.35) * amount * 0.6 - bobOffset * 0.5 };
}

export class CarrySlotController {
  private readonly o: CarrySlotOptions;
  private held: CarryProp | null = null;
  private liftT = 1;
  private readonly liftFrom = new THREE.Vector3();
  private readonly liftFromQuat = new THREE.Quaternion();
  private readonly anchor = new THREE.Vector3();
  private readonly sway = new THREE.Vector2();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();

  constructor(options: CarrySlotOptions) {
    this.o = options;
    const a = options.config.carryAnchor.localOffset;
    this.anchor.set(a[0], a[1], a[2]);
  }

  get heldItem(): CarryProp | null {
    return this.held;
  }

  get isHoldingItem(): boolean {
    return this.held !== null;
  }

  /** 현재 흔들림 오프셋 (검증용). */
  get swayOffset(): THREE.Vector2 {
    return this.sway;
  }

  /** 들기 애니메이션 진행도 (0~1). */
  get liftProgress(): number {
    return this.liftT;
  }

  canPickUp(item: CarryProp): { ok: boolean; reason: string } {
    if (this.held) return { ok: false, reason: '양손이 가득 찼습니다 — [G]로 먼저 내려놓으세요' };
    if (item.pickupLocked) return { ok: false, reason: `${item.displayName} — 설비에 고정되어 있습니다` };
    if (item.isCarried || item.isDisposed) return { ok: false, reason: '집을 수 없는 물체입니다' };
    return { ok: true, reason: '' };
  }

  pickUp(item: CarryProp): boolean {
    const check = this.canPickUp(item);
    if (!check.ok) {
      this.deny(check.reason);
      return false;
    }
    // 집는 순간의 물체 위치를 카메라 좌표로 바꿔 거기서부터 앵커까지 끌어온다
    item.visual.updateWorldMatrix(true, false);
    const cam = this.o.camera;
    cam.updateMatrixWorld();
    this.liftFrom.copy(item.visual.getWorldPosition(this.tmpVec));
    cam.worldToLocal(this.liftFrom);
    const camQuat = cam.getWorldQuaternion(new THREE.Quaternion());
    this.liftFromQuat.copy(camQuat.invert().multiply(item.visual.getWorldQuaternion(new THREE.Quaternion())));
    item.onPickedUp();
    item.visual.removeFromParent();
    this.o.anchorParent.add(item.visual);
    this.held = item;
    this.liftT = 0;
    this.sway.set(0, 0);
    this.place(0);
    this.o.onPickup?.(item);
    this.publish();
    return true;
  }

  /** 들고 있는 물체를 설비에 넣는다. */
  placeInto(receiver: ICarryReceiver): boolean {
    const item = this.held;
    if (!item) return false;
    const check = receiver.canReceive(item);
    if (!check.ok) {
      this.deny(check.reason);
      receiver.onReceiveDenied?.(item, check.reason);
      return false;
    }
    this.held = null;
    // Step 7: 받는 설비가 손에 보이던 자리에서부터 물체를 옮겨 갈 수 있게 시각 메시를 같은 화면 위치의 월드로 넘긴다
    const savedPos = item.visual.position.clone();
    const savedQuat = item.visual.quaternion.clone();
    const savedScale = item.visual.scale.clone();
    item.detachVisualToWorld(this.o.camera);
    if (!receiver.receive(item)) {
      // 받기 실패: 손에 그대로 둔다
      item.visual.removeFromParent();
      this.o.anchorParent.add(item.visual);
      item.visual.position.copy(savedPos);
      item.visual.quaternion.copy(savedQuat);
      item.visual.scale.copy(savedScale);
      this.held = item;
      this.deny('설비가 물체를 받지 못했습니다');
      return false;
    }
    this.o.onPutDown?.(item);
    this.publish();
    return true;
  }

  /** G: 시선 앞 바닥에 안전하게 내려놓는다. */
  drop(): DropResult {
    const item = this.held;
    if (!item) return { ok: false, reason: '들고 있는 물체가 없습니다' };
    const c = this.o.config.carryAnchor;
    for (const forward of [c.dropForwardMeters, c.dropMinForwardMeters]) {
      const spot = this.findDropSpot(item, forward);
      if (!spot) continue;
      this.held = null;
      item.onPlaced(spot, this.o.holder.yaw, 'dynamic');
      this.o.onPutDown?.(item);
      this.publish();
      return { ok: true, forward };
    }
    const reason = '내려놓을 공간이 없습니다 — 빈 바닥을 바라보세요';
    this.deny(reason);
    return { ok: false, reason };
  }

  /** 시선 앞 forward 거리의 바닥 지점 (벽 너머·겹침이면 null). */
  findDropSpot(item: CarryProp, forward: number): { x: number; y: number; z: number } | null {
    const R = this.o.rapier;
    const world = this.o.world;
    const human = this.o.holder.physicsCollider ?? undefined;
    this.o.holder.eyeRay(this.tmpOrigin, this.tmpForward);
    const flat = new THREE.Vector3(this.tmpForward.x, 0, this.tmpForward.z);
    if (flat.lengthSq() < 1e-6) flat.set(-Math.sin(this.o.holder.yaw), 0, -Math.cos(this.o.holder.yaw));
    flat.normalize();
    const [w, h, d] = item.size;
    const halfReach = Math.max(w, d) / 2;
    // 눈 → 내려놓을 지점 사이에 벽이 있으면 안 된다
    const wallHit = world.castRay(new R.Ray(this.tmpOrigin, flat), forward + halfReach, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DROP_SURFACE, human);
    if (wallHit) return null;
    const x = this.tmpOrigin.x + flat.x * forward;
    const z = this.tmpOrigin.z + flat.z * forward;
    const down = world.castRay(new R.Ray({ x, y: this.tmpOrigin.y, z }, { x: 0, y: -1, z: 0 }), this.tmpOrigin.y + 2, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DROP_SURFACE, human);
    if (!down) return null;
    const y = this.tmpOrigin.y - down.timeOfImpact;
    // 놓을 자리에 상자가 겹치면 안 된다 (살짝 띄워 바닥 자체는 제외)
    const yaw = this.o.holder.yaw;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const shape = new R.Cuboid(w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
    const blocking = world.intersectionWithShape({ x, y: y + h / 2 + 0.03, z }, { x: q.x, y: q.y, z: q.z, w: q.w }, shape, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DROP_SURFACE, human);
    if (blocking) return null;
    // 사람 캡슐과도 겹치면 안 된다
    if (human) {
      const ht = human.translation();
      const hr = (human.shape as RAPIER.Capsule).radius ?? 0.32;
      if (Math.hypot(ht.x - x, ht.z - z) < hr + halfReach) return null;
    }
    return { x, y, z };
  }

  /** 매 렌더 프레임: 들기 보간 + 흔들림. */
  update(dt: number): void {
    if (!this.held) return;
    const c = this.o.config.carryAnchor;
    this.liftT = Math.min(1, this.liftT + dt / c.pickupLiftDurationSec);
    const h = this.o.holder;
    const target = evaluateCarrySway(h.yawRate, h.pitchRate, h.currentBobOffset, c.swayPosAmount);
    const a = evaluateDampingAlpha(c.swayDampingLambda, dt);
    this.sway.x += (target.x - this.sway.x) * a;
    this.sway.y += (target.y - this.sway.y) * a;
    this.place(this.liftT);
  }

  /** 상태 전환 등으로 손에 든 물체를 즉시 내려놓아야 할 때 (발밑에 놓는다). */
  forceDropAtFeet(position: { x: number; y: number; z: number }): void {
    const item = this.held;
    if (!item) return;
    this.held = null;
    item.onPlaced(position, this.o.holder.yaw, 'dynamic');
    this.publish();
  }

  private place(t: number): void {
    const item = this.held!;
    const e = t * t * (3 - 2 * t);
    const target = this.tmpVec.copy(this.anchor);
    target.x += this.sway.x;
    target.y += this.sway.y;
    item.visual.position.copy(this.liftFrom).lerp(target, e);
    // 들린 물체는 앞을 보게 살짝 기울어진다 (아래를 내려다보는 손 위치)
    const settled = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0, this.sway.x * 4));
    item.visual.quaternion.copy(this.liftFromQuat).slerp(settled, e);
  }

  private deny(reason: string): void {
    this.o.onDeny?.();
    this.o.bus.publish('BunkerNotice', { text: reason, tone: 'warn' });
  }

  private publish(): void {
    const item = this.held;
    this.o.bus.publish('CarrySlotChanged', {
      itemId: item?.itemId ?? null,
      carryKind: item?.carryKind ?? null,
      label: item ? `${item.displayName}${item.payload.kind === 'RawMaterialCrate' ? ` ×${item.payload.units}` : ''}` : null,
      partId: item?.payload.kind === 'CarryablePart' ? item.payload.partId : null,
      partState: item?.payload.kind === 'CarryablePart' ? item.payload.partState : null,
    });
  }
}
