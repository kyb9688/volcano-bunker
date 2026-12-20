/**
 * 벙커 인간 1인칭 조준점 + 다이제틱 라벨 (팝업 창 아님: 화면 중앙 조준점 바로 아래 한 줄).
 * EventBus만 구독한다: GameStateChanged(시점 정책), InteractionFocusChanged, CarrySlotChanged, BunkerNotice,
 * BunkerInventoryChanged(Step 6 완성 재화 보유량 한 줄 — 좌측 하단, 조준점을 가리지 않는다).
 * 정책 view가 'HumanFPS'일 때만 보인다 → 드론 FPV HUD(조준 레티클·열기 셰이더)와 절대 겹치지 않는다.
 */
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../Core/Events/Signal.ts';
import { GAME_STATE_POLICIES } from '../../Core/StateMachine/GameState.ts';
import type { GameState } from '../../Core/StateMachine/GameState.ts';
import { ProcessedCurrencyType } from '../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const WARN = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;
const NOTICE_SEC = 2.6;
const CURRENCY_SHORT: Readonly<Record<ProcessedCurrencyType, string>> = {
  [ProcessedCurrencyType.RebuildAlloy]: '합금',
  [ProcessedCurrencyType.ThermalCell]: '열전지',
  [ProcessedCurrencyType.CoolantCartridge]: '냉각제',
};

export class BunkerHud {
  readonly root: HTMLDivElement;
  private readonly dot: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private readonly notice: HTMLDivElement;
  private readonly carry: HTMLDivElement;
  private readonly wallet: HTMLDivElement;
  private readonly amounts = new Map<ProcessedCurrencyType, number>();
  private readonly unsubscribers: Unsubscribe[] = [];
  private noticeTimer = 0;
  private visibleByPolicy = false;

  constructor(parent: HTMLElement, bus: GameEventBus, initialState: GameState, initialCurrency?: Readonly<Record<ProcessedCurrencyType, number>>) {
    this.root = document.createElement('div');
    this.root.className = 'bunker-hud';
    Object.assign(this.root.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '6', font: '600 14px/1.4 Consolas, "D2Coding", "Malgun Gothic", monospace' } satisfies Partial<CSSStyleDeclaration>);
    this.dot = this.el(`position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:${WHITE};box-shadow:0 0 0 1px rgba(0,0,0,0.55);opacity:0.85`);
    this.prompt = this.el(`position:absolute;left:50%;top:calc(50% + 22px);transform:translateX(-50%);padding:3px 10px;white-space:nowrap;color:${WHITE};background:rgba(16,18,21,0.55);border-left:3px solid ${CYAN};letter-spacing:0.04em;display:none`);
    this.notice = this.el(`position:absolute;left:50%;top:calc(50% + 56px);transform:translateX(-50%);white-space:nowrap;font-size:13px;color:${WARN};text-shadow:0 1px 2px #000;opacity:0;transition:opacity 0.2s`);
    this.carry = this.el(`position:absolute;right:28px;bottom:26px;padding:6px 12px;color:${WHITE};background:rgba(16,18,21,0.5);border:1px solid rgba(240,248,255,0.25);font-size:13px;display:none`);
    this.wallet = this.el(`position:absolute;left:28px;bottom:26px;padding:5px 12px;color:${WHITE};background:rgba(16,18,21,0.45);border-left:3px solid ${CYAN};font-size:12px;letter-spacing:0.05em`);
    for (const type of Object.keys(CURRENCY_SHORT) as ProcessedCurrencyType[]) this.amounts.set(type, initialCurrency?.[type] ?? 0);
    this.renderWallet();
    this.root.append(this.dot, this.prompt, this.notice, this.carry, this.wallet);
    parent.appendChild(this.root);

    this.applyPolicy(initialState);
    this.unsubscribers.push(
      bus.subscribe('GameStateChanged', (e) => this.applyPolicy(e.current)),
      bus.subscribe('InteractionFocusChanged', (e) => {
        if (!e.prompt) {
          this.prompt.style.display = 'none';
          this.dot.style.background = WHITE;
          return;
        }
        this.prompt.textContent = e.prompt;
        this.prompt.style.display = '';
        this.prompt.style.borderLeftColor = e.blocked ? WARN : CYAN;
        this.prompt.style.color = e.blocked ? '#FFD2BF' : WHITE;
        this.dot.style.background = e.blocked ? WARN : CYAN;
      }),
      bus.subscribe('CarrySlotChanged', (e) => {
        this.carry.style.display = e.label ? '' : 'none';
        this.carry.textContent = e.label ? `양손 운반: ${e.label}   [G] 내려놓기` : '';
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
    );
  }

  get isVisible(): boolean {
    return this.visibleByPolicy;
  }

  get promptText(): string | null {
    return this.prompt.style.display === 'none' ? null : this.prompt.textContent;
  }

  get walletText(): string {
    return this.wallet.textContent ?? '';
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

  private applyPolicy(state: GameState): void {
    this.visibleByPolicy = GAME_STATE_POLICIES[state].view === 'HumanFPS';
    this.root.style.display = this.visibleByPolicy ? '' : 'none';
  }

  private renderWallet(): void {
    this.wallet.textContent = [...this.amounts].map(([t, n]) => `${CURRENCY_SHORT[t]} ${n}`).join('   ');
  }

  private el(css: string): HTMLDivElement {
    const d = document.createElement('div');
    d.style.cssText = css;
    return d;
  }
}
