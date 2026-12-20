using UnityEngine;
using VolcanoBunker.Data;

namespace VolcanoBunker.World
{
    /// <summary>
    /// 매몰된 파츠 노드.
    /// - 초기 완전 매몰 상태: Renderer와 Collider가 비활성화되어 맵을 훑어봐도 보이지 않는다.
    /// - 덮개 셀이 50% 이상 걷히면 땅에 반쯤 드러난 상태(IsExposedForClaw)가 되며, 왼팔 집게(E)로 뽑아 올려야 한다.
    /// - 탐지기 소나 파동에 걸리면 1.5초간 돌 너머 청록색 실루엣/방향 핑이 반짝인다.
    /// </summary>
    public class SubsurfacePartNode : MonoBehaviour
    {
        public ExosuitPartId partId;
        public string displayName;
        public bool isEarlyPart;
        public bool isExposedForClaw;
        public bool isBeingExtracted;
        public bool isCollected;

        public Vector3 basePosition;
        public float exposedRiseMeters = 0.14f;
        public float riseDurationSec = 0.45f;

        private float _revealElapsed;
        private MeshRenderer _renderer;
        private Collider _collider;
        private GameObject _pingBeacon;
        private float _pingTimer;
        private float _pingDuration = 1.5f;

        public bool IsHiddenUnderCrust => !isExposedForClaw && !isBeingExtracted && !isCollected;

        public void Initialize(ExosuitPartId id, string nameStr, bool earlyPart, Vector3 worldPos, bool visibleHintBeforeUncover = false)
        {
            partId = id;
            displayName = nameStr;
            isEarlyPart = earlyPart;
            basePosition = worldPos;
            isExposedForClaw = false;
            isBeingExtracted = false;
            isCollected = false;

            transform.position = worldPos + Vector3.down * 0.18f;
            _renderer = GetComponent<MeshRenderer>();
            _collider = GetComponent<Collider>();

            // 탐지기 완성 이후 파츠는 물론 초반 파츠도 돌 아래 완전 매몰(Renderer 비활성화) — 돌을 걷어내거나 소나로만 확인
            if (_renderer != null) _renderer.enabled = visibleHintBeforeUncover;
            if (_collider != null) _collider.enabled = false;

            Color c = earlyPart ? new Color(0.20f, 0.88f, 1.0f) : new Color(0.95f, 0.68f, 0.20f);
            SetColor(c);
            CreatePingBeacon();
        }

        private void CreatePingBeacon()
        {
            if (_pingBeacon != null) return;
            _pingBeacon = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            _pingBeacon.name = $"SonarPing_{partId}";
            _pingBeacon.transform.SetParent(transform.parent, true);
            _pingBeacon.transform.position = basePosition + Vector3.up * 0.9f;
            _pingBeacon.transform.localScale = new Vector3(0.42f, 0.95f, 0.42f);
            var col = _pingBeacon.GetComponent<Collider>();
            if (col != null) Destroy(col);

            var mr = _pingBeacon.GetComponent<MeshRenderer>();
            if (mr != null)
            {
                Shader shader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Standard");
                var mat = new Material(shader);
                Color pingColor = new Color(0.10f, 0.95f, 1.0f, 0.62f);
                mat.color = pingColor;
                if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", pingColor);
                if (mat.HasProperty("_Surface")) mat.SetFloat("_Surface", 1f);
                mat.renderQueue = 3000;
                mr.material = mat;
            }
            _pingBeacon.SetActive(false);
        }

        /// <summary>덮개 셀이 기준 비율(0.5) 이상 제거되었을 때 반쯤 드러남 상태로 전환.</summary>
        public bool ExposeForClaw()
        {
            if (isExposedForClaw || isBeingExtracted || isCollected) return false;
            isExposedForClaw = true;
            _revealElapsed = 0f;
            if (_renderer != null) _renderer.enabled = true;
            if (_collider != null) _collider.enabled = true;
            if (_pingBeacon != null) _pingBeacon.SetActive(false);
            _pingTimer = 0f;
            return true;
        }

        /// <summary>탐지기 소나 파동 감지 시 지정 시간(기본 1.5초) 동안 돌 너머 실루엣/비콘 핑을 점멸.</summary>
        public void TriggerSonarPing(float durationSec)
        {
            if (isCollected || isBeingExtracted) return;
            _pingDuration = Mathf.Max(0.2f, durationSec);
            _pingTimer = _pingDuration;
            if (_pingBeacon != null)
            {
                _pingBeacon.SetActive(true);
            }
        }

        public void BeginClawExtraction()
        {
            isBeingExtracted = true;
            if (_collider != null) _collider.enabled = false;
            if (_renderer != null) _renderer.enabled = true;
            if (_pingBeacon != null) _pingBeacon.SetActive(false);
        }

        public void MarkCollected()
        {
            if (isCollected) return;
            isCollected = true;
            isBeingExtracted = false;
            isExposedForClaw = false;
            if (_collider != null) _collider.enabled = false;
            if (_renderer != null) _renderer.enabled = false;
            if (_pingBeacon != null) _pingBeacon.SetActive(false);
            gameObject.SetActive(false);
        }

        private void Update()
        {
            float dt = Mathf.Min(Time.deltaTime, 0.1f);

            if (isExposedForClaw && !isBeingExtracted && !isCollected && _revealElapsed < riseDurationSec)
            {
                _revealElapsed += dt;
                float t = Mathf.Clamp01(_revealElapsed / riseDurationSec);
                float ease = 1f - Mathf.Pow(1f - t, 3f);
                transform.position = Vector3.Lerp(basePosition + Vector3.down * 0.18f, basePosition + Vector3.up * exposedRiseMeters, ease);
            }

            if (_pingTimer > 0f && _pingBeacon != null)
            {
                _pingTimer -= dt;
                float pulse = 0.72f + Mathf.Sin(Time.time * 14f) * 0.28f;
                float height = Mathf.Lerp(0.15f, 1.0f, Mathf.Clamp01(_pingTimer / _pingDuration));
                _pingBeacon.transform.localScale = new Vector3(0.42f * pulse, height, 0.42f * pulse);
                _pingBeacon.transform.position = basePosition + Vector3.up * (height + 0.12f);
                if (_pingTimer <= 0f)
                {
                    _pingBeacon.SetActive(false);
                }
            }
        }

        private void SetColor(Color c)
        {
            if (_renderer == null) _renderer = GetComponent<MeshRenderer>();
            if (_renderer != null)
            {
                _renderer.material.color = c;
                if (_renderer.material.HasProperty("_BaseColor")) _renderer.material.SetColor("_BaseColor", c);
                if (_renderer.material.HasProperty("_EmissionColor"))
                {
                    _renderer.material.EnableKeyword("_EMISSION");
                    _renderer.material.SetColor("_EmissionColor", c * 0.35f);
                }
            }
        }
    }
}
