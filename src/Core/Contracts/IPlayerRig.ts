import type { RigStage } from '../../Data/Enums/index.ts';
import type { CameraAnchor, RigSpawnPose } from './CommonTypes.ts';

/** 기체·시점 교체 추상화. 벙커 인간(1.8m), 드론(0.8m), 엑소슈트(1.8m), 타이탄(4.0m)이 구현한다. */
export interface IPlayerRig {
  readonly stage: RigStage;
  readonly eyeHeightMeters: number;
  readonly isActive: boolean;

  activateRig(spawnPose: RigSpawnPose): void;
  deactivateRig(): void;
  setMovementEnabled(enabled: boolean): void;
  getCameraAnchor(): CameraAnchor;
}
