using System.Collections;
using System.Collections.Generic;
using LitMotion;
using LitMotion.Extensions;
using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;

namespace VolcanoBunker.Bunker
{
    /// <summary>
    /// 중앙 정리게임식 홀로그램 조립대 (HologramAssemblyPad).
    /// - 첫 번째 복원 부품을 가져오면 전체 장비의 반투명 청록색 홀로그램 설계도 생성.
    /// - 복원된 부품을 들고 상호작용할 때마다 실제 3D 모델이 날아와 자석 스냅 탄성으로 결합.
    /// - 마지막 부품 체결 시 전체 홀로그램이 번쩍이며 완성 실물로 변신 + 장비 해금 + 뒷벽 진열장 전시 연동.
    /// </summary>
    public class HologramAssemblyPad : MonoBehaviour
    {
        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public GameEconomyRoot economyRoot;
        public TrophyShowcaseWall trophyWall;
        public Transform hologramAnchor;
        public Transform launchFromPlayerAnchor;
        public VolcanoVfxLibrary vfxLibrary;

        private HologramAssemblyConfigDto _cfg = new HologramAssemblyConfigDto();
        private bool _blueprintShown;
        private EquipmentBlueprintId _activeBlueprint = EquipmentBlueprintId.Detector;
        private readonly Dictionary<ExosuitPartId, GameObject> _holoSlots = new Dictionary<ExosuitPartId, GameObject>();
        private readonly Dictionary<ExosuitPartId, GameObject> _solidParts = new Dictionary<ExosuitPartId, GameObject>();
        private bool _isSnapping;

        private void Awake()
        {
            if (config != null)
            {
                config.EnsureLoaded();
                _cfg = config.OverhaulCoreLoop.hologramAssembly;
            }
        }

        private void Update()
        {
            if (hologramAnchor != null && _blueprintShown)
            {
                hologramAnchor.Rotate(Vector3.up, 18f * Time.deltaTime, Space.World);
            }
        }

        public void TryAssembleNextPart()
        {
            if (_isSnapping || economyRoot == null || economyRoot.Inventory == null) return;
            var inv = economyRoot.Inventory;

            // 탐지기 미완성 시 탐지기 우선, 완료 후 엑소슈트 진행
            EquipmentBlueprintId targetBp = inv.IsBlueprintComplete(EquipmentBlueprintId.Detector)
                ? EquipmentBlueprintId.Exosuit
                : EquipmentBlueprintId.Detector;

            if (inv.IsBlueprintComplete(targetBp))
            {
                eventBus?.PublishBunkerNotice(new BunkerNoticeEvent { Text = "모든 장비 홀로그램 조립이 완료되었습니다!", IsWarning = false });
                return;
            }

            if (!inv.TryGetFirstRestoredPartForBlueprint(targetBp, out var partId))
            {
                int done = inv.CountAssembledInBlueprint(targetBp);
                int total = GameEnumExtensions.GetBlueprintParts(targetBp).Length;
                eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
                {
                    Text = $"[{targetBp.ToDisplayName()} {done}/{total}] 조립할 복원 완료 부품이 없습니다. 작업대에서 파츠를 복원하세요.",
                    IsWarning = true
                });
                return;
            }

            if (!_blueprintShown || _activeBlueprint != targetBp)
            {
                BuildHologramBlueprint(targetBp);
            }

            StartCoroutine(SnapPartRoutine(targetBp, partId));
        }

        private void BuildHologramBlueprint(EquipmentBlueprintId blueprintId)
        {
            ClearVisuals();
            _activeBlueprint = blueprintId;
            _blueprintShown = true;

            var parts = GameEnumExtensions.GetBlueprintParts(blueprintId);
            var catalog = config != null ? config.kayKitVisuals : null;
            Material holoMat = catalog != null ? catalog.hologramCyanMaterial : null;
            if (holoMat == null)
            {
                Shader shader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Standard");
                holoMat = new Material(shader);
                Color cyan = new Color(0.0f, 0.94f, 1.0f, 0.34f);
                holoMat.color = cyan;
                if (holoMat.HasProperty("_BaseColor")) holoMat.SetColor("_BaseColor", cyan);
                if (holoMat.HasProperty("_Surface")) holoMat.SetFloat("_Surface", 1f);
                holoMat.renderQueue = 3000;
            }

            for (int i = 0; i < parts.Length; i++)
            {
                var id = parts[i];
                GetSlotSpec(id, out PrimitiveType shape, out Vector3 localPos, out Vector3 localScale, out _);

                GameObject holoGo = null;
                if (catalog != null && catalog.GetPartPrefab(id) != null)
                {
                    holoGo = KayKitVisualCatalog.InstantiateNormalized(
                        catalog.GetPartPrefab(id), hologramAnchor, localPos,
                        Mathf.Max(localScale.x, Mathf.Max(localScale.y, localScale.z)), holoMat, true, true);
                }
                if (holoGo == null)
                {
                    holoGo = GameObject.CreatePrimitive(shape);
                    holoGo.transform.SetParent(hologramAnchor, false);
                    holoGo.transform.localPosition = localPos;
                    holoGo.transform.localScale = localScale;
                    var col = holoGo.GetComponent<Collider>();
                    if (col != null) Destroy(col);
                    KayKitVisualCatalog.ApplyMaterialRecursive(holoGo, holoMat);
                }
                holoGo.name = $"HoloSlot_{id}";
                _holoSlots[id] = holoGo;
            }
        }

        private IEnumerator SnapPartRoutine(EquipmentBlueprintId blueprintId, ExosuitPartId partId)
        {
            _isSnapping = true;
            GetSlotSpec(partId, out PrimitiveType shape, out Vector3 targetLocalPos, out Vector3 targetScale, out Color solidColor);

            var catalog = config != null ? config.kayKitVisuals : null;
            GameObject solidGo = null;
            float maxTargetSize = Mathf.Max(targetScale.x, Mathf.Max(targetScale.y, targetScale.z));
            if (catalog != null && catalog.GetPartPrefab(partId) != null)
            {
                solidGo = KayKitVisualCatalog.InstantiateNormalized(
                    catalog.GetPartPrefab(partId), hologramAnchor, targetLocalPos,
                    maxTargetSize, catalog.GetDefaultMaterialForPart(partId), true, true);
                targetScale = solidGo.transform.localScale;
            }
            if (solidGo == null)
            {
                solidGo = GameObject.CreatePrimitive(shape);
                solidGo.transform.SetParent(hologramAnchor, false);
                var col = solidGo.GetComponent<Collider>();
                if (col != null) Destroy(col);
                var mr = solidGo.GetComponent<MeshRenderer>();
                if (mr != null)
                {
                    mr.material.color = solidColor;
                    if (mr.material.HasProperty("_BaseColor")) mr.material.SetColor("_BaseColor", solidColor);
                }
            }
            solidGo.name = $"Assembled_{partId}";

            Vector3 startWorld = launchFromPlayerAnchor != null
                ? launchFromPlayerAnchor.position
                : transform.position + Vector3.up * 1.4f + Vector3.forward * 1.6f;
            Vector3 startLocal = hologramAnchor.InverseTransformPoint(startWorld);

            float dur = Mathf.Max(0.2f, _cfg.snapFlyDurationSec);
            solidGo.transform.localPosition = startLocal;
            solidGo.transform.localScale = targetScale * 0.75f;

            var posMotion = LMotion.Create(startLocal, targetLocalPos, dur)
                .WithEase(Ease.OutBack)
                .BindToLocalPosition(solidGo.transform);
            var scaleMotion = LMotion.Create(targetScale * 0.75f, targetScale, dur)
                .WithEase(Ease.OutBack)
                .BindToLocalScale(solidGo.transform);

            yield return new WaitForSeconds(dur);
            if (posMotion.IsActive()) posMotion.Complete();
            if (scaleMotion.IsActive()) scaleMotion.Complete();

            solidGo.transform.localPosition = targetLocalPos;
            solidGo.transform.localScale = targetScale;
            ProceduralSfx.PlayAssemblySnap();
            vfxLibrary?.SpawnImpactSpark(solidGo.transform.position, Vector3.up);

            if (_holoSlots.TryGetValue(partId, out var holoGo) && holoGo != null)
            {
                holoGo.SetActive(false);
            }
            _solidParts[partId] = solidGo;

            var inv = economyRoot.Inventory;
            inv.MarkPartAssembled(partId);
            int assembledCount = inv.CountAssembledInBlueprint(blueprintId);
            int totalRequired = GameEnumExtensions.GetBlueprintParts(blueprintId).Length;

            eventBus?.PublishPartAssembled(new PartAssembledEvent
            {
                PartId = partId,
                BlueprintId = blueprintId,
                AssembledCount = assembledCount,
                TotalRequired = totalRequired
            });

            if (assembledCount >= totalRequired)
            {
                yield return StartCoroutine(CompleteBlueprintRoutine(blueprintId));
            }
            else
            {
                eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
                {
                    Text = $"'{partId.ToDisplayName()}' 장착 완료! ({blueprintId.ToDisplayName()} {assembledCount}/{totalRequired})",
                    IsWarning = false
                });
            }

            _isSnapping = false;
        }

        private IEnumerator CompleteBlueprintRoutine(EquipmentBlueprintId blueprintId)
        {
            ProceduralSfx.PlayCompletionFanfare();
            float elapsed = 0f;
            float dur = Mathf.Max(0.3f, _cfg.completionFlashDurationSec);
            Vector3 baseScale = hologramAnchor.localScale;
            while (elapsed < dur)
            {
                elapsed += Time.deltaTime;
                float pulse = 1f + Mathf.Sin(elapsed * 22f) * 0.08f;
                hologramAnchor.localScale = baseScale * pulse;
                yield return null;
            }
            hologramAnchor.localScale = baseScale;

            trophyWall?.UnlockTrophy(blueprintId);
            eventBus?.PublishEquipmentCompleted(new EquipmentCompletedEvent { BlueprintId = blueprintId });
            eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
            {
                Text = $"[{blueprintId.ToDisplayName()}] 완성! 뒷벽 진열장에 트로피 전시 및 기능 해금 완료!",
                IsWarning = false
            });

            yield return new WaitForSeconds(1.2f);
            ClearVisuals();
            _blueprintShown = false;
        }

        private void ClearVisuals()
        {
            foreach (var kv in _holoSlots) if (kv.Value != null) Destroy(kv.Value);
            foreach (var kv in _solidParts) if (kv.Value != null) Destroy(kv.Value);
            _holoSlots.Clear();
            _solidParts.Clear();
        }

        private static void GetSlotSpec(ExosuitPartId partId, out PrimitiveType shape, out Vector3 localPos, out Vector3 localScale, out Color solidColor)
        {
            switch (partId)
            {
                case ExosuitPartId.DetectorCoil:
                    shape = PrimitiveType.Cylinder;
                    localPos = new Vector3(0f, 0.25f, 0f);
                    localScale = new Vector3(0.75f, 0.09f, 0.75f);
                    solidColor = new Color(0.24f, 0.30f, 0.36f);
                    break;
                case ExosuitPartId.DetectorCore:
                    shape = PrimitiveType.Cylinder;
                    localPos = new Vector3(0f, 0.56f, 0f);
                    localScale = new Vector3(0.46f, 0.22f, 0.46f);
                    solidColor = new Color(0.14f, 0.85f, 1.0f);
                    break;
                case ExosuitPartId.DetectorLens:
                    shape = PrimitiveType.Sphere;
                    localPos = new Vector3(0f, 0.90f, 0f);
                    localScale = Vector3.one * 0.34f;
                    solidColor = new Color(0.86f, 0.98f, 1.0f);
                    break;
                case ExosuitPartId.Legs:
                    shape = PrimitiveType.Cube;
                    localPos = new Vector3(0f, 0.38f, 0f);
                    localScale = new Vector3(0.44f, 0.52f, 0.30f);
                    solidColor = new Color(0.32f, 0.36f, 0.42f);
                    break;
                case ExosuitPartId.ChestArmor:
                    shape = PrimitiveType.Capsule;
                    localPos = new Vector3(0f, 0.92f, 0f);
                    localScale = new Vector3(0.48f, 0.36f, 0.34f);
                    solidColor = new Color(0.95f, 0.66f, 0.18f);
                    break;
                case ExosuitPartId.OxygenBackpack:
                    shape = PrimitiveType.Cube;
                    localPos = new Vector3(0f, 0.94f, -0.26f);
                    localScale = new Vector3(0.34f, 0.44f, 0.18f);
                    solidColor = new Color(0.22f, 0.72f, 0.52f);
                    break;
                case ExosuitPartId.HelmetVisor:
                    shape = PrimitiveType.Sphere;
                    localPos = new Vector3(0f, 1.42f, 0f);
                    localScale = Vector3.one * 0.30f;
                    solidColor = new Color(0.16f, 0.92f, 1.0f);
                    break;
                case ExosuitPartId.PileBunkerArm:
                default:
                    shape = PrimitiveType.Cylinder;
                    localPos = new Vector3(0.38f, 0.88f, 0.08f);
                    localScale = new Vector3(0.18f, 0.32f, 0.18f);
                    solidColor = new Color(0.92f, 0.40f, 0.14f);
                    break;
            }
        }
    }
}
