import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { CrustTile, VolcanicCrustTileField } from '../../Harvest/Tiles/VolcanicCrustTileField.ts';
import type { PetrifiedPartNode } from './PetrifiedPartNode.ts';

export interface SubsurfacePartDiscoveryOptions {
  readonly bus: GameEventBus;
  readonly parts: readonly PetrifiedPartNode[];
  readonly tiles: VolcanicCrustTileField;
  /** 덮개 셀 반경 (volcanic_crust_tiles grid.partClearRadiusMeters, 0.9m). */
  readonly coverRadiusMeters: number;
  /** 드러나는 덮개 셀 걷힘 비율 (exosuit_parts shell.revealClearedRatio, 0.5). */
  readonly revealClearedRatio: number;
  /** '띠링' 발견음. */
  readonly onDiscoveredSound?: () => void;
  /** 덮개 셀을 남김없이 걷었다 → 해머 없이 바로 회수 (파츠 원석이 튀어나온다). */
  readonly onFullyUncovered?: (node: PetrifiedPartNode) => void;
}

interface Cover {
  readonly node: PetrifiedPartNode;
  readonly cells: readonly CrustTile[];
  cleared: number;
}

/**
 * 수정사항 #2: 매몰 파츠 발굴.
 * - 파츠마다 중심에서 반경 0.9m 안에 중심이 있는 지각 셀 = 덮개 셀 (coveringCellIds).
 * - 덮개 셀이 절반 이상 걷히면: 파츠가 살짝 떠오르며 청록 반짝임 + '띠링' + 토스트 "지면 아래에서 미확인 기계 파츠 발견!"
 *   (SubsurfacePartDiscovered 이벤트 → HUD), 이때부터 해머로 3~4타에 회수할 수 있다.
 * - 남은 덮개 셀까지 모두 걷으면(그 순간에만) 자동 회수.
 */
export class SubsurfacePartDiscovery {
  private readonly o: SubsurfacePartDiscoveryOptions;
  private readonly covers: Cover[];

  constructor(options: SubsurfacePartDiscoveryOptions) {
    this.o = options;
    const r = options.coverRadiusMeters;
    this.covers = options.parts.map((node) => ({
      node,
      cells: options.tiles.all.filter((t) => Math.hypot(t.placement.x - node.basePosition.x, t.placement.z - node.basePosition.z) <= r),
      cleared: 0,
    }));
    for (const c of this.covers) c.cleared = c.cells.filter((t) => t.isShattered).length;
  }

  /** 검증용: 파츠의 덮개 셀 id. */
  coveringCellIds(node: PetrifiedPartNode): string[] {
    return this.covers.find((c) => c.node === node)?.cells.map((t) => t.nodeId) ?? [];
  }

  /** 덮개 셀 걷힘 비율 0~1 (덮개 셀이 없으면 1). */
  clearedRatio(node: PetrifiedPartNode): number {
    const c = this.covers.find((x) => x.node === node);
    if (!c || c.cells.length === 0) return 1;
    return c.cells.filter((t) => t.isShattered).length / c.cells.length;
  }

  update(timeSec: number): void {
    for (const c of this.covers) {
      const node = c.node;
      const cleared = c.cells.filter((t) => t.isShattered).length;
      const grew = cleared > c.cleared;
      c.cleared = cleared;
      if (node.isShattered) continue;
      const ratio = c.cells.length === 0 ? 1 : cleared / c.cells.length;
      if (ratio >= this.o.revealClearedRatio && node.reveal(timeSec)) {
        this.o.onDiscoveredSound?.();
        const partId = node.partId;
        if (partId) this.o.bus.publish('SubsurfacePartDiscovered', { partId, x: node.basePosition.x, z: node.basePosition.z, clearedRatio: ratio });
      }
      if (grew && ratio >= 1 && node.isRevealed) this.o.onFullyUncovered?.(node);
    }
  }
}
