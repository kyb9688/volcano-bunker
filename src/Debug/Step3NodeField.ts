/**
 * Step 3 시험장 파괴 노드 배치 (디버그 장면 전용).
 * - 검증 1: 메인 레인 x=0, z=−16 용암 기포 (드론을 z=−14.2에서 정면 수평으로 세우면 1.8m 앞)
 * - 검증 5: x=24 일렬 3개 묶음 (중심 간격 1.15m → 가운데를 치면 양옆이 Tier 3 전이 반경 1.45m 안)
 * - 나머지: 기포·잔해·흑요석 섞어 흩뿌림
 */
import type { NodePlacement } from '../Harvest/Nodes/BreakableVolcanicNode.ts';

const BLISTER = 'lava_blister_basic';
const DEBRIS = 'small_buried_debris';
const OBSIDIAN = 'hardened_obsidian_blister';

export const AIM_TEST_NODE_ID = 'Blister_AimTest';
export const AIM_TEST_DRONE_POSITION = Object.freeze({ x: 0, z: -14.2 });
export const SPLASH_CLUSTER_IDS = Object.freeze(['Blister_SplashL', 'Blister_SplashC', 'Blister_SplashR']);
export const SPLASH_TEST_DRONE_POSITION = Object.freeze({ x: 24, z: -12.2 });

export const STEP3_NODE_PLACEMENTS: readonly NodePlacement[] = Object.freeze([
  { nodeId: AIM_TEST_NODE_ID, nodeTypeId: BLISTER, x: 0, z: -16 },
  { nodeId: 'Blister_01', nodeTypeId: BLISTER, x: -1.6, z: -18.2, yawRad: 0.6 },
  { nodeId: 'Blister_02', nodeTypeId: BLISTER, x: 1.9, z: -19.6, yawRad: 1.9 },
  { nodeId: 'Blister_03', nodeTypeId: BLISTER, x: -3.3, z: -21.2, yawRad: 2.7 },
  { nodeId: 'Blister_04', nodeTypeId: BLISTER, x: 4.3, z: -16.4, yawRad: 4.1 },
  { nodeId: 'Blister_05', nodeTypeId: BLISTER, x: 0.4, z: -24.0, yawRad: 0.2 },
  { nodeId: 'Blister_06', nodeTypeId: BLISTER, x: -5.6, z: -16.2, yawRad: 3.3 },
  { nodeId: 'Debris_01', nodeTypeId: DEBRIS, x: 6.8, z: -22.0, yawRad: 0.9 },
  { nodeId: 'Debris_02', nodeTypeId: DEBRIS, x: -6.2, z: -27.0, yawRad: 2.2 },
  { nodeId: 'Debris_03', nodeTypeId: DEBRIS, x: 2.6, z: -33.5, yawRad: 4.6 },
  { nodeId: 'Obsidian_01', nodeTypeId: OBSIDIAN, x: -2.2, z: -30.0, yawRad: 1.1 },
  { nodeId: 'Obsidian_02', nodeTypeId: OBSIDIAN, x: 6.0, z: -28.4, yawRad: 5.2 },
  { nodeId: SPLASH_CLUSTER_IDS[0], nodeTypeId: BLISTER, x: 22.85, z: -14, yawRad: 0.4 },
  { nodeId: SPLASH_CLUSTER_IDS[1], nodeTypeId: BLISTER, x: 24.0, z: -14, yawRad: 2.4 },
  { nodeId: SPLASH_CLUSTER_IDS[2], nodeTypeId: BLISTER, x: 25.15, z: -14, yawRad: 4.4 },
  // 전이 반경 밖 대조군 (가운데에서 2.6m)
  { nodeId: 'Blister_SplashFar', nodeTypeId: BLISTER, x: 26.6, z: -14, yawRad: 1.0 },
]);
