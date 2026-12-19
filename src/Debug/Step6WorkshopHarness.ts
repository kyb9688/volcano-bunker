/**
 * Step 6 2차 가공 공방 디버그 하네스.
 * 자동 점검용 API: window.__volcano.workshop
 * 디버그 키 (BUNKER_FPS에서만):
 *  5 공방 설비 앞으로 순간이동 (누를 때마다 용광로 → 열추출기 → 화학 정제기 순환)
 *  Y RefineryYield 레벨 +1 (정제 배율 1.0 + 0.15 × (Lv − 1))
 *  I 시험 원석 바구니 회수함 스폰 (슬래그 15 + 흑요석 6 + 마그마 결정 3 + 유황 분진 6)
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ProcessingStationsConfig } from '../Data/Configs/ProcessingStationsConfig.ts';
import { RawMaterialType } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { UpgradeLevels } from '../Data/Models/UpgradeLevels.ts';
import type { WorkshopProcessingAudio } from '../Audio/WorkshopProcessingAudio.ts';
import type { BunkerHangar } from '../Bunker/BunkerHangar.ts';
import type { CarrySlotController } from '../Bunker/Carry/CarrySlotController.ts';
import type { BunkerHud } from '../Bunker/Interaction/BunkerHud.ts';
import type { BaseProcessingStation } from '../Bunker/Processing/BaseProcessingStation.ts';
import type { HumanBunkerRig } from '../Rigs/Human/HumanBunkerRig.ts';
import type { Step5BunkerHarness } from './Step5BunkerHarness.ts';
import { isDebugMode } from './DebugMode.ts';

export interface Step6HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly hangar: BunkerHangar;
  readonly carry: CarrySlotController;
  readonly human: HumanBunkerRig;
  readonly bunker: Step5BunkerHarness;
  readonly upgrades: UpgradeLevels;
  readonly inventory: BunkerInventory;
  readonly bunkerHud: BunkerHud;
  readonly config: ProcessingStationsConfig;
  readonly audio: () => WorkshopProcessingAudio | null;
}

/** 설비 앞 서는 거리 (설비 앞면에서 격납고 중앙 쪽으로, m). */
export const WORKSHOP_STAND_OFFSET = 2.3;
const r3 = (v: number) => Number(v.toFixed(3));

export class Step6WorkshopHarness {
  readonly log: Array<{ t: number; type: string; detail: string }> = [];
  private readonly d: Step6HarnessDeps;
  private gotoIndex = -1;
  private readonly t0 = performance.now();

  constructor(deps: Step6HarnessDeps) {
    this.d = deps;
    const rec = (type: string, detail: string) => {
      this.log.push({ t: r3((performance.now() - this.t0) / 1000), type, detail });
      if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
    };
    deps.bus.subscribe('HopperDeposited', (e) => rec('HopperDeposited', `${e.stationId} ${e.material}×${e.amount} → 대기 ${e.queuedInputCount} (${e.source})`));
    deps.bus.subscribe('HopperRejected', (e) => rec('HopperRejected', `${e.stationId} ${e.material ?? '-'} · ${e.reason}`));
    deps.bus.subscribe('ProcessingBatchCompleted', (e) => rec('ProcessingBatchCompleted', `${e.stationId} ${e.mode} ×${e.outputMultiplier.toFixed(2)} → ${e.wholeItems}개 (정확 ${e.exactOutput.toFixed(3)}, 나머지 ${e.fractionalOutputRemainder.toFixed(3)}) 완성 ${e.readyOutputCount} · ${e.gameState}`));
    deps.bus.subscribe('ProcessingOutputCollected', (e) => rec('ProcessingOutputCollected', `${e.stationId} ${e.currency} +${e.amount} = ${e.newTotal} (${e.via})`));
    deps.bus.subscribe('BunkerInventoryChanged', (e) => rec('BunkerInventoryChanged', `${e.currency} = ${e.newAmount}`));
    deps.bus.subscribe('WorkshopPowerSurge', (e) => rec('WorkshopPowerSurge', `${e.stationId} ×${e.lightMultiplier}`));
    if (isDebugMode()) window.addEventListener('keydown', (e) => this.onKey(e));
    this.installApi();
  }

  update(): void {
    // 이벤트는 구독으로만 기록한다 (폴링 없음)
  }

  get stations(): readonly BaseProcessingStation[] {
    return this.d.hangar.processing.stations;
  }

  /** i번째 설비 앞에 서서 설비를 바라본다. */
  gotoStation(i: number, pitchDeg = -12, offset = WORKSHOP_STAND_OFFSET): boolean {
    const s = this.stations[i];
    if (!s) return false;
    const base = s.frame.base;
    return this.d.bunker.teleport(base.x - offset, base.z, -90, pitchDeg);
  }

  spawnTestCrates(): void {
    const inv = this.d.inventory;
    inv.depositToBin(RawMaterialType.VolcanicSlag, 15);
    inv.depositToBin(RawMaterialType.RawObsidian, 6);
    inv.depositToBin(RawMaterialType.MagmaCrystal, 3);
    inv.depositToBin(RawMaterialType.SulfurDust, 6);
    this.d.hangar.bin.reconcile('normal');
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat || this.d.gsm.current !== GameState.BUNKER_FPS) return;
    switch (e.code) {
      case 'Digit5': {
        this.gotoIndex = (this.gotoIndex + 1) % this.stations.length;
        this.gotoStation(this.gotoIndex);
        this.notice(`공방: ${this.stations[this.gotoIndex].config.displayName}`);
        break;
      }
      case 'KeyY': {
        const lv = this.d.upgrades.increase('RefineryYield');
        this.notice(`RefineryYield Lv.${lv} — 정제 배율 ×${this.d.hangar.processing.outputMultiplier.toFixed(2)} (다음 프레임 반영)`);
        break;
      }
      case 'KeyI':
        this.spawnTestCrates();
        this.notice('시험 원석: 슬래그 15 · 흑요석 6 · 마그마 결정 3 · 유황 분진 6');
        break;
      default:
    }
  }

  private notice(text: string): void {
    this.d.bus.publish('BunkerNotice', { text, tone: 'info' });
  }

  private snapshot(s: BaseProcessingStation): Record<string, unknown> {
    const tray = s.outputTray;
    const hop = s.hopperIntake;
    return {
      id: s.stationId,
      state: s.cycleState,
      queued: s.queuedInputCount,
      inProcess: s.inProcessCount,
      ready: s.readyOutputCount,
      produced: s.totalProduced,
      remainder: r3(s.fractionalOutputRemainder),
      spectacleT: r3(s.spectacleElapsed),
      multiplier: r3(s.lastOutputMultiplier),
      tray: { visible: tray.visibleItemCount, resting: tray.restingItemCount, hologram: tray.hologramText, landed: tray.landedCount },
      hopper: { dumping: hop.isDumping, rejectFlash: hop.rejectFlashActive, rim: hop.rimEmissiveHex, rejects: hop.rejects, deposits: hop.deposits, grains: hop.fallingGrains },
      readout: s.readoutText,
      flangeRing: s.flangeRingHex,
      connected: s.isConnected,
      ejecting: s.ejecting,
      batches: s.batchLog.map((b) => `${b.mode}:${b.wholeItems}@${b.gameState}`),
    };
  }

  private installApi(): void {
    const d = this.d;
    const P = d.hangar.processing;
    const api = {
      stations: () => this.stations.map((s) => this.snapshot(s)),
      station: (id: string) => this.snapshot(P.station(id)),
      fx: () => ({
        furnace: { leverDeg: r3(P.furnace.leverPullDeg), molten: P.furnace.moltenGlow, sparks: P.furnace.sparkCount, steam: P.furnace.steamCount, pour: P.furnace.pourVisible },
        thermal: {
          buttonDepth: r3(P.thermal.buttonDepth),
          plateY: r3(P.thermal.pressPlateY),
          core: r3(P.thermal.coreScale),
          pulseFront: r3(P.thermal.conduitPulseFront),
          pulseGain: r3(P.thermal.conduitPulseGain),
          conduitMeters: r3(P.thermal.conduitLengthMeters),
          surge: r3(d.hangar.workLightSurge),
        },
        chemical: { nozzleDeg: r3(P.chemical.nozzleDeg), level: r3(P.chemical.liquidLevel), hex: P.chemical.liquidHex, clarity: r3(P.chemical.liquidClarity), bubbles: P.chemical.bubbleCount },
      }),
      goto: (i: number, pitchDeg?: number, offset?: number) => this.gotoStation(i, pitchDeg, offset),
      /** 설비 로컬 점을 월드로 (시선 맞추기용). */
      worldOf: (id: string, local: [number, number, number]) => {
        const w = P.station(id).frame.toWorld(local);
        return { x: r3(w.x), y: r3(w.y), z: r3(w.z) };
      },
      lookAtStationLocal: (id: string, local: [number, number, number]) => {
        const w = P.station(id).frame.toWorld(local);
        const eye = new THREE.Vector3();
        d.human.getCameraAnchor().node.getWorldPosition(eye);
        const v = w.sub(eye);
        d.human.setLook(Math.atan2(-v.x, -v.z), Math.atan2(v.y, Math.hypot(v.x, v.z)));
        return true;
      },
      deposit: (id: string, type: RawMaterialType, n: number) => P.station(id).depositRawMaterials(type, n),
      trigger: (id: string) => P.station(id).triggerPhysicalCycle(),
      collect: (id: string) => P.station(id).collectReadyOutput(),
      attachFeed: (id: string) => {
        const s = P.station(id);
        s.setAutomationUnlocked(true);
        return s.tryAttachAutomationFeed(`${id}_DebugFeed`);
      },
      pushFeed: (id: string, type: RawMaterialType, n: number) => P.station(id).pushAutomatedInput(type, n),
      spawnCrates: () => this.spawnTestCrates(),
      /** 회수함에서 해당 원석 바구니를 바로 든다 (호퍼 투입 시연용). */
      pickCrate: (type: RawMaterialType) => {
        const crate = d.hangar.bin.allCrates.find((c) => c.material === type && !c.isDisposed && c.units > 0);
        return crate ? d.carry.pickUp(crate) : false;
      },
      holding: () => d.carry.heldItem?.carryKind ?? null,
      setYield: (lv: number) => d.upgrades.setLevel('RefineryYield', lv),
      yieldLevel: () => d.upgrades.levelOf('RefineryYield'),
      multiplier: () => P.outputMultiplier,
      currency: () => d.inventory.currencySnapshot(),
      wallet: () => d.bunkerHud.walletText,
      audioReady: () => d.audio() !== null,
      log: (type?: string) => (type ? this.log.filter((e) => e.type === type) : this.log.slice(-40)),
      clearLog: () => void this.log.splice(0),
    };
    const w = window as unknown as { __volcano?: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), workshop: api };
  }
}
