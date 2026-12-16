/**
 * 시선 상호작용 등록소: Rapier 콜라이더 handle → 상호작용 대상.
 * 한 콜라이더는 고정 설비(IInteractable, 선택적으로 ICarryReceiver)이거나 운반 물체(CarryProp)다.
 */
import type { ICarryReceiver } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { CarryProp } from '../Carry/CarryProp.ts';

export type InteractionEntry =
  | { readonly kind: 'fixture'; readonly id: string; readonly target: IInteractable; readonly receiver: ICarryReceiver | null }
  | { readonly kind: 'carryable'; readonly id: string; readonly item: CarryProp };

export class InteractionRegistry {
  private readonly entries = new Map<number, InteractionEntry>();
  private fixtureSerial = 0;

  registerFixture(colliderHandle: number, target: IInteractable, receiver: ICarryReceiver | null = null, id?: string): void {
    this.entries.set(colliderHandle, { kind: 'fixture', id: id ?? receiver?.receiverId ?? `Fixture_${++this.fixtureSerial}`, target, receiver });
  }

  registerCarryable(item: CarryProp): void {
    this.entries.set(item.colliderHandle, { kind: 'carryable', id: item.itemId, item });
  }

  unregister(colliderHandle: number): void {
    this.entries.delete(colliderHandle);
  }

  lookup(colliderHandle: number): InteractionEntry | null {
    return this.entries.get(colliderHandle) ?? null;
  }

  get size(): number {
    return this.entries.size;
  }
}
