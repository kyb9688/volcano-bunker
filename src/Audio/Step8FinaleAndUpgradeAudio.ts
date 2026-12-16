/**
 * Step 8 업그레이드 단말기 + 엑소슈트 최초 탑승 원테이크 피날레 + 엑소슈트 보행 절차적 오디오.
 * AudioBandRouter 입구로 연결되므로, 1단계(140Hz 2단 하이패스)에서는 고역 위주 공압·금속음을,
 * 피날레 4.3~5.6s 시점에 Stage2_MidLowHeavy(45Hz 하이패스) 대역으로 해방된 이후에는
 * 110Hz 중저음 착지 울림, 헬멧 내부 호흡음, 저주파 서보 모터음, 방폭문 권양기 굉음, 중저음 발소리를 그대로 전달한다.
 */
export class Step8FinaleAndUpgradeAudio {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly noise: AudioBuffer;
  private readonly rng: () => number;

  constructor(ctx: BaseAudioContext, destination: AudioNode, rng: () => number = Math.random) {
    this.ctx = ctx;
    this.rng = rng;
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(destination);
    const length = Math.floor(ctx.sampleRate * 1.2);
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = rng() * 2 - 1;
  }

  playUpgradeFocus(enter: boolean, when = this.ctx.currentTime): void {
    this.tone('sine', enter ? 520 : 760, enter ? 880 : 440, when, 0.01, 0.14, 0.14);
    this.noiseBurst(when, 0.08, 'highpass', 2600, 1.0, 0.08);
  }

  playUpgradePurchase(newLevel: number, isMilestone: boolean, when = this.ctx.currentTime): void {
    // 공압 체결음(칙- 철컥!) + 청록 확인 화음
    this.noiseBurst(when, 0.09, 'highpass', 3200, 0.9, 0.22);
    this.tone('triangle', 340, 190, when + 0.03, 0.002, 0.08, 0.28);
    const base = 660 + Math.min(8, newLevel) * 24;
    this.tone('sine', base, base * 1.25, when + 0.08, 0.005, 0.18, 0.2);
    if (isMilestone) {
      this.tone('sine', base * 1.5, base * 2.0, when + 0.12, 0.005, 0.28, 0.22);
    }
  }

  /** 0.0s: 기동 레버 70° 체결 (철컥- 쿵!). */
  playFinaleLeverLatch(when = this.ctx.currentTime): void {
    this.tone('triangle', 460, 160, when, 0.002, 0.11, 0.34);
    this.tone('square', 1120, 640, when + 0.05, 0.002, 0.07, 0.18);
    this.noiseBurst(when + 0.04, 0.14, 'bandpass', 1400, 1.2, 0.24);
  }

  /** 0.6s: 등판 장갑 ±65° 유압 개방 + 고압 냉각 증기 분출 (치이익!). */
  playFinaleDorsalOpenAndSteam(when = this.ctx.currentTime): void {
    this.tone('sawtooth', 160, 310, when, 0.05, 0.9, 0.16);
    this.noiseBurst(when + 0.12, 1.05, 'highpass', 2200, 0.8, 0.32);
    this.tone('triangle', 540, 420, when + 0.95, 0.005, 0.12, 0.2);
  }

  /** 3.2s: 등판·흉부 장갑 및 양팔 건틀릿 폐쇄 (철컥- 쾅!). */
  playFinaleArmorClose(when = this.ctx.currentTime): void {
    this.tone('triangle', 310, 115, when, 0.003, 0.22, 0.36);
    this.tone('square', 820, 410, when + 0.06, 0.002, 0.1, 0.22);
    this.noiseBurst(when, 0.25, 'bandpass', 1100, 1.0, 0.28);
  }

  /** 3.65s: 곡면 강화 헬멧 바이저 하강 (위잉- 철컥!). */
  playFinaleVisorDescent(when = this.ctx.currentTime): void {
    this.tone('sine', 420, 940, when, 0.04, 0.42, 0.18);
    this.tone('triangle', 680, 320, when + 0.45, 0.002, 0.11, 0.3);
    this.noiseBurst(when + 0.45, 0.07, 'highpass', 2600, 1.1, 0.16);
  }

  /** 4.3s: Stage2_MidLowHeavy 해방 후 바이저 스캔라인 부팅 + 헬멧 내부 호흡음 + 저주파 서보 험. */
  playFinaleVisorBootAndServo(when = this.ctx.currentTime): void {
    // 청록 스캔라인 웨이브 부팅 스윕
    this.tone('sine', 360, 1320, when + 0.15, 0.05, 0.95, 0.22);
    this.tone('sine', 540, 1080, when + 0.3, 0.05, 0.8, 0.14);
    // 저주파 서보 모터음 (Stage2 중저음 대역 해방 후 묵직하게 깔림)
    this.tone('sawtooth', 72, 88, when + 0.2, 0.15, 1.8, 0.18);
    this.tone('triangle', 110, 128, when + 0.25, 0.15, 1.6, 0.15);
    // 헬멧 내부 첫 호흡음 (들숨 → 날숨)
    this.noiseBurst(when + 0.45, 0.55, 'bandpass', 680, 1.8, 0.18);
    this.noiseBurst(when + 1.05, 0.65, 'bandpass', 540, 1.6, 0.16);
  }

  /** 5.6s: 천장 체인·유압 정비 암 분리 (철컥!). */
  playFinaleDockRelease(when = this.ctx.currentTime): void {
    this.tone('triangle', 480, 210, when, 0.002, 0.12, 0.3);
    this.tone('square', 980, 520, when + 0.04, 0.002, 0.08, 0.2);
    this.noiseBurst(when, 0.18, 'highpass', 1800, 0.9, 0.22);
  }

  /** 6.05s: 1.8m 첫 발 착지 임팩트 (쿵! + 110Hz 중저음 금속 울림). */
  playFinaleLandingImpact(when = this.ctx.currentTime): void {
    this.tone('sine', 128, 72, when, 0.002, 0.48, 0.52);
    this.tone('triangle', 110, 82, when, 0.002, 0.42, 0.45);
    this.tone('triangle', 320, 140, when, 0.002, 0.18, 0.24);
    this.noiseBurst(when, 0.22, 'lowpass', 720, 0.8, 0.34);
  }

  /** 6.4s~8.5s: 인간용 중형 에어락 방폭문 셔터 개방 중저음 굉음. */
  playFinaleBlastDoorOpen(durationSec = 1.9, when = this.ctx.currentTime): void {
    this.tone('triangle', 190, 95, when, 0.01, 0.18, 0.3);
    this.tone('sawtooth', 84, 68, when + 0.08, 0.12, durationSec * 0.88, 0.22);
    this.noiseBurst(when + 0.08, durationSec * 0.85, 'bandpass', 420, 0.7, 0.34);
  }

  /** Stage 2 엑소슈트 보행 중저음 금속 발소리 (쿵, 쿵). */
  playExosuitFootstep(intensity: number, sprinting: boolean, when = this.ctx.currentTime): void {
    const g = (0.34 + 0.22 * Math.min(1, intensity)) * (sprinting ? 1.2 : 1.0);
    const j = 0.94 + this.rng() * 0.12;
    this.tone('sine', 122 * j, 68 * j, when, 0.002, 0.16, g * 0.85);
    this.tone('triangle', 210 * j, 105 * j, when, 0.002, 0.12, g * 0.55);
    this.noiseBurst(when, 0.09, 'bandpass', 950 * j, 1.2, g * 0.45);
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
    env.gain.linearRampToValueAtTime(peak, when + Math.min(0.005, duration * 0.2));
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    src.connect(filter).connect(env).connect(this.out);
    src.start(when, this.rng() * 0.3);
    src.stop(when + duration + 0.02);
  }
}
