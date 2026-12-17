# 대규모 개편 패치 — 1단계 드론 파밍 구간·화산 색감·일체형 해머·HUD·콘솔 유도

날짜: 2026-12-17 · 기반: Step 1~8 구조 유지 (인터페이스·EventBus·설정+공식, 사전 계산 숫자 하드코딩 없음)

## 스크린샷
- 스폰 시점: 콘솔이 화면 중앙, 바닥 시안 유도 띠(셰브런 흐름), 콘솔 위 `드론 출격 콘솔 [E]` 마커, 전용 스포트라이트 — `overhaul-stage1/overhaul-1-spawn.png`
- 외부 1-A: 바닥 전면 화산 껍질 타일(틈새 #FF551A), 호박색 하늘·안개·화산 실루엣, 어두운 HUD 패널(거리 숫자 없음), 나침반 `벙커 8m`, 주황 `[흑요석 광맥]` 라벨 — `overhaul-stage1/overhaul-2-exterior.png`

## 7개 검증 항목 (자동 검증 `OverhaulStage1Verifier` + 기존 Step 1~8 전부 ALL PASS)
| # | 항목 | 확인 방법 |
|---|---|---|
| 1 | 스폰 시 콘솔 중앙 | Step5: 콘솔 중심 NDC (−0.000, −0.012), 개편 검증: 시작 yaw = atan2 계산값 |
| 2 | 타일·흙·단차 오르기 | 1-A/B/C 빈틈 없는 1.1m 격자, 두께 0.20~0.26, 드론 스텝 0.28로 타일 넘기, 0.36 턱은 막힘, 시점 흔들림 프레임당 1.5cm 미만 |
| 3 | TileCleared + 레지스트리 | 타일 파괴 → `TileClearedEvent` 1회, `getClearedGrowableTiles()`에 포함, 흙 노출 |
| 4 | 색감 | 하늘·안개·태양·환경광·타일·틈새·흙·광맥 토큰 값 검사, 1-C로 갈수록 용암 이득 증가 |
| 5 | 해머 손맛 | 윈드업 clamp(0.11/HPS,0.065,0.11) → 타격 0.05 → 히트스톱 0.025/0.05 → 회복, 입력 버퍼 0.20s, 피치 −1.8°/−3.2°, FOV 72→75.5, 섬광 #FF9436, 찌그러짐 0.80, 파편 12~16·불씨 20+ |
| 6 | HUD 거리 숫자 없음 | 배터리/열/적재 패널, 반응형 조준점, 20% 이하 #FF3B1F 깜빡임, `적재 완료 - 귀환` 배지 |
| 7 | 라벨·유도 | 18m 안 또는 조준 시만 표시, 파츠 시안 + `[해머 출력 Lv.N 필요]` 주황 경고, 광맥 주황, 귀환 해치 시안, 겹치는 라벨 자동 정리 |

## 화면 점검 중 고친 것
- 바닥 유도 띠가 아래를 향해(삼각형 감는 방향 반대) 보이지 않던 문제 → 윗면이 앞면이 되도록 수정
- 콘솔 마커가 멀리서 너무 작음 → 화면 크기 보정 기준 거리 6m → 3.6m, 스포트라이트 70 → 150
- 외부가 너무 어두움 → 외부 반구광 1.5 → 5.5, 태양 1.8 → 4.2, 안개 시작/끝 28/230 → 40/320
- 먼 파츠 신호 라벨이 지평선에 겹쳐 쌓임 → 화면 중앙 조준 표시를 35m 이내로 제한 + 겹침 제거
- `PCFSoftShadowMap`(three r187에서 제거됨) 경고 → `PCFShadowMap`

## 파일 표
| 구분 | 파일 | 내용 |
|---|---|---|
| 새 파일 | `src/Harvest/Tiles/*`, `src/World/Terrain/CrustTileLayout.ts` | 화산 껍질 타일 필드·재질·배치 |
| 새 파일 | `src/Data/Models/VolcanicTileGridRegistry.ts` | TileCellState·TileCleared·getClearedGrowableTiles |
| 새 파일 | `src/Data/Configs/volcanic_crust_tiles.config.json`, `CrustTileConfig.ts` | 타일 크기·두께·흔들림·베벨·색 |
| 새 파일 | `src/Harvest/Nodes/HarvestTarget.ts` | 노드·타일 공통 타격 대상 인터페이스 |
| 새 파일 | `src/World/Atmosphere/VolcanicAtmosphere.ts` | 하늘 돔·안개·태양 그림자 |
| 새 파일 | `src/Bunker/Console/ConsoleGuidance.ts`, `console_guidance.config.json`, `ConsoleGuidanceConfig.ts` | 유도 띠·스포트라이트·3D 마커 |
| 새 파일 | `src/Rigs/Drone/Fpv/WorldSpaceLabelSystem.ts` | 월드 공간 라벨 |
| 새 파일 | `src/Debug/OverhaulStage1Verifier.ts` | 개편 7항목 자동 검증 |
| 수정 | `src/Rigs/Drone/DroneViewmodel.ts` | IntegratedHammerArm (팔각 해머 헤드·피스톤·증기 배출구·T1/T2/T3) |
| 수정 | `src/Harvest/Chisel/PneumaticChiselTool.ts`, `HarvestFormulas.ts`, `chisel_harvest.config.json` | 해머 타임라인·입력 버퍼·히트스톱 |
| 수정 | `src/Harvest/Targeting/ForwardProjectionTargeter.ts` | 타일 투영·조준 보정·타일 고정(히스테리시스) |
| 수정 | `src/Rigs/Drone/Fpv/FpvHud.ts`, `ExteriorHudLayer.ts` | HUD 개편, 거리 숫자 제거 |
| 수정 | `DroneCameraRig.ts`, `drone_rig.config.json` | 스텝 0.28, 카메라 상하 속도 제한 |
| 수정 | `ExteriorVolcanicWorldBuilder.ts`, `VolcanicPaletteTokens.ts` | 팔레트·용암 깊이 이득 |
| 수정 | `main.ts`, `runVerifiers.ts` | 대기·콘솔 유도·라벨·검증 연결 |
| 수정 | Step2/3/4/5/8 검증기 | 새 해머 타이밍·타일 지형에 맞게 갱신 |

## 새 파일 전체 코드

### `src/Harvest/Tiles\CrustTileMaterial.ts`
```ts
import * as THREE from 'three';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

/** 특수 타일 단서 코드 (aInfo.x). 셰이더와 필드가 같은 번호를 쓴다. */
export const TILE_CUE_CODE = { none: 0, scrap: 1, obsidianVein: 2, magmaVein: 3, sulfurSteam: 4 } as const;

export interface CrustTileUniforms {
  readonly uTime: { value: number };
  readonly uTileHalf: { value: number };
  readonly uUndulation: { value: number };
  readonly uBevelUnits: { value: number };
}

const k = (name: keyof typeof VolcanicPaletteTokens, which: 'min' | 'max' = 'min') => new THREE.Color(VolcanicPaletteTokens[name].hex[which]);

/**
 * 화산 껍질 타일 재질 (InstancedMesh 공용).
 * - 짙은 숯빛·검붉은 현무암 (#2B211F~#3A2B27, roughness 0.88), 면 단위 굴곡(flatShading)으로 돌 질감.
 * - 이음새: 타일 옆면 아래쪽이 은은한 주황(#FF551A)으로 달아올라 틈새로 잔열이 비친다 (구역이 깊을수록 강함).
 * - aState(x 균열, y 열압, z 조준 하이라이트): 타격하면 중심에서 균열이 번지고 깊은 적주황으로 빛난다.
 * - aInfo(x 단서 코드, y 이음새 세기, z 광맥 세기, w 시드): 흑요석 주황 광맥 / 마그마 금빛 결정선 / 유황 노란 껍질 / 고철 녹.
 */
export function createCrustTileMaterial(tileHalf: number, undulationMeters: number, bevelUnits: number): { material: THREE.MeshStandardMaterial; uniforms: CrustTileUniforms } {
  const material = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: VolcanicPaletteTokens.VolcanicCrustBasalt.pbr.roughness.min,
    metalness: 0.02,
    flatShading: true,
  });
  const uniforms: CrustTileUniforms = {
    uTime: { value: 0 },
    uTileHalf: { value: tileHalf },
    uUndulation: { value: undulationMeters },
    uBevelUnits: { value: bevelUnits },
  };
  const colors = {
    uBasaltA: { value: k('VolcanicCrustBasalt', 'min') },
    uBasaltB: { value: k('VolcanicCrustBasalt', 'max') },
    uSeamColor: { value: k('CrustSeamEmber') },
    uVeinA: { value: k('MoltenVeinGold', 'min') },
    uVeinB: { value: k('MoltenVeinGold', 'max') },
    uSulfur: { value: new THREE.Color('#8C7A34') },
    uRust: { value: new THREE.Color('#5E3A26') },
    uHighlightColor: { value: new THREE.Color('#FFB27A') },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, colors);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute vec4 aState;
        attribute vec4 aInfo;
        uniform float uUndulation;
        varying vec3 vTileLocal;
        varying vec4 vState;
        varying vec4 vInfo;
        float tileHash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tileNoise2(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(tileHash2(i), tileHash2(i + vec2(1, 0)), f.x), mix(tileHash2(i + vec2(0, 1)), tileHash2(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        // 윗면 굴곡: 윗면(단위 높이 1 근처) 꼭짓점만 시드별 잡음으로 들썩인다 (단위 높이 1 ≈ 0.28m)
        float topMask = smoothstep(0.55, 0.95, position.y);
        transformed.y += (tileNoise2(position.xz * 3.1 + aInfo.w * 57.0) - 0.5) * 2.0 * (uUndulation / 0.28) * topMask;
        vTileLocal = transformed;
        vState = aState;
        vInfo = aInfo;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uTime;
        uniform float uTileHalf;
        uniform float uBevelUnits;
        uniform vec3 uBasaltA;
        uniform vec3 uBasaltB;
        uniform vec3 uSeamColor;
        uniform vec3 uVeinA;
        uniform vec3 uVeinB;
        uniform vec3 uSulfur;
        uniform vec3 uRust;
        uniform vec3 uHighlightColor;
        varying vec3 vTileLocal;
        varying vec4 vState;
        varying vec4 vInfo;
        float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(tHash(i), tHash(i + vec2(1, 0)), f.x), mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), f.x), f.y);
        }
        // 2D 보로노이 경계 거리 (균열선·결정선)
        float tVoronoiEdge(vec2 x) {
          vec2 n = floor(x); vec2 f = fract(x);
          vec2 mr = vec2(0.0); vec2 mg = vec2(0.0); float md = 8.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = vec2(tHash(n + g), tHash(n + g + 19.1));
            vec2 r = g + o - f; float d = dot(r, r);
            if (d < md) { md = d; mr = r; mg = g; }
          }
          md = 8.0;
          for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
            vec2 g = mg + vec2(float(i), float(j));
            vec2 o = vec2(tHash(n + g), tHash(n + g + 19.1));
            vec2 r = g + o - f;
            if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
          }
          return md;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          vec2 xz = vTileLocal.xz;
          float seed = vInfo.w * 31.0;
          float n = tNoise(xz * 4.3 + seed) * 0.65 + tNoise(xz * 11.0 - seed) * 0.35;
          vec3 basalt = mix(uBasaltA, uBasaltB, n);
          // 미세한 기공·결
          basalt *= 0.86 + 0.14 * smoothstep(0.02, 0.09, tVoronoiEdge(xz * 9.0 + seed));
          float cue = vInfo.x;
          if (cue > 0.5 && cue < 1.5) basalt = mix(basalt, uRust, smoothstep(0.55, 0.8, tNoise(xz * 6.0 + seed)) * 0.75);
          if (cue > 1.5 && cue < 2.5) basalt *= 0.62; // 흑요석: 더 검고 매끈
          if (cue > 3.5) basalt = mix(basalt, uSulfur, 0.55 + 0.25 * tNoise(xz * 5.0 + seed));
          diffuseColor.rgb *= basalt; // color_fragment가 이미 인스턴스 밝기 변주(vColor)를 곱해 두었다
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          vec2 xz = vTileLocal.xz;
          float seed = vInfo.w * 31.0;
          float y = vTileLocal.y;
          float edgeDist = uTileHalf - max(abs(xz.x), abs(xz.y));
          float isSide = 1.0 - smoothstep(0.0, 0.012, edgeDist);
          // 이음새 잔열: 옆면 아래쪽일수록 뜨겁다 + 윗면 베벨 가장자리에 희미하게
          float seamPulse = 0.85 + 0.15 * sin(uTime * 1.7 + seed * 3.0 + xz.x * 2.0);
          float sideGlow = isSide * (1.0 - smoothstep(0.0, 0.75, y));
          float topEdge = (1.0 - isSide) * (1.0 - smoothstep(0.0, uTileHalf * 0.16, edgeDist)) * smoothstep(0.6, 0.9, y);
          totalEmissiveRadiance += uSeamColor * vInfo.y * seamPulse * (sideGlow * 1.25 + topEdge * 0.22);

          // 특수 타일 광맥
          float cue = vInfo.x;
          float top = smoothstep(0.6, 0.9, y);
          if (cue > 1.5 && cue < 3.5) {
            float warp = tNoise(xz * 2.2 + seed) * 2.4;
            float vein;
            if (cue < 2.5) {
              // 흑요석: 굽이치는 주황 광맥 2~3줄
              float s = abs(sin(dot(xz, vec2(0.8, 0.6)) * 5.5 + warp));
              vein = 1.0 - smoothstep(0.03, 0.16, s);
            } else {
              // 마그마 결정: 금빛 결정 경계선 그물
              vein = 1.0 - smoothstep(0.015, 0.06, tVoronoiEdge(xz * 4.2 + seed));
            }
            float pulse = 0.75 + 0.25 * sin(uTime * 2.4 + seed);
            vec3 veinColor = cue < 2.5 ? uVeinA : uVeinB;
            totalEmissiveRadiance += veinColor * vein * vInfo.z * pulse * max(top, isSide * 0.6);
            diffuseColor.rgb *= 1.0 - vein * 0.6;
          }

          // 타격 균열: 중심에서 번지는 보로노이 균열선, 깊은 적주황 열압
          float crack = vState.x;
          if (crack > 0.001) {
            float reach = crack * uTileHalf * 1.5;
            float region = 1.0 - smoothstep(reach * 0.6, reach + 1e-4, length(xz));
            float edge = tVoronoiEdge(xz * 7.5 + seed * 1.7);
            float width = mix(0.03, 0.09, crack);
            float lines = (1.0 - smoothstep(width * 0.35, width, edge)) * region;
            float flicker = 0.85 + 0.15 * sin(uTime * 8.0 + length(xz) * 19.0);
            diffuseColor.rgb *= 1.0 - lines * 0.75;
            totalEmissiveRadiance += mix(uSeamColor, uVeinB, 0.25) * lines * vState.y * flicker * 2.2;
          }

          // 조준 하이라이트: 윗면 테두리의 은은한 엣지 빛
          float hl = vState.z;
          float rim = (1.0 - smoothstep(0.0, uTileHalf * 0.12, edgeDist)) * top;
          totalEmissiveRadiance += uHighlightColor * hl * (rim * 0.9 + 0.05);
        }`,
      );
  };
  material.customProgramCacheKey = () => 'volcanic-crust-tile-v1';
  return { material, uniforms };
}

/**
 * 베벨 + 윗면 분할 타일 지오메트리. x,z ∈ [−w/2, w/2]m, y ∈ [0, 1] (인스턴스 scaleY = 실제 높이 + 매립 깊이).
 * 윗면 바깥 테두리 꼭짓점을 안쪽·아래로 당겨 모서리를 깎는다.
 */
export function buildCrustTileGeometry(widthMeters: number, bevelMeters: number, bevelUnits: number): THREE.BufferGeometry {
  // 옆면을 3줄로 나눠 맨 윗줄만 깎는다 (아래 2/3은 수직 → 이음새 틈은 좁게, 윗면 가장자리는 V홈)
  const geometry = new THREE.BoxGeometry(widthMeters, 1, widthMeters, 4, 3, 4);
  geometry.translate(0, 0.5, 0);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const half = widthMeters / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < 0.99) continue;
    const onEdgeX = Math.abs(Math.abs(x) - half) < 1e-5;
    const onEdgeZ = Math.abs(Math.abs(z) - half) < 1e-5;
    if (!onEdgeX && !onEdgeZ) continue;
    pos.setXYZ(i, onEdgeX ? Math.sign(x) * (half - bevelMeters) : x, 1 - bevelUnits, onEdgeZ ? Math.sign(z) * (half - bevelMeters) : z);
  }
  geometry.deleteAttribute('uv');
  geometry.computeVertexNormals();
  return geometry;
}
```

### `src/Harvest/Tiles\VolcanicCrustTileField.ts`
```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import { evaluateCrackStage } from '../../Core/Formulas/HarvestFormulas.ts';
import { GROUPS_BREAKABLE_NODE } from '../../Core/Physics/CollisionGroups.ts';
import { findCrustTileType } from '../../Data/Configs/CrustTileConfig.ts';
import type { CrustTileConfig, CrustTileTypeConfig } from '../../Data/Configs/CrustTileConfig.ts';
import { findNodeType } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { VolcanicNodeTypeConfig, VolcanicNodesConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { VolcanicTileGridRegistry } from '../../Data/Models/VolcanicTileGridRegistry.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { CrustTilePlacement } from '../../World/Terrain/CrustTileLayout.ts';
import type { HarvestTarget, HarvestTargetKind, HarvestTargetSource } from '../Nodes/HarvestTarget.ts';
import { buildCrustTileGeometry, createCrustTileMaterial, TILE_CUE_CODE } from './CrustTileMaterial.ts';
import type { CrustTileUniforms } from './CrustTileMaterial.ts';

type RapierModule = typeof RAPIER;

/** 균열 단계별 셰이더 목표: [균열 퍼짐, 열압 발광]. */
const STAGE_VISUALS: Readonly<Record<number, readonly [number, number]>> = { 0: [0, 0], 1: [0.5, 1.0], 2: [1, 2.0] };
const VISUAL_LAMBDA = 16;
/** 윗면 베벨 깊이 계산용 기준 높이 (평균 두께 + 매립 깊이 근처). */
const REFERENCE_UNIT_HEIGHT = 0.28;

export interface CrustTileSquashParams {
  readonly scaleY: number;
  readonly springHz: number;
  readonly dampingRatio: number;
}

interface Chunk {
  readonly mesh: THREE.InstancedMesh;
  readonly state: THREE.InstancedBufferAttribute;
  dirtyState: boolean;
  dirtyMatrix: boolean;
}

/**
 * 껍질 타일 한 칸 (HarvestTarget). 메시는 따로 없고, 소속 청크 InstancedMesh의 인스턴스 하나를 움직인다.
 * 콜라이더는 칸마다 고정 상자 하나 (드론 오토스텝·지면 레이·파편·조준이 같은 상자를 본다).
 */
export class CrustTile implements HarvestTarget {
  readonly nodeId: string;
  readonly placement: CrustTilePlacement;
  readonly type: VolcanicNodeTypeConfig;
  readonly tileType: CrustTileTypeConfig;
  readonly targetKind: HarvestTargetKind;
  readonly partId = null;
  readonly basePosition: THREE.Vector3;
  readonly collider: RAPIER.Collider;
  /** 윗면 높이 (월드 y). */
  readonly topY: number;

  /** @internal 필드가 관리하는 화면 상태 */
  crackVis = 0;
  heatVis = 0;
  highlightVis = 0;
  squash = 1;
  squashVel = 0;
  animating = false;

  private readonly field: VolcanicCrustTileField;
  readonly chunkIndex: number;
  readonly instanceIndex: number;
  private durability: number;
  private stage = 0;
  private shattered = false;
  private targeted = false;

  constructor(field: VolcanicCrustTileField, placement: CrustTilePlacement, type: VolcanicNodeTypeConfig, tileType: CrustTileTypeConfig, collider: RAPIER.Collider, chunkIndex: number, instanceIndex: number) {
    this.field = field;
    this.placement = placement;
    this.nodeId = placement.tileId;
    this.type = { ...type, heightMeters: placement.heightMeters, radiusMeters: field.tileSize * 0.5 };
    this.tileType = tileType;
    this.targetKind = tileType.cue === 'none' || tileType.cue === 'scrap' ? 'tile' : 'special';
    this.basePosition = new THREE.Vector3(placement.x, placement.groundY, placement.z);
    this.topY = placement.groundY + placement.heightMeters;
    this.collider = collider;
    this.chunkIndex = chunkIndex;
    this.instanceIndex = instanceIndex;
    this.durability = type.maxDurability;
  }

  get shardMaterial(): THREE.Material {
    return this.field.shardMaterialFor(this.tileType);
  }

  get isShattered(): boolean {
    return this.shattered;
  }

  get isTargeted(): boolean {
    return this.targeted;
  }

  get crackStage(): number {
    return this.stage;
  }

  get requiredToolTier(): number {
    return this.type.requiredToolTier;
  }

  get maxDurability(): number {
    return this.type.maxDurability;
  }

  get currentDurability(): number {
    return this.durability;
  }

  centroid(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.placement.x, this.placement.groundY + this.placement.heightMeters * 0.5, this.placement.z);
  }

  setTargeted(targeted: boolean): void {
    const next = targeted && !this.shattered;
    if (next === this.targeted) return;
    this.targeted = next;
    this.field.wake(this);
  }

  applyStrike(payload: StrikePayload): HitResult {
    if (this.shattered) return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: 0, crackStage: this.field.crackStages, blockedByTier: false, shattered: false };
    if (payload.toolTier < this.type.requiredToolTier) {
      return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: this.durability, crackStage: this.stage, blockedByTier: true, shattered: false };
    }
    const before = this.durability;
    this.durability = Math.max(0, this.durability - Math.max(0, payload.damage));
    this.stage = evaluateCrackStage(this.durability / this.type.maxDurability, this.field.crackStages);
    const shatteredNow = this.durability <= 0;
    if (shatteredNow) {
      this.shattered = true;
      this.targeted = false;
      this.field.clear(this);
    } else {
      this.field.punch(this);
    }
    return { nodeId: this.nodeId, damageApplied: before - this.durability, remainingDurability: this.durability, crackStage: this.stage, blockedByTier: false, shattered: shatteredNow };
  }

  /** 균열 단계의 셰이더 목표 [균열, 열압]. */
  get stageTarget(): readonly [number, number] {
    return STAGE_VISUALS[Math.min(2, this.stage)] ?? STAGE_VISUALS[2];
  }
}

export interface CrustTileFieldOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly config: CrustTileConfig;
  readonly nodes: VolcanicNodesConfig;
  readonly placements: readonly CrustTilePlacement[];
  readonly registry: VolcanicTileGridRegistry;
  readonly crackStages: number;
  readonly squash: CrustTileSquashParams;
  /** 화면 없이 물리·데이터만 (자동 검증기). */
  readonly visuals?: boolean;
}

/**
 * 대규모 개편: 1단계 바닥 전면 화산 껍질 타일 필드.
 * - 화면: 16×16 칸 청크마다 InstancedMesh 하나 (약 7천 장을 수십 번 그리기로). 인스턴스 속성 aState/aInfo로 균열·하이라이트·광맥.
 * - 물리: 칸마다 고정 상자 콜라이더 (BreakableNode 그룹 → 드론 오토스텝 0.28m로 올라타고, 파편이 튕기고, 조준 레이에 걸린다).
 * - 데이터: 걷어내면 VolcanicTileGridRegistry.markCleared → TileCleared 발행. 흙(또는 옛 도로·문명 바닥)이 드러난다.
 * - 타격 스케일 펀치: scaleY 0.80까지 눌렸다가 스프링으로 되돌아온다.
 */
export class VolcanicCrustTileField implements HarvestTargetSource {
  readonly root = new THREE.Group();
  readonly tileSize: number;
  readonly crackStages: number;
  readonly registry: VolcanicTileGridRegistry;

  private readonly world: RAPIER.World;
  private readonly config: CrustTileConfig;
  private readonly tiles: CrustTile[] = [];
  private readonly byHandle = new Map<number, CrustTile>();
  private readonly byGrid = new Map<number, CrustTile>();
  private readonly chunks: Chunk[] = [];
  private readonly active = new Set<CrustTile>();
  private readonly squash: CrustTileSquashParams;
  private readonly uniforms: CrustTileUniforms | null = null;
  private readonly shardMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly ruinPlates: THREE.InstancedMesh | null = null;
  private readonly ruinIndex = new Map<CrustTile, number>();
  private readonly steam: { points: THREE.Points; alive: THREE.BufferAttribute; material: THREE.ShaderMaterial; index: Map<CrustTile, number> } | null = null;
  private readonly visuals: boolean;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly scratch = new THREE.Vector3();
  private clearedSinceFrame = 0;
  private readonly clusterCache = new Map<string, { cleared: number; heads: CrustTile[] }>();

  constructor(o: CrustTileFieldOptions) {
    this.world = o.world;
    this.config = o.config;
    this.registry = o.registry;
    this.crackStages = o.crackStages;
    this.squash = o.squash;
    this.visuals = o.visuals ?? true;
    const g = o.config.grid;
    this.tileSize = g.tileSizeMeters;
    this.root.name = 'VolcanicCrustTileField';
    const R = o.rapier;
    const half = g.tileSizeMeters * 0.5;

    // 청크 묶기
    const chunkSize = g.chunkSizeTiles;
    const chunkOf = new Map<string, CrustTilePlacement[]>();
    for (const p of o.placements) {
      const key = `${Math.floor(p.gridX / chunkSize)}_${Math.floor(p.gridZ / chunkSize)}`;
      let list = chunkOf.get(key);
      if (!list) chunkOf.set(key, (list = []));
      list.push(p);
    }

    let geometry: THREE.BufferGeometry | null = null;
    let material: THREE.MeshStandardMaterial | null = null;
    if (this.visuals) {
      const bevelUnits = g.bevelMeters / REFERENCE_UNIT_HEIGHT;
      geometry = buildCrustTileGeometry(g.tileSizeMeters - g.seamGapMeters, g.bevelMeters, bevelUnits);
      const made = createCrustTileMaterial((g.tileSizeMeters - g.seamGapMeters) * 0.5, g.surfaceUndulationMeters, bevelUnits);
      material = made.material;
      this.uniforms = made.uniforms;
    }

    const tint = new THREE.Color();
    let chunkIndex = 0;
    for (const [key, list] of chunkOf) {
      let mesh: THREE.InstancedMesh | null = null;
      let state: THREE.InstancedBufferAttribute | null = null;
      if (this.visuals && geometry && material) {
        const geo = geometry.clone();
        state = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
        state.setUsage(THREE.DynamicDrawUsage);
        const info = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
        geo.setAttribute('aState', state);
        geo.setAttribute('aInfo', info);
        mesh = new THREE.InstancedMesh(geo, material, list.length);
        mesh.name = `CrustTileChunk_${key}`;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        list.forEach((p, i) => {
          const tileType = findCrustTileType(o.config, p.nodeTypeId);
          info.setXYZW(i, TILE_CUE_CODE[tileType.cue], o.config.zoneSeamGlow[p.zoneId] ?? 0.5, o.config.zoneVeinGlow[p.zoneId] ?? 1.5, p.seed);
          // 칸마다 밝기를 조금씩 달리해 격자 반복감을 지운다
          const v = 0.86 + p.seed * 0.26;
          mesh!.setColorAt(i, tint.setRGB(v, v * (0.97 + p.seed * 0.05), v * 0.96));
        });
        this.root.add(mesh);
      }
      const chunk: Chunk = { mesh: mesh!, state: state!, dirtyState: false, dirtyMatrix: false };
      this.chunks.push(chunk);
      list.forEach((p, i) => {
        const nodeType = findNodeType(o.nodes, p.nodeTypeId);
        const tileType = findCrustTileType(o.config, p.nodeTypeId);
        const sink = g.sinkMeters;
        const desc = R.ColliderDesc.cuboid(half, (p.heightMeters + sink) * 0.5, half)
          .setTranslation(p.x, p.groundY - sink + (p.heightMeters + sink) * 0.5, p.z)
          .setCollisionGroups(GROUPS_BREAKABLE_NODE)
          .setSolverGroups(GROUPS_BREAKABLE_NODE);
        const collider = o.world.createCollider(desc);
        const tile = new CrustTile(this, p, nodeType, tileType, collider, chunkIndex, i);
        this.tiles.push(tile);
        this.byHandle.set(collider.handle, tile);
        this.byGrid.set(gridKey(p.gridX, p.gridZ), tile);
        if (mesh) this.writeMatrix(tile);
      });
      if (mesh) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.computeBoundingBox();
      }
      chunkIndex++;
    }

    if (this.visuals) {
      this.ruinPlates = this.buildRuinPlates();
      this.steam = this.buildSteam();
    }
  }

  // ───────────── 조회 ─────────────

  get all(): readonly CrustTile[] {
    return this.tiles;
  }

  get count(): number {
    return this.tiles.length;
  }

  get chunkCount(): number {
    return this.chunks.length;
  }

  get intactCount(): number {
    return this.tiles.length - this.registry.cleared;
  }

  get(tileId: string): CrustTile | undefined {
    const cell = this.registry.get(tileId);
    return cell ? this.byGrid.get(gridKey(cell.gridX, cell.gridZ)) : undefined;
  }

  /** 월드 (x, z)가 속한 칸의 타일 (비운 칸이면 undefined). */
  tileAt(x: number, z: number): CrustTile | undefined {
    return this.byGrid.get(gridKey(Math.floor(x / this.tileSize), Math.floor(-z / this.tileSize)));
  }

  targetForCollider(collider: RAPIER.Collider): CrustTile | undefined {
    return this.byHandle.get(collider.handle);
  }

  targetsWithin(point: Vec3Like, radius: number, exclude?: HarvestTarget): CrustTile[] {
    const out: Array<{ t: CrustTile; d: number }> = [];
    const reach = Math.ceil(radius / this.tileSize) + 1;
    const cx = Math.floor(point.x / this.tileSize);
    const cz = Math.floor(-point.z / this.tileSize);
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const t = this.byGrid.get(gridKey(cx + dx, cz + dz));
        if (!t || t === exclude || t.isShattered) continue;
        const d = t.centroid(this.scratch).distanceTo(point as THREE.Vector3Like);
        if (d <= radius) out.push({ t, d });
      }
    }
    return out.sort((a, b) => a.d - b.d).map((f) => f.t);
  }

  /** 반경 안 특수 타일 (월드 라벨용, 가까운 순). */
  specialTilesNear(point: Vec3Like, radius: number, limit: number): CrustTile[] {
    const out: Array<{ t: CrustTile; d: number }> = [];
    for (const t of this.tiles) {
      if (t.isShattered || t.targetKind !== 'special') continue;
      const d = Math.hypot(t.placement.x - point.x, t.placement.z - point.z);
      if (d <= radius) out.push({ t, d });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, limit).map((f) => f.t);
  }

  /**
   * 대규모 개편: 같은 특수 타일 종류가 상하좌우로 붙은 덩어리(광맥)마다 대표 타일 하나 (덩어리 중심에 가장 가까운 미파괴 타일).
   * 스캐너가 광맥 하나에 핑 하나만 띄우도록 쓴다. 걷힌 타일 수가 바뀔 때만 다시 계산한다.
   */
  clusterHeads(nodeTypeId: string): CrustTile[] {
    const cached = this.clusterCache.get(nodeTypeId);
    if (cached && cached.cleared === this.registry.cleared) return cached.heads;
    const seen = new Set<CrustTile>();
    const heads: CrustTile[] = [];
    for (const start of this.tiles) {
      if (seen.has(start) || start.isShattered || start.type.nodeTypeId !== nodeTypeId) continue;
      const group: CrustTile[] = [];
      const stack = [start];
      seen.add(start);
      while (stack.length > 0) {
        const t = stack.pop()!;
        group.push(t);
        for (const [dx, dz] of NEIGHBORS) {
          const n = this.byGrid.get(gridKey(t.placement.gridX + dx, t.placement.gridZ + dz));
          if (n && !seen.has(n) && !n.isShattered && n.type.nodeTypeId === nodeTypeId) {
            seen.add(n);
            stack.push(n);
          }
        }
      }
      const cx = group.reduce((s, t) => s + t.placement.x, 0) / group.length;
      const cz = group.reduce((s, t) => s + t.placement.z, 0) / group.length;
      heads.push(group.reduce((best, t) => (Math.hypot(t.placement.x - cx, t.placement.z - cz) < Math.hypot(best.placement.x - cx, best.placement.z - cz) ? t : best)));
    }
    this.clusterCache.set(nodeTypeId, { cleared: this.registry.cleared, heads });
    return heads;
  }

  /** 마지막 update 이후 걷힌 타일 수 (디버그). */
  get clearedThisFrame(): number {
    return this.clearedSinceFrame;
  }

  /** 검증·디버그: 인스턴스 화면 상태. */
  instanceState(tile: CrustTile): { visible: boolean; scaleY: number; crack: number; heat: number; highlight: number } {
    const chunk = this.chunks[tile.chunkIndex];
    if (!chunk.mesh) return { visible: !tile.isShattered, scaleY: tile.squash, crack: tile.crackVis, heat: tile.heatVis, highlight: tile.highlightVis };
    chunk.mesh.getMatrixAt(tile.instanceIndex, this.matrix);
    this.matrix.decompose(this.pos, this.quat, this.scl);
    return { visible: this.scl.x > 1e-4, scaleY: tile.squash, crack: tile.crackVis, heat: tile.heatVis, highlight: tile.highlightVis };
  }

  ruinPlateVisible(tile: CrustTile): boolean {
    const i = this.ruinIndex.get(tile);
    if (i === undefined || !this.ruinPlates) return false;
    this.ruinPlates.getMatrixAt(i, this.matrix);
    this.matrix.decompose(this.pos, this.quat, this.scl);
    return this.scl.x > 1e-4;
  }

  // ───────────── 타일 → 필드 (CrustTile이 부른다) ─────────────

  /** @internal 조준·하이라이트 변화 → 애니메이션 대상에 넣는다. */
  wake(tile: CrustTile): void {
    tile.animating = true;
    this.active.add(tile);
  }

  /** @internal 균열 타격: 스케일 펀치(눌림) 시작. */
  punch(tile: CrustTile): void {
    tile.squash = this.squash.scaleY;
    tile.squashVel = 0;
    this.wake(tile);
  }

  /** @internal 완전히 걷어냄: 인스턴스 숨김, 콜라이더 끔, 레지스트리 갱신(TileCleared 발행), 바닥 드러냄. */
  clear(tile: CrustTile): void {
    tile.collider.setEnabled(false);
    this.active.delete(tile);
    tile.animating = false;
    const chunk = this.chunks[tile.chunkIndex];
    if (chunk.mesh) {
      this.matrix.makeScale(0, 0, 0);
      chunk.mesh.setMatrixAt(tile.instanceIndex, this.matrix);
      chunk.dirtyMatrix = true;
    }
    if (this.ruinPlates) {
      const i = this.ruinIndex.get(tile);
      if (i !== undefined) {
        this.ruinPlateMatrix(tile, this.matrix);
        this.ruinPlates.setMatrixAt(i, this.matrix);
        this.ruinPlates.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.steam) {
      const i = this.steam.index.get(tile);
      if (i !== undefined) {
        for (let k = 0; k < STEAM_PUFFS; k++) this.steam.alive.setX(i * STEAM_PUFFS + k, 0);
        this.steam.alive.needsUpdate = true;
      }
    }
    this.clearedSinceFrame++;
    this.registry.markCleared(tile.nodeId, tile.tileType.surfaceAfter);
  }

  shardMaterialFor(tileType: CrustTileTypeConfig): THREE.MeshStandardMaterial {
    let m = this.shardMaterials.get(tileType.cue);
    if (!m) {
      const basalt = VolcanicPaletteTokens.VolcanicCrustBasalt.hex;
      const emissive = tileType.cue === 'magmaVein' ? VolcanicPaletteTokens.MoltenVeinGold.hex.max : VolcanicPaletteTokens.CrustSeamEmber.hex.min;
      m = new THREE.MeshStandardMaterial({
        color: tileType.cue === 'sulfurSteam' ? '#7A6A30' : tileType.cue === 'obsidianVein' ? '#1E1817' : basalt.max,
        roughness: tileType.cue === 'obsidianVein' ? 0.35 : 0.88,
        metalness: 0.02,
        flatShading: true,
        emissive,
        emissiveIntensity: tileType.cue === 'magmaVein' || tileType.cue === 'obsidianVein' ? 0.9 : 0.32,
      });
      this.shardMaterials.set(tileType.cue, m);
    }
    return m;
  }

  // ───────────── 갱신 ─────────────

  update(dt: number, timeSec: number): void {
    this.clearedSinceFrame = 0;
    if (this.uniforms) this.uniforms.uTime.value = timeSec;
    if (this.steam) this.steam.material.uniforms.uTime.value = timeSec;
    const k = 1 - Math.exp(-VISUAL_LAMBDA * dt);
    const omega = 2 * Math.PI * this.squash.springHz;
    const zeta = this.squash.dampingRatio;
    for (const tile of this.active) {
      const [crackT, heatT] = tile.stageTarget;
      tile.crackVis += (crackT - tile.crackVis) * k;
      tile.heatVis += (heatT - tile.heatVis) * k;
      tile.highlightVis += ((tile.isTargeted ? 1 : 0) - tile.highlightVis) * k;
      // 감쇠 스프링 (반-암시적 오일러): x'' = −ω²(x − 1) − 2ζω x'
      const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / sub;
      for (let s = 0; s < sub; s++) {
        tile.squashVel += (-omega * omega * (tile.squash - 1) - 2 * zeta * omega * tile.squashVel) * h;
        tile.squash += tile.squashVel * h;
      }
      const settled = Math.abs(tile.squash - 1) < 1e-3 && Math.abs(tile.squashVel) < 1e-2
        && Math.abs(crackT - tile.crackVis) < 1e-3 && Math.abs(heatT - tile.heatVis) < 1e-3
        && Math.abs((tile.isTargeted ? 1 : 0) - tile.highlightVis) < 1e-3;
      if (settled) {
        tile.squash = 1;
        tile.squashVel = 0;
        tile.crackVis = crackT;
        tile.heatVis = heatT;
        tile.highlightVis = tile.isTargeted ? 1 : 0;
        tile.animating = false;
      }
      const chunk = this.chunks[tile.chunkIndex];
      if (chunk.mesh) {
        chunk.state.setXYZW(tile.instanceIndex, tile.crackVis, tile.heatVis, tile.highlightVis, 0);
        chunk.dirtyState = true;
        this.writeMatrix(tile);
        chunk.dirtyMatrix = true;
      }
      if (!tile.animating) this.active.delete(tile);
    }
    for (const chunk of this.chunks) {
      if (!chunk.mesh) continue;
      if (chunk.dirtyState) {
        chunk.state.needsUpdate = true;
        chunk.dirtyState = false;
      }
      if (chunk.dirtyMatrix) {
        chunk.mesh.instanceMatrix.needsUpdate = true;
        chunk.dirtyMatrix = false;
      }
    }
  }

  dispose(): void {
    for (const t of this.tiles) this.world.removeCollider(t.collider, false);
    for (const c of this.chunks) c.mesh?.geometry.dispose();
    this.tiles.length = 0;
    this.byHandle.clear();
    this.byGrid.clear();
  }

  // ───────────── 내부 ─────────────

  private writeMatrix(tile: CrustTile): void {
    const chunk = this.chunks[tile.chunkIndex];
    if (!chunk.mesh || tile.isShattered) return;
    const p = tile.placement;
    const sink = this.config.grid.sinkMeters;
    const total = p.heightMeters + sink;
    // 눌림은 윗면이 내려가는 방향 (밑면 고정): 높이 = 매립 + 두께 × squash
    const scaleY = (sink + p.heightMeters * tile.squash) / total;
    this.quat.setFromAxisAngle(this.up, (p.rotationQuarter * Math.PI) / 2);
    this.pos.set(p.x, p.groundY - sink, p.z);
    this.scl.set(1, total * scaleY, 1);
    this.matrix.compose(this.pos, this.quat, this.scl);
    chunk.mesh.setMatrixAt(tile.instanceIndex, this.matrix);
  }

  private ruinPlateMatrix(tile: CrustTile, out: THREE.Matrix4): THREE.Matrix4 {
    const p = tile.placement;
    this.quat.setFromAxisAngle(this.up, (p.rotationQuarter * Math.PI) / 2);
    this.pos.set(p.x, p.groundY + 0.012, p.z);
    this.scl.set(1, 1, 1);
    return out.compose(this.pos, this.quat, this.scl);
  }

  /** 고철 타일을 걷으면 드러나는 옛 문명 바닥판 (슬레이트 + 노란 안전 줄무늬). 처음엔 모두 숨김. */
  private buildRuinPlates(): THREE.InstancedMesh | null {
    const list = this.tiles.filter((t) => t.tileType.surfaceAfter === 'EXPOSED_RUIN_FLOOR' && !t.placement.revealsExistingFloor);
    if (list.length === 0) return null;
    const w = this.tileSize - this.config.grid.seamGapMeters;
    const geometry = new THREE.PlaneGeometry(w, w).rotateX(-Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.78, metalness: 0.12 });
    const stripe = new THREE.Color(VolcanicPaletteTokens.IndustrialYellow.hex.min);
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uStripe = { value: stripe };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlateUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvPlateUv = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uStripe;\nvarying vec2 vPlateUv;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float band = step(vPlateUv.y, 0.16);
          float diag = step(0.5, fract((vPlateUv.x + vPlateUv.y) * 6.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, uStripe, band * diag * 0.85);
          float seam = step(0.97, max(fract(vPlateUv.x * 2.0), fract(vPlateUv.y * 2.0)));
          diffuseColor.rgb *= 1.0 - seam * 0.35;`,
        );
    };
    material.customProgramCacheKey = () => 'crust-ruin-plate-v1';
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name = 'CrustRuinPlates';
    mesh.receiveShadow = true;
    this.matrix.makeScale(0, 0, 0);
    list.forEach((t, i) => {
      this.ruinIndex.set(t, i);
      mesh.setMatrixAt(i, this.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    // 숨김 상태에서도 화면에 들어오면 그리도록 전체 범위를 경계로 둔다
    mesh.frustumCulled = false;
    this.root.add(mesh);
    return mesh;
  }

  /** 유황 분기 타일 위로 피어오르는 노란 김 (멀리서도 보이는 단서). */
  private buildSteam(): { points: THREE.Points; alive: THREE.BufferAttribute; material: THREE.ShaderMaterial; index: Map<CrustTile, number> } | null {
    const list = this.tiles.filter((t) => t.tileType.cue === 'sulfurSteam');
    if (list.length === 0) return null;
    const n = list.length * STEAM_PUFFS;
    const positions = new Float32Array(n * 3);
    const phases = new Float32Array(n);
    const alive = new Float32Array(n).fill(1);
    const index = new Map<CrustTile, number>();
    list.forEach((t, i) => {
      index.set(t, i);
      for (let k = 0; k < STEAM_PUFFS; k++) {
        const j = i * STEAM_PUFFS + k;
        const a = (k / STEAM_PUFFS) * Math.PI * 2 + t.placement.seed * 6;
        positions[j * 3] = t.placement.x + Math.cos(a) * 0.22;
        positions[j * 3 + 1] = t.topY;
        positions[j * 3 + 2] = t.placement.z + Math.sin(a) * 0.22;
        phases[j] = k / STEAM_PUFFS + t.placement.seed;
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    const aliveAttr = new THREE.BufferAttribute(alive, 1);
    geometry.setAttribute('aAlive', aliveAttr);
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color('#E8DDA0') } },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aAlive;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          float t = fract(uTime * 0.32 + aPhase);
          vec3 p = position + vec3(sin(t * 6.0 + aPhase * 9.0) * 0.12, t * 1.6, cos(t * 5.0 + aPhase * 7.0) * 0.12);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (90.0 + t * 160.0) / max(0.5, -mv.z);
          vAlpha = aAlive * smoothstep(0.0, 0.15, t) * (1.0 - t) * 0.42;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.1, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
    });
    const points = new THREE.Points(geometry, material);
    points.name = 'SulfurTileSteam';
    points.frustumCulled = false;
    this.root.add(points);
    return { points, alive: aliveAttr, material, index };
  }
}

const STEAM_PUFFS = 5;

const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function gridKey(x: number, z: number): number {
  return (x + 4096) * 8192 + (z + 4096);
}
```

### `src/World/Terrain/CrustTileLayout.ts`
```ts
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { CrustTileConfig } from '../../Data/Configs/CrustTileConfig.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { evaluateGroundHeight, PYLON_OFFSET_X } from './ExteriorLayout.ts';
import type { ExteriorLayout } from './ExteriorLayout.ts';

/** 화산 껍질 타일 한 칸의 배치 (물리·화면·레지스트리가 함께 쓴다). */
export interface CrustTilePlacement {
  readonly tileId: string;
  readonly gridX: number;
  readonly gridZ: number;
  /** 타일 중심 (x, z) + 그 자리 흙 바닥 높이 groundY. */
  readonly x: number;
  readonly z: number;
  readonly groundY: number;
  /** 흙 바닥에서 타일 윗면까지 높이 (두께 + 지터, 0.20~0.26m). */
  readonly heightMeters: number;
  readonly zoneId: string;
  readonly nodeTypeId: string;
  /** 0~3 (90° 단위 회전: 같은 지오메트리라도 매번 다른 모양으로 보이게). */
  readonly rotationQuarter: number;
  /** 셰이더 무늬 시드 0~1. */
  readonly seed: number;
  /** 이 칸을 걷어내면 기존 도로·문명 바닥 조각이 드러난다 (별도 잔해 판을 깔지 않음). */
  readonly revealsExistingFloor: boolean;
}

/**
 * 해치 안전 패드 바로 뒤부터 Zone 1-A/B/C 전 구역을 빈틈없이 덮는 1.1m 격자.
 * 비우는 곳: 해치 패드 원, 경계 능선 안쪽 여유, 매몰 파츠 둔덕, 용암 줄기, 단단한 소품(울타리·가로등), 송전탑 발치.
 * 도로·문명 바닥 조각 위 칸은 고철 타일로 바꿔, 걷어내면 그 아래 옛 문명 바닥이 드러난다.
 * 같은 설정이면 언제나 같은 결과 (시드 고정).
 */
export function buildCrustTilePlacements(
  zones: ExteriorZonesConfig,
  parts: ExosuitPartsConfig,
  tiles: CrustTileConfig,
  layout: Pick<ExteriorLayout, 'walls' | 'roads' | 'props' | 'lavaStrips' | 'floorReveals'>,
): CrustTilePlacement[] {
  const g = tiles.grid;
  const size = g.tileSizeMeters;
  const rng = createSeededRandom(tiles.seed);
  const out: CrustTilePlacement[] = [];
  const widest = Math.max(...zones.zones.map((z) => z.halfWidthMeters));
  const far = Math.max(...zones.zones.map((z) => z.zRangeMeters[1]));
  const cols = Math.ceil(widest / size);
  const rows = Math.ceil(far / size);
  const special = new Map<number, string>();
  const key = (gx: number, gz: number) => (gx + 4096) * 8192 + gz;

  const zoneAt = (z: number) => zones.zones.find((zone) => -z >= zone.zRangeMeters[0] && -z < zone.zRangeMeters[1]);
  const half = size * 0.5;

  const blocked = (x: number, z: number): boolean => {
    if (Math.hypot(x, z) < g.hatchPadClearRadiusMeters) return true;
    for (const w of layout.walls) {
      if (Math.abs(x - w.centerX) < w.halfX + half + g.wallClearMarginMeters && Math.abs(z - w.centerZ) < w.halfZ + half + g.wallClearMarginMeters) return true;
    }
    for (const p of parts.parts) {
      if (Math.hypot(x - p.spawnPosition[0], z - p.spawnPosition[2]) < g.partClearRadiusMeters + half * 0.5) return true;
    }
    if (Math.hypot(x - PYLON_OFFSET_X, z - zones.landmarks.pylonZ) < g.pylonClearRadiusMeters) return true;
    for (const s of layout.lavaStrips) {
      // 띠의 긴 축은 yaw 방향 (sin, cos)
      const dx = x - s.x;
      const dz = z - s.z;
      const along = dx * Math.sin(s.yawRad) + dz * Math.cos(s.yawRad);
      const across = dx * Math.cos(s.yawRad) - dz * Math.sin(s.yawRad);
      if (Math.abs(along) < s.length * 0.5 + g.lavaClearMarginMeters && Math.abs(across) < s.width * 0.5 + g.lavaClearMarginMeters + half * 0.6) return true;
    }
    for (const p of layout.props) {
      if (!p.solid) continue;
      const dx = x - p.x;
      const dz = z - p.z;
      const lx = dx * Math.cos(p.yawRad) - dz * Math.sin(p.yawRad);
      const lz = dx * Math.sin(p.yawRad) + dz * Math.cos(p.yawRad);
      // 기울어진 울타리는 기운 만큼 옆으로 더 넓게 비운다
      const lean = Math.sin(p.tiltRad) * p.halfY * 2;
      if (Math.abs(lx) < p.halfX + lean + half + g.propClearMarginMeters && Math.abs(lz) < p.halfZ + half + g.propClearMarginMeters) return true;
    }
    return false;
  };

  const onExistingFloor = (x: number, z: number): boolean => {
    for (const r of layout.roads) {
      const dx = x - r.x;
      const dz = z - r.z;
      const along = dx * Math.cos(r.yawRad) - dz * Math.sin(r.yawRad);
      const across = dx * Math.sin(r.yawRad) + dz * Math.cos(r.yawRad);
      if (Math.abs(along) < r.length * 0.5 && Math.abs(across) < r.width * 0.5) return true;
    }
    return layout.floorReveals.some((f) => Math.hypot(x - f.x, z - f.z) < f.radius + half * 0.4);
  };

  // 1) 특수 타일 선정 (구역 비율대로, 일부는 이웃 칸으로 번져 작은 광맥 군집을 만든다)
  for (let gz = 0; gz < rows; gz++) {
    for (let gx = -cols; gx < cols; gx++) {
      const z = -(gz + 0.5) * size;
      const zone = zoneAt(z);
      const r = rng();
      if (!zone) continue;
      const dist = tiles.zoneDistribution[zone.zoneId] ?? {};
      let acc = 0;
      for (const [typeId, p] of Object.entries(dist)) {
        if (typeId === tiles.roadTileTypeId) continue;
        acc += p * (typeId === tiles.roadTileTypeId ? 1 : 1 / (1 + tiles.specialClusterChance));
        if (r < acc) {
          special.set(key(gx, gz), typeId);
          if (rng() < tiles.specialClusterChance) {
            const dir = Math.floor(rng() * 4);
            const nx = gx + [1, -1, 0, 0][dir];
            const nz = gz + [0, 0, 1, -1][dir];
            if (!special.has(key(nx, nz))) special.set(key(nx, nz), typeId);
          }
          break;
        }
      }
    }
  }
  // 고철 타일은 군집 없이 따로 비율대로
  const scrapRng = createSeededRandom(tiles.seed + 17);

  // 2) 배치
  for (let gz = 0; gz < rows; gz++) {
    for (let gx = -cols; gx < cols; gx++) {
      const x = (gx + 0.5) * size;
      const z = -(gz + 0.5) * size;
      const sr = scrapRng();
      const jr = rng();
      const tr = rng();
      const rot = rng();
      const seed = rng();
      const zone = zoneAt(z);
      if (!zone) continue;
      if (Math.abs(x) + half > zone.halfWidthMeters - g.wallClearMarginMeters) continue;
      if (blocked(x, z)) continue;
      const existingFloor = onExistingFloor(x, z);
      let nodeTypeId = special.get(key(gx, gz)) ?? tiles.basicTileTypeId;
      if (existingFloor) nodeTypeId = tiles.roadTileTypeId;
      else if (nodeTypeId === tiles.basicTileTypeId && sr < (tiles.zoneDistribution[zone.zoneId]?.[tiles.roadTileTypeId] ?? 0)) nodeTypeId = tiles.roadTileTypeId;
      // 두께: 평균 근처로 모이는 삼각 분포 → 지터 → 상하한으로 자른다
      const tri = (tr + rng()) * 0.5;
      const thickness = tri < 0.5
        ? g.thicknessMinMeters + (g.thicknessMeanMeters - g.thicknessMinMeters) * (tri * 2)
        : g.thicknessMeanMeters + (g.thicknessMaxMeters - g.thicknessMeanMeters) * ((tri - 0.5) * 2);
      const heightMeters = Math.min(g.thicknessMaxMeters, Math.max(g.thicknessMinMeters, thickness + (jr * 2 - 1) * g.heightJitterMeters));
      out.push({
        tileId: `TILE_${gx}_${gz}`,
        gridX: gx,
        gridZ: gz,
        x,
        z,
        groundY: evaluateGroundHeight(zones, x, z),
        heightMeters,
        zoneId: zone.zoneId,
        nodeTypeId,
        rotationQuarter: Math.floor(rot * 4) % 4,
        seed,
        revealsExistingFloor: existingFloor,
      });
    }
  }
  return out;
}

/** 월드 (x, z) → 격자 칸 (gridX, gridZ). 칸이 없을 수도 있다 (비운 곳·구역 밖). */
export function worldToTileGrid(tileSizeMeters: number, x: number, z: number): { gridX: number; gridZ: number } {
  return { gridX: Math.floor(x / tileSizeMeters), gridZ: Math.floor(-z / tileSizeMeters) };
}
```

### `src/Data/Models/VolcanicTileGridRegistry.ts`
```ts
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { TileSurfaceState } from '../Configs/CrustTileConfig.ts';

/**
 * 타일 한 칸의 상태 (명세 TileCellState).
 * vegetationStage는 추후 잔디 성장 시스템이 올린다 (지금은 항상 0).
 */
export interface TileCellState {
  readonly tileId: string;
  readonly gridX: number;
  readonly gridZ: number;
  readonly worldCenter: { readonly x: number; readonly y: number; readonly z: number };
  readonly zoneId: string;
  surfaceState: TileSurfaceState;
  readonly canGrowGrass: boolean;
  vegetationStage: number;
}

export interface TileCellSeed {
  readonly tileId: string;
  readonly gridX: number;
  readonly gridZ: number;
  readonly worldCenter: { readonly x: number; readonly y: number; readonly z: number };
  readonly zoneId: string;
  /** 이 타일을 걷어냈을 때 잔디가 자랄 수 있는가 (타일 종류 설정값). */
  readonly canGrowGrass: boolean;
}

/**
 * 대규모 개편: 1단계 바닥 타일 그리드 데이터 레지스트리.
 * 모든 타일의 TileCellState를 보관하고, 타일을 걷어낸 순간 상태를 바꾼 뒤 EventBus에 TileCleared를 발행한다.
 * 화면·물리(VolcanicCrustTileField)와 분리된 순수 데이터라 저장·잔디 성장·통계가 이것만 보면 된다.
 */
export class VolcanicTileGridRegistry {
  private readonly bus: GameEventBus | null;
  private readonly cells = new Map<string, TileCellState>();
  private readonly byGrid = new Map<number, TileCellState>();
  private clearedCount = 0;

  constructor(bus: GameEventBus | null, seeds: readonly TileCellSeed[]) {
    this.bus = bus;
    for (const s of seeds) {
      if (this.cells.has(s.tileId)) throw new Error(`타일 ID 중복: ${s.tileId}`);
      const cell: TileCellState = {
        tileId: s.tileId,
        gridX: s.gridX,
        gridZ: s.gridZ,
        worldCenter: { ...s.worldCenter },
        zoneId: s.zoneId,
        surfaceState: 'COVERED_CRUST',
        canGrowGrass: s.canGrowGrass,
        vegetationStage: 0,
      };
      this.cells.set(cell.tileId, cell);
      this.byGrid.set(gridKey(cell.gridX, cell.gridZ), cell);
    }
  }

  get size(): number {
    return this.cells.size;
  }

  get cleared(): number {
    return this.clearedCount;
  }

  get(tileId: string): TileCellState | undefined {
    return this.cells.get(tileId);
  }

  at(gridX: number, gridZ: number): TileCellState | undefined {
    return this.byGrid.get(gridKey(gridX, gridZ));
  }

  all(): IterableIterator<TileCellState> {
    return this.cells.values();
  }

  /**
   * 타일을 걷어냈다: COVERED_CRUST → CLEARED_SOIL 또는 EXPOSED_RUIN_FLOOR, TileCleared 발행.
   * 이미 걷어낸 타일이면 아무것도 하지 않고 false.
   */
  markCleared(tileId: string, surfaceAfter: Exclude<TileSurfaceState, 'COVERED_CRUST'>): boolean {
    const cell = this.cells.get(tileId);
    if (!cell) throw new Error(`없는 타일: ${tileId}`);
    if (cell.surfaceState !== 'COVERED_CRUST') return false;
    cell.surfaceState = surfaceAfter;
    this.clearedCount++;
    this.bus?.publish('TileCleared', { tileId, worldCenter: { ...cell.worldCenter }, canGrowGrass: cell.canGrowGrass && surfaceAfter === 'CLEARED_SOIL' });
    return true;
  }

  /** 걷어내 흙이 드러났고 잔디가 자랄 수 있는 타일 목록 (추후 잔디 성장 시스템 입력). */
  getClearedGrowableTiles(): TileCellState[] {
    const out: TileCellState[] = [];
    for (const cell of this.cells.values()) if (cell.surfaceState === 'CLEARED_SOIL' && cell.canGrowGrass) out.push(cell);
    return out;
  }

  countByZone(zoneId: string): { total: number; cleared: number } {
    let total = 0;
    let cleared = 0;
    for (const cell of this.cells.values()) {
      if (cell.zoneId !== zoneId) continue;
      total++;
      if (cell.surfaceState !== 'COVERED_CRUST') cleared++;
    }
    return { total, cleared };
  }
}

function gridKey(x: number, z: number): number {
  return (x + 4096) * 8192 + (z + 4096);
}
```

### `src/Data/Configs/volcanic_crust_tiles.config.json`
```json
{
  "grid": {
    "tileSizeMeters": 1.1,
    "seamGapMeters": 0.045,
    "thicknessMinMeters": 0.2,
    "thicknessMaxMeters": 0.26,
    "thicknessMeanMeters": 0.22,
    "heightJitterMeters": 0.03,
    "sinkMeters": 0.06,
    "bevelMeters": 0.035,
    "surfaceUndulationMeters": 0.016,
    "hatchPadClearRadiusMeters": 4.3,
    "partClearRadiusMeters": 1.25,
    "propClearMarginMeters": 0.3,
    "lavaClearMarginMeters": 0.45,
    "pylonClearRadiusMeters": 3.2,
    "wallClearMarginMeters": 0.25,
    "chunkSizeTiles": 16
  },
  "zoneSeamGlow": {
    "ZONE_1A": 0.45,
    "ZONE_1B": 0.85,
    "ZONE_1C": 1.5
  },
  "zoneVeinGlow": {
    "ZONE_1A": 1.6,
    "ZONE_1B": 2.3,
    "ZONE_1C": 3.4
  },
  "tileTypes": [
    {
      "nodeTypeId": "crust_tile_basic",
      "surfaceAfter": "CLEARED_SOIL",
      "canGrowGrass": true,
      "cue": "none",
      "label": null
    },
    {
      "nodeTypeId": "crust_tile_scrap",
      "surfaceAfter": "EXPOSED_RUIN_FLOOR",
      "canGrowGrass": false,
      "cue": "scrap",
      "label": null
    },
    {
      "nodeTypeId": "crust_tile_obsidian_vein",
      "surfaceAfter": "CLEARED_SOIL",
      "canGrowGrass": true,
      "cue": "obsidianVein",
      "label": "흑요석 광맥"
    },
    {
      "nodeTypeId": "crust_tile_magma_vein",
      "surfaceAfter": "CLEARED_SOIL",
      "canGrowGrass": true,
      "cue": "magmaVein",
      "label": "마그마 결정"
    },
    {
      "nodeTypeId": "crust_tile_sulfur_vent",
      "surfaceAfter": "CLEARED_SOIL",
      "canGrowGrass": true,
      "cue": "sulfurSteam",
      "label": "유황 분기공"
    }
  ],
  "basicTileTypeId": "crust_tile_basic",
  "roadTileTypeId": "crust_tile_scrap",
  "zoneDistribution": {
    "ZONE_1A": {
      "crust_tile_scrap": 0.015,
      "crust_tile_obsidian_vein": 0.012,
      "crust_tile_magma_vein": 0.0,
      "crust_tile_sulfur_vent": 0.0
    },
    "ZONE_1B": {
      "crust_tile_scrap": 0.06,
      "crust_tile_obsidian_vein": 0.02,
      "crust_tile_magma_vein": 0.006,
      "crust_tile_sulfur_vent": 0.006
    },
    "ZONE_1C": {
      "crust_tile_scrap": 0.015,
      "crust_tile_obsidian_vein": 0.028,
      "crust_tile_magma_vein": 0.016,
      "crust_tile_sulfur_vent": 0.012
    }
  },
  "specialClusterChance": 0.45,
  "seed": 7331
}
```

### `src/Data/Configs/CrustTileConfig.ts`
```ts
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadVolcanicNodesConfig } from './VolcanicNodeConfig.ts';
import rawTiles from './volcanic_crust_tiles.config.json' with { type: 'json' };

/** 타일을 걷어낸 뒤 드러나는 바닥 상태. */
export type TileSurfaceState = 'COVERED_CRUST' | 'CLEARED_SOIL' | 'EXPOSED_RUIN_FLOOR';

/** 특수 타일 시각 단서 (먼 거리에서도 일반 타일과 구분되는 표식). */
export type CrustTileCue = 'none' | 'scrap' | 'obsidianVein' | 'magmaVein' | 'sulfurSteam';

export interface CrustTileTypeConfig {
  /** volcanic_nodes.config.json의 노드 종류 (내구도·드롭·두께는 거기서 읽는다). */
  readonly nodeTypeId: string;
  readonly surfaceAfter: Exclude<TileSurfaceState, 'COVERED_CRUST'>;
  readonly canGrowGrass: boolean;
  readonly cue: CrustTileCue;
  /** 월드 라벨 문구 (조준·근접 시). null이면 라벨 없음 (일반 타일은 반응형 크로스헤어만). */
  readonly label: string | null;
}

/**
 * 대규모 개편: 1단계 바닥 전면을 덮는 1.1 × 1.1m 화산 껍질 타일 그리드 (volcanic_crust_tiles.config.json).
 * 명세 외 추가 키: 이음새 틈 폭·바닥 매립 깊이·베벨·표면 굴곡, 각종 비움 반경, 청크 크기, 구역별 이음새·광맥 발광 세기,
 * 특수 타일 군집 확률, 배치 시드.
 */
export interface CrustTileConfig {
  readonly grid: {
    readonly tileSizeMeters: number;
    readonly seamGapMeters: number;
    readonly thicknessMinMeters: number;
    readonly thicknessMaxMeters: number;
    readonly thicknessMeanMeters: number;
    readonly heightJitterMeters: number;
    readonly sinkMeters: number;
    readonly bevelMeters: number;
    readonly surfaceUndulationMeters: number;
    readonly hatchPadClearRadiusMeters: number;
    readonly partClearRadiusMeters: number;
    readonly propClearMarginMeters: number;
    readonly lavaClearMarginMeters: number;
    readonly pylonClearRadiusMeters: number;
    readonly wallClearMarginMeters: number;
    readonly chunkSizeTiles: number;
  };
  readonly zoneSeamGlow: Readonly<Record<string, number>>;
  readonly zoneVeinGlow: Readonly<Record<string, number>>;
  readonly tileTypes: readonly CrustTileTypeConfig[];
  readonly basicTileTypeId: string;
  readonly roadTileTypeId: string;
  /** 구역별 특수 타일 비율 (나머지는 일반 타일). */
  readonly zoneDistribution: Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly specialClusterChance: number;
  readonly seed: number;
}

const SURFACES = ['CLEARED_SOIL', 'EXPOSED_RUIN_FLOOR'] as const;
const CUES: readonly CrustTileCue[] = ['none', 'scrap', 'obsidianVein', 'magmaVein', 'sulfurSteam'];

/** 드론 KCC 오토스텝 높이와 맞물리는 상한: 타일 최대 높이(두께 + 지터)는 이 값 이하여야 한다. */
export const MAX_TILE_TOP_METERS = 0.26;

export function parseCrustTileConfig(raw: unknown): CrustTileConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const g = v.section(r.grid, 'grid');
  const pos = (key: string) => v.positive(g[key], `grid.${key}`);
  const nodeIds = new Set(loadVolcanicNodesConfig().nodes.map((n) => n.nodeTypeId));

  const tileTypes = v.array(r.tileTypes, 'tileTypes').map((item, i): CrustTileTypeConfig => {
    const path = `tileTypes[${i}]`;
    const t = v.section(item, path);
    const nodeTypeId = v.string(t.nodeTypeId, `${path}.nodeTypeId`);
    if (!nodeIds.has(nodeTypeId)) v.issues.push(`${path}.nodeTypeId: volcanic_nodes.config.json에 없는 종류 ${nodeTypeId}`);
    const surfaceAfter = v.string(t.surfaceAfter, `${path}.surfaceAfter`);
    if (!(SURFACES as readonly string[]).includes(surfaceAfter)) v.issues.push(`${path}.surfaceAfter: ${SURFACES.join('/')} 중 하나여야 합니다`);
    const cue = v.string(t.cue, `${path}.cue`);
    if (!(CUES as readonly string[]).includes(cue)) v.issues.push(`${path}.cue: ${CUES.join('/')} 중 하나여야 합니다`);
    const label = t.label === null ? null : v.string(t.label, `${path}.label`);
    return { nodeTypeId, surfaceAfter: surfaceAfter as CrustTileTypeConfig['surfaceAfter'], canGrowGrass: v.boolean(t.canGrowGrass, `${path}.canGrowGrass`), cue: cue as CrustTileCue, label };
  });
  const typeIds = new Set(tileTypes.map((t) => t.nodeTypeId));

  const numberMap = (value: unknown, path: string, max: number): Record<string, number> => {
    const section = v.section(value as never, path);
    const out: Record<string, number> = {};
    for (const [key, n] of Object.entries(section)) out[key] = v.number(n, `${path}.${key}`, 0, max);
    return out;
  };
  const zoneDistribution: Record<string, Record<string, number>> = {};
  for (const [zoneId, dist] of Object.entries(v.section(r.zoneDistribution, 'zoneDistribution'))) {
    const parsed = numberMap(dist, `zoneDistribution.${zoneId}`, 1);
    for (const typeId of Object.keys(parsed)) if (!typeIds.has(typeId)) v.issues.push(`zoneDistribution.${zoneId}: tileTypes에 없는 종류 ${typeId}`);
    const sum = Object.values(parsed).reduce((s, x) => s + x, 0);
    if (sum >= 1) v.issues.push(`zoneDistribution.${zoneId}: 특수 타일 비율 합(${sum})은 1보다 작아야 합니다 (나머지가 일반 타일)`);
    zoneDistribution[zoneId] = parsed;
  }

  const config: CrustTileConfig = {
    grid: {
      tileSizeMeters: pos('tileSizeMeters'),
      seamGapMeters: v.number(g.seamGapMeters, 'grid.seamGapMeters', 0, 0.2),
      thicknessMinMeters: pos('thicknessMinMeters'),
      thicknessMaxMeters: pos('thicknessMaxMeters'),
      thicknessMeanMeters: pos('thicknessMeanMeters'),
      heightJitterMeters: v.number(g.heightJitterMeters, 'grid.heightJitterMeters', 0, 0.1),
      sinkMeters: v.number(g.sinkMeters, 'grid.sinkMeters', 0, 0.3),
      bevelMeters: v.number(g.bevelMeters, 'grid.bevelMeters', 0, 0.2),
      surfaceUndulationMeters: v.number(g.surfaceUndulationMeters, 'grid.surfaceUndulationMeters', 0, 0.05),
      hatchPadClearRadiusMeters: pos('hatchPadClearRadiusMeters'),
      partClearRadiusMeters: pos('partClearRadiusMeters'),
      propClearMarginMeters: v.number(g.propClearMarginMeters, 'grid.propClearMarginMeters', 0, 3),
      lavaClearMarginMeters: v.number(g.lavaClearMarginMeters, 'grid.lavaClearMarginMeters', 0, 3),
      pylonClearRadiusMeters: pos('pylonClearRadiusMeters'),
      wallClearMarginMeters: v.number(g.wallClearMarginMeters, 'grid.wallClearMarginMeters', 0, 3),
      chunkSizeTiles: v.number(g.chunkSizeTiles, 'grid.chunkSizeTiles', 4, 64),
    },
    zoneSeamGlow: numberMap(r.zoneSeamGlow, 'zoneSeamGlow', 10),
    zoneVeinGlow: numberMap(r.zoneVeinGlow, 'zoneVeinGlow', 20),
    tileTypes,
    basicTileTypeId: v.string(r.basicTileTypeId, 'basicTileTypeId'),
    roadTileTypeId: v.string(r.roadTileTypeId, 'roadTileTypeId'),
    zoneDistribution,
    specialClusterChance: v.number(r.specialClusterChance, 'specialClusterChance', 0, 1),
    seed: v.number(r.seed, 'seed', 0, 2 ** 31),
  };

  const gr = config.grid;
  if (gr.thicknessMinMeters > gr.thicknessMeanMeters || gr.thicknessMeanMeters > gr.thicknessMaxMeters) v.issues.push('grid: 두께 최소 ≤ 평균 ≤ 최대여야 합니다');
  if (gr.thicknessMaxMeters > MAX_TILE_TOP_METERS) v.issues.push(`grid.thicknessMaxMeters: 드론 오토스텝 상한 ${MAX_TILE_TOP_METERS}m를 넘습니다`);
  if (gr.seamGapMeters >= gr.tileSizeMeters * 0.2) v.issues.push('grid.seamGapMeters: 타일 크기의 20%보다 작아야 합니다');
  if (!typeIds.has(config.basicTileTypeId)) v.issues.push(`basicTileTypeId: tileTypes에 없는 종류 ${config.basicTileTypeId}`);
  if (!typeIds.has(config.roadTileTypeId)) v.issues.push(`roadTileTypeId: tileTypes에 없는 종류 ${config.roadTileTypeId}`);
  if (!Number.isInteger(gr.chunkSizeTiles)) v.issues.push('grid.chunkSizeTiles: 정수여야 합니다');

  v.finish('volcanic_crust_tiles.config.json');
  return deepFreeze(config);
}

let cached: CrustTileConfig | null = null;

export function loadCrustTileConfig(): CrustTileConfig {
  cached ??= parseCrustTileConfig(rawTiles);
  return cached;
}

export function findCrustTileType(config: CrustTileConfig, nodeTypeId: string): CrustTileTypeConfig {
  const found = config.tileTypes.find((t) => t.nodeTypeId === nodeTypeId);
  if (!found) throw new Error(`타일 종류 없음: ${nodeTypeId}`);
  return found;
}
```

### `src/Harvest/Nodes/HarvestTarget.ts`
```ts
import type * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import type { VolcanicNodeTypeConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';

/** 조준 대상 종류: 반응형 크로스헤어 색·라벨을 고르는 기준. */
export type HarvestTargetKind = 'tile' | 'special' | 'node' | 'part';

/**
 * 해머가 칠 수 있는 대상의 공통 계약 (대규모 개편).
 * 개별 노드(BreakableVolcanicNode·석화 파츠)와 바닥 전면 껍질 타일(CrustTile)이 모두 이 모양을 따른다.
 * 도구는 이 계약만 보고 피해·파편·원석·신호를 처리한다.
 */
export interface HarvestTarget {
  readonly nodeId: string;
  readonly targetKind: HarvestTargetKind;
  /** 내구도·드롭·크기 (타일은 반지름 = 반 칸, 높이 = 두께). */
  readonly type: VolcanicNodeTypeConfig;
  readonly partId: ExosuitPartId | null;
  /** 바닥 중심 (월드). */
  readonly basePosition: THREE.Vector3;
  readonly shardMaterial: THREE.Material;
  readonly isShattered: boolean;
  readonly isTargeted: boolean;
  readonly crackStage: number;
  readonly requiredToolTier: number;
  readonly maxDurability: number;
  readonly currentDurability: number;
  applyStrike(payload: StrikePayload): HitResult;
  setTargeted(targeted: boolean): void;
  centroid(out?: THREE.Vector3): THREE.Vector3;
}

/** 노드 필드 바깥의 대상 묶음 (껍질 타일 필드). 같은 조준·전이 조회에 끼워 넣는다. */
export interface HarvestTargetSource {
  targetForCollider(collider: RAPIER.Collider): HarvestTarget | undefined;
  targetsWithin(point: Vec3Like, radius: number, exclude?: HarvestTarget): HarvestTarget[];
}
```

### `src/World/Atmosphere/VolcanicAtmosphere.ts`
```ts
import * as THREE from 'three';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

/**
 * 대규모 개편 3: 화산 대기 (하늘 돔 + 원거리 안개 + 기울어진 석양빛 주광 그림자).
 * - 하늘·원거리 안개: 호박색~적갈색 #3D241C ~ #6E3B26 (차가운 회색 안개 금지), 천정 쪽은 어두운 화산재 구름 그라데이션.
 * - 주 조명 #FF9B54: 낮은 각도로 기울여 타일 단차·베벨에 긴 그림자를 만든다. 그림자 카메라는 관찰 지점을 따라간다.
 * - 앰비언트(반구광) #4A2C24 바닥색 + 대기색 하늘.
 * 색은 모두 VolcanicPaletteTokens에서 읽는다.
 */
export interface VolcanicAtmosphereOptions {
  readonly fogNearMeters: number;
  readonly fogFarMeters: number;
  /** 태양 방향 (지표→태양, 정규화 전). */
  readonly sunDirection: readonly [number, number, number];
  readonly shadowExtentMeters: number;
  readonly shadowMapSize: number;
  readonly skyRadiusMeters: number;
}

export const DEFAULT_ATMOSPHERE: VolcanicAtmosphereOptions = {
  fogNearMeters: 40,
  fogFarMeters: 320,
  // 남서쪽 낮은 고도(약 28°)에서 비스듬히: 해치(+Z)에서 −Z로 나아갈 때 그림자가 화면 오른쪽 앞으로 길게 눕는다
  sunDirection: [-0.62, 0.52, 0.58],
  shadowExtentMeters: 26,
  shadowMapSize: 2048,
  skyRadiusMeters: 820,
};

export class VolcanicAtmosphere {
  readonly sky: THREE.Mesh;
  readonly fog: THREE.Fog;
  readonly sunColor: THREE.Color;
  readonly hemisphereSky: THREE.Color;
  readonly hemisphereGround: THREE.Color;
  readonly horizonColor: THREE.Color;

  private readonly opts: VolcanicAtmosphereOptions;
  private readonly sunDir = new THREE.Vector3();
  private readonly snap = new THREE.Vector3();
  private sun: THREE.DirectionalLight | null = null;

  constructor(opts: VolcanicAtmosphereOptions = DEFAULT_ATMOSPHERE) {
    this.opts = opts;
    const amber = VolcanicPaletteTokens.AtmosphereAmber.hex;
    this.horizonColor = new THREE.Color(amber.max).lerp(new THREE.Color(amber.min), 0.35);
    this.fog = new THREE.Fog(this.horizonColor.clone(), opts.fogNearMeters, opts.fogFarMeters);
    this.sunColor = new THREE.Color(VolcanicPaletteTokens.LavaRimLight.hex.min);
    this.hemisphereSky = new THREE.Color(amber.max);
    this.hemisphereGround = new THREE.Color(VolcanicPaletteTokens.EmberAmbient.hex.min);
    this.sunDir.set(...opts.sunDirection).normalize();

    const geometry = new THREE.SphereGeometry(opts.skyRadiusMeters, 48, 24);
    const material = new THREE.ShaderMaterial({
      name: 'VolcanicSkyDome',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uHorizon: { value: this.horizonColor.clone() },
        uHigh: { value: new THREE.Color(amber.max) },
        uAsh: { value: new THREE.Color(amber.min).multiplyScalar(0.55) },
        uGlow: { value: new THREE.Color(VolcanicPaletteTokens.LavaRimLight.hex.min) },
        uSunDir: { value: this.sunDir.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww; // 항상 가장 먼 깊이
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uHorizon; uniform vec3 uHigh; uniform vec3 uAsh; uniform vec3 uGlow; uniform vec3 uSunDir;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.2, 1.0);
          // 지평선 호박색 → 중천 적갈색 → 천정 어두운 화산재
          vec3 col = mix(uHorizon, uHigh, smoothstep(0.0, 0.22, h));
          col = mix(col, uAsh, smoothstep(0.18, 0.75, h));
          // 화산재 구름 띠: 위로 갈수록 짙고 어둡게
          vec2 uv = d.xz / max(0.12, d.y + 0.25) * 1.6;
          float clouds = fbm(uv + vec2(3.1, 7.7));
          col = mix(col, uAsh * 0.7, smoothstep(0.45, 0.8, clouds) * smoothstep(0.05, 0.5, h) * 0.75);
          // 태양 쪽 지평선 산란광 + 구름 아랫면 붉은 반사
          float sun = max(0.0, dot(d, normalize(uSunDir)));
          col += uGlow * (pow(sun, 6.0) * 0.32 + pow(sun, 64.0) * 0.6) * (1.0 - smoothstep(0.35, 0.9, h));
          col += uGlow * 0.08 * smoothstep(0.5, 0.75, clouds) * (1.0 - smoothstep(0.0, 0.4, h));
          // 지평선 아래는 안개색으로 닫는다
          col = mix(uHorizon, col, smoothstep(-0.12, 0.02, d.y));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geometry, material);
    this.sky.name = 'VolcanicSkyDome';
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1000;
  }

  /** 장면에 하늘·안개를 걸고, 반구광·태양 색을 팔레트로 맞추고 그림자를 켠다. */
  apply(scene: THREE.Scene, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, renderer: THREE.WebGLRenderer): void {
    scene.background = this.horizonColor.clone();
    scene.fog = this.fog;
    scene.add(this.sky);
    hemi.color.copy(this.hemisphereSky);
    hemi.groundColor.copy(this.hemisphereGround);
    sun.color.copy(this.sunColor);
    sun.position.copy(this.sunDir).multiplyScalar(80);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    sun.castShadow = true;
    const e = this.opts.shadowExtentMeters;
    const cam = sun.shadow.camera;
    cam.left = -e;
    cam.right = e;
    cam.top = e;
    cam.bottom = -e;
    cam.near = 1;
    cam.far = 200;
    cam.updateProjectionMatrix();
    sun.shadow.mapSize.set(this.opts.shadowMapSize, this.opts.shadowMapSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    if (!sun.target.parent) scene.add(sun.target);
    this.sun = sun;
  }

  /** 외부 메시 전체에 그림자 주고받기 켜기 (불투명 표준 재질만). */
  enableShadows(root: THREE.Object3D): void {
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!(m instanceof THREE.MeshStandardMaterial) || m.transparent) return;
      o.receiveShadow = true;
      if (o.name !== 'AshGround') o.castShadow = true;
    });
  }

  /**
   * 매 프레임: 하늘 돔을 눈 위치에 두고, 그림자 카메라를 관찰 지점 중심으로 옮긴다 (텍셀 단위 스냅으로 떨림 방지).
   * 실내(벙커)에서는 그림자를 끈다 (지붕 그림자가 실내 조명을 덮지 않도록).
   */
  update(eye: THREE.Vector3, focus: THREE.Vector3, shadowsOn: boolean): void {
    this.sky.position.copy(eye);
    const sun = this.sun;
    if (!sun) return;
    sun.castShadow = shadowsOn;
    if (!shadowsOn) return;
    const texel = (this.opts.shadowExtentMeters * 2) / this.opts.shadowMapSize;
    this.snap.set(Math.round(focus.x / texel) * texel, Math.round(focus.y / texel) * texel, Math.round(focus.z / texel) * texel);
    sun.target.position.copy(this.snap);
    sun.position.copy(this.snap).addScaledVector(this.sunDir, 80);
    sun.target.updateMatrixWorld();
  }

  get sunDirection(): THREE.Vector3 {
    return this.sunDir;
  }
}
```

### `src/Bunker/Console/ConsoleGuidance.ts`
```ts
import * as THREE from 'three';
import type { EventBus } from '../../Core/Events/EventBus.ts';
import type { GameEventMap } from '../../Core/Events/GameEvents.ts';
import type { ConsoleGuidanceConfig } from '../../Data/Configs/ConsoleGuidanceConfig.ts';
import type { DroneControlConsole } from './DroneControlConsole.ts';

/**
 * 대규모 개편 1: 벙커 시작 지점 → 드론 출격 콘솔 유도.
 * - 바닥 청록(#00E5FF) 흐름 띠: 시작 위치에서 콘솔 조종석까지 경유점을 잇는 리본. 셰브런(>)이 콘솔 쪽으로 흐른다.
 * - 콘솔 바로 위 전용 스포트라이트.
 * - 콘솔 최상단 0.6m 위 3D 표지 '드론 출격 콘솔 [E]': 첫 출격(ConsoleLinkPhase 'sortie') 전까지 맥동, 이후 사라진다.
 * 모든 수치는 console_guidance.config.json에서 읽는다.
 */
export interface ConsoleGuidanceOptions {
  readonly config: ConsoleGuidanceConfig;
  readonly bus: EventBus<GameEventMap>;
  readonly console: DroneControlConsole;
  /** 격납고 로컬 → 월드 (y = 바닥). */
  readonly origin: THREE.Vector3;
  readonly parent: THREE.Object3D;
}

export interface ConsoleGuidanceState {
  readonly markerVisible: boolean;
  readonly markerWorld: { x: number; y: number; z: number };
  readonly markerText: string;
  readonly stripLengthMeters: number;
  readonly stripStart: { x: number; z: number };
  readonly stripEnd: { x: number; z: number };
  readonly stripGain: number;
  readonly spotIntensity: number;
  readonly sortieSeen: boolean;
}

export class ConsoleGuidance {
  readonly root = new THREE.Group();
  readonly spot: THREE.SpotLight;

  private readonly cfg: ConsoleGuidanceConfig;
  private readonly stripMaterial: THREE.ShaderMaterial;
  private readonly marker: THREE.Sprite;
  private readonly arrow: THREE.Mesh;
  private readonly markerBase = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly stripLength: number;
  private readonly stripStart: THREE.Vector3;
  private readonly stripEnd: THREE.Vector3;
  private sortieSeen = false;
  private gain = 1;

  constructor(o: ConsoleGuidanceOptions) {
    this.cfg = o.config;
    this.root.name = 'ConsoleGuidance';
    o.parent.add(this.root);
    const s = o.config.strip;

    // ── 바닥 흐름 띠 ──
    const pts = s.waypoints.map(([x, z]) => new THREE.Vector3(x + o.origin.x, o.origin.y + s.floorOffsetMeters, z + o.origin.z));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    this.stripLength = curve.getLength();
    this.stripStart = pts[0].clone();
    this.stripEnd = pts[pts.length - 1].clone();
    const segments = Math.max(16, Math.ceil(this.stripLength / 0.2));
    const frames = curve.getSpacedPoints(segments);
    const positions = new Float32Array((segments + 1) * 2 * 3);
    const uvs = new Float32Array((segments + 1) * 2 * 2);
    const indices: number[] = [];
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();
    for (let i = 0; i <= segments; i++) {
      const p = frames[i];
      const q = frames[Math.min(segments, i + 1)];
      const r = frames[Math.max(0, i - 1)];
      tangent.subVectors(q, r).setY(0).normalize();
      side.set(-tangent.z, 0, tangent.x).multiplyScalar(s.widthMeters / 2);
      positions.set([p.x - side.x, p.y, p.z - side.z, p.x + side.x, p.y, p.z + side.z], i * 6);
      const along = (i / segments) * this.stripLength;
      uvs.set([along, 0, along, 1], i * 4);
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); // 윗면(+Y)이 앞면
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    this.stripMaterial = new THREE.ShaderMaterial({
      name: 'ConsoleGuideStrip',
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      uniforms: {
        uColor: { value: new THREE.Color(s.color) },
        uTime: { value: 0 },
        uSpeed: { value: s.flowSpeedMetersPerSec },
        uSpacing: { value: s.chevronSpacingMeters },
        uLength: { value: this.stripLength },
        uGain: { value: s.intensity },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uTime; uniform float uSpeed; uniform float uSpacing; uniform float uLength; uniform float uGain;
        varying vec2 vUv;
        void main() {
          float across = abs(vUv.y - 0.5) * 2.0;
          // 가장자리 두 줄 + 흐르는 셰브런(>) — 콘솔 쪽(+along)으로 이동
          float rails = smoothstep(0.78, 0.9, across) * (1.0 - smoothstep(0.96, 1.0, across));
          float phase = fract((vUv.x - uTime * uSpeed) / uSpacing - across * 0.35);
          float chevron = smoothstep(0.0, 0.08, phase) * (1.0 - smoothstep(0.22, 0.34, phase)) * (1.0 - smoothstep(0.82, 0.95, across));
          // 머리 쪽으로 진행하는 밝은 펄스 파동
          float pulse = exp(-pow((fract(uTime * uSpeed / uLength) * uLength - vUv.x) / 1.6, 2.0));
          float ends = smoothstep(0.0, 0.6, vUv.x) * smoothstep(uLength, uLength - 0.4, vUv.x);
          float a = (rails * 0.85 + chevron * 0.9 + 0.12 + pulse * 0.5) * ends;
          gl_FragColor = vec4(uColor * uGain * (0.6 + pulse * 0.8), clamp(a, 0.0, 1.0));
        }`,
    });
    const strip = new THREE.Mesh(geometry, this.stripMaterial);
    strip.name = 'ConsoleGuideStrip';
    strip.renderOrder = 2;
    this.root.add(strip);

    // ── 전용 스포트라이트 ──
    const sp = o.config.spotlight;
    const center = o.console.centerWorld(new THREE.Vector3());
    this.spot = new THREE.SpotLight(sp.color, sp.intensity, sp.distanceMeters, THREE.MathUtils.degToRad(sp.angleDeg), sp.penumbra, 2);
    this.spot.name = 'ConsoleSpotlight';
    this.spot.position.set(center.x, center.y + sp.heightAboveDeskMeters, center.z);
    this.spot.target.position.copy(center);
    this.root.add(this.spot, this.spot.target);

    // ── 3D 표지 '드론 출격 콘솔 [E]' ──
    const mk = o.config.marker;
    o.console.topWorld(this.markerBase).y += mk.heightAboveConsoleMeters;
    const texture = makeBadgeTexture(mk.text, mk.color);
    const aspect = texture.image.width / texture.image.height;
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    this.marker.name = 'ConsoleSortieMarker';
    this.marker.renderOrder = 20;
    this.marker.userData.aspect = aspect;
    this.marker.position.copy(this.markerBase);
    this.root.add(this.marker);
    // 표지 아래 콘솔을 가리키는 청록 화살촉
    this.arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.2, 4).rotateX(Math.PI),
      new THREE.MeshBasicMaterial({ color: mk.color, toneMapped: false, transparent: true, depthTest: false, fog: false }),
    );
    this.arrow.name = 'ConsoleSortieMarkerArrow';
    this.arrow.renderOrder = 20;
    this.root.add(this.arrow);

    o.bus.subscribe('ConsoleLinkPhase', (e) => {
      if (e.phase === 'sortie') this.sortieSeen = true;
    });
  }

  update(dt: number, timeSec: number, eye: THREE.Vector3): void {
    const s = this.cfg.strip;
    const mk = this.cfg.marker;
    const targetGain = this.sortieSeen ? s.intensity * s.dimAfterSortie : s.intensity;
    this.gain += (targetGain - this.gain) * (1 - Math.exp(-4 * dt));
    this.stripMaterial.uniforms.uTime.value = timeSec;
    this.stripMaterial.uniforms.uGain.value = this.gain;

    const show = !this.sortieSeen;
    this.marker.visible = show;
    this.arrow.visible = show;
    if (!show) return;
    const pulse = Math.sin(timeSec * Math.PI * 2 * mk.pulseHz);
    const bob = pulse * mk.bobAmplitudeMeters;
    this.marker.position.set(this.markerBase.x, this.markerBase.y + bob, this.markerBase.z);
    // 먼 거리에서도 읽히도록: minScreenScaleDistance 밖에서는 거리 비례로 커져 화면 크기를 유지
    const dist = this.tmp.subVectors(this.markerBase, eye).length();
    const w = mk.baseWidthMeters * Math.max(1, dist / mk.minScreenScaleDistanceMeters) * (1 + pulse * mk.pulseScale);
    this.marker.scale.set(w, w / (this.marker.userData.aspect as number), 1);
    const mat = this.marker.material;
    mat.opacity = 0.82 + 0.18 * (0.5 + 0.5 * pulse);
    const arrowScale = Math.max(1, dist / mk.minScreenScaleDistanceMeters);
    this.arrow.scale.setScalar(arrowScale);
    this.arrow.position.set(this.markerBase.x, this.markerBase.y + bob - (w / (this.marker.userData.aspect as number)) * 0.5 - 0.14 * arrowScale, this.markerBase.z);
    (this.arrow.material as THREE.MeshBasicMaterial).opacity = mat.opacity;
  }

  getState(): ConsoleGuidanceState {
    return {
      markerVisible: this.marker.visible,
      markerWorld: { x: this.markerBase.x, y: this.markerBase.y, z: this.markerBase.z },
      markerText: this.cfg.marker.text,
      stripLengthMeters: this.stripLength,
      stripStart: { x: this.stripStart.x, z: this.stripStart.z },
      stripEnd: { x: this.stripEnd.x, z: this.stripEnd.z },
      stripGain: this.gain,
      spotIntensity: this.spot.intensity,
      sortieSeen: this.sortieSeen,
    };
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.stripMaterial.dispose();
    this.marker.material.map?.dispose();
    this.marker.material.dispose();
    this.root.removeFromParent();
  }
}

/** 어두운 고대비 배지 텍스처: 청록 테두리 + 굵은 흰 글씨 (구문 '[E]'만 청록). */
function makeBadgeTexture(text: string, color: string): THREE.CanvasTexture {
  const font = '800 64px "Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const padX = 44;
  const width = Math.ceil(probe.measureText(text).width + padX * 2);
  const height = 112;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = 'rgba(10,13,17,0.9)';
  roundRect(g, 3, 3, width - 6, height - 6, 18);
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 18;
  roundRect(g, 3, 3, width - 6, height - 6, 18);
  g.stroke();
  g.shadowBlur = 0;
  g.font = font;
  g.textBaseline = 'middle';
  const keyIndex = text.lastIndexOf('[');
  const head = keyIndex >= 0 ? text.slice(0, keyIndex) : text;
  const key = keyIndex >= 0 ? text.slice(keyIndex) : '';
  g.fillStyle = '#000000';
  g.fillText(head, padX + 3, height / 2 + 4);
  g.fillStyle = '#F4FBFF';
  g.fillText(head, padX, height / 2 + 1);
  if (key) {
    const x = padX + g.measureText(head).width;
    g.fillStyle = color;
    g.fillText(key, x, height / 2 + 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
```

### `src/Data/Configs/console_guidance.config.json`
```json
{
  "note": "대규모 개편 1: 벙커 시작 위치 → 드론 출격 콘솔 유도. 좌표는 격납고 로컬 [x, z] (bunker_hangar layout과 같은 기준). 첫 출격 후 표지는 사라지고 바닥 띠는 dimAfterSortie 배율로 어두워진다.",
  "strip": {
    "color": "#00E5FF",
    "widthMeters": 0.26,
    "floorOffsetMeters": 0.012,
    "flowSpeedMetersPerSec": 2.6,
    "chevronSpacingMeters": 0.9,
    "intensity": 2.4,
    "dimAfterSortie": 0.3,
    "waypoints": [[-8.0, 11.5], [-7.3, 5.5], [-6.1, -2.0], [-5.35, -8.4], [-5.15, -11.4], [-4.75, -12.5], [-3.6, -12.75]]
  },
  "spotlight": {
    "color": "#C8F8FF",
    "heightAboveDeskMeters": 3.4,
    "intensity": 150,
    "angleDeg": 30,
    "penumbra": 0.55,
    "distanceMeters": 9
  },
  "marker": {
    "text": "드론 출격 콘솔 [E]",
    "color": "#00E5FF",
    "heightAboveConsoleMeters": 0.6,
    "baseWidthMeters": 1.5,
    "minScreenScaleDistanceMeters": 3.6,
    "pulseHz": 1.4,
    "pulseScale": 0.07,
    "bobAmplitudeMeters": 0.06
  }
}
```

### `src/Data/Configs/ConsoleGuidanceConfig.ts`
```ts
import raw from './console_guidance.config.json' with { type: 'json' };
import { ConfigValidationError, ConfigValidator } from './ConfigValidator.ts';

/** 대규모 개편 1: 벙커 콘솔 유도 (바닥 흐름 띠 + 전용 스포트라이트 + 3D 표지). */
export interface ConsoleGuidanceConfig {
  readonly strip: {
    readonly color: string;
    readonly widthMeters: number;
    readonly floorOffsetMeters: number;
    readonly flowSpeedMetersPerSec: number;
    readonly chevronSpacingMeters: number;
    readonly intensity: number;
    readonly dimAfterSortie: number;
    readonly waypoints: readonly (readonly [number, number])[];
  };
  readonly spotlight: {
    readonly color: string;
    readonly heightAboveDeskMeters: number;
    readonly intensity: number;
    readonly angleDeg: number;
    readonly penumbra: number;
    readonly distanceMeters: number;
  };
  readonly marker: {
    readonly text: string;
    readonly color: string;
    readonly heightAboveConsoleMeters: number;
    readonly baseWidthMeters: number;
    readonly minScreenScaleDistanceMeters: number;
    readonly pulseHz: number;
    readonly pulseScale: number;
    readonly bobAmplitudeMeters: number;
  };
}

const HEX = /^#[0-9A-Fa-f]{6}$/;

export function parseConsoleGuidanceConfig(input: unknown): ConsoleGuidanceConfig {
  const v = new ConfigValidator();
  const r = v.section(input, '');
  const s = v.section(r.strip, 'strip');
  const sp = v.section(r.spotlight, 'spotlight');
  const mk = v.section(r.marker, 'marker');
  const hex = (value: unknown, path: string): string => {
    const text = v.string(value, path);
    if (!HEX.test(text)) v.issues.push(`${path}: #RRGGBB 형식이어야 합니다 (현재 ${text})`);
    return text;
  };
  const rawPoints = Array.isArray(s.waypoints) ? (s.waypoints as unknown[]) : [];
  if (rawPoints.length < 2) v.issues.push('strip.waypoints: 유도 띠 경유점은 2개 이상이어야 합니다');
  const waypoints = rawPoints.map((p, i) => {
    const pair = Array.isArray(p) ? p : [];
    return [v.number(pair[0], `strip.waypoints[${i}][0]`, -100, 100), v.number(pair[1], `strip.waypoints[${i}][1]`, -100, 100)] as const;
  });
  const config: ConsoleGuidanceConfig = {
    strip: {
      color: hex(s.color, 'strip.color'),
      widthMeters: v.number(s.widthMeters, 'strip.widthMeters', 0.05, 2),
      floorOffsetMeters: v.number(s.floorOffsetMeters, 'strip.floorOffsetMeters', 0.001, 0.1),
      flowSpeedMetersPerSec: v.number(s.flowSpeedMetersPerSec, 'strip.flowSpeedMetersPerSec', 0.1, 20),
      chevronSpacingMeters: v.number(s.chevronSpacingMeters, 'strip.chevronSpacingMeters', 0.1, 10),
      intensity: v.number(s.intensity, 'strip.intensity', 0, 20),
      dimAfterSortie: v.number(s.dimAfterSortie, 'strip.dimAfterSortie', 0, 1),
      waypoints,
    },
    spotlight: {
      color: hex(sp.color, 'spotlight.color'),
      heightAboveDeskMeters: v.number(sp.heightAboveDeskMeters, 'spotlight.heightAboveDeskMeters', 0.5, 20),
      intensity: v.number(sp.intensity, 'spotlight.intensity', 0, 5000),
      angleDeg: v.number(sp.angleDeg, 'spotlight.angleDeg', 5, 80),
      penumbra: v.number(sp.penumbra, 'spotlight.penumbra', 0, 1),
      distanceMeters: v.number(sp.distanceMeters, 'spotlight.distanceMeters', 1, 100),
    },
    marker: {
      text: v.string(mk.text, 'marker.text'),
      color: hex(mk.color, 'marker.color'),
      heightAboveConsoleMeters: v.number(mk.heightAboveConsoleMeters, 'marker.heightAboveConsoleMeters', 0, 5),
      baseWidthMeters: v.number(mk.baseWidthMeters, 'marker.baseWidthMeters', 0.2, 10),
      minScreenScaleDistanceMeters: v.number(mk.minScreenScaleDistanceMeters, 'marker.minScreenScaleDistanceMeters', 0.5, 100),
      pulseHz: v.number(mk.pulseHz, 'marker.pulseHz', 0, 10),
      pulseScale: v.number(mk.pulseScale, 'marker.pulseScale', 0, 1),
      bobAmplitudeMeters: v.number(mk.bobAmplitudeMeters, 'marker.bobAmplitudeMeters', 0, 1),
    },
  };
  if (v.issues.length > 0) throw new ConfigValidationError('console_guidance.config.json', v.issues);
  return config;
}

let cached: ConsoleGuidanceConfig | null = null;
export function loadConsoleGuidanceConfig(): ConsoleGuidanceConfig {
  cached ??= parseConsoleGuidanceConfig(raw);
  return cached;
}
```

### `src/Rigs/Drone/Fpv/WorldSpaceLabelSystem.ts`
```ts
import * as THREE from 'three';
import type { Vec3Like } from '../../../Core/Contracts/CommonTypes.ts';

export type WorldLabelTone = 'cyan' | 'orange';

/** 월드 라벨 한 개의 이번 프레임 명세 (제공자가 매 프레임 돌려준다). */
export interface WorldLabelSpec {
  readonly id: string;
  /** 라벨이 붙을 월드 위치 (대상 위쪽). */
  readonly position: Vec3Like;
  readonly text: string;
  readonly tone: WorldLabelTone;
  /** 아래 줄 경고 배지 (예: 해머 출력 Lv.4 필요). */
  readonly warning?: string | null;
  /** 이 대상을 지금 조준 중인가 (거리와 무관하게 표시). */
  readonly aimed?: boolean;
}

export interface WorldLabelFrame {
  readonly camera: THREE.PerspectiveCamera;
  readonly eyePosition: Vec3Like;
}

export interface WorldLabelSystemOptions {
  /** 이 거리 안이면 표시 (명세 18m). */
  readonly showWithinMeters: number;
  /** 화면 중앙에서 이 픽셀 안이면 '조준'으로 보고 표시. */
  readonly aimRadiusPx: number;
  /** 동시에 그릴 최대 라벨 수 (가까운 순). */
  readonly maxLabels: number;
  /** 화면 중앙 조준으로 띄우는 최대 거리 (먼 신호가 지평선에 겹쳐 쌓이지 않게). */
  readonly aimMaxMeters: number;
}

const TONES: Readonly<Record<WorldLabelTone, { border: string; text: string; glow: string }>> = {
  cyan: { border: '#00E5FF', text: '#BDF7FF', glow: 'rgba(0,229,255,0.45)' },
  orange: { border: '#FF8A00', text: '#FFD2A1', glow: 'rgba(255,138,0,0.45)' },
};

/**
 * 대규모 개편: 월드 공간 라벨 (WorldSpaceLabelSystem).
 * 귀환 해치·매몰 파츠·특수 광맥 같은 '고유 오브젝트'만 고대비 짙은 배지로 이름을 띄운다.
 * 조준 중이거나 18m 안일 때만 보인다. 일반 껍질 타일에는 라벨을 달지 않는다 (반응형 크로스헤어 + 은은한 엣지 하이라이트만).
 * DOM 배지는 풀에서 꺼내 쓰고, 화면 밖·카메라 뒤·거리 밖이면 숨긴다.
 */
export class WorldSpaceLabelSystem {
  readonly root: HTMLDivElement;

  private readonly providers: Array<() => readonly WorldLabelSpec[]> = [];
  private readonly pool: Array<{ el: HTMLDivElement; main: HTMLSpanElement; warn: HTMLSpanElement }> = [];
  private readonly options: WorldLabelSystemOptions;
  private readonly v = new THREE.Vector3();
  private visibleIds: string[] = [];

  constructor(parent: HTMLElement, options: WorldLabelSystemOptions) {
    this.options = options;
    this.root = document.createElement('div');
    this.root.className = 'world-labels';
    Object.assign(this.root.style, { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'hidden' } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(this.root);
  }

  addProvider(provider: () => readonly WorldLabelSpec[]): void {
    this.providers.push(provider);
  }

  /** 검증·디버그: 지금 보이는 라벨 ID. */
  get visible(): readonly string[] {
    return this.visibleIds;
  }

  update(frame: WorldLabelFrame): void {
    const width = this.root.clientWidth || window.innerWidth;
    const height = this.root.clientHeight || window.innerHeight;
    const shown: Array<{ spec: WorldLabelSpec; x: number; y: number; d: number }> = [];
    for (const provider of this.providers) {
      for (const spec of provider()) {
        const d = Math.hypot(spec.position.x - frame.eyePosition.x, spec.position.y - frame.eyePosition.y, spec.position.z - frame.eyePosition.z);
        this.v.set(spec.position.x, spec.position.y, spec.position.z).project(frame.camera);
        if (this.v.z >= 1 || this.v.z <= -1) continue;
        const x = (this.v.x * 0.5 + 0.5) * width;
        const y = (1 - (this.v.y * 0.5 + 0.5)) * height;
        if (x < -40 || x > width + 40 || y < -20 || y > height + 20) continue;
        const nearCenter = d <= this.options.aimMaxMeters && Math.hypot(x - width / 2, y - height / 2) <= this.options.aimRadiusPx;
        if (!(spec.aimed || d <= this.options.showWithinMeters || nearCenter)) continue;
        shown.push({ spec, x, y, d });
      }
    }
    shown.sort((a, b) => Number(b.spec.aimed ?? false) - Number(a.spec.aimed ?? false) || a.d - b.d);
    // 겹침 정리: 우선순위(조준 → 가까운 순)대로 놓고, 이미 놓인 배지와 화면에서 겹치면 뺀다
    const placed: Array<{ spec: WorldLabelSpec; x: number; y: number; d: number }> = [];
    for (const s of shown) {
      if (placed.length >= this.options.maxLabels) break;
      const w = Math.max(90, s.spec.text.length * 13 + 24);
      const h = s.spec.warning ? 44 : 26;
      if (placed.some((p) => Math.abs(p.x - s.x) < (w + Math.max(90, p.spec.text.length * 13 + 24)) / 2 && Math.abs(p.y - s.y) < (h + (p.spec.warning ? 44 : 26)) / 2)) continue;
      placed.push(s);
    }
    const count = placed.length;
    this.visibleIds = placed.map((s) => s.spec.id);
    for (let i = 0; i < count; i++) {
      const { spec, x, y, d } = placed[i];
      const slot = this.slot(i);
      const tone = TONES[spec.tone];
      slot.main.textContent = `[${spec.text}]`;
      slot.main.style.color = tone.text;
      slot.el.style.borderColor = tone.border;
      slot.el.style.boxShadow = `0 0 ${spec.aimed ? 16 : 8}px ${tone.glow}`;
      slot.warn.textContent = spec.warning ? `[${spec.warning}]` : '';
      slot.warn.style.display = spec.warning ? 'block' : 'none';
      // 멀수록 살짝 작게 (가독성 하한 0.78)
      const scale = Math.max(0.78, Math.min(1.08, 1.1 - d / 60)) * (spec.aimed ? 1.06 : 1);
      slot.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
      slot.el.style.display = 'block';
    }
    for (let i = count; i < this.pool.length; i++) this.pool[i].el.style.display = 'none';
  }

  dispose(): void {
    this.root.remove();
  }

  private slot(i: number) {
    let slot = this.pool[i];
    if (!slot) {
      const el = document.createElement('div');
      Object.assign(el.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        transformOrigin: '50% 100%',
        background: 'rgba(14,17,22,0.88)',
        border: '2px solid #00E5FF',
        borderRadius: '5px',
        padding: '3px 9px',
        font: '800 14px/1.35 "Pretendard", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif',
        textAlign: 'center',
        whiteSpace: 'nowrap',
        textShadow: '0 1px 2px rgba(0,0,0,0.95)',
        display: 'none',
      } satisfies Partial<CSSStyleDeclaration>);
      const main = document.createElement('span');
      main.style.display = 'block';
      const warn = document.createElement('span');
      Object.assign(warn.style, { display: 'none', color: '#FF8A00', fontSize: '13px', marginTop: '1px' } satisfies Partial<CSSStyleDeclaration>);
      el.append(main, warn);
      this.root.appendChild(el);
      slot = { el, main, warn };
      this.pool.push(slot);
    }
    return slot;
  }
}
```

### `src/Rigs/Drone/DroneViewmodel.ts`
```ts
import * as THREE from 'three';
import { dampScalar } from '../../Core/Formulas/Damping.ts';
import { HammerEasing } from '../../Core/Formulas/HarvestFormulas.ts';
import { loadChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import type { DroneRigConfig } from '../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export type ChiselTier = 1 | 2 | 3;
export type ArmSide = 'left' | 'right';
export type HammerSwingOutcome = 'whiff' | 'blocked' | 'crack' | 'shatter';
export type HammerArmPhase = 'idle' | 'windup' | 'strike' | 'impact' | 'recovery';

export interface ViewmodelMotion {
  /** 카메라 Yaw 회전 속도(rad/s, 왼쪽 회전이 +). */
  readonly yawRate: number;
  /** 카메라 Pitch 회전 속도(rad/s, 위로가 +). */
  readonly pitchRate: number;
  /** 카메라 기준 수평 속도 (x = 오른쪽, z = 뒤쪽), m/s. */
  readonly localVelocityX: number;
  readonly localVelocityZ: number;
  readonly maxSpeed: number;
  readonly timeSec: number;
}

/** 검증·디버그용 상태 요약. */
export interface ViewmodelState {
  readonly tier: ChiselTier;
  readonly leftDeployTarget: number;
  readonly rightDeployTarget: number;
  readonly leftDeploy: number;
  readonly rightDeploy: number;
  readonly heatCoilVisible: boolean;
  readonly heatCoilEmissiveHex: string;
  readonly heatCoilEmissiveIntensity: number;
  /** 대규모 개편: 오른팔 해머 단계와 자세 값 (−1 장전 ~ 0 대기 ~ +1 내려침). */
  readonly rightPhase: HammerArmPhase;
  readonly rightSwing: number;
  readonly steamPuffs: number;
  readonly reloadClacks: number;
}

/** 팔 기준 배치 (화면 오른쪽 아래). 왼팔은 x 대칭. */
const ARM_BASE = { x: 0.27, y: -0.25, z: -0.36 } as const;
/** 수납 자세: 아래로 내리고 앞쪽을 숙여 화면 밖으로 접는다. */
const STOWED_OFFSET = { y: -0.24, z: 0.1, pitch: -1.05 } as const;
/** 자세 값 → 어깨 Pitch (rad): 장전은 뒤·위로(+), 내려침은 앞·아래로(−). */
const WINDUP_PITCH = 0.42;
const STRIKE_PITCH = -0.95;
/** 피스톤 연장(m): 장전 시 수축, 내려칠 때 폭발적으로 뻗는다. */
const PISTON_RETRACT = -0.035;
const PISTON_EXTEND = 0.075;
const HEAT_COIL_INTENSITY = 3.2;
const STEAM_PER_ARM = 22;

interface ArmRig {
  readonly side: ArmSide;
  readonly root: THREE.Group;
  readonly shoulder: THREE.Group;
  readonly pistonGroup: THREE.Group;
  readonly coil: THREE.Mesh;
  readonly glow: THREE.Mesh;
  readonly vents: THREE.Vector3[];
  readonly steam: THREE.Points;
  readonly steamVel: Float32Array;
  readonly steamLife: Float32Array;
  deploy: number;
  deployTarget: number;
  phase: HammerArmPhase;
  phaseTime: number;
  windupSec: number;
  strikeSec: number;
  recoverySec: number;
  outcome: HammerSwingOutcome;
  /** −1 장전 ~ 0 대기 ~ +1 내려침 */
  swing: number;
  /** 피스톤 연장량 (m). */
  pistonExt: number;
  kick: number;
  steamDone: boolean;
  reloadDone: boolean;
  /** 재장전 '철컥' 순간 걸림 (1 → 0). */
  clack: number;
}

/**
 * 대규모 개편: 1인칭 오른팔 일체형 유압 해머 암 (IntegratedHammerArm). 뷰모델 전용 카메라의 자식으로 붙인다.
 * - 손으로 자루를 쥐는 망치가 아니라, 전완부 자체가 굵은 8각 유압 피스톤이고 끝에 8각 해머 헤드가 달린 기계 팔.
 * - 헤드 측면 증기 배출구: 재장전(Phase D) 때 하얀 증기 '치익', 이어서 피스톤 '철컥'.
 * - Tier 1(Lv1~3) 오른팔 단독 / Tier 2(Lv4~6) 양팔 교대 / Tier 3(Lv7+) 해머 면 붉은 열선 코일 #FF4D1A.
 * - 비대칭 4단계 자세: A 장전 easeOutCubic → B 스매시 easeInExpo → (히트스톱 동안 정지) → D 반동 easeOutBack → 증기 → 재장전.
 * 클래스 이름은 Step 2~8 연결을 위해 그대로 둔다. 모든 메시는 절차적으로 만든다.
 */
export class DroneViewmodel {
  readonly root = new THREE.Group();

  private readonly cfg: DroneRigConfig['viewmodel'];
  private readonly timeline = loadChiselHarvestConfig().hammerTimeline;
  private readonly arms: Record<ArmSide, ArmRig>;
  private readonly materials: ReturnType<typeof createMaterials>;
  private readonly swayPos = new THREE.Vector3();
  private readonly swayRot = new THREE.Euler();
  private tier: ChiselTier = 1;
  private coilHeat = 0;
  private steamPuffs = 0;
  private reloadClacks = 0;

  constructor(config: DroneRigConfig) {
    this.cfg = config.viewmodel;
    this.root.name = 'IntegratedHammerArm';
    this.materials = createMaterials();
    this.arms = {
      left: this.buildArm('left'),
      right: this.buildArm('right'),
    };
    this.setChiselTier(1);
    this.arms.left.deploy = this.arms.left.deployTarget;
    this.arms.right.deploy = this.arms.right.deployTarget;
    this.applyArmPose(this.arms.left);
    this.applyArmPose(this.arms.right);
  }

  get currentTier(): ChiselTier {
    return this.tier;
  }

  /**
   * Tier 1: 오른팔만 전개, 왼팔은 화면 밖 하단 수납
   * Tier 2: 양팔 전개 (교대 타격)
   * Tier 3: 양팔 + 해머 면 붉은 열선 코일 점등(#FF4D1A) + 열기 글로우
   */
  setChiselTier(tier: ChiselTier): void {
    if (tier !== 1 && tier !== 2 && tier !== 3) throw new RangeError(`해머 티어는 1~3입니다: ${String(tier)}`);
    this.tier = tier;
    this.arms.right.deployTarget = 1;
    this.arms.left.deployTarget = tier === 1 ? 0 : 1;
    const hot = tier === 3;
    for (const arm of Object.values(this.arms)) {
      arm.coil.visible = hot;
      arm.glow.visible = hot;
    }
    if (!hot) this.coilHeat = 0;
  }

  /** Phase A 시작 (도구가 부른다). */
  beginHammerSwing(side: ArmSide, windupSec: number, strikeSec: number): void {
    const arm = this.arms[side];
    arm.phase = 'windup';
    arm.phaseTime = 0;
    arm.windupSec = windupSec;
    arm.strikeSec = strikeSec;
  }

  /** 타격 판정 순간: 헤드가 바닥에 꽂힌 채 몸체만 짧게 튄다. 파괴면 더 크게. */
  triggerStrikeRecoil(side: ArmSide, isShatterHit: boolean): void {
    const arm = this.arms[side];
    if (arm.deployTarget < 0.5) return; // 수납된 팔은 타격하지 않는다
    arm.swing = 1;
    arm.pistonExt = PISTON_EXTEND;
    arm.phase = 'impact';
    arm.kick = this.cfg.kickbackDistance * (isShatterHit ? this.cfg.shatterRecoilScale : 1);
  }

  /** Phase D 시작: 반동 → 증기 분출 → 피스톤 재장전. */
  beginHammerRecovery(side: ArmSide, recoverySec: number, outcome: HammerSwingOutcome): void {
    const arm = this.arms[side];
    arm.phase = 'recovery';
    arm.phaseTime = 0;
    arm.recoverySec = Math.max(1e-3, recoverySec);
    arm.outcome = outcome;
    arm.steamDone = false;
    arm.reloadDone = false;
  }

  update(dt: number, motion: ViewmodelMotion): void {
    const cfg = this.cfg;
    // 1) 관성(Sway): 회전·이동과 반대 방향으로 밀린 목표치를 swayDampingLambda로 따라간다
    const ref = cfg.swayReferenceTurnRateRadPerSec;
    const turnX = Math.tanh(motion.yawRate / ref);
    const turnY = Math.tanh(motion.pitchRate / ref);
    const moveX = motion.maxSpeed > 0 ? clampUnit(motion.localVelocityX / motion.maxSpeed) : 0;
    const moveZ = motion.maxSpeed > 0 ? clampUnit(motion.localVelocityZ / motion.maxSpeed) : 0;
    const L = cfg.swayDampingLambda;
    this.swayPos.set(
      dampScalar(this.swayPos.x, clampUnit(turnX - moveX) * cfg.swayPosAmount, L, dt),
      dampScalar(this.swayPos.y, clampUnit(-turnY - Math.abs(moveX) * 0.3) * cfg.swayPosAmount, L, dt),
      dampScalar(this.swayPos.z, clampUnit(-moveZ) * cfg.swayPosAmount, L, dt),
    );
    this.swayRot.set(
      dampScalar(this.swayRot.x, -turnY * cfg.swayRotAmount, L, dt),
      dampScalar(this.swayRot.y, -turnX * cfg.swayRotAmount, L, dt),
      dampScalar(this.swayRot.z, -moveX * cfg.swayRotAmount * 0.5, L, dt),
    );
    this.root.position.copy(this.swayPos);
    this.root.rotation.copy(this.swayRot);

    // 2) 티어 전개·수납 + 4단계 스윙 + 증기
    for (const arm of Object.values(this.arms)) {
      arm.deploy = dampScalar(arm.deploy, arm.deployTarget, cfg.tierBlendLambda, dt);
      arm.kick = dampScalar(arm.kick, 0, cfg.recoilRecoveryLambda, dt);
      arm.clack = dampScalar(arm.clack, 0, 30, dt);
      this.advanceSwing(arm, dt);
      this.applyArmPose(arm);
      this.updateSteam(arm, dt);
    }

    // 3) Tier 3 열선 코일 예열
    this.coilHeat = dampScalar(this.coilHeat, this.tier === 3 ? 1 : 0, cfg.tierBlendLambda * 0.5, dt);
    const flicker = 0.85 + 0.15 * Math.sin(motion.timeSec * 23.0) * Math.sin(motion.timeSec * 7.3);
    this.materials.coil.emissiveIntensity = HEAT_COIL_INTENSITY * this.coilHeat * flicker;
    this.materials.glow.opacity = 0.5 * this.coilHeat * flicker;
  }

  getState(): ViewmodelState {
    return {
      tier: this.tier,
      leftDeployTarget: this.arms.left.deployTarget,
      rightDeployTarget: this.arms.right.deployTarget,
      leftDeploy: this.arms.left.deploy,
      rightDeploy: this.arms.right.deploy,
      heatCoilVisible: this.arms.right.coil.visible && this.arms.left.coil.visible,
      heatCoilEmissiveHex: `#${this.materials.coil.emissive.getHexString().toUpperCase()}`,
      heatCoilEmissiveIntensity: this.materials.coil.emissiveIntensity,
      rightPhase: this.arms.right.phase,
      rightSwing: this.arms.right.swing,
      steamPuffs: this.steamPuffs,
      reloadClacks: this.reloadClacks,
    };
  }

  /** 팔 위치를 디버그·검증에서 읽기 위한 접근자. */
  getArmObject(side: ArmSide): THREE.Object3D {
    return this.arms[side].root;
  }

  dispose(): void {
    this.root.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) object.geometry.dispose();
    });
    for (const material of Object.values(this.materials)) material.dispose();
    this.root.removeFromParent();
  }

  // ───────────── 내부 ─────────────

  private advanceSwing(arm: ArmRig, dt: number): void {
    arm.phaseTime += dt;
    if (arm.phase === 'windup') {
      const t = arm.phaseTime / Math.max(1e-4, arm.windupSec);
      // A: 뒤·위로 빨려 들어가듯 장전 (easeOutCubic)
      const e = HammerEasing.easeOutCubic(t);
      arm.swing = -e;
      arm.pistonExt = PISTON_RETRACT * e;
      if (t >= 1) {
        arm.phase = 'strike';
        arm.phaseTime -= arm.windupSec;
      }
    }
    if (arm.phase === 'strike') {
      // B: 폭발적으로 내려친다 (easeInExpo). 판정 순간 도구가 triggerStrikeRecoil로 +1에 고정한다
      const e = HammerEasing.easeInExpo(Math.min(1, arm.phaseTime / Math.max(1e-4, arm.strikeSec)));
      arm.swing = -1 + 2 * e;
      arm.pistonExt = PISTON_RETRACT + (PISTON_EXTEND - PISTON_RETRACT) * e;
    }
    if (arm.phase === 'recovery') {
      const tl = this.timeline;
      const r = arm.phaseTime / arm.recoverySec;
      // D-1 반동: 바닥에서 튕겨 오르며 대기 자세를 살짝 지나쳤다 돌아온다 (easeOutBack)
      const rebound = Math.min(1, r / tl.reboundShare);
      arm.swing = 1 - HammerEasing.easeOutBack(rebound, 2.2);
      arm.pistonExt = PISTON_EXTEND * (1 - HammerEasing.easeOutCubic(rebound));
      if (!arm.steamDone && r >= tl.steamVentShare) {
        arm.steamDone = true;
        if (arm.outcome !== 'whiff') this.puffSteam(arm, arm.outcome === 'shatter' ? 1.4 : 1);
      }
      if (!arm.reloadDone && r >= tl.reloadShare) {
        arm.reloadDone = true;
        arm.clack = 1;
        this.reloadClacks++;
      }
      if (r >= 1) {
        arm.phase = 'idle';
        arm.swing = 0;
        arm.pistonExt = 0;
      }
    }
  }

  private applyArmPose(arm: ArmRig): void {
    const sign = arm.side === 'left' ? -1 : 1;
    const stow = 1 - arm.deploy;
    const s = arm.swing;
    const pitch = s < 0 ? -s * WINDUP_PITCH : s * STRIKE_PITCH;
    arm.root.position.set(
      sign * ARM_BASE.x,
      ARM_BASE.y + STOWED_OFFSET.y * stow + (s < 0 ? -s * 0.03 : 0) - arm.kick * 0.6,
      ARM_BASE.z + STOWED_OFFSET.z * stow + arm.kick + (s < 0 ? -s * 0.05 : -s * 0.06),
    );
    arm.shoulder.rotation.set(STOWED_OFFSET.pitch * stow + pitch, sign * -0.1, sign * (-0.05 - Math.max(0, s) * 0.05));
    arm.root.visible = arm.deploy > 0.02 || arm.deployTarget > 0;
    // 재장전 '철컥': 피스톤이 순간 뒤로 걸렸다 돌아온다
    arm.pistonGroup.position.z = -arm.pistonExt + arm.clack * 0.018;
  }

  private puffSteam(arm: ArmRig, scale: number): void {
    this.steamPuffs++;
    const pos = arm.steam.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < STEAM_PER_ARM; i++) {
      const vent = arm.vents[i % arm.vents.length];
      pos.setXYZ(i, vent.x, vent.y, vent.z + arm.pistonGroup.position.z);
      const side = Math.sign(vent.x) || 1;
      const u = fract(Math.sin((i + 1) * 91.7 + this.steamPuffs * 13.1) * 43758.5);
      arm.steamVel[i * 3] = side * (0.18 + u * 0.22) * scale;
      arm.steamVel[i * 3 + 1] = (0.12 + u * 0.18) * scale;
      arm.steamVel[i * 3 + 2] = (u - 0.5) * 0.12;
      arm.steamLife[i] = 0.45 + u * 0.25;
    }
    pos.needsUpdate = true;
  }

  private updateSteam(arm: ArmRig, dt: number): void {
    const pos = arm.steam.geometry.getAttribute('position') as THREE.BufferAttribute;
    const life = arm.steam.geometry.getAttribute('aLife') as THREE.BufferAttribute;
    let any = false;
    for (let i = 0; i < STEAM_PER_ARM; i++) {
      if (arm.steamLife[i] <= 0) {
        life.setX(i, 0);
        continue;
      }
      any = true;
      arm.steamLife[i] = Math.max(0, arm.steamLife[i] - dt);
      const k = Math.exp(-3 * dt);
      arm.steamVel[i * 3] *= k;
      arm.steamVel[i * 3 + 1] = arm.steamVel[i * 3 + 1] * k + 0.08 * dt;
      arm.steamVel[i * 3 + 2] *= k;
      pos.setXYZ(i, pos.getX(i) + arm.steamVel[i * 3] * dt, pos.getY(i) + arm.steamVel[i * 3 + 1] * dt, pos.getZ(i) + arm.steamVel[i * 3 + 2] * dt);
      life.setX(i, arm.steamLife[i]);
    }
    pos.needsUpdate = true;
    life.needsUpdate = true;
    arm.steam.visible = any;
  }

  private buildArm(side: ArmSide): ArmRig {
    const m = this.materials;
    const sign = side === 'left' ? -1 : 1;
    const root = new THREE.Group();
    root.name = side === 'left' ? 'LeftHammerArm' : 'RightHammerArm';
    const shoulder = new THREE.Group();
    shoulder.name = 'Shoulder';
    root.add(shoulder);

    // 어깨 관절 하우징 + 유압 블록 (화면 아래 가장자리에서 들어온다)
    const joint = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.09, 16), m.gunmetal);
    joint.rotation.z = Math.PI / 2;
    joint.position.set(0, 0, 0.16);
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.12), m.steelDark);
    block.position.set(0, -0.012, 0.1);
    shoulder.add(joint, block);

    // 전완부 = 8각 유압 실린더 본체 (팔 자체가 피스톤)
    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.24, 8), m.gunmetal);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0, -0.02);
    shoulder.add(cylinder);
    // 산업 옐로우 경고 띠 + 청록 LED 상태 링
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.03, 8), m.yellow);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0, 0.05);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.054, 0.0045, 8, 32), m.led);
    ring.position.set(0, 0, -0.1);
    shoulder.add(band, ring);
    // 유압 호스 두 줄 (실린더 옆을 따라)
    for (const off of [-0.042, 0.042]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(off, 0.045, 0.15),
        new THREE.Vector3(off * 1.25, 0.06, 0.04),
        new THREE.Vector3(off * 1.1, 0.05, -0.1),
      ]);
      shoulder.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.008, 8, false), m.rubber));
    }
    // 위쪽 방열핀
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.01), m.steelDark);
      fin.position.set(0, 0.058, 0.02 - i * 0.035);
      shoulder.add(fin);
    }

    // 피스톤 크롬 로드 + 8각 해머 헤드 (앞으로 폭발적으로 뻗는 부분)
    const pistonGroup = new THREE.Group();
    pistonGroup.name = 'HydraulicPiston';
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.12, 16), m.chrome);
    rod.rotation.x = Math.PI / 2;
    rod.position.set(0, 0, -0.17);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.022, 8), m.steelDark);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0, -0.135);
    pistonGroup.add(rod, collar);

    const head = new THREE.Group();
    head.name = 'HammerHead';
    head.position.set(0, -0.005, -0.255);
    // 8각 헤드 본체: 앞(−Z) 면이 타격면
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.1, 8), m.headSteel);
    body.rotation.x = Math.PI / 2;
    body.rotation.y = Math.PI / 8;
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.064, 0.016, 8), m.faceSteel);
    face.rotation.x = Math.PI / 2;
    face.position.set(0, 0, -0.056);
    const backPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.018, 8), m.steelDark);
    backPlate.rotation.x = Math.PI / 2;
    backPlate.position.set(0, 0, 0.058);
    head.add(body, face, backPlate);
    // 측면 증기 배출구 (슬릿 3개씩)
    const vents: THREE.Vector3[] = [];
    for (const vx of [-1, 1]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.05, 0.06), m.steelDark);
      housing.position.set(vx * 0.072, 0.008, 0.005);
      head.add(housing);
      for (let k = 0; k < 3; k++) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.008, 0.045), m.ventDark);
        slit.position.set(vx * 0.084, -0.008 + k * 0.014, 0.005);
        head.add(slit);
      }
      // 어깨 그룹 기준 배출구 위치 (피스톤 연장량은 분출 순간 더한다)
      vents.push(new THREE.Vector3(vx * 0.092, 0.005, -0.25));
    }
    // Tier 3 열선 코일: 타격면 위 나선 + 글로우
    const spiral = new THREE.CatmullRomCurve3(
      Array.from({ length: 60 }, (_, i) => {
        const a = (i / 59) * Math.PI * 2 * 3;
        const r = 0.012 + (i / 59) * 0.042;
        return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, -0.066);
      }),
    );
    const coil = new THREE.Mesh(new THREE.TubeGeometry(spiral, 160, 0.0032, 6, false), m.coil);
    coil.name = 'HeatCoil';
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), m.glow);
    glow.position.set(0, 0, -0.07);
    glow.scale.set(1, 1, 0.5);
    head.add(coil, glow);
    pistonGroup.add(head);
    shoulder.add(pistonGroup);

    // 증기 파티클 (어깨 그룹 기준이라 내려친 자세를 따라간다)
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STEAM_PER_ARM * 3), 3));
    geometry.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(STEAM_PER_ARM), 1));
    const steam = new THREE.Points(geometry, m.steam);
    steam.frustumCulled = false;
    steam.visible = false;
    shoulder.add(steam);

    root.rotation.y = sign * -0.02;
    this.root.add(root);
    return {
      side,
      root,
      shoulder,
      pistonGroup,
      coil,
      glow,
      vents,
      steam,
      steamVel: new Float32Array(STEAM_PER_ARM * 3),
      steamLife: new Float32Array(STEAM_PER_ARM),
      deploy: 0,
      deployTarget: 0,
      phase: 'idle',
      phaseTime: 0,
      windupSec: this.timeline.windupMaxSec,
      strikeSec: this.timeline.strikeSec,
      recoverySec: 1,
      outcome: 'whiff',
      swing: 0,
      pistonExt: 0,
      kick: 0,
      steamDone: true,
      reloadDone: true,
      clack: 0,
    };
  }
}

function createMaterials() {
  const slate = VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min;
  const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;
  const heat = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
  return {
    gunmetal: new THREE.MeshStandardMaterial({ color: slate, metalness: 0.72, roughness: 0.34, flatShading: true, name: 'VM_Gunmetal' }),
    steelDark: new THREE.MeshStandardMaterial({ color: '#3F454E', metalness: 0.8, roughness: 0.42, flatShading: true, name: 'VM_SteelDark' }),
    headSteel: new THREE.MeshStandardMaterial({ color: '#5A616B', metalness: 0.85, roughness: 0.3, flatShading: true, name: 'VM_HeadSteel' }),
    faceSteel: new THREE.MeshStandardMaterial({ color: '#AEB4BC', metalness: 0.95, roughness: 0.22, flatShading: true, name: 'VM_FaceSteel' }),
    chrome: new THREE.MeshStandardMaterial({ color: '#D7DCE2', metalness: 1.0, roughness: 0.12, name: 'VM_Chrome' }),
    ventDark: new THREE.MeshStandardMaterial({ color: '#0E1013', metalness: 0.2, roughness: 0.9, name: 'VM_VentDark' }),
    rubber: new THREE.MeshStandardMaterial({ color: '#1C1F24', metalness: 0, roughness: 0.85, name: 'VM_Rubber' }),
    yellow: new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.IndustrialYellow.hex.min, metalness: 0.15, roughness: 0.5, flatShading: true, name: 'VM_IndustrialYellow' }),
    led: new THREE.MeshStandardMaterial({
      color: cyan,
      emissive: cyan,
      emissiveIntensity: VolcanicPaletteTokens.RestorationCyan.pbr.defaultEmissiveIntensity,
      metalness: 0,
      roughness: 0.4,
      name: 'VM_CyanLed',
    }),
    coil: new THREE.MeshStandardMaterial({ color: heat, emissive: heat, emissiveIntensity: 0, metalness: 0.3, roughness: 0.5, name: 'VM_HeatCoil' }),
    glow: new THREE.MeshBasicMaterial({ color: heat, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, name: 'VM_HeatGlow' }),
    steam: new THREE.ShaderMaterial({
      name: 'VM_Steam',
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color('#F2F4F6') } },
      vertexShader: /* glsl */ `
        attribute float aLife;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float age = clamp(1.0 - aLife / 0.7, 0.0, 1.0);
          gl_PointSize = (14.0 + age * 46.0) * (0.45 / max(0.08, -mv.z));
          vAlpha = step(0.001, aLife) * (1.0 - age) * 0.75;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.05, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
    }),
  };
}

function clampUnit(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

function fract(v: number): number {
  return v - Math.floor(v);
}
```

### `src/Debug/OverhaulStage1Verifier.ts`
```ts
/**
 * 대규모 개편 패치 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 드론 리그 + 외부 원정(지각 타일 포함) + 해머 도구를 고정 틱으로 돌려 수치로 확인한다.
 *  1. 바닥 전면 지각 타일: 1-A/B/C 빈틈 없는 1.1m 격자, 두께 0.20~0.26(평균 0.22), 구역별 수
 *  2. 타일 단차 등반: maxStepHeight 0.28 오토스텝 + 카메라 상하 속도 상한 (프레임당 < 1.5cm)
 *  3. 타일 파괴 → TileClearedEvent + VolcanicTileGridRegistry 상태·잔디 후보 조회, 드롭
 *  4. 해머 4단계 타임라인: 클릭 → 0.16s 판정, 주기 1/HPS, 입력 버퍼 0.20s
 *  5. 타격 손맛: Pitch·Roll 펀치, 파쇄 흔들림·FOV 펀치, ImpactFlashLight, 타일 찌그러짐, 파편 12~16·불씨 ≥ 20
 *  6. 조준 보정: Pitch 0° ~ −28°에서 0.9~2.3m 앞 타일 우선
 *  7. 설정·팔레트·콘솔 유도·라벨 교차 검증
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap, HammerImpactEvent, TileClearedEvent } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { HammerEasing, evaluateHammerTimeline, isWithinInputBuffer } from '../Core/Formulas/HarvestFormulas.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadBunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadConsoleGuidanceConfig } from '../Data/Configs/ConsoleGuidanceConfig.ts';
import { MAX_TILE_TOP_METERS, findCrustTileType, loadCrustTileConfig } from '../Data/Configs/CrustTileConfig.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { loadUpgradesConfig } from '../Data/Configs/UpgradesConfig.ts';
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { VolcanicPaletteTokens } from '../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import type { CrustTile } from '../Harvest/Tiles/VolcanicCrustTileField.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { EXTERIOR_DRONE_SPAWN, buildExteriorExpedition, partFieldOrigins } from '../World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';
import { buildExteriorLayout, evaluateGroundHeight } from '../World/Terrain/ExteriorLayout.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const zonesConfig = loadExteriorZonesConfig();
const partsConfig = loadExosuitPartsConfig();
const tileConfig = loadCrustTileConfig();
const effectAt = (id: string, level = 1) => evaluateFormula(findUpgrade(balance, id).effectFormula, level);
const TL = chisel.hammerTimeline;
const JUICE = chisel.impactJuice;

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rig: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly ex: ExteriorExpedition;
  readonly cleared: TileClearedEvent[];
  readonly impacts: HammerImpactEvent[];
  time: number;
  accumulator: number;
}

let cachedLayout: ReturnType<typeof buildExteriorLayout> | null = null;

function createSim(): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  const scene = new THREE.Scene();
  const rig = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(rig);
  const cargo = new CargoHold(bus, 999);
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, logger, partFieldOrigins(partsConfig));
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  cachedLayout ??= buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel,
    nodes: nodesConfig,
    placements: cachedLayout.nodes,
    aim: () => readAimPose(rig.getCameraAnchor().node, rig.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(rig.interpolatedPosition),
    punch: rig.cameraRig,
    seed: 5,
  });
  scene.add(kit.root);
  const ex = buildExteriorExpedition({
    rapier: RAPIER,
    world,
    bus,
    gsm,
    zonesConfig,
    partsConfig,
    layout: cachedLayout,
    kit,
    crackStages: chisel.impactFeel.crackStages,
    cargo,
    inventory,
    parts,
    drone: rig,
    overrides: effects.overrides,
    effectAt: (id) => effectAt(id),
    visuals: false,
  });
  scene.add(ex.root);
  const sim: Sim = { world, bus, gsm, rig, kit, ex, cleared: [], impacts: [], time: 0, accumulator: 0 };
  bus.subscribe('TileCleared', (e) => sim.cleared.push(e));
  bus.subscribe('HammerImpact', (e) => sim.impacts.push(e));
  kit.tool.setUpgradeLevel(1, 1);
  rigs.activate(RigStage.Stage1_Drone, EXTERIOR_DRONE_SPAWN);
  gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
  gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  world.step();
  return sim;
}

function frame(sim: Sim, realDt = DT): void {
  const simDt = sim.kit.consumeFrame(realDt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.rig.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  sim.rig.update(simDt, Math.max(0, sim.accumulator / DT), sim.time);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.ex.update(simDt, realDt, sim.time, sim.rig.interpolatedPosition);
  sim.time += simDt;
}

function run(sim: Sim, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    if (each?.() === true) return;
  }
}

/** 타일 위(또는 맨땅 위)에 드론을 세운다. */
function teleport(sim: Sim, x: number, z: number, yawDeg = 0, pitchDeg = 0): void {
  const tile = sim.ex.tiles.tileAt(x, z);
  const y = tile && !tile.isShattered ? tile.topY : evaluateGroundHeight(zonesConfig, x, z);
  sim.rig.activateRig({ position: { x, y, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
  sim.rig.setMovementEnabled(true);
  sim.world.step();
  run(sim, 0.2);
}

/** 클릭 → 판정 프레임까지. 판정까지 걸린 실제 시간(초)을 돌려준다. */
function strikeNow(sim: Sim): number {
  const before = sim.kit.tool.stats.strikes;
  sim.kit.tool.triggerPrimaryStrike();
  let frames = 0;
  while (frames < 120 && sim.kit.tool.stats.strikes === before) {
    frame(sim);
    frames++;
  }
  return frames * DT;
}

function waitReady(sim: Sim): void {
  run(sim, 2, () => sim.kit.tool.swingPhase.phase === 'ready');
}

// ───────────── 1. 바닥 전면 지각 타일 ─────────────
function testTileCoverage(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    const tiles = sim.ex.tiles;
    const reg = sim.ex.tileRegistry;
    const g = tileConfig.grid;
    t.check('타일 수 > 0 (InstancedMesh 청크 병합)', tiles.count > 1000, `${tiles.count}칸 · 청크 ${tiles.chunkCount}개`);
    t.equal('레지스트리 칸 수 = 타일 수 (TileCellState 1:1)', reg.size, tiles.count);
    for (const zone of zonesConfig.zones) {
      const c = reg.countByZone(zone.zoneId);
      t.check(`${zone.zoneId} 타일 배치`, c.total > 200, `${c.total}칸`);
    }
    // 중앙 개척로와 구역 안쪽: 1.1m 격자 칸이 비지 않는다
    let road = 0;
    let roadHit = 0;
    let inner = 0;
    let innerHit = 0;
    const padZ = -(g.hatchPadClearRadiusMeters + 1.2);
    for (const zone of zonesConfig.zones) {
      const z0 = Math.min(padZ, -zone.zRangeMeters[0] - 0.6);
      const z1 = -zone.zRangeMeters[1] + 0.6;
      for (let z = z0; z >= z1; z -= 0.37) {
        for (let x = -zone.halfWidthMeters + 2.5; x <= zone.halfWidthMeters - 2.5; x += 0.41) {
          const hit = tiles.tileAt(x, z) !== undefined;
          if (Math.abs(x) < 1.4) {
            road++;
            if (hit) roadHit++;
          }
          inner++;
          if (hit) innerHit++;
        }
      }
    }
    t.check('중앙 개척로 타일 덮임 ≥ 97%', roadHit / road >= 0.97, `${((roadHit / road) * 100).toFixed(1)}% (${roadHit}/${road})`);
    t.check('구역 안쪽 타일 덮임 ≥ 85% (파츠·철탑·용암 균열·바위만 비움)', innerHit / inner >= 0.85, `${((innerHit / inner) * 100).toFixed(1)}%`);
    // 격자 간격 = 타일 크기 (이음매 틈은 seamGap만)
    const a = tiles.all[0];
    const right = tiles.all.find((x) => x.placement.gridX === a.placement.gridX + 1 && x.placement.gridZ === a.placement.gridZ);
    t.near(`이웃 타일 중심 간격 = ${g.tileSizeMeters}m`, right ? right.placement.x - a.placement.x : -1, g.tileSizeMeters, 1e-9);
    const hs = tiles.all.map((x) => x.placement.heightMeters);
    const mean = hs.reduce((s, h) => s + h, 0) / hs.length;
    t.check(`두께 ${g.thicknessMinMeters}~${MAX_TILE_TOP_METERS}m (높이 지터 포함)`, hs.every((h) => h >= g.thicknessMinMeters - g.heightJitterMeters - 1e-9 && h <= MAX_TILE_TOP_METERS + 1e-9), `${Math.min(...hs).toFixed(3)} ~ ${Math.max(...hs).toFixed(3)}`);
    t.near(`평균 두께 ≈ ${g.thicknessMeanMeters}m`, mean, g.thicknessMeanMeters, 0.01);
    t.check('높이 지터 존재 (울퉁불퉁)', Math.max(...hs) - Math.min(...hs) > 0.03);
    t.check('모든 칸 처음엔 COVERED_CRUST · vegetationStage 0', [...reg.all()].every((c) => c.surfaceState === 'COVERED_CRUST' && c.vegetationStage === 0));
    // 특수 타일: 1-C로 갈수록 마그마
    const magma = (zoneId: string) => tiles.all.filter((x) => x.placement.zoneId === zoneId && x.type.nodeTypeId === 'crust_tile_magma_vein').length;
    t.check('마그마 광맥 타일: 1-C > 1-A', magma('ZONE_1C') > magma('ZONE_1A'), `1-A ${magma('ZONE_1A')} / 1-C ${magma('ZONE_1C')}`);
    t.check('특수 타일 단서(주황 광맥·증기·고철) 종류 존재', ['obsidianVein', 'magmaVein', 'sulfurSteam', 'scrap'].every((cue) => tiles.all.some((x) => x.tileType.cue === cue)));
    t.check('특수 광맥 타일은 targetKind special', tiles.all.filter((x) => x.tileType.cue === 'magmaVein').every((x) => x.targetKind === 'special'));
    t.check('스캐너 마그마 광맥 대표 타일 (덩어리마다 1개)', tiles.clusterHeads('crust_tile_magma_vein').length > 0 && tiles.clusterHeads('crust_tile_magma_vein').length < magma('ZONE_1C') + magma('ZONE_1B') + magma('ZONE_1A'), `${tiles.clusterHeads('crust_tile_magma_vein').length}개`);
  });
  return finishTest('1', '바닥 전면 지각 타일 (1-A/B/C 빈틈 없는 1.1m 격자)', t);
}

// ───────────── 2. 타일 단차 등반 ─────────────
function testClimb(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    t.near('드론 maxStepHeight = 0.28m', droneConfig.collider.maxStepHeight, 0.28, 1e-9);
    t.check('타일 최대 높이 ≤ maxStepHeight (넘을 수 있음)', MAX_TILE_TOP_METERS <= droneConfig.collider.maxStepHeight);
    // 해치 패드(맨땅)에서 출발해 타일 지대로 올라선다
    teleport(sim, 0.2, -1.5, 0, 0);
    let lastCam = sim.rig.cameraRig.lastTelemetry.cameraY;
    let maxJump = 0;
    let maxRise = 0;
    run(sim, 6, () => {
      sim.rig.setMoveInput({ forward: 1, right: 0 });
      const tel = sim.rig.cameraRig.lastTelemetry;
      maxJump = Math.max(maxJump, Math.abs(tel.cameraY - lastCam));
      lastCam = tel.cameraY;
      maxRise = Math.max(maxRise, sim.rig.rawColliderBottomY - evaluateGroundHeight(zonesConfig, sim.rig.interpolatedPosition.x, sim.rig.interpolatedPosition.z));
      return sim.rig.interpolatedPosition.z < -24;
    });
    sim.rig.setMoveInput({ forward: 0, right: 0 });
    t.check('타일 단차에 막히지 않고 −24m까지 전진', sim.rig.interpolatedPosition.z < -24, `z ${sim.rig.interpolatedPosition.z.toFixed(2)}`);
    t.check('드론이 타일 윗면으로 올라섬 (지면보다 ≥ 0.18m)', maxRise >= 0.18, `${maxRise.toFixed(3)}m`);
    t.check('프레임당 카메라 높이 변화 < 1.5cm (단차 흡수)', maxJump < 0.015, `${(maxJump * 100).toFixed(2)}cm`);
    t.check(`카메라 상하 속도 상한 ${droneConfig.camera.maxVerticalSpeedMetersPerSec}m/s × 1/60s < 1.5cm`, droneConfig.camera.maxVerticalSpeedMetersPerSec * DT < 0.015);
  });
  return finishTest('2', '타일 단차 등반 + 카메라 댐핑 흡수', t);
}

// ───────────── 3. 타일 파괴 → TileCleared + 레지스트리 ─────────────
function testTileCleared(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const tool = sim.kit.tool;
    const drops: Array<{ type: string; amount: number }> = [];
    tool.onNodeShattered.subscribe((r) => drops.push(...r.drops.map((d) => ({ type: d.type, amount: d.amount }))));
    teleport(sim, -5.5, -14, 0, -18);
    const target = tool.currentTarget;
    t.check('조준 대상 = 앞 바닥 타일', !!target && (target.node.targetKind === 'tile' || target.node.targetKind === 'special'), `${target?.node.nodeId} (${target?.node.targetKind})`);
    const tile = target!.node as CrustTile;
    const before = sim.ex.tileRegistry.get(tile.nodeId)!;
    t.equal('파괴 전 COVERED_CRUST', before.surfaceState, 'COVERED_CRUST');
    let guard = 0;
    while (!tile.isShattered && guard++ < 8) {
      strikeNow(sim);
      waitReady(sim);
    }
    t.check('타일 파괴', tile.isShattered, `${guard}타`);
    const ev = sim.cleared.find((e) => e.tileId === tile.nodeId);
    t.check('TileClearedEvent 발행', !!ev);
    t.near('worldCenter.x = 타일 중심', ev?.worldCenter.x ?? NaN, tile.placement.x, 1e-9);
    t.near('worldCenter.z = 타일 중심', ev?.worldCenter.z ?? NaN, tile.placement.z, 1e-9);
    const cell = sim.ex.tileRegistry.get(tile.nodeId)!;
    t.equal('레지스트리 surfaceState = 타일 종류 설정값', cell.surfaceState, tile.tileType.surfaceAfter);
    t.equal('canGrowGrass = 흙이 드러난 칸만', ev?.canGrowGrass, tile.tileType.canGrowGrass && tile.tileType.surfaceAfter === 'CLEARED_SOIL');
    t.check('getClearedGrowableTiles() 반영', sim.ex.tileRegistry.getClearedGrowableTiles().some((c) => c.tileId === tile.nodeId) === (ev?.canGrowGrass ?? false));
    t.check('충돌체 비활성 (드론이 흙바닥으로 내려감)', !tile.collider.isEnabled());
    t.check('인스턴스 숨김', !sim.ex.tiles.instanceState(tile).visible);
    t.check('드롭 발생 (슬래그·고철)', drops.some((d) => d.type === RawMaterialType.VolcanicSlag || d.type === RawMaterialType.CharredScrap), JSON.stringify(drops));
    // 고철 타일 → EXPOSED_RUIN_FLOOR, 잔디 불가
    const scrapType = findCrustTileType(tileConfig, tileConfig.roadTileTypeId)!;
    t.equal('고철(도로) 타일 → EXPOSED_RUIN_FLOOR', scrapType.surfaceAfter, 'EXPOSED_RUIN_FLOOR');
    t.equal('고철 타일 canGrowGrass = false', scrapType.canGrowGrass, false);
    // 마그마 광맥 타일은 MagmaCrystal 드롭
    const magmaNode = nodesConfig.nodes.find((n) => n.nodeTypeId === 'crust_tile_magma_vein')!;
    t.check('마그마 광맥 타일 드롭 = MagmaCrystal', magmaNode.drops.some((d) => d.materialType === RawMaterialType.MagmaCrystal));
    t.check('흑요석 광맥 타일 드롭 = RawObsidian', nodesConfig.nodes.find((n) => n.nodeTypeId === 'crust_tile_obsidian_vein')!.drops.some((d) => d.materialType === RawMaterialType.RawObsidian));
    t.equal('타일은 재생성되지 않음 (출격 사이 상태 유지)', sim.ex.tileRegistry.cleared, sim.cleared.length);
  });
  return finishTest('3', '타일 파괴 → TileClearedEvent + VolcanicTileGridRegistry', t);
}

// ───────────── 4. 해머 4단계 타임라인 ─────────────
function testTimeline(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    t.near('공격 속도 Lv.1 = baseValue 1.0회/s', effectAt('ChiselAttackSpeed', 1), 1.0, 1e-12);
    t.near('upgrades.config도 1.0', loadUpgradesConfig().upgrades.find((u) => u.upgradeId === 'ChiselAttackSpeed')!.baseValue, 1.0, 1e-12);
    const tl = evaluateHammerTimeline(1.0, TL, 'crack');
    t.near('A 장전 = clamp(0.11·(1/HPS), 0.065, 0.11) = 0.11s', tl.windupSec, 0.11, 1e-12);
    t.near('B 스매시 0.05s', tl.strikeSec, 0.05, 1e-12);
    t.near('클릭 → 판정 0.16s', tl.impactDelaySec, 0.16, 1e-12);
    t.near('C 히트스톱(균열) 0.025s', tl.hitstopSec, 0.025, 1e-12);
    t.near('D 재장전 = 1.0 − A − B − C', tl.recoverySec, 1.0 - 0.11 - 0.05 - 0.025, 1e-12);
    t.near('A+B+C+D = 주기 1.0s', tl.windupSec + tl.strikeSec + tl.hitstopSec + tl.recoverySec, 1.0, 1e-12);
    t.near('파쇄 히트스톱 0.05s', evaluateHammerTimeline(1.0, TL, 'shatter').hitstopSec, 0.05, 1e-12);
    const fast = evaluateHammerTimeline(3, TL, 'shatter');
    t.near('고속(3회/s) 장전 하한 0.065s', fast.windupSec, 0.065, 1e-12);
    t.check('고속에서도 재장전 ≥ 0.08s', fast.recoverySec >= 0.08 - 1e-12, `${fast.recoverySec.toFixed(3)}s`);
    t.check('입력 버퍼 0.20s', isWithinInputBuffer(0.19, TL.inputBufferSec) && !isWithinInputBuffer(0.21, TL.inputBufferSec));
    t.check('easeOutCubic(0.5) > 0.5 (빨려 들 듯 장전)', HammerEasing.easeOutCubic(0.5) > 0.8);
    t.check('easeInExpo(0.5) < 0.1 (끝에서 폭발)', HammerEasing.easeInExpo(0.5) < 0.1);
    t.check('easeOutBack 오버슈트 (반동)', Math.max(...Array.from({ length: 50 }, (_, i) => HammerEasing.easeOutBack(i / 49))) > 1);

    // 실제 도구: 클릭 → 판정 시간
    const sim = createSim();
    teleport(sim, 6, -20, 0, -18);
    const delay = strikeNow(sim);
    t.check('실측 클릭 → 판정 = 0.16s (±1프레임)', Math.abs(delay - 0.16) <= DT + 1e-9, `${delay.toFixed(4)}s`);
    t.equal('판정 직후 재장전 단계', sim.kit.tool.swingPhase.phase, 'recovery');
    t.check('HammerImpact 이벤트 발행', sim.impacts.length === 1 && sim.impacts[0].outcome !== 'whiff', JSON.stringify(sim.impacts[0]));
  });
  return finishTest('4', '해머 4단계 비대칭 타임라인 (A 장전 · B 스매시 · C 히트스톱 · D 재장전)', t);
}

// ───────────── 5. 타격 손맛 ─────────────
function testJuice(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    const tool = sim.kit.tool;
    teleport(sim, 5.5, -18, 0, -18);
    const tile = tool.currentTarget!.node as CrustTile;
    t.check('타일 조준', tile.targetKind === 'tile' || tile.targetKind === 'special', tile.nodeId);
    // 균열 타격 직후(피해가 들어간 그 순간)의 찌그러짐을 잰다
    let squashAtImpact = 1;
    const unsubDamage = tool.onNodeDamaged.subscribe(() => {
      squashAtImpact = Math.min(squashAtImpact, sim.ex.tiles.instanceState(tile).scaleY);
    });
    strikeNow(sim);
    unsubDamage();
    const cam = sim.rig.cameraRig.hammerJuiceState;
    t.check(`균열: Pitch 펀치 ${JUICE.strikePitchDeg}°`, THREE.MathUtils.radToDeg(cam.pitchRad) <= JUICE.strikePitchDeg * 0.6, `${THREE.MathUtils.radToDeg(cam.pitchRad).toFixed(2)}°`);
    t.check(`균열: Roll ±${JUICE.strikeRollDeg}°`, Math.abs(THREE.MathUtils.radToDeg(cam.rollRad)) >= JUICE.strikeRollDeg * 0.6, `${THREE.MathUtils.radToDeg(cam.rollRad).toFixed(2)}°`);
    const flash = sim.kit.vfx.flashState;
    t.equal(`ImpactFlashLight ${JUICE.flashColor}`, flash.color, JUICE.flashColor.toUpperCase());
    t.check(`섬광 세기 ≈ ${JUICE.flashIntensity}`, flash.count >= 1 && flash.intensity > JUICE.flashIntensity * 0.5, flash.intensity.toFixed(2));
    t.near(`타일 찌그러짐 scaleY → ${JUICE.tileSquashScaleY}`, squashAtImpact, JUICE.tileSquashScaleY, 1e-9);
    run(sim, 0.12);
    t.check('섬광 0.06s 뒤 꺼짐', !sim.kit.vfx.flashState.active);
    run(sim, 1.2);
    t.near('스프링 복귀 scaleY → 1', sim.ex.tiles.instanceState(tile).scaleY, 1, 0.01);
    // 파쇄까지
    waitReady(sim);
    let guard = 0;
    const trace: string[] = [];
    while (!tile.isShattered && guard++ < 8) {
      trace.push(`${tool.currentTarget?.node.nodeId ?? '없음'}:${tile.currentDurability}`);
      strikeNow(sim);
      if (!tile.isShattered) waitReady(sim);
    }
    t.check('타일 파쇄', tile.isShattered, trace.join(' → '));
    const shake = sim.rig.cameraRig.hammerJuiceState;
    t.check(`파쇄: Pitch 펀치 ${JUICE.shatterPitchDeg}°`, THREE.MathUtils.radToDeg(shake.pitchRad) <= JUICE.shatterPitchDeg * 0.6, `${THREE.MathUtils.radToDeg(shake.pitchRad).toFixed(2)}°`);
    t.check(`파쇄: ${JUICE.shatterShakeDurationSec}s 흔들림 시작`, shake.shaking);
    let fovPeak = 0;
    run(sim, 0.2, () => {
      fovPeak = Math.max(fovPeak, sim.rig.cameraRig.fovPunchOffsetDeg);
    });
    t.near(`FOV 펀치 72 → ${72 + JUICE.fovPunchDeg} → 72`, fovPeak, JUICE.fovPunchDeg, 0.25);
    t.near('FOV 복귀', sim.rig.cameraRig.fovPunchOffsetDeg, 0, 1e-6);
    t.check('흔들림 종료', !sim.rig.cameraRig.hammerJuiceState.shaking);
    const shards = sim.kit.shards.lastBurstCount;
    t.check(`파편 ${chisel.shatterPhysics.shardsPerNodeMin}~${chisel.shatterPhysics.shardsPerNodeMax}개 (명세 12~16)`, shards >= 12 && shards <= 16, `${shards}개`);
    const burst = sim.kit.vfx.lastShatterBurst;
    t.check('불씨 ≥ 20개 + 먼지', burst.embers >= 20 && burst.dust > 0, JSON.stringify(burst));
    t.check('파쇄 HammerImpact = shatter', sim.impacts.at(-1)?.outcome === 'shatter');
  });
  return finishTest('5', '타격 손맛 (펀치·흔들림·FOV·섬광·찌그러짐·파편·불씨)', t);
}

// ───────────── 6. 조준 보정 ─────────────
function testAimAssist(): TestResult {
  const t = new TestCase();
  t.run('6', () => {
    const sim = createSim();
    const tool = sim.kit.tool;
    for (const pitch of [0, -10, -20, -28]) {
      teleport(sim, -2.4, -60, 0, pitch);
      const target = tool.currentTarget;
      const eye = sim.rig.getCameraAnchor().node.getWorldPosition(new THREE.Vector3());
      const d = target ? Math.hypot(target.point.x - eye.x, target.point.z - eye.z) : -1;
      t.check(`Pitch ${pitch}°: 앞 바닥 타일 자동 조준`, !!target && (target.node.targetKind === 'tile' || target.node.targetKind === 'special'), `${target?.node.nodeId ?? '없음'}`);
      t.check(`Pitch ${pitch}°: 수평 거리 ${chisel.targeting.tileReachMinMeters}~${chisel.targeting.tileReachMaxMeters}m`, d >= chisel.targeting.tileReachMinMeters - 0.56 && d <= chisel.targeting.tileReachMaxMeters + 0.56, `${d.toFixed(2)}m`);
    }
    teleport(sim, -2.4, -60, 0, 20);
    t.equal('Pitch +20°(위를 봄): 대상 없음', tool.currentTarget, null);
  });
  return finishTest('6', '조준 보정 Pitch 0° ~ −28° · 0.9~2.3m 앞 타일 우선', t);
}

// ───────────── 7. 설정·팔레트·콘솔 유도·라벨 ─────────────
function testConfigs(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    const P = VolcanicPaletteTokens;
    t.equal('하늘·안개 #3D241C ~ #6E3B26', `${P.AtmosphereAmber.hex.min}~${P.AtmosphereAmber.hex.max}`, '#3D241C~#6E3B26');
    t.equal('주광 #FF9B54', P.LavaRimLight.hex.min, '#FF9B54');
    t.equal('앰비언트 #4A2C24', P.EmberAmbient.hex.min, '#4A2C24');
    t.equal('타일 #2B211F ~ #3A2B27', `${P.VolcanicCrustBasalt.hex.min}~${P.VolcanicCrustBasalt.hex.max}`, '#2B211F~#3A2B27');
    t.check('타일 roughness 0.88', P.VolcanicCrustBasalt.pbr.roughness.min <= 0.88 && P.VolcanicCrustBasalt.pbr.roughness.max >= 0.88, JSON.stringify(P.VolcanicCrustBasalt.pbr.roughness));
    t.equal('이음매·균열 #FF551A', P.CrustSeamEmber.hex.min, '#FF551A');
    t.equal('흙 #6E4E37 ~ #7D5A40', `${P.ExposedSoil.hex.min}~${P.ExposedSoil.hex.max}`, '#6E4E37~#7D5A40');
    t.equal('광맥 #FF5A1F ~ #FFB326', `${P.MoltenVeinGold.hex.min}~${P.MoltenVeinGold.hex.max}`, '#FF5A1F~#FFB326');
    t.equal('시설 청록 #00E5FF / 산업 노랑 #F2B705', `${P.RestorationCyan.hex.min}/${P.IndustrialYellow.hex.min}`, '#00E5FF/#F2B705');
    t.check('광맥 발광 1-C로 갈수록 강해짐', tileConfig.zoneVeinGlow.ZONE_1A < tileConfig.zoneVeinGlow.ZONE_1B && tileConfig.zoneVeinGlow.ZONE_1B < tileConfig.zoneVeinGlow.ZONE_1C);
    // 차가운 회색 안개 금지: 대기색은 R > G > B (따뜻한 색)
    const c = new THREE.Color(P.AtmosphereAmber.hex.max);
    t.check('대기색이 따뜻한 색 (R > G > B)', c.r > c.g && c.g > c.b);

    const gcfg = loadConsoleGuidanceConfig();
    t.equal('콘솔 표지 문구', gcfg.marker.text, '드론 출격 콘솔 [E]');
    t.near('표지 높이 = 콘솔 위 0.6m', gcfg.marker.heightAboveConsoleMeters, 0.6, 1e-12);
    t.equal('바닥 유도 띠 #00E5FF', gcfg.strip.color.toUpperCase(), '#00E5FF');
    const hc = loadBunkerHangarConfig();
    const start = gcfg.strip.waypoints[0];
    const end = gcfg.strip.waypoints[gcfg.strip.waypoints.length - 1];
    const sp = hc.layout.startPose.position;
    t.check('유도 띠 시작 = 스폰 발밑 (1.5m 이내)', Math.hypot(start[0] - sp[0], start[1] - sp[2]) <= 1.5, `${Math.hypot(start[0] - sp[0], start[1] - sp[2]).toFixed(2)}m`);
    const cons = hc.layout.console;
    const yaw = THREE.MathUtils.degToRad(cons.yawDeg);
    const stand = [cons.position[0] + Math.sin(yaw) * cons.standDistanceMeters, cons.position[2] + Math.cos(yaw) * cons.standDistanceMeters];
    t.check('유도 띠 끝 = 콘솔 조종석 (0.5m 이내)', Math.hypot(end[0] - stand[0], end[1] - stand[1]) <= 0.5, `${Math.hypot(end[0] - stand[0], end[1] - stand[1]).toFixed(2)}m`);
    // 스폰 시선 Yaw = 콘솔 방향 (atan2)
    const dx = cons.position[0] - sp[0];
    const dz = cons.position[2] - sp[2];
    const yawToConsole = THREE.MathUtils.radToDeg(Math.atan2(-dx, -dz));
    t.near('스폰 Yaw = atan2(콘솔 방향)', hc.layout.startPose.yawDeg, yawToConsole, 0.5);
    // 해머 출력 경고 라벨: 티어 2 요구 = Lv.4
    t.equal('파츠 티어 2 요구 → 해머 출력 Lv.4', chisel.tierEvolution.tier2UnlockPowerLevel, 4);
    t.check('타일 히트스톱 상한 0.06s 이하', TL.hitstopShatterSec <= 0.06 && TL.hitstopCrackSec <= TL.hitstopShatterSec);
  });
  return finishTest('cfg', '팔레트·콘솔 유도·라벨 설정 교차 검증', t);
}

export async function runOverhaulVerification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testTileCoverage(), testClimb(), testTileCleared(), testTimeline(), testJuice(), testAimAssist(), testConfigs()];
  return buildReport('대규모 개편: 지각 타일·일체형 해머·HUD·콘솔 유도 검증', tests, output);
}
```
