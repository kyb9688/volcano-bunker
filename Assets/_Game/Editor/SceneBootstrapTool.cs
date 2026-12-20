#if UNITY_EDITOR
using System;
using System.IO;
using System.Linq;
using System.Reflection;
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
    /// 모든 임시 Cube/Capsule/Plane 기본 도형을 KayKit Space Base Bits & Prototype Bits 3D 모델로 전면 교체하고,
    /// 스팀 인디 톤 URP 라이팅(#FFF4D6, 1.3, Soft Shadows), Global Volume(Bloom/ACES/ColorAdjustments), SSAO를 자동 구성한다.
    /// </summary>
    public static class SceneBootstrapTool
    {
        private const string ConfigAssetPath = "Assets/_Game/Data/VolcanoGameConfig.asset";
        private const string JsonDir = "Assets/_Game/Data/Configs";
        private const string FontPath = "Assets/_Game/Fonts/KoreanUI.ttf";
        private const string CrustTexPath = "Assets/_Game/Art/Textures/lava_crust_albedo.png";
        private const string SpaceBaseDir = "Assets/_Game/Art/KayKit/SpaceBase";
        private const string PrototypeDir = "Assets/_Game/Art/KayKit/Prototype";
        private const string SettingsDir = "Assets/_Game/Settings";
        private const string UrpRendererPath = "Assets/_Game/Settings/VolcanoURP_Renderer.asset";
        private const string UrpAssetPath = "Assets/_Game/Settings/VolcanoURP_Asset.asset";
        private const string VolumeProfilePath = "Assets/_Game/Settings/VolcanoGlobalVolumeProfile.asset";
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

            // 1) URP 파이프라인 + HDR + PostProcessData + SSAO
            EnsureUrpPipelineAsset();
            VolumeProfile volumeProfile = EnsureGlobalVolumeProfile();

            Font uiFont = AssetDatabase.LoadAssetAtPath<Font>(FontPath)
                       ?? Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf")
                       ?? Resources.GetBuiltinResource<Font>("Arial.ttf");
            Texture2D crustTex = AssetDatabase.LoadAssetAtPath<Texture2D>(CrustTexPath);
            Texture2D spaceBaseTex = AssetDatabase.LoadAssetAtPath<Texture2D>($"{SpaceBaseDir}/spacebits_texture.png");
            Texture2D prototypeTex = AssetDatabase.LoadAssetAtPath<Texture2D>($"{PrototypeDir}/prototypebits_texture.png");

            Shader litShader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            Shader unlitShader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color") ?? litShader;

            // KayKit & 포인트 컬러 URP 머티리얼 (핑크 셰이더 100% 차단)
            Material matSpaceBase = GetOrCreateTexturedMaterial("Mat_KayKit_SpaceBase", Color.white, spaceBaseTex, litShader, 0.30f, 0.12f);
            Material matPrototype = GetOrCreateTexturedMaterial("Mat_KayKit_Prototype", new Color(0.84f, 0.87f, 0.90f), prototypeTex, litShader, 0.25f, 0.10f);
            Material matCharcoalRock = GetOrCreateMaterial("Mat_KayKit_CharcoalRock", Hex("#22252A"), litShader, 0.18f, 0.06f);
            Material matSoil = GetOrCreateMaterial("Mat_ExteriorSoil", Hex("#B88A5A"), litShader, 0.12f, 0.0f);
            Material matAccentOrange = GetOrCreateEmissiveMaterial("Mat_Accent_Orange", Hex("#FF6600"), litShader, 2.2f);
            Material matAccentCyan = GetOrCreateEmissiveMaterial("Mat_Accent_Cyan", Hex("#00F0FF"), litShader, 2.0f);
            Material matHoloCyan = GetOrCreateTransparentMaterial("Mat_Hologram_Cyan", new Color(0.0f, 0.94f, 1.0f, 0.36f), unlitShader);
            Material matLedOff = GetOrCreateMaterial("Mat_ShelfLedOff", Hex("#2A3038"), litShader, 0.25f, 0.2f);
            Material matDarkMetal = GetOrCreateMaterial("Mat_DarkMetal", Hex("#232830"), litShader, 0.45f, 0.65f);
            Material matMagmaGlow = GetOrCreateEmissiveMaterial("Mat_MagmaGlow", Hex("#FF5511"), litShader, 2.8f);
            Material matSmoke = GetOrCreateMaterial("Mat_CalderaSmoke", new Color(0.32f, 0.25f, 0.22f), litShader, 0.05f, 0.0f);

            Material matCrust = GetOrCreateTexturedMaterial("Mat_CrustCell", crustTex != null ? Color.white : Hex("#22252A"), crustTex, litShader, 0.22f, 0.08f);

            // 2) ConfigSO + KayKit Visual Catalog 바인딩
            VolcanoGameConfigSO config = CreateOrLoadConfigAsset(
                matSpaceBase, matPrototype, matCharcoalRock, matAccentOrange, matAccentCyan, matHoloCyan);

            Scene scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

            // 3) 스팀 인디 톤 라이팅 (#FFF4D6, Intensity 1.3, Soft Shadows) + Global Volume
            var sunGo = new GameObject("Directional Light");
            var sun = sunGo.AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.color = Hex("#FFF4D6");
            sun.intensity = 1.3f;
            sun.shadows = LightShadows.Soft;
            sun.shadowStrength = 0.85f;
            sunGo.transform.rotation = Quaternion.Euler(42f, -32f, 0f);

            var volumeGo = new GameObject("Global Volume");
            var volume = volumeGo.AddComponent<Volume>();
            volume.isGlobal = true;
            volume.priority = 1f;
            volume.sharedProfile = volumeProfile;

            // 4) GameRoot (Core / Economy / Gauge / SFX / VFX / Atmosphere / StateMachine)
            var rootGo = new GameObject("GameRoot");
            var eventBus = rootGo.AddComponent<GameEventBus>();
            rootGo.AddComponent<ProceduralSfx>();
            var vfxLibrary = rootGo.AddComponent<VolcanoVfxLibrary>();
            VfxPrefabFactory.EnsureAllVfxPrefabs(
                out vfxLibrary.impactSparkPrefab,
                out vfxLibrary.rockDustPrefab,
                out vfxLibrary.sonarPulsePrefab);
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

            // 5) 컴팩트 KayKit SF 벙커 (10m × 10m × 4.6m)
            Vector3 bunkerOrigin = new Vector3(0f, 0f, 25f);
            var bunkerGo = new GameObject("CompactBunker");
            bunkerGo.transform.position = bunkerOrigin;

            BuildKayKitBunkerShell(bunkerGo.transform, matPrototype, matSpaceBase, matDarkMetal, matAccentCyan, matAccentOrange);

            var bunkerLightGo = new GameObject("BunkerPointLight");
            bunkerLightGo.transform.SetParent(bunkerGo.transform, false);
            bunkerLightGo.transform.localPosition = new Vector3(0f, 3.8f, 0f);
            var bunkerLight = bunkerLightGo.AddComponent<Light>();
            bunkerLight.type = LightType.Point;
            bunkerLight.range = 18f;
            bunkerLight.intensity = 2.8f;
            bunkerLight.color = Hex("#FFF4D6");

            // 5-A) 전면: 드론 출격 콘솔
            var consoleRoot = CreateInteractableRoot("DroneControlConsole", bunkerGo.transform,
                new Vector3(0f, 0.55f, -3.55f), new Vector3(2.0f, 1.2f, 1.0f),
                "drone_console", BunkerInteractionType.DroneConsole, "[E] 드론 원격 관제 콘솔 (출격)");
            PlaceProto("table_medium_Decorated", consoleRoot.transform, new Vector3(0f, -0.55f, 0f), 1.9f, matPrototype);
            PlaceSpace("cargodepot_A", consoleRoot.transform, new Vector3(0f, 0.25f, -0.10f), 1.05f, matSpaceBase);
            PlaceSpace("solarpanel", consoleRoot.transform, new Vector3(0f, 0.62f, 0.14f), 0.72f, matAccentCyan, new Vector3(32f, 0f, 0f));

            // 5-B) 우측: 만능 정제기 (딱 1대 통합 — drill_structure + containers_C + Barrel_A + 오렌지 코어)
            var refinerRoot = new GameObject("UniversalRefiner");
            refinerRoot.transform.SetParent(bunkerGo.transform, false);
            refinerRoot.transform.localPosition = new Vector3(3.45f, 0f, -0.4f);
            var refinerBody = CreateInteractableRoot("RefinerBody", refinerRoot.transform,
                new Vector3(0f, 0.95f, 0f), new Vector3(1.8f, 1.9f, 2.3f),
                "universal_refiner", BunkerInteractionType.UniversalRefiner, "[E] 만능 정제기 (회수 원자재 일괄 정련)");
            PlaceSpace("drill_structure", refinerBody.transform, new Vector3(0f, -0.95f, 0f), 2.35f, matSpaceBase);
            PlaceSpace("containers_C", refinerBody.transform, new Vector3(-0.35f, -0.95f, 0.65f), 0.95f, matAccentOrange);
            PlaceProto("Barrel_A", refinerBody.transform, new Vector3(-0.55f, -0.95f, -0.65f), 0.85f, matPrototype);
            PlaceSpace("lights", refinerBody.transform, new Vector3(-0.68f, 0.15f, 0f), 0.55f, matAccentOrange);
            workshop.refinerBody = refinerBody.transform;

            // 5-C) 좌측 앞: 업그레이드 단말기
            var upgRoot = CreateInteractableRoot("UpgradeTerminal", bunkerGo.transform,
                new Vector3(-3.45f, 0.85f, -2.55f), new Vector3(1.4f, 1.7f, 1.1f),
                "upgrade_terminal", BunkerInteractionType.UpgradeTerminal, "[E] 업그레이드 단말기 (또는 Tab)");
            PlaceSpace("cargodepot_B", upgRoot.transform, new Vector3(0f, -0.85f, 0f), 1.65f, matSpaceBase, new Vector3(0f, 90f, 0f));
            PlaceSpace("containers_A", upgRoot.transform, new Vector3(0.18f, -0.20f, 0f), 0.72f, matAccentCyan);

            // 5-D) 좌측 중앙: 360° 수동 복원 작업대 + 전용 복원 카메라
            var benchRoot = CreateInteractableRoot("PartRestorationWorkbench", bunkerGo.transform,
                new Vector3(-3.45f, 0.52f, 0.35f), new Vector3(1.6f, 1.05f, 2.0f),
                "restoration_workbench", BunkerInteractionType.RestorationWorkbench, "[E] 360° 파츠 복원 작업대");
            PlaceProto("table_medium_Decorated", benchRoot.transform, new Vector3(0f, -0.52f, 0f), 1.95f, matPrototype, new Vector3(0f, 90f, 0f));
            PlaceProto("Pallet_Small_Decorated_A", benchRoot.transform, new Vector3(0f, 0.42f, 0f), 0.75f, matSpaceBase);
            PlaceSpace("lights", benchRoot.transform, new Vector3(-0.52f, 0.85f, 0f), 0.55f, matAccentOrange);

            var benchSpotGo = new GameObject("WorkbenchSpotLight");
            benchSpotGo.transform.SetParent(bunkerGo.transform, false);
            benchSpotGo.transform.localPosition = new Vector3(-3.35f, 3.0f, 0.35f);
            benchSpotGo.transform.localRotation = Quaternion.Euler(90f, 0f, 0f);
            var benchSpot = benchSpotGo.AddComponent<Light>();
            benchSpot.type = LightType.Spot;
            benchSpot.intensity = 6.0f;
            benchSpot.range = 6.5f;
            benchSpot.spotAngle = 48f;
            benchSpot.color = Hex("#FFF4D6");

            var inspectionPivot = new GameObject("InspectionPivot").transform;
            inspectionPivot.SetParent(bunkerGo.transform, false);
            inspectionPivot.localPosition = new Vector3(-3.45f, 1.40f, 0.35f);

            var restPose = new GameObject("RestorationCamRestPose").transform;
            restPose.SetParent(bunkerGo.transform, false);
            restPose.localPosition = new Vector3(-1.3f, 1.85f, 0.35f);
            restPose.LookAt(inspectionPivot.position);

            var zoomPose = new GameObject("RestorationCamZoomPose").transform;
            zoomPose.SetParent(bunkerGo.transform, false);
            zoomPose.localPosition = new Vector3(-2.25f, 1.52f, 0.35f);
            zoomPose.LookAt(inspectionPivot.position);

            var restCamGo = new GameObject("RestorationCamera");
            restCamGo.transform.SetParent(bunkerGo.transform, false);
            restCamGo.transform.position = restPose.position;
            restCamGo.transform.rotation = restPose.rotation;
            var restCam = restCamGo.AddComponent<Camera>();
            restCam.fieldOfView = 52f;
            restCam.nearClipPlane = 0.05f;
            restCam.enabled = false;
            AttachPostProcessCameraData(restCam);

            var workbench = benchRoot.AddComponent<PartRestorationWorkbench>();
            workbench.config = config;
            workbench.eventBus = eventBus;
            workbench.stateManager = stateManager;
            workbench.economyRoot = economyRoot;
            workbench.restorationCamera = restCam;
            workbench.inspectionPivot = inspectionPivot;
            workbench.cameraRestPose = restPose;
            workbench.cameraZoomPose = zoomPose;
            workbench.vfxLibrary = vfxLibrary;

            // 5-E) 뒷벽: 격자형 트로피 진열 선반
            var showcaseGo = new GameObject("TrophyShowcaseWall");
            showcaseGo.transform.SetParent(bunkerGo.transform, false);
            showcaseGo.transform.localPosition = new Vector3(0f, 0f, 4.2f);
            PlaceProto("table_medium_long", showcaseGo.transform, new Vector3(0f, 0f, 0f), 4.2f, matPrototype);
            PlaceSpace("cargodepot_C", showcaseGo.transform, new Vector3(-1.2f, 0f, 0.15f), 2.1f, matSpaceBase);
            PlaceSpace("cargodepot_C", showcaseGo.transform, new Vector3(1.2f, 0f, 0.15f), 2.1f, matSpaceBase);

            var detSlot = new GameObject("DetectorTrophyAnchor").transform;
            detSlot.SetParent(showcaseGo.transform, false);
            detSlot.localPosition = new Vector3(-1.2f, 1.05f, -0.25f);
            var detLedGo = PlaceProto("Primitive_Beam", showcaseGo.transform, new Vector3(-1.2f, 2.38f, -0.28f), 0.72f, matLedOff);
            var detLed = detLedGo != null ? detLedGo.GetComponentInChildren<MeshRenderer>() : null;

            var exoSlot = new GameObject("ExosuitTrophyAnchor").transform;
            exoSlot.SetParent(showcaseGo.transform, false);
            exoSlot.localPosition = new Vector3(1.2f, 1.05f, -0.25f);
            var exoLedGo = PlaceProto("Primitive_Beam", showcaseGo.transform, new Vector3(1.2f, 2.38f, -0.28f), 0.72f, matLedOff);
            var exoLed = exoLedGo != null ? exoLedGo.GetComponentInChildren<MeshRenderer>() : null;

            var trophyWall = showcaseGo.AddComponent<TrophyShowcaseWall>();
            trophyWall.config = config;
            trophyWall.detectorTrophyAnchor = detSlot;
            trophyWall.detectorLedRenderer = detLed;
            trophyWall.exosuitTrophyAnchor = exoSlot;
            trophyWall.exosuitLedRenderer = exoLed;

            // 5-F) 중앙: 홀로그램 조립대 (landingpad_small.fbx + 시안 포인트)
            var padRoot = CreateInteractableRoot("HologramAssemblyPad", bunkerGo.transform,
                new Vector3(0f, 0.22f, 0f), new Vector3(2.3f, 0.5f, 2.3f),
                "hologram_assembly_pad", BunkerInteractionType.HologramAssemblyPad, "[E] 중앙 홀로그램 조립대 (복원 부품 장착)");
            PlaceSpace("landingpad_small", padRoot.transform, new Vector3(0f, -0.22f, 0f), 2.5f, matSpaceBase);
            PlaceSpace("lights", padRoot.transform, new Vector3(1.05f, -0.10f, 0f), 0.45f, matAccentCyan);
            PlaceSpace("lights", padRoot.transform, new Vector3(-1.05f, -0.10f, 0f), 0.45f, matAccentCyan);

            var holoAnchor = new GameObject("HologramAnchor").transform;
            holoAnchor.SetParent(bunkerGo.transform, false);
            holoAnchor.localPosition = new Vector3(0f, 0.36f, 0f);

            var assemblyPad = padRoot.AddComponent<HologramAssemblyPad>();
            assemblyPad.config = config;
            assemblyPad.eventBus = eventBus;
            assemblyPad.economyRoot = economyRoot;
            assemblyPad.trophyWall = trophyWall;
            assemblyPad.hologramAnchor = holoAnchor;
            assemblyPad.vfxLibrary = vfxLibrary;

            var bunkerSpawn = new GameObject("BunkerSpawnPoint").transform;
            bunkerSpawn.SetParent(bunkerGo.transform, false);
            bunkerSpawn.localPosition = new Vector3(0f, 0.05f, 2.45f);
            bunkerSpawn.localRotation = Quaternion.Euler(0f, 180f, 0f);

            // 6) 외부 화산 월드 (밝은 황토 흙 #B88A5A vs 차콜 현무암 바위 #22252A + KayKit 외부 기지)
            var exteriorGo = new GameObject("ExteriorWorld");
            var soilFloor = GameObject.CreatePrimitive(PrimitiveType.Cube);
            soilFloor.name = "ExteriorSoilGround";
            soilFloor.transform.SetParent(exteriorGo.transform, false);
            soilFloor.transform.localPosition = new Vector3(0f, -0.25f, -20f);
            soilFloor.transform.localScale = new Vector3(100f, 0.5f, 105f);
            soilFloor.GetComponent<MeshRenderer>().sharedMaterial = matSoil;

            var hatchGo = new GameObject("DroneHatchPad");
            hatchGo.transform.SetParent(exteriorGo.transform, false);
            hatchGo.transform.localPosition = Vector3.zero;
            PlaceSpace("landingpad_large", hatchGo.transform, new Vector3(0f, -0.02f, 0f), 3.4f, matSpaceBase);
            PlaceSpace("lights", hatchGo.transform, new Vector3(1.55f, 0.02f, -1.55f), 0.55f, matAccentCyan);
            PlaceSpace("lights", hatchGo.transform, new Vector3(-1.55f, 0.02f, -1.55f), 0.55f, matAccentCyan);

            BuildKayKitExteriorWorld(exteriorGo.transform, matSpaceBase, matCharcoalRock, matAccentOrange, matAccentCyan, matMagmaGlow, matSmoke);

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
            tileGrid.vfxLibrary = vfxLibrary;

            var discoveryGo = new GameObject("SubsurfacePartDiscovery");
            discoveryGo.transform.SetParent(exteriorGo.transform, false);
            var discovery = discoveryGo.AddComponent<SubsurfacePartDiscovery>();
            discovery.config = config;
            discovery.eventBus = eventBus;
            discovery.tileGrid = tileGrid;
            discovery.hatchCenter = hatchGo.transform;

            // 7) BunkerPlayer (1인칭)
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
            AttachPostProcessCameraData(bunkerCam);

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

            // 8) MiningDrone (KayKit 바디 + 오른팔 망치 + 왼팔 집게 + 오렌지/시안 포인트)
            var droneGo = new GameObject("MiningDrone");
            droneGo.transform.position = droneSpawn.position;
            droneGo.transform.rotation = droneSpawn.rotation;
            var droneCC = droneGo.AddComponent<CharacterController>();
            droneCC.height = 0.9f;
            droneCC.radius = 0.28f;
            droneCC.stepOffset = 0.28f;
            droneCC.center = new Vector3(0f, 0.46f, 0f);

            // 드론 하부 본체 (1인칭 카메라 시야를 가리지 않고 그림자/외형을 제공)
            PlaceSpace("lander_B", droneGo.transform, new Vector3(0f, 0.05f, -0.05f), 0.72f, matSpaceBase);
            PlaceSpace("lights", droneGo.transform, new Vector3(0f, 0.36f, -0.25f), 0.22f, matAccentCyan);

            var dronePivot = new GameObject("DroneCameraPivot").transform;
            dronePivot.SetParent(droneGo.transform, false);
            dronePivot.localPosition = new Vector3(0f, 0.8f, 0f);

            var droneCamGo = new GameObject("DroneCamera");
            droneCamGo.transform.SetParent(dronePivot, false);
            var droneCam = droneCamGo.AddComponent<Camera>();
            droneCam.nearClipPlane = 0.05f;
            droneCam.farClipPlane = 160f;
            droneCam.enabled = false;
            AttachPostProcessCameraData(droneCam);

            var armPivot = BuildKayKitHammerViewmodel(dronePivot, matDarkMetal, matSpaceBase, matAccentOrange, matAccentCyan);
            var clawPivot = BuildKayKitClawViewmodel(dronePivot, matDarkMetal, matSpaceBase, matAccentOrange, matAccentCyan, out Transform pincherA, out Transform pincherB);

            var miningTool = droneGo.AddComponent<MiningToolController>();
            miningTool.config = config;
            miningTool.eventBus = eventBus;
            miningTool.aimCamera = droneCam;
            miningTool.toolArmPivot = armPivot;
            miningTool.tileGrid = tileGrid;
            miningTool.partDiscovery = discovery;
            miningTool.gaugeSystem = gaugeSystem;
            miningTool.vfxLibrary = vfxLibrary;

            var clawCtrl = droneGo.AddComponent<ClawExtractionController>();
            clawCtrl.config = config;
            clawCtrl.eventBus = eventBus;
            clawCtrl.economyRoot = economyRoot;
            clawCtrl.partDiscovery = discovery;
            clawCtrl.leftClawPivot = clawPivot;
            clawCtrl.leftPincherA = pincherA;
            clawCtrl.leftPincherB = pincherB;
            clawCtrl.vfxLibrary = vfxLibrary;

            var detectorSys = droneGo.AddComponent<DetectorSystem>();
            detectorSys.config = config;
            detectorSys.eventBus = eventBus;
            detectorSys.stateManager = stateManager;
            detectorSys.partDiscovery = discovery;
            detectorSys.vfxLibrary = vfxLibrary;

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

            // 9) 한글 FPV HUD Canvas
            BuildHudCanvas(uiFont, eventBus, stateManager, economyRoot, bunkerCtrl, detectorSys, workbench, droneGo.transform);

            EditorSceneManager.MarkSceneDirty(scene);
            EditorSceneManager.SaveScene(scene, ScenePath);

            EditorBuildSettings.scenes = new[]
            {
                new EditorBuildSettingsScene(ScenePath, true)
            };

            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();

            Debug.Log("[VolcanoGame] KayKit 에셋 + URP SSAO + Global Volume 씬 빌드 완료: " + ScenePath);
        }

        private static void BuildKayKitBunkerShell(Transform bunker, Material protoMat, Material spaceMat, Material darkMat, Material cyanMat, Material orangeMat)
        {
            // 투명 물리 충돌 바닥·벽 (플레이어가 절대 빠지지 않음)
            CreateInvisibleBoxCollider("Col_Floor", bunker, new Vector3(0f, -0.25f, 0f), new Vector3(10.6f, 0.5f, 10.6f));
            CreateInvisibleBoxCollider("Col_WallF", bunker, new Vector3(0f, 2.3f, -5.0f), new Vector3(10.4f, 4.6f, 0.4f));
            CreateInvisibleBoxCollider("Col_WallB", bunker, new Vector3(0f, 2.3f, 5.0f), new Vector3(10.4f, 4.6f, 0.4f));
            CreateInvisibleBoxCollider("Col_WallL", bunker, new Vector3(-5.0f, 2.3f, 0f), new Vector3(0.4f, 4.6f, 10.4f));
            CreateInvisibleBoxCollider("Col_WallR", bunker, new Vector3(5.0f, 2.3f, 0f), new Vector3(0.4f, 4.6f, 10.4f));

            // KayKit 바닥 타일 (5×5 모듈러 배치)
            for (int x = -2; x <= 2; x++)
            {
                for (int z = -2; z <= 2; z++)
                {
                    PlaceProto("Floor", bunker, new Vector3(x * 2.0f, 0f, z * 2.0f), 2.04f, protoMat);
                }
            }

            // KayKit 벽면·출입구 모듈
            for (int i = -2; i <= 2; i++)
            {
                string frontModel = (i == 0) ? "Wall_Doorway" : "Wall_Decorated";
                PlaceProto(frontModel, bunker, new Vector3(i * 2.0f, 0f, -4.85f), 2.05f, protoMat, new Vector3(0f, 0f, 0f));
                PlaceProto(frontModel, bunker, new Vector3(i * 2.0f, 2.0f, -4.85f), 2.05f, protoMat, new Vector3(0f, 0f, 0f));
                if (i == 0)
                {
                    PlaceProto("Door_A_Decorated", bunker, new Vector3(0f, 0f, -4.85f), 2.05f, spaceMat);
                }

                PlaceProto("Wall_Decorated", bunker, new Vector3(i * 2.0f, 0f, 4.85f), 2.05f, protoMat, new Vector3(0f, 180f, 0f));
                PlaceProto("Wall", bunker, new Vector3(i * 2.0f, 2.0f, 4.85f), 2.05f, protoMat, new Vector3(0f, 180f, 0f));

                PlaceProto("Wall_Decorated", bunker, new Vector3(-4.85f, 0f, i * 2.0f), 2.05f, protoMat, new Vector3(0f, 90f, 0f));
                PlaceProto("Wall", bunker, new Vector3(-4.85f, 2.0f, i * 2.0f), 2.05f, protoMat, new Vector3(0f, 90f, 0f));

                PlaceProto("Wall_Decorated", bunker, new Vector3(4.85f, 0f, i * 2.0f), 2.05f, protoMat, new Vector3(0f, -90f, 0f));
                PlaceProto("Wall", bunker, new Vector3(4.85f, 2.0f, i * 2.0f), 2.05f, protoMat, new Vector3(0f, -90f, 0f));
            }

            // 모서리/벽면 기둥 (Pillar_A)
            float[] pz = { -4.6f, -1.6f, 1.6f, 4.6f };
            for (int i = 0; i < pz.Length; i++)
            {
                PlaceProto("Pillar_A", bunker, new Vector3(-4.65f, 0f, pz[i]), 4.2f, darkMat);
                PlaceProto("Pillar_A", bunker, new Vector3(4.65f, 0f, pz[i]), 4.2f, darkMat);
            }

            // 상단 파이프/덕트 (tunnel_straight_A) & 천장 모듈 & 조명
            PlaceSpace("tunnel_straight_A", bunker, new Vector3(-4.2f, 3.65f, 0f), 2.4f, spaceMat, new Vector3(0f, 90f, 0f));
            PlaceSpace("tunnel_straight_A", bunker, new Vector3(4.2f, 3.65f, 0f), 2.4f, spaceMat, new Vector3(0f, 90f, 0f));
            PlaceSpace("roofmodule_base", bunker, new Vector3(0f, 4.25f, 0f), 10.6f, darkMat);

            for (int i = -1; i <= 1; i++)
            {
                PlaceProto("Primitive_Beam", bunker, new Vector3(i * 2.6f, 4.10f, 0f), 4.6f, cyanMat, new Vector3(0f, 90f, 0f));
            }
            PlaceSpace("lights", bunker, new Vector3(0f, 3.2f, -4.3f), 0.7f, orangeMat);
        }

        private static void BuildKayKitExteriorWorld(
            Transform parent, Material spaceMat, Material rockMat, Material orangeMat, Material cyanMat, Material magmaMat, Material smokeMat)
        {
            var backdrop = new GameObject("KayKitExteriorWorld").transform;
            backdrop.SetParent(parent, false);

            // 해치 뒤쪽 KayKit 외부 우주 기지 모듈
            PlaceSpace("basemodule_garage", backdrop, new Vector3(0f, 0f, 6.2f), 8.2f, spaceMat, new Vector3(0f, 180f, 0f));
            PlaceSpace("basemodule_A", backdrop, new Vector3(-7.6f, 0f, 5.8f), 6.2f, spaceMat);
            PlaceSpace("basemodule_B", backdrop, new Vector3(7.6f, 0f, 5.8f), 6.2f, spaceMat);
            PlaceSpace("roofmodule_solarpanels", backdrop, new Vector3(-7.6f, 3.6f, 5.8f), 4.2f, spaceMat);
            PlaceSpace("windturbine_tall", backdrop, new Vector3(11.0f, 0f, 6.5f), 11.5f, spaceMat);
            PlaceSpace("structure_tall", backdrop, new Vector3(-11.2f, 0f, 3.8f), 7.8f, spaceMat);

            // 정면 원경 화산 칼데라 지형 (KayKit terrain_tall + mining + magma 발광)
            PlaceSpace("terrain_tall", backdrop, new Vector3(0f, 0f, -52f), 34f, rockMat);
            PlaceSpace("terrain_tall_curved", backdrop, new Vector3(-18f, 0f, -48f), 26f, rockMat, new Vector3(0f, 30f, 0f));
            PlaceSpace("terrain_tall_curved", backdrop, new Vector3(18f, 0f, -48f), 26f, rockMat, new Vector3(0f, -30f, 0f));
            PlaceSpace("terrain_mining", backdrop, new Vector3(0f, 9.5f, -52f), 16f, magmaMat);

            // 좌우 외곽 암벽 능선 & 장식 바위 (차콜 현무암 #22252A)
            string[] rockModels = { "rock_A", "rock_B", "rocks_A", "rocks_B" };
            var rng = new System.Random(2026);
            for (int side = -1; side <= 1; side += 2)
            {
                for (int i = 0; i < 16; i++)
                {
                    float z = 3f - i * 3.1f;
                    float x = side * (9.2f + (float)rng.NextDouble() * 5.2f);
                    float size = 2.6f + (float)rng.NextDouble() * 4.4f;
                    string terrainModel = (i % 3 == 0) ? "terrain_tall" : "terrain_low";
                    PlaceSpace(terrainModel, backdrop, new Vector3(x, 0f, z), size, rockMat, new Vector3(0f, (float)rng.NextDouble() * 360f, 0f));

                    string rockName = rockModels[rng.Next(rockModels.Length)];
                    PlaceSpace(rockName, backdrop, new Vector3(x - side * 1.6f, 0f, z + 0.8f), 1.4f + (float)rng.NextDouble() * 1.6f, rockMat, new Vector3(0f, (float)rng.NextDouble() * 360f, 0f));
                }
            }

            // 원경 드릴·타워 랜드마크 (오렌지/시안 포인트)
            PlaceSpace("drill_structure", backdrop, new Vector3(6.2f, 0f, -24f), 8.2f, spaceMat, new Vector3(0f, -25f, 0f));
            PlaceSpace("structure_low", backdrop, new Vector3(-6.8f, 0f, -29f), 5.6f, spaceMat, new Vector3(0f, 20f, 0f));
            PlaceSpace("lights", backdrop, new Vector3(5.6f, 6.2f, -23.5f), 0.9f, orangeMat);
            PlaceSpace("lights", backdrop, new Vector3(-6.2f, 3.8f, -28.5f), 0.9f, cyanMat);

            // 화산 연기 실루엣 (KayKit rock_B 확대 소프트 톤)
            for (int i = 0; i < 3; i++)
            {
                PlaceSpace("rock_B", backdrop, new Vector3(i * 2.2f, 18f + i * 5.5f, -53f), 8f + i * 3f, smokeMat, new Vector3(0f, i * 65f, 0f));
            }
        }

        private static Transform BuildKayKitHammerViewmodel(Transform dronePivot, Material darkMat, Material spaceMat, Material orangeMat, Material cyanMat)
        {
            var pivot = new GameObject("ToolArmPivot").transform;
            pivot.SetParent(dronePivot, false);
            pivot.localPosition = new Vector3(0.32f, -0.27f, 0.48f);

            // KayKit 파츠 조합 망치 (둥근 실린더 피스톤 + 배럴 해머 헤드 + 오렌지/시안 포인트)
            PlaceProto("Primitive_Beam", pivot, new Vector3(0f, -0.02f, 0.14f), 0.34f, darkMat, new Vector3(90f, 0f, 0f));
            PlaceProto("Can_A", pivot, new Vector3(0f, 0f, 0.24f), 0.13f, cyanMat, new Vector3(90f, 0f, 0f));
            PlaceProto("Barrel_B", pivot, new Vector3(0f, 0f, 0.40f), 0.22f, spaceMat, new Vector3(0f, 0f, 90f));
            PlaceProto("Can_B", pivot, new Vector3(0f, -0.02f, 0.40f), 0.18f, orangeMat, new Vector3(0f, 0f, 90f));
            return pivot;
        }

        private static Transform BuildKayKitClawViewmodel(Transform dronePivot, Material darkMat, Material spaceMat, Material orangeMat, Material cyanMat, out Transform pincherA, out Transform pincherB)
        {
            var pivot = new GameObject("LeftClawPivot").transform;
            pivot.SetParent(dronePivot, false);
            pivot.localPosition = new Vector3(-0.34f, -0.27f, 0.46f);

            PlaceProto("Primitive_Beam", pivot, new Vector3(0f, -0.02f, 0.12f), 0.30f, darkMat, new Vector3(90f, 0f, 0f));
            PlaceProto("Can_B", pivot, new Vector3(0f, 0f, 0.28f), 0.14f, orangeMat, new Vector3(0f, 0f, 90f));
            PlaceSpace("lights", pivot, new Vector3(0f, 0.06f, 0.28f), 0.09f, cyanMat);

            pincherA = new GameObject("PincherA").transform;
            pincherA.SetParent(pivot, false);
            pincherA.localPosition = new Vector3(-0.06f, 0f, 0.33f);
            PlaceProto("Primitive_Slope_Half", pincherA, new Vector3(-0.02f, 0f, 0.08f), 0.15f, spaceMat, new Vector3(0f, -90f, 0f));

            pincherB = new GameObject("PincherB").transform;
            pincherB.SetParent(pivot, false);
            pincherB.localPosition = new Vector3(0.06f, 0f, 0.33f);
            PlaceProto("Primitive_Slope_Half", pincherB, new Vector3(0.02f, 0f, 0.08f), 0.15f, spaceMat, new Vector3(0f, 90f, 0f));
            return pivot;
        }

        private static GameObject PlaceSpace(string modelName, Transform parent, Vector3 localPos, float size, Material mat, Vector3 localEuler = default)
        {
            return PlaceKayKitModel($"{SpaceBaseDir}/{modelName}.fbx", parent, localPos, size, mat, localEuler);
        }

        private static GameObject PlaceProto(string modelName, Transform parent, Vector3 localPos, float size, Material mat, Vector3 localEuler = default)
        {
            return PlaceKayKitModel($"{PrototypeDir}/{modelName}.fbx", parent, localPos, size, mat, localEuler);
        }

        private static GameObject PlaceKayKitModel(string assetPath, Transform parent, Vector3 localPos, float targetMaxSize, Material overrideMat, Vector3 localEuler)
        {
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(assetPath);
            if (prefab == null)
            {
                Debug.LogWarning($"[SceneBootstrapTool] KayKit 모델 없음: {assetPath}");
                return null;
            }
            var go = KayKitVisualCatalog.InstantiateNormalized(prefab, parent, localPos, targetMaxSize, overrideMat, true, false);
            if (go != null)
            {
                go.transform.localRotation = Quaternion.Euler(localEuler);
            }
            return go;
        }

        private static GameObject CreateInteractableRoot(
            string name, Transform parent, Vector3 localPos, Vector3 colliderSize,
            string targetId, BunkerInteractionType type, string prompt)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            var col = go.AddComponent<BoxCollider>();
            col.size = colliderSize;
            var inter = go.AddComponent<BunkerInteractable>();
            inter.targetId = targetId;
            inter.interactionType = type;
            inter.promptText = prompt;
            return go;
        }

        private static void CreateInvisibleBoxCollider(string name, Transform parent, Vector3 localPos, Vector3 size)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            var col = go.AddComponent<BoxCollider>();
            col.size = size;
        }

        private static void EnsureUrpPipelineAsset()
        {
            var rendererData = AssetDatabase.LoadAssetAtPath<UniversalRendererData>(UrpRendererPath);
            if (rendererData == null)
            {
                rendererData = ScriptableObject.CreateInstance<UniversalRendererData>();
                AssetDatabase.CreateAsset(rendererData, UrpRendererPath);
            }

            // PostProcessData 바인딩 (Bloom / ACES Tonemapping 정상 구동 필수)
            var ppData = AssetDatabase.LoadAssetAtPath<PostProcessData>(
                "Packages/com.unity.render-pipelines.universal/Runtime/Data/PostProcessData.asset");
            if (ppData != null)
            {
                var rso = new SerializedObject(rendererData);
                var ppProp = rso.FindProperty("m_PostProcessData");
                if (ppProp != null && ppProp.objectReferenceValue == null)
                {
                    ppProp.objectReferenceValue = ppData;
                    rso.ApplyModifiedPropertiesWithoutUndo();
                }
            }

            // URP 14 Screen Space Ambient Occlusion (SSAO) 활성화
            EnsureSsaoFeature(rendererData);

            EditorUtility.SetDirty(rendererData);

            var urpAsset = AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(UrpAssetPath);
            if (urpAsset == null)
            {
                urpAsset = UniversalRenderPipelineAsset.Create(rendererData);
                AssetDatabase.CreateAsset(urpAsset, UrpAssetPath);
            }

            if (urpAsset != null)
            {
                urpAsset.supportsHDR = true; // Bloom threshold 0.9 & ACES Tonemapping 필수
                urpAsset.shadowDistance = 48f;
                var urpSo = new SerializedObject(urpAsset);
                var shadowResProp = urpSo.FindProperty("m_MainLightShadowmapResolution");
                if (shadowResProp != null)
                {
                    shadowResProp.intValue = 2048;
                    urpSo.ApplyModifiedPropertiesWithoutUndo();
                }
                EditorUtility.SetDirty(urpAsset);
                GraphicsSettings.defaultRenderPipeline = urpAsset;

                int prevQuality = QualitySettings.GetQualityLevel();
                string[] qualityNames = QualitySettings.names;
                for (int i = 0; i < qualityNames.Length; i++)
                {
                    QualitySettings.SetQualityLevel(i, false);
                    QualitySettings.renderPipeline = urpAsset;
                }
                if (qualityNames.Length > 0) QualitySettings.SetQualityLevel(prevQuality, false);
            }

            AssetDatabase.SaveAssets();
        }

        private static void EnsureSsaoFeature(UniversalRendererData rendererData)
        {
            if (rendererData == null) return;
            try
            {
                var ssaoType = typeof(UniversalRenderPipelineAsset).Assembly
                    .GetTypes()
                    .FirstOrDefault(t => t.Name == "ScreenSpaceAmbientOcclusion");
                if (ssaoType == null)
                {
                    Debug.LogWarning("[SceneBootstrapTool] ScreenSpaceAmbientOcclusion 타입을 찾지 못했습니다.");
                    return;
                }

                ScriptableRendererFeature existing = rendererData.rendererFeatures
                    .FirstOrDefault(f => f != null && f.GetType() == ssaoType);

                if (existing == null)
                {
                    var feature = (ScriptableRendererFeature)ScriptableObject.CreateInstance(ssaoType);
                    feature.name = "ScreenSpaceAmbientOcclusion";
                    feature.SetActive(true);
                    AssetDatabase.AddObjectToAsset(feature, rendererData);

                    var so = new SerializedObject(rendererData);
                    var featuresProp = so.FindProperty("m_RendererFeatures");
                    var mapProp = so.FindProperty("m_RendererFeatureMap");
                    if (featuresProp != null)
                    {
                        int idx = featuresProp.arraySize;
                        featuresProp.InsertArrayElementAtIndex(idx);
                        featuresProp.GetArrayElementAtIndex(idx).objectReferenceValue = feature;
                    }
                    if (mapProp != null)
                    {
                        int idx = mapProp.arraySize;
                        mapProp.InsertArrayElementAtIndex(idx);
                        mapProp.GetArrayElementAtIndex(idx).longValue = 0;
                    }
                    so.ApplyModifiedPropertiesWithoutUndo();
                    AssetDatabase.SaveAssets();
                    existing = feature;
                }
                else
                {
                    existing.SetActive(true);
                }

                // 내부 리소스 리로드 & OnValidate 호출로 맵 동기화 (리플렉션으로 internal 접근 안전 처리)
                var reloaderType = typeof(Volume).Assembly.GetType("UnityEngine.Rendering.ResourceReloader")
                                ?? AppDomain.CurrentDomain.GetAssemblies()
                                    .Select(a => a.GetType("UnityEngine.Rendering.ResourceReloader"))
                                    .FirstOrDefault(t => t != null);
                reloaderType?.GetMethod("TryReloadAllNullIn", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic)
                    ?.Invoke(null, new object[] { existing, "Packages/com.unity.render-pipelines.universal" });
                typeof(ScriptableRendererData).GetMethod("OnValidate", BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public)
                    ?.Invoke(rendererData, null);
                EditorUtility.SetDirty(rendererData);
            }
            catch (Exception ex)
            {
                Debug.LogWarning($"[SceneBootstrapTool] SSAO 자동 구성 중 경고 (계속 진행): {ex.Message}");
            }
        }

        private static VolumeProfile EnsureGlobalVolumeProfile()
        {
            var profile = AssetDatabase.LoadAssetAtPath<VolumeProfile>(VolumeProfilePath);
            if (profile == null)
            {
                profile = ScriptableObject.CreateInstance<VolumeProfile>();
                AssetDatabase.CreateAsset(profile, VolumeProfilePath);
            }

            if (!profile.TryGet<Bloom>(out var bloom))
            {
                bloom = profile.Add<Bloom>(true);
                AssetDatabase.AddObjectToAsset(bloom, profile);
            }
            bloom.active = true;
            bloom.threshold.Override(0.9f);
            bloom.intensity.Override(1.0f);

            if (!profile.TryGet<Tonemapping>(out var tonemapping))
            {
                tonemapping = profile.Add<Tonemapping>(true);
                AssetDatabase.AddObjectToAsset(tonemapping, profile);
            }
            tonemapping.active = true;
            tonemapping.mode.Override(TonemappingMode.ACES);

            if (!profile.TryGet<ColorAdjustments>(out var colorAdj))
            {
                colorAdj = profile.Add<ColorAdjustments>(true);
                AssetDatabase.AddObjectToAsset(colorAdj, profile);
            }
            colorAdj.active = true;
            colorAdj.saturation.Override(15f);
            colorAdj.contrast.Override(10f);

            EditorUtility.SetDirty(profile);
            AssetDatabase.SaveAssets();
            return profile;
        }

        private static void AttachPostProcessCameraData(Camera cam)
        {
            if (cam == null) return;
            var data = cam.GetComponent<UniversalAdditionalCameraData>() ?? cam.gameObject.AddComponent<UniversalAdditionalCameraData>();
            data.renderPostProcessing = true;
            data.antialiasing = AntialiasingMode.FastApproximateAntialiasing;
        }

        private static VolcanoGameConfigSO CreateOrLoadConfigAsset(
            Material spaceMat, Material protoMat, Material charcoalMat, Material orangeMat, Material cyanMat, Material holoMat)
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

            // KayKit Visual Catalog 바인딩
            config.kayKitVisuals = new KayKitVisualCatalog
            {
                rockPrefabs = LoadModels(SpaceBaseDir, "rock_A", "rock_B", "rocks_A", "rocks_B"),
                oreDropPrefabs = new[]
                {
                    AssetDatabase.LoadAssetAtPath<GameObject>($"{SpaceBaseDir}/rock_A.fbx"),
                    AssetDatabase.LoadAssetAtPath<GameObject>($"{PrototypeDir}/Can_A.fbx"),
                    AssetDatabase.LoadAssetAtPath<GameObject>($"{PrototypeDir}/Box_A.fbx"),
                    AssetDatabase.LoadAssetAtPath<GameObject>($"{PrototypeDir}/Barrel_C.fbx")
                },
                detectorPartPrefabs = LoadModels(SpaceBaseDir, "lander_base", "solarpanel", "containers_A"),
                exosuitPartPrefabs = LoadModels(SpaceBaseDir, "containers_B", "cargo_B_packed", "cargodepot_A", "cargo_A_packed", "drill_structure"),
                detectorTrophyPrefab = AssetDatabase.LoadAssetAtPath<GameObject>($"{SpaceBaseDir}/lander_B.fbx"),
                exosuitTrophyPrefab = AssetDatabase.LoadAssetAtPath<GameObject>($"{SpaceBaseDir}/lander_A.fbx"),
                spaceBaseMaterial = spaceMat,
                prototypeMaterial = protoMat,
                charcoalRockMaterial = charcoalMat,
                accentOrangeMaterial = orangeMat,
                accentCyanMaterial = cyanMat,
                hologramCyanMaterial = holoMat
            };

            config.LoadAll();
            EditorUtility.SetDirty(config);
            return config;
        }

        private static GameObject[] LoadModels(string dir, params string[] names)
        {
            return names.Select(n => AssetDatabase.LoadAssetAtPath<GameObject>($"{dir}/{n}.fbx")).Where(g => g != null).ToArray();
        }

        private static TextAsset LoadJson(string fileName) => AssetDatabase.LoadAssetAtPath<TextAsset>($"{JsonDir}/{fileName}");

        private static Material GetOrCreateMaterial(string name, Color color, Shader shader, float smoothness, float metallic)
        {
            string path = $"{MatDir}/{name}.mat";
            var mat = AssetDatabase.LoadAssetAtPath<Material>(path) ?? CreateMatAsset(path, shader);
            mat.color = color;
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", smoothness);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", metallic);
            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static Material GetOrCreateTexturedMaterial(string name, Color tint, Texture2D tex, Shader shader, float smoothness, float metallic)
        {
            var mat = GetOrCreateMaterial(name, tint, shader, smoothness, metallic);
            if (tex != null)
            {
                mat.mainTexture = tex;
                if (mat.HasProperty("_BaseMap")) mat.SetTexture("_BaseMap", tex);
                EditorUtility.SetDirty(mat);
            }
            return mat;
        }

        private static Material GetOrCreateEmissiveMaterial(string name, Color color, Shader shader, float intensity)
        {
            var mat = GetOrCreateMaterial(name, color, shader, 0.5f, 0.2f);
            mat.EnableKeyword("_EMISSION");
            if (mat.HasProperty("_EmissionColor")) mat.SetColor("_EmissionColor", color * intensity);
            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static Material GetOrCreateTransparentMaterial(string name, Color color, Shader unlitShader)
        {
            string path = $"{MatDir}/{name}.mat";
            var mat = AssetDatabase.LoadAssetAtPath<Material>(path) ?? CreateMatAsset(path, unlitShader);
            mat.color = color;
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            if (mat.HasProperty("_Surface")) mat.SetFloat("_Surface", 1f);
            if (mat.HasProperty("_SrcBlend")) mat.SetInt("_SrcBlend", (int)BlendMode.SrcAlpha);
            if (mat.HasProperty("_DstBlend")) mat.SetInt("_DstBlend", (int)BlendMode.OneMinusSrcAlpha);
            if (mat.HasProperty("_ZWrite")) mat.SetInt("_ZWrite", 0);
            mat.renderQueue = 3000;
            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static Material CreateMatAsset(string path, Shader shader)
        {
            var mat = new Material(shader);
            AssetDatabase.CreateAsset(mat, path);
            return mat;
        }

        private static Color Hex(string hex) => ColorUtility.TryParseHtmlString(hex, out Color c) ? c : Color.magenta;

        private static void BuildHudCanvas(
            Font font, GameEventBus eventBus, GameStateManager stateManager, GameEconomyRoot economyRoot,
            BunkerFirstPersonController bunkerCtrl, DetectorSystem detectorSys, PartRestorationWorkbench workbench, Transform droneTransform)
        {
            var esGo = new GameObject("EventSystem");
            esGo.AddComponent<EventSystem>();
            esGo.AddComponent<StandaloneInputModule>();

            var canvasGo = new GameObject("HUDCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
            canvasGo.GetComponent<Canvas>().renderMode = RenderMode.ScreenSpaceOverlay;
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
                new Vector2(0f, 1f), new Vector2(0f, 1f), new Vector2(18f, -14f), new Vector2(420f, 24f), "BUNKER-01  ●  INTERIOR");
            hud.stateBadgeText.color = Hex("#00F0FF");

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
            hud.promptText.color = Hex("#00F0FF");
            hud.noticeText = CreateText("NoticeBanner", canvasGo.transform, font, 17, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 1f), new Vector2(0.5f, 1f), new Vector2(0f, -92f), new Vector2(960f, 34f), "");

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

            var dronePanel = new GameObject("DronePanel", typeof(RectTransform));
            dronePanel.transform.SetParent(canvasGo.transform, false);
            var dpRt = dronePanel.GetComponent<RectTransform>();
            dpRt.anchorMin = Vector2.zero; dpRt.anchorMax = Vector2.one;
            dpRt.offsetMin = Vector2.zero; dpRt.offsetMax = Vector2.zero;
            hud.dronePanel = dronePanel;

            var compassBox = CreatePanel("CompassBox", dronePanel.transform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(-280f, -50f), new Vector2(280f, -10f), new Color(0.04f, 0.06f, 0.09f, 0.72f));
            hud.compassText = CreateText("CompassText", compassBox.transform, font, 15, TextAnchor.MiddleCenter,
                Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero, "◄  NW    330    345    [N 000°]    015    030    NE  ►");
            hud.compassText.color = Hex("#FFF4D6");

            var zoneBadge = CreatePanel("ZoneBadge", dronePanel.transform, new Vector2(0.5f, 1f), new Vector2(0.5f, 1f),
                new Vector2(-145f, -80f), new Vector2(145f, -54f), new Color(0.05f, 0.08f, 0.12f, 0.78f));
            hud.fpvZoneBadgeText = CreateText("ZoneBadgeText", zoneBadge.transform, font, 13, TextAnchor.MiddleCenter,
                Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero, "ZONE_1A · 화산재 외곽  (x1.0)");

            var leftCard = CreatePanel("BatteryCard", dronePanel.transform, new Vector2(0f, 0f), new Vector2(0f, 0f),
                new Vector2(18f, 18f), new Vector2(320f, 126f), new Color(0.05f, 0.08f, 0.12f, 0.78f));
            hud.batteryText = CreateText("BatteryText", leftCard.transform, font, 13, TextAnchor.MiddleLeft,
                new Vector2(0f, 1f), new Vector2(0.6f, 1f), new Vector2(0f, -18f), new Vector2(-24f, 20f), "배터리 100 / 100");
            hud.batteryPercentText = CreateText("BatteryPct", leftCard.transform, font, 24, TextAnchor.MiddleRight,
                new Vector2(1f, 1f), new Vector2(1f, 1f), new Vector2(-14f, -22f), new Vector2(110f, 30f), "100%");
            hud.batterySlider = CreateSlider("BatteryBar", leftCard.transform, new Vector2(14f, 52f), new Vector2(274f, 18f),
                Hex("#00F0FF"), out Image batteryFill);
            hud.batteryFillImage = batteryFill;
            CreateText("HeatLabel", leftCard.transform, font, 12, TextAnchor.MiddleLeft,
                new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(14f, 36f), new Vector2(120f, 18f), "열 부하");
            hud.heatStatusText = CreateText("HeatStatus", leftCard.transform, font, 12, TextAnchor.MiddleRight,
                new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-14f, 36f), new Vector2(120f, 18f), "안전");
            hud.heatStatusText.color = new Color(0.28f, 0.92f, 0.56f);
            hud.heatSlider = CreateSlider("HeatBar", leftCard.transform, new Vector2(14f, 14f), new Vector2(274f, 10f), Hex("#FF6600"), out _);
            hud.heatSlider.value = 0f;

            var rightCard = CreatePanel("CargoCard", dronePanel.transform, new Vector2(1f, 0f), new Vector2(1f, 0f),
                new Vector2(-340f, 18f), new Vector2(-18f, 126f), new Color(0.05f, 0.08f, 0.12f, 0.78f));
            hud.cargoText = CreateText("CargoText", rightCard.transform, font, 16, TextAnchor.MiddleRight,
                new Vector2(0f, 1f), new Vector2(1f, 1f), new Vector2(0f, -24f), new Vector2(-28f, 26f), "적재함 0 / 12  |  미복원 파츠 0");
            hud.coolantText = CreateText("CoolantText", rightCard.transform, font, 14, TextAnchor.MiddleLeft,
                new Vector2(0f, 0f), new Vector2(0f, 0f), new Vector2(14f, 52f), new Vector2(180f, 22f), "[C] 냉각제 x0");
            hud.detectorStatusText = CreateText("DetectorStatus", rightCard.transform, font, 13, TextAnchor.MiddleLeft,
                new Vector2(0f, 0f), new Vector2(1f, 0f), new Vector2(0f, 26f), new Vector2(-28f, 22f), "소나 탐지기: 미장착");
            hud.detectorStatusText.color = Hex("#00F0FF");
            hud.zoneText = CreateText("ZoneText", rightCard.transform, font, 12, TextAnchor.MiddleRight,
                new Vector2(1f, 0f), new Vector2(1f, 0f), new Vector2(-14f, 52f), new Vector2(160f, 20f), "ZONE_1A (x1.0)");

            CreateText("DroneControlsHint", dronePanel.transform, font, 13, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0f, 20f), new Vector2(540f, 22f), "WASD 이동 | 좌클릭 채굴 | E 집게 추출 | C 냉각제 | R 귀환");
            dronePanel.SetActive(false);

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
                new Vector2(0.70f, 0.28f), new Vector2(0.86f, 0.78f), Hex("#008BA8"), "자동 복원 (Lv.3 해금)", out Text autoBtnText);
            hud.ultrasonicAutoButtonText = autoBtnText;
            hud.ultrasonicAutoButton.interactable = false;
            hud.exitRestorationButton = CreateButton("ExitRestBtn", restPanel.transform, font,
                new Vector2(0.88f, 0.28f), new Vector2(0.98f, 0.78f), new Color(0.68f, 0.26f, 0.24f), "나가기", out _);
            restPanel.SetActive(false);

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
            listRt.anchorMin = new Vector2(0.03f, 0.04f); listRt.anchorMax = new Vector2(0.97f, 0.88f);
            listRt.offsetMin = Vector2.zero; listRt.offsetMax = Vector2.zero;
            var vlg = listGo.GetComponent<VerticalLayoutGroup>();
            vlg.spacing = 5f; vlg.childControlHeight = false; vlg.childControlWidth = true;
            vlg.childForceExpandWidth = true; vlg.childForceExpandHeight = false;
            hud.upgradeListParent = listGo.transform;

            upgPanel.SetActive(false);
        }

        private static GameObject CreatePanel(string name, Transform parent, Vector2 anchorMin, Vector2 anchorMax, Vector2 offsetMin, Vector2 offsetMax, Color color)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = anchorMin; rt.anchorMax = anchorMax;
            rt.offsetMin = offsetMin; rt.offsetMax = offsetMax;
            go.GetComponent<Image>().color = color;
            return go;
        }

        private static Text CreateText(string name, Transform parent, Font font, int size, TextAnchor align,
            Vector2 anchorMin, Vector2 anchorMax, Vector2 anchoredPos, Vector2 sizeDelta, string content)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = anchorMin; rt.anchorMax = anchorMax;
            rt.pivot = new Vector2(anchorMin.x == anchorMax.x ? anchorMin.x : 0.5f, anchorMin.y == anchorMax.y ? anchorMin.y : 0.5f);
            rt.anchoredPosition = anchoredPos; rt.sizeDelta = sizeDelta;
            var t = go.GetComponent<Text>();
            t.font = font; t.fontSize = size; t.alignment = align; t.color = Color.white; t.text = content; t.raycastTarget = false;
            return t;
        }

        private static Button CreateButton(string name, Transform parent, Font font, Vector2 anchorMin, Vector2 anchorMax, Color bgColor, string label, out Text labelText)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image), typeof(Button));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = anchorMin; rt.anchorMax = anchorMax;
            rt.offsetMin = Vector2.zero; rt.offsetMax = Vector2.zero;
            go.GetComponent<Image>().color = bgColor;

            var txtGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
            txtGo.transform.SetParent(go.transform, false);
            var trt = txtGo.GetComponent<RectTransform>();
            trt.anchorMin = Vector2.zero; trt.anchorMax = Vector2.one;
            trt.offsetMin = Vector2.zero; trt.offsetMax = Vector2.zero;
            labelText = txtGo.GetComponent<Text>();
            labelText.font = font; labelText.fontSize = 14; labelText.alignment = TextAnchor.MiddleCenter;
            labelText.color = Color.white; labelText.text = label;
            return go.GetComponent<Button>();
        }

        private static Slider CreateSlider(string name, Transform parent, Vector2 pos, Vector2 size, Color fillColor, out Image fillImg)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Slider));
            go.transform.SetParent(parent, false);
            var rt = go.GetComponent<RectTransform>();
            rt.anchorMin = rt.anchorMax = new Vector2(0f, 0f); rt.pivot = new Vector2(0f, 0f);
            rt.anchoredPosition = pos; rt.sizeDelta = size;

            var bgGo = new GameObject("Background", typeof(RectTransform), typeof(Image));
            bgGo.transform.SetParent(go.transform, false);
            var bgRt = bgGo.GetComponent<RectTransform>();
            bgRt.anchorMin = Vector2.zero; bgRt.anchorMax = Vector2.one;
            bgRt.offsetMin = Vector2.zero; bgRt.offsetMax = Vector2.zero;
            bgGo.GetComponent<Image>().color = new Color(0.14f, 0.17f, 0.22f, 0.92f);

            var faGo = new GameObject("Fill Area", typeof(RectTransform));
            faGo.transform.SetParent(go.transform, false);
            var faRt = faGo.GetComponent<RectTransform>();
            faRt.anchorMin = Vector2.zero; faRt.anchorMax = Vector2.one;
            faRt.offsetMin = Vector2.zero; faRt.offsetMax = Vector2.zero;

            var fillGo = new GameObject("Fill", typeof(RectTransform), typeof(Image));
            fillGo.transform.SetParent(faGo.transform, false);
            var fRt = fillGo.GetComponent<RectTransform>();
            fRt.anchorMin = Vector2.zero; fRt.anchorMax = Vector2.one;
            fRt.offsetMin = Vector2.zero; fRt.offsetMax = Vector2.zero;
            fillImg = fillGo.GetComponent<Image>(); fillImg.color = fillColor;

            var slider = go.GetComponent<Slider>();
            slider.fillRect = fRt; slider.minValue = 0f; slider.maxValue = 1f; slider.value = 1f; slider.interactable = false;
            return slider;
        }

        private static void EnsureFolder(string assetPath)
        {
            string full = Path.Combine(Directory.GetCurrentDirectory(), assetPath);
            if (!Directory.Exists(full)) Directory.CreateDirectory(full);
        }
    }
}
#endif
