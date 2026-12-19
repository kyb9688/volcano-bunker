/**
 * 대규모 개편 패치 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 드론 리그 + 외부 원정(지각 타일 포함) + 해머 도구를 고정 틱으로 돌려 수치로 확인한다.
 *  1. 바닥 전면 지각 타일: 1-A/B/C 빈틈 없는 1.1m 격자, 두께 0.20~0.26(평균 0.22), 구역별 수
 *  2. 타일 단차 등반: maxStepHeight 0.28 오토스텝 + 카메라 상하 속도 상한 (프레임당 < 1.5cm)
 *  3. 타일 파괴 → TileClearedEvent + VolcanicTileGridRegistry 상태·잔디 후보 조회, 드롭
 *  4. 해머 4단계 타임라인: 클릭 → 0.16s 판정, 주기 1/HPS, 입력 버퍼 0.20s
 *  5. 타격 손맛: Pitch·Roll 펀치, 파쇄 흔들림·FOV 펀치, ImpactFlashLight, 타일 찌그러짐, 파편 12~16·불씨 ≥ 20
 *  6. 조준 보정: Pitch 0° ~ −28°에서 0.9~2.3m 앞 타일 우선
 *  7. 설정·팔레트·콘솔 유도·라벨 교차 검증
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap, HammerImpactEvent, TileClearedEvent } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { HammerEasing, evaluateDamageStage, evaluateHammerTimeline, evaluateResidualGlow, evaluateShardSpread, evaluateShardTiltRad, isWithinInputBuffer, smoothstep } from '../Core/Formulas/HarvestFormulas.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadBunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadConsoleGuidanceConfig } from '../Data/Configs/ConsoleGuidanceConfig.ts';
import { MAX_TILE_TOP_METERS, findCrustTileType, loadCrustTileConfig } from '../Data/Configs/CrustTileConfig.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { loadUpgradesConfig } from '../Data/Configs/UpgradesConfig.ts';
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { VolcanicPaletteTokens } from '../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import type { CrustTile } from '../Harvest/Tiles/VolcanicCrustTileField.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { DroneViewmodel } from '../Rigs/Drone/DroneViewmodel.ts';
import { EXTERIOR_DRONE_SPAWN, buildExteriorExpedition, partFieldOrigins } from '../World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';
import { buildExteriorLayout, evaluateGroundHeight } from '../World/Terrain/ExteriorLayout.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const zonesConfig = loadExteriorZonesConfig();
const partsConfig = loadExosuitPartsConfig();
const tileConfig = loadCrustTileConfig();
const effectAt = (id: string, level = 1) => evaluateFormula(findUpgrade(balance, id).effectFormula, level);
const TL = chisel.hammerTimeline;
const JUICE = chisel.impactJuice;

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rig: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly ex: ExteriorExpedition;
  readonly cleared: TileClearedEvent[];
  readonly impacts: HammerImpactEvent[];
  time: number;
  accumulator: number;
}

let cachedLayout: ReturnType<typeof buildExteriorLayout> | null = null;

function createSim(): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  const scene = new THREE.Scene();
  const rig = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(rig);
  const cargo = new CargoHold(bus, 999);
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, logger, partFieldOrigins(partsConfig));
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  cachedLayout ??= buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel,
    nodes: nodesConfig,
    placements: cachedLayout.nodes,
    aim: () => readAimPose(rig.getCameraAnchor().node, rig.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(rig.interpolatedPosition),
    punch: rig.cameraRig,
    seed: 5,
  });
  scene.add(kit.root);
  const ex = buildExteriorExpedition({
    rapier: RAPIER,
    world,
    bus,
    gsm,
    zonesConfig,
    partsConfig,
    layout: cachedLayout,
    kit,
    crackStages: chisel.impactFeel.crackStages,
    cargo,
    inventory,
    parts,
    drone: rig,
    overrides: effects.overrides,
    effectAt: (id) => effectAt(id),
    visuals: false,
  });
  scene.add(ex.root);
  const sim: Sim = { world, bus, gsm, rig, kit, ex, cleared: [], impacts: [], time: 0, accumulator: 0 };
  bus.subscribe('TileCleared', (e) => sim.cleared.push(e));
  bus.subscribe('HammerImpact', (e) => sim.impacts.push(e));
  kit.tool.setUpgradeLevel(1, 1);
  rigs.activate(RigStage.Stage1_Drone, EXTERIOR_DRONE_SPAWN);
  gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
  gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  world.step();
  return sim;
}

function frame(sim: Sim, realDt = DT): void {
  const simDt = sim.kit.consumeFrame(realDt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.rig.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  sim.rig.update(simDt, Math.max(0, sim.accumulator / DT), sim.time);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.ex.update(simDt, realDt, sim.time, sim.rig.interpolatedPosition);
  sim.time += simDt;
}

function run(sim: Sim, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    if (each?.() === true) return;
  }
}

/** 타일 위(또는 맨땅 위)에 드론을 세운다. */
function teleport(sim: Sim, x: number, z: number, yawDeg = 0, pitchDeg = 0): void {
  const tile = sim.ex.tiles.tileAt(x, z);
  const y = tile && !tile.isShattered ? tile.topY : evaluateGroundHeight(zonesConfig, x, z);
  sim.rig.activateRig({ position: { x, y, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
  sim.rig.setMovementEnabled(true);
  sim.world.step();
  run(sim, 0.2);
}

/** 클릭 → 판정 프레임까지. 판정까지 걸린 실제 시간(초)을 돌려준다. */
function strikeNow(sim: Sim): number {
  const before = sim.kit.tool.stats.strikes;
  sim.kit.tool.triggerPrimaryStrike();
  let frames = 0;
  while (frames < 120 && sim.kit.tool.stats.strikes === before) {
    frame(sim);
    frames++;
  }
  return frames * DT;
}

function waitReady(sim: Sim): void {
  run(sim, 2, () => sim.kit.tool.swingPhase.phase === 'ready');
}

// ───────────── 1. 바닥 전면 지각 타일 ─────────────
function testTileCoverage(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    const tiles = sim.ex.tiles;
    const reg = sim.ex.tileRegistry;
    const g = tileConfig.grid;
    t.check('타일 수 > 0 (InstancedMesh 청크 병합)', tiles.count > 1000, `${tiles.count}칸 · 청크 ${tiles.chunkCount}개`);
    t.equal('레지스트리 칸 수 = 타일 수 (TileCellState 1:1)', reg.size, tiles.count);
    for (const zone of zonesConfig.zones) {
      const c = reg.countByZone(zone.zoneId);
      t.check(`${zone.zoneId} 타일 배치`, c.total > 200, `${c.total}칸`);
    }
    // 중앙 개척로와 구역 안쪽: 1.1m 격자 칸이 비지 않는다
    let road = 0;
    let roadHit = 0;
    let inner = 0;
    let innerHit = 0;
    const padZ = -(g.hatchPadClearRadiusMeters + 1.2);
    for (const zone of zonesConfig.zones) {
      const z0 = Math.min(padZ, -zone.zRangeMeters[0] - 0.6);
      const z1 = -zone.zRangeMeters[1] + 0.6;
      for (let z = z0; z >= z1; z -= 0.37) {
        for (let x = -zone.halfWidthMeters + 2.5; x <= zone.halfWidthMeters - 2.5; x += 0.41) {
          const hit = tiles.tileAt(x, z) !== undefined;
          if (Math.abs(x) < 1.4) {
            road++;
            if (hit) roadHit++;
          }
          inner++;
          if (hit) innerHit++;
        }
      }
    }
    t.check('중앙 개척로 타일 덮임 ≥ 97%', roadHit / road >= 0.97, `${((roadHit / road) * 100).toFixed(1)}% (${roadHit}/${road})`);
    t.check('구역 안쪽 타일 덮임 ≥ 85% (파츠·철탑·용암 균열·바위만 비움)', innerHit / inner >= 0.85, `${((innerHit / inner) * 100).toFixed(1)}%`);
    // 격자 간격 = 타일 크기 (이음매 틈은 seamGap만)
    // 이미지 돌: 맞닿은 돌 중심 간격 ≈ 돌 크기 (0.3~1.0m), 같은 템플릿은 패치 크기만큼 떨어져 반복
    const a = tiles.all[Math.floor(tiles.all.length / 2)];
    const nbs = tiles.neighborsOf(a);
    const gaps = nbs.map((n) => Math.hypot(n.placement.x - a.placement.x, n.placement.z - a.placement.z));
    t.check('맞닿은 돌 3개 이상, 중심 간격 0.2~1.2m', nbs.length >= 3 && gaps.every((d) => d > 0.2 && d < 1.2), `${nbs.length}개 ${gaps.map((d) => d.toFixed(2)).join(',')}`);
    const twin = tiles.all.find((x) => x.placement.templateIndex === a.placement.templateIndex && x.placement.patchZ === a.placement.patchZ && x.placement.patchX === a.placement.patchX + 1);
    t.near(`같은 돌 템플릿 반복 간격 = 패치 ${g.patchSizeMeters}m`, twin ? twin.placement.x - a.placement.x : -1, g.patchSizeMeters, 1e-9);
    const hs = tiles.all.map((x) => x.placement.heightMeters);
    const mean = hs.reduce((s, h) => s + h, 0) / hs.length;
    t.check(`두께 ${g.thicknessMinMeters}~${MAX_TILE_TOP_METERS}m (높이 지터 포함)`, hs.every((h) => h >= g.thicknessMinMeters - g.heightJitterMeters - 1e-9 && h <= MAX_TILE_TOP_METERS + 1e-9), `${Math.min(...hs).toFixed(3)} ~ ${Math.max(...hs).toFixed(3)}`);
    t.near(`평균 두께 ≈ ${g.thicknessMeanMeters}m`, mean, g.thicknessMeanMeters, 0.01);
    t.check('높이 지터 존재 (울퉁불퉁)', Math.max(...hs) - Math.min(...hs) > 0.03);
    t.check('모든 칸 처음엔 COVERED_CRUST · vegetationStage 0', [...reg.all()].every((c) => c.surfaceState === 'COVERED_CRUST' && c.vegetationStage === 0));
    // 특수 타일: 1-C로 갈수록 마그마
    const magma = (zoneId: string) => tiles.all.filter((x) => x.placement.zoneId === zoneId && x.type.nodeTypeId === 'crust_tile_magma_vein').length;
    t.check('마그마 광맥 타일: 1-C > 1-A', magma('ZONE_1C') > magma('ZONE_1A'), `1-A ${magma('ZONE_1A')} / 1-C ${magma('ZONE_1C')}`);
    t.check('특수 타일 단서(주황 광맥·증기·고철) 종류 존재', ['obsidianVein', 'magmaVein', 'sulfurSteam', 'scrap'].every((cue) => tiles.all.some((x) => x.tileType.cue === cue)));
    t.check('특수 광맥 타일은 targetKind special', tiles.all.filter((x) => x.tileType.cue === 'magmaVein').every((x) => x.targetKind === 'special'));
    t.check('스캐너 마그마 광맥 대표 타일 (덩어리마다 1개)', tiles.clusterHeads('crust_tile_magma_vein').length > 0 && tiles.clusterHeads('crust_tile_magma_vein').length < magma('ZONE_1C') + magma('ZONE_1B') + magma('ZONE_1A'), `${tiles.clusterHeads('crust_tile_magma_vein').length}개`);
  });
  return finishTest('1', '바닥 전면 지각 타일 (1-A/B/C 빈틈 없는 1.1m 격자)', t);
}

// ───────────── 2. 타일 단차 등반 ─────────────
function testClimb(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    t.near('드론 maxStepHeight = 0.28m', droneConfig.collider.maxStepHeight, 0.28, 1e-9);
    t.check('타일 최대 높이 ≤ maxStepHeight (넘을 수 있음)', MAX_TILE_TOP_METERS <= droneConfig.collider.maxStepHeight);
    // 해치 패드(맨땅)에서 출발해 타일 지대로 올라선다
    teleport(sim, 0.2, -1.5, 0, 0);
    let lastCam = sim.rig.cameraRig.lastTelemetry.cameraY;
    let maxJump = 0;
    let maxRise = 0;
    run(sim, 6, () => {
      sim.rig.setMoveInput({ forward: 1, right: 0 });
      const tel = sim.rig.cameraRig.lastTelemetry;
      maxJump = Math.max(maxJump, Math.abs(tel.cameraY - lastCam));
      lastCam = tel.cameraY;
      maxRise = Math.max(maxRise, sim.rig.rawColliderBottomY - evaluateGroundHeight(zonesConfig, sim.rig.interpolatedPosition.x, sim.rig.interpolatedPosition.z));
      return sim.rig.interpolatedPosition.z < -24;
    });
    sim.rig.setMoveInput({ forward: 0, right: 0 });
    t.check('타일 단차에 막히지 않고 −24m까지 전진', sim.rig.interpolatedPosition.z < -24, `z ${sim.rig.interpolatedPosition.z.toFixed(2)}`);
    t.check('드론이 돌 윗면으로 올라섬 (지면보다 ≥ 0.08m)', maxRise >= 0.08, `${maxRise.toFixed(3)}m`);
    t.check('프레임당 카메라 높이 변화 < 1.5cm (단차 흡수)', maxJump < 0.015, `${(maxJump * 100).toFixed(2)}cm`);
    t.check(`카메라 상하 속도 상한 ${droneConfig.camera.maxVerticalSpeedMetersPerSec}m/s × 1/60s < 1.5cm`, droneConfig.camera.maxVerticalSpeedMetersPerSec * DT < 0.015);
  });
  return finishTest('2', '타일 단차 등반 + 카메라 댐핑 흡수', t);
}

// ───────────── 3. 타일 파괴 → TileCleared + 레지스트리 ─────────────
function testTileCleared(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const tool = sim.kit.tool;
    const drops: Array<{ type: string; amount: number }> = [];
    tool.onNodeShattered.subscribe((r) => drops.push(...r.drops.map((d) => ({ type: d.type, amount: d.amount }))));
    teleport(sim, -5.5, -14, 0, -18);
    const target = tool.currentTarget;
    t.check('조준 대상 = 앞 바닥 타일', !!target && (target.node.targetKind === 'tile' || target.node.targetKind === 'special'), `${target?.node.nodeId} (${target?.node.targetKind})`);
    const tile = target!.node as CrustTile;
    const before = sim.ex.tileRegistry.get(tile.nodeId)!;
    t.equal('파괴 전 COVERED_CRUST', before.surfaceState, 'COVERED_CRUST');
    let guard = 0;
    while (!tile.isShattered && guard++ < 8) {
      strikeNow(sim);
      waitReady(sim);
    }
    t.check('타일 파괴', tile.isShattered, `${guard}타`);
    const ev = sim.cleared.find((e) => e.tileId === tile.nodeId);
    t.check('TileClearedEvent 발행', !!ev);
    t.near('worldCenter.x = 타일 중심', ev?.worldCenter.x ?? NaN, tile.placement.x, 1e-9);
    t.near('worldCenter.z = 타일 중심', ev?.worldCenter.z ?? NaN, tile.placement.z, 1e-9);
    const cell = sim.ex.tileRegistry.get(tile.nodeId)!;
    t.equal('레지스트리 surfaceState = 타일 종류 설정값', cell.surfaceState, tile.tileType.surfaceAfter);
    t.equal('canGrowGrass = 흙이 드러난 칸만', ev?.canGrowGrass, tile.tileType.canGrowGrass && tile.tileType.surfaceAfter === 'CLEARED_SOIL');
    t.check('getClearedGrowableTiles() 반영', sim.ex.tileRegistry.getClearedGrowableTiles().some((c) => c.tileId === tile.nodeId) === (ev?.canGrowGrass ?? false));
    t.check('충돌체 비활성 (드론이 흙바닥으로 내려감)', !tile.collider.isEnabled());
    t.check('인스턴스 숨김', !sim.ex.tiles.instanceState(tile).visible);
    t.check('드롭 발생 (슬래그·고철)', drops.some((d) => d.type === RawMaterialType.VolcanicSlag || d.type === RawMaterialType.CharredScrap), JSON.stringify(drops));
    // 고철 타일 → EXPOSED_RUIN_FLOOR, 잔디 불가
    const scrapType = findCrustTileType(tileConfig, tileConfig.roadTileTypeId)!;
    t.equal('고철(도로) 타일 → EXPOSED_RUIN_FLOOR', scrapType.surfaceAfter, 'EXPOSED_RUIN_FLOOR');
    t.equal('고철 타일 canGrowGrass = false', scrapType.canGrowGrass, false);
    // 마그마 광맥 타일은 MagmaCrystal 드롭
    const magmaNode = nodesConfig.nodes.find((n) => n.nodeTypeId === 'crust_tile_magma_vein')!;
    t.check('마그마 광맥 타일 드롭 = MagmaCrystal', magmaNode.drops.some((d) => d.materialType === RawMaterialType.MagmaCrystal));
    t.check('흑요석 광맥 타일 드롭 = RawObsidian', nodesConfig.nodes.find((n) => n.nodeTypeId === 'crust_tile_obsidian_vein')!.drops.some((d) => d.materialType === RawMaterialType.RawObsidian));
    t.equal('타일은 재생성되지 않음 (출격 사이 상태 유지)', sim.ex.tileRegistry.cleared, sim.cleared.length);
  });
  return finishTest('3', '타일 파괴 → TileClearedEvent + VolcanicTileGridRegistry', t);
}

// ───────────── 4. 해머 4단계 타임라인 ─────────────
function testTimeline(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const hps = effectAt('ChiselAttackSpeed', 1);
    t.near('공격 속도 Lv.1 = 1 / 0.75s 주기', hps, 1 / 0.75, 1e-12);
    t.near('upgrades.config 기본 주기 0.75s', loadUpgradesConfig().upgrades.find((u) => u.upgradeId === 'ChiselAttackSpeed')!.baseCycleDurationSec ?? -1, 0.75, 1e-12);
    const tl = evaluateHammerTimeline(hps, TL, 'crack');
    t.near('A 장전 0.13s', tl.windupSec, 0.13, 1e-12);
    t.near('B 스매시 0.06s', tl.strikeSec, 0.06, 1e-12);
    t.near('클릭 → 판정 0.19s', tl.impactDelaySec, 0.19, 1e-12);
    t.near('C 히트스톱(균열) 0.025s', tl.hitstopSec, 0.025, 1e-12);
    t.near('D 재장전 = 0.75 − A − B − C', tl.recoverySec, 0.75 - 0.13 - 0.06 - 0.025, 1e-12);
    t.near('A+B+C+D = 주기 0.75s', tl.windupSec + tl.strikeSec + tl.hitstopSec + tl.recoverySec, 0.75, 1e-12);
    t.near('파쇄 히트스톱 0.05s', evaluateHammerTimeline(hps, TL, 'shatter').hitstopSec, 0.05, 1e-12);
    const fast = evaluateHammerTimeline(3, TL, 'shatter');
    t.check('고속(3회/s) 장전 하한 0.08~0.13s', fast.windupSec >= 0.08 - 1e-12 && fast.windupSec <= 0.13 + 1e-12, `${fast.windupSec.toFixed(3)}s`);
    t.check('고속에서도 재장전 ≥ 0.08s', fast.recoverySec >= 0.08 - 1e-12, `${fast.recoverySec.toFixed(3)}s`);
    t.check('입력 버퍼 0.18s', isWithinInputBuffer(0.17, TL.inputBufferSec) && !isWithinInputBuffer(0.19, TL.inputBufferSec));
    t.check('easeOutCubic(0.5) > 0.5 (빨려 들 듯 장전)', HammerEasing.easeOutCubic(0.5) > 0.8);
    t.check('easeInExpo(0.5) < 0.1 (끝에서 폭발)', HammerEasing.easeInExpo(0.5) < 0.1);
    t.check('easeOutBack 오버슈트 (반동)', Math.max(...Array.from({ length: 50 }, (_, i) => HammerEasing.easeOutBack(i / 49))) > 1);

    // 실제 도구: 클릭 → 판정 시간
    const sim = createSim();
    teleport(sim, 6, -20, 0, -18);
    const delay = strikeNow(sim);
    t.check('실측 클릭 → 판정 = 0.19s (±1프레임)', Math.abs(delay - 0.19) <= DT + 1e-9, `${delay.toFixed(4)}s`);
    t.equal('판정 직후 재장전 단계', sim.kit.tool.swingPhase.phase, 'recovery');
    t.check('HammerImpact 이벤트 발행', sim.impacts.length === 1 && sim.impacts[0].outcome !== 'whiff', JSON.stringify(sim.impacts[0]));
  });
  return finishTest('4', '해머 4단계 비대칭 타임라인 (A 장전 · B 스매시 · C 히트스톱 · D 재장전)', t);
}

// ───────────── 5. 타격 손맛 ─────────────
function testJuice(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    const tool = sim.kit.tool;
    teleport(sim, 5.5, -18, 0, -18);
    const tile = tool.currentTarget!.node as CrustTile;
    t.check('타일 조준', tile.targetKind === 'tile' || tile.targetKind === 'special', tile.nodeId);
    // 균열 타격 직후(피해가 들어간 그 순간)의 찌그러짐을 잰다
    let squashAtImpact = 1;
    const unsubDamage = tool.onNodeDamaged.subscribe(() => {
      squashAtImpact = Math.min(squashAtImpact, sim.ex.tiles.instanceState(tile).scaleY);
    });
    strikeNow(sim);
    unsubDamage();
    const cam = sim.rig.cameraRig.hammerJuiceState;
    t.check(`균열: Pitch 펀치 ${JUICE.strikePitchDeg}°`, THREE.MathUtils.radToDeg(cam.pitchRad) <= JUICE.strikePitchDeg * 0.6, `${THREE.MathUtils.radToDeg(cam.pitchRad).toFixed(2)}°`);
    t.check(`균열: Roll ±${JUICE.strikeRollDeg}°`, Math.abs(THREE.MathUtils.radToDeg(cam.rollRad)) >= JUICE.strikeRollDeg * 0.6, `${THREE.MathUtils.radToDeg(cam.rollRad).toFixed(2)}°`);
    const flash = sim.kit.vfx.flashState;
    t.equal(`ImpactFlashLight ${JUICE.flashColor}`, flash.color, JUICE.flashColor.toUpperCase());
    t.check(`섬광 세기 ≈ ${JUICE.flashIntensity}`, flash.count >= 1 && flash.peak >= JUICE.flashIntensity - 1e-9 && flash.intensity > 0, `peak ${flash.peak.toFixed(2)} / 현재 ${flash.intensity.toFixed(2)}`);
    t.near(`타일 찌그러짐 scaleY → ${JUICE.tileSquashScaleY}`, squashAtImpact, JUICE.tileSquashScaleY, 1e-9);
    run(sim, 0.12);
    t.check('섬광 0.06s 뒤 꺼짐', !sim.kit.vfx.flashState.active);
    run(sim, 1.2);
    t.near('스프링 복귀 scaleY → 1', sim.ex.tiles.instanceState(tile).scaleY, 1, 0.01);
    // 파쇄까지
    waitReady(sim);
    let guard = 0;
    const trace: string[] = [];
    while (!tile.isShattered && guard++ < 8) {
      trace.push(`${tool.currentTarget?.node.nodeId ?? '없음'}:${tile.currentDurability}`);
      strikeNow(sim);
      if (!tile.isShattered) waitReady(sim);
    }
    t.check('타일 파쇄', tile.isShattered, trace.join(' → '));
    const shake = sim.rig.cameraRig.hammerJuiceState;
    t.check(`파쇄: Pitch 펀치 ${JUICE.shatterPitchDeg}°`, THREE.MathUtils.radToDeg(shake.pitchRad) <= JUICE.shatterPitchDeg * 0.6, `${THREE.MathUtils.radToDeg(shake.pitchRad).toFixed(2)}°`);
    t.check(`파쇄: ${JUICE.shatterShakeDurationSec}s 흔들림 시작`, shake.shaking);
    // 영상 반영: 파괴 막타는 FOV를 조인다 (72 → 72 − 9 → 탄성 복귀 72)
    let fovLow = 0;
    run(sim, 0.2, () => {
      fovLow = Math.min(fovLow, sim.rig.cameraRig.fovOffsetDeg);
    });
    t.near(`FOV 줌 펀치 72 → ${72 - JUICE.fovShatterPunchDeg} → 72`, fovLow, -JUICE.fovShatterPunchDeg, 0.3);
    run(sim, 1.6);
    t.near('FOV 복귀', sim.rig.cameraRig.fovOffsetDeg, 0, 1e-3);
    t.check('흔들림 종료', !sim.rig.cameraRig.hammerJuiceState.shaking);
    // 지각 돌: 벌어져 있던 하위 조각 3~4개가 그대로 물리 파편 + 소형 파편 6~8개
    const D = tileConfig.destruction;
    const pieces = sim.ex.tiles.lastShatterPieces;
    t.check('완파: 하위 조각 3~4개가 물리 파편으로', pieces >= 3 && pieces <= 4, `${pieces}개`);
    const shards = sim.kit.shards.lastBurstCount;
    t.check(`소형 파편 ${D.extraDebrisMin}~${D.extraDebrisMax}개 추가`, shards >= D.extraDebrisMin && shards <= D.extraDebrisMax, `${shards}개`);
    const burst = sim.kit.vfx.lastShatterBurst;
    t.check(`불씨 ${JUICE.shatterEmberCount}+ 먼지 ${JUICE.shatterDustCount}+`, burst.embers >= JUICE.shatterEmberCount && burst.dust >= JUICE.shatterDustCount && burst.dust > 0, JSON.stringify(burst));
    t.check('파쇄 HammerImpact = shatter', sim.impacts.at(-1)?.outcome === 'shatter');
  });
  return finishTest('5', '타격 손맛 (펀치·흔들림·FOV·섬광·찌그러짐·파편·불씨)', t);
}

// ───────────── 6. 조준 보정 ─────────────
function testAimAssist(): TestResult {
  const t = new TestCase();
  t.run('6', () => {
    const sim = createSim();
    const tool = sim.kit.tool;
    for (const pitch of [0, -10, -20, -28]) {
      teleport(sim, -2.4, -60, 0, pitch);
      const target = tool.currentTarget;
      const eye = sim.rig.getCameraAnchor().node.getWorldPosition(new THREE.Vector3());
      const d = target ? Math.hypot(target.point.x - eye.x, target.point.z - eye.z) : -1;
      t.check(`Pitch ${pitch}°: 앞 바닥 타일 자동 조준`, !!target && (target.node.targetKind === 'tile' || target.node.targetKind === 'special'), `${target?.node.nodeId ?? '없음'}`);
      t.check(`Pitch ${pitch}°: 수평 거리 ${chisel.targeting.tileReachMinMeters}~${chisel.targeting.tileReachMaxMeters}m`, d >= chisel.targeting.tileReachMinMeters - 0.56 && d <= chisel.targeting.tileReachMaxMeters + 0.56, `${d.toFixed(2)}m`);
    }
    teleport(sim, -2.4, -60, 0, 20);
    t.equal('Pitch +20°(위를 봄): 대상 없음', tool.currentTarget, null);
  });
  return finishTest('6', '조준 보정 Pitch 0° ~ −28° · 0.9~2.3m 앞 타일 우선', t);
}

// ───────────── 7. 설정·팔레트·콘솔 유도·라벨 ─────────────
function testConfigs(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    const P = VolcanicPaletteTokens;
    t.equal('하늘·안개 #3D241C ~ #6E3B26', `${P.AtmosphereAmber.hex.min}~${P.AtmosphereAmber.hex.max}`, '#3D241C~#6E3B26');
    t.equal('주광 #FF9B54', P.LavaRimLight.hex.min, '#FF9B54');
    t.equal('앰비언트 #4A2C24', P.EmberAmbient.hex.min, '#4A2C24');
    t.equal('타일 #2B211F ~ #3A2B27', `${P.VolcanicCrustBasalt.hex.min}~${P.VolcanicCrustBasalt.hex.max}`, '#2B211F~#3A2B27');
    t.check('타일 roughness 0.88', P.VolcanicCrustBasalt.pbr.roughness.min <= 0.88 && P.VolcanicCrustBasalt.pbr.roughness.max >= 0.88, JSON.stringify(P.VolcanicCrustBasalt.pbr.roughness));
    t.equal('이음매·균열 #FF551A', P.CrustSeamEmber.hex.min, '#FF551A');
    t.equal('흙 #3B2B22 ~ #523B2D', `${P.ExposedSoil.hex.min}~${P.ExposedSoil.hex.max}`, '#3B2B22~#523B2D');
    t.equal('광맥 #FF5A1F ~ #FFB326', `${P.MoltenVeinGold.hex.min}~${P.MoltenVeinGold.hex.max}`, '#FF5A1F~#FFB326');
    t.equal('시설 청록 #00E5FF / 산업 노랑 #F2B705', `${P.RestorationCyan.hex.min}/${P.IndustrialYellow.hex.min}`, '#00E5FF/#F2B705');
    t.check('광맥 발광 1-C로 갈수록 강해짐', tileConfig.zoneVeinGlow.ZONE_1A < tileConfig.zoneVeinGlow.ZONE_1B && tileConfig.zoneVeinGlow.ZONE_1B < tileConfig.zoneVeinGlow.ZONE_1C);
    // 차가운 회색 안개 금지: 대기색은 R > G > B (따뜻한 색)
    const c = new THREE.Color(P.AtmosphereAmber.hex.max);
    t.check('대기색이 따뜻한 색 (R > G > B)', c.r > c.g && c.g > c.b);

    const gcfg = loadConsoleGuidanceConfig();
    t.equal('콘솔 표지 문구', gcfg.marker.text, '드론 출격 콘솔 [E]');
    t.near('표지 높이 = 콘솔 위 0.6m', gcfg.marker.heightAboveConsoleMeters, 0.6, 1e-12);
    t.equal('바닥 유도 띠 #00E5FF', gcfg.strip.color.toUpperCase(), '#00E5FF');
    const hc = loadBunkerHangarConfig();
    const start = gcfg.strip.waypoints[0];
    const end = gcfg.strip.waypoints[gcfg.strip.waypoints.length - 1];
    const sp = hc.layout.startPose.position;
    t.check('유도 띠 시작 = 스폰 발밑 (1.5m 이내)', Math.hypot(start[0] - sp[0], start[1] - sp[2]) <= 1.5, `${Math.hypot(start[0] - sp[0], start[1] - sp[2]).toFixed(2)}m`);
    const cons = hc.layout.console;
    const yaw = THREE.MathUtils.degToRad(cons.yawDeg);
    const stand = [cons.position[0] + Math.sin(yaw) * cons.standDistanceMeters, cons.position[2] + Math.cos(yaw) * cons.standDistanceMeters];
    t.check('유도 띠 끝 = 콘솔 조종석 (0.5m 이내)', Math.hypot(end[0] - stand[0], end[1] - stand[1]) <= 0.5, `${Math.hypot(end[0] - stand[0], end[1] - stand[1]).toFixed(2)}m`);
    // 스폰 시선 Yaw = 콘솔 방향 (atan2)
    const dx = cons.position[0] - sp[0];
    const dz = cons.position[2] - sp[2];
    const yawToConsole = THREE.MathUtils.radToDeg(Math.atan2(-dx, -dz));
    t.near('스폰 Yaw = atan2(콘솔 방향)', hc.layout.startPose.yawDeg, yawToConsole, 0.5);
    // 해머 출력 경고 라벨: 티어 2 요구 = Lv.4
    t.equal('파츠 티어 2 요구 → 해머 출력 Lv.4', chisel.tierEvolution.tier2UnlockPowerLevel, 4);
    t.check('타일 히트스톱 상한 0.06s 이하', TL.hitstopShatterSec <= 0.06 && TL.hitstopCrackSec <= TL.hitstopShatterSec);
  });
  return finishTest('cfg', '팔레트·콘솔 유도·라벨 설정 교차 검증', t);
}

// ───────────── 8. 체력 비율 10단계 파괴 (지연 조각 스왑 · 벌어짐 · 잔열 · 완파 파편) ─────────────
function testTenStageDestruction(): TestResult {
  const t = new TestCase();
  t.run('8', () => {
    const D = tileConfig.destruction;
    const dmgLv1 = effectAt('ChiselPower', 1);
    t.near('Lv.1 공격력 10.0', dmgLv1, 10, 1e-12);
    const basic = nodesConfig.nodes.find((n) => n.nodeTypeId === tileConfig.basicTileTypeId)!;
    t.near('일반 돌 maxDurability 40.0', basic.maxDurability, 40, 1e-12);
    // 수식만: 타격 횟수 분기 없이 체력 비율로
    const seq = (hp: number, dmg: number) => {
      const out: number[] = [];
      for (let cur = hp; cur > 0; ) {
        cur = Math.max(0, cur - dmg);
        out.push(evaluateDamageStage(cur, hp, D.stageCount));
      }
      return out;
    };
    t.equal('수식: Lv.1 4타 2 → 5 → 7 → 10', seq(40, dmgLv1).join(','), '2,5,7,10');
    t.equal('수식: 고내구도 암반 10타 1 → … → 10', seq(100, dmgLv1).join(','), '1,2,3,4,5,6,7,8,9,10');
    t.equal('수식: 고공격력 2타 5 → 10', seq(40, 20).join(','), '5,10');
    t.equal('무손상 stage 0', evaluateDamageStage(40, 40), 0);
    t.equal('0.5% 피해도 stage 1 (clamp)', evaluateDamageStage(39.8, 40), 1);
    t.equal('99% 피해 stage 9 (체력 남으면 10 아님)', evaluateDamageStage(0.4, 40), 9);
    t.near(`spread(s=0.5) = ${D.maxSpreadMeters} · 0.5^${D.spreadExponent}`, evaluateShardSpread(0.5, D.maxSpreadMeters, D.spreadExponent), D.maxSpreadMeters * Math.pow(0.5, D.spreadExponent), 1e-12);
    t.near(`tilt(s=0.9) = ${D.maxTiltDeg}° · 0.9^${D.tiltExponent}`, evaluateShardTiltRad(0.9, D.maxTiltDeg, D.tiltExponent), ((D.maxTiltDeg * Math.PI) / 180) * Math.pow(0.9, D.tiltExponent), 1e-12);
    t.check('잔열: stage 1~3 = 0', [0.1, 0.2, 0.3].every((x) => evaluateResidualGlow(x, D.glowStartFactor, D.glowFullFactor) === 0));
    t.near('잔열: stage 7 = smoothstep(0.4, 0.9, 0.7)', evaluateResidualGlow(0.7, D.glowStartFactor, D.glowFullFactor), smoothstep(0.4, 0.9, 0.7), 1e-12);
    t.check('잔열: 4 → 9 단조 증가', [0.4, 0.5, 0.6, 0.7, 0.8, 0.9].every((x, i, a) => i === 0 || evaluateResidualGlow(x, 0.4, 0.9) > evaluateResidualGlow(a[i - 1], 0.4, 0.9)));

    // 실제 돌 (게임 필드 + 물리): 세 가지 공격력 모두 같은 식으로
    const sim = createSim();
    const tiles = sim.ex.tiles;
    const pick = (x: number, z: number) => {
      const tl = tiles.tileAt(x, z)!;
      return tl.tileType.cue === 'none' && !tl.isShattered ? tl : tiles.all.find((o) => o.tileType.cue === 'none' && !o.isShattered && Math.hypot(o.placement.x - x, o.placement.z - z) < 3)!;
    };
    const strike = (tile: CrustTile, damage: number) => {
      const hp = new THREE.Vector3(tile.placement.x + 0.05, tile.topY, tile.placement.z - 0.03);
      return tile.applyStrike({ damage, toolTier: 9, hitPoint: hp, hitNormal: new THREE.Vector3(0, 1, 0), direction: new THREE.Vector3(0, -1, 0), spreadsCracks: false, timestampSec: sim.time });
    };
    const cases: Array<{ name: string; damage: number; expect: string; x: number; z: number }> = [
      { name: 'Lv.1 4타', damage: dmgLv1, expect: '2,5,7,10', x: 4, z: -16 },
      { name: '고내구도 10타 (같은 비율: 40 / 4)', damage: 4, expect: '1,2,3,4,5,6,7,8,9,10', x: -4, z: -16 },
      { name: '고공격력 2타', damage: 20, expect: '5,10', x: 2, z: -22 },
    ];
    for (const c of cases) {
      const tile = pick(c.x, c.z);
      const before = tiles.instanceState(tile);
      t.check(`${c.name}: 타격 전 통합본(병합 메시)으로만`, !before.swapped && before.visible, JSON.stringify(before));
      const stages: number[] = [];
      let prevSpread = -1;
      let spreadOk = true;
      let tiltOk = true;
      let swapOk = true;
      let glowOk = true;
      let rattleOk = true;
      let smokeOk = true;
      let pieces = 0;
      let early = 0;
      while (!tile.isShattered && stages.length < 12) {
        const r = strike(tile, c.damage);
        stages.push(r.crackStage);
        if (r.shattered) break;
        const st = tiles.instanceState(tile);
        if (!(st.swapped && !st.mergedVisible && st.visible)) swapOk = false;
        const sh = tiles.shardState(tile);
        pieces = sh.pieces;
        if (r.crackStage >= D.rattleMinStage && !(sh.rattle > 0)) rattleOk = false;
        if (r.crackStage < D.rattleMinStage && sh.rattle > 0) rattleOk = false;
        const s = r.crackStage / D.stageCount;
        if (r.residualGlow !== evaluateResidualGlow(s, D.glowStartFactor, D.glowFullFactor)) glowOk = false;
        if (r.crackStage <= D.dustOnlyMaxStage && r.residualGlow !== 0) glowOk = false;
        if ((r.crackStage >= D.smokeMinStage) !== tiles.smokingCount > 0) smokeOk = false;
        run(sim, 0.9);
        const after = tiles.shardState(tile);
        if (Math.abs(after.spread - after.targetSpread) > 2e-4) spreadOk = false;
        if (Math.abs(after.tiltRad - after.targetTiltRad) > 2e-3) tiltOk = false;
        if (after.spread <= prevSpread) spreadOk = false;
        prevSpread = after.spread;
        if (r.crackStage <= 3) early = Math.max(early, after.spread);
      }
      t.equal(`${c.name}: stage 순서`, stages.join(','), c.expect);
      t.check(`${c.name}: stage ≥ 1부터 통합본 숨김 + 하위 조각 3~4개 스왑`, swapOk && pieces >= 3 && pieces <= 4, `${pieces}조각`);
      t.check(`${c.name}: 조각 벌어짐 = ${D.maxSpreadMeters}·s^${D.spreadExponent} (단조 증가)`, spreadOk, `마지막 ${(prevSpread * 1000).toFixed(1)}mm`);
      t.check(`${c.name}: 조각 기울기 = ${D.maxTiltDeg}°·s^${D.tiltExponent}`, tiltOk);
      // stage 3(비율 0.3) 벌어짐은 stage 9(0.9)의 0.3배 이하 — 초기 균열은 밀착 실금으로 읽힌다
      const nine = evaluateShardSpread(0.9, D.maxSpreadMeters, D.spreadExponent);
      if (stages.some((x) => x <= 3)) t.check(`${c.name}: stage 1~3은 밀착 실금 (stage 9 벌어짐의 0.3배 이하)`, early <= nine * 0.3, `${(early * 1000).toFixed(2)}mm / ${(nine * 1000).toFixed(1)}mm`);
      t.check(`${c.name}: 잔열 = s < 0.4 ? 0 : smoothstep(0.4, 0.9, s)`, glowOk);
      t.check(`${c.name}: stage 8~9만 덜그럭`, rattleOk);
      t.check(`${c.name}: stage 6~9만 열기 연기`, smokeOk);
      // 완파: 그 조각들이 물리 파편으로 → 바깥·위로
      const launched = tiles.lastShatterPieces;
      t.check(`${c.name}: 완파 → 조각 ${pieces || '3~4'}개 그대로 물리 파편`, launched >= 3 && launched <= 4 && (pieces === 0 || launched === pieces), `${launched}개`);
      const cx = tile.placement.x;
      const cz = tile.placement.z;
      const start = tiles.shardSwap.fragmentPositions().slice(-launched);
      run(sim, 0.25);
      const moved = tiles.shardSwap.fragmentPositions().slice(-launched);
      const outward = moved.every((m, i) => Math.hypot(m.x - cx, m.z - cz) > Math.hypot(start[i].x - cx, start[i].z - cz) + 0.05);
      t.check(`${c.name}: 파편이 outwardDir로 바깥으로 튐`, outward, moved.map((m) => Math.hypot(m.x - cx, m.z - cz).toFixed(2)).join('/'));
      t.check(`${c.name}: 파편이 위로 튐`, moved.some((m, i) => m.y > start[i].y + 0.05));
      const st = tiles.instanceState(tile);
      t.check(`${c.name}: 완파 뒤 통합본·조각 모두 사라짐 (토양 노출)`, !st.visible && !st.swapped);
      const ev = sim.cleared.find((e) => e.tileId === tile.nodeId);
      t.check(`${c.name}: TileClearedEvent(canGrowGrass true) → CLEARED_SOIL`, !!ev && ev.canGrowGrass && sim.ex.tileRegistry.get(tile.nodeId)!.surfaceState === 'CLEARED_SOIL');
    }
    run(sim, D.fragmentLifetimeSec + D.fragmentFadeSec + 0.1);
    t.equal('파편 수명 뒤 정리 (물리 물체 0)', tiles.shardSwap.fragmentCount, 0);
    t.equal('스왑된 돌 = 지금 피해 입은 돌만 (완파 뒤 0)', tiles.shardSwap.swappedCount, 0);
  });
  return finishTest('8', '체력 비율 10단계 파괴 (stage 수식 · 지연 조각 스왑 · 벌어짐/기울기 · 잔열 · 완파 물리 파편)', t);
}

// ───────────── 9. 해머 타격감 (영상 반영: 4단계 스윙 · 막타 차등 · FOV 줌 펀치 · 바닥 섬광 · 들썩임 · 칼라 증기) ─────────────
function testHammerFeel(): TestResult {
  const t = new TestCase();
  t.run('9', () => {
    const J = chisel.impactJuice;
    const W = chisel.hammerSwing;
    const TLc = chisel.hammerTimeline;
    t.check('막타 히트스톱 ≥ 일반 × 1.5', TLc.hitstopShatterSec >= TLc.hitstopCrackSec * 1.5, `${TLc.hitstopCrackSec}s → ${TLc.hitstopShatterSec}s`);
    t.check(`막타 FOV 펀치 ≥ 일반 × 1.5 (−${J.fovStrikePunchDeg}° → −${J.fovShatterPunchDeg}°)`, J.fovStrikePunchDeg > 0 && J.fovShatterPunchDeg >= J.fovStrikePunchDeg * 1.5 - 1e-9);
    t.check('막타 카메라 밀림 배율 ≥ 1.5', J.shatterPunchScale >= 1.5, `×${J.shatterPunchScale}`);
    t.check('swingPower 막타 1.35', W.shatterSwingPower === 1.35);
    t.check('내리꽂기 easeIn t³ (t = 0.5 → 0.125)', Math.abs(HammerEasing.easeInCubic(0.5) - 0.125) < 1e-12);

    // ── 뷰모델 단독: ① 들기 → ② 정점 멈칫 → ③ 내리꽂기 → ④ 박힘 + 묵직한 뽑기 ──
    const vm = new DroneViewmodel(droneConfig);
    const still = { yawRate: 0, pitchRate: 0, localVelocityX: 0, localVelocityZ: 0, maxSpeed: 1, timeSec: 0 };
    const step = (sec: number) => {
      const n = Math.max(1, Math.round(sec / (1 / 240)));
      for (let i = 0; i < n; i++) vm.update(sec / n, still);
    };
    const REST = vm.getState().restPitch;
    const windup = 0.13;
    const strike = 0.06;
    const rise = (windup * W.windupRiseSec) / (W.windupRiseSec + W.apexHoldSec);
    vm.beginHammerSwing('right', windup, strike, false);
    step(rise);
    let s = vm.getState();
    t.near('① 들기 끝: swingPitch = REST + 0.55', s.rightSwingPitch, REST + 0.55, 1e-3);
    const apexStart = s.rightPose.pitch;
    step((windup - rise) * 0.9);
    s = vm.getState();
    t.check('② 정점 멈칫: 거의 그대로 (≤ 0.03rad)', s.rightPhase === 'windup' && Math.abs(s.rightPose.pitch - apexStart) <= 0.03, `${(s.rightPose.pitch - apexStart).toFixed(4)}rad`);
    step((windup - rise) * 0.1 + strike * 0.5);
    s = vm.getState();
    const apex = REST + 0.55;
    const half = (apex - s.rightSwingPitch) / (apex - (REST - 0.88));
    t.check('③ 내리꽂기 절반 시간에 진행 ≈ 0.125 (t³)', s.rightPhase === 'strike' && half > 0.08 && half < 0.2, half.toFixed(3));
    vm.triggerStrikeRecoil('right', false);
    s = vm.getState();
    t.near('③ 일반 타격: swingPower 1.0, 바닥 pitch = REST − 0.88', s.rightSwingPitch, REST - 0.88, 1e-9);
    t.equal('일반 swingPower', s.rightSwingPower, 1);
    vm.beginHammerRecovery('right', 0.535, 'crack');
    step(0.02);
    s = vm.getState();
    t.check('④ 히트스톱 직후 잠깐 박힌 채 (pitch 변화 < 0.02)', Math.abs(s.rightPose.pitch - (REST - 0.88)) < 0.02, s.rightPose.pitch.toFixed(3));
    step(0.03);
    const jets = vm.getState().steamJets;
    t.check('타격 직후(0.05s) 칼라 양옆 증기 좌우로 분사', jets.left >= 8 && jets.right >= 8, `왼 ${jets.left} / 오 ${jets.right}`);
    step(W.pullOutSec - 0.05);
    s = vm.getState();
    t.check(`④ ${W.pullOutSec}s 안에 묵직하게 뽑혀 대기 pitch로`, Math.abs(s.rightPose.pitch - REST) < 0.05, `${s.rightPose.pitch.toFixed(3)} / ${REST}`);
    step(0.4);
    t.equal('복귀 후 대기', vm.getState().rightPhase, 'idle');
    // 막타: 더 높이 들고 정점에서 더 오래 멈칫, swingPower 1.35
    vm.beginHammerSwing('right', windup, strike, true);
    const riseS = (windup * W.windupRiseSec) / (W.windupRiseSec + W.apexHoldShatterSec);
    step(riseS);
    s = vm.getState();
    t.near('막타 들기: REST + 0.55 × 1.35 (더 높이)', s.rightSwingPitch, REST + 0.55 * 1.35, 1e-3);
    t.check('막타 정점 멈칫이 더 길다 (0.08 : 0.05)', windup - riseS > windup - rise, `${(windup - riseS).toFixed(3)}s > ${(windup - rise).toFixed(3)}s`);
    step(windup - riseS + strike);
    vm.triggerStrikeRecoil('right', true);
    s = vm.getState();
    t.equal('막타 triggerStrikeRecoil → swingPower 1.35', s.rightSwingPower, 1.35);
    t.near('막타 바닥 pitch = REST − 0.88 × 1.35', s.rightSwingPitch, REST - 0.88 * 1.35, 1e-9);
    vm.beginHammerRecovery('right', 0.51, 'shatter');
    step(0.9);
    vm.dispose();

    // ── 게임 안: 카메라 FOV 줌 펀치 · 밀림 · 히트스톱 · 바닥 섬광 · 들썩임 ──
    const sim = createSim();
    sim.rig.cameraRig.punchRecoveryLambda = J.punchRecoveryLambda;
    sim.rig.cameraRig.fovSpringDampingRatio = J.fovSpringDampingRatio;
    const cam = sim.rig.cameraRig;
    const tool = sim.kit.tool;
    const tiles = sim.ex.tiles;
    teleport(sim, 4.5, -18.5, 0, -18);
    const tile = tool.currentTarget!.node as CrustTile;
    t.check('일반 돌 조준', tile.targetKind === 'tile', tile.nodeId);
    const flashBefore = sim.kit.vfx.groundFlashState.count;
    // 들기 동안 FOV가 넓어지는지 (+2°), 타격 순간 −6°
    let widen = 0;
    const strikes0 = tool.stats.strikes;
    tool.triggerPrimaryStrike();
    let guard = 0;
    while (tool.stats.strikes === strikes0 && guard++ < 120) {
      widen = Math.max(widen, cam.fovOffsetDeg);
      frame(sim);
    }
    t.near(`들기: FOV +${J.fovWindupWidenDeg}° 살짝 넓어짐`, widen, J.fovWindupWidenDeg, 0.25);
    t.near(`일반 타격: FOV −${J.fovStrikePunchDeg}° 순간 조임`, cam.fovOffsetDeg, -J.fovStrikePunchDeg, 0.3);
    t.near('일반 히트스톱 0.025s', sim.kit.hitStop.lastDurationSec, TLc.hitstopCrackSec, 1e-12);
    const backCrack = cam.impactPunch.backMeters;
    const gf = sim.kit.vfx.groundFlashState;
    t.check('바닥 임팩트 섬광 켜짐', gf.count === flashBefore + 1 && gf.active >= 1, JSON.stringify(gf));
    // 들썩임: 맞은 돌 −0.06m, 주변 1~2칸 +0.03m 탄성 바운스
    t.check(`맞은 돌 순간 ${J.tileBounceCenterMeters}m 푹 꺼짐`, tiles.bounceState(tile).y <= J.tileBounceCenterMeters * 0.85, tiles.bounceState(tile).y.toFixed(4));
    const R = J.tileBounceNeighborRadiusMeters;
    const near = tiles.targetsWithin(tile.basePosition, R + 0.4, tile).filter((n) => Math.hypot(n.placement.x - tile.placement.x, n.placement.z - tile.placement.z) <= R);
    const far = tiles.targetsWithin(tile.basePosition, R + 1.2, tile).filter((n) => Math.hypot(n.placement.x - tile.placement.x, n.placement.z - tile.placement.z) > R + 0.3);
    const peaks = new Map<CrustTile, number>();
    let minCenter = 0;
    let fovMin = 0;
    let fovOvershoot = 0;
    run(sim, 0.45, () => {
      for (const n of near) peaks.set(n, Math.max(peaks.get(n) ?? 0, tiles.bounceState(n).y));
      minCenter = Math.min(minCenter, tiles.bounceState(tile).y);
      fovMin = Math.min(fovMin, cam.fovOffsetDeg);
      fovOvershoot = Math.max(fovOvershoot, cam.fovOffsetDeg);
    });
    t.check('섬광 0.08s 뒤 꺼짐', sim.kit.vfx.groundFlashState.active === 0);
    const pk = [...peaks.values()];
    t.check(`주변 돌 ${near.length}개 (1~2칸, ${R}m 안)`, near.length >= 4, `${near.length}개`);
    t.check(`주변 돌 모두 위로 들썩임 (최고 +${J.tileBounceNeighborMeters}m)`, pk.every((y) => y > J.tileBounceNeighborMeters * 0.4) && Math.max(...pk) <= J.tileBounceNeighborMeters + 0.002, `${(Math.min(...pk) * 1000).toFixed(1)} ~ ${(Math.max(...pk) * 1000).toFixed(1)}mm`);
    t.check('반경 밖 돌은 그대로', far.length > 0 && far.every((n) => tiles.bounceState(n).y === 0 && !tiles.bounceState(n).pending), `${far.length}개`);
    t.check('FOV 탄성 복귀 (0으로 수렴)', Math.abs(fovMin) >= J.fovStrikePunchDeg * 0.5 && fovOvershoot >= 0, `최소 ${fovMin.toFixed(2)}° / 되튐 +${fovOvershoot.toFixed(2)}°`);
    run(sim, 1.6);
    t.check('들썩임 복귀 (모두 0)', [tile, ...near].every((n) => n.isShattered || tiles.bounceState(n).y === 0));
    t.near('FOV 복귀 0', cam.fovOffsetDeg, 0, 1e-3);
    // 막타까지
    waitReady(sim);
    let hits = 0;
    while (!tile.isShattered && hits++ < 8) {
      strikeNow(sim);
      if (!tile.isShattered) {
        run(sim, 1.6);
        waitReady(sim);
      }
    }
    t.check('막타로 파괴', tile.isShattered);
    t.near(`막타: FOV −${J.fovShatterPunchDeg}° 순간 조임`, cam.fovOffsetDeg, -J.fovShatterPunchDeg, 0.3);
    t.near('막타 히트스톱 0.05s (일반의 2배)', sim.kit.hitStop.lastDurationSec, TLc.hitstopShatterSec, 1e-12);
    const backShatter = cam.impactPunch.backMeters;
    t.check('막타 카메라 밀림 ≥ 일반 × 1.5', backShatter >= backCrack * 1.5 - 1e-9, `${(backCrack * 1000).toFixed(1)}mm → ${(backShatter * 1000).toFixed(1)}mm`);
    let nb = 0;
    run(sim, 0.3, () => {
      nb = Math.max(nb, ...near.filter((n) => !n.isShattered).map((n) => tiles.bounceState(n).y));
    });
    t.check('막타에도 주변 돌 들썩임', nb > J.tileBounceNeighborMeters * 0.4, `${(nb * 1000).toFixed(1)}mm`);
    t.check('막타 바닥 섬광 (파괴 버스트)', sim.kit.vfx.groundFlashState.count >= flashBefore + 3);
    t.check(`fovMin 기록 (${fovMin.toFixed(2)}°)`, fovMin <= -J.fovStrikePunchDeg * 0.7);
  });
  return finishTest('9', '해머 타격감 (4단계 스윙 · 막타 1.35 · FOV −6°/−9° · 1.5배 펀치 · 바닥 섬광 · 들썩임 · 칼라 증기)', t);
}

export async function runOverhaulVerification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testTileCoverage(), testClimb(), testTileCleared(), testTimeline(), testJuice(), testAimAssist(), testConfigs(), testTenStageDestruction(), testHammerFeel()];
  return buildReport('대규모 개편: 지각 타일·일체형 해머·HUD·콘솔 유도 검증', tests, output);
}
