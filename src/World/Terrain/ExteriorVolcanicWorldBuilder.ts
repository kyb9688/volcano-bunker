import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import type { ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { ProceduralPbrTextureFactory } from '../../Render/Textures/ProceduralPbrTextureFactory.ts';
import { buildHeightSamples, evaluateGroundHeight, PYLON_OFFSET_X, TERRAIN_CELL_METERS } from './ExteriorLayout.ts';
import type { ExteriorLayout, PropBox, WallSegment } from './ExteriorLayout.ts';

type RapierModule = typeof RAPIER;

/** 외부 화산 월드 결과: 장면 루트, 정적 콜라이더, 매 프레임 갱신(점멸·용암 맥동·연기). */
export interface ExteriorWorld {
  readonly root: THREE.Group;
  readonly colliders: readonly RAPIER.Collider[];
  /** 안테나 유도등 (점멸 검증용). */
  readonly beacons: readonly THREE.Sprite[];
  /** 지금 유도등이 켜져 있는가 (1.2Hz 점멸). */
  beaconOn(timeSec: number): boolean;
  groundHeightAt(x: number, z: number): number;
  update(timeSec: number): void;
  dispose(world: RAPIER.World): void;
}

export interface ExteriorWorldOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly config: ExteriorZonesConfig;
  readonly layout: ExteriorLayout;
  /** false면 물리만 만든다 (Node 검증기). */
  readonly visuals?: boolean;
  readonly seed?: number;
}

/** 대규모 개편 3: 지면 = 타일을 걷어낸 뒤 드러나는 갈색 흙 #6E4E37 ~ #7D5A40 (팔레트 토큰). */
const ASH_DARK = new THREE.Color(VolcanicPaletteTokens.ExposedSoil.hex.min);
/** 경계 능선·원경 바위: 현무암 지각 토큰과 같은 어두운 적갈색 계열. */
const RIDGE_HEX = VolcanicPaletteTokens.VolcanicCrustBasalt.hex.max;
const DRIFT_HEX = VolcanicPaletteTokens.VolcanicCrustBasalt.hex.min;
const ASPHALT_HEX = VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min; // #2B2F36
const LINE_YELLOW_HEX = '#EAB308';
const LAVA_HEX = VolcanicPaletteTokens.HeatDangerOrange.hex.min; // #FF4D1A

/**
 * 외부 화산 3개 서브존 화이트박스 빌더.
 * 원점 = 벙커 해치. −Z로 160m 수평 전진 개척 지형 (수직 굴착·터널 없음).
 * 물리: Rapier 고정 하이트필드 지면 + 경계 벽 + 도로 소품 (모두 GROUPS_WORLD).
 * 화면: 절차적 PBR 메시, 랜드마크 (벙커 안테나 18m·송전탑 22m·칼데라 연기).
 */
export function buildExteriorVolcanicWorld(options: ExteriorWorldOptions): ExteriorWorld {
  const { rapier: R, world, config, layout } = options;
  const visuals = options.visuals ?? true;
  const rng = createSeededRandom(options.seed ?? 9001);
  const root = new THREE.Group();
  root.name = 'ExteriorVolcanicWorld';
  const colliders: RAPIER.Collider[] = [];
  const timed: Array<(t: number) => void> = [];
  const beacons: THREE.Sprite[] = [];
  const fixed = (desc: RAPIER.ColliderDesc): RAPIER.Collider => {
    const c = world.createCollider(desc.setCollisionGroups(GROUPS_WORLD).setSolverGroups(GROUPS_WORLD));
    colliders.push(c);
    return c;
  };

  // ───────── 지면: 화면 메시와 같은 격자의 삼각 메시 (내부 모서리 보정으로 KCC가 이음새에 걸리지 않게) ─────────
  // (하이트필드는 격자선 정확히 위의 수직 광선을 놓치는 경우가 있어 지면 높이 질의용으로 삼각 메시를 쓴다)
  const g = layout.grid;
  const heights = buildHeightSamples(config, g);
  const { vertices, indices } = buildTerrainTriangles(g, heights);
  fixed(R.ColliderDesc.trimesh(vertices, indices, R.TriMeshFlags.FIX_INTERNAL_EDGES));

  // ───────── 경계 벽 ─────────
  for (const w of layout.walls) {
    fixed(R.ColliderDesc.cuboid(w.halfX, w.height / 2, w.halfZ).setTranslation(w.centerX, w.height / 2 - 0.2, w.centerZ));
  }

  // ───────── 1-B 소품 ─────────
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const p of layout.props) {
    if (!p.solid) continue;
    const pose = propPose(config, p);
    q.setFromEuler(e.set(pose.tilt, p.yawRad, 0, 'YXZ'));
    fixed(R.ColliderDesc.cuboid(p.halfX, p.halfY, p.halfZ).setTranslation(pose.x, pose.y, pose.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }));
  }

  // ───────── 랜드마크 물리 (안테나 밑동·송전탑 다리) ─────────
  const lm = config.landmarks;
  // Step 5: 안테나 탑은 격납고 지붕 위에 선다 (밑동 충돌체도 지붕 위)
  fixed(R.ColliderDesc.cuboid(1.1, 2, 1.1).setTranslation(0, lm.bunkerAntennaBaseY + 2, lm.bunkerAntennaZ));
  fixed(R.ColliderDesc.cuboid(2.2, 3, 2.2).setTranslation(PYLON_OFFSET_X, 3, lm.pylonZ));

  if (visuals) {
    root.add(buildGroundMesh(config, layout, heights));
    root.add(buildWalls(layout.walls, rng));
    root.add(buildRoads(config, layout));
    root.add(buildProps(config, layout.props));
    root.add(buildFloorReveals(config, layout));
    root.add(buildLavaStrips(config, layout, timed));
    root.add(buildBunkerAntenna(config, beacons));
    root.add(buildTransmissionPylon(config));
    root.add(buildCaldera(config, timed));
  }

  const blinkHz = lm.beaconBlinkHz;
  const beaconOn = (t: number): boolean => Math.sin(t * Math.PI * 2 * blinkHz) >= 0;
  return {
    root,
    colliders,
    beacons,
    beaconOn,
    groundHeightAt: (x, z) => evaluateGroundHeight(config, x, z),
    update(timeSec: number): void {
      const on = beaconOn(timeSec);
      for (const b of beacons) b.material.opacity = on ? 1 : 0.08;
      for (const f of timed) f(timeSec);
    },
    dispose(w: RAPIER.World): void {
      for (const c of colliders) w.removeCollider(c, false);
      root.removeFromParent();
      root.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Sprite) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
    },
  };
}

/** 격자 → 삼각형 (위에서 볼 때 반시계: 법선 +Y). 꼭짓점 순서 = 열 우선 (index = row + col × rows). */
export function buildTerrainTriangles(g: ExteriorLayout['grid'], heights: Float32Array): { vertices: Float32Array; indices: Uint32Array } {
  const vertices = new Float32Array(g.rows * g.cols * 3);
  for (let c = 0; c < g.cols; c++) {
    for (let r = 0; r < g.rows; r++) {
      const i = r + c * g.rows;
      vertices[i * 3] = g.minX + c * TERRAIN_CELL_METERS;
      vertices[i * 3 + 1] = heights[i];
      vertices[i * 3 + 2] = g.minZ + r * TERRAIN_CELL_METERS;
    }
  }
  const indices = new Uint32Array((g.rows - 1) * (g.cols - 1) * 6);
  let k = 0;
  for (let c = 0; c < g.cols - 1; c++) {
    for (let r = 0; r < g.rows - 1; r++) {
      const a = r + c * g.rows;
      const b = r + (c + 1) * g.rows;
      const cc = r + 1 + c * g.rows;
      const d = r + 1 + (c + 1) * g.rows;
      indices.set([a, cc, b, b, cc, d], k);
      k += 6;
    }
  }
  return { vertices, indices };
}

/** 기울어진 소품의 실제 중심 (밑면이 지면에 붙은 채 tilt만큼 넘어짐). */
function propPose(config: ExteriorZonesConfig, p: PropBox): { x: number; y: number; z: number; tilt: number } {
  const ground = evaluateGroundHeight(config, p.x, p.z);
  const lying = p.kind === 'lampPole' || p.kind === 'lampHead';
  // 넘어진 가로등은 절반쯤 재에 묻힌다
  const y = ground + (lying ? p.halfY * 0.3 : Math.cos(p.tiltRad) * p.halfY - 0.15);
  // 기울면 윗부분이 +Z 쪽(벙커 쪽)으로 쏠린다 → 중심도 그만큼 이동
  const shift = lying ? 0 : Math.sin(p.tiltRad) * p.halfY;
  return { x: p.x + Math.sin(p.yawRad) * shift, y, z: p.z + Math.cos(p.yawRad) * shift, tilt: lying ? 0 : -p.tiltRad };
}

// ───────────── 화면 ─────────────

function buildGroundMesh(config: ExteriorZonesConfig, layout: ExteriorLayout, heights: Float32Array): THREE.Mesh {
  const g = layout.grid;
  // 화면 지형은 물리 격자를 그대로 + 두 배 촘촘한 미세 색 결만 다르게
  const geo = new THREE.PlaneGeometry((g.cols - 1) * TERRAIN_CELL_METERS, (g.rows - 1) * TERRAIN_CELL_METERS, g.cols - 1, g.rows - 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate((g.minX + g.maxX) / 2, 0, (g.minZ + g.maxZ) / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const col = Math.round((x - g.minX) / TERRAIN_CELL_METERS);
    const row = Math.round((z - g.minZ) / TERRAIN_CELL_METERS);
    pos.setY(i, heights[row + col * g.rows]);
    // 수정사항 #2: 흙 PBR 텍스처(#3B2B22~#523B2D)에 곱할 큰 얼룩 밝기만 꼭짓점 색으로 준다
    const n = 0.5 + 0.5 * Math.sin(x * 0.53 + Math.cos(z * 0.31) * 2.1) * Math.cos(z * 0.47 - x * 0.12);
    const depth = Math.max(0, -z - config.zones[config.zones.length - 1].zRangeMeters[0]) / 60;
    const v = (0.86 + 0.24 * n) * (1 - Math.min(1, depth) * 0.18);
    c.setRGB(v, v * 0.98, v * 0.95);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // 월드 좌표 UV (1.8m 반복) → 화산토 질감이 셀 크기와 어울리게
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 1.8, pos.getZ(i) / 1.8);
  geo.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, name: 'VolcanicSoil' });
  ProceduralPbrTextureFactory.apply(material, 'soil', 1.2);
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'AshGround';
  mesh.receiveShadow = true;
  return mesh;
}

function buildWalls(walls: readonly WallSegment[], rng: RandomSource): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BoundaryWalls';
  const ash = new THREE.MeshStandardMaterial({ color: RIDGE_HEX, roughness: 0.95, flatShading: true });
  const basalt = new THREE.MeshStandardMaterial({ color: DRIFT_HEX, roughness: 0.85, metalness: 0.05, flatShading: true });
  for (const w of walls) {
    // 상자 벽 대신 울퉁불퉁한 덩어리 여러 개로 능선을 쌓는다 (콜라이더는 상자 그대로)
    const lengthAxis = w.halfZ >= w.halfX ? 'z' : 'x';
    const span = (lengthAxis === 'z' ? w.halfZ : w.halfX) * 2;
    const lumps = Math.max(2, Math.ceil(span / (w.flushEnds ? 2.0 : 3.2)));
    for (let i = 0; i < lumps; i++) {
      const u = (i + 0.5) / lumps - 0.5;
      const geo = new THREE.IcosahedronGeometry(1, 1);
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) * (0.85 + rng() * 0.3), p.getY(k) * (0.8 + rng() * 0.4), p.getZ(k) * (0.85 + rng() * 0.3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, w.kind === 'basalt' ? basalt : ash);
      const along = u * span;
      // 덩어리 정점은 최대 1.15배까지 부풀므로, 끝을 맞춰야 하는 벽은 덩어리 반폭을 간격/2.3 이하로 줄인다
      const alongScale = w.flushEnds ? Math.min(2.2, span / lumps / 2.3) : 2.2;
      const sx = lengthAxis === 'z' ? w.halfX * 1.5 : alongScale;
      const sz = lengthAxis === 'z' ? alongScale : w.halfZ * 1.5;
      mesh.scale.set(sx, w.height * (0.75 + rng() * 0.35), sz);
      mesh.position.set(w.centerX + (lengthAxis === 'x' ? along : 0), w.height * 0.1, w.centerZ + (lengthAxis === 'z' ? along : 0));
      // 끝을 맞춰야 하는 벽은 덩어리를 축에 맞춰 둔다 (임의 회전이면 길쭉한 덩어리가 격납고 벽 안으로 파고든다)
      const spin = rng();
      mesh.rotation.y = w.flushEnds ? (spin < 0.5 ? 0 : Math.PI) : spin * Math.PI;
      group.add(mesh);
    }
  }
  return group;
}

function buildRoads(config: ExteriorZonesConfig, layout: ExteriorLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BuriedRoad';
  const asphalt = new THREE.MeshStandardMaterial({ color: ASPHALT_HEX, roughness: 0.78, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2 });
  const line = new THREE.MeshStandardMaterial({ color: LINE_YELLOW_HEX, roughness: 0.6, emissive: LINE_YELLOW_HEX, emissiveIntensity: 0.05, polygonOffset: true, polygonOffsetFactor: -4 });
  const ash = new THREE.MeshStandardMaterial({ color: ASH_DARK, roughness: 1 });
  for (const r of layout.roads) {
    const y = evaluateGroundHeight(config, r.x, r.z) + 0.07;
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(r.length, r.width).rotateX(-Math.PI / 2), asphalt);
    slab.position.set(r.x, y, r.z);
    slab.rotation.y = r.yawRad;
    group.add(slab);
    for (const [a, b] of r.lineDashes) {
      const len = (b - a) * r.length;
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.16).rotateX(-Math.PI / 2), line);
      const mid = ((a + b) / 2 - 0.5) * r.length;
      dash.position.set(r.x + Math.cos(r.yawRad) * mid, y + 0.004, r.z - Math.sin(r.yawRad) * mid);
      dash.rotation.y = r.yawRad;
      group.add(dash);
    }
    // 노면 양 끝을 덮은 재 둔덕 (반쯤 매몰)
    for (const end of [-0.5, 0.5]) {
      const drift = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), ash);
      drift.scale.set(1.8, 0.22, r.width * 0.62);
      drift.position.set(r.x + Math.cos(r.yawRad) * end * r.length, y - 0.08, r.z - Math.sin(r.yawRad) * end * r.length);
      drift.rotation.y = r.yawRad;
      group.add(drift);
    }
  }
  return group;
}

function buildProps(config: ExteriorZonesConfig, props: readonly PropBox[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'SubstationProps';
  const post = new THREE.MeshStandardMaterial({ color: '#6C7077', roughness: 0.55, metalness: 0.7 });
  const mesh = new THREE.MeshStandardMaterial({ color: '#80858C', roughness: 0.6, metalness: 0.6, transparent: true, opacity: 0.55, side: THREE.DoubleSide, wireframe: false });
  const pole = new THREE.MeshStandardMaterial({ color: '#5B5F66', roughness: 0.5, metalness: 0.75 });
  const head = new THREE.MeshStandardMaterial({ color: '#3E4248', roughness: 0.4, metalness: 0.6, emissive: '#2A2210', emissiveIntensity: 0.2 });
  for (const p of props) {
    const pose = propPose(config, p);
    let m: THREE.Mesh;
    switch (p.kind) {
      case 'fencePanel':
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2, 1, 6, 10), mesh);
        break;
      case 'fencePost':
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2), post);
        break;
      case 'lampPole':
        m = new THREE.Mesh(new THREE.CylinderGeometry(p.halfX, p.halfX * 1.3, p.halfZ * 2, 10).rotateX(Math.PI / 2), pole);
        break;
      case 'lampHead':
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2), head);
        break;
      default:
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2), post);
    }
    m.position.set(pose.x, pose.y, pose.z);
    m.rotation.set(pose.tilt, p.yawRad, 0, 'YXZ');
    m.name = p.id;
    group.add(m);
  }
  return group;
}

function buildFloorReveals(config: ExteriorZonesConfig, layout: ExteriorLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CivilizationFloorReveals';
  const slate = new THREE.MeshStandardMaterial({ color: ASPHALT_HEX, roughness: 0.55, metalness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
  const stripe = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4 });
  for (const f of layout.floorReveals) {
    const y = evaluateGroundHeight(config, f.x, f.z) + 0.065;
    const plate = new THREE.Mesh(new THREE.CircleGeometry(f.radius, 7).rotateX(-Math.PI / 2), slate);
    plate.position.set(f.x, y, f.z);
    group.add(plate);
    const band = new THREE.Mesh(new THREE.PlaneGeometry(f.radius * 1.5, f.radius * 0.14).rotateX(-Math.PI / 2), stripe);
    band.position.set(f.x, y + 0.003, f.z);
    band.rotation.y = f.x * 0.7;
    group.add(band);
  }
  return group;
}

/** 1-C 용암 균열 띠: #FF4D1A 자체 발광, 느리게 맥동 (톤 매핑 제외로 팔레트 값 유지). */
function buildLavaStrips(config: ExteriorZonesConfig, layout: ExteriorLayout, timed: Array<(t: number) => void>): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LavaCracks';
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(LAVA_HEX) }, uGain: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uGain;
      varying vec2 vUv;
      void main() {
        // 균열 폭이 길이 방향으로 들쭉날쭉, 가운데가 가장 밝다
        float w = 0.35 + 0.25 * sin(vUv.x * 31.0) * sin(vUv.x * 7.0 + 1.3);
        float d = abs(vUv.y - 0.5) / max(w, 0.05);
        float core = smoothstep(1.0, 0.0, d);
        float flow = 0.75 + 0.25 * sin(vUv.x * 18.0 - uTime * 1.7);
        float taper = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        vec3 col = mix(uColor * 0.55, mix(uColor, vec3(1.0, 0.85, 0.5), core * core * 0.5), core);
        gl_FragColor = vec4(col * (1.2 + 0.5 * flow) * uGain, core * taper);
      }`,
  });
  material.toneMapped = false;
  const crust = new THREE.MeshStandardMaterial({ color: '#3A3330', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 });
  const lastZone = config.zones[config.zones.length - 1];
  const stripMaterials: THREE.ShaderMaterial[] = [];
  for (const s of layout.lavaStrips) {
    const y = evaluateGroundHeight(config, s.x, s.z) + 0.07;
    // 대규모 개편 3: 1-C 깊은 곳으로 갈수록 균열이 더 강하게 빛난다 (구역 시작 1.0 → 끝 1.8)
    const depth = Math.min(1, Math.max(0, (-s.z - lastZone.zRangeMeters[0]) / Math.max(1, lastZone.zRangeMeters[1] - lastZone.zRangeMeters[0])));
    const stripMaterial = material.clone();
    stripMaterial.uniforms.uGain.value = 1 + 0.8 * depth;
    stripMaterials.push(stripMaterial);
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(s.length * 1.04, s.width * 2.6).rotateX(-Math.PI / 2), crust);
    edge.position.set(s.x, y - 0.004, s.z);
    edge.rotation.y = s.yawRad;
    group.add(edge);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(s.length, s.width * 1.6, 24, 1).rotateX(-Math.PI / 2), stripMaterial);
    strip.position.set(s.x, y, s.z);
    strip.rotation.y = s.yawRad;
    strip.renderOrder = 1;
    group.add(strip);
    const glow = new THREE.PointLight(LAVA_HEX, 2.2 * (1 + 0.8 * depth), 7, 2);
    glow.position.set(s.x, y + 0.6, s.z);
    group.add(glow);
  }
  timed.push((t) => {
    for (const m of stripMaterials) m.uniforms.uTime.value = t;
  });
  return group;
}

/** 18m 벙커 안테나 탑 (격자 철탑) + 꼭대기·중간 #FF4D1A 유도등 (화면 고정 크기, 안개 무시). */
function buildBunkerAntenna(config: ExteriorZonesConfig, beacons: THREE.Sprite[]): THREE.Group {
  const lm = config.landmarks;
  const h = lm.bunkerAntennaHeightMeters;
  const group = new THREE.Group();
  group.name = 'BunkerAntennaTower';
  group.position.set(0, lm.bunkerAntennaBaseY, lm.bunkerAntennaZ);
  const steelMat = new THREE.MeshStandardMaterial({ color: '#5C6168', roughness: 0.5, metalness: 0.75 });
  group.add(buildLatticeMast(h, 1.1, 0.25, steelMat));
  const sprite = beaconTexture();
  for (const [y, size] of [[h + 0.3, 0.05], [h * 0.55, 0.038]] as const) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: LAVA_HEX, toneMapped: false }));
    lamp.position.y = y;
    group.add(lamp);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sprite, color: LAVA_HEX, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    s.scale.set(size, size, 1);
    s.position.y = y;
    s.name = `AntennaBeacon_${y > h ? 'Top' : 'Mid'}`;
    s.renderOrder = 10;
    group.add(s);
    beacons.push(s);
  }
  return group;
}

/** 22m 송전탑: 반쯤 묻혀 기울어진 격자 철탑 + 늘어진 전선 팔. */
function buildTransmissionPylon(config: ExteriorZonesConfig): THREE.Group {
  const lm = config.landmarks;
  const group = new THREE.Group();
  group.name = 'TransmissionPylon';
  const steelMat = new THREE.MeshStandardMaterial({ color: '#6A6F76', roughness: 0.55, metalness: 0.7 });
  const mast = buildLatticeMast(lm.pylonHeightMeters, 3.2, 0.5, steelMat);
  // 가로 팔 2단
  for (const [y, w] of [[0.72, 9], [0.86, 6.5]] as const) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, 0.3), steelMat);
    arm.position.y = lm.pylonHeightMeters * y;
    mast.add(arm);
    for (const side of [-1, 1]) {
      const insulator = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 8), new THREE.MeshStandardMaterial({ color: '#B9C2C8', roughness: 0.3 }));
      insulator.position.set(side * w * 0.45, lm.pylonHeightMeters * y - 0.6, 0);
      mast.add(insulator);
    }
  }
  mast.position.y = -lm.pylonHeightMeters * 0.12; // 밑동 12% 매몰
  mast.rotation.z = 0.16;
  mast.rotation.x = -0.05;
  group.add(mast);
  group.position.set(PYLON_OFFSET_X, 0, lm.pylonZ);
  const drift = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: DRIFT_HEX, roughness: 1 }));
  drift.scale.set(5, 1.2, 5);
  group.add(drift);
  return group;
}

/** 원거리 칼데라 실루엣 (−240m) + 거대한 연기 기둥. 물리 없음. */
function buildCaldera(config: ExteriorZonesConfig, timed: Array<(t: number) => void>): THREE.Group {
  const lm = config.landmarks;
  const group = new THREE.Group();
  group.name = 'CalderaSilhouette';
  group.position.set(0, 0, lm.calderaZ);
  const rock = new THREE.MeshStandardMaterial({ color: DRIFT_HEX, roughness: 1, flatShading: true });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(38, 120, 70, 28, 3, true), rock);
  const p = cone.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 1 + 0.08 * Math.sin(a * 7) + 0.05 * Math.sin(a * 13 + 1);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * (p.getY(i) > 0 ? 1 + 0.12 * Math.sin(a * 5) : 1), p.getZ(i) * k);
  }
  cone.geometry.computeVertexNormals();
  cone.position.y = 30;
  group.add(cone);
  // 분화구 안쪽 붉은 빛
  const vent = new THREE.Mesh(new THREE.CircleGeometry(36, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: LAVA_HEX, toneMapped: false, fog: true }));
  vent.position.y = 62;
  group.add(vent);
  // 연기 기둥: 큰 입자 순환
  const count = 60;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seeds.set([Math.sin(i * 12.9898) * 14, Math.cos(i * 78.233) * 14, i / count, 0.6 + ((i * 17) % 10) / 20], i * 4);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 160, 0), 200);
  const smoke = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      varying float vAlpha;
      varying float vT;
      void main() {
        float t = fract(uTime * 0.012 * aSeed.w + aSeed.z);
        vec3 p = vec3(aSeed.x * (1.0 + t * 3.0) + t * t * 60.0, 60.0 + t * 230.0, aSeed.y * (1.0 + t * 3.0));
        vAlpha = smoothstep(0.0, 0.08, t) * (1.0 - t);
        vT = t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (9000.0 + 22000.0 * t) / max(1.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vT;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.15, d) * vAlpha * 0.35;
        vec3 col = mix(vec3(0.33, 0.26, 0.22), vec3(0.55, 0.53, 0.5), vT);
        gl_FragColor = vec4(col, a);
      }`,
  });
  group.add(new THREE.Points(geo, smoke));
  timed.push((t) => {
    smoke.uniforms.uTime.value = t;
  });
  return group;
}

/** 사각 격자 철탑: 네 기둥 + 층마다 가로대·X자 가새. 위로 갈수록 좁아진다. */
function buildLatticeMast(height: number, baseHalf: number, topHalf: number, material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const levels = Math.max(4, Math.round(height / 2.2));
  const halfAt = (y: number): number => THREE.MathUtils.lerp(baseHalf, topHalf, y / height);
  const corner = (y: number, sx: number, sz: number): THREE.Vector3 => new THREE.Vector3(sx * halfAt(y), y, sz * halfAt(y));
  const strut = (a: THREE.Vector3, b: THREE.Vector3, r: number): void => {
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 5), material);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(m);
  };
  const corners: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sz] of corners) strut(corner(0, sx, sz), corner(height, sx, sz), 0.07);
  for (let l = 0; l < levels; l++) {
    const y0 = (l / levels) * height;
    const y1 = ((l + 1) / levels) * height;
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 4];
      strut(corner(y1, ax, az), corner(y1, bx, bz), 0.035);
      strut(corner(y0, ax, az), corner(y1, bx, bz), 0.025);
    }
  }
  return group;
}

let beaconTex: THREE.Texture | null = null;

/** 유도등 번짐 텍스처 (방사형 그라데이션). */
function beaconTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  if (beaconTex) return beaconTex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  beaconTex = new THREE.CanvasTexture(canvas);
  return beaconTex;
}
