import type { RigStage } from '../../Data/Enums/index.ts';
import { rigStageName } from '../../Data/Enums/index.ts';
import type { ILogger, RigSpawnPose } from '../Contracts/CommonTypes.ts';
import type { IPlayerRig } from '../Contracts/IPlayerRig.ts';
import type { GameEventBus } from '../Events/EventBus.ts';

/**
 * 기체 플러그인 등록소. 각 단계 기체(드론·엑소슈트·타이탄)는 IPlayerRig를 구현해 register만 하면 되고,
 * 코어 코드는 구체 클래스를 모른다. 활성 기체가 바뀌면 ActiveRigChanged를 발행한다.
 */
export class RigRegistry {
  private readonly rigs = new Map<RigStage, IPlayerRig>();
  private active: IPlayerRig | null = null;
  private readonly bus: GameEventBus;
  private readonly logger: ILogger;

  constructor(bus: GameEventBus, logger: ILogger = console) {
    this.bus = bus;
    this.logger = logger;
  }

  get activeRig(): IPlayerRig | null {
    return this.active;
  }

  register(rig: IPlayerRig): void {
    if (this.rigs.has(rig.stage)) {
      throw new Error(`[RigRegistry] ${rigStageName(rig.stage)} 기체가 이미 등록되어 있습니다.`);
    }
    this.rigs.set(rig.stage, rig);
  }

  unregister(stage: RigStage): void {
    const rig = this.rigs.get(stage);
    if (!rig) return;
    if (this.active === rig) {
      rig.deactivateRig();
      this.active = null;
    }
    this.rigs.delete(stage);
  }

  has(stage: RigStage): boolean {
    return this.rigs.has(stage);
  }

  /** 지정 단계 기체로 교체한다. 등록되지 않은 단계면 false. */
  activate(stage: RigStage, spawnPose: RigSpawnPose): boolean {
    const next = this.rigs.get(stage);
    if (!next) {
      this.logger.warn(`[RigRegistry] 등록되지 않은 기체 활성화 요청: ${rigStageName(stage)}`);
      return false;
    }
    if (this.active && this.active !== next) this.active.deactivateRig();
    next.activateRig(spawnPose);
    this.active = next;
    this.bus.publish('ActiveRigChanged', { stage: next.stage, eyeHeightMeters: next.eyeHeightMeters });
    return true;
  }
}
