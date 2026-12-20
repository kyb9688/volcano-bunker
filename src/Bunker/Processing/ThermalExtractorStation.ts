/**
 * ② 열에너지 추출·압축기 (ThermalExtractorStation → ThermalCell).
 * 3D 구성: 전면 강화유리 압축 챔버, 상단 대형 유압 프레스 피스톤, 전면 돌출 붉은 링 + 청록 캡 대형 압축 버튼(CompressorButtonInteractable),
 *          좌측 측면 투입 호퍼, 하단 탄창식 배출 슈트,
 *          설비 상단 → 우측 벽면 → 천장 → 벙커 중앙 엑소슈트 도크로 뻗는 굵은 구리 전력 배선 3가닥(ConduitPulseLine).
 * 2.2초 연출:
 *  0.00~0.15 버튼이 깊숙이(0.06m) 눌리며 잠김
 *  0.15~1.25 유압 프레스가 내려와 챔버 속 흑요석·마그마 결정을 짓누르고, 청록·주황 플라즈마 코어가 응축
 *  1.25      압축 임계: 시안 #00E5FF 발광 펄스가 구리 배선을 타고 0.6초 동안 중앙 도크까지 흐르고,
 *            동시에 천장 작업등이 0.5초간 1.45배로 확 밝아졌다 안정화 (WorkshopPowerSurge)
 *  1.85~2.20 하단 배출 슈트에서 청록 코어 고압 열전지가 '찰칵-팅!' 튕겨 나와 트레이에 정렬
 */
import * as THREE from 'three';
import { RawMaterialType } from '../../Data/Enums/index.ts';
import { createRawMaterialGrain } from '../Carry/CarryItems.ts';
import { BaseProcessingStation } from './BaseProcessingStation.ts';
import type { SpectacleCue, StationAnimView, StationDeps, StationParts } from './BaseProcessingStation.ts';
import { phase01, smooth01 } from './StationKit.ts';
import { ConduitPulseLine, ParticleEmitter } from './WorkshopFx.ts';

const PLATE_REST_Y = 1.55;
const PLATE_PRESSED_Y = 0.74;

export class ThermalExtractorStation extends BaseProcessingStation {
  protected readonly actuatorLabels = { name: '압축 버튼', ready: '[E] 압축 버튼 강타' } as const;
  protected readonly readoutCode = 'THERMAL';

  readonly conduits: ConduitPulseLine[] = [];
  private buttonCap!: THREE.Group;
  private piston!: THREE.Group;
  private ores!: THREE.Group;
  private core!: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private coreLight: THREE.PointLight | null = null;
  private plasma!: ParticleEmitter;
  private junctionLed!: THREE.MeshStandardMaterial;
  private readonly cyan = new THREE.Color();
  private readonly orange = new THREE.Color('#FF8A00');
  private pulseT = -1;
  private pulseGain = 0;
  private plasmaAcc = 0;

  constructor(deps: StationDeps) {
    super(deps, 'THERMAL');
    this.cyan.set(this.spectacle.peakColor);
    this.assemble();
  }

  /** 버튼 눌림 깊이 (m). */
  get buttonDepth(): number {
    return -this.buttonCap.position.z;
  }

  /** 프레스 판 높이 (설비 로컬 y). */
  get pressPlateY(): number {
    return this.piston.position.y;
  }

  get coreScale(): number {
    return this.core.scale.x;
  }

  /** 첫 번째 배선의 펄스 머리 위치 (0~1, 흐르지 않으면 범위 밖). */
  get conduitPulseFront(): number {
    return this.conduits[0]?.pulseFront ?? -1;
  }

  get conduitPulseGain(): number {
    return this.conduits[0]?.pulseGain ?? 0;
  }

  /** 배선 길이 (m). */
  get conduitLengthMeters(): number {
    return this.conduits[0]?.lengthMeters ?? 0;
  }

  protected build(): StationParts {
    const f = this.frame;
    const m = this.m;
    // 하부 기단 + 4 기둥 + 상부 헤드
    const baseMesh = f.box([1.6, 0.5, 1.3], [0, 0.25, -0.1], m.darkSteel, f.group, 'ExtractorBase');
    const baseCollider = f.collider([1.6, 0.5, 1.3], [0, 0.25, -0.1]);
    for (const x of [-0.7, 0.7]) for (const z of [-0.65, 0.45]) f.box([0.12, 1.2, 0.12], [x, 1.1, z], m.steel);
    const headMesh = f.box([1.6, 0.5, 1.3], [0, 1.95, -0.1], m.darkSteel, f.group, 'ExtractorHead');
    const headCollider = f.collider([1.6, 0.5, 1.3], [0, 1.95, -0.1]);
    f.box([1.64, 0.06, 1.34], [0, 1.72, -0.1], m.hazard);
    // 강화유리 압축 챔버 (앞면 개폐식 문틀 + 유리)
    const glass = new THREE.MeshStandardMaterial({ color: '#BFEFF5', transparent: true, opacity: 0.18, roughness: 0.04, metalness: 0, depthWrite: false });
    f.box([1.0, 1.18, 0.86], [0, 1.1, 0.0], glass, f.group, 'CompressionChamberGlass');
    for (const [sx, sy, sz, x, y, z] of [[1.06, 0.05, 0.05, 0, 0.53, 0.44], [1.06, 0.05, 0.05, 0, 1.67, 0.44], [0.05, 1.18, 0.05, -0.52, 1.1, 0.44], [0.05, 1.18, 0.05, 0.52, 1.1, 0.44]] as const) f.box([sx, sy, sz], [x, y, z], m.steel);
    const chamberCollider = f.collider([1.06, 1.18, 0.9], [0, 1.1, 0.0]);
    // 유압 프레스 피스톤 (로드 + 판)
    this.piston = new THREE.Group();
    this.piston.position.set(0, PLATE_REST_Y, 0);
    f.group.add(this.piston);
    f.box([0.86, 0.08, 0.7], [0, 0, 0], m.steel, this.piston, 'PressPlate');
    f.mesh(new THREE.CylinderGeometry(0.075, 0.075, 1.1, 14), new THREE.MeshStandardMaterial({ color: '#C9CED4', metalness: 0.95, roughness: 0.15 }), [0, 0.55, 0], this.piston, 'PressRod');
    // 챔버 속 원석 (흑요석·마그마 결정): 배치가 돌 때 보이고 프레스에 눌려 납작해진다
    this.ores = new THREE.Group();
    this.ores.position.set(0, 0.52, 0);
    f.group.add(this.ores);
    const obs = createRawMaterialGrain(RawMaterialType.RawObsidian);
    const mag = createRawMaterialGrain(RawMaterialType.MagmaCrystal);
    for (let i = 0; i < 6; i++) {
      const src = i % 2 ? mag : obs;
      const ore = new THREE.Mesh(src.geometry, src.material);
      ore.scale.setScalar(0.085 + (i % 3) * 0.012);
      ore.position.set(((i % 3) - 1) * 0.22, 0.09, (Math.floor(i / 3) - 0.5) * 0.25);
      ore.rotation.set(i * 0.7, i * 1.3, 0);
      this.ores.add(ore);
    }
    // 플라즈마 코어 + 내부 빛 + 입자
    this.core = f.mesh(new THREE.SphereGeometry(0.13, 20, 14), new THREE.MeshStandardMaterial({ color: '#022024', emissive: this.spectacle.peakColor, emissiveIntensity: 0, roughness: 0.2, toneMapped: false, transparent: true, opacity: 0.95 }), [0, 0.98, 0], f.group, 'PlasmaCore');
    this.core.scale.setScalar(0.001);
    this.plasma = new ParticleEmitter(140, { color: '#AFFBFF', endColor: '#FF8A00', sizeMeters: 0.045, additive: true, gravity: 0, drag: 3.5, opacity: 1 });
    f.group.add(this.plasma.points);
    if (f.visuals) {
      this.coreLight = new THREE.PointLight(this.spectacle.peakColor, 0, 6, 1.8);
      this.coreLight.position.set(0, 1.0, 0.35);
      f.group.add(this.coreLight);
    }
    // 좌측 측면 투입 호퍼 (받침 기둥 + 챔버로 들어가는 공급관)
    f.box([0.26, 1.06, 0.26], [-1.05, 0.53, 0.0], m.darkSteel);
    f.pipe([-1.05, 1.12, 0], [-0.52, 1.25, 0], 0.07, m.steel);
    f.collider([0.3, 1.06, 0.3], [-1.05, 0.53, 0.0], 'world');
    // 전면 돌출 대형 압축 버튼 (붉은 링 하우징 + 청록 캡)
    const housing = f.box([0.32, 0.86, 0.32], [1.0, 0.43, 0.45], m.darkSteel, f.group, 'CompressorButtonPost');
    // 붉은 링은 얇게 뒤쪽에: 눌린 청록 캡이 링보다 앞에 남아 보인다
    const ring = f.mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.03, 24), new THREE.MeshStandardMaterial({ color: '#B3261E', roughness: 0.4, metalness: 0.3 }), [1.0, 0.95, 0.615], f.group, 'CompressorButtonRing');
    ring.rotation.x = Math.PI / 2;
    this.buttonCap = new THREE.Group();
    this.buttonCap.position.set(0, 0, 0);
    const capHolder = new THREE.Group();
    capHolder.position.set(1.0, 0.95, 0.67);
    f.group.add(capHolder);
    capHolder.add(this.buttonCap);
    const cap = f.mesh(new THREE.CylinderGeometry(0.1, 0.105, 0.08, 24), new THREE.MeshStandardMaterial({ color: '#0B3A40', emissive: this.spectacle.peakColor, emissiveIntensity: 1.2, roughness: 0.3, toneMapped: false }), [0, 0, 0], this.buttonCap, 'CompressorButtonCap');
    cap.rotation.x = Math.PI / 2;
    f.box([0.34, 0.3, 0.06], [1.0, 0.95, 0.57], m.steel);
    const buttonCollider = f.collider([0.36, 1.02, 0.44], [1.0, 0.51, 0.5]);
    // 하단 탄창식 배출 슈트 + 좌측 트레이
    f.box([0.22, 0.14, 0.4], [-0.6, 0.36, 0.62], m.steel, f.group, 'MagazineChute');
    const trayCenter: [number, number, number] = [-0.6, 0.22, 0.9];
    const trayBase = f.box([0.66, 0.05, 0.5], [trayCenter[0], 0.195, trayCenter[2]], m.steel, f.group, 'OutputTrayBase');
    for (const [sx, sz, x, z] of [[0.68, 0.03, 0, -0.26], [0.68, 0.03, 0, 0.26], [0.03, 0.52, -0.34, 0], [0.03, 0.52, 0.34, 0]] as const) f.box([sx, 0.07, sz], [trayCenter[0] + x, 0.25, trayCenter[2] + z], m.hazard);
    f.box([0.5, 0.17, 0.4], [trayCenter[0], 0.085, trayCenter[2]], m.darkSteel);
    const trayCollider = f.collider([0.7, 0.3, 0.54], [trayCenter[0], 0.15, trayCenter[2]]);
    // 구리 전력 배선: 설비 상단 → 우측 벽 → 천장 → 중앙 엑소슈트 도크
    this.buildConduits();
    return {
      hopper: { mouth: [-1.05, 1.48, 0.0], mouthSize: [0.5, 0.5], depth: 0.38, pourFrom: [0, 0.46] },
      actuator: { collider: buttonCollider, meshes: [cap, housing] },
      body: { colliders: [baseCollider, headCollider, chamberCollider], meshes: [baseMesh, headMesh] },
      tray: { center: trayCenter, size: [0.6, 0.44], gate: [-0.6, 0.34, 0.66], collider: trayCollider, meshes: [trayBase] },
      ejectFrom: [-0.6, 0.36, 0.4],
      readout: { at: [0, 1.95, 0.556], size: [0.9, 0.3] },
      feedFlange: { at: [-1.32, 1.3, 0.0], side: -1 },
    };
  }

  private buildConduits(): void {
    const f = this.frame;
    const H = this.d.ctx.config.hangarDimensions;
    const dock = this.d.ctx.config.layout.exosuitDock;
    const wallX = H.widthMeters / 2 - 0.45;
    const ceilY = H.ceilingHeightMeters - 3.1;
    const dropX = dock.position[0] + dock.platformSizeMeters / 2 - 0.6;
    const endY = dock.frameHeightMeters + 0.3;
    const offsets = [0.3, 0.45, 0.6];
    offsets.forEach((xk, k) => {
      const start = f.toHangarLocal([xk, 2.2, -0.55]);
      const hz = start[2];
      const pts: Array<[number, number, number]> = [
        start,
        [start[0], 2.95, hz],
        [wallX, 2.95, hz],
        [wallX, ceilY + k * 0.14, hz],
        [dropX + k * 0.14, ceilY + k * 0.14, hz],
        [dropX + k * 0.14, ceilY + k * 0.14, dock.position[2]],
        [dropX + k * 0.14, endY, dock.position[2]],
      ];
      const local = pts.map((p) => new THREE.Vector3(...f.toStationLocal(p)));
      const line = new ConduitPulseLine(local, 0.045, this.spectacle.peakColor, this.d.shared.powerSurge.pulseWidth);
      f.group.add(line.mesh);
      this.conduits.push(line);
    });
    // 배선 고정 브래킷 (벽면 2m 간격) + 중앙 도크 접속함
    const bracketZ = f.toHangarLocal([0.45, 0, 0])[2];
    for (let y = 4; y < ceilY; y += 2) {
      const at = f.toStationLocal([wallX, y, bracketZ]);
      f.box([0.12, 0.08, 0.5], at, this.m.darkSteel);
    }
    this.junctionLed = new THREE.MeshStandardMaterial({ color: '#0B3A40', emissive: this.spectacle.peakColor, emissiveIntensity: 0.3, toneMapped: false });
    const jAt = f.toStationLocal([dropX + 0.14, endY - 0.18, dock.position[2]]);
    f.box([0.6, 0.32, 0.34], jAt, this.m.steel, f.group, 'DockPowerJunction');
    f.box([0.4, 0.06, 0.36], [jAt[0], jAt[1] + 0.08, jAt[2]], this.junctionLed);
  }

  protected onSpectacleStart(): void {
    this.d.audio()?.playThermalSurge(this.spectacle, this.d.shared.powerSurge.pulseTravelSec);
  }

  protected onCue(cue: SpectacleCue): void {
    if (cue === 'peak') {
      // 압축 임계 순간: 벙커 전체 전력 서지
      this.firePowerSurge();
      this.pulseT = 0;
      this.pulseGain = this.d.shared.powerSurge.pulseGain;
    }
  }

  protected onBatchCompleted(mode: 'immediate' | 'background'): void {
    if (mode === 'background') {
      // 자동 정련 배치는 조명 서지 없이 약한 배선 펄스만
      this.pulseT = 0;
      this.pulseGain = this.d.shared.powerSurge.backgroundPulseGain;
    }
  }

  protected animate(dt: number, timeSec: number, v: StationAnimView): void {
    const s = this.spectacle;
    const T = this.config.immediateCycleDurationSec;
    const t = v.spectacleT;
    // ── 버튼: 0.15초에 깊숙이 눌려 잠김 → 배출 뒤 튀어 오름 ──
    let press = 0;
    if (t >= 0) press = t < s.actuatorTravelSec ? smooth01(t / s.actuatorTravelSec) : 1 - smooth01(phase01(t, s.ejectStartSec, T));
    this.buttonCap.position.z = -s.actuatorTravel * press;
    // ── 프레스: 무겁게 내려와 짓누름 → 임계 뒤 올라감 ──
    let down: number;
    if (t >= 0) {
      const p = phase01(t, s.processStartSec, s.processEndSec);
      down = t < s.peakSec ? p * p * (1.6 - 0.6 * p) : 1 - smooth01(phase01(t, s.peakSec, s.peakSec + 0.6));
    } else if (v.state === 'BACKGROUND_RUNNING') {
      const p = v.backgroundProgress;
      down = p < 0.6 ? smooth01(p / 0.6) : 1 - smooth01((p - 0.6) / 0.4);
    } else down = 0;
    this.piston.position.y = PLATE_REST_Y + (PLATE_PRESSED_Y - PLATE_REST_Y) * down;
    // ── 원석 짓눌림 ──
    this.ores.visible = v.inProcess > 0;
    const plateBottom = this.piston.position.y - 0.04 - this.ores.position.y;
    const squash = Math.min(1, Math.max(0.28, plateBottom / 0.2));
    for (const ore of this.ores.children) ore.scale.y = ore.scale.x * squash;
    // ── 플라즈마 코어 응축 → 임계 섬광 → 소멸 ──
    let charge: number;
    if (t >= 0) charge = t < s.peakSec ? smooth01(phase01(t, s.processStartSec, s.peakSec)) : (1 - smooth01(phase01(t, s.peakSec, s.ejectStartSec))) * 1.0;
    else if (v.state === 'BACKGROUND_RUNNING') charge = 0.35 * Math.max(0, Math.sin(v.backgroundProgress * Math.PI));
    else charge = 0;
    const flash = t >= s.peakSec && t < s.peakSec + 0.15 ? 2.2 : 1;
    const mix = 0.5 + 0.5 * Math.sin(timeSec * 9);
    this.core.material.emissive.copy(this.cyan).lerp(this.orange, mix * 0.55 * (1 - charge * 0.5));
    this.core.material.emissiveIntensity = s.peakEmissiveIntensity * charge * flash;
    this.core.scale.setScalar(Math.max(0.001, 0.25 + 1.35 * charge) * (1 + 0.06 * Math.sin(timeSec * 31)));
    this.core.visible = charge > 0.01;
    if (this.coreLight) this.coreLight.intensity = 7 * charge * flash;
    // ── 플라즈마 입자 ──
    this.plasmaAcc += (charge > 0.05 ? 110 * charge : 0) * dt;
    const n = Math.floor(this.plasmaAcc);
    if (n > 0) {
      this.plasmaAcc -= n;
      this.plasma.emit(n, { x: 0, y: 0.98, z: 0 }, (out) => out.set((Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 2), [0.15, 0.35], 0.06);
    }
    this.plasma.update(dt);
    // ── 구리 배선 펄스 (0 → 1을 pulseTravelSec 동안) ──
    const P = this.d.shared.powerSurge;
    if (this.pulseT >= 0) {
      this.pulseT += dt;
      const front = this.pulseT / P.pulseTravelSec;
      const fade = front > 1 ? Math.max(0, 1 - (front - 1) * 3) : 1;
      this.conduits.forEach((c, k) => c.setPulse(front - k * 0.03, this.pulseGain * fade));
      this.junctionLed.emissiveIntensity = 0.3 + (front >= 0.95 ? 4 * fade : 0);
      if (fade <= 0) {
        this.pulseT = -1;
        for (const c of this.conduits) c.setPulse(-1, 0);
      }
    } else this.junctionLed.emissiveIntensity = 0.3 + 0.15 * Math.sin(timeSec * 2);
  }
}
