import type { GameEventBus } from '../../../Core/Events/EventBus.ts';
import type { SortieReturnEvent } from '../../../Core/Events/GameEvents.ts';
import type { Unsubscribe } from '../../../Core/Events/Signal.ts';
import { loadChiselHarvestConfig } from '../../../Data/Configs/ChiselHarvestConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = '#F4F6F8';
const PANEL_BG = 'rgba(14,17,22,0.86)';
const FONT = '700 14px/1.45 "Pretendard", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif';
const SHADOW = '0 1px 2px rgba(0,0,0,0.95), 0 0 4px rgba(0,0,0,0.8)';

/** 도구 티어 → 필요한 해머 출력 레벨 (tierEvolution 해금 레벨). */
export function requiredHammerLevel(requiredTier: number): number {
  const te = loadChiselHarvestConfig().tierEvolution;
  return requiredTier >= 3 ? te.tier3UnlockPowerLevel : requiredTier >= 2 ? te.tier2UnlockPowerLevel : 1;
}

/** 원자재 HUD 약칭. */
const MATERIAL_LABELS: Readonly<Record<string, string>> = {
  VolcanicSlag: '화산 슬래그',
  CharredScrap: '탄화 고철',
  RawObsidian: '흑요석 원석',
  MagmaCrystal: '마그마 결정',
  SulfurDust: '유황 분말',
  PetrifiedPart: '석화 파츠',
};

export const PART_LABELS: Readonly<Record<string, string>> = {
  Legs: '유압 다리 구동계',
  ChestArmor: '방열 흉부 장갑',
  OxygenBackpack: '산소·냉각 백팩',
  HelmetVisor: '강화 바이저 헬멧',
  PileBunkerArm: '유압 파일 벙커 팔',
};

/**
 * Step 4 외부 탐사 HUD 층 (FpvHud.root 안에 붙어 같은 가시성을 따른다).
 * EventBus만 구독한다: 구역 이름·티어 부족 경고·스캔 결과·제염/신호 두절/복구 리포트.
 * 대규모 개편: 열 부하·냉각제는 FpvHud 배터리·적재 패널로 옮겼고, 모든 문구는 짙은 고대비 패널 + 굵은 한글 글꼴.
 */
export class ExteriorHudLayer {
  readonly root: HTMLDivElement;

  private readonly unsubscribers: Unsubscribe[] = [];
  private readonly zone: HTMLDivElement;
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
    Object.assign(this.root.style, { position: 'absolute', inset: '0', pointerEvents: 'none', font: FONT, color: WHITE, textShadow: SHADOW } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(this.root);

    const panel = { background: PANEL_BG, borderRadius: '6px', borderStyle: 'solid', borderWidth: '2px' } satisfies Partial<CSSStyleDeclaration>;
    this.zone = this.div({ ...panel, borderColor: 'rgba(244,246,248,0.2)', position: 'absolute', top: '94px', left: '50%', transform: 'translateX(-50%)', fontSize: '13px', padding: '3px 12px', whiteSpace: 'nowrap' });
    this.center = this.div({ ...panel, position: 'absolute', top: '58%', left: '50%', transform: 'translateX(-50%)', padding: '6px 16px', fontSize: '17px', fontWeight: '800', borderColor: HEAT, color: '#FFB27A', opacity: '0', transition: 'opacity 0.15s', whiteSpace: 'nowrap' });
    this.toast = this.div({ ...panel, borderColor: 'rgba(0,229,255,0.6)', position: 'absolute', top: '132px', left: '50%', transform: 'translateX(-50%)', fontSize: '13px', padding: '3px 12px', color: CYAN, opacity: '0', transition: 'opacity 0.25s', whiteSpace: 'nowrap' });
    this.banner = this.div({ ...panel, borderColor: 'rgba(244,246,248,0.25)', position: 'absolute', top: '40%', left: '50%', transform: 'translate(-50%, -50%)', fontSize: '26px', fontWeight: '800', letterSpacing: '0.18em', textAlign: 'center', padding: '12px 28px', display: 'none' });
    this.report = this.div({ ...panel, position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', minWidth: '420px', padding: '18px 24px', borderColor: CYAN, display: 'none', whiteSpace: 'pre', fontSize: '15px', lineHeight: '1.7' });

    this.unsubscribers.push(
      bus.subscribe('ZoneHeatChanged', (e) => {
        this.zone.textContent = `${e.zoneId.replace('ZONE_', 'ZONE ')} · ${e.displayName ?? ''}`;
        this.zone.style.color = e.heatMultiplier >= 2 ? '#FF6A3D' : e.heatMultiplier > 1 ? '#FFB27A' : WHITE;
      }),
      bus.subscribe('StrikeBlocked', (e) => this.flashCenter(`곡괭이 출력 Lv.${requiredHammerLevel(e.requiredTier)} 필요`, 1.2)),
      bus.subscribe('CoolantUsed', (e) => this.flashToast(`냉각제 주입 · 배터리 +${e.restoredGauge.toFixed(0)} · 남은 카트리지 ${e.cartridgesLeft}`)),
      bus.subscribe('ScannerPulse', (e) => this.flashToast(e.partHint ?? `스캔 ${e.radiusMeters.toFixed(0)}m · 금속 반응 없음`)),
      bus.subscribe('SubsurfacePartDiscovered', () => this.flashToast('지면 아래에서 미확인 기계 파츠 발견!')),
      bus.subscribe('GaugeWarningEntered', () => this.flashCenter('배터리 부족 · 귀환 권장', 1.6)),
      bus.subscribe('SortieReturn', (e) => this.onReturn(e)),
      bus.subscribe('GameStateChanged', (e) => {
        if (e.current === 'DRONE_SORTIE_FPV') {
          this.banner.style.display = 'none';
          this.report.style.display = 'none';
        }
      }),
    );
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
