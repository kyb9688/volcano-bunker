import * as THREE from 'three';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const GRAVITY = -9.81;

/**
 * 고정 크기 입자 버퍼 (CPU 적분 + 셰이더 표시). 크기·투명도는 수명 비율로 줄어든다.
 * 스파크(가산 합성)와 파열 먼지(일반 합성)에 같이 쓴다.
 */
class ParticleBuffer {
  readonly points: THREE.Points;
  private readonly capacity: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly drag: number;
  private readonly gravityScale: number;
  private cursor = 0;

  constructor(capacity: number, color: THREE.ColorRepresentation, additive: boolean, drag: number, gravityScale: number) {
    this.capacity = capacity;
    this.drag = drag;
    this.gravityScale = gravityScale;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity).fill(1);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uColor: { value: new THREE.Color(color) }, uHot: { value: additive ? 1 : 0 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * 300.0 / max(0.05, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uHot;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.5, 0.0, d);
          vec3 c = mix(uColor, vec3(1.0, 0.92, 0.75), uHot * core * core);
          gl_FragColor = vec4(c * (1.0 + uHot), core * vAlpha);
        }`,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
  }

  emit(origin: Vec3Like, velocity: THREE.Vector3, lifeSec: number, sizeMeters: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.pos.set([origin.x, origin.y, origin.z], i * 3);
    this.vel.set([velocity.x, velocity.y, velocity.z], i * 3);
    this.life[i] = lifeSec;
    this.maxLife[i] = lifeSec;
    this.size[i] = sizeMeters;
    this.alpha[i] = 1;
  }

  update(dt: number): number {
    let alive = 0;
    const damp = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      alive++;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] += GRAVITY * this.gravityScale * dt;
      this.vel[k] *= damp;
      this.vel[k + 1] *= damp;
      this.vel[k + 2] *= damp;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(0.01, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.alpha[i] = Math.max(0, this.life[i] / this.maxLife[i]);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    return alive;
  }
}

interface Chip {
  readonly mesh: THREE.Mesh;
  readonly vel: THREE.Vector3;
  readonly spin: THREE.Vector3;
  life: number;
}

interface Ring {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  age: number;
  radius: number;
  active: boolean;
}

const RING_DURATION = 0.38;

/**
 * 타격 피드백 VFX 묶음.
 * - 균열 타격: 작은 암석 부스러기(물리 없는 가벼운 탄도) + #FF4D1A 열기 스파크
 * - 파열: 재 먼지 구름 + 스파크 다발
 * - Tier 3: 붉은 열기 충격파 링 (전이 반경까지 퍼짐)
 * - 공압 해머: 바닥 충격파 링(주황) + 껍질이 깨진 자리의 정화 파동(청록·초록 링 + 초록 입자)
 */
export class ImpactVfx {
  readonly root = new THREE.Group();

  private readonly rng: RandomSource;
  private readonly sparks: ParticleBuffer;
  private readonly dust: ParticleBuffer;
  /** 1단계 정화 파동의 청록·초록 입자. */
  private readonly leaves: ParticleBuffer;
  private readonly chips: Chip[] = [];
  private readonly rings: Ring[] = [];
  private chipCursor = 0;
  private readonly v = new THREE.Vector3();

  constructor(rng: RandomSource = Math.random) {
    this.rng = rng;
    this.root.name = 'ImpactVfx';
    this.sparks = new ParticleBuffer(256, VolcanicPaletteTokens.HeatDangerOrange.hex.min, true, 2.2, 0.55);
    this.dust = new ParticleBuffer(160, '#A39D93', false, 3.2, -0.04);
    this.leaves = new ParticleBuffer(192, '#7CFFB4', true, 1.6, 0.3);
    this.root.add(this.sparks.points, this.dust.points, this.leaves.points);

    const chipGeometry = new THREE.TetrahedronGeometry(1, 0);
    const chipMaterial = new THREE.MeshStandardMaterial({ color: '#8E887F', roughness: 0.95, flatShading: true });
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(chipGeometry, chipMaterial);
      mesh.visible = false;
      this.root.add(mesh);
      this.chips.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
    const ringGeometry = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeometry, material);
      mesh.visible = false;
      this.root.add(mesh);
      this.rings.push({ mesh, material, age: 0, radius: 1, active: false });
    }
  }

  /** 균열 타격: 부스러기 N개 + 열기 스파크. 법선 방향 반구로 튄다. */
  strikeBurst(point: Vec3Like, normal: Vec3Like, chipCount: number, sparkCount: number, stage: number, chipColor?: THREE.Color): void {
    for (let i = 0; i < chipCount; i++) {
      const chip = this.chips[this.chipCursor];
      this.chipCursor = (this.chipCursor + 1) % this.chips.length;
      this.hemisphere(normal, 1.4 + this.rng() * 1.6);
      chip.vel.copy(this.v).add({ x: 0, y: 1.2, z: 0 });
      chip.spin.set(this.rng() * 18 - 9, this.rng() * 18 - 9, this.rng() * 18 - 9);
      chip.life = 0.55 + this.rng() * 0.3;
      chip.mesh.position.set(point.x, point.y, point.z);
      chip.mesh.scale.setScalar(0.012 + this.rng() * 0.014);
      if (chipColor) (chip.mesh.material as THREE.MeshStandardMaterial).color.copy(chipColor);
      chip.mesh.visible = true;
    }
    const heat = stage >= 2 ? 1.5 : 1;
    for (let i = 0; i < sparkCount * heat; i++) {
      this.hemisphere(normal, (2 + this.rng() * 3.5) * heat);
      this.sparks.emit(point, this.v.clone(), 0.18 + this.rng() * 0.25, 0.012 + this.rng() * 0.01);
    }
  }

  /** 파열: 재 먼지 + 큰 스파크 다발. */
  shatterBurst(center: Vec3Like, radius: number, height: number): void {
    for (let i = 0; i < 26; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = this.rng() * radius;
      const origin = { x: center.x + Math.cos(a) * r, y: center.y + this.rng() * height, z: center.z + Math.sin(a) * r };
      this.v.set(Math.cos(a) * (0.6 + this.rng()), 0.4 + this.rng() * 0.9, Math.sin(a) * (0.6 + this.rng()));
      this.dust.emit(origin, this.v.clone(), 0.7 + this.rng() * 0.6, 0.09 + this.rng() * 0.1);
    }
    for (let i = 0; i < 40; i++) {
      this.hemisphere({ x: 0, y: 1, z: 0 }, 2.5 + this.rng() * 4);
      this.sparks.emit({ x: center.x, y: center.y + height * 0.5, z: center.z }, this.v.clone(), 0.25 + this.rng() * 0.35, 0.014 + this.rng() * 0.012);
    }
  }

  /** Tier 3 열기 충격파 링. */
  heatShockwave(center: Vec3Like, radius: number): void {
    this.spawnRing(center, radius, VolcanicPaletteTokens.HeatDangerOrange.hex.min, Math.max(0.03, center.y * 0.3));
  }

  /** 공압 해머 바닥 타격 충격파 링 (반경 = 해머 타격 반경). */
  hammerShockwave(center: Vec3Like, radius: number): void {
    this.spawnRing(center, radius, '#FFB37A', Math.max(0.03, center.y + 0.035));
  }

  /** 바닥 껍질이 깨져 1단계 정화 풀밭이 드러날 때 퍼지는 청록·초록 파동 링 + 솟는 초록 입자. */
  purifyBurst(center: Vec3Like, radius: number): void {
    this.spawnRing(center, radius, '#6CFFB0', Math.max(0.02, center.y + 0.03));
    for (let i = 0; i < 16; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = this.rng() * radius * 0.55;
      const origin = { x: center.x + Math.cos(a) * r, y: center.y + 0.06, z: center.z + Math.sin(a) * r };
      this.v.set(Math.cos(a) * (0.3 + this.rng() * 0.6), 1.0 + this.rng() * 1.4, Math.sin(a) * (0.3 + this.rng() * 0.6));
      this.leaves.emit(origin, this.v.clone(), 0.5 + this.rng() * 0.5, 0.014 + this.rng() * 0.012);
    }
  }

  update(dt: number): void {
    this.sparks.update(dt);
    this.dust.update(dt);
    this.leaves.update(dt);
    for (const chip of this.chips) {
      if (!chip.mesh.visible) continue;
      chip.life -= dt;
      if (chip.life <= 0) {
        chip.mesh.visible = false;
        continue;
      }
      chip.vel.y += GRAVITY * dt;
      chip.mesh.position.addScaledVector(chip.vel, dt);
      if (chip.mesh.position.y < 0.01) {
        chip.mesh.position.y = 0.01;
        chip.vel.y = Math.abs(chip.vel.y) * 0.3;
        chip.vel.x *= 0.6;
        chip.vel.z *= 0.6;
      }
      chip.mesh.rotation.x += chip.spin.x * dt;
      chip.mesh.rotation.y += chip.spin.y * dt;
    }
    for (const ring of this.rings) {
      if (!ring.active) continue;
      ring.age += dt;
      const t = ring.age / RING_DURATION;
      if (t >= 1) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      const eased = 1 - Math.pow(1 - t, 3);
      ring.mesh.scale.setScalar(Math.max(0.05, ring.radius * eased));
      ring.material.opacity = (1 - t) * 0.9;
    }
  }

  get activeRingCount(): number {
    return this.rings.filter((r) => r.active).length;
  }

  /** 링 풀에서 하나 꺼내 지정한 색·위치로 충격파 링을 켠다. */
  private spawnRing(center: Vec3Like, radius: number, color: THREE.ColorRepresentation, y: number): void {
    const ring = this.rings.find((r) => !r.active) ?? this.rings.reduce((a, b) => (a.age > b.age ? a : b));
    ring.active = true;
    ring.age = 0;
    ring.radius = radius;
    ring.material.color.set(color);
    ring.mesh.position.set(center.x, y, center.z);
    ring.mesh.scale.setScalar(0.05);
    ring.mesh.visible = true;
  }

  /** 법선 쪽 반구 무작위 방향 × 속력 → this.v */
  private hemisphere(normal: Vec3Like, speed: number): void {
    this.v.set(this.rng() * 2 - 1, this.rng() * 2 - 1, this.rng() * 2 - 1).normalize();
    const n = normal as THREE.Vector3Like;
    if (this.v.x * n.x + this.v.y * n.y + this.v.z * n.z < 0) this.v.multiplyScalar(-1);
    this.v.multiplyScalar(speed);
  }
}
