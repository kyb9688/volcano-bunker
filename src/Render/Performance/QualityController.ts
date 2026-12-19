import * as THREE from 'three';
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * 렌더 품질 단계 + 동적 해상도.
 *
 * 노트북(특히 내장 그래픽)에서 무거운 것: 화면 해상도 × 기기 배율(최대 2배)로 그리는 HalfFloat 후처리 체인,
 * 2048² 그림자 맵, 5단 블룸. 단계마다 이 셋을 줄이고, 그래도 느리면 프레임 시간을 보고 렌더 배율을 자동으로 낮춘다.
 *
 * 셰이더 키를 바꾸는 설정(그림자 켜기/끄기, 그림자 종류)은 건드리지 않는다: 바꾸면 모든 재질이 다시 컴파일되어 수 초 멈춘다.
 * 그림자 맵 크기·블룸 on/off·픽셀 배율은 재컴파일 없이 바꿀 수 있다.
 */
export type QualityTier = 'high' | 'medium' | 'low';
export type QualitySetting = QualityTier | 'auto';

interface TierSpec {
  /** 기기 배율 상한 (실제 렌더 배율 = min(devicePixelRatio, maxPixelRatio) × 동적 배율). */
  readonly maxPixelRatio: number;
  readonly minDynamicScale: number;
  readonly shadowMapSize: number;
  readonly bloom: boolean;
}

export const QUALITY_TIERS: Readonly<Record<QualityTier, TierSpec>> = {
  high: { maxPixelRatio: 2, minDynamicScale: 0.75, shadowMapSize: 2048, bloom: true },
  medium: { maxPixelRatio: 1.25, minDynamicScale: 0.6, shadowMapSize: 1024, bloom: true },
  low: { maxPixelRatio: 1, minDynamicScale: 0.5, shadowMapSize: 1024, bloom: false },
};

export const QUALITY_LABEL: Readonly<Record<QualitySetting, string>> = {
  auto: '자동',
  high: '높음',
  medium: '보통',
  low: '낮음',
};

const STORAGE_KEY = 'vb.quality';
const SETTINGS: readonly QualitySetting[] = ['auto', 'high', 'medium', 'low'];

/** 목표 프레임 시간: 이보다 느리면 배율을 내리고, 한참 여유 있으면 올린다. */
const SLOW_MS = 1000 / 50;
const FAST_MS = 1000 / 58;
const SCALE_STEP = 0.1;
/** 배율을 바꾼 뒤 다시 판단하기까지 기다리는 시간 (렌더 타깃 재할당이 잦지 않게). */
const SETTLE_SEC = 1.5;

export interface GpuInfo {
  readonly renderer: string;
  readonly vendor: string;
  /** 소프트웨어 렌더(SwiftShader·llvmpipe 등): GPU 가속이 꺼진 상태. */
  readonly software: boolean;
  /** 내장 그래픽으로 보이는 GPU (Intel UHD/Iris, AMD APU, 모바일). */
  readonly integrated: boolean;
}

export function detectGpu(renderer: THREE.WebGLRenderer): GpuInfo {
  const gl = renderer.getContext();
  let name = '';
  let vendor = '';
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  if (ext) {
    name = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
    vendor = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) ?? '');
  }
  if (!name) name = String(gl.getParameter(gl.RENDERER) ?? '알 수 없음');
  if (!vendor) vendor = String(gl.getParameter(gl.VENDOR) ?? '');
  const software = /swiftshader|llvmpipe|softpipe|basic render|software/i.test(name);
  const discrete = /nvidia|geforce|rtx|gtx|quadro|radeon (rx|pro)|\brx ?\d{3,4}|arc a\d/i.test(name);
  const integrated = !discrete && /intel|uhd|iris|hd graphics|radeon\(tm\) graphics|radeon graphics|vega \d|adreno|mali|powervr|apple/i.test(name);
  return { renderer: name, vendor, software, integrated };
}

export interface QualityControllerOptions {
  readonly renderer: THREE.WebGLRenderer;
  readonly sun: THREE.DirectionalLight;
  readonly bloomPass: UnrealBloomPass;
  /** 렌더 배율이 바뀔 때 렌더러·후처리 크기를 다시 맞춘다. */
  readonly applyPixelRatio: (pixelRatio: number) => void;
}

export class QualityController {
  readonly gpu: GpuInfo;
  private readonly o: QualityControllerOptions;
  private settingValue: QualitySetting;
  private tierValue: QualityTier;
  private dynamicScale = 1;
  private pixelRatioValue = 1;
  private settle = SETTLE_SEC;
  private avgMs = 1000 / 60;
  private readonly listeners: Array<() => void> = [];

  constructor(o: QualityControllerOptions) {
    this.o = o;
    this.gpu = detectGpu(o.renderer);
    const fromUrl = new URLSearchParams(window.location.search).get('quality');
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      saved = null;
    }
    const pick = (v: string | null): QualitySetting | null => (v && (SETTINGS as readonly string[]).includes(v) ? (v as QualitySetting) : null);
    this.settingValue = pick(fromUrl) ?? pick(saved) ?? 'auto';
    this.tierValue = this.resolveTier();
    // 자동: 내장·소프트웨어 GPU는 처음부터 낮은 배율에서 시작한다 (첫 몇 초 끊김 방지)
    if (this.settingValue === 'auto' && (this.gpu.integrated || this.gpu.software)) this.dynamicScale = 0.8;
    this.apply();
  }

  get setting(): QualitySetting {
    return this.settingValue;
  }

  get tier(): QualityTier {
    return this.tierValue;
  }

  /** 지금 실제로 쓰는 렌더 배율 (CSS 픽셀당 렌더 픽셀). */
  get pixelRatio(): number {
    return this.pixelRatioValue;
  }

  get scale(): number {
    return this.dynamicScale;
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  /** 자동 → 높음 → 보통 → 낮음 순환. */
  cycle(): void {
    const next = SETTINGS[(SETTINGS.indexOf(this.settingValue) + 1) % SETTINGS.length];
    this.set(next);
  }

  set(setting: QualitySetting): void {
    this.settingValue = setting;
    try {
      window.localStorage.setItem(STORAGE_KEY, setting);
    } catch {
      /* 저장 불가 환경: 이번 세션만 적용 */
    }
    this.tierValue = this.resolveTier();
    this.dynamicScale = 1;
    this.settle = SETTLE_SEC;
    this.apply();
  }

  /** 매 프레임: 실제 프레임 간격(ms)을 받아 동적 해상도를 조절한다. */
  update(frameMs: number, dt: number): void {
    // 탭 전환·로딩 같은 큰 튐은 평균에 넣지 않는다
    if (frameMs > 250) return;
    this.avgMs += (frameMs - this.avgMs) * 0.05;
    this.settle -= dt;
    if (this.settle > 0) return;
    const spec = QUALITY_TIERS[this.tierValue];
    if (this.avgMs > SLOW_MS && this.dynamicScale > spec.minDynamicScale + 1e-3) {
      this.dynamicScale = Math.max(spec.minDynamicScale, this.dynamicScale - SCALE_STEP);
      this.applyPixelRatio();
    } else if (this.avgMs > SLOW_MS && this.settingValue === 'auto' && this.tierValue !== 'low') {
      // 자동: 배율을 바닥까지 내려도 느리면 한 단계 낮춘다
      this.tierValue = this.tierValue === 'high' ? 'medium' : 'low';
      this.apply();
    } else if (this.avgMs < FAST_MS && this.dynamicScale < 1 - 1e-3) {
      this.dynamicScale = Math.min(1, this.dynamicScale + SCALE_STEP);
      this.applyPixelRatio();
    } else {
      return;
    }
    this.settle = SETTLE_SEC;
  }

  private resolveTier(): QualityTier {
    if (this.settingValue !== 'auto') return this.settingValue;
    if (this.gpu.software) return 'low';
    if (this.gpu.integrated) return 'medium';
    return 'high';
  }

  private apply(): void {
    const spec = QUALITY_TIERS[this.tierValue];
    const sun = this.o.sun;
    if (sun.shadow.mapSize.x !== spec.shadowMapSize) {
      sun.shadow.mapSize.set(spec.shadowMapSize, spec.shadowMapSize);
      // 다음 그림자 패스에서 새 크기로 다시 만든다 (셰이더 재컴파일 없음)
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      this.o.renderer.shadowMap.needsUpdate = true;
    }
    this.o.bloomPass.enabled = spec.bloom;
    this.applyPixelRatio();
  }

  private applyPixelRatio(): void {
    const spec = QUALITY_TIERS[this.tierValue];
    const base = Math.min(window.devicePixelRatio || 1, spec.maxPixelRatio);
    const ratio = Math.round(base * this.dynamicScale * 100) / 100;
    if (ratio !== this.pixelRatioValue) {
      this.pixelRatioValue = ratio;
      this.o.applyPixelRatio(ratio);
    }
    for (const fn of this.listeners) fn();
  }
}
