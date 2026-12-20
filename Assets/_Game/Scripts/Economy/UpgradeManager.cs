using System;
using System.Collections.Generic;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.Economy
{
    public struct UpgradeStatusSnapshot
    {
        public UpgradeId Id;
        public string DisplayName;
        public int Level;
        public int MaxLevel;
        public bool IsMaxLevel;
        public float CurrentValue;
        public float NextValue;
        public List<CurrencyCost> Costs;
        public bool Affordable;
        public string FormulaType;
    }

    /// <summary>
    /// 원본 수식 기반 업그레이드 관리자 (UpgradeManager.ts 1:1 이식).
    /// 레벨(초기 1)만 저장하고 비용·효과는 매 조회/구매마다 GameFormulas로 런타임 계산한다.
    /// </summary>
    public class UpgradeManager
    {
        private readonly VolcanoGameConfigSO _config;
        private readonly BunkerInventory _inventory;
        private readonly GameEventBus _bus;
        private readonly Dictionary<UpgradeId, int> _levels = new Dictionary<UpgradeId, int>();

        public UpgradeManager(VolcanoGameConfigSO config, BunkerInventory inventory, GameEventBus bus)
        {
            _config = config;
            _inventory = inventory;
            _bus = bus;
            foreach (UpgradeId id in Enum.GetValues(typeof(UpgradeId)))
            {
                _levels[id] = 1;
            }
        }

        public int LevelOf(UpgradeId id)
        {
            return _levels.TryGetValue(id, out int lv) ? lv : 1;
        }

        public float EvaluateEffectAt(UpgradeId id, int level)
        {
            var def = _config.FindUpgrade(id);
            if (def == null) return 1f;

            if (string.Equals(def.formulaType, "CycleRate", StringComparison.OrdinalIgnoreCase))
            {
                float baseCycle = def.baseCycleDurationSec > 0f ? def.baseCycleDurationSec : 0.75f;
                return GameFormulas.EvaluateCycleRate(baseCycle, def.factorOrStep, level);
            }
            if (string.Equals(def.formulaType, "LinearMultiplier", StringComparison.OrdinalIgnoreCase))
            {
                return GameFormulas.EvaluateLinearMultiplier(def.baseValue, def.factorOrStep, level);
            }
            return GameFormulas.EvaluateAdditiveStep(def.baseValue, def.factorOrStep, level);
        }

        public float EvaluateCurrentEffect(UpgradeId id)
        {
            return EvaluateEffectAt(id, LevelOf(id));
        }

        public float EvaluateCycleDurationSec(UpgradeId id)
        {
            var def = _config.FindUpgrade(id);
            if (def == null) return 0.75f;
            float baseCycle = def.baseCycleDurationSec > 0f ? def.baseCycleDurationSec : 0.75f;
            return GameFormulas.EvaluateCycleDuration(baseCycle, def.factorOrStep, LevelOf(id));
        }

        public List<CurrencyCost> EvaluateCostsAt(UpgradeId id, int level)
        {
            var result = new List<CurrencyCost>();
            var def = _config.FindUpgrade(id);
            if (def == null || level >= def.maxLevel || def.costs == null) return result;

            for (int i = 0; i < def.costs.Length; i++)
            {
                var c = def.costs[i];
                if (GameEnumExtensions.TryParseCurrency(c.currency, out var currency))
                {
                    result.Add(new CurrencyCost
                    {
                        Currency = currency,
                        Amount = GameFormulas.EvaluateExponentialCost(c.baseCost, c.growthRate, level)
                    });
                }
            }
            return result;
        }

        public UpgradeStatusSnapshot SnapshotOf(UpgradeId id)
        {
            var def = _config.FindUpgrade(id);
            int lv = LevelOf(id);
            int maxLv = def != null ? def.maxLevel : 1;
            bool isMax = lv >= maxLv;
            var costs = isMax ? new List<CurrencyCost>() : EvaluateCostsAt(id, lv);

            return new UpgradeStatusSnapshot
            {
                Id = id,
                DisplayName = def != null ? def.displayName : id.ToString(),
                Level = lv,
                MaxLevel = maxLv,
                IsMaxLevel = isMax,
                CurrentValue = EvaluateEffectAt(id, lv),
                NextValue = isMax ? EvaluateEffectAt(id, lv) : EvaluateEffectAt(id, lv + 1),
                Costs = costs,
                Affordable = !isMax && _inventory.CanAfford(costs),
                FormulaType = def != null ? def.formulaType : "LinearMultiplier"
            };
        }

        public List<UpgradeStatusSnapshot> SnapshotAll()
        {
            var list = new List<UpgradeStatusSnapshot>();
            foreach (UpgradeId id in Enum.GetValues(typeof(UpgradeId)))
            {
                list.Add(SnapshotOf(id));
            }
            return list;
        }

        public bool TryPurchaseUpgrade(UpgradeId id, out string message)
        {
            var def = _config.FindUpgrade(id);
            if (def == null)
            {
                message = "업그레이드 정의를 찾을 수 없습니다.";
                return false;
            }
            int lv = LevelOf(id);
            if (lv >= def.maxLevel)
            {
                message = $"{def.displayName} 최대 레벨 도달";
                return false;
            }
            var costs = EvaluateCostsAt(id, lv);
            if (!_inventory.TrySpend(costs))
            {
                message = "가공 재화가 부족합니다.";
                return false;
            }
            int nextLv = lv + 1;
            _levels[id] = nextLv;
            _bus?.PublishUpgradeLevelChanged(new UpgradeLevelChangedEvent { UpgradeId = id, NewLevel = nextLv });
            message = $"{def.displayName} Lv.{nextLv} 업그레이드 완료!";
            return true;
        }
    }
}
