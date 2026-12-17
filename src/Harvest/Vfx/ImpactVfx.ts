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
 */
export class ImpactVfx {
  readonly root = new THREE.Group();

  private readonly rng: RandomSource;
  private readonly sparks: ParticleBuffer;
  private readonly dust: ParticleBuffer;
  private readonly chips: Chip[] = [];
  private readonly rings: Ring[] = [];
  private chipCursor = 0;
  private readonly v = new THREE.Vector3();
  private readonly flash: THREE.PointLight;
  private flashPeak = 0;
  private flashDuration = 0;
  private flashRemaining = 0;
  private flashCount = 0;
  private lastShatter = { embers: 0, dust: 0 };

  constructor(rng: RandomSource = Math.random) {
    this.rng = rng;
    this.root.name = 'ImpactVfx';
    this.sparks = new ParticleBuffer(256, VolcanicPaletteTokens.HeatDangerOrange.hex.min, true, 2.2, 0.55);
    this.dust = new ParticleBuffer(160, '#A39D93', false, 3.2, -0.04);
    this.root.add(this.sparks.points, this.dust.points);
    this.flash = new THREE.PointLight('#FF9436', 0, 4.5, 2);
    this.flash.name = 'ImpactFlashLight';
    this.root.add(this.flash);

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

  /**
   * 파열: 재 먼지 + 주황 불씨(엠버) 다발. 대규모 개편: 불씨 20개 이상·먼지 수를 설정값으로.
   * 불씨는 위로 솟았다가 천천히 식으며 떨어진다.
   */
  shatterBurst(center: Vec3Like, radius: number, height: number, emberCount = 40, dustCount = 26): void {
    this.lastShatter = { embers: emberCount, dust: dustCount };
    for (let i = 0; i < dustCount; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = this.rng() * radius;
      const origin = { x: center.x + Math.cos(a) * r, y: center.y + this.rng() * height, z: center.z + Math.sin(a) * r };
      this.v.set(Math.cos(a) * (0.6 + this.rng()), 0.4 + this.rng() * 0.9, Math.sin(a) * (0.6 + this.rng()));
      this.dust.emit(origin, this.v.clone(), 0.7 + this.rng() * 0.6, 0.09 + this.rng() * 0.1);
    }
    for (let i = 0; i < emberCount; i++) {
      this.hemisphere({ x: 0, y: 1, z: 0 }, 2.5 + this.rng() * 4);
      this.sparks.emit({ x: center.x, y: center.y + height * 0.5, z: center.z }, this.v.clone(), 0.25 + this.rng() * 0.35, 0.014 + this.rng() * 0.012);
    }
  }

  /**
   * ImpactFlashLight: 타격 순간 0.06s 동안 주변 지면을 비추는 따뜻한 주황 점광원 (#FF9436, 세기 6).
   * 하나를 재사용하고, 남은 시간 비율로 세기를 줄인다.
   */
  impactFlash(point: Vec3Like, color: THREE.ColorRepresentation, intensity: number, durationSec: number, distanceMeters: number): void {
    const l = this.flash;
    l.color.set(color);
    l.distance = distanceMeters;
    l.position.set(point.x, point.y + 0.25, point.z);
    this.flashPeak = intensity;
    this.flashDuration = durationSec;
    this.flashRemaining = durationSec;
    l.intensity = intensity;
    l.visible = true;
    this.flashCount++;
  }

  /** 검증용: 마지막 파열의 불씨·먼지 수. */
  get lastShatterBurst(): { embers: number; dust: number } {
    return this.lastShatter;
  }

  /** 검증용: 섬광 상태. */
  get flashState(): { active: boolean; intensity: number; count: number; color: string } {
    return { active: this.flashRemaining > 0, intensity: this.flash.intensity, count: this.flashCount, color: `#${this.flash.color.getHexString().toUpperCase()}` };
  }

  /** Tier 3 열기 충격파 링. */
  heatShockwave(center: Vec3Like, radius: number): void {
    const ring = this.rings.find((r) => !r.active) ?? this.rings.reduce((a, b) => (a.age > b.age ? a : b));
    ring.active = true;
    ring.age = 0;
    ring.radius = radius;
    ring.mesh.position.set(center.x, Math.max(0.03, center.y * 0.3), center.z);
    ring.mesh.visible = true;
  }

  update(dt: number): void {
    if (this.flashRemaining > 0) {
      this.flashRemaining = Math.max(0, this.flashRemaining - dt);
      const t = this.flashDuration > 0 ? this.flashRemaining / this.flashDuration : 0;
      this.flash.intensity = this.flashPeak * t * t;
      // 밝기 0이어도 광원 수(셰이더 변형)가 바뀌지 않게 보이기 상태는 그대로 둔다
    }
    this.sparks.update(dt);
    this.dust.update(dt);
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

  /** 법선 쪽 반구 무작위 방향 × 속력 → this.v */
  private hemisphere(normal: Vec3Like, speed: number): void {
    this.v.set(this.rng() * 2 - 1, this.rng() * 2 - 1, this.rng() * 2 - 1).normalize();
    const n = normal as THREE.Vector3Like;
    if (this.v.x * n.x + this.v.y * n.y + this.v.z * n.z < 0) this.v.multiplyScalar(-1);
    this.v.multiplyScalar(speed);
  }
}
