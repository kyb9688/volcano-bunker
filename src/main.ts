/**
 * Step 4 실행 진입점: 소형 원격 드론(0.8m) FPV로 외부 화산 3개 서브존(0 → −160m)을 수평 개척한다.
 * 코어(Core·Data) 위에 드론 리그·뷰모델·FPV 후처리·다이제틱 HUD·채굴 시스템·외부 탐사(지형·파츠·게이지·스캐너·귀환)를 조립하고,
 * 고정 1/60초 물리 틱 + 렌더 보간 루프로 돌린다. 파쇄 순간 히트스톱이 시뮬레이션 시간을 0.018초 멈춘다.
 * `?scene=testrange`로 열면 Step 2·3 화이트박스 시험장을 그대로 쓴다.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { AudioBandRouter } from './Audio/AudioBandRouter.ts';
import { Stage1ChiselAudio } from './Audio/Stage1ChiselAudio.ts';
import { EventBus } from './Core/Events/EventBus.ts';
import type { GameEventMap } from './Core/Events/GameEvents.ts';
import { evaluateFormula } from './Core/Formulas/FormulaDefinition.ts';
import { GameStateManager } from './Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from './Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from './Core/StateMachine/StatePolicyBinder.ts';
import { loadChiselHarvestConfig } from './Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from './Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from './Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from './Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from './Data/Configs/ExteriorZonesConfig.ts';
import { loadVolcanicNodesConfig } from './Data/Configs/VolcanicNodeConfig.ts';
import { BunkerInventory } from './Data/Models/BunkerInventory.ts';
import { CargoHold } from './Data/Models/CargoHold.ts';
import { PartProgressModel } from './Data/Models/PartProgressModel.ts';
import { UpgradeLevels } from './Data/Models/UpgradeLevels.ts';
import { showVerifierOverlay } from './Debug/DebugOverlay.ts';
import { runStep1Verification } from './Debug/Step1ArchitectureVerifier.ts';
import { Step2DebugHarness } from './Debug/Step2DebugHarness.ts';
import { runStep2Verification } from './Debug/Step2RigVerifier.ts';
import { Step3HarvestHarness } from './Debug/Step3HarvestHarness.ts';
import { runStep3Verification } from './Debug/Step3HarvestVerifier.ts';
import { Step4ExteriorHarness } from './Debug/Step4ExteriorHarness.ts';
import { runStep4Verification } from './Debug/Step4ExteriorVerifier.ts';
import { STEP3_NODE_PLACEMENTS } from './Debug/Step3NodeField.ts';
import { BUNKER_HATCH_POSITION, DRONE_SPAWN, buildTestRangePhysics } from './Debug/Step2TestRange.ts';
import { buildTestRangeVisuals } from './Debug/Step2TestRangeVisuals.ts';
import { Stage1HarvestKit, readAimPose } from './Harvest/Stage1HarvestKit.ts';
import { DroneRig } from './Rigs/Drone/DroneRig.ts';
import { DroneViewmodel } from './Rigs/Drone/DroneViewmodel.ts';
import { ExteriorHudLayer } from './Rigs/Drone/Fpv/ExteriorHudLayer.ts';
import { FpvEffectState } from './Rigs/Drone/Fpv/FpvEffectState.ts';
import { FpvHud } from './Rigs/Drone/Fpv/FpvHud.ts';
import { FpvPostProcess } from './Rigs/Drone/Fpv/FpvPostProcess.ts';
import { DesktopInput } from './Rigs/Shared/DesktopInput.ts';
import { EXTERIOR_DRONE_SPAWN, EXTERIOR_HATCH_POSITION, buildExteriorExpedition, partFieldOrigins } from './World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from './World/ExteriorExpedition.ts';
import { buildExteriorLayout } from './World/Terrain/ExteriorLayout.ts';
import './style.css';

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;
const SKY = '#B4AFA6';

async function boot(): Promise<void> {
  await RAPIER.init();
  await runVerifiers();

  // ── 코어 ──
  const bus = new EventBus<GameEventMap>();
  const gsm = new GameStateManager(bus);
  const rigs = new RigRegistry(bus);
  new StatePolicyBinder(bus, gsm, rigs);
  const audioRouter = new AudioBandRouter(bus);
  const balance = loadStage1BalanceConfig();
  const droneConfig = loadDroneRigConfig();
  const chiselConfig = loadChiselHarvestConfig();
  const nodesConfig = loadVolcanicNodesConfig();
  const upgrades = new UpgradeLevels(bus);
  const effectAt = (upgradeId: string) => evaluateFormula(findUpgrade(balance, upgradeId).effectFormula, upgrades.levelOf(upgradeId));
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const zonesConfig = loadExteriorZonesConfig();
  const partsConfig = loadExosuitPartsConfig();
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, console, partFieldOrigins(partsConfig));
  const exterior = new URLSearchParams(window.location.search).get('scene') !== 'testrange';
  const layout = exterior ? buildExteriorLayout(zonesConfig, partsConfig, nodesConfig) : null;

  // ── 렌더러 ──
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  // ACES는 발광 주황을 노랗게 밀어 팔레트 규칙을 깨뜨리므로 색상 보존이 좋은 Neutral을 쓴다.
  renderer.toneMapping = THREE.NeutralToneMapping;
  const app = document.querySelector<HTMLDivElement>('#app')!;
  app.appendChild(renderer.domElement);

  // ── 월드 장면 ──
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 40, 420);
  scene.add(new THREE.HemisphereLight('#F0F8FF', '#6B665D', 1.5));
  const sun = new THREE.DirectionalLight('#FFF6EA', 1.8);
  sun.position.set(-30, 60, 20);
  scene.add(sun);
  const range = exterior ? null : buildTestRangeVisuals();
  if (range) scene.add(range.root);

  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = FIXED_DT;
  if (!exterior) buildTestRangePhysics(RAPIER, world);

  // ── 드론 리그 ──
  const drone = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(drone);
  const camera = new THREE.PerspectiveCamera(droneConfig.camera.fovDeg, window.innerWidth / window.innerHeight, 0.03, 900);
  drone.getCameraAnchor().node.add(camera);
  const syncSpeed = () => drone.setSpeedMultiplier(effectAt('MoveSpeed'));
  syncSpeed();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'MoveSpeed') syncSpeed();
    if (e.upgradeId === 'CargoCapacity') cargo.setMaxCapacity(effectAt('CargoCapacity'));
  });

  // ── 1인칭 치즐 뷰모델 (별도 장면·카메라, 깊이 초기화 후 덧그림) ──
  const viewmodelScene = new THREE.Scene();
  const viewmodelCamera = new THREE.PerspectiveCamera(droneConfig.camera.viewmodelFovDeg, camera.aspect, 0.01, 10);
  viewmodelScene.add(viewmodelCamera);
  viewmodelScene.add(new THREE.HemisphereLight('#F0F8FF', '#5A554D', 1.3));
  const viewmodelSun = new THREE.DirectionalLight('#FFF6EA', 2.2);
  viewmodelSun.position.copy(sun.position).normalize();
  viewmodelScene.add(viewmodelSun);
  const viewmodel = new DroneViewmodel(droneConfig);
  viewmodelCamera.add(viewmodel.root);

  // ── FPV 피드 후처리 + 다이제틱 HUD ──
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  const post = new FpvPostProcess({ renderer, scene, camera, viewmodelScene, viewmodelCamera, config: droneConfig, effects });
  post.setSize(window.innerWidth, window.innerHeight, pixelRatio);
  const hud = new FpvHud(app, bus, droneConfig, exterior ? EXTERIOR_HATCH_POSITION : BUNKER_HATCH_POSITION);
  const exteriorHud = new ExteriorHudLayer(hud.root, bus);

  // ── 1단계 채굴: 파괴 노드 + 전방 투사 조준 + 공압 치즐 + 파편·원석 ──
  let chiselAudio: Stage1ChiselAudio | null = null;
  const unlockAudio = () => {
    const ctx = audioRouter.unlock();
    if (!chiselAudio && audioRouter.inputNode) chiselAudio = new Stage1ChiselAudio(ctx, audioRouter.inputNode, chiselConfig.audio);
  };
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  drone.cameraRig.punchRecoveryLambda = chiselConfig.impactFeel.cameraPunchRecoveryLambda;
  const harvest = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel: chiselConfig,
    nodes: nodesConfig,
    placements: layout ? layout.nodes : STEP3_NODE_PLACEMENTS,
    aim: () => readAimPose(drone.getCameraAnchor().node, drone.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(drone.interpolatedPosition),
    arms: viewmodel,
    punch: drone.cameraRig,
    audio: () => chiselAudio,
  });
  scene.add(harvest.root);
  const syncChisel = () => harvest.tool.setUpgradeLevel(upgrades.levelOf('ChiselPower'), upgrades.levelOf('ChiselAttackSpeed'));
  syncChisel();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'ChiselPower' || e.upgradeId === 'ChiselAttackSpeed') syncChisel();
  });

  // ── Step 4 외부 탐사: 3개 서브존 지형·랜드마크·석화 파츠·게이지·스캐너·귀환 ──
  let input: DesktopInput | null = null;
  const expedition: ExteriorExpedition | null = layout
    ? buildExteriorExpedition({
        rapier: RAPIER,
        world,
        bus,
        gsm,
        zonesConfig,
        partsConfig,
        layout,
        kit: harvest,
        crackStages: chiselConfig.impactFeel.crackStages,
        cargo,
        inventory,
        parts,
        drone,
        overrides: effects.overrides,
        effectAt,
        audio: () => chiselAudio,
        onReturnedToBunker: () => input?.releaseLock(),
      })
    : null;
  if (expedition) scene.add(expedition.root);

  // ── 입력 ──
  let keyboardMove = { forward: 0, right: 0 };
  let harness: Step2DebugHarness | null = null;
  let harvestHarness: Step3HarvestHarness | null = null;
  input = new DesktopInput(renderer.domElement, {
    onLook: (dx, dy) => drone.cameraRig.applyLookDelta(dx, dy),
    onMove: (forward, right) => {
      keyboardMove = { forward, right };
    },
    // 누르는 순간 1타, 누르고 있으면 1/HitsPerSec 주기로 개별 스트로크 (지속 드릴 아님)
    onPrimary: () => {
      unlockAudio();
      harvest.tool.setTriggerHeld(true);
    },
    onPrimaryRelease: () => harvest.tool.setTriggerHeld(false),
    // Step 4: 우클릭 = 파츠 스캐너
    onSecondary: () => {
      unlockAudio();
      expedition?.director.scan(drone.interpolatedPosition);
    },
    onKey: (e) => {
      if (!expedition) return;
      if (e.code === 'KeyQ') expedition.director.scan(drone.interpolatedPosition);
      if (e.code === 'KeyC') expedition.director.useCoolant();
    },
    onPointerLockChange: (locked) => harness?.setPointerLocked(locked),
  });
  // 브라우저 자동재생 규칙: 사용자 입력(키·클릭) 뒤에만 AudioContext를 만든다
  window.addEventListener('keydown', unlockAudio, { once: true });
  harness = new Step2DebugHarness({
    bus, gsm, rigs, drone, viewmodel, hud, effects, cargo, input, balance,
    gaugeMax: effectAt('DroneBatteryMax'),
    onTierKey: (tier) => harvestHarness?.setTier(tier),
    exterior: expedition
      ? {
          spawn: EXTERIOR_DRONE_SPAWN,
          setGaugeRatio: (ratio) => expedition.gauge.debugSetGauge(expedition.gauge.maxGauge * ratio),
          groundHeightAt: expedition.world.groundHeightAt,
        }
      : undefined,
  });
  harvestHarness = new Step3HarvestHarness({ bus, gsm, drone, kit: harvest, cargo, upgrades, hud, chisel: chiselConfig });
  if (expedition) {
    new Step4ExteriorHarness({
      bus, gsm, drone, kit: harvest, expedition, zonesConfig, partsConfig, cargo, inventory, parts, effects, exteriorHud, camera,
      startSortie: () => {
        harness?.startSortie();
        harness?.hideSplash();
      },
    });
  }
  renderer.domElement.addEventListener('pointerdown', unlockAudio, { once: true });
  // 출격 전: 드론을 출발점에 세워 둔다 (상태 BUNKER_FPS → 이동 잠금은 상태 정책이 정한다)
  rigs.activate(drone.stage, expedition ? EXTERIOR_DRONE_SPAWN : DRONE_SPAWN);

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = viewmodelCamera.aspect = w / h;
    camera.updateProjectionMatrix();
    viewmodelCamera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.setSize(w, h, pixelRatio);
  });

  // ── 고정 틱 루프 ──
  const localVelocity = new THREE.Vector2();
  const eyeWorld = new THREE.Vector3();
  const eyeQuat = new THREE.Quaternion();
  let accumulator = 0;
  let elapsed = 0;
  let simElapsed = 0;
  let last = -1;
  renderer.setAnimationLoop((timestamp) => {
    const dt = last < 0 ? FIXED_DT : Math.min(Math.max((timestamp - last) / 1000, 0), MAX_FRAME_DT);
    last = timestamp;
    elapsed += dt;
    // 히트스톱: 파쇄 순간 시뮬레이션 시간만 잠깐 멈춘다 (렌더·후처리 노이즈는 실제 시간)
    const simDt = harvest.consumeFrame(dt);
    harvestHarness?.recordFrame(dt, simDt);

    drone.setMoveInput(harness?.scriptedMove ?? keyboardMove);
    harvest.beforePhysics(simDt, simElapsed);
    accumulator += simDt;
    while (accumulator >= FIXED_DT) {
      drone.fixedUpdate(FIXED_DT);
      world.step();
      accumulator -= FIXED_DT;
    }
    drone.update(simDt, accumulator / FIXED_DT, simElapsed);
    harvest.afterPhysics(simDt, simElapsed);
    expedition?.update(simDt, dt, elapsed, drone.interpolatedPosition);
    simElapsed += simDt;

    const eye = drone.getCameraAnchor().node;
    eye.updateWorldMatrix(true, false);
    eye.getWorldPosition(eyeWorld);
    viewmodelCamera.quaternion.copy(eye.getWorldQuaternion(eyeQuat));
    drone.localHorizontalVelocity(localVelocity);
    viewmodel.update(simDt, {
      yawRate: drone.cameraRig.yawRate,
      pitchRate: drone.cameraRig.pitchRate,
      localVelocityX: localVelocity.x,
      localVelocityZ: localVelocity.y,
      maxSpeed: drone.effectiveMoveSpeed,
      timeSec: simElapsed,
    });
    effects.update(dt, elapsed);
    range?.update(elapsed);
    exteriorHud.update(dt);
    hud.update({ camera, eyePosition: eyeWorld, groundY: drone.interpolatedGroundY, yawRad: drone.cameraRig.yaw, timeSec: elapsed });
    harness?.update();
    post.render(dt, elapsed);
  });
}

/** Step 1·2·3·4 자동 검증을 콘솔에 남기고, 실패했을 때만 화면에 띄운다. */
async function runVerifiers(): Promise<void> {
  const step1 = runStep1Verification(console);
  const step2 = await runStep2Verification(console);
  const step3 = await runStep3Verification(console);
  const step4 = await runStep4Verification(console);
  for (const report of [step1, step2, step3, step4]) if (!report.pass) showVerifierOverlay(report);
}

void boot();
