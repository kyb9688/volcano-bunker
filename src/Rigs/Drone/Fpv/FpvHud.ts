import * as THREE from 'three';
import type { Vec3Like } from '../../../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../../Core/Events/Signal.ts';
import { GAME_STATE_POLICIES } from '../../../Core/StateMachine/GameState.ts';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { ProcessedCurrencyType } from '../../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { cardinalLabel, headingFromYaw, horizontalDistance, relativeBearing } from './CompassMath.ts';
import { gaugeVisualState, heatBadge } from './FpvEffectState.ts';

export interface FpvHudFrame {
  readonly camera: THREE.PerspectiveCamera;
  /** 드론(눈) 수평 위치. */
  readonly eyePosition: Vec3Like;
  /** 드론 지면 접점 높이. */
  readonly groundY: number;
  readonly yawRad: number;
  readonly timeSec: number;
}

/** 나침반 상태 (검증·디버그 조회용). */
export interface CompassReadout {
  readonly headingDeg: number;
  readonly bunkerRelativeDeg: number;
  readonly bunkerDistanceM: number;
  readonly bunkerOnStrip: boolean;
  readonly markerX: number;
}

/** 반응형 크로스헤어 상태 (검증·디버그 조회용). */
export interface CrosshairReadout {
  readonly locked: boolean;
  readonly color: string;
  readonly gapPx: number;
  readonly hitmarkers: number;
}

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const WHITE = '#F4F6F8';
const LOCK_ORANGE = '#FF8A00';
const ALERT_RED = '#FF3B1F';
const PANEL_BG = 'rgba(14,17,22,0.86)';
const INDUSTRIAL = VolcanicPaletteTokens.IndustrialYellow.hex.min;

const COMPASS_WIDTH = 560;
const COMPASS_TICK_STEP_DEG = 5;
const CROSS_GAP_IDLE = 7;
const CROSS_GAP_LOCKED = 3.5;
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 대규모 개편 FPV HUD. 원격 드론 카메라 피드 위 계기 레이어 (다이제틱 색감 + 고대비 가독성).
 * - 거리 숫자·눈금(2.2m/1.5m) 삭제 → 반응형 크로스헤어 (대기 흰 점·얇은 십자 / 조준 시 주황(파츠 청록)으로 좁혀짐 / 타격 시 히트마커 킥).
 * - 좌하단 배터리·열기 패널: 22px 이상 막대 + 큰 %, 구역 열기 배지(안전·고열·위험), 20% 이하 테두리·막대 #FF3B1F 깜빡임.
 * - 우하단 적재 패널: 7 / 12 막대, 냉각제 [C] x2, 만재 시 "적재 완료 - 귀환" 주황 배지.
 * - 상단 중앙 나침반: 청록 벙커 마커 "벙커 42m".
 * 모든 값은 EventBus(GaugeState·CargoUpdated·ZoneHeatChanged·BunkerInventoryChanged·StrikeTargetChanged·HammerImpact)만 구독해 갱신한다.
 */
export class FpvHud {
  readonly root: HTMLDivElement;

  private readonly config: DroneRigConfig;
  private readonly bunker: Vec3Like;
  private readonly unsubscribers: Unsubscribe[] = [];
  private readonly el: ReturnType<FpvHud['buildDom']>;
  private readonly tickPool: SVGLineElement[] = [];
  private readonly labelPool: SVGTextElement[] = [];
  private gaugeCurrent = 1;
  private gaugeMax = 1;
  private heatLoad = 0;
  private depleted = false;
  private cargoLoad = 0;
  private cargoMax = 1;
  private coolant = 0;
  private targetNodeId: string | null = null;
  private crosshairColor = WHITE;
  private hitmarkers = 0;
  private compass: CompassReadout = { headingDeg: 0, bunkerRelativeDeg: 0, bunkerDistanceM: 0, bunkerOnStrip: true, markerX: 0 };

  constructor(container: HTMLElement, bus: GameEventBus, config: DroneRigConfig, bunkerHatchPosition: Vec3Like) {
    this.config = config;
    this.bunker = { ...bunkerHatchPosition };
    injectStyles();
    this.root = document.createElement('div');
    this.root.className = 'fpv-hud';
    this.root.style.display = 'none';
    this.el = this.buildDom();
    container.appendChild(this.root);

    this.unsubscribers.push(
      bus.subscribe('GaugeState', (e) => {
        this.gaugeCurrent = e.current;
        this.gaugeMax = e.max;
        this.depleted = e.isDepleted;
        this.heatLoad = e.heatLoadRatio ?? this.heatLoad;
        this.renderGauge();
      }),
      bus.subscribe('CargoUpdated', (e) => {
        this.cargoLoad = e.currentLoad;
        this.cargoMax = e.maxCapacity;
        this.renderCargo();
      }),
      bus.subscribe('BunkerInventoryChanged', (e) => {
        if (e.currency !== ProcessedCurrencyType.CoolantCartridge) return;
        this.coolant = e.newAmount;
        this.renderCargo();
      }),
      bus.subscribe('ZoneHeatChanged', (e) => {
        const badge = heatBadge(e.heatMultiplier);
        this.el.heatBadge.textContent = badge.text;
        this.el.heatBadge.dataset.level = badge.level;
      }),
      // 조준 대상이 잡히면 크로스헤어가 주황(파츠는 청록)으로 바뀌며 안쪽으로 좁혀진다 (락온)
      bus.subscribe('StrikeTargetChanged', (e) => {
        this.targetNodeId = e.nodeId;
        const locked = e.nodeId !== null;
        this.crosshairColor = !locked ? WHITE : e.kind === 'part' ? CYAN : LOCK_ORANGE;
        this.root.classList.toggle('is-target-locked', locked);
        this.root.style.setProperty('--xh-color', this.crosshairColor);
        this.root.style.setProperty('--xh-gap', `${locked ? CROSS_GAP_LOCKED : CROSS_GAP_IDLE}px`);
      }),
      // 타격 판정 순간: 히트마커가 바깥으로 튕긴다 (파괴는 더 크게, 튕김은 빨강)
      bus.subscribe('HammerImpact', (e) => {
        if (e.outcome === 'whiff') return;
        this.hitmarkers++;
        const el = this.el.hitmarker;
        el.dataset.kind = e.outcome;
        el.classList.remove('kick');
        void el.offsetWidth;
        el.classList.add('kick');
      }),
      // 적재함이 가득 찬 채 원석을 놓치면 적재 패널이 주황으로 깜빡인다
      bus.subscribe('CargoFull', () => {
        this.root.classList.remove('is-cargo-alert');
        void this.root.offsetWidth;
        this.root.classList.add('is-cargo-alert');
      }),
      bus.subscribe('GameStateChanged', (e) => {
        const view = GAME_STATE_POLICIES[e.current].view;
        this.setVisible(view === 'DroneFPV');
      }),
    );
    this.root.style.setProperty('--xh-color', WHITE);
    this.root.style.setProperty('--xh-gap', `${CROSS_GAP_IDLE}px`);
    this.renderGauge();
    this.renderCargo();
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? '' : 'none';
  }

  get isVisible(): boolean {
    return this.root.style.display !== 'none';
  }

  /** 현재 크로스헤어가 잡은 대상 ID (없으면 null). */
  get reticleTarget(): string | null {
    return this.targetNodeId;
  }

  get compassReadout(): CompassReadout {
    return this.compass;
  }

  get crosshairReadout(): CrosshairReadout {
    const locked = this.targetNodeId !== null;
    return { locked, color: this.crosshairColor, gapPx: locked ? CROSS_GAP_LOCKED : CROSS_GAP_IDLE, hitmarkers: this.hitmarkers };
  }

  update(frame: FpvHudFrame): void {
    if (!this.isVisible) return;
    this.updateCompass(frame);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.root.remove();
  }

  // ───────────── 배터리·적재 (이벤트 구동) ─────────────

  private renderGauge(): void {
    const state = gaugeVisualState(this.gaugeCurrent, this.gaugeMax, this.config.gaugeWarningRatio);
    const pct = Math.round(state.ratio * 100);
    this.el.battFill.style.width = `${state.ratio * 100}%`;
    this.el.battValue.textContent = `${pct}%`;
    this.el.heatFill.style.width = `${Math.round(Math.max(0, Math.min(1, this.heatLoad)) * 100)}%`;
    const warning = state.isWarning || this.depleted;
    this.root.classList.toggle('is-warning', warning);
    this.el.warning.textContent = this.depleted ? '신호 두절 · 긴급 회수' : '배터리 부족 · 해치로 귀환';
  }

  private renderCargo(): void {
    const ratio = this.cargoMax > 0 ? Math.min(1, this.cargoLoad / this.cargoMax) : 0;
    const full = this.cargoMax > 0 && this.cargoLoad >= this.cargoMax;
    this.el.cargoFill.style.width = `${ratio * 100}%`;
    this.el.cargoText.textContent = `${this.cargoLoad} / ${this.cargoMax}`;
    this.el.coolant.textContent = `[C] 냉각제 x${this.coolant}`;
    this.el.coolant.classList.toggle('empty', this.coolant <= 0);
    this.root.classList.toggle('is-cargo-full', full);
  }

  // ───────────── 나침반 ─────────────

  private updateCompass(frame: FpvHudFrame): void {
    const span = this.config.fpv.compassSpanDeg;
    const heading = headingFromYaw(frame.yawRad);
    const headingDeg = THREE.MathUtils.radToDeg(heading);
    const pxPerDeg = COMPASS_WIDTH / span;
    const center = COMPASS_WIDTH / 2;

    // 방위 눈금: 시야 범위 안의 5° 간격 눈금을 풀에서 꺼내 배치
    const first = Math.ceil((headingDeg - span / 2) / COMPASS_TICK_STEP_DEG) * COMPASS_TICK_STEP_DEG;
    let tickIndex = 0;
    let labelIndex = 0;
    for (let deg = first; deg <= headingDeg + span / 2; deg += COMPASS_TICK_STEP_DEG) {
      const x = center + (deg - headingDeg) * pxPerDeg;
      const norm = ((deg % 360) + 360) % 360;
      const major = norm % 15 === 0;
      const tick = this.pooledTick(tickIndex++);
      tick.setAttribute('x1', x.toFixed(1));
      tick.setAttribute('x2', x.toFixed(1));
      tick.setAttribute('y1', major ? '24' : '29');
      tick.setAttribute('y2', '36');
      if (major) {
        const label = this.pooledLabel(labelIndex++);
        const isCardinal = norm % 45 === 0;
        label.textContent = isCardinal ? cardinalLabel(THREE.MathUtils.degToRad(norm)) : String(norm).padStart(3, '0');
        label.setAttribute('x', x.toFixed(1));
        label.setAttribute('class', isCardinal ? 'cardinal' : 'degree');
      }
    }
    for (let i = tickIndex; i < this.tickPool.length; i++) this.tickPool[i].setAttribute('visibility', 'hidden');
    for (let i = labelIndex; i < this.labelPool.length; i++) this.labelPool[i].setAttribute('visibility', 'hidden');
    this.el.headingText.textContent = `${cardinalLabel(heading)} ${String(Math.round(headingDeg) % 360).padStart(3, '0')}°`;

    // 벙커 귀환 마커: Δθ = atan2(Δx, −Δz) − heading
    const rel = relativeBearing(frame.eyePosition, this.bunker, frame.yawRad);
    const relDeg = THREE.MathUtils.radToDeg(rel);
    const distance = horizontalDistance(frame.eyePosition, this.bunker);
    const half = span / 2;
    const onStrip = Math.abs(relDeg) <= half;
    // 띠 밖이면 가장자리 안쪽(페이드 영역 밖)에 고정하고 화살표로 방향을 알린다
    const edgeInset = 40;
    const markerX = onStrip ? center + relDeg * pxPerDeg : relDeg < 0 ? edgeInset : COMPASS_WIDTH - edgeInset;
    this.el.marker.style.left = `${markerX}px`;
    this.el.marker.classList.toggle('pinned-left', !onStrip && relDeg < 0);
    this.el.marker.classList.toggle('pinned-right', !onStrip && relDeg > 0);
    this.el.markerText.textContent = `벙커 ${Math.round(distance)}m`;
    this.compass = { headingDeg: wrapDeg(headingDeg), bunkerRelativeDeg: relDeg, bunkerDistanceM: distance, bunkerOnStrip: onStrip, markerX };
  }

  private pooledTick(i: number): SVGLineElement {
    let tick = this.tickPool[i];
    if (!tick) {
      tick = document.createElementNS(SVG_NS, 'line');
      tick.setAttribute('class', 'tick');
      this.el.compassTicks.appendChild(tick);
      this.tickPool.push(tick);
    }
    tick.setAttribute('visibility', 'visible');
    return tick;
  }

  private pooledLabel(i: number): SVGTextElement {
    let label = this.labelPool[i];
    if (!label) {
      label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('y', '18');
      label.setAttribute('text-anchor', 'middle');
      this.el.compassTicks.appendChild(label);
      this.labelPool.push(label);
    }
    label.setAttribute('visibility', 'visible');
    return label;
  }

  // ───────────── DOM ─────────────

  private buildDom() {
    this.root.innerHTML = `
      <div class="fpv-link">DRN-01 <span class="rec"></span> FPV LINK <span class="bars"><i></i><i></i><i></i><i></i></span></div>

      <div class="fpv-compass">
        <svg width="${COMPASS_WIDTH}" height="40" viewBox="0 0 ${COMPASS_WIDTH} 40">
          <line class="baseline" x1="0" y1="36" x2="${COMPASS_WIDTH}" y2="36"/>
          <g class="ticks"></g>
          <path class="caret" d="M ${COMPASS_WIDTH / 2 - 7} 40 L ${COMPASS_WIDTH / 2} 32 L ${COMPASS_WIDTH / 2 + 7} 40 Z"/>
        </svg>
        <div class="heading">N 000°</div>
        <div class="bunker-marker">
          <span class="arrow left">◀</span>
          <svg class="icon" width="22" height="16" viewBox="0 0 22 16">
            <path d="M2 15 L2 8 Q11 0 20 8 L20 15 Z" fill="none" stroke-width="1.8"/>
            <rect x="8" y="9" width="6" height="6" stroke-width="1.6" fill="none"/>
            <line x1="11" y1="0.5" x2="11" y2="4" stroke-width="1.6"/>
          </svg>
          <span class="arrow right">▶</span>
          <span class="label">벙커 0m</span>
        </div>
      </div>

      <div class="fpv-crosshair">
        <i class="dot"></i>
        <i class="arm up"></i><i class="arm down"></i><i class="arm left"></i><i class="arm right"></i>
        <div class="hitmarker"><i></i><i></i><i></i><i></i></div>
      </div>

      <div class="fpv-warning">배터리 부족 · 해치로 귀환</div>

      <div class="fpv-battery hud-panel">
        <div class="row"><span class="title">배터리</span><span class="value">100%</span></div>
        <div class="bar big"><div class="fill"></div></div>
        <div class="row heat-row"><span class="title small">열 부하</span><span class="heat-badge" data-level="safe">안전 1.0x</span></div>
        <div class="bar thin"><div class="fill heat"></div></div>
      </div>

      <div class="fpv-cargo hud-panel">
        <div class="row"><span class="title">적재함</span><span class="value">0 / 0</span></div>
        <div class="bar big"><div class="fill"></div><div class="segments"></div></div>
        <div class="row"><span class="coolant">[C] 냉각제 x0</span></div>
        <div class="full">적재 완료 - 귀환</div>
      </div>
    `;
    const q = <T extends Element>(selector: string) => {
      const found = this.root.querySelector<T>(selector);
      if (!found) throw new Error(`HUD 요소 누락: ${selector}`);
      return found;
    };
    return {
      compassTicks: q<SVGGElement>('.fpv-compass .ticks'),
      headingText: q<HTMLDivElement>('.fpv-compass .heading'),
      marker: q<HTMLDivElement>('.bunker-marker'),
      markerText: q<HTMLSpanElement>('.bunker-marker .label'),
      hitmarker: q<HTMLDivElement>('.fpv-crosshair .hitmarker'),
      warning: q<HTMLDivElement>('.fpv-warning'),
      battFill: q<HTMLDivElement>('.fpv-battery .bar.big .fill'),
      battValue: q<HTMLSpanElement>('.fpv-battery .value'),
      heatFill: q<HTMLDivElement>('.fpv-battery .fill.heat'),
      heatBadge: q<HTMLSpanElement>('.fpv-battery .heat-badge'),
      cargoFill: q<HTMLDivElement>('.fpv-cargo .bar .fill'),
      cargoText: q<HTMLSpanElement>('.fpv-cargo .value'),
      coolant: q<HTMLSpanElement>('.fpv-cargo .coolant'),
    };
  }
}

function wrapDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

let stylesInjected = false;

function injectStyles(): void {
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
  .fpv-hud { position: fixed; inset: 0; pointer-events: none; z-index: 5; color: ${WHITE};
    font: 700 13px/1.25 "Pretendard", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif; letter-spacing: 0.02em;
    text-shadow: 0 1px 2px rgba(0,0,0,0.95), 0 0 4px rgba(0,0,0,0.8); }
  .fpv-hud svg { overflow: visible; }
  .fpv-hud .hud-panel { background: ${PANEL_BG}; border: 2px solid rgba(244,246,248,0.22); border-radius: 6px;
    box-shadow: 0 4px 18px rgba(0,0,0,0.45); }

  .fpv-link { position: absolute; top: 16px; left: 18px; font-size: 11px; color: ${CYAN}; opacity: 0.9;
    font-family: Consolas, "D2Coding", monospace; }
  .fpv-link .rec { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: ${ALERT_RED};
    margin: 0 4px; animation: fpv-blink 1.2s steps(2) infinite; }
  .fpv-link .bars i { display: inline-block; width: 3px; margin-left: 2px; background: ${CYAN}; vertical-align: bottom; }
  .fpv-link .bars i:nth-child(1) { height: 4px } .fpv-link .bars i:nth-child(2) { height: 6px }
  .fpv-link .bars i:nth-child(3) { height: 8px } .fpv-link .bars i:nth-child(4) { height: 10px }

  .fpv-compass { position: absolute; top: 10px; left: 50%; width: ${COMPASS_WIDTH}px; height: 78px; transform: translateX(-50%);
    background: linear-gradient(90deg, transparent, ${PANEL_BG} 12%, ${PANEL_BG} 88%, transparent); border-radius: 6px; }
  .fpv-compass > svg { -webkit-mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent);
    mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent); }
  .fpv-compass .baseline { stroke: ${WHITE}; stroke-opacity: 0.35; stroke-width: 1; }
  .fpv-compass .tick { stroke: ${WHITE}; stroke-opacity: 0.85; stroke-width: 1.5; }
  .fpv-compass text { fill: ${WHITE}; font-size: 11px; font-weight: 700; }
  .fpv-compass text.cardinal { fill: ${INDUSTRIAL}; font-size: 13px; font-weight: 800; }
  .fpv-compass .caret { fill: ${WHITE}; }
  .fpv-compass .heading { position: absolute; top: 44px; left: 50%; transform: translateX(-50%); color: ${WHITE}; font-size: 12px; }
  .bunker-marker { position: absolute; top: 2px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; color: ${CYAN}; }
  .bunker-marker .icon { stroke: ${CYAN}; filter: drop-shadow(0 0 3px rgba(0,229,255,0.9)); background: rgba(14,17,22,0.95);
    padding: 2px 3px; border-radius: 3px; border: 1px solid ${CYAN}; }
  .bunker-marker .label { margin-top: 42px; font-size: 13px; font-weight: 800; white-space: nowrap; color: ${CYAN};
    background: rgba(14,17,22,0.92); border: 1px solid rgba(0,229,255,0.6); border-radius: 4px; padding: 1px 6px; }
  .bunker-marker .arrow { display: none; position: absolute; top: 2px; font-size: 13px; }
  .bunker-marker.pinned-left .arrow.left { display: block; left: -18px; }
  .bunker-marker.pinned-right .arrow.right { display: block; right: -18px; }
  .fpv-hud.is-warning .bunker-marker { animation: fpv-blink 0.7s steps(2) infinite; }

  /* 반응형 크로스헤어: 흰 점 + 얇은 4방향 십자 (1px 어두운 외곽선), 조준 시 색이 바뀌며 안쪽으로 좁혀진다 */
  .fpv-crosshair { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
  .fpv-crosshair i { position: absolute; display: block; background: var(--xh-color); box-shadow: 0 0 0 1px rgba(0,0,0,0.85);
    transition: transform 110ms cubic-bezier(.2,1.6,.4,1), background-color 90ms linear; }
  .fpv-crosshair .dot { width: 4px; height: 4px; left: -2px; top: -2px; border-radius: 50%; }
  .fpv-crosshair .arm { width: 2px; height: 8px; left: -1px; top: -4px; }
  .fpv-crosshair .arm.left, .fpv-crosshair .arm.right { width: 8px; height: 2px; left: -4px; top: -1px; }
  .fpv-crosshair .arm.up { transform: translateY(calc(-1 * (var(--xh-gap) + 4px))); }
  .fpv-crosshair .arm.down { transform: translateY(calc(var(--xh-gap) + 4px)); }
  .fpv-crosshair .arm.left { transform: translateX(calc(-1 * (var(--xh-gap) + 4px))); }
  .fpv-crosshair .arm.right { transform: translateX(calc(var(--xh-gap) + 4px)); }
  .fpv-hud.is-target-locked .fpv-crosshair .dot { width: 5px; height: 5px; left: -2.5px; top: -2.5px; }
  .fpv-crosshair .hitmarker { position: absolute; left: 0; top: 0; opacity: 0; }
  .fpv-crosshair .hitmarker i { width: 2px; height: 9px; left: -1px; top: -4.5px; background: ${WHITE}; transition: none; }
  .fpv-crosshair .hitmarker i:nth-child(1) { transform: rotate(45deg) translateY(-11px); }
  .fpv-crosshair .hitmarker i:nth-child(2) { transform: rotate(135deg) translateY(-11px); }
  .fpv-crosshair .hitmarker i:nth-child(3) { transform: rotate(225deg) translateY(-11px); }
  .fpv-crosshair .hitmarker i:nth-child(4) { transform: rotate(315deg) translateY(-11px); }
  .fpv-crosshair .hitmarker[data-kind="shatter"] i { background: ${LOCK_ORANGE}; height: 12px; }
  .fpv-crosshair .hitmarker[data-kind="blocked"] i { background: ${ALERT_RED}; }
  @keyframes fpv-hitmarker { 0% { opacity: 1; transform: scale(0.75); } 35% { opacity: 1; transform: scale(1.35); } 100% { opacity: 0; transform: scale(1.6); } }
  .fpv-crosshair .hitmarker.kick { animation: fpv-hitmarker 260ms cubic-bezier(.15,.9,.3,1) forwards; }

  .fpv-warning { position: absolute; left: 50%; bottom: 150px; transform: translateX(-50%); display: none;
    padding: 8px 18px; color: ${WHITE}; border: 2px solid ${ALERT_RED}; background: rgba(60,10,6,0.88); font-size: 17px; font-weight: 800;
    border-radius: 6px; animation: fpv-blink 0.7s steps(2) infinite; }
  .fpv-hud.is-warning .fpv-warning { display: block; }

  .fpv-hud .row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
  .fpv-hud .title { font-size: 14px; color: rgba(244,246,248,0.82); }
  .fpv-hud .title.small { font-size: 12px; }
  .fpv-hud .bar { position: relative; background: rgba(244,246,248,0.12); border-radius: 3px; overflow: hidden; }
  .fpv-hud .bar.big { height: 24px; margin: 6px 0 8px; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.6); }
  .fpv-hud .bar.thin { height: 8px; margin-top: 5px; }
  .fpv-hud .bar .fill { height: 100%; width: 0; transition: width 120ms linear; }

  .fpv-battery { position: absolute; left: 22px; bottom: 22px; width: 260px; padding: 10px 14px 12px; }
  .fpv-battery .value { font-size: 30px; font-weight: 800; line-height: 1; }
  .fpv-battery .bar.big .fill { background: linear-gradient(90deg, #00B8CC, ${CYAN}); }
  .fpv-battery .fill.heat { background: linear-gradient(90deg, #FF9B54, #FF4D1A); }
  .fpv-battery .heat-badge { font-size: 13px; font-weight: 800; padding: 2px 8px; border-radius: 4px; text-shadow: none; }
  .fpv-battery .heat-badge[data-level="safe"] { background: #2E7D4F; color: #FFFFFF; }
  .fpv-battery .heat-badge[data-level="hot"] { background: #FF8A00; color: #1A0E04; }
  .fpv-battery .heat-badge[data-level="danger"] { background: ${ALERT_RED}; color: #FFFFFF; }
  @keyframes fpv-alert-border { 50% { border-color: ${ALERT_RED}; box-shadow: 0 0 18px rgba(255,59,31,0.8); } }
  .fpv-hud.is-warning .fpv-battery { border-color: rgba(255,59,31,0.5); animation: fpv-alert-border 0.7s steps(2) infinite; }
  .fpv-hud.is-warning .fpv-battery .bar.big .fill { background: ${ALERT_RED}; animation: fpv-blink 0.7s steps(2) infinite; }
  .fpv-hud.is-warning .fpv-battery .value { color: ${ALERT_RED}; }

  .fpv-cargo { position: absolute; right: 22px; bottom: 22px; width: 260px; padding: 10px 14px 12px; }
  .fpv-cargo .value { font-size: 26px; font-weight: 800; line-height: 1; }
  .fpv-cargo .bar .fill { background: linear-gradient(90deg, #C99A04, ${INDUSTRIAL}); transition: width 160ms ease-out; }
  .fpv-cargo .bar .segments { position: absolute; inset: 0;
    background: repeating-linear-gradient(90deg, transparent 0 19px, rgba(14,17,22,0.95) 19px 21px); }
  .fpv-cargo .coolant { font-size: 14px; color: ${CYAN}; }
  .fpv-cargo .coolant.empty { color: rgba(244,246,248,0.5); }
  .fpv-cargo .full { display: none; margin-top: 8px; color: #1A0E04; background: #FF8A00; text-align: center;
    font-size: 15px; font-weight: 800; text-shadow: none; padding: 4px 0; border-radius: 4px; animation: fpv-blink 1s steps(2) infinite; }
  .fpv-hud.is-cargo-full .fpv-cargo { border-color: #FF8A00; box-shadow: 0 0 16px rgba(255,138,0,0.5); }
  .fpv-hud.is-cargo-full .fpv-cargo .full { display: block; }
  @keyframes fpv-cargo-alert { 0%, 100% { box-shadow: 0 0 0 rgba(255,77,26,0); } 20%, 60% { box-shadow: 0 0 18px rgba(255,77,26,0.95); border-color: #FF4D1A; } }
  .fpv-hud.is-cargo-alert .fpv-cargo { animation: fpv-cargo-alert 0.9s ease-out; }

  @keyframes fpv-blink { 50% { opacity: 0.35; } }
  `;
  document.head.appendChild(style);
}
