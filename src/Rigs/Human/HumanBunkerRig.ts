/**
 * Step 5 벙커 인간 1인칭 리그 (IPlayerRig, 눈높이 1.8m).
 * - Rapier 운동학 캡슐(반지름 0.32m, 반높이 0.62m) + 캐릭터 컨트롤러로 걷기/달리기, 계단 자동 오르기.
 * - 시선: Yaw·Pitch만 (Roll 0), BUNKER_FPS 상태에서만 마우스 입력을 받는다.
 * - 보행 카메라 바운스: 속도에 비례한 진폭(최대 footstepBobAmpMeters), 바운스 골마다 철판 발소리 신호.
 * - 계단에서 발밑 높이가 단번에 바뀌어도 눈높이는 지수 댐핑으로 부드럽게 따라간다.
 * 0.8m 드론과 상호 배타적으로 활성화된다 (RigRegistry가 교체, 비활성 시 콜라이더도 끈다).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { CameraAnchor, RigSpawnPose } from '../../Core/Contracts/CommonTypes.ts';
import type { IPlayerRig } from '../../Core/Contracts/IPlayerRig.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { Signal } from '../../Core/Events/Signal.ts';
import type { Unsubscribe } from '../../Core/Events/Signal.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import { GROUPS_HUMAN, QUERY_DROP_SURFACE } from '../../Core/Physics/CollisionGroups.ts';
import { GAME_STATE_POLICIES, GameState } from '../../Core/StateMachine/GameState.ts';
import type { HumanRigConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import { RigStage } from '../../Data/Enums/index.ts';

export interface HumanMoveInput {
  readonly forward: number;
  readonly right: number;
  readonly sprint: boolean;
}

export interface HumanBunkerRigOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly config: HumanRigConfig;
  readonly bus: GameEventBus;
  readonly parent: THREE.Object3D;
  /** 생성 시점의 게임 상태 (상태 변경 이벤트가 오기 전 시선 입력 허용 여부). 기본 BUNKER_FPS = 게임 시작 상태. */
  readonly initialState?: GameState;
}

export interface FootstepEvent {
  /** 0~1: 걷기 속도 기준 세기 (달리면 1을 넘을 수 있어 1로 자른다). */
  readonly intensity: number;
  readonly sprinting: boolean;
}

/** 보행 바운스 수식: 위상(사이클 수)과 속도 비율로 카메라 Y 오프셋. */
export function evaluateFootstepBob(cycles: number, speedRatio: number, ampMeters: number): number {
  return ampMeters * Math.min(1, Math.max(0, speedRatio)) * Math.sin(cycles * Math.PI * 2);
}

/** 발소리 시점: 바운스가 골(사이클 0.75 지점)을 지날 때. */
export function crossedFootstep(prevCycles: number, cycles: number): boolean {
  return Math.floor(prevCycles - 0.75) !== Math.floor(cycles - 0.75);
}

export class HumanBunkerRig implements IPlayerRig {
  readonly stage = RigStage.HumanBunker;
  readonly eyeHeightMeters: number;
  readonly eyeNode = new THREE.Object3D();
  readonly onFootstep = new Signal<FootstepEvent>('HumanFootstep');

  private readonly rapier: typeof RAPIER;
  private readonly world: RAPIER.World;
  private readonly config: HumanRigConfig;
  private readonly unsubscribers: Unsubscribe[] = [];
  private body: RAPIER.RigidBody | null = null;
  private collider: RAPIER.Collider | null = null;
  private controller: RAPIER.KinematicCharacterController | null = null;

  private active = false;
  private movementEnabled = false;
  private lookEnabled = false;
  private grounded = false;
  private input: HumanMoveInput = { forward: 0, right: 0, sprint: false };
  private readonly position = new THREE.Vector3();
  private readonly previousPosition = new THREE.Vector3();
  private readonly renderPosition = new THREE.Vector3();
  private readonly velocityXZ = new THREE.Vector2();
  private velocityY = 0;
  private groundY = 0;
  private previousGroundY = 0;
  private smoothedGroundY = 0;
  private yawRad = 0;
  private pitchRad = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private yawRateValue = 0;
  private pitchRateValue = 0;
  private bobCycles = 0;
  private bobOffset = 0;

  constructor(options: HumanBunkerRigOptions) {
    this.rapier = options.rapier;
    this.world = options.world;
    this.config = options.config;
    this.eyeHeightMeters = options.config.eyeHeightMeters;
    this.eyeNode.name = 'HumanEyeAnchor';
    this.eyeNode.rotation.order = 'YXZ';
    this.eyeNode.visible = false;
    options.parent.add(this.eyeNode);
    this.unsubscribers.push(
      options.bus.subscribe('GameStateChanged', (e) => {
        this.lookEnabled = GAME_STATE_POLICIES[e.current].view === 'HumanFPS';
      }),
    );
    this.lookEnabled = GAME_STATE_POLICIES[options.initialState ?? GameState.BUNKER_FPS].view === 'HumanFPS';
  }

  // ───────────── IPlayerRig ─────────────

  get isActive(): boolean {
    return this.active;
  }

  activateRig(spawnPose: RigSpawnPose): void {
    this.ensurePhysics();
    const center = new THREE.Vector3(spawnPose.position.x, spawnPose.position.y + this.centerToGround, spawnPose.position.z);
    this.position.copy(center);
    this.previousPosition.copy(center);
    this.renderPosition.copy(center);
    this.body!.setTranslation(center, true);
    this.body!.setNextKinematicTranslation(center);
    this.collider!.setEnabled(true);
    this.velocityXZ.set(0, 0);
    this.velocityY = 0;
    this.groundY = this.previousGroundY = this.smoothedGroundY = spawnPose.position.y;
    this.input = { forward: 0, right: 0, sprint: false };
    this.setLook(spawnPose.yawRad, spawnPose.pitchRad ?? 0);
    this.lastYaw = this.yawRad;
    this.lastPitch = this.pitchRad;
    this.yawRateValue = this.pitchRateValue = 0;
    this.bobCycles = 0;
    this.bobOffset = 0;
    this.placeEye();
    this.eyeNode.visible = true;
    this.active = true;
  }

  deactivateRig(): void {
    this.active = false;
    this.setMovementEnabled(false);
    // 비활성 기체의 캡슐이 길을 막지 않게 충돌체를 완전히 끈다
    this.collider?.setEnabled(false);
    this.eyeNode.visible = false;
  }

  setMovementEnabled(enabled: boolean): void {
    this.movementEnabled = enabled;
    if (!enabled) {
      this.velocityXZ.set(0, 0);
      this.input = { forward: 0, right: 0, sprint: false };
    }
  }

  getCameraAnchor(): CameraAnchor {
    return { node: this.eyeNode, eyeHeightMeters: this.eyeHeightMeters, fovDeg: this.config.camera.fovDeg };
  }

  // ───────────── 조작 ─────────────

  get isMovementEnabled(): boolean {
    return this.movementEnabled;
  }

  get isLookEnabled(): boolean {
    return this.lookEnabled && this.active;
  }

  setMoveInput(input: HumanMoveInput): void {
    if (!this.movementEnabled) return;
    const clamp = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
    this.input = { forward: clamp(input.forward), right: clamp(input.right), sprint: input.sprint };
  }

  applyLookDelta(movementX: number, movementY: number): void {
    if (!this.isLookEnabled) return;
    const s = this.config.camera.mouseSensitivity;
    this.setLook(this.yawRad - movementX * s, this.pitchRad - movementY * s);
  }

  setLook(yawRad: number, pitchRad: number): void {
    const cam = this.config.camera;
    this.yawRad = yawRad;
    this.pitchRad = THREE.MathUtils.clamp(pitchRad, THREE.MathUtils.degToRad(cam.minPitchDeg), THREE.MathUtils.degToRad(cam.maxPitchDeg));
    this.eyeNode.rotation.set(this.pitchRad, this.yawRad, 0, 'YXZ');
  }

  // ───────────── 조회 ─────────────

  get yaw(): number {
    return this.yawRad;
  }

  get pitch(): number {
    return this.pitchRad;
  }

  get roll(): number {
    return this.eyeNode.rotation.z;
  }

  /** 렌더 프레임당 시선 회전 속도 (rad/s) — 운반 스웨이용. */
  get yawRate(): number {
    return this.yawRateValue;
  }

  get pitchRate(): number {
    return this.pitchRateValue;
  }

  get centerToGround(): number {
    const c = this.config.collider;
    return c.capsuleHalfHeight + c.capsuleRadius + c.skinOffset;
  }

  get physicsCollider(): RAPIER.Collider | null {
    return this.collider;
  }

  get interpolatedPosition(): THREE.Vector3 {
    return this.renderPosition;
  }

  get groundHeight(): number {
    return this.groundY;
  }

  get smoothedGroundHeight(): number {
    return this.smoothedGroundY;
  }

  get horizontalSpeed(): number {
    return this.velocityXZ.length();
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  get currentBobOffset(): number {
    return this.bobOffset;
  }

  get maxSpeed(): number {
    return this.input.sprint ? this.config.movement.sprintSpeed : this.config.movement.walkSpeed;
  }

  /** 눈 위치(월드)와 정면 방향. */
  eyeRay(outOrigin: THREE.Vector3, outForward: THREE.Vector3): void {
    this.eyeNode.updateWorldMatrix(true, false);
    this.eyeNode.getWorldPosition(outOrigin);
    outForward.set(0, 0, -1).applyQuaternion(this.eyeNode.getWorldQuaternion(new THREE.Quaternion())).normalize();
  }

  // ───────────── 틱 ─────────────

  fixedUpdate(dt: number): void {
    if (!this.active || !this.collider || !this.controller || !this.body) return;
    this.previousPosition.copy(this.position);
    this.previousGroundY = this.groundY;
    const m = this.config.movement;

    let dx = 0;
    let dz = 0;
    if (this.movementEnabled) {
      const yaw = this.yawRad;
      dx = -Math.sin(yaw) * this.input.forward + Math.cos(yaw) * this.input.right;
      dz = -Math.cos(yaw) * this.input.forward - Math.sin(yaw) * this.input.right;
      const len = Math.hypot(dx, dz);
      if (len > 1) {
        dx /= len;
        dz /= len;
      }
    }
    const hasInput = dx !== 0 || dz !== 0;
    const speed = this.input.sprint ? m.sprintSpeed : m.walkSpeed;
    const alpha = evaluateDampingAlpha(hasInput ? m.accelLambda : m.decelLambda, dt);
    this.velocityXZ.x += (dx * speed - this.velocityXZ.x) * alpha;
    this.velocityXZ.y += (dz * speed - this.velocityXZ.y) * alpha;
    if (!hasInput && this.velocityXZ.lengthSq() < 1e-6) this.velocityXZ.set(0, 0);

    this.velocityY = this.grounded ? Math.min(0, this.velocityY) : this.velocityY;
    this.velocityY += m.gravity * dt;

    const desired = { x: this.velocityXZ.x * dt, y: this.velocityY * dt, z: this.velocityXZ.y * dt };
    this.controller.computeColliderMovement(this.collider, desired, this.rapier.QueryFilterFlags.EXCLUDE_SENSORS, GROUPS_HUMAN);
    const moved = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.velocityY < 0) this.velocityY = 0;
    this.position.set(this.position.x + moved.x, this.position.y + moved.y, this.position.z + moved.z);
    this.body.setNextKinematicTranslation(this.position);
    this.groundY = this.probeGroundY();
  }

  /** 렌더 틱: 보간 + 계단 눈높이 댐핑 + 보행 바운스 + 발소리. */
  update(dt: number, alpha: number): void {
    if (!this.active) return;
    const a = Math.max(0, Math.min(1, alpha));
    this.renderPosition.lerpVectors(this.previousPosition, this.position, a);
    const ground = this.previousGroundY + (this.groundY - this.previousGroundY) * a;
    // 위로 오르는 계단은 댐핑, 내려가거나 큰 낙차(>0.5m)는 즉시 따라간다 (바닥 밑으로 눈이 꺼지지 않게)
    const diff = ground - this.smoothedGroundY;
    if (diff < 0 || diff > 0.5) this.smoothedGroundY = ground;
    else this.smoothedGroundY += diff * evaluateDampingAlpha(this.config.camera.stepHeightDampingLambda, dt);

    const cam = this.config.camera;
    const ratio = this.grounded ? this.horizontalSpeed / this.config.movement.walkSpeed : 0;
    const prev = this.bobCycles;
    if (ratio > 0.05) this.bobCycles += cam.footstepBobFreqHz * Math.min(ratio, this.config.movement.sprintSpeed / this.config.movement.walkSpeed) * dt;
    else this.bobCycles = Math.round(this.bobCycles * 2) / 2; // 멈추면 중립 위상으로 정리
    this.bobOffset = evaluateFootstepBob(this.bobCycles, ratio, cam.footstepBobAmpMeters);
    if (ratio > 0.05 && crossedFootstep(prev, this.bobCycles)) {
      this.onFootstep.emit({ intensity: Math.min(1, ratio), sprinting: this.input.sprint });
    }

    if (dt > 0) {
      this.yawRateValue = wrapAngle(this.yawRad - this.lastYaw) / dt;
      this.pitchRateValue = (this.pitchRad - this.lastPitch) / dt;
    }
    this.lastYaw = this.yawRad;
    this.lastPitch = this.pitchRad;
    this.placeEye();
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    if (this.controller) this.world.removeCharacterController(this.controller);
    if (this.body) this.world.removeRigidBody(this.body);
    this.controller = null;
    this.body = null;
    this.collider = null;
    this.eyeNode.removeFromParent();
  }

  // ───────────── 내부 ─────────────

  private placeEye(): void {
    this.eyeNode.position.set(this.renderPosition.x, this.smoothedGroundY + this.eyeHeightMeters + this.bobOffset, this.renderPosition.z);
    this.eyeNode.rotation.set(this.pitchRad, this.yawRad, 0, 'YXZ');
  }

  private probeGroundY(): number {
    const fallback = this.position.y - this.centerToGround;
    if (!this.grounded || !this.collider || !this.body) return fallback;
    const reach = this.centerToGround + this.config.collider.snapToGroundDistance;
    const ray = new this.rapier.Ray({ x: this.position.x, y: this.position.y, z: this.position.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, reach, true, undefined, QUERY_DROP_SURFACE, this.collider, this.body);
    return hit ? Math.max(this.position.y - hit.timeOfImpact, fallback) : fallback;
  }

  private ensurePhysics(): void {
    if (this.body) return;
    const R = this.rapier;
    const c = this.config.collider;
    this.body = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().lockRotations());
    this.collider = this.world.createCollider(
      R.ColliderDesc.capsule(c.capsuleHalfHeight, c.capsuleRadius).setCollisionGroups(GROUPS_HUMAN).setSolverGroups(GROUPS_HUMAN),
      this.body,
    );
    const controller = this.world.createCharacterController(c.skinOffset);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.enableAutostep(c.maxStepHeight, c.autostepMinWidth, false);
    controller.enableSnapToGround(c.snapToGroundDistance);
    controller.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(c.maxSlopeAngleDeg));
    controller.setMinSlopeSlideAngle(THREE.MathUtils.degToRad(c.maxSlopeAngleDeg + 2));
    controller.setSlideEnabled(true);
    this.controller = controller;
  }
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
