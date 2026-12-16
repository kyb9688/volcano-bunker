import type * as THREE from 'three';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import type { NodeDropConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';

/**
 * 해머가 때릴 수 있는 바닥/노출 대상의 공통 모양.
 * - 'node': 기존 화산 파괴 노드 (용암 기포·잔해·석화 파츠 껍질). BreakableVolcanicNode가 구현한다.
 * - 'crust': 바닥 화산 껍질 그리드 타일. CrustTile이 구현한다.
 * 도구·조준기가 이 인터페이스만 보고 때리므로 노드와 바닥 타일이 같은 흐름을 탄다.
 */
export interface HarvestTarget {
  readonly nodeId: string;
  readonly targetKind: 'node' | 'crust';
  readonly maxDurability: number;
  readonly currentDurability: number;
  readonly requiredToolTier: number;
  /** 0 = 무손상, crackStages = 파괴. */
  readonly crackStage: number;
  readonly isShattered: boolean;
  readonly radiusMeters: number;
  readonly heightMeters: number;
  readonly drops: readonly NodeDropConfig[];
  readonly partId: ExosuitPartId | null;
  readonly shardMaterial: THREE.Material;
  /** 바닥 중심(월드). */
  readonly basePosition: THREE.Vector3;
  centroid(out?: THREE.Vector3): THREE.Vector3;
  applyStrike(payload: StrikePayload): HitResult;
  canBeDamagedBy(toolTier: number): boolean;
  setTargeted(targeted: boolean): void;
}
