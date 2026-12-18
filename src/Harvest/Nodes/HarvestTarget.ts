import type * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import type { VolcanicNodeTypeConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';

/** 조준 대상 종류: 반응형 크로스헤어 색·라벨을 고르는 기준. */
export type HarvestTargetKind = 'tile' | 'special' | 'node' | 'part';

/**
 * 해머가 칠 수 있는 대상의 공통 계약 (대규모 개편).
 * 개별 노드(BreakableVolcanicNode·석화 파츠)와 바닥 전면 껍질 타일(CrustTile)이 모두 이 모양을 따른다.
 * 도구는 이 계약만 보고 피해·파편·원석·신호를 처리한다.
 */
export interface HarvestTarget {
  readonly nodeId: string;
  readonly targetKind: HarvestTargetKind;
  /** 내구도·드롭·크기 (타일은 반지름 = 반 칸, 높이 = 두께). */
  readonly type: VolcanicNodeTypeConfig;
  readonly partId: ExosuitPartId | null;
  /** 바닥 중심 (월드). */
  readonly basePosition: THREE.Vector3;
  readonly shardMaterial: THREE.Material;
  readonly isShattered: boolean;
  readonly isTargeted: boolean;
  readonly crackStage: number;
  readonly requiredToolTier: number;
  readonly maxDurability: number;
  readonly currentDurability: number;
  /** 파괴 때 도구가 뿌릴 소형 파편 수 (없으면 설정 shardsPerNodeMin~Max). 지각 돌은 자기 조각을 직접 날리고 소형 파편 6~8개만 더한다. */
  readonly shatterDebrisCount?: number;
  applyStrike(payload: StrikePayload): HitResult;
  setTargeted(targeted: boolean): void;
  centroid(out?: THREE.Vector3): THREE.Vector3;
}

/** 노드 필드 바깥의 대상 묶음 (껍질 타일 필드). 같은 조준·전이 조회에 끼워 넣는다. */
export interface HarvestTargetSource {
  targetForCollider(collider: RAPIER.Collider): HarvestTarget | undefined;
  targetsWithin(point: Vec3Like, radius: number, exclude?: HarvestTarget): HarvestTarget[];
}
