#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;
using UnityEngine.SceneManagement;
using UnityEngine.UI;
using VolcanoBunker.Bunker;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;
using VolcanoBunker.Player;
using VolcanoBunker.UI;
using VolcanoBunker.World;

namespace VolcanoBunker.Editor
{
    /// <summary>
    /// VolcanoGame > Build Prototype Scene
    /// 개편된 핵심 루프(채굴 -> 왼팔 집게 발굴 -> 360° 복원 -> 홀로그램 조립 -> 뒷벽 트로피 진열)를
    /// 컴팩트 벙커(10m × 10m × 4.6m)로 자동 조립한다.
    /// (강제 3D 홀로그램 안내 아이콘은 배치하지 않음)
    /// </summary>
    public static class SceneBootstrapTool
    {
        private const string ConfigAssetPath = "Assets/_Game/Data/VolcanoGameConfig.asset";
        private const string JsonDir = "Assets/_Game/Data/Configs";
        private const string SettingsDir = "Assets/_Game/Settings";
        private const string UrpRendererPath = "Assets/_Game/Settings/VolcanoURP_Renderer.asset";
        private const string UrpAssetPath = "Assets/_Game/Settings/VolcanoURP_Asset.asset";
        private const string MatDir = "Assets/_Game/Materials";
        private const string SceneDir = "Assets/_Game/Scenes";
        public const string ScenePath = "Assets/_Game/Scenes/VolcanoBunkerPrototype.unity";

        [MenuItem("VolcanoGame/Build Prototype Scene")]
        public static void BuildPrototypeScene()
        {
            EnsureFolder("Assets/_Game/Data");
            EnsureFolder(SettingsDir);
            EnsureFolder(MatDir);
            EnsureFolder(SceneDir);

            EnsureUrpPipelineAsset();

            VolcanoGameConfigSO config = CreateOrLoadConfigAsset();
            Shader litShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");

            var crustVis = config.OverhaulCoreLoop.crustVisuals;
            Color crustCol = ParseHex(crustVis.crustColorMaxHex, new Color(0.169f, 0.180f, 0.204f)); // #2B2E34
            Color soilCol = ParseHex(crustVis.soilColorMaxHex, new Color(0.750f, 0.576f, 0.390f));   // 황토/모래빛

            Material matBunkerFloor = GetOrCreateMaterial("Mat_BunkerFloor", new Color(0.86f, 0.88f, 0.90f), litShader);
            Material matBunkerWall = GetOrCreateMaterial("Mat_BunkerWall", new Color(0.92f, 0.94f, 0.96f), litShader);
            Material matConsole = GetOrCreateMaterial("Mat_Console", new Color(0.12f, 0.72f, 0.92f), litShader);
            Material matRefiner = GetOrCreateMaterial("Mat_UniversalRefiner", new Color(0.94f, 0.46f, 0.14f), litShader);
            Material matWorkbench = GetOrCreateMaterial("Mat_Workbench", new Color(0.56f, 0.44f, 0.32f), litShader);
            Material matAssemblyPad = GetOrCreateMaterial("Mat_AssemblyPad", new Color(0.18f, 0.24f, 0.30f), litShader);
            Material matUpgrade = GetOrCreateMaterial("Mat_Upgrade", new Color(0.18f, 0.76f, 0.44f), litShader);
            Material matShelf = GetOrCreateMaterial("Mat_TrophyShelf", new Color(0.26f, 0.30f, 0.36f), litShader);
            Material matLed = GetOrCreateMaterial("Mat_ShelfLed", new Color(0.18f, 0.22f, 0.26f), litShader);

            Material matSoil = GetOrCreateMaterial("Mat_ExteriorSoil", soilCol, litShader);
            Material matHatch = GetOrCreateMaterial("Mat_HatchPad", new Color(0.20f, 0.82f, 0.92f), litShader);
            Material matCrust = GetOrCreateMaterial("Mat_CrustCell", crustCol, litShader);
            Material matHammer = GetOrCreateMaterial("Mat_HammerTool", new Color(0.76f, 0.80f, 0.84f), litShader);
            Material matClaw = GetOrCreateMaterial("Mat_LeftClaw", new Color(0.95f, 0.72f, 0.18f), litShader);

            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // 1) 라이팅
            var sunGo = new GameObject("Directional Light");
            var sun = sunGo.AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.intensity = 1.65f;
            sun.color = new Color(1.0f, 0.94f, 0.86f);
            sun.shadows = LightShadows.Soft;
            sunGo.transform.rotation = Quaternion.Euler(48f, -35f, 0f);

            // 2) GameRoot (Core / Economy / Gauge / SFX / StateMachine)
            var rootGo = new GameObject("GameRoot");
            var eventBus = rootGo.AddComponent<GameEventBus>();
            rootGo.AddComponent<ProceduralSfx>();
            var economyRoot = rootGo.AddComponent<GameEconomyRoot>();
            var workshop = rootGo.AddComponent<ProcessingWorkshopController>();
            var gaugeSystem = rootGo.AddComponent<DroneGaugeSystem>();
            var stateManager = rootGo.AddComponent<GameStateManager>();

            economyRoot.config = config;
            economyRoot.eventBus = eventBus;
            economyRoot.workshopController = workshop;

            gaugeSystem.config = config;
            gaugeSystem.eventBus = eventBus;
            gaugeSystem.economyRoot = economyRoot;

            stateManager.config = config;
            stateManager.eventBus = eventBus;
            stateManager.gaugeBehaviour = gaugeSystem;
            stateManager.economyBehaviour = economyRoot;

            // 3) 컴팩트 벙커 (10m × 10m × 4.6m — 기존 슈트 전시대 2개 및 다중 정제기 완전 제거)
            Vector3 bunkerOrigin = new Vector3(0f, 0f, 25f);
            var bunkerGo = new GameObject("CompactBunker");
            bunkerGo.transform.position = bunkerOrigin;

            float bw = config.OverhaulCoreLoop.compactBunker.widthMeters;
            float bl = config.OverhaulCoreLoop.compactBunker.lengthMeters;
            float bh = config.OverhaulCoreLoop.compactBunker.ceilingHeightMeters;

            CreateBox("BunkerFloor", bunkerGo.transform, new Vector3(0f, -0.25f, 0f), new Vector3(bw, 0.5f, bl), matBunkerFloor);
            CreateBox("BunkerCeiling", bunkerGo.transform, new Vector3(0f, bh + 0.25f, 0f), new Vector3(bw, 0.5f, bl), matBunkerWall);
            CreateBox("Wall_Front", bunkerGo.transform, new Vector3(0f, bh * 0.5f, -bl * 0.5f), new Vector3(bw, bh, 0.4f), matBunkerWall);
            CreateBox("Wall_Back", bunkerGo.transform, new Vector3(0f, bh * 0.5f, bl * 0.5f), new Vector3(bw, bh, 0.4f), matBunkerWall);
            CreateBox("Wall_Left", bunkerGo.transform, new Vector3(-bw * 0.5f, bh * 0.5f, 0f), new Vector3(0.4f, bh, bl), matBunkerWall);
            CreateBox("Wall_Right", bunkerGo.transform, new Vector3(bw * 0.5f, bh * 0.5f, 0f), new Vector3(0.4f, bh, bl), matBunkerWall);

            var bunkerLightGo = new GameObject("BunkerPointLight");
            bunkerLightGo.transform.SetParent(bunkerGo.transform, false);
            bunkerLightGo.transform.localPosition = new Vector3(0f, bh - 0.7f, 0f);
            var bunkerLight = bunkerLightGo.AddComponent<Light>();
            bunkerLight.type = LightType.Point;
            bunkerLight.range = 18f;
            bunkerLight.intensity = 2.5f;
            bunkerLight.color = new Color(0.95f, 0.97f, 1.0f);

            // 3-A) 전면: 드론 출격 콘솔
            CreateInteractableStation(
                "DroneControlConsole", bunkerGo.transform,
                new Vector3(0f, 0.65f, -3.7f), new Vector3(2.0f, 1.3f, 0.95f),
                matConsole, "drone_console", BunkerInteractionType.DroneConsole,
                "[E] 드론 원격 관제 콘솔 (출격)");

            // 3-B) 우측: 만능 정제기 (딱 1대 통합)
            var refinerRoot = new GameObject("UniversalRefiner");
            refinerRoot.transform.SetParent(bunkerGo.transform, false);
            refinerRoot.transform.localPosition = new Vector3(3.6f, 0f, -0.4f);
            var refinerBody = CreateBox("RefinerBody", refinerRoot.transform, new Vector3(0f, 0.95f, 0f), new Vector3(1.65f, 1.9f, 2.2f), matRefiner);
            var refinerInter = refinerBody.AddComponent<BunkerInteractable>();
            refinerInter.targetId = "universal_refiner";
            refinerInter.interactionType = BunkerInteractionType.UniversalRefiner;
            refinerInter.promptText = "[E] 만능 정제기 (회수 원자재 일괄 정련)";
            workshop.refinerBody = refinerBody.transform;

            // 3-C) 좌측: 업그레이드 단말기
            CreateInteractableStation(
                "UpgradeTerminal", bunkerGo.transform,
                new Vector3(-3.6f, 0.85f, -2.7f), new Vector3(1.4f, 1.7f, 0.85f),
                matUpgrade, "upgrade_terminal", BunkerInteractionType.UpgradeTerminal,
                "[E] 업그레이드 단말기 (또는 Tab)");

            // 3-D) 좌측 중앙: 360° 수동 복원 작업대 + 전용 복원 카메라
            var benchBase = CreateBox("PartRestorationWorkbench", bunkerGo.transform,
                new Vector3(-3.6f, 0.50f, 0.2f), new Vector3(1.5f, 1.0f, 2.0f), matWorkbench);
            var benchInter = benchBase.AddComponent<BunkerInteractable>();
            benchInter.targetId = "restoration_workbench";
            benchInter.interactionType = BunkerInteractionType.RestorationWorkbench;
            benchInter.promptText = "[E] 360° 파츠 복원 작업대";

            var inspectionPivot = new GameObject("InspectionPivot").transform;
            inspectionPivot.SetParent(bunkerGo.transform, false);
            inspectionPivot.localPosition = new Vector3(-3.6f, 1.38f, 0.2f);

            var restPose = new GameObject("RestorationCamRestPose").transform;
            restPose.SetParent(bunkerGo.transform, false);
            restPose.localPosition = new Vector3(-1.4f, 1.85f, 0.2f);
            restPose.LookAt(inspectionPivot.position);

            var zoomPose = new GameObject("RestorationCamZoomPose").transform;
            zoomPose.SetParent(bunkerGo.transform, false);
            zoomPose.localPosition = new Vector3(-2.35f, 1.52f, 0.2f);
            zoomPose.LookAt(inspectionPivot.position);

            var restCamGo = new GameObject("RestorationCamera");
            restCamGo.transform.SetParent(bunkerGo.transform, false);
            restCamGo.transform.position = restPose.position;
            restCamGo.transform.rotation = restPose.rotation;
            var restCam = restCamGo.AddComponent<Camera>();
            restCam.fieldOfView = 52f;
            restCam.nearClipPlane = 0.05f;
            restCam.enabled = false;

            var workbench = benchBase.AddComponent<PartRestorationWorkbench>();
            workbench.config = config;
            workbench.eventBus = eventBus;
            workbench.stateManager = stateManager;
            workbench.economyRoot = economyRoot;
            workbench.restorationCamera = restCam;
            workbench.inspectionPivot = inspectionPivot;
            workbench.cameraRestPose = restPose;
            workbench.cameraZoomPose = zoomPose;

            // 3-E) 뒷벽: 격자형 트로피 진열 벽면
            var showcaseGo = new GameObject("TrophyShowcaseWall");
            showcaseGo.transform.SetParent(bunkerGo.transform, false);
            showcaseGo.transform.localPosition = new Vector3(0f, 0f, 4.35f);
            CreateBox("ShelfFrame", showcaseGo.transform, new Vector3(0f, 1.55f, 0f), new Vector3(4.6f, 2.5f, 0.55f), matShelf);

            var detSlot = new GameObject("DetectorTrophyAnchor").transform;
            detSlot.SetParent(showcaseGo.transform, false);
            detSlot.localPosition = new Vector3(-1.15f, 1.15f, -0.35f);
            var detLed = CreateBox("DetectorLed", showcaseGo.transform, new Vector3(-1.15f, 2.55f, -0.30f), new Vector3(0.5f, 0.12f, 0.12f), matLed).GetComponent<MeshRenderer>();

            var exoSlot = new GameObject("ExosuitTrophyAnchor").transform;
            exoSlot.SetParent(showcaseGo.transform, false);
            exoSlot.localPosition = new Vector3(1.15f, 1.15f, -0.35f);
            var exoLed = CreateBox("ExosuitLed", showcaseGo.transform, new Vector3(1.15f, 2.55f, -0.30f), new Vector3(0.5f, 0.12f, 0.12f), matLed).GetComponent<MeshRenderer>();

            var trophyWall = showcaseGo.AddComponent<TrophyShowcaseWall>();
            trophyWall.detectorTrophyAnchor = detSlot;
            trophyWall.detectorLedRenderer = detLed;
            trophyWall.exosuitTrophyAnchor = exoSlot;
            trophyWall.exosuitLedRenderer = exoLed;

            // 3-F) 중앙: 정리게임식 홀로그램 조립대
            var padGo = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            padGo.name = "HologramAssemblyPad";
            padGo.transform.SetParent(bunkerGo.transform, false);
            padGo.transform.localPosition = new Vector3(0f, 0.12f, 0f);
            padGo.transform.localScale = new Vector3(2.1f, 0.12f, 2.1f);
            padGo.GetComponent<MeshRenderer>().sharedMaterial = matAssemblyPad;
            var padInter = padGo.AddComponent<BunkerInteractable>();
            padInter.targetId = "hologram_assembly_pad";
            padInter.interactionType = BunkerInteractionType.HologramAssemblyPad;
            padInter.promptText = "[E] 중앙 홀로그램 조립대 (복원 부품 장착)";

            var holoAnchor = new GameObject("HologramAnchor").transform;
            holoAnchor.SetParent(bunkerGo.transform, false);
            holoAnchor.localPosition = new Vector3(0f, 0.28f, 0f);

            var assemblyPad = padGo.AddComponent<HologramAssemblyPad>();
            assemblyPad.config = config;
            assemblyPad.eventBus = eventBus;
            assemblyPad.economyRoot = economyRoot;
            assemblyPad.trophyWall = trophyWall;
            assemblyPad.hologramAnchor = holoAnchor;

            var bunkerSpawn = new GameObject("BunkerSpawnPoint").transform;
            bunkerSpawn.SetParent(bunkerGo.transform, false);
            bunkerSpawn.localPosition = new Vector3(0f, 0.05f, 2.5f);
            bunkerSpawn.localRotation = Quaternion.Euler(0f, 180f, 0f);

            // 4) 외부 화산 월드 (어두운 차콜 돌 vs 밝은 황토 흙)
            var exteriorGo = new GameObject("ExteriorWorld");
            var soilFloor = CreateBox("ExteriorSoilGround", exteriorGo.transform, new Vector3(0f, -0.25f, -15f), new Vector3(50f, 0.5f, 50f), matSoil);

            var hatchGo = CreateBox("DroneHatchPad", exteriorGo.transform, new Vector3(0f, 0.02f, 0f), new Vector3(2.8f, 0.04f, 2.8f), matHatch);
            var droneSpawn = new GameObject("DroneSpawnPoint").transform;
            droneSpawn.SetParent(exteriorGo.transform, false);
            droneSpawn.localPosition = new Vector3(0f, 0.06f, 0f);
            droneSpawn.localRotation = Quaternion.Euler(0f, 180f, 0f);

            var tileGridGo = new GameObject("VolcanicTileGrid");
            tileGridGo.transform.SetParent(exteriorGo.transform, false);
            var tileGrid = tileGridGo.AddComponent<VolcanicTileGrid>();
            tileGrid.config = config;
            tileGrid.eventBus = eventBus;
            tileGrid.economyRoot = economyRoot;
            tileGrid.hatchCenter = hatchGo.transform;
            tileGrid.crustSharedMaterial = matCrust;
            tileGrid.soilSharedMaterial = matSoil;

            var discoveryGo = new GameObject("SubsurfacePartDiscovery");
            discoveryGo.transform.SetParent(exteriorGo.transform, false);
            var discovery = discoveryGo.AddComponent<SubsurfacePartDiscovery>();
            discovery.config = config;
            discovery.eventBus = eventBus;
            discovery.tileGrid = tileGrid;
            discovery.hatchCenter = hatchGo.transform;

            // 5) BunkerPlayer (1인칭)
            var bunkerPlayerGo = new GameObject("BunkerPlayer");
            bunkerPlayerGo.transform.position = bunkerSpawn.position;
            bunkerPlayerGo.transform.rotation = bunkerSpawn.rotation;
            var bunkerCC = bunkerPlayerGo.AddComponent<CharacterController>();
            bunkerCC.height = 1.8f;
            bunkerCC.radius = 0.32f;
            bunkerCC.center = new Vector3(0f, 0.9f, 0f);

            var bunkerPivot = new GameObject("CameraPivot").transform;
            bunkerPivot.SetParent(bunkerPlayerGo.transform, false);
            bunkerPivot.localPosition = new Vector3(0f, 1.8f, 0f);

            var bunkerCamGo = new GameObject("BunkerCamera");
            bunkerCamGo.transform.SetParent(bunkerPivot, false);
            var bunkerCam = bunkerCamGo.AddComponent<Camera>();
            bunkerCam.nearClipPlane = 0.05f;
            bunkerCam.tag = "MainCamera";
            bunkerCamGo.AddComponent<AudioListener>();

            var bunkerCtrl = bunkerPlayerGo.AddComponent<BunkerFirstPersonController>();
            bunkerCtrl.config = config;
            bunkerCtrl.eventBus = eventBus;
            bunkerCtrl.stateManager = stateManager;
            bunkerCtrl.economyRoot = economyRoot;
            bunkerCtrl.restorationWorkbench = workbench;
            bunkerCtrl.hologramAssemblyPad = assemblyPad;
            bunkerCtrl.cameraPivot = bunkerPivot;
            bunkerCtrl.playerCamera = bunkerCam;
            assemblyPad.launchFromPlayerAnchor = bunkerCamGo.transform;

            // 6) MiningDrone (오른팔 해머 + 왼팔 보조 집게 + 소나 탐지기)
            var droneGo = new GameObject("MiningDrone");
            droneGo.transform.position = droneSpawn.position;
            droneGo.transform.rotation = droneSpawn.rotation;
            var droneCC = droneGo.AddComponent<CharacterController>();
            droneCC.height = 0.9f;
            droneCC.radius = 0.28f;
            droneCC.stepOffset = 0.28f;
            droneCC.center = new Vector3(0f, 0.46f, 0f);

            var dronePivot = new GameObject("DroneCameraPivot").transform;
            dronePivot.SetParent(droneGo.transform, false);
            dronePivot.localPosition = new Vector3(0f, 0.8f, 0f);

            var droneCamGo = new GameObject("DroneCamera");
            droneCamGo.transform.SetParent(dronePivot, false);
            var droneCam = droneCamGo.AddComponent<Camera>();
            droneCam.nearClipPlane = 0.05f;
            droneCam.enabled = false;

            // 오른팔 해머 암 뷰모델
            var armPivot = new GameObject("ToolArmPivot").transform;
            armPivot.SetParent(dronePivot, false);
            armPivot.localPosition = new Vector3(0.32f, -0.26f, 0.50f);
            var shaft = CreateBox("HammerShaft", armPivot, new Vector3(0f, 0f, 0.16f), new Vector3(0.06f, 0.06f, 0.42f), matHammer);
            Object.DestroyImmediate(shaft.GetComponent<Collider>());
            var head = CreateBox("HammerHead", armPivot, new Vector3(0f, 0f, 0.36f), new Vector3(0.18f, 0.12f, 0.14f), matRefiner);
            Object.DestroyImmediate(head.GetComponent<Collider>());

            // 왼팔 보조 집게 (KayKit 스타일 둥글고 도톰한 집게)
            var clawPivot = new GameObject("LeftClawPivot").transform;
            clawPivot.SetParent(dronePivot, false);
            clawPivot.localPosition = new Vector3(-0.34f, -0.26f, 0.46f);
            var clawArm = CreateBox("ClawBoom", clawPivot, new Vector3(0f, 0f, 0.14f), new Vector3(0.07f, 0.07f, 0.34f), matHammer);
            Object.DestroyImmediate(clawArm.GetComponent<Collider>());
            var pincherA = CreateBox("PincherA", clawPivot, new Vector3(-0.06f, 0f, 0.34f), new Vector3(0.05f, 0.06f, 0.18f), matClaw);
            Object.DestroyImmediate(pincherA.GetComponent<Collider>());
            var pincherB = CreateBox("PincherB", clawPivot, new Vector3(0.06f, 0f, 0.34f), new Vector3(0.05f, 0.06f, 0.18f), matClaw);
            Object.DestroyImmediate(pincherB.GetComponent<Collider>());

            var miningTool = droneGo.AddComponent<MiningToolController>();
            miningTool.config = config;
            miningTool.eventBus = eventBus;
            miningTool.aimCamera = droneCam;
            miningTool.toolArmPivot = armPivot;
            miningTool.tileGrid = tileGrid;
            miningTool.partDiscovery = discovery;
            miningTool.gaugeSystem = gaugeSystem;

            var clawCtrl = droneGo.AddComponent<ClawExtractionController>();
            clawCtrl.config = config;
            clawCtrl.eventBus = eventBus;
            clawCtrl.economyRoot = economyRoot;
            clawCtrl.partDiscovery = discovery;
            clawCtrl.leftClawPivot = clawPivot;
            clawCtrl.leftPincherA = pincherA.transform;
            clawCtrl.leftPincherB = pincherB.transform;

            var detectorSys = droneGo.AddComponent<DetectorSystem>();
            detectorSys.config = config;
            detectorSys.eventBus = eventBus;
            detectorSys.stateManager = stateManager;
            detectorSys.partDiscovery = discovery;

            var droneCtrl = droneGo.AddComponent<DroneController>();
            droneCtrl.config = config;
            droneCtrl.eventBus = eventBus;
            droneCtrl.stateManager = stateManager;
            droneCtrl.gaugeSystem = gaugeSystem;
            droneCtrl.miningTool = miningTool;
            droneCtrl.clawExtractor = clawCtrl;
            droneCtrl.cameraPivot = dronePivot;
            droneCtrl.droneCamera = droneCam;
            droneCtrl.hatchReturnPoint = hatchGo.transform;

            // Economy & StateManager 참조 연결
            economyRoot.droneMagnetTarget = droneGo.transform;
            economyRoot.upgradeListenerBehaviours = new MonoBehaviour[] { gaugeSystem, droneCtrl, miningTool, detectorSys };

            stateManager.bunkerRigBehaviour = bunkerCtrl;
            stateManager.droneRigBehaviour = droneCtrl;
            stateManager.bunkerCamera = bunkerCam;
            stateManager.droneCamera = droneCam;
            stateManager.restorationCamera = restCam;
            stateManager.bunkerSpawnPoint = bunkerSpawn;
            stateManager.droneSpawnPoint = droneSpawn;

            // 7) 최소 기능 UI Canvas
            BuildHudCanvas(eventBus, stateManager, economyRoot, bunkerCtrl, detectorSys, workbench);

            EditorSceneManager.MarkSceneDirty(scene);
            EditorSceneManager.SaveScene(scene, ScenePath);

            EditorBuildSettings.scenes = new[]
            {
                new EditorBuildSettingsScene(ScenePath, true)
            };

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();

            Debug.Log("[VolcanoGame] 개편 프로토타입 씬 생성 완료: " + ScenePath);
        }

        private static void EnsureUrpPipelineAsset()
        {
            var rendererData = AssetDatabase.LoadAssetAtPath<UniversalRendererData>(UrpRendererPath);
            if (rendererData == null)
            {
                rendererData = ScriptableObject.CreateInstance<UniversalRendererData>();
                AssetDatabase.CreateAsset(rendererData, UrpRendererPath);
                EditorUtility.SetDirty(rendererData);
            }

            var urpAsset = AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(UrpAssetPath);
            if (urpAsset == null)
            {
                urpAsset = UniversalRenderPipelineAsset.Create(rendererData);
                if (urpAsset != null)
                {
                    urpAsset.supportsHDR = false;
                    urpAsset.shadowDistance = 40f;
                    AssetDatabase.CreateAsset(urpAsset, UrpAssetPath);
                    EditorUtility.SetDirty(urpAsset);
                }
            }

            if (urpAsset == null) return;
            GraphicsSettings.defaultRenderPipeline = urpAsset;

            int prevQuality = QualitySettings.GetQualityLevel();
            string[] qualityNames = QualitySettings.names;
            for (int i = 0; i < qualityNames.Length; i++)
            {
                QualitySettings.SetQualityLevel(i, false);
                QualitySettings.renderPipeline = urpAsset;
            }
            if (qualityNames.Length > 0)
            {
                QualitySettings.SetQualityLevel(prevQuality, false);
            }
            AssetDatabase.SaveAssets();
        }

        private static VolcanoGameConfigSO CreateOrLoadConfigAsset()
        {
            var config = AssetDatabase.LoadAssetAtPath<VolcanoGameConfigSO>(ConfigAssetPath);
            if (config == null)
            {
                config = ScriptableObject.CreateInstance<VolcanoGameConfigSO>();
                AssetDatabase.CreateAsset(config, ConfigAssetPath);
            }

            config.upgradesJson = LoadJson("upgrades.config.json");
            config.chiselHarvestJson = LoadJson("chisel_harvest.config.json");
            config.droneRigJson = LoadJson("drone_rig.config.json");
            config.volcanicNodesJson = LoadJson("volcanic_nodes.config.json");
            config.volcanicCrustTilesJson = LoadJson("volcanic_crust_tiles.config.json");
            config.exteriorZonesJson = LoadJson("exterior_zones.config.json");
            config.exosuitPartsJson = LoadJson("exosuit_parts.config.json");
            config.processingStationsJson = LoadJson("processing_stations.config.json");
            config.bunkerHangarJson = LoadJson("bunker_hangar.config.json");
            config.stage1BalanceJson = LoadJson("stage1.balance.json");
            config.overhaulCoreLoopJson = LoadJson("overhaul_core_loop.config.json");
            config.LoadAll();

            EditorUtility.SetDirty(config);
            return config;
        }

        private static TextAsset LoadJson(string fileName)
        {
            return AssetDatabase.LoadAssetAtPath<TextAsset>($"{JsonDir}/{fileName}");
        }

        private static Material GetOrCreateMaterial(string name, Color color, Shader shader)
        {
            string path = $"{MatDir}/{name}.mat";
            var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (mat == null)
            {
                mat = new Material(shader);
                AssetDatabase.CreateAsset(mat, path);
            }
            mat.color = color;
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static Color ParseHex(string hex, Color fallback)
        {
            return !string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex, out Color c) ? c : fallback;
        }

        private static GameObject CreateBox(string name, Transform parent, Vector3 localPos, Vector3 scale, Material mat)
        {
            var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localScale = scale;
            var mr = go.GetComponent<MeshRenderer>();
            if (mr != null && mat != null) mr.sharedMaterial = mat;
            return go;
        }

        private static void CreateInteractableStation(
            string name, Transform parent, Vector3 localPos, Vector3 scale, Material mat,
            string targetId, BunkerInteractionType type, string prompt)
        {
            var go = CreateBox(name, parent, localPos, scale, mat);
            var inter = go.AddComponent<BunkerInteractable>();
            inter.targetId = targetId;
            inter.interactionType = type;
            inter.promptText = prompt;
        }

        private static void BuildHudCanvas(
            GameEventBus eventBus,
            GameStateManager stateManager,
            GameEconomyRoot economyRoot,
            BunkerFirstPersonController bunkerCtrl,
            DetectorSystem detectorSys,
            PartRestorationWorkbench workbench)
        {
            Font font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf")
                     ?? Resources.GetBuiltinResource<Font>("Arial.ttf");

            var esGo = new GameObject("EventSystem");
            esGo.AddComponent<EventSystem>();
            esGo.AddComponent<StandaloneInputModule>();

            var canvasGo = new GameObject("HUDCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            var canvas = canvasGo.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            var scaler = canvasGo.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1280f, 720f);

            var hud = canvasGo.AddComponent<PrototypeHudController>();
            hud.eventBus = eventBus;
            hud.stateManager = stateManager;
            hud.economyRoot = economyRoot;
            hud.bunkerController = bunkerCtrl;
            hud.detectorSystem = detectorSys;
            hud.restorationWorkbench = workbench;

            hud.stateBadgeText = CreateText("StateBadge", canvasGo.transform, font, 16, TextAnchor.UpperLeft,
                new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(18f, -14f), new Vector2(420f, 28f), "MODE: COMPACT BUNKER FPS");

            var chGo = new GameObject("Crosshair", typeof(RectTransform), typeof(Image));
            chGo.transform.SetParent(canvasGo.transform, false);
            var chRt = chGo.GetComponent<RectTransform>();
            chRt.anchorMin = chRt.anchorMax = new Vector2(0.5f, 0.5f);
            chRt.sizeDelta = new Vector2(8f, 8f);
            hud.crosshairImage = chGo.GetComponent<Image>();
            hud.crosshairImage.color = new Color(1f, 1f, 1f, 0.8f);

            hud.targetInfoText = CreateText("TargetInfo", canvasGo.transform, font, 14, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -26f), new Vector2(320f, 24f), "");

            hud.promptText = CreateText("InteractionPrompt", canvasGo.transform, font, 18, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -58f), new Vector2(620f, 32f), "");
            hud.promptText.color = new Color(0.5f, 0.96f, 1f);

            hud.noticeText = CreateText("NoticeBanner", canvasGo.transform, font, 17, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -42f), new Vector2(960f, 36f), "");

            // 벙커 HUD
            var bunkerPanel = CreatePanel("BunkerPanel", canvasGo.transform, new Vector2(0f, 0f), new Vector2(1f, 0f),
                new Vector2(0f, 10f), new Vector2(0f, 92f), new Color(0.06f, 0.08f, 0.12f, 0.65f));
            hud.bunkerPanel = bunkerPanel;
            hud.binSummaryText = CreateText("BinSummary", bunkerPanel.transform, font, 14, TextAnchor.MiddleLeft,
                new Vector2(0f, 1f), new Vector2(1f, 1f), new Vector2(0f, -22f), new Vector2(-36f, 24f), "원자재: 없음");
            hud.currencySummaryText = CreateText("CurrencySummary", bunkerPanel.transform, font, 14, TextAnchor.MiddleLeft,
                new Vector2(0f, 1f), new Vector2(1f, 1f), new Vector2(0f, -48f), new Vector2(-36f, 24f), "재화: 0");
            hud.partsSummaryText = CreateText("PartsSummary", bunkerPanel.transform, font, 14, TextAnchor.MiddleRight,
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-18f, -22f), new Vector2(460f, 24f), "파츠 미복원:0 복원:0 | 탐지기 0/3 슈트 0/5");
            CreateText("BunkerControlsHint", bunkerPanel.transform, font, 13, TextAnchor.MiddleRight,
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-18f, -48f), new Vector2(460f, 24f), "WASD 이동 | Shift 달리기 | E 상호작용 | Tab 업그레이드");

            // 드론 HUD
            var dronePanel = CreatePanel("DronePanel", canvasGo.transform, new Vector2(0f, 0f), new Vector2(1f, 0f),
                new Vector2(0f, 10f), new Vector2(0f, 106f), new Color(0.05f, 0.07f, 0.10f, 0.72f));
            hud.dronePanel = dronePanel;

            hud.batterySlider = CreateSlider("BatteryBar", dronePanel.transform, new Vector2(18f, 48f), new Vector2(280f, 20f),
                new Color(0.20f, 0.85f, 0.65f), out Image batteryFill);
            hud.batteryFillImage = batteryFill;
            hud.batteryText = CreateText("BatteryText", dronePanel.transform, font, 14, TextAnchor.MiddleLeft,
                new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(18f, 72f), new Vector2(240f, 22f), "배터리 100 / 100");
            hud.heatSlider = CreateSlider("HeatBar", dronePanel.transform, new Vector2(18f, 20f), new Vector2(280f, 14f),
                new Color(1.0f, 0.42f, 0.14f), out _);
            hud.heatSlider.value = 0f;

            hud.cargoText = CreateText("CargoText", dronePanel.transform, font, 15, TextAnchor.MiddleRight,
                new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-18f, 64f), new Vector2(360f, 24f), "적재함 0 / 12  |  미복원 파츠 0");
            hud.zoneText = CreateText("ZoneText", dronePanel.transform, font, 14, TextAnchor.MiddleRight,
                new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-18f, 38f), new Vector2(360f, 22f), "ZONE_1A (화산재 외곽)  열기 x1.0");
            hud.detectorStatusText = CreateText("DetectorStatus", dronePanel.transform, font, 14, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 52f), new Vector2(480f, 24f), "소나 탐지기: 미장착");
            hud.detectorStatusText.color = new Color(0.28f, 0.94f, 1.0f);
            CreateText("DroneControlsHint", dronePanel.transform, font, 13, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 24f), new Vector2(520f, 22f), "WASD 이동 | 좌클릭 채굴 | E 집게 추출 | C 냉각제 | R 귀환");
            dronePanel.SetActive(false);

            // 360° 복원 작업대 오버레이 UI
            var restPanel = CreatePanel("RestorationPanel", canvasGo.transform, new Vector2(0.05f, 0.04f), new Vector2(0.95f, 0.22f),
                Vector2.zero, Vector2.zero, new Color(0.06f, 0.09f, 0.14f, 0.85f));
            hud.restorationPanel = restPanel;
            hud.restorationTitleText = CreateText("RestTitle", restPanel.transform, font, 18, TextAnchor.MiddleLeft,
                new Vector2(0f, 1f), new Vector2(0.6f, 1f), new Vector2(0f, -26f), new Vector2(-36f, 28f), "360° 파츠 복원");
            hud.restorationShellText = CreateText("RestShell", restPanel.transform, font, 16, TextAnchor.MiddleLeft,
                new Vector2(0f, 0f), new Vector2(0.6f, 0f), new Vector2(0f, 34f), new Vector2(-36f, 26f), "남은 화산암 껍질: 8 / 8");
            CreateText("RestHint", restPanel.transform, font, 14, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 14f), new Vector2(540f, 22f), "우클릭 드래그: 360° 자유 회전  |  좌클릭: 화산암 껍질 깨기  |  ESC: 나가기");

            hud.ultrasonicAutoButton = CreateButton("UltrasonicAutoBtn", restPanel.transform, font,
                new Vector2(0.70f, 0.28f), new Vector2(0.86f, 0.78f), new Color(0.14f, 0.68f, 0.82f), "자동 복원 (Lv.3 해금)", out Text autoBtnText);
            hud.ultrasonicAutoButtonText = autoBtnText;
            hud.ultrasonicAutoButton.interactable = false;

            hud.exitRestorationButton = CreateButton("ExitRestBtn", restPanel.transform, font,
                new Vector2(0.88f, 0.28f), new Vector2(0.98f, 0.78f), new Color(0.68f, 0.26f, 0.24f), "나가기", out _);
            restPanel.SetActive(false);

            // 업그레이드 모달 패널
            var upgPanel = CreatePanel("UpgradePanel", canvasGo.transform, new Vector2(0.14f, 0.10f), new Vector2(0.86f, 0.90f),
                Vector2.zero, Vector2.zero, new Color(0.08f, 0.10f, 0.14f, 0.96f));
            hud.upgradePanel = upgPanel;
            CreateText("UpgradeTitle", upgPanel.transform, font, 20, TextAnchor.MiddleLeft,
                new Vector2(0f, 1f), new Vector2(0.8f, 1f), new Vector2(0f, -26f), new Vector2(-40f, 36f), "업그레이드 터미널 (원본 수식 런타임 계산)");

            hud.closeUpgradeButton = CreateButton("CloseButton", upgPanel.transform, font,
                new Vector2(0.88f, 0.92f), new Vector2(0.98f, 0.98f), new Color(0.75f, 0.26f, 0.24f), "닫기", out _);

            var listGo = new GameObject("UpgradeList", typeof(RectTransform), typeof(VerticalLayoutGroup));
            listGo.transform.SetParent(upgPanel.transform, false);
            var listRt = listGo.GetComponent<RectTransform>();
            listRt.anchorMin = new Vector2(0.03f, 0.04f);
            listRt.anchorMax = new Vector2(0.97f, 0.88f);
            listRt.offsetMin = Vector2.zero;
            listRt.offsetMax = Vector2.zero;
            var vlg = listGo.GetComponent<VerticalLayoutGroup>();
            vlg.spacing = 5f;
            vlg.childControlHeight = false;
            vlg.childControlWidth = true;
            vlg.childForceExpandWidth = true;
            vlg.childForceExpandHeight = false;
            hud.upgradeListParent = listGo.transform;

            upgPanel.SetActive(false);
        }

        private static GameObject CreatePanel(string name, Transform parent, Vector2 anchorMin, Vector2 anchorMax, Vector2 offsetMin, Vector2 offsetMax, Color color)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.offsetMin = offsetMin;
            rt.offsetMax = offsetMax;
            go.GetComponent<Image>().color = color;
            return go;
        }

        private static Text CreateText(string name, Transform parent, Font font, int size, TextAnchor align,
            Vector2 anchorMin, Vector2 anchorMax, Vector2 anchoredPos, Vector2 sizeDelta, string content)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.pivot = new Vector2(
                anchorMin.x == anchorMax.x ? anchorMin.x : 0.5f,
                anchorMin.y == anchorMax.y ? anchorMin.y : 0.5f);
            rt.anchoredPosition = anchoredPos;
            rt.sizeDelta = sizeDelta;
            var t = go.GetComponent<Text>();
            t.font = font;
            t.fontSize = size;
            t.alignment = align;
            t.color = Color.white;
            t.text = content;
            t.raycastTarget = false;
            return t;
        }

        private static Button CreateButton(string name, Transform parent, Font font, Vector2 anchorMin, Vector2 anchorMax, Color bgColor, string label, out Text labelText)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image), typeof(Button));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.offsetMin = Vector2.zero;
            rt.offsetMax = Vector2.zero;
            go.GetComponent<Image>().color = bgColor;

            var txtGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
            txtGo.transform.SetParent(go.transform, false);
            var trt = txtGo.GetComponent<RectTransform>();
            trt.anchorMin = Vector2.zero;
            trt.anchorMax = Vector2.one;
            trt.offsetMin = Vector2.zero;
            trt.offsetMax = Vector2.zero;
            labelText = txtGo.GetComponent<Text>();
            labelText.font = font;
            labelText.fontSize = 14;
            labelText.alignment = TextAnchor.MiddleCenter;
            labelText.color = Color.white;
            labelText.text = label;
            return go.GetComponent<Button>();
        }

        private static Slider CreateSlider(string name, Transform parent, Vector2 pos, Vector2 size, Color fillColor, out Image fillImg)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Slider));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0f, 0f);
            rt.pivot = new Vector2(0f, 0f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = size;

            var bgGo = new GameObject("Background", typeof(RectTransform), typeof(Image));
            bgGo.transform.SetParent(go.transform, false);
            var bgRt = bgGo.GetComponent<RectTransform>();
            bgRt.anchorMin = Vector2.zero;
            bgRt.anchorMax = Vector2.one;
            bgRt.offsetMin = Vector2.zero;
            bgRt.offsetMax = Vector2.zero;
            bgGo.GetComponent<Image>().color = new Color(0.18f, 0.20f, 0.24f, 0.9f);

            var fillAreaGo = new GameObject("Fill Area", typeof(RectTransform));
            fillAreaGo.transform.SetParent(go.transform, false);
            var faRt = fillAreaGo.GetComponent<RectTransform>();
            faRt.anchorMin = Vector2.zero;
            faRt.anchorMax = Vector2.one;
            faRt.offsetMin = Vector2.zero;
            faRt.offsetMax = Vector2.zero;

            var fillGo = new GameObject("Fill", typeof(RectTransform), typeof(Image));
            fillGo.transform.SetParent(fillAreaGo.transform, false);
            var fRt = fillGo.GetComponent<RectTransform>();
            fRt.anchorMin = Vector2.zero;
            fRt.anchorMax = Vector2.one;
            fRt.offsetMin = Vector2.zero;
            fRt.offsetMax = Vector2.zero;
            fillImg = fillGo.GetComponent<Image>();
            fillImg.color = fillColor;

            var slider = go.GetComponent<Slider>();
            slider.fillRect = fRt;
            slider.minValue = 0f;
            slider.maxValue = 1f;
            slider.value = 1f;
            slider.interactable = false;
            return slider;
        }

        private static void EnsureFolder(string assetPath)
        {
            string full = Path.Combine(Directory.GetCurrentDirectory(), assetPath);
            if (!Directory.Exists(full))
            {
                Directory.CreateDirectory(full);
            }
        }
    }
}
#endif
