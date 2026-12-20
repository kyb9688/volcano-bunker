import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { findUpgrade, loadStage1BalanceConfig } from './ConfigLoader.ts';
import { AUDIO_BAND_PROFILES } from '../../Audio/AudioBandProfiles.ts';
import rawChisel from './chisel_harvest.config.json' with { type: 'json' };

/**
 * 1단계 타격 도구 설정 (chisel_harvest.config.json — 파일 이름은 Step 3 그대로, 도구는 대규모 개편으로 오른팔 일체형 유압 해머 암).
 * 명세 JSON 외 추가 키: 조준 점수 가중치·구체 이동 간격, 부스러기·스파크 수, 파편 크기 비율,
 * 흡입구 오프셋·수직 감쇠·원석 풀 크기·콤보 시간·만재 재확인 주기, 오디오 Q·음량,
 * 해머 반동·증기·재장전 시점 비율, 카메라 흔들림 주파수·펀치 복귀 속도, 타일 스프링 진동수·감쇠비.
 */
export interface ChiselHarvestConfig {
  readonly targeting: {
    readonly minReachMeters: number;
    readonly maxReachMeters: number;
    readonly horizonAssistPitchMinDeg: number;
    readonly horizonAssistPitchMaxDeg: number;
    readonly horizonAssistDownwardOffsetDeg: number;
    readonly assistSphereRadiusMeters: number;
    readonly assistSweepStepMeters: number;
    readonly scoreWeightDistance: number;
    readonly scoreWeightAlignment: number;
    readonly scoreWeightCracked: number;
    /** 화산 껍질 타일 전방 투사 조준: 발 앞 수평 거리 [min, max] (0.22m 타일 최적화). */
    readonly tileReachMinMeters: number;
    readonly tileReachMaxMeters: number;
    /** 대규모 개편: 조준 중인 타일을 이 여유만큼 벗어나기 전까지 유지 (이음매 위에서 이웃 타일로 깜빡이지 않게). */
    readonly tileStickyMarginMeters: number;
  };
  readonly impactFeel: {
    readonly crackStages: number;
    /** 타격마다 튀는 작은 암석 조각 수 [min, max] (수정사항 #2: 4~6). */
    readonly chipCountMin: number;
    readonly chipCountMax: number;
    readonly sparkCountPerStrike: number;
  };
  /** 비대칭 4단계 해머 타임라인 (HarvestFormulas.evaluateHammerTimeline). */
  readonly hammerTimeline: {
    /** Phase A: windup = clamp(windupBase × (1 / HitsPerSec), min, max). */
    readonly windupBaseSec: number;
    readonly windupMinSec: number;
    readonly windupMaxSec: number;
    /** Phase B 폭발 스매시 (고정). */
    readonly strikeSec: number;
    /** Phase C 히트스톱: 균열(비파괴) / 산산조각(파괴). */
    readonly hitstopCrackSec: number;
    readonly hitstopShatterSec: number;
    /** Phase D 재장전 하한. */
    readonly recoveryMinSec: number;
    /** Phase D 종료 전 이 시간 안의 클릭은 버퍼에 저장했다가 재장전이 끝나는 프레임에 즉시 발사. */
    readonly inputBufferSec: number;
    /** Phase D 안에서 반동(easeOutBack)이 차지하는 비율, 증기 분출 시점, 피스톤 '철컥' 재장전 시점 (0~1). */
    readonly reboundShare: number;
    readonly steamVentShare: number;
    readonly reloadShare: number;
  };
  /** 5대 임팩트 주스. */
  readonly impactJuice: {
    /** 백스윙 동안 카메라가 따라 올라가는 각도 (힘 모으기). */
    readonly windupCameraPitchDeg: number;
    readonly strikePitchDeg: number;
    readonly strikeRollDeg: number;
    readonly shatterPitchDeg: number;
    readonly shatterShakeDurationSec: number;
    readonly shatterShakeAmplitudeDeg: number;
    readonly shatterShakeHz: number;
    readonly punchRecoveryLambda: number;
    /** 동적 FOV 줌 펀치: 일반 타격 −fovStrikePunchDeg, 파괴 막타 −fovShatterPunchDeg (조였다가 탄성 복귀). */
    readonly fovStrikePunchDeg: number;
    readonly fovShatterPunchDeg: number;
    /** 해머를 들어 올리는 동안 FOV가 살짝 넓어지는 각도. */
    readonly fovWindupWidenDeg: number;
    /** FOV 스프링 감쇠비 (1 미만이면 살짝 되튐). 각진동수 = punchRecoveryLambda. */
    readonly fovSpringDampingRatio: number;
    /** 타격 카메라 펀치 뒤로 밀림 (m). 파괴 막타는 × shatterPunchScale. */
    readonly impactPunchBackMeters: number;
    /** 파괴 막타 카메라 펀치 배율 (≥ 1.5). */
    readonly shatterPunchScale: number;
    /** 바닥 임팩트 섬광 (가산 블렌딩 원판). */
    readonly groundFlashDurationSec: number;
    readonly groundFlashRadiusMeters: number;
    /** 바닥 들썩임: 맞은 돌 순간 꺼짐 / 주변 돌(반경 안) 충격파 바운스. */
    readonly tileBounceCenterMeters: number;
    readonly tileBounceNeighborMeters: number;
    readonly tileBounceNeighborRadiusMeters: number;
    readonly tileBounceSpringHz: number;
    readonly tileBounceDampingRatio: number;
    readonly tileBounceWaveSpeedMps: number;
    readonly flashColor: string;
    readonly flashIntensity: number;
    readonly flashDurationSec: number;
    readonly flashDistanceMeters: number;
    readonly tileSquashScaleY: number;
    readonly tileSquashSpringHz: number;
    readonly tileSquashDampingRatio: number;
    readonly shatterEmberCount: number;
    readonly shatterDustCount: number;
    /** 타격 지점 지면 방사형 충격파 링 (데칼) 최대 반경·지속. */
    readonly shockwaveRingRadiusMeters: number;
    readonly shockwaveRingDurationSec: number;
    /** 파괴 시 바닥 먼지 링 반경. */
    readonly shatterDustRingRadiusMeters: number;
  };
  /** 수정사항 #2: 해머 암 3D 호(Arc) 스윙 궤적 (뷰모델). */
  readonly hammerSwing: {
    /** 백스윙 때 팔을 치켜드는 오프셋 (+X 오른쪽, +Y 위, +Z 뒤, m). */
    readonly windupRaiseMeters: readonly [number, number, number];
    /** 백스윙 손목·팔꿈치 젖힘 각도. */
    readonly windupWristBackDeg: number;
    /** 내려찍기 끝 자세 회전 (pitch 아래, roll 안쪽). */
    readonly strikePitchDeg: number;
    readonly strikeRollDeg: number;
    /** 내려찍기 끝 위치 오프셋 (중앙 하단 조준점 쪽, m). */
    readonly strikeReachMeters: readonly [number, number, number];
    /** 스윙 트레일 리본 표시 시간·색. */
    readonly trailDurationSec: number;
    readonly trailColor: string;
    /** 트레일 뒤쪽 가장자리 색 (앞 = 주황 trailColor, 뒤 = 하늘색). */
    readonly trailColorBack: string;
    /** 4단계 스윙 swingPitch (rad, 대기 자세 HAMMER_REST_PITCH 기준): 들기 +windupPitch, 내리꽂기 strikePitch (× swingPower). */
    readonly windupPitchRad: number;
    readonly strikePitchRad: number;
    /** 들기 · 정점 멈칫(일반/막타) 시간 비율. 실제 시간은 도구 타임라인의 장전 시간 안에 이 비율로 나눈다. */
    readonly windupRiseSec: number;
    readonly apexHoldSec: number;
    readonly apexHoldShatterSec: number;
    /** 히트스톱 뒤 묵직하게 뽑혀 대기 자세로 돌아오는 시간 (재장전 시간 안으로 줄어든다). */
    readonly pullOutSec: number;
    /** 파괴 막타 swingPower (일반 1.0). */
    readonly shatterSwingPower: number;
    /** 반동 바운스로 튕겨 오르는 높이. */
    readonly reboundLiftMeters: number;
  };
  readonly shatterPhysics: {
    readonly shardPoolSize: number;
    readonly shardsPerNodeMin: number;
    readonly shardsPerNodeMax: number;
    readonly radialImpulseMin: number;
    readonly radialImpulseMax: number;
    readonly upwardImpulseBias: number;
    readonly angularImpulseMax: number;
    readonly shardLifetimeSec: number;
    readonly shardFadeDurationSec: number;
    /** 파편 한 변 ≈ (노드 반지름 + 높이) × 이 비율 × 무작위(0.6~1.2). */
    readonly shardSizeRatio: number;
  };
  readonly orePickup: {
    readonly popUpDelaySec: number;
    readonly popUpVelocityYMin: number;
    readonly popUpVelocityYMax: number;
    readonly popUpSpreadRadius: number;
    readonly magnetAccel: number;
    readonly magnetMaxSpeed: number;
    readonly collectDistanceMeters: number;
    readonly intakeOffsetMeters: number;
    readonly magnetLateralDampingLambda: number;
    readonly orePoolSize: number;
    readonly comboWindowSec: number;
    readonly strandedRecheckSec: number;
    readonly cargoFullAlertCooldownSec: number;
  };
  readonly tierEvolution: {
    readonly tier2UnlockPowerLevel: number;
    readonly tier3UnlockPowerLevel: number;
    readonly tier3SplashRadiusMeters: number;
    readonly tier3SplashDamageRatio: number;
  };
  readonly audio: {
    readonly stage1HighPassCutoffHz: number;
    readonly highPassQ: number;
    readonly pitchJitterRange: number;
    readonly masterGain: number;
  };
}

/** 히트스톱 상한: 파괴 타격 역경직(약 3프레임 = 0.05초)까지 허용하고 그 이상은 루프 템포를 해친다. */
export const MAX_HITSTOP_SEC = 0.06;

export function parseChiselHarvestConfig(raw: unknown): ChiselHarvestConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const t = v.section(r.targeting, 'targeting');
  const f = v.section(r.impactFeel, 'impactFeel');
  const h = v.section(r.hammerTimeline, 'hammerTimeline');
  const j = v.section(r.impactJuice, 'impactJuice');
  const s = v.section(r.shatterPhysics, 'shatterPhysics');
  const o = v.section(r.orePickup, 'orePickup');
  const e = v.section(r.tierEvolution, 'tierEvolution');
  const a = v.section(r.audio, 'audio');
  const w = v.section(r.hammerSwing, 'hammerSwing');
  const vec3 = (value: unknown, path: string): readonly [number, number, number] => {
    const list = v.array(value as never, path);
    if (list.length !== 3) v.issues.push(`${path}: [x, y, z] 세 값이어야 합니다`);
    return [0, 1, 2].map((k) => v.number(list[k] as never, `${path}[${k}]`, -2, 2)) as unknown as readonly [number, number, number];
  };
  const int = (value: unknown, path: string, min: number, max: number) => {
    const n = v.number(value as never, path, min, max);
    if (!Number.isInteger(n)) v.issues.push(`${path}: 정수여야 합니다`);
    return n;
  };

  const config: ChiselHarvestConfig = {
    targeting: {
      minReachMeters: v.positive(t.minReachMeters, 'targeting.minReachMeters'),
      maxReachMeters: v.positive(t.maxReachMeters, 'targeting.maxReachMeters'),
      horizonAssistPitchMinDeg: v.number(t.horizonAssistPitchMinDeg, 'targeting.horizonAssistPitchMinDeg', -89, 0),
      horizonAssistPitchMaxDeg: v.number(t.horizonAssistPitchMaxDeg, 'targeting.horizonAssistPitchMaxDeg', 0, 89),
      horizonAssistDownwardOffsetDeg: v.number(t.horizonAssistDownwardOffsetDeg, 'targeting.horizonAssistDownwardOffsetDeg', 0, 60),
      assistSphereRadiusMeters: v.positive(t.assistSphereRadiusMeters, 'targeting.assistSphereRadiusMeters'),
      assistSweepStepMeters: v.positive(t.assistSweepStepMeters, 'targeting.assistSweepStepMeters'),
      scoreWeightDistance: v.number(t.scoreWeightDistance, 'targeting.scoreWeightDistance', 0, 1),
      scoreWeightAlignment: v.number(t.scoreWeightAlignment, 'targeting.scoreWeightAlignment', 0, 1),
      scoreWeightCracked: v.number(t.scoreWeightCracked, 'targeting.scoreWeightCracked', 0, 1),
      tileReachMinMeters: v.positive(t.tileReachMinMeters, 'targeting.tileReachMinMeters'),
      tileReachMaxMeters: v.positive(t.tileReachMaxMeters, 'targeting.tileReachMaxMeters'),
      tileStickyMarginMeters: v.number(t.tileStickyMarginMeters, 'targeting.tileStickyMarginMeters', 0, 0.5),
    },
    impactFeel: {
      crackStages: int(f.crackStages, 'impactFeel.crackStages', 2, 6),
      chipCountMin: int(f.chipCountMin, 'impactFeel.chipCountMin', 0, 32),
      chipCountMax: int(f.chipCountMax, 'impactFeel.chipCountMax', 0, 32),
      sparkCountPerStrike: int(f.sparkCountPerStrike, 'impactFeel.sparkCountPerStrike', 0, 64),
    },
    hammerTimeline: {
      windupBaseSec: v.positive(h.windupBaseSec, 'hammerTimeline.windupBaseSec'),
      windupMinSec: v.positive(h.windupMinSec, 'hammerTimeline.windupMinSec'),
      windupMaxSec: v.positive(h.windupMaxSec, 'hammerTimeline.windupMaxSec'),
      strikeSec: v.positive(h.strikeSec, 'hammerTimeline.strikeSec'),
      hitstopCrackSec: v.number(h.hitstopCrackSec, 'hammerTimeline.hitstopCrackSec', 0, MAX_HITSTOP_SEC),
      hitstopShatterSec: v.number(h.hitstopShatterSec, 'hammerTimeline.hitstopShatterSec', 0, MAX_HITSTOP_SEC),
      recoveryMinSec: v.positive(h.recoveryMinSec, 'hammerTimeline.recoveryMinSec'),
      inputBufferSec: v.number(h.inputBufferSec, 'hammerTimeline.inputBufferSec', 0, 1),
      reboundShare: v.number(h.reboundShare, 'hammerTimeline.reboundShare', 0.05, 0.9),
      steamVentShare: v.number(h.steamVentShare, 'hammerTimeline.steamVentShare', 0, 0.9),
      reloadShare: v.number(h.reloadShare, 'hammerTimeline.reloadShare', 0.1, 0.95),
    },
    impactJuice: {
      windupCameraPitchDeg: v.number(j.windupCameraPitchDeg, 'impactJuice.windupCameraPitchDeg', 0, 5),
      strikePitchDeg: v.number(j.strikePitchDeg, 'impactJuice.strikePitchDeg', -10, 0),
      strikeRollDeg: v.number(j.strikeRollDeg, 'impactJuice.strikeRollDeg', 0, 5),
      shatterPitchDeg: v.number(j.shatterPitchDeg, 'impactJuice.shatterPitchDeg', -10, 0),
      shatterShakeDurationSec: v.number(j.shatterShakeDurationSec, 'impactJuice.shatterShakeDurationSec', 0, 1),
      shatterShakeAmplitudeDeg: v.number(j.shatterShakeAmplitudeDeg, 'impactJuice.shatterShakeAmplitudeDeg', 0, 5),
      shatterShakeHz: v.positive(j.shatterShakeHz, 'impactJuice.shatterShakeHz'),
      punchRecoveryLambda: v.positive(j.punchRecoveryLambda, 'impactJuice.punchRecoveryLambda'),
      fovStrikePunchDeg: v.number(j.fovStrikePunchDeg, 'impactJuice.fovStrikePunchDeg', 0, 20),
      fovShatterPunchDeg: v.number(j.fovShatterPunchDeg, 'impactJuice.fovShatterPunchDeg', 0, 20),
      fovWindupWidenDeg: v.number(j.fovWindupWidenDeg, 'impactJuice.fovWindupWidenDeg', 0, 10),
      fovSpringDampingRatio: v.number(j.fovSpringDampingRatio, 'impactJuice.fovSpringDampingRatio', 0.1, 2),
      impactPunchBackMeters: v.number(j.impactPunchBackMeters, 'impactJuice.impactPunchBackMeters', 0, 0.2),
      shatterPunchScale: v.number(j.shatterPunchScale, 'impactJuice.shatterPunchScale', 1, 4),
      groundFlashDurationSec: v.positive(j.groundFlashDurationSec, 'impactJuice.groundFlashDurationSec'),
      groundFlashRadiusMeters: v.positive(j.groundFlashRadiusMeters, 'impactJuice.groundFlashRadiusMeters'),
      tileBounceCenterMeters: v.number(j.tileBounceCenterMeters, 'impactJuice.tileBounceCenterMeters', -0.2, 0),
      tileBounceNeighborMeters: v.number(j.tileBounceNeighborMeters, 'impactJuice.tileBounceNeighborMeters', 0, 0.2),
      tileBounceNeighborRadiusMeters: v.number(j.tileBounceNeighborRadiusMeters, 'impactJuice.tileBounceNeighborRadiusMeters', 0, 4),
      tileBounceSpringHz: v.positive(j.tileBounceSpringHz, 'impactJuice.tileBounceSpringHz'),
      tileBounceDampingRatio: v.number(j.tileBounceDampingRatio, 'impactJuice.tileBounceDampingRatio', 0.05, 1),
      tileBounceWaveSpeedMps: v.positive(j.tileBounceWaveSpeedMps, 'impactJuice.tileBounceWaveSpeedMps'),
      flashColor: v.string(j.flashColor, 'impactJuice.flashColor'),
      flashIntensity: v.positive(j.flashIntensity, 'impactJuice.flashIntensity'),
      flashDurationSec: v.positive(j.flashDurationSec, 'impactJuice.flashDurationSec'),
      flashDistanceMeters: v.positive(j.flashDistanceMeters, 'impactJuice.flashDistanceMeters'),
      tileSquashScaleY: v.number(j.tileSquashScaleY, 'impactJuice.tileSquashScaleY', 0.3, 1),
      tileSquashSpringHz: v.positive(j.tileSquashSpringHz, 'impactJuice.tileSquashSpringHz'),
      tileSquashDampingRatio: v.number(j.tileSquashDampingRatio, 'impactJuice.tileSquashDampingRatio', 0.05, 1),
      shatterEmberCount: int(j.shatterEmberCount, 'impactJuice.shatterEmberCount', 0, 96),
      shatterDustCount: int(j.shatterDustCount, 'impactJuice.shatterDustCount', 0, 64),
      shockwaveRingRadiusMeters: v.positive(j.shockwaveRingRadiusMeters, 'impactJuice.shockwaveRingRadiusMeters'),
      shockwaveRingDurationSec: v.positive(j.shockwaveRingDurationSec, 'impactJuice.shockwaveRingDurationSec'),
      shatterDustRingRadiusMeters: v.positive(j.shatterDustRingRadiusMeters, 'impactJuice.shatterDustRingRadiusMeters'),
    },
    hammerSwing: {
      windupRaiseMeters: vec3(w.windupRaiseMeters, 'hammerSwing.windupRaiseMeters'),
      windupWristBackDeg: v.number(w.windupWristBackDeg, 'hammerSwing.windupWristBackDeg', 0, 90),
      strikePitchDeg: v.number(w.strikePitchDeg, 'hammerSwing.strikePitchDeg', -120, 0),
      strikeRollDeg: v.number(w.strikeRollDeg, 'hammerSwing.strikeRollDeg', -60, 60),
      strikeReachMeters: vec3(w.strikeReachMeters, 'hammerSwing.strikeReachMeters'),
      trailDurationSec: v.positive(w.trailDurationSec, 'hammerSwing.trailDurationSec'),
      trailColor: v.string(w.trailColor, 'hammerSwing.trailColor'),
      trailColorBack: v.string(w.trailColorBack, 'hammerSwing.trailColorBack'),
      windupPitchRad: v.number(w.windupPitchRad, 'hammerSwing.windupPitchRad', 0, 2),
      strikePitchRad: v.number(w.strikePitchRad, 'hammerSwing.strikePitchRad', -2, 0),
      windupRiseSec: v.positive(w.windupRiseSec, 'hammerSwing.windupRiseSec'),
      apexHoldSec: v.number(w.apexHoldSec, 'hammerSwing.apexHoldSec', 0, 0.5),
      apexHoldShatterSec: v.number(w.apexHoldShatterSec, 'hammerSwing.apexHoldShatterSec', 0, 0.5),
      pullOutSec: v.positive(w.pullOutSec, 'hammerSwing.pullOutSec'),
      shatterSwingPower: v.number(w.shatterSwingPower, 'hammerSwing.shatterSwingPower', 1, 3),
      reboundLiftMeters: v.number(w.reboundLiftMeters, 'hammerSwing.reboundLiftMeters', 0, 0.3),
    },
    shatterPhysics: {
      shardPoolSize: int(s.shardPoolSize, 'shatterPhysics.shardPoolSize', 1, 512),
      shardsPerNodeMin: int(s.shardsPerNodeMin, 'shatterPhysics.shardsPerNodeMin', 1, 64),
      shardsPerNodeMax: int(s.shardsPerNodeMax, 'shatterPhysics.shardsPerNodeMax', 1, 64),
      radialImpulseMin: v.number(s.radialImpulseMin, 'shatterPhysics.radialImpulseMin', 0, 50),
      radialImpulseMax: v.number(s.radialImpulseMax, 'shatterPhysics.radialImpulseMax', 0, 50),
      upwardImpulseBias: v.number(s.upwardImpulseBias, 'shatterPhysics.upwardImpulseBias', 0, 50),
      angularImpulseMax: v.number(s.angularImpulseMax, 'shatterPhysics.angularImpulseMax', 0, 100),
      shardLifetimeSec: v.positive(s.shardLifetimeSec, 'shatterPhysics.shardLifetimeSec'),
      shardFadeDurationSec: v.positive(s.shardFadeDurationSec, 'shatterPhysics.shardFadeDurationSec'),
      shardSizeRatio: v.number(s.shardSizeRatio, 'shatterPhysics.shardSizeRatio', 0.02, 1),
    },
    orePickup: {
      popUpDelaySec: v.positive(o.popUpDelaySec, 'orePickup.popUpDelaySec'),
      popUpVelocityYMin: v.positive(o.popUpVelocityYMin, 'orePickup.popUpVelocityYMin'),
      popUpVelocityYMax: v.positive(o.popUpVelocityYMax, 'orePickup.popUpVelocityYMax'),
      popUpSpreadRadius: v.number(o.popUpSpreadRadius, 'orePickup.popUpSpreadRadius', 0, 5),
      magnetAccel: v.positive(o.magnetAccel, 'orePickup.magnetAccel'),
      magnetMaxSpeed: v.positive(o.magnetMaxSpeed, 'orePickup.magnetMaxSpeed'),
      collectDistanceMeters: v.positive(o.collectDistanceMeters, 'orePickup.collectDistanceMeters'),
      intakeOffsetMeters: v.number(o.intakeOffsetMeters, 'orePickup.intakeOffsetMeters', 0, 1),
      magnetLateralDampingLambda: v.number(o.magnetLateralDampingLambda, 'orePickup.magnetLateralDampingLambda', 0, 50),
      orePoolSize: int(o.orePoolSize, 'orePickup.orePoolSize', 1, 1024),
      comboWindowSec: v.positive(o.comboWindowSec, 'orePickup.comboWindowSec'),
      strandedRecheckSec: v.positive(o.strandedRecheckSec, 'orePickup.strandedRecheckSec'),
      cargoFullAlertCooldownSec: v.positive(o.cargoFullAlertCooldownSec, 'orePickup.cargoFullAlertCooldownSec'),
    },
    tierEvolution: {
      tier2UnlockPowerLevel: int(e.tier2UnlockPowerLevel, 'tierEvolution.tier2UnlockPowerLevel', 1, 100),
      tier3UnlockPowerLevel: int(e.tier3UnlockPowerLevel, 'tierEvolution.tier3UnlockPowerLevel', 1, 100),
      tier3SplashRadiusMeters: v.positive(e.tier3SplashRadiusMeters, 'tierEvolution.tier3SplashRadiusMeters'),
      tier3SplashDamageRatio: v.number(e.tier3SplashDamageRatio, 'tierEvolution.tier3SplashDamageRatio', 0, 1),
    },
    audio: {
      stage1HighPassCutoffHz: v.number(a.stage1HighPassCutoffHz, 'audio.stage1HighPassCutoffHz', 140, 2000),
      highPassQ: v.positive(a.highPassQ, 'audio.highPassQ'),
      pitchJitterRange: v.number(a.pitchJitterRange, 'audio.pitchJitterRange', 0, 0.5),
      masterGain: v.number(a.masterGain, 'audio.masterGain', 0, 1),
    },
  };

  // 교차 규칙
  const tg = config.targeting;
  if (tg.minReachMeters >= tg.maxReachMeters) v.issues.push('targeting: minReachMeters < maxReachMeters여야 합니다');
  if (tg.horizonAssistPitchMinDeg >= tg.horizonAssistPitchMaxDeg) v.issues.push('targeting: 보정 Pitch 최소 < 최대여야 합니다');
  if (tg.tileReachMinMeters >= tg.tileReachMaxMeters) v.issues.push('targeting: tileReachMinMeters < tileReachMaxMeters여야 합니다');
  const hl = config.hammerTimeline;
  if (hl.windupMinSec > hl.windupMaxSec) v.issues.push('hammerTimeline: windupMinSec ≤ windupMaxSec여야 합니다');
  if (hl.hitstopCrackSec > hl.hitstopShatterSec) v.issues.push('hammerTimeline: 균열 히트스톱 ≤ 파괴 히트스톱이어야 합니다 (파괴 타격이 더 확실히 멈춘다)');
  if (hl.steamVentShare >= hl.reloadShare) v.issues.push('hammerTimeline: 증기 분출이 피스톤 재장전보다 먼저여야 합니다');
  const ij = config.impactJuice;
  if (!/^#[0-9A-Fa-f]{6}$/.test(ij.flashColor)) v.issues.push(`impactJuice.flashColor: #RRGGBB 형식이어야 합니다 (${ij.flashColor})`);
  if (ij.shatterPitchDeg > ij.strikePitchDeg) v.issues.push('impactJuice: 파괴 펀치가 일반 타격 펀치보다 강해야 합니다');
  if (config.impactFeel.chipCountMin > config.impactFeel.chipCountMax) v.issues.push('impactFeel: chipCountMin ≤ chipCountMax여야 합니다');
  if (!/^#[0-9A-Fa-f]{6}$/.test(config.hammerSwing.trailColor)) v.issues.push('hammerSwing.trailColor: #RRGGBB 형식이어야 합니다');
  if (!/^#[0-9A-Fa-f]{6}$/.test(config.hammerSwing.trailColorBack)) v.issues.push('hammerSwing.trailColorBack: #RRGGBB 형식이어야 합니다');
  if (config.impactJuice.fovShatterPunchDeg < config.impactJuice.fovStrikePunchDeg * 1.5 - 1e-9) v.issues.push('impactJuice.fovShatterPunchDeg: 막타 FOV 펀치는 일반의 1.5배 이상이어야 합니다');
  if (config.impactJuice.shatterPunchScale < 1.5) v.issues.push('impactJuice.shatterPunchScale: 1.5 이상이어야 합니다');
  if (config.hammerTimeline.hitstopShatterSec < config.hammerTimeline.hitstopCrackSec * 1.5 - 1e-9) v.issues.push('hammerTimeline.hitstopShatterSec: 막타 히트스톱은 일반의 1.5배 이상이어야 합니다');
  const sp = config.shatterPhysics;
  if (sp.shardsPerNodeMin > sp.shardsPerNodeMax) v.issues.push('shatterPhysics: shardsPerNodeMin ≤ shardsPerNodeMax여야 합니다');
  if (sp.shardsPerNodeMax > sp.shardPoolSize) v.issues.push('shatterPhysics: 노드당 최대 파편 수가 풀 크기보다 큽니다');
  if (sp.radialImpulseMin > sp.radialImpulseMax) v.issues.push('shatterPhysics: radialImpulseMin ≤ radialImpulseMax여야 합니다');
  const op = config.orePickup;
  if (op.popUpVelocityYMin > op.popUpVelocityYMax) v.issues.push('orePickup: popUpVelocityYMin ≤ Max여야 합니다');
  const te = config.tierEvolution;
  if (te.tier2UnlockPowerLevel >= te.tier3UnlockPowerLevel) v.issues.push('tierEvolution: Tier 2 해금 레벨 < Tier 3 해금 레벨이어야 합니다');
  // 밸런스 파일의 ChiselPower 시각 티어 레벨 [1, 4, 7]과 일치해야 한다 (같은 숫자를 두 곳에서 다르게 쓰지 않도록)
  try {
    const tierLevels = findUpgrade(loadStage1BalanceConfig(), 'ChiselPower').visualTierLevels;
    if (tierLevels && (tierLevels[1] !== te.tier2UnlockPowerLevel || tierLevels[2] !== te.tier3UnlockPowerLevel)) {
      v.issues.push(`tierEvolution 해금 레벨(${te.tier2UnlockPowerLevel}, ${te.tier3UnlockPowerLevel})이 stage1.balance.json ChiselPower.visualTierLevels(${tierLevels.join(', ')})와 다릅니다`);
    }
  } catch (error) {
    v.issues.push(`stage1.balance.json 교차 확인 실패: ${(error as Error).message}`);
  }
  // 1단계 오디오 대역 프로필의 하이패스와 같아야 한다 (서브베이스 차단 일관성)
  const bandHz = AUDIO_BAND_PROFILES.Stage1_HighCrispOnly.highpassHz;
  if (config.audio.stage1HighPassCutoffHz < bandHz) {
    v.issues.push(`audio.stage1HighPassCutoffHz(${config.audio.stage1HighPassCutoffHz})가 1단계 대역 하이패스(${bandHz}Hz)보다 낮습니다`);
  }

  v.finish('chisel_harvest.config.json');
  return deepFreeze(config);
}

let cached: ChiselHarvestConfig | null = null;

export function loadChiselHarvestConfig(): ChiselHarvestConfig {
  cached ??= parseChiselHarvestConfig(rawChisel);
  return cached;
}
