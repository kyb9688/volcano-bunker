import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { CameraAnchor, RigSpawnPose } from '../../Core/Contracts/CommonTypes.ts';
import type { IPlayerRig } from '../../Core/Contracts/IPlayerRig.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import { GROUPS_DRONE, QUERY_WORLD_AND_NODES } from '../../Core/Physics/CollisionGroups.ts';
import type { DroneRigConfig } from '../../Data/Configs/DroneRigConfig.ts';
import { RigStage } from '../../Data/Enums/index.ts';
import { DroneCameraRig } from './DroneCameraRig.ts';

type RapierModule = typeof RAPIER;

export interface DroneRigOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly config: DroneRigConfig;
  readonly bus: GameEventBus;
  /** 눈 기준점(카메라 앵커)을 붙일 부모 (보통 scene). */
  readonly parent: THREE.Object3D;
}

/** 카메라 Yaw 기준 수평 입력 (−1 ~ 1). */
export interface MoveInput {
  readonly forward: number;
  readonly right: number;
}

/**
 * 1단계 소형 원격 드론 (눈높이 0.8m). IPlayerRig 구현.
 * - 차량 물리 없음: 회전이 완전히 잠긴 키네마틱 캡슐 + Rapier KinematicCharacterController
 * - 단차 자동 극복(autostep), 지면 스냅, 경사 한계
 * - 수평 속도는 지수 감쇠 보간 v += (v_target − v)(1 − e^(−λ·dt)) 로 가감속
 * 물리는 고정 틱(fixedUpdate), 화면은 렌더 틱(update)에서 두 물리 위치 사이를 보간한다.
 */
export class DroneRig implements IPlayerRig {
  readonly stage = RigStage.Stage1_Drone;
  readonly eyeHeightMeters: number;
  readonly cameraRig: DroneCameraRig;

  private readonly rapier: RapierModule;
  private readonly world: RAPIER.World;
  private readonly config: DroneRigConfig;
  private body: RAPIER.RigidBody | null = null;
  private collider: RAPIER.Collider | null = null;
  private controller: RAPIER.KinematicCharacterController | null = null;

  /** 캡슐 중심 위치 (물리 틱 기준). */
  private readonly position = new THREE.Vector3();
  private readonly previousPosition = new THREE.Vector3();
  private readonly renderPosition = new THREE.Vector3();
  private readonly velocityXZ = new THREE.Vector2();
  private velocityY = 0;
  /** 발밑 지면 높이 (하향 광선 측정, 물리 틱 기준). 카메라 목표 높이의 기준. */
  private groundY = 0;
  private renderGroundY = 0;
  private previousGroundY = 0;
  private input: MoveInput = { forward: 0, right: 0 };
  private active = false;
  private movementEnabled = false;
  private grounded = false;
  private speedMultiplier = 1;

  constructor(options: DroneRigOptions) {
    this.rapier = options.rapier;
    this.world = options.world;
    this.config = options.config;
    this.eyeHeightMeters = options.config.eyeHeightMeters;
    this.cameraRig = new DroneCameraRig(options.config, options.bus);
    options.parent.add(this.cameraRig.eyeNode);
    this.cameraRig.eyeNode.visible = false;
  }

  // ───────────── IPlayerRig ─────────────

  get isActive(): boolean {
    return this.active;
  }

  activateRig(spawnPose: RigSpawnPose): void {
    this.ensurePhysics();
    const center = new THREE.Vector3(
      spawnPose.position.x,
      spawnPose.position.y + this.centerToGround,
      spawnPose.position.z,
    );
    this.position.copy(center);
    this.previousPosition.copy(center);
    this.renderPosition.copy(center);
    this.body!.setTranslation(center, true);
    this.body!.setNextKinematicTranslation(center);
    this.collider!.setEnabled(true);
    this.velocityXZ.set(0, 0);
    this.velocityY = 0;
    this.groundY = this.previousGroundY = this.renderGroundY = spawnPose.position.y;
    this.input = { forward: 0, right: 0 };
    this.cameraRig.setLook(spawnPose.yawRad, spawnPose.pitchRad ?? 0);
    this.cameraRig.snapTo(this.renderPosition, this.groundY);
    this.cameraRig.eyeNode.visible = true;
    this.active = true;
  }

  deactivateRig(): void {
    this.active = false;
    this.setMovementEnabled(false);
    this.collider?.setEnabled(false);
    this.cameraRig.eyeNode.visible = false;
  }

  setMovementEnabled(enabled: boolean): void {
    this.movementEnabled = enabled;
    if (!enabled) {
      this.velocityXZ.set(0, 0);
      this.input = { forward: 0, right: 0 };
    }
  }

  /** Step 4: 귀환 해치 센서가 교차를 판정할 캡슐 콜라이더 (출격 전이면 null). */
  get physicsCollider(): RAPIER.Collider | null {
    return this.collider;
  }

  getCameraAnchor(): CameraAnchor {
    // 해머 동적 FOV 줌 펀치 (들기 +2° → 타격 −6° / 막타 −9° → 탄성 복귀)
    return { node: this.cameraRig.eyeNode, eyeHeightMeters: this.eyeHeightMeters, fovDeg: this.config.camera.fovDeg + this.cameraRig.fovOffsetDeg };
  }

  // ───────────── 조작 ─────────────

  get isMovementEnabled(): boolean {
    return this.movementEnabled;
  }

  /** 키보드 등 입력. 이동이 잠겨 있으면 무시한다. */
  setMoveInput(input: MoveInput): void {
    if (!this.movementEnabled) return;
    this.input = { forward: clampUnit(input.forward), right: clampUnit(input.right) };
  }

  /** MoveSpeed 업그레이드 배율 (Speed(lv) = baseMaxSpeed · multiplier). */
  setSpeedMultiplier(multiplier: number): void {
    if (!Number.isFinite(multiplier) || multiplier <= 0) throw new RangeError(`속도 배율이 잘못되었습니다: ${multiplier}`);
    this.speedMultiplier = multiplier;
  }

  get effectiveMoveSpeed(): number {
    return this.config.movement.baseMaxSpeed * this.speedMultiplier;
  }

  // ───────────── 상태 조회 (HUD·검증용) ─────────────

  /** 캡슐 중심에서 지면 접점까지 (반높이 + 반지름 + 컨트롤러 틈). */
  get centerToGround(): number {
    const c = this.config.collider;
    return c.capsuleHalfHeight + c.capsuleRadius + c.skinOffset;
  }

  /** 콜라이더 맨 아래 Y (물리 틱 원본, 보간 없음). */
  get rawColliderBottomY(): number {
    const c = this.config.collider;
    return this.position.y - c.capsuleHalfHeight - c.capsuleRadius;
  }

  get physicsPosition(): THREE.Vector3 {
    return this.position;
  }

  get interpolatedPosition(): THREE.Vector3 {
    return this.renderPosition;
  }

  get horizontalVelocity(): THREE.Vector2 {
    return this.velocityXZ;
  }

  get horizontalSpeed(): number {
    return this.velocityXZ.length();
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  /** 카메라 기준 로컬 수평 속도 (x = 오른쪽, z = 뒤쪽). 뷰모델 관성에 쓴다. */
  localHorizontalVelocity(out = new THREE.Vector2()): THREE.Vector2 {
    const yaw = this.cameraRig.yaw;
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const back = { x: Math.sin(yaw), z: Math.cos(yaw) };
    return out.set(
      this.velocityXZ.x * right.x + this.velocityXZ.y * right.z,
      this.velocityXZ.x * back.x + this.velocityXZ.y * back.z,
    );
  }

  // ───────────── 틱 ─────────────

  /** 고정 물리 틱. 호출 뒤 world.step()이 이어져야 콜라이더가 실제로 옮겨진다. */
  fixedUpdate(dt: number): void {
    if (!this.active || !this.collider || !this.controller || !this.body) return;
    this.previousPosition.copy(this.position);
    this.previousGroundY = this.groundY;

    // 1) 카메라 Yaw 기준 수평 입력 방향 (정규화)
    const yaw = this.cameraRig.yaw;
    let dx = 0;
    let dz = 0;
    if (this.movementEnabled) {
      dx = -Math.sin(yaw) * this.input.forward + Math.cos(yaw) * this.input.right;
      dz = -Math.cos(yaw) * this.input.forward - Math.sin(yaw) * this.input.right;
      const len = Math.hypot(dx, dz);
      if (len > 1) {
        dx /= len;
        dz /= len;
      }
    }
    const hasInput = dx !== 0 || dz !== 0;

    // 2) 지수 감쇠 가감속: v += (v_target − v)·(1 − e^(−λ·dt))
    const speed = this.effectiveMoveSpeed;
    const lambda = hasInput ? this.config.movement.accelLambda : this.config.movement.decelLambda;
    const alpha = evaluateDampingAlpha(lambda, dt);
    this.velocityXZ.x += (dx * speed - this.velocityXZ.x) * alpha;
    this.velocityXZ.y += (dz * speed - this.velocityXZ.y) * alpha;
    if (!hasInput && this.velocityXZ.lengthSq() < 1e-6) this.velocityXZ.set(0, 0);

    // 3) 중력 (지면에 붙어 있으면 누적하지 않음)
    this.velocityY = this.grounded ? Math.min(0, this.velocityY) : this.velocityY;
    this.velocityY += this.config.movement.gravity * dt;

    // 4) 장애물에 부딪히고 미끄러지는 실제 이동량 계산
    const desired = { x: this.velocityXZ.x * dt, y: this.velocityY * dt, z: this.velocityXZ.y * dt };
    // 파쇄 파편은 드론 길을 막지 않는다: 지형·파괴 노드하고만 부딪히는 그룹으로 이동 계산
    // Step 4: 귀환 해치 같은 센서(통과형 트리거)는 막는 벽이 아니다
    this.controller.computeColliderMovement(this.collider, desired, this.rapier.QueryFilterFlags.EXCLUDE_SENSORS, GROUPS_DRONE);
    const moved = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.velocityY < 0) this.velocityY = 0;

    this.position.set(this.position.x + moved.x, this.position.y + moved.y, this.position.z + moved.z);
    this.body.setNextKinematicTranslation(this.position);
    this.groundY = this.probeGroundY();
  }

  /** 보간된 발밑 지면 높이 (렌더 틱). */
  get interpolatedGroundY(): number {
    return this.renderGroundY;
  }

  /**
   * 렌더 틱. alpha는 고정 틱 누적기의 남은 비율(0~1).
   * 수평 위치는 보간만 하고(지연 없음), 수직 눈높이는 카메라 리그가 지수 댐핑한다.
   */
  update(dt: number, alpha: number, timeSec: number): void {
    if (!this.active) return;
    this.renderPosition.lerpVectors(this.previousPosition, this.position, clamp01(alpha));
    this.renderGroundY = this.previousGroundY + (this.groundY - this.previousGroundY) * clamp01(alpha);
    this.cameraRig.update(dt, {
      x: this.renderPosition.x,
      z: this.renderPosition.z,
      groundReferenceY: this.renderGroundY,
      rawColliderBottomY: this.rawColliderBottomY,
      timeSec,
      horizontalSpeed: this.horizontalSpeed,
      maxSpeed: this.effectiveMoveSpeed,
    });
  }

  dispose(): void {
    if (this.controller) this.world.removeCharacterController(this.controller);
    if (this.body) this.world.removeRigidBody(this.body);
    this.controller = null;
    this.body = null;
    this.collider = null;
    this.cameraRig.dispose();
    this.cameraRig.eyeNode.removeFromParent();
  }

  // ───────────── 내부 ─────────────

  /**
   * 발밑 지면 높이: 캡슐 중심에서 아래로 광선을 쏴 실제 지면을 잰다.
   * 캐릭터 컨트롤러는 틈(skinOffset)을 정확히 유지하지 않고 수 mm 오르내리므로,
   * 콜라이더 바닥 대신 지면을 기준으로 삼아야 눈높이가 0.80m에 정확히 고정된다.
   * 공중(낙하 중)이거나 광선이 빗나가면 콜라이더 기준 추정값(콜라이더 바닥 − 틈)을 쓴다.
   */
  private probeGroundY(): number {
    const fallback = this.position.y - this.centerToGround;
    if (!this.grounded || !this.collider || !this.body) return fallback;
    const reach = this.centerToGround + this.config.collider.snapToGroundDistance;
    const ray = new this.rapier.Ray({ x: this.position.x, y: this.position.y, z: this.position.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, reach, true, undefined, QUERY_WORLD_AND_NODES, this.collider, this.body);
    // 단차 모서리에서 캡슐이 위 칸에 걸쳐 있으면 중심 광선은 아래 칸을 맞히므로 콜라이더 기준과 큰 쪽을 쓴다
    return hit ? Math.max(this.position.y - hit.timeOfImpact, fallback) : fallback;
  }

  private ensurePhysics(): void {
    if (this.body) return;
    const R = this.rapier;
    const c = this.config.collider;
    this.body = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().lockRotations());
    this.collider = this.world.createCollider(
      R.ColliderDesc.capsule(c.capsuleHalfHeight, c.capsuleRadius).setCollisionGroups(GROUPS_DRONE).setSolverGroups(GROUPS_DRONE),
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

function clampUnit(v: number): number {
  return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
