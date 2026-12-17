import * as THREE from 'three';
import type { Vec3Like } from '../../../Core/Contracts/CommonTypes.ts';

export type WorldLabelTone = 'cyan' | 'orange';

/** 월드 라벨 한 개의 이번 프레임 명세 (제공자가 매 프레임 돌려준다). */
export interface WorldLabelSpec {
  readonly id: string;
  /** 라벨이 붙을 월드 위치 (대상 위쪽). */
  readonly position: Vec3Like;
  readonly text: string;
  readonly tone: WorldLabelTone;
  /** 아래 줄 경고 배지 (예: 해머 출력 Lv.4 필요). */
  readonly warning?: string | null;
  /** 이 대상을 지금 조준 중인가 (거리와 무관하게 표시). */
  readonly aimed?: boolean;
}

export interface WorldLabelFrame {
  readonly camera: THREE.PerspectiveCamera;
  readonly eyePosition: Vec3Like;
}

export interface WorldLabelSystemOptions {
  /** 이 거리 안이면 표시 (명세 18m). */
  readonly showWithinMeters: number;
  /** 화면 중앙에서 이 픽셀 안이면 '조준'으로 보고 표시. */
  readonly aimRadiusPx: number;
  /** 동시에 그릴 최대 라벨 수 (가까운 순). */
  readonly maxLabels: number;
  /** 화면 중앙 조준으로 띄우는 최대 거리 (먼 신호가 지평선에 겹쳐 쌓이지 않게). */
  readonly aimMaxMeters: number;
}

const TONES: Readonly<Record<WorldLabelTone, { border: string; text: string; glow: string }>> = {
  cyan: { border: '#00E5FF', text: '#BDF7FF', glow: 'rgba(0,229,255,0.45)' },
  orange: { border: '#FF8A00', text: '#FFD2A1', glow: 'rgba(255,138,0,0.45)' },
};

/**
 * 대규모 개편: 월드 공간 라벨 (WorldSpaceLabelSystem).
 * 귀환 해치·매몰 파츠·특수 광맥 같은 '고유 오브젝트'만 고대비 짙은 배지로 이름을 띄운다.
 * 조준 중이거나 18m 안일 때만 보인다. 일반 껍질 타일에는 라벨을 달지 않는다 (반응형 크로스헤어 + 은은한 엣지 하이라이트만).
 * DOM 배지는 풀에서 꺼내 쓰고, 화면 밖·카메라 뒤·거리 밖이면 숨긴다.
 */
export class WorldSpaceLabelSystem {
  readonly root: HTMLDivElement;

  private readonly providers: Array<() => readonly WorldLabelSpec[]> = [];
  private readonly pool: Array<{ el: HTMLDivElement; main: HTMLSpanElement; warn: HTMLSpanElement }> = [];
  private readonly options: WorldLabelSystemOptions;
  private readonly v = new THREE.Vector3();
  private visibleIds: string[] = [];

  constructor(parent: HTMLElement, options: WorldLabelSystemOptions) {
    this.options = options;
    this.root = document.createElement('div');
    this.root.className = 'world-labels';
    Object.assign(this.root.style, { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'hidden' } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(this.root);
  }

  addProvider(provider: () => readonly WorldLabelSpec[]): void {
    this.providers.push(provider);
  }

  /** 검증·디버그: 지금 보이는 라벨 ID. */
  get visible(): readonly string[] {
    return this.visibleIds;
  }

  update(frame: WorldLabelFrame): void {
    const width = this.root.clientWidth || window.innerWidth;
    const height = this.root.clientHeight || window.innerHeight;
    const shown: Array<{ spec: WorldLabelSpec; x: number; y: number; d: number }> = [];
    for (const provider of this.providers) {
      for (const spec of provider()) {
        const d = Math.hypot(spec.position.x - frame.eyePosition.x, spec.position.y - frame.eyePosition.y, spec.position.z - frame.eyePosition.z);
        this.v.set(spec.position.x, spec.position.y, spec.position.z).project(frame.camera);
        if (this.v.z >= 1 || this.v.z <= -1) continue;
        const x = (this.v.x * 0.5 + 0.5) * width;
        const y = (1 - (this.v.y * 0.5 + 0.5)) * height;
        if (x < -40 || x > width + 40 || y < -20 || y > height + 20) continue;
        const nearCenter = d <= this.options.aimMaxMeters && Math.hypot(x - width / 2, y - height / 2) <= this.options.aimRadiusPx;
        if (!(spec.aimed || d <= this.options.showWithinMeters || nearCenter)) continue;
        shown.push({ spec, x, y, d });
      }
    }
    shown.sort((a, b) => Number(b.spec.aimed ?? false) - Number(a.spec.aimed ?? false) || a.d - b.d);
    // 겹침 정리: 우선순위(조준 → 가까운 순)대로 놓고, 이미 놓인 배지와 화면에서 겹치면 뺀다
    const placed: Array<{ spec: WorldLabelSpec; x: number; y: number; d: number }> = [];
    for (const s of shown) {
      if (placed.length >= this.options.maxLabels) break;
      const w = Math.max(90, s.spec.text.length * 13 + 24);
      const h = s.spec.warning ? 44 : 26;
      if (placed.some((p) => Math.abs(p.x - s.x) < (w + Math.max(90, p.spec.text.length * 13 + 24)) / 2 && Math.abs(p.y - s.y) < (h + (p.spec.warning ? 44 : 26)) / 2)) continue;
      placed.push(s);
    }
    const count = placed.length;
    this.visibleIds = placed.map((s) => s.spec.id);
    for (let i = 0; i < count; i++) {
      const { spec, x, y, d } = placed[i];
      const slot = this.slot(i);
      const tone = TONES[spec.tone];
      slot.main.textContent = `[${spec.text}]`;
      slot.main.style.color = tone.text;
      slot.el.style.borderColor = tone.border;
      slot.el.style.boxShadow = `0 0 ${spec.aimed ? 16 : 8}px ${tone.glow}`;
      slot.warn.textContent = spec.warning ? `[${spec.warning}]` : '';
      slot.warn.style.display = spec.warning ? 'block' : 'none';
      // 멀수록 살짝 작게 (가독성 하한 0.78)
      const scale = Math.max(0.78, Math.min(1.08, 1.1 - d / 60)) * (spec.aimed ? 1.06 : 1);
      slot.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
      slot.el.style.display = 'block';
    }
    for (let i = count; i < this.pool.length; i++) this.pool[i].el.style.display = 'none';
  }

  dispose(): void {
    this.root.remove();
  }

  private slot(i: number) {
    let slot = this.pool[i];
    if (!slot) {
      const el = document.createElement('div');
      Object.assign(el.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        transformOrigin: '50% 100%',
        background: 'rgba(14,17,22,0.88)',
        border: '2px solid #00E5FF',
        borderRadius: '5px',
        padding: '3px 9px',
        font: '800 14px/1.35 "Pretendard", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif',
        textAlign: 'center',
        whiteSpace: 'nowrap',
        textShadow: '0 1px 2px rgba(0,0,0,0.95)',
        display: 'none',
      } satisfies Partial<CSSStyleDeclaration>);
      const main = document.createElement('span');
      main.style.display = 'block';
      const warn = document.createElement('span');
      Object.assign(warn.style, { display: 'none', color: '#FF8A00', fontSize: '13px', marginTop: '1px' } satisfies Partial<CSSStyleDeclaration>);
      el.append(main, warn);
      this.root.appendChild(el);
      slot = { el, main, warn };
      this.pool.push(slot);
    }
    return slot;
  }
}
