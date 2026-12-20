using System;
using System.Collections.Generic;
using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;

namespace VolcanoBunker.World
{
    /// <summary>
    /// 외부 화산 지각 타일 그리드 (기존 그리드·폴리곤·UV 매핑 구조 유지).
    /// - 돌(화산 지각): 어두운 차콜 현무암 톤(#1E2024~#2B2E34) + 얇은 두께(0.06~0.08m) + 베벨/AO 경계 그림자 텍스처
    /// - 흙(노출 토양): 밝은 황토/모래빛 화산토(#B88A5A~#C69C6D)로 극명한 정리 대비
    /// - 완파 시 ResourceDropItem(포물선 → 0.4~0.6s 부유·회전 → 흡입) 스폰 및 OnTileCleared 발행
    /// </summary>
    public class VolcanicTileGrid : MonoBehaviour
    {
        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public GameEconomyRoot economyRoot;
        public Transform hatchCenter;
        public Transform cellContainer;
        public Material crustSharedMaterial;
        public Material soilSharedMaterial;
        public Texture2D crustAlbedoTexture;
        public VolcanoVfxLibrary vfxLibrary;

        [Header("Prototype Grid Bounds (centered around hatch)")]
        public int gridHalfWidthCells = 12;
        public int gridLengthCells = 34;
        public float startZOffsetMeters = -1.5f;
        public bool generateOnStart = true;

        private readonly Dictionary<string, VolcanicCrustCell> _cellsById = new Dictionary<string, VolcanicCrustCell>();
        private readonly List<VolcanicCrustCell> _allCells = new List<VolcanicCrustCell>();
        private int _clearedCount;
        private Texture2D _crustBevelAoTex;

        public IReadOnlyList<VolcanicCrustCell> AllCells => _allCells;
        public int TotalCells => _allCells.Count;
        public int ClearedCount => _clearedCount;

        public event Action<VolcanicCrustCell> OnCellClearedInternal;

        private void Start()
        {
            if (generateOnStart && _allCells.Count == 0)
            {
                BuildGrid();
            }
        }

        public void BuildGrid()
        {
            if (config == null)
            {
                Debug.LogError("[VolcanicTileGrid] config가 연결되어 있지 않습니다.");
                return;
            }
            config.EnsureLoaded();

            if (cellContainer == null)
            {
                var containerGo = new GameObject("CrustCells");
                containerGo.transform.SetParent(transform, false);
                cellContainer = containerGo.transform;
            }

            ClearExisting();

            var crustCfg = config.CrustTiles;
            var visualCfg = config.OverhaulCoreLoop.crustVisuals;
            float tileSize = crustCfg.grid.tileSizeMeters > 0f ? crustCfg.grid.tileSizeMeters : 0.55f;
            float gap = crustCfg.grid.seamGapMeters;
            float cellFootprint = Mathf.Max(0.2f, tileSize - gap);

            // 돌 두께를 0.06m ~ 0.08m로 얇게 유지해 "굳은 껍질" 질감 구현
            float thickMin = Mathf.Max(0.06f, visualCfg.crustThicknessMinMeters);
            float thickMax = Mathf.Max(thickMin, visualCfg.crustThicknessMaxMeters);

            // 흙(노출 토양): 매끈한 밝은 황토 #B88A5A
            Color crustMin = new Color(0.118f, 0.129f, 0.149f); // #1E2126
            Color crustMax = new Color(0.133f, 0.145f, 0.165f); // #22252A
            Color soilColor = new Color(0.722f, 0.541f, 0.353f); // #B88A5A

            ConfigureMaterials(crustAlbedoTexture != null ? Color.white : crustMax, soilColor);

            float protoHatchClearRadius = 1.6f;
            Vector3 origin = hatchCenter != null ? hatchCenter.position : transform.position;
            System.Random rng = new System.Random(crustCfg.seed);

            // 초반 탐지기 부품 3곳(해치 인근 포함) 위에는 기본 돌을 보장해 자연스럽게 벗겨내도록 구성
            Vector3[] guaranteedBasicSpots =
            {
                origin + new Vector3(0.55f, 0f, -4.1f),
                origin + new Vector3(-2.6f, 0f, -8.2f),
                origin + new Vector3(3.0f, 0f, -10.4f)
            };

            for (int gz = 0; gz < gridLengthCells; gz++)
            {
                float worldZ = origin.z + startZOffsetMeters - gz * tileSize;
                float distFromHatch = Mathf.Abs(worldZ - origin.z);
                var zoneDef = config.GetZoneByDistance(distFromHatch);
                string zoneId = zoneDef != null ? zoneDef.zoneId : "ZONE_1A";

                for (int gx = -gridHalfWidthCells; gx <= gridHalfWidthCells; gx++)
                {
                    float worldX = origin.x + gx * tileSize;
                    float distSq = (worldX - origin.x) * (worldX - origin.x) + (worldZ - origin.z) * (worldZ - origin.z);
                    if (distSq < protoHatchClearRadius * protoHatchClearRadius)
                    {
                        continue;
                    }

                    bool nearPart = false;
                    for (int s = 0; s < guaranteedBasicSpots.Length; s++)
                    {
                        if (Vector2.Distance(new Vector2(worldX, worldZ), new Vector2(guaranteedBasicSpots[s].x, guaranteedBasicSpots[s].z)) < 1.1f)
                        {
                            nearPart = true;
                            break;
                        }
                    }

                    string nodeTypeId = nearPart ? crustCfg.basicTileTypeId : PickTileType(zoneId, crustCfg, rng);
                    var tileType = config.FindTileType(nodeTypeId);
                    var nodeDef = config.FindNode(nodeTypeId) ?? config.FindNode(crustCfg.basicTileTypeId);

                    float hp = nodeDef != null ? nodeDef.maxDurability : 40f;
                    int reqTier = nodeDef != null ? nodeDef.requiredToolTier : 1;
                    var drops = nodeDef != null ? nodeDef.drops : Array.Empty<NodeDropDefDto>();
                    bool canGrowGrass = tileType == null || tileType.canGrowGrass;
                    TileSurfaceState surfaceAfter = tileType != null
                        ? GameEnumExtensions.ParseSurfaceState(tileType.surfaceAfter)
                        : TileSurfaceState.CLEARED_SOIL;

                    var go = GameObject.CreatePrimitive(PrimitiveType.Cube);
                    string id = $"tile_{gx}_{gz}";
                    go.name = id;
                    go.transform.SetParent(cellContainer, true);

                    float thickness = Mathf.Lerp(thickMin, thickMax, (float)rng.NextDouble());
                    float jitter = ((float)rng.NextDouble() * 2f - 1f) * 0.006f;
                    go.transform.position = new Vector3(worldX, origin.y + thickness * 0.5f + jitter, worldZ);
                    go.transform.localScale = new Vector3(cellFootprint, thickness, cellFootprint);

                    var mr = go.GetComponent<MeshRenderer>();
                    mr.sharedMaterial = crustSharedMaterial;

                    // lava_crust_albedo.png(평균 RGB 53,54,54)와 곱해졌을 때 #22252A 차콜 현무암 톤 유지
                    Color baseTint;
                    if (crustAlbedoTexture != null)
                    {
                        float shade = Mathf.Lerp(0.60f, 0.88f, (float)rng.NextDouble());
                        baseTint = new Color(shade * 0.96f, shade * 1.00f, shade * 1.12f);
                    }
                    else
                    {
                        baseTint = Color.Lerp(crustMin, crustMax, (float)rng.NextDouble());
                    }
                    Color tileColor = ApplySpecialSubtleTint(nodeTypeId, baseTint);

                    var cell = go.AddComponent<VolcanicCrustCell>();
                    cell.Initialize(this, id, gx, gz, zoneId, nodeTypeId, surfaceAfter, canGrowGrass, hp, reqTier, drops, tileColor, vfxLibrary);

                    // 특수 광맥 타일 위에 KayKit 암석/광물 프롭을 올려 평면 큐브 느낌 제거
                    if (cell.IsSpecial && config.kayKitVisuals != null)
                    {
                        var propPrefab = config.kayKitVisuals.GetRockPrefab(gx + gz * 3);
                        if (propPrefab != null)
                        {
                            var propGo = KayKitVisualCatalog.InstantiateNormalized(
                                propPrefab, cellContainer,
                                go.transform.position + Vector3.up * (thickness * 0.5f + 0.08f),
                                0.28f, config.kayKitVisuals.charcoalRockMaterial, true, true);
                            if (propGo != null)
                            {
                                propGo.transform.localRotation = Quaternion.Euler(0f, (float)rng.NextDouble() * 360f, 0f);
                                propGo.transform.SetParent(go.transform, true);
                            }
                        }
                    }

                    _cellsById[id] = cell;
                    _allCells.Add(cell);
                }
            }
        }

        private void ConfigureMaterials(Color crustTint, Color soilColor)
        {
            Shader shader = Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");
            if (crustSharedMaterial == null)
            {
                crustSharedMaterial = new Material(shader);
            }
            Texture2D texToUse = crustAlbedoTexture;
            if (texToUse == null)
            {
                if (_crustBevelAoTex == null) _crustBevelAoTex = CreateBevelAoTexture(64);
                texToUse = _crustBevelAoTex;
            }
            crustSharedMaterial.color = crustTint;
            if (crustSharedMaterial.HasProperty("_BaseColor")) crustSharedMaterial.SetColor("_BaseColor", crustTint);
            if (crustSharedMaterial.HasProperty("_BaseMap")) crustSharedMaterial.SetTexture("_BaseMap", texToUse);
            crustSharedMaterial.mainTexture = texToUse;
            if (crustSharedMaterial.HasProperty("_Smoothness")) crustSharedMaterial.SetFloat("_Smoothness", 0.24f);

            if (soilSharedMaterial != null)
            {
                soilSharedMaterial.color = soilColor;
                if (soilSharedMaterial.HasProperty("_BaseColor")) soilSharedMaterial.SetColor("_BaseColor", soilColor);
                if (soilSharedMaterial.HasProperty("_Smoothness")) soilSharedMaterial.SetFloat("_Smoothness", 0.14f);
            }
        }

        /// <summary>가장자리 베벨 및 경계 그림자(AO)만 살려 얇은 굳은 용암 껍질 느낌을 부여한다.</summary>
        private static Texture2D CreateBevelAoTexture(int size)
        {
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
            tex.wrapMode = TextureWrapMode.Clamp;
            for (int y = 0; y < size; y++)
            {
                float ny = (float)y / (size - 1);
                float dy = Mathf.Min(ny, 1f - ny);
                for (int x = 0; x < size; x++)
                {
                    float nx = (float)x / (size - 1);
                    float dx = Mathf.Min(nx, 1f - nx);
                    float edge = Mathf.Min(dx, dy);
                    // 테두리 AO(어두움) -> 안쪽 베벨 하이라이트 -> 평면
                    float shade;
                    if (edge < 0.06f) shade = Mathf.Lerp(0.45f, 0.92f, edge / 0.06f);
                    else if (edge < 0.13f) shade = Mathf.Lerp(1.08f, 0.98f, (edge - 0.06f) / 0.07f);
                    else shade = 0.96f;
                    tex.SetPixel(x, y, new Color(shade, shade, shade, 1f));
                }
            }
            tex.Apply();
            return tex;
        }

        public void NotifyCellCleared(VolcanicCrustCell cell)
        {
            if (cell == null) return;
            _clearedCount++;

            SpawnDropsForCell(cell);

            eventBus?.PublishTileCleared(new TileClearedEvent
            {
                TileId = cell.tileId,
                WorldCenter = cell.transform.position,
                SurfaceAfter = cell.surfaceAfter,
                CanGrowGrass = cell.canGrowGrass && cell.surfaceAfter == TileSurfaceState.CLEARED_SOIL,
                VegetationStage = cell.vegetationStage
            });

            OnCellClearedInternal?.Invoke(cell);
        }

        public List<VolcanicCrustCell> GetClearedGrowableTiles()
        {
            var result = new List<VolcanicCrustCell>();
            for (int i = 0; i < _allCells.Count; i++)
            {
                var c = _allCells[i];
                if (c.surfaceState == TileSurfaceState.CLEARED_SOIL && c.canGrowGrass)
                {
                    result.Add(c);
                }
            }
            return result;
        }

        public List<VolcanicCrustCell> GetCellsInRadius(Vector3 center, float radiusMeters)
        {
            var list = new List<VolcanicCrustCell>();
            float rSq = radiusMeters * radiusMeters;
            for (int i = 0; i < _allCells.Count; i++)
            {
                var c = _allCells[i];
                Vector3 p = c.transform.position;
                float dx = p.x - center.x;
                float dz = p.z - center.z;
                if (dx * dx + dz * dz <= rSq)
                {
                    list.Add(c);
                }
            }
            return list;
        }

        private void SpawnDropsForCell(VolcanicCrustCell cell)
        {
            if (economyRoot == null || economyRoot.Cargo == null || cell.drops == null) return;

            var oreParams = config != null ? config.ChiselHarvest.orePickup : new ChiselOrePickupDto();
            var dropParams = config != null ? config.OverhaulCoreLoop.resourceDrop : new ResourceDropConfigDto();
            int miningSpeedLv = economyRoot.Upgrades != null
                ? economyRoot.Upgrades.LevelOf(UpgradeId.ChiselAttackSpeed)
                : 1;

            for (int i = 0; i < cell.drops.Length; i++)
            {
                var drop = cell.drops[i];
                if (drop == null) continue;
                if (!GameEnumExtensions.TryParseRawMaterial(drop.materialType, out var mat)) continue;
                if (!mat.IsBulkRawMaterial()) continue;

                int count = UnityEngine.Random.Range(drop.minCount, drop.maxCount + 1);
                if (count <= 0) continue;

                ResourceDropItem.SpawnRawDrop(
                    mat,
                    count,
                    Mathf.Max(1, drop.unitWeight),
                    cell.transform.position,
                    miningSpeedLv,
                    economyRoot.Cargo,
                    eventBus,
                    economyRoot.droneMagnetTarget,
                    oreParams,
                    dropParams,
                    config != null ? config.kayKitVisuals : null);
            }
        }

        private void ClearExisting()
        {
            _cellsById.Clear();
            _allCells.Clear();
            _clearedCount = 0;
            if (cellContainer == null) return;
            for (int i = cellContainer.childCount - 1; i >= 0; i--)
            {
                Destroy(cellContainer.GetChild(i).gameObject);
            }
        }

        private static string PickTileType(string zoneId, VolcanicCrustTilesConfigDto cfg, System.Random rng)
        {
            CrustZoneTileWeightsDto w = cfg.zoneDistribution.ZONE_1A;
            if (string.Equals(zoneId, "ZONE_1B", StringComparison.OrdinalIgnoreCase)) w = cfg.zoneDistribution.ZONE_1B;
            else if (string.Equals(zoneId, "ZONE_1C", StringComparison.OrdinalIgnoreCase)) w = cfg.zoneDistribution.ZONE_1C;

            double roll = rng.NextDouble();
            double acc = 0.0;
            acc += Math.Max(w.crust_tile_scrap, 0.035);
            if (roll < acc) return "crust_tile_scrap";
            acc += Math.Max(w.crust_tile_obsidian_vein, 0.025);
            if (roll < acc) return "crust_tile_obsidian_vein";
            acc += w.crust_tile_magma_vein;
            if (roll < acc) return "crust_tile_magma_vein";
            acc += w.crust_tile_sulfur_vent;
            if (roll < acc) return "crust_tile_sulfur_vent";

            return cfg.basicTileTypeId;
        }

        private static Color ApplySpecialSubtleTint(string nodeTypeId, Color baseCharcoal)
        {
            // 어두운 차콜 톤(#1E2024~#2B2E34)을 깨지 않으면서 광맥만 미세하게 구분
            switch (nodeTypeId)
            {
                case "crust_tile_scrap": return Color.Lerp(baseCharcoal, new Color(0.36f, 0.28f, 0.20f), 0.35f);
                case "crust_tile_obsidian_vein": return Color.Lerp(baseCharcoal, new Color(0.24f, 0.14f, 0.36f), 0.42f);
                case "crust_tile_magma_vein": return Color.Lerp(baseCharcoal, new Color(0.55f, 0.18f, 0.08f), 0.40f);
                case "crust_tile_sulfur_vent": return Color.Lerp(baseCharcoal, new Color(0.48f, 0.44f, 0.14f), 0.36f);
                default: return baseCharcoal;
            }
        }

        private static Color ParseHexOrDefault(string hex, Color fallback)
        {
            if (!string.IsNullOrEmpty(hex) && ColorUtility.TryParseHtmlString(hex, out Color c))
            {
                return c;
            }
            return fallback;
        }
    }
}
