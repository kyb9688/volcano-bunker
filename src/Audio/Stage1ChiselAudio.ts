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
