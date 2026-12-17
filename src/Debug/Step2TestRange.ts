/**
 * Step 2 검증용 화이트박스 시험장. (Step 4의 실제 외부 구역과는 별개인 디버그 전용 장면)
 * 배치 정의(LAYOUT)를 물리(Rapier)와 화면(three)이 함께 쓰므로 Node 검증기와 브라우저가 같은 지형을 본다.
 * 좌표: 벙커 해치 = 원점, 개척 방향 = −Z.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../Core/Contracts/CommonTypes.ts';
import { GROUPS_WORLD } from '../Core/Physics/CollisionGroups.ts';

type RapierModule = typeof RAPIER;

export interface BoxSpec {
  readonly id: string;
  /** 바닥 중심 (y = 밑면 높이). */
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly kind: 'step' | 'block';
}

export interface RampSpec {
  readonly id: string;
  readonly x: number;
  /** 경사 시작(낮은 쪽) Z. −Z 방향으로 올라간다. */
  readonly zStart: number;
  readonly width: number;
  readonly length: number;
  readonly angleDeg: number;
}

export const BUNKER_HATCH_POSITION: Vec3Like = Object.freeze({ x: 0, y: 0, z: 0 });
export const DRONE_SPAWN = Object.freeze({ position: { x: 0, y: 0, z: -4 }, yawRad: 0, pitchRad: -0.12 });

export const TEST_RANGE_LAYOUT = Object.freeze({
  steps: [
    // 메인 레인: 0.15m 단차 (검증 2)
    { id: 'Step015', x: 0, z: -10.5, width: 3, depth: 3, height: 0.15, kind: 'step' },
    { id: 'Step010', x: 4.5, z: -10.5, width: 3, depth: 3, height: 0.1, kind: 'step' },
    { id: 'Step017', x: -4.5, z: -10.5, width: 3, depth: 3, height: 0.17, kind: 'step' },
    // 넘을 수 없어야 하는 0.36m 턱 (대규모 개편: maxStepHeight 0.28 — 지각 타일 최대 0.26m은 넘고 그보다 높은 턱은 막힘)
    { id: 'Ledge036', x: -9, z: -10.5, width: 3, depth: 3, height: 0.36, kind: 'block' },
  ] satisfies BoxSpec[],
  ramps: [
    { id: 'Ramp20', x: 10, zStart: -7, width: 3, length: 6, angleDeg: 20 },
    { id: 'Ramp45', x: -14, zStart: -7, width: 3, length: 3, angleDeg: 45 },
  ] satisfies RampSpec[],
});

/** 시험장 충돌체를 만든다 (Node 검증기와 브라우저 공용). */
export function buildTestRangePhysics(R: RapierModule, world: RAPIER.World): void {
  // 모든 정적 지형은 World 충돌 그룹 (드론·노드·파편과 부딪힘)
  const add = (desc: RAPIER.ColliderDesc) => world.createCollider(desc.setCollisionGroups(GROUPS_WORLD).setSolverGroups(GROUPS_WORLD));
  // 지면: 윗면 y = 0
  add(R.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0));
  for (const s of TEST_RANGE_LAYOUT.steps) {
    add(R.ColliderDesc.cuboid(s.width / 2, s.height / 2, s.depth / 2).setTranslation(s.x, s.height / 2, s.z));
  }
  for (const r of TEST_RANGE_LAYOUT.ramps) {
    const pose = rampPose(r);
    add(
      R.ColliderDesc.cuboid(r.width / 2, pose.thickness / 2, r.length / 2)
        .setTranslation(pose.center.x, pose.center.y, pose.center.z)
        .setRotation(pose.quaternion),
    );
  }
  // 벙커 외벽 (드론이 해치 뒤로 통과하지 못하게)
  add(R.ColliderDesc.cuboid(6, 2, 3).setTranslation(0, 2, 4));
}

/** 경사판의 중심·회전. 경사면 윗면이 zStart에서 지면(y=0)과 맞닿는다. */
export function rampPose(r: RampSpec): {
  center: Vec3Like;
  quaternion: { x: number; y: number; z: number; w: number };
  thickness: number;
} {
  const a = (r.angleDeg * Math.PI) / 180;
  const thickness = 0.4;
  // 경사면 윗면 중앙점
  const topMid = { x: r.x, y: Math.sin(a) * (r.length / 2), z: r.zStart - Math.cos(a) * (r.length / 2) };
  // 윗면 법선 (−Z로 올라가는 경사: 법선은 +Z 쪽으로 기움)
  const normal = { y: Math.cos(a), z: Math.sin(a) };
  const center = { x: topMid.x, y: topMid.y - normal.y * (thickness / 2), z: topMid.z - normal.z * (thickness / 2) };
  // X축 기준 +a 회전 (앞(−Z) 끝이 올라감)
  const half = a / 2;
  return { center, quaternion: { x: Math.sin(half), y: 0, z: 0, w: Math.cos(half) }, thickness };
}
