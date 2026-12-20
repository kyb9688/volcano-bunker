import * as THREE from 'three';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { createVolcanicEnvironmentMap } from '../../Render/Environment/VolcanicEnvironmentMap.ts';

/**
 * 수정사항 #2: 화산 대기 (하늘 돔 + 지수 안개 FogExp2 + 분화구 쪽에서 낮게 비치는 석양빛 주광 그림자 + PMREM 환경맵).
 * - 하늘·원거리 안개: 호박색~적갈색 (차가운 회색 안개 금지), 천정 쪽은 어두운 화산재 구름 그라데이션.
 * - 주 조명 #FFA85C: 분화구 방향에서 낮은 고도로 비쳐 지각 셀 단차에 긴 그림자를 만든다. 그림자 카메라는 관찰 지점을 따라간다.
 * - 반구광: 하늘 #6E7D91(연기 낀 차가운 천공광) / 바닥 #3B2117(달궈진 흙 반사).
 * - 환경맵: 같은 하늘 색으로 만든 사용자 정의 스카이돔을 PMREM으로 구워 금속·흑요석 반사에 쓴다.
 */
export interface VolcanicAtmosphereOptions {
  /** FogExp2 밀도 (원거리 160m 끝에서 약 85% 안개). */
  readonly fogDensity: number;
  readonly sunColorHex: string;
  readonly hemisphereSkyHex: string;
  readonly hemisphereGroundHex: string;
  /** 태양 방향 (지표→태양, 정규화 전). */
  readonly sunDirection: readonly [number, number, number];
  readonly shadowExtentMeters: number;
  readonly shadowMapSize: number;
  readonly skyRadiusMeters: number;
}

export const DEFAULT_ATMOSPHERE: VolcanicAtmosphereOptions = {
  fogDensity: 0.0085,
  sunColorHex: '#FFA85C',
  hemisphereSkyHex: '#6E7D91',
  hemisphereGroundHex: '#3B2117',
  // 분화구(−Z 원경) 쪽 낮은 고도(약 19°)에서 살짝 동쪽으로 비껴: −Z로 나아가면 역광 림라이트, 셀 그림자가 화면 쪽으로 길게 눕는다
  sunDirection: [0.3, 0.33, -0.9],
  shadowExtentMeters: 26,
  shadowMapSize: 2048,
  skyRadiusMeters: 820,
};

export class VolcanicAtmosphere {
  readonly sky: THREE.Mesh;
  readonly fog: THREE.FogExp2;
  readonly sunColor: THREE.Color;
  readonly hemisphereSky: THREE.Color;
  readonly hemisphereGround: THREE.Color;
  readonly horizonColor: THREE.Color;

  private readonly opts: VolcanicAtmosphereOptions;
  private readonly sunDir = new THREE.Vector3();
  private readonly snap = new THREE.Vector3();
  private sun: THREE.DirectionalLight | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private envMap: THREE.Texture | null = null;

  constructor(opts: VolcanicAtmosphereOptions = DEFAULT_ATMOSPHERE) {
    this.opts = opts;
    const amber = VolcanicPaletteTokens.AtmosphereAmber.hex;
    this.horizonColor = new THREE.Color(amber.max).lerp(new THREE.Color(amber.min), 0.35);
    this.fog = new THREE.FogExp2(this.horizonColor.clone(), opts.fogDensity);
    this.sunColor = new THREE.Color(opts.sunColorHex);
    this.hemisphereSky = new THREE.Color(opts.hemisphereSkyHex);
    this.hemisphereGround = new THREE.Color(opts.hemisphereGroundHex);
    this.sunDir.set(...opts.sunDirection).normalize();

    const geometry = new THREE.SphereGeometry(opts.skyRadiusMeters, 48, 24);
    const material = new THREE.ShaderMaterial({
      name: 'VolcanicSkyDome',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uHorizon: { value: this.horizonColor.clone() },
        uHigh: { value: new THREE.Color(amber.max) },
        uAsh: { value: new THREE.Color(amber.min).multiplyScalar(0.55) },
        uGlow: { value: new THREE.Color(VolcanicPaletteTokens.LavaRimLight.hex.min) },
        uSunDir: { value: this.sunDir.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww; // 항상 가장 먼 깊이
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uHorizon; uniform vec3 uHigh; uniform vec3 uAsh; uniform vec3 uGlow; uniform vec3 uSunDir;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, -0.2, 1.0);
          // 지평선 호박색 → 중천 적갈색 → 천정 어두운 화산재
          vec3 col = mix(uHorizon, uHigh, smoothstep(0.0, 0.22, h));
          col = mix(col, uAsh, smoothstep(0.18, 0.75, h));
          // 화산재 구름 띠: 위로 갈수록 짙고 어둡게
          vec2 uv = d.xz / max(0.12, d.y + 0.25) * 1.6;
          float clouds = fbm(uv + vec2(3.1, 7.7));
          col = mix(col, uAsh * 0.7, smoothstep(0.45, 0.8, clouds) * smoothstep(0.05, 0.5, h) * 0.75);
          // 태양 쪽 지평선 산란광 + 구름 아랫면 붉은 반사
          float sun = max(0.0, dot(d, normalize(uSunDir)));
          col += uGlow * (pow(sun, 6.0) * 0.32 + pow(sun, 64.0) * 0.6) * (1.0 - smoothstep(0.35, 0.9, h));
          col += uGlow * 0.08 * smoothstep(0.5, 0.75, clouds) * (1.0 - smoothstep(0.0, 0.4, h));
          // 지평선 아래는 안개색으로 닫는다
          col = mix(uHorizon, col, smoothstep(-0.12, 0.02, d.y));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geometry, material);
    this.sky.name = 'VolcanicSkyDome';
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -1000;
  }

  /** 장면에 하늘·안개를 걸고, 반구광·태양 색을 팔레트로 맞추고 그림자를 켠다. */
  apply(scene: THREE.Scene, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight, renderer: THREE.WebGLRenderer): void {
    scene.background = this.horizonColor.clone();
    scene.fog = this.fog;
    scene.add(this.sky);
    hemi.color.copy(this.hemisphereSky);
    hemi.groundColor.copy(this.hemisphereGround);
    sun.color.copy(this.sunColor);
    sun.position.copy(this.sunDir).multiplyScalar(80);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    sun.castShadow = true;
    const e = this.opts.shadowExtentMeters;
    const cam = sun.shadow.camera;
    cam.left = -e;
    cam.right = e;
    cam.top = e;
    cam.bottom = -e;
    cam.near = 1;
    cam.far = 200;
    cam.updateProjectionMatrix();
    sun.shadow.mapSize.set(this.opts.shadowMapSize, this.opts.shadowMapSize);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    if (!sun.target.parent) scene.add(sun.target);
    this.sun = sun;
    this.renderer = renderer;
  }

  /**
   * 외부용 PMREM 환경맵 (초기화 때 한 번 굽는다). 벙커 실내는 RoomEnvironment를 쓰고, 출격 중에만 이것으로 바꾼다.
   * 둘 다 같은 크기의 PMREM이라 바꿔 끼워도 셰이더가 다시 컴파일되지 않는다.
   */
  environment(renderer: THREE.WebGLRenderer): THREE.Texture {
    if (!this.envMap) {
      const amber = VolcanicPaletteTokens.AtmosphereAmber.hex;
      this.envMap = createVolcanicEnvironmentMap(renderer, {
        zenith: new THREE.Color(amber.min).multiplyScalar(0.6).lerp(this.hemisphereSky, 0.35),
        horizon: this.horizonColor,
        ground: this.hemisphereGround,
        sunDirection: this.sunDir,
        sunColor: this.sunColor,
        craterDirection: new THREE.Vector3(0, 0, -1),
        craterColor: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
      });
    }
    return this.envMap;
  }

  /** 외부 메시 전체에 그림자 주고받기 켜기 (불투명 표준 재질만). */
  enableShadows(root: THREE.Object3D): void {
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!(m instanceof THREE.MeshStandardMaterial) || m.transparent) return;
      o.receiveShadow = true;
      if (o.name !== 'AshGround') o.castShadow = true;
    });
  }

  /**
   * 매 프레임: 하늘 돔을 눈 위치에 두고, 그림자 카메라를 관찰 지점 중심으로 옮긴다 (텍셀 단위 스냅으로 떨림 방지).
   * 실내(벙커)에서는 그림자 맵 갱신을 멈춘다. castShadow는 켜 둔 채로 둔다:
   * castShadow를 바꾸면 그림자 개수가 셰이더 키에 들어가 출격·귀환 때마다 모든 재질 셰이더가 다시 컴파일된다 (수 초 멈춤).
   * 벙커 메시는 그림자를 받지 않으므로 멈춘 그림자 맵이 실내에 비치지 않는다.
   */
  update(eye: THREE.Vector3, focus: THREE.Vector3, shadowsOn: boolean): void {
    this.sky.position.copy(eye);
    const sun = this.sun;
    if (!sun) return;
    if (this.renderer) this.renderer.shadowMap.autoUpdate = shadowsOn;
    if (!shadowsOn) return;
    // 품질 단계가 그림자 맵 크기를 바꿀 수 있으므로 실제 크기로 스냅한다
    const texel = (this.opts.shadowExtentMeters * 2) / sun.shadow.mapSize.x;
    this.snap.set(Math.round(focus.x / texel) * texel, Math.round(focus.y / texel) * texel, Math.round(focus.z / texel) * texel);
    sun.target.position.copy(this.snap);
    sun.position.copy(this.snap).addScaledVector(this.sunDir, 80);
    sun.target.updateMatrixWorld();
  }

  get sunDirection(): THREE.Vector3 {
    return this.sunDir;
  }
}
