import * as THREE from 'three';

/**
 * 바닥 화산 껍질 타일용 인스턴스드 셰이더 머티리얼.
 * InstancedMesh의 인스턴스 속성으로 타일마다 다른 균열 상태를 읽는다:
 *   aCrack(0~1: 균열 진행도) · aHit(타격점 로컬 위치) · aSeed(타일 난수) · aHighlight(조준 표시)
 * 타일 로컬 좌표(position.xz ∈ [-0.5, 0.5]) 기준 보로노이 균열선이 타격점에서 퍼지며,
 * 깊어질수록 틈이 넓어지고 #FF4D1A 열기가 새어 나온다. 균열은 텍스처 없이 절차적으로 그린다.
 */
export function createCrustMaterial(): { material: THREE.MeshStandardMaterial; uniforms: { uTime: { value: number } } } {
  const material = new THREE.MeshStandardMaterial({
    color: '#7B756D',
    roughness: 0.93,
    metalness: 0.04,
    name: 'VolcanicCrustTile',
  });
  const uniforms = { uTime: { value: 0 } };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute float aCrack;
        attribute float aSeed;
        attribute float aHighlight;
        attribute vec2 aHit;
        varying vec2 vTileUv;
        varying float vCrack;
        varying float vSeedV;
        varying float vHighlightV;
        varying vec2 vHitV;`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vTileUv = position.xz + 0.5;
        vCrack = aCrack;
        vSeedV = aSeed;
        vHighlightV = aHighlight;
        vHitV = aHit;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform float uTime;
        varying vec2 vTileUv;
        varying float vCrack;
        varying float vSeedV;
        varying float vHighlightV;
        varying vec2 vHitV;

        float crustHash1(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        vec2 crustHash2(vec2 p) {
          return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453123);
        }
        // 보로노이 세포 경계까지 거리 (작을수록 균열선 위). 타일 시드는 좌표를 밀어 타일마다 모양을 다르게 한다.
        float crustEdge(vec2 x) {
          vec2 n = floor(x);
          vec2 f = fract(x);
          vec2 mg = vec2(0.0);
          vec2 mr = vec2(0.0);
          float md = 8.0;
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = vec2(float(i), float(j));
              vec2 o = crustHash2(n + g);
              vec2 r = g + o - f;
              float d = dot(r, r);
              if (d < md) { md = d; mr = r; mg = g; }
            }
          }
          md = 8.0;
          for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
              vec2 g = mg + vec2(float(i), float(j));
              vec2 o = crustHash2(n + g);
              vec2 r = g + o - f;
              if (dot(mr - r, mr - r) > 0.00001) {
                md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
              }
            }
          }
          return md;
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          // 화산재 표면의 미세한 알갱이 결
          float speck = crustHash1(floor(vTileUv * 54.0) + vSeedV * 37.0);
          diffuseColor.rgb *= 0.84 + 0.24 * speck;

          // 타격점에서 퍼지는 보로노이 균열
          float crack = clamp(vCrack, 0.0, 1.0);
          vec2 hitUv = clamp(vHitV + 0.5, 0.0, 1.0);
          float dHit = distance(vTileUv, hitUv);
          float edge = crustEdge(vTileUv * 3.4 + vSeedV * 17.0);
          float width = mix(0.018, 0.10, crack);
          float lines = 1.0 - smoothstep(width * 0.25, width, edge);
          float reach = 0.30 + 1.10 * crack;
          float region = 1.0 - smoothstep(reach * 0.55, reach + 0.001, dHit);
          float mask = lines * region * step(0.01, crack);

          // 균열 틈은 어둡게 파이고, 깊어질수록 속 열기가 #FF4D1A로 새어 나온다
          diffuseColor.rgb *= 1.0 - mask * 0.86;
          float flicker = 0.8 + 0.2 * sin(uTime * 6.5 + dHit * 21.0 + vSeedV * 9.0);
          totalEmissiveRadiance += vec3(1.0, 0.30, 0.10) * mask * crack * flicker * 1.3;

          // 조준 하이라이트: 타일 테두리 청록(#00E5FF) 림
          float edgeDist = min(min(vTileUv.x, 1.0 - vTileUv.x), min(vTileUv.y, 1.0 - vTileUv.y));
          float rim = 1.0 - smoothstep(0.0, 0.09, edgeDist);
          totalEmissiveRadiance += vec3(0.0, 0.898, 1.0) * rim * vHighlightV * 0.9;
        }`,
      );
  };
  material.customProgramCacheKey = () => 'volcanic-crust-tile-v1';
  return { material, uniforms };
}
