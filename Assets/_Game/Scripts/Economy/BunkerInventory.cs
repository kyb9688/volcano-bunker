using System;
using System.Collections.Generic;
using System.Text;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.Economy
{
    public struct CurrencyCost
    {
        public ProcessedCurrencyType Currency;
        public int Amount;
    }

    public struct RecoveryReport
    {
        public ReturnKind Kind;
        public Dictionary<RawMaterialType, int> Delivered;
        public Dictionary<RawMaterialType, int> Lost;
        public List<ExosuitPartId> PartsDelivered;
        public List<ExosuitPartId> PartsRespawned;

        public string ToSummaryString()
        {
            var sb = new StringBuilder();
            sb.Append(Kind == ReturnKind.Emergency ? "[긴급 귀환] " : "[정상 귀환] ");

            bool anyDelivered = false;
            foreach (var kv in Delivered)
            {
                if (kv.Value <= 0) continue;
                if (anyDelivered) sb.Append(", ");
                sb.Append($"{kv.Key.ToDisplayName()} +{kv.Value}");
                anyDelivered = true;
            }
            if (!anyDelivered) sb.Append("회수 원자재 없음");

            if (Lost != null && Lost.Count > 0)
            {
                bool anyLost = false;
                foreach (var kv in Lost)
                {
                    if (kv.Value <= 0) continue;
                    if (!anyLost) { sb.Append(" | 손실: "); anyLost = true; }
                    else sb.Append(", ");
                    sb.Append($"{kv.Key.ToDisplayName()} -{kv.Value}");
                }
            }

            if (PartsDelivered != null && PartsDelivered.Count > 0)
            {
                sb.Append($" | 파츠 회수: {PartsDelivered.Count}개");
            }
            if (PartsRespawned != null && PartsRespawned.Count > 0)
            {
                sb.Append($" | 파츠 필드 재스폰(보존): {PartsRespawned.Count}개");
            }
            return sb.ToString();
        }
    }

    /// <summary>
    /// 벙커 회수함(원자재), 가공 재화(합금/열전지/냉각제), 파츠 수명 주기, 귀환 정산(SortieRecovery) 관리.
    /// </summary>
    public class BunkerInventory
    {
        private readonly GameEventBus _bus;
        private readonly Dictionary<RawMaterialType, int> _bin = new Dictionary<RawMaterialType, int>();
        private readonly Dictionary<ProcessedCurrencyType, int> _currencies = new Dictionary<ProcessedCurrencyType, int>();
        private readonly Dictionary<ExosuitPartId, PartLifecycleState> _partStates = new Dictionary<ExosuitPartId, PartLifecycleState>();

        public BunkerInventory(GameEventBus bus)
        {
            _bus = bus;
            foreach (var part in GameEnumExtensions.AllParts)
            {
                _partStates[part] = PartLifecycleState.BuriedInField;
            }
        }

        public int BinAmount(RawMaterialType type) => _bin.TryGetValue(type, out int v) ? v : 0;
        public int CurrencyAmount(ProcessedCurrencyType currency) => _currencies.TryGetValue(currency, out int v) ? v : 0;
        public PartLifecycleState GetPartState(ExosuitPartId partId) => _partStates.TryGetValue(partId, out var s) ? s : PartLifecycleState.BuriedInField;

        public void SetPartState(ExosuitPartId partId, PartLifecycleState newState)
        {
            _partStates[partId] = newState;
        }

        public int CountRecoveredParts()
        {
            int count = 0;
            foreach (var kv in _partStates)
            {
                if (kv.Value >= PartLifecycleState.UnrestoredInBunker) count++;
            }
            return count;
        }

        public int CountPartsInState(PartLifecycleState state)
        {
            int count = 0;
            foreach (var kv in _partStates)
            {
                if (kv.Value == state) count++;
            }
            return count;
        }

        public bool TryGetFirstPartInState(PartLifecycleState state, out ExosuitPartId partId)
        {
            for (int i = 0; i < GameEnumExtensions.AllParts.Length; i++)
            {
                var id = GameEnumExtensions.AllParts[i];
                if (GetPartState(id) == state)
                {
                    partId = id;
                    return true;
                }
            }
            partId = default;
            return false;
        }

        public bool TryGetFirstRestoredPartForBlueprint(EquipmentBlueprintId blueprintId, out ExosuitPartId partId)
        {
            var list = GameEnumExtensions.GetBlueprintParts(blueprintId);
            for (int i = 0; i < list.Length; i++)
            {
                if (GetPartState(list[i]) == PartLifecycleState.RestoredInBunker)
                {
                    partId = list[i];
                    return true;
                }
            }
            partId = default;
            return false;
        }

        public int CountAssembledInBlueprint(EquipmentBlueprintId blueprintId)
        {
            var list = GameEnumExtensions.GetBlueprintParts(blueprintId);
            int count = 0;
            for (int i = 0; i < list.Length; i++)
            {
                if (GetPartState(list[i]) == PartLifecycleState.AssembledOnPad) count++;
            }
            return count;
        }

        public bool IsBlueprintComplete(EquipmentBlueprintId blueprintId)
        {
            var list = GameEnumExtensions.GetBlueprintParts(blueprintId);
            return CountAssembledInBlueprint(blueprintId) >= list.Length;
        }

        public void MarkPartRestored(ExosuitPartId partId)
        {
            _partStates[partId] = PartLifecycleState.RestoredInBunker;
        }

        public void MarkPartAssembled(ExosuitPartId partId)
        {
            _partStates[partId] = PartLifecycleState.AssembledOnPad;
        }

        public void DepositToBin(RawMaterialType type, int amount)
        {
            if (!type.IsBulkRawMaterial() || amount <= 0) return;
            SetBin(type, BinAmount(type) + amount);
        }

        public int TakeFromBin(RawMaterialType type, int amount)
        {
            if (amount <= 0) return 0;
            int taken = Math.Min(amount, BinAmount(type));
            if (taken > 0) SetBin(type, BinAmount(type) - taken);
            return taken;
        }

        public void AddCurrency(ProcessedCurrencyType currency, int amount)
        {
            if (amount <= 0) return;
            SetCurrency(currency, CurrencyAmount(currency) + amount);
        }

        public bool CanAfford(IReadOnlyList<CurrencyCost> costs)
        {
            if (costs == null) return true;
            var totals = SumCosts(costs);
            foreach (var kv in totals)
            {
                if (CurrencyAmount(kv.Key) < kv.Value) return false;
            }
            return true;
        }

        public bool TrySpend(IReadOnlyList<CurrencyCost> costs)
        {
            if (!CanAfford(costs)) return false;
            var totals = SumCosts(costs);
            foreach (var kv in totals)
            {
                if (kv.Value > 0) SetCurrency(kv.Key, CurrencyAmount(kv.Key) - kv.Value);
            }
            return true;
        }

        public RecoveryReport ResolveNormalReturn(CargoHold cargo)
        {
            var snap = cargo.DrainAll();
            var delivered = new Dictionary<RawMaterialType, int>();
            var partsDelivered = new List<ExosuitPartId>();

            foreach (var kv in snap.Raw)
            {
                if (kv.Value > 0)
                {
                    DepositToBin(kv.Key, kv.Value);
                    delivered[kv.Key] = kv.Value;
                }
            }
            for (int i = 0; i < snap.Parts.Count; i++)
            {
                var partId = snap.Parts[i];
                _partStates[partId] = PartLifecycleState.UnrestoredInBunker;
                partsDelivered.Add(partId);
            }

            return new RecoveryReport
            {
                Kind = ReturnKind.Normal,
                Delivered = delivered,
                Lost = new Dictionary<RawMaterialType, int>(),
                PartsDelivered = partsDelivered,
                PartsRespawned = new List<ExosuitPartId>()
            };
        }

        public RecoveryReport ResolveEmergencyReturn(CargoHold cargo, float emergencyLossRatio)
        {
            var snap = cargo.DrainAll();
            var delivered = new Dictionary<RawMaterialType, int>();
            var lost = new Dictionary<RawMaterialType, int>();
            var partsRespawned = new List<ExosuitPartId>();

            foreach (var kv in snap.Raw)
            {
                var split = GameFormulas.EvaluateRetainedAfterLoss(kv.Value, emergencyLossRatio);
                if (split.Retained > 0) DepositToBin(kv.Key, split.Retained);
                delivered[kv.Key] = split.Retained;
                lost[kv.Key] = split.Lost;
            }
            // 석화 파츠는 절대 소실되지 않고 필드 재스폰 처리
            for (int i = 0; i < snap.Parts.Count; i++)
            {
                var partId = snap.Parts[i];
                _partStates[partId] = PartLifecycleState.BuriedInField;
                partsRespawned.Add(partId);
            }

            return new RecoveryReport
            {
                Kind = ReturnKind.Emergency,
                Delivered = delivered,
                Lost = lost,
                PartsDelivered = new List<ExosuitPartId>(),
                PartsRespawned = partsRespawned
            };
        }

        public void AnnounceAll()
        {
            foreach (var mat in GameEnumExtensions.BulkRawMaterials)
            {
                _bus?.PublishRecoveryBinChanged(new RecoveryBinChangedEvent { Material = mat, NewAmount = BinAmount(mat) });
            }
            foreach (var cur in GameEnumExtensions.AllCurrencies)
            {
                _bus?.PublishBunkerInventoryChanged(new BunkerInventoryChangedEvent { Currency = cur, NewAmount = CurrencyAmount(cur) });
            }
        }

        private void SetBin(RawMaterialType type, int value)
        {
            _bin[type] = value;
            _bus?.PublishRecoveryBinChanged(new RecoveryBinChangedEvent { Material = type, NewAmount = value });
        }

        private void SetCurrency(ProcessedCurrencyType currency, int value)
        {
            _currencies[currency] = value;
            _bus?.PublishBunkerInventoryChanged(new BunkerInventoryChangedEvent { Currency = currency, NewAmount = value });
        }

        private static Dictionary<ProcessedCurrencyType, int> SumCosts(IReadOnlyList<CurrencyCost> costs)
        {
            var sum = new Dictionary<ProcessedCurrencyType, int>();
            for (int i = 0; i < costs.Count; i++)
            {
                var c = costs[i];
                if (c.Amount <= 0) continue;
                sum[c.Currency] = (sum.TryGetValue(c.Currency, out int v) ? v : 0) + c.Amount;
            }
            return sum;
        }
    }
}
