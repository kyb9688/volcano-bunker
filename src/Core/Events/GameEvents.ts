import type { GameState } from '../StateMachine/GameState.ts';
import type { ProcessingCycleState } from '../Contracts/IProcessingStation.ts';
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
  /** Step 2 추가(선택): 연속 타격 열 부하 비율 0~1. HUD 열부하 바 표시용. */
  readonly heatLoadRatio?: number;
}

/** Step 2 추가: 드론이 다른 열기 구역에 들어갔을 때. FPV 열기 왜곡 강도의 입력. */
export interface ZoneHeatChangedEvent {
  readonly zoneId: string;
  readonly heatMultiplier: number;
  /** Step 4 추가(선택): 구역 고유 열기 연출 강도 0~1 (uHeatIntensity 하한). 없으면 배율에서 환산. */
  readonly ambientHeatVfxIntensity?: number;
  /** Step 4 추가(선택): HUD 표시용 구역 이름. */
  readonly displayName?: string;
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

/** Step 3 추가: 적재함이 가득 차 원석을 흡입하지 못했을 때. 귀환을 유도하는 경고음·HUD 입력. */
export interface CargoFullEvent {
  readonly currentLoad: number;
  readonly maxCapacity: number;
  /** 들어가지 못하고 지면에 남은 원석 무게 합. */
  readonly strandedWeight: number;
}

/** Step 3 추가: 치즐 조준 대상이 바뀌었을 때 (null = 조준 대상 없음). 레티클 확장 표시용. */
export interface StrikeTargetChangedEvent {
  readonly nodeId: string | null;
  readonly distanceMeters: number;
  /** 'ray' = 정밀 레이캐스트, 'assist' = 수평 시선 투사 보정. */
  readonly mode: 'ray' | 'assist' | null;
  /**
   * 대규모 개편: 조준 대상 종류 (반응형 크로스헤어 색). tile = 일반 껍질 타일, special = 광맥·분기 타일,
   * node = 시험장 기포 등 개별 노드, part = 매몰 파츠 (청록). 없으면 node로 본다.
   */
  readonly kind?: 'tile' | 'special' | 'node' | 'part' | null;
}

/** 대규모 개편: 화산 껍질 타일 하나를 완전히 걷어냈을 때 (VolcanicTileGridRegistry가 발행). 추후 잔디 성장 시스템 입력. */
export interface TileClearedEvent {
  readonly tileId: string;
  readonly worldCenter: { readonly x: number; readonly y: number; readonly z: number };
  readonly canGrowGrass: boolean;
}

/** 대규모 개편: 해머 타격 단계 신호 (HUD 히트마커·사운드 동기화). */
export interface HammerImpactEvent {
  readonly outcome: 'whiff' | 'crack' | 'shatter' | 'blocked';
  readonly targetKind: 'tile' | 'special' | 'node' | 'part' | null;
}

/** Step 4 추가: 게이지 비율이 경고 기준(20%) 이하로 막 들어왔을 때 (IGaugeSystem.onWarningThresholdEntered 중계). */
export interface GaugeWarningEnteredEvent {
  readonly ratio: number;
}

/** Step 4 추가: 게이지가 0이 된 순간 (IGaugeSystem.onGaugeDepleted 중계). 긴급 강제 회수 트리거. */
export interface GaugeDepletedEvent {
  readonly heatLoad: number;
}

/** Step 4 추가: 치즐 티어가 모자라 노드가 타격을 튕겨 냈을 때 ("상위 치즐 출력 필요" 다이제틱 표시). */
export interface StrikeBlockedEvent {
  readonly nodeId: string;
  readonly requiredTier: number;
  readonly toolTier: number;
}

/** Step 4 추가: 냉각제 카트리지 사용 결과. */
export interface CoolantUsedEvent {
  readonly restoredGauge: number;
  readonly clearedHeat: number;
  readonly cartridgesLeft: number;
}

/** Step 4 추가: 파츠 스캐너 파동 발동. */
export interface ScannerPulseEvent {
  readonly originX: number;
  readonly originZ: number;
  readonly radiusMeters: number;
  readonly signalCount: number;
  /** 수정사항 #2: 가장 가까운 매몰 파츠의 방향·근접도 문구 (위치 표시 없음). 없으면 null. */
  readonly partHint?: string | null;
}

/** 수정사항 #2: 매몰 파츠 위 지각 셀이 절반 이상 걷혀 파츠가 지면 위로 드러났다. */
export interface SubsurfacePartDiscoveredEvent {
  readonly partId: ExosuitPartId;
  readonly x: number;
  readonly z: number;
  readonly clearedRatio: number;
}

/** Step 4 추가: 귀환 시퀀스 단계 (정상 제염 / 긴급 강제 회수). */
export interface SortieReturnEvent {
  readonly kind: 'normal' | 'emergency';
  readonly phase: 'started' | 'resolved' | 'completed';
  /** resolved 이후: 회수·손실 수량과 재스폰된 파츠. */
  readonly delivered?: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly lost?: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly partsDelivered?: readonly ExosuitPartId[];
  readonly partsRespawned?: readonly ExosuitPartId[];
}

/** Step 5 추가: 인간 시선 상호작용 포커스 (레티클 아래 다이제틱 라벨이 구독한다). */
export interface InteractionFocusChangedEvent {
  readonly targetId: string | null;
  /** 예: "[E] 드론 원격 관제 콘솔 접속". 포커스가 없으면 null. */
  readonly prompt: string | null;
  /** 지금은 실행할 수 없는 상호작용인지 (양손 사용 중 등). */
  readonly blocked: boolean;
}

/** Step 5 추가: 양손 운반 슬롯 상태. */
export interface CarrySlotChangedEvent {
  readonly itemId: string | null;
  readonly carryKind: 'RawMaterialCrate' | 'CarryablePart' | null;
  readonly label: string | null;
  /** Step 7 추가: 손에 든 것이 파츠면 그 파츠 id와 상태 (도크 홀로그램 슬롯 표시용). */
  readonly partId?: ExosuitPartId | null;
  readonly partState?: PartLifecycleState | null;
}

/** Step 5 추가: 다이제틱 안내 한 줄 (팝업 아님). */
export interface BunkerNoticeEvent {
  readonly text: string;
  readonly tone: 'info' | 'warn';
}

/** Step 5 추가: 콘솔 ↔ 드론 시점 전환 단계. */
export interface ConsoleLinkPhaseEvent {
  readonly phase: 'zoom' | 'sync' | 'sortie' | 'handoffToBunker' | 'bunker';
}

/** Step 5 추가: 귀환물이 회수함에 물리 오브젝트로 스폰됨. */
export interface RecoveryBinSpawnedEvent {
  readonly kind: 'normal' | 'emergency';
  readonly crates: readonly { readonly material: RawMaterialType; readonly units: number }[];
  readonly parts: readonly ExosuitPartId[];
}

/** Step 6 추가: 가공 설비 상태·대기 원석·완성품 수가 바뀜 (설비 표면 LED 표시기·검증용). */
export interface ProcessingStationChangedEvent {
  readonly stationId: string;
  readonly state: ProcessingCycleState;
  readonly queuedInputCount: number;
  readonly readyOutputCount: number;
}

/** Step 6 추가: 호퍼에 원석이 들어감 (바구니 투입 연출 0.45초 뒤 또는 컨베이어 자동 유입). */
export interface HopperDepositedEvent {
  readonly stationId: string;
  readonly material: RawMaterialType;
  readonly amount: number;
  readonly queuedInputCount: number;
  readonly source: 'crate' | 'conveyor' | 'debug';
}

/** Step 6 추가: 호퍼가 맞지 않는 물체를 거부함 (투입구 테두리 #FF4D1A 점멸). */
export interface HopperRejectedEvent {
  readonly stationId: string;
  readonly material: RawMaterialType | null;
  readonly reason: string;
}

/** Step 6 추가: 배치 1회 정련 완료 (원본 수식 + 소수 버퍼). */
export interface ProcessingBatchCompletedEvent {
  readonly stationId: string;
  readonly mode: 'immediate' | 'background';
  readonly outputMultiplier: number;
  readonly exactOutput: number;
  readonly wholeItems: number;
  readonly fractionalOutputRemainder: number;
  readonly readyOutputCount: number;
  /** 완료 순간의 게임 상태 (출격 중 백그라운드 정련 확인용). */
  readonly gameState: GameState | null;
}

/** Step 6 추가: 배출 트레이 완성품 회수. */
export interface ProcessingOutputCollectedEvent {
  readonly stationId: string;
  readonly currency: ProcessedCurrencyType;
  readonly amount: number;
  readonly newTotal: number;
  readonly via: 'press' | 'proximity' | 'debug';
}

/** Step 6 추가: 열에너지 추출기 압축 임계 → 구리 배선 펄스 + 천장 작업등 서지. */
export interface WorkshopPowerSurgeEvent {
  readonly stationId: string;
  readonly lightMultiplier: number;
  readonly pulseTravelSec: number;
  readonly lightSurgeSec: number;
}

/** Step 7 추가: 파츠 복원대 단계. */
export type RestorationBenchState = 'EMPTY' | 'CLAMPED' | 'STRIPPING' | 'POWER_TEST' | 'COMPLETE_AND_PICKUP';

/** Step 7 추가: 파츠 복원대 상태·껍질 제거율이 바뀜 (작업대 표시기·복원 시점 상단 안내 한 줄). */
export interface RestorationBenchChangedEvent {
  readonly state: RestorationBenchState;
  readonly partId: ExosuitPartId | null;
  readonly removedChunks: number;
  readonly totalChunks: number;
  readonly strippedRatio: number;
  /** POWER_TEST 세부 단계: 집게 대기 → 스위치 대기 → 가동 중. */
  readonly powerStep: 'none' | 'awaitClamp' | 'awaitSwitch' | 'spinUp' | 'done';
}

/** Step 7 추가: 화산 껍질 청크 하나가 본체에서 분리됨 (열선 체류 / 90% 자동 마무리). */
export interface CrustChunkDetachedEvent {
  readonly partId: ExosuitPartId;
  readonly chunkIndex: number;
  readonly cause: 'heat' | 'autoFinish';
  readonly removedChunks: number;
  readonly totalChunks: number;
}

/** Step 7 추가: 도크 정비 암 볼트 체결 순간 — 파츠가 MountedOnDock으로 확정됨. */
export interface DockPartMountedEvent {
  readonly partId: ExosuitPartId;
  readonly mountedCount: number;
  readonly totalRequired: number;
}

/** Step 7 추가: 5/5 장착 완료 — 비콘 청록 전환, 기동 레버 잠금 커버 개방. */
export interface ExosuitDockCompletedEvent {
  readonly mountedCount: number;
}

/** Step 7 추가: 커버가 열린 엑소슈트 기동 레버를 당김 (Step 8 최초 탑승 피날레가 구독한다). */
export interface ExosuitIgnitionRequestedEvent {
  readonly mountedCount: number;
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
  ZoneHeatChanged: ZoneHeatChangedEvent;
  CargoFull: CargoFullEvent;
  StrikeTargetChanged: StrikeTargetChangedEvent;
  TileCleared: TileClearedEvent;
  HammerImpact: HammerImpactEvent;
  GaugeWarningEntered: GaugeWarningEnteredEvent;
  GaugeDepleted: GaugeDepletedEvent;
  StrikeBlocked: StrikeBlockedEvent;
  CoolantUsed: CoolantUsedEvent;
  ScannerPulse: ScannerPulseEvent;
  SubsurfacePartDiscovered: SubsurfacePartDiscoveredEvent;
  SortieReturn: SortieReturnEvent;
  InteractionFocusChanged: InteractionFocusChangedEvent;
  CarrySlotChanged: CarrySlotChangedEvent;
  BunkerNotice: BunkerNoticeEvent;
  ConsoleLinkPhase: ConsoleLinkPhaseEvent;
  RecoveryBinSpawned: RecoveryBinSpawnedEvent;
  ProcessingStationChanged: ProcessingStationChangedEvent;
  HopperDeposited: HopperDepositedEvent;
  HopperRejected: HopperRejectedEvent;
  ProcessingBatchCompleted: ProcessingBatchCompletedEvent;
  ProcessingOutputCollected: ProcessingOutputCollectedEvent;
  WorkshopPowerSurge: WorkshopPowerSurgeEvent;
  RestorationBenchChanged: RestorationBenchChangedEvent;
  CrustChunkDetached: CrustChunkDetachedEvent;
  DockPartMounted: DockPartMountedEvent;
  ExosuitDockCompleted: ExosuitDockCompletedEvent;
  ExosuitIgnitionRequested: ExosuitIgnitionRequestedEvent;
}

export type GameEventKey = keyof GameEventMap;
