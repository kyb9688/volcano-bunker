import * as THREE from 'three';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

/**
 * 균열 셰이더 머티리얼. MeshStandardMaterial에 절차적 보로노이 균열 마스크를 덧붙인다.
 * - uCrack 0 → 1: 타격점에서 균열이 퍼지는 반경 (Stage 1 ≈ 0.5 국소, Stage 2 = 1 전체)
 * - uHeat: 균열 틈 붉은 주황(#FF4D1A) 열압 발광 세기 (Stage 2에서 2배)
 * - uHighlight: 조준됨 표시 (균열 발광 상승 + 청록 테두리)
 * 텍스처 없이 셰이더로만 그리므로 노드마다 균열 모양이 달라도(uSeed) 추가 메모리가 없다.
 */
export interface CrackUniforms {
  readonly uCrack: { value: number };
  readonly uHeat: { value: number };
  readonly uHighlight: { value: number };
  readonly uHitLocal: { value: THREE.Vector3 };
  readonly uSeed: { value: number };
  readonly uCellScale: { value: number };
  readonly uCrackReach: { value: number };
  readonly uCrackColor: { value: THREE.Color };
  readonly uRimColor: { value: THREE.Color };
  readonly uTime: { value: number };
  readonly uGrain: { value: number };
}

export interface CrackMaterialOptions {
  readonly color: THREE.ColorRepresentation;
  readonly roughness: number;
  readonly metalness: number;
  readonly flatShading?: boolean;
  /** 노드 크기(m). 균열 칸 크기·퍼짐 반경의 기준. */
  readonly sizeMeters: number;
  readonly seed: number;
  /** 무손상 표면의 어두운 결 세기 (0~1). */
  readonly grain?: number;
}

const CRACK_GLSL_HEAD = /* glsl */ `
uniform float uCrack;
uniform float uHeat;
uniform float uHighlight;
uniform vec3 uHitLocal;
uniform float uSeed;
uniform float uCellScale;
uniform float uCrackReach;
uniform vec3 uCrackColor;
uniform vec3 uRimColor;
uniform float uTime;
uniform float uGrain;
varying vec3 vCrackPos;

vec3 crackHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973) + uSeed);
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

// 보로노이 경계까지 거리 (작을수록 균열선 위)
float crackVoronoiEdge(vec3 x) {
  vec3 n = floor(x);
  vec3 f = fract(x);
  vec3 mr = vec3(0.0);
  vec3 mg = vec3(0.0);
  float md = 8.0;
  for (int k = -1; k <= 1; k++)
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec3 g = vec3(float(i), float(j), float(k));
    vec3 r = g + crackHash(n + g) - f;
    float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  md = 8.0;
  for (int k = -1; k <= 1; k++)
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec3 g = mg + vec3(float(i), float(j), float(k));
    vec3 r = g + crackHash(n + g) - f;
    if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  return md;
}
`;

export function createCrackMaterial(options: CrackMaterialOptions): { material: THREE.MeshStandardMaterial; uniforms: CrackUniforms } {
  const material = new THREE.MeshStandardMaterial({
    color: options.color,
    roughness: options.roughness,
    metalness: options.metalness,
    flatShading: options.flatShading ?? false,
  });
  const uniforms: CrackUniforms = {
    uCrack: { value: 0 },
    uHeat: { value: 0 },
    uHighlight: { value: 0 },
    uHitLocal: { value: new THREE.Vector3(0, options.sizeMeters * 0.5, options.sizeMeters * 0.5) },
    uSeed: { value: options.seed % 97 },
    uCellScale: { value: 7.5 / Math.max(0.1, options.sizeMeters) },
    uCrackReach: { value: options.sizeMeters * 1.6 },
    uCrackColor: { value: new THREE.Color(VolcanicPaletteTokens.HeatDangerOrange.hex.min) },
    uRimColor: { value: new THREE.Color(VolcanicPaletteTokens.RestorationCyan.hex.min) },
    uTime: { value: 0 },
    uGrain: { value: options.grain ?? 0.14 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCrackPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrackPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CRACK_GLSL_HEAD}`)
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          // 무손상 표면의 미세한 어두운 결
          float grainEdge = crackVoronoiEdge(vCrackPos * uCellScale * 0.55 + 11.0);
          diffuseColor.rgb *= mix(1.0 - uGrain, 1.0, smoothstep(0.0, 0.06, grainEdge));

          // 타격점에서 퍼지는 균열
          float dHit = length(vCrackPos - uHitLocal);
          // Stage 1: 타격점 주변 국소 방사 균열 / Stage 2(uCrack→1): 노드 전체로 번짐
          float reach = uCrack * uCrackReach + smoothstep(0.7, 1.0, uCrack) * uCrackReach * 4.0;
          float region = 1.0 - smoothstep(reach * 0.65, reach + 1e-4, dHit);
          float edge = crackVoronoiEdge(vCrackPos * uCellScale);
          float width = mix(0.025, 0.075, clamp(uCrack, 0.0, 1.0));
          float lines = 1.0 - smoothstep(width * 0.35, width, edge);
          float mask = lines * region * step(0.001, uCrack);
          float flicker = 0.85 + 0.15 * sin(uTime * 7.0 + dHit * 23.0);
          diffuseColor.rgb *= 1.0 - mask * 0.72;
          totalEmissiveRadiance += uCrackColor * mask * uHeat * flicker * (1.0 + uHighlight * 0.4);

          // 조준 테두리 (청록 림)
          vec3 viewDir = normalize(vViewPosition);
          float rim = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += uRimColor * rim * uHighlight * 0.35;
        }`,
      );
  };
  material.customProgramCacheKey = () => 'volcanic-crack-v1';
  return { material, uniforms };
}
