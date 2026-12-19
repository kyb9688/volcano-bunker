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
  /** 펀치 복귀 속도(1/s). 채굴 설정(impactJuice.punchRecoveryLambda)으로 바꿀 수 있다. */
  punchRecoveryLambda: number;
  /** 대규모 개편: 해머 임팩트 Roll 킥(rad), 파괴 흔들림, FOV 펀치. */
  private punchRoll = 0;
  private shakeRemaining = 0;
  private shakeDuration = 0;
  private shakeAmp = 0;
  private shakeHz = 30;
  private shakePhase = 0;
  private shakePitch = 0;
  private shakeYaw = 0;
  /** 동적 FOV 오프셋(도): 감쇠 스프링 (음수 = 조임). 각진동수 punchRecoveryLambda, 감쇠비 fovSpringDampingRatio. */
  private fovSpring = 0;
  private fovSpringVel = 0;
  /** 들기 동안 살짝 넓어지는 FOV (easeOut으로 목표까지). */
  private fovWiden = 0;
  private fovWidenTarget = 0;
  /** FOV 스프링 감쇠비 (채굴 설정 impactJuice.fovSpringDampingRatio로 바꿀 수 있다). */
  fovSpringDampingRatio = 0.5;
  /** 펀치가 들어온 그 프레임은 스프링을 돌리지 않는다 (조인 최대치가 화면에 한 프레임은 그대로 그려지도록). */
  private fovPunchFresh = false;
  private juiceCount = 0;
  /** 수정사항 #2: 백스윙 카메라 들림 (힘 모으기). */
  private liftPeak = 0;
  private liftDuration = 0;
  private liftAge = Number.POSITIVE_INFINITY;
  private liftPitch = 0;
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
    if (this.smoothedEyeY === null) {
      this.smoothedEyeY = targetEyeY;
    } else {
      // 지수 댐핑 + 상하 속도 상한: 0.22m 타일 단차도 여러 프레임에 나눠 부드럽게 흡수한다
      const damped = dampScalar(this.smoothedEyeY, targetEyeY, cam.verticalDampingLambda, dt);
      const maxStep = cam.maxVerticalSpeedMetersPerSec * dt;
      this.smoothedEyeY += Math.max(-maxStep, Math.min(maxStep, damped - this.smoothedEyeY));
    }

    // 정지·저속일수록 호버 호흡이 살아나고, 최고 속도에서는 0
    const speedRatio = frame.maxSpeed > 0 ? Math.min(1, frame.horizontalSpeed / frame.maxSpeed) : 0;
    const hoverOffsetY = evaluateHoverBob(frame.timeSec, cam.hoverBobFrequencyHz, cam.hoverBobAmplitudeMeters) * (1 - speedRatio);

    // 펀치 복귀 (시뮬레이션 dt: 히트스톱 동안은 펀치 자세가 그대로 멈춘다)
    this.punchBack = dampScalar(this.punchBack, 0, this.punchRecoveryLambda, dt);
    this.punchPitch = dampScalar(this.punchPitch, 0, this.punchRecoveryLambda, dt);
    this.punchRoll = dampScalar(this.punchRoll, 0, this.punchRecoveryLambda, dt);
    this.updateHammerJuice(dt);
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

  /**
   * 타격 순간 카메라를 시선 반대로 살짝 밀고 위로 든다 (Roll은 건드리지 않음).
   * fovPunchDeg > 0이면 FOV를 그만큼 순간 조였다가 (−6° 일반 / −9° 파괴 막타) punchRecoveryLambda 스프링으로 탄성 복귀한다.
   * 들기 동안 넓어졌던 FOV는 이 순간 조임으로 넘어간다.
   */
  applyImpactPunch(backMeters: number, pitchUpRad: number, fovPunchDeg = 0): void {
    this.punchBack = Math.max(this.punchBack, backMeters);
    this.punchPitch = Math.max(this.punchPitch, pitchUpRad);
    if (fovPunchDeg > 0) {
      // 들기에서 넓어졌던 FOV(+2°)를 놓고 기본 FOV 기준 −fovPunchDeg로 순간 조인다 (+2° → −6°)
      this.fovSpring = -fovPunchDeg;
      this.fovSpringVel = 0;
      this.fovPunchFresh = true;
      this.fovWiden = 0;
      this.fovWidenTarget = 0;
      this.liftAge = Number.POSITIVE_INFINITY;
    }
  }

  /** 동적 FOV 오프셋(도) = 들기 넓힘 + 타격 조임 스프링. 렌더 루프가 기본 FOV에 더한다. */
  get fovOffsetDeg(): number {
    return this.fovWiden + this.fovSpring;
  }

  get impactPunch(): { backMeters: number; pitchRad: number } {
    return { backMeters: this.punchBack, pitchRad: this.punchPitch };
  }

  /**
   * 대규모 개편 해머 임팩트 주스: Pitch 펀치(음수 = 아래로 꽂힘), Roll 킥, 파괴 시 감쇠 흔들림 + FOV 펀치(72 → 75.5 → 72).
   * 모두 지수 감쇠·포락선으로 복귀하므로 조준(시선 기본값)은 바뀌지 않는다.
   */
  applyHammerJuice(j: { pitchRad: number; rollRad: number; shakeSec: number; shakeAmpRad: number; shakeHz: number; fovPunchDeg: number; fovPunchSec: number }): void {
    this.juiceCount++;
    // 백스윙 들림은 타격 펀치로 넘긴다 (들렸던 만큼 더 크게 꺾여 내려가는 느낌)
    this.liftAge = Number.POSITIVE_INFINITY;
    this.liftPitch = 0;
    this.punchPitch = Math.abs(j.pitchRad) > Math.abs(this.punchPitch) ? j.pitchRad : this.punchPitch;
    this.punchRoll = j.rollRad;
    // 뒤로 밀림은 juice()의 applyImpactPunch(back, …)가 이미 넣었다 (고정 0.01로 덮어쓰지 않는다 — 막타 ×1.5 배율 유지)
    if (j.shakeSec > 0) {
      this.shakeRemaining = j.shakeSec;
      this.shakeDuration = j.shakeSec;
      this.shakeAmp = j.shakeAmpRad;
      this.shakeHz = j.shakeHz;
    }
    // FOV 조임은 applyImpactPunch(…, fovPunchDeg)가 맡는다 (옛 파괴 넓힘 펀치는 쓰지 않는다)
    if (j.fovPunchDeg > 0) this.applyImpactPunch(0, -Infinity, j.fovPunchDeg);
  }

  /**
   * 수정사항 #2: 백스윙 동안 카메라를 pitchRad만큼 easeOutCubic으로 따라 올린다 (+1.2°).
   * 타격 주스(applyHammerJuice)가 들어오면 즉시 놓는다. 허공 스윙이면 끝난 뒤 부드럽게 내려온다.
   */
  applyWindupLift(pitchRad: number, durationSec: number, fovWidenDeg = 0): void {
    this.liftPeak = pitchRad;
    this.liftDuration = Math.max(1e-3, durationSec);
    this.liftAge = 0;
    this.fovWidenTarget = fovWidenDeg;
  }

  get windupLiftRad(): number {
    return this.liftPitch;
  }

  /** 옛 이름 (호환): fovOffsetDeg와 같다. */
  get fovPunchOffsetDeg(): number {
    return this.fovOffsetDeg;
  }

  /** 검증·디버그: 해머 주스 상태. */
  get hammerJuiceState(): { pitchRad: number; rollRad: number; shaking: boolean; fovOffsetDeg: number; count: number } {
    return { pitchRad: this.punchPitch, rollRad: this.punchRoll, shaking: this.shakeRemaining > 0, fovOffsetDeg: this.fovPunchOffsetDeg, count: this.juiceCount };
  }

  private updateHammerJuice(dt: number): void {
    // FOV 조임 스프링: x'' = −ω²x − 2ζωx' (ω = punchRecoveryLambda). 히트스톱(dt 0) 동안은 조인 채 멈춘다
    if (this.fovPunchFresh) {
      if (dt > 0) this.fovPunchFresh = false;
    } else if (this.fovSpring !== 0 || this.fovSpringVel !== 0) {
      const w = this.punchRecoveryLambda;
      const z = this.fovSpringDampingRatio;
      const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / sub;
      for (let s = 0; s < sub; s++) {
        this.fovSpringVel += (-w * w * this.fovSpring - 2 * z * w * this.fovSpringVel) * h;
        this.fovSpring += this.fovSpringVel * h;
      }
      if (Math.abs(this.fovSpring) < 1e-4 && Math.abs(this.fovSpringVel) < 1e-3) {
        this.fovSpring = 0;
        this.fovSpringVel = 0;
      }
    }
    if (Number.isFinite(this.liftAge)) {
      this.liftAge += dt;
      const t = Math.min(1, this.liftAge / this.liftDuration);
      const e = 1 - Math.pow(1 - t, 3);
      this.liftPitch = this.liftPeak * e;
      this.fovWiden = this.fovWidenTarget * e;
      // 타격 주스가 안 들어오면(허공) 백스윙 시간의 두 배쯤 뒤 서서히 놓는다
      if (this.liftAge > this.liftDuration * 2) this.liftAge = Number.POSITIVE_INFINITY;
    } else {
      this.liftPitch = dampScalar(this.liftPitch, 0, this.punchRecoveryLambda, dt);
      this.fovWiden = dampScalar(this.fovWiden, 0, this.punchRecoveryLambda, dt);
      if (Math.abs(this.fovWiden) < 1e-5) this.fovWiden = 0;
    }
    if (this.shakeRemaining > 0) {
      this.shakeRemaining = Math.max(0, this.shakeRemaining - dt);
      this.shakePhase += dt * this.shakeHz * Math.PI * 2;
      const env = this.shakeDuration > 0 ? this.shakeRemaining / this.shakeDuration : 0;
      const a = this.shakeAmp * env * env;
      this.shakePitch = Math.sin(this.shakePhase) * a;
      this.shakeYaw = Math.sin(this.shakePhase * 1.37 + 1.1) * a * 0.7;
    } else {
      this.shakePitch = 0;
      this.shakeYaw = 0;
    }
  }

  private applyRotation(): void {
    this.eyeNode.rotation.set(this.pitchRad + this.punchPitch + this.shakePitch + this.liftPitch, this.yawRad + this.shakeYaw, this.punchRoll, 'YXZ');
  }

  private clampPitch(pitch: number): number {
    return Math.max(this.minPitch, Math.min(this.maxPitch, pitch));
  }
}

function wrapAngle(a: number): number {
  const twoPi = Math.PI * 2;
  return ((((a + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
}
