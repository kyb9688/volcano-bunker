using UnityEngine;
using VolcanoBunker.Data;

namespace VolcanoBunker.Bunker
{
    /// <summary>
    /// 뒷벽 진열 벽면 (TrophyShowcaseWall).
    /// 조립 완료된 장비를 격자 선반에 KayKit 실물 3D 트로피 모델로 영구 전시하고 LED를 점등한다.
    /// </summary>
    public class TrophyShowcaseWall : MonoBehaviour
    {
        [Header("References")]
        public VolcanoGameConfigSO config;

        [Header("Shelf Slots")]
        public Transform detectorTrophyAnchor;
        public MeshRenderer detectorLedRenderer;

        public Transform exosuitTrophyAnchor;
        public MeshRenderer exosuitLedRenderer;

        private GameObject _detectorTrophy;
        private GameObject _exosuitTrophy;

        private void Start()
        {
            SetLedColor(detectorLedRenderer, new Color(0.18f, 0.22f, 0.26f), false);
            SetLedColor(exosuitLedRenderer, new Color(0.18f, 0.22f, 0.26f), false);
        }

        private void Update()
        {
            if (_detectorTrophy != null) _detectorTrophy.transform.Rotate(Vector3.up, 28f * Time.deltaTime, Space.World);
            if (_exosuitTrophy != null) _exosuitTrophy.transform.Rotate(Vector3.up, 22f * Time.deltaTime, Space.World);
        }

        public void UnlockTrophy(EquipmentBlueprintId blueprintId)
        {
            var catalog = config != null ? config.kayKitVisuals : null;

            if (blueprintId == EquipmentBlueprintId.Detector && _detectorTrophy == null && detectorTrophyAnchor != null)
            {
                if (catalog != null && catalog.detectorTrophyPrefab != null)
                {
                    _detectorTrophy = KayKitVisualCatalog.InstantiateNormalized(
                        catalog.detectorTrophyPrefab, detectorTrophyAnchor, Vector3.up * 0.42f, 0.92f,
                        catalog.accentCyanMaterial ?? catalog.spaceBaseMaterial, true, true);
                }
                else
                {
                    _detectorTrophy = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
                    _detectorTrophy.transform.SetParent(detectorTrophyAnchor, false);
                    _detectorTrophy.transform.localPosition = Vector3.up * 0.35f;
                    _detectorTrophy.transform.localScale = new Vector3(0.4f, 0.25f, 0.4f);
                }
                SetLedColor(detectorLedRenderer, new Color(0.0f, 0.94f, 1.0f), true);
            }
            else if (blueprintId == EquipmentBlueprintId.Exosuit && _exosuitTrophy == null && exosuitTrophyAnchor != null)
            {
                if (catalog != null && catalog.exosuitTrophyPrefab != null)
                {
                    _exosuitTrophy = KayKitVisualCatalog.InstantiateNormalized(
                        catalog.exosuitTrophyPrefab, exosuitTrophyAnchor, Vector3.up * 0.48f, 1.05f,
                        catalog.accentOrangeMaterial ?? catalog.spaceBaseMaterial, true, true);
                }
                else
                {
                    _exosuitTrophy = GameObject.CreatePrimitive(PrimitiveType.Capsule);
                    _exosuitTrophy.transform.SetParent(exosuitTrophyAnchor, false);
                    _exosuitTrophy.transform.localPosition = Vector3.up * 0.45f;
                    _exosuitTrophy.transform.localScale = new Vector3(0.4f, 0.4f, 0.4f);
                }
                SetLedColor(exosuitLedRenderer, new Color(1.0f, 0.40f, 0.0f), true);
            }
        }

        private static void SetLedColor(MeshRenderer renderer, Color color, bool glowing)
        {
            if (renderer == null) return;
            renderer.material.color = color;
            if (renderer.material.HasProperty("_BaseColor")) renderer.material.SetColor("_BaseColor", color);
            if (renderer.material.HasProperty("_EmissionColor"))
            {
                if (glowing)
                {
                    renderer.material.EnableKeyword("_EMISSION");
                    renderer.material.SetColor("_EmissionColor", color * 1.8f);
                }
                else
                {
                    renderer.material.SetColor("_EmissionColor", Color.black);
                }
            }
        }
    }
}
