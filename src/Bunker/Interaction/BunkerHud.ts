/**
 * 벙커 인간 1인칭 HUD (SF 인디게임 스타일).
 * - 중앙: 반응형 레티클(점 + 링)과 다이제틱 상호작용 프롬프트(키캡 + 문장), 알림 한 줄.
 * - 좌하단: 보급 자원 패널(합금 · 열전지 · 냉각제 — 아이콘 + 수량).
 * - 우하단: 양손 운반 패널([G] 내려놓기).
 * - 좌상단: 설비 배지. 우상단: 현재 목표 안내.
 * EventBus만 구독한다: GameStateChanged(시점 정책), InteractionFocusChanged, CarrySlotChanged, BunkerNotice,
 * BunkerInventoryChanged, SortieReturn, ExosuitDockCompleted, ExosuitIgnitionRequested.
 * 정책 view가 'HumanFPS'일 때만 보인다 → 드론 FPV HUD(조준 레티클·열기 셰이더)와 절대 겹치지 않는다.
 */
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../Core/Events/Signal.ts';
import { GAME_STATE_POLICIES } from '../../Core/StateMachine/GameState.ts';
import type { GameState } from '../../Core/StateMachine/GameState.ts';
import { ProcessedCurrencyType } from '../../Data/Enums/index.ts';

const CYAN = '#00E5FF';
const WARN = '#FF4D1A';
const NOTICE_SEC = 2.6;
const CURRENCY_SHORT: Readonly<Record<ProcessedCurrencyType, string>> = {
  [ProcessedCurrencyType.RebuildAlloy]: '합금',
  [ProcessedCurrencyType.ThermalCell]: '열전지',
  [ProcessedCurrencyType.CoolantCartridge]: '냉각제',
};
const CURRENCY_KIND: Readonly<Record<ProcessedCurrencyType, string>> = {
  [ProcessedCurrencyType.RebuildAlloy]: 'alloy',
  [ProcessedCurrencyType.ThermalCell]: 'thermal',
  [ProcessedCurrencyType.CoolantCartridge]: 'coolant',
};
const CURRENCY_ICON: Readonly<Record<ProcessedCurrencyType, string>> = {
  [ProcessedCurrencyType.RebuildAlloy]:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M8 1.6 13.6 4.8v6.4L8 14.4 2.4 11.2V4.8Z"/><path d="M2.6 5 8 8.1 13.4 5M8 8.1v6.2"/></svg>',
  [ProcessedCurrencyType.ThermalCell]:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="2.2" y="4.2" width="9" height="7.6" rx="1.2"/><path d="M11.2 6.6h2.2v2.8h-2.2"/><path d="M7.6 5 5.9 8.2h2l-.5 2.8 2-3.5H7.3Z" fill="currentColor" stroke="none"/></svg>',
  [ProcessedCurrencyType.CoolantCartridge]:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M8 2v12M2.8 5l10.4 6M13.2 5 2.8 11"/><path d="M8 3.6 6.6 2.4M8 3.6l1.4-1.2M8 12.4l-1.4 1.2M8 12.4l1.4 1.2"/></svg>',
};
const OBJECTIVE_SORTIE = '드론 출격 콘솔에서 [E]로 드론 출격';
const OBJECTIVE_RETURNED = '회수물을 가공·복원해 엑소슈트를 완성';
const OBJECTIVE_DOCKED = '조립 도크에서 엑소슈트 기동';

export class BunkerHud {
  readonly root: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private readonly promptKey: HTMLElement;
  private readonly promptLabel: HTMLSpanElement;
  private readonly notice: HTMLDivElement;
  private readonly carry: HTMLDivElement;
  private readonly carryItem: HTMLSpanElement;
  private readonly walletValue = new Map<ProcessedCurrencyType, HTMLElement>();
  private readonly objective: HTMLSpanElement;
  private readonly amounts = new Map<ProcessedCurrencyType, number>();
  private readonly unsubscribers: Unsubscribe[] = [];
  private promptPlainText: string | null = null;
  private noticeTimer = 0;
  private visibleByPolicy = false;

  constructor(parent: HTMLElement, bus: GameEventBus, initialState: GameState, initialCurrency?: Readonly<Record<ProcessedCurrencyType, number>>) {
    this.root = document.createElement('div');
    this.root.className = 'bunker-hud';
    this.root.innerHTML = `
      <div class="bh-badge"><i class="live"></i>VB-01 <em>HANGAR BAY</em></div>
      <div class="bh-objective"><span class="label">현재 목표 // OBJECTIVE</span><span class="text"></span></div>
      <div class="bh-reticle"><i class="ring"></i><i class="dot"></i></div>
      <div class="bh-prompt"><kbd></kbd><span class="label"></span></div>
      <div class="bh-notice"></div>
      <div class="bh-wallet bh-panel">
        <div class="bh-wallet-head"><span>보급 자원</span><em>SUPPLIES</em></div>
        <div class="bh-wallet-rows"></div>
      </div>
      <div class="bh-carry bh-panel">
        <div><span class="label">양손 운반</span><span class="item"></span></div>
        <span class="drop"><kbd>G</kbd>내려놓기</span>
      </div>`;
    const q = <T extends Element>(selector: string): T => {
      const found = this.root.querySelector<T>(selector);
      if (!found) throw new Error(`BunkerHud 요소 누락: ${selector}`);
      return found;
    };
    this.prompt = q<HTMLDivElement>('.bh-prompt');
    this.promptKey = q<HTMLElement>('.bh-prompt kbd');
    this.promptLabel = q<HTMLSpanElement>('.bh-prompt .label');
    this.notice = q<HTMLDivElement>('.bh-notice');
    this.carry = q<HTMLDivElement>('.bh-carry');
    this.carryItem = q<HTMLSpanElement>('.bh-carry .item');
    this.objective = q<HTMLSpanElement>('.bh-objective .text');
    this.objective.textContent = OBJECTIVE_SORTIE;

    // 보급 자원 3종 행 (아이콘 + 이름 + 수량)
    const rows = q<HTMLDivElement>('.bh-wallet-rows');
    for (const type of Object.keys(CURRENCY_SHORT) as ProcessedCurrencyType[]) {
      this.amounts.set(type, initialCurrency?.[type] ?? 0);
      const row = document.createElement('div');
      row.className = 'bh-wallet-row';
      row.dataset.kind = CURRENCY_KIND[type];
      row.innerHTML = `<span class="ico">${CURRENCY_ICON[type]}</span><span class="name">${CURRENCY_SHORT[type]}</span><span class="value">0</span>`;
      rows.appendChild(row);
      this.walletValue.set(type, row.querySelector<HTMLElement>('.value')!);
    }
    this.renderWallet();
    parent.appendChild(this.root);

    this.applyPolicy(initialState);
    this.unsubscribers.push(
      bus.subscribe('GameStateChanged', (e) => this.applyPolicy(e.current)),
      bus.subscribe('InteractionFocusChanged', (e) => {
        if (!e.prompt) {
          this.promptPlainText = null;
          this.prompt.classList.remove('show');
          this.root.classList.remove('is-focus', 'is-blocked');
          return;
        }
        this.promptPlainText = e.prompt;
        this.setPrompt(e.prompt, e.blocked);
        this.prompt.classList.add('show');
        this.root.classList.toggle('is-focus', true);
        this.root.classList.toggle('is-blocked', e.blocked);
      }),
      bus.subscribe('CarrySlotChanged', (e) => {
        this.carry.classList.toggle('show', Boolean(e.label));
        this.carryItem.textContent = e.label ?? '';
      }),
      bus.subscribe('BunkerInventoryChanged', (e) => {
        this.amounts.set(e.currency, e.newAmount);
        this.renderWallet();
      }),
      bus.subscribe('BunkerNotice', (e) => {
        this.notice.textContent = e.text;
        this.notice.style.color = e.tone === 'warn' ? WARN : CYAN;
        this.notice.style.opacity = '1';
        this.noticeTimer = NOTICE_SEC;
      }),
      bus.subscribe('SortieReturn', (e) => {
        if (e.phase === 'resolved') this.objective.textContent = OBJECTIVE_RETURNED;
      }),
      bus.subscribe('ExosuitDockCompleted', () => {
        this.objective.textContent = OBJECTIVE_DOCKED;
      }),
      bus.subscribe('ExosuitIgnitionRequested', () => {
        this.objective.textContent = OBJECTIVE_DOCKED;
      }),
    );
  }

  get isVisible(): boolean {
    return this.visibleByPolicy;
  }

  get promptText(): string | null {
    return this.prompt.classList.contains('show') ? this.promptPlainText : null;
  }

  get walletText(): string {
    return [...this.amounts].map(([t, n]) => `${CURRENCY_SHORT[t]} ${n}`).join('   ');
  }

  get noticeText(): string {
    return this.noticeTimer > 0 ? this.notice.textContent ?? '' : '';
  }

  update(dt: number): void {
    if (this.noticeTimer <= 0) return;
    this.noticeTimer -= dt;
    if (this.noticeTimer <= 0) this.notice.style.opacity = '0';
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.root.remove();
  }

  /** "[E] 문장" 형태의 프롬프트를 키캡과 문장으로 나눠 표시한다. */
  private setPrompt(text: string, blocked: boolean): void {
    const match = /^\[([^\]]+)\]\s*(.*)$/.exec(text);
    this.promptKey.textContent = match ? match[1] : blocked ? '!' : 'E';
    this.promptLabel.textContent = match ? match[2] : text;
  }

  private applyPolicy(state: GameState): void {
    this.visibleByPolicy = GAME_STATE_POLICIES[state].view === 'HumanFPS';
    this.root.style.display = this.visibleByPolicy ? '' : 'none';
  }

  private renderWallet(): void {
    for (const [type, n] of this.amounts) {
      const el = this.walletValue.get(type);
      if (el) el.textContent = String(n);
    }
  }
}
