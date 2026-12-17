import * as THREE from 'three';
import { CrustPbrMaterialFactory } from '../../Render/Textures/CrustPbrMaterialFactory.ts';

/** 특수 돌 단서 코드 (셀 정보 텍스처 B.x). 셰이더와 필드가 같은 번호를 쓴다. */
export const TILE_CUE_CODE = { none: 0, scrap: 1, obsidianVein: 2, magmaVein: 3, sulfurSteam: 4 } as const;

/** 셀 데이터 텍스처 한 줄의 셀 수 (셀 번호 → texel 좌표). */
export const CELL_TEXTURE_WIDTH = 256;

export interface CrustTileUniforms {
  readonly uTime: { value: number };
}

/**
 * 돌별 데이터 텍스처 4장 (RGBA float, 돌 하나 = texel 하나).
 * - infoA: 중심 x, 중심 z, 바닥 y, 바깥 반경                (고정)
 * - infoB: 단서 코드, 명도 변조(0.93~1.06), 광맥 세기, 시드    (고정)
 * - state: 균열 단계(0~3, 부드럽게), 열압, 조준 하이라이트, 눌림 scaleY (동적)
 * - hit:   첫 타격점 로컬 x, z, 들썩임(3타), 보임 1/0          (동적)
 */
export class CrustCellTextures {
  readonly count: number;
  readonly height: number;
  readonly infoA: THREE.DataTexture;
  readonly infoB: THREE.DataTexture;
  readonly state: THREE.DataTexture;
  readonly hit: THREE.DataTexture;

  constructor(count: number) {
    this.count = count;
    this.height = Math.max(1, Math.ceil(count / CELL_TEXTURE_WIDTH));
    const make = (name: string) => {
      const t = new THREE.DataTexture(new Float32Array(CELL_TEXTURE_WIDTH * this.height * 4), CELL_TEXTURE_WIDTH, this.height, THREE.RGBAFormat, THREE.FloatType);
      t.name = name;
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    };
    this.infoA = make('CrustCellInfoA');
    this.infoB = make('CrustCellInfoB');
    this.state = make('CrustCellState');
    this.hit = make('CrustCellHit');
  }

  set(tex: THREE.DataTexture, cell: number, x: number, y: number, z: number, w: number): void {
    const d = tex.image.data as Float32Array;
    d[cell * 4] = x;
    d[cell * 4 + 1] = y;
    d[cell * 4 + 2] = z;
    d[cell * 4 + 3] = w;
  }

  get(tex: THREE.DataTexture, cell: number, out: THREE.Vector4): THREE.Vector4 {
    const d = tex.image.data as Float32Array;
    return out.set(d[cell * 4], d[cell * 4 + 1], d[cell * 4 + 2], d[cell * 4 + 3]);
  }

  dispose(): void {
    for (const t of [this.infoA, this.infoB, this.state, this.hit]) t.dispose();
  }
}

/**
 * 이미지 동기 화산 지각 돌 재질 (청크 병합 메시 공용).
 * - 윗면·베벨: 원본 텍스처 이미지 그대로 (돌 하나 = 이미지 속 그 돌), Sobel 노멀 1.2, 거칠기 0.82~0.96, 금속성 0.04.
 * - 옆면: 이미지 속 현무암 속살 영역을 어둡게 (틈새 아래 단면).
 * - 돌마다 명도 0.93~1.06 (반복 숨김).
 * - 4단계 파괴 (state.x = 균열 단계): 타격점에서 방사형 균열, 2~3타 균열 깊은 곳 희미한 #FF4500, 3타 들썩임.
 * - 조준: 그 돌의 베벨 테두리만 은은하게 밝아진다. 이음새 발광 없음.
 */
export function createCrustTileMaterial(textures: CrustCellTextures): { material: THREE.MeshStandardMaterial; uniforms: CrustTileUniforms } {
  // 원본 이미지가 어두운 편이라 따뜻한 태양·차가운 반구광 아래에서 드론·흙과 어울리게 약 1.8배 밝히고 살짝 차갑게 맞춘다
  const material = new THREE.MeshStandardMaterial({ name: 'VolcanicCrustStone' });
  material.color.setRGB(1.75, 1.76, 1.86);
  CrustPbrMaterialFactory.apply(material);
  const uniforms: CrustTileUniforms = { uTime: { value: 0 } };
  const extra = {
    uInfoA: { value: textures.infoA },
    uInfoB: { value: textures.infoB },
    uState: { value: textures.state },
    uHit: { value: textures.hit },
    uCrackHot: { value: new THREE.Color('#FF4500') },
    uSulfur: { value: new THREE.Color('#D4BE2A') },
    uRust: { value: new THREE.Color('#5E3A26') },
    uHighlightColor: { value: new THREE.Color('#FFD9B0') },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, extra);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute float aCell;
        attribute vec2 aLocal;
        uniform highp sampler2D uInfoA;
        uniform highp sampler2D uInfoB;
        uniform highp sampler2D uState;
        uniform highp sampler2D uHit;
        varying vec2 vLocal;
        varying float vHeight;
        varying float vRadial;
        flat varying vec4 vInfoB;
        flat varying vec4 vStateV;
        flat varying vec4 vHitV;
        flat varying float vRadius;
        ivec2 crustCellCoord(float id) { int i = int(id + 0.5); return ivec2(i % ${CELL_TEXTURE_WIDTH}, i / ${CELL_TEXTURE_WIDTH}); }`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        {
          ivec2 tc = crustCellCoord(aCell);
          vec4 iA = texelFetch(uInfoA, tc, 0);
          vec4 iB = texelFetch(uInfoB, tc, 0);
          vec4 st = texelFetch(uState, tc, 0);
          vec4 ht = texelFetch(uHit, tc, 0);
          vec2 local = position.xz - iA.xy;
          // 눌림: 흙 바닥(y = iA.z) 기준으로 그 돌만 납작해진다
          transformed.y -= max(0.0, transformed.y - iA.z) * (1.0 - st.w);
          // 3타 들썩임: 돌 전체가 불규칙하게 기울며 들린다
          float ca = iB.w * 6.2831853;
          vec2 tilt = vec2(cos(ca * 1.7 + 1.0), sin(ca * 1.7 + 1.0));
          transformed.y += ht.z * (0.012 + 0.014 * dot(local, tilt) / max(iA.w, 0.1)) * step(iA.z, transformed.y);
          if (ht.w < 0.5) transformed = vec3(iA.x, iA.z - 60.0, iA.y);
          vLocal = transformed.xz - iA.xy;
          vHeight = aLocal.y;
          vRadial = aLocal.x;
          vInfoB = iB;
          vStateV = st;
          vHitV = ht;
          vRadius = iA.w;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uTime;
        uniform vec3 uCrackHot;
        uniform vec3 uSulfur;
        uniform vec3 uRust;
        uniform vec3 uHighlightColor;
        varying vec2 vLocal;
        varying float vHeight;
        varying float vRadial;
        flat varying vec4 vInfoB;
        flat varying vec4 vStateV;
        flat varying vec4 vHitV;
        flat varying float vRadius;
        float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float cNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(cHash(i), cHash(i + vec2(1, 0)), f.x), mix(cHash(i + vec2(0, 1)), cHash(i + vec2(1, 1)), f.x), f.y);
        }
        // 타격점에서 뻗는 방사형 균열 (가지 굽이 + 단계별 길이·폭). x = 균열 어둠, y = 균열 깊은 곳(발광)
        vec2 crustCrack(vec2 p, vec2 hit, float stage, float R, float seed) {
          if (stage < 0.02) return vec2(0.0);
          vec2 d = p - hit;
          float r = length(d);
          float a = atan(d.y, d.x);
          float spokes = 4.0 + floor(fract(seed * 7.13) * 3.0);
          float wob = cNoise(vec2(r * 11.0, seed * 3.0)) * 0.8 + cNoise(vec2(r * 27.0, seed * 5.0 + 3.0)) * 0.35;
          float f = fract(a / 6.2831853 * spokes + seed + wob * 0.3);
          float lineDist = abs(f - 0.5) * 6.2831853 / spokes * max(r, 0.02);
          // 2단계부터 가지 균열 (주 균열 사이에서 갈라짐)
          float f2 = fract(a / 6.2831853 * spokes * 2.0 + seed * 1.7 + wob * 0.5);
          float branchDist = abs(f2 - 0.5) * 6.2831853 / (spokes * 2.0) * max(r, 0.02);
          float s1 = smoothstep(0.0, 1.0, stage);
          float s2 = smoothstep(1.0, 2.0, stage);
          float s3 = smoothstep(2.0, 3.0, stage);
          float reach = R * (0.45 * s1 + 0.6 * s2 + 0.35 * s3);
          float width = (0.0045 + 0.004 * s2 + 0.009 * s3) * (1.0 - 0.55 * clamp(r / max(reach, 1e-3), 0.0, 1.0));
          float fade = 1.0 - smoothstep(reach * 0.75, reach + 1e-4, r);
          float line = (1.0 - smoothstep(width * 0.45, width, lineDist)) * fade;
          float core = (1.0 - smoothstep(width * 0.12, width * 0.45, lineDist)) * fade;
          float branchFade = (1.0 - smoothstep(reach * 0.3, reach * 0.7, r)) * smoothstep(0.04, 0.09, r) * s2;
          float branch = (1.0 - smoothstep(width * 0.3, width * 0.7, branchDist)) * branchFade;
          float crush = (1.0 - smoothstep(0.0, 0.02 + 0.015 * stage, r)) * s1;
          return vec2(max(max(line, branch * 0.85), crush * 0.8), max(core, crush * 0.5));
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        {
          float seed = vInfoB.w * 31.0;
          float cue = vInfoB.x;
          float isTop = step(0.5, vHeight);
          vec3 c = diffuseColor.rgb * vInfoB.y;
          // 옆면(단면)은 어둡게, 아래로 갈수록 더
          c *= mix(0.42 + 0.22 * vHeight * 2.0, 1.0, isTop);
          if (cue > 0.5 && cue < 1.5) c = mix(c, uRust, smoothstep(0.55, 0.85, cNoise(vLocal * 6.0 + seed)) * 0.5 * isTop);
          if (cue > 1.5 && cue < 2.5) c *= 0.82;
          if (cue > 2.5 && cue < 3.5) c = mix(c, vec3(0.16, 0.07, 0.05), 0.22);
          if (cue > 3.5) c = mix(c, uSulfur * 0.5, (0.25 + 0.25 * cNoise(vLocal * 5.0 + seed)) * isTop);
          vec2 cr = crustCrack(vLocal, vHitV.xy, vStateV.x, vRadius, fract(seed));
          c *= 1.0 - cr.x * (0.78 * isTop + 0.3);
          diffuseColor.rgb = c;
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          float seed = vInfoB.w * 31.0;
          float isTop = step(0.5, vHeight);
          float stage = vStateV.x;
          vec2 cr = crustCrack(vLocal, vHitV.xy, stage, vRadius, fract(seed));
          float glow = smoothstep(1.0, 2.0, stage) * 0.3 + smoothstep(2.0, 3.0, stage) * (0.55 + 0.3 * sin(uTime * 9.0 + seed));
          totalEmissiveRadiance += uCrackHot * cr.y * glow * isTop;
          // 조준: 그 돌의 베벨 테두리만 은은하게
          float rim = smoothstep(0.9, 1.0, vRadial) * isTop;
          totalEmissiveRadiance += uHighlightColor * vStateV.z * rim * 0.1;
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.97, roughnessFactor, step(0.5, vHeight));');
  };
  material.customProgramCacheKey = () => 'volcanic-crust-stone-v3';
  return { material, uniforms };
}
