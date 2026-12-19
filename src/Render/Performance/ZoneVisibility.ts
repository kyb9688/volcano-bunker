import type * as THREE from 'three';

/**
 * 구역별 그리기 범위.
 *
 * 벙커 격납고와 외부 화산 지대는 한 장면에 함께 있다. 격납고는 벽으로 완전히 막혀 있어 안에서는 외부가 보이지 않는다.
 * 그런데도 둘 다 그리면
 *  - 격납고 안에서 외부 용암 지대(약 100만 삼각형·수백 드로우콜)를 벽 뒤에 계속 그리고,
 *  - 모든 표준 재질 픽셀이 양쪽 점광원 25개를 전부 계산한다 (three.js 순방향 렌더: 광원 수만큼 픽셀 셰이더 반복).
 * 그래서 실내에서는 외부 루트(메시+광원)를 통째로 숨긴다.
 * 밖에서는 벙커 외벽 구조물이 보이므로 격납고 메시는 남기고(화면 밖은 절두체 컬링), 실내 전용 광원과 실내 전용 물체만 끈다.
 *
 * 광원 수는 셰이더 키라서 바뀌면 재질 프로그램이 달라진다. 재질마다 키별 프로그램을 캐시하므로,
 * 부팅 때 세 구성(실내·외부·전체)을 한 번씩 미리 컴파일해 두면 출격·귀환 때 다시 컴파일하지 않는다.
 */
export type ZoneMode = 'interior' | 'exterior' | 'all';

export class ZoneVisibility {
  private readonly interior: readonly THREE.Object3D[];
  private readonly exterior: readonly THREE.Object3D[];
  private modeValue: ZoneMode = 'all';

  /**
   * @param interior 밖에서 끌 것 (실내 광원, 실내에서만 보이는 물체)
   * @param exterior 실내에서 끌 것 (외부 지형·채굴 루트: 메시와 광원 모두)
   */
  constructor(interior: readonly THREE.Object3D[], exterior: readonly THREE.Object3D[]) {
    this.interior = interior;
    this.exterior = exterior;
  }

  get mode(): ZoneMode {
    return this.modeValue;
  }

  /** 구역 루트(숨김이 의도된 것) — 예열 때 이것들은 억지로 켜지 않는다. */
  isZoneRoot(o: THREE.Object3D): boolean {
    return this.interior.includes(o) || this.exterior.includes(o);
  }

  set(mode: ZoneMode): void {
    if (mode === this.modeValue) return;
    this.modeValue = mode;
    for (const o of this.interior) o.visible = mode !== 'exterior';
    for (const o of this.exterior) o.visible = mode !== 'interior';
  }

  /** 잠깐 다른 구성으로 바꿔 무언가를 하고(예: 외부를 비추는 콘솔 모니터 렌더) 원래대로 되돌린다. */
  with<T>(mode: ZoneMode, fn: () => T): T {
    const prev = this.modeValue;
    this.set(mode);
    try {
      return fn();
    } finally {
      this.set(prev);
    }
  }
}
