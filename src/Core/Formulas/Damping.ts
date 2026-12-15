/**
 * 프레임 독립 지수 감쇠 수식. 이동 가감속, 카메라 Y 댐핑, 뷰모델 관성 복원이 모두 이 수식을 쓴다.
 *   α = 1 - e^(-λ·dt)
 *   x(t+dt) = x(t) + (target - x(t)) · α
 * 프레임 속도가 달라도 같은 시간 뒤 같은 값에 도달한다 (λ는 1초당 수렴 속도, 시간 상수 = 1/λ).
 */

export function evaluateDampingAlpha(lambda: number, dt: number): number {
  if (!Number.isFinite(lambda) || lambda < 0) throw new RangeError(`lambda는 0 이상이어야 합니다: ${lambda}`);
  if (!Number.isFinite(dt) || dt < 0) throw new RangeError(`dt는 0 이상이어야 합니다: ${dt}`);
  return 1 - Math.exp(-lambda * dt);
}

export function dampScalar(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * evaluateDampingAlpha(lambda, dt);
}

/** 미세 호버 호흡: Δy = sin(2π·f·t)·A */
export function evaluateHoverBob(timeSec: number, frequencyHz: number, amplitudeMeters: number): number {
  return Math.sin(2 * Math.PI * frequencyHz * timeSec) * amplitudeMeters;
}
