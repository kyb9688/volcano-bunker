using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.UI;
using VolcanoBunker.Bunker;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;
using VolcanoBunker.Player;

namespace VolcanoBunker.UI
{
    public class UpgradeRowView
    {
        public UpgradeId Id;
        public Text LabelText;
        public Button BuyButton;
        public Text BuyButtonText;
    }

    /// <summary>
    /// 최소 기능 프로토타입 HUD (UnityEngine.UI 전용, TMP 의존성 없음).
    /// - 벙커 HUD: 원자재/가공재화/미복원·복원 파츠/홀로그램 조립 진행도
    /// - 드론 HUD: 배터리/열부하/적재/구역 + 탐지기 소나 상태
    /// - 복원 작업대 HUD: 남은 껍질 수, 360° 회전 안내, Lv.3 초음파 자동 복원('딸깍') 버튼
    /// </summary>
    public class PrototypeHudController : MonoBehaviour
    {
        [Header("Core References")]
        public Font uiFont;
        public GameEventBus eventBus;
        public GameStateManager stateManager;
        public GameEconomyRoot economyRoot;
        public BunkerFirstPersonController bunkerController;
        public DetectorSystem detectorSystem;
        public PartRestorationWorkbench restorationWorkbench;
        public Transform droneCompassSource;

        [Header("Panels")]
        public GameObject bunkerPanel;
        public GameObject dronePanel;
        public GameObject upgradePanel;
        public GameObject restorationPanel;

        [Header("Shared Elements")]
        public Image crosshairImage;
        public Image[] crosshairParts;
        public Text promptText;
        public Text noticeText;
        public Text stateBadgeText;
        public Text targetInfoText;

        [Header("Drone Elements")]
        public Text compassText;
        public Text fpvZoneBadgeText;
        public Slider batterySlider;
        public Image batteryFillImage;
        public Text batteryText;
        public Text batteryPercentText;
        public Slider heatSlider;
        public Text heatStatusText;
        public Text cargoText;
        public Text coolantText;
        public Text zoneText;
        public Text detectorStatusText;

        [Header("Bunker Elements")]
        public Text binSummaryText;
        public Text currencySummaryText;
        public Text partsSummaryText;

        [Header("Restoration Overlay Elements")]
        public Text restorationTitleText;
        public Text restorationShellText;
        public Button ultrasonicAutoButton;
        public Text ultrasonicAutoButtonText;
        public Button exitRestorationButton;

        [Header("Upgrade Panel")]
        public Transform upgradeListParent;
        public Button closeUpgradeButton;

        private readonly List<UpgradeRowView> _upgradeRows = new List<UpgradeRowView>();
        private float _noticeTimer;
        private Font _uiFont;
        private string _activeFocusPrompt = "";
        private bool _showingLockHint;
        private string _lastSonarHint = "탐지기 미장착";

        private void Awake()
        {
            _uiFont = uiFont != null ? uiFont : Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (_uiFont == null)
            {
                _uiFont = Resources.GetBuiltinResource<Font>("Arial.ttf");
            }
            if (closeUpgradeButton != null)
            {
                closeUpgradeButton.onClick.AddListener(() => ToggleUpgradePanel(false));
            }
            if (ultrasonicAutoButton != null)
            {
                ultrasonicAutoButton.onClick.AddListener(() => restorationWorkbench?.TriggerUltrasonicAutoRestore());
            }
            if (exitRestorationButton != null)
            {
                exitRestorationButton.onClick.AddListener(() => restorationWorkbench?.ExitWorkbench());
            }
            if (upgradePanel != null) upgradePanel.SetActive(false);
            if (restorationPanel != null) restorationPanel.SetActive(false);
        }

        private void OnEnable()
        {
            if (eventBus != null)
            {
                eventBus.OnGameStateChanged += HandleGameStateChanged;
                eventBus.OnGaugeStateChanged += HandleGaugeStateChanged;
                eventBus.OnCargoUpdated += HandleCargoUpdated;
                eventBus.OnCargoFull += HandleCargoFull;
                eventBus.OnRecoveryBinChanged += HandleBinChanged;
                eventBus.OnBunkerInventoryChanged += HandleCurrencyChanged;
                eventBus.OnZoneHeatChanged += HandleZoneChanged;
                eventBus.OnInteractionFocusChanged += HandleFocusChanged;
                eventBus.OnStrikeTargetChanged += HandleStrikeTargetChanged;
                eventBus.OnBunkerNotice += HandleNotice;
                eventBus.OnUpgradeLevelChanged += HandleUpgradeChanged;
                eventBus.OnPartRestored += HandlePartLifecycleRefresh;
                eventBus.OnPartAssembled += HandlePartAssembledRefresh;
                eventBus.OnEquipmentCompleted += HandleEquipmentCompletedRefresh;
                eventBus.OnSonarWaveFired += HandleSonarWaveFired;
                eventBus.OnRestorationStateChanged += HandleRestorationStateChanged;
            }
            if (bunkerController != null)
            {
                bunkerController.OnUpgradeTerminalRequested += HandleUpgradeTerminalRequested;
            }
        }

        private void OnDisable()
        {
            if (eventBus != null)
            {
                eventBus.OnGameStateChanged -= HandleGameStateChanged;
                eventBus.OnGaugeStateChanged -= HandleGaugeStateChanged;
                eventBus.OnCargoUpdated -= HandleCargoUpdated;
                eventBus.OnCargoFull -= HandleCargoFull;
                eventBus.OnRecoveryBinChanged -= HandleBinChanged;
                eventBus.OnBunkerInventoryChanged -= HandleCurrencyChanged;
                eventBus.OnZoneHeatChanged -= HandleZoneChanged;
                eventBus.OnInteractionFocusChanged -= HandleFocusChanged;
                eventBus.OnStrikeTargetChanged -= HandleStrikeTargetChanged;
                eventBus.OnBunkerNotice -= HandleNotice;
                eventBus.OnUpgradeLevelChanged -= HandleUpgradeChanged;
                eventBus.OnPartRestored -= HandlePartLifecycleRefresh;
                eventBus.OnPartAssembled -= HandlePartAssembledRefresh;
                eventBus.OnEquipmentCompleted -= HandleEquipmentCompletedRefresh;
                eventBus.OnSonarWaveFired -= HandleSonarWaveFired;
                eventBus.OnRestorationStateChanged -= HandleRestorationStateChanged;
            }
            if (bunkerController != null)
            {
                bunkerController.OnUpgradeTerminalRequested -= HandleUpgradeTerminalRequested;
            }
        }

        private void Start()
        {
            BuildUpgradeRowsIfNeeded();
            RefreshBunkerSummaries();
            RefreshUpgradeRows();
            if (stateManager != null)
            {
                ApplyModePanels(stateManager.CurrentState);
            }
            if (noticeText != null) noticeText.text = "";
            if (promptText != null) promptText.text = "";
            if (targetInfoText != null) targetInfoText.text = "";
        }

        private void Update()
        {
            float dt = Time.deltaTime;
            if (_noticeTimer > 0f)
            {
                _noticeTimer -= dt;
                if (_noticeTimer <= 0f && noticeText != null)
                {
                    noticeText.text = "";
                }
            }

            if (Input.GetKeyDown(KeyCode.Tab) && stateManager != null && stateManager.CurrentState == GameState.BUNKER_FPS)
            {
                bool nextOpen = upgradePanel == null || !upgradePanel.activeSelf;
                ToggleUpgradePanel(nextOpen);
            }
            else if (Input.GetKeyDown(KeyCode.Escape) && upgradePanel != null && upgradePanel.activeSelf)
            {
                ToggleUpgradePanel(false);
            }

            UpdatePointerLockHint();
            UpdateDetectorHudText();
            UpdateCompassText();
        }

        private void UpdateCompassText()
        {
            if (compassText == null || droneCompassSource == null) return;
            float yaw = droneCompassSource.eulerAngles.y;
            float heading = Mathf.Repeat(yaw - 180f, 360f);
            string[] dirs = { "N", "NE", "E", "SE", "S", "SW", "W", "NW" };
            int idx = Mathf.RoundToInt(heading / 45f) % 8;
            compassText.text = $"◄  NW    330    345    [{dirs[idx]} {Mathf.RoundToInt(heading):000}°]    015    030    NE  ►";
        }

        private void UpdatePointerLockHint()
        {
            if (promptText == null || stateManager == null) return;

            bool needsLock = !stateManager.IsUiModalOpen
                          && stateManager.CurrentPolicy.CursorLocked
                          && Cursor.lockState != CursorLockMode.Locked;

            if (needsLock && string.IsNullOrEmpty(_activeFocusPrompt))
            {
                promptText.text = "화면을 클릭하여 시점 조작 시작 (ESC: 커서 해제)";
                _showingLockHint = true;
            }
            else if (_showingLockHint)
            {
                promptText.text = _activeFocusPrompt;
                _showingLockHint = false;
            }
        }

        private void UpdateDetectorHudText()
        {
            if (detectorStatusText == null || detectorSystem == null) return;
            if (!detectorSystem.IsUnlocked)
            {
                detectorStatusText.text = "소나 탐지기: 미장착 (초반 부품 3종 조립 필요)";
                return;
            }
            detectorStatusText.text = $"소나: {detectorSystem.CooldownRemaining:F1}s | 반경 {detectorSystem.CurrentRadiusMeters:F0}m | {_lastSonarHint}";
        }

        public void ToggleUpgradePanel(bool open)
        {
            if (upgradePanel != null)
            {
                upgradePanel.SetActive(open);
            }
            if (open)
            {
                RefreshUpgradeRows();
            }
            stateManager?.SetUiModalOpen(open);
        }

        private void HandleUpgradeTerminalRequested()
        {
            bool nextOpen = upgradePanel == null || !upgradePanel.activeSelf;
            ToggleUpgradePanel(nextOpen);
        }

        private void HandleGameStateChanged(GameStateChangedEvent evt)
        {
            ApplyModePanels(evt.Current);
            if (evt.Current != GameState.BUNKER_FPS && upgradePanel != null && upgradePanel.activeSelf)
            {
                upgradePanel.SetActive(false);
            }
            RefreshBunkerSummaries();
        }

        private void ApplyModePanels(GameState state)
        {
            bool isDrone = state == GameState.DRONE_SORTIE_FPV
                        || state == GameState.DRONE_RETURN_NORMAL
                        || state == GameState.DRONE_RETURN_EMERGENCY;
            bool isRestore = state == GameState.PART_RESTORATION_VIEW;

            if (bunkerPanel != null) bunkerPanel.SetActive(!isDrone && !isRestore);
            if (dronePanel != null) dronePanel.SetActive(isDrone);
            if (restorationPanel != null) restorationPanel.SetActive(isRestore);
            if (crosshairImage != null) crosshairImage.enabled = !isRestore;
            if (crosshairParts != null)
            {
                for (int i = 0; i < crosshairParts.Length; i++)
                {
                    if (crosshairParts[i] != null) crosshairParts[i].enabled = !isRestore;
                }
            }

            if (stateBadgeText != null)
            {
                stateBadgeText.text = isDrone
                    ? "DRN-01  ●  FPV LINK"
                    : (isRestore ? "BENCH-01  ●  360° RESTORATION" : "BUNKER-01  ●  INTERIOR");
            }
        }

        private void HandleGaugeStateChanged(GaugeStateEvent evt)
        {
            float ratio = evt.Max > 0f ? evt.Current / evt.Max : 0f;
            if (batterySlider != null) batterySlider.value = ratio;
            if (batteryFillImage != null)
            {
                batteryFillImage.color = evt.IsWarning
                    ? new Color(1.0f, 0.25f, 0.18f)
                    : new Color(0.20f, 0.85f, 0.65f);
            }
            if (batteryText != null)
            {
                batteryText.text = $"배터리 {evt.Current:F0} / {evt.Max:F0}";
            }
            if (batteryPercentText != null)
            {
                batteryPercentText.text = $"{Mathf.RoundToInt(ratio * 100f)}%";
            }
            if (heatSlider != null)
            {
                heatSlider.value = Mathf.Clamp01(evt.HeatLoadRatio);
            }
            if (heatStatusText != null)
            {
                heatStatusText.text = evt.HeatLoadRatio > 0.65f ? "과열 주의" : "안전";
                heatStatusText.color = evt.HeatLoadRatio > 0.65f ? new Color(1f, 0.42f, 0.16f) : new Color(0.28f, 0.92f, 0.56f);
            }
        }

        private void HandleCargoUpdated(CargoUpdatedEvent evt)
        {
            if (cargoText != null)
            {
                int partCount = economyRoot != null && economyRoot.Cargo != null ? economyRoot.Cargo.CarriedParts.Count : 0;
                cargoText.text = $"적재함 {evt.CurrentLoad} / {evt.MaxCapacity}  |  미복원 파츠 {partCount}";
            }
        }

        private void HandleCargoFull(CargoFullEvent evt)
        {
            ShowNotice("적재함이 가득 찼습니다! R 키로 벙커에 귀환해 정산하세요.", true);
        }

        private void HandleBinChanged(RecoveryBinChangedEvent evt) => RefreshBunkerSummaries();

        private void HandleCurrencyChanged(BunkerInventoryChangedEvent evt)
        {
            RefreshBunkerSummaries();
            RefreshUpgradeRows();
        }

        private void HandleUpgradeChanged(UpgradeLevelChangedEvent evt) => RefreshUpgradeRows();

        private void HandlePartLifecycleRefresh(PartRestoredEvent evt) => RefreshBunkerSummaries();
        private void HandlePartAssembledRefresh(PartAssembledEvent evt) => RefreshBunkerSummaries();
        private void HandleEquipmentCompletedRefresh(EquipmentCompletedEvent evt) => RefreshBunkerSummaries();

        private void HandleSonarWaveFired(SonarWaveFiredEvent evt)
        {
            _lastSonarHint = evt.NearestHint;
        }

        private void HandleRestorationStateChanged(RestorationStateChangedEvent evt)
        {
            if (restorationPanel != null) restorationPanel.SetActive(evt.Active);
            if (!evt.Active) return;

            if (restorationTitleText != null)
            {
                restorationTitleText.text = $"360° 파츠 복원: {evt.DisplayName}  (공구 Lv.{evt.ToolLevel})";
            }
            if (restorationShellText != null)
            {
                restorationShellText.text = $"남은 화산암 껍질: {evt.RemainingShells} / {evt.TotalShells}";
            }
            bool unlocked = GameFormulas.IsUltrasonicAutoUnlocked(evt.ToolLevel, 3);
            if (ultrasonicAutoButton != null) ultrasonicAutoButton.interactable = unlocked;
            if (ultrasonicAutoButtonText != null)
            {
                ultrasonicAutoButtonText.text = unlocked ? "초음파 자동 복원 (딸깍)" : "자동 복원 (Lv.3 해금)";
            }
        }

        private void HandleZoneChanged(ZoneHeatChangedEvent evt)
        {
            if (zoneText != null)
            {
                zoneText.text = $"{evt.ZoneId} ({evt.DisplayName})  열기 x{evt.HeatMultiplier:F1}";
            }
            if (fpvZoneBadgeText != null)
            {
                fpvZoneBadgeText.text = $"{evt.ZoneId} · {evt.DisplayName}  (x{evt.HeatMultiplier:F1})";
            }
        }

        private void HandleFocusChanged(InteractionFocusChangedEvent evt)
        {
            _activeFocusPrompt = string.IsNullOrEmpty(evt.Prompt) ? "" : evt.Prompt;
            if (promptText != null)
            {
                promptText.text = _activeFocusPrompt;
                _showingLockHint = false;
            }
        }

        private void HandleStrikeTargetChanged(StrikeTargetChangedEvent evt)
        {
            Color targetColor = new Color(1f, 1f, 1f, 0.72f);
            switch (evt.Kind)
            {
                case StrikeTargetKind.Part:
                    targetColor = new Color(0.15f, 0.95f, 1.0f);
                    break;
                case StrikeTargetKind.Special:
                    targetColor = new Color(1.0f, 0.72f, 0.20f);
                    break;
                case StrikeTargetKind.Tile:
                case StrikeTargetKind.Node:
                    targetColor = new Color(1.0f, 0.88f, 0.45f);
                    break;
            }
            if (crosshairImage != null) crosshairImage.color = targetColor;
            if (crosshairParts != null)
            {
                for (int i = 0; i < crosshairParts.Length; i++)
                {
                    if (crosshairParts[i] != null) crosshairParts[i].color = targetColor;
                }
            }
            if (targetInfoText != null)
            {
                targetInfoText.text = evt.Kind == StrikeTargetKind.None
                    ? ""
                    : $"{evt.TargetId} ({Mathf.RoundToInt(evt.HpRatio * 100f)}%)";
            }
        }

        private void HandleNotice(BunkerNoticeEvent evt)
        {
            ShowNotice(evt.Text, evt.IsWarning);
        }

        private void ShowNotice(string text, bool isWarning)
        {
            if (noticeText == null) return;
            noticeText.text = text;
            noticeText.color = isWarning ? new Color(1f, 0.45f, 0.25f) : new Color(0.92f, 0.98f, 1f);
            _noticeTimer = 3.6f;
        }

        private void RefreshBunkerSummaries()
        {
            if (economyRoot == null || economyRoot.Inventory == null) return;
            var inv = economyRoot.Inventory;

            if (binSummaryText != null)
            {
                binSummaryText.text =
                    $"원자재  슬래그:{inv.BinAmount(RawMaterialType.VolcanicSlag)}  " +
                    $"고철:{inv.BinAmount(RawMaterialType.CharredScrap)}  " +
                    $"흑요석:{inv.BinAmount(RawMaterialType.RawObsidian)}  " +
                    $"결정:{inv.BinAmount(RawMaterialType.MagmaCrystal)}  " +
                    $"유황:{inv.BinAmount(RawMaterialType.SulfurDust)}";
            }
            if (currencySummaryText != null)
            {
                currencySummaryText.text =
                    $"재화  합금:{inv.CurrencyAmount(ProcessedCurrencyType.RebuildAlloy)}  " +
                    $"열전지:{inv.CurrencyAmount(ProcessedCurrencyType.ThermalCell)}  " +
                    $"냉각제:{inv.CurrencyAmount(ProcessedCurrencyType.CoolantCartridge)}";
            }
            if (coolantText != null)
            {
                coolantText.text = $"[C] 냉각제 x{inv.CurrencyAmount(ProcessedCurrencyType.CoolantCartridge)}";
            }
            if (partsSummaryText != null)
            {
                int unrestored = inv.CountPartsInState(PartLifecycleState.UnrestoredInBunker);
                int restored = inv.CountPartsInState(PartLifecycleState.RestoredInBunker);
                int detDone = inv.CountAssembledInBlueprint(EquipmentBlueprintId.Detector);
                int exoDone = inv.CountAssembledInBlueprint(EquipmentBlueprintId.Exosuit);
                partsSummaryText.text = $"파츠 미복원:{unrestored} 복원:{restored} | 탐지기 {detDone}/3 슈트 {exoDone}/5";
            }
        }

        private void BuildUpgradeRowsIfNeeded()
        {
            if (_upgradeRows.Count > 0 || upgradeListParent == null) return;

            foreach (UpgradeId id in Enum.GetValues(typeof(UpgradeId)))
            {
                var rowGo = new GameObject($"UpgradeRow_{id}", typeof(RectTransform), typeof(Image));
                rowGo.transform.SetParent(upgradeListParent, false);
                var rowBg = rowGo.GetComponent<Image>();
                rowBg.color = new Color(0.14f, 0.17f, 0.22f, 0.92f);
                var rt = rowGo.GetComponent<RectTransform>();
                rt.sizeDelta = new Vector2(0f, 38f);

                var labelGo = new GameObject("Label", typeof(RectTransform), typeof(Text));
                labelGo.transform.SetParent(rowGo.transform, false);
                var labelRt = labelGo.GetComponent<RectTransform>();
                labelRt.anchorMin = new Vector2(0f, 0f);
                labelRt.anchorMax = new Vector2(0.72f, 1f);
                labelRt.offsetMin = new Vector2(12f, 0f);
                labelRt.offsetMax = new Vector2(-6f, 0f);
                var labelText = labelGo.GetComponent<Text>();
                labelText.font = _uiFont;
                labelText.fontSize = 14;
                labelText.color = Color.white;
                labelText.alignment = TextAnchor.MiddleLeft;

                var btnGo = new GameObject("BuyBtn", typeof(RectTransform), typeof(Image), typeof(Button));
                btnGo.transform.SetParent(rowGo.transform, false);
                var btnRt = btnGo.GetComponent<RectTransform>();
                btnRt.anchorMin = new Vector2(0.74f, 0.12f);
                btnRt.anchorMax = new Vector2(0.98f, 0.88f);
                btnRt.offsetMin = Vector2.zero;
                btnRt.offsetMax = Vector2.zero;
                btnGo.GetComponent<Image>().color = new Color(0.20f, 0.56f, 0.42f, 1f);
                var btn = btnGo.GetComponent<Button>();

                var btnTextGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
                btnTextGo.transform.SetParent(btnGo.transform, false);
                var btnTextRt = btnTextGo.GetComponent<RectTransform>();
                btnTextRt.anchorMin = Vector2.zero;
                btnTextRt.anchorMax = Vector2.one;
                btnTextRt.offsetMin = Vector2.zero;
                btnTextRt.offsetMax = Vector2.zero;
                var btnText = btnTextGo.GetComponent<Text>();
                btnText.font = _uiFont;
                btnText.fontSize = 13;
                btnText.color = Color.white;
                btnText.alignment = TextAnchor.MiddleCenter;

                UpgradeId capturedId = id;
                btn.onClick.AddListener(() =>
                {
                    if (economyRoot != null && economyRoot.Upgrades != null)
                    {
                        bool ok = economyRoot.Upgrades.TryPurchaseUpgrade(capturedId, out string msg);
                        ShowNotice(msg, !ok);
                        RefreshUpgradeRows();
                    }
                });

                _upgradeRows.Add(new UpgradeRowView
                {
                    Id = id,
                    LabelText = labelText,
                    BuyButton = btn,
                    BuyButtonText = btnText
                });
            }
        }

        private void RefreshUpgradeRows()
        {
            if (economyRoot == null || economyRoot.Upgrades == null) return;
            BuildUpgradeRowsIfNeeded();

            for (int i = 0; i < _upgradeRows.Count; i++)
            {
                var row = _upgradeRows[i];
                var snap = economyRoot.Upgrades.SnapshotOf(row.Id);
                string valueStr = string.Equals(snap.FormulaType, "CycleRate", StringComparison.OrdinalIgnoreCase)
                    ? $"{(1f / Mathf.Max(0.01f, snap.CurrentValue)):F2}s"
                    : $"{snap.CurrentValue:F2}";

                var sb = new StringBuilder();
                sb.Append($"{snap.DisplayName}  Lv.{snap.Level}/{snap.MaxLevel}  ({valueStr})");
                if (!snap.IsMaxLevel && snap.Costs.Count > 0)
                {
                    sb.Append("  |  비용: ");
                    for (int c = 0; c < snap.Costs.Count; c++)
                    {
                        if (c > 0) sb.Append(", ");
                        sb.Append($"{snap.Costs[c].Currency.ToDisplayName()} {snap.Costs[c].Amount}");
                    }
                }

                row.LabelText.text = sb.ToString();
                row.BuyButton.interactable = snap.Affordable;
                row.BuyButtonText.text = snap.IsMaxLevel ? "MAX" : (snap.Affordable ? "업그레이드" : "재화 부족");
            }
        }
    }
}
