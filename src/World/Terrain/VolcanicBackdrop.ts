import * as THREE from 'three';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { ProceduralPbrTextureFactory } from '../../Render/Textures/ProceduralPbrTextureFactory.ts';
import type { WallSegment } from './ExteriorLayout.ts';

/**
 * 수정사항 #2 원경·경계 그래픽 (화면 전용, 충돌체는 ExteriorVolcanicWorldBuilder가 상자로 따로 둔다).
 * - 협곡 능선: 종잇장 가시벽 대신 FBM 높이장 능선 띠 (층리 단구 + 침식 골, 현무암 PBR)
 * - 비대칭 성층화산: 한쪽이 무너진 칼데라, 방사형 침식 골, 분화구 안 붉은 빛 + 연기 기둥
 * - 화산재·불씨: 카메라를 따라다니는 낙하 입자
 */

// ───────────── 노이즈 ─────────────
function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(x: number, y: number, oct = 5): number {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    v += amp * vnoise(x * f, y * f);
    f *= 2.03;
    amp *= 0.5;
  }
  return v;
}
/** 능선형 노이즈 (날카로운 산마루). */
function ridged(x: number, y: number, oct = 4): number {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    v += amp * (1 - Math.abs(vnoise(x * f, y * f) * 2 - 1));
    f *= 2.1;
    amp *= 0.5;
  }
  return v;
}

let rockMaterial: THREE.MeshStandardMaterial | null = null;
function canyonRock(): THREE.MeshStandardMaterial {
  if (rockMaterial) return rockMaterial;
  rockMaterial = new THREE.MeshStandardMaterial({ color: '#7A6E68', roughness: 1, metalness: 1, vertexColors: true, name: 'CanyonBasalt' });
  ProceduralPbrTextureFactory.apply(rockMaterial, 'basalt', 1.3);
  rockMaterial.roughness = 0.95;
  rockMaterial.metalness = 0.04;
  return rockMaterial;
}

/**
 * 경계 벽 하나 = 협곡 능선 띠. 길이 방향 0.5m, 폭 방향 14칸 격자를 FBM으로 세운다.
 * 높이 = 벽 높이 × 단면(가운데 높고 바깥으로 무너짐) × 능선 노이즈, 0.7m마다 층리 단구로 살짝 깎는다.
 * 끝을 맞춰야 하는 벽(flushEnds)은 길이를 넘지 않게, 나머지는 양끝을 1.5m 늘려 이웃 벽과 겹쳐 빈틈을 없앤다.
 */
export function buildCanyonRidges(walls: readonly WallSegment[], rng: RandomSource): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BoundaryWalls';
  const material = canyonRock();
  const seed = rng() * 100;
  for (const w of walls) {
    const alongZ = w.halfZ >= w.halfX;
    const len = (alongZ ? w.halfZ : w.halfX) * 2 + (w.flushEnds ? 0 : 3);
    const width = (alongZ ? w.halfX : w.halfZ) * 2 * 1.9 + 1.2;
    const segL = Math.max(4, Math.ceil(len / 0.5));
    const segW = 14;
    const H = w.height * (w.kind === 'basalt' ? 1.15 : 1.0);
    const pos = new Float32Array((segL + 1) * (segW + 1) * 3);
    const col = new Float32Array((segL + 1) * (segW + 1) * 3);
    const uv = new Float32Array((segL + 1) * (segW + 1) * 2);
    let k = 0;
    for (let i = 0; i <= segL; i++) {
      const s = (i / segL - 0.5) * len;
      const endFade = w.flushEnds ? Math.min(1, (0.5 - Math.abs(i / segL - 0.5)) * len / 0.8 + 0.25) : 1;
      for (let j = 0; j <= segW; j++) {
        const u = (j / segW) * 2 - 1;
        const wx = alongZ ? w.centerX + u * width * 0.5 : w.centerX + s;
        const wz = alongZ ? w.centerZ + s : w.centerZ + u * width * 0.5;
        const profile = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 1.7)), 0.8);
        const ridge = 0.55 + 0.6 * ridged(wx * 0.11 + seed, wz * 0.11);
        const detail = (fbm(wx * 0.6, wz * 0.6, 4) - 0.5) * 0.35;
        let h = H * profile * ridge * endFade + detail * profile * H * 0.4;
        // 층리 단구 (0.7m 간격으로 위쪽을 살짝 평평하게)
        const step = 0.7;
        const terr = Math.floor(h / step) * step + Math.pow((h % step) / step, 3) * step;
        h = h * 0.55 + terr * 0.45;
        const y = h - 0.35 - (1 - profile) * 0.25;
        pos[k * 3] = wx;
        pos[k * 3 + 1] = y;
        pos[k * 3 + 2] = wz;
        uv[k * 2] = (alongZ ? wz : wx) / 2.2;
        uv[k * 2 + 1] = y / 2.2 + u * 0.8;
        // 층리 색 띠 + 위쪽 화산재 먼지
        const band = 0.78 + 0.22 * vnoise(y * 1.6, seed);
        const dust = Math.min(1, Math.max(0, (profile - 0.55) * 2)) * 0.25;
        col[k * 3] = band + dust * 0.9;
        col[k * 3 + 1] = band * 0.94 + dust * 0.8;
        col[k * 3 + 2] = band * 0.9 + dust * 0.7;
        k++;
      }
    }
    const index: number[] = [];
    for (let i = 0; i < segL; i++) {
      for (let j = 0; j < segW; j++) {
        const a = i * (segW + 1) + j;
        const b = a + 1;
        const c = a + segW + 1;
        const d = c + 1;
        index.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    // 감김 방향이 아래를 보면 뒤집는다
    const n = geo.attributes.normal as THREE.BufferAttribute;
    let up = 0;
    for (let q = 0; q < n.count; q++) up += n.getY(q);
    if (up < 0) {
      for (let q = 0; q < index.length; q += 3) [index[q + 1], index[q + 2]] = [index[q + 2], index[q + 1]];
      geo.setIndex(index);
      geo.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = `CanyonRidge_${w.id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/**
 * 비대칭 성층화산 + 무너진 칼데라. 반경 r(0~1), 방위 a 격자.
 * 단면: 오목한 사면(r^1.6), 꼭대기 칼데라 함몰, 북동쪽 가장자리가 무너져 낮다. 방사형 침식 골 + FBM.
 */
export function buildStratovolcano(calderaZ: number, timed: Array<(t: number) => void>): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CalderaSilhouette';
  group.position.set(18, 0, calderaZ);
  const R = 150;
  const PEAK = 88;
  const CRATER = 0.2;
  const rings = 48;
  const sectors = 96;
  const pos: number[] = [];
  const col: number[] = [];
  const heightAt = (r: number, a: number): number => {
    const asym = 1 + 0.18 * Math.cos(a - 0.6) + 0.06 * Math.sin(a * 2 + 1.3);
    const slope = Math.pow(Math.max(0, 1 - r), 1.6) * asym;
    const gully = (ridged(Math.cos(a) * 3 + 7, Math.sin(a) * 3 + r * 4, 3) - 0.5) * 0.12 * (1 - r) * r * 4;
    const collapse = r < CRATER + 0.08 ? Math.max(0, Math.cos(a + 2.4)) * 0.16 * (1 - Math.abs(r - CRATER) / 0.08) : 0;
    let h = slope + gully - collapse + (fbm(Math.cos(a) * r * 6, Math.sin(a) * r * 6, 4) - 0.5) * 0.06;
    if (r < CRATER) h = slope * 0.0 + (Math.pow(1 - CRATER, 1.6) * asym) - 0.14 * (1 - r / CRATER) - collapse;
    return h * PEAK;
  };
  for (let i = 0; i <= rings; i++) {
    const r = Math.pow(i / rings, 1.15);
    for (let j = 0; j <= sectors; j++) {
      const a = (j / sectors) * Math.PI * 2;
      const h = heightAt(r, a);
      pos.push(Math.cos(a) * r * R, h, Math.sin(a) * r * R);
      const ash = 0.62 + 0.2 * fbm(a * 3, r * 9, 3) + (r < CRATER + 0.05 ? 0.15 : 0);
      col.push(ash * 0.52, ash * 0.43, ash * 0.39);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sectors; j++) {
      const a = i * (sectors + 1) + j;
      const b = a + 1;
      const c = a + sectors + 1;
      const d = c + 1;
      index.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const n = geo.attributes.normal as THREE.BufferAttribute;
  if (n.getY(Math.floor(n.count / 2)) < 0) {
    for (let q = 0; q < index.length; q += 3) [index[q + 1], index[q + 2]] = [index[q + 2], index[q + 1]];
    geo.setIndex(index);
    geo.computeVertexNormals();
  }
  const rock = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: true, name: 'StratovolcanoRock' });
  const mountain = new THREE.Mesh(geo, rock);
  mountain.name = 'Stratovolcano';
  group.add(mountain);

  // 분화구 안 붉은 빛 (바닥 용암 + 가장자리 반사 빛)
  const floorY = heightAt(0, 0) + 1.5;
  const lava = new THREE.Mesh(
    new THREE.CircleGeometry(R * CRATER * 0.75, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#FF5A1F').multiplyScalar(2.2), toneMapped: false, fog: true, name: 'CraterGlow' }),
  );
  lava.position.y = floorY;
  group.add(lava);
  const craterLight = new THREE.PointLight('#FF5A1F', 6000, 160, 2);
  craterLight.position.set(0, floorY + 12, 0);
  group.add(craterLight);

  // 연기 기둥 빌보드 (큰 입자 순환, 바람에 북동으로 휨)
  const count = 70;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seeds.set([Math.sin(i * 12.9898) * 16, Math.cos(i * 78.233) * 16, i / count, 0.6 + ((i * 17) % 10) / 20], i * 4);
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  sgeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  sgeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 200, 0), 260);
  const smoke = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 }, uBaseY: { value: floorY } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uBaseY;
      varying float vAlpha;
      varying float vT;
      void main() {
        float t = fract(uTime * 0.012 * aSeed.w + aSeed.z);
        vec3 p = vec3(aSeed.x * (1.0 + t * 3.0) + t * t * 80.0, uBaseY + t * 240.0, aSeed.y * (1.0 + t * 3.0) - t * t * 30.0);
        vAlpha = smoothstep(0.0, 0.08, t) * (1.0 - t);
        vT = t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (9000.0 + 24000.0 * t) / max(1.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vT;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.12, d) * vAlpha * 0.38;
        vec3 col = mix(vec3(0.42, 0.24, 0.16), vec3(0.5, 0.48, 0.46), smoothstep(0.0, 0.35, vT));
        gl_FragColor = vec4(col, a);
      }`,
  });
  const plume = new THREE.Points(sgeo, smoke);
  plume.name = 'CraterSmoke';
  group.add(plume);
  timed.push((t) => {
    smoke.uniforms.uTime.value = t;
    craterLight.intensity = 6000 * (0.85 + 0.15 * Math.sin(t * 0.9));
  });
  return group;
}

/**
 * 카메라 주변 24m 상자에서 떨어지는 화산재 조각(회백) + 위로 떠오르는 불씨(주황). 상자는 카메라를 따라 감싸 돈다.
 */
export function buildAshAndEmbers(timed: Array<(t: number) => void>): THREE.Points {
  const ASH = 900;
  const EMBER = 120;
  const n = ASH + EMBER;
  const seeds = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) seeds.set([hash2(i, 1), hash2(i, 2), hash2(i, 3), i < ASH ? 0 : 1], i * 4);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const uniforms = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uIndoor: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform vec3 uCam;
      uniform float uIndoor;
      varying float vKind;
      varying float vAlpha;
      void main() {
        const float B = 24.0;
        float kind = aSeed.w;
        float speed = mix(0.55, -0.9, kind);
        vec3 p = vec3(aSeed.x * B, aSeed.y * 10.0 - speed * uTime, aSeed.z * B);
        p.x += sin(uTime * 0.7 + aSeed.y * 20.0) * 0.6 + uTime * 0.35;
        p.z += cos(uTime * 0.5 + aSeed.x * 20.0) * 0.6;
        // 카메라 주위로 감싸기
        vec3 rel = p - uCam;
        rel.xz = mod(rel.xz + B * 0.5, B) - B * 0.5;
        rel.y = mod(rel.y + 3.0, 10.0) - 3.0;
        vec3 w = uCam + rel;
        vec4 mv = modelViewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = mix(26.0, 18.0, kind) / max(0.5, -mv.z);
        vKind = kind;
        vAlpha = smoothstep(12.0, 4.0, length(rel.xz)) * mix(0.55, 0.9 + 0.1 * sin(uTime * 7.0 + aSeed.x * 40.0), kind) * (1.0 - uIndoor);
      }`,
    fragmentShader: /* glsl */ `
      varying float vKind;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, mix(0.2, 0.05, vKind), d) * vAlpha;
        if (a < 0.01) discard;
        vec3 ash = vec3(0.62, 0.6, 0.57);
        vec3 ember = vec3(2.4, 0.75, 0.2);
        gl_FragColor = vec4(mix(ash, ember, vKind), a);
      }`,
  });
  const points = new THREE.Points(geo, material);
  points.name = 'AshAndEmbers';
  points.frustumCulled = false;
  points.onBeforeRender = (_r, _s, camera) => {
    uniforms.uCam.value.setFromMatrixPosition(camera.matrixWorld);
  };
  timed.push((t) => {
    uniforms.uTime.value = t;
  });
  return points;
}

/**
 * 경계 능선 너머 옛 고가도로 잔해: 콘크리트 교각 + 끊긴 상판 + 휜 철근 + 가드레일. 능선 위로 실루엣만 보인다.
 */
export function buildOverpassRuins(placements: ReadonlyArray<{ x: number; z: number; yaw: number; broken: boolean }>): THREE.Group {
  const group = new THREE.Group();
  group.name = 'OverpassRuins';
  const concrete = new THREE.MeshStandardMaterial({ color: '#8A847C', roughness: 1, metalness: 1, name: 'OverpassConcrete' });
  ProceduralPbrTextureFactory.apply(concrete, 'concrete', 1.0);
  concrete.roughness = 0.92;
  concrete.metalness = 0.02;
  const steel = new THREE.MeshStandardMaterial({ color: '#5A4A40', roughness: 0.55, metalness: 0.75, name: 'OverpassSteel' });
  ProceduralPbrTextureFactory.apply(steel, 'rust', 0.8);
  steel.roughness = 0.55;
  steel.metalness = 0.75;
  for (const p of placements) {
    const g = new THREE.Group();
    g.position.set(p.x, 0, p.z);
    g.rotation.y = p.yaw;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, 9, 1.6), concrete);
    pier.position.y = 4.5;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.1, 2.2), concrete);
    cap.position.y = 9.4;
    g.add(pier, cap);
    // 상판: 한쪽은 끊겨 기울어 늘어진다
    const deckLen = p.broken ? 7 : 12;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 0.8, 6.5), concrete);
    deck.position.set(p.broken ? 3.2 : 0, 10.3, 0);
    if (p.broken) deck.rotation.z = -0.22;
    g.add(deck);
    // 가드레일 (상판 양옆)
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(deckLen, 0.35, 0.08), steel);
      rail.position.set(deck.position.x, 11.1, side * 3.1);
      rail.rotation.z = deck.rotation.z;
      g.add(rail);
    }
    // 끊긴 끝에서 휜 철근
    if (p.broken) {
      for (let i = 0; i < 6; i++) {
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(6.6, 9.6, -2.6 + i),
          new THREE.Vector3(7.6, 9.3 - i * 0.1, -2.6 + i),
          new THREE.Vector3(7.9 + (i % 3) * 0.3, 7.8 - (i % 2) * 0.8, -2.4 + i),
        );
        g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.05, 5, false), steel));
      }
    }
    g.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    group.add(g);
  }
  return group;
}
