import * as THREE from 'three';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../Core/Events/Signal.ts';
import { dampScalar, evaluateHoverBob } from '../../Core/Formulas/Damping.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { DroneRigConfig } from '../../Data/Configs/DroneRigConfig.ts';

export interface CameraRigFrame {
  readonly x: number;
  readonly z: number;
  /** 지면 접점 높이 (콜라이더 바닥 − 틈). */
  readonly groundReferenceY: number;
  /** 물리 틱 원본 콜라이더 바닥 높이 (텔레메트리용). */
  readonly rawColliderBottomY: number;
  readonly timeSec: number;
  readonly horizontalSpeed: number;
  readonly maxSpeed: number;
}

export interface CameraTelemetry {
  readonly rawColliderBottomY: number;
  readonly targetEyeY: number;
  readonly smoothedEyeY: number;
  readonly hoverOffsetY: number;
  readonly cameraY: number;
}

/**
 * 멀미 방지 댐핑 카메라.
 * - 수평 위치는 기체를 그대로 따라가고, 수직 Y만 지수 감쇠: y += (y_target − y)(1 − e^(−λy·dt))
 * - 정지·저속일 때만 미세 호버 호흡 Δy = sin(2π·f·t)·A (속도가 오를수록 0으로)
 * - Euler(pitch, yaw, 0, 'YXZ'): Roll은 항상 0, Pitch는 [min, max]로 고정 (발밑 수직 내려다보기 차단)
 * - 마우스 룩은 GameState가 DRONE_SORTIE_FPV일 때만 받는다.
 */
export class DroneCameraRig {
  /** 카메라(주 카메라·뷰모델 카메라)가 붙는 눈 기준점. */
  readonly eyeNode = new THREE.Object3D();

  private readonly config: DroneRigConfig;
  private readonly minPitch: number;
  private readonly maxPitch: number;
  private readonly unsubscribe: Unsubscribe;
  private yawRad = 0;
  private pitchRad = 0;
  private lookEnabled = false;
  private smoothedEyeY: number | null = null;
  private pendingYawDelta = 0;
  private pendingPitchDelta = 0;
  private yawRateRadPerSec = 0;
  private pitchRateRadPerSec = 0;
  /** Step 3: 타격 카메라 펀치 (뒤로 밀림 m, 위로 들림 rad). 지수 감쇠로 복귀. */
  private punchBack = 0;
  private punchPitch = 0;
  /** 펀치 복귀 속도(1/s). 채굴 설정(cameraPunchRecoveryLambda)으로 바꿀 수 있다. */
  punchRecoveryLambda: number;
  /** Step 4: 귀환 시퀀스가 덧붙이는 눈높이 오프셋 (m, 음수 = 해치 속으로 하강). 시퀀스 컨트롤러만 쓴다. */
  sequenceOffsetY = 0;
  private telemetry: CameraTelemetry = { rawColliderBottomY: 0, targetEyeY: 0, smoothedEyeY: 0, hoverOffsetY: 0, cameraY: 0 };

  constructor(config: DroneRigConfig, bus: GameEventBus) {
    this.config = config;
    this.punchRecoveryLambda = config.viewmodel.recoilRecoveryLambda;
    this.minPitch = THREE.MathUtils.degToRad(config.camera.minPitchDeg);
    this.maxPitch = THREE.MathUtils.degToRad(config.camera.maxPitchDeg);
    this.eyeNode.name = 'DroneEyeAnchor';
    this.eyeNode.rotation.order = 'YXZ';
    this.unsubscribe = bus.subscribe('GameStateChanged', (event) => {
      this.setLookEnabled(event.current === GameState.DRONE_SORTIE_FPV);
    });
  }

  get yaw(): number {
    return this.yawRad;
  }

  get pitch(): number {
    return this.pitchRad;
  }

  /** 항상 0. 지형 경사가 카메라를 기울이지 않는다. */
  get roll(): number {
    return this.eyeNode.rotation.z;
  }

  get isLookEnabled(): boolean {
    return this.lookEnabled;
  }

  get yawRate(): number {
    return this.yawRateRadPerSec;
  }

  get pitchRate(): number {
    return this.pitchRateRadPerSec;
  }

  get lastTelemetry(): CameraTelemetry {
    return this.telemetry;
  }

  setLookEnabled(enabled: boolean): void {
    this.lookEnabled = enabled;
    if (!enabled) {
      this.pendingYawDelta = 0;
      this.pendingPitchDelta = 0;
    }
  }

  /** 마우스 이동량(픽셀)을 시선 회전으로. 룩이 잠겨 있으면 무시. */
  applyLookDelta(movementX: number, movementY: number): void {
    if (!this.lookEnabled) return;
    const s = this.config.camera.mouseSensitivity;
    const yawDelta = -movementX * s;
    const nextPitch = this.clampPitch(this.pitchRad - movementY * s);
    this.pendingYawDelta += yawDelta;
    this.pendingPitchDelta += nextPitch - this.pitchRad;
    this.yawRad = wrapAngle(this.yawRad + yawDelta);
    this.pitchRad = nextPitch;
  }

  /** 시선을 바로 지정한다 (스폰·디버그). Pitch는 범위로 잘린다. */
  setLook(yawRad: number, pitchRad: number): void {
    this.yawRad = wrapAngle(yawRad);
    this.pitchRad = this.clampPitch(pitchRad);
    this.applyRotation();
  }

  /** 댐핑 없이 즉시 눈높이에 맞춘다 (스폰·순간 이동). */
  snapTo(position: { x: number; z: number }, groundReferenceY: number): void {
    this.smoothedEyeY = groundReferenceY + this.config.eyeHeightMeters;
    this.eyeNode.position.set(position.x, this.smoothedEyeY, position.z);
    this.applyRotation();
  }

  update(dt: number, frame: CameraRigFrame): void {
    const cam = this.config.camera;
    const targetEyeY = frame.groundReferenceY + this.config.eyeHeightMeters;
    this.smoothedEyeY =
      this.smoothedEyeY === null ? targetEyeY : dampScalar(this.smoothedEyeY, targetEyeY, cam.verticalDampingLambda, dt);

    // 정지·저속일수록 호버 호흡이 살아나고, 최고 속도에서는 0
    const speedRatio = frame.maxSpeed > 0 ? Math.min(1, frame.horizontalSpeed / frame.maxSpeed) : 0;
    const hoverOffsetY = evaluateHoverBob(frame.timeSec, cam.hoverBobFrequencyHz, cam.hoverBobAmplitudeMeters) * (1 - speedRatio);

    // 펀치 복귀 (시뮬레이션 dt: 히트스톱 동안은 펀치 자세가 그대로 멈춘다)
    this.punchBack = dampScalar(this.punchBack, 0, this.punchRecoveryLambda, dt);
    this.punchPitch = dampScalar(this.punchPitch, 0, this.punchRecoveryLambda, dt);
    const cp = Math.cos(this.pitchRad);
    this.eyeNode.position.set(
      frame.x + Math.sin(this.yawRad) * cp * this.punchBack,
      this.smoothedEyeY + hoverOffsetY + this.sequenceOffsetY - Math.sin(this.pitchRad) * this.punchBack,
      frame.z + Math.cos(this.yawRad) * cp * this.punchBack,
    );
    this.applyRotation();

    if (dt > 0) {
      this.yawRateRadPerSec = this.pendingYawDelta / dt;
      this.pitchRateRadPerSec = this.pendingPitchDelta / dt;
    }
    this.pendingYawDelta = 0;
    this.pendingPitchDelta = 0;

    this.telemetry = {
      rawColliderBottomY: frame.rawColliderBottomY,
      targetEyeY,
      smoothedEyeY: this.smoothedEyeY,
      hoverOffsetY,
      cameraY: this.eyeNode.position.y,
    };
  }

  dispose(): void {
    this.unsubscribe();
  }

  /** 타격 순간 카메라를 시선 반대로 살짝 밀고 위로 든다 (Roll은 건드리지 않음). */
  applyImpactPunch(backMeters: number, pitchUpRad: number): void {
    this.punchBack = Math.max(this.punchBack, backMeters);
    this.punchPitch = Math.max(this.punchPitch, pitchUpRad);
  }

  get impactPunch(): { backMeters: number; pitchRad: number } {
    return { backMeters: this.punchBack, pitchRad: this.punchPitch };
  }

  private applyRotation(): void {
    this.eyeNode.rotation.set(this.pitchRad + this.punchPitch, this.yawRad, 0, 'YXZ');
  }

  private clampPitch(pitch: number): number {
    return Math.max(this.minPitch, Math.min(this.maxPitch, pitch));
  }
}

function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  return ((((a + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
}
