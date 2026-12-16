import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { loadVolcanicCrustConfig } from '../Data/Configs/VolcanicCrustConfig.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { VolcanicCrustField } from '../Harvest/Nodes/VolcanicCrustField.ts';
import type { Stage1HarvestKit } from '../Harvest/Stage1HarvestKit.ts';
import { ExteriorSortieDirector } from './ExteriorSortieDirector.ts';
import type { DirectorAudioSink } from './ExteriorSortieDirector.ts';
import { DroneGaugeSystem } from './Gauge/DroneGaugeSystem.ts';
import { ExosuitPartField } from './Parts/ExosuitPartField.ts';
import { SortieReturnController } from './Return/SortieReturnController.ts';
import type { ReturnAudioSink, ReturnDroneHandle, ReturnFeedOverrides } from './Return/SortieReturnController.ts';
import { PartScannerSystem } from './Scanner/PartScannerSystem.ts';
import type { ExteriorLayout } from './Terrain/ExteriorLayout.ts';
import { buildExteriorVolcanicWorld } from './Terrain/ExteriorVolcanicWorldBuilder.ts';
import type { ExteriorWorld } from './Terrain/ExteriorVolcanicWorldBuilder.ts';
import { ExteriorZoneTracker } from './Terrain/ExteriorZoneTracker.ts';

type RapierModule = typeof RAPIER;

/** 외부 탐사 효과음 (Stage1ChiselAudio가 모두 구현한다: 같은 140Hz 하이패스 통로). */
export type ExpeditionAudioSink = DirectorAudioSink & ReturnAudioSink & { playScannerPulse(): void };

/** 해치 착륙 패드 위 출격 위치 (센서 안이지만 한 번 멀어지기 전에는 귀환이 잠겨 있다). */
export const EXTERIOR_DRONE_SPAWN = Object.freeze({ position: { x: 0, y: 0, z: -0.6 }, yawRad: 0, pitchRad: -0.08 });
export const EXTERIOR_HATCH_POSITION: Vec3Like = Object.freeze({ x: 0, y: 0, z: 0 });

export interface ExteriorExpeditionOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly zonesConfig: ExteriorZonesConfig;
  readonly partsConfig: ExosuitPartsConfig;
  readonly layout: ExteriorLayout;
  readonly kit: Stage1HarvestKit;
  readonly crackStages: number;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly drone: ReturnDroneHandle;
  readonly overrides: ReturnFeedOverrides;
  /** 업그레이드 수식 결과 조회 (effectKey가 아니라 upgradeId). */
  readonly effectAt: (upgradeId: string) => number;
  readonly audio?: () => ExpeditionAudioSink | null;
  readonly onReturnedToBunker?: () => void;
  /** Step 5: BUNKER_FPS 전환 직전 핸드오프 (콘솔 링크 컨트롤러). */
  readonly handoffToBunker?: (kind: 'normal' | 'emergency') => void;
  /** false면 메시 없이 물리·로직만 (Node 검증기). */
  readonly visuals?: boolean;
}

/** Step 4 외부 탐사 한 벌: 지형·파츠·게이지·구역·스캐너·귀환·지휘자. */
export interface ExteriorExpedition {
  readonly root: THREE.Group;
  readonly world: ExteriorWorld;
  readonly gauge: DroneGaugeSystem;
  readonly zones: ExteriorZoneTracker;
  readonly partField: ExosuitPartField;
  /** 바닥 화산 껍질 그리드 + 1단계 정화 풀밭 레이어 (타일이 깨지면 풀밭이 드러나고 정화율이 오른다). */
  readonly crust: VolcanicCrustField;
  readonly scanner: PartScannerSystem;
  readonly returns: SortieReturnController;
  readonly director: ExteriorSortieDirector;
  update(simDt: number, realDt: number, timeSec: number, dronePosition: THREE.Vector3): void;
}

export function partFieldOrigins(config: ExosuitPartsConfig): Partial<Record<ExosuitPartId, Vec3Like>> {
  const out: Partial<Record<ExosuitPartId, Vec3Like>> = {};
  for (const p of config.parts) out[p.partId] = { x: p.spawnPosition[0], y: p.spawnPosition[1], z: p.spawnPosition[2] };
  return out;
}

export function buildExteriorExpedition(o: ExteriorExpeditionOptions): ExteriorExpedition {
  const root = new THREE.Group();
  root.name = 'ExteriorExpedition';
  const world = buildExteriorVolcanicWorld({ rapier: o.rapier, world: o.world, config: o.zonesConfig, layout: o.layout, visuals: o.visuals });
  root.add(world.root);

  const gauge = new DroneGaugeSystem(o.bus, o.zonesConfig.gaugeFormulaParams, o.effectAt('DroneBatteryMax'));
  const zones = new ExteriorZoneTracker(o.bus, o.zonesConfig);
  // 바닥 화산 껍질 그리드: 외부 구역 바닥 전체를 덮고, 타일이 부서지면 아래 1단계 정화 풀밭이 드러난다.
  const crust = o.kit.enableCrust({
    bus: o.bus,
    config: loadVolcanicCrustConfig(),
    zones: o.zonesConfig.zones.map((z) => ({ zoneId: z.zoneId, zRangeMeters: z.zRangeMeters, halfWidthMeters: z.halfWidthMeters })),
    groundHeightAt: world.groundHeightAt,
    visuals: o.visuals ?? true,
    seed: 20261216,
  });
  const partField = new ExosuitPartField({
    rapier: o.rapier,
    world: o.world,
    config: o.partsConfig,
    field: o.kit.field,
    crackStages: o.crackStages,
    groundHeightAt: world.groundHeightAt,
  });
  partField.syncWithProgress(o.parts);

  const scanner = new PartScannerSystem({
    bus: o.bus,
    config: o.zonesConfig.scanner,
    nodes: () => o.kit.field.all,
    radius: () => o.effectAt('PartScannerRange'),
    groundHeightAt: world.groundHeightAt,
    onPulseSound: () => o.audio?.()?.playScannerPulse(),
  });
  root.add(scanner.root);

  const setToolEnabled = (enabled: boolean) => o.kit.tool.setEnabled(enabled);
  const returns = new SortieReturnController({
    rapier: o.rapier,
    world: o.world,
    bus: o.bus,
    gsm: o.gsm,
    config: o.zonesConfig,
    gauge,
    recovery: { cargo: o.cargo, inventory: o.inventory, parts: o.parts },
    partField,
    drone: o.drone,
    overrides: o.overrides,
    clearLooseOres: () => o.kit.ores.clear(),
    setToolEnabled,
    audio: o.audio,
    handoffToBunker: (report) => o.handoffToBunker?.(report.kind),
    onReturnedToBunker: () => o.onReturnedToBunker?.(),
  });
  root.add(returns.root);

  const director = new ExteriorSortieDirector({
    bus: o.bus,
    gsm: o.gsm,
    config: o.zonesConfig,
    gauge,
    zones,
    scanner,
    inventory: o.inventory,
    parts: o.parts,
    partField,
    overrides: o.overrides,
    coolingResist: () => o.effectAt('ThermalCooling'),
    maxGauge: () => o.effectAt('DroneBatteryMax'),
    setToolEnabled,
    respawnRegularNodes: () => o.kit.respawnRegularNodes(),
    audio: o.audio,
  });
  // 타격 1회마다 열 부하 +ActionHeatCostPerStrike
  o.kit.tool.onStrikeExecuted.subscribe(() => director.onStrike());

  zones.announce();
  gauge.announce();
  crust.announce();

  return {
    root,
    world,
    gauge,
    zones,
    partField,
    crust,
    scanner,
    returns,
    director,
    update(simDt, realDt, timeSec, dronePosition) {
      world.update(timeSec);
      director.update(simDt, realDt, timeSec, dronePosition);
      returns.update(realDt, timeSec);
    },
  };
}
