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
