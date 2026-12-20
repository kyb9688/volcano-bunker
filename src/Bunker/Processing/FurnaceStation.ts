/**
 * ① 고압 용광로 & 주조기 (FurnaceStation → RebuildAlloy).
 * 3D 구성: 상단 개방형 강철 투입 호퍼, 쇳물이 일렁이는 용해로 창, 우측 철제 레버(FurnaceLeverInteractable),
 *          측면 배기관, 하단 주형(Mold) + 배출 게이트, 좌측 경사 철제 배출 트레이.
 * 2.4초 연출 (processing_stations.config.json spectacle):
 *  0.00~0.30 레버 손잡이가 65° 묵직하게 당겨지며 잠김 (래칫)
 *  0.30~0.80 용해로 발광이 어두운 적색 #5A1206 → 눈부신 용융 주황 #FF8A00 (HDR 발광 6.0), 호퍼 위로 붉은 불티
 *  0.80~1.30 용해로 주둥이에서 주형으로 쇳물이 쏟아짐 (주형 윗면이 달아오름)
 *  0.60~2.20 측면 배기관에서 하얀 고압 증기 '치이익!'
 *  2.20~2.40 배출 게이트가 열리고 붉게 달아오른 주괴가 트레이로 툭툭 → 5초 동안 금속 광택으로 식음
 */
import * as THREE from 'three';
import { RawMaterialType } from '../../Data/Enums/index.ts';
import { createRawMaterialGrain } from '../Carry/CarryItems.ts';
import { BaseProcessingStation } from './BaseProcessingStation.ts';
import type { SpectacleCue, StationAnimView, StationDeps, StationParts } from './BaseProcessingStation.ts';
import { phase01, smooth01 } from './StationKit.ts';
import { ParticleEmitter } from './WorkshopFx.ts';

export class FurnaceStation extends BaseProcessingStation {
  protected readonly actuatorLabels = { name: '용광로 레버', ready: '[E] 용광로 레버 당기기' } as const;
  protected readonly readoutCode = 'FURNACE';

  private leverPivot!: THREE.Group;
  private moltenMaterial!: THREE.MeshStandardMaterial;
  private moldMaterial!: THREE.MeshStandardMaterial;
  private stream!: THREE.Mesh;
  private gate!: THREE.Group;
  private glowLight: THREE.PointLight | null = null;
  private sparks!: ParticleEmitter;
  private steam!: ParticleEmitter;
  private charge!: THREE.Group;
  private readonly idle = new THREE.Color();
  private readonly peak = new THREE.Color();
  private sparkAcc = 0;
  private steamAcc = 0;
  private puffT = -1;
  private readonly rest = THREE.MathUtils.degToRad(-22);

  constructor(deps: StationDeps) {
    super(deps, 'FURNACE');
    this.idle.set(this.spectacle.idleColor);
    this.peak.set(this.spectacle.peakColor);
    this.assemble();
  }

  /** 레버 각도 (도, 쉼 = 0, 당김 = actuatorTravel). 검증용. */
  get leverPullDeg(): number {
    return THREE.MathUtils.radToDeg(this.leverPivot.rotation.x - this.rest);
  }

  /** 용해로 창 발광 (색 #RRGGBB, 세기). */
  get moltenGlow(): { hex: string; intensity: number } {
    return { hex: `#${this.moltenMaterial.emissive.getHexString().toUpperCase()}`, intensity: this.moltenMaterial.emissiveIntensity };
  }

  get sparkCount(): number {
    return this.sparks.aliveCount;
  }

  get steamCount(): number {
    return this.steam.aliveCount;
  }

  get pourVisible(): boolean {
    return this.stream.visible;
  }

  protected build(): StationParts {
    const f = this.frame;
    const m = this.m;
    // 본체: 두꺼운 내화 철판 상자 + 리벳 띠
    const bodyMesh = f.box([1.5, 1.3, 1.3], [0, 0.65, -0.15], m.darkSteel, f.group, 'FurnaceBody');
    for (const y of [0.18, 1.2]) f.box([1.54, 0.08, 1.34], [0, y, -0.15], m.steel);
    for (const x of [-0.7, 0.7]) f.box([0.08, 1.26, 1.34], [x, 0.63, -0.15], m.steel);
    const bodyCollider = f.collider([1.5, 1.3, 1.3], [0, 0.65, -0.15]);
    // 용해로 관측창 (쇳물이 일렁이는 HDR 발광 면) + 창틀
    this.moltenMaterial = new THREE.MeshStandardMaterial({ color: '#1A0703', emissive: this.spectacle.idleColor, emissiveIntensity: 0.6, roughness: 0.6, toneMapped: false });
    f.mesh(new THREE.PlaneGeometry(0.62, 0.32), this.moltenMaterial, [0, 0.82, 0.503], f.group, 'MoltenWindow');
    for (const [sx, sy, x, y] of [[0.72, 0.05, 0, 1.0], [0.72, 0.05, 0, 0.64], [0.05, 0.37, -0.335, 0.82], [0.05, 0.37, 0.335, 0.82]] as const) f.box([sx, sy, 0.04], [x, y, 0.515], m.steel);
    // 쇳물 주둥이 → 주형
    f.box([0.16, 0.08, 0.22], [0, 0.6, 0.6], m.steel);
    this.stream = f.mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.2, 10), new THREE.MeshStandardMaterial({ color: '#331000', emissive: this.spectacle.peakColor, emissiveIntensity: 5, toneMapped: false }), [0, 0.47, 0.68], f.group, 'MoltenStream');
    this.stream.visible = false;
    f.box([0.62, 0.22, 0.36], [0, 0.11, 0.74], m.steel, f.group, 'CastingMold');
    this.moldMaterial = new THREE.MeshStandardMaterial({ color: '#2A2520', emissive: this.spectacle.peakColor, emissiveIntensity: 0, roughness: 0.5, toneMapped: false });
    f.mesh(new THREE.PlaneGeometry(0.5, 0.26).rotateX(-Math.PI / 2), this.moldMaterial, [0, 0.222, 0.74]);
    // 배출 게이트 (주형 왼쪽 경첩)
    this.gate = new THREE.Group();
    this.gate.position.set(-0.31, 0.11, 0.9);
    f.group.add(this.gate);
    f.box([0.03, 0.2, 0.32], [0, 0, -0.16], m.stripe, this.gate, 'EjectGate');
    // 측면 배기관 (증기 분출)
    f.pipe([-0.5, 1.3, -0.62], [-0.5, 2.25, -0.62], 0.08, m.steel);
    f.pipe([-0.5, 2.25, -0.62], [-0.85, 2.25, -0.62], 0.07, m.steel);
    f.mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.06, 12), m.darkSteel, [-0.87, 2.25, -0.62]).rotation.z = Math.PI / 2;
    // 우측 철제 레버 (받침 + 축 + 팔 + 붉은 손잡이)
    const leverBase = f.box([0.24, 0.5, 0.32], [0.9, 0.73, 0.25], m.darkSteel, f.group, 'FurnaceLeverBase');
    f.pipe([0.76, 1.0, 0.25], [1.04, 1.0, 0.25], 0.045, m.steel);
    this.leverPivot = new THREE.Group();
    this.leverPivot.position.set(0.9, 1.0, 0.25);
    this.leverPivot.rotation.x = this.rest;
    f.group.add(this.leverPivot);
    const arm = f.box([0.06, 0.62, 0.06], [0, 0.31, 0], m.steel, this.leverPivot, 'FurnaceLeverArm');
    const grip = f.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 12), new THREE.MeshStandardMaterial({ color: '#B3261E', roughness: 0.45, metalness: 0.2 }), [0, 0.64, 0], this.leverPivot, 'FurnaceLeverGrip');
    grip.rotation.z = Math.PI / 2;
    const leverCollider = f.collider([0.32, 0.95, 0.56], [0.92, 1.0, 0.3]);
    // 좌측 경사 배출 트레이 (받침 + 테두리)
    const trayCenter: [number, number, number] = [-0.62, 0.3, 0.8];
    const trayBase = f.box([0.7, 0.05, 0.56], [trayCenter[0], 0.275, trayCenter[2]], m.steel, f.group, 'OutputTrayBase');
    f.box([0.06, 0.27, 0.06], [trayCenter[0] - 0.3, 0.135, trayCenter[2] + 0.22], m.darkSteel);
    f.box([0.06, 0.27, 0.06], [trayCenter[0] + 0.3, 0.135, trayCenter[2] + 0.22], m.darkSteel);
    for (const [sx, sz, x, z] of [[0.72, 0.03, 0, -0.29], [0.72, 0.03, 0, 0.29], [0.03, 0.6, -0.36, 0]] as const) f.box([sx, 0.08, sz], [trayCenter[0] + x, 0.33, trayCenter[2] + z], m.hazard);
    const trayCollider = f.collider([0.74, 0.32, 0.6], [trayCenter[0], 0.16, trayCenter[2]]);
    // 불티·증기 입자 + 용광로 내부 빛
    this.sparks = new ParticleEmitter(220, { color: '#FFD08A', endColor: '#FF4D1A', sizeMeters: 0.05, additive: true, gravity: -6.5, drag: 0.6, opacity: 1 });
    this.steam = new ParticleEmitter(160, { color: '#F4F6F8', endColor: '#C9CED4', sizeMeters: 0.42, additive: false, gravity: 1.2, drag: 1.8, opacity: 0.55 });
    f.group.add(this.sparks.points, this.steam.points);
    if (f.visuals) {
      this.glowLight = new THREE.PointLight(this.spectacle.peakColor, 0, 6, 1.8);
      this.glowLight.position.set(0, 0.85, 0.8);
      f.group.add(this.glowLight);
    }
    // 호퍼 속 원석 더미 (대기 원석이 있을 때 보인다)
    this.charge = new THREE.Group();
    const grain = createRawMaterialGrain(RawMaterialType.VolcanicSlag);
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Mesh(grain.geometry, grain.material);
      g.scale.setScalar(0.07);
      g.position.set(((i % 3) - 1) * 0.12, 1.42 + (i % 2) * 0.03, -0.15 + (Math.floor(i / 3) - 1) * 0.12);
      g.rotation.set(i, i * 2, i * 0.5);
      this.charge.add(g);
    }
    f.group.add(this.charge);
    return {
      hopper: { mouth: [0, 1.78, -0.15], mouthSize: [0.95, 0.95], depth: 0.46, pourFrom: [0, 0.52] },
      actuator: { collider: leverCollider, meshes: [arm, grip, leverBase] },
      body: { colliders: [bodyCollider], meshes: [bodyMesh] },
      tray: { center: [trayCenter[0], 0.3, trayCenter[2]], size: [0.62, 0.5], gate: [-0.32, 0.26, 0.74], collider: trayCollider, meshes: [trayBase] },
      ejectFrom: [0, 0.24, 0.74],
      readout: { at: [0, 1.13, 0.535], size: [0.66, 0.22] },
      feedFlange: { at: [-0.62, 1.55, -0.15], side: -1 },
    };
  }

  protected onSpectacleStart(): void {
    this.d.audio()?.playFurnaceCycle(this.spectacle, this.config.immediateCycleDurationSec);
  }

  protected onCue(cue: SpectacleCue): void {
    if (cue === 'vent') this.steamAcc = 0;
  }

  protected onBatchCompleted(mode: 'immediate' | 'background'): void {
    // 자동 정련 배치마다 짧은 증기 '푸슉'
    if (mode === 'background') this.puffT = 0;
  }

  protected animate(dt: number, timeSec: number, v: StationAnimView): void {
    const s = this.spectacle;
    const T = this.config.immediateCycleDurationSec;
    const t = v.spectacleT;
    // ── 레버: 0.3초에 65° 당겨 잠금 → 배출 뒤 천천히 복귀 ──
    let pull = 0;
    if (t >= 0) pull = t < s.actuatorTravelSec ? easeOutBack(t / s.actuatorTravelSec) : 1 - smooth01(phase01(t, s.ejectStartSec, T));
    this.leverPivot.rotation.x = this.rest + THREE.MathUtils.degToRad(s.actuatorTravel) * pull;
    // ── 용해로 발광 ──
    let heat: number;
    if (t >= 0) {
      const rise = smooth01(phase01(t, s.actuatorTravelSec, s.peakSec));
      const fall = 1 - 0.45 * smooth01(phase01(t, s.ejectStartSec, T));
      heat = (0.15 + 0.85 * rise) * fall;
    } else if (v.state === 'BACKGROUND_RUNNING') heat = 0.45 + 0.12 * Math.sin(timeSec * 3.1) + 0.06 * Math.sin(timeSec * 11.7);
    else heat = v.queued > 0 ? 0.18 : 0.1;
    const flicker = 1 + 0.08 * Math.sin(timeSec * 23) + 0.05 * Math.sin(timeSec * 37);
    this.moltenMaterial.emissive.copy(this.idle).lerp(this.peak, Math.min(1, heat * 1.1));
    this.moltenMaterial.emissiveIntensity = (0.6 + (s.peakEmissiveIntensity - 0.6) * heat) * flicker;
    if (this.glowLight) this.glowLight.intensity = 9 * heat * heat * flicker;
    // ── 쇳물 쏟기 + 주형 달아오름 ──
    const pouring = t >= s.processStartSec && t < s.processEndSec;
    this.stream.visible = pouring || (v.state === 'BACKGROUND_RUNNING' && v.backgroundProgress > 0.35 && v.backgroundProgress < 0.5);
    this.stream.scale.x = this.stream.scale.z = 0.8 + 0.25 * Math.sin(timeSec * 40);
    const moldHeat = t >= 0 ? smooth01(phase01(t, s.processStartSec, s.processEndSec)) * (1 - 0.6 * phase01(t, s.processEndSec, T)) : v.state === 'BACKGROUND_RUNNING' ? 0.4 : 0;
    this.moldMaterial.emissiveIntensity = 3.2 * moldHeat;
    // ── 배출 게이트 ──
    const gateOpen = t >= 0 ? smooth01(phase01(t, s.ejectStartSec, s.ejectStartSec + 0.08)) : 0;
    this.gate.rotation.y = -1.25 * gateOpen;
    // ── 불티 (호퍼 위로 솟구침) ──
    const sparkRate = t >= 0 ? (t >= s.actuatorTravelSec && t < s.processEndSec ? 140 : t >= 0 && t < T ? 18 : 0) : v.state === 'BACKGROUND_RUNNING' ? 12 : 0;
    this.sparkAcc += sparkRate * dt;
    const nSpark = Math.floor(this.sparkAcc);
    if (nSpark > 0) {
      this.sparkAcc -= nSpark;
      this.sparks.emit(nSpark, { x: 0, y: 1.6, z: -0.15 }, (out) => out.set((Math.random() - 0.5) * 1.6, 2.4 + Math.random() * 2.6, (Math.random() - 0.5) * 1.6), [0.45, 1.1], 0.5);
    }
    // ── 고압 증기 (측면 배기관) ──
    const venting = (t >= s.ventStartSec && t < s.ventStartSec + s.ventDurationSec) || (this.puffT >= 0 && this.puffT < 0.35);
    if (this.puffT >= 0) this.puffT = this.puffT + dt > 0.35 ? -1 : this.puffT + dt;
    if (venting) {
      this.steamAcc += (t >= 0 ? 90 : 60) * dt;
      const n = Math.floor(this.steamAcc);
      if (n > 0) {
        this.steamAcc -= n;
        this.steam.emit(n, { x: -0.92, y: 2.25, z: -0.62 }, (out) => out.set(-3.2 - Math.random() * 1.6, 0.4 + Math.random() * 0.9, (Math.random() - 0.5) * 0.9), [0.6, 1.3], 0.08);
      }
    }
    this.sparks.update(dt);
    this.steam.update(dt);
    this.charge.visible = v.queued > 0 || v.inProcess > 0;
  }
}

function easeOutBack(x: number): number {
  const c1 = 1.70158 * 0.6;
  const c3 = c1 + 1;
  const u = Math.min(1, Math.max(0, x));
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
}
