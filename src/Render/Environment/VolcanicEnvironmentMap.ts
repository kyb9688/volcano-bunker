import * as THREE from 'three';

export interface VolcanicEnvironmentOptions {
  /** 하늘 위쪽(연기 낀 천정) 색. */
  readonly zenith: THREE.ColorRepresentation;
  /** 지평선 근처 색 (분화구 빛이 번진 주황 안개). */
  readonly horizon: THREE.ColorRepresentation;
  /** 아래쪽 반구 (어두운 현무암 지면 반사). */
  readonly ground: THREE.ColorRepresentation;
  /** 태양 방향 (정규화 전이어도 된다). */
  readonly sunDirection: THREE.Vector3;
  readonly sunColor: THREE.ColorRepresentation;
  /** 분화구 방향 (수평 성분만 쓴다). */
  readonly craterDirection: THREE.Vector3;
  readonly craterColor: THREE.ColorRepresentation;
}

/**
 * 수정사항 #2: 사용자 정의 스카이돔 → PMREM 환경맵.
 * 금속 해머·녹슨 철근·흑요석 클리어코트가 "검은 덩어리"로 보이지 않도록 반사·간접광의 근원을 만든다.
 * 이미지 파일 없이, 그라디언트 하늘 + 태양 원반 + 지평선 분화구 글로우를 가진 작은 장면을 한 번 굽는다 (초기화 1회).
 */
export function createVolcanicEnvironmentMap(renderer: THREE.WebGLRenderer, o: VolcanicEnvironmentOptions): THREE.Texture {
  const scene = new THREE.Scene();
  const sun = o.sunDirection.clone().normalize();
  const crater = new THREE.Vector3(o.craterDirection.x, 0, o.craterDirection.z).normalize();
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(o.zenith) },
      uHorizon: { value: new THREE.Color(o.horizon) },
      uGround: { value: new THREE.Color(o.ground) },
      uSunDir: { value: sun },
      uSunColor: { value: new THREE.Color(o.sunColor) },
      uCraterDir: { value: crater },
      uCraterColor: { value: new THREE.Color(o.craterColor) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith, uHorizon, uGround, uSunDir, uSunColor, uCraterDir, uCraterColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = d.y;
        vec3 sky = mix(uHorizon, uZenith, smoothstep(0.0, 0.65, up));
        vec3 col = up >= 0.0 ? sky : mix(uHorizon * 0.55, uGround, smoothstep(0.0, -0.35, up));
        // 분화구 방향 지평선 글로우 (연기 밑면을 달군다)
        float c = max(0.0, dot(normalize(vec3(d.x, 0.0, d.z)), uCraterDir));
        col += uCraterColor * pow(c, 6.0) * exp(-abs(up - 0.06) * 7.0) * 1.6;
        // 태양 원반 + 넓은 산란 (밝은 하이라이트 근원)
        float s = max(0.0, dot(d, uSunDir));
        col += uSunColor * (pow(s, 900.0) * 30.0 + pow(s, 12.0) * 0.9);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), material));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0, 0.1, 50);
  pmrem.dispose();
  material.dispose();
  (scene.children[0] as THREE.Mesh).geometry.dispose();
  target.texture.name = 'VolcanicSkyPMREM';
  return target.texture;
}
