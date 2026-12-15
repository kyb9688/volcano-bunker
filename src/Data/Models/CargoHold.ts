import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { BULK_RAW_MATERIALS, isBulkRawMaterial } from '../Enums/index.ts';
import type { ExosuitPartId, RawMaterialType } from '../Enums/index.ts';

export interface CargoSnapshot {
  readonly raw: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly parts: readonly ExosuitPartId[];
}

/**
 * 드론 적재함 런타임 모델.
 * - 일반 원자재는 maxCapacity(용량 업그레이드 수식 결과) 안에서만 받는다.
 * - Step 3: 적재 부하 = Σ(수량 × 단위 무게). 흑요석처럼 무거운 원석은 칸을 더 차지한다.
 * - 석화 파츠는 별도 파츠 칸에 들어가며 용량을 차지하지 않는다.
 *   적재함이 가득 차 핵심 파츠를 못 주워 진행이 막히는 상황을 막기 위해서다.
 */
export class CargoHold {
  private readonly raw = new Map<RawMaterialType, number>();
  private load = 0;
  private readonly parts: ExosuitPartId[] = [];
  private capacity: number;
  private readonly bus: GameEventBus;

  constructor(bus: GameEventBus, maxCapacity: number) {
    this.bus = bus;
    this.capacity = CargoHold.validateCapacity(maxCapacity);
  }

  get maxCapacity(): number {
    return this.capacity;
  }

  /** 현재 적재 부하 (수량 × 단위 무게의 합). */
  get currentLoad(): number {
    return this.load;
  }

  get freeSpace(): number {
    return Math.max(0, this.capacity - this.currentLoad);
  }

  get carriedParts(): readonly ExosuitPartId[] {
    return this.parts;
  }

  amountOf(type: RawMaterialType): number {
    return this.raw.get(type) ?? 0;
  }

  setMaxCapacity(maxCapacity: number): void {
    this.capacity = CargoHold.validateCapacity(maxCapacity);
    this.publish();
  }

  /** 이 무게를 더 실을 수 있는지. */
  canFit(weight: number): boolean {
    return this.load + weight <= this.capacity;
  }

  /** 일반 원자재를 싣는다. 실제로 실은 수량을 돌려준다 (용량 초과분은 버려짐). */
  tryAddRaw(type: RawMaterialType, amount: number, unitWeight = 1): number {
    if (!isBulkRawMaterial(type)) {
      throw new Error('[CargoHold] PetrifiedPart는 tryAddPart(partId)로 실어야 합니다.');
    }
    if (!Number.isInteger(amount) || amount <= 0) return 0;
    if (!Number.isInteger(unitWeight) || unitWeight <= 0) throw new RangeError(`단위 무게는 1 이상의 정수여야 합니다: ${unitWeight}`);
    const accepted = Math.min(amount, Math.floor(this.freeSpace / unitWeight));
    if (accepted === 0) return 0;
    this.raw.set(type, this.amountOf(type) + accepted);
    this.load += accepted * unitWeight;
    this.publish();
    return accepted;
  }

  tryAddPart(partId: ExosuitPartId): boolean {
    if (this.parts.includes(partId)) return false;
    this.parts.push(partId);
    this.publish();
    return true;
  }

  snapshot(): CargoSnapshot {
    const raw: Partial<Record<RawMaterialType, number>> = {};
    for (const type of BULK_RAW_MATERIALS) {
      const amount = this.amountOf(type);
      if (amount > 0) raw[type] = amount;
    }
    return Object.freeze({ raw: Object.freeze(raw), parts: Object.freeze([...this.parts]) });
  }

  /** 적재물을 모두 꺼내고 비운다 (귀환 처리용). */
  drainAll(): CargoSnapshot {
    const snapshot = this.snapshot();
    this.raw.clear();
    this.load = 0;
    this.parts.length = 0;
    this.publish();
    return snapshot;
  }

  /** 현재 적재 상태를 다시 발행한다 (화면이 새로 구독했을 때 첫 값 동기화용). */
  announce(): void {
    this.publish();
  }

  private publish(): void {
    this.bus.publish('CargoUpdated', { currentLoad: this.currentLoad, maxCapacity: this.capacity });
  }

  private static validateCapacity(value: number): number {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`적재 용량이 잘못되었습니다: ${value}`);
    return Math.floor(value);
  }
}
