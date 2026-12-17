import * as THREE from 'three';
import { dampScalar } from '../../Core/Formulas/Damping.ts';
import { HammerEasing } from '../../Core/Formulas/HarvestFormulas.ts';
import { loadChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import type { DroneRigConfig } from '../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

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
  /** 대규모 개편: 오른팔 해머 단계와 자세 값 (−1 장전 ~ 0 대기 ~ +1 내려침). */
  readonly rightPhase: HammerArmPhase;
  readonly rightSwing: number;
  readonly steamPuffs: number;
  readonly reloadClacks: number;
}

/** 팔 기준 배치 (화면 오른쪽 아래). 왼팔은 x 대칭. */
const ARM_BASE = { x: 0.27, y: -0.25, z: -0.36 } as const;
/** 수납 자세: 아래로 내리고 앞쪽을 숙여 화면 밖으로 접는다. */
const STOWED_OFFSET = { y: -0.24, z: 0.1, pitch: -1.05 } as const;
/** 자세 값 → 어깨 Pitch (rad): 장전은 뒤·위로(+), 내려침은 앞·아래로(−). */
const WINDUP_PITCH = 0.42;
const STRIKE_PITCH = -0.95;
/** 피스톤 연장(m): 장전 시 수축, 내려칠 때 폭발적으로 뻗는다. */
const PISTON_RETRACT = -0.035;
const PISTON_EXTEND = 0.075;
const HEAT_COIL_INTENSITY = 3.2;
const STEAM_PER_ARM = 22;

interface ArmRig {
  readonly side: ArmSide;
  readonly root: THREE.Group;
  readonly shoulder: THREE.Group;
  readonly pistonGroup: THREE.Group;
  readonly coil: THREE.Mesh;
  readonly glow: THREE.Mesh;
  readonly vents: THREE.Vector3[];
  readonly steam: THREE.Points;
  readonly steamVel: Float32Array;
  readonly steamLife: Float32Array;
  deploy: number;
  deployTarget: number;
  phase: HammerArmPhase;
  phaseTime: number;
  windupSec: number;
  strikeSec: number;
  recoverySec: number;
  outcome: HammerSwingOutcome;
  /** −1 장전 ~ 0 대기 ~ +1 내려침 */
  swing: number;
  /** 피스톤 연장량 (m). */
  pistonExt: number;
  kick: number;
  steamDone: boolean;
  reloadDone: boolean;
  /** 재장전 '철컥' 순간 걸림 (1 → 0). */
  clack: number;
}

/**
 * 대규모 개편: 1인칭 오른팔 일체형 유압 해머 암 (IntegratedHammerArm). 뷰모델 전용 카메라의 자식으로 붙인다.
 * - 손으로 자루를 쥐는 망치가 아니라, 전완부 자체가 굵은 8각 유압 피스톤이고 끝에 8각 해머 헤드가 달린 기계 팔.
 * - 헤드 측면 증기 배출구: 재장전(Phase D) 때 하얀 증기 '치익', 이어서 피스톤 '철컥'.
 * - Tier 1(Lv1~3) 오른팔 단독 / Tier 2(Lv4~6) 양팔 교대 / Tier 3(Lv7+) 해머 면 붉은 열선 코일 #FF4D1A.
 * - 비대칭 4단계 자세: A 장전 easeOutCubic → B 스매시 easeInExpo → (히트스톱 동안 정지) → D 반동 easeOutBack → 증기 → 재장전.
 * 클래스 이름은 Step 2~8 연결을 위해 그대로 둔다. 모든 메시는 절차적으로 만든다.
 */
export class DroneViewmodel {
  readonly root = new THREE.Group();

  private readonly cfg: DroneRigConfig['viewmodel'];
  private readonly timeline = loadChiselHarvestConfig().hammerTimeline;
  private readonly arms: Record<ArmSide, ArmRig>;
  private readonly materials: ReturnType<typeof createMaterials>;
  private readonly swayPos = new THREE.Vector3();
  private readonly swayRot = new THREE.Euler();
  private tier: ChiselTier = 1;
  private coilHeat = 0;
  private steamPuffs = 0;
  private reloadClacks = 0;

  constructor(config: DroneRigConfig) {
    this.cfg = config.viewmodel;
    this.root.name = 'IntegratedHammerArm';
    this.materials = createMaterials();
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

  /**
   * Tier 1: 오른팔만 전개, 왼팔은 화면 밖 하단 수납
   * Tier 2: 양팔 전개 (교대 타격)
   * Tier 3: 양팔 + 해머 면 붉은 열선 코일 점등(#FF4D1A) + 열기 글로우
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

  /** Phase A 시작 (도구가 부른다). */
  beginHammerSwing(side: ArmSide, windupSec: number, strikeSec: number): void {
    const arm = this.arms[side];
    arm.phase = 'windup';
    arm.phaseTime = 0;
    arm.windupSec = windupSec;
    arm.strikeSec = strikeSec;
  }

  /** 타격 판정 순간: 헤드가 바닥에 꽂힌 채 몸체만 짧게 튄다. 파괴면 더 크게. */
  triggerStrikeRecoil(side: ArmSide, isShatterHit: boolean): void {
    const arm = this.arms[side];
    if (arm.deployTarget < 0.5) return; // 수납된 팔은 타격하지 않는다
    arm.swing = 1;
    arm.pistonExt = PISTON_EXTEND;
    arm.phase = 'impact';
    arm.kick = this.cfg.kickbackDistance * (isShatterHit ? this.cfg.shatterRecoilScale : 1);
  }

  /** Phase D 시작: 반동 → 증기 분출 → 피스톤 재장전. */
  beginHammerRecovery(side: ArmSide, recoverySec: number, outcome: HammerSwingOutcome): void {
    const arm = this.arms[side];
    arm.phase = 'recovery';
    arm.phaseTime = 0;
    arm.recoverySec = Math.max(1e-3, recoverySec);
    arm.outcome = outcome;
    arm.steamDone = false;
    arm.reloadDone = false;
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

    // 2) 티어 전개·수납 + 4단계 스윙 + 증기
    for (const arm of Object.values(this.arms)) {
      arm.deploy = dampScalar(arm.deploy, arm.deployTarget, cfg.tierBlendLambda, dt);
      arm.kick = dampScalar(arm.kick, 0, cfg.recoilRecoveryLambda, dt);
      arm.clack = dampScalar(arm.clack, 0, 30, dt);
      this.advanceSwing(arm, dt);
      this.applyArmPose(arm);
      this.updateSteam(arm, dt);
    }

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
    };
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
      // A: 뒤·위로 빨려 들어가듯 장전 (easeOutCubic)
      const e = HammerEasing.easeOutCubic(t);
      arm.swing = -e;
      arm.pistonExt = PISTON_RETRACT * e;
      if (t >= 1) {
        arm.phase = 'strike';
        arm.phaseTime -= arm.windupSec;
      }
    }
    if (arm.phase === 'strike') {
      // B: 폭발적으로 내려친다 (easeInExpo). 판정 순간 도구가 triggerStrikeRecoil로 +1에 고정한다
      const e = HammerEasing.easeInExpo(Math.min(1, arm.phaseTime / Math.max(1e-4, arm.strikeSec)));
      arm.swing = -1 + 2 * e;
      arm.pistonExt = PISTON_RETRACT + (PISTON_EXTEND - PISTON_RETRACT) * e;
    }
    if (arm.phase === 'recovery') {
      const tl = this.timeline;
      const r = arm.phaseTime / arm.recoverySec;
      // D-1 반동: 바닥에서 튕겨 오르며 대기 자세를 살짝 지나쳤다 돌아온다 (easeOutBack)
      const rebound = Math.min(1, r / tl.reboundShare);
      arm.swing = 1 - HammerEasing.easeOutBack(rebound, 2.2);
      arm.pistonExt = PISTON_EXTEND * (1 - HammerEasing.easeOutCubic(rebound));
      if (!arm.steamDone && r >= tl.steamVentShare) {
        arm.steamDone = true;
        if (arm.outcome !== 'whiff') this.puffSteam(arm, arm.outcome === 'shatter' ? 1.4 : 1);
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
      }
    }
  }

  private applyArmPose(arm: ArmRig): void {
    const sign = arm.side === 'left' ? -1 : 1;
    const stow = 1 - arm.deploy;
    const s = arm.swing;
    const pitch = s < 0 ? -s * WINDUP_PITCH : s * STRIKE_PITCH;
    arm.root.position.set(
      sign * ARM_BASE.x,
      ARM_BASE.y + STOWED_OFFSET.y * stow + (s < 0 ? -s * 0.03 : 0) - arm.kick * 0.6,
      ARM_BASE.z + STOWED_OFFSET.z * stow + arm.kick + (s < 0 ? -s * 0.05 : -s * 0.06),
    );
    arm.shoulder.rotation.set(STOWED_OFFSET.pitch * stow + pitch, sign * -0.1, sign * (-0.05 - Math.max(0, s) * 0.05));
    arm.root.visible = arm.deploy > 0.02 || arm.deployTarget > 0;
    // 재장전 '철컥': 피스톤이 순간 뒤로 걸렸다 돌아온다
    arm.pistonGroup.position.z = -arm.pistonExt + arm.clack * 0.018;
  }

  private puffSteam(arm: ArmRig, scale: number): void {
    this.steamPuffs++;
    const pos = arm.steam.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < STEAM_PER_ARM; i++) {
      const vent = arm.vents[i % arm.vents.length];
      pos.setXYZ(i, vent.x, vent.y, vent.z + arm.pistonGroup.position.z);
      const side = Math.sign(vent.x) || 1;
      const u = fract(Math.sin((i + 1) * 91.7 + this.steamPuffs * 13.1) * 43758.5);
      arm.steamVel[i * 3] = side * (0.18 + u * 0.22) * scale;
      arm.steamVel[i * 3 + 1] = (0.12 + u * 0.18) * scale;
      arm.steamVel[i * 3 + 2] = (u - 0.5) * 0.12;
      arm.steamLife[i] = 0.45 + u * 0.25;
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
      const k = Math.exp(-3 * dt);
      arm.steamVel[i * 3] *= k;
      arm.steamVel[i * 3 + 1] = arm.steamVel[i * 3 + 1] * k + 0.08 * dt;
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

    // 어깨 관절 하우징 + 유압 블록 (화면 아래 가장자리에서 들어온다)
    const joint = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.09, 16), m.gunmetal);
    joint.rotation.z = Math.PI / 2;
    joint.position.set(0, 0, 0.16);
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.085, 0.12), m.steelDark);
    block.position.set(0, -0.012, 0.1);
    shoulder.add(joint, block);

    // 전완부 = 8각 유압 실린더 본체 (팔 자체가 피스톤)
    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.24, 8), m.gunmetal);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0, -0.02);
    shoulder.add(cylinder);
    // 산업 옐로우 경고 띠 + 청록 LED 상태 링
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.03, 8), m.yellow);
    band.rotation.x = Math.PI / 2;
    band.position.set(0, 0, 0.05);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.054, 0.0045, 8, 32), m.led);
    ring.position.set(0, 0, -0.1);
    shoulder.add(band, ring);
    // 유압 호스 두 줄 (실린더 옆을 따라)
    for (const off of [-0.042, 0.042]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(off, 0.045, 0.15),
        new THREE.Vector3(off * 1.25, 0.06, 0.04),
        new THREE.Vector3(off * 1.1, 0.05, -0.1),
      ]);
      shoulder.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.008, 8, false), m.rubber));
    }
    // 위쪽 방열핀
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.01), m.steelDark);
      fin.position.set(0, 0.058, 0.02 - i * 0.035);
      shoulder.add(fin);
    }

    // 피스톤 크롬 로드 + 8각 해머 헤드 (앞으로 폭발적으로 뻗는 부분)
    const pistonGroup = new THREE.Group();
    pistonGroup.name = 'HydraulicPiston';
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.12, 16), m.chrome);
    rod.rotation.x = Math.PI / 2;
    rod.position.set(0, 0, -0.17);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.022, 8), m.steelDark);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0, -0.135);
    pistonGroup.add(rod, collar);

    const head = new THREE.Group();
    head.name = 'HammerHead';
    head.position.set(0, -0.005, -0.255);
    // 8각 헤드 본체: 앞(−Z) 면이 타격면
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.1, 8), m.headSteel);
    body.rotation.x = Math.PI / 2;
    body.rotation.y = Math.PI / 8;
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.064, 0.016, 8), m.faceSteel);
    face.rotation.x = Math.PI / 2;
    face.position.set(0, 0, -0.056);
    const backPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.018, 8), m.steelDark);
    backPlate.rotation.x = Math.PI / 2;
    backPlate.position.set(0, 0, 0.058);
    head.add(body, face, backPlate);
    // 측면 증기 배출구 (슬릿 3개씩)
    const vents: THREE.Vector3[] = [];
    for (const vx of [-1, 1]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.05, 0.06), m.steelDark);
      housing.position.set(vx * 0.072, 0.008, 0.005);
      head.add(housing);
      for (let k = 0; k < 3; k++) {
        const slit = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.008, 0.045), m.ventDark);
        slit.position.set(vx * 0.084, -0.008 + k * 0.014, 0.005);
        head.add(slit);
      }
      // 어깨 그룹 기준 배출구 위치 (피스톤 연장량은 분출 순간 더한다)
      vents.push(new THREE.Vector3(vx * 0.092, 0.005, -0.25));
    }
    // Tier 3 열선 코일: 타격면 위 나선 + 글로우
    const spiral = new THREE.CatmullRomCurve3(
      Array.from({ length: 60 }, (_, i) => {
        const a = (i / 59) * Math.PI * 2 * 3;
        const r = 0.012 + (i / 59) * 0.042;
        return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, -0.066);
      }),
    );
    const coil = new THREE.Mesh(new THREE.TubeGeometry(spiral, 160, 0.0032, 6, false), m.coil);
    coil.name = 'HeatCoil';
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), m.glow);
    glow.position.set(0, 0, -0.07);
    glow.scale.set(1, 1, 0.5);
    head.add(coil, glow);
    pistonGroup.add(head);
    shoulder.add(pistonGroup);

    // 증기 파티클 (어깨 그룹 기준이라 내려친 자세를 따라간다)
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STEAM_PER_ARM * 3), 3));
    geometry.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(STEAM_PER_ARM), 1));
    const steam = new THREE.Points(geometry, m.steam);
    steam.frustumCulled = false;
    steam.visible = false;
    shoulder.add(steam);

    root.rotation.y = sign * -0.02;
    this.root.add(root);
    return {
      side,
      root,
      shoulder,
      pistonGroup,
      coil,
      glow,
      vents,
      steam,
      steamVel: new Float32Array(STEAM_PER_ARM * 3),
      steamLife: new Float32Array(STEAM_PER_ARM),
      deploy: 0,
      deployTarget: 0,
      phase: 'idle',
      phaseTime: 0,
      windupSec: this.timeline.windupMaxSec,
      strikeSec: this.timeline.strikeSec,
      recoverySec: 1,
      outcome: 'whiff',
      swing: 0,
      pistonExt: 0,
      kick: 0,
      steamDone: true,
      reloadDone: true,
      clack: 0,
    };
  }
}

function createMaterials() {
  const slate = VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min;
  const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;
  const heat = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
  return {
    gunmetal: new THREE.MeshStandardMaterial({ color: slate, metalness: 0.72, roughness: 0.34, flatShading: true, name: 'VM_Gunmetal' }),
    steelDark: new THREE.MeshStandardMaterial({ color: '#3F454E', metalness: 0.8, roughness: 0.42, flatShading: true, name: 'VM_SteelDark' }),
    headSteel: new THREE.MeshStandardMaterial({ color: '#5A616B', metalness: 0.85, roughness: 0.3, flatShading: true, name: 'VM_HeadSteel' }),
    faceSteel: new THREE.MeshStandardMaterial({ color: '#AEB4BC', metalness: 0.95, roughness: 0.22, flatShading: true, name: 'VM_FaceSteel' }),
    chrome: new THREE.MeshStandardMaterial({ color: '#D7DCE2', metalness: 1.0, roughness: 0.12, name: 'VM_Chrome' }),
    ventDark: new THREE.MeshStandardMaterial({ color: '#0E1013', metalness: 0.2, roughness: 0.9, name: 'VM_VentDark' }),
    rubber: new THREE.MeshStandardMaterial({ color: '#1C1F24', metalness: 0, roughness: 0.85, name: 'VM_Rubber' }),
    yellow: new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.IndustrialYellow.hex.min, metalness: 0.15, roughness: 0.5, flatShading: true, name: 'VM_IndustrialYellow' }),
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
          float age = clamp(1.0 - aLife / 0.7, 0.0, 1.0);
          gl_PointSize = (14.0 + age * 46.0) * (0.45 / max(0.08, -mv.z));
          vAlpha = step(0.001, aLife) * (1.0 - age) * 0.75;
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
