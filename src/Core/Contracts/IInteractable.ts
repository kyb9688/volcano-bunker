import type { InteractionContext } from './HarvestTypes.ts';

/** 1인칭 다이제틱 물리 상호작용 계약 (레버, 호퍼, 바이스, 점퍼 클램프, 도크 슬롯 …). */
export interface IInteractable {
  /** 설비 표면에 붙는 다이제틱 안내 문구 (팝업 메뉴가 아님). */
  readonly diegeticPromptText: string;
  readonly canInteract: boolean;

  onFocusEnter(): void;
  onFocusExit(): void;
  interact(context: InteractionContext): void;
}
