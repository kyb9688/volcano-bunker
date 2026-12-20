import * as THREE from 'three';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;
const AMBER = '#FF8A00';

/**
 * 2단계 엑소슈트 다이제틱 헬멧 바이저 HUD (ExosuitVisorHud).
 * 팝업 UI가 아닌 헬멧 바이저 유리 내면 투영 HUD:
 *  - 피날레 4.55s ~ 5.6s 시안 스캔라인 하강에 맞춰 위에서 아래로 4개 영역 순차 점등:
 *    1) 360도 나침반 (compass)
 *    2) 외기 온도·압력 (env)
 *    3) 방독 필터·냉각수 게이지 (suit)
 *    4) 우측 하단 유압 파일 벙커 팔 상태 (arm)
 *  - 6.4s ~ 8.5s 완료 시 상단 다이제틱 완료 배너:
 *    "STAGE 1 COMPLETE // EXOSUIT SYSTEM ONLINE — SURFACE EXPEDITION READY"
 */
export class ExosuitVisorHud {
  readonly root: HTMLDivElement | null;
  private readonly compassEl: HTMLDivElement | null = null;
  private readonly compassTapeEl: HTMLDivElement | null = null;
  private readonly envEl: HTMLDivElement | null = null;
  private readonly suitEl: HTMLDivElement | null = null;
  private readonly armEl: HTMLDivElement | null = null;
  private readonly bannerEl: HTMLDivElement | null = null;
  private readonly reticleEl: HTMLDivElement | null = null;

  private active = false;
  private bootScan = 0;
  private bannerShown = false;
  private outsideBunker = false;
  private headingDeg = 0;
  private readonly lit = new Set<string>();

  constructor(parent: HTMLElement | null) {
    if (!parent || typeof document === 'undefined') {
      this.root = null;
      return;
    }
    const root = document.createElement('div');
    root.className = 'exosuit-visor-hud';
    Object.assign(root.style, {
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '7',
      display: 'none',
      font: '700 12px/1.3 Consolas, "D2Coding", "Malgun Gothic", monospace',
      color: CYAN,
      textShadow: '0 0 8px rgba(0,229,255,0.45)',
    } satisfies Partial<CSSStyleDeclaration>);

    // 1) 상단 360° 나침반
    this.compassEl = this.el(
      `position:absolute;left:50%;top:22px;transform:translateX(-50%);width:360px;height:28px;overflow:hidden;border-bottom:1px solid rgba(0,229,255,0.45);background:linear-gradient(180deg, rgba(4,18,22,0.55), transparent);opacity:0;transition:opacity 0.25s`,
    );
    this.compassTapeEl = this.el('position:absolute;top:4px;left:50%;white-space:nowrap;letter-spacing:0.14em;font-size:12px');
    const centerTick = this.el(`position:absolute;left:50%;bottom:0;width:2px;height:8px;background:${WHITE};transform:translateX(-50%)`);
    this.compassEl.append(this.compassTapeEl, centerTick);

    // 2) 좌측 상단 외기 온도·압력
    this.envEl = this.el(
      `position:absolute;left:28px;top:24px;padding:8px 12px;background:rgba(4,18,22,0.48);border-left:3px solid ${CYAN};opacity:0;transition:opacity 0.25s`,
    );

    // 3) 우측 상단 방독 필터·냉각수 게이지
    this.suitEl = this.el(
      `position:absolute;right:28px;top:24px;padding:8px 12px;text-align:right;background:rgba(4,18,22,0.48);border-right:3px solid ${CYAN};opacity:0;transition:opacity 0.25s`,
    );
    this.suitEl.innerHTML = `<div style="color:${WHITE}">RESPIRATOR FILTER  100%</div><div style="color:${CYAN}">THERMAL COOLANT    100%</div>`;

    // 4) 우측 하단 유압 파일 벙커 팔 상태
    this.armEl = this.el(
      `position:absolute;right:28px;bottom:28px;padding:8px 14px;background:rgba(4,18,22,0.52);border-right:3px solid ${CYAN};border-top:1px solid rgba(0,229,255,0.3);opacity:0;transition:opacity 0.25s`,
    );
    this.armEl.innerHTML = `<div style="color:${WHITE};font-size:13px">HYDRAULIC PILE BUNKER ARM</div><div style="color:${CYAN};font-size:11px">PRESSURE 18.4 MPa // ONLINE</div>`;

    // 중앙 미세 바이저 조준점
    this.reticleEl = this.el(
      `position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border:1px solid rgba(0,229,255,0.65);border-radius:50%;opacity:0;transition:opacity 0.25s`,
    );

    // 완료 마일스톤 다이제틱 배너 (팝업 아님)
    this.bannerEl = this.el(
      `position:absolute;left:50%;top:64px;transform:translateX(-50%);padding:8px 22px;background:rgba(4,20,24,0.72);border:1px solid ${CYAN};box-shadow:0 0 18px rgba(0,229,255,0.28);color:${WHITE};font-size:13px;letter-spacing:0.08em;white-space:nowrap;opacity:0;transition:opacity 0.35s`,
    );
    this.bannerEl.textContent = 'STAGE 1 COMPLETE // EXOSUIT SYSTEM ONLINE — SURFACE EXPEDITION READY';

    root.append(this.compassEl, this.envEl, this.suitEl, this.armEl, this.reticleEl, this.bannerEl);
    parent.appendChild(root);
    this.root = root;
    this.renderEnv();
  }

  get isVisible(): boolean {
    return this.active;
  }

  get bootedRatio(): number {
    return this.bootScan;
  }

  get visibleElements(): readonly string[] {
    return [...this.lit];
  }

  get bannerVisible(): boolean {
    return this.bannerShown;
  }

  get bannerText(): string {
    return 'STAGE 1 COMPLETE // EXOSUIT SYSTEM ONLINE — SURFACE EXPEDITION READY';
  }

  get compassHeadingDeg(): number {
    return this.headingDeg;
  }

  get environmentMode(): 'BUNKER' | 'SURFACE' {
    return this.outsideBunker ? 'SURFACE' : 'BUNKER';
  }

  setActive(active: boolean): void {
    this.active = active;
    if (this.root) this.root.style.display = active ? '' : 'none';
  }

  setBootScanProgress(p: number): void {
    this.bootScan = Math.max(0, Math.min(1, p));
    this.syncVisibility('compass', this.compassEl, this.bootScan >= 0.1);
    this.syncVisibility('env', this.envEl, this.bootScan >= 0.28);
    this.syncVisibility('suit', this.suitEl, this.bootScan >= 0.35);
    this.syncVisibility('reticle', this.reticleEl, this.bootScan >= 0.5);
    this.syncVisibility('arm', this.armEl, this.bootScan >= 0.72);
  }

  showCompletionBanner(visible: boolean): void {
    this.bannerShown = visible;
    if (this.bannerEl) this.bannerEl.style.opacity = visible ? '1' : '0';
  }

  update(yawRad: number, insideBunker: boolean): void {
    // 0° = 북(-Z), 90° = 동(+X), 180° = 남(+Z), 270° = 서(-X)
    const deg = THREE.MathUtils.euclideanModulo(-THREE.MathUtils.radToDeg(yawRad), 360);
    this.headingDeg = Math.round(deg);
    if (this.compassTapeEl) {
      const cardinals: Array<[number, string]> = [
        [0, 'N'],
        [45, 'NE'],
        [90, 'E'],
        [135, 'SE'],
        [180, 'S'],
        [225, 'SW'],
        [270, 'W'],
        [315, 'NW'],
      ];
      const marks = cardinals
        .map(([ang, label]) => {
          const diff = THREE.MathUtils.euclideanModulo(ang - deg + 540, 360) - 180;
          if (Math.abs(diff) > 75) return '';
          const px = diff * 2.4;
          return `<span style="position:absolute;left:${px.toFixed(1)}px;transform:translateX(-50%);color:${label === 'N' || label === 'W' ? WHITE : CYAN}">${label}</span>`;
        })
        .join('');
      this.compassTapeEl.innerHTML = `${marks}<span style="position:relative;top:12px;font-size:10px;color:${WHITE}">${String(this.headingDeg).padStart(3, '0')}°</span>`;
    }
    const nextOutside = !insideBunker;
    if (nextOutside !== this.outsideBunker) {
      this.outsideBunker = nextOutside;
      this.renderEnv();
    }
  }

  dispose(): void {
    this.root?.remove();
  }

  private syncVisibility(key: string, el: HTMLDivElement | null, on: boolean): void {
    if (on) this.lit.add(key);
    else this.lit.delete(key);
    if (el) el.style.opacity = on ? '1' : '0';
  }

  private renderEnv(): void {
    if (!this.envEl) return;
    if (this.outsideBunker) {
      this.envEl.innerHTML = `<div style="color:${AMBER}">EXT // 142°C · VOLCANIC ASH</div><div style="color:${WHITE};font-size:11px">PRESSURE 104.8 kPa · SURFACE</div>`;
    } else {
      this.envEl.innerHTML = `<div style="color:${CYAN}">INT // 26°C · 101.3 kPa</div><div style="color:${WHITE};font-size:11px">BUNKER ATMOSPHERE NOMINAL</div>`;
    }
  }

  private el(css: string): HTMLDivElement {
    const d = document.createElement('div');
    d.style.cssText = css;
    return d;
  }
}
