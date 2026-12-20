import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { ALL_PROCESSED_CURRENCIES, BULK_RAW_MATERIALS, isBulkRawMaterial } from '../Enums/index.ts';
import type { ProcessedCurrencyType, RawMaterialType } from '../Enums/index.ts';

export interface CurrencyCost {
  readonly currency: ProcessedCurrencyType;
  readonly amount: number;
}

/**
 * Step 6: 가공 재화 쪽만 보는 좁은 계약 (배출 트레이 회수 → 합산 → BunkerInventoryChanged 발행).
 * 드론 출격 쪽(냉각제 C 키)도 같은 BunkerInventory를 읽으므로 회수한 CoolantCartridge가 자동으로 공유된다.
 */
export interface BunkerCurrencyInventory {
  currency(type: ProcessedCurrencyType): number;
  addCurrency(type: ProcessedCurrencyType, amount: number): void;
  currencySnapshot(): Readonly<Record<ProcessedCurrencyType, number>>;
}

/**
 * 벙커 쪽 재고 모델.
 * - 회수함(Recovery Bin): 드론이 가져온 1차 원자재가 물리적으로 쌓이는 곳
 * - 가공 재화: 합금 주괴·열전지·냉각제
 */
export class BunkerInventory implements BunkerCurrencyInventory {
  private readonly bin = new Map<RawMaterialType, number>();
  private readonly currencies = new Map<ProcessedCurrencyType, number>();

  private readonly bus: GameEventBus;

  constructor(bus: GameEventBus) {
    this.bus = bus;
  }

  binAmount(type: RawMaterialType): number {
    return this.bin.get(type) ?? 0;
  }

  currency(type: ProcessedCurrencyType): number {
    return this.currencies.get(type) ?? 0;
  }

  binSnapshot(): Readonly<Partial<Record<RawMaterialType, number>>> {
    const out: Partial<Record<RawMaterialType, number>> = {};
    for (const type of BULK_RAW_MATERIALS) {
      const amount = this.binAmount(type);
      if (amount > 0) out[type] = amount;
    }
    return Object.freeze(out);
  }

  currencySnapshot(): Readonly<Record<ProcessedCurrencyType, number>> {
    const out = {} as Record<ProcessedCurrencyType, number>;
    for (const type of ALL_PROCESSED_CURRENCIES) out[type] = this.currency(type);
    return Object.freeze(out);
  }

  depositToBin(type: RawMaterialType, amount: number): void {
    if (!isBulkRawMaterial(type)) throw new Error('[BunkerInventory] 석화 파츠는 PartProgressModel로 관리합니다.');
    BunkerInventory.assertAmount(amount);
    if (amount === 0) return;
    this.setBin(type, this.binAmount(type) + amount);
  }

  /** 회수함에서 꺼낸다 (가공 설비 투입용). 실제로 꺼낸 수량을 돌려준다. */
  takeFromBin(type: RawMaterialType, amount: number): number {
    BunkerInventory.assertAmount(amount);
    const taken = Math.min(amount, this.binAmount(type));
    if (taken > 0) this.setBin(type, this.binAmount(type) - taken);
    return taken;
  }

  addCurrency(type: ProcessedCurrencyType, amount: number): void {
    BunkerInventory.assertAmount(amount);
    if (amount === 0) return;
    this.setCurrency(type, this.currency(type) + amount);
  }

  canAfford(costs: readonly CurrencyCost[]): boolean {
    const needed = BunkerInventory.sumCosts(costs);
    for (const [type, amount] of needed) if (this.currency(type) < amount) return false;
    return true;
  }

  /** 여러 재화 비용을 한꺼번에 지불한다. 하나라도 부족하면 아무것도 빼지 않고 false. */
  trySpend(costs: readonly CurrencyCost[]): boolean {
    if (!this.canAfford(costs)) return false;
    for (const [type, amount] of BunkerInventory.sumCosts(costs)) {
      if (amount > 0) this.setCurrency(type, this.currency(type) - amount);
    }
    return true;
  }

  private setBin(type: RawMaterialType, value: number): void {
    this.bin.set(type, value);
    this.bus.publish('RecoveryBinChanged', { material: type, newAmount: value });
  }

  private setCurrency(type: ProcessedCurrencyType, value: number): void {
    this.currencies.set(type, value);
    this.bus.publish('BunkerInventoryChanged', { currency: type, newAmount: value });
  }

  private static sumCosts(costs: readonly CurrencyCost[]): Map<ProcessedCurrencyType, number> {
    const sum = new Map<ProcessedCurrencyType, number>();
    for (const cost of costs) {
      BunkerInventory.assertAmount(cost.amount);
      sum.set(cost.currency, (sum.get(cost.currency) ?? 0) + cost.amount);
    }
    return sum;
  }

  private static assertAmount(amount: number): void {
    if (!Number.isInteger(amount) || amount < 0) throw new RangeError(`수량은 0 이상의 정수여야 합니다: ${amount}`);
  }
}
