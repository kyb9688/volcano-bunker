/**
 * 운반 물체 2종.
 * - RawMaterialCrate: 원자재 종류 + 수량(최대 crateCapacityUnits)을 담은 열린 철제 바구니. 안에 수량에 비례한 원석 메시가 보인다.
 * - CarryablePartItem: 석화된 엑소슈트 파츠 덩어리 (복원 전 = 회색 석화 껍질 + 청록 코어, 복원 후 = 금속 본체).
 *   Step 7: 복원대 통전 시험을 마치면 절차적 내부 본체(RestoredPartModel)로 겉모습이 통째로 바뀐다 (setRestoredModel).
 *   상태(partState)는 PartProgressModel을 그대로 읽는다 (복사본을 들고 있지 않는다).
 */
import * as THREE from 'three';
import type { CarryPayload } from '../../Core/Contracts/ICarryableItem.ts';
import { PartLifecycleState, RawMaterialType } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { CarryProp } from './CarryProp.ts';
import type { CarryPropContext } from './CarryProp.ts';

/** 원자재 이름 (다이제틱 라벨). */
export const MATERIAL_DISPLAY_NAMES: Readonly<Record<RawMaterialType, string>> = Object.freeze({
  VolcanicSlag: '화산 슬래그',
  CharredScrap: '탄화 고철',
  RawObsidian: '흑요석',
  MagmaCrystal: '마그마 결정',
  SulfurDust: '유황 분말',
  PetrifiedPart: '석화 파츠',
});

/** 원석 메시 모양·색 (외부 원석 드롭과 같은 시각 언어). */
interface MaterialLook {
  readonly color: string;
  readonly metalness: number;
  readonly roughness: number;
  readonly emissive: string;
  readonly emissiveIntensity: number;
  readonly geometry: () => THREE.BufferGeometry;
}

const ORE_HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.max;
const MATERIAL_LOOKS: Readonly<Record<RawMaterialType, MaterialLook>> = {
  VolcanicSlag: { color: '#5C5852', metalness: 0.1, roughness: 0.85, emissive: ORE_HEAT, emissiveIntensity: 0.08, geometry: () => new THREE.DodecahedronGeometry(1, 0) },
  CharredScrap: { color: '#3B3631', metalness: 0.7, roughness: 0.5, emissive: '#000000', emissiveIntensity: 0, geometry: () => new THREE.BoxGeometry(1.6, 0.45, 1.1) },
  RawObsidian: { color: '#1E2025', metalness: 0.2, roughness: 0.2, emissive: '#000000', emissiveIntensity: 0, geometry: () => new THREE.OctahedronGeometry(1.1, 0) },
  MagmaCrystal: { color: '#4A2A1C', metalness: 0.1, roughness: 0.4, emissive: ORE_HEAT, emissiveIntensity: 0.9, geometry: () => new THREE.OctahedronGeometry(1, 0) },
  SulfurDust: { color: '#C9B23A', metalness: 0, roughness: 0.95, emissive: '#000000', emissiveIntensity: 0, geometry: () => new THREE.IcosahedronGeometry(0.9, 0) },
  PetrifiedPart: { color: '#7C8088', metalness: 0.5, roughness: 0.6, emissive: VolcanicPaletteTokens.RestorationCyan.hex.min, emissiveIntensity: 0.12, geometry: () => new THREE.BoxGeometry(1.4, 0.9, 1.4) },
};

/** Step 6: 호퍼로 쏟아지는 원석 알갱이 메시 재료 (바구니 속 원석과 같은 모양·색). */
export function createRawMaterialGrain(material: RawMaterialType): { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial } {
  const look = MATERIAL_LOOKS[material];
  return {
    geometry: look.geometry(),
    material: new THREE.MeshStandardMaterial({ color: look.color, metalness: look.metalness, roughness: look.roughness, emissive: look.emissive, emissiveIntensity: look.emissiveIntensity, flatShading: true }),
  };
}

/** 바구니 안 원석 메시 수: ceil(수량 / 용량 × 8), 최소 1. */
export function crateRockCount(units: number, capacity: number): number {
  return Math.max(1, Math.min(8, Math.ceil((units / capacity) * 8)));
}

let crateSerial = 0;
let partSerial = 0;

export class RawMaterialCrate extends CarryProp {
  readonly carryKind = 'RawMaterialCrate' as const;
  readonly material: RawMaterialType;
  private unitsValue: number;
  private readonly capacity: number;
  private readonly rockGroup = new THREE.Group();
  private readonly rockMaterial: THREE.MeshStandardMaterial | null = null;
  private readonly rockGeometry: THREE.BufferGeometry | null = null;

  constructor(ctx: CarryPropContext, material: RawMaterialType, units: number) {
    super(ctx, `Crate_${material}_${++crateSerial}`, ctx.items.crateSizeMeters, ctx.items.crateMassKg);
    if (material === RawMaterialType.PetrifiedPart) throw new Error('[RawMaterialCrate] 석화 파츠는 바구니가 아니라 CarryablePartItem으로 옮깁니다.');
    if (!Number.isInteger(units) || units <= 0 || units > ctx.items.crateCapacityUnits) {
      throw new RangeError(`[RawMaterialCrate] 수량은 1~${ctx.items.crateCapacityUnits} 정수여야 합니다: ${units}`);
    }
    this.material = material;
    this.unitsValue = units;
    this.capacity = ctx.items.crateCapacityUnits;
    if (ctx.visuals) {
      const look = MATERIAL_LOOKS[material];
      this.rockMaterial = new THREE.MeshStandardMaterial({ color: look.color, metalness: look.metalness, roughness: look.roughness, emissive: look.emissive, emissiveIntensity: look.emissiveIntensity, flatShading: true });
      this.rockGeometry = look.geometry();
      this.buildCrateMesh();
      this.visual.add(this.rockGroup);
      this.refreshRocks();
    }
  }

  get units(): number {
    return this.unitsValue;
  }

  get displayName(): string {
    return `${MATERIAL_DISPLAY_NAMES[this.material]} 원석 바구니`;
  }

  get payload(): CarryPayload {
    return { kind: 'RawMaterialCrate', material: this.material, units: this.unitsValue };
  }

  get pickupPrompt(): string {
    return `[E] ${this.displayName} 들기 (${this.unitsValue})`;
  }

  /** 수량을 줄인다 (Step 6 설비 투입·재고 소비). 0이 되면 true (호출자가 폐기). */
  consume(units: number): boolean {
    if (!Number.isInteger(units) || units <= 0 || units > this.unitsValue) throw new RangeError(`[RawMaterialCrate] 소비 수량이 잘못되었습니다: ${units}/${this.unitsValue}`);
    this.unitsValue -= units;
    this.refreshRocks();
    return this.unitsValue === 0;
  }

  private buildCrateMesh(): void {
    const [w, h, d] = this.size;
    const steel = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.55, metalness: 0.6 });
    const rim = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.5, metalness: 0.15 });
    this.registerHighlight(steel);
    const t = 0.025;
    const add = (sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      mesh.position.set(x, y, z);
      this.visual.add(mesh);
    };
    add(w, t, d, 0, -h / 2 + t / 2, 0, steel);
    add(w, h, t, 0, 0, -d / 2 + t / 2, steel);
    add(w, h, t, 0, 0, d / 2 - t / 2, steel);
    add(t, h, d, -w / 2 + t / 2, 0, 0, steel);
    add(t, h, d, w / 2 - t / 2, 0, 0, steel);
    add(w + 0.01, 0.03, t + 0.01, 0, h / 2 - 0.015, -d / 2 + t / 2, rim);
    add(w + 0.01, 0.03, t + 0.01, 0, h / 2 - 0.015, d / 2 - t / 2, rim);
    // 양옆 손잡이
    for (const side of [-1, 1]) add(0.03, 0.04, d * 0.5, side * (w / 2 + 0.02), h / 2 - 0.07, 0, rim);
  }

  private refreshRocks(): void {
    if (!this.rockMaterial || !this.rockGeometry) return;
    this.rockGroup.clear();
    const [w, h, d] = this.size;
    const n = crateRockCount(this.unitsValue, this.capacity);
    const r = Math.min(w, d) * 0.15;
    for (let i = 0; i < n; i++) {
      const col = i % 4;
      const row = Math.floor(i / 4) % 2;
      const rock = new THREE.Mesh(this.rockGeometry, this.rockMaterial);
      rock.scale.setScalar(r * (0.75 + ((i * 37) % 10) / 30));
      rock.position.set(-w / 2 + w * (0.17 + col * 0.22), -h / 2 + r * 1.1 + (i >= 4 ? r * 0.8 : 0), -d / 4 + row * (d / 2) * 0.9 + (i % 2) * 0.02);
      rock.rotation.set(i * 1.3, i * 2.1, i * 0.7);
      this.rockGroup.add(rock);
    }
  }
}

export class CarryablePartItem extends CarryProp {
  readonly carryKind = 'CarryablePart' as const;
  readonly partId: ExosuitPartId;
  private readonly partName: string;
  private readonly parts: PartProgressModel;
  private readonly shellMaterial: THREE.MeshStandardMaterial | null = null;
  private readonly coreMaterial: THREE.MeshStandardMaterial | null = null;
  private restoredModel: THREE.Object3D | null = null;
  private restoredFit = 1;

  constructor(ctx: CarryPropContext, partId: ExosuitPartId, partName: string, parts: PartProgressModel) {
    super(ctx, `Part_${partId}_${++partSerial}`, ctx.items.partChunkSizeMeters, ctx.items.partMassKg);
    this.partId = partId;
    this.partName = partName;
    this.parts = parts;
    if (ctx.visuals) {
      const [w, h, d] = this.size;
      this.shellMaterial = new THREE.MeshStandardMaterial({ color: '#7C8088', roughness: 0.85, metalness: 0.25, flatShading: true });
      this.coreMaterial = new THREE.MeshStandardMaterial({ color: '#063238', emissive: VolcanicPaletteTokens.RestorationCyan.hex.min, emissiveIntensity: 1.4, roughness: 0.3, toneMapped: false });
      this.registerHighlight(this.shellMaterial);
      // 석화 껍질: 크기가 다른 다면체 여러 개를 붙여 바위 덩어리처럼
      const lumps: Array<[number, number, number, number]> = [[0, 0, 0, 0.5], [0.16, 0.08, -0.08, 0.36], [-0.15, -0.05, 0.1, 0.38], [0.05, 0.13, 0.13, 0.3]];
      lumps.forEach(([x, y, z, s], i) => {
        const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), this.shellMaterial!);
        lump.scale.set(w * s, h * s * 1.05, d * s);
        lump.position.set(x * w, y * h, z * d);
        lump.rotation.set(i * 0.9, i * 1.7, i * 0.4);
        this.visual.add(lump);
      });
      // 갈라진 틈 사이로 새어 나오는 청록 코어 (파츠 신호)
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(Math.min(w, d) * 0.2, 0), this.coreMaterial);
      core.position.set(w * 0.22, h * 0.1, -d * 0.2);
      this.visual.add(core);
      this.refreshLook();
    }
  }

  get displayName(): string {
    return this.partState === PartLifecycleState.InBunkerRecoveryBin ? `석화 파츠(${this.partName})` : `${this.partName} 파츠`;
  }

  get partState(): PartLifecycleState {
    return this.parts.stateOf(this.partId);
  }

  get payload(): CarryPayload {
    return { kind: 'CarryablePart', partId: this.partId, partState: this.partState };
  }

  get pickupPrompt(): string {
    return `[E] ${this.displayName} 들기`;
  }

  /** 파츠 표시 이름 (석화·복원 접두어 없이). */
  get partDisplayName(): string {
    return this.partName;
  }

  /** Step 7: 복원된 내부 본체 (없으면 null). */
  get restoredModelNode(): THREE.Object3D | null {
    return this.restoredModel;
  }

  /** 손에 들 때 내부 본체 축척 (가장 긴 변을 운반 상자 가장 긴 변에 맞춤). */
  get restoredHandScale(): number {
    return this.restoredFit;
  }

  /**
   * Step 7: 복원 완료된 절차적 내부 본체로 겉모습을 바꾼다 (석화 껍질·코어는 숨긴다).
   * modelSize = 본체 실제 크기(m, 도크 슬롯 scale). 손에서는 운반 상자 크기에 맞춰 줄이고, 도크에서는 1배로 돌아간다.
   */
  setRestoredModel(model: THREE.Object3D, modelSize: readonly [number, number, number]): void {
    for (const child of this.visual.children) if (child !== model) child.visible = false;
    model.removeFromParent();
    this.visual.add(model);
    this.restoredModel = model;
    this.restoredFit = Math.max(...this.size) / Math.max(...modelSize);
    model.position.set(0, 0, 0);
    model.quaternion.identity();
    model.scale.setScalar(this.restoredFit);
    model.visible = true;
    this.visual.visible = true;
  }

  /** 상태에 따라 석화(회색) ↔ 복원(금속 광택) 외형을 바꾼다. */
  refreshLook(): void {
    if (!this.shellMaterial || !this.coreMaterial) return;
    const restored = this.partState === PartLifecycleState.PowerTested || this.partState === PartLifecycleState.MountedOnDock;
    this.shellMaterial.color.set(restored ? '#9AA3AE' : '#7C8088');
    this.shellMaterial.metalness = restored ? 0.85 : 0.25;
    this.shellMaterial.roughness = restored ? 0.35 : 0.85;
    this.coreMaterial.emissiveIntensity = restored ? 2.2 : 1.4;
  }
}
