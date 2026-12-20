using System.Collections;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.Economy
{
    /// <summary>
    /// 통합 만능 정제기 (Universal Refiner — 벙커 내 단 1대).
    /// 회수함의 모든 원자재를 배치 단위로 일괄 정련하며 소수 버퍼를 유지하고,
    /// 투입 시 기계 본체 진동 + 사운드 피드백을 재생한다.
    /// </summary>
    public class ProcessingWorkshopController : MonoBehaviour
    {
        [Header("Universal Refiner Feedback")]
        public Transform refinerBody;

        private VolcanoGameConfigSO _config;
        private BunkerInventory _inventory;
        private UpgradeManager _upgrades;
        private GameEventBus _bus;
        private readonly Dictionary<string, float> _remainders = new Dictionary<string, float>();
        private Vector3 _bodyRestPos;
        private bool _hasRestPos;
        private Coroutine _vibrateRoutine;

        public void Initialize(VolcanoGameConfigSO config, BunkerInventory inventory, UpgradeManager upgrades, GameEventBus bus)
        {
            _config = config;
            _inventory = inventory;
            _upgrades = upgrades;
            _bus = bus;
            if (refinerBody != null)
            {
                _bodyRestPos = refinerBody.localPosition;
                _hasRestPos = true;
            }
        }

        public string ProcessAllFromBin()
        {
            if (_config == null || _inventory == null || _upgrades == null)
            {
                return "만능 정제기 초기화되지 않음";
            }

            var cfg = _config.ProcessingStations;
            int yieldLv = _upgrades.LevelOf(UpgradeId.RefineryYield);
            float outputMult = GameFormulas.EvaluateOutputMultiplier(
                cfg.yieldFormula.baseMultiplier,
                cfg.yieldFormula.factorPerLevel,
                yieldLv);

            var produced = new Dictionary<ProcessedCurrencyType, int>();
            int totalBatches = 0;

            for (int i = 0; i < cfg.stations.Length; i++)
            {
                var st = cfg.stations[i];
                if (st == null || st.rawUnitsPerBatch <= 0) continue;
                if (!GameEnumExtensions.TryParseCurrency(st.outputCurrency, out var outputCurrency)) continue;

                float rem = _remainders.TryGetValue(st.stationId, out float r) ? r : 0f;
                int available = CountAcceptedRaw(st.acceptedInputs);
                int batches = available / st.rawUnitsPerBatch;

                for (int b = 0; b < batches; b++)
                {
                    ConsumeAcceptedRaw(st.acceptedInputs, st.rawUnitsPerBatch);
                    var yieldRes = GameFormulas.EvaluateBatchYield(st.baseOutputPerBatch, outputMult, rem);
                    rem = yieldRes.FractionalOutputRemainder;

                    if (yieldRes.WholeItems > 0)
                    {
                        _inventory.AddCurrency(outputCurrency, yieldRes.WholeItems);
                        produced[outputCurrency] = (produced.TryGetValue(outputCurrency, out int p) ? p : 0) + yieldRes.WholeItems;
                    }
                    totalBatches++;

                    _bus?.PublishProcessingBatchCompleted(new ProcessingBatchCompletedEvent
                    {
                        StationId = st.stationId,
                        Currency = outputCurrency,
                        WholeItems = yieldRes.WholeItems,
                        FractionalRemainder = rem
                    });
                }
                _remainders[st.stationId] = rem;
            }

            if (totalBatches == 0)
            {
                return "투입 가능한 원자재 부족 (슬래그/고철 3, 흑요석/결정 2, 유황 2 필요)";
            }

            TriggerRefinerFeedback();

            var sb = new StringBuilder();
            sb.Append($"만능 정제기 가동 완료 ({totalBatches}배치, 수율 {outputMult:F2}x): ");
            bool first = true;
            foreach (var kv in produced)
            {
                if (!first) sb.Append(", ");
                sb.Append($"{kv.Key.ToDisplayName()} +{kv.Value}");
                first = false;
            }
            return sb.ToString();
        }

        private void TriggerRefinerFeedback()
        {
            ProceduralSfx.PlayRefinerHum();
            if (refinerBody == null) return;
            if (!_hasRestPos)
            {
                _bodyRestPos = refinerBody.localPosition;
                _hasRestPos = true;
            }
            if (_vibrateRoutine != null) StopCoroutine(_vibrateRoutine);
            _vibrateRoutine = StartCoroutine(VibrateRoutine());
        }

        private IEnumerator VibrateRoutine()
        {
            var bunkerCfg = _config != null ? _config.OverhaulCoreLoop.compactBunker : new CompactBunkerConfigDto();
            float dur = Mathf.Max(0.25f, bunkerCfg.refinerVibrationDurationSec);
            float amp = bunkerCfg.refinerVibrationAmpMeters;
            float elapsed = 0f;

            while (elapsed < dur)
            {
                elapsed += Time.deltaTime;
                float fade = 1f - Mathf.Clamp01(elapsed / dur);
                float sx = Mathf.Sin(elapsed * 65f) * amp * fade;
                float sy = Mathf.Abs(Mathf.Cos(elapsed * 52f)) * amp * 0.5f * fade;
                refinerBody.localPosition = _bodyRestPos + new Vector3(sx, sy, 0f);
                yield return null;
            }
            refinerBody.localPosition = _bodyRestPos;
            _vibrateRoutine = null;
        }

        private int CountAcceptedRaw(string[] accepted)
        {
            if (accepted == null) return 0;
            int total = 0;
            for (int i = 0; i < accepted.Length; i++)
            {
                if (GameEnumExtensions.TryParseRawMaterial(accepted[i], out var mat))
                {
                    total += _inventory.BinAmount(mat);
                }
            }
            return total;
        }

        private void ConsumeAcceptedRaw(string[] accepted, int needed)
        {
            int left = needed;
            for (int i = 0; i < accepted.Length && left > 0; i++)
            {
                if (GameEnumExtensions.TryParseRawMaterial(accepted[i], out var mat))
                {
                    left -= _inventory.TakeFromBin(mat, left);
                }
            }
        }
    }
}
