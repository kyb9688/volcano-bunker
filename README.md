# Volcano Bunker — Unity (URP) WebGL + GameCI Edition

기존 Three.js 버전은 **`backup/threejs`** 브랜치에 안전하게 백업되어 있으며, `main` 브랜치는 **Unity (URP) C# 개편 루프(채굴 → 왼팔 집게 발굴 → 탐지기 소나 → 컴팩트 벙커 → 360° 복원 → 홀로그램 조립 → 뒷벽 트로피 진열)**를 GitHub Actions 클라우드 빌드로 배포합니다.

- **플레이 주소 (배포 완료 후):** https://kyb9688.github.io/volcano-bunker/
- **Actions 확인:** https://github.com/kyb9688/volcano-bunker/actions
- **Secrets 설정:** https://github.com/kyb9688/volcano-bunker/settings/secrets/actions

---

## 최초 1회 Unity 무료 라이선스 등록 (3분)

1. 첫 푸시로 실행된 **Actions → `Build & Deploy Unity WebGL`** 실행 결과 하단 **Artifacts**에서 **`unity-activation-file`** zip을 다운로드해 압축을 풉니다 (`.alf` 파일 확인).
2. https://license.unity3d.com/ 에 접속해 Unity 계정 로그인 → `.alf` 업로드 → **Unity Personal** 선택 → `.ulf` 파일 다운로드.
3. 저장소 **Settings → Secrets and variables → Actions → New repository secret**에 아래 3개를 등록합니다:
   - `UNITY_LICENSE`: 다운로드한 `.ulf` 파일을 메모장으로 열어 **전체 내용 복사/붙여넣기**
   - `UNITY_EMAIL`: Unity 계정 이메일
   - `UNITY_PASSWORD`: Unity 계정 비밀번호
4. **Actions → `Build & Deploy Unity WebGL` → `Re-run all jobs`**(또는 `Run workflow`)를 클릭하면 WebGL 빌드 후 `https://kyb9688.github.io/volcano-bunker/`에 자동 배포됩니다.

---

## 조작법 (브라우저 플레이)
- **시점 잠금:** 화면을 한 번 좌클릭 (`ESC`: 커서 해제)
- **컴팩트 벙커 FPS:** `WASD` 이동 / `Shift` 달리기 / `E` 상호작용 (전면 콘솔 출격, 우측 만능 정제기, 좌측 360° 복원 작업대 & 업그레이드 단말기, 중앙 홀로그램 조립대) / `Tab` 업그레이드 패널
- **360° 복원 작업대:** `우클릭 드래그` 360° 자유 회전 / `좌클릭` 화산암 껍질 파쇄 (`Lv.3` 달성 시 초음파 자동 복원 '딸깍' 버튼 해금) / `ESC` 나가기
- **외부 드론:** `WASD` 이동 / `좌클릭` 지각 돌 타격·파괴 / `E` 노출 파츠 왼팔 집게 추출 / `C` 냉각제 사용 / `R` (또는 해치 패드 위 `E`) 벙커 귀환·정산
