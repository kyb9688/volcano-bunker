/**
 * 운반 물체 공통 몸체: Rapier 동역학 상자 강체 + 월드 장면 시각 메시.
 * - 바닥에 있을 때: 동역학(dynamic) 강체로 쌓이고 굴러 떨어진다 (CCD 켬, CarryProp 충돌 그룹).
 * - 손에 들렸을 때: 강체를 끄고(setEnabled false) 시각 메시는 운반 슬롯이 1인칭 앵커로 옮긴다.
 * - 설비에 고정될 때(바이스·도크): 고정(fixed) 강체로 바꾸고 다시 집을 수 없게 잠근다.
 * 내려놓는 위치(position)는 물체 바닥 중심 기준이다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { CarryKind, CarryPayload, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import { GROUPS_CARRY_PROP } from '../../Core/Physics/CollisionGroups.ts';
import type { CarryItemsConfig, Vec3Tuple } from '../../Data/Configs/BunkerHangarConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export interface CarryPropContext {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly items: CarryItemsConfig;
  /** 바닥에 놓인 물체의 시각 메시가 붙는 월드 장면 부모. */
  readonly worldParent: THREE.Object3D;
  readonly visuals: boolean;
}

export abstract class CarryProp implements ICarryableItem {
  readonly itemId: string;
  abstract readonly carryKind: CarryKind;
  readonly visual = new THREE.Group();
  readonly size: Vec3Tuple;

  protected readonly ctx: CarryPropContext;
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private carried = false;
  private locked = false;
  private disposed = false;
  private readonly highlightMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly highlightBase: number[] = [];

  protected constructor(ctx: CarryPropContext, itemId: string, size: Vec3Tuple, massKg: number) {
    this.ctx = ctx;
    this.itemId = itemId;
    this.size = size;
    const R = ctx.rapier;
    this.body = ctx.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setLinearDamping(ctx.items.linearDamping)
        .setAngularDamping(ctx.items.angularDamping)
        .setCcdEnabled(true)
        .setCanSleep(true),
    );
    const volume = size[0] * size[1] * size[2];
    this.collider = ctx.world.createCollider(
      R.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
        .setDensity(massKg / volume)
        .setFriction(0.9)
        .setRestitution(0.02)
        .setCollisionGroups(GROUPS_CARRY_PROP)
        .setSolverGroups(GROUPS_CARRY_PROP),
      this.body,
    );
    this.visual.name = `CarryProp_${itemId}`;
    ctx.worldParent.add(this.visual);
  }

  abstract get displayName(): string;
  abstract get payload(): CarryPayload;
  /** 포커스 라벨 (예: "[E] 화산 슬래그 원석 바구니 들기 (10)"). */
  abstract get pickupPrompt(): string;

  get isCarried(): boolean {
    return this.carried;
  }

  /** 설비에 고정되어 다시 집을 수 없는가. */
  get pickupLocked(): boolean {
    return this.locked;
  }

  get colliderHandle(): number {
    return this.collider.handle;
  }

  get physicsCollider(): RAPIER.Collider {
    return this.collider;
  }

  get rigidBody(): RAPIER.RigidBody {
    return this.body;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** 물체 중심의 월드 위치. */
  worldCenter(out: THREE.Vector3): THREE.Vector3 {
    const t = this.body.translation();
    return out.set(t.x, t.y, t.z);
  }

  onPickedUp(): void {
    this.carried = true;
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setEnabled(false);
    this.setHighlight(false);
  }

  onPlaced(position: { x: number; y: number; z: number }, yawRad: number, settle: 'dynamic' | 'fixed'): void {
    const R = this.ctx.rapier;
    this.carried = false;
    this.locked = settle === 'fixed';
    this.body.setBodyType(settle === 'fixed' ? R.RigidBodyType.Fixed : R.RigidBodyType.Dynamic, true);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);
    this.body.setTranslation({ x: position.x, y: position.y + this.size[1] / 2, z: position.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setEnabled(true);
    this.visual.removeFromParent();
    this.ctx.worldParent.add(this.visual);
    this.visual.position.set(0, 0, 0);
    this.visual.quaternion.identity();
    this.visual.scale.setScalar(1);
    this.syncVisual();
  }

  /** 바닥에 있을 때 매 프레임: 강체 위치·회전을 시각 메시에 복사한다. */
  syncVisual(): void {
    if (this.carried || this.disposed) return;
    const t = this.body.translation();
    const r = this.body.rotation();
    this.visual.position.set(t.x, t.y, t.z);
    this.visual.quaternion.set(r.x, r.y, r.z, r.w);
  }

  setHighlight(on: boolean): void {
    this.highlightMaterials.forEach((m, i) => {
      if (on) {
        m.emissive.set(VolcanicPaletteTokens.RestorationCyan.hex.min);
        m.emissiveIntensity = Math.max(this.highlightBase[i], 0.35);
      } else {
        m.emissive.set(m.userData.baseEmissive ?? '#000000');
        m.emissiveIntensity = this.highlightBase[i];
      }
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ctx.world.removeRigidBody(this.body);
    this.visual.removeFromParent();
  }

  /** 하이라이트 대상 재질 등록 (외곽 셸). */
  protected registerHighlight(material: THREE.MeshStandardMaterial): void {
    material.userData.baseEmissive = `#${material.emissive.getHexString()}`;
    this.highlightMaterials.push(material);
    this.highlightBase.push(material.emissiveIntensity);
  }
}
