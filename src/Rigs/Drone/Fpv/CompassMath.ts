import type { Vec3Like } from '../../../Core/Contracts/CommonTypes.ts';

/**
 * 나침반 수학. 월드 북쪽 = −Z, 동쪽 = +X, 방위는 시계 방향(+).
 * three.js 카메라 yaw는 반시계(왼쪽 회전)가 +이므로 나침반 방위 heading = −yaw.
 *   목표 방위 θ_target = atan2(Δx, −Δz)
 *   상대 방위 Δθ = θ_target − heading  (+ 이면 화면 오른쪽)
 */

const TWO_PI = Math.PI * 2;

/** (−π, π] 로 감는다. */
export function wrapPi(angle: number): number {
  let a = ((angle + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
  if (a === -Math.PI) a = Math.PI;
  return a;
}

/** [0, 2π) 로 감는다. */
export function wrapTwoPi(angle: number): number {
  return ((angle % TWO_PI) + TWO_PI) % TWO_PI;
}

export function headingFromYaw(yawRad: number): number {
  return wrapTwoPi(-yawRad);
}

export function bearingToTarget(from: Vec3Like, to: Vec3Like): number {
  return wrapTwoPi(Math.atan2(to.x - from.x, -(to.z - from.z)));
}

export function relativeBearing(from: Vec3Like, to: Vec3Like, yawRad: number): number {
  return wrapPi(bearingToTarget(from, to) - headingFromYaw(yawRad));
}

export function horizontalDistance(from: Vec3Like, to: Vec3Like): number {
  return Math.hypot(to.x - from.x, to.z - from.z);
}

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function cardinalLabel(headingRad: number): string {
  const index = Math.round(wrapTwoPi(headingRad) / (Math.PI / 4)) % 8;
  return CARDINALS[index];
}
