using System.Collections;
using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;
using VolcanoBunker.World;

namespace VolcanoBunker.Player
{
    /// <summary>
    /// 드론 왼팔 보조 집게 추출 컨트롤러 (자석 빔 미사용).
    /// 1) 반쯤 드러난 파츠 근처에서 E 입력 -> 0.6초간 집게로 움켜쥐고 부르르 떨며 힘을 줌.
    /// 2) 흙먼지 파티클과 함께 '뽕!' 뽑혀 올라옴.
    /// 3) 공중에서 0.8초간 반짝이며 회전한 뒤 드론 적재함(미복원 파츠 슬롯)으로 수납.
    /// </summary>
    public class ClawExtractionController : MonoBehaviour
    {
        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public GameEconomyRoot economyRoot;
        public SubsurfacePartDiscovery partDiscovery;
        public Transform leftClawPivot;
        public Transform leftPincherA;
        public Transform leftPincherB;
        public VolcanoVfxLibrary vfxLibrary;

        private ClawExtractionConfigDto _cfg = new ClawExtractionConfigDto();
        private Vector3 _clawRestLocalPos;
        private Quaternion _clawRestLocalRot = Quaternion.identity;
        private SubsurfacePartNode _nearbyPart;
        private bool _controllerActive;
        private bool _isExtracting;

        public bool IsExtracting => _isExtracting;
        public bool HasTargetInRange => _nearbyPart != null;

        private void Awake()
        {
            if (config != null)
            {
                config.EnsureLoaded();
                _cfg = config.OverhaulCoreLoop.clawExtraction;
            }
            if (leftClawPivot != null)
            {
                _clawRestLocalPos = leftClawPivot.localPosition;
                _clawRestLocalRot = leftClawPivot.localRotation;
            }
        }

        public void SetActive(bool active)
        {
            _controllerActive = active;
            if (!active && !_isExtracting)
            {
                _nearbyPart = null;
                ResetClawPose();
            }
        }

        private void Update()
        {
            if (!_controllerActive || _isExtracting || partDiscovery == null) return;

            var candidate = partDiscovery.GetNearestExposedPart(transform.position, _cfg.interactRangeMeters);
            if (candidate != _nearbyPart)
            {
                _nearbyPart = candidate;
                if (_nearbyPart != null)
                {
                    eventBus?.PublishInteractionFocusChanged(new InteractionFocusChangedEvent
                    {
                        TargetId = _nearbyPart.partId.ToString(),
                        Prompt = $"[E] 왼팔 집게로 파츠 추출 ({_nearbyPart.displayName})",
                        Blocked = false
                    });
                }
                else
                {
                    eventBus?.PublishInteractionFocusChanged(new InteractionFocusChangedEvent
                    {
                        TargetId = null,
                        Prompt = null,
                        Blocked = false
                    });
                }
            }

            if (_nearbyPart != null && Input.GetKeyDown(KeyCode.E))
            {
                StartCoroutine(ExtractRoutine(_nearbyPart));
            }
        }

        private IEnumerator ExtractRoutine(SubsurfacePartNode node)
        {
            _isExtracting = true;
            _nearbyPart = null;
            node.BeginClawExtraction();

            eventBus?.PublishInteractionFocusChanged(new InteractionFocusChangedEvent
            {
                TargetId = node.partId.ToString(),
                Prompt = "집게 추출 중...",
                Blocked = true
            });

            Vector3 startPartPos = node.transform.position;
            ProceduralSfx.PlayClawStrain();

            // 1단계: 0.6초간 집게가 파츠를 움켜쥐고 부르르 떨며 힘을 주는 모션
            float strainTimer = 0f;
            float strainDuration = Mathf.Max(0.2f, _cfg.pullStrainDurationSec);
            while (strainTimer < strainDuration)
            {
                strainTimer += Time.deltaTime;
                float t = Mathf.Clamp01(strainTimer / strainDuration);
                float shakeX = Mathf.Sin(strainTimer * _cfg.strainShakeHz) * _cfg.strainShakeAmpMeters;
                float shakeY = Mathf.Cos(strainTimer * _cfg.strainShakeHz * 1.3f) * _cfg.strainShakeAmpMeters * 0.6f;

                if (leftClawPivot != null)
                {
                    leftClawPivot.localPosition = _clawRestLocalPos + new Vector3(shakeX, shakeY - 0.14f * t, 0.24f);
                    leftClawPivot.localRotation = _clawRestLocalRot * Quaternion.Euler(22f * t, 0f, 0f);
                }
                SetPincherAngle(Mathf.Lerp(28f, 6f, Mathf.Clamp01(t * 2.5f)));

                node.transform.position = startPartPos + new Vector3(shakeX, 0.04f * t + shakeY, 0f);
                yield return null;
            }

            // 2단계: 흙먼지 파티클 버스트 + '뽕!' 효과음 + 위로 뽑혀 올라옴
            ProceduralSfx.PlayClawPop();
            if (vfxLibrary != null) vfxLibrary.SpawnRockDust(startPartPos);
            else SpawnDirtDustBurst(startPartPos);

            // 3단계: 0.8초간 공중에서 반짝이며 회전한 뒤 적재함(미복원 파츠 슬롯) 수납
            Vector3 liftedPos = startPartPos + Vector3.up * _cfg.showcaseLiftMeters;
            float showTimer = 0f;
            float showDuration = Mathf.Max(0.2f, _cfg.showcaseDurationSec);
            while (showTimer < showDuration)
            {
                float dt = Time.deltaTime;
                showTimer += dt;
                float t = Mathf.Clamp01(showTimer / showDuration);
                float popEase = 1f - Mathf.Pow(1f - t, 3f);

                if (leftClawPivot != null)
                {
                    leftClawPivot.localPosition = Vector3.Lerp(
                        _clawRestLocalPos + new Vector3(0f, -0.14f, 0.24f),
                        _clawRestLocalPos + new Vector3(0f, 0.12f, 0.10f),
                        popEase);
                    leftClawPivot.localRotation = _clawRestLocalRot * Quaternion.Euler(Mathf.Lerp(22f, -15f, popEase), 0f, 0f);
                }
                SetPincherAngle(Mathf.Lerp(6f, 28f, popEase));

                node.transform.position = Vector3.Lerp(startPartPos, liftedPos, Mathf.Clamp01(t * 2.4f));
                node.transform.Rotate(Vector3.up, _cfg.showcaseRotateDegPerSec * dt, Space.World);
                yield return null;
            }

            // 드론 적재함 수납
            economyRoot?.Cargo?.TryAddPart(node.partId);
            eventBus?.PublishPartExtracted(new PartExtractedEvent
            {
                PartId = node.partId,
                DisplayName = node.displayName
            });
            eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
            {
                Text = $"'{node.displayName}' 추출 완료! 벙커로 귀환해 360° 복원 작업대에서 껍질을 제거하세요.",
                IsWarning = false
            });

            node.MarkCollected();
            ResetClawPose();
            eventBus?.PublishInteractionFocusChanged(new InteractionFocusChangedEvent { TargetId = null, Prompt = null, Blocked = false });
            _isExtracting = false;
        }

        private void ResetClawPose()
        {
            if (leftClawPivot != null)
            {
                leftClawPivot.localPosition = _clawRestLocalPos;
                leftClawPivot.localRotation = _clawRestLocalRot;
            }
            SetPincherAngle(24f);
        }

        private void SetPincherAngle(float deg)
        {
            if (leftPincherA != null) leftPincherA.localRotation = Quaternion.Euler(0f, deg, 0f);
            if (leftPincherB != null) leftPincherB.localRotation = Quaternion.Euler(0f, -deg, 0f);
        }

        private static void SpawnDirtDustBurst(Vector3 pos)
        {
            var rng = new System.Random();
            for (int i = 0; i < 10; i++)
            {
                var p = GameObject.CreatePrimitive(PrimitiveType.Sphere);
                p.name = "DirtDust";
                p.transform.position = pos + Vector3.up * 0.08f;
                p.transform.localScale = Vector3.one * (0.09f + (float)rng.NextDouble() * 0.08f);
                var col = p.GetComponent<Collider>();
                if (col != null) Destroy(col);
                var mr = p.GetComponent<MeshRenderer>();
                if (mr != null)
                {
                    mr.material.color = new Color(0.72f, 0.54f, 0.35f);
                }
                var puff = p.AddComponent<SimpleBurstParticle>();
                float ang = (float)(rng.NextDouble() * Mathf.PI * 2.0);
                float spd = 1.4f + (float)rng.NextDouble() * 1.6f;
                puff.velocity = new Vector3(Mathf.Cos(ang) * spd, 1.8f + (float)rng.NextDouble() * 1.4f, Mathf.Sin(ang) * spd);
                puff.lifetime = 0.45f;
            }
        }
    }

    public class SimpleBurstParticle : MonoBehaviour
    {
        public Vector3 velocity;
        public float lifetime = 0.45f;
        private float _age;
        private Vector3 _initialScale;

        private void Start()
        {
            _initialScale = transform.localScale;
        }

        private void Update()
        {
            float dt = Time.deltaTime;
            _age += dt;
            velocity.y -= 9.8f * dt;
            transform.position += velocity * dt;
            float t = Mathf.Clamp01(_age / Mathf.Max(0.05f, lifetime));
            transform.localScale = _initialScale * (1f - t);
            if (_age >= lifetime) Destroy(gameObject);
        }
    }
}
