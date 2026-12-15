/** 결정적 의사난수 (mulberry32). 같은 seed면 같은 수열 — 절차적 형상·검증 재현에 쓴다. */
export type RandomSource = () => number;

export function createSeededRandom(seed: number): RandomSource {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomRange(rng: RandomSource, min: number, max: number): number {
  return min + (max - min) * rng();
}
