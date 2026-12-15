import * as THREE from 'three';
import type { Vec3Like } from '../../../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../../Core/Events/Signal.ts';
import { GAME_STATE_POLICIES } from '../../../Core/StateMachine/GameState.ts';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { cardinalLabel, headingFromYaw, horizontalDistance, relativeBearing } from './CompassMath.ts';
import { gaugeVisualState } from './FpvEffectState.ts';

export interface FpvHudFrame {
  readonly camera: THREE.PerspectiveCamera;
  /** 드론(눈) 수평 위치. */
  readonly eyePosition: Vec3Like;
  /** 드론 지면 접점 높이 (거리 보조선 투사 기준). */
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

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;
const SLATE = VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min;

const COMPASS_WIDTH = 560;
const COMPASS_TICK_STEP_DEG = 5;
const BATTERY_ARC = { cx: 74, cy: 74, r: 56, startDeg: 135, sweepDeg: 270 } as const;
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * 다이제틱 FPV HUD. 원격 드론 카메라 피드 위에 겹친 계기 레이어.
 * 게이지·적재는 EventBus(GaugeState, CargoUpdated)만 구독해 갱신하고 게임 로직을 호출하지 않는다.
 * 나침반·거리 보조선은 매 프레임 카메라 자세로 다시 계산한다.
 */
export class FpvHud {
  readonly root: HTMLDivElement;

  private readonly config: DroneRigConfig;
  private readonly bunker: Vec3Like;
  private readonly unsubscribers: Unsubscribe[] = [];
  private readonly el: ReturnType<FpvHud['buildDom']>;
  private readonly tickPool: SVGLineElement[] = [];
  private readonly labelPool: SVGTextElement[] = [];
  private readonly projected = new THREE.Vector3();
  private gaugeCurrent = 1;
  private gaugeMax = 1;
  private heatLoad = 0;
  private depleted = false;
  private cargoLoad = 0;
  private cargoMax = 1;
  private targetNodeId: string | null = null;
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
      // Step 3: 조준 대상이 잡히면 레티클이 시안으로 살짝 커진다 (다이제틱 피드백)
      bus.subscribe('StrikeTargetChanged', (e) => {
        this.targetNodeId = e.nodeId;
        this.root.classList.toggle('is-target-locked', e.nodeId !== null);
        this.root.classList.toggle('is-target-assist', e.mode === 'assist');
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
    this.renderGauge();
    this.renderCargo();
  }

  setVisible(visible: boolean): void {
    this.root.style.display = visible ? '' : 'none';
  }

  get isVisible(): boolean {
    return this.root.style.display !== 'none';
  }

  /** 현재 레티클이 잡은 파괴 노드 ID (없으면 null). */
  get reticleTarget(): string | null {
    return this.targetNodeId;
  }

  get compassReadout(): CompassReadout {
    return this.compass;
  }

  update(frame: FpvHudFrame): void {
    if (!this.isVisible) return;
    this.updateCompass(frame);
    this.updateRangeTicks(frame);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.root.remove();
  }

  // ───────────── 게이지·적재 (이벤트 구동) ─────────────

  private renderGauge(): void {
    const state = gaugeVisualState(this.gaugeCurrent, this.gaugeMax, this.config.gaugeWarningRatio);
    const arcLength = (BATTERY_ARC.r * Math.PI * BATTERY_ARC.sweepDeg) / 180;
    this.el.battFill.setAttribute('stroke-dashoffset', String(arcLength * (1 - state.ratio)));
    // CSS 규칙이 SVG 표현 속성보다 우선하므로 인라인 스타일로 칠한다
    this.el.battFill.style.stroke = state.color;
    this.el.battValue.textContent = `${Math.round(state.ratio * 100)}`;
    this.el.battValue.setAttribute('fill', state.isWarning ? HEAT : WHITE);
    this.el.heatFill.style.width = `${Math.round(Math.max(0, Math.min(1, this.heatLoad)) * 100)}%`;
    this.el.heatFill.style.background = this.heatLoad > 0.75 ? HEAT : CYAN;
    this.root.classList.toggle('is-warning', state.isWarning || this.depleted);
    this.el.warning.textContent = this.depleted ? 'SIGNAL LOST // EMERGENCY RECALL' : 'THERMAL WARNING // RETURN TO HATCH';
  }

  private renderCargo(): void {
    const ratio = this.cargoMax > 0 ? Math.min(1, this.cargoLoad / this.cargoMax) : 0;
    const full = this.cargoMax > 0 && this.cargoLoad >= this.cargoMax;
    this.el.cargoFill.style.width = `${ratio * 100}%`;
    this.el.cargoText.textContent = `${this.cargoLoad} / ${this.cargoMax}`;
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
    this.el.markerText.textContent = `BUNKER ${Math.round(distance)}m`;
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

  // ───────────── 전방 투사 거리 보조선 ─────────────

  /** 지면 위 전방 1.5m·2.2m 지점을 화면에 투사해 레티클 양옆 눈금 높이로 쓴다 (시선 Pitch에 따라 움직임). */
  private updateRangeTicks(frame: FpvHudFrame): void {
    const height = this.root.clientHeight || window.innerHeight;
    const fx = -Math.sin(frame.yawRad);
    const fz = -Math.cos(frame.yawRad);
    const fpv = this.config.fpv;
    const ys: number[] = [];
    for (const d of [fpv.strikeRangeMinMeters, fpv.strikeRangeMaxMeters]) {
      this.projected.set(frame.eyePosition.x + fx * d, frame.groundY, frame.eyePosition.z + fz * d).project(frame.camera);
      ys.push(this.projected.z < 1 && Math.abs(this.projected.y) <= 1.2 ? (1 - (this.projected.y + 1) / 2) * height : Number.NaN);
    }
    const [near, far] = ys;
    const visible = Number.isFinite(near) && Number.isFinite(far);
    this.el.range.style.display = visible ? '' : 'none';
    if (!visible) return;
    const top = Math.min(near, far);
    const bottom = Math.max(near, far);
    this.el.range.style.top = `${top}px`;
    this.el.range.style.height = `${Math.max(2, bottom - top)}px`;
  }

  // ───────────── DOM ─────────────

  private buildDom() {
    const fpv = this.config.fpv;
    const arcLength = (BATTERY_ARC.r * Math.PI * BATTERY_ARC.sweepDeg) / 180;
    const arcPath = describeArc(BATTERY_ARC.cx, BATTERY_ARC.cy, BATTERY_ARC.r, BATTERY_ARC.startDeg, BATTERY_ARC.sweepDeg);
    this.root.innerHTML = `
      <div class="fpv-link">DRN-01 <span class="rec"></span> FPV LINK <span class="bars"><i></i><i></i><i></i><i></i></span></div>

      <div class="fpv-compass">
        <svg width="${COMPASS_WIDTH}" height="40" viewBox="0 0 ${COMPASS_WIDTH} 40">
          <line class="baseline" x1="0" y1="36" x2="${COMPASS_WIDTH}" y2="36"/>
          <g class="ticks"></g>
          <path class="caret" d="M ${COMPASS_WIDTH / 2 - 6} 40 L ${COMPASS_WIDTH / 2} 33 L ${COMPASS_WIDTH / 2 + 6} 40 Z"/>
        </svg>
        <div class="heading">N 000°</div>
        <div class="bunker-marker">
          <span class="arrow left">◀</span>
          <svg class="icon" width="22" height="16" viewBox="0 0 22 16">
            <path d="M2 15 L2 8 Q11 0 20 8 L20 15 Z" fill="none" stroke-width="1.6"/>
            <rect x="8" y="9" width="6" height="6" stroke-width="1.4" fill="none"/>
            <line x1="11" y1="0.5" x2="11" y2="4" stroke-width="1.4"/>
          </svg>
          <span class="arrow right">▶</span>
          <span class="label">BUNKER 0m</span>
        </div>
      </div>

      <div class="fpv-reticle">
        <svg width="64" height="64" viewBox="0 0 64 64">
          <circle cx="32" cy="32" r="2.2"/>
          <line x1="32" y1="14" x2="32" y2="24"/><line x1="32" y1="40" x2="32" y2="50"/>
          <line x1="14" y1="32" x2="24" y2="32"/><line x1="40" y1="32" x2="50" y2="32"/>
        </svg>
      </div>
      <div class="fpv-range">
        <div class="bracket left"><span class="far">${fpv.strikeRangeMaxMeters.toFixed(1)}m</span><span class="near">${fpv.strikeRangeMinMeters.toFixed(1)}m</span></div>
        <div class="bracket right"><span class="far">${fpv.strikeRangeMaxMeters.toFixed(1)}m</span><span class="near">${fpv.strikeRangeMinMeters.toFixed(1)}m</span></div>
      </div>

      <div class="fpv-warning">THERMAL WARNING // RETURN TO HATCH</div>

      <div class="fpv-battery plate">
        <svg width="148" height="132" viewBox="0 0 148 132">
          <path class="track" d="${arcPath}"/>
          <path class="fill" d="${arcPath}" stroke-dasharray="${arcLength} ${arcLength}" stroke-dashoffset="0"/>
          <text class="value" x="74" y="80" text-anchor="middle">100</text>
          <text class="unit" x="74" y="98" text-anchor="middle">% BATT</text>
        </svg>
        <div class="heat"><span>HEAT</span><div class="bar"><div class="fill"></div></div></div>
      </div>

      <div class="fpv-cargo plate">
        <div class="row"><span class="title">CARGO</span><span class="value">0 / 0</span></div>
        <div class="bar"><div class="fill"></div><div class="segments"></div></div>
        <div class="full">CARGO FULL</div>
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
      range: q<HTMLDivElement>('.fpv-range'),
      warning: q<HTMLDivElement>('.fpv-warning'),
      battFill: q<SVGPathElement>('.fpv-battery .fill'),
      battValue: q<SVGTextElement>('.fpv-battery .value'),
      heatFill: q<HTMLDivElement>('.fpv-battery .heat .fill'),
      cargoFill: q<HTMLDivElement>('.fpv-cargo .bar .fill'),
      cargoText: q<HTMLSpanElement>('.fpv-cargo .value'),
    };
  }
}

/** SVG 원호 경로 (시작 각, 시계 방향 sweep, 도 단위, 0° = 오른쪽). */
function describeArc(cx: number, cy: number, r: number, startDeg: number, sweepDeg: number): string {
  const toXY = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };
  const [x1, y1] = toXY(startDeg);
  const [x2, y2] = toXY(startDeg + sweepDeg);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${sweepDeg > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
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
    font: 600 12px/1.2 Consolas, "D2Coding", "Courier New", monospace; letter-spacing: 0.08em;
    text-shadow: 0 0 3px rgba(0,0,0,0.85), 0 1px 1px rgba(0,0,0,0.9); }
  .fpv-hud svg { overflow: visible; }
  .fpv-hud .plate { background: linear-gradient(180deg, rgba(43,47,54,0.62), rgba(43,47,54,0.42));
    border: 1px solid rgba(0,229,255,0.35); border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(240,248,255,0.04); }

  .fpv-link { position: absolute; top: 16px; left: 18px; font-size: 11px; color: ${CYAN}; opacity: 0.9; }
  .fpv-link .rec { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: ${HEAT};
    margin: 0 4px; animation: fpv-blink 1.2s steps(2) infinite; }
  .fpv-link .bars i { display: inline-block; width: 3px; margin-left: 2px; background: ${CYAN}; vertical-align: bottom; }
  .fpv-link .bars i:nth-child(1) { height: 4px } .fpv-link .bars i:nth-child(2) { height: 6px }
  .fpv-link .bars i:nth-child(3) { height: 8px } .fpv-link .bars i:nth-child(4) { height: 10px }

  .fpv-compass { position: absolute; top: 12px; left: 50%; width: ${COMPASS_WIDTH}px; height: 74px; transform: translateX(-50%);
    background: linear-gradient(90deg, transparent, rgba(43,47,54,0.5) 15%, rgba(43,47,54,0.5) 85%, transparent); }
  .fpv-compass > svg { -webkit-mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent);
    mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent); }
  .fpv-compass .baseline { stroke: ${CYAN}; stroke-opacity: 0.45; stroke-width: 1; }
  .fpv-compass .tick { stroke: ${WHITE}; stroke-opacity: 0.75; stroke-width: 1.2; }
  .fpv-compass text { fill: ${WHITE}; font-size: 10px; }
  .fpv-compass text.cardinal { fill: ${CYAN}; font-size: 12px; font-weight: 700; }
  .fpv-compass .caret { fill: ${CYAN}; }
  .fpv-compass .heading { position: absolute; top: 42px; left: 50%; transform: translateX(-50%); color: ${CYAN}; font-size: 11px; }
  .bunker-marker { position: absolute; top: 2px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center;
    color: ${CYAN}; transition: none; }
  .bunker-marker .icon { stroke: ${CYAN}; filter: drop-shadow(0 0 2px rgba(0,229,255,0.8)); background: rgba(43,47,54,0.7); padding: 2px 3px; border-radius: 2px; }
  .bunker-marker .label { margin-top: 44px; font-size: 10px; white-space: nowrap; }
  .bunker-marker .arrow { display: none; position: absolute; top: 2px; font-size: 13px; }
  .bunker-marker.pinned-left .arrow.left { display: block; left: -18px; }
  .bunker-marker.pinned-right .arrow.right { display: block; right: -18px; }
  .bunker-marker.pinned-left .label, .bunker-marker.pinned-right .label { color: ${HEAT}; }
  .fpv-hud.is-warning .bunker-marker { animation: fpv-blink 0.7s steps(2) infinite; }

  .fpv-reticle { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
  .fpv-reticle svg { stroke: ${CYAN}; stroke-width: 1.4; fill: ${CYAN}; filter: drop-shadow(0 0 2px rgba(0,0,0,0.9));
    transition: transform 90ms ease-out, filter 90ms ease-out; }
  .fpv-hud.is-target-locked .fpv-reticle svg { transform: scale(1.18); stroke-width: 1.8;
    filter: drop-shadow(0 0 2px rgba(0,0,0,0.9)) drop-shadow(0 0 6px ${CYAN}); }
  @keyframes fpv-cargo-alert { 0%, 100% { box-shadow: 0 0 0 rgba(255,77,26,0); } 20%, 60% { box-shadow: 0 0 16px rgba(255,77,26,0.9); border-color: #FF4D1A; } }
  .fpv-hud.is-cargo-alert .fpv-cargo { animation: fpv-cargo-alert 0.9s ease-out; }
  .fpv-range { position: absolute; left: 50%; width: 0; }
  .fpv-range .bracket { position: absolute; top: 0; bottom: 0; width: 14px; border: 1.4px solid ${CYAN}; opacity: 0.9;
    filter: drop-shadow(0 0 2px rgba(0,0,0,0.9)); }
  .fpv-range .bracket.left { right: 56px; border-right: none; }
  .fpv-range .bracket.right { left: 56px; border-left: none; }
  .fpv-range .bracket span { position: absolute; font-size: 10px; color: ${CYAN}; white-space: nowrap; }
  .fpv-range .bracket .far { top: -7px; } .fpv-range .bracket .near { bottom: -7px; }
  .fpv-range .bracket.left span { right: 18px; } .fpv-range .bracket.right span { left: 18px; }

  .fpv-warning { position: absolute; left: 50%; bottom: 118px; transform: translateX(-50%); display: none;
    padding: 6px 14px; color: ${HEAT}; border: 1px solid ${HEAT}; background: rgba(43,47,54,0.55); font-size: 14px; font-weight: 700;
    letter-spacing: 0.16em; animation: fpv-blink 0.7s steps(2) infinite; }
  .fpv-hud.is-warning .fpv-warning { display: block; }

  .fpv-battery { position: absolute; left: 22px; bottom: 22px; width: 148px; padding: 6px 0 10px; }
  .fpv-battery .track { fill: none; stroke: rgba(240,248,255,0.16); stroke-width: 9; stroke-linecap: round; }
  .fpv-battery .fill { fill: none; stroke: ${CYAN}; stroke-width: 9; stroke-linecap: round; transition: stroke-dashoffset 120ms linear; }
  .fpv-battery .value { font-size: 30px; font-weight: 700; fill: ${WHITE}; }
  .fpv-battery .unit { font-size: 10px; fill: ${CYAN}; letter-spacing: 0.12em; }
  .fpv-hud.is-warning .fpv-battery { border-color: ${HEAT}; }
  .fpv-hud.is-warning .fpv-battery .fill { animation: fpv-blink 0.7s steps(2) infinite; }
  .fpv-battery .heat { display: flex; align-items: center; gap: 8px; padding: 0 14px; font-size: 10px; }
  .fpv-battery .heat .bar { flex: 1; height: 5px; background: rgba(240,248,255,0.14); }
  .fpv-battery .heat .fill { height: 100%; width: 0; background: ${CYAN}; }

  .fpv-cargo { position: absolute; right: 22px; bottom: 22px; width: 220px; padding: 10px 12px 12px; }
  .fpv-cargo .row { display: flex; justify-content: space-between; margin-bottom: 7px; }
  .fpv-cargo .title { color: ${CYAN}; } .fpv-cargo .value { font-size: 14px; }
  .fpv-cargo .bar { position: relative; height: 12px; background: rgba(240,248,255,0.12); }
  .fpv-cargo .bar .fill { height: 100%; width: 0; background: linear-gradient(90deg, rgba(0,229,255,0.65), ${CYAN}); transition: width 160ms ease-out; }
  .fpv-cargo .bar .segments { position: absolute; inset: 0;
    background: repeating-linear-gradient(90deg, transparent 0 18px, rgba(43,47,54,0.9) 18px 20px); }
  .fpv-cargo .full { display: none; margin-top: 7px; color: ${SLATE}; background: ${CYAN}; text-align: center;
    font-weight: 700; letter-spacing: 0.2em; text-shadow: none; padding: 2px 0; }
  .fpv-hud.is-cargo-full .fpv-cargo { border-color: ${CYAN}; box-shadow: 0 0 12px rgba(0,229,255,0.45); }
  .fpv-hud.is-cargo-full .fpv-cargo .full { display: block; }

  @keyframes fpv-blink { 50% { opacity: 0.25; } }
  `;
  document.head.appendChild(style);
}
