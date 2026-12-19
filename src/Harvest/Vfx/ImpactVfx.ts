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
  floorY: number;
}

interface Ring {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  age: number;
  radius: number;
  active: boolean;
}

const RING_DURATION = 0.38;

interface GroundRing {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  age: number;
  duration: number;
  active: boolean;
}

interface GroundFlash {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  age: number;
  duration: number;
  active: boolean;
}

/**
 * 바닥 임팩트 섬광 (가산 블렌딩): 타격 순간 하얀-노란 중심이 번쩍이고, 얇은 금빛 테두리가 바깥으로 튀어 나가며 0.08s 만에 꺼진다.
 */
function createGroundFlashMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'ImpactGroundFlash',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: { uT: { value: 0 }, uPower: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uT;
      uniform float uPower;
      varying vec2 vUv;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float fade = (1.0 - uT) * (1.0 - uT);
        float core = exp(-r * r * 14.0) * fade;
        float front = mix(0.25, 1.0, 1.0 - pow(1.0 - uT, 2.0));
        float rim = smoothstep(0.09, 0.0, abs(r - front)) * (1.0 - uT);
        // 절제된 짧은 금속 스파크 섬광 (화면을 덮는 과한 원판 발광 방지)
        vec3 col = vec3(1.0, 0.84, 0.56) * core * 0.32 + vec3(1.0, 0.64, 0.22) * rim * 0.42;
        gl_FragColor = vec4(col * uPower, 1.0);
      }`,
  });
}

/**
 * 지면 방사형 충격파 데칼: 밝은 충격 테두리가 바깥으로 퍼지고, 안쪽은 재 먼지 얼룩이 남았다가 사라진다.
 * uHeat가 클수록(깊은 균열·파괴) 테두리 안쪽이 주황으로 달아오른다.
 */
function createGroundRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { uT: { value: 0 }, uHeat: { value: 0 }, uSeed: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uT;
      uniform float uHeat;
      uniform float uSeed;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed * 17.0) * 43758.5453); }
      void main() {
        float r = length(vUv);
        float a = atan(vUv.y, vUv.x);
        // 테두리를 각도마다 살짝 울퉁불퉁하게 (완벽한 원 금지)
        float wobble = (hash(vec2(floor(a * 7.0), 1.0)) - 0.5) * 0.08;
        float front = mix(0.18, 0.98, 1.0 - pow(1.0 - uT, 3.0)) + wobble;
        float ring = smoothstep(0.11, 0.0, abs(r - front)) * (1.0 - uT);
        float soot = smoothstep(front, front * 0.3, r) * (1.0 - smoothstep(0.55, 1.0, uT)) * 0.55;
        float streak = smoothstep(0.6, 1.0, hash(vec2(floor(a * 23.0), 2.0))) * smoothstep(front, 0.0, r) * (1.0 - uT);
        vec3 dust = vec3(0.70, 0.62, 0.52);
        vec3 hot = vec3(1.0, 0.42, 0.12);
        vec3 col = mix(dust, hot, uHeat * (1.0 - uT) * smoothstep(front, front * 0.4, r));
        float alpha = clamp(ring * 0.32 + soot * 0.28 + streak * 0.16, 0.0, 0.48);
        if (alpha < 0.01 || r > 1.0) discard;
        // 은은한 돌가루 파동만 남기고 시야를 가리지 않는다
        vec3 outCol = mix(vec3(0.14, 0.11, 0.09), col, clamp(ring * 0.7 + streak * 0.5, 0.0, 1.0));
        gl_FragColor = vec4(outCol, alpha);
      }`,
  });
}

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
  private readonly groundRings: GroundRing[] = [];
  private groundRingCount = 0;
  private readonly groundFlashes: GroundFlash[] = [];
  private groundFlashCount = 0;
  private groundFlashRadius = 0.55;
  private groundFlashDuration = 0.08;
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

    // 부스러기: 각진 현무암 조각 (어두운 숯빛, 무광)
    const chipGeometry = new THREE.DodecahedronGeometry(1, 0);
    chipGeometry.scale(1, 0.62, 0.85);
    const chipMaterial = new THREE.MeshStandardMaterial({ color: '#3A302B', roughness: 0.92, metalness: 0.04, flatShading: true });
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(chipGeometry, chipMaterial);
      mesh.visible = false;
      this.root.add(mesh);
      this.chips.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0, floorY: 0 });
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
    const decalGeometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const material = createGroundRingMaterial();
      const mesh = new THREE.Mesh(decalGeometry, material);
      mesh.name = 'ShockwaveDecal';
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.root.add(mesh);
      this.groundRings.push({ mesh, material, age: 0, duration: 0.3, active: false });
    }
    for (let i = 0; i < 6; i++) {
      const material = createGroundFlashMaterial();
      const mesh = new THREE.Mesh(decalGeometry, material);
      mesh.name = 'ImpactGroundFlash';
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.root.add(mesh);
      this.groundFlashes.push({ mesh, material, age: 0, duration: 0.08, active: false });
    }
  }

  /** 바닥 임팩트 섬광 기본 반경·지속 (채굴 설정 impactJuice.groundFlash*). */
  configureGroundFlash(radiusMeters: number, durationSec: number): void {
    this.groundFlashRadius = radiusMeters;
    this.groundFlashDuration = durationSec;
  }

  /** 바닥 임팩트 섬광: 가산 블렌딩 원판 (중심 번쩍 + 금빛 테두리), power가 클수록 넓고 밝게. */
  groundFlash(point: Vec3Like, power = 1): void {
    const f = this.groundFlashes.find((x) => !x.active) ?? this.groundFlashes.reduce((a, b) => (a.age / a.duration > b.age / b.duration ? a : b));
    f.active = true;
    f.age = 0;
    f.duration = this.groundFlashDuration;
    f.mesh.position.set(point.x, point.y + 0.008, point.z);
    f.mesh.scale.setScalar(this.groundFlashRadius * (0.75 + 0.5 * power));
    f.material.uniforms.uT.value = 0;
    f.material.uniforms.uPower.value = power;
    f.mesh.visible = true;
    this.groundFlashCount++;
  }

  /** 검증용: 바닥 임팩트 섬광 (띄운 수, 지금 켜진 수). */
  get groundFlashState(): { count: number; active: number; durationSec: number } {
    return { count: this.groundFlashCount, active: this.groundFlashes.filter((f) => f.active).length, durationSec: this.groundFlashDuration };
  }

  /** 균열 타격: 부스러기 N개 + 열기 스파크. 법선 방향 반구로 튄다. */
  strikeBurst(point: Vec3Like, normal: Vec3Like, chipCount: number, sparkCount: number, stage: number, chipColor?: THREE.Color): void {
    this.groundFlash(point, stage >= 3 ? 1.25 : stage >= 2 ? 1.1 : 1);
    for (let i = 0; i < chipCount; i++) {
      const chip = this.chips[this.chipCursor];
      this.chipCursor = (this.chipCursor + 1) % this.chips.length;
      this.hemisphere(normal, 1.4 + this.rng() * 1.6);
      chip.vel.copy(this.v).add({ x: 0, y: 1.2, z: 0 });
      chip.spin.set(this.rng() * 18 - 9, this.rng() * 18 - 9, this.rng() * 18 - 9);
      chip.life = 0.55 + this.rng() * 0.3;
      chip.mesh.position.set(point.x, point.y, point.z);
      chip.floorY = point.y - 0.015;
      // 깊은 균열일수록 굵은 조각 (2타: 셀 모서리가 깨져 떨어진다)
      chip.mesh.scale.setScalar((0.012 + this.rng() * 0.016) * (stage >= 2 ? 1.5 : 1));
      if (chipColor) (chip.mesh.material as THREE.MeshStandardMaterial).color.copy(chipColor);
      chip.mesh.visible = true;
    }
    const heat = stage >= 2 ? 1.5 : 1;
    for (let i = 0; i < sparkCount * heat; i++) {
      this.hemisphere(normal, (2 + this.rng() * 3.5) * heat);
      this.sparks.emit(point, this.v.clone(), 0.18 + this.rng() * 0.25, 0.012 + this.rng() * 0.01);
    }
  }

  /** 잔열 없는 초기 균열(stage 1~3): 타격점에서 낮게 퍼지는 회색 돌가루. */
  stoneDust(point: Vec3Like, normal: Vec3Like, count: number): void {
    for (let i = 0; i < count; i++) {
      this.hemisphere(normal, 0.35 + this.rng() * 0.5);
      this.v.y = Math.min(this.v.y, 0.55);
      this.dust.emit(point, this.v.clone(), 0.45 + this.rng() * 0.35, 0.035 + this.rng() * 0.035);
    }
  }

  /**
   * 파열: 재 먼지 + 주황 불씨(엠버) 다발. 대규모 개편: 불씨 20개 이상·먼지 수를 설정값으로.
   * 불씨는 위로 솟았다가 천천히 식으며 떨어진다.
   */
  shatterBurst(center: Vec3Like, radius: number, height: number, emberCount = 40, dustCount = 26): void {
    this.lastShatter = { embers: emberCount, dust: dustCount };
    this.groundFlash({ x: center.x, y: center.y, z: center.z }, 1.8);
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

  /** 검증용: 섬광 상태 (peak = 발동 순간 설정 세기, intensity = 현재 감쇄 중 세기). */
  get flashState(): { active: boolean; intensity: number; peak: number; count: number; color: string } {
    return { active: this.flashRemaining > 0, intensity: this.flash.intensity, peak: this.flashPeak, count: this.flashCount, color: `#${this.flash.color.getHexString().toUpperCase()}` };
  }

  /**
   * 수정사항 #2: 타격 지점 지면 방사형 충격파 링 데칼. stage 1~3 균열, 4 파괴(먼지 링).
   * 바닥 면 위 아주 살짝 떠서(폴리곤 오프셋) 지형과 겹쳐 깜빡이지 않는다.
   */
  shockwaveRing(point: Vec3Like, radius: number, durationSec: number, stage: number): void {
    const ring = this.groundRings.find((r) => !r.active) ?? this.groundRings.reduce((a, b) => (a.age / a.duration > b.age / b.duration ? a : b));
    ring.active = true;
    ring.age = 0;
    ring.duration = durationSec;
    ring.mesh.position.set(point.x, point.y + 0.006, point.z);
    ring.mesh.scale.setScalar(radius);
    ring.mesh.rotation.y = this.rng() * Math.PI * 2;
    ring.material.uniforms.uHeat.value = stage >= 4 ? 0.85 : stage >= 2 ? 0.55 : 0.2;
    ring.material.uniforms.uSeed.value = this.rng();
    ring.material.uniforms.uT.value = 0;
    ring.mesh.visible = true;
    this.groundRingCount++;
  }

  /** 검증용: 지금까지 띄운 지면 충격파 링 수. */
  get shockwaveCount(): number {
    return this.groundRingCount;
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
      if (chip.mesh.position.y < chip.floorY) {
        chip.mesh.position.y = chip.floorY;
        chip.vel.y = Math.abs(chip.vel.y) * 0.3;
        chip.vel.x *= 0.6;
        chip.vel.z *= 0.6;
      }
      chip.mesh.rotation.x += chip.spin.x * dt;
      chip.mesh.rotation.y += chip.spin.y * dt;
    }
    for (const f of this.groundFlashes) {
      if (!f.active) continue;
      f.age += dt;
      const t = f.age / f.duration;
      if (t >= 1) {
        f.active = false;
        f.mesh.visible = false;
        continue;
      }
      f.material.uniforms.uT.value = t;
    }
    for (const ring of this.groundRings) {
      if (!ring.active) continue;
      ring.age += dt;
      const t = ring.age / ring.duration;
      if (t >= 1) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      ring.material.uniforms.uT.value = t;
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
