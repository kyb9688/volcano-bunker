import type { ExosuitPartId, RawMaterialType, RigStage } from '../../Data/Enums/index.ts';
import type { Vec3Like } from './CommonTypes.ts';

/** 타격 도구가 파괴 오브젝트에 전달하는 타격 정보. */
export interface StrikePayload {
  /** 이번 타격의 피해량 (업그레이드 수식으로 계산된 값). */
  readonly damage: number;
  readonly toolTier: number;
  readonly hitPoint: Vec3Like;
  readonly hitNormal: Vec3Like;
  /** 타격 방향 (단위 벡터). 파편 방출 방향에 쓴다. */
  readonly direction: Vec3Like;
  /** 고열 치즐(Tier 3) 등 인접 노드로 균열이 번지는 타격인지. */
  readonly spreadsCracks: boolean;
  readonly timestampSec: number;
}

/** 도구가 한 번 휘둘렀을 때의 정보 (맞혔는지와 무관). */
export interface StrikeContext {
  readonly toolTier: number;
  readonly armSide: 'left' | 'right';
  readonly hitsPerSec: number;
  readonly timestampSec: number;
  /** 맞힌 노드가 있으면 그 ID, 허공이면 null. */
  readonly targetNodeId: string | null;
}

/** 노드에 타격이 들어간 결과. */
export interface HitResult {
  readonly nodeId: string;
  readonly damageApplied: number;
  readonly remainingDurability: number;
  /** 0 ~ 단계 수. 노드는 0~3(4단계), 지각 돌은 0~10(체력 10% 단위 10단계). */
  readonly crackStage: number;
  /** 도구 티어가 낮아 막혔는지. */
  readonly blockedByTier: boolean;
  readonly shattered: boolean;
  /** crackStage의 최대값(파괴 단계). 없으면 도구 설정 impactFeel.crackStages. */
  readonly stageCount?: number;
  /** 잔열 발광 0 ~ 1 (지각 돌: s < 0.4 이면 0 → 회색 돌가루·작은 파편만, 열기 스파크 없음). */
  readonly residualGlow?: number;
}

export interface MaterialDrop {
  readonly type: RawMaterialType;
  readonly amount: number;
}

/** 노드가 산산조각 났을 때의 결과. */
export interface ShatterResult {
  readonly nodeId: string;
  readonly hitPoint: Vec3Like;
  readonly drops: readonly MaterialDrop[];
  /** 석화 파츠가 들어 있던 노드라면 그 파츠 ID. */
  readonly partId: ExosuitPartId | null;
}

/** 1인칭 다이제틱 상호작용 입력 정보. */
export interface InteractionContext {
  readonly actorStage: RigStage;
  readonly inputKind: 'press' | 'hold' | 'release' | 'drag';
  readonly timestampSec: number;
  /** 드래그 입력일 때 화면 좌표 변화량. */
  readonly dragDelta?: { readonly x: number; readonly y: number };
  readonly rayOrigin?: Vec3Like;
  readonly rayDirection?: Vec3Like;
}
