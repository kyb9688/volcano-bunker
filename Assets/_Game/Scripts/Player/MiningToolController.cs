using LitMotion;
using LitMotion.Extensions;
using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;
using VolcanoBunker.World;

namespace VolcanoBunker.Player
{
    /// <summary>
    /// 공압 해머/치즐 타격 도구 컨트롤러 (원본 PneumaticChiselTool.ts 1:1 이식).
    /// - 공격 주기: CycleDuration(lv) = 0.75 / (1 + 0.12 * (lv - 1)) (런타임 계산)
    /// - 비대칭 4단계 타임라인: Windup -> Strike -> Hitstop -> Recovery + 입력 버퍼(0.18s)
    /// - Raycast + Tier 3(Lv.7+) 스플래시 피해 + 열부하 증가
    /// </summary>
    public class MiningToolController : MonoBehaviour, IEconomyUpgradeListener
    {
        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public Camera aimCamera;
        public Transform toolArmPivot;
        public VolcanicTileGrid tileGrid;
        public SubsurfacePartDiscovery partDiscovery;
        public DroneGaugeSystem gaugeSystem;
        public VolcanoVfxLibrary vfxLibrary;

        [Header("Runtime Stats (computed from formulas)")]
        [SerializeField] private int powerLevel = 1;
        [SerializeField] private int speedLevel = 1;
        [SerializeField] private int chiselTier = 1;
        [SerializeField] private float damage = 10f;
        [SerializeField] private float hitsPerSec = 1.3333f;
        [SerializeField] private float cycleDurationSec = 0.75f;
        [SerializeField] private HammerPhase phase = HammerPhase.Ready;

        private ChiselHarvestConfigDto _cfg = new ChiselHarvestConfigDto();
        private float _baseHitsPerSec = 1f / 0.75f;
        private float _phaseTimer;
        private float _phaseDuration;
        private bool _toolEnabled;
        private bool _held;
        private bool _buffered;
        private Quaternion _armRestRot = Quaternion.identity;
        private MotionHandle _armMotion;

        private VolcanicCrustCell _aimedCell;
        private Vector3 _aimedHitPoint;
        private Vector3 _aimedHitNormal = Vector3.up;

        public float Damage => damage;
        public float CycleDurationSec => cycleDurationSec;
        public int ChiselTier => chiselTier;
        public HammerPhase Phase => phase;

        private void Awake()
        {
            if (config != null)
            {
                config.EnsureLoaded();
                _cfg = config.ChiselHarvest;
            }
            if (toolArmPivot != null)
            {
                _armRestRot = toolArmPivot.localRotation;
            }
            RecalculateStats(1, 1);
        }

        public void SetToolEnabled(bool enabled)
        {
            _toolEnabled = enabled;
            if (!enabled)
            {
                _held = false;
                _buffered = false;
                phase = HammerPhase.Ready;
                _aimedCell = null;
                CancelArmMotion();
                if (toolArmPivot != null) toolArmPivot.localRotation = _armRestRot;
                eventBus?.PublishStrikeTargetChanged(new StrikeTargetChangedEvent { TargetId = null, Kind = StrikeTargetKind.None });
            }
        }

        private void OnDisable()
        {
            CancelArmMotion();
        }

        private void CancelArmMotion()
        {
            if (_armMotion.IsActive()) _armMotion.Cancel();
        }

        public void ApplyUpgradeEffects(UpgradeManager upgrades)
        {
            if (upgrades == null) return;
            RecalculateStats(upgrades.LevelOf(UpgradeId.ChiselPower), upgrades.LevelOf(UpgradeId.ChiselAttackSpeed));
        }

        private void RecalculateStats(int pLv, int sLv)
        {
            powerLevel = Mathf.Max(1, pLv);
            speedLevel = Mathf.Max(1, sLv);

            if (config != null)
            {
                var pDef = config.FindUpgrade(UpgradeId.ChiselPower);
                var sDef = config.FindUpgrade(UpgradeId.ChiselAttackSpeed);
                float baseDmg = pDef != null ? pDef.baseValue : 10f;
                float dmgFactor = pDef != null ? pDef.factorOrStep : 0.35f;
                damage = GameFormulas.EvaluateLinearMultiplier(baseDmg, dmgFactor, powerLevel);

                float baseCycle = (sDef != null && sDef.baseCycleDurationSec > 0f) ? sDef.baseCycleDurationSec : 0.75f;
                float spdFactor = sDef != null ? sDef.factorOrStep : 0.12f;
                _baseHitsPerSec = 1f / baseCycle;
                cycleDurationSec = GameFormulas.EvaluateCycleDuration(baseCycle, spdFactor, speedLevel);
                hitsPerSec = GameFormulas.EvaluateCycleRate(baseCycle, spdFactor, speedLevel);
            }
            else
            {
                damage = GameFormulas.EvaluateLinearMultiplier(10f, 0.35f, powerLevel);
                _baseHitsPerSec = 1f / 0.75f;
                cycleDurationSec = GameFormulas.EvaluateCycleDuration(0.75f, 0.12f, speedLevel);
                hitsPerSec = 1f / cycleDurationSec;
            }

            chiselTier = GameFormulas.EvaluateChiselTier(
                powerLevel,
                _cfg.tierEvolution.tier2UnlockPowerLevel,
                _cfg.tierEvolution.tier3UnlockPowerLevel);
        }

        private void Update()
        {
            if (!_toolEnabled) return;

            UpdateAimTarget();
            HandleInput();
            StepTimeline(Time.deltaTime);
            UpdateArmVisual();
        }

        private void HandleInput()
        {
            bool pressedDown = Input.GetMouseButtonDown(0);
            _held = Input.GetMouseButton(0);

            if (pressedDown)
            {
                if (phase == HammerPhase.Ready)
                {
                    BeginSwing();
                }
                else if (phase == HammerPhase.Recovery)
                {
                    float remaining = Mathf.Max(0f, _phaseDuration - _phaseTimer);
                    if (GameFormulas.IsWithinInputBuffer(remaining, _cfg.hammerTimeline.inputBufferSec))
                    {
                        _buffered = true;
                    }
                }
            }
            else if (_held && phase == HammerPhase.Ready)
            {
                BeginSwing();
            }
        }

        private void BeginSwing()
        {
            _buffered = false;
            var tl = GameFormulas.EvaluateHammerTimeline(hitsPerSec, _baseHitsPerSec, _cfg.hammerTimeline, HammerOutcome.Crack);
            phase = HammerPhase.Windup;
            _phaseTimer = 0f;
            _phaseDuration = tl.WindupSec;
            AnimateArmRotation(-38f, _phaseDuration, Ease.OutQuad);
        }

        private void StepTimeline(float dt)
        {
            if (phase == HammerPhase.Ready) return;
            _phaseTimer += dt;
            if (_phaseTimer < _phaseDuration) return;

            var tl = GameFormulas.EvaluateHammerTimeline(hitsPerSec, _baseHitsPerSec, _cfg.hammerTimeline, HammerOutcome.Crack);

            switch (phase)
            {
                case HammerPhase.Windup:
                    phase = HammerPhase.Strike;
                    _phaseTimer = 0f;
                    _phaseDuration = tl.StrikeSec;
                    AnimateArmRotation(48f, _phaseDuration, Ease.InExpo);
                    break;
                case HammerPhase.Strike:
                    var outcome = ExecuteStrikeImpact();
                    var outcomeTl = GameFormulas.EvaluateHammerTimeline(hitsPerSec, _baseHitsPerSec, _cfg.hammerTimeline, outcome);
                    if (outcomeTl.HitstopSec > 0f)
                    {
                        phase = HammerPhase.Hitstop;
                        _phaseTimer = 0f;
                        _phaseDuration = outcomeTl.HitstopSec;
                    }
                    else
                    {
                        phase = HammerPhase.Recovery;
                        _phaseTimer = 0f;
                        _phaseDuration = outcomeTl.RecoverySec;
                        AnimateArmRotation(0f, _phaseDuration, Ease.OutBack);
                    }
                    break;
                case HammerPhase.Hitstop:
                    phase = HammerPhase.Recovery;
                    _phaseTimer = 0f;
                    _phaseDuration = tl.RecoverySec;
                    AnimateArmRotation(0f, _phaseDuration, Ease.OutBack);
                    break;
                case HammerPhase.Recovery:
                    phase = HammerPhase.Ready;
                    _phaseTimer = 0f;
                    _phaseDuration = 0f;
                    if (_buffered || _held)
                    {
                        BeginSwing();
                    }
                    break;
            }
        }

        private void UpdateAimTarget()
        {
            _aimedCell = null;
            if (aimCamera == null) return;

            float maxReach = _cfg.targeting.maxReachMeters;
            Ray ray = new Ray(aimCamera.transform.position, aimCamera.transform.forward);

            if (TryFindTarget(ray, maxReach, out RaycastHit hit))
            {
                PublishHit(hit);
                return;
            }

            // 수평 시선 보정 (바닥을 살짝 내려다보지 않아도 발앞 타일을 타격 가능)
            Vector3 tiltedDir = Quaternion.AngleAxis(_cfg.targeting.horizonAssistDownwardOffsetDeg, aimCamera.transform.right) * aimCamera.transform.forward;
            Ray assistRay = new Ray(aimCamera.transform.position, tiltedDir);
            if (TryFindTarget(assistRay, maxReach + 0.4f, out RaycastHit assistHit))
            {
                PublishHit(assistHit);
                return;
            }

            eventBus?.PublishStrikeTargetChanged(new StrikeTargetChangedEvent
            {
                TargetId = null,
                DistanceMeters = 0f,
                Kind = StrikeTargetKind.None,
                HpRatio = 0f
            });
        }

        private bool TryFindTarget(Ray ray, float reach, out RaycastHit hit)
        {
            if (Physics.Raycast(ray, out hit, reach))
            {
                var cell = hit.collider.GetComponentInParent<VolcanicCrustCell>();
                if (cell != null && !cell.IsCleared)
                {
                    _aimedCell = cell;
                    return true;
                }
            }
            return false;
        }

        private void PublishHit(RaycastHit hit)
        {
            _aimedHitPoint = hit.point;
            _aimedHitNormal = hit.normal;
            if (_aimedCell != null)
            {
                eventBus?.PublishStrikeTargetChanged(new StrikeTargetChangedEvent
                {
                    TargetId = _aimedCell.tileId,
                    DistanceMeters = hit.distance,
                    Kind = _aimedCell.IsSpecial ? StrikeTargetKind.Special : StrikeTargetKind.Tile,
                    HpRatio = _aimedCell.maxHp > 0f ? _aimedCell.currentHp / _aimedCell.maxHp : 0f
                });
            }
        }

        private HammerOutcome ExecuteStrikeImpact()
        {
            gaugeSystem?.AddActionHeat();

            if (_aimedCell != null && !_aimedCell.IsCleared)
            {
                ProceduralSfx.PlayChiselTap();
                Vector3 impactPos = _aimedHitPoint != Vector3.zero ? _aimedHitPoint : _aimedCell.transform.position;
                vfxLibrary?.SpawnImpactSpark(impactPos, _aimedHitNormal);
                StrikeTargetKind kind = _aimedCell.IsSpecial ? StrikeTargetKind.Special : StrikeTargetKind.Tile;
                var res = _aimedCell.ApplyDamage(damage, chiselTier);

                if (res.Outcome == HammerOutcome.Blocked)
                {
                    eventBus?.PublishBunkerNotice(new BunkerNoticeEvent { Text = "상위 치즐 출력 업그레이드가 필요합니다!", IsWarning = true });
                }
                else if (chiselTier >= 3 && tileGrid != null)
                {
                    ApplyTier3Splash(impactPos, _aimedCell);
                }

                eventBus?.PublishHammerImpact(new HammerImpactEvent
                {
                    Outcome = res.Outcome,
                    TargetKind = kind,
                    Damage = res.AppliedDamage
                });
                return res.Outcome;
            }

            eventBus?.PublishHammerImpact(new HammerImpactEvent
            {
                Outcome = HammerOutcome.Whiff,
                TargetKind = StrikeTargetKind.None,
                Damage = 0f
            });
            return HammerOutcome.Whiff;
        }

        private void ApplyTier3Splash(Vector3 center, VolcanicCrustCell primary)
        {
            float splashDmg = GameFormulas.EvaluateSplashDamage(damage, _cfg.tierEvolution.tier3SplashDamageRatio);
            var neighbors = tileGrid.GetCellsInRadius(center, _cfg.tierEvolution.tier3SplashRadiusMeters);
            for (int i = 0; i < neighbors.Count; i++)
            {
                var n = neighbors[i];
                if (n != null && n != primary && !n.IsCleared)
                {
                    n.ApplyDamage(splashDmg, chiselTier);
                }
            }
        }

        private void UpdateArmVisual()
        {
            // LitMotion(LMotion)이 toolArmPivot.localRotation을 Ease.InExpo / Ease.OutBack으로 직접 구동한다.
        }

        private void AnimateArmRotation(float targetPitchDeg, float durationSec, Ease ease)
        {
            if (toolArmPivot == null) return;
            CancelArmMotion();
            Quaternion targetRot = _armRestRot * Quaternion.Euler(targetPitchDeg, 0f, 0f);
            float safeDur = Mathf.Max(0.02f, durationSec);
            _armMotion = LMotion.Create(toolArmPivot.localRotation, targetRot, safeDur)
                .WithEase(ease)
                .BindToLocalRotation(toolArmPivot);
        }
    }
}
