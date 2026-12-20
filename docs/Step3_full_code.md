# Step 3 생성·수정 파일 전체 코드 (커밋 0af2ed1)

## 수정 — `src/Audio/AudioBandRouter.ts` (134줄)

```ts
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../Core/Events/Signal.ts';
import { AudioFrequencyBand } from '../Data/Enums/index.ts';
import { AUDIO_BAND_PROFILES, bandForRigStage } from './AudioBandProfiles.ts';
import type { ISoundHook, SoundCueContext } from './ISoundHook.ts';

/** 대역 전환 시 필터가 부드럽게 옮겨 가는 시간 상수(초). */
const BAND_GLIDE_SEC = 0.25;

/**
 * 오디오 대역 라우터.
 * 모든 사운드 훅은 [하이패스 N단 → 로우패스 → 대역 음량 → 출력] 체인을 거친다.
 * ActiveRigChanged 이벤트를 구독해 기체 단계에 맞춰 대역을 자동으로 바꾼다 (게임 로직을 직접 호출하지 않음).
 * AudioContext는 브라우저 규칙상 사용자 입력 뒤에 만들어야 하므로 unlock()에서 늦게 만든다.
 */
export class AudioBandRouter {
  private readonly hooks = new Map<string, ISoundHook>();
  private readonly unsubscribers: Unsubscribe[] = [];
  private band: AudioFrequencyBand = AudioFrequencyBand.Stage1_HighCrispOnly;
  private ctx: AudioContext | null = null;
  private highpasses: BiquadFilterNode[] = [];
  private lowpass: BiquadFilterNode | null = null;
  private bandGain: GainNode | null = null;

  private readonly logger: ILogger;

  constructor(bus: GameEventBus, logger: ILogger = console) {
    this.logger = logger;
    this.unsubscribers.push(bus.subscribe('ActiveRigChanged', (event) => this.setBand(bandForRigStage(event.stage))));
  }

  get currentBand(): AudioFrequencyBand {
    return this.band;
  }

  /** 대역 체인의 입구 (첫 하이패스 단). 절차적 합성기가 직접 이어 붙일 때 쓴다. 잠금 해제 전에는 null. */
  get inputNode(): AudioNode | null {
    return this.highpasses[0] ?? this.lowpass;
  }

  get isUnlocked(): boolean {
    return this.ctx !== null;
  }

  /** 첫 클릭·키 입력 때 불러 AudioContext를 만든다. */
  unlock(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.buildChain(this.ctx);
      this.applyBand(true);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  registerHook(hook: ISoundHook): Unsubscribe {
    if (this.hooks.has(hook.cueId)) throw new Error(`[AudioBandRouter] 이미 등록된 사운드 큐: ${hook.cueId}`);
    this.hooks.set(hook.cueId, hook);
    return () => {
      if (this.hooks.get(hook.cueId) === hook) this.hooks.delete(hook.cueId);
    };
  }

  /** 등록된 큐를 현재 대역으로 재생한다. 아직 잠금 해제 전이면 조용히 건너뛴다. */
  trigger(cueId: string, context: Omit<SoundCueContext, 'band'>): boolean {
    const hook = this.hooks.get(cueId);
    if (!hook) {
      this.logger.warn(`[AudioBandRouter] 등록되지 않은 사운드 큐: ${cueId}`);
      return false;
    }
    if (!this.ctx || !this.highpasses[0]) return false;
    hook.play(this.ctx, this.highpasses[0], { ...context, band: this.band });
    return true;
  }

  setBand(band: AudioFrequencyBand): void {
    if (band === this.band) return;
    this.band = band;
    if (this.ctx) this.rebuildHighpassStages(this.ctx);
    this.applyBand(false);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.hooks.clear();
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
    this.highpasses = [];
    this.lowpass = null;
    this.bandGain = null;
  }

  private buildChain(ctx: AudioContext): void {
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.Q.value = Math.SQRT1_2;
    this.bandGain = ctx.createGain();
    this.lowpass.connect(this.bandGain).connect(ctx.destination);
    this.rebuildHighpassStages(ctx);
  }

  /** 단계마다 하이패스 단 수가 다르므로 체인 앞부분을 다시 엮는다. */
  private rebuildHighpassStages(ctx: AudioContext): void {
    if (!this.lowpass) return;
    const profile = AUDIO_BAND_PROFILES[this.band];
    const previous = this.highpasses;
    const stages: BiquadFilterNode[] = [];
    for (let i = 0; i < profile.highpassStages; i++) {
      const filter = previous[i] ?? ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.Q.value = Math.SQRT1_2;
      filter.disconnect();
      stages.push(filter);
    }
    for (const extra of previous.slice(profile.highpassStages)) extra.disconnect();
    stages.forEach((filter, i) => filter.connect(i + 1 < stages.length ? stages[i + 1] : this.lowpass!));
    // 기존 첫 단에 연결돼 있던 훅 소스는 그대로 첫 단(재사용된 노드)으로 들어온다.
    this.highpasses = stages;
  }

  private applyBand(immediate: boolean): void {
    if (!this.ctx || !this.lowpass || !this.bandGain) return;
    const profile = AUDIO_BAND_PROFILES[this.band];
    const t = this.ctx.currentTime;
    const set = (param: AudioParam, value: number) => {
      if (immediate) param.setValueAtTime(value, t);
      else param.setTargetAtTime(value, t, BAND_GLIDE_SEC);
    };
    for (const filter of this.highpasses) set(filter.frequency, profile.highpassHz);
    set(this.lowpass.frequency, profile.lowpassHz);
    set(this.bandGain.gain, profile.gain);
  }
}
```

## 새 파일 — `src/Audio/Stage1ChiselAudio.ts` (144줄)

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
    const offset = this.rng() * 0.8;
    src.start(when, offset);
    src.stop(when + attack + duration + 0.02);
  }
}
```

## 수정 — `src/Core/Events/GameEvents.ts` (94줄)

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
}

export type GameEventKey = keyof GameEventMap;
```

## 새 파일 — `src/Core/Formulas/HarvestFormulas.ts` (136줄)

```ts
/**
 * Step 3 채굴(타격·파쇄·수거) 원본 수식. 모든 값은 설정 JSON의 계수로 런타임 계산한다.
 * three·Rapier에 의존하지 않는 순수 함수라 검증기에서 그대로 확인할 수 있다.
 */

export interface Vec3Mutable {
  x: number;
  y: number;
  z: number;
}

/** 연타 주기(초) = 1 / HitsPerSec(lv). 홀드 입력도 이 주기로 끊어진 개별 스트로크가 된다. */
export function evaluateStrikeIntervalSec(hitsPerSec: number): number {
  if (!Number.isFinite(hitsPerSec) || hitsPerSec <= 0) throw new RangeError(`HitsPerSec는 0보다 커야 합니다: ${hitsPerSec}`);
  return 1 / hitsPerSec;
}

/**
 * 내구도 비율 r → 균열 단계.
 * r ≥ 1: 0(무손상) · r ≤ 0: crackStages(파열) · 그 사이: 1 ~ crackStages−1 (높을수록 깊은 균열).
 * crackStages = 3이면 0.5 < r < 1 → 1, 0 < r ≤ 0.5 → 2, r ≤ 0 → 3.
 */
export function evaluateCrackStage(durabilityRatio: number, crackStages: number): number {
  if (!Number.isInteger(crackStages) || crackStages < 2) throw new RangeError(`crackStages는 2 이상의 정수여야 합니다: ${crackStages}`);
  const eps = 1e-9;
  if (durabilityRatio >= 1 - eps) return 0;
  if (durabilityRatio <= eps) return crackStages;
  const visibleStages = crackStages - 1;
  return 1 + Math.min(visibleStages - 1, Math.floor((1 - durabilityRatio) * visibleStages + eps));
}

/** 치즐 파워 레벨 → 시각·기능 티어 (Tier 2·3 해금 레벨은 설정값). */
export function evaluateChiselTier(powerLevel: number, tier2UnlockLevel: number, tier3UnlockLevel: number): 1 | 2 | 3 {
  if (powerLevel >= tier3UnlockLevel) return 3;
  if (powerLevel >= tier2UnlockLevel) return 2;
  return 1;
}

/** Tier 3 열기 전이 피해 = 타격 피해 × 전이 비율. */
export function evaluateSplashDamage(strikeDamage: number, splashDamageRatio: number): number {
  return strikeDamage * splashDamageRatio;
}

/** 전이 범위 판정: 타격점에서 노드 중심까지 거리가 반경 이내인지. */
export function isWithinSplashRadius(distanceMeters: number, splashRadiusMeters: number): boolean {
  return distanceMeters <= splashRadiusMeters;
}

export interface ShardLaunchParams {
  readonly radialImpulseMin: number;
  readonly radialImpulseMax: number;
  readonly upwardImpulseBias: number;
}

/**
 * 파편 발사 속도 변화(질량당 충격량, m/s).
 * 방향 = normalize(바깥(수평 단위) + 위 × upwardBias), 크기 = lerp(min, max, u).
 * upwardBias는 수평 1 대비 위쪽 성분 비율 (1.8 → 약 61° 위로 솟는 '바사삭' 분수).
 * 파편 크기와 무관하게 같은 느낌을 내려고 충격량을 질량으로 나눈 속도 변화로 쓴다.
 */
export function evaluateShardLaunchVelocity(
  outward: { readonly x: number; readonly z: number },
  u01: number,
  params: ShardLaunchParams,
  out: Vec3Mutable,
): Vec3Mutable {
  const len = Math.hypot(outward.x, outward.z);
  const dx = len > 1e-6 ? outward.x / len : 1;
  const dz = len > 1e-6 ? outward.z / len : 0;
  const speed = params.radialImpulseMin + (params.radialImpulseMax - params.radialImpulseMin) * clamp01(u01);
  const norm = Math.hypot(1, params.upwardImpulseBias);
  out.x = (dx / norm) * speed;
  out.y = (params.upwardImpulseBias / norm) * speed;
  out.z = (dz / norm) * speed;
  return out;
}

export interface MagnetParams {
  readonly magnetAccel: number;
  readonly magnetMaxSpeed: number;
  /** 목표 방향에 수직인 속도 성분 감쇠 계수(1/s). 궤도를 돌지 않고 곡선으로 빨려 들게 한다. */
  readonly lateralDampingLambda: number;
}

/**
 * 자석 흡입 한 틱 (반-암시적 오일러).
 * a = 목표 방향 × magnetAccel, v ← v + a·dt, 수직 성분 감쇠, |v| ≤ magnetMaxSpeed, p ← p + v·dt.
 * 처음 팝콘 속도가 남아 있어 직선이 아니라 곡선으로 빨려 든다. 남은 거리를 돌려준다.
 */
export function stepMagnetPull(position: Vec3Mutable, velocity: Vec3Mutable, target: { readonly x: number; readonly y: number; readonly z: number }, params: MagnetParams, dt: number): number {
  let dx = target.x - position.x;
  let dy = target.y - position.y;
  let dz = target.z - position.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-6) return 0;
  dx /= dist;
  dy /= dist;
  dz /= dist;
  velocity.x += dx * params.magnetAccel * dt;
  velocity.y += dy * params.magnetAccel * dt;
  velocity.z += dz * params.magnetAccel * dt;
  // 목표 방향 성분과 수직 성분으로 나눠 수직 성분만 감쇠
  const along = velocity.x * dx + velocity.y * dy + velocity.z * dz;
  const keep = Math.exp(-params.lateralDampingLambda * dt);
  velocity.x = dx * along + (velocity.x - dx * along) * keep;
  velocity.y = dy * along + (velocity.y - dy * along) * keep;
  velocity.z = dz * along + (velocity.z - dz * along) * keep;
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
  if (speed > params.magnetMaxSpeed) {
    const s = params.magnetMaxSpeed / speed;
    velocity.x *= s;
    velocity.y *= s;
    velocity.z *= s;
  }
  // 한 틱에 목표를 지나치지 않게 이동 거리 제한
  const travel = Math.min(Math.hypot(velocity.x, velocity.y, velocity.z) * dt, dist);
  const vlen = Math.hypot(velocity.x, velocity.y, velocity.z) || 1;
  position.x += (velocity.x / vlen) * travel;
  position.y += (velocity.y / vlen) * travel;
  position.z += (velocity.z / vlen) * travel;
  return Math.hypot(target.x - position.x, target.y - position.y, target.z - position.z);
}

/** 연속 수거 콤보 피치 배율 = 2^(콤보/12) (한 번 수거할 때마다 반음씩 상승, 최대 한 옥타브). */
export function evaluateComboPitchRatio(comboIndex: number, maxSemitones = 12): number {
  return Math.pow(2, Math.min(Math.max(0, comboIndex), maxSemitones) / 12);
}

/** 균일 분포 정수 [min, max]. */
export function evaluateRandomCount(min: number, max: number, u01: number): number {
  return min + Math.min(max - min, Math.floor(clamp01(u01) * (max - min + 1)));
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
```

## 새 파일 — `src/Core/Formulas/SeededRandom.ts` (17줄)

```ts
/** 결정적 의사난수 (mulberry32). 같은 seed면 같은 수열 — 절차적 형상·검증 재현에 쓴다. */
export type RandomSource = () => number;

export function createSeededRandom(seed: number): RandomSource {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomRange(rng: RandomSource, min: number, max: number): number {
  return min + (max - min) * rng();
}
```

## 수정 — `src/Core/Formulas/index.ts` (4줄)

```ts
export * from './FormulaEvaluator.ts';
export * from './FormulaDefinition.ts';
export * from './Damping.ts';
export * from './HarvestFormulas.ts';
```

## 새 파일 — `src/Core/Physics/CollisionGroups.ts` (45줄)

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
export const GROUPS_DRONE = interactionGroups(L.Drone, L.World | L.BreakableNode);
/** 파괴 노드 (용암 기포·잔해). */
export const GROUPS_BREAKABLE_NODE = interactionGroups(L.BreakableNode, L.World | L.Drone | L.Shard);
/** 파쇄 파편: 지형·노드·다른 파편과만 부딪힌다. */
export const GROUPS_SHARD = interactionGroups(L.Shard, L.World | L.BreakableNode | L.Shard);
/** 질의용: 지형만 / 노드만 / 지형+노드. */
export const QUERY_WORLD_ONLY = interactionGroups(0xffff, L.World);
export const QUERY_NODES_ONLY = interactionGroups(0xffff, L.BreakableNode);
export const QUERY_WORLD_AND_NODES = interactionGroups(0xffff, L.World | L.BreakableNode);
```

## 새 파일 — `src/Core/Physics/index.ts` (1줄)

```ts
export * from './CollisionGroups.ts';
```

## 새 파일 — `src/Data/Configs/ChiselHarvestConfig.ts` (194줄)

```ts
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
```

## 새 파일 — `src/Data/Configs/VolcanicNodeConfig.ts` (92줄)

```ts
import { RawMaterialType } from '../Enums/index.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import rawNodes from './volcanic_nodes.config.json' with { type: 'json' };

/** 1단계 파괴 오브젝트 정의 (volcanic_nodes.config.json). */
export interface NodeDropConfig {
  readonly materialType: RawMaterialType;
  readonly minCount: number;
  readonly maxCount: number;
  /** 적재함에서 원석 1개가 차지하는 무게. */
  readonly unitWeight: number;
}

export interface VolcanicNodeTypeConfig {
  readonly nodeTypeId: string;
  readonly displayName: string;
  readonly heightMeters: number;
  readonly radiusMeters: number;
  readonly maxDurability: number;
  readonly requiredToolTier: number;
  readonly revealsCivilizationFloor: boolean;
  readonly drops: readonly NodeDropConfig[];
}

export interface VolcanicNodesConfig {
  readonly nodes: readonly VolcanicNodeTypeConfig[];
}

const MATERIALS = Object.values(RawMaterialType) as string[];

export function parseVolcanicNodesConfig(raw: unknown): VolcanicNodesConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const nodes = v.array(r.nodes, 'nodes').map((item, i): VolcanicNodeTypeConfig => {
    const path = `nodes[${i}]`;
    const n = v.section(item, path);
    const drops = v.array(n.drops, `${path}.drops`).map((d, k): NodeDropConfig => {
      const dp = `${path}.drops[${k}]`;
      const o = v.section(d, dp);
      const materialType = v.string(o.materialType, `${dp}.materialType`);
      if (!MATERIALS.includes(materialType)) v.issues.push(`${dp}.materialType: 알 수 없는 원자재 ${materialType}`);
      if (materialType === RawMaterialType.PetrifiedPart) v.issues.push(`${dp}: 석화 파츠는 드롭 테이블이 아니라 노드 배치(partId)로 지정합니다`);
      const minCount = v.number(o.minCount, `${dp}.minCount`, 0, 99);
      const maxCount = v.number(o.maxCount, `${dp}.maxCount`, 0, 99);
      const unitWeight = v.number(o.unitWeight, `${dp}.unitWeight`, 1, 99);
      if (!Number.isInteger(minCount) || !Number.isInteger(maxCount) || !Number.isInteger(unitWeight)) v.issues.push(`${dp}: 수량·무게는 정수여야 합니다`);
      if (minCount > maxCount) v.issues.push(`${dp}: minCount ≤ maxCount여야 합니다`);
      return { materialType: materialType as RawMaterialType, minCount, maxCount, unitWeight };
    });
    return {
      nodeTypeId: v.string(n.nodeTypeId, `${path}.nodeTypeId`),
      displayName: v.string(n.displayName, `${path}.displayName`),
      heightMeters: v.number(n.heightMeters, `${path}.heightMeters`, 0.05, 5),
      radiusMeters: v.number(n.radiusMeters, `${path}.radiusMeters`, 0.05, 5),
      maxDurability: v.positive(n.maxDurability, `${path}.maxDurability`),
      requiredToolTier: v.number(n.requiredToolTier, `${path}.requiredToolTier`, 1, 3),
      revealsCivilizationFloor: v.boolean(n.revealsCivilizationFloor, `${path}.revealsCivilizationFloor`),
      drops,
    };
  });

  // 교차 규칙: ID 중복 금지, 같은 원자재는 어느 노드에서 나와도 같은 무게
  const ids = new Set<string>();
  const weights = new Map<string, number>();
  for (const node of nodes) {
    if (ids.has(node.nodeTypeId)) v.issues.push(`nodeTypeId 중복: ${node.nodeTypeId}`);
    ids.add(node.nodeTypeId);
    for (const drop of node.drops) {
      const known = weights.get(drop.materialType);
      if (known !== undefined && known !== drop.unitWeight) {
        v.issues.push(`${drop.materialType}의 unitWeight가 노드마다 다릅니다 (${known} vs ${drop.unitWeight})`);
      }
      weights.set(drop.materialType, drop.unitWeight);
    }
  }

  v.finish('volcanic_nodes.config.json');
  return deepFreeze({ nodes });
}

let cached: VolcanicNodesConfig | null = null;

export function loadVolcanicNodesConfig(): VolcanicNodesConfig {
  cached ??= parseVolcanicNodesConfig(rawNodes);
  return cached;
}

export function findNodeType(config: VolcanicNodesConfig, nodeTypeId: string): VolcanicNodeTypeConfig {
  const found = config.nodes.find((n) => n.nodeTypeId === nodeTypeId);
  if (!found) throw new Error(`파괴 오브젝트 정의가 없습니다: ${nodeTypeId}`);
  return found;
}
```

## 새 파일 — `src/Data/Configs/chisel_harvest.config.json` (63줄)

```json
{
  "targeting": {
    "minReachMeters": 0.9,
    "maxReachMeters": 2.2,
    "horizonAssistPitchMinDeg": -22.0,
    "horizonAssistPitchMaxDeg": 12.0,
    "horizonAssistDownwardOffsetDeg": 14.5,
    "assistSphereRadiusMeters": 0.45,
    "assistSweepStepMeters": 0.2,
    "scoreWeightDistance": 0.35,
    "scoreWeightAlignment": 0.45,
    "scoreWeightCracked": 0.2
  },
  "impactFeel": {
    "hitstopDurationSec": 0.018,
    "cameraPunchPosMeters": 0.012,
    "cameraPunchPitchDeg": 0.55,
    "shatterPunchMultiplier": 1.85,
    "crackStages": 3,
    "cameraPunchRecoveryLambda": 26.0,
    "chipCountPerStrike": 4,
    "sparkCountPerStrike": 14
  },
  "shatterPhysics": {
    "shardPoolSize": 96,
    "shardsPerNodeMin": 9,
    "shardsPerNodeMax": 14,
    "radialImpulseMin": 2.6,
    "radialImpulseMax": 5.2,
    "upwardImpulseBias": 1.8,
    "angularImpulseMax": 9.0,
    "shardLifetimeSec": 1.6,
    "shardFadeDurationSec": 0.45,
    "shardSizeRatio": 0.26
  },
  "orePickup": {
    "popUpDelaySec": 0.28,
    "popUpVelocityYMin": 2.8,
    "popUpVelocityYMax": 4.1,
    "popUpSpreadRadius": 0.55,
    "magnetAccel": 28.0,
    "magnetMaxSpeed": 16.0,
    "collectDistanceMeters": 0.28,
    "intakeOffsetMeters": 0.25,
    "magnetLateralDampingLambda": 3.5,
    "orePoolSize": 64,
    "comboWindowSec": 0.6,
    "strandedRecheckSec": 0.25,
    "cargoFullAlertCooldownSec": 1.2
  },
  "tierEvolution": {
    "tier2UnlockPowerLevel": 4,
    "tier3UnlockPowerLevel": 7,
    "tier3SplashRadiusMeters": 1.45,
    "tier3SplashDamageRatio": 0.35
  },
  "audio": {
    "stage1HighPassCutoffHz": 140,
    "highPassQ": 0.7,
    "pitchJitterRange": 0.08,
    "masterGain": 0.55
  }
}
```

## 수정 — `src/Data/Configs/index.ts` (6줄)

```ts
export type * from './ConfigSchema.ts';
export * from './ConfigLoader.ts';
export * from './ConfigValidator.ts';
export * from './DroneRigConfig.ts';
export * from './ChiselHarvestConfig.ts';
export * from './VolcanicNodeConfig.ts';
```

## 새 파일 — `src/Data/Configs/volcanic_nodes.config.json` (41줄)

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
    }
  ]
}
```

## 수정 — `src/Data/Models/CargoHold.ts` (114줄)

```ts
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { BULK_RAW_MATERIALS, isBulkRawMaterial } from '../Enums/index.ts';
import type { ExosuitPartId, RawMaterialType } from '../Enums/index.ts';

export interface CargoSnapshot {
  readonly raw: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly parts: readonly ExosuitPartId[];
}

/**
 * 드론 적재함 런타임 모델.
 * - 일반 원자재는 maxCapacity(용량 업그레이드 수식 결과) 안에서만 받는다.
 * - Step 3: 적재 부하 = Σ(수량 × 단위 무게). 흑요석처럼 무거운 원석은 칸을 더 차지한다.
 * - 석화 파츠는 별도 파츠 칸에 들어가며 용량을 차지하지 않는다.
 *   적재함이 가득 차 핵심 파츠를 못 주워 진행이 막히는 상황을 막기 위해서다.
 */
export class CargoHold {
  private readonly raw = new Map<RawMaterialType, number>();
  private load = 0;
  private readonly parts: ExosuitPartId[] = [];
  private capacity: number;
  private readonly bus: GameEventBus;

  constructor(bus: GameEventBus, maxCapacity: number) {
    this.bus = bus;
    this.capacity = CargoHold.validateCapacity(maxCapacity);
  }

  get maxCapacity(): number {
    return this.capacity;
  }

  /** 현재 적재 부하 (수량 × 단위 무게의 합). */
  get currentLoad(): number {
    return this.load;
  }

  get freeSpace(): number {
    return Math.max(0, this.capacity - this.currentLoad);
  }

  get carriedParts(): readonly ExosuitPartId[] {
    return this.parts;
  }

  amountOf(type: RawMaterialType): number {
    return this.raw.get(type) ?? 0;
  }

  setMaxCapacity(maxCapacity: number): void {
    this.capacity = CargoHold.validateCapacity(maxCapacity);
    this.publish();
  }

  /** 이 무게를 더 실을 수 있는지. */
  canFit(weight: number): boolean {
    return this.load + weight <= this.capacity;
  }

  /** 일반 원자재를 싣는다. 실제로 실은 수량을 돌려준다 (용량 초과분은 버려짐). */
  tryAddRaw(type: RawMaterialType, amount: number, unitWeight = 1): number {
    if (!isBulkRawMaterial(type)) {
      throw new Error('[CargoHold] PetrifiedPart는 tryAddPart(partId)로 실어야 합니다.');
    }
    if (!Number.isInteger(amount) || amount <= 0) return 0;
    if (!Number.isInteger(unitWeight) || unitWeight <= 0) throw new RangeError(`단위 무게는 1 이상의 정수여야 합니다: ${unitWeight}`);
    const accepted = Math.min(amount, Math.floor(this.freeSpace / unitWeight));
    if (accepted === 0) return 0;
    this.raw.set(type, this.amountOf(type) + accepted);
    this.load += accepted * unitWeight;
    this.publish();
    return accepted;
  }

  tryAddPart(partId: ExosuitPartId): boolean {
    if (this.parts.includes(partId)) return false;
    this.parts.push(partId);
    this.publish();
    return true;
  }

  snapshot(): CargoSnapshot {
    const raw: Partial<Record<RawMaterialType, number>> = {};
    for (const type of BULK_RAW_MATERIALS) {
      const amount = this.amountOf(type);
      if (amount > 0) raw[type] = amount;
    }
    return Object.freeze({ raw: Object.freeze(raw), parts: Object.freeze([...this.parts]) });
  }

  /** 적재물을 모두 꺼내고 비운다 (귀환 처리용). */
  drainAll(): CargoSnapshot {
    const snapshot = this.snapshot();
    this.raw.clear();
    this.load = 0;
    this.parts.length = 0;
    this.publish();
    return snapshot;
  }

  /** 현재 적재 상태를 다시 발행한다 (화면이 새로 구독했을 때 첫 값 동기화용). */
  announce(): void {
    this.publish();
  }

  private publish(): void {
    this.bus.publish('CargoUpdated', { currentLoad: this.currentLoad, maxCapacity: this.capacity });
  }

  private static validateCapacity(value: number): number {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`적재 용량이 잘못되었습니다: ${value}`);
    return Math.floor(value);
  }
}
```

## 새 파일 — `src/Debug/AudioSpectrumProbe.ts` (118줄)

```ts
/**
 * 1단계 치즐 효과음 주파수 검사 (브라우저 전용, OfflineAudioContext).
 * 각 효과음을 실제 합성 그래프(→ 140Hz 하이패스) 그대로 오프라인 렌더하고 FFT로
 * 140Hz 아래 에너지 비율·피크 주파수를 잰다. 서브베이스가 새지 않는지 확인용.
 */
import { createSeededRandom } from '../Core/Formulas/SeededRandom.ts';
import type { ChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { Stage1ChiselAudio } from '../Audio/Stage1ChiselAudio.ts';

export interface SpectrumReport {
  readonly sound: string;
  readonly totalEnergy: number;
  /** 140Hz 미만 에너지 / 전체. */
  readonly below140Ratio: number;
  /** 80Hz 미만 에너지 / 전체. */
  readonly below80Ratio: number;
  readonly peakHz: number;
  readonly durationSec: number;
}

const SAMPLE_RATE = 48000;
const FFT_SIZE = 32768;

function fftMagnitudes(signal: Float32Array): Float64Array {
  const n = FFT_SIZE;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < Math.min(n, signal.length); i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)); // 한 창
    re[i] = signal[i] * w;
  }
  // 비트 반전 + 반복 radix-2
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
      }
    }
  }
  const mags = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) mags[i] = re[i] * re[i] + im[i] * im[i];
  return mags;
}

async function renderOne(config: ChiselHarvestConfig['audio'], play: (a: Stage1ChiselAudio) => void): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.ceil(SAMPLE_RATE * 0.68), SAMPLE_RATE);
  const synth = new Stage1ChiselAudio(ctx, ctx.destination, config, createSeededRandom(99));
  play(synth);
  const buffer = await ctx.startRendering();
  return buffer.getChannelData(0);
}

export async function probeStage1Spectrum(config: ChiselHarvestConfig['audio']): Promise<SpectrumReport[]> {
  const sounds: Array<[string, (a: Stage1ChiselAudio) => void]> = [
    ['playChiselStrike(1)', (a) => a.playChiselStrike(1, 0.01)],
    ['playChiselStrike(2)', (a) => a.playChiselStrike(2, 0.01)],
    ['playNodeShatter()', (a) => a.playNodeShatter(0.01)],
    ['playOreCollect(0)', (a) => a.playOreCollect(0, 0.01)],
    ['playOreCollect(5)', (a) => a.playOreCollect(5, 0.01)],
    ['playCargoFullBuzz()', (a) => a.playCargoFullBuzz(0.01)],
  ];
  const binHz = SAMPLE_RATE / FFT_SIZE;
  const reports: SpectrumReport[] = [];
  for (const [name, play] of sounds) {
    const data = await renderOne(config, play);
    const mags = fftMagnitudes(data);
    let total = 0;
    let below140 = 0;
    let below80 = 0;
    let peak = 0;
    let peakBin = 0;
    for (let i = 1; i < mags.length; i++) {
      const f = i * binHz;
      total += mags[i];
      if (f < 140) below140 += mags[i];
      if (f < 80) below80 += mags[i];
      if (mags[i] > peak) {
        peak = mags[i];
        peakBin = i;
      }
    }
    let last = 0;
    for (let i = data.length - 1; i >= 0; i--) {
      if (Math.abs(data[i]) > 1e-4) {
        last = i;
        break;
      }
    }
    reports.push({
      sound: name,
      totalEnergy: total,
      below140Ratio: total > 0 ? below140 / total : 0,
      below80Ratio: total > 0 ? below80 / total : 0,
      peakHz: peakBin * binHz,
      durationSec: last / SAMPLE_RATE - 0.01,
    });
  }
  return reports;
}
```

## 수정 — `src/Debug/Step2DebugHarness.ts` (277줄)

```ts
/**
 * Step 2 브라우저 디버그 하네스 (개발 빌드 전용).
 * 단축키 — 1/2/3: 치즐 티어 · G: 게이지 100%↔15% · H: 구역 열기 1.0→1.6→2.5 · C: 적재 +4 · X: 적재 비움
 *          T: 카메라 Y 텔레메트리 그래프 · 클릭: 시선 잠금 / 잠긴 뒤 클릭 = 타격 반동 (Shift = 파쇄 타격)
 * 게이지·열기·적재 값은 실제 시스템(Step 5 이후) 대신 EventBus로 발행해 HUD·후처리가 구독만으로 반응하는지 본다.
 * 자동 점검용 API: window.__volcano.debug
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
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
    this.publishGauge(1);
    deps.cargo.announce();
    deps.bus.publish('ZoneHeatChanged', { zoneId: deps.balance.zones[0].id, heatMultiplier: deps.balance.zones[0].heatMultiplier });
    this.installDebugApi();
  }

  /** 링크 → 출격 (BUNKER_FPS → DRONE_LINK_TRANSITION → DRONE_SORTIE_FPV). Step 6 콘솔 연출 대신 즉시 전환. */
  startSortie(): void {
    const { gsm, rigs } = this.d;
    if (gsm.current === GameState.DRONE_SORTIE_FPV) return;
    rigs.activate(RigStage.Stage1_Drone, DRONE_SPAWN);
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
        this.publishGauge(this.gaugeLow ? 0.15 : 1);
        break;
      case 'KeyH': {
        const zones = this.d.balance.zones;
        this.heatIndex = (this.heatIndex + 1) % zones.length;
        this.d.bus.publish('ZoneHeatChanged', { zoneId: zones[this.heatIndex].id, heatMultiplier: zones[this.heatIndex].heatMultiplier });
        break;
      }
      case 'KeyC':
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
        · G 게이지 15% · H 구역 열기 · C/F/X 적재 +4/가득/비움 · T 카메라 그래프 · \` 검증 결과</div>`;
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
        d.drone.activateRig({ position: { x, y: 0, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: 0 });
        d.drone.setMovementEnabled(d.gsm.current === GameState.DRONE_SORTIE_FPV);
      },
      telemetry: () => ({ ...d.drone.cameraRig.lastTelemetry, groundY: d.drone.interpolatedGroundY, roll: d.drone.cameraRig.roll, speed: d.drone.horizontalSpeed }),
      history: () => this.history.slice(),
      setTier: (tier: ChiselTier) => d.viewmodel.setChiselTier(tier),
      viewmodel: () => d.viewmodel.getState(),
      setGauge: (ratio: number) => {
        this.gaugeLow = ratio <= d.balance.gauge.warningThresholdRatio;
        this.publishGauge(ratio);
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

## 수정 — `src/Debug/Step2TestRange.ts` (88줄)

```ts
/**
 * Step 2 검증용 화이트박스 시험장. (Step 4의 실제 외부 구역과는 별개인 디버그 전용 장면)
 * 배치 정의(LAYOUT)를 물리(Rapier)와 화면(three)이 함께 쓰므로 Node 검증기와 브라우저가 같은 지형을 본다.
 * 좌표: 벙커 해치 = 원점, 개척 방향 = −Z.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../Core/Contracts/CommonTypes.ts';
import { GROUPS_WORLD } from '../Core/Physics/CollisionGroups.ts';

type RapierModule = typeof RAPIER;

export interface BoxSpec {
  readonly id: string;
  /** 바닥 중심 (y = 밑면 높이). */
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly kind: 'step' | 'block';
}

export interface RampSpec {
  readonly id: string;
  readonly x: number;
  /** 경사 시작(낮은 쪽) Z. −Z 방향으로 올라간다. */
  readonly zStart: number;
  readonly width: number;
  readonly length: number;
  readonly angleDeg: number;
}

export const BUNKER_HATCH_POSITION: Vec3Like = Object.freeze({ x: 0, y: 0, z: 0 });
export const DRONE_SPAWN = Object.freeze({ position: { x: 0, y: 0, z: -4 }, yawRad: 0, pitchRad: -0.12 });

export const TEST_RANGE_LAYOUT = Object.freeze({
  steps: [
    // 메인 레인: 0.15m 단차 (검증 2)
    { id: 'Step015', x: 0, z: -10.5, width: 3, depth: 3, height: 0.15, kind: 'step' },
    { id: 'Step010', x: 4.5, z: -10.5, width: 3, depth: 3, height: 0.1, kind: 'step' },
    { id: 'Step017', x: -4.5, z: -10.5, width: 3, depth: 3, height: 0.17, kind: 'step' },
    // 넘을 수 없어야 하는 0.25m 턱
    { id: 'Ledge025', x: -9, z: -10.5, width: 3, depth: 3, height: 0.25, kind: 'block' },
  ] satisfies BoxSpec[],
  ramps: [
    { id: 'Ramp20', x: 10, zStart: -7, width: 3, length: 6, angleDeg: 20 },
    { id: 'Ramp45', x: -14, zStart: -7, width: 3, length: 3, angleDeg: 45 },
  ] satisfies RampSpec[],
});

/** 시험장 충돌체를 만든다 (Node 검증기와 브라우저 공용). */
export function buildTestRangePhysics(R: RapierModule, world: RAPIER.World): void {
  // 모든 정적 지형은 World 충돌 그룹 (드론·노드·파편과 부딪힘)
  const add = (desc: RAPIER.ColliderDesc) => world.createCollider(desc.setCollisionGroups(GROUPS_WORLD).setSolverGroups(GROUPS_WORLD));
  // 지면: 윗면 y = 0
  add(R.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0));
  for (const s of TEST_RANGE_LAYOUT.steps) {
    add(R.ColliderDesc.cuboid(s.width / 2, s.height / 2, s.depth / 2).setTranslation(s.x, s.height / 2, s.z));
  }
  for (const r of TEST_RANGE_LAYOUT.ramps) {
    const pose = rampPose(r);
    add(
      R.ColliderDesc.cuboid(r.width / 2, pose.thickness / 2, r.length / 2)
        .setTranslation(pose.center.x, pose.center.y, pose.center.z)
        .setRotation(pose.quaternion),
    );
  }
  // 벙커 외벽 (드론이 해치 뒤로 통과하지 못하게)
  add(R.ColliderDesc.cuboid(6, 2, 3).setTranslation(0, 2, 4));
}

/** 경사판의 중심·회전. 경사면 윗면이 zStart에서 지면(y=0)과 맞닿는다. */
export function rampPose(r: RampSpec): {
  center: Vec3Like;
  quaternion: { x: number; y: number; z: number; w: number };
  thickness: number;
} {
  const a = (r.angleDeg * Math.PI) / 180;
  const thickness = 0.4;
  // 경사면 윗면 중앙점
  const topMid = { x: r.x, y: Math.sin(a) * (r.length / 2), z: r.zStart - Math.cos(a) * (r.length / 2) };
  // 윗면 법선 (−Z로 올라가는 경사: 법선은 +Z 쪽으로 기움)
  const normal = { y: Math.cos(a), z: Math.sin(a) };
  const center = { x: topMid.x, y: topMid.y - normal.y * (thickness / 2), z: topMid.z - normal.z * (thickness / 2) };
  // X축 기준 +a 회전 (앞(−Z) 끝이 올라감)
  const half = a / 2;
  return { center, quaternion: { x: Math.sin(half), y: 0, z: 0, w: Math.cos(half) }, thickness };
}
```

## 수정 — `src/Debug/Step2TestRangeVisuals.ts` (208줄)

```ts
import * as THREE from 'three';
import { createTokenMaterial } from '../Data/VisualTokens/TokenMaterials.ts';
import { VolcanicPaletteTokens } from '../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { BUNKER_HATCH_POSITION, TEST_RANGE_LAYOUT, rampPose } from './Step2TestRange.ts';

export interface TestRangeVisuals {
  readonly root: THREE.Group;
  /** 안테나 유도등 점멸 등 시간 연출. */
  update(timeSec: number): void;
}

/**
 * 시험장 화면 구성 (브라우저 전용: 캔버스 텍스처 사용).
 * 0.8m 낮은 시점에서도 방향을 잃지 않도록 벙커 유도 안테나(점멸 적색등), 매몰 송전탑, 화산 능선을 지평선 위에 둔다.
 */
export function buildTestRangeVisuals(): TestRangeVisuals {
  const root = new THREE.Group();
  root.name = 'Step2TestRange';

  // ── 화산재 지면: 밝은 아이보리 + 절차적 재 질감 (이동감 확보) ──
  const ashTexture = createAshTexture();
  ashTexture.wrapS = ashTexture.wrapT = THREE.RepeatWrapping;
  ashTexture.repeat.set(90, 90);
  ashTexture.colorSpace = THREE.SRGBColorSpace;
  const groundMaterial = createTokenMaterial('AshTerrainLight', { colorT: 0.85, surfaceT: 0.6 });
  groundMaterial.map = ashTexture;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), groundMaterial);
  ground.name = 'AshGround';
  root.add(ground);

  // ── 구 문명 바닥 판재 단차 (슬레이트 + 노란 안전선) ──
  const slate = createTokenMaterial('ExposedCivilizationFloor', { surfaceT: 0.4 });
  const stripe = createTokenMaterial('SafetyStripeYellow');
  for (const s of TEST_RANGE_LAYOUT.steps) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(s.width, s.height, s.depth), slate);
    box.position.set(s.x, s.height / 2, s.z);
    box.name = s.id;
    root.add(box);
    {
      // 앞 모서리 노란 안전선
      const edge = new THREE.Mesh(new THREE.BoxGeometry(s.width, 0.012, 0.12), stripe);
      edge.position.set(s.x, s.height + 0.006, s.z + s.depth / 2 - 0.06);
      root.add(edge);
      root.add(makeLabel(`${Math.round(s.height * 100)}cm`, s.x, s.height + 0.5, s.z + s.depth / 2));
    }
  }
  for (const r of TEST_RANGE_LAYOUT.ramps) {
    const pose = rampPose(r);
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(r.width, pose.thickness, r.length), slate);
    ramp.position.set(pose.center.x, pose.center.y, pose.center.z);
    ramp.quaternion.set(pose.quaternion.x, pose.quaternion.y, pose.quaternion.z, pose.quaternion.w);
    ramp.name = r.id;
    root.add(ramp);
    root.add(makeLabel(`${r.angleDeg}°`, r.x, 1.0, r.zStart + 0.3));
  }

  // (바닥 용암 기포·잔해는 Step 3 파괴 노드 BreakableNodeField가 배치한다)

  // ── 거리 표지 (10m 간격, 노랑·슬레이트 줄무늬 기둥) ──
  for (let m = 10; m <= 60; m += 10) {
    const post = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.12), i % 2 === 0 ? stripe : slate);
      seg.position.y = 0.1 + i * 0.2;
      post.add(seg);
    }
    post.position.set(-2.4, 0, -m);
    root.add(post, makeLabel(`${m}m`, -2.4, 1.5, -m));
  }

  // ── 벙커 + 귀환 해치 ──
  const concrete = new THREE.MeshStandardMaterial({ color: '#9C978F', roughness: 0.85, metalness: 0.05 });
  const bunker = new THREE.Mesh(new THREE.BoxGeometry(12, 4, 6), concrete);
  bunker.position.set(0, 2, 4);
  root.add(bunker);
  const hatchFrame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.3, 0.3), slate);
  hatchFrame.position.set(BUNKER_HATCH_POSITION.x, 0.65, 1.0);
  root.add(hatchFrame);
  const hatchLed = createTokenMaterial('RestorationCyan');
  const hatchStrip = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.05, 0.05), hatchLed);
  hatchStrip.position.set(BUNKER_HATCH_POSITION.x, 1.32, 0.84);
  root.add(hatchStrip);
  for (const x of [-1.35, 1.35]) {
    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 0.32), stripe);
    sideStripe.position.set(x, 0.65, 1.0);
    root.add(sideStripe);
  }

  // ── 대형 유도 안테나 + 점멸 적색 유도등 ──
  const mastMaterial = new THREE.MeshStandardMaterial({ color: '#4A4F57', roughness: 0.6, metalness: 0.6 });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 16, 10), mastMaterial);
  mast.position.set(4, 8, 4);
  root.add(mast);
  for (let i = 1; i <= 3; i++) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.2 - i * 0.4, 0.08, 0.08), mastMaterial);
    arm.position.set(4, 4 + i * 3.4, 4);
    root.add(arm);
  }
  const beaconMaterial = createTokenMaterial('HeatDangerOrange', { colorT: 0, emissiveIntensity: 1.0 });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), beaconMaterial);
  beacon.position.set(4, 16.3, 4);
  root.add(beacon);
  const beaconLight = new THREE.PointLight(VolcanicPaletteTokens.HeatDangerOrange.hex.min, 0, 40, 2);
  beaconLight.position.copy(beacon.position);
  root.add(beaconLight);

  // ── 멀리 매몰 송전탑 실루엣 ──
  root.add(makeTransmissionTower(-38, -120, 30), makeTransmissionTower(26, -175, 34));

  // ── 화산 능선 (지평선) ──
  const ridgeMaterial = new THREE.MeshStandardMaterial({ color: '#857F77', roughness: 1, flatShading: true });
  const ridges: Array<[number, number, number, number]> = [
    [-160, -360, 150, 70],
    [-40, -420, 210, 110],
    [110, -380, 170, 80],
    [240, -330, 120, 55],
  ];
  for (const [x, z, radius, height] of ridges) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 9, 1), ridgeMaterial);
    cone.position.set(x, height / 2 - 2, z);
    cone.rotation.y = x * 0.01;
    root.add(cone);
  }
  // 분화구 열기 (능선 꼭대기 주황 빛)
  const vent = new THREE.Mesh(new THREE.SphereGeometry(9, 12, 8), createTokenMaterial('HeatDangerOrange', { colorT: 0.6, emissiveIntensity: 1.0 }));
  vent.position.set(-40, 106, -420);
  vent.scale.set(1.6, 0.35, 1);
  root.add(vent);

  return {
    root,
    update(timeSec: number) {
      // 1Hz 점멸 (켜짐 40%)
      const on = timeSec % 1 < 0.4;
      beaconMaterial.emissiveIntensity = on ? 1.0 : 0.08;
      beaconLight.intensity = on ? 30 : 0;
    },
  };
}

function makeTransmissionTower(x: number, z: number, height: number): THREE.Group {
  const tower = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: '#4E535B', roughness: 0.7, metalness: 0.5 });
  const legSpread = height * 0.16;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, height, 0.35), material);
    leg.position.set((sx * legSpread) / 2, height / 2, (sz * legSpread) / 2);
    leg.rotation.set(sz * 0.08, 0, -sx * 0.08);
    tower.add(leg);
  }
  for (const [y, w] of [[height * 0.62, height * 0.55], [height * 0.82, height * 0.42], [height * 0.97, height * 0.3]] as const) {
    const crossArm = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, 0.4), material);
    crossArm.position.y = y;
    tower.add(crossArm);
  }
  // 화산재에 반쯤 묻혀 기울어진 탑
  tower.position.set(x, -height * 0.18, z);
  tower.rotation.z = 0.12;
  return tower;
}

function makeLabel(text: string, x: number, y: number, z: number): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(43,47,54,0.8)';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = VolcanicPaletteTokens.SafetyStripeYellow.hex.min;
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 90);
  ctx.fillStyle = '#F0F8FF';
  ctx.font = 'bold 56px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 52);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture }));
  sprite.scale.set(0.9, 0.34, 1);
  sprite.position.set(x, y, z);
  return sprite;
}

/** 시멘트 가루 같은 화산재 질감: 밝은 바탕 위 옅은 얼룩·알갱이 (128px 반복 타일). */
function createAshTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  let seed = 1337;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const g = 228 + Math.floor(rand() * 22);
    ctx.fillStyle = `rgba(${g},${g - 3},${g - 8},0.55)`;
    ctx.beginPath();
    ctx.ellipse(rand() * size, rand() * size, 6 + rand() * 18, 4 + rand() * 12, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 900; i++) {
    const g = 200 + Math.floor(rand() * 55);
    ctx.fillStyle = `rgb(${g},${g - 2},${g - 6})`;
    ctx.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
  }
  return new THREE.CanvasTexture(canvas);
}
```

## 새 파일 — `src/Debug/Step3HarvestHarness.ts` (168줄)

```ts
/**
 * Step 3 브라우저 디버그 하네스 (개발 빌드 전용).
 * 단축키 — 1/2/3: ChiselPower Lv.1/4/7 (Tier 1/2/3) · P: Power +1 · O: AttackSpeed +1
 *          F: 적재함 가득 · R: 모든 노드 복구 · V: 조준 시험 위치(1.8m 앞 기포, Pitch 0°) · B: Tier 3 전이 시험 위치
 * 자동 점검용 API: window.__volcano.harvest
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { RawMaterialType } from '../Data/Enums/index.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { UpgradeLevels } from '../Data/Models/UpgradeLevels.ts';
import type { ChiselTier } from '../Harvest/Chisel/PneumaticChiselTool.ts';
import type { Stage1HarvestKit } from '../Harvest/Stage1HarvestKit.ts';
import type { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import type { FpvHud } from '../Rigs/Drone/Fpv/FpvHud.ts';
import { probeStage1Spectrum } from './AudioSpectrumProbe.ts';
import { AIM_TEST_DRONE_POSITION, SPLASH_TEST_DRONE_POSITION } from './Step3NodeField.ts';

export interface Step3HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly drone: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly cargo: CargoHold;
  readonly upgrades: UpgradeLevels;
  readonly hud: FpvHud;
  readonly chisel: ChiselHarvestConfig;
}

const TIER_POWER_LEVELS: Record<ChiselTier, number> = { 1: 1, 2: 4, 3: 7 };
const MAX_DEBUG_LEVEL = 10;

export class Step3HarvestHarness {
  private readonly d: Step3HarnessDeps;
  private readonly toast: HTMLDivElement;
  private readonly strikeLog: Array<{ t: number; arm: string; tier: number; target: string | null }> = [];
  private readonly hitstopLog: Array<{ t: number; duration: number; frameSimDt: number[] }> = [];
  private readonly cargoFullLog: Array<{ t: number; stranded: number }> = [];
  private frameSimDts: number[] = [];

  constructor(deps: Step3HarnessDeps) {
    this.d = deps;
    this.toast = document.createElement('div');
    Object.assign(this.toast.style, {
      position: 'fixed', top: '64px', right: '18px', padding: '4px 8px', zIndex: '6', pointerEvents: 'none',
      color: '#F0F8FF', background: 'rgba(43,47,54,0.7)', font: '11px/1.4 Consolas, monospace', opacity: '0', transition: 'opacity 0.4s',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(this.toast);
    window.addEventListener('keydown', (e) => this.onKey(e));
    const tool = deps.kit.tool;
    tool.onStrikeExecuted.subscribe((c) => {
      this.strikeLog.push({ t: performance.now(), arm: c.armSide, tier: c.toolTier, target: c.targetNodeId });
      if (this.strikeLog.length > 200) this.strikeLog.shift();
    });
    tool.onNodeShattered.subscribe(() => {
      this.hitstopLog.push({ t: performance.now(), duration: deps.kit.hitStop.lastDurationSec, frameSimDt: [] });
    });
    deps.bus.subscribe('CargoFull', (e) => this.cargoFullLog.push({ t: performance.now(), stranded: e.strandedWeight }));
    this.installApi();
  }

  /** 1/2/3 키 → ChiselPower 레벨 (Step2 하네스에서 넘겨받음). */
  setTier(tier: ChiselTier): void {
    this.d.upgrades.setLevel('ChiselPower', TIER_POWER_LEVELS[tier]);
    this.show(`치즐 Power Lv.${TIER_POWER_LEVELS[tier]} → Tier ${this.d.kit.tool.currentTier}`);
  }

  /** 매 렌더 프레임: 히트스톱 프레임 기록. */
  recordFrame(realDt: number, simDt: number): void {
    this.frameSimDts.push(simDt);
    if (this.frameSimDts.length > 8) this.frameSimDts.shift();
    const last = this.hitstopLog.at(-1);
    if (last && last.frameSimDt.length < 4) last.frameSimDt.push(Number((realDt - simDt).toFixed(5)));
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    const { upgrades, kit, cargo } = this.d;
    switch (e.code) {
      case 'KeyP': {
        const next = upgrades.levelOf('ChiselPower') >= MAX_DEBUG_LEVEL ? 1 : upgrades.levelOf('ChiselPower') + 1;
        upgrades.setLevel('ChiselPower', next);
        this.show(`치즐 Power Lv.${next} → Tier ${kit.tool.currentTier} · 피해 ${kit.tool.stats.damage.toFixed(1)}`);
        break;
      }
      case 'KeyO': {
        const next = upgrades.levelOf('ChiselAttackSpeed') >= MAX_DEBUG_LEVEL ? 1 : upgrades.levelOf('ChiselAttackSpeed') + 1;
        upgrades.setLevel('ChiselAttackSpeed', next);
        this.show(`치즐 Speed Lv.${next} · 초당 ${kit.tool.stats.hitsPerSec.toFixed(2)}타`);
        break;
      }
      case 'KeyF':
        cargo.tryAddRaw(RawMaterialType.VolcanicSlag, cargo.maxCapacity - cargo.currentLoad);
        this.show('적재함 가득');
        break;
      case 'KeyR':
        kit.reset();
        this.show('노드 전부 복구');
        break;
      case 'KeyV':
        this.teleport(AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
        this.show('조준 시험: 1.8m 앞 0.45m 기포, Pitch 0°');
        break;
      case 'KeyB':
        this.teleport(SPLASH_TEST_DRONE_POSITION.x, SPLASH_TEST_DRONE_POSITION.z, 0, 0);
        this.show('Tier 3 전이 시험: 1.15m 간격 기포 3개');
        break;
    }
  }

  private teleport(x: number, z: number, yawDeg: number, pitchDeg: number): void {
    const { drone, gsm } = this.d;
    drone.activateRig({ position: { x, y: 0, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
    drone.setMovementEnabled(gsm.current === GameState.DRONE_SORTIE_FPV);
  }

  private show(text: string): void {
    this.toast.textContent = `[DEBUG] ${text}`;
    this.toast.style.opacity = '1';
    window.clearTimeout(Number(this.toast.dataset.timer));
    this.toast.dataset.timer = String(window.setTimeout(() => (this.toast.style.opacity = '0'), 1600));
  }

  private installApi(): void {
    const { kit, cargo, upgrades, hud, chisel } = this.d;
    const nodeInfo = (id: string) => {
      const n = kit.field.get(id);
      if (!n) return null;
      return {
        id: n.nodeId, type: n.type.nodeTypeId, durability: n.currentDurability, max: n.maxDurability, stage: n.crackStage,
        shattered: n.isShattered, colliderEnabled: n.collider.isEnabled(), floorRevealed: n.isFloorRevealed, targeted: n.isTargeted,
        visual: n.visualState, position: n.basePosition.toArray(),
      };
    };
    const api = {
      target: () => {
        const t = kit.tool.currentTarget;
        return t ? { nodeId: t.node.nodeId, mode: t.mode, distance: t.distance, point: t.point.toArray(), score: t.score, reticle: hud.reticleTarget } : { nodeId: null, reticle: hud.reticleTarget };
      },
      candidates: () => kit.targeter.lastCandidates,
      node: nodeInfo,
      nodes: () => kit.field.all.map((n) => nodeInfo(n.nodeId)),
      tool: () => ({ tier: kit.tool.currentTier, ...kit.tool.stats }),
      setPower: (lv: number) => upgrades.setLevel('ChiselPower', lv),
      setSpeed: (lv: number) => upgrades.setLevel('ChiselAttackSpeed', lv),
      strike: () => kit.tool.triggerPrimaryStrike(),
      hold: (on: boolean) => kit.tool.setTriggerHeld(on),
      shards: () => ({ active: kit.shards.activeCount, lastBurst: kit.shards.lastBurstCount, positions: kit.shards.activePositions().map((p) => p.toArray()) }),
      ores: () => ({ active: kit.ores.activeCount, pop: kit.ores.countInState('pop'), magnet: kit.ores.countInState('magnet'), stranded: kit.ores.countInState('stranded'), items: kit.ores.snapshot(), alerts: kit.ores.cargoFullAlertCount }),
      hitstop: () => ({ count: kit.hitStop.count, last: kit.hitStop.lastDurationSec, log: this.hitstopLog.slice(-5), recentSimDt: this.frameSimDts.slice() }),
      strikes: () => this.strikeLog.slice(-20),
      cargoFull: () => this.cargoFullLog.slice(-5),
      cargo: () => ({ load: cargo.currentLoad, max: cargo.maxCapacity }),
      fillCargo: () => cargo.tryAddRaw(RawMaterialType.VolcanicSlag, cargo.maxCapacity - cargo.currentLoad),
      reset: () => kit.reset(),
      gotoAimTest: () => this.teleport(AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0),
      gotoSplash: () => this.teleport(SPLASH_TEST_DRONE_POSITION.x, SPLASH_TEST_DRONE_POSITION.z, 0, 0),
      punch: () => this.d.drone.cameraRig.impactPunch,
      vfx: () => ({ rings: kit.vfx.activeRingCount }),
      audioSpectrum: () => probeStage1Spectrum(chisel.audio),
    };
    const w = window as unknown as { __volcano: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), harvest: api };
  }
}
```

## 새 파일 — `src/Debug/Step3HarvestVerifier.ts` (456줄)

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
  t.equal('노드 종류 3개', nodesConfig.nodes.length, 3);
  t.equal('명세 하이패스 140Hz', chisel.audio.stage1HighPassCutoffHz, 140);
  return finishTest('cfg', '채굴 설정 파일 검증', t);
}

export async function runStep3Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testHorizonAssist(), testThreeBeatSequence(), testOreMagnet(), testCargoFull(), testTiers(), testDiscreteCadence(), testConfigs()];
  return buildReport('Step 3 공압 치즐 채굴 검증', tests, output);
}
```

## 새 파일 — `src/Debug/Step3NodeField.ts` (36줄)

```ts
/**
 * Step 3 시험장 파괴 노드 배치 (디버그 장면 전용).
 * - 검증 1: 메인 레인 x=0, z=−16 용암 기포 (드론을 z=−14.2에서 정면 수평으로 세우면 1.8m 앞)
 * - 검증 5: x=24 일렬 3개 묶음 (중심 간격 1.15m → 가운데를 치면 양옆이 Tier 3 전이 반경 1.45m 안)
 * - 나머지: 기포·잔해·흑요석 섞어 흩뿌림
 */
import type { NodePlacement } from '../Harvest/Nodes/BreakableVolcanicNode.ts';

const BLISTER = 'lava_blister_basic';
const DEBRIS = 'small_buried_debris';
const OBSIDIAN = 'hardened_obsidian_blister';

export const AIM_TEST_NODE_ID = 'Blister_AimTest';
export const AIM_TEST_DRONE_POSITION = Object.freeze({ x: 0, z: -14.2 });
export const SPLASH_CLUSTER_IDS = Object.freeze(['Blister_SplashL', 'Blister_SplashC', 'Blister_SplashR']);
export const SPLASH_TEST_DRONE_POSITION = Object.freeze({ x: 24, z: -12.2 });

export const STEP3_NODE_PLACEMENTS: readonly NodePlacement[] = Object.freeze([
  { nodeId: AIM_TEST_NODE_ID, nodeTypeId: BLISTER, x: 0, z: -16 },
  { nodeId: 'Blister_01', nodeTypeId: BLISTER, x: -1.6, z: -18.2, yawRad: 0.6 },
  { nodeId: 'Blister_02', nodeTypeId: BLISTER, x: 1.9, z: -19.6, yawRad: 1.9 },
  { nodeId: 'Blister_03', nodeTypeId: BLISTER, x: -3.3, z: -21.2, yawRad: 2.7 },
  { nodeId: 'Blister_04', nodeTypeId: BLISTER, x: 4.3, z: -16.4, yawRad: 4.1 },
  { nodeId: 'Blister_05', nodeTypeId: BLISTER, x: 0.4, z: -24.0, yawRad: 0.2 },
  { nodeId: 'Blister_06', nodeTypeId: BLISTER, x: -5.6, z: -16.2, yawRad: 3.3 },
  { nodeId: 'Debris_01', nodeTypeId: DEBRIS, x: 6.8, z: -22.0, yawRad: 0.9 },
  { nodeId: 'Debris_02', nodeTypeId: DEBRIS, x: -6.2, z: -27.0, yawRad: 2.2 },
  { nodeId: 'Debris_03', nodeTypeId: DEBRIS, x: 2.6, z: -33.5, yawRad: 4.6 },
  { nodeId: 'Obsidian_01', nodeTypeId: OBSIDIAN, x: -2.2, z: -30.0, yawRad: 1.1 },
  { nodeId: 'Obsidian_02', nodeTypeId: OBSIDIAN, x: 6.0, z: -28.4, yawRad: 5.2 },
  { nodeId: SPLASH_CLUSTER_IDS[0], nodeTypeId: BLISTER, x: 22.85, z: -14, yawRad: 0.4 },
  { nodeId: SPLASH_CLUSTER_IDS[1], nodeTypeId: BLISTER, x: 24.0, z: -14, yawRad: 2.4 },
  { nodeId: SPLASH_CLUSTER_IDS[2], nodeTypeId: BLISTER, x: 25.15, z: -14, yawRad: 4.4 },
  // 전이 반경 밖 대조군 (가운데에서 2.6m)
  { nodeId: 'Blister_SplashFar', nodeTypeId: BLISTER, x: 26.6, z: -14, yawRad: 1.0 },
]);
```

## 수정 — `src/Debug/runVerifiers.ts` (13줄)

```ts
/**
 * 터미널 실행용: `npm run verify` (Step 1 + Step 2 + Step 3). 하나라도 실패하면 종료 코드 1.
 * Node의 TypeScript 타입 제거 실행 기능으로 그대로 돌린다.
 */
import { runStep1Verification } from './Step1ArchitectureVerifier.ts';
import { runStep2Verification } from './Step2RigVerifier.ts';
import { runStep3Verification } from './Step3HarvestVerifier.ts';

const step1 = runStep1Verification(console);
const step2 = await runStep2Verification(console);
const step3 = await runStep3Verification(console);
const nodeProcess = (globalThis as { process?: { exitCode?: number } }).process;
if (nodeProcess) nodeProcess.exitCode = step1.pass && step2.pass && step3.pass ? 0 : 1;
```

## 새 파일 — `src/Harvest/Chisel/PneumaticChiselTool.ts` (289줄)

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

## 새 파일 — `src/Harvest/Feel/HitStop.ts` (39줄)

```ts
import { MAX_HITSTOP_SEC } from '../../Data/Configs/ChiselHarvestConfig.ts';

/**
 * 마이크로 히트스톱. 파열 순간 게임 시뮬레이션 시간을 아주 잠깐(0.018s) 멈춰 '파직!'의 무게를 준다.
 * 실제 경과 시간에서 멈춘 만큼을 빼 시뮬레이션 dt를 돌려준다. 루프 템포를 해치지 않게 0.02초 상한.
 */
export class HitStop {
  private remaining = 0;
  private triggeredCount = 0;
  private lastDuration = 0;

  trigger(durationSec: number): void {
    if (!(durationSec > 0)) return;
    const d = Math.min(durationSec, MAX_HITSTOP_SEC);
    this.remaining = Math.max(this.remaining, d);
    this.lastDuration = d;
    this.triggeredCount++;
  }

  /** 실제 프레임 시간 → 시뮬레이션 시간 (멈춘 구간 제외). */
  consume(realDt: number): number {
    if (this.remaining <= 0) return realDt;
    const frozen = Math.min(this.remaining, realDt);
    this.remaining -= frozen;
    return realDt - frozen;
  }

  get isActive(): boolean {
    return this.remaining > 0;
  }

  get count(): number {
    return this.triggeredCount;
  }

  get lastDurationSec(): number {
    return this.lastDuration;
  }
}
```

## 새 파일 — `src/Harvest/Nodes/BreakableNodeField.ts` (90줄)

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

  respawnAll(): void {
    for (const node of this.nodes) node.respawn();
  }

  dispose(): void {
    for (const node of this.nodes) node.dispose(this.world);
    this.nodes.length = 0;
    this.byCollider.clear();
    this.byId.clear();
  }
}
```

## 새 파일 — `src/Harvest/Nodes/BreakableVolcanicNode.ts` (382줄)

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
import { buildBlisterGeometry, buildDebrisGeometry, hullPoints, shapeKindForType } from './NodeShapes.ts';
import type { NodeShapeKind } from './NodeShapes.ts';

type RapierModule = typeof RAPIER;

export interface NodePlacement {
  readonly nodeId: string;
  readonly nodeTypeId: string;
  readonly x: number;
  readonly z: number;
  readonly yawRad?: number;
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
  private readonly body: THREE.Mesh;
  private readonly uniforms: CrackUniforms;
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
    this.shape = shapeKindForType(type.nodeTypeId);
    this.basePosition = new THREE.Vector3(placement.x, 0, placement.z);

    const rng = createSeededRandom(options.seed);
    const geometry =
      this.shape === 'debris'
        ? buildDebrisGeometry(type.radiusMeters, type.heightMeters, rng)
        : buildBlisterGeometry(type.radiusMeters, type.heightMeters, rng, this.shape === 'obsidian' ? 0.11 : 0.07);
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
    if (this.shape === 'debris') this.root.add(buildRebar(type, rng));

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
      .setTranslation(placement.x, 0, placement.z)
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
    this.root.children.forEach((c) => {
      if (c.name === 'Rebar') c.visible = true;
    });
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

  private shatter(): void {
    this.shattered = true;
    this.targeted = false;
    this.collider.setEnabled(false);
    this.body.visible = false;
    this.root.children.forEach((c) => {
      if (c.name === 'Rebar') c.visible = false;
    });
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

/** Stage 2 열기 연기: 셰이더로 순환하는 소수 입자 (CPU 갱신 없음). */
function buildHeatSmoke(radius: number, height: number, rng: () => number): { points: THREE.Points; material: THREE.ShaderMaterial } {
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
    uniforms: { uTime: { value: 0 }, uBaseY: { value: height * 0.8 }, uRise: { value: 0.9 } },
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
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.1, d) * vAlpha * 0.32;
        gl_FragColor = vec4(vec3(0.42, 0.39, 0.36), a);
      }`,
  });
  return { points: new THREE.Points(geometry, material), material };
}
```

## 새 파일 — `src/Harvest/Nodes/CrackMaterial.ts` (141줄)

```ts
import * as THREE from 'three';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

/**
 * 균열 셰이더 머티리얼. MeshStandardMaterial에 절차적 보로노이 균열 마스크를 덧붙인다.
 * - uCrack 0 → 1: 타격점에서 균열이 퍼지는 반경 (Stage 1 ≈ 0.5 국소, Stage 2 = 1 전체)
 * - uHeat: 균열 틈 붉은 주황(#FF4D1A) 열압 발광 세기 (Stage 2에서 2배)
 * - uHighlight: 조준됨 표시 (균열 발광 상승 + 청록 테두리)
 * 텍스처 없이 셰이더로만 그리므로 노드마다 균열 모양이 달라도(uSeed) 추가 메모리가 없다.
 */
export interface CrackUniforms {
  readonly uCrack: { value: number };
  readonly uHeat: { value: number };
  readonly uHighlight: { value: number };
  readonly uHitLocal: { value: THREE.Vector3 };
  readonly uSeed: { value: number };
  readonly uCellScale: { value: number };
  readonly uCrackReach: { value: number };
  readonly uCrackColor: { value: THREE.Color };
  readonly uRimColor: { value: THREE.Color };
  readonly uTime: { value: number };
  readonly uGrain: { value: number };
}

export interface CrackMaterialOptions {
  readonly color: THREE.ColorRepresentation;
  readonly roughness: number;
  readonly metalness: number;
  readonly flatShading?: boolean;
  /** 노드 크기(m). 균열 칸 크기·퍼짐 반경의 기준. */
  readonly sizeMeters: number;
  readonly seed: number;
  /** 무손상 표면의 어두운 결 세기 (0~1). */
  readonly grain?: number;
}

const CRACK_GLSL_HEAD = /* glsl */ `
uniform float uCrack;
uniform float uHeat;
uniform float uHighlight;
uniform vec3 uHitLocal;
uniform float uSeed;
uniform float uCellScale;
uniform float uCrackReach;
uniform vec3 uCrackColor;
uniform vec3 uRimColor;
uniform float uTime;
uniform float uGrain;
varying vec3 vCrackPos;

vec3 crackHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973) + uSeed);
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

// 보로노이 경계까지 거리 (작을수록 균열선 위)
float crackVoronoiEdge(vec3 x) {
  vec3 n = floor(x);
  vec3 f = fract(x);
  vec3 mr = vec3(0.0);
  vec3 mg = vec3(0.0);
  float md = 8.0;
  for (int k = -1; k <= 1; k++)
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec3 g = vec3(float(i), float(j), float(k));
    vec3 r = g + crackHash(n + g) - f;
    float d = dot(r, r);
    if (d < md) { md = d; mr = r; mg = g; }
  }
  md = 8.0;
  for (int k = -1; k <= 1; k++)
  for (int j = -1; j <= 1; j++)
  for (int i = -1; i <= 1; i++) {
    vec3 g = mg + vec3(float(i), float(j), float(k));
    vec3 r = g + crackHash(n + g) - f;
    if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
  }
  return md;
}
`;

export function createCrackMaterial(options: CrackMaterialOptions): { material: THREE.MeshStandardMaterial; uniforms: CrackUniforms } {
  const material = new THREE.MeshStandardMaterial({
    color: options.color,
    roughness: options.roughness,
    metalness: options.metalness,
    flatShading: options.flatShading ?? false,
  });
  const uniforms: CrackUniforms = {
    uCrack: { value: 0 },
    uHeat: { value: 0 },
    uHighlight: { value: 0 },
    uHitLocal: { value: new THREE.Vector3(0, options.sizeMeters * 0.5, options.sizeMeters * 0.5) },
    uSeed: { value: options.seed % 97 },
    uCellScale: { value: 7.5 / Math.max(0.1, options.sizeMeters) },
    uCrackReach: { value: options.sizeMeters * 1.6 },
    uCrackColor: { value: new THREE.Color(VolcanicPaletteTokens.HeatDangerOrange.hex.min) },
    uRimColor: { value: new THREE.Color(VolcanicPaletteTokens.RestorationCyan.hex.min) },
    uTime: { value: 0 },
    uGrain: { value: options.grain ?? 0.14 },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCrackPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrackPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CRACK_GLSL_HEAD}`)
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          // 무손상 표면의 미세한 어두운 결
          float grainEdge = crackVoronoiEdge(vCrackPos * uCellScale * 0.55 + 11.0);
          diffuseColor.rgb *= mix(1.0 - uGrain, 1.0, smoothstep(0.0, 0.06, grainEdge));

          // 타격점에서 퍼지는 균열
          float dHit = length(vCrackPos - uHitLocal);
          // Stage 1: 타격점 주변 국소 방사 균열 / Stage 2(uCrack→1): 노드 전체로 번짐
          float reach = uCrack * uCrackReach + smoothstep(0.7, 1.0, uCrack) * uCrackReach * 4.0;
          float region = 1.0 - smoothstep(reach * 0.65, reach + 1e-4, dHit);
          float edge = crackVoronoiEdge(vCrackPos * uCellScale);
          float width = mix(0.025, 0.075, clamp(uCrack, 0.0, 1.0));
          float lines = 1.0 - smoothstep(width * 0.35, width, edge);
          float mask = lines * region * step(0.001, uCrack);
          float flicker = 0.85 + 0.15 * sin(uTime * 7.0 + dHit * 23.0);
          diffuseColor.rgb *= 1.0 - mask * 0.72;
          totalEmissiveRadiance += uCrackColor * mask * uHeat * flicker * (1.0 + uHighlight * 0.4);

          // 조준 테두리 (청록 림)
          vec3 viewDir = normalize(vViewPosition);
          float rim = pow(1.0 - clamp(dot(normal, viewDir), 0.0, 1.0), 3.0);
          totalEmissiveRadiance += uRimColor * rim * uHighlight * 0.35;
        }`,
      );
  };
  material.customProgramCacheKey = () => 'volcanic-crack-v1';
  return { material, uniforms };
}
```

## 새 파일 — `src/Harvest/Nodes/NodeShapes.ts` (86줄)

```ts
import * as THREE from 'three';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';

/**
 * 파괴 노드의 절차적 형상. 같은 형상을 화면(메시)과 물리(볼록 껍질 콜라이더)가 함께 쓴다.
 * 모든 좌표는 노드 바닥 중심이 원점인 미터 단위.
 */

export type NodeShapeKind = 'blister' | 'debris' | 'obsidian';

export function shapeKindForType(nodeTypeId: string): NodeShapeKind {
  if (nodeTypeId.includes('obsidian')) return 'obsidian';
  if (nodeTypeId.includes('debris')) return 'debris';
  return 'blister';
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

## 새 파일 — `src/Harvest/Ore/MagneticOreDropSystem.ts` (356줄)

```ts
import * as THREE from 'three';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { Signal } from '../../Core/Events/Signal.ts';
import { stepMagnetPull } from '../../Core/Formulas/HarvestFormulas.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import { RawMaterialType } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { CargoHold } from '../../Data/Models/CargoHold.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const GRAVITY = -9.81;
const ORE_CORE_HEX = '#FF8A00';

export interface OreSpawnRequest {
  readonly type: RawMaterialType;
  readonly unitWeight: number;
  /** PetrifiedPart일 때 파츠 ID (용량을 차지하지 않는 별도 칸). */
  readonly partId?: ExosuitPartId;
}

export interface OreAudioSink {
  playOreCollect(comboIndex: number): void;
  playCargoFullBuzz(): void;
}

export interface OreDropOptions {
  readonly bus: GameEventBus;
  readonly cargo: CargoHold;
  readonly config: ChiselHarvestConfig['orePickup'];
  /** (x, z)의 지면 높이 (원석이 튕길 바닥). */
  readonly groundHeightAt: (x: number, z: number) => number;
  /** 드론 몸체 중심 (월드). 흡입구 = 이 점 − 위 × intakeOffset. */
  readonly droneCenter: (out: THREE.Vector3) => THREE.Vector3;
  readonly audio?: OreAudioSink | null;
  readonly rng?: RandomSource;
}

export type OreState = 'pop' | 'magnet' | 'stranded';

export interface OreCollectedEvent {
  readonly type: RawMaterialType;
  readonly unitWeight: number;
  readonly partId: ExosuitPartId | null;
  readonly comboIndex: number;
  readonly flightTimeSec: number;
}

interface OreItem {
  readonly group: THREE.Group;
  readonly shell: THREE.Mesh;
  readonly core: THREE.Mesh;
  readonly shellMaterial: THREE.MeshStandardMaterial;
  readonly coreMaterial: THREE.MeshBasicMaterial;
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  active: boolean;
  state: OreState;
  age: number;
  type: RawMaterialType;
  weight: number;
  partId: ExosuitPartId | null;
  recheck: number;
  hopTimer: number;
  spin: number;
  spawnOrder: number;
}

/**
 * 팝콘 원석 드롭 + 자석 흡입 수거.
 * 0 ~ 0.28s: 위로 분수처럼 튀어 오름 → 0.28s 뒤 적재 여유가 있으면 드론 하단 흡입구로 곡선 가속 흡입,
 * 0.28m 안에 들어오면 적재함에 넣고(CargoUpdated는 CargoHold가 발행) 콤보 피치 수거음.
 * 여유가 없으면 지면에 남아 제자리에서 통통 튀며 #FF4D1A로 맥동하고 CargoFull을 발행한다.
 */
export class MagneticOreDropSystem {
  readonly root = new THREE.Group();
  readonly onCollected = new Signal<OreCollectedEvent>('OreCollected');

  private readonly o: OreDropOptions;
  private readonly cfg: ChiselHarvestConfig['orePickup'];
  private readonly rng: RandomSource;
  private readonly items: OreItem[] = [];
  private readonly intake = new THREE.Vector3();
  private readonly geometries: Record<string, THREE.BufferGeometry>;
  private reserved = 0;
  private combo = -1;
  private lastCollectAt = -Infinity;
  private lastAlertAt = -Infinity;
  private clock = 0;
  private spawnCounter = 0;
  private alerts = 0;

  constructor(options: OreDropOptions) {
    this.o = options;
    this.cfg = options.config;
    this.rng = options.rng ?? Math.random;
    this.root.name = 'MagneticOreDrops';
    this.geometries = {
      [RawMaterialType.VolcanicSlag]: new THREE.DodecahedronGeometry(0.05, 0),
      [RawMaterialType.CharredScrap]: new THREE.BoxGeometry(0.085, 0.02, 0.06),
      [RawMaterialType.RawObsidian]: new THREE.OctahedronGeometry(0.06, 0),
      [RawMaterialType.MagmaCrystal]: new THREE.OctahedronGeometry(0.05, 0),
      [RawMaterialType.SulfurDust]: new THREE.IcosahedronGeometry(0.045, 0),
      [RawMaterialType.PetrifiedPart]: new THREE.BoxGeometry(0.11, 0.07, 0.11),
    };
    const coreGeometry = new THREE.IcosahedronGeometry(0.03, 0);
    for (let i = 0; i < this.cfg.orePoolSize; i++) {
      const shellMaterial = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2, flatShading: true });
      const coreMaterial = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const shell = new THREE.Mesh(this.geometries[RawMaterialType.VolcanicSlag], shellMaterial);
      const core = new THREE.Mesh(coreGeometry, coreMaterial);
      const group = new THREE.Group();
      group.add(shell, core);
      group.visible = false;
      this.root.add(group);
      this.items.push({
        group, shell, core, shellMaterial, coreMaterial,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        active: false, state: 'pop', age: 0, type: RawMaterialType.VolcanicSlag, weight: 1, partId: null,
        recheck: 0, hopTimer: 0, spin: 0, spawnOrder: 0,
      });
    }
  }

  // ───────────── 조회 ─────────────

  get activeCount(): number {
    return this.items.filter((i) => i.active).length;
  }

  countInState(state: OreState): number {
    return this.items.filter((i) => i.active && i.state === state).length;
  }

  /** 지면에 남은(흡입 못 한) 원석 무게 합. */
  get strandedWeight(): number {
    return this.items.reduce((w, i) => w + (i.active && i.state === 'stranded' ? i.weight : 0), 0);
  }

  get reservedWeight(): number {
    return this.reserved;
  }

  get cargoFullAlertCount(): number {
    return this.alerts;
  }

  /** 활성 원석 높이·상태 (검증용). */
  snapshot(): Array<{ state: OreState; y: number; age: number; type: RawMaterialType }> {
    return this.items.filter((i) => i.active).map((i) => ({ state: i.state, y: i.pos.y, age: i.age, type: i.type }));
  }

  // ───────────── 스폰 ─────────────

  /** 파쇄 지점에서 원석을 분수처럼 튀긴다. */
  spawnBurst(origin: THREE.Vector3Like, requests: readonly OreSpawnRequest[]): void {
    const c = this.cfg;
    for (const req of requests) {
      const item = this.acquire();
      const a = this.rng() * Math.PI * 2;
      // 흡입 시작(popUpDelay) 즈음 수평으로 popUpSpreadRadius만큼 퍼지는 속도
      const spread = (c.popUpSpreadRadius / c.popUpDelaySec) * (0.35 + this.rng() * 0.65);
      item.pos.set(origin.x, origin.y, origin.z);
      item.vel.set(Math.cos(a) * spread, c.popUpVelocityYMin + this.rng() * (c.popUpVelocityYMax - c.popUpVelocityYMin), Math.sin(a) * spread);
      item.state = 'pop';
      item.age = 0;
      item.type = req.type;
      item.weight = req.unitWeight;
      item.partId = req.partId ?? null;
      item.recheck = 0;
      item.hopTimer = 0;
      item.spin = (this.rng() * 2 - 1) * 12;
      item.active = true;
      item.spawnOrder = ++this.spawnCounter;
      this.dress(item);
      item.group.visible = true;
      item.group.position.copy(item.pos);
    }
  }

  // ───────────── 갱신 ─────────────

  update(dt: number, timeSec?: number): void {
    this.clock = timeSec ?? this.clock + dt;
    this.o.droneCenter(this.intake);
    this.intake.y -= this.cfg.intakeOffsetMeters;
    for (const item of this.items) {
      if (!item.active) continue;
      item.age += dt;
      switch (item.state) {
        case 'pop':
          this.ballistic(item, dt, 0.42);
          if (item.age >= this.cfg.popUpDelaySec) this.decide(item);
          break;
        case 'stranded':
          this.updateStranded(item, dt);
          break;
        case 'magnet': {
          const dist = stepMagnetPull(item.pos, item.vel, this.intake, {
            magnetAccel: this.cfg.magnetAccel,
            magnetMaxSpeed: this.cfg.magnetMaxSpeed,
            lateralDampingLambda: this.cfg.magnetLateralDampingLambda,
          }, dt);
          if (dist <= this.cfg.collectDistanceMeters) this.collect(item);
          break;
        }
      }
      if (!item.active) continue;
      item.group.position.copy(item.pos);
      item.shell.rotation.x += item.spin * dt;
      item.shell.rotation.y += item.spin * 0.7 * dt;
      // 흡입 중엔 드론에 가까울수록 작아진다 (빨려 들어가는 느낌)
      if (item.state === 'magnet') {
        const d = item.pos.distanceTo(this.intake);
        item.group.scale.setScalar(THREE.MathUtils.clamp(d / 0.8, 0.45, 1));
      } else {
        item.group.scale.setScalar(1);
      }
    }
  }

  clear(): void {
    for (const item of this.items) this.release(item);
    this.reserved = 0;
  }

  // ───────────── 내부 ─────────────

  private decide(item: OreItem): void {
    if (item.partId !== null || this.o.cargo.canFit(this.reserved + item.weight)) {
      if (item.partId === null) this.reserved += item.weight;
      item.state = 'magnet';
      item.coreMaterial.opacity = 1;
      return;
    }
    item.state = 'stranded';
    item.recheck = this.cfg.strandedRecheckSec;
    this.alertCargoFull();
  }

  private updateStranded(item: OreItem, dt: number): void {
    this.ballistic(item, dt, 0.35);
    // 바닥에 닿아 있으면 제자리에서 통통 튄다
    const ground = this.o.groundHeightAt(item.pos.x, item.pos.z) + 0.03;
    item.hopTimer -= dt;
    if (item.pos.y <= ground + 0.002 && item.hopTimer <= 0) {
      item.vel.set(0, 1.1 + this.rng() * 0.4, 0);
      item.hopTimer = 0.55 + this.rng() * 0.3;
    }
    // #FF4D1A 경고 맥동
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * Math.PI * 2 * 2.2 + item.spawnOrder);
    item.coreMaterial.color.set(VolcanicPaletteTokens.HeatDangerOrange.hex.min);
    item.coreMaterial.opacity = 0.35 + 0.65 * pulse;
    item.core.scale.setScalar(1 + pulse * 0.6);
    item.shellMaterial.emissive.set(VolcanicPaletteTokens.HeatDangerOrange.hex.min);
    item.shellMaterial.emissiveIntensity = 0.15 + 0.6 * pulse;
    // 자리가 나면 다시 흡입
    item.recheck -= dt;
    if (item.recheck <= 0) {
      item.recheck = this.cfg.strandedRecheckSec;
      if (this.o.cargo.canFit(this.reserved + item.weight)) {
        this.reserved += item.weight;
        item.state = 'magnet';
        item.vel.y = Math.max(item.vel.y, 1.5);
        this.dress(item);
      }
    }
  }

  private ballistic(item: OreItem, dt: number, restitution: number): void {
    item.vel.y += GRAVITY * dt;
    item.pos.addScaledVector(item.vel, dt);
    const ground = this.o.groundHeightAt(item.pos.x, item.pos.z) + 0.03;
    if (item.pos.y < ground) {
      item.pos.y = ground;
      if (item.vel.y < 0) item.vel.y = -item.vel.y * restitution;
      item.vel.x *= 0.55;
      item.vel.z *= 0.55;
      if (Math.abs(item.vel.y) < 0.25) item.vel.y = 0;
    }
  }

  private collect(item: OreItem): void {
    const cargo = this.o.cargo;
    if (item.partId !== null) {
      cargo.tryAddPart(item.partId);
    } else {
      this.reserved = Math.max(0, this.reserved - item.weight);
      cargo.tryAddRaw(item.type, 1, item.weight);
    }
    this.combo = this.clock - this.lastCollectAt <= this.cfg.comboWindowSec ? this.combo + 1 : 0;
    this.lastCollectAt = this.clock;
    this.o.audio?.playOreCollect(this.combo);
    this.onCollected.emit({ type: item.type, unitWeight: item.weight, partId: item.partId, comboIndex: this.combo, flightTimeSec: item.age });
    this.release(item);
  }

  private alertCargoFull(): void {
    if (this.clock - this.lastAlertAt < this.cfg.cargoFullAlertCooldownSec) return;
    this.lastAlertAt = this.clock;
    this.alerts++;
    const cargo = this.o.cargo;
    this.o.bus.publish('CargoFull', { currentLoad: cargo.currentLoad, maxCapacity: cargo.maxCapacity, strandedWeight: this.strandedWeight });
    this.o.audio?.playCargoFullBuzz();
  }

  private acquire(): OreItem {
    const free = this.items.find((i) => !i.active);
    if (free) return free;
    // 풀이 모자라면 가장 오래된 지면 원석(없으면 가장 오래된 것)을 재사용
    const pool = this.items.filter((i) => i.state === 'stranded');
    const victim = (pool.length ? pool : this.items).reduce((a, b) => (a.spawnOrder < b.spawnOrder ? a : b));
    this.release(victim);
    return victim;
  }

  private release(item: OreItem): void {
    if (item.active && item.state === 'magnet' && item.partId === null) this.reserved = Math.max(0, this.reserved - item.weight);
    item.active = false;
    item.group.visible = false;
  }

  /** 원자재 종류별 모양·색. 광석 결정 #FF8A00 코어, 석화 파츠 #00E5FF 코어. */
  private dress(item: OreItem): void {
    item.shell.geometry = this.geometries[item.type];
    const isPart = item.type === RawMaterialType.PetrifiedPart;
    const shell = item.shellMaterial;
    switch (item.type) {
      case RawMaterialType.CharredScrap:
        shell.color.set('#3B3631');
        shell.metalness = 0.7;
        shell.roughness = 0.5;
        break;
      case RawMaterialType.RawObsidian:
        shell.color.set('#1E2025');
        shell.metalness = 0.2;
        shell.roughness = 0.2;
        break;
      case RawMaterialType.PetrifiedPart:
        shell.color.set('#7C8088');
        shell.metalness = 0.5;
        shell.roughness = 0.6;
        break;
      default:
        shell.color.set('#5C5852');
        shell.metalness = 0.1;
        shell.roughness = 0.85;
    }
    const coreHex = isPart ? VolcanicPaletteTokens.RestorationCyan.hex.min : ORE_CORE_HEX;
    shell.emissive.set(coreHex);
    shell.emissiveIntensity = 0.12;
    item.coreMaterial.color.set(coreHex);
    item.coreMaterial.opacity = 1;
    item.core.scale.setScalar(isPart ? 1.4 : 1);
  }
}
```

## 새 파일 — `src/Harvest/Physics/ShardPool.ts` (194줄)

```ts
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import type RAPIER from '@dimforge/rapier3d-compat';
import { evaluateRandomCount, evaluateShardLaunchVelocity } from '../../Core/Formulas/HarvestFormulas.ts';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { GROUPS_SHARD } from '../../Core/Physics/CollisionGroups.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import { buildShardPrototypePoints } from '../Nodes/NodeShapes.ts';

type RapierModule = typeof RAPIER;

/** 파편을 뿜을 부피 (노드 바닥 중심 + 반지름·높이). */
export interface ShardSource {
  readonly basePosition: THREE.Vector3;
  readonly radius: number;
  readonly height: number;
  readonly material: THREE.Material;
}

interface Slot {
  readonly body: RAPIER.RigidBody;
  readonly mesh: THREE.Mesh;
  collider: RAPIER.Collider | null;
  active: boolean;
  age: number;
  scale: number;
  spawnOrder: number;
}

const PROTOTYPE_COUNT = 8;

/**
 * Rapier 물리 파편 풀. 파쇄 순간 9~14개 다면체 파편을 노드 부피 안에서 꺼내
 * 바깥+위로 튀기고(달고나·도자기 껍질이 바사삭 깨지는 느낌), 수명(1.6s) 뒤 0.45s 동안 줄어들며 풀로 돌아간다.
 * 파편 충돌 그룹은 드론 캡슐과 분리해 길을 막지 않는다.
 */
export class ShardPool {
  readonly root = new THREE.Group();

  private readonly R: RapierModule;
  private readonly world: RAPIER.World;
  private readonly cfg: ChiselHarvestConfig['shatterPhysics'];
  private readonly rng: RandomSource;
  private readonly slots: Slot[] = [];
  private readonly prototypes: Array<{ points: THREE.Vector3[]; geometry: THREE.BufferGeometry }> = [];
  private readonly launch = { x: 0, y: 0, z: 0 };
  private spawnCounter = 0;
  private lastBurst = 0;

  constructor(rapier: RapierModule, world: RAPIER.World, config: ChiselHarvestConfig['shatterPhysics'], rng: RandomSource = Math.random) {
    this.R = rapier;
    this.world = world;
    this.cfg = config;
    this.rng = rng;
    this.root.name = 'ShardPool';
    const protoRng = createSeededRandom(4242);
    for (let i = 0; i < PROTOTYPE_COUNT; i++) {
      const points = buildShardPrototypePoints(protoRng, 8 + (i % 3));
      const geometry = new ConvexGeometry(points);
      geometry.computeVertexNormals();
      this.prototypes.push({ points, geometry });
    }
    for (let i = 0; i < config.shardPoolSize; i++) {
      const body = world.createRigidBody(
        rapier.RigidBodyDesc.dynamic().setEnabled(false).setLinearDamping(0.15).setAngularDamping(0.6).setCanSleep(true),
      );
      const mesh = new THREE.Mesh(this.prototypes[i % PROTOTYPE_COUNT].geometry);
      mesh.visible = false;
      mesh.name = `Shard_${i}`;
      this.root.add(mesh);
      this.slots.push({ body, mesh, collider: null, active: false, age: 0, scale: 1, spawnOrder: 0 });
    }
  }

  get activeCount(): number {
    return this.slots.reduce((n, s) => n + (s.active ? 1 : 0), 0);
  }

  get lastBurstCount(): number {
    return this.lastBurst;
  }

  /** 활성 파편 위치 (검증용). */
  activePositions(): THREE.Vector3[] {
    return this.slots.filter((s) => s.active).map((s) => {
      const t = s.body.translation();
      return new THREE.Vector3(t.x, t.y, t.z);
    });
  }

  /** 노드 하나를 산산조각 낸다. 뿜은 파편 수를 돌려준다. */
  burst(source: ShardSource): number {
    const cfg = this.cfg;
    const count = evaluateRandomCount(cfg.shardsPerNodeMin, cfg.shardsPerNodeMax, this.rng());
    const sizeBase = (source.radius + source.height) * cfg.shardSizeRatio;
    for (let i = 0; i < count; i++) {
      const slot = this.acquire();
      const protoIndex = Math.floor(this.rng() * PROTOTYPE_COUNT) % PROTOTYPE_COUNT;
      const proto = this.prototypes[protoIndex];
      const scale = sizeBase * (0.6 + this.rng() * 0.6);
      // 노드 부피(반타원체) 안의 무작위 위치
      const a = this.rng() * Math.PI * 2;
      const rr = Math.sqrt(this.rng()) * source.radius * 0.72;
      const y = Math.max(scale * 0.4, (0.18 + this.rng() * 0.62) * source.height);
      const px = source.basePosition.x + Math.cos(a) * rr;
      const pz = source.basePosition.z + Math.sin(a) * rr;
      const py = source.basePosition.y + y;

      if (slot.collider) this.world.removeCollider(slot.collider, false);
      const scaled = new Float32Array(proto.points.length * 3);
      proto.points.forEach((p, k) => {
        scaled[k * 3] = p.x * scale;
        scaled[k * 3 + 1] = p.y * scale;
        scaled[k * 3 + 2] = p.z * scale;
      });
      const desc = (this.R.ColliderDesc.convexHull(scaled) ?? this.R.ColliderDesc.ball(scale * 0.4))
        .setDensity(2400)
        .setFriction(0.8)
        .setRestitution(0.28)
        .setCollisionGroups(GROUPS_SHARD)
        .setSolverGroups(GROUPS_SHARD);
      slot.collider = this.world.createCollider(desc, slot.body);

      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.rng() * 6.28, this.rng() * 6.28, this.rng() * 6.28));
      slot.body.setEnabled(true);
      slot.body.setTranslation({ x: px, y: py, z: pz }, true);
      slot.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      // 바깥 + 위로 (질량당 충격량 = 속도 변화)
      evaluateShardLaunchVelocity({ x: px - source.basePosition.x, z: pz - source.basePosition.z }, this.rng(), cfg, this.launch);
      slot.body.setLinvel(this.launch, true);
      const w = cfg.angularImpulseMax;
      slot.body.setAngvel({ x: (this.rng() * 2 - 1) * w, y: (this.rng() * 2 - 1) * w, z: (this.rng() * 2 - 1) * w }, true);

      slot.mesh.geometry = proto.geometry;
      slot.mesh.material = source.material;
      slot.mesh.scale.setScalar(scale);
      slot.mesh.visible = true;
      slot.scale = scale;
      slot.active = true;
      slot.age = 0;
      slot.spawnOrder = ++this.spawnCounter;
      this.syncMesh(slot);
    }
    this.lastBurst = count;
    return count;
  }

  /** 물리 스텝 뒤 매 프레임: 수명·축소 페이드·메시 동기화. */
  update(dt: number): void {
    const { shardLifetimeSec: life, shardFadeDurationSec: fade } = this.cfg;
    for (const slot of this.slots) {
      if (!slot.active) continue;
      slot.age += dt;
      if (slot.age >= life + fade) {
        this.release(slot);
        continue;
      }
      const fadeT = slot.age > life ? (slot.age - life) / fade : 0;
      slot.mesh.scale.setScalar(slot.scale * (1 - fadeT));
      this.syncMesh(slot);
    }
  }

  releaseAll(): void {
    for (const slot of this.slots) if (slot.active) this.release(slot);
  }

  private acquire(): Slot {
    const free = this.slots.find((s) => !s.active);
    if (free) return free;
    // 풀이 모자라면 가장 오래된 파편을 재사용
    const oldest = this.slots.reduce((a, b) => (a.spawnOrder < b.spawnOrder ? a : b));
    this.release(oldest);
    return oldest;
  }

  private release(slot: Slot): void {
    if (slot.collider) this.world.removeCollider(slot.collider, false);
    slot.collider = null;
    slot.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    slot.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    slot.body.setEnabled(false);
    slot.mesh.visible = false;
    slot.active = false;
  }

  private syncMesh(slot: Slot): void {
    const t = slot.body.translation();
    const r = slot.body.rotation();
    slot.mesh.position.set(t.x, t.y, t.z);
    slot.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}
```

## 새 파일 — `src/Harvest/Stage1HarvestKit.ts` (138줄)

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

  /** 시험장 리셋: 모든 노드 복구, 파편·원석 회수. */
  reset(): void {
    this.shards.releaseAll();
    this.ores.clear();
    this.field.respawnAll();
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

## 새 파일 — `src/Harvest/Targeting/ForwardProjectionTargeter.ts` (154줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { QUERY_NODES_ONLY, QUERY_WORLD_AND_NODES, QUERY_WORLD_ONLY } from '../../Core/Physics/CollisionGroups.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import type { BreakableNodeField } from '../Nodes/BreakableNodeField.ts';
import type { BreakableVolcanicNode } from '../Nodes/BreakableVolcanicNode.ts';

type RapierModule = typeof RAPIER;

export interface AimPose {
  /** 카메라 눈 위치 (월드). */
  readonly origin: THREE.Vector3;
  /** 카메라 정면 단위 벡터 (월드). */
  readonly forward: THREE.Vector3;
  readonly pitchRad: number;
}

export interface TargetHit {
  readonly node: BreakableVolcanicNode;
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  /** 눈에서 타격점까지 거리(m). */
  readonly distance: number;
  readonly mode: 'ray' | 'assist';
  /** 보정 조준일 때 선택 점수 (정밀 레이캐스트는 1). */
  readonly score: number;
}

export interface AssistCandidate {
  readonly nodeId: string;
  readonly score: number;
  readonly distanceScore: number;
  readonly alignmentScore: number;
  readonly crackScore: number;
}

/**
 * 전방 투사 보정 조준 (0.8m 낮은 눈높이용 2단계 하이브리드).
 * 1) 카메라 정면으로 maxReach까지 정밀 레이캐스트 → 파괴 노드면 그대로 조준.
 * 2) 빗나갔고 Pitch가 정면 주시 범위면, 정면을 아래로 offset만큼 기울인 투사선 위
 *    [minReach, maxReach] 구간을 구체로 훑어 바닥 기포·잔해 후보를 모으고,
 *    거리 + 정면 정렬도 + 이미 균열 간 노드 우선 점수가 가장 높은 대상을 고른다.
 * 덕분에 지평선을 보고 달리면서도 발 앞 0.45m 기포를 칠 수 있다 (바닥 수직 내려다보기 강요 금지).
 */
export class ForwardProjectionTargeter {
  /** 마지막 보정 조준의 후보 점수표 (검증·디버그용). */
  lastCandidates: AssistCandidate[] = [];

  private readonly R: RapierModule;
  private readonly world: RAPIER.World;
  private readonly field: BreakableNodeField;
  private readonly cfg: ChiselHarvestConfig['targeting'];
  private readonly ball: RAPIER.Ball;
  private readonly assistDir = new THREE.Vector3();
  private readonly sample = new THREE.Vector3();
  private readonly centroid = new THREE.Vector3();
  private readonly aimPoint = new THREE.Vector3();
  private readonly toNode = new THREE.Vector3();
  private readonly identity = { x: 0, y: 0, z: 0, w: 1 };

  constructor(rapier: RapierModule, world: RAPIER.World, field: BreakableNodeField, config: ChiselHarvestConfig['targeting']) {
    this.R = rapier;
    this.world = world;
    this.field = field;
    this.cfg = config;
    this.ball = new rapier.Ball(config.assistSphereRadiusMeters);
  }

  /** 수평 보정이 켜지는 Pitch 범위인지. */
  isAssistPitch(pitchRad: number): boolean {
    const deg = THREE.MathUtils.radToDeg(pitchRad);
    return deg >= this.cfg.horizonAssistPitchMinDeg && deg <= this.cfg.horizonAssistPitchMaxDeg;
  }

  /** 보정 투사 벡터 f_assist = 정면을 카메라 오른쪽 축 기준으로 offset만큼 아래로 기울인 벡터. */
  assistDirection(forward: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const yaw = Math.atan2(-forward.x, -forward.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1)) - THREE.MathUtils.degToRad(this.cfg.horizonAssistDownwardOffsetDeg);
    return out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }

  findTarget(pose: AimPose): TargetHit | null {
    this.lastCandidates = [];
    const primary = this.castPrimary(pose);
    if (primary) return primary;
    if (!this.isAssistPitch(pose.pitchRad)) return null;
    return this.castAssist(pose);
  }

  private castPrimary(pose: AimPose): TargetHit | null {
    const ray = new this.R.Ray(pose.origin, pose.forward);
    const hit = this.world.castRayAndGetNormal(ray, this.cfg.maxReachMeters, true, undefined, QUERY_WORLD_AND_NODES);
    if (!hit) return null;
    const node = this.field.nodeForCollider(hit.collider);
    if (!node || node.isShattered) return null;
    const point = pose.origin.clone().addScaledVector(pose.forward, hit.timeOfImpact);
    return { node, point, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), distance: hit.timeOfImpact, mode: 'ray', score: 1 };
  }

  private castAssist(pose: AimPose): TargetHit | null {
    const cfg = this.cfg;
    const dir = this.assistDirection(pose.forward, this.assistDir);
    const candidates = new Set<BreakableVolcanicNode>();
    for (let s = cfg.minReachMeters; s <= cfg.maxReachMeters + 1e-6; s += cfg.assistSweepStepMeters) {
      this.sample.copy(pose.origin).addScaledVector(dir, s);
      this.world.intersectionsWithShape(this.sample, this.identity, this.ball, (collider) => {
        const node = this.field.nodeForCollider(collider);
        if (node && !node.isShattered) candidates.add(node);
        return true;
      }, undefined, QUERY_NODES_ONLY);
    }
    if (candidates.size === 0) return null;

    const fhLen = Math.hypot(pose.forward.x, pose.forward.z) || 1;
    const fx = pose.forward.x / fhLen;
    const fz = pose.forward.z / fhLen;
    const cosLimit = Math.cos(THREE.MathUtils.degToRad(45));
    let best: TargetHit | null = null;
    for (const node of candidates) {
      node.centroid(this.centroid);
      this.toNode.subVectors(this.centroid, pose.origin);
      const dh = Math.hypot(this.toNode.x, this.toNode.z);
      const distanceScore = 1 - THREE.MathUtils.clamp((dh - cfg.minReachMeters) / (cfg.maxReachMeters + cfg.assistSphereRadiusMeters - cfg.minReachMeters), 0, 1);
      const align = dh > 1e-6 ? (fx * this.toNode.x + fz * this.toNode.z) / dh : 1;
      const alignmentScore = THREE.MathUtils.clamp((align - cosLimit) / (1 - cosLimit), 0, 1);
      const crackScore = node.crackStage > 0 ? 1 : 0;
      const score = cfg.scoreWeightDistance * distanceScore + cfg.scoreWeightAlignment * alignmentScore + cfg.scoreWeightCracked * crackScore;
      this.lastCandidates.push({ nodeId: node.nodeId, score, distanceScore, alignmentScore, crackScore });
      if (alignmentScore <= 0) continue; // 옆·뒤 노드는 보정하지 않는다
      if (best && score <= best.score) continue;

      // 실제 타격점: 눈에서 노드 상부(높이 55%)를 향한 광선이 노드 표면에 닿는 점
      this.aimPoint.set(this.centroid.x, node.basePosition.y + node.type.heightMeters * 0.55, this.centroid.z);
      const aimDir = this.aimPoint.clone().sub(pose.origin);
      const aimLen = aimDir.length();
      aimDir.divideScalar(aimLen);
      const ray = new this.R.Ray(pose.origin, aimDir);
      const surface = node.collider.castRayAndGetNormal(ray, aimLen + node.type.radiusMeters, true);
      if (!surface || surface.timeOfImpact > cfg.maxReachMeters) continue;
      // 지형이 가로막으면 제외
      const blocker = this.world.castRay(ray, Math.max(0, surface.timeOfImpact - 0.02), true, undefined, QUERY_WORLD_ONLY);
      if (blocker) continue;
      best = {
        node,
        point: pose.origin.clone().addScaledVector(aimDir, surface.timeOfImpact),
        normal: new THREE.Vector3(surface.normal.x, surface.normal.y, surface.normal.z),
        distance: surface.timeOfImpact,
        mode: 'assist',
        score,
      };
    }
    return best;
  }
}
```

## 새 파일 — `src/Harvest/Vfx/ImpactVfx.ts` (265줄)

```ts
import * as THREE from 'three';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const GRAVITY = -9.81;

/**
 * 고정 크기 입자 버퍼 (CPU 적분 + 셰이더 표시). 크기·투명도는 수명 비율로 줄어든다.
 * 스파크(가산 합성)와 파열 먼지(일반 합성)에 같이 쓴다.
 */
class ParticleBuffer {
  readonly points: THREE.Points;
  private readonly capacity: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size: Float32Array;
  private readonly alpha: Float32Array;
  private readonly drag: number;
  private readonly gravityScale: number;
  private cursor = 0;

  constructor(capacity: number, color: THREE.ColorRepresentation, additive: boolean, drag: number, gravityScale: number) {
    this.capacity = capacity;
    this.drag = drag;
    this.gravityScale = gravityScale;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity).fill(1);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uColor: { value: new THREE.Color(color) }, uHot: { value: additive ? 1 : 0 } },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * 300.0 / max(0.05, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uHot;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float core = smoothstep(0.5, 0.0, d);
          vec3 c = mix(uColor, vec3(1.0, 0.92, 0.75), uHot * core * core);
          gl_FragColor = vec4(c * (1.0 + uHot), core * vAlpha);
        }`,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
  }

  emit(origin: Vec3Like, velocity: THREE.Vector3, lifeSec: number, sizeMeters: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.pos.set([origin.x, origin.y, origin.z], i * 3);
    this.vel.set([velocity.x, velocity.y, velocity.z], i * 3);
    this.life[i] = lifeSec;
    this.maxLife[i] = lifeSec;
    this.size[i] = sizeMeters;
    this.alpha[i] = 1;
  }

  update(dt: number): number {
    let alive = 0;
    const damp = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      alive++;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] += GRAVITY * this.gravityScale * dt;
      this.vel[k] *= damp;
      this.vel[k + 1] *= damp;
      this.vel[k + 2] *= damp;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(0.01, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.alpha[i] = Math.max(0, this.life[i] / this.maxLife[i]);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    return alive;
  }
}

interface Chip {
  readonly mesh: THREE.Mesh;
  readonly vel: THREE.Vector3;
  readonly spin: THREE.Vector3;
  life: number;
}

interface Ring {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicMaterial;
  age: number;
  radius: number;
  active: boolean;
}

const RING_DURATION = 0.38;

/**
 * 타격 피드백 VFX 묶음.
 * - 균열 타격: 작은 암석 부스러기(물리 없는 가벼운 탄도) + #FF4D1A 열기 스파크
 * - 파열: 재 먼지 구름 + 스파크 다발
 * - Tier 3: 붉은 열기 충격파 링 (전이 반경까지 퍼짐)
 */
export class ImpactVfx {
  readonly root = new THREE.Group();

  private readonly rng: RandomSource;
  private readonly sparks: ParticleBuffer;
  private readonly dust: ParticleBuffer;
  private readonly chips: Chip[] = [];
  private readonly rings: Ring[] = [];
  private chipCursor = 0;
  private readonly v = new THREE.Vector3();

  constructor(rng: RandomSource = Math.random) {
    this.rng = rng;
    this.root.name = 'ImpactVfx';
    this.sparks = new ParticleBuffer(256, VolcanicPaletteTokens.HeatDangerOrange.hex.min, true, 2.2, 0.55);
    this.dust = new ParticleBuffer(160, '#A39D93', false, 3.2, -0.04);
    this.root.add(this.sparks.points, this.dust.points);

    const chipGeometry = new THREE.TetrahedronGeometry(1, 0);
    const chipMaterial = new THREE.MeshStandardMaterial({ color: '#8E887F', roughness: 0.95, flatShading: true });
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(chipGeometry, chipMaterial);
      mesh.visible = false;
      this.root.add(mesh);
      this.chips.push({ mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 });
    }
    const ringGeometry = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeometry, material);
      mesh.visible = false;
      this.root.add(mesh);
      this.rings.push({ mesh, material, age: 0, radius: 1, active: false });
    }
  }

  /** 균열 타격: 부스러기 N개 + 열기 스파크. 법선 방향 반구로 튄다. */
  strikeBurst(point: Vec3Like, normal: Vec3Like, chipCount: number, sparkCount: number, stage: number, chipColor?: THREE.Color): void {
    for (let i = 0; i < chipCount; i++) {
      const chip = this.chips[this.chipCursor];
      this.chipCursor = (this.chipCursor + 1) % this.chips.length;
      this.hemisphere(normal, 1.4 + this.rng() * 1.6);
      chip.vel.copy(this.v).add({ x: 0, y: 1.2, z: 0 });
      chip.spin.set(this.rng() * 18 - 9, this.rng() * 18 - 9, this.rng() * 18 - 9);
      chip.life = 0.55 + this.rng() * 0.3;
      chip.mesh.position.set(point.x, point.y, point.z);
      chip.mesh.scale.setScalar(0.012 + this.rng() * 0.014);
      if (chipColor) (chip.mesh.material as THREE.MeshStandardMaterial).color.copy(chipColor);
      chip.mesh.visible = true;
    }
    const heat = stage >= 2 ? 1.5 : 1;
    for (let i = 0; i < sparkCount * heat; i++) {
      this.hemisphere(normal, (2 + this.rng() * 3.5) * heat);
      this.sparks.emit(point, this.v.clone(), 0.18 + this.rng() * 0.25, 0.012 + this.rng() * 0.01);
    }
  }

  /** 파열: 재 먼지 + 큰 스파크 다발. */
  shatterBurst(center: Vec3Like, radius: number, height: number): void {
    for (let i = 0; i < 26; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = this.rng() * radius;
      const origin = { x: center.x + Math.cos(a) * r, y: center.y + this.rng() * height, z: center.z + Math.sin(a) * r };
      this.v.set(Math.cos(a) * (0.6 + this.rng()), 0.4 + this.rng() * 0.9, Math.sin(a) * (0.6 + this.rng()));
      this.dust.emit(origin, this.v.clone(), 0.7 + this.rng() * 0.6, 0.09 + this.rng() * 0.1);
    }
    for (let i = 0; i < 40; i++) {
      this.hemisphere({ x: 0, y: 1, z: 0 }, 2.5 + this.rng() * 4);
      this.sparks.emit({ x: center.x, y: center.y + height * 0.5, z: center.z }, this.v.clone(), 0.25 + this.rng() * 0.35, 0.014 + this.rng() * 0.012);
    }
  }

  /** Tier 3 열기 충격파 링. */
  heatShockwave(center: Vec3Like, radius: number): void {
    const ring = this.rings.find((r) => !r.active) ?? this.rings.reduce((a, b) => (a.age > b.age ? a : b));
    ring.active = true;
    ring.age = 0;
    ring.radius = radius;
    ring.mesh.position.set(center.x, Math.max(0.03, center.y * 0.3), center.z);
    ring.mesh.visible = true;
  }

  update(dt: number): void {
    this.sparks.update(dt);
    this.dust.update(dt);
    for (const chip of this.chips) {
      if (!chip.mesh.visible) continue;
      chip.life -= dt;
      if (chip.life <= 0) {
        chip.mesh.visible = false;
        continue;
      }
      chip.vel.y += GRAVITY * dt;
      chip.mesh.position.addScaledVector(chip.vel, dt);
      if (chip.mesh.position.y < 0.01) {
        chip.mesh.position.y = 0.01;
        chip.vel.y = Math.abs(chip.vel.y) * 0.3;
        chip.vel.x *= 0.6;
        chip.vel.z *= 0.6;
      }
      chip.mesh.rotation.x += chip.spin.x * dt;
      chip.mesh.rotation.y += chip.spin.y * dt;
    }
    for (const ring of this.rings) {
      if (!ring.active) continue;
      ring.age += dt;
      const t = ring.age / RING_DURATION;
      if (t >= 1) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      const eased = 1 - Math.pow(1 - t, 3);
      ring.mesh.scale.setScalar(Math.max(0.05, ring.radius * eased));
      ring.material.opacity = (1 - t) * 0.9;
    }
  }

  get activeRingCount(): number {
    return this.rings.filter((r) => r.active).length;
  }

  /** 법선 쪽 반구 무작위 방향 × 속력 → this.v */
  private hemisphere(normal: Vec3Like, speed: number): void {
    this.v.set(this.rng() * 2 - 1, this.rng() * 2 - 1, this.rng() * 2 - 1).normalize();
    const n = normal as THREE.Vector3Like;
    if (this.v.x * n.x + this.v.y * n.y + this.v.z * n.z < 0) this.v.multiplyScalar(-1);
    this.v.multiplyScalar(speed);
  }
}
```

## 수정 — `src/Rigs/Drone/DroneCameraRig.ts` (196줄)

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
      this.smoothedEyeY + hoverOffsetY - Math.sin(this.pitchRad) * this.punchBack,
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

## 수정 — `src/Rigs/Drone/DroneRig.ts` (315줄)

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
    this.controller.computeColliderMovement(this.collider, desired, undefined, GROUPS_DRONE);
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

## 수정 — `src/Rigs/Drone/Fpv/FpvHud.ts` (440줄)

```ts
import * as THREE from 'three';
import type { Vec3Like } from '../../../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../../Core/Events/Signal.ts';
import { GAME_STATE_POLICIES } from '../../../Core/StateMachine/GameState.ts';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { cardinalLabel, headingFromYaw, horizontalDistance, relativeBearing } from './CompassMath.ts';
import { gaugeVisualState } from './FpvEffectState.ts';

export interface FpvHudFrame {
  readonly camera: THREE.PerspectiveCamera;
  /** 드론(눈) 수평 위치. */
  readonly eyePosition: Vec3Like;
  /** 드론 지면 접점 높이 (거리 보조선 투사 기준). */
  readonly groundY: number;
  readonly yawRad: number;
  readonly timeSec: number;
}

/** 나침반 상태 (검증·디버그 조회용). */
export interface CompassReadout {
  readonly headingDeg: number;
  readonly bunkerRelativeDeg: number;
  readonly bunkerDistanceM: number;
  readonly bunkerOnStrip: boolean;
  readonly markerX: number;
}

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;
const SLATE = VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min;

const COMPASS_WIDTH = 560;
const COMPASS_TICK_STEP_DEG = 5;
const BATTERY_ARC = { cx: 74, cy: 74, r: 56, startDeg: 135, sweepDeg: 270 } as const;
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 다이제틱 FPV HUD. 원격 드론 카메라 피드 위에 겹친 계기 레이어.
 * 게이지·적재는 EventBus(GaugeState, CargoUpdated)만 구독해 갱신하고 게임 로직을 호출하지 않는다.
 * 나침반·거리 보조선은 매 프레임 카메라 자세로 다시 계산한다.
 */
export class FpvHud {
  readonly root: HTMLDivElement;

  private readonly config: DroneRigConfig;
  private readonly bunker: Vec3Like;
  private readonly unsubscribers: Unsubscribe[] = [];
  private readonly el: ReturnType<FpvHud['buildDom']>;
  private readonly tickPool: SVGLineElement[] = [];
  private readonly labelPool: SVGTextElement[] = [];
  private readonly projected = new THREE.Vector3();
  private gaugeCurrent = 1;
  private gaugeMax = 1;
  private heatLoad = 0;
  private depleted = false;
  private cargoLoad = 0;
  private cargoMax = 1;
  private targetNodeId: string | null = null;
  private compass: CompassReadout = { headingDeg: 0, bunkerRelativeDeg: 0, bunkerDistanceM: 0, bunkerOnStrip: true, markerX: 0 };

  constructor(container: HTMLElement, bus: GameEventBus, config: DroneRigConfig, bunkerHatchPosition: Vec3Like) {
    this.config = config;
    this.bunker = { ...bunkerHatchPosition };
    injectStyles();
    this.root = document.createElement('div');
    this.root.className = 'fpv-hud';
    this.root.style.display = 'none';
    this.el = this.buildDom();
    container.appendChild(this.root);

    this.unsubscribers.push(
      bus.subscribe('GaugeState', (e) => {
        this.gaugeCurrent = e.current;
        this.gaugeMax = e.max;
        this.depleted = e.isDepleted;
        this.heatLoad = e.heatLoadRatio ?? this.heatLoad;
        this.renderGauge();
      }),
      bus.subscribe('CargoUpdated', (e) => {
        this.cargoLoad = e.currentLoad;
        this.cargoMax = e.maxCapacity;
        this.renderCargo();
      }),
      // Step 3: 조준 대상이 잡히면 레티클이 시안으로 살짝 커진다 (다이제틱 피드백)
      bus.subscribe('StrikeTargetChanged', (e) => {
        this.targetNodeId = e.nodeId;
        this.root.classList.toggle('is-target-locked', e.nodeId !== null);
        this.root.classList.toggle('is-target-assist', e.mode === 'assist');
      }),
      // 적재함이 가득 찬 채 원석을 놓치면 적재 패널이 주황으로 깜빡인다
      bus.subscribe('CargoFull', () => {
        this.root.classList.remove('is-cargo-alert');
        void this.root.offsetWidth;
        this.root.classList.add('is-cargo-alert');
      }),
      bus.subscribe('GameStateChanged', (e) => {
        const view = GAME_STATE_POLICIES[e.current].view;
        this.setVisible(view === 'DroneFPV');
      }),
    );
    this.renderGauge();
    this.renderCargo();
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? '' : 'none';
  }

  get isVisible(): boolean {
    return this.root.style.display !== 'none';
  }

  /** 현재 레티클이 잡은 파괴 노드 ID (없으면 null). */
  get reticleTarget(): string | null {
    return this.targetNodeId;
  }

  get compassReadout(): CompassReadout {
    return this.compass;
  }

  update(frame: FpvHudFrame): void {
    if (!this.isVisible) return;
    this.updateCompass(frame);
    this.updateRangeTicks(frame);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.root.remove();
  }

  // ───────────── 게이지·적재 (이벤트 구동) ─────────────

  private renderGauge(): void {
    const state = gaugeVisualState(this.gaugeCurrent, this.gaugeMax, this.config.gaugeWarningRatio);
    const arcLength = (BATTERY_ARC.r * Math.PI * BATTERY_ARC.sweepDeg) / 180;
    this.el.battFill.setAttribute('stroke-dashoffset', String(arcLength * (1 - state.ratio)));
    // CSS 규칙이 SVG 표현 속성보다 우선하므로 인라인 스타일로 칠한다
    this.el.battFill.style.stroke = state.color;
    this.el.battValue.textContent = `${Math.round(state.ratio * 100)}`;
    this.el.battValue.setAttribute('fill', state.isWarning ? HEAT : WHITE);
    this.el.heatFill.style.width = `${Math.round(Math.max(0, Math.min(1, this.heatLoad)) * 100)}%`;
    this.el.heatFill.style.background = this.heatLoad > 0.75 ? HEAT : CYAN;
    this.root.classList.toggle('is-warning', state.isWarning || this.depleted);
    this.el.warning.textContent = this.depleted ? 'SIGNAL LOST // EMERGENCY RECALL' : 'THERMAL WARNING // RETURN TO HATCH';
  }

  private renderCargo(): void {
    const ratio = this.cargoMax > 0 ? Math.min(1, this.cargoLoad / this.cargoMax) : 0;
    const full = this.cargoMax > 0 && this.cargoLoad >= this.cargoMax;
    this.el.cargoFill.style.width = `${ratio * 100}%`;
    this.el.cargoText.textContent = `${this.cargoLoad} / ${this.cargoMax}`;
    this.root.classList.toggle('is-cargo-full', full);
  }

  // ───────────── 나침반 ─────────────

  private updateCompass(frame: FpvHudFrame): void {
    const span = this.config.fpv.compassSpanDeg;
    const heading = headingFromYaw(frame.yawRad);
    const headingDeg = THREE.MathUtils.radToDeg(heading);
    const pxPerDeg = COMPASS_WIDTH / span;
    const center = COMPASS_WIDTH / 2;

    // 방위 눈금: 시야 범위 안의 5° 간격 눈금을 풀에서 꺼내 배치
    const first = Math.ceil((headingDeg - span / 2) / COMPASS_TICK_STEP_DEG) * COMPASS_TICK_STEP_DEG;
    let tickIndex = 0;
    let labelIndex = 0;
    for (let deg = first; deg <= headingDeg + span / 2; deg += COMPASS_TICK_STEP_DEG) {
      const x = center + (deg - headingDeg) * pxPerDeg;
      const norm = ((deg % 360) + 360) % 360;
      const major = norm % 15 === 0;
      const tick = this.pooledTick(tickIndex++);
      tick.setAttribute('x1', x.toFixed(1));
      tick.setAttribute('x2', x.toFixed(1));
      tick.setAttribute('y1', major ? '24' : '29');
      tick.setAttribute('y2', '36');
      if (major) {
        const label = this.pooledLabel(labelIndex++);
        const isCardinal = norm % 45 === 0;
        label.textContent = isCardinal ? cardinalLabel(THREE.MathUtils.degToRad(norm)) : String(norm).padStart(3, '0');
        label.setAttribute('x', x.toFixed(1));
        label.setAttribute('class', isCardinal ? 'cardinal' : 'degree');
      }
    }
    for (let i = tickIndex; i < this.tickPool.length; i++) this.tickPool[i].setAttribute('visibility', 'hidden');
    for (let i = labelIndex; i < this.labelPool.length; i++) this.labelPool[i].setAttribute('visibility', 'hidden');
    this.el.headingText.textContent = `${cardinalLabel(heading)} ${String(Math.round(headingDeg) % 360).padStart(3, '0')}°`;

    // 벙커 귀환 마커: Δθ = atan2(Δx, −Δz) − heading
    const rel = relativeBearing(frame.eyePosition, this.bunker, frame.yawRad);
    const relDeg = THREE.MathUtils.radToDeg(rel);
    const distance = horizontalDistance(frame.eyePosition, this.bunker);
    const half = span / 2;
    const onStrip = Math.abs(relDeg) <= half;
    // 띠 밖이면 가장자리 안쪽(페이드 영역 밖)에 고정하고 화살표로 방향을 알린다
    const edgeInset = 40;
    const markerX = onStrip ? center + relDeg * pxPerDeg : relDeg < 0 ? edgeInset : COMPASS_WIDTH - edgeInset;
    this.el.marker.style.left = `${markerX}px`;
    this.el.marker.classList.toggle('pinned-left', !onStrip && relDeg < 0);
    this.el.marker.classList.toggle('pinned-right', !onStrip && relDeg > 0);
    this.el.markerText.textContent = `BUNKER ${Math.round(distance)}m`;
    this.compass = { headingDeg: wrapDeg(headingDeg), bunkerRelativeDeg: relDeg, bunkerDistanceM: distance, bunkerOnStrip: onStrip, markerX };
  }

  private pooledTick(i: number): SVGLineElement {
    let tick = this.tickPool[i];
    if (!tick) {
      tick = document.createElementNS(SVG_NS, 'line');
      tick.setAttribute('class', 'tick');
      this.el.compassTicks.appendChild(tick);
      this.tickPool.push(tick);
    }
    tick.setAttribute('visibility', 'visible');
    return tick;
  }

  private pooledLabel(i: number): SVGTextElement {
    let label = this.labelPool[i];
    if (!label) {
      label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('y', '18');
      label.setAttribute('text-anchor', 'middle');
      this.el.compassTicks.appendChild(label);
      this.labelPool.push(label);
    }
    label.setAttribute('visibility', 'visible');
    return label;
  }

  // ───────────── 전방 투사 거리 보조선 ─────────────

  /** 지면 위 전방 1.5m·2.2m 지점을 화면에 투사해 레티클 양옆 눈금 높이로 쓴다 (시선 Pitch에 따라 움직임). */
  private updateRangeTicks(frame: FpvHudFrame): void {
    const height = this.root.clientHeight || window.innerHeight;
    const fx = -Math.sin(frame.yawRad);
    const fz = -Math.cos(frame.yawRad);
    const fpv = this.config.fpv;
    const ys: number[] = [];
    for (const d of [fpv.strikeRangeMinMeters, fpv.strikeRangeMaxMeters]) {
      this.projected.set(frame.eyePosition.x + fx * d, frame.groundY, frame.eyePosition.z + fz * d).project(frame.camera);
      ys.push(this.projected.z < 1 && Math.abs(this.projected.y) <= 1.2 ? (1 - (this.projected.y + 1) / 2) * height : Number.NaN);
    }
    const [near, far] = ys;
    const visible = Number.isFinite(near) && Number.isFinite(far);
    this.el.range.style.display = visible ? '' : 'none';
    if (!visible) return;
    const top = Math.min(near, far);
    const bottom = Math.max(near, far);
    this.el.range.style.top = `${top}px`;
    this.el.range.style.height = `${Math.max(2, bottom - top)}px`;
  }

  // ───────────── DOM ─────────────

  private buildDom() {
    const fpv = this.config.fpv;
    const arcLength = (BATTERY_ARC.r * Math.PI * BATTERY_ARC.sweepDeg) / 180;
    const arcPath = describeArc(BATTERY_ARC.cx, BATTERY_ARC.cy, BATTERY_ARC.r, BATTERY_ARC.startDeg, BATTERY_ARC.sweepDeg);
    this.root.innerHTML = `
      <div class="fpv-link">DRN-01 <span class="rec"></span> FPV LINK <span class="bars"><i></i><i></i><i></i><i></i></span></div>

      <div class="fpv-compass">
        <svg width="${COMPASS_WIDTH}" height="40" viewBox="0 0 ${COMPASS_WIDTH} 40">
          <line class="baseline" x1="0" y1="36" x2="${COMPASS_WIDTH}" y2="36"/>
          <g class="ticks"></g>
          <path class="caret" d="M ${COMPASS_WIDTH / 2 - 6} 40 L ${COMPASS_WIDTH / 2} 33 L ${COMPASS_WIDTH / 2 + 6} 40 Z"/>
        </svg>
        <div class="heading">N 000°</div>
        <div class="bunker-marker">
          <span class="arrow left">◀</span>
          <svg class="icon" width="22" height="16" viewBox="0 0 22 16">
            <path d="M2 15 L2 8 Q11 0 20 8 L20 15 Z" fill="none" stroke-width="1.6"/>
            <rect x="8" y="9" width="6" height="6" stroke-width="1.4" fill="none"/>
            <line x1="11" y1="0.5" x2="11" y2="4" stroke-width="1.4"/>
          </svg>
          <span class="arrow right">▶</span>
          <span class="label">BUNKER 0m</span>
        </div>
      </div>

      <div class="fpv-reticle">
        <svg width="64" height="64" viewBox="0 0 64 64">
          <circle cx="32" cy="32" r="2.2"/>
          <line x1="32" y1="14" x2="32" y2="24"/><line x1="32" y1="40" x2="32" y2="50"/>
          <line x1="14" y1="32" x2="24" y2="32"/><line x1="40" y1="32" x2="50" y2="32"/>
        </svg>
      </div>
      <div class="fpv-range">
        <div class="bracket left"><span class="far">${fpv.strikeRangeMaxMeters.toFixed(1)}m</span><span class="near">${fpv.strikeRangeMinMeters.toFixed(1)}m</span></div>
        <div class="bracket right"><span class="far">${fpv.strikeRangeMaxMeters.toFixed(1)}m</span><span class="near">${fpv.strikeRangeMinMeters.toFixed(1)}m</span></div>
      </div>

      <div class="fpv-warning">THERMAL WARNING // RETURN TO HATCH</div>

      <div class="fpv-battery plate">
        <svg width="148" height="132" viewBox="0 0 148 132">
          <path class="track" d="${arcPath}"/>
          <path class="fill" d="${arcPath}" stroke-dasharray="${arcLength} ${arcLength}" stroke-dashoffset="0"/>
          <text class="value" x="74" y="80" text-anchor="middle">100</text>
          <text class="unit" x="74" y="98" text-anchor="middle">% BATT</text>
        </svg>
        <div class="heat"><span>HEAT</span><div class="bar"><div class="fill"></div></div></div>
      </div>

      <div class="fpv-cargo plate">
        <div class="row"><span class="title">CARGO</span><span class="value">0 / 0</span></div>
        <div class="bar"><div class="fill"></div><div class="segments"></div></div>
        <div class="full">CARGO FULL</div>
      </div>
    `;
    const q = <T extends Element>(selector: string) => {
      const found = this.root.querySelector<T>(selector);
      if (!found) throw new Error(`HUD 요소 누락: ${selector}`);
      return found;
    };
    return {
      compassTicks: q<SVGGElement>('.fpv-compass .ticks'),
      headingText: q<HTMLDivElement>('.fpv-compass .heading'),
      marker: q<HTMLDivElement>('.bunker-marker'),
      markerText: q<HTMLSpanElement>('.bunker-marker .label'),
      range: q<HTMLDivElement>('.fpv-range'),
      warning: q<HTMLDivElement>('.fpv-warning'),
      battFill: q<SVGPathElement>('.fpv-battery .fill'),
      battValue: q<SVGTextElement>('.fpv-battery .value'),
      heatFill: q<HTMLDivElement>('.fpv-battery .heat .fill'),
      cargoFill: q<HTMLDivElement>('.fpv-cargo .bar .fill'),
      cargoText: q<HTMLSpanElement>('.fpv-cargo .value'),
    };
  }
}

/** SVG 원호 경로 (시작 각, 시계 방향 sweep, 도 단위, 0° = 오른쪽). */
function describeArc(cx: number, cy: number, r: number, startDeg: number, sweepDeg: number): string {
  const toXY = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };
  const [x1, y1] = toXY(startDeg);
  const [x2, y2] = toXY(startDeg + sweepDeg);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${sweepDeg > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

function wrapDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

let stylesInjected = false;

function injectStyles(): void {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
  .fpv-hud { position: fixed; inset: 0; pointer-events: none; z-index: 5; color: ${WHITE};
    font: 600 12px/1.2 Consolas, "D2Coding", "Courier New", monospace; letter-spacing: 0.08em;
    text-shadow: 0 0 3px rgba(0,0,0,0.85), 0 1px 1px rgba(0,0,0,0.9); }
  .fpv-hud svg { overflow: visible; }
  .fpv-hud .plate { background: linear-gradient(180deg, rgba(43,47,54,0.62), rgba(43,47,54,0.42));
    border: 1px solid rgba(0,229,255,0.35); border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(240,248,255,0.04); }

  .fpv-link { position: absolute; top: 16px; left: 18px; font-size: 11px; color: ${CYAN}; opacity: 0.9; }
  .fpv-link .rec { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: ${HEAT};
    margin: 0 4px; animation: fpv-blink 1.2s steps(2) infinite; }
  .fpv-link .bars i { display: inline-block; width: 3px; margin-left: 2px; background: ${CYAN}; vertical-align: bottom; }
  .fpv-link .bars i:nth-child(1) { height: 4px } .fpv-link .bars i:nth-child(2) { height: 6px }
  .fpv-link .bars i:nth-child(3) { height: 8px } .fpv-link .bars i:nth-child(4) { height: 10px }

  .fpv-compass { position: absolute; top: 12px; left: 50%; width: ${COMPASS_WIDTH}px; height: 74px; transform: translateX(-50%);
    background: linear-gradient(90deg, transparent, rgba(43,47,54,0.5) 15%, rgba(43,47,54,0.5) 85%, transparent); }
  .fpv-compass > svg { -webkit-mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent);
    mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent); }
  .fpv-compass .baseline { stroke: ${CYAN}; stroke-opacity: 0.45; stroke-width: 1; }
  .fpv-compass .tick { stroke: ${WHITE}; stroke-opacity: 0.75; stroke-width: 1.2; }
  .fpv-compass text { fill: ${WHITE}; font-size: 10px; }
  .fpv-compass text.cardinal { fill: ${CYAN}; font-size: 12px; font-weight: 700; }
  .fpv-compass .caret { fill: ${CYAN}; }
  .fpv-compass .heading { position: absolute; top: 42px; left: 50%; transform: translateX(-50%); color: ${CYAN}; font-size: 11px; }
  .bunker-marker { position: absolute; top: 2px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center;
    color: ${CYAN}; transition: none; }
  .bunker-marker .icon { stroke: ${CYAN}; filter: drop-shadow(0 0 2px rgba(0,229,255,0.8)); background: rgba(43,47,54,0.7); padding: 2px 3px; border-radius: 2px; }
  .bunker-marker .label { margin-top: 44px; font-size: 10px; white-space: nowrap; }
  .bunker-marker .arrow { display: none; position: absolute; top: 2px; font-size: 13px; }
  .bunker-marker.pinned-left .arrow.left { display: block; left: -18px; }
  .bunker-marker.pinned-right .arrow.right { display: block; right: -18px; }
  .bunker-marker.pinned-left .label, .bunker-marker.pinned-right .label { color: ${HEAT}; }
  .fpv-hud.is-warning .bunker-marker { animation: fpv-blink 0.7s steps(2) infinite; }

  .fpv-reticle { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
  .fpv-reticle svg { stroke: ${CYAN}; stroke-width: 1.4; fill: ${CYAN}; filter: drop-shadow(0 0 2px rgba(0,0,0,0.9));
    transition: transform 90ms ease-out, filter 90ms ease-out; }
  .fpv-hud.is-target-locked .fpv-reticle svg { transform: scale(1.18); stroke-width: 1.8;
    filter: drop-shadow(0 0 2px rgba(0,0,0,0.9)) drop-shadow(0 0 6px ${CYAN}); }
  @keyframes fpv-cargo-alert { 0%, 100% { box-shadow: 0 0 0 rgba(255,77,26,0); } 20%, 60% { box-shadow: 0 0 16px rgba(255,77,26,0.9); border-color: #FF4D1A; } }
  .fpv-hud.is-cargo-alert .fpv-cargo { animation: fpv-cargo-alert 0.9s ease-out; }
  .fpv-range { position: absolute; left: 50%; width: 0; }
  .fpv-range .bracket { position: absolute; top: 0; bottom: 0; width: 14px; border: 1.4px solid ${CYAN}; opacity: 0.9;
    filter: drop-shadow(0 0 2px rgba(0,0,0,0.9)); }
  .fpv-range .bracket.left { right: 56px; border-right: none; }
  .fpv-range .bracket.right { left: 56px; border-left: none; }
  .fpv-range .bracket span { position: absolute; font-size: 10px; color: ${CYAN}; white-space: nowrap; }
  .fpv-range .bracket .far { top: -7px; } .fpv-range .bracket .near { bottom: -7px; }
  .fpv-range .bracket.left span { right: 18px; } .fpv-range .bracket.right span { left: 18px; }

  .fpv-warning { position: absolute; left: 50%; bottom: 118px; transform: translateX(-50%); display: none;
    padding: 6px 14px; color: ${HEAT}; border: 1px solid ${HEAT}; background: rgba(43,47,54,0.55); font-size: 14px; font-weight: 700;
    letter-spacing: 0.16em; animation: fpv-blink 0.7s steps(2) infinite; }
  .fpv-hud.is-warning .fpv-warning { display: block; }

  .fpv-battery { position: absolute; left: 22px; bottom: 22px; width: 148px; padding: 6px 0 10px; }
  .fpv-battery .track { fill: none; stroke: rgba(240,248,255,0.16); stroke-width: 9; stroke-linecap: round; }
  .fpv-battery .fill { fill: none; stroke: ${CYAN}; stroke-width: 9; stroke-linecap: round; transition: stroke-dashoffset 120ms linear; }
  .fpv-battery .value { font-size: 30px; font-weight: 700; fill: ${WHITE}; }
  .fpv-battery .unit { font-size: 10px; fill: ${CYAN}; letter-spacing: 0.12em; }
  .fpv-hud.is-warning .fpv-battery { border-color: ${HEAT}; }
  .fpv-hud.is-warning .fpv-battery .fill { animation: fpv-blink 0.7s steps(2) infinite; }
  .fpv-battery .heat { display: flex; align-items: center; gap: 8px; padding: 0 14px; font-size: 10px; }
  .fpv-battery .heat .bar { flex: 1; height: 5px; background: rgba(240,248,255,0.14); }
  .fpv-battery .heat .fill { height: 100%; width: 0; background: ${CYAN}; }

  .fpv-cargo { position: absolute; right: 22px; bottom: 22px; width: 220px; padding: 10px 12px 12px; }
  .fpv-cargo .row { display: flex; justify-content: space-between; margin-bottom: 7px; }
  .fpv-cargo .title { color: ${CYAN}; } .fpv-cargo .value { font-size: 14px; }
  .fpv-cargo .bar { position: relative; height: 12px; background: rgba(240,248,255,0.12); }
  .fpv-cargo .bar .fill { height: 100%; width: 0; background: linear-gradient(90deg, rgba(0,229,255,0.65), ${CYAN}); transition: width 160ms ease-out; }
  .fpv-cargo .bar .segments { position: absolute; inset: 0;
    background: repeating-linear-gradient(90deg, transparent 0 18px, rgba(43,47,54,0.9) 18px 20px); }
  .fpv-cargo .full { display: none; margin-top: 7px; color: ${SLATE}; background: ${CYAN}; text-align: center;
    font-weight: 700; letter-spacing: 0.2em; text-shadow: none; padding: 2px 0; }
  .fpv-hud.is-cargo-full .fpv-cargo { border-color: ${CYAN}; box-shadow: 0 0 12px rgba(0,229,255,0.45); }
  .fpv-hud.is-cargo-full .fpv-cargo .full { display: block; }

  @keyframes fpv-blink { 50% { opacity: 0.25; } }
  `;
  document.head.appendChild(style);
}
```

## 수정 — `src/Rigs/Shared/DesktopInput.ts` (93줄)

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
    });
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

## 수정 — `src/main.ts` (242줄)

```ts
/**
 * Step 3 실행 진입점: 소형 원격 드론(0.8m) FPV 시험장 + 양팔 공압 마이크로 치즐 채굴.
 * 코어(Core·Data) 위에 드론 리그·뷰모델·FPV 후처리·다이제틱 HUD·채굴 시스템을 조립하고,
 * 고정 1/60초 물리 틱 + 렌더 보간 루프로 돌린다. 파쇄 순간 히트스톱이 시뮬레이션 시간을 0.018초 멈춘다.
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
import { loadVolcanicNodesConfig } from './Data/Configs/VolcanicNodeConfig.ts';
import { CargoHold } from './Data/Models/CargoHold.ts';
import { UpgradeLevels } from './Data/Models/UpgradeLevels.ts';
import { showVerifierOverlay } from './Debug/DebugOverlay.ts';
import { runStep1Verification } from './Debug/Step1ArchitectureVerifier.ts';
import { Step2DebugHarness } from './Debug/Step2DebugHarness.ts';
import { runStep2Verification } from './Debug/Step2RigVerifier.ts';
import { Step3HarvestHarness } from './Debug/Step3HarvestHarness.ts';
import { runStep3Verification } from './Debug/Step3HarvestVerifier.ts';
import { STEP3_NODE_PLACEMENTS } from './Debug/Step3NodeField.ts';
import { BUNKER_HATCH_POSITION, DRONE_SPAWN, buildTestRangePhysics } from './Debug/Step2TestRange.ts';
import { buildTestRangeVisuals } from './Debug/Step2TestRangeVisuals.ts';
import { Stage1HarvestKit, readAimPose } from './Harvest/Stage1HarvestKit.ts';
import { DroneRig } from './Rigs/Drone/DroneRig.ts';
import { DroneViewmodel } from './Rigs/Drone/DroneViewmodel.ts';
import { FpvEffectState } from './Rigs/Drone/Fpv/FpvEffectState.ts';
import { FpvHud } from './Rigs/Drone/Fpv/FpvHud.ts';
import { FpvPostProcess } from './Rigs/Drone/Fpv/FpvPostProcess.ts';
import { DesktopInput } from './Rigs/Shared/DesktopInput.ts';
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
  const range = buildTestRangeVisuals();
  scene.add(range.root);

  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = FIXED_DT;
  buildTestRangePhysics(RAPIER, world);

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
  const hud = new FpvHud(app, bus, droneConfig, BUNKER_HATCH_POSITION);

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
    placements: STEP3_NODE_PLACEMENTS,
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

  // ── 입력 ──
  let keyboardMove = { forward: 0, right: 0 };
  let harness: Step2DebugHarness | null = null;
  let harvestHarness: Step3HarvestHarness | null = null;
  const input = new DesktopInput(renderer.domElement, {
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
    onPointerLockChange: (locked) => harness?.setPointerLocked(locked),
  });
  // 브라우저 자동재생 규칙: 사용자 입력(키·클릭) 뒤에만 AudioContext를 만든다
  window.addEventListener('keydown', unlockAudio, { once: true });
  harness = new Step2DebugHarness({
    bus, gsm, rigs, drone, viewmodel, hud, effects, cargo, input, balance,
    gaugeMax: effectAt('DroneBatteryMax'),
    onTierKey: (tier) => harvestHarness?.setTier(tier),
  });
  harvestHarness = new Step3HarvestHarness({ bus, gsm, drone, kit: harvest, cargo, upgrades, hud, chisel: chiselConfig });
  renderer.domElement.addEventListener('pointerdown', unlockAudio, { once: true });
  // 출격 전: 드론을 출발점에 세워 둔다 (상태 BUNKER_FPS → 이동 잠금은 상태 정책이 정한다)
  rigs.activate(drone.stage, DRONE_SPAWN);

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
    range.update(elapsed);
    hud.update({ camera, eyePosition: eyeWorld, groundY: drone.interpolatedGroundY, yawRad: drone.cameraRig.yaw, timeSec: elapsed });
    harness?.update();
    post.render(dt, elapsed);
  });
}

/** Step 1·2·3 자동 검증을 콘솔에 남기고, 실패했을 때만 화면에 띄운다. */
async function runVerifiers(): Promise<void> {
  const step1 = runStep1Verification(console);
  const step2 = await runStep2Verification(console);
  const step3 = await runStep3Verification(console);
  for (const report of [step1, step2, step3]) if (!report.pass) showVerifierOverlay(report);
}

void boot();
```
