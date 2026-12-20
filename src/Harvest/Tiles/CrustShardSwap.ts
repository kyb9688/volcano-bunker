import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { evaluateRandomCount, evaluateShardSpread, evaluateShardTiltRad } from '../../Core/Formulas/HarvestFormulas.ts';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { CollisionLayer, GROUPS_SHARD, interactionGroups } from '../../Core/Physics/CollisionGroups.ts';
import type { CrustDestructionConfig } from '../../Data/Configs/CrustTileConfig.ts';
import type { LavaCrustCellTemplate } from '../../Data/Configs/LavaCrustCellsConfig.ts';
import { createShardCrackMaterial } from '../../Render/Textures/CrustPbrMaterialFactory.ts';
import type { CrustTilePlacement } from '../../World/Terrain/CrustTileLayout.ts';
import { buildShardGeometry, shardLocalShape } from './ImageSyncedCrustGrid.ts';
import type { ShardGeometryOptions, ShardLocalShape } from './ImageSyncedCrustGrid.ts';

type RapierModule = typeof RAPIER;

/** 막 튕겨 나가는 조각: 처음 잠깐은 지면하고만 부딪혀 맞닿은 이웃 돌·형제 조각에 걸려 되밀리지 않는다. */
const GROUPS_LAUNCHING_SHARD = interactionGroups(CollisionLayer.Shard, CollisionLayer.World);
/** 이웃 돌 높이(약 0.1m)를 넘어설 때까지의 시간. 그 뒤로는 보통 파편처럼 돌·파편과도 부딪힌다. */
const LAUNCH_CLEAR_SEC = 0.12;

/** 스왑 대상 돌이 알려 주는 것 (CrustTile). */
export interface ShardSwapStone {
  readonly placement: CrustTilePlacement;
  readonly cueCode: number;
  /** 정규화 단계 s (0 ~ 1). */
  readonly damageFactor: number;
  readonly crackStage: number;
  readonly hitLocalX: number;
  readonly hitLocalZ: number;
  /** 눌림 스프링 scaleY (필드가 돌린다). */
  readonly squash: number;
  /** 해머 들썩임 세로 오프셋 (m, 필드가 돌린다). */
  readonly bounceY?: number;
}

interface Piece {
  readonly pivot: THREE.Object3D;
  readonly mesh: THREE.Object3D;
  readonly geometry: THREE.BufferGeometry | null;
  readonly shape: ShardLocalShape;
  readonly outward: readonly [number, number];
  readonly tiltAxis: THREE.Vector3;
  /** 덜그럭 위상 (조각마다 다르게). */
  readonly phase: number;
}

interface Entry {
  readonly stone: ShardSwapStone;
  readonly group: THREE.Group;
  readonly pieces: Piece[];
  spreadVis: number;
  tiltVis: number;
  rattle: number;
  rattleTime: number;
}

interface Fragment {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  settledGroups: boolean;
  readonly mesh: THREE.Object3D | null;
  readonly geometry: THREE.BufferGeometry | null;
  /** 메시 로컬 좌표에서 물체 중심 (몸체 원점). */
  readonly center: THREE.Vector3;
  age: number;
}

export interface CrustShardSwapOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly destruction: CrustDestructionConfig;
  readonly cells: readonly LavaCrustCellTemplate[];
  readonly geometry: ShardGeometryOptions;
  readonly seamGapMeters: number;
  /** 화면 없이 물리·수치만 (자동 검증기). */
  readonly visuals: boolean;
  readonly rng?: RandomSource;
}

const VISUAL_LAMBDA = 14;

/**
 * 지연 조각 스왑 (Lazy Shard Swap).
 * - stage 0 (체력 100%): 돌은 청크 병합 메시(통합본) 안에만 있다 — 그리기 수 최소.
 * - stage ≥ 1 (첫 타격 직후): 그 돌만 통합본에서 숨기고, 같은 위치·회전에 3~4개 하위 조각 메시 그룹을 켠다.
 *   조각은 s(정규화 단계)로 spread = maxSpread·s^1.6 만큼 outwardDir로 벌어지고 tiltRad = maxTilt·s^1.8 만큼 tiltAxis로 기운다.
 *   타격마다 그룹이 scaleY 0.86으로 움찔, stage 8~9면 조각이 크게 덜그럭거린다.
 * - stage 10 (완파): 바로 그 조각 메시가 Rapier 동적 물체로 바뀌어 outwardDir + 위로 튕겨 나간다.
 * 피해 입은 소수의 돌만 조각으로 존재하므로 프레임 부담이 없다.
 */
export class CrustShardSwap {
  readonly root = new THREE.Group();
  readonly fragmentRoot = new THREE.Group();

  private readonly o: CrustShardSwapOptions;
  private readonly material: THREE.MeshStandardMaterial | null;
  private readonly entries = new Map<ShardSwapStone, Entry>();
  private readonly animating = new Set<Entry>();
  private readonly fragments: Fragment[] = [];
  private readonly rng: RandomSource;
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpV = new THREE.Vector3();
  private launched = 0;

  constructor(o: CrustShardSwapOptions) {
    this.o = o;
    this.rng = o.rng ?? createSeededRandom(8128);
    this.root.name = 'CrustShardSwap';
    this.fragmentRoot.name = 'CrustShardFragments';
    this.material = o.visuals
      ? createShardCrackMaterial({ glowColor: o.destruction.glowColor, glowStartFactor: o.destruction.glowStartFactor, glowFullFactor: o.destruction.glowFullFactor })
      : null;
  }

  /** 지금 조각으로 바뀌어 있는 돌 수. */
  get swappedCount(): number {
    return this.entries.size;
  }

  /** 날아가는 중인 조각 물리 파편 수. */
  get fragmentCount(): number {
    return this.fragments.length;
  }

  /** 지금까지 물리 파편으로 바꾼 조각 수 (검증용). */
  get launchedCount(): number {
    return this.launched;
  }

  /** 날아가는 조각 물리 파편의 월드 위치 (검증용). */
  fragmentPositions(): THREE.Vector3[] {
    return this.fragments.map((f) => {
      const t = f.body.translation();
      return new THREE.Vector3(t.x, t.y, t.z);
    });
  }

  /**
   * 셰이더 예열용 숨은 조각 메시 (그 돌의 첫 조각 모양). 첫 타격 때 균열 셰이더를 컴파일하느라 멈추지 않도록
   * 시작 시 미리 컴파일(main의 compileAsync)할 대상으로 둔다. 화면 없는 검증기에서는 null.
   */
  createWarmupMesh(stone: ShardSwapStone): THREE.Mesh | null {
    if (!this.material) return null;
    const p = stone.placement;
    const template = this.o.cells[p.templateIndex];
    const shape = shardLocalShape(template, template.subShards[0], this.o.geometry.patchSizeMeters, this.o.seamGapMeters, this.o.destruction.shardSeamGapMeters);
    const m = new THREE.Mesh(buildShardGeometry(shape, p, template, this.o.geometry), this.material);
    m.name = 'CrustShardWarmup';
    m.castShadow = true;
    m.receiveShadow = true;
    m.visible = false;
    m.frustumCulled = false;
    this.root.add(m);
    return m;
  }

  has(stone: ShardSwapStone): boolean {
    return this.entries.has(stone);
  }

  /** 첫 타격: 통합본 대신 하위 조각 그룹을 켠다 (이미 있으면 그대로). */
  ensure(stone: ShardSwapStone): void {
    if (this.entries.has(stone)) return;
    const p = stone.placement;
    const template = this.o.cells[p.templateIndex];
    const group = new THREE.Group();
    group.name = `CrustShards_${p.tileId}`;
    group.position.set(p.x, p.groundY, p.z);
    const pieces: Piece[] = template.subShards.map((sh, i) => {
      const shape = shardLocalShape(template, sh, this.o.geometry.patchSizeMeters, this.o.seamGapMeters, this.o.destruction.shardSeamGapMeters);
      const pivot = new THREE.Object3D();
      pivot.position.set(shape.centroid[0], 0, shape.centroid[1]);
      let mesh: THREE.Object3D;
      let geometry: THREE.BufferGeometry | null = null;
      if (this.material) {
        geometry = buildShardGeometry(shape, p, template, this.o.geometry);
        const m = new THREE.Mesh(geometry, this.material);
        m.castShadow = true;
        m.receiveShadow = true;
        m.name = `CrustShard_${p.tileId}_${sh.shardIndex}`;
        mesh = m;
      } else {
        mesh = new THREE.Object3D();
      }
      mesh.position.set(-shape.centroid[0], 0, -shape.centroid[1]);
      pivot.add(mesh);
      group.add(pivot);
      return {
        pivot,
        mesh,
        geometry,
        shape,
        outward: sh.outwardDir,
        tiltAxis: new THREE.Vector3(sh.tiltAxis[0], 0, sh.tiltAxis[1]).normalize(),
        phase: p.seed * 17 + i * 2.39,
      };
    });
    const entry: Entry = { stone, group, pieces, spreadVis: 0, tiltVis: 0, rattle: 0, rattleTime: 0 };
    this.entries.set(stone, entry);
    this.root.add(group);
    this.refreshAttributes(entry);
    this.animating.add(entry);
  }

  /** 단계가 바뀐 타격: 셰이더 속성(aDamage = s, 타격점) 갱신 + stage 8~9 덜그럭. */
  hit(stone: ShardSwapStone): void {
    const e = this.entries.get(stone);
    if (!e) return;
    this.refreshAttributes(e);
    if (stone.crackStage >= this.o.destruction.rattleMinStage) {
      e.rattle = 1;
      e.rattleTime = 0;
    }
    this.animating.add(e);
  }

  /** 검증·디버그: 조각 상태 (지금 화면의 벌어짐·기울기, 목표값). */
  stateOf(stone: ShardSwapStone): { swapped: boolean; pieces: number; spread: number; tiltRad: number; targetSpread: number; targetTiltRad: number; rattle: number } {
    const e = this.entries.get(stone);
    const d = this.o.destruction;
    const s = stone.damageFactor;
    return {
      swapped: !!e,
      pieces: e?.pieces.length ?? 0,
      spread: e?.spreadVis ?? 0,
      tiltRad: e?.tiltVis ?? 0,
      targetSpread: evaluateShardSpread(s, d.maxSpreadMeters, d.spreadExponent),
      targetTiltRad: evaluateShardTiltRad(s, d.maxTiltDeg, d.tiltExponent),
      rattle: e?.rattle ?? 0,
    };
  }

  /** 조각 월드 중심들 (검증용: 실제로 벌어졌는지). */
  pieceCenters(stone: ShardSwapStone): THREE.Vector3[] {
    const e = this.entries.get(stone);
    if (!e) return [];
    e.group.updateWorldMatrix(true, true);
    return e.pieces.map((pc) => pc.pivot.getWorldPosition(new THREE.Vector3()));
  }

  /**
   * 완파 (stage 10): 지금 벌어져 있던 그 조각들을 그대로 Rapier 동적 물체로 바꿔 outwardDir + 위로 튕긴다.
   * 조각 그룹이 없으면(한 방 완파) 먼저 만든다. 돌려주는 값 = 날린 조각 수.
   */
  shatter(stone: ShardSwapStone): number {
    this.ensure(stone);
    const e = this.entries.get(stone)!;
    this.refreshAttributes(e);
    this.apply(e, 0);
    const d = this.o.destruction;
    const R = this.o.rapier;
    const p = stone.placement;
    const h = p.heightMeters;
    e.group.updateWorldMatrix(true, true);
    for (const pc of e.pieces) {
      const c = new THREE.Vector3(pc.shape.centroid[0], h * 0.5, pc.shape.centroid[1]);
      const world = pc.mesh.matrixWorld;
      const start = c.clone().applyMatrix4(world);
      world.decompose(this.tmpV, this.tmpQ, new THREE.Vector3());
      // 충돌 모양: 조각 윤곽 위·아래 고리 (흙 위 부분만) — 몸체 원점 = 조각 중심
      const poly = pc.shape.polygon;
      const n = poly.length / 2;
      const hull = new Float32Array(n * 2 * 3);
      for (let i = 0; i < n; i++) {
        for (const [k, y] of [[0, 0.004], [1, h]] as const) {
          const q = (i * 2 + k) * 3;
          hull[q] = poly[i * 2] - c.x;
          hull[q + 1] = y - c.y;
          hull[q + 2] = poly[i * 2 + 1] - c.z;
        }
      }
      const out = this.tmpV.set(pc.outward[0], 0, pc.outward[1]).applyQuaternion(this.tmpQ);
      const sp = d.fragmentOutwardSpeed * (0.75 + this.rng() * 0.5);
      const up = d.fragmentUpSpeed * (0.8 + this.rng() * 0.4);
      const w = d.fragmentSpinMax;
      const body = this.o.world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(start.x, start.y + 0.01, start.z)
          .setRotation({ x: this.tmpQ.x, y: this.tmpQ.y, z: this.tmpQ.z, w: this.tmpQ.w })
          .setLinvel(out.x * sp, up, out.z * sp)
          // 바깥으로 넘어지는 회전 (기울기 축) + 무작위
          .setAngvel({ x: pc.tiltAxis.x * w * 0.6 + (this.rng() * 2 - 1) * w * 0.4, y: (this.rng() * 2 - 1) * w * 0.5, z: pc.tiltAxis.z * w * 0.6 + (this.rng() * 2 - 1) * w * 0.4 })
          .setLinearDamping(0.15)
          .setAngularDamping(0.5)
          .setCanSleep(true),
      );
      const desc = (R.ColliderDesc.convexHull(hull) ?? R.ColliderDesc.ball(Math.max(0.03, h * 0.5)))
        .setDensity(2400)
        .setFriction(0.8)
        .setRestitution(0.25)
        .setCollisionGroups(GROUPS_LAUNCHING_SHARD)
        .setSolverGroups(GROUPS_LAUNCHING_SHARD);
      const collider = this.o.world.createCollider(desc, body);
      let mesh: THREE.Object3D | null = null;
      if (pc.geometry) {
        mesh = pc.mesh;
        mesh.removeFromParent();
        this.fragmentRoot.add(mesh);
      }
      const f: Fragment = { body, collider, settledGroups: false, mesh, geometry: pc.geometry, center: c, age: 0 };
      this.syncFragment(f, 1);
      this.fragments.push(f);
      this.launched++;
    }
    e.group.removeFromParent();
    this.entries.delete(stone);
    this.animating.delete(e);
    return e.pieces.length;
  }

  /** 완파 때 함께 튈 소형 파편 수 (extraDebrisMin ~ Max). */
  rollExtraDebris(): number {
    return evaluateRandomCount(this.o.destruction.extraDebrisMin, this.o.destruction.extraDebrisMax, this.rng());
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-VISUAL_LAMBDA * dt);
    for (const e of this.animating) {
      const d = this.o.destruction;
      const s = e.stone.damageFactor;
      const spreadT = evaluateShardSpread(s, d.maxSpreadMeters, d.spreadExponent);
      const tiltT = evaluateShardTiltRad(s, d.maxTiltDeg, d.tiltExponent);
      e.spreadVis += (spreadT - e.spreadVis) * k;
      e.tiltVis += (tiltT - e.tiltVis) * k;
      if (e.rattle > 0) {
        e.rattleTime += dt;
        e.rattle = Math.max(0, 1 - e.rattleTime / 0.45);
      }
      this.apply(e, e.rattleTime);
      const settled = Math.abs(spreadT - e.spreadVis) < 1e-5 && Math.abs(tiltT - e.tiltVis) < 1e-5 && e.rattle === 0 && Math.abs(e.stone.squash - 1) < 1e-3 && Math.abs(e.stone.bounceY ?? 0) < 2e-4;
      if (settled) {
        e.spreadVis = spreadT;
        e.tiltVis = tiltT;
        this.apply(e, 0);
        this.animating.delete(e);
      }
    }
    const { fragmentLifetimeSec: life, fragmentFadeSec: fade } = this.o.destruction;
    for (let i = this.fragments.length - 1; i >= 0; i--) {
      const f = this.fragments[i];
      f.age += dt;
      if (!f.settledGroups && f.age >= LAUNCH_CLEAR_SEC) {
        f.collider.setCollisionGroups(GROUPS_SHARD);
        f.collider.setSolverGroups(GROUPS_SHARD);
        f.settledGroups = true;
      }
      if (f.age >= life + fade) {
        this.o.world.removeRigidBody(f.body);
        f.mesh?.removeFromParent();
        f.geometry?.dispose();
        this.fragments.splice(i, 1);
        continue;
      }
      this.syncFragment(f, f.age > life ? 1 - (f.age - life) / fade : 1);
    }
  }

  /** 필드의 눌림 스프링이 움직이는 동안 매 프레임 불린다. */
  wake(stone: ShardSwapStone): void {
    const e = this.entries.get(stone);
    if (e) this.animating.add(e);
  }

  dispose(): void {
    for (const e of this.entries.values()) for (const pc of e.pieces) pc.geometry?.dispose();
    for (const f of this.fragments) {
      this.o.world.removeRigidBody(f.body);
      f.geometry?.dispose();
    }
    this.entries.clear();
    this.fragments.length = 0;
    this.material?.dispose();
  }

  // ───────────── 내부 ─────────────

  private apply(e: Entry, rattleTime: number): void {
    const d = this.o.destruction;
    e.group.scale.set(1, e.stone.squash, 1);
    e.group.position.y = e.stone.placement.groundY + (e.stone.bounceY ?? 0);
    for (const pc of e.pieces) {
      // 덜그럭: 감쇠 진동으로 들썩 (조각마다 위상이 달라 불규칙)
      const shake = e.rattle * Math.sin(rattleTime * 42 + pc.phase);
      const lift = d.rattleAmplitudeMeters * e.rattle * (0.5 + 0.5 * Math.sin(rattleTime * 31 + pc.phase * 1.7));
      pc.pivot.position.set(pc.shape.centroid[0] + pc.outward[0] * e.spreadVis, lift, pc.shape.centroid[1] + pc.outward[1] * e.spreadVis);
      const tilt = e.tiltVis + THREE.MathUtils.degToRad(d.rattleTiltDeg) * shake;
      pc.pivot.quaternion.setFromAxisAngle(pc.tiltAxis, tilt);
    }
  }

  private refreshAttributes(e: Entry): void {
    if (!this.material) return;
    const st = e.stone;
    const p = st.placement;
    for (const pc of e.pieces) {
      const g = pc.geometry!;
      const dmg = g.getAttribute('aDamage') as THREE.BufferAttribute;
      const hit = g.getAttribute('aHitPointLocal') as THREE.BufferAttribute;
      const info = g.getAttribute('aStone') as THREE.BufferAttribute;
      for (let i = 0; i < dmg.count; i++) {
        dmg.setX(i, st.damageFactor);
        hit.setXY(i, st.hitLocalX, st.hitLocalZ);
        info.setXYZW(i, p.outerRadius, p.seed, p.tint, st.cueCode);
      }
      dmg.needsUpdate = true;
      hit.needsUpdate = true;
      info.needsUpdate = true;
    }
  }

  private syncFragment(f: Fragment, scale: number): void {
    if (!f.mesh) return;
    const t = f.body.translation();
    const r = f.body.rotation();
    this.tmpQ.set(r.x, r.y, r.z, r.w);
    // 메시 원점 = 몸체 위치 − 회전·축소된 중심 오프셋
    this.tmpV.copy(f.center).multiplyScalar(scale).applyQuaternion(this.tmpQ);
    f.mesh.position.set(t.x - this.tmpV.x, t.y - this.tmpV.y, t.z - this.tmpV.z);
    f.mesh.quaternion.copy(this.tmpQ);
    f.mesh.scale.setScalar(scale);
  }
}
