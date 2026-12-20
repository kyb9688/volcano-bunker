import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { FpvEffectState } from './FpvEffectState.ts';

/**
 * FPV 카메라 피드 셰이더. OutputPass 다음(sRGB 최종 색)에 걸어 경고 주황이 팔레트 값 그대로 나오게 한다.
 * - 렌즈 비네팅 + 은은한 수평 스캔라인 + 미세 그레인
 * - uHeat(열기 구역) / uWarning(게이지 20% 이하): 테두리 주황 맥동 글로우 + 아지랑이 UV 사인파 변위
 * - Step 4: uStatic(긴급 회수 신호 두절 찢김·노이즈) · uBlackout(암전) · uWash(제염 세척) · uFrost(냉각제 청록 성에)
 * - Step 5: uSyncGlitch(콘솔 링크 동기화: 수평 동기 롤 + 띠 찢김 + RGB 분리, 1 → 0으로 안정)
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
    uSyncGlitch: { value: 0 },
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
    uniform float uSyncGlitch;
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
      // 링크 동기화: 화면 전체가 세로로 롤링하고, 굵은 띠가 좌우로 크게 어긋난다
      float sync = uSyncGlitch * uSyncGlitch;
      vec2 syncUv = vUv;
      syncUv.y = fract(syncUv.y + sync * (0.35 * fract(uTime * 3.1) + 0.05 * sin(uTime * 40.0)));
      float syncBand = floor(syncUv.y * 18.0);
      offset.x += (hash(vec2(syncBand, floor(uTime * 30.0))) - 0.5) * 0.22 * sync;
      vec2 sampleUv = syncUv + offset;
      vec3 color = texture2D(tDiffuse, sampleUv).rgb;
      float split = 0.012 * uSyncGlitch;
      color.r = mix(color.r, texture2D(tDiffuse, sampleUv + vec2(split, 0.0)).r, step(0.001, uSyncGlitch));
      color.b = mix(color.b, texture2D(tDiffuse, sampleUv - vec2(split, 0.0)).b, step(0.001, uSyncGlitch));

      // 열기 상태에서 테두리 색수차 (값싼 렌즈 열변형 느낌)
      float ca = 0.0025 * hot * edge;
      color.r = mix(color.r, texture2D(tDiffuse, sampleUv + centered * ca).r, hot);

      // 스캔라인 (밝기만 살짝 깎는다)
      float scan = 0.5 + 0.5 * sin(vUv.y * uResolution.y * uScanlineDensity * 3.14159265);
      float washKeep = 1.0 - uWash;
      color *= 1.0 - (uScanlineOpacity * washKeep + 0.5 * uStatic) * scan;

      // 미세 그레인 (경고 시 조금 늘어남, 제염 세척 때 걷힘)
      float grain = hash(vUv * uResolution + fract(uTime * 37.0)) - 0.5;
      color += grain * (0.018 + 0.03 * uWarningAmount) * washKeep;

      // 신호 두절 백색 노이즈
      float snow = hash(vUv * uResolution * 0.5 + fract(uTime * 53.0));
      color = mix(color, vec3(snow), clamp(uStatic * 0.6 + uSyncGlitch * 0.45, 0.0, 0.85));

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

/** UnrealBloom 설정 (과도한 발광 번짐 제거 — 깔끔한 스타일라이즈드 톤 유지). */
export const BLOOM = { threshold: 1.15, strength: 0.06, radius: 0.2 } as const;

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
  readonly bloomPass: UnrealBloomPass;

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

    // 수정사항 #2: 블룸 (임계 0.88 · 세기 0.38 · 반경 0.35) — 용암·결정·불씨·LED만 은은하게 번진다
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    this.composer.addPass(this.bloomPass);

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

  /**
   * FPV 피드 셰이더 켜기/끄기. 벙커 인간 시점에서는 끈다 (드론 열기·스캔라인이 벙커에 남지 않게).
   * 끄면 EffectComposer가 마지막 활성 패스(OutputPass)를 화면 출력으로 바꾼다.
   */
  setFeedEnabled(enabled: boolean): void {
    this.feedPass.enabled = enabled;
  }

  get feedEnabled(): boolean {
    return this.feedPass.enabled;
  }

  /** 장면을 실제로 그리는 렌더 타깃 (셰이더 예열 컴파일이 같은 키를 쓰도록: 톤매핑·색공간이 타깃에 따라 달라진다). */
  get sceneRenderTarget(): THREE.WebGLRenderTarget {
    return this.composer.readBuffer;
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
    u.uSyncGlitch.value = o.syncGlitch;
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
