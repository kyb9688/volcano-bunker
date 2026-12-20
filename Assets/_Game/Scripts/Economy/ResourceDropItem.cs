using LitMotion;
using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.Economy
{
    /// <summary>
    /// 외부 채굴 자원 드롭 연출 컴포넌트 (KayKit 로우폴리 큐브/젬 스타일).
    /// 3단계: PopArc(포물선 톡 튀어오름) -> HoverRotate(0.4~0.6s 부유·자전, 업그레이드 수식 단축 최소 0.2s) -> MagnetPull(가속 흡입).
    /// </summary>
    public class ResourceDropItem : MonoBehaviour
    {
        private enum DropPhase
        {
            PopArc = 0,
            HoverRotate = 1,
            MagnetPull = 2
        }

        private RawMaterialType _materialType;
        private int _amount;
        private int _unitWeight;

        private CargoHold _cargo;
        private GameEventBus _bus;
        private Transform _magnetTarget;
        private ChiselOrePickupDto _oreParams;
        private ResourceDropConfigDto _dropParams;

        private DropPhase _phase = DropPhase.PopArc;
        private Vector3 _arcStart;
        private Vector3 _arcEnd;
        private float _arcPeakY;
        private float _phaseTimer;
        private float _hoverDurationSec = 0.5f;
        private Vector3 _hoverAnchor;
        private Vector3 _velocity;
        private float _recheckTimer;
        private bool _stranded;
        private MotionHandle _popHandle;

        public void Initialize(
            RawMaterialType materialType,
            int amount,
            int unitWeight,
            Vector3 origin,
            Vector3 landingPos,
            float hoverDurationSec,
            CargoHold cargo,
            GameEventBus bus,
            Transform magnetTarget,
            ChiselOrePickupDto oreParams,
            ResourceDropConfigDto dropParams)
        {
            _materialType = materialType;
            _amount = amount;
            _unitWeight = Mathf.Max(1, unitWeight);
            _arcStart = origin + Vector3.up * 0.12f;
            _arcEnd = landingPos;
            _dropParams = dropParams ?? new ResourceDropConfigDto();
            _oreParams = oreParams ?? new ChiselOrePickupDto();
            _arcPeakY = Mathf.Max(_arcStart.y, _arcEnd.y) + Random.Range(_dropParams.popHeightMin, _dropParams.popHeightMax);
            _hoverDurationSec = Mathf.Max(_dropParams.minHoverSec, hoverDurationSec);
            _cargo = cargo;
            _bus = bus;
            _magnetTarget = magnetTarget;
            _phase = DropPhase.PopArc;
            _phaseTimer = 0f;
            transform.position = _arcStart;

            // LitMotion 기반 Pop 점프 궤적 (완료 후 수식 기반 0.4~0.6s 부유·자전 단계로 전환)
            if (_popHandle.IsActive()) _popHandle.Cancel();
            float popDur = Mathf.Max(0.05f, _dropParams.popArcDurationSec);
            _popHandle = LMotion.Create(0f, 1f, popDur)
                .WithEase(Ease.OutQuad)
                .WithOnComplete(() =>
                {
                    if (this == null) return;
                    _hoverAnchor = _arcEnd;
                    _phase = DropPhase.HoverRotate;
                    _phaseTimer = 0f;
                })
                .Bind(t =>
                {
                    if (this == null) return;
                    Vector3 flat = Vector3.Lerp(_arcStart, _arcEnd, t);
                    float baseH = Mathf.Lerp(_arcStart.y, _arcEnd.y, t);
                    float arcLift = 4f * t * (1f - t) * (_arcPeakY - baseH);
                    transform.position = new Vector3(flat.x, baseH + arcLift, flat.z);
                });
        }

        private void OnDestroy()
        {
            if (_popHandle.IsActive()) _popHandle.Cancel();
        }

        private void Update()
        {
            float dt = Mathf.Min(Time.deltaTime, 0.1f);
            _phaseTimer += dt;

            switch (_phase)
            {
                case DropPhase.PopArc:
                    UpdatePopArc();
                    break;
                case DropPhase.HoverRotate:
                    UpdateHoverRotate(dt);
                    break;
                case DropPhase.MagnetPull:
                    UpdateMagnetPull(dt);
                    break;
            }
        }

        private void UpdatePopArc()
        {
            transform.Rotate(new Vector3(0.4f, 1f, 0.25f), 220f * Time.deltaTime, Space.World);
        }

        private void UpdateHoverRotate(float dt)
        {
            float bob = Mathf.Sin(_phaseTimer * _dropParams.hoverBobHz * Mathf.PI * 2f) * _dropParams.hoverBobAmpMeters;
            transform.position = new Vector3(_hoverAnchor.x, _hoverAnchor.y + bob, _hoverAnchor.z);
            transform.Rotate(Vector3.up, _dropParams.hoverRotateDegPerSec * dt, Space.World);

            if (_phaseTimer >= _hoverDurationSec)
            {
                _phase = DropPhase.MagnetPull;
                _phaseTimer = 0f;
                _velocity = Vector3.up * 1.2f;
            }
        }

        private void UpdateMagnetPull(float dt)
        {
            if (_magnetTarget == null || _cargo == null) return;

            if (!_cargo.CanFit(_unitWeight))
            {
                _stranded = true;
                _recheckTimer -= dt;
                if (_recheckTimer <= 0f)
                {
                    _recheckTimer = _oreParams.cargoFullAlertCooldownSec;
                    _bus?.PublishCargoFull(new CargoFullEvent
                    {
                        CurrentLoad = _cargo.CurrentLoad,
                        MaxCapacity = _cargo.MaxCapacity,
                        StrandedWeight = _amount * _unitWeight
                    });
                }
                float bob = Mathf.Sin(Time.time * 2.4f) * 0.04f;
                transform.position = new Vector3(_hoverAnchor.x, _hoverAnchor.y + bob, _hoverAnchor.z);
                transform.Rotate(Vector3.up, _dropParams.hoverRotateDegPerSec * dt, Space.World);
                return;
            }

            _stranded = false;
            Vector3 targetPos = _magnetTarget.position + Vector3.up * _oreParams.intakeOffsetMeters;
            Vector3 pos = transform.position;
            float dist = GameFormulas.StepMagnetPull(
                ref pos,
                ref _velocity,
                targetPos,
                new MagnetParams
                {
                    MagnetAccel = _oreParams.magnetAccel,
                    MagnetMaxSpeed = _oreParams.magnetMaxSpeed,
                    LateralDampingLambda = _oreParams.magnetLateralDampingLambda
                },
                dt);
            transform.position = pos;
            transform.Rotate(Vector3.up, _dropParams.hoverRotateDegPerSec * 2.1f * dt, Space.World);

            if (dist <= _oreParams.collectDistanceMeters)
            {
                TryCollect();
            }
        }

        private void TryCollect()
        {
            int accepted = _cargo.TryAddRaw(_materialType, _amount, _unitWeight);
            if (accepted >= _amount)
            {
                Destroy(gameObject);
            }
            else if (accepted > 0)
            {
                _amount -= accepted;
            }
            else if (!_stranded)
            {
                _stranded = true;
                _bus?.PublishCargoFull(new CargoFullEvent
                {
                    CurrentLoad = _cargo.CurrentLoad,
                    MaxCapacity = _cargo.MaxCapacity,
                    StrandedWeight = _amount * _unitWeight
                });
            }
        }

        public static ResourceDropItem SpawnRawDrop(
            RawMaterialType materialType,
            int amount,
            int unitWeight,
            Vector3 origin,
            int miningSpeedLevel,
            CargoHold cargo,
            GameEventBus bus,
            Transform magnetTarget,
            ChiselOrePickupDto oreParams,
            ResourceDropConfigDto dropParams,
            KayKitVisualCatalog visualCatalog = null)
        {
            var dp = dropParams ?? new ResourceDropConfigDto();

            GameObject go = null;
            if (visualCatalog != null)
            {
                var prefab = visualCatalog.GetOreDropPrefab(materialType);
                if (prefab != null)
                {
                    go = new GameObject($"ResourceDrop_{materialType}");
                    var visual = KayKitVisualCatalog.InstantiateNormalized(
                        prefab, go.transform, Vector3.zero, 0.24f,
                        visualCatalog.spaceBaseMaterial, true, true);
                    if (visual != null)
                    {
                        Color c = GetMaterialColor(materialType);
                        var renderers = visual.GetComponentsInChildren<Renderer>(true);
                        var mpb = new MaterialPropertyBlock();
                        mpb.SetColor("_BaseColor", c);
                        mpb.SetColor("_Color", c);
                        mpb.SetColor("_EmissionColor", c * 0.40f);
                        for (int i = 0; i < renderers.Length; i++) renderers[i].SetPropertyBlock(mpb);
                    }
                }
            }

            if (go == null)
            {
                PrimitiveType shape = (materialType == RawMaterialType.MagmaCrystal || materialType == RawMaterialType.RawObsidian)
                    ? PrimitiveType.Sphere
                    : PrimitiveType.Cube;
                go = GameObject.CreatePrimitive(shape);
                go.name = $"ResourceDrop_{materialType}";
                go.transform.localScale = shape == PrimitiveType.Sphere
                    ? new Vector3(0.20f, 0.26f, 0.20f)
                    : Vector3.one * 0.19f;
                var col = go.GetComponent<Collider>();
                if (col != null) Destroy(col);
                var mr = go.GetComponent<MeshRenderer>();
                if (mr != null)
                {
                    Color c = GetMaterialColor(materialType);
                    mr.material.color = c;
                    if (mr.material.HasProperty("_BaseColor")) mr.material.SetColor("_BaseColor", c);
                }
            }

            float angle = Random.Range(0f, Mathf.PI * 2f);
            float dist = Random.Range(dp.popSpreadRadius * 0.45f, dp.popSpreadRadius);
            Vector3 landing = new Vector3(
                origin.x + Mathf.Cos(angle) * dist,
                Mathf.Max(0.42f, origin.y + 0.42f),
                origin.z + Mathf.Sin(angle) * dist);

            float baseHover = Random.Range(dp.baseHoverSecMin, dp.baseHoverSecMax);
            float hoverSec = GameFormulas.EvaluateResourceHoverDuration(
                baseHover, dp.hoverSpeedFactor, miningSpeedLevel, dp.minHoverSec);

            var item = go.AddComponent<ResourceDropItem>();
            item.Initialize(materialType, amount, unitWeight, origin, landing, hoverSec, cargo, bus, magnetTarget, oreParams, dp);
            return item;
        }

        public static Color GetMaterialColor(RawMaterialType type)
        {
            switch (type)
            {
                case RawMaterialType.VolcanicSlag: return new Color(0.58f, 0.56f, 0.53f);
                case RawMaterialType.CharredScrap: return new Color(0.86f, 0.60f, 0.32f);
                case RawMaterialType.RawObsidian: return new Color(0.52f, 0.28f, 0.85f);
                case RawMaterialType.MagmaCrystal: return new Color(1.0f, 0.40f, 0.12f);
                case RawMaterialType.SulfurDust: return new Color(0.98f, 0.88f, 0.22f);
                case RawMaterialType.PetrifiedPart: return new Color(0.15f, 0.90f, 1.0f);
                default: return Color.white;
            }
        }
    }
}
