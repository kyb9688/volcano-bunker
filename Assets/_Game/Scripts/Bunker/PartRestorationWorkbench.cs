using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;
using VolcanoBunker.Economy;
using VolcanoBunker.Player;

namespace VolcanoBunker.Bunker
{
    public class CrustShellPiece : MonoBehaviour
    {
        public int index;
        public bool removed;
    }

    /// <summary>
    /// 360° 수동 복원 작업대 (화석 발굴 스타일).
    /// - 미복원 파츠 표면에 어두운 화산암 껍질 조각 6~10개 부착.
    /// - 우클릭 드래그: 360° 자유 회전 / 좌클릭: 껍질 파쇄 (Lv.1 1조각, Lv.2 주변 2~3조각 동시).
    /// - Lv.3: '초음파 자동 복원(딸깍)' 버튼 활성화 -> 0.5초 내 도미노 연쇄 폭발로 즉시 완료.
    /// </summary>
    public class PartRestorationWorkbench : MonoBehaviour
    {
        [Header("References")]
        public VolcanoGameConfigSO config;
        public GameEventBus eventBus;
        public GameStateManager stateManager;
        public GameEconomyRoot economyRoot;
        public Camera restorationCamera;
        public Transform inspectionPivot;
        public Transform cameraRestPose;
        public Transform cameraZoomPose;
        public VolcanoVfxLibrary vfxLibrary;

        private RestorationConfigDto _cfg = new RestorationConfigDto();
        private bool _isActive;
        private bool _isFinishing;
        private ExosuitPartId _currentPartId;
        private GameObject _partModel;
        private readonly List<CrustShellPiece> _shellPieces = new List<CrustShellPiece>();
        private Vector3 _pivotBaseLocalPos;
        private float _recoilTimer;
        private Coroutine _zoomRoutine;
        private Coroutine _autoRoutine;

        public bool IsActive => _isActive;
        public ExosuitPartId CurrentPartId => _currentPartId;

        private void Awake()
        {
            if (config != null)
            {
                config.EnsureLoaded();
                _cfg = config.OverhaulCoreLoop.restoration;
            }
            if (inspectionPivot != null)
            {
                _pivotBaseLocalPos = inspectionPivot.localPosition;
            }
        }

        public void TryOpenWorkbench()
        {
            if (_isActive || economyRoot == null || economyRoot.Inventory == null) return;

            if (!economyRoot.Inventory.TryGetFirstPartInState(PartLifecycleState.UnrestoredInBunker, out var partId))
            {
                eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
                {
                    Text = "복원할 미복원 파츠가 없습니다. 외부에서 파츠를 발굴해 귀환하세요.",
                    IsWarning = true
                });
                return;
            }

            if (stateManager == null || !stateManager.RequestTransition(GameState.PART_RESTORATION_VIEW, "open_workbench"))
            {
                return;
            }

            _currentPartId = partId;
            _isActive = true;
            _isFinishing = false;
            BuildPartWithCrustShells(partId);

            if (restorationCamera != null && cameraRestPose != null && cameraZoomPose != null)
            {
                if (_zoomRoutine != null) StopCoroutine(_zoomRoutine);
                _zoomRoutine = StartCoroutine(ZoomCameraRoutine(cameraRestPose, cameraZoomPose, _cfg.zoomDurationSec));
            }

            PublishState();
        }

        public void ExitWorkbench()
        {
            if (!_isActive) return;
            if (_autoRoutine != null)
            {
                StopCoroutine(_autoRoutine);
                _autoRoutine = null;
            }
            CleanupInspectionModel();
            _isActive = false;
            _isFinishing = false;
            eventBus?.PublishRestorationStateChanged(new RestorationStateChangedEvent { Active = false });
            if (stateManager != null && stateManager.CurrentState == GameState.PART_RESTORATION_VIEW)
            {
                stateManager.RequestTransition(GameState.BUNKER_FPS, "close_workbench");
            }
        }

        public void TriggerUltrasonicAutoRestore()
        {
            if (!_isActive || _isFinishing) return;
            int toolLv = GetToolLevel();
            if (!GameFormulas.IsUltrasonicAutoUnlocked(toolLv, _cfg.lv3AutoUnlockLevel))
            {
                eventBus?.PublishBunkerNotice(new BunkerNoticeEvent { Text = "복원 정밀 공구 Lv.3 달성 시 해금됩니다.", IsWarning = true });
                return;
            }

            if (_autoRoutine != null) StopCoroutine(_autoRoutine);
            _autoRoutine = StartCoroutine(DominoAutoRestoreRoutine());
        }

        private void Update()
        {
            if (!_isActive) return;

            float dt = Mathf.Min(Time.deltaTime, 0.1f);

            // 파츠 미세 반동 복귀
            if (_recoilTimer > 0f && inspectionPivot != null)
            {
                _recoilTimer = Mathf.Max(0f, _recoilTimer - dt);
                float t = _recoilTimer / 0.12f;
                inspectionPivot.localPosition = _pivotBaseLocalPos + Vector3.back * (_cfg.recoilKickMeters * t);
            }

            if (_isFinishing) return;

            if (Input.GetKeyDown(KeyCode.Escape))
            {
                ExitWorkbench();
                return;
            }

            // 우클릭 드래그: 360° 자유 회전
            if (Input.GetMouseButton(1) && inspectionPivot != null)
            {
                float dx = Input.GetAxis("Mouse X") * _cfg.orbitSensitivity * 14f;
                float dy = Input.GetAxis("Mouse Y") * _cfg.orbitSensitivity * 14f;
                inspectionPivot.Rotate(Vector3.up, -dx, Space.World);
                inspectionPivot.Rotate(restorationCamera != null ? restorationCamera.transform.right : Vector3.right, dy, Space.World);
            }

            // 좌클릭: 껍질 조각 깨기
            if (Input.GetMouseButtonDown(0) && restorationCamera != null)
            {
                Ray ray = restorationCamera.ScreenPointToRay(Input.mousePosition);
                if (Physics.Raycast(ray, out RaycastHit hit, 5f))
                {
                    var piece = hit.collider.GetComponent<CrustShellPiece>();
                    if (piece != null && !piece.removed)
                    {
                        BreakShellAt(piece);
                    }
                }
            }
        }

        private void BreakShellAt(CrustShellPiece primary)
        {
            int toolLv = GetToolLevel();
            int maxBreak = GameFormulas.EvaluateRestorationClickPower(toolLv, _cfg.lv2MaxPiecesPerClick);

            var targets = new List<CrustShellPiece> { primary };
            if (maxBreak > 1)
            {
                Vector3 center = primary.transform.position;
                float rSq = _cfg.lv2SplashRadiusMeters * _cfg.lv2SplashRadiusMeters;
                for (int i = 0; i < _shellPieces.Count && targets.Count < maxBreak; i++)
                {
                    var candidate = _shellPieces[i];
                    if (candidate == null || candidate == primary || candidate.removed) continue;
                    if ((candidate.transform.position - center).sqrMagnitude <= rSq)
                    {
                        targets.Add(candidate);
                    }
                }
            }

            for (int i = 0; i < targets.Count; i++)
            {
                DetachPiece(targets[i]);
            }

            ProceduralSfx.PlayChiselTap();
            _recoilTimer = 0.12f;
            PublishState();
            CheckCompletion();
        }

        private IEnumerator DominoAutoRestoreRoutine()
        {
            _isFinishing = true;
            var remaining = new List<CrustShellPiece>();
            for (int i = 0; i < _shellPieces.Count; i++)
            {
                if (_shellPieces[i] != null && !_shellPieces[i].removed) remaining.Add(_shellPieces[i]);
            }

            // 0.5초 안에 도미노처럼 연쇄 폭발
            float stepDelay = remaining.Count > 0
                ? Mathf.Max(0.02f, _cfg.lv3DominoTotalDurationSec / remaining.Count)
                : 0.05f;

            for (int i = 0; i < remaining.Count; i++)
            {
                DetachPiece(remaining[i]);
                ProceduralSfx.PlayChiselTap();
                _recoilTimer = 0.08f;
                PublishState();
                yield return new WaitForSeconds(stepDelay);
            }

            _autoRoutine = null;
            StartCoroutine(FinishRestorationRoutine());
        }

        private void CheckCompletion()
        {
            if (CountRemainingShells() <= 0 && !_isFinishing)
            {
                _isFinishing = true;
                StartCoroutine(FinishRestorationRoutine());
            }
        }

        private IEnumerator FinishRestorationRoutine()
        {
            ProceduralSfx.PlayCompletionFanfare();
            float elapsed = 0f;
            Vector3 startScale = _partModel != null ? _partModel.transform.localScale : Vector3.one;
            while (elapsed < 0.75f)
            {
                elapsed += Time.deltaTime;
                if (inspectionPivot != null) inspectionPivot.Rotate(Vector3.up, 220f * Time.deltaTime, Space.World);
                if (_partModel != null)
                {
                    float pulse = 1f + Mathf.Sin(elapsed * 16f) * 0.08f;
                    _partModel.transform.localScale = startScale * pulse;
                }
                yield return null;
            }

            economyRoot?.Inventory?.MarkPartRestored(_currentPartId);
            eventBus?.PublishPartRestored(new PartRestoredEvent
            {
                PartId = _currentPartId,
                BlueprintId = _currentPartId.GetBlueprintOf()
            });
            eventBus?.PublishBunkerNotice(new BunkerNoticeEvent
            {
                Text = $"'{_currentPartId.ToDisplayName()}' 복원 완료! 중앙 홀로그램 조립대에서 조립하세요.",
                IsWarning = false
            });

            ExitWorkbench();
        }

        private void BuildPartWithCrustShells(ExosuitPartId partId)
        {
            CleanupInspectionModel();
            if (inspectionPivot == null) return;

            inspectionPivot.localRotation = Quaternion.identity;
            inspectionPivot.localPosition = _pivotBaseLocalPos;

            bool isDetector = partId.IsEarlyDetectorPart();
            var catalog = config != null ? config.kayKitVisuals : null;

            if (catalog != null)
            {
                var partPrefab = catalog.GetPartPrefab(partId);
                if (partPrefab != null)
                {
                    _partModel = KayKitVisualCatalog.InstantiateNormalized(
                        partPrefab, inspectionPivot, Vector3.zero, 0.56f,
                        catalog.GetDefaultMaterialForPart(partId), true, true);
                    _partModel.name = $"Restoring_{partId}";
                }
            }
            if (_partModel == null)
            {
                PrimitiveType baseShape = isDetector ? PrimitiveType.Cylinder : PrimitiveType.Capsule;
                _partModel = GameObject.CreatePrimitive(baseShape);
                _partModel.name = $"Restoring_{partId}";
                _partModel.transform.SetParent(inspectionPivot, false);
                _partModel.transform.localScale = isDetector ? new Vector3(0.46f, 0.24f, 0.46f) : new Vector3(0.42f, 0.34f, 0.42f);
                var baseCol = _partModel.GetComponent<Collider>();
                if (baseCol != null) Destroy(baseCol);
            }

            // 화산암 껍질 조각 6~10개 — KayKit rock_A / rock_B (#22252A 차콜 현무암)
            int pieceCount = Random.Range(_cfg.shellPieceCountMin, _cfg.shellPieceCountMax + 1);
            float golden = Mathf.PI * (3f - Mathf.Sqrt(5f));
            for (int i = 0; i < pieceCount; i++)
            {
                float y = 1f - (i / (float)(pieceCount - 1)) * 2f;
                float r = Mathf.Sqrt(Mathf.Max(0f, 1f - y * y));
                float theta = golden * i;
                Vector3 dir = new Vector3(Mathf.Cos(theta) * r, y, Mathf.Sin(theta) * r);

                GameObject shell = new GameObject($"CrustShell_{i}");
                shell.transform.SetParent(inspectionPivot, false);
                shell.transform.localPosition = dir * 0.25f;
                shell.transform.localRotation = Random.rotation;
                var boxCol = shell.AddComponent<BoxCollider>();
                boxCol.size = Vector3.one * 0.22f;

                GameObject rockVisual = null;
                if (catalog != null)
                {
                    var rockPrefab = catalog.GetRockPrefab(i);
                    if (rockPrefab != null)
                    {
                        rockVisual = KayKitVisualCatalog.InstantiateNormalized(
                            rockPrefab, shell.transform, Vector3.zero, 0.25f,
                            catalog.charcoalRockMaterial, true, true);
                    }
                }
                if (rockVisual == null)
                {
                    var prim = GameObject.CreatePrimitive(PrimitiveType.Cube);
                    prim.transform.SetParent(shell.transform, false);
                    prim.transform.localScale = new Vector3(0.22f, 0.18f, 0.16f);
                    var pc = prim.GetComponent<Collider>();
                    if (pc != null) Destroy(pc);
                }

                var piece = shell.AddComponent<CrustShellPiece>();
                piece.index = i;
                _shellPieces.Add(piece);
            }
        }

        private void DetachPiece(CrustShellPiece piece)
        {
            if (piece == null || piece.removed) return;
            piece.removed = true;
            Vector3 pos = piece.transform.position;
            Vector3 outDir = (pos - (inspectionPivot != null ? inspectionPivot.position : pos)).normalized;
            if (outDir.sqrMagnitude < 0.01f) outDir = Random.onUnitSphere;

            // 돌가루 + 파편 비산 연출
            vfxLibrary?.SpawnRockDust(pos);
            vfxLibrary?.SpawnImpactSpark(pos, outDir);
            SpawnShellDebris(pos, outDir, config != null ? config.kayKitVisuals : null);
            Destroy(piece.gameObject);
        }

        private static void SpawnShellDebris(Vector3 pos, Vector3 outDir, KayKitVisualCatalog catalog)
        {
            for (int i = 0; i < 4; i++)
            {
                GameObject p = null;
                if (catalog != null && catalog.GetRockPrefab(i) != null)
                {
                    p = KayKitVisualCatalog.InstantiateNormalized(
                        catalog.GetRockPrefab(i), null, pos, Random.Range(0.06f, 0.11f),
                        catalog.charcoalRockMaterial, true, true);
                }
                if (p == null)
                {
                    p = GameObject.CreatePrimitive(PrimitiveType.Cube);
                    p.transform.position = pos;
                    p.transform.localScale = Vector3.one * Random.Range(0.05f, 0.09f);
                    var col = p.GetComponent<Collider>();
                    if (col != null) Destroy(col);
                    var mr = p.GetComponent<MeshRenderer>();
                    if (mr != null) mr.material.color = i % 2 == 0 ? new Color(0.133f, 0.145f, 0.165f) : new Color(0.722f, 0.541f, 0.353f);
                }
                p.name = "ShellChip";
                var debris = p.AddComponent<SimpleBurstParticle>();
                debris.velocity = (outDir + Random.onUnitSphere * 0.55f).normalized * Random.Range(1.6f, 3.0f);
                debris.lifetime = 0.55f;
            }
        }

        private void CleanupInspectionModel()
        {
            for (int i = 0; i < _shellPieces.Count; i++)
            {
                if (_shellPieces[i] != null) Destroy(_shellPieces[i].gameObject);
            }
            _shellPieces.Clear();
            if (_partModel != null)
            {
                Destroy(_partModel);
                _partModel = null;
            }
        }

        private int CountRemainingShells()
        {
            int count = 0;
            for (int i = 0; i < _shellPieces.Count; i++)
            {
                if (_shellPieces[i] != null && !_shellPieces[i].removed) count++;
            }
            return count;
        }

        private int GetToolLevel()
        {
            return economyRoot != null && economyRoot.Upgrades != null
                ? economyRoot.Upgrades.LevelOf(UpgradeId.RestorationTool)
                : 1;
        }

        private void PublishState()
        {
            eventBus?.PublishRestorationStateChanged(new RestorationStateChangedEvent
            {
                Active = _isActive,
                PartId = _currentPartId,
                DisplayName = _currentPartId.ToDisplayName(),
                RemainingShells = CountRemainingShells(),
                TotalShells = _shellPieces.Count,
                ToolLevel = GetToolLevel()
            });
        }

        private IEnumerator ZoomCameraRoutine(Transform from, Transform to, float duration)
        {
            float elapsed = 0f;
            float dur = Mathf.Max(0.1f, duration);
            while (elapsed < dur)
            {
                elapsed += Time.deltaTime;
                float t = Mathf.Clamp01(elapsed / dur);
                float ease = 1f - Mathf.Pow(1f - t, 3f);
                restorationCamera.transform.position = Vector3.Lerp(from.position, to.position, ease);
                restorationCamera.transform.rotation = Quaternion.Slerp(from.rotation, to.rotation, ease);
                yield return null;
            }
            restorationCamera.transform.position = to.position;
            restorationCamera.transform.rotation = to.rotation;
        }
    }
}
