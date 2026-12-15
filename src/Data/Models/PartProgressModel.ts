import type { ILogger, Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { ALL_EXOSUIT_PARTS, PART_LIFECYCLE_TRANSITIONS, PartLifecycleState } from '../Enums/index.ts';
import type { ExosuitPartId } from '../Enums/index.ts';

interface PartRecord {
  state: PartLifecycleState;
  fieldOrigin: Vec3Like | null;
}

/**
 * 엑소슈트 파츠 5종의 진행 상태 모델.
 * 상태 전이는 PART_LIFECYCLE_TRANSITIONS 화이트리스트로만 허용하고, 바뀔 때마다 PartLifecycleChanged를 발행한다.
 * 각 파츠의 원래 매몰 좌표(fieldOrigin)를 기억해 긴급 회수 시 같은 자리에 재스폰할 수 있게 한다.
 */
export class PartProgressModel {
  private readonly parts = new Map<ExosuitPartId, PartRecord>();

  private readonly bus: GameEventBus;
  private readonly logger: ILogger;

  constructor(
    bus: GameEventBus,
    logger: ILogger = console,
    fieldOrigins: Partial<Record<ExosuitPartId, Vec3Like>> = {},
  ) {
    this.bus = bus;
    this.logger = logger;
    for (const partId of ALL_EXOSUIT_PARTS) {
      const origin = fieldOrigins[partId];
      this.parts.set(partId, { state: PartLifecycleState.BuriedInField, fieldOrigin: origin ? { ...origin } : null });
    }
  }

  stateOf(partId: ExosuitPartId): PartLifecycleState {
    return this.record(partId).state;
  }

  fieldOriginOf(partId: ExosuitPartId): Vec3Like | null {
    const origin = this.record(partId).fieldOrigin;
    return origin ? { ...origin } : null;
  }

  /** 레벨 배치(Step 4)에서 파츠 매몰 좌표를 등록한다. */
  setFieldOrigin(partId: ExosuitPartId, origin: Vec3Like): void {
    this.record(partId).fieldOrigin = { x: origin.x, y: origin.y, z: origin.z };
  }

  canTransition(partId: ExosuitPartId, next: PartLifecycleState): boolean {
    return PART_LIFECYCLE_TRANSITIONS[this.stateOf(partId)].includes(next);
  }

  /** 상태를 바꾼다. 허용되지 않은 전이는 경고 후 false. */
  transition(partId: ExosuitPartId, next: PartLifecycleState): boolean {
    const record = this.record(partId);
    if (!PART_LIFECYCLE_TRANSITIONS[record.state].includes(next)) {
      this.logger.warn(`[PartProgressModel] 허용되지 않은 파츠 전이 차단: ${partId} ${record.state} → ${next}`);
      return false;
    }
    record.state = next;
    this.bus.publish('PartLifecycleChanged', { partId, newState: next });
    return true;
  }

  countInState(state: PartLifecycleState): number {
    let count = 0;
    for (const record of this.parts.values()) if (record.state === state) count++;
    return count;
  }

  /** 5종 모두 도크에 장착되었는지 (1단계 피날레 해금 조건). */
  isAllMounted(): boolean {
    return this.countInState(PartLifecycleState.MountedOnDock) === ALL_EXOSUIT_PARTS.length;
  }

  private record(partId: ExosuitPartId): PartRecord {
    const record = this.parts.get(partId);
    if (!record) throw new Error(`[PartProgressModel] 알 수 없는 파츠: ${partId}`);
    return record;
  }
}
