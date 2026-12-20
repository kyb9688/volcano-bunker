/**
 * Step 7 파츠 복원·도크 장착 수식 (사전 계산 테이블 없음, 모두 런타임 계산).
 *  - 피보나치 구면 분포: i번째 점 y = 1 − 2(i + 0.5)/n, 반지름 √(1 − y²), 경도 = i × 황금각(π(3 − √5))
 *  - 타원체 표면적 근사 (Knud Thomsen, p = 1.6075): 4π((aᵖbᵖ + aᵖcᵖ + bᵖcᵖ)/3)^(1/p)
 *  - 청크 하나가 덮어야 할 반지름: √(표면적 / (π·n)) × coverageScale
 *  - 제거율 = 제거 청크 / 전체 청크, 자동 마무리 = 제거율 ≥ autoFinishStrippedRatio
 *  - 열선 체류: heat += dt (노즐 반경 안 + 카메라를 향한 면), heat ≥ stripHeatDwellSec 이면 분리
 *  - 분리 임펄스 = min + (max − min) × u  (u = 시드 난수 0~1)
 *  - 점퍼 케이블 포물선: P(t) = lerp(A, B, t) + up × 4h·t(1 − t)
 *  - 2관절 정비 암 IK (코사인 법칙): 팔꿈치 내각 = acos((L1² + L2² − d²) / 2L1L2)
 */

/** 단위 구면 위 n개 균일 분포 점 (피보나치 격자). */
export function fibonacciSpherePoints(n: number, minY = -1): Array<[number, number, number]> {
  if (!Number.isInteger(n) || n <= 0) throw new RangeError(`점 개수는 양의 정수여야 합니다: ${n}`);
  if (!(minY >= -1 && minY < 1)) throw new RangeError(`아래 한계 y는 −1 이상 1 미만이어야 합니다: ${minY}`);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const out: Array<[number, number, number]> = [];
  // 구면 띠 [minY, 1]의 면적은 높이에 비례하므로 y를 균등 간격으로 두면 띠 위에서도 고르게 퍼진다 (minY = −1이면 구 전체)
  for (let i = 0; i < n; i++) {
    const y = 1 - ((1 - minY) * (i + 0.5)) / n;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    out.push([Math.cos(theta) * r, y, Math.sin(theta) * r]);
  }
  return out;
}

/** 반축 a, b, c 타원체의 표면적 근사. */
export function ellipsoidSurfaceArea(a: number, b: number, c: number): number {
  const p = 1.6075;
  const ap = Math.pow(a, p);
  const bp = Math.pow(b, p);
  const cp = Math.pow(c, p);
  return 4 * Math.PI * Math.pow((ap * bp + ap * cp + bp * cp) / 3, 1 / p);
}

/** 청크 n개가 타원체 표면을 덮도록 하는 청크 반지름. */
export function evaluateCrustChunkRadius(a: number, b: number, c: number, count: number, coverageScale: number, minY = -1): number {
  // 덮는 면적 = 타원체 표면적 × 구면 띠 비율 (1 − minY) / 2
  const area = ellipsoidSurfaceArea(a, b, c) * ((1 - minY) / 2);
  return Math.sqrt(area / (Math.PI * count)) * coverageScale;
}

export function evaluateStrippedRatio(removedChunks: number, totalChunks: number): number {
  if (totalChunks <= 0) return 1;
  return Math.max(0, Math.min(1, removedChunks / totalChunks));
}

/** 90% 규칙: 제거율이 임계 비율 이상이면 남은 청크를 한 번에 털어 낸다. */
export function shouldAutoFinishStripping(removedChunks: number, totalChunks: number, autoFinishRatio: number): boolean {
  return evaluateStrippedRatio(removedChunks, totalChunks) >= autoFinishRatio - 1e-9;
}

/** 열선 체류 누적 (반경 안일 때만 증가, 밖이면 그대로). 분리 여부를 함께 돌려준다. */
export function accumulateStripHeat(heat: number, dt: number, inBrush: boolean, dwellSec: number): { heat: number; detach: boolean } {
  const next = inBrush ? heat + Math.max(0, dt) : heat;
  return { heat: next, detach: next >= dwellSec };
}

/** 분리 임펄스 크기 (N·s). */
export function evaluateChunkImpulse(min: number, max: number, u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return min + (max - min) * t;
}

/** 점퍼 케이블 포물선 위 한 점 (out = [x, y, z]). */
export function parabolicArcPoint(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  heightMeters: number,
  t: number,
): [number, number, number] {
  const u = Math.max(0, Math.min(1, t));
  const lift = 4 * heightMeters * u * (1 - u);
  return [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u + lift, from[2] + (to[2] - from[2]) * u];
}

/**
 * 2관절 IK: 어깨에서 목표까지 거리 d에 대해
 *  - shoulderOffset: 어깨→목표 직선에서 위팔이 벌어지는 각
 *  - elbowBend: 위팔 연장선 대비 아래팔이 꺾이는 각 (0 = 일직선)
 * 닿지 않는 거리는 도달 범위로 잘라 쓴다 (reachable = false).
 */
export function solveTwoBoneIk(upper: number, fore: number, distance: number): { shoulderOffset: number; elbowBend: number; reachable: boolean } {
  const maxReach = upper + fore - 1e-6;
  const minReach = Math.abs(upper - fore) + 1e-6;
  const d = Math.max(minReach, Math.min(maxReach, distance));
  const cosShoulder = (upper * upper + d * d - fore * fore) / (2 * upper * d);
  const cosElbow = (upper * upper + fore * fore - d * d) / (2 * upper * fore);
  const shoulderOffset = Math.acos(Math.max(-1, Math.min(1, cosShoulder)));
  const elbowInterior = Math.acos(Math.max(-1, Math.min(1, cosElbow)));
  return { shoulderOffset, elbowBend: Math.PI - elbowInterior, reachable: distance <= upper + fore && distance >= Math.abs(upper - fore) };
}
