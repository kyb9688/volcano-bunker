using System;

namespace VolcanoBunker.Data
{
    /// <summary>
    /// 1단계 게임 상태 7종 (원본 src/Core/StateMachine/GameState.ts 1:1 매핑).
    /// </summary>
    public enum GameState
    {
        BUNKER_FPS = 0,
        DRONE_LINK_TRANSITION = 1,
        DRONE_SORTIE_FPV = 2,
        DRONE_RETURN_NORMAL = 3,
        DRONE_RETURN_EMERGENCY = 4,
        PART_RESTORATION_VIEW = 5,
        STAGE1_FINALE_BOARDING = 6
    }

    public enum GameViewMode
    {
        HumanFPS = 0,
        ConsoleZoom = 1,
        DroneFPV = 2,
        WorkbenchFocus = 3,
        Sequence = 4
    }

    public struct GameStatePolicy
    {
        public bool CursorLocked;
        public bool MovementEnabled;
        public GameViewMode View;
        public bool GaugeDrainActive;
        public bool SequenceControlled;
    }

    public enum RawMaterialType
    {
        VolcanicSlag = 0,
        CharredScrap = 1,
        RawObsidian = 2,
        MagmaCrystal = 3,
        SulfurDust = 4,
        PetrifiedPart = 5
    }

    public enum ProcessedCurrencyType
    {
        RebuildAlloy = 0,
        ThermalCell = 1,
        CoolantCartridge = 2
    }

    public enum EquipmentBlueprintId
    {
        Detector = 0,
        Exosuit = 1
    }

    /// <summary>
    /// 수집·복원·홀로그램 조립 대상 파츠 8종 (초반 탐지기 3종 + 심층 엑소슈트 5종).
    /// </summary>
    public enum ExosuitPartId
    {
        DetectorCoil = 0,
        DetectorLens = 1,
        DetectorCore = 2,
        Legs = 3,
        ChestArmor = 4,
        OxygenBackpack = 5,
        HelmetVisor = 6,
        PileBunkerArm = 7
    }

    public enum PartLifecycleState
    {
        BuriedInField = 0,
        InDroneCargo = 1,
        UnrestoredInBunker = 2,
        RestoredInBunker = 3,
        AssembledOnPad = 4
    }

    public enum TileSurfaceState
    {
        COVERED_CRUST = 0,
        CLEARED_SOIL = 1,
        EXPOSED_RUIN_FLOOR = 2
    }

    public enum UpgradeId
    {
        ChiselPower = 0,
        ChiselAttackSpeed = 1,
        DroneBatteryMax = 2,
        ThermalCooling = 3,
        CargoCapacity = 4,
        MoveSpeed = 5,
        PartScannerRange = 6,
        RefineryYield = 7,
        RestorationTool = 8
    }

    public enum HammerPhase
    {
        Ready = 0,
        Windup = 1,
        Strike = 2,
        Hitstop = 3,
        Recovery = 4
    }

    public enum HammerOutcome
    {
        Whiff = 0,
        Blocked = 1,
        Crack = 2,
        Shatter = 3
    }

    public enum StrikeTargetKind
    {
        None = 0,
        Tile = 1,
        Special = 2,
        Node = 3,
        Part = 4
    }

    public enum ReturnKind
    {
        Normal = 0,
        Emergency = 1
    }

    public enum BunkerInteractionType
    {
        DroneConsole = 0,
        UniversalRefiner = 1,
        RestorationWorkbench = 2,
        HologramAssemblyPad = 3,
        UpgradeTerminal = 4
    }

    public static class GameEnumExtensions
    {
        public static readonly RawMaterialType[] BulkRawMaterials =
        {
            RawMaterialType.VolcanicSlag,
            RawMaterialType.CharredScrap,
            RawMaterialType.RawObsidian,
            RawMaterialType.MagmaCrystal,
            RawMaterialType.SulfurDust
        };

        public static readonly ProcessedCurrencyType[] AllCurrencies =
        {
            ProcessedCurrencyType.RebuildAlloy,
            ProcessedCurrencyType.ThermalCell,
            ProcessedCurrencyType.CoolantCartridge
        };

        public static readonly ExosuitPartId[] DetectorParts =
        {
            ExosuitPartId.DetectorCoil,
            ExosuitPartId.DetectorLens,
            ExosuitPartId.DetectorCore
        };

        public static readonly ExosuitPartId[] ExosuitParts =
        {
            ExosuitPartId.Legs,
            ExosuitPartId.ChestArmor,
            ExosuitPartId.OxygenBackpack,
            ExosuitPartId.HelmetVisor,
            ExosuitPartId.PileBunkerArm
        };

        public static readonly ExosuitPartId[] AllParts =
        {
            ExosuitPartId.DetectorCoil,
            ExosuitPartId.DetectorLens,
            ExosuitPartId.DetectorCore,
            ExosuitPartId.Legs,
            ExosuitPartId.ChestArmor,
            ExosuitPartId.OxygenBackpack,
            ExosuitPartId.HelmetVisor,
            ExosuitPartId.PileBunkerArm
        };

        public static EquipmentBlueprintId GetBlueprintOf(this ExosuitPartId partId)
        {
            return IsEarlyDetectorPart(partId) ? EquipmentBlueprintId.Detector : EquipmentBlueprintId.Exosuit;
        }

        public static bool IsEarlyDetectorPart(this ExosuitPartId partId)
        {
            return partId == ExosuitPartId.DetectorCoil
                || partId == ExosuitPartId.DetectorLens
                || partId == ExosuitPartId.DetectorCore;
        }

        public static ExosuitPartId[] GetBlueprintParts(EquipmentBlueprintId blueprintId)
        {
            return blueprintId == EquipmentBlueprintId.Detector ? DetectorParts : ExosuitParts;
        }

        public static string ToDisplayName(this EquipmentBlueprintId blueprintId)
        {
            switch (blueprintId)
            {
                case EquipmentBlueprintId.Detector: return "소나 탐지기";
                case EquipmentBlueprintId.Exosuit: return "엑소슈트";
                default: return blueprintId.ToString();
            }
        }

        public static string ToDisplayName(this ExosuitPartId partId)
        {
            switch (partId)
            {
                case ExosuitPartId.DetectorCoil: return "탐지기 공진 코일";
                case ExosuitPartId.DetectorLens: return "탐지기 파동 렌즈";
                case ExosuitPartId.DetectorCore: return "탐지기 연산 코어";
                case ExosuitPartId.Legs: return "유압 다리 구동계";
                case ExosuitPartId.ChestArmor: return "방열 흉부 장갑";
                case ExosuitPartId.OxygenBackpack: return "산소·냉각 백팩";
                case ExosuitPartId.HelmetVisor: return "강화 바이저 헬멧";
                case ExosuitPartId.PileBunkerArm: return "유압 파일 벙커 팔";
                default: return partId.ToString();
            }
        }

        public static bool IsBulkRawMaterial(this RawMaterialType type)
        {
            return type != RawMaterialType.PetrifiedPart;
        }

        public static bool TryParseRawMaterial(string value, out RawMaterialType result)
        {
            return Enum.TryParse(value, true, out result);
        }

        public static bool TryParseCurrency(string value, out ProcessedCurrencyType result)
        {
            return Enum.TryParse(value, true, out result);
        }

        public static bool TryParseUpgradeId(string value, out UpgradeId result)
        {
            return Enum.TryParse(value, true, out result);
        }

        public static bool TryParsePartId(string value, out ExosuitPartId result)
        {
            return Enum.TryParse(value, true, out result);
        }

        public static TileSurfaceState ParseSurfaceState(string value)
        {
            if (string.Equals(value, "EXPOSED_RUIN_FLOOR", StringComparison.OrdinalIgnoreCase))
            {
                return TileSurfaceState.EXPOSED_RUIN_FLOOR;
            }
            if (string.Equals(value, "CLEARED_SOIL", StringComparison.OrdinalIgnoreCase))
            {
                return TileSurfaceState.CLEARED_SOIL;
            }
            return TileSurfaceState.COVERED_CRUST;
        }

        public static string ToDisplayName(this RawMaterialType type)
        {
            switch (type)
            {
                case RawMaterialType.VolcanicSlag: return "화산재 슬래그";
                case RawMaterialType.CharredScrap: return "탄화 고철";
                case RawMaterialType.RawObsidian: return "흑요석 원석";
                case RawMaterialType.MagmaCrystal: return "마그마 결정";
                case RawMaterialType.SulfurDust: return "유황 분진";
                case RawMaterialType.PetrifiedPart: return "석화 파츠";
                default: return type.ToString();
            }
        }

        public static string ToDisplayName(this ProcessedCurrencyType currency)
        {
            switch (currency)
            {
                case ProcessedCurrencyType.RebuildAlloy: return "재건 합금";
                case ProcessedCurrencyType.ThermalCell: return "열전지";
                case ProcessedCurrencyType.CoolantCartridge: return "냉각제";
                default: return currency.ToString();
            }
        }
    }
}
