/**
 * 격납고 빌더 공용 도구: VolcanicPaletteTokens 재질, "메시 + Rapier 고정 콜라이더" 상자 배치, 다이제틱 표시판 텍스처.
 * 메시는 벙커 로컬 좌표(root = BunkerOrigin)로, 콜라이더는 월드 좌표(로컬 + 원점)로 만든다.
 * visuals=false(Node 검증)면 메시·텍스처는 만들지 않고 물리만 만든다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { ICarryReceiver } from '../../Core/Contracts/ICarryableItem.ts';
import { GROUPS_INTERACTABLE_FIXTURE, GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import type { BunkerHangarConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export const PALETTE = {
  structure: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min,
  stripe: VolcanicPaletteTokens.SafetyStripeYellow.hex.min,
  coldWhite: VolcanicPaletteTokens.FacilityColdWhite.hex.min,
  cyan: VolcanicPaletteTokens.RestorationCyan.hex.min,
  locked: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
} as const;

export interface HangarMaterials {
  readonly structure: THREE.MeshStandardMaterial;
  readonly concrete: THREE.MeshStandardMaterial;
  readonly steel: THREE.MeshStandardMaterial;
  readonly darkSteel: THREE.MeshStandardMaterial;
  readonly stripe: THREE.MeshStandardMaterial;
  readonly copper: THREE.MeshStandardMaterial;
  readonly rubber: THREE.MeshStandardMaterial;
  readonly coldLed: THREE.MeshStandardMaterial;
  readonly cyanLed: THREE.MeshStandardMaterial;
  readonly lockedLed: THREE.MeshStandardMaterial;
  readonly hazard: THREE.MeshStandardMaterial;
  readonly grate: THREE.MeshStandardMaterial;
}

export function createHangarMaterials(visuals: boolean): HangarMaterials {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const floorPbr = VolcanicPaletteTokens.ExposedCivilizationFloor.pbr;
  const led = (hex: string, intensity: number) => std({ color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.4, metalness: 0, toneMapped: false });
  return {
    // 짙은 산업용 철판·콘크리트 슬레이트 (#2B2F36, Roughness 0.62, Metallic 0.35)
    structure: std({ color: PALETTE.structure, roughness: 0.62, metalness: 0.35 }),
    concrete: std({ color: '#7D7973', roughness: 0.92, metalness: 0.02 }),
    steel: std({ color: '#4A4F57', roughness: 0.48, metalness: Math.max(floorPbr.metallic.max, 0.7) }),
    darkSteel: std({ color: '#23262B', roughness: 0.55, metalness: 0.6 }),
    stripe: std({ color: PALETTE.stripe, roughness: 0.5, metalness: 0.1 }),
    copper: std({ color: '#B87333', roughness: 0.38, metalness: 0.9 }),
    rubber: std({ color: '#151719', roughness: 0.95, metalness: 0 }),
    coldLed: led(PALETTE.coldWhite, 1.6),
    cyanLed: led(PALETTE.cyan, 1.8),
    lockedLed: led(PALETTE.locked, 1.9),
    hazard: visuals ? std({ map: hazardStripeTexture(), roughness: 0.5, metalness: 0.1 }) : std({ color: PALETTE.stripe }),
    grate: std({ color: '#30343B', roughness: 0.7, metalness: 0.55 }),
  };
}

export interface HangarBuildContext {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly config: BunkerHangarConfig;
  readonly visuals: boolean;
  readonly materials: HangarMaterials;
  /** 벙커 로컬 원점의 월드 위치. */
  readonly origin: THREE.Vector3;
  readonly root: THREE.Group;
  readonly colliders: RAPIER.Collider[];
  /** 시선 상호작용 대상 등록 (콜라이더 handle → 대상). */
  registerInteractable(collider: RAPIER.Collider, target: IInteractable, receiver?: ICarryReceiver, id?: string): void;
}

export interface BoxOptions {
  readonly material?: THREE.Material | THREE.Material[];
  /** 'world' = 막는 구조물, 'fixture' = 막으면서 시선 질의에도 잡힘, 'none' = 장식. */
  readonly collider?: 'world' | 'fixture' | 'none';
  readonly rotY?: number;
  readonly rotX?: number;
  readonly rotZ?: number;
  readonly parent?: THREE.Object3D;
  readonly name?: string;
}

/** 로컬 좌표 상자 메시 + (선택) 같은 자리의 월드 고정 콜라이더. */
export function box(ctx: HangarBuildContext, size: readonly [number, number, number], at: readonly [number, number, number], opts: BoxOptions = {}): { mesh: THREE.Mesh | null; collider: RAPIER.Collider | null } {
  let mesh: THREE.Mesh | null = null;
  const euler = new THREE.Euler(opts.rotX ?? 0, opts.rotY ?? 0, opts.rotZ ?? 0, 'YXZ');
  if (ctx.visuals) {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), opts.material ?? ctx.materials.structure);
    mesh.position.set(at[0], at[1], at[2]);
    mesh.rotation.copy(euler);
    if (opts.name) mesh.name = opts.name;
    (opts.parent ?? ctx.root).add(mesh);
  }
  let collider: RAPIER.Collider | null = null;
  const kind = opts.collider ?? 'world';
  if (kind !== 'none') {
    // 부모가 루트가 아니면 부모의 로컬 변환을 반영해야 하므로, 콜라이더는 항상 루트 기준 좌표로만 만든다
    collider = fixedBox(ctx, size, at, euler, kind);
  }
  return { mesh, collider };
}

/** 루트 로컬 좌표 기준 고정 상자 콜라이더. */
export function fixedBox(ctx: HangarBuildContext, size: readonly [number, number, number], at: readonly [number, number, number], euler = new THREE.Euler(), kind: 'world' | 'fixture' = 'world'): RAPIER.Collider {
  const R = ctx.rapier;
  const q = new THREE.Quaternion().setFromEuler(euler);
  const groups = kind === 'fixture' ? GROUPS_INTERACTABLE_FIXTURE : GROUPS_WORLD;
  const collider = ctx.world.createCollider(
    R.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
      .setTranslation(at[0] + ctx.origin.x, at[1] + ctx.origin.y, at[2] + ctx.origin.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCollisionGroups(groups)
      .setSolverGroups(groups),
  );
  ctx.colliders.push(collider);
  return collider;
}

/** 원기둥 메시 (장식). from→to 두 점을 잇는다. */
export function strut(ctx: HangarBuildContext, from: THREE.Vector3Like, to: THREE.Vector3Like, radius: number, material: THREE.Material, parent: THREE.Object3D = ctx.root, radial = 8): THREE.Mesh | null {
  if (!ctx.visuals) return null;
  const a = new THREE.Vector3(from.x, from.y, from.z);
  const b = new THREE.Vector3(to.x, to.y, to.z);
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, radial), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  parent.add(mesh);
  return mesh;
}

/** 바닥 안전 구획선 (얇은 판, 바닥보다 살짝 위). */
export function floorLine(ctx: HangarBuildContext, x: number, z: number, w: number, d: number, material?: THREE.Material): void {
  if (!ctx.visuals) return;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), material ?? ctx.materials.stripe);
  mesh.position.set(x, 0.006, z);
  mesh.renderOrder = 1;
  ctx.root.add(mesh);
}

/** 사각 구획 테두리 (4변). */
export function floorFrame(ctx: HangarBuildContext, cx: number, cz: number, w: number, d: number, line = 0.12, material?: THREE.Material): void {
  floorLine(ctx, cx, cz - d / 2, w, line, material);
  floorLine(ctx, cx, cz + d / 2, w, line, material);
  floorLine(ctx, cx - w / 2, cz, line, d, material);
  floorLine(ctx, cx + w / 2, cz, line, d, material);
}

let hazardCache: THREE.CanvasTexture | null = null;

/** 노란·검정 사선 스트라이프 (#EAB308). */
export function hazardStripeTexture(): THREE.CanvasTexture {
  if (hazardCache) return hazardCache;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#16181B';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = PALETTE.stripe;
  for (let i = -128; i < 256; i += 64) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 32, 0);
    g.lineTo(i + 32 + 128, 128);
    g.lineTo(i + 128, 128);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  hazardCache = tex;
  return tex;
}

export interface SignLine {
  readonly text: string;
  readonly color: string;
  readonly size: number;
}

/** 다이제틱 표시판 (설비 표면에 붙는 글자판, 팝업 아님). */
export function signPanel(ctx: HangarBuildContext, lines: readonly SignLine[], widthMeters: number, heightMeters: number, at: readonly [number, number, number], rotY: number, opts: { background?: string; border?: string; emissive?: number; parent?: THREE.Object3D } = {}): THREE.Mesh | null {
  if (!ctx.visuals) return null;
  const pxPerMeter = 256;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(widthMeters * pxPerMeter));
  canvas.height = Math.max(32, Math.round(heightMeters * pxPerMeter));
  const g = canvas.getContext('2d')!;
  g.fillStyle = opts.background ?? '#101215';
  g.fillRect(0, 0, canvas.width, canvas.height);
  if (opts.border) {
    g.strokeStyle = opts.border;
    g.lineWidth = Math.max(4, canvas.height * 0.05);
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, canvas.width - g.lineWidth, canvas.height - g.lineWidth);
  }
  const total = lines.reduce((s, l) => s + l.size * 1.25, 0);
  let y = (canvas.height - total * canvas.height) / 2;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (const line of lines) {
    const px = Math.round(line.size * canvas.height);
    g.font = `700 ${px}px Consolas, "D2Coding", "Malgun Gothic", monospace`;
    g.fillStyle = line.color;
    g.fillText(line.text, canvas.width / 2, y, canvas.width * 0.92);
    y += line.size * 1.25 * canvas.height;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#FFFFFF', emissiveIntensity: opts.emissive ?? 0.55, roughness: 0.6, metalness: 0.1 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthMeters, heightMeters), mat);
  mesh.position.set(at[0], at[1], at[2]);
  mesh.rotation.y = rotY;
  (opts.parent ?? ctx.root).add(mesh);
  return mesh;
}

/** 포커스 하이라이트: 지정 메시들의 발광 강도를 잠깐 올린다 (림 하이라이트 대용, 재질을 복제해 공유 재질은 건드리지 않음). */
export class FocusHighlighter {
  private readonly targets: Array<{ mat: THREE.MeshStandardMaterial; base: number; baseColor: THREE.Color }> = [];
  private readonly boost: number;
  private readonly tint: THREE.Color;

  constructor(meshes: readonly (THREE.Mesh | null)[], boost: number, tintHex: string = PALETTE.cyan) {
    this.boost = boost;
    this.tint = new THREE.Color(tintHex);
    for (const mesh of meshes) {
      if (!mesh) continue;
      const src = mesh.material;
      if (!(src instanceof THREE.MeshStandardMaterial)) continue;
      const mat = src.clone();
      mesh.material = mat;
      this.targets.push({ mat, base: mat.emissiveIntensity, baseColor: mat.emissive.clone() });
    }
  }

  set(focused: boolean): void {
    for (const t of this.targets) {
      if (focused) {
        // 원래 발광이 없던 재질은 청록 림 빛을 boost 세기로만 얹는다
        if (t.baseColor.getHex() === 0) {
          t.mat.emissive.copy(this.tint);
          t.mat.emissiveIntensity = this.boost * 0.35;
        } else t.mat.emissiveIntensity = t.base + this.boost;
      } else {
        t.mat.emissive.copy(t.baseColor);
        t.mat.emissiveIntensity = t.base;
      }
    }
  }
}
