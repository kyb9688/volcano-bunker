import * as THREE from 'three';

/**
 * 수정사항 #2: 외부 이미지 없이 만드는 PBR 텍스처 (ProceduralPbrTextureFactory).
 * 초기화 때 512×512 오프스크린 픽셀 버퍼에 높이장(Height)을 그리고, 거기서
 *   - Albedo(색, sRGB)
 *   - Sobel 노멀 맵 (높이장의 가로·세로 기울기 → 접선 공간 법선)
 *   - ORM 맵 (R = 틈새 가림(AO), G = 거칠기(Roughness), B = 금속성(Metalness))
 * 세 장을 만든다. 모든 노이즈는 주기(period)를 맞춘 격자 노이즈라 이음매 없이 반복(RepeatWrapping)된다.
 * 같은 종류는 한 번만 만들고 캐시해서 나눠 쓴다 (지형·암석·토양·금속이 같은 텍스처를 재사용).
 *
 * 종류:
 *  - basalt: 다공성 현무암 (다중 옥타브 FBM + 화산 기포 구멍 + 틈새 밝은 화산재 먼지 끼임)
 *  - soil: 비옥한 화산토 (#3B2B22 ~ #523B2D, 잔자갈·모래 알갱이)
 *  - metal: 풍화된 산업 금속 (패널 이음새, 긁힘, 그을음, 녹 자국)
 *  - concrete: 풍화된 콘크리트 (얼룩, 골재 반점, 잔금)
 *  - rust: 녹슨 철 (산화 적갈 + 그을린 강철 얼룩)
 *  - panel: 클린 화이트 SF 연구소 벽·천장 패널 (이음새 홈, 모서리 볼트, 미세 도장 결)
 *  - floor: 밝은 세라믹·콘크리트 바닥 타일 (가는 줄눈, 미세 스커프·먼지 결)
 */
export type PbrTextureKind = 'basalt' | 'soil' | 'metal' | 'concrete' | 'rust' | 'panel' | 'floor';

export interface PbrTextureSet {
  readonly kind: PbrTextureKind;
  readonly map: THREE.DataTexture;
  readonly normalMap: THREE.DataTexture;
  /** R = AO, G = Roughness, B = Metalness (aoMap·roughnessMap·metalnessMap에 같은 텍스처를 쓴다). */
  readonly ormMap: THREE.DataTexture;
}

const SIZE = 512;

export class ProceduralPbrTextureFactory {
  private static readonly cache = new Map<PbrTextureKind, PbrTextureSet>();
  private static anisotropy = 8;

  /** 렌더러의 최대 이방성 필터링 값으로 맞춘다 (먼 바닥이 뭉개지지 않게). */
  static configure(renderer: THREE.WebGLRenderer): void {
    ProceduralPbrTextureFactory.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    for (const set of ProceduralPbrTextureFactory.cache.values()) {
      for (const t of [set.map, set.normalMap, set.ormMap]) {
        t.anisotropy = ProceduralPbrTextureFactory.anisotropy;
        t.needsUpdate = true;
      }
    }
  }

  static get(kind: PbrTextureKind): PbrTextureSet {
    let set = ProceduralPbrTextureFactory.cache.get(kind);
    if (!set) {
      set = generate(kind);
      ProceduralPbrTextureFactory.cache.set(kind, set);
    }
    return set;
  }

  /** 텍스처 세트를 표준 재질에 연결한다 (반복 횟수는 UV 쪽에서 정한다). */
  static apply(material: THREE.MeshStandardMaterial, kind: PbrTextureKind, normalStrength = 1): THREE.MeshStandardMaterial {
    const set = ProceduralPbrTextureFactory.get(kind);
    material.map = set.map;
    material.normalMap = set.normalMap;
    material.normalScale.set(normalStrength, normalStrength);
    material.roughnessMap = set.ormMap;
    material.metalnessMap = set.ormMap;
    material.aoMap = set.ormMap;
    material.aoMapIntensity = 0.85;
    material.needsUpdate = true;
    return material;
  }
}

// ───────────── 생성 ─────────────

function generate(kind: PbrTextureKind): PbrTextureSet {
  const seedBase = { basalt: 11, soil: 23, metal: 37, concrete: 53, rust: 71, panel: 89, floor: 101 }[kind];
  const rng = mulberry(seedBase * 7919);
  const height = new Float32Array(SIZE * SIZE);
  const albedo = new Uint8Array(SIZE * SIZE * 4);
  const orm = new Uint8Array(SIZE * SIZE * 4);
  const noise = new PeriodicNoise(seedBase);

  switch (kind) {
    case 'basalt':
      paintBasalt(height, albedo, orm, noise, rng);
      break;
    case 'soil':
      paintSoil(height, albedo, orm, noise, rng);
      break;
    case 'metal':
      paintMetal(height, albedo, orm, noise, rng, false);
      break;
    case 'rust':
      paintMetal(height, albedo, orm, noise, rng, true);
      break;
    case 'concrete':
      paintConcrete(height, albedo, orm, noise, rng);
      break;
    case 'panel':
      paintPanel(height, albedo, orm, noise, rng);
      break;
    case 'floor':
      paintFloor(height, albedo, orm, noise, rng);
      break;
  }

  const normalStrength = { basalt: 5.5, soil: 4.0, metal: 2.2, concrete: 3.0, rust: 3.2, panel: 2.8, floor: 2.6 }[kind];
  const normal = sobelNormal(height, normalStrength);
  const map = toTexture(albedo, true, `${kind}_albedo`);
  const normalMap = toTexture(normal, false, `${kind}_normal`);
  const ormMap = toTexture(orm, false, `${kind}_orm`);
  return { kind, map, normalMap, ormMap };
}

function toTexture(data: Uint8Array, srgb: boolean, name: string): THREE.DataTexture {
  const t = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.name = name;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

/** 다공성 현무암: 거친 FBM 표면 + 기포 구멍(Vesicles) + 오목한 틈에 낀 밝은 화산재 먼지. */
function paintBasalt(h: Float32Array, albedo: Uint8Array, orm: Uint8Array, n: PeriodicNoise, rng: () => number): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const base = n.fbm(u, v, 4, 6, 0.52);
      const ridge = 1 - Math.abs(n.fbm(u + 0.31, v + 0.77, 8, 4, 0.5) * 2 - 1);
      h[y * SIZE + x] = base * 0.75 + ridge * ridge * 0.25 + n.fbm(u, v, 64, 2, 0.5) * 0.08;
    }
  }
  // 기포 구멍: 작고 둥근 함몰 (가장자리는 살짝 솟음)
  const holes = 1100;
  for (let i = 0; i < holes; i++) {
    const cx = rng() * SIZE;
    const cy = rng() * SIZE;
    const r = 1.2 + Math.pow(rng(), 2.2) * 6.5;
    stampWrapped(cx, cy, r * 1.5, (px, py, d) => {
      const k = d / r;
      const i2 = py * SIZE + px;
      if (k < 1) h[i2] -= (1 - k * k) * 0.22 * Math.min(1, r / 3);
      else if (k < 1.5) h[i2] += (1.5 - k) * 0.02;
    });
  }
  const [lo, hi] = range(h);
  const ash: Rgb = [0.42, 0.37, 0.33];
  for (let i = 0; i < SIZE * SIZE; i++) {
    const t = (h[i] - lo) / (hi - lo);
    const x = i % SIZE;
    const y = (i / SIZE) | 0;
    const tint = n.fbm(x / SIZE + 0.5, y / SIZE + 0.2, 3, 3, 0.5);
    // 숯빛 ~ 암갈색 바탕
    let c: Rgb = mix([0.07, 0.058, 0.052], [0.16, 0.128, 0.11], clamp01(t * 1.2 - 0.1));
    c = mix(c, [0.13, 0.085, 0.07], tint * 0.35);
    // 오목한 곳(낮은 높이)에 낀 밝은 화산재 먼지
    const cavity = clamp01((0.38 - t) / 0.2);
    const dust = cavity * (0.45 + 0.55 * n.fbm(x / SIZE, y / SIZE, 16, 3, 0.5));
    c = mix(c, ash, dust * 0.55);
    // 가장 깊은 기포 바닥은 다시 어둡게
    c = mul(c, 1 - clamp01((0.16 - t) / 0.16) * 0.6);
    writeRgb(albedo, i, c);
    const ao = 0.55 + 0.45 * clamp01(t * 1.6);
    const rough = clamp01(0.86 + dust * 0.1 - clamp01(t - 0.75) * 0.25);
    writeOrm(orm, i, ao, rough, 0.04);
  }
}

/** 화산토: 어두운 비옥 토양 바탕 + 잔자갈 + 모래 알갱이 + 미세 굴곡. */
function paintSoil(h: Float32Array, albedo: Uint8Array, orm: Uint8Array, n: PeriodicNoise, rng: () => number): void {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      h[y * SIZE + x] = n.fbm(u, v, 6, 5, 0.55) * 0.5 + n.fbm(u, v, 48, 2, 0.5) * 0.12;
    }
  }
  const pebbleShade = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < 1600; i++) {
    const cx = rng() * SIZE;
    const cy = rng() * SIZE;
    const r = 0.8 + Math.pow(rng(), 3) * 4.8;
    const shade = rng() * 2 - 1;
    stampWrapped(cx, cy, r, (px, py, d) => {
      const k = d / r;
      const i2 = py * SIZE + px;
      const dome = Math.sqrt(Math.max(0, 1 - k * k));
      h[i2] += dome * 0.18 * Math.min(1, r / 2.5);
      pebbleShade[i2] = shade * dome;
    });
  }
  const [lo, hi] = range(h);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const t = (h[i] - lo) / (hi - lo);
    const x = i % SIZE;
    const y = (i / SIZE) | 0;
    const speck = hash2(x, y) * 2 - 1;
    // #3B2B22 ~ #523B2D
    let c: Rgb = mix([0.231, 0.169, 0.133], [0.322, 0.231, 0.176], clamp01(n.fbm(x / SIZE + 0.3, y / SIZE, 5, 3, 0.5) * 1.2 - 0.1));
    c = mul(c, 0.86 + t * 0.26 + speck * 0.07);
    const ps = pebbleShade[i];
    if (ps !== 0) c = ps > 0 ? mix(c, [0.36, 0.31, 0.27], ps * 0.6) : mix(c, [0.1, 0.08, 0.07], -ps * 0.7);
    writeRgb(albedo, i, c);
    writeOrm(orm, i, 0.6 + 0.4 * t, 0.94 - Math.max(0, ps) * 0.1, 0.0);
  }
}

/** 풍화된 산업 금속(또는 녹슨 철): 패널 이음새 + 긁힘 + 그을음 + 이음새 아래로 흐른 녹. */
function paintMetal(h: Float32Array, albedo: Uint8Array, orm: Uint8Array, n: PeriodicNoise, rng: () => number, rusty: boolean): void {
  const panel = 128;
  const scratch = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < (rusty ? 160 : 420); i++) {
    let x = rng() * SIZE;
    let y = rng() * SIZE;
    const a = rng() * Math.PI;
    const len = 8 + rng() * 60;
    for (let s = 0; s < len; s++) {
      const px = ((Math.round(x) % SIZE) + SIZE) % SIZE;
      const py = ((Math.round(y) % SIZE) + SIZE) % SIZE;
      scratch[py * SIZE + px] = Math.max(scratch[py * SIZE + px], 0.5 + rng() * 0.5);
      x += Math.cos(a);
      y += Math.sin(a);
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const u = x / SIZE;
      const v = y / SIZE;
      const sx = Math.min(x % panel, panel - (x % panel));
      const sy = Math.min(y % panel, panel - (y % panel));
      const seam = Math.min(sx, sy) < 2 ? 1 : 0;
      const rivet = (Math.hypot((x % 32) - 16, sy - 6) < 2.2 && sy < 9) || (Math.hypot(sx - 6, (y % 32) - 16) < 2.2 && sx < 9);
      const dent = n.fbm(u, v, 4, 3, 0.5);
      h[i] = dent * 0.25 - seam * 0.35 + (rivet ? 0.3 : 0) - scratch[i] * 0.06 + n.fbm(u, v, 64, 2, 0.5) * 0.03;
      // 녹: 이음새 바로 아래로 길게 흘러내린 얼룩 + FBM 반점
      const below = (y % panel) / panel;
      const streak = Math.max(0, n.fbm(u * 1.0, 0.3, 32, 2, 0.5) - 0.45) * 2 * Math.exp(-below * 4);
      const rustAmt = clamp01((rusty ? 0.55 : 0.0) + (n.fbm(u + 0.4, v + 0.1, 6, 4, 0.55) - (rusty ? 0.35 : 0.62)) * 2.4 + streak * (rusty ? 0.6 : 0.9));
      const soot = clamp01((n.fbm(u + 0.9, v + 0.6, 3, 4, 0.5) - 0.5) * 2.6);
      const steel: Rgb = rusty ? [0.24, 0.23, 0.22] : [0.42, 0.43, 0.44];
      let c: Rgb = mul(steel, 0.85 + dent * 0.3);
      c = mix(c, [0.36, 0.15, 0.07], rustAmt * 0.92);
      c = mix(c, [0.03, 0.028, 0.026], soot * 0.72);
      c = mix(c, [0.7, 0.71, 0.72], scratch[i] * (1 - rustAmt) * 0.55);
      if (seam) c = mul(c, 0.45);
      writeRgb(albedo, i, c);
      const metal = clamp01((1 - rustAmt) * (1 - soot * 0.7)) * 0.9 + 0.05;
      const rough = clamp01(0.42 + rustAmt * 0.45 + soot * 0.35 - scratch[i] * 0.2);
      writeOrm(orm, i, seam ? 0.55 : 1, rough, metal);
    }
  }
}

/** 풍화 콘크리트: 회색 바탕 + 물·그을음 얼룩 + 골재 반점 + 잔금. */
function paintConcrete(h: Float32Array, albedo: Uint8Array, orm: Uint8Array, n: PeriodicNoise, rng: () => number): void {
  const crack = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < 14; i++) {
    let x = rng() * SIZE;
    let y = rng() * SIZE;
    let a = rng() * Math.PI * 2;
    const len = 60 + rng() * 200;
    for (let s = 0; s < len; s++) {
      a += (rng() - 0.5) * 0.5;
      x += Math.cos(a);
      y += Math.sin(a);
      const px = ((Math.round(x) % SIZE) + SIZE) % SIZE;
      const py = ((Math.round(y) % SIZE) + SIZE) % SIZE;
      crack[py * SIZE + px] = 1;
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const u = x / SIZE;
      const v = y / SIZE;
      const agg = hash2(x, y) > 0.985 ? hash2(y, x) : 0;
      h[i] = n.fbm(u, v, 8, 4, 0.5) * 0.3 + agg * 0.25 - crack[i] * 0.4;
      const stain = clamp01((n.fbm(u + 0.2, v + 0.5, 3, 4, 0.55) - 0.45) * 2.2);
      let c: Rgb = mul([0.47, 0.45, 0.42], 0.85 + n.fbm(u, v, 16, 3, 0.5) * 0.3);
      c = mix(c, [0.12, 0.1, 0.09], stain * 0.6);
      if (agg) c = mul(c, 0.75 + agg * 0.5);
      if (crack[i]) c = mul(c, 0.35);
      writeRgb(albedo, i, c);
      writeOrm(orm, i, crack[i] ? 0.4 : 1, 0.9, 0.0);
    }
  }
}

// ───────────── 도우미 ─────────────

/** 클린 화이트 SF 연구소 벽·천장 패널: 2×2 패널 모듈, 이음새 홈 + 모서리 볼트 + 미세 도장 결. */
function paintPanel(h: Float32Array, albedo: Uint8Array, orm: Uint8Array, n: PeriodicNoise, rng: () => number): void {
  const cell = SIZE / 2;
  const seamW = 3;
  const boltDome = new Float32Array(SIZE * SIZE);
  const boltRing = new Float32Array(SIZE * SIZE);
  for (let py = 0; py < 2; py++) {
    for (let px = 0; px < 2; px++) {
      for (const ox of [22, cell - 22]) {
        for (const oy of [22, cell - 22]) {
          const cx = px * cell + ox;
          const cy = py * cell + oy;
          stampWrapped(cx, cy, 8, (x, y, d) => {
            const i = y * SIZE + x;
            if (d < 3.4) boltDome[i] = Math.max(boltDome[i], Math.sqrt(Math.max(0, 1 - (d / 3.4) * (d / 3.4))));
            else boltRing[i] = Math.max(boltRing[i], 1 - (d - 3.4) / 4.6);
          });
        }
      }
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const u = x / SIZE;
      const v = y / SIZE;
      const sx = Math.min(x % cell, cell - (x % cell));
      const sy = Math.min(y % cell, cell - (y % cell));
      const seamDist = Math.min(sx, sy);
      const seam = seamDist < seamW ? 1 - seamDist / seamW : 0;
      const bevel = seamDist >= seamW && seamDist < seamW + 5 ? 1 - (seamDist - seamW) / 5 : 0;
      const blotch = n.fbm(u, v, 4, 4, 0.5);
      const fine = n.fbm(u, v, 64, 2, 0.5);
      const streak = clamp01((n.fbm(u * 1.0, v * 0.25, 16, 2, 0.5) - 0.52) * 2.4);
      const dome = boltDome[i];
      const ring = boltRing[i];
      h[i] = blotch * 0.1 + fine * 0.05 + dome * 0.5 - seam * 0.85 + bevel * 0.06 - streak * 0.02;
      // 밝은 화이트-그레이 패널 바탕 (선형 0.80~0.90 → 재질 색을 곱해도 밝게)
      const shade = 0.9 + blotch * 0.1 + fine * 0.03 - streak * 0.05;
      let c: Rgb = [0.84 * shade, 0.87 * shade, 0.9 * shade];
      c = mul(c, 1 - seam * 0.68);
      c = mul(c, 1 - bevel * 0.1);
      c = mul(c, 1 - ring * 0.42);
      c = mix(c, [0.96, 0.97, 0.98], dome * 0.85);
      writeRgb(albedo, i, c);
      const ao = clamp01(1 - seam * 0.5 - ring * 0.35 + bevel * 0.05);
      const rough = clamp01(0.5 + (blotch - 0.5) * 0.16 + fine * 0.08 + seam * 0.28 - dome * 0.2 + streak * 0.08);
      const metal = clamp01(0.14 + seam * 0.42 + dome * 0.62 + ring * 0.12);
      writeOrm(orm, i, ao, rough, metal);
    }
  }
  void rng;
}

/** 밝은 세라믹·콘크리트 바닥 타일: 2×2 타일, 가는 줄눈 + 미세 스커프·먼지 얼룩 + 살짝 광나는 표면. */
function paintFloor(h: Float32Array, albedo: Uint8Array, orm: Uint8Array, n: PeriodicNoise, rng: () => number): void {
  const cell = SIZE / 2;
  const scuff = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < 170; i++) {
    let x = rng() * SIZE;
    let y = rng() * SIZE;
    const a = rng() * Math.PI * 2;
    const len = 4 + rng() * 26;
    const strength = 0.25 + rng() * 0.55;
    const curve = (rng() - 0.5) * 0.12;
    for (let s = 0; s < len; s++) {
      const px = ((Math.round(x) % SIZE) + SIZE) % SIZE;
      const py = ((Math.round(y) % SIZE) + SIZE) % SIZE;
      scuff[py * SIZE + px] = Math.max(scuff[py * SIZE + px], strength * Math.sin((s / len) * Math.PI));
      x += Math.cos(a + curve * s);
      y += Math.sin(a + curve * s);
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      const u = x / SIZE;
      const v = y / SIZE;
      const sx = Math.min(x % cell, cell - (x % cell));
      const sy = Math.min(y % cell, cell - (y % cell));
      const seamDist = Math.min(sx, sy);
      const seam = seamDist < 2 ? 1 - seamDist / 2 : 0;
      const blotch = n.fbm(u, v, 4, 5, 0.52);
      const fine = n.fbm(u, v, 64, 2, 0.5);
      const grime = clamp01((n.fbm(u + 0.4, v + 0.2, 8, 3, 0.5) - 0.55) * 2.2);
      const sc = scuff[i];
      h[i] = blotch * 0.1 + fine * 0.04 - seam * 0.9 - sc * 0.04;
      const shade = 0.89 + blotch * 0.12 + fine * 0.03;
      let c: Rgb = [0.79 * shade, 0.81 * shade, 0.84 * shade];
      c = mul(c, 1 - grime * 0.12 - sc * 0.1 + 0.05);
      c = mul(c, 1 - seam * 0.58);
      writeRgb(albedo, i, c);
      const ao = clamp01(1 - seam * 0.42);
      const rough = clamp01(0.36 + (blotch - 0.5) * 0.18 + fine * 0.08 + grime * 0.2 + sc * 0.3 + seam * 0.35);
      const metal = clamp01(0.05 + seam * 0.22);
      writeOrm(orm, i, ao, rough, metal);
    }
  }
}

type Rgb = [number, number, number];

function sobelNormal(h: Float32Array, strength: number): Uint8Array {
  const out = new Uint8Array(SIZE * SIZE * 4);
  const [lo, hi] = range(h);
  const s = strength / Math.max(1e-6, hi - lo);
  const at = (x: number, y: number) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
      const l = at(x - 1, y), r = at(x + 1, y);
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * r + br - tl - 2 * l - bl) * s;
      const dy = (bl + 2 * b + br - tl - 2 * t - tr) * s;
      // 접선 공간 법선 = normalize(−∂h/∂u, −∂h/∂v, 1). flipY를 끄면 데이터 행 번호가 곧 v 증가 방향이다
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const i = (y * SIZE + x) * 4;
      out[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

/** 주기 경계를 넘는 원형 도장 (이음매 없는 반복을 위해 가장자리에서 반대편으로 감긴다). */
function stampWrapped(cx: number, cy: number, radius: number, fn: (x: number, y: number, d: number) => void): void {
  const r = Math.ceil(radius);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > radius) continue;
      const x = (((Math.round(cx) + dx) % SIZE) + SIZE) % SIZE;
      const y = (((Math.round(cy) + dy) % SIZE) + SIZE) % SIZE;
      fn(x, y, d);
    }
  }
}

function range(h: Float32Array): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < h.length; i++) {
    if (h[i] < lo) lo = h[i];
    if (h[i] > hi) hi = h[i];
  }
  return [lo, hi > lo ? hi : lo + 1];
}

function writeRgb(out: Uint8Array, i: number, c: Rgb): void {
  // 선형 → sRGB 인코딩 (DataTexture를 SRGBColorSpace로 표시)
  out[i * 4] = Math.round(linearToSrgb(c[0]) * 255);
  out[i * 4 + 1] = Math.round(linearToSrgb(c[1]) * 255);
  out[i * 4 + 2] = Math.round(linearToSrgb(c[2]) * 255);
  out[i * 4 + 3] = 255;
}

function writeOrm(out: Uint8Array, i: number, ao: number, rough: number, metal: number): void {
  out[i * 4] = Math.round(clamp01(ao) * 255);
  out[i * 4 + 1] = Math.round(clamp01(rough) * 255);
  out[i * 4 + 2] = Math.round(clamp01(metal) * 255);
  out[i * 4 + 3] = 255;
}

/** 선형 → sRGB 변환표 (4096칸): 픽셀마다 pow를 부르지 않는다. */
const SRGB_LUT = (() => {
  const t = new Float32Array(4097);
  for (let i = 0; i <= 4096; i++) {
    const x = i / 4096;
    t[i] = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  }
  return t;
})();

function linearToSrgb(v: number): number {
  return SRGB_LUT[Math.round(clamp01(v) * 4096)];
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp01(t);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function mul(a: Rgb, s: number): Rgb {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 주기 격자 값 노이즈 (u, v ∈ [0, 1) 한 장 안에서 주기 period로 감긴다). */
class PeriodicNoise {
  private readonly perm = new Uint16Array(512);
  private readonly values = new Float32Array(256);

  constructor(seed: number) {
    const rng = mulberry(seed * 2654435761);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    for (let i = 0; i < 256; i++) this.values[i] = rng();
  }

  /** 주기 period(2의 거듭제곱)의 부드러운 값 노이즈 (0~1). */
  value(u: number, v: number, period: number): number {
    const x = u * period;
    const y = v * period;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const m = period - 1;
    const xa = x0 & m;
    const xb = (x0 + 1) & m;
    const ya = y0 & m;
    const yb = (y0 + 1) & m;
    const perm = this.perm;
    const vals = this.values;
    const pa = perm[xa & 255];
    const pb = perm[xb & 255];
    const a = vals[perm[(pa + ya) & 511] & 255];
    const b = vals[perm[(pb + ya) & 511] & 255];
    const c = vals[perm[(pa + yb) & 511] & 255];
    const d = vals[perm[(pb + yb) & 511] & 255];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }

  /** 주기 FBM (옥타브마다 주기 2배). 0~1 근처. */
  fbm(u: number, v: number, basePeriod: number, octaves: number, gain: number): number {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let period = basePeriod;
    for (let o = 0; o < octaves; o++) {
      sum += this.value(u, v, period) * amp;
      norm += amp;
      amp *= gain;
      period *= 2;
    }
    return sum / norm;
  }

}
