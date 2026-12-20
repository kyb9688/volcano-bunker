#if UNITY_EDITOR
using System.IO;
using UnityEditor;
using UnityEngine;
using VolcanoBunker.Core;

namespace VolcanoBunker.Editor
{
    /// <summary>
    /// URP 기본 ParticleSystem + 로우폴리 메시(Cube/Sphere) 기반 스타일라이즈드 VFX 프리팹 생성기.
    /// 경로: Assets/_Game/Prefabs/VFX/
    /// - VFX_ImpactSpark.prefab (#FF6600)
    /// - VFX_RockDust.prefab    (#A89F91)
    /// - VFX_SonarPulse.prefab  (#00F0FF)
    /// </summary>
    public static class VfxPrefabFactory
    {
        public const string VfxDir = "Assets/_Game/Prefabs/VFX";
        public const string VfxMatDir = "Assets/_Game/Prefabs/VFX/Materials";

        public const string ImpactSparkPath = VfxDir + "/VFX_ImpactSpark.prefab";
        public const string RockDustPath = VfxDir + "/VFX_RockDust.prefab";
        public const string SonarPulsePath = VfxDir + "/VFX_SonarPulse.prefab";

        [MenuItem("VolcanoGame/Generate VFX Prefabs")]
        public static void GenerateAllMenu()
        {
            EnsureAllVfxPrefabs(out _, out _, out _);
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            Debug.Log("[VfxPrefabFactory] VFX 프리팹 3종 생성 완료: " + VfxDir);
        }

        public static void EnsureAllVfxPrefabs(
            out GameObject impactSpark,
            out GameObject rockDust,
            out GameObject sonarPulse)
        {
            EnsureFolder(VfxDir);
            EnsureFolder(VfxMatDir);

            Shader unlitShader = Shader.Find("Universal Render Pipeline/Unlit")
                               ?? Shader.Find("Universal Render Pipeline/Particles/Unlit")
                               ?? Shader.Find("Unlit/Color")
                               ?? Shader.Find("Standard");

            Shader litShader = Shader.Find("Universal Render Pipeline/Lit") ?? unlitShader;

            Mesh cubeMesh = GetBuiltinMesh(PrimitiveType.Cube);
            Mesh sphereMesh = GetBuiltinMesh(PrimitiveType.Sphere);

            Material matSpark = EnsureEmissiveMat("Mat_VFX_Spark_Orange", Hex("#FF6600"), unlitShader, 3.0f);
            Material matDust = EnsureSolidMat("Mat_VFX_RockDust_Beige", Hex("#A89F91"), litShader, 0.08f, 0.0f);
            Material matDebris = EnsureSolidMat("Mat_VFX_Debris_Charcoal", Hex("#22252A"), litShader, 0.16f, 0.05f);
            Material matSonar = EnsureEmissiveMat("Mat_VFX_Sonar_Cyan", Hex("#00F0FF"), unlitShader, 2.6f);

            impactSpark = BuildImpactSparkPrefab(cubeMesh, matSpark);
            rockDust = BuildRockDustPrefab(sphereMesh, cubeMesh, matDust, matDebris);
            sonarPulse = BuildSonarPulsePrefab(sphereMesh, matSonar);
        }

        private static GameObject BuildImpactSparkPrefab(Mesh cubeMesh, Material matSpark)
        {
            var root = new GameObject("VFX_ImpactSpark");
            var ps = root.AddComponent<ParticleSystem>();
            var main = ps.main;
            main.playOnAwake = true;
            main.loop = false;
            main.duration = 0.45f;
            main.startLifetime = new ParticleSystem.MinMaxCurve(0.18f, 0.36f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(3.2f, 6.8f);
            main.startSize = new ParticleSystem.MinMaxCurve(0.035f, 0.075f);
            main.startColor = Hex("#FF6600");
            main.gravityModifier = 1.4f;
            main.maxParticles = 32;
            main.simulationSpace = ParticleSystemSimulationSpace.World;

            var emission = ps.emission;
            emission.enabled = true;
            emission.rateOverTime = 0f;
            emission.SetBursts(new[] { new ParticleSystem.Burst(0f, 16) });

            var shape = ps.shape;
            shape.enabled = true;
            shape.shapeType = ParticleSystemShapeType.Cone;
            shape.angle = 42f;
            shape.radius = 0.05f;

            var sizeOverLife = ps.sizeOverLifetime;
            sizeOverLife.enabled = true;
            sizeOverLife.size = new ParticleSystem.MinMaxCurve(1f, AnimationCurve.Linear(0f, 1f, 1f, 0f));

            var psr = root.GetComponent<ParticleSystemRenderer>();
            psr.renderMode = ParticleSystemRenderMode.Mesh;
            psr.mesh = cubeMesh;
            psr.sharedMaterial = matSpark;
            psr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;

            var prefab = PrefabUtility.SaveAsPrefabAsset(root, ImpactSparkPath);
            Object.DestroyImmediate(root);
            return prefab;
        }

        private static GameObject BuildRockDustPrefab(Mesh sphereMesh, Mesh cubeMesh, Material matDust, Material matDebris)
        {
            var root = new GameObject("VFX_RockDust");

            // 1) 돌 먼지 구름 (#A89F91)
            var ps = root.AddComponent<ParticleSystem>();
            var main = ps.main;
            main.playOnAwake = true;
            main.loop = false;
            main.duration = 0.75f;
            main.startLifetime = new ParticleSystem.MinMaxCurve(0.45f, 0.85f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(0.9f, 2.5f);
            main.startSize = new ParticleSystem.MinMaxCurve(0.14f, 0.30f);
            main.startColor = Hex("#A89F91");
            main.gravityModifier = 0.15f;
            main.maxParticles = 24;
            main.simulationSpace = ParticleSystemSimulationSpace.World;

            var emission = ps.emission;
            emission.enabled = true;
            emission.rateOverTime = 0f;
            emission.SetBursts(new[] { new ParticleSystem.Burst(0f, 14) });

            var shape = ps.shape;
            shape.enabled = true;
            shape.shapeType = ParticleSystemShapeType.Hemisphere;
            shape.radius = 0.22f;

            var sizeOverLife = ps.sizeOverLifetime;
            sizeOverLife.enabled = true;
            AnimationCurve puffCurve = new AnimationCurve(
                new Keyframe(0f, 0.45f),
                new Keyframe(0.25f, 1.15f),
                new Keyframe(1f, 0f));
            sizeOverLife.size = new ParticleSystem.MinMaxCurve(1f, puffCurve);

            var psr = root.GetComponent<ParticleSystemRenderer>();
            psr.renderMode = ParticleSystemRenderMode.Mesh;
            psr.mesh = sphereMesh;
            psr.sharedMaterial = matDust;
            psr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;

            // 2) 차콜 파편 큐브 (로우폴리 조각)
            var debrisGo = new GameObject("DebrisCubes");
            debrisGo.transform.SetParent(root.transform, false);
            var dps = debrisGo.AddComponent<ParticleSystem>();
            var dMain = dps.main;
            dMain.playOnAwake = true;
            dMain.loop = false;
            dMain.duration = 0.7f;
            dMain.startLifetime = new ParticleSystem.MinMaxCurve(0.38f, 0.72f);
            dMain.startSpeed = new ParticleSystem.MinMaxCurve(1.8f, 4.4f);
            dMain.startSize = new ParticleSystem.MinMaxCurve(0.05f, 0.11f);
            dMain.startRotation3D = true;
            dMain.startRotationX = new ParticleSystem.MinMaxCurve(0f, Mathf.PI * 2f);
            dMain.startRotationY = new ParticleSystem.MinMaxCurve(0f, Mathf.PI * 2f);
            dMain.startRotationZ = new ParticleSystem.MinMaxCurve(0f, Mathf.PI * 2f);
            dMain.gravityModifier = 2.0f;
            dMain.maxParticles = 18;
            dMain.simulationSpace = ParticleSystemSimulationSpace.World;

            var dEmit = dps.emission;
            dEmit.enabled = true;
            dEmit.rateOverTime = 0f;
            dEmit.SetBursts(new[] { new ParticleSystem.Burst(0f, 10) });

            var dShape = dps.shape;
            dShape.enabled = true;
            dShape.shapeType = ParticleSystemShapeType.Hemisphere;
            dShape.radius = 0.16f;

            var dSize = dps.sizeOverLifetime;
            dSize.enabled = true;
            dSize.size = new ParticleSystem.MinMaxCurve(1f, AnimationCurve.Linear(0f, 1f, 1f, 0f));

            var dPsr = debrisGo.GetComponent<ParticleSystemRenderer>();
            dPsr.renderMode = ParticleSystemRenderMode.Mesh;
            dPsr.mesh = cubeMesh;
            dPsr.sharedMaterial = matDebris;

            var prefab = PrefabUtility.SaveAsPrefabAsset(root, RockDustPath);
            Object.DestroyImmediate(root);
            return prefab;
        }

        private static GameObject BuildSonarPulsePrefab(Mesh sphereMesh, Material matSonar)
        {
            var root = new GameObject("VFX_SonarPulse");
            var ps = root.AddComponent<ParticleSystem>();
            var main = ps.main;
            main.playOnAwake = true;
            main.loop = false;
            main.duration = 0.9f;
            main.startLifetime = new ParticleSystem.MinMaxCurve(0.65f, 1.05f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(4.5f, 6.2f);
            main.startSize = new ParticleSystem.MinMaxCurve(0.12f, 0.22f);
            main.startColor = Hex("#00F0FF");
            main.gravityModifier = 0f;
            main.maxParticles = 48;
            main.simulationSpace = ParticleSystemSimulationSpace.World;

            var emission = ps.emission;
            emission.enabled = true;
            emission.rateOverTime = 0f;
            emission.SetBursts(new[] { new ParticleSystem.Burst(0f, 32) });

            var shape = ps.shape;
            shape.enabled = true;
            shape.shapeType = ParticleSystemShapeType.Circle;
            shape.radius = 0.35f;
            shape.arcMode = ParticleSystemShapeMultiModeValue.Loop;

            var sizeOverLife = ps.sizeOverLifetime;
            sizeOverLife.enabled = true;
            sizeOverLife.size = new ParticleSystem.MinMaxCurve(1f, AnimationCurve.Linear(0f, 1f, 1f, 0f));

            var psr = root.GetComponent<ParticleSystemRenderer>();
            psr.renderMode = ParticleSystemRenderMode.Mesh;
            psr.mesh = sphereMesh;
            psr.sharedMaterial = matSonar;
            psr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;

            var prefab = PrefabUtility.SaveAsPrefabAsset(root, SonarPulsePath);
            Object.DestroyImmediate(root);
            return prefab;
        }

        private static Mesh GetBuiltinMesh(PrimitiveType type)
        {
            var tmp = GameObject.CreatePrimitive(type);
            var mf = tmp.GetComponent<MeshFilter>();
            Mesh mesh = mf != null ? mf.sharedMesh : null;
            Object.DestroyImmediate(tmp);
            return mesh;
        }

        private static Material EnsureSolidMat(string name, Color color, Shader shader, float smoothness, float metallic)
        {
            string path = $"{VfxMatDir}/{name}.mat";
            var mat = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (mat == null)
            {
                mat = new Material(shader);
                AssetDatabase.CreateAsset(mat, path);
            }
            mat.color = color;
            if (mat.HasProperty("_BaseColor")) mat.SetColor("_BaseColor", color);
            if (mat.HasProperty("_Smoothness")) mat.SetFloat("_Smoothness", smoothness);
            if (mat.HasProperty("_Metallic")) mat.SetFloat("_Metallic", metallic);
            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static Material EnsureEmissiveMat(string name, Color color, Shader shader, float intensity)
        {
            var mat = EnsureSolidMat(name, color, shader, 0.35f, 0.0f);
            mat.EnableKeyword("_EMISSION");
            if (mat.HasProperty("_EmissionColor")) mat.SetColor("_EmissionColor", color * intensity);
            EditorUtility.SetDirty(mat);
            return mat;
        }

        private static Color Hex(string hex) => ColorUtility.TryParseHtmlString(hex, out Color c) ? c : Color.white;

        private static void EnsureFolder(string assetPath)
        {
            string full = Path.Combine(Directory.GetCurrentDirectory(), assetPath);
            if (!Directory.Exists(full)) Directory.CreateDirectory(full);
        }
    }
}
#endif
