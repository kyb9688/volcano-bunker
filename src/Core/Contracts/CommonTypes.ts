import type { Object3D } from 'three';

/** 엔진 독립 3D 벡터 형태. three.Vector3도 그대로 넘길 수 있다. */
export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** 기체 활성화 위치 (Unity의 Transform spawnPose에 해당). */
export interface RigSpawnPose {
  readonly position: Vec3Like;
  /** 수평 회전(라디안). */
  readonly yawRad: number;
  /** 상하 시선(라디안). 생략하면 수평. */
  readonly pitchRad?: number;
}

/** 기체가 카메라에 제공하는 기준점. 카메라 리그는 이 노드를 따라간다. */
export interface CameraAnchor {
  readonly node: Object3D;
  readonly eyeHeightMeters: number;
  readonly fovDeg: number;
}

/** 로그 출력 계약. 기본은 console, 테스트에서는 수집용 로거로 바꿔 끼운다. */
export interface ILogger {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}
