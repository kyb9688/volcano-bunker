import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { CrustTileConfig } from '../../Data/Configs/CrustTileConfig.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import type { LavaCrustCellsConfig } from '../../Data/Configs/LavaCrustCellsConfig.ts';
import { evaluateGroundHeight, PYLON_OFFSET_X } from './ExteriorLayout.ts';
import type { ExteriorLayout } from './ExteriorLayout.ts';

/** 템플릿 번호를 격자 X에 접어 넣는 폭 (패치 열 × 이 값 + 템플릿 번호). */
export const TEMPLATE_STRIDE = 64;

/** 화산 지각 돌 하나의 배치 (물리·화면·레지스트리가 함께 쓴다). */
export interface CrustTilePlacement {
  readonly tileId: string;
  /** 레지스트리 키: gridX = 패치 열 × 64 + 템플릿 번호, gridZ = 패치 행. */
  readonly gridX: number;
  readonly gridZ: number;
  /** 돌 중심(이미지 속 돌의 넓이 무게중심) 월드 (x, z) + 그 자리 흙 바닥 높이 groundY. */
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  /** 흙 바닥에서 돌 윗면까지 높이 (0.07~0.095m ± 0.015). */
  readonly heightMeters: number;
  readonly zoneId: string;
  readonly nodeTypeId: string;
  /** 하위 호환 (0 고정: 이미지 정렬을 지키려고 돌을 돌리지 않는다). */
  readonly rotationQuarter: number;
  /** 균열 무늬·명도 시드 0~1. */
  readonly seed: number;
  /** 돌마다 명도 변조 (tintMin~tintMax). */
  readonly tint: number;
  readonly revealsExistingFloor: boolean;
  /** 이미지 돌 템플릿 번호 (lava_crust_cells.json cells[i]). */
  readonly templateIndex: number;
  readonly patchX: number;
  readonly patchZ: number;
  /** 돌 윤곽 다각형: 중심 기준 로컬 (x, z) 쌍 (m). 이미지 속 그 돌의 틈새 윤곽 그대로, 이웃과 겹치지 않게 seamGap만큼 줄였다. */
  readonly polygon: readonly number[];
  /** 윗면 UV 기준: 돌 중심의 텍스처 uv (패치 0~1). 로컬 (x, z) → uv = uvCenter + (x, −z) / patchSize. */
  readonly uvCenter: readonly [number, number];
  readonly innerRadius: number;
  readonly outerRadius: number;
}

interface TemplateShape {
  readonly uv: readonly (readonly [number, number])[];
  readonly minU: number;
  readonly maxU: number;
  readonly minV: number;
  readonly maxV: number;
}

/**
 * 이미지 동기 돌 격자: 3.2m 패치를 반복해 깔고, 패치마다 이미지 속 돌 템플릿을 그대로 놓는다.
 * 경계를 넘는 돌은 중심이 패치 [0, 1) 안일 때만 그 패치 소속 (겹침·빈틈 없음).
 * 조회: 월드 (x, z) → 그 점을 덮는 돌 (패치 + 주변 8패치 소속 돌의 다각형 포함 검사).
 */
export class CrustStoneLayout {
  readonly patch: number;
  readonly originX: number;
  readonly cells: LavaCrustCellsConfig['cells'];
  private readonly shapes: TemplateShape[];
  private readonly idIndex: Map<string, number>;

  constructor(tiles: CrustTileConfig, cells: LavaCrustCellsConfig, halfWidthMeters: number) {
    this.patch = tiles.grid.patchSizeMeters;
    const cols = Math.ceil(halfWidthMeters / this.patch) + 1;
    this.originX = -cols * this.patch;
    this.cells = cells.cells;
    this.idIndex = new Map(cells.cells.map((c, i) => [c.cellTemplateId, i]));
    this.shapes = cells.cells.map((c) => {
      const us = c.uvVertices.map((p) => p[0]);
      const vs = c.uvVertices.map((p) => p[1]);
      return { uv: c.uvVertices, minU: Math.min(...us), maxU: Math.max(...us), minV: Math.min(...vs), maxV: Math.max(...vs) };
    });
  }

  /** 패치 열 수 (x 방향, 0 ~ count−1). */
  columns(halfWidthMeters: number): number {
    return Math.ceil((halfWidthMeters - this.originX) / this.patch);
  }

  /** 돌 중심 월드 좌표. */
  center(px: number, pz: number, t: number): { x: number; z: number } {
    const [u, v] = this.cells[t].uvCenter;
    return { x: this.originX + (px + u) * this.patch, z: -(pz + v) * this.patch };
  }

  /** 맞닿은 돌 (패치·템플릿). */
  neighbors(px: number, pz: number, t: number): Array<[number, number, number]> {
    return this.cells[t].neighbors.map(([id, du, dv]) => [px + du, pz + dv, this.idIndex.get(id) ?? 0]);
  }

  /**
   * 월드 (x, z)를 덮는 돌 (다각형 안에 드는 것, 없으면 틈새 근처의 가장 가까운 돌).
   * isPresent가 false인 돌(배치 안 됨)은 건너뛴다.
   */
  locate(x: number, z: number, isPresent: (px: number, pz: number, t: number) => boolean): [number, number, number] | null {
    const uw = (x - this.originX) / this.patch;
    const vw = -z / this.patch;
    const px0 = Math.floor(uw);
    const pz0 = Math.floor(vw);
    let best: [number, number, number] | null = null;
    let bestD = Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const px = px0 + dx;
        const pz = pz0 + dz;
        const u = uw - px;
        const v = vw - pz;
        for (let t = 0; t < this.shapes.length; t++) {
          const s = this.shapes[t];
          const pad = 0.02;
          if (u < s.minU - pad || u > s.maxU + pad || v < s.minV - pad || v > s.maxV + pad) continue;
          if (!isPresent(px, pz, t)) continue;
          if (pointInPolygon(u, v, s.uv)) return [px, pz, t];
          const d = (u - this.cells[t].uvCenter[0]) ** 2 + (v - this.cells[t].uvCenter[1]) ** 2;
          if (d < bestD) {
            bestD = d;
            best = [px, pz, t];
          }
        }
      }
    }
    return best;
  }
}

/** 구역 폭에 맞춘 돌 격자 (배치·필드 조회가 같은 원점을 쓴다). */
export function createCrustStoneLayout(zones: ExteriorZonesConfig, tiles: CrustTileConfig, cells: LavaCrustCellsConfig): CrustStoneLayout {
  return new CrustStoneLayout(tiles, cells, Math.max(...zones.zones.map((z) => z.halfWidthMeters)));
}

/**
 * 이미지 동기 화산 지각: 해치 안전 패드 바로 뒤부터 Zone 1-A/B/C 전 구역을 3.2m 패치로 빈틈없이 덮는다.
 * 패치마다 이미지 속 돌 템플릿을 그대로 놓고 (돌마다 두께·명도만 시드로 흔듦), 구역·소품·용암·패드에 걸리는 돌은 뺀다.
 * 매몰 파츠 위는 비우지 않는다 (SubsurfacePartDiscovery가 덮개 돌을 찾는다).
 * 도로·문명 바닥 위 돌은 고철 돌로 바꿔, 걷어내면 그 아래 옛 문명 바닥이 드러난다.
 * 같은 설정이면 언제나 같은 결과 (시드 고정).
 */
export function buildCrustTilePlacements(
  zones: ExteriorZonesConfig,
  parts: ExosuitPartsConfig,
  tiles: CrustTileConfig,
  layout: Pick<ExteriorLayout, 'walls' | 'roads' | 'props' | 'lavaStrips' | 'floorReveals'>,
  cells: LavaCrustCellsConfig,
): CrustTilePlacement[] {
  const g = tiles.grid;
  const widest = Math.max(...zones.zones.map((z) => z.halfWidthMeters));
  const far = Math.max(...zones.zones.map((z) => z.zRangeMeters[1]));
  const stones = createCrustStoneLayout(zones, tiles, cells);
  const P = stones.patch;
  const cols = stones.columns(widest);
  const rows = Math.ceil(far / P);
  const T = cells.cells.length;
  if (T > TEMPLATE_STRIDE) throw new Error(`돌 템플릿이 ${TEMPLATE_STRIDE}개를 넘습니다 (${T})`);
  const rng = createSeededRandom(tiles.seed);
  const out: CrustTilePlacement[] = [];
  const special = new Map<number, string>();
  const key = (px: number, pz: number, t: number) => (pz * 4096 + px) * TEMPLATE_STRIDE + t;
  void parts;

  // 템플릿 로컬 다각형 (m, 중심 기준) + 반경 — 패치마다 같으므로 한 번만
  const local = cells.cells.map((c) => {
    const [uc, vc] = c.uvCenter;
    const raw: number[] = [];
    for (const [u, v] of c.uvVertices) raw.push((u - uc) * P, -(v - vc) * P);
    const poly = insetPolygon(raw, g.seamGapMeters);
    return { poly, ...polygonRadii(poly) };
  });

  const zoneAt = (z: number) => zones.zones.find((zone) => -z >= zone.zRangeMeters[0] && -z < zone.zRangeMeters[1]);
  const blocked = (x: number, z: number, r: number): boolean => {
    if (Math.hypot(x, z) < g.hatchPadClearRadiusMeters + r * 0.5) return true;
    for (const w of layout.walls) {
      if (Math.abs(x - w.centerX) < w.halfX + r + g.wallClearMarginMeters && Math.abs(z - w.centerZ) < w.halfZ + r + g.wallClearMarginMeters) return true;
    }
    if (Math.hypot(x - PYLON_OFFSET_X, z - zones.landmarks.pylonZ) < g.pylonClearRadiusMeters) return true;
    for (const st of layout.lavaStrips) {
      const dx = x - st.x;
      const dz = z - st.z;
      const along = dx * Math.sin(st.yawRad) + dz * Math.cos(st.yawRad);
      const across = dx * Math.cos(st.yawRad) - dz * Math.sin(st.yawRad);
      if (Math.abs(along) < st.length * 0.5 + g.lavaClearMarginMeters && Math.abs(across) < st.width * 0.5 + g.lavaClearMarginMeters + r * 0.6) return true;
    }
    for (const p of layout.props) {
      if (!p.solid) continue;
      const dx = x - p.x;
      const dz = z - p.z;
      const lx = dx * Math.cos(p.yawRad) - dz * Math.sin(p.yawRad);
      const lz = dx * Math.sin(p.yawRad) + dz * Math.cos(p.yawRad);
      const lean = Math.sin(p.tiltRad) * p.halfY * 2;
      if (Math.abs(lx) < p.halfX + lean + r + g.propClearMarginMeters && Math.abs(lz) < p.halfZ + r + g.propClearMarginMeters) return true;
    }
    return false;
  };
  const onExistingFloor = (x: number, z: number, r: number): boolean => {
    for (const rd of layout.roads) {
      const dx = x - rd.x;
      const dz = z - rd.z;
      const along = dx * Math.cos(rd.yawRad) - dz * Math.sin(rd.yawRad);
      const across = dx * Math.sin(rd.yawRad) + dz * Math.cos(rd.yawRad);
      if (Math.abs(along) < rd.length * 0.5 && Math.abs(across) < rd.width * 0.5) return true;
    }
    return layout.floorReveals.some((f) => Math.hypot(x - f.x, z - f.z) < f.radius + r * 0.4);
  };

  // 1) 특수 돌 선정 (구역 비율대로, 맞닿은 돌로 1~3개 번져 작은 광맥 군집)
  for (let pz = 0; pz < rows; pz++) {
    for (let px = 0; px < cols; px++) {
      for (let t = 0; t < T; t++) {
        const c = stones.center(px, pz, t);
        const zone = zoneAt(c.z);
        const r = rng();
        if (!zone) continue;
        const dist = tiles.zoneDistribution[zone.zoneId] ?? {};
        let acc = 0;
        for (const [typeId, p] of Object.entries(dist)) {
          if (typeId === tiles.roadTileTypeId) continue;
          acc += p;
          if (r < acc) {
            special.set(key(px, pz, t), typeId);
            let grow = 0;
            const nbs = stones.neighbors(px, pz, t);
            while (grow < 3 && nbs.length > 0 && rng() < tiles.specialClusterChance) {
              const n = nbs[Math.floor(rng() * nbs.length)];
              if (!special.has(key(n[0], n[1], n[2]))) special.set(key(n[0], n[1], n[2]), typeId);
              grow++;
            }
            break;
          }
        }
      }
    }
  }

  // 2) 배치
  const scrapRng = createSeededRandom(tiles.seed + 17);
  for (let pz = 0; pz < rows; pz++) {
    for (let px = 0; px < cols; px++) {
      for (let t = 0; t < T; t++) {
        const { x, z } = stones.center(px, pz, t);
        const lp = local[t];
        const sr = scrapRng();
        const jr = rng();
        const tr = rng();
        const seed = rng();
        const tintR = rng();
        const zone = zoneAt(z);
        if (!zone) continue;
        if (Math.abs(x) + lp.outer > zone.halfWidthMeters - g.wallClearMarginMeters) continue;
        if (blocked(x, z, lp.outer)) continue;
        const existingFloor = onExistingFloor(x, z, lp.outer);
        let nodeTypeId = special.get(key(px, pz, t)) ?? tiles.basicTileTypeId;
        if (existingFloor) nodeTypeId = tiles.roadTileTypeId;
        else if (nodeTypeId === tiles.basicTileTypeId && sr < (tiles.zoneDistribution[zone.zoneId]?.[tiles.roadTileTypeId] ?? 0)) nodeTypeId = tiles.roadTileTypeId;
        const tri = (tr + rng()) * 0.5;
        const thickness = tri < 0.5
          ? g.thicknessMinMeters + (g.thicknessMeanMeters - g.thicknessMinMeters) * (tri * 2)
          : g.thicknessMeanMeters + (g.thicknessMaxMeters - g.thicknessMeanMeters) * ((tri - 0.5) * 2);
        const heightMeters = thickness + (jr * 2 - 1) * g.heightJitterMeters;
        out.push({
          tileId: `TILE_${px}_${pz}_${t}`,
          gridX: px * TEMPLATE_STRIDE + t,
          gridZ: pz,
          x,
          z,
          groundY: evaluateGroundHeight(zones, x, z),
          heightMeters,
          zoneId: zone.zoneId,
          nodeTypeId,
          rotationQuarter: 0,
          seed,
          tint: g.tintMin + (g.tintMax - g.tintMin) * tintR,
          revealsExistingFloor: existingFloor,
          templateIndex: t,
          patchX: px,
          patchZ: pz,
          polygon: lp.poly,
          uvCenter: cells.cells[t].uvCenter,
          innerRadius: lp.inner,
          outerRadius: lp.outer,
        });
      }
    }
  }
  return out;
}

/** 다각형 넓이 (신발끈 공식, 부호 = 감김 방향). */
export function polygonArea(poly: readonly number[]): number {
  let a = 0;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1];
  }
  return a * 0.5;
}

export function pointInPolygon(x: number, y: number, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 각 변을 안쪽으로 d만큼 밀고 이웃 변과의 교점을 새 꼭짓점으로 (오목한 돌도 작은 d면 안전). */
export function insetPolygon(poly: readonly number[], d: number): number[] {
  const n = poly.length / 2;
  if (d <= 0) return [...poly];
  const sign = polygonArea(poly) >= 0 ? 1 : -1;
  const lines: Array<{ px: number; pz: number; dx: number; dz: number }> = [];
  for (let i = 0; i < n; i++) {
    const ax = poly[i * 2];
    const az = poly[i * 2 + 1];
    let dx = poly[((i + 1) % n) * 2] - ax;
    let dz = poly[((i + 1) % n) * 2 + 1] - az;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    lines.push({ px: ax - dz * d * sign, pz: az + dx * d * sign, dx, dz });
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i - 1 + n) % n];
    const L2 = lines[i];
    const den = L1.dx * L2.dz - L1.dz * L2.dx;
    if (Math.abs(den) < 1e-3) {
      out.push(L2.px, L2.pz);
      continue;
    }
    const t = ((L2.px - L1.px) * L2.dz - (L2.pz - L1.pz) * L2.dx) / den;
    let x = L1.px + L1.dx * t;
    let z = L1.pz + L1.dz * t;
    // 아주 뾰족한 꼭짓점이 튀어나가지 않게 원래 꼭짓점에서 3d 이내로 묶는다
    const ox = poly[i * 2];
    const oz = poly[i * 2 + 1];
    const m = Math.hypot(x - ox, z - oz);
    if (m > 3 * d) {
      x = ox + ((x - ox) * 3 * d) / m;
      z = oz + ((z - oz) * 3 * d) / m;
    }
    out.push(x, z);
  }
  return out;
}

function polygonRadii(poly: readonly number[]): { inner: number; outer: number } {
  const n = poly.length / 2;
  let inner = Infinity;
  let outer = 0;
  for (let i = 0; i < n; i++) {
    const ax = poly[i * 2];
    const az = poly[i * 2 + 1];
    const bx = poly[((i + 1) % n) * 2];
    const bz = poly[((i + 1) % n) * 2 + 1];
    outer = Math.max(outer, Math.hypot(ax, az));
    // 중심에서 변(선분)까지 최단 거리 = 내접 반경 후보
    const ex = bx - ax;
    const ez = bz - az;
    const t = Math.max(0, Math.min(1, -(ax * ex + az * ez) / Math.max(1e-9, ex * ex + ez * ez)));
    inner = Math.min(inner, Math.hypot(ax + ex * t, az + ez * t));
  }
  return { inner, outer };
}
