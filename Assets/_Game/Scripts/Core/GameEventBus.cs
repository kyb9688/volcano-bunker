using System;
using UnityEngine;
using VolcanoBunker.Data;

namespace VolcanoBunker.Core
{
    // ───────────── 이벤트 페이로드 (원본 GameEvents.ts 대응) ─────────────

    public struct GameStateChangedEvent
    {
        public GameState Previous;
        public GameState Current;
    }

    public struct TileClearedEvent
    {
        public string TileId;
        public Vector3 WorldCenter;
        public TileSurfaceState SurfaceAfter;
        public bool CanGrowGrass;
        public int VegetationStage;
    }

    public struct SubsurfacePartDiscoveredEvent
    {
        public ExosuitPartId PartId;
        public Vector3 WorldPosition;
        public float ClearedRatio;
    }

    public struct CargoUpdatedEvent
    {
        public int CurrentLoad;
        public int MaxCapacity;
    }

    public struct CargoFullEvent
    {
        public int CurrentLoad;
        public int MaxCapacity;
        public int StrandedWeight;
    }

    public struct BunkerInventoryChangedEvent
    {
        public ProcessedCurrencyType Currency;
        public int NewAmount;
    }

    public struct RecoveryBinChangedEvent
    {
        public RawMaterialType Material;
        public int NewAmount;
    }

    public struct GaugeStateEvent
    {
        public float Current;
        public float Max;
        public bool IsWarning;
        public bool IsDepleted;
        public float HeatLoadRatio;
    }

    public struct GaugeWarningEnteredEvent
    {
        public float Ratio;
    }

    public struct GaugeDepletedEvent
    {
        public float HeatLoad;
    }

    public struct UpgradeLevelChangedEvent
    {
        public UpgradeId UpgradeId;
        public int NewLevel;
    }

    public struct HammerImpactEvent
    {
        public HammerOutcome Outcome;
        public StrikeTargetKind TargetKind;
        public float Damage;
    }

    public struct StrikeTargetChangedEvent
    {
        public string TargetId;
        public float DistanceMeters;
        public StrikeTargetKind Kind;
        public float HpRatio;
    }

    public struct ZoneHeatChangedEvent
    {
        public string ZoneId;
        public string DisplayName;
        public float HeatMultiplier;
    }

    public struct SortieReturnEvent
    {
        public ReturnKind Kind;
        public string Phase; // "started" | "resolved" | "completed"
        public string SummaryText;
    }

    public struct InteractionFocusChangedEvent
    {
        public string TargetId;
        public string Prompt;
        public bool Blocked;
    }

    public struct BunkerNoticeEvent
    {
        public string Text;
        public bool IsWarning;
    }

    public struct ProcessingBatchCompletedEvent
    {
        public string StationId;
        public ProcessedCurrencyType Currency;
        public int WholeItems;
        public float FractionalRemainder;
    }

    public struct PartExtractedEvent
    {
        public ExosuitPartId PartId;
        public string DisplayName;
    }

    public struct PartRestoredEvent
    {
        public ExosuitPartId PartId;
        public EquipmentBlueprintId BlueprintId;
    }

    public struct PartAssembledEvent
    {
        public ExosuitPartId PartId;
        public EquipmentBlueprintId BlueprintId;
        public int AssembledCount;
        public int TotalRequired;
    }

    public struct EquipmentCompletedEvent
    {
        public EquipmentBlueprintId BlueprintId;
    }

    public struct SonarWaveFiredEvent
    {
        public Vector3 Origin;
        public float Radius;
        public int DetectedCount;
        public string NearestHint;
    }

    public struct RestorationStateChangedEvent
    {
        public bool Active;
        public ExosuitPartId PartId;
        public string DisplayName;
        public int RemainingShells;
        public int TotalShells;
        public int ToolLevel;
    }

    /// <summary>
    /// 씬 전역 강타입 이벤트 버스. 모듈 간 직접 결합을 최소화한다.
    /// </summary>
    public class GameEventBus : MonoBehaviour
    {
        public static GameEventBus Instance { get; private set; }

        public event Action<GameStateChangedEvent> OnGameStateChanged;
        public event Action<TileClearedEvent> OnTileCleared;
        public event Action<SubsurfacePartDiscoveredEvent> OnSubsurfacePartDiscovered;
        public event Action<CargoUpdatedEvent> OnCargoUpdated;
        public event Action<CargoFullEvent> OnCargoFull;
        public event Action<BunkerInventoryChangedEvent> OnBunkerInventoryChanged;
        public event Action<RecoveryBinChangedEvent> OnRecoveryBinChanged;
        public event Action<GaugeStateEvent> OnGaugeStateChanged;
        public event Action<GaugeWarningEnteredEvent> OnGaugeWarningEntered;
        public event Action<GaugeDepletedEvent> OnGaugeDepleted;
        public event Action<UpgradeLevelChangedEvent> OnUpgradeLevelChanged;
        public event Action<HammerImpactEvent> OnHammerImpact;
        public event Action<StrikeTargetChangedEvent> OnStrikeTargetChanged;
        public event Action<ZoneHeatChangedEvent> OnZoneHeatChanged;
        public event Action<SortieReturnEvent> OnSortieReturn;
        public event Action<InteractionFocusChangedEvent> OnInteractionFocusChanged;
        public event Action<BunkerNoticeEvent> OnBunkerNotice;
        public event Action<ProcessingBatchCompletedEvent> OnProcessingBatchCompleted;
        public event Action<PartExtractedEvent> OnPartExtracted;
        public event Action<PartRestoredEvent> OnPartRestored;
        public event Action<PartAssembledEvent> OnPartAssembled;
        public event Action<EquipmentCompletedEvent> OnEquipmentCompleted;
        public event Action<SonarWaveFiredEvent> OnSonarWaveFired;
        public event Action<RestorationStateChangedEvent> OnRestorationStateChanged;

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
        }

        private void OnDestroy()
        {
            if (Instance == this)
            {
                Instance = null;
            }
        }

        public void PublishGameStateChanged(GameStateChangedEvent evt) => OnGameStateChanged?.Invoke(evt);
        public void PublishTileCleared(TileClearedEvent evt) => OnTileCleared?.Invoke(evt);
        public void PublishSubsurfacePartDiscovered(SubsurfacePartDiscoveredEvent evt) => OnSubsurfacePartDiscovered?.Invoke(evt);
        public void PublishCargoUpdated(CargoUpdatedEvent evt) => OnCargoUpdated?.Invoke(evt);
        public void PublishCargoFull(CargoFullEvent evt) => OnCargoFull?.Invoke(evt);
        public void PublishBunkerInventoryChanged(BunkerInventoryChangedEvent evt) => OnBunkerInventoryChanged?.Invoke(evt);
        public void PublishRecoveryBinChanged(RecoveryBinChangedEvent evt) => OnRecoveryBinChanged?.Invoke(evt);
        public void PublishGaugeStateChanged(GaugeStateEvent evt) => OnGaugeStateChanged?.Invoke(evt);
        public void PublishGaugeWarningEntered(GaugeWarningEnteredEvent evt) => OnGaugeWarningEntered?.Invoke(evt);
        public void PublishGaugeDepleted(GaugeDepletedEvent evt) => OnGaugeDepleted?.Invoke(evt);
        public void PublishUpgradeLevelChanged(UpgradeLevelChangedEvent evt) => OnUpgradeLevelChanged?.Invoke(evt);
        public void PublishHammerImpact(HammerImpactEvent evt) => OnHammerImpact?.Invoke(evt);
        public void PublishStrikeTargetChanged(StrikeTargetChangedEvent evt) => OnStrikeTargetChanged?.Invoke(evt);
        public void PublishZoneHeatChanged(ZoneHeatChangedEvent evt) => OnZoneHeatChanged?.Invoke(evt);
        public void PublishSortieReturn(SortieReturnEvent evt) => OnSortieReturn?.Invoke(evt);
        public void PublishInteractionFocusChanged(InteractionFocusChangedEvent evt) => OnInteractionFocusChanged?.Invoke(evt);
        public void PublishBunkerNotice(BunkerNoticeEvent evt) => OnBunkerNotice?.Invoke(evt);
        public void PublishProcessingBatchCompleted(ProcessingBatchCompletedEvent evt) => OnProcessingBatchCompleted?.Invoke(evt);
        public void PublishPartExtracted(PartExtractedEvent evt) => OnPartExtracted?.Invoke(evt);
        public void PublishPartRestored(PartRestoredEvent evt) => OnPartRestored?.Invoke(evt);
        public void PublishPartAssembled(PartAssembledEvent evt) => OnPartAssembled?.Invoke(evt);
        public void PublishEquipmentCompleted(EquipmentCompletedEvent evt) => OnEquipmentCompleted?.Invoke(evt);
        public void PublishSonarWaveFired(SonarWaveFiredEvent evt) => OnSonarWaveFired?.Invoke(evt);
        public void PublishRestorationStateChanged(RestorationStateChangedEvent evt) => OnRestorationStateChanged?.Invoke(evt);
    }
}
