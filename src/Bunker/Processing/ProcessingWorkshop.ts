/**
 * Step 6 우측 2차 가공 공방 조립 (x_local = +8.5m, Step 5 받침대 3개 위).
 *  - 고압 용광로 & 주조기 (z −6.5) · 열에너지 추출·압축기 (z 0) · 화학 정제기 (z +6.5)
 *  - 매 프레임: OutputMultiplier = evaluateOutputMultiplier(baseMultiplier, factorPerLevel, RefineryYield Lv)을 런타임 계산해
 *    세 설비의 tickBackgroundProcessing에 넘긴다 (사람이 어디에 있든, 드론 출격 중이든 항상).
 *  - 근접 회수: 벙커 1인칭 사람이 트레이 중심 collectRadiusMeters(1.2m) 안에 들어오면 자석 흡입 회수.
 *  - 전력 서지: 열추출기 압축 임계 순간의 조명 배율을 격납고 천장 작업등에 넘긴다.
 */
import type * as THREE from 'three';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateOutputMultiplier } from '../../Core/Formulas/ProcessingFormulas.ts';
import type { GameState } from '../../Core/StateMachine/GameState.ts';
import type { ProcessingStationsConfig } from '../../Data/Configs/ProcessingStationsConfig.ts';
import { findStationConfig } from '../../Data/Configs/ProcessingStationsConfig.ts';
import type { BunkerCurrencyInventory } from '../../Data/Models/BunkerInventory.ts';
import type { WorkshopProcessingAudio } from '../../Audio/WorkshopProcessingAudio.ts';
import type { RawMaterialCrate } from '../Carry/CarryItems.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';
import type { ConveyorSocketFlange } from '../Hangar/HangarWorkshops.ts';
import type { BaseProcessingStation, StationDeps } from './BaseProcessingStation.ts';
import { ChemicalRefinerStation } from './ChemicalRefinerStation.ts';
import { FurnaceStation } from './FurnaceStation.ts';
import { ThermalExtractorStation } from './ThermalExtractorStation.ts';

/** 공방이 바깥(사람 리그·운반 슬롯·오디오·업그레이드)에서 받아 오는 값. 없으면 기본값으로 돈다 (Node 검증). */
export interface WorkshopHooks {
  /** RefineryYield 현재 레벨 (기본 1). */
  readonly refineryYieldLevel?: () => number;
  readonly isHoldingItem?: () => boolean;
  readonly audio?: () => WorkshopProcessingAudio | null;
  readonly gameState?: () => GameState | null;
  /** 근접 회수 판정용 사람 위치(월드 발밑)와 자석 목표(손 앞). 벙커 1인칭이 아니면 null. */
  readonly collector?: () => { readonly feet: THREE.Vector3; readonly hand: THREE.Vector3 } | null;
}

export interface ProcessingWorkshopDeps {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  readonly config: ProcessingStationsConfig;
  readonly currencyInventory: BunkerCurrencyInventory;
  readonly sockets: readonly ConveyorSocketFlange[];
  readonly releaseCrate: (crate: RawMaterialCrate) => number;
  readonly deny: () => void;
  readonly hooks: WorkshopHooks;
}

export class ProcessingWorkshop {
  readonly furnace: FurnaceStation;
  readonly thermal: ThermalExtractorStation;
  readonly chemical: ChemicalRefinerStation;
  readonly stations: readonly BaseProcessingStation[];
  private readonly d: ProcessingWorkshopDeps;
  private multiplier = 1;

  constructor(deps: ProcessingWorkshopDeps) {
    this.d = deps;
    const h = deps.hooks;
    const make = (stationId: string, socket: ConveyorSocketFlange): StationDeps => ({
      ctx: deps.ctx,
      shared: deps.config,
      config: findStationConfig(deps.config, stationId),
      bus: deps.bus,
      currencyInventory: deps.currencyInventory,
      floorSocket: socket,
      releaseCrate: deps.releaseCrate,
      isHoldingItem: () => h.isHoldingItem?.() ?? false,
      deny: (reason) => {
        deps.deny();
        deps.bus.publish('BunkerNotice', { text: reason, tone: 'warn' });
      },
      audio: () => h.audio?.() ?? null,
      gameState: () => h.gameState?.() ?? null,
      collectorHand: () => h.collector?.()?.hand ?? null,
    });
    const [s0, s1, s2] = deps.sockets;
    this.furnace = new FurnaceStation(make('furnace_caster', s0));
    this.thermal = new ThermalExtractorStation(make('thermal_extractor', s1));
    this.chemical = new ChemicalRefinerStation(make('chemical_refiner', s2));
    this.stations = [this.furnace, this.thermal, this.chemical];
  }

  station(stationId: string): BaseProcessingStation {
    const s = this.stations.find((x) => x.stationId === stationId);
    if (!s) throw new Error(`가공 설비가 없습니다: ${stationId}`);
    return s;
  }

  /** 이번 프레임에 쓴 정제 배율 (원본 수식 런타임 계산값). */
  get outputMultiplier(): number {
    return this.multiplier;
  }

  /** 천장 작업등 배율 (서지 중 1.45, 평소 1). */
  get lightSurgeMultiplier(): number {
    return Math.max(...this.stations.map((s) => s.lightSurgeMultiplier));
  }

  update(dt: number, timeSec: number): void {
    const cfg = this.d.config;
    const level = this.d.hooks.refineryYieldLevel?.() ?? 1;
    this.multiplier = evaluateOutputMultiplier(cfg.yieldFormula.baseMultiplier, cfg.yieldFormula.factorPerLevel, level);
    for (const s of this.stations) s.update(dt, timeSec, this.multiplier);
    // 근접 회수 (트레이 반경 1.2m)
    const c = this.d.hooks.collector?.();
    if (!c) return;
    for (const s of this.stations) {
      if (s.readyOutputCount <= 0) continue;
      const center = s.trayCenterWorld();
      if (Math.hypot(center.x - c.feet.x, center.z - c.feet.z) <= cfg.tray.collectRadiusMeters) s.collect('proximity');
    }
  }
}
