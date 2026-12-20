using UnityEngine;

namespace VolcanoBunker.Core
{
    /// <summary>
    /// 외부 오디오 파일 없이 짧은 PCM 클립을 런타임 합성해 재생하는 경량 프로시저럴 효과음 유틸.
    /// WebGL 브라우저 환경에서도 별도 에셋 임포트 없이 즉시 사운드 피드백을 제공한다.
    /// </summary>
    public class ProceduralSfx : MonoBehaviour
    {
        public static ProceduralSfx Instance { get; private set; }

        [Range(0f, 1f)] public float masterVolume = 0.35f;

        private AudioSource _source;
        private AudioClip _chiselTap;
        private AudioClip _clawStrain;
        private AudioClip _clawPop;
        private AudioClip _sonarPing;
        private AudioClip _refinerHum;
        private AudioClip _assemblySnap;
        private AudioClip _completionFanfare;

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
            _source = gameObject.GetComponent<AudioSource>();
            if (_source == null) _source = gameObject.AddComponent<AudioSource>();
            _source.playOnAwake = false;
            _source.spatialBlend = 0f;

            _chiselTap = CreateToneClip("sfx_chisel_tap", 0.08f, 680f, 220f, 0.35f, 0.55f);
            _clawStrain = CreateToneClip("sfx_claw_strain", 0.55f, 110f, 145f, 0.25f, 0.28f);
            _clawPop = CreateToneClip("sfx_claw_pop", 0.16f, 240f, 880f, 0.08f, 0.65f);
            _sonarPing = CreateToneClip("sfx_sonar_ping", 0.38f, 920f, 1280f, 0.0f, 0.42f);
            _refinerHum = CreateToneClip("sfx_refiner_hum", 0.65f, 95f, 160f, 0.18f, 0.45f);
            _assemblySnap = CreateToneClip("sfx_assembly_snap", 0.18f, 360f, 130f, 0.22f, 0.72f);
            _completionFanfare = CreateChordClip("sfx_complete", 0.55f, new[] { 523.25f, 659.25f, 783.99f, 1046.5f });
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
        }

        public static void PlayChiselTap() => Instance?.Play(_source => _source._chiselTap, 0.92f, 1.12f);
        public static void PlayClawStrain() => Instance?.Play(_source => _source._clawStrain, 0.95f, 1.05f);
        public static void PlayClawPop() => Instance?.Play(_source => _source._clawPop, 0.95f, 1.08f);
        public static void PlaySonarPing() => Instance?.Play(_source => _source._sonarPing, 0.98f, 1.03f);
        public static void PlayRefinerHum() => Instance?.Play(_source => _source._refinerHum, 0.95f, 1.05f);
        public static void PlayAssemblySnap() => Instance?.Play(_source => _source._assemblySnap, 0.92f, 1.08f);
        public static void PlayCompletionFanfare() => Instance?.Play(_source => _source._completionFanfare, 1.0f, 1.0f);

        private void Play(System.Func<ProceduralSfx, AudioClip> selector, float pitchMin, float pitchMax)
        {
            if (_source == null) return;
            var clip = selector(this);
            if (clip == null) return;
            _source.pitch = Random.Range(pitchMin, pitchMax);
            _source.PlayOneShot(clip, masterVolume);
        }

        private static AudioClip CreateToneClip(string name, float durationSec, float freqStart, float freqEnd, float noiseMix, float gain)
        {
            const int sampleRate = 22050;
            int samples = Mathf.Max(1, Mathf.RoundToInt(durationSec * sampleRate));
            float[] data = new float[samples];
            float phase = 0f;
            var rng = new System.Random(name.GetHashCode());

            for (int i = 0; i < samples; i++)
            {
                float t = (float)i / samples;
                float freq = Mathf.Lerp(freqStart, freqEnd, t);
                phase += (2f * Mathf.PI * freq) / sampleRate;
                float env = Mathf.Sin(Mathf.Min(1f, t * 14f) * Mathf.PI * 0.5f) * Mathf.Pow(1f - t, 1.7f);
                float tone = Mathf.Sin(phase);
                float noise = (float)(rng.NextDouble() * 2.0 - 1.0);
                data[i] = Mathf.Clamp((tone * (1f - noiseMix) + noise * noiseMix) * env * gain, -1f, 1f);
            }

            var clip = AudioClip.Create(name, samples, 1, sampleRate, false);
            clip.SetData(data, 0);
            return clip;
        }

        private static AudioClip CreateChordClip(string name, float durationSec, float[] freqs)
        {
            const int sampleRate = 22050;
            int samples = Mathf.Max(1, Mathf.RoundToInt(durationSec * sampleRate));
            float[] data = new float[samples];

            for (int i = 0; i < samples; i++)
            {
                float t = (float)i / samples;
                float env = Mathf.Sin(Mathf.Min(1f, t * 12f) * Mathf.PI * 0.5f) * Mathf.Pow(1f - t, 1.35f);
                float sum = 0f;
                for (int f = 0; f < freqs.Length; f++)
                {
                    float delay = f * 0.08f;
                    if (t < delay) continue;
                    sum += Mathf.Sin(2f * Mathf.PI * freqs[f] * (t - delay) * durationSec);
                }
                data[i] = Mathf.Clamp((sum / freqs.Length) * env * 0.85f, -1f, 1f);
            }

            var clip = AudioClip.Create(name, samples, 1, sampleRate, false);
            clip.SetData(data, 0);
            return clip;
        }
    }
}
