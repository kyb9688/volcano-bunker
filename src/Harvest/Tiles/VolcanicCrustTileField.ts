import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import { evaluateCrackStage } from '../../Core/Formulas/HarvestFormulas.ts';
import { GROUPS_BREAKABLE_NODE } from '../../Core/Physics/CollisionGroups.ts';
import { findCrustTileType } from '../../Data/Configs/CrustTileConfig.ts';
import type { CrustTileConfig, CrustTileTypeConfig } from '../../Data/Configs/CrustTileConfig.ts';
import { findNodeType } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { VolcanicNodeTypeConfig, VolcanicNodesConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { VolcanicTileGridRegistry } from '../../Data/Models/VolcanicTileGridRegistry.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { CrustTilePlacement } from '../../World/Terrain/CrustTileLayout.ts';
import type { HarvestTarget, HarvestTargetKind, HarvestTargetSource } from '../Nodes/HarvestTarget.ts';
import { buildCrustTileGeometry, createCrustTileMaterial, TILE_CUE_CODE } from './CrustTileMaterial.ts';
import type { CrustTileUniforms } from './CrustTileMaterial.ts';

type RapierModule = typeof RAPIER;

/** 균열 단계별 셰이더 목표: [균열 퍼짐, 열압 발광]. */
const STAGE_VISUALS: Readonly<Record<number, readonly [number, number]>> = { 0: [0, 0], 1: [0.5, 1.0], 2: [1, 2.0] };
const VISUAL_LAMBDA = 16;
/** 윗면 베벨 깊이 계산용 기준 높이 (평균 두께 + 매립 깊이 근처). */
const REFERENCE_UNIT_HEIGHT = 0.28;

export interface CrustTileSquashParams {
  readonly scaleY: number;
  readonly springHz: number;
  readonly dampingRatio: number;
}

interface Chunk {
  readonly mesh: THREE.InstancedMesh;
  readonly state: THREE.InstancedBufferAttribute;
  dirtyState: boolean;
  dirtyMatrix: boolean;
}

/**
 * 껍질 타일 한 칸 (HarvestTarget). 메시는 따로 없고, 소속 청크 InstancedMesh의 인스턴스 하나를 움직인다.
 * 콜라이더는 칸마다 고정 상자 하나 (드론 오토스텝·지면 레이·파편·조준이 같은 상자를 본다).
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

  /** @internal 필드가 관리하는 화면 상태 */
  crackVis = 0;
  heatVis = 0;
  highlightVis = 0;
  squash = 1;
  squashVel = 0;
  animating = false;

  private readonly field: VolcanicCrustTileField;
  readonly chunkIndex: number;
  readonly instanceIndex: number;
  private durability: number;
  private stage = 0;
  private shattered = false;
  private targeted = false;

  constructor(field: VolcanicCrustTileField, placement: CrustTilePlacement, type: VolcanicNodeTypeConfig, tileType: CrustTileTypeConfig, collider: RAPIER.Collider, chunkIndex: number, instanceIndex: number) {
    this.field = field;
    this.placement = placement;
    this.nodeId = placement.tileId;
    this.type = { ...type, heightMeters: placement.heightMeters, radiusMeters: field.tileSize * 0.5 };
    this.tileType = tileType;
    this.targetKind = tileType.cue === 'none' || tileType.cue === 'scrap' ? 'tile' : 'special';
    this.basePosition = new THREE.Vector3(placement.x, placement.groundY, placement.z);
    this.topY = placement.groundY + placement.heightMeters;
    this.collider = collider;
    this.chunkIndex = chunkIndex;
    this.instanceIndex = instanceIndex;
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
    if (this.shattered) return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: 0, crackStage: this.field.crackStages, blockedByTier: false, shattered: false };
    if (payload.toolTier < this.type.requiredToolTier) {
      return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: this.durability, crackStage: this.stage, blockedByTier: true, shattered: false };
    }
    const before = this.durability;
    this.durability = Math.max(0, this.durability - Math.max(0, payload.damage));
    this.stage = evaluateCrackStage(this.durability / this.type.maxDurability, this.field.crackStages);
    const shatteredNow = this.durability <= 0;
    if (shatteredNow) {
      this.shattered = true;
      this.targeted = false;
      this.field.clear(this);
    } else {
      this.field.punch(this);
    }
    return { nodeId: this.nodeId, damageApplied: before - this.durability, remainingDurability: this.durability, crackStage: this.stage, blockedByTier: false, shattered: shatteredNow };
  }

  /** 균열 단계의 셰이더 목표 [균열, 열압]. */
  get stageTarget(): readonly [number, number] {
    return STAGE_VISUALS[Math.min(2, this.stage)] ?? STAGE_VISUALS[2];
  }
}

export interface CrustTileFieldOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly config: CrustTileConfig;
  readonly nodes: VolcanicNodesConfig;
  readonly placements: readonly CrustTilePlacement[];
  readonly registry: VolcanicTileGridRegistry;
  readonly crackStages: number;
  readonly squash: CrustTileSquashParams;
  /** 화면 없이 물리·데이터만 (자동 검증기). */
  readonly visuals?: boolean;
}

/**
 * 대규모 개편: 1단계 바닥 전면 화산 껍질 타일 필드.
 * - 화면: 16×16 칸 청크마다 InstancedMesh 하나 (약 7천 장을 수십 번 그리기로). 인스턴스 속성 aState/aInfo로 균열·하이라이트·광맥.
 * - 물리: 칸마다 고정 상자 콜라이더 (BreakableNode 그룹 → 드론 오토스텝 0.28m로 올라타고, 파편이 튕기고, 조준 레이에 걸린다).
 * - 데이터: 걷어내면 VolcanicTileGridRegistry.markCleared → TileCleared 발행. 흙(또는 옛 도로·문명 바닥)이 드러난다.
 * - 타격 스케일 펀치: scaleY 0.80까지 눌렸다가 스프링으로 되돌아온다.
 */
export class VolcanicCrustTileField implements HarvestTargetSource {
  readonly root = new THREE.Group();
  readonly tileSize: number;
  readonly crackStages: number;
  readonly registry: VolcanicTileGridRegistry;

  private readonly world: RAPIER.World;
  private readonly config: CrustTileConfig;
  private readonly tiles: CrustTile[] = [];
  private readonly byHandle = new Map<number, CrustTile>();
  private readonly byGrid = new Map<number, CrustTile>();
  private readonly chunks: Chunk[] = [];
  private readonly active = new Set<CrustTile>();
  private readonly squash: CrustTileSquashParams;
  private readonly uniforms: CrustTileUniforms | null = null;
  private readonly shardMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly ruinPlates: THREE.InstancedMesh | null = null;
  private readonly ruinIndex = new Map<CrustTile, number>();
  private readonly steam: { points: THREE.Points; alive: THREE.BufferAttribute; material: THREE.ShaderMaterial; index: Map<CrustTile, number> } | null = null;
  private readonly visuals: boolean;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly scratch = new THREE.Vector3();
  private clearedSinceFrame = 0;
  private readonly clusterCache = new Map<string, { cleared: number; heads: CrustTile[] }>();

  constructor(o: CrustTileFieldOptions) {
    this.world = o.world;
    this.config = o.config;
    this.registry = o.registry;
    this.crackStages = o.crackStages;
    this.squash = o.squash;
    this.visuals = o.visuals ?? true;
    const g = o.config.grid;
    this.tileSize = g.tileSizeMeters;
    this.root.name = 'VolcanicCrustTileField';
    const R = o.rapier;
    const half = g.tileSizeMeters * 0.5;

    // 청크 묶기
    const chunkSize = g.chunkSizeTiles;
    const chunkOf = new Map<string, CrustTilePlacement[]>();
    for (const p of o.placements) {
      const key = `${Math.floor(p.gridX / chunkSize)}_${Math.floor(p.gridZ / chunkSize)}`;
      let list = chunkOf.get(key);
      if (!list) chunkOf.set(key, (list = []));
      list.push(p);
    }

    let geometry: THREE.BufferGeometry | null = null;
    let material: THREE.MeshStandardMaterial | null = null;
    if (this.visuals) {
      const bevelUnits = g.bevelMeters / REFERENCE_UNIT_HEIGHT;
      geometry = buildCrustTileGeometry(g.tileSizeMeters - g.seamGapMeters, g.bevelMeters, bevelUnits);
      const made = createCrustTileMaterial((g.tileSizeMeters - g.seamGapMeters) * 0.5, g.surfaceUndulationMeters, bevelUnits);
      material = made.material;
      this.uniforms = made.uniforms;
    }

    const tint = new THREE.Color();
    let chunkIndex = 0;
    for (const [key, list] of chunkOf) {
      let mesh: THREE.InstancedMesh | null = null;
      let state: THREE.InstancedBufferAttribute | null = null;
      if (this.visuals && geometry && material) {
        const geo = geometry.clone();
        state = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
        state.setUsage(THREE.DynamicDrawUsage);
        const info = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
        geo.setAttribute('aState', state);
        geo.setAttribute('aInfo', info);
        mesh = new THREE.InstancedMesh(geo, material, list.length);
        mesh.name = `CrustTileChunk_${key}`;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        list.forEach((p, i) => {
          const tileType = findCrustTileType(o.config, p.nodeTypeId);
          info.setXYZW(i, TILE_CUE_CODE[tileType.cue], o.config.zoneSeamGlow[p.zoneId] ?? 0.5, o.config.zoneVeinGlow[p.zoneId] ?? 1.5, p.seed);
          // 칸마다 밝기를 조금씩 달리해 격자 반복감을 지운다
          const v = 0.86 + p.seed * 0.26;
          mesh!.setColorAt(i, tint.setRGB(v, v * (0.97 + p.seed * 0.05), v * 0.96));
        });
        this.root.add(mesh);
      }
      const chunk: Chunk = { mesh: mesh!, state: state!, dirtyState: false, dirtyMatrix: false };
      this.chunks.push(chunk);
      list.forEach((p, i) => {
        const nodeType = findNodeType(o.nodes, p.nodeTypeId);
        const tileType = findCrustTileType(o.config, p.nodeTypeId);
        const sink = g.sinkMeters;
        const desc = R.ColliderDesc.cuboid(half, (p.heightMeters + sink) * 0.5, half)
          .setTranslation(p.x, p.groundY - sink + (p.heightMeters + sink) * 0.5, p.z)
          .setCollisionGroups(GROUPS_BREAKABLE_NODE)
          .setSolverGroups(GROUPS_BREAKABLE_NODE);
        const collider = o.world.createCollider(desc);
        const tile = new CrustTile(this, p, nodeType, tileType, collider, chunkIndex, i);
        this.tiles.push(tile);
        this.byHandle.set(collider.handle, tile);
        this.byGrid.set(gridKey(p.gridX, p.gridZ), tile);
        if (mesh) this.writeMatrix(tile);
      });
      if (mesh) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.computeBoundingBox();
      }
      chunkIndex++;
    }

    if (this.visuals) {
      this.ruinPlates = this.buildRuinPlates();
      this.steam = this.buildSteam();
    }
  }

  // ───────────── 조회 ─────────────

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

  /** 월드 (x, z)가 속한 칸의 타일 (비운 칸이면 undefined). */
  tileAt(x: number, z: number): CrustTile | undefined {
    return this.byGrid.get(gridKey(Math.floor(x / this.tileSize), Math.floor(-z / this.tileSize)));
  }

  targetForCollider(collider: RAPIER.Collider): CrustTile | undefined {
    return this.byHandle.get(collider.handle);
  }

  targetsWithin(point: Vec3Like, radius: number, exclude?: HarvestTarget): CrustTile[] {
    const out: Array<{ t: CrustTile; d: number }> = [];
    const reach = Math.ceil(radius / this.tileSize) + 1;
    const cx = Math.floor(point.x / this.tileSize);
    const cz = Math.floor(-point.z / this.tileSize);
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const t = this.byGrid.get(gridKey(cx + dx, cz + dz));
        if (!t || t === exclude || t.isShattered) continue;
        const d = t.centroid(this.scratch).distanceTo(point as THREE.Vector3Like);
        if (d <= radius) out.push({ t, d });
      }
    }
    return out.sort((a, b) => a.d - b.d).map((f) => f.t);
  }

  /** 반경 안 특수 타일 (월드 라벨용, 가까운 순). */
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
   * 대규모 개편: 같은 특수 타일 종류가 상하좌우로 붙은 덩어리(광맥)마다 대표 타일 하나 (덩어리 중심에 가장 가까운 미파괴 타일).
   * 스캐너가 광맥 하나에 핑 하나만 띄우도록 쓴다. 걷힌 타일 수가 바뀔 때만 다시 계산한다.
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
        for (const [dx, dz] of NEIGHBORS) {
          const n = this.byGrid.get(gridKey(t.placement.gridX + dx, t.placement.gridZ + dz));
          if (n && !seen.has(n) && !n.isShattered && n.type.nodeTypeId === nodeTypeId) {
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

  /** 마지막 update 이후 걷힌 타일 수 (디버그). */
  get clearedThisFrame(): number {
    return this.clearedSinceFrame;
  }

  /** 검증·디버그: 인스턴스 화면 상태. */
  instanceState(tile: CrustTile): { visible: boolean; scaleY: number; crack: number; heat: number; highlight: number } {
    const chunk = this.chunks[tile.chunkIndex];
    if (!chunk.mesh) return { visible: !tile.isShattered, scaleY: tile.squash, crack: tile.crackVis, heat: tile.heatVis, highlight: tile.highlightVis };
    chunk.mesh.getMatrixAt(tile.instanceIndex, this.matrix);
    this.matrix.decompose(this.pos, this.quat, this.scl);
    return { visible: this.scl.x > 1e-4, scaleY: tile.squash, crack: tile.crackVis, heat: tile.heatVis, highlight: tile.highlightVis };
  }

  ruinPlateVisible(tile: CrustTile): boolean {
    const i = this.ruinIndex.get(tile);
    if (i === undefined || !this.ruinPlates) return false;
    this.ruinPlates.getMatrixAt(i, this.matrix);
    this.matrix.decompose(this.pos, this.quat, this.scl);
    return this.scl.x > 1e-4;
  }

  // ───────────── 타일 → 필드 (CrustTile이 부른다) ─────────────

  /** @internal 조준·하이라이트 변화 → 애니메이션 대상에 넣는다. */
  wake(tile: CrustTile): void {
    tile.animating = true;
    this.active.add(tile);
  }

  /** @internal 균열 타격: 스케일 펀치(눌림) 시작. */
  punch(tile: CrustTile): void {
    tile.squash = this.squash.scaleY;
    tile.squashVel = 0;
    this.wake(tile);
  }

  /** @internal 완전히 걷어냄: 인스턴스 숨김, 콜라이더 끔, 레지스트리 갱신(TileCleared 발행), 바닥 드러냄. */
  clear(tile: CrustTile): void {
    tile.collider.setEnabled(false);
    this.active.delete(tile);
    tile.animating = false;
    const chunk = this.chunks[tile.chunkIndex];
    if (chunk.mesh) {
      this.matrix.makeScale(0, 0, 0);
      chunk.mesh.setMatrixAt(tile.instanceIndex, this.matrix);
      chunk.dirtyMatrix = true;
    }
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

  shardMaterialFor(tileType: CrustTileTypeConfig): THREE.MeshStandardMaterial {
    let m = this.shardMaterials.get(tileType.cue);
    if (!m) {
      const basalt = VolcanicPaletteTokens.VolcanicCrustBasalt.hex;
      const emissive = tileType.cue === 'magmaVein' ? VolcanicPaletteTokens.MoltenVeinGold.hex.max : VolcanicPaletteTokens.CrustSeamEmber.hex.min;
      m = new THREE.MeshStandardMaterial({
        color: tileType.cue === 'sulfurSteam' ? '#7A6A30' : tileType.cue === 'obsidianVein' ? '#1E1817' : basalt.max,
        roughness: tileType.cue === 'obsidianVein' ? 0.35 : 0.88,
        metalness: 0.02,
        flatShading: true,
        emissive,
        emissiveIntensity: tileType.cue === 'magmaVein' || tileType.cue === 'obsidianVein' ? 0.9 : 0.32,
      });
      this.shardMaterials.set(tileType.cue, m);
    }
    return m;
  }

  // ───────────── 갱신 ─────────────

  update(dt: number, timeSec: number): void {
    this.clearedSinceFrame = 0;
    if (this.uniforms) this.uniforms.uTime.value = timeSec;
    if (this.steam) this.steam.material.uniforms.uTime.value = timeSec;
    const k = 1 - Math.exp(-VISUAL_LAMBDA * dt);
    const omega = 2 * Math.PI * this.squash.springHz;
    const zeta = this.squash.dampingRatio;
    for (const tile of this.active) {
      const [crackT, heatT] = tile.stageTarget;
      tile.crackVis += (crackT - tile.crackVis) * k;
      tile.heatVis += (heatT - tile.heatVis) * k;
      tile.highlightVis += ((tile.isTargeted ? 1 : 0) - tile.highlightVis) * k;
      // 감쇠 스프링 (반-암시적 오일러): x'' = −ω²(x − 1) − 2ζω x'
      const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / sub;
      for (let s = 0; s < sub; s++) {
        tile.squashVel += (-omega * omega * (tile.squash - 1) - 2 * zeta * omega * tile.squashVel) * h;
        tile.squash += tile.squashVel * h;
      }
      const settled = Math.abs(tile.squash - 1) < 1e-3 && Math.abs(tile.squashVel) < 1e-2
        && Math.abs(crackT - tile.crackVis) < 1e-3 && Math.abs(heatT - tile.heatVis) < 1e-3
        && Math.abs((tile.isTargeted ? 1 : 0) - tile.highlightVis) < 1e-3;
      if (settled) {
        tile.squash = 1;
        tile.squashVel = 0;
        tile.crackVis = crackT;
        tile.heatVis = heatT;
        tile.highlightVis = tile.isTargeted ? 1 : 0;
        tile.animating = false;
      }
      const chunk = this.chunks[tile.chunkIndex];
      if (chunk.mesh) {
        chunk.state.setXYZW(tile.instanceIndex, tile.crackVis, tile.heatVis, tile.highlightVis, 0);
        chunk.dirtyState = true;
        this.writeMatrix(tile);
        chunk.dirtyMatrix = true;
      }
      if (!tile.animating) this.active.delete(tile);
    }
    for (const chunk of this.chunks) {
      if (!chunk.mesh) continue;
      if (chunk.dirtyState) {
        chunk.state.needsUpdate = true;
        chunk.dirtyState = false;
      }
      if (chunk.dirtyMatrix) {
        chunk.mesh.instanceMatrix.needsUpdate = true;
        chunk.dirtyMatrix = false;
      }
    }
  }

  dispose(): void {
    for (const t of this.tiles) this.world.removeCollider(t.collider, false);
    for (const c of this.chunks) c.mesh?.geometry.dispose();
    this.tiles.length = 0;
    this.byHandle.clear();
    this.byGrid.clear();
  }

  // ───────────── 내부 ─────────────

  private writeMatrix(tile: CrustTile): void {
    const chunk = this.chunks[tile.chunkIndex];
    if (!chunk.mesh || tile.isShattered) return;
    const p = tile.placement;
    const sink = this.config.grid.sinkMeters;
    const total = p.heightMeters + sink;
    // 눌림은 윗면이 내려가는 방향 (밑면 고정): 높이 = 매립 + 두께 × squash
    const scaleY = (sink + p.heightMeters * tile.squash) / total;
    this.quat.setFromAxisAngle(this.up, (p.rotationQuarter * Math.PI) / 2);
    this.pos.set(p.x, p.groundY - sink, p.z);
    this.scl.set(1, total * scaleY, 1);
    this.matrix.compose(this.pos, this.quat, this.scl);
    chunk.mesh.setMatrixAt(tile.instanceIndex, this.matrix);
  }

  private ruinPlateMatrix(tile: CrustTile, out: THREE.Matrix4): THREE.Matrix4 {
    const p = tile.placement;
    this.quat.setFromAxisAngle(this.up, (p.rotationQuarter * Math.PI) / 2);
    this.pos.set(p.x, p.groundY + 0.012, p.z);
    this.scl.set(1, 1, 1);
    return out.compose(this.pos, this.quat, this.scl);
  }

  /** 고철 타일을 걷으면 드러나는 옛 문명 바닥판 (슬레이트 + 노란 안전 줄무늬). 처음엔 모두 숨김. */
  private buildRuinPlates(): THREE.InstancedMesh | null {
    const list = this.tiles.filter((t) => t.tileType.surfaceAfter === 'EXPOSED_RUIN_FLOOR' && !t.placement.revealsExistingFloor);
    if (list.length === 0) return null;
    const w = this.tileSize - this.config.grid.seamGapMeters;
    const geometry = new THREE.PlaneGeometry(w, w).rotateX(-Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.78, metalness: 0.12 });
    const stripe = new THREE.Color(VolcanicPaletteTokens.IndustrialYellow.hex.min);
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uStripe = { value: stripe };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlateUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvPlateUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uStripe;\nvarying vec2 vPlateUv;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float band = step(vPlateUv.y, 0.16);
          float diag = step(0.5, fract((vPlateUv.x + vPlateUv.y) * 6.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, uStripe, band * diag * 0.85);
          float seam = step(0.97, max(fract(vPlateUv.x * 2.0), fract(vPlateUv.y * 2.0)));
          diffuseColor.rgb *= 1.0 - seam * 0.35;`,
        );
    };
    material.customProgramCacheKey = () => 'crust-ruin-plate-v1';
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name = 'CrustRuinPlates';
    mesh.receiveShadow = true;
    this.matrix.makeScale(0, 0, 0);
    list.forEach((t, i) => {
      this.ruinIndex.set(t, i);
      mesh.setMatrixAt(i, this.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    // 숨김 상태에서도 화면에 들어오면 그리도록 전체 범위를 경계로 둔다
    mesh.frustumCulled = false;
    this.root.add(mesh);
    return mesh;
  }

  /** 유황 분기 타일 위로 피어오르는 노란 김 (멀리서도 보이는 단서). */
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
      for (let k = 0; k < STEAM_PUFFS; k++) {
        const j = i * STEAM_PUFFS + k;
        const a = (k / STEAM_PUFFS) * Math.PI * 2 + t.placement.seed * 6;
        positions[j * 3] = t.placement.x + Math.cos(a) * 0.22;
        positions[j * 3 + 1] = t.topY;
        positions[j * 3 + 2] = t.placement.z + Math.sin(a) * 0.22;
        phases[j] = k / STEAM_PUFFS + t.placement.seed;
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
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#E8DDA0') } },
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

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function gridKey(x: number, z: number): number {
  return (x + 4096) * 8192 + (z + 4096);
}
