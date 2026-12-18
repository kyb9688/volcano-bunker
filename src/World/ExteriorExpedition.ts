import { loadLavaCrustCellsConfig } from '../Data/Configs/LavaCrustCellsConfig.ts';
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { Stage1HarvestKit } from '../Harvest/Stage1HarvestKit.ts';
import { VolcanicCrustTileField } from '../Harvest/Tiles/VolcanicCrustTileField.ts';
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { loadCrustTileConfig } from '../Data/Configs/CrustTileConfig.ts';
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { VolcanicTileGridRegistry } from '../Data/Models/VolcanicTileGridRegistry.ts';
import { buildCrustTilePlacements, createCrustStoneLayout } from './Terrain/CrustTileLayout.ts';
import { ExteriorSortieDirector } from './ExteriorSortieDirector.ts';
import type { DirectorAudioSink } from './ExteriorSortieDirector.ts';
import { DroneGaugeSystem } from './Gauge/DroneGaugeSystem.ts';
import { SubsurfacePartDiscovery } from './Parts/SubsurfacePartDiscovery.ts';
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
export type ExpeditionAudioSink = DirectorAudioSink & ReturnAudioSink & { playScannerPulse(): void; playPartDiscovered(): void };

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
  readonly scanner: PartScannerSystem;
  readonly returns: SortieReturnController;
  readonly director: ExteriorSortieDirector;
  /** 대규모 개편: 바닥 전면 화산 껍질 타일 + 칸별 상태 레지스트리. */
  readonly tiles: VolcanicCrustTileField;
  readonly tileRegistry: VolcanicTileGridRegistry;
  readonly discovery: SubsurfacePartDiscovery;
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

  // 해치 안전 패드 바로 뒤부터 Zone 1-A/B/C 바닥 전면을 텍스처 이미지 속 돌(3.2m 패치 반복)로 덮는다
  const tileConfig = loadCrustTileConfig();
  const crustCells = loadLavaCrustCellsConfig();
  const tilePlacements = buildCrustTilePlacements(o.zonesConfig, o.partsConfig, tileConfig, o.layout, crustCells);
  const tileRegistry = new VolcanicTileGridRegistry(o.bus, tilePlacements.map((p) => ({
    tileId: p.tileId,
    gridX: p.gridX,
    gridZ: p.gridZ,
    worldCenter: { x: p.x, y: p.groundY, z: p.z },
    zoneId: p.zoneId,
    canGrowGrass: tileConfig.tileTypes.find((t) => t.nodeTypeId === p.nodeTypeId)?.canGrowGrass ?? false,
  })));
  const juice = loadChiselHarvestConfig().impactJuice;
  const tiles = new VolcanicCrustTileField({
    rapier: o.rapier,
    world: o.world,
    config: tileConfig,
    nodes: loadVolcanicNodesConfig(),
    placements: tilePlacements,
    stones: createCrustStoneLayout(o.zonesConfig, tileConfig, crustCells),
    registry: tileRegistry,
    crackStages: o.crackStages,
    squash: { scaleY: juice.tileSquashScaleY, springHz: juice.tileSquashSpringHz, dampingRatio: juice.tileSquashDampingRatio },
    bounce: {
      centerMeters: juice.tileBounceCenterMeters,
      neighborMeters: juice.tileBounceNeighborMeters,
      neighborRadiusMeters: juice.tileBounceNeighborRadiusMeters,
      springHz: juice.tileBounceSpringHz,
      dampingRatio: juice.tileBounceDampingRatio,
      waveSpeedMps: juice.tileBounceWaveSpeedMps,
    },
    visuals: o.visuals,
  });
  o.kit.attachTiles(tiles);

  const gauge = new DroneGaugeSystem(o.bus, o.zonesConfig.gaugeFormulaParams, o.effectAt('DroneBatteryMax'));
  const zones = new ExteriorZoneTracker(o.bus, o.zonesConfig);
  const partField = new ExosuitPartField({
    rapier: o.rapier,
    world: o.world,
    config: o.partsConfig,
    field: o.kit.field,
    crackStages: o.crackStages,
    groundHeightAt: world.groundHeightAt,
  });
  partField.syncWithProgress(o.parts);
  // 수정사항 #2: 셀 아래 매몰 파츠 발굴 (덮개 셀 50% → 드러남, 100% → 자동 회수)
  const discovery = new SubsurfacePartDiscovery({
    bus: o.bus,
    parts: partField.all,
    tiles,
    coverRadiusMeters: tileConfig.grid.partClearRadiusMeters,
    revealClearedRatio: o.partsConfig.shell.revealClearedRatio,
    onDiscoveredSound: () => o.audio?.()?.playPartDiscovered(),
    onFullyUncovered: (node) => o.kit.tool.collectUncovered(node),
  });

  const scanner = new PartScannerSystem({
    bus: o.bus,
    config: o.zonesConfig.scanner,
    // 대규모 개편: 흩뿌린 노드 대신 바닥 마그마 광맥 타일 — 광맥 덩어리마다 핑 하나
    nodes: () => [...o.kit.field.all, ...tiles.clusterHeads('crust_tile_magma_vein')],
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

  return {
    root,
    world,
    gauge,
    zones,
    partField,
    scanner,
    returns,
    director,
    tiles,
    tileRegistry,
    discovery,
    update(simDt, realDt, timeSec, dronePosition) {
      world.update(timeSec);
      discovery.update(timeSec);
      director.update(simDt, realDt, timeSec, dronePosition);
      returns.update(realDt, timeSec);
    },
  };
}
