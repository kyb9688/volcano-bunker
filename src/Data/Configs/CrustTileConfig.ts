import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadVolcanicNodesConfig } from './VolcanicNodeConfig.ts';
import rawTiles from './volcanic_crust_tiles.config.json' with { type: 'json' };

/** 타일을 걷어낸 뒤 드러나는 바닥 상태. */
export type TileSurfaceState = 'COVERED_CRUST' | 'CLEARED_SOIL' | 'EXPOSED_RUIN_FLOOR';

/** 특수 타일 시각 단서 (먼 거리에서도 일반 타일과 구분되는 표식). */
export type CrustTileCue = 'none' | 'scrap' | 'obsidianVein' | 'magmaVein' | 'sulfurSteam';

export interface CrustTileTypeConfig {
  /** volcanic_nodes.config.json의 노드 종류 (내구도·드롭·두께는 거기서 읽는다). */
  readonly nodeTypeId: string;
  readonly surfaceAfter: Exclude<TileSurfaceState, 'COVERED_CRUST'>;
  readonly canGrowGrass: boolean;
  readonly cue: CrustTileCue;
  /** 월드 라벨 문구 (조준·근접 시). null이면 라벨 없음 (일반 타일은 반응형 크로스헤어만). */
  readonly label: string | null;
}

/**
 * 대규모 개편: 1단계 바닥 전면을 덮는 1.1 × 1.1m 화산 껍질 타일 그리드 (volcanic_crust_tiles.config.json).
 * 명세 외 추가 키: 이음새 틈 폭·바닥 매립 깊이·베벨·표면 굴곡, 각종 비움 반경, 청크 크기, 구역별 이음새·광맥 발광 세기,
 * 특수 타일 군집 확률, 배치 시드.
 */
export interface CrustTileConfig {
  readonly grid: {
    readonly tileSizeMeters: number;
    readonly seamGapMeters: number;
    readonly thicknessMinMeters: number;
    readonly thicknessMaxMeters: number;
    readonly thicknessMeanMeters: number;
    readonly heightJitterMeters: number;
    readonly sinkMeters: number;
    readonly bevelMeters: number;
    readonly surfaceUndulationMeters: number;
    readonly hatchPadClearRadiusMeters: number;
    readonly partClearRadiusMeters: number;
    readonly propClearMarginMeters: number;
    readonly lavaClearMarginMeters: number;
    readonly pylonClearRadiusMeters: number;
    readonly wallClearMarginMeters: number;
    readonly chunkSizeTiles: number;
  };
  readonly zoneSeamGlow: Readonly<Record<string, number>>;
  readonly zoneVeinGlow: Readonly<Record<string, number>>;
  readonly tileTypes: readonly CrustTileTypeConfig[];
  readonly basicTileTypeId: string;
  readonly roadTileTypeId: string;
  /** 구역별 특수 타일 비율 (나머지는 일반 타일). */
  readonly zoneDistribution: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly specialClusterChance: number;
  readonly seed: number;
}

const SURFACES = ['CLEARED_SOIL', 'EXPOSED_RUIN_FLOOR'] as const;
const CUES: readonly CrustTileCue[] = ['none', 'scrap', 'obsidianVein', 'magmaVein', 'sulfurSteam'];

/** 드론 KCC 오토스텝 높이와 맞물리는 상한: 타일 최대 높이(두께 + 지터)는 이 값 이하여야 한다. */
export const MAX_TILE_TOP_METERS = 0.26;

export function parseCrustTileConfig(raw: unknown): CrustTileConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const g = v.section(r.grid, 'grid');
  const pos = (key: string) => v.positive(g[key], `grid.${key}`);
  const nodeIds = new Set(loadVolcanicNodesConfig().nodes.map((n) => n.nodeTypeId));

  const tileTypes = v.array(r.tileTypes, 'tileTypes').map((item, i): CrustTileTypeConfig => {
    const path = `tileTypes[${i}]`;
    const t = v.section(item, path);
    const nodeTypeId = v.string(t.nodeTypeId, `${path}.nodeTypeId`);
    if (!nodeIds.has(nodeTypeId)) v.issues.push(`${path}.nodeTypeId: volcanic_nodes.config.json에 없는 종류 ${nodeTypeId}`);
    const surfaceAfter = v.string(t.surfaceAfter, `${path}.surfaceAfter`);
    if (!(SURFACES as readonly string[]).includes(surfaceAfter)) v.issues.push(`${path}.surfaceAfter: ${SURFACES.join('/')} 중 하나여야 합니다`);
    const cue = v.string(t.cue, `${path}.cue`);
    if (!(CUES as readonly string[]).includes(cue)) v.issues.push(`${path}.cue: ${CUES.join('/')} 중 하나여야 합니다`);
    const label = t.label === null ? null : v.string(t.label, `${path}.label`);
    return { nodeTypeId, surfaceAfter: surfaceAfter as CrustTileTypeConfig['surfaceAfter'], canGrowGrass: v.boolean(t.canGrowGrass, `${path}.canGrowGrass`), cue: cue as CrustTileCue, label };
  });
  const typeIds = new Set(tileTypes.map((t) => t.nodeTypeId));

  const numberMap = (value: unknown, path: string, max: number): Record<string, number> => {
    const section = v.section(value as never, path);
    const out: Record<string, number> = {};
    for (const [key, n] of Object.entries(section)) out[key] = v.number(n, `${path}.${key}`, 0, max);
    return out;
  };
  const zoneDistribution: Record<string, Record<string, number>> = {};
  for (const [zoneId, dist] of Object.entries(v.section(r.zoneDistribution, 'zoneDistribution'))) {
    const parsed = numberMap(dist, `zoneDistribution.${zoneId}`, 1);
    for (const typeId of Object.keys(parsed)) if (!typeIds.has(typeId)) v.issues.push(`zoneDistribution.${zoneId}: tileTypes에 없는 종류 ${typeId}`);
    const sum = Object.values(parsed).reduce((s, x) => s + x, 0);
    if (sum >= 1) v.issues.push(`zoneDistribution.${zoneId}: 특수 타일 비율 합(${sum})은 1보다 작아야 합니다 (나머지가 일반 타일)`);
    zoneDistribution[zoneId] = parsed;
  }

  const config: CrustTileConfig = {
    grid: {
      tileSizeMeters: pos('tileSizeMeters'),
      seamGapMeters: v.number(g.seamGapMeters, 'grid.seamGapMeters', 0, 0.2),
      thicknessMinMeters: pos('thicknessMinMeters'),
      thicknessMaxMeters: pos('thicknessMaxMeters'),
      thicknessMeanMeters: pos('thicknessMeanMeters'),
      heightJitterMeters: v.number(g.heightJitterMeters, 'grid.heightJitterMeters', 0, 0.1),
      sinkMeters: v.number(g.sinkMeters, 'grid.sinkMeters', 0, 0.3),
      bevelMeters: v.number(g.bevelMeters, 'grid.bevelMeters', 0, 0.2),
      surfaceUndulationMeters: v.number(g.surfaceUndulationMeters, 'grid.surfaceUndulationMeters', 0, 0.05),
      hatchPadClearRadiusMeters: pos('hatchPadClearRadiusMeters'),
      partClearRadiusMeters: pos('partClearRadiusMeters'),
      propClearMarginMeters: v.number(g.propClearMarginMeters, 'grid.propClearMarginMeters', 0, 3),
      lavaClearMarginMeters: v.number(g.lavaClearMarginMeters, 'grid.lavaClearMarginMeters', 0, 3),
      pylonClearRadiusMeters: pos('pylonClearRadiusMeters'),
      wallClearMarginMeters: v.number(g.wallClearMarginMeters, 'grid.wallClearMarginMeters', 0, 3),
      chunkSizeTiles: v.number(g.chunkSizeTiles, 'grid.chunkSizeTiles', 4, 64),
    },
    zoneSeamGlow: numberMap(r.zoneSeamGlow, 'zoneSeamGlow', 10),
    zoneVeinGlow: numberMap(r.zoneVeinGlow, 'zoneVeinGlow', 20),
    tileTypes,
    basicTileTypeId: v.string(r.basicTileTypeId, 'basicTileTypeId'),
    roadTileTypeId: v.string(r.roadTileTypeId, 'roadTileTypeId'),
    zoneDistribution,
    specialClusterChance: v.number(r.specialClusterChance, 'specialClusterChance', 0, 1),
    seed: v.number(r.seed, 'seed', 0, 2 ** 31),
  };

  const gr = config.grid;
  if (gr.thicknessMinMeters > gr.thicknessMeanMeters || gr.thicknessMeanMeters > gr.thicknessMaxMeters) v.issues.push('grid: 두께 최소 ≤ 평균 ≤ 최대여야 합니다');
  if (gr.thicknessMaxMeters > MAX_TILE_TOP_METERS) v.issues.push(`grid.thicknessMaxMeters: 드론 오토스텝 상한 ${MAX_TILE_TOP_METERS}m를 넘습니다`);
  if (gr.seamGapMeters >= gr.tileSizeMeters * 0.2) v.issues.push('grid.seamGapMeters: 타일 크기의 20%보다 작아야 합니다');
  if (!typeIds.has(config.basicTileTypeId)) v.issues.push(`basicTileTypeId: tileTypes에 없는 종류 ${config.basicTileTypeId}`);
  if (!typeIds.has(config.roadTileTypeId)) v.issues.push(`roadTileTypeId: tileTypes에 없는 종류 ${config.roadTileTypeId}`);
  if (!Number.isInteger(gr.chunkSizeTiles)) v.issues.push('grid.chunkSizeTiles: 정수여야 합니다');

  v.finish('volcanic_crust_tiles.config.json');
  return deepFreeze(config);
}

let cached: CrustTileConfig | null = null;

export function loadCrustTileConfig(): CrustTileConfig {
  cached ??= parseCrustTileConfig(rawTiles);
  return cached;
}

export function findCrustTileType(config: CrustTileConfig, nodeTypeId: string): CrustTileTypeConfig {
  const found = config.tileTypes.find((t) => t.nodeTypeId === nodeTypeId);
  if (!found) throw new Error(`타일 종류 없음: ${nodeTypeId}`);
  return found;
}
