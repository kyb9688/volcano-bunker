import * as THREE from 'three';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { ScannerConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { RawMaterialType } from '../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { HarvestTarget } from '../../Harvest/Nodes/HarvestTarget.ts';

/** 스캔으로 잡히는 신호 종류. */
export type ScanSignalKind = 'part' | 'magma';

export interface ScanPing {
  readonly nodeId: string;
  readonly kind: ScanSignalKind;
  /** 스캔 원점에서의 수평 거리 (m). 링이 이 거리에 닿는 순간 핑이 켜진다. */
  readonly distanceAtScan: number;
  /** 핑이 켜진 시각 (초, 링 도달). */
  readonly revealAtSec: number;
  /** 핑이 꺼지는 시각. */
  readonly expireAtSec: number;
  /** 지금 화면에 보이는 거리 글자 ("PART SIGNAL 18m"). */
  label: string;
}

export interface PartScannerOptions {
  readonly bus: GameEventBus;
  readonly config: ScannerConfig;
  /** 스캔 대상 후보 (파괴 노드 전체). */
  /** 스캔 대상: 파츠·마그마 노드 + (대규모 개편) 마그마 광맥 타일 덩어리 대표. */
  readonly nodes: () => readonly HarvestTarget[];
  /** 업그레이드 수식(PartScannerRange)으로 계산한 현재 반경. */
  readonly radius: () => number;
  readonly groundHeightAt: (x: number, z: number) => number;
  /** 스캔 소리 (선택). */
  readonly onPulseSound?: () => void;
}

/** 링 반경 이징: 빠르게 퍼지고 끝에서 느려진다 (easeOutCubic). */
export function evaluateScanRingRadius(elapsedSec: number, durationSec: number, radius: number): number {
  const t = Math.min(1, Math.max(0, elapsedSec / durationSec));
  return radius * (1 - (1 - t) ** 3);
}

/** 링이 거리 d에 닿는 시각 (evaluateScanRingRadius의 역함수). */
export function evaluateScanRevealDelay(distance: number, durationSec: number, radius: number): number {
  const u = Math.min(1, Math.max(0, distance / radius));
  return durationSec * (1 - Math.cbrt(1 - u));
}

/** 이 노드가 스캐너 신호를 내는가: 미회수 석화 파츠, 또는 마그마 결정 드롭 노드. */
export function scanSignalOf(node: HarvestTarget): ScanSignalKind | null {
  if (node.isShattered) return null;
  if (node.partId) return 'part';
  if (node.type.drops.some((d) => d.materialType === RawMaterialType.MagmaCrystal)) return 'magma';
  return null;
}

/**
 * 파츠 스캐너 (Q / 우클릭). 드론 발밑에서 청록 #00E5FF 지면 링이 ScanRadius까지 1.1초간 퍼지고,
 * 링이 닿은 미회수 파츠·마그마 결정 위에 수직 홀로그램 핑 + 거리 글자를 3.5초간 띄운다.
 * 재사용 대기 cooldownSec.
 */
export class PartScannerSystem {
  readonly root = new THREE.Group();

  private readonly o: PartScannerOptions;
  private readonly ring: THREE.Mesh;
  private readonly wall: THREE.Mesh;
  private readonly ringMaterial: THREE.ShaderMaterial;
  private readonly pingPool: PingVisual[] = [];
  private readonly pings: ScanPing[] = [];
  private readonly origin = new THREE.Vector3();
  private readonly scratch = new THREE.Vector3();
  private startedAt = -Infinity;
  private pulseRadius = 0;
  private cooldownUntil = -Infinity;
  private now = 0;

  constructor(options: PartScannerOptions) {
    this.o = options;
    this.root.name = 'PartScanner';
    this.ringMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(VolcanicPaletteTokens.RestorationCyan.hex.min) },
        uFade: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uFade;
        varying vec2 vUv;
        void main() {
          // vUv.y: 링 안쪽(0) → 바깥(1) 또는 벽 아래(0) → 위(1)
          float a = pow(vUv.y, 3.0) * uFade;
          gl_FragColor = vec4(uColor * 1.4, a);
        }`,
    });
    this.ringMaterial.toneMapped = false;
    // 단위 반경 1의 링: 바깥 테 0.86~1.0, 스케일로 반경을 정한다
    const ringGeo = new THREE.RingGeometry(0.86, 1, 96, 1).rotateX(-Math.PI / 2);
    // RingGeometry uv.y는 평면 투영이라 안→밖 값으로 다시 쓴다
    const rp = ringGeo.attributes.position as THREE.BufferAttribute;
    const ruv = ringGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < rp.count; i++) ruv.setY(i, (Math.hypot(rp.getX(i), rp.getZ(i)) - 0.86) / 0.14);
    this.ring = new THREE.Mesh(ringGeo, this.ringMaterial);
    this.ring.renderOrder = 4;
    const wallGeo = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0);
    // 벽 uv.y는 아래 0 → 위 1이라 위가 밝다: 아래가 밝도록 뒤집는다
    const wuv = wallGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < wuv.count; i++) wuv.setY(i, 1 - wuv.getY(i));
    this.wall = new THREE.Mesh(wallGeo, this.ringMaterial);
    this.wall.renderOrder = 4;
    this.ring.visible = this.wall.visible = false;
    this.root.add(this.ring, this.wall);
  }

  get isPulsing(): boolean {
    return this.now - this.startedAt < this.o.config.pulseExpandDurationSec;
  }

  get currentRingRadius(): number {
    return this.isPulsing ? evaluateScanRingRadius(this.now - this.startedAt, this.o.config.pulseExpandDurationSec, this.pulseRadius) : 0;
  }

  get cooldownRemaining(): number {
    return Math.max(0, this.cooldownUntil - this.now);
  }

  /** 켜져 있거나 곧 켜질 핑. */
  get activePings(): readonly ScanPing[] {
    return this.pings;
  }

  /** 지금 보이는 핑만 (링이 이미 닿았고 아직 3.5초가 안 지난 것). */
  visiblePings(): ScanPing[] {
    return this.pings.filter((p) => this.now >= p.revealAtSec && this.now < p.expireAtSec);
  }

  /**
   * 스캔 발동. 쿨다운 중이면 false.
   * 반경 안 신호를 모두 찾아, 링이 닿는 시각에 핑이 켜지도록 예약한다.
   */
  trigger(dronePosition: THREE.Vector3, yawRad = 0): boolean {
    if (this.now < this.cooldownUntil) return false;
    const cfg = this.o.config;
    const radius = this.o.radius();
    this.pulseRadius = radius;
    this.startedAt = this.now;
    this.cooldownUntil = this.now + cfg.cooldownSec;
    this.origin.set(dronePosition.x, this.o.groundHeightAt(dronePosition.x, dronePosition.z), dronePosition.z);

    this.pings.length = 0;
    for (const node of this.o.nodes()) {
      const kind = scanSignalOf(node);
      if (!kind) continue;
      const d = Math.hypot(node.basePosition.x - this.origin.x, node.basePosition.z - this.origin.z);
      if (d > radius) continue;
      const reveal = this.now + evaluateScanRevealDelay(d, cfg.pulseExpandDurationSec, radius);
      this.pings.push({ nodeId: node.nodeId, kind, distanceAtScan: d, revealAtSec: reveal, expireAtSec: reveal + cfg.pingHighlightDurationSec, label: '' });
    }
    this.o.onPulseSound?.();
    this.o.bus.publish('ScannerPulse', {
      originX: this.origin.x,
      originZ: this.origin.z,
      radiusMeters: radius,
      signalCount: this.pings.length,
      partHint: this.partHint(yawRad),
    });
    return true;
  }

  /**
   * 수정사항 #2: 가장 가까운 파츠 신호의 방향(드론 시선 기준 전방·우측·좌측·후방)과 근접도만 문구로 (정확한 위치·기둥 없음).
   */
  partHint(yawRad: number): string | null {
    const parts = this.pings.filter((p) => p.kind === 'part').sort((a, b) => a.distanceAtScan - b.distanceAtScan);
    const nearest = parts[0];
    if (!nearest) return null;
    const node = this.o.nodes().find((n) => n.nodeId === nearest.nodeId);
    if (!node) return null;
    const dx = node.basePosition.x - this.origin.x;
    const dz = node.basePosition.z - this.origin.z;
    // 전방 = (−sin yaw, −cos yaw), 우측 = (cos yaw, −sin yaw)
    const ahead = dx * -Math.sin(yawRad) + dz * -Math.cos(yawRad);
    const right = dx * Math.cos(yawRad) + dz * -Math.sin(yawRad);
    const dir = Math.abs(ahead) >= Math.abs(right) ? (ahead >= 0 ? '전방' : '후방') : right >= 0 ? '우측' : '좌측';
    const d = nearest.distanceAtScan;
    const near = d < 6 ? '매우 가까움' : d < 15 ? '가까움' : '멀리';
    return `${dir} 지면 아래 금속 반응 감지 · ${near}`;
  }

  /** 매 프레임. dronePosition은 거리 글자 갱신용. */
  update(timeSec: number, dronePosition: THREE.Vector3): void {
    this.now = timeSec;
    const cfg = this.o.config;
    const elapsed = timeSec - this.startedAt;
    const pulsing = elapsed >= 0 && elapsed < cfg.pulseExpandDurationSec + 0.35;
    this.ring.visible = this.wall.visible = pulsing;
    if (pulsing) {
      const r = Math.max(0.01, evaluateScanRingRadius(elapsed, cfg.pulseExpandDurationSec, this.pulseRadius));
      const fade = 1 - Math.max(0, elapsed - cfg.pulseExpandDurationSec * 0.7) / (cfg.pulseExpandDurationSec * 0.3 + 0.35);
      this.ringMaterial.uniforms.uFade.value = Math.max(0, fade);
      this.ring.position.set(this.origin.x, this.origin.y + 0.14, this.origin.z);
      this.ring.scale.set(r, 1, r);
      this.wall.position.set(this.origin.x, this.origin.y + 0.02, this.origin.z);
      this.wall.scale.set(r, 0.5, r);
    }

    // 만료된 핑 정리
    for (let i = this.pings.length - 1; i >= 0; i--) if (timeSec >= this.pings[i].expireAtSec) this.pings.splice(i, 1);

    // 핑 시각물: 보이는 핑마다 풀에서 하나
    const visible = this.visiblePings();
    const byId = new Map(this.o.nodes().map((n) => [n.nodeId, n]));
    let used = 0;
    visible.forEach((ping) => {
      const node = byId.get(ping.nodeId);
      // 수정사항 #2: 매몰 파츠는 위치를 찍지 않는다 (방향 문구만)
      if (!node || node.isShattered || ping.kind === 'part') {
        ping.label = '';
        return;
      }
      const visual = this.pingPool[used] ?? this.createPingVisual();
      used++;
      const d = Math.hypot(node.basePosition.x - dronePosition.x, node.basePosition.z - dronePosition.z);
      ping.label = `MAGMA CRYSTAL ${Math.round(d)}m`;
      const age = timeSec - ping.revealAtSec;
      const fade = Math.min(1, age / 0.15) * Math.min(1, (ping.expireAtSec - timeSec) / 0.5);
      visual.show(node.centroid(this.scratch), node.type.heightMeters, ping.kind, ping.label, fade, timeSec);
    });
    for (let i = used; i < this.pingPool.length; i++) this.pingPool[i].hide();
  }

  /** 대기 시간·핑을 모두 지운다 (귀환·새 출격). */
  reset(): void {
    this.pings.length = 0;
    this.startedAt = -Infinity;
    this.cooldownUntil = -Infinity;
    this.ring.visible = this.wall.visible = false;
    for (const p of this.pingPool) p.hide();
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
    });
  }

  private createPingVisual(): PingVisual {
    const visual = new PingVisual();
    this.root.add(visual.group);
    this.pingPool.push(visual);
    return visual;
  }
}

/** 수직 홀로그램 핑 기둥 + 거리 글자 스프라이트 (화면 고정 크기). */
class PingVisual {
  readonly group = new THREE.Group();
  private readonly beamMaterial: THREE.ShaderMaterial;
  private readonly label: THREE.Sprite;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly texture: THREE.CanvasTexture | null;
  private lastText = '';

  constructor() {
    this.beamMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color() }, uFade: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uFade;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float bands = 0.65 + 0.35 * step(0.5, fract(vUv.y * 18.0 - uTime * 2.5));
          float a = (1.0 - vUv.y) * bands * uFade * 0.7;
          gl_FragColor = vec4(uColor * 1.5, a);
        }`,
    });
    this.beamMaterial.toneMapped = false;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 6, 12, 1, true).translate(0, 3, 0), this.beamMaterial);
    beam.renderOrder = 5;
    this.group.add(beam);

    this.canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (this.canvas) {
      this.canvas.width = 512;
      this.canvas.height = 96;
    }
    this.texture = this.canvas ? new THREE.CanvasTexture(this.canvas) : null;
    if (this.texture) this.texture.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.texture, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false }),
    );
    this.label.scale.set(0.16, 0.03, 1);
    this.label.center.set(0.5, 0);
    this.label.renderOrder = 20;
    this.group.add(this.label);
    this.group.visible = false;
  }

  show(centroid: THREE.Vector3, nodeHeight: number, kind: ScanSignalKind, text: string, fade: number, timeSec: number): void {
    const hex = kind === 'part' ? VolcanicPaletteTokens.RestorationCyan.hex.min : VolcanicPaletteTokens.HeatDangerOrange.hex.min;
    this.group.visible = true;
    this.group.position.set(centroid.x, centroid.y - nodeHeight * 0.5, centroid.z);
    (this.beamMaterial.uniforms.uColor.value as THREE.Color).set(hex);
    this.beamMaterial.uniforms.uFade.value = fade;
    this.beamMaterial.uniforms.uTime.value = timeSec;
    this.label.position.y = 6.2;
    this.label.material.opacity = fade;
    if (text !== this.lastText) this.drawLabel(text, hex);
  }

  hide(): void {
    this.group.visible = false;
  }

  private drawLabel(text: string, hex: string): void {
    this.lastText = text;
    const ctx = this.canvas?.getContext('2d');
    if (!ctx || !this.canvas || !this.texture) return;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.fillStyle = 'rgba(4, 14, 18, 0.62)';
    ctx.fillRect(0, 10, this.canvas.width, 76);
    ctx.strokeStyle = hex;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 12, this.canvas.width - 4, 72);
    ctx.font = '600 44px "Consolas", "Menlo", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = hex;
    ctx.fillText(text, this.canvas.width / 2, 50);
    this.texture.needsUpdate = true;
  }
}
