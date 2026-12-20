import type { ProcessingStationsConfig, StationSpectacleConfig } from '../Data/Configs/ProcessingStationsConfig.ts';

/**
 * Step 6 공방 절차적 오디오 (WorkshopProcessingAudio, 외부 에셋 없음). 출력은 AudioBandRouter 입구로 들어간다.
 *  1. playHopperDump(sec)        : 자갈·금속 원석이 철제 호퍼에 쏟아지는 연속 충돌 노이즈 버스트 (0.45초)
 *  2. playFurnaceCycle(timeline) : 무거운 레버 래칫 '철컥' + 저음 연소 럼블 + 고압 증기 '치이익!' 화이트노이즈
 *  3. playThermalSurge(timeline) : 유압 프레스 압축 공명(160Hz → 65Hz) + 전력 서지 차임(880Hz → 1760Hz) + 열전지 배출 '찰칵-팅!'
 *  4. playChemicalRefine(timeline): 슬롯 회전 잠금 '딸깍' + 밴드패스 변조 액체 기포 보글거림(1.6초) + 청록 완료 차임
 *  + playTrayDrop / playCollect / playBackgroundBatch: 트레이 '툭', 자석 흡입 회수, 자동 정련 배치 완료 짧은 신호
 * 모든 시각은 설비 설정의 연출 시간표(spectacle)와 같은 값을 쓴다 → 소리와 화면이 같은 순간에 맞는다.
 */
export class WorkshopProcessingAudio {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly gains: ProcessingStationsConfig['audio'];
  private readonly noise: AudioBuffer;
  private readonly rng: () => number;

  constructor(ctx: BaseAudioContext, destination: AudioNode, gains: ProcessingStationsConfig['audio'], rng: () => number = Math.random) {
    this.ctx = ctx;
    this.gains = gains;
    this.rng = rng;
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(destination);
    const length = Math.floor(ctx.sampleRate * 2.5);
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = rng() * 2 - 1;
  }

  /** 1. 호퍼 투입: 0.45초 동안 크고 작은 돌·금속 조각이 불규칙하게 부딪힌다. */
  playHopperDump(durationSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.hopperGain;
    this.noiseBurst(when, durationSec, 'bandpass', 1800, 0.7, g * 0.45, 0.02);
    const hits = 16;
    for (let i = 0; i < hits; i++) {
      // 앞쪽에 몰렸다가 잦아드는 충돌 분포
      const u = Math.pow(this.rng(), 1.6);
      const at = when + u * durationSec;
      const f = 700 + this.rng() * 2600;
      this.noiseBurst(at, 0.03 + this.rng() * 0.03, 'bandpass', f, 3 + this.rng() * 4, g * (0.35 + this.rng() * 0.5) * (1 - u * 0.6));
      if (i % 3 === 0) this.tone('triangle', 420 + this.rng() * 500, 260, at, 0.002, 0.07, g * 0.25);
    }
  }

  /** 2. 용광로 사이클. */
  playFurnaceCycle(s: StationSpectacleConfig, cycleSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.furnaceGain;
    // 래칫 '철컥': 레버가 내려가는 동안 톱니 3번 + 잠김 한 번
    for (let i = 0; i < 3; i++) this.noiseBurst(when + (i / 3) * s.actuatorTravelSec, 0.025, 'bandpass', 3200, 6, g * 0.5);
    this.tone('square', 260, 140, when + s.actuatorTravelSec, 0.002, 0.12, g * 0.55);
    this.noiseBurst(when + s.actuatorTravelSec, 0.06, 'bandpass', 1400, 2, g * 0.7);
    // 저음 연소 럼블 (대역 규칙 140Hz 하이패스를 지나도 남도록 기음 + 배음)
    const rumbleStart = when + s.actuatorTravelSec;
    const rumbleDur = cycleSec - s.actuatorTravelSec;
    this.tone('sawtooth', 95, 120, rumbleStart, 0.25, rumbleDur, g * 0.3);
    this.tone('triangle', 190, 240, rumbleStart, 0.3, rumbleDur, g * 0.22);
    this.noiseBurst(rumbleStart, rumbleDur, 'lowpass', 420, 0.8, g * 0.5, 0.3);
    // 쇳물 쏟기: 끓는 듯한 중역 잡음
    this.noiseBurst(when + s.processStartSec, s.processEndSec - s.processStartSec, 'bandpass', 900, 1.2, g * 0.35, 0.05);
    // 고압 증기 '치이익!'
    this.noiseBurst(when + s.ventStartSec, s.ventDurationSec, 'highpass', 4200, 0.6, g * 0.85, 0.01);
    this.noiseBurst(when + s.ventStartSec, s.ventDurationSec * 0.7, 'bandpass', 7800, 1.5, g * 0.4, 0.01);
    // 배출 게이트 '덜컥'
    this.tone('triangle', 520, 300, when + s.ejectStartSec, 0.002, 0.1, g * 0.5);
  }

  /** 3. 열추출기 압축 + 전력 서지. */
  playThermalSurge(s: StationSpectacleConfig, pulseTravelSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.thermalGain;
    // 버튼 강타 '쾅'
    this.tone('triangle', 340, 180, when, 0.002, 0.1, g * 0.6);
    this.noiseBurst(when, 0.05, 'bandpass', 2000, 2, g * 0.5);
    // 유압 프레스 압축 공명 160Hz → 65Hz
    const pressDur = s.processEndSec - s.processStartSec;
    this.tone('sawtooth', 160, 65, when + s.processStartSec, 0.08, pressDur, g * 0.5);
    this.tone('sine', 320, 130, when + s.processStartSec, 0.08, pressDur, g * 0.25);
    this.noiseBurst(when + s.processStartSec, pressDur, 'lowpass', 600, 1, g * 0.25, 0.2);
    // 구리 배선 전력 서지 고주파 차임 880Hz → 1760Hz
    this.tone('sine', 880, 1760, when + s.peakSec, 0.005, pulseTravelSec, g * 0.45);
    this.tone('sine', 1320, 2640, when + s.peakSec + 0.04, 0.005, pulseTravelSec * 0.9, g * 0.2);
    this.noiseBurst(when + s.peakSec, 0.12, 'highpass', 5000, 0.7, g * 0.4);
    // 열전지 탄창 배출 '찰칵-팅!'
    this.noiseBurst(when + s.ejectStartSec, 0.025, 'bandpass', 4200, 5, g * 0.7);
    this.tone('triangle', 2400, 2300, when + s.ejectStartSec + 0.07, 0.001, 0.35, g * 0.45);
    this.tone('sine', 3600, 3550, when + s.ejectStartSec + 0.07, 0.001, 0.25, g * 0.2);
  }

  /** 4. 화학 정제. */
  playChemicalRefine(s: StationSpectacleConfig, when = this.ctx.currentTime): void {
    const g = this.gains.chemicalGain;
    // 슬롯 회전 잠금 '딸깍-위잉'
    this.noiseBurst(when, 0.02, 'bandpass', 5200, 6, g * 0.7);
    this.tone('sawtooth', 300, 620, when + 0.02, 0.02, s.actuatorTravelSec, g * 0.2);
    this.noiseBurst(when + s.actuatorTravelSec, 0.03, 'bandpass', 3800, 6, g * 0.6);
    // 액체 기포 보글거림: 밴드패스 중심 주파수를 빠르게 흔든다
    this.bubbles(when + s.ventStartSec, s.ventDurationSec, g * 0.55);
    // 청록 완료 차임 (장3화음 상행)
    [1046.5, 1318.5, 1568].forEach((f, i) => this.tone('sine', f, f, when + s.peakSec + i * 0.07, 0.004, 0.5, g * 0.3));
    // 카트리지 밀려 나옴
    this.noiseBurst(when + s.ejectStartSec, 0.12, 'bandpass', 1500, 1.5, g * 0.4);
  }

  /** 완성품이 트레이에 '툭' 떨어짐. */
  playTrayDrop(metallic: boolean, when = this.ctx.currentTime): void {
    const g = this.gains.trayGain * (0.8 + this.rng() * 0.3);
    const j = 0.9 + this.rng() * 0.2;
    this.tone('triangle', (metallic ? 880 : 640) * j, (metallic ? 620 : 420) * j, when, 0.001, 0.09, g * 0.7);
    this.noiseBurst(when, 0.04, 'bandpass', 2600 * j, 2.5, g * 0.5);
  }

  /** 자석 흡입 회수 (수량이 많을수록 길게). */
  playCollect(amount: number, durationSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.collectGain;
    this.tone('sine', 420, 1400, when, 0.02, durationSec, g * 0.4);
    this.noiseBurst(when, durationSec, 'bandpass', 3000, 1, g * 0.3, 0.05);
    const clinks = Math.min(8, Math.max(1, amount));
    for (let i = 0; i < clinks; i++) this.tone('triangle', 2000 + i * 140, 1900 + i * 140, when + durationSec * (0.55 + (i / clinks) * 0.45), 0.001, 0.08, g * 0.25);
  }

  /** 자동 정련 배치 완료 (멀리서 들리는 짧은 기계음). */
  playBackgroundBatch(when = this.ctx.currentTime): void {
    const g = this.gains.trayGain * 0.6;
    this.tone('triangle', 300, 220, when, 0.005, 0.18, g * 0.5);
    this.noiseBurst(when, 0.2, 'highpass', 3500, 0.7, g * 0.3);
  }

  private bubbles(when: number, duration: number, peak: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 9;
    filter.frequency.setValueAtTime(700, when);
    // 기포가 터질 때마다 공진 주파수가 튄다 (불규칙 계단 변조)
    const steps = Math.round(duration * 26);
    for (let i = 0; i < steps; i++) filter.frequency.setValueAtTime(380 + this.rng() * 1300, when + (i / steps) * duration);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + 0.15);
    env.gain.setValueAtTime(peak, when + duration * 0.75);
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    src.connect(filter).connect(env).connect(this.out);
    src.start(when, this.rng() * 0.5);
    src.stop(when + duration + 0.02);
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

  private noiseBurst(when: number, duration: number, type: BiquadFilterType, freq: number, q: number, peak: number, attack = 0.004): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = duration > this.noise.duration;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + Math.min(attack, duration * 0.3));
    env.gain.setValueAtTime(peak, when + duration * 0.6);
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    src.connect(filter).connect(env).connect(this.out);
    src.start(when, this.rng() * 0.3);
    src.stop(when + duration + 0.02);
  }
}
