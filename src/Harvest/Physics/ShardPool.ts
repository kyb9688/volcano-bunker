import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import type RAPIER from '@dimforge/rapier3d-compat';
import { evaluateRandomCount, evaluateShardLaunchVelocity } from '../../Core/Formulas/HarvestFormulas.ts';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { GROUPS_SHARD } from '../../Core/Physics/CollisionGroups.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import { buildShardPrototypePoints } from '../Nodes/NodeShapes.ts';

type RapierModule = typeof RAPIER;

/** 파편을 뿜을 부피 (노드 바닥 중심 + 반지름·높이). */
export interface ShardSource {
  readonly basePosition: THREE.Vector3;
  readonly radius: number;
  readonly height: number;
  readonly material: THREE.Material;
  /** 파편 수 (없으면 설정 shardsPerNodeMin ~ Max). */
  readonly count?: number;
}

interface Slot {
  readonly body: RAPIER.RigidBody;
  readonly mesh: THREE.Mesh;
  collider: RAPIER.Collider | null;
  active: boolean;
  age: number;
  scale: number;
  spawnOrder: number;
}

const PROTOTYPE_COUNT = 8;

/**
 * Rapier 물리 파편 풀. 파쇄 순간 9~14개 다면체 파편을 노드 부피 안에서 꺼내
 * 바깥+위로 튀기고(달고나·도자기 껍질이 바사삭 깨지는 느낌), 수명(1.6s) 뒤 0.45s 동안 줄어들며 풀로 돌아간다.
 * 파편 충돌 그룹은 드론 캡슐과 분리해 길을 막지 않는다.
 */
export class ShardPool {
  readonly root = new THREE.Group();

  private readonly R: RapierModule;
  private readonly world: RAPIER.World;
  private readonly cfg: ChiselHarvestConfig['shatterPhysics'];
  private readonly rng: RandomSource;
  private readonly slots: Slot[] = [];
  private readonly prototypes: Array<{ points: THREE.Vector3[]; geometry: THREE.BufferGeometry }> = [];
  private readonly launch = { x: 0, y: 0, z: 0 };
  private spawnCounter = 0;
  private lastBurst = 0;

  constructor(rapier: RapierModule, world: RAPIER.World, config: ChiselHarvestConfig['shatterPhysics'], rng: RandomSource = Math.random) {
    this.R = rapier;
    this.world = world;
    this.cfg = config;
    this.rng = rng;
    this.root.name = 'ShardPool';
    const protoRng = createSeededRandom(4242);
    for (let i = 0; i < PROTOTYPE_COUNT; i++) {
      const points = buildShardPrototypePoints(protoRng, 8 + (i % 3));
      const geometry = new ConvexGeometry(points);
      geometry.computeVertexNormals();
      this.prototypes.push({ points, geometry });
    }
    for (let i = 0; i < config.shardPoolSize; i++) {
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.dynamic().setEnabled(false).setLinearDamping(0.15).setAngularDamping(0.6).setCanSleep(true),
      );
      const mesh = new THREE.Mesh(this.prototypes[i % PROTOTYPE_COUNT].geometry);
      mesh.visible = false;
      mesh.name = `Shard_${i}`;
      this.root.add(mesh);
      this.slots.push({ body, mesh, collider: null, active: false, age: 0, scale: 1, spawnOrder: 0 });
    }
  }

  get activeCount(): number {
    return this.slots.reduce((n, s) => n + (s.active ? 1 : 0), 0);
  }

  get lastBurstCount(): number {
    return this.lastBurst;
  }

  /** 활성 파편 위치 (검증용). */
  activePositions(): THREE.Vector3[] {
    return this.slots.filter((s) => s.active).map((s) => {
      const t = s.body.translation();
      return new THREE.Vector3(t.x, t.y, t.z);
    });
  }

  /** 노드 하나를 산산조각 낸다. 뿜은 파편 수를 돌려준다. */
  burst(source: ShardSource): number {
    const cfg = this.cfg;
    const count = source.count ?? evaluateRandomCount(cfg.shardsPerNodeMin, cfg.shardsPerNodeMax, this.rng());
    const sizeBase = (source.radius + source.height) * cfg.shardSizeRatio;
    for (let i = 0; i < count; i++) {
      const slot = this.acquire();
      const protoIndex = Math.floor(this.rng() * PROTOTYPE_COUNT) % PROTOTYPE_COUNT;
      const proto = this.prototypes[protoIndex];
      const scale = sizeBase * (0.6 + this.rng() * 0.6);
      // 노드 부피(반타원체) 안의 무작위 위치
      const a = this.rng() * Math.PI * 2;
      const rr = Math.sqrt(this.rng()) * source.radius * 0.72;
      const y = Math.max(scale * 0.4, (0.18 + this.rng() * 0.62) * source.height);
      const px = source.basePosition.x + Math.cos(a) * rr;
      const pz = source.basePosition.z + Math.sin(a) * rr;
      const py = source.basePosition.y + y;

      if (slot.collider) this.world.removeCollider(slot.collider, false);
      const scaled = new Float32Array(proto.points.length * 3);
      proto.points.forEach((p, k) => {
        scaled[k * 3] = p.x * scale;
        scaled[k * 3 + 1] = p.y * scale;
        scaled[k * 3 + 2] = p.z * scale;
      });
      const desc = (this.R.ColliderDesc.convexHull(scaled) ?? this.R.ColliderDesc.ball(scale * 0.4))
        .setDensity(2400)
        .setFriction(0.8)
        .setRestitution(0.28)
        .setCollisionGroups(GROUPS_SHARD)
        .setSolverGroups(GROUPS_SHARD);
      slot.collider = this.world.createCollider(desc, slot.body);

      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.rng() * 6.28, this.rng() * 6.28, this.rng() * 6.28));
      slot.body.setEnabled(true);
      slot.body.setTranslation({ x: px, y: py, z: pz }, true);
      slot.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      // 바깥 + 위로 (질량당 충격량 = 속도 변화)
      evaluateShardLaunchVelocity({ x: px - source.basePosition.x, z: pz - source.basePosition.z }, this.rng(), cfg, this.launch);
      slot.body.setLinvel(this.launch, true);
      const w = cfg.angularImpulseMax;
      slot.body.setAngvel({ x: (this.rng() * 2 - 1) * w, y: (this.rng() * 2 - 1) * w, z: (this.rng() * 2 - 1) * w }, true);

      slot.mesh.geometry = proto.geometry;
      slot.mesh.material = source.material;
      slot.mesh.scale.setScalar(scale);
      slot.mesh.visible = true;
      slot.scale = scale;
      slot.active = true;
      slot.age = 0;
      slot.spawnOrder = ++this.spawnCounter;
      this.syncMesh(slot);
    }
    this.lastBurst = count;
    return count;
  }

  /** 물리 스텝 뒤 매 프레임: 수명·축소 페이드·메시 동기화. */
  update(dt: number): void {
    const { shardLifetimeSec: life, shardFadeDurationSec: fade } = this.cfg;
    for (const slot of this.slots) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= life + fade) {
        this.release(slot);
        continue;
      }
      const fadeT = slot.age > life ? (slot.age - life) / fade : 0;
      slot.mesh.scale.setScalar(slot.scale * (1 - fadeT));
      this.syncMesh(slot);
    }
  }

  releaseAll(): void {
    for (const slot of this.slots) if (slot.active) this.release(slot);
  }

  private acquire(): Slot {
    const free = this.slots.find((s) => !s.active);
    if (free) return free;
    // 풀이 모자라면 가장 오래된 파편을 재사용
    const oldest = this.slots.reduce((a, b) => (a.spawnOrder < b.spawnOrder ? a : b));
    this.release(oldest);
    return oldest;
  }

  private release(slot: Slot): void {
    if (slot.collider) this.world.removeCollider(slot.collider, false);
    slot.collider = null;
    slot.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    slot.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    slot.body.setEnabled(false);
    slot.mesh.visible = false;
    slot.active = false;
  }

  private syncMesh(slot: Slot): void {
    const t = slot.body.translation();
    const r = slot.body.rotation();
    slot.mesh.position.set(t.x, t.y, t.z);
    slot.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}
