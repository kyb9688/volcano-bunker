/**
 * 콘솔 ↔ 드론 시점 전환 컨트롤러.
 *
 * 출격 (콘솔에서 E):
 *  1) 인간 이동 잠금 → GameState DRONE_LINK_TRANSITION (정책: ConsoleZoom, 이동 불가)
 *  2) zoomDurationSec(0.65초): 카메라가 인간 눈에서 모니터 정면(consoleCameraOffset)으로 부드럽게 다가가며 FOV → zoomFovDeg
 *  3) syncStaticDurationSec(0.35초): 인간 비활성화(콜라이더 끔) → 드론을 외부 해치 출격 자세로 활성화,
 *     FPV 피드에 uSyncGlitch 1 → 0 동기화 글리치, 외벽 드론 셔터·바닥 해치 개방(hatchOpenDurationSec), 게이지 ResetToFull
 *  4) DRONE_SORTIE_FPV (드론 조종 시작)
 *
 * 귀환 (SortieReturnController가 BUNKER_FPS로 바꾸기 직전 handoffToBunker 호출):
 *  드론 비활성화 → 회수함 실물 스폰(reconcile) → 인간을 콘솔 앞 1.8m 시점으로 활성화 → 해치 닫힘 → (BUNKER_FPS)
 */
import * as THREE from 'three';
import type { RigSpawnPose } from '../../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { RigRegistry } from '../../Core/StateMachine/RigRegistry.ts';
import type { ConsoleTransitionConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import type { RigStage } from '../../Data/Enums/index.ts';

export type ConsoleLinkPhaseName = 'idle' | 'zoom' | 'sync';

/** 전환 중 카메라를 직접 잡는 덮어쓰기 자세. */
export interface CameraOverride {
  active: boolean;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  fovDeg: number;
}

export interface LinkHatch {
  open(durationSec: number): void;
  close(durationSec: number): void;
}

export interface LinkAudio {
  playConsoleZoom(duration: number): void;
  playSyncStatic(duration: number): void;
  playHatch(open: boolean, duration: number): void;
}

export interface ConsoleLinkOptions {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly config: ConsoleTransitionConfig;
  readonly humanStage: RigStage;
  readonly droneStage: RigStage;
  readonly human: { setMovementEnabled(enabled: boolean): void; readonly isActive: boolean };
  readonly droneSpawn: RigSpawnPose;
  /** 지금 화면 카메라 (줌 시작 자세를 읽는다). */
  readonly camera: THREE.PerspectiveCamera;
  readonly console: {
    zoomPose(outPosition: THREE.Vector3, outLookAt: THREE.Vector3): void;
    standingPose(): RigSpawnPose;
    setLinkAmount(amount: number): void;
  };
  readonly hatch: LinkHatch;
  readonly resetGauge: () => void;
  readonly overrides: { syncGlitch: number };
  /** 귀환물 실물 스폰. */
  readonly spawnRecovered: (kind: 'normal' | 'emergency') => void;
  readonly onLinkStarted?: () => void;
  readonly audio?: () => LinkAudio | null;
}

function smootherstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

export class ConsoleLinkTransitionController {
  readonly cameraOverride: CameraOverride = { active: false, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fovDeg: 70 };

  private readonly o: ConsoleLinkOptions;
  private phaseName: ConsoleLinkPhaseName = 'idle';
  private phaseTime = 0;
  private readonly fromPos = new THREE.Vector3();
  private readonly fromQuat = new THREE.Quaternion();
  private fromFov = 70;
  private readonly toPos = new THREE.Vector3();
  private readonly toQuat = new THREE.Quaternion();
  private readonly lookAt = new THREE.Vector3();
  private readonly lookMatrix = new THREE.Matrix4();
  private linkLog: Array<{ phase: string; atSec: number }> = [];
  private clock = 0;

  constructor(options: ConsoleLinkOptions) {
    this.o = options;
    options.bus.subscribe('GameStateChanged', (e) => {
      if (e.current === GameState.BUNKER_FPS && e.previous !== GameState.BUNKER_FPS) this.publishPhase('bunker');
    });
  }

  get phase(): ConsoleLinkPhaseName {
    return this.phaseName;
  }

  get phaseElapsed(): number {
    return this.phaseTime;
  }

  /** 단계 기록 (검증용: 단계 이름과 시작 시각). */
  get log(): ReadonlyArray<{ phase: string; atSec: number }> {
    return this.linkLog;
  }

  canBegin(): boolean {
    return this.phaseName === 'idle' && this.o.gsm.current === GameState.BUNKER_FPS && this.o.human.isActive;
  }

  /** 콘솔 E: 링크 전환 시작. */
  beginSortie(): boolean {
    if (!this.canBegin()) return false;
    this.o.human.setMovementEnabled(false);
    if (!this.o.gsm.requestTransition(GameState.DRONE_LINK_TRANSITION, 'console link')) return false;
    // 줌 시작 자세 = 지금 카메라 (인간 눈), 목표 = 모니터 정면
    this.o.camera.updateMatrixWorld();
    this.o.camera.getWorldPosition(this.fromPos);
    this.o.camera.getWorldQuaternion(this.fromQuat);
    this.fromFov = this.o.camera.fov;
    this.o.console.zoomPose(this.toPos, this.lookAt);
    this.lookMatrix.lookAt(this.toPos, this.lookAt, new THREE.Vector3(0, 1, 0));
    this.toQuat.setFromRotationMatrix(this.lookMatrix);
    this.cameraOverride.active = true;
    this.applyZoom(0);
    this.enter('zoom');
    this.o.onLinkStarted?.();
    this.o.audio?.()?.playConsoleZoom(this.o.config.zoomDurationSec);
    return true;
  }

  /** 디버그: 줌을 건너뛰고 바로 동기화 단계로. */
  debugInstantSortie(): boolean {
    if (!this.beginSortie()) return false;
    this.phaseTime = this.o.config.zoomDurationSec;
    this.update(0);
    return true;
  }

  /** 매 렌더 프레임 (실제 시간). */
  update(dt: number): void {
    this.clock += dt;
    if (this.phaseName === 'idle') return;
    this.phaseTime += dt;
    const c = this.o.config;
    if (this.phaseName === 'zoom') {
      const u = Math.min(1, this.phaseTime / c.zoomDurationSec);
      this.applyZoom(u);
      this.o.console.setLinkAmount(u);
      if (u >= 1) this.beginSync(this.phaseTime - c.zoomDurationSec);
      return;
    }
    // sync
    const u = Math.min(1, this.phaseTime / c.syncStaticDurationSec);
    this.o.overrides.syncGlitch = 1 - u;
    if (u >= 1) this.finishSync();
  }

  /**
   * 귀환 핸드오프 (SortieReturnController가 BUNKER_FPS 전환 직전에 부른다).
   * 드론 비활성화 → 회수함 실물 스폰 → 인간을 콘솔 앞에 활성화 → 해치 닫힘.
   */
  handoffToBunker(kind: 'normal' | 'emergency'): void {
    this.o.rigs.activeRig?.deactivateRig();
    this.o.spawnRecovered(kind);
    this.o.rigs.activate(this.o.humanStage, this.o.console.standingPose());
    this.o.hatch.close(this.o.config.hatchOpenDurationSec);
    this.o.audio?.()?.playHatch(false, this.o.config.hatchOpenDurationSec);
    this.o.console.setLinkAmount(0);
    this.o.overrides.syncGlitch = 0;
    this.cameraOverride.active = false;
    this.publishPhase('handoffToBunker');
  }

  private beginSync(carry: number): void {
    const c = this.o.config;
    // 카메라는 이제 드론 눈을 따른다 (덮어쓰기 해제)
    this.cameraOverride.active = false;
    this.o.rigs.activate(this.o.droneStage, this.o.droneSpawn);
    this.o.hatch.open(c.hatchOpenDurationSec);
    this.o.resetGauge();
    this.o.overrides.syncGlitch = 1;
    this.enter('sync');
    this.phaseTime = carry;
    this.o.audio?.()?.playSyncStatic(c.syncStaticDurationSec);
    this.o.audio?.()?.playHatch(true, c.hatchOpenDurationSec);
  }

  private finishSync(): void {
    this.o.overrides.syncGlitch = 0;
    this.phaseName = 'idle';
    this.phaseTime = 0;
    this.o.gsm.requestTransition(GameState.DRONE_SORTIE_FPV, 'console link synced');
    this.publishPhase('sortie');
  }

  private applyZoom(u: number): void {
    const e = smootherstep(u);
    this.cameraOverride.position.copy(this.fromPos).lerp(this.toPos, e);
    this.cameraOverride.quaternion.copy(this.fromQuat).slerp(this.toQuat, e);
    this.cameraOverride.fovDeg = this.fromFov + (this.o.config.zoomFovDeg - this.fromFov) * e;
  }

  private enter(phase: Exclude<ConsoleLinkPhaseName, 'idle'>): void {
    this.phaseName = phase;
    this.phaseTime = 0;
    this.publishPhase(phase);
  }

  private publishPhase(phase: 'zoom' | 'sync' | 'sortie' | 'handoffToBunker' | 'bunker'): void {
    this.linkLog.push({ phase, atSec: Number(this.clock.toFixed(4)) });
    if (this.linkLog.length > 32) this.linkLog.shift();
    this.o.bus.publish('ConsoleLinkPhase', { phase });
  }
}
