using UnityEngine;

namespace VolcanoBunker.Core
{
    /// <summary>
    /// URP 스타일라이즈드 ParticleSystem + 로우폴리 메시(Sphere/Cube) 기반 VFX 프리팹 라이브러리.
    /// (외부 에셋 스토어 팩 없이 Assets/_Game/Prefabs/VFX/ 에 자동 생성된 프리팹을 참조)
    /// </summary>
    public class VolcanoVfxLibrary : MonoBehaviour
    {
        [Header("VFX Prefabs (Assets/_Game/Prefabs/VFX/)")]
        [Tooltip("타격 스파크 (#FF6600)")]
        public GameObject impactSparkPrefab;

        [Tooltip("돌 먼지 및 로우폴리 파편 (#A89F91)")]
        public GameObject rockDustPrefab;

        [Tooltip("청록색 소나 파동 (#00F0FF)")]
        public GameObject sonarPulsePrefab;

        public GameObject SpawnImpactSpark(Vector3 position, Vector3 normal)
        {
            if (impactSparkPrefab == null) return null;
            Quaternion rot = normal.sqrMagnitude > 0.0001f
                ? Quaternion.LookRotation(normal.normalized)
                : Quaternion.identity;
            return SpawnAutoDestroy(impactSparkPrefab, position, rot, 1.2f);
        }

        public GameObject SpawnRockDust(Vector3 position)
        {
            if (rockDustPrefab == null) return null;
            return SpawnAutoDestroy(rockDustPrefab, position, Quaternion.identity, 1.6f);
        }

        public GameObject SpawnSonarPulse(Vector3 position, float radiusMeters)
        {
            if (sonarPulsePrefab == null) return null;
            var go = SpawnAutoDestroy(sonarPulsePrefab, position, Quaternion.Euler(90f, 0f, 0f), 1.8f);
            if (go != null)
            {
                float safeScale = Mathf.Max(0.5f, radiusMeters);
                var systems = go.GetComponentsInChildren<ParticleSystem>(true);
                for (int i = 0; i < systems.Length; i++)
                {
                    var main = systems[i].main;
                    main.startSizeMultiplier = Mathf.Max(0.8f, safeScale * 0.14f);
                    var shape = systems[i].shape;
                    if (shape.enabled)
                    {
                        shape.radius = Mathf.Max(0.25f, safeScale * 0.08f);
                    }
                }
            }
            return go;
        }

        private static GameObject SpawnAutoDestroy(GameObject prefab, Vector3 position, Quaternion rotation, float fallbackLifetime)
        {
            var go = Instantiate(prefab, position, rotation);
            float maxDuration = fallbackLifetime;
            var systems = go.GetComponentsInChildren<ParticleSystem>(true);
            for (int i = 0; i < systems.Length; i++)
            {
                var ps = systems[i];
                var main = ps.main;
                float est = main.duration + main.startLifetime.constantMax;
                if (est > maxDuration) maxDuration = est;
                ps.Play(true);
            }
            Destroy(go, maxDuration + 0.15f);
            return go;
        }
    }
}
