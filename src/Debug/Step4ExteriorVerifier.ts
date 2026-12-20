/**
 * Step 4 외부 화산 서브존·파츠·게이지 리스크-리턴 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 드론 리그 + 채굴 키트 + 외부 탐사(지형·파츠·게이지·스캐너·귀환)를 고정 틱으로 돌려 수치로 확인한다.
 *  1. 해치 0m → 160m 주행: 구역 1-A → 1-B → 1-C 전환·열기 연출값, 지면 기복 ≤ 0.14m, 안테나 유도등(1.2Hz)이 어디서든 뒤돌면 보임
 *  2. 5개 파츠 수직 단서 2.5~4.0m가 0.8m 눈높이에서 보임 + Q 스캔: 청록 링 1.1초 확장·핑·거리 글자·3.5초·쿨다운
 *  3. 1-C(×2.5) 소모율 = 1-A(×1.0)의 2.5배, 타격 열 부하 +0.45·냉각 1.8/s, 경고 20%·냉각제
 *  4. 정상 귀환: 원자재 + 파츠 1개 → 해치 센서 → 1.5초 제염 → 100% 회수함 이송 → 게이지 100% → BUNKER_FPS
 *  5. 긴급 강제 회수: 원석 10 + Legs, 게이지 0 → 1.2초 신호 두절 → 7개 회수(LossRatio 0.35) → Legs가 [-6.5, 0, -34]에 재스폰 → 2.5초 리포트
 *  + 티어 부족 튕김, 미수거 파츠 원석 재스폰, 설정 교차 검증
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap, SortieReturnEvent, StrikeBlockedEvent, ZoneHeatChangedEvent } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { evaluateGaugeDrainPerSec } from '../Core/Formulas/FormulaEvaluator.ts';
import { GROUPS_DRONE, GROUPS_TRIGGER, QUERY_NODES_ONLY, QUERY_WORLD_AND_NODES, QUERY_WORLD_ONLY, groupsInteract } from '../Core/Physics/CollisionGroups.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig, parseExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import rawParts from '../Data/Configs/exosuit_parts.config.json' with { type: 'json' };
import { loadExteriorZonesConfig, parseExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import rawZones from '../Data/Configs/exterior_zones.config.json' with { type: 'json' };
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { PartLifecycleState, ProcessedCurrencyType, RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { buildBunkerHangar } from '../Bunker/BunkerHangar.ts';
import { loadBunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import { EXTERIOR_DRONE_SPAWN, buildExteriorExpedition, partFieldOrigins } from '../World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';
import { evaluateScanRingRadius } from '../World/Scanner/PartScannerSystem.ts';
import { buildExteriorLayout, buildHeightSamples, evaluateGroundHeight } from '../World/Terrain/ExteriorLayout.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';
import { MAX_TILE_TOP_METERS } from '../Data/Configs/CrustTileConfig.ts';

const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const zonesConfig = loadExteriorZonesConfig();
const partsConfig = loadExosuitPartsConfig();
const effectAt = (id: string, level = 1) => evaluateFormula(findUpgrade(balance, id).effectFormula, level);
const GP = zonesConfig.gaugeFormulaParams;
const SEQ = zonesConfig.returnSequence;

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rig: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly ex: ExteriorExpedition;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly effects: FpvEffectState;
  readonly zoneEvents: ZoneHeatChangedEvent[];
  readonly returnEvents: SortieReturnEvent[];
  readonly blocked: StrikeBlockedEvent[];
  readonly warnings: number[];
  powerLevel: number;
  time: number;
  accumulator: number;
}

let cachedLayout: ReturnType<typeof buildExteriorLayout> | null = null;

function createSim(visuals = false): Sim {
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
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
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
    seed: 11,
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
    visuals,
  });
  scene.add(ex.root);
  // Step 5부터 외부 지형 끝(rearBoundaryZ)에 격납고 벙커가 붙어 있다: 물리 껍데기를 함께 세워 실제 월드와 같은 조건으로 검증한다
  const hangar = buildBunkerHangar({
    rapier: RAPIER, world, bus, config: loadBunkerHangarConfig(), parts, partsConfig, inventory, propParent: scene,
    console: { isHoldingItem: () => false, canLink: () => false, onLinkRequested: () => undefined },
    deny: () => undefined,
    visuals: false,
  });
  scene.add(hangar.root);
  const sim: Sim = {
    world, bus, gsm, rig, kit, ex, cargo, inventory, parts, effects,
    zoneEvents: [], returnEvents: [], blocked: [], warnings: [],
    powerLevel: 1, time: 0, accumulator: 0,
  };
  bus.subscribe('ZoneHeatChanged', (e) => sim.zoneEvents.push(e));
  bus.subscribe('SortieReturn', (e) => sim.returnEvents.push(e));
  bus.subscribe('StrikeBlocked', (e) => sim.blocked.push(e));
  bus.subscribe('GaugeWarningEntered', (e) => sim.warnings.push(e.ratio));
  kit.tool.setUpgradeLevel(1, 1);
  rigs.activate(RigStage.Stage1_Drone, EXTERIOR_DRONE_SPAWN);
  gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
  gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  world.step();
  return sim;
}

/** 렌더 프레임 한 번 (main.ts 루프와 같은 순서). */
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
  sim.effects.update(realDt, sim.time);
  sim.time += simDt;
}

function run(sim: Sim, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    if (each?.() === true) return;
  }
}

function teleport(sim: Sim, x: number, z: number, yawDeg = 0, pitchDeg = 0): void {
  sim.rig.activateRig({ position: { x, y: evaluateGroundHeight(zonesConfig, x, z), z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
  sim.rig.setMovementEnabled(sim.gsm.current === GameState.DRONE_SORTIE_FPV);
  sim.world.step();
}

function loadTestCargo(sim: Sim, slag: number, partId: 'Legs' | null): void {
  sim.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, slag, 1);
  if (partId) {
    sim.cargo.tryAddPart(partId);
    sim.parts.transition(partId, PartLifecycleState.InDroneCargo);
    sim.ex.partField.nodeFor(partId).retire();
  }
}

/** 눈 → 목표 사이를 지형(+노드)이 가리는가. */
function lineOfSight(sim: Sim, from: THREE.Vector3, to: THREE.Vector3, filter = QUERY_WORLD_ONLY, ignoreLast = 0.05): boolean {
  const dir = to.clone().sub(from);
  const dist = dir.length();
  dir.normalize();
  const hit = sim.world.castRay(new RAPIER.Ray(from, dir), dist - ignoreLast, true, undefined, filter);
  return hit === null;
}

// ───────────── 1. 0 → 160m 주행: 구역 대비·열기 전환·안테나 유도등 ─────────────
function testTraverse(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim(true);
    // 렌더 프레임 = 시뮬레이션 프레임: 해치 패드에서 −Z로 똑바로 주행 (중앙 개척로)
    sim.rig.cameraRig.setLook(0, 0);
    sim.rig.setMoveInput({ forward: 1, right: 0 });
    const zoneLog: Array<{ id: string; z: number }> = [];
    let maxEyeJump = 0;
    frame(sim);
    let lastEye = sim.rig.cameraRig.lastTelemetry.cameraY;
    let minGroundGap = Infinity;
    let maxGroundGap = -Infinity;
    let gapSum = 0;
    let gapCount = 0;
    const heatAt: Record<string, number> = {};
    run(sim, 40, () => {
      sim.rig.setMoveInput({ forward: 1, right: 0 });
      const z = sim.rig.interpolatedPosition.z;
      const id = sim.ex.zones.current.zoneId;
      if (zoneLog.at(-1)?.id !== id) zoneLog.push({ id, z });
      const tel = sim.rig.cameraRig.lastTelemetry;
      maxEyeJump = Math.max(maxEyeJump, Math.abs(tel.cameraY - lastEye));
      lastEye = tel.cameraY;
      const gap = tel.smoothedEyeY - sim.rig.interpolatedGroundY;
      if (z < -6) {
        minGroundGap = Math.min(minGroundGap, gap);
        maxGroundGap = Math.max(maxGroundGap, gap);
        gapSum += gap;
        gapCount++;
      }
      heatAt[id] = sim.effects.heat;
      return z <= -158;
    });
    const endZ = sim.rig.interpolatedPosition.z;
    t.check('개척로가 막히지 않고 −158m까지 주행', endZ <= -158, `z = ${endZ.toFixed(2)}`);
    t.equal('구역 순서 1-A → 1-B → 1-C', zoneLog.map((l) => l.id).join('>'), 'ZONE_1A>ZONE_1B>ZONE_1C');
    t.near('1-B 진입 z ≈ −45', zoneLog[1]?.z ?? 0, -45, 0.2);
    t.near('1-C 진입 z ≈ −100', zoneLog[2]?.z ?? 0, -100, 0.2);
    const evs = sim.zoneEvents.filter((e) => e.zoneId.startsWith('ZONE_'));
    t.check('ZoneHeatChanged 구역별 열기 배율 1.0 / 1.6 / 2.5', ['ZONE_1A:1', 'ZONE_1B:1.6', 'ZONE_1C:2.5'].every((k) => evs.some((e) => `${e.zoneId}:${e.heatMultiplier}` === k)), evs.map((e) => `${e.zoneId}×${e.heatMultiplier}`).join(', '));
    t.near('1-A uHeatIntensity = ambient 0.0', heatAt.ZONE_1A ?? -1, 0, 0.02);
    t.near('1-B uHeatIntensity → ambient 0.28', heatAt.ZONE_1B ?? -1, 0.28, 0.02);
    t.near('1-C uHeatIntensity → ambient 0.65 (용암 균열 열기)', heatAt.ZONE_1C ?? -1, 0.65, 0.02);
    // 대규모 개편: 바닥이 지각 타일(0.20~0.26m, ±0.03m 들쭉날쭉)로 덮여 발밑 높이가 타일마다 바뀐다.
    // 카메라는 단차를 댐핑+상하 속도 상한으로 흡수하므로, 평균 눈높이 0.8m ± 2cm + 순간 편차는 타일 최대 단차 이내를 본다.
    const eye = droneConfig.eyeHeightMeters;
    const meanGap = gapSum / Math.max(1, gapCount);
    t.near('평균 눈높이 0.8m 유지 (타일 단차 위에서도 ± 2cm)', meanGap, eye, 0.02);
    t.check(`순간 눈높이 편차 ≤ 타일 최대 단차 ${MAX_TILE_TOP_METERS + 0.03}m (타일에 파묻히지 않음)`, minGroundGap > eye - (MAX_TILE_TOP_METERS + 0.03) && maxGroundGap < eye + (MAX_TILE_TOP_METERS + 0.03), `${minGroundGap.toFixed(4)} ~ ${maxGroundGap.toFixed(4)}`);
    t.check('프레임당 카메라 높이 변화 < 1.5cm (댐핑 + 상하 속도 상한으로 단차 흡수)', maxEyeJump < 0.015, `${maxEyeJump.toFixed(4)} m`);

    // 지형 기복: 격자 전체의 최고-최저 차
    const heights = buildHeightSamples(zonesConfig, cachedLayout!.grid);
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of heights) {
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    t.check('지표 미세 기복 최고-최저 ≤ 0.14m', hi - lo <= 0.14, `${(hi - lo).toFixed(4)} m`);

    // 안테나 유도등: 1.2Hz 점멸, 뒤돌면 어디서든 시야에 들어온다
    const beacons = sim.ex.world.beacons;
    t.equal('유도등 2개 (꼭대기·중간)', beacons.length, 2);
    t.check('유도등 안개 무시 + 화면 고정 크기', beacons.every((b) => b.material.fog === false && b.material.sizeAttenuation === false));
    const period = 1 / zonesConfig.landmarks.beaconBlinkHz;
    t.check('점멸 1.2Hz: 반주기마다 켜짐/꺼짐', sim.ex.world.beaconOn(period * 0.25) && !sim.ex.world.beaconOn(period * 0.75) && sim.ex.world.beaconOn(period * 1.25));
    const camera = new THREE.PerspectiveCamera(droneConfig.camera.fovDeg, 16 / 9, 0.03, 900);
    camera.rotation.order = 'YXZ';
    const lm = zonesConfig.landmarks;
    // Step 5: 안테나는 격납고 지붕(bunkerAntennaBaseY) 위에 선다 → 유도등 스프라이트의 실제 월드 위치를 쓴다
    sim.ex.root.updateMatrixWorld(true);
    const [top, mid] = beacons.map((b) => b.getWorldPosition(new THREE.Vector3())).sort((a, b) => b.y - a.y);
    t.check('유도등이 격납고 지붕 위에 있음', mid.y > lm.bunkerAntennaBaseY && top.y > mid.y, `중간 ${mid.y.toFixed(2)} / 꼭대기 ${top.y.toFixed(2)} m (지붕 ${lm.bunkerAntennaBaseY} m)`);
    const samples = [-12, -30, -60, -95, -130, -158];
    const visible: string[] = [];
    for (const z of samples) {
      for (const x of [-8, 0, 8]) {
        const eye = new THREE.Vector3(x, evaluateGroundHeight(zonesConfig, x, z) + droneConfig.eyeHeightMeters, z);
        camera.position.copy(eye);
        // 뒤돌아(해치 쪽, +Z) 본다: 가까우면 지붕 위 안테나를 향해 고개를 든다 (드론 최대 Pitch 안에서, 꼭대기~중간 사이 중앙)
        const aim = top.clone().add(mid).multiplyScalar(0.5);
        const flat = Math.hypot(aim.x - eye.x, aim.z - eye.z);
        const pitch = Math.min(Math.atan2(aim.y - eye.y, flat), THREE.MathUtils.degToRad(droneConfig.camera.maxPitchDeg));
        camera.rotation.set(Math.max(0, pitch), Math.atan2(eye.x - top.x, eye.z - top.z), 0);
        camera.updateMatrixWorld(true);
        const ok = [top, mid].some((b) => {
          const p = b.clone().project(camera);
          return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1 && lineOfSight(sim, eye, b);
        });
        if (ok) visible.push(`${x},${z}`);
      }
    }
    const missing = samples.flatMap((z) => [-8, 0, 8].map((x) => `${x},${z}`)).filter((k) => !visible.includes(k));
    t.check('뒤돌면 18개 지점 모두에서 유도등이 화면 안·시야 확보', missing.length === 0, missing.length ? `안 보임: ${missing.join(' / ')}` : `${visible.length}/18`);
  });
  return finishTest('1', '0 → 160m 주행: 구역 대비·열기 균열 전환·안테나 유도등', t);
}

// ───────────── 2. 파츠 수직 단서 + 스캐너 ─────────────
function testCluesAndScanner(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    for (const p of partsConfig.parts) {
      const node = sim.ex.partField.nodeFor(p.partId);
      // 수정사항 #2: 돔·수직 단서 없이 지면 −0.05 ~ +0.02에 묻혀 셀 아래 숨는다
      const base = node.basePosition;
      const ground = evaluateGroundHeight(zonesConfig, base.x, base.z);
      t.check(`${p.partId} 몸체 y ${(base.y - ground).toFixed(2)} ~ +${(base.y - ground + node.type.heightMeters).toFixed(2)} (−0.05 ~ +0.02)`, Math.abs(base.y - ground + 0.05) < 1e-6 && base.y - ground + node.type.heightMeters <= 0.0201);
      t.check(`${p.partId} 처음엔 묻혀 있음 (드러남 X · 충돌체 꺼짐)`, !node.isRevealed && !node.collider.isEnabled());
      t.check(`${p.partId} 노드가 설정 좌표에 묻힘`, Math.abs(base.x - p.spawnPosition[0]) < 1e-9 && Math.abs(base.z - p.spawnPosition[2]) < 1e-9);
      t.equal(`${p.partId} 내구도·요구 티어 = 설정`, `${node.maxDurability}/${node.requiredToolTier}`, `${p.shellDurability}/${p.requiredChiselTier}`);
    }

    // 스캐너: Legs(−6.5, −34) 앞 18m에서 Q
    const legs = sim.ex.partField.nodeFor('Legs');
    teleport(sim, legs.basePosition.x + 3, legs.basePosition.z + 17.7, 0);
    run(sim, 0.2);
    const pos = sim.rig.interpolatedPosition.clone();
    const radius = effectAt('PartScannerRange');
    t.equal('스캔 반경 = PartScannerRange Lv1 = 28m', radius, zonesConfig.scanner.baseScanRadiusMeters);
    t.check('Q 스캔 발동', sim.ex.director.scan(pos));
    t.check('쿨다운 2.5초 동안 재발동 불가', !sim.ex.director.scan(pos), `남은 ${sim.ex.scanner.cooldownRemaining.toFixed(2)}s`);
    const scheduled = sim.ex.scanner.activePings;
    t.check('반경 안 Legs 신호 예약', scheduled.some((p) => p.nodeId === 'PART_Legs'));
    t.check('반경 밖 파츠(흉부 장갑 −68m)는 없음', !scheduled.some((p) => p.nodeId === 'PART_ChestArmor'));
    const legsPing = scheduled.find((p) => p.nodeId === 'PART_Legs')!;
    // 링 확장: 0.55초에 이징 반경, 1.1초에 28m
    run(sim, 0.55);
    t.near('0.55초 링 반경 = 28 × (1 − 0.5³)', sim.ex.scanner.currentRingRadius, evaluateScanRingRadius(0.55, 1.1, 28), 0.6);
    run(sim, 0.53);
    t.near('1.1초에 링 반경 28m 도달', evaluateScanRingRadius(1.1, zonesConfig.scanner.pulseExpandDurationSec, radius), radius, 1e-9);
    const vis = sim.ex.scanner.visiblePings().find((p) => p.nodeId === 'PART_Legs');
    t.check('링이 닿은 뒤 Legs 핑 표시', !!vis);
    const dist = Math.round(Math.hypot(legs.basePosition.x - sim.rig.interpolatedPosition.x, legs.basePosition.z - sim.rig.interpolatedPosition.z));
    t.check('파츠 핑은 글자 없음 (방향·근접도만 토스트로)', !vis?.label, `${vis?.label}`);
    t.equal('드론-파츠 거리 18m', dist, 18);
    t.near('핑 유지 = 3.5초', legsPing.expireAtSec - legsPing.revealAtSec, zonesConfig.scanner.pingHighlightDurationSec, 1e-9);
    run(sim, legsPing.expireAtSec - sim.time + 0.05);
    t.check('3.5초 뒤 핑 사라짐', !sim.ex.scanner.visiblePings().some((p) => p.nodeId === 'PART_Legs'));
    t.check('쿨다운 뒤 재발동 가능', sim.ex.director.scan(sim.rig.interpolatedPosition));

    // 1-C 마그마 결정 신호
    teleport(sim, 0, -128, 0);
    run(sim, 2.6);
    sim.ex.director.scan(sim.rig.interpolatedPosition);
    t.check('1-C 스캔: 마그마 결정 신호 포함', sim.ex.scanner.activePings.some((p) => p.kind === 'magma'), `${sim.ex.scanner.activePings.filter((p) => p.kind === 'magma').length}개`);
    t.check('1-C 스캔: 헬멧 바이저 파츠 신호 포함', sim.ex.scanner.activePings.some((p) => p.nodeId === 'PART_HelmetVisor'));
  });
  return finishTest('2', '파츠 수직 단서 식별 + Q 스캐너 청록 파동·핑', t);
}

// ───────────── 3. 구역 열기 배율 소모율·타격 열 부하·경고·냉각제 ─────────────
function testDrain(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const measure = (x: number, z: number, seconds: number): number => {
      teleport(sim, x, z, 0);
      sim.ex.gauge.resetToFull();
      run(sim, 0.05);
      const before = sim.ex.gauge.currentGauge;
      run(sim, seconds);
      return (before - sim.ex.gauge.currentGauge) / seconds;
    };
    const rateA = measure(0, -20, 8);
    const rateC = measure(0, -130, 8);
    const cr = effectAt('ThermalCooling');
    t.near('1-A 소모율 = 1.25 × 1.0 / (1 + 0)', rateA, evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 1.0, cr), 1e-6);
    t.near('1-C 소모율 = 1.25 × 2.5 / (1 + 0)', rateC, evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 2.5, cr), 1e-6);
    t.near('1-C / 1-A 비율 = 2.5 (수식 비율)', rateC / rateA, 2.5, 1e-6);
    t.near('1-B 소모율 = 1.25 × 1.6', measure(0, -70, 4), GP.baseDrainPerSec * 1.6, 1e-6);
    t.near('냉각 업그레이드 Lv3: 1-C 소모율 = base × 2.5 / (1 + 0.5)', evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 2.5, effectAt('ThermalCooling', 3)), (GP.baseDrainPerSec * 2.5) / 1.5, 1e-9);

    // 타격 열 부하: 한 번 = +0.45, 프레임마다 −1.8·dt, 총 소모에 반영
    teleport(sim, 0, -130, 0, -20);
    sim.ex.gauge.resetToFull();
    run(sim, 0.1);
    const h0 = sim.ex.gauge.currentHeatLoad;
    const strikes: number[] = [];
    const unsub = sim.kit.tool.onStrikeExecuted.subscribe(() => strikes.push(sim.ex.gauge.currentHeatLoad));
    // 해머: 클릭 → 장전 A + 스매시 B 뒤 판정. 판정 순간의 열 부하를 기록한다
    sim.kit.tool.triggerPrimaryStrike();
    run(sim, 1, () => strikes.length > 0);
    unsub();
    t.equal('타격 1회 발생', strikes.length, 1);
    t.near('타격 1회 열 부하 +0.45', (strikes[0] ?? 0) - h0, GP.actionHeatCostPerStrike, 1e-9);
    // 재장전이 끝날 때까지 기다린 뒤, 30번 연속 타격으로 열 부하를 쌓는다 (허공 타격도 모터가 돈다)
    run(sim, sim.kit.tool.stats.intervalSec + 0.1);
    const hBase = sim.ex.gauge.currentHeatLoad;
    for (let i = 0; i < 30; i++) sim.ex.director.onStrike();
    const heat = sim.ex.gauge.currentHeatLoad;
    t.near('누적 열 부하 = 직전 + 30 × 0.45', heat - hBase, 30 * GP.actionHeatCostPerStrike, 1e-6);
    const g0 = sim.ex.gauge.currentGauge;
    run(sim, 1);
    const heat1 = sim.ex.gauge.currentHeatLoad;
    t.near('1초 자연 냉각 −1.8', heat - heat1, GP.heatDecayPerSec * 1, 1e-6);
    // 1초 동안 열 부하가 선형으로 줄었으므로 평균 열 부하로 적분
    const expectedDrain = (evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 2.5, cr) + (((heat + heat1) / 2) / 100) * GP.baseDrainPerSec * GP.heatToDrainMultiplier) * 1;
    t.near('열 부하 반영 총 소모 = Env + (Heat/100)·1.25·0.35', g0 - sim.ex.gauge.currentGauge, expectedDrain, 1e-3);
    t.check('열 부하가 있으면 같은 구역에서 더 빨리 닳음', sim.ex.gauge.lastDrain.heatDrainPerSec > 0, `${sim.ex.gauge.lastDrain.heatDrainPerSec.toFixed(4)}/s`);

    // 경고 20%
    sim.ex.gauge.debugSetGauge(sim.ex.gauge.maxGauge * 0.21);
    const warnBefore = sim.warnings.length;
    run(sim, 1.2);
    t.equal('20% 아래로 내려가는 순간 경고 1회', sim.warnings.length - warnBefore, 1);
    t.check('경고 상태', sim.ex.gauge.isWarningState);
    t.near('경고 uHeatIntensity = max(0.65, 0.55) = 0.65 (1-C)', sim.effects.heat, 0.65, 0.02);
    teleport(sim, 0, -20, 0);
    run(sim, 2.5);
    t.near('1-A 경고 uHeatIntensity = max(0, 0.55)', sim.effects.heat, droneConfig.fpv.warningHeatIntensity, 1e-6);
    // 마지막 프레임의 효과 갱신 시각 = 시간 증가 직전
    t.near('uWarningPulse = 0.5 + 0.5·sin(8t)', sim.effects.pulse, 0.5 + 0.5 * Math.sin((sim.time - DT) * droneConfig.fpv.warningPulseRadPerSec), 1e-6);

    // 냉각제
    const g1 = sim.ex.gauge.currentGauge;
    t.check('카트리지 0개: 냉각제 사용 불가', !sim.ex.director.useCoolant());
    sim.inventory.addCurrency(ProcessedCurrencyType.CoolantCartridge, 2);
    for (let i = 0; i < 20; i++) sim.ex.director.onStrike();
    const heatBefore = sim.ex.gauge.currentHeatLoad;
    t.check('냉각제 사용', sim.ex.director.useCoolant());
    t.near('MaxGauge × 0.45 회복', sim.ex.gauge.currentGauge - g1, Math.min(sim.ex.gauge.maxGauge - g1, sim.ex.gauge.maxGauge * GP.coolantRestoreRatio), 0.05);
    t.near('열 부하 80% 제거', sim.ex.gauge.currentHeatLoad, heatBefore * (1 - GP.coolantHeatClearRatio), 1e-6);
    t.equal('카트리지 1개 소모', sim.inventory.currency(ProcessedCurrencyType.CoolantCartridge), 1);
    run(sim, 0.4);
    t.check('청록 성에 FPV 효과 진행 중', sim.effects.overrides.frost > 0.2, sim.effects.overrides.frost.toFixed(3));
    run(sim, 0.7);
    t.equal('1.0초 뒤 성에 사라짐', sim.effects.overrides.frost, 0);
    sim.ex.gauge.resetToFull();
    t.check('게이지 100%면 냉각제 사용 안 함', !sim.ex.director.useCoolant());
  });
  return finishTest('3', '1-C(×2.5) / 1-A(×1.0) 소모율·타격 열 부하·경고·냉각제', t);
}

// ───────────── 4. 정상 귀환 ─────────────
function testNormalReturn(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const sim = createSim();
    t.check('충돌 그룹: 드론 ↔ 해치 센서 교차', groupsInteract(GROUPS_DRONE, GROUPS_TRIGGER));
    t.check('지면·조준 질의는 센서를 무시', !groupsInteract(QUERY_WORLD_AND_NODES, GROUPS_TRIGGER) && !groupsInteract(QUERY_NODES_ONLY, GROUPS_TRIGGER));
    run(sim, 0.5);
    t.check('출격 직후 해치 위: 센서 안이지만 귀환 잠김', sim.ex.returns.droneInsideSensor() && !sim.ex.returns.isArmed && sim.gsm.current === GameState.DRONE_SORTIE_FPV);
    // 회귀: 해치 위에서 물리 스텝 없이 멀리 순간이동 → 남은 접촉 데이터로 귀환이 잘못 발동하면 안 된다
    sim.rig.activateRig({ position: { x: -3.5, y: 0, z: -16 }, yawRad: 0, pitchRad: 0 });
    sim.rig.setMovementEnabled(true);
    sim.ex.update(DT, DT, sim.time, sim.rig.interpolatedPosition);
    sim.ex.update(DT, DT, sim.time, sim.rig.interpolatedPosition);
    t.equal('순간이동 직후 오래된 센서 접촉으로 귀환 발동 안 함', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    // 원자재 + Legs 파츠를 싣고, 해치에서 8m 나갔다가 돌아온다
    loadTestCargo(sim, 10, 'Legs');
    sim.cargo.tryAddRaw(RawMaterialType.RawObsidian, 2, 2);
    teleport(sim, 0, -8, 180);
    run(sim, 0.2);
    t.check('3m 밖으로 나가면 센서 재무장', sim.ex.returns.isArmed);
    const g = sim.ex.gauge.currentGauge;
    t.check('게이지 > 0', g > 0, g.toFixed(2));
    let enteredAt = -1;
    sim.rig.setMoveInput({ forward: 1, right: 0 });
    run(sim, 6, () => {
      if (sim.gsm.current === GameState.DRONE_SORTIE_FPV) sim.rig.setMoveInput({ forward: 1, right: 0 });
      if (enteredAt < 0 && sim.gsm.current === GameState.DRONE_RETURN_NORMAL) enteredAt = sim.time;
      return enteredAt >= 0;
    });
    t.equal('해치 센서 진입 → DRONE_RETURN_NORMAL', sim.gsm.current, GameState.DRONE_RETURN_NORMAL);
    const p = sim.rig.interpolatedPosition;
    t.check('센서 반경 1.6m 안에서 발동', Math.hypot(p.x, p.z) <= SEQ.hatchTriggerRadiusMeters + droneConfig.collider.capsuleRadius + 0.05, `${Math.hypot(p.x, p.z).toFixed(2)} m`);
    t.check('이동 잠김', !sim.rig.isMovementEnabled);
    t.check('치즐 잠김', !sim.kit.tool.isEnabled);
    run(sim, SEQ.normalDeconDurationSec * 0.5);
    t.check('제염 중: 드론 하강 (카메라 오프셋 < 0)', sim.rig.cameraRig.sequenceOffsetY < -0.2, sim.rig.cameraRig.sequenceOffsetY.toFixed(3));
    t.check('제염 중: FPV 재·열기 노이즈 세척 (wash > 0.4)', sim.effects.overrides.wash > 0.4, sim.effects.overrides.wash.toFixed(3));
    t.equal('제염 중에는 아직 출격 상태 유지 (BUNKER 전)', sim.gsm.current, GameState.DRONE_RETURN_NORMAL);
    run(sim, SEQ.normalDeconDurationSec * 0.5 + 0.05);
    t.equal('1.5초 뒤 BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    const bin = sim.inventory.binSnapshot();
    t.equal('회수함: 화산 슬래그 10 (100%)', bin[RawMaterialType.VolcanicSlag], 10);
    t.equal('회수함: 흑요석 2 (100%)', bin[RawMaterialType.RawObsidian], 2);
    t.equal('Legs: InDroneCargo → InBunkerRecoveryBin', sim.parts.stateOf('Legs'), PartLifecycleState.InBunkerRecoveryBin);
    t.equal('적재함 비움', sim.cargo.currentLoad, 0);
    t.near('게이지 100% 리셋', sim.ex.gauge.normalizedRatio, 1, 1e-12);
    t.equal('열 부하 0', sim.ex.gauge.currentHeatLoad, 0);
    t.equal('FPV 덮어쓰기 해제', sim.effects.overrides.wash + sim.rig.cameraRig.sequenceOffsetY, 0);
    t.equal('이벤트: started → resolved → completed', sim.returnEvents.map((e) => `${e.kind}:${e.phase}`).join(','), 'normal:started,normal:resolved,normal:completed');
    t.check('회수된 Legs 노드는 필드에서 빠짐 (재스폰 없음)', sim.ex.partField.nodeFor('Legs').isShattered);
  });
  return finishTest('4', '정상 귀환: 1.5초 제염 → 100% 이송 → 게이지 100%', t);
}

// ───────────── 5. 긴급 강제 회수 ─────────────
function testEmergencyReturn(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    teleport(sim, 2, -40, 0);
    run(sim, 0.2);
    loadTestCargo(sim, 10, 'Legs');
    t.equal('Legs 화물 적재 (InDroneCargo)', sim.parts.stateOf('Legs'), PartLifecycleState.InDroneCargo);
    t.check('Legs 노드는 필드에서 파쇄 상태', sim.ex.partField.nodeFor('Legs').isShattered);
    sim.ex.gauge.debugSetGauge(0);
    t.equal('게이지 0 → DRONE_RETURN_EMERGENCY', sim.gsm.current, GameState.DRONE_RETURN_EMERGENCY);
    t.check('이동·타격 차단', !sim.rig.isMovementEnabled && !sim.kit.tool.isEnabled);
    const strikesBefore = sim.kit.tool.stats.strikes;
    sim.kit.tool.triggerPrimaryStrike();
    t.equal('강제 회수 중 타격 무시', sim.kit.tool.stats.strikes, strikesBefore);
    run(sim, SEQ.emergencyStaticDurationSec * 0.6);
    t.equal('신호 두절: uWarningPulse = 1.0', sim.effects.pulse, 1);
    t.check('스캔라인 왜곡 급증 (static > 0.6)', sim.effects.overrides.staticAmount > 0.6, sim.effects.overrides.staticAmount.toFixed(3));
    t.equal('1.2초 전에는 아직 회수 처리 전', sim.inventory.binSnapshot()[RawMaterialType.VolcanicSlag] ?? 0, 0);
    run(sim, SEQ.emergencyStaticDurationSec * 0.4 + 0.05);
    t.check('암전 (blackout ≥ 0.8)', sim.effects.overrides.blackout >= 0.8, sim.effects.overrides.blackout.toFixed(3));
    const bin = sim.inventory.binSnapshot();
    const lost = Math.floor(10 * GP.emergencyCargoLossRatio);
    t.equal('손실 = floor(10 × 0.35) = 3', lost, 3);
    t.equal('회수함: 슬래그 7 (6~7 범위)', bin[RawMaterialType.VolcanicSlag], 10 - lost);
    t.equal('리포트 손실 3', sim.ex.returns.report?.lost[RawMaterialType.VolcanicSlag], 3);
    t.equal('Legs → BuriedInField (영구 손실 없음)', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
    const node = sim.ex.partField.nodeFor('Legs');
    t.check('Legs 노드 즉시 재스폰 (파쇄 해제)', !node.isShattered);
    t.check('재스폰 좌표 = [-6.5, 0, -34] (+ 지형 높이)', node.basePosition.x === -6.5 && node.basePosition.z === -34 && Math.abs(node.basePosition.y) < 0.12, `(${node.basePosition.x}, ${node.basePosition.y.toFixed(3)}, ${node.basePosition.z})`);
    t.equal('재스폰 노드 내구도 가득', node.currentDurability, node.maxDurability);
    t.check('재스폰 파츠는 다시 땅에 묻힘 (드러남 해제)', !node.isRevealed);
    t.check('리포트: 파츠 신호 재감지', sim.ex.returns.report?.partsRespawned.some((r) => r.partId === 'Legs') ?? false);
    t.equal('적재함 비움', sim.cargo.currentLoad, 0);
    t.equal('리포트 단계', sim.ex.returns.phase, 'emergencyReport');
    run(sim, SEQ.recoveryReportDurationSec - 0.1);
    t.equal('리포트 2.5초 동안은 아직 회수 화면', sim.gsm.current, GameState.DRONE_RETURN_EMERGENCY);
    run(sim, 0.15);
    t.equal('2.5초 리포트 뒤 BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    t.equal('이벤트 순서', sim.returnEvents.map((e) => `${e.kind}:${e.phase}`).join(','), 'emergency:started,emergency:resolved,emergency:completed');

    // 재출격: 게이지 가득, Legs를 다시 캐서 실을 수 있다 (진행 불능 없음)
    sim.gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
    sim.gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
    t.near('재출격 게이지 100%', sim.ex.gauge.normalizedRatio, 1, 1e-12);
    t.check('재출격: Legs 노드 그대로 매장', !sim.ex.partField.nodeFor('Legs').isShattered);
  });
  return finishTest('5', '긴급 강제 회수: 10개 중 7개 회수 + Legs 원래 좌표 재스폰', t);
}

// ───────────── 6. 티어 부족 튕김 + 미수거 파츠 원석 ─────────────
function testTierBlockAndLooseOre(): TestResult {
  const t = new TestCase();
  t.run('6', () => {
    const sim = createSim();
    // 산소 백팩 (요구 티어 2)을 Tier 1으로 친다
    const pack = sim.ex.partField.nodeFor('OxygenBackpack');
    // 매몰 파츠: 덮개 돌을 절반(드러남 기준)만 걷어 드러낸 뒤 친다 (전부 걷으면 자동 수거)
    const covers = sim.ex.discovery.coveringCellIds(pack);
    for (const id of covers.slice(0, Math.ceil(covers.length * 0.5))) {
      const cell = sim.ex.tiles.get(id);
      if (cell && !cell.isShattered) cell.applyStrike({ damage: 1e6, toolTier: 99, hitPoint: cell.centroid(), hitNormal: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: -1, z: 0 }, spreadsCracks: false, timestampSec: 0 });
    }
    run(sim, 1.2);
    t.check('덮개를 걷으면 파츠가 드러남', pack.isRevealed);
    teleport(sim, pack.basePosition.x, pack.basePosition.z + 1.75, 0, -12);
    run(sim, 0.3);
    t.equal('조준: 산소 백팩 노드', sim.kit.tool.currentTarget?.node.nodeId, 'PART_OxygenBackpack');
    sim.kit.tool.triggerPrimaryStrike();
    run(sim, sim.kit.tool.impactDelaySec + 2 * DT);
    t.equal('StrikeBlocked 발행 ("해머 출력 Lv.N 필요")', sim.blocked.length, 1);
    t.equal('요구 티어 2 / 현재 1', `${sim.blocked[0]?.requiredTier}/${sim.blocked[0]?.toolTier}`, '2/1');
    t.equal('내구도 그대로', pack.currentDurability, pack.maxDurability);
    sim.kit.tool.setUpgradeLevel(4, 1);
    run(sim, 1.2);
    sim.kit.tool.triggerPrimaryStrike();
    run(sim, sim.kit.tool.impactDelaySec + 2 * DT);
    t.check('Tier 2면 피해가 들어감', pack.currentDurability < pack.maxDurability, `${pack.currentDurability}/${pack.maxDurability}`);

    // Legs를 깨고 원석이 날아오기 전에 귀환 → 원래 좌표 재스폰
    const legs = sim.ex.partField.nodeFor('Legs');
    teleport(sim, legs.basePosition.x, legs.basePosition.z + 1.75, 0, -12);
    sim.kit.tool.setUpgradeLevel(7, 7);
    run(sim, 0.3);
    run(sim, 3, () => {
      sim.kit.tool.triggerPrimaryStrike();
      return legs.isShattered;
    });
    t.check('Legs 껍질 파쇄', legs.isShattered);
    t.equal('파츠 원석이 아직 화물에 없음', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
    sim.ex.gauge.debugSetGauge(0);
    run(sim, SEQ.emergencyStaticDurationSec + 0.1);
    t.check('미수거 파츠 원석 → 귀환 시 원래 좌표에 재스폰', !legs.isShattered);
    t.equal('Legs 상태 BuriedInField', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
  });
  return finishTest('6', '티어 부족 튕김 + 미수거 파츠 원석 재스폰', t);
}

// ───────────── 설정 교차 검증 ─────────────
function testConfigs(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    t.equal('구역 3개', zonesConfig.zones.length, 3);
    t.equal('BaseDrainPerSec 2.35', GP.baseDrainPerSec, 2.35);
    t.equal('스캔 반경 28 = 밸런스 PartScannerRange 기본값', effectAt('PartScannerRange'), 28);
    const z1 = clone(rawZones);
    z1.zones[2].zoneHeatMultiplier = 3;
    t.throws('밸런스와 다른 열기 배율 거부', () => parseExteriorZonesConfig(z1));
    const z2 = clone(rawZones);
    z2.zones[1].zRangeMeters = [50, 100];
    t.throws('구역 사이 빈틈 거부', () => parseExteriorZonesConfig(z2));
    const z3 = clone(rawZones);
    z3.terrain.maxReliefMeters = 0.2;
    t.throws('기복 0.14m 초과 거부', () => parseExteriorZonesConfig(z3));
    const z4 = clone(rawZones);
    (z4.zones[0].nodeDistribution as Record<string, number>).unknown_node = 2;
    t.throws('없는 노드 종류 거부', () => parseExteriorZonesConfig(z4));
    const p1 = clone(rawParts);
    p1.parts[0].spawnPosition = [-6.5, 0, -80];
    t.throws('파츠가 선언 구역 밖이면 거부', () => parseExosuitPartsConfig(p1));
    const p2 = clone(rawParts);
    p2.parts.pop();
    t.throws('파츠 5종 중 하나라도 없으면 거부 (진행 불능 방지)', () => parseExosuitPartsConfig(p2));
    const p3 = clone(rawParts);
    p3.parts[0].spawnPosition = [-6.5, -2, -34];
    t.throws('지하 매장(수직 굴착) 거부', () => parseExosuitPartsConfig(p3));

    const layout = cachedLayout ?? buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
    for (const zone of zonesConfig.zones) {
      for (const [typeId, count] of Object.entries(zone.nodeDistribution)) {
        const placed = layout.nodes.filter((n) => n.nodeTypeId === typeId && -n.z >= zone.zRangeMeters[0] && -n.z < zone.zRangeMeters[1]).length;
        t.equal(`${zone.zoneId} ${typeId} ${count}개 배치`, placed, count);
      }
    }
    const laneHits = layout.nodes.filter((n) => Math.abs(n.x) < zonesConfig.terrain.clearLaneHalfWidthMeters);
    t.equal('중앙 개척로(|x| < 1.4m)에 노드 없음', laneHits.length, 0);
    const outOfBounds = layout.nodes.filter((n) => {
      const zone = zonesConfig.zones.find((z) => -n.z >= z.zRangeMeters[0] && -n.z < z.zRangeMeters[1]);
      return !zone || Math.abs(n.x) > zone.halfWidthMeters;
    });
    t.equal('모든 노드가 구역 폭 안', outOfBounds.length, 0);
  });
  return finishTest('cfg', '외부 구역·파츠 설정 교차 검증', t);
}

export async function runStep4Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testTraverse(), testCluesAndScanner(), testDrain(), testNormalReturn(), testEmergencyReturn(), testTierBlockAndLooseOre(), testConfigs()];
  return buildReport('Step 4 외부 화산 서브존·파츠·게이지 리스크-리턴 검증', tests, output);
}
