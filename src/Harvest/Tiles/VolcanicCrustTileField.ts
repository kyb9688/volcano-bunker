import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import { evaluateDamageStage, evaluateResidualGlow, evaluateStageFactor } from '../../Core/Formulas/HarvestFormulas.ts';
import { GROUPS_BREAKABLE_NODE } from '../../Core/Physics/CollisionGroups.ts';
import { findCrustTileType } from '../../Data/Configs/CrustTileConfig.ts';
import type { CrustTileConfig, CrustTileTypeConfig } from '../../Data/Configs/CrustTileConfig.ts';
import { findNodeType } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { VolcanicNodeTypeConfig, VolcanicNodesConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { VolcanicTileGridRegistry } from '../../Data/Models/VolcanicTileGridRegistry.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { CrustPbrMaterialFactory } from '../../Render/Textures/CrustPbrMaterialFactory.ts';
import { ProceduralPbrTextureFactory } from '../../Render/Textures/ProceduralPbrTextureFactory.ts';
import { TEMPLATE_STRIDE } from '../../World/Terrain/CrustTileLayout.ts';
import type { CrustStoneLayout, CrustTilePlacement } from '../../World/Terrain/CrustTileLayout.ts';
import type { HarvestTarget, HarvestTargetKind, HarvestTargetSource } from '../Nodes/HarvestTarget.ts';
import { createCrustTileMaterial, CrustCellTextures, TILE_CUE_CODE } from './CrustTileMaterial.ts';
import { CrustMineralProps } from './CrustMineralProps.ts';
import { CrustShardSwap } from './CrustShardSwap.ts';
import { ImageSyncedCrustGrid } from './ImageSyncedCrustGrid.ts';
import type { CrustTileUniforms } from './CrustTileMaterial.ts';

type RapierModule = typeof RAPIER;

const VISUAL_LAMBDA = 16;

export interface CrustTileSquashParams {
  readonly scaleY: number;
  readonly springHz: number;
  readonly dampingRatio: number;
}

/** 바닥 들썩임: 맞은 돌은 순간 centerMeters(−0.06m) 꺼졌다 복귀, 반경 안 주변 돌은 충격파로 +neighborMeters(0.03m) 바운스. */
export interface CrustTileBounceParams {
  readonly centerMeters: number;
  readonly neighborMeters: number;
  readonly neighborRadiusMeters: number;
  readonly springHz: number;
  readonly dampingRatio: number;
  /** 충격파가 퍼지는 속도 (멀수록 늦게 들썩인다). */
  readonly waveSpeedMps: number;
}

/** 감쇠 스프링에 속도 v0를 주었을 때 최대 변위 = v0 / ω × 이 값. */
function springImpulsePeak(zeta: number): number {
  const wd = Math.sqrt(Math.max(1e-6, 1 - zeta * zeta));
  return Math.exp((-zeta / wd) * Math.atan2(wd, zeta));
}

/** 가까우면 베벨·옆면까지, 이 거리(m)부터는 윗면만 그리는 LOD. */
const CRUST_LOD_DISTANCE = 22;

interface Chunk {
  readonly mesh: THREE.LOD | null;
  readonly tiles: CrustTile[];
}

/**
 * 지각 돌 하나 (HarvestTarget) = 텍스처 이미지 속 돌 하나. 메시는 소속 청크 병합 메시의 일부이고, 화면 상태는 데이터 텍스처 한 칸이다.
 * 콜라이더는 돌마다 고정 원기둥 하나 (드론 오토스텝·지면 레이·파편·조준이 같은 원기둥을 본다). 조회(tileAt)는 실제 돌 윤곽으로 한다.
 */
export class CrustTile implements HarvestTarget {
  readonly nodeId: string;
  readonly placement: CrustTilePlacement;
  readonly type: VolcanicNodeTypeConfig;
  readonly tileType: CrustTileTypeConfig;
  readonly targetKind: HarvestTargetKind;
  readonly partId = null;
  readonly basePosition: THREE.Vector3;
  readonly collider: RAPIER.Collider;
  /** 윗면 높이 (월드 y). */
  readonly topY: number;
  /** 전역 셀 번호 (데이터 텍스처 texel). */
  readonly cellIndex: number;
  readonly chunkIndex: number;

  /** @internal 필드가 관리하는 화면 상태 */
  crackVis = 0;
  heatVis = 0;
  highlightVis = 0;
  heaveVis = 0;
  squash = 1;
  squashVel = 0;
  /** 바닥 들썩임 세로 오프셋 (m, 스프링) + 충격파가 닿기까지 남은 시간과 그때 줄 속도. */
  bounceY = 0;
  bounceVel = 0;
  bounceDelay = 0;
  bounceKick = 0;
  /** 꺼진 그 프레임은 스프링을 돌리지 않는다 (−0.06m가 한 프레임은 그대로 그려지도록). */
  bounceFresh = false;
  animating = false;
  /** 첫 타격점 (셀 중심 기준 로컬 x, z). 균열이 여기서 뻗는다. */
  hitLocalX = 0;
  hitLocalZ = 0;

  private readonly field: VolcanicCrustTileField;
  private durability: number;
  private stage = 0;
  private shattered = false;
  private targeted = false;

  constructor(field: VolcanicCrustTileField, placement: CrustTilePlacement, type: VolcanicNodeTypeConfig, tileType: CrustTileTypeConfig, collider: RAPIER.Collider, cellIndex: number, chunkIndex: number) {
    this.field = field;
    this.placement = placement;
    this.nodeId = placement.tileId;
    this.type = { ...type, heightMeters: placement.heightMeters, radiusMeters: placement.outerRadius };
    this.tileType = tileType;
    this.targetKind = tileType.cue === 'none' || tileType.cue === 'scrap' ? 'tile' : 'special';
    this.basePosition = new THREE.Vector3(placement.x, placement.groundY, placement.z);
    this.topY = placement.groundY + placement.heightMeters;
    this.collider = collider;
    this.cellIndex = cellIndex;
    this.chunkIndex = chunkIndex;
    this.durability = type.maxDurability;
  }

  get shardMaterial(): THREE.Material {
    return this.field.shardMaterialFor(this.tileType);
  }

  get isShattered(): boolean {
    return this.shattered;
  }

  get isTargeted(): boolean {
    return this.targeted;
  }

  get crackStage(): number {
    return this.stage;
  }

  get requiredToolTier(): number {
    return this.type.requiredToolTier;
  }

  get maxDurability(): number {
    return this.type.maxDurability;
  }

  get currentDurability(): number {
    return this.durability;
  }

  centroid(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.placement.x, this.placement.groundY + this.placement.heightMeters * 0.5, this.placement.z);
  }

  setTargeted(targeted: boolean): void {
    const next = targeted && !this.shattered;
    if (next === this.targeted) return;
    this.targeted = next;
    this.field.wake(this);
  }

  applyStrike(payload: StrikePayload): HitResult {
    if (this.shattered) return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: 0, crackStage: this.field.stageCount, blockedByTier: false, shattered: false, stageCount: this.field.stageCount };
    if (payload.toolTier < this.type.requiredToolTier) {
      return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: this.durability, crackStage: this.stage, blockedByTier: true, shattered: false, stageCount: this.field.stageCount };
    }
    if (this.stage === 0) {
      // 첫 타격점: 균열의 시작점 (셀 안쪽 70%로 묶는다)
      let lx = payload.hitPoint.x - this.placement.x;
      let lz = payload.hitPoint.z - this.placement.z;
      const r = Math.hypot(lx, lz);
      const max = this.placement.innerRadius * 0.7;
      if (r > max) {
        lx *= max / r;
        lz *= max / r;
      }
      this.hitLocalX = lx;
      this.hitLocalZ = lz;
    }
    const before = this.durability;
    this.durability = Math.max(0, this.durability - Math.max(0, payload.damage));
    // 체력 비율 10% 단위 (타격 횟수와 무관): 업그레이드로 2타에 깨지든 10타에 깨지든 같은 식
    this.stage = evaluateDamageStage(this.durability, this.type.maxDurability, this.field.stageCount);
    const shatteredNow = this.durability <= 0;
    if (shatteredNow) {
      this.shattered = true;
      this.targeted = false;
      this.field.clear(this);
    } else {
      this.field.punch(this);
    }
    return {
      nodeId: this.nodeId,
      damageApplied: before - this.durability,
      remainingDurability: this.durability,
      crackStage: this.stage,
      blockedByTier: false,
      shattered: shatteredNow,
      stageCount: this.field.stageCount,
      residualGlow: this.residualGlow,
    };
  }

  /** 정규화 단계 계수 s = stage / 10 (셰이더 aDamage). */
  get damageFactor(): number {
    return evaluateStageFactor(this.stage, this.field.stageCount);
  }

  /** 잔열 발광 0 ~ 1 = s < 0.4 ? 0 : smoothstep(0.4, 0.9, s). */
  get residualGlow(): number {
    const d = this.field.destruction;
    return evaluateResidualGlow(this.damageFactor, d.glowStartFactor, d.glowFullFactor);
  }

  get cueCode(): number {
    return TILE_CUE_CODE[this.tileType.cue];
  }

  /** 완파 때 도구가 더할 소형 파편 수 (6~8). 돌 자체의 3~4조각은 필드가 물리 파편으로 날린다. */
  get shatterDebrisCount(): number {
    return this.field.debrisCountFor(this);
  }

  /** 화면 상태 목표 [정규화 단계 s, 잔열]. */
  get stageTarget(): readonly [number, number] {
    return [this.damageFactor, this.residualGlow];
  }
}

export interface CrustTileFieldOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly config: CrustTileConfig;
  readonly nodes: VolcanicNodesConfig;
  readonly placements: readonly CrustTilePlacement[];
  /** 이미지 돌 격자 (배치와 같은 원점). 월드 점 → 그 점을 덮는 돌. */
  readonly stones: CrustStoneLayout;
  readonly registry: VolcanicTileGridRegistry;
  readonly crackStages: number;
  readonly squash: CrustTileSquashParams;
  /** 바닥 들썩임 (없으면 끔). */
  readonly bounce?: CrustTileBounceParams;
  /** 화면 없이 물리·데이터만 (자동 검증기). */
  readonly visuals?: boolean;
}

/**
 * 1단계 바닥 전면 이미지 동기 화산 지각 (텍스처 이미지 속 돌 하나 = 깰 수 있는 돌 하나).
 * - 화면: 패치 청크마다 병합 메시 하나 (ImageSyncedCrustGrid, 돌 약 3만 5천 개를 수십 번 그리기로). 돌 상태는 데이터 텍스처 (균열 단계·열압·하이라이트·눌림·타격점·들썩임·보임).
 * - 물리: 셀마다 고정 원기둥 콜라이더 (BreakableNode 그룹).
 * - 데이터: 걷어내면 VolcanicTileGridRegistry.markCleared → TileCleared 발행. 흙(또는 옛 도로·문명 바닥)이 드러난다.
 * - 3타째(25%): 균열에서 열기 연기와 불씨가 피어오르고 셀이 들썩인다.
 */
export class VolcanicCrustTileField implements HarvestTargetSource {
  readonly root = new THREE.Group();
  readonly tileSize: number;
  readonly crackStages: number;
  /** 지각 돌 파괴 단계 수 (10: 체력 10% 단위). */
  readonly stageCount: number;
  readonly destruction: CrustTileConfig['destruction'];
  /** 지연 조각 스왑 (피해 입은 돌만 3~4조각 메시 → 완파 때 Rapier 파편). */
  readonly shardSwap: CrustShardSwap;
  readonly registry: VolcanicTileGridRegistry;
  readonly stones: CrustStoneLayout;

  private readonly world: RAPIER.World;
  private readonly tiles: CrustTile[] = [];
  private readonly byHandle = new Map<number, CrustTile>();
  private readonly byGrid = new Map<number, CrustTile>();
  private readonly chunks: Chunk[] = [];
  private readonly active = new Set<CrustTile>();
  private readonly squash: CrustTileSquashParams;
  private readonly bounceParams: CrustTileBounceParams | null;
  private readonly uniforms: CrustTileUniforms | null = null;
  private readonly textures: CrustCellTextures | null = null;
  private readonly shardMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly ruinPlates: THREE.InstancedMesh | null = null;
  private readonly ruinIndex = new Map<CrustTile, number>();
  private readonly steam: { points: THREE.Points; alive: THREE.BufferAttribute; material: THREE.ShaderMaterial; index: Map<CrustTile, number> } | null = null;
  private readonly heatSmoke: HeatSmoke | null = null;
  private readonly minerals: CrustMineralProps | null = null;
  private readonly visuals: boolean;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly scratch = new THREE.Vector3();
  private clearedSinceFrame = 0;
  private dirtyState = false;
  private dirtyHit = false;
  private timeSec = 0;
  private readonly clusterCache = new Map<string, { cleared: number; heads: CrustTile[] }>();
  /** 1m 칸 공간 해시 (반경 조회). */
  private readonly buckets = new Map<number, CrustTile[]>();
  private readonly debrisCount = new Map<CrustTile, number>();
  private lastShatterPiecesCount = 0;

  constructor(o: CrustTileFieldOptions) {
    this.world = o.world;
    this.registry = o.registry;
    this.crackStages = o.crackStages;
    this.stageCount = o.config.destruction.stageCount;
    this.destruction = o.config.destruction;
    this.squash = o.squash;
    this.bounceParams = o.bounce ?? null;
    this.visuals = o.visuals ?? true;
    const g = o.config.grid;
    this.tileSize = g.tileSizeMeters;
    this.stones = o.stones;
    this.root.name = 'VolcanicCrustTileField';
    const R = o.rapier;

    // 공간 청크 묶기 (chunkSizePatches × chunkSizePatches 패치)
    const chunkOf = new Map<string, CrustTilePlacement[]>();
    for (const p of o.placements) {
      const key = `${Math.floor(p.patchX / g.chunkSizePatches)}_${Math.floor(p.patchZ / g.chunkSizePatches)}`;
      let list = chunkOf.get(key);
      if (!list) chunkOf.set(key, (list = []));
      list.push(p);
    }

    let material: THREE.MeshStandardMaterial | null = null;
    let grid: ImageSyncedCrustGrid | null = null;
    const biggest = o.stones.cells.reduce((a, b) => (b.areaRatio > a.areaRatio ? b : a));
    this.shardSwap = new CrustShardSwap({
      rapier: R,
      world: o.world,
      destruction: o.config.destruction,
      cells: o.stones.cells,
      geometry: { patchSizeMeters: g.patchSizeMeters, sinkMeters: g.sinkMeters, bevelThicknessMeters: g.bevelThicknessMeters, bevelSizeMeters: g.bevelSizeMeters, sideUvCenter: biggest.uvCenter },
      seamGapMeters: g.seamGapMeters,
      visuals: this.visuals,
    });
    this.root.add(this.shardSwap.root, this.shardSwap.fragmentRoot);
    if (this.visuals) {
      grid = new ImageSyncedCrustGrid({
        patchSizeMeters: g.patchSizeMeters,
        sinkMeters: g.sinkMeters,
        bevelThicknessMeters: g.bevelThicknessMeters,
        bevelSizeMeters: g.bevelSizeMeters,
        sideUvCenter: biggest.uvCenter,
      });
      this.textures = new CrustCellTextures(o.placements.length);
      const made = createCrustTileMaterial(this.textures);
      material = made.material;
      this.uniforms = made.uniforms;
    }

    let cell = 0;
    let chunkIndex = 0;
    for (const [key, list] of chunkOf) {
      const chunkTiles: CrustTile[] = [];
      const inputs: Array<{ placement: CrustTilePlacement; cell: number }> = [];
      for (const p of list) {
        const nodeType = findNodeType(o.nodes, p.nodeTypeId);
        const tileType = findCrustTileType(o.config, p.nodeTypeId);
        const sink = g.sinkMeters;
        const desc = R.ColliderDesc.cylinder((p.heightMeters + sink) * 0.5, p.innerRadius + (p.outerRadius - p.innerRadius) * 0.35)
          .setTranslation(p.x, p.groundY - sink + (p.heightMeters + sink) * 0.5, p.z)
          .setCollisionGroups(GROUPS_BREAKABLE_NODE)
          .setSolverGroups(GROUPS_BREAKABLE_NODE);
        const collider = o.world.createCollider(desc);
        const tile = new CrustTile(this, p, nodeType, tileType, collider, cell, chunkIndex);
        this.tiles.push(tile);
        chunkTiles.push(tile);
        this.byHandle.set(collider.handle, tile);
        this.byGrid.set(gridKey(p.gridX, p.gridZ), tile);
        const bk = bucketKey(Math.floor(p.x), Math.floor(p.z));
        let bucket = this.buckets.get(bk);
        if (!bucket) this.buckets.set(bk, (bucket = []));
        bucket.push(tile);
        if (this.textures) {
          const t = this.textures;
          t.set(t.infoA, cell, p.x, p.z, p.groundY, p.outerRadius);
          t.set(t.infoB, cell, TILE_CUE_CODE[tileType.cue], p.tint, o.config.zoneVeinGlow[p.zoneId] ?? 1.5, p.seed);
          t.set(t.state, cell, 0, 0, 0, 1);
          t.set(t.hit, cell, 0, 0, 0, 1);
          inputs.push({ placement: p, cell });
        }
        cell++;
      }
      let mesh: THREE.LOD | null = null;
      if (material && grid) {
        mesh = new THREE.LOD();
        mesh.name = `CrustStoneChunk_${key}`;
        const near = new THREE.Mesh(grid.build(inputs), material);
        const far = new THREE.Mesh(grid.build(inputs, true), material);
        near.name = `CrustStoneChunkNear_${key}`;
        far.name = `CrustStoneChunkFar_${key}`;
        for (const m of [near, far]) m.receiveShadow = true;
        // LOD 거리는 청크 중심 기준이므로 청크 반지름(약 9.6m)만큼 더해 가까운 가장자리도 상세하게
        const box = near.geometry.boundingBox!;
        const center = box.getCenter(new THREE.Vector3());
        mesh.position.copy(center);
        near.position.copy(center).negate();
        far.position.copy(center).negate();
        mesh.addLevel(near, 0);
        mesh.addLevel(far, CRUST_LOD_DISTANCE + box.getSize(new THREE.Vector3()).length() * 0.5);
        this.root.add(mesh);
      }
      this.chunks.push({ mesh, tiles: chunkTiles });
      chunkIndex++;
    }
    if (this.textures) {
      for (const t of [this.textures.infoA, this.textures.infoB, this.textures.state, this.textures.hit]) t.needsUpdate = true;
    }

    if (this.visuals) {
      this.ruinPlates = this.buildRuinPlates();
      this.steam = this.buildSteam();
      this.heatSmoke = new HeatSmoke();
      this.root.add(this.heatSmoke.points);
      // 특수 돌 윗면에 박힌 3D 광물 (라벨 없음)
      this.minerals = new CrustMineralProps(
        this.tiles
          .filter((t) => t.tileType.cue !== 'none')
          .map((t) => ({ key: t, host: { cue: t.tileType.cue, x: t.placement.x, z: t.placement.z, topY: t.topY, innerRadius: t.placement.innerRadius, seed: t.placement.seed } })),
      );
      this.root.add(this.minerals.root);
      // 셰이더 예열: 조각 균열 재질 + 돌 종류별 파편 재질을 숨은 메시로 미리 두어 첫 타격·첫 파괴 때 컴파일 멈춤을 없앤다
      const first = this.tiles[0];
      if (first) this.shardSwap.createWarmupMesh(first);
      const warmGeometry = new THREE.TetrahedronGeometry(0.01);
      for (const type of o.config.tileTypes) {
        const warm = new THREE.Mesh(warmGeometry, this.shardMaterialFor(type));
        warm.name = `CrustShardMaterialWarmup_${type.cue}`;
        warm.visible = false;
        warm.castShadow = true;
        warm.frustumCulled = false;
        this.root.add(warm);
      }
    }
  }

  // ───────────── 조회 ─────────────

  /**
   * 품질 단계: 상세(베벨·옆면) LOD로 그리는 거리 배율 (1 = 기본). 낮추면 가까운 청크만 상세하게 그린다.
   * LOD 거리만 바꾸므로 셰이더 재컴파일이 없다.
   */
  setLodScale(scale: number): void {
    for (const chunk of this.chunks) {
      const far = chunk.mesh?.levels[1];
      if (!far) continue;
      const base = (far.object.userData.baseLodDistance ??= far.distance) as number;
      far.distance = base * scale;
    }
  }

  /** 품질 단계: 광물 소품이 그림자를 드리울지 (그림자 패스에 수십만 삼각형이 추가로 들어간다). */
  setMineralShadows(on: boolean): void {
    this.minerals?.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = on;
    });
  }

  get all(): readonly CrustTile[] {
    return this.tiles;
  }

  get count(): number {
    return this.tiles.length;
  }

  get chunkCount(): number {
    return this.chunks.length;
  }

  get intactCount(): number {
    return this.tiles.length - this.registry.cleared;
  }

  get(tileId: string): CrustTile | undefined {
    const cell = this.registry.get(tileId);
    return cell ? this.byGrid.get(gridKey(cell.gridX, cell.gridZ)) : undefined;
  }

  /** 격자 번호로 셀 찾기 (비운 칸이면 undefined). */
  atGrid(gridX: number, gridZ: number): CrustTile | undefined {
    return this.byGrid.get(gridKey(gridX, gridZ));
  }

  /** 월드 (x, z)를 덮는 돌 (실제 이미지 돌 윤곽으로 판정, 비운 자리면 undefined). */
  tileAt(x: number, z: number): CrustTile | undefined {
    const hit = this.stones.locate(x, z, (px, pz, t) => this.byGrid.has(gridKey(px * TEMPLATE_STRIDE + t, pz)));
    return hit ? this.byGrid.get(gridKey(hit[0] * TEMPLATE_STRIDE + hit[2], hit[1])) : undefined;
  }

  /** 이미지에서 맞닿은 돌 (있는 것만). */
  neighborsOf(tile: CrustTile): CrustTile[] {
    const out: CrustTile[] = [];
    const p = tile.placement;
    for (const [px, pz, t] of this.stones.neighbors(p.patchX, p.patchZ, p.templateIndex)) {
      const n = this.byGrid.get(gridKey(px * TEMPLATE_STRIDE + t, pz));
      if (n) out.push(n);
    }
    return out;
  }

  targetForCollider(collider: RAPIER.Collider): CrustTile | undefined {
    return this.byHandle.get(collider.handle);
  }

  targetsWithin(point: Vec3Like, radius: number, exclude?: HarvestTarget): CrustTile[] {
    const out: Array<{ t: CrustTile; d: number }> = [];
    const x0 = Math.floor(point.x - radius);
    const x1 = Math.floor(point.x + radius);
    const z0 = Math.floor(point.z - radius);
    const z1 = Math.floor(point.z + radius);
    for (let bz = z0; bz <= z1; bz++) {
      for (let bx = x0; bx <= x1; bx++) {
        for (const t of this.buckets.get(bucketKey(bx, bz)) ?? []) {
          if (t === exclude || t.isShattered) continue;
          const d = t.centroid(this.scratch).distanceTo(point as THREE.Vector3Like);
          if (d <= radius) out.push({ t, d });
        }
      }
    }
    return out.sort((a, b) => a.d - b.d).map((f) => f.t);
  }

  /** 반경 안 특수 셀 (가까운 순). */
  specialTilesNear(point: Vec3Like, radius: number, limit: number): CrustTile[] {
    const out: Array<{ t: CrustTile; d: number }> = [];
    for (const t of this.tiles) {
      if (t.isShattered || t.targetKind !== 'special') continue;
      const d = Math.hypot(t.placement.x - point.x, t.placement.z - point.z);
      if (d <= radius) out.push({ t, d });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, limit).map((f) => f.t);
  }

  /**
   * 같은 특수 셀 종류가 육각 이웃으로 붙은 덩어리(광맥)마다 대표 셀 하나 (덩어리 중심에 가장 가까운 미파괴 셀).
   * 걷힌 셀 수가 바뀔 때만 다시 계산한다.
   */
  clusterHeads(nodeTypeId: string): CrustTile[] {
    const cached = this.clusterCache.get(nodeTypeId);
    if (cached && cached.cleared === this.registry.cleared) return cached.heads;
    const seen = new Set<CrustTile>();
    const heads: CrustTile[] = [];
    for (const start of this.tiles) {
      if (seen.has(start) || start.isShattered || start.type.nodeTypeId !== nodeTypeId) continue;
      const group: CrustTile[] = [];
      const stack = [start];
      seen.add(start);
      while (stack.length > 0) {
        const t = stack.pop()!;
        group.push(t);
        for (const n of this.neighborsOf(t)) {
          if (!seen.has(n) && !n.isShattered && n.type.nodeTypeId === nodeTypeId) {
            seen.add(n);
            stack.push(n);
          }
        }
      }
      const cx = group.reduce((s, t) => s + t.placement.x, 0) / group.length;
      const cz = group.reduce((s, t) => s + t.placement.z, 0) / group.length;
      heads.push(group.reduce((best, t) => (Math.hypot(t.placement.x - cx, t.placement.z - cz) < Math.hypot(best.placement.x - cx, best.placement.z - cz) ? t : best)));
    }
    this.clusterCache.set(nodeTypeId, { cleared: this.registry.cleared, heads });
    return heads;
  }

  /** 마지막 update 이후 걷힌 셀 수 (디버그). */
  get clearedThisFrame(): number {
    return this.clearedSinceFrame;
  }

  /** 검증·디버그: 셀 화면 상태. crack = 균열 단계 0~3 (부드럽게), heave = 3타 들썩임. */
  instanceState(tile: CrustTile): { visible: boolean; mergedVisible: boolean; swapped: boolean; scaleY: number; crack: number; heat: number; highlight: number; heave: number } {
    let mergedVisible = !tile.isShattered && !this.shardSwap.has(tile);
    if (this.textures) mergedVisible = (this.textures.hit.image.data as Float32Array)[tile.cellIndex * 4 + 3] > 0.5;
    const swapped = this.shardSwap.has(tile);
    return { visible: mergedVisible || swapped, mergedVisible, swapped, scaleY: tile.squash, crack: tile.crackVis, heat: tile.heatVis, highlight: tile.highlightVis, heave: tile.heaveVis };
  }

  /** 검증·디버그: 하위 조각 상태 (벌어짐·기울기 현재값과 수식 목표값). */
  shardState(tile: CrustTile): ReturnType<CrustShardSwap['stateOf']> {
    return this.shardSwap.stateOf(tile);
  }

  /** 마지막 완파에서 물리 파편으로 날린 하위 조각 수. */
  get lastShatterPieces(): number {
    return this.lastShatterPiecesCount;
  }

  /** @internal 완파 때 도구가 더할 소형 파편 수 (돌마다 한 번 굴려 고정). */
  debrisCountFor(tile: CrustTile): number {
    let n = this.debrisCount.get(tile);
    if (n === undefined) this.debrisCount.set(tile, (n = this.shardSwap.rollExtraDebris()));
    return n;
  }

  ruinPlateVisible(tile: CrustTile): boolean {
    const i = this.ruinIndex.get(tile);
    if (i === undefined || !this.ruinPlates) return false;
    this.ruinPlates.getMatrixAt(i, this.matrix);
    this.matrix.decompose(this.pos, this.quat, this.scl);
    return this.scl.x > 1e-4;
  }

  /** stage 6~9 열기 연기·불티가 지금 나오는 돌 수 (검증용). */
  get smokingCount(): number {
    return this.heatSmoke?.activeCount ?? this.tiles.filter((t) => t.crackStage >= this.destruction.smokeMinStage && !t.isShattered).length;
  }

  // ───────────── 셀 → 필드 (CrustTile이 부른다) ─────────────

  /** @internal 조준·하이라이트 변화 → 애니메이션 대상에 넣는다. */
  wake(tile: CrustTile): void {
    tile.animating = true;
    this.active.add(tile);
  }

  /**
   * @internal 균열 타격: 눌림 펀치(scaleY 0.86) + 지연 조각 스왑(stage ≥ 1: 통합본 숨기고 3~4조각) + 셰이더 단계 갱신.
   * stage 6~9: 벌어진 틈에서 열기 연기·불티 (빈도 ∝ s).
   */
  punch(tile: CrustTile): void {
    tile.squash = this.squash.scaleY;
    tile.squashVel = 0;
    this.bounce(tile, true);
    if (tile.crackStage >= 1) {
      this.shardSwap.ensure(tile);
      this.shardSwap.hit(tile);
    }
    if (this.textures) {
      const t = this.textures;
      t.set(t.hit, tile.cellIndex, tile.hitLocalX, tile.hitLocalZ, tile.bounceY, this.shardSwap.has(tile) ? 0 : 1);
      this.dirtyHit = true;
    }
    if (tile.crackStage >= this.destruction.smokeMinStage) this.heatSmoke?.attach(tile, tile.damageFactor);
    this.wake(tile);
  }

  /**
   * 바닥 들썩임: 맞은 돌은 순간 아래로 푹 꺼졌다가 스프링으로 복귀(dipCenter), 반경 안 주변 돌(1~2칸)은
   * 거리만큼 늦게 도착한 충격파로 위로 살짝 들썩였다 가라앉는다 (최고 높이 neighborMeters, 멀수록 조금 약하게).
   */
  private bounce(center: CrustTile, dipCenter: boolean): void {
    const b = this.bounceParams;
    if (!b) return;
    if (dipCenter) {
      center.bounceY = b.centerMeters;
      center.bounceVel = 0;
      center.bounceFresh = true;
      center.bounceDelay = 0;
      center.bounceKick = 0;
      this.wake(center);
    }
    const omega = 2 * Math.PI * b.springHz;
    const peak = springImpulsePeak(b.dampingRatio);
    const cx = center.placement.x;
    const cz = center.placement.z;
    const near = Math.max(0.05, center.placement.outerRadius ?? 0.25);
    for (const n of this.targetsWithin(center.basePosition, b.neighborRadiusMeters + 0.4, center)) {
      const d = Math.hypot(n.placement.x - cx, n.placement.z - cz);
      if (d > b.neighborRadiusMeters) continue;
      const fall = 1 - 0.35 * Math.min(1, Math.max(0, (d - near) / Math.max(1e-3, b.neighborRadiusMeters - near)));
      n.bounceDelay = d / b.waveSpeedMps;
      n.bounceKick = ((b.neighborMeters * fall) * omega) / peak;
      this.wake(n);
    }
  }

  /** 검증·디버그: 들썩임 상태. */
  bounceState(tile: CrustTile): { y: number; vel: number; pending: boolean } {
    return { y: tile.bounceY, vel: tile.bounceVel, pending: tile.bounceDelay > 0 || tile.bounceKick !== 0 };
  }

  /** @internal 완전히 걷어냄: 셀 숨김, 콜라이더 끔, 레지스트리 갱신(TileCleared 발행), 바닥 드러냄. */
  clear(tile: CrustTile): void {
    // 완파: 벌어져 있던 그 3~4조각이 그대로 Rapier 물리 파편으로 (한 방 완파면 그 자리에서 조각을 만들어 바로 날린다)
    this.lastShatterPiecesCount = this.shardSwap.shatter(tile);
    this.bounce(tile, false);
    tile.bounceY = 0;
    tile.bounceVel = 0;
    tile.bounceDelay = 0;
    tile.bounceKick = 0;
    tile.collider.setEnabled(false);
    this.active.delete(tile);
    tile.animating = false;
    if (this.textures) {
      this.textures.set(this.textures.hit, tile.cellIndex, tile.hitLocalX, tile.hitLocalZ, 0, 0);
      this.dirtyHit = true;
    }
    this.heatSmoke?.detach(tile);
    this.minerals?.hide(tile);
    if (this.ruinPlates) {
      const i = this.ruinIndex.get(tile);
      if (i !== undefined) {
        this.ruinPlateMatrix(tile, this.matrix);
        this.ruinPlates.setMatrixAt(i, this.matrix);
        this.ruinPlates.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.steam) {
      const i = this.steam.index.get(tile);
      if (i !== undefined) {
        for (let k = 0; k < STEAM_PUFFS; k++) this.steam.alive.setX(i * STEAM_PUFFS + k, 0);
        this.steam.alive.needsUpdate = true;
      }
    }
    this.clearedSinceFrame++;
    this.registry.markCleared(tile.nodeId, tile.tileType.surfaceAfter);
  }

  /** 파편 재질: 돌과 같은 클린 알베도 이미지 PBR (특수 돌은 광맥 빛·색). */
  shardMaterialFor(tileType: CrustTileTypeConfig): THREE.MeshStandardMaterial {
    let m = this.shardMaterials.get(tileType.cue);
    if (!m) {
      const emissive = tileType.cue === 'magmaVein' ? VolcanicPaletteTokens.MoltenVeinGold.hex.max : '#FF4500';
      m = new THREE.MeshStandardMaterial({
        color: tileType.cue === 'sulfurSteam' ? '#B8A64A' : tileType.cue === 'obsidianVein' ? '#2A2830' : '#FFFFFF',
        roughness: 1,
        metalness: 1,
        flatShading: true,
        emissive,
        emissiveIntensity: tileType.cue === 'magmaVein' ? 0.9 : 0.18,
        name: `CrustShard_${tileType.cue}`,
      });
      if (this.visuals) {
        CrustPbrMaterialFactory.apply(m);
        m.flatShading = true;
        m.emissiveIntensity *= 0.6;
      } else {
        m.roughness = 0.9;
        m.metalness = 0.04;
      }
      this.shardMaterials.set(tileType.cue, m);
    }
    return m;
  }

  // ───────────── 갱신 ─────────────

  update(dt: number, timeSec: number): void {
    this.clearedSinceFrame = 0;
    this.timeSec = timeSec;
    if (this.uniforms) this.uniforms.uTime.value = timeSec;
    if (this.steam) this.steam.material.uniforms.uTime.value = timeSec;
    const k = 1 - Math.exp(-VISUAL_LAMBDA * dt);
    const omega = 2 * Math.PI * this.squash.springHz;
    const zeta = this.squash.dampingRatio;
    const tex = this.textures;
    for (const tile of this.active) {
      const [crackT, heatT] = tile.stageTarget;
      tile.crackVis += (crackT - tile.crackVis) * k;
      tile.heatVis += (heatT - tile.heatVis) * k;
      tile.highlightVis += ((tile.isTargeted ? 1 : 0) - tile.highlightVis) * k;
      // (옛 3타 셀 전체 들썩임은 하위 조각의 벌어짐·기울기·덜그럭으로 바뀌었다)
      const heaving = false;
      tile.heaveVis = 0;
      const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / sub;
      const bp = this.bounceParams;
      const bw = bp ? 2 * Math.PI * bp.springHz : 0;
      const bz = bp?.dampingRatio ?? 0;
      const holdBounce = tile.bounceFresh;
      if (holdBounce && dt > 0) tile.bounceFresh = false;
      for (let s = 0; s < sub; s++) {
        tile.squashVel += (-omega * omega * (tile.squash - 1) - 2 * zeta * omega * tile.squashVel) * h;
        tile.squash += tile.squashVel * h;
        if (tile.bounceKick !== 0) {
          tile.bounceDelay -= h;
          if (tile.bounceDelay <= 0) {
            tile.bounceVel += tile.bounceKick;
            tile.bounceKick = 0;
            tile.bounceDelay = 0;
          }
        }
        if (!holdBounce && (tile.bounceY !== 0 || tile.bounceVel !== 0)) {
          tile.bounceVel += (-bw * bw * tile.bounceY - 2 * bz * bw * tile.bounceVel) * h;
          tile.bounceY += tile.bounceVel * h;
        }
      }
      const bounceSettled = !tile.bounceFresh && !holdBounce && tile.bounceKick === 0 && Math.abs(tile.bounceY) < 2e-4 && Math.abs(tile.bounceVel) < 5e-3;
      if (bounceSettled) {
        tile.bounceY = 0;
        tile.bounceVel = 0;
      }
      const settled = !heaving && bounceSettled && Math.abs(tile.squash - 1) < 1e-3 && Math.abs(tile.squashVel) < 1e-2
        && Math.abs(crackT - tile.crackVis) < 1e-3 && Math.abs(heatT - tile.heatVis) < 1e-3
        && Math.abs((tile.isTargeted ? 1 : 0) - tile.highlightVis) < 1e-3 && Math.abs(tile.heaveVis) < 1e-3;
      if (settled) {
        tile.squash = 1;
        tile.squashVel = 0;
        tile.crackVis = crackT;
        tile.heatVis = heatT;
        tile.heaveVis = 0;
        tile.highlightVis = tile.isTargeted ? 1 : 0;
        tile.animating = false;
      }
      this.shardSwap.wake(tile);
      if (tex) {
        // 통합본 셰이더는 무손상 돌만 그린다 (피해 입은 돌은 조각으로 스왑돼 숨김): 균열·열압 0, 조준·눌림만
        tex.set(tex.state, tile.cellIndex, 0, 0, tile.highlightVis, tile.squash);
        // hit.z = 들썩임 세로 오프셋 (셰이더가 돌 전체를 위아래로 옮긴다)
        tex.set(tex.hit, tile.cellIndex, tile.hitLocalX, tile.hitLocalZ, tile.isShattered ? 0 : tile.bounceY, this.shardSwap.has(tile) || tile.isShattered ? 0 : 1);
        this.dirtyState = true;
        this.dirtyHit = true;
      }
      if (!tile.animating) this.active.delete(tile);
    }
    if (tex && this.dirtyState) {
      tex.state.needsUpdate = true;
      this.dirtyState = false;
    }
    if (tex && this.dirtyHit) {
      tex.hit.needsUpdate = true;
      this.dirtyHit = false;
    }
    this.shardSwap.update(dt);
    this.heatSmoke?.update(dt, this.timeSec);
    this.minerals?.update(timeSec);
  }

  /** 검증·디버그: 광물 소품 (종류별 수, 이 돌에 박힌 소품이 있는지·숨었는지). */
  mineralState(tile?: CrustTile): { counts: Record<string, number>; has: boolean; hidden: boolean } {
    return { counts: this.minerals?.counts() ?? {}, has: tile ? (this.minerals?.has(tile) ?? false) : false, hidden: tile ? (this.minerals?.isHidden(tile) ?? true) : true };
  }

  dispose(): void {
    for (const t of this.tiles) this.world.removeCollider(t.collider, false);
    for (const c of this.chunks) c.mesh?.levels.forEach((l) => (l.object as THREE.Mesh).geometry.dispose());
    this.textures?.dispose();
    this.shardSwap.dispose();
    this.tiles.length = 0;
    this.byHandle.clear();
    this.byGrid.clear();
  }

  // ───────────── 내부 ─────────────

  private ruinPlateMatrix(tile: CrustTile, out: THREE.Matrix4): THREE.Matrix4 {
    const p = tile.placement;
    this.quat.setFromAxisAngle(this.up, p.seed * Math.PI * 2);
    this.pos.set(p.x, p.groundY + 0.012, p.z);
    const r = p.innerRadius * 1.08;
    this.scl.set(r, 1, r);
    return out.compose(this.pos, this.quat, this.scl);
  }

  /** 고철 셀을 걷으면 드러나는 옛 문명 바닥판 조각 (콘크리트 PBR + 노란 안전 줄무늬). 처음엔 모두 숨김. */
  private buildRuinPlates(): THREE.InstancedMesh | null {
    const list = this.tiles.filter((t) => t.tileType.surfaceAfter === 'EXPOSED_RUIN_FLOOR' && !t.placement.revealsExistingFloor);
    if (list.length === 0) return null;
    const geometry = new THREE.CircleGeometry(1, 6).rotateX(-Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 1, metalness: 1, name: 'CrustRuinPlate' });
    ProceduralPbrTextureFactory.apply(material, 'concrete', 1.0);
    const stripe = new THREE.Color(VolcanicPaletteTokens.IndustrialYellow.hex.min);
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uStripe = { value: stripe };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlateUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvPlateUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uStripe;\nvarying vec2 vPlateUv;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float band = step(vPlateUv.y, 0.24);
          float diag = step(0.5, fract((vPlateUv.x + vPlateUv.y) * 6.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, uStripe * 0.8, band * diag * 0.8);`,
        );
    };
    material.customProgramCacheKey = () => 'crust-ruin-plate-v2';
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name = 'CrustRuinPlates';
    mesh.receiveShadow = true;
    this.matrix.makeScale(0, 0, 0);
    list.forEach((t, i) => {
      this.ruinIndex.set(t, i);
      mesh.setMatrixAt(i, this.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    this.root.add(mesh);
    return mesh;
  }

  /** 유황 분기 셀 위로 피어오르는 노란 김. */
  private buildSteam(): { points: THREE.Points; alive: THREE.BufferAttribute; material: THREE.ShaderMaterial; index: Map<CrustTile, number> } | null {
    const list = this.tiles.filter((t) => t.tileType.cue === 'sulfurSteam');
    if (list.length === 0) return null;
    const n = list.length * STEAM_PUFFS;
    const positions = new Float32Array(n * 3);
    const phases = new Float32Array(n);
    const alive = new Float32Array(n).fill(1);
    const index = new Map<CrustTile, number>();
    list.forEach((t, i) => {
      index.set(t, i);
      for (let q = 0; q < STEAM_PUFFS; q++) {
        const j = i * STEAM_PUFFS + q;
        const a = (q / STEAM_PUFFS) * Math.PI * 2 + t.placement.seed * 6;
        positions[j * 3] = t.placement.x + Math.cos(a) * 0.16;
        positions[j * 3 + 1] = t.topY;
        positions[j * 3 + 2] = t.placement.z + Math.sin(a) * 0.16;
        phases[j] = q / STEAM_PUFFS + t.placement.seed;
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    const aliveAttr = new THREE.BufferAttribute(alive, 1);
    geometry.setAttribute('aAlive', aliveAttr);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#E8D77A') } },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aAlive;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          float t = fract(uTime * 0.32 + aPhase);
          vec3 p = position + vec3(sin(t * 6.0 + aPhase * 9.0) * 0.12, t * 1.6, cos(t * 5.0 + aPhase * 7.0) * 0.12);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (90.0 + t * 160.0) / max(0.5, -mv.z);
          vAlpha = aAlive * smoothstep(0.0, 0.15, t) * (1.0 - t) * 0.42;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.1, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
    });
    const points = new THREE.Points(geometry, material);
    points.name = 'SulfurTileSteam';
    points.frustumCulled = false;
    this.root.add(points);
    return { points, alive: aliveAttr, material, index };
  }
}

const STEAM_PUFFS = 5;
const SMOKE_SLOTS = 10;
const SMOKE_PUFFS = 10;

/**
 * stage 6~9 돌의 벌어진 틈에서 피어오르는 얇은 열기 연기(회갈색) + 상승 불티(주황 점). 빈도 ∝ s. 돌 10개 슬롯을 돌려 쓴다.
 */
class HeatSmoke {
  readonly points: THREE.Points;
  private readonly slots: Array<CrustTile | null> = new Array(SMOKE_SLOTS).fill(null);
  private readonly origin: THREE.BufferAttribute;
  private readonly alive: THREE.BufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private next = 0;

  constructor() {
    const n = SMOKE_SLOTS * SMOKE_PUFFS;
    const phases = new Float32Array(n);
    const kinds = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      phases[i] = (i % SMOKE_PUFFS) / SMOKE_PUFFS + Math.floor(i / SMOKE_PUFFS) * 0.137;
      kinds[i] = i % SMOKE_PUFFS < 6 ? 0 : 1;
    }
    const geometry = new THREE.BufferGeometry();
    this.origin = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.origin.setUsage(THREE.DynamicDrawUsage);
    this.alive = new THREE.BufferAttribute(new Float32Array(n), 1);
    this.alive.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.origin);
    geometry.setAttribute('aAlive', this.alive);
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uSmoke: { value: new THREE.Color('#5A4A42') }, uEmber: { value: new THREE.Color('#FF6A1A') } },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aAlive;
        attribute float aKind;
        uniform float uTime;
        varying float vAlpha;
        varying float vKind;
        void main() {
          float speed = mix(0.45, 0.9, aKind);
          float t = fract(uTime * speed + aPhase);
          float rise = mix(0.55, 0.9, aKind);
          vec3 p = position + vec3(sin(t * 7.0 + aPhase * 13.0) * mix(0.08, 0.16, aKind), t * rise, cos(t * 6.0 + aPhase * 11.0) * mix(0.08, 0.16, aKind));
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = mix(60.0 + t * 140.0, 7.0 * (1.0 - t * 0.6), aKind) / max(0.5, -mv.z);
          vAlpha = aAlive * smoothstep(0.0, 0.1, t) * (1.0 - t) * mix(0.5, 1.0, aKind);
          vKind = aKind;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSmoke;
        uniform vec3 uEmber;
        varying float vAlpha;
        varying float vKind;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, mix(0.1, 0.25, vKind), d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(uSmoke, uEmber * 2.5, vKind), a);
        }`,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.name = 'CrustHeatSmoke';
    this.points.frustumCulled = false;
  }

  get activeCount(): number {
    return this.slots.filter((s) => s !== null).length;
  }

  /** 돌 하나에 연기·불티를 붙인다 (이미 붙어 있으면 세기만 갱신). intensity = s → 켜진 퍼프 수 ∝ s (빈도). */
  attach(tile: CrustTile, intensity: number): void {
    let slot = this.slots.indexOf(tile);
    if (slot < 0) {
      slot = this.slots.indexOf(null) >= 0 ? this.slots.indexOf(null) : this.next++ % SMOKE_SLOTS;
      this.slots[slot] = tile;
    }
    const p = tile.placement;
    const lit = Math.ceil(SMOKE_PUFFS * Math.min(1, Math.max(0, intensity)));
    for (let q = 0; q < SMOKE_PUFFS; q++) {
      const i = slot * SMOKE_PUFFS + q;
      // 벌어진 틈(타격점에서 뻗은 균열·조각 사이)에서 피어오른다
      const a = q * 2.399 + p.seed * 6;
      const r = 0.03 + (q % 3) * 0.06;
      this.origin.setXYZ(i, p.x + tile.hitLocalX * 0.5 + Math.cos(a) * r, tile.topY + 0.005, p.z + tile.hitLocalZ * 0.5 + Math.sin(a) * r);
      this.alive.setX(i, q < lit ? 1 : 0);
    }
    this.origin.needsUpdate = true;
    this.alive.needsUpdate = true;
  }

  detach(tile: CrustTile): void {
    const slot = this.slots.indexOf(tile);
    if (slot < 0) return;
    this.slots[slot] = null;
    for (let q = 0; q < SMOKE_PUFFS; q++) this.alive.setX(slot * SMOKE_PUFFS + q, 0);
    this.alive.needsUpdate = true;
  }

  update(_dt: number, timeSec: number): void {
    this.material.uniforms.uTime.value = timeSec;
  }
}

function bucketKey(x: number, z: number): number {
  return (x + 4096) * 8192 + (z + 4096);
}

function gridKey(x: number, z: number): number {
  return (x + 4096) * 8192 + (z + 4096);
}
