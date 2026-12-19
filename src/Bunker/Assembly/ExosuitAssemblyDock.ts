/**
 * Step 7 중앙 엑소슈트 조립 도크 물리 장착 (ExosuitAssemblyDock).
 * 격납고 중앙 정면(Step 5 배치)의 발판 + 천장 체인에 걸린 빈 기초 프레임 위에, 파츠 5종을 실제로 끼워 넣는다.
 *  5-1. 반투명 홀로그램 가이드 슬롯: 손에 PowerTested 파츠를 들면 그 partId 슬롯(localPos)에 청록 #00E5FF 와이어프레임 실루엣이
 *       hologramPulseHz로 맥동하며 나타난다. 도크 반경 interactionRadiusMeters(2.6m) 안에서 슬롯을 보면 "[E] 파츠 도크 장착: {파츠명}".
 *  5-2. 체결: [E] → 손의 파츠가 mountSnapDurationSec(0.4s) 동안 슬롯 정위치로 안착 → 측면 기둥의 다관절 공압 정비 암이
 *       2관절 IK로 볼트 지점까지 스윙 → 렌치 헤드가 wrenchTightenDurationSec(0.65s) 회전 '드르륵- 텅!'
 *       → 체결 순간 #FF8A00 + #00E5FF 스파크, PartLifecycle → MountedOnDock, 상단 5구 LED 해당 칸 #FF4D1A → #00E5FF.
 *  5/5: 완료 차임, 상단 비콘 청록 전환, 우측 기둥 엑소슈트 기동 레버(ExosuitIgnitionLever) 잠금 커버 개방 → Step 8 피날레 준비.
 * 좌표: 엑소슈트 로컬(StationFrame) 원점 = 도크 발판 윗면 중심, +z = 엑소슈트 정면 (격납고 입구 쪽, 월드 −z).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { solveTwoBoneIk } from '../../Core/Formulas/RestorationFormulas.ts';
import { GROUPS_SIGHT_ONLY } from '../../Core/Physics/CollisionGroups.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { dockBoltPoint } from '../../Data/Configs/PartRestorationConfig.ts';
import type { DockPartSlotConfig, PartRestorationConfig } from '../../Data/Configs/PartRestorationConfig.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import type { RestorationAndDockAudio } from '../../Audio/RestorationAndDockAudio.ts';
import { CarryablePartItem } from '../Carry/CarryItems.ts';
import { FocusHighlighter, PALETTE, box, signPanel, strut } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';
import { StationFrame, phase01, smooth01 } from '../Processing/StationKit.ts';
import { ParticleEmitter } from '../Processing/WorkshopFx.ts';
import { buildRestoredPartModel } from '../Restoration/ProceduralExosuitPartFactory.ts';

const WELD_ORANGE = '#FF8A00';

export interface DockHooks {
  /** 사람 발 위치 (월드) — 도크 반경 판정. 없으면 반경 검사 생략. */
  readonly playerPosition?: () => THREE.Vector3 | null;
  readonly audio?: () => RestorationAndDockAudio | null;
}

export interface ExosuitAssemblyDockDeps {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly config: PartRestorationConfig;
  readonly hooks: DockHooks;
  readonly deny: () => void;
}

interface DockSlot {
  readonly config: DockPartSlotConfig;
  readonly hologram: THREE.Group;
  readonly collider: RAPIER.Collider;
  readonly receiver: ICarryReceiver;
  readonly focus: IInteractable;
  mounted: CarryablePartItem | null;
}

interface MountJob {
  readonly slot: DockSlot;
  readonly item: CarryablePartItem;
  readonly fromPos: THREE.Vector3;
  readonly fromQuat: THREE.Quaternion;
  readonly fromScale: number;
  t: number;
  bolted: boolean;
  audioStarted: boolean;
}

export class ExosuitAssemblyDock {
  readonly frame: StationFrame;
  readonly lever: IInteractable;
  readonly platformCollider: RAPIER.Collider;
  readonly leverCollider: RAPIER.Collider | null;

  private readonly d: ExosuitAssemblyDockDeps;
  private readonly cfg: PartRestorationConfig['assemblyDock'];
  private readonly slots = new Map<ExosuitPartId, DockSlot>();
  private readonly ledMaterials = new Map<ExosuitPartId, THREE.MeshStandardMaterial>();
  private readonly holoMaterial: THREE.MeshBasicMaterial;
  private readonly holoEdgeMaterial: THREE.LineBasicMaterial;
  private readonly arms: THREE.Group[] = [];
  private readonly wrenchYaw = new THREE.Group();
  private readonly wrenchShoulder = new THREE.Group();
  private readonly wrenchElbow = new THREE.Group();
  private readonly wrenchHead = new THREE.Group();
  private readonly wrenchRest: THREE.Vector3;
  private readonly wrenchTarget = new THREE.Vector3();
  private readonly beaconMaterial: THREE.MeshStandardMaterial;
  private readonly beaconPivot = new THREE.Group();
  private readonly beaconLight: THREE.PointLight | null;
  private readonly coverPivot = new THREE.Group();
  private readonly leverPivot = new THREE.Group();
  private readonly leverKnob: THREE.MeshStandardMaterial;
  private readonly sparksOrange: ParticleEmitter | null;
  private readonly sparksCyan: ParticleEmitter | null;
  private readonly steamEmitter: ParticleEmitter | null;
  private readonly cradleGroup = new THREE.Group();
  private readonly dorsalLeftPivot = new THREE.Group();
  private readonly dorsalRightPivot = new THREE.Group();
  private readonly chainGroup = new THREE.Group();
  private readonly lockPinsGroup = new THREE.Group();
  private readonly interiorSpineLed: THREE.MeshStandardMaterial | null;
  private readonly leverHighlight: FocusHighlighter;
  private readonly platformTop = 0.28;
  private heldPartId: ExosuitPartId | null = null;
  private heldPartState: PartLifecycleState | null = null;
  private job: MountJob | null = null;
  private completeT = -1;
  private completeFired = false;
  private coverT = 0;
  private leverPull = 0;
  private leverLatched = false;
  private leverLatchedDeg = 0;
  private dorsalOpen01 = 0;
  private cradleYaw = 0;
  private harnessRelease01 = 0;
  private mountedAttachedToCradle = false;

  private boltLog: ExosuitPartId[] = [];

  constructor(deps: ExosuitAssemblyDockDeps) {
    this.d = deps;
    this.cfg = deps.config.assemblyDock;
    const ctx = deps.ctx;
    const hc = ctx.config;
    const ed = hc.layout.exosuitDock;
    const m = ctx.materials;
    const H = hc.hangarDimensions.ceilingHeightMeters;
    const ps = ed.platformSizeMeters;
    const top = this.platformTop;
    // 엑소슈트 정면(+z 로컬)이 격납고 입구(월드 −z)를 보도록 180° 돌린 프레임, 원점 = 발판 윗면
    this.frame = new StationFrame(ctx, new THREE.Vector3(ed.position[0], top, ed.position[2]), Math.PI, 'ExosuitAssemblyDock');
    const f = this.frame;

    // ── 발판 (물리) ──
    f.box([ps, top, ps], [0, -top / 2, 0], m.darkSteel, f.group, 'ExosuitDockPlatform');
    this.platformCollider = f.collider([ps, top, ps], [0, -top / 2, 0], 'fixture');
    if (ctx.visuals) {
      // 클린 화이트 연구소 중앙 투명 유리 격납 실린더 + 청록 홀로그램 링 + 천장 연결 슈라우드 (레퍼런스 센터피스)
      const cylR = 1.65;
      const cylH = 4.2;
      const glassMat = new THREE.MeshPhysicalMaterial({
        color: '#CFF4FF',
        transparent: true,
        opacity: 0.16,
        roughness: 0.06,
        metalness: 0.05,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const glassCyl = new THREE.Mesh(new THREE.CylinderGeometry(cylR, cylR, cylH, 36, 1, true), glassMat);
      glassCyl.position.set(0, cylH / 2 + 0.08, 0);
      glassCyl.name = 'ExosuitLabGlassCylinder';
      f.group.add(glassCyl);

      // 하단 2단 화이트 원형 발판 + 짙은 슬레이트 테두리 링
      const baseOuter = new THREE.Mesh(new THREE.CylinderGeometry(cylR + 0.45, cylR + 0.56, 0.14, 36), m.darkSteel);
      baseOuter.position.set(0, 0.02, 0);
      f.group.add(baseOuter);
      const baseInner = new THREE.Mesh(new THREE.CylinderGeometry(cylR + 0.22, cylR + 0.34, 0.18, 36), m.structure);
      baseInner.position.set(0, 0.1, 0);
      f.group.add(baseInner);

      // 상단 화이트 원형 캡 + 천장까지 이어지는 굵은 화이트 원통 슈라우드
      const topCap = new THREE.Mesh(new THREE.CylinderGeometry(cylR + 0.28, cylR + 0.28, 0.38, 36), m.structure);
      topCap.position.set(0, cylH + 0.24, 0);
      f.group.add(topCap);
      const topTrim = new THREE.Mesh(new THREE.TorusGeometry(cylR + 0.28, 0.04, 10, 48), m.darkSteel);
      topTrim.rotation.x = Math.PI / 2;
      topTrim.position.set(0, cylH + 0.08, 0);
      f.group.add(topTrim);
      const shroudH = Math.max(1.5, H - (cylH + 0.45));
      const ceilingShroud = new THREE.Mesh(new THREE.CylinderGeometry(cylR + 0.18, cylR + 0.24, shroudH, 32), m.structure);
      ceilingShroud.position.set(0, cylH + 0.42 + shroudH / 2, 0);
      f.group.add(ceilingShroud);

      // 청록 홀로그램 스캔 링 4단 + 수직 투영선 4개
      for (const ringY of [0.22, 1.45, 2.75, cylH - 0.02]) {
        const holoRing = new THREE.Mesh(new THREE.TorusGeometry(cylR - 0.04, 0.032, 10, 48), m.cyanLed);
        holoRing.rotation.x = Math.PI / 2;
        holoRing.position.set(0, ringY, 0);
        f.group.add(holoRing);
      }
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, cylH - 0.24, 10), m.cyanLed);
        beam.position.set(Math.cos(a) * (cylR - 0.05), cylH / 2 + 0.1, Math.sin(a) * (cylR - 0.05));
        f.group.add(beam);
      }

      // 내부 화이트·오렌지 NASA 엑소슈트 마네킹 베이스 실루엣 (조립 전에도 레퍼런스 중앙 비주얼 구현)
      const suitWhite = new THREE.MeshStandardMaterial({ color: '#DDE3E9', roughness: 0.38, metalness: 0.12 });
      const suitVisor = new THREE.MeshStandardMaterial({ color: '#1B222C', roughness: 0.12, metalness: 0.85 });
      const mannequin = new THREE.Group();
      mannequin.name = 'ExosuitLabMannequin';
      // 흉갑 + 오렌지 어깨 패드
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.68, 0.36), suitWhite);
      torso.position.set(0, 1.38, 0);
      mannequin.add(torso);
      for (const sx of [-1, 1]) {
        const sh = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12), m.stripe);
        sh.position.set(sx * 0.38, 1.6, 0);
        mannequin.add(sh);
        const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.62, 24), suitWhite);
        arm.position.set(sx * 0.42, 1.24, 0.02);
        arm.rotation.z = sx * 0.08;
        mannequin.add(arm);
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.86, 24), suitWhite);
        leg.position.set(sx * 0.18, 0.54, 0);
        mannequin.add(leg);
        const knee = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.16), m.stripe);
        knee.position.set(sx * 0.18, 0.56, 0.08);
        mannequin.add(knee);
      }
      // 헬멧 + 다크 바이저
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), suitWhite);
      helm.position.set(0, 1.92, 0);
      mannequin.add(helm);
      const visor = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12, -Math.PI * 0.35, Math.PI * 0.7, Math.PI * 0.25, Math.PI * 0.45), suitVisor);
      visor.position.set(0, 1.92, 0.06);
      mannequin.add(visor);
      this.cradleGroup.add(mannequin);
    }

    // ── 빈 엑소슈트 기초 프레임 (슬롯 위치에서 뼈대를 계산) ──
    const slot = (id: ExosuitPartId) => this.cfg.partSlots.find((s) => s.partId === id)!;
    const legs = slot('Legs');
    const chest = slot('ChestArmor');
    const helmet = slot('HelmetVisor');
    const hipY = legs.localPos[1] + legs.scale[1] / 2;
    const footY = legs.localPos[1] - legs.scale[1] / 2;
    const shoulderY = chest.localPos[1] + chest.scale[1] / 2 - 0.04;
    const neckY = helmet.localPos[1] - helmet.scale[1] / 2;
    const shoulderX = chest.scale[0] / 2 + 0.04;
    this.cradleGroup.name = 'ExosuitCradle';
    f.group.add(this.cradleGroup);
    f.group.add(this.chainGroup);
    f.group.add(this.lockPinsGroup);
    this.interiorSpineLed = ctx.visuals
      ? new THREE.MeshStandardMaterial({ color: PALETTE.cyan, emissive: PALETTE.cyan, emissiveIntensity: 0.4, roughness: 0.3, toneMapped: false })
      : null;
    if (ctx.visuals) {
      const bone = (a: [number, number, number], b: [number, number, number], r = 0.04) => f.pipe(a, b, r, m.steel, this.cradleGroup);
      bone([0, hipY, -0.12], [0, neckY, -0.12], 0.06); // 척추 (등 쪽)
      bone([-shoulderX, shoulderY, -0.12], [shoulderX, shoulderY, -0.12], 0.045); // 어깨
      bone([-0.2, hipY, -0.12], [0.2, hipY, -0.12], 0.045); // 골반
      if (this.interiorSpineLed) {
        f.box([0.08, 0.46, 0.05], [0, 1.4, -0.02], this.interiorSpineLed, this.cradleGroup, 'ExosuitInteriorCore');
      }
      for (const side of [-1, 1]) {
        bone([side * 0.2, hipY, -0.12], [side * 0.22, footY + 0.05, -0.16], 0.03); // 다리 거치 레일
        f.box([0.16, 0.04, 0.3], [side * legs.scale[0] * 0.26, footY - 0.02, 0.02], m.darkSteel, this.cradleGroup); // 발 고정판
        bone([side * shoulderX, shoulderY, -0.12], [side * (shoulderX + 0.1), shoulderY - 0.45, -0.1], 0.03); // 팔 거치
        // 바닥 유압 잠금 핀 4개 (기동 레버 체결 시 하강 후퇴)
        for (const zPin of [-0.14, 0.16]) {
          f.box([0.08, 0.22, 0.08], [side * 0.34, 0.11, zPin], m.stripe, this.lockPinsGroup, 'DockLockPin');
        }
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(helmet.scale[0] * 0.55, 0.025, 6, 18), m.steel);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, neckY, 0);
      this.cradleGroup.add(ring);

      // Step 8 등판 장갑 좌·우 힌지 (Dorsal Carapace ±65° 개방용)
      this.dorsalLeftPivot.position.set(-0.27, 1.44, -0.16);
      this.dorsalLeftPivot.name = 'DorsalCarapaceLeft';
      this.dorsalRightPivot.position.set(0.27, 1.44, -0.16);
      this.dorsalRightPivot.name = 'DorsalCarapaceRight';
      this.cradleGroup.add(this.dorsalLeftPivot, this.dorsalRightPivot);
      f.box([0.25, 0.56, 0.1], [0.125, 0, -0.05], m.steel, this.dorsalLeftPivot);
      f.box([0.25, 0.56, 0.1], [-0.125, 0, -0.05], m.steel, this.dorsalRightPivot);
      f.box([0.04, 0.44, 0.04], [0.22, 0, -0.1], m.cyanLed, this.dorsalLeftPivot);
      f.box([0.04, 0.44, 0.04], [-0.22, 0, -0.1], m.cyanLed, this.dorsalRightPivot);

      // 천장 체인 (어깨 → 천장)
      for (const side of [-1, 1]) {
        const topY = H - top - 0.1;
        const links = 22;
        for (let i = 0; i < links; i++) {
          const y0 = shoulderY + ((topY - shoulderY) * i) / links;
          const link = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 4, 8), m.darkSteel);
          link.scale.set(1, 2.2, 1);
          link.position.set(side * shoulderX, y0 + 0.13, -0.12);
          link.rotation.y = i % 2 === 0 ? 0 : Math.PI / 2;
          this.chainGroup.add(link);
        }
      }
    }

    // ── 유압 정비 암 4개 (발판 모서리 장식, 천천히 숨 쉰다) ──
    const corners: Array<[number, number]> = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    corners.forEach(([sx, sz], i) => {
      const bx = sx * (ps / 2 - 0.35);
      const bz = sz * (ps / 2 - 0.35);
      f.box([0.36, 1.1, 0.36], [bx, 0.55 - top + top, bz], m.stripe);
      f.collider([0.36, 1.1, 0.36], [bx, 0.55, bz], 'world');
      if (!ctx.visuals) return;
      const arm = new THREE.Group();
      arm.position.set(bx, 1.1, bz);
      f.group.add(arm);
      const elbow = new THREE.Vector3(-sx * 0.45, 0.9, -sz * 0.45);
      const tip = new THREE.Vector3(-sx * 0.95, 0.35 + (i % 2) * 0.5, -sz * 0.95);
      strut(ctx, { x: 0, y: 0, z: 0 }, elbow, 0.08, m.steel, arm);
      strut(ctx, elbow, tip, 0.06, m.steel, arm);
      strut(ctx, { x: 0, y: 0.2, z: 0 }, elbow.clone().multiplyScalar(0.7), 0.035, m.copper, arm);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.2, 24), m.darkSteel);
      head.position.copy(tip);
      arm.add(head);
      this.arms.push(arm);
    });

    // ── 다관절 공압 정비 암 (전동 렌치 헤드) — 측면 기둥 꼭대기에 매달림 ──
    const [abx, aby, abz] = this.cfg.wrenchArmBase;
    f.box([0.22, aby + top, 0.22], [abx + 0.18, (aby - top) / 2, abz], m.darkSteel, f.group, 'WrenchArmColumn');
    f.collider([0.22, aby + top, 0.22], [abx + 0.18, (aby - top) / 2, abz], 'world');
    f.box([0.4, 0.14, 0.3], [abx + 0.1, aby + 0.06, abz], m.stripe);
    this.wrenchYaw.position.set(abx, aby, abz);
    this.wrenchYaw.name = 'PneumaticWrenchArm';
    f.group.add(this.wrenchYaw);
    this.wrenchYaw.add(this.wrenchShoulder);
    const L1 = this.cfg.wrenchUpperArmMeters;
    const L2 = this.cfg.wrenchForearmMeters;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(L1, 0.09, 0.09), m.steel);
    upper.position.x = L1 / 2;
    this.wrenchShoulder.add(upper);
    const shoulderHub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 24), m.stripe);
    shoulderHub.rotation.x = Math.PI / 2;
    this.wrenchShoulder.add(shoulderHub);
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, L1 * 0.7, 16), m.copper);
    piston.rotation.z = Math.PI / 2;
    piston.position.set(L1 * 0.45, 0.07, 0);
    this.wrenchShoulder.add(piston);
    this.wrenchElbow.position.x = L1;
    this.wrenchShoulder.add(this.wrenchElbow);
    const elbowHub = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.12, 24), m.stripe);
    elbowHub.rotation.x = Math.PI / 2;
    this.wrenchElbow.add(elbowHub);
    const fore = new THREE.Mesh(new THREE.BoxGeometry(L2, 0.07, 0.07), m.steel);
    fore.position.x = L2 / 2;
    this.wrenchElbow.add(fore);
    const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, L2 * 0.9, 12), m.rubber);
    hose.rotation.z = Math.PI / 2;
    hose.position.set(L2 * 0.5, -0.06, 0.03);
    this.wrenchElbow.add(hose);
    this.wrenchHead.position.x = L2;
    this.wrenchElbow.add(this.wrenchHead);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 24), m.darkSteel);
    motor.rotation.z = Math.PI / 2;
    motor.position.x = -0.05;
    this.wrenchHead.add(motor);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.08, 24), m.copper);
    socket.rotation.z = Math.PI / 2;
    socket.position.x = 0.03;
    socket.name = 'WrenchSocket';
    this.wrenchHead.add(socket);
    for (let k = 0; k < 3; k++) {
      const flute = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.012), m.stripe);
      flute.rotation.x = (k / 3) * Math.PI;
      flute.position.x = -0.05;
      this.wrenchHead.add(flute);
    }
    this.wrenchRest = new THREE.Vector3(abx - 0.35, aby - 1.15, abz + 0.45);
    this.solveWrench(this.wrenchRest);
    this.sparksOrange = ctx.visuals ? new ParticleEmitter(220, { color: '#FFE2A8', endColor: WELD_ORANGE, sizeMeters: 0.03, additive: true, gravity: -7, drag: 1.6, opacity: 1 }) : null;
    this.sparksCyan = ctx.visuals ? new ParticleEmitter(160, { color: '#E8FDFF', endColor: PALETTE.cyan, sizeMeters: 0.024, additive: true, gravity: -6, drag: 2, opacity: 1 }) : null;
    this.steamEmitter = ctx.visuals ? new ParticleEmitter(240, { color: '#F0F8FF', endColor: '#9AE7F2', sizeMeters: 0.14, additive: false, gravity: 0.9, drag: 2.2, opacity: 0.78 }) : null;
    if (this.sparksOrange) f.group.add(this.sparksOrange.points);
    if (this.sparksCyan) f.group.add(this.sparksCyan.points);
    if (this.steamEmitter) this.cradleGroup.add(this.steamEmitter.points);

    // ── 상단 5구 물리 상태 LED 패널 + 표시판 + 비콘 ──
    const ledY = Math.max(...this.cfg.partSlots.map((s) => s.localPos[1] + s.scale[1] / 2)) + 0.95;
    const headerZ = 0.6;
    f.box([3.4, 0.32, 0.26], [0, ledY, headerZ], m.darkSteel, f.group, 'DockStatusHeader');
    if (ctx.visuals) {
      f.pipe([-1.6, ledY, headerZ], [-1.6, H - top, headerZ], 0.04, m.darkSteel);
      f.pipe([1.6, ledY, headerZ], [1.6, H - top, headerZ], 0.04, m.darkSteel);
    }
    ALL_EXOSUIT_PARTS.forEach((partId, i) => {
      const x = -1.36 + i * 0.68;
      const mat = m.lockedLed.clone();
      this.ledMaterials.set(partId, mat);
      f.box([0.2, 0.2, 0.08], [x, ledY, headerZ + 0.15], mat, f.group, `DockLed_${partId}`);
      signPanel(ctx, [{ text: this.partName(partId), color: '#F0F8FF', size: 0.5 }], 0.64, 0.14, [x, ledY - 0.28, headerZ + 0.135], 0, { emissive: 0.6, parent: f.group });
    });
    signPanel(ctx, [{ text: 'EXOSUIT ASSEMBLY DOCK', color: PALETTE.cyan, size: 0.42 }, { text: '엑소슈트 조립 도크 · 파츠 5종', color: '#F0F8FF', size: 0.3 }], 2.6, 0.5, [0, ledY + 0.5, headerZ + 0.135], 0, { border: PALETTE.cyan, emissive: 0.7, parent: f.group });
    // 비콘: 헤더 위 회전 경고등 (미완료 #FF4D1A → 완료 #00E5FF)
    this.beaconMaterial = new THREE.MeshStandardMaterial({ color: PALETTE.locked, emissive: PALETTE.locked, emissiveIntensity: 2, roughness: 0.3, toneMapped: false });
    this.beaconPivot.position.set(1.95, ledY + 0.05, headerZ);
    f.group.add(this.beaconPivot);
    f.box([0.2, 0.08, 0.2], [1.95, ledY - 0.1, headerZ], m.darkSteel);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.18, 24), this.beaconMaterial);
    dome.name = 'DockBeacon';
    this.beaconPivot.add(dome);
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.12), m.steel);
    reflector.position.x = 0.04;
    this.beaconPivot.add(reflector);
    this.beaconLight = ctx.visuals ? new THREE.PointLight(PALETTE.locked, 2.2, 7, 1.6) : null;
    if (this.beaconLight) {
      this.beaconLight.position.set(0.25, 0, 0);
      this.beaconPivot.add(this.beaconLight);
    }

    // ── 홀로그램 슬롯 + 시선 전용 콜라이더 ──
    const [o0, o1] = this.cfg.hologramOpacityRange;
    this.holoMaterial = new THREE.MeshBasicMaterial({ color: PALETTE.cyan, wireframe: true, transparent: true, opacity: o0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.holoEdgeMaterial = new THREE.LineBasicMaterial({ color: PALETTE.cyan, transparent: true, opacity: o1, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    for (const sc of this.cfg.partSlots) {
      const holo = new THREE.Group();
      holo.name = `DockHologram_${sc.partId}`;
      holo.position.set(sc.localPos[0], sc.localPos[1], sc.localPos[2]);
      const silhouette = buildRestoredPartModel(sc.partId, sc.scale);
      silhouette.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) mesh.material = this.holoMaterial;
      });
      holo.add(silhouette.root);
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(sc.scale[0], sc.scale[1], sc.scale[2])), this.holoEdgeMaterial);
      holo.add(outline);
      holo.visible = false;
      f.group.add(holo);
      const world = f.toWorld(sc.localPos);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.yaw);
      const collider = ctx.world.createCollider(
        ctx.rapier.ColliderDesc.cuboid(sc.scale[0] / 2, sc.scale[1] / 2, sc.scale[2] / 2)
          .setTranslation(world.x, world.y, world.z)
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
          .setCollisionGroups(GROUPS_SIGHT_ONLY)
          .setSolverGroups(GROUPS_SIGHT_ONLY),
      );
      collider.setEnabled(false);
      ctx.colliders.push(collider);
      const dockSlot: DockSlot = {
        config: sc,
        hologram: holo,
        collider,
        receiver: {
          receiverId: `ExosuitDockSlot_${sc.partId}`,
          canReceive: (item) => this.canMount(dockSlot, item),
          receivePrompt: () => `[E] 파츠 도크 장착: ${this.partName(sc.partId)}`,
          receive: (item) => this.beginMount(dockSlot, item),
        },
        focus: {
          diegeticPromptText: '',
          canInteract: false,
          onFocusEnter: () => undefined,
          onFocusExit: () => undefined,
          interact: () => undefined,
        },
        mounted: null,
      };
      const name = this.partName(sc.partId);
      Object.defineProperty(dockSlot.focus, 'diegeticPromptText', {
        get: () => (dockSlot.mounted ? `도크 슬롯 ${name} — 장착 완료` : `도크 슬롯 ${name} — 복원·통전한 파츠를 들고 오세요`),
      });
      this.slots.set(sc.partId, dockSlot);
      ctx.registerInteractable(collider, dockSlot.focus, dockSlot.receiver, `ExosuitDockSlot_${sc.partId}`);
    }

    // 발판 자체는 안내만 (장착은 홀로그램 슬롯을 보고)
    const dockHighlight = new FocusHighlighter([f.group.getObjectByName('ExosuitDockPlatform') as THREE.Mesh], hc.humanRig.interaction.focusEmissiveBoost);
    const platformFocus: IInteractable = {
      get diegeticPromptText() {
        return '엑소슈트 조립 도크 — 복원 파츠를 들고 청록 홀로그램 슬롯을 바라보세요';
      },
      canInteract: false,
      onFocusEnter: () => dockHighlight.set(true),
      onFocusExit: () => dockHighlight.set(false),
      interact: () => undefined,
    };
    ctx.registerInteractable(this.platformCollider, platformFocus, undefined, 'ExosuitDockPlatform');

    // ── 엑소슈트 기동 레버 (ExosuitIgnitionLever) + 잠금 커버 — 도크 우측 기둥 ──
    const [lx, , lz] = ed.leverOffset;
    const leverLocal = f.toStationLocal([ed.position[0] + lx, 0, ed.position[2] + lz]);
    const ly = -top;
    const standH = 1.0;
    const stand = box(ctx, [0.5, standH, 0.4], f.toHangarLocal([leverLocal[0], ly + standH / 2, leverLocal[2]]), { material: m.darkSteel, collider: 'fixture', name: 'ExosuitIgnitionLeverStand', rotY: f.yaw });
    this.leverCollider = stand.collider;
    this.leverPivot.position.set(leverLocal[0], ly + standH + 0.02, leverLocal[2]);
    this.leverPivot.name = 'ExosuitIgnitionLever';
    f.group.add(this.leverPivot);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.45, 24), m.stripe);
    handle.position.y = 0.225;
    this.leverPivot.add(handle);
    this.leverKnob = m.lockedLed.clone();
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), this.leverKnob);
    knob.position.y = 0.48;
    knob.name = 'IgnitionLeverKnob';
    this.leverPivot.add(knob);
    this.leverPivot.rotation.x = 0.5;
    // 잠금 커버: 레버를 덮는 해저드 철판 (위쪽 경첩, 5/5 완료 때 위로 젖혀 열린다)
    this.coverPivot.position.set(leverLocal[0], ly + standH + 0.62, leverLocal[2] + 0.24);
    this.coverPivot.name = 'IgnitionLockCover';
    f.group.add(this.coverPivot);
    const coverPlate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.03), m.hazard);
    coverPlate.position.set(0, -0.31, 0);
    this.coverPivot.add(coverPlate);
    const coverSide = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.62, 0.46), m.darkSteel);
    for (const sx of [-1, 1]) {
      const side = coverSide.clone();
      side.position.set(sx * 0.24, -0.31, -0.22);
      this.coverPivot.add(side);
    }
    const lockLed = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.02), m.lockedLed);
    lockLed.position.set(0, -0.5, 0.02);
    lockLed.name = 'CoverLockLed';
    this.coverPivot.add(lockLed);
    this.leverHighlight = new FocusHighlighter([stand.mesh, handle], hc.humanRig.interaction.focusEmissiveBoost);
    const dock = this;
    this.lever = {
      get diegeticPromptText() {
        const n = dock.mountedCount();
        return dock.ignitionUnlocked ? '[E] 엑소슈트 기동 레버 — 최초 탑승' : `엑소슈트 기동 레버 — 잠금 커버 닫힘 (장착 ${n}/${dock.cfg.totalRequiredParts})`;
      },
      get canInteract() {
        return true;
      },
      onFocusEnter: () => this.leverHighlight.set(true),
      onFocusExit: () => this.leverHighlight.set(false),
      interact: () => this.pullLever(),
    };
    if (this.leverCollider) ctx.registerInteractable(this.leverCollider, this.lever, undefined, 'ExosuitIgnitionLever');

    this.refreshLeds();
    deps.bus.subscribe('PartLifecycleChanged', () => this.refreshLeds());
    deps.bus.subscribe('CarrySlotChanged', (e) => {
      this.heldPartId = e.partId ?? null;
      this.heldPartState = e.partState ?? null;
    });
  }

  // ───────────── 조회 ─────────────

  mountedCount(): number {
    return ALL_EXOSUIT_PARTS.filter((p) => this.d.parts.stateOf(p) === PartLifecycleState.MountedOnDock).length;
  }

  ledState(partId: ExosuitPartId): 'locked' | 'mounted' {
    return this.d.parts.stateOf(partId) === PartLifecycleState.MountedOnDock ? 'mounted' : 'locked';
  }

  ledColorHex(partId: ExosuitPartId): string {
    return `#${this.ledMaterials.get(partId)!.color.getHexString().toUpperCase()}`;
  }

  get beaconHex(): string {
    return `#${this.beaconMaterial.color.getHexString().toUpperCase()}`;
  }

  get isComplete(): boolean {
    return this.completeFired;
  }

  /** 잠금 커버가 다 열려 레버를 당길 수 있는가. */
  get ignitionUnlocked(): boolean {
    return this.completeFired && this.coverT >= 1;
  }

  /** 잠금 커버 열림 정도 (0 닫힘 ~ 1 열림). */
  get coverOpen(): number {
    return this.coverT;
  }

  get busy(): boolean {
    return this.job !== null;
  }

  get mountPhase(): 'idle' | 'snap' | 'swing' | 'tighten' | 'retract' {
    const j = this.job;
    if (!j) return 'idle';
    const c = this.cfg;
    if (j.t < c.mountSnapDurationSec) return 'snap';
    if (j.t < c.mountSnapDurationSec + c.wrenchSwingDurationSec) return 'swing';
    if (j.t < c.mountSnapDurationSec + c.wrenchSwingDurationSec + c.wrenchTightenDurationSec) return 'tighten';
    return 'retract';
  }

  get boltOrder(): readonly ExosuitPartId[] {
    return this.boltLog;
  }

  hologramVisible(partId: ExosuitPartId): boolean {
    return this.slots.get(partId)!.hologram.visible;
  }

  hologramOpacity(): number {
    return this.holoMaterial.opacity;
  }

  mountedItem(partId: ExosuitPartId): CarryablePartItem | null {
    return this.slots.get(partId)?.mounted ?? null;
  }

  /** 슬롯 중심 월드 위치. */
  slotWorld(partId: ExosuitPartId, out = new THREE.Vector3()): THREE.Vector3 {
    return this.frame.toWorld(this.slots.get(partId)!.config.localPos, out);
  }

  /** 렌치 헤드 끝 월드 위치. */
  wrenchHeadWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.wrenchHead.updateWorldMatrix(true, false);
    return this.wrenchHead.getWorldPosition(out);
  }

  /** 기동 레버 손잡이 월드 위치. */
  leverWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.frame.group.updateWorldMatrix(true, false);
    return this.leverPivot.localToWorld(out.set(0, 0.2, 0));
  }

  /** 도크 중심(발판 윗면) 월드 위치. */
  centerWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.frame.toWorld([0, 0, 0], out);
  }

  get sparkCount(): number {
    return (this.sparksOrange?.aliveCount ?? 0) + (this.sparksCyan?.aliveCount ?? 0);
  }

  get steamCount(): number {
    return this.steamEmitter?.aliveCount ?? 0;
  }

  get dorsalOpenDeg(): number {
    return this.dorsalOpen01 * 65;
  }

  get finaleLeverLatched(): boolean {
    return this.leverLatched;
  }

  get cradleYawOffset(): number {
    return this.cradleYaw;
  }

  get harnessReleased(): number {
    return this.harnessRelease01;
  }

  // ───────────── Step 8 피날레 제어 ─────────────

  /** 장착된 5종 파츠 실물을 도크 크래들 그룹에 귀속시켜 회전·등판 개방에 함께 움직이게 한다. */
  attachMountedPartsToCradle(): void {
    if (this.mountedAttachedToCradle) return;
    this.mountedAttachedToCradle = true;
    this.frame.group.updateWorldMatrix(true, true);
    for (const [partId, slot] of this.slots) {
      const item = slot.mounted;
      if (!item) continue;
      const targetParent = partId === 'OxygenBackpack' ? this.dorsalRightPivot : this.cradleGroup;
      targetParent.updateWorldMatrix(true, false);
      targetParent.attach(item.visual);
    }
  }

  setFinaleLeverLatched(latched: boolean, angleDeg = 70): void {
    this.leverLatched = latched;
    this.leverLatchedDeg = latched ? angleDeg : 0;
    this.lockPinsGroup.position.y = latched ? -0.18 : 0;
  }

  setCradleYawOffset(yawRad: number): void {
    this.cradleYaw = yawRad;
    this.cradleGroup.rotation.y = yawRad;
  }

  setDorsalOpenAmount(amount01: number): void {
    this.dorsalOpen01 = Math.max(0, Math.min(1, amount01));
    const angle = THREE.MathUtils.degToRad(65) * this.dorsalOpen01;
    this.dorsalLeftPivot.rotation.y = -angle;
    this.dorsalRightPivot.rotation.y = angle;
    if (this.interiorSpineLed) {
      this.interiorSpineLed.emissiveIntensity = 0.4 + 2.4 * this.dorsalOpen01;
    }
  }

  emitCoolingSteam(count = 16): void {
    this.steamEmitter?.emit(
      count,
      new THREE.Vector3(0, 1.42, -0.22),
      (out) => out.set((Math.random() - 0.5) * 1.4, (Math.random() - 0.2) * 0.9, -0.6 - Math.random() * 1.4),
      [0.45, 0.95],
      0.14,
    );
  }

  setDockHarnessReleased(amount01: number): void {
    this.harnessRelease01 = Math.max(0, Math.min(1, amount01));
    this.chainGroup.position.y = this.harnessRelease01 * 1.6;
    if (this.harnessRelease01 >= 0.99) {
      this.cradleGroup.visible = false;
    }
  }

  // ───────────── 장착 ─────────────

  private canMount(slot: DockSlot, item: ICarryableItem): { ok: boolean; reason: string } {
    const name = this.partName(slot.config.partId);
    if (item.payload.kind !== 'CarryablePart') return { ok: false, reason: '도크 슬롯에는 엑소슈트 파츠만 장착합니다' };
    if (slot.mounted) return { ok: false, reason: `${name} 슬롯은 이미 장착 완료` };
    if (item.payload.partState !== PartLifecycleState.PowerTested) return { ok: false, reason: '복원·전원 시험을 마친 파츠만 장착할 수 있습니다 (파츠 복원대 먼저)' };
    if (item.payload.partId !== slot.config.partId) return { ok: false, reason: `여기는 ${name} 슬롯 — ${this.partName(item.payload.partId)}은(는) 청록 홀로그램 자리로` };
    if (this.job) return { ok: false, reason: '정비 암 체결 중 — 잠시 기다리세요' };
    const player = this.d.hooks.playerPosition?.();
    if (player) {
      const c = this.centerWorld();
      const dist = Math.hypot(player.x - c.x, player.z - c.z);
      if (dist > this.cfg.interactionRadiusMeters) return { ok: false, reason: `도크 ${this.cfg.interactionRadiusMeters}m 안으로 다가가세요 (현재 ${dist.toFixed(1)}m)` };
    }
    if (!(item instanceof CarryablePartItem)) return { ok: false, reason: '장착할 수 없는 물체입니다' };
    return { ok: true, reason: '' };
  }

  private beginMount(slot: DockSlot, item: ICarryableItem): boolean {
    if (!this.canMount(slot, item).ok || !(item instanceof CarryablePartItem)) return false;
    item.holdInFixture();
    const model = item.restoredModelNode;
    this.job = {
      slot,
      item,
      fromPos: item.visual.position.clone(),
      fromQuat: item.visual.quaternion.clone(),
      fromScale: model ? model.scale.x : 1,
      t: 0,
      bolted: false,
      audioStarted: false,
    };
    slot.mounted = item;
    slot.hologram.visible = false;
    this.d.bus.publish('BunkerNotice', { text: `${this.partName(slot.config.partId)} — 도크 슬롯 안착, 정비 암 체결`, tone: 'info' });
    return true;
  }

  private updateJob(dt: number): void {
    const j = this.job;
    if (!j) return;
    const c = this.cfg;
    j.t += dt;
    const item = j.item;
    // 1) 슬롯 정위치 안착 (손 자세 → 슬롯, 손 축척 → 1배)
    const snapU = smooth01(phase01(j.t, 0, c.mountSnapDurationSec));
    const slotPos = this.frame.toWorld(j.slot.config.localPos).sub(this.d.ctx.origin).add(this.d.ctx.root.position);
    const parent = item.visual.parent;
    const target = slotPos.clone();
    if (parent) {
      parent.updateWorldMatrix(true, false);
      const world = this.frame.toWorld(j.slot.config.localPos);
      target.copy(world).applyMatrix4(parent.matrixWorld.clone().invert());
    }
    const slotQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.frame.yaw);
    item.visual.position.copy(j.fromPos).lerp(target, snapU);
    item.visual.quaternion.copy(j.fromQuat).slerp(slotQuat, snapU);
    const model = item.restoredModelNode;
    if (model) model.scale.setScalar(j.fromScale + (1 - j.fromScale) * snapU);
    // 2) 정비 암 스윙 → 3) 렌치 회전 → 볼트 체결 → 되돌아가기
    const t1 = c.mountSnapDurationSec;
    const t2 = t1 + c.wrenchSwingDurationSec;
    const t3 = t2 + c.wrenchTightenDurationSec;
    const t4 = t3 + c.wrenchRetractDurationSec;
    const bolt = dockBoltPoint(j.slot.config);
    const boltApproach = new THREE.Vector3(bolt[0] + 0.07, bolt[1], bolt[2]);
    if (j.t < t1) this.wrenchTarget.copy(this.wrenchRest);
    else if (j.t < t2) this.wrenchTarget.copy(this.wrenchRest).lerp(boltApproach, smooth01(phase01(j.t, t1, t2)));
    else if (j.t < t3) this.wrenchTarget.copy(boltApproach);
    else this.wrenchTarget.copy(boltApproach).lerp(this.wrenchRest, smooth01(phase01(j.t, t3, t4)));
    this.solveWrench(this.wrenchTarget);
    if (j.t >= t2 && j.t < t3) {
      if (!j.audioStarted) {
        j.audioStarted = true;
        this.d.hooks.audio?.()?.playPneumaticWrenchMount(c.wrenchTightenDurationSec);
      }
      this.wrenchHead.rotation.x += c.wrenchSpinRevPerSec * Math.PI * 2 * dt;
      // 조이는 동안 작은 불티
      if (this.sparksOrange && Math.random() < 0.6) this.sparksOrange.emit(2, boltApproach, (out) => out.set(Math.random() * 1.2, Math.random() * 1.4, (Math.random() - 0.5) * 1.2), [0.08, 0.2], 0.02);
    }
    if (!j.bolted && j.t >= t3) {
      j.bolted = true;
      this.onBolted(j, boltApproach);
    }
    if (j.t >= t4) {
      this.job = null;
      this.solveWrench(this.wrenchRest);
    }
  }

  private onBolted(j: MountJob, at: THREE.Vector3): void {
    const partId = j.slot.config.partId;
    const count = this.sparkBurst(at);
    void count;
    if (!this.d.parts.transition(partId, PartLifecycleState.MountedOnDock)) return;
    this.boltLog.push(partId);
    j.item.refreshLook();
    const mounted = this.mountedCount();
    this.d.bus.publish('DockPartMounted', { partId, mountedCount: mounted, totalRequired: this.cfg.totalRequiredParts });
    this.d.bus.publish('BunkerNotice', { text: `${this.partName(partId)} 체결 완료 — 도크 ${mounted}/${this.cfg.totalRequiredParts}`, tone: 'info' });
    if (mounted >= this.cfg.totalRequiredParts && this.completeT < 0) this.completeT = 0;
  }

  private sparkBurst(at: THREE.Vector3): number {
    const n = this.cfg.sparkBurstCount;
    const half = Math.ceil(n / 2);
    this.sparksOrange?.emit(half, at, (out) => out.set((Math.random() - 0.2) * 3, Math.random() * 3, (Math.random() - 0.5) * 3), [0.25, 0.6], 0.03);
    this.sparksCyan?.emit(n - half, at, (out) => out.set((Math.random() - 0.2) * 2.4, Math.random() * 2.6, (Math.random() - 0.5) * 2.4), [0.2, 0.45], 0.03);
    return n;
  }

  private pullLever(): void {
    this.leverPull = 1;
    const n = this.mountedCount();
    if (!this.ignitionUnlocked) {
      this.d.deny();
      this.d.hooks.audio?.()?.playDeny();
      this.d.bus.publish('BunkerNotice', { text: `기동 불가 — 잠금 커버 닫힘 (엑소슈트 파츠 ${n}/${this.cfg.totalRequiredParts} 장착)`, tone: 'warn' });
      return;
    }
    this.d.bus.publish('ExosuitIgnitionRequested', { mountedCount: n });
    this.d.bus.publish('BunkerNotice', { text: '엑소슈트 기동 레버 작동 — 최초 탑승 시퀀스 개시', tone: 'info' });
  }

  // ───────────── 틱 ─────────────

  update(dt: number, timeSec: number): void {

    // 정비 암 장식: 천천히 숨 쉬듯 (피날레 해제 중에는 바깥으로 벌린다)
    this.arms.forEach((arm, i) => {
      const flare = this.harnessRelease01 * ((i % 2 === 0 ? -1 : 1) * 0.55);
      arm.rotation.y = Math.sin(timeSec * 0.4 + i * 1.7) * 0.12 + flare;
    });
    // 홀로그램: 손에 든 PowerTested 파츠의 슬롯만 맥동
    const [o0, o1] = this.cfg.hologramOpacityRange;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * Math.PI * 2 * this.cfg.hologramPulseHz);
    this.holoMaterial.opacity = o0 + (o1 - o0) * pulse;
    this.holoEdgeMaterial.opacity = Math.min(1, this.holoMaterial.opacity * 1.6);
    for (const [partId, slot] of this.slots) {
      const show = !slot.mounted && this.heldPartId === partId && this.heldPartState === PartLifecycleState.PowerTested;
      slot.hologram.visible = show;
      // 시선 콜라이더도 들고 있는 파츠의 슬롯만 켠다 (가슴 슬롯이 등 뒤 산소통 슬롯을 가리지 않게)
      if (slot.collider.isEnabled() !== show) slot.collider.setEnabled(show);
      if (show) slot.hologram.scale.setScalar(1 + 0.015 * pulse);
    }
    this.updateJob(dt);
    // 5/5 완료 연출: 차임 지연 뒤 비콘 청록 + 커버 개방
    if (this.completeT >= 0) {
      this.completeT += dt;
      if (!this.completeFired && this.completeT >= this.cfg.completeChimeDelaySec) {
        this.completeFired = true;
        this.d.hooks.audio?.()?.playDockComplete();
        this.beaconMaterial.color.set(PALETTE.cyan);
        this.beaconMaterial.emissive.set(PALETTE.cyan);
        this.beaconLight?.color.set(PALETTE.cyan);
        this.leverKnob.color.set(PALETTE.cyan);
        this.leverKnob.emissive.set(PALETTE.cyan);
        this.d.bus.publish('ExosuitDockCompleted', { mountedCount: this.mountedCount() });
        this.d.bus.publish('BunkerNotice', { text: '엑소슈트 파츠 5/5 장착 — 기동 레버 잠금 해제', tone: 'info' });
      }
      if (this.completeFired) this.coverT = Math.min(1, this.coverT + dt / this.cfg.ignitionCoverOpenDurationSec);
    }
    this.coverPivot.rotation.x = -smooth01(this.coverT) * THREE.MathUtils.degToRad(105);
    this.beaconPivot.rotation.y = timeSec * (this.leverLatched ? 8.5 : this.completeFired ? 2.2 : 4.5);
    this.beaconMaterial.emissiveIntensity = (this.leverLatched ? 2.4 : 1.6) + 0.6 * Math.sin(timeSec * (this.leverLatched ? 12 : 6));
    if (this.leverLatched) {
      this.leverPivot.rotation.x = 0.5 - THREE.MathUtils.degToRad(this.leverLatchedDeg);
    } else {
      this.leverPull = Math.max(0, this.leverPull - dt * 2.5);
      this.leverPivot.rotation.x = 0.5 - this.leverPull * 0.9;
    }
    for (const mat of this.ledMaterials.values()) {
      mat.emissiveIntensity = (this.leverLatched ? 2.6 : 1.4) + 0.5 * Math.sin(timeSec * 2.4);
    }
    this.sparksOrange?.update(dt);
    this.sparksCyan?.update(dt);
    this.steamEmitter?.update(dt);
  }

  // ───────────── 도우미 ─────────────

  private refreshLeds(): void {
    for (const [partId, mat] of this.ledMaterials) {
      const mounted = this.d.parts.stateOf(partId) === PartLifecycleState.MountedOnDock;
      mat.color.set(mounted ? PALETTE.cyan : PALETTE.locked);
      mat.emissive.set(mounted ? PALETTE.cyan : PALETTE.locked);
    }
    if (this.mountedCount() >= this.cfg.totalRequiredParts && this.completeT < 0) {
      this.completeT = 0;
    }
  }

  /** 2관절 IK: 어깨에서 엑소슈트 로컬 목표점까지 정비 암을 편다 (팔꿈치는 위로 꺾인다). */
  private solveWrench(targetLocal: THREE.Vector3): void {
    const base = this.wrenchYaw.position;
    const dx = targetLocal.x - base.x;
    const dy = targetLocal.y - base.y;
    const dz = targetLocal.z - base.z;
    const h = Math.hypot(dx, dz);
    this.wrenchYaw.rotation.y = Math.atan2(-dz, dx);
    const ik = solveTwoBoneIk(this.cfg.wrenchUpperArmMeters, this.cfg.wrenchForearmMeters, Math.hypot(h, dy));
    const aim = Math.atan2(dy, h);
    this.wrenchShoulder.rotation.z = aim + ik.shoulderOffset;
    this.wrenchElbow.rotation.z = -ik.elbowBend;
    this.wrenchHead.rotation.z = -(aim + ik.shoulderOffset - ik.elbowBend) + aim;
  }

  private partName(partId: ExosuitPartId): string {
    return this.d.partsConfig.parts.find((p) => p.partId === partId)?.displayName ?? partId;
  }
}
