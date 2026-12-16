import type { RestorationAudioConfig } from '../Data/Configs/PartRestorationConfig.ts';

/**
 * Step 7 절차적 복원·조립 오디오 (RestorationAndDockAudio, 외부 에셋 없음). 출력은 AudioBandRouter 입구로 들어간다.
 *  1. playViseClamp()            : 무거운 유압 바이스 턱이 맞물리는 금속 충격음 '철컥' (유압 쉭 + 금속 타격 + 링잉)
 *  2. playCrustSizzleAndCrack()  : 열선 노즐이 화산 껍질을 지지는 고주파 치직 노이즈(setSizzle 지속음) + 청크 분리 '파사삭!' (피치 랜덤)
 *  3. playJumperSpark()          : 단자 접촉 짧은 전기 아크 '파직!' (고역 노이즈 크래클 + 험)
 *  4. playPartPowerUp(spinUpSec) : 서보 모터 회전 상승음 220Hz → 640Hz + #00E5FF 점등 맑은 3화음 차임
 *  5. playPneumaticWrenchMount() : 공압 임팩트 렌치 연타 '드르륵-' 뒤 묵직한 잠금 락 '텅!'
 *  + playDockComplete / playToggleFlip / playViseRelease / playDeny: 5/5 완료 차임, 토글 스위치, 바이스 해제, 순서 거부
 * 저역(≤140Hz)은 AudioBandRouter 대역 규칙에서 잘리므로 무게감은 200Hz 이상 배음과 타격 잡음으로 만든다.
 */
export class RestorationAndDockAudio {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly gains: RestorationAudioConfig;
  private readonly noise: AudioBuffer;
  private readonly rng: () => number;
  private sizzleSource: AudioBufferSourceNode | null = null;
  private sizzleGain: GainNode | null = null;
  private sizzleLevel = 0;

  constructor(ctx: BaseAudioContext, destination: AudioNode, gains: RestorationAudioConfig, rng: () => number = Math.random) {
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

  /** 지금 지속 치직음 세기 (0~1, 검증용). */
  get sizzle(): number {
    return this.sizzleLevel;
  }

  /** 1. 유압 바이스 '철컥'. */
  playViseClamp(when = this.ctx.currentTime): void {
    const g = this.gains.viseGain;
    // 유압 밀어내기 쉭 (턱이 다가오는 동안)
    this.noiseBurst(when - 0.22, 0.24, 'bandpass', 2600, 1.2, g * 0.28, 0.08);
    // 금속 턱 충돌: 짧은 광대역 타격 + 중역 금속 공명 두 개
    this.noiseBurst(when, 0.05, 'bandpass', 1500, 1.4, g * 0.9);
    this.tone('square', 310, 190, when, 0.001, 0.09, g * 0.45);
    this.tone('triangle', 920, 870, when, 0.001, 0.35, g * 0.22);
    this.tone('sine', 1460, 1420, when + 0.005, 0.001, 0.28, g * 0.12);
    // 래칫 잠김 딸깍 2번
    this.noiseBurst(when + 0.07, 0.02, 'highpass', 5200, 2, g * 0.4);
    this.noiseBurst(when + 0.11, 0.02, 'highpass', 5600, 2, g * 0.32);
  }

  /** 바이스 풀림 (유압 해제 + 가벼운 금속음). */
  playViseRelease(when = this.ctx.currentTime): void {
    const g = this.gains.viseGain;
    this.noiseBurst(when, 0.3, 'bandpass', 3200, 0.9, g * 0.3, 0.02);
    this.tone('triangle', 640, 520, when + 0.02, 0.002, 0.14, g * 0.22);
  }

  /** 2a. 열선 노즐 접촉 지속 치직음 (0 = 끔, 1 = 껍질을 지지는 중). 매 프레임 불러도 된다. */
  setSizzle(level01: number): void {
    const level = Math.max(0, Math.min(1, level01));
    this.sizzleLevel = level;
    const now = this.ctx.currentTime;
    if (level > 0 && !this.sizzleSource) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3800;
      const peak = this.ctx.createBiquadFilter();
      peak.type = 'peaking';
      peak.frequency.value = 7200;
      peak.Q.value = 1.4;
      peak.gain.value = 9;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(hp).connect(peak).connect(gain).connect(this.out);
      src.start(now, this.rng() * 1.5);
      this.sizzleSource = src;
      this.sizzleGain = gain;
    }
    if (this.sizzleGain) {
      // 지지직 떨림: 목표 세기 주변을 살짝 흔든다
      const flutter = 0.75 + this.rng() * 0.5;
      this.sizzleGain.gain.setTargetAtTime(this.gains.sizzleGain * level * flutter, now, 0.03);
    }
    if (level === 0 && this.sizzleSource) {
      const src = this.sizzleSource;
      src.stop(now + 0.15);
      this.sizzleSource = null;
      this.sizzleGain = null;
    }
  }

  /**
   * 2b. 청크 분리 '파사삭!': 치직 꼬리 + 암석이 쪼개지는 크래클(피치 랜덤) + 작은 파편 굴러감.
   * burst = 한 번에 떨어지는 청크 수 (90% 자동 마무리는 남은 청크 수만큼 더 크게).
   */
  playCrustSizzleAndCrack(burst = 1, when = this.ctx.currentTime): void {
    const g = this.gains.crackGain;
    const n = Math.max(1, Math.min(8, Math.round(burst)));
    const pitch = 0.8 + this.rng() * 0.45;
    // 치직 꼬리
    this.noiseBurst(when, 0.12, 'highpass', 5200 * pitch, 0.8, this.gains.sizzleGain * 0.9, 0.003);
    for (let k = 0; k < n * 4 + 3; k++) {
      const at = when + 0.004 + this.rng() * (0.06 + n * 0.02);
      const f = (1600 + this.rng() * 4200) * pitch;
      this.noiseBurst(at, 0.012 + this.rng() * 0.025, 'bandpass', f, 4 + this.rng() * 6, g * (0.35 + this.rng() * 0.6));
    }
    // 쪼개지는 몸통 '삭'
    this.noiseBurst(when + 0.01, 0.08 + n * 0.015, 'bandpass', 2100 * pitch, 1.1, g * 0.7, 0.002);
    this.tone('triangle', 520 * pitch, 260 * pitch, when + 0.01, 0.001, 0.06, g * 0.25);
    // 작업대 트레이에 떨어져 구르는 작은 탁탁
    for (let k = 0; k < n + 2; k++) {
      const at = when + 0.18 + this.rng() * 0.45;
      this.noiseBurst(at, 0.02, 'bandpass', 2800 + this.rng() * 1800, 3, g * 0.22 * (1 - k / (n + 3)));
    }
  }

  /** 3. 점퍼 클램프 단자 접촉 '파직!'. */
  playJumperSpark(when = this.ctx.currentTime): void {
    const g = this.gains.sparkGain;
    // 집게 금속 '찰칵'
    this.noiseBurst(when, 0.025, 'bandpass', 4200, 3, g * 0.6);
    this.tone('square', 1800, 1500, when, 0.001, 0.03, g * 0.18);
    // 아크 크래클: 아주 짧은 고역 잡음 연타
    for (let k = 0; k < 9; k++) {
      const at = when + 0.01 + this.rng() * 0.12;
      this.noiseBurst(at, 0.006 + this.rng() * 0.012, 'highpass', 6000 + this.rng() * 5000, 0.7, g * (0.5 + this.rng() * 0.5));
    }
    // 전기 험 (240Hz 톱니, 대역 규칙 통과)
    this.tone('sawtooth', 240, 236, when + 0.01, 0.004, 0.16, g * 0.14);
  }

  /** 4. 서보 회전 상승 220Hz → 640Hz (spinUpSec) + 점등 3화음 차임 (chimeDelaySec 뒤). */
  playPartPowerUp(spinUpSec: number, chimeDelaySec: number, when = this.ctx.currentTime): void {
    const g = this.gains.powerUpGain;
    this.tone('sawtooth', 220, 640, when, 0.06, spinUpSec, g * 0.32);
    this.tone('sine', 440, 1280, when, 0.06, spinUpSec, g * 0.22);
    this.noiseBurst(when, spinUpSec, 'bandpass', 1800, 2, g * 0.12, 0.1);
    // 기어 물림 틱 (회전 상승에 맞춰 촘촘해진다)
    let t = 0;
    let step = 0.09;
    while (t < spinUpSec) {
      this.noiseBurst(when + t, 0.008, 'highpass', 4800, 1.5, g * 0.18);
      t += step;
      step = Math.max(0.025, step * 0.86);
    }
    this.chime(when + spinUpSec + chimeDelaySec, [880, 1108.73, 1318.51], this.gains.chimeGain, 0.9);
  }

  /** 토글 스위치 '딸깍'. */
  playToggleFlip(when = this.ctx.currentTime): void {
    const g = this.gains.sparkGain;
    this.noiseBurst(when, 0.02, 'bandpass', 3400, 4, g * 0.7);
    this.tone('triangle', 1250, 1100, when, 0.001, 0.05, g * 0.3);
  }

  /** 순서가 틀린 클릭 거부 (짧은 낮은 버저). */
  playDeny(when = this.ctx.currentTime): void {
    this.tone('square', 210, 200, when, 0.004, 0.12, this.gains.sparkGain * 0.25);
    this.tone('square', 210, 200, when + 0.15, 0.004, 0.12, this.gains.sparkGain * 0.25);
  }

  /** 5. 공압 임팩트 렌치 '드르륵-' (tightenSec 동안) → 잠금 '텅!'. */
  playPneumaticWrenchMount(tightenSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.wrenchGain;
    // 공기 유입 쉭
    this.noiseBurst(when, tightenSec + 0.08, 'bandpass', 3000, 0.8, g * 0.25, 0.03);
    // 임팩트 연타 (초당 약 26회, 끝으로 갈수록 무거워진다)
    const hits = Math.max(4, Math.round(tightenSec * 26));
    for (let k = 0; k < hits; k++) {
      const u = k / hits;
      const at = when + u * tightenSec;
      this.noiseBurst(at, 0.018, 'bandpass', 1900 - u * 600, 2.5, g * (0.45 + u * 0.3));
      this.tone('square', 420 - u * 120, 300 - u * 80, at, 0.001, 0.02, g * 0.12);
    }
    // 잠금 '텅!': 무거운 금속 타격 + 링잉
    const lock = when + tightenSec;
    this.noiseBurst(lock, 0.07, 'bandpass', 900, 1.2, g * 1.0);
    this.tone('triangle', 330, 210, lock, 0.001, 0.22, g * 0.6);
    this.tone('sine', 660, 640, lock, 0.001, 0.5, g * 0.22);
    this.tone('sine', 1720, 1700, lock + 0.004, 0.001, 0.4, g * 0.08);
  }

  /** 5/5 장착 완료 차임 (상승 아르페지오 + 비콘 점등 험). */
  playDockComplete(when = this.ctx.currentTime): void {
    const g = this.gains.chimeGain;
    const notes = [659.25, 880, 1108.73, 1318.51, 1760];
    notes.forEach((f, i) => this.chime(when + i * 0.11, [f], g, 1.2 - i * 0.1));
    this.chime(when + notes.length * 0.11, [880, 1108.73, 1318.51, 1760], g * 0.8, 2.0);
    this.tone('sawtooth', 220, 224, when, 0.3, 1.8, g * 0.08);
  }

  private chime(when: number, freqs: readonly number[], gain: number, decaySec: number): void {
    for (const f of freqs) {
      this.tone('sine', f, f, when, 0.004, decaySec, gain * 0.5);
      this.tone('sine', f * 2.01, f * 2.01, when, 0.004, decaySec * 0.45, gain * 0.12);
    }
  }

  private tone(type: OscillatorType, f0: number, f1: number, when: number, attack: number, duration: number, peak: number): void {
    const at = Math.max(this.ctx.currentTime, when);
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + duration);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + attack);
    env.gain.exponentialRampToValueAtTime(1e-4, at + duration);
    osc.connect(env).connect(this.out);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  private noiseBurst(when: number, duration: number, type: BiquadFilterType, freq: number, q: number, peak: number, attack = 0.004): void {
    const at = Math.max(this.ctx.currentTime, when);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = duration > this.noise.duration;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + Math.min(attack, duration * 0.3));
    env.gain.setValueAtTime(peak, at + duration * 0.6);
    env.gain.exponentialRampToValueAtTime(1e-4, at + duration);
    src.connect(filter).connect(env).connect(this.out);
    src.start(at, this.rng() * 0.3);
    src.stop(at + duration + 0.02);
  }
}
