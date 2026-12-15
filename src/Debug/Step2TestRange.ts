/**
 * Step 2 검증용 화이트박스 시험장. (Step 4의 실제 외부 구역과는 별개인 디버그 전용 장면)
 * 배치 정의(LAYOUT)를 물리(Rapier)와 화면(three)이 함께 쓰므로 Node 검증기와 브라우저가 같은 지형을 본다.
 * 좌표: 벙커 해치 = 원점, 개척 방향 = −Z.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../Core/Contracts/CommonTypes.ts';

type RapierModule = typeof RAPIER;

export interface BoxSpec {
  readonly id: string;
  /** 바닥 중심 (y = 밑면 높이). */
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly kind: 'step' | 'block' | 'debris';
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

export interface DomeSpec {
  readonly x: number;
  readonly z: number;
  /** 지면 위로 솟은 높이 = 반지름 (반구). */
  readonly radius: number;
}

export const BUNKER_HATCH_POSITION: Vec3Like = Object.freeze({ x: 0, y: 0, z: 0 });
export const DRONE_SPAWN = Object.freeze({ position: { x: 0, y: 0, z: -4 }, yawRad: 0, pitchRad: -0.12 });

export const TEST_RANGE_LAYOUT = Object.freeze({
  steps: [
    // 메인 레인: 0.15m 단차 (검증 2)
    { id: 'Step015', x: 0, z: -10.5, width: 3, depth: 3, height: 0.15, kind: 'step' },
    { id: 'Step010', x: 4.5, z: -10.5, width: 3, depth: 3, height: 0.1, kind: 'step' },
    { id: 'Step017', x: -4.5, z: -10.5, width: 3, depth: 3, height: 0.17, kind: 'step' },
    // 넘을 수 없어야 하는 0.25m 턱
    { id: 'Ledge025', x: -9, z: -10.5, width: 3, depth: 3, height: 0.25, kind: 'block' },
    // 소형 매몰 잔해 (0.5~1.0m)
    { id: 'Debris1', x: 7, z: -22, width: 1.2, depth: 0.9, height: 0.62, kind: 'debris' },
    { id: 'Debris2', x: -6, z: -27, width: 0.8, depth: 1.4, height: 0.95, kind: 'debris' },
    { id: 'Debris3', x: 2.5, z: -34, width: 1.6, depth: 0.8, height: 0.5, kind: 'debris' },
  ] satisfies BoxSpec[],
  ramps: [
    { id: 'Ramp20', x: 10, zStart: -7, width: 3, length: 6, angleDeg: 20 },
    { id: 'Ramp45', x: -14, zStart: -7, width: 3, length: 3, angleDeg: 45 },
  ] satisfies RampSpec[],
  domes: [
    { x: -1.5, z: -17, radius: 0.45 },
    { x: 1.8, z: -19.5, radius: 0.4 },
    { x: -3.2, z: -21, radius: 0.5 },
    { x: 4.2, z: -16, radius: 0.42 },
    { x: 0.4, z: -24, radius: 0.47 },
    { x: -5.5, z: -15.5, radius: 0.44 },
    { x: 6, z: -28, radius: 0.48 },
    { x: -2, z: -30, radius: 0.41 },
  ] satisfies DomeSpec[],
});

/** 시험장 충돌체를 만든다 (Node 검증기와 브라우저 공용). */
export function buildTestRangePhysics(R: RapierModule, world: RAPIER.World): void {
  // 지면: 윗면 y = 0
  world.createCollider(R.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0));
  for (const s of TEST_RANGE_LAYOUT.steps) {
    world.createCollider(R.ColliderDesc.cuboid(s.width / 2, s.height / 2, s.depth / 2).setTranslation(s.x, s.height / 2, s.z));
  }
  for (const r of TEST_RANGE_LAYOUT.ramps) {
    const pose = rampPose(r);
    world.createCollider(
      R.ColliderDesc.cuboid(r.width / 2, pose.thickness / 2, r.length / 2)
        .setTranslation(pose.center.x, pose.center.y, pose.center.z)
        .setRotation(pose.quaternion),
    );
  }
  for (const d of TEST_RANGE_LAYOUT.domes) {
    world.createCollider(R.ColliderDesc.ball(d.radius).setTranslation(d.x, 0, d.z));
  }
  // 벙커 외벽 (드론이 해치 뒤로 통과하지 못하게)
  world.createCollider(R.ColliderDesc.cuboid(6, 2, 3).setTranslation(0, 2, 4));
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
