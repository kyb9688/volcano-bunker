/**
 * 화산 아트 팔레트 + PBR 머티리얼 토큰.
 * 프로젝트 전역의 색은 반드시 이 모듈을 거친다 (어두운 재와 바위가 섞여 탁해지는 문제 방지).
 * 이 파일은 three.js에 의존하지 않는 순수 데이터다. three 머티리얼 생성은 TokenMaterials.ts가 맡는다.
 */

export interface HexRange {
  /** 범위 시작 색 (#RRGGBB). 단일 색 토큰은 min === max. */
  readonly min: string;
  readonly max: string;
}

export interface NumberRange {
  readonly min: number;
  readonly max: number;
}

export interface PbrGuide {
  readonly roughness: NumberRange;
  readonly metallic: NumberRange;
  /** 발광 여부. 강도(HDR)는 색과 분리된 파라미터로 둔다. */
  readonly emissive: boolean;
  /**
   * 발광 토큰의 기본 HDR 강도. 실제 값은 머티리얼 생성 시 따로 넘길 수 있다.
   * 1.0을 넘기면 톤 매핑에서 색이 흰색 쪽으로 밀려 팔레트 색상이 틀어진다 (붉은 주황 → 연분홍).
   * 더 강한 빛 번짐은 이후 블룸 후처리 강도로 조절한다.
   */
  readonly defaultEmissiveIntensity: number;
}

export interface PaletteToken {
  readonly key: string;
  readonly usage: string;
  readonly hex: HexRange;
  readonly pbr: PbrGuide;
}

function token(key: string, usage: string, hex: HexRange, pbr: PbrGuide): PaletteToken {
  return Object.freeze({ key, usage, hex: Object.freeze(hex), pbr: Object.freeze(pbr) });
}

const NONE = 0;

export const VolcanicPaletteTokens = Object.freeze({
  AshTerrainLight: token(
    'AshTerrainLight',
    '미파쇄 화산재 지형 (어두운 검정/짙은 회색 금지)',
    { min: '#B8B5AE', max: '#CFCBC2' },
    { roughness: { min: 0.85, max: 0.95 }, metallic: { min: 0, max: 0 }, emissive: false, defaultEmissiveIntensity: NONE },
  ),
  ExposedCivilizationFloor: token(
    'ExposedCivilizationFloor',
    '파쇄 후 드러나는 구 문명 바닥 (슬레이트·철판)',
    { min: '#2B2F36', max: '#2B2F36' },
    { roughness: { min: 0.55, max: 0.7 }, metallic: { min: 0.25, max: 0.45 }, emissive: false, defaultEmissiveIntensity: NONE },
  ),
  SafetyStripeYellow: token(
    'SafetyStripeYellow',
    '구 문명 바닥·방폭문 경계선',
    { min: '#EAB308', max: '#EAB308' },
    { roughness: { min: 0.5, max: 0.5 }, metallic: { min: 0.1, max: 0.1 }, emissive: false, defaultEmissiveIntensity: NONE },
  ),
  HeatDangerOrange: token(
    'HeatDangerOrange',
    '용암 균열, 파괴 약점, 용광로, 과열 경고',
    { min: '#FF4D1A', max: '#FF8A00' },
    { roughness: { min: 0.4, max: 0.6 }, metallic: { min: 0, max: 0 }, emissive: true, defaultEmissiveIntensity: 1.0 },
  ),
  RestorationCyan: token(
    'RestorationCyan',
    '인간 재건 시설, 복원 완료 파츠, 스캐너 펄스, 안전 상태',
    { min: '#00E5FF', max: '#00E5FF' },
    { roughness: { min: 0.3, max: 0.5 }, metallic: { min: 0, max: 0.2 }, emissive: true, defaultEmissiveIntensity: 1.0 },
  ),
  FacilityColdWhite: token(
    'FacilityColdWhite',
    '벙커 작업등, 정상 상태 LED',
    { min: '#F0F8FF', max: '#F0F8FF' },
    { roughness: { min: 0.3, max: 0.5 }, metallic: { min: 0, max: 0 }, emissive: true, defaultEmissiveIntensity: 1.0 },
  ),
});

export type PaletteTokenKey = keyof typeof VolcanicPaletteTokens;

export const ALL_PALETTE_TOKEN_KEYS: readonly PaletteTokenKey[] = Object.freeze(
  Object.keys(VolcanicPaletteTokens) as PaletteTokenKey[],
);

function clamp01(t: number): number {
  return Math.min(1, Math.max(0, t));
}

function parseHex(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) throw new Error(`잘못된 색 코드: ${hex}`);
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** 토큰 색 범위 안에서 t(0~1) 위치의 색을 고른다 (sRGB 선형 보간). */
export function sampleTokenHex(key: PaletteTokenKey, t = 0.5): string {
  const { min, max } = VolcanicPaletteTokens[key].hex;
  const a = parseHex(min);
  const b = parseHex(max);
  const u = clamp01(t);
  return toHex(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u);
}

/** 범위 안에서 t(0~1) 위치의 값을 고른다. */
export function sampleRange(range: NumberRange, t = 0.5): number {
  return range.min + (range.max - range.min) * clamp01(t);
}
