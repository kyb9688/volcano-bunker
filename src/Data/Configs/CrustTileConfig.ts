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
 * 수정사항 #2: 1단계 바닥 전면을 덮는 불규칙 보로노이 화산 지각 셀 (volcanic_crust_tiles.config.json).
 * 흔들린 육각 격자점 → 보로노이 5~7각형, 평균 지름 0.55~0.72m, 두께 0.06~0.10m.
 * 명세 외 추가 키: 이음새 틈 폭·바닥 매립 깊이·베벨·표면 굴곡, 각종 비움 반경, 청크 크기, 구역별 이음새·광맥 발광 세기,
 * 특수 타일 군집 확률, 배치 시드.
 */
export interface CrustTileConfig {
  readonly grid: {
    /** 돌 평균 지름 기준 (조준 거리 보정·검증용). */
    readonly tileSizeMeters: number;
    /** 텍스처 패치 1장(UV 0~1)의 월드 크기. 돌 템플릿(lava_crust_cells.json)이 이 크기로 펼쳐진다. */
    readonly patchSizeMeters: number;
    /** 이웃 돌과의 틈 (윗면이 겹치지 않게 다각형을 이만큼 안으로 줄인다). */
    readonly seamGapMeters: number;
    readonly thicknessMinMeters: number;
    readonly thicknessMaxMeters: number;
    readonly thicknessMeanMeters: number;
    readonly heightJitterMeters: number;
    readonly sinkMeters: number;
    /** 윗면 가장자리 1단 베벨. */
    readonly bevelThicknessMeters: number;
    readonly bevelSizeMeters: number;
    /** 돌마다 명도 변조 범위. */
    readonly tintMin: number;
    readonly tintMax: number;
    readonly hatchPadClearRadiusMeters: number;
    /** 매몰 파츠 덮개 돌 반경 (SubsurfacePartDiscovery). */
    readonly partClearRadiusMeters: number;
    readonly propClearMarginMeters: number;
    readonly lavaClearMarginMeters: number;
    readonly pylonClearRadiusMeters: number;
    readonly wallClearMarginMeters: number;
    /** 화면 청크 한 변의 패치 수. */
    readonly chunkSizePatches: number;
  };
  readonly zoneVeinGlow: Readonly<Record<string, number>>;
  readonly tileTypes: readonly CrustTileTypeConfig[];
  readonly basicTileTypeId: string;
  readonly roadTileTypeId: string;
  /** 구역별 특수 타일 비율 (나머지는 일반 타일). */
  readonly zoneDistribution: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly specialClusterChance: number;
  readonly seed: number;
  readonly destruction: CrustDestructionConfig;
}

/**
 * 체력 비율 10% 단위 10단계 파괴 (원본 수식의 계수). 단계 s = stage / stageCount.
 * spread = maxSpread · s^spreadExponent, tilt = maxTiltDeg · s^tiltExponent, 잔열 = smoothstep(glowStart, glowFull, s) (s ≥ glowStart).
 */
export interface CrustDestructionConfig {
  readonly stageCount: number;
  readonly maxSpreadMeters: number;
  readonly spreadExponent: number;
  readonly maxTiltDeg: number;
  readonly tiltExponent: number;
  readonly glowStartFactor: number;
  readonly glowFullFactor: number;
  readonly glowColor: string;
  /** 이 단계 이하: 잔열 없음, 회색 돌가루·작은 파편만. */
  readonly dustOnlyMaxStage: number;
  /** 이 단계부터: 벌어진 틈에서 열기 연기·불티 (빈도 ∝ s). */
  readonly smokeMinStage: number;
  /** 이 단계부터: 타격 시 조각이 크게 덜그럭거린다 (완파 직전 신호). */
  readonly rattleMinStage: number;
  readonly rattleAmplitudeMeters: number;
  readonly rattleTiltDeg: number;
  /** 하위 조각끼리의 실금 폭 (다각형을 이만큼 안으로 줄인다). */
  readonly shardSeamGapMeters: number;
  /** 완파: 조각 물리 파편의 바깥·위 속도, 회전 상한, 수명·축소 시간. */
  readonly fragmentOutwardSpeed: number;
  readonly fragmentUpSpeed: number;
  readonly fragmentSpinMax: number;
  readonly fragmentLifetimeSec: number;
  readonly fragmentFadeSec: number;
  /** 완파 때 조각과 함께 튀는 소형 파편 수 범위. */
  readonly extraDebrisMin: number;
  readonly extraDebrisMax: number;
}

const SURFACES = ['CLEARED_SOIL', 'EXPOSED_RUIN_FLOOR'] as const;
const CUES: readonly CrustTileCue[] = ['none', 'scrap', 'obsidianVein', 'magmaVein', 'sulfurSteam'];

/** 드론 KCC 오토스텝 높이와 맞물리는 상한: 타일 최대 높이(두께 + 지터)는 이 값 이하여야 한다. */
export const MAX_TILE_TOP_METERS = 0.12;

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
      patchSizeMeters: v.number(g.patchSizeMeters, 'grid.patchSizeMeters', 0.5, 20),
      seamGapMeters: v.number(g.seamGapMeters, 'grid.seamGapMeters', 0, 0.05),
      thicknessMinMeters: pos('thicknessMinMeters'),
      thicknessMaxMeters: pos('thicknessMaxMeters'),
      thicknessMeanMeters: pos('thicknessMeanMeters'),
      heightJitterMeters: v.number(g.heightJitterMeters, 'grid.heightJitterMeters', 0, 0.1),
      sinkMeters: v.number(g.sinkMeters, 'grid.sinkMeters', 0, 0.3),
      bevelThicknessMeters: v.number(g.bevelThicknessMeters, 'grid.bevelThicknessMeters', 0, 0.05),
      bevelSizeMeters: v.number(g.bevelSizeMeters, 'grid.bevelSizeMeters', 0, 0.05),
      tintMin: v.number(g.tintMin, 'grid.tintMin', 0.5, 1.5),
      tintMax: v.number(g.tintMax, 'grid.tintMax', 0.5, 1.5),
      hatchPadClearRadiusMeters: pos('hatchPadClearRadiusMeters'),
      partClearRadiusMeters: pos('partClearRadiusMeters'),
      propClearMarginMeters: v.number(g.propClearMarginMeters, 'grid.propClearMarginMeters', 0, 3),
      lavaClearMarginMeters: v.number(g.lavaClearMarginMeters, 'grid.lavaClearMarginMeters', 0, 3),
      pylonClearRadiusMeters: pos('pylonClearRadiusMeters'),
      wallClearMarginMeters: v.number(g.wallClearMarginMeters, 'grid.wallClearMarginMeters', 0, 3),
      chunkSizePatches: v.number(g.chunkSizePatches, 'grid.chunkSizePatches', 1, 32),
    },
    zoneVeinGlow: numberMap(r.zoneVeinGlow, 'zoneVeinGlow', 20),
    tileTypes,
    basicTileTypeId: v.string(r.basicTileTypeId, 'basicTileTypeId'),
    roadTileTypeId: v.string(r.roadTileTypeId, 'roadTileTypeId'),
    zoneDistribution,
    specialClusterChance: v.number(r.specialClusterChance, 'specialClusterChance', 0, 1),
    seed: v.number(r.seed, 'seed', 0, 2 ** 31),
    destruction: parseDestruction(v, v.section(r.destruction, 'destruction')),
  };

  const gr = config.grid;
  if (gr.thicknessMinMeters > gr.thicknessMeanMeters || gr.thicknessMeanMeters > gr.thicknessMaxMeters) v.issues.push('grid: 두께 최소 ≤ 평균 ≤ 최대여야 합니다');
  if (gr.thicknessMaxMeters > MAX_TILE_TOP_METERS) v.issues.push(`grid.thicknessMaxMeters: 드론 오토스텝 상한 ${MAX_TILE_TOP_METERS}m를 넘습니다`);
  if (gr.tintMin > gr.tintMax) v.issues.push('grid: tintMin ≤ tintMax여야 합니다');
  if (gr.thicknessMaxMeters + gr.heightJitterMeters > MAX_TILE_TOP_METERS) v.issues.push(`grid: 최대 두께 + 지터가 드론 오토스텝 상한 ${MAX_TILE_TOP_METERS}m를 넘습니다`);
  if (!typeIds.has(config.basicTileTypeId)) v.issues.push(`basicTileTypeId: tileTypes에 없는 종류 ${config.basicTileTypeId}`);
  if (!typeIds.has(config.roadTileTypeId)) v.issues.push(`roadTileTypeId: tileTypes에 없는 종류 ${config.roadTileTypeId}`);
  if (!Number.isInteger(gr.chunkSizePatches)) v.issues.push('grid.chunkSizePatches: 정수여야 합니다');

  v.finish('volcanic_crust_tiles.config.json');
  return deepFreeze(config);
}

function parseDestruction(v: ConfigValidator, d: Record<string, unknown>): CrustDestructionConfig {
  const n = (key: string, min: number, max: number) => v.number(d[key], `destruction.${key}`, min, max);
  const out: CrustDestructionConfig = {
    stageCount: n('stageCount', 2, 100),
    maxSpreadMeters: n('maxSpreadMeters', 0, 0.5),
    spreadExponent: n('spreadExponent', 0.1, 10),
    maxTiltDeg: n('maxTiltDeg', 0, 45),
    tiltExponent: n('tiltExponent', 0.1, 10),
    glowStartFactor: n('glowStartFactor', 0, 1),
    glowFullFactor: n('glowFullFactor', 0, 1),
    glowColor: v.string(d.glowColor, 'destruction.glowColor'),
    dustOnlyMaxStage: n('dustOnlyMaxStage', 0, 100),
    smokeMinStage: n('smokeMinStage', 1, 100),
    rattleMinStage: n('rattleMinStage', 1, 100),
    rattleAmplitudeMeters: n('rattleAmplitudeMeters', 0, 0.2),
    rattleTiltDeg: n('rattleTiltDeg', 0, 30),
    shardSeamGapMeters: n('shardSeamGapMeters', 0, 0.02),
    fragmentOutwardSpeed: n('fragmentOutwardSpeed', 0, 20),
    fragmentUpSpeed: n('fragmentUpSpeed', 0, 20),
    fragmentSpinMax: n('fragmentSpinMax', 0, 60),
    fragmentLifetimeSec: n('fragmentLifetimeSec', 0.1, 30),
    fragmentFadeSec: n('fragmentFadeSec', 0.01, 5),
    extraDebrisMin: n('extraDebrisMin', 0, 64),
    extraDebrisMax: n('extraDebrisMax', 0, 64),
  };
  if (!Number.isInteger(out.stageCount)) v.issues.push('destruction.stageCount: 정수여야 합니다');
  if (out.glowStartFactor >= out.glowFullFactor) v.issues.push('destruction: glowStartFactor < glowFullFactor여야 합니다');
  if (out.extraDebrisMin > out.extraDebrisMax) v.issues.push('destruction: extraDebrisMin ≤ extraDebrisMax여야 합니다');
  if (!(out.dustOnlyMaxStage < out.smokeMinStage && out.smokeMinStage <= out.rattleMinStage && out.rattleMinStage < out.stageCount)) v.issues.push('destruction: dustOnlyMaxStage < smokeMinStage ≤ rattleMinStage < stageCount여야 합니다');
  return out;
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
