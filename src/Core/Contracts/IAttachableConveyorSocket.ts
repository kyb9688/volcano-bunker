import type { RawMaterialType } from '../../Data/Enums/index.ts';

/** 2단계 자동화(드론 자동 채집·컨베이어) 확장 예약 소켓. 1단계에서는 연결되지 않은 상태로 둔다. */
export interface IAttachableConveyorSocket {
  readonly socketId: string;
  readonly isConnected: boolean;

  tryAttachAutomationFeed(feedId: string): boolean;
  pushAutomatedInput(type: RawMaterialType, amount: number): void;
}
