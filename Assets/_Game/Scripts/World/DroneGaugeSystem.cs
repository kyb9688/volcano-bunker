using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;

namespace VolcanoBunker.World
{
    /// <summary>
    /// 드론 배터리/과열 게이지 시스템 (원본 DroneGaugeSystem.ts 1:1 이식).
    /// 모든 소모/회복은 GameFormulas로 런타임 계산한다.
    /// </summary>
    public class DroneGaugeSystem : MonoBehaviour, IGaugeController, IEconomyUpgradeListener
    {
        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public GameEconomyRoot economyRoot;

        [Header("Runtime State")]
        [SerializeField] private float maxGauge = 100f;
        [SerializeField] private float currentGauge = 100f;
        [SerializeField] private float currentHeatLoad;
        [SerializeField] private float activeZoneHeatMultiplier = 1f;
        [SerializeField] private float coolingResistFactor;
        [SerializeField] private bool drainActive;

        private bool _warned;
        private bool _depleted;
        private GaugeFormulaParamsDto _p = new GaugeFormulaParamsDto();

        public float MaxGauge => maxGauge;
        public float CurrentGauge => currentGauge;
        public float NormalizedRatio => maxGauge > 0f ? currentGauge / maxGauge : 0f;
        public float CurrentHeatLoad => currentHeatLoad;
        public bool IsWarning => NormalizedRatio <= _p.warningThresholdRatio;
        public bool IsDepleted => _depleted;

        private void Awake()
        {
            if (config != null)
            {
                config.EnsureLoaded();
                _p = config.ExteriorZones.gaugeFormulaParams;
                maxGauge = _p.baseMaxGauge;
                currentGauge = maxGauge;
            }
        }

        private void Update()
        {
            if (!drainActive || _depleted) return;
            TickDrain(Mathf.Min(Time.deltaTime, 0.1f));
        }

        public void SetDrainActive(bool active)
        {
            drainActive = active;
        }

        public void SetZoneHeatMultiplier(float multiplier)
        {
            activeZoneHeatMultiplier = Mathf.Max(0f, multiplier);
        }

        public void ApplyUpgradeEffects(UpgradeManager upgrades)
        {
            if (upgrades == null) return;
            float newMax = upgrades.EvaluateCurrentEffect(UpgradeId.DroneBatteryMax);
            float ratio = NormalizedRatio;
            maxGauge = Mathf.Max(1f, newMax);
            currentGauge = maxGauge * ratio;
            coolingResistFactor = upgrades.EvaluateCurrentEffect(UpgradeId.ThermalCooling);
            PublishState();
        }

        public void ResetToFull()
        {
            currentGauge = maxGauge;
            currentHeatLoad = 0f;
            _warned = false;
            _depleted = false;
            PublishState();
        }

        public void TickDrain(float dt)
        {
            if (dt <= 0f || _depleted) return;
            currentHeatLoad = GameFormulas.EvaluateHeatLoadDecay(currentHeatLoad, _p.heatDecayPerSec, dt);
            float envDrain = GameFormulas.EvaluateGaugeDrainPerSec(_p.baseDrainPerSec, activeZoneHeatMultiplier, coolingResistFactor);
            float totalDrain = GameFormulas.EvaluateTotalDrainPerSec(envDrain, currentHeatLoad, _p.baseDrainPerSec, _p.heatToDrainMultiplier);
            SetGauge(GameFormulas.EvaluateGaugeAfterDrain(currentGauge, totalDrain, dt));
        }

        public void AddActionHeat()
        {
            if (_depleted) return;
            currentHeatLoad = GameFormulas.EvaluateHeatLoadAfterStrike(currentHeatLoad, _p.actionHeatCostPerStrike);
            PublishState();
        }

        public bool TryUseCoolant()
        {
            if (_depleted || currentGauge >= maxGauge) return false;
            if (economyRoot != null && economyRoot.Inventory != null)
            {
                if (economyRoot.Inventory.CurrencyAmount(ProcessedCurrencyType.CoolantCartridge) <= 0)
                {
                    eventBus?.PublishBunkerNotice(new BunkerNoticeEvent { Text = "냉각제 카트리지가 부족합니다.", IsWarning = true });
                    return false;
                }
                economyRoot.Inventory.TrySpend(new[] { new CurrencyCost { Currency = ProcessedCurrencyType.CoolantCartridge, Amount = 1 } });
            }

            float restored = GameFormulas.EvaluateCoolantRestore(currentGauge, maxGauge, _p.coolantRestoreRatio);
            currentHeatLoad -= GameFormulas.EvaluateCoolantHeatClear(currentHeatLoad, _p.coolantHeatClearRatio);
            SetGauge(currentGauge + restored);
            eventBus?.PublishBunkerNotice(new BunkerNoticeEvent { Text = $"냉각제 사용: 배터리 +{restored:F0}", IsWarning = false });
            return true;
        }

        private void SetGauge(float value)
        {
            currentGauge = Mathf.Clamp(value, 0f, maxGauge);
            bool warning = IsWarning;
            if (warning && !_warned)
            {
                _warned = true;
                eventBus?.PublishGaugeWarningEntered(new GaugeWarningEnteredEvent { Ratio = NormalizedRatio });
            }
            else if (!warning)
            {
                _warned = false;
            }

            PublishState();

            if (currentGauge <= 0f && !_depleted)
            {
                _depleted = true;
                eventBus?.PublishGaugeDepleted(new GaugeDepletedEvent { HeatLoad = currentHeatLoad });
            }
        }

        private void PublishState()
        {
            eventBus?.PublishGaugeStateChanged(new GaugeStateEvent
            {
                Current = currentGauge,
                Max = maxGauge,
                IsWarning = IsWarning,
                IsDepleted = currentGauge <= 0f,
                HeatLoadRatio = currentHeatLoad / GameFormulas.MaxHeatLoad
            });
        }
    }
}
