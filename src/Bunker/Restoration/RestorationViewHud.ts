/**
 * Step 7 정밀 복원 시점 상단 다이제틱 안내 (팝업 창 아님: 화면 위 가운데 한 줄 + 진행 막대 + 알림 한 줄).
 * "껍질 제거율: XX% (마우스 드래그로 박리 / A·D 키로 회전)" — 정책 view가 'WorkbenchFocus'일 때만 보인다.
 * EventBus만 구독한다: GameStateChanged, RestorationBenchChanged, BunkerNotice.
 * (BunkerHud는 HumanFPS에서만 보이므로 복원 시점의 알림도 여기서 띄운다.)
 */
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { RestorationBenchChangedEvent } from '../../Core/Events/GameEvents.ts';
import type { Unsubscribe } from '../../Core/Events/Signal.ts';
import { GAME_STATE_POLICIES } from '../../Core/StateMachine/GameState.ts';
import type { GameState } from '../../Core/StateMachine/GameState.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { restorationStatusLine } from './PartRestorationBench.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;
const NOTICE_SEC = 2.4;

export class RestorationViewHud {
  readonly root: HTMLDivElement;
  private readonly line: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly notice: HTMLDivElement;
  private readonly unsubscribers: Unsubscribe[] = [];
  private noticeTimer = 0;
  private visibleByPolicy = false;
  private lastText = '';

  constructor(parent: HTMLElement, bus: GameEventBus, initialState: GameState) {
    this.root = document.createElement('div');
    this.root.className = 'restoration-hud';
    Object.assign(this.root.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '7', font: '600 15px/1.4 Consolas, "D2Coding", "Malgun Gothic", monospace', display: 'none' } satisfies Partial<CSSStyleDeclaration>);
    this.line = this.el(`position:absolute;left:50%;top:22px;transform:translateX(-50%);padding:6px 16px;white-space:nowrap;color:${WHITE};background:rgba(16,18,21,0.6);border-left:3px solid ${HEAT};letter-spacing:0.04em`);
    this.bar = this.el(`position:absolute;left:50%;top:60px;width:340px;height:5px;margin-left:-170px;background:rgba(240,248,255,0.15)`);
    this.fill = document.createElement('div');
    this.fill.style.cssText = `height:100%;width:0%;background:${HEAT};transition:width 0.12s`;
    this.bar.appendChild(this.fill);
    this.notice = this.el(`position:absolute;left:50%;top:76px;transform:translateX(-50%);white-space:nowrap;font-size:13px;color:${CYAN};text-shadow:0 1px 2px #000;opacity:0;transition:opacity 0.2s`);
    this.root.append(this.line, this.bar, this.notice);
    parent.appendChild(this.root);
    this.applyPolicy(initialState);
    this.unsubscribers.push(
      bus.subscribe('GameStateChanged', (e) => this.applyPolicy(e.current)),
      bus.subscribe('RestorationBenchChanged', (e) => this.render(e)),
      bus.subscribe('BunkerNotice', (e) => {
        this.notice.textContent = e.text;
        this.notice.style.color = e.tone === 'warn' ? HEAT : CYAN;
        this.notice.style.opacity = '1';
        this.noticeTimer = NOTICE_SEC;
      }),
    );
  }

  /** 지금 화면 위 한 줄 (검증·디버그). */
  get text(): string {
    return this.lastText;
  }

  get visible(): boolean {
    return this.visibleByPolicy;
  }

  update(dt: number): void {
    if (this.noticeTimer > 0) {
      this.noticeTimer -= dt;
      if (this.noticeTimer <= 0) this.notice.style.opacity = '0';
    }
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.root.remove();
  }

  private render(e: RestorationBenchChangedEvent): void {
    this.lastText = restorationStatusLine(e);
    this.line.textContent = this.lastText;
    const power = e.state === 'POWER_TEST' || e.state === 'COMPLETE_AND_PICKUP';
    this.line.style.borderLeftColor = power ? CYAN : HEAT;
    this.fill.style.background = power ? CYAN : HEAT;
    this.fill.style.width = `${Math.round((power ? 1 : e.strippedRatio) * 100)}%`;
    this.bar.style.display = e.state === 'STRIPPING' || power ? '' : 'none';
  }

  private applyPolicy(state: GameState): void {
    this.visibleByPolicy = GAME_STATE_POLICIES[state].view === 'WorkbenchFocus';
    this.root.style.display = this.visibleByPolicy ? '' : 'none';
  }

  private el(css: string): HTMLDivElement {
    const d = document.createElement('div');
    d.style.cssText = css;
    return d;
  }
}
