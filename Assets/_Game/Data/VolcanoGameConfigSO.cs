using System;
using UnityEngine;

namespace VolcanoBunker.Data
{
    /// <summary>
    /// JSON 설정 파일들을 파싱해 런타임에 공급하는 ScriptableObject 단일 설정 진실.
    /// TextAsset 슬롯이 비어 있으면 원본 JSON 기본값으로 안전하게 폴백한다.
    /// </summary>
    [CreateAssetMenu(fileName = "VolcanoGameConfig", menuName = "VolcanoGame/Config")]
    public class VolcanoGameConfigSO : ScriptableObject
    {
        [Header("Source JSON TextAssets (Assets/_Game/Data/Configs/)")]
        public TextAsset upgradesJson;
        public TextAsset chiselHarvestJson;
        public TextAsset droneRigJson;
        public TextAsset volcanicNodesJson;
        public TextAsset volcanicCrustTilesJson;
        public TextAsset exteriorZonesJson;
        public TextAsset exosuitPartsJson;
        public TextAsset processingStationsJson;
        public TextAsset bunkerHangarJson;
        public TextAsset stage1BalanceJson;
        public TextAsset overhaulCoreLoopJson;

        [NonSerialized] private bool _loaded;
        [NonSerialized] private UpgradesConfigDto _upgrades;
        [NonSerialized] private ChiselHarvestConfigDto _chiselHarvest;
        [NonSerialized] private DroneRigConfigDto _droneRig;
        [NonSerialized] private VolcanicNodesConfigDto _volcanicNodes;
        [NonSerialized] private VolcanicCrustTilesConfigDto _crustTiles;
        [NonSerialized] private ExteriorZonesConfigDto _exteriorZones;
        [NonSerialized] private ExosuitPartsConfigDto _exosuitParts;
        [NonSerialized] private ProcessingStationsConfigDto _processingStations;
        [NonSerialized] private BunkerHangarConfigDto _bunkerHangar;
        [NonSerialized] private Stage1BalanceConfigDto _stage1Balance;
        [NonSerialized] private OverhaulCoreLoopConfigDto _overhaulCoreLoop;

        public UpgradesConfigDto Upgrades { get { EnsureLoaded(); return _upgrades; } }
        public ChiselHarvestConfigDto ChiselHarvest { get { EnsureLoaded(); return _chiselHarvest; } }
        public DroneRigConfigDto DroneRig { get { EnsureLoaded(); return _droneRig; } }
        public VolcanicNodesConfigDto VolcanicNodes { get { EnsureLoaded(); return _volcanicNodes; } }
        public VolcanicCrustTilesConfigDto CrustTiles { get { EnsureLoaded(); return _crustTiles; } }
        public ExteriorZonesConfigDto ExteriorZones { get { EnsureLoaded(); return _exteriorZones; } }
        public ExosuitPartsConfigDto ExosuitParts { get { EnsureLoaded(); return _exosuitParts; } }
        public ProcessingStationsConfigDto ProcessingStations { get { EnsureLoaded(); return _processingStations; } }
        public BunkerHangarConfigDto BunkerHangar { get { EnsureLoaded(); return _bunkerHangar; } }
        public Stage1BalanceConfigDto Stage1Balance { get { EnsureLoaded(); return _stage1Balance; } }
        public OverhaulCoreLoopConfigDto OverhaulCoreLoop { get { EnsureLoaded(); return _overhaulCoreLoop; } }

        public void EnsureLoaded()
        {
            if (!_loaded)
            {
                LoadAll();
            }
        }

        public void LoadAll()
        {
            _upgrades = ParseOrDefault(upgradesJson, CreateDefaultUpgrades);
            _chiselHarvest = ParseOrDefault(chiselHarvestJson, () => new ChiselHarvestConfigDto());
            _droneRig = ParseOrDefault(droneRigJson, () => new DroneRigConfigDto());
            _volcanicNodes = ParseOrDefault(volcanicNodesJson, CreateDefaultNodes);
            _crustTiles = ParseOrDefault(volcanicCrustTilesJson, CreateDefaultCrustTiles);
            _exteriorZones = ParseOrDefault(exteriorZonesJson, CreateDefaultExteriorZones);
            _exosuitParts = ParseOrDefault(exosuitPartsJson, CreateDefaultParts);
            _processingStations = ParseOrDefault(processingStationsJson, CreateDefaultProcessingStations);
            _bunkerHangar = ParseOrDefault(bunkerHangarJson, () => new BunkerHangarConfigDto());
            _stage1Balance = ParseOrDefault(stage1BalanceJson, () => new Stage1BalanceConfigDto());
            _overhaulCoreLoop = ParseOrDefault(overhaulCoreLoopJson, () => new OverhaulCoreLoopConfigDto());
            _loaded = true;
        }

        public UpgradeDefinitionDto FindUpgrade(UpgradeId id)
        {
            EnsureLoaded();
            string key = id.ToString();
            for (int i = 0; i < _upgrades.upgrades.Length; i++)
            {
                var def = _upgrades.upgrades[i];
                if (def != null && string.Equals(def.upgradeId, key, StringComparison.OrdinalIgnoreCase))
                {
                    return def;
                }
            }
            return null;
        }

        public VolcanicNodeDefDto FindNode(string nodeTypeId)
        {
            EnsureLoaded();
            for (int i = 0; i < _volcanicNodes.nodes.Length; i++)
            {
                var def = _volcanicNodes.nodes[i];
                if (def != null && string.Equals(def.nodeTypeId, nodeTypeId, StringComparison.OrdinalIgnoreCase))
                {
                    return def;
                }
            }
            return null;
        }

        public CrustTileTypeDto FindTileType(string nodeTypeId)
        {
            EnsureLoaded();
            for (int i = 0; i < _crustTiles.tileTypes.Length; i++)
            {
                var def = _crustTiles.tileTypes[i];
                if (def != null && string.Equals(def.nodeTypeId, nodeTypeId, StringComparison.OrdinalIgnoreCase))
                {
                    return def;
                }
            }
            return null;
        }

        public ExteriorZoneDefDto GetZoneByDistance(float distanceFromHatch)
        {
            EnsureLoaded();
            float d = Mathf.Max(0f, distanceFromHatch);
            for (int i = 0; i < _exteriorZones.zones.Length; i++)
            {
                var z = _exteriorZones.zones[i];
                if (z != null && z.zRangeMeters != null && z.zRangeMeters.Length >= 2)
                {
                    if (d >= z.zRangeMeters[0] && d < z.zRangeMeters[1])
                    {
                        return z;
                    }
                }
            }
            return _exteriorZones.zones.Length > 0
                ? _exteriorZones.zones[_exteriorZones.zones.Length - 1]
                : new ExteriorZoneDefDto { zoneId = "ZONE_1A", displayName = "화산재 외곽", zoneHeatMultiplier = 1f };
        }

        private static T ParseOrDefault<T>(TextAsset asset, Func<T> fallbackFactory) where T : class
        {
            if (asset != null && !string.IsNullOrWhiteSpace(asset.text))
            {
                try
                {
                    var parsed = JsonUtility.FromJson<T>(asset.text);
                    if (parsed != null)
                    {
                        return parsed;
                    }
                }
                catch (Exception ex)
                {
                    Debug.LogWarning($"[VolcanoGameConfigSO] JSON 파싱 실패 ({asset.name}): {ex.Message}. 기본값 사용.");
                }
            }
            return fallbackFactory();
        }

        private static UpgradesConfigDto CreateDefaultUpgrades()
        {
            return new UpgradesConfigDto
            {
                upgrades = new[]
                {
                    new UpgradeDefinitionDto
                    {
                        upgradeId = "ChiselPower", displayName = "유압 곡괭이 파쇄 출력",
                        formulaType = "LinearMultiplier", baseValue = 10f, factorOrStep = 0.35f, maxLevel = 10,
                        costs = new[] { new UpgradeCostDto { currency = "RebuildAlloy", baseCost = 2f, growthRate = 1.55f } }
                    },
                    new UpgradeDefinitionDto
                    {
                        upgradeId = "ChiselAttackSpeed", displayName = "유압 피스톤 스윙 속도",
                        formulaType = "CycleRate", baseCycleDurationSec = 0.75f, factorOrStep = 0.12f, maxLevel = 8,
                        costs = new[] { new UpgradeCostDto { currency = "RebuildAlloy", baseCost = 2f, growthRate = 1.50f } }
                    },
                    new UpgradeDefinitionDto
                    {
                        upgradeId = "DroneBatteryMax", displayName = "고밀도 드론 배터리 셀",
                        formulaType = "LinearMultiplier", baseValue = 100f, factorOrStep = 0.28f, maxLevel = 8,
                        costs = new[] { new UpgradeCostDto { currency = "ThermalCell", baseCost = 2f, growthRate = 1.52f } }
                    },
                    new UpgradeDefinitionDto
                    {
                        upgradeId = "ThermalCooling", displayName = "능동 방열 및 냉각 저항",
                        formulaType = "AdditiveStep", baseValue = 0f, factorOrStep = 0.25f, maxLevel = 8,
                        costs = new[]
                        {
                            new UpgradeCostDto { currency = "ThermalCell", baseCost = 2f, growthRate = 1.48f },
                            new UpgradeCostDto { currency = "CoolantCartridge", baseCost = 1f, growthRate = 1.40f }
                        }
                    },
                    new UpgradeDefinitionDto
                    {
                        upgradeId = "CargoCapacity", displayName = "드론 자석 적재함 확장",
                        formulaType = "AdditiveStep", baseValue = 12f, factorOrStep = 4f, maxLevel = 8,
                        costs = new[] { new UpgradeCostDto { currency = "RebuildAlloy", baseCost = 2f, growthRate = 1.45f } }
                    },
                    new UpgradeDefinitionDto
                    {
                        upgradeId = "MoveSpeed", displayName = "경량 호버 추진기 출력",
                        formulaType = "LinearMultiplier", baseValue = 5.2f, factorOrStep = 0.08f, maxLevel = 6,
                        costs = new[] { new UpgradeCostDto { currency = "RebuildAlloy", baseCost = 3f, growthRate = 1.50f } }
                    },
                    new UpgradeDefinitionDto
                    {
                        upgradeId = "PartScannerRange", displayName = "지하 파츠 스캐너 공명 반경",
                        formulaType = "AdditiveStep", baseValue = 28f, factorOrStep = 12f, maxLevel = 6,
                        costs = new[] { new UpgradeCostDto { currency = "ThermalCell", baseCost = 1f, growthRate = 1.45f } }
                    },
                    new UpgradeDefinitionDto
                    {
                        upgradeId = "RefineryYield", displayName = "2차 가공 정련 수율 최적화",
                        formulaType = "LinearMultiplier", baseValue = 1.0f, factorOrStep = 0.15f, maxLevel = 8,
                        costs = new[]
                        {
                            new UpgradeCostDto { currency = "RebuildAlloy", baseCost = 3f, growthRate = 1.55f },
                            new UpgradeCostDto { currency = "ThermalCell", baseCost = 2f, growthRate = 1.55f }
                        }
                    },
                    new UpgradeDefinitionDto
                    {
                        upgradeId = "RestorationTool", displayName = "복원 정밀 공구",
                        formulaType = "AdditiveStep", baseValue = 1.0f, factorOrStep = 1.0f, maxLevel = 3,
                        costs = new[] { new UpgradeCostDto { currency = "RebuildAlloy", baseCost = 2f, growthRate = 1.80f } }
                    }
                }
            };
        }

        private static VolcanicNodesConfigDto CreateDefaultNodes()
        {
            return new VolcanicNodesConfigDto
            {
                nodes = new[]
                {
                    new VolcanicNodeDefDto
                    {
                        nodeTypeId = "crust_tile_basic", displayName = "화산 껍질 타일",
                        heightMeters = 0.08f, radiusMeters = 0.31f, maxDurability = 40f, requiredToolTier = 1,
                        drops = new[] { new NodeDropDefDto { materialType = "VolcanicSlag", minCount = 1, maxCount = 2, unitWeight = 1 } }
                    },
                    new VolcanicNodeDefDto
                    {
                        nodeTypeId = "crust_tile_scrap", displayName = "고철 매몰 껍질 타일",
                        heightMeters = 0.08f, radiusMeters = 0.31f, maxDurability = 50f, requiredToolTier = 1, revealsCivilizationFloor = true,
                        drops = new[]
                        {
                            new NodeDropDefDto { materialType = "CharredScrap", minCount = 1, maxCount = 2, unitWeight = 1 },
                            new NodeDropDefDto { materialType = "VolcanicSlag", minCount = 0, maxCount = 1, unitWeight = 1 }
                        }
                    },
                    new VolcanicNodeDefDto
                    {
                        nodeTypeId = "crust_tile_obsidian_vein", displayName = "흑요석 광맥 타일",
                        heightMeters = 0.08f, radiusMeters = 0.31f, maxDurability = 60f, requiredToolTier = 1,
                        drops = new[] { new NodeDropDefDto { materialType = "RawObsidian", minCount = 1, maxCount = 2, unitWeight = 2 } }
                    },
                    new VolcanicNodeDefDto
                    {
                        nodeTypeId = "crust_tile_magma_vein", displayName = "마그마 결정 타일",
                        heightMeters = 0.08f, radiusMeters = 0.31f, maxDurability = 70f, requiredToolTier = 1,
                        drops = new[] { new NodeDropDefDto { materialType = "MagmaCrystal", minCount = 1, maxCount = 2, unitWeight = 2 } }
                    },
                    new VolcanicNodeDefDto
                    {
                        nodeTypeId = "crust_tile_sulfur_vent", displayName = "유황 분기 타일",
                        heightMeters = 0.08f, radiusMeters = 0.31f, maxDurability = 50f, requiredToolTier = 1,
                        drops = new[] { new NodeDropDefDto { materialType = "SulfurDust", minCount = 2, maxCount = 3, unitWeight = 1 } }
                    }
                }
            };
        }

        private static VolcanicCrustTilesConfigDto CreateDefaultCrustTiles()
        {
            return new VolcanicCrustTilesConfigDto
            {
                tileTypes = new[]
                {
                    new CrustTileTypeDto { nodeTypeId = "crust_tile_basic", surfaceAfter = "CLEARED_SOIL", canGrowGrass = true, cue = "none" },
                    new CrustTileTypeDto { nodeTypeId = "crust_tile_scrap", surfaceAfter = "EXPOSED_RUIN_FLOOR", canGrowGrass = false, cue = "scrap" },
                    new CrustTileTypeDto { nodeTypeId = "crust_tile_obsidian_vein", surfaceAfter = "CLEARED_SOIL", canGrowGrass = true, cue = "obsidianVein" },
                    new CrustTileTypeDto { nodeTypeId = "crust_tile_magma_vein", surfaceAfter = "CLEARED_SOIL", canGrowGrass = true, cue = "magmaVein" },
                    new CrustTileTypeDto { nodeTypeId = "crust_tile_sulfur_vent", surfaceAfter = "CLEARED_SOIL", canGrowGrass = true, cue = "sulfurSteam" }
                }
            };
        }

        private static ExteriorZonesConfigDto CreateDefaultExteriorZones()
        {
            return new ExteriorZonesConfigDto
            {
                zones = new[]
                {
                    new ExteriorZoneDefDto { zoneId = "ZONE_1A", displayName = "화산재 외곽", zRangeMeters = new[] { 0f, 45f }, halfWidthMeters = 22f, zoneHeatMultiplier = 1.0f },
                    new ExteriorZoneDefDto { zoneId = "ZONE_1B", displayName = "매몰 도로 · 변전 초입", zRangeMeters = new[] { 45f, 100f }, halfWidthMeters = 26f, zoneHeatMultiplier = 1.6f },
                    new ExteriorZoneDefDto { zoneId = "ZONE_1C", displayName = "심층 열기 균열 초입", zRangeMeters = new[] { 100f, 160f }, halfWidthMeters = 30f, zoneHeatMultiplier = 2.5f }
                }
            };
        }

        private static ExosuitPartsConfigDto CreateDefaultParts()
        {
            return new ExosuitPartsConfigDto
            {
                parts = new[]
                {
                    new ExosuitPartDefDto { partId = "Legs", displayName = "유압 다리 구동계", spawnZoneId = "ZONE_1A", spawnPosition = new[] { -6.5f, 0f, -34f }, shellDurability = 35f, requiredChiselTier = 1 },
                    new ExosuitPartDefDto { partId = "ChestArmor", displayName = "방열 흉부 장갑", spawnZoneId = "ZONE_1B", spawnPosition = new[] { 11f, 0f, -68f }, shellDurability = 60f, requiredChiselTier = 1 }
                }
            };
        }

        private static ProcessingStationsConfigDto CreateDefaultProcessingStations()
        {
            return new ProcessingStationsConfigDto
            {
                stations = new[]
                {
                    new ProcessingStationDefDto { stationId = "furnace_caster", displayName = "고압 용광로 & 주조기", acceptedInputs = new[] { "VolcanicSlag", "CharredScrap" }, rawUnitsPerBatch = 3, baseOutputPerBatch = 1, outputCurrency = "RebuildAlloy" },
                    new ProcessingStationDefDto { stationId = "thermal_extractor", displayName = "열에너지 추출·압축기", acceptedInputs = new[] { "RawObsidian", "MagmaCrystal" }, rawUnitsPerBatch = 2, baseOutputPerBatch = 1, outputCurrency = "ThermalCell" },
                    new ProcessingStationDefDto { stationId = "chemical_refiner", displayName = "화학 정제기", acceptedInputs = new[] { "SulfurDust" }, rawUnitsPerBatch = 2, baseOutputPerBatch = 1, outputCurrency = "CoolantCartridge" }
                }
            };
        }
    }
}
