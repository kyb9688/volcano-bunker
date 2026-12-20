using System;

namespace VolcanoBunker.Data
{
    // UnityEngine.JsonUtility 호환 직렬화 DTO (src/Data/Configs/*.json 1:1 매핑).
    // Dictionary는 JsonUtility가 직접 역직렬화하지 않으므로 중첩 객체는 명시 필드로 정의한다.

    // ───────────── upgrades.config.json ─────────────
    [Serializable]
    public class UpgradesConfigDto
    {
        public UpgradeDefinitionDto[] upgrades = Array.Empty<UpgradeDefinitionDto>();
    }

    [Serializable]
    public class UpgradeDefinitionDto
    {
        public string upgradeId;
        public string displayName;
        public string description;
        public string formulaType; // "LinearMultiplier" | "AdditiveStep" | "CycleRate"
        public float baseValue;
        public float baseCycleDurationSec;
        public float factorOrStep;
        public int maxLevel = 1;
        public UpgradeCostDto[] costs = Array.Empty<UpgradeCostDto>();
        public UpgradeMilestoneDto[] milestones = Array.Empty<UpgradeMilestoneDto>();
    }

    [Serializable]
    public class UpgradeCostDto
    {
        public string currency;
        public float baseCost;
        public float growthRate = 1f;
    }

    [Serializable]
    public class UpgradeMilestoneDto
    {
        public int level;
        public string label;
    }

    // ───────────── chisel_harvest.config.json ─────────────
    [Serializable]
    public class ChiselHarvestConfigDto
    {
        public ChiselTargetingDto targeting = new ChiselTargetingDto();
        public ChiselImpactFeelDto impactFeel = new ChiselImpactFeelDto();
        public HammerTimelineConfigDto hammerTimeline = new HammerTimelineConfigDto();
        public ChiselImpactJuiceDto impactJuice = new ChiselImpactJuiceDto();
        public ChiselOrePickupDto orePickup = new ChiselOrePickupDto();
        public ChiselTierEvolutionDto tierEvolution = new ChiselTierEvolutionDto();
    }

    [Serializable]
    public class ChiselTargetingDto
    {
        public float minReachMeters = 0.9f;
        public float maxReachMeters = 2.3f;
        public float horizonAssistPitchMinDeg = -28f;
        public float horizonAssistPitchMaxDeg = 12f;
        public float horizonAssistDownwardOffsetDeg = 22f;
        public float assistSphereRadiusMeters = 0.45f;
        public float assistSweepStepMeters = 0.2f;
        public float tileReachMinMeters = 0.9f;
        public float tileReachMaxMeters = 2.3f;
        public float tileStickyMarginMeters = 0.18f;
    }

    [Serializable]
    public class ChiselImpactFeelDto
    {
        public int crackStages = 4;
        public int chipCountMin = 2;
        public int chipCountMax = 3;
        public int sparkCountPerStrike = 4;
    }

    [Serializable]
    public class HammerTimelineConfigDto
    {
        public float windupBaseSec = 0.13f;
        public float windupMinSec = 0.08f;
        public float windupMaxSec = 0.13f;
        public float strikeSec = 0.06f;
        public float hitstopCrackSec = 0.025f;
        public float hitstopShatterSec = 0.05f;
        public float recoveryMinSec = 0.08f;
        public float inputBufferSec = 0.18f;
        public float reboundShare = 0.32f;
        public float steamVentShare = 0.06f;
        public float reloadShare = 0.6f;
    }

    [Serializable]
    public class ChiselImpactJuiceDto
    {
        public float tileSquashScaleY = 0.93f;
        public float shatterPunchScale = 1.5f;
    }

    [Serializable]
    public class ChiselOrePickupDto
    {
        public float popUpDelaySec = 0.28f;
        public float popUpVelocityYMin = 2.8f;
        public float popUpVelocityYMax = 4.1f;
        public float popUpSpreadRadius = 0.55f;
        public float magnetAccel = 28f;
        public float magnetMaxSpeed = 16f;
        public float collectDistanceMeters = 0.28f;
        public float intakeOffsetMeters = 0.25f;
        public float magnetLateralDampingLambda = 3.5f;
        public float cargoFullAlertCooldownSec = 1.2f;
    }

    [Serializable]
    public class ChiselTierEvolutionDto
    {
        public int tier2UnlockPowerLevel = 4;
        public int tier3UnlockPowerLevel = 7;
        public float tier3SplashRadiusMeters = 1.45f;
        public float tier3SplashDamageRatio = 0.35f;
    }

    // ───────────── drone_rig.config.json ─────────────
    [Serializable]
    public class DroneRigConfigDto
    {
        public int rigStage = 1;
        public float eyeHeightMeters = 0.8f;
        public RigColliderDto collider = new RigColliderDto();
        public DroneMovementDto movement = new DroneMovementDto();
        public DroneCameraDto camera = new DroneCameraDto();
        public float gaugeWarningRatio = 0.2f;
    }

    [Serializable]
    public class RigColliderDto
    {
        public float capsuleHalfHeight = 0.25f;
        public float capsuleRadius = 0.28f;
        public float maxStepHeight = 0.28f;
        public float maxSlopeAngleDeg = 38f;
        public float skinOffset = 0.01f;
        public float snapToGroundDistance = 0.32f;
    }

    [Serializable]
    public class DroneMovementDto
    {
        public float baseMaxSpeed = 5.2f;
        public float accelLambda = 14f;
        public float decelLambda = 18f;
        public float gravity = -19.62f;
    }

    [Serializable]
    public class DroneCameraDto
    {
        public float fovDeg = 72f;
        public float mouseSensitivity = 0.0022f;
        public float minPitchDeg = -76f;
        public float maxPitchDeg = 62f;
        public float verticalDampingLambda = 10f;
        public float maxVerticalSpeedMetersPerSec = 0.85f;
        public float hoverBobFrequencyHz = 1.6f;
        public float hoverBobAmplitudeMeters = 0.008f;
    }

    // ───────────── volcanic_nodes.config.json ─────────────
    [Serializable]
    public class VolcanicNodesConfigDto
    {
        public VolcanicNodeDefDto[] nodes = Array.Empty<VolcanicNodeDefDto>();
    }

    [Serializable]
    public class VolcanicNodeDefDto
    {
        public string nodeTypeId;
        public string displayName;
        public float heightMeters = 0.08f;
        public float radiusMeters = 0.31f;
        public float maxDurability = 40f;
        public int requiredToolTier = 1;
        public bool revealsCivilizationFloor;
        public NodeDropDefDto[] drops = Array.Empty<NodeDropDefDto>();
    }

    [Serializable]
    public class NodeDropDefDto
    {
        public string materialType;
        public int minCount = 1;
        public int maxCount = 2;
        public int unitWeight = 1;
    }

    // ───────────── volcanic_crust_tiles.config.json ─────────────
    [Serializable]
    public class VolcanicCrustTilesConfigDto
    {
        public CrustGridParamsDto grid = new CrustGridParamsDto();
        public CrustTileTypeDto[] tileTypes = Array.Empty<CrustTileTypeDto>();
        public string basicTileTypeId = "crust_tile_basic";
        public string roadTileTypeId = "crust_tile_scrap";
        public CrustZoneDistributionMapDto zoneDistribution = new CrustZoneDistributionMapDto();
        public float specialClusterChance = 0.7f;
        public int seed = 7331;
        public CrustDestructionParamsDto destruction = new CrustDestructionParamsDto();
    }

    [Serializable]
    public class CrustGridParamsDto
    {
        public float tileSizeMeters = 0.55f;
        public float seamGapMeters = 0.006f;
        public float thicknessMinMeters = 0.07f;
        public float thicknessMaxMeters = 0.095f;
        public float thicknessMeanMeters = 0.0825f;
        public float heightJitterMeters = 0.015f;
        public float sinkMeters = 0.03f;
        public float hatchPadClearRadiusMeters = 4.3f;
        public float partClearRadiusMeters = 0.9f;
    }

    [Serializable]
    public class CrustTileTypeDto
    {
        public string nodeTypeId;
        public string surfaceAfter = "CLEARED_SOIL";
        public bool canGrowGrass = true;
        public string cue = "none";
    }

    [Serializable]
    public class CrustZoneDistributionMapDto
    {
        public CrustZoneTileWeightsDto ZONE_1A = new CrustZoneTileWeightsDto();
        public CrustZoneTileWeightsDto ZONE_1B = new CrustZoneTileWeightsDto();
        public CrustZoneTileWeightsDto ZONE_1C = new CrustZoneTileWeightsDto();
    }

    [Serializable]
    public class CrustZoneTileWeightsDto
    {
        public float crust_tile_scrap;
        public float crust_tile_obsidian_vein;
        public float crust_tile_magma_vein;
        public float crust_tile_sulfur_vent;
    }

    [Serializable]
    public class CrustDestructionParamsDto
    {
        public int stageCount = 10;
        public float maxSpreadMeters = 0.056f;
        public float spreadExponent = 1.15f;
        public float maxTiltDeg = 10.5f;
        public float tiltExponent = 1.35f;
        public float glowStartFactor = 0.4f;
        public float glowFullFactor = 0.9f;
        public string glowColor = "#FF4500";
    }

    // ───────────── exterior_zones.config.json ─────────────
    [Serializable]
    public class ExteriorZonesConfigDto
    {
        public GaugeFormulaParamsDto gaugeFormulaParams = new GaugeFormulaParamsDto();
        public ReturnSequenceParamsDto returnSequence = new ReturnSequenceParamsDto();
        public ScannerParamsDto scanner = new ScannerParamsDto();
        public ExteriorZoneDefDto[] zones = Array.Empty<ExteriorZoneDefDto>();
    }

    [Serializable]
    public class GaugeFormulaParamsDto
    {
        public float baseMaxGauge = 100f;
        public float baseDrainPerSec = 2.35f;
        public float actionHeatCostPerStrike = 1.15f;
        public float heatDecayPerSec = 1.8f;
        public float heatToDrainMultiplier = 0.55f;
        public float coolantRestoreRatio = 0.45f;
        public float coolantHeatClearRatio = 0.8f;
        public float warningThresholdRatio = 0.2f;
        public float emergencyCargoLossRatio = 0.35f;
    }

    [Serializable]
    public class ReturnSequenceParamsDto
    {
        public float hatchTriggerRadiusMeters = 1.6f;
        public float normalDeconDurationSec = 1.5f;
        public float emergencyStaticDurationSec = 1.2f;
        public float recoveryReportDurationSec = 2.5f;
        public float hatchRearmDistanceMeters = 3.0f;
    }

    [Serializable]
    public class ScannerParamsDto
    {
        public float baseScanRadiusMeters = 28f;
        public float pulseExpandDurationSec = 1.1f;
        public float pingHighlightDurationSec = 3.5f;
        public float cooldownSec = 2.5f;
    }

    [Serializable]
    public class ExteriorZoneDefDto
    {
        public string zoneId;
        public string displayName;
        public float[] zRangeMeters = new float[2];
        public float halfWidthMeters = 22f;
        public float zoneHeatMultiplier = 1f;
        public float ambientHeatVfxIntensity;
    }

    // ───────────── exosuit_parts.config.json ─────────────
    [Serializable]
    public class ExosuitPartsConfigDto
    {
        public ExosuitPartDefDto[] parts = Array.Empty<ExosuitPartDefDto>();
        public PartShellParamsDto shell = new PartShellParamsDto();
    }

    [Serializable]
    public class ExosuitPartDefDto
    {
        public string partId;
        public string displayName;
        public string spawnZoneId;
        public float[] spawnPosition = new float[3];
        public float shellDurability = 35f;
        public int requiredChiselTier = 1;
    }

    [Serializable]
    public class PartShellParamsDto
    {
        public float heightMeters = 0.07f;
        public float radiusMeters = 0.42f;
        public float buriedBottomOffsetMeters = -0.05f;
        public float revealClearedRatio = 0.5f;
        public float revealRiseMeters = 0.035f;
        public float revealRiseDurationSec = 0.9f;
    }

    // ───────────── processing_stations.config.json ─────────────
    [Serializable]
    public class ProcessingStationsConfigDto
    {
        public int schemaVersion = 1;
        public string yieldUpgradeId = "RefineryYield";
        public YieldFormulaDto yieldFormula = new YieldFormulaDto();
        public ProcessingStationDefDto[] stations = Array.Empty<ProcessingStationDefDto>();
    }

    [Serializable]
    public class YieldFormulaDto
    {
        public float baseMultiplier = 1.0f;
        public float factorPerLevel = 0.15f;
    }

    [Serializable]
    public class ProcessingStationDefDto
    {
        public string stationId;
        public string displayName;
        public string[] acceptedInputs = Array.Empty<string>();
        public int rawUnitsPerBatch = 2;
        public int baseOutputPerBatch = 1;
        public string outputCurrency;
        public float immediateCycleDurationSec = 2.4f;
        public float backgroundCycleDurationSec = 3.5f;
    }

    // ───────────── bunker_hangar.config.json ─────────────
    [Serializable]
    public class BunkerHangarConfigDto
    {
        public HumanRigConfigDto humanRig = new HumanRigConfigDto();
        public ConsoleTransitionConfigDto consoleTransition = new ConsoleTransitionConfigDto();
    }

    [Serializable]
    public class HumanRigConfigDto
    {
        public int rigStage;
        public float eyeHeightMeters = 1.8f;
        public HumanMovementDto movement = new HumanMovementDto();
        public HumanCameraDto camera = new HumanCameraDto();
        public HumanInteractionDto interaction = new HumanInteractionDto();
    }

    [Serializable]
    public class HumanMovementDto
    {
        public float walkSpeed = 4.4f;
        public float sprintSpeed = 6.2f;
        public float accelLambda = 16f;
        public float decelLambda = 20f;
        public float gravity = -19.62f;
    }

    [Serializable]
    public class HumanCameraDto
    {
        public float fovDeg = 70f;
        public float mouseSensitivity = 0.0022f;
        public float minPitchDeg = -78f;
        public float maxPitchDeg = 82f;
    }

    [Serializable]
    public class HumanInteractionDto
    {
        public float reachMeters = 2.4f;
        public float raycastRadiusMeters = 0.08f;
    }

    [Serializable]
    public class ConsoleTransitionConfigDto
    {
        public float zoomDurationSec = 0.65f;
        public float syncStaticDurationSec = 0.35f;
        public float hatchOpenDurationSec = 0.5f;
    }

    // ───────────── stage1.balance.json ─────────────
    [Serializable]
    public class Stage1BalanceConfigDto
    {
        public int schemaVersion = 1;
        public BalanceRecoveryDto recovery = new BalanceRecoveryDto();
        public BalanceGaugeDto gauge = new BalanceGaugeDto();
    }

    [Serializable]
    public class BalanceRecoveryDto
    {
        public float emergencyLossRatio = 0.35f;
        public float decontaminationDurationSec = 1.5f;
    }

    [Serializable]
    public class BalanceGaugeDto
    {
        public float warningThresholdRatio = 0.2f;
    }

    // ───────────── overhaul_core_loop.config.json ─────────────
    [Serializable]
    public class OverhaulCoreLoopConfigDto
    {
        public int schemaVersion = 1;
        public ResourceDropConfigDto resourceDrop = new ResourceDropConfigDto();
        public CrustVisualsConfigDto crustVisuals = new CrustVisualsConfigDto();
        public ClawExtractionConfigDto clawExtraction = new ClawExtractionConfigDto();
        public DetectorConfigDto detector = new DetectorConfigDto();
        public RestorationConfigDto restoration = new RestorationConfigDto();
        public HologramAssemblyConfigDto hologramAssembly = new HologramAssemblyConfigDto();
        public CompactBunkerConfigDto compactBunker = new CompactBunkerConfigDto();
    }

    [Serializable]
    public class ResourceDropConfigDto
    {
        public float popArcDurationSec = 0.24f;
        public float popHeightMin = 0.75f;
        public float popHeightMax = 1.15f;
        public float popSpreadRadius = 0.55f;
        public float baseHoverSecMin = 0.4f;
        public float baseHoverSecMax = 0.6f;
        public float minHoverSec = 0.2f;
        public float hoverSpeedFactor = 0.12f;
        public float hoverRotateDegPerSec = 110f;
        public float hoverBobAmpMeters = 0.06f;
        public float hoverBobHz = 2.2f;
    }

    [Serializable]
    public class CrustVisualsConfigDto
    {
        public string crustColorMinHex = "#1E2024";
        public string crustColorMaxHex = "#2B2E34";
        public float crustThicknessMinMeters = 0.06f;
        public float crustThicknessMaxMeters = 0.08f;
        public string soilColorMinHex = "#B88A5A";
        public string soilColorMaxHex = "#C69C6D";
    }

    [Serializable]
    public class ClawExtractionConfigDto
    {
        public float interactRangeMeters = 2.4f;
        public float pullStrainDurationSec = 0.6f;
        public float strainShakeAmpMeters = 0.018f;
        public float strainShakeHz = 38f;
        public float showcaseDurationSec = 0.8f;
        public float showcaseLiftMeters = 1.05f;
        public float showcaseRotateDegPerSec = 240f;
    }

    [Serializable]
    public class DetectorConfigDto
    {
        public float baseCooldownSec = 6.0f;
        public float cooldownFactorPerLevel = 0.16f;
        public float minCooldownSec = 2.0f;
        public float baseRadiusMeters = 16.0f;
        public float radiusStepPerLevel = 8.0f;
        public float waveExpandDurationSec = 1.2f;
        public float pingHighlightDurationSec = 1.5f;
        public int partTypeRevealMinLevel = 3;
    }

    [Serializable]
    public class RestorationConfigDto
    {
        public int shellPieceCountMin = 6;
        public int shellPieceCountMax = 10;
        public float orbitSensitivity = 0.45f;
        public float lv2SplashRadiusMeters = 0.34f;
        public int lv2MaxPiecesPerClick = 3;
        public int lv3AutoUnlockLevel = 3;
        public float lv3DominoTotalDurationSec = 0.5f;
        public float recoilKickMeters = 0.04f;
        public float zoomDurationSec = 0.42f;
    }

    [Serializable]
    public class HologramAssemblyConfigDto
    {
        public float snapFlyDurationSec = 0.45f;
        public float snapOvershootScale = 1.22f;
        public float completionFlashDurationSec = 0.65f;
    }

    [Serializable]
    public class CompactBunkerConfigDto
    {
        public float widthMeters = 10.0f;
        public float lengthMeters = 10.0f;
        public float ceilingHeightMeters = 4.6f;
        public float refinerVibrationDurationSec = 0.75f;
        public float refinerVibrationAmpMeters = 0.035f;
    }
}
