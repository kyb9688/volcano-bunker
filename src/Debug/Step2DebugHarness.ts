/**
 * Step 2 브라우저 디버그 하네스 (개발 빌드 전용).
 * 단축키 — 1/2/3: 치즐 티어 · G: 게이지 100%↔15% · H: 구역 열기 1.0→1.6→2.5 (시험장만) · J: 적재 +4 (Step 4: C는 냉각제) · X: 적재 비움
 *          T: 카메라 Y 텔레메트리 그래프 · 클릭: 시선 잠금 / 잠긴 뒤 클릭 = 타격 반동 (Shift = 파쇄 타격)
 * 게이지·열기·적재 값은 실제 시스템(Step 5 이후) 대신 EventBus로 발행해 HUD·후처리가 구독만으로 반응하는지 본다.
 * 자동 점검용 API: window.__volcano.debug
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import type { RigSpawnPose } from '../Core/Contracts/CommonTypes.ts';
import type { Stage1BalanceConfig } from '../Data/Configs/ConfigSchema.ts';
import { RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { DroneRig, MoveInput } from '../Rigs/Drone/DroneRig.ts';
import type { ArmSide, ChiselTier, DroneViewmodel } from '../Rigs/Drone/DroneViewmodel.ts';
import type { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import type { FpvHud } from '../Rigs/Drone/Fpv/FpvHud.ts';
import type { DesktopInput } from '../Rigs/Shared/DesktopInput.ts';
import { DRONE_SPAWN } from './Step2TestRange.ts';
import { isDebugMode } from './DebugMode.ts';

export interface Step2HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly drone: DroneRig;
  readonly viewmodel: DroneViewmodel;
  readonly hud: FpvHud;
  readonly effects: FpvEffectState;
  readonly cargo: CargoHold;
  readonly input: DesktopInput;
  readonly balance: Stage1BalanceConfig;
  readonly gaugeMax: number;
  /** Step 3부터: 1/2/3 키를 뷰모델 직접 전환 대신 치즐 업그레이드 레벨(1/4/7)로 보낸다. */
  readonly onTierKey?: (tier: ChiselTier) => void;
  /**
   * Step 4 외부 화산 월드: 실제 DroneGaugeSystem·구역 추적이 있으므로 가짜 게이지/열기 발행을 하지 않고,
   * G 키는 실제 게이지를 15%↔100%로 맞춘다. 출격 위치는 해치 착륙 패드.
   */
  readonly exterior?: {
    readonly spawn: RigSpawnPose;
    setGaugeRatio(ratio: number): void;
    groundHeightAt(x: number, z: number): number;
  };
  /** Step 5: 출격은 벙커 콘솔 링크 전환으로 한다 (디버그 출격도 이 경로). */
  readonly startSortieOverride?: () => void;
  /** Step 5: 벙커 1인칭 모드. 시작 화면 클릭은 포인터 잠금만 하고, BUNKER_FPS에서 G 키는 운반 내려놓기에 양보한다. */
  readonly bunkerMode?: boolean;
}

const GRAPH_SAMPLES = 240;

export class Step2DebugHarness {
  /** 자동 점검이 설정한 이동 입력 (키보드 입력보다 우선). */
  scriptedMove: MoveInput | null = null;

  private readonly d: Step2HarnessDeps;
  private readonly splash: HTMLDivElement;
  private readonly help: HTMLDivElement;
  private readonly graph: HTMLCanvasElement;
  private readonly history: Array<{ bottom: number; target: number; camera: number }> = [];
  private gaugeLow = false;
  private heatIndex = 0;
  private nextArm: ArmSide = 'right';
  private graphVisible = false;

  constructor(deps: Step2HarnessDeps) {
    this.d = deps;
    this.splash = this.buildSplash();
    this.help = this.buildHelp();
    this.graph = document.createElement('canvas');
    this.graph.width = 360;
    this.graph.height = 150;
    Object.assign(this.graph.style, {
      position: 'fixed', top: '96px', right: '18px', display: 'none', zIndex: '6',
      background: 'rgba(43,47,54,0.82)', border: '1px solid rgba(0,229,255,0.4)', borderRadius: '3px',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(this.splash, this.help, this.graph);

    if (isDebugMode()) window.addEventListener('keydown', (e) => this.onKey(e));
    deps.bus.subscribe('GameStateChanged', () => this.refreshSplash());
    deps.cargo.announce();
    if (!deps.exterior) {
      this.publishGauge(1);
      deps.bus.publish('ZoneHeatChanged', { zoneId: deps.balance.zones[0].id, heatMultiplier: deps.balance.zones[0].heatMultiplier });
    }
    this.installDebugApi();
    this.refreshSplash();
  }

  /** 링크 → 출격 (BUNKER_FPS → DRONE_LINK_TRANSITION → DRONE_SORTIE_FPV). Step 6 콘솔 연출 대신 즉시 전환. */
  startSortie(): void {
    if (this.d.startSortieOverride) {
      this.d.startSortieOverride();
      return;
    }
    const { gsm, rigs } = this.d;
    if (gsm.current === GameState.DRONE_SORTIE_FPV) return;
    rigs.activate(RigStage.Stage1_Drone, this.d.exterior?.spawn ?? DRONE_SPAWN);
    if (gsm.current === GameState.BUNKER_FPS) gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
    gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  }

  /** 매 렌더 프레임: 텔레메트리 기록·그래프. */
  update(): void {
    const tel = this.d.drone.cameraRig.lastTelemetry;
    this.history.push({ bottom: tel.rawColliderBottomY, target: tel.targetEyeY - this.d.drone.eyeHeightMeters, camera: tel.smoothedEyeY - this.d.drone.eyeHeightMeters });
    if (this.history.length > GRAPH_SAMPLES) this.history.shift();
    if (this.graphVisible) this.drawGraph();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    switch (e.code) {
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
        if (this.d.onTierKey) this.d.onTierKey(Number(e.code.slice(-1)) as ChiselTier);
        else this.d.viewmodel.setChiselTier(Number(e.code.slice(-1)) as ChiselTier);
        break;
      case 'KeyG':
        if (this.d.bunkerMode && this.d.gsm.current === GameState.BUNKER_FPS) return;
        this.gaugeLow = !this.gaugeLow;
        if (this.d.exterior) this.d.exterior.setGaugeRatio(this.gaugeLow ? 0.15 : 1);
        else this.publishGauge(this.gaugeLow ? 0.15 : 1);
        break;
      case 'KeyH': {
        if (this.d.exterior) return; // 외부 월드: 구역 열기는 드론 위치로만 정해진다
        const zones = this.d.balance.zones;
        this.heatIndex = (this.heatIndex + 1) % zones.length;
        this.d.bus.publish('ZoneHeatChanged', { zoneId: zones[this.heatIndex].id, heatMultiplier: zones[this.heatIndex].heatMultiplier });
        break;
      }
      case 'KeyC':
        if (this.d.exterior) return; // 외부 월드: C = 냉각제 카트리지
        this.d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, 4);
        break;
      case 'KeyJ':
        this.d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, 4);
        break;
      case 'KeyX':
        this.d.cargo.drainAll();
        break;
      case 'KeyT':
        this.graphVisible = !this.graphVisible;
        this.graph.style.display = this.graphVisible ? '' : 'none';
        break;
      default:
        return;
    }
    this.flash(e.code);
  }

  /** 마우스 클릭 타격 반동 (Tier 1은 오른팔만, Tier 2·3은 양팔 번갈아). */
  strike(isShatterHit: boolean): void {
    const vm = this.d.viewmodel;
    const arm: ArmSide = vm.currentTier === 1 ? 'right' : this.nextArm;
    vm.triggerStrikeRecoil(arm, isShatterHit);
    this.nextArm = arm === 'right' ? 'left' : 'right';
  }

  private publishGauge(ratio: number): void {
    const current = Math.round(this.d.gaugeMax * ratio);
    this.d.bus.publish('GaugeState', {
      current,
      max: this.d.gaugeMax,
      isWarning: ratio <= this.d.balance.gauge.warningThresholdRatio,
      isDepleted: current <= 0,
      heatLoadRatio: 1 - ratio,
    });
  }

  private refreshSplash(): void {
    const linked = this.d.gsm.current === GameState.DRONE_SORTIE_FPV;
    const q = <T extends HTMLElement>(sel: string) => this.splash.querySelector<T>(sel)!;
    if (this.d.bunkerMode && !linked) {
      q('.eyebrow-text').textContent = 'VB-01 // HANGAR BAY';
      q('.title').textContent = 'VOLCANO BUNKER';
      q('.sub').textContent = '화산재에 묻힌 벙커를 다시 가동하라';
      q('.keys').innerHTML = keyHint([['WASD', '이동'], ['마우스', '시선'], ['E', '상호작용']]);
      q('.cta').textContent = '클릭하여 시작';
      return;
    }
    q('.eyebrow-text').textContent = linked ? 'DRN-01 // LINK PAUSED' : 'DRN-01 // REMOTE LINK';
    q('.title').textContent = linked ? 'LINK PAUSED' : 'REMOTE LINK';
    q('.sub').textContent = linked ? '클릭하면 조종을 이어 갑니다' : '클릭하면 드론과 연결해 출격합니다';
    q('.keys').innerHTML = keyHint([['WASD', '이동'], ['마우스', '시선'], ['좌클릭', '타격'], ['우클릭', '스캔']]);
    q('.cta').textContent = linked ? '클릭하여 재개' : '클릭하여 출격';
  }

  private buildSplash(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'vb-splash';
    el.innerHTML = `
      <div class="vb-splash-card">
        <div class="vb-splash-eyebrow"><i class="live"></i><span class="eyebrow-text">VB-01 // HANGAR BAY</span></div>
        <div class="title">VOLCANO BUNKER</div>
        <div class="sub">화산재에 묻힌 벙커를 다시 가동하라</div>
        <div class="vb-splash-rule"></div>
        <div class="keys"></div>
        <div class="cta">클릭하여 시작</div>
      </div>
      <div class="vb-splash-foot">VOLCANO BUNKER · VB-01</div>`;
    el.addEventListener('click', () => {
      if (!this.d.bunkerMode) this.startSortie();
      this.d.input.requestLock();
    });
    return el;
  }

  /** 포인터 잠금 상태에 따라 시작 화면을 보이거나 숨긴다. */
  setPointerLocked(locked: boolean): void {
    this.splash.style.display = locked ? 'none' : 'flex';
  }

  hideSplash(): void {
    this.splash.style.display = 'none';
  }

  private buildHelp(): HTMLDivElement {
    const el = document.createElement('div');
    Object.assign(el.style, {
      position: 'fixed', top: '42px', right: '18px', padding: '4px 8px', zIndex: '6', pointerEvents: 'none',
      color: '#F0F8FF', background: 'rgba(43,47,54,0.6)', font: '11px/1.4 Consolas, monospace', opacity: '0', transition: 'opacity 0.4s',
    } satisfies Partial<CSSStyleDeclaration>);
    return el;
  }

  private flash(code: string): void {
    const vm = this.d.viewmodel.getState();
    const labels: Record<string, string> = {
      KeyG: `게이지 ${this.gaugeLow ? '15%' : '100%'}`,
      KeyH: `구역 열기 ×${this.d.balance.zones[this.heatIndex].heatMultiplier}`,
      KeyC: '적재 +4',
      KeyJ: '적재 +4',
      KeyX: '적재 비움',
      KeyT: `카메라 그래프 ${this.graphVisible ? 'ON' : 'OFF'}`,
    };
    this.help.textContent = `[DEBUG] ${labels[code] ?? `치즐 Tier ${vm.tier}`}`;
    this.help.style.opacity = '1';
    window.clearTimeout(Number(this.help.dataset.timer));
    this.help.dataset.timer = String(window.setTimeout(() => (this.help.style.opacity = '0'), 1400));
  }

  private drawGraph(): void {
    const ctx = this.graph.getContext('2d')!;
    const { width: w, height: h } = this.graph;
    ctx.clearRect(0, 0, w, h);
    const range = 0.22; // y축: −0.02 ~ 0.20m
    const y = (v: number) => h - 18 - ((v + 0.02) / range) * (h - 34);
    ctx.strokeStyle = 'rgba(240,248,255,0.15)';
    for (const v of [0, 0.05, 0.1, 0.15]) {
      ctx.beginPath();
      ctx.moveTo(0, y(v));
      ctx.lineTo(w, y(v));
      ctx.stroke();
    }
    const series: Array<[keyof (typeof this.history)[number], string, string]> = [
      ['bottom', '#FF4D1A', '콜라이더 바닥'],
      ['target', 'rgba(240,248,255,0.6)', '목표 눈높이−0.8'],
      ['camera', '#00E5FF', '카메라 Y−0.8'],
    ];
    series.forEach(([key, color, label], i) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = key === 'camera' ? 2 : 1.2;
      ctx.beginPath();
      this.history.forEach((s, x) => {
        const px = (x / (GRAPH_SAMPLES - 1)) * w;
        if (x === 0) ctx.moveTo(px, y(s[key]));
        else ctx.lineTo(px, y(s[key]));
      });
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = '10px Consolas, monospace';
      ctx.fillText(label, 8 + i * 112, 12);
    });
  }

  private installDebugApi(): void {
    const d = this.d;
    const api = {
      startSortie: () => {
        this.startSortie();
        this.hideSplash();
      },
      state: () => d.gsm.current,
      setLook: (yawDeg: number, pitchDeg = 0) => d.drone.cameraRig.setLook(THREE.MathUtils.degToRad(yawDeg), THREE.MathUtils.degToRad(pitchDeg)),
      setMoveInput: (forward: number, right = 0) => {
        this.scriptedMove = forward === 0 && right === 0 ? null : { forward, right };
        d.drone.setMoveInput({ forward, right });
      },
      teleport: (x: number, z: number, yawDeg = 0) => {
        d.drone.activateRig({ position: { x, y: d.exterior?.groundHeightAt(x, z) ?? 0, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: 0 });
        d.drone.setMovementEnabled(d.gsm.current === GameState.DRONE_SORTIE_FPV);
      },
      telemetry: () => ({ ...d.drone.cameraRig.lastTelemetry, groundY: d.drone.interpolatedGroundY, roll: d.drone.cameraRig.roll, speed: d.drone.horizontalSpeed }),
      history: () => this.history.slice(),
      setTier: (tier: ChiselTier) => d.viewmodel.setChiselTier(tier),
      viewmodel: () => d.viewmodel.getState(),
      tuneArm: (patch: Record<string, number>) => d.viewmodel.debugTuneIdlePose(patch),
      setGauge: (ratio: number) => {
        this.gaugeLow = ratio <= d.balance.gauge.warningThresholdRatio;
        if (d.exterior) d.exterior.setGaugeRatio(ratio);
        else this.publishGauge(ratio);
      },
      setHeat: (multiplier: number) => d.bus.publish('ZoneHeatChanged', { zoneId: 'debug', heatMultiplier: multiplier }),
      effects: () => ({ heat: d.effects.heat, warning: d.effects.warning, pulse: d.effects.pulse }),
      addCargo: (n: number) => d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, n),
      clearCargo: () => d.cargo.drainAll(),
      strike: (shatter = false) => this.strike(shatter),
      compass: () => d.hud.compassReadout,
      showGraph: (on = true) => {
        this.graphVisible = on;
        this.graph.style.display = on ? '' : 'none';
      },
    };
    (window as unknown as { __volcano: { debug: typeof api } }).__volcano = { debug: api };
  }
}

/** 시작 오버레이의 핵심 조작 한 줄 (디버그 단축키는 절대 넣지 않는다). */
function keyHint(items: ReadonlyArray<readonly [string, string]>): string {
  return items.map(([key, label]) => `<span class="hint"><kbd>${key}</kbd>${label}</span>`).join('<i class="sep">·</i>');
}
