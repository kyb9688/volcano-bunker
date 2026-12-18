/**
 * Step 3 채굴(타격·파쇄·수거) 원본 수식. 모든 값은 설정 JSON의 계수로 런타임 계산한다.
 * three·Rapier에 의존하지 않는 순수 함수라 검증기에서 그대로 확인할 수 있다.
 */

export interface Vec3Mutable {
  x: number;
  y: number;
  z: number;
}

/** 연타 주기(초) = 1 / HitsPerSec(lv). 홀드 입력도 이 주기로 끊어진 개별 스트로크가 된다. */
export function evaluateStrikeIntervalSec(hitsPerSec: number): number {
  if (!Number.isFinite(hitsPerSec) || hitsPerSec <= 0) throw new RangeError(`HitsPerSec는 0보다 커야 합니다: ${hitsPerSec}`);
  return 1 / hitsPerSec;
}

/** 체력 손실률: damageRatio = clamp(1 − currentHp / maxHp, 0, 1). */
export function evaluateDamageRatio(currentHp: number, maxHp: number): number {
  if (!(maxHp > 0)) throw new RangeError(`maxHp는 0보다 커야 합니다: ${maxHp}`);
  return Math.min(1, Math.max(0, 1 - currentHp / maxHp));
}

/**
 * 체력 비율 10% 단위 단계 (타격 횟수와 무관):
 * stage = (currentHp ≤ 0) ? stageCount : (damageRatio > 0 ? clamp(floor(damageRatio · stageCount), 1, stageCount − 1) : 0).
 * floor 앞의 1e-9는 부동소수 오차 보정 (1 − 32/40 = 0.19999… → 2단계가 1단계로 내려가지 않게).
 */
export function evaluateDamageStage(currentHp: number, maxHp: number, stageCount = 10): number {
  if (!Number.isInteger(stageCount) || stageCount < 2) throw new RangeError(`stageCount는 2 이상의 정수여야 합니다: ${stageCount}`);
  if (currentHp <= 0) return stageCount;
  const ratio = evaluateDamageRatio(currentHp, maxHp);
  if (ratio <= 0) return 0;
  return Math.min(stageCount - 1, Math.max(1, Math.floor(ratio * stageCount + 1e-9)));
}

/** 정규화 단계 계수 s = stage / stageCount (0 ~ 1, 1/stageCount 단위). 셰이더 aDamage에 그대로 넘긴다. */
export function evaluateStageFactor(stage: number, stageCount = 10): number {
  return Math.min(1, Math.max(0, stage / stageCount));
}

/** 하위 조각 이탈 거리: spread = maxSpread · s^exponent (초반 밀착 → 4~9단계 급격히 벌어짐). */
export function evaluateShardSpread(s: number, maxSpreadMeters: number, exponent: number): number {
  return maxSpreadMeters * Math.pow(Math.min(1, Math.max(0, s)), exponent);
}

/** 하위 조각 기울기: tiltRad = (maxTiltDeg · π / 180) · s^exponent. */
export function evaluateShardTiltRad(s: number, maxTiltDeg: number, exponent: number): number {
  return ((maxTiltDeg * Math.PI) / 180) * Math.pow(Math.min(1, Math.max(0, s)), exponent);
}

/** GLSL smoothstep과 같은 식. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** 잔열 발광: s < glowStart(0.4) → 0 (어두운 파임만), 그 위로 smoothstep(glowStart, glowFull, s). */
export function evaluateResidualGlow(s: number, glowStart: number, glowFull: number): number {
  return s < glowStart ? 0 : smoothstep(glowStart, glowFull, s);
}

/**
 * 내구도 비율 r → 균열 단계.
 * r ≥ 1: 0(무손상) · r ≤ 0: crackStages(파열) · 그 사이: 1 ~ crackStages−1 (높을수록 깊은 균열).
 * crackStages = 4(수정사항 #2)면 r = 0.75 → 1, 0.5 → 2, 0.25 → 3, 0 → 4 (Lv.1 4타 파괴의 타격별 단계).
 */
export function evaluateCrackStage(durabilityRatio: number, crackStages: number): number {
  if (!Number.isInteger(crackStages) || crackStages < 2) throw new RangeError(`crackStages는 2 이상의 정수여야 합니다: ${crackStages}`);
  const eps = 1e-9;
  if (durabilityRatio >= 1 - eps) return 0;
  if (durabilityRatio <= eps) return crackStages;
  const visibleStages = crackStages - 1;
  return 1 + Math.min(visibleStages - 1, Math.floor((1 - durabilityRatio) * visibleStages + eps));
}

/** 치즐 파워 레벨 → 시각·기능 티어 (Tier 2·3 해금 레벨은 설정값). */
export function evaluateChiselTier(powerLevel: number, tier2UnlockLevel: number, tier3UnlockLevel: number): 1 | 2 | 3 {
  if (powerLevel >= tier3UnlockLevel) return 3;
  if (powerLevel >= tier2UnlockLevel) return 2;
  return 1;
}

/** Tier 3 열기 전이 피해 = 타격 피해 × 전이 비율. */
export function evaluateSplashDamage(strikeDamage: number, splashDamageRatio: number): number {
  return strikeDamage * splashDamageRatio;
}

/** 전이 범위 판정: 타격점에서 노드 중심까지 거리가 반경 이내인지. */
export function isWithinSplashRadius(distanceMeters: number, splashRadiusMeters: number): boolean {
  return distanceMeters <= splashRadiusMeters;
}

export interface ShardLaunchParams {
  readonly radialImpulseMin: number;
  readonly radialImpulseMax: number;
  readonly upwardImpulseBias: number;
}

/**
 * 파편 발사 속도 변화(질량당 충격량, m/s).
 * 방향 = normalize(바깥(수평 단위) + 위 × upwardBias), 크기 = lerp(min, max, u).
 * upwardBias는 수평 1 대비 위쪽 성분 비율 (1.8 → 약 61° 위로 솟는 '바사삭' 분수).
 * 파편 크기와 무관하게 같은 느낌을 내려고 충격량을 질량으로 나눈 속도 변화로 쓴다.
 */
export function evaluateShardLaunchVelocity(
  outward: { readonly x: number; readonly z: number },
  u01: number,
  params: ShardLaunchParams,
  out: Vec3Mutable,
): Vec3Mutable {
  const len = Math.hypot(outward.x, outward.z);
  const dx = len > 1e-6 ? outward.x / len : 1;
  const dz = len > 1e-6 ? outward.z / len : 0;
  const speed = params.radialImpulseMin + (params.radialImpulseMax - params.radialImpulseMin) * clamp01(u01);
  const norm = Math.hypot(1, params.upwardImpulseBias);
  out.x = (dx / norm) * speed;
  out.y = (params.upwardImpulseBias / norm) * speed;
  out.z = (dz / norm) * speed;
  return out;
}

export interface MagnetParams {
  readonly magnetAccel: number;
  readonly magnetMaxSpeed: number;
  /** 목표 방향에 수직인 속도 성분 감쇠 계수(1/s). 궤도를 돌지 않고 곡선으로 빨려 들게 한다. */
  readonly lateralDampingLambda: number;
}

/**
 * 자석 흡입 한 틱 (반-암시적 오일러).
 * a = 목표 방향 × magnetAccel, v ← v + a·dt, 수직 성분 감쇠, |v| ≤ magnetMaxSpeed, p ← p + v·dt.
 * 처음 팝콘 속도가 남아 있어 직선이 아니라 곡선으로 빨려 든다. 남은 거리를 돌려준다.
 */
export function stepMagnetPull(position: Vec3Mutable, velocity: Vec3Mutable, target: { readonly x: number; readonly y: number; readonly z: number }, params: MagnetParams, dt: number): number {
  let dx = target.x - position.x;
  let dy = target.y - position.y;
  let dz = target.z - position.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-6) return 0;
  dx /= dist;
  dy /= dist;
  dz /= dist;
  velocity.x += dx * params.magnetAccel * dt;
  velocity.y += dy * params.magnetAccel * dt;
  velocity.z += dz * params.magnetAccel * dt;
  // 목표 방향 성분과 수직 성분으로 나눠 수직 성분만 감쇠
  const along = velocity.x * dx + velocity.y * dy + velocity.z * dz;
  const keep = Math.exp(-params.lateralDampingLambda * dt);
  velocity.x = dx * along + (velocity.x - dx * along) * keep;
  velocity.y = dy * along + (velocity.y - dy * along) * keep;
  velocity.z = dz * along + (velocity.z - dz * along) * keep;
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
  if (speed > params.magnetMaxSpeed) {
    const s = params.magnetMaxSpeed / speed;
    velocity.x *= s;
    velocity.y *= s;
    velocity.z *= s;
  }
  // 한 틱에 목표를 지나치지 않게 이동 거리 제한
  const travel = Math.min(Math.hypot(velocity.x, velocity.y, velocity.z) * dt, dist);
  const vlen = Math.hypot(velocity.x, velocity.y, velocity.z) || 1;
  position.x += (velocity.x / vlen) * travel;
  position.y += (velocity.y / vlen) * travel;
  position.z += (velocity.z / vlen) * travel;
  return Math.hypot(target.x - position.x, target.y - position.y, target.z - position.z);
}

/** 연속 수거 콤보 피치 배율 = 2^(콤보/12) (한 번 수거할 때마다 반음씩 상승, 최대 한 옥타브). */
export function evaluateComboPitchRatio(comboIndex: number, maxSemitones = 12): number {
  return Math.pow(2, Math.min(Math.max(0, comboIndex), maxSemitones) / 12);
}

/** 균일 분포 정수 [min, max]. */
export function evaluateRandomCount(min: number, max: number, u01: number): number {
  return min + Math.min(max - min, Math.floor(clamp01(u01) * (max - min + 1)));
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// ───────────── 대규모 개편: 일체형 해머 비대칭 4단계 타임라인 ─────────────

export interface HammerTimelineParams {
  readonly windupBaseSec: number;
  readonly windupMinSec: number;
  readonly windupMaxSec: number;
  readonly strikeSec: number;
  readonly hitstopCrackSec: number;
  readonly hitstopShatterSec: number;
  readonly recoveryMinSec: number;
}

export interface HammerTimeline {
  /** 한 주기 = 1 / HitsPerSec. */
  readonly cycleSec: number;
  /** Phase A 백스윙: clamp(windupBase × HitsPerSec(1) / HitsPerSec(lv), min, max). */
  readonly windupSec: number;
  /** Phase B 폭발 스매시 (고정). */
  readonly strikeSec: number;
  /** 클릭 → 타격 판정까지 = windup + strike. */
  readonly impactDelaySec: number;
  /** Phase C 히트스톱 (결과별). */
  readonly hitstopSec: number;
  /** Phase D 재장전: max(recoveryMin, cycle − windup − strike − hitstop). 업그레이드는 주로 이 구간을 줄인다. */
  readonly recoverySec: number;
}

/** 타격 결과에 따른 히트스톱: 허공·튕김 0, 균열 hitstopCrack, 파괴 hitstopShatter. */
export function evaluateHammerHitstop(outcome: 'whiff' | 'blocked' | 'crack' | 'shatter', p: HammerTimelineParams): number {
  return outcome === 'shatter' ? p.hitstopShatterSec : outcome === 'crack' ? p.hitstopCrackSec : 0;
}

/**
 * 비대칭 4단계 해머 타임라인 (수정사항 #2).
 * CycleDuration(lv) = baseCycleDurationSec / (1 + factor·(lv − 1)) = 1 / HitsPerSec(lv).
 * A windup = clamp(windupBase × HitsPerSec(1) / HitsPerSec(lv), min, max) — 기본 주기에서 windupBase, 빨라질수록 비례해 짧아짐
 * B strike 고정 · C hitstop(결과별) · D recovery = max(min, Cycle − A − B − C).
 * Lv.1(0.75s): 0.13 + 0.06 = 클릭 후 0.19s에 타격, 파괴 시 0.05s 멈춤, 남은 0.51s 반동·재장전.
 * baseHitsPerSec를 주지 않으면 hitsPerSec를 기준으로 본다 (windup = windupBase).
 */
export function evaluateHammerTimeline(hitsPerSec: number, p: HammerTimelineParams, outcome: 'whiff' | 'blocked' | 'crack' | 'shatter' = 'crack', baseHitsPerSec = hitsPerSec): HammerTimeline {
  const cycleSec = evaluateStrikeIntervalSec(hitsPerSec);
  const windupSec = Math.min(p.windupMaxSec, Math.max(p.windupMinSec, (p.windupBaseSec * baseHitsPerSec) / hitsPerSec));
  const hitstopSec = evaluateHammerHitstop(outcome, p);
  const recoverySec = Math.max(p.recoveryMinSec, cycleSec - windupSec - p.strikeSec - hitstopSec);
  return { cycleSec, windupSec, strikeSec: p.strikeSec, impactDelaySec: windupSec + p.strikeSec, hitstopSec, recoverySec };
}

/** 입력 버퍼: 재장전 남은 시간이 버퍼 창 안이면 그 클릭을 저장했다가 재장전이 끝나는 프레임에 즉시 발사한다. */
export function isWithinInputBuffer(recoveryRemainingSec: number, bufferSec: number): boolean {
  return recoveryRemainingSec <= bufferSec + 1e-9;
}

/** 이징 (해머 뷰모델·검증 공용). */
export const HammerEasing = {
  easeOutCubic: (t: number) => 1 - Math.pow(1 - clamp01(t), 3),
  easeInExpo: (t: number) => (t <= 0 ? 0 : Math.pow(2, 10 * clamp01(t) - 10)),
  /** 내리꽂기 t³: 처음엔 느리게, 끝에서 가장 빠르게. */
  easeInCubic: (t: number) => Math.pow(clamp01(t), 3),
  easeInOutCubic: (t: number) => {
    const x = clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  },
  easeOutBack: (t: number, overshoot = 1.70158) => {
    const x = clamp01(t) - 1;
    return 1 + (overshoot + 1) * x * x * x + overshoot * x * x;
  },
} as const;
