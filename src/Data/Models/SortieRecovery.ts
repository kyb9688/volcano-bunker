import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import { evaluateRetainedAfterLoss } from '../../Core/Formulas/FormulaEvaluator.ts';
import { PartLifecycleState } from '../Enums/index.ts';
import type { ExosuitPartId, RawMaterialType } from '../Enums/index.ts';
import type { BunkerInventory } from './BunkerInventory.ts';
import type { CargoHold } from './CargoHold.ts';
import type { PartProgressModel } from './PartProgressModel.ts';

export interface RecoveryContext {
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
}

export interface PartRespawn {
  readonly partId: ExosuitPartId;
  /** 원래 매몰 좌표. 등록되지 않았으면 null (레벨 배치 오류로 경고 대상). */
  readonly position: Vec3Like | null;
}

export interface RecoveryReport {
  readonly kind: 'normal' | 'emergency';
  readonly delivered: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly lost: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly partsDelivered: readonly ExosuitPartId[];
  readonly partsRespawned: readonly PartRespawn[];
}

/**
 * 정상 귀환: 적재물 100%를 벙커 회수함으로 옮기고, 파츠는 InBunkerRecoveryBin으로.
 */
export function resolveNormalReturn(context: RecoveryContext): RecoveryReport {
  const cargo = context.cargo.drainAll();
  const delivered: Partial<Record<RawMaterialType, number>> = {};
  for (const [type, amount] of Object.entries(cargo.raw) as [RawMaterialType, number][]) {
    context.inventory.depositToBin(type, amount);
    delivered[type] = amount;
  }
  const partsDelivered: ExosuitPartId[] = [];
  for (const partId of cargo.parts) {
    if (context.parts.transition(partId, PartLifecycleState.InBunkerRecoveryBin)) partsDelivered.push(partId);
  }
  return Object.freeze({
    kind: 'normal',
    delivered: Object.freeze(delivered),
    lost: Object.freeze({}),
    partsDelivered: Object.freeze(partsDelivered),
    partsRespawned: Object.freeze([]),
  });
}

/**
 * 긴급 강제 회수 (게이지 0): 일반 원자재는 종류별로 Floor(수량 * lossRatio)만큼 잃고 나머지를 회수함으로.
 * 석화 파츠는 절대 소실되지 않고 BuriedInField로 돌아가 원래 필드 좌표에 재스폰된다 (진행 불능 방지).
 */
export function resolveEmergencyReturn(context: RecoveryContext, lossRatio: number): RecoveryReport {
  const cargo = context.cargo.drainAll();
  const delivered: Partial<Record<RawMaterialType, number>> = {};
  const lost: Partial<Record<RawMaterialType, number>> = {};
  for (const [type, amount] of Object.entries(cargo.raw) as [RawMaterialType, number][]) {
    const split = evaluateRetainedAfterLoss(amount, lossRatio);
    if (split.retained > 0) context.inventory.depositToBin(type, split.retained);
    delivered[type] = split.retained;
    lost[type] = split.lost;
  }
  const partsRespawned: PartRespawn[] = [];
  for (const partId of cargo.parts) {
    if (context.parts.transition(partId, PartLifecycleState.BuriedInField)) {
      partsRespawned.push(Object.freeze({ partId, position: context.parts.fieldOriginOf(partId) }));
    }
  }
  return Object.freeze({
    kind: 'emergency',
    delivered: Object.freeze(delivered),
    lost: Object.freeze(lost),
    partsDelivered: Object.freeze([]),
    partsRespawned: Object.freeze(partsRespawned),
  });
}
