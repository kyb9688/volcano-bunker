import * as THREE from 'three';
import { dampScalar } from '../../Core/Formulas/Damping.ts';
import type { DroneRigConfig } from '../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export type ChiselTier = 1 | 2 | 3;
export type ArmSide = 'left' | 'right';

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
}

/** 팔 기준 배치 (명세: x = ±0.26, y = −0.22, z = −0.42). */
const ARM_BASE = { x: 0.26, y: -0.22, z: -0.42 } as const;
/** 수납 자세: 아래로 내리고 앞쪽을 숙여 화면 밖으로 접는다. */
const STOWED_OFFSET = { y: -0.2, z: 0.1, pitch: -1.05 } as const;
/** 타격 시 몸체가 위로 들리는 각(라디안, 반동 1당). */
const KICK_PITCH_PER_UNIT = 1.6;
/** 해머 휴지 자세: 머리를 살짝 든 채 앞을 향한다 (rad). */
const HAMMER_REST_PITCH = 0.16;
/** 내리찍기 스윙: 위로 든 각 → 아래로 꽂히는 각 (rad). */
const SWING_RAISED = 0.42;
const SWING_SMASH = -0.82;
const SWING_STRIKE_SEC = 0.085;
const SWING_RECOVER_SEC = 0.22;
const SWING_PUSH_METERS = 0.085;
const SWING_DROP_METERS = 0.055;
const HEAT_COIL_INTENSITY = 2.2;
const PARTICLES_PER_ARM = 18;

interface ArmRig {
  readonly side: ArmSide;
  readonly root: THREE.Group;
  readonly body: THREE.Group;
  /** 해머 피스톤·헤드 묶음. 기존 이름 'ChiselPiston'을 유지해 검증기·하네스와 호환한다. */
  readonly piston: THREE.Group;
  readonly coil: THREE.Mesh;
  readonly glow: THREE.Mesh;
  readonly particles: THREE.Points;
  readonly particleSeeds: Float32Array;
  deploy: number;
  deployTarget: number;
  /** 피스톤 전진량 (m, 앞쪽 +). */
  punch: number;
  /** 몸체 뒤로 밀림 (m, 뒤쪽 +). */
  kick: number;
  /** 내리찍기 스윙 진행 시간 (초). */
  swingAge: number;
  swingActive: boolean;
  swingPower: number;
}

/**
 * 1인칭 공압 해머 양팔 뷰모델. 뷰모델 전용 PerspectiveCamera의 자식으로 붙인다.
 * 기존 공압 치즐의 인터페이스(setChiselTier·triggerStrikeRecoil·getState)를 그대로 이어받아,
 * 타격 시 위에서 아래로 강하게 내리찍는 스윙 → 복귀를 재생한다. 모든 메시는 절차적으로 만든다.
 */
export class DroneViewmodel {
  readonly root = new THREE.Group();

  private readonly cfg: DroneRigConfig['viewmodel'];
  private readonly arms: Record<ArmSide, ArmRig>;
  private readonly materials: ReturnType<typeof createMaterials>;
  private readonly swayPos = new THREE.Vector3();
  private readonly swayRot = new THREE.Euler();
  private tier: ChiselTier = 1;
  private coilHeat = 0;

  constructor(config: DroneRigConfig) {
    this.cfg = config.viewmodel;
    this.root.name = 'DroneViewmodel';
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
   * Tier 1: 오른팔만 전진, 왼팔 하단 수납
   * Tier 2: 양팔 전진 (교대 연타 준비)
   * Tier 3: 양팔 + 해머 목 열선 코일 점등(#FF4D1A) + 열기 글로우·파티클
   */
  setChiselTier(tier: ChiselTier): void {
    if (tier !== 1 && tier !== 2 && tier !== 3) throw new RangeError(`치즐 티어는 1~3입니다: ${String(tier)}`);
    this.tier = tier;
    this.arms.right.deployTarget = 1;
    this.arms.left.deployTarget = tier === 1 ? 0 : 1;
    const hot = tier === 3;
    for (const arm of Object.values(this.arms)) {
      arm.coil.visible = hot;
      arm.glow.visible = hot;
      arm.particles.visible = hot;
    }
    if (!hot) this.coilHeat = 0;
  }

  /** 해머 타격: 내리찍기 스윙 시작 + 피스톤 펀치(앞 −Z) + 몸체 킥백(뒤 +Z). */
  triggerStrikeRecoil(arm: ArmSide, isShatterHit: boolean): void {
    const target = this.arms[arm];
    if (target.deployTarget < 0.5) return; // 수납된 팔은 타격하지 않는다
    const scale = isShatterHit ? this.cfg.shatterRecoilScale : 1;
    target.punch = this.cfg.punchDistance * scale;
    target.kick = this.cfg.kickbackDistance * scale;
    target.swingAge = 0;
    target.swingActive = true;
    target.swingPower = isShatterHit ? 1.2 : 1;
  }

  update(dt: number, motion: ViewmodelMotion): void {
    const cfg = this.cfg;
    // 1) 관성(Sway): 회전·이동과 반대 방향으로 밀린 목표치를 swayDampingLambda로 따라간다
    const ref = cfg.swayReferenceTurnRateRadPerSec;
    const turnX = Math.tanh(motion.yawRate / ref);
    const turnY = Math.tanh(motion.pitchRate / ref);
    const moveX = motion.maxSpeed > 0 ? clampUnit(motion.localVelocityX / motion.maxSpeed) : 0;
    const moveZ = motion.maxSpeed > 0 ? clampUnit(motion.localVelocityZ / motion.maxSpeed) : 0;

    const targetPosX = clampUnit(turnX - moveX) * cfg.swayPosAmount;
    const targetPosY = clampUnit(-turnY - Math.abs(moveX) * 0.3) * cfg.swayPosAmount;
    const targetPosZ = clampUnit(-moveZ) * cfg.swayPosAmount;
    const targetRotX = -turnY * cfg.swayRotAmount;
    const targetRotY = -turnX * cfg.swayRotAmount;
    const targetRotZ = -moveX * cfg.swayRotAmount * 0.5;

    const L = cfg.swayDampingLambda;
    this.swayPos.set(
      dampScalar(this.swayPos.x, targetPosX, L, dt),
      dampScalar(this.swayPos.y, targetPosY, L, dt),
      dampScalar(this.swayPos.z, targetPosZ, L, dt),
    );
    this.swayRot.set(
      dampScalar(this.swayRot.x, targetRotX, L, dt),
      dampScalar(this.swayRot.y, targetRotY, L, dt),
      dampScalar(this.swayRot.z, targetRotZ, L, dt),
    );
    this.root.position.copy(this.swayPos);
    this.root.rotation.copy(this.swayRot);

    // 2) 티어 전개·수납, 반동 복귀, 내리찍기 스윙 진행
    for (const arm of Object.values(this.arms)) {
      arm.deploy = dampScalar(arm.deploy, arm.deployTarget, cfg.tierBlendLambda, dt);
      arm.punch = dampScalar(arm.punch, 0, cfg.recoilRecoveryLambda, dt);
      arm.kick = dampScalar(arm.kick, 0, cfg.recoilRecoveryLambda, dt);
      if (arm.swingActive) {
        arm.swingAge += dt;
        if (arm.swingAge >= SWING_STRIKE_SEC + SWING_RECOVER_SEC) {
          arm.swingActive = false;
          arm.swingAge = SWING_STRIKE_SEC + SWING_RECOVER_SEC;
        }
      }
      this.applyArmPose(arm);
    }

    // 3) Tier 3 열선 코일 예열 + 열기 파티클
    this.coilHeat = dampScalar(this.coilHeat, this.tier === 3 ? 1 : 0, cfg.tierBlendLambda * 0.5, dt);
    const flicker = 0.85 + 0.15 * Math.sin(motion.timeSec * 23.0) * Math.sin(motion.timeSec * 7.3);
    this.materials.coil.emissiveIntensity = HEAT_COIL_INTENSITY * this.coilHeat * flicker;
    this.materials.glow.opacity = 0.55 * this.coilHeat * flicker;
    if (this.tier === 3) for (const arm of Object.values(this.arms)) this.updateParticles(arm, motion.timeSec);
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

  private applyArmPose(arm: ArmRig): void {
    const sign = arm.side === 'left' ? -1 : 1;
    const stow = 1 - arm.deploy;

    // 내리찍기 스윙: 빠르게 위에서 아래로 꽂히고(ease-in), 천천히 제자리로 복귀(ease-out)
    let swingPitch = 0;
    let swingPush = 0;
    let swingDrop = 0;
    if (arm.swingActive) {
      if (arm.swingAge < SWING_STRIKE_SEC) {
        const t = arm.swingAge / SWING_STRIKE_SEC;
        const e = t * t;
        swingPitch = THREE.MathUtils.lerp(SWING_RAISED, SWING_SMASH, e) * arm.swingPower;
        swingPush = e * SWING_PUSH_METERS * arm.swingPower;
        swingDrop = -e * SWING_DROP_METERS * arm.swingPower;
      } else {
        const t = Math.min(1, (arm.swingAge - SWING_STRIKE_SEC) / SWING_RECOVER_SEC);
        const e = 1 - Math.pow(1 - t, 3);
        swingPitch = THREE.MathUtils.lerp(SWING_SMASH, 0, e) * arm.swingPower;
        swingPush = (1 - e) * SWING_PUSH_METERS * arm.swingPower;
        swingDrop = -(1 - e) * SWING_DROP_METERS * arm.swingPower;
      }
    }

    arm.root.position.set(
      sign * ARM_BASE.x - sign * swingPush * 0.35,
      ARM_BASE.y + STOWED_OFFSET.y * stow + arm.kick + swingDrop,
      ARM_BASE.z + STOWED_OFFSET.z * stow + arm.kick * 0.6 - swingPush,
    );
    arm.root.rotation.set(
      STOWED_OFFSET.pitch * stow + HAMMER_REST_PITCH + arm.kick * KICK_PITCH_PER_UNIT + swingPitch,
      sign * -0.06 + sign * swingPush * 0.6,
      sign * -0.04 - sign * swingPush * 0.25,
    );
    arm.root.visible = arm.deploy > 0.02 || arm.deployTarget > 0;
    arm.piston.position.z = -arm.punch;
  }

  private updateParticles(arm: ArmRig, t: number): void {
    const positions = arm.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < PARTICLES_PER_ARM; i++) {
      const seed = arm.particleSeeds[i];
      const life = (t * (0.9 + seed * 0.8) + seed * 7.0) % 1;
      const angle = seed * 40.0 + t * 1.7;
      positions.setXYZ(
        i,
        Math.cos(angle) * 0.055 * (1 - life * 0.6),
        life * 0.085 + Math.sin(angle * 1.3) * 0.008,
        -0.31 - seed * 0.025,
      );
    }
    positions.needsUpdate = true;
  }

  private buildArm(side: ArmSide): ArmRig {
    const m = this.materials;
    const root = new THREE.Group();
    root.name = side === 'left' ? 'LeftArm' : 'RightArm';

    const body = new THREE.Group();
    body.name = 'HammerBody';
    root.add(body);

    // 어깨 브래킷 + 본체 하우징 (건메탈 슬레이트)
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.065, 0.1), m.gunmetal);
    bracket.position.set(0, -0.01, 0.12);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.08, 0.2), m.gunmetal);
    housing.position.set(0, 0, 0.0);
    const bevel = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.022, 0.16), m.steelDark);
    bevel.position.set(0, -0.046, 0.01);
    body.add(bracket, housing, bevel);

    // 공압 실린더 (하우징 위) + 청록 LED 상태 링 2개
    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 20), m.steel);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0.056, -0.02);
    body.add(cylinder);
    for (const z of [0.04, -0.06]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0325, 0.0046, 8, 28), m.led);
      ring.position.set(0, 0.056, z);
      body.add(ring);
    }
    const capBack = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.02, 20), m.gunmetal);
    capBack.rotation.x = Math.PI / 2;
    capBack.position.set(0, 0.056, 0.074);
    body.add(capBack);

    // 고압 공기 탱크 (하우징 아래): 해머다운 묵직한 실루엣
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.13, 14), m.steelDark);
    tank.rotation.x = Math.PI / 2;
    tank.position.set(0, -0.058, -0.03);
    body.add(tank);

    // 공기 호스 (하우징 뒤 → 실린더 뒤)
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side === 'left' ? 0.03 : -0.03, -0.02, 0.17),
      new THREE.Vector3(side === 'left' ? 0.052 : -0.052, 0.04, 0.14),
      new THREE.Vector3(0, 0.068, 0.085),
    ]);
    const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 16, 0.009, 8, false), m.rubber);
    body.add(hose);

    // 배기 벤트 (압축 공기 '푸슉!' 배출구)
    for (const x of [-0.032, 0.032]) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.03), m.steelDark);
      vent.position.set(x, 0.03, 0.076);
      body.add(vent);
    }

    // 피스톤 + 묵직한 해머 헤드 (스윙 때 앞으로 튀어나가는 부분). 이름 'ChiselPiston' 유지.
    const piston = new THREE.Group();
    piston.name = 'ChiselPiston';
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.11, 12), m.steel);
    rod.rotation.x = Math.PI / 2;
    rod.position.set(0, 0.0, -0.175);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.03, 14), m.steelDark);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 0.0, -0.236);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.055), m.gunmetal);
    neck.position.set(0, 0.0, -0.262);
    const headCore = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.088, 0.09), m.steelDark);
    headCore.position.set(0, 0.0, -0.292);
    const headBand = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.102, 0.1), m.steel);
    headBand.position.set(0, 0.0, -0.292);
    const capLeft = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.108, 0.108), m.tipSteel);
    capLeft.position.set(-0.086, 0.0, -0.292);
    const capRight = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.108, 0.108), m.tipSteel);
    capRight.position.set(0.086, 0.0, -0.292);
    piston.add(rod, collar, neck, headCore, headBand, capLeft, capRight);

    // Tier 3 열선 코일: 해머 목을 감는 나선 튜브
    const helix = new THREE.CatmullRomCurve3(
      Array.from({ length: 40 }, (_, i) => {
        const a = (i / 39) * Math.PI * 2 * 3.2;
        return new THREE.Vector3(Math.cos(a) * 0.033, Math.sin(a) * 0.033, -0.15 - (i / 39) * 0.085);
      }),
    );
    const coil = new THREE.Mesh(new THREE.TubeGeometry(helix, 120, 0.0027, 6, false), m.coil);
    coil.name = 'HeatCoil';
    piston.add(coil);

    // 열기 글로우 (가산 혼합 구체) + 상승 열기 파티클
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), m.glow);
    glow.position.set(0, 0, -0.292);
    glow.scale.set(1.9, 0.95, 1.15);
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PARTICLES_PER_ARM * 3), 3));
    const particles = new THREE.Points(particleGeometry, m.particles);
    particles.frustumCulled = false;
    piston.add(glow, particles);
    body.add(piston);

    const seeds = new Float32Array(PARTICLES_PER_ARM);
    for (let i = 0; i < PARTICLES_PER_ARM; i++) seeds[i] = fract(Math.sin((i + (side === 'left' ? 31 : 7)) * 12.9898) * 43758.5453);

    this.root.add(root);
    return {
      side,
      root,
      body,
      piston,
      coil,
      glow,
      particles,
      particleSeeds: seeds,
      deploy: 0,
      deployTarget: 0,
      punch: 0,
      kick: 0,
      swingAge: 0,
      swingActive: false,
      swingPower: 1,
    };
  }
}

function createMaterials() {
  const slate = VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min;
  const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;
  const heat = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
  return {
    gunmetal: new THREE.MeshStandardMaterial({ color: slate, metalness: 0.7, roughness: 0.35, name: 'VM_Gunmetal' }),
    steel: new THREE.MeshStandardMaterial({ color: '#8E959E', metalness: 0.85, roughness: 0.28, name: 'VM_Steel' }),
    steelDark: new THREE.MeshStandardMaterial({ color: '#4A5059', metalness: 0.8, roughness: 0.4, name: 'VM_SteelDark' }),
    tipSteel: new THREE.MeshStandardMaterial({ color: '#C9CED6', metalness: 0.95, roughness: 0.18, name: 'VM_TipSteel' }),
    rubber: new THREE.MeshStandardMaterial({ color: '#1C1F24', metalness: 0, roughness: 0.85, name: 'VM_Rubber' }),
    led: new THREE.MeshStandardMaterial({
      color: cyan,
      emissive: cyan,
      emissiveIntensity: VolcanicPaletteTokens.RestorationCyan.pbr.defaultEmissiveIntensity,
      metalness: 0,
      roughness: 0.4,
      name: 'VM_CyanLed',
    }),
    coil: new THREE.MeshStandardMaterial({
      color: heat,
      emissive: heat,
      emissiveIntensity: 0,
      metalness: 0.3,
      roughness: 0.5,
      name: 'VM_HeatCoil',
    }),
    glow: new THREE.MeshBasicMaterial({
      color: heat,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      name: 'VM_HeatGlow',
    }),
    particles: new THREE.PointsMaterial({
      color: VolcanicPaletteTokens.HeatDangerOrange.hex.max,
      size: 0.0045,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      name: 'VM_HeatParticles',
    }),
  };
}

function clampUnit(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

function fract(v: number): number {
  return v - Math.floor(v);
}
