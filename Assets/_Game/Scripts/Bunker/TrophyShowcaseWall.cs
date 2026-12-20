using UnityEngine;
using VolcanoBunker.Data;

namespace VolcanoBunker.Bunker
{
    /// <summary>
    /// 뒷벽 진열 벽면 (TrophyShowcaseWall).
    /// 조립 완료된 장비/트로피를 격자 선반에 실물 3D 모델로 영구 전시하고 LED 불을 점등한다.
    /// </summary>
    public class TrophyShowcaseWall : MonoBehaviour
    {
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
            if (blueprintId == EquipmentBlueprintId.Detector && _detectorTrophy == null && detectorTrophyAnchor != null)
            {
                _detectorTrophy = BuildDetectorTrophy(detectorTrophyAnchor);
                SetLedColor(detectorLedRenderer, new Color(0.10f, 0.95f, 1.0f), true);
            }
            else if (blueprintId == EquipmentBlueprintId.Exosuit && _exosuitTrophy == null && exosuitTrophyAnchor != null)
            {
                _exosuitTrophy = BuildExosuitTrophy(exosuitTrophyAnchor);
                SetLedColor(exosuitLedRenderer, new Color(1.0f, 0.72f, 0.16f), true);
            }
        }

        private static GameObject BuildDetectorTrophy(Transform anchor)
        {
            var root = new GameObject("Trophy_Detector");
            root.transform.SetParent(anchor, false);
            root.transform.localPosition = Vector3.up * 0.35f;

            CreateSolidPart("Core", root.transform, PrimitiveType.Cylinder, Vector3.zero, new Vector3(0.38f, 0.18f, 0.38f), new Color(0.16f, 0.86f, 1.0f));
            CreateSolidPart("Lens", root.transform, PrimitiveType.Sphere, new Vector3(0f, 0.22f, 0f), Vector3.one * 0.24f, new Color(0.85f, 0.98f, 1.0f));
            CreateSolidPart("Coil", root.transform, PrimitiveType.Cylinder, new Vector3(0f, -0.18f, 0f), new Vector3(0.48f, 0.08f, 0.48f), new Color(0.24f, 0.30f, 0.36f));
            return root;
        }

        private static GameObject BuildExosuitTrophy(Transform anchor)
        {
            var root = new GameObject("Trophy_Exosuit");
            root.transform.SetParent(anchor, false);
            root.transform.localPosition = Vector3.up * 0.48f;

            CreateSolidPart("Chest", root.transform, PrimitiveType.Capsule, new Vector3(0f, 0.12f, 0f), new Vector3(0.34f, 0.28f, 0.26f), new Color(0.96f, 0.66f, 0.18f));
            CreateSolidPart("Helmet", root.transform, PrimitiveType.Sphere, new Vector3(0f, 0.50f, 0f), Vector3.one * 0.22f, new Color(0.18f, 0.92f, 1.0f));
            CreateSolidPart("Legs", root.transform, PrimitiveType.Cube, new Vector3(0f, -0.25f, 0f), new Vector3(0.28f, 0.34f, 0.20f), new Color(0.32f, 0.36f, 0.40f));
            return root;
        }

        private static void CreateSolidPart(string name, Transform parent, PrimitiveType type, Vector3 pos, Vector3 scale, Color color)
        {
            var go = GameObject.CreatePrimitive(type);
            go.name = name;
            go.transform.SetParent(parent, false);
            go.transform.localPosition = pos;
            go.transform.localScale = scale;
            var col = go.GetComponent<Collider>();
            if (col != null) Destroy(col);
            var mr = go.GetComponent<MeshRenderer>();
            if (mr != null)
            {
                mr.material.color = color;
                if (mr.material.HasProperty("_BaseColor")) mr.material.SetColor("_BaseColor", color);
                if (mr.material.HasProperty("_EmissionColor"))
                {
                    mr.material.EnableKeyword("_EMISSION");
                    mr.material.SetColor("_EmissionColor", color * 0.32f);
                }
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
                    renderer.material.SetColor("_EmissionColor", color * 1.4f);
                }
                else
                {
                    renderer.material.SetColor("_EmissionColor", Color.black);
                }
            }
        }
    }
}
