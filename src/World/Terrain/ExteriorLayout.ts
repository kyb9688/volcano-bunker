import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZoneConfig, ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import type { VolcanicNodesConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import { findNodeType } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { NodePlacement } from '../../Harvest/Nodes/BreakableVolcanicNode.ts';

/**
 * 외부 화산 지형의 순수 배치 정의 (three·Rapier 없음).
 * 물리(하이트필드·콜라이더)와 화면(메시)이 같은 함수·같은 목록을 써서 서로 어긋나지 않는다.
 * 좌표: 벙커 해치 = 원점, 개척 방향 = −Z (수평 전진만, 수직 굴착 없음).
 */

/** 랜드마크 송전탑의 바닥 x (중앙 개척로에서 비켜 선다). */
export const PYLON_OFFSET_X = 14;

/** 지형 격자 간격 (m). 기복 파장(9m)보다 충분히 촘촘하다. */
export const TERRAIN_CELL_METERS = 1;

export interface TerrainGrid {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly cols: number;
  readonly rows: number;
}

export function terrainGrid(config: ExteriorZonesConfig): TerrainGrid {
  const maxHalf = Math.max(...config.zones.map((z) => z.halfWidthMeters));
  const half = Math.ceil(maxHalf + 4);
  const minZ = Math.floor(config.terrain.backWallZ - 3);
  // Step 5: 지형은 격납고 입구 벽(rearBoundaryZ)에서 끝난다 (격납고 바닥 슬래브와 겹치지 않게)
  const maxZ = Math.ceil(config.terrain.rearBoundaryZ);
  return {
    minX: -half,
    maxX: half,
    minZ,
    maxZ,
    cols: Math.round((2 * half) / TERRAIN_CELL_METERS) + 1,
    rows: Math.round((maxZ - minZ) / TERRAIN_CELL_METERS) + 1,
  };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * 지표 미세 기복 높이 (m). 두 겹 사인 → [−1, 1] → ×(maxRelief/2), 해치 주변은 평탄.
 * 최고-최저 차 ≤ maxReliefMeters (0.12) ≤ Step 2 카메라 댐핑 한계 0.14m.
 */
export function evaluateGroundHeight(config: ExteriorZonesConfig, x: number, z: number): number {
  const t = config.terrain;
  const k = (Math.PI * 2) / t.reliefWavelengthMeters;
  const n = Math.sin(x * k * 0.83 + 1.3) * Math.cos(z * k * 0.61 - 0.4) * 0.6 + Math.sin((x * 0.37 + z) * k * 1.71 + 2.1) * 0.4;
  const flat = smoothstep(t.hatchFlatRadiusMeters, t.hatchFlatRadiusMeters + 3, Math.hypot(x, z));
  return n * (t.maxReliefMeters / 2) * flat;
}

/** 격자 꼭짓점 높이 (열 우선: index = row + col × rows, Rapier heightfield 규약). */
export function buildHeightSamples(config: ExteriorZonesConfig, grid: TerrainGrid): Float32Array {
  const out = new Float32Array(grid.rows * grid.cols);
  for (let c = 0; c < grid.cols; c++) {
    const x = grid.minX + c * TERRAIN_CELL_METERS;
    for (let r = 0; r < grid.rows; r++) {
      const z = grid.minZ + r * TERRAIN_CELL_METERS;
      out[r + c * grid.rows] = evaluateGroundHeight(config, x, z);
    }
  }
  return out;
}

// ───────────── 경계 (재 능선·현무암 벽) ─────────────

export interface WallSegment {
  readonly id: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly halfX: number;
  readonly halfZ: number;
  readonly height: number;
  readonly kind: 'ashRidge' | 'basalt';
  /** 끝 덩어리가 상자 밖으로 삐져나오지 않게 한다 (격납고 외벽과 맞닿는 둔덕). */
  readonly flushEnds?: boolean;
}

/**
 * 구역마다 폭이 달라지는 양옆 경계 + 구역 사이 단차 연결 벽 + 뒤(−165m)·앞(벙커 뒤) 막음벽.
 * 벽은 구역 폭 바로 바깥에 세운다 (|x| > halfWidth).
 */
export function buildBoundaryWalls(config: ExteriorZonesConfig): WallSegment[] {
  const t = config.terrain;
  const thick = 1.5;
  const walls: WallSegment[] = [];
  const zones = config.zones;
  zones.forEach((zone, i) => {
    // 첫 구역 양옆 능선은 격납고 입구 벽 선(rearBoundaryZ)에서 정확히 끝난다 (상자 끝 = z0 + thick)
    const z0 = i === 0 ? t.rearBoundaryZ - thick : -zone.zRangeMeters[0];
    const z1 = i === zones.length - 1 ? t.backWallZ : -zone.zRangeMeters[1];
    const cz = (z0 + z1) / 2;
    const hz = Math.abs(z0 - z1) / 2;
    const kind = i === zones.length - 1 ? 'basalt' : 'ashRidge';
    for (const side of [-1, 1]) {
      walls.push({ id: `${zone.zoneId}_${side < 0 ? 'W' : 'E'}`, centerX: side * (zone.halfWidthMeters + thick), centerZ: cz, halfX: thick, halfZ: hz + thick, height: t.ridgeHeightMeters, kind, flushEnds: i === 0 });
    }
    // 다음 구역이 더 넓으면 그 경계에서 옆으로 이어 막는다
    const next = zones[i + 1];
    if (next && next.halfWidthMeters > zone.halfWidthMeters) {
      const span = next.halfWidthMeters - zone.halfWidthMeters;
      for (const side of [-1, 1]) {
        walls.push({
          id: `${zone.zoneId}_to_${next.zoneId}_${side < 0 ? 'W' : 'E'}`,
          centerX: side * (zone.halfWidthMeters + span / 2 + thick),
          centerZ: z1 - thick,
          halfX: span / 2 + thick,
          halfZ: thick,
          height: t.ridgeHeightMeters,
          kind: 'ashRidge',
        });
      }
    }
  });
  const widest = Math.max(...zones.map((z) => z.halfWidthMeters));
  const firstHalf = zones[0].halfWidthMeters;
  walls.push({ id: 'BackWall', centerX: 0, centerZ: t.backWallZ - thick, halfX: widest + 2 * thick, halfZ: thick, height: t.ridgeHeightMeters * 1.6, kind: 'basalt' });
  // Step 5: 가운데는 격납고 입구 벽이 막으므로, 뒤 경계 둔덕은 격납고 외곽 양옆만 채운다
  const inner = t.bunkerFootprintHalfWidthMeters;
  const outer = firstHalf + 2 * thick;
  for (const side of [-1, 1]) {
    walls.push({
      id: `RearWall_${side < 0 ? 'W' : 'E'}`,
      centerX: side * (inner + outer) / 2,
      centerZ: t.rearBoundaryZ + thick,
      halfX: (outer - inner) / 2,
      halfZ: thick,
      height: t.ridgeHeightMeters,
      kind: 'ashRidge',
      flushEnds: true,
    });
  }
  return walls;
}

// ───────────── 1-B 매몰 도로·변전 울타리·쓰러진 가로등 ─────────────

/** 바닥에 놓인 상자 장애물 (y = 밑면). 콜라이더와 메시가 같은 값을 쓴다. */
export interface PropBox {
  readonly id: string;
  readonly kind: 'fencePanel' | 'fencePost' | 'lampPole' | 'lampHead' | 'roadSlab';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly halfX: number;
  readonly halfY: number;
  readonly halfZ: number;
  readonly yawRad: number;
  /** 기울기 (X축 회전, rad). 반쯤 넘어진 울타리. */
  readonly tiltRad: number;
  /** 물리 콜라이더 여부 (도로 노면 조각은 장식). */
  readonly solid: boolean;
}

/** 2차선 도로 조각 (재 둔덕 사이로 드러난 부분만). 노란 중앙선 조각 포함. */
export interface RoadSegment {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly width: number;
  readonly yawRad: number;
  /** 중앙선 조각 시작·끝 비율 [0..1] 목록. */
  readonly lineDashes: ReadonlyArray<readonly [number, number]>;
}

/** 1-C 용암 균열 띠. */
export interface LavaStrip {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly width: number;
  readonly yawRad: number;
  readonly phase: number;
}

/** 1-A 이미 드러난 구 문명 바닥 조각 (#2B2F36). */
export interface FloorReveal {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface ExteriorLayout {
  readonly grid: TerrainGrid;
  readonly walls: readonly WallSegment[];
  readonly roads: readonly RoadSegment[];
  readonly props: readonly PropBox[];
  readonly lavaStrips: readonly LavaStrip[];
  readonly floorReveals: readonly FloorReveal[];
  readonly nodes: readonly NodePlacement[];
}

interface Blocker {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

function zoneBounds(zone: ExteriorZoneConfig): { zNear: number; zFar: number } {
  return { zNear: -zone.zRangeMeters[0], zFar: -zone.zRangeMeters[1] };
}

/** 1-B 도로·울타리·가로등 배치 (구역 설정에서 위치를 계산). */
function buildRoadAndSubstation(zone: ExteriorZoneConfig, rng: RandomSource): { roads: RoadSegment[]; props: PropBox[] } {
  const { zNear, zFar } = zoneBounds(zone);
  const roads: RoadSegment[] = [];
  const props: PropBox[] = [];
  // 도로: 구역 중간을 비스듬히 가로지르고, 재 둔덕에 끊겨 3토막만 드러난다
  const roadZ = zNear + (zFar - zNear) * 0.42;
  const roadYaw = 0.22;
  const span = zone.halfWidthMeters * 2;
  const pieces = 3;
  for (let i = 0; i < pieces; i++) {
    const u = (i + 0.5) / pieces - 0.5;
    const len = (span / pieces) * (0.62 + rng() * 0.2);
    const along = u * span;
    roads.push({
      id: `Road_${i}`,
      x: Math.cos(roadYaw) * along,
      z: roadZ - Math.sin(roadYaw) * along,
      length: len,
      width: 7.2,
      yawRad: roadYaw,
      lineDashes: [[0.05, 0.22], [0.36, 0.5], [0.66, 0.78]].filter(() => rng() > 0.2) as Array<[number, number]>,
    });
  }
  // 기울어진 변전 울타리: 도로 너머 동쪽 (x > 0), 기둥 + 철망 패널
  const fenceZ0 = zNear + (zFar - zNear) * 0.62;
  const fenceX = zone.halfWidthMeters * 0.38;
  const fenceCount = 7;
  for (let i = 0; i < fenceCount; i++) {
    const z = fenceZ0 - i * 2.6;
    const tilt = 0.18 + rng() * 0.28;
    props.push({ id: `FencePost_${i}`, kind: 'fencePost', x: fenceX, y: 0, z, halfX: 0.06, halfY: 1.1, halfZ: 0.06, yawRad: 0, tiltRad: tilt, solid: true });
    if (i < fenceCount - 1 && rng() > 0.15) {
      props.push({ id: `FencePanel_${i}`, kind: 'fencePanel', x: fenceX, y: 0, z: z - 1.3, halfX: 0.03, halfY: 0.95, halfZ: 1.25, yawRad: 0, tiltRad: tilt, solid: true });
    }
  }
  // 쓰러진 가로등: 도로 옆에 눕혀져 반쯤 묻힘
  const lamps = [
    { x: -zone.halfWidthMeters * 0.55, z: roadZ + 4.2, yaw: 1.2 },
    { x: zone.halfWidthMeters * 0.7, z: roadZ - 7.5, yaw: -0.5 },
    { x: -zone.halfWidthMeters * 0.25, z: roadZ - 12, yaw: 2.4 },
  ];
  lamps.forEach((l, i) => {
    props.push({ id: `LampPole_${i}`, kind: 'lampPole', x: l.x, y: 0, z: l.z, halfX: 0.09, halfY: 0.09, halfZ: 3.4, yawRad: l.yaw, tiltRad: 0, solid: true });
    const hx = l.x + Math.sin(l.yaw) * 3.4;
    const hz = l.z + Math.cos(l.yaw) * 3.4;
    props.push({ id: `LampHead_${i}`, kind: 'lampHead', x: hx, y: 0, z: hz, halfX: 0.22, halfY: 0.12, halfZ: 0.45, yawRad: l.yaw, tiltRad: 0, solid: true });
  });
  return { roads, props };
}

function buildLavaStrips(zone: ExteriorZoneConfig, laneHalf: number, rng: RandomSource): LavaStrip[] {
  const { zNear, zFar } = zoneBounds(zone);
  const strips: LavaStrip[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const z = zNear + ((i + 0.5) / count) * (zFar - zNear) + (rng() - 0.5) * 3;
    const side = i % 2 === 0 ? -1 : 1;
    const len = 6 + rng() * 9;
    // 중앙 개척로는 가로지르지 않게 한쪽에만
    const x = side * (laneHalf + 1.5 + len * 0.5 * 0.8 + rng() * (zone.halfWidthMeters - laneHalf - len * 0.5 - 4));
    strips.push({ id: `Lava_${i}`, x, z, length: len, width: 0.35 + rng() * 0.45, yawRad: (rng() - 0.5) * 1.2 + Math.PI / 2, phase: rng() * 10 });
  }
  return strips;
}

/**
 * 구역별 노드 분포 → 배치 (시드 고정). 거절 표본 추출:
 * 중앙 개척로·해치 평탄부·파츠 주변·도로 소품·다른 노드와 겹치지 않게.
 */
function scatterNodes(
  config: ExteriorZonesConfig,
  nodes: VolcanicNodesConfig,
  blockers: Blocker[],
  rng: RandomSource,
): NodePlacement[] {
  const t = config.terrain;
  const out: NodePlacement[] = [];
  const placed: Blocker[] = [];
  for (const zone of config.zones) {
    const { zNear, zFar } = zoneBounds(zone);
    for (const [typeId, count] of Object.entries(zone.nodeDistribution)) {
      const type = findNodeType(nodes, typeId);
      for (let n = 0; n < count; n++) {
        let ok = false;
        for (let attempt = 0; attempt < 400 && !ok; attempt++) {
          const x = (rng() * 2 - 1) * (zone.halfWidthMeters - t.zoneEdgeMarginMeters - type.radiusMeters);
          const z = zNear - t.zoneEdgeMarginMeters * 0.5 - rng() * (zNear - zFar - t.zoneEdgeMarginMeters);
          if (Math.abs(x) < t.clearLaneHalfWidthMeters + type.radiusMeters) continue;
          if (Math.hypot(x, z) < t.hatchFlatRadiusMeters + 2 + type.radiusMeters) continue;
          if (blockers.some((b) => Math.hypot(b.x - x, b.z - z) < b.r + type.radiusMeters)) continue;
          if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + type.radiusMeters + t.nodeMinSpacingMeters * 0.5)) continue;
          const id = `${zone.zoneId}_${typeId}_${n}`;
          out.push({ nodeId: id, nodeTypeId: typeId, x, z, y: evaluateGroundHeight(config, x, z) - 0.03, yawRad: rng() * Math.PI * 2 });
          placed.push({ x, z, r: type.radiusMeters + t.nodeMinSpacingMeters * 0.5 });
          ok = true;
        }
        if (!ok) throw new Error(`노드 배치 실패: ${zone.zoneId} ${typeId} #${n} (구역이 너무 좁거나 개수가 많습니다)`);
      }
    }
  }
  return out;
}

/** 외부 화산 전체 배치. 같은 시드면 언제나 같은 결과 (물리·화면·검증이 공유). */
export function buildExteriorLayout(
  config: ExteriorZonesConfig,
  parts: ExosuitPartsConfig,
  nodes: VolcanicNodesConfig,
  seed = 4242,
): ExteriorLayout {
  const rng = createSeededRandom(seed);
  const grid = terrainGrid(config);
  const walls = buildBoundaryWalls(config);
  const roads: RoadSegment[] = [];
  const props: PropBox[] = [];
  const lavaStrips: LavaStrip[] = [];
  const floorReveals: FloorReveal[] = [];
  const blockers: Blocker[] = [];
  const laneHalf = config.terrain.clearLaneHalfWidthMeters;

  config.zones.forEach((zone, i) => {
    // 구역 순서로 성격이 정해진다: 1번째 외곽(문명 바닥 조각), 2번째 매몰 도로·변전, 3번째 이후 용암 균열
    if (i === 0) {
      const { zNear, zFar } = zoneBounds(zone);
      for (let k = 0; k < 6; k++) {
        const side = k % 2 === 0 ? -1 : 1;
        floorReveals.push({ x: side * (laneHalf + 2 + rng() * (zone.halfWidthMeters - laneHalf - 6)), z: zNear - 8 - rng() * (zNear - zFar - 12), radius: 0.8 + rng() * 0.9 });
      }
    } else if (i === 1) {
      const built = buildRoadAndSubstation(zone, rng);
      roads.push(...built.roads);
      props.push(...built.props);
      for (const p of built.props) blockers.push({ x: p.x, z: p.z, r: Math.max(p.halfX, p.halfZ) + 1.2 });
    } else {
      const strips = buildLavaStrips(zone, laneHalf, rng);
      lavaStrips.push(...strips);
      for (const s of strips) blockers.push({ x: s.x, z: s.z, r: s.length * 0.5 + 0.8 });
    }
  });
  for (const part of parts.parts) {
    blockers.push({ x: part.spawnPosition[0], z: part.spawnPosition[2], r: config.terrain.partClearRadiusMeters });
  }
  // 랜드마크 송전탑 발치
  blockers.push({ x: PYLON_OFFSET_X, z: config.landmarks.pylonZ, r: 6 });
  const placements = scatterNodes(config, nodes, blockers, rng);
  return { grid, walls, roads, props, lavaStrips, floorReveals, nodes: placements };
}
