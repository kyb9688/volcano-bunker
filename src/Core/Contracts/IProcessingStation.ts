import type { ProcessedCurrencyType, RawMaterialType } from '../../Data/Enums/index.ts';

/**
 * Step 6 가공 사이클 상태.
 * IDLE = 대기, ACTIVE_SPECTACLE = 레버·버튼·슬롯으로 돌린 첫 배치의 즉각 연출(2.2~2.5초),
 * BACKGROUND_RUNNING = 남은 원석을 배치 단위로 자동 정련 (출격 중에도 진행).
 */
export type ProcessingCycleState = 'IDLE' | 'ACTIVE_SPECTACLE' | 'BACKGROUND_RUNNING';

/** 2차 가공 설비 추상화 (용광로·주조기, 열에너지 추출·압축기, 화학 정제기). */
export interface IProcessingStation {
  readonly stationId: string;
  readonly acceptedInputs: readonly RawMaterialType[];
  readonly outputCurrency: ProcessedCurrencyType;
  readonly queuedInputCount: number;
  readonly readyOutputCount: number;
  /** Step 6 추가: 현재 가공 사이클 상태. */
  readonly cycleState: ProcessingCycleState;

  /** 받은 수량을 돌려준다 (받을 수 없는 종류면 0). */
  depositRawMaterials(type: RawMaterialType, amount: number): number;
  /** 레버·버튼·슬롯 결합 같은 물리 조작으로 한 사이클을 돌린다. 시작했으면 true. */
  triggerPhysicalCycle(): boolean;
  /** 출격하는 동안 백그라운드 정련. */
  tickBackgroundProcessing(deltaTime: number, outputMultiplier: number): void;
  /** 배출 트레이의 완성품을 거둬 수량을 돌려준다. */
  collectReadyOutput(): number;
}
