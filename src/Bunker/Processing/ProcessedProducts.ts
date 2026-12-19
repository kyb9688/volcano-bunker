/**
 * 가공 재화 3종의 실물 메시 (배출 트레이에 쌓이는 물체).
 *  - RebuildAlloy 재건 합금 주괴: 사다리꼴 금속 블록. 막 나온 주괴는 붉은 열기(#FF4D1A → 0)가 감돌다 금속 광택으로 식는다.
 *  - ThermalCell 고압 열전지: 금속 실린더 + 청록 코어 띠.
 *  - CoolantCartridge 냉각제 카트리지: 짙은 철제 몸체 + 청록 액체 창.
 */
import * as THREE from 'three';
import { ProcessedCurrencyType } from '../../Data/Enums/index.ts';
import type { Vec3Tuple } from '../../Data/Configs/BunkerHangarConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export const CURRENCY_DISPLAY_NAMES: Readonly<Record<ProcessedCurrencyType, string>> = Object.freeze({
  RebuildAlloy: '재건 합금 주괴',
  ThermalCell: '고압 열전지',
  CoolantCartridge: '냉각제 카트리지',
});

const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;

export interface ProductMesh {
  readonly object: THREE.Object3D;
  /** 0 = 완전히 식음, 1 = 막 나온 열기 (주괴만 의미 있음). */
  setHeat(heat01: number): void;
}

/** 트레이에 쌓을 때 쓰는 물체 외곽 크기 (x 폭, y 높이, z 깊이). */
export const PRODUCT_SIZE: Readonly<Record<ProcessedCurrencyType, Vec3Tuple>> = Object.freeze({
  RebuildAlloy: [0.24, 0.08, 0.12] as Vec3Tuple,
  ThermalCell: [0.2, 0.09, 0.09] as Vec3Tuple,
  CoolantCartridge: [0.11, 0.2, 0.11] as Vec3Tuple,
});

const shared = new Map<string, THREE.Material>();
function sharedMaterial(key: string, make: () => THREE.Material): THREE.Material {
  let m = shared.get(key);
  if (!m) {
    m = make();
    shared.set(key, m);
  }
  return m;
}

let ingotGeometry: THREE.BufferGeometry | null = null;

function alloyIngot(): ProductMesh {
  if (!ingotGeometry) {
    // 위가 좁은 사다리꼴 주괴: 상자 윗면 정점을 안쪽으로 모은다
    const [w, h, d] = PRODUCT_SIZE.RebuildAlloy;
    const g = new THREE.BoxGeometry(w, h, d);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0) {
        p.setX(i, p.getX(i) * 0.78);
        p.setZ(i, p.getZ(i) * 0.72);
      }
    }
    g.computeVertexNormals();
    ingotGeometry = g;
  }
  const material = new THREE.MeshStandardMaterial({ color: '#A9AEB5', metalness: 0.92, roughness: 0.28, emissive: HEAT, emissiveIntensity: 0 });
  const mesh = new THREE.Mesh(ingotGeometry, material);
  mesh.name = 'RebuildAlloyIngot';
  return {
    object: mesh,
    setHeat: (heat) => {
      const h = Math.min(1, Math.max(0, heat));
      material.emissiveIntensity = 2.8 * h * h;
      // 식는 동안 거칠고 검붉은 표면 → 매끈한 금속 광택
      material.roughness = 0.28 + 0.3 * h;
      material.color.setRGB(0.66 - 0.25 * h, 0.68 - 0.36 * h, 0.71 - 0.42 * h);
    },
  };
}

function thermalCell(): ProductMesh {
  const [w, , d] = PRODUCT_SIZE.ThermalCell;
  const group = new THREE.Group();
  group.name = 'ThermalCell';
  const steel = sharedMaterial('cellSteel', () => new THREE.MeshStandardMaterial({ color: '#5B626C', metalness: 0.85, roughness: 0.32 }));
  const core = sharedMaterial('cellCore', () => new THREE.MeshStandardMaterial({ color: '#063238', emissive: CYAN, emissiveIntensity: 2.4, roughness: 0.25, toneMapped: false }));
  const cap = sharedMaterial('cellCap', () => new THREE.MeshStandardMaterial({ color: '#2A2E34', metalness: 0.7, roughness: 0.45 }));
  const r = d / 2;
  // 눕힌 실린더 (x축 방향): 양끝 캡 + 몸체 + 가운데 청록 코어 띠
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w * 0.82, 24), steel);
  body.rotation.z = Math.PI / 2;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.04, w * 0.3, 24), core);
  band.rotation.z = Math.PI / 2;
  for (const side of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.8, w * 0.09, 24), cap);
    c.rotation.z = Math.PI / 2;
    c.position.x = side * w * 0.455;
    group.add(c);
  }
  group.add(body, band);
  return { object: group, setHeat: () => undefined };
}

function coolantCartridge(): ProductMesh {
  const [w, h, d] = PRODUCT_SIZE.CoolantCartridge;
  const group = new THREE.Group();
  group.name = 'CoolantCartridge';
  const shell = sharedMaterial('cartShell', () => new THREE.MeshStandardMaterial({ color: '#2B2F36', metalness: 0.7, roughness: 0.42 }));
  const liquid = sharedMaterial('cartLiquid', () => new THREE.MeshStandardMaterial({ color: '#0A4A55', emissive: CYAN, emissiveIntensity: 1.9, roughness: 0.15, toneMapped: false }));
  const stripe = sharedMaterial('cartStripe', () => new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.5, metalness: 0.1 }));
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), shell);
  const window = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, h * 0.62, d * 1.02), liquid);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.28, w * 0.34, h * 0.12, 24), stripe);
  top.position.y = h * 0.56;
  group.add(body, window, top);
  return { object: group, setHeat: () => undefined };
}

export function createProductMesh(currency: ProcessedCurrencyType): ProductMesh {
  switch (currency) {
    case ProcessedCurrencyType.RebuildAlloy:
      return alloyIngot();
    case ProcessedCurrencyType.ThermalCell:
      return thermalCell();
    default:
      return coolantCartridge();
  }
}
