import type { HangarAudioConfig } from '../Data/Configs/BunkerHangarConfig.ts';

/**
 * Step 5 벙커 격납고 절차적 효과음 (외부 에셋 없음). 출력은 AudioBandRouter 입구로 들어가므로
 * 인간 1인칭(HumanBunker)도 1단계 대역 규칙(140Hz 하이패스)을 그대로 따른다 → 발소리도 둔탁한 저음 대신 '챙' 하는 철판음.
 *  - playBunkerFootstep: 철판 격자 위 발소리 (짧은 금속 핑 + 고역 잡음 스침), 달리면 더 크고 밝게
 *  - playPickup / playPutDown: 철제 바구니·석화 덩어리를 드는 마찰음 / 내려놓는 '쿵' 금속 임팩트
 *  - playConsoleZoom: 콘솔 접속 상승 톤 (CRT 고주파 휘슬)
 *  - playSyncStatic: 링크 동기화 지직거림 (0.35초 잡음 + 수평 동기 버즈)
 *  - playHatch: 해치·셔터 유압 개폐 (공기 배출 + 기계 덜컹)
 *  - playDeny: 거절 2음 버저
 */
export class BunkerHangarAudio {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly gains: HangarAudioConfig;
  private readonly noise: AudioBuffer;
  private readonly rng: () => number;

  constructor(ctx: BaseAudioContext, destination: AudioNode, gains: HangarAudioConfig, rng: () => number = Math.random) {
    this.ctx = ctx;
    this.gains = gains;
    this.rng = rng;
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(destination);
    const length = Math.floor(ctx.sampleRate * 0.6);
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = rng() * 2 - 1;
  }

  playBunkerFootstep(intensity: number, sprinting: boolean, when = this.ctx.currentTime): void {
    const g = this.gains.footstepGain * (0.55 + 0.45 * Math.min(1, intensity)) * (sprinting ? 1.25 : 1);
    const j = 0.92 + this.rng() * 0.16;
    this.tone('triangle', 520 * j, 380 * j, when, 0.002, 0.06, g * 0.6);
    this.tone('sine', 1460 * j, 1300 * j, when, 0.001, 0.04, g * 0.25);
    this.noiseBurst(when, 0.05, 'bandpass', (sprinting ? 3200 : 2600) * j, 1.6, g * 0.55);
  }

  playPickup(heavy: boolean, when = this.ctx.currentTime): void {
    const g = this.gains.pickupGain;
    this.noiseBurst(when, 0.12, 'bandpass', heavy ? 900 : 1400, 1.1, g * 0.6);
    this.tone('triangle', heavy ? 260 : 340, heavy ? 420 : 520, when + 0.02, 0.01, 0.12, g * 0.45);
  }

  playPutDown(heavy: boolean, when = this.ctx.currentTime): void {
    const g = this.gains.pickupGain;
    this.tone('triangle', heavy ? 300 : 420, heavy ? 170 : 240, when, 0.002, 0.14, g * 0.8);
    this.tone('sine', 1800, 1500, when, 0.001, 0.05, g * 0.2);
    this.noiseBurst(when, 0.08, 'bandpass', 1100, 1.2, g * 0.5);
  }

  playConsoleZoom(duration: number, when = this.ctx.currentTime): void {
    const g = this.gains.syncGain;
    this.tone('sine', 900, 3400, when, 0.04, duration, g * 0.35);
    this.tone('square', 15700, 15600, when, 0.02, duration, g * 0.04);
    this.noiseBurst(when, duration, 'highpass', 2400, 0.7, g * 0.18);
  }

  playSyncStatic(duration: number, when = this.ctx.currentTime): void {
    const g = this.gains.syncGain;
    this.noiseBurst(when, duration, 'bandpass', 2000, 0.5, g * 0.9);
    // 수평 동기 버즈 (60Hz 배음 대신 대역 안의 고조파만)
    this.tone('sawtooth', 480, 470, when, 0.005, duration, g * 0.16);
    this.tone('square', 1920, 1880, when, 0.005, duration * 0.6, g * 0.08);
  }

  playHatch(open: boolean, duration: number, when = this.ctx.currentTime): void {
    const g = this.gains.hatchGain;
    this.noiseBurst(when, Math.min(0.35, duration), 'highpass', 3000, 0.8, g * 0.6);
    this.tone('triangle', open ? 220 : 300, open ? 340 : 200, when, 0.02, duration, g * 0.4);
    this.tone('triangle', 760, 640, when + duration, 0.002, 0.09, g * 0.7);
  }

  playDeny(when = this.ctx.currentTime): void {
    const g = this.gains.denyGain;
    this.tone('square', 520, 520, when, 0.005, 0.09, g * 0.35);
    this.tone('square', 390, 390, when + 0.11, 0.005, 0.12, g * 0.35);
  }

  private tone(type: OscillatorType, f0: number, f1: number, when: number, attack: number, duration: number, peak: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, when);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + duration);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + attack);
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    osc.connect(env).connect(this.out);
    osc.start(when);
    osc.stop(when + duration + 0.02);
  }

  private noiseBurst(when: number, duration: number, type: BiquadFilterType, freq: number, q: number, peak: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = duration > this.noise.duration;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + Math.min(0.004, duration * 0.2));
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    src.connect(filter).connect(env).connect(this.out);
    src.start(when, this.rng() * 0.2);
    src.stop(when + duration + 0.02);
  }
}
