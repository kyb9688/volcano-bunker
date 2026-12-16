import * as THREE from 'three';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateCrackStage, evaluateRandomCount } from '../../Core/Formulas/HarvestFormulas.ts';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { CrustDropConfig, VolcanicCrustConfig } from '../../Data/Configs/VolcanicCrustConfig.ts';
import { crustZoneTuning } from '../../Data/Configs/VolcanicCrustConfig.ts';
import type { NodeDropConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { OreSpawnRequest } from '../Ore/MagneticOreDropSystem.ts';
import { createCrustMaterial } from './CrustMaterial.ts';
import type { HarvestTarget } from './HarvestTarget.ts';

/** 바닥 껍질 그리드를 깔 외부 구역 한 개의 범위 (ExteriorZonesConfig.zones에서 뽑는다). */
export interface CrustZoneSpec {
  readonly zoneId: string;
  /** 해치에서 −Z로 잰 거리 [시작, 끝] (m). 월드 z = −거리. */
  readonly zRangeMeters: readonly [number, number];
  readonly halfWidthMeters: number;
}

export interface VolcanicCrustFieldOptions {
  readonly bus: GameEventBus;
  readonly config: VolcanicCrustConfig;
  readonly zones: readonly CrustZoneSpec[];
  readonly groundHeightAt: (x: number, z: number) => number;
  /** false면 타일 로직만 두고 인스턴스 메시는 만들지 않는다 (Node 검증기). */
  readonly visuals?: boolean;
  readonly seed?: number;
}

export interface CrustStrikeResult {
  readonly tile: CrustTile;
  readonly result: HitResult;
  readonly point: THREE.Vector3;
}

interface ZoneGrid {
  readonly zoneId: string;
  readonly zStart: number;
  readonly zEnd: number;
  readonly halfWidth: number;
  readonly cols: number;
  readonly rows: number;
  readonly tiles: Array<CrustTile | null>;
}

interface CrustTileInit {
  readonly owner: VolcanicCrustField;
  readonly index: number;
  readonly zoneId: string;
  readonly col: number;
  readonly row: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly topY: number;
  readonly grassY: number;
  readonly maxDurability: number;
  readonly radiusMeters: number;
  readonly heightMeters: number;
  readonly crackStages: number;
  readonly shardMaterial: THREE.Material;
  readonly dropTable: readonly CrustDropConfig[];
  readonly seed: number;
  readonly baseYaw: number;
  readonly baseTiltX: number;
  readonly baseTiltZ: number;
  readonly baseScale: number;
  readonly tuftYaw: number;
  readonly tuftScale: number;
}

const SHAKE_DURATION = 0.17;
const REVEAL_DURATION = 0.22;

/**
 * 바닥 화산 껍질 타일 한 장.
 * HP와 균열 단계(0 → crackStages)를 갖고, 해머에 맞을 때마다 금이 깊어지며 흔들린다.
 * HP가 0이 되면 shattered가 되고 VolcanicCrustField가 아래의 1단계 정화 풀밭을 드러낸다.
 * HarvestTarget을 구현하므로 노드(BreakableVolcanicNode)와 같은 조준·타격 흐름을 탄다.
 */
export class CrustTile implements HarvestTarget {
  readonly targetKind = 'crust' as const;
  readonly nodeId: string;
  readonly index: number;
  readonly zoneId: string;
  readonly col: number;
  readonly row: number;
  readonly centerX: number;
  readonly centerZ: number;
  readonly basePosition: THREE.Vector3;
  readonly grassY: number;
  readonly radiusMeters: number;
  readonly heightMeters: number;
  readonly maxDurability: number;
  readonly requiredToolTier = 1;
  readonly drops: readonly NodeDropConfig[] = [];
  readonly partId = null;
  readonly shardMaterial: THREE.Material;
  readonly seed: number;
  readonly baseYaw: number;
  readonly baseTiltX: number;
  readonly baseTiltZ: number;
  readonly baseScale: number;
  readonly tuftYaw: number;
  readonly tuftScale: number;

  durability: number;
  stage = 0;
  shattered = false;
  targeted = false;
  shakeAge = 0;
  shakeAmp = 0;
  shaking = false;
  revealAge = 0;
  revealing = false;

  private readonly owner: VolcanicCrustField;
  private readonly crackStages: number;
  private readonly dropTable: readonly CrustDropConfig[];

  constructor(init: CrustTileInit) {
    this.owner = init.owner;
    this.index = init.index;
    this.zoneId = init.zoneId;
    this.col = init.col;
    this.row = init.row;
    this.nodeId = `CRUST_${init.zoneId}_${init.row}_${init.col}`;
    this.centerX = init.centerX;
    this.centerZ = init.centerZ;
    this.basePosition = new THREE.Vector3(init.centerX, init.topY, init.centerZ);
    this.grassY = init.grassY;
    this.radiusMeters = init.radiusMeters;
    this.heightMeters = init.heightMeters;
    this.maxDurability = init.maxDurability;
    this.durability = init.maxDurability;
    this.crackStages = init.crackStages;
    this.shardMaterial = init.shardMaterial;
    this.dropTable = init.dropTable;
    this.seed = init.seed;
    this.baseYaw = init.baseYaw;
    this.baseTiltX = init.baseTiltX;
    this.baseTiltZ = init.baseTiltZ;
    this.baseScale = init.baseScale;
    this.tuftYaw = init.tuftYaw;
    this.tuftScale = init.tuftScale;
  }

  get currentDurability(): number {
    return this.durability;
  }

  get crackStage(): number {
    return this.stage;
  }

  get isShattered(): boolean {
    return this.shattered;
  }

  canBeDamagedBy(toolTier: number): boolean {
    return toolTier >= this.requiredToolTier;
  }

  centroid(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.basePosition);
  }

  applyStrike(payload: StrikePayload): HitResult {
    if (this.shattered) {
      return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: 0, crackStage: this.crackStages, blockedByTier: false, shattered: false };
    }
    const before = this.durability;
    this.durability = Math.max(0, this.durability - Math.max(0, payload.damage));
    this.stage = evaluateCrackStage(this.durability / this.maxDurability, this.crackStages);
    const shatteredNow = this.durability <= 0;
    this.owner.onTileStruck(this, payload.hitPoint);
    if (shatteredNow) {
      this.shattered = true;
      this.targeted = false;
      this.owner.setTileHighlight(this, false);
      this.owner.onTileBroken(this);
    }
    return {
      nodeId: this.nodeId,
      damageApplied: before - this.durability,
      remainingDurability: this.durability,
      crackStage: this.stage,
      blockedByTier: false,
      shattered: shatteredNow,
    };
  }

  setTargeted(targeted: boolean): void {
    this.targeted = targeted && !this.shattered;
    this.owner.setTileHighlight(this, this.targeted);
  }

  /** 타일이 부서질 때 나올 원석 목록 (구역 드롭 표를 확률로 굴린다). */
  rollDrops(rng: RandomSource): OreSpawnRequest[] {
    const out: OreSpawnRequest[] = [];
    for (const d of this.dropTable) {
      if (rng() >= d.chance) continue;
      const count = evaluateRandomCount(d.minCount, d.maxCount, rng());
      for (let i = 0; i < count; i++) out.push({ type: d.materialType, unitWeight: d.unitWeight });
    }
    return out;
  }

  respawn(): void {
    this.durability = this.maxDurability;
    this.stage = 0;
    this.shattered = false;
    this.targeted = false;
    this.shakeAge = 0;
    this.shakeAmp = 0;
    this.shaking = false;
    this.revealAge = 0;
    this.revealing = false;
  }
}

/**
 * 바닥 화산 껍질 그리드 + 그 아래 1단계 정화 풀밭 레이어.
 * - 구역(1A 0~45m, 1B 45~100m, 1C 100~160m)마다 정사각 타일을 깐다 (해치 패드 주변은 비움).
 * - 껍질 타일: InstancedMesh 한 번에 5천여 장, 인스턴스 속성(aCrack·aHit·aSeed·aHighlight)으로 균열을 그린다.
 * - 풀밭: 같은 인덱스의 인스턴스드 그라운드 타일 + 인스턴스드 풀잎(blades)이 타일이 깨진 자리만 드러난다.
 * - 타일이 깨질 때마다 구역·전체 정화율을 PurificationProgress 이벤트로 발행한다 (HUD '정화율 %').
 */
export class VolcanicCrustField {
  readonly root = new THREE.Group();
  readonly tiles: readonly CrustTile[];
  readonly shardMaterial: THREE.MeshStandardMaterial;

  private readonly bus: GameEventBus;
  private readonly config: VolcanicCrustConfig;
  private readonly groundHeightAt: (x: number, z: number) => number;
  private readonly tileSize: number;
  private readonly grids = new Map<string, ZoneGrid>();
  private readonly zoneOrder: string[] = [];
  private readonly zoneTotals = new Map<string, number>();
  private readonly zonePurified = new Map<string, number>();
  private readonly shaking: CrustTile[] = [];
  private readonly revealing: CrustTile[] = [];

  // 시각 자원 (visuals=false면 null)
  private crustMesh: THREE.InstancedMesh | null = null;
  private grassMesh: THREE.InstancedMesh | null = null;
  private tuftMesh: THREE.InstancedMesh | null = null;
  private crackAttr: THREE.InstancedBufferAttribute | null = null;
  private hitAttr: THREE.InstancedBufferAttribute | null = null;
  private highlightAttr: THREE.InstancedBufferAttribute | null = null;
  private crustUniforms: { uTime: { value: number } } | null = null;

  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(options: VolcanicCrustFieldOptions) {
    this.bus = options.bus;
    this.config = options.config;
    this.groundHeightAt = options.groundHeightAt;
    this.tileSize = options.config.tileSizeMeters;
    this.root.name = 'VolcanicCrustField';

    const rng = createSeededRandom(options.seed ?? 20261216);
    this.shardMaterial = new THREE.MeshStandardMaterial({ color: '#6E655C', roughness: 0.95, metalness: 0.05, flatShading: true });
    const tiles: CrustTile[] = [];
    const cfg = options.config;
    let index = 0;

    for (const zone of options.zones) {
      const tuning = crustZoneTuning(cfg, zone.zoneId);
      const zStart = zone.zRangeMeters[0];
      const zEnd = zone.zRangeMeters[1];
      const halfWidth = zone.halfWidthMeters;
      const cols = Math.floor((2 * halfWidth) / this.tileSize);
      const rows = Math.floor((zEnd - zStart) / this.tileSize);
      const grid: ZoneGrid = {
        zoneId: zone.zoneId, zStart, zEnd, halfWidth, cols, rows,
        tiles: new Array<CrustTile | null>(cols * rows).fill(null),
      };
      this.grids.set(zone.zoneId, grid);
      this.zoneOrder.push(zone.zoneId);
      this.zoneTotals.set(zone.zoneId, 0);
      this.zonePurified.set(zone.zoneId, 0);

      for (let row = 0; row < rows; row++) {
        const centerZ = -(zStart + (row + 0.5) * this.tileSize);
        for (let col = 0; col < cols; col++) {
          const centerX = -halfWidth + (col + 0.5) * this.tileSize;
          if (Math.hypot(centerX, centerZ) < cfg.hatchClearRadiusMeters) continue;
          const groundY = options.groundHeightAt(centerX, centerZ);
          const tile = new CrustTile({
            owner: this, index, zoneId: zone.zoneId, col, row, centerX, centerZ,
            topY: groundY + cfg.crustTopOffsetMeters,
            grassY: groundY + cfg.purifiedOffsetMeters,
            maxDurability: tuning.tileDurability,
            radiusMeters: this.tileSize * 0.5,
            heightMeters: cfg.crustThicknessMeters,
            crackStages: cfg.crackStages,
            shardMaterial: this.shardMaterial,
            dropTable: tuning.drops,
            seed: rng() * 97,
            baseYaw: (rng() - 0.5) * 0.10,
            baseTiltX: (rng() - 0.5) * 0.03,
            baseTiltZ: (rng() - 0.5) * 0.03,
            baseScale: this.tileSize * 0.985,
            tuftYaw: rng() * Math.PI * 2,
            tuftScale: 0.85 + rng() * 0.5,
          });
          tiles.push(tile);
          grid.tiles[row * cols + col] = tile;
          this.zoneTotals.set(zone.zoneId, (this.zoneTotals.get(zone.zoneId) ?? 0) + 1);
          index++;
        }
      }
    }
    this.tiles = tiles;

    if (options.visuals !== false && tiles.length > 0) {
      const visuals = this.buildVisuals(tiles);
      this.crustMesh = visuals.crustMesh;
      this.grassMesh = visuals.grassMesh;
      this.tuftMesh = visuals.tuftMesh;
      this.crackAttr = visuals.crackAttr;
      this.hitAttr = visuals.hitAttr;
      this.highlightAttr = visuals.highlightAttr;
      this.crustUniforms = visuals.crustUniforms;
      this.root.add(visuals.crustMesh, visuals.grassMesh, visuals.tuftMesh);
    } else {
      this.crustMesh = null;
      this.grassMesh = null;
      this.tuftMesh = null;
      this.crackAttr = null;
      this.hitAttr = null;
      this.highlightAttr = null;
      this.crustUniforms = null;
    }
  }

  // ───────────── 조회 ─────────────

  get tileCount(): number {
    return this.tiles.length;
  }

  get purifiedCount(): number {
    let n = 0;
    for (const v of this.zonePurified.values()) n += v;
    return n;
  }

  get aliveCount(): number {
    return this.tiles.reduce((n, t) => n + (t.isShattered ? 0 : 1), 0);
  }

  /** 구역 정화율 0~1. */
  purificationFor(zoneId: string): number {
    const total = this.zoneTotals.get(zoneId) ?? 0;
    if (total <= 0) return 0;
    return (this.zonePurified.get(zoneId) ?? 0) / total;
  }

  overallPurification(): number {
    return this.tiles.length > 0 ? this.purifiedCount / this.tiles.length : 0;
  }

  /** 껍질 윗면 높이 (조준·충돌 판정 기준). */
  topHeightAt(x: number, z: number): number {
    return this.groundHeightAt(x, z) + this.config.crustTopOffsetMeters;
  }

  /** 해머 타격 반경 (ChiselPower 레벨 연동: 레벨이 오를수록 넓어진다). */
  hammerRadiusFor(powerLevel: number): number {
    const c = this.config;
    return Math.min(c.hammerMaxRadiusMeters, c.hammerBaseRadiusMeters + c.hammerRadiusPerPowerLevel * Math.max(0, powerLevel - 1));
  }

  tileAt(x: number, z: number): CrustTile | null {
    const d = -z;
    for (const grid of this.grids.values()) {
      if (d < grid.zStart || d >= grid.zEnd) continue;
      const col = Math.floor((x + grid.halfWidth) / this.tileSize);
      const row = Math.floor((d - grid.zStart) / this.tileSize);
      if (col < 0 || col >= grid.cols || row < 0 || row >= grid.rows) return null;
      return grid.tiles[row * grid.cols + col];
    }
    return null;
  }

  findAliveTileAt(x: number, z: number): CrustTile | null {
    const tile = this.tileAt(x, z);
    return tile && !tile.shattered ? tile : null;
  }

  /** (x, z) 주변 maxRadius 안의 가장 가까운 살아 있는 타일. */
  findNearestAliveTile(x: number, z: number, maxRadius: number): CrustTile | null {
    let best: CrustTile | null = null;
    let bestD = Infinity;
    for (const tile of this.tiles) {
      if (tile.shattered) continue;
      const dx = Math.max(Math.abs(x - tile.centerX) - tile.radiusMeters, 0);
      const dz = Math.max(Math.abs(z - tile.centerZ) - tile.radiusMeters, 0);
      const d = Math.hypot(dx, dz);
      if (d <= maxRadius && d < bestD) {
        bestD = d;
        best = tile;
      }
    }
    return best;
  }

  /** 디버그·검증용 요약. */
  debugSnapshot(): { totalTiles: number; purified: number; ratio: number; alive: number; zones: Array<{ zoneId: string; purified: number; total: number; ratio: number }> } {
    const purified = this.purifiedCount;
    return {
      totalTiles: this.tiles.length,
      purified,
      ratio: this.overallPurification(),
      alive: this.aliveCount,
      zones: this.zoneOrder.map((zoneId) => {
        const total = this.zoneTotals.get(zoneId) ?? 0;
        const p = this.zonePurified.get(zoneId) ?? 0;
        return { zoneId, purified: p, total, ratio: total > 0 ? p / total : 0 };
      }),
    };
  }

  // ───────────── 타격·정화 ─────────────

  /**
   * 해머 충격파: impactPoint 반경 radius 안의 살아 있는 타일을 모두 때린다.
   * 가장자리 타일은 aoeMinDamageRatio까지 선형 감쇠한 피해를 받는다. source(직접 맞은 타일)는 제외한다.
   */
  strikeArea(
    source: CrustTile | null,
    impactPoint: Vec3Like,
    radius: number,
    damage: number,
    toolTier: number,
    direction: Vec3Like,
    spreadsCracks = false,
    timestampSec = 0,
  ): CrustStrikeResult[] {
    const out: CrustStrikeResult[] = [];
    if (radius <= 0) return out;
    const floor = this.config.aoeMinDamageRatio;
    const normal = { x: 0, y: 1, z: 0 };
    for (const tile of this.tiles) {
      if (tile.shattered || tile === source) continue;
      const dx = Math.max(Math.abs(impactPoint.x - tile.centerX) - tile.radiusMeters, 0);
      const dz = Math.max(Math.abs(impactPoint.z - tile.centerZ) - tile.radiusMeters, 0);
      const dist = Math.hypot(dx, dz);
      if (dist > radius) continue;
      const factor = THREE.MathUtils.lerp(1, floor, THREE.MathUtils.clamp(dist / radius, 0, 1));
      const point = new THREE.Vector3(tile.centerX, tile.basePosition.y, tile.centerZ);
      const result = tile.applyStrike({
        damage: damage * factor,
        toolTier,
        hitPoint: point,
        hitNormal: normal,
        direction,
        spreadsCracks,
        timestampSec,
      });
      out.push({ tile, result, point });
    }
    return out;
  }

  /** (x, z) 위치의 살아 있는 타일 하나를 즉시 부순다 (노드·파츠 껍질이 깨져 그 아래 바닥이 드러날 때). */
  breakTileAt(x: number, z: number, toolTier: number, timestampSec: number): CrustTile | null {
    const tile = this.findAliveTileAt(x, z);
    if (!tile) return null;
    tile.applyStrike({
      damage: tile.currentDurability,
      toolTier,
      hitPoint: tile.basePosition,
      hitNormal: { x: 0, y: 1, z: 0 },
      direction: { x: 0, y: -1, z: 0 },
      spreadsCracks: false,
      timestampSec,
    });
    return tile.isShattered ? tile : null;
  }

  /** 타일이 맞을 때: 균열 속성 갱신 + 짧은 흔들림 시작. */
  onTileStruck(tile: CrustTile, hitPoint: Vec3Like): void {
    if (!this.crustMesh) return;
    tile.shakeAge = 0;
    const crack = Math.min(1, tile.crackStage / this.config.crackStages);
    tile.shakeAmp = 0.016 + 0.03 * crack;
    if (!tile.shaking) {
      tile.shaking = true;
      this.shaking.push(tile);
    }
    if (this.crackAttr) {
      this.crackAttr.setX(tile.index, crack);
      this.crackAttr.needsUpdate = true;
    }
    if (this.hitAttr) {
      const lx = THREE.MathUtils.clamp((hitPoint.x - tile.centerX) / this.tileSize, -0.5, 0.5);
      const lz = THREE.MathUtils.clamp((hitPoint.z - tile.centerZ) / this.tileSize, -0.5, 0.5);
      this.hitAttr.setXY(tile.index, lx, lz);
      this.hitAttr.needsUpdate = true;
    }
  }

  /** 타일이 부서졌을 때: 껍질 숨김 + 1단계 정화 풀밭·풀잎 드러냄 + 정화율 발행. */
  onTileBroken(tile: CrustTile): void {
    const next = (this.zonePurified.get(tile.zoneId) ?? 0) + 1;
    this.zonePurified.set(tile.zoneId, next);
    this.publishProgress(tile.zoneId);
    if (tile.targeted) {
      tile.targeted = false;
      this.setTileHighlight(tile, false);
    }
    if (!this.crustMesh) return;
    tile.shaking = false;
    this.crustMesh.setMatrixAt(tile.index, this.zeroMatrix);
    this.crustMesh.instanceMatrix.needsUpdate = true;
    if (this.grassMesh) {
      tile.revealAge = 0;
      if (!tile.revealing) {
        tile.revealing = true;
        this.revealing.push(tile);
      }
      this.writeGrass(tile, 0.25);
      this.grassMesh.instanceMatrix.needsUpdate = true;
    }
    if (this.tuftMesh) {
      this.writeTuft(tile);
      this.tuftMesh.instanceMatrix.needsUpdate = true;
    }
  }

  setTileHighlight(tile: CrustTile, on: boolean): void {
    if (!this.highlightAttr) return;
    this.highlightAttr.setX(tile.index, on ? 1 : 0);
    this.highlightAttr.needsUpdate = true;
  }

  /** 모든 타일을 처음 상태(껍질 덮이고 정화율 0)로 되돌린다. */
  respawnAll(): void {
    this.shaking.length = 0;
    this.revealing.length = 0;
    for (const id of this.zoneOrder) this.zonePurified.set(id, 0);
    for (const tile of this.tiles) {
      tile.respawn();
      if (!this.crustMesh) continue;
      this.writeCrustBase(tile);
      if (this.crackAttr) this.crackAttr.setX(tile.index, 0);
      if (this.hitAttr) this.hitAttr.setXY(tile.index, 0, 0);
      if (this.highlightAttr) this.highlightAttr.setX(tile.index, 0);
      if (this.grassMesh) this.grassMesh.setMatrixAt(tile.index, this.zeroMatrix);
      if (this.tuftMesh) this.tuftMesh.setMatrixAt(tile.index, this.zeroMatrix);
    }
    if (this.crustMesh) {
      this.crustMesh.instanceMatrix.needsUpdate = true;
      if (this.crackAttr) this.crackAttr.needsUpdate = true;
      if (this.hitAttr) this.hitAttr.needsUpdate = true;
      if (this.highlightAttr) this.highlightAttr.needsUpdate = true;
    }
    if (this.grassMesh) this.grassMesh.instanceMatrix.needsUpdate = true;
    if (this.tuftMesh) this.tuftMesh.instanceMatrix.needsUpdate = true;
    this.announce();
  }

  /** 구역별 현재 정화율을 모두 발행한다 (HUD 초기화·출격 시작). */
  announce(): void {
    for (const zoneId of this.zoneOrder) this.publishProgress(zoneId);
  }

  /** 매 프레임: 균열 셰이더 시간, 맞은 타일 흔들림, 드러나는 풀밭 팝 애니메이션. */
  update(dt: number, timeSec: number): void {
    if (this.crustUniforms) this.crustUniforms.uTime.value = timeSec;
    const crustMesh = this.crustMesh;
    if (!crustMesh) return;

    if (this.shaking.length > 0) {
      let crustDirty = false;
      for (let i = this.shaking.length - 1; i >= 0; i--) {
        const tile = this.shaking[i];
        if (!tile.shaking || tile.shattered) {
          tile.shaking = false;
          this.shaking.splice(i, 1);
          continue;
        }
        tile.shakeAge += dt;
        if (tile.shakeAge >= SHAKE_DURATION) {
          tile.shaking = false;
          this.shaking.splice(i, 1);
          this.writeCrustBase(tile);
          crustDirty = true;
          continue;
        }
        const decay = 1 - tile.shakeAge / SHAKE_DURATION;
        const wobble = Math.sin(tile.shakeAge * 62) * decay * tile.shakeAmp;
        this.tmpEuler.set(tile.baseTiltX + wobble, tile.baseYaw, tile.baseTiltZ + wobble * 0.6, 'YXZ');
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpPos.set(tile.basePosition.x, tile.basePosition.y + Math.abs(wobble) * 0.4, tile.basePosition.z);
        this.tmpScale.set(tile.baseScale, 1, tile.baseScale);
        this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        crustMesh.setMatrixAt(tile.index, this.tmpMatrix);
        crustDirty = true;
      }
      if (crustDirty) crustMesh.instanceMatrix.needsUpdate = true;
    }

    const grassMesh = this.grassMesh;
    if (this.revealing.length > 0 && grassMesh) {
      for (let i = this.revealing.length - 1; i >= 0; i--) {
        const tile = this.revealing[i];
        tile.revealAge += dt;
        const t = Math.min(1, tile.revealAge / REVEAL_DURATION);
        const eased = 1 - Math.pow(1 - t, 3);
        this.writeGrass(tile, 0.25 + 0.75 * eased);
        if (t >= 1) {
          tile.revealing = false;
          this.revealing.splice(i, 1);
        }
      }
      grassMesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const mesh of [this.crustMesh, this.grassMesh, this.tuftMesh]) {
      if (!mesh) continue;
      mesh.geometry.dispose();
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => m.dispose());
    }
    this.shardMaterial.dispose();
  }

  // ───────────── 내부 ─────────────

  private publishProgress(zoneId: string): void {
    const zoneTotal = this.zoneTotals.get(zoneId) ?? 0;
    const zonePurified = this.zonePurified.get(zoneId) ?? 0;
    const totalPurified = this.purifiedCount;
    const totalTiles = this.tiles.length;
    this.bus.publish('PurificationProgress', {
      zoneId,
      zonePurified,
      zoneTotal,
      zoneRatio: zoneTotal > 0 ? zonePurified / zoneTotal : 0,
      totalPurified,
      totalTiles,
      totalRatio: totalTiles > 0 ? totalPurified / totalTiles : 0,
    });
  }

  private buildVisuals(tiles: readonly CrustTile[]): {
    crustMesh: THREE.InstancedMesh;
    grassMesh: THREE.InstancedMesh;
    tuftMesh: THREE.InstancedMesh;
    crackAttr: THREE.InstancedBufferAttribute;
    hitAttr: THREE.InstancedBufferAttribute;
    highlightAttr: THREE.InstancedBufferAttribute;
    crustUniforms: { uTime: { value: number } };
  } {
    const n = tiles.length;
    const thickness = this.config.crustThicknessMeters;
    const crustLook = createCrustMaterial();

    // ── 껍질 타일 인스턴스 메시 ──
    const crustGeo = new THREE.BoxGeometry(1, thickness, 1);
    crustGeo.translate(0, -thickness * 0.5, 0);
    const crackAttr = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    const hitAttr = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    const highlightAttr = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    const seedAttr = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
    crackAttr.setUsage(THREE.DynamicDrawUsage);
    hitAttr.setUsage(THREE.DynamicDrawUsage);
    highlightAttr.setUsage(THREE.DynamicDrawUsage);
    for (const tile of tiles) seedAttr.setX(tile.index, tile.seed);
    crustGeo.setAttribute('aCrack', crackAttr);
    crustGeo.setAttribute('aHit', hitAttr);
    crustGeo.setAttribute('aHighlight', highlightAttr);
    crustGeo.setAttribute('aSeed', seedAttr);

    const crustMesh = new THREE.InstancedMesh(crustGeo, crustLook.material, n);
    crustMesh.name = 'VolcanicCrustTiles';
    crustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    crustMesh.frustumCulled = false;
    crustMesh.receiveShadow = true;

    // ── 1단계 정화 풀밭 (타일 아래 잔디 사각형) ──
    const grassGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const grassMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.96, metalness: 0, name: 'PurifiedGrass' });
    const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, n);
    grassMesh.name = 'PurifiedGrassLayer';
    grassMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    grassMesh.frustumCulled = false;
    grassMesh.receiveShadow = true;

    // ── 인스턴스드 풀잎·클로버 디테일 ──
    const tuftGeo = buildTuftGeometry();
    const tuftMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, metalness: 0, side: THREE.DoubleSide, flatShading: true, name: 'PurifiedGrassBlades' });
    const tuftMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, n);
    tuftMesh.name = 'PurifiedGrassBlades';
    tuftMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    tuftMesh.frustumCulled = false;

    const darkGreen = new THREE.Color('#3B732A');
    const lightGreen = new THREE.Color('#7DBB52');
    const tuftDark = new THREE.Color('#57A03E');
    const tuftLight = new THREE.Color('#B4EC7A');
    const color = new THREE.Color();
    for (const tile of tiles) {
      // 껍질 초기 자세
      this.tmpEuler.set(tile.baseTiltX, tile.baseYaw, tile.baseTiltZ, 'YXZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpPos.set(tile.basePosition.x, tile.basePosition.y, tile.basePosition.z);
      this.tmpScale.set(tile.baseScale, 1, tile.baseScale);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      crustMesh.setMatrixAt(tile.index, this.tmpMatrix);

      // 풀밭·풀잎은 껍질 아래 숨어 있다가 타일이 깨지면 드러난다
      grassMesh.setMatrixAt(tile.index, this.zeroMatrix);
      tuftMesh.setMatrixAt(tile.index, this.zeroMatrix);
      const shade = tile.seed / 97;
      color.lerpColors(darkGreen, lightGreen, Math.min(1, Math.max(0, shade)));
      grassMesh.setColorAt(tile.index, color);
      color.lerpColors(tuftDark, tuftLight, Math.min(1, Math.max(0, (tile.tuftScale - 0.85) / 0.5)));
      tuftMesh.setColorAt(tile.index, color);
    }
    crustMesh.instanceMatrix.needsUpdate = true;
    grassMesh.instanceMatrix.needsUpdate = true;
    tuftMesh.instanceMatrix.needsUpdate = true;
    if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
    if (tuftMesh.instanceColor) tuftMesh.instanceColor.needsUpdate = true;

    return { crustMesh, grassMesh, tuftMesh, crackAttr, hitAttr, highlightAttr, crustUniforms: crustLook.uniforms };
  }

  private writeCrustBase(tile: CrustTile): void {
    const mesh = this.crustMesh;
    if (!mesh) return;
    this.tmpEuler.set(tile.baseTiltX, tile.baseYaw, tile.baseTiltZ, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpPos.set(tile.basePosition.x, tile.basePosition.y, tile.basePosition.z);
    this.tmpScale.set(tile.baseScale, 1, tile.baseScale);
    this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    mesh.setMatrixAt(tile.index, this.tmpMatrix);
  }

  private writeGrass(tile: CrustTile, scaleFactor: number): void {
    const mesh = this.grassMesh;
    if (!mesh) return;
    const s = this.config.tileSizeMeters * 1.01 * scaleFactor;
    this.tmpPos.set(tile.centerX, tile.grassY, tile.centerZ);
    this.tmpQuat.identity();
    this.tmpScale.set(s, 1, s);
    this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    mesh.setMatrixAt(tile.index, this.tmpMatrix);
  }

  private writeTuft(tile: CrustTile): void {
    const mesh = this.tuftMesh;
    if (!mesh) return;
    this.tmpEuler.set(0, tile.tuftYaw, 0, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpPos.set(tile.centerX, tile.grassY + 0.002, tile.centerZ);
    this.tmpScale.set(tile.tuftScale, tile.tuftScale, tile.tuftScale);
    this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    mesh.setMatrixAt(tile.index, this.tmpMatrix);
  }
}

/** 한 타일 위에 돋아나는 풀잎 다발: 띠 모양 잎 6장을 여러 방향으로 세운다 (약 0.1~0.19m). */
function buildTuftGeometry(): THREE.BufferGeometry {
  const rng = createSeededRandom(777);
  const pos: number[] = [];
  const blades = 6;
  for (let b = 0; b < blades; b++) {
    const yaw = (b / blades) * Math.PI + rng() * 0.6;
    const off = (rng() - 0.5) * 0.10;
    const ox = Math.cos(yaw + Math.PI / 2) * off;
    const oz = Math.sin(yaw + Math.PI / 2) * off;
    const w = 0.026 + rng() * 0.018;
    const h = 0.10 + rng() * 0.09;
    const bend = (rng() - 0.5) * 0.05;
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const px = -Math.sin(yaw);
    const pz = Math.cos(yaw);
    const lx = ox - px * w;
    const lz = oz - pz * w;
    const rx = ox + px * w;
    const rz = oz + pz * w;
    const mx = ox + dx * bend;
    const mz = oz + dz * bend;
    const mw = w * 0.55;
    const mlx = mx - px * mw;
    const mlz = mz - pz * mw;
    const mrx = mx + px * mw;
    const mrz = mz + pz * mw;
    const tipx = mx + dx * bend * 0.6;
    const tipz = mz + dz * bend * 0.6;
    pos.push(lx, 0, lz, rx, 0, rz, mrx, h * 0.55, mrz);
    pos.push(lx, 0, lz, mrx, h * 0.55, mrz, mlx, h * 0.55, mlz);
    pos.push(mlx, h * 0.55, mlz, mrx, h * 0.55, mrz, tipx, h, tipz);
  }
  // 작은 클로버 잎 한 장 (납작한 삼각형 3장)
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    const cx = Math.cos(a) * 0.045;
    const cz = Math.sin(a) * 0.045;
    const r = 0.03;
    const p1x = cx + Math.cos(a) * r;
    const p1z = cz + Math.sin(a) * r;
    const p2x = cx + Math.cos(a + 2.2) * r;
    const p2z = cz + Math.sin(a + 2.2) * r;
    const p3x = cx + Math.cos(a - 2.2) * r;
    const p3z = cz + Math.sin(a - 2.2) * r;
    pos.push(cx, 0.012, cz, p1x, 0.02, p1z, p2x, 0.02, p2z);
    pos.push(cx, 0.012, cz, p2x, 0.02, p2z, p3x, 0.02, p3z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}
