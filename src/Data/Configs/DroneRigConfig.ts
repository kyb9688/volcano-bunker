import { RigStage } from '../Enums/index.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadStage1BalanceConfig } from './ConfigLoader.ts';
import rawDroneRig from './drone_rig.config.json' with { type: 'json' };

/**
 * 소형 원격 드론(0.8m) 리그 설정. drone_rig.config.json의 스키마.
 * 명세 JSON에 없던 항목(skinOffset, snapToGroundDistance, autostepMinWidth, viewmodelFovDeg,
 * 뷰모델 반동 거리, fpv 섹션)은 같은 파일에 추가해 하드코딩을 피했다.
 */
export interface DroneRigConfig {
  readonly rigStage: typeof RigStage.Stage1_Drone;
  readonly eyeHeightMeters: number;
  readonly eyeHeightRange: readonly [number, number];
  readonly collider: {
    readonly capsuleHalfHeight: number;
    readonly capsuleRadius: number;
    readonly maxStepHeight: number;
    readonly maxSlopeAngleDeg: number;
    /** 캐릭터 컨트롤러가 주변과 유지하는 틈(m). 0이면 안 된다. */
    readonly skinOffset: number;
    readonly snapToGroundDistance: number;
    readonly autostepMinWidth: number;
  };
  readonly movement: {
    readonly baseMaxSpeed: number;
    readonly accelLambda: number;
    readonly decelLambda: number;
    readonly gravity: number;
  };
  readonly camera: {
    readonly fovDeg: number;
    readonly mouseSensitivity: number;
    readonly minPitchDeg: number;
    readonly maxPitchDeg: number;
    readonly verticalDampingLambda: number;
    readonly hoverBobFrequencyHz: number;
    readonly hoverBobAmplitudeMeters: number;
    /** 뷰모델 전용 카메라 화각 (주 화각보다 좁게 해 양팔 왜곡을 줄인다). */
    readonly viewmodelFovDeg: number;
  };
  readonly viewmodel: {
    readonly swayPosAmount: number;
    readonly swayRotAmount: number;
    readonly swayDampingLambda: number;
    readonly recoilRecoveryLambda: number;
    /** 이 회전 속도(rad/s)에서 회전 관성이 최대치의 약 76%(tanh 1)에 이른다. */
    readonly swayReferenceTurnRateRadPerSec: number;
    readonly punchDistance: number;
    readonly kickbackDistance: number;
    readonly shatterRecoilScale: number;
    readonly tierBlendLambda: number;
  };
  readonly fpv: {
    readonly vignetteStrength: number;
    readonly scanlineOpacity: number;
    readonly scanlineDensity: number;
    readonly heatDistortionAmplitude: number;
    readonly effectResponseLambda: number;
    /** Step 4: uWarningPulse = 0.5 + 0.5·sin(time × 이 값). */
    readonly warningPulseRadPerSec: number;
    /** Step 4: 경고 상태의 uHeatIntensity 하한 (max(구역 열기, 이 값)). */
    readonly warningHeatIntensity: number;
    readonly strikeRangeMinMeters: number;
    readonly strikeRangeMaxMeters: number;
    readonly compassSpanDeg: number;
  };
  readonly gaugeWarningRatio: number;
}

export function parseDroneRigConfig(raw: unknown): DroneRigConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const c = v.section(r.collider, 'collider');
  const m = v.section(r.movement, 'movement');
  const cam = v.section(r.camera, 'camera');
  const vm = v.section(r.viewmodel, 'viewmodel');
  const f = v.section(r.fpv, 'fpv');

  const eyeHeightRange = v.range(r.eyeHeightRange, 'eyeHeightRange');
  const config: DroneRigConfig = {
    rigStage: v.literal(r.rigStage, 'rigStage', RigStage.Stage1_Drone),
    eyeHeightMeters: v.positive(r.eyeHeightMeters, 'eyeHeightMeters'),
    eyeHeightRange,
    collider: {
      capsuleHalfHeight: v.positive(c.capsuleHalfHeight, 'collider.capsuleHalfHeight'),
      capsuleRadius: v.positive(c.capsuleRadius, 'collider.capsuleRadius'),
      maxStepHeight: v.number(c.maxStepHeight, 'collider.maxStepHeight', 0, 1),
      maxSlopeAngleDeg: v.number(c.maxSlopeAngleDeg, 'collider.maxSlopeAngleDeg', 0, 89),
      skinOffset: v.number(c.skinOffset, 'collider.skinOffset', 0.0001, 0.1),
      snapToGroundDistance: v.number(c.snapToGroundDistance, 'collider.snapToGroundDistance', 0, 1),
      autostepMinWidth: v.number(c.autostepMinWidth, 'collider.autostepMinWidth', 0, 2),
    },
    movement: {
      baseMaxSpeed: v.positive(m.baseMaxSpeed, 'movement.baseMaxSpeed'),
      accelLambda: v.positive(m.accelLambda, 'movement.accelLambda'),
      decelLambda: v.positive(m.decelLambda, 'movement.decelLambda'),
      gravity: v.number(m.gravity, 'movement.gravity', -100, 0),
    },
    camera: {
      fovDeg: v.number(cam.fovDeg, 'camera.fovDeg', 30, 120),
      mouseSensitivity: v.positive(cam.mouseSensitivity, 'camera.mouseSensitivity'),
      minPitchDeg: v.number(cam.minPitchDeg, 'camera.minPitchDeg', -85, 0),
      maxPitchDeg: v.number(cam.maxPitchDeg, 'camera.maxPitchDeg', 0, 85),
      verticalDampingLambda: v.positive(cam.verticalDampingLambda, 'camera.verticalDampingLambda'),
      hoverBobFrequencyHz: v.number(cam.hoverBobFrequencyHz, 'camera.hoverBobFrequencyHz', 0, 10),
      hoverBobAmplitudeMeters: v.number(cam.hoverBobAmplitudeMeters, 'camera.hoverBobAmplitudeMeters', 0, 0.008),
      viewmodelFovDeg: v.number(cam.viewmodelFovDeg, 'camera.viewmodelFovDeg', 30, 120),
    },
    viewmodel: {
      swayPosAmount: v.number(vm.swayPosAmount, 'viewmodel.swayPosAmount', 0, 0.2),
      swayRotAmount: v.number(vm.swayRotAmount, 'viewmodel.swayRotAmount', 0, 0.5),
      swayDampingLambda: v.positive(vm.swayDampingLambda, 'viewmodel.swayDampingLambda'),
      recoilRecoveryLambda: v.positive(vm.recoilRecoveryLambda, 'viewmodel.recoilRecoveryLambda'),
      swayReferenceTurnRateRadPerSec: v.positive(vm.swayReferenceTurnRateRadPerSec, 'viewmodel.swayReferenceTurnRateRadPerSec'),
      punchDistance: v.number(vm.punchDistance, 'viewmodel.punchDistance', 0, 0.3),
      kickbackDistance: v.number(vm.kickbackDistance, 'viewmodel.kickbackDistance', 0, 0.2),
      shatterRecoilScale: v.number(vm.shatterRecoilScale, 'viewmodel.shatterRecoilScale', 1, 4),
      tierBlendLambda: v.positive(vm.tierBlendLambda, 'viewmodel.tierBlendLambda'),
    },
    fpv: {
      vignetteStrength: v.number(f.vignetteStrength, 'fpv.vignetteStrength', 0, 1),
      scanlineOpacity: v.number(f.scanlineOpacity, 'fpv.scanlineOpacity', 0, 0.2),
      scanlineDensity: v.positive(f.scanlineDensity, 'fpv.scanlineDensity'),
      heatDistortionAmplitude: v.number(f.heatDistortionAmplitude, 'fpv.heatDistortionAmplitude', 0, 0.05),
      effectResponseLambda: v.positive(f.effectResponseLambda, 'fpv.effectResponseLambda'),
      warningPulseRadPerSec: v.positive(f.warningPulseRadPerSec, 'fpv.warningPulseRadPerSec'),
      warningHeatIntensity: v.number(f.warningHeatIntensity, 'fpv.warningHeatIntensity', 0, 1),
      strikeRangeMinMeters: v.positive(f.strikeRangeMinMeters, 'fpv.strikeRangeMinMeters'),
      strikeRangeMaxMeters: v.positive(f.strikeRangeMaxMeters, 'fpv.strikeRangeMaxMeters'),
      compassSpanDeg: v.number(f.compassSpanDeg, 'fpv.compassSpanDeg', 30, 360),
    },
    gaugeWarningRatio: v.number(r.gaugeWarningRatio, 'gaugeWarningRatio', 0, 1),
  };

  // 교차 규칙
  const [eyeMin, eyeMax] = eyeHeightRange;
  if (config.eyeHeightMeters < eyeMin || config.eyeHeightMeters > eyeMax) {
    v.issues.push(`eyeHeightMeters(${config.eyeHeightMeters})가 허용 범위 [${eyeMin}, ${eyeMax}] 밖입니다`);
  }
  const capsuleTop = 2 * (config.collider.capsuleHalfHeight + config.collider.capsuleRadius);
  if (config.eyeHeightMeters > capsuleTop) v.issues.push(`눈높이가 캡슐 높이(${capsuleTop.toFixed(2)}m)보다 높습니다`);
  if (config.fpv.strikeRangeMinMeters >= config.fpv.strikeRangeMaxMeters) v.issues.push('fpv.strikeRange 최소가 최대보다 작아야 합니다');
  const balanceWarning = loadStage1BalanceConfig().gauge.warningThresholdRatio;
  if (config.gaugeWarningRatio !== balanceWarning) {
    v.issues.push(`gaugeWarningRatio(${config.gaugeWarningRatio})가 stage1.balance.json 경고 비율(${balanceWarning})과 다릅니다`);
  }

  v.finish('drone_rig.config.json');
  return deepFreeze(config);
}

let cached: DroneRigConfig | null = null;

export function loadDroneRigConfig(): DroneRigConfig {
  cached ??= parseDroneRigConfig(rawDroneRig);
  return cached;
}
