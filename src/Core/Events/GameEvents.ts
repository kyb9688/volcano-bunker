import type { GameState } from '../StateMachine/GameState.ts';
import type {
  ExosuitPartId,
  PartLifecycleState,
  ProcessedCurrencyType,
  RawMaterialType,
  RigStage,
} from '../../Data/Enums/index.ts';

/** 중앙 EventBus의 강타입 이벤트 페이로드. 발행 시 동결되어 구독자가 바꿀 수 없다. */

export interface GameStateChangedEvent {
  readonly previous: GameState;
  readonly current: GameState;
}

export interface ActiveRigChangedEvent {
  readonly stage: RigStage;
  readonly eyeHeightMeters: number;
}

export interface CargoUpdatedEvent {
  readonly currentLoad: number;
  readonly maxCapacity: number;
}

export interface BunkerInventoryChangedEvent {
  readonly currency: ProcessedCurrencyType;
  readonly newAmount: number;
}

export interface PartLifecycleChangedEvent {
  readonly partId: ExosuitPartId;
  readonly newState: PartLifecycleState;
}

export interface GaugeStateEvent {
  readonly current: number;
  readonly max: number;
  readonly isWarning: boolean;
  readonly isDepleted: boolean;
}

export interface UpgradeLevelChangedEvent {
  readonly upgradeId: string;
  readonly newLevel: number;
}

/** 명세 외 추가 이벤트: 벙커 회수함(원자재 더미)이 바뀔 때. 회수함 다이제틱 표시용. */
export interface RecoveryBinChangedEvent {
  readonly material: RawMaterialType;
  readonly newAmount: number;
}

/** 이벤트 이름 → 페이로드 타입. 새 이벤트는 여기에 한 줄 추가하면 강타입으로 쓸 수 있다. */
export interface GameEventMap {
  GameStateChanged: GameStateChangedEvent;
  ActiveRigChanged: ActiveRigChangedEvent;
  CargoUpdated: CargoUpdatedEvent;
  BunkerInventoryChanged: BunkerInventoryChangedEvent;
  PartLifecycleChanged: PartLifecycleChangedEvent;
  GaugeState: GaugeStateEvent;
  UpgradeLevelChanged: UpgradeLevelChangedEvent;
  RecoveryBinChanged: RecoveryBinChangedEvent;
}

export type GameEventKey = keyof GameEventMap;
