using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;
using VolcanoBunker.World;

namespace VolcanoBunker.Player
{
    /// <summary>
    /// 탐지기 장비 및 청록색 소나 파동 시스템.
    /// - 초기 잠금: 중앙 홀로그램 조립대에서 Detector 부품 3개를 모두 조립하면 즉시 해금.
    /// - 일정 주기(원본 수식)마다 바닥으로 청록색 소나 파동(Sonar Wave)이 퍼지며,
    ///   반경 내 숨겨진 파츠들을 1.5초간 돌 너머 실루엣 핑으로 반짝이게 한다.
    /// </summary>
    public class DetectorSystem : MonoBehaviour, IEconomyUpgradeListener
    {
        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public GameStateManager stateManager;
        public SubsurfacePartDiscovery partDiscovery;
        public VolcanoVfxLibrary vfxLibrary;

        [Header("Runtime State")]
        [SerializeField] private bool isUnlocked;
        [SerializeField] private int scannerLevel = 1;
        [SerializeField] private float currentRadiusMeters = 16f;
        [SerializeField] private float currentCooldownSec = 6f;
        [SerializeField] private float cooldownRemaining;
        [SerializeField] private string lastHint = "탐지기 미장착";

        private DetectorConfigDto _cfg = new DetectorConfigDto();
        private GameObject _waveRing;
        private float _waveElapsed = -1f;
        private float _waveTargetRadius;

        public bool IsUnlocked => isUnlocked;
        public float CooldownRemaining => cooldownRemaining;
        public float CurrentCooldownSec => currentCooldownSec;
        public float CurrentRadiusMeters => currentRadiusMeters;
        public string LastHint => lastHint;

        private void Awake()
        {
            if (config != null)
            {
                config.EnsureLoaded();
                _cfg = config.OverhaulCoreLoop.detector;
            }
            RecalculateStats(1);
            CreateWaveVisual();
        }

        private void OnEnable()
        {
            if (eventBus != null)
            {
                eventBus.OnEquipmentCompleted += HandleEquipmentCompleted;
            }
        }

        private void OnDisable()
        {
            if (eventBus != null)
            {
                eventBus.OnEquipmentCompleted -= HandleEquipmentCompleted;
            }
        }

        public void ApplyUpgradeEffects(UpgradeManager upgrades)
        {
            if (upgrades == null) return;
            RecalculateStats(upgrades.LevelOf(UpgradeId.PartScannerRange));
        }

        private void RecalculateStats(int lv)
        {
            scannerLevel = Mathf.Max(1, lv);
            currentRadiusMeters = GameFormulas.EvaluateDetectorRadius(_cfg.baseRadiusMeters, _cfg.radiusStepPerLevel, scannerLevel);
            currentCooldownSec = GameFormulas.EvaluateDetectorCooldown(_cfg.baseCooldownSec, _cfg.cooldownFactorPerLevel, scannerLevel, _cfg.minCooldownSec);
        }

        private void HandleEquipmentCompleted(EquipmentCompletedEvent evt)
        {
            if (evt.BlueprintId == EquipmentBlueprintId.Detector && !isUnlocked)
            {
                isUnlocked = true;
                cooldownRemaining = 0.8f;
                lastHint = "탐지기 가동 대기 중";
                eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
                {
                    Text = "소나 탐지기 조립 완료! 다음 외부 출격 시 자동으로 청록색 소나 파동이 방출됩니다.",
                    IsWarning = false
                });
            }
        }

        private void Update()
        {
            float dt = Mathf.Min(Time.deltaTime, 0.1f);
            UpdateWaveVisual(dt);

            if (!isUnlocked || stateManager == null || stateManager.CurrentState != GameState.DRONE_SORTIE_FPV)
            {
                return;
            }

            cooldownRemaining -= dt;
            if (cooldownRemaining <= 0f)
            {
                FireSonarPulse();
                cooldownRemaining = currentCooldownSec;
            }
        }

        public void FireSonarPulse()
        {
            Vector3 origin = transform.position;
            bool revealType = scannerLevel >= _cfg.partTypeRevealMinLevel;
            int found = 0;
            string hint = "반경 내 신호 없음";

            if (partDiscovery != null)
            {
                found = partDiscovery.PingHiddenPartsInRadius(origin, currentRadiusMeters, _cfg.pingHighlightDurationSec, revealType, out hint);
            }

            lastHint = hint;
            ProceduralSfx.PlaySonarPing();
            vfxLibrary?.SpawnSonarPulse(new Vector3(origin.x, 0.16f, origin.z), currentRadiusMeters);

            _waveElapsed = 0f;
            _waveTargetRadius = currentRadiusMeters;
            if (_waveRing != null)
            {
                _waveRing.transform.position = new Vector3(origin.x, 0.14f, origin.z);
                _waveRing.SetActive(true);
            }

            eventBus?.PublishSonarWaveFired(new SonarWaveFiredEvent
            {
                Origin = origin,
                Radius = currentRadiusMeters,
                DetectedCount = found,
                NearestHint = hint
            });
        }

        private void CreateWaveVisual()
        {
            if (_waveRing != null) return;
            _waveRing = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            _waveRing.name = "DetectorSonarWave";
            _waveRing.transform.localScale = new Vector3(0.5f, 0.02f, 0.5f);
            var col = _waveRing.GetComponent<Collider>();
            if (col != null) Destroy(col);

            var mr = _waveRing.GetComponent<MeshRenderer>();
            if (mr != null)
            {
                Shader shader = Shader.Find("Universal Render Pipeline/Unlit") ?? Shader.Find("Unlit/Color") ?? Shader.Find("Standard");
                var mat = new Material(shader);
                Color c = new Color(0.08f, 0.92f, 1.0f, 0.45f);
                mat.color = c;
                if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", c);
                if (mat.HasProperty("_Surface")) mat.SetFloat("_Surface", 1f);
                mat.renderQueue = 3000;
                mr.material = mat;
            }
            _waveRing.SetActive(false);
        }

        private void UpdateWaveVisual(float dt)
        {
            if (_waveElapsed < 0f || _waveRing == null) return;
            _waveElapsed += dt;
            float dur = Mathf.Max(0.2f, _cfg.waveExpandDurationSec);
            float t = Mathf.Clamp01(_waveElapsed / dur);
            float ease = 1f - Mathf.Pow(1f - t, 2f);
            float diameter = Mathf.Lerp(0.6f, _waveTargetRadius * 2f, ease);
            _waveRing.transform.localScale = new Vector3(diameter, 0.015f, diameter);

            var mr = _waveRing.GetComponent<MeshRenderer>();
            if (mr != null)
            {
                Color c = new Color(0.08f, 0.92f, 1.0f, Mathf.Lerp(0.45f, 0.0f, t));
                mr.material.color = c;
                if (mr.material.HasProperty("_BaseColor")) mr.material.SetColor("_BaseColor", c);
            }

            if (t >= 1f)
            {
                _waveRing.SetActive(false);
                _waveElapsed = -1f;
            }
        }
    }
}
