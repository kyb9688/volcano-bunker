/**
 * Step 8 업그레이드 단말기 + 엑소슈트 최초 탑승 피날레 디버그/자동화 하네스.
 * window.__volcano.upgrades / window.__volcano.finale API를 제공한다.
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState, ProcessedCurrencyType, RigStage } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { UpgradeManager } from '../Data/Models/UpgradeManager.ts';
import type { AudioBandRouter } from '../Audio/AudioBandRouter.ts';
import type { BunkerHangar } from '../Bunker/BunkerHangar.ts';
import type { ExosuitBoardingFinaleController } from '../Bunker/Finale/ExosuitBoardingFinaleController.ts';
import type { Stage1HarvestKit } from '../Harvest/Stage1HarvestKit.ts';
import type { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import type { DroneViewmodel } from '../Rigs/Drone/DroneViewmodel.ts';
import type { ExosuitBunkerRig } from '../Rigs/Exosuit/ExosuitBunkerRig.ts';
import type { ExosuitViewmodel } from '../Rigs/Exosuit/ExosuitViewmodel.ts';
import type { ExosuitVisorHud } from '../Rigs/Exosuit/ExosuitVisorHud.ts';
import type { HumanBunkerRig } from '../Rigs/Human/HumanBunkerRig.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';

export interface Step8HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly audioRouter: AudioBandRouter;
  readonly upgradeManager: UpgradeManager;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly hangar: BunkerHangar;
  readonly human: HumanBunkerRig;
  readonly exosuit: ExosuitBunkerRig;
  readonly drone: DroneRig;
  readonly droneViewmodel: DroneViewmodel;
  readonly harvest: Stage1HarvestKit;
  readonly expedition: ExteriorExpedition;
  readonly exosuitViewmodel: ExosuitViewmodel;
  readonly visorHud: ExosuitVisorHud;
  readonly finale: ExosuitBoardingFinaleController;
  readonly camera: THREE.PerspectiveCamera;
}

const r3 = (v: number) => Number(v.toFixed(3));

export class Step8FinaleHarness {
  scriptedExosuitMove: { forward: number; right: number; sprint: boolean } | null = null;
  private readonly d: Step8HarnessDeps;

  constructor(deps: Step8HarnessDeps) {
    this.d = deps;
    this.installApi();
  }

  private installApi(): void {
    const d = this.d;
    const term = d.hangar.upgradeTerminal;
    const dock = d.hangar.dock;
    const airlock = d.hangar.structure.airlockController;

    const upgradesApi = {
      grant: (alloy = 20, cell = 20, coolant = 10) => {
        if (alloy > 0) d.inventory.addCurrency(ProcessedCurrencyType.RebuildAlloy, alloy);
        if (cell > 0) d.inventory.addCurrency(ProcessedCurrencyType.ThermalCell, cell);
        if (coolant > 0) d.inventory.addCurrency(ProcessedCurrencyType.CoolantCartridge, coolant);
        return d.inventory.currencySnapshot();
      },
      wallet: () => d.inventory.currencySnapshot(),
      list: () =>
        d.upgradeManager.snapshotAll().map((s) => ({
          id: s.upgradeId,
          name: s.displayName,
          level: s.level,
          maxLevel: s.maxLevel,
          current: r3(s.currentValue),
          next: s.nextValue === null ? null : r3(s.nextValue),
          costs: s.costs,
          affordable: s.affordable,
        })),
      goto: () => {
        if (d.gsm.current !== GameState.BUNKER_FPS) return false;
        const stage = d.rigs.activeRig?.stage === RigStage.Stage2_Exosuit ? d.exosuit.stage : d.human.stage;
        return d.rigs.activate(stage, term.standingPose());
      },
      focus: () => term.enterFocus(),
      exit: () => term.exitFocus(),
      snapExit: () => term.snapExit(),
      isFocused: () => term.isFocused,
      pulseIntensity: () => r3(term.pulseIntensity),
      screenSummary: () => term.screenSummaryText,
      buy: (upgradeId: string) => term.purchaseUpgrade(upgradeId),
      buyIndex: (index: number) => term.purchaseIndex(index),
      stats: () => ({
        chiselPowerLv: d.upgradeManager.levelOf('ChiselPower'),
        chiselDamage: r3(d.harvest.tool.stats.damage),
        chiselHitsPerSec: r3(d.harvest.tool.stats.hitsPerSec),
        chiselTier: d.harvest.tool.currentTier,
        viewmodelTier: d.droneViewmodel.currentTier,
        maxGauge: r3(d.expedition.gauge.maxGauge),
        coolingResist: r3(d.upgradeManager.evaluateEffectAt('ThermalCooling')),
        cargoMax: d.harvest.ores ? d.upgradeManager.evaluateEffectAt('CargoCapacity') : null,
        droneSpeed: r3(d.drone.effectiveMoveSpeed),
        scanRadius: r3(d.upgradeManager.evaluateEffectAt('PartScannerRange')),
        refineryMultiplier: r3(d.hangar.processing.outputMultiplier),
      }),
    };

    const finaleApi = {
      /** 테스트용: 5종 파츠를 도크 장착 완료(5/5) 상태로 맞춰 기동 레버를 즉시 해금한다. */
      unlockLeverForTest: () => {
        for (const id of ALL_EXOSUIT_PARTS) {
          const st = d.parts.stateOf(id);
          if (st === PartLifecycleState.BuriedInField) d.parts.transition(id, PartLifecycleState.InDroneCargo);
          if (d.parts.stateOf(id) === PartLifecycleState.InDroneCargo) d.parts.transition(id, PartLifecycleState.InBunkerRecoveryBin);
          if (d.parts.stateOf(id) === PartLifecycleState.InBunkerRecoveryBin) d.parts.transition(id, PartLifecycleState.ClampedOnBench);
          if (d.parts.stateOf(id) === PartLifecycleState.ClampedOnBench) d.parts.transition(id, PartLifecycleState.Stripped);
          if (d.parts.stateOf(id) === PartLifecycleState.Stripped) d.parts.transition(id, PartLifecycleState.PowerTested);
          if (d.parts.stateOf(id) === PartLifecycleState.PowerTested) d.parts.transition(id, PartLifecycleState.MountedOnDock);
        }
        // ExosuitAssemblyDock 완료 타이머 즉시 완료 처리
        d.bus.publish('ExosuitDockCompleted', { mountedCount: 5 });
        return d.parts.isAllMounted();
      },
      start: () => {
        if (!dock.ignitionUnlocked) {
          d.bus.publish('ExosuitIgnitionRequested', { mountedCount: 5 });
          return true;
        }
        d.bus.publish('ExosuitIgnitionRequested', { mountedCount: dock.mountedCount() });
        return true;
      },
      gotoLever: () => {
        const lw = dock.leverWorld();
        const ok = d.rigs.activate(d.human.stage, {
          position: { x: lw.x, y: d.hangar.origin.y, z: lw.z - 1.1 },
          yawRad: Math.PI,
          pitchRad: THREE.MathUtils.degToRad(-32),
        });
        if (ok) {
          const eye = new THREE.Vector3();
          d.human.eyeNode.getWorldPosition(eye);
          const v = lw.clone().sub(eye);
          d.human.setLook(Math.atan2(-v.x, -v.z), Math.atan2(v.y, Math.hypot(v.x, v.z)));
        }
        return ok;
      },
      gotoAirlockThreshold: (outside = false) => {
        if (!d.exosuit.isActive) return false;
        const dw = airlock.doorwayWorld;
        d.rigs.activate(d.exosuit.stage, {
          position: { x: outside ? dw.x - 4.2 : dw.x + 1.6, y: dw.y, z: dw.z },
          yawRad: Math.PI / 2, // -X(외부) 바라봄
          pitchRad: 0,
        });
        return true;
      },
      setExosuitMove: (forward: number, right = 0, sprint = false) => {
        this.scriptedExosuitMove = forward === 0 && right === 0 ? null : { forward, right, sprint };
      },
      state: () => {
        const activeRig = d.rigs.activeRig;
        const eye = new THREE.Vector3();
        activeRig?.getCameraAnchor().node.getWorldPosition(eye);
        const pos = d.exosuit.isActive ? d.exosuit.interpolatedPosition : d.human.interpolatedPosition;
        return {
          gameState: d.gsm.current,
          activeRig: activeRig?.stage ?? null,
          exosuitActive: d.exosuit.isActive,
          exosuitMovement: d.exosuit.isMovementEnabled,
          exosuitEyeAboveGround: d.exosuit.isActive ? r3(eye.y - d.exosuit.smoothedGroundHeight) : null,
          exosuitLocal: d.exosuit.isActive ? [r3(pos.x - d.hangar.origin.x), r3(d.exosuit.groundHeight - d.hangar.origin.y), r3(pos.z - d.hangar.origin.z)] : null,
          exosuitSpeed: r3(d.exosuit.horizontalSpeed),
          exosuitBobFreqHz: d.exosuit.footstepBobFreqHz,
          insideBunker: d.hangar.containsWorldPoint(pos),
          audioBand: d.audioRouter.currentBand,
          finaleRunning: d.finale.isRunning,
          finaleCompleted: d.finale.isCompleted,
          finaleElapsed: r3(d.finale.elapsed),
          maxCameraJump: r3(d.finale.maxCameraJumpMeters),
          peakLandingRecoil: r3(d.finale.peakLandingRecoilMeters),
          dorsalOpenDeg: r3(dock.dorsalOpenDeg),
          leverLatched: dock.finaleLeverLatched,
          steamCount: dock.steamCount,
          airlockUnlocked: airlock.isUnlocked,
          airlockOpen: r3(airlock.openAmount),
          airlockLedHex: airlock.lockLedHex,
          airlockColliderEnabled: airlock.colliderEnabled,
          visorVisible: d.visorHud.isVisible,
          visorBootRatio: r3(d.visorHud.bootedRatio),
          visorElements: d.visorHud.visibleElements,
          visorBannerVisible: d.visorHud.bannerVisible,
          visorBannerText: d.visorHud.bannerText,
          visorEnvMode: d.visorHud.environmentMode,
          viewmodelArmor: r3(d.exosuitViewmodel.armorCloseProgress),
          viewmodelVisor: r3(d.exosuitViewmodel.visorDescentProgress),
          viewmodelScan: r3(d.exosuitViewmodel.visorScanWave),
        };
      },
    };

    const w = window as unknown as { __volcano?: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), upgrades: upgradesApi, finale: finaleApi };
  }
}
