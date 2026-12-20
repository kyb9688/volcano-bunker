using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;
using VolcanoBunker.World;

namespace VolcanoBunker.Player
{
    /// <summary>
    /// 외부 호버링 드론 이동 컨트롤러 (원본 DroneRig.ts 1:1 이식).
    /// CharacterController 기반 WASD 이동 + 마우스 시점 회전 + 지형 단차 자동 극복(stepOffset) + 호버 바빙.
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public class DroneController : MonoBehaviour, IRigControllable, IEconomyUpgradeListener
    {
        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public GameStateManager stateManager;
        public DroneGaugeSystem gaugeSystem;
        public MiningToolController miningTool;
        public ClawExtractionController clawExtractor;
        public Transform cameraPivot;
        public Camera droneCamera;
        public Transform hatchReturnPoint;

        [Header("Runtime")]
        [SerializeField] private float speedMultiplier = 1f;
        [SerializeField] private string activeZoneId = "";

        private CharacterController _cc;
        private Vector3 _velocityXZ;
        private float _velocityY;
        private float _yaw;
        private float _pitch;
        private float _bobTime;
        private bool _rigActive;
        private bool _movementEnabled;
        private bool _wasInsideHatch;
        private DroneRigConfigDto _cfg = new DroneRigConfigDto();
        private float _baseEyeY = 0.8f;

        public float EffectiveMoveSpeed => _cfg.movement.baseMaxSpeed * speedMultiplier;

        private void Awake()
        {
            _cc = GetComponent<CharacterController>();
            if (config != null)
            {
                config.EnsureLoaded();
                _cfg = config.DroneRig;
            }
            _baseEyeY = _cfg.eyeHeightMeters;
            _cc.stepOffset = _cfg.collider.maxStepHeight;
            _cc.slopeLimit = _cfg.collider.maxSlopeAngleDeg;
            _cc.radius = _cfg.collider.capsuleRadius;
            _cc.height = Mathf.Max(_cfg.collider.capsuleRadius * 2f + 0.1f, _cfg.collider.capsuleHalfHeight * 2f + _cfg.collider.capsuleRadius * 2f);
            _cc.skinWidth = _cfg.collider.skinOffset;

            if (droneCamera != null)
            {
                droneCamera.fieldOfView = _cfg.camera.fovDeg;
            }
            if (cameraPivot != null)
            {
                var lp = cameraPivot.localPosition;
                lp.y = _baseEyeY;
                cameraPivot.localPosition = lp;
            }
            _yaw = transform.eulerAngles.y;
        }

        public void ApplyUpgradeEffects(UpgradeManager upgrades)
        {
            if (upgrades == null) return;
            // MoveSpeed 업그레이드는 baseValue=5.2 기준이므로 배율 환산
            float upgradedSpeed = upgrades.EvaluateCurrentEffect(UpgradeId.MoveSpeed);
            float baseSpeed = _cfg.movement.baseMaxSpeed > 0f ? _cfg.movement.baseMaxSpeed : 5.2f;
            speedMultiplier = Mathf.Max(0.1f, upgradedSpeed / baseSpeed);
        }

        public void SetRigActive(bool active)
        {
            _rigActive = active;
            if (miningTool != null)
            {
                miningTool.SetToolEnabled(active && _movementEnabled);
            }
            if (clawExtractor != null)
            {
                clawExtractor.SetActive(active && _movementEnabled);
            }
            if (!active)
            {
                _wasInsideHatch = false;
                eventBus?.PublishInteractionFocusChanged(new InteractionFocusChangedEvent { TargetId = null, Prompt = null, Blocked = false });
            }
        }

        public void SetMovementEnabled(bool enabled)
        {
            _movementEnabled = enabled;
            if (!enabled)
            {
                _velocityXZ = Vector3.zero;
            }
            if (miningTool != null)
            {
                miningTool.SetToolEnabled(_rigActive && enabled);
            }
            if (clawExtractor != null)
            {
                clawExtractor.SetActive(_rigActive && enabled);
            }
        }

        public void TeleportTo(Vector3 position, float yawDeg, float pitchDeg = -10f)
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
            activeZoneId = "";
            if (_cc != null && wasEnabled) _cc.enabled = true;
            UpdateZoneTracking();
        }

        private void Update()
        {
            if (!_rigActive || !_movementEnabled) return;

            // 왼팔 집게 추출 중에는 이동·시점 회전을 잠가 집중감을 살린다
            if (clawExtractor != null && clawExtractor.IsExtracting)
            {
                return;
            }

            float dt = Mathf.Min(Time.deltaTime, 0.1f);
            UpdateLook();
            UpdateMovement(dt);
            UpdateHoverBob(dt);
            UpdateZoneTracking();
            UpdateShortcutsAndHatch();
        }

        private void UpdateLook()
        {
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
            Vector3 wishDir = transform.forward * moveZ + transform.right * moveX;
            if (wishDir.sqrMagnitude > 1f) wishDir.Normalize();

            Vector3 targetVel = wishDir * EffectiveMoveSpeed;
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

        private void UpdateHoverBob(float dt)
        {
            if (cameraPivot == null) return;
            _bobTime += dt;
            float offset = Mathf.Sin(_bobTime * _cfg.camera.hoverBobFrequencyHz * Mathf.PI * 2f) * _cfg.camera.hoverBobAmplitudeMeters;
            var lp = cameraPivot.localPosition;
            lp.y = _baseEyeY + offset;
            cameraPivot.localPosition = lp;
        }

        private void UpdateZoneTracking()
        {
            if (config == null) return;
            Vector3 origin = hatchReturnPoint != null ? hatchReturnPoint.position : Vector3.zero;
            float dist = Mathf.Abs(transform.position.z - origin.z);
            var zone = config.GetZoneByDistance(dist);
            if (zone == null) return;

            if (zone.zoneId != activeZoneId)
            {
                activeZoneId = zone.zoneId;
                gaugeSystem?.SetZoneHeatMultiplier(zone.zoneHeatMultiplier);
                eventBus?.PublishZoneHeatChanged(new ZoneHeatChangedEvent
                {
                    ZoneId = zone.zoneId,
                    DisplayName = zone.displayName,
                    HeatMultiplier = zone.zoneHeatMultiplier
                });
            }
        }

        private void UpdateShortcutsAndHatch()
        {
            if (Input.GetKeyDown(KeyCode.C))
            {
                gaugeSystem?.TryUseCoolant();
            }

            if (Input.GetKeyDown(KeyCode.R))
            {
                stateManager?.BeginReturn(ReturnKind.Normal);
                return;
            }

            if (hatchReturnPoint != null)
            {
                float radius = config != null ? config.ExteriorZones.returnSequence.hatchTriggerRadiusMeters : 1.6f;
                Vector2 a = new Vector2(transform.position.x, transform.position.z);
                Vector2 b = new Vector2(hatchReturnPoint.position.x, hatchReturnPoint.position.z);
                bool insideHatch = Vector2.Distance(a, b) <= radius;

                // 왼팔 집게 추출 대상이 범위에 있으면 집게 프롬프트를 우선 유지
                if (clawExtractor == null || !clawExtractor.HasTargetInRange)
                {
                    if (insideHatch != _wasInsideHatch)
                    {
                        _wasInsideHatch = insideHatch;
                        eventBus?.PublishInteractionFocusChanged(new InteractionFocusChangedEvent
                        {
                            TargetId = insideHatch ? "hatch_return" : null,
                            Prompt = insideHatch ? "[E] 벙커 귀환 (정산)" : null,
                            Blocked = false
                        });
                    }

                    if (insideHatch && Input.GetKeyDown(KeyCode.E))
                    {
                        stateManager?.BeginReturn(ReturnKind.Normal);
                    }
                }
            }
        }
    }
}
