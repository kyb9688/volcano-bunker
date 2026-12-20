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
