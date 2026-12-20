using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.Economy
{
    public interface IEconomyUpgradeListener
    {
        void ApplyUpgradeEffects(UpgradeManager upgrades);
    }

    /// <summary>
    /// 경제/인벤토리/업그레이드/가공 루프 루트 컴포넌트.
    /// 귀환 정산(ISortieSettler) 및 업그레이드 효과 브로드캐스트를 담당한다.
    /// </summary>
    public class GameEconomyRoot : MonoBehaviour, ISortieSettler
    {
        public static GameEconomyRoot Instance { get; private set; }

        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public ProcessingWorkshopController workshopController;
        public Transform droneMagnetTarget;
        public MonoBehaviour[] upgradeListenerBehaviours;

        public CargoHold Cargo { get; private set; }
        public BunkerInventory Inventory { get; private set; }
        public UpgradeManager Upgrades { get; private set; }

        public event System.Action<RecoveryReport> OnReturnSettled;

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;

            if (config != null) config.EnsureLoaded();
            Inventory = new BunkerInventory(eventBus);
            Upgrades = new UpgradeManager(config, Inventory, eventBus);

            int initialCargo = Mathf.FloorToInt(Upgrades.EvaluateCurrentEffect(UpgradeId.CargoCapacity));
            Cargo = new CargoHold(eventBus, initialCargo);

            if (workshopController != null)
            {
                workshopController.Initialize(config, Inventory, Upgrades, eventBus);
            }
        }

        private void OnEnable()
        {
            if (eventBus != null)
            {
                eventBus.OnUpgradeLevelChanged += HandleUpgradeChanged;
            }
        }

        private void OnDisable()
        {
            if (eventBus != null)
            {
                eventBus.OnUpgradeLevelChanged -= HandleUpgradeChanged;
            }
        }

        private void Start()
        {
            ApplyAllUpgrades();
            Cargo.Announce();
            Inventory.AnnounceAll();
        }

        private void OnDestroy()
        {
            if (Instance == this)
            {
                Instance = null;
            }
        }

        public string SettleReturn(ReturnKind kind)
        {
            float lossRatio = config != null
                ? config.ExteriorZones.gaugeFormulaParams.emergencyCargoLossRatio
                : 0.35f;

            RecoveryReport report = kind == ReturnKind.Emergency
                ? Inventory.ResolveEmergencyReturn(Cargo, lossRatio)
                : Inventory.ResolveNormalReturn(Cargo);

            OnReturnSettled?.Invoke(report);
            return report.ToSummaryString();
        }

        private void HandleUpgradeChanged(UpgradeLevelChangedEvent evt)
        {
            ApplyAllUpgrades();
        }

        public void ApplyAllUpgrades()
        {
            if (Upgrades == null || Cargo == null) return;
            Cargo.SetMaxCapacity(Mathf.FloorToInt(Upgrades.EvaluateCurrentEffect(UpgradeId.CargoCapacity)));

            if (upgradeListenerBehaviours == null) return;
            for (int i = 0; i < upgradeListenerBehaviours.Length; i++)
            {
                if (upgradeListenerBehaviours[i] is IEconomyUpgradeListener listener)
                {
                    listener.ApplyUpgradeEffects(Upgrades);
                }
            }
        }
    }
}
