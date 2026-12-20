using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using VolcanoBunker.Data;

namespace VolcanoBunker.Core
{
    public interface IRigControllable
    {
        void SetRigActive(bool active);
        void SetMovementEnabled(bool enabled);
        void TeleportTo(Vector3 position, float yawDeg, float pitchDeg = 0f);
    }

    public interface IGaugeController
    {
        void ResetToFull();
        void SetDrainActive(bool active);
    }

    public interface ISortieSettler
    {
        string SettleReturn(ReturnKind kind);
    }

    /// <summary>
    /// 중앙 게임 상태 머신 (원본 TransitionTable + GameStateManager 1:1 이식).
    /// 벙커 FPS ↔ 외부 드론 모드 전환, 출격/귀환 시퀀스, 자원 정산 호출을 조율한다.
    /// </summary>
    public class GameStateManager : MonoBehaviour
    {
        public static GameStateManager Instance { get; private set; }

        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public MonoBehaviour bunkerRigBehaviour;
        public MonoBehaviour droneRigBehaviour;
        public MonoBehaviour gaugeBehaviour;
        public MonoBehaviour economyBehaviour;
        public Camera bunkerCamera;
        public Camera droneCamera;
        public Camera restorationCamera;
        public Transform bunkerSpawnPoint;
        public Transform droneSpawnPoint;

        [Header("Transition Timing (Overrides if > 0, else Config)")]
        public float linkTransitionDurationOverride = 0.55f;
        public float returnDurationOverride = 0f;

        [Header("Runtime State")]
        [SerializeField] private GameState currentState = GameState.BUNKER_FPS;
        [SerializeField] private bool uiModalOpen;

        private bool _transitioning;
        private Coroutine _sequenceRoutine;

        private IRigControllable BunkerRig => bunkerRigBehaviour as IRigControllable;
        private IRigControllable DroneRig => droneRigBehaviour as IRigControllable;
        private IGaugeController Gauge => gaugeBehaviour as IGaugeController;
        private ISortieSettler Settler => economyBehaviour as ISortieSettler;

        private static readonly Dictionary<GameState, GameState[]> AllowedTransitions =
            new Dictionary<GameState, GameState[]>
            {
                { GameState.BUNKER_FPS, new[] { GameState.DRONE_LINK_TRANSITION, GameState.PART_RESTORATION_VIEW, GameState.STAGE1_FINALE_BOARDING } },
                { GameState.DRONE_LINK_TRANSITION, new[] { GameState.DRONE_SORTIE_FPV } },
                { GameState.DRONE_SORTIE_FPV, new[] { GameState.DRONE_RETURN_NORMAL, GameState.DRONE_RETURN_EMERGENCY } },
                { GameState.DRONE_RETURN_NORMAL, new[] { GameState.BUNKER_FPS } },
                { GameState.DRONE_RETURN_EMERGENCY, new[] { GameState.BUNKER_FPS } },
                { GameState.PART_RESTORATION_VIEW, new[] { GameState.BUNKER_FPS } },
                { GameState.STAGE1_FINALE_BOARDING, new[] { GameState.BUNKER_FPS } }
            };

        public GameState CurrentState => currentState;
        public GameStatePolicy CurrentPolicy => GetPolicy(currentState);
        public bool IsUiModalOpen => uiModalOpen;

        public static GameStatePolicy GetPolicy(GameState state)
        {
            switch (state)
            {
                case GameState.BUNKER_FPS:
                    return new GameStatePolicy { CursorLocked = true, MovementEnabled = true, View = GameViewMode.HumanFPS, GaugeDrainActive = false, SequenceControlled = false };
                case GameState.DRONE_LINK_TRANSITION:
                    return new GameStatePolicy { CursorLocked = true, MovementEnabled = false, View = GameViewMode.ConsoleZoom, GaugeDrainActive = false, SequenceControlled = true };
                case GameState.DRONE_SORTIE_FPV:
                    return new GameStatePolicy { CursorLocked = true, MovementEnabled = true, View = GameViewMode.DroneFPV, GaugeDrainActive = true, SequenceControlled = false };
                case GameState.DRONE_RETURN_NORMAL:
                case GameState.DRONE_RETURN_EMERGENCY:
                    return new GameStatePolicy { CursorLocked = true, MovementEnabled = false, View = GameViewMode.DroneFPV, GaugeDrainActive = false, SequenceControlled = true };
                case GameState.PART_RESTORATION_VIEW:
                    return new GameStatePolicy { CursorLocked = false, MovementEnabled = false, View = GameViewMode.WorkbenchFocus, GaugeDrainActive = false, SequenceControlled = false };
                case GameState.STAGE1_FINALE_BOARDING:
                default:
                    return new GameStatePolicy { CursorLocked = true, MovementEnabled = false, View = GameViewMode.Sequence, GaugeDrainActive = false, SequenceControlled = true };
            }
        }

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
        }

        private void OnEnable()
        {
            if (eventBus != null)
            {
                eventBus.OnGaugeDepleted += HandleGaugeDepleted;
            }
        }

        private void OnDisable()
        {
            if (eventBus != null)
            {
                eventBus.OnGaugeDepleted -= HandleGaugeDepleted;
            }
        }

        private void Start()
        {
            if (bunkerSpawnPoint != null && BunkerRig != null)
            {
                BunkerRig.TeleportTo(bunkerSpawnPoint.position, bunkerSpawnPoint.eulerAngles.y, 0f);
            }
            if (droneSpawnPoint != null && DroneRig != null)
            {
                DroneRig.TeleportTo(droneSpawnPoint.position, droneSpawnPoint.eulerAngles.y, -10f);
            }
            ApplyStatePolicy(currentState);
            eventBus?.PublishGameStateChanged(new GameStateChangedEvent { Previous = currentState, Current = currentState });
        }

        private void Update()
        {
            // WebGL 브라우저 보안 정책상 초기 Start() 시점의 포인터 락이 무시되므로,
            // 사용자가 캔버스를 좌클릭할 때 즉시 커서를 다시 잠근다.
            if (!uiModalOpen && GetPolicy(currentState).CursorLocked
                && Cursor.lockState != CursorLockMode.Locked
                && Input.GetMouseButtonDown(0))
            {
                Cursor.lockState = CursorLockMode.Locked;
                Cursor.visible = false;
            }
        }

        private void OnDestroy()
        {
            if (Instance == this)
            {
                Instance = null;
            }
        }

        public bool CanTransition(GameState to)
        {
            if (!AllowedTransitions.TryGetValue(currentState, out var allowed))
            {
                return false;
            }
            for (int i = 0; i < allowed.Length; i++)
            {
                if (allowed[i] == to) return true;
            }
            return false;
        }

        public bool RequestTransition(GameState to, string reason = "")
        {
            if (_transitioning)
            {
                Debug.LogWarning($"[GameStateManager] 전이 처리 중 중첩 요청 차단: {currentState} -> {to} ({reason})");
                return false;
            }
            if (!CanTransition(to))
            {
                Debug.LogWarning($"[GameStateManager] 허용되지 않은 전이 차단: {currentState} -> {to} ({reason})");
                return false;
            }

            _transitioning = true;
            GameState prev = currentState;
            try
            {
                currentState = to;
                ApplyStatePolicy(to);
                eventBus?.PublishGameStateChanged(new GameStateChangedEvent { Previous = prev, Current = to });
            }
            finally
            {
                _transitioning = false;
            }
            return true;
        }

        public void SetUiModalOpen(bool open)
        {
            uiModalOpen = open;
            ApplyCursorAndMovement();
        }

        public void BeginDroneLaunch()
        {
            if (currentState != GameState.BUNKER_FPS) return;
            SetUiModalOpen(false);
            if (_sequenceRoutine != null) StopCoroutine(_sequenceRoutine);
            _sequenceRoutine = StartCoroutine(DroneLaunchSequence());
        }

        public void BeginReturn(ReturnKind kind)
        {
            if (currentState != GameState.DRONE_SORTIE_FPV) return;
            SetUiModalOpen(false);
            if (_sequenceRoutine != null) StopCoroutine(_sequenceRoutine);
            _sequenceRoutine = StartCoroutine(DroneReturnSequence(kind));
        }

        private IEnumerator DroneLaunchSequence()
        {
            if (!RequestTransition(GameState.DRONE_LINK_TRANSITION, "console_launch"))
            {
                yield break;
            }

            eventBus?.PublishBunkerNotice(new BunkerNoticeEvent { Text = "원격 드론 링크 연결 중...", IsWarning = false });

            float duration = linkTransitionDurationOverride > 0f
                ? linkTransitionDurationOverride
                : (config != null ? config.BunkerHangar.consoleTransition.zoomDurationSec : 0.55f);
            yield return new WaitForSeconds(duration);

            if (droneSpawnPoint != null && DroneRig != null)
            {
                DroneRig.TeleportTo(droneSpawnPoint.position, droneSpawnPoint.eulerAngles.y, -12f);
            }
            Gauge?.ResetToFull();

            RequestTransition(GameState.DRONE_SORTIE_FPV, "link_complete");
            eventBus?.PublishBunkerNotice(new BunkerNoticeEvent { Text = "출격 완료! 바닥 지각 타일을 좌클릭으로 타격하세요. (R: 귀환)", IsWarning = false });
            _sequenceRoutine = null;
        }

        private IEnumerator DroneReturnSequence(ReturnKind kind)
        {
            GameState targetState = kind == ReturnKind.Emergency
                ? GameState.DRONE_RETURN_EMERGENCY
                : GameState.DRONE_RETURN_NORMAL;

            if (!RequestTransition(targetState, kind == ReturnKind.Emergency ? "gauge_depleted" : "hatch_return"))
            {
                yield break;
            }

            eventBus?.PublishSortieReturn(new SortieReturnEvent
            {
                Kind = kind,
                Phase = "started",
                SummaryText = kind == ReturnKind.Emergency ? "배터리 고갈! 긴급 강제 회수 중..." : "해치 제염 및 귀환 중..."
            });
            eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
            {
                Text = kind == ReturnKind.Emergency ? "배터리 고갈! 긴급 강제 회수 중..." : "드론 귀환 및 제염 처리 중...",
                IsWarning = kind == ReturnKind.Emergency
            });

            float defaultDuration = 1.2f;
            if (config != null)
            {
                defaultDuration = kind == ReturnKind.Emergency
                    ? config.ExteriorZones.returnSequence.emergencyStaticDurationSec
                    : config.ExteriorZones.returnSequence.normalDeconDurationSec;
            }
            float duration = returnDurationOverride > 0f ? returnDurationOverride : Mathf.Min(defaultDuration, 1.5f);
            yield return new WaitForSeconds(duration);

            string summary = Settler != null ? Settler.SettleReturn(kind) : "귀환 완료";
            eventBus?.PublishSortieReturn(new SortieReturnEvent
            {
                Kind = kind,
                Phase = "resolved",
                SummaryText = summary
            });

            RequestTransition(GameState.BUNKER_FPS, "return_complete");
            eventBus?.PublishSortieReturn(new SortieReturnEvent
            {
                Kind = kind,
                Phase = "completed",
                SummaryText = summary
            });
            eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
            {
                Text = summary,
                IsWarning = kind == ReturnKind.Emergency
            });
            _sequenceRoutine = null;
        }

        private void HandleGaugeDepleted(GaugeDepletedEvent evt)
        {
            if (currentState == GameState.DRONE_SORTIE_FPV)
            {
                BeginReturn(ReturnKind.Emergency);
            }
        }

        private void ApplyStatePolicy(GameState state)
        {
            bool useDrone = state == GameState.DRONE_SORTIE_FPV
                         || state == GameState.DRONE_RETURN_NORMAL
                         || state == GameState.DRONE_RETURN_EMERGENCY;
            bool useRestoration = state == GameState.PART_RESTORATION_VIEW;

            if (bunkerCamera != null) bunkerCamera.enabled = !useDrone && !useRestoration;
            if (droneCamera != null) droneCamera.enabled = useDrone;
            if (restorationCamera != null) restorationCamera.enabled = useRestoration;

            BunkerRig?.SetRigActive(!useDrone && !useRestoration);
            DroneRig?.SetRigActive(useDrone);

            GameStatePolicy policy = GetPolicy(state);
            Gauge?.SetDrainActive(policy.GaugeDrainActive);

            ApplyCursorAndMovement();
        }

        private void ApplyCursorAndMovement()
        {
            GameStatePolicy policy = GetPolicy(currentState);
            bool lockCursor = policy.CursorLocked && !uiModalOpen;
            Cursor.lockState = lockCursor ? CursorLockMode.Locked : CursorLockMode.None;
            Cursor.visible = !lockCursor;

            bool allowMove = policy.MovementEnabled && !uiModalOpen;
            BunkerRig?.SetMovementEnabled(allowMove && currentState == GameState.BUNKER_FPS);
            DroneRig?.SetMovementEnabled(allowMove && currentState == GameState.DRONE_SORTIE_FPV);
        }
    }
}
