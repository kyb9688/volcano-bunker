import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import { VerticalClueType } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { PartShellConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

type RapierModule = typeof RAPIER;

/**
 * 석화 파츠 위 2.5~4.0m 수직 단서. 0.8m 드론 눈높이에서도 재 둔덕 너머로 보이도록 세로로 솟는다.
 * 높이 = lerp(clueHeightMin, clueHeightMax, 종류별 비율).
 */
const CLUE_HEIGHT_FRACTION: Readonly<Record<VerticalClueType, number>> = {
  ProtrudingPipeWithSteam: 0.2,
  BuriedVehicleChassis: 0.07,
  SubstationAntennaWithLight: 0.73,
  ThermalLightBeam: 1,
  ThermalLightBeamAndSteam: 1,
};

export function evaluateClueHeight(type: VerticalClueType, shell: PartShellConfig): number {
  return THREE.MathUtils.lerp(shell.clueHeightMinMeters, shell.clueHeightMaxMeters, CLUE_HEIGHT_FRACTION[type]);
}

export interface VerticalClue {
  readonly type: VerticalClueType;
  readonly root: THREE.Group;
  /** 단서 꼭대기 높이 (노드 바닥 기준, m). */
  readonly heightMeters: number;
  /** 단서의 물리 기둥 (드론이 통과하지 않게). 빛기둥·증기만 있는 단서는 없음. */
  readonly colliders: readonly RAPIER.Collider[];
  update(timeSec: number): void;
  setActive(active: boolean): void;
  dispose(world: RAPIER.World): void;
}

interface ClueBuild {
  readonly height: number;
  readonly root: THREE.Group;
  readonly timed: THREE.ShaderMaterial[];
  readonly blinkers: Array<{ mesh: THREE.Mesh; hz: number }>;
  /** 물리 기둥: 노드 기준 국소 좌표 (반높이·반지름·중심). */
  readonly pillars: Array<{ halfHeight: number; radius: number; x: number; y: number; z: number; tiltX: number; tiltZ: number }>;
}

/** 단서 종류 → 메시·물리 기둥. 단서는 파츠 껍질에서 offset만큼 비껴 세워 치즐 조준선을 가리지 않는다. */
export function buildVerticalClue(
  rapier: RapierModule,
  world: RAPIER.World,
  type: VerticalClueType,
  shell: PartShellConfig,
  origin: THREE.Vector3,
  rng: RandomSource,
): VerticalClue {
  const height = evaluateClueHeight(type, shell);
  const offset = shell.radiusMeters + 0.45;
  const build: ClueBuild = { height, root: new THREE.Group(), timed: [], blinkers: [], pillars: [] };
  build.root.name = `VerticalClue_${type}`;
  const side = rng() < 0.5 ? -1 : 1;
  const ox = side * offset;
  switch (type) {
    case VerticalClueType.ProtrudingPipeWithSteam:
      addPipe(build, ox, 0, height, 0.13, 0.12);
      addSteamColumn(build, ox + Math.sin(0.12) * height * 0.02, height, height + 1.8, 0.18);
      break;
    case VerticalClueType.BuriedVehicleChassis:
      addChassis(build, ox, height);
      break;
    case VerticalClueType.SubstationAntennaWithLight:
      addAntenna(build, ox, height);
      break;
    case VerticalClueType.ThermalLightBeam:
      addLightBeam(build, 0, height, VolcanicPaletteTokens.HeatDangerOrange.hex.min, 0.32);
      addLightBeam(build, 0, height * 0.7, VolcanicPaletteTokens.RestorationCyan.hex.min, 0.12);
      break;
    case VerticalClueType.ThermalLightBeamAndSteam:
      addLightBeam(build, 0, height, VolcanicPaletteTokens.RestorationCyan.hex.min, 0.3);
      addLightBeam(build, 0, height * 0.8, VolcanicPaletteTokens.HeatDangerOrange.hex.min, 0.14);
      addSteamColumn(build, ox * 0.8, shell.heightMeters, height, 0.32);
      addSteamColumn(build, -ox * 0.8, shell.heightMeters, height * 0.85, 0.26);
      break;
  }

  const colliders: RAPIER.Collider[] = [];
  const q = new THREE.Quaternion();
  for (const p of build.pillars) {
    q.setFromEuler(new THREE.Euler(p.tiltX, 0, p.tiltZ));
    const desc = rapier.ColliderDesc.cylinder(p.halfHeight, p.radius)
      .setTranslation(origin.x + p.x, origin.y + p.y, origin.z + p.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCollisionGroups(GROUPS_WORLD)
      .setSolverGroups(GROUPS_WORLD);
    colliders.push(world.createCollider(desc));
  }

  return {
    type,
    root: build.root,
    heightMeters: height,
    colliders,
    update(timeSec: number): void {
      for (const m of build.timed) m.uniforms.uTime.value = timeSec;
      for (const b of build.blinkers) {
        const on = Math.sin(timeSec * Math.PI * 2 * b.hz) > 0;
        (b.mesh.material as THREE.MeshBasicMaterial).opacity = on ? 1 : 0.15;
      }
    },
    setActive(active: boolean): void {
      build.root.visible = active;
      for (const c of colliders) c.setEnabled(active);
    },
    dispose(w: RAPIER.World): void {
      for (const c of colliders) w.removeCollider(c, false);
      build.root.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
    },
  };
}

const rust = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: '#5E4A3C', roughness: 0.75, metalness: 0.55 });
const steel = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: '#6E737B', roughness: 0.5, metalness: 0.7 });

/** 재 속에서 비스듬히 솟은 녹슨 배관 + 끝의 플랜지. */
function addPipe(b: ClueBuild, x: number, z: number, height: number, radius: number, tilt: number): void {
  const len = height / Math.cos(tilt);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 14, 1, true), rust());
  (pipe.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  pipe.position.set(x - Math.sin(tilt) * len * 0.5, height * 0.5, z);
  pipe.rotation.z = tilt;
  b.root.add(pipe);
  const flange = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.15, radius * 0.25, 6, 16).rotateX(Math.PI / 2), rust());
  flange.position.set(x - Math.sin(tilt) * len, height, z);
  flange.rotation.z = tilt;
  b.root.add(flange);
  // 재에 묻힌 밑동 둔덕
  const mound = new THREE.Mesh(new THREE.ConeGeometry(radius * 3.2, 0.25, 14), new THREE.MeshStandardMaterial({ color: '#BEB9AF', roughness: 1 }));
  mound.position.set(x, 0.1, z);
  b.root.add(mound);
  b.pillars.push({ halfHeight: len * 0.5, radius, x: x - Math.sin(tilt) * len * 0.5, y: height * 0.5, z, tiltX: 0, tiltZ: tilt });
}

/** 반쯤 묻혀 앞부분이 하늘로 들린 차량 섀시 (사다리꼴 프레임 + 바퀴 축). */
function addChassis(b: ClueBuild, x: number, height: number): void {
  const group = new THREE.Group();
  const tilt = 0.32;
  const len = height / Math.cos(tilt);
  const frameMat = rust();
  for (const side of [-0.42, 0.42]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, len, 0.18), frameMat);
    rail.position.set(side, len / 2, 0);
    group.add(rail);
  }
  for (let i = 1; i <= 4; i++) {
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 0.12), frameMat);
    cross.position.set(0, (len * i) / 4.4, 0);
    group.add(cross);
  }
  const tireMat = new THREE.MeshStandardMaterial({ color: '#1F1E1C', roughness: 0.95 });
  for (const side of [-0.62, 0.62]) {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.12, 8, 18).rotateY(Math.PI / 2), tireMat);
    tire.position.set(side, len * 0.82, 0.05);
    group.add(tire);
  }
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.22), steel());
  bumper.position.set(0, len, 0);
  group.add(bumper);
  group.position.set(x, -0.05, 0);
  group.rotation.x = -tilt;
  b.root.add(group);
  b.pillars.push({ halfHeight: len * 0.5, radius: 0.55, x, y: height * 0.5, z: -Math.sin(tilt) * len * 0.5, tiltX: -tilt, tiltZ: 0 });
}

/** 변전소 안테나 마스트 + 가로대 + 청록 점멸등. */
function addAntenna(b: ClueBuild, x: number, height: number): void {
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, height, 8), steel());
  mast.position.set(x, height / 2, 0);
  b.root.add(mast);
  for (const [y, w] of [[0.55, 0.9], [0.78, 0.6]] as const) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 0.04), steel());
    bar.position.set(x, height * y, 0);
    bar.rotation.z = 0.18;
    b.root.add(bar);
  }
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 8, 0, Math.PI * 2, 0, Math.PI / 3), steel());
  dish.position.set(x + 0.12, height * 0.66, 0);
  dish.rotation.z = -1.2;
  b.root.add(dish);
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 12, 8),
    new THREE.MeshBasicMaterial({ color: VolcanicPaletteTokens.RestorationCyan.hex.min, transparent: true, toneMapped: false }),
  );
  lamp.position.set(x, height + 0.06, 0);
  b.root.add(lamp);
  b.blinkers.push({ mesh: lamp, hz: 1.6 });
  b.pillars.push({ halfHeight: height / 2, radius: 0.07, x, y: height / 2, z: 0 , tiltX: 0, tiltZ: 0 });
}

/** 위로 갈수록 옅어지는 가산 혼합 빛기둥 (껍질 틈에서 새는 열·코어 빛). */
function addLightBeam(b: ClueBuild, x: number, height: number, hex: string, radius: number): void {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(hex) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float fade = pow(1.0 - vUv.y, 1.4);
        float ripple = 0.8 + 0.2 * sin(vUv.y * 22.0 - uTime * 5.0);
        float edge = 0.55 + 0.45 * sin(vUv.x * 6.2831 * 3.0 + uTime * 1.3);
        gl_FragColor = vec4(uColor * 1.6, fade * ripple * edge * 0.55);
      }`,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.7, radius, height, 20, 1, true).translate(0, height / 2, 0), material);
  beam.position.x = x;
  beam.renderOrder = 2;
  b.root.add(beam);
  b.timed.push(material);
}

/** 하얀 증기 기둥: 셰이더로 순환하는 입자 (CPU 갱신 없음). */
function addSteamColumn(b: ClueBuild, x: number, baseY: number, topY: number, spread: number): void {
  const count = 26;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = (Math.sin(i * 12.9898) * 0.5) * spread;
    seeds[i * 4 + 1] = (Math.cos(i * 78.233) * 0.5) * spread;
    seeds[i * 4 + 2] = (i / count + Math.sin(i * 3.7) * 0.1 + 1) % 1;
    seeds[i * 4 + 3] = 0.7 + ((i * 37) % 10) / 20;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, (baseY + topY) / 2, 0), topY);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uBase: { value: baseY }, uTop: { value: topY }, uX: { value: x } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uBase;
      uniform float uTop;
      uniform float uX;
      varying float vAlpha;
      void main() {
        float t = fract(uTime * 0.22 * aSeed.w + aSeed.z);
        float widen = 1.0 + t * 2.2;
        vec3 p = vec3(uX + aSeed.x * widen + sin(uTime * 0.9 + aSeed.z * 9.0) * 0.12 * t, mix(uBase, uTop, t), aSeed.y * widen);
        vAlpha = smoothstep(0.0, 0.12, t) * (1.0 - t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (140.0 + 260.0 * t) / max(0.3, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.05, d) * vAlpha * 0.5;
        gl_FragColor = vec4(vec3(0.95, 0.95, 0.93), a);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'SteamColumn';
  points.renderOrder = 3;
  b.root.add(points);
  b.timed.push(material);
}
