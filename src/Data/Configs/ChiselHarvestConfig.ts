import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { findUpgrade, loadStage1BalanceConfig } from './ConfigLoader.ts';
import { AUDIO_BAND_PROFILES } from '../../Audio/AudioBandProfiles.ts';
import rawChisel from './chisel_harvest.config.json' with { type: 'json' };

/**
 * 공압 마이크로 치즐 채굴 설정 (chisel_harvest.config.json).
 * 명세 JSON 외 추가 키: 조준 점수 가중치·구체 이동 간격, 카메라 펀치 복귀 속도, 부스러기·스파크 수,
 * 파편 크기 비율, 흡입구 오프셋·수직 감쇠·원석 풀 크기·콤보 시간·만재 재확인 주기, 오디오 Q·음량.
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
  };
  readonly impactFeel: {
    readonly hitstopDurationSec: number;
    readonly cameraPunchPosMeters: number;
    readonly cameraPunchPitchDeg: number;
    readonly shatterPunchMultiplier: number;
    readonly crackStages: number;
    readonly cameraPunchRecoveryLambda: number;
    readonly chipCountPerStrike: number;
    readonly sparkCountPerStrike: number;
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

/** 마이크로 히트스톱 상한: 루프 템포를 해치지 않도록 0.02초 이하만 허용. */
export const MAX_HITSTOP_SEC = 0.02;

export function parseChiselHarvestConfig(raw: unknown): ChiselHarvestConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const t = v.section(r.targeting, 'targeting');
  const f = v.section(r.impactFeel, 'impactFeel');
  const s = v.section(r.shatterPhysics, 'shatterPhysics');
  const o = v.section(r.orePickup, 'orePickup');
  const e = v.section(r.tierEvolution, 'tierEvolution');
  const a = v.section(r.audio, 'audio');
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
    },
    impactFeel: {
      hitstopDurationSec: v.number(f.hitstopDurationSec, 'impactFeel.hitstopDurationSec', 0, MAX_HITSTOP_SEC),
      cameraPunchPosMeters: v.number(f.cameraPunchPosMeters, 'impactFeel.cameraPunchPosMeters', 0, 0.05),
      cameraPunchPitchDeg: v.number(f.cameraPunchPitchDeg, 'impactFeel.cameraPunchPitchDeg', 0, 3),
      shatterPunchMultiplier: v.number(f.shatterPunchMultiplier, 'impactFeel.shatterPunchMultiplier', 1, 4),
      crackStages: int(f.crackStages, 'impactFeel.crackStages', 2, 6),
      cameraPunchRecoveryLambda: v.positive(f.cameraPunchRecoveryLambda, 'impactFeel.cameraPunchRecoveryLambda'),
      chipCountPerStrike: int(f.chipCountPerStrike, 'impactFeel.chipCountPerStrike', 0, 32),
      sparkCountPerStrike: int(f.sparkCountPerStrike, 'impactFeel.sparkCountPerStrike', 0, 64),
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
