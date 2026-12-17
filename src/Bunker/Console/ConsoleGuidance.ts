import * as THREE from 'three';
import type { EventBus } from '../../Core/Events/EventBus.ts';
import type { GameEventMap } from '../../Core/Events/GameEvents.ts';
import type { ConsoleGuidanceConfig } from '../../Data/Configs/ConsoleGuidanceConfig.ts';
import type { DroneControlConsole } from './DroneControlConsole.ts';

/**
 * 대규모 개편 1: 벙커 시작 지점 → 드론 출격 콘솔 유도.
 * - 바닥 청록(#00E5FF) 흐름 띠: 시작 위치에서 콘솔 조종석까지 경유점을 잇는 리본. 셰브런(>)이 콘솔 쪽으로 흐른다.
 * - 콘솔 바로 위 전용 스포트라이트.
 * - 콘솔 최상단 0.6m 위 3D 표지 '드론 출격 콘솔 [E]': 첫 출격(ConsoleLinkPhase 'sortie') 전까지 맥동, 이후 사라진다.
 * 모든 수치는 console_guidance.config.json에서 읽는다.
 */
export interface ConsoleGuidanceOptions {
  readonly config: ConsoleGuidanceConfig;
  readonly bus: EventBus<GameEventMap>;
  readonly console: DroneControlConsole;
  /** 격납고 로컬 → 월드 (y = 바닥). */
  readonly origin: THREE.Vector3;
  readonly parent: THREE.Object3D;
}

export interface ConsoleGuidanceState {
  readonly markerVisible: boolean;
  readonly markerWorld: { x: number; y: number; z: number };
  readonly markerText: string;
  readonly stripLengthMeters: number;
  readonly stripStart: { x: number; z: number };
  readonly stripEnd: { x: number; z: number };
  readonly stripGain: number;
  readonly spotIntensity: number;
  readonly sortieSeen: boolean;
}

export class ConsoleGuidance {
  readonly root = new THREE.Group();
  readonly spot: THREE.SpotLight;

  private readonly cfg: ConsoleGuidanceConfig;
  private readonly stripMaterial: THREE.ShaderMaterial;
  private readonly marker: THREE.Sprite;
  private readonly arrow: THREE.Mesh;
  private readonly markerBase = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly stripLength: number;
  private readonly stripStart: THREE.Vector3;
  private readonly stripEnd: THREE.Vector3;
  private sortieSeen = false;
  private gain = 1;

  constructor(o: ConsoleGuidanceOptions) {
    this.cfg = o.config;
    this.root.name = 'ConsoleGuidance';
    o.parent.add(this.root);
    const s = o.config.strip;

    // ── 바닥 흐름 띠 ──
    const pts = s.waypoints.map(([x, z]) => new THREE.Vector3(x + o.origin.x, o.origin.y + s.floorOffsetMeters, z + o.origin.z));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
    this.stripLength = curve.getLength();
    this.stripStart = pts[0].clone();
    this.stripEnd = pts[pts.length - 1].clone();
    const segments = Math.max(16, Math.ceil(this.stripLength / 0.2));
    const frames = curve.getSpacedPoints(segments);
    const positions = new Float32Array((segments + 1) * 2 * 3);
    const uvs = new Float32Array((segments + 1) * 2 * 2);
    const indices: number[] = [];
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();
    for (let i = 0; i <= segments; i++) {
      const p = frames[i];
      const q = frames[Math.min(segments, i + 1)];
      const r = frames[Math.max(0, i - 1)];
      tangent.subVectors(q, r).setY(0).normalize();
      side.set(-tangent.z, 0, tangent.x).multiplyScalar(s.widthMeters / 2);
      positions.set([p.x - side.x, p.y, p.z - side.z, p.x + side.x, p.y, p.z + side.z], i * 6);
      const along = (i / segments) * this.stripLength;
      uvs.set([along, 0, along, 1], i * 4);
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); // 윗면(+Y)이 앞면
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeBoundingSphere();
    this.stripMaterial = new THREE.ShaderMaterial({
      name: 'ConsoleGuideStrip',
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      uniforms: {
        uColor: { value: new THREE.Color(s.color) },
        uTime: { value: 0 },
        uSpeed: { value: s.flowSpeedMetersPerSec },
        uSpacing: { value: s.chevronSpacingMeters },
        uLength: { value: this.stripLength },
        uGain: { value: s.intensity },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uTime; uniform float uSpeed; uniform float uSpacing; uniform float uLength; uniform float uGain;
        varying vec2 vUv;
        void main() {
          float across = abs(vUv.y - 0.5) * 2.0;
          // 가장자리 두 줄 + 흐르는 셰브런(>) — 콘솔 쪽(+along)으로 이동
          float rails = smoothstep(0.78, 0.9, across) * (1.0 - smoothstep(0.96, 1.0, across));
          float phase = fract((vUv.x - uTime * uSpeed) / uSpacing - across * 0.35);
          float chevron = smoothstep(0.0, 0.08, phase) * (1.0 - smoothstep(0.22, 0.34, phase)) * (1.0 - smoothstep(0.82, 0.95, across));
          // 머리 쪽으로 진행하는 밝은 펄스 파동
          float pulse = exp(-pow((fract(uTime * uSpeed / uLength) * uLength - vUv.x) / 1.6, 2.0));
          float ends = smoothstep(0.0, 0.6, vUv.x) * smoothstep(uLength, uLength - 0.4, vUv.x);
          float a = (rails * 0.85 + chevron * 0.9 + 0.12 + pulse * 0.5) * ends;
          gl_FragColor = vec4(uColor * uGain * (0.6 + pulse * 0.8), clamp(a, 0.0, 1.0));
        }`,
    });
    const strip = new THREE.Mesh(geometry, this.stripMaterial);
    strip.name = 'ConsoleGuideStrip';
    strip.renderOrder = 2;
    this.root.add(strip);

    // ── 전용 스포트라이트 ──
    const sp = o.config.spotlight;
    const center = o.console.centerWorld(new THREE.Vector3());
    this.spot = new THREE.SpotLight(sp.color, sp.intensity, sp.distanceMeters, THREE.MathUtils.degToRad(sp.angleDeg), sp.penumbra, 2);
    this.spot.name = 'ConsoleSpotlight';
    this.spot.position.set(center.x, center.y + sp.heightAboveDeskMeters, center.z);
    this.spot.target.position.copy(center);
    this.root.add(this.spot, this.spot.target);

    // ── 3D 표지 '드론 출격 콘솔 [E]' ──
    const mk = o.config.marker;
    o.console.topWorld(this.markerBase).y += mk.heightAboveConsoleMeters;
    const texture = makeBadgeTexture(mk.text, mk.color);
    const aspect = texture.image.width / texture.image.height;
    this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    this.marker.name = 'ConsoleSortieMarker';
    this.marker.renderOrder = 20;
    this.marker.userData.aspect = aspect;
    this.marker.position.copy(this.markerBase);
    this.root.add(this.marker);
    // 표지 아래 콘솔을 가리키는 청록 화살촉
    this.arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.2, 4).rotateX(Math.PI),
      new THREE.MeshBasicMaterial({ color: mk.color, toneMapped: false, transparent: true, depthTest: false, fog: false }),
    );
    this.arrow.name = 'ConsoleSortieMarkerArrow';
    this.arrow.renderOrder = 20;
    this.root.add(this.arrow);

    o.bus.subscribe('ConsoleLinkPhase', (e) => {
      if (e.phase === 'sortie') this.sortieSeen = true;
    });
  }

  update(dt: number, timeSec: number, eye: THREE.Vector3): void {
    const s = this.cfg.strip;
    const mk = this.cfg.marker;
    const targetGain = this.sortieSeen ? s.intensity * s.dimAfterSortie : s.intensity;
    this.gain += (targetGain - this.gain) * (1 - Math.exp(-4 * dt));
    this.stripMaterial.uniforms.uTime.value = timeSec;
    this.stripMaterial.uniforms.uGain.value = this.gain;

    const show = !this.sortieSeen;
    this.marker.visible = show;
    this.arrow.visible = show;
    if (!show) return;
    const pulse = Math.sin(timeSec * Math.PI * 2 * mk.pulseHz);
    const bob = pulse * mk.bobAmplitudeMeters;
    this.marker.position.set(this.markerBase.x, this.markerBase.y + bob, this.markerBase.z);
    // 먼 거리에서도 읽히도록: minScreenScaleDistance 밖에서는 거리 비례로 커져 화면 크기를 유지
    const dist = this.tmp.subVectors(this.markerBase, eye).length();
    const w = mk.baseWidthMeters * Math.max(1, dist / mk.minScreenScaleDistanceMeters) * (1 + pulse * mk.pulseScale);
    this.marker.scale.set(w, w / (this.marker.userData.aspect as number), 1);
    const mat = this.marker.material;
    mat.opacity = 0.82 + 0.18 * (0.5 + 0.5 * pulse);
    const arrowScale = Math.max(1, dist / mk.minScreenScaleDistanceMeters);
    this.arrow.scale.setScalar(arrowScale);
    this.arrow.position.set(this.markerBase.x, this.markerBase.y + bob - (w / (this.marker.userData.aspect as number)) * 0.5 - 0.14 * arrowScale, this.markerBase.z);
    (this.arrow.material as THREE.MeshBasicMaterial).opacity = mat.opacity;
  }

  getState(): ConsoleGuidanceState {
    return {
      markerVisible: this.marker.visible,
      markerWorld: { x: this.markerBase.x, y: this.markerBase.y, z: this.markerBase.z },
      markerText: this.cfg.marker.text,
      stripLengthMeters: this.stripLength,
      stripStart: { x: this.stripStart.x, z: this.stripStart.z },
      stripEnd: { x: this.stripEnd.x, z: this.stripEnd.z },
      stripGain: this.gain,
      spotIntensity: this.spot.intensity,
      sortieSeen: this.sortieSeen,
    };
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.stripMaterial.dispose();
    this.marker.material.map?.dispose();
    this.marker.material.dispose();
    this.root.removeFromParent();
  }
}

/** 어두운 고대비 배지 텍스처: 청록 테두리 + 굵은 흰 글씨 (구문 '[E]'만 청록). */
function makeBadgeTexture(text: string, color: string): THREE.CanvasTexture {
  const font = '800 64px "Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const padX = 44;
  const width = Math.ceil(probe.measureText(text).width + padX * 2);
  const height = 112;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = 'rgba(10,13,17,0.9)';
  roundRect(g, 3, 3, width - 6, height - 6, 18);
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 18;
  roundRect(g, 3, 3, width - 6, height - 6, 18);
  g.stroke();
  g.shadowBlur = 0;
  g.font = font;
  g.textBaseline = 'middle';
  const keyIndex = text.lastIndexOf('[');
  const head = keyIndex >= 0 ? text.slice(0, keyIndex) : text;
  const key = keyIndex >= 0 ? text.slice(keyIndex) : '';
  g.fillStyle = '#000000';
  g.fillText(head, padX + 3, height / 2 + 4);
  g.fillStyle = '#F4FBFF';
  g.fillText(head, padX, height / 2 + 1);
  if (key) {
    const x = padX + g.measureText(head).width;
    g.fillStyle = color;
    g.fillText(key, x, height / 2 + 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
