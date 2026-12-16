# World

Step 4: 외부 화산 3개 서브존 화이트박스 + 수직 랜드마크·발굴 단서 + 게이지 리스크-리턴 루프.

| 폴더 / 파일 | 역할 |
| --- | --- |
| `Terrain/ExteriorLayout.ts` | 설정 → 순수 데이터 배치 (지형 높이식, 경계벽, 1-B 도로·펜스·가로등, 1-C 용암 균열, 노드 분포 시드 배치) |
| `Terrain/ExteriorVolcanicWorldBuilder.ts` | Rapier 트라이메시 지면·벽·소품 충돌체 + 화이트박스 메시, 18m 안테나 유도등(#FF4D1A, 1.2Hz), 22m 송전탑, 칼데라 연기 |
| `Terrain/ExteriorZoneTracker.ts` | 드론 z → 구역 판정, 바뀔 때만 `ZoneHeatChanged` 발행 |
| `Gauge/DroneGaugeSystem.ts` | `IGaugeSystem` 구현: SORTIE에서만 소모, Env = Base×Heat/(1+CR), 타격 열 부하, 냉각제, 20% 경고 |
| `Parts/*` | 석화 파츠 노드(청록 코어 맥동, 티어 잠금), 2.5~4.0m 수직 단서, 5개 파츠 필드 |
| `Scanner/PartScannerSystem.ts` | Q/우클릭 청록 파동(1.1초 28m), 핑 3.5초, 쿨다운 |
| `Return/SortieReturnController.ts` | 해치 센서(r 1.6) 정상 귀환 1.5초 제염 / 게이지 0 긴급 회수 1.2초 신호 두절 + 2.5초 리포트 |
| `ExteriorSortieDirector.ts` | 출격 시작·도구 잠금·타격 열·냉각제·저전력 비프·스캔 연결 |
| `ExteriorExpedition.ts` | 위 모듈 조립 (main.ts와 검증기가 같은 조립을 씀) |

모든 수치는 `Data/Configs/exterior_zones.config.json`, `exosuit_parts.config.json`, `stage1.balance.json`에서 읽는다.
검증: `npm run verify` (Step 4 자동 검증 7개), 브라우저 디버그 키는 `Debug/Step4ExteriorHarness.ts` 참고.
