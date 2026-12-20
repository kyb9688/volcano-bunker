#if UNITY_EDITOR
using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace VolcanoBunker.Editor
{
    /// <summary>
    /// GitHub Actions (GameCI) 헤드리스 WebGL 빌더.
    /// -executeMethod VolcanoBunker.Editor.UnityWebGLBuilder.BuildWebGL
    /// </summary>
    public static class UnityWebGLBuilder
    {
        public static void BuildWebGL()
        {
            Debug.Log("[UnityWebGLBuilder] 1/3 프로토타입 씬 및 URP 에셋 자동 생성 시작...");
            SceneBootstrapTool.BuildPrototypeScene();

            Debug.Log("[UnityWebGLBuilder] 2/3 GitHub Pages 호환 WebGL PlayerSettings 구성...");
            PlayerSettings.runInBackground = true;
            PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Gzip;
            PlayerSettings.WebGL.decompressionFallback = true;
            PlayerSettings.WebGL.dataCaching = true;
            PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;

            string outputPath = GetCommandLineArg("-customBuildPath") ?? "build/WebGL";
            string parentDir = Path.GetDirectoryName(outputPath);
            if (!string.IsNullOrEmpty(parentDir) && !Directory.Exists(parentDir))
            {
                Directory.CreateDirectory(parentDir);
            }

            string[] scenes = { SceneBootstrapTool.ScenePath };
            var options = new BuildPlayerOptions
            {
                scenes = scenes,
                locationPathName = outputPath,
                target = BuildTarget.WebGL,
                options = BuildOptions.None
            };

            Debug.Log($"[UnityWebGLBuilder] 3/3 WebGL 빌드 시작 -> {outputPath}");
            BuildReport report = BuildPipeline.BuildPlayer(options);
            BuildSummary summary = report.summary;

            if (summary.result == BuildResult.Succeeded)
            {
                Debug.Log($"[UnityWebGLBuilder] WebGL 빌드 성공! ({summary.totalSize} bytes, {summary.totalTime.TotalSeconds:F1}s)");
                return;
            }

            throw new Exception($"[UnityWebGLBuilder] WebGL 빌드 실패: result={summary.result}, errors={summary.totalErrors}");
        }

        private static string GetCommandLineArg(string name)
        {
            string[] args = Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
            {
                if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase))
                {
                    return args[i + 1];
                }
            }
            return null;
        }
    }
}
#endif
