import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { CrustTileConfig } from '../../Data/Configs/CrustTileConfig.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { evaluateGroundHeight, PYLON_OFFSET_X } from './ExteriorLayout.ts';
import type { ExteriorLayout } from './ExteriorLayout.ts';

/** 화산 껍질 타일 한 칸의 배치 (물리·화면·레지스트리가 함께 쓴다). */
export interface CrustTilePlacement {
  readonly tileId: string;
  readonly gridX: number;
  readonly gridZ: number;
  /** 타일 중심 (x, z) + 그 자리 흙 바닥 높이 groundY. */
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  /** 흙 바닥에서 타일 윗면까지 높이 (두께 + 지터, 0.20~0.26m). */
  readonly heightMeters: number;
  readonly zoneId: string;
  readonly nodeTypeId: string;
  /** 0~3 (90° 단위 회전: 같은 지오메트리라도 매번 다른 모양으로 보이게). */
  readonly rotationQuarter: number;
  /** 셰이더 무늬 시드 0~1. */
  readonly seed: number;
  /** 이 칸을 걷어내면 기존 도로·문명 바닥 조각이 드러난다 (별도 잔해 판을 깔지 않음). */
  readonly revealsExistingFloor: boolean;
}

/**
 * 해치 안전 패드 바로 뒤부터 Zone 1-A/B/C 전 구역을 빈틈없이 덮는 1.1m 격자.
 * 비우는 곳: 해치 패드 원, 경계 능선 안쪽 여유, 매몰 파츠 둔덕, 용암 줄기, 단단한 소품(울타리·가로등), 송전탑 발치.
 * 도로·문명 바닥 조각 위 칸은 고철 타일로 바꿔, 걷어내면 그 아래 옛 문명 바닥이 드러난다.
 * 같은 설정이면 언제나 같은 결과 (시드 고정).
 */
export function buildCrustTilePlacements(
  zones: ExteriorZonesConfig,
  parts: ExosuitPartsConfig,
  tiles: CrustTileConfig,
  layout: Pick<ExteriorLayout, 'walls' | 'roads' | 'props' | 'lavaStrips' | 'floorReveals'>,
): CrustTilePlacement[] {
  const g = tiles.grid;
  const size = g.tileSizeMeters;
  const rng = createSeededRandom(tiles.seed);
  const out: CrustTilePlacement[] = [];
  const widest = Math.max(...zones.zones.map((z) => z.halfWidthMeters));
  const far = Math.max(...zones.zones.map((z) => z.zRangeMeters[1]));
  const cols = Math.ceil(widest / size);
  const rows = Math.ceil(far / size);
  const special = new Map<number, string>();
  const key = (gx: number, gz: number) => (gx + 4096) * 8192 + gz;

  const zoneAt = (z: number) => zones.zones.find((zone) => -z >= zone.zRangeMeters[0] && -z < zone.zRangeMeters[1]);
  const half = size * 0.5;

  const blocked = (x: number, z: number): boolean => {
    if (Math.hypot(x, z) < g.hatchPadClearRadiusMeters) return true;
    for (const w of layout.walls) {
      if (Math.abs(x - w.centerX) < w.halfX + half + g.wallClearMarginMeters && Math.abs(z - w.centerZ) < w.halfZ + half + g.wallClearMarginMeters) return true;
    }
    for (const p of parts.parts) {
      if (Math.hypot(x - p.spawnPosition[0], z - p.spawnPosition[2]) < g.partClearRadiusMeters + half * 0.5) return true;
    }
    if (Math.hypot(x - PYLON_OFFSET_X, z - zones.landmarks.pylonZ) < g.pylonClearRadiusMeters) return true;
    for (const s of layout.lavaStrips) {
      // 띠의 긴 축은 yaw 방향 (sin, cos)
      const dx = x - s.x;
      const dz = z - s.z;
      const along = dx * Math.sin(s.yawRad) + dz * Math.cos(s.yawRad);
      const across = dx * Math.cos(s.yawRad) - dz * Math.sin(s.yawRad);
      if (Math.abs(along) < s.length * 0.5 + g.lavaClearMarginMeters && Math.abs(across) < s.width * 0.5 + g.lavaClearMarginMeters + half * 0.6) return true;
    }
    for (const p of layout.props) {
      if (!p.solid) continue;
      const dx = x - p.x;
      const dz = z - p.z;
      const lx = dx * Math.cos(p.yawRad) - dz * Math.sin(p.yawRad);
      const lz = dx * Math.sin(p.yawRad) + dz * Math.cos(p.yawRad);
      // 기울어진 울타리는 기운 만큼 옆으로 더 넓게 비운다
      const lean = Math.sin(p.tiltRad) * p.halfY * 2;
      if (Math.abs(lx) < p.halfX + lean + half + g.propClearMarginMeters && Math.abs(lz) < p.halfZ + half + g.propClearMarginMeters) return true;
    }
    return false;
  };

  const onExistingFloor = (x: number, z: number): boolean => {
    for (const r of layout.roads) {
      const dx = x - r.x;
      const dz = z - r.z;
      const along = dx * Math.cos(r.yawRad) - dz * Math.sin(r.yawRad);
      const across = dx * Math.sin(r.yawRad) + dz * Math.cos(r.yawRad);
      if (Math.abs(along) < r.length * 0.5 && Math.abs(across) < r.width * 0.5) return true;
    }
    return layout.floorReveals.some((f) => Math.hypot(x - f.x, z - f.z) < f.radius + half * 0.4);
  };

  // 1) 특수 타일 선정 (구역 비율대로, 일부는 이웃 칸으로 번져 작은 광맥 군집을 만든다)
  for (let gz = 0; gz < rows; gz++) {
    for (let gx = -cols; gx < cols; gx++) {
      const z = -(gz + 0.5) * size;
      const zone = zoneAt(z);
      const r = rng();
      if (!zone) continue;
      const dist = tiles.zoneDistribution[zone.zoneId] ?? {};
      let acc = 0;
      for (const [typeId, p] of Object.entries(dist)) {
        if (typeId === tiles.roadTileTypeId) continue;
        acc += p * (typeId === tiles.roadTileTypeId ? 1 : 1 / (1 + tiles.specialClusterChance));
        if (r < acc) {
          special.set(key(gx, gz), typeId);
          if (rng() < tiles.specialClusterChance) {
            const dir = Math.floor(rng() * 4);
            const nx = gx + [1, -1, 0, 0][dir];
            const nz = gz + [0, 0, 1, -1][dir];
            if (!special.has(key(nx, nz))) special.set(key(nx, nz), typeId);
          }
          break;
        }
      }
    }
  }
  // 고철 타일은 군집 없이 따로 비율대로
  const scrapRng = createSeededRandom(tiles.seed + 17);

  // 2) 배치
  for (let gz = 0; gz < rows; gz++) {
    for (let gx = -cols; gx < cols; gx++) {
      const x = (gx + 0.5) * size;
      const z = -(gz + 0.5) * size;
      const sr = scrapRng();
      const jr = rng();
      const tr = rng();
      const rot = rng();
      const seed = rng();
      const zone = zoneAt(z);
      if (!zone) continue;
      if (Math.abs(x) + half > zone.halfWidthMeters - g.wallClearMarginMeters) continue;
      if (blocked(x, z)) continue;
      const existingFloor = onExistingFloor(x, z);
      let nodeTypeId = special.get(key(gx, gz)) ?? tiles.basicTileTypeId;
      if (existingFloor) nodeTypeId = tiles.roadTileTypeId;
      else if (nodeTypeId === tiles.basicTileTypeId && sr < (tiles.zoneDistribution[zone.zoneId]?.[tiles.roadTileTypeId] ?? 0)) nodeTypeId = tiles.roadTileTypeId;
      // 두께: 평균 근처로 모이는 삼각 분포 → 지터 → 상하한으로 자른다
      const tri = (tr + rng()) * 0.5;
      const thickness = tri < 0.5
        ? g.thicknessMinMeters + (g.thicknessMeanMeters - g.thicknessMinMeters) * (tri * 2)
        : g.thicknessMeanMeters + (g.thicknessMaxMeters - g.thicknessMeanMeters) * ((tri - 0.5) * 2);
      const heightMeters = Math.min(g.thicknessMaxMeters, Math.max(g.thicknessMinMeters, thickness + (jr * 2 - 1) * g.heightJitterMeters));
      out.push({
        tileId: `TILE_${gx}_${gz}`,
        gridX: gx,
        gridZ: gz,
        x,
        z,
        groundY: evaluateGroundHeight(zones, x, z),
        heightMeters,
        zoneId: zone.zoneId,
        nodeTypeId,
        rotationQuarter: Math.floor(rot * 4) % 4,
        seed,
        revealsExistingFloor: existingFloor,
      });
    }
  }
  return out;
}

/** 월드 (x, z) → 격자 칸 (gridX, gridZ). 칸이 없을 수도 있다 (비운 곳·구역 밖). */
export function worldToTileGrid(tileSizeMeters: number, x: number, z: number): { gridX: number; gridZ: number } {
  return { gridX: Math.floor(x / tileSizeMeters), gridZ: Math.floor(-z / tileSizeMeters) };
}
