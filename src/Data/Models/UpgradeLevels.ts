import type { GameEventBus } from '../../Core/Events/EventBus.ts';

/** 업그레이드 항목별 현재 레벨 (모든 항목은 Lv.1에서 시작). 값 계산은 설정 파일의 수식이 맡는다. */
export class UpgradeLevels {
  private readonly levels = new Map<string, number>();

  private readonly bus: GameEventBus;
  private readonly maxLevels: Readonly<Record<string, number | undefined>>;

  constructor(bus: GameEventBus, maxLevels: Readonly<Record<string, number | undefined>> = {}) {
    this.bus = bus;
    this.maxLevels = maxLevels;
  }

  levelOf(upgradeId: string): number {
    return this.levels.get(upgradeId) ?? 1;
  }

  canIncrease(upgradeId: string): boolean {
    const max = this.maxLevels[upgradeId];
    return max === undefined || this.levelOf(upgradeId) < max;
  }

  setLevel(upgradeId: string, level: number): void {
    if (!Number.isInteger(level) || level < 1) throw new RangeError(`레벨은 1 이상의 정수여야 합니다: ${level}`);
    const max = this.maxLevels[upgradeId];
    if (max !== undefined && level > max) throw new RangeError(`${upgradeId}의 최대 레벨(${max})을 넘었습니다: ${level}`);
    if (this.levelOf(upgradeId) === level) return;
    this.levels.set(upgradeId, level);
    this.bus.publish('UpgradeLevelChanged', { upgradeId, newLevel: level });
  }

  increase(upgradeId: string): number {
    if (!this.canIncrease(upgradeId)) return this.levelOf(upgradeId);
    const next = this.levelOf(upgradeId) + 1;
    this.setLevel(upgradeId, next);
    return next;
  }
}
