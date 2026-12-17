import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { TileSurfaceState } from '../Configs/CrustTileConfig.ts';

/**
 * 타일 한 칸의 상태 (명세 TileCellState).
 * vegetationStage는 추후 잔디 성장 시스템이 올린다 (지금은 항상 0).
 */
export interface TileCellState {
  readonly tileId: string;
  readonly gridX: number;
  readonly gridZ: number;
  readonly worldCenter: { readonly x: number; readonly y: number; readonly z: number };
  readonly zoneId: string;
  surfaceState: TileSurfaceState;
  readonly canGrowGrass: boolean;
  vegetationStage: number;
}

export interface TileCellSeed {
  readonly tileId: string;
  readonly gridX: number;
  readonly gridZ: number;
  readonly worldCenter: { readonly x: number; readonly y: number; readonly z: number };
  readonly zoneId: string;
  /** 이 타일을 걷어냈을 때 잔디가 자랄 수 있는가 (타일 종류 설정값). */
  readonly canGrowGrass: boolean;
}

/**
 * 대규모 개편: 1단계 바닥 타일 그리드 데이터 레지스트리.
 * 모든 타일의 TileCellState를 보관하고, 타일을 걷어낸 순간 상태를 바꾼 뒤 EventBus에 TileCleared를 발행한다.
 * 화면·물리(VolcanicCrustTileField)와 분리된 순수 데이터라 저장·잔디 성장·통계가 이것만 보면 된다.
 */
export class VolcanicTileGridRegistry {
  private readonly bus: GameEventBus | null;
  private readonly cells = new Map<string, TileCellState>();
  private readonly byGrid = new Map<number, TileCellState>();
  private clearedCount = 0;

  constructor(bus: GameEventBus | null, seeds: readonly TileCellSeed[]) {
    this.bus = bus;
    for (const s of seeds) {
      if (this.cells.has(s.tileId)) throw new Error(`타일 ID 중복: ${s.tileId}`);
      const cell: TileCellState = {
        tileId: s.tileId,
        gridX: s.gridX,
        gridZ: s.gridZ,
        worldCenter: { ...s.worldCenter },
        zoneId: s.zoneId,
        surfaceState: 'COVERED_CRUST',
        canGrowGrass: s.canGrowGrass,
        vegetationStage: 0,
      };
      this.cells.set(cell.tileId, cell);
      this.byGrid.set(gridKey(cell.gridX, cell.gridZ), cell);
    }
  }

  get size(): number {
    return this.cells.size;
  }

  get cleared(): number {
    return this.clearedCount;
  }

  get(tileId: string): TileCellState | undefined {
    return this.cells.get(tileId);
  }

  at(gridX: number, gridZ: number): TileCellState | undefined {
    return this.byGrid.get(gridKey(gridX, gridZ));
  }

  all(): IterableIterator<TileCellState> {
    return this.cells.values();
  }

  /**
   * 타일을 걷어냈다: COVERED_CRUST → CLEARED_SOIL 또는 EXPOSED_RUIN_FLOOR, TileCleared 발행.
   * 이미 걷어낸 타일이면 아무것도 하지 않고 false.
   */
  markCleared(tileId: string, surfaceAfter: Exclude<TileSurfaceState, 'COVERED_CRUST'>): boolean {
    const cell = this.cells.get(tileId);
    if (!cell) throw new Error(`없는 타일: ${tileId}`);
    if (cell.surfaceState !== 'COVERED_CRUST') return false;
    cell.surfaceState = surfaceAfter;
    this.clearedCount++;
    this.bus?.publish('TileCleared', { tileId, worldCenter: { ...cell.worldCenter }, canGrowGrass: cell.canGrowGrass && surfaceAfter === 'CLEARED_SOIL' });
    return true;
  }

  /** 걷어내 흙이 드러났고 잔디가 자랄 수 있는 타일 목록 (추후 잔디 성장 시스템 입력). */
  getClearedGrowableTiles(): TileCellState[] {
    const out: TileCellState[] = [];
    for (const cell of this.cells.values()) if (cell.surfaceState === 'CLEARED_SOIL' && cell.canGrowGrass) out.push(cell);
    return out;
  }

  countByZone(zoneId: string): { total: number; cleared: number } {
    let total = 0;
    let cleared = 0;
    for (const cell of this.cells.values()) {
      if (cell.zoneId !== zoneId) continue;
      total++;
      if (cell.surfaceState !== 'COVERED_CRUST') cleared++;
    }
    return { total, cleared };
  }
}

function gridKey(x: number, z: number): number {
  return (x + 4096) * 8192 + (z + 4096);
}
