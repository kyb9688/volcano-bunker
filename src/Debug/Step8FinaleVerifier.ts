/**
 * Step 8 자동 검증 — 원본 수식 기반 업그레이드 8종 + 다이제틱 3D 단말기 + 엑소슈트 최초 탑승 원테이크 피날레 + 1.8m ExosuitBunkerRig 출격 검증.
 * Node(`npm run check`) 및 브라우저 부트스트랩 공용 (DOM/WebGL 없이도 실행 가능).
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { evaluateAdditiveStep, evaluateCycleRate, evaluateExponentialCost, evaluateLinearMultiplier } from '../Core/Formulas/FormulaEvaluator.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadBunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { loadUpgradesConfig, mergeUpgradesIntoBalance, parseUpgradesConfig } from '../Data/Configs/UpgradesConfig.ts';
import rawUpgrades from '../Data/Configs/upgrades.config.json' with { type: 'json' };
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { ALL_EXOSUIT_PARTS, AudioFrequencyBand, PartLifecycleState, ProcessedCurrencyType, RigStage } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { UpgradeLevels } from '../Data/Models/UpgradeLevels.ts';
import { UpgradeManager } from '../Data/Models/UpgradeManager.ts';
import { AudioBandRouter } from '../Audio/AudioBandRouter.ts';
import { buildBunkerHangar } from '../Bunker/BunkerHangar.ts';
import { CarrySlotController } from '../Bunker/Carry/CarrySlotController.ts';
import { ExosuitBoardingFinaleController, FINALE_DURATION_SEC } from '../Bunker/Finale/ExosuitBoardingFinaleController.ts';
import { BunkerInteractionController } from '../Bunker/Interaction/BunkerInteractionController.ts';
import { resolveViewLayers } from '../Bunker/ViewLayers.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { DroneViewmodel } from '../Rigs/Drone/DroneViewmodel.ts';
import { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { EXOSUIT_BOB_FREQ_HZ, ExosuitBunkerRig } from '../Rigs/Exosuit/ExosuitBunkerRig.ts';
import { ExosuitViewmodel } from '../Rigs/Exosuit/ExosuitViewmodel.ts';
import { ExosuitVisorHud } from '../Rigs/Exosuit/ExosuitVisorHud.ts';
import { HumanBunkerRig } from '../Rigs/Human/HumanBunkerRig.ts';
import type { HumanMoveInput } from '../Rigs/Human/HumanBunkerRig.ts';
import { buildExteriorExpedition, partFieldOrigins } from '../World/ExteriorExpedition.ts';
import { buildExteriorLayout } from '../World/Terrain/ExteriorLayout.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const chiselConfig = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const zonesConfig = loadExteriorZonesConfig();
const partsConfig = loadExosuitPartsConfig();
const hangarConfig = loadBunkerHangarConfig();
const upgradesConfig = loadUpgradesConfig();
const balance = mergeUpgradesIntoBalance(loadStage1BalanceConfig(), upgradesConfig);

interface Sim8 {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly audioRouter: AudioBandRouter;
  readonly inventory: BunkerInventory;
  readonly upgradeLevels: UpgradeLevels;
  readonly upgradeManager: UpgradeManager;
  readonly cargo: CargoHold;
  readonly parts: PartProgressModel;
  readonly drone: DroneRig;
  readonly droneViewmodel: DroneViewmodel;
  readonly human: HumanBunkerRig;
  readonly exosuit: ExosuitBunkerRig;
  readonly exosuitViewmodel: ExosuitViewmodel;
  readonly visorHud: ExosuitVisorHud;
  readonly kit: Stage1HarvestKit;
  readonly ex: ReturnType<typeof buildExteriorExpedition>;
  readonly hangar: ReturnType<typeof buildBunkerHangar>;
  readonly carry: CarrySlotController;
  readonly interaction: BunkerInteractionController;
  readonly finale: ExosuitBoardingFinaleController;
  readonly effects: FpvEffectState;
  readonly camera: THREE.PerspectiveCamera;
  move: HumanMoveInput;
  time: number;
  accumulator: number;
  exosuitFootsteps: number;
}

let cachedLayout: ReturnType<typeof buildExteriorLayout> | null = null;

function createSim8(): Sim8 {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const audioRouter = new AudioBandRouter(bus, logger);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  const scene = new THREE.Scene();

  const inventory = new BunkerInventory(bus);
  const upgradeLevels = new UpgradeLevels(bus);
  const upgradeManager = new UpgradeManager(upgradesConfig, upgradeLevels, inventory);
  const effectAt = (id: string) => upgradeManager.evaluateEffectAt(id);

  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const parts = new PartProgressModel(bus, logger, partFieldOrigins(partsConfig));
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));

  const drone = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  const droneViewmodel = new DroneViewmodel(droneConfig);
  const human = new HumanBunkerRig({ rapier: RAPIER, world, config: hangarConfig.humanRig, bus, parent: scene, initialState: gsm.current });
  const exosuit = new ExosuitBunkerRig({ rapier: RAPIER, world, config: hangarConfig.humanRig, bus, parent: scene, initialState: gsm.current });
  rigs.register(drone);
  rigs.register(human);
  rigs.register(exosuit);

  const syncSpeed = () => drone.setSpeedMultiplier(effectAt('MoveSpeed') / droneConfig.movement.baseMaxSpeed);
  syncSpeed();

  cachedLayout ??= buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel: chiselConfig,
    nodes: nodesConfig,
    placements: cachedLayout.nodes,
    aim: () => readAimPose(drone.getCameraAnchor().node, drone.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(drone.interpolatedPosition),
    arms: droneViewmodel,
    punch: drone.cameraRig,
    seed: 13,
  });
  const syncChisel = () => kit.tool.setUpgradeLevel(upgradeManager.levelOf('ChiselPower'), upgradeManager.levelOf('ChiselAttackSpeed'));
  syncChisel();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'MoveSpeed') syncSpeed();
    if (e.upgradeId === 'CargoCapacity') cargo.setMaxCapacity(effectAt('CargoCapacity'));
    if (e.upgradeId === 'ChiselPower' || e.upgradeId === 'ChiselAttackSpeed') syncChisel();
  });

  const ex = buildExteriorExpedition({
    rapier: RAPIER,
    world,
    bus,
    gsm,
    zonesConfig,
    partsConfig,
    layout: cachedLayout,
    kit,
    crackStages: chiselConfig.impactFeel.crackStages,
    cargo,
    inventory,
    parts,
    drone,
    overrides: effects.overrides,
    effectAt,
    visuals: false,
  });

  const camera = new THREE.PerspectiveCamera(hangarConfig.humanRig.camera.fovDeg, 16 / 9, 0.03, 900);
  scene.add(camera);
  let carry: CarrySlotController | null = null;
  const activeRigObj = () => (exosuit.isActive ? exosuit : human);

  const hangar = buildBunkerHangar({
    rapier: RAPIER,
    world,
    bus,
    config: hangarConfig,
    parts,
    partsConfig,
    inventory,
    propParent: scene,
    console: { isHoldingItem: () => carry?.isHoldingItem ?? false, canLink: () => false, onLinkRequested: () => undefined },
    deny: () => undefined,
    visuals: false,
    processing: {
      hooks: {
        refineryYieldLevel: () => upgradeManager.levelOf('RefineryYield'),
        gameState: () => gsm.current,
      },
    },
    restoration: {
      hooks: {
        gsm,
        camera: () => camera,
        humanEye: () => activeRigObj().eyeNode,
        carry: () => carry,
        playerPosition: () => (activeRigObj().isActive ? activeRigObj().interpolatedPosition : null),
      },
    },
    upgradeTerminal: {
      manager: upgradeManager,
      hooks: {
        gsm,
        activeEye: () => activeRigObj().eyeNode,
        isHoldingItem: () => carry?.isHoldingItem ?? false,
        setMovementEnabled: (enabled) => activeRigObj().setMovementEnabled(enabled),
      },
    },
  });

  const anchorParent = new THREE.Object3D();
  carry = new CarrySlotController({ rapier: RAPIER, world, bus, config: hangarConfig.humanRig, holder: human, anchorParent, camera });
  const interaction = new BunkerInteractionController({
    rapier: RAPIER,
    world,
    bus,
    gsm,
    config: hangarConfig.humanRig,
    registry: hangar.registry,
    carry,
    sight: {
      eyeRay: (o, f) => activeRigObj().eyeRay(o, f),
      get physicsCollider() {
        return activeRigObj().physicsCollider;
      },
      get isActive() {
        return activeRigObj().isActive;
      },
    },
  });

  const exosuitViewmodel = new ExosuitViewmodel();
  const visorHud = new ExosuitVisorHud(null);
  const finale = new ExosuitBoardingFinaleController({
    bus,
    gsm,
    rigs,
    audioRouter,
    camera,
    dock: hangar.dock,
    airlock: hangar.structure.airlockController,
    viewmodel: exosuitViewmodel,
    visorHud,
    audio: () => null,
    beforeStart: () => {
      hangar.upgradeTerminal.snapExit();
      interaction.clearFocus();
    },
  });

  const sim: Sim8 = {
    world,
    bus,
    gsm,
    rigs,
    audioRouter,
    inventory,
    upgradeLevels,
    upgradeManager,
    cargo,
    parts,
    drone,
    droneViewmodel,
    human,
    exosuit,
    exosuitViewmodel,
    visorHud,
    kit,
    ex,
    hangar,
    carry,
    interaction,
    finale,
    effects,
    camera,
    move: { forward: 0, right: 0, sprint: false },
    time: 0,
    accumulator: 0,
    exosuitFootsteps: 0,
  };
  exosuit.onFootstep.subscribe(() => sim.exosuitFootsteps++);

  const s = hangarConfig.layout.startPose;
  const w = hangar.toWorld(s.position);
  rigs.activate(human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: THREE.MathUtils.degToRad(s.yawDeg), pitchRad: THREE.MathUtils.degToRad(s.pitchDeg) });
  world.step();
  stepFrame(sim);
  return sim;
}

function stepFrame(sim: Sim8, dt = DT): void {
  sim.human.setMoveInput(sim.move);
  sim.exosuit.setMoveInput(sim.move);
  const simDt = sim.kit.consumeFrame(dt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.drone.fixedUpdate(DT);
    sim.human.fixedUpdate(DT);
    sim.exosuit.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  const alpha = Math.max(0, sim.accumulator / DT);
  sim.drone.update(simDt, alpha, sim.time);
  sim.human.update(simDt, alpha);
  sim.exosuit.update(simDt, alpha);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.ex.update(simDt, dt, sim.time, sim.drone.interpolatedPosition);
  sim.effects.update(dt, sim.time);
  sim.interaction.update(dt);
  sim.carry.update(dt);
  sim.hangar.update(dt, sim.time, sim.human.isActive || sim.exosuit.isActive);
  sim.finale.update(dt);

  if (sim.exosuit.isActive) {
    sim.visorHud.update(sim.exosuit.yaw, sim.hangar.containsWorldPoint(sim.exosuit.interpolatedPosition));
  }

  const ov = sim.finale.cameraOverride.active
    ? sim.finale.cameraOverride
    : sim.hangar.upgradeTerminal.cameraOverride.active
      ? sim.hangar.upgradeTerminal.cameraOverride
      : sim.hangar.bench.cameraOverride;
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
  sim.time += simDt;
}

function stepRun(sim: Sim8, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    stepFrame(sim);
    if (each?.() === true) return;
  }
}

// ───────────── 테스트 1: 원본 수식 무결성 & 8종 업그레이드 연동 ─────────────
function testUpgradesFormula(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    // 1) 사전 계산 테이블 금지 검증
    t.equal('upgrades.config.json 항목 수 = 8', upgradesConfig.upgrades.length, 8);
    const badCostTable = JSON.parse(JSON.stringify(rawUpgrades)) as Record<string, unknown[]>;
    (badCostTable.upgrades[0] as Record<string, unknown>).costTable = [2, 3, 5, 8];
    t.throws('사전 계산 테이블(costTable) 삽입 시 파서 거부', () => parseUpgradesConfig(badCostTable));

    const sim = createSim8();
    const um = sim.upgradeManager;

    // 2) 전 항목 원본 수식 대조
    for (const def of upgradesConfig.upgrades) {
      for (let lv = 1; lv <= def.maxLevel; lv++) {
        const expectedVal =
          def.formulaType === 'LinearMultiplier'
            ? evaluateLinearMultiplier(def.baseValue, def.factorOrStep, lv)
            : def.formulaType === 'CycleRate'
              ? evaluateCycleRate(def.baseCycleDurationSec!, def.factorOrStep, lv)
              : evaluateAdditiveStep(def.baseValue, def.factorOrStep, lv);
        t.near(`${def.upgradeId} Lv.${lv} 효과 수식 일치`, um.evaluateEffectAt(def.upgradeId, lv), expectedVal, 1e-9);
        if (lv < def.maxLevel) {
          const costs = um.evaluateCostsAt(def.upgradeId, lv);
          def.costs.forEach((c, idx) => {
            t.equal(
              `${def.upgradeId} Lv.${lv} 비용[${idx}] = Round(${c.baseCost}*${c.growthRate}^${lv - 1})`,
              costs[idx].amount,
              evaluateExponentialCost(c.baseCost, c.growthRate, lv),
            );
          });
        }
      }
      t.near(
        `mergeUpgradesIntoBalance ${def.upgradeId} 수식 일치`,
        evaluateFormula(findUpgrade(balance, def.upgradeId).effectFormula, 4),
        um.evaluateEffectAt(def.upgradeId, 4),
        1e-9,
      );
    }

    // 3) ChiselPower Lv.1 → Lv.4 → Lv.7 구매 & 뷰모델·도구 즉시 전환
    sim.inventory.addCurrency(ProcessedCurrencyType.RebuildAlloy, 500);
    sim.inventory.addCurrency(ProcessedCurrencyType.ThermalCell, 500);
    sim.inventory.addCurrency(ProcessedCurrencyType.CoolantCartridge, 200);

    t.near('ChiselPower Lv.1 데미지 = 10.0', sim.kit.tool.stats.damage, 10.0, 1e-9);
    t.equal('ChiselPower Lv.1 → Tier 1 / 뷰모델 Tier 1', `${sim.kit.tool.currentTier}/${sim.droneViewmodel.currentTier}`, '1/1');
    for (let i = 0; i < 3; i++) t.check(`ChiselPower Lv.${i + 1}→${i + 2} 구매`, um.tryPurchaseUpgrade('ChiselPower').ok);
    t.equal('ChiselPower Lv.4 도달', um.levelOf('ChiselPower'), 4);
    t.near('ChiselPower Lv.4 데미지 = 10×(1+0.35×3) = 20.5', sim.kit.tool.stats.damage, 20.5, 1e-9);
    t.equal('ChiselPower Lv.4 → Tier 2 양팔 교대 & 뷰모델 Tier 2', `${sim.kit.tool.currentTier}/${sim.droneViewmodel.currentTier}`, '2/2');

    for (let i = 0; i < 3; i++) t.check(`ChiselPower Lv.${i + 4}→${i + 5} 구매`, um.tryPurchaseUpgrade('ChiselPower').ok);
    t.equal('ChiselPower Lv.7 도달', um.levelOf('ChiselPower'), 7);
    t.near('ChiselPower Lv.7 데미지 = 10×(1+0.35×6) = 31.0', sim.kit.tool.stats.damage, 31.0, 1e-9);
    t.equal('ChiselPower Lv.7 → Tier 3 고열 치즐 & 뷰모델 Tier 3', `${sim.kit.tool.currentTier}/${sim.droneViewmodel.currentTier}`, '3/3');
    t.check('Tier 3 코일 즉시 표시', sim.droneViewmodel.getState().heatCoilVisible);

    // 4) 나머지 7종 실시간 연동 검증
    um.tryPurchaseUpgrade('ChiselAttackSpeed'); // Lv.2
    t.near('ChiselAttackSpeed Lv.2 = 1 / (0.75 / 1.12) (주기 0.75s 기준)', sim.kit.tool.stats.hitsPerSec, 1.12 / 0.75, 1e-9);

    um.tryPurchaseUpgrade('CargoCapacity'); // Lv.2: 12 + 4 = 16
    t.equal('CargoCapacity Lv.2 = 16', sim.cargo.maxCapacity, 16);

    um.tryPurchaseUpgrade('MoveSpeed'); // Lv.2: 5.2 * 1.08 = 5.616
    t.near('MoveSpeed Lv.2 = 5.616 m/s', sim.drone.effectiveMoveSpeed, 5.2 * 1.08, 1e-9);

    um.tryPurchaseUpgrade('DroneBatteryMax'); // Lv.2: 128
    sim.ex.director.beginSortie();
    t.near('DroneBatteryMax Lv.2 = 128', sim.ex.gauge.maxGauge, 128, 1e-9);

    um.tryPurchaseUpgrade('ThermalCooling'); // Lv.2: 0.25
    t.near('ThermalCooling Lv.2 = 0.25', um.evaluateEffectAt('ThermalCooling'), 0.25, 1e-9);

    um.tryPurchaseUpgrade('PartScannerRange'); // Lv.2: 28 + 12 = 40
    t.near('PartScannerRange Lv.2 = 40m', um.evaluateEffectAt('PartScannerRange'), 40, 1e-9);

    um.tryPurchaseUpgrade('RefineryYield'); // Lv.2: 1.15
    stepFrame(sim);
    t.near('RefineryYield Lv.2 = ×1.15', sim.hangar.processing.outputMultiplier, 1.15, 1e-9);
  });
  return finishTest('upgrades.formula', '원본 수식 무결성 & 8종 업그레이드 실시간 연동', t);
}

// ───────────── 테스트 2: 다이제틱 3D 강화 단말기 포커스·구매·해제 ─────────────
function testDiegeticTerminal(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim8();
    const term = sim.hangar.upgradeTerminal;
    sim.inventory.addCurrency(ProcessedCurrencyType.RebuildAlloy, 10);

    // 단말기 앞에 서서 [E] 상호작용
    const pose = term.standingPose();
    sim.rigs.activate(sim.human.stage, pose);
    sim.world.step();
    stepRun(sim, 0.1);
    const focus = sim.interaction.focus;
    t.check('단말기 포커스 라벨 [E]', (focus.prompt ?? '').startsWith('[E] 다이제틱 강화 단말기'), focus.prompt ?? 'null');
    t.equal('E → 단말기 포커스 진입', sim.interaction.press(), 'interact');
    t.check('포커스 활성 + 인간 이동 잠금 + cameraOverride 활성', term.isFocused && !sim.human.isMovementEnabled && term.cameraOverride.active);

    stepRun(sim, 0.45);
    const alloyBefore = sim.inventory.currency(ProcessedCurrencyType.RebuildAlloy);
    t.check('키 [1] 입력으로 ChiselPower 구매', term.handleKey('Digit1'));
    t.equal('ChiselPower Lv.2 상승', sim.upgradeManager.levelOf('ChiselPower'), 2);
    t.equal('합금 2 차감', alloyBefore - sim.inventory.currency(ProcessedCurrencyType.RebuildAlloy), 2);
    t.check('스크린 요약 문자열 갱신', term.screenSummaryText.includes('ChiselPower:Lv2(13.5 DMG)'));

    t.check('ESC 키 → 포커스 해제 시작', term.handleKey('Escape'));
    stepRun(sim, 0.45);
    t.check('포커스 해제 완료 + cameraOverride 끔 + 인간 이동 복귀', !term.isFocused && !term.cameraOverride.active && sim.human.isMovementEnabled);
  });
  return finishTest('terminal.diegetic', '다이제틱 3D 강화 단말기 포커스·구매·해제', t);
}

// ───────────── 테스트 3: 엑소슈트 최초 탑승 8.5초 원테이크 피날레 ─────────────
function testOneTakeFinale(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim8();
    const dock = sim.hangar.dock;
    const airlock = sim.hangar.structure.airlockController;

    // Step 7 5/5 도크 장착 완료 상태 준비
    for (const id of ALL_EXOSUIT_PARTS) {
      sim.parts.transition(id, PartLifecycleState.InDroneCargo);
      sim.parts.transition(id, PartLifecycleState.InBunkerRecoveryBin);
      sim.parts.transition(id, PartLifecycleState.ClampedOnBench);
      sim.parts.transition(id, PartLifecycleState.Stripped);
      sim.parts.transition(id, PartLifecycleState.PowerTested);
      sim.parts.transition(id, PartLifecycleState.MountedOnDock);
    }
    stepRun(sim, 1.5);
    t.check('도크 5/5 완료 → 기동 레버 잠금 해제', dock.ignitionUnlocked);
    t.equal('피날레 전: 에어락 잠김 LED #FF4D1A', airlock.lockLedHex, '#FF4D1A');
    t.check('피날레 전: 에어락 콜라이더 활성(차단)', airlock.colliderEnabled);

    // 기동 레버 앞에 서서 레버를 바라보고 [E] 당김
    const lw = dock.leverWorld();
    const o = sim.hangar.origin;
    sim.rigs.activate(sim.human.stage, {
      position: { x: lw.x, y: o.y, z: lw.z - 1.1 },
      yawRad: Math.PI,
      pitchRad: 0,
    });
    sim.world.step();
    stepRun(sim, 0.05);
    const eyePos = new THREE.Vector3();
    sim.human.eyeNode.getWorldPosition(eyePos);
    const toLever = lw.clone().sub(eyePos);
    sim.human.setLook(Math.atan2(-toLever.x, -toLever.z), Math.atan2(toLever.y, Math.hypot(toLever.x, toLever.z)));
    stepRun(sim, 0.05);
    t.equal('레버 E → STAGE1_FINALE_BOARDING 전이', `${sim.interaction.press()}/${sim.gsm.current}`, `interact/${GameState.STAGE1_FINALE_BOARDING}`);
    t.check('피날레 시작: 카메라 덮어쓰기 활성 + 인간 이동 잠금', sim.finale.isRunning && sim.finale.cameraOverride.active && !sim.human.isMovementEnabled);

    // 0.0s ~ 8.5s 원테이크 매 프레임 추적
    let maxBlackout = 0;
    let sawDorsalOpen = false;
    let sawArmorClose = false;
    let sawVisorDescent = false;
    let sawBootScan = false;
    let sawStage2Band = false;
    let sawHarnessRelease = false;
    let sawAirlockUnlock = false;

    const totalFrames = Math.ceil((FINALE_DURATION_SEC + 0.1) / DT);
    for (let i = 0; i < totalFrames; i++) {
      stepFrame(sim);
      maxBlackout = Math.max(maxBlackout, sim.effects.overrides.blackout);
      if (dock.dorsalOpenDeg >= 64) sawDorsalOpen = true;
      if (sim.exosuitViewmodel.armorCloseProgress >= 0.99) sawArmorClose = true;
      if (sim.exosuitViewmodel.visorDescentProgress >= 0.99) sawVisorDescent = true;
      if (sim.exosuitViewmodel.visorBootDim > 0.2 && sim.exosuitViewmodel.visorBootDim < 0.7 && sim.visorHud.visibleElements.length >= 3) {
        sawBootScan = true;
      }
      if (sim.audioRouter.currentBand === AudioFrequencyBand.Stage2_MidLowHeavy) sawStage2Band = true;
      if (dock.harnessReleased >= 0.99) sawHarnessRelease = true;
      if (airlock.isUnlocked && airlock.lockLedHex === '#00E5FF') sawAirlockUnlock = true;
      if (sim.finale.isCompleted) break;
    }

    t.equal('원테이크 중 암전(blackout) 0', maxBlackout, 0);
    t.check('원테이크 중 카메라 순간이동(컷) 없음 (프레임 이동 < 0.18m)', sim.finale.maxCameraJumpMeters < 0.18, `${sim.finale.maxCameraJumpMeters.toFixed(4)}m`);
    t.check('Beat 1: 기동 레버 70° 체결', dock.finaleLeverLatched);
    t.check('Beat 2: 등판 장갑 ±65° 개방', sawDorsalOpen);
    const yawSpan = sim.finale.yawHistory.length >= 2 ? sim.finale.yawHistory.at(-1)! - sim.finale.yawHistory[0] : 0;
    t.near('Beat 3: 등판 진입 중 Yaw 180°(π rad) 회전', yawSpan, Math.PI, 0.08);
    t.check('Beat 4: 장갑 폐쇄 + 곡면 헬멧 바이저 하강', sawArmorClose && sawVisorDescent);
    t.check('Beat 5: 0.25s 감광·시안 스캔라인·2단계 HUD 점등', sawBootScan && sim.visorHud.visibleElements.length === 5);
    t.check('Beat 5: 오디오 대역 Stage2_MidLowHeavy 해방', sawStage2Band);
    t.check('Beat 6: 도크 해제 + -0.045m 착지 반동', sawHarnessRelease && sim.finale.peakLandingRecoilMeters <= -0.04);
    t.check('Beat 7: 에어락 #00E5FF 전환·개방·콜라이더 비활성·완료 배너', sawAirlockUnlock && airlock.openAmount > 0.9 && !airlock.colliderEnabled && sim.visorHud.bannerVisible);

    // 피날레 종료 후 상태
    t.equal('피날레 완료 → BUNKER_FPS 복귀', sim.gsm.current, GameState.BUNKER_FPS);
    t.equal('활성 기체 = RigStage.Stage2_Exosuit', sim.rigs.activeRig?.stage, RigStage.Stage2_Exosuit);
    t.check('ExosuitBunkerRig 활성 + 이동 허용 + 인간 비활성', sim.exosuit.isActive && sim.exosuit.isMovementEnabled && !sim.human.isActive);
    t.equal('시점 레이어: exosuitViewmodel 활성, droneViewmodel 비활성', `${resolveViewLayers(sim.gsm.current, sim.drone.isActive, sim.exosuit.isActive).exosuitViewmodel}/${resolveViewLayers(sim.gsm.current, sim.drone.isActive, sim.exosuit.isActive).droneViewmodel}`, 'true/false');
  });
  return finishTest('finale.onetake', '엑소슈트 최초 탑승 8.5초 원테이크 피날레', t);
}

// ───────────── 테스트 4: ExosuitBunkerRig 개방된 에어락 문턱 통과 및 외부 1.8m 조망 ─────────────
function testExosuitWalkout(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const sim = createSim8();
    const airlock = sim.hangar.structure.airlockController;
    airlock.setOpenProgress(1);
    sim.exosuitViewmodel.snapEquipped();
    sim.visorHud.setActive(true);
    sim.visorHud.setBootScanProgress(1);

    const dw = airlock.doorwayWorld;
    // 2층 캣워크 에어락 안쪽 (x_local = -10.6, y = 4.6, z = -9.5)에 엑소슈트 배치, -X(외부) 바라봄
    sim.rigs.activate(sim.exosuit.stage, { position: { x: dw.x + 1.4, y: dw.y, z: dw.z }, yawRad: Math.PI / 2, pitchRad: 0 });
    sim.world.step();
    stepRun(sim, 0.1);
    t.check('에어락 안쪽(격납고 내부)에서 시작', sim.hangar.containsWorldPoint(sim.exosuit.interpolatedPosition));

    sim.move = { forward: 1, right: 0, sprint: false };
    stepRun(sim, 1.5);
    sim.move = { forward: 0, right: 0, sprint: false };
    stepRun(sim, 0.2);

    const eye = new THREE.Vector3();
    sim.exosuit.eyeNode.getWorldPosition(eye);
    const localX = sim.exosuit.interpolatedPosition.x - sim.hangar.origin.x;
    t.check('개방된 중형 에어락 문턱을 통과해 외부 데크로 이동 (x_local < -13m)', localX < -13.0, `localX=${localX.toFixed(2)}m`);
    t.check('격납고 외부 판정 (containsWorldPoint = false)', !sim.hangar.containsWorldPoint(sim.exosuit.interpolatedPosition));
    t.near('외부에서도 엑소슈트 눈높이 1.80m 유지', eye.y - sim.exosuit.smoothedGroundHeight, 1.8, 0.02);
    t.equal('묵직한 서보 보행 리듬 = 1.45Hz', sim.exosuit.footstepBobFreqHz, EXOSUIT_BOB_FREQ_HZ);
    t.check('보행 중 중저음 금속 발소리 신호 발행', sim.exosuitFootsteps >= 2, `${sim.exosuitFootsteps}회`);
    t.equal('바이저 HUD 외기 모드 SURFACE 전환', sim.visorHud.environmentMode, 'SURFACE');
  });
  return finishTest('exosuit.walkout', 'ExosuitBunkerRig 개방된 에어락 문턱 통과 및 1.8m 외부 조망', t);
}

export async function runStep8Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testUpgradesFormula(), testDiegeticTerminal(), testOneTakeFinale(), testExosuitWalkout()];
  return buildReport('Step 8 업그레이드 8종 · 다이제틱 단말기 · 원테이크 피날레 · 엑소슈트 리그', tests, output);
}
