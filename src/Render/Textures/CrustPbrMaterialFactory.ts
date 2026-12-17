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
