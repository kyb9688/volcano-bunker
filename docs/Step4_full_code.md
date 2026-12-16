# Step 4 생성·수정 파일 전체 코드 (커밋 77591b4 + 474812b)

## 수정 — `src/Audio/Stage1ChiselAudio.ts` (226줄)

```ts
import { evaluateComboPitchRatio } from '../Core/Formulas/HarvestFormulas.ts';
import type { RandomSource } from '../Core/Formulas/SeededRandom.ts';
import type { ChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';

/**
 * 1단계 공압 치즐 절차적 고음역 타격음 합성기 (외부 에셋 없음).
 * 그래프: [각 음원] → 마스터 음량 → 하이패스(140Hz, Q 0.7) → 출력.
 * 하이패스는 최종 출력 직전 단 하나의 통로라, 어떤 효과음도 140Hz 아래(서브베이스)를 내보낼 수 없다.
 * BaseAudioContext를 받으므로 OfflineAudioContext로 렌더해 주파수 성분을 검증할 수 있다.
 */
export class Stage1ChiselAudio {
  readonly input: GainNode;
  readonly highPass: BiquadFilterNode;

  private readonly ctx: BaseAudioContext;
  private readonly cfg: ChiselHarvestConfig['audio'];
  private readonly rng: RandomSource;
  private readonly noise: AudioBuffer;

  constructor(ctx: BaseAudioContext, destination: AudioNode, config: ChiselHarvestConfig['audio'], rng: RandomSource = Math.random) {
    this.ctx = ctx;
    this.cfg = config;
    this.rng = rng;
    this.input = ctx.createGain();
    this.input.gain.value = config.masterGain;
    this.highPass = ctx.createBiquadFilter();
    this.highPass.type = 'highpass';
    this.highPass.frequency.value = config.stage1HighPassCutoffHz;
    this.highPass.Q.value = config.highPassQ;
    this.input.connect(this.highPass);
    this.highPass.connect(destination);
    // 1초짜리 백색 잡음을 한 번 만들어 모든 잡음 음원이 나눠 쓴다
    const length = Math.floor(ctx.sampleRate);
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = this.rng() * 2 - 1;
  }

  /** '톡!': 짧은 금속 임팩트(900 → 320Hz, 0.045s) + 압축 공기 배출 잡음(1800Hz 대역, 0.035s), ±8% 피치 흔들림. */
  playChiselStrike(crackStage: 1 | 2, when = this.ctx.currentTime): void {
    const j = this.jitter();
    const bright = crackStage === 2 ? 1.06 : 1;
    const peak = crackStage === 2 ? 0.62 : 0.5;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(900 * j * bright, when);
    osc.frequency.exponentialRampToValueAtTime(320 * j * bright, when + 0.045);
    this.envelope(osc, when, 0.002, 0.045, peak);
    // 금속 배음 (짧은 삼각파)
    const ping = this.ctx.createOscillator();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(2700 * j * bright, when);
    this.envelope(ping, when, 0.001, 0.03, peak * 0.22);
    this.noiseBurst(when, 0.035, 'bandpass', 1800 * j, 1.3, peak * 0.55);
  }

  /** '바사삭!': 다중 파편 크랙 잡음 버스트(0.14s) + 유리·세라믹 파열 핑 3음(2200~3800Hz) + 압축 공기 릴리즈 '칙!'. */
  playNodeShatter(when = this.ctx.currentTime): void {
    // 잘게 부서지는 크랙: 0.14초 안에 짧은 잡음 알갱이 7개
    for (let i = 0; i < 7; i++) {
      const t = when + (i / 7) * 0.14 + this.rng() * 0.012;
      this.noiseBurst(t, 0.018 + this.rng() * 0.02, 'bandpass', 1500 + this.rng() * 3200, 1.6, 0.42 * (1 - i / 9));
    }
    this.noiseBurst(when, 0.14, 'highpass', 900, 0.7, 0.3);
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2200 + this.rng() * 1600, when + i * 0.012);
      this.envelope(osc, when + i * 0.012, 0.001, 0.22 + this.rng() * 0.08, 0.16);
    }
    // '칙!' 압축 공기 릴리즈
    this.noiseBurst(when + 0.05, 0.18, 'bandpass', 4500, 0.8, 0.22, 0.03);
  }

  /** 맑은 결정 수거 차임 (1100Hz에서 연속 수거마다 반음씩 상승). */
  playOreCollect(comboIndex: number, when = this.ctx.currentTime): void {
    const f = 1100 * evaluateComboPitchRatio(comboIndex);
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, when);
    this.envelope(osc, when, 0.003, 0.2, 0.28);
    const over = this.ctx.createOscillator();
    over.type = 'sine';
    over.frequency.setValueAtTime(f * 2.01, when);
    this.envelope(over, when, 0.002, 0.12, 0.09);
  }

  /** 적재함 만재 경고: 440Hz 짧은 이중 펄스. */
  playCargoFullBuzz(when = this.ctx.currentTime): void {
    for (const offset of [0, 0.15]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(440, when + offset);
      const soften = this.ctx.createBiquadFilter();
      soften.type = 'lowpass';
      soften.frequency.value = 2400;
      osc.connect(soften);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0, when + offset);
      gain.gain.linearRampToValueAtTime(0.16, when + offset + 0.005);
      gain.gain.setValueAtTime(0.16, when + offset + 0.085);
      gain.gain.linearRampToValueAtTime(0, when + offset + 0.1);
      soften.connect(gain);
      gain.connect(this.input);
      osc.start(when + offset);
      osc.stop(when + offset + 0.11);
    }
  }

  // ───────────── Step 4: 외부 탐사·게이지·귀환 효과음 (모두 같은 140Hz 하이패스 통로) ─────────────

  /** 티어 부족 '깡!': 비조화 금속 공명 2음(1250·3170Hz, 0.18s) + 고음 긁힘. */
  playBlockedClank(when = this.ctx.currentTime): void {
    const j = this.jitter();
    for (const [freq, peak, decay] of [[1250, 0.42, 0.18], [3170, 0.2, 0.12], [4630, 0.08, 0.07]] as const) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * j, when);
      this.envelope(osc, when, 0.001, decay, peak);
    }
    this.noiseBurst(when, 0.03, 'highpass', 4000, 0.7, 0.25);
  }

  /** 게이지 경고 비프: 1320Hz 부드러운 사각파 0.08s. */
  playLowGaugeBeep(when = this.ctx.currentTime): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1320, when);
    const soften = this.ctx.createBiquadFilter();
    soften.type = 'lowpass';
    soften.frequency.value = 3200;
    osc.connect(soften);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(0.12, when + 0.004);
    gain.gain.setValueAtTime(0.12, when + 0.07);
    gain.gain.linearRampToValueAtTime(0, when + 0.08);
    soften.connect(gain);
    gain.connect(this.input);
    osc.start(when);
    osc.stop(when + 0.09);
  }

  /** 스캐너 '위잉-': 600 → 2400Hz 상승 사인 0.42s + 반짝이는 고음 꼬리. */
  playScannerPulse(when = this.ctx.currentTime): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(600, when);
    osc.frequency.exponentialRampToValueAtTime(2400, when + 0.42);
    this.envelope(osc, when, 0.02, 0.42, 0.22);
    const shimmer = this.ctx.createOscillator();
    shimmer.type = 'triangle';
    shimmer.frequency.setValueAtTime(3600, when + 0.3);
    this.envelope(shimmer, when + 0.3, 0.01, 0.5, 0.06);
  }

  /** 냉각제 '치익-': 고역 잡음 0.6s, 서서히 잦아듦. */
  playCoolantHiss(when = this.ctx.currentTime): void {
    this.noiseBurst(when, 0.6, 'highpass', 3000, 0.6, 0.32, 0.02);
    const ping = this.ctx.createOscillator();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(2100, when);
    this.envelope(ping, when, 0.002, 0.08, 0.12);
  }

  /** 제염 에어 분사 '쉬이익': 2.5kHz 대역 잡음이 부풀었다 빠지는 duration초. */
  playDeconSpray(duration: number, when = this.ctx.currentTime): void {
    this.noiseBurst(when, duration, 'bandpass', 2500, 0.9, 0.34, duration * 0.25);
    this.noiseBurst(when + 0.05, duration * 0.9, 'highpass', 5200, 0.7, 0.14, duration * 0.2);
  }

  /** 통신 두절: 끊기는 하강 톤(1800 → 380Hz) + 거친 잡음 duration초, 마지막에 '툭' 끊김. */
  playSignalLoss(duration: number, when = this.ctx.currentTime): void {
    const steps = Math.max(4, Math.round(duration / 0.09));
    for (let i = 0; i < steps; i++) {
      const t = when + (i / steps) * duration;
      if (this.rng() < 0.3) continue; // 듬성듬성 끊긴다
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1800 * Math.pow(380 / 1800, i / steps), t);
      this.envelope(osc, t, 0.002, 0.05, 0.08);
    }
    this.noiseBurst(when, duration, 'highpass', 900, 0.5, 0.28, 0.01);
    const cut = this.ctx.createOscillator();
    cut.type = 'sine';
    cut.frequency.setValueAtTime(700, when + duration);
    this.envelope(cut, when + duration, 0.001, 0.05, 0.3);
  }

  private jitter(): number {
    return 1 + (this.rng() * 2 - 1) * this.cfg.pitchJitterRange;
  }

  /** 음원 → 감쇠 엔벌로프 → 마스터 입력. */
  private envelope(source: OscillatorNode | AudioBufferSourceNode, when: number, attack: number, decay: number, peak: number): void {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
    source.connect(gain);
    gain.connect(this.input);
    source.start(when);
    source.stop(when + attack + decay + 0.02);
  }

  private noiseBurst(when: number, duration: number, type: BiquadFilterType, freq: number, q: number, peak: number, attack = 0.001): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    src.connect(filter);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + attack + duration);
    filter.connect(gain);
    gain.connect(this.input);
    // 1초 잡음 버퍼를 돌려 쓰므로 긴 소리도 끊기지 않게 반복 재생
    src.loop = true;
    const offset = this.rng() * 0.8;
    src.start(when, offset);
    src.stop(when + attack + duration + 0.02);
  }
}
```

## 수정 — `src/Core/Events/GameEvents.ts` (147줄)

```ts
import type { GameState } from '../StateMachine/GameState.ts';
import type {
  ExosuitPartId,
  PartLifecycleState,
  ProcessedCurrencyType,
  RawMaterialType,
  RigStage,
} from '../../Data/Enums/index.ts';

/** 중앙 EventBus의 강타입 이벤트 페이로드. 발행 시 동결되어 구독자가 바꿀 수 없다. */

export interface GameStateChangedEvent {
  readonly previous: GameState;
  readonly current: GameState;
}

export interface ActiveRigChangedEvent {
  readonly stage: RigStage;
  readonly eyeHeightMeters: number;
}

export interface CargoUpdatedEvent {
  readonly currentLoad: number;
  readonly maxCapacity: number;
}

export interface BunkerInventoryChangedEvent {
  readonly currency: ProcessedCurrencyType;
  readonly newAmount: number;
}

export interface PartLifecycleChangedEvent {
  readonly partId: ExosuitPartId;
  readonly newState: PartLifecycleState;
}

export interface GaugeStateEvent {
  readonly current: number;
  readonly max: number;
  readonly isWarning: boolean;
  readonly isDepleted: boolean;
  /** Step 2 추가(선택): 연속 타격 열 부하 비율 0~1. HUD 열부하 바 표시용. */
  readonly heatLoadRatio?: number;
}

/** Step 2 추가: 드론이 다른 열기 구역에 들어갔을 때. FPV 열기 왜곡 강도의 입력. */
export interface ZoneHeatChangedEvent {
  readonly zoneId: string;
  readonly heatMultiplier: number;
  /** Step 4 추가(선택): 구역 고유 열기 연출 강도 0~1 (uHeatIntensity 하한). 없으면 배율에서 환산. */
  readonly ambientHeatVfxIntensity?: number;
  /** Step 4 추가(선택): HUD 표시용 구역 이름. */
  readonly displayName?: string;
}

export interface UpgradeLevelChangedEvent {
  readonly upgradeId: string;
  readonly newLevel: number;
}

/** 명세 외 추가 이벤트: 벙커 회수함(원자재 더미)이 바뀔 때. 회수함 다이제틱 표시용. */
export interface RecoveryBinChangedEvent {
  readonly material: RawMaterialType;
  readonly newAmount: number;
}

/** Step 3 추가: 적재함이 가득 차 원석을 흡입하지 못했을 때. 귀환을 유도하는 경고음·HUD 입력. */
export interface CargoFullEvent {
  readonly currentLoad: number;
  readonly maxCapacity: number;
  /** 들어가지 못하고 지면에 남은 원석 무게 합. */
  readonly strandedWeight: number;
}

/** Step 3 추가: 치즐 조준 대상이 바뀌었을 때 (null = 조준 대상 없음). 레티클 확장 표시용. */
export interface StrikeTargetChangedEvent {
  readonly nodeId: string | null;
  readonly distanceMeters: number;
  /** 'ray' = 정밀 레이캐스트, 'assist' = 수평 시선 투사 보정. */
  readonly mode: 'ray' | 'assist' | null;
}

/** Step 4 추가: 게이지 비율이 경고 기준(20%) 이하로 막 들어왔을 때 (IGaugeSystem.onWarningThresholdEntered 중계). */
export interface GaugeWarningEnteredEvent {
  readonly ratio: number;
}

/** Step 4 추가: 게이지가 0이 된 순간 (IGaugeSystem.onGaugeDepleted 중계). 긴급 강제 회수 트리거. */
export interface GaugeDepletedEvent {
  readonly heatLoad: number;
}

/** Step 4 추가: 치즐 티어가 모자라 노드가 타격을 튕겨 냈을 때 ("상위 치즐 출력 필요" 다이제틱 표시). */
export interface StrikeBlockedEvent {
  readonly nodeId: string;
  readonly requiredTier: number;
  readonly toolTier: number;
}

/** Step 4 추가: 냉각제 카트리지 사용 결과. */
export interface CoolantUsedEvent {
  readonly restoredGauge: number;
  readonly clearedHeat: number;
  readonly cartridgesLeft: number;
}

/** Step 4 추가: 파츠 스캐너 파동 발동. */
export interface ScannerPulseEvent {
  readonly originX: number;
  readonly originZ: number;
  readonly radiusMeters: number;
  readonly signalCount: number;
}

/** Step 4 추가: 귀환 시퀀스 단계 (정상 제염 / 긴급 강제 회수). */
export interface SortieReturnEvent {
  readonly kind: 'normal' | 'emergency';
  readonly phase: 'started' | 'resolved' | 'completed';
  /** resolved 이후: 회수·손실 수량과 재스폰된 파츠. */
  readonly delivered?: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly lost?: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly partsDelivered?: readonly ExosuitPartId[];
  readonly partsRespawned?: readonly ExosuitPartId[];
}

/** 이벤트 이름 → 페이로드 타입. 새 이벤트는 여기에 한 줄 추가하면 강타입으로 쓸 수 있다. */
export interface GameEventMap {
  GameStateChanged: GameStateChangedEvent;
  ActiveRigChanged: ActiveRigChangedEvent;
  CargoUpdated: CargoUpdatedEvent;
  BunkerInventoryChanged: BunkerInventoryChangedEvent;
  PartLifecycleChanged: PartLifecycleChangedEvent;
  GaugeState: GaugeStateEvent;
  UpgradeLevelChanged: UpgradeLevelChangedEvent;
  RecoveryBinChanged: RecoveryBinChangedEvent;
  ZoneHeatChanged: ZoneHeatChangedEvent;
  CargoFull: CargoFullEvent;
  StrikeTargetChanged: StrikeTargetChangedEvent;
  GaugeWarningEntered: GaugeWarningEnteredEvent;
  GaugeDepleted: GaugeDepletedEvent;
  StrikeBlocked: StrikeBlockedEvent;
  CoolantUsed: CoolantUsedEvent;
  ScannerPulse: ScannerPulseEvent;
  SortieReturn: SortieReturnEvent;
}

export type GameEventKey = keyof GameEventMap;
```

## 생성 — `src/Core/Formulas/GaugeFormulas.ts` (58줄)

```ts
/**
 * Step 4 생존 게이지 원본 수식 (순수 함수, 상태 없음).
 *   EnvDrainPerSec   = BaseDrainPerSec × ZoneHeatMultiplier / (1 + CoolingResistFactor)   ← evaluateGaugeDrainPerSec
 *   타격 1회         : HeatLoad ← min(100, HeatLoad + ActionHeatCostPerStrike)
 *   매 프레임 냉각   : HeatLoad ← max(0, HeatLoad − HeatDecayPerSec · dt)
 *   TotalDrainPerSec = EnvDrainPerSec + (HeatLoad / 100) × BaseDrainPerSec × HeatToDrainMultiplier
 *   Gauge(t + dt)    = max(0, Gauge(t) − TotalDrainPerSec · dt)
 *   냉각제           : Gauge += MaxGauge × coolantRestoreRatio (상한 MaxGauge), HeatLoad −= HeatLoad × coolantHeatClearRatio
 */

/** 열 부하 상한 (백분율 척도). */
export const MAX_HEAT_LOAD = 100;

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`${name}는 유한한 숫자여야 합니다: ${value}`);
}

export function evaluateHeatLoadAfterStrike(heatLoad: number, actionHeatCostPerStrike: number): number {
  assertFinite('heatLoad', heatLoad);
  assertFinite('actionHeatCostPerStrike', actionHeatCostPerStrike);
  return Math.min(MAX_HEAT_LOAD, heatLoad + actionHeatCostPerStrike);
}

export function evaluateHeatLoadDecay(heatLoad: number, heatDecayPerSec: number, dt: number): number {
  assertFinite('heatLoad', heatLoad);
  return Math.max(0, heatLoad - heatDecayPerSec * dt);
}

export function evaluateTotalDrainPerSec(
  envDrainPerSec: number,
  heatLoad: number,
  baseDrainPerSec: number,
  heatToDrainMultiplier: number,
): number {
  assertFinite('envDrainPerSec', envDrainPerSec);
  assertFinite('heatLoad', heatLoad);
  return envDrainPerSec + (heatLoad / MAX_HEAT_LOAD) * baseDrainPerSec * heatToDrainMultiplier;
}

export function evaluateGaugeAfterDrain(gauge: number, totalDrainPerSec: number, dt: number): number {
  assertFinite('gauge', gauge);
  return Math.max(0, gauge - totalDrainPerSec * dt);
}

/** 냉각제 1개로 회복되는 게이지 양 (상한까지만). */
export function evaluateCoolantRestore(currentGauge: number, maxGauge: number, coolantRestoreRatio: number): number {
  return Math.max(0, Math.min(maxGauge, currentGauge + maxGauge * coolantRestoreRatio) - currentGauge);
}

/** 냉각제 1개로 즉시 제거되는 열 부하. */
export function evaluateCoolantHeatClear(heatLoad: number, coolantHeatClearRatio: number): number {
  return heatLoad * coolantHeatClearRatio;
}

/** 현재 상태 그대로라면 게이지가 0이 될 때까지 남은 초 (열 부하 냉각은 무시한 보수적 추정). */
export function evaluateSecondsToDepletion(gauge: number, totalDrainPerSec: number): number {
  return totalDrainPerSec > 0 ? gauge / totalDrainPerSec : Infinity;
}
```

## 수정 — `src/Core/Formulas/index.ts` (6줄)

```ts
export * from './FormulaEvaluator.ts';
export * from './FormulaDefinition.ts';
export * from './Damping.ts';
export * from './HarvestFormulas.ts';
export * from './GaugeFormulas.ts';
export * from './SeededRandom.ts';
```

## 수정 — `src/Core/Physics/CollisionGroups.ts` (49줄)

```ts
/**
 * Rapier 충돌 그룹 (InteractionGroups = 상위 16비트 소속 | 하위 16비트 상대 필터).
 * 두 콜라이더는 (A.소속 & B.필터) && (B.소속 & A.필터)일 때만 부딪힌다.
 * Step 3: 파쇄 파편이 드론 캡슐 앞길을 막지 않도록 파편과 드론은 서로 필터에서 뺀다.
 */
export const CollisionLayer = {
  World: 1 << 0,
  Drone: 1 << 1,
  BreakableNode: 1 << 2,
  Shard: 1 << 3,
  /** Step 4: 귀환 해치 같은 센서(통과형 트리거). 드론하고만 교차를 감지한다. */
  Trigger: 1 << 4,
} as const;

export type CollisionLayer = (typeof CollisionLayer)[keyof typeof CollisionLayer];

export function interactionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export function groupsMembership(groups: number): number {
  return (groups >>> 16) & 0xffff;
}

export function groupsFilter(groups: number): number {
  return groups & 0xffff;
}

/** 두 그룹이 서로 부딪히는지 (Rapier 규칙과 같은 판정). */
export function groupsInteract(a: number, b: number): boolean {
  return (groupsMembership(a) & groupsFilter(b)) !== 0 && (groupsMembership(b) & groupsFilter(a)) !== 0;
}

const L = CollisionLayer;

/** 지면·벙커·단차 등 정적 지형. */
export const GROUPS_WORLD = interactionGroups(L.World, L.Drone | L.BreakableNode | L.Shard);
/** 드론 캡슐: 지형·파괴 노드와만 부딪힌다 (파편 통과). */
export const GROUPS_DRONE = interactionGroups(L.Drone, L.World | L.BreakableNode | L.Trigger);
/** 센서 트리거 (귀환 해치): 드론과만 교차. 지면·조준 질의(QUERY_*)에는 잡히지 않는다. */
export const GROUPS_TRIGGER = interactionGroups(L.Trigger, L.Drone);
/** 파괴 노드 (용암 기포·잔해). */
export const GROUPS_BREAKABLE_NODE = interactionGroups(L.BreakableNode, L.World | L.Drone | L.Shard);
/** 파쇄 파편: 지형·노드·다른 파편과만 부딪힌다. */
export const GROUPS_SHARD = interactionGroups(L.Shard, L.World | L.BreakableNode | L.Shard);
/** 질의용: 지형만 / 노드만 / 지형+노드. */
export const QUERY_WORLD_ONLY = interactionGroups(0xffff, L.World);
export const QUERY_NODES_ONLY = interactionGroups(0xffff, L.BreakableNode);
export const QUERY_WORLD_AND_NODES = interactionGroups(0xffff, L.World | L.BreakableNode);
```

## 수정 — `src/Data/Configs/DroneRigConfig.ts` (158줄)

```ts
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
```

## 생성 — `src/Data/Configs/ExosuitPartsConfig.ts` (110줄)

```ts
import { ALL_EXOSUIT_PARTS } from '../Enums/index.ts';
import type { ExosuitPartId } from '../Enums/index.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadExteriorZonesConfig } from './ExteriorZonesConfig.ts';
import type { ExteriorZonesConfig } from './ExteriorZonesConfig.ts';
import rawParts from './exosuit_parts.config.json' with { type: 'json' };

/** 석화 파츠 노드 위에 세우는 원거리 식별용 수직 단서. */
export const VerticalClueType = {
  ProtrudingPipeWithSteam: 'ProtrudingPipeWithSteam',
  BuriedVehicleChassis: 'BuriedVehicleChassis',
  SubstationAntennaWithLight: 'SubstationAntennaWithLight',
  ThermalLightBeam: 'ThermalLightBeam',
  ThermalLightBeamAndSteam: 'ThermalLightBeamAndSteam',
} as const;

export type VerticalClueType = (typeof VerticalClueType)[keyof typeof VerticalClueType];

export interface ExosuitPartPlacement {
  readonly partId: ExosuitPartId;
  readonly displayName: string;
  readonly spawnZoneId: string;
  readonly spawnPosition: readonly [number, number, number];
  readonly shellDurability: number;
  readonly requiredChiselTier: number;
  readonly verticalClueType: VerticalClueType;
}

export interface PartShellConfig {
  readonly heightMeters: number;
  readonly radiusMeters: number;
  readonly clueHeightMinMeters: number;
  readonly clueHeightMaxMeters: number;
}

export interface ExosuitPartsConfig {
  readonly parts: readonly ExosuitPartPlacement[];
  readonly shell: PartShellConfig;
}

export function parseExosuitPartsConfig(raw: unknown, zones: ExteriorZonesConfig = loadExteriorZonesConfig()): ExosuitPartsConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const clueTypes = Object.values(VerticalClueType) as string[];
  const parts = v.array(r.parts, 'parts').map((item, i): ExosuitPartPlacement => {
    const path = `parts[${i}]`;
    const p = v.section(item, path);
    const partId = v.string(p.partId, `${path}.partId`);
    if (!(ALL_EXOSUIT_PARTS as readonly string[]).includes(partId)) v.issues.push(`${path}.partId: 알 수 없는 파츠 ${partId}`);
    const pos = v.array(p.spawnPosition, `${path}.spawnPosition`);
    if (pos.length !== 3) v.issues.push(`${path}.spawnPosition: [x, y, z] 세 값이어야 합니다`);
    const spawnPosition = [0, 1, 2].map((k) => v.number(pos[k], `${path}.spawnPosition[${k}]`)) as [number, number, number];
    const clue = v.string(p.verticalClueType, `${path}.verticalClueType`);
    if (!clueTypes.includes(clue)) v.issues.push(`${path}.verticalClueType: ${clueTypes.join(' | ')} 중 하나여야 합니다`);
    const durability = v.positive(p.shellDurability, `${path}.shellDurability`);
    const tier = v.number(p.requiredChiselTier, `${path}.requiredChiselTier`, 1, 3);
    if (!Number.isInteger(tier)) v.issues.push(`${path}.requiredChiselTier: 정수여야 합니다`);
    return {
      partId: partId as ExosuitPartId,
      displayName: v.string(p.displayName, `${path}.displayName`),
      spawnZoneId: v.string(p.spawnZoneId, `${path}.spawnZoneId`),
      spawnPosition,
      shellDurability: durability,
      requiredChiselTier: tier,
      verticalClueType: clue as VerticalClueType,
    };
  });
  const s = v.section(r.shell, 'shell');
  const shell: PartShellConfig = {
    heightMeters: v.number(s.heightMeters, 'shell.heightMeters', 0.1, 3),
    radiusMeters: v.number(s.radiusMeters, 'shell.radiusMeters', 0.1, 3),
    clueHeightMinMeters: v.number(s.clueHeightMinMeters, 'shell.clueHeightMinMeters', 0.5, 10),
    clueHeightMaxMeters: v.number(s.clueHeightMaxMeters, 'shell.clueHeightMaxMeters', 0.5, 10),
  };
  if (shell.clueHeightMinMeters > shell.clueHeightMaxMeters) v.issues.push('shell: clueHeightMin ≤ clueHeightMax여야 합니다');

  // ── 교차 규칙: 5종 모두 정확히 한 번, 각자 선언한 구역 안, 구역 폭 안 ──
  const seen = new Set<string>();
  for (const part of parts) {
    if (seen.has(part.partId)) v.issues.push(`partId 중복: ${part.partId}`);
    seen.add(part.partId);
    const zone = zones.zones.find((z) => z.zoneId === part.spawnZoneId);
    if (!zone) {
      v.issues.push(`${part.partId}.spawnZoneId: exterior_zones.config.json에 없는 구역 ${part.spawnZoneId}`);
      continue;
    }
    const [x, y, z] = part.spawnPosition;
    const distance = -z;
    if (distance < zone.zRangeMeters[0] || distance >= zone.zRangeMeters[1]) v.issues.push(`${part.partId}: z ${z}가 ${zone.zoneId} 범위(−${zone.zRangeMeters[0]} ~ −${zone.zRangeMeters[1]})를 벗어납니다`);
    if (Math.abs(x) > zone.halfWidthMeters - zones.terrain.zoneEdgeMarginMeters) v.issues.push(`${part.partId}: x ${x}가 ${zone.zoneId} 폭(±${zone.halfWidthMeters}m) 경계에 너무 가깝습니다`);
    if (y !== 0) v.issues.push(`${part.partId}: 파츠는 지표면(y=0 기준)에 묻혀야 합니다 (수직 굴착 금지)`);
  }
  for (const id of ALL_EXOSUIT_PARTS) if (!seen.has(id)) v.issues.push(`파츠 ${id}의 배치가 없습니다 (진행 불능)`);

  v.finish('exosuit_parts.config.json');
  return deepFreeze({ parts, shell });
}

let cached: ExosuitPartsConfig | null = null;

export function loadExosuitPartsConfig(): ExosuitPartsConfig {
  cached ??= parseExosuitPartsConfig(rawParts);
  return cached;
}

export function findPartPlacement(config: ExosuitPartsConfig, partId: ExosuitPartId): ExosuitPartPlacement {
  const found = config.parts.find((p) => p.partId === partId);
  if (!found) throw new Error(`파츠 배치가 없습니다: ${partId}`);
  return found;
}
```

## 생성 — `src/Data/Configs/ExteriorZonesConfig.ts` (228줄)

```ts
import { GAUGE_WARNING_RATIO } from '../../Core/Contracts/IGaugeSystem.ts';
import { findUpgrade, loadStage1BalanceConfig } from './ConfigLoader.ts';
import type { Stage1BalanceConfig } from './ConfigSchema.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadVolcanicNodesConfig } from './VolcanicNodeConfig.ts';
import type { VolcanicNodesConfig } from './VolcanicNodeConfig.ts';
import rawZones from './exterior_zones.config.json' with { type: 'json' };

/** Step 4 외부 화산 3개 서브존 + 생존 게이지 수식 파라미터 (exterior_zones.config.json). */
export interface GaugeFormulaParams {
  readonly baseMaxGauge: number;
  readonly baseDrainPerSec: number;
  readonly actionHeatCostPerStrike: number;
  readonly heatDecayPerSec: number;
  readonly heatToDrainMultiplier: number;
  readonly coolantRestoreRatio: number;
  readonly coolantHeatClearRatio: number;
  readonly warningThresholdRatio: number;
  readonly emergencyCargoLossRatio: number;
}

export interface ReturnSequenceConfig {
  readonly hatchTriggerRadiusMeters: number;
  readonly normalDeconDurationSec: number;
  readonly emergencyStaticDurationSec: number;
  /** 긴급 회수 뒤 벙커 화면 복구 리포트 표시 시간. */
  readonly recoveryReportDurationSec: number;
  /** 해치 센서가 다시 귀환을 받으려면 드론이 이만큼 멀어져야 한다 (출격 직후 오작동 방지). */
  readonly hatchRearmDistanceMeters: number;
  /** 센서 교차 판정을 현재 위치로 다시 확인할 때 더하는 여유 (드론 캡슐 반경 이상). */
  readonly sensorPositionMarginMeters: number;
  /** 제염 시퀀스 동안 드론이 해치 속으로 내려가는 깊이. */
  readonly deconDescentMeters: number;
  readonly coolantFrostDurationSec: number;
  readonly lowGaugeBeepIntervalSec: number;
}

export interface ScannerConfig {
  readonly baseScanRadiusMeters: number;
  readonly pulseExpandDurationSec: number;
  readonly pingHighlightDurationSec: number;
  readonly cooldownSec: number;
}

export interface TerrainConfig {
  /** 지표 미세 기복의 최고-최저 차 (Step 2 카메라 댐핑 범위 0.14m 이하). */
  readonly maxReliefMeters: number;
  readonly reliefWavelengthMeters: number;
  /** 해치 주변 평탄 반경 (착륙 패드). */
  readonly hatchFlatRadiusMeters: number;
  readonly backWallZ: number;
  readonly rearBoundaryZ: number;
  readonly ridgeHeightMeters: number;
  /** 벙커 → 160m 중앙 개척로 (노드를 두지 않는 폭의 절반). */
  readonly clearLaneHalfWidthMeters: number;
  readonly nodeMinSpacingMeters: number;
  readonly partClearRadiusMeters: number;
  readonly zoneEdgeMarginMeters: number;
}

export interface LandmarksConfig {
  readonly bunkerAntennaZ: number;
  readonly bunkerAntennaHeightMeters: number;
  readonly beaconBlinkHz: number;
  readonly pylonZ: number;
  readonly pylonHeightMeters: number;
  readonly calderaZ: number;
}

export interface ExteriorZoneConfig {
  readonly zoneId: string;
  readonly displayName: string;
  /** 해치에서 −Z 방향으로 잰 거리 [시작, 끝] (m). 월드 z = −거리. */
  readonly zRangeMeters: readonly [number, number];
  readonly halfWidthMeters: number;
  readonly zoneHeatMultiplier: number;
  readonly ambientHeatVfxIntensity: number;
  /** 노드 종류 → 배치 개수. */
  readonly nodeDistribution: Readonly<Record<string, number>>;
}

export interface ExteriorZonesConfig {
  readonly gaugeFormulaParams: GaugeFormulaParams;
  readonly returnSequence: ReturnSequenceConfig;
  readonly scanner: ScannerConfig;
  readonly terrain: TerrainConfig;
  readonly landmarks: LandmarksConfig;
  readonly zones: readonly ExteriorZoneConfig[];
}

export function parseExteriorZonesConfig(
  raw: unknown,
  balance: Stage1BalanceConfig = loadStage1BalanceConfig(),
  nodes: VolcanicNodesConfig = loadVolcanicNodesConfig(),
): ExteriorZonesConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');

  const g = v.section(r.gaugeFormulaParams, 'gaugeFormulaParams');
  const ratio = (value: unknown, path: string) => v.number(value, `gaugeFormulaParams.${path}`, 0, 1);
  const gaugeFormulaParams: GaugeFormulaParams = {
    baseMaxGauge: v.positive(g.baseMaxGauge, 'gaugeFormulaParams.baseMaxGauge'),
    baseDrainPerSec: v.positive(g.baseDrainPerSec, 'gaugeFormulaParams.baseDrainPerSec'),
    actionHeatCostPerStrike: v.number(g.actionHeatCostPerStrike, 'gaugeFormulaParams.actionHeatCostPerStrike', 0, 100),
    heatDecayPerSec: v.number(g.heatDecayPerSec, 'gaugeFormulaParams.heatDecayPerSec', 0, 100),
    heatToDrainMultiplier: v.number(g.heatToDrainMultiplier, 'gaugeFormulaParams.heatToDrainMultiplier', 0, 10),
    coolantRestoreRatio: ratio(g.coolantRestoreRatio, 'coolantRestoreRatio'),
    coolantHeatClearRatio: ratio(g.coolantHeatClearRatio, 'coolantHeatClearRatio'),
    warningThresholdRatio: ratio(g.warningThresholdRatio, 'warningThresholdRatio'),
    emergencyCargoLossRatio: ratio(g.emergencyCargoLossRatio, 'emergencyCargoLossRatio'),
  };

  const s = v.section(r.returnSequence, 'returnSequence');
  const returnSequence: ReturnSequenceConfig = {
    hatchTriggerRadiusMeters: v.number(s.hatchTriggerRadiusMeters, 'returnSequence.hatchTriggerRadiusMeters', 0.5, 5),
    normalDeconDurationSec: v.number(s.normalDeconDurationSec, 'returnSequence.normalDeconDurationSec', 0.1, 10),
    emergencyStaticDurationSec: v.number(s.emergencyStaticDurationSec, 'returnSequence.emergencyStaticDurationSec', 0.1, 10),
    recoveryReportDurationSec: v.number(s.recoveryReportDurationSec, 'returnSequence.recoveryReportDurationSec', 0.5, 20),
    hatchRearmDistanceMeters: v.number(s.hatchRearmDistanceMeters, 'returnSequence.hatchRearmDistanceMeters', 0, 20),
    sensorPositionMarginMeters: v.number(s.sensorPositionMarginMeters, 'returnSequence.sensorPositionMarginMeters', 0.1, 2),
    deconDescentMeters: v.number(s.deconDescentMeters, 'returnSequence.deconDescentMeters', 0, 2),
    coolantFrostDurationSec: v.number(s.coolantFrostDurationSec, 'returnSequence.coolantFrostDurationSec', 0.1, 5),
    lowGaugeBeepIntervalSec: v.number(s.lowGaugeBeepIntervalSec, 'returnSequence.lowGaugeBeepIntervalSec', 0.2, 5),
  };

  const sc = v.section(r.scanner, 'scanner');
  const scanner: ScannerConfig = {
    baseScanRadiusMeters: v.positive(sc.baseScanRadiusMeters, 'scanner.baseScanRadiusMeters'),
    pulseExpandDurationSec: v.positive(sc.pulseExpandDurationSec, 'scanner.pulseExpandDurationSec'),
    pingHighlightDurationSec: v.positive(sc.pingHighlightDurationSec, 'scanner.pingHighlightDurationSec'),
    cooldownSec: v.number(sc.cooldownSec, 'scanner.cooldownSec', 0, 60),
  };

  const t = v.section(r.terrain, 'terrain');
  const terrain: TerrainConfig = {
    maxReliefMeters: v.number(t.maxReliefMeters, 'terrain.maxReliefMeters', 0, 0.14),
    reliefWavelengthMeters: v.positive(t.reliefWavelengthMeters, 'terrain.reliefWavelengthMeters'),
    hatchFlatRadiusMeters: v.number(t.hatchFlatRadiusMeters, 'terrain.hatchFlatRadiusMeters', 0, 20),
    backWallZ: v.number(t.backWallZ, 'terrain.backWallZ'),
    rearBoundaryZ: v.number(t.rearBoundaryZ, 'terrain.rearBoundaryZ', 0),
    ridgeHeightMeters: v.positive(t.ridgeHeightMeters, 'terrain.ridgeHeightMeters'),
    clearLaneHalfWidthMeters: v.number(t.clearLaneHalfWidthMeters, 'terrain.clearLaneHalfWidthMeters', 0, 10),
    nodeMinSpacingMeters: v.positive(t.nodeMinSpacingMeters, 'terrain.nodeMinSpacingMeters'),
    partClearRadiusMeters: v.number(t.partClearRadiusMeters, 'terrain.partClearRadiusMeters', 0, 20),
    zoneEdgeMarginMeters: v.number(t.zoneEdgeMarginMeters, 'terrain.zoneEdgeMarginMeters', 0, 20),
  };

  const l = v.section(r.landmarks, 'landmarks');
  const landmarks: LandmarksConfig = {
    bunkerAntennaZ: v.number(l.bunkerAntennaZ, 'landmarks.bunkerAntennaZ'),
    bunkerAntennaHeightMeters: v.positive(l.bunkerAntennaHeightMeters, 'landmarks.bunkerAntennaHeightMeters'),
    beaconBlinkHz: v.positive(l.beaconBlinkHz, 'landmarks.beaconBlinkHz'),
    pylonZ: v.number(l.pylonZ, 'landmarks.pylonZ'),
    pylonHeightMeters: v.positive(l.pylonHeightMeters, 'landmarks.pylonHeightMeters'),
    calderaZ: v.number(l.calderaZ, 'landmarks.calderaZ'),
  };

  const nodeTypeIds = new Set(nodes.nodes.map((n) => n.nodeTypeId));
  const zones = v.array(r.zones, 'zones').map((item, i): ExteriorZoneConfig => {
    const path = `zones[${i}]`;
    const z = v.section(item, path);
    const dist = v.section(z.nodeDistribution, `${path}.nodeDistribution`);
    const nodeDistribution: Record<string, number> = {};
    for (const [typeId, count] of Object.entries(dist)) {
      if (!nodeTypeIds.has(typeId)) v.issues.push(`${path}.nodeDistribution: volcanic_nodes.config.json에 없는 노드 종류 ${typeId}`);
      const n = v.number(count, `${path}.nodeDistribution.${typeId}`, 0, 500);
      if (!Number.isInteger(n)) v.issues.push(`${path}.nodeDistribution.${typeId}: 정수여야 합니다`);
      nodeDistribution[typeId] = n;
    }
    return {
      zoneId: v.string(z.zoneId, `${path}.zoneId`),
      displayName: v.string(z.displayName, `${path}.displayName`),
      zRangeMeters: v.range(z.zRangeMeters, `${path}.zRangeMeters`),
      halfWidthMeters: v.positive(z.halfWidthMeters, `${path}.halfWidthMeters`),
      zoneHeatMultiplier: v.number(z.zoneHeatMultiplier, `${path}.zoneHeatMultiplier`, 0, 20),
      ambientHeatVfxIntensity: v.number(z.ambientHeatVfxIntensity, `${path}.ambientHeatVfxIntensity`, 0, 1),
      nodeDistribution,
    };
  });

  // ── 교차 규칙 ──
  if (zones.length === 0) v.issues.push('zones: 최소 1개 구역이 필요합니다');
  zones.forEach((zone, i) => {
    if (i === 0 && zone.zRangeMeters[0] !== 0) v.issues.push(`zones[0]: 벙커 해치(0m)에서 시작해야 합니다`);
    if (i > 0 && zone.zRangeMeters[0] !== zones[i - 1].zRangeMeters[1]) v.issues.push(`zones[${i}]: 앞 구역 끝과 이어져야 합니다 (수평 전진 개척, 빈틈 금지)`);
    if (i > 0 && zone.zoneHeatMultiplier < zones[i - 1].zoneHeatMultiplier) v.issues.push(`zones[${i}]: 안쪽 구역일수록 열기 배율이 같거나 커야 합니다`);
    // Step 1 밸런스 파일의 구역 정의와 같은 값이어야 한다 (한 숫자는 한 곳에서만 의미를 가진다)
    const b = balance.zones[i];
    if (!b) v.issues.push(`zones[${i}]: stage1.balance.json에 대응 구역이 없습니다`);
    else {
      if (b.heatMultiplier !== zone.zoneHeatMultiplier) v.issues.push(`zones[${i}].zoneHeatMultiplier(${zone.zoneHeatMultiplier}) ≠ 밸런스 ${b.id}.heatMultiplier(${b.heatMultiplier})`);
      if (b.startDistanceM !== zone.zRangeMeters[0] || b.endDistanceM !== zone.zRangeMeters[1]) v.issues.push(`zones[${i}].zRangeMeters ≠ 밸런스 ${b.id} 거리`);
    }
  });
  if (zones.length !== balance.zones.length) v.issues.push(`구역 수(${zones.length})가 stage1.balance.json(${balance.zones.length})과 다릅니다`);
  const last = zones.at(-1);
  if (last && -last.zRangeMeters[1] <= terrain.backWallZ) v.issues.push(`terrain.backWallZ(${terrain.backWallZ})는 마지막 구역 끝(−${last.zRangeMeters[1]}m)보다 뒤(더 큰 z)에 있어서는 안 됩니다`);
  if (gaugeFormulaParams.warningThresholdRatio !== GAUGE_WARNING_RATIO) v.issues.push(`warningThresholdRatio ≠ IGaugeSystem.GAUGE_WARNING_RATIO(${GAUGE_WARNING_RATIO})`);
  if (gaugeFormulaParams.warningThresholdRatio !== balance.gauge.warningThresholdRatio) v.issues.push('warningThresholdRatio ≠ stage1.balance.json gauge.warningThresholdRatio');
  if (gaugeFormulaParams.emergencyCargoLossRatio !== balance.recovery.emergencyLossRatio) v.issues.push('emergencyCargoLossRatio ≠ stage1.balance.json recovery.emergencyLossRatio');
  if (returnSequence.normalDeconDurationSec !== balance.recovery.decontaminationDurationSec) v.issues.push('normalDeconDurationSec ≠ stage1.balance.json recovery.decontaminationDurationSec');
  const battery = findUpgrade(balance, 'DroneBatteryMax').effectFormula;
  if (battery.kind !== 'linearMultiplier' || battery.baseValue !== gaugeFormulaParams.baseMaxGauge) v.issues.push('baseMaxGauge ≠ DroneBatteryMax 수식 baseValue');
  const scan = findUpgrade(balance, 'PartScannerRange').effectFormula;
  if (scan.kind !== 'additiveStep' || scan.baseValue !== scanner.baseScanRadiusMeters) v.issues.push('scanner.baseScanRadiusMeters ≠ PartScannerRange 수식 baseValue');

  v.finish('exterior_zones.config.json');
  return deepFreeze({ gaugeFormulaParams, returnSequence, scanner, terrain, landmarks, zones });
}

let cached: ExteriorZonesConfig | null = null;

export function loadExteriorZonesConfig(): ExteriorZonesConfig {
  cached ??= parseExteriorZonesConfig(rawZones);
  return cached;
}

/** 해치에서 −Z로 잰 거리(m)의 구역. 범위 밖이면 가장 가까운 구역. */
export function exteriorZoneAtDistance(config: ExteriorZonesConfig, distanceM: number): ExteriorZoneConfig {
  for (const zone of config.zones) if (distanceM >= zone.zRangeMeters[0] && distanceM < zone.zRangeMeters[1]) return zone;
  return distanceM < config.zones[0].zRangeMeters[0] ? config.zones[0] : config.zones[config.zones.length - 1];
}

export function findExteriorZone(config: ExteriorZonesConfig, zoneId: string): ExteriorZoneConfig {
  const zone = config.zones.find((z) => z.zoneId === zoneId);
  if (!zone) throw new Error(`외부 구역이 없습니다: ${zoneId}`);
  return zone;
}
```

## 수정 — `src/Data/Configs/drone_rig.config.json` (54줄)

```json
{
  "rigStage": 1,
  "eyeHeightMeters": 0.8,
  "eyeHeightRange": [0.7, 0.9],
  "collider": {
    "capsuleHalfHeight": 0.25,
    "capsuleRadius": 0.28,
    "maxStepHeight": 0.18,
    "maxSlopeAngleDeg": 38,
    "skinOffset": 0.01,
    "snapToGroundDistance": 0.22,
    "autostepMinWidth": 0.12
  },
  "movement": {
    "baseMaxSpeed": 5.2,
    "accelLambda": 14.0,
    "decelLambda": 18.0,
    "gravity": -19.62
  },
  "camera": {
    "fovDeg": 72,
    "mouseSensitivity": 0.0022,
    "minPitchDeg": -48,
    "maxPitchDeg": 62,
    "verticalDampingLambda": 12.0,
    "hoverBobFrequencyHz": 1.6,
    "hoverBobAmplitudeMeters": 0.008,
    "viewmodelFovDeg": 60
  },
  "viewmodel": {
    "swayPosAmount": 0.014,
    "swayRotAmount": 0.035,
    "swayDampingLambda": 10.0,
    "recoilRecoveryLambda": 16.0,
    "swayReferenceTurnRateRadPerSec": 4.0,
    "punchDistance": 0.07,
    "kickbackDistance": 0.028,
    "shatterRecoilScale": 1.6,
    "tierBlendLambda": 18.0
  },
  "fpv": {
    "vignetteStrength": 0.42,
    "scanlineOpacity": 0.045,
    "scanlineDensity": 0.33,
    "heatDistortionAmplitude": 0.0065,
    "effectResponseLambda": 3.0,
    "warningPulseRadPerSec": 8.0,
    "warningHeatIntensity": 0.55,
    "strikeRangeMinMeters": 1.5,
    "strikeRangeMaxMeters": 2.2,
    "compassSpanDeg": 120
  },
  "gaugeWarningRatio": 0.2
}
```

## 생성 — `src/Data/Configs/exosuit_parts.config.json` (55줄)

```json
{
  "parts": [
    {
      "partId": "Legs",
      "displayName": "유압 다리 구동계",
      "spawnZoneId": "ZONE_1A",
      "spawnPosition": [-6.5, 0.0, -34.0],
      "shellDurability": 60,
      "requiredChiselTier": 1,
      "verticalClueType": "ProtrudingPipeWithSteam"
    },
    {
      "partId": "ChestArmor",
      "displayName": "방열 흉부 장갑",
      "spawnZoneId": "ZONE_1B",
      "spawnPosition": [11.0, 0.0, -68.0],
      "shellDurability": 110,
      "requiredChiselTier": 1,
      "verticalClueType": "BuriedVehicleChassis"
    },
    {
      "partId": "OxygenBackpack",
      "displayName": "산소·냉각 백팩",
      "spawnZoneId": "ZONE_1B",
      "spawnPosition": [-12.5, 0.0, -88.0],
      "shellDurability": 130,
      "requiredChiselTier": 2,
      "verticalClueType": "SubstationAntennaWithLight"
    },
    {
      "partId": "HelmetVisor",
      "displayName": "강화 바이저 헬멧",
      "spawnZoneId": "ZONE_1C",
      "spawnPosition": [9.5, 0.0, -124.0],
      "shellDurability": 180,
      "requiredChiselTier": 2,
      "verticalClueType": "ThermalLightBeam"
    },
    {
      "partId": "PileBunkerArm",
      "displayName": "유압 파일 벙커 팔",
      "spawnZoneId": "ZONE_1C",
      "spawnPosition": [-4.0, 0.0, -148.0],
      "shellDurability": 240,
      "requiredChiselTier": 3,
      "verticalClueType": "ThermalLightBeamAndSteam"
    }
  ],
  "shell": {
    "heightMeters": 0.72,
    "radiusMeters": 0.78,
    "clueHeightMinMeters": 2.5,
    "clueHeightMaxMeters": 4.0
  }
}
```

## 생성 — `src/Data/Configs/exterior_zones.config.json` (93줄)

```json
{
  "gaugeFormulaParams": {
    "baseMaxGauge": 100.0,
    "baseDrainPerSec": 1.25,
    "actionHeatCostPerStrike": 0.45,
    "heatDecayPerSec": 1.8,
    "heatToDrainMultiplier": 0.35,
    "coolantRestoreRatio": 0.45,
    "coolantHeatClearRatio": 0.8,
    "warningThresholdRatio": 0.2,
    "emergencyCargoLossRatio": 0.35
  },
  "returnSequence": {
    "hatchTriggerRadiusMeters": 1.6,
    "normalDeconDurationSec": 1.5,
    "emergencyStaticDurationSec": 1.2,
    "recoveryReportDurationSec": 2.5,
    "hatchRearmDistanceMeters": 3.0,
    "sensorPositionMarginMeters": 0.5,
    "deconDescentMeters": 0.55,
    "coolantFrostDurationSec": 1.0,
    "lowGaugeBeepIntervalSec": 0.9
  },
  "scanner": {
    "baseScanRadiusMeters": 28.0,
    "pulseExpandDurationSec": 1.1,
    "pingHighlightDurationSec": 3.5,
    "cooldownSec": 2.5
  },
  "terrain": {
    "maxReliefMeters": 0.12,
    "reliefWavelengthMeters": 9.0,
    "hatchFlatRadiusMeters": 4.0,
    "backWallZ": -165.0,
    "rearBoundaryZ": 9.0,
    "ridgeHeightMeters": 5.5,
    "clearLaneHalfWidthMeters": 1.4,
    "nodeMinSpacingMeters": 2.2,
    "partClearRadiusMeters": 3.2,
    "zoneEdgeMarginMeters": 2.5
  },
  "landmarks": {
    "bunkerAntennaZ": 4.0,
    "bunkerAntennaHeightMeters": 18.0,
    "beaconBlinkHz": 1.2,
    "pylonZ": -95.0,
    "pylonHeightMeters": 22.0,
    "calderaZ": -240.0
  },
  "zones": [
    {
      "zoneId": "ZONE_1A",
      "displayName": "화산재 외곽",
      "zRangeMeters": [0.0, 45.0],
      "halfWidthMeters": 22.0,
      "zoneHeatMultiplier": 1.0,
      "ambientHeatVfxIntensity": 0.0,
      "nodeDistribution": {
        "lava_blister_basic": 18,
        "small_buried_debris": 8,
        "hardened_obsidian_blister": 0
      }
    },
    {
      "zoneId": "ZONE_1B",
      "displayName": "매몰 도로 · 변전 초입",
      "zRangeMeters": [45.0, 100.0],
      "halfWidthMeters": 26.0,
      "zoneHeatMultiplier": 1.6,
      "ambientHeatVfxIntensity": 0.28,
      "nodeDistribution": {
        "lava_blister_basic": 12,
        "small_buried_debris": 10,
        "hardened_obsidian_blister": 10
      }
    },
    {
      "zoneId": "ZONE_1C",
      "displayName": "심층 열기 균열 초입",
      "zRangeMeters": [100.0, 160.0],
      "halfWidthMeters": 30.0,
      "zoneHeatMultiplier": 2.5,
      "ambientHeatVfxIntensity": 0.65,
      "nodeDistribution": {
        "lava_blister_basic": 6,
        "small_buried_debris": 8,
        "hardened_obsidian_blister": 16,
        "magma_crystal_cluster": 8,
        "sulfur_vent_node": 6
      }
    }
  ]
}
```

## 수정 — `src/Data/Configs/index.ts` (8줄)

```ts
export type * from './ConfigSchema.ts';
export * from './ConfigLoader.ts';
export * from './ConfigValidator.ts';
export * from './DroneRigConfig.ts';
export * from './ChiselHarvestConfig.ts';
export * from './VolcanicNodeConfig.ts';
export * from './ExteriorZonesConfig.ts';
export * from './ExosuitPartsConfig.ts';
```

## 수정 — `src/Data/Configs/stage1.balance.json` (96줄)

```json
{
  "schemaVersion": 1,
  "recovery": {
    "emergencyLossRatio": 0.35,
    "decontaminationDurationSec": 1.5
  },
  "gauge": {
    "warningThresholdRatio": 0.2
  },
  "zones": [
    { "id": "Zone1A", "displayName": "화산재 외곽", "startDistanceM": 0, "endDistanceM": 45, "heatMultiplier": 1.0 },
    { "id": "Zone1B", "displayName": "매몰 도로·변전 초입", "startDistanceM": 45, "endDistanceM": 100, "heatMultiplier": 1.6 },
    { "id": "Zone1C", "displayName": "심층 열기 균열 초입", "startDistanceM": 100, "endDistanceM": 160, "heatMultiplier": 2.5 }
  ],
  "upgrades": [
    {
      "id": "ChiselPower",
      "displayName": "치즐 타격력",
      "effectKey": "Damage",
      "effectFormula": { "kind": "linearMultiplier", "baseValue": 10, "factorPerLevel": 0.35 },
      "costs": [{ "currency": "RebuildAlloy", "formula": { "kind": "exponentialCost", "baseCost": 8, "growthRate": 1.45 } }],
      "visualTierLevels": [1, 4, 7],
      "provisional": true,
      "provisionalNote": "BaseDamage, baseCost, growthRate 임시값. factor 0.35와 Tier 레벨 4/7은 명세값."
    },
    {
      "id": "ChiselAttackSpeed",
      "displayName": "치즐 타격 속도",
      "effectKey": "HitsPerSec",
      "effectFormula": { "kind": "linearMultiplier", "baseValue": 2.2, "factorPerLevel": 0.12 },
      "costs": [{ "currency": "RebuildAlloy", "formula": { "kind": "exponentialCost", "baseCost": 10, "growthRate": 1.5 } }],
      "provisional": true,
      "provisionalNote": "BaseHitsPerSec 2.2(명세 초당 2~3회 안), 비용 임시값. factor 0.12는 명세값."
    },
    {
      "id": "DroneBatteryMax",
      "displayName": "드론 배터리 용량",
      "effectKey": "MaxGauge",
      "effectFormula": { "kind": "linearMultiplier", "baseValue": 100, "factorPerLevel": 0.28 },
      "costs": [{ "currency": "ThermalCell", "formula": { "kind": "exponentialCost", "baseCost": 6, "growthRate": 1.5 } }],
      "provisional": true,
      "provisionalNote": "BaseGauge 100은 Step 4 명세값(exterior_zones gaugeFormulaParams.baseMaxGauge와 일치 검사), factor 0.28은 명세값, 비용 임시값."
    },
    {
      "id": "ThermalCooling",
      "displayName": "열 저항·냉각",
      "effectKey": "CoolingResistFactor",
      "effectFormula": { "kind": "additiveStep", "baseValue": 0, "stepPerLevel": 0.25 },
      "costs": [
        { "currency": "ThermalCell", "formula": { "kind": "exponentialCost", "baseCost": 6, "growthRate": 1.55 } },
        { "currency": "CoolantCartridge", "formula": { "kind": "exponentialCost", "baseCost": 2, "growthRate": 1.4 } }
      ],
      "provisional": true,
      "provisionalNote": "효과 0.25*(lv-1)은 명세값, 비용 임시값."
    },
    {
      "id": "CargoCapacity",
      "displayName": "적재함 용량",
      "effectKey": "MaxCargo",
      "effectFormula": { "kind": "additiveStep", "baseValue": 20, "stepPerLevel": 6 },
      "costs": [{ "currency": "RebuildAlloy", "formula": { "kind": "exponentialCost", "baseCost": 6, "growthRate": 1.4 } }],
      "provisional": true,
      "provisionalNote": "BaseCargo 20, StepCargo 6, 비용 모두 임시값."
    },
    {
      "id": "MoveSpeed",
      "displayName": "이동 속도",
      "effectKey": "SpeedMultiplier",
      "effectFormula": { "kind": "linearMultiplier", "baseValue": 1.0, "factorPerLevel": 0.08 },
      "costs": [{ "currency": "RebuildAlloy", "formula": { "kind": "exponentialCost", "baseCost": 7, "growthRate": 1.45 } }],
      "provisional": true,
      "provisionalNote": "Speed(lv) = 기체 baseMaxSpeed(drone_rig 5.2m/s) * 이 배율. factor 0.08은 명세값, 비용 임시값."
    },
    {
      "id": "PartScannerRange",
      "displayName": "파츠 스캐너 범위",
      "effectKey": "ScanRadius",
      "effectFormula": { "kind": "additiveStep", "baseValue": 28, "stepPerLevel": 8 },
      "costs": [{ "currency": "ThermalCell", "formula": { "kind": "exponentialCost", "baseCost": 5, "growthRate": 1.5 } }],
      "provisional": true,
      "provisionalNote": "BaseScanRadius 28m는 Step 4 명세값(exterior_zones.config.json scanner.baseScanRadiusMeters와 일치 검사). StepRadius 8m, 비용은 임시값."
    },
    {
      "id": "RefineryYield",
      "displayName": "정제 효율",
      "effectKey": "OutputMultiplier",
      "effectFormula": { "kind": "linearMultiplier", "baseValue": 1, "factorPerLevel": 0.15 },
      "costs": [
        { "currency": "RebuildAlloy", "formula": { "kind": "exponentialCost", "baseCost": 10, "growthRate": 1.5 } },
        { "currency": "ThermalCell", "formula": { "kind": "exponentialCost", "baseCost": 5, "growthRate": 1.5 } }
      ],
      "provisional": true,
      "provisionalNote": "효과 1+0.15*(lv-1)은 명세값, 비용 임시값."
    }
  ]
}
```

## 수정 — `src/Data/Configs/volcanic_nodes.config.json` (65줄)

```json
{
  "nodes": [
    {
      "nodeTypeId": "lava_blister_basic",
      "displayName": "바닥 용암 기포",
      "heightMeters": 0.45,
      "radiusMeters": 0.55,
      "maxDurability": 30,
      "requiredToolTier": 1,
      "revealsCivilizationFloor": true,
      "drops": [
        { "materialType": "VolcanicSlag", "minCount": 2, "maxCount": 4, "unitWeight": 1 }
      ]
    },
    {
      "nodeTypeId": "small_buried_debris",
      "displayName": "재에 묻힌 소형 잔해",
      "heightMeters": 0.78,
      "radiusMeters": 0.62,
      "maxDurability": 45,
      "requiredToolTier": 1,
      "revealsCivilizationFloor": true,
      "drops": [
        { "materialType": "CharredScrap", "minCount": 2, "maxCount": 3, "unitWeight": 1 },
        { "materialType": "VolcanicSlag", "minCount": 1, "maxCount": 2, "unitWeight": 1 }
      ]
    },
    {
      "nodeTypeId": "hardened_obsidian_blister",
      "displayName": "경화 흑요석 기포",
      "heightMeters": 0.50,
      "radiusMeters": 0.58,
      "maxDurability": 85,
      "requiredToolTier": 1,
      "revealsCivilizationFloor": true,
      "drops": [
        { "materialType": "RawObsidian", "minCount": 2, "maxCount": 3, "unitWeight": 2 }
      ]
    },
    {
      "nodeTypeId": "magma_crystal_cluster",
      "displayName": "마그마 결정 군락",
      "heightMeters": 0.62,
      "radiusMeters": 0.5,
      "maxDurability": 120,
      "requiredToolTier": 1,
      "revealsCivilizationFloor": false,
      "drops": [
        { "materialType": "MagmaCrystal", "minCount": 2, "maxCount": 3, "unitWeight": 2 }
      ]
    },
    {
      "nodeTypeId": "sulfur_vent_node",
      "displayName": "유황 분기공",
      "heightMeters": 0.4,
      "radiusMeters": 0.6,
      "maxDurability": 70,
      "requiredToolTier": 1,
      "revealsCivilizationFloor": false,
      "drops": [
        { "materialType": "SulfurDust", "minCount": 3, "maxCount": 5, "unitWeight": 1 }
      ]
    }
  ]
}
```

## 수정 — `src/Debug/Step2DebugHarness.ts` (297줄)

```ts
/**
 * Step 2 브라우저 디버그 하네스 (개발 빌드 전용).
 * 단축키 — 1/2/3: 치즐 티어 · G: 게이지 100%↔15% · H: 구역 열기 1.0→1.6→2.5 (시험장만) · J: 적재 +4 (Step 4: C는 냉각제) · X: 적재 비움
 *          T: 카메라 Y 텔레메트리 그래프 · 클릭: 시선 잠금 / 잠긴 뒤 클릭 = 타격 반동 (Shift = 파쇄 타격)
 * 게이지·열기·적재 값은 실제 시스템(Step 5 이후) 대신 EventBus로 발행해 HUD·후처리가 구독만으로 반응하는지 본다.
 * 자동 점검용 API: window.__volcano.debug
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import type { RigSpawnPose } from '../Core/Contracts/CommonTypes.ts';
import type { Stage1BalanceConfig } from '../Data/Configs/ConfigSchema.ts';
import { RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { DroneRig, MoveInput } from '../Rigs/Drone/DroneRig.ts';
import type { ArmSide, ChiselTier, DroneViewmodel } from '../Rigs/Drone/DroneViewmodel.ts';
import type { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import type { FpvHud } from '../Rigs/Drone/Fpv/FpvHud.ts';
import type { DesktopInput } from '../Rigs/Shared/DesktopInput.ts';
import { DRONE_SPAWN } from './Step2TestRange.ts';

export interface Step2HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly drone: DroneRig;
  readonly viewmodel: DroneViewmodel;
  readonly hud: FpvHud;
  readonly effects: FpvEffectState;
  readonly cargo: CargoHold;
  readonly input: DesktopInput;
  readonly balance: Stage1BalanceConfig;
  readonly gaugeMax: number;
  /** Step 3부터: 1/2/3 키를 뷰모델 직접 전환 대신 치즐 업그레이드 레벨(1/4/7)로 보낸다. */
  readonly onTierKey?: (tier: ChiselTier) => void;
  /**
   * Step 4 외부 화산 월드: 실제 DroneGaugeSystem·구역 추적이 있으므로 가짜 게이지/열기 발행을 하지 않고,
   * G 키는 실제 게이지를 15%↔100%로 맞춘다. 출격 위치는 해치 착륙 패드.
   */
  readonly exterior?: {
    readonly spawn: RigSpawnPose;
    setGaugeRatio(ratio: number): void;
    groundHeightAt(x: number, z: number): number;
  };
}

const GRAPH_SAMPLES = 240;

export class Step2DebugHarness {
  /** 자동 점검이 설정한 이동 입력 (키보드 입력보다 우선). */
  scriptedMove: MoveInput | null = null;

  private readonly d: Step2HarnessDeps;
  private readonly splash: HTMLDivElement;
  private readonly help: HTMLDivElement;
  private readonly graph: HTMLCanvasElement;
  private readonly history: Array<{ bottom: number; target: number; camera: number }> = [];
  private gaugeLow = false;
  private heatIndex = 0;
  private nextArm: ArmSide = 'right';
  private graphVisible = false;

  constructor(deps: Step2HarnessDeps) {
    this.d = deps;
    this.splash = this.buildSplash();
    this.help = this.buildHelp();
    this.graph = document.createElement('canvas');
    this.graph.width = 360;
    this.graph.height = 150;
    Object.assign(this.graph.style, {
      position: 'fixed', top: '96px', right: '18px', display: 'none', zIndex: '6',
      background: 'rgba(43,47,54,0.82)', border: '1px solid rgba(0,229,255,0.4)', borderRadius: '3px',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(this.splash, this.help, this.graph);

    window.addEventListener('keydown', (e) => this.onKey(e));
    deps.bus.subscribe('GameStateChanged', () => this.refreshSplash());
    deps.cargo.announce();
    if (!deps.exterior) {
      this.publishGauge(1);
      deps.bus.publish('ZoneHeatChanged', { zoneId: deps.balance.zones[0].id, heatMultiplier: deps.balance.zones[0].heatMultiplier });
    }
    this.installDebugApi();
  }

  /** 링크 → 출격 (BUNKER_FPS → DRONE_LINK_TRANSITION → DRONE_SORTIE_FPV). Step 6 콘솔 연출 대신 즉시 전환. */
  startSortie(): void {
    const { gsm, rigs } = this.d;
    if (gsm.current === GameState.DRONE_SORTIE_FPV) return;
    rigs.activate(RigStage.Stage1_Drone, this.d.exterior?.spawn ?? DRONE_SPAWN);
    if (gsm.current === GameState.BUNKER_FPS) gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
    gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  }

  /** 매 렌더 프레임: 텔레메트리 기록·그래프. */
  update(): void {
    const tel = this.d.drone.cameraRig.lastTelemetry;
    this.history.push({ bottom: tel.rawColliderBottomY, target: tel.targetEyeY - this.d.drone.eyeHeightMeters, camera: tel.smoothedEyeY - this.d.drone.eyeHeightMeters });
    if (this.history.length > GRAPH_SAMPLES) this.history.shift();
    if (this.graphVisible) this.drawGraph();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    switch (e.code) {
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
        if (this.d.onTierKey) this.d.onTierKey(Number(e.code.slice(-1)) as ChiselTier);
        else this.d.viewmodel.setChiselTier(Number(e.code.slice(-1)) as ChiselTier);
        break;
      case 'KeyG':
        this.gaugeLow = !this.gaugeLow;
        if (this.d.exterior) this.d.exterior.setGaugeRatio(this.gaugeLow ? 0.15 : 1);
        else this.publishGauge(this.gaugeLow ? 0.15 : 1);
        break;
      case 'KeyH': {
        if (this.d.exterior) return; // 외부 월드: 구역 열기는 드론 위치로만 정해진다
        const zones = this.d.balance.zones;
        this.heatIndex = (this.heatIndex + 1) % zones.length;
        this.d.bus.publish('ZoneHeatChanged', { zoneId: zones[this.heatIndex].id, heatMultiplier: zones[this.heatIndex].heatMultiplier });
        break;
      }
      case 'KeyC':
        if (this.d.exterior) return; // 외부 월드: C = 냉각제 카트리지
        this.d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, 4);
        break;
      case 'KeyJ':
        this.d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, 4);
        break;
      case 'KeyX':
        this.d.cargo.drainAll();
        break;
      case 'KeyT':
        this.graphVisible = !this.graphVisible;
        this.graph.style.display = this.graphVisible ? '' : 'none';
        break;
      default:
        return;
    }
    this.flash(e.code);
  }

  /** 마우스 클릭 타격 반동 (Tier 1은 오른팔만, Tier 2·3은 양팔 번갈아). */
  strike(isShatterHit: boolean): void {
    const vm = this.d.viewmodel;
    const arm: ArmSide = vm.currentTier === 1 ? 'right' : this.nextArm;
    vm.triggerStrikeRecoil(arm, isShatterHit);
    this.nextArm = arm === 'right' ? 'left' : 'right';
  }

  private publishGauge(ratio: number): void {
    const current = Math.round(this.d.gaugeMax * ratio);
    this.d.bus.publish('GaugeState', {
      current,
      max: this.d.gaugeMax,
      isWarning: ratio <= this.d.balance.gauge.warningThresholdRatio,
      isDepleted: current <= 0,
      heatLoadRatio: 1 - ratio,
    });
  }

  private refreshSplash(): void {
    const linked = this.d.gsm.current === GameState.DRONE_SORTIE_FPV;
    this.splash.querySelector<HTMLElement>('.title')!.textContent = linked ? 'LINK PAUSED' : 'DRN-01 // REMOTE LINK';
    this.splash.querySelector<HTMLElement>('.sub')!.textContent = linked ? '클릭하면 조종을 이어 갑니다' : '클릭하면 드론과 연결해 출격합니다';
  }

  private buildSplash(): HTMLDivElement {
    const el = document.createElement('div');
    el.innerHTML = `<div class="title">DRN-01 // REMOTE LINK</div><div class="sub">클릭하면 드론과 연결해 출격합니다</div>
      <div class="keys">WASD 이동 · 마우스 시선 · 클릭/홀드 치즐 타격 · 1/2/3 치즐 Power Lv.1/4/7 · P/O Power/Speed +1 · R 노드 복구 · V 조준 시험 위치 · B 전이 시험 위치
        · G 게이지 15% · H 구역 열기 · J/F/X 적재 +4/가득/비움 · T 카메라 그래프 · \` 검증 결과</div>`;
    Object.assign(el.style, {
      position: 'fixed', inset: '0', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px',
      background: 'rgba(28,31,36,0.55)', color: '#F0F8FF', font: '600 14px/1.5 Consolas, "D2Coding", monospace', zIndex: '20', cursor: 'pointer',
      textAlign: 'center', letterSpacing: '0.06em',
    } satisfies Partial<CSSStyleDeclaration>);
    (el.querySelector('.title') as HTMLElement).style.cssText = 'font-size:26px;color:#00E5FF;letter-spacing:0.2em';
    (el.querySelector('.keys') as HTMLElement).style.cssText = 'max-width:720px;opacity:0.75;font-size:12px;margin-top:12px';
    el.addEventListener('click', () => {
      this.startSortie();
      this.d.input.requestLock();
    });
    return el;
  }

  /** 포인터 잠금 상태에 따라 시작 화면을 보이거나 숨긴다. */
  setPointerLocked(locked: boolean): void {
    this.splash.style.display = locked ? 'none' : 'flex';
  }

  hideSplash(): void {
    this.splash.style.display = 'none';
  }

  private buildHelp(): HTMLDivElement {
    const el = document.createElement('div');
    Object.assign(el.style, {
      position: 'fixed', top: '42px', right: '18px', padding: '4px 8px', zIndex: '6', pointerEvents: 'none',
      color: '#F0F8FF', background: 'rgba(43,47,54,0.6)', font: '11px/1.4 Consolas, monospace', opacity: '0', transition: 'opacity 0.4s',
    } satisfies Partial<CSSStyleDeclaration>);
    return el;
  }

  private flash(code: string): void {
    const vm = this.d.viewmodel.getState();
    const labels: Record<string, string> = {
      KeyG: `게이지 ${this.gaugeLow ? '15%' : '100%'}`,
      KeyH: `구역 열기 ×${this.d.balance.zones[this.heatIndex].heatMultiplier}`,
      KeyC: '적재 +4',
      KeyJ: '적재 +4',
      KeyX: '적재 비움',
      KeyT: `카메라 그래프 ${this.graphVisible ? 'ON' : 'OFF'}`,
    };
    this.help.textContent = `[DEBUG] ${labels[code] ?? `치즐 Tier ${vm.tier}`}`;
    this.help.style.opacity = '1';
    window.clearTimeout(Number(this.help.dataset.timer));
    this.help.dataset.timer = String(window.setTimeout(() => (this.help.style.opacity = '0'), 1400));
  }

  private drawGraph(): void {
    const ctx = this.graph.getContext('2d')!;
    const { width: w, height: h } = this.graph;
    ctx.clearRect(0, 0, w, h);
    const range = 0.22; // y축: −0.02 ~ 0.20m
    const y = (v: number) => h - 18 - ((v + 0.02) / range) * (h - 34);
    ctx.strokeStyle = 'rgba(240,248,255,0.15)';
    for (const v of [0, 0.05, 0.1, 0.15]) {
      ctx.beginPath();
      ctx.moveTo(0, y(v));
      ctx.lineTo(w, y(v));
      ctx.stroke();
    }
    const series: Array<[keyof (typeof this.history)[number], string, string]> = [
      ['bottom', '#FF4D1A', '콜라이더 바닥'],
      ['target', 'rgba(240,248,255,0.6)', '목표 눈높이−0.8'],
      ['camera', '#00E5FF', '카메라 Y−0.8'],
    ];
    series.forEach(([key, color, label], i) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = key === 'camera' ? 2 : 1.2;
      ctx.beginPath();
      this.history.forEach((s, x) => {
        const px = (x / (GRAPH_SAMPLES - 1)) * w;
        if (x === 0) ctx.moveTo(px, y(s[key]));
        else ctx.lineTo(px, y(s[key]));
      });
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = '10px Consolas, monospace';
      ctx.fillText(label, 8 + i * 112, 12);
    });
  }

  private installDebugApi(): void {
    const d = this.d;
    const api = {
      startSortie: () => {
        this.startSortie();
        this.hideSplash();
      },
      state: () => d.gsm.current,
      setLook: (yawDeg: number, pitchDeg = 0) => d.drone.cameraRig.setLook(THREE.MathUtils.degToRad(yawDeg), THREE.MathUtils.degToRad(pitchDeg)),
      setMoveInput: (forward: number, right = 0) => {
        this.scriptedMove = forward === 0 && right === 0 ? null : { forward, right };
        d.drone.setMoveInput({ forward, right });
      },
      teleport: (x: number, z: number, yawDeg = 0) => {
        d.drone.activateRig({ position: { x, y: d.exterior?.groundHeightAt(x, z) ?? 0, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: 0 });
        d.drone.setMovementEnabled(d.gsm.current === GameState.DRONE_SORTIE_FPV);
      },
      telemetry: () => ({ ...d.drone.cameraRig.lastTelemetry, groundY: d.drone.interpolatedGroundY, roll: d.drone.cameraRig.roll, speed: d.drone.horizontalSpeed }),
      history: () => this.history.slice(),
      setTier: (tier: ChiselTier) => d.viewmodel.setChiselTier(tier),
      viewmodel: () => d.viewmodel.getState(),
      setGauge: (ratio: number) => {
        this.gaugeLow = ratio <= d.balance.gauge.warningThresholdRatio;
        if (d.exterior) d.exterior.setGaugeRatio(ratio);
        else this.publishGauge(ratio);
      },
      setHeat: (multiplier: number) => d.bus.publish('ZoneHeatChanged', { zoneId: 'debug', heatMultiplier: multiplier }),
      effects: () => ({ heat: d.effects.heat, warning: d.effects.warning, pulse: d.effects.pulse }),
      addCargo: (n: number) => d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, n),
      clearCargo: () => d.cargo.drainAll(),
      strike: (shatter = false) => this.strike(shatter),
      compass: () => d.hud.compassReadout,
      showGraph: (on = true) => {
        this.graphVisible = on;
        this.graph.style.display = on ? '' : 'none';
      },
    };
    (window as unknown as { __volcano: { debug: typeof api } }).__volcano = { debug: api };
  }
}
```

## 수정 — `src/Debug/Step2RigVerifier.ts` (425줄)

```ts
/**
 * Step 2 드론 리그 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 시험장 충돌체 위에서 드론을 고정 틱으로 몰아 보며 수치로 확인한다.
 *  1. 눈높이 0.80m ± 0.01m
 *  2. 0.15m 단차 통과 시 카메라 Y 지수 댐핑 (스파이크·오버슈트 없음, 이론 곡선 일치)
 *  3. 360° 회전 시 벙커 귀환 마커 방위 = 실제 카메라 기준 방향
 *  4. 뷰모델 티어 1/2/3 전환 + 타격 반동
 *  5. 게이지 15% 경고 상태 (색·후처리 목표값)
 *  + 가감속 수식, Pitch 제한·Roll 0, 단차·경사 한계, 마우스 룩 상태 게이트, 설정 검증
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { evaluateDampingAlpha } from '../Core/Formulas/Damping.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig, parseDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import rawDroneRig from '../Data/Configs/drone_rig.config.json' with { type: 'json' };
import { RigStage } from '../Data/Enums/index.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import type { MoveInput } from '../Rigs/Drone/DroneRig.ts';
import { DroneViewmodel } from '../Rigs/Drone/DroneViewmodel.ts';
import { relativeBearing, horizontalDistance } from '../Rigs/Drone/Fpv/CompassMath.ts';
import { FpvEffectState, gaugeVisualState, heatIntensityFromMultiplier } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { BUNKER_HATCH_POSITION, DRONE_SPAWN, buildTestRangePhysics } from './Step2TestRange.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const config = loadDroneRigConfig();

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rig: DroneRig;
  readonly scene: THREE.Scene;
  readonly logger: CaptureLogger;
  time: number;
}

interface Sample {
  readonly t: number;
  readonly rawBottomY: number;
  readonly targetEyeY: number;
  readonly smoothedEyeY: number;
  readonly cameraY: number;
  readonly z: number;
  readonly speed: number;
  readonly roll: number;
}

function createSim(): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  buildTestRangePhysics(RAPIER, world);
  const scene = new THREE.Scene();
  const rig = new DroneRig({ rapier: RAPIER, world, config, bus, parent: scene });
  rigs.register(rig);
  rigs.activate(RigStage.Stage1_Drone, DRONE_SPAWN);
  gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
  gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  world.step();
  return { world, bus, gsm, rig, scene, logger, time: 0 };
}

function teleport(sim: Sim, x: number, z: number, yawRad = 0): void {
  sim.rig.activateRig({ position: { x, y: 0, z }, yawRad, pitchRad: 0 });
  sim.rig.setMovementEnabled(true);
  sim.world.step();
}

function simulate(sim: Sim, seconds: number, input: MoveInput, record?: Sample[]): void {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) {
    sim.rig.setMoveInput(input);
    sim.rig.fixedUpdate(DT);
    sim.world.step();
    sim.time += DT;
    sim.rig.update(DT, 1, sim.time);
    if (record) {
      const tel = sim.rig.cameraRig.lastTelemetry;
      record.push({
        t: sim.time,
        rawBottomY: tel.rawColliderBottomY,
        targetEyeY: tel.targetEyeY,
        smoothedEyeY: tel.smoothedEyeY,
        cameraY: tel.cameraY,
        z: sim.rig.physicsPosition.z,
        speed: sim.rig.horizontalSpeed,
        roll: sim.rig.cameraRig.roll,
      });
    }
  }
}

const IDLE: MoveInput = { forward: 0, right: 0 };
const FORWARD: MoveInput = { forward: 1, right: 0 };

// ───────────── 1. 눈높이 ─────────────
function testEyeHeight(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    simulate(sim, 1.5, IDLE);
    const samples: Sample[] = [];
    simulate(sim, 2.0, IDLE, samples); // 호버 호흡 1.6Hz × 2초 = 3.2주기 포함
    const groundY = 0;
    const deviations = samples.map((s) => s.cameraY - groundY - config.eyeHeightMeters);
    const maxDev = Math.max(...deviations.map(Math.abs));
    const mean = deviations.reduce((a, b) => a + b, 0) / deviations.length;
    t.check('평지 정지: 카메라 Y − 지면 = 0.80m ± 0.01m (호버 호흡 포함 최대 오차)', maxDev <= 0.01, `최대 오차 ${(maxDev * 1000).toFixed(2)}mm`);
    t.check('평균 눈높이 오차 1mm 이하', Math.abs(mean) <= 0.001, `평균 ${(mean * 1000).toFixed(3)}mm`);
    t.check('호버 호흡 진폭은 8mm 이내', Math.max(...samples.map((s) => Math.abs(s.cameraY - s.smoothedEyeY))) <= 0.008 + 1e-9);
    t.check('지면에 닿아 있음 (grounded)', sim.rig.isGrounded);
    t.check('정지 상태 콜라이더 바닥 ≈ 지면 + 틈(skinOffset)', Math.abs(sim.rig.rawColliderBottomY - config.collider.skinOffset) < 0.003, `${sim.rig.rawColliderBottomY.toFixed(4)}m`);
  });
  return finishTest('1', '눈높이 0.80m ± 0.01m', t);
}

// ───────────── 2. 멀미 방지 댐핑 ─────────────
function testDamping(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    teleport(sim, 0, -5);
    simulate(sim, 0.5, IDLE);
    const samples: Sample[] = [];
    simulate(sim, 2.6, FORWARD, samples);

    const maxBottom = Math.max(...samples.map((s) => s.rawBottomY));
    t.check('0.15m 단차 위로 올라섰음', maxBottom >= 0.14, `콜라이더 바닥 최고 ${maxBottom.toFixed(3)}m`);
    t.check('단차를 지나 계속 전진 (z < −12.5)', samples[samples.length - 1].z < -12.5, `최종 z ${samples[samples.length - 1].z.toFixed(2)}`);

    // 오르는 구간만 분석: 콜라이더가 처음 올라선 틱 ~ 단차 끝에서 내려오기 직전
    const riseIndex = samples.findIndex((s) => s.rawBottomY > 0.05);
    // 내려오기 시작 = 목표 눈높이가 5mm 이상 떨어지는 첫 틱
    const dropIndex = samples.findIndex((s, i) => i > riseIndex && s.targetEyeY < samples[i - 1].targetEyeY - 0.005);
    const ascent = samples.slice(Math.max(1, riseIndex - 5), dropIndex > 0 ? dropIndex : samples.length);
    const stepRise = Math.max(...ascent.map((s) => s.targetEyeY)) - ascent[0].targetEyeY;
    const alpha = evaluateDampingAlpha(config.camera.verticalDampingLambda, DT);
    let maxColliderStep = 0;
    let maxCamStep = 0;
    let overshoot = 0;
    for (let i = 1; i < ascent.length; i++) {
      maxColliderStep = Math.max(maxColliderStep, Math.abs(ascent[i].rawBottomY - ascent[i - 1].rawBottomY));
      maxCamStep = Math.max(maxCamStep, Math.abs(ascent[i].smoothedEyeY - ascent[i - 1].smoothedEyeY));
      overshoot = Math.max(overshoot, ascent[i].smoothedEyeY - ascent[i].targetEyeY);
    }
    t.check(
      '카메라 틱당 최대 상승 ≤ 단차 높이 × α (순간 튐 없음)',
      maxCamStep <= stepRise * alpha + 1e-6,
      `콜라이더 최대 ${(maxColliderStep * 1000).toFixed(1)}mm/틱 → 카메라 최대 ${(maxCamStep * 1000).toFixed(1)}mm/틱 (한계 ${(stepRise * alpha * 1000).toFixed(1)}mm, α=${alpha.toFixed(3)})`,
    );
    t.check('오르는 동안 오버슈트 0.1mm 이하 (자동 계단 넘기의 5mm 순간 들림도 흡수)', overshoot <= 1e-4, `${(overshoot * 1000).toFixed(4)}mm`);
    t.check('주행 중 Roll은 항상 0', samples.every((s) => s.roll === 0));

    // 이론 곡선 비교: 목표가 일정해진 뒤 남은 간격 = 처음 간격 · e^(−λ·n·dt)
    const plateauStart = ascent.findIndex((s, i) => i > 0 && s.rawBottomY > 0.14 && Math.abs(s.targetEyeY - ascent[i - 1].targetEyeY) < 1e-4);
    const n = Math.round(1 / (config.camera.verticalDampingLambda * DT));
    if (plateauStart > 0 && plateauStart + n < ascent.length) {
      const gap0 = ascent[plateauStart].targetEyeY - ascent[plateauStart].smoothedEyeY;
      const s = ascent[plateauStart + n];
      const gapN = s.targetEyeY - s.smoothedEyeY;
      const expected = gap0 * Math.pow(1 - alpha, n);
      t.check(
        `시간 상수 1/λ(${n}틱) 뒤 남은 간격 = 처음 × e^(−λ·n·dt) (오차 0.3mm 이내)`,
        gap0 > 0.005 && Math.abs(gapN - expected) <= 0.0003,
        `처음 ${(gap0 * 1000).toFixed(2)}mm → ${(gapN * 1000).toFixed(2)}mm (이론 ${(expected * 1000).toFixed(2)}mm)`,
      );
      const maxDip = Math.max(0, ...ascent.map((x, i) => (i === 0 ? 0 : ascent[i - 1].smoothedEyeY - x.smoothedEyeY)));
      t.check('상승 구간 카메라 되내려감 0.1mm 이하 (떨림 없음)', maxDip <= 1e-4, `${(maxDip * 1000).toFixed(4)}mm`);
      const settle = ascent[ascent.length - 1];
      t.check('단차 위에서 눈높이 0.80m로 수렴', Math.abs(settle.smoothedEyeY - settle.targetEyeY) < 0.002, `${((settle.smoothedEyeY - settle.targetEyeY) * 1000).toFixed(2)}mm`);
    } else {
      t.check('단차 위 평탄 구간 탐지', false, `plateau ${plateauStart}, 길이 ${ascent.length}`);
    }

    // 내려올 때도 튐 없음
    if (dropIndex > 0) {
      const descent = samples.slice(dropIndex - 1, dropIndex + 40);
      let maxDown = 0;
      for (let i = 1; i < descent.length; i++) maxDown = Math.max(maxDown, descent[i - 1].smoothedEyeY - descent[i].smoothedEyeY);
      t.check('단차에서 내려올 때도 카메라 틱당 하강 ≤ 단차 높이 × α', maxDown <= stepRise * alpha + 1e-6, `${(maxDown * 1000).toFixed(1)}mm/틱`);
    }

    // 그래프용 요약 (리포트에 남김)
    const k = Math.max(0, riseIndex - 3);
    const trace = samples
      .slice(k, k + 12)
      .map((x) => `${(x.rawBottomY * 100).toFixed(1)}/${((x.smoothedEyeY - config.eyeHeightMeters) * 100).toFixed(1)}`)
      .join(' ');
    t.check('단차 진입 12틱 기록 (콜라이더바닥cm/카메라기준cm)', true, trace);
  });
  return finishTest('2', '0.15m 단차 멀미 방지 댐핑', t);
}

// ───────────── 2b. 이동 물리 (가감속·단차·경사) ─────────────
function testMovementPhysics(): TestResult {
  const t = new TestCase();
  t.run('2b', () => {
    const sim = createSim();
    teleport(sim, 20, -5); // 장애물 없는 평지
    simulate(sim, 0.3, IDLE);
    const v = sim.rig.effectiveMoveSpeed;
    const n = Math.round(1 / (config.movement.accelLambda * DT));
    simulate(sim, n * DT, FORWARD);
    const expectedAccel = v * (1 - Math.pow(1 - evaluateDampingAlpha(config.movement.accelLambda, DT), n));
    t.near(`가속: ${n}틱(≈1/λ) 뒤 속도 = v·(1 − e^(−λt))`, sim.rig.horizontalSpeed, expectedAccel, 0.01);
    simulate(sim, 1.0, FORWARD);
    t.near('최고 속도 = baseMaxSpeed 5.2m/s', sim.rig.horizontalSpeed, v, 0.01);
    const m = Math.round(1 / (config.movement.decelLambda * DT));
    simulate(sim, m * DT, IDLE);
    const expectedDecel = v * Math.pow(1 - evaluateDampingAlpha(config.movement.decelLambda, DT), m);
    t.near(`감속: ${m}틱 뒤 속도 = v·e^(−λt) (미끄러짐 없이 빠른 제동)`, sim.rig.horizontalSpeed, expectedDecel, 0.01);
    simulate(sim, 0.5, FORWARD);
    sim.rig.setMovementEnabled(false);
    t.equal('setMovementEnabled(false) 즉시 수평 속도 0', sim.rig.horizontalSpeed, 0);
    sim.rig.setMovementEnabled(true);

    sim.rig.setSpeedMultiplier(1.24);
    t.near('MoveSpeed 배율 반영: 5.2 × 1.24', sim.rig.effectiveMoveSpeed, 5.2 * 1.24, 1e-9);
    sim.rig.setSpeedMultiplier(1);

    const climb = (x: number) => {
      teleport(sim, x, -5);
      let maxBottom = 0;
      for (let i = 0; i < 120; i++) {
        simulate(sim, DT, FORWARD);
        maxBottom = Math.max(maxBottom, sim.rig.rawColliderBottomY);
      }
      return { maxBottom, z: sim.rig.physicsPosition.z };
    };
    const s10 = climb(4.5);
    t.check('0.10m 단차 자동 극복', s10.maxBottom >= 0.09, `${s10.maxBottom.toFixed(3)}m`);
    const s17 = climb(-4.5);
    t.check('0.17m 단차 자동 극복 (maxStepHeight 0.18m 이내)', s17.maxBottom >= 0.16, `${s17.maxBottom.toFixed(3)}m`);
    const s25 = climb(-9);
    t.check('0.25m 턱은 넘지 못함 (앞에서 멈춤)', s25.maxBottom < 0.05 && s25.z > -9.2, `바닥 최고 ${s25.maxBottom.toFixed(3)}m, z ${s25.z.toFixed(2)}`);
    const r20 = climb(10);
    t.check('20° 경사 등판', r20.maxBottom > 1.0, `${r20.maxBottom.toFixed(2)}m`);
    const r45 = climb(-14);
    t.check('45° 경사는 오르지 못함 (최대 38°)', r45.maxBottom < 0.5, `${r45.maxBottom.toFixed(2)}m`);
  });
  return finishTest('2b', '이동 물리 (가감속 수식·단차·경사)', t);
}

// ───────────── 2c. 시선 제한·상태 게이트 ─────────────
function testLookLimits(): TestResult {
  const t = new TestCase();
  t.run('2c', () => {
    const sim = createSim();
    const cam = sim.rig.cameraRig;
    t.check('DRONE_SORTIE_FPV에서 마우스 룩 허용', cam.isLookEnabled);
    cam.applyLookDelta(0, -1e6);
    t.near('Pitch 상한 +62°', THREE.MathUtils.radToDeg(cam.pitch), config.camera.maxPitchDeg, 1e-6);
    cam.applyLookDelta(0, 1e6);
    t.near('Pitch 하한 −48° (발밑 수직 내려다보기 차단)', THREE.MathUtils.radToDeg(cam.pitch), config.camera.minPitchDeg, 1e-6);
    cam.applyLookDelta(12345, 0);
    simulate(sim, DT, IDLE);
    t.equal('회전 후에도 Roll = 0', cam.roll, 0);
    t.equal('Euler 순서 YXZ', cam.eyeNode.rotation.order, 'YXZ');

    sim.gsm.requestTransition(GameState.DRONE_RETURN_NORMAL);
    const before = cam.yaw;
    cam.applyLookDelta(500, 0);
    t.check('DRONE_RETURN_NORMAL에서는 마우스 룩 무시', cam.yaw === before && !cam.isLookEnabled);
    sim.rig.setMoveInput(FORWARD);
    simulate(sim, 0.3, FORWARD);
    t.equal('귀환 상태(이동 잠금)에서는 이동하지 않음', sim.rig.horizontalSpeed, 0);
  });
  return finishTest('2c', '시선 제한·Roll 0·상태 게이트', t);
}

// ───────────── 3. 360° 벙커 마커 ─────────────
function testCompass(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    teleport(sim, 12, -30);
    simulate(sim, 0.5, IDLE);
    const eye = sim.rig.cameraRig.eyeNode;
    const local = new THREE.Vector3();
    let maxError = 0;
    let onStripMismatch = 0;
    const half = config.fpv.compassSpanDeg / 2;
    for (let deg = 0; deg < 360; deg += 5) {
      sim.rig.cameraRig.setLook(THREE.MathUtils.degToRad(deg), 0);
      sim.scene.updateMatrixWorld(true);
      const eyePos = eye.getWorldPosition(new THREE.Vector3());
      const rel = THREE.MathUtils.radToDeg(relativeBearing(eyePos, BUNKER_HATCH_POSITION, sim.rig.cameraRig.yaw));
      // 독립 계산: 벙커를 카메라 좌표계로 옮겨 오른쪽(+x)·앞(−z) 각도를 잰다
      local.set(BUNKER_HATCH_POSITION.x, eyePos.y, BUNKER_HATCH_POSITION.z);
      eye.worldToLocal(local);
      const truth = THREE.MathUtils.radToDeg(Math.atan2(local.x, -local.z));
      maxError = Math.max(maxError, Math.abs(wrapDeg180(rel - truth)));
      const truthOnStrip = Math.abs(truth) <= half;
      if (truthOnStrip !== Math.abs(rel) <= half) onStripMismatch++;
    }
    t.check('72개 방향에서 마커 방위 = 카메라 기준 실제 방향 (오차 0.001° 이하)', maxError <= 1e-3, `최대 오차 ${maxError.toExponential(2)}°`);
    t.equal('나침반 띠 안/밖(가장자리 고정) 판정 일치', onStripMismatch, 0);
    const pos = sim.rig.physicsPosition;
    t.near('벙커 거리 = 수평 직선거리', horizontalDistance(pos, BUNKER_HATCH_POSITION), Math.hypot(12, 30), 0.05);

    // 벙커를 정면으로 보면 0°, 등지면 ±180°
    const facing = Math.atan2(-(BUNKER_HATCH_POSITION.x - pos.x), -(BUNKER_HATCH_POSITION.z - pos.z));
    sim.rig.cameraRig.setLook(facing, 0);
    t.near('벙커 정면 응시 → 상대 방위 0°', THREE.MathUtils.radToDeg(relativeBearing(pos, BUNKER_HATCH_POSITION, sim.rig.cameraRig.yaw)), 0, 1e-6);
    sim.rig.cameraRig.setLook(facing + Math.PI / 2, 0);
    t.near('왼쪽으로 90° 돌면 벙커는 오른쪽 +90°', THREE.MathUtils.radToDeg(relativeBearing(pos, BUNKER_HATCH_POSITION, sim.rig.cameraRig.yaw)), 90, 1e-6);
  });
  return finishTest('3', '360° 벙커 귀환 마커', t);
}

// ───────────── 4. 뷰모델 티어 ─────────────
function testViewmodel(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const vm = new DroneViewmodel(config);
    const still = { yawRate: 0, pitchRate: 0, localVelocityX: 0, localVelocityZ: 0, maxSpeed: 5.2, timeSec: 0 };
    const settle = (sec: number) => {
      for (let i = 0; i < Math.round(sec / DT); i++) vm.update(DT, { ...still, timeSec: i * DT });
    };
    vm.setChiselTier(1);
    settle(0.6);
    let s = vm.getState();
    t.check('Tier 1: 오른팔만 전진, 왼팔 수납', s.rightDeploy > 0.99 && s.leftDeploy < 0.01, `R ${s.rightDeploy.toFixed(3)} / L ${s.leftDeploy.toFixed(3)}`);
    t.check('Tier 1: 열선 코일 꺼짐', !s.heatCoilVisible);
    vm.setChiselTier(2);
    settle(0.6);
    s = vm.getState();
    t.check('Tier 2: 양팔 전진', s.rightDeploy > 0.99 && s.leftDeploy > 0.99, `R ${s.rightDeploy.toFixed(3)} / L ${s.leftDeploy.toFixed(3)}`);
    t.check('Tier 2: 열선 코일 꺼짐', !s.heatCoilVisible);
    vm.setChiselTier(3);
    t.check('Tier 3: 열선 코일 즉시 표시', vm.getState().heatCoilVisible);
    settle(0.6);
    s = vm.getState();
    t.equal('Tier 3: 코일 발광색 #FF4D1A', s.heatCoilEmissiveHex, '#FF4D1A');
    t.check('Tier 3: 코일 발광 강도 > 1 (HDR)', s.heatCoilEmissiveIntensity > 1, s.heatCoilEmissiveIntensity.toFixed(2));

    const piston = vm.getArmObject('right').getObjectByName('ChiselPiston')!;
    vm.triggerStrikeRecoil('right', true);
    vm.update(DT, still);
    const punched = piston.position.z;
    t.check('타격 반동: 팁이 앞(−Z)으로 펀치', punched < -0.05, `${(punched * 1000).toFixed(1)}mm`);
    settle(0.5);
    t.check('반동 후 원위치 복귀', Math.abs(piston.position.z) < 0.001, `${(piston.position.z * 1000).toFixed(3)}mm`);
    vm.setChiselTier(1);
    settle(0.6);
    vm.triggerStrikeRecoil('left', false);
    vm.update(DT, still);
    t.near('수납된 왼팔은 반동하지 않음 (Tier 1)', vm.getArmObject('left').getObjectByName('ChiselPiston')!.position.z, 0, 1e-12);
    t.throws('잘못된 티어(4)는 거부', () => vm.setChiselTier(4 as 1));
    vm.dispose();
  });
  return finishTest('4', '뷰모델 티어 전환·반동', t);
}

// ───────────── 5. 경고 임계 상태 ─────────────
function testWarningState(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const logger = new CaptureLogger();
    const bus = new EventBus<GameEventMap>(logger);
    const maxHeat = maxZoneHeatMultiplier(loadStage1BalanceConfig());
    const fx = new FpvEffectState(bus, config, maxHeat);
    t.equal('게이지 50%: 청록', gaugeVisualState(50, 100, config.gaugeWarningRatio).color, '#00E5FF');
    t.equal('게이지 20%: 경고 진입 (≤ 20%)', gaugeVisualState(20, 100, config.gaugeWarningRatio).isWarning, true);
    t.equal('게이지 15%: #FF4D1A', gaugeVisualState(15, 100, config.gaugeWarningRatio).color, '#FF4D1A');

    bus.publish('GaugeState', { current: 15, max: 100, isWarning: true, isDepleted: false });
    t.equal('15% 이벤트 → 후처리 경고 목표 1', fx.warningTarget, 1);
    for (let i = 0; i < 180; i++) fx.update(DT, i * DT);
    t.check('3초 뒤 경고 왜곡 강도 ≈ 1 (서서히 상승)', fx.warning > 0.99, fx.warning.toFixed(4));
    bus.publish('GaugeState', { current: 80, max: 100, isWarning: false, isDepleted: false });
    t.equal('80% 이벤트 → 경고 해제', fx.warningTarget, 0);

    bus.publish('ZoneHeatChanged', { zoneId: 'Zone1A', heatMultiplier: 1.0 });
    t.equal('Zone 1-A (×1.0, 연출값 없음) → 배율 환산 0', fx.ambientTarget, 0);
    bus.publish('ZoneHeatChanged', { zoneId: 'Zone1B', heatMultiplier: 1.6 });
    t.near('Zone 1-B (×1.6, 연출값 없음) → 0.4', fx.ambientTarget, 0.4, 1e-9);
    bus.publish('ZoneHeatChanged', { zoneId: 'ZONE_1C', heatMultiplier: 2.5, ambientHeatVfxIntensity: 0.65 });
    t.equal('Step 4: 구역 연출값이 있으면 그 값 (1-C 0.65)', fx.ambientTarget, 0.65);
    t.equal('최대 열기 배율은 설정 파일에서 (2.5)', maxHeat, 2.5);
    t.equal('수식: heatIntensity(2.0, 2.5) = 2/3', heatIntensityFromMultiplier(2.0, 2.5), 2 / 3);
    fx.dispose();
    t.equal('구독 해제 후 누수 없음', bus.subscriberCount(), 0);
  });
  return finishTest('5', '게이지 15% 경고 상태', t);
}

// ───────────── 설정 검증 ─────────────
function testConfig(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    t.equal('drone_rig.config.json 눈높이 0.8', config.eyeHeightMeters, 0.8);
    t.equal('캡슐 전체 높이 1.06m', 2 * (config.collider.capsuleHalfHeight + config.collider.capsuleRadius), 1.06);
    t.throws('눈높이 1.2m(허용 0.7~0.9 밖)는 거부', () => parseDroneRigConfig({ ...rawDroneRig, eyeHeightMeters: 1.2 }));
    t.throws('호버 진폭 1cm(8mm 초과)는 거부', () =>
      parseDroneRigConfig({ ...rawDroneRig, camera: { ...rawDroneRig.camera, hoverBobAmplitudeMeters: 0.01 } }),
    );
    t.throws('경고 비율이 밸런스 설정과 다르면 거부', () => parseDroneRigConfig({ ...rawDroneRig, gaugeWarningRatio: 0.25 }));
  });
  return finishTest('cfg', '드론 설정 파일 검증', t);
}

function wrapDeg180(d: number): number {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

export async function runStep2Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testEyeHeight(), testDamping(), testMovementPhysics(), testLookLimits(), testCompass(), testViewmodel(), testWarningState(), testConfig()];
  return buildReport('Step 2 Drone Rig Verifier', tests, output);
}
```

## 수정 — `src/Debug/Step3HarvestVerifier.ts` (456줄)

```ts
/**
 * Step 3 공압 치즐 채굴 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 드론 리그 + 파괴 노드 + 치즐 도구를 고정 틱으로 돌려 수치로 확인한다.
 *  1. Pitch 0°(지평선) 고정, 1.8m 앞 0.45m 용암 기포 → 전방 투사 보정 조준으로 타격·파괴
 *  2. 3단 타격 시퀀스: 균열 1 → 균열 2 → 0.018s 히트스톱 + 9~14 Rapier 파편 + 바닥 노출 + 충돌체 비활성
 *  3. 원석 팝업 → 0.28s 뒤 자석 흡입 → 적재 + CargoUpdated
 *  4. 적재 100%: 원석이 지면에 남아 튀고 CargoFull 발행, 비우면 다시 흡입
 *  5. ChiselPower 1 → 4 → 7: 오른팔 단타 → 양팔 교대 → Tier 3 전이 균열
 *  + 홀드 타격이 1/HitsPerSec 주기의 개별 스트로크인지, 파편·드론 충돌 분리, 설정 검증
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { CargoFullEvent, GameEventMap, StrikeTargetChangedEvent } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { evaluateCrackStage, evaluateStrikeIntervalSec } from '../Core/Formulas/HarvestFormulas.ts';
import { GROUPS_DRONE, GROUPS_SHARD, groupsInteract } from '../Core/Physics/CollisionGroups.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { MAX_HITSTOP_SEC, loadChiselHarvestConfig, parseChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import rawChisel from '../Data/Configs/chisel_harvest.config.json' with { type: 'json' };
import { findUpgrade, loadStage1BalanceConfig } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadVolcanicNodesConfig, parseVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import rawNodes from '../Data/Configs/volcanic_nodes.config.json' with { type: 'json' };
import { RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import type { ChiselArm, ChiselTier } from '../Harvest/Chisel/PneumaticChiselTool.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { AIM_TEST_DRONE_POSITION, AIM_TEST_NODE_ID, SPLASH_CLUSTER_IDS, SPLASH_TEST_DRONE_POSITION, STEP3_NODE_PLACEMENTS } from './Step3NodeField.ts';
import { DRONE_SPAWN, buildTestRangePhysics } from './Step2TestRange.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const damageAt = (lv: number) => evaluateFormula(findUpgrade(balance, 'ChiselPower').effectFormula, lv);
const hpsAt = (lv: number) => evaluateFormula(findUpgrade(balance, 'ChiselAttackSpeed').effectFormula, lv);
const cargoCapacity = evaluateFormula(findUpgrade(balance, 'CargoCapacity').effectFormula, 1);

interface ArmLog {
  tiers: ChiselTier[];
  recoils: Array<{ arm: ChiselArm; shatter: boolean }>;
}

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly rig: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly cargo: CargoHold;
  readonly arms: ArmLog;
  readonly cargoEvents: Array<{ currentLoad: number; maxCapacity: number }>;
  readonly fullEvents: CargoFullEvent[];
  readonly targetEvents: StrikeTargetChangedEvent[];
  readonly logger: CaptureLogger;
  time: number;
  accumulator: number;
  /** 프레임마다 실제로 흐른 시뮬레이션 시간 기록. */
  readonly simDts: number[];
}

function createSim(seed = 7): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  buildTestRangePhysics(RAPIER, world);
  const scene = new THREE.Scene();
  const rig = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(rig);
  rigs.activate(RigStage.Stage1_Drone, DRONE_SPAWN);
  gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
  gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  const cargo = new CargoHold(bus, cargoCapacity);
  const arms: ArmLog = { tiers: [], recoils: [] };
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel,
    nodes: nodesConfig,
    placements: STEP3_NODE_PLACEMENTS,
    aim: () => readAimPose(rig.getCameraAnchor().node, rig.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(rig.interpolatedPosition),
    arms: {
      setChiselTier: (t) => arms.tiers.push(t),
      triggerStrikeRecoil: (arm, shatter) => arms.recoils.push({ arm, shatter }),
    },
    punch: rig.cameraRig,
    seed,
  });
  scene.add(kit.root);
  const sim: Sim = {
    world, bus, rig, kit, cargo, arms, logger,
    cargoEvents: [], fullEvents: [], targetEvents: [],
    time: 0, accumulator: 0, simDts: [],
  };
  bus.subscribe('CargoUpdated', (e) => sim.cargoEvents.push({ currentLoad: e.currentLoad, maxCapacity: e.maxCapacity }));
  bus.subscribe('CargoFull', (e) => sim.fullEvents.push(e));
  bus.subscribe('StrikeTargetChanged', (e) => sim.targetEvents.push(e));
  world.step();
  return sim;
}

/** 렌더 프레임 한 번 (main.ts 루프와 같은 순서). */
function frame(sim: Sim, realDt = DT): void {
  const simDt = sim.kit.consumeFrame(realDt);
  sim.simDts.push(simDt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.rig.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  sim.rig.update(simDt, Math.max(0, sim.accumulator / DT), sim.time);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.time += simDt;
}

function run(sim: Sim, seconds: number, each?: () => void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    each?.();
  }
}

function place(sim: Sim, x: number, z: number, yawDeg = 0, pitchDeg = 0): void {
  sim.rig.activateRig({ position: { x, y: 0, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
  sim.rig.setMovementEnabled(true);
  sim.world.step();
  run(sim, 0.1);
}

/** 한 번 클릭 = 쿨다운이 끝나 있으면 즉시 1타. 다음 클릭 전에 주기만큼 기다린다. */
function click(sim: Sim): void {
  sim.kit.tool.triggerPrimaryStrike();
  run(sim, sim.kit.tool.stats.intervalSec + 2 * DT);
}

// ───────────── 테스트 1: 지평선 조준 → 바닥 기포 타격 ─────────────

function testHorizonAssist(): TestResult {
  const t = new TestCase();
  const sim = createSim();
  place(sim, AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
  const node = sim.kit.field.get(AIM_TEST_NODE_ID)!;
  const eye = readAimPose(sim.rig.getCameraAnchor().node, sim.rig.cameraRig.pitch, { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 });
  const horiz = Math.hypot(node.basePosition.x - eye.origin.x, node.basePosition.z - eye.origin.z);
  t.near('기포까지 수평 거리 1.8m', horiz, 1.8, 0.01);
  t.near('기포 높이 0.45m', node.type.heightMeters, 0.45, 1e-9);
  t.near('카메라 Pitch 0°', THREE.MathUtils.radToDeg(sim.rig.cameraRig.pitch), 0, 1e-9);
  t.near('눈높이 0.80m', eye.origin.y - sim.rig.interpolatedGroundY, 0.8, 0.01);
  // 정면 수평 레이는 0.8m 높이를 지나가 0.45m 기포를 빗나간다 → 보정 조준이 잡아야 한다
  const target = sim.kit.tool.currentTarget;
  t.check('조준 대상 = 1.8m 앞 기포', target?.node.nodeId === AIM_TEST_NODE_ID, `대상 ${target?.node.nodeId ?? '없음'}`);
  t.equal('조준 방식 = 전방 투사 보정(assist)', target?.mode, 'assist');
  t.check('타격점이 기포 표면 (y ≤ 0.45m)', !!target && target.point.y <= 0.451, `타격점 y ${target?.point.y.toFixed(3)}`);
  t.check('타격 거리 ≤ 2.2m', !!target && target.distance <= 2.2, `${target?.distance.toFixed(3)}m`);
  t.check('StrikeTargetChanged 발행 (HUD 레티클 확장용)', sim.targetEvents.some((e) => e.nodeId === AIM_TEST_NODE_ID && e.mode === 'assist'));
  t.check('대상 노드 하이라이트(가장자리 발광) 켜짐', node.isTargeted);
  // 보정 Pitch 범위 밖(위로 20°)이면 보정하지 않는다
  sim.rig.cameraRig.setLook(0, THREE.MathUtils.degToRad(20));
  run(sim, 0.05);
  t.equal('Pitch +20°(범위 밖) → 대상 없음', sim.kit.tool.currentTarget, null);
  t.check('대상 해제 시 StrikeTargetChanged(null)', sim.targetEvents.at(-1)?.nodeId === null);
  sim.rig.cameraRig.setLook(0, 0);
  run(sim, 0.05);
  const hits = Math.ceil(node.maxDurability / damageAt(1));
  t.equal('Lv.1 피해로 필요한 타격 수 = 3', hits, 3);
  for (let i = 0; i < hits; i++) click(sim);
  t.check('클릭 3번으로 파괴', node.isShattered, `내구도 ${node.currentDurability}`);
  t.check('파괴 뒤 조준 해제 발행 (레티클 원래 크기로)', sim.targetEvents.at(-1)?.nodeId !== AIM_TEST_NODE_ID && !node.isTargeted, `마지막 대상 ${sim.targetEvents.at(-1)?.nodeId}`);
  return finishTest('1', '지평선(Pitch 0°) 조준으로 1.8m 앞 0.45m 기포 타격', t);
}

// ───────────── 테스트 2: 3박자 시퀀스 ─────────────

function testThreeBeatSequence(): TestResult {
  const t = new TestCase();
  const sim = createSim(11);
  place(sim, AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
  const node = sim.kit.field.get(AIM_TEST_NODE_ID)!;
  const crackStages = chisel.impactFeel.crackStages;

  click(sim);
  t.equal('1타: 균열 단계 1 (r 0.67)', node.crackStage, 1);
  t.equal('1타 단계 = 수식 evaluateCrackStage', node.crackStage, evaluateCrackStage(node.currentDurability / node.maxDurability, crackStages));
  t.check('1타: 균열선 발광이 생김', node.visualState.crack > 0.3 && node.visualState.heat > 0.5, JSON.stringify(node.visualState));
  t.check('1타: 오른팔 반동(파쇄 아님)', sim.arms.recoils.at(-1)?.arm === 'right' && sim.arms.recoils.at(-1)?.shatter === false);
  t.equal('1타: 히트스톱 없음', sim.kit.hitStop.count, 0);
  const heatAfter1 = node.visualState.heat;

  click(sim);
  t.equal('2타: 균열 단계 2 (r 0.33)', node.crackStage, 2);
  t.check('2타: 내부 발광 ×2', node.visualState.heat > heatAfter1 * 1.6, `${heatAfter1.toFixed(2)} → ${node.visualState.heat.toFixed(2)}`);
  t.check('2타: 열기 연기 켜짐', node.visualState.smoke);

  // 3타 = 파직: 같은 프레임 단위로 직접 관찰
  sim.kit.tool.triggerPrimaryStrike();
  const shatterFrame = sim.simDts.length;
  frame(sim);
  t.check('3타: 파쇄', node.isShattered);
  t.near('히트스톱 길이 0.018s', sim.kit.hitStop.lastDurationSec, 0.018, 1e-12);
  t.check('히트스톱 ≤ 0.02s', sim.kit.hitStop.lastDurationSec <= MAX_HITSTOP_SEC);
  // 히트스톱이 걸린 다음 프레임: 시뮬레이션 시간이 DT보다 짧게 흐름 (0.018s 멈춤)
  frame(sim);
  frame(sim);
  const frozen = sim.simDts.slice(shatterFrame, shatterFrame + 3).reduce((s, d) => s + (DT - d), 0);
  t.near('멈춘 시뮬레이션 시간 합 = 0.018s', frozen, 0.018, 1e-9);
  const shards = sim.kit.shards.lastBurstCount;
  t.check('물리 파편 9~14개', shards >= 9 && shards <= 14, `${shards}개`);
  t.equal('활성 파편 수 = 생성 수', sim.kit.shards.activeCount, shards);
  t.check('원래 노드 충돌체 비활성', !node.collider.isEnabled());
  t.check('원래 노드 메시 숨김', !node.visualState.bodyVisible);
  t.check('슬레이트+노랑 줄무늬 문명 바닥 노출', node.isFloorRevealed);
  t.check('파쇄 반동(isShatter) 전달', sim.arms.recoils.at(-1)?.shatter === true);
  t.check('카메라 펀치 발생', sim.rig.cameraRig.impactPunch.backMeters > 0);

  // 파편이 실제로 튀어 오르고 퍼진다
  let maxY = 0;
  let maxSpread = 0;
  run(sim, 0.35, () => {
    for (const p of sim.kit.shards.activePositions()) {
      maxY = Math.max(maxY, p.y);
      maxSpread = Math.max(maxSpread, Math.hypot(p.x - node.basePosition.x, p.z - node.basePosition.z));
    }
  });
  t.check('파편이 위로 튐 (최고 높이 > 노드 높이)', maxY > node.type.heightMeters, `최고 ${maxY.toFixed(2)}m`);
  t.check('파편이 바깥으로 퍼짐 (> 반지름)', maxSpread > node.type.radiusMeters, `최대 ${maxSpread.toFixed(2)}m`);
  t.check('파편·드론 캡슐 충돌 그룹 분리', !groupsInteract(GROUPS_SHARD, GROUPS_DRONE));

  // 드론이 파편 더미를 그대로 지나간다 (파편이 길을 막지 않음)
  sim.rig.setMoveInput({ forward: 1, right: 0 });
  const startZ = sim.rig.physicsPosition.z;
  run(sim, 0.8);
  sim.rig.setMoveInput({ forward: 0, right: 0 });
  t.check('드론이 파편 구역을 통과', sim.rig.physicsPosition.z < node.basePosition.z - 0.2, `z ${startZ.toFixed(2)} → ${sim.rig.physicsPosition.z.toFixed(2)}`);

  // 수명 1.6s + 페이드 0.45s 뒤 모두 풀로 복귀
  run(sim, chisel.shatterPhysics.shardLifetimeSec + chisel.shatterPhysics.shardFadeDurationSec);
  t.equal('2.05s 뒤 파편 전부 풀 복귀', sim.kit.shards.activeCount, 0);
  return finishTest('2', '3박자 균열 → 파직 (히트스톱·물리 파편·바닥 노출)', t);
}

// ───────────── 테스트 3: 팝콘 원석 + 자석 흡입 ─────────────

function testOreMagnet(): TestResult {
  const t = new TestCase();
  const sim = createSim(23);
  place(sim, AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
  const node = sim.kit.field.get(AIM_TEST_NODE_ID)!;
  const shattered: { count: number; weight: number }[] = [];
  sim.kit.tool.onNodeShattered.subscribe((r) => shattered.push({ count: r.drops.reduce((s, d) => s + d.amount, 0), weight: r.drops.reduce((s, d) => s + d.amount * (node.type.drops.find((x) => x.materialType === d.type)?.unitWeight ?? 1), 0) }));
  const collected: number[] = [];
  sim.kit.ores.onCollected.subscribe((e) => collected.push(e.comboIndex));
  click(sim);
  click(sim);
  sim.kit.tool.triggerPrimaryStrike();
  const eventsBefore = sim.cargoEvents.length;
  frame(sim);
  t.check('파쇄 + 원석 생성', node.isShattered && shattered.length === 1);
  const dropCount = shattered[0]?.count ?? 0;
  t.check('드롭 수 = 설정 범위 (VolcanicSlag 2~4)', dropCount >= 2 && dropCount <= 4, `${dropCount}개`);
  t.equal('생성 직후 모두 팝업 상태', sim.kit.ores.countInState('pop'), dropCount);
  const spawnY = node.centroid(new THREE.Vector3()).y;
  let maxY = 0;
  let firstMagnetAge = Infinity;
  run(sim, 0.27, () => {
    for (const o of sim.kit.ores.snapshot()) maxY = Math.max(maxY, o.y);
  });
  t.equal('0.27s까지는 흡입 없음 (팝업 유지)', sim.kit.ores.countInState('magnet'), 0);
  t.check('팝콘처럼 위로 솟음 (≥ 0.3m 상승)', maxY - spawnY >= 0.3, `상승 ${(maxY - spawnY).toFixed(2)}m`);
  run(sim, 0.05, () => {
    for (const o of sim.kit.ores.snapshot()) if (o.state === 'magnet') firstMagnetAge = Math.min(firstMagnetAge, o.age);
  });
  t.check('0.28s 직후 자석 흡입 시작', firstMagnetAge >= 0.28 - 1e-6 && firstMagnetAge <= 0.28 + 2 * DT, `흡입 시작 나이 ${firstMagnetAge.toFixed(3)}s`);
  run(sim, 1.2);
  t.equal('모든 원석 수거', sim.kit.ores.activeCount, 0);
  t.equal('적재량 = 드롭 무게 합', sim.cargo.currentLoad, shattered[0]?.weight ?? -1);
  t.equal('CargoUpdated 발행 수 = 원석 수', sim.cargoEvents.length - eventsBefore, dropCount);
  t.check('콤보 인덱스 연속 증가 (수거음 반음씩 상승)', collected.every((c, i) => c === i), `[${collected.join(',')}]`);
  t.equal('예약 무게 0으로 정리', sim.kit.ores.reservedWeight, 0);
  return finishTest('3', '원석 팝업 → 0.28s 뒤 자석 흡입 → CargoUpdated', t);
}

// ───────────── 테스트 4: 적재함 가득 ─────────────

function testCargoFull(): TestResult {
  const t = new TestCase();
  const sim = createSim(31);
  place(sim, AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
  sim.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, sim.cargo.maxCapacity);
  t.equal('적재 100%', sim.cargo.currentLoad, sim.cargo.maxCapacity);
  for (let i = 0; i < 3; i++) click(sim);
  run(sim, 0.6);
  const stranded = sim.kit.ores.countInState('stranded');
  t.check('원석이 흡입되지 않고 지면에 남음', stranded >= 2 && sim.kit.ores.countInState('magnet') === 0, `지면 ${stranded}개`);
  t.equal('적재량 그대로', sim.cargo.currentLoad, sim.cargo.maxCapacity);
  t.check('CargoFull 이벤트 발행', sim.fullEvents.length >= 1, `${sim.fullEvents.length}회, 남은 무게 ${sim.fullEvents[0]?.strandedWeight}`);
  // 제자리 통통: 1.5초 동안 높이가 오르내리지만 바닥 근처에 머문다
  let minY = Infinity;
  let maxY = 0;
  run(sim, 1.5, () => {
    for (const o of sim.kit.ores.snapshot()) {
      minY = Math.min(minY, o.y);
      maxY = Math.max(maxY, o.y);
    }
  });
  t.check('지면에서 제자리 통통 튐 (0.03~0.2m)', minY <= 0.04 && maxY > 0.06 && maxY < 0.25, `y ${minY.toFixed(3)} ~ ${maxY.toFixed(3)}`);
  t.equal('여전히 지면에 남음', sim.kit.ores.countInState('stranded'), stranded);
  t.check('경고 남발 방지 (1.2s 쿨다운)', sim.fullEvents.length <= 3, `${sim.fullEvents.length}회`);
  // 적재함을 비우면 다시 빨려 들어온다
  sim.cargo.drainAll();
  run(sim, 1.5);
  t.equal('비운 뒤 지면 원석 재흡입·수거', sim.kit.ores.activeCount, 0);
  t.check('수거 후 적재량 > 0', sim.cargo.currentLoad >= stranded, `${sim.cargo.currentLoad}`);
  return finishTest('4', '적재 100% → 원석 지면 잔류 + 경고 맥동 + CargoFull', t);
}

// ───────────── 테스트 5: 티어 진화 ─────────────

function testTiers(): TestResult {
  const t = new TestCase();
  const sim = createSim(41);
  const tool = sim.kit.tool;
  // 허공 타격 (위로 30°: 대상 없음) 으로 팔 패턴만 본다
  place(sim, 10, -4, 0, 30);
  const armsOf = (n: number) => {
    sim.arms.recoils.length = 0;
    for (let i = 0; i < n; i++) click(sim);
    return sim.arms.recoils.map((r) => r.arm).join(',');
  };
  tool.setUpgradeLevel(1, 1);
  t.equal('Power 1 → Tier 1', tool.currentTier, 1);
  t.equal('Tier 1: 오른팔 단타', armsOf(4), 'right,right,right,right');
  tool.setUpgradeLevel(4, 1);
  t.equal('Power 4 → Tier 2', tool.currentTier, 2);
  t.equal('뷰모델 Tier 2 전환', sim.arms.tiers.at(-1), 2);
  t.equal('Tier 2: 양팔 교대', armsOf(4), 'right,left,right,left');
  tool.setUpgradeLevel(7, 1);
  t.equal('Power 7 → Tier 3', tool.currentTier, 3);
  t.equal('뷰모델 Tier 3 (코일 점등)', sim.arms.tiers.at(-1), 3);
  t.near('Lv.7 피해 = 수식 10×(1+0.35×6)', tool.stats.damage, damageAt(7), 1e-9);

  // 3개 묶음 가운데 기포를 친다
  place(sim, SPLASH_TEST_DRONE_POSITION.x, SPLASH_TEST_DRONE_POSITION.z, 0, 0);
  const [left, center, right] = SPLASH_CLUSTER_IDS.map((id) => sim.kit.field.get(id)!);
  const far = sim.kit.field.get('Blister_SplashFar')!;
  t.check('조준 = 묶음 가운데', tool.currentTarget?.node === center, `대상 ${tool.currentTarget?.node.nodeId}`);
  const hitPoint = tool.currentTarget!.point.clone();
  const before = [left, right, far].map((n) => n.currentDurability);
  const shockBefore = sim.kit.vfx.activeRingCount;
  tool.triggerPrimaryStrike();
  frame(sim);
  const splash = damageAt(7) * chisel.tierEvolution.tier3SplashDamageRatio;
  t.check('가운데 기포 파쇄', center.isShattered);
  for (const [i, n] of [left, right].entries()) {
    const d = Math.hypot(n.basePosition.x - hitPoint.x, n.basePosition.z - hitPoint.z);
    t.near(`${n.nodeId} 전이 피해 = 피해×0.35 (거리 ${d.toFixed(2)}m)`, before[i] - n.currentDurability, splash, 1e-9);
    t.check(`${n.nodeId} 연쇄 균열`, n.crackStage >= 1 && !n.isShattered, `단계 ${n.crackStage}`);
  }
  t.equal('반경 1.45m 밖 기포는 피해 없음', far.currentDurability, before[2]);
  t.check('붉은 열기 충격파 링 VFX', sim.kit.vfx.activeRingCount > shockBefore);

  // Tier 2에서는 전이가 없다
  const sim2 = createSim(43);
  sim2.kit.tool.setUpgradeLevel(4, 1);
  place(sim2, SPLASH_TEST_DRONE_POSITION.x, SPLASH_TEST_DRONE_POSITION.z, 0, 0);
  const l2 = sim2.kit.field.get(SPLASH_CLUSTER_IDS[0])!;
  click(sim2);
  t.equal('Tier 2: 인접 노드 피해 없음', l2.currentDurability, l2.maxDurability);
  return finishTest('5', 'ChiselPower 1 → 4 → 7: 단타 → 양팔 교대 → Tier 3 전이 균열', t);
}

// ───────────── 추가: 홀드 연타 = 개별 스트로크 ─────────────

function testDiscreteCadence(): TestResult {
  const t = new TestCase();
  const sim = createSim(51);
  place(sim, 10, -4, 0, 30); // 허공
  const tool = sim.kit.tool;
  for (const speedLv of [1, 5]) {
    tool.setUpgradeLevel(1, speedLv);
    run(sim, 1);
    const times: number[] = [];
    const unsub = tool.onStrikeExecuted.subscribe((c) => times.push(c.timestampSec));
    tool.setTriggerHeld(true);
    run(sim, 3);
    tool.setTriggerHeld(false);
    run(sim, 0.5);
    unsub();
    const interval = evaluateStrikeIntervalSec(hpsAt(speedLv));
    const gaps = times.slice(1).map((x, i) => x - times[i]);
    const meanGap = gaps.reduce((s, g) => s + g, 0) / Math.max(1, gaps.length);
    t.check(`Lv.${speedLv}: 3초 홀드 → ${Math.floor(3 / interval) + 1}타 안팎`, Math.abs(times.length - (3 / interval + 1)) <= 1.01, `${times.length}타, 주기 ${interval.toFixed(3)}s`);
    t.check(`Lv.${speedLv}: 타격 간격 ≥ 1/HitsPerSec (프레임 반올림만큼만 늦음)`, gaps.every((g) => g >= interval - 1e-6 && g <= interval + DT + 1e-6), `평균 ${meanGap.toFixed(4)}s`);
  }
  // 버튼을 떼면 즉시 멈춘다
  const before = tool.stats.strikes;
  run(sim, 1);
  t.equal('홀드 해제 뒤 추가 타격 없음', tool.stats.strikes, before);
  // 클릭 연타가 주기보다 빨라도 한 주기에 1타 (버퍼 1회)
  tool.setUpgradeLevel(1, 1);
  run(sim, 1);
  const s0 = tool.stats.strikes;
  for (let i = 0; i < 6; i++) {
    tool.triggerPrimaryStrike();
    frame(sim);
  }
  run(sim, tool.stats.intervalSec);
  t.equal('빠른 6연클릭(0.1s) → 2타 (즉시 1 + 버퍼 1)', tool.stats.strikes - s0, 2);
  return finishTest('6', '홀드·연클릭도 1/HitsPerSec 주기의 개별 스트로크 (지속 드릴 금지)', t);
}

// ───────────── 추가: 설정 검증 ─────────────

function testConfigs(): TestResult {
  const t = new TestCase();
  const mutate = (path: string[], value: unknown) => {
    const copy = JSON.parse(JSON.stringify(rawChisel)) as Record<string, Record<string, unknown>>;
    copy[path[0]][path[1]] = value;
    return copy;
  };
  t.throws('히트스톱 0.025s(> 0.02) 거부', () => parseChiselHarvestConfig(mutate(['impactFeel', 'hitstopDurationSec'], 0.025)));
  t.throws('하이패스 120Hz(< 140) 거부', () => parseChiselHarvestConfig(mutate(['audio', 'stage1HighPassCutoffHz'], 120)));
  t.throws('Tier 2 레벨이 밸런스(4)와 다르면 거부', () => parseChiselHarvestConfig(mutate(['tierEvolution', 'tier2UnlockPowerLevel'], 5)));
  t.throws('파편 최소 > 최대 거부', () => parseChiselHarvestConfig(mutate(['shatterPhysics', 'shardsPerNodeMin'], 20)));
  const nodes = JSON.parse(JSON.stringify(rawNodes)) as { nodes: Array<{ drops: Array<Record<string, unknown>> }> };
  nodes.nodes[0].drops[0].materialType = 'PetrifiedPart';
  t.throws('드롭 표에 PetrifiedPart 거부', () => parseVolcanicNodesConfig(nodes));
  t.equal('노드 종류 5개 (Step 4: 마그마 결정·유황 분기공 추가)', nodesConfig.nodes.length, 5);
  t.equal('명세 하이패스 140Hz', chisel.audio.stage1HighPassCutoffHz, 140);
  return finishTest('cfg', '채굴 설정 파일 검증', t);
}

export async function runStep3Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testHorizonAssist(), testThreeBeatSequence(), testOreMagnet(), testCargoFull(), testTiers(), testDiscreteCadence(), testConfigs()];
  return buildReport('Step 3 공압 치즐 채굴 검증', tests, output);
}
```

## 생성 — `src/Debug/Step4ExteriorHarness.ts` (195줄)

```ts
/**
 * Step 4 외부 화산 디버그 하네스 (개발 빌드 전용).
 * 단축키 — 0: 게이지 0 (긴급 강제 회수) · 9: 게이지 15% · K: 냉각제 카트리지 +3
 *          L: 시험 화물 (화산 슬래그 10 + 유압 다리 파츠) · Z: 다음 구역 입구로 이동 · N: 다음 파츠 단서 앞으로 이동
 *          M: 해치 앞 4m로 이동 (정상 귀환 시험)
 * 게임 조작 — Q/우클릭: 파츠 스캐너 · C: 냉각제 사용
 * 자동 점검용 API: window.__volcano.exterior
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { PartLifecycleState, ProcessedCurrencyType, RawMaterialType } from '../Data/Enums/index.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { Stage1HarvestKit } from '../Harvest/Stage1HarvestKit.ts';
import type { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import type { ExteriorHudLayer } from '../Rigs/Drone/Fpv/ExteriorHudLayer.ts';
import type { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';

export interface Step4HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly drone: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly expedition: ExteriorExpedition;
  readonly zonesConfig: ExteriorZonesConfig;
  readonly partsConfig: ExosuitPartsConfig;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly effects: FpvEffectState;
  readonly exteriorHud: ExteriorHudLayer;
  readonly camera: THREE.PerspectiveCamera;
  readonly startSortie: () => void;
}

export class Step4ExteriorHarness {
  private readonly d: Step4HarnessDeps;
  private readonly toast: HTMLDivElement;
  private zoneCursor = -1;
  private partCursor = -1;
  private readonly sortieLog: string[] = [];

  constructor(deps: Step4HarnessDeps) {
    this.d = deps;
    this.toast = document.createElement('div');
    Object.assign(this.toast.style, {
      position: 'fixed', top: '64px', right: '18px', padding: '4px 8px', zIndex: '6', pointerEvents: 'none',
      color: '#F0F8FF', background: 'rgba(43,47,54,0.6)', font: '11px/1.4 Consolas, monospace', opacity: '0', transition: 'opacity 0.4s',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(this.toast);
    window.addEventListener('keydown', (e) => this.onKey(e));
    deps.bus.subscribe('SortieReturn', (e) => this.sortieLog.push(`${e.kind}:${e.phase}`));
    this.installApi();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    const d = this.d;
    switch (e.code) {
      case 'Digit0':
        d.expedition.gauge.debugSetGauge(0);
        this.flash('게이지 0 → 긴급 강제 회수');
        break;
      case 'Digit9':
        d.expedition.gauge.debugSetGauge(d.expedition.gauge.maxGauge * 0.15);
        this.flash('게이지 15%');
        break;
      case 'KeyK':
        d.inventory.addCurrency(ProcessedCurrencyType.CoolantCartridge, 3);
        this.flash(`냉각제 +3 (보유 ${d.inventory.currency(ProcessedCurrencyType.CoolantCartridge)})`);
        break;
      case 'KeyL':
        this.loadTestCargo(10, 'Legs');
        this.flash('시험 화물: 슬래그 10 + 유압 다리');
        break;
      case 'KeyZ': {
        const zones = d.zonesConfig.zones;
        this.zoneCursor = (this.zoneCursor + 1) % zones.length;
        const z = zones[this.zoneCursor];
        this.teleport(0, -(z.zRangeMeters[0] + 1.5), 0);
        this.flash(`${z.zoneId} 입구`);
        break;
      }
      case 'KeyN': {
        const parts = d.partsConfig.parts;
        this.partCursor = (this.partCursor + 1) % parts.length;
        const p = parts[this.partCursor];
        this.gotoPart(p.partId, 6);
        this.flash(`${p.displayName} 단서 앞 6m`);
        break;
      }
      case 'KeyM':
        this.teleport(0, -4, 0);
        this.flash('해치 앞 4m');
        break;
      default:
        return;
    }
  }

  private flash(text: string): void {
    this.toast.textContent = `[DEBUG] ${text}`;
    this.toast.style.opacity = '1';
    window.clearTimeout(Number(this.toast.dataset.timer));
    this.toast.dataset.timer = String(window.setTimeout(() => (this.toast.style.opacity = '0'), 1400));
  }

  /** 드론을 (x, z)로 옮긴다. yawDeg 0 = −Z(북쪽, 개척 방향). */
  teleport(x: number, z: number, yawDeg: number, pitchDeg = 0): void {
    const d = this.d;
    d.drone.activateRig({ position: { x, y: d.expedition.world.groundHeightAt(x, z), z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
    d.drone.setMovementEnabled(d.gsm.current === GameState.DRONE_SORTIE_FPV);
  }

  /** 파츠 노드를 distance m 앞(+Z 쪽, 벙커 방향)에서 바라보는 자리로. */
  gotoPart(partId: ExosuitPartId, distance: number): void {
    const node = this.d.expedition.partField.nodeFor(partId);
    const { x, z } = node.basePosition;
    this.teleport(x, z + distance, 0, -6);
  }

  /** 화물에 원자재 n개 + 파츠 하나를 바로 싣는다 (파츠는 InDroneCargo로, 노드는 파쇄 상태로). */
  loadTestCargo(rawCount: number, partId: ExosuitPartId | null): void {
    const d = this.d;
    d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, rawCount, 1);
    if (partId && d.parts.stateOf(partId) === PartLifecycleState.BuriedInField) {
      d.cargo.tryAddPart(partId);
      d.parts.transition(partId, PartLifecycleState.InDroneCargo);
      d.expedition.partField.nodeFor(partId).retire();
    }
  }

  private installApi(): void {
    const d = this.d;
    const ex = d.expedition;
    const api = {
      startSortie: () => d.startSortie(),
      state: () => d.gsm.current,
      teleport: (x: number, z: number, yawDeg = 0, pitchDeg = 0) => this.teleport(x, z, yawDeg, pitchDeg),
      gotoPart: (partId: ExosuitPartId, distance = 6) => this.gotoPart(partId, distance),
      dronePos: () => d.drone.interpolatedPosition.clone(),
      zone: () => ex.zones.current.zoneId,
      gauge: () => ({
        current: ex.gauge.currentGauge,
        max: ex.gauge.maxGauge,
        ratio: ex.gauge.normalizedRatio,
        heat: ex.gauge.currentHeatLoad,
        warning: ex.gauge.isWarningState,
        depleted: ex.gauge.isDepleted,
        drain: ex.gauge.lastDrain,
      }),
      setGauge: (ratio: number) => ex.gauge.debugSetGauge(ex.gauge.maxGauge * ratio),
      effects: () => ({ heat: d.effects.heat, pulse: d.effects.pulse, warning: d.effects.isWarning, ...d.effects.overrides }),
      addCoolant: (n = 3) => d.inventory.addCurrency(ProcessedCurrencyType.CoolantCartridge, n),
      coolant: () => ex.director.useCoolant(),
      coolantCount: () => d.inventory.currency(ProcessedCurrencyType.CoolantCartridge),
      scan: () => ex.director.scan(d.drone.interpolatedPosition),
      pings: () => ex.scanner.visiblePings().map((p) => ({ nodeId: p.nodeId, kind: p.kind, label: p.label, distanceAtScan: p.distanceAtScan })),
      scanner: () => ({ pulsing: ex.scanner.isPulsing, ringRadius: ex.scanner.currentRingRadius, cooldown: ex.scanner.cooldownRemaining, scheduled: ex.scanner.activePings.length }),
      loadTestCargo: (raw = 10, partId: ExosuitPartId | null = 'Legs') => this.loadTestCargo(raw, partId),
      cargo: () => d.cargo.snapshot(),
      bin: () => d.inventory.binSnapshot(),
      partState: (partId: ExosuitPartId) => d.parts.stateOf(partId),
      partNode: (partId: ExosuitPartId) => {
        const n = ex.partField.nodeFor(partId);
        return { shattered: n.isShattered, x: n.basePosition.x, y: n.basePosition.y, z: n.basePosition.z, durability: n.currentDurability, requiredTier: n.requiredToolTier, clueVisible: n.clue.root.visible, clueHeight: n.clue.heightMeters, corePulse: n.corePulse };
      },
      returnPhase: () => ex.returns.phase,
      armed: () => ex.returns.isArmed,
      report: () => ex.returns.report,
      hudCenter: () => d.exteriorHud.centerText,
      hudReport: () => d.exteriorHud.reportText,
      hudBanner: () => d.exteriorHud.bannerText,
      sortieLog: () => this.sortieLog.slice(),
      beacons: () => ex.world.beacons.map((b) => ({ name: b.name, opacity: b.material.opacity, visible: b.visible })),
      /** 화면에 투영한 대상 위치 (−1~1이면 화면 안). 안테나 유도등이 보이는지 확인. */
      project: (x: number, y: number, z: number) => {
        const v = new THREE.Vector3(x, y, z).project(d.camera);
        return { x: v.x, y: v.y, z: v.z, onScreen: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1 };
      },
      setTier: (powerLevel: number) => d.kit.tool.setUpgradeLevel(powerLevel, d.kit.tool.stats.speedLevel),
      target: () => d.kit.tool.currentTarget?.node.nodeId ?? null,
      strike: () => d.kit.tool.triggerPrimaryStrike(),
    };
    const w = window as unknown as { __volcano: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), exterior: api };
  }
}
```

## 생성 — `src/Debug/Step4ExteriorVerifier.ts` (613줄)

```ts
/**
 * Step 4 외부 화산 서브존·파츠·게이지 리스크-리턴 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 드론 리그 + 채굴 키트 + 외부 탐사(지형·파츠·게이지·스캐너·귀환)를 고정 틱으로 돌려 수치로 확인한다.
 *  1. 해치 0m → 160m 주행: 구역 1-A → 1-B → 1-C 전환·열기 연출값, 지면 기복 ≤ 0.14m, 안테나 유도등(1.2Hz)이 어디서든 뒤돌면 보임
 *  2. 5개 파츠 수직 단서 2.5~4.0m가 0.8m 눈높이에서 보임 + Q 스캔: 청록 링 1.1초 확장·핑·거리 글자·3.5초·쿨다운
 *  3. 1-C(×2.5) 소모율 = 1-A(×1.0)의 2.5배, 타격 열 부하 +0.45·냉각 1.8/s, 경고 20%·냉각제
 *  4. 정상 귀환: 원자재 + 파츠 1개 → 해치 센서 → 1.5초 제염 → 100% 회수함 이송 → 게이지 100% → BUNKER_FPS
 *  5. 긴급 강제 회수: 원석 10 + Legs, 게이지 0 → 1.2초 신호 두절 → 7개 회수(LossRatio 0.35) → Legs가 [-6.5, 0, -34]에 재스폰 → 2.5초 리포트
 *  + 티어 부족 튕김, 미수거 파츠 원석 재스폰, 설정 교차 검증
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap, SortieReturnEvent, StrikeBlockedEvent, ZoneHeatChangedEvent } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { evaluateGaugeDrainPerSec } from '../Core/Formulas/FormulaEvaluator.ts';
import { GROUPS_DRONE, GROUPS_TRIGGER, QUERY_NODES_ONLY, QUERY_WORLD_AND_NODES, QUERY_WORLD_ONLY, groupsInteract } from '../Core/Physics/CollisionGroups.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig, parseExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import rawParts from '../Data/Configs/exosuit_parts.config.json' with { type: 'json' };
import { loadExteriorZonesConfig, parseExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import rawZones from '../Data/Configs/exterior_zones.config.json' with { type: 'json' };
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { PartLifecycleState, ProcessedCurrencyType, RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { EXTERIOR_DRONE_SPAWN, buildExteriorExpedition, partFieldOrigins } from '../World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';
import { evaluateScanRingRadius } from '../World/Scanner/PartScannerSystem.ts';
import { buildExteriorLayout, buildHeightSamples, evaluateGroundHeight } from '../World/Terrain/ExteriorLayout.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const zonesConfig = loadExteriorZonesConfig();
const partsConfig = loadExosuitPartsConfig();
const effectAt = (id: string, level = 1) => evaluateFormula(findUpgrade(balance, id).effectFormula, level);
const GP = zonesConfig.gaugeFormulaParams;
const SEQ = zonesConfig.returnSequence;

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rig: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly ex: ExteriorExpedition;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly effects: FpvEffectState;
  readonly zoneEvents: ZoneHeatChangedEvent[];
  readonly returnEvents: SortieReturnEvent[];
  readonly blocked: StrikeBlockedEvent[];
  readonly warnings: number[];
  powerLevel: number;
  time: number;
  accumulator: number;
}

let cachedLayout: ReturnType<typeof buildExteriorLayout> | null = null;

function createSim(visuals = false): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  const scene = new THREE.Scene();
  const rig = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(rig);
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, logger, partFieldOrigins(partsConfig));
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  cachedLayout ??= buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel,
    nodes: nodesConfig,
    placements: cachedLayout.nodes,
    aim: () => readAimPose(rig.getCameraAnchor().node, rig.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(rig.interpolatedPosition),
    punch: rig.cameraRig,
    seed: 11,
  });
  scene.add(kit.root);
  const ex = buildExteriorExpedition({
    rapier: RAPIER,
    world,
    bus,
    gsm,
    zonesConfig,
    partsConfig,
    layout: cachedLayout,
    kit,
    crackStages: chisel.impactFeel.crackStages,
    cargo,
    inventory,
    parts,
    drone: rig,
    overrides: effects.overrides,
    effectAt: (id) => effectAt(id),
    visuals,
  });
  scene.add(ex.root);
  const sim: Sim = {
    world, bus, gsm, rig, kit, ex, cargo, inventory, parts, effects,
    zoneEvents: [], returnEvents: [], blocked: [], warnings: [],
    powerLevel: 1, time: 0, accumulator: 0,
  };
  bus.subscribe('ZoneHeatChanged', (e) => sim.zoneEvents.push(e));
  bus.subscribe('SortieReturn', (e) => sim.returnEvents.push(e));
  bus.subscribe('StrikeBlocked', (e) => sim.blocked.push(e));
  bus.subscribe('GaugeWarningEntered', (e) => sim.warnings.push(e.ratio));
  kit.tool.setUpgradeLevel(1, 1);
  rigs.activate(RigStage.Stage1_Drone, EXTERIOR_DRONE_SPAWN);
  gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
  gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  world.step();
  return sim;
}

/** 렌더 프레임 한 번 (main.ts 루프와 같은 순서). */
function frame(sim: Sim, realDt = DT): void {
  const simDt = sim.kit.consumeFrame(realDt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.rig.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  sim.rig.update(simDt, Math.max(0, sim.accumulator / DT), sim.time);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.ex.update(simDt, realDt, sim.time, sim.rig.interpolatedPosition);
  sim.effects.update(realDt, sim.time);
  sim.time += simDt;
}

function run(sim: Sim, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    if (each?.() === true) return;
  }
}

function teleport(sim: Sim, x: number, z: number, yawDeg = 0, pitchDeg = 0): void {
  sim.rig.activateRig({ position: { x, y: evaluateGroundHeight(zonesConfig, x, z), z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
  sim.rig.setMovementEnabled(sim.gsm.current === GameState.DRONE_SORTIE_FPV);
  sim.world.step();
}

function loadTestCargo(sim: Sim, slag: number, partId: 'Legs' | null): void {
  sim.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, slag, 1);
  if (partId) {
    sim.cargo.tryAddPart(partId);
    sim.parts.transition(partId, PartLifecycleState.InDroneCargo);
    sim.ex.partField.nodeFor(partId).retire();
  }
}

/** 눈 → 목표 사이를 지형(+노드)이 가리는가. */
function lineOfSight(sim: Sim, from: THREE.Vector3, to: THREE.Vector3, filter = QUERY_WORLD_ONLY, ignoreLast = 0.05): boolean {
  const dir = to.clone().sub(from);
  const dist = dir.length();
  dir.normalize();
  const hit = sim.world.castRay(new RAPIER.Ray(from, dir), dist - ignoreLast, true, undefined, filter);
  return hit === null;
}

// ───────────── 1. 0 → 160m 주행: 구역 대비·열기 전환·안테나 유도등 ─────────────
function testTraverse(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim(true);
    // 렌더 프레임 = 시뮬레이션 프레임: 해치 패드에서 −Z로 똑바로 주행 (중앙 개척로)
    sim.rig.cameraRig.setLook(0, 0);
    sim.rig.setMoveInput({ forward: 1, right: 0 });
    const zoneLog: Array<{ id: string; z: number }> = [];
    let maxEyeJump = 0;
    frame(sim);
    let lastEye = sim.rig.cameraRig.lastTelemetry.cameraY;
    let minGroundGap = Infinity;
    let maxGroundGap = -Infinity;
    const heatAt: Record<string, number> = {};
    run(sim, 40, () => {
      sim.rig.setMoveInput({ forward: 1, right: 0 });
      const z = sim.rig.interpolatedPosition.z;
      const id = sim.ex.zones.current.zoneId;
      if (zoneLog.at(-1)?.id !== id) zoneLog.push({ id, z });
      const tel = sim.rig.cameraRig.lastTelemetry;
      maxEyeJump = Math.max(maxEyeJump, Math.abs(tel.cameraY - lastEye));
      lastEye = tel.cameraY;
      const gap = tel.smoothedEyeY - sim.rig.interpolatedGroundY;
      if (z < -6) {
        minGroundGap = Math.min(minGroundGap, gap);
        maxGroundGap = Math.max(maxGroundGap, gap);
      }
      heatAt[id] = sim.effects.heat;
      return z <= -158;
    });
    const endZ = sim.rig.interpolatedPosition.z;
    t.check('개척로가 막히지 않고 −158m까지 주행', endZ <= -158, `z = ${endZ.toFixed(2)}`);
    t.equal('구역 순서 1-A → 1-B → 1-C', zoneLog.map((l) => l.id).join('>'), 'ZONE_1A>ZONE_1B>ZONE_1C');
    t.near('1-B 진입 z ≈ −45', zoneLog[1]?.z ?? 0, -45, 0.2);
    t.near('1-C 진입 z ≈ −100', zoneLog[2]?.z ?? 0, -100, 0.2);
    const evs = sim.zoneEvents.filter((e) => e.zoneId.startsWith('ZONE_'));
    t.check('ZoneHeatChanged 구역별 열기 배율 1.0 / 1.6 / 2.5', ['ZONE_1A:1', 'ZONE_1B:1.6', 'ZONE_1C:2.5'].every((k) => evs.some((e) => `${e.zoneId}:${e.heatMultiplier}` === k)), evs.map((e) => `${e.zoneId}×${e.heatMultiplier}`).join(', '));
    t.near('1-A uHeatIntensity = ambient 0.0', heatAt.ZONE_1A ?? -1, 0, 0.02);
    t.near('1-B uHeatIntensity → ambient 0.28', heatAt.ZONE_1B ?? -1, 0.28, 0.02);
    t.near('1-C uHeatIntensity → ambient 0.65 (용암 균열 열기)', heatAt.ZONE_1C ?? -1, 0.65, 0.02);
    t.check('눈높이 0.8m 유지 (지형 기복 위에서도 ± 2cm)', minGroundGap > 0.78 && maxGroundGap < 0.82, `${minGroundGap.toFixed(4)} ~ ${maxGroundGap.toFixed(4)}`);
    t.check('프레임당 카메라 높이 변화 < 1.5cm (Step 2 댐핑 범위 안)', maxEyeJump < 0.015, `${maxEyeJump.toFixed(4)} m`);

    // 지형 기복: 격자 전체의 최고-최저 차
    const heights = buildHeightSamples(zonesConfig, cachedLayout!.grid);
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of heights) {
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    t.check('지표 미세 기복 최고-최저 ≤ 0.14m', hi - lo <= 0.14, `${(hi - lo).toFixed(4)} m`);

    // 안테나 유도등: 1.2Hz 점멸, 뒤돌면 어디서든 시야에 들어온다
    const beacons = sim.ex.world.beacons;
    t.equal('유도등 2개 (꼭대기·중간)', beacons.length, 2);
    t.check('유도등 안개 무시 + 화면 고정 크기', beacons.every((b) => b.material.fog === false && b.material.sizeAttenuation === false));
    const period = 1 / zonesConfig.landmarks.beaconBlinkHz;
    t.check('점멸 1.2Hz: 반주기마다 켜짐/꺼짐', sim.ex.world.beaconOn(period * 0.25) && !sim.ex.world.beaconOn(period * 0.75) && sim.ex.world.beaconOn(period * 1.25));
    const camera = new THREE.PerspectiveCamera(droneConfig.camera.fovDeg, 16 / 9, 0.03, 900);
    camera.rotation.order = 'YXZ';
    const lm = zonesConfig.landmarks;
    const top = new THREE.Vector3(0, lm.bunkerAntennaHeightMeters + 0.3, lm.bunkerAntennaZ);
    const mid = new THREE.Vector3(0, lm.bunkerAntennaHeightMeters * 0.55, lm.bunkerAntennaZ);
    const samples = [-12, -30, -60, -95, -130, -158];
    const visible: string[] = [];
    for (const z of samples) {
      for (const x of [-8, 0, 8]) {
        const eye = new THREE.Vector3(x, evaluateGroundHeight(zonesConfig, x, z) + droneConfig.eyeHeightMeters, z);
        camera.position.copy(eye);
        // 뒤돌아(해치 쪽, +Z) 수평으로 본다
        camera.rotation.set(0, Math.atan2(eye.x - top.x, eye.z - top.z), 0);
        camera.updateMatrixWorld(true);
        const ok = [top, mid].some((b) => {
          const p = b.clone().project(camera);
          return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1 && lineOfSight(sim, eye, b);
        });
        if (ok) visible.push(`${x},${z}`);
      }
    }
    const missing = samples.flatMap((z) => [-8, 0, 8].map((x) => `${x},${z}`)).filter((k) => !visible.includes(k));
    t.check('뒤돌면 18개 지점 모두에서 유도등이 화면 안·시야 확보', missing.length === 0, missing.length ? `안 보임: ${missing.join(' / ')}` : `${visible.length}/18`);
  });
  return finishTest('1', '0 → 160m 주행: 구역 대비·열기 균열 전환·안테나 유도등', t);
}

// ───────────── 2. 파츠 수직 단서 + 스캐너 ─────────────
function testCluesAndScanner(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    for (const p of partsConfig.parts) {
      const node = sim.ex.partField.nodeFor(p.partId);
      const h = node.clue.heightMeters;
      t.check(`${p.partId} 단서 높이 2.5~4.0m (${p.verticalClueType})`, h >= 2.5 && h <= 4.0, `${h.toFixed(2)} m`);
      // 0.8m 눈높이, 25m 앞(벙커 쪽)에서 단서 꼭대기가 지형·노드에 가리지 않는가
      const base = node.basePosition;
      const eye = new THREE.Vector3(base.x, evaluateGroundHeight(zonesConfig, base.x, base.z + 25) + droneConfig.eyeHeightMeters, base.z + 25);
      const clueTop = new THREE.Vector3(base.x, base.y + h - 0.1, base.z);
      t.check(`${p.partId} 단서 꼭대기가 25m 밖 0.8m 눈높이에서 보임`, lineOfSight(sim, eye, clueTop, QUERY_WORLD_AND_NODES, 1.5), `eye z ${eye.z.toFixed(1)}`);
      t.check(`${p.partId} 노드가 설정 좌표에 묻힘`, Math.abs(base.x - p.spawnPosition[0]) < 1e-9 && Math.abs(base.z - p.spawnPosition[2]) < 1e-9);
      t.equal(`${p.partId} 내구도·요구 티어 = 설정`, `${node.maxDurability}/${node.requiredToolTier}`, `${p.shellDurability}/${p.requiredChiselTier}`);
    }

    // 스캐너: Legs(−6.5, −34) 앞 18m에서 Q
    const legs = sim.ex.partField.nodeFor('Legs');
    teleport(sim, legs.basePosition.x + 3, legs.basePosition.z + 17.7, 0);
    run(sim, 0.2);
    const pos = sim.rig.interpolatedPosition.clone();
    const radius = effectAt('PartScannerRange');
    t.equal('스캔 반경 = PartScannerRange Lv1 = 28m', radius, zonesConfig.scanner.baseScanRadiusMeters);
    t.check('Q 스캔 발동', sim.ex.director.scan(pos));
    t.check('쿨다운 2.5초 동안 재발동 불가', !sim.ex.director.scan(pos), `남은 ${sim.ex.scanner.cooldownRemaining.toFixed(2)}s`);
    const scheduled = sim.ex.scanner.activePings;
    t.check('반경 안 Legs 신호 예약', scheduled.some((p) => p.nodeId === 'PART_Legs'));
    t.check('반경 밖 파츠(흉부 장갑 −68m)는 없음', !scheduled.some((p) => p.nodeId === 'PART_ChestArmor'));
    const legsPing = scheduled.find((p) => p.nodeId === 'PART_Legs')!;
    // 링 확장: 0.55초에 이징 반경, 1.1초에 28m
    run(sim, 0.55);
    t.near('0.55초 링 반경 = 28 × (1 − 0.5³)', sim.ex.scanner.currentRingRadius, evaluateScanRingRadius(0.55, 1.1, 28), 0.6);
    run(sim, 0.53);
    t.near('1.1초에 링 반경 28m 도달', evaluateScanRingRadius(1.1, zonesConfig.scanner.pulseExpandDurationSec, radius), radius, 1e-9);
    const vis = sim.ex.scanner.visiblePings().find((p) => p.nodeId === 'PART_Legs');
    t.check('링이 닿은 뒤 Legs 핑 표시', !!vis);
    const dist = Math.round(Math.hypot(legs.basePosition.x - sim.rig.interpolatedPosition.x, legs.basePosition.z - sim.rig.interpolatedPosition.z));
    t.equal('거리 글자 "PART SIGNAL 18m"', vis?.label, `PART SIGNAL ${dist}m`);
    t.equal('드론-파츠 거리 18m', dist, 18);
    t.near('핑 유지 = 3.5초', legsPing.expireAtSec - legsPing.revealAtSec, zonesConfig.scanner.pingHighlightDurationSec, 1e-9);
    run(sim, legsPing.expireAtSec - sim.time + 0.05);
    t.check('3.5초 뒤 핑 사라짐', !sim.ex.scanner.visiblePings().some((p) => p.nodeId === 'PART_Legs'));
    t.check('쿨다운 뒤 재발동 가능', sim.ex.director.scan(sim.rig.interpolatedPosition));

    // 1-C 마그마 결정 신호
    teleport(sim, 0, -128, 0);
    run(sim, 2.6);
    sim.ex.director.scan(sim.rig.interpolatedPosition);
    t.check('1-C 스캔: 마그마 결정 신호 포함', sim.ex.scanner.activePings.some((p) => p.kind === 'magma'), `${sim.ex.scanner.activePings.filter((p) => p.kind === 'magma').length}개`);
    t.check('1-C 스캔: 헬멧 바이저 파츠 신호 포함', sim.ex.scanner.activePings.some((p) => p.nodeId === 'PART_HelmetVisor'));
  });
  return finishTest('2', '파츠 수직 단서 식별 + Q 스캐너 청록 파동·핑', t);
}

// ───────────── 3. 구역 열기 배율 소모율·타격 열 부하·경고·냉각제 ─────────────
function testDrain(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const measure = (x: number, z: number, seconds: number): number => {
      teleport(sim, x, z, 0);
      sim.ex.gauge.resetToFull();
      run(sim, 0.05);
      const before = sim.ex.gauge.currentGauge;
      run(sim, seconds);
      return (before - sim.ex.gauge.currentGauge) / seconds;
    };
    const rateA = measure(0, -20, 8);
    const rateC = measure(0, -130, 8);
    const cr = effectAt('ThermalCooling');
    t.near('1-A 소모율 = 1.25 × 1.0 / (1 + 0)', rateA, evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 1.0, cr), 1e-6);
    t.near('1-C 소모율 = 1.25 × 2.5 / (1 + 0)', rateC, evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 2.5, cr), 1e-6);
    t.near('1-C / 1-A 비율 = 2.5 (수식 비율)', rateC / rateA, 2.5, 1e-6);
    t.near('1-B 소모율 = 1.25 × 1.6', measure(0, -70, 4), GP.baseDrainPerSec * 1.6, 1e-6);
    t.near('냉각 업그레이드 Lv3: 1-C 소모율 = 3.125 / (1 + 0.5)', evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 2.5, effectAt('ThermalCooling', 3)), 3.125 / 1.5, 1e-9);

    // 타격 열 부하: 한 번 = +0.45, 프레임마다 −1.8·dt, 총 소모에 반영
    teleport(sim, 0, -130, 0, -20);
    sim.ex.gauge.resetToFull();
    run(sim, 0.1);
    const h0 = sim.ex.gauge.currentHeatLoad;
    const strikes: number[] = [];
    const unsub = sim.kit.tool.onStrikeExecuted.subscribe(() => strikes.push(sim.ex.gauge.currentHeatLoad));
    sim.kit.tool.triggerPrimaryStrike();
    unsub();
    t.equal('타격 1회 발생', strikes.length, 1);
    t.near('타격 1회 열 부하 +0.45', sim.ex.gauge.currentHeatLoad - h0, GP.actionHeatCostPerStrike, 1e-9);
    // 30번 연속 타격으로 열 부하를 쌓는다 (허공 타격도 모터가 돈다)
    for (let i = 0; i < 30; i++) sim.ex.director.onStrike();
    const heat = sim.ex.gauge.currentHeatLoad;
    t.near('31회 누적 열 부하 = 31 × 0.45', heat, 31 * GP.actionHeatCostPerStrike, 1e-6);
    const g0 = sim.ex.gauge.currentGauge;
    run(sim, 1);
    const heat1 = sim.ex.gauge.currentHeatLoad;
    t.near('1초 자연 냉각 −1.8', heat - heat1, GP.heatDecayPerSec * 1, 1e-6);
    // 1초 동안 열 부하가 선형으로 줄었으므로 평균 열 부하로 적분
    const expectedDrain = (evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 2.5, cr) + (((heat + heat1) / 2) / 100) * GP.baseDrainPerSec * GP.heatToDrainMultiplier) * 1;
    t.near('열 부하 반영 총 소모 = Env + (Heat/100)·1.25·0.35', g0 - sim.ex.gauge.currentGauge, expectedDrain, 1e-3);
    t.check('열 부하가 있으면 같은 구역에서 더 빨리 닳음', sim.ex.gauge.lastDrain.heatDrainPerSec > 0, `${sim.ex.gauge.lastDrain.heatDrainPerSec.toFixed(4)}/s`);

    // 경고 20%
    sim.ex.gauge.debugSetGauge(sim.ex.gauge.maxGauge * 0.21);
    const warnBefore = sim.warnings.length;
    run(sim, 1.2);
    t.equal('20% 아래로 내려가는 순간 경고 1회', sim.warnings.length - warnBefore, 1);
    t.check('경고 상태', sim.ex.gauge.isWarningState);
    t.near('경고 uHeatIntensity = max(0.65, 0.55) = 0.65 (1-C)', sim.effects.heat, 0.65, 0.02);
    teleport(sim, 0, -20, 0);
    run(sim, 2.5);
    t.near('1-A 경고 uHeatIntensity = max(0, 0.55)', sim.effects.heat, droneConfig.fpv.warningHeatIntensity, 1e-6);
    // 마지막 프레임의 효과 갱신 시각 = 시간 증가 직전
    t.near('uWarningPulse = 0.5 + 0.5·sin(8t)', sim.effects.pulse, 0.5 + 0.5 * Math.sin((sim.time - DT) * droneConfig.fpv.warningPulseRadPerSec), 1e-6);

    // 냉각제
    const g1 = sim.ex.gauge.currentGauge;
    t.check('카트리지 0개: 냉각제 사용 불가', !sim.ex.director.useCoolant());
    sim.inventory.addCurrency(ProcessedCurrencyType.CoolantCartridge, 2);
    for (let i = 0; i < 20; i++) sim.ex.director.onStrike();
    const heatBefore = sim.ex.gauge.currentHeatLoad;
    t.check('냉각제 사용', sim.ex.director.useCoolant());
    t.near('MaxGauge × 0.45 회복', sim.ex.gauge.currentGauge - g1, Math.min(sim.ex.gauge.maxGauge - g1, sim.ex.gauge.maxGauge * GP.coolantRestoreRatio), 0.05);
    t.near('열 부하 80% 제거', sim.ex.gauge.currentHeatLoad, heatBefore * (1 - GP.coolantHeatClearRatio), 1e-6);
    t.equal('카트리지 1개 소모', sim.inventory.currency(ProcessedCurrencyType.CoolantCartridge), 1);
    run(sim, 0.4);
    t.check('청록 성에 FPV 효과 진행 중', sim.effects.overrides.frost > 0.2, sim.effects.overrides.frost.toFixed(3));
    run(sim, 0.7);
    t.equal('1.0초 뒤 성에 사라짐', sim.effects.overrides.frost, 0);
    sim.ex.gauge.resetToFull();
    t.check('게이지 100%면 냉각제 사용 안 함', !sim.ex.director.useCoolant());
  });
  return finishTest('3', '1-C(×2.5) / 1-A(×1.0) 소모율·타격 열 부하·경고·냉각제', t);
}

// ───────────── 4. 정상 귀환 ─────────────
function testNormalReturn(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const sim = createSim();
    t.check('충돌 그룹: 드론 ↔ 해치 센서 교차', groupsInteract(GROUPS_DRONE, GROUPS_TRIGGER));
    t.check('지면·조준 질의는 센서를 무시', !groupsInteract(QUERY_WORLD_AND_NODES, GROUPS_TRIGGER) && !groupsInteract(QUERY_NODES_ONLY, GROUPS_TRIGGER));
    run(sim, 0.5);
    t.check('출격 직후 해치 위: 센서 안이지만 귀환 잠김', sim.ex.returns.droneInsideSensor() && !sim.ex.returns.isArmed && sim.gsm.current === GameState.DRONE_SORTIE_FPV);
    // 회귀: 해치 위에서 물리 스텝 없이 멀리 순간이동 → 남은 접촉 데이터로 귀환이 잘못 발동하면 안 된다
    sim.rig.activateRig({ position: { x: -3.5, y: 0, z: -16 }, yawRad: 0, pitchRad: 0 });
    sim.rig.setMovementEnabled(true);
    sim.ex.update(DT, DT, sim.time, sim.rig.interpolatedPosition);
    sim.ex.update(DT, DT, sim.time, sim.rig.interpolatedPosition);
    t.equal('순간이동 직후 오래된 센서 접촉으로 귀환 발동 안 함', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    // 원자재 + Legs 파츠를 싣고, 해치에서 8m 나갔다가 돌아온다
    loadTestCargo(sim, 10, 'Legs');
    sim.cargo.tryAddRaw(RawMaterialType.RawObsidian, 2, 2);
    teleport(sim, 0, -8, 180);
    run(sim, 0.2);
    t.check('3m 밖으로 나가면 센서 재무장', sim.ex.returns.isArmed);
    const g = sim.ex.gauge.currentGauge;
    t.check('게이지 > 0', g > 0, g.toFixed(2));
    let enteredAt = -1;
    sim.rig.setMoveInput({ forward: 1, right: 0 });
    run(sim, 6, () => {
      if (sim.gsm.current === GameState.DRONE_SORTIE_FPV) sim.rig.setMoveInput({ forward: 1, right: 0 });
      if (enteredAt < 0 && sim.gsm.current === GameState.DRONE_RETURN_NORMAL) enteredAt = sim.time;
      return enteredAt >= 0;
    });
    t.equal('해치 센서 진입 → DRONE_RETURN_NORMAL', sim.gsm.current, GameState.DRONE_RETURN_NORMAL);
    const p = sim.rig.interpolatedPosition;
    t.check('센서 반경 1.6m 안에서 발동', Math.hypot(p.x, p.z) <= SEQ.hatchTriggerRadiusMeters + droneConfig.collider.capsuleRadius + 0.05, `${Math.hypot(p.x, p.z).toFixed(2)} m`);
    t.check('이동 잠김', !sim.rig.isMovementEnabled);
    t.check('치즐 잠김', !sim.kit.tool.isEnabled);
    run(sim, SEQ.normalDeconDurationSec * 0.5);
    t.check('제염 중: 드론 하강 (카메라 오프셋 < 0)', sim.rig.cameraRig.sequenceOffsetY < -0.2, sim.rig.cameraRig.sequenceOffsetY.toFixed(3));
    t.check('제염 중: FPV 재·열기 노이즈 세척 (wash > 0.4)', sim.effects.overrides.wash > 0.4, sim.effects.overrides.wash.toFixed(3));
    t.equal('제염 중에는 아직 출격 상태 유지 (BUNKER 전)', sim.gsm.current, GameState.DRONE_RETURN_NORMAL);
    run(sim, SEQ.normalDeconDurationSec * 0.5 + 0.05);
    t.equal('1.5초 뒤 BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    const bin = sim.inventory.binSnapshot();
    t.equal('회수함: 화산 슬래그 10 (100%)', bin[RawMaterialType.VolcanicSlag], 10);
    t.equal('회수함: 흑요석 2 (100%)', bin[RawMaterialType.RawObsidian], 2);
    t.equal('Legs: InDroneCargo → InBunkerRecoveryBin', sim.parts.stateOf('Legs'), PartLifecycleState.InBunkerRecoveryBin);
    t.equal('적재함 비움', sim.cargo.currentLoad, 0);
    t.near('게이지 100% 리셋', sim.ex.gauge.normalizedRatio, 1, 1e-12);
    t.equal('열 부하 0', sim.ex.gauge.currentHeatLoad, 0);
    t.equal('FPV 덮어쓰기 해제', sim.effects.overrides.wash + sim.rig.cameraRig.sequenceOffsetY, 0);
    t.equal('이벤트: started → resolved → completed', sim.returnEvents.map((e) => `${e.kind}:${e.phase}`).join(','), 'normal:started,normal:resolved,normal:completed');
    t.check('회수된 Legs 노드는 필드에서 빠짐 (재스폰 없음)', sim.ex.partField.nodeFor('Legs').isShattered);
  });
  return finishTest('4', '정상 귀환: 1.5초 제염 → 100% 이송 → 게이지 100%', t);
}

// ───────────── 5. 긴급 강제 회수 ─────────────
function testEmergencyReturn(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    teleport(sim, 2, -40, 0);
    run(sim, 0.2);
    loadTestCargo(sim, 10, 'Legs');
    t.equal('Legs 화물 적재 (InDroneCargo)', sim.parts.stateOf('Legs'), PartLifecycleState.InDroneCargo);
    t.check('Legs 노드는 필드에서 파쇄 상태', sim.ex.partField.nodeFor('Legs').isShattered);
    sim.ex.gauge.debugSetGauge(0);
    t.equal('게이지 0 → DRONE_RETURN_EMERGENCY', sim.gsm.current, GameState.DRONE_RETURN_EMERGENCY);
    t.check('이동·타격 차단', !sim.rig.isMovementEnabled && !sim.kit.tool.isEnabled);
    const strikesBefore = sim.kit.tool.stats.strikes;
    sim.kit.tool.triggerPrimaryStrike();
    t.equal('강제 회수 중 타격 무시', sim.kit.tool.stats.strikes, strikesBefore);
    run(sim, SEQ.emergencyStaticDurationSec * 0.6);
    t.equal('신호 두절: uWarningPulse = 1.0', sim.effects.pulse, 1);
    t.check('스캔라인 왜곡 급증 (static > 0.6)', sim.effects.overrides.staticAmount > 0.6, sim.effects.overrides.staticAmount.toFixed(3));
    t.equal('1.2초 전에는 아직 회수 처리 전', sim.inventory.binSnapshot()[RawMaterialType.VolcanicSlag] ?? 0, 0);
    run(sim, SEQ.emergencyStaticDurationSec * 0.4 + 0.05);
    t.check('암전 (blackout ≥ 0.8)', sim.effects.overrides.blackout >= 0.8, sim.effects.overrides.blackout.toFixed(3));
    const bin = sim.inventory.binSnapshot();
    const lost = Math.floor(10 * GP.emergencyCargoLossRatio);
    t.equal('손실 = floor(10 × 0.35) = 3', lost, 3);
    t.equal('회수함: 슬래그 7 (6~7 범위)', bin[RawMaterialType.VolcanicSlag], 10 - lost);
    t.equal('리포트 손실 3', sim.ex.returns.report?.lost[RawMaterialType.VolcanicSlag], 3);
    t.equal('Legs → BuriedInField (영구 손실 없음)', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
    const node = sim.ex.partField.nodeFor('Legs');
    t.check('Legs 노드 즉시 재스폰 (파쇄 해제·충돌체 켜짐)', !node.isShattered && node.collider.isEnabled());
    t.check('재스폰 좌표 = [-6.5, 0, -34] (+ 지형 높이)', node.basePosition.x === -6.5 && node.basePosition.z === -34 && Math.abs(node.basePosition.y) < 0.12, `(${node.basePosition.x}, ${node.basePosition.y.toFixed(3)}, ${node.basePosition.z})`);
    t.equal('재스폰 노드 내구도 가득', node.currentDurability, node.maxDurability);
    t.check('수직 단서 다시 켜짐', node.clue.root.visible);
    t.check('리포트: 파츠 신호 재감지', sim.ex.returns.report?.partsRespawned.some((r) => r.partId === 'Legs') ?? false);
    t.equal('적재함 비움', sim.cargo.currentLoad, 0);
    t.equal('리포트 단계', sim.ex.returns.phase, 'emergencyReport');
    run(sim, SEQ.recoveryReportDurationSec - 0.1);
    t.equal('리포트 2.5초 동안은 아직 회수 화면', sim.gsm.current, GameState.DRONE_RETURN_EMERGENCY);
    run(sim, 0.15);
    t.equal('2.5초 리포트 뒤 BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    t.equal('이벤트 순서', sim.returnEvents.map((e) => `${e.kind}:${e.phase}`).join(','), 'emergency:started,emergency:resolved,emergency:completed');

    // 재출격: 게이지 가득, Legs를 다시 캐서 실을 수 있다 (진행 불능 없음)
    sim.gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
    sim.gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
    t.near('재출격 게이지 100%', sim.ex.gauge.normalizedRatio, 1, 1e-12);
    t.check('재출격: Legs 노드 그대로 매장', !sim.ex.partField.nodeFor('Legs').isShattered);
  });
  return finishTest('5', '긴급 강제 회수: 10개 중 7개 회수 + Legs 원래 좌표 재스폰', t);
}

// ───────────── 6. 티어 부족 튕김 + 미수거 파츠 원석 ─────────────
function testTierBlockAndLooseOre(): TestResult {
  const t = new TestCase();
  t.run('6', () => {
    const sim = createSim();
    // 산소 백팩 (요구 티어 2)을 Tier 1으로 친다
    const pack = sim.ex.partField.nodeFor('OxygenBackpack');
    teleport(sim, pack.basePosition.x, pack.basePosition.z + 1.75, 0, -12);
    run(sim, 0.3);
    t.equal('조준: 산소 백팩 노드', sim.kit.tool.currentTarget?.node.nodeId, 'PART_OxygenBackpack');
    sim.kit.tool.triggerPrimaryStrike();
    t.equal('StrikeBlocked 발행 ("상위 치즐 출력 필요")', sim.blocked.length, 1);
    t.equal('요구 티어 2 / 현재 1', `${sim.blocked[0]?.requiredTier}/${sim.blocked[0]?.toolTier}`, '2/1');
    t.equal('내구도 그대로', pack.currentDurability, pack.maxDurability);
    sim.kit.tool.setUpgradeLevel(4, 1);
    run(sim, 1);
    sim.kit.tool.triggerPrimaryStrike();
    t.check('Tier 2면 피해가 들어감', pack.currentDurability < pack.maxDurability, `${pack.currentDurability}/${pack.maxDurability}`);

    // Legs를 깨고 원석이 날아오기 전에 귀환 → 원래 좌표 재스폰
    const legs = sim.ex.partField.nodeFor('Legs');
    teleport(sim, legs.basePosition.x, legs.basePosition.z + 1.75, 0, -12);
    sim.kit.tool.setUpgradeLevel(7, 7);
    run(sim, 0.3);
    run(sim, 3, () => {
      sim.kit.tool.triggerPrimaryStrike();
      return legs.isShattered;
    });
    t.check('Legs 껍질 파쇄', legs.isShattered);
    t.equal('파츠 원석이 아직 화물에 없음', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
    sim.ex.gauge.debugSetGauge(0);
    run(sim, SEQ.emergencyStaticDurationSec + 0.1);
    t.check('미수거 파츠 원석 → 귀환 시 원래 좌표에 재스폰', !legs.isShattered);
    t.equal('Legs 상태 BuriedInField', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
  });
  return finishTest('6', '티어 부족 튕김 + 미수거 파츠 원석 재스폰', t);
}

// ───────────── 설정 교차 검증 ─────────────
function testConfigs(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    t.equal('구역 3개', zonesConfig.zones.length, 3);
    t.equal('BaseDrainPerSec 1.25', GP.baseDrainPerSec, 1.25);
    t.equal('스캔 반경 28 = 밸런스 PartScannerRange 기본값', effectAt('PartScannerRange'), 28);
    const z1 = clone(rawZones);
    z1.zones[2].zoneHeatMultiplier = 3;
    t.throws('밸런스와 다른 열기 배율 거부', () => parseExteriorZonesConfig(z1));
    const z2 = clone(rawZones);
    z2.zones[1].zRangeMeters = [50, 100];
    t.throws('구역 사이 빈틈 거부', () => parseExteriorZonesConfig(z2));
    const z3 = clone(rawZones);
    z3.terrain.maxReliefMeters = 0.2;
    t.throws('기복 0.14m 초과 거부', () => parseExteriorZonesConfig(z3));
    const z4 = clone(rawZones);
    (z4.zones[0].nodeDistribution as Record<string, number>).unknown_node = 2;
    t.throws('없는 노드 종류 거부', () => parseExteriorZonesConfig(z4));
    const p1 = clone(rawParts);
    p1.parts[0].spawnPosition = [-6.5, 0, -80];
    t.throws('파츠가 선언 구역 밖이면 거부', () => parseExosuitPartsConfig(p1));
    const p2 = clone(rawParts);
    p2.parts.pop();
    t.throws('파츠 5종 중 하나라도 없으면 거부 (진행 불능 방지)', () => parseExosuitPartsConfig(p2));
    const p3 = clone(rawParts);
    p3.parts[0].spawnPosition = [-6.5, -2, -34];
    t.throws('지하 매장(수직 굴착) 거부', () => parseExosuitPartsConfig(p3));

    const layout = cachedLayout ?? buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
    for (const zone of zonesConfig.zones) {
      for (const [typeId, count] of Object.entries(zone.nodeDistribution)) {
        const placed = layout.nodes.filter((n) => n.nodeTypeId === typeId && -n.z >= zone.zRangeMeters[0] && -n.z < zone.zRangeMeters[1]).length;
        t.equal(`${zone.zoneId} ${typeId} ${count}개 배치`, placed, count);
      }
    }
    const laneHits = layout.nodes.filter((n) => Math.abs(n.x) < zonesConfig.terrain.clearLaneHalfWidthMeters);
    t.equal('중앙 개척로(|x| < 1.4m)에 노드 없음', laneHits.length, 0);
    const outOfBounds = layout.nodes.filter((n) => {
      const zone = zonesConfig.zones.find((z) => -n.z >= z.zRangeMeters[0] && -n.z < z.zRangeMeters[1]);
      return !zone || Math.abs(n.x) > zone.halfWidthMeters;
    });
    t.equal('모든 노드가 구역 폭 안', outOfBounds.length, 0);
  });
  return finishTest('cfg', '외부 구역·파츠 설정 교차 검증', t);
}

export async function runStep4Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testTraverse(), testCluesAndScanner(), testDrain(), testNormalReturn(), testEmergencyReturn(), testTierBlockAndLooseOre(), testConfigs()];
  return buildReport('Step 4 외부 화산 서브존·파츠·게이지 리스크-리턴 검증', tests, output);
}
```

## 수정 — `src/Debug/runVerifiers.ts` (15줄)

```ts
/**
 * 터미널 실행용: `npm run verify` (Step 1 + Step 2 + Step 3 + Step 4). 하나라도 실패하면 종료 코드 1.
 * Node의 TypeScript 타입 제거 실행 기능으로 그대로 돌린다.
 */
import { runStep1Verification } from './Step1ArchitectureVerifier.ts';
import { runStep2Verification } from './Step2RigVerifier.ts';
import { runStep3Verification } from './Step3HarvestVerifier.ts';
import { runStep4Verification } from './Step4ExteriorVerifier.ts';

const step1 = runStep1Verification(console);
const step2 = await runStep2Verification(console);
const step3 = await runStep3Verification(console);
const step4 = await runStep4Verification(console);
const nodeProcess = (globalThis as { process?: { exitCode?: number } }).process;
if (nodeProcess) nodeProcess.exitCode = step1.pass && step2.pass && step3.pass && step4.pass ? 0 : 1;
```

## 수정 — `src/Harvest/Chisel/PneumaticChiselTool.ts` (329줄)

```ts
import * as THREE from 'three';
import type { HitResult, ShatterResult, StrikeContext, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import type { IHarvestTool } from '../../Core/Contracts/IHarvestTool.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { Signal } from '../../Core/Events/Signal.ts';
import { evaluateFormula } from '../../Core/Formulas/FormulaDefinition.ts';
import {
  evaluateChiselTier,
  evaluateRandomCount,
  evaluateSplashDamage,
  evaluateStrikeIntervalSec,
} from '../../Core/Formulas/HarvestFormulas.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade } from '../../Data/Configs/ConfigLoader.ts';
import type { Stage1BalanceConfig } from '../../Data/Configs/ConfigSchema.ts';
import { AudioFrequencyBand, RawMaterialType } from '../../Data/Enums/index.ts';
import type { HitStop } from '../Feel/HitStop.ts';
import type { BreakableNodeField } from '../Nodes/BreakableNodeField.ts';
import type { BreakableVolcanicNode } from '../Nodes/BreakableVolcanicNode.ts';
import type { MagneticOreDropSystem, OreSpawnRequest } from '../Ore/MagneticOreDropSystem.ts';
import type { ShardPool } from '../Physics/ShardPool.ts';
import type { AimPose, ForwardProjectionTargeter, TargetHit } from '../Targeting/ForwardProjectionTargeter.ts';
import type { ImpactVfx } from '../Vfx/ImpactVfx.ts';

export type ChiselTier = 1 | 2 | 3;
export type ChiselArm = 'left' | 'right';

/** 1인칭 양팔 뷰모델 (Step 2 DroneViewmodel이 그대로 맞는다). */
export interface ChiselArmAnimator {
  setChiselTier(tier: ChiselTier): void;
  triggerStrikeRecoil(arm: ChiselArm, isShatterHit: boolean): void;
}

/** 카메라 펀치 반동을 받는 쪽 (Step 2 DroneCameraRig). */
export interface ImpactPunchReceiver {
  applyImpactPunch(backMeters: number, pitchUpRad: number): void;
}

export interface ChiselAudioSink {
  playChiselStrike(crackStage: 1 | 2): void;
  playNodeShatter(): void;
  /** Step 4: 티어 부족으로 튕겨 나갈 때의 금속성 '깡' 소리. */
  playBlockedClank?(): void;
}

export interface PneumaticChiselDeps {
  readonly bus: GameEventBus;
  readonly config: ChiselHarvestConfig;
  readonly balance: Stage1BalanceConfig;
  readonly targeter: ForwardProjectionTargeter;
  readonly field: BreakableNodeField;
  readonly shards: ShardPool;
  readonly ores: MagneticOreDropSystem;
  readonly hitStop: HitStop;
  /** 매 프레임 눈 위치·정면·Pitch. */
  readonly aim: () => AimPose;
  readonly arms?: ChiselArmAnimator | null;
  readonly punch?: ImpactPunchReceiver | null;
  readonly audio?: ChiselAudioSink | null;
  readonly vfx?: ImpactVfx | null;
  readonly rng?: RandomSource;
}

/**
 * 양팔 공압 마이크로 치즐 (1단계 IHarvestTool).
 * - 클릭 단발이든 홀드든 1 / HitsPerSec(lv) 주기로 끊어지는 개별 피스톤 스트로크만 낸다 (지속 드릴·레이저 금지).
 * - 피해량·연타 속도는 stage1.balance.json의 ChiselPower·ChiselAttackSpeed 수식으로 계산.
 * - Tier 1 오른팔 단타 / Tier 2 양팔 교대 / Tier 3 열선 코일 + 반경 내 인접 노드 열기 전이.
 * - 1·2타 '톡!' 균열 + 스파크, 최종타 '파직!' = 0.018s 히트스톱 + 물리 파편 + 바닥 노출 + 팝콘 원석.
 */
export class PneumaticChiselTool implements IHarvestTool {
  readonly audioBand = AudioFrequencyBand.Stage1_HighCrispOnly;
  readonly onStrikeExecuted = new Signal<StrikeContext>('ChiselStrikeExecuted');
  readonly onNodeDamaged = new Signal<HitResult>('ChiselNodeDamaged');
  readonly onNodeShattered = new Signal<ShatterResult>('ChiselNodeShattered');
  /** Step 4: 티어 부족으로 튕겨 나간 타격. */
  readonly onStrikeBlocked = new Signal<{ nodeId: string; requiredTier: number; toolTier: number }>('ChiselStrikeBlocked');

  private readonly d: PneumaticChiselDeps;
  private readonly cfg: ChiselHarvestConfig;
  private readonly rng: RandomSource;
  private tier: ChiselTier = 1;
  private powerLevel = 1;
  private speedLevel = 1;
  private damage = 0;
  private hitsPerSec = 1;
  private cooldown = 0;
  private held = false;
  private buffered = false;
  private nextArm: ChiselArm = 'right';
  private timeSec = 0;
  private target: TargetHit | null = null;
  private strikes = 0;
  private lastArmUsed: ChiselArm = 'right';
  private readonly centroid = new THREE.Vector3();
  private enabled = true;

  constructor(deps: PneumaticChiselDeps) {
    this.d = deps;
    this.cfg = deps.config;
    this.rng = deps.rng ?? Math.random;
    this.setUpgradeLevel(1, 1);
  }

  // ───────────── IHarvestTool ─────────────

  get currentTier(): number {
    return this.tier;
  }

  get hitstopDurationSec(): number {
    return this.cfg.impactFeel.hitstopDurationSec;
  }

  /** 주 타격 입력(누름). 쿨다운 중이면 한 번 저장했다가 준비되는 즉시 친다. */
  triggerPrimaryStrike(): void {
    if (!this.enabled) return;
    if (this.cooldown <= 0) this.executeStrike();
    else this.buffered = true;
  }

  /** 공압 치즐에는 보조 동작이 없다 (2·3단계 도구에서 쓰는 자리). */
  triggerSecondaryAction(): void {}

  setUpgradeLevel(powerLevel: number, speedLevel: number): void {
    this.powerLevel = powerLevel;
    this.speedLevel = speedLevel;
    this.damage = evaluateFormula(findUpgrade(this.d.balance, 'ChiselPower').effectFormula, powerLevel);
    this.hitsPerSec = evaluateFormula(findUpgrade(this.d.balance, 'ChiselAttackSpeed').effectFormula, speedLevel);
    const te = this.cfg.tierEvolution;
    const tier = evaluateChiselTier(powerLevel, te.tier2UnlockPowerLevel, te.tier3UnlockPowerLevel);
    if (tier !== this.tier || this.strikes === 0) {
      this.tier = tier;
      this.nextArm = 'right';
      this.d.arms?.setChiselTier(tier);
    }
  }

  // ───────────── 입력·갱신 ─────────────

  /** 버튼을 누르고 있는 동안 주기적으로 친다. */
  setTriggerHeld(held: boolean): void {
    if (held && !this.held) this.triggerPrimaryStrike();
    this.held = held;
  }

  /** 매 프레임 (시뮬레이션 dt). 조준 갱신 → 쿨다운 → 홀드·버퍼 타격. */
  update(dt: number, timeSec: number): void {
    this.timeSec = timeSec;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!this.enabled) return;
    this.refreshTarget();
    if ((this.held || this.buffered) && this.cooldown <= 0) {
      this.buffered = false;
      this.executeStrike();
    }
  }

  // ───────────── 조회 ─────────────

  get stats(): { damage: number; hitsPerSec: number; intervalSec: number; powerLevel: number; speedLevel: number; strikes: number; lastArm: ChiselArm } {
    return {
      damage: this.damage,
      hitsPerSec: this.hitsPerSec,
      intervalSec: evaluateStrikeIntervalSec(this.hitsPerSec),
      powerLevel: this.powerLevel,
      speedLevel: this.speedLevel,
      strikes: this.strikes,
      lastArm: this.lastArmUsed,
    };
  }

  get currentTarget(): TargetHit | null {
    return this.target;
  }

  // ───────────── 내부 ─────────────

  /**
   * Step 4: 출격(DRONE_SORTIE_FPV) 상태에서만 도구가 동작한다. 끄면 홀드·버퍼를 비우고 조준을 해제한다.
   * 강제 회수 중에는 타격이 완전히 막힌다.
   */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.held = false;
      this.buffered = false;
      if (this.target) {
        this.target.node.setTargeted(false);
        this.target = null;
        this.d.bus.publish('StrikeTargetChanged', { nodeId: null, distanceMeters: 0, mode: null });
      }
    }
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  private refreshTarget(): void {
    const next = this.d.targeter.findTarget(this.d.aim());
    const prevId = this.target?.node.nodeId ?? null;
    const nextId = next?.node.nodeId ?? null;
    if (this.target && this.target.node !== next?.node) this.target.node.setTargeted(false);
    next?.node.setTargeted(true);
    const modeChanged = (this.target?.mode ?? null) !== (next?.mode ?? null);
    this.target = next;
    if (prevId !== nextId || modeChanged) {
      this.d.bus.publish('StrikeTargetChanged', { nodeId: nextId, distanceMeters: next?.distance ?? 0, mode: next?.mode ?? null });
    }
  }

  private executeStrike(): void {
    this.cooldown = evaluateStrikeIntervalSec(this.hitsPerSec);
    const arm: ChiselArm = this.tier === 1 ? 'right' : this.nextArm;
    if (this.tier >= 2) this.nextArm = arm === 'right' ? 'left' : 'right';
    this.lastArmUsed = arm;
    this.strikes++;

    // 쳐다보는 순간의 대상으로 다시 확인 (프레임 사이 시선 이동 반영)
    this.refreshTarget();
    const target = this.target;
    this.onStrikeExecuted.emit({
      toolTier: this.tier,
      armSide: arm,
      hitsPerSec: this.hitsPerSec,
      timestampSec: this.timeSec,
      targetNodeId: target?.node.nodeId ?? null,
    });
    if (!target) {
      // 허공: 피스톤만 움직인다 (반동 없음·소리 없음)
      this.d.arms?.triggerStrikeRecoil(arm, false);
      return;
    }

    const aim = this.d.aim();
    const direction = target.point.clone().sub(aim.origin).normalize();
    const payload: StrikePayload = {
      damage: this.damage,
      toolTier: this.tier,
      hitPoint: target.point,
      hitNormal: target.normal,
      direction,
      spreadsCracks: this.tier >= 3,
      timestampSec: this.timeSec,
    };
    const result = target.node.applyStrike(payload);
    this.onNodeDamaged.emit(result);
    this.feedback(target.node, result, target.point, target.normal, arm);

    // Tier 3: 인접 노드 열기 전이
    if (this.tier >= 3 && !result.blockedByTier) this.heatSplash(target.node, target.point, direction);
    // 파쇄된 노드는 조준 후보에서 빠지므로, 바로 다시 찾아 레티클 해제(StrikeTargetChanged null)까지 발행한다
    if (result.shattered) this.refreshTarget();
  }

  private feedback(node: BreakableVolcanicNode, result: HitResult, point: THREE.Vector3, normal: THREE.Vector3, arm: ChiselArm): void {
    const feel = this.cfg.impactFeel;
    if (result.blockedByTier) {
      // 티어 부족: 금속성으로 튕겨 나간다 (반동 + 스파크만, 균열·피해 없음) → "상위 치즐 출력 필요"
      this.d.arms?.triggerStrikeRecoil(arm, false);
      this.d.punch?.applyImpactPunch(feel.cameraPunchPosMeters * 1.6, THREE.MathUtils.degToRad(feel.cameraPunchPitchDeg * 1.6));
      this.d.vfx?.strikeBurst(point, normal, 0, feel.sparkCountPerStrike, 1);
      this.d.audio?.playBlockedClank?.();
      const blocked = { nodeId: node.nodeId, requiredTier: node.requiredToolTier, toolTier: this.tier };
      this.onStrikeBlocked.emit(blocked);
      this.d.bus.publish('StrikeBlocked', blocked);
      return;
    }
    if (result.shattered) {
      this.d.arms?.triggerStrikeRecoil(arm, true);
      this.d.punch?.applyImpactPunch(feel.cameraPunchPosMeters * feel.shatterPunchMultiplier, THREE.MathUtils.degToRad(feel.cameraPunchPitchDeg * feel.shatterPunchMultiplier));
      this.shatterNode(node, point);
      return;
    }
    this.d.arms?.triggerStrikeRecoil(arm, false);
    this.d.punch?.applyImpactPunch(feel.cameraPunchPosMeters, THREE.MathUtils.degToRad(feel.cameraPunchPitchDeg));
    const stage = Math.min(2, Math.max(1, result.crackStage)) as 1 | 2;
    this.d.vfx?.strikeBurst(point, normal, feel.chipCountPerStrike, feel.sparkCountPerStrike, stage);
    this.d.audio?.playChiselStrike(stage);
  }

  /** 파열 처리: 히트스톱 → 파편 폭발 → 먼지·스파크 → 팝콘 원석 → 신호. */
  private shatterNode(node: BreakableVolcanicNode, point: THREE.Vector3): void {
    this.d.hitStop.trigger(this.cfg.impactFeel.hitstopDurationSec);
    this.d.shards.burst({ basePosition: node.basePosition, radius: node.type.radiusMeters, height: node.type.heightMeters, material: node.shardMaterial });
    this.d.vfx?.shatterBurst(node.basePosition, node.type.radiusMeters, node.type.heightMeters);
    this.d.audio?.playNodeShatter();

    const requests: OreSpawnRequest[] = [];
    const drops: { type: RawMaterialType; amount: number }[] = [];
    for (const drop of node.type.drops) {
      const count = evaluateRandomCount(drop.minCount, drop.maxCount, this.rng());
      for (let i = 0; i < count; i++) requests.push({ type: drop.materialType, unitWeight: drop.unitWeight });
      if (count > 0) drops.push({ type: drop.materialType, amount: count });
    }
    if (node.partId) requests.push({ type: RawMaterialType.PetrifiedPart, unitWeight: 0, partId: node.partId });
    this.d.ores.spawnBurst(node.centroid(this.centroid), requests);
    this.onNodeShattered.emit({ nodeId: node.nodeId, hitPoint: point.clone(), drops, partId: node.partId });
  }

  /** Tier 3 열기 전이: 타격점 반경 안 인접 노드에 피해 × 비율, 붉은 충격파 링. 전이로 다시 전이하지는 않는다. */
  private heatSplash(source: BreakableVolcanicNode, point: THREE.Vector3, direction: THREE.Vector3): void {
    const te = this.cfg.tierEvolution;
    this.d.vfx?.heatShockwave(point, te.tier3SplashRadiusMeters);
    const splashDamage = evaluateSplashDamage(this.damage, te.tier3SplashDamageRatio);
    for (const neighbor of this.d.field.nodesWithin(point, te.tier3SplashRadiusMeters, source)) {
      // 충격파가 닿는 면: 이웃 중심에서 타격점 쪽으로 반지름만큼
      const c = neighbor.centroid(new THREE.Vector3());
      const toward = point.clone().sub(c).setY(0);
      if (toward.lengthSq() > 1e-6) toward.normalize().multiplyScalar(neighbor.type.radiusMeters * 0.8);
      const hitPoint = c.clone().add(toward);
      const result = neighbor.applyStrike({
        damage: splashDamage,
        toolTier: this.tier,
        hitPoint,
        hitNormal: toward.clone().normalize(),
        direction,
        spreadsCracks: true,
        timestampSec: this.timeSec,
      });
      this.onNodeDamaged.emit(result);
      if (result.shattered) this.shatterNode(neighbor, hitPoint);
      else if (!result.blockedByTier) this.d.vfx?.strikeBurst(hitPoint, toward, 0, Math.ceil(this.cfg.impactFeel.sparkCountPerStrike / 2), 2);
    }
  }
}
```

## 수정 — `src/Harvest/Nodes/BreakableNodeField.ts` (102줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import { findNodeType } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { VolcanicNodesConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import { BreakableVolcanicNode } from './BreakableVolcanicNode.ts';
import type { NodePlacement } from './BreakableVolcanicNode.ts';

type RapierModule = typeof RAPIER;

/**
 * 파괴 노드 묶음 관리자: 배치 → 생성, 콜라이더 → 노드 조회, 반경 안 노드 찾기, 갱신·재배치.
 * 조준기(ForwardProjectionTargeter)와 치즐 도구가 이 조회만으로 노드를 찾는다.
 */
export class BreakableNodeField {
  readonly root = new THREE.Group();

  private readonly rapier: RapierModule;
  private readonly world: RAPIER.World;
  private readonly config: VolcanicNodesConfig;
  private readonly crackStages: number;
  private readonly nodes: BreakableVolcanicNode[] = [];
  private readonly byCollider = new Map<number, BreakableVolcanicNode>();
  private readonly byId = new Map<string, BreakableVolcanicNode>();
  private readonly scratch = new THREE.Vector3();

  constructor(rapier: RapierModule, world: RAPIER.World, config: VolcanicNodesConfig, crackStages: number) {
    this.rapier = rapier;
    this.world = world;
    this.config = config;
    this.crackStages = crackStages;
    this.root.name = 'BreakableNodeField';
  }

  spawn(placements: readonly NodePlacement[], seedBase = 1): void {
    placements.forEach((placement, i) => {
      if (this.byId.has(placement.nodeId)) throw new Error(`노드 ID 중복: ${placement.nodeId}`);
      const node = new BreakableVolcanicNode({
        rapier: this.rapier,
        world: this.world,
        type: findNodeType(this.config, placement.nodeTypeId),
        placement,
        crackStages: this.crackStages,
        seed: seedBase * 7919 + i * 131,
      });
      this.nodes.push(node);
      this.byCollider.set(node.collider.handle, node);
      this.byId.set(node.nodeId, node);
      this.root.add(node.root);
    });
  }

  /**
   * Step 4: 밖에서 만든 노드(석화 파츠 노드 등 하위 클래스)를 같은 조회·조준·갱신 대상으로 등록한다.
   */
  adopt(node: BreakableVolcanicNode): void {
    if (this.byId.has(node.nodeId)) throw new Error(`노드 ID 중복: ${node.nodeId}`);
    this.nodes.push(node);
    this.byCollider.set(node.collider.handle, node);
    this.byId.set(node.nodeId, node);
    this.root.add(node.root);
  }

  get all(): readonly BreakableVolcanicNode[] {
    return this.nodes;
  }

  get(nodeId: string): BreakableVolcanicNode | undefined {
    return this.byId.get(nodeId);
  }

  nodeForCollider(collider: RAPIER.Collider): BreakableVolcanicNode | undefined {
    return this.byCollider.get(collider.handle);
  }

  /** 점에서 노드 중심까지 반경 이내의 살아 있는 노드 (가까운 순). */
  nodesWithin(point: Vec3Like, radius: number, exclude?: BreakableVolcanicNode): BreakableVolcanicNode[] {
    const found: Array<{ node: BreakableVolcanicNode; d: number }> = [];
    for (const node of this.nodes) {
      if (node === exclude || node.isShattered) continue;
      const d = node.centroid(this.scratch).distanceTo(point as THREE.Vector3Like);
      if (d <= radius) found.push({ node, d });
    }
    return found.sort((a, b) => a.d - b.d).map((f) => f.node);
  }

  update(dt: number, timeSec: number): void {
    for (const node of this.nodes) node.update(dt, timeSec);
  }

  /** 모든 노드 복구. filter를 주면 그 조건에 맞는 노드만 (Step 4: 석화 파츠는 수명 상태가 따로 관리한다). */
  respawnAll(filter?: (node: BreakableVolcanicNode) => boolean): void {
    for (const node of this.nodes) if (!filter || filter(node)) node.respawn();
  }

  dispose(): void {
    for (const node of this.nodes) node.dispose(this.world);
    this.nodes.length = 0;
    this.byCollider.clear();
    this.byId.clear();
  }
}
```

## 수정 — `src/Harvest/Nodes/BreakableVolcanicNode.ts` (465줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import type { IBreakableNode } from '../../Core/Contracts/IBreakableNode.ts';
import { dampScalar } from '../../Core/Formulas/Damping.ts';
import { evaluateCrackStage } from '../../Core/Formulas/HarvestFormulas.ts';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import { GROUPS_BREAKABLE_NODE } from '../../Core/Physics/CollisionGroups.ts';
import type { VolcanicNodeTypeConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { createCrackMaterial } from './CrackMaterial.ts';
import type { CrackUniforms } from './CrackMaterial.ts';
import { buildNodeGeometry, hullPoints, shapeKindForType } from './NodeShapes.ts';
import type { NodeShapeKind } from './NodeShapes.ts';

type RapierModule = typeof RAPIER;

export interface NodePlacement {
  readonly nodeId: string;
  readonly nodeTypeId: string;
  readonly x: number;
  readonly z: number;
  readonly yawRad?: number;
  /** Step 4: 바닥 높이 (지형 기복 위에 놓을 때). 없으면 0. */
  readonly y?: number;
  /** 석화 파츠가 묻힌 노드라면 그 파츠 (파쇄 시 청록 코어 파츠가 튀어나온다). */
  readonly partId?: ExosuitPartId;
}

export interface BreakableNodeOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly type: VolcanicNodeTypeConfig;
  readonly placement: NodePlacement;
  readonly crackStages: number;
  readonly seed: number;
  /** Step 4: 형상을 노드 종류 이름 대신 직접 지정 (석화 파츠 껍질 등). */
  readonly shapeOverride?: NodeShapeKind;
}

/** 균열 단계별 셰이더 목표값: [퍼짐 반경 0~1, 열압 발광]. Stage 2 발광 = Stage 1의 2배. */
const STAGE_VISUALS: Readonly<Record<number, readonly [number, number]>> = { 0: [0, 0], 1: [0.42, 0.9], 2: [1, 1.8] };
const VISUAL_LAMBDA = 14;

/**
 * 화산 파괴 오브젝트 (용암 기포·소형 잔해·흑요석 기포).
 * 내구도 비율 r로 균열 단계를 정하고(0 → 1 → 2 → 파열), 파열되면 콜라이더를 끄고 아래 구 문명 바닥을 드러낸다.
 * 파편 폭발·원석 드롭은 도구(PneumaticChiselTool)가 ShardPool·MagneticOreDropSystem으로 처리한다.
 */
export class BreakableVolcanicNode implements IBreakableNode {
  readonly nodeId: string;
  readonly type: VolcanicNodeTypeConfig;
  readonly shape: NodeShapeKind;
  readonly partId: ExosuitPartId | null;
  /** 바닥 중심 (월드). */
  readonly basePosition: THREE.Vector3;
  readonly root = new THREE.Group();
  readonly collider: RAPIER.Collider;
  /** 파편 재질 (껍질 색). */
  readonly shardMaterial: THREE.MeshStandardMaterial;

  private readonly crackStages: number;
  protected readonly body: THREE.Mesh;
  protected readonly uniforms: CrackUniforms;
  /** 몸체에 붙은 장식 (철근·결정 가시·유황 테 등). 파쇄 때 함께 사라지고 재배치 때 돌아온다. */
  protected readonly decor = new THREE.Group();
  private readonly decorTimers: THREE.ShaderMaterial[] = [];
  private readonly floorPatch: THREE.Group;
  private readonly smoke: THREE.Points;
  private readonly smokeMaterial: THREE.ShaderMaterial;
  private durability: number;
  private stage = 0;
  private shattered = false;
  private targeted = false;
  private crackTarget = 0;
  private heatTarget = 0;

  constructor(options: BreakableNodeOptions) {
    const { type, placement } = options;
    this.type = type;
    this.nodeId = placement.nodeId;
    this.partId = placement.partId ?? null;
    this.crackStages = options.crackStages;
    this.durability = type.maxDurability;
    this.shape = options.shapeOverride ?? shapeKindForType(type.nodeTypeId);
    const baseY = placement.y ?? 0;
    this.basePosition = new THREE.Vector3(placement.x, baseY, placement.z);

    const rng = createSeededRandom(options.seed);
    const geometry = buildNodeGeometry(this.shape, type.radiusMeters, type.heightMeters, rng);
    const look = SHAPE_LOOKS[this.shape];
    const { material, uniforms } = createCrackMaterial({
      color: look.color,
      roughness: look.roughness,
      metalness: look.metalness,
      flatShading: this.shape !== 'blister',
      sizeMeters: Math.max(type.radiusMeters, type.heightMeters),
      seed: options.seed,
      grain: look.grain,
    });
    this.uniforms = uniforms;
    this.body = new THREE.Mesh(geometry, material);
    this.body.name = `${this.nodeId}_Body`;
    this.root.name = this.nodeId;
    this.root.position.copy(this.basePosition);
    this.root.rotation.y = placement.yawRad ?? 0;
    this.root.add(this.body);
    this.decor.name = 'Decor';
    this.root.add(this.decor);
    if (this.shape === 'debris') this.decor.add(buildRebar(type, rng));
    if (this.shape === 'crystal') this.decor.add(buildCrystalSpikes(type, rng));
    if (this.shape === 'vent') {
      this.decor.add(buildSulfurCrust(type, rng));
      const steam = buildHeatSmoke(type.radiusMeters * 0.5, type.heightMeters, rng, [0.86, 0.84, 0.72], 1.6, 0.26);
      this.decor.add(steam.points);
      this.decorTimers.push(steam.material);
    }

    this.shardMaterial = new THREE.MeshStandardMaterial({
      color: look.color,
      roughness: look.roughness,
      metalness: look.metalness,
      flatShading: true,
      emissive: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
      emissiveIntensity: 0.18,
    });

    this.floorPatch = buildCivilizationFloorPatch(type.radiusMeters, rng);
    this.floorPatch.visible = false;
    this.root.add(this.floorPatch);

    const smoke = buildHeatSmoke(type.radiusMeters, type.heightMeters, rng);
    this.smoke = smoke.points;
    this.smokeMaterial = smoke.material;
    this.smoke.visible = false;
    this.root.add(this.smoke);

    // 물리: 형상 그대로의 볼록 껍질 (바닥 아래로 묻힌 부분은 지면 높이로 자름)
    const R = options.rapier;
    const desc = (R.ColliderDesc.convexHull(hullPoints(geometry, 0)) ?? R.ColliderDesc.ball(type.radiusMeters))
      .setTranslation(placement.x, baseY, placement.z)
      .setRotation(yawQuaternion(placement.yawRad ?? 0))
      .setCollisionGroups(GROUPS_BREAKABLE_NODE)
      .setSolverGroups(GROUPS_BREAKABLE_NODE);
    this.collider = options.world.createCollider(desc);
  }

  // ───────────── IBreakableNode ─────────────

  get maxDurability(): number {
    return this.type.maxDurability;
  }

  get currentDurability(): number {
    return this.durability;
  }

  get requiredToolTier(): number {
    return this.type.requiredToolTier;
  }

  get crackStage(): number {
    return this.stage;
  }

  get isShattered(): boolean {
    return this.shattered;
  }

  canBeDamagedBy(toolTier: number): boolean {
    return toolTier >= this.type.requiredToolTier;
  }

  applyStrike(payload: StrikePayload): HitResult {
    if (this.shattered) {
      return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: 0, crackStage: this.crackStages, blockedByTier: false, shattered: false };
    }
    if (!this.canBeDamagedBy(payload.toolTier)) {
      return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: this.durability, crackStage: this.stage, blockedByTier: true, shattered: false };
    }
    const before = this.durability;
    this.durability = Math.max(0, this.durability - Math.max(0, payload.damage));
    this.stage = evaluateCrackStage(this.durability / this.type.maxDurability, this.crackStages);
    // 가장 최근 타격점에서 균열이 퍼진다
    this.root.updateMatrixWorld(true);
    this.uniforms.uHitLocal.value.set(payload.hitPoint.x, payload.hitPoint.y, payload.hitPoint.z);
    this.body.worldToLocal(this.uniforms.uHitLocal.value);
    const shatteredNow = this.durability <= 0;
    if (shatteredNow) this.shatter();
    else this.applyStageVisuals();
    return {
      nodeId: this.nodeId,
      damageApplied: before - this.durability,
      remainingDurability: this.durability,
      crackStage: this.stage,
      blockedByTier: false,
      shattered: shatteredNow,
    };
  }

  // ───────────── 조회 ─────────────

  /** 노드 중심 (바닥 + 높이/2). 조준 점수·전이 거리 기준. */
  centroid(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.basePosition.x, this.basePosition.y + this.type.heightMeters * 0.5, this.basePosition.z);
  }

  get isTargeted(): boolean {
    return this.targeted;
  }

  get isFloorRevealed(): boolean {
    return this.floorPatch.visible;
  }

  /** 셰이더 상태 (검증·디버그용). */
  get visualState(): { crack: number; heat: number; highlight: number; smoke: boolean; bodyVisible: boolean } {
    return {
      crack: this.uniforms.uCrack.value,
      heat: this.uniforms.uHeat.value,
      highlight: this.uniforms.uHighlight.value,
      smoke: this.smoke.visible,
      bodyVisible: this.body.visible,
    };
  }

  setTargeted(targeted: boolean): void {
    this.targeted = targeted && !this.shattered;
  }

  update(dt: number, timeSec: number): void {
    const u = this.uniforms;
    u.uTime.value = timeSec;
    u.uCrack.value = dampScalar(u.uCrack.value, this.crackTarget, VISUAL_LAMBDA, dt);
    u.uHeat.value = dampScalar(u.uHeat.value, this.heatTarget, VISUAL_LAMBDA * 0.5, dt);
    u.uHighlight.value = dampScalar(u.uHighlight.value, this.targeted ? 1 : 0, VISUAL_LAMBDA, dt);
    this.smokeMaterial.uniforms.uTime.value = timeSec;
    for (const m of this.decorTimers) m.uniforms.uTime.value = timeSec;
  }

  /** 처음 상태로 되돌린다 (디버그 재배치). */
  respawn(): void {
    this.durability = this.type.maxDurability;
    this.stage = 0;
    this.shattered = false;
    this.targeted = false;
    this.crackTarget = this.heatTarget = 0;
    this.uniforms.uCrack.value = this.uniforms.uHeat.value = this.uniforms.uHighlight.value = 0;
    this.body.visible = true;
    this.decor.visible = true;
    this.floorPatch.visible = false;
    this.smoke.visible = false;
    this.collider.setEnabled(true);
  }

  dispose(world: RAPIER.World): void {
    world.removeCollider(this.collider, false);
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
    });
    this.shardMaterial.dispose();
  }

  private applyStageVisuals(): void {
    const [crack, heat] = STAGE_VISUALS[Math.min(this.stage, 2)] ?? [1, 1.8];
    this.crackTarget = crack;
    this.heatTarget = heat;
    this.smoke.visible = this.stage >= 2;
  }

  /** 파열 처리. 하위 클래스(석화 파츠)는 super.shatter() 뒤에 자기 연출을 덧붙인다. */
  protected shatter(): void {
    this.shattered = true;
    this.targeted = false;
    this.collider.setEnabled(false);
    this.body.visible = false;
    this.decor.visible = false;
    this.smoke.visible = false;
    if (this.type.revealsCivilizationFloor) this.floorPatch.visible = true;
  }
}

const SHAPE_LOOKS: Readonly<Record<NodeShapeKind, { color: string; roughness: number; metalness: number; grain: number }>> = {
  // 밝은 회색 화산재·용암 껍질
  blister: { color: '#B9B3A9', roughness: 0.92, metalness: 0.02, grain: 0.14 },
  // 재를 뒤집어쓴 탄 금속·콘크리트 잔해
  debris: { color: '#7A746C', roughness: 0.85, metalness: 0.25, grain: 0.2 },
  // 검고 매끈한 흑요석 껍질
  obsidian: { color: '#24262B', roughness: 0.28, metalness: 0.15, grain: 0.1 },
  // Step 4: 마그마 결정 군락의 검붉은 현무암 받침
  crystal: { color: '#3A2A26', roughness: 0.7, metalness: 0.1, grain: 0.18 },
  // Step 4: 유황 분기공의 누런 재 둔덕
  vent: { color: '#A39A78', roughness: 0.95, metalness: 0.02, grain: 0.16 },
  // Step 4: 석화 파츠를 감싼 어두운 용암 껍질
  petrified: { color: '#2B2724', roughness: 0.82, metalness: 0.12, grain: 0.22 },
};

function yawQuaternion(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

/** 잔해에서 삐져나온 녹슨 철근 (시각 장식). */
function buildRebar(type: VolcanicNodeTypeConfig, rng: () => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Rebar';
  const material = new THREE.MeshStandardMaterial({ color: '#5A3A28', roughness: 0.7, metalness: 0.6 });
  for (let i = 0; i < 3; i++) {
    const len = type.heightMeters * (0.5 + rng() * 0.5);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 6), material);
    const a = rng() * Math.PI * 2;
    bar.position.set(Math.cos(a) * type.radiusMeters * 0.35, type.heightMeters * 0.65, Math.sin(a) * type.radiusMeters * 0.35);
    bar.rotation.set((rng() - 0.5) * 1.1, rng() * Math.PI, (rng() - 0.5) * 1.1);
    group.add(bar);
  }
  return group;
}

/** 파쇄 후 드러나는 구 문명 슬레이트 철판 바닥 + 노란 산업 안전선 + 볼트. */
function buildCivilizationFloorPatch(radius: number, rng: () => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CivilizationFloorPatch';
  const slate = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.55, metalness: 0.55 });
  const stripe = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.6, metalness: 0.1 });
  const ashRim = new THREE.MeshStandardMaterial({ color: '#8D877D', roughness: 1, metalness: 0 });
  const plateRadius = radius * 0.9;
  const plate = new THREE.Mesh(new THREE.CircleGeometry(plateRadius, 28).rotateX(-Math.PI / 2), slate);
  plate.position.y = 0.006;
  group.add(plate);
  // 깨진 자리 가장자리의 어두운 재 테
  const rim = new THREE.Mesh(new THREE.RingGeometry(plateRadius, radius * 1.08, 28).rotateX(-Math.PI / 2), ashRim);
  rim.position.y = 0.005;
  group.add(rim);
  // 사선 안전선 2줄 (판 안쪽으로 잘린 줄무늬)
  const angle = rng() * Math.PI;
  for (const offset of [-0.22, 0.22]) {
    const half = Math.sqrt(Math.max(0, plateRadius * plateRadius - (offset * plateRadius) ** 2));
    const band = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 * 0.96, plateRadius * 0.12).rotateX(-Math.PI / 2), stripe);
    band.position.set(-Math.sin(angle) * offset * plateRadius, 0.008, Math.cos(angle) * offset * plateRadius);
    band.rotation.y = -angle;
    group.add(band);
  }
  // 철판 이음새 볼트
  const boltMaterial = new THREE.MeshStandardMaterial({ color: '#4A4F57', roughness: 0.4, metalness: 0.8 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + angle;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 8), boltMaterial);
    bolt.position.set(Math.cos(a) * plateRadius * 0.78, 0.012, Math.sin(a) * plateRadius * 0.78);
    group.add(bolt);
  }
  return group;
}

/** 마그마 결정: 받침 위로 솟은 육각 결정 가시 (#FF4D1A 자체 발광). */
function buildCrystalSpikes(type: VolcanicNodeTypeConfig, rng: () => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CrystalSpikes';
  const material = new THREE.MeshStandardMaterial({
    color: '#5A1A10',
    emissive: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.1,
    flatShading: true,
  });
  const count = 6;
  for (let i = 0; i < count; i++) {
    const len = type.heightMeters * (0.7 + rng() * 0.7);
    const geo = new THREE.CylinderGeometry(0, 0.06 + rng() * 0.04, len, 6).translate(0, len / 2, 0);
    const spike = new THREE.Mesh(geo, material);
    const a = (i / count) * Math.PI * 2 + rng() * 0.6;
    const r = type.radiusMeters * (i === 0 ? 0 : 0.25 + rng() * 0.35);
    spike.position.set(Math.cos(a) * r, type.heightMeters * 0.45, Math.sin(a) * r);
    spike.rotation.set(Math.cos(a) * 0.45 * (r > 0 ? 1 : 0), 0, -Math.sin(a) * 0.45 * (r > 0 ? 1 : 0));
    group.add(spike);
  }
  return group;
}

/** 유황 분기공: 구멍 둘레의 노란 유황 결정 테. */
function buildSulfurCrust(type: VolcanicNodeTypeConfig, rng: () => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'SulfurCrust';
  const material = new THREE.MeshStandardMaterial({ color: '#D8C23C', emissive: '#6B5A00', emissiveIntensity: 0.35, roughness: 0.8, metalness: 0 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(type.radiusMeters * 0.32, 0.05, 6, 18).rotateX(Math.PI / 2), material);
  rim.position.y = type.heightMeters * 0.95;
  group.add(rim);
  const hole = new THREE.Mesh(
    new THREE.CircleGeometry(type.radiusMeters * 0.3, 16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#1A1408' }),
  );
  hole.position.y = type.heightMeters * 0.97;
  group.add(hole);
  for (let i = 0; i < 7; i++) {
    const a = rng() * Math.PI * 2;
    const r = type.radiusMeters * (0.45 + rng() * 0.4);
    const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(0.04 + rng() * 0.04, 0), material);
    lump.position.set(Math.cos(a) * r, type.heightMeters * (0.55 - (r / type.radiusMeters) * 0.45), Math.sin(a) * r);
    group.add(lump);
  }
  return group;
}

/** Stage 2 열기 연기 (그리고 Step 4 분기공 증기): 셰이더로 순환하는 소수 입자 (CPU 갱신 없음). */
function buildHeatSmoke(
  radius: number,
  height: number,
  rng: () => number,
  rgb: readonly [number, number, number] = [0.42, 0.39, 0.36],
  rise = 0.9,
  alpha = 0.32,
): { points: THREE.Points; material: THREE.ShaderMaterial } {
  const count = 10;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = (rng() - 0.5) * radius;
    seeds[i * 4 + 1] = (rng() - 0.5) * radius;
    seeds[i * 4 + 2] = rng();
    seeds[i * 4 + 3] = 0.6 + rng() * 0.6;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height + 0.4, 0), radius + 1);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uBaseY: { value: height * 0.8 },
      uRise: { value: rise },
      uColor: { value: new THREE.Vector3(rgb[0], rgb[1], rgb[2]) },
      uAlpha: { value: alpha },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uBaseY;
      uniform float uRise;
      varying float vAlpha;
      void main() {
        float t = fract(uTime * 0.35 * aSeed.w + aSeed.z);
        vec3 p = vec3(aSeed.x * (1.0 + t), uBaseY + t * uRise, aSeed.y * (1.0 + t));
        p.x += sin(uTime * 1.3 + aSeed.z * 6.28) * 0.06 * t;
        vAlpha = smoothstep(0.0, 0.2, t) * (1.0 - t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (70.0 + 110.0 * t) / max(0.3, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uAlpha;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.1, d) * vAlpha * uAlpha;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  return { points: new THREE.Points(geometry, material), material };
}
```

## 수정 — `src/Harvest/Nodes/NodeShapes.ts` (110줄)

```ts
import * as THREE from 'three';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';

/**
 * 파괴 노드의 절차적 형상. 같은 형상을 화면(메시)과 물리(볼록 껍질 콜라이더)가 함께 쓴다.
 * 모든 좌표는 노드 바닥 중심이 원점인 미터 단위.
 */

export type NodeShapeKind = 'blister' | 'debris' | 'obsidian' | 'crystal' | 'vent' | 'petrified';

export function shapeKindForType(nodeTypeId: string): NodeShapeKind {
  if (nodeTypeId.includes('obsidian')) return 'obsidian';
  if (nodeTypeId.includes('debris')) return 'debris';
  if (nodeTypeId.includes('crystal')) return 'crystal';
  if (nodeTypeId.includes('vent')) return 'vent';
  if (nodeTypeId.includes('petrified')) return 'petrified';
  return 'blister';
}

/** 형상 종류별 몸체 메시 (콜라이더 볼록 껍질도 같은 점을 쓴다). */
export function buildNodeGeometry(shape: NodeShapeKind, radius: number, height: number, rng: RandomSource): THREE.BufferGeometry {
  switch (shape) {
    case 'debris':
      return buildDebrisGeometry(radius, height, rng);
    case 'obsidian':
      return buildBlisterGeometry(radius, height, rng, 0.11);
    case 'crystal':
      // 결정 가시는 장식, 몸체는 낮고 거친 현무암 받침
      return buildBlisterGeometry(radius, height * 0.55, rng, 0.16);
    case 'vent':
      // 납작한 분기공 둔덕 (꼭대기 구멍은 장식)
      return buildBlisterGeometry(radius, height, rng, 0.05);
    case 'petrified':
      // 굵게 울퉁불퉁한 용암 껍질 (청록 코어 이음새는 PetrifiedPartNode 장식)
      return buildBlisterGeometry(radius, height, rng, 0.17);
    default:
      return buildBlisterGeometry(radius, height, rng, 0.07);
  }
}

/** 용암 기포: 납작한 반구 + 표면 울퉁불퉁 (바닥 테두리는 지면에 붙은 채 유지). */
export function buildBlisterGeometry(radius: number, height: number, rng: RandomSource, lumpiness = 0.07): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 30, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const phase = [rng() * 10, rng() * 10, rng() * 10];
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const up = v.y; // 0(테두리) ~ 1(꼭대기)
    const n =
      Math.sin(v.x * 5.1 + phase[0]) * Math.cos(v.z * 4.3 + phase[1]) * 0.6 +
      Math.sin((v.x + v.z) * 9.7 + phase[2]) * 0.4;
    const bump = 1 + n * lumpiness * Math.sin(up * Math.PI * 0.95);
    pos.setXYZ(i, v.x * radius * bump, v.y * height * (1 + n * lumpiness * 0.5 * up), v.z * radius * bump);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 재에 묻힌 잔해: 찌그러진 덩어리, 아랫부분이 재에 살짝 묻힘. */
export function buildDebrisGeometry(radius: number, height: number, rng: RandomSource): THREE.BufferGeometry {
  // IcosahedronGeometry는 이미 비색인(면마다 꼭짓점 따로) 형태라 각진 면 셰이딩이 그대로 나온다
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const offsets = new Map<string, number>();
  const v = new THREE.Vector3();
  const embed = height * 0.14;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // 같은 꼭짓점은 같은 변위 (면이 찢어지지 않게)
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let k = offsets.get(key);
    if (k === undefined) {
      k = 0.78 + rng() * 0.36;
      offsets.set(key, k);
    }
    const y = v.y * k;
    // y ∈ [−1, 1] → [−embed, height]: 바닥 embed만큼 재 속에 묻힌다
    const yOut = ((Math.min(1, Math.max(-1, y)) + 1) / 2) * (height + embed) - embed;
    pos.setXYZ(i, v.x * k * radius, yOut, v.z * k * radius * 0.85);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 볼록 껍질용 점 목록 (Rapier convexHull 입력). */
export function hullPoints(geometry: THREE.BufferGeometry, clampMinY = -Infinity): Float32Array {
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    out[i * 3] = pos.getX(i);
    out[i * 3 + 1] = Math.max(clampMinY, pos.getY(i));
    out[i * 3 + 2] = pos.getZ(i);
  }
  return out;
}

/** 파편 원형: 무작위 볼록 다면체 (한 변 약 1). ConvexGeometry와 콜라이더가 같은 점을 쓴다. */
export function buildShardPrototypePoints(rng: RandomSource, pointCount = 9): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  // 납작하게 깨진 껍질 조각 느낌: 한 축을 얇게
  const thin = 0.35 + rng() * 0.25;
  for (let i = 0; i < pointCount; i++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    const r = 0.35 + rng() * 0.25;
    points.push(new THREE.Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi) * thin, r * Math.sin(phi) * Math.sin(theta)));
  }
  return points;
}
```

## 수정 — `src/Harvest/Stage1HarvestKit.ts` (143줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { createSeededRandom } from '../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../Core/Formulas/SeededRandom.ts';
import { QUERY_WORLD_ONLY } from '../Core/Physics/CollisionGroups.ts';
import type { ChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import type { Stage1BalanceConfig } from '../Data/Configs/ConfigSchema.ts';
import type { VolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import { PneumaticChiselTool } from './Chisel/PneumaticChiselTool.ts';
import type { ChiselArmAnimator, ChiselAudioSink, ImpactPunchReceiver } from './Chisel/PneumaticChiselTool.ts';
import { HitStop } from './Feel/HitStop.ts';
import { BreakableNodeField } from './Nodes/BreakableNodeField.ts';
import type { NodePlacement } from './Nodes/BreakableVolcanicNode.ts';
import { MagneticOreDropSystem } from './Ore/MagneticOreDropSystem.ts';
import type { OreAudioSink } from './Ore/MagneticOreDropSystem.ts';
import { ShardPool } from './Physics/ShardPool.ts';
import { ForwardProjectionTargeter } from './Targeting/ForwardProjectionTargeter.ts';
import type { AimPose } from './Targeting/ForwardProjectionTargeter.ts';
import { ImpactVfx } from './Vfx/ImpactVfx.ts';

type RapierModule = typeof RAPIER;

export interface Stage1HarvestKitOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly cargo: CargoHold;
  readonly balance: Stage1BalanceConfig;
  readonly chisel: ChiselHarvestConfig;
  readonly nodes: VolcanicNodesConfig;
  readonly placements: readonly NodePlacement[];
  readonly aim: () => AimPose;
  readonly droneCenter: (out: THREE.Vector3) => THREE.Vector3;
  readonly arms?: ChiselArmAnimator | null;
  readonly punch?: ImpactPunchReceiver | null;
  /** 치즐 타격음 + 원석 수거음 (Stage1ChiselAudio). 잠금 해제 전이면 null을 돌려준다. */
  readonly audio?: () => (ChiselAudioSink & OreAudioSink) | null;
  readonly seed?: number;
}

/**
 * 1단계 채굴 시스템 묶음: 파괴 노드 필드 + 전방 투사 조준 + 공압 치즐 + 히트스톱 + 물리 파편 + 자석 원석 + VFX.
 * 디버그 장면과 자동 검증기가 똑같은 조립을 쓰도록 한 곳에 모았다.
 * 순서: frame(realDt) → simDt(히트스톱 반영)로 물리 스텝 → afterPhysics(simDt) 로 파편·원석·노드 갱신.
 */
export class Stage1HarvestKit {
  readonly root = new THREE.Group();
  readonly field: BreakableNodeField;
  readonly targeter: ForwardProjectionTargeter;
  readonly shards: ShardPool;
  readonly ores: MagneticOreDropSystem;
  readonly hitStop = new HitStop();
  readonly vfx: ImpactVfx;
  readonly tool: PneumaticChiselTool;
  readonly rng: RandomSource;

  constructor(o: Stage1HarvestKitOptions) {
    this.rng = createSeededRandom(o.seed ?? 20261216);
    this.root.name = 'Stage1Harvest';
    this.field = new BreakableNodeField(o.rapier, o.world, o.nodes, o.chisel.impactFeel.crackStages);
    this.field.spawn(o.placements, o.seed ?? 1);
    this.targeter = new ForwardProjectionTargeter(o.rapier, o.world, this.field, o.chisel.targeting);
    this.shards = new ShardPool(o.rapier, o.world, o.chisel.shatterPhysics, this.rng);
    this.vfx = new ImpactVfx(this.rng);

    const down = new o.rapier.Ray({ x: 0, y: 3, z: 0 }, { x: 0, y: -1, z: 0 });
    const groundHeightAt = (x: number, z: number): number => {
      down.origin = { x, y: 3, z };
      const hit = o.world.castRay(down, 6, true, undefined, QUERY_WORLD_ONLY);
      return hit ? 3 - hit.timeOfImpact : 0;
    };
    this.ores = new MagneticOreDropSystem({
      bus: o.bus,
      cargo: o.cargo,
      config: o.chisel.orePickup,
      groundHeightAt,
      droneCenter: o.droneCenter,
      audio: { playOreCollect: (i) => o.audio?.()?.playOreCollect(i), playCargoFullBuzz: () => o.audio?.()?.playCargoFullBuzz() },
      rng: this.rng,
    });
    this.tool = new PneumaticChiselTool({
      bus: o.bus,
      config: o.chisel,
      balance: o.balance,
      targeter: this.targeter,
      field: this.field,
      shards: this.shards,
      ores: this.ores,
      hitStop: this.hitStop,
      aim: o.aim,
      arms: o.arms,
      punch: o.punch,
      audio: { playChiselStrike: (s) => o.audio?.()?.playChiselStrike(s), playNodeShatter: () => o.audio?.()?.playNodeShatter() },
      vfx: this.vfx,
      rng: this.rng,
    });
    this.root.add(this.field.root, this.shards.root, this.ores.root, this.vfx.root);
  }

  /** 실제 프레임 시간 → 히트스톱을 뺀 시뮬레이션 시간. */
  consumeFrame(realDt: number): number {
    return this.hitStop.consume(realDt);
  }

  /** 물리 스텝 전: 조준·타격 (시뮬레이션 dt). */
  beforePhysics(simDt: number, timeSec: number): void {
    this.tool.update(simDt, timeSec);
  }

  /** 물리 스텝 뒤: 파편·원석·노드·VFX. */
  afterPhysics(simDt: number, timeSec: number): void {
    this.shards.update(simDt);
    this.ores.update(simDt, timeSec);
    this.field.update(simDt, timeSec);
    this.vfx.update(simDt);
  }

  /** 시험장 리셋: 일반 노드 복구, 파편·원석 회수. 석화 파츠 노드는 파츠 수명 상태(ExosuitPartField)가 맡는다. */
  reset(): void {
    this.shards.releaseAll();
    this.ores.clear();
    this.field.respawnAll((node) => node.partId === null);
  }

  /** Step 4: 새 출격 때 일반 노드만 되살린다 (파편·원석은 그대로). */
  respawnRegularNodes(): void {
    this.field.respawnAll((node) => node.partId === null);
  }
}

/**
 * 카메라 눈 노드에서 조준 자세를 읽는다. 펀치로 살짝 들린 Pitch까지 실제 화면 정면 그대로 쓴다.
 * (카메라는 로컬 −Z를 본다)
 */
export function readAimPose(eye: THREE.Object3D, pitchRad: number, out: { origin: THREE.Vector3; forward: THREE.Vector3; pitchRad: number }): AimPose {
  eye.updateWorldMatrix(true, false);
  eye.getWorldPosition(out.origin);
  eye.getWorldDirection(out.forward).negate();
  out.pitchRad = pitchRad;
  return out;
}
```

## 수정 — `src/Rigs/Drone/DroneCameraRig.ts` (198줄)

```ts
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
```

## 수정 — `src/Rigs/Drone/DroneRig.ts` (321줄)

```ts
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
    return { node: this.cameraRig.eyeNode, eyeHeightMeters: this.eyeHeightMeters, fovDeg: this.config.camera.fovDeg };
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
```

## 생성 — `src/Rigs/Drone/Fpv/ExteriorHudLayer.ts` (187줄)

```ts
import type { GameEventBus } from '../../../Core/Events/EventBus.ts';
import type { SortieReturnEvent } from '../../../Core/Events/GameEvents.ts';
import type { Unsubscribe } from '../../../Core/Events/Signal.ts';
import { ProcessedCurrencyType } from '../../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;

/** 원자재 HUD 약칭. */
const MATERIAL_LABELS: Readonly<Record<string, string>> = {
  VolcanicSlag: '화산 슬래그',
  CharredScrap: '탄화 고철',
  RawObsidian: '흑요석 원석',
  MagmaCrystal: '마그마 결정',
  SulfurDust: '유황 분말',
  PetrifiedPart: '석화 파츠',
};

const PART_LABELS: Readonly<Record<string, string>> = {
  Legs: '유압 다리 구동계',
  ChestArmor: '방열 흉부 장갑',
  OxygenBackpack: '산소·냉각 백팩',
  HelmetVisor: '강화 바이저 헬멧',
  PileBunkerArm: '유압 파일 벙커 팔',
};

/**
 * Step 4 외부 탐사 HUD 층 (FpvHud.root 안에 붙어 같은 가시성을 따른다).
 * EventBus만 구독한다: 구역 이름·열 부하·냉각제 수·티어 부족 경고·스캔 결과·제염/신호 두절/복구 리포트.
 */
export class ExteriorHudLayer {
  readonly root: HTMLDivElement;

  private readonly unsubscribers: Unsubscribe[] = [];
  private readonly zone: HTMLDivElement;
  private readonly heat: HTMLDivElement;
  private readonly heatFill: HTMLDivElement;
  private readonly coolant: HTMLDivElement;
  private readonly center: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly report: HTMLDivElement;
  private centerTimer = 0;
  private toastTimer = 0;
  private lastCenterText = '';
  private lastReportText = '';

  constructor(parent: HTMLElement, bus: GameEventBus) {
    this.root = document.createElement('div');
    this.root.className = 'fpv-exterior';
    Object.assign(this.root.style, { position: 'absolute', inset: '0', pointerEvents: 'none', font: '600 13px/1.4 Consolas, "D2Coding", monospace', color: WHITE } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(this.root);

    this.zone = this.div({ position: 'absolute', top: '74px', left: '50%', transform: 'translateX(-50%)', letterSpacing: '0.14em', fontSize: '12px', opacity: '0.85', textShadow: '0 0 6px rgba(0,0,0,0.6)' });
    this.heat = this.div({ position: 'absolute', left: '26px', bottom: '222px', width: '148px', fontSize: '11px', letterSpacing: '0.08em' });
    this.heat.textContent = 'HEAT LOAD';
    const track = this.div({ marginTop: '3px', height: '5px', background: 'rgba(43,47,54,0.7)', border: `1px solid ${HEAT}55` }, this.heat);
    this.heatFill = this.div({ height: '100%', width: '0%', background: HEAT, transition: 'width 0.12s linear' }, track);
    this.coolant = this.div({ position: 'absolute', left: '26px', bottom: '200px', fontSize: '11px', letterSpacing: '0.08em', color: CYAN });
    this.center = this.div({ position: 'absolute', top: '58%', left: '50%', transform: 'translateX(-50%)', padding: '4px 12px', fontSize: '15px', letterSpacing: '0.1em', border: `1px solid ${HEAT}`, background: 'rgba(43,20,12,0.55)', color: HEAT, opacity: '0', transition: 'opacity 0.15s' });
    this.toast = this.div({ position: 'absolute', top: '112px', left: '50%', transform: 'translateX(-50%)', fontSize: '12px', letterSpacing: '0.12em', color: CYAN, opacity: '0', transition: 'opacity 0.25s' });
    this.banner = this.div({ position: 'absolute', top: '40%', left: '50%', transform: 'translate(-50%, -50%)', fontSize: '24px', letterSpacing: '0.3em', textAlign: 'center', display: 'none' });
    this.report = this.div({ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', minWidth: '420px', padding: '18px 24px', border: `1px solid ${CYAN}`, background: 'rgba(8,14,18,0.82)', display: 'none', whiteSpace: 'pre', fontSize: '13px', lineHeight: '1.7' });

    this.unsubscribers.push(
      bus.subscribe('ZoneHeatChanged', (e) => {
        this.zone.textContent = `${e.zoneId.replace('ZONE_', 'ZONE ')} · ${e.displayName ?? ''} · HEAT ×${e.heatMultiplier.toFixed(1)}`;
        this.zone.style.color = e.heatMultiplier >= 2 ? HEAT : e.heatMultiplier > 1 ? '#FFB27A' : WHITE;
      }),
      bus.subscribe('GaugeState', (e) => {
        const ratio = Math.max(0, Math.min(1, e.heatLoadRatio ?? 0));
        this.heatFill.style.width = `${(ratio * 100).toFixed(1)}%`;
      }),
      bus.subscribe('BunkerInventoryChanged', (e) => {
        if (e.currency === ProcessedCurrencyType.CoolantCartridge) this.setCoolant(e.newAmount);
      }),
      bus.subscribe('StrikeBlocked', (e) => this.flashCenter(`상위 치즐 출력 필요 · TIER ${e.requiredTier} REQUIRED`, 1.2)),
      bus.subscribe('CoolantUsed', (e) => this.flashToast(`COOLANT INJECTED · +${e.restoredGauge.toFixed(0)} · 남은 카트리지 ${e.cartridgesLeft}`)),
      bus.subscribe('ScannerPulse', (e) => this.flashToast(`SCAN ${e.radiusMeters.toFixed(0)}m · SIGNAL ${e.signalCount}`)),
      bus.subscribe('GaugeWarningEntered', () => this.flashCenter('LOW POWER · 귀환 권장', 1.6)),
      bus.subscribe('SortieReturn', (e) => this.onReturn(e)),
      bus.subscribe('GameStateChanged', (e) => {
        if (e.current === 'DRONE_SORTIE_FPV') {
          this.banner.style.display = 'none';
          this.report.style.display = 'none';
        }
      }),
    );
    this.setCoolant(0);
  }

  /** 디버그·검증: 지금 화면 가운데 경고 문구. */
  get centerText(): string {
    return this.center.style.opacity === '1' ? this.lastCenterText : '';
  }

  get reportText(): string {
    return this.report.style.display === 'none' ? '' : this.lastReportText;
  }

  get bannerText(): string {
    return this.banner.style.display === 'none' ? '' : this.banner.textContent ?? '';
  }

  /** 매 프레임 (실제 dt): 잠깐 뜨는 문구의 남은 시간. */
  update(dt: number): void {
    if (this.centerTimer > 0) {
      this.centerTimer -= dt;
      if (this.centerTimer <= 0) this.center.style.opacity = '0';
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.style.opacity = '0';
    }
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.root.remove();
  }

  private setCoolant(n: number): void {
    this.coolant.textContent = `COOLANT ×${n}  [C]`;
    this.coolant.style.opacity = n > 0 ? '1' : '0.45';
  }

  private flashCenter(text: string, seconds: number): void {
    this.lastCenterText = text;
    this.center.textContent = text;
    this.center.style.opacity = '1';
    this.centerTimer = seconds;
  }

  private flashToast(text: string): void {
    this.toast.textContent = text;
    this.toast.style.opacity = '1';
    this.toastTimer = 2.2;
  }

  private onReturn(e: SortieReturnEvent): void {
    if (e.phase === 'started') {
      this.banner.style.display = '';
      this.banner.style.color = e.kind === 'normal' ? CYAN : HEAT;
      this.banner.textContent = e.kind === 'normal' ? 'DECONTAMINATION\n제염 중' : 'SIGNAL LOST\n신호 두절 · 강제 회수';
      this.banner.style.whiteSpace = 'pre';
      return;
    }
    if (e.phase === 'resolved') {
      const lines: string[] = [];
      const delivered = Object.entries(e.delivered ?? {}).filter(([, n]) => (n ?? 0) > 0);
      const lost = Object.entries(e.lost ?? {}).filter(([, n]) => (n ?? 0) > 0);
      if (e.kind === 'emergency') {
        this.banner.style.display = 'none';
        lines.push('BUNKER LINK RESTORED · 긴급 회수 리포트', '');
        lines.push('회수 (RECOVERED)');
        if (delivered.length === 0) lines.push('  없음');
        for (const [m, n] of delivered) lines.push(`  ${MATERIAL_LABELS[m] ?? m}  ${n}`);
        lines.push('손실 (LOST · 35%)');
        if (lost.length === 0) lines.push('  없음');
        for (const [m, n] of lost) lines.push(`  ${MATERIAL_LABELS[m] ?? m}  −${n}`);
        for (const p of e.partsRespawned ?? []) lines.push('', `PART SIGNAL RE-DETECTED · ${PART_LABELS[p] ?? p}`, '  원래 매장 좌표에서 신호 재감지 — 재발굴 가능');
        this.report.style.borderColor = HEAT;
      } else {
        lines.push('DECON COMPLETE · 회수함 이송 100%', '');
        if (delivered.length === 0) lines.push('  원자재 없음');
        for (const [m, n] of delivered) lines.push(`  ${MATERIAL_LABELS[m] ?? m}  ${n}`);
        for (const p of e.partsDelivered ?? []) lines.push(`  파츠 · ${PART_LABELS[p] ?? p}`);
        this.report.style.borderColor = CYAN;
      }
      this.lastReportText = lines.join('\n');
      this.report.textContent = this.lastReportText;
      this.report.style.display = '';
      return;
    }
    // completed: 벙커 화면으로 넘어가면 HUD 자체가 숨겨진다
    this.banner.style.display = 'none';
  }

  private div(style: Partial<CSSStyleDeclaration>, parent: HTMLElement = this.root): HTMLDivElement {
    const el = document.createElement('div');
    Object.assign(el.style, style);
    parent.appendChild(el);
    return el;
  }
}
```

## 수정 — `src/Rigs/Drone/Fpv/FpvEffectState.ts` (115줄)

```ts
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
  readonly overrides: FeedSequenceOverrides = { staticAmount: 0, blackout: 0, wash: 0, frost: 0, forcePulse: 0 };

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
```

## 수정 — `src/Rigs/Drone/Fpv/FpvPostProcess.ts` (190줄)

```ts
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { FpvEffectState } from './FpvEffectState.ts';

/**
 * FPV 카메라 피드 셰이더. OutputPass 다음(sRGB 최종 색)에 걸어 경고 주황이 팔레트 값 그대로 나오게 한다.
 * - 렌즈 비네팅 + 은은한 수평 스캔라인 + 미세 그레인
 * - uHeat(열기 구역) / uWarning(게이지 20% 이하): 테두리 주황 맥동 글로우 + 아지랑이 UV 사인파 변위
 * - Step 4: uStatic(긴급 회수 신호 두절 찢김·노이즈) · uBlackout(암전) · uWash(제염 세척) · uFrost(냉각제 청록 성에)
 */
const FpvFeedShader = {
  name: 'FpvFeedShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uHeatIntensity: { value: 0 },
    uWarningPulse: { value: 0 },
    uWarningAmount: { value: 0 },
    uVignette: { value: 0.4 },
    uScanlineOpacity: { value: 0.04 },
    uScanlineDensity: { value: 0.33 },
    uDistortion: { value: 0.006 },
    uHeatColor: { value: new THREE.Color() },
    uStatic: { value: 0 },
    uBlackout: { value: 0 },
    uWash: { value: 0 },
    uFrost: { value: 0 },
    uFrostColor: { value: new THREE.Color() },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uHeatIntensity;
    uniform float uWarningPulse;
    uniform float uWarningAmount;
    uniform float uVignette;
    uniform float uScanlineOpacity;
    uniform float uScanlineDensity;
    uniform float uDistortion;
    uniform vec3 uHeatColor;
    uniform float uStatic;
    uniform float uBlackout;
    uniform float uWash;
    uniform float uFrost;
    uniform vec3 uFrostColor;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec2 centered = vUv - 0.5;
      float aspect = uResolution.x / max(uResolution.y, 1.0);
      // 0(중앙) → 1(모서리)
      float radial = length(centered * vec2(aspect, 1.0)) / length(vec2(aspect, 1.0) * 0.5);
      float edge = smoothstep(0.35, 1.0, radial);
      float hot = max(uHeatIntensity, uWarningAmount);

      // 아지랑이 굴절: 위로 흐르는 두 겹 사인파, 테두리일수록 강하게
      float waveA = sin(vUv.y * 58.0 - uTime * 6.3) * sin(vUv.x * 21.0 + uTime * 1.9);
      float waveB = sin(vUv.y * 29.0 + vUv.x * 11.0 - uTime * 4.2);
      vec2 offset = vec2(waveA, waveB) * uDistortion * hot * (0.3 + 0.7 * edge);
      // 신호 두절: 가로 띠 단위로 화면이 찢기며 밀린다
      float band = floor(vUv.y * 64.0);
      float tear = hash(vec2(band, floor(uTime * 24.0))) - 0.5;
      offset.x += tear * 0.09 * uStatic * step(0.55, hash(vec2(band * 1.7, floor(uTime * 12.0))));
      vec3 color = texture2D(tDiffuse, vUv + offset).rgb;

      // 열기 상태에서 테두리 색수차 (값싼 렌즈 열변형 느낌)
      float ca = 0.0025 * hot * edge;
      color.r = mix(color.r, texture2D(tDiffuse, vUv + offset + centered * ca).r, hot);

      // 스캔라인 (밝기만 살짝 깎는다)
      float scan = 0.5 + 0.5 * sin(vUv.y * uResolution.y * uScanlineDensity * 3.14159265);
      float washKeep = 1.0 - uWash;
      color *= 1.0 - (uScanlineOpacity * washKeep + 0.5 * uStatic) * scan;

      // 미세 그레인 (경고 시 조금 늘어남, 제염 세척 때 걷힘)
      float grain = hash(vUv * uResolution + fract(uTime * 37.0)) - 0.5;
      color += grain * (0.018 + 0.03 * uWarningAmount) * washKeep;

      // 신호 두절 백색 노이즈
      float snow = hash(vUv * uResolution * 0.5 + fract(uTime * 53.0));
      color = mix(color, vec3(snow), clamp(uStatic * 0.6, 0.0, 0.85));

      // 렌즈 비네팅
      float vignette = smoothstep(1.15, 0.45, radial);
      color *= mix(1.0 - uVignette, 1.0, vignette);

      // 테두리 주황 맥동 글로우 (구역 열기는 고정, 게이지 경고는 맥동)
      float glow = edge * edge * (uHeatIntensity * 0.32 + uWarningAmount * (0.30 + 0.38 * uWarningPulse));
      color = mix(color, uHeatColor, clamp(glow, 0.0, 0.8));

      // 냉각제 성에: 테두리부터 얼어붙는 청록 결정 무늬
      if (uFrost > 0.0) {
        vec2 cell = vUv * vec2(aspect, 1.0) * 26.0;
        float crystal = abs(sin(cell.x * 1.7 + sin(cell.y * 2.3)) * cos(cell.y * 1.3 - cell.x * 0.7));
        float frostMask = smoothstep(0.2, 0.95, radial + crystal * 0.25) * uFrost;
        color = mix(color, uFrostColor, clamp(frostMask * 0.75, 0.0, 0.8));
        color += uFrostColor * 0.08 * uFrost;
      }

      // 제염 직후 맑아진 화면 (살짝 밝고 깨끗하게)
      color = mix(color, color * 1.06 + 0.015, uWash);
      color *= 1.0 - uBlackout;

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

export interface FpvPipelineOptions {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** 뷰모델 전용 장면·카메라: 깊이를 지운 뒤 위에 그려 양팔이 벽에 파묻히지 않게 한다. */
  readonly viewmodelScene: THREE.Scene;
  readonly viewmodelCamera: THREE.PerspectiveCamera;
  readonly config: DroneRigConfig;
  readonly effects: FpvEffectState;
}

/** EffectComposer 체인: 월드 → 뷰모델(깊이 클리어) → 톤 매핑 출력 → FPV 피드 셰이더. */
export class FpvPostProcess {
  readonly composer: EffectComposer;
  readonly feedPass: ShaderPass;

  private readonly effects: FpvEffectState;

  constructor(options: FpvPipelineOptions) {
    this.effects = options.effects;
    const fpv = options.config.fpv;
    this.composer = new EffectComposer(options.renderer);
    this.composer.addPass(new RenderPass(options.scene, options.camera));

    const viewmodelPass = new RenderPass(options.viewmodelScene, options.viewmodelCamera);
    viewmodelPass.clear = false;
    viewmodelPass.clearDepth = true;
    this.composer.addPass(viewmodelPass);

    this.composer.addPass(new OutputPass());

    this.feedPass = new ShaderPass(FpvFeedShader);
    const u = this.feedPass.uniforms;
    u.uVignette.value = fpv.vignetteStrength;
    u.uScanlineOpacity.value = fpv.scanlineOpacity;
    u.uScanlineDensity.value = fpv.scanlineDensity;
    u.uDistortion.value = fpv.heatDistortionAmplitude;
    (u.uHeatColor.value as THREE.Color).setStyle(VolcanicPaletteTokens.HeatDangerOrange.hex.min, THREE.NoColorSpace);
    (u.uFrostColor.value as THREE.Color).setStyle(VolcanicPaletteTokens.RestorationCyan.hex.min, THREE.NoColorSpace);
    this.composer.addPass(this.feedPass);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    (this.feedPass.uniforms.uResolution.value as THREE.Vector2).set(width * pixelRatio, height * pixelRatio);
  }

  render(dt: number, timeSec: number): void {
    const u = this.feedPass.uniforms;
    u.uTime.value = timeSec;
    u.uHeatIntensity.value = this.effects.heat;
    u.uWarningAmount.value = this.effects.warning;
    u.uWarningPulse.value = this.effects.pulse;
    const o = this.effects.overrides;
    u.uStatic.value = o.staticAmount;
    u.uBlackout.value = o.blackout;
    u.uWash.value = o.wash;
    u.uFrost.value = o.frost;
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
```

## 수정 — `src/Rigs/Shared/DesktopInput.ts` (98줄)

```ts
/**
 * PC 키보드·마우스 입력. 게임 로직을 직접 알지 못하고, 넘겨받은 콜백만 부른다.
 * - Pointer Lock API: 캔버스 클릭으로 잠그고, 잠긴 동안의 movementX/Y를 시선 입력으로 넘긴다.
 * - WASD / 방향키: 앞뒤·좌우 축(−1~1)으로 모아 넘긴다.
 */
export interface DesktopInputHandlers {
  onLook(movementX: number, movementY: number): void;
  onMove(forward: number, right: number): void;
  onPrimary?(event: MouseEvent): void;
  /** 주 버튼을 뗐을 때 (홀드 연타 종료). */
  onPrimaryRelease?(event: MouseEvent): void;
  /** Step 4: 보조 버튼(우클릭) — 파츠 스캐너. 잠금 중에만. */
  onSecondary?(event: MouseEvent): void;
  onKey?(event: KeyboardEvent): void;
  onPointerLockChange?(locked: boolean): void;
}

/** 브라우저가 첫 잠금 직후 보내는 비정상적으로 큰 이동값을 걸러내는 한계(픽셀). */
const MAX_POINTER_DELTA = 300;

export class DesktopInput {
  private readonly canvas: HTMLElement;
  private readonly handlers: DesktopInputHandlers;
  private readonly pressed = new Set<string>();
  private readonly listeners: Array<[EventTarget, string, EventListener]> = [];

  constructor(canvas: HTMLElement, handlers: DesktopInputHandlers) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.listen(document, 'mousemove', (e) => {
      const m = e as MouseEvent;
      if (!this.isLocked) return;
      if (Math.abs(m.movementX) > MAX_POINTER_DELTA || Math.abs(m.movementY) > MAX_POINTER_DELTA) return;
      this.handlers.onLook(m.movementX, m.movementY);
    });
    this.listen(canvas, 'mousedown', (e) => {
      const m = e as MouseEvent;
      if (m.button === 0 && this.isLocked) this.handlers.onPrimary?.(m);
      if (m.button === 2 && this.isLocked) this.handlers.onSecondary?.(m);
    });
    // 우클릭 메뉴가 조종을 가로막지 않게
    this.listen(canvas, 'contextmenu', (e) => e.preventDefault());
    this.listen(document, 'mouseup', (e) => {
      const m = e as MouseEvent;
      if (m.button === 0) this.handlers.onPrimaryRelease?.(m);
    });
    this.listen(document, 'pointerlockchange', () => {
      if (!this.isLocked) {
        this.pressed.clear();
        this.handlers.onPrimaryRelease?.(new MouseEvent('mouseup'));
      }
      this.emitMove();
      this.handlers.onPointerLockChange?.(this.isLocked);
    });
    this.listen(window, 'keydown', (e) => {
      const k = e as KeyboardEvent;
      if (k.repeat) return;
      this.pressed.add(k.code);
      this.emitMove();
      this.handlers.onKey?.(k);
    });
    this.listen(window, 'keyup', (e) => {
      this.pressed.delete((e as KeyboardEvent).code);
      this.emitMove();
    });
    this.listen(window, 'blur', () => {
      this.pressed.clear();
      this.emitMove();
    });
  }

  get isLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  requestLock(): void {
    if (!this.isLocked) void this.canvas.requestPointerLock();
  }

  releaseLock(): void {
    if (this.isLocked) document.exitPointerLock();
  }

  dispose(): void {
    for (const [target, type, listener] of this.listeners.splice(0)) target.removeEventListener(type, listener);
  }

  private emitMove(): void {
    const axis = (pos: string[], neg: string[]) =>
      (pos.some((c) => this.pressed.has(c)) ? 1 : 0) - (neg.some((c) => this.pressed.has(c)) ? 1 : 0);
    this.handlers.onMove(axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']), axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']));
  }

  private listen(target: EventTarget, type: string, listener: EventListener): void {
    target.addEventListener(type, listener);
    this.listeners.push([target, type, listener]);
  }
}
```

## 생성 — `src/World/ExteriorExpedition.ts` (161줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { Stage1HarvestKit } from '../Harvest/Stage1HarvestKit.ts';
import { ExteriorSortieDirector } from './ExteriorSortieDirector.ts';
import type { DirectorAudioSink } from './ExteriorSortieDirector.ts';
import { DroneGaugeSystem } from './Gauge/DroneGaugeSystem.ts';
import { ExosuitPartField } from './Parts/ExosuitPartField.ts';
import { SortieReturnController } from './Return/SortieReturnController.ts';
import type { ReturnAudioSink, ReturnDroneHandle, ReturnFeedOverrides } from './Return/SortieReturnController.ts';
import { PartScannerSystem } from './Scanner/PartScannerSystem.ts';
import type { ExteriorLayout } from './Terrain/ExteriorLayout.ts';
import { buildExteriorVolcanicWorld } from './Terrain/ExteriorVolcanicWorldBuilder.ts';
import type { ExteriorWorld } from './Terrain/ExteriorVolcanicWorldBuilder.ts';
import { ExteriorZoneTracker } from './Terrain/ExteriorZoneTracker.ts';

type RapierModule = typeof RAPIER;

/** 외부 탐사 효과음 (Stage1ChiselAudio가 모두 구현한다: 같은 140Hz 하이패스 통로). */
export type ExpeditionAudioSink = DirectorAudioSink & ReturnAudioSink & { playScannerPulse(): void };

/** 해치 착륙 패드 위 출격 위치 (센서 안이지만 한 번 멀어지기 전에는 귀환이 잠겨 있다). */
export const EXTERIOR_DRONE_SPAWN = Object.freeze({ position: { x: 0, y: 0, z: -0.6 }, yawRad: 0, pitchRad: -0.08 });
export const EXTERIOR_HATCH_POSITION: Vec3Like = Object.freeze({ x: 0, y: 0, z: 0 });

export interface ExteriorExpeditionOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly zonesConfig: ExteriorZonesConfig;
  readonly partsConfig: ExosuitPartsConfig;
  readonly layout: ExteriorLayout;
  readonly kit: Stage1HarvestKit;
  readonly crackStages: number;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly drone: ReturnDroneHandle;
  readonly overrides: ReturnFeedOverrides;
  /** 업그레이드 수식 결과 조회 (effectKey가 아니라 upgradeId). */
  readonly effectAt: (upgradeId: string) => number;
  readonly audio?: () => ExpeditionAudioSink | null;
  readonly onReturnedToBunker?: () => void;
  /** false면 메시 없이 물리·로직만 (Node 검증기). */
  readonly visuals?: boolean;
}

/** Step 4 외부 탐사 한 벌: 지형·파츠·게이지·구역·스캐너·귀환·지휘자. */
export interface ExteriorExpedition {
  readonly root: THREE.Group;
  readonly world: ExteriorWorld;
  readonly gauge: DroneGaugeSystem;
  readonly zones: ExteriorZoneTracker;
  readonly partField: ExosuitPartField;
  readonly scanner: PartScannerSystem;
  readonly returns: SortieReturnController;
  readonly director: ExteriorSortieDirector;
  update(simDt: number, realDt: number, timeSec: number, dronePosition: THREE.Vector3): void;
}

export function partFieldOrigins(config: ExosuitPartsConfig): Partial<Record<ExosuitPartId, Vec3Like>> {
  const out: Partial<Record<ExosuitPartId, Vec3Like>> = {};
  for (const p of config.parts) out[p.partId] = { x: p.spawnPosition[0], y: p.spawnPosition[1], z: p.spawnPosition[2] };
  return out;
}

export function buildExteriorExpedition(o: ExteriorExpeditionOptions): ExteriorExpedition {
  const root = new THREE.Group();
  root.name = 'ExteriorExpedition';
  const world = buildExteriorVolcanicWorld({ rapier: o.rapier, world: o.world, config: o.zonesConfig, layout: o.layout, visuals: o.visuals });
  root.add(world.root);

  const gauge = new DroneGaugeSystem(o.bus, o.zonesConfig.gaugeFormulaParams, o.effectAt('DroneBatteryMax'));
  const zones = new ExteriorZoneTracker(o.bus, o.zonesConfig);
  const partField = new ExosuitPartField({
    rapier: o.rapier,
    world: o.world,
    config: o.partsConfig,
    field: o.kit.field,
    crackStages: o.crackStages,
    groundHeightAt: world.groundHeightAt,
  });
  partField.syncWithProgress(o.parts);

  const scanner = new PartScannerSystem({
    bus: o.bus,
    config: o.zonesConfig.scanner,
    nodes: () => o.kit.field.all,
    radius: () => o.effectAt('PartScannerRange'),
    groundHeightAt: world.groundHeightAt,
    onPulseSound: () => o.audio?.()?.playScannerPulse(),
  });
  root.add(scanner.root);

  const setToolEnabled = (enabled: boolean) => o.kit.tool.setEnabled(enabled);
  const returns = new SortieReturnController({
    rapier: o.rapier,
    world: o.world,
    bus: o.bus,
    gsm: o.gsm,
    config: o.zonesConfig,
    gauge,
    recovery: { cargo: o.cargo, inventory: o.inventory, parts: o.parts },
    partField,
    drone: o.drone,
    overrides: o.overrides,
    clearLooseOres: () => o.kit.ores.clear(),
    setToolEnabled,
    audio: o.audio,
    onReturnedToBunker: () => o.onReturnedToBunker?.(),
  });
  root.add(returns.root);

  const director = new ExteriorSortieDirector({
    bus: o.bus,
    gsm: o.gsm,
    config: o.zonesConfig,
    gauge,
    zones,
    scanner,
    inventory: o.inventory,
    parts: o.parts,
    partField,
    overrides: o.overrides,
    coolingResist: () => o.effectAt('ThermalCooling'),
    maxGauge: () => o.effectAt('DroneBatteryMax'),
    setToolEnabled,
    respawnRegularNodes: () => o.kit.respawnRegularNodes(),
    audio: o.audio,
  });
  // 타격 1회마다 열 부하 +ActionHeatCostPerStrike
  o.kit.tool.onStrikeExecuted.subscribe(() => director.onStrike());

  zones.announce();
  gauge.announce();

  return {
    root,
    world,
    gauge,
    zones,
    partField,
    scanner,
    returns,
    director,
    update(simDt, realDt, timeSec, dronePosition) {
      world.update(timeSec);
      director.update(simDt, realDt, timeSec, dronePosition);
      returns.update(realDt, timeSec);
    },
  };
}
```

## 생성 — `src/World/ExteriorSortieDirector.ts` (148줄)

```ts
import type * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GAME_STATE_POLICIES, GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { ProcessedCurrencyType } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { DroneGaugeSystem } from './Gauge/DroneGaugeSystem.ts';
import type { ExosuitPartField } from './Parts/ExosuitPartField.ts';
import type { ReturnFeedOverrides } from './Return/SortieReturnController.ts';
import type { PartScannerSystem } from './Scanner/PartScannerSystem.ts';
import type { ExteriorZoneTracker } from './Terrain/ExteriorZoneTracker.ts';

export interface DirectorAudioSink {
  playLowGaugeBeep(): void;
  playCoolantHiss(): void;
}

export interface ExteriorSortieDirectorOptions {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly config: ExteriorZonesConfig;
  readonly gauge: DroneGaugeSystem;
  readonly zones: ExteriorZoneTracker;
  readonly scanner: PartScannerSystem;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly partField: ExosuitPartField;
  readonly overrides: ReturnFeedOverrides;
  /** 업그레이드 수식 ThermalCooling → CoolingResistFactor. */
  readonly coolingResist: () => number;
  /** 업그레이드 수식 DroneBatteryMax → MaxGauge. */
  readonly maxGauge: () => number;
  readonly setToolEnabled: (enabled: boolean) => void;
  /** 일반(파츠 아닌) 노드를 새 출격마다 되살린다. */
  readonly respawnRegularNodes: () => void;
  readonly audio?: () => DirectorAudioSink | null;
}

/**
 * 외부 출격 한 판의 흐름 지휘자.
 *  - 출격 시작(DRONE_SORTIE_FPV 진입): 게이지 가득·열 부하 0, 일반 노드 재생성, 파츠 필드를 수명 상태와 맞춤, 치즐 사용 허용
 *  - 출격 중(gaugeDrainActive 정책): 드론 z → 구역 → tickDrain(ZoneHeatMultiplier, CoolingResistFactor)
 *  - 경고(≤20%): 주기적 저전력 비프
 *  - 냉각제(C): CoolantCartridge 1개 소모 → applyCoolant, 1.0초 청록 성에
 *  - 스캐너(Q/우클릭)
 */
export class ExteriorSortieDirector {
  private readonly o: ExteriorSortieDirectorOptions;
  private readonly unsubscribers: Array<() => void> = [];
  private frostTimer = 0;
  private beepTimer = 0;

  constructor(options: ExteriorSortieDirectorOptions) {
    this.o = options;
    this.unsubscribers.push(
      options.bus.subscribe('GameStateChanged', (e) => {
        if (e.current === GameState.DRONE_SORTIE_FPV && e.previous === GameState.DRONE_LINK_TRANSITION) this.beginSortie();
        options.setToolEnabled(e.current === GameState.DRONE_SORTIE_FPV);
      }),
      options.bus.subscribe('UpgradeLevelChanged', (e) => {
        if (e.upgradeId === 'DroneBatteryMax') options.gauge.setMaxGauge(options.maxGauge());
      }),
    );
    options.setToolEnabled(options.gsm.current === GameState.DRONE_SORTIE_FPV);
  }

  /** 새 출격 준비. */
  beginSortie(): void {
    const o = this.o;
    o.gauge.setMaxGauge(o.maxGauge());
    o.gauge.resetToFull();
    o.respawnRegularNodes();
    o.partField.syncWithProgress(o.parts);
    o.scanner.reset();
    o.zones.announce();
    this.beepTimer = 0;
  }

  /** 치즐 타격 1회 (onStrikeExecuted). 출격 중에만 열 부하가 쌓인다. */
  onStrike(): void {
    if (this.o.gsm.current === GameState.DRONE_SORTIE_FPV) this.o.gauge.addActionHeat(this.o.config.gaugeFormulaParams.actionHeatCostPerStrike);
  }

  /** C 키: 냉각제 카트리지 사용. 카트리지가 없거나 게이지 가득이면 false. */
  useCoolant(): boolean {
    const o = this.o;
    if (o.gsm.current !== GameState.DRONE_SORTIE_FPV) return false;
    if (o.inventory.currency(ProcessedCurrencyType.CoolantCartridge) <= 0) return false;
    if (o.gauge.currentGauge >= o.gauge.maxGauge) return false;
    const before = o.gauge.currentGauge;
    const heatBefore = o.gauge.currentHeatLoad;
    if (!o.gauge.applyCoolant(o.config.gaugeFormulaParams.coolantRestoreRatio)) return false;
    o.inventory.trySpend([{ currency: ProcessedCurrencyType.CoolantCartridge, amount: 1 }]);
    this.frostTimer = o.config.returnSequence.coolantFrostDurationSec;
    o.audio?.()?.playCoolantHiss();
    o.bus.publish('CoolantUsed', {
      restoredGauge: o.gauge.currentGauge - before,
      clearedHeat: heatBefore - o.gauge.currentHeatLoad,
      cartridgesLeft: o.inventory.currency(ProcessedCurrencyType.CoolantCartridge),
    });
    return true;
  }

  /** Q / 우클릭: 스캔 파동. */
  scan(dronePosition: THREE.Vector3): boolean {
    if (this.o.gsm.current !== GameState.DRONE_SORTIE_FPV) return false;
    return this.o.scanner.trigger(dronePosition);
  }

  /**
   * 매 프레임. simDt = 시뮬레이션 시간 (히트스톱 동안 0 → 게이지도 멈춘다), realDt = 연출 시간.
   */
  update(simDt: number, realDt: number, timeSec: number, dronePosition: THREE.Vector3): void {
    const o = this.o;
    const zone = o.zones.update(dronePosition.z);
    if (GAME_STATE_POLICIES[o.gsm.current].gaugeDrainActive) {
      o.gauge.tickDrain(simDt, zone.zoneHeatMultiplier, o.coolingResist());
      if (o.gauge.isWarningState && !o.gauge.isDepleted) {
        this.beepTimer -= realDt;
        if (this.beepTimer <= 0) {
          o.audio?.()?.playLowGaugeBeep();
          this.beepTimer = o.config.returnSequence.lowGaugeBeepIntervalSec;
        }
      } else {
        this.beepTimer = 0;
      }
    }
    // 냉각제 성에: 1.0초 동안 테두리부터 얼었다가 녹는다
    if (this.frostTimer > 0) {
      this.frostTimer = Math.max(0, this.frostTimer - realDt);
      const u = this.frostTimer / o.config.returnSequence.coolantFrostDurationSec;
      o.overrides.frost = Math.sin(Math.PI * Math.min(1, u * 1.25)) * Math.min(1, u * 3);
    } else {
      o.overrides.frost = 0;
    }
    o.scanner.update(timeSec, dronePosition);
  }

  get frostRemaining(): number {
    return this.frostTimer;
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
  }
}
```

## 생성 — `src/World/Gauge/DroneGaugeSystem.ts` (168줄)

```ts
import type { GaugeChange, IGaugeSystem } from '../../Core/Contracts/IGaugeSystem.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { Signal } from '../../Core/Events/Signal.ts';
import { evaluateGaugeDrainPerSec } from '../../Core/Formulas/FormulaEvaluator.ts';
import {
  evaluateCoolantHeatClear,
  evaluateCoolantRestore,
  evaluateGaugeAfterDrain,
  evaluateHeatLoadAfterStrike,
  evaluateHeatLoadDecay,
  evaluateTotalDrainPerSec,
} from '../../Core/Formulas/GaugeFormulas.ts';
import type { GaugeFormulaParams } from '../../Data/Configs/ExteriorZonesConfig.ts';

/** 마지막 tickDrain의 수식 내역 (HUD·검증용). */
export interface GaugeDrainBreakdown {
  readonly zoneHeatMultiplier: number;
  readonly coolingResistFactor: number;
  readonly envDrainPerSec: number;
  readonly heatDrainPerSec: number;
  readonly totalDrainPerSec: number;
}

/**
 * 1단계 드론 배터리·과열 게이지 (IGaugeSystem).
 * 매 프레임 활성 구역의 ZoneHeatMultiplier와 열 부하로 원본 수식을 평가해 깎고,
 * 경고(20%) 진입·고갈(0) 순간에 신호와 EventBus 이벤트를 한 번씩 발행한다.
 * MaxGauge는 업그레이드 수식(DroneBatteryMax) 결과를 setMaxGauge로 받는다.
 */
export class DroneGaugeSystem implements IGaugeSystem {
  readonly onGaugeChanged = new Signal<GaugeChange>('GaugeChanged');
  readonly onWarningThresholdEntered = new Signal<void>('GaugeWarningThresholdEntered');
  readonly onGaugeDepleted = new Signal<void>('GaugeDepleted');

  private readonly bus: GameEventBus;
  private readonly p: GaugeFormulaParams;
  private max: number;
  private gauge: number;
  private heatLoad = 0;
  private warned = false;
  private depleted = false;
  private breakdown: GaugeDrainBreakdown = { zoneHeatMultiplier: 1, coolingResistFactor: 0, envDrainPerSec: 0, heatDrainPerSec: 0, totalDrainPerSec: 0 };

  constructor(bus: GameEventBus, params: GaugeFormulaParams, maxGauge: number) {
    this.bus = bus;
    this.p = params;
    this.max = maxGauge;
    this.gauge = maxGauge;
  }

  // ───────────── IGaugeSystem ─────────────

  get maxGauge(): number {
    return this.max;
  }

  get currentGauge(): number {
    return this.gauge;
  }

  get normalizedRatio(): number {
    return this.max > 0 ? this.gauge / this.max : 0;
  }

  get currentHeatLoad(): number {
    return this.heatLoad;
  }

  get isWarningState(): boolean {
    return this.normalizedRatio <= this.p.warningThresholdRatio;
  }

  get isDepleted(): boolean {
    return this.depleted;
  }

  get lastDrain(): GaugeDrainBreakdown {
    return this.breakdown;
  }

  resetToFull(): void {
    this.gauge = this.max;
    this.heatLoad = 0;
    this.warned = false;
    this.depleted = false;
    this.publish();
  }

  tickDrain(deltaTime: number, zoneHeatMultiplier: number, coolingResistFactor: number): void {
    if (deltaTime <= 0 || this.depleted) return;
    const p = this.p;
    // 자연 냉각 먼저, 그다음 열 부하를 반영한 총 소모
    this.heatLoad = evaluateHeatLoadDecay(this.heatLoad, p.heatDecayPerSec, deltaTime);
    const env = evaluateGaugeDrainPerSec(p.baseDrainPerSec, zoneHeatMultiplier, coolingResistFactor);
    const total = evaluateTotalDrainPerSec(env, this.heatLoad, p.baseDrainPerSec, p.heatToDrainMultiplier);
    this.breakdown = { zoneHeatMultiplier, coolingResistFactor, envDrainPerSec: env, heatDrainPerSec: total - env, totalDrainPerSec: total };
    this.setGauge(evaluateGaugeAfterDrain(this.gauge, total, deltaTime));
  }

  /** 치즐 타격 1회마다 (amount = actionHeatCostPerStrike). */
  addActionHeat(amount: number = this.p.actionHeatCostPerStrike): void {
    if (this.depleted) return;
    this.heatLoad = evaluateHeatLoadAfterStrike(this.heatLoad, amount);
    this.publish();
  }

  /**
   * 냉각제 카트리지 효과. restoreOrMitigation = 회복 비율 (기본 coolantRestoreRatio).
   * 게이지가 이미 가득이거나 고갈(강제 회수 중)이면 쓰지 않고 false.
   */
  applyCoolant(restoreOrMitigation: number = this.p.coolantRestoreRatio): boolean {
    if (this.depleted || this.gauge >= this.max) return false;
    const restored = evaluateCoolantRestore(this.gauge, this.max, restoreOrMitigation);
    this.heatLoad -= evaluateCoolantHeatClear(this.heatLoad, this.p.coolantHeatClearRatio);
    this.setGauge(this.gauge + restored);
    return true;
  }

  // ───────────── 추가 ─────────────

  /** 업그레이드로 최대치가 바뀌면 같은 비율을 유지한 채 늘린다. */
  setMaxGauge(maxGauge: number): void {
    if (!(maxGauge > 0)) throw new RangeError(`MaxGauge는 0보다 커야 합니다: ${maxGauge}`);
    const ratio = this.normalizedRatio;
    this.max = maxGauge;
    this.gauge = maxGauge * ratio;
    this.publish();
  }

  /** 디버그: 게이지를 직접 지정 (경고·고갈 신호는 수식 경로와 같이 발행). */
  debugSetGauge(value: number): void {
    this.setGauge(Math.max(0, Math.min(this.max, value)));
  }

  /** 현재 상태를 다시 발행 (HUD가 새로 구독했을 때). */
  announce(): void {
    this.publish();
  }

  private setGauge(value: number): void {
    this.gauge = value;
    const warning = this.isWarningState;
    if (warning && !this.warned) {
      this.warned = true;
      this.onWarningThresholdEntered.emit();
      this.bus.publish('GaugeWarningEntered', { ratio: this.normalizedRatio });
    } else if (!warning) {
      this.warned = false;
    }
    this.publish();
    if (this.gauge <= 0 && !this.depleted) {
      this.depleted = true;
      this.onGaugeDepleted.emit();
      this.bus.publish('GaugeDepleted', { heatLoad: this.heatLoad });
    }
  }

  private publish(): void {
    this.onGaugeChanged.emit({ current: this.gauge, max: this.max });
    this.bus.publish('GaugeState', {
      current: this.gauge,
      max: this.max,
      isWarning: this.isWarningState,
      isDepleted: this.gauge <= 0,
      heatLoadRatio: this.heatLoad / 100,
    });
  }
}
```

## 생성 — `src/World/Parts/ExosuitPartField.ts` (83줄)

```ts
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import type { BreakableNodeField } from '../../Harvest/Nodes/BreakableNodeField.ts';
import { PetrifiedPartNode } from './PetrifiedPartNode.ts';

type RapierModule = typeof RAPIER;

export interface ExosuitPartFieldOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly config: ExosuitPartsConfig;
  readonly field: BreakableNodeField;
  readonly crackStages: number;
  readonly groundHeightAt: (x: number, z: number) => number;
}

/**
 * 5개 석화 파츠 노드를 설정 좌표에 묻고, 파츠 수명 상태(PartProgressModel)와 맞춘다.
 *  - BuriedInField: 노드가 살아 있어야 한다 (파쇄됐는데 화물에 없으면 = 원석을 못 주웠거나 긴급 회수로 잃음 → 원래 좌표에 재스폰)
 *  - InDroneCargo: 노드는 파쇄된 채 (원석을 실었음)
 *  - 그 밖(벙커 회수 이후): 노드를 필드에서 뺀다
 * 파츠는 어떤 경우에도 영구 손실되지 않는다.
 */
export class ExosuitPartField {
  private readonly nodes = new Map<ExosuitPartId, PetrifiedPartNode>();

  constructor(options: ExosuitPartFieldOptions) {
    options.config.parts.forEach((placement, i) => {
      const [x, y, z] = placement.spawnPosition;
      const node = new PetrifiedPartNode({
        rapier: options.rapier,
        world: options.world,
        placement,
        shell: options.config.shell,
        crackStages: options.crackStages,
        groundY: y + options.groundHeightAt(x, z) - 0.04,
        seed: 31337 + i * 977,
      });
      options.field.adopt(node);
      this.nodes.set(placement.partId, node);
    });
  }

  get all(): readonly PetrifiedPartNode[] {
    return [...this.nodes.values()];
  }

  nodeFor(partId: ExosuitPartId): PetrifiedPartNode {
    const node = this.nodes.get(partId);
    if (!node) throw new Error(`파츠 노드가 없습니다: ${partId}`);
    return node;
  }

  /** 원래 spawnPosition에 다시 묻는다. */
  respawnPart(partId: ExosuitPartId): void {
    this.nodeFor(partId).respawn();
  }

  /**
   * 수명 상태와 필드를 맞춘다. 재스폰된 파츠 목록을 돌려준다.
   * 귀환(정상·긴급) 직후와 출격 시작 때 부른다.
   */
  syncWithProgress(parts: PartProgressModel): ExosuitPartId[] {
    const respawned: ExosuitPartId[] = [];
    for (const partId of ALL_EXOSUIT_PARTS) {
      const node = this.nodes.get(partId);
      if (!node) continue;
      const state = parts.stateOf(partId);
      if (state === PartLifecycleState.BuriedInField) {
        if (node.isShattered) {
          node.respawn();
          respawned.push(partId);
        }
      } else if (state !== PartLifecycleState.InDroneCargo) {
        node.retire();
      }
    }
    return respawned;
  }
}
```

## 생성 — `src/World/Parts/PetrifiedPartNode.ts` (135줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { ExosuitPartPlacement, PartShellConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { VolcanicNodeTypeConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { BreakableVolcanicNode } from '../../Harvest/Nodes/BreakableVolcanicNode.ts';
import { buildVerticalClue } from './VerticalClueFactory.ts';
import type { VerticalClue } from './VerticalClueFactory.ts';

type RapierModule = typeof RAPIER;

/** 코어 맥동 주기 (Hz). 파츠 신호 리듬. */
const CORE_PULSE_HZ = 0.8;

export interface PetrifiedPartNodeOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly placement: ExosuitPartPlacement;
  readonly shell: PartShellConfig;
  readonly crackStages: number;
  /** 지형 높이 (spawnPosition.y는 0 = 지표 기준). */
  readonly groundY: number;
  readonly seed: number;
}

/** 파츠 배치 설정 → 파괴 노드 종류 (내구도·요구 티어는 파츠 설정 그대로, 일반 원자재 드롭 없음). */
export function partShellNodeType(placement: ExosuitPartPlacement, shell: PartShellConfig): VolcanicNodeTypeConfig {
  return {
    nodeTypeId: `petrified_part_${placement.partId}`,
    displayName: `석화 파츠 · ${placement.displayName}`,
    heightMeters: shell.heightMeters,
    radiusMeters: shell.radiusMeters,
    maxDurability: placement.shellDurability,
    requiredToolTier: placement.requiredChiselTier,
    revealsCivilizationFloor: true,
    drops: [],
  };
}

/**
 * 석화 외골격 파츠 노드 (IBreakableNode). 어두운 용암 껍질 + 맥동하는 #00E5FF 코어 + 2.5~4m 수직 단서.
 * 파쇄하면 PetrifiedPart 원석(partId)이 튀어나오고, 긴급 회수로 화물을 잃으면 respawn()으로 원래 좌표에 다시 묻힌다.
 * 영구 손실은 없다 (소프트락 방지).
 */
export class PetrifiedPartNode extends BreakableVolcanicNode {
  readonly placement: ExosuitPartPlacement;
  readonly clue: VerticalClue;

  private readonly core: THREE.Mesh;
  private readonly coreMaterial: THREE.MeshStandardMaterial;
  private readonly veinMaterial: THREE.MeshStandardMaterial;
  private readonly coreLight: THREE.PointLight;
  private pulse = 0;

  constructor(options: PetrifiedPartNodeOptions) {
    const { placement, shell } = options;
    const [x, , z] = placement.spawnPosition;
    super({
      rapier: options.rapier,
      world: options.world,
      type: partShellNodeType(placement, shell),
      placement: { nodeId: `PART_${placement.partId}`, nodeTypeId: `petrified_part_${placement.partId}`, x, z, y: options.groundY, partId: placement.partId },
      crackStages: options.crackStages,
      seed: options.seed,
      shapeOverride: 'petrified',
    });
    this.placement = placement;
    const rng = createSeededRandom(options.seed ^ 0x5a17);
    const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;

    // 껍질 꼭대기를 뚫고 살짝 드러난 코어
    this.coreMaterial = new THREE.MeshStandardMaterial({ color: '#0A3A40', emissive: cyan, emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.4, flatShading: true });
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(shell.radiusMeters * 0.26, 1), this.coreMaterial);
    this.core.position.y = shell.heightMeters * 0.86;
    this.core.name = 'PartCore';
    this.decor.add(this.core);

    // 껍질 틈으로 새는 청록 이음새 (경선 방향 가는 조각)
    this.veinMaterial = new THREE.MeshStandardMaterial({ color: '#06262A', emissive: cyan, emissiveIntensity: 1.2, roughness: 0.4 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rng() * 0.5;
      const e = 0.35 + rng() * 0.6; // 고도각 (rad)
      const vein = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26 + rng() * 0.18, 0.012), this.veinMaterial);
      const r = shell.radiusMeters * Math.cos(e) * 0.99;
      vein.position.set(Math.cos(a) * r, shell.heightMeters * Math.sin(e) * 0.99, Math.sin(a) * r);
      // 경선 방향 접선으로 눕힌다 (아래 → 꼭대기)
      const tangent = new THREE.Vector3(-Math.sin(e) * Math.cos(a) * shell.radiusMeters, Math.cos(e) * shell.heightMeters, -Math.sin(e) * Math.sin(a) * shell.radiusMeters).normalize();
      vein.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
      this.decor.add(vein);
    }

    this.coreLight = new THREE.PointLight(cyan, 1.2, 4.5, 2);
    this.coreLight.position.y = shell.heightMeters + 0.25;
    this.decor.add(this.coreLight);

    this.clue = buildVerticalClue(options.rapier, options.world, placement.verticalClueType, shell, this.basePosition, rng);
    this.root.add(this.clue.root);
  }

  /** 지금 코어 맥동 값 (0~1). */
  get corePulse(): number {
    return this.pulse;
  }

  override update(dt: number, timeSec: number): void {
    super.update(dt, timeSec);
    this.pulse = 0.5 + 0.5 * Math.sin(timeSec * Math.PI * 2 * CORE_PULSE_HZ);
    this.coreMaterial.emissiveIntensity = 1.1 + 1.4 * this.pulse;
    this.veinMaterial.emissiveIntensity = 0.7 + 1.0 * this.pulse;
    this.coreLight.intensity = 0.6 + 1.2 * this.pulse;
    this.clue.update(timeSec);
  }

  /** 원래 spawnPosition에 다시 묻는다 (긴급 회수·미회수 파츠 원석). */
  override respawn(): void {
    super.respawn();
    this.clue.setActive(true);
  }

  /** 이미 벙커로 회수된 파츠: 필드에서 빼 둔다 (파괴 연출·드롭 없음). */
  retire(): void {
    if (!this.isShattered) this.shatter();
  }

  protected override shatter(): void {
    super.shatter();
    this.clue.setActive(false);
  }

  override dispose(world: RAPIER.World): void {
    this.clue.dispose(world);
    super.dispose(world);
  }
}
```

## 생성 — `src/World/Parts/VerticalClueFactory.ts` (280줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import { VerticalClueType } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { PartShellConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

type RapierModule = typeof RAPIER;

/**
 * 석화 파츠 위 2.5~4.0m 수직 단서. 0.8m 드론 눈높이에서도 재 둔덕 너머로 보이도록 세로로 솟는다.
 * 높이 = lerp(clueHeightMin, clueHeightMax, 종류별 비율).
 */
const CLUE_HEIGHT_FRACTION: Readonly<Record<VerticalClueType, number>> = {
  ProtrudingPipeWithSteam: 0.2,
  BuriedVehicleChassis: 0.07,
  SubstationAntennaWithLight: 0.73,
  ThermalLightBeam: 1,
  ThermalLightBeamAndSteam: 1,
};

export function evaluateClueHeight(type: VerticalClueType, shell: PartShellConfig): number {
  return THREE.MathUtils.lerp(shell.clueHeightMinMeters, shell.clueHeightMaxMeters, CLUE_HEIGHT_FRACTION[type]);
}

export interface VerticalClue {
  readonly type: VerticalClueType;
  readonly root: THREE.Group;
  /** 단서 꼭대기 높이 (노드 바닥 기준, m). */
  readonly heightMeters: number;
  /** 단서의 물리 기둥 (드론이 통과하지 않게). 빛기둥·증기만 있는 단서는 없음. */
  readonly colliders: readonly RAPIER.Collider[];
  update(timeSec: number): void;
  setActive(active: boolean): void;
  dispose(world: RAPIER.World): void;
}

interface ClueBuild {
  readonly height: number;
  readonly root: THREE.Group;
  readonly timed: THREE.ShaderMaterial[];
  readonly blinkers: Array<{ mesh: THREE.Mesh; hz: number }>;
  /** 물리 기둥: 노드 기준 국소 좌표 (반높이·반지름·중심). */
  readonly pillars: Array<{ halfHeight: number; radius: number; x: number; y: number; z: number; tiltX: number; tiltZ: number }>;
}

/** 단서 종류 → 메시·물리 기둥. 단서는 파츠 껍질에서 offset만큼 비껴 세워 치즐 조준선을 가리지 않는다. */
export function buildVerticalClue(
  rapier: RapierModule,
  world: RAPIER.World,
  type: VerticalClueType,
  shell: PartShellConfig,
  origin: THREE.Vector3,
  rng: RandomSource,
): VerticalClue {
  const height = evaluateClueHeight(type, shell);
  const offset = shell.radiusMeters + 0.45;
  const build: ClueBuild = { height, root: new THREE.Group(), timed: [], blinkers: [], pillars: [] };
  build.root.name = `VerticalClue_${type}`;
  const side = rng() < 0.5 ? -1 : 1;
  const ox = side * offset;
  switch (type) {
    case VerticalClueType.ProtrudingPipeWithSteam:
      addPipe(build, ox, 0, height, 0.13, 0.12);
      addSteamColumn(build, ox + Math.sin(0.12) * height * 0.02, height, height + 1.8, 0.18);
      break;
    case VerticalClueType.BuriedVehicleChassis:
      addChassis(build, ox, height);
      break;
    case VerticalClueType.SubstationAntennaWithLight:
      addAntenna(build, ox, height);
      break;
    case VerticalClueType.ThermalLightBeam:
      addLightBeam(build, 0, height, VolcanicPaletteTokens.HeatDangerOrange.hex.min, 0.32);
      addLightBeam(build, 0, height * 0.7, VolcanicPaletteTokens.RestorationCyan.hex.min, 0.12);
      break;
    case VerticalClueType.ThermalLightBeamAndSteam:
      addLightBeam(build, 0, height, VolcanicPaletteTokens.RestorationCyan.hex.min, 0.3);
      addLightBeam(build, 0, height * 0.8, VolcanicPaletteTokens.HeatDangerOrange.hex.min, 0.14);
      addSteamColumn(build, ox * 0.8, shell.heightMeters, height, 0.32);
      addSteamColumn(build, -ox * 0.8, shell.heightMeters, height * 0.85, 0.26);
      break;
  }

  const colliders: RAPIER.Collider[] = [];
  const q = new THREE.Quaternion();
  for (const p of build.pillars) {
    q.setFromEuler(new THREE.Euler(p.tiltX, 0, p.tiltZ));
    const desc = rapier.ColliderDesc.cylinder(p.halfHeight, p.radius)
      .setTranslation(origin.x + p.x, origin.y + p.y, origin.z + p.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCollisionGroups(GROUPS_WORLD)
      .setSolverGroups(GROUPS_WORLD);
    colliders.push(world.createCollider(desc));
  }

  return {
    type,
    root: build.root,
    heightMeters: height,
    colliders,
    update(timeSec: number): void {
      for (const m of build.timed) m.uniforms.uTime.value = timeSec;
      for (const b of build.blinkers) {
        const on = Math.sin(timeSec * Math.PI * 2 * b.hz) > 0;
        (b.mesh.material as THREE.MeshBasicMaterial).opacity = on ? 1 : 0.15;
      }
    },
    setActive(active: boolean): void {
      build.root.visible = active;
      for (const c of colliders) c.setEnabled(active);
    },
    dispose(w: RAPIER.World): void {
      for (const c of colliders) w.removeCollider(c, false);
      build.root.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
    },
  };
}

const rust = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: '#5E4A3C', roughness: 0.75, metalness: 0.55 });
const steel = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: '#6E737B', roughness: 0.5, metalness: 0.7 });

/** 재 속에서 비스듬히 솟은 녹슨 배관 + 끝의 플랜지. */
function addPipe(b: ClueBuild, x: number, z: number, height: number, radius: number, tilt: number): void {
  const len = height / Math.cos(tilt);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 14, 1, true), rust());
  (pipe.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  pipe.position.set(x - Math.sin(tilt) * len * 0.5, height * 0.5, z);
  pipe.rotation.z = tilt;
  b.root.add(pipe);
  const flange = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.15, radius * 0.25, 6, 16).rotateX(Math.PI / 2), rust());
  flange.position.set(x - Math.sin(tilt) * len, height, z);
  flange.rotation.z = tilt;
  b.root.add(flange);
  // 재에 묻힌 밑동 둔덕
  const mound = new THREE.Mesh(new THREE.ConeGeometry(radius * 3.2, 0.25, 14), new THREE.MeshStandardMaterial({ color: '#BEB9AF', roughness: 1 }));
  mound.position.set(x, 0.1, z);
  b.root.add(mound);
  b.pillars.push({ halfHeight: len * 0.5, radius, x: x - Math.sin(tilt) * len * 0.5, y: height * 0.5, z, tiltX: 0, tiltZ: tilt });
}

/** 반쯤 묻혀 앞부분이 하늘로 들린 차량 섀시 (사다리꼴 프레임 + 바퀴 축). */
function addChassis(b: ClueBuild, x: number, height: number): void {
  const group = new THREE.Group();
  const tilt = 0.32;
  const len = height / Math.cos(tilt);
  const frameMat = rust();
  for (const side of [-0.42, 0.42]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, len, 0.18), frameMat);
    rail.position.set(side, len / 2, 0);
    group.add(rail);
  }
  for (let i = 1; i <= 4; i++) {
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 0.12), frameMat);
    cross.position.set(0, (len * i) / 4.4, 0);
    group.add(cross);
  }
  const tireMat = new THREE.MeshStandardMaterial({ color: '#1F1E1C', roughness: 0.95 });
  for (const side of [-0.62, 0.62]) {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.12, 8, 18).rotateY(Math.PI / 2), tireMat);
    tire.position.set(side, len * 0.82, 0.05);
    group.add(tire);
  }
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.22), steel());
  bumper.position.set(0, len, 0);
  group.add(bumper);
  group.position.set(x, -0.05, 0);
  group.rotation.x = -tilt;
  b.root.add(group);
  b.pillars.push({ halfHeight: len * 0.5, radius: 0.55, x, y: height * 0.5, z: -Math.sin(tilt) * len * 0.5, tiltX: -tilt, tiltZ: 0 });
}

/** 변전소 안테나 마스트 + 가로대 + 청록 점멸등. */
function addAntenna(b: ClueBuild, x: number, height: number): void {
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.06, height, 8), steel());
  mast.position.set(x, height / 2, 0);
  b.root.add(mast);
  for (const [y, w] of [[0.55, 0.9], [0.78, 0.6]] as const) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 0.04), steel());
    bar.position.set(x, height * y, 0);
    bar.rotation.z = 0.18;
    b.root.add(bar);
  }
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 8, 0, Math.PI * 2, 0, Math.PI / 3), steel());
  dish.position.set(x + 0.12, height * 0.66, 0);
  dish.rotation.z = -1.2;
  b.root.add(dish);
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 12, 8),
    new THREE.MeshBasicMaterial({ color: VolcanicPaletteTokens.RestorationCyan.hex.min, transparent: true, toneMapped: false }),
  );
  lamp.position.set(x, height + 0.06, 0);
  b.root.add(lamp);
  b.blinkers.push({ mesh: lamp, hz: 1.6 });
  b.pillars.push({ halfHeight: height / 2, radius: 0.07, x, y: height / 2, z: 0 , tiltX: 0, tiltZ: 0 });
}

/** 위로 갈수록 옅어지는 가산 혼합 빛기둥 (껍질 틈에서 새는 열·코어 빛). */
function addLightBeam(b: ClueBuild, x: number, height: number, hex: string, radius: number): void {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(hex) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float fade = pow(1.0 - vUv.y, 1.4);
        float ripple = 0.8 + 0.2 * sin(vUv.y * 22.0 - uTime * 5.0);
        float edge = 0.55 + 0.45 * sin(vUv.x * 6.2831 * 3.0 + uTime * 1.3);
        gl_FragColor = vec4(uColor * 1.6, fade * ripple * edge * 0.55);
      }`,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.7, radius, height, 20, 1, true).translate(0, height / 2, 0), material);
  beam.position.x = x;
  beam.renderOrder = 2;
  b.root.add(beam);
  b.timed.push(material);
}

/** 하얀 증기 기둥: 셰이더로 순환하는 입자 (CPU 갱신 없음). */
function addSteamColumn(b: ClueBuild, x: number, baseY: number, topY: number, spread: number): void {
  const count = 26;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = (Math.sin(i * 12.9898) * 0.5) * spread;
    seeds[i * 4 + 1] = (Math.cos(i * 78.233) * 0.5) * spread;
    seeds[i * 4 + 2] = (i / count + Math.sin(i * 3.7) * 0.1 + 1) % 1;
    seeds[i * 4 + 3] = 0.7 + ((i * 37) % 10) / 20;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, (baseY + topY) / 2, 0), topY);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uBase: { value: baseY }, uTop: { value: topY }, uX: { value: x } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uBase;
      uniform float uTop;
      uniform float uX;
      varying float vAlpha;
      void main() {
        float t = fract(uTime * 0.22 * aSeed.w + aSeed.z);
        float widen = 1.0 + t * 2.2;
        vec3 p = vec3(uX + aSeed.x * widen + sin(uTime * 0.9 + aSeed.z * 9.0) * 0.12 * t, mix(uBase, uTop, t), aSeed.y * widen);
        vAlpha = smoothstep(0.0, 0.12, t) * (1.0 - t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (140.0 + 260.0 * t) / max(0.3, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.05, d) * vAlpha * 0.5;
        gl_FragColor = vec4(vec3(0.95, 0.95, 0.93), a);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'SteamColumn';
  points.renderOrder = 3;
  b.root.add(points);
  b.timed.push(material);
}
```

## 수정 — `src/World/README.md` (18줄)

```md
# World

Step 4: 외부 화산 3개 서브존 화이트박스 + 수직 랜드마크·발굴 단서 + 게이지 리스크-리턴 루프.

| 폴더 / 파일 | 역할 |
| --- | --- |
| `Terrain/ExteriorLayout.ts` | 설정 → 순수 데이터 배치 (지형 높이식, 경계벽, 1-B 도로·펜스·가로등, 1-C 용암 균열, 노드 분포 시드 배치) |
| `Terrain/ExteriorVolcanicWorldBuilder.ts` | Rapier 트라이메시 지면·벽·소품 충돌체 + 화이트박스 메시, 18m 안테나 유도등(#FF4D1A, 1.2Hz), 22m 송전탑, 칼데라 연기 |
| `Terrain/ExteriorZoneTracker.ts` | 드론 z → 구역 판정, 바뀔 때만 `ZoneHeatChanged` 발행 |
| `Gauge/DroneGaugeSystem.ts` | `IGaugeSystem` 구현: SORTIE에서만 소모, Env = Base×Heat/(1+CR), 타격 열 부하, 냉각제, 20% 경고 |
| `Parts/*` | 석화 파츠 노드(청록 코어 맥동, 티어 잠금), 2.5~4.0m 수직 단서, 5개 파츠 필드 |
| `Scanner/PartScannerSystem.ts` | Q/우클릭 청록 파동(1.1초 28m), 핑 3.5초, 쿨다운 |
| `Return/SortieReturnController.ts` | 해치 센서(r 1.6) 정상 귀환 1.5초 제염 / 게이지 0 긴급 회수 1.2초 신호 두절 + 2.5초 리포트 |
| `ExteriorSortieDirector.ts` | 출격 시작·도구 잠금·타격 열·냉각제·저전력 비프·스캔 연결 |
| `ExteriorExpedition.ts` | 위 모듈 조립 (main.ts와 검증기가 같은 조립을 씀) |

모든 수치는 `Data/Configs/exterior_zones.config.json`, `exosuit_parts.config.json`, `stage1.balance.json`에서 읽는다.
검증: `npm run verify` (Step 4 자동 검증 7개), 브라우저 디버그 키는 `Debug/Step4ExteriorHarness.ts` 참고.
```

## 생성 — `src/World/Return/SortieReturnController.ts` (357줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { GROUPS_TRIGGER } from '../../Core/Physics/CollisionGroups.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { resolveEmergencyReturn, resolveNormalReturn } from '../../Data/Models/SortieRecovery.ts';
import type { RecoveryContext, RecoveryReport } from '../../Data/Models/SortieRecovery.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { DroneGaugeSystem } from '../Gauge/DroneGaugeSystem.ts';
import type { ExosuitPartField } from '../Parts/ExosuitPartField.ts';

type RapierModule = typeof RAPIER;

/** 귀환 연출이 덮어쓰는 FPV 피드 값 (FpvEffectState.overrides와 같은 모양). */
export interface ReturnFeedOverrides {
  staticAmount: number;
  blackout: number;
  wash: number;
  frost: number;
  forcePulse: number;
}

export interface ReturnDroneHandle {
  readonly physicsCollider: RAPIER.Collider | null;
  readonly interpolatedPosition: THREE.Vector3;
  readonly cameraRig: { sequenceOffsetY: number };
}

export interface ReturnAudioSink {
  playDeconSpray(duration: number): void;
  playSignalLoss(duration: number): void;
}

export interface SortieReturnOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly config: ExteriorZonesConfig;
  readonly gauge: DroneGaugeSystem;
  readonly recovery: RecoveryContext;
  readonly partField: ExosuitPartField;
  readonly drone: ReturnDroneHandle;
  readonly overrides: ReturnFeedOverrides;
  /** 아직 날고 있는(미수거) 원석을 모두 치운다. */
  readonly clearLooseOres: () => void;
  /** 치즐 사용 가능 여부 (출격 중에만). */
  readonly setToolEnabled: (enabled: boolean) => void;
  readonly audio?: () => ReturnAudioSink | null;
  /** BUNKER_FPS로 돌아간 뒤 (포인터 잠금 해제 등). */
  readonly onReturnedToBunker?: (report: RecoveryReport) => void;
}

export type ReturnPhase = 'idle' | 'normalDecon' | 'emergencyStatic' | 'emergencyReport';

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * 출격 귀환 컨트롤러.
 *  - 정상 귀환: 게이지 > 0으로 해치(0,0,0) 반경 1.6m Rapier 센서에 들어오면 DRONE_RETURN_NORMAL.
 *    1.5초 제염(드론 하강·좌우 노즐 에어 분사·FPV 재/열기 노이즈 세척) → 원자재·파츠 100% 회수함 이송 → ResetToFull → BUNKER_FPS.
 *  - 긴급 강제 회수: OnGaugeDepleted → DRONE_RETURN_EMERGENCY. 1.2초 신호 두절(경고 맥동 1.0·스캔라인 왜곡·통신 두절음·암전)
 *    → 원자재마다 lost = floor(count × 0.35) 손실, 나머지만 회수함 → 화물 속 파츠는 BuriedInField로 돌아가 원래 좌표에 즉시 재스폰
 *    → 2.5초 다이제틱 복구 리포트 → BUNKER_FPS.
 *  어떤 경우에도 파츠는 영구 손실되지 않는다 (소프트락 방지).
 */
export class SortieReturnController {
  readonly root = new THREE.Group();
  readonly sensor: RAPIER.Collider;

  private readonly o: SortieReturnOptions;
  private readonly sprayMaterial: THREE.ShaderMaterial;
  private readonly padMaterial: THREE.MeshStandardMaterial;
  private phaseName: ReturnPhase = 'idle';
  private phaseTime = 0;
  private armed = false;
  private lastReport: RecoveryReport | null = null;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(options: SortieReturnOptions) {
    this.o = options;
    const R = options.rapier;
    const seq = options.config.returnSequence;
    // 해치 센서: 반경 1.6m 원기둥 (드론 캡슐 높이를 덮도록 1.2m 반높이)
    this.sensor = options.world.createCollider(
      R.ColliderDesc.cylinder(1.2, seq.hatchTriggerRadiusMeters)
        .setTranslation(0, 1.0, 0)
        .setSensor(true)
        .setActiveCollisionTypes(R.ActiveCollisionTypes.DEFAULT | R.ActiveCollisionTypes.KINEMATIC_FIXED)
        .setCollisionGroups(GROUPS_TRIGGER)
        .setSolverGroups(GROUPS_TRIGGER),
    );

    this.root.name = 'BunkerHatchReturnPad';
    const pad = buildLandingPad(seq.hatchTriggerRadiusMeters);
    this.padMaterial = pad.glow;
    this.root.add(pad.group);
    const spray = buildNozzleSpray(seq.hatchTriggerRadiusMeters);
    this.sprayMaterial = spray.material;
    this.root.add(spray.group);

    this.unsubscribers.push(
      options.gauge.onGaugeDepleted.subscribe(() => {
        if (options.gsm.current === GameState.DRONE_SORTIE_FPV) this.beginEmergency();
      }),
      options.bus.subscribe('GameStateChanged', (e) => {
        // 출격 시작: 해치 위에서 출발하므로 한 번 멀어질 때까지 센서를 잠근다
        if (e.current === GameState.DRONE_SORTIE_FPV) this.armed = false;
      }),
    );
  }

  get phase(): ReturnPhase {
    return this.phaseName;
  }

  get isArmed(): boolean {
    return this.armed;
  }

  get report(): RecoveryReport | null {
    return this.lastReport;
  }

  /**
   * 드론 캡슐이 해치 센서 안에 있는가 (Rapier 교차 판정).
   * Rapier의 교차 쌍은 world.step()에서만 갱신되므로, 순간이동 직후 남은 이전 접촉을 막으려고
   * 드론의 현재 위치가 센서 반경(+여유) 안인지도 함께 확인한다.
   */
  droneInsideSensor(): boolean {
    const collider = this.o.drone.physicsCollider;
    if (!collider || !collider.isEnabled()) return false;
    // 충돌체 위치도 스텝 때 동기화되므로 리그의 현재 위치(순간이동 즉시 반영)를 쓴다
    const t = this.o.drone.interpolatedPosition;
    const c = this.sensor.translation();
    const seq = this.o.config.returnSequence;
    const reach = seq.hatchTriggerRadiusMeters + seq.sensorPositionMarginMeters;
    if (Math.hypot(t.x - c.x, t.z - c.z) > reach) return false;
    return this.o.world.intersectionPair(this.sensor, collider);
  }

  /** 매 렌더 프레임 (실제 시간 dt). */
  update(dt: number, timeSec: number): void {
    const { gsm, config } = this.o;
    const seq = config.returnSequence;
    this.padMaterial.emissiveIntensity = 0.8 + 0.6 * (0.5 + 0.5 * Math.sin(timeSec * 3.2));
    this.sprayMaterial.uniforms.uTime.value = timeSec;

    if (this.phaseName === 'idle') {
      if (gsm.current !== GameState.DRONE_SORTIE_FPV) return;
      const p = this.o.drone.interpolatedPosition;
      if (!this.armed) {
        // 무장된 프레임에는 판정하지 않는다 (다음 물리 스텝의 교차 결과부터 사용)
        if (Math.hypot(p.x, p.z) > seq.hatchRearmDistanceMeters) this.armed = true;
        return;
      }
      if (this.armed && this.o.gauge.currentGauge > 0 && this.droneInsideSensor()) this.beginNormal();
      return;
    }

    this.phaseTime += dt;
    const ov = this.o.overrides;
    switch (this.phaseName) {
      case 'normalDecon': {
        const u = Math.min(1, this.phaseTime / seq.normalDeconDurationSec);
        this.o.drone.cameraRig.sequenceOffsetY = -seq.deconDescentMeters * smoothstep(0, 1, u);
        ov.wash = smoothstep(0.12, 0.85, u);
        this.sprayMaterial.uniforms.uActive.value = smoothstep(0.02, 0.12, u) * (1 - smoothstep(0.85, 1, u));
        if (u >= 1) this.finishNormal();
        break;
      }
      case 'emergencyStatic': {
        const u = Math.min(1, this.phaseTime / seq.emergencyStaticDurationSec);
        ov.forcePulse = 1;
        ov.staticAmount = 0.35 + 0.65 * u;
        ov.blackout = smoothstep(0.65, 1, u);
        if (u >= 1) this.resolveEmergency();
        break;
      }
      case 'emergencyReport': {
        const u = Math.min(1, this.phaseTime / seq.recoveryReportDurationSec);
        ov.staticAmount = 0.12 * (1 - u);
        ov.blackout = 0.82;
        ov.forcePulse = 0;
        if (u >= 1) this.finishEmergency();
        break;
      }
    }
  }

  /** 정상 귀환 시작 (센서 진입). */
  beginNormal(): boolean {
    if (!this.o.gsm.requestTransition(GameState.DRONE_RETURN_NORMAL, 'hatch sensor')) return false;
    this.enter('normalDecon');
    this.o.audio?.()?.playDeconSpray(this.o.config.returnSequence.normalDeconDurationSec);
    this.o.bus.publish('SortieReturn', { kind: 'normal', phase: 'started' });
    return true;
  }

  /** 긴급 강제 회수 시작 (게이지 고갈). */
  beginEmergency(): boolean {
    if (!this.o.gsm.requestTransition(GameState.DRONE_RETURN_EMERGENCY, 'gauge depleted')) return false;
    this.enter('emergencyStatic');
    this.o.audio?.()?.playSignalLoss(this.o.config.returnSequence.emergencyStaticDurationSec);
    this.o.bus.publish('SortieReturn', { kind: 'emergency', phase: 'started' });
    return true;
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.o.world.removeCollider(this.sensor, false);
    this.root.removeFromParent();
  }

  private enter(phase: ReturnPhase): void {
    this.phaseName = phase;
    this.phaseTime = 0;
    this.o.setToolEnabled(false);
  }

  private finishNormal(): void {
    this.o.clearLooseOres();
    const report = resolveNormalReturn(this.o.recovery);
    // 미수거 파츠 원석(화물에 못 실은 것)은 원래 좌표에 다시 묻는다
    this.o.partField.syncWithProgress(this.o.recovery.parts);
    this.o.gauge.resetToFull();
    this.publishResolved(report);
    this.toBunker(report);
  }

  private resolveEmergency(): void {
    this.o.clearLooseOres();
    const report = resolveEmergencyReturn(this.o.recovery, this.o.config.gaugeFormulaParams.emergencyCargoLossRatio);
    // 화물 속 파츠는 BuriedInField로 돌아갔다 → 원래 spawnPosition에 즉시 재스폰
    this.o.partField.syncWithProgress(this.o.recovery.parts);
    this.lastReport = report;
    this.publishResolved(report);
    this.phaseName = 'emergencyReport';
    this.phaseTime = 0;
  }

  private finishEmergency(): void {
    this.toBunker(this.lastReport!);
  }

  private publishResolved(report: RecoveryReport): void {
    this.lastReport = report;
    this.o.bus.publish('SortieReturn', {
      kind: report.kind,
      phase: 'resolved',
      delivered: report.delivered,
      lost: report.lost,
      partsDelivered: report.partsDelivered,
      partsRespawned: report.partsRespawned.map((r) => r.partId),
    });
  }

  private toBunker(report: RecoveryReport): void {
    const ov = this.o.overrides;
    ov.wash = ov.staticAmount = ov.blackout = ov.forcePulse = 0;
    this.o.drone.cameraRig.sequenceOffsetY = 0;
    this.sprayMaterial.uniforms.uActive.value = 0;
    this.phaseName = 'idle';
    this.o.gsm.requestTransition(GameState.BUNKER_FPS, `${report.kind} return complete`);
    this.o.bus.publish('SortieReturn', { kind: report.kind, phase: 'completed' });
    this.o.onReturnedToBunker?.(report);
  }
}

/** 해치 착륙 패드: 슬레이트 원판 + 청록 발광 테 + 안쪽을 가리키는 쉐브론 4개. */
function buildLandingPad(radius: number): { group: THREE.Group; glow: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;
  const slate = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.5, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  const glow = new THREE.MeshStandardMaterial({ color: '#04343A', emissive: cyan, emissiveIntensity: 1, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -4 });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.25, 40).rotateX(-Math.PI / 2), slate);
  disc.position.y = 0.012;
  group.add(disc);
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.08, radius, 64).rotateX(-Math.PI / 2), glow);
  ring.position.y = 0.016;
  group.add(ring);
  const inner = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.38, 32).rotateX(-Math.PI / 2), glow);
  inner.position.y = 0.016;
  group.add(inner);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 3).rotateX(Math.PI / 2).rotateY(-a - Math.PI / 2), glow);
    chevron.scale.y = 0.06;
    chevron.position.set(Math.cos(a) * radius * 0.7, 0.018, Math.sin(a) * radius * 0.7);
    group.add(chevron);
  }
  // 좌우 제염 노즐 기둥
  const steel = new THREE.MeshStandardMaterial({ color: '#5C6168', roughness: 0.45, metalness: 0.8 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.1, 10), steel);
    post.position.set(side * (radius + 0.25), 0.55, 0);
    group.add(post);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.22, 10).rotateZ((side * Math.PI) / 2), steel);
    head.position.set(side * (radius + 0.12), 0.95, 0);
    group.add(head);
  }
  return { group, glow };
}

/** 좌우 노즐에서 중앙으로 뿜는 하얀 에어 분사 (셰이더 입자, uActive로 켜고 끈다). */
function buildNozzleSpray(radius: number): { group: THREE.Group; material: THREE.ShaderMaterial } {
  const count = 90;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = i % 2 === 0 ? -1 : 1;
    seeds[i * 4 + 1] = Math.sin(i * 12.9898) * 0.5 + 0.5;
    seeds[i * 4 + 2] = (i * 0.618) % 1;
    seeds[i * 4 + 3] = Math.cos(i * 78.233) * 0.5 + 0.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), radius + 2);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uActive: { value: 0 }, uReach: { value: radius + 0.12 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uActive;
      uniform float uReach;
      varying float vAlpha;
      void main() {
        float t = fract(uTime * 2.4 + aSeed.z);
        float side = aSeed.x;
        // 노즐(±uReach, 0.95) → 중앙으로 퍼지며 분사
        vec3 p = vec3(side * uReach * (1.0 - t * 0.95), 0.95 - t * 0.35 + (aSeed.y - 0.5) * t * 0.5, (aSeed.w - 0.5) * t * 0.9);
        vAlpha = uActive * smoothstep(0.0, 0.1, t) * (1.0 - t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (60.0 + 220.0 * t) / max(0.2, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(0.97, 0.98, 1.0), smoothstep(0.5, 0.05, d) * vAlpha * 0.55);
      }`,
  });
  const group = new THREE.Group();
  group.name = 'DeconNozzleSpray';
  const points = new THREE.Points(geo, material);
  points.renderOrder = 6;
  group.add(points);
  return { group, material };
}
```

## 생성 — `src/World/Scanner/PartScannerSystem.ts` (326줄)

```ts
import * as THREE from 'three';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { ScannerConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { RawMaterialType } from '../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { BreakableVolcanicNode } from '../../Harvest/Nodes/BreakableVolcanicNode.ts';

/** 스캔으로 잡히는 신호 종류. */
export type ScanSignalKind = 'part' | 'magma';

export interface ScanPing {
  readonly nodeId: string;
  readonly kind: ScanSignalKind;
  /** 스캔 원점에서의 수평 거리 (m). 링이 이 거리에 닿는 순간 핑이 켜진다. */
  readonly distanceAtScan: number;
  /** 핑이 켜진 시각 (초, 링 도달). */
  readonly revealAtSec: number;
  /** 핑이 꺼지는 시각. */
  readonly expireAtSec: number;
  /** 지금 화면에 보이는 거리 글자 ("PART SIGNAL 18m"). */
  label: string;
}

export interface PartScannerOptions {
  readonly bus: GameEventBus;
  readonly config: ScannerConfig;
  /** 스캔 대상 후보 (파괴 노드 전체). */
  readonly nodes: () => readonly BreakableVolcanicNode[];
  /** 업그레이드 수식(PartScannerRange)으로 계산한 현재 반경. */
  readonly radius: () => number;
  readonly groundHeightAt: (x: number, z: number) => number;
  /** 스캔 소리 (선택). */
  readonly onPulseSound?: () => void;
}

/** 링 반경 이징: 빠르게 퍼지고 끝에서 느려진다 (easeOutCubic). */
export function evaluateScanRingRadius(elapsedSec: number, durationSec: number, radius: number): number {
  const t = Math.min(1, Math.max(0, elapsedSec / durationSec));
  return radius * (1 - (1 - t) ** 3);
}

/** 링이 거리 d에 닿는 시각 (evaluateScanRingRadius의 역함수). */
export function evaluateScanRevealDelay(distance: number, durationSec: number, radius: number): number {
  const u = Math.min(1, Math.max(0, distance / radius));
  return durationSec * (1 - Math.cbrt(1 - u));
}

/** 이 노드가 스캐너 신호를 내는가: 미회수 석화 파츠, 또는 마그마 결정 드롭 노드. */
export function scanSignalOf(node: BreakableVolcanicNode): ScanSignalKind | null {
  if (node.isShattered) return null;
  if (node.partId) return 'part';
  if (node.type.drops.some((d) => d.materialType === RawMaterialType.MagmaCrystal)) return 'magma';
  return null;
}

/**
 * 파츠 스캐너 (Q / 우클릭). 드론 발밑에서 청록 #00E5FF 지면 링이 ScanRadius까지 1.1초간 퍼지고,
 * 링이 닿은 미회수 파츠·마그마 결정 위에 수직 홀로그램 핑 + 거리 글자를 3.5초간 띄운다.
 * 재사용 대기 cooldownSec.
 */
export class PartScannerSystem {
  readonly root = new THREE.Group();

  private readonly o: PartScannerOptions;
  private readonly ring: THREE.Mesh;
  private readonly wall: THREE.Mesh;
  private readonly ringMaterial: THREE.ShaderMaterial;
  private readonly pingPool: PingVisual[] = [];
  private readonly pings: ScanPing[] = [];
  private readonly origin = new THREE.Vector3();
  private readonly scratch = new THREE.Vector3();
  private startedAt = -Infinity;
  private pulseRadius = 0;
  private cooldownUntil = -Infinity;
  private now = 0;

  constructor(options: PartScannerOptions) {
    this.o = options;
    this.root.name = 'PartScanner';
    this.ringMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(VolcanicPaletteTokens.RestorationCyan.hex.min) },
        uFade: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uFade;
        varying vec2 vUv;
        void main() {
          // vUv.y: 링 안쪽(0) → 바깥(1) 또는 벽 아래(0) → 위(1)
          float a = pow(vUv.y, 3.0) * uFade;
          gl_FragColor = vec4(uColor * 1.4, a);
        }`,
    });
    this.ringMaterial.toneMapped = false;
    // 단위 반경 1의 링: 바깥 테 0.86~1.0, 스케일로 반경을 정한다
    const ringGeo = new THREE.RingGeometry(0.86, 1, 96, 1).rotateX(-Math.PI / 2);
    // RingGeometry uv.y는 평면 투영이라 안→밖 값으로 다시 쓴다
    const rp = ringGeo.attributes.position as THREE.BufferAttribute;
    const ruv = ringGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < rp.count; i++) ruv.setY(i, (Math.hypot(rp.getX(i), rp.getZ(i)) - 0.86) / 0.14);
    this.ring = new THREE.Mesh(ringGeo, this.ringMaterial);
    this.ring.renderOrder = 4;
    const wallGeo = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true).translate(0, 0.5, 0);
    // 벽 uv.y는 아래 0 → 위 1이라 위가 밝다: 아래가 밝도록 뒤집는다
    const wuv = wallGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < wuv.count; i++) wuv.setY(i, 1 - wuv.getY(i));
    this.wall = new THREE.Mesh(wallGeo, this.ringMaterial);
    this.wall.renderOrder = 4;
    this.ring.visible = this.wall.visible = false;
    this.root.add(this.ring, this.wall);
  }

  get isPulsing(): boolean {
    return this.now - this.startedAt < this.o.config.pulseExpandDurationSec;
  }

  get currentRingRadius(): number {
    return this.isPulsing ? evaluateScanRingRadius(this.now - this.startedAt, this.o.config.pulseExpandDurationSec, this.pulseRadius) : 0;
  }

  get cooldownRemaining(): number {
    return Math.max(0, this.cooldownUntil - this.now);
  }

  /** 켜져 있거나 곧 켜질 핑. */
  get activePings(): readonly ScanPing[] {
    return this.pings;
  }

  /** 지금 보이는 핑만 (링이 이미 닿았고 아직 3.5초가 안 지난 것). */
  visiblePings(): ScanPing[] {
    return this.pings.filter((p) => this.now >= p.revealAtSec && this.now < p.expireAtSec);
  }

  /**
   * 스캔 발동. 쿨다운 중이면 false.
   * 반경 안 신호를 모두 찾아, 링이 닿는 시각에 핑이 켜지도록 예약한다.
   */
  trigger(dronePosition: THREE.Vector3): boolean {
    if (this.now < this.cooldownUntil) return false;
    const cfg = this.o.config;
    const radius = this.o.radius();
    this.pulseRadius = radius;
    this.startedAt = this.now;
    this.cooldownUntil = this.now + cfg.cooldownSec;
    this.origin.set(dronePosition.x, this.o.groundHeightAt(dronePosition.x, dronePosition.z), dronePosition.z);

    this.pings.length = 0;
    for (const node of this.o.nodes()) {
      const kind = scanSignalOf(node);
      if (!kind) continue;
      const d = Math.hypot(node.basePosition.x - this.origin.x, node.basePosition.z - this.origin.z);
      if (d > radius) continue;
      const reveal = this.now + evaluateScanRevealDelay(d, cfg.pulseExpandDurationSec, radius);
      this.pings.push({ nodeId: node.nodeId, kind, distanceAtScan: d, revealAtSec: reveal, expireAtSec: reveal + cfg.pingHighlightDurationSec, label: '' });
    }
    this.o.onPulseSound?.();
    this.o.bus.publish('ScannerPulse', {
      originX: this.origin.x,
      originZ: this.origin.z,
      radiusMeters: radius,
      signalCount: this.pings.length,
    });
    return true;
  }

  /** 매 프레임. dronePosition은 거리 글자 갱신용. */
  update(timeSec: number, dronePosition: THREE.Vector3): void {
    this.now = timeSec;
    const cfg = this.o.config;
    const elapsed = timeSec - this.startedAt;
    const pulsing = elapsed >= 0 && elapsed < cfg.pulseExpandDurationSec + 0.35;
    this.ring.visible = this.wall.visible = pulsing;
    if (pulsing) {
      const r = Math.max(0.01, evaluateScanRingRadius(elapsed, cfg.pulseExpandDurationSec, this.pulseRadius));
      const fade = 1 - Math.max(0, elapsed - cfg.pulseExpandDurationSec * 0.7) / (cfg.pulseExpandDurationSec * 0.3 + 0.35);
      this.ringMaterial.uniforms.uFade.value = Math.max(0, fade);
      this.ring.position.set(this.origin.x, this.origin.y + 0.14, this.origin.z);
      this.ring.scale.set(r, 1, r);
      this.wall.position.set(this.origin.x, this.origin.y + 0.02, this.origin.z);
      this.wall.scale.set(r, 0.5, r);
    }

    // 만료된 핑 정리
    for (let i = this.pings.length - 1; i >= 0; i--) if (timeSec >= this.pings[i].expireAtSec) this.pings.splice(i, 1);

    // 핑 시각물: 보이는 핑마다 풀에서 하나
    const visible = this.visiblePings();
    const byId = new Map(this.o.nodes().map((n) => [n.nodeId, n]));
    visible.forEach((ping, i) => {
      const node = byId.get(ping.nodeId);
      if (!node || node.isShattered) {
        ping.label = '';
        return;
      }
      const visual = this.pingPool[i] ?? this.createPingVisual();
      const d = Math.hypot(node.basePosition.x - dronePosition.x, node.basePosition.z - dronePosition.z);
      ping.label = `${ping.kind === 'part' ? 'PART SIGNAL' : 'MAGMA CRYSTAL'} ${Math.round(d)}m`;
      const age = timeSec - ping.revealAtSec;
      const fade = Math.min(1, age / 0.15) * Math.min(1, (ping.expireAtSec - timeSec) / 0.5);
      visual.show(node.centroid(this.scratch), node.type.heightMeters, ping.kind, ping.label, fade, timeSec);
    });
    for (let i = visible.length; i < this.pingPool.length; i++) this.pingPool[i].hide();
  }

  /** 대기 시간·핑을 모두 지운다 (귀환·새 출격). */
  reset(): void {
    this.pings.length = 0;
    this.startedAt = -Infinity;
    this.cooldownUntil = -Infinity;
    this.ring.visible = this.wall.visible = false;
    for (const p of this.pingPool) p.hide();
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
    });
  }

  private createPingVisual(): PingVisual {
    const visual = new PingVisual();
    this.root.add(visual.group);
    this.pingPool.push(visual);
    return visual;
  }
}

/** 수직 홀로그램 핑 기둥 + 거리 글자 스프라이트 (화면 고정 크기). */
class PingVisual {
  readonly group = new THREE.Group();
  private readonly beamMaterial: THREE.ShaderMaterial;
  private readonly label: THREE.Sprite;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly texture: THREE.CanvasTexture | null;
  private lastText = '';

  constructor() {
    this.beamMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color() }, uFade: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uFade;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float bands = 0.65 + 0.35 * step(0.5, fract(vUv.y * 18.0 - uTime * 2.5));
          float a = (1.0 - vUv.y) * bands * uFade * 0.7;
          gl_FragColor = vec4(uColor * 1.5, a);
        }`,
    });
    this.beamMaterial.toneMapped = false;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 6, 12, 1, true).translate(0, 3, 0), this.beamMaterial);
    beam.renderOrder = 5;
    this.group.add(beam);

    this.canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    if (this.canvas) {
      this.canvas.width = 512;
      this.canvas.height = 96;
    }
    this.texture = this.canvas ? new THREE.CanvasTexture(this.canvas) : null;
    if (this.texture) this.texture.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.texture, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false }),
    );
    this.label.scale.set(0.16, 0.03, 1);
    this.label.center.set(0.5, 0);
    this.label.renderOrder = 20;
    this.group.add(this.label);
    this.group.visible = false;
  }

  show(centroid: THREE.Vector3, nodeHeight: number, kind: ScanSignalKind, text: string, fade: number, timeSec: number): void {
    const hex = kind === 'part' ? VolcanicPaletteTokens.RestorationCyan.hex.min : VolcanicPaletteTokens.HeatDangerOrange.hex.min;
    this.group.visible = true;
    this.group.position.set(centroid.x, centroid.y - nodeHeight * 0.5, centroid.z);
    (this.beamMaterial.uniforms.uColor.value as THREE.Color).set(hex);
    this.beamMaterial.uniforms.uFade.value = fade;
    this.beamMaterial.uniforms.uTime.value = timeSec;
    this.label.position.y = 6.2;
    this.label.material.opacity = fade;
    if (text !== this.lastText) this.drawLabel(text, hex);
  }

  hide(): void {
    this.group.visible = false;
  }

  private drawLabel(text: string, hex: string): void {
    this.lastText = text;
    const ctx = this.canvas?.getContext('2d');
    if (!ctx || !this.canvas || !this.texture) return;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.fillStyle = 'rgba(4, 14, 18, 0.62)';
    ctx.fillRect(0, 10, this.canvas.width, 76);
    ctx.strokeStyle = hex;
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 12, this.canvas.width - 4, 72);
    ctx.font = '600 44px "Consolas", "Menlo", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = hex;
    ctx.fillText(text, this.canvas.width / 2, 50);
    this.texture.needsUpdate = true;
  }
}
```

## 생성 — `src/World/Terrain/ExteriorLayout.ts` (345줄)

```ts
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZoneConfig, ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import type { VolcanicNodesConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import { findNodeType } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { NodePlacement } from '../../Harvest/Nodes/BreakableVolcanicNode.ts';

/**
 * 외부 화산 지형의 순수 배치 정의 (three·Rapier 없음).
 * 물리(하이트필드·콜라이더)와 화면(메시)이 같은 함수·같은 목록을 써서 서로 어긋나지 않는다.
 * 좌표: 벙커 해치 = 원점, 개척 방향 = −Z (수평 전진만, 수직 굴착 없음).
 */

/** 랜드마크 송전탑의 바닥 x (중앙 개척로에서 비켜 선다). */
export const PYLON_OFFSET_X = 14;

/** 지형 격자 간격 (m). 기복 파장(9m)보다 충분히 촘촘하다. */
export const TERRAIN_CELL_METERS = 1;

export interface TerrainGrid {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly cols: number;
  readonly rows: number;
}

export function terrainGrid(config: ExteriorZonesConfig): TerrainGrid {
  const maxHalf = Math.max(...config.zones.map((z) => z.halfWidthMeters));
  const half = Math.ceil(maxHalf + 4);
  const minZ = Math.floor(config.terrain.backWallZ - 3);
  const maxZ = Math.ceil(config.terrain.rearBoundaryZ + 3);
  return {
    minX: -half,
    maxX: half,
    minZ,
    maxZ,
    cols: Math.round((2 * half) / TERRAIN_CELL_METERS) + 1,
    rows: Math.round((maxZ - minZ) / TERRAIN_CELL_METERS) + 1,
  };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * 지표 미세 기복 높이 (m). 두 겹 사인 → [−1, 1] → ×(maxRelief/2), 해치 주변은 평탄.
 * 최고-최저 차 ≤ maxReliefMeters (0.12) ≤ Step 2 카메라 댐핑 한계 0.14m.
 */
export function evaluateGroundHeight(config: ExteriorZonesConfig, x: number, z: number): number {
  const t = config.terrain;
  const k = (Math.PI * 2) / t.reliefWavelengthMeters;
  const n = Math.sin(x * k * 0.83 + 1.3) * Math.cos(z * k * 0.61 - 0.4) * 0.6 + Math.sin((x * 0.37 + z) * k * 1.71 + 2.1) * 0.4;
  const flat = smoothstep(t.hatchFlatRadiusMeters, t.hatchFlatRadiusMeters + 3, Math.hypot(x, z));
  return n * (t.maxReliefMeters / 2) * flat;
}

/** 격자 꼭짓점 높이 (열 우선: index = row + col × rows, Rapier heightfield 규약). */
export function buildHeightSamples(config: ExteriorZonesConfig, grid: TerrainGrid): Float32Array {
  const out = new Float32Array(grid.rows * grid.cols);
  for (let c = 0; c < grid.cols; c++) {
    const x = grid.minX + c * TERRAIN_CELL_METERS;
    for (let r = 0; r < grid.rows; r++) {
      const z = grid.minZ + r * TERRAIN_CELL_METERS;
      out[r + c * grid.rows] = evaluateGroundHeight(config, x, z);
    }
  }
  return out;
}

// ───────────── 경계 (재 능선·현무암 벽) ─────────────

export interface WallSegment {
  readonly id: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly halfX: number;
  readonly halfZ: number;
  readonly height: number;
  readonly kind: 'ashRidge' | 'basalt';
}

/**
 * 구역마다 폭이 달라지는 양옆 경계 + 구역 사이 단차 연결 벽 + 뒤(−165m)·앞(벙커 뒤) 막음벽.
 * 벽은 구역 폭 바로 바깥에 세운다 (|x| > halfWidth).
 */
export function buildBoundaryWalls(config: ExteriorZonesConfig): WallSegment[] {
  const t = config.terrain;
  const thick = 1.5;
  const walls: WallSegment[] = [];
  const zones = config.zones;
  zones.forEach((zone, i) => {
    const z0 = i === 0 ? t.rearBoundaryZ : -zone.zRangeMeters[0];
    const z1 = i === zones.length - 1 ? t.backWallZ : -zone.zRangeMeters[1];
    const cz = (z0 + z1) / 2;
    const hz = Math.abs(z0 - z1) / 2;
    const kind = i === zones.length - 1 ? 'basalt' : 'ashRidge';
    for (const side of [-1, 1]) {
      walls.push({ id: `${zone.zoneId}_${side < 0 ? 'W' : 'E'}`, centerX: side * (zone.halfWidthMeters + thick), centerZ: cz, halfX: thick, halfZ: hz + thick, height: t.ridgeHeightMeters, kind });
    }
    // 다음 구역이 더 넓으면 그 경계에서 옆으로 이어 막는다
    const next = zones[i + 1];
    if (next && next.halfWidthMeters > zone.halfWidthMeters) {
      const span = next.halfWidthMeters - zone.halfWidthMeters;
      for (const side of [-1, 1]) {
        walls.push({
          id: `${zone.zoneId}_to_${next.zoneId}_${side < 0 ? 'W' : 'E'}`,
          centerX: side * (zone.halfWidthMeters + span / 2 + thick),
          centerZ: z1 - thick,
          halfX: span / 2 + thick,
          halfZ: thick,
          height: t.ridgeHeightMeters,
          kind: 'ashRidge',
        });
      }
    }
  });
  const widest = Math.max(...zones.map((z) => z.halfWidthMeters));
  const firstHalf = zones[0].halfWidthMeters;
  walls.push({ id: 'BackWall', centerX: 0, centerZ: t.backWallZ - thick, halfX: widest + 2 * thick, halfZ: thick, height: t.ridgeHeightMeters * 1.6, kind: 'basalt' });
  walls.push({ id: 'RearWall', centerX: 0, centerZ: t.rearBoundaryZ + thick, halfX: firstHalf + 2 * thick, halfZ: thick, height: t.ridgeHeightMeters, kind: 'ashRidge' });
  return walls;
}

// ───────────── 1-B 매몰 도로·변전 울타리·쓰러진 가로등 ─────────────

/** 바닥에 놓인 상자 장애물 (y = 밑면). 콜라이더와 메시가 같은 값을 쓴다. */
export interface PropBox {
  readonly id: string;
  readonly kind: 'fencePanel' | 'fencePost' | 'lampPole' | 'lampHead' | 'roadSlab';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly halfX: number;
  readonly halfY: number;
  readonly halfZ: number;
  readonly yawRad: number;
  /** 기울기 (X축 회전, rad). 반쯤 넘어진 울타리. */
  readonly tiltRad: number;
  /** 물리 콜라이더 여부 (도로 노면 조각은 장식). */
  readonly solid: boolean;
}

/** 2차선 도로 조각 (재 둔덕 사이로 드러난 부분만). 노란 중앙선 조각 포함. */
export interface RoadSegment {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly width: number;
  readonly yawRad: number;
  /** 중앙선 조각 시작·끝 비율 [0..1] 목록. */
  readonly lineDashes: ReadonlyArray<readonly [number, number]>;
}

/** 1-C 용암 균열 띠. */
export interface LavaStrip {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly width: number;
  readonly yawRad: number;
  readonly phase: number;
}

/** 1-A 이미 드러난 구 문명 바닥 조각 (#2B2F36). */
export interface FloorReveal {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface ExteriorLayout {
  readonly grid: TerrainGrid;
  readonly walls: readonly WallSegment[];
  readonly roads: readonly RoadSegment[];
  readonly props: readonly PropBox[];
  readonly lavaStrips: readonly LavaStrip[];
  readonly floorReveals: readonly FloorReveal[];
  readonly nodes: readonly NodePlacement[];
}

interface Blocker {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

function zoneBounds(zone: ExteriorZoneConfig): { zNear: number; zFar: number } {
  return { zNear: -zone.zRangeMeters[0], zFar: -zone.zRangeMeters[1] };
}

/** 1-B 도로·울타리·가로등 배치 (구역 설정에서 위치를 계산). */
function buildRoadAndSubstation(zone: ExteriorZoneConfig, rng: RandomSource): { roads: RoadSegment[]; props: PropBox[] } {
  const { zNear, zFar } = zoneBounds(zone);
  const roads: RoadSegment[] = [];
  const props: PropBox[] = [];
  // 도로: 구역 중간을 비스듬히 가로지르고, 재 둔덕에 끊겨 3토막만 드러난다
  const roadZ = zNear + (zFar - zNear) * 0.42;
  const roadYaw = 0.22;
  const span = zone.halfWidthMeters * 2;
  const pieces = 3;
  for (let i = 0; i < pieces; i++) {
    const u = (i + 0.5) / pieces - 0.5;
    const len = (span / pieces) * (0.62 + rng() * 0.2);
    const along = u * span;
    roads.push({
      id: `Road_${i}`,
      x: Math.cos(roadYaw) * along,
      z: roadZ - Math.sin(roadYaw) * along,
      length: len,
      width: 7.2,
      yawRad: roadYaw,
      lineDashes: [[0.05, 0.22], [0.36, 0.5], [0.66, 0.78]].filter(() => rng() > 0.2) as Array<[number, number]>,
    });
  }
  // 기울어진 변전 울타리: 도로 너머 동쪽 (x > 0), 기둥 + 철망 패널
  const fenceZ0 = zNear + (zFar - zNear) * 0.62;
  const fenceX = zone.halfWidthMeters * 0.38;
  const fenceCount = 7;
  for (let i = 0; i < fenceCount; i++) {
    const z = fenceZ0 - i * 2.6;
    const tilt = 0.18 + rng() * 0.28;
    props.push({ id: `FencePost_${i}`, kind: 'fencePost', x: fenceX, y: 0, z, halfX: 0.06, halfY: 1.1, halfZ: 0.06, yawRad: 0, tiltRad: tilt, solid: true });
    if (i < fenceCount - 1 && rng() > 0.15) {
      props.push({ id: `FencePanel_${i}`, kind: 'fencePanel', x: fenceX, y: 0, z: z - 1.3, halfX: 0.03, halfY: 0.95, halfZ: 1.25, yawRad: 0, tiltRad: tilt, solid: true });
    }
  }
  // 쓰러진 가로등: 도로 옆에 눕혀져 반쯤 묻힘
  const lamps = [
    { x: -zone.halfWidthMeters * 0.55, z: roadZ + 4.2, yaw: 1.2 },
    { x: zone.halfWidthMeters * 0.7, z: roadZ - 7.5, yaw: -0.5 },
    { x: -zone.halfWidthMeters * 0.25, z: roadZ - 12, yaw: 2.4 },
  ];
  lamps.forEach((l, i) => {
    props.push({ id: `LampPole_${i}`, kind: 'lampPole', x: l.x, y: 0, z: l.z, halfX: 0.09, halfY: 0.09, halfZ: 3.4, yawRad: l.yaw, tiltRad: 0, solid: true });
    const hx = l.x + Math.sin(l.yaw) * 3.4;
    const hz = l.z + Math.cos(l.yaw) * 3.4;
    props.push({ id: `LampHead_${i}`, kind: 'lampHead', x: hx, y: 0, z: hz, halfX: 0.22, halfY: 0.12, halfZ: 0.45, yawRad: l.yaw, tiltRad: 0, solid: true });
  });
  return { roads, props };
}

function buildLavaStrips(zone: ExteriorZoneConfig, laneHalf: number, rng: RandomSource): LavaStrip[] {
  const { zNear, zFar } = zoneBounds(zone);
  const strips: LavaStrip[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const z = zNear + ((i + 0.5) / count) * (zFar - zNear) + (rng() - 0.5) * 3;
    const side = i % 2 === 0 ? -1 : 1;
    const len = 6 + rng() * 9;
    // 중앙 개척로는 가로지르지 않게 한쪽에만
    const x = side * (laneHalf + 1.5 + len * 0.5 * 0.8 + rng() * (zone.halfWidthMeters - laneHalf - len * 0.5 - 4));
    strips.push({ id: `Lava_${i}`, x, z, length: len, width: 0.35 + rng() * 0.45, yawRad: (rng() - 0.5) * 1.2 + Math.PI / 2, phase: rng() * 10 });
  }
  return strips;
}

/**
 * 구역별 노드 분포 → 배치 (시드 고정). 거절 표본 추출:
 * 중앙 개척로·해치 평탄부·파츠 주변·도로 소품·다른 노드와 겹치지 않게.
 */
function scatterNodes(
  config: ExteriorZonesConfig,
  nodes: VolcanicNodesConfig,
  blockers: Blocker[],
  rng: RandomSource,
): NodePlacement[] {
  const t = config.terrain;
  const out: NodePlacement[] = [];
  const placed: Blocker[] = [];
  for (const zone of config.zones) {
    const { zNear, zFar } = zoneBounds(zone);
    for (const [typeId, count] of Object.entries(zone.nodeDistribution)) {
      const type = findNodeType(nodes, typeId);
      for (let n = 0; n < count; n++) {
        let ok = false;
        for (let attempt = 0; attempt < 400 && !ok; attempt++) {
          const x = (rng() * 2 - 1) * (zone.halfWidthMeters - t.zoneEdgeMarginMeters - type.radiusMeters);
          const z = zNear - t.zoneEdgeMarginMeters * 0.5 - rng() * (zNear - zFar - t.zoneEdgeMarginMeters);
          if (Math.abs(x) < t.clearLaneHalfWidthMeters + type.radiusMeters) continue;
          if (Math.hypot(x, z) < t.hatchFlatRadiusMeters + 2 + type.radiusMeters) continue;
          if (blockers.some((b) => Math.hypot(b.x - x, b.z - z) < b.r + type.radiusMeters)) continue;
          if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + type.radiusMeters + t.nodeMinSpacingMeters * 0.5)) continue;
          const id = `${zone.zoneId}_${typeId}_${n}`;
          out.push({ nodeId: id, nodeTypeId: typeId, x, z, y: evaluateGroundHeight(config, x, z) - 0.03, yawRad: rng() * Math.PI * 2 });
          placed.push({ x, z, r: type.radiusMeters + t.nodeMinSpacingMeters * 0.5 });
          ok = true;
        }
        if (!ok) throw new Error(`노드 배치 실패: ${zone.zoneId} ${typeId} #${n} (구역이 너무 좁거나 개수가 많습니다)`);
      }
    }
  }
  return out;
}

/** 외부 화산 전체 배치. 같은 시드면 언제나 같은 결과 (물리·화면·검증이 공유). */
export function buildExteriorLayout(
  config: ExteriorZonesConfig,
  parts: ExosuitPartsConfig,
  nodes: VolcanicNodesConfig,
  seed = 4242,
): ExteriorLayout {
  const rng = createSeededRandom(seed);
  const grid = terrainGrid(config);
  const walls = buildBoundaryWalls(config);
  const roads: RoadSegment[] = [];
  const props: PropBox[] = [];
  const lavaStrips: LavaStrip[] = [];
  const floorReveals: FloorReveal[] = [];
  const blockers: Blocker[] = [];
  const laneHalf = config.terrain.clearLaneHalfWidthMeters;

  config.zones.forEach((zone, i) => {
    // 구역 순서로 성격이 정해진다: 1번째 외곽(문명 바닥 조각), 2번째 매몰 도로·변전, 3번째 이후 용암 균열
    if (i === 0) {
      const { zNear, zFar } = zoneBounds(zone);
      for (let k = 0; k < 6; k++) {
        const side = k % 2 === 0 ? -1 : 1;
        floorReveals.push({ x: side * (laneHalf + 2 + rng() * (zone.halfWidthMeters - laneHalf - 6)), z: zNear - 8 - rng() * (zNear - zFar - 12), radius: 0.8 + rng() * 0.9 });
      }
    } else if (i === 1) {
      const built = buildRoadAndSubstation(zone, rng);
      roads.push(...built.roads);
      props.push(...built.props);
      for (const p of built.props) blockers.push({ x: p.x, z: p.z, r: Math.max(p.halfX, p.halfZ) + 1.2 });
    } else {
      const strips = buildLavaStrips(zone, laneHalf, rng);
      lavaStrips.push(...strips);
      for (const s of strips) blockers.push({ x: s.x, z: s.z, r: s.length * 0.5 + 0.8 });
    }
  });
  for (const part of parts.parts) {
    blockers.push({ x: part.spawnPosition[0], z: part.spawnPosition[2], r: config.terrain.partClearRadiusMeters });
  }
  // 랜드마크 송전탑 발치
  blockers.push({ x: PYLON_OFFSET_X, z: config.landmarks.pylonZ, r: 6 });
  const placements = scatterNodes(config, nodes, blockers, rng);
  return { grid, walls, roads, props, lavaStrips, floorReveals, nodes: placements };
}
```

## 생성 — `src/World/Terrain/ExteriorVolcanicWorldBuilder.ts` (551줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import type { ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { buildHeightSamples, evaluateGroundHeight, PYLON_OFFSET_X, TERRAIN_CELL_METERS } from './ExteriorLayout.ts';
import type { ExteriorLayout, PropBox, WallSegment } from './ExteriorLayout.ts';

type RapierModule = typeof RAPIER;

/** 외부 화산 월드 결과: 장면 루트, 정적 콜라이더, 매 프레임 갱신(점멸·용암 맥동·연기). */
export interface ExteriorWorld {
  readonly root: THREE.Group;
  readonly colliders: readonly RAPIER.Collider[];
  /** 안테나 유도등 (점멸 검증용). */
  readonly beacons: readonly THREE.Sprite[];
  /** 지금 유도등이 켜져 있는가 (1.2Hz 점멸). */
  beaconOn(timeSec: number): boolean;
  groundHeightAt(x: number, z: number): number;
  update(timeSec: number): void;
  dispose(world: RAPIER.World): void;
}

export interface ExteriorWorldOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly config: ExteriorZonesConfig;
  readonly layout: ExteriorLayout;
  /** false면 물리만 만든다 (Node 검증기). */
  readonly visuals?: boolean;
  readonly seed?: number;
}

/** 지형 색 범위 #B8B5AE ~ #CFCBC2 (명세값). */
const ASH_DARK = new THREE.Color('#B8B5AE');
const ASH_LIGHT = new THREE.Color('#CFCBC2');
const ASPHALT_HEX = VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min; // #2B2F36
const LINE_YELLOW_HEX = '#EAB308';
const LAVA_HEX = VolcanicPaletteTokens.HeatDangerOrange.hex.min; // #FF4D1A

/**
 * 외부 화산 3개 서브존 화이트박스 빌더.
 * 원점 = 벙커 해치. −Z로 160m 수평 전진 개척 지형 (수직 굴착·터널 없음).
 * 물리: Rapier 고정 하이트필드 지면 + 경계 벽 + 도로 소품 (모두 GROUPS_WORLD).
 * 화면: 절차적 PBR 메시, 랜드마크 (벙커 안테나 18m·송전탑 22m·칼데라 연기).
 */
export function buildExteriorVolcanicWorld(options: ExteriorWorldOptions): ExteriorWorld {
  const { rapier: R, world, config, layout } = options;
  const visuals = options.visuals ?? true;
  const rng = createSeededRandom(options.seed ?? 9001);
  const root = new THREE.Group();
  root.name = 'ExteriorVolcanicWorld';
  const colliders: RAPIER.Collider[] = [];
  const timed: Array<(t: number) => void> = [];
  const beacons: THREE.Sprite[] = [];
  const fixed = (desc: RAPIER.ColliderDesc): RAPIER.Collider => {
    const c = world.createCollider(desc.setCollisionGroups(GROUPS_WORLD).setSolverGroups(GROUPS_WORLD));
    colliders.push(c);
    return c;
  };

  // ───────── 지면: 화면 메시와 같은 격자의 삼각 메시 (내부 모서리 보정으로 KCC가 이음새에 걸리지 않게) ─────────
  // (하이트필드는 격자선 정확히 위의 수직 광선을 놓치는 경우가 있어 지면 높이 질의용으로 삼각 메시를 쓴다)
  const g = layout.grid;
  const heights = buildHeightSamples(config, g);
  const { vertices, indices } = buildTerrainTriangles(g, heights);
  fixed(R.ColliderDesc.trimesh(vertices, indices, R.TriMeshFlags.FIX_INTERNAL_EDGES));

  // ───────── 경계 벽 ─────────
  for (const w of layout.walls) {
    fixed(R.ColliderDesc.cuboid(w.halfX, w.height / 2, w.halfZ).setTranslation(w.centerX, w.height / 2 - 0.2, w.centerZ));
  }

  // ───────── 1-B 소품 ─────────
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const p of layout.props) {
    if (!p.solid) continue;
    const pose = propPose(config, p);
    q.setFromEuler(e.set(pose.tilt, p.yawRad, 0, 'YXZ'));
    fixed(R.ColliderDesc.cuboid(p.halfX, p.halfY, p.halfZ).setTranslation(pose.x, pose.y, pose.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }));
  }

  // ───────── 랜드마크 물리 (안테나 밑동·송전탑 다리) ─────────
  const lm = config.landmarks;
  fixed(R.ColliderDesc.cuboid(1.1, 2, 1.1).setTranslation(0, 2, lm.bunkerAntennaZ));
  fixed(R.ColliderDesc.cuboid(2.2, 3, 2.2).setTranslation(PYLON_OFFSET_X, 3, lm.pylonZ));

  if (visuals) {
    root.add(buildGroundMesh(config, layout, heights));
    root.add(buildWalls(layout.walls, rng));
    root.add(buildRoads(config, layout));
    root.add(buildProps(config, layout.props));
    root.add(buildFloorReveals(config, layout));
    root.add(buildLavaStrips(config, layout, timed));
    root.add(buildBunkerFrontage(config));
    root.add(buildBunkerAntenna(config, beacons));
    root.add(buildTransmissionPylon(config));
    root.add(buildCaldera(config, timed));
  }

  const blinkHz = lm.beaconBlinkHz;
  const beaconOn = (t: number): boolean => Math.sin(t * Math.PI * 2 * blinkHz) >= 0;
  return {
    root,
    colliders,
    beacons,
    beaconOn,
    groundHeightAt: (x, z) => evaluateGroundHeight(config, x, z),
    update(timeSec: number): void {
      const on = beaconOn(timeSec);
      for (const b of beacons) b.material.opacity = on ? 1 : 0.08;
      for (const f of timed) f(timeSec);
    },
    dispose(w: RAPIER.World): void {
      for (const c of colliders) w.removeCollider(c, false);
      root.removeFromParent();
      root.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Sprite) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
    },
  };
}

/** 격자 → 삼각형 (위에서 볼 때 반시계: 법선 +Y). 꼭짓점 순서 = 열 우선 (index = row + col × rows). */
export function buildTerrainTriangles(g: ExteriorLayout['grid'], heights: Float32Array): { vertices: Float32Array; indices: Uint32Array } {
  const vertices = new Float32Array(g.rows * g.cols * 3);
  for (let c = 0; c < g.cols; c++) {
    for (let r = 0; r < g.rows; r++) {
      const i = r + c * g.rows;
      vertices[i * 3] = g.minX + c * TERRAIN_CELL_METERS;
      vertices[i * 3 + 1] = heights[i];
      vertices[i * 3 + 2] = g.minZ + r * TERRAIN_CELL_METERS;
    }
  }
  const indices = new Uint32Array((g.rows - 1) * (g.cols - 1) * 6);
  let k = 0;
  for (let c = 0; c < g.cols - 1; c++) {
    for (let r = 0; r < g.rows - 1; r++) {
      const a = r + c * g.rows;
      const b = r + (c + 1) * g.rows;
      const cc = r + 1 + c * g.rows;
      const d = r + 1 + (c + 1) * g.rows;
      indices.set([a, cc, b, b, cc, d], k);
      k += 6;
    }
  }
  return { vertices, indices };
}

/** 기울어진 소품의 실제 중심 (밑면이 지면에 붙은 채 tilt만큼 넘어짐). */
function propPose(config: ExteriorZonesConfig, p: PropBox): { x: number; y: number; z: number; tilt: number } {
  const ground = evaluateGroundHeight(config, p.x, p.z);
  const lying = p.kind === 'lampPole' || p.kind === 'lampHead';
  // 넘어진 가로등은 절반쯤 재에 묻힌다
  const y = ground + (lying ? p.halfY * 0.3 : Math.cos(p.tiltRad) * p.halfY - 0.15);
  // 기울면 윗부분이 +Z 쪽(벙커 쪽)으로 쏠린다 → 중심도 그만큼 이동
  const shift = lying ? 0 : Math.sin(p.tiltRad) * p.halfY;
  return { x: p.x + Math.sin(p.yawRad) * shift, y, z: p.z + Math.cos(p.yawRad) * shift, tilt: lying ? 0 : -p.tiltRad };
}

// ───────────── 화면 ─────────────

function buildGroundMesh(config: ExteriorZonesConfig, layout: ExteriorLayout, heights: Float32Array): THREE.Mesh {
  const g = layout.grid;
  // 화면 지형은 물리 격자를 그대로 + 두 배 촘촘한 미세 색 결만 다르게
  const geo = new THREE.PlaneGeometry((g.cols - 1) * TERRAIN_CELL_METERS, (g.rows - 1) * TERRAIN_CELL_METERS, g.cols - 1, g.rows - 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate((g.minX + g.maxX) / 2, 0, (g.minZ + g.maxZ) / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const col = Math.round((x - g.minX) / TERRAIN_CELL_METERS);
    const row = Math.round((z - g.minZ) / TERRAIN_CELL_METERS);
    pos.setY(i, heights[row + col * g.rows]);
    const n = 0.5 + 0.5 * Math.sin(x * 0.53 + Math.cos(z * 0.31) * 2.1) * Math.cos(z * 0.47 - x * 0.12);
    c.copy(ASH_DARK).lerp(ASH_LIGHT, n);
    // 깊은 열기 구역일수록 재가 그을린다 (명세 색 범위 안: 어두운 끝으로 치우침)
    const depth = Math.max(0, -z - config.zones[config.zones.length - 1].zRangeMeters[0]) / 60;
    c.lerp(ASH_DARK, Math.min(1, depth) * 0.8);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'AshGround';
  mesh.receiveShadow = true;
  return mesh;
}

function buildWalls(walls: readonly WallSegment[], rng: RandomSource): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BoundaryWalls';
  const ash = new THREE.MeshStandardMaterial({ color: '#A9A49B', roughness: 1, flatShading: true });
  const basalt = new THREE.MeshStandardMaterial({ color: '#2E2C2B', roughness: 0.85, metalness: 0.05, flatShading: true });
  for (const w of walls) {
    // 상자 벽 대신 울퉁불퉁한 덩어리 여러 개로 능선을 쌓는다 (콜라이더는 상자 그대로)
    const lengthAxis = w.halfZ >= w.halfX ? 'z' : 'x';
    const span = (lengthAxis === 'z' ? w.halfZ : w.halfX) * 2;
    const lumps = Math.max(2, Math.ceil(span / 3.2));
    for (let i = 0; i < lumps; i++) {
      const u = (i + 0.5) / lumps - 0.5;
      const geo = new THREE.IcosahedronGeometry(1, 1);
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) * (0.85 + rng() * 0.3), p.getY(k) * (0.8 + rng() * 0.4), p.getZ(k) * (0.85 + rng() * 0.3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, w.kind === 'basalt' ? basalt : ash);
      const along = u * span;
      const sx = lengthAxis === 'z' ? w.halfX * 1.5 : 2.2;
      const sz = lengthAxis === 'z' ? 2.2 : w.halfZ * 1.5;
      mesh.scale.set(sx, w.height * (0.75 + rng() * 0.35), sz);
      mesh.position.set(w.centerX + (lengthAxis === 'x' ? along : 0), w.height * 0.1, w.centerZ + (lengthAxis === 'z' ? along : 0));
      mesh.rotation.y = rng() * Math.PI;
      group.add(mesh);
    }
  }
  return group;
}

function buildRoads(config: ExteriorZonesConfig, layout: ExteriorLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BuriedRoad';
  const asphalt = new THREE.MeshStandardMaterial({ color: ASPHALT_HEX, roughness: 0.78, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2 });
  const line = new THREE.MeshStandardMaterial({ color: LINE_YELLOW_HEX, roughness: 0.6, emissive: LINE_YELLOW_HEX, emissiveIntensity: 0.05, polygonOffset: true, polygonOffsetFactor: -4 });
  const ash = new THREE.MeshStandardMaterial({ color: '#C3BFB6', roughness: 1 });
  for (const r of layout.roads) {
    const y = evaluateGroundHeight(config, r.x, r.z) + 0.07;
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(r.length, r.width).rotateX(-Math.PI / 2), asphalt);
    slab.position.set(r.x, y, r.z);
    slab.rotation.y = r.yawRad;
    group.add(slab);
    for (const [a, b] of r.lineDashes) {
      const len = (b - a) * r.length;
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.16).rotateX(-Math.PI / 2), line);
      const mid = ((a + b) / 2 - 0.5) * r.length;
      dash.position.set(r.x + Math.cos(r.yawRad) * mid, y + 0.004, r.z - Math.sin(r.yawRad) * mid);
      dash.rotation.y = r.yawRad;
      group.add(dash);
    }
    // 노면 양 끝을 덮은 재 둔덕 (반쯤 매몰)
    for (const end of [-0.5, 0.5]) {
      const drift = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), ash);
      drift.scale.set(1.8, 0.22, r.width * 0.62);
      drift.position.set(r.x + Math.cos(r.yawRad) * end * r.length, y - 0.08, r.z - Math.sin(r.yawRad) * end * r.length);
      drift.rotation.y = r.yawRad;
      group.add(drift);
    }
  }
  return group;
}

function buildProps(config: ExteriorZonesConfig, props: readonly PropBox[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'SubstationProps';
  const post = new THREE.MeshStandardMaterial({ color: '#6C7077', roughness: 0.55, metalness: 0.7 });
  const mesh = new THREE.MeshStandardMaterial({ color: '#80858C', roughness: 0.6, metalness: 0.6, transparent: true, opacity: 0.55, side: THREE.DoubleSide, wireframe: false });
  const pole = new THREE.MeshStandardMaterial({ color: '#5B5F66', roughness: 0.5, metalness: 0.75 });
  const head = new THREE.MeshStandardMaterial({ color: '#3E4248', roughness: 0.4, metalness: 0.6, emissive: '#2A2210', emissiveIntensity: 0.2 });
  for (const p of props) {
    const pose = propPose(config, p);
    let m: THREE.Mesh;
    switch (p.kind) {
      case 'fencePanel':
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2, 1, 6, 10), mesh);
        break;
      case 'fencePost':
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2), post);
        break;
      case 'lampPole':
        m = new THREE.Mesh(new THREE.CylinderGeometry(p.halfX, p.halfX * 1.3, p.halfZ * 2, 10).rotateX(Math.PI / 2), pole);
        break;
      case 'lampHead':
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2), head);
        break;
      default:
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2), post);
    }
    m.position.set(pose.x, pose.y, pose.z);
    m.rotation.set(pose.tilt, p.yawRad, 0, 'YXZ');
    m.name = p.id;
    group.add(m);
  }
  return group;
}

function buildFloorReveals(config: ExteriorZonesConfig, layout: ExteriorLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CivilizationFloorReveals';
  const slate = new THREE.MeshStandardMaterial({ color: ASPHALT_HEX, roughness: 0.55, metalness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
  const stripe = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4 });
  for (const f of layout.floorReveals) {
    const y = evaluateGroundHeight(config, f.x, f.z) + 0.065;
    const plate = new THREE.Mesh(new THREE.CircleGeometry(f.radius, 7).rotateX(-Math.PI / 2), slate);
    plate.position.set(f.x, y, f.z);
    group.add(plate);
    const band = new THREE.Mesh(new THREE.PlaneGeometry(f.radius * 1.5, f.radius * 0.14).rotateX(-Math.PI / 2), stripe);
    band.position.set(f.x, y + 0.003, f.z);
    band.rotation.y = f.x * 0.7;
    group.add(band);
  }
  return group;
}

/** 1-C 용암 균열 띠: #FF4D1A 자체 발광, 느리게 맥동 (톤 매핑 제외로 팔레트 값 유지). */
function buildLavaStrips(config: ExteriorZonesConfig, layout: ExteriorLayout, timed: Array<(t: number) => void>): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LavaCracks';
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(LAVA_HEX) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        // 균열 폭이 길이 방향으로 들쭉날쭉, 가운데가 가장 밝다
        float w = 0.35 + 0.25 * sin(vUv.x * 31.0) * sin(vUv.x * 7.0 + 1.3);
        float d = abs(vUv.y - 0.5) / max(w, 0.05);
        float core = smoothstep(1.0, 0.0, d);
        float flow = 0.75 + 0.25 * sin(vUv.x * 18.0 - uTime * 1.7);
        float taper = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        vec3 col = mix(uColor * 0.55, mix(uColor, vec3(1.0, 0.85, 0.5), core * core * 0.5), core);
        gl_FragColor = vec4(col * (1.2 + 0.5 * flow), core * taper);
      }`,
  });
  material.toneMapped = false;
  const crust = new THREE.MeshStandardMaterial({ color: '#3A3330', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 });
  for (const s of layout.lavaStrips) {
    const y = evaluateGroundHeight(config, s.x, s.z) + 0.07;
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(s.length * 1.04, s.width * 2.6).rotateX(-Math.PI / 2), crust);
    edge.position.set(s.x, y - 0.004, s.z);
    edge.rotation.y = s.yawRad;
    group.add(edge);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(s.length, s.width * 1.6, 24, 1).rotateX(-Math.PI / 2), material);
    strip.position.set(s.x, y, s.z);
    strip.rotation.y = s.yawRad;
    strip.renderOrder = 1;
    group.add(strip);
    const glow = new THREE.PointLight(LAVA_HEX, 2.2, 7, 2);
    glow.position.set(s.x, y + 0.6, s.z);
    group.add(glow);
  }
  timed.push((t) => {
    material.uniforms.uTime.value = t;
  });
  return group;
}

/** 해치 뒤 벙커 입구 둔덕 (Step 5 격납고가 들어올 자리의 외벽만). */
function buildBunkerFrontage(config: ExteriorZonesConfig): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BunkerFrontage';
  const concrete = new THREE.MeshStandardMaterial({ color: '#8E8A84', roughness: 0.9, metalness: 0.05 });
  const steelMat = new THREE.MeshStandardMaterial({ color: '#4A4F57', roughness: 0.45, metalness: 0.8 });
  const stripe = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.6 });
  const rear = config.terrain.rearBoundaryZ;
  const bunker = new THREE.Mesh(new THREE.BoxGeometry(14, 3.2, 4), concrete);
  bunker.position.set(0, 1.4, rear - 1.6);
  group.add(bunker);
  const door = new THREE.Mesh(new THREE.BoxGeometry(5, 2.6, 0.2), steelMat);
  door.position.set(0, 1.3, rear - 3.65);
  group.add(door);
  for (const x of [-2.7, 2.7]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2.6, 0.22), stripe);
    band.position.set(x, 1.3, rear - 3.66);
    group.add(band);
  }
  return group;
}

/** 18m 벙커 안테나 탑 (격자 철탑) + 꼭대기·중간 #FF4D1A 유도등 (화면 고정 크기, 안개 무시). */
function buildBunkerAntenna(config: ExteriorZonesConfig, beacons: THREE.Sprite[]): THREE.Group {
  const lm = config.landmarks;
  const h = lm.bunkerAntennaHeightMeters;
  const group = new THREE.Group();
  group.name = 'BunkerAntennaTower';
  group.position.set(0, 0, lm.bunkerAntennaZ);
  const steelMat = new THREE.MeshStandardMaterial({ color: '#5C6168', roughness: 0.5, metalness: 0.75 });
  group.add(buildLatticeMast(h, 1.1, 0.25, steelMat));
  const sprite = beaconTexture();
  for (const [y, size] of [[h + 0.3, 0.05], [h * 0.55, 0.038]] as const) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: LAVA_HEX, toneMapped: false }));
    lamp.position.y = y;
    group.add(lamp);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sprite, color: LAVA_HEX, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    s.scale.set(size, size, 1);
    s.position.y = y;
    s.name = `AntennaBeacon_${y > h ? 'Top' : 'Mid'}`;
    s.renderOrder = 10;
    group.add(s);
    beacons.push(s);
  }
  return group;
}

/** 22m 송전탑: 반쯤 묻혀 기울어진 격자 철탑 + 늘어진 전선 팔. */
function buildTransmissionPylon(config: ExteriorZonesConfig): THREE.Group {
  const lm = config.landmarks;
  const group = new THREE.Group();
  group.name = 'TransmissionPylon';
  const steelMat = new THREE.MeshStandardMaterial({ color: '#6A6F76', roughness: 0.55, metalness: 0.7 });
  const mast = buildLatticeMast(lm.pylonHeightMeters, 3.2, 0.5, steelMat);
  // 가로 팔 2단
  for (const [y, w] of [[0.72, 9], [0.86, 6.5]] as const) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, 0.3), steelMat);
    arm.position.y = lm.pylonHeightMeters * y;
    mast.add(arm);
    for (const side of [-1, 1]) {
      const insulator = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 8), new THREE.MeshStandardMaterial({ color: '#B9C2C8', roughness: 0.3 }));
      insulator.position.set(side * w * 0.45, lm.pylonHeightMeters * y - 0.6, 0);
      mast.add(insulator);
    }
  }
  mast.position.y = -lm.pylonHeightMeters * 0.12; // 밑동 12% 매몰
  mast.rotation.z = 0.16;
  mast.rotation.x = -0.05;
  group.add(mast);
  group.position.set(PYLON_OFFSET_X, 0, lm.pylonZ);
  const drift = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#BDB9B0', roughness: 1 }));
  drift.scale.set(5, 1.2, 5);
  group.add(drift);
  return group;
}

/** 원거리 칼데라 실루엣 (−240m) + 거대한 연기 기둥. 물리 없음. */
function buildCaldera(config: ExteriorZonesConfig, timed: Array<(t: number) => void>): THREE.Group {
  const lm = config.landmarks;
  const group = new THREE.Group();
  group.name = 'CalderaSilhouette';
  group.position.set(0, 0, lm.calderaZ);
  const rock = new THREE.MeshStandardMaterial({ color: '#3B3634', roughness: 1, flatShading: true });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(38, 120, 70, 28, 3, true), rock);
  const p = cone.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 1 + 0.08 * Math.sin(a * 7) + 0.05 * Math.sin(a * 13 + 1);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * (p.getY(i) > 0 ? 1 + 0.12 * Math.sin(a * 5) : 1), p.getZ(i) * k);
  }
  cone.geometry.computeVertexNormals();
  cone.position.y = 30;
  group.add(cone);
  // 분화구 안쪽 붉은 빛
  const vent = new THREE.Mesh(new THREE.CircleGeometry(36, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: LAVA_HEX, toneMapped: false, fog: true }));
  vent.position.y = 62;
  group.add(vent);
  // 연기 기둥: 큰 입자 순환
  const count = 60;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seeds.set([Math.sin(i * 12.9898) * 14, Math.cos(i * 78.233) * 14, i / count, 0.6 + ((i * 17) % 10) / 20], i * 4);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 160, 0), 200);
  const smoke = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      varying float vAlpha;
      varying float vT;
      void main() {
        float t = fract(uTime * 0.012 * aSeed.w + aSeed.z);
        vec3 p = vec3(aSeed.x * (1.0 + t * 3.0) + t * t * 60.0, 60.0 + t * 230.0, aSeed.y * (1.0 + t * 3.0));
        vAlpha = smoothstep(0.0, 0.08, t) * (1.0 - t);
        vT = t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (9000.0 + 22000.0 * t) / max(1.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vT;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.15, d) * vAlpha * 0.35;
        vec3 col = mix(vec3(0.33, 0.26, 0.22), vec3(0.55, 0.53, 0.5), vT);
        gl_FragColor = vec4(col, a);
      }`,
  });
  group.add(new THREE.Points(geo, smoke));
  timed.push((t) => {
    smoke.uniforms.uTime.value = t;
  });
  return group;
}

/** 사각 격자 철탑: 네 기둥 + 층마다 가로대·X자 가새. 위로 갈수록 좁아진다. */
function buildLatticeMast(height: number, baseHalf: number, topHalf: number, material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const levels = Math.max(4, Math.round(height / 2.2));
  const halfAt = (y: number): number => THREE.MathUtils.lerp(baseHalf, topHalf, y / height);
  const corner = (y: number, sx: number, sz: number): THREE.Vector3 => new THREE.Vector3(sx * halfAt(y), y, sz * halfAt(y));
  const strut = (a: THREE.Vector3, b: THREE.Vector3, r: number): void => {
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 5), material);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(m);
  };
  const corners: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sz] of corners) strut(corner(0, sx, sz), corner(height, sx, sz), 0.07);
  for (let l = 0; l < levels; l++) {
    const y0 = (l / levels) * height;
    const y1 = ((l + 1) / levels) * height;
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 4];
      strut(corner(y1, ax, az), corner(y1, bx, bz), 0.035);
      strut(corner(y0, ax, az), corner(y1, bx, bz), 0.025);
    }
  }
  return group;
}

let beaconTex: THREE.Texture | null = null;

/** 유도등 번짐 텍스처 (방사형 그라데이션). */
function beaconTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  if (beaconTex) return beaconTex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  beaconTex = new THREE.CanvasTexture(canvas);
  return beaconTex;
}
```

## 생성 — `src/World/Terrain/ExteriorZoneTracker.ts` (43줄)

```ts
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { exteriorZoneAtDistance } from '../../Data/Configs/ExteriorZonesConfig.ts';
import type { ExteriorZoneConfig, ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';

/**
 * 드론 z → 활성 서브존. 구역이 바뀌는 순간에만 ZoneHeatChanged를 발행한다
 * (열기 배율·고유 열기 연출 강도·이름). 게이지 소모는 current.zoneHeatMultiplier를 쓴다.
 */
export class ExteriorZoneTracker {
  private readonly bus: GameEventBus;
  private readonly config: ExteriorZonesConfig;
  private zone: ExteriorZoneConfig | null = null;

  constructor(bus: GameEventBus, config: ExteriorZonesConfig) {
    this.bus = bus;
    this.config = config;
  }

  get current(): ExteriorZoneConfig {
    return this.zone ?? this.config.zones[0];
  }

  /** 해치에서 −Z로 잰 거리(m) = −z. */
  update(droneZ: number): ExteriorZoneConfig {
    const next = exteriorZoneAtDistance(this.config, -droneZ);
    if (next !== this.zone) {
      this.zone = next;
      this.announce();
    }
    return next;
  }

  /** 현재 구역을 다시 발행 (출격 시작·구독자 초기화). */
  announce(): void {
    const z = this.current;
    this.bus.publish('ZoneHeatChanged', {
      zoneId: z.zoneId,
      heatMultiplier: z.zoneHeatMultiplier,
      ambientHeatVfxIntensity: z.ambientHeatVfxIntensity,
      displayName: z.displayName,
    });
  }
}
```

## 수정 — `src/main.ts` (314줄)

```ts
/**
 * Step 4 실행 진입점: 소형 원격 드론(0.8m) FPV로 외부 화산 3개 서브존(0 → −160m)을 수평 개척한다.
 * 코어(Core·Data) 위에 드론 리그·뷰모델·FPV 후처리·다이제틱 HUD·채굴 시스템·외부 탐사(지형·파츠·게이지·스캐너·귀환)를 조립하고,
 * 고정 1/60초 물리 틱 + 렌더 보간 루프로 돌린다. 파쇄 순간 히트스톱이 시뮬레이션 시간을 0.018초 멈춘다.
 * `?scene=testrange`로 열면 Step 2·3 화이트박스 시험장을 그대로 쓴다.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { AudioBandRouter } from './Audio/AudioBandRouter.ts';
import { Stage1ChiselAudio } from './Audio/Stage1ChiselAudio.ts';
import { EventBus } from './Core/Events/EventBus.ts';
import type { GameEventMap } from './Core/Events/GameEvents.ts';
import { evaluateFormula } from './Core/Formulas/FormulaDefinition.ts';
import { GameStateManager } from './Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from './Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from './Core/StateMachine/StatePolicyBinder.ts';
import { loadChiselHarvestConfig } from './Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from './Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from './Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from './Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from './Data/Configs/ExteriorZonesConfig.ts';
import { loadVolcanicNodesConfig } from './Data/Configs/VolcanicNodeConfig.ts';
import { BunkerInventory } from './Data/Models/BunkerInventory.ts';
import { CargoHold } from './Data/Models/CargoHold.ts';
import { PartProgressModel } from './Data/Models/PartProgressModel.ts';
import { UpgradeLevels } from './Data/Models/UpgradeLevels.ts';
import { showVerifierOverlay } from './Debug/DebugOverlay.ts';
import { runStep1Verification } from './Debug/Step1ArchitectureVerifier.ts';
import { Step2DebugHarness } from './Debug/Step2DebugHarness.ts';
import { runStep2Verification } from './Debug/Step2RigVerifier.ts';
import { Step3HarvestHarness } from './Debug/Step3HarvestHarness.ts';
import { runStep3Verification } from './Debug/Step3HarvestVerifier.ts';
import { Step4ExteriorHarness } from './Debug/Step4ExteriorHarness.ts';
import { runStep4Verification } from './Debug/Step4ExteriorVerifier.ts';
import { STEP3_NODE_PLACEMENTS } from './Debug/Step3NodeField.ts';
import { BUNKER_HATCH_POSITION, DRONE_SPAWN, buildTestRangePhysics } from './Debug/Step2TestRange.ts';
import { buildTestRangeVisuals } from './Debug/Step2TestRangeVisuals.ts';
import { Stage1HarvestKit, readAimPose } from './Harvest/Stage1HarvestKit.ts';
import { DroneRig } from './Rigs/Drone/DroneRig.ts';
import { DroneViewmodel } from './Rigs/Drone/DroneViewmodel.ts';
import { ExteriorHudLayer } from './Rigs/Drone/Fpv/ExteriorHudLayer.ts';
import { FpvEffectState } from './Rigs/Drone/Fpv/FpvEffectState.ts';
import { FpvHud } from './Rigs/Drone/Fpv/FpvHud.ts';
import { FpvPostProcess } from './Rigs/Drone/Fpv/FpvPostProcess.ts';
import { DesktopInput } from './Rigs/Shared/DesktopInput.ts';
import { EXTERIOR_DRONE_SPAWN, EXTERIOR_HATCH_POSITION, buildExteriorExpedition, partFieldOrigins } from './World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from './World/ExteriorExpedition.ts';
import { buildExteriorLayout } from './World/Terrain/ExteriorLayout.ts';
import './style.css';

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;
const SKY = '#B4AFA6';

async function boot(): Promise<void> {
  await RAPIER.init();
  await runVerifiers();

  // ── 코어 ──
  const bus = new EventBus<GameEventMap>();
  const gsm = new GameStateManager(bus);
  const rigs = new RigRegistry(bus);
  new StatePolicyBinder(bus, gsm, rigs);
  const audioRouter = new AudioBandRouter(bus);
  const balance = loadStage1BalanceConfig();
  const droneConfig = loadDroneRigConfig();
  const chiselConfig = loadChiselHarvestConfig();
  const nodesConfig = loadVolcanicNodesConfig();
  const upgrades = new UpgradeLevels(bus);
  const effectAt = (upgradeId: string) => evaluateFormula(findUpgrade(balance, upgradeId).effectFormula, upgrades.levelOf(upgradeId));
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const zonesConfig = loadExteriorZonesConfig();
  const partsConfig = loadExosuitPartsConfig();
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, console, partFieldOrigins(partsConfig));
  const exterior = new URLSearchParams(window.location.search).get('scene') !== 'testrange';
  const layout = exterior ? buildExteriorLayout(zonesConfig, partsConfig, nodesConfig) : null;

  // ── 렌더러 ──
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  // ACES는 발광 주황을 노랗게 밀어 팔레트 규칙을 깨뜨리므로 색상 보존이 좋은 Neutral을 쓴다.
  renderer.toneMapping = THREE.NeutralToneMapping;
  const app = document.querySelector<HTMLDivElement>('#app')!;
  app.appendChild(renderer.domElement);

  // ── 월드 장면 ──
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 40, 420);
  scene.add(new THREE.HemisphereLight('#F0F8FF', '#6B665D', 1.5));
  const sun = new THREE.DirectionalLight('#FFF6EA', 1.8);
  sun.position.set(-30, 60, 20);
  scene.add(sun);
  const range = exterior ? null : buildTestRangeVisuals();
  if (range) scene.add(range.root);

  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = FIXED_DT;
  if (!exterior) buildTestRangePhysics(RAPIER, world);

  // ── 드론 리그 ──
  const drone = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(drone);
  const camera = new THREE.PerspectiveCamera(droneConfig.camera.fovDeg, window.innerWidth / window.innerHeight, 0.03, 900);
  drone.getCameraAnchor().node.add(camera);
  const syncSpeed = () => drone.setSpeedMultiplier(effectAt('MoveSpeed'));
  syncSpeed();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'MoveSpeed') syncSpeed();
    if (e.upgradeId === 'CargoCapacity') cargo.setMaxCapacity(effectAt('CargoCapacity'));
  });

  // ── 1인칭 치즐 뷰모델 (별도 장면·카메라, 깊이 초기화 후 덧그림) ──
  const viewmodelScene = new THREE.Scene();
  const viewmodelCamera = new THREE.PerspectiveCamera(droneConfig.camera.viewmodelFovDeg, camera.aspect, 0.01, 10);
  viewmodelScene.add(viewmodelCamera);
  viewmodelScene.add(new THREE.HemisphereLight('#F0F8FF', '#5A554D', 1.3));
  const viewmodelSun = new THREE.DirectionalLight('#FFF6EA', 2.2);
  viewmodelSun.position.copy(sun.position).normalize();
  viewmodelScene.add(viewmodelSun);
  const viewmodel = new DroneViewmodel(droneConfig);
  viewmodelCamera.add(viewmodel.root);

  // ── FPV 피드 후처리 + 다이제틱 HUD ──
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  const post = new FpvPostProcess({ renderer, scene, camera, viewmodelScene, viewmodelCamera, config: droneConfig, effects });
  post.setSize(window.innerWidth, window.innerHeight, pixelRatio);
  const hud = new FpvHud(app, bus, droneConfig, exterior ? EXTERIOR_HATCH_POSITION : BUNKER_HATCH_POSITION);
  const exteriorHud = new ExteriorHudLayer(hud.root, bus);

  // ── 1단계 채굴: 파괴 노드 + 전방 투사 조준 + 공압 치즐 + 파편·원석 ──
  let chiselAudio: Stage1ChiselAudio | null = null;
  const unlockAudio = () => {
    const ctx = audioRouter.unlock();
    if (!chiselAudio && audioRouter.inputNode) chiselAudio = new Stage1ChiselAudio(ctx, audioRouter.inputNode, chiselConfig.audio);
  };
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  drone.cameraRig.punchRecoveryLambda = chiselConfig.impactFeel.cameraPunchRecoveryLambda;
  const harvest = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel: chiselConfig,
    nodes: nodesConfig,
    placements: layout ? layout.nodes : STEP3_NODE_PLACEMENTS,
    aim: () => readAimPose(drone.getCameraAnchor().node, drone.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(drone.interpolatedPosition),
    arms: viewmodel,
    punch: drone.cameraRig,
    audio: () => chiselAudio,
  });
  scene.add(harvest.root);
  const syncChisel = () => harvest.tool.setUpgradeLevel(upgrades.levelOf('ChiselPower'), upgrades.levelOf('ChiselAttackSpeed'));
  syncChisel();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'ChiselPower' || e.upgradeId === 'ChiselAttackSpeed') syncChisel();
  });

  // ── Step 4 외부 탐사: 3개 서브존 지형·랜드마크·석화 파츠·게이지·스캐너·귀환 ──
  let input: DesktopInput | null = null;
  const expedition: ExteriorExpedition | null = layout
    ? buildExteriorExpedition({
        rapier: RAPIER,
        world,
        bus,
        gsm,
        zonesConfig,
        partsConfig,
        layout,
        kit: harvest,
        crackStages: chiselConfig.impactFeel.crackStages,
        cargo,
        inventory,
        parts,
        drone,
        overrides: effects.overrides,
        effectAt,
        audio: () => chiselAudio,
        onReturnedToBunker: () => input?.releaseLock(),
      })
    : null;
  if (expedition) scene.add(expedition.root);

  // ── 입력 ──
  let keyboardMove = { forward: 0, right: 0 };
  let harness: Step2DebugHarness | null = null;
  let harvestHarness: Step3HarvestHarness | null = null;
  input = new DesktopInput(renderer.domElement, {
    onLook: (dx, dy) => drone.cameraRig.applyLookDelta(dx, dy),
    onMove: (forward, right) => {
      keyboardMove = { forward, right };
    },
    // 누르는 순간 1타, 누르고 있으면 1/HitsPerSec 주기로 개별 스트로크 (지속 드릴 아님)
    onPrimary: () => {
      unlockAudio();
      harvest.tool.setTriggerHeld(true);
    },
    onPrimaryRelease: () => harvest.tool.setTriggerHeld(false),
    // Step 4: 우클릭 = 파츠 스캐너
    onSecondary: () => {
      unlockAudio();
      expedition?.director.scan(drone.interpolatedPosition);
    },
    onKey: (e) => {
      if (!expedition) return;
      if (e.code === 'KeyQ') expedition.director.scan(drone.interpolatedPosition);
      if (e.code === 'KeyC') expedition.director.useCoolant();
    },
    onPointerLockChange: (locked) => harness?.setPointerLocked(locked),
  });
  // 브라우저 자동재생 규칙: 사용자 입력(키·클릭) 뒤에만 AudioContext를 만든다
  window.addEventListener('keydown', unlockAudio, { once: true });
  harness = new Step2DebugHarness({
    bus, gsm, rigs, drone, viewmodel, hud, effects, cargo, input, balance,
    gaugeMax: effectAt('DroneBatteryMax'),
    onTierKey: (tier) => harvestHarness?.setTier(tier),
    exterior: expedition
      ? {
          spawn: EXTERIOR_DRONE_SPAWN,
          setGaugeRatio: (ratio) => expedition.gauge.debugSetGauge(expedition.gauge.maxGauge * ratio),
          groundHeightAt: expedition.world.groundHeightAt,
        }
      : undefined,
  });
  harvestHarness = new Step3HarvestHarness({ bus, gsm, drone, kit: harvest, cargo, upgrades, hud, chisel: chiselConfig });
  if (expedition) {
    new Step4ExteriorHarness({
      bus, gsm, drone, kit: harvest, expedition, zonesConfig, partsConfig, cargo, inventory, parts, effects, exteriorHud, camera,
      startSortie: () => {
        harness?.startSortie();
        harness?.hideSplash();
      },
    });
  }
  renderer.domElement.addEventListener('pointerdown', unlockAudio, { once: true });
  // 출격 전: 드론을 출발점에 세워 둔다 (상태 BUNKER_FPS → 이동 잠금은 상태 정책이 정한다)
  rigs.activate(drone.stage, expedition ? EXTERIOR_DRONE_SPAWN : DRONE_SPAWN);

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = viewmodelCamera.aspect = w / h;
    camera.updateProjectionMatrix();
    viewmodelCamera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.setSize(w, h, pixelRatio);
  });

  // ── 고정 틱 루프 ──
  const localVelocity = new THREE.Vector2();
  const eyeWorld = new THREE.Vector3();
  const eyeQuat = new THREE.Quaternion();
  let accumulator = 0;
  let elapsed = 0;
  let simElapsed = 0;
  let last = -1;
  renderer.setAnimationLoop((timestamp) => {
    const dt = last < 0 ? FIXED_DT : Math.min(Math.max((timestamp - last) / 1000, 0), MAX_FRAME_DT);
    last = timestamp;
    elapsed += dt;
    // 히트스톱: 파쇄 순간 시뮬레이션 시간만 잠깐 멈춘다 (렌더·후처리 노이즈는 실제 시간)
    const simDt = harvest.consumeFrame(dt);
    harvestHarness?.recordFrame(dt, simDt);

    drone.setMoveInput(harness?.scriptedMove ?? keyboardMove);
    harvest.beforePhysics(simDt, simElapsed);
    accumulator += simDt;
    while (accumulator >= FIXED_DT) {
      drone.fixedUpdate(FIXED_DT);
      world.step();
      accumulator -= FIXED_DT;
    }
    drone.update(simDt, accumulator / FIXED_DT, simElapsed);
    harvest.afterPhysics(simDt, simElapsed);
    expedition?.update(simDt, dt, elapsed, drone.interpolatedPosition);
    simElapsed += simDt;

    const eye = drone.getCameraAnchor().node;
    eye.updateWorldMatrix(true, false);
    eye.getWorldPosition(eyeWorld);
    viewmodelCamera.quaternion.copy(eye.getWorldQuaternion(eyeQuat));
    drone.localHorizontalVelocity(localVelocity);
    viewmodel.update(simDt, {
      yawRate: drone.cameraRig.yawRate,
      pitchRate: drone.cameraRig.pitchRate,
      localVelocityX: localVelocity.x,
      localVelocityZ: localVelocity.y,
      maxSpeed: drone.effectiveMoveSpeed,
      timeSec: simElapsed,
    });
    effects.update(dt, elapsed);
    range?.update(elapsed);
    exteriorHud.update(dt);
    hud.update({ camera, eyePosition: eyeWorld, groundY: drone.interpolatedGroundY, yawRad: drone.cameraRig.yaw, timeSec: elapsed });
    harness?.update();
    post.render(dt, elapsed);
  });
}

/** Step 1·2·3·4 자동 검증을 콘솔에 남기고, 실패했을 때만 화면에 띄운다. */
async function runVerifiers(): Promise<void> {
  const step1 = runStep1Verification(console);
  const step2 = await runStep2Verification(console);
  const step3 = await runStep3Verification(console);
  const step4 = await runStep4Verification(console);
  for (const report of [step1, step2, step3, step4]) if (!report.pass) showVerifierOverlay(report);
}

void boot();
```
