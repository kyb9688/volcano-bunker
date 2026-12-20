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
    /// 기존 Three.js 원본의 시각 톤(다크 SF 연구소 벙커, 붉은 화산재 대기, 칼데라 산·암벽·송전탑,
    /// 원본 용암 지각 텍스처, 다부품 유압 곡괭이·왼팔 집게, 한글 FPV 나침반 HUD)과
    /// 개편된 핵심 루프를 한 번에 자동 조립한다.
    /// </summary>
    public static class SceneBootstrapTool
    {
        private const string ConfigAssetPath = "Assets/_Game/Data/VolcanoGameConfig.asset";
        private const string JsonDir = "Assets/_Game/Data/Configs";
        private const string FontPath = "Assets/_Game/Fonts/KoreanUI.ttf";
        private const string CrustTexPath = "Assets/_Game/Textures/lava_crust_albedo_clean.png";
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
            Shader unlitShader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color") ?? litShader;

            Font uiFont = AssetDatabase.LoadAssetAtPath<Font>(FontPath)
                       ?? Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf")
                       ?? Resources.GetBuiltinResource<Font>("Arial.ttf");
            Texture2D crustTex = AssetDatabase.LoadAssetAtPath<Texture2D>(CrustTexPath);

            var crustVis = config.OverhaulCoreLoop.crustVisuals;
            Color soilCol = ParseHex(crustVis.soilColorMaxHex, new Color(0.750f, 0.576f, 0.390f));

            // SF 산업용 머티리얼 팔레트
            Material matBunkerFloor = GetOrCreateMaterial("Mat_BunkerFloor", new Color(0.17f, 0.19f, 0.22f), litShader, 0.28f, 0.2f);
            Material matBunkerWall = GetOrCreateMaterial("Mat_BunkerWall", new Color(0.24f, 0.27f, 0.31f), litShader, 0.22f, 0.15f);
            Material matPillar = GetOrCreateMaterial("Mat_BunkerPillar", new Color(0.13f, 0.15f, 0.18f), litShader, 0.35f, 0.45f);
            Material matSafetyYellow = GetOrCreateMaterial("Mat_SafetyYellow", new Color(0.95f, 0.72f, 0.12f), litShader, 0.35f, 0.1f);
            Material matLedWhite = GetOrCreateEmissiveMaterial("Mat_LedWhite", new Color(0.90f, 0.96f, 1.0f), unlitShader);
            Material matGlowCyan = GetOrCreateEmissiveMaterial("Mat_GlowCyan", new Color(0.10f, 0.88f, 1.0f), unlitShader);
            Material matGlowOrange = GetOrCreateEmissiveMaterial("Mat_GlowOrange", new Color(1.0f, 0.36f, 0.08f), unlitShader);
            Material matGunmetal = GetOrCreateMaterial("Mat_Gunmetal", new Color(0.16f, 0.18f, 0.21f), litShader, 0.52f, 0.72f);
            Material matChrome = GetOrCreateMaterial("Mat_Chrome", new Color(0.68f, 0.72f, 0.76f), litShader, 0.78f, 0.88f);
            Material matRefiner = GetOrCreateMaterial("Mat_UniversalRefiner", new Color(0.28f, 0.24f, 0.22f), litShader, 0.42f, 0.62f);
            Material matWorkbench = GetOrCreateMaterial("Mat_Workbench", new Color(0.22f, 0.24f, 0.28f), litShader, 0.38f, 0.45f);
            Material matUpgrade = GetOrCreateMaterial("Mat_Upgrade", new Color(0.14f, 0.34f, 0.24f), litShader, 0.40f, 0.35f);
            Material matShelf = GetOrCreateMaterial("Mat_TrophyShelf", new Color(0.14f, 0.16f, 0.20f), litShader, 0.40f, 0.50f);
            Material matLedOff = GetOrCreateMaterial("Mat_ShelfLed", new Color(0.18f, 0.22f, 0.26f), litShader, 0.3f, 0.2f);
            Material matBasaltRock = GetOrCreateMaterial("Mat_BasaltRock", new Color(0.14f, 0.09f, 0.07f), litShader, 0.15f, 0.05f);
            Material matSmoke = GetOrCreateEmissiveMaterial("Mat_VolcanoSmoke", new Color(0.36f, 0.24f, 0.19f), unlitShader);
            Material matSoil = GetOrCreateMaterial("Mat_ExteriorSoil", soilCol, litShader, 0.14f, 0.0f);
            Material matHatch = GetOrCreateMaterial("Mat_HatchPad", new Color(0.16f, 0.24f, 0.28f), litShader, 0.45f, 0.55f);

            Material matCrust = GetOrCreateMaterial("Mat_CrustCell", crustTex != null ? Color.white : new Color(0.16f, 0.17f, 0.20f), litShader, 0.24f, 0.10f);
            if (crustTex != null)
            {
                matCrust.mainTexture = crustTex;
                if (matCrust.HasProperty("_BaseMap")) matCrust.SetTexture("_BaseMap", crustTex);
                EditorUtility.SetDirty(matCrust);
            }

            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // 1) 라이팅
            var sunGo = new GameObject("Directional Light");
            var sun = sunGo.AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.intensity = 1.65f;
            sun.color = new Color(1.0f, 0.62f, 0.34f);
            sun.shadows = LightShadows.Soft;
            sunGo.transform.rotation = Quaternion.Euler(36f, -28f, 0f);

            // 2) GameRoot (Core / Economy / Gauge / SFX / Atmosphere / StateMachine)
            var rootGo = new GameObject("GameRoot");
            var eventBus = rootGo.AddComponent<GameEventBus>();
            rootGo.AddComponent<ProceduralSfx>();
            var economyRoot = rootGo.AddComponent<GameEconomyRoot>();
            var workshop = rootGo.AddComponent<ProcessingWorkshopController>();
            var gaugeSystem = rootGo.AddComponent<DroneGaugeSystem>();
            var atmosphere = rootGo.AddComponent<VolcanicAtmosphereController>();
            var stateManager = rootGo.AddComponent<GameStateManager>();

            economyRoot.config = config;
            economyRoot.eventBus = eventBus;
            economyRoot.workshopController = workshop;

            gaugeSystem.config = config;
            gaugeSystem.eventBus = eventBus;
            gaugeSystem.economyRoot = economyRoot;

            atmosphere.eventBus = eventBus;
            atmosphere.stateManager = stateManager;
            atmosphere.sunLight = sun;

            stateManager.config = config;
            stateManager.eventBus = eventBus;
            stateManager.gaugeBehaviour = gaugeSystem;
            stateManager.economyBehaviour = economyRoot;

            // 3) 컴팩트 SF 연구소 벙커 (10m × 10m × 4.6m)
            Vector3 bunkerOrigin = new Vector3(0f, 0f, 25f);
            var bunkerGo = new GameObject("CompactBunker");
            bunkerGo.transform.position = bunkerOrigin;

            float bw = config.OverhaulCoreLoop.compactBunker.widthMeters;
            float bl = config.OverhaulCoreLoop.compactBunker.lengthMeters;
            float bh = config.OverhaulCoreLoop.compactBunker.ceilingHeightMeters;

            CreateBox("BunkerFloor", bunkerGo.transform, new Vector3(0f, -0.25f, 0f), new Vector3(bw, 0.5f, bl), matBunkerFloor);
            CreateBox("BunkerCeiling", bunkerGo.transform, new Vector3(0f, bh + 0.25f, 0f), new Vector3(bw, 0.5f, bl), matPillar);
            CreateBox("Wall_Front", bunkerGo.transform, new Vector3(0f, bh * 0.5f, -bl * 0.5f), new Vector3(bw, bh, 0.4f), matBunkerWall);
            CreateBox("Wall_Back", bunkerGo.transform, new Vector3(0f, bh * 0.5f, bl * 0.5f), new Vector3(bw, bh, 0.4f), matBunkerWall);
            CreateBox("Wall_Left", bunkerGo.transform, new Vector3(-bw * 0.5f, bh * 0.5f, 0f), new Vector3(0.4f, bh, bl), matBunkerWall);
            CreateBox("Wall_Right", bunkerGo.transform, new Vector3(bw * 0.5f, bh * 0.5f, 0f), new Vector3(0.4f, bh, bl), matBunkerWall);

            // 산업용 수직 기둥 & 천장 LED 조명 바 & 바닥 안전선
            float[] pillarZ = { -4.4f, -1.5f, 1.5f, 4.4f };
            for (int i = 0; i < pillarZ.Length; i++)
            {
                CreateBoxNoCol($"Pillar_L_{i}", bunkerGo.transform, new Vector3(-4.65f, bh * 0.5f, pillarZ[i]), new Vector3(0.32f, bh, 0.32f), matPillar);
                CreateBoxNoCol($"Pillar_R_{i}", bunkerGo.transform, new Vector3(4.65f, bh * 0.5f, pillarZ[i]), new Vector3(0.32f, bh, 0.32f), matPillar);
            }
            for (int i = -1; i <= 1; i++)
            {
                CreateBoxNoCol($"CeilingLed_{i}", bunkerGo.transform, new Vector3(i * 2.6f, bh - 0.04f, 0f), new Vector3(0.28f, 0.08f, 5.2f), matLedWhite);
            }
            // 중앙 구역 노란 안전 가이드 라인
            CreateBoxNoCol("Stripe_F", bunkerGo.transform, new Vector3(0f, 0.01f, -2.0f), new Vector3(4.2f, 0.02f, 0.10f), matSafetyYellow);
            CreateBoxNoCol("Stripe_B", bunkerGo.transform, new Vector3(0f, 0.01f, 2.0f), new Vector3(4.2f, 0.02f, 0.10f), matSafetyYellow);
            CreateBoxNoCol("Stripe_L", bunkerGo.transform, new Vector3(-2.1f, 0.01f, 0f), new Vector3(0.10f, 0.02f, 4.1f), matSafetyYellow);
            CreateBoxNoCol("Stripe_R", bunkerGo.transform, new Vector3(2.1f, 0.01f, 0f), new Vector3(0.10f, 0.02f, 4.1f), matSafetyYellow);
            // 콘솔 유도 청록 바닥 스트립
            CreateBoxNoCol("GuideLine_Cyan", bunkerGo.transform, new Vector3(0f, 0.015f, -2.85f), new Vector3(0.14f, 0.02f, 1.8f), matGlowCyan);

            var bunkerLightGo = new GameObject("BunkerPointLight");
            bunkerLightGo.transform.SetParent(bunkerGo.transform, false);
            bunkerLightGo.transform.localPosition = new Vector3(0f, bh - 0.8f, 0f);
            var bunkerLight = bunkerLightGo.AddComponent<Light>();
            bunkerLight.type = LightType.Point;
            bunkerLight.range = 18f;
            bunkerLight.intensity = 2.6f;
            bunkerLight.color = new Color(0.92f, 0.96f, 1.0f);

            // 3-A) 전면: 방폭문 프레임 + 드론 출격 콘솔
            CreateBoxNoCol("BlastDoor_FrameL", bunkerGo.transform, new Vector3(-2.1f, 1.9f, -4.72f), new Vector3(0.24f, 3.8f, 0.28f), matSafetyYellow);
            CreateBoxNoCol("BlastDoor_FrameR", bunkerGo.transform, new Vector3(2.1f, 1.9f, -4.72f), new Vector3(0.24f, 3.8f, 0.28f), matSafetyYellow);
            CreateBoxNoCol("BlastDoor_FrameT", bunkerGo.transform, new Vector3(0f, 3.7f, -4.72f), new Vector3(4.44f, 0.24f, 0.28f), matSafetyYellow);
            CreateBoxNoCol("BlastDoor_Panel", bunkerGo.transform, new Vector3(0f, 1.8f, -4.78f), new Vector3(3.96f, 3.6f, 0.12f), matPillar);

            var consoleDesk = CreateInteractableStation(
                "DroneControlConsole", bunkerGo.transform,
                new Vector3(0f, 0.55f, -3.7f), new Vector3(1.9f, 1.1f, 0.85f),
                matGunmetal, "drone_console", BunkerInteractionType.DroneConsole,
                "[E] 드론 원격 관제 콘솔 (출격)");
            var screen = CreateBoxNoCol("ConsoleScreen", consoleDesk.transform, new Vector3(0f, 0.72f, 0.12f), new Vector3(0.76f, 0.65f, 0.08f), matGlowCyan);
            screen.transform.localRotation = Quaternion.Euler(-22f, 0f, 0f);

            // 3-B) 우측: 만능 정제기 (딱 1대 통합 — 원통 챔버 + 발광 코어 + 호퍼)
            var refinerRoot = new GameObject("UniversalRefiner");
            refinerRoot.transform.SetParent(bunkerGo.transform, false);
            refinerRoot.transform.localPosition = new Vector3(3.6f, 0f, -0.4f);
            var refinerBody = CreateBox("RefinerBody", refinerRoot.transform, new Vector3(0f, 0.45f, 0f), new Vector3(1.6f, 0.9f, 2.2f), matRefiner);
            var refinerInter = refinerBody.AddComponent<BunkerInteractable>();
            refinerInter.targetId = "universal_refiner";
            refinerInter.interactionType = BunkerInteractionType.UniversalRefiner;
            refinerInter.promptText = "[E] 만능 정제기 (회수 원자재 일괄 정련)";
            CreatePrimNoCol("RefinerChamber", refinerBody.transform, PrimitiveType.Cylinder, new Vector3(0f, 1.12f, 0f), new Vector3(0.62f, 0.95f, 0.48f), matGunmetal);
            CreatePrimNoCol("RefinerCoreRing", refinerBody.transform, PrimitiveType.Cylinder, new Vector3(0f, 1.05f, 0f), new Vector3(0.68f, 0.20f, 0.52f), matGlowOrange);
            CreateBoxNoCol("RefinerHopper", refinerBody.transform, new Vector3(-0.35f, 0.95f, 0f), new Vector3(0.32f, 0.6f, 0.55f), matSafetyYellow);
            workshop.refinerBody = refinerBody.transform;

            // 3-C) 좌측 앞: 업그레이드 단말기
            var upgDesk = CreateInteractableStation(
                "UpgradeTerminal", bunkerGo.transform,
                new Vector3(-3.6f, 0.80f, -2.7f), new Vector3(1.3f, 1.6f, 0.82f),
                matUpgrade, "upgrade_terminal", BunkerInteractionType.UpgradeTerminal,
                "[E] 업그레이드 단말기 (또는 Tab)");
            CreateBoxNoCol("UpgradeScreen", upgDesk.transform, new Vector3(0.52f, 0.16f, 0f), new Vector3(0.05f, 0.42f, 0.72f), matGlowCyan);

            // 3-D) 좌측 중앙: 360° 수동 복원 작업대 + 전용 복원 카메라
            var benchBase = CreateBox("PartRestorationWorkbench", bunkerGo.transform,
                new Vector3(-3.6f, 0.48f, 0.2f), new Vector3(1.5f, 0.96f, 2.0f), matWorkbench);
            var benchInter = benchBase.AddComponent<BunkerInteractable>();
            benchInter.targetId = "restoration_workbench";
            benchInter.interactionType = BunkerInteractionType.RestorationWorkbench;
            benchInter.promptText = "[E] 360° 파츠 복원 작업대";
            CreateBoxNoCol("BenchClampPad", benchBase.transform, new Vector3(0f, 0.53f, 0f), new Vector3(0.52f, 0.08f, 0.52f), matSafetyYellow);

            var benchSpotGo = new GameObject("WorkbenchSpotLight");
            benchSpotGo.transform.SetParent(bunkerGo.transform, false);
            benchSpotGo.transform.localPosition = new Vector3(-3.4f, 3.0f, 0.2f);
            benchSpotGo.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            var benchSpot = benchSpotGo.AddComponent<Light>();
            benchSpot.type = LightType.Spot;
            benchSpot.intensity = 5.5f;
            benchSpot.range = 6f;
            benchSpot.spotAngle = 48f;
            benchSpot.color = new Color(1.0f, 0.95f, 0.85f);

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
            CreateBoxNoCol("ShelfDivider", showcaseGo.transform, new Vector3(0f, 1.55f, -0.26f), new Vector3(0.14f, 2.3f, 0.14f), matPillar);

            var detSlot = new GameObject("DetectorTrophyAnchor").transform;
            detSlot.SetParent(showcaseGo.transform, false);
            detSlot.localPosition = new Vector3(-1.15f, 1.15f, -0.35f);
            var detLed = CreateBox("DetectorLed", showcaseGo.transform, new Vector3(-1.15f, 2.55f, -0.30f), new Vector3(0.7f, 0.10f, 0.10f), matLedOff).GetComponent<MeshRenderer>();

            var exoSlot = new GameObject("ExosuitTrophyAnchor").transform;
            exoSlot.SetParent(showcaseGo.transform, false);
            exoSlot.localPosition = new Vector3(1.15f, 1.15f, -0.35f);
            var exoLed = CreateBox("ExosuitLed", showcaseGo.transform, new Vector3(1.15f, 2.55f, -0.30f), new Vector3(0.7f, 0.10f, 0.10f), matLedOff).GetComponent<MeshRenderer>();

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
            padGo.transform.localScale = new Vector3(2.2f, 0.12f, 2.2f);
            padGo.GetComponent<MeshRenderer>().sharedMaterial = matGunmetal;
            CreatePrimNoCol("AssemblyPadRing", padGo.transform, PrimitiveType.Cylinder, new Vector3(0f, -0.05f, 0f), new Vector3(1.06f, 0.82f, 1.06f), matGlowCyan);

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

            // 4) 외부 화산 월드 + 칼데라 산·암벽·송전탑 배경
            var exteriorGo = new GameObject("ExteriorWorld");
            CreateBox("ExteriorSoilGround", exteriorGo.transform, new Vector3(0f, -0.25f, -20f), new Vector3(90f, 0.5f, 95f), matSoil);

            var hatchGo = CreateBox("DroneHatchPad", exteriorGo.transform, new Vector3(0f, 0.02f, 0f), new Vector3(2.8f, 0.04f, 2.8f), matHatch);
            CreateBoxNoCol("HatchRim_F", hatchGo.transform, new Vector3(0f, 0.6f, -0.50f), new Vector3(1.04f, 0.5f, 0.05f), matGlowCyan);
            CreateBoxNoCol("HatchRim_B", hatchGo.transform, new Vector3(0f, 0.6f, 0.50f), new Vector3(1.04f, 0.5f, 0.05f), matGlowCyan);
            CreateBoxNoCol("HatchRim_L", hatchGo.transform, new Vector3(-0.50f, 0.6f, 0f), new Vector3(0.05f, 0.5f, 1.04f), matGlowCyan);
            CreateBoxNoCol("HatchRim_R", hatchGo.transform, new Vector3(0.50f, 0.6f, 0f), new Vector3(0.05f, 0.5f, 1.04f), matGlowCyan);

            BuildExteriorBackdrop(exteriorGo.transform, matBasaltRock, matGunmetal, matGlowOrange, matSmoke, matSafetyYellow);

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
            tileGrid.crustAlbedoTexture = crustTex;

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

            // 6) MiningDrone (다부품 유압 곡괭이 + 다관절 왼팔 집게 + 소나 탐지기)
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
            droneCam.farClipPlane = 160f;
            droneCam.enabled = false;

            // 오른팔 유압 곡괭이 (건메탈 바디 + 크롬 피스톤 + 노란 칼라 + 양날 헤드 + 주황 열 코일)
            var armPivot = BuildPickaxeViewmodel(dronePivot, matGunmetal, matChrome, matSafetyYellow, matGlowOrange);

            // 왼팔 보조 집게 (건메탈 붐 + 노란 관절 하우징 + 2단 꺾임 집게발 + 시안 센서 LED)
            var clawPivot = BuildLeftClawViewmodel(dronePivot, matGunmetal, matChrome, matSafetyYellow, matGlowCyan, out Transform pincherA, out Transform pincherB);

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
            clawCtrl.leftPincherA = pincherA;
            clawCtrl.leftPincherB = pincherB;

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

            atmosphere.bunkerCamera = bunkerCam;
            atmosphere.droneCamera = droneCam;
            atmosphere.restorationCamera = restCam;

            economyRoot.droneMagnetTarget = droneGo.transform;
            economyRoot.upgradeListenerBehaviours = new MonoBehaviour[] { gaugeSystem, droneCtrl, miningTool, detectorSys };

            stateManager.bunkerRigBehaviour = bunkerCtrl;
            stateManager.droneRigBehaviour = droneCtrl;
            stateManager.bunkerCamera = bunkerCam;
            stateManager.droneCamera = droneCam;
            stateManager.restorationCamera = restCam;
            stateManager.bunkerSpawnPoint = bunkerSpawn;
            stateManager.droneSpawnPoint = droneSpawn;

            // 7) 한글 폰트 + SF FPV HUD Canvas
            BuildHudCanvas(uiFont, eventBus, stateManager, economyRoot, bunkerCtrl, detectorSys, workbench, droneGo.transform);

            EditorSceneManager.MarkSceneDirty(scene);
            EditorSceneManager.SaveScene(scene, ScenePath);

            EditorBuildSettings.scenes = new[]
            {
                new EditorBuildSettingsScene(ScenePath, true)
            };

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();

            Debug.Log("[VolcanoGame] 비주얼 업그레이드 프로토타입 씬 생성 완료: " + ScenePath);
        }

        private static void BuildExteriorBackdrop(Transform parent, Material rockMat, Material steelMat, Material magmaMat, Material smokeMat, Material beaconMat)
        {
            var backdrop = new GameObject("VolcanicBackdrop").transform;
            backdrop.SetParent(parent, false);

            // 정면 원경 화산 칼데라 산체
            CreatePrimNoCol("Caldera_Base", backdrop, PrimitiveType.Cylinder, new Vector3(0f, 7f, -66f), new Vector3(68f, 16f, 44f), rockMat);
            CreatePrimNoCol("Caldera_Mid", backdrop, PrimitiveType.Cylinder, new Vector3(0f, 18f, -68f), new Vector3(42f, 12f, 28f), rockMat);
            CreatePrimNoCol("Caldera_Peak", backdrop, PrimitiveType.Cylinder, new Vector3(0f, 26f, -69f), new Vector3(22f, 7f, 16f), rockMat);
            CreatePrimNoCol("Caldera_Glow", backdrop, PrimitiveType.Cylinder, new Vector3(0f, 32.8f, -69f), new Vector3(13f, 0.6f, 9f), magmaMat);
            for (int i = 0; i < 4; i++)
            {
                CreatePrimNoCol($"Caldera_Smoke_{i}", backdrop, PrimitiveType.Sphere, new Vector3(i * 1.4f, 36f + i * 5f, -69f), new Vector3(7f + i * 3f, 6f + i * 2f, 7f + i * 3f), smokeMat);
            }

            // 좌우 현무암 암벽 능선 실루엣 (빈 지평선 완전 차단)
            var rng = new System.Random(1337);
            for (int side = -1; side <= 1; side += 2)
            {
                for (int i = 0; i < 18; i++)
                {
                    float z = 4f - i * 3.2f;
                    float x = side * (11.5f + (float)rng.NextDouble() * 4.5f);
                    float h = 3.2f + (float)rng.NextDouble() * 6.5f;
                    float w = 3.0f + (float)rng.NextDouble() * 3.5f;
                    var crag = CreateBoxNoCol($"Crag_{side}_{i}", backdrop, new Vector3(x, h * 0.45f, z), new Vector3(w, h, 3.6f), rockMat);
                    crag.transform.localRotation = Quaternion.Euler((float)(rng.NextDouble() * 14 - 7), (float)(rng.NextDouble() * 60 - 30), side * (float)(rng.NextDouble() * 16));
                }
            }

            // 송전탑 랜드마크
            var pylon = new GameObject("TransmissionPylon").transform;
            pylon.SetParent(backdrop, false);
            pylon.localPosition = new Vector3(5.2f, 0f, -26f);
            CreateBoxNoCol("Pylon_Leg1", pylon, new Vector3(-1.0f, 5.5f, -1.0f), new Vector3(0.28f, 11f, 0.28f), steelMat).transform.localRotation = Quaternion.Euler(4f, 0f, -5f);
            CreateBoxNoCol("Pylon_Leg2", pylon, new Vector3(1.0f, 5.5f, -1.0f), new Vector3(0.28f, 11f, 0.28f), steelMat).transform.localRotation = Quaternion.Euler(4f, 0f, 5f);
            CreateBoxNoCol("Pylon_Leg3", pylon, new Vector3(-1.0f, 5.5f, 1.0f), new Vector3(0.28f, 11f, 0.28f), steelMat).transform.localRotation = Quaternion.Euler(-4f, 0f, -5f);
            CreateBoxNoCol("Pylon_Leg4", pylon, new Vector3(1.0f, 5.5f, 1.0f), new Vector3(0.28f, 11f, 0.28f), steelMat).transform.localRotation = Quaternion.Euler(-4f, 0f, 5f);
            CreateBoxNoCol("Pylon_Arm1", pylon, new Vector3(0f, 7.6f, 0f), new Vector3(6.2f, 0.24f, 0.32f), steelMat);
            CreateBoxNoCol("Pylon_Arm2", pylon, new Vector3(0f, 9.6f, 0f), new Vector3(4.6f, 0.22f, 0.28f), steelMat);

            // 해치 뒤 벙커 외벽 & 안테나 비콘
            CreateBoxNoCol("BunkerExteriorFacade", backdrop, new Vector3(0f, 3.2f, 4.8f), new Vector3(18f, 6.4f, 2.0f), steelMat);
            CreatePrimNoCol("BunkerAntenna", backdrop, PrimitiveType.Cylinder, new Vector3(0f, 9.2f, 4.8f), new Vector3(0.18f, 4.0f, 0.18f), steelMat);
            CreatePrimNoCol("BunkerBeaconLight", backdrop, PrimitiveType.Sphere, new Vector3(0f, 13.4f, 4.8f), Vector3.one * 0.45f, beaconMat);
        }

        private static Transform BuildPickaxeViewmodel(Transform dronePivot, Material gunmetal, Material chrome, Material yellow, Material glowOrange)
        {
            var pivot = new GameObject("ToolArmPivot").transform;
            pivot.SetParent(dronePivot, false);
            pivot.localPosition = new Vector3(0.32f, -0.27f, 0.48f);

            // 건메탈 리시버 바디 + 크롬 피스톤 + 노란 칼라
            CreateBoxNoCol("PickReceiver", pivot, new Vector3(0f, -0.02f, 0.08f), new Vector3(0.11f, 0.11f, 0.26f), gunmetal);
            CreateBoxNoCol("PickCollar", pivot, new Vector3(0f, 0f, 0.22f), new Vector3(0.13f, 0.12f, 0.05f), yellow);
            CreatePrimNoCol("PickShaft", pivot, PrimitiveType.Cylinder, new Vector3(0f, 0f, 0.34f), new Vector3(0.045f, 0.15f, 0.045f), chrome).transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            // 고열 코일 링
            CreatePrimNoCol("ThermalCoil", pivot, PrimitiveType.Cylinder, new Vector3(0f, 0f, 0.42f), new Vector3(0.085f, 0.025f, 0.085f), glowOrange).transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            // 곡괭이 양날 헤드
            var head = CreateBoxNoCol("PickHeadCore", pivot, new Vector3(0f, 0f, 0.47f), new Vector3(0.09f, 0.08f, 0.09f), gunmetal);
            var bladeA = CreateBoxNoCol("PickBladeTip", head.transform, new Vector3(0f, -0.85f, 0.52f), new Vector3(0.45f, 1.85f, 0.58f), chrome);
            bladeA.transform.localRotation = Quaternion.Euler(28f, 0f, 0f);
            var bladeB = CreateBoxNoCol("PickBladeBack", head.transform, new Vector3(0f, 0.72f, 0.28f), new Vector3(0.42f, 1.25f, 0.52f), gunmetal);
            bladeB.transform.localRotation = Quaternion.Euler(-24f, 0f, 0f);
            return pivot;
        }

        private static Transform BuildLeftClawViewmodel(Transform dronePivot, Material gunmetal, Material chrome, Material yellow, Material glowCyan, out Transform pincherA, out Transform pincherB)
        {
            var pivot = new GameObject("LeftClawPivot").transform;
            pivot.SetParent(dronePivot, false);
            pivot.localPosition = new Vector3(-0.34f, -0.27f, 0.46f);

            CreateBoxNoCol("ClawMount", pivot, new Vector3(0f, -0.02f, 0.04f), new Vector3(0.11f, 0.11f, 0.20f), gunmetal);
            CreatePrimNoCol("ClawBoom", pivot, PrimitiveType.Cylinder, new Vector3(0f, 0f, 0.20f), new Vector3(0.048f, 0.14f, 0.048f), chrome).transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            CreateBoxNoCol("ClawJoint", pivot, new Vector3(0f, 0f, 0.34f), new Vector3(0.15f, 0.10f, 0.09f), yellow);
            CreateBoxNoCol("ClawSensorLed", pivot, new Vector3(0f, 0.055f, 0.34f), new Vector3(0.06f, 0.02f, 0.03f), glowCyan);

            pincherA = new GameObject("PincherA").transform;
            pincherA.SetParent(pivot, false);
            pincherA.localPosition = new Vector3(-0.06f, 0f, 0.37f);
            CreateBoxNoCol("JawA1", pincherA, new Vector3(-0.02f, 0f, 0.07f), new Vector3(0.038f, 0.055f, 0.14f), gunmetal).transform.localRotation = Quaternion.Euler(0f, -18f, 0f);
            CreateBoxNoCol("JawA2", pincherA, new Vector3(0.01f, 0f, 0.16f), new Vector3(0.032f, 0.05f, 0.11f), yellow).transform.localRotation = Quaternion.Euler(0f, 22f, 0f);

            pincherB = new GameObject("PincherB").transform;
            pincherB.SetParent(pivot, false);
            pincherB.localPosition = new Vector3(0.06f, 0f, 0.37f);
            CreateBoxNoCol("JawB1", pincherB, new Vector3(0.02f, 0f, 0.07f), new Vector3(0.038f, 0.055f, 0.14f), gunmetal).transform.localRotation = Quaternion.Euler(0f, 18f, 0f);
            CreateBoxNoCol("JawB2", pincherB, new Vector3(-0.01f, 0f, 0.16f), new Vector3(0.032f, 0.05f, 0.11f), yellow).transform.localRotation = Quaternion.Euler(0f, -22f, 0f);
            return pivot;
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
                    urpAsset.shadowDistance = 42f;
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

        private static TextAsset LoadJson(string fileName) => AssetDatabase.LoadAssetAtPath<TextAsset>($"{JsonDir}/{fileName}");

        private static Material GetOrCreateMaterial(string name, Color color, Shader shader, float smoothness, float metallic)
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
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", smoothness);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", metallic);
            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static Material GetOrCreateEmissiveMaterial(string name, Color color, Shader unlitShader)
        {
            string path = $"{MatDir}/{name}.mat";
            var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (mat == null)
            {
                mat = new Material(unlitShader);
                AssetDatabase.CreateAsset(mat, path);
            }
            mat.color = color;
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static Color ParseHex(string hex, Color fallback) => !string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex, out Color c) ? c : fallback;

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

        private static GameObject CreateBoxNoCol(string name, Transform parent, Vector3 localPos, Vector3 scale, Material mat)
        {
            var go = CreateBox(name, parent, localPos, scale, mat);
            Object.DestroyImmediate(go.GetComponent<Collider>());
            return go;
        }

        private static GameObject CreatePrimNoCol(string name, Transform parent, PrimitiveType type, Vector3 localPos, Vector3 scale, Material mat)
        {
            var go = GameObject.CreatePrimitive(type);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localScale = scale;
            Object.DestroyImmediate(go.GetComponent<Collider>());
            var mr = go.GetComponent<MeshRenderer>();
            if (mr != null && mat != null) mr.sharedMaterial = mat;
            return go;
        }

        private static GameObject CreateInteractableStation(
            string name, Transform parent, Vector3 localPos, Vector3 scale, Material mat,
            string targetId, BunkerInteractionType type, string prompt)
        {
            var go = CreateBox(name, parent, localPos, scale, mat);
            var inter = go.AddComponent<BunkerInteractable>();
            inter.targetId = targetId;
            inter.interactionType = type;
            inter.promptText = prompt;
            return go;
        }

        private static void BuildHudCanvas(
            Font font,
            GameEventBus eventBus,
            GameStateManager stateManager,
            GameEconomyRoot economyRoot,
            BunkerFirstPersonController bunkerCtrl,
            DetectorSystem detectorSys,
            PartRestorationWorkbench workbench,
            Transform droneTransform)
        {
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
            hud.uiFont = font;
            hud.eventBus = eventBus;
            hud.stateManager = stateManager;
            hud.economyRoot = economyRoot;
            hud.bunkerController = bunkerCtrl;
            hud.detectorSystem = detectorSys;
            hud.restorationWorkbench = workbench;
            hud.droneCompassSource = droneTransform;

            hud.stateBadgeText = CreateText("StateBadge", canvasGo.transform, font, 14, TextAnchor.UpperLeft,
                new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(18f, -14f), new Vector2(420f, 24f), "MODE: COMPACT BUNKER FPS");
            hud.stateBadgeText.color = new Color(0.22f, 0.90f, 1.0f);

            // 얇은 십자(+) 크로스헤어
            var chH = CreatePanel("Crosshair_H", canvasGo.transform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-10f, -1f), new Vector2(10f, 1f), new Color(1f, 0.92f, 0.65f, 0.9f)).GetComponent<Image>();
            var chV = CreatePanel("Crosshair_V", canvasGo.transform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(-1f, -10f), new Vector2(1f, 10f), new Color(1f, 0.92f, 0.65f, 0.9f)).GetComponent<Image>();
            chH.raycastTarget = false;
            chV.raycastTarget = false;
            hud.crosshairImage = chH;
            hud.crosshairParts = new[] { chH, chV };

            hud.targetInfoText = CreateText("TargetInfo", canvasGo.transform, font, 14, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -26f), new Vector2(360f, 24f), "");

            hud.promptText = CreateText("InteractionPrompt", canvasGo.transform, font, 18, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0f, -62f), new Vector2(680f, 34f), "");
            hud.promptText.color = new Color(0.35f, 0.96f, 1f);

            hud.noticeText = CreateText("NoticeBanner", canvasGo.transform, font, 17, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -92f), new Vector2(960f, 34f), "");

            // 벙커 HUD (하단 슬림 바)
            var bunkerPanel = CreatePanel("BunkerPanel", canvasGo.transform, new Vector2(0f, 0f), new Vector2(1f, 0f),
                new Vector2(14f, 12f), new Vector2(-14f, 82f), new Color(0.06f, 0.08f, 0.12f, 0.78f));
            hud.bunkerPanel = bunkerPanel;
            hud.binSummaryText = CreateText("BinSummary", bunkerPanel.transform, font, 14, TextAnchor.MiddleLeft,
                new Vector2(0f, 1f), new Vector2(1f, 1f), new Vector2(0f, -20f), new Vector2(-32f, 22f), "원자재: 없음");
            hud.currencySummaryText = CreateText("CurrencySummary", bunkerPanel.transform, font, 14, TextAnchor.MiddleLeft,
                new Vector2(0f, 1f), new Vector2(1f, 1f), new Vector2(0f, -46f), new Vector2(-32f, 22f), "재화: 합금 0 | 열전지 0 | 냉각제 0");
            hud.partsSummaryText = CreateText("PartsSummary", bunkerPanel.transform, font, 14, TextAnchor.MiddleRight,
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-16f, -20f), new Vector2(460f, 22f), "파츠 미복원:0 복원:0 | 탐지기 0/3 슈트 0/5");
            CreateText("BunkerControlsHint", bunkerPanel.transform, font, 13, TextAnchor.MiddleRight,
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-16f, -46f), new Vector2(460f, 22f), "WASD 이동 | Shift 달리기 | E 상호작용 | Tab 업그레이드");

            // 드론 FPV HUD (overhaul-2-exterior.png 레이아웃)
            var dronePanel = new GameObject("DronePanel", typeof(RectTransform));
            dronePanel.transform.SetParent(canvasGo.transform, false);
            var dpRt = dronePanel.GetComponent<RectTransform>();
            dpRt.anchorMin = Vector2.zero;
            dpRt.anchorMax = Vector2.one;
            dpRt.offsetMin = Vector2.zero;
            dpRt.offsetMax = Vector2.zero;
            hud.dronePanel = dronePanel;

            // 상단 나침반 바
            var compassBox = CreatePanel("CompassBox", dronePanel.transform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(-280f, -50f), new Vector2(280f, -10f), new Color(0.04f, 0.06f, 0.09f, 0.72f));
            hud.compassText = CreateText("CompassText", compassBox.transform, font, 15, TextAnchor.MiddleCenter,
                Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero, "◄  NW    330    345    [N 000°]    015    030    NE  ►");
            hud.compassText.color = new Color(0.95f, 0.88f, 0.62f);

            var zoneBadge = CreatePanel("ZoneBadge", dronePanel.transform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(-145f, -80f), new Vector2(145f, -54f), new Color(0.05f, 0.08f, 0.12f, 0.78f));
            hud.fpvZoneBadgeText = CreateText("ZoneBadgeText", zoneBadge.transform, font, 13, TextAnchor.MiddleCenter,
                Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero, "ZONE_1A · 화산재 외곽  (x1.0)");

            // 좌하단 배터리/열부하 카드
            var leftCard = CreatePanel("BatteryCard", dronePanel.transform, new Vector2(0f, 0f), new Vector2(0f, 0f),
                new Vector2(18f, 18f), new Vector2(320f, 126f), new Color(0.05f, 0.08f, 0.12f, 0.78f));
            hud.batteryText = CreateText("BatteryText", leftCard.transform, font, 13, TextAnchor.MiddleLeft,
                new Vector2(0f, 1f), new Vector2(0.6f, 1f), new Vector2(0f, -18f), new Vector2(-24f, 20f), "배터리 100 / 100");
            hud.batteryPercentText = CreateText("BatteryPct", leftCard.transform, font, 24, TextAnchor.MiddleRight,
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-14f, -22f), new Vector2(110f, 30f), "100%");
            hud.batterySlider = CreateSlider("BatteryBar", leftCard.transform, new Vector2(14f, 52f), new Vector2(274f, 18f),
                new Color(0.10f, 0.88f, 0.96f), out Image batteryFill);
            hud.batteryFillImage = batteryFill;
            CreateText("HeatLabel", leftCard.transform, font, 12, TextAnchor.MiddleLeft,
                new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(14f, 36f), new Vector2(120f, 18f), "열 부하");
            hud.heatStatusText = CreateText("HeatStatus", leftCard.transform, font, 12, TextAnchor.MiddleRight,
                new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-14f, 36f), new Vector2(120f, 18f), "안전");
            hud.heatStatusText.color = new Color(0.28f, 0.92f, 0.56f);
            hud.heatSlider = CreateSlider("HeatBar", leftCard.transform, new Vector2(14f, 14f), new Vector2(274f, 10f),
                new Color(1.0f, 0.42f, 0.14f), out _);
            hud.heatSlider.value = 0f;

            // 우하단 적재함/탐지기 카드
            var rightCard = CreatePanel("CargoCard", dronePanel.transform, new Vector2(1f, 0f), new Vector2(1f, 0f),
                new Vector2(-340f, 18f), new Vector2(-18f, 126f), new Color(0.05f, 0.08f, 0.12f, 0.78f));
            hud.cargoText = CreateText("CargoText", rightCard.transform, font, 16, TextAnchor.MiddleRight,
                new Vector2(0f, 1f), new Vector2(1f, 1f), new Vector2(0f, -24f), new Vector2(-28f, 26f), "적재함 0 / 12  |  미복원 파츠 0");
            hud.coolantText = CreateText("CoolantText", rightCard.transform, font, 14, TextAnchor.MiddleLeft,
                new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(14f, 52f), new Vector2(180f, 22f), "[C] 냉각제 x0");
            hud.detectorStatusText = CreateText("DetectorStatus", rightCard.transform, font, 13, TextAnchor.MiddleLeft,
                new Vector2(0f, 0f), new Vector2(1f, 0f), new Vector2(0f, 26f), new Vector2(-28f, 22f), "소나 탐지기: 미장착");
            hud.detectorStatusText.color = new Color(0.28f, 0.94f, 1.0f);
            hud.zoneText = CreateText("ZoneText", rightCard.transform, font, 12, TextAnchor.MiddleRight,
                new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-14f, 52f), new Vector2(160f, 20f), "ZONE_1A (x1.0)");

            CreateText("DroneControlsHint", dronePanel.transform, font, 13, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 20f), new Vector2(540f, 22f), "WASD 이동 | 좌클릭 채굴 | E 집게 추출 | C 냉각제 | R 귀환");
            dronePanel.SetActive(false);

            // 360° 복원 작업대 오버레이
            var restPanel = CreatePanel("RestorationPanel", canvasGo.transform, new Vector2(0.05f, 0.04f), new Vector2(0.95f, 0.22f),
                Vector2.zero, Vector2.zero, new Color(0.06f, 0.09f, 0.14f, 0.88f));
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

            // 업그레이드 모달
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
            bgGo.GetComponent<Image>().color = new Color(0.14f, 0.17f, 0.22f, 0.92f);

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
