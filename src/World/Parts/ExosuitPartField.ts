import type RAPIER from '@dimforge/rapier3d-compat';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import type { BreakableNodeField } from '../../Harvest/Nodes/BreakableNodeField.ts';
import { PetrifiedPartNode } from './PetrifiedPartNode.ts';

type RapierModule = typeof RAPIER;

export interface ExosuitPartFieldOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly config: ExosuitPartsConfig;
  readonly field: BreakableNodeField;
  readonly crackStages: number;
  readonly groundHeightAt: (x: number, z: number) => number;
}

/**
 * 5개 석화 파츠 노드를 설정 좌표에 묻고, 파츠 수명 상태(PartProgressModel)와 맞춘다.
 *  - BuriedInField: 노드가 살아 있어야 한다 (파쇄됐는데 화물에 없으면 = 원석을 못 주웠거나 긴급 회수로 잃음 → 원래 좌표에 재스폰)
 *  - InDroneCargo: 노드는 파쇄된 채 (원석을 실었음)
 *  - 그 밖(벙커 회수 이후): 노드를 필드에서 뺀다
 * 파츠는 어떤 경우에도 영구 손실되지 않는다.
 */
export class ExosuitPartField {
  private readonly nodes = new Map<ExosuitPartId, PetrifiedPartNode>();

  constructor(options: ExosuitPartFieldOptions) {
    options.config.parts.forEach((placement, i) => {
      const [x, y, z] = placement.spawnPosition;
      const node = new PetrifiedPartNode({
        rapier: options.rapier,
        world: options.world,
        placement,
        shell: options.config.shell,
        crackStages: options.crackStages,
        groundY: y + options.groundHeightAt(x, z) - 0.04,
        seed: 31337 + i * 977,
      });
      options.field.adopt(node);
      this.nodes.set(placement.partId, node);
    });
  }

  get all(): readonly PetrifiedPartNode[] {
    return [...this.nodes.values()];
  }

  nodeFor(partId: ExosuitPartId): PetrifiedPartNode {
    const node = this.nodes.get(partId);
    if (!node) throw new Error(`파츠 노드가 없습니다: ${partId}`);
    return node;
  }

  /** 원래 spawnPosition에 다시 묻는다. */
  respawnPart(partId: ExosuitPartId): void {
    this.nodeFor(partId).respawn();
  }

  /**
   * 수명 상태와 필드를 맞춘다. 재스폰된 파츠 목록을 돌려준다.
   * 귀환(정상·긴급) 직후와 출격 시작 때 부른다.
   */
  syncWithProgress(parts: PartProgressModel): ExosuitPartId[] {
    const respawned: ExosuitPartId[] = [];
    for (const partId of ALL_EXOSUIT_PARTS) {
      const node = this.nodes.get(partId);
      if (!node) continue;
      const state = parts.stateOf(partId);
      if (state === PartLifecycleState.BuriedInField) {
        if (node.isShattered) {
          node.respawn();
          respawned.push(partId);
        }
      } else if (state !== PartLifecycleState.InDroneCargo) {
        node.retire();
      }
    }
    return respawned;
  }
}
