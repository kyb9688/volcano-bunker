import type { Object3D } from 'three';
import type { ExosuitPartId, PartLifecycleState, RawMaterialType } from '../../Data/Enums/index.ts';

/** Step 5: 1인칭 양손 운반 대상 종류. */
export type CarryKind = 'RawMaterialCrate' | 'CarryablePart';

/** 운반 물체가 담고 있는 실물 데이터 (바구니 = 원자재 묶음, 파츠 = 석화/복원 파츠). */
export type CarryPayload =
  | { readonly kind: 'RawMaterialCrate'; readonly material: RawMaterialType; readonly units: number }
  | { readonly kind: 'CarryablePart'; readonly partId: ExosuitPartId; readonly partState: PartLifecycleState };

/**
 * 1인칭 양손 운반 계약 (팝업 인벤토리 대신 물리 오브젝트를 직접 들고 옮긴다).
 * 운반 슬롯(CarrySlotController)이 집기·내려놓기 수명주기를 호출한다.
 */
export interface ICarryableItem {
  readonly itemId: string;
  readonly carryKind: CarryKind;
  readonly displayName: string;
  readonly payload: CarryPayload;
  readonly isCarried: boolean;
  /** 손에 들렸을 때 1인칭 앵커에 붙일 시각 메시. */
  readonly visual: Object3D;
  /** 물리 강체를 끄고 손으로 옮겨질 준비를 한다. */
  onPickedUp(): void;
  /** 월드의 지정 위치에 다시 내려놓는다 (물리 강체 재활성). */
  onPlaced(position: { x: number; y: number; z: number }, yawRad: number, settle: 'dynamic' | 'fixed'): void;
}

/**
 * 운반 물체를 받는 설비 (회수함·복원대·도크 슬롯·Step 6 설비 투입구).
 * 받을 수 없으면 reason에 다이제틱 안내 문구를 돌려준다.
 */
export interface ICarryReceiver {
  readonly receiverId: string;
  canReceive(item: ICarryableItem): { readonly ok: boolean; readonly reason: string };
  receive(item: ICarryableItem): boolean;
  /** 포커스 라벨: 예 "[E] 회수함에 되돌려 놓기". */
  receivePrompt(item: ICarryableItem): string;
  /** Step 6 추가(선택): 놓기를 시도했다가 거절됐을 때 설비 쪽 피드백 (호퍼 테두리 점멸 등). */
  onReceiveDenied?(item: ICarryableItem, reason: string): void;
}
