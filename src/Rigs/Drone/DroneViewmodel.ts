import * as THREE from 'three';
import { dampScalar } from '../../Core/Formulas/Damping.ts';
import { HammerEasing } from '../../Core/Formulas/HarvestFormulas.ts';
import { loadChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import type { DroneRigConfig } from '../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { ProceduralPbrTextureFactory } from '../../Render/Textures/ProceduralPbrTextureFactory.ts';

export type ChiselTier = 1 | 2 | 3;
export type ArmSide = 'left' | 'right';
export type HammerSwingOutcome = 'whiff' | 'blocked' | 'crack' | 'shatter';
export type HammerArmPhase = 'idle' | 'windup' | 'strike' | 'impact' | 'recovery';

export interface ViewmodelMotion {
  /** 카메라 Yaw 회전 속도(rad/s, 왼쪽 회전이 +). */
  readonly yawRate: number;
  /** 카메라 Pitch 회전 속도(rad/s, 위로가 +). */
  readonly pitchRate: number;
  /** 카메라 기준 수평 속도 (x = 오른쪽, z = 뒤쪽), m/s. */
  readonly localVelocityX: number;
  readonly localVelocityZ: number;
  readonly maxSpeed: number;
  readonly timeSec: number;
}

/** 팔 자세 = 어깨 피벗 위치(뷰모델 카메라 공간) + 회전 + 손목 꺾임. */
export interface ArmPose {
  px: number;
  py: number;
  pz: number;
  yaw: number;
  pitch: number;
  roll: number;
  wrist: number;
}

/** 검증·디버그용 상태 요약. */
export interface ViewmodelState {
  readonly tier: ChiselTier;
  readonly leftDeployTarget: number;
  readonly rightDeployTarget: number;
  readonly leftDeploy: number;
  readonly rightDeploy: number;
  readonly heatCoilVisible: boolean;
  readonly heatCoilEmissiveHex: string;
  readonly heatCoilEmissiveIntensity: number;
  /** 오른팔 해머 단계와 자세 값 (−1 백스윙 ~ 0 대기 ~ +1 내려찍음). */
  readonly rightPhase: HammerArmPhase;
  readonly rightSwing: number;
  readonly steamPuffs: number;
  readonly reloadClacks: number;
  /** 수정사항 #2: 오른팔 현재 자세. */
  readonly rightPose: ArmPose;
  readonly trailVisible: boolean;
  /** 4단계 스윙: 오른팔 어깨 swingPitch (rad), swingPower (일반 1.0 / 막타 1.35), 대기 기준 pitch. */
  readonly rightSwingPitch: number;
  readonly rightSwingPower: number;
  readonly restPitch: number;
  /** 오른팔 칼라 배기 증기: 헤드 로컬 −X(왼쪽)·+X(오른쪽)으로 살아 있는 입자 수. */
  readonly steamJets: { readonly left: number; readonly right: number };
}

/** 대기: 화면 우하단에서 기계 전완이 비스듬히 올라와 곡괭이 헤드가 우측 하단 1/3 지점에 놓인다. 화면 중앙 시야는 가리지 않는다. 왼팔은 x·yaw·roll 대칭. */
const IDLE_POSE: ArmPose = { px: 0.68, py: -0.48, pz: -0.66, yaw: 0.58, pitch: 0.6, roll: -0.42, wrist: -0.3 };
/** 4단계 스윙 swingPitch의 기준 = 대기 자세 어깨 pitch (rad). */
const HAMMER_REST_PITCH = (): number => IDLE_POSE.pitch;
/** 히트스톱 뒤 뽑기 구간 앞부분: 바닥에 박힌 채 버티는 비율. */
const PULL_OUT_STUCK_SHARE = 0.14;
/** 수납: 화면 밖 아래로 접는다. */
const STOWED_POSE: Readonly<ArmPose> = { px: 0.52, py: -0.78, pz: -0.4, yaw: 0.8, pitch: -0.5, roll: -0.6, wrist: 0 };
/** 전완 길이: 피벗에서 −Z로 뻗고, 끝의 손목 관절에 T자 해머 헤드가 가로(로컬 Y축)로 붙는다. */
const FOREARM_LENGTH = 0.38;
/** 피스톤 연장(m): 백스윙 때 수축, 내려칠 때 폭발적으로 뻗는다. */
const PISTON_RETRACT = -0.03;
const PISTON_EXTEND = 0.06;
const HEAT_COIL_INTENSITY = 3.4;
const STEAM_PER_ARM = 32;
const TRAIL_SAMPLES = 14;

interface ArmRig {
  readonly side: ArmSide;
  readonly root: THREE.Group;
  readonly shoulder: THREE.Group;
  readonly wrist: THREE.Group;
  readonly pistonGroup: THREE.Group;
  readonly head: THREE.Group;
  readonly coil: THREE.Mesh;
  readonly glow: THREE.Mesh;
  /** 타격면 앞·뒤 가장자리 (헤드 로컬) → 트레일 리본 두 줄. */
  readonly faceEdges: readonly [THREE.Vector3, THREE.Vector3];
  readonly vents: THREE.Vector3[];
  readonly steam: THREE.Points;
  readonly steamVel: Float32Array;
  readonly steamLife: Float32Array;
  readonly trail: THREE.Mesh;
  readonly trailPoints: Float32Array;
  trailCount: number;
  trailFade: number;
  deploy: number;
  deployTarget: number;
  phase: HammerArmPhase;
  phaseTime: number;
  windupSec: number;
  strikeSec: number;
  recoverySec: number;
  outcome: HammerSwingOutcome;
  /** −1 백스윙 ~ 0 대기 ~ +1 내려찍음 */
  swing: number;
  /** 스윙 세기: 일반 1.0, 파괴 막타 1.35 (들기 높이·내리꽂기 각도·반동에 곱한다). */
  swingPower: number;
  /** 어깨 pitch (rad): HAMMER_REST_PITCH → +windup(정점) → +strike(바닥). */
  swingPitch: number;
  /** 장전 시간 중 들기가 차지하는 비율 (나머지 = 정점 멈칫). */
  riseShare: number;
  /** 정점 자세 (멈칫 동안 그대로, 내리꽂기 출발점). */
  readonly apexPose: ArmPose;
  readonly pose: ArmPose;
  /** 반동 시작 자세. */
  readonly impactPose: ArmPose;
  /** 피스톤 연장량 (m). */
  pistonExt: number;
  kick: number;
  steamDone: boolean;
  reloadDone: boolean;
  /** 재장전 '철컥' 순간 걸림 (1 → 0). */
  clack: number;
  /** 상태 LED 밝기 (0.18 재장전 중 ~ 1 장전 완료). */
  led: number;
}

/**
 * 수정사항 #2: 1인칭 일체형 중공업 유압 해머 암 (IntegratedHammerArm). 뷰모델 전용 카메라의 자식으로 붙인다.
 * - "망치인지 한눈에 아는" T자 실루엣: 우측 하단에서 비스듬히 올라오는 기계 전완 끝에 가로로 뻗은 팔각 강철 해머 헤드.
 *   ① 긁힘·그을음 무광 강철 타격면(Anvil Face) ② 뒤쪽 균형추 스파이크 + 노출된 유압 실린더 피스톤 2개
 *   ③ 측면 고압 증기 배기구 ④ 청록 #00E5FF 상태 LED (장전 완료 = 밝음, 재장전 중 = 어두움).
 * - Tier 1(Lv1~3) 오른팔 단독 / Tier 2(Lv4~6) 양팔 교대 / Tier 3(Lv7+) 타격면 테두리 붉은 열선 코일 #FF4D1A.
 * - 3D 호(Arc) 스윙: 백스윙(우측 상단으로 치켜듦, 손목 45° 젖힘, easeOutCubic)
 *   → 대각선 내려찍기(조준점 쪽 중앙 하단, pitch −75°·roll +25°, easeInExpo, 모션 트레일 리본)
 *   → 박힌 채 히트스톱 → 반동 바운스(easeOutBack) + 증기 퍼프 + 피스톤 재장전.
 * 각도·거리는 chisel_harvest.config.json의 hammerSwing에서 읽는다. 메시는 모두 절차적으로 만든다.
 */
export class DroneViewmodel {
  readonly root = new THREE.Group();

  private readonly cfg: DroneRigConfig['viewmodel'];
  private readonly timeline = loadChiselHarvestConfig().hammerTimeline;
  private readonly swingCfg = loadChiselHarvestConfig().hammerSwing;
  private readonly windupPose: ArmPose;
  private readonly strikePose: ArmPose;
  private readonly arms: Record<ArmSide, ArmRig>;
  private readonly materials: ReturnType<typeof createMaterials>;
  private readonly swayPos = new THREE.Vector3();
  private readonly swayRot = new THREE.Euler();
  private readonly tmp = new THREE.Vector3();
  private readonly invRoot = new THREE.Matrix4();
  private tier: ChiselTier = 1;
  private coilHeat = 0;
  private steamPuffs = 0;
  private reloadClacks = 0;

  constructor(config: DroneRigConfig) {
    this.cfg = config.viewmodel;
    this.root.name = 'IntegratedHammerArm';
    this.materials = createMaterials(this.swingCfg.trailColor, this.swingCfg.trailColorBack);
    const sw = this.swingCfg;
    const deg = THREE.MathUtils.degToRad;
    // 백스윙: 우측 상단(+X, +Y, +Z)으로 높게 치켜들고 손목을 뒤로 젖힌다
    this.windupPose = {
      px: IDLE_POSE.px + sw.windupRaiseMeters[0],
      py: IDLE_POSE.py + sw.windupRaiseMeters[1],
      pz: IDLE_POSE.pz + sw.windupRaiseMeters[2],
      yaw: IDLE_POSE.yaw * 0.75,
      pitch: IDLE_POSE.pitch + 0.4,
      roll: IDLE_POSE.roll - 0.22,
      wrist: IDLE_POSE.wrist + deg(sw.windupWristBackDeg),
    };
    // 내려찍기 끝: 팔이 화면을 가로질러 조준점 아래 중앙 하단에 꽂힌다 (전완 pitch + 손목 = strikePitchDeg)
    const strikePitch = deg(sw.strikePitchDeg);
    this.strikePose = {
      px: IDLE_POSE.px + sw.strikeReachMeters[0],
      py: IDLE_POSE.py + sw.strikeReachMeters[1],
      pz: IDLE_POSE.pz + sw.strikeReachMeters[2],
      yaw: IDLE_POSE.yaw + 0.2,
      pitch: strikePitch * 0.19,
      roll: deg(sw.strikeRollDeg),
      wrist: strikePitch * 0.81,
    };
    this.arms = {
      left: this.buildArm('left'),
      right: this.buildArm('right'),
    };
    this.setChiselTier(1);
    this.arms.left.deploy = this.arms.left.deployTarget;
    this.arms.right.deploy = this.arms.right.deployTarget;
    this.applyArmPose(this.arms.left);
    this.applyArmPose(this.arms.right);
  }

  get currentTier(): ChiselTier {
    return this.tier;
  }

  /** 디버그: 자세 미세 조정 (화면 확인용). 대기 자세를 바꾸면 백스윙·타격 자세도 다시 계산한다. */
  debugTuneIdlePose(patch: Partial<ArmPose>): void {
    Object.assign(IDLE_POSE, patch);
    for (const arm of Object.values(this.arms)) if (arm.phase === 'idle') copyPose(arm.pose, IDLE_POSE);
  }

  /** 디버그·검증: 대기·백스윙·타격 자세. */
  get keyPoses(): { idle: ArmPose; windup: ArmPose; strike: ArmPose } {
    return { idle: { ...IDLE_POSE }, windup: { ...this.windupPose }, strike: { ...this.strikePose } };
  }

  /**
   * Tier 1: 오른팔만 전개, 왼팔은 화면 밖 하단 수납
   * Tier 2: 양팔 전개 (교대 스윙)
   * Tier 3: 양팔 + 타격면 테두리 붉은 열선 코일 점등(#FF4D1A) + 열기 글로우
   */
  setChiselTier(tier: ChiselTier): void {
    if (tier !== 1 && tier !== 2 && tier !== 3) throw new RangeError(`해머 티어는 1~3입니다: ${String(tier)}`);
    this.tier = tier;
    this.arms.right.deployTarget = 1;
    this.arms.left.deployTarget = tier === 1 ? 0 : 1;
    const hot = tier === 3;
    for (const arm of Object.values(this.arms)) {
      arm.coil.visible = hot;
      arm.glow.visible = hot;
    }
    if (!hot) this.coilHeat = 0;
  }

  /**
   * ①②③ 시작 (도구가 부른다). 장전 시간(windupSec) 안을 ① 들기 : ② 정점 멈칫 = windupRiseSec : apexHoldSec로 나누고
   * (막타 예상이면 멈칫 apexHoldShatterSec·더 높이), ③ 내리꽂기는 strikeSec 동안 t³으로 꽂는다.
   */
  beginHammerSwing(side: ArmSide, windupSec: number, strikeSec: number, isShatterHit = false): void {
    const arm = this.arms[side];
    const sw = this.swingCfg;
    arm.phase = 'windup';
    arm.phaseTime = 0;
    arm.windupSec = windupSec;
    arm.strikeSec = strikeSec;
    arm.swingPower = isShatterHit ? sw.shatterSwingPower : 1;
    const hold = isShatterHit ? sw.apexHoldShatterSec : sw.apexHoldSec;
    arm.riseShare = sw.windupRiseSec / (sw.windupRiseSec + hold);
    arm.trailCount = 0;
    arm.trailFade = 0;
  }

  /** 스윙 정점 어깨 pitch = HAMMER_REST_PITCH + windupPitch × power. */
  private apexPitch(power: number): number {
    return HAMMER_REST_PITCH() + this.swingCfg.windupPitchRad * power;
  }

  /** 바닥에 꽂힌 어깨 pitch = HAMMER_REST_PITCH + strikePitch × power. */
  private strikePitch(power: number): number {
    return HAMMER_REST_PITCH() + this.swingCfg.strikePitchRad * power;
  }

  /** 타격 판정 순간: 헤드가 바위에 박힌 채 몸체만 짧게 튄다. 파괴 막타면 swingPower 1.35로 더 깊이·크게. */
  triggerStrikeRecoil(side: ArmSide, isShatterHit: boolean): void {
    const arm = this.arms[side];
    if (arm.deployTarget < 0.5) return; // 수납된 팔은 타격하지 않는다
    arm.swingPower = isShatterHit ? this.swingCfg.shatterSwingPower : 1;
    arm.swing = 1;
    copyPose(arm.pose, this.strikePose);
    arm.swingPitch = this.strikePitch(arm.swingPower);
    arm.pose.pitch = arm.swingPitch;
    arm.pistonExt = PISTON_EXTEND;
    arm.phase = 'impact';
    arm.kick = this.cfg.kickbackDistance * (isShatterHit ? this.cfg.shatterRecoilScale : 1);
    this.applyArmPose(arm);
    this.sampleTrail(arm);
    arm.trailFade = this.swingCfg.trailDurationSec;
  }

  /** Phase 4 시작: 반동 바운스 → 증기 분출 → 피스톤 재장전. */
  beginHammerRecovery(side: ArmSide, recoverySec: number, outcome: HammerSwingOutcome): void {
    const arm = this.arms[side];
    arm.phase = 'recovery';
    arm.phaseTime = 0;
    arm.recoverySec = Math.max(1e-3, recoverySec);
    arm.outcome = outcome;
    arm.steamDone = false;
    arm.reloadDone = false;
    copyPose(arm.impactPose, arm.pose);
    if (arm.trailFade <= 0 && arm.trailCount >= 2) arm.trailFade = this.swingCfg.trailDurationSec;
  }

  update(dt: number, motion: ViewmodelMotion): void {
    const cfg = this.cfg;
    // 1) 관성(Sway): 회전·이동과 반대 방향으로 밀린 목표치를 swayDampingLambda로 따라간다
    const ref = cfg.swayReferenceTurnRateRadPerSec;
    const turnX = Math.tanh(motion.yawRate / ref);
    const turnY = Math.tanh(motion.pitchRate / ref);
    const moveX = motion.maxSpeed > 0 ? clampUnit(motion.localVelocityX / motion.maxSpeed) : 0;
    const moveZ = motion.maxSpeed > 0 ? clampUnit(motion.localVelocityZ / motion.maxSpeed) : 0;
    const L = cfg.swayDampingLambda;
    this.swayPos.set(
      dampScalar(this.swayPos.x, clampUnit(turnX - moveX) * cfg.swayPosAmount, L, dt),
      dampScalar(this.swayPos.y, clampUnit(-turnY - Math.abs(moveX) * 0.3) * cfg.swayPosAmount, L, dt),
      dampScalar(this.swayPos.z, clampUnit(-moveZ) * cfg.swayPosAmount, L, dt),
    );
    this.swayRot.set(
      dampScalar(this.swayRot.x, -turnY * cfg.swayRotAmount, L, dt),
      dampScalar(this.swayRot.y, -turnX * cfg.swayRotAmount, L, dt),
      dampScalar(this.swayRot.z, -moveX * cfg.swayRotAmount * 0.5, L, dt),
    );
    this.root.position.copy(this.swayPos);
    this.root.rotation.copy(this.swayRot);

    // 2) 티어 전개·수납 + 4단계 스윙 + 증기 + 트레일 + LED
    for (const arm of Object.values(this.arms)) {
      arm.deploy = dampScalar(arm.deploy, arm.deployTarget, cfg.tierBlendLambda, dt);
      arm.kick = dampScalar(arm.kick, 0, cfg.recoilRecoveryLambda, dt);
      arm.clack = dampScalar(arm.clack, 0, 30, dt);
      this.advanceSwing(arm, dt);
      this.applyArmPose(arm);
      this.updateSteam(arm, dt);
      this.updateTrail(arm, dt);
      const ledTarget = arm.phase === 'recovery' && !arm.reloadDone ? 0.18 : 1;
      arm.led = dampScalar(arm.led, ledTarget, arm.reloadDone ? 14 : 30, dt);
    }
    const r = this.arms.right;
    this.materials.led.emissiveIntensity = VolcanicPaletteTokens.RestorationCyan.pbr.defaultEmissiveIntensity * (0.25 + 0.75 * r.led + r.clack * 1.4);

    // 3) Tier 3 열선 코일 예열
    this.coilHeat = dampScalar(this.coilHeat, this.tier === 3 ? 1 : 0, cfg.tierBlendLambda * 0.5, dt);
    const flicker = 0.85 + 0.15 * Math.sin(motion.timeSec * 23.0) * Math.sin(motion.timeSec * 7.3);
    this.materials.coil.emissiveIntensity = HEAT_COIL_INTENSITY * this.coilHeat * flicker;
    this.materials.glow.opacity = 0.5 * this.coilHeat * flicker;
  }

  getState(): ViewmodelState {
    return {
      tier: this.tier,
      leftDeployTarget: this.arms.left.deployTarget,
      rightDeployTarget: this.arms.right.deployTarget,
      leftDeploy: this.arms.left.deploy,
      rightDeploy: this.arms.right.deploy,
      heatCoilVisible: this.arms.right.coil.visible && this.arms.left.coil.visible,
      heatCoilEmissiveHex: `#${this.materials.coil.emissive.getHexString().toUpperCase()}`,
      heatCoilEmissiveIntensity: this.materials.coil.emissiveIntensity,
      rightPhase: this.arms.right.phase,
      rightSwing: this.arms.right.swing,
      steamPuffs: this.steamPuffs,
      reloadClacks: this.reloadClacks,
      rightPose: { ...this.arms.right.pose },
      trailVisible: this.arms.right.trail.visible,
      rightSwingPitch: this.arms.right.swingPitch,
      rightSwingPower: this.arms.right.swingPower,
      restPitch: HAMMER_REST_PITCH(),
      steamJets: this.steamJetCounts(this.arms.right),
    };
  }

  private steamJetCounts(arm: ArmRig): { left: number; right: number } {
    const pos = arm.steam.geometry.getAttribute('position') as THREE.BufferAttribute;
    let left = 0;
    let right = 0;
    for (let i = 0; i < STEAM_PER_ARM; i++) {
      if (arm.steamLife[i] <= 0) continue;
      if (pos.getX(i) < 0) left++;
      else right++;
    }
    return { left, right };
  }

  /** 팔 위치를 디버그·검증에서 읽기 위한 접근자. */
  getArmObject(side: ArmSide): THREE.Object3D {
    return this.arms[side].root;
  }

  dispose(): void {
    this.root.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) object.geometry.dispose();
    });
    for (const material of Object.values(this.materials)) material.dispose();
    this.root.removeFromParent();
  }

  // ───────────── 내부 ─────────────

  private advanceSwing(arm: ArmRig, dt: number): void {
    arm.phaseTime += dt;
    if (arm.phase === 'windup') {
      const t = arm.phaseTime / Math.max(1e-4, arm.windupSec);
      const p = arm.swingPower;
      const rise = Math.min(1, t / Math.max(1e-4, arm.riseShare));
      // ① Wind-up: 우측 상단으로 치켜들며 손목을 젖힌다. swingPitch REST → REST + 0.55·power (easeOutCubic)
      const e = HammerEasing.easeOutCubic(rise);
      arm.swing = -e;
      lerpPose(arm.pose, IDLE_POSE, this.windupPose, e);
      // 막타는 더 높이: 들어 올리는 오프셋도 power만큼
      arm.pose.py += (p - 1) * 0.06 * e;
      arm.pose.wrist += (p - 1) * 0.35 * e;
      arm.swingPitch = HAMMER_REST_PITCH() + (this.apexPitch(p) - HAMMER_REST_PITCH()) * e;
      arm.pose.pitch = arm.swingPitch;
      arm.pistonExt = PISTON_RETRACT * e;
      if (rise >= 1) {
        // ② Apex Hold: 정점에서 뜸 — 아주 미세하게 더 젖혀지며 힘을 모은다
        const hold = (t - arm.riseShare) / Math.max(1e-4, 1 - arm.riseShare);
        arm.pose.pitch += 0.025 * p * Math.sin(Math.min(1, hold) * Math.PI * 0.5);
        arm.swing = -1;
      }
      copyPose(arm.apexPose, arm.pose);
      if (t >= 1) {
        arm.phase = 'strike';
        arm.phaseTime -= arm.windupSec;
      }
    }
    if (arm.phase === 'strike') {
      // ③ Fast Arc Downswing: t³으로 바닥까지 강하게. swingPitch 정점 → REST − 0.88·power. 판정 순간 도구가 triggerStrikeRecoil로 고정한다
      const e = HammerEasing.easeInCubic(Math.min(1, arm.phaseTime / Math.max(1e-4, arm.strikeSec)));
      arm.swing = -1 + 2 * e;
      lerpPose(arm.pose, arm.apexPose, this.strikePose, e);
      arm.swingPitch = arm.apexPose.pitch + (this.strikePitch(arm.swingPower) - arm.apexPose.pitch) * e;
      arm.pose.pitch = arm.swingPitch;
      arm.pistonExt = PISTON_RETRACT + (PISTON_EXTEND - PISTON_RETRACT) * e;
      this.applyArmPose(arm);
      this.sampleTrail(arm);
    }
    if (arm.phase === 'recovery') {
      const tl = this.timeline;
      const r = arm.phaseTime / arm.recoverySec;
      // ④ Hitstop Lock + Heavy Pull-out: 히트스톱 동안은 시뮬레이션 dt가 0이라 바닥에 박힌 채 멈춰 있고,
      //    이어서 pullOutSec(재장전보다 길면 재장전 안으로) 동안 잠깐 버티다가 묵직하게 뽑혀 대기 자세로 (easeInOut → easeOutBack)
      const pullSec = Math.min(this.swingCfg.pullOutSec, arm.recoverySec);
      const pr = Math.min(1, arm.phaseTime / Math.max(1e-4, pullSec));
      const q = Math.max(0, (pr - PULL_OUT_STUCK_SHARE) / (1 - PULL_OUT_STUCK_SHARE));
      const k = pr <= PULL_OUT_STUCK_SHARE ? 0 : HammerEasing.easeOutBack(HammerEasing.easeInOutCubic(q), 1.4 * arm.swingPower);
      lerpPose(arm.pose, arm.impactPose, IDLE_POSE, k);
      // 박힌 채 버티는 동안 미세한 떨림, 뽑히는 순간 살짝 들림
      const strain = pr <= PULL_OUT_STUCK_SHARE ? Math.sin(arm.phaseTime * 140) * 0.004 * arm.swingPower : 0;
      const lift = Math.sin(Math.min(1, q * 1.6) * Math.PI) * this.swingCfg.reboundLiftMeters * arm.swingPower;
      arm.pose.py += lift + strain;
      arm.pose.pitch += lift * 2.2;
      arm.swingPitch = arm.pose.pitch;
      arm.swing = 1 - k;
      const rebound = Math.min(1, r / tl.reboundShare);
      arm.pistonExt = PISTON_EXTEND * (1 - HammerEasing.easeOutCubic(rebound));
      if (!arm.steamDone && r >= tl.steamVentShare) {
        arm.steamDone = true;
        if (arm.outcome !== 'whiff') this.puffSteam(arm, arm.outcome === 'shatter' ? 1.5 : 1);
      }
      if (!arm.reloadDone && r >= tl.reloadShare) {
        arm.reloadDone = true;
        arm.clack = 1;
        this.reloadClacks++;
      }
      if (r >= 1) {
        arm.phase = 'idle';
        arm.swing = 0;
        arm.pistonExt = 0;
        arm.swingPower = 1;
        copyPose(arm.pose, IDLE_POSE);
        arm.swingPitch = HAMMER_REST_PITCH();
      }
    }
  }

  private applyArmPose(arm: ArmRig): void {
    const sign = arm.side === 'left' ? -1 : 1;
    const stow = 1 - arm.deploy;
    const p = arm.pose;
    const S = STOWED_POSE;
    const mixv = (a: number, b: number) => a + (b - a) * stow;
    arm.root.position.set(sign * mixv(p.px, S.px), mixv(p.py, S.py) - arm.kick * 0.5, mixv(p.pz, S.pz) + arm.kick);
    arm.shoulder.rotation.set(mixv(p.pitch, S.pitch), sign * mixv(p.yaw, S.yaw), sign * mixv(p.roll, S.roll), 'YXZ');
    arm.wrist.rotation.x = mixv(p.wrist, S.wrist);
    arm.root.visible = arm.deploy > 0.02 || arm.deployTarget > 0;
    // 재장전 '철컥': 피스톤(헤드 조립체)이 순간 뒤로 걸렸다 돌아온다
    arm.pistonGroup.position.z = -arm.pistonExt + arm.clack * 0.018;
  }

  /** 내려찍는 동안 타격면 가장자리 두 점을 뷰모델 루트 기준으로 기록 (트레일 리본). */
  private sampleTrail(arm: ArmRig): void {
    this.root.updateMatrixWorld(true);
    this.invRoot.copy(this.root.matrixWorld).invert();
    const n = Math.min(arm.trailCount, TRAIL_SAMPLES - 1);
    for (let i = n; i > 0; i--) {
      for (let k = 0; k < 6; k++) arm.trailPoints[i * 6 + k] = arm.trailPoints[(i - 1) * 6 + k];
    }
    for (let e = 0; e < 2; e++) {
      this.tmp.copy(arm.faceEdges[e]);
      arm.head.localToWorld(this.tmp).applyMatrix4(this.invRoot);
      arm.trailPoints[e * 3] = this.tmp.x;
      arm.trailPoints[e * 3 + 1] = this.tmp.y;
      arm.trailPoints[e * 3 + 2] = this.tmp.z;
    }
    arm.trailCount = Math.min(TRAIL_SAMPLES, arm.trailCount + 1);
  }

  private updateTrail(arm: ArmRig, dt: number): void {
    const visible = arm.trailCount >= 2 && (arm.phase === 'strike' || arm.trailFade > 0);
    arm.trail.visible = visible;
    if (!visible) return;
    if (arm.phase !== 'strike') arm.trailFade = Math.max(0, arm.trailFade - dt);
    const fade = arm.phase === 'strike' ? 1 : arm.trailFade / Math.max(1e-4, this.swingCfg.trailDurationSec);
    const pos = arm.trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    const alpha = arm.trail.geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    for (let i = 0; i < TRAIL_SAMPLES; i++) {
      const j = Math.min(i, arm.trailCount - 1);
      const along = 1 - j / Math.max(1, arm.trailCount - 1);
      for (let e = 0; e < 2; e++) {
        const v = i * 2 + e;
        pos.setXYZ(v, arm.trailPoints[j * 6 + e * 3], arm.trailPoints[j * 6 + e * 3 + 1], arm.trailPoints[j * 6 + e * 3 + 2]);
        alpha.setX(v, along * along * fade * (e === 0 ? 1 : 0.8));
      }
    }
    pos.needsUpdate = true;
    alpha.needsUpdate = true;
  }

  /**
   * 타격 직후 고압 배기: 해머 목 주황 공압 칼라 양옆 노즐(헤드 로컬 ±X)에서 하얀 증기가 좌우로 '치익' 뿜어진다 (Tier 1~3 공통).
   * 처음엔 빠르게 쏘아지고 공기 저항으로 금방 느려지며 퍼진다.
   */
  private puffSteam(arm: ArmRig, scale: number): void {
    this.steamPuffs++;
    const pos = arm.steam.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < STEAM_PER_ARM; i++) {
      const vent = arm.vents[i % arm.vents.length];
      const side = Math.sign(vent.x) || 1;
      const u = fract(Math.sin((i + 1) * 91.7 + this.steamPuffs * 13.1) * 43758.5);
      const w = fract(u * 7.31 + 0.17);
      const v2 = fract(w * 3.77 + 0.41);
      pos.setXYZ(i, vent.x + side * u * 0.01, vent.y + (w - 0.5) * 0.01, vent.z + (v2 - 0.5) * 0.01);
      arm.steamVel[i * 3] = side * (0.75 + u * 0.75) * scale;
      arm.steamVel[i * 3 + 1] = (w - 0.35) * 0.32 * scale;
      arm.steamVel[i * 3 + 2] = (v2 - 0.5) * 0.3;
      arm.steamLife[i] = 0.32 + u * 0.3;
    }
    pos.needsUpdate = true;
  }

  private updateSteam(arm: ArmRig, dt: number): void {
    const pos = arm.steam.geometry.getAttribute('position') as THREE.BufferAttribute;
    const life = arm.steam.geometry.getAttribute('aLife') as THREE.BufferAttribute;
    let any = false;
    for (let i = 0; i < STEAM_PER_ARM; i++) {
      if (arm.steamLife[i] <= 0) {
        life.setX(i, 0);
        continue;
      }
      any = true;
      arm.steamLife[i] = Math.max(0, arm.steamLife[i] - dt);
      const k = Math.exp(-5.5 * dt);
      arm.steamVel[i * 3] *= k;
      arm.steamVel[i * 3 + 1] *= k;
      arm.steamVel[i * 3 + 2] *= k;
      pos.setXYZ(i, pos.getX(i) + arm.steamVel[i * 3] * dt, pos.getY(i) + arm.steamVel[i * 3 + 1] * dt, pos.getZ(i) + arm.steamVel[i * 3 + 2] * dt);
      life.setX(i, arm.steamLife[i]);
    }
    pos.needsUpdate = true;
    life.needsUpdate = true;
    arm.steam.visible = any;
  }

  private buildArm(side: ArmSide): ArmRig {
    const m = this.materials;
    const sign = side === 'left' ? -1 : 1;
    const root = new THREE.Group();
    root.name = side === 'left' ? 'LeftHammerArm' : 'RightHammerArm';
    const shoulder = new THREE.Group();
    shoulder.name = 'Shoulder';
    root.add(shoulder);
    const L = FOREARM_LENGTH;

    // ── 팔꿈치 유압 블록 (화면 가장자리에서 들어온다) ──
    const elbow = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.11, 16), m.steelDark);
    elbow.rotation.z = Math.PI / 2;
    elbow.position.set(0, 0, 0.04);
    const elbowCap = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.122, 16), m.yellow);
    elbowCap.rotation.z = Math.PI / 2;
    elbowCap.position.copy(elbow.position);
    shoulder.add(elbow, elbowCap);

    // ── 전완 = 굵은 기계 팔뚝(16각 매끈) + 브러시드 장갑판 + 주황 경고 띠 ──
    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.056, L * 0.82, 16), m.gunmetal);
    forearm.rotation.x = Math.PI / 2;
    forearm.position.set(0, 0, -L * 0.41);
    shoulder.add(forearm);
    const armor = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.02, L * 0.5), m.armor);
    armor.position.set(0, 0.05, -L * 0.36);
    shoulder.add(armor);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.059, 0.059, 0.026, 16), m.yellow);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0, -L * 0.12);
    shoulder.add(band);
    // 청록 상태 LED 줄 (전완 안쪽 측면 — 플레이어 쪽에서 보인다)
    for (let i = 0; i < 4; i++) {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.01, 0.018), m.led);
      led.position.set(-sign * 0.052, 0.018, -L * 0.24 - i * 0.03);
      shoulder.add(led);
    }
    // 유압 호스 (팔꿈치 → 손목)
    for (const off of [-0.034, 0.034]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(off, -0.05, 0.03),
        new THREE.Vector3(off * 1.5, -0.066, -L * 0.4),
        new THREE.Vector3(off * 1.2, -0.05, -L * 0.88),
      ]);
      shoulder.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.0075, 8, false), m.rubber));
    }

    // ── 손목 관절 (전완 끝) → 피스톤 조립체 → T자 해머 헤드 ──
    const wrist = new THREE.Group();
    wrist.name = 'Wrist';
    wrist.position.set(0, 0, -L);
    shoulder.add(wrist);
    const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.1, 16), m.steelDark);
    knuckle.rotation.z = Math.PI / 2;
    wrist.add(knuckle);

    const pistonGroup = new THREE.Group();
    pistonGroup.name = 'HydraulicPiston';
    wrist.add(pistonGroup);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.07, 16), m.chrome);
    neck.rotation.x = Math.PI / 2;
    neck.position.set(0, 0, -0.04);
    pistonGroup.add(neck);
    // 해머 목 주황 공압 칼라 + 양옆 배기 노즐 (타격 직후 하얀 고압 증기가 좌우로 뿜어진다)
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.034, 16), m.collar);
    collar.name = 'PneumaticCollar';
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0, -0.05);
    pistonGroup.add(collar);
    for (const sx of [-1, 1]) {
      const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.018, 0.02), m.steelDark);
      nozzle.position.set(sx * 0.05, 0, -0.05);
      pistonGroup.add(nozzle);
    }

    const head = new THREE.Group();
    head.name = 'HammerHead'; // 검증기 호환 이름 유지 (실제 형상은 SF 중공업 유압 곡괭이)
    head.position.set(0, 0, -0.09);
    pistonGroup.add(head);

    // ── 곡괭이 중앙 강화 소켓(Eye Socket) + 좌우 보강 볼트 ──
    const socket = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.092, 0.072), m.steelDark);
    socket.name = 'PickaxeSocket';
    head.add(socket);
    const socketAccent = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.032, 0.078), m.collar);
    socketAccent.position.set(0, 0, 0.004);
    head.add(socketAccent);
    // 관통 크롬 보강 볼트 (소켓 좌우로 돌출되어 강철 대비를 만든다)
    const socketBolt = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.084, 12), m.chrome);
    socketBolt.rotation.z = Math.PI / 2;
    socketBolt.position.set(0, 0, 0.006);
    head.add(socketBolt);

    // ── ① 앞쪽 곡괭이 뾰족날 (-Y 방향, 손잡이(+Z) 쪽으로 완만하게 굽으며 날카롭게 좁아지는 경화강 피크) ──
    const pickUpper = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.095, 0.044), m.headSteel);
    pickUpper.position.set(0, -0.088, 0.01);
    pickUpper.rotation.x = -0.16;
    const pickMid = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.095, 0.032), m.headSteel);
    pickMid.position.set(0, -0.172, 0.032);
    pickMid.rotation.x = -0.32;
    const pickTip = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.115, 6), m.faceSteel);
    pickTip.name = 'PickSpikeTip';
    pickTip.rotation.z = Math.PI; // -Y로 뾰족하게
    pickTip.rotation.y = Math.PI / 4;
    pickTip.rotation.x = -0.44;
    pickTip.position.set(0, -0.252, 0.068);
    // 뾰족날 등줄기 크롬 보강 리브 + 날 끝 하이라이트 (곡괭이 특유의 날선 실루엣 강조)
    const pickSpine = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.15, 0.018), m.chrome);
    pickSpine.position.set(0, -0.132, 0.002);
    pickSpine.rotation.x = -0.24;
    const adzeSpine = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.115, 0.015), m.chrome);
    adzeSpine.position.set(0, 0.118, 0.004);
    adzeSpine.rotation.x = 0.26;
    head.add(pickUpper, pickMid, pickTip, pickSpine, adzeSpine);

    // ── ② 뒤쪽 납작 정날/균형 날 (+Y 방향, 손잡이(+Z) 쪽으로 완만하게 굽은 양날 실루엣) ──
    const adzeBase = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.075, 0.036), m.headSteel);
    adzeBase.position.set(0, 0.078, 0.01);
    adzeBase.rotation.x = 0.18;
    const adzeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.082, 0.014), m.faceSteel);
    adzeBlade.name = 'PickAdzeBlade';
    adzeBlade.position.set(0, 0.146, 0.03);
    adzeBlade.rotation.x = 0.34;
    head.add(adzeBase, adzeBlade);

    // ── ③ 노출된 유압 실린더 2개: 전완 옆 배럴 + 헤드를 잡는 크롬 로드 ──
    for (const sy of [-1, 1]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.15, 10), m.gunmetal);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(sign * 0.048, sy * 0.03, -L + 0.1);
      shoulder.add(barrel);
      const rodCurve = new THREE.LineCurve3(new THREE.Vector3(sign * 0.048, sy * 0.03, 0.05), new THREE.Vector3(sign * 0.042, sy * 0.038, -0.07));
      const rod = new THREE.Mesh(new THREE.TubeGeometry(rodCurve, 1, 0.0085, 8, false), m.chrome);
      pistonGroup.add(rod);
      const clevis = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.022, 0.024), m.steelDark);
      clevis.position.set(sign * 0.042, sy * 0.038, -0.075);
      pistonGroup.add(clevis);
    }
    // ── ④ 측면 고압 증기 배기구 (소켓 +X 측면) ──
    const ventX = 0.042;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.056, 0.054), m.steelDark);
    housing.position.set(ventX, 0.01, 0);
    head.add(housing);
    for (let k = 0; k < 3; k++) {
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.006, 0.04), m.ventDark);
      slit.position.set(ventX + 0.01, -0.006 + k * 0.016, 0);
      head.add(slit);
    }
    // ── ⑤ 청록 상태 LED (소켓 뒷면 표시창) ──
    const ledHead = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.044, 0.008), m.led);
    ledHead.position.set(-0.014, 0.01, 0.038);
    head.add(ledHead);
    // ── Tier 3 열선 코일: 뾰족날 목과 날 끝을 따라 빛나는 고열 코일 + 글로우 ──
    const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.026, 0.16, 8, 1, true), m.coil);
    coil.name = 'HeatCoil';
    coil.position.set(0, -0.175, 0.034);
    coil.rotation.x = -0.34;
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), m.glow);
    glow.position.set(0, -0.22, 0.056);
    glow.scale.set(0.65, 1.5, 0.75);
    head.add(coil, glow);

    // 증기 파티클 (헤드 자식: 스윙을 따라간다)
    // 증기는 헤드 자식이라 칼라 노즐 위치를 헤드 로컬로 (칼라는 피스톤 z −0.05, 헤드는 −0.09 → 헤드 로컬 z +0.04)
    const vents = [new THREE.Vector3(0.058, 0, 0.04), new THREE.Vector3(-0.058, 0, 0.04)];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STEAM_PER_ARM * 3), 3));
    geometry.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(STEAM_PER_ARM), 1));
    const steam = new THREE.Points(geometry, m.steam);
    steam.frustumCulled = false;
    steam.visible = false;
    head.add(steam);

    // 모션 트레일 리본 (뷰모델 루트 기준 좌표)
    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 2 * 3), 3));
    trailGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(TRAIL_SAMPLES * 2), 1));
    // 앞 가장자리 0 (주황) ~ 뒤 가장자리 1 (하늘색)
    const sides = new Float32Array(TRAIL_SAMPLES * 2);
    for (let i = 0; i < TRAIL_SAMPLES; i++) sides[i * 2 + 1] = 1;
    trailGeometry.setAttribute('aSide', new THREE.BufferAttribute(sides, 1));
    const idx: number[] = [];
    for (let i = 0; i < TRAIL_SAMPLES - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    trailGeometry.setIndex(idx);
    const trail = new THREE.Mesh(trailGeometry, m.trail);
    trail.name = side === 'left' ? 'LeftSwingTrail' : 'RightSwingTrail';
    trail.frustumCulled = false;
    trail.visible = false;
    this.root.add(trail);

    this.root.add(root);
    return {
      side,
      root,
      shoulder,
      wrist,
      pistonGroup,
      head,
      coil,
      glow,
      faceEdges: [new THREE.Vector3(0, -0.30, 0.085), new THREE.Vector3(0, -0.17, 0.025)],
      vents,
      steam,
      steamVel: new Float32Array(STEAM_PER_ARM * 3),
      steamLife: new Float32Array(STEAM_PER_ARM),
      trail,
      trailPoints: new Float32Array(TRAIL_SAMPLES * 6),
      trailCount: 0,
      trailFade: 0,
      deploy: 0,
      deployTarget: 0,
      phase: 'idle',
      phaseTime: 0,
      windupSec: this.timeline.windupMaxSec,
      strikeSec: this.timeline.strikeSec,
      recoverySec: 1,
      outcome: 'whiff',
      swing: 0,
      swingPower: 1,
      swingPitch: IDLE_POSE.pitch,
      riseShare: 0.76,
      apexPose: { ...IDLE_POSE },
      pose: { ...IDLE_POSE },
      impactPose: { ...IDLE_POSE },
      pistonExt: 0,
      kick: 0,
      steamDone: true,
      reloadDone: true,
      clack: 0,
      led: 1,
    };
  }
}

function copyPose(out: ArmPose, src: Readonly<ArmPose>): void {
  out.px = src.px;
  out.py = src.py;
  out.pz = src.pz;
  out.yaw = src.yaw;
  out.pitch = src.pitch;
  out.roll = src.roll;
  out.wrist = src.wrist;
}

function lerpPose(out: ArmPose, a: Readonly<ArmPose>, b: Readonly<ArmPose>, t: number): void {
  out.px = a.px + (b.px - a.px) * t;
  out.py = a.py + (b.py - a.py) * t;
  out.pz = a.pz + (b.pz - a.pz) * t;
  out.yaw = a.yaw + (b.yaw - a.yaw) * t;
  out.pitch = a.pitch + (b.pitch - a.pitch) * t;
  out.roll = a.roll + (b.roll - a.roll) * t;
  out.wrist = a.wrist + (b.wrist - a.wrist) * t;
}

function createMaterials(trailColor: string, trailColorBack: string) {
  const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;
  const heat = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
  // 풍화 금속 PBR 텍스처 (패널 이음새·긁힘·그을음). DataTexture라 검증 환경(Node)에서도 만들 수 있다.
  // roughMul·metalMul로 재질별 러프니스·금속성 배율을 조절해 무광 바디 ↔ 경화강 날 ↔ 크롬의 대비를 만든다.
  const metal = (o: THREE.MeshStandardMaterialParameters, normal: number, roughMul = 1, metalMul = 1) => {
    const mat = ProceduralPbrTextureFactory.apply(new THREE.MeshStandardMaterial(o), 'metal', normal);
    mat.roughness = roughMul;
    mat.metalness = metalMul;
    return mat;
  };
  // 알베도는 단색으로 두고 노멀 디테일만 얹는 금속 (경화강 날·크롬처럼 밝고 깨끗한 표면용)
  const metalNormals = (o: THREE.MeshStandardMaterialParameters, normal: number) => {
    const mat = new THREE.MeshStandardMaterial(o);
    mat.normalMap = ProceduralPbrTextureFactory.get('metal').normalMap;
    mat.normalScale.set(normal, normal);
    return mat;
  };
  return {
    // 무광 다크 메탈 바디 (짙은 건메탈 + 미세 긁힘 결, 높은 러프니스)
    gunmetal: metal({ color: '#7C8894', flatShading: false, envMapIntensity: 0.85, name: 'VM_Gunmetal' }, 0.6, 1.55, 0.8),
    // 브러시드 티타늄 장갑판 (바디보다 밝고 매끄럽게 반사)
    armor: metalNormals({ color: '#AEB9C5', metalness: 0.88, roughness: 0.36, envMapIntensity: 1.05, name: 'VM_Armor' }, 0.45),
    // 스틸 다크 (소켓·관절·노즐 — 바디보다 한 톤 밝아 디테일이 읽힌다)
    steelDark: metal({ color: '#909CA8', flatShading: false, name: 'VM_SteelDark' }, 0.55, 1.15, 0.95),
    // 경화강 블루스틸 피크 몸체 (푸른 강철 광택, 바디보다 매끄럽고 금속감 높음)
    headSteel: metal({ color: '#9FB4C9', envMapIntensity: 1.1, name: 'VM_HeadSteel' }, 0.75, 0.72, 1.0),
    // 폴리싱 경화강 피크날·정날 (밝은 은백 강철, 낮은 러프니스)
    faceSteel: metalNormals({ color: '#E4ECF4', metalness: 0.96, roughness: 0.17, envMapIntensity: 1.25, name: 'VM_FaceSteel' }, 0.7),
    // 크롬 리브·유압 로드 (거의 거울 반사)
    chrome: metalNormals({ color: '#F4F8FC', metalness: 1.0, roughness: 0.06, envMapIntensity: 1.3, name: 'VM_Chrome' }, 0.35),
    ventDark: new THREE.MeshStandardMaterial({ color: '#1B2026', metalness: 0.2, roughness: 0.86, name: 'VM_VentDark' }),
    rubber: new THREE.MeshStandardMaterial({ color: '#242A31', metalness: 0.05, roughness: 0.82, name: 'VM_Rubber' }),
    // 주황 위험 도색 (금속 위 산업용 도료 — 은은한 광택)
    collar: metalNormals({ color: '#F26430', metalness: 0.2, roughness: 0.4, name: 'VM_PneumaticCollar' }, 0.25),
    yellow: metalNormals({ color: '#F26430', metalness: 0.18, roughness: 0.44, name: 'VM_IndustrialYellow' }, 0.25),
    led: new THREE.MeshStandardMaterial({
      color: cyan,
      emissive: cyan,
      emissiveIntensity: VolcanicPaletteTokens.RestorationCyan.pbr.defaultEmissiveIntensity,
      metalness: 0,
      roughness: 0.4,
      name: 'VM_CyanLed',
    }),
    coil: new THREE.MeshStandardMaterial({ color: heat, emissive: heat, emissiveIntensity: 0, metalness: 0.3, roughness: 0.5, name: 'VM_HeatCoil' }),
    glow: new THREE.MeshBasicMaterial({ color: heat, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, name: 'VM_HeatGlow' }),
    trail: new THREE.ShaderMaterial({
      name: 'VM_SwingTrail',
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(trailColor) }, uColorBack: { value: new THREE.Color(trailColorBack) } },
      vertexShader: /* glsl */ `
        attribute float aAlpha;
        attribute float aSide;
        varying float vAlpha;
        varying float vSide;
        void main() {
          vAlpha = aAlpha;
          vSide = aSide;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec3 uColorBack;
        varying float vAlpha;
        varying float vSide;
        void main() {
          if (vAlpha < 0.01) discard;
          // 앞(주황) → 뒤(하늘색) 반투명 리본, 가운데가 가장 밝게
          vec3 col = mix(uColor, uColorBack, smoothstep(0.15, 0.85, vSide));
          float core = 1.0 - 0.45 * abs(vSide - 0.5) * 2.0;
          gl_FragColor = vec4(col * vAlpha * 0.85 * core, vAlpha * 0.55);
        }`,
    }),
    steam: new THREE.ShaderMaterial({
      name: 'VM_Steam',
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color('#F2F4F6') } },
      vertexShader: /* glsl */ `
        attribute float aLife;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float age = clamp(1.0 - aLife / 0.75, 0.0, 1.0);
          gl_PointSize = (16.0 + age * 56.0) * (0.45 / max(0.08, -mv.z));
          vAlpha = step(0.001, aLife) * (1.0 - age) * 0.8;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.05, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
    }),
  };
}

function clampUnit(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

function fract(v: number): number {
  return v - Math.floor(v);
}
