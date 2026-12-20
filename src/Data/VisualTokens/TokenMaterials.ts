import * as THREE from 'three';
import { VolcanicPaletteTokens, sampleRange, sampleTokenHex } from './VolcanicPaletteTokens.ts';
import type { PaletteTokenKey } from './VolcanicPaletteTokens.ts';

export interface TokenMaterialOptions {
  /** 색 범위 안의 위치 (0~1). 기본 0.5. */
  readonly colorT?: number;
  /** 거칠기·금속성 범위 안의 위치 (0~1). 기본 0.5. */
  readonly surfaceT?: number;
  /** 발광 토큰의 HDR 강도. 생략하면 토큰 기본값. 색과 분리된 파라미터. */
  readonly emissiveIntensity?: number;
}

/** 팔레트 토큰 규격에 맞는 PBR 머티리얼을 만든다. */
export function createTokenMaterial(key: PaletteTokenKey, options: TokenMaterialOptions = {}): THREE.MeshStandardMaterial {
  const spec = VolcanicPaletteTokens[key];
  const color = new THREE.Color(sampleTokenHex(key, options.colorT ?? 0.5));
  const surfaceT = options.surfaceT ?? 0.5;
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: sampleRange(spec.pbr.roughness, surfaceT),
    metalness: sampleRange(spec.pbr.metallic, surfaceT),
  });
  if (spec.pbr.emissive) {
    material.emissive = color.clone();
    material.emissiveIntensity = options.emissiveIntensity ?? spec.pbr.defaultEmissiveIntensity;
  }
  material.name = `Token_${key}`;
  return material;
}
