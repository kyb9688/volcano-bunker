import * as THREE from 'three';

/**
 * 화산 지각 이미지(lava_crust_albedo_clean.png)에서 만드는 PBR 세트.
 * - map: 마크를 지운 원본 알베도 (sRGB, 3.2m 패치 = UV 0~1, RepeatWrapping)
 * - normalMap: 알베도 휘도에 3×3 Sobel → 접선 공간 법선 (CanvasTexture, LinearSRGB, normalScale 1.2)
 * - roughnessMap(G): 틈새 0.96, 돌 윗면 0.82~0.90 (휘도가 밝을수록 살짝 매끈)
 * 이미지는 브라우저에서 한 번만 읽고, 노멀·거칠기는 읽은 뒤 1024²로 계산해 채운다 (그 전엔 평평한 기본값).
 */
export interface CrustPbrSet {
  readonly map: THREE.Texture;
  readonly normalMap: THREE.CanvasTexture;
  readonly roughnessMap: THREE.CanvasTexture;
  /** 이미지·파생 맵이 모두 준비되면 풀린다. */
  readonly ready: Promise<void>;
}

const DERIVED_SIZE = 1024;
const SOBEL_STRENGTH = 1.6;
export const CRUST_NORMAL_SCALE = 1.2;
const ROUGH_GAP = 0.96;
const ROUGH_TOP_MIN = 0.82;
const ROUGH_TOP_MAX = 0.9;

export class CrustPbrMaterialFactory {
  private static set: CrustPbrSet | null = null;
  private static anisotropy = 8;

  static albedoUrl(): string {
    const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    return `${base}textures/lava_crust_albedo_clean.png`;
  }

  static configure(renderer: THREE.WebGLRenderer): void {
    CrustPbrMaterialFactory.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const s = CrustPbrMaterialFactory.set;
    if (s) for (const t of [s.map, s.normalMap, s.roughnessMap]) t.anisotropy = CrustPbrMaterialFactory.anisotropy;
  }

  static get(): CrustPbrSet {
    if (CrustPbrMaterialFactory.set) return CrustPbrMaterialFactory.set;
    if (typeof document === 'undefined') {
      // 브라우저 밖(자동 검증기): 이미지 없이 1×1 기본 텍스처
      const flat = (r: number, g: number, b: number) => new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
      const stub = { map: flat(90, 70, 60), normalMap: flat(128, 128, 255), roughnessMap: flat(255, 224, 0), ready: Promise.resolve() };
      CrustPbrMaterialFactory.set = stub as unknown as CrustPbrSet;
      return CrustPbrMaterialFactory.set;
    }
    const normalCanvas = makeCanvas([128, 128, 255]);
    const roughCanvas = makeCanvas([0, Math.round(0.88 * 255), 0]);
    const normalMap = new THREE.CanvasTexture(normalCanvas);
    const roughnessMap = new THREE.CanvasTexture(roughCanvas);
    normalMap.colorSpace = THREE.LinearSRGBColorSpace;
    roughnessMap.colorSpace = THREE.NoColorSpace;
    let resolveReady: () => void = () => {};
    const ready = new Promise<void>((r) => (resolveReady = r));
    const map = new THREE.TextureLoader().load(CrustPbrMaterialFactory.albedoUrl(), (tex) => {
      deriveMaps(tex.image as HTMLImageElement, normalCanvas, roughCanvas);
      normalMap.needsUpdate = true;
      roughnessMap.needsUpdate = true;
      resolveReady();
    });
    map.colorSpace = THREE.SRGBColorSpace;
    for (const t of [map, normalMap, roughnessMap]) {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = CrustPbrMaterialFactory.anisotropy;
    }
    CrustPbrMaterialFactory.set = { map, normalMap, roughnessMap, ready };
    return CrustPbrMaterialFactory.set;
  }

  /** 이미지 PBR 세트를 표준 재질에 연결 (금속성 0.04, 거칠기는 맵 × 1). */
  static apply(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    const s = CrustPbrMaterialFactory.get();
    material.map = s.map;
    material.normalMap = s.normalMap;
    material.normalScale.set(CRUST_NORMAL_SCALE, CRUST_NORMAL_SCALE);
    material.roughnessMap = s.roughnessMap;
    material.roughness = 1;
    material.metalness = 0.04;
    material.needsUpdate = true;
    return material;
  }
}

export interface ShardCrackMaterialParams {
  /** 잔열 색 (#FF4500). */
  readonly glowColor: string;
  /** 잔열 시작·최대 단계 계수 (0.4, 0.9): glow = s < start ? 0 : smoothstep(start, full, s). */
  readonly glowStartFactor: number;
  readonly glowFullFactor: number;
}

/**
 * 하위 조각(Sub-Shard) 재질: 돌 재질과 같은 이미지 PBR + onBeforeCompile로 표면 자체를 파는 10단계 균열.
 * - aDamage = s (0 ~ 1, 0.1 단위): 타격점(aHitPointLocal) 중심 방사형·지그재그 균열 거리장의 길이·폭·가지 수·파임 깊이가 s로 커진다.
 * - Normal Perturbation: 균열 깊이장의 기울기로 법선을 균열 중심 쪽으로 꺾어, 태양광이 깨진 모서리에 실제 하이라이트·음영을 만든다 (데칼 없음).
 * - 잔열: s < glowStart(stage 1~3)는 어두운 파임(AO)만, 그 위로 smoothstep(glowStart, glowFull, s)만큼 균열 가장 깊은 바닥선과
 *   벌어진 절단면 아래쪽에서만 #FF4500이 올라온다.
 * 돌 재질(CrustTileMaterial)과 같은 밝기·명도 변조·단서 색을 써서 통합 돌 ↔ 조각 스왑이 티 나지 않는다.
 */
export function createShardCrackMaterial(p: ShardCrackMaterialParams): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ name: 'VolcanicCrustShard' });
  material.color.setRGB(1.75, 1.76, 1.86);
  CrustPbrMaterialFactory.apply(material);
  const uniforms = {
    uGlowColor: { value: new THREE.Color(p.glowColor) },
    uGlowStart: { value: p.glowStartFactor },
    uGlowFull: { value: p.glowFullFactor },
    uSulfur: { value: new THREE.Color('#D4BE2A') },
    uRust: { value: new THREE.Color('#5E3A26') },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute float aDamage;
        attribute vec2 aHitPointLocal;
        attribute vec4 aStone;
        attribute vec3 aFace;
        varying vec2 vShardLocal;
        varying vec3 vFace;
        flat varying float vDamage;
        flat varying vec2 vHitLocal;
        flat varying vec4 vStone;`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vShardLocal = position.xz;
        vFace = aFace;
        vDamage = aDamage;
        vHitLocal = aHitPointLocal;
        vStone = aStone;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform vec3 uGlowColor;
        uniform float uGlowStart;
        uniform float uGlowFull;
        uniform vec3 uSulfur;
        uniform vec3 uRust;
        varying vec2 vShardLocal;
        varying vec3 vFace;
        flat varying float vDamage;
        flat varying vec2 vHitLocal;
        flat varying vec4 vStone;
        float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float sNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y);
        }
        // 균열 깊이장 (0 = 멀쩡, 1 = 가장 깊은 바닥선). s = 정규화 단계, R = 돌 반경
        // 주 균열 수 3 → 7, 길이 0.3R → 1.25R, 폭 2 → 11mm, 가지(s ≥ 0.2부터)·타격점 파임이 s로 커진다
        float crackDepth(vec2 p, vec2 hit, float s, float R, float seed) {
          if (s < 0.05) return 0.0;
          vec2 d = p - hit;
          float r = length(d);
          float a = atan(d.y, d.x);
          float spokes = 3.0 + floor(s * 4.0 + fract(seed * 7.13) * 0.99);
          float zig = (sNoise(vec2(r * 38.0, seed * 3.0)) - 0.5) * 0.55 + (sNoise(vec2(r * 95.0, seed * 5.0 + 3.0)) - 0.5) * 0.25;
          float f = fract(a / 6.2831853 * spokes + seed + zig * 0.5);
          float lineDist = abs(f - 0.5) * 6.2831853 / spokes * max(r, 0.015);
          float reach = R * (0.3 + 0.95 * s);
          float along = clamp(r / reach, 0.0, 1.0);
          float width = (0.002 + 0.009 * s) * (1.0 - 0.6 * along);
          float fade = 1.0 - smoothstep(0.7, 1.0, along);
          float main = (1.0 - smoothstep(0.0, width, lineDist)) * fade;
          float bs = smoothstep(0.15, 0.6, s);
          float f2 = fract(a / 6.2831853 * spokes * 2.0 + seed * 1.7 + zig * 0.8);
          float branchDist = abs(f2 - 0.5) * 6.2831853 / (spokes * 2.0) * max(r, 0.015);
          float branchFade = (1.0 - smoothstep(0.35, 0.75, along)) * smoothstep(0.03, 0.08, r) * bs;
          float branch = (1.0 - smoothstep(0.0, width * 0.7, branchDist)) * branchFade;
          float pit = (1.0 - smoothstep(0.0, 0.01 + 0.03 * s, r)) * smoothstep(0.05, 0.25, s);
          return max(max(main, branch * 0.75), pit * 0.85);
        }
        float residualGlow(float s) { return s < uGlowStart ? 0.0 : smoothstep(uGlowStart, uGlowFull, s); }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        float shardSeed = fract(vStone.y * 31.0);
        float shardTop = vFace.x;
        float shardDepth = crackDepth(vShardLocal, vHitLocal, vDamage, vStone.x, shardSeed) * shardTop;
        {
          float cue = vStone.w;
          vec3 c = diffuseColor.rgb * vStone.z;
          // 옆면·절단면(쪼개진 단면)은 어둡게, 아래로 갈수록 더 (돌 재질과 같은 식)
          c *= mix(0.42 + 0.44 * vFace.z * 0.45, 1.0, shardTop);
          if (cue > 0.5 && cue < 1.5) c = mix(c, uRust, smoothstep(0.55, 0.85, sNoise(vShardLocal * 6.0 + shardSeed * 31.0)) * 0.5 * shardTop);
          if (cue > 1.5 && cue < 2.5) c *= 0.82;
          if (cue > 2.5 && cue < 3.5) c = mix(c, vec3(0.16, 0.07, 0.05), 0.22);
          if (cue > 3.5) c = mix(c, uSulfur * 0.5, (0.25 + 0.25 * sNoise(vShardLocal * 5.0 + shardSeed * 31.0)) * shardTop);
          // 균열 파임: 깊을수록 어두운 암석 그늘 (AO)
          c *= 1.0 - shardDepth * (0.55 + 0.3 * vDamage);
          diffuseColor.rgb = c;
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
        if (vDamage > 0.05 && shardTop > 0.5) {
          // 깊이장 기울기 → 높이장 y = −depth·k 의 법선 (∂depth/∂x·k, 1, ∂depth/∂z·k): 균열 벽이 중심 쪽으로 꺾인다
          float e = 0.0025;
          float dx = crackDepth(vShardLocal + vec2(e, 0.0), vHitLocal, vDamage, vStone.x, shardSeed) - crackDepth(vShardLocal - vec2(e, 0.0), vHitLocal, vDamage, vStone.x, shardSeed);
          float dz = crackDepth(vShardLocal + vec2(0.0, e), vHitLocal, vDamage, vStone.x, shardSeed) - crackDepth(vShardLocal - vec2(0.0, e), vHitLocal, vDamage, vStone.x, shardSeed);
          float k = (0.004 + 0.006 * vDamage) / (2.0 * e);
          vec3 bend = (viewMatrix * vec4(dx * k, 0.0, dz * k, 0.0)).xyz;
          normal = normalize(normal + bend);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          float glow = residualGlow(vDamage);
          // 균열 가장 깊은 바닥선만 (얕은 가장자리는 어둡게 남는다)
          float core = smoothstep(0.72, 1.0, shardDepth);
          totalEmissiveRadiance += uGlowColor * core * glow * 1.8;
          // 벌어진 3D 틈새 바닥: 절단면 아래쪽에서만
          float gapFloor = vFace.y * (1.0 - smoothstep(0.15, 0.55, vFace.z));
          totalEmissiveRadiance += uGlowColor * gapFloor * glow * 1.4;
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.97, roughnessFactor, step(0.5, vFace.x));');
  };
  material.customProgramCacheKey = () => 'volcanic-crust-shard-v1';
  return material;
}

function makeCanvas(fill: readonly [number, number, number]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = DERIVED_SIZE;
  c.height = DERIVED_SIZE;
  const g = c.getContext('2d')!;
  g.fillStyle = `rgb(${fill[0]},${fill[1]},${fill[2]})`;
  g.fillRect(0, 0, DERIVED_SIZE, DERIVED_SIZE);
  return c;
}

/** 알베도 → 휘도 → (Sobel 노멀, 틈새/윗면 거칠기). 심리스라 가장자리는 감싸서 읽는다. */
function deriveMaps(image: HTMLImageElement, normalCanvas: HTMLCanvasElement, roughCanvas: HTMLCanvasElement): void {
  const N = DERIVED_SIZE;
  const src = document.createElement('canvas');
  src.width = N;
  src.height = N;
  const sg = src.getContext('2d', { willReadFrequently: true })!;
  sg.drawImage(image, 0, 0, N, N);
  const px = sg.getImageData(0, 0, N, N).data;
  const lum = new Float32Array(N * N);
  const red = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const r = px[i * 4] / 255;
    const g = px[i * 4 + 1] / 255;
    const b = px[i * 4 + 2] / 255;
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    red[i] = r - (g + b) * 0.5;
  }
  const w = (v: number) => ((v % N) + N) % N;
  // 국소 평균 휘도 (상자 블러 두 번, 반경 20px) → 틈새 정도
  const blur = (a: Float32Array, r: number): Float32Array => {
    const t = new Float32Array(N * N);
    const o = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += a[y * N + w(k)];
      for (let x = 0; x < N; x++) {
        t[y * N + x] = s / (2 * r + 1);
        s += a[y * N + w(x + r + 1)] - a[y * N + w(x - r)];
      }
    }
    for (let x = 0; x < N; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += t[w(k) * N + x];
      for (let y = 0; y < N; y++) {
        o[y * N + x] = s / (2 * r + 1);
        s += t[w(y + r + 1) * N + x] - t[w(y - r) * N + x];
      }
    }
    return o;
  };
  const mean = blur(blur(lum, 20), 20);
  // 높이 = 휘도 + 틈새는 깊게
  const height = new Float32Array(N * N);
  const gap = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const dark = Math.max(0, (mean[i] - lum[i]) / Math.max(0.02, mean[i]));
    gap[i] = Math.min(1, Math.max(0, (dark - 0.12) / 0.25) + Math.max(0, red[i] - 0.06) * 4);
    height[i] = lum[i] - gap[i] * 0.12;
  }
  const nImg = normalCanvas.getContext('2d')!.createImageData(N, N);
  const rImg = roughCanvas.getContext('2d')!.createImageData(N, N);
  const nd = nImg.data;
  const rd = rImg.data;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const h = (dx: number, dy: number) => height[w(y + dy) * N + w(x + dx)];
      const gx = h(1, -1) + 2 * h(1, 0) + h(1, 1) - h(-1, -1) - 2 * h(-1, 0) - h(-1, 1);
      const gy = h(-1, 1) + 2 * h(0, 1) + h(1, 1) - h(-1, -1) - 2 * h(0, -1) - h(1, -1);
      // 접선 공간: +x = +u, +y = +v (이미지 행이 줄어드는 쪽)
      let nx = -gx * SOBEL_STRENGTH;
      let ny = gy * SOBEL_STRENGTH;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = y * N + x;
      nd[i * 4] = Math.round((nx * 0.5 + 0.5) * 255);
      nd[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nd[i * 4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nd[i * 4 + 3] = 255;
      const top = ROUGH_TOP_MAX - (ROUGH_TOP_MAX - ROUGH_TOP_MIN) * Math.min(1, Math.max(0, (lum[i] - mean[i]) / 0.08 + 0.5));
      const rough = top + (ROUGH_GAP - top) * gap[i];
      rd[i * 4] = 255;
      rd[i * 4 + 1] = Math.round(rough * 255);
      rd[i * 4 + 2] = 0;
      rd[i * 4 + 3] = 255;
    }
  }
  normalCanvas.getContext('2d')!.putImageData(nImg, 0, 0);
  roughCanvas.getContext('2d')!.putImageData(rImg, 0, 0);
}
