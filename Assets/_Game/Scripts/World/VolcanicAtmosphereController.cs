using UnityEngine;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.World
{
    /// <summary>
    /// 외부 화산 대기(붉은 화산재 안개·스카이 톤·따뜻한 태양광)와 벙커 실내 조명 톤을 상태별로 전환한다.
    /// </summary>
    public class VolcanicAtmosphereController : MonoBehaviour
    {
        [Header("References")]
        public GameEventBus eventBus;
        public GameStateManager stateManager;
        public Camera bunkerCamera;
        public Camera droneCamera;
        public Camera restorationCamera;
        public Light sunLight;

        [Header("Exterior Volcanic Atmosphere")]
        public Color exteriorFogColor = new Color(0.353f, 0.149f, 0.071f); // #5A2612
        public float exteriorFogDensity = 0.022f;
        public Color exteriorSkyColor = new Color(0.306f, 0.125f, 0.059f); // #4E200F
        public Color exteriorSunColor = new Color(1.0f, 0.56f, 0.28f);
        public float exteriorSunIntensity = 1.85f;
        public Color exteriorAmbientColor = new Color(0.34f, 0.16f, 0.09f);

        [Header("Bunker Interior Atmosphere")]
        public Color bunkerBgColor = new Color(0.08f, 0.10f, 0.13f);
        public Color bunkerSunColor = new Color(0.85f, 0.90f, 0.96f);
        public float bunkerSunIntensity = 0.35f;
        public Color bunkerAmbientColor = new Color(0.24f, 0.27f, 0.32f);

        private void OnEnable()
        {
            if (eventBus != null)
            {
                eventBus.OnGameStateChanged += HandleGameStateChanged;
            }
        }

        private void OnDisable()
        {
            if (eventBus != null)
            {
                eventBus.OnGameStateChanged -= HandleGameStateChanged;
            }
        }

        private void Start()
        {
            if (stateManager != null)
            {
                ApplyAtmosphere(stateManager.CurrentState);
            }
        }

        private void HandleGameStateChanged(GameStateChangedEvent evt)
        {
            ApplyAtmosphere(evt.Current);
        }

        public void ApplyAtmosphere(GameState state)
        {
            bool exterior = state == GameState.DRONE_SORTIE_FPV
                         || state == GameState.DRONE_RETURN_NORMAL
                         || state == GameState.DRONE_RETURN_EMERGENCY;

            RenderSettings.fog = exterior;
            RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogColor = exteriorFogColor;
            RenderSettings.fogDensity = exteriorFogDensity;
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = exterior ? exteriorAmbientColor : bunkerAmbientColor;

            if (sunLight != null)
            {
                sunLight.color = exterior ? exteriorSunColor : bunkerSunColor;
                sunLight.intensity = exterior ? exteriorSunIntensity : bunkerSunIntensity;
            }

            if (droneCamera != null)
            {
                droneCamera.clearFlags = CameraClearFlags.SolidColor;
                droneCamera.backgroundColor = exteriorSkyColor;
            }
            if (bunkerCamera != null)
            {
                bunkerCamera.clearFlags = CameraClearFlags.SolidColor;
                bunkerCamera.backgroundColor = bunkerBgColor;
            }
            if (restorationCamera != null)
            {
                restorationCamera.clearFlags = CameraClearFlags.SolidColor;
                restorationCamera.backgroundColor = new Color(0.06f, 0.08f, 0.11f);
            }
        }
    }
}
