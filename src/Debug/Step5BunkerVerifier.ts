/**
 * Step 5 개방형 수직 격납고 벙커 + 인간 1.8m 1인칭 + 콘솔 링크 전환 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 인간·드론 리그 + 외부 탐사 + 격납고(물리만) + 운반 슬롯 + 시선 상호작용 + 콘솔 링크를 main.ts와 같은 순서로 돌린다.
 *  1. 격납고 스케일: 시작 위치 1.8m 시선 한 화면에 엑소슈트 도크·타이탄 도크·2층 캣워크·잠긴 방폭문 2종이 함께 보임
 *     + 1.8m 눈높이·걷기/달리기 속도·보행 바운스·발소리 + 계단으로 4.6m 캣워크까지 걸어 올라감
 *  2. 콘솔 전체 루프: E → 0.65초 줌 → 0.35초 동기화 글리치 → 드론 출격 → 원석 수집 → 해치 귀환 → 1.5초 제염 → 콘솔 앞 1.8m
 *  3. 기체 격리: 출격 중 인간 콜라이더 꺼짐(아무것도 막지 않음), 벙커에서는 드론 FPV 레티클·열기 셰이더·치즐 뷰모델 꺼짐
 *  4. 회수함 스폰(바구니 10/10/3) + E 집기·흔들림 + 양손 가득 거부 + 콘솔 거부 + G 내려놓기(벽 앞 거부) + 회수함에 되돌리기
 *  5. 긴급 회수: 원석 10 + Legs, 게이지 0 → 콘솔 앞으로 깔끔하게 복귀, 회수함에는 손실 뒤 7개만 스폰, Legs는 필드 재매장
 *  + 설정 교차 검증 (명세 수치·입구 접합·계단 단차)
 */
import * as THREE from 'three';
import type { PartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildBunkerHangar } from '../Bunker/BunkerHangar.ts';
import type { BunkerHangar } from '../Bunker/BunkerHangar.ts';
import { CarrySlotController } from '../Bunker/Carry/CarrySlotController.ts';
import type { CarryProp } from '../Bunker/Carry/CarryProp.ts';
import { ConsoleLinkTransitionController } from '../Bunker/Console/ConsoleLinkTransitionController.ts';
import { BunkerInteractionController } from '../Bunker/Interaction/BunkerInteractionController.ts';
import { resolveViewLayers } from '../Bunker/ViewLayers.ts';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { CollisionLayer, QUERY_HUMAN_SIGHT } from '../Core/Physics/CollisionGroups.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadBunkerHangarConfig, parseBunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import rawHangar from '../Data/Configs/bunker_hangar.config.json' with { type: 'json' };
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { PartLifecycleState, RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { HumanBunkerRig } from '../Rigs/Human/HumanBunkerRig.ts';
import type { HumanMoveInput } from '../Rigs/Human/HumanBunkerRig.ts';
import { EXTERIOR_DRONE_SPAWN, buildExteriorExpedition, partFieldOrigins } from '../World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';
import { buildBoundaryWalls, buildExteriorLayout } from '../World/Terrain/ExteriorLayout.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

export const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const zonesConfig = loadExteriorZonesConfig();
const partsConfig = loadExosuitPartsConfig();
const hangarConfig = loadBunkerHangarConfig();
const H = hangarConfig.humanRig;
const CT = hangarConfig.consoleTransition;
const SEQ = zonesConfig.returnSequence;
const effectAt = (id: string, level = 1) => evaluateFormula(findUpgrade(balance, id).effectFormula, level);
const deg = THREE.MathUtils.degToRad;

export interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly drone: DroneRig;
  readonly human: HumanBunkerRig;
  readonly kit: Stage1HarvestKit;
  readonly ex: ExteriorExpedition;
  readonly hangar: BunkerHangar;
  readonly carry: CarrySlotController;
  readonly interaction: BunkerInteractionController;
  readonly link: ConsoleLinkTransitionController;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly effects: FpvEffectState;
  readonly camera: THREE.PerspectiveCamera;
  readonly anchorParent: THREE.Object3D;
  readonly events: { notices: string[]; binSpawned: GameEventMap['RecoveryBinSpawned'][]; linkPhases: string[]; partChanges: string[]; footsteps: number };
  move: HumanMoveInput;
  time: number;
  accumulator: number;
}

let cachedLayout: ReturnType<typeof buildExteriorLayout> | null = null;

/** Step 6 검증이 RefineryYield 레벨 등을 바꿔 끼울 수 있게 가공 공방 훅을 받는다. */
export function createSim(processing: { refineryYieldLevel?: () => number } = {}, restoration: { config?: PartRestorationConfig } = {}): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  const scene = new THREE.Scene();
  const drone = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(drone);
  const human = new HumanBunkerRig({ rapier: RAPIER, world, config: H, bus, parent: scene, initialState: gsm.current });
  rigs.register(human);
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, logger, partFieldOrigins(partsConfig));
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  cachedLayout ??= buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER, world, bus, cargo, balance, chisel, nodes: nodesConfig, placements: cachedLayout.nodes,
    aim: () => readAimPose(drone.getCameraAnchor().node, drone.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(drone.interpolatedPosition),
    punch: drone.cameraRig,
    seed: 5,
  });
  let link: ConsoleLinkTransitionController | null = null;
  let carry: CarrySlotController | null = null;
  const ex = buildExteriorExpedition({
    rapier: RAPIER, world, bus, gsm, zonesConfig, partsConfig, layout: cachedLayout, kit,
    crackStages: chisel.impactFeel.crackStages, cargo, inventory, parts, drone, overrides: effects.overrides,
    effectAt: (id) => effectAt(id), visuals: false,
    handoffToBunker: (kind) => link?.handoffToBunker(kind),
  });
  const camera = new THREE.PerspectiveCamera(H.camera.fovDeg, 16 / 10, 0.03, 900);
  scene.add(camera);
  const hangar = buildBunkerHangar({
    rapier: RAPIER, world, bus, config: hangarConfig, parts, partsConfig, inventory, propParent: scene,
    // Step 7: main.ts와 같은 복원대·도크 연결 (상태 머신·카메라·1.8m 눈·손·사람 위치)
    restoration: {
      config: restoration.config,
      hooks: {
        gsm,
        camera: () => camera,
        humanEye: () => human.eyeNode,
        carry: () => carry,
        playerPosition: () => (human.isActive ? human.interpolatedPosition : null),
      },
    },
    console: { isHoldingItem: () => carry?.isHoldingItem ?? false, canLink: () => link?.canBegin() ?? false, onLinkRequested: () => link?.beginSortie() },
    deny: () => undefined,
    visuals: false,
    processing: {
      hooks: {
        refineryYieldLevel: processing.refineryYieldLevel,
        gameState: () => gsm.current,
        // main.ts와 같은 근접 회수 조건: 벙커 1인칭 인간일 때만
        collector: () => {
          if (!human.isActive || gsm.current !== GameState.BUNKER_FPS) return null;
          const hand = new THREE.Vector3();
          human.eyeNode.getWorldPosition(hand);
          hand.y -= 0.45;
          return { feet: human.interpolatedPosition.clone(), hand };
        },
      },
    },
  });
  const anchorParent = new THREE.Object3D();
  carry = new CarrySlotController({ rapier: RAPIER, world, bus, config: H, holder: human, anchorParent, camera });
  const interaction = new BunkerInteractionController({ rapier: RAPIER, world, bus, gsm, config: H, registry: hangar.registry, carry, sight: human });
  link = new ConsoleLinkTransitionController({
    bus, gsm, rigs, config: CT, humanStage: human.stage, droneStage: drone.stage, human, droneSpawn: EXTERIOR_DRONE_SPAWN, camera,
    console: hangar.console, hatch: hangar.structure.hatch, resetGauge: () => ex.gauge.resetToFull(), overrides: effects.overrides,
    spawnRecovered: (kind) => hangar.bin.reconcile(kind),
    onLinkStarted: () => interaction.clearFocus(),
  });
  const events: Sim['events'] = { notices: [], binSpawned: [], linkPhases: [], partChanges: [], footsteps: 0 };
  bus.subscribe('BunkerNotice', (e) => events.notices.push(e.text));
  bus.subscribe('RecoveryBinSpawned', (e) => events.binSpawned.push(e));
  bus.subscribe('ConsoleLinkPhase', (e) => events.linkPhases.push(e.phase));
  bus.subscribe('PartLifecycleChanged', (e) => events.partChanges.push(`${e.partId}:${e.newState}`));
  human.onFootstep.subscribe(() => events.footsteps++);
  const sim: Sim = {
    world, bus, gsm, rigs, drone, human, kit, ex, hangar, carry, interaction, link, cargo, inventory, parts, effects, camera, anchorParent, events,
    move: { forward: 0, right: 0, sprint: false }, time: 0, accumulator: 0,
  };
  const s = hangarConfig.layout.startPose;
  const w = hangar.toWorld(s.position);
  rigs.activate(human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: deg(s.yawDeg), pitchRad: deg(s.pitchDeg) });
  world.step();
  frame(sim);
  return sim;
}

/** main.ts 렌더 루프와 같은 순서 (렌더만 뺀다). */
export function frame(sim: Sim, realDt = DT): void {
  sim.human.setMoveInput(sim.move);
  const simDt = sim.kit.consumeFrame(realDt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.drone.fixedUpdate(DT);
    sim.human.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  const alpha = Math.max(0, sim.accumulator / DT);
  sim.drone.update(simDt, alpha, sim.time);
  sim.human.update(simDt, alpha);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.ex.update(simDt, realDt, sim.time, sim.drone.interpolatedPosition);
  sim.effects.update(realDt, sim.time);
  sim.link.update(realDt);
  sim.interaction.update(realDt);
  sim.carry.update(realDt);
  sim.hangar.update(realDt, sim.time, sim.human.isActive);
  // 시점 감독 (main.ts와 동일: 복원대 포커스 → 콘솔 전환 → 활성 기체 눈)
  const bench = sim.hangar.bench.cameraOverride;
  const ov = bench.active ? bench : sim.link.cameraOverride;
  if (ov.active) {
    sim.camera.position.copy(ov.position);
    sim.camera.quaternion.copy(ov.quaternion);
    sim.camera.fov = ov.fovDeg;
  } else {
    const anchor = sim.rigs.activeRig?.getCameraAnchor();
    if (anchor) {
      anchor.node.updateWorldMatrix(true, false);
      anchor.node.getWorldPosition(sim.camera.position);
      anchor.node.getWorldQuaternion(sim.camera.quaternion);
      sim.camera.fov = anchor.fovDeg;
    }
  }
  sim.camera.updateProjectionMatrix();
  sim.camera.updateMatrixWorld();
  sim.anchorParent.quaternion.copy(sim.camera.quaternion);
  sim.time += simDt;
}

export function run(sim: Sim, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    if (each?.() === true) return;
  }
}

/** 벙커 로컬 좌표에 인간을 세운다. */
export function standAt(sim: Sim, x: number, z: number, yawDeg: number, pitchDeg = 0): void {
  const w = sim.hangar.toWorld([x, 0, z]);
  sim.rigs.activate(sim.human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: deg(yawDeg), pitchRad: deg(pitchDeg) });
  sim.world.step();
  frame(sim);
}

/** 인간 눈에서 월드 점을 바라보게 시선을 돌린다. */
export function lookAtWorld(sim: Sim, target: THREE.Vector3): void {
  const eye = new THREE.Vector3();
  sim.human.eyeNode.getWorldPosition(eye);
  const d = target.clone().sub(eye);
  sim.human.setLook(Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)));
  frame(sim);
  frame(sim);
}

/** 드론을 외부에 순간이동 (Step 4 검증기와 같은 방식). */
export function teleportDrone(sim: Sim, x: number, z: number): void {
  sim.drone.activateRig({ position: { x, y: 0, z }, yawRad: 0, pitchRad: 0 });
  sim.drone.setMovementEnabled(sim.gsm.current === GameState.DRONE_SORTIE_FPV);
  sim.world.step();
}

export function loadTestCargo(sim: Sim, slag: number): void {
  sim.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, slag, 1);
  sim.cargo.tryAddPart('Legs');
  sim.parts.transition('Legs', PartLifecycleState.InDroneCargo);
  sim.ex.partField.nodeFor('Legs').retire();
}

/** 콘솔 앞에 서서 E로 출격, 동기화가 끝날 때까지 돌린다. */
export function sortieFromConsole(sim: Sim): void {
  sim.rigs.activate(sim.human.stage, sim.hangar.console.standingPose());
  sim.world.step();
  run(sim, 0.1);
  sim.interaction.press();
  run(sim, CT.zoomDurationSec + CT.syncStaticDurationSec + 0.1);
}

/** 화면 안 + 물리 시야 (캣워크 난간처럼 화면에서는 뚫려 보이는 콜라이더는 빼고, 대상 표면 tolerance 안에서 맞으면 보이는 것). */
function visibleFromCamera(sim: Sim, local: readonly [number, number, number], tolerance: number): { inFrustum: boolean; los: boolean; detail: string } {
  const w = sim.hangar.toWorld(local);
  const ndc = w.clone().project(sim.camera);
  const inFrustum = ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1;
  const from = sim.camera.position.clone();
  const dir = w.clone().sub(from);
  const dist = dir.length();
  dir.normalize();
  const railings = new Set(sim.hangar.structure.railings.map((c) => c.handle));
  const hit = sim.world.castRay(new RAPIER.Ray(from, dir), dist, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT, sim.human.physicsCollider ?? undefined, undefined, (c) => !railings.has(c.handle));
  const los = !hit || hit.timeOfImpact >= dist - tolerance;
  return { inFrustum, los, detail: `화면 (${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)}) · ${dist.toFixed(1)}m${hit ? ` · 첫 충돌 ${hit.timeOfImpact.toFixed(2)}m` : ''}` };
}

function humanLocal(sim: Sim): THREE.Vector3 {
  return sim.human.interpolatedPosition.clone().sub(sim.hangar.origin).setY(sim.human.groundHeight - sim.hangar.origin.y);
}

function eyeAboveGround(sim: Sim): number {
  const eye = new THREE.Vector3();
  sim.human.eyeNode.getWorldPosition(eye);
  return eye.y - sim.human.smoothedGroundHeight - sim.human.currentBobOffset;
}

// ───────────── 1. 격납고 스케일 + 인간 리그 ─────────────
function testHangarScale(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    t.equal('시작 상태 BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    t.equal('활성 기체 = 인간 (RigStage 0)', sim.rigs.activeRig?.stage, RigStage.HumanBunker);
    t.near('눈높이 1.80m', eyeAboveGround(sim), 1.8, 0.01);
    t.check('드론은 비활성 (콜라이더 없음/꺼짐)', !sim.drone.isActive && !(sim.drone.physicsCollider?.isEnabled() ?? false));
    t.check('시작 직후 마우스 시선 입력 가능', sim.human.isLookEnabled);

    // 시작 위치 한 화면 (회전 없이)
    const halfL = hangarConfig.hangarDimensions.lengthMeters / 2;
    const halfW = hangarConfig.hangarDimensions.widthMeters / 2;
    const cw = hangarConfig.hangarDimensions.catwalkWidthMeters;
    const catY = hangarConfig.hangarDimensions.catwalkHeightMeters;
    const L = hangarConfig.layout;
    const td = L.titanDock;
    const targets: Array<[string, [number, number, number], number]> = [
      ['엑소슈트 조립 도크 발판 (왼쪽 가장자리)', [L.exosuitDock.position[0] - L.exosuitDock.platformSizeMeters / 2 + 0.2, 0.3, L.exosuitDock.position[2] + 1], 0.3],
      ['엑소슈트 기초 프레임 (체인 거치)', [L.exosuitDock.position[0], 1.6, L.exosuitDock.position[2]], 0.3],
      // 대규모 개편 1: 시작 시선이 드론 출격 콘솔을 정면으로 보므로 타이탄 도크는 왼쪽 기둥 중간 높이까지만 한 화면에 든다
      ['타이탄 도크 앞 왼쪽 기둥 (중간 높이)', [td.position[0] - td.widthMeters / 2, td.heightMeters * 0.45, td.position[2] - td.depthMeters / 2 + 0.3], 0.5],
      ['드론 출격 콘솔 모니터 상단', [L.console.position[0], L.console.deskHeightMeters + 0.9, L.console.position[2] + 0.2], 0.4],
      ['2층 캣워크 (좌측) 바닥판 끝', [-(halfW - cw), catY - 0.1, -4], 0.3],
      ['2층 캣워크 (우측) 바닥판 끝', [halfW - cw, catY - 0.1, 0], 0.3],
      ['2단계 에어락 방폭문 (잠김)', [-halfW + 0.3, catY + L.airlockDoor.heightMeters / 2, L.airlockDoor.z], 0.3],
      ['3단계 초대형 방폭문 (잠김)', [0, L.giantBlastDoor.heightMeters / 2, -halfL + 0.4], 0.3],
    ];
    for (const [name, p, tol] of targets) {
      const v = visibleFromCamera(sim, p, tol);
      t.check(`시작 시점 한 화면: ${name}`, v.inFrustum && v.los, v.detail);
    }
    // 대규모 개편 1: 스폰 시선이 드론 출격 콘솔을 화면 중앙에 둔다 (가로·세로 모두 화면 중심 ±12% 이내)
    const consoleNdc = sim.hangar.console.centerWorld(new THREE.Vector3()).project(sim.camera);
    t.check('시작 시선: 드론 출격 콘솔이 화면 중앙', Math.abs(consoleNdc.x) <= 0.12 && Math.abs(consoleNdc.y) <= 0.12 && consoleNdc.z < 1, `화면 (${consoleNdc.x.toFixed(3)}, ${consoleNdc.y.toFixed(3)})`);
    // 수직 스케일: 캣워크 4.6m · 타이탄 7.5m · 크레인 레일 12.4m · 천장 14m가 1.8m 눈높이 위로 층층이
    const down = (x: number, z: number, from = 13) => {
      const w = sim.hangar.toWorld([x, from, z]);
      const hit = sim.world.castRay(new RAPIER.Ray(w, { x: 0, y: -1, z: 0 }), 20, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT);
      return hit ? from - hit.timeOfImpact : NaN;
    };
    t.near('좌측 캣워크 바닥 높이 4.6m', down(-(halfW - cw / 2), -2), catY, 0.01);
    t.near('천장 안쪽 높이 14m (바닥에서 위로)', (() => {
      const w = sim.hangar.toWorld([3, 1, -5]);
      const hit = sim.world.castRay(new RAPIER.Ray(w, { x: 0, y: 1, z: 0 }), 30, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT);
      return hit ? 1 + hit.timeOfImpact : NaN;
    })(), hangarConfig.hangarDimensions.ceilingHeightMeters, 0.01);
    t.check('천장 크레인 레일 > 타이탄 도크 > 캣워크 > 눈높이', hangarConfig.hangarDimensions.craneRailHeightMeters > td.heightMeters && td.heightMeters > catY && catY > H.eyeHeightMeters);
    t.check('격납고 내부는 칸막이 없는 한 공간 (중앙 → 좌우 캣워크 기둥·앞 방폭문까지 막힘 없음)', (() => {
      const o = sim.hangar.toWorld([0, 1.2, -3]); // Step 6: z −6.5에 용광로가 서므로 설비 사이(z −3)에서 쏜다
      const dirs: Array<[number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 0, -1]];
      return dirs.every(([x, y, z]) => {
        const hit = sim.world.castRay(new RAPIER.Ray(o, { x, y, z }), 40, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT);
        return hit !== null && hit.timeOfImpact > (x !== 0 ? halfW - cw - 0.6 : halfL - 6 - 1.5);
      });
    })());

    // 이동: 걷기 4.4 · 달리기 6.2 · 보행 바운스 ≤ 0.018m · 발소리
    standAt(sim, 0, -5, 90);
    sim.move = { forward: 1, right: 0, sprint: false };
    let maxBob = 0;
    run(sim, 1.2, () => {
      maxBob = Math.max(maxBob, Math.abs(sim.human.currentBobOffset));
    });
    t.near('걷기 속도 4.4 m/s', sim.human.horizontalSpeed, H.movement.walkSpeed, 0.05);
    t.check('보행 바운스 진폭 ≤ 0.018m, 0보다 큼', maxBob > 0.005 && maxBob <= H.camera.footstepBobAmpMeters + 1e-6, `${maxBob.toFixed(4)} m`);
    t.check('보행 중 발소리 신호 (playBunkerFootstep 훅)', sim.events.footsteps >= 2, `${sim.events.footsteps}회 / 1.2초`);
    sim.move = { forward: 1, right: 0, sprint: true };
    run(sim, 0.8);
    t.near('달리기 속도 6.2 m/s', sim.human.horizontalSpeed, H.movement.sprintSpeed, 0.05);
    sim.move = { forward: 0, right: 0, sprint: false };
    run(sim, 0.6);
    t.check('멈추면 속도 0 + 바운스 0', sim.human.horizontalSpeed < 0.02 && Math.abs(sim.human.currentBobOffset) < 0.002, `${sim.human.horizontalSpeed.toFixed(3)} m/s`);

    // 계단: 벽면 계단으로 4.6m 뒤쪽 캣워크까지 걸어 올라간다
    const st = sim.hangar.structure.stair;
    standAt(sim, L.backStair.startX - 1.2, st.z, -90);
    sim.move = { forward: 1, right: 0, sprint: false };
    run(sim, 2.6);
    sim.move = { forward: 0, right: 0, sprint: false };
    run(sim, 0.3);
    t.near(`계단 ${st.steps}단(단 높이 ${st.riser.toFixed(3)}m ≤ 최대 단차 ${H.collider.maxStepHeight}m)으로 4.6m 도달`, sim.human.groundHeight - sim.hangar.origin.y, catY, 0.06);
    sim.human.setLook(deg(180), 0);
    sim.move = { forward: 1, right: 0, sprint: false };
    run(sim, 0.5);
    sim.move = { forward: 0, right: 0, sprint: false };
    run(sim, 0.2);
    const onDeck = humanLocal(sim);
    t.check('계단참에서 뒤쪽 캣워크 위로 걸어 들어감 (높이 4.6m 유지)', onDeck.z > halfL - cw - 0.2 && Math.abs(onDeck.y - catY) < 0.06, `local (${onDeck.x.toFixed(2)}, ${onDeck.y.toFixed(2)}, ${onDeck.z.toFixed(2)})`);
    t.near('캣워크 위에서도 눈높이 1.80m', eyeAboveGround(sim), 1.8, 0.02);
  });
  return finishTest('1', '격납고 스케일 (1.8m 시점 한 화면) + 인간 리그 이동·계단', t);
}

// ───────────── 2. 콘솔 전체 루프 ─────────────
function testConsoleLoop(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    const stand = sim.hangar.console.standingPose();
    sim.rigs.activate(sim.human.stage, stand);
    sim.world.step();
    run(sim, 0.1);
    const focus = sim.interaction.focus;
    t.equal('콘솔 포커스 라벨', focus.prompt, '[E] 드론 원격 관제 콘솔 접속');
    t.check('포커스 거리 ≤ 2.4m', focus.distance <= H.interaction.reachMeters, `${focus.distance.toFixed(2)} m`);
    const eyeBefore = sim.camera.position.clone();

    t.equal('E → 상호작용', sim.interaction.press(), 'interact');
    t.equal('상태 DRONE_LINK_TRANSITION', sim.gsm.current, GameState.DRONE_LINK_TRANSITION);
    t.check('인간 이동 잠금 (setMovementEnabled(false))', !sim.human.isMovementEnabled);
    t.equal('단계 zoom', sim.link.phase, 'zoom');
    run(sim, CT.zoomDurationSec * 0.5);
    const zoomTarget = new THREE.Vector3();
    sim.hangar.console.zoomPose(zoomTarget, new THREE.Vector3());
    const half = sim.camera.position.distanceTo(zoomTarget) / eyeBefore.distanceTo(zoomTarget);
    t.check('줌 중간: 카메라가 모니터 쪽으로 다가가는 중', half > 0.05 && half < 0.95, `남은 거리 비율 ${half.toFixed(2)}`);
    t.check('줌 중간: FOV 70 → 62 사이', sim.camera.fov < H.camera.fovDeg && sim.camera.fov > CT.zoomFovDeg, `${sim.camera.fov.toFixed(1)}°`);
    t.check('줌 중에는 인간이 아직 활성', sim.human.isActive && !sim.drone.isActive);

    let syncAt = -1;
    let glitchStart = -1;
    const t0 = sim.time;
    run(sim, CT.zoomDurationSec, () => {
      if (sim.link.phase === 'sync') {
        syncAt = sim.time - t0 + CT.zoomDurationSec * 0.5;
        glitchStart = sim.effects.overrides.syncGlitch;
        return true;
      }
    });
    t.near('0.65초에 동기화 단계 시작', syncAt, CT.zoomDurationSec, DT * 1.5);
    t.check('동기화 시작 직후 uSyncGlitch ≈ 1', glitchStart > 0.9, glitchStart.toFixed(3));
    t.check('Human.deactivate (콜라이더 끔) → Drone.activate', !sim.human.isActive && !(sim.human.physicsCollider?.isEnabled() ?? true) && sim.drone.isActive);
    const dp = sim.drone.interpolatedPosition;
    t.check('드론은 외부 해치 출격 자세', Math.hypot(dp.x - EXTERIOR_DRONE_SPAWN.position.x, dp.z - EXTERIOR_DRONE_SPAWN.position.z) < 0.05, `(${dp.x.toFixed(2)}, ${dp.z.toFixed(2)})`);
    t.near('게이지 ResetToFull', sim.ex.gauge.currentGauge, sim.ex.gauge.maxGauge, 1e-6);
    run(sim, CT.syncStaticDurationSec * 0.5);
    const midGlitch = sim.effects.overrides.syncGlitch;
    t.check('동기화 중간 글리치 1 → 0 감소 중', midGlitch > 0.2 && midGlitch < 0.8, midGlitch.toFixed(3));
    t.check('외벽 셔터·바닥 해치 열리는 중', sim.hangar.structure.hatch.openAmount > 0 && sim.hangar.structure.hatch.targetOpen);
    run(sim, CT.syncStaticDurationSec * 0.5 + 2 * DT);
    t.equal('0.35초 뒤 DRONE_SORTIE_FPV', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    t.equal('글리치 해제', sim.effects.overrides.syncGlitch, 0);
    t.check('카메라 덮어쓰기 해제 → 드론 눈을 따름', !sim.link.cameraOverride.active && Math.abs(sim.camera.fov - droneConfig.camera.fovDeg) < 1e-6);
    run(sim, CT.hatchOpenDurationSec);
    t.equal('해치 완전 개방', sim.hangar.structure.hatch.openAmount, 1);
    t.equal('단계 기록', sim.events.linkPhases.join(','), 'zoom,sync,sortie');

    // 출격: 원석 수집 → 해치 귀환
    loadTestCargo(sim, 10);
    teleportDrone(sim, 0, -8);
    run(sim, 0.2);
    teleportDrone(sim, 0, -0.4);
    run(sim, 0.3, () => sim.gsm.current === GameState.DRONE_RETURN_NORMAL);
    t.equal('해치 센서 → DRONE_RETURN_NORMAL', sim.gsm.current, GameState.DRONE_RETURN_NORMAL);
    let returnedAt = -1;
    const r0 = sim.time;
    run(sim, SEQ.normalDeconDurationSec + 0.3, () => {
      if (sim.gsm.current === GameState.BUNKER_FPS) {
        returnedAt = sim.time - r0;
        return true;
      }
    });
    t.near('1.5초 제염 뒤 BUNKER_FPS', returnedAt, SEQ.normalDeconDurationSec, DT * 2);
    t.check('드론 비활성화 (콜라이더 끔)', !sim.drone.isActive && !(sim.drone.physicsCollider?.isEnabled() ?? false));
    t.check('인간 활성화', sim.human.isActive && (sim.human.physicsCollider?.isEnabled() ?? false));
    const hp = sim.human.interpolatedPosition;
    t.check('콘솔 앞 서는 자리로 복귀', Math.hypot(hp.x - stand.position.x, hp.z - stand.position.z) < 0.05, `(${hp.x.toFixed(2)}, ${hp.z.toFixed(2)})`);
    t.near('콘솔을 바라봄 (Yaw)', sim.human.yaw, stand.yawRad, 1e-6);
    run(sim, 0.1);
    t.near('다시 1.8m 눈높이', eyeAboveGround(sim), 1.8, 0.01);
    t.near('카메라 = 인간 눈 (FOV 70)', sim.camera.fov, H.camera.fovDeg, 1e-6);
    t.check('이동 다시 가능', sim.human.isMovementEnabled);
    t.equal('회수함 슬래그 바구니 수량 = 재고 10', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), 10);
    t.equal('재고 슬래그 10', sim.inventory.binAmount(RawMaterialType.VolcanicSlag), 10);
    t.check('Legs 석화 파츠 실물 스폰 (InBunkerRecoveryBin)', sim.hangar.bin.allPartItems.some((p) => p.partId === 'Legs' && p.partState === PartLifecycleState.InBunkerRecoveryBin));
    t.check('PartLifecycleChanged(Legs, InBunkerRecoveryBin) 발행', sim.events.partChanges.includes('Legs:InBunkerRecoveryBin'));
    const spawned = sim.events.binSpawned.at(-1);
    t.check('RecoveryBinSpawned: normal · 바구니 10 · Legs', spawned?.kind === 'normal' && spawned.crates.length === 1 && spawned.crates[0].units === 10 && spawned.parts.join() === 'Legs', JSON.stringify(spawned));
    t.check('핸드오프 → 벙커 단계 순서', sim.events.linkPhases.slice(-2).join(',') === 'handoffToBunker,bunker', sim.events.linkPhases.join(','));
    run(sim, CT.hatchOpenDurationSec + 0.1);
    t.equal('해치 닫힘', sim.hangar.structure.hatch.openAmount, 0);
    // 다시 출격 가능
    t.check('같은 콘솔에서 다시 출격 가능', sim.link.canBegin());
  });
  return finishTest('2', '콘솔 전체 루프: E → 줌 0.65s → 동기화 0.35s → 출격 → 귀환 → 제염 → 콘솔 앞 1.8m', t);
}

// ───────────── 3. 기체 격리 ─────────────
function testIsolation(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const bunker = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('벙커: FPV 피드(열기·스캔라인) 셰이더 꺼짐', !bunker.fpvFeedPass);
    t.check('벙커: 드론 FPV HUD(레티클) 꺼짐', !bunker.fpvHud);
    t.check('벙커: 드론 치즐 뷰모델 꺼짐', !bunker.droneViewmodel);
    t.check('벙커: 벙커 조준점 켜짐', bunker.bunkerHud);

    const stand = sim.hangar.console.standingPose();
    sim.rigs.activate(sim.human.stage, stand);
    sim.world.step();
    run(sim, 0.1);
    const humanCenter = sim.human.interpolatedPosition.clone();
    sim.interaction.press();
    run(sim, 0.2);
    const zoom = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('줌 단계: FPV 피드·HUD 아직 꺼짐 (모니터로 다가가는 1인칭 화면)', !zoom.fpvFeedPass && !zoom.fpvHud && !zoom.bunkerHud);
    run(sim, CT.zoomDurationSec + CT.syncStaticDurationSec);
    t.equal('출격 상태', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    const sortie = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('출격: FPV 피드·HUD·치즐 뷰모델 켜짐, 벙커 조준점 꺼짐', sortie.fpvFeedPass && sortie.fpvHud && sortie.droneViewmodel && !sortie.bunkerHud);
    t.check('출격 중 인간 콜라이더 꺼짐', !(sim.human.physicsCollider?.isEnabled() ?? true));
    // 인간이 서 있던 자리에 같은 크기 캡슐을 놓아 겹치는 것이 있는지: 인간 몸이 남아 있으면 걸린다
    const cap = new RAPIER.Capsule(H.collider.capsuleHalfHeight, H.collider.capsuleRadius);
    let blockers = 0;
    sim.world.intersectionsWithShape(humanCenter, { x: 0, y: 0, z: 0, w: 1 }, cap, () => {
      blockers++;
      return true;
    }, undefined, ((CollisionLayer.Human << 16) | CollisionLayer.Human) >>> 0);
    t.equal('출격 중 인간이 서 있던 자리에 막는 몸이 없음', blockers, 0);
    t.check('출격 중 시선 상호작용 정지 (포커스 없음)', sim.interaction.focus.entry === null);
    // 드론이 인간 자리로 들어가 보기 (콘솔 앞): 해치 셔터 안쪽은 벽이므로 드론을 직접 그 자리로 옮겨 움직여 본다
    sim.drone.activateRig({ position: { x: stand.position.x + 1, y: 0, z: stand.position.z }, yawRad: deg(90), pitchRad: 0 });
    sim.drone.setMovementEnabled(true);
    sim.world.step();
    sim.drone.setMoveInput({ forward: 1, right: 0 });
    const before = sim.drone.interpolatedPosition.clone();
    run(sim, 0.4);
    sim.drone.setMoveInput({ forward: 0, right: 0 });
    const moved = sim.drone.interpolatedPosition.clone().sub(before);
    t.check('드론이 인간이 서 있던 자리를 막힘 없이 통과', Math.abs(moved.x) > 1.2, `x 이동 ${moved.x.toFixed(2)} m`);
    // 다시 외부로 돌려놓고 긴급 회수로 벙커 복귀
    teleportDrone(sim, 0, -20);
    run(sim, 0.1);
    sim.ex.gauge.debugSetGauge(0);
    run(sim, SEQ.emergencyStaticDurationSec + SEQ.recoveryReportDurationSec + 0.3);
    t.equal('벙커 복귀', sim.gsm.current, GameState.BUNKER_FPS);
    const back = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('복귀 후: FPV 피드·HUD·뷰모델 꺼짐, 벙커 조준점 켜짐', !back.fpvFeedPass && !back.fpvHud && !back.droneViewmodel && back.bunkerHud);
    t.check('복귀 후: 드론 콜라이더 꺼짐 / 인간 콜라이더 켜짐', !(sim.drone.physicsCollider?.isEnabled() ?? false) && (sim.human.physicsCollider?.isEnabled() ?? false));
    const o = sim.effects.overrides;
    t.equal('복귀 후: 피드 덮어쓰기 모두 0', o.syncGlitch + o.staticAmount + o.blackout + o.wash + o.frost + o.forcePulse, 0);
    t.check('복귀 후: 드론 눈 앵커 숨김, 인간 눈 앵커 표시', !sim.drone.getCameraAnchor().node.visible && sim.human.eyeNode.visible);
  });
  return finishTest('3', '기체 격리: 출격 중 인간 콜라이더 꺼짐 · 벙커에서 FPV 레티클·열기 셰이더 꺼짐', t);
}

// ───────────── 4. 회수함 스폰 + 운반 ─────────────
function testBinAndCarry(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const sim = createSim();
    sim.inventory.depositToBin(RawMaterialType.VolcanicSlag, 23);
    const spawned = sim.hangar.bin.reconcile('normal');
    t.equal('23개 → 바구니 10/10/3', spawned.crates.map((c) => c.units).join('/'), '10/10/3');
    t.equal('바구니 수량 합 = 재고', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), sim.inventory.binAmount(RawMaterialType.VolcanicSlag));
    t.equal('다시 맞춰도 중복 스폰 없음', sim.hangar.bin.reconcile('normal').crates.length, 0);
    run(sim, 1.5);
    const b = hangarConfig.layout.recoveryBin;
    const inside = sim.hangar.bin.allCrates.every((c) => {
      const p = c.worldCenter(new THREE.Vector3()).sub(sim.hangar.origin);
      return Math.abs(p.x - b.position[0]) < b.sizeMeters[0] / 2 && Math.abs(p.z - b.position[2]) < b.sizeMeters[2] / 2 && p.y > 0 && p.y < b.sizeMeters[1] + 0.2;
    });
    t.check('물리로 떨어진 바구니 3개가 회수함 안에 안착', inside);
    t.check('바구니가 멈춤 (잠듦 또는 속도 ≈ 0)', sim.hangar.bin.allCrates.every((c) => c.rigidBody.isSleeping() || Math.hypot(c.rigidBody.linvel().x, c.rigidBody.linvel().y, c.rigidBody.linvel().z) < 0.05));

    // 회수함 앞에서 바구니를 바라보고 E
    standAt(sim, b.position[0], b.position[2] + 1.7, 0);
    const crate = [...sim.hangar.bin.allCrates].sort((a, c) => a.worldCenter(new THREE.Vector3()).z - c.worldCenter(new THREE.Vector3()).z).at(-1)!;
    lookAtWorld(sim, crate.worldCenter(new THREE.Vector3()));
    const f = sim.interaction.focus;
    t.check('바구니 포커스 라벨 "[E] 화산 슬래그 원석 바구니 들기 (N)"', f.entry?.kind === 'carryable' && /^\[E\] 화산 슬래그 원석 바구니 들기 \((10|3)\)$/.test(f.prompt ?? ''), f.prompt ?? 'null');
    const focusedItem = f.entry?.kind === 'carryable' ? f.entry.item : null;
    t.equal('E → 들기', sim.interaction.press(), 'pickup');
    t.check('양손 슬롯에 들림 + 강체 꺼짐', sim.carry.heldItem === focusedItem && focusedItem !== null && !focusedItem.rigidBody.isEnabled());
    run(sim, H.carryAnchor.pickupLiftDurationSec + 0.05);
    t.near('들기 애니메이션 완료 (0.28초)', sim.carry.liftProgress, 1, 1e-9);
    const a = H.carryAnchor.localOffset;
    const vp = focusedItem!.visual.position;
    t.check('CarryAnchor (0, −0.32, −0.68) 근처에 고정', Math.abs(vp.x - a[0]) < 0.03 && Math.abs(vp.y - a[1]) < 0.03 && Math.abs(vp.z - a[2]) < 1e-6, `(${vp.x.toFixed(3)}, ${vp.y.toFixed(3)}, ${vp.z.toFixed(3)})`);
    // 시선 회전 → 반대 방향 흔들림 → 멈추면 댐핑 복귀
    let peak = 0;
    for (let i = 0; i < 12; i++) {
      sim.human.applyLookDelta(30, 0);
      frame(sim);
      peak = Math.min(peak, sim.carry.swayOffset.x);
    }
    t.check('오른쪽으로 돌면 바구니가 왼쪽(−x)으로 흔들림, 최대 0.018m', peak < -0.004 && peak >= -H.carryAnchor.swayPosAmount - 1e-6, `${peak.toFixed(4)} m`);
    run(sim, 0.6);
    t.check('멈추면 λ=11 댐핑으로 제자리 복귀', Math.abs(sim.carry.swayOffset.x) < 0.0015, `${sim.carry.swayOffset.x.toFixed(4)} m`);

    // 양손 가득: 다른 바구니 거부
    const other = sim.hangar.bin.allCrates.find((c) => !c.isCarried)!;
    lookAtWorld(sim, other.worldCenter(new THREE.Vector3()));
    const f2 = sim.interaction.focus;
    t.check('다른 바구니 포커스: 막힘 표시', f2.entry?.kind === 'carryable' && f2.blocked, f2.prompt ?? 'null');
    t.equal('E → 거부', sim.interaction.press(), 'denied');
    t.check('거부 안내: 양손 가득', sim.events.notices.at(-1)?.startsWith('양손이 가득 찼습니다') ?? false, sim.events.notices.at(-1));
    t.equal('여전히 첫 바구니만 듦', sim.carry.heldItem, focusedItem);

    // 양손 가득으로 콘솔 접속 → 거부 (상태 그대로)
    sim.rigs.activate(sim.human.stage, sim.hangar.console.standingPose());
    sim.world.step();
    run(sim, 0.1);
    t.equal('들고 있는 동안 콘솔 라벨', sim.interaction.focus.prompt, '드론 원격 관제 콘솔 — 양손의 물체를 먼저 내려놓으세요 [G]');
    sim.interaction.press();
    run(sim, 0.1);
    t.equal('콘솔 거부: BUNKER_FPS 유지', sim.gsm.current, GameState.BUNKER_FPS);
    t.check('콘솔 거부 안내 "먼저 내려놓으세요"', sim.events.notices.at(-1)?.includes('먼저 내려놓으세요') ?? false, sim.events.notices.at(-1));

    // G: 벽 바로 앞이면 거부
    standAt(sim, -6, -hangarConfig.hangarDimensions.lengthMeters / 2 + 0.6, 0);
    const wallDrop = sim.carry.drop();
    t.check('벽 앞 G → 거부 (벽 너머로 떨어뜨리지 않음)', !wallDrop.ok && sim.carry.heldItem === focusedItem);

    // G: 빈 바닥에 안전하게
    standAt(sim, -2, -4, 0);
    const before = sim.human.interpolatedPosition.clone();
    const drop = sim.carry.drop();
    t.check('빈 바닥 G → 0.95m 앞에 내려놓음', drop.ok && drop.forward === H.carryAnchor.dropForwardMeters, JSON.stringify(drop));
    t.equal('양손 비움', sim.carry.heldItem, null);
    run(sim, 1.2);
    const c = focusedItem!.worldCenter(new THREE.Vector3());
    const forwardDist = before.z - c.z;
    t.check('바닥에 안착 (높이 = 바구니 반높이)', Math.abs(c.y - sim.hangar.origin.y - hangarConfig.items.crateSizeMeters[1] / 2) < 0.03, `${(c.y - sim.hangar.origin.y).toFixed(3)} m`);
    t.check('사람 앞 약 0.95m', Math.abs(forwardDist - H.carryAnchor.dropForwardMeters) < 0.12, `${forwardDist.toFixed(2)} m`);
    t.equal('내려놓아도 재고 불변식 유지', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), sim.inventory.binAmount(RawMaterialType.VolcanicSlag));

    // 다시 집어 회수함에 되돌리기
    lookAtWorld(sim, c);
    t.equal('바닥 바구니 다시 들기', sim.interaction.press(), 'pickup');
    standAt(sim, b.position[0], b.position[2] + 1.6, 0);
    lookAtWorld(sim, sim.hangar.toWorld([b.position[0], b.sizeMeters[1] - 0.1, b.position[2] + b.sizeMeters[2] / 2 - 0.03]));
    t.check('회수함 포커스: 되돌려 놓기 라벨', (sim.interaction.focus.prompt ?? '').startsWith('[E] 회수함에 되돌려 놓기'), sim.interaction.focus.prompt ?? 'null');
    t.equal('E → 회수함에 놓기', sim.interaction.press(), 'place');
    run(sim, 1.2);
    const back = (focusedItem as CarryProp).worldCenter(new THREE.Vector3()).sub(sim.hangar.origin);
    t.check('회수함 안으로 돌아감', Math.abs(back.x - b.position[0]) < b.sizeMeters[0] / 2 && Math.abs(back.z - b.position[2]) < b.sizeMeters[2] / 2, `(${back.x.toFixed(2)}, ${back.y.toFixed(2)}, ${back.z.toFixed(2)})`);
  });
  return finishTest('4', '회수함 스폰 + E 집기·흔들림 + 양손 가득·콘솔 거부 + G 내려놓기 + 되돌리기', t);
}

// ───────────── 5. 긴급 회수 → 벙커 ─────────────
function testEmergency(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    sortieFromConsole(sim);
    t.equal('콘솔 출격', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    loadTestCargo(sim, 10);
    teleportDrone(sim, 0, -40);
    run(sim, 0.1);
    sim.ex.gauge.debugSetGauge(0);
    run(sim, 0.1);
    t.equal('게이지 0 → DRONE_RETURN_EMERGENCY', sim.gsm.current, GameState.DRONE_RETURN_EMERGENCY);
    t.check('신호 두절 동안 회수함은 아직 비어 있음', sim.hangar.bin.allCrates.length === 0);
    run(sim, SEQ.emergencyStaticDurationSec + SEQ.recoveryReportDurationSec + 0.2);
    t.equal('BUNKER_FPS 복귀', sim.gsm.current, GameState.BUNKER_FPS);
    const stand = sim.hangar.console.standingPose();
    const hp = sim.human.interpolatedPosition;
    t.check('콘솔 앞 1.8m 인간으로 깔끔하게 복귀', sim.human.isActive && !sim.drone.isActive && Math.hypot(hp.x - stand.position.x, hp.z - stand.position.z) < 0.05);
    run(sim, 0.1);
    t.near('눈높이 1.80m', eyeAboveGround(sim), 1.8, 0.01);
    t.equal('재고 슬래그 7 (10 − floor(10 × 0.35))', sim.inventory.binAmount(RawMaterialType.VolcanicSlag), 7);
    t.equal('회수함에는 손실 뒤 7개만 스폰', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), 7);
    t.equal('바구니 1개', sim.hangar.bin.allCrates.length, 1);
    t.equal('Legs 실물은 회수함에 없음', sim.hangar.bin.allPartItems.length, 0);
    t.equal('Legs는 필드로 돌아감 (BuriedInField)', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
    const sp = sim.events.binSpawned.at(-1);
    t.check('RecoveryBinSpawned: emergency · 7 · 파츠 없음', sp?.kind === 'emergency' && sp.crates.length === 1 && sp.crates[0].units === 7 && sp.parts.length === 0, JSON.stringify(sp));
    t.check('콘솔 링크 대기 상태로 정리 (덮어쓰기·글리치 없음)', sim.link.phase === 'idle' && !sim.link.cameraOverride.active && sim.effects.overrides.syncGlitch === 0);
    t.check('바로 다시 출격 가능', sim.link.canBegin());
  });
  return finishTest('5', '긴급 회수: 콘솔 앞 1.8m로 깔끔한 복귀 + 손실 뒤 7개만 스폰', t);
}

// ───────────── cfg ─────────────
function testConfig(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    t.equal('humanRig.rigStage 0', H.rigStage, RigStage.HumanBunker);
    t.equal('눈높이 1.8', H.eyeHeightMeters, 1.8);
    t.check('캡슐 0.62/0.32 · 단차 0.25 · 경사 42', H.collider.capsuleHalfHeight === 0.62 && H.collider.capsuleRadius === 0.32 && H.collider.maxStepHeight === 0.25 && H.collider.maxSlopeAngleDeg === 42);
    t.check('걷기 4.4 · 달리기 6.2 · 가속 16 · 감속 20 · 중력 −19.62', H.movement.walkSpeed === 4.4 && H.movement.sprintSpeed === 6.2 && H.movement.accelLambda === 16 && H.movement.decelLambda === 20 && H.movement.gravity === -19.62);
    t.check('FOV 70 · 감도 0.0022 · Pitch −78/82 · 바운스 1.85Hz/0.018m', H.camera.fovDeg === 70 && H.camera.mouseSensitivity === 0.0022 && H.camera.minPitchDeg === -78 && H.camera.maxPitchDeg === 82 && H.camera.footstepBobFreqHz === 1.85 && H.camera.footstepBobAmpMeters === 0.018);
    t.check('상호작용 2.4m / 반지름 0.08', H.interaction.reachMeters === 2.4 && H.interaction.raycastRadiusMeters === 0.08);
    t.check('운반 앵커 (0, −0.32, −0.68) · 흔들림 0.018 · λ 11', H.carryAnchor.localOffset.join() === '0,-0.32,-0.68' && H.carryAnchor.swayPosAmount === 0.018 && H.carryAnchor.swayDampingLambda === 11);
    const d = hangarConfig.hangarDimensions;
    t.check('격납고 24 × 30 × 14 · 캣워크 4.6 · 원점 (0, 0, 18)', d.widthMeters === 24 && d.lengthMeters === 30 && d.ceilingHeightMeters === 14 && d.catwalkHeightMeters === 4.6 && d.bunkerOriginOffset.join() === '0,0,18');
    t.check('콘솔 전환 0.65 / 0.35 / 0.5 · 카메라 오프셋 (0, 0.42, 0.55)', CT.zoomDurationSec === 0.65 && CT.syncStaticDurationSec === 0.35 && CT.hatchOpenDurationSec === 0.5 && CT.consoleCameraOffset.join() === '0,0.42,0.55');
    t.near('입구 벽 = 외부 지형 끝 (rearBoundaryZ)', d.bunkerOriginOffset[2] - d.lengthMeters / 2, zonesConfig.terrain.rearBoundaryZ, 1e-9);
    t.near('외부 지붕 안테나 받침 높이 = 천장 + 지붕 두께', zonesConfig.landmarks.bunkerAntennaBaseY, d.ceilingHeightMeters + d.roofThicknessMeters, 1e-9);
    const entranceZ = d.bunkerOriginOffset[2] - d.lengthMeters / 2;
    const intruders = buildBoundaryWalls(zonesConfig).filter((w) => w.centerZ + w.halfZ > entranceZ + 1e-6 && Math.abs(w.centerX) - w.halfX < d.widthMeters / 2 - 1e-6);
    t.equal('외부 경계 능선이 격납고 안(입구 벽 선 뒤 · 폭 안)으로 파고들지 않음', intruders.map((w) => w.id).join(), '');
    t.check('입구 벽 선에 닿는 능선은 끝 맞춤(flushEnds)', buildBoundaryWalls(zonesConfig).filter((w) => Math.abs(w.centerZ + w.halfZ - entranceZ) < 1e-6).every((w) => w.flushEnds === true));
    const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    const r1 = clone(rawHangar);
    r1.hangarDimensions.bunkerOriginOffset = [0, 0, 20];
    t.throws('입구 벽이 외부 지형 끝과 어긋나면 거부', () => parseBunkerHangarConfig(r1));
    const r2 = clone(rawHangar);
    r2.hangarDimensions.stairRiserMeters = 0.3;
    t.throws('계단 단 높이 > 최대 단차면 거부 (올라갈 수 없는 계단)', () => parseBunkerHangarConfig(r2));
    const r3 = clone(rawHangar);
    r3.layout.titanDock.heightMeters = 13;
    t.throws('타이탄 도크가 크레인 레일보다 높으면 거부', () => parseBunkerHangarConfig(r3));
    const r4 = clone(rawHangar);
    r4.humanRig.rigStage = 1;
    t.throws('humanRig.rigStage ≠ HumanBunker 거부', () => parseBunkerHangarConfig(r4));
  });
  return finishTest('cfg', '벙커 설정 명세 수치·교차 검증', t);
}

export async function runStep5Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testHangarScale(), testConsoleLoop(), testIsolation(), testBinAndCarry(), testEmergency(), testConfig()];
  return buildReport('Step 5 개방형 수직 격납고 벙커 · 인간 1.8m · 콘솔 링크 전환 검증', tests, output);
}
