using System;
using UnityEngine;
using VolcanoBunker.Data;

namespace VolcanoBunker.Core
{
    public struct LossSplit
    {
        public int Retained;
        public int Lost;
    }

    public struct BatchYieldResult
    {
        public float ExactOutput;
        public int WholeItems;
        public float FractionalOutputRemainder;
    }

    public struct HammerTimeline
    {
        public float CycleSec;
        public float WindupSec;
        public float StrikeSec;
        public float ImpactDelaySec;
        public float HitstopSec;
        public float RecoverySec;
    }

    public struct MagnetParams
    {
        public float MagnetAccel;
        public float MagnetMaxSpeed;
        public float LateralDampingLambda;
    }

    /// <summary>
    /// 원본 Three.js 프로젝트의 런타임 수식 1:1 이식.
    /// 사전 계산 테이블 없이 기본값과 레벨로 매 시점 계산한다.
    /// </summary>
    public static class GameFormulas
    {
        public const float MaxHeatLoad = 100f;
        private const double LossEpsilon = 1e-9;
        private const double YieldEpsilon = 1e-9;
        private const double StageEpsilon = 1e-9;

        // ───────────── FormulaEvaluator.ts ─────────────

        /// <summary>
        /// UpgradeCost(lv) = Round(baseCost * growthRate^(lv - 1)) — JS Math.round(0.5 올림) 정합.
        /// </summary>
        public static int EvaluateExponentialCost(float baseCost, float growthRate, int level)
        {
            if (level < 1) throw new ArgumentOutOfRangeException(nameof(level), "level은 1 이상이어야 합니다.");
            if (growthRate <= 0f) throw new ArgumentOutOfRangeException(nameof(growthRate), "growthRate는 0보다 커야 합니다.");
            double raw = baseCost * Math.Pow(growthRate, level - 1);
            return (int)Math.Floor(raw + 0.5);
        }

        /// <summary>Value(lv) = baseValue * (1 + factorPerLevel * (lv - 1))</summary>
        public static float EvaluateLinearMultiplier(float baseValue, float factorPerLevel, int level)
        {
            if (level < 1) throw new ArgumentOutOfRangeException(nameof(level), "level은 1 이상이어야 합니다.");
            return baseValue * (1f + factorPerLevel * (level - 1));
        }

        /// <summary>CycleDuration(lv) = baseCycleDurationSec / (1 + factorPerLevel * (lv - 1))</summary>
        public static float EvaluateCycleDuration(float baseCycleDurationSec, float factorPerLevel, int level)
        {
            if (level < 1) throw new ArgumentOutOfRangeException(nameof(level), "level은 1 이상이어야 합니다.");
            if (baseCycleDurationSec <= 0f) throw new ArgumentOutOfRangeException(nameof(baseCycleDurationSec), "baseCycleDurationSec는 0보다 커야 합니다.");
            return baseCycleDurationSec / (1f + factorPerLevel * (level - 1));
        }

        /// <summary>Rate(lv) = 1 / CycleDuration(lv) (초당 횟수).</summary>
        public static float EvaluateCycleRate(float baseCycleDurationSec, float factorPerLevel, int level)
        {
            return 1f / EvaluateCycleDuration(baseCycleDurationSec, factorPerLevel, level);
        }

        /// <summary>Value(lv) = baseValue + stepPerLevel * (lv - 1)</summary>
        public static float EvaluateAdditiveStep(float baseValue, float stepPerLevel, int level)
        {
            if (level < 1) throw new ArgumentOutOfRangeException(nameof(level), "level은 1 이상이어야 합니다.");
            return baseValue + stepPerLevel * (level - 1);
        }

        /// <summary>EffectiveDrainPerSec = baseDrainPerSec * zoneHeatMultiplier / (1 + coolingResistFactor)</summary>
        public static float EvaluateGaugeDrainPerSec(float baseDrainPerSec, float zoneHeatMultiplier, float coolingResistFactor)
        {
            if (zoneHeatMultiplier < 0f) throw new ArgumentOutOfRangeException(nameof(zoneHeatMultiplier));
            if (coolingResistFactor <= -1f) throw new ArgumentOutOfRangeException(nameof(coolingResistFactor));
            return (baseDrainPerSec * zoneHeatMultiplier) / (1f + coolingResistFactor);
        }

        /// <summary>긴급 강제 회수 손실: Lost = Floor(amount * lossRatio + 1e-9), Retained = amount - Lost</summary>
        public static LossSplit EvaluateRetainedAfterLoss(int amount, float lossRatio)
        {
            if (amount < 0) throw new ArgumentOutOfRangeException(nameof(amount));
            float clamped = Mathf.Clamp01(lossRatio);
            int lost = Math.Min(amount, (int)Math.Floor(amount * (double)clamped + LossEpsilon));
            return new LossSplit { Retained = amount - lost, Lost = lost };
        }

        // ───────────── Damping.ts ─────────────

        /// <summary>alpha = 1 - exp(-lambda * dt)</summary>
        public static float EvaluateDampingAlpha(float lambda, float dt)
        {
            if (dt <= 0f) return 0f;
            return 1f - Mathf.Exp(-lambda * dt);
        }

        // ───────────── GaugeFormulas.ts ─────────────

        public static float EvaluateHeatLoadAfterStrike(float heatLoad, float actionHeatCostPerStrike)
        {
            return Mathf.Min(MaxHeatLoad, heatLoad + actionHeatCostPerStrike);
        }

        public static float EvaluateHeatLoadDecay(float heatLoad, float heatDecayPerSec, float dt)
        {
            return Mathf.Max(0f, heatLoad - heatDecayPerSec * dt);
        }

        public static float EvaluateTotalDrainPerSec(
            float envDrainPerSec,
            float heatLoad,
            float baseDrainPerSec,
            float heatToDrainMultiplier)
        {
            return envDrainPerSec + (heatLoad / MaxHeatLoad) * baseDrainPerSec * heatToDrainMultiplier;
        }

        public static float EvaluateGaugeAfterDrain(float gauge, float totalDrainPerSec, float dt)
        {
            return Mathf.Max(0f, gauge - totalDrainPerSec * dt);
        }

        public static float EvaluateCoolantRestore(float currentGauge, float maxGauge, float coolantRestoreRatio)
        {
            return Mathf.Max(0f, Mathf.Min(maxGauge, currentGauge + maxGauge * coolantRestoreRatio) - currentGauge);
        }

        public static float EvaluateCoolantHeatClear(float heatLoad, float coolantHeatClearRatio)
        {
            return heatLoad * coolantHeatClearRatio;
        }

        // ───────────── HarvestFormulas.ts ─────────────

        public static float EvaluateStrikeIntervalSec(float hitsPerSec)
        {
            if (hitsPerSec <= 0f) throw new ArgumentOutOfRangeException(nameof(hitsPerSec));
            return 1f / hitsPerSec;
        }

        public static float EvaluateDamageRatio(float currentHp, float maxHp)
        {
            if (maxHp <= 0f) throw new ArgumentOutOfRangeException(nameof(maxHp));
            return Mathf.Clamp01(1f - currentHp / maxHp);
        }

        public static int EvaluateDamageStage(float currentHp, float maxHp, int stageCount = 10)
        {
            if (stageCount < 2) throw new ArgumentOutOfRangeException(nameof(stageCount));
            if (currentHp <= 0f) return stageCount;
            float ratio = EvaluateDamageRatio(currentHp, maxHp);
            if (ratio <= 0f) return 0;
            return Math.Min(stageCount - 1, Math.Max(1, (int)Math.Floor(ratio * stageCount + StageEpsilon)));
        }

        public static float EvaluateStageFactor(int stage, int stageCount = 10)
        {
            return Mathf.Clamp01(stage / (float)stageCount);
        }

        public static int EvaluateCrackStage(float durabilityRatio, int crackStages = 4)
        {
            if (crackStages < 2) throw new ArgumentOutOfRangeException(nameof(crackStages));
            const double eps = 1e-9;
            if (durabilityRatio >= 1.0 - eps) return 0;
            if (durabilityRatio <= eps) return crackStages;
            int visibleStages = crackStages - 1;
            return 1 + Math.Min(visibleStages - 1, (int)Math.Floor((1.0 - durabilityRatio) * visibleStages + eps));
        }

        public static int EvaluateChiselTier(int powerLevel, int tier2UnlockLevel, int tier3UnlockLevel)
        {
            if (powerLevel >= tier3UnlockLevel) return 3;
            if (powerLevel >= tier2UnlockLevel) return 2;
            return 1;
        }

        public static float EvaluateSplashDamage(float strikeDamage, float splashDamageRatio)
        {
            return strikeDamage * splashDamageRatio;
        }

        public static float EvaluateHammerHitstop(HammerOutcome outcome, HammerTimelineConfigDto p)
        {
            if (outcome == HammerOutcome.Shatter) return p.hitstopShatterSec;
            if (outcome == HammerOutcome.Crack) return p.hitstopCrackSec;
            return 0f;
        }

        public static HammerTimeline EvaluateHammerTimeline(
            float hitsPerSec,
            float baseHitsPerSec,
            HammerTimelineConfigDto p,
            HammerOutcome outcome = HammerOutcome.Crack)
        {
            float cycleSec = EvaluateStrikeIntervalSec(hitsPerSec);
            float windupSec = Mathf.Clamp((p.windupBaseSec * baseHitsPerSec) / hitsPerSec, p.windupMinSec, p.windupMaxSec);
            float hitstopSec = EvaluateHammerHitstop(outcome, p);
            float recoverySec = Mathf.Max(p.recoveryMinSec, cycleSec - windupSec - p.strikeSec - hitstopSec);
            return new HammerTimeline
            {
                CycleSec = cycleSec,
                WindupSec = windupSec,
                StrikeSec = p.strikeSec,
                ImpactDelaySec = windupSec + p.strikeSec,
                HitstopSec = hitstopSec,
                RecoverySec = recoverySec
            };
        }

        public static bool IsWithinInputBuffer(float recoveryRemainingSec, float bufferSec)
        {
            return recoveryRemainingSec <= bufferSec + 1e-6f;
        }

        /// <summary>자석 흡입 한 틱 (반-암시적 오일러 + 수직 속도 성분 감쇠). 남은 거리 반환.</summary>
        public static float StepMagnetPull(
            ref Vector3 position,
            ref Vector3 velocity,
            Vector3 target,
            MagnetParams p,
            float dt)
        {
            Vector3 toTarget = target - position;
            float dist = toTarget.magnitude;
            if (dist < 1e-6f) return 0f;

            Vector3 dir = toTarget / dist;
            velocity += dir * (p.MagnetAccel * dt);

            float along = Vector3.Dot(velocity, dir);
            float keep = Mathf.Exp(-p.LateralDampingLambda * dt);
            velocity = dir * along + (velocity - dir * along) * keep;

            float speed = velocity.magnitude;
            if (speed > p.MagnetMaxSpeed)
            {
                velocity = (velocity / speed) * p.MagnetMaxSpeed;
                speed = p.MagnetMaxSpeed;
            }

            float travel = Mathf.Min(speed * dt, dist);
            if (speed > 1e-6f)
            {
                position += (velocity / speed) * travel;
            }
            return Vector3.Distance(position, target);
        }

        // ───────────── ProcessingFormulas.ts ─────────────

        public static float EvaluateOutputMultiplier(float baseMultiplier, float factorPerLevel, int refineryYieldLevel)
        {
            return EvaluateLinearMultiplier(baseMultiplier, factorPerLevel, refineryYieldLevel);
        }

        public static BatchYieldResult EvaluateBatchYield(
            int baseOutputPerBatch,
            float outputMultiplier,
            float fractionalOutputRemainder)
        {
            double exact = baseOutputPerBatch * (double)outputMultiplier + fractionalOutputRemainder;
            int whole = (int)Math.Floor(exact + YieldEpsilon);
            double remainder = exact - whole;
            if (remainder < YieldEpsilon) remainder = 0.0;
            return new BatchYieldResult
            {
                ExactOutput = (float)exact,
                WholeItems = whole,
                FractionalOutputRemainder = (float)remainder
            };
        }

        // ───────────── Overhaul Core Loop Formulas ─────────────

        /// <summary>
        /// 자원 드롭 공중 대기(부유·회전) 시간:
        /// max(minHoverSec, baseHoverSec / (1 + speedFactor * (miningSpeedLevel - 1)))
        /// </summary>
        public static float EvaluateResourceHoverDuration(
            float baseHoverSec,
            float speedFactor,
            int miningSpeedLevel,
            float minHoverSec = 0.2f)
        {
            int lv = Math.Max(1, miningSpeedLevel);
            float denom = 1f + Math.Max(0f, speedFactor) * (lv - 1);
            return Mathf.Max(minHoverSec, baseHoverSec / denom);
        }

        /// <summary>
        /// 탐지기 소나 파동 쿨타임:
        /// max(minCooldownSec, baseCooldownSec / (1 + cooldownFactorPerLevel * (scannerLevel - 1)))
        /// </summary>
        public static float EvaluateDetectorCooldown(
            float baseCooldownSec,
            float cooldownFactorPerLevel,
            int scannerLevel,
            float minCooldownSec = 2.0f)
        {
            int lv = Math.Max(1, scannerLevel);
            float denom = 1f + Math.Max(0f, cooldownFactorPerLevel) * (lv - 1);
            return Mathf.Max(minCooldownSec, baseCooldownSec / denom);
        }

        /// <summary>탐지기 반경: baseRadiusMeters + radiusStepPerLevel * (scannerLevel - 1)</summary>
        public static float EvaluateDetectorRadius(
            float baseRadiusMeters,
            float radiusStepPerLevel,
            int scannerLevel)
        {
            return EvaluateAdditiveStep(baseRadiusMeters, radiusStepPerLevel, Math.Max(1, scannerLevel));
        }

        /// <summary>복원 작업대 클릭당 최대 파쇄 조각 수 (Lv.1 = 1, Lv.2+ = maxPiecesPerClick).</summary>
        public static int EvaluateRestorationClickPower(int restorationLevel, int lv2MaxPiecesPerClick = 3)
        {
            return restorationLevel >= 2 ? Math.Max(2, lv2MaxPiecesPerClick) : 1;
        }

        /// <summary>복원 작업대 Lv.3 초음파 자동 복원('딸깍') 해금 여부.</summary>
        public static bool IsUltrasonicAutoUnlocked(int restorationLevel, int unlockLevel = 3)
        {
            return restorationLevel >= unlockLevel;
        }
    }
}
