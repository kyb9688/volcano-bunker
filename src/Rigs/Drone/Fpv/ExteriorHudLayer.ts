import type { GameEventBus } from '../../../Core/Events/EventBus.ts';
import type { SortieReturnEvent } from '../../../Core/Events/GameEvents.ts';
import type { Unsubscribe } from '../../../Core/Events/Signal.ts';
import { ProcessedCurrencyType } from '../../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;

/** 원자재 HUD 약칭. */
const MATERIAL_LABELS: Readonly<Record<string, string>> = {
  VolcanicSlag: '화산 슬래그',
  CharredScrap: '탄화 고철',
  RawObsidian: '흑요석 원석',
  MagmaCrystal: '마그마 결정',
  SulfurDust: '유황 분말',
  PetrifiedPart: '석화 파츠',
};

const PART_LABELS: Readonly<Record<string, string>> = {
  Legs: '유압 다리 구동계',
  ChestArmor: '방열 흉부 장갑',
  OxygenBackpack: '산소·냉각 백팩',
  HelmetVisor: '강화 바이저 헬멧',
  PileBunkerArm: '유압 파일 벙커 팔',
};

/**
 * Step 4 외부 탐사 HUD 층 (FpvHud.root 안에 붙어 같은 가시성을 따른다).
 * EventBus만 구독한다: 구역 이름·열 부하·냉각제 수·티어 부족 경고·스캔 결과·제염/신호 두절/복구 리포트.
 */
export class ExteriorHudLayer {
  readonly root: HTMLDivElement;

  private readonly unsubscribers: Unsubscribe[] = [];
  private readonly zone: HTMLDivElement;
  private readonly heat: HTMLDivElement;
  private readonly heatFill: HTMLDivElement;
  private readonly coolant: HTMLDivElement;
  private readonly center: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private readonly banner: HTMLDivElement;
  private readonly report: HTMLDivElement;
  private centerTimer = 0;
  private toastTimer = 0;
  private lastCenterText = '';
  private lastReportText = '';

  constructor(parent: HTMLElement, bus: GameEventBus) {
    this.root = document.createElement('div');
    this.root.className = 'fpv-exterior';
    Object.assign(this.root.style, { position: 'absolute', inset: '0', pointerEvents: 'none', font: '600 13px/1.4 Consolas, "D2Coding", monospace', color: WHITE } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(this.root);

    this.zone = this.div({ position: 'absolute', top: '74px', left: '50%', transform: 'translateX(-50%)', letterSpacing: '0.14em', fontSize: '12px', opacity: '0.85', textShadow: '0 0 6px rgba(0,0,0,0.6)' });
    this.heat = this.div({ position: 'absolute', left: '26px', bottom: '222px', width: '148px', fontSize: '11px', letterSpacing: '0.08em' });
    this.heat.textContent = 'HEAT LOAD';
    const track = this.div({ marginTop: '3px', height: '5px', background: 'rgba(43,47,54,0.7)', border: `1px solid ${HEAT}55` }, this.heat);
    this.heatFill = this.div({ height: '100%', width: '0%', background: HEAT, transition: 'width 0.12s linear' }, track);
    this.coolant = this.div({ position: 'absolute', left: '26px', bottom: '200px', fontSize: '11px', letterSpacing: '0.08em', color: CYAN });
    this.center = this.div({ position: 'absolute', top: '58%', left: '50%', transform: 'translateX(-50%)', padding: '4px 12px', fontSize: '15px', letterSpacing: '0.1em', border: `1px solid ${HEAT}`, background: 'rgba(43,20,12,0.55)', color: HEAT, opacity: '0', transition: 'opacity 0.15s' });
    this.toast = this.div({ position: 'absolute', top: '112px', left: '50%', transform: 'translateX(-50%)', fontSize: '12px', letterSpacing: '0.12em', color: CYAN, opacity: '0', transition: 'opacity 0.25s' });
    this.banner = this.div({ position: 'absolute', top: '40%', left: '50%', transform: 'translate(-50%, -50%)', fontSize: '24px', letterSpacing: '0.3em', textAlign: 'center', display: 'none' });
    this.report = this.div({ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', minWidth: '420px', padding: '18px 24px', border: `1px solid ${CYAN}`, background: 'rgba(8,14,18,0.82)', display: 'none', whiteSpace: 'pre', fontSize: '13px', lineHeight: '1.7' });

    this.unsubscribers.push(
      bus.subscribe('ZoneHeatChanged', (e) => {
        this.zone.textContent = `${e.zoneId.replace('ZONE_', 'ZONE ')} · ${e.displayName ?? ''} · HEAT ×${e.heatMultiplier.toFixed(1)}`;
        this.zone.style.color = e.heatMultiplier >= 2 ? HEAT : e.heatMultiplier > 1 ? '#FFB27A' : WHITE;
      }),
      bus.subscribe('GaugeState', (e) => {
        const ratio = Math.max(0, Math.min(1, e.heatLoadRatio ?? 0));
        this.heatFill.style.width = `${(ratio * 100).toFixed(1)}%`;
      }),
      bus.subscribe('BunkerInventoryChanged', (e) => {
        if (e.currency === ProcessedCurrencyType.CoolantCartridge) this.setCoolant(e.newAmount);
      }),
      bus.subscribe('StrikeBlocked', (e) => this.flashCenter(`상위 치즐 출력 필요 · TIER ${e.requiredTier} REQUIRED`, 1.2)),
      bus.subscribe('CoolantUsed', (e) => this.flashToast(`COOLANT INJECTED · +${e.restoredGauge.toFixed(0)} · 남은 카트리지 ${e.cartridgesLeft}`)),
      bus.subscribe('ScannerPulse', (e) => this.flashToast(`SCAN ${e.radiusMeters.toFixed(0)}m · SIGNAL ${e.signalCount}`)),
      bus.subscribe('GaugeWarningEntered', () => this.flashCenter('LOW POWER · 귀환 권장', 1.6)),
      bus.subscribe('SortieReturn', (e) => this.onReturn(e)),
      bus.subscribe('GameStateChanged', (e) => {
        if (e.current === 'DRONE_SORTIE_FPV') {
          this.banner.style.display = 'none';
          this.report.style.display = 'none';
        }
      }),
    );
    this.setCoolant(0);
  }

  /** 디버그·검증: 지금 화면 가운데 경고 문구. */
  get centerText(): string {
    return this.center.style.opacity === '1' ? this.lastCenterText : '';
  }

  get reportText(): string {
    return this.report.style.display === 'none' ? '' : this.lastReportText;
  }

  get bannerText(): string {
    return this.banner.style.display === 'none' ? '' : this.banner.textContent ?? '';
  }

  /** 매 프레임 (실제 dt): 잠깐 뜨는 문구의 남은 시간. */
  update(dt: number): void {
    if (this.centerTimer > 0) {
      this.centerTimer -= dt;
      if (this.centerTimer <= 0) this.center.style.opacity = '0';
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.style.opacity = '0';
    }
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.root.remove();
  }

  private setCoolant(n: number): void {
    this.coolant.textContent = `COOLANT ×${n}  [C]`;
    this.coolant.style.opacity = n > 0 ? '1' : '0.45';
  }

  private flashCenter(text: string, seconds: number): void {
    this.lastCenterText = text;
    this.center.textContent = text;
    this.center.style.opacity = '1';
    this.centerTimer = seconds;
  }

  private flashToast(text: string): void {
    this.toast.textContent = text;
    this.toast.style.opacity = '1';
    this.toastTimer = 2.2;
  }

  private onReturn(e: SortieReturnEvent): void {
    if (e.phase === 'started') {
      this.banner.style.display = '';
      this.banner.style.color = e.kind === 'normal' ? CYAN : HEAT;
      this.banner.textContent = e.kind === 'normal' ? 'DECONTAMINATION\n제염 중' : 'SIGNAL LOST\n신호 두절 · 강제 회수';
      this.banner.style.whiteSpace = 'pre';
      return;
    }
    if (e.phase === 'resolved') {
      const lines: string[] = [];
      const delivered = Object.entries(e.delivered ?? {}).filter(([, n]) => (n ?? 0) > 0);
      const lost = Object.entries(e.lost ?? {}).filter(([, n]) => (n ?? 0) > 0);
      if (e.kind === 'emergency') {
        this.banner.style.display = 'none';
        lines.push('BUNKER LINK RESTORED · 긴급 회수 리포트', '');
        lines.push('회수 (RECOVERED)');
        if (delivered.length === 0) lines.push('  없음');
        for (const [m, n] of delivered) lines.push(`  ${MATERIAL_LABELS[m] ?? m}  ${n}`);
        lines.push('손실 (LOST · 35%)');
        if (lost.length === 0) lines.push('  없음');
        for (const [m, n] of lost) lines.push(`  ${MATERIAL_LABELS[m] ?? m}  −${n}`);
        for (const p of e.partsRespawned ?? []) lines.push('', `PART SIGNAL RE-DETECTED · ${PART_LABELS[p] ?? p}`, '  원래 매장 좌표에서 신호 재감지 — 재발굴 가능');
        this.report.style.borderColor = HEAT;
      } else {
        lines.push('DECON COMPLETE · 회수함 이송 100%', '');
        if (delivered.length === 0) lines.push('  원자재 없음');
        for (const [m, n] of delivered) lines.push(`  ${MATERIAL_LABELS[m] ?? m}  ${n}`);
        for (const p of e.partsDelivered ?? []) lines.push(`  파츠 · ${PART_LABELS[p] ?? p}`);
        this.report.style.borderColor = CYAN;
      }
      this.lastReportText = lines.join('\n');
      this.report.textContent = this.lastReportText;
      this.report.style.display = '';
      return;
    }
    // completed: 벙커 화면으로 넘어가면 HUD 자체가 숨겨진다
    this.banner.style.display = 'none';
  }

  private div(style: Partial<CSSStyleDeclaration>, parent: HTMLElement = this.root): HTMLDivElement {
    const el = document.createElement('div');
    Object.assign(el.style, style);
    parent.appendChild(el);
    return el;
  }
}
