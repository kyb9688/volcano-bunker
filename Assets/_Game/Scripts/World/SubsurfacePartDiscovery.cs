using System.Collections.Generic;
using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.World
{
    /// <summary>
    /// 매몰 파츠 배치 및 발굴 추적기.
    /// - 초반 탐지기 부품 3개 중 1개는 벙커 해치 출구 인근(1~2회 왕복 거리 내)에 배치.
    /// - 탐지기 완성 이후 파츠 5개는 돌 아래에 완전 매몰(Renderer 비활성화) — 덮개 제거 또는 소나로만 파악 가능.
    /// - 덮개 50% 이상 제거 시 자동 회수하지 않고 반쯤 드러남 상태(IsExposedForClaw)로 전환 -> 왼팔 집게(E)로 추출.
    /// </summary>
    public class SubsurfacePartDiscovery : MonoBehaviour
    {
        private class PartCoverEntry
        {
            public SubsurfacePartNode Node;
            public List<VolcanicCrustCell> CoveringCells;
        }

        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public VolcanicTileGrid tileGrid;
        public Transform hatchCenter;

        [Header("Placement")]
        public bool spawnPartsOnStart = true;

        private readonly List<PartCoverEntry> _entries = new List<PartCoverEntry>();
        private float _revealRatio = 0.5f;
        private float _coverRadius = 0.9f;

        public IReadOnlyList<SubsurfacePartNode> GetAllNodes()
        {
            var list = new List<SubsurfacePartNode>();
            for (int i = 0; i < _entries.Count; i++)
            {
                if (_entries[i].Node != null) list.Add(_entries[i].Node);
            }
            return list;
        }

        private void Start()
        {
            if (config != null)
            {
                config.EnsureLoaded();
                _revealRatio = config.ExosuitParts.shell.revealClearedRatio;
                _coverRadius = config.CrustTiles.grid.partClearRadiusMeters;
            }

            if (tileGrid != null)
            {
                tileGrid.OnCellClearedInternal += HandleCellCleared;
            }

            if (spawnPartsOnStart)
            {
                SpawnAllParts();
            }
        }

        private void OnDestroy()
        {
            if (tileGrid != null)
            {
                tileGrid.OnCellClearedInternal -= HandleCellCleared;
            }
        }

        public void SpawnAllParts()
        {
            if (tileGrid == null) return;
            if (tileGrid.AllCells.Count == 0)
            {
                tileGrid.BuildGrid();
            }

            Vector3 origin = hatchCenter != null ? hatchCenter.position : transform.position;

            // 초반 탐지기 부품 3종 (첫 부품은 해치 바로 앞 1~2회 왕복 거리 내!)
            SpawnPart(ExosuitPartId.DetectorCoil, true, origin + new Vector3(0.55f, 0f, -4.1f));
            SpawnPart(ExosuitPartId.DetectorLens, true, origin + new Vector3(-2.6f, 0f, -8.2f));
            SpawnPart(ExosuitPartId.DetectorCore, true, origin + new Vector3(3.0f, 0f, -10.4f));

            // 탐지기 완성 이후 파츠 5종 (돌 아래 완전 매몰 — Renderer 비활성화)
            SpawnPart(ExosuitPartId.Legs, false, origin + new Vector3(-4.2f, 0f, -12.8f));
            SpawnPart(ExosuitPartId.ChestArmor, false, origin + new Vector3(4.6f, 0f, -15.2f));
            SpawnPart(ExosuitPartId.OxygenBackpack, false, origin + new Vector3(-1.8f, 0f, -17.0f));
            SpawnPart(ExosuitPartId.HelmetVisor, false, origin + new Vector3(2.4f, 0f, -18.5f));
            SpawnPart(ExosuitPartId.PileBunkerArm, false, origin + new Vector3(-0.4f, 0f, -19.8f));
        }

        public SubsurfacePartNode SpawnPart(ExosuitPartId partId, bool earlyDetectorPart, Vector3 worldPos)
        {
            var go = new GameObject($"BuriedPart_{partId}");
            go.transform.SetParent(transform, true);
            go.transform.position = worldPos;
            var sphereCol = go.AddComponent<SphereCollider>();
            sphereCol.radius = 0.28f;

            var visualCatalog = config != null ? config.kayKitVisuals : null;
            GameObject visual = null;
            if (visualCatalog != null)
            {
                var prefab = visualCatalog.GetPartPrefab(partId);
                if (prefab != null)
                {
                    visual = KayKitVisualCatalog.InstantiateNormalized(
                        prefab, go.transform, Vector3.zero, earlyDetectorPart ? 0.50f : 0.56f,
                        visualCatalog.GetDefaultMaterialForPart(partId), true, true);
                }
            }

            if (visual == null)
            {
                PrimitiveType shape = earlyDetectorPart ? PrimitiveType.Cylinder : PrimitiveType.Capsule;
                var prim = GameObject.CreatePrimitive(shape);
                prim.transform.SetParent(go.transform, false);
                prim.transform.localScale = earlyDetectorPart ? new Vector3(0.46f, 0.22f, 0.46f) : new Vector3(0.42f, 0.34f, 0.42f);
                var pc = prim.GetComponent<Collider>();
                if (pc != null) Destroy(pc);
            }

            var node = go.AddComponent<SubsurfacePartNode>();
            node.Initialize(partId, partId.ToDisplayName(), earlyDetectorPart, worldPos, visibleHintBeforeUncover: false);

            var covering = tileGrid.GetCellsInRadius(worldPos, _coverRadius);
            _entries.Add(new PartCoverEntry
            {
                Node = node,
                CoveringCells = covering
            });
            return node;
        }

        public SubsurfacePartNode GetNearestExposedPart(Vector3 dronePos, float maxRangeMeters)
        {
            SubsurfacePartNode best = null;
            float bestDistSq = maxRangeMeters * maxRangeMeters;

            for (int i = 0; i < _entries.Count; i++)
            {
                var node = _entries[i].Node;
                if (node == null || !node.isExposedForClaw || node.isBeingExtracted || node.isCollected) continue;

                float dx = node.transform.position.x - dronePos.x;
                float dz = node.transform.position.z - dronePos.z;
                float dSq = dx * dx + dz * dz;
                if (dSq <= bestDistSq)
                {
                    bestDistSq = dSq;
                    best = node;
                }
            }
            return best;
        }

        public int PingHiddenPartsInRadius(Vector3 origin, float radiusMeters, float durationSec, bool revealType, out string nearestHint)
        {
            int count = 0;
            float bestDist = float.MaxValue;
            SubsurfacePartNode nearest = null;

            for (int i = 0; i < _entries.Count; i++)
            {
                var node = _entries[i].Node;
                if (node == null || node.isCollected || node.isBeingExtracted) continue;
                float dist = Vector2.Distance(
                    new Vector2(origin.x, origin.z),
                    new Vector2(node.basePosition.x, node.basePosition.z));
                if (dist <= radiusMeters)
                {
                    node.TriggerSonarPing(durationSec);
                    count++;
                    if (dist < bestDist)
                    {
                        bestDist = dist;
                        nearest = node;
                    }
                }
            }

            if (nearest != null)
            {
                string label = revealType ? nearest.displayName : "미확인 매몰 파츠";
                nearestHint = $"{label} 약 {bestDist:F0}m";
            }
            else
            {
                nearestHint = "반경 내 신호 없음";
            }
            return count;
        }

        private void HandleCellCleared(VolcanicCrustCell clearedCell)
        {
            for (int i = 0; i < _entries.Count; i++)
            {
                var e = _entries[i];
                var node = e.Node;
                if (node == null || node.isCollected || node.isBeingExtracted) continue;

                int cleared = CountCleared(e.CoveringCells);
                float ratio = e.CoveringCells.Count == 0 ? 1f : (float)cleared / e.CoveringCells.Count;

                if (ratio >= _revealRatio && node.ExposeForClaw())
                {
                    eventBus?.PublishSubsurfacePartDiscovered(new SubsurfacePartDiscoveredEvent
                    {
                        PartId = node.partId,
                        WorldPosition = node.basePosition,
                        ClearedRatio = ratio
                    });
                    eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
                    {
                        Text = $"파츠 노출! ({node.displayName}) — 가까이 다가가 [E] 왼팔 집게로 추출하세요.",
                        IsWarning = false
                    });
                }
            }
        }

        private static int CountCleared(List<VolcanicCrustCell> cells)
        {
            int count = 0;
            for (int i = 0; i < cells.Count; i++)
            {
                if (cells[i] != null && cells[i].IsCleared) count++;
            }
            return count;
        }
    }
}
