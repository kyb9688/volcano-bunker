import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { FpvEffectState } from './FpvEffectState.ts';

/**
 * FPV 카메라 피드 셰이더. OutputPass 다음(sRGB 최종 색)에 걸어 경고 주황이 팔레트 값 그대로 나오게 한다.
 * - 렌즈 비네팅 + 은은한 수평 스캔라인 + 미세 그레인
 * - uHeat(열기 구역) / uWarning(게이지 20% 이하): 테두리 주황 맥동 글로우 + 아지랑이 UV 사인파 변위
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
      vec3 color = texture2D(tDiffuse, vUv + offset).rgb;

      // 열기 상태에서 테두리 색수차 (값싼 렌즈 열변형 느낌)
      float ca = 0.0025 * hot * edge;
      color.r = mix(color.r, texture2D(tDiffuse, vUv + offset + centered * ca).r, hot);

      // 스캔라인 (밝기만 살짝 깎는다)
      float scan = 0.5 + 0.5 * sin(vUv.y * uResolution.y * uScanlineDensity * 3.14159265);
      color *= 1.0 - uScanlineOpacity * scan;

      // 미세 그레인 (경고 시 조금 늘어남)
      float grain = hash(vUv * uResolution + fract(uTime * 37.0)) - 0.5;
      color += grain * (0.018 + 0.03 * uWarningAmount);

      // 렌즈 비네팅
      float vignette = smoothstep(1.15, 0.45, radial);
      color *= mix(1.0 - uVignette, 1.0, vignette);

      // 테두리 주황 맥동 글로우 (구역 열기는 고정, 게이지 경고는 맥동)
      float glow = edge * edge * (uHeatIntensity * 0.32 + uWarningAmount * (0.30 + 0.38 * uWarningPulse));
      color = mix(color, uHeatColor, clamp(glow, 0.0, 0.8));

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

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

    this.composer.addPass(new OutputPass());

    this.feedPass = new ShaderPass(FpvFeedShader);
    const u = this.feedPass.uniforms;
    u.uVignette.value = fpv.vignetteStrength;
    u.uScanlineOpacity.value = fpv.scanlineOpacity;
    u.uScanlineDensity.value = fpv.scanlineDensity;
    u.uDistortion.value = fpv.heatDistortionAmplitude;
    (u.uHeatColor.value as THREE.Color).setStyle(VolcanicPaletteTokens.HeatDangerOrange.hex.min, THREE.NoColorSpace);
    this.composer.addPass(this.feedPass);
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
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
