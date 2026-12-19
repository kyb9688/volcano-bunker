/**
 * ③ 화학 정제기 (ChemicalRefinerStation → CoolantCartridge).
 * 3D 구성: 좌측 분진 카트리지 회전 장착 슬롯(RefinerSlotInteractable) + 그 위 유황 분말 투입 호퍼,
 *          중앙 투명 강화유리 원통 반응 실린더(내부 액체 메시 + 기포 입자), 우측 냉각 카트리지 배출 랙 + 트레이.
 * 2.5초 연출:
 *  0.00~0.35 장착 노즐이 90° 회전하며 잠김 ('딸깍-위잉')
 *  0.35~2.05 실린더 액체 수위가 차오르며 기포가 격렬하게 끓고, 색이 탁한 화산재 회색 #6E6D68 → 맑은 청록 #00E5FF로 부드럽게 보간
 *  2.05~2.50 정제 완료: 액체가 하단 배관으로 빠지고(배관이 청록으로 빛남), 2.2초부터 우측 랙에서 냉각제 카트리지가 밀려 나옴
 */
import * as THREE from 'three';
import { BaseProcessingStation } from './BaseProcessingStation.ts';
import type { StationAnimView, StationDeps, StationParts } from './BaseProcessingStation.ts';
import { phase01, smooth01 } from './StationKit.ts';
import { ParticleEmitter } from './WorkshopFx.ts';

const CYL_BOTTOM = 0.52;
const CYL_HEIGHT = 1.26;
const CYL_RADIUS = 0.34;
const LEVEL_IDLE = 0.12;
const LEVEL_FULL = 0.92;

export class ChemicalRefinerStation extends BaseProcessingStation {
  protected readonly actuatorLabels = { name: '분진 카트리지 슬롯', ready: '[E] 분진 카트리지 회전 결합' } as const;
  protected readonly readoutCode = 'CHEM';

  private nozzle!: THREE.Group;
  private liquid!: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;
  private drainMaterial!: THREE.MeshStandardMaterial;
  private bubbles!: ParticleEmitter;
  private dustCartridge!: THREE.Group;
  private readonly dirty = new THREE.Color();
  private readonly clean = new THREE.Color();
  private bubbleAcc = 0;
  private levelNow = LEVEL_IDLE;
  private clarity = 0;

  constructor(deps: StationDeps) {
    super(deps, 'CHEM');
    this.dirty.set(this.spectacle.idleColor);
    this.clean.set(this.spectacle.peakColor);
    this.assemble();
  }

  /** 노즐 회전 각도 (도). */
  get nozzleDeg(): number {
    return THREE.MathUtils.radToDeg(this.nozzle.rotation.z);
  }

  /** 실린더 액체 수위 (0~1). */
  get liquidLevel(): number {
    return this.levelNow;
  }

  /** 액체 색 (#RRGGBB) — 회색에서 청록으로 보간. */
  get liquidHex(): string {
    return `#${this.liquid.material.color.getHexString().toUpperCase()}`;
  }

  /** 회색 → 청록 보간 진행도 (0~1). */
  get liquidClarity(): number {
    return this.clarity;
  }

  get bubbleCount(): number {
    return this.bubbles.aliveCount;
  }

  protected build(): StationParts {
    const f = this.frame;
    const m = this.m;
    // 하부 캐비닛
    const cabinet = f.box([1.7, 0.45, 1.2], [0, 0.225, -0.1], m.darkSteel, f.group, 'RefinerCabinet');
    const cabinetCollider = f.collider([1.7, 0.45, 1.2], [0, 0.225, -0.1]);
    f.box([1.74, 0.05, 1.24], [0, 0.45, -0.1], m.hazard);
    // 중앙 투명 강화유리 반응 실린더 + 상하 금속 캡 + 볼트 기둥
    const glass = new THREE.MeshStandardMaterial({ color: '#D8F6FA', transparent: true, opacity: 0.2, roughness: 0.03, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
    f.mesh(new THREE.CylinderGeometry(CYL_RADIUS, CYL_RADIUS, CYL_HEIGHT, 32, 1, true), glass, [0, CYL_BOTTOM + CYL_HEIGHT / 2, 0], f.group, 'ReactionCylinderGlass');
    const capTop = f.mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 28), m.steel, [0, CYL_BOTTOM + CYL_HEIGHT + 0.05, 0], f.group, 'CylinderCapTop');
    f.mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.08, 28), m.steel, [0, CYL_BOTTOM - 0.03, 0]);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      f.pipe([Math.cos(a) * 0.38, CYL_BOTTOM, Math.sin(a) * 0.38], [Math.cos(a) * 0.38, CYL_BOTTOM + CYL_HEIGHT, Math.sin(a) * 0.38], 0.018, m.darkSteel);
    }
    const cylCollider = f.collider([0.84, CYL_HEIGHT + 0.12, 0.84], [0, CYL_BOTTOM + CYL_HEIGHT / 2, 0]);
    // 액체 (밑면 기준으로 늘어나게 원점을 바닥에)
    const liquidGeometry = new THREE.CylinderGeometry(CYL_RADIUS - 0.025, CYL_RADIUS - 0.025, 1, 28);
    liquidGeometry.translate(0, 0.5, 0);
    this.liquid = f.mesh(liquidGeometry, new THREE.MeshStandardMaterial({ color: this.spectacle.idleColor, emissive: this.spectacle.idleColor, emissiveIntensity: 0.05, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.86 }), [0, CYL_BOTTOM + 0.01, 0], f.group, 'ReactionLiquid');
    this.liquid.scale.y = LEVEL_IDLE * CYL_HEIGHT;
    this.bubbles = new ParticleEmitter(200, { color: '#F0FBFF', endColor: '#9EEFFA', sizeMeters: 0.035, additive: false, gravity: 2.5, drag: 1.2, opacity: 0.8 });
    f.group.add(this.bubbles.points);
    // 좌측 분진 카트리지 회전 장착 슬롯 (하우징 + 앞으로 튀어나온 노즐 + T 손잡이 + 꽂힌 분진 카트리지)
    const housing = f.box([0.46, 0.6, 0.52], [-0.62, 0.75, 0.05], m.darkSteel, f.group, 'RefinerSlotHousing');
    f.pipe([-0.39, 0.62, 0.05], [-0.3, 0.62, 0.0], 0.05, m.steel);
    this.nozzle = new THREE.Group();
    this.nozzle.position.set(-0.62, 0.78, 0.33);
    f.group.add(this.nozzle);
    const nozzleBody = f.mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 24), m.steel, [0, 0, 0], this.nozzle, 'RefinerSlotNozzle');
    nozzleBody.rotation.x = Math.PI / 2;
    const handle = f.box([0.34, 0.05, 0.05], [0, 0, 0.08], new THREE.MeshStandardMaterial({ color: '#B3261E', roughness: 0.45, metalness: 0.2 }), this.nozzle, 'RefinerSlotHandle');
    this.dustCartridge = new THREE.Group();
    this.dustCartridge.position.set(0, 0, 0.17);
    this.nozzle.add(this.dustCartridge);
    const dustShell = f.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.16, 24), new THREE.MeshStandardMaterial({ color: '#C9B23A', roughness: 0.9 }), [0, 0, 0], this.dustCartridge);
    dustShell.rotation.x = Math.PI / 2;
    const slotCollider = f.collider([0.5, 0.64, 0.66], [-0.62, 0.75, 0.12]);
    // 우측 냉각 카트리지 배출 랙 (기둥 + 선반 + 보관 카트리지)
    for (const x of [0.56, 1.04]) for (const z of [-0.3, 0.3]) f.box([0.05, 0.95, 0.05], [x, 0.93, z], m.steel);
    for (const y of [0.6, 0.92, 1.24]) f.box([0.52, 0.03, 0.64], [0.8, y, 0], m.grate);
    const rackCollider = f.collider([0.56, 0.95, 0.66], [0.8, 0.93, 0]);
    // 실린더 → 랙 배수관 (정제 완료 시 청록으로 빛남)
    this.drainMaterial = new THREE.MeshStandardMaterial({ color: '#3A4048', emissive: this.spectacle.peakColor, emissiveIntensity: 0, metalness: 0.7, roughness: 0.35, toneMapped: false });
    f.pipe([0.3, 0.55, 0], [0.62, 0.55, 0], 0.045, this.drainMaterial);
    f.pipe([0.62, 0.55, 0], [0.8, 0.7, 0.05], 0.045, this.drainMaterial);
    // 우측 앞 트레이
    const trayCenter: [number, number, number] = [0.8, 0.22, 0.86];
    const trayBase = f.box([0.6, 0.05, 0.5], [trayCenter[0], 0.195, trayCenter[2]], m.steel, f.group, 'OutputTrayBase');
    for (const [sx, sz, x, z] of [[0.62, 0.03, 0, -0.26], [0.62, 0.03, 0, 0.26], [0.03, 0.52, -0.31, 0], [0.03, 0.52, 0.31, 0]] as const) f.box([sx, 0.08, sz], [trayCenter[0] + x, 0.25, trayCenter[2] + z], m.hazard);
    f.box([0.46, 0.17, 0.4], [trayCenter[0], 0.085, trayCenter[2]], m.darkSteel);
    const trayCollider = f.collider([0.64, 0.3, 0.54], [trayCenter[0], 0.15, trayCenter[2]]);
    // 표시기 받침 (실린더 위)
    f.box([0.06, 0.24, 0.06], [0, CYL_BOTTOM + CYL_HEIGHT + 0.22, -0.05], m.steel);
    return {
      hopper: { mouth: [-0.62, 1.43, 0.05], mouthSize: [0.42, 0.42], depth: 0.36, pourFrom: [0, 0.44] },
      actuator: { collider: slotCollider, meshes: [nozzleBody, handle, housing] },
      body: { colliders: [cabinetCollider, cylCollider, rackCollider], meshes: [cabinet, capTop] },
      tray: { center: trayCenter, size: [0.54, 0.44], gate: [0.8, 0.5, 0.62], collider: trayCollider, meshes: [trayBase] },
      ejectFrom: [0.8, 0.66, 0.05],
      readout: { at: [0, CYL_BOTTOM + CYL_HEIGHT + 0.42, 0.0], size: [0.74, 0.26] },
      feedFlange: { at: [-0.88, 1.25, 0.05], side: -1 },
    };
  }

  protected onSpectacleStart(): void {
    this.d.audio()?.playChemicalRefine(this.spectacle);
  }

  protected animate(dt: number, timeSec: number, v: StationAnimView): void {
    const s = this.spectacle;
    const T = this.config.immediateCycleDurationSec;
    const t = v.spectacleT;
    // ── 노즐 90° 회전 잠금 → 배출 뒤 되돌림 ──
    let turn = 0;
    if (t >= 0) turn = t < s.actuatorTravelSec ? smooth01(t / s.actuatorTravelSec) : 1 - smooth01(phase01(t, s.ejectStartSec, T));
    this.nozzle.rotation.z = THREE.MathUtils.degToRad(s.actuatorTravel) * turn;
    this.dustCartridge.visible = v.inProcess > 0 || v.queued > 0;
    // ── 액체 수위·색 ──
    let level: number;
    let clarity: number;
    let boil: number;
    if (t >= 0) {
      const fill = smooth01(phase01(t, s.processStartSec, s.processEndSec));
      const drain = smooth01(phase01(t, s.peakSec, T));
      level = LEVEL_IDLE + (LEVEL_FULL - LEVEL_IDLE) * fill * (1 - drain * 0.9);
      clarity = smooth01(phase01(t, s.processStartSec, s.peakSec));
      boil = t >= s.ventStartSec && t < s.ventStartSec + s.ventDurationSec ? 1 : 0.1;
    } else if (v.state === 'BACKGROUND_RUNNING') {
      const p = v.backgroundProgress;
      level = LEVEL_IDLE + (LEVEL_FULL - LEVEL_IDLE) * 0.7 * Math.sin(Math.min(1, p) * Math.PI);
      clarity = smooth01(p);
      boil = 0.45;
    } else {
      level = LEVEL_IDLE;
      clarity = 0;
      boil = 0;
    }
    this.levelNow = level;
    this.clarity = clarity;
    this.liquid.scale.y = Math.max(0.01, level * CYL_HEIGHT);
    const mat = this.liquid.material;
    mat.color.copy(this.dirty).lerp(this.clean, clarity);
    mat.emissive.copy(mat.color);
    mat.emissiveIntensity = 0.05 + s.peakEmissiveIntensity * 0.5 * clarity;
    mat.opacity = 0.86 - 0.18 * clarity;
    // ── 배수관: 정제 완료 순간부터 청록으로 흐름 ──
    const draining = t >= s.peakSec && t < T;
    this.drainMaterial.emissiveIntensity = draining ? 2.6 * (0.6 + 0.4 * Math.sin(timeSec * 30)) : 0;
    // ── 기포 ──
    this.bubbleAcc += 160 * boil * dt;
    const n = Math.floor(this.bubbleAcc);
    if (n > 0) {
      this.bubbleAcc -= n;
      const top = level * CYL_HEIGHT;
      this.bubbles.emit(n, { x: 0, y: CYL_BOTTOM + 0.04, z: 0 }, (out) => {
        const a = Math.random() * Math.PI * 2;
        out.set(Math.cos(a) * 0.15 * Math.random(), 0.6 + Math.random() * 1.2 * boil, Math.sin(a) * 0.15 * Math.random());
      }, [0.2, 0.2 + top * 0.55], (CYL_RADIUS - 0.08) * 2);
    }
    this.bubbles.update(dt);
  }
}
