# Bunker

Step 5: 개방형 수직 격납고 벙커 화이트박스 + 인간 1.8m 1인칭 조작 + 드론 원격 관제 콘솔 전환.
작은 방으로 나누지 않은 24 × 30 × 14m 한 공간이며, 벙커 원점은 월드 (0, 0, 18)이다 (입구 벽 = 외부 지형 끝 z 3).

| 폴더/파일 | 역할 |
|---|---|
| `BunkerHangar.ts` | 격납고 전체 조립 (`buildBunkerHangar`), 조명 블렌드, 좌표 변환 |
| `ViewLayers.ts` | 기체별 화면 요소 격리 규칙 (FPV 피드·HUD·뷰모델 / 벙커 조준점) — main과 검증기가 공용 |
| `Hangar/HangarKit.ts` | 팔레트·재질·상자/콜라이더 공용 함수, 포커스 하이라이트 |
| `Hangar/HangarStructure.ts` | 바닥·벽·지붕, 2층 캣워크(4.6m)·계단, 천장 갠트리 크레인, 잠긴 2단계 에어락 / 3단계 초대형 방폭문, 드론 해치 |
| `Hangar/HangarDocks.ts` | 비어 있는 타이탄 도크 (엑소슈트 도크는 Step 7에서 `Assembly/`로 이동) |
| `Hangar/HangarWorkshops.ts` | 2차 가공 공방 받침대 3종(컨베이어 소켓 잠김) · 복원 공방 벽 표지 · 업그레이드 단말 |
| `Carry/` | 양손 운반 (`CarrySlotController`: 들기 0.28초·흔들림·G 내려놓기), 원석 바구니·파츠 실물 |
| `Interaction/` | 시선 구 캐스트 2.4m 상호작용, 벙커 HUD(조준점·라벨·안내·운반 표시) |
| `Recovery/BunkerRecoveryBin.ts` | 재고 ↔ 회수함 실물 맞추기 (바구니 10개 단위, 손실 뒤 남은 양만 스폰) |
| `Processing/` | Step 6 2차 가공 공방: `BaseProcessingStation`(IDLE → ACTIVE_SPECTACLE → BACKGROUND_RUNNING, 소수 나머지 버퍼, 자동화 소켓) + `FurnaceStation`·`ThermalExtractorStation`·`ChemicalRefinerStation`, 호퍼(`HopperIntake`), 배출 트레이(`OutputTray`), 입자·배선 펄스(`WorkshopFx`), 조립(`ProcessingWorkshop`) |
| `Restoration/` | Step 7 파츠 복원대 (`PartRestorationBench`: EMPTY → CLAMPED → STRIPPING → POWER_TEST → COMPLETE_AND_PICKUP), 바이스·턴테이블(A·D 2.4 rad/s), 마우스 드래그 열선 박리(체류 0.09초, Rapier 껍질 청크 16개, 90% 자동 마무리), 전원 집게 → 토글 스위치 통전 시험, 5종 절차적 이중 메시(`ProceduralExosuitPartFactory`), 상단 HUD(`RestorationViewHud`) |
| `Assembly/ExosuitAssemblyDock.ts` | Step 7 중앙 엑소슈트 조립 도크: 손에 든 파츠 슬롯만 홀로그램·시선 콜라이더, 0.4초 안착 → 2관절 IK 공압 렌치 0.65초 체결·불꽃, LED 청록, 5/5 → 비콘 청록 + 기동 레버 커버 개방 |
| `Console/` | 원격 관제 콘솔(모니터 미리보기), 0.65초 줌 → 0.35초 동기화 글리치 → 출격 / 귀환 핸드오프 |

검증: `node src/Debug/runVerifiers.ts` (Step 5 = `Debug/Step5BunkerVerifier.ts`, Step 6 = `Debug/Step6WorkshopVerifier.ts`, Step 7 = `Debug/Step7RestorationVerifier.ts`),
브라우저 `window.__volcano.bunker` (키 6·7·8·U), `window.__volcano.workshop` (키 5 공방 순간이동 · Y RefineryYield +1 · I 시험 원석 바구니).
가공 설비 수치는 모두 `Data/Configs/processing_stations.config.json`, 정제 배율은 stage1 RefineryYield 수식(1.0 + 0.15 × (Lv − 1))에서 온다.
`window.__volcano.restoration` (키 4 석화 파츠 5종 회수함 스폰 · - 복원대 앞 · = 도크 앞).
복원·도크 수치는 모두 `Data/Configs/part_restoration.config.json`, 청크 크기·자동 마무리 임계는 `Core/Formulas/RestorationFormulas.ts` 수식에서 온다.
