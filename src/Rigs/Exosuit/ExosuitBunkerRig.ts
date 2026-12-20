/**
 * Step 8 플레이어블 엑소슈트 1인칭 리그 (ExosuitBunkerRig, RigStage.Stage2_Exosuit, 눈높이 1.8m).
 * - 피날레 직후 팝업으로 정지하지 않고 플레이어가 직접 걸어 나갈 수 있도록 IPlayerRig를 구현한다.
 * - 일반 HumanBunkerRig보다 묵직한 서보 보행 리듬 (footstepBobFreqHz = 1.45, 착지마다 중저음 금속 발소리).
 * - 개방된 2단계 중형 에어락 문턱을 넘어 외부 화산 지평선을 1.8m 시점으로 조망할 수 있다.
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
import { crossedFootstep, evaluateFootstepBob } from '../Human/HumanBunkerRig.ts';
import type { FootstepEvent, HumanMoveInput } from '../Human/HumanBunkerRig.ts';

export const EXOSUIT_BOB_FREQ_HZ = 1.45;
export const EXOSUIT_BOB_AMP_METERS = 0.024;
const EXOSUIT_WALK_SPEED = 4.1;
const EXOSUIT_SPRINT_SPEED = 5.8;

export interface ExosuitBunkerRigOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly config: HumanRigConfig;
  readonly bus: GameEventBus;
  readonly parent: THREE.Object3D;
  readonly initialState?: GameState;
}

export class ExosuitBunkerRig implements IPlayerRig {
  readonly stage = RigStage.Stage2_Exosuit;
  readonly eyeHeightMeters: number;
  readonly eyeNode = new THREE.Object3D();
  readonly onFootstep = new Signal<FootstepEvent>('ExosuitFootstep');
  readonly footstepBobFreqHz = EXOSUIT_BOB_FREQ_HZ;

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
  private landingRecoil = 0;

  constructor(options: ExosuitBunkerRigOptions) {
    this.rapier = options.rapier;
    this.world = options.world;
    this.config = options.config;
    this.eyeHeightMeters = options.config.eyeHeightMeters; // 1.8m
    this.eyeNode.name = 'ExosuitEyeAnchor';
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

  applyLandingRecoil(meters: number): void {
    this.landingRecoil = meters;
  }

  // ───────────── 조회 ─────────────

  get yaw(): number {
    return this.yawRad;
  }

  get pitch(): number {
    return this.pitchRad;
  }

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
    return this.input.sprint ? EXOSUIT_SPRINT_SPEED : EXOSUIT_WALK_SPEED;
  }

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
    const speed = this.input.sprint ? EXOSUIT_SPRINT_SPEED : EXOSUIT_WALK_SPEED;
    const alpha = evaluateDampingAlpha(hasInput ? m.accelLambda * 0.85 : m.decelLambda * 0.9, dt);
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

  update(dt: number, alpha: number): void {
    if (!this.active) return;
    const a = Math.max(0, Math.min(1, alpha));
    this.renderPosition.lerpVectors(this.previousPosition, this.position, a);
    const ground = this.previousGroundY + (this.groundY - this.previousGroundY) * a;
    const diff = ground - this.smoothedGroundY;
    if (diff < 0 || diff > 0.5) this.smoothedGroundY = ground;
    else this.smoothedGroundY += diff * evaluateDampingAlpha(this.config.camera.stepHeightDampingLambda, dt);

    const ratio = this.grounded ? this.horizontalSpeed / EXOSUIT_WALK_SPEED : 0;
    const prev = this.bobCycles;
    if (ratio > 0.05) this.bobCycles += EXOSUIT_BOB_FREQ_HZ * Math.min(ratio, EXOSUIT_SPRINT_SPEED / EXOSUIT_WALK_SPEED) * dt;
    else this.bobCycles = Math.round(this.bobCycles * 2) / 2;
    this.bobOffset = evaluateFootstepBob(this.bobCycles, ratio, EXOSUIT_BOB_AMP_METERS);
    if (ratio > 0.05 && crossedFootstep(prev, this.bobCycles)) {
      this.onFootstep.emit({ intensity: Math.min(1, ratio), sprinting: this.input.sprint });
    }
    this.landingRecoil *= 1 - evaluateDampingAlpha(12, dt);
    if (Math.abs(this.landingRecoil) < 1e-4) this.landingRecoil = 0;
    if (dt > 0) {
      const dy = this.yawRad - this.lastYaw;
      this.yawRateValue = Math.atan2(Math.sin(dy), Math.cos(dy)) / dt;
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

  private placeEye(): void {
    this.eyeNode.position.set(this.renderPosition.x, this.smoothedGroundY + this.eyeHeightMeters + this.bobOffset + this.landingRecoil, this.renderPosition.z);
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
