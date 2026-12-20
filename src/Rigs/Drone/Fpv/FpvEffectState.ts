import type { GameEventBus } from '../../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../../Core/Events/Signal.ts';
import { dampScalar } from '../../../Core/Formulas/Damping.ts';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';

/** 게이지 표시 상태 (HUD 색·문구). 비율만으로 결정되는 순수 함수. */
export interface GaugeVisualState {
  readonly ratio: number;
  readonly isWarning: boolean;
  readonly color: string;
}

export function gaugeVisualState(current: number, max: number, warningRatio: number): GaugeVisualState {
  const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0;
  const isWarning = ratio <= warningRatio;
  return {
    ratio,
    isWarning,
    color: isWarning ? VolcanicPaletteTokens.HeatDangerOrange.hex.min : VolcanicPaletteTokens.RestorationCyan.hex.min,
  };
}

/**
 * 열기 구역 배율 → 열기 연출 강도 (0~1). 구역 설정에 ambientHeatVfxIntensity가 없을 때의 대체 환산.
 *   intensity = clamp((heat − 1) / (maxHeat − 1), 0, 1)
 */
export function heatIntensityFromMultiplier(heatMultiplier: number, maxHeatMultiplier: number): number {
  if (maxHeatMultiplier <= 1) return heatMultiplier > 1 ? 1 : 0;
  return Math.max(0, Math.min(1, (heatMultiplier - 1) / (maxHeatMultiplier - 1)));
}

/** Step 4 명세 수식: uHeatIntensity = max(ambientHeatVfxIntensity, IsWarningState ? warningHeat : 0) */
export function evaluateHeatUniform(ambientHeatVfxIntensity: number, isWarning: boolean, warningHeatIntensity: number): number {
  return Math.max(ambientHeatVfxIntensity, isWarning ? warningHeatIntensity : 0);
}

/** Step 4 명세 수식: uWarningPulse = IsWarningState ? 0.5 + 0.5·sin(time × ω) : 0 */
export function evaluateWarningPulse(isWarning: boolean, timeSec: number, radPerSec: number): number {
  return isWarning ? 0.5 + 0.5 * Math.sin(timeSec * radPerSec) : 0;
}

/** 귀환·냉각제 시퀀스가 잠깐 덮어쓰는 피드 연출 (0~1). */
export interface FeedSequenceOverrides {
  /** 신호 두절 노이즈·스캔라인 왜곡 (긴급 회수). */
  staticAmount: number;
  /** 화면 암전. */
  blackout: number;
  /** 제염 세척: 재·열기 노이즈를 걷어 낸다 (1 = 완전히 맑음). */
  wash: number;
  /** 냉각제 청록 성에. */
  frost: number;
  /** 1이면 uWarningPulse를 1.0으로 고정 (긴급 회수). */
  forcePulse: number;
  /** Step 5 콘솔 링크 동기화 글리치 (1 → 0): 수평 동기 롤·찢김·RGB 분리. */
  syncGlitch: number;
}

/**
 * FPV 후처리 유니폼의 목표값과 현재값 (WebGL 없이 검증 가능한 순수 상태).
 * EventBus(GaugeState, ZoneHeatChanged)만 구독한다.
 *   heat  = max(구역 고유 열기(댐핑), 경고 ? 0.55 : 0)
 *   pulse = 경고 ? 0.5 + 0.5·sin(t × 8) : 0
 */
export class FpvEffectState {
  /** uHeatIntensity 최종값. */
  heat = 0;
  /** 경고 테두리 글로우 양 (댐핑). */
  warning = 0;
  /** uWarningPulse 최종값. */
  pulse = 0;
  ambient = 0;
  ambientTarget = 0;
  warningTarget = 0;
  isWarning = false;
  readonly overrides: FeedSequenceOverrides = { staticAmount: 0, blackout: 0, wash: 0, frost: 0, forcePulse: 0, syncGlitch: 0 };

  private readonly fpv: DroneRigConfig['fpv'];
  private readonly warningRatio: number;
  private readonly maxHeatMultiplier: number;
  private readonly unsubscribers: Unsubscribe[] = [];

  constructor(bus: GameEventBus, config: DroneRigConfig, maxHeatMultiplier: number) {
    this.fpv = config.fpv;
    this.warningRatio = config.gaugeWarningRatio;
    this.maxHeatMultiplier = maxHeatMultiplier;
    this.unsubscribers.push(
      bus.subscribe('GaugeState', (e) => {
        this.isWarning = e.isDepleted || gaugeVisualState(e.current, e.max, this.warningRatio).isWarning;
        this.warningTarget = this.isWarning ? 1 : 0;
      }),
      bus.subscribe('ZoneHeatChanged', (e) => {
        this.ambientTarget = e.ambientHeatVfxIntensity ?? heatIntensityFromMultiplier(e.heatMultiplier, this.maxHeatMultiplier);
      }),
    );
  }

  /** 구역 열기·경고를 즉시 목표값으로 맞춘다 (출격 시작·검증용). */
  snap(): void {
    this.ambient = this.ambientTarget;
    this.warning = this.warningTarget;
  }

  update(dt: number, timeSec: number): void {
    const lambda = this.fpv.effectResponseLambda;
    this.ambient = dampScalar(this.ambient, this.ambientTarget, lambda, dt);
    this.warning = dampScalar(this.warning, this.warningTarget, lambda, dt);
    const o = this.overrides;
    const wash = 1 - o.wash;
    this.heat = evaluateHeatUniform(this.ambient, this.isWarning, this.fpv.warningHeatIntensity) * wash;
    this.pulse = o.forcePulse > 0 ? 1 : evaluateWarningPulse(this.isWarning, timeSec, this.fpv.warningPulseRadPerSec);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
  }
}

/** 대규모 개편 HUD 열기 배지: 배율 1.0 이하 = 안전, 2.0 미만 = 고열, 그 이상 = 위험 (문구에 실제 배율을 붙인다: "고열 1.6x"). */
export type HeatBadgeLevel = 'safe' | 'hot' | 'danger';

export function heatBadge(heatMultiplier: number): { level: HeatBadgeLevel; text: string } {
  const level: HeatBadgeLevel = heatMultiplier <= 1 + 1e-9 ? 'safe' : heatMultiplier < 2 ? 'hot' : 'danger';
  const label = level === 'safe' ? '안전' : level === 'hot' ? '고열' : '위험';
  return { level, text: `${label} ${heatMultiplier.toFixed(1)}x` };
}
