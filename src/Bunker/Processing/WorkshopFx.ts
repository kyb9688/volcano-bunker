/**
 * Step 6 공방 시각 효과 (절차적, 외부 에셋 없음).
 * - ParticleEmitter: THREE.Points 고정 크기 풀. 불티(가산 혼합)·고압 증기(반투명)·기포·플라즈마 입자. CPU에서 위치·수명을 갱신한다.
 * - ConduitPulseLine: 굵은 구리 전력 배선 TubeGeometry. 길이 방향 좌표(arc 0~1)를 정점 속성으로 넣고
 *   MeshStandardMaterial 셰이더에 가우스 펄스 발광을 주입한다 → 시안 #00E5FF 펄스가 배선을 타고 흘러간다.
 */
import * as THREE from 'three';

let softDot: THREE.CanvasTexture | null = null;

/** 부드러운 원형 입자 텍스처 (브라우저에서만). */
export function softDotTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (softDot) return softDot;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  softDot = new THREE.CanvasTexture(c);
  softDot.colorSpace = THREE.SRGBColorSpace;
  return softDot;
}

export interface ParticleStyle {
  readonly color: string;
  /** 끝 색 (수명에 따라 보간). 없으면 color 유지. */
  readonly endColor?: string;
  readonly sizeMeters: number;
  readonly additive: boolean;
  /** m/s² (아래로 음수, 증기는 양수 = 떠오름). */
  readonly gravity: number;
  /** 초당 속도 감쇠 계수. */
  readonly drag: number;
  readonly opacity: number;
}

export class ParticleEmitter {
  readonly points: THREE.Points;
  private readonly style: ParticleStyle;
  private readonly capacity: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly colors: Float32Array;
  private readonly c0: THREE.Color;
  private readonly c1: THREE.Color;
  private cursor = 0;
  private alive = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(capacity: number, style: ParticleStyle) {
    this.capacity = capacity;
    this.style = style;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity).fill(1);
    this.colors = new Float32Array(capacity * 4);
    this.c0 = new THREE.Color(style.color);
    this.c1 = new THREE.Color(style.endColor ?? style.color);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.PointsMaterial({
      size: style.sizeMeters,
      map: softDotTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: style.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: !style.additive,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.name = 'WorkshopParticles';
  }

  /** 살아 있는 입자 수 (검증·디버그용). */
  get aliveCount(): number {
    return this.alive;
  }

  /** count개를 origin(부모 로컬)에서 쏜다. velocity(out, i)로 초기 속도를 정한다. */
  emit(count: number, origin: THREE.Vector3Like, velocity: (out: THREE.Vector3, i: number) => void, lifeSec: readonly [number, number], spread = 0): void {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      velocity(this.tmp.set(0, 0, 0), n);
      this.pos[i * 3] = origin.x + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 1] = origin.y + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * spread;
      this.vel[i * 3] = this.tmp.x;
      this.vel[i * 3 + 1] = this.tmp.y;
      this.vel[i * 3 + 2] = this.tmp.z;
      const l = lifeSec[0] + Math.random() * (lifeSec[1] - lifeSec[0]);
      this.life[i] = l;
      this.maxLife[i] = l;
    }
  }

  update(dt: number): void {
    const s = this.style;
    const damp = Math.exp(-s.drag * dt);
    let alive = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        this.colors[i * 4 + 3] = 0;
        continue;
      }
      this.life[i] -= dt;
      alive++;
      this.vel[i * 3] *= damp;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * damp + s.gravity * dt;
      this.vel[i * 3 + 2] *= damp;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const u = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      this.colors[i * 4] = this.c0.r + (this.c1.r - this.c0.r) * u;
      this.colors[i * 4 + 1] = this.c0.g + (this.c1.g - this.c0.g) * u;
      this.colors[i * 4 + 2] = this.c0.b + (this.c1.b - this.c0.b) * u;
      // 빨리 나타나고 천천히 사라진다
      this.colors[i * 4 + 3] = s.opacity * Math.min(1, u * 8) * (1 - u);
    }
    this.alive = alive;
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('color').needsUpdate = true;
  }
}

/** 구리 전력 배선 + 시안 발광 펄스 웨이브. */
export class ConduitPulseLine {
  readonly mesh: THREE.Mesh;
  /** 배선 전체 길이 (m). */
  readonly lengthMeters: number;
  private readonly uniforms = {
    uPulseFront: { value: -1 },
    uPulseWidth: { value: 0.07 },
    uPulseGain: { value: 0 },
    uPulseColor: { value: new THREE.Color('#00E5FF') },
  };

  constructor(points: readonly THREE.Vector3[], radius: number, pulseColor: string, pulseWidth: number) {
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 0; i < points.length - 1; i++) path.add(new THREE.LineCurve3(points[i], points[i + 1]));
    this.lengthMeters = path.getLength();
    const segments = Math.max(32, Math.round(this.lengthMeters * 6));
    const geometry = new THREE.TubeGeometry(path, segments, radius, 8, false);
    // 길이 방향 좌표 = TubeGeometry uv.x (0 = 설비 쪽 시작, 1 = 중앙 도크 끝)
    const uv = geometry.getAttribute('uv');
    const arc = new Float32Array(uv.count);
    for (let i = 0; i < uv.count; i++) arc[i] = uv.getX(i);
    geometry.setAttribute('arc', new THREE.BufferAttribute(arc, 1));
    this.uniforms.uPulseColor.value.set(pulseColor);
    this.uniforms.uPulseWidth.value = pulseWidth;
    const material = new THREE.MeshStandardMaterial({ color: '#B87333', metalness: 0.9, roughness: 0.36 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = `attribute float arc;\nvarying float vArc;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvArc = arc;')}`;
      shader.fragmentShader = `uniform float uPulseFront;\nuniform float uPulseWidth;\nuniform float uPulseGain;\nuniform vec3 uPulseColor;\nvarying float vArc;\n${shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\tfloat pulseD = (vArc - uPulseFront) / uPulseWidth;\n\t// 앞머리는 날카롭게, 꼬리는 길게 남는 전류 펄스\n\tfloat pulseTail = vArc < uPulseFront ? exp(-abs(pulseD) * 0.6) * 0.35 : 0.0;\n\ttotalEmissiveRadiance += uPulseColor * uPulseGain * (exp(-pulseD * pulseD) + pulseTail);',
      )}`;
    };
    material.customProgramCacheKey = () => 'ConduitPulseLine';
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'CopperConduit';
  }

  /** front: 펄스 머리 위치 0~1 (범위 밖이면 보이지 않음), gain: 발광 세기. */
  setPulse(front: number, gain: number): void {
    this.uniforms.uPulseFront.value = front;
    this.uniforms.uPulseGain.value = gain;
  }

  get pulseFront(): number {
    return this.uniforms.uPulseFront.value;
  }

  get pulseGain(): number {
    return this.uniforms.uPulseGain.value;
  }
}
