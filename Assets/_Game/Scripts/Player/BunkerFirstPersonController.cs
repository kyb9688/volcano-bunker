using System;
using UnityEngine;
using VolcanoBunker.Bunker;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;

namespace VolcanoBunker.Player
{
    /// <summary>
    /// 벙커 내부 1인칭 이동 + 시선 Raycast 상호작용 컨트롤러 (원본 HumanBunkerRig.ts 대응).
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public class BunkerFirstPersonController : MonoBehaviour, IRigControllable
    {
        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public GameStateManager stateManager;
        public GameEconomyRoot economyRoot;
        public PartRestorationWorkbench restorationWorkbench;
        public HologramAssemblyPad hologramAssemblyPad;
        public Transform cameraPivot;
        public Camera playerCamera;

        public event Action OnUpgradeTerminalRequested;

        private CharacterController _cc;
        private Vector3 _velocityXZ;
        private float _velocityY;
        private float _yaw;
        private float _pitch;
        private bool _movementEnabled = true;
        private bool _rigActive = true;
        private BunkerInteractable _currentFocus;
        private HumanRigConfigDto _cfg = new HumanRigConfigDto();

        private void Awake()
        {
            _cc = GetComponent<CharacterController>();
            if (config != null)
            {
                config.EnsureLoaded();
                _cfg = config.BunkerHangar.humanRig;
            }
            if (playerCamera != null)
            {
                playerCamera.fieldOfView = _cfg.camera.fovDeg;
            }
            if (cameraPivot != null)
            {
                var lp = cameraPivot.localPosition;
                lp.y = _cfg.eyeHeightMeters;
                cameraPivot.localPosition = lp;
            }
            _yaw = transform.eulerAngles.y;
        }

        public void SetRigActive(bool active)
        {
            _rigActive = active;
            if (!active)
            {
                ClearFocus();
            }
        }

        public void SetMovementEnabled(bool enabled)
        {
            _movementEnabled = enabled;
            if (!enabled)
            {
                _velocityXZ = Vector3.zero;
            }
        }

        public void TeleportTo(Vector3 position, float yawDeg, float pitchDeg = 0f)
        {
            bool wasEnabled = _cc != null && _cc.enabled;
            if (_cc != null) _cc.enabled = false;
            transform.position = position;
            _yaw = yawDeg;
            _pitch = Mathf.Clamp(pitchDeg, _cfg.camera.minPitchDeg, _cfg.camera.maxPitchDeg);
            transform.rotation = Quaternion.Euler(0f, _yaw, 0f);
            if (cameraPivot != null) cameraPivot.localRotation = Quaternion.Euler(_pitch, 0f, 0f);
            _velocityXZ = Vector3.zero;
            _velocityY = 0f;
            if (_cc != null && wasEnabled) _cc.enabled = true;
        }

        private void Update()
        {
            if (!_rigActive || !_movementEnabled)
            {
                return;
            }

            float dt = Mathf.Min(Time.deltaTime, 0.1f);
            UpdateLook();
            UpdateMovement(dt);
            UpdateInteractionFocus();

            if (Input.GetKeyDown(KeyCode.E) && _currentFocus != null)
            {
                ExecuteInteraction(_currentFocus);
            }
        }

        private void UpdateLook()
        {
            // Unity Input.GetAxis("Mouse X")는 Three.js mouseSensitivity(rad/px)보다 스케일이 다르므로 도(deg) 환산 계수 적용
            float sensDeg = _cfg.camera.mouseSensitivity * Mathf.Rad2Deg * 16f;
            _yaw += Input.GetAxis("Mouse X") * sensDeg;
            _pitch -= Input.GetAxis("Mouse Y") * sensDeg;
            _pitch = Mathf.Clamp(_pitch, _cfg.camera.minPitchDeg, _cfg.camera.maxPitchDeg);

            transform.rotation = Quaternion.Euler(0f, _yaw, 0f);
            if (cameraPivot != null)
            {
                cameraPivot.localRotation = Quaternion.Euler(_pitch, 0f, 0f);
            }
        }

        private void UpdateMovement(float dt)
        {
            float moveX = Input.GetAxisRaw("Horizontal");
            float moveZ = Input.GetAxisRaw("Vertical");
            Vector3 wishDir = (transform.forward * moveZ + transform.right * moveX);
            if (wishDir.sqrMagnitude > 1f) wishDir.Normalize();

            float speed = Input.GetKey(KeyCode.LeftShift) ? _cfg.movement.sprintSpeed : _cfg.movement.walkSpeed;
            Vector3 targetVel = wishDir * speed;
            float lambda = wishDir.sqrMagnitude > 0.01f ? _cfg.movement.accelLambda : _cfg.movement.decelLambda;
            float alpha = GameFormulas.EvaluateDampingAlpha(lambda, dt);
            _velocityXZ = Vector3.Lerp(_velocityXZ, targetVel, alpha);

            if (_cc.isGrounded && _velocityY < 0f)
            {
                _velocityY = -2f;
            }
            _velocityY += _cfg.movement.gravity * dt;

            Vector3 move = new Vector3(_velocityXZ.x, _velocityY, _velocityXZ.z) * dt;
            _cc.Move(move);
        }

        private void UpdateInteractionFocus()
        {
            if (playerCamera == null) return;
            Ray ray = new Ray(playerCamera.transform.position, playerCamera.transform.forward);
            BunkerInteractable hitInteractable = null;

            if (Physics.Raycast(ray, out RaycastHit hit, _cfg.interaction.reachMeters))
            {
                hitInteractable = hit.collider.GetComponentInParent<BunkerInteractable>();
            }

            if (hitInteractable != _currentFocus)
            {
                _currentFocus = hitInteractable;
                if (_currentFocus != null)
                {
                    eventBus?.PublishInteractionFocusChanged(new InteractionFocusChangedEvent
                    {
                        TargetId = _currentFocus.targetId,
                        Prompt = _currentFocus.promptText,
                        Blocked = false
                    });
                }
                else
                {
                    eventBus?.PublishInteractionFocusChanged(new InteractionFocusChangedEvent
                    {
                        TargetId = null,
                        Prompt = null,
                        Blocked = false
                    });
                }
            }
        }

        private void ClearFocus()
        {
            if (_currentFocus != null)
            {
                _currentFocus = null;
                eventBus?.PublishInteractionFocusChanged(new InteractionFocusChangedEvent { TargetId = null, Prompt = null, Blocked = false });
            }
        }

        private void ExecuteInteraction(BunkerInteractable target)
        {
            switch (target.interactionType)
            {
                case BunkerInteractionType.DroneConsole:
                    stateManager?.BeginDroneLaunch();
                    break;
                case BunkerInteractionType.UniversalRefiner:
                    if (economyRoot != null && economyRoot.workshopController != null)
                    {
                        string result = economyRoot.workshopController.ProcessAllFromBin();
                        eventBus?.PublishBunkerNotice(new BunkerNoticeEvent { Text = result, IsWarning = false });
                    }
                    break;
                case BunkerInteractionType.RestorationWorkbench:
                    restorationWorkbench?.TryOpenWorkbench();
                    break;
                case BunkerInteractionType.HologramAssemblyPad:
                    hologramAssemblyPad?.TryAssembleNextPart();
                    break;
                case BunkerInteractionType.UpgradeTerminal:
                    OnUpgradeTerminalRequested?.Invoke();
                    break;
            }
        }
    }
}
