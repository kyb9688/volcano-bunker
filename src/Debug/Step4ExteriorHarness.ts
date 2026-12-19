/**
 * Step 4 외부 화산 디버그 하네스 (개발 빌드 전용).
 * 단축키 — 0: 게이지 0 (긴급 강제 회수) · 9: 게이지 15% · K: 냉각제 카트리지 +3
 *          L: 시험 화물 (화산 슬래그 10 + 유압 다리 파츠) · Z: 다음 구역 입구로 이동 · N: 다음 파츠 단서 앞으로 이동
 *          M: 해치 앞 4m로 이동 (정상 귀환 시험)
 * 게임 조작 — Q/우클릭: 파츠 스캐너 · C: 냉각제 사용
 * 자동 점검용 API: window.__volcano.exterior
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { PartLifecycleState, ProcessedCurrencyType, RawMaterialType } from '../Data/Enums/index.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { Stage1HarvestKit } from '../Harvest/Stage1HarvestKit.ts';
import type { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import type { ExteriorHudLayer } from '../Rigs/Drone/Fpv/ExteriorHudLayer.ts';
import type { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';
import { isDebugMode } from './DebugMode.ts';

export interface Step4HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly drone: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly expedition: ExteriorExpedition;
  readonly zonesConfig: ExteriorZonesConfig;
  readonly partsConfig: ExosuitPartsConfig;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly effects: FpvEffectState;
  readonly exteriorHud: ExteriorHudLayer;
  readonly camera: THREE.PerspectiveCamera;
  readonly startSortie: () => void;
}

export class Step4ExteriorHarness {
  private readonly d: Step4HarnessDeps;
  private readonly toast: HTMLDivElement;
  private zoneCursor = -1;
  private partCursor = -1;
  private readonly sortieLog: string[] = [];

  constructor(deps: Step4HarnessDeps) {
    this.d = deps;
    this.toast = document.createElement('div');
    Object.assign(this.toast.style, {
      position: 'fixed', top: '64px', right: '18px', padding: '4px 8px', zIndex: '6', pointerEvents: 'none',
      color: '#F0F8FF', background: 'rgba(43,47,54,0.6)', font: '11px/1.4 Consolas, monospace', opacity: '0', transition: 'opacity 0.4s',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(this.toast);
    if (isDebugMode()) window.addEventListener('keydown', (e) => this.onKey(e));
    deps.bus.subscribe('SortieReturn', (e) => this.sortieLog.push(`${e.kind}:${e.phase}`));
    this.installApi();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    const d = this.d;
    switch (e.code) {
      case 'Digit0':
        d.expedition.gauge.debugSetGauge(0);
        this.flash('게이지 0 → 긴급 강제 회수');
        break;
      case 'Digit9':
        d.expedition.gauge.debugSetGauge(d.expedition.gauge.maxGauge * 0.15);
        this.flash('게이지 15%');
        break;
      case 'KeyK':
        d.inventory.addCurrency(ProcessedCurrencyType.CoolantCartridge, 3);
        this.flash(`냉각제 +3 (보유 ${d.inventory.currency(ProcessedCurrencyType.CoolantCartridge)})`);
        break;
      case 'KeyL':
        this.loadTestCargo(10, 'Legs');
        this.flash('시험 화물: 슬래그 10 + 유압 다리');
        break;
      case 'KeyZ': {
        const zones = d.zonesConfig.zones;
        this.zoneCursor = (this.zoneCursor + 1) % zones.length;
        const z = zones[this.zoneCursor];
        this.teleport(0, -(z.zRangeMeters[0] + 1.5), 0);
        this.flash(`${z.zoneId} 입구`);
        break;
      }
      case 'KeyN': {
        const parts = d.partsConfig.parts;
        this.partCursor = (this.partCursor + 1) % parts.length;
        const p = parts[this.partCursor];
        this.gotoPart(p.partId, 6);
        this.flash(`${p.displayName} 단서 앞 6m`);
        break;
      }
      case 'KeyM':
        this.teleport(0, -4, 0);
        this.flash('해치 앞 4m');
        break;
      default:
        return;
    }
  }

  private flash(text: string): void {
    this.toast.textContent = `[DEBUG] ${text}`;
    this.toast.style.opacity = '1';
    window.clearTimeout(Number(this.toast.dataset.timer));
    this.toast.dataset.timer = String(window.setTimeout(() => (this.toast.style.opacity = '0'), 1400));
  }

  /** 드론을 (x, z)로 옮긴다. yawDeg 0 = −Z(북쪽, 개척 방향). */
  teleport(x: number, z: number, yawDeg: number, pitchDeg = 0): void {
    const d = this.d;
    d.drone.activateRig({ position: { x, y: d.expedition.world.groundHeightAt(x, z), z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
    d.drone.setMovementEnabled(d.gsm.current === GameState.DRONE_SORTIE_FPV);
  }

  /** 파츠 노드를 distance m 앞(+Z 쪽, 벙커 방향)에서 바라보는 자리로. */
  gotoPart(partId: ExosuitPartId, distance: number): void {
    const node = this.d.expedition.partField.nodeFor(partId);
    const { x, z } = node.basePosition;
    this.teleport(x, z + distance, 0, -6);
  }

  /** 화물에 원자재 n개 + 파츠 하나를 바로 싣는다 (파츠는 InDroneCargo로, 노드는 파쇄 상태로). */
  loadTestCargo(rawCount: number, partId: ExosuitPartId | null): void {
    const d = this.d;
    d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, rawCount, 1);
    if (partId && d.parts.stateOf(partId) === PartLifecycleState.BuriedInField) {
      d.cargo.tryAddPart(partId);
      d.parts.transition(partId, PartLifecycleState.InDroneCargo);
      d.expedition.partField.nodeFor(partId).retire();
    }
  }

  private installApi(): void {
    const d = this.d;
    const ex = d.expedition;
    const api = {
      startSortie: () => d.startSortie(),
      state: () => d.gsm.current,
      teleport: (x: number, z: number, yawDeg = 0, pitchDeg = 0) => this.teleport(x, z, yawDeg, pitchDeg),
      gotoPart: (partId: ExosuitPartId, distance = 6) => this.gotoPart(partId, distance),
      dronePos: () => d.drone.interpolatedPosition.clone(),
      zone: () => ex.zones.current.zoneId,
      gauge: () => ({
        current: ex.gauge.currentGauge,
        max: ex.gauge.maxGauge,
        ratio: ex.gauge.normalizedRatio,
        heat: ex.gauge.currentHeatLoad,
        warning: ex.gauge.isWarningState,
        depleted: ex.gauge.isDepleted,
        drain: ex.gauge.lastDrain,
      }),
      setGauge: (ratio: number) => ex.gauge.debugSetGauge(ex.gauge.maxGauge * ratio),
      effects: () => ({ heat: d.effects.heat, pulse: d.effects.pulse, warning: d.effects.isWarning, ...d.effects.overrides }),
      addCoolant: (n = 3) => d.inventory.addCurrency(ProcessedCurrencyType.CoolantCartridge, n),
      coolant: () => ex.director.useCoolant(),
      coolantCount: () => d.inventory.currency(ProcessedCurrencyType.CoolantCartridge),
      scan: () => ex.director.scan(d.drone.interpolatedPosition),
      pings: () => ex.scanner.visiblePings().map((p) => ({ nodeId: p.nodeId, kind: p.kind, label: p.label, distanceAtScan: p.distanceAtScan })),
      scanner: () => ({ pulsing: ex.scanner.isPulsing, ringRadius: ex.scanner.currentRingRadius, cooldown: ex.scanner.cooldownRemaining, scheduled: ex.scanner.activePings.length }),
      loadTestCargo: (raw = 10, partId: ExosuitPartId | null = 'Legs') => this.loadTestCargo(raw, partId),
      cargo: () => d.cargo.snapshot(),
      bin: () => d.inventory.binSnapshot(),
      partState: (partId: ExosuitPartId) => d.parts.stateOf(partId),
      partNode: (partId: ExosuitPartId) => {
        const n = ex.partField.nodeFor(partId);
        return { shattered: n.isShattered, x: n.basePosition.x, y: n.basePosition.y, z: n.basePosition.z, durability: n.currentDurability, requiredTier: n.requiredToolTier, revealed: n.isRevealed, emergence: n.emergence, corePulse: n.corePulse };
      },
      /** 수정사항 #2: 매몰 파츠 덮개 셀 상태. */
      cover: (partId: ExosuitPartId) => {
        const n = ex.partField.nodeFor(partId);
        return { cells: ex.discovery.coveringCellIds(n), ratio: ex.discovery.clearedRatio(n), revealed: n.isRevealed, shattered: n.isShattered };
      },
      /** 디버그: 덮개 셀을 비율만큼 걷는다 (가까운 순). */
      clearCover: (partId: ExosuitPartId, ratio = 0.5) => {
        const n = ex.partField.nodeFor(partId);
        const ids = ex.discovery.coveringCellIds(n);
        const want = Math.ceil(ids.length * ratio);
        let done = ids.filter((id) => ex.tiles.get(id)?.isShattered).length;
        for (const id of ids) {
          if (done >= want) break;
          const t = ex.tiles.get(id);
          if (!t || t.isShattered) continue;
          t.applyStrike({ damage: 1e6, toolTier: 99, hitPoint: t.centroid(), hitNormal: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: -1, z: 0 }, spreadsCracks: false, timestampSec: 0 });
          done++;
        }
        return done;
      },
      returnPhase: () => ex.returns.phase,
      armed: () => ex.returns.isArmed,
      report: () => ex.returns.report,
      hudCenter: () => d.exteriorHud.centerText,
      hudReport: () => d.exteriorHud.reportText,
      hudBanner: () => d.exteriorHud.bannerText,
      sortieLog: () => this.sortieLog.slice(),
      beacons: () => ex.world.beacons.map((b) => ({ name: b.name, opacity: b.material.opacity, visible: b.visible })),
      /** 화면에 투영한 대상 위치 (−1~1이면 화면 안). 안테나 유도등이 보이는지 확인. */
      project: (x: number, y: number, z: number) => {
        const v = new THREE.Vector3(x, y, z).project(d.camera);
        return { x: v.x, y: v.y, z: v.z, onScreen: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1 };
      },
      setTier: (powerLevel: number) => d.kit.tool.setUpgradeLevel(powerLevel, d.kit.tool.stats.speedLevel),
      target: () => d.kit.tool.currentTarget?.node.nodeId ?? null,
      strike: () => d.kit.tool.triggerPrimaryStrike(),
      /** 10단계 파괴 점검: (x, z) 근처 일반 돌 id (가까운 순). */
      crustStonesNear: (x: number, z: number, n = 12) =>
        ex.tiles.all
          .filter((t) => !t.isShattered && t.tileType.cue === 'none')
          .map((t) => ({ id: t.nodeId, d: Math.hypot(t.placement.x - x, t.placement.z - z), x: t.placement.x, z: t.placement.z, topY: t.topY }))
          .sort((a, b) => a.d - b.d)
          .slice(0, n),
      /** 10단계 파괴 점검: 돌에 피해를 직접 준다 (타격점 = 중심 + (dx, dz)). 도구 연출 없이 단계만. */
      crustDamage: (id: string, damage: number, dx = 0.04, dz = -0.03) => {
        const t = ex.tiles.get(id);
        if (!t) return null;
        const r = t.applyStrike({ damage, toolTier: 99, hitPoint: { x: t.placement.x + dx, y: t.topY, z: t.placement.z + dz }, hitNormal: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: -1, z: 0 }, spreadsCracks: false, timestampSec: 0 });
        return { stage: r.crackStage, glow: r.residualGlow, shattered: r.shattered, hp: r.remainingDurability };
      },
      crustState: (id: string) => {
        const t = ex.tiles.get(id);
        if (!t) return null;
        return { stage: t.crackStage, s: t.damageFactor, glow: t.residualGlow, hp: t.currentDurability, instance: ex.tiles.instanceState(t), shard: ex.tiles.shardState(t) };
      },
      crustSwap: () => ({ swapped: ex.tiles.shardSwap.swappedCount, fragments: ex.tiles.shardSwap.fragmentCount, launched: ex.tiles.shardSwap.launchedCount, lastPieces: ex.tiles.lastShatterPieces }),
    };
    const w = window as unknown as { __volcano: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), exterior: api };
  }
}
