/**
 * Step 8 엑소슈트 최초 탑승 원테이크 피날레 컨트롤러 (ExosuitBoardingFinaleController).
 * Step 7 조립 도크 5/5 완료 후 기동 레버를 당기면(ExosuitIgnitionRequested),
 * GameStateManager를 STAGE1_FINALE_BOARDING으로 전환하고 암전/페이드 아웃 없이 단 한 번의 카메라 끊김도 없는
 * 8.5초 1인칭 원테이크 시퀀스를 실행한 뒤 ExosuitBunkerRig(1.8m)로 조작 권한을 반환한다.
 *
 * 타임라인 (0.0s ~ 8.5s):
 *  - 0.0s ~ 0.6s : 기동 레버 70° 체결, 격납고 경광등·5구 LED 점등, 유압 잠금 핀 후퇴, 등판 정렬
 *  - 0.6s ~ 1.8s : 등판 장갑(Dorsal Carapace) ±65° 유압 개방 + 백색 냉각 증기 분출
 *  - 1.8s ~ 3.2s : 열린 등판 안쪽으로 부드러운 전진(CubicInOut) + Yaw 180° 회전(격납고 중앙·에어락 방폭문 정면 응시)
 *  - 3.2s ~ 4.3s : 좌우 장갑·건틀릿 폐쇄 + 곡면 강화 헬멧 바이저 3D 프레임/유리 하강
 *  - 4.3s ~ 5.6s : 0.25s 감광 후 시안(#00E5FF) 스캔라인 웨이브 부팅, 2단계 바이저 HUD 순차 점등, Stage2_MidLowHeavy 오디오 해방
 *  - 5.6s ~ 6.4s : 천장 체인·정비 암 분리 + 벙커 바닥 1.8m 첫 발 착지(110Hz 금속 울림 + -0.045m → 0.0m 착지 반동)
 *  - 6.4s ~ 8.5s : 중형 에어락 방폭문 램프 #00E5FF 전환·셔터 개방·지평선 노출·완료 배너 → BUNKER_FPS + ExosuitBunkerRig 활성
 */
import * as THREE from 'three';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { RigSpawnPose } from '../../Core/Contracts/CommonTypes.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { RigRegistry } from '../../Core/StateMachine/RigRegistry.ts';
import { AudioFrequencyBand, RigStage } from '../../Data/Enums/index.ts';
import type { AudioBandRouter } from '../../Audio/AudioBandRouter.ts';
import type { Step8FinaleAndUpgradeAudio } from '../../Audio/Step8FinaleAndUpgradeAudio.ts';
import type { ExosuitAssemblyDock } from '../Assembly/ExosuitAssemblyDock.ts';
import type { AirlockController } from '../Hangar/HangarStructure.ts';
import type { BenchCameraOverride } from '../Restoration/PartRestorationBench.ts';
import type { ExosuitViewmodel } from '../../Rigs/Exosuit/ExosuitViewmodel.ts';
import type { ExosuitVisorHud } from '../../Rigs/Exosuit/ExosuitVisorHud.ts';

export const FINALE_DURATION_SEC = 8.5;
const AIM_YAW_RAD = 0.785; // 45° — 격납고 중앙 및 좌측 2층 에어락 방폭문 방향
const ENTRY_YAW_RAD = AIM_YAW_RAD - Math.PI; // -135° (+180° 회전하면 정확히 AIM_YAW_RAD)
const FINAL_LAND_OFFSET = new THREE.Vector3(0, 0, -2.25); // 도크(20.0, 반폭 2.1) 바로 앞 벙커 철판 바닥(17.75)

export interface FinaleControllerDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly audioRouter: AudioBandRouter;
  readonly camera: THREE.PerspectiveCamera;
  readonly dock: ExosuitAssemblyDock;
  readonly airlock: AirlockController;
  readonly viewmodel: ExosuitViewmodel;
  readonly visorHud: ExosuitVisorHud;
  readonly audio: () => Step8FinaleAndUpgradeAudio | null;
  readonly beforeStart?: () => void;
  readonly onExosuitLandingRecoil?: (meters: number) => void;
}

export class ExosuitBoardingFinaleController {
  readonly cameraOverride: BenchCameraOverride = {
    active: false,
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    fovDeg: 70,
  };

  private readonly d: FinaleControllerDeps;
  private running = false;
  private completed = false;
  private t = 0;
  private steamClock = 0;

  private readonly startPos = new THREE.Vector3();
  private readonly startQuat = new THREE.Quaternion();
  private startFov = 70;
  private readonly entryPos = new THREE.Vector3();
  private readonly dockEyePos = new THREE.Vector3();
  private readonly landEyePos = new THREE.Vector3();
  private readonly landFootPos = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly entryQuat = new THREE.Quaternion();

  private cueLever = false;
  private cueDorsal = false;
  private cueArmor = false;
  private cueVisor = false;
  private cueBoot = false;
  private cueRelease = false;
  private cueLand = false;
  private cueDoor = false;
  private cueBanner = false;

  private maxFrameCamJump = 0;
  private lastCamPos = new THREE.Vector3();
  private hasLastCamPos = false;
  private minVisorDimSeen = 1;
  private maxLandingRecoilSeen = 0;
  private readonly yawLog: number[] = [];

  constructor(deps: FinaleControllerDeps) {
    this.d = deps;
    deps.bus.subscribe('ExosuitIgnitionRequested', () => {
      this.start();
    });
  }

  get isRunning(): boolean {
    return this.running;
  }

  get isCompleted(): boolean {
    return this.completed;
  }

  get elapsed(): number {
    return this.t;
  }

  get maxCameraJumpMeters(): number {
    return this.maxFrameCamJump;
  }

  get peakLandingRecoilMeters(): number {
    return this.maxLandingRecoilSeen;
  }

  get yawHistory(): readonly number[] {
    return this.yawLog;
  }

  get minBootDim(): number {
    return this.minVisorDimSeen;
  }

  start(): boolean {
    if (this.running || this.completed) return false;
    if (this.d.gsm.current !== GameState.BUNKER_FPS) return false;
    if (!this.d.dock.ignitionUnlocked) return false;

    this.d.beforeStart?.();
    if (!this.d.gsm.requestTransition(GameState.STAGE1_FINALE_BOARDING, 'exosuit boarding finale')) return false;

    this.d.camera.updateMatrixWorld();
    this.d.camera.getWorldPosition(this.startPos);
    this.d.camera.getWorldQuaternion(this.startQuat);
    this.startFov = this.d.camera.fov;

    const dockCenter = this.d.dock.centerWorld(); // (0, 0.28, 20.0)
    // 등판 진입 대기 위치: 도크에서 (-1.15, 0, -1.15) 앞쪽 대각선 → 등판 개방 정면 응시
    this.entryPos.set(dockCenter.x - 1.15, dockCenter.y + 1.8, dockCenter.z - 1.15);
    this.dockEyePos.set(dockCenter.x, dockCenter.y + 1.8, dockCenter.z);
    // 5.6s~6.4s 착지 후 최종 위치: 도크 앞 벙커 철판 바닥 (y = 0, 눈높이 1.8m)
    this.landFootPos.copy(dockCenter).setY(0).add(FINAL_LAND_OFFSET);
    this.landEyePos.set(this.landFootPos.x, this.landFootPos.y + 1.8, this.landFootPos.z);

    this.euler.set(-0.04, ENTRY_YAW_RAD, 0, 'YXZ');
    this.entryQuat.setFromEuler(this.euler);

    this.running = true;
    this.t = 0;
    this.steamClock = 0;
    this.maxFrameCamJump = 0;
    this.lastCamPos.copy(this.startPos);
    this.hasLastCamPos = true;
    this.maxLandingRecoilSeen = 0;
    this.yawLog.length = 0;

    this.cueLever = this.cueDorsal = this.cueArmor = this.cueVisor = false;
    this.cueBoot = this.cueRelease = this.cueLand = this.cueDoor = this.cueBanner = false;

    this.cameraOverride.active = true;
    this.cameraOverride.position.copy(this.startPos);
    this.cameraOverride.quaternion.copy(this.startQuat);
    this.cameraOverride.fovDeg = this.startFov;

    this.d.viewmodel.setArmorCloseProgress(0);
    this.d.viewmodel.setVisorDescentProgress(0);
    this.d.viewmodel.setVisorBootState(0, 0);
    this.d.visorHud.setBootScanProgress(0);
    this.d.visorHud.showCompletionBanner(false);
    this.d.visorHud.setActive(false);

    return true;
  }

  update(dt: number): void {
    if (!this.running) return;
    this.t = Math.min(FINALE_DURATION_SEC, this.t + dt);
    const t = this.t;
    const dock = this.d.dock;
    const vm = this.d.viewmodel;
    const hud = this.d.visorHud;
    const audio = this.d.audio();

    // ── 1) 0.0s ~ 0.6s: 기동 레버 70° 체결 + 등판 정렬 / 0.0s ~ 1.2s 부드러운 카메라 이동 ──
    if (!this.cueLever) {
      this.cueLever = true;
      dock.setFinaleLeverLatched(true, 70);
      dock.attachMountedPartsToCradle();
      audio?.playFinaleLeverLatch();
    }
    if (t <= 0.6) {
      const u = smooth01(t / 0.6);
      // 도크 크래들을 +135° 회전해 등판이 진입 위치(-1.15, -1.15)를 정면으로 마주 보게 정렬
      dock.setCradleYawOffset(u * (Math.PI - AIM_YAW_RAD));
    }
    if (t <= 1.2) {
      const cu = smooth01(t / 1.2);
      this.cameraOverride.position.copy(this.startPos).lerp(this.entryPos, cu);
      this.cameraOverride.quaternion.copy(this.startQuat).slerp(this.entryQuat, cu);
      this.cameraOverride.fovDeg = this.startFov + (72 - this.startFov) * cu;
    }

    // ── 2) 0.6s ~ 1.8s: 등판 장갑 ±65° 유압 개방 + 냉각 증기 ──
    if (t >= 0.6 && !this.cueDorsal) {
      this.cueDorsal = true;
      dock.setCradleYawOffset(Math.PI - AIM_YAW_RAD);
      audio?.playFinaleDorsalOpenAndSteam();
    }
    if (t >= 0.6 && t <= 1.8) {
      const u = smooth01((t - 0.6) / 1.0);
      dock.setDorsalOpenAmount(u);
      this.steamClock += dt;
      if (t <= 1.7 && this.steamClock >= 0.08) {
        this.steamClock = 0;
        dock.emitCoolingSteam(14);
      }
      if (t > 1.2) {
        const breath = smooth01((t - 1.2) / 0.6);
        this.cameraOverride.position.copy(this.entryPos).lerp(this.dockEyePos, breath * 0.08);
        this.cameraOverride.quaternion.copy(this.entryQuat);
        this.cameraOverride.fovDeg = 72;
      }
    }

    // ── 3) 1.8s ~ 3.2s: 등판 안쪽 전진(CubicInOut) + Yaw 180° 회전 ──
    if (t >= 1.8 && t <= 3.2) {
      const u = cubicInOut((t - 1.8) / 1.4);
      const from = this.entryPos.clone().lerp(this.dockEyePos, 0.08);
      this.cameraOverride.position.copy(from).lerp(this.dockEyePos, u);
      // ENTRY_YAW_RAD → AIM_YAW_RAD (정확히 +180° = +π rad 회전)
      const yaw = ENTRY_YAW_RAD + Math.PI * u;
      const pitch = -0.04 + 0.14 * u;
      this.euler.set(pitch, yaw, 0, 'YXZ');
      this.cameraOverride.quaternion.setFromEuler(this.euler);
      this.cameraOverride.fovDeg = 72 - 2 * u;
      this.yawLog.push(yaw);
    }

    // ── 4) 3.2s ~ 4.3s: 장갑 폐쇄 + 강화 헬멧 바이저 하강 ──
    if (t >= 3.2 && !this.cueArmor) {
      this.cueArmor = true;
      audio?.playFinaleArmorClose();
    }
    if (t >= 3.2 && t <= 3.85) {
      const u = smooth01((t - 3.2) / 0.65);
      vm.setArmorCloseProgress(u);
    } else if (t > 3.85) {
      vm.setArmorCloseProgress(1);
    }
    if (t >= 3.65 && !this.cueVisor) {
      this.cueVisor = true;
      audio?.playFinaleVisorDescent();
    }
    if (t >= 3.65 && t <= 4.3) {
      const u = smooth01((t - 3.65) / 0.65);
      vm.setVisorDescentProgress(u);
    } else if (t > 4.3) {
      vm.setVisorDescentProgress(1);
    }

    // ── 5) 4.3s ~ 5.6s: 바이저 부팅 스캔라인 + HUD 순차 점등 + 오디오 대역 해방 ──
    if (t >= 4.3 && !this.cueBoot) {
      this.cueBoot = true;
      this.d.audioRouter.setBand(AudioFrequencyBand.Stage2_MidLowHeavy);
      audio?.playFinaleVisorBootAndServo();
      hud.setActive(true);
    }
    if (t >= 4.3 && t < 4.55) {
      // 0.25s간 반투명 감광 (암전 아님)
      const dim = 0.62 * smooth01((t - 4.3) / 0.25);
      vm.setVisorBootState(dim, 0);
    } else if (t >= 4.55 && t <= 5.6) {
      const scanU = (t - 4.55) / 1.05;
      const dim = 0.62 * (1 - scanU * 0.96);
      vm.setVisorBootState(dim, scanU);
      hud.setBootScanProgress(scanU);
      hud.update(AIM_YAW_RAD, true);
    } else if (t > 5.6) {
      vm.setVisorBootState(0.02, 1);
      hud.setBootScanProgress(1);
    }

    // ── 6) 5.6s ~ 6.4s: 유압 도크 해제 + 1.8m 첫 발 착지 임팩트 ──
    if (t >= 5.6 && !this.cueRelease) {
      this.cueRelease = true;
      audio?.playFinaleDockRelease();
    }
    if (t >= 5.6 && t <= 6.45) {
      const relU = smooth01((t - 5.6) / 0.5);
      dock.setDockHarnessReleased(relU);
      const stepU = smooth01((t - 5.6) / 0.55);
      const basePos = this.dockEyePos.clone().lerp(this.landEyePos, stepU);
      if (t >= 6.12 && !this.cueLand) {
        this.cueLand = true;
        audio?.playFinaleLandingImpact();
      }
      // 착지 반동: -0.045m → 0.0m
      let recoil = 0;
      if (t >= 6.12) {
        const ru = (t - 6.12) / 0.33;
        recoil = -0.045 * Math.sin(Math.PI * Math.min(1, ru));
        this.maxLandingRecoilSeen = Math.min(this.maxLandingRecoilSeen, recoil);
      }
      this.cameraOverride.position.set(basePos.x, basePos.y + recoil, basePos.z);
      const aimU = smooth01((t - 5.6) / 0.8);
      this.euler.set(0.1 + 0.14 * aimU, AIM_YAW_RAD + 0.13 * aimU, 0, 'YXZ');
      this.cameraOverride.quaternion.setFromEuler(this.euler);
      this.cameraOverride.fovDeg = 70;
    }

    // ── 7) 6.4s ~ 8.5s: 인간용 중형 에어락 방폭문 개방 + 완료 배너 ──
    if (t >= 6.4 && !this.cueDoor) {
      this.cueDoor = true;
      this.d.airlock.unlockAndOpen(1.9);
      audio?.playFinaleBlastDoorOpen(1.9);
    }
    if (t >= 6.6 && !this.cueBanner) {
      this.cueBanner = true;
      hud.showCompletionBanner(true);
    }
    if (t > 6.45) {
      this.cameraOverride.position.copy(this.landEyePos);
      this.euler.set(0.24, AIM_YAW_RAD + 0.13, 0, 'YXZ');
      this.cameraOverride.quaternion.setFromEuler(this.euler);
      this.cameraOverride.fovDeg = 70;
      hud.update(AIM_YAW_RAD + 0.13, true);
    }

    if (this.hasLastCamPos) {
      const jump = this.cameraOverride.position.distanceTo(this.lastCamPos);
      if (jump > this.maxFrameCamJump) this.maxFrameCamJump = jump;
    }
    this.lastCamPos.copy(this.cameraOverride.position);
    this.hasLastCamPos = true;

    // ── 8.5s: ExosuitBunkerRig로 끊김 없이 조작 권한 반환 ──
    if (t >= FINALE_DURATION_SEC) {
      this.finish();
    }
  }

  private finish(): void {
    this.running = false;
    this.completed = true;
    this.cameraOverride.active = false;
    this.d.viewmodel.snapEquipped();
    this.d.visorHud.setActive(true);
    this.d.visorHud.setBootScanProgress(1);
    this.d.visorHud.showCompletionBanner(true);
    this.d.onExosuitLandingRecoil?.(0);

    const finalPose: RigSpawnPose = {
      position: { x: this.landFootPos.x, y: this.landFootPos.y, z: this.landFootPos.z },
      yawRad: AIM_YAW_RAD + 0.13,
      pitchRad: 0.24,
    };
    this.d.rigs.activate(RigStage.Stage2_Exosuit, finalPose);
    this.d.gsm.requestTransition(GameState.BUNKER_FPS, 'stage1 finale completed');
  }
}

function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

function cubicInOut(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}
