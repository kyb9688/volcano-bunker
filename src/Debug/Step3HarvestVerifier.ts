/**
 * Step 3 공압 치즐 채굴 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 드론 리그 + 파괴 노드 + 치즐 도구를 고정 틱으로 돌려 수치로 확인한다.
 *  1. Pitch 0°(지평선) 고정, 1.8m 앞 0.45m 용암 기포 → 전방 투사 보정 조준으로 타격·파괴
 *  2. 3단 타격 시퀀스: 균열 1(히트스톱 0.025s) → 균열 2 → 파쇄(히트스톱 0.05s) + 12~16 Rapier 파편 + 바닥 노출 + 충돌체 비활성
 *     (대규모 개편: 일체형 해머 — 클릭 후 장전 A + 스매시 B = 0.16s 뒤에 판정)
 *  3. 원석 팝업 → 0.28s 뒤 자석 흡입 → 적재 + CargoUpdated
 *  4. 적재 100%: 원석이 지면에 남아 튀고 CargoFull 발행, 비우면 다시 흡입
 *  5. ChiselPower 1 → 4 → 7: 오른팔 단타 → 양팔 교대 → Tier 3 전이 균열
 *  + 홀드 타격이 1/HitsPerSec 주기의 개별 스트로크인지, 파편·드론 충돌 분리, 설정 검증
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { CargoFullEvent, GameEventMap, StrikeTargetChangedEvent } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { evaluateCrackStage, evaluateStrikeIntervalSec } from '../Core/Formulas/HarvestFormulas.ts';
import { GROUPS_DRONE, GROUPS_SHARD, groupsInteract } from '../Core/Physics/CollisionGroups.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { MAX_HITSTOP_SEC, loadChiselHarvestConfig, parseChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import rawChisel from '../Data/Configs/chisel_harvest.config.json' with { type: 'json' };
import { findUpgrade, loadStage1BalanceConfig } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadVolcanicNodesConfig, parseVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import rawNodes from '../Data/Configs/volcanic_nodes.config.json' with { type: 'json' };
import { RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import type { ChiselArm, ChiselTier } from '../Harvest/Chisel/PneumaticChiselTool.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { AIM_TEST_DRONE_POSITION, AIM_TEST_NODE_ID, SPLASH_CLUSTER_IDS, SPLASH_TEST_DRONE_POSITION, STEP3_NODE_PLACEMENTS } from './Step3NodeField.ts';
import { DRONE_SPAWN, buildTestRangePhysics } from './Step2TestRange.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const damageAt = (lv: number) => evaluateFormula(findUpgrade(balance, 'ChiselPower').effectFormula, lv);
const hpsAt = (lv: number) => evaluateFormula(findUpgrade(balance, 'ChiselAttackSpeed').effectFormula, lv);
const cargoCapacity = evaluateFormula(findUpgrade(balance, 'CargoCapacity').effectFormula, 1);

interface ArmLog {
  tiers: ChiselTier[];
  recoils: Array<{ arm: ChiselArm; shatter: boolean }>;
}

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly rig: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly cargo: CargoHold;
  readonly arms: ArmLog;
  readonly cargoEvents: Array<{ currentLoad: number; maxCapacity: number }>;
  readonly fullEvents: CargoFullEvent[];
  readonly targetEvents: StrikeTargetChangedEvent[];
  readonly logger: CaptureLogger;
  time: number;
  accumulator: number;
  /** 프레임마다 실제로 흐른 시뮬레이션 시간 기록. */
  readonly simDts: number[];
}

function createSim(seed = 7): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  buildTestRangePhysics(RAPIER, world);
  const scene = new THREE.Scene();
  const rig = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(rig);
  rigs.activate(RigStage.Stage1_Drone, DRONE_SPAWN);
  gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
  gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  const cargo = new CargoHold(bus, cargoCapacity);
  const arms: ArmLog = { tiers: [], recoils: [] };
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel,
    nodes: nodesConfig,
    placements: STEP3_NODE_PLACEMENTS,
    aim: () => readAimPose(rig.getCameraAnchor().node, rig.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(rig.interpolatedPosition),
    arms: {
      setChiselTier: (t) => arms.tiers.push(t),
      triggerStrikeRecoil: (arm, shatter) => arms.recoils.push({ arm, shatter }),
    },
    punch: rig.cameraRig,
    seed,
  });
  scene.add(kit.root);
  const sim: Sim = {
    world, bus, rig, kit, cargo, arms, logger,
    cargoEvents: [], fullEvents: [], targetEvents: [],
    time: 0, accumulator: 0, simDts: [],
  };
  bus.subscribe('CargoUpdated', (e) => sim.cargoEvents.push({ currentLoad: e.currentLoad, maxCapacity: e.maxCapacity }));
  bus.subscribe('CargoFull', (e) => sim.fullEvents.push(e));
  bus.subscribe('StrikeTargetChanged', (e) => sim.targetEvents.push(e));
  world.step();
  return sim;
}

/** 렌더 프레임 한 번 (main.ts 루프와 같은 순서). */
function frame(sim: Sim, realDt = DT): void {
  const simDt = sim.kit.consumeFrame(realDt);
  sim.simDts.push(simDt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.rig.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  sim.rig.update(simDt, Math.max(0, sim.accumulator / DT), sim.time);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.time += simDt;
}

function run(sim: Sim, seconds: number, each?: () => void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    each?.();
  }
}

function place(sim: Sim, x: number, z: number, yawDeg = 0, pitchDeg = 0): void {
  sim.rig.activateRig({ position: { x, y: 0, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
  sim.rig.setMovementEnabled(true);
  sim.world.step();
  run(sim, 0.1);
}

/** 한 번 클릭 = 준비 상태면 장전 시작 → 0.16s 뒤 1타. 다음 클릭 전에 주기 + 히트스톱만큼 기다린다. */
function click(sim: Sim): void {
  sim.kit.tool.triggerPrimaryStrike();
  run(sim, sim.kit.tool.stats.intervalSec + chisel.hammerTimeline.hitstopShatterSec + 2 * DT);
}

/** 클릭 후 타격 판정이 일어나는 바로 그 프레임까지 진행 (장전 A + 스매시 B). 판정 프레임 번호를 돌려준다. */
function strikeNow(sim: Sim): number {
  const before = sim.kit.tool.stats.strikes;
  sim.kit.tool.triggerPrimaryStrike();
  for (let i = 0; i < 120 && sim.kit.tool.stats.strikes === before; i++) frame(sim);
  return sim.simDts.length - 1;
}

// ───────────── 테스트 1: 지평선 조준 → 바닥 기포 타격 ─────────────

function testHorizonAssist(): TestResult {
  const t = new TestCase();
  const sim = createSim();
  place(sim, AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
  const node = sim.kit.field.get(AIM_TEST_NODE_ID)!;
  const eye = readAimPose(sim.rig.getCameraAnchor().node, sim.rig.cameraRig.pitch, { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 });
  const horiz = Math.hypot(node.basePosition.x - eye.origin.x, node.basePosition.z - eye.origin.z);
  t.near('기포까지 수평 거리 1.8m', horiz, 1.8, 0.01);
  t.near('기포 높이 0.45m', node.type.heightMeters, 0.45, 1e-9);
  t.near('카메라 Pitch 0°', THREE.MathUtils.radToDeg(sim.rig.cameraRig.pitch), 0, 1e-9);
  t.near('눈높이 0.80m', eye.origin.y - sim.rig.interpolatedGroundY, 0.8, 0.01);
  // 정면 수평 레이는 0.8m 높이를 지나가 0.45m 기포를 빗나간다 → 보정 조준이 잡아야 한다
  const target = sim.kit.tool.currentTarget;
  t.check('조준 대상 = 1.8m 앞 기포', target?.node.nodeId === AIM_TEST_NODE_ID, `대상 ${target?.node.nodeId ?? '없음'}`);
  t.equal('조준 방식 = 전방 투사 보정(assist)', target?.mode, 'assist');
  t.check('타격점이 기포 표면 (y ≤ 0.45m)', !!target && target.point.y <= 0.451, `타격점 y ${target?.point.y.toFixed(3)}`);
  t.check('타격 거리 ≤ 2.2m', !!target && target.distance <= 2.2, `${target?.distance.toFixed(3)}m`);
  t.check('StrikeTargetChanged 발행 (HUD 레티클 확장용)', sim.targetEvents.some((e) => e.nodeId === AIM_TEST_NODE_ID && e.mode === 'assist'));
  t.check('대상 노드 하이라이트(가장자리 발광) 켜짐', node.isTargeted);
  // 보정 Pitch 범위 밖(위로 20°)이면 보정하지 않는다
  sim.rig.cameraRig.setLook(0, THREE.MathUtils.degToRad(20));
  run(sim, 0.05);
  t.equal('Pitch +20°(범위 밖) → 대상 없음', sim.kit.tool.currentTarget, null);
  t.check('대상 해제 시 StrikeTargetChanged(null)', sim.targetEvents.at(-1)?.nodeId === null);
  sim.rig.cameraRig.setLook(0, 0);
  run(sim, 0.05);
  const hits = Math.ceil(node.maxDurability / damageAt(1));
  t.equal('Lv.1 피해로 필요한 타격 수 = 3', hits, 3);
  for (let i = 0; i < hits; i++) click(sim);
  t.check('클릭 3번으로 파괴', node.isShattered, `내구도 ${node.currentDurability}`);
  t.check('파괴 뒤 조준 해제 발행 (레티클 원래 크기로)', sim.targetEvents.at(-1)?.nodeId !== AIM_TEST_NODE_ID && !node.isTargeted, `마지막 대상 ${sim.targetEvents.at(-1)?.nodeId}`);
  return finishTest('1', '지평선(Pitch 0°) 조준으로 1.8m 앞 0.45m 기포 타격', t);
}

// ───────────── 테스트 2: 3박자 시퀀스 ─────────────

function testThreeBeatSequence(): TestResult {
  const t = new TestCase();
  const sim = createSim(11);
  place(sim, AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
  const node = sim.kit.field.get(AIM_TEST_NODE_ID)!;
  const crackStages = chisel.impactFeel.crackStages;

  click(sim);
  t.equal('1타: 균열 단계 = 수식 (내구도 비율)', node.crackStage, evaluateCrackStage(node.currentDurability / node.maxDurability, crackStages));
  t.equal('1타 단계 = 수식 evaluateCrackStage', node.crackStage, evaluateCrackStage(node.currentDurability / node.maxDurability, crackStages));
  t.check('1타: 균열선 발광이 생김', node.visualState.crack > 0.3 && node.visualState.heat > 0.5, JSON.stringify(node.visualState));
  t.check('1타: 오른팔 반동(파쇄 아님)', sim.arms.recoils.at(-1)?.arm === 'right' && sim.arms.recoils.at(-1)?.shatter === false);
  t.equal('1타(균열): 짧은 히트스톱 1회', sim.kit.hitStop.count, 1);
  t.near(`1타 히트스톱 = hitstopCrackSec ${chisel.hammerTimeline.hitstopCrackSec}s`, sim.kit.hitStop.lastDurationSec, chisel.hammerTimeline.hitstopCrackSec, 1e-12);
  const heatAfter1 = node.visualState.heat;

  click(sim);
  t.check('2타: 균열 단계가 1타보다 깊어짐', node.crackStage >= 2 && node.crackStage === evaluateCrackStage(node.currentDurability / node.maxDurability, crackStages), `단계 ${node.crackStage}`);
  t.check('2타: 내부 발광이 1타 이상 (단계 상한이면 유지)', node.visualState.heat >= heatAfter1 - 1e-9, `${heatAfter1.toFixed(2)} → ${node.visualState.heat.toFixed(2)}`);
  t.check('2타: 열기 연기 켜짐', node.visualState.smoke);

  // 3타 = 파직: 클릭 → 0.16s 장전·스매시 → 판정 프레임에서 직접 관찰
  const shatterFrame = strikeNow(sim) + 1;
  t.check('3타: 파쇄', node.isShattered);
  const hs = chisel.hammerTimeline.hitstopShatterSec;
  t.near(`파쇄 히트스톱 = hitstopShatterSec ${hs}s`, sim.kit.hitStop.lastDurationSec, hs, 1e-12);
  t.check(`히트스톱 ≤ ${MAX_HITSTOP_SEC}s`, sim.kit.hitStop.lastDurationSec <= MAX_HITSTOP_SEC);
  // 히트스톱이 걸린 다음 프레임들: 시뮬레이션 시간이 DT보다 짧게 흐름
  for (let i = 0; i < 5; i++) frame(sim);
  const frozen = sim.simDts.slice(shatterFrame, shatterFrame + 5).reduce((s, d) => s + (DT - d), 0);
  t.near(`멈춘 시뮬레이션 시간 합 = ${hs}s`, frozen, hs, 1e-9);
  const shards = sim.kit.shards.lastBurstCount;
  const sp = chisel.shatterPhysics;
  t.check(`물리 파편 ${sp.shardsPerNodeMin}~${sp.shardsPerNodeMax}개`, shards >= sp.shardsPerNodeMin && shards <= sp.shardsPerNodeMax, `${shards}개`);
  t.equal('활성 파편 수 = 생성 수', sim.kit.shards.activeCount, shards);
  t.check('원래 노드 충돌체 비활성', !node.collider.isEnabled());
  t.check('원래 노드 메시 숨김', !node.visualState.bodyVisible);
  t.check('슬레이트+노랑 줄무늬 문명 바닥 노출', node.isFloorRevealed);
  t.check('파쇄 반동(isShatter) 전달', sim.arms.recoils.at(-1)?.shatter === true);
  t.check('해머 카메라 펀치 발생 (Pitch·Roll·FOV)', sim.rig.cameraRig.hammerJuiceState.count > 0, JSON.stringify(sim.rig.cameraRig.hammerJuiceState));

  // 파편이 실제로 튀어 오르고 퍼진다
  let maxY = 0;
  let maxSpread = 0;
  run(sim, 0.35, () => {
    for (const p of sim.kit.shards.activePositions()) {
      maxY = Math.max(maxY, p.y);
      maxSpread = Math.max(maxSpread, Math.hypot(p.x - node.basePosition.x, p.z - node.basePosition.z));
    }
  });
  t.check('파편이 위로 튐 (최고 높이 > 노드 높이)', maxY > node.type.heightMeters, `최고 ${maxY.toFixed(2)}m`);
  t.check('파편이 바깥으로 퍼짐 (> 반지름)', maxSpread > node.type.radiusMeters, `최대 ${maxSpread.toFixed(2)}m`);
  t.check('파편·드론 캡슐 충돌 그룹 분리', !groupsInteract(GROUPS_SHARD, GROUPS_DRONE));

  // 드론이 파편 더미를 그대로 지나간다 (파편이 길을 막지 않음)
  sim.rig.setMoveInput({ forward: 1, right: 0 });
  const startZ = sim.rig.physicsPosition.z;
  run(sim, 0.8);
  sim.rig.setMoveInput({ forward: 0, right: 0 });
  t.check('드론이 파편 구역을 통과', sim.rig.physicsPosition.z < node.basePosition.z - 0.2, `z ${startZ.toFixed(2)} → ${sim.rig.physicsPosition.z.toFixed(2)}`);

  // 수명 1.6s + 페이드 0.45s 뒤 모두 풀로 복귀
  run(sim, chisel.shatterPhysics.shardLifetimeSec + chisel.shatterPhysics.shardFadeDurationSec);
  t.equal('2.05s 뒤 파편 전부 풀 복귀', sim.kit.shards.activeCount, 0);
  return finishTest('2', '3박자 균열 → 파직 (히트스톱·물리 파편·바닥 노출)', t);
}

// ───────────── 테스트 3: 팝콘 원석 + 자석 흡입 ─────────────

function testOreMagnet(): TestResult {
  const t = new TestCase();
  const sim = createSim(23);
  place(sim, AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
  const node = sim.kit.field.get(AIM_TEST_NODE_ID)!;
  const shattered: { count: number; weight: number }[] = [];
  sim.kit.tool.onNodeShattered.subscribe((r) => shattered.push({ count: r.drops.reduce((s, d) => s + d.amount, 0), weight: r.drops.reduce((s, d) => s + d.amount * (node.type.drops.find((x) => x.materialType === d.type)?.unitWeight ?? 1), 0) }));
  const collected: number[] = [];
  sim.kit.ores.onCollected.subscribe((e) => collected.push(e.comboIndex));
  click(sim);
  click(sim);
  const eventsBefore = sim.cargoEvents.length;
  strikeNow(sim);
  t.check('파쇄 + 원석 생성', node.isShattered && shattered.length === 1);
  const dropCount = shattered[0]?.count ?? 0;
  t.check('드롭 수 = 설정 범위 (VolcanicSlag 2~4)', dropCount >= 2 && dropCount <= 4, `${dropCount}개`);
  t.equal('생성 직후 모두 팝업 상태', sim.kit.ores.countInState('pop'), dropCount);
  const spawnY = node.centroid(new THREE.Vector3()).y;
  let maxY = 0;
  let firstMagnetAge = Infinity;
  run(sim, 0.27, () => {
    for (const o of sim.kit.ores.snapshot()) maxY = Math.max(maxY, o.y);
  });
  t.equal('0.27s까지는 흡입 없음 (팝업 유지)', sim.kit.ores.countInState('magnet'), 0);
  t.check('팝콘처럼 위로 솟음 (≥ 0.3m 상승)', maxY - spawnY >= 0.3, `상승 ${(maxY - spawnY).toFixed(2)}m`);
  run(sim, 0.05, () => {
    for (const o of sim.kit.ores.snapshot()) if (o.state === 'magnet') firstMagnetAge = Math.min(firstMagnetAge, o.age);
  });
  t.check('0.28s 직후 자석 흡입 시작', firstMagnetAge >= 0.28 - 1e-6 && firstMagnetAge <= 0.28 + 2 * DT, `흡입 시작 나이 ${firstMagnetAge.toFixed(3)}s`);
  run(sim, 1.2);
  t.equal('모든 원석 수거', sim.kit.ores.activeCount, 0);
  t.equal('적재량 = 드롭 무게 합', sim.cargo.currentLoad, shattered[0]?.weight ?? -1);
  t.equal('CargoUpdated 발행 수 = 원석 수', sim.cargoEvents.length - eventsBefore, dropCount);
  t.check('콤보 인덱스 연속 증가 (수거음 반음씩 상승)', collected.every((c, i) => c === i), `[${collected.join(',')}]`);
  t.equal('예약 무게 0으로 정리', sim.kit.ores.reservedWeight, 0);
  return finishTest('3', '원석 팝업 → 0.28s 뒤 자석 흡입 → CargoUpdated', t);
}

// ───────────── 테스트 4: 적재함 가득 ─────────────

function testCargoFull(): TestResult {
  const t = new TestCase();
  const sim = createSim(31);
  place(sim, AIM_TEST_DRONE_POSITION.x, AIM_TEST_DRONE_POSITION.z, 0, 0);
  sim.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, sim.cargo.maxCapacity);
  t.equal('적재 100%', sim.cargo.currentLoad, sim.cargo.maxCapacity);
  for (let i = 0; i < 3; i++) click(sim);
  run(sim, 0.6);
  const stranded = sim.kit.ores.countInState('stranded');
  t.check('원석이 흡입되지 않고 지면에 남음', stranded >= 2 && sim.kit.ores.countInState('magnet') === 0, `지면 ${stranded}개`);
  t.equal('적재량 그대로', sim.cargo.currentLoad, sim.cargo.maxCapacity);
  t.check('CargoFull 이벤트 발행', sim.fullEvents.length >= 1, `${sim.fullEvents.length}회, 남은 무게 ${sim.fullEvents[0]?.strandedWeight}`);
  // 제자리 통통: 1.5초 동안 높이가 오르내리지만 바닥 근처에 머문다
  let minY = Infinity;
  let maxY = 0;
  run(sim, 1.5, () => {
    for (const o of sim.kit.ores.snapshot()) {
      minY = Math.min(minY, o.y);
      maxY = Math.max(maxY, o.y);
    }
  });
  t.check('지면에서 제자리 통통 튐 (0.03~0.2m)', minY <= 0.04 && maxY > 0.06 && maxY < 0.25, `y ${minY.toFixed(3)} ~ ${maxY.toFixed(3)}`);
  t.equal('여전히 지면에 남음', sim.kit.ores.countInState('stranded'), stranded);
  t.check('경고 남발 방지 (1.2s 쿨다운)', sim.fullEvents.length <= 3, `${sim.fullEvents.length}회`);
  // 적재함을 비우면 다시 빨려 들어온다
  sim.cargo.drainAll();
  run(sim, 1.5);
  t.equal('비운 뒤 지면 원석 재흡입·수거', sim.kit.ores.activeCount, 0);
  t.check('수거 후 적재량 > 0', sim.cargo.currentLoad >= stranded, `${sim.cargo.currentLoad}`);
  return finishTest('4', '적재 100% → 원석 지면 잔류 + 경고 맥동 + CargoFull', t);
}

// ───────────── 테스트 5: 티어 진화 ─────────────

function testTiers(): TestResult {
  const t = new TestCase();
  const sim = createSim(41);
  const tool = sim.kit.tool;
  // 허공 타격 (위로 30°: 대상 없음) 으로 팔 패턴만 본다
  place(sim, 10, -4, 0, 30);
  const armsOf = (n: number) => {
    sim.arms.recoils.length = 0;
    for (let i = 0; i < n; i++) click(sim);
    return sim.arms.recoils.map((r) => r.arm).join(',');
  };
  tool.setUpgradeLevel(1, 1);
  t.equal('Power 1 → Tier 1', tool.currentTier, 1);
  t.equal('Tier 1: 오른팔 단타', armsOf(4), 'right,right,right,right');
  tool.setUpgradeLevel(4, 1);
  t.equal('Power 4 → Tier 2', tool.currentTier, 2);
  t.equal('뷰모델 Tier 2 전환', sim.arms.tiers.at(-1), 2);
  t.equal('Tier 2: 양팔 교대', armsOf(4), 'right,left,right,left');
  tool.setUpgradeLevel(7, 1);
  t.equal('Power 7 → Tier 3', tool.currentTier, 3);
  t.equal('뷰모델 Tier 3 (코일 점등)', sim.arms.tiers.at(-1), 3);
  t.near('Lv.7 피해 = 수식 10×(1+0.35×6)', tool.stats.damage, damageAt(7), 1e-9);

  // 3개 묶음 가운데 기포를 친다
  place(sim, SPLASH_TEST_DRONE_POSITION.x, SPLASH_TEST_DRONE_POSITION.z, 0, 0);
  const [left, center, right] = SPLASH_CLUSTER_IDS.map((id) => sim.kit.field.get(id)!);
  const far = sim.kit.field.get('Blister_SplashFar')!;
  t.check('조준 = 묶음 가운데', tool.currentTarget?.node === center, `대상 ${tool.currentTarget?.node.nodeId}`);
  const hitPoint = tool.currentTarget!.point.clone();
  const before = [left, right, far].map((n) => n.currentDurability);
  const shockBefore = sim.kit.vfx.activeRingCount;
  strikeNow(sim);
  const splash = damageAt(7) * chisel.tierEvolution.tier3SplashDamageRatio;
  t.check('가운데 기포 파쇄', center.isShattered);
  for (const [i, n] of [left, right].entries()) {
    const d = Math.hypot(n.basePosition.x - hitPoint.x, n.basePosition.z - hitPoint.z);
    t.near(`${n.nodeId} 전이 피해 = 피해×0.35 (거리 ${d.toFixed(2)}m)`, before[i] - n.currentDurability, splash, 1e-9);
    t.check(`${n.nodeId} 연쇄 균열`, n.crackStage >= 1 && !n.isShattered, `단계 ${n.crackStage}`);
  }
  t.equal('반경 1.45m 밖 기포는 피해 없음', far.currentDurability, before[2]);
  t.check('붉은 열기 충격파 링 VFX', sim.kit.vfx.activeRingCount > shockBefore);

  // Tier 2에서는 전이가 없다
  const sim2 = createSim(43);
  sim2.kit.tool.setUpgradeLevel(4, 1);
  place(sim2, SPLASH_TEST_DRONE_POSITION.x, SPLASH_TEST_DRONE_POSITION.z, 0, 0);
  const l2 = sim2.kit.field.get(SPLASH_CLUSTER_IDS[0])!;
  click(sim2);
  t.equal('Tier 2: 인접 노드 피해 없음', l2.currentDurability, l2.maxDurability);
  return finishTest('5', 'ChiselPower 1 → 4 → 7: 단타 → 양팔 교대 → Tier 3 전이 균열', t);
}

// ───────────── 추가: 홀드 연타 = 개별 스트로크 ─────────────

function testDiscreteCadence(): TestResult {
  const t = new TestCase();
  const sim = createSim(51);
  place(sim, 10, -4, 0, 30); // 허공
  const tool = sim.kit.tool;
  for (const speedLv of [1, 5]) {
    tool.setUpgradeLevel(1, speedLv);
    run(sim, 1);
    const times: number[] = [];
    const unsub = tool.onStrikeExecuted.subscribe((c) => times.push(c.timestampSec));
    tool.setTriggerHeld(true);
    run(sim, 3);
    tool.setTriggerHeld(false);
    run(sim, 0.5);
    unsub();
    const interval = evaluateStrikeIntervalSec(hpsAt(speedLv));
    const gaps = times.slice(1).map((x, i) => x - times[i]);
    const meanGap = gaps.reduce((s, g) => s + g, 0) / Math.max(1, gaps.length);
    t.check(`Lv.${speedLv}: 3초 홀드 → ${Math.floor(3 / interval) + 1}타 안팎`, Math.abs(times.length - (3 / interval + 1)) <= 1.01, `${times.length}타, 주기 ${interval.toFixed(3)}s`);
    // 남는 시간을 다음 단계로 넘기므로 평균 주기는 정확히 1/HitsPerSec, 개별 간격은 프레임 반올림(±1프레임)만큼만 흔들린다
    t.check(`Lv.${speedLv}: 타격 간격 = 1/HitsPerSec (±1프레임)`, gaps.every((g) => Math.abs(g - interval) <= DT + 1e-6) && Math.abs(meanGap - interval) <= DT / 2, `평균 ${meanGap.toFixed(4)}s`);
  }
  // 버튼을 떼면 즉시 멈춘다
  const before = tool.stats.strikes;
  run(sim, 1);
  t.equal('홀드 해제 뒤 추가 타격 없음', tool.stats.strikes, before);
  // 클릭 연타가 주기보다 빨라도 한 주기에 1타: 장전·재장전 초반 클릭은 무시 (해머는 다시 휘두를 수 없다)
  tool.setUpgradeLevel(1, 1);
  run(sim, 1);
  const s0 = tool.stats.strikes;
  const ignored0 = tool.stats.ignoredClicks;
  for (let i = 0; i < 6; i++) {
    tool.triggerPrimaryStrike();
    frame(sim);
  }
  run(sim, tool.stats.intervalSec - 6 * DT - 0.02);
  t.equal('빠른 6연클릭(0.1s) → 1타 (장전 중 재입력 5회 무시)', tool.stats.strikes - s0, 1);
  t.equal('무시된 클릭 5회', tool.stats.ignoredClicks - ignored0, 5);
  // 재장전 마지막 0.20s 안의 클릭은 버퍼에 저장 → 준비되는 순간 자동으로 다음 스윙
  run(sim, 2);
  const s1 = tool.stats.strikes;
  tool.triggerPrimaryStrike();
  let reachedRecovery = false;
  for (let i = 0; i < 240 && !reachedRecovery; i++) {
    frame(sim);
    const ph = tool.swingPhase;
    reachedRecovery = ph.phase === 'recovery' && ph.duration - ph.t <= chisel.hammerTimeline.inputBufferSec - DT;
  }
  tool.triggerPrimaryStrike();
  t.check(`재장전 끝 ${chisel.hammerTimeline.inputBufferSec}s 안 클릭 → 버퍼 저장`, tool.swingPhase.buffered);
  run(sim, chisel.hammerTimeline.inputBufferSec + tool.impactDelaySec + 2 * DT);
  t.equal('버퍼 입력이 다음 스윙으로 자동 발사 (총 2타)', tool.stats.strikes - s1, 2);
  return finishTest('6', '홀드·연클릭도 1/HitsPerSec 주기의 개별 스트로크 (지속 드릴 금지)', t);
}

// ───────────── 추가: 설정 검증 ─────────────

function testConfigs(): TestResult {
  const t = new TestCase();
  const mutate = (path: string[], value: unknown) => {
    const copy = JSON.parse(JSON.stringify(rawChisel)) as Record<string, Record<string, unknown>>;
    copy[path[0]][path[1]] = value;
    return copy;
  };
  t.throws(`파쇄 히트스톱 0.07s(> ${MAX_HITSTOP_SEC}) 거부`, () => parseChiselHarvestConfig(mutate(['hammerTimeline', 'hitstopShatterSec'], 0.07)));
  t.throws('균열 히트스톱 > 파쇄 히트스톱 거부', () => parseChiselHarvestConfig(mutate(['hammerTimeline', 'hitstopCrackSec'], 0.055)));
  t.throws('하이패스 120Hz(< 140) 거부', () => parseChiselHarvestConfig(mutate(['audio', 'stage1HighPassCutoffHz'], 120)));
  t.throws('Tier 2 레벨이 밸런스(4)와 다르면 거부', () => parseChiselHarvestConfig(mutate(['tierEvolution', 'tier2UnlockPowerLevel'], 5)));
  t.throws('파편 최소 > 최대 거부', () => parseChiselHarvestConfig(mutate(['shatterPhysics', 'shardsPerNodeMin'], 20)));
  const nodes = JSON.parse(JSON.stringify(rawNodes)) as { nodes: Array<{ drops: Array<Record<string, unknown>> }> };
  nodes.nodes[0].drops[0].materialType = 'PetrifiedPart';
  t.throws('드롭 표에 PetrifiedPart 거부', () => parseVolcanicNodesConfig(nodes));
  t.equal('노드 종류 5개 (Step 4: 마그마 결정·유황 분기공 추가)', nodesConfig.nodes.filter((n) => !n.nodeTypeId.startsWith('crust_tile_')).length, 5);
  t.equal('지각 타일 종류 5개 (대규모 개편: 기본·고철·흑요석·마그마·유황)', nodesConfig.nodes.filter((n) => n.nodeTypeId.startsWith('crust_tile_')).length, 5);
  t.equal('명세 하이패스 140Hz', chisel.audio.stage1HighPassCutoffHz, 140);
  return finishTest('cfg', '채굴 설정 파일 검증', t);
}

export async function runStep3Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testHorizonAssist(), testThreeBeatSequence(), testOreMagnet(), testCargoFull(), testTiers(), testDiscreteCadence(), testConfigs()];
  return buildReport('Step 3 공압 치즐 채굴 검증', tests, output);
}
