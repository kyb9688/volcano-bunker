/**
 * Step 5 실행 진입점: 개방형 수직 격납고 벙커(인간 1.8m 1인칭)에서 시작해, 원격 관제 콘솔 줌인 링크로
 * 소형 원격 드론(0.8m) FPV로 갈아타 외부 화산 3개 서브존(0 → −160m)을 수평 개척하고, 해치로 귀환하면 다시 콘솔 앞 1.8m로 돌아온다.
 * 카메라는 어느 기체의 자식도 아니다: 매 프레임 활성 기체의 눈 앵커(또는 콘솔 전환 덮어쓰기 자세)를 복사한다.
 * 코어(Core·Data) 위에 드론 리그·뷰모델·FPV 후처리·다이제틱 HUD·채굴 시스템·외부 탐사(지형·파츠·게이지·스캐너·귀환)를 조립하고,
 * 고정 1/60초 물리 틱 + 렌더 보간 루프로 돌린다. 파쇄 순간 히트스톱이 시뮬레이션 시간을 0.018초 멈춘다.
 * `?scene=testrange`로 열면 Step 2·3 화이트박스 시험장을 그대로 쓴다.
 */
import { FastWorldStep } from './Core/Physics/FastWorldStep';
import { ZoneVisibility } from './Render/Performance/ZoneVisibility';
import { QualityController } from './Render/Performance/QualityController';
import { PerformanceOverlay } from './Render/Performance/PerformanceOverlay';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioBandRouter } from './Audio/AudioBandRouter.ts';
import { BunkerHangarAudio } from './Audio/BunkerHangarAudio.ts';
import { Step8FinaleAndUpgradeAudio } from './Audio/Step8FinaleAndUpgradeAudio.ts';
import { WorkshopProcessingAudio } from './Audio/WorkshopProcessingAudio.ts';
import { Stage1ChiselAudio } from './Audio/Stage1ChiselAudio.ts';
import { buildBunkerHangar } from './Bunker/BunkerHangar.ts';
import { ExosuitBoardingFinaleController } from './Bunker/Finale/ExosuitBoardingFinaleController.ts';
import { resolveViewLayers } from './Bunker/ViewLayers.ts';
import { CarrySlotController } from './Bunker/Carry/CarrySlotController.ts';
import { ConsoleLinkTransitionController } from './Bunker/Console/ConsoleLinkTransitionController.ts';
import { BunkerHud } from './Bunker/Interaction/BunkerHud.ts';
import { BunkerInteractionController } from './Bunker/Interaction/BunkerInteractionController.ts';
import { GameState } from './Core/StateMachine/GameState.ts';
import { loadBunkerHangarConfig } from './Data/Configs/BunkerHangarConfig.ts';
import { Step5BunkerHarness } from './Debug/Step5BunkerHarness.ts';
import { ExosuitBunkerRig } from './Rigs/Exosuit/ExosuitBunkerRig.ts';
import { ExosuitViewmodel } from './Rigs/Exosuit/ExosuitViewmodel.ts';
import { ExosuitVisorHud } from './Rigs/Exosuit/ExosuitVisorHud.ts';
import { HumanBunkerRig } from './Rigs/Human/HumanBunkerRig.ts';
import { EventBus } from './Core/Events/EventBus.ts';
import type { GameEventMap } from './Core/Events/GameEvents.ts';
import { GameStateManager } from './Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from './Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from './Core/StateMachine/StatePolicyBinder.ts';
import { loadChiselHarvestConfig } from './Data/Configs/ChiselHarvestConfig.ts';
import { loadStage1BalanceConfig, maxZoneHeatMultiplier } from './Data/Configs/ConfigLoader.ts';
import { loadUpgradesConfig, mergeUpgradesIntoBalance } from './Data/Configs/UpgradesConfig.ts';
import { loadDroneRigConfig } from './Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from './Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from './Data/Configs/ExteriorZonesConfig.ts';
import { loadVolcanicNodesConfig } from './Data/Configs/VolcanicNodeConfig.ts';
import { BunkerInventory } from './Data/Models/BunkerInventory.ts';
import { CargoHold } from './Data/Models/CargoHold.ts';
import { PartProgressModel } from './Data/Models/PartProgressModel.ts';
import { UpgradeLevels } from './Data/Models/UpgradeLevels.ts';
import { UpgradeManager } from './Data/Models/UpgradeManager.ts';
import { showVerifierOverlay } from './Debug/DebugOverlay.ts';
import { runStep1Verification } from './Debug/Step1ArchitectureVerifier.ts';
import { Step2DebugHarness } from './Debug/Step2DebugHarness.ts';
import { runStep2Verification } from './Debug/Step2RigVerifier.ts';
import { Step3HarvestHarness } from './Debug/Step3HarvestHarness.ts';
import { runStep3Verification } from './Debug/Step3HarvestVerifier.ts';
import { Step4ExteriorHarness } from './Debug/Step4ExteriorHarness.ts';
import { runStep4Verification } from './Debug/Step4ExteriorVerifier.ts';
import { runStep5Verification } from './Debug/Step5BunkerVerifier.ts';
import { Step6WorkshopHarness } from './Debug/Step6WorkshopHarness.ts';
import { runStep6Verification } from './Debug/Step6WorkshopVerifier.ts';
import { loadProcessingStationsConfig } from './Data/Configs/ProcessingStationsConfig.ts';
import { loadPartRestorationConfig } from './Data/Configs/PartRestorationConfig.ts';
import { RestorationAndDockAudio } from './Audio/RestorationAndDockAudio.ts';
import { RestorationViewHud } from './Bunker/Restoration/RestorationViewHud.ts';
import { Step7RestorationHarness } from './Debug/Step7RestorationHarness.ts';
import { runStep7Verification } from './Debug/Step7RestorationVerifier.ts';
import { Step8FinaleHarness } from './Debug/Step8FinaleHarness.ts';
import { runStep8Verification } from './Debug/Step8FinaleVerifier.ts';
import { runOverhaulVerification } from './Debug/OverhaulStage1Verifier.ts';
import { GAME_STATE_POLICIES } from './Core/StateMachine/GameState.ts';
import { STEP3_NODE_PLACEMENTS } from './Debug/Step3NodeField.ts';
import { BUNKER_HATCH_POSITION, DRONE_SPAWN, buildTestRangePhysics } from './Debug/Step2TestRange.ts';
import { buildTestRangeVisuals } from './Debug/Step2TestRangeVisuals.ts';
import { Stage1HarvestKit, readAimPose } from './Harvest/Stage1HarvestKit.ts';
import { DroneRig } from './Rigs/Drone/DroneRig.ts';
import { DroneViewmodel } from './Rigs/Drone/DroneViewmodel.ts';
import { ExteriorHudLayer } from './Rigs/Drone/Fpv/ExteriorHudLayer.ts';
import { WorldSpaceLabelSystem } from './Rigs/Drone/Fpv/WorldSpaceLabelSystem.ts';
import type { WorldLabelSpec } from './Rigs/Drone/Fpv/WorldSpaceLabelSystem.ts';
import { FpvEffectState } from './Rigs/Drone/Fpv/FpvEffectState.ts';
import { FpvHud } from './Rigs/Drone/Fpv/FpvHud.ts';
import { FpvPostProcess } from './Rigs/Drone/Fpv/FpvPostProcess.ts';
import { DesktopInput } from './Rigs/Shared/DesktopInput.ts';
import { EXTERIOR_DRONE_SPAWN, EXTERIOR_HATCH_POSITION, buildExteriorExpedition, partFieldOrigins } from './World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from './World/ExteriorExpedition.ts';
import { buildExteriorLayout } from './World/Terrain/ExteriorLayout.ts';
import { VolcanicAtmosphere } from './World/Atmosphere/VolcanicAtmosphere.ts';
import { ConsoleGuidance } from './Bunker/Console/ConsoleGuidance.ts';
import { loadConsoleGuidanceConfig } from './Data/Configs/ConsoleGuidanceConfig.ts';
import './style.css';

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;

/** index.html의 시작 화면 문구 (모듈을 받는 동안부터 보인다). */
function setBootStatus(text: string): void {
  const el = document.getElementById('boot-status');
  if (el) el.textContent = text;
}

function hideBootStatus(): void {
  document.getElementById('boot-screen')?.remove();
}

async function boot(): Promise<void> {
  setBootStatus('물리 엔진 준비 중');
  await RAPIER.init();
  setBootStatus('벙커 짓는 중');
  if (new URLSearchParams(window.location.search).get('verify') === '1') {
    await runVerifiers();
  }

  // ── 코어 ──
  const bus = new EventBus<GameEventMap>();
  const gsm = new GameStateManager(bus);
  const rigs = new RigRegistry(bus);
  new StatePolicyBinder(bus, gsm, rigs);
  const audioRouter = new AudioBandRouter(bus);
  const upgradesConfig = loadUpgradesConfig();
  const balance = mergeUpgradesIntoBalance(loadStage1BalanceConfig(), upgradesConfig);
  const droneConfig = loadDroneRigConfig();
  const chiselConfig = loadChiselHarvestConfig();
  const nodesConfig = loadVolcanicNodesConfig();
  const upgrades = new UpgradeLevels(bus);
  const zonesConfig = loadExteriorZonesConfig();
  const partsConfig = loadExosuitPartsConfig();
  const inventory = new BunkerInventory(bus);
  const upgradeManager = new UpgradeManager(upgradesConfig, upgrades, inventory);
  const effectAt = (upgradeId: string) => upgradeManager.evaluateEffectAt(upgradeId);
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const parts = new PartProgressModel(bus, console, partFieldOrigins(partsConfig));
  const exterior = new URLSearchParams(window.location.search).get('scene') !== 'testrange';
  const layout = exterior ? buildExteriorLayout(zonesConfig, partsConfig, nodesConfig) : null;
  const hangarConfig = exterior ? loadBunkerHangarConfig() : null;

  // ── 렌더러 ──
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  // 수정사항 #2: 필름 같은 대비의 ACES Filmic + 노출 1.08 (발광 주황은 toneMapped=false 재질로 팔레트 값을 지킨다)
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  const app = document.querySelector<HTMLDivElement>('#app')!;
  app.appendChild(renderer.domElement);

  // ── 월드 장면 ──
  const scene = new THREE.Scene();
  // 대규모 개편 3: 호박·적갈색 화산 대기 + 기울어진 #FF9B54 주광 그림자 + #4A2C24 앰비언트
  const hemi = new THREE.HemisphereLight('#FFFFFF', '#FFFFFF', 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#FFFFFF', 1.8);
  scene.add(sun);
  const atmosphere = new VolcanicAtmosphere();
  atmosphere.apply(scene, hemi, sun, renderer);
  const range = exterior ? null : buildTestRangeVisuals();
  if (range) scene.add(range.root);

  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = FIXED_DT;
  // 매 스텝 콜라이더 표 전체를 훑는 world.step() 대신 파이프라인만 돌린다 (외부 지형 콜라이더 수천 개)
  const physicsStep = new FastWorldStep(world);
  if (!exterior) buildTestRangePhysics(RAPIER, world);

  // ── 드론 리그 ──
  const drone = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(drone);
  const camera = new THREE.PerspectiveCamera(droneConfig.camera.fovDeg, window.innerWidth / window.innerHeight, 0.03, 900);
  // 카메라는 장면 직속: 매 프레임 활성 기체 눈 앵커(또는 콘솔 전환 자세)를 따라간다
  scene.add(camera);
  const syncSpeed = () => drone.setSpeedMultiplier(effectAt('MoveSpeed') / droneConfig.movement.baseMaxSpeed);
  syncSpeed();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'MoveSpeed') syncSpeed();
    if (e.upgradeId === 'CargoCapacity') cargo.setMaxCapacity(effectAt('CargoCapacity'));
  });

  // ── 1인칭 치즐 뷰모델 (별도 장면·카메라, 깊이 초기화 후 덧그림) ──
  const viewmodelScene = new THREE.Scene();
  const viewmodelCamera = new THREE.PerspectiveCamera(droneConfig.camera.viewmodelFovDeg, camera.aspect, 0.01, 10);
  viewmodelScene.add(viewmodelCamera);
  // 해머 팔은 외부 대기색으로 물들되 금속 형태가 읽히도록 약간 밝은 반구광을 쓴다
  viewmodelScene.add(new THREE.HemisphereLight(atmosphere.hemisphereSky.clone().lerp(new THREE.Color('#FFFFFF'), 0.45), atmosphere.hemisphereGround, 1.5));
  const viewmodelSun = new THREE.DirectionalLight(atmosphere.sunColor, 2.4);
  viewmodelSun.position.copy(sun.position).normalize();
  viewmodelScene.add(viewmodelSun);
  // 뷰모델 전용 보조광: 화산 하늘색이 어두워도 곡괭이의 강철·크롬·주황 도색 대비가 죽지 않게 좌상단 쿨 필과 우상단 웜 림을 따로 준다
  const viewmodelFill = new THREE.DirectionalLight('#CFE2F4', 1.25);
  viewmodelFill.position.set(-0.55, 0.75, 0.55);
  viewmodelScene.add(viewmodelFill);
  const viewmodelRim = new THREE.DirectionalLight('#FFB27A', 0.95);
  viewmodelRim.position.set(0.85, 0.4, -0.9);
  viewmodelScene.add(viewmodelRim);
  // 수정사항 #2: 화산 하늘 PMREM 환경맵 (금속 해머가 검은 덩어리로 죽지 않게 반사·간접광 근원)
  const volcanicEnvironment = atmosphere.environment(renderer);
  let roomEnvironment: THREE.Texture | null = null;
  viewmodelScene.environment = volcanicEnvironment;
  viewmodelScene.environmentIntensity = 0.9;
  const viewmodel = new DroneViewmodel(droneConfig);
  viewmodelCamera.add(viewmodel.root);
  const exosuitViewmodel = new ExosuitViewmodel();
  viewmodelCamera.add(exosuitViewmodel.root);
  exosuitViewmodel.root.visible = false;

  // ── FPV 피드 후처리 + 다이제틱 HUD ──
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  const post = new FpvPostProcess({ renderer, scene, camera, viewmodelScene, viewmodelCamera, config: droneConfig, effects });
  post.setSize(window.innerWidth, window.innerHeight, pixelRatio);
  // 그래픽 품질 단계 + 동적 해상도 (F3 성능 진단 · F4 품질 순환)
  const quality = new QualityController({
    renderer,
    sun,
    bloomPass: post.bloomPass,
    applyPixelRatio: (ratio) => {
      renderer.setPixelRatio(ratio);
      renderer.setSize(window.innerWidth, window.innerHeight);
      post.setSize(window.innerWidth, window.innerHeight, ratio);
    },
  });
  const perf = new PerformanceOverlay(document.body, renderer, quality);
  (window as unknown as { __vbPerf?: () => Record<string, number | string> }).__vbPerf = () => perf.snapshot();
  const hud = new FpvHud(app, bus, droneConfig, exterior ? EXTERIOR_HATCH_POSITION : BUNKER_HATCH_POSITION);
  const exteriorHud = new ExteriorHudLayer(hud.root, bus);

  // ── Step 5 벙커 격납고 + 인간 1.8m 리그 + Step 8 엑소슈트 1.8m 리그 ──
  let bunkerAudio: BunkerHangarAudio | null = null;
  let workshopAudio: WorkshopProcessingAudio | null = null;
  let step8Audio: Step8FinaleAndUpgradeAudio | null = null;
  const processingConfig = hangarConfig ? loadProcessingStationsConfig() : null;
  // Step 7: 파츠 복원대·조립 도크
  let restorationAudio: RestorationAndDockAudio | null = null;
  const restorationConfig = hangarConfig ? loadPartRestorationConfig() : null;
  const collectorFeet = new THREE.Vector3();
  const collectorHand = new THREE.Vector3();
  let link: ConsoleLinkTransitionController | null = null;
  let carry: CarrySlotController | null = null;
  let interaction: BunkerInteractionController | null = null;
  let bunkerHud: BunkerHud | null = null;
  let input: DesktopInput | null = null;
  const human = hangarConfig ? new HumanBunkerRig({ rapier: RAPIER, world, config: hangarConfig.humanRig, bus, parent: scene, initialState: gsm.current }) : null;
  if (human) {
    rigs.register(human);
    human.onFootstep.subscribe((e) => bunkerAudio?.playBunkerFootstep(e.intensity, e.sprinting));
  }
  const exosuit = hangarConfig ? new ExosuitBunkerRig({ rapier: RAPIER, world, config: hangarConfig.humanRig, bus, parent: scene, initialState: gsm.current }) : null;
  if (exosuit) {
    rigs.register(exosuit);
    exosuit.onFootstep.subscribe((e) => step8Audio?.playExosuitFootstep(e.intensity, e.sprinting));
  }
  const activeBunkerRig = () => (exosuit?.isActive ? exosuit : human);
  const visorHud = new ExosuitVisorHud(app);
  const hangar = hangarConfig
    ? buildBunkerHangar({
        rapier: RAPIER,
        world,
        bus,
        config: hangarConfig,
        parts,
        partsConfig,
        inventory,
        propParent: scene,
        console: {
          isHoldingItem: () => carry?.isHoldingItem ?? false,
          canLink: () => link?.canBegin() ?? false,
          onLinkRequested: () => link?.beginSortie(),
        },
        deny: () => bunkerAudio?.playDeny(),
        // Step 7: 복원대(상태 머신 PART_RESTORATION_VIEW·카메라 포커스·양손 회수) + 조립 도크(반경 판정·정비 암 오디오)
        restoration: {
          config: restorationConfig ?? undefined,
          hooks: {
            gsm,
            camera: () => camera,
            humanEye: () => activeBunkerRig()?.getCameraAnchor().node ?? null,
            carry: () => carry,
            audio: () => restorationAudio,
            playerPosition: () => {
              const r = activeBunkerRig();
              return r?.isActive ? r.interpolatedPosition : null;
            },
          },
        },
        // Step 6: 2차 가공 공방 — RefineryYield 레벨, 오디오, 근접 회수(벙커 1인칭일 때만), 드론 출격 중 상태 기록
        processing: {
          config: processingConfig ?? undefined,
          hooks: {
            refineryYieldLevel: () => upgrades.levelOf('RefineryYield'),
            audio: () => workshopAudio,
            gameState: () => gsm.current,
            collector: () => {
              const r = activeBunkerRig();
              if (!r?.isActive || gsm.current !== GameState.BUNKER_FPS) return null;
              collectorFeet.copy(r.interpolatedPosition);
              const eye = r.getCameraAnchor().node;
              eye.updateWorldMatrix(true, false);
              eye.getWorldPosition(collectorHand);
              collectorHand.y -= 0.45;
              return { feet: collectorFeet, hand: collectorHand };
            },
          },
        },
        // Step 8: 원본 수식 업그레이드 단말기
        upgradeTerminal: {
          manager: upgradeManager,
          hooks: {
            gsm,
            activeEye: () => activeBunkerRig()?.getCameraAnchor().node ?? null,
            isHoldingItem: () => carry?.isHoldingItem ?? false,
            setMovementEnabled: (enabled) => activeBunkerRig()?.setMovementEnabled(enabled),
            setCursorLocked: (locked) => {
              if (locked) input?.requestLock();
              else input?.releaseLock();
            },
            audio: () => step8Audio,
            deny: () => bunkerAudio?.playDeny(),
          },
        },
      })
    : null;
  if (hangar) {
    scene.add(hangar.root);
    // 금속 PBR이 검게 죽지 않도록 실내 환경맵 (세기는 벙커 안/밖 설정값으로 섞는다)
    const pmrem = new THREE.PMREMGenerator(renderer);
    roomEnvironment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = roomEnvironment;
    pmrem.dispose();
    hangar.bindGlobalLights(hemi, sun, scene);
  }
  // 대규모 개편 1: 시작 위치 → 드론 출격 콘솔 유도 (바닥 흐름 띠 + 스포트라이트 + 첫 출격 전 맥동 표지)
  const consoleGuidance = hangar
    ? new ConsoleGuidance({ config: loadConsoleGuidanceConfig(), bus, console: hangar.console, origin: hangar.origin, parent: scene })
    : null;

  // ── 1단계 채굴: 파괴 노드 + 전방 투사 조준 + 공압 치즐 + 파편·원석 ──
  let chiselAudio: Stage1ChiselAudio | null = null;
  const unlockAudio = () => {
    const ctx = audioRouter.unlock();
    if (!chiselAudio && audioRouter.inputNode) chiselAudio = new Stage1ChiselAudio(ctx, audioRouter.inputNode, chiselConfig.audio);
    if (!bunkerAudio && hangarConfig && audioRouter.inputNode) bunkerAudio = new BunkerHangarAudio(ctx, audioRouter.inputNode, hangarConfig.audio);
    if (!workshopAudio && processingConfig && audioRouter.inputNode) workshopAudio = new WorkshopProcessingAudio(ctx, audioRouter.inputNode, processingConfig.audio);
    if (!restorationAudio && restorationConfig && audioRouter.inputNode) restorationAudio = new RestorationAndDockAudio(ctx, audioRouter.inputNode, restorationConfig.audio);
    if (!step8Audio && audioRouter.inputNode) step8Audio = new Step8FinaleAndUpgradeAudio(ctx, audioRouter.inputNode);
  };
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  drone.cameraRig.punchRecoveryLambda = chiselConfig.impactJuice.punchRecoveryLambda;
  drone.cameraRig.fovSpringDampingRatio = chiselConfig.impactJuice.fovSpringDampingRatio;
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
        // Step 5: 드론 비활성화 → 회수함 실물 스폰 → 콘솔 앞 1.8m 인간 활성화 (BUNKER_FPS 직전)
        handoffToBunker: (kind) => link?.handoffToBunker(kind),
      })
    : null;
  if (expedition) {
    scene.add(expedition.root);
    atmosphere.enableShadows(expedition.world.root);
  }
  // 격납고 안에서는 외부를, 밖에서는 격납고를 그리지 않는다 (메시·광원 모두). 시험장에서는 쓰지 않는다.
  const zones =
    hangar && expedition
      ? new ZoneVisibility(
          [...collectLights(hangar.root), ...(consoleGuidance ? [consoleGuidance.root] : [])],
          [harvest.root, expedition.root],
        )
      : null;
  // 품질 단계별 외부 부담: 돌 상세 LOD 거리 · 광물 소품 그림자
  const applyExteriorQuality = () => {
    const tier = quality.tier;
    expedition?.tiles.setLodScale(tier === 'high' ? 1 : tier === 'medium' ? 0.7 : 0.45);
    expedition?.tiles.setMineralShadows(tier === 'high');
  };
  quality.onChange(applyExteriorQuality);
  applyExteriorQuality();

  // ── 월드 라벨: 수정사항 #2부터 귀환 해치만 (매몰 파츠·광물은 글자 없이 3D 형태·반짝임·스캐너 방향으로만 찾는다) ──
  const worldLabels = new WorldSpaceLabelSystem(hud.root, { showWithinMeters: 18, aimRadiusPx: 70, maxLabels: 6, aimMaxMeters: 35 });
  if (expedition) {
    const hatchLabel: WorldLabelSpec[] = [{ id: 'HATCH', position: { x: EXTERIOR_HATCH_POSITION.x, y: 1.5, z: EXTERIOR_HATCH_POSITION.z }, text: '벙커 귀환 해치', tone: 'cyan' }];
    worldLabels.addProvider(() => hatchLabel);
  }

  // ── Step 5 양손 운반 + 시선 상호작용 + 콘솔 링크 전환 + Step 8 피날레 ──
  let finale: ExosuitBoardingFinaleController | null = null;
  if (human && hangar && hangarConfig && expedition) {
    const heavy = (kind: string) => kind === 'CarryablePart';
    const holderProxy = {
      eyeRay: (o: THREE.Vector3, f: THREE.Vector3) => activeBunkerRig()!.eyeRay(o, f),
      get yaw() {
        return activeBunkerRig()!.yaw;
      },
      get yawRate() {
        return activeBunkerRig()!.yawRate;
      },
      get pitchRate() {
        return activeBunkerRig()!.pitchRate;
      },
      get currentBobOffset() {
        return activeBunkerRig()!.currentBobOffset;
      },
      get physicsCollider() {
        return activeBunkerRig()!.physicsCollider;
      },
      get isActive() {
        return activeBunkerRig()!.isActive;
      },
    };
    carry = new CarrySlotController({
      rapier: RAPIER,
      world,
      bus,
      config: hangarConfig.humanRig,
      holder: holderProxy,
      anchorParent: viewmodelCamera,
      camera,
      onPickup: (item) => bunkerAudio?.playPickup(heavy(item.carryKind)),
      onPutDown: (item) => bunkerAudio?.playPutDown(heavy(item.carryKind)),
      onDeny: () => bunkerAudio?.playDeny(),
    });
    interaction = new BunkerInteractionController({ rapier: RAPIER, world, bus, gsm, config: hangarConfig.humanRig, registry: hangar.registry, carry, sight: holderProxy });
    link = new ConsoleLinkTransitionController({
      bus,
      gsm,
      rigs,
      config: hangarConfig.consoleTransition,
      humanStage: human.stage,
      droneStage: drone.stage,
      human,
      droneSpawn: EXTERIOR_DRONE_SPAWN,
      camera,
      console: hangar.console,
      hatch: hangar.structure.hatch,
      resetGauge: () => expedition.gauge.resetToFull(),
      overrides: effects.overrides,
      spawnRecovered: (kind) => hangar.bin.reconcile(kind),
      onLinkStarted: () => interaction?.clearFocus(),
      audio: () => bunkerAudio,
    });
    bunkerHud = new BunkerHud(app, bus, gsm.current, inventory.currencySnapshot());
    finale = new ExosuitBoardingFinaleController({
      bus,
      gsm,
      rigs,
      audioRouter,
      camera,
      dock: hangar.dock,
      airlock: hangar.structure.airlockController,
      viewmodel: exosuitViewmodel,
      visorHud,
      audio: () => step8Audio,
      beforeStart: () => {
        hangar.upgradeTerminal.snapExit();
        interaction?.clearFocus();
      },
      onExosuitLandingRecoil: (m) => exosuit?.applyLandingRecoil(m),
    });
  }
  const restorationHud = hangar ? new RestorationViewHud(app, bus, gsm.current) : null;
  const restorationView = () => gsm.current === GameState.PART_RESTORATION_VIEW && hangar !== null;
  const terminalView = () => hangar?.upgradeTerminal.isFocused ?? false;
  const humanControl = () => (activeBunkerRig()?.isActive ?? false) && gsm.current === GameState.BUNKER_FPS && !terminalView();

  // ── 입력 ──
  let keyboardMove = { forward: 0, right: 0 };
  let harness: Step2DebugHarness | null = null;
  let harvestHarness: Step3HarvestHarness | null = null;
  input = new DesktopInput(renderer.domElement, {
    onLook: (dx, dy) => {
      if (terminalView()) return;
      if (exosuit?.isActive) exosuit.applyLookDelta(dx, dy);
      else if (human?.isActive) human.applyLookDelta(dx, dy);
      else drone.cameraRig.applyLookDelta(dx, dy);
    },
    onMove: (forward, right) => {
      keyboardMove = { forward, right };
    },
    // 누르는 순간 1타, 누르고 있으면 1/HitsPerSec 주기로 개별 스트로크 (지속 드릴 아님)
    onPrimary: () => {
      unlockAudio();
      if (terminalView()) return;
      // 벙커 1인칭: 좌클릭 = 상호작용 (E와 같음)
      if (humanControl()) {
        interaction?.press();
        return;
      }
      harvest.tool.setTriggerHeld(true);
    },
    onPrimaryRelease: () => harvest.tool.setTriggerHeld(false),
    // Step 4: 우클릭 = 파츠 스캐너
    onSecondary: () => {
      unlockAudio();
      if (!drone.isActive) return;
      expedition?.director.scan(drone.interpolatedPosition, drone.cameraRig.yaw);
    },
    onKey: (e) => {
      if (terminalView()) {
        hangar?.upgradeTerminal.handleKey(e.code);
        return;
      }
      if (humanControl()) {
        if (e.code === 'KeyE' && !e.repeat) interaction?.press();
        if (e.code === 'KeyG' && !e.repeat) carry?.drop();
        return;
      }
      if (!expedition || !drone.isActive) return;
      if (e.code === 'KeyQ') expedition.director.scan(drone.interpolatedPosition, drone.cameraRig.yaw);
      if (e.code === 'KeyC') expedition.director.useCoolant();
    },
    // 시작 안내(클릭해서 잠금)는 잠금이 필요한 상태에서만: 정밀 복원·단말기 포커스 시점은 자유 커서가 정상이다
    onPointerLockChange: (locked) => harness?.setPointerLocked(locked || !GAME_STATE_POLICIES[gsm.current].cursorLocked || terminalView()),
    // Step 7/8: 자유 커서 — 단말기 3D 클릭 OR 복원대 열선 박리·집게/스위치 클릭
    onCursorDown: (x, y, button) => {
      unlockAudio();
      if (terminalView()) {
        hangar!.upgradeTerminal.pointerDown(x, y, button, camera);
        return;
      }
      if (restorationView()) hangar!.bench.pointerDown(x, y, button);
    },
    onCursorMove: (x, y, movementX) => {
      if (terminalView()) {
        hangar!.upgradeTerminal.pointerMove(x, y, camera);
        return;
      }
      if (restorationView()) hangar!.bench.pointerMove(x, y, movementX);
    },
    onCursorUp: (button) => hangar?.bench.pointerUp(button),
  });
  // 상태 전이 훅: 정밀 복원 시점에 들어가면 포인터 잠금을 풀고, 벙커 1인칭으로 돌아오면 다시 잠근다
  bus.subscribe('GameStateChanged', (e) => {
    const policy = GAME_STATE_POLICIES[e.current];
    if (!policy.cursorLocked) input?.releaseLock();
    else if (e.previous === GameState.PART_RESTORATION_VIEW) input?.requestLock();
    harness?.setPointerLocked((input?.isLocked ?? false) || !policy.cursorLocked || terminalView());
  });
  // 브라우저 자동재생 규칙: 사용자 입력(키·클릭) 뒤에만 AudioContext를 만든다
  window.addEventListener('keydown', unlockAudio, { once: true });
  harness = new Step2DebugHarness({
    bus, gsm, rigs, drone, viewmodel, hud, effects, cargo, input, balance,
    gaugeMax: effectAt('DroneBatteryMax'),
    startSortieOverride: link ? () => void link!.debugInstantSortie() : undefined,
    bunkerMode: link !== null,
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
  const step5 =
    human && hangar && hangarConfig && carry && interaction && link && bunkerHud
      ? new Step5BunkerHarness({
          rapier: RAPIER, world, bus, gsm, rigs, human, drone, hangar, carry, interaction, link, bunkerHud,
          fpvHud: hud, viewmodel, post, inventory, parts, camera,
          startPose: hangarConfig.layout.startPose,
          binPosition: hangarConfig.layout.recoveryBin.position,
        })
      : null;
  const step6 =
    step5 && hangar && human && carry && processingConfig && bunkerHud
      ? new Step6WorkshopHarness({ bus, gsm, hangar, carry, human, bunker: step5, upgrades, inventory, bunkerHud, config: processingConfig, audio: () => workshopAudio })
      : null;
  const step7 =
    step5 && hangar && human && carry && restorationConfig && bunkerHud && restorationHud
      ? new Step7RestorationHarness({ bus, gsm, hangar, carry, human, bunker: step5, parts, partsConfig, hud: restorationHud, config: restorationConfig, audio: () => restorationAudio, camera })
      : null;
  const step8 =
    hangar && human && exosuit && finale && expedition
      ? new Step8FinaleHarness({
          bus, gsm, rigs, audioRouter, upgradeManager, inventory, parts, hangar, human, exosuit, drone,
          droneViewmodel: viewmodel, harvest, expedition, exosuitViewmodel, visorHud, finale, camera,
        })
      : null;
  renderer.domElement.addEventListener('pointerdown', unlockAudio, { once: true });
  if (human && hangar && hangarConfig) {
    // Step 5: 벙커 격납고 시작 위치에 1.8m 인간으로 선다 (드론은 콘솔 링크 때 활성화)
    const s = hangarConfig.layout.startPose;
    const w = hangar.toWorld(s.position);
    rigs.activate(human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: THREE.MathUtils.degToRad(s.yawDeg), pitchRad: THREE.MathUtils.degToRad(s.pitchDeg) });
    hangar.bin.reconcile('normal');
  } else {
    // 시험장: 드론을 출발점에 세워 둔다 (상태 BUNKER_FPS → 이동 잠금은 상태 정책이 정한다)
    rigs.activate(drone.stage, DRONE_SPAWN);
  }

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = viewmodelCamera.aspect = w / h;
    camera.updateProjectionMatrix();
    viewmodelCamera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.setSize(w, h, quality.pixelRatio);
  });

  // ── 셰이더 미리 컴파일 ──
  // 첫 프레임에 셰이더 수십 개를 하나씩 컴파일하면 검은 화면이 수 초 이어진다.
  // KHR_parallel_shader_compile로 벙커·외부·뷰모델 재질을 한꺼번에 병렬 컴파일한 뒤 루프를 시작한다 (첫 출격 때 멈춤도 없앤다).
  setBootStatus('셰이더 준비 중');
  // compileAsync는 보이는 물체만 컴파일하므로, 처음엔 숨어 있다가 타격 순간 켜지는 연출
  // (바닥 섬광·충격파·파편·조각 균열·증기·스윙 리본 등)도 잠깐 켜서 함께 컴파일한다. 조명은 켜고 끄지 않는다 (조명 수가 셰이더 키라서).
  // compile()은 호출 즉시(동기) 프로그램을 만들고 Promise는 병렬 링크 완료만 기다리므로, 숨김은 호출 직후 바로 되돌린다.
  const warmUpHiddenEffects = (): Promise<unknown> => {
    const shown: THREE.Object3D[] = [];
    for (const root of [scene, viewmodelScene]) {
      root.traverse((o) => {
        if (!o.visible && !(o instanceof THREE.Light) && !zones?.isZoneRoot(o)) {
          o.visible = true;
          shown.push(o);
        }
      });
    }
    // 화면이 아니라 후처리 렌더 타깃에 그리므로 같은 타깃을 걸고 컴파일한다 (타깃에 따라 톤매핑·색공간 셰이더 키가 다르다)
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(post.sceneRenderTarget);
    const done = Promise.all([renderer.compileAsync(scene, camera), renderer.compileAsync(viewmodelScene, viewmodelCamera)]);
    renderer.setRenderTarget(prevTarget);
    for (const o of shown) o.visible = false;
    return done;
  };
  if (zones) {
    // 광원 구성(전체·외부·실내)마다 재질 프로그램을 미리 만들어 둔다: 출격·귀환·피날레 때 재컴파일 멈춤이 없다
    for (const mode of ['all', 'exterior', 'interior'] as const) {
      zones.set(mode);
      await warmUpHiddenEffects();
    }
  } else {
    await warmUpHiddenEffects();
  }
  // 셰이더 키에는 조명·환경맵이 들어가므로, 첫 출격(외부 조명·화산 환경맵) 때 한 번 더 예열해 첫 타격 멈춤을 없앤다
  let sortieWarmed = false;
  hideBootStatus();

  // ── 고정 틱 루프 ──
  const localVelocity = new THREE.Vector2();
  const eyeWorld = new THREE.Vector3();
  const consolePos = new THREE.Vector3();
  let accumulator = 0;
  let elapsed = 0;
  let simElapsed = 0;
  let last = -1;
  let lastZoneMode = '';
  renderer.setAnimationLoop((timestamp) => {
    const frameStart = performance.now();
    const frameMs = last < 0 ? FIXED_DT * 1000 : timestamp - last;
    perf.beginFrame();
    const dt = last < 0 ? FIXED_DT : Math.min(Math.max((timestamp - last) / 1000, 0), MAX_FRAME_DT);
    last = timestamp;
    elapsed += dt;
    // 히트스톱: 파쇄 순간 시뮬레이션 시간만 잠깐 멈춘다 (렌더·후처리 노이즈는 실제 시간)
    const simDt = harvest.consumeFrame(dt);
    harvestHarness?.recordFrame(dt, simDt);

    drone.setMoveInput(harness?.scriptedMove ?? keyboardMove);
    // Step 7: 정밀 복원 시점의 A·D = 턴테이블 회전 (이동은 상태 정책이 잠근다)
    hangar?.bench.setRotateAxis(restorationView() ? (step7?.scriptedRotate ?? keyboardMove.right) : 0);
    human?.setMoveInput(step5?.scriptedMove ?? { ...keyboardMove, sprint: input!.isKeyDown('ShiftLeft') || input!.isKeyDown('ShiftRight') });
    exosuit?.setMoveInput(step8?.scriptedExosuitMove ?? { ...keyboardMove, sprint: input!.isKeyDown('ShiftLeft') || input!.isKeyDown('ShiftRight') });
    harvest.beforePhysics(simDt, simElapsed);
    accumulator += simDt;
    while (accumulator >= FIXED_DT) {
      drone.fixedUpdate(FIXED_DT);
      human?.fixedUpdate(FIXED_DT);
      exosuit?.fixedUpdate(FIXED_DT);
      physicsStep.step();
      accumulator -= FIXED_DT;
    }
    drone.update(simDt, accumulator / FIXED_DT, simElapsed);
    human?.update(simDt, accumulator / FIXED_DT);
    exosuit?.update(simDt, accumulator / FIXED_DT);
    harvest.afterPhysics(simDt, simElapsed);
    expedition?.update(simDt, dt, elapsed, drone.interpolatedPosition);
    simElapsed += simDt;

    // Step 5/8 벙커: 콘솔 링크 전환 → 피날레 → 상호작용 → 운반 → 격납고(단말기 포함)
    link?.update(dt);
    finale?.update(dt);
    interaction?.update(dt);
    carry?.update(dt);
    // 카메라(눈) 기준 실내 판정: 콘솔 줌 전환처럼 리그가 잠깐 비활성일 때도 실내 조명이 꺼지지 않고,
    // 실내에서는 외부 화산재·불씨 파티클이 벽·천장을 뚫고 떠다니지 않는다
    const insideBunker = hangar ? hangar.containsWorldPoint(camera.position) : false;
    hangar?.update(dt, elapsed, insideBunker);
    consoleGuidance?.update(dt, elapsed, camera.position);
    expedition?.world.setAshIndoor(insideBunker);

    // 시점 감독: 피날레 원테이크 → 단말기 포커스 → 복원대 포커스 → 콘솔 전환 → 활성 기체의 눈 앵커
    const override = finale?.cameraOverride.active
      ? finale.cameraOverride
      : hangar?.upgradeTerminal.cameraOverride.active
        ? hangar.upgradeTerminal.cameraOverride
        : hangar?.bench.cameraOverride.active
          ? hangar.bench.cameraOverride
          : link?.cameraOverride;
    let targetFov = camera.fov;
    if (override?.active) {
      camera.position.copy(override.position);
      camera.quaternion.copy(override.quaternion);
      targetFov = override.fovDeg;
    } else {
      const anchor = rigs.activeRig?.getCameraAnchor();
      if (anchor) {
        anchor.node.updateWorldMatrix(true, false);
        anchor.node.getWorldPosition(camera.position);
        anchor.node.getWorldQuaternion(camera.quaternion);
        // 해머 동적 FOV 줌 펀치: 들기 +2° → 내리꽂기 −6°(막타 −9°) → 탄성 복귀
        targetFov = drone.isActive ? droneConfig.camera.fovDeg + drone.cameraRig.fovOffsetDeg : anchor.fovDeg;
      }
    }
    if (camera.fov !== targetFov) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    viewmodelCamera.quaternion.copy(camera.quaternion);
    const humanView = (human?.isActive ?? false) || (exosuit?.isActive ?? false);
    // 뷰모델(해머) 카메라도 같은 펀치를 0.6배로 따라 조여 손에 쥔 무게감을 준다
    const droneFovPunch = drone.isActive && !override?.active ? drone.cameraRig.fovOffsetDeg * 0.6 : 0;
    const viewmodelFov = humanView && hangarConfig ? hangarConfig.humanRig.camera.fovDeg : droneConfig.camera.viewmodelFovDeg + droneFovPunch;
    if (viewmodelCamera.fov !== viewmodelFov) {
      viewmodelCamera.fov = viewmodelFov;
      viewmodelCamera.updateProjectionMatrix();
    }
    // 비활성 기체의 흔적을 남기지 않는다: 드론 치즐 뷰모델·FPV 피드 셰이더는 드론이 활성일 때만
    const layers = resolveViewLayers(gsm.current, drone.isActive, exosuit?.isActive ?? false);
    viewmodel.root.visible = layers.droneViewmodel;
    exosuitViewmodel.root.visible = layers.exosuitViewmodel;
    if (layers.exosuitViewmodel) {
      exosuitViewmodel.update(dt, {
        yawRate: exosuit?.yawRate ?? 0,
        pitchRate: exosuit?.pitchRate ?? 0,
        horizontalSpeed: exosuit?.horizontalSpeed ?? 0,
        maxSpeed: exosuit?.maxSpeed ?? 4.1,
        bobOffset: exosuit?.currentBobOffset ?? 0,
        timeSec: elapsed,
      });
    }
    if (exosuit?.isActive) {
      visorHud.update(exosuit.yaw, insideBunker);
    }
    post.setFeedEnabled(layers.fpvFeedPass || !hangar);
    // 구역: 피날레 이후엔 에어락이 열려 안팎이 이어지므로 전체, 드론 조종 중엔 외부, 그 밖엔 격납고 실내
    const zoneMode = finale?.isRunning || exosuit?.isActive ? 'all' : drone.isActive && !override?.active ? 'exterior' : 'interior';
    zones?.set(zoneMode);
    // 실내 스포트라이트 그림자는 정적이다: 구역이 바뀐 순간에만 한 번 그려 GPU·드로우콜을 아낀다 (외부는 아래 atmosphere.update가 매 프레임 갱신)
    if (zones && zoneMode !== lastZoneMode) {
      lastZoneMode = zoneMode;
      if (zoneMode !== 'exterior') renderer.shadowMap.needsUpdate = true;
    }
    // 콘솔 모니터(외부 해치 카메라): 가까이 있을 때만, 품질에 따라 0.5~1초마다 외부만 따로 그린다
    if (humanView && hangar && camera.position.distanceToSquared(hangar.console.root.getWorldPosition(consolePos)) < 14 * 14) {
      const interval = quality.tier === 'high' ? 0.5 : 1;
      if (zones) zones.with('exterior', () => hangar.console.renderPreview(renderer, scene, dt, interval));
      else hangar.console.renderPreview(renderer, scene, dt, interval);
    }
    bunkerHud?.update(dt);
    step5?.update(dt);
    step6?.update();
    restorationHud?.update(dt);

    const eye = drone.getCameraAnchor().node;
    eye.updateWorldMatrix(true, false);
    eye.getWorldPosition(eyeWorld);
    atmosphere.update(camera.position, drone.isActive ? drone.interpolatedPosition : camera.position, drone.isActive);
    // 출격 중에는 화산 하늘 환경맵, 벙커 안에서는 실내 환경맵 (같은 PMREM 규격이라 셰이더 재컴파일 없음)
    const wantEnv = drone.isActive || !roomEnvironment ? volcanicEnvironment : roomEnvironment;
    if (scene.environment !== wantEnv) scene.environment = wantEnv;
    if (!sortieWarmed && drone.isActive) {
      sortieWarmed = true;
      void warmUpHiddenEffects();
    }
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
    if (hud.isVisible) worldLabels.update({ camera, eyePosition: eyeWorld });
    harness?.update();
    post.render(dt, elapsed);
    perf.endFrame({ frameMs, cpuMs: performance.now() - frameStart }, dt);
    quality.update(frameMs, dt);
  });
}

/** 루트 아래 광원 전부 (구역 전환 때 실내 조명만 끄려고). */
function collectLights(root: THREE.Object3D): THREE.Light[] {
  const out: THREE.Light[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Light) out.push(o);
  });
  return out;
}

/** Step 1~8 자동 검증을 콘솔에 남기고, 실패했을 때만 화면에 띄운다. */
async function runVerifiers(): Promise<void> {
  const yieldTurn = () => new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  const step1 = runStep1Verification(console);
  await yieldTurn();
  const step2 = await runStep2Verification(console);
  await yieldTurn();
  const step3 = await runStep3Verification(console);
  await yieldTurn();
  const step4 = await runStep4Verification(console);
  await yieldTurn();
  const step5 = await runStep5Verification(console);
  await yieldTurn();
  const step6 = await runStep6Verification(console);
  await yieldTurn();
  const step7 = await runStep7Verification(console);
  await yieldTurn();
  const step8 = await runStep8Verification(console);
  await yieldTurn();
  const overhaul = await runOverhaulVerification(console);
  for (const report of [step1, step2, step3, step4, step5, step6, step7, step8, overhaul]) if (!report.pass) showVerifierOverlay(report);
}

void boot();
