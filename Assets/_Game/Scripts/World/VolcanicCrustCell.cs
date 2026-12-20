using System;
using LitMotion;
using LitMotion.Extensions;
using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.World
{
    public struct CellDamageResult
    {
        public HammerOutcome Outcome;
        public float AppliedDamage;
        public bool Destroyed;
        public int DamageStage;
        public int CrackStage;
    }

    /// <summary>
    /// 개별 화산 지각 셀 컴포넌트.
    /// 파괴 시 콜라이더/렌더러를 비활성화해 밝은 황토 화산토를 노출하고,
    /// 미래 잔디 성장 훅 필드(canGrowGrass, vegetationStage)를 유지한다.
    /// </summary>
    public class VolcanicCrustCell : MonoBehaviour
    {
        [Header("Tile Identity & Future Vegetation Hook")]
        public string tileId;
        public int gridX;
        public int gridZ;
        public string zoneId = "ZONE_1A";
        public string nodeTypeId = "crust_tile_basic";
        public TileSurfaceState surfaceState = TileSurfaceState.COVERED_CRUST;
        public TileSurfaceState surfaceAfter = TileSurfaceState.CLEARED_SOIL;
        public bool canGrowGrass = true;
        public int vegetationStage; // 추후 잔디 성장 시스템이 증가 (초기 항상 0)

        [Header("Durability")]
        public float maxHp = 40f;
        public float currentHp = 40f;
        public int requiredToolTier = 1;
        public NodeDropDefDto[] drops = Array.Empty<NodeDropDefDto>();

        [Header("Visuals")]
        public MeshRenderer meshRenderer;
        public Collider cellCollider;
        public VolcanoVfxLibrary vfxLibrary;

        private VolcanicTileGrid _ownerGrid;
        private Vector3 _baseLocalScale;
        private Color _baseColor;
        private MaterialPropertyBlock _mpb;
        private float _hitFlashTimer;
        private MotionHandle _punchHandle;

        public bool IsCleared => surfaceState != TileSurfaceState.COVERED_CRUST;
        public bool IsSpecial => !string.Equals(nodeTypeId, "crust_tile_basic", StringComparison.OrdinalIgnoreCase);

        public void Initialize(
            VolcanicTileGrid ownerGrid,
            string id,
            int gx,
            int gz,
            string zone,
            string typeId,
            TileSurfaceState afterState,
            bool growable,
            float hp,
            int reqTier,
            NodeDropDefDto[] nodeDrops,
            Color baseColor,
            VolcanoVfxLibrary vfx = null)
        {
            _ownerGrid = ownerGrid;
            vfxLibrary = vfx;
            tileId = id;
            gridX = gx;
            gridZ = gz;
            zoneId = zone;
            nodeTypeId = typeId;
            surfaceState = TileSurfaceState.COVERED_CRUST;
            surfaceAfter = afterState;
            canGrowGrass = growable;
            vegetationStage = 0;

            maxHp = Mathf.Max(1f, hp);
            currentHp = maxHp;
            requiredToolTier = Mathf.Max(1, reqTier);
            drops = nodeDrops ?? Array.Empty<NodeDropDefDto>();

            if (meshRenderer == null) meshRenderer = GetComponent<MeshRenderer>();
            if (cellCollider == null) cellCollider = GetComponent<Collider>();
            _baseLocalScale = transform.localScale;
            _baseColor = baseColor;
            _mpb = new MaterialPropertyBlock();
            ApplyVisualColor(baseColor, Color.black);
        }

        private void Update()
        {
            float dt = Mathf.Min(Time.deltaTime, 0.1f);
            if (_hitFlashTimer > 0f)
            {
                _hitFlashTimer = Mathf.Max(0f, _hitFlashTimer - dt);
                UpdateDamageVisual();
            }
        }

        private void OnDestroy()
        {
            if (_punchHandle.IsActive()) _punchHandle.Cancel();
        }

        public CellDamageResult ApplyDamage(float damage, int toolTier)
        {
            if (IsCleared)
            {
                return new CellDamageResult { Outcome = HammerOutcome.Whiff };
            }

            if (toolTier < requiredToolTier)
            {
                return new CellDamageResult { Outcome = HammerOutcome.Blocked };
            }

            float applied = Mathf.Max(0f, damage);
            currentHp = Mathf.Max(0f, currentHp - applied);

            int dmgStage = GameFormulas.EvaluateDamageStage(currentHp, maxHp, 10);
            int crackStage = GameFormulas.EvaluateCrackStage(currentHp / maxHp, 4);

            if (currentHp <= 0f)
            {
                if (_punchHandle.IsActive()) _punchHandle.Cancel();
                surfaceState = surfaceAfter;
                if (cellCollider != null) cellCollider.enabled = false;
                if (meshRenderer != null) meshRenderer.enabled = false;
                vfxLibrary?.SpawnRockDust(transform.position);
                gameObject.SetActive(false);

                _ownerGrid?.NotifyCellCleared(this);

                return new CellDamageResult
                {
                    Outcome = HammerOutcome.Shatter,
                    AppliedDamage = applied,
                    Destroyed = true,
                    DamageStage = dmgStage,
                    CrackStage = crackStage
                };
            }

            _hitFlashTimer = 0.14f;
            if (_punchHandle.IsActive()) _punchHandle.Cancel();
            transform.localScale = _baseLocalScale;
            _punchHandle = LMotion.Punch.Create(_baseLocalScale, _baseLocalScale * 0.12f, 0.15f)
                .BindToLocalScale(transform);
            UpdateDamageVisual();

            return new CellDamageResult
            {
                Outcome = HammerOutcome.Crack,
                AppliedDamage = applied,
                Destroyed = false,
                DamageStage = dmgStage,
                CrackStage = crackStage
            };
        }

        private void UpdateDamageVisual()
        {
            float ratio = maxHp > 0f ? currentHp / maxHp : 0f;
            float dmg = 1f - ratio;
            Color crackedColor = Color.Lerp(_baseColor, new Color(0.85f, 0.25f, 0.06f), Mathf.Clamp01(dmg * 0.55f));
            if (_hitFlashTimer > 0f)
            {
                crackedColor = Color.Lerp(crackedColor, new Color(1f, 0.72f, 0.30f), _hitFlashTimer / 0.14f * 0.55f);
            }
            Color emissive = dmg >= 0.4f
                ? new Color(1f, 0.28f, 0.04f) * Mathf.InverseLerp(0.4f, 0.9f, dmg) * 0.85f
                : Color.black;
            ApplyVisualColor(crackedColor, emissive);
        }

        private void ApplyVisualColor(Color albedo, Color emissive)
        {
            if (meshRenderer == null) return;
            if (_mpb == null) _mpb = new MaterialPropertyBlock();
            meshRenderer.GetPropertyBlock(_mpb);
            _mpb.SetColor("_BaseColor", albedo);
            _mpb.SetColor("_Color", albedo);
            _mpb.SetColor("_EmissionColor", emissive);
            meshRenderer.SetPropertyBlock(_mpb);
        }
    }
}
