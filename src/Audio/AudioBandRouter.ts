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
