/**
 * Step 7 파츠 복원대 — 10초 수동 박리 의식 (PartRestorationBench).
 * 좌측 정밀 복원 구역(x_local = −8.5m) 작업대: 상부 작업등(#F0F8FF), 중앙 회전 턴테이블, 좌우 유압 바이스 집게 2개,
 * 우측 거치대의 고압 열선 박리 노즐, 좌측 전원 집게(적색·청록 점퍼 클램프) 2개와 물리 토글 스위치.
 *
 * 상태 머신 (BenchState):
 *  EMPTY ──[E] 석화 파츠 고정──▶ CLAMPED: 파츠가 턴테이블 중앙에 놓이고 바이스 턱이 viseClampDurationSec 동안 안쪽으로 물린다 '철컥'.
 *          GameState → PART_RESTORATION_VIEW, PartLifecycle → ClampedOnBench,
 *          카메라가 cameraFocusOffset 자리로 cameraFocusDurationSec 동안 부드럽게 이동 (포인터 잠금 해제 = 상태 정책 cursorLocked false)
 *  STRIPPING: 좌클릭 드래그 → 화면 좌표 Raycaster → 노즐이 3D 히트 지점으로 따라가며 끝에서 #FF4D1A 플라즈마 분사,
 *          노즐 반경 안 + 카메라를 향한 청크의 heatAccumulated 증가(붉게 달아오름) → stripHeatDwellSec 도달 시 '파사삭!' 분리,
 *          Rapier 동적 강체 + 바깥 임펄스 → 트레이에 튀어 구르다 chunkLifetimeSec 뒤 페이드 아웃.
 *          A·D(또는 우클릭 드래그)로 턴테이블+바이스 회전 → 뒷면도 정면으로.
 *          제거율 ≥ autoFinishStrippedRatio(0.90) → 남은 청크 일괄 파열, PartLifecycle → Stripped
 *  POWER_TEST: 전원 집게·토글 스위치 청록 하이라이트. ① 집게 클릭 → 케이블 포물선 비행 clampSnapDurationSec, 황동 단자에 '철컥!' + 스파크
 *          ② 스위치 클릭 → 레버가 튕겨 오르고 파츠 가동 애니메이션 + 청록 LED 점등 spinUpDurationSec → PartLifecycle → PowerTested
 *          (순서가 틀린 클릭은 거부: 집게 전에 스위치)
 *  COMPLETE_AND_PICKUP: 점퍼 집게·바이스가 자동으로 풀리고 빛나는 복원 파츠가 1인칭 양손(CarrySlotController)에 들린다.
 *          카메라가 1.8m 눈 위치로 되돌아온 뒤 GameState → BUNKER_FPS (포인터 잠금 복귀는 상태 정책 훅이 처리)
 * [E] 한 번이나 목록 버튼으로 끝나는 경로는 없다: 껍질은 청크마다 열선 체류로만 떨어지고, 통전은 집게 → 스위치 두 번의 물리 클릭이다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { RestorationBenchChangedEvent, RestorationBenchState } from '../../Core/Events/GameEvents.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import {
  accumulateStripHeat,
  evaluateChunkImpulse,
  evaluateStrippedRatio,
  parabolicArcPoint,
  shouldAutoFinishStripping,
} from '../../Core/Formulas/RestorationFormulas.ts';
import { GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { findDockSlot } from '../../Data/Configs/PartRestorationConfig.ts';
import type { PartRestorationConfig } from '../../Data/Configs/PartRestorationConfig.ts';
import { PartLifecycleState } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { RestorationAndDockAudio } from '../../Audio/RestorationAndDockAudio.ts';
import { CarryablePartItem } from '../Carry/CarryItems.ts';
import type { CarrySlotController } from '../Carry/CarrySlotController.ts';
import { FocusHighlighter, PALETTE } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';
import { DiegeticReadout, StationFrame, smooth01 } from '../Processing/StationKit.ts';
import { ParticleEmitter } from '../Processing/WorkshopFx.ts';
import { buildCrustChunks, buildRestoredPartModel } from './ProceduralExosuitPartFactory.ts';
import type { RestoredPartModel } from './ProceduralExosuitPartFactory.ts';
import type { VolcanicCrustChunk } from './VolcanicCrustChunk.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const COLD_WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;

export type BenchState = RestorationBenchState;
export type PowerStep = RestorationBenchChangedEvent['powerStep'];

/** 시점 덮어쓰기 (main.ts 카메라 감독이 콘솔 전환과 같은 방식으로 읽는다). */
export interface BenchCameraOverride {
  active: boolean;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  fovDeg: number;
}

/** 외부 연결 (main.ts·검증기 createSim이 넘긴다). */
export interface RestorationHooks {
  readonly gsm?: GameStateManager;
  /** 메인 카메라 (마우스 레이캐스트). */
  readonly camera?: () => THREE.Camera | null;
  /** 1.8m 인간 눈 앵커 (포커스 시작·복귀 자세). */
  readonly humanEye?: () => THREE.Object3D | null;
  readonly carry?: () => CarrySlotController | null;
  readonly audio?: () => RestorationAndDockAudio | null;
}

export interface PartRestorationBenchDeps {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly config: PartRestorationConfig;
  readonly hooks: RestorationHooks;
  readonly deny: () => void;
}

interface JumperClamp {
  readonly group: THREE.Group;
  readonly grip: THREE.MeshStandardMaterial;
  readonly rest: THREE.Vector3;
  readonly socket: THREE.Vector3;
  readonly cable: THREE.Mesh | null;
  readonly cableMaterial: THREE.MeshStandardMaterial;
  /** 무는 대상 (본체 단자 앵커). */
  terminal: THREE.Object3D | null;
}

interface ActiveWork {
  readonly item: CarryablePartItem;
  readonly partId: ExosuitPartId;
  readonly model: RestoredPartModel;
  readonly chunks: VolcanicCrustChunk[];
  readonly benchScale: number;
  readonly gripHalfGap: number;
}

export class PartRestorationBench {
  readonly frame: StationFrame;
  readonly receiver: ICarryReceiver;
  readonly focusTarget: IInteractable;
  readonly cameraOverride: BenchCameraOverride = { active: false, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fovDeg: 70 };
  readonly spot: THREE.SpotLight | null;
  readonly readout: DiegeticReadout;
  readonly bodyCollider: RAPIER.Collider;

  private readonly d: PartRestorationBenchDeps;
  private readonly cfg: PartRestorationConfig;
  private readonly top: number;
  private readonly turntable = new THREE.Group();
  private readonly turntableMesh: THREE.Mesh;
  private readonly partHolder = new THREE.Group();
  private readonly jaws: THREE.Group[] = [];
  private readonly jawMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly nozzle = new THREE.Group();
  private readonly nozzleRest = new THREE.Vector3();
  private readonly nozzleRestQuat = new THREE.Quaternion();
  private readonly nozzleHose: THREE.Mesh | null;
  private readonly hoseMaterial: THREE.MeshStandardMaterial;
  private readonly nozzleLight: THREE.PointLight | null;
  private readonly plasma: ParticleEmitter | null;
  private readonly sparks: ParticleEmitter | null;
  private readonly clamps: JumperClamp[] = [];
  private readonly clampPick: THREE.Object3D[] = [];
  private readonly switchPivot = new THREE.Group();
  private readonly switchPick: THREE.Object3D[] = [];
  private readonly switchMaterial: THREE.MeshStandardMaterial;
  private readonly highlight: FocusHighlighter;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly rand: () => number;

  private stateValue: BenchState = 'EMPTY';
  private powerStepValue: PowerStep = 'none';
  private work: ActiveWork | null = null;
  private stateT = 0;
  private powerT = 0;
  private clampT = -1;
  private switchT = -1;
  private turntableAngle = 0;
  private rotateAxis = 0;
  private leftHeld = false;
  private rightHeld = false;
  private nozzleActiveValue = false;
  private nozzleHeating = 0;
  private lastHit = new THREE.Vector3();
  private hasHit = false;
  private removed = 0;
  private autoQueue: VolcanicCrustChunk[] = [];
  private autoTimer = 0;
  private autoFinished = false;
  private camFrom = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 70 };
  private camTo = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 70 };
  private camT = 1;
  private camDuration = 1;
  private returning = false;
  private pickedUp = false;
  private viseGap: number;
  private viseFrom = 0;
  private viseTo = 0;
  private viseT = 1;
  private viseDuration = 1;
  private viseClackPending = false;
  private readonly detachedLog: Array<{ chunk: VolcanicCrustChunk; cause: 'heat' | 'autoFinish' }> = [];
  private lastPublishKey = '';
  /** 떨어져 나가 수명이 남은 청크들. */
  private chunksAll: VolcanicCrustChunk[] = [];
  private releaseStarted = false;

  constructor(deps: PartRestorationBenchDeps) {
    this.d = deps;
    this.cfg = deps.config;
    const ctx = deps.ctx;
    const hc = ctx.config;
    const wl = hc.layout.workshopLeft;
    const [bw, bh, bd] = wl.benchSizeMeters;
    const B = this.cfg.bench;
    const m = ctx.materials;
    this.top = bh;
    this.rand = mulberry(0x5a17);
    this.viseGap = B.viseOpenHalfGapMeters;
    this.frame = new StationFrame(ctx, new THREE.Vector3(wl.x, 0, wl.benchZ), THREE.MathUtils.degToRad(B.benchYawDeg), 'PartRestorationBench');
    const f = this.frame;
    const top = this.top;

    // ── 작업대 몸체 (물리: 사람을 막고 시선 질의에 잡힌다, 청크가 떨어지는 바닥) ──
    f.box([bw, bh, bd], [0, bh / 2, 0], m.darkSteel, f.group, 'PartRestorationBenchBody');
    this.bodyCollider = f.collider([bw, bh, bd], [0, bh / 2, 0], 'fixture');
    f.box([bw + 0.06, 0.04, bd + 0.06], [0, bh - 0.02, 0], m.steel);
    // 작업대 트레이 테두리 (튀어 구르는 껍질 청크를 붙잡는 턱)
    const tx = bw / 2 - 0.35;
    const tz = bd / 2 - 0.06;
    const lip = B.trayLipHeightMeters;
    for (const [size, at] of [
      [[tx * 2 + 0.03, lip, 0.03], [0, top + lip / 2, -tz]],
      [[tx * 2 + 0.03, lip, 0.03], [0, top + lip / 2, tz]],
      [[0.03, lip, tz * 2], [-tx, top + lip / 2, 0]],
      [[0.03, lip, tz * 2], [tx, top + lip / 2, 0]],
    ] as const) {
      f.box([size[0], size[1], size[2]], at, m.stripe);
      f.collider([size[0], size[1], size[2]], at, 'world');
    }
    f.box([tx * 2, 0.006, tz * 2], [0, top + 0.003, 0], m.grate, f.group, 'BenchTrayFloor');
    // 다리·하부 선반
    if (ctx.visuals) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box([0.08, 0.06, 0.08], [sx * (bw / 2 - 0.08), 0.03, sz * (bd / 2 - 0.08)], m.rubber);
      f.box([bw - 0.1, 0.03, 0.02], [0, bh * 0.55, bd / 2 + 0.005], m.hazard);
    }

    // ── 회전 턴테이블 (+ 바이스가 함께 돈다) ──
    const R = B.turntableRadiusMeters;
    const th = B.turntableHeightMeters;
    this.turntable.name = 'RestorationTurntable';
    this.turntable.position.set(0, top, 0);
    f.group.add(this.turntable);
    this.turntableMesh = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 1.04, th, 40), m.steel);
    this.turntableMesh.position.y = th / 2;
    this.turntableMesh.name = 'TurntableDisc';
    this.turntable.add(this.turntableMesh);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.96, 0.008, 6, 48), m.cyanLed);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = th + 0.002;
    this.turntable.add(ring);
    for (let k = 0; k < 12; k++) {
      const notch = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.04), m.stripe);
      const a = (k / 12) * Math.PI * 2;
      notch.position.set(Math.cos(a) * R * 0.85, th + 0.003, Math.sin(a) * R * 0.85);
      notch.rotation.y = -a;
      this.turntable.add(notch);
    }
    // 턴테이블 고정 원통 콜라이더 (원통이라 회전과 무관)
    {
      const Rap = ctx.rapier;
      const c = f.toWorld([0, top + th / 2, 0]);
      const col = ctx.world.createCollider(Rap.ColliderDesc.cylinder(th / 2, R).setTranslation(c.x, c.y, c.z).setCollisionGroups(GROUPS_WORLD).setSolverGroups(GROUPS_WORLD));
      ctx.colliders.push(col);
    }
    // 바이스 레일 + 좌우 유압 턱
    const rail = new THREE.Mesh(new THREE.BoxGeometry((B.viseOpenHalfGapMeters + 0.08) * 2, 0.03, 0.1), m.darkSteel);
    rail.position.y = th + 0.015;
    this.turntable.add(rail);
    for (const side of [-1, 1]) {
      const jaw = new THREE.Group();
      jaw.name = side < 0 ? 'ViseJawLeft' : 'ViseJawRight';
      const jawMat = m.stripe.clone();
      this.jawMaterials.push(jawMat);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.2), jawMat);
      plate.position.set(side * 0.03, th + 0.11, 0);
      jaw.add(plate);
      const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.16, 0.18), m.darkSteel);
      teeth.position.set(-side * 0.003, th + 0.11, 0);
      jaw.add(teeth);
      // 유압 실린더 (턱 바깥)
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 24), m.steel);
      cyl.rotation.z = Math.PI / 2;
      cyl.position.set(side * 0.13, th + 0.06, 0);
      jaw.add(cyl);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 12), m.copper);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(side * 0.06, th + 0.06, 0);
      jaw.add(rod);
      jaw.position.x = side * this.viseGap;
      this.turntable.add(jaw);
      this.jaws.push(jaw);
    }
    this.partHolder.name = 'RestorationPartHolder';
    this.turntable.add(this.partHolder);

    // ── 우측 고압 열선 박리 노즐 + 거치대 ──
    const standAt: [number, number, number] = [0.54, top, -0.34];
    f.pipe([standAt[0], top, standAt[2]], [standAt[0], top + 0.36, standAt[2]], 0.02, m.steel);
    f.box([0.12, 0.03, 0.12], [standAt[0], top + 0.015, standAt[2]], m.darkSteel);
    f.box([0.08, 0.02, 0.06], [standAt[0], top + 0.36, standAt[2] + 0.03], m.darkSteel);
    this.nozzle.name = 'HeatStripNozzle';
    const ceramic = new THREE.MeshStandardMaterial({ color: '#D9D2C4', roughness: 0.6, metalness: 0.05 });
    const tipGlowMat = new THREE.MeshStandardMaterial({ color: '#2A0F08', emissive: HEAT, emissiveIntensity: 0, roughness: 0.4, toneMapped: false });
    // 노즐 로컬: 끝(tip) = 원점, 몸통은 +y 쪽으로
    const tipCone = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.04, 10).rotateX(Math.PI), ceramic);
    tipCone.position.y = 0.02;
    this.nozzle.add(tipCone);
    const tipGlow = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), tipGlowMat);
    this.nozzle.add(tipGlow);
    this.nozzle.userData.tipGlow = tipGlowMat;
    for (let k = 0; k < 4; k++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.004, 6, 14), m.copper);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 0.05 + k * 0.014;
      this.nozzle.add(coil);
    }
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.16, 24), m.steel);
    barrel.position.y = 0.12;
    this.nozzle.add(barrel);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.1, 24), m.rubber);
    grip.position.y = 0.24;
    this.nozzle.add(grip);
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 6, 12, Math.PI), m.stripe);
    guard.position.set(0, 0.2, 0.02);
    guard.rotation.y = Math.PI / 2;
    this.nozzle.add(guard);
    this.nozzleRest.set(standAt[0], top + 0.2, standAt[2] + 0.05);
    this.nozzleRestQuat.identity();
    this.nozzle.position.copy(this.nozzleRest);
    f.group.add(this.nozzle);
    this.hoseMaterial = m.rubber;
    this.nozzleHose = ctx.visuals ? new THREE.Mesh(new THREE.BufferGeometry(), this.hoseMaterial) : null;
    if (this.nozzleHose) {
      this.nozzleHose.name = 'NozzleHose';
      f.group.add(this.nozzleHose);
    }
    this.nozzleLight = ctx.visuals ? new THREE.PointLight(HEAT, 0, 0.9, 1.6) : null;
    if (this.nozzleLight) f.group.add(this.nozzleLight);
    this.plasma = ctx.visuals ? new ParticleEmitter(220, { color: '#FFC07A', endColor: HEAT, sizeMeters: 0.016, additive: true, gravity: 0.3, drag: 5, opacity: 0.95 }) : null;
    this.sparks = ctx.visuals ? new ParticleEmitter(160, { color: '#F2FDFF', endColor: CYAN, sizeMeters: 0.012, additive: true, gravity: -6, drag: 2.5, opacity: 1 }) : null;
    if (this.plasma) f.group.add(this.plasma.points);
    if (this.sparks) f.group.add(this.sparks.points);

    // ── 좌측 전원 집게 2개 (적색·청록 케이블) + 물리 토글 스위치 ──
    const clampSpecs: Array<{ color: string; rest: [number, number, number]; socket: [number, number, number] }> = [
      { color: '#C8281E', rest: [-0.52, top + 0.24, -0.38], socket: [-0.62, top + 0.02, -0.5] },
      { color: CYAN, rest: [-0.4, top + 0.24, -0.4], socket: [-0.5, top + 0.02, -0.5] },
    ];
    for (const spec of clampSpecs) {
      f.pipe([spec.rest[0], top, spec.rest[2]], [spec.rest[0], spec.rest[1] - 0.03, spec.rest[2]], 0.012, m.steel);
      const grip = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.5, metalness: 0.1, emissive: '#000000' });
      grip.userData.baseEmissive = '#000000';
      const group = new THREE.Group();
      group.name = 'JumperClamp';
      const handleA = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.075, 0.03), grip);
      handleA.position.set(-0.012, 0.04, 0);
      handleA.rotation.z = 0.18;
      const handleB = handleA.clone();
      handleB.position.x = 0.012;
      handleB.rotation.z = -0.18;
      const jawA = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.035, 0.026), m.copper);
      jawA.position.set(-0.007, -0.01, 0);
      const jawB = jawA.clone();
      jawB.position.x = 0.007;
      const spring = new THREE.Mesh(new THREE.TorusGeometry(0.01, 0.003, 6, 10), m.steel);
      spring.position.y = 0.012;
      spring.rotation.y = Math.PI / 2;
      group.add(handleA, handleB, jawA, jawB, spring);
      group.position.set(...spec.rest);
      f.group.add(group);
      const cableMaterial = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.65, metalness: 0.05 });
      const cable = ctx.visuals ? new THREE.Mesh(new THREE.BufferGeometry(), cableMaterial) : null;
      if (cable) f.group.add(cable);
      f.box([0.05, 0.04, 0.03], spec.socket, m.darkSteel);
      const clamp: JumperClamp = { group, grip, rest: new THREE.Vector3(...spec.rest), socket: new THREE.Vector3(...spec.socket), cable, cableMaterial, terminal: null };
      this.clamps.push(clamp);
      group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) this.clampPick.push(o);
      });
      // 집게를 쉽게 클릭하도록 보이지 않는 넓은 손잡이 영역
      const hit = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.07), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.y = 0.02;
      group.add(hit);
      this.clampPick.push(hit);
    }
    // 토글 스위치: 받침 상자 + 보호 가드 + 레버(피벗 회전)
    const switchAt: [number, number, number] = [-0.46, top, 0.06];
    this.switchMaterial = new THREE.MeshStandardMaterial({ color: '#2A2E35', roughness: 0.45, metalness: 0.5, emissive: '#000000' });
    const switchBase = f.box([0.13, 0.07, 0.1], [switchAt[0], top + 0.035, switchAt[2]], this.switchMaterial, f.group, 'PowerToggleBase');
    this.switchPick.push(switchBase);
    for (const sx of [-1, 1]) f.box([0.01, 0.05, 0.08], [switchAt[0] + sx * 0.045, top + 0.095, switchAt[2]], m.stripe);
    this.switchPivot.position.set(switchAt[0], top + 0.07, switchAt[2]);
    this.switchPivot.name = 'PowerToggleLever';
    f.group.add(this.switchPivot);
    const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.09, 12), m.steel);
    lever.position.y = 0.045;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), m.lockedLed.clone());
    knob.position.y = 0.092;
    knob.name = 'ToggleKnob';
    this.switchPivot.add(lever, knob);
    this.switchPivot.rotation.x = THREE.MathUtils.degToRad(this.cfg.powerTest.toggleThrowDeg / 2);
    const switchHit = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.1), new THREE.MeshBasicMaterial({ visible: false }));
    switchHit.position.y = 0.05;
    this.switchPivot.add(switchHit);
    this.switchPick.push(lever, knob, switchHit);

    // ── 상부 작업등 붐 (#F0F8FF) + 표시기 ──
    const lampAt = f.toHangarLocal([0, hc.layout.workshopLeft.spotHeightMeters, 0]);
    if (ctx.visuals) {
      const halfW = hc.hangarDimensions.widthMeters / 2;
      const boomFrom = new THREE.Vector3(-halfW + 0.3, lampAt[1], lampAt[2]);
      const boomTo = new THREE.Vector3(lampAt[0], lampAt[1], lampAt[2]);
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, boomFrom.distanceTo(boomTo), 16), m.darkSteel);
      boom.position.copy(boomFrom).add(boomTo).multiplyScalar(0.5);
      boom.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), boomTo.clone().sub(boomFrom).normalize());
      ctx.root.add(boom);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 0.4, 24, 1, true), m.darkSteel);
      head.position.set(lampAt[0], lampAt[1] - 0.2, lampAt[2]);
      ctx.root.add(head);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.3, 18), m.coldLed);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(lampAt[0], lampAt[1] - 0.41, lampAt[2]);
      ctx.root.add(lens);
      this.spot = new THREE.SpotLight(COLD_WHITE, hc.lighting.benchSpotIntensity, 9, Math.PI / 7, 0.45, 1.4);
      this.spot.position.set(lampAt[0], lampAt[1] - 0.45, lampAt[2]);
      const target = f.toHangarLocal([0, top, 0]);
      this.spot.target.position.set(target[0], target[1], target[2]);
      this.spot.name = 'RestorationBenchSpot';
      ctx.root.add(this.spot, this.spot.target);
    } else {
      this.spot = null;
    }
    this.readout = new DiegeticReadout(ctx.visuals, 0.56, 0.16, { border: '#1C3A3F' });
    if (this.readout.mesh) {
      this.readout.mesh.position.set(0, top + 0.3, -bd / 2 + 0.04);
      f.group.add(this.readout.mesh);
      f.box([0.6, 0.2, 0.03], [0, top + 0.3, -bd / 2 + 0.02], m.darkSteel);
      f.pipe([0, top, -bd / 2 + 0.02], [0, top + 0.2, -bd / 2 + 0.02], 0.015, m.steel);
    }

    this.highlight = new FocusHighlighter([f.group.getObjectByName('PartRestorationBenchBody') as THREE.Mesh], hc.humanRig.interaction.focusEmissiveBoost);

    // ── BUNKER_FPS 상호작용: 들고 온 석화 파츠를 바이스에 고정 ──
    this.receiver = {
      receiverId: 'PartRestorationBench',
      canReceive: (item) => this.canReceive(item),
      receivePrompt: (item) => `[E] 파츠 복원대 바이스에 고정 — ${item.displayName}`,
      receive: (item) => this.receive(item),
    };
    const bench = this;
    this.focusTarget = {
      get diegeticPromptText() {
        return bench.work ? `파츠 복원대 — ${bench.partName(bench.work.partId)} 작업 중` : '파츠 복원대 — 석화 파츠를 들고 오면 바이스에 고정';
      },
      canInteract: false,
      onFocusEnter: () => this.highlight.set(true),
      onFocusExit: () => this.highlight.set(false),
      interact: () => undefined,
    };
    ctx.registerInteractable(this.bodyCollider, this.focusTarget, this.receiver, 'PartRestorationBench');
    this.refreshReadout();
    this.publish(true);
  }

  // ───────────── 조회 (검증·디버그) ─────────────

  get state(): BenchState {
    return this.stateValue;
  }

  get powerStep(): PowerStep {
    return this.powerStepValue;
  }

  get activePartId(): ExosuitPartId | null {
    return this.work?.partId ?? null;
  }

  get activeItem(): CarryablePartItem | null {
    return this.work?.item ?? null;
  }

  get model(): RestoredPartModel | null {
    return this.work?.model ?? null;
  }

  get chunks(): readonly VolcanicCrustChunk[] {
    return this.work?.chunks ?? [];
  }

  get totalChunks(): number {
    return this.cfg.bench.crustChunkCount;
  }

  get removedChunks(): number {
    return this.removed;
  }

  get strippedRatio(): number {
    return evaluateStrippedRatio(this.removed, this.cfg.bench.crustChunkCount);
  }

  get turntableAngleRad(): number {
    return this.turntableAngle;
  }

  /** 바이스 턱 반간격 (m, 턴테이블 중심 → 턱 안쪽 면). */
  get viseHalfGap(): number {
    return this.viseGap;
  }

  get gripHalfGap(): number {
    return this.work?.gripHalfGap ?? this.cfg.bench.viseOpenHalfGapMeters;
  }

  get nozzleActive(): boolean {
    return this.nozzleActiveValue;
  }

  /** 노즐 접촉 세기 (0 = 허공, 1 = 껍질을 지지는 중). */
  get nozzleHeat(): number {
    return this.nozzleHeating;
  }

  /** 마지막 열선 히트 지점 (월드). */
  get lastHitWorld(): THREE.Vector3 | null {
    return this.hasHit ? this.lastHit : null;
  }

  get stateElapsed(): number {
    return this.stateT;
  }

  get detachLog(): ReadonlyArray<{ chunk: VolcanicCrustChunk; cause: 'heat' | 'autoFinish' }> {
    return this.detachedLog;
  }

  get clampAttached(): boolean {
    return this.powerStepValue === 'awaitSwitch' || this.powerStepValue === 'spinUp' || this.powerStepValue === 'done';
  }

  get switchAngleDeg(): number {
    return THREE.MathUtils.radToDeg(this.switchPivot.rotation.x);
  }

  get partHolderNode(): THREE.Object3D {
    return this.partHolder;
  }

  /** 노즐 끝 월드 위치. */
  nozzleTipWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.nozzle.updateWorldMatrix(true, false);
    return this.nozzle.getWorldPosition(out);
  }

  /** 점퍼 집게 i의 월드 위치. */
  clampWorld(i: number, out = new THREE.Vector3()): THREE.Vector3 {
    const c = this.clamps[i];
    c.group.updateWorldMatrix(true, false);
    return c.group.getWorldPosition(out);
  }

  /** 토글 스위치 받침 월드 위치. */
  switchWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.switchPivot.updateWorldMatrix(true, false);
    return this.switchPivot.getWorldPosition(out);
  }

  /** 턴테이블 윗면 중심 월드 위치. */
  turntableTopWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.frame.toWorld([0, this.top + this.cfg.bench.turntableHeightMeters, 0], out);
  }

  /** 작업대 앞(사람 쪽) dist m에 섰을 때의 벙커 로컬 x, z와 작업대를 바라보는 yaw(도). */
  standingSpot(dist: number): { x: number; z: number; yawDeg: number } {
    const [x, , z] = this.frame.toHangarLocal([0, 0, this.d.ctx.config.layout.workshopLeft.benchSizeMeters[2] / 2 + dist]);
    // 사람이 작업대 쪽(로컬 −z)을 본다: 로컬 −z의 월드 방향 = yaw + π
    return { x, z, yawDeg: THREE.MathUtils.radToDeg(this.frame.yaw) };
  }

  /** 복원 시점 상단 안내 한 줄 (HUD와 같은 글자). */
  get statusLine(): string {
    return restorationStatusLine({
      state: this.stateValue,
      partId: this.activePartId,
      removedChunks: this.removed,
      totalChunks: this.totalChunks,
      strippedRatio: this.strippedRatio,
      powerStep: this.powerStepValue,
    });
  }

  // ───────────── 입력 (PART_RESTORATION_VIEW에서만 main.ts가 넘긴다) ─────────────

  /** A·D 축 (−1 = A 왼쪽, +1 = D 오른쪽). */
  setRotateAxis(axis: number): void {
    this.rotateAxis = Number.isFinite(axis) ? Math.max(-1, Math.min(1, axis)) : 0;
  }

  /** 마우스 누름: 화면 정규 좌표(NDC −1~1), 버튼 0 = 좌(열선 박리·클릭), 2 = 우(회전 드래그). */
  pointerDown(ndcX: number, ndcY: number, button: number): void {
    this.ndc.set(ndcX, ndcY);
    if (button === 2) {
      this.rightHeld = true;
      return;
    }
    if (button !== 0) return;
    this.leftHeld = true;
    if (this.stateValue === 'POWER_TEST') this.powerClick();
  }

  /** 마우스 이동: 커서 NDC + 가로 이동 픽셀(우클릭 드래그 회전). */
  pointerMove(ndcX: number, ndcY: number, movementX = 0): void {
    this.ndc.set(ndcX, ndcY);
    if (this.rightHeld && this.canRotate()) this.turntableAngle += movementX * this.cfg.bench.rightDragRadPerPixel;
  }

  pointerUp(button: number): void {
    if (button === 2) this.rightHeld = false;
    if (button === 0) this.leftHeld = false;
  }

  // ───────────── 받기 ─────────────

  private canReceive(item: ICarryableItem): { ok: boolean; reason: string } {
    if (this.stateValue !== 'EMPTY') return { ok: false, reason: '복원대 사용 중 — 진행 중인 파츠를 먼저 마무리하세요' };
    if (item.payload.kind !== 'CarryablePart') return { ok: false, reason: '복원대에는 석화 파츠만 고정합니다 (원석 바구니는 가공 설비로)' };
    if (item.payload.partState !== PartLifecycleState.InBunkerRecoveryBin) return { ok: false, reason: '이미 복원한 파츠입니다 — 중앙 엑소슈트 도크로 가져가세요' };
    if (!(item instanceof CarryablePartItem)) return { ok: false, reason: '복원대에 고정할 수 없는 물체입니다' };
    const gsm = this.d.hooks.gsm;
    if (!gsm || !gsm.canTransition(GameState.PART_RESTORATION_VIEW)) return { ok: false, reason: '지금은 정밀 복원 시점으로 전환할 수 없습니다' };
    return { ok: true, reason: '' };
  }

  private receive(item: ICarryableItem): boolean {
    if (!this.canReceive(item).ok || !(item instanceof CarryablePartItem)) return false;
    const gsm = this.d.hooks.gsm!;
    const partId = item.partId;
    // 시작 자세 (전환 직전 1.8m 눈)
    this.captureEyePose(this.camFrom);
    if (!gsm.requestTransition(GameState.PART_RESTORATION_VIEW, `복원대 바이스 고정: ${partId}`)) return false;
    if (!this.d.parts.transition(partId, PartLifecycleState.ClampedOnBench)) {
      gsm.requestTransition(GameState.BUNKER_FPS, '복원대 고정 실패');
      return false;
    }
    item.holdInFixture();
    item.visual.visible = false;
    this.mount(item);
    return true;
  }

  /** 절차적 본체 + 껍질 청크를 턴테이블에 올리고 바이스를 문다. */
  private mount(item: CarryablePartItem): void {
    const B = this.cfg.bench;
    const slot = findDockSlot(this.cfg, item.partId);
    const model = buildRestoredPartModel(item.partId, slot.scale);
    const chunks = buildCrustChunks(model, B);
    const benchScale = B.partBenchFitMeters / Math.max(...slot.scale);
    const crustRoot = new THREE.Group();
    crustRoot.name = 'CrustShell';
    for (const c of chunks) crustRoot.add(c.mesh);
    this.partHolder.clear();
    model.root.add(crustRoot);
    model.root.scale.setScalar(benchScale);
    model.root.position.set(0, 0, 0);
    this.partHolder.add(model.root);
    const maxThick = Math.max(...chunks.map((c) => c.radius)) * B.crustThicknessRatio;
    const halfH = (slot.scale[1] / 2) * B.crustShellInflate + maxThick;
    this.partHolder.position.set(0, B.turntableHeightMeters + halfH * benchScale + 0.004, 0);
    const halfW = ((slot.scale[0] / 2) * B.crustShellInflate + maxThick * 0.5) * benchScale;
    const gripHalfGap = Math.min(B.viseOpenHalfGapMeters, halfW + B.viseGripMarginMeters);
    this.work = { item, partId: item.partId, model, chunks, benchScale, gripHalfGap };
    this.removed = 0;
    this.autoQueue = [];
    this.autoFinished = false;
    this.detachedLog.length = 0;
    this.turntableAngle = 0;
    this.pickedUp = false;
    this.returning = false;
    this.clamps.forEach((c, i) => {
      c.terminal = model.terminals[i] ?? model.terminals[0] ?? null;
    });
    this.animateVise(gripHalfGap, B.viseClampDurationSec);
    this.viseClackPending = true;
    // 카메라 포커스: 1.8m 눈 → 턴테이블 위 cameraFocusOffset
    this.focusPose(this.camTo);
    this.camT = 0;
    this.camDuration = B.cameraFocusDurationSec;
    this.cameraOverride.active = true;
    this.applyCamera(0);
    this.setState('CLAMPED');
    this.d.bus.publish('BunkerNotice', { text: `${this.partName(item.partId)} — 바이스 고정, 정밀 복원 시점`, tone: 'info' });
  }

  // ───────────── 틱 ─────────────

  update(dt: number, timeSec: number): void {
    this.stateT += dt;
    const B = this.cfg.bench;
    // 바이스 보간
    if (this.viseT < 1) {
      this.viseT = Math.min(1, this.viseT + dt / this.viseDuration);
      this.viseGap = this.viseFrom + (this.viseTo - this.viseFrom) * easeInOutCubic(this.viseT);
      if (this.viseT >= 1 && this.viseClackPending) {
        this.viseClackPending = false;
        this.d.hooks.audio?.()?.playViseClamp();
      }
    }
    this.jaws.forEach((jaw, i) => {
      jaw.position.x = (i === 0 ? -1 : 1) * this.viseGap;
    });
    // 턴테이블 회전 (박리·통전 중)
    if (this.canRotate()) this.turntableAngle += this.rotateAxis * B.turntableRotateSpeedRadPerSec * dt;
    this.turntable.rotation.y = this.turntableAngle;
    // 카메라 포커스·복귀 보간
    if (this.cameraOverride.active && this.camT < 1) {
      this.camT = Math.min(1, this.camT + dt / this.camDuration);
      if (this.returning) this.captureEyePose(this.camTo);
      this.applyCamera(this.camT);
    }

    switch (this.stateValue) {
      case 'CLAMPED':
        if (this.viseT >= 1 && this.camT >= 1) this.setState('STRIPPING');
        break;
      case 'STRIPPING':
        this.updateStripping(dt);
        break;
      case 'POWER_TEST':
        this.updatePowerTest(dt);
        break;
      case 'COMPLETE_AND_PICKUP':
        this.updateComplete();
        break;
      case 'EMPTY':
        break;
    }
    if (this.stateValue !== 'STRIPPING') this.setNozzle(false, dt);

    // 떨어져 나간 청크 (상태와 무관하게 수명을 다할 때까지)
    for (const c of this.chunksAll) c.update(dt, B.chunkLifetimeSec, B.chunkFadeOutSec, B.heatGlowDecayPerSec);
    this.cleanupGone();
    this.plasma?.update(dt);
    this.sparks?.update(dt);
    this.updateClampHighlights(timeSec);
    this.updateClampsAndCables(dt);
    if (this.work) this.work.model.animate(timeSec, this.powerStepValue === 'spinUp' || (this.stateValue === 'COMPLETE_AND_PICKUP' && !this.pickedUp) ? 1 : 0);
    this.refreshReadout();
    this.publish(false);
  }

  private updateStripping(dt: number): void {
    const work = this.work!;
    const B = this.cfg.bench;
    this.syncMatrices();
    // 90% 자동 마무리 진행 중: 남은 청크를 짧은 간격으로 한 번에 털어 낸다
    if (this.autoFinished) {
      this.autoTimer -= dt;
      while (this.autoQueue.length > 0 && this.autoTimer <= 0) {
        this.detachChunk(this.autoQueue.shift()!, 'autoFinish');
        this.autoTimer += B.autoFinishStaggerSec;
      }
      if (this.autoQueue.length === 0) this.enterPowerTest();
      this.setNozzle(false, dt);
      return;
    }
    // 좌클릭 드래그: 화면 좌표 레이캐스트 → 노즐 끝 위치 → 반경 안 청크 가열
    let heating = 0;
    if (this.leftHeld) {
      const hit = this.raycastStripTarget();
      if (hit) {
        this.hasHit = true;
        this.lastHit.copy(hit.point);
        const cam = this.cameraPosition(new THREE.Vector3());
        const center = new THREE.Vector3();
        const normal = new THREE.Vector3();
        const toCam = new THREE.Vector3();
        for (const chunk of work.chunks) {
          if (!chunk.isAttached) continue;
          chunk.mesh.getWorldPosition(center);
          const facing = chunk.worldNormal(normal).dot(toCam.copy(cam).sub(center)) > 0;
          // 노즐 반경: 레이가 직접 맞은 청크 + 청크 중심이 히트 지점에서 nozzleBrushRadiusMeters 안인 청크
          const inBrush = facing && (hit.object === chunk.mesh || center.distanceTo(hit.point) <= B.nozzleBrushRadiusMeters);
          if (!inBrush) continue;
          const r = accumulateStripHeat(chunk.heatAccumulated, dt, true, B.stripHeatDwellSec);
          chunk.heatAccumulated = r.heat;
          chunk.setHeatGlow(r.heat / B.stripHeatDwellSec);
          heating = 1;
          if (r.detach) this.detachChunk(chunk, 'heat');
        }
        this.setNozzle(true, dt, hit.point, hit.normal);
        if (!heating) heating = 0.3;
      } else {
        this.hasHit = false;
        this.setNozzle(false, dt);
      }
    } else {
      this.setNozzle(false, dt);
    }
    this.nozzleHeating = heating;
    this.d.hooks.audio?.()?.setSizzle(this.leftHeld && this.hasHit ? heating : 0);
    // 90% 임계 → 남은 청크 일괄 파열
    if (!this.autoFinished && shouldAutoFinishStripping(this.removed, B.crustChunkCount, B.autoFinishStrippedRatio)) {
      this.autoFinished = true;
      this.autoQueue = work.chunks.filter((c) => c.isAttached);
      this.autoTimer = 0;
      this.d.parts.transition(work.partId, PartLifecycleState.Stripped);
      this.d.hooks.audio?.()?.playCrustSizzleAndCrack(this.autoQueue.length + 2);
      this.d.hooks.audio?.()?.setSizzle(0);
      this.d.bus.publish('BunkerNotice', { text: `껍질 ${Math.round(B.autoFinishStrippedRatio * 100)}% 제거 — 남은 껍질 일괄 탈락`, tone: 'info' });
      if (this.autoQueue.length === 0) this.enterPowerTest();
    }
  }

  private enterPowerTest(): void {
    if (this.stateValue !== 'STRIPPING') return;
    this.powerStepValue = 'awaitClamp';
    this.powerT = 0;
    this.clampT = -1;
    this.switchT = -1;
    this.setState('POWER_TEST');
    this.d.bus.publish('BunkerNotice', { text: '박리 완료 — 전원 집게를 단자에 물리고 토글 스위치로 가동 시험', tone: 'info' });
  }

  private detachChunk(chunk: VolcanicCrustChunk, cause: 'heat' | 'autoFinish'): void {
    const work = this.work;
    if (!work || !chunk.isAttached) return;
    const B = this.cfg.bench;
    const n = chunk.worldNormal(new THREE.Vector3());
    // 바깥 법선의 수평 성분을 줄이고 위로 튀게 (트레이 안에 떨어지도록)
    const k = B.chunkOutwardRatio;
    const dir = new THREE.Vector3(n.x * k, 1, n.z * k).normalize();
    const impulse = evaluateChunkImpulse(B.chunkDetachImpulseMin, B.chunkDetachImpulseMax, this.rand());
    chunk.detach({ rapier: this.d.ctx.rapier, world: this.d.ctx.world, parent: this.d.ctx.root, parentOrigin: this.d.ctx.origin, massKg: B.chunkMassKg }, dir, impulse);
    this.chunksAll.push(chunk);
    this.removed++;
    this.detachedLog.push({ chunk, cause });
    if (cause === 'heat') this.d.hooks.audio?.()?.playCrustSizzleAndCrack(1);
    if (this.plasma) {
      const at = this.frame.group.worldToLocal(chunk.mesh.getWorldPosition(new THREE.Vector3()));
      this.plasma.emit(10, at, (out) => out.set((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.8, (Math.random() - 0.5) * 0.8), [0.15, 0.4], 0.02);
    }
    this.d.bus.publish('CrustChunkDetached', { partId: work.partId, chunkIndex: chunk.index, cause, removedChunks: this.removed, totalChunks: B.crustChunkCount });
  }

  private cleanupGone(): void {
    if (this.chunksAll.length === 0) return;
    this.chunksAll = this.chunksAll.filter((c) => c.phase !== 'gone');
  }

  // ───────────── 통전 시험 ─────────────

  private powerClick(): void {
    const hit = this.raycastPick([...this.clampPick, ...this.switchPick]);
    if (!hit) return;
    const isClamp = this.clampPick.includes(hit.object);
    const audio = this.d.hooks.audio?.();
    if (isClamp) {
      if (this.powerStepValue !== 'awaitClamp' || this.clampT >= 0) return;
      // 케이블이 포물선으로 날아가 clampSnapDurationSec 뒤 단자를 문다 (스파크·소리는 onClampsBite)
      this.clampT = 0;
      return;
    }
    // 스위치: 집게가 단자를 문 뒤에만
    if (this.powerStepValue === 'awaitClamp') {
      this.d.deny();
      audio?.playDeny();
      this.d.bus.publish('BunkerNotice', { text: '통전 불가 — 먼저 전원 집게를 파츠 황동 단자에 물리세요', tone: 'warn' });
      return;
    }
    if (this.powerStepValue !== 'awaitSwitch') return;
    this.switchT = 0;
    this.powerT = 0;
    this.powerStepValue = 'spinUp';
    audio?.playToggleFlip();
    audio?.playPartPowerUp(this.cfg.powerTest.spinUpDurationSec, this.cfg.powerTest.completeChimeDelaySec);
  }

  private updatePowerTest(dt: number): void {
    const P = this.cfg.powerTest;
    const work = this.work!;
    if (this.switchT >= 0) this.switchT += dt;
    if (this.powerStepValue === 'spinUp') {
      this.powerT += dt;
      const u = Math.min(1, this.powerT / P.spinUpDurationSec);
      work.model.setPower(smooth01(u), P.ledPoweredEmissive);
      if (this.powerT >= P.spinUpDurationSec + P.completeChimeDelaySec) {
        work.model.setPower(1, P.ledPoweredEmissive);
        this.powerStepValue = 'done';
        this.d.parts.transition(work.partId, PartLifecycleState.PowerTested);
        work.item.refreshLook();
        this.d.bus.publish('BunkerNotice', { text: `${this.partName(work.partId)} 가동 시험 통과 — 청록 LED 점등`, tone: 'info' });
        this.setState('COMPLETE_AND_PICKUP');
      }
    }
    // 토글 레버: 아래(+throw/2) → 위(−throw/2)로 튕겨 오름 (0.12초, 살짝 넘쳤다 돌아옴)
    const half = THREE.MathUtils.degToRad(P.toggleThrowDeg / 2);
    if (this.switchT >= 0) this.switchPivot.rotation.x = half - 2 * half * easeOutBack(Math.min(1, this.switchT / 0.12));
  }

  private updateComplete(): void {
    const P = this.cfg.powerTest;
    const B = this.cfg.bench;
    const work = this.work!;
    // 집게 되감기 + 바이스 풀림 (상태 진입 첫 프레임)
    if (!this.releaseStarted) {
      this.releaseStarted = true;
      this.clampT = -2;
      this.animateVise(B.viseOpenHalfGapMeters, P.viseReleaseDurationSec);
      this.d.hooks.audio?.()?.playViseRelease();
    }
    const releaseDone = Math.max(P.clampSnapDurationSec, P.viseReleaseDurationSec) + P.pickupDelaySec;
    if (!this.pickedUp && this.stateT >= releaseDone) {
      this.pickedUp = true;
      this.handToPlayer(work);
      // 카메라 복귀: 포커스 → 1.8m 눈
      this.camFrom.pos.copy(this.cameraOverride.position);
      this.camFrom.quat.copy(this.cameraOverride.quaternion);
      this.camFrom.fov = this.cameraOverride.fovDeg;
      this.captureEyePose(this.camTo);
      this.camT = 0;
      this.camDuration = B.cameraFocusDurationSec;
      this.returning = true;
    }
    if (this.pickedUp && this.camT >= 1) {
      this.cameraOverride.active = false;
      this.returning = false;
      const partId = work.partId;
      this.work = null;
      this.powerStepValue = 'none';
      this.clampT = -1;
      this.switchT = -1;
      this.releaseStarted = false;
      this.switchPivot.rotation.x = THREE.MathUtils.degToRad(P.toggleThrowDeg / 2);
      this.turntableAngle = 0;
      this.setState('EMPTY');
      this.d.hooks.gsm?.requestTransition(GameState.BUNKER_FPS, `복원 완료 회수: ${partId}`);
      this.d.bus.publish('BunkerNotice', { text: `${this.partName(partId)} 복원 완료 — 중앙 엑소슈트 도크에 장착하세요`, tone: 'info' });
    }
  }

  /** 복원된 본체를 운반 물체로 옮겨 1인칭 양손에 즉시 들린다. */
  private handToPlayer(work: ActiveWork): void {
    const item = work.item;
    const model = work.model;
    // 지금 턴테이블 위 본체의 월드 자세 그대로 운반 물체 시각 메시를 옮겨 놓고, 손 앵커로 끌어온다
    model.root.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    model.root.matrixWorld.decompose(pos, quat, new THREE.Vector3());
    const crust = model.root.getObjectByName('CrustShell');
    if (crust) model.root.remove(crust);
    item.setRestoredModel(model.root, model.size);
    item.visual.removeFromParent();
    const parent = this.d.ctx.root;
    parent.add(item.visual);
    item.visual.visible = true;
    parent.updateMatrixWorld();
    const inv = parent.matrixWorld.clone().invert();
    item.visual.position.copy(pos).applyMatrix4(inv);
    item.visual.quaternion.copy(quat);
    item.releaseFromFixture();
    const carry = this.d.hooks.carry?.();
    if (carry && carry.pickUp(item)) return;
    // 손이 연결되지 않은 경우(예외): 작업대 트레이 위에 내려놓는다
    const at = this.turntableTopWorld();
    item.onPlaced({ x: at.x, y: at.y + 0.02, z: at.z }, this.frame.yaw, 'dynamic');
  }

  private updateClampsAndCables(dt: number): void {
    const P = this.cfg.powerTest;
    const work = this.work;
    let biteNow = false;
    if (work && this.clampT >= 0 && this.clampT < P.clampSnapDurationSec) {
      this.clampT = Math.min(P.clampSnapDurationSec, this.clampT + dt);
      biteNow = this.clampT >= P.clampSnapDurationSec;
    }
    const local = new THREE.Vector3();
    const termWorld = new THREE.Vector3();
    for (const clamp of this.clamps) {
      let pos: THREE.Vector3 = clamp.rest;
      if (work && clamp.terminal && this.clampT !== -1) {
        clamp.terminal.updateWorldMatrix(true, false);
        const termLocal = this.frame.group.worldToLocal(clamp.terminal.getWorldPosition(termWorld));
        const from = this.clampT >= 0 ? clamp.rest : termLocal;
        const to = this.clampT >= 0 ? termLocal : clamp.rest;
        // 날아가기(clampT ≥ 0): 포물선으로 단자까지 / 되감기(COMPLETE): 상태 경과 시간으로 거치대까지
        const u = this.clampT >= 0 ? this.clampT / P.clampSnapDurationSec : Math.min(1, this.stateT / P.clampSnapDurationSec);
        const height = this.clampT >= 0 ? P.cableArcHeightMeters : P.cableArcHeightMeters * 0.6;
        const p = parabolicArcPoint([from.x, from.y, from.z], [to.x, to.y, to.z], height, easeInOutCubic(u));
        pos = local.set(p[0], p[1], p[2]);
      }
      clamp.group.position.copy(pos);
      this.rebuildCable(clamp);
    }
    if (biteNow) this.onClampsBite();
  }

  private onClampsBite(): void {
    this.powerStepValue = 'awaitSwitch';
    const audio = this.d.hooks.audio?.();
    audio?.playJumperSpark();
    if (this.sparks) {
      for (const clamp of this.clamps) {
        const at = clamp.group.position;
        this.sparks.emit(18, at, (out) => out.set((Math.random() - 0.5) * 1.6, Math.random() * 1.4, (Math.random() - 0.5) * 1.6), [0.08, 0.22], 0.01);
      }
    }
    this.d.bus.publish('BunkerNotice', { text: '전원 집게 체결 — 토글 스위치를 올리세요', tone: 'info' });
  }

  private updateClampHighlights(timeSec: number): void {
    const P = this.cfg.powerTest;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * Math.PI * 2 * P.highlightPulseHz);
    const clampsOn = this.stateValue === 'POWER_TEST' && this.powerStepValue === 'awaitClamp';
    const switchOn = this.stateValue === 'POWER_TEST' && (this.powerStepValue === 'awaitClamp' || this.powerStepValue === 'awaitSwitch');
    for (const clamp of this.clamps) {
      clamp.grip.emissive.set(clampsOn ? CYAN : '#000000');
      clamp.grip.emissiveIntensity = clampsOn ? 0.4 + 1.2 * pulse : 0;
    }
    this.switchMaterial.emissive.set(switchOn ? CYAN : '#000000');
    this.switchMaterial.emissiveIntensity = switchOn ? (this.powerStepValue === 'awaitSwitch' ? 0.5 + 1.3 * pulse : 0.25) : 0;
  }

  private rebuildCable(clamp: JumperClamp): void {
    if (!clamp.cable) return;
    const a = clamp.socket;
    const b = clamp.group.position;
    const mid = a.clone().lerp(b, 0.5);
    mid.y = Math.min(a.y, b.y) - 0.03;
    const curve = new THREE.QuadraticBezierCurve3(a.clone(), mid, b.clone().add(new THREE.Vector3(0, 0.03, 0)));
    clamp.cable.geometry.dispose();
    clamp.cable.geometry = new THREE.TubeGeometry(curve, 14, 0.006, 6, false);
  }

  // ───────────── 노즐 ─────────────

  private setNozzle(active: boolean, dt: number, hitWorld?: THREE.Vector3, hitNormal?: THREE.Vector3): void {
    const B = this.cfg.bench;
    const a = evaluateDampingAlpha(B.nozzleFollowLambda, dt);
    this.nozzleActiveValue = active;
    const glow = this.nozzle.userData.tipGlow as THREE.MeshStandardMaterial;
    if (active && hitWorld) {
      const targetWorld = hitWorld.clone().addScaledVector(hitNormal ?? new THREE.Vector3(0, 1, 0), B.nozzleHoverMeters);
      const target = this.frame.group.worldToLocal(targetWorld);
      this.nozzle.position.lerp(target, a);
      // 몸통(+y)은 끝에서 카메라 쪽 위로 기울어진다
      const cam = this.frame.group.worldToLocal(this.cameraPosition(new THREE.Vector3()));
      const back = cam.sub(this.nozzle.position).normalize().multiplyScalar(0.55).add(new THREE.Vector3(0, 0.45, 0)).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), back);
      this.nozzle.quaternion.slerp(q, a);
      glow.emissiveIntensity += (3.2 - glow.emissiveIntensity) * a;
      if (this.nozzleLight) {
        this.nozzleLight.position.copy(this.nozzle.position);
        this.nozzleLight.intensity = 0.5 + this.nozzleHeating * 0.9 + Math.random() * 0.25;
      }
      if (this.plasma) {
        const dir = new THREE.Vector3(0, -1, 0).applyQuaternion(this.nozzle.quaternion);
        const n = Math.max(1, Math.round(dt * 260));
        this.plasma.emit(n, this.nozzle.position, (out) => out.copy(dir).multiplyScalar(0.6 + Math.random() * 0.7).add(new THREE.Vector3((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.35)), [0.05, 0.16], 0.004);
      }
    } else {
      this.nozzle.position.lerp(this.nozzleRest, a * 0.6);
      this.nozzle.quaternion.slerp(this.nozzleRestQuat, a * 0.6);
      glow.emissiveIntensity *= 1 - a;
      if (this.nozzleLight) this.nozzleLight.intensity *= 1 - a;
      this.nozzleHeating = 0;
    }
    if (this.nozzleHose) {
      const a0 = new THREE.Vector3(0.54, this.top + 0.02, -0.4);
      const grip = new THREE.Vector3(0, 0.3, 0).applyQuaternion(this.nozzle.quaternion).add(this.nozzle.position);
      const mid = a0.clone().lerp(grip, 0.5);
      mid.y = Math.max(this.top + 0.05, Math.min(a0.y, grip.y) - 0.05);
      this.nozzleHose.geometry.dispose();
      this.nozzleHose.geometry = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a0, mid, grip), 16, 0.009, 6, false);
    }
  }

  // ───────────── 레이캐스트 ─────────────

  private raycastStripTarget(): THREE.Intersection | null {
    const work = this.work;
    if (!work) return null;
    const targets: THREE.Object3D[] = [this.turntableMesh, ...work.model.pickMeshes];
    const chunkMeshes = new Set<THREE.Object3D>();
    for (const c of work.chunks) if (c.isAttached) { targets.push(c.mesh); chunkMeshes.add(c.mesh); }
    const hits = this.raycastAll(targets);
    // 껍질은 복원체 바깥을 덮는다: 복원체 돌출부(어깨·단자)가 레이 앞에 있어도
    // 같은 레이 위에서 카메라를 향한 부착 청크가 있으면 그 청크를 우선 맞힌다.
    const cam = this.cameraPosition(new THREE.Vector3());
    const normal = new THREE.Vector3();
    const center = new THREE.Vector3();
    for (const h of hits) {
      if (!chunkMeshes.has(h.object)) continue;
      const chunk = work.chunks.find((c) => c.mesh === h.object);
      if (!chunk) continue;
      h.object.getWorldPosition(center);
      if (chunk.worldNormal(normal).dot(cam.clone().sub(center)) > 0) return h;
    }
    return hits[0] ?? null;
  }

  private raycastPick(targets: THREE.Object3D[]): THREE.Intersection | null {
    return this.raycastAll(targets)[0] ?? null;
  }

  private raycastAll(targets: THREE.Object3D[]): THREE.Intersection[] {
    const camera = this.d.hooks.camera?.();
    if (!camera) return [];
    this.syncMatrices();
    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndc, camera);
    return this.raycaster.intersectObjects(targets, false);
  }

  /** 작업대 자식 행렬만 갱신 (벙커 루트는 위치만 확인). */
  private syncMatrices(): void {
    this.d.ctx.root.updateWorldMatrix(true, false);
    this.frame.group.updateMatrixWorld(true);
  }

  private cameraPosition(out: THREE.Vector3): THREE.Vector3 {
    const camera = this.d.hooks.camera?.();
    if (camera) {
      camera.updateMatrixWorld();
      return camera.getWorldPosition(out);
    }
    return out.copy(this.cameraOverride.position);
  }

  // ───────────── 카메라 ─────────────

  private captureEyePose(into: { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number }): void {
    const eye = this.d.hooks.humanEye?.();
    into.fov = this.d.ctx.config.humanRig.camera.fovDeg;
    if (!eye) {
      this.focusPose(into);
      into.fov = this.d.ctx.config.humanRig.camera.fovDeg;
      return;
    }
    eye.updateWorldMatrix(true, false);
    eye.getWorldPosition(into.pos);
    eye.getWorldQuaternion(into.quat);
  }

  /** 턴테이블 윗면 중심 + cameraFocusOffset (작업대 로컬) 에서 턴테이블 위 cameraLookHeight 지점을 본다. */
  private focusPose(into: { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number }): void {
    const B = this.cfg.bench;
    const th = B.turntableHeightMeters;
    const [ox, oy, oz] = B.cameraFocusOffset;
    this.frame.toWorld([ox, this.top + th + oy, oz], into.pos);
    const look = this.frame.toWorld([0, this.top + th + B.cameraLookHeightMeters, 0]);
    const m = new THREE.Matrix4().lookAt(into.pos, look, new THREE.Vector3(0, 1, 0));
    into.quat.setFromRotationMatrix(m);
    into.fov = B.cameraFocusFovDeg;
  }

  private applyCamera(t: number): void {
    const e = smooth01(t);
    this.cameraOverride.position.copy(this.camFrom.pos).lerp(this.camTo.pos, e);
    this.cameraOverride.quaternion.copy(this.camFrom.quat).slerp(this.camTo.quat, e);
    this.cameraOverride.fovDeg = this.camFrom.fov + (this.camTo.fov - this.camFrom.fov) * e;
  }

  // ───────────── 도우미 ─────────────

  private canRotate(): boolean {
    return this.stateValue === 'STRIPPING' || this.stateValue === 'POWER_TEST';
  }

  private animateVise(to: number, duration: number): void {
    this.viseFrom = this.viseGap;
    this.viseTo = to;
    this.viseT = 0;
    this.viseDuration = duration;
  }

  private setState(next: BenchState): void {
    this.stateValue = next;
    this.stateT = 0;
    if (next !== 'STRIPPING') {
      this.leftHeld = false;
      this.d.hooks.audio?.()?.setSizzle(0);
    }
    this.publish(true);
  }

  private partName(partId: ExosuitPartId): string {
    return this.d.partsConfig.parts.find((p) => p.partId === partId)?.displayName ?? partId;
  }

  private refreshReadout(): void {
    const pct = Math.round(this.strippedRatio * 100);
    const lines = (() => {
      switch (this.stateValue) {
        case 'EMPTY':
          return [{ text: 'RESTORATION BENCH // READY', color: CYAN, size: 0.3 }, { text: '석화 파츠 대기', color: COLD_WHITE, size: 0.26 }];
        case 'CLAMPED':
          return [{ text: 'VISE LOCK', color: PALETTE.stripe, size: 0.3 }, { text: this.work ? this.partName(this.work.partId) : '', color: COLD_WHITE, size: 0.26 }];
        case 'STRIPPING':
          return [{ text: `CRUST STRIP ${pct}%`, color: HEAT, size: 0.34 }, { text: `${this.removed}/${this.totalChunks} 청크`, color: COLD_WHITE, size: 0.26 }];
        case 'POWER_TEST':
          return [{ text: 'POWER TEST', color: CYAN, size: 0.34 }, { text: this.powerStepValue === 'awaitClamp' ? '집게 → 단자' : this.powerStepValue === 'awaitSwitch' ? '스위치 ON' : '가동 중', color: COLD_WHITE, size: 0.26 }];
        case 'COMPLETE_AND_PICKUP':
          return [{ text: 'RESTORED', color: CYAN, size: 0.34 }, { text: '회수', color: COLD_WHITE, size: 0.26 }];
      }
    })();
    this.readout.set(lines);
  }

  private publish(force: boolean): void {
    const key = `${this.stateValue}|${this.removed}|${this.powerStepValue}|${this.activePartId}`;
    if (!force && key === this.lastPublishKey) return;
    this.lastPublishKey = key;
    this.d.bus.publish('RestorationBenchChanged', {
      state: this.stateValue,
      partId: this.activePartId,
      removedChunks: this.removed,
      totalChunks: this.totalChunks,
      strippedRatio: this.strippedRatio,
      powerStep: this.powerStepValue,
    });
  }
}

/** 복원 시점 상단 다이제틱 안내 한 줄. */
export function restorationStatusLine(e: RestorationBenchChangedEvent): string {
  const pct = Math.round(e.strippedRatio * 100);
  switch (e.state) {
    case 'EMPTY':
      return '';
    case 'CLAMPED':
      return '바이스 고정 중…';
    case 'STRIPPING':
      return `껍질 제거율: ${pct}% (마우스 드래그로 박리 / A·D 키로 회전)`;
    case 'POWER_TEST':
      return e.powerStep === 'awaitClamp'
        ? '통전 시험: ① 전원 집게 클릭 → 황동 단자 체결 (A·D 회전)'
        : e.powerStep === 'awaitSwitch'
          ? '통전 시험: ② 토글 스위치 클릭 → 가동'
          : '통전 시험: 가동 중…';
    case 'COMPLETE_AND_PICKUP':
      return '복원 완료 — 파츠 회수';
  }
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
