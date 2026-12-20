using UnityEngine;
using UnityEngine.Rendering.Universal;
using VolcanoBunker.Core;
using VolcanoBunker.Data;

namespace VolcanoBunker.World
{
    /// <summary>
    /// 스팀 인디 톤 URP 라이팅·대기 컨트롤러.
    /// Directional Light 따뜻한 주광(#FFF4D6, Intensity 1.3, Soft Shadows) 기준 + Post Processing 카메라 활성화.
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

        [Header("Exterior Volcanic Atmosphere (Steam-Indie Tone)")]
        public Color exteriorFogColor = new Color(0.24f, 0.16f, 0.13f);
        public float exteriorFogDensity = 0.009f;
        public Color exteriorSkyColor = new Color(0.24f, 0.15f, 0.12f);
        public Color exteriorSunColor = new Color(1.0f, 0.957f, 0.839f); // #FFF4D6
        public float exteriorSunIntensity = 1.3f;
        public Color exteriorAmbientColor = new Color(0.32f, 0.27f, 0.24f);

        [Header("Bunker Interior Atmosphere")]
        public Color bunkerBgColor = new Color(0.08f, 0.10f, 0.13f);
        public Color bunkerSunColor = new Color(1.0f, 0.957f, 0.839f); // #FFF4D6
        public float bunkerSunIntensity = 0.55f;
        public Color bunkerAmbientColor = new Color(0.34f, 0.36f, 0.40f);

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
            EnablePostProcessing(bunkerCamera);
            EnablePostProcessing(droneCamera);
            EnablePostProcessing(restorationCamera);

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
                sunLight.shadows = LightShadows.Soft;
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

        private static void EnablePostProcessing(Camera cam)
        {
            if (cam == null) return;
            var data = cam.GetComponent<UniversalAdditionalCameraData>();
            if (data == null) data = cam.gameObject.AddComponent<UniversalAdditionalCameraData>();
            data.renderPostProcessing = true;
            data.antialiasing = AntialiasingMode.FastApproximateAntialiasing;
        }
    }
}
