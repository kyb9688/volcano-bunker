/**
 * Step 3 브라우저 디버그 하네스 (개발 빌드 전용).
 * 단축키 — 1/2/3: ChiselPower Lv.1/4/7 (Tier 1/2/3) · P: Power +1 · O: AttackSpeed +1
 *          F: 적재함 가득 · R: 모든 노드 복구 · V: 조준 시험 위치(1.8m 앞 기포, Pitch 0°) · B: Tier 3 전이 시험 위치
 * 자동 점검용 API: window.__volcano.harvest
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { RawMaterialType } from '../Data/Enums/index.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { UpgradeLevels } from '../Data/Models/UpgradeLevels.ts';
import type { ChiselTier } from '../Harvest/Chisel/PneumaticChiselTool.ts';
import type { Stage1HarvestKit } from '../Harvest/Stage1HarvestKit.ts';
import type { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import type { FpvHud } from '../Rigs/Drone/Fpv/FpvHud.ts';
import { probeStage1Spectrum } from './AudioSpectrumProbe.ts';
import { AIM_TEST_DRONE_POSITION, SPLASH_TEST_DRONE_POSITION } from './Step3NodeField.ts';
import { isDebugMode } from './DebugMode.ts';

export interface Step3HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly drone: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly cargo: CargoHold;
  readonly upgrades: UpgradeLevels;
  readonly hud: FpvHud;
  readonly chisel: ChiselHarvestConfig;
}

const TIER_POWER_LEVELS: Record<ChiselTier, number> = { 1: 1, 2: 4, 3: 7 };
const MAX_DEBUG_LEVEL = 10;

export class Step3HarvestHarness {
  private readonly d: Step3HarnessDeps;
  private readonly toast: HTMLDivElement;
  private readonly strikeLog: Array<{ t: number; arm: string; tier: number; target: string | null }> = [];
  private readonly hitstopLog: Array<{ t: number; duration: number; frameSimDt: number[] }> = [];
  private readonly cargoFullLog: Array<{ t: number; stranded: number }> = [];
  private frameSimDts: number[] = [];

  constructor(deps: Step3HarnessDeps) {
    this.d = deps;
    this.toast = document.createElement('div');
    Object.assign(this.toast.style, {
      position: 'fixed', top: '64px', right: '18px', padding: '4px 8px', zIndex: '6', pointerEvents: 'none',
      color: '#F0F8FF', background: 'rgba(43,47,54,0.7)', font: '11px/1.4 Consolas, monospace', opacity: '0', transition: 'opacity 0.4s',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(this.toast);
    if (isDebugMode()) window.addEventListener('keydown', (e) => this.onKey(e));
    const tool = deps.kit.tool;
    tool.onStrikeExecuted.subscribe((c) => {
      this.strikeLog.push({ t: performance.now(), arm: c.armSide, tier: c.toolTier, target: c.targetNodeId });
      if (this.strikeLog.length > 200) this.strikeLog.shift();
    });
    tool.onNodeShattered.subscribe(() => {
      this.hitstopLog.push({ t: performance.now(), duration: deps.kit.hitStop.lastDurationSec, frameSimDt: [] });
    });
    deps.bus.subscribe('CargoFull', (e) => this.cargoFullLog.push({ t: performance.now(), stranded: e.strandedWeight }));
    this.installApi();
  }

  /** 1/2/3 키 → ChiselPower 레벨 (Step2 하네스에서 넘겨받음). */
  setTier(tier: ChiselTier): void {
    this.d.upgrades.setLevel('ChiselPower', TIER_POWER_LEVELS[tier]);
    this.show(`치즐 Power Lv.${TIER_POWER_LEVELS[tier]} → Tier ${this.d.kit.tool.currentTier}`);
  }

  /** 매 렌더 프레임: 히트스톱 프레임 기록. */
  recordFrame(realDt: number, simDt: number): void {
    this.frameSimDts.push(simDt);
    if (this.frameSimDts.length > 8) this.frameSimDts.shift();
    const last = this.hitstopLog.at(-1);
    if (last && last.frameSimDt.length < 4) last.frameSimDt.push(Number((realDt - simDt).toFixed(5)));
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    const { upgrades, kit, cargo } = this.d;
    switch (e.code) {
      case 'KeyP': {
        const next = upgrades.levelOf('ChiselPower') >= MAX_DEBUG_LEVEL ? 1 : upgrades.levelOf('ChiselPower') + 1;
        upgrades.setLevel('ChiselPower', next);
        this.show(`치즐 Power Lv.${next} → Tier ${kit.tool.currentTier} · 피해 ${kit.tool.stats.damage.toFixed(1)}`);
        break;
      }
      case 'KeyO': {
        const next = upgrades.levelOf('ChiselAttackSpeed') >= MAX_DEBUG_LEVEL ? 1 : upgrades.levelOf('ChiselAttackSpeed') + 1;
        upgrades.setLevel('ChiselAttackSpeed', next);
        this.show(`치즐 Speed Lv.${next} · 초당 ${kit.tool.stats.hitsPerSec.toFixed(2)}타`);
        break;
      }
      case 'KeyF':
        cargo.tryAddRaw(RawMaterialType.VolcanicSlag, cargo.maxCapacity - cargo.currentLoad);
        this.show('적재함 가득');
        break;
      case 'KeyR':
        kit.reset();
        this.show('노드 전부 복구');
        break;
      case 'KeyV':
        this.teleport(AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
        this.show('조준 시험: 1.8m 앞 0.45m 기포, Pitch 0°');
        break;
      case 'KeyB':
        this.teleport(SPLASH_TEST_DRONE_POSITION.x, SPLASH_TEST_DRONE_POSITION.z, 0, 0);
        this.show('Tier 3 전이 시험: 1.15m 간격 기포 3개');
        break;
    }
  }

  private teleport(x: number, z: number, yawDeg: number, pitchDeg: number): void {
    const { drone, gsm } = this.d;
    drone.activateRig({ position: { x, y: 0, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
    drone.setMovementEnabled(gsm.current === GameState.DRONE_SORTIE_FPV);
  }

  private show(text: string): void {
    this.toast.textContent = `[DEBUG] ${text}`;
    this.toast.style.opacity = '1';
    window.clearTimeout(Number(this.toast.dataset.timer));
    this.toast.dataset.timer = String(window.setTimeout(() => (this.toast.style.opacity = '0'), 1600));
  }

  private installApi(): void {
    const { kit, cargo, upgrades, hud, chisel } = this.d;
    const nodeInfo = (id: string) => {
      const n = kit.field.get(id);
      if (!n) return null;
      return {
        id: n.nodeId, type: n.type.nodeTypeId, durability: n.currentDurability, max: n.maxDurability, stage: n.crackStage,
        shattered: n.isShattered, colliderEnabled: n.collider.isEnabled(), floorRevealed: n.isFloorRevealed, targeted: n.isTargeted,
        visual: n.visualState, position: n.basePosition.toArray(),
      };
    };
    const api = {
      target: () => {
        const t = kit.tool.currentTarget;
        return t ? { nodeId: t.node.nodeId, mode: t.mode, distance: t.distance, point: t.point.toArray(), score: t.score, reticle: hud.reticleTarget } : { nodeId: null, reticle: hud.reticleTarget };
      },
      candidates: () => kit.targeter.lastCandidates,
      node: nodeInfo,
      nodes: () => kit.field.all.map((n) => nodeInfo(n.nodeId)),
      tool: () => ({ tier: kit.tool.currentTier, ...kit.tool.stats }),
      setPower: (lv: number) => upgrades.setLevel('ChiselPower', lv),
      setSpeed: (lv: number) => upgrades.setLevel('ChiselAttackSpeed', lv),
      strike: () => kit.tool.triggerPrimaryStrike(),
      hold: (on: boolean) => kit.tool.setTriggerHeld(on),
      shards: () => ({ active: kit.shards.activeCount, lastBurst: kit.shards.lastBurstCount, positions: kit.shards.activePositions().map((p) => p.toArray()) }),
      ores: () => ({ active: kit.ores.activeCount, pop: kit.ores.countInState('pop'), magnet: kit.ores.countInState('magnet'), stranded: kit.ores.countInState('stranded'), items: kit.ores.snapshot(), alerts: kit.ores.cargoFullAlertCount }),
      hitstop: () => ({ count: kit.hitStop.count, last: kit.hitStop.lastDurationSec, log: this.hitstopLog.slice(-5), recentSimDt: this.frameSimDts.slice() }),
      strikes: () => this.strikeLog.slice(-20),
      cargoFull: () => this.cargoFullLog.slice(-5),
      cargo: () => ({ load: cargo.currentLoad, max: cargo.maxCapacity }),
      fillCargo: () => cargo.tryAddRaw(RawMaterialType.VolcanicSlag, cargo.maxCapacity - cargo.currentLoad),
      reset: () => kit.reset(),
      gotoAimTest: () => this.teleport(AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0),
      gotoSplash: () => this.teleport(SPLASH_TEST_DRONE_POSITION.x, SPLASH_TEST_DRONE_POSITION.z, 0, 0),
      punch: () => this.d.drone.cameraRig.impactPunch,
      vfx: () => ({ rings: kit.vfx.activeRingCount }),
      audioSpectrum: () => probeStage1Spectrum(chisel.audio),
    };
    const w = window as unknown as { __volcano: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), harvest: api };
  }
}
