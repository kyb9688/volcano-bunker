/**
 * 2차 가공 설비 공통 코어 (BaseProcessingStation): IProcessingStation + IAttachableConveyorSocket.
 *
 * 상태: IDLE → (레버·버튼·슬롯) ACTIVE_SPECTACLE(immediateCycleDurationSec, 첫 배치 즉시 배출)
 *       → 대기 원석 ≥ rawUnitsPerBatch 이면 BACKGROUND_RUNNING(backgroundCycleDurationSec마다 1배치) → 모자라면 IDLE.
 * - 배치를 시작하는 순간 rawUnitsPerBatch개를 대기열에서 꺼낸다 (QueuedInputCount는 "아직 안 들어간 원석").
 * - tickBackgroundProcessing은 매 프레임 호출된다: 사람이 다른 구역에 있거나 드론 출격(DRONE_SORTIE_FPV) 중에도 정련이 진행된다.
 *   큰 dt가 와도 while 루프로 밀린 배치를 모두 처리한다 (시간 손실 없음).
 * - 산출: OutputMultiplier = evaluateOutputMultiplier(1.0, 0.15, RefineryYield Lv) (호출자가 넘김)
 *         exactOutput = baseOutputPerBatch × OutputMultiplier + fractionalOutputRemainder
 *         wholeItems = Floor(exactOutput), fractionalOutputRemainder = exactOutput − wholeItems
 * - 자동화 소켓: Step 5 바닥 자석 플랜지(ConveyorSocketFlange)와 맞물린다. 연결되면 호퍼 옆 잠금 링이 #00E5FF로 켜지고
 *   PushAutomatedInput으로 들어온 원석이 한 배치 분량을 넘으면 레버 없이 BACKGROUND_RUNNING을 자동 개시한다.
 * 설비별 3D 부품·연출은 하위 클래스(build/animate/onCue)가 맡는다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { IAttachableConveyorSocket } from '../../Core/Contracts/IAttachableConveyorSocket.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { IProcessingStation, ProcessingCycleState } from '../../Core/Contracts/IProcessingStation.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateBatchYield } from '../../Core/Formulas/ProcessingFormulas.ts';
import type { GameState } from '../../Core/StateMachine/GameState.ts';
import type { ProcessingStationConfig, ProcessingStationsConfig } from '../../Data/Configs/ProcessingStationsConfig.ts';
import type { ProcessedCurrencyType, RawMaterialType } from '../../Data/Enums/index.ts';
import type { BunkerCurrencyInventory } from '../../Data/Models/BunkerInventory.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { WorkshopProcessingAudio } from '../../Audio/WorkshopProcessingAudio.ts';
import type { RawMaterialCrate } from '../Carry/CarryItems.ts';
import { FocusHighlighter } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext, HangarMaterials } from '../Hangar/HangarKit.ts';
import type { ConveyorSocketFlange } from '../Hangar/HangarWorkshops.ts';
import { HopperIntake } from './HopperIntake.ts';
import type { HopperLayout } from './HopperIntake.ts';
import { OutputTray } from './OutputTray.ts';
import type { TrayLayout } from './OutputTray.ts';
import { CURRENCY_DISPLAY_NAMES, createProductMesh } from './ProcessedProducts.ts';
import type { ProductMesh } from './ProcessedProducts.ts';
import { DiegeticReadout, StationFrame } from './StationKit.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;

export interface StationDeps {
  readonly ctx: HangarBuildContext;
  readonly shared: ProcessingStationsConfig;
  readonly config: ProcessingStationConfig;
  readonly bus: GameEventBus;
  readonly currencyInventory: BunkerCurrencyInventory;
  readonly floorSocket: ConveyorSocketFlange;
  readonly releaseCrate: (crate: RawMaterialCrate) => number;
  readonly isHoldingItem: () => boolean;
  /** 거부음 + 다이제틱 경고 한 줄. */
  readonly deny: (reason: string) => void;
  readonly audio: () => WorkshopProcessingAudio | null;
  readonly gameState: () => GameState | null;
  /** 자석 회수 목표 (사람 손 앞, 월드). 없으면 null. */
  readonly collectorHand: () => THREE.Vector3 | null;
}

/** 하위 클래스가 만든 물리 부품 배치. */
export interface StationParts {
  readonly hopper: HopperLayout;
  readonly actuator: { readonly collider: RAPIER.Collider; readonly meshes: readonly THREE.Mesh[] };
  readonly body: { readonly colliders: readonly RAPIER.Collider[]; readonly meshes: readonly THREE.Mesh[] };
  readonly tray: TrayLayout & { readonly collider: RAPIER.Collider; readonly meshes: readonly THREE.Mesh[] };
  readonly readout: { readonly at: readonly [number, number, number]; readonly size: readonly [number, number] };
  /** 완성품이 설비 안에서 배출구(tray.gate)로 밀려 나오기 시작하는 곳 (주형·슈트·랙). */
  readonly ejectFrom: readonly [number, number, number];
  /** 호퍼 측면 자석 파이프 플랜지 위치와 바깥 방향(설비 로컬 x 부호). */
  readonly feedFlange: { readonly at: readonly [number, number, number]; readonly side: 1 | -1 };
}

export interface StationAnimView {
  readonly state: ProcessingCycleState;
  /** 즉각 연출 경과 시간 (연출 중이 아니면 −1). */
  readonly spectacleT: number;
  /** 백그라운드 배치 진행도 0~1 (돌지 않으면 −1). */
  readonly backgroundProgress: number;
  readonly queued: number;
  readonly inProcess: number;
}

export type SpectacleCue = 'actuatorLocked' | 'peak' | 'vent' | 'eject';

export interface BatchRecord {
  readonly mode: 'immediate' | 'background';
  readonly wholeItems: number;
  readonly exactOutput: number;
  readonly remainder: number;
  readonly gameState: GameState | null;
  readonly clockSec: number;
}

const STATE_KO: Readonly<Record<ProcessingCycleState, string>> = {
  IDLE: '대기',
  ACTIVE_SPECTACLE: '즉시 가공',
  BACKGROUND_RUNNING: '자동 정련',
};

export abstract class BaseProcessingStation implements IProcessingStation, IAttachableConveyorSocket {
  readonly stationId: string;
  readonly acceptedInputs: readonly RawMaterialType[];
  readonly outputCurrency: ProcessedCurrencyType;
  readonly socketId: string;
  readonly frame: StationFrame;
  readonly config: ProcessingStationConfig;

  protected readonly d: StationDeps;
  protected readonly m: HangarMaterials;
  protected hopper!: HopperIntake;
  protected tray!: OutputTray;
  protected readout!: DiegeticReadout;
  readonly batchLog: BatchRecord[] = [];

  private readonly queue = new Map<RawMaterialType, number>();
  private state: ProcessingCycleState = 'IDLE';
  private inProcessUnits = 0;
  private spectacleT = -1;
  private backgroundT = 0;
  private remainder = 0;
  private ready = 0;
  private produced = 0;
  private clock = 0;
  private surgeT = -1;
  private lastEmit = '';
  private lastMultiplier = 1;
  private flangeRing: THREE.MeshStandardMaterial | null = null;
  private feedPipe: THREE.Object3D | null = null;
  private actuatorHighlight: FocusHighlighter | null = null;
  private trayHighlight: FocusHighlighter | null = null;
  private bodyHighlight: FocusHighlighter | null = null;
  private actuatorTarget!: IInteractable;
  private ejectPreview: ProductMesh | null = null;
  private readonly ejectFrom = new THREE.Vector3();
  private readonly ejectTo = new THREE.Vector3();
  private trayTarget!: IInteractable;

  protected constructor(deps: StationDeps, code: string) {
    this.d = deps;
    this.m = deps.ctx.materials;
    this.config = deps.config;
    this.stationId = deps.config.stationId;
    this.acceptedInputs = deps.config.acceptedInputs;
    this.outputCurrency = deps.config.outputCurrency;
    this.socketId = `${deps.config.stationId}_FeedSocket`;
    const wr = deps.ctx.config.layout.workshopRight;
    const off = deps.config.localOffsetFromWorkshop;
    // 받침대 윗면(0.36m) 위, 앞면이 격납고 중앙(−x)을 본다
    const base = new THREE.Vector3(wr.x + off[0], PEDESTAL_TOP + off[1], off[2]);
    this.frame = new StationFrame(deps.ctx, base, -Math.PI / 2, `ProcessingStation_${code}`);
    deps.floorSocket.bindDeposit((type, amount) => this.receiveAutomated(type, amount));
  }

  // ─────────── IProcessingStation ───────────
  get queuedInputCount(): number {
    let n = 0;
    for (const v of this.queue.values()) n += v;
    return n;
  }

  get readyOutputCount(): number {
    return this.ready;
  }

  get cycleState(): ProcessingCycleState {
    return this.state;
  }

  get fractionalOutputRemainder(): number {
    return this.remainder;
  }

  get totalProduced(): number {
    return this.produced;
  }

  get inProcessCount(): number {
    return this.inProcessUnits;
  }

  /** 즉각 연출 경과 (연출 중이 아니면 −1). */
  get spectacleElapsed(): number {
    return this.spectacleT;
  }

  get lastOutputMultiplier(): number {
    return this.lastMultiplier;
  }

  get hopperIntake(): HopperIntake {
    return this.hopper;
  }

  get outputTray(): OutputTray {
    return this.tray;
  }

  get readoutText(): string {
    return this.readout.text;
  }

  get actuatorInteractable(): IInteractable {
    return this.actuatorTarget;
  }

  get trayInteractable(): IInteractable {
    return this.trayTarget;
  }

  depositRawMaterials(type: RawMaterialType, amount: number): number {
    return this.acceptInput(type, amount, 'debug');
  }

  triggerPhysicalCycle(): boolean {
    if (this.state !== 'IDLE' || this.queuedInputCount < this.config.rawUnitsPerBatch) return false;
    this.takeBatch();
    this.state = 'ACTIVE_SPECTACLE';
    this.spectacleT = 0;
    this.onSpectacleStart();
    this.emit();
    return true;
  }

  tickBackgroundProcessing(deltaTime: number, outputMultiplier: number): void {
    if (!(deltaTime >= 0)) return;
    this.clock += deltaTime;
    this.lastMultiplier = outputMultiplier;
    if (this.surgeT >= 0) this.surgeT += deltaTime;
    if (this.state === 'ACTIVE_SPECTACLE') {
      const prev = this.spectacleT;
      this.spectacleT += deltaTime;
      this.fireCues(prev, this.spectacleT);
      const T = this.config.immediateCycleDurationSec;
      if (this.spectacleT >= T) {
        // 연출이 끝나고 남은 시간은 바로 다음 백그라운드 배치로 넘긴다 (시간 손실 없음)
        const overflow = this.spectacleT - T;
        this.spectacleT = -1;
        this.completeBatch('immediate', outputMultiplier);
        if (this.queuedInputCount >= this.config.rawUnitsPerBatch) this.startBackground(overflow);
        else this.state = 'IDLE';
      }
    } else if (this.state === 'BACKGROUND_RUNNING') {
      this.backgroundT += deltaTime;
    }
    const C = this.config.backgroundCycleDurationSec;
    while (this.state === 'BACKGROUND_RUNNING' && this.backgroundT >= C) {
      this.backgroundT -= C;
      this.completeBatch('background', outputMultiplier);
      if (this.queuedInputCount >= this.config.rawUnitsPerBatch) this.takeBatch();
      else {
        this.state = 'IDLE';
        this.backgroundT = 0;
      }
    }
    this.emit();
  }

  collectReadyOutput(): number {
    return this.collect('debug');
  }

  // ─────────── IAttachableConveyorSocket ───────────
  get isConnected(): boolean {
    return this.d.floorSocket.isConnected;
  }

  tryAttachAutomationFeed(feedId: string): boolean {
    const ok = this.d.floorSocket.tryAttachAutomationFeed(feedId);
    this.refreshFlange();
    return ok;
  }

  pushAutomatedInput(type: RawMaterialType, amount: number): void {
    // 바닥 플랜지가 연결·수량 검사 후 receiveAutomated로 되돌려 준다
    this.d.floorSocket.pushAutomatedInput(type, amount);
  }

  /** 2단계 자동화 해금 (1단계에서는 잠겨 있어 연결을 거부한다). */
  setAutomationUnlocked(unlocked: boolean): void {
    this.d.floorSocket.setAutomationUnlocked(unlocked);
    this.refreshFlange();
  }

  get flangeRingHex(): string | null {
    return this.flangeRing ? `#${this.flangeRing.emissive.getHexString().toUpperCase()}` : null;
  }

  // ─────────── 회수 ───────────
  /** 배출 트레이 완성품 회수 → 벙커 재화 인벤토리 합산 (BunkerInventoryChanged 발행). */
  collect(via: 'press' | 'proximity' | 'debug'): number {
    const n = this.ready;
    if (n <= 0) return 0;
    this.ready = 0;
    this.tray.collectAll(this.d.collectorHand());
    this.d.currencyInventory.addCurrency(this.outputCurrency, n);
    const total = this.d.currencyInventory.currency(this.outputCurrency);
    this.d.audio()?.playCollect(n, this.d.shared.tray.magnetDurationSec);
    this.d.bus.publish('ProcessingOutputCollected', { stationId: this.stationId, currency: this.outputCurrency, amount: n, newTotal: total, via });
    this.d.bus.publish('BunkerNotice', { text: `${CURRENCY_DISPLAY_NAMES[this.outputCurrency]} +${n} 회수 — 보유 ${total}`, tone: 'info' });
    this.emit();
    return n;
  }

  /** 트레이 중심 월드 위치. */
  trayCenterWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.tray.centerWorld(out);
  }

  // ─────────── 전력 서지 (열추출기) ───────────
  /** 현재 천장 작업등 배율 (서지 중 lightMultiplier, 평소 1). */
  get lightSurgeMultiplier(): number {
    if (this.surgeT < 0) return 1;
    const p = this.d.shared.powerSurge;
    const t = this.surgeT;
    const peak = p.lightMultiplier - 1;
    if (t < p.lightSurgeSec) return 1 + peak * Math.min(1, t / 0.05);
    const u = (t - p.lightSurgeSec) / p.lightSettleSec;
    if (u >= 1) {
      this.surgeT = -1;
      return 1;
    }
    return 1 + peak * (1 - u * u * (3 - 2 * u));
  }

  /** 서지 경과 시간 (없으면 −1). */
  get surgeElapsed(): number {
    return this.surgeT;
  }

  protected firePowerSurge(): void {
    const p = this.d.shared.powerSurge;
    this.surgeT = 0;
    this.d.bus.publish('WorkshopPowerSurge', { stationId: this.stationId, lightMultiplier: p.lightMultiplier, pulseTravelSec: p.pulseTravelSec, lightSurgeSec: p.lightSurgeSec });
  }

  // ─────────── 매 프레임 ───────────
  update(dt: number, timeSec: number, outputMultiplier: number): void {
    this.tickBackgroundProcessing(dt, outputMultiplier);
    this.hopper.update(dt, timeSec);
    this.tray.update(dt);
    this.animate(dt, timeSec, {
      state: this.state,
      spectacleT: this.spectacleT,
      backgroundProgress: this.state === 'BACKGROUND_RUNNING' ? this.backgroundT / this.config.backgroundCycleDurationSec : -1,
      queued: this.queuedInputCount,
      inProcess: this.inProcessUnits,
    });
    this.animateEjectPreview();
  }

  /** 완성품이 배출구로 밀려 나오는 중인가 (검증용). */
  get ejecting(): boolean {
    return this.ejectPreview?.object.visible ?? false;
  }

  /** 배출 직전 구간: 설비 안 완성품이 배출구 쪽으로 밀려 나온다 (즉각 연출·자동 정련 공통). */
  private animateEjectPreview(): void {
    const p = this.ejectPreview;
    if (!p) return;
    const s = this.config.spectacle;
    const T = this.config.immediateCycleDurationSec;
    const lead = T - s.ejectStartSec;
    let u = -1;
    if (this.spectacleT >= s.ejectStartSec) u = (this.spectacleT - s.ejectStartSec) / lead;
    else if (this.state === 'BACKGROUND_RUNNING') {
      const C = this.config.backgroundCycleDurationSec;
      if (this.backgroundT >= C - lead) u = (this.backgroundT - (C - lead)) / lead;
    }
    p.object.visible = u >= 0;
    if (u < 0) return;
    const e = Math.min(1, u) ** 2;
    p.object.position.lerpVectors(this.ejectFrom, this.ejectTo, e);
    p.setHeat(1);
  }

  // ─────────── 하위 클래스 ───────────
  /** 3D 부품·콜라이더를 만들고 배치를 돌려준다. */
  protected abstract build(): StationParts;
  protected abstract animate(dt: number, timeSec: number, view: StationAnimView): void;
  /** 즉각 연출 시작 (소리·불꽃 시작). */
  protected abstract onSpectacleStart(): void;
  protected onCue(_cue: SpectacleCue): void {}
  protected onBatchCompleted(_mode: 'immediate' | 'background', _wholeItems: number): void {}
  /** 액추에이터 이름·동사: 예 { name: '용광로 레버', ready: '[E] 용광로 레버 당기기' }. */
  protected abstract readonly actuatorLabels: { readonly name: string; readonly ready: string };
  /** LED 표시기 머리글 (영문 약칭). */
  protected abstract readonly readoutCode: string;

  /** 하위 클래스 생성자 끝에서 호출: 부품 조립 + 상호작용 등록. */
  protected assemble(): void {
    const parts = this.build();
    const cfg = this.config;
    const ctx = this.d.ctx;
    const boost = ctx.config.humanRig.interaction.focusEmissiveBoost;
    const id = (suffix: string) => `${this.stationId}_${suffix}`;

    // 호퍼 (원석 바구니 받는 곳)
    this.hopper = new HopperIntake({
      frame: this.frame,
      stationId: this.stationId,
      displayName: shortName(cfg.displayName),
      accepts: cfg.acceptedInputs,
      layout: parts.hopper,
      cfg: this.d.shared.hopper,
      bus: this.d.bus,
      focusBoost: boost,
      bodyMaterial: this.m.steel,
      releaseCrate: this.d.releaseCrate,
      onDeposit: (type, amount) => this.acceptInput(type, amount, 'crate'),
      queued: () => this.queuedInputCount,
      onDumpStart: () => this.d.audio()?.playHopperDump(this.d.shared.hopper.dumpDurationSec),
    });
    const [mx, my, mz] = parts.hopper.mouth;
    const [hw, hd] = parts.hopper.mouthSize;
    const hopperCollider = this.frame.collider([hw, parts.hopper.depth, hd], [mx, my - parts.hopper.depth / 2, mz]);
    ctx.registerInteractable(hopperCollider, this.hopper, this.hopper, id('Hopper'));

    // 액추에이터 (레버 / 버튼 / 슬롯)
    this.actuatorHighlight = new FocusHighlighter(parts.actuator.meshes, boost);
    const self = this;
    this.actuatorTarget = {
      get diegeticPromptText() {
        return self.actuatorPrompt();
      },
      get canInteract() {
        return self.state === 'IDLE' && self.queuedInputCount >= cfg.rawUnitsPerBatch;
      },
      onFocusEnter: () => this.actuatorHighlight?.set(true),
      onFocusExit: () => this.actuatorHighlight?.set(false),
      interact: () => {
        if (this.d.isHoldingItem()) {
          this.d.deny(`양손이 가득 찼습니다 — ${this.actuatorLabels.name}를 쓰려면 [G]로 먼저 내려놓으세요`);
          return;
        }
        if (!this.triggerPhysicalCycle()) this.d.deny(this.actuatorPrompt());
      },
    };
    ctx.registerInteractable(parts.actuator.collider, this.actuatorTarget, undefined, id('Actuator'));

    // 배출 트레이
    this.tray = new OutputTray({
      frame: this.frame,
      layout: parts.tray,
      currency: this.outputCurrency,
      maxVisible: cfg.maxTrayVisibleItems,
      cfg: this.d.shared.tray,
      coolSec: cfg.spectacle.productCoolDurationSec,
      onLand: () => this.d.audio()?.playTrayDrop(true),
    });
    this.trayHighlight = new FocusHighlighter(parts.tray.meshes, boost);
    this.trayTarget = {
      get diegeticPromptText() {
        const name = CURRENCY_DISPLAY_NAMES[self.outputCurrency];
        return self.ready > 0 ? `[E] 완성 재화 회수 — ${name} ×${self.ready}` : `${shortName(cfg.displayName)} 배출 트레이 — 비어 있음`;
      },
      get canInteract() {
        return self.ready > 0;
      },
      onFocusEnter: () => this.trayHighlight?.set(true),
      onFocusExit: () => this.trayHighlight?.set(false),
      interact: () => {
        if (this.collect('press') === 0) this.d.deny('배출 트레이가 비어 있습니다');
      },
    };
    ctx.registerInteractable(parts.tray.collider, this.trayTarget, undefined, id('OutputTray'));

    // 본체 (상태 표시만)
    this.bodyHighlight = new FocusHighlighter(parts.body.meshes, boost * 0.5);
    const bodyTarget: IInteractable = {
      get diegeticPromptText() {
        return `${cfg.displayName} — ${STATE_KO[self.state]} · 대기 ${self.queuedInputCount} · 완성 ${self.ready}`;
      },
      canInteract: false,
      onFocusEnter: () => this.bodyHighlight?.set(true),
      onFocusExit: () => this.bodyHighlight?.set(false),
      interact: () => undefined,
    };
    parts.body.colliders.forEach((c, i) => ctx.registerInteractable(c, bodyTarget, undefined, id(`Body${i}`)));

    // 다이제틱 원료 잔량 LED 표시기 (EventBus 구독으로만 갱신)
    const [rw, rh] = parts.readout.size;
    this.readout = new DiegeticReadout(this.frame.visuals, rw, rh, { border: '#1C3A3F' });
    if (this.readout.mesh) {
      this.readout.mesh.position.set(...parts.readout.at);
      this.frame.group.add(this.readout.mesh);
    }
    this.d.bus.subscribe('ProcessingStationChanged', (e) => {
      if (e.stationId === this.stationId) this.refreshReadout(e.state, e.queuedInputCount, e.readyOutputCount);
    });
    this.refreshReadout('IDLE', 0, 0);

    this.buildFeedFlange(parts.feedFlange);
    this.ejectFrom.set(...parts.ejectFrom);
    this.ejectTo.set(...parts.tray.gate);
    this.ejectPreview = createProductMesh(this.outputCurrency);
    this.ejectPreview.object.visible = false;
    this.ejectPreview.object.name = 'EjectingProduct';
    this.frame.group.add(this.ejectPreview.object);
  }

  /** 연출 시간표에서 지금 진행 중인 구간 비율 (0~1). */
  protected get spectacle(): ProcessingStationConfig['spectacle'] {
    return this.config.spectacle;
  }

  protected get gameStateNow(): GameState | null {
    return this.d.gameState();
  }

  // ─────────── 내부 ───────────
  private startBackground(carrySec: number): void {
    this.takeBatch();
    this.state = 'BACKGROUND_RUNNING';
    this.backgroundT = Math.max(0, carrySec);
  }

  /** 대기열에서 한 배치 분량을 꺼낸다 (먼저 들어온 종류부터). */
  private takeBatch(): void {
    let need = this.config.rawUnitsPerBatch;
    for (const type of this.config.acceptedInputs) {
      const have = this.queue.get(type) ?? 0;
      const take = Math.min(have, need);
      if (take > 0) this.queue.set(type, have - take);
      need -= take;
      if (need === 0) break;
    }
    this.inProcessUnits = this.config.rawUnitsPerBatch;
  }

  private completeBatch(mode: 'immediate' | 'background', multiplier: number): void {
    const y = evaluateBatchYield(this.config.baseOutputPerBatch, multiplier, this.remainder);
    this.remainder = y.fractionalOutputRemainder;
    this.inProcessUnits = 0;
    this.ready += y.wholeItems;
    this.produced += y.wholeItems;
    const gameState = this.d.gameState();
    this.batchLog.push({ mode, wholeItems: y.wholeItems, exactOutput: y.exactOutput, remainder: y.fractionalOutputRemainder, gameState, clockSec: this.clock });
    this.tray.setReadyCount(this.ready);
    this.d.bus.publish('ProcessingBatchCompleted', {
      stationId: this.stationId,
      mode,
      outputMultiplier: multiplier,
      exactOutput: y.exactOutput,
      wholeItems: y.wholeItems,
      fractionalOutputRemainder: y.fractionalOutputRemainder,
      readyOutputCount: this.ready,
      gameState,
    });
    if (mode === 'background') this.d.audio()?.playBackgroundBatch();
    this.onBatchCompleted(mode, y.wholeItems);
  }

  private fireCues(prev: number, now: number): void {
    const s = this.config.spectacle;
    const cross = (at: number) => prev < at && now >= at;
    if (cross(s.actuatorTravelSec)) this.onCue('actuatorLocked');
    if (cross(s.ventStartSec)) this.onCue('vent');
    if (cross(s.peakSec)) this.onCue('peak');
    if (cross(s.ejectStartSec)) this.onCue('eject');
  }

  private acceptInput(type: RawMaterialType, amount: number, source: 'crate' | 'conveyor' | 'debug'): number {
    if (!this.acceptedInputs.includes(type) || !Number.isInteger(amount) || amount <= 0) return 0;
    this.queue.set(type, (this.queue.get(type) ?? 0) + amount);
    this.d.bus.publish('HopperDeposited', { stationId: this.stationId, material: type, amount, queuedInputCount: this.queuedInputCount, source });
    this.emit();
    return amount;
  }

  /** 컨베이어 자동 유입: 대기 원석이 한 배치를 넘으면 레버 없이 자동 정련 개시. */
  private receiveAutomated(type: RawMaterialType, amount: number): void {
    const accepted = this.acceptInput(type, amount, 'conveyor');
    if (accepted > 0 && this.state === 'IDLE' && this.queuedInputCount >= this.config.rawUnitsPerBatch) {
      this.startBackground(0);
      this.emit();
    }
  }

  private emit(): void {
    const key = `${this.state}|${this.queuedInputCount}|${this.ready}`;
    if (key === this.lastEmit) return;
    this.lastEmit = key;
    this.d.bus.publish('ProcessingStationChanged', { stationId: this.stationId, state: this.state, queuedInputCount: this.queuedInputCount, readyOutputCount: this.ready });
  }

  private actuatorPrompt(): string {
    const cfg = this.config;
    const name = this.actuatorLabels.name;
    if (this.state === 'ACTIVE_SPECTACLE') return `${name} — 가동 중`;
    if (this.state === 'BACKGROUND_RUNNING') return `${name} — 자동 정련 중 (대기 ${this.queuedInputCount})`;
    if (this.queuedInputCount < cfg.rawUnitsPerBatch) return `${name} — 원석 ${cfg.rawUnitsPerBatch}개 필요 (대기 ${this.queuedInputCount})`;
    return this.actuatorLabels.ready;
  }

  private refreshReadout(state: ProcessingCycleState, queued: number, ready: number): void {
    const active = state !== 'IDLE';
    const batches = Math.floor(queued / this.config.rawUnitsPerBatch) + (this.inProcessUnits > 0 ? 1 : 0);
    this.readout.set([
      { text: `${this.readoutCode} // ${state === 'IDLE' ? 'STANDBY' : state === 'ACTIVE_SPECTACLE' ? 'CYCLE' : 'AUTO'}`, color: active ? HEAT : CYAN, size: 0.24 },
      { text: `대기 ${String(queued).padStart(2, '0')}  완성 ${String(ready).padStart(2, '0')}`, color: WHITE, size: 0.3 },
      { text: state === 'BACKGROUND_RUNNING' ? `자동 정련 · 남은 배치 ${batches}` : STATE_KO[state], color: active ? '#FFC9A8' : '#8FE9F5', size: 0.2 },
    ]);
  }

  private buildFeedFlange(spec: StationParts['feedFlange']): void {
    const f = this.frame;
    const [fx, fy, fz] = spec.at;
    const s = spec.side;
    // 호퍼 측면 자석 파이프 플랜지: 짧은 관 + 볼트 플랜지 + 잠금 링
    f.pipe([fx - s * 0.12, fy, fz], [fx + s * 0.1, fy, fz], 0.085, this.m.steel);
    const flange = f.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 24), this.m.darkSteel, [fx + s * 0.12, fy, fz]);
    flange.rotation.z = Math.PI / 2;
    this.flangeRing = new THREE.MeshStandardMaterial({ color: '#3A4048', emissive: '#3A4048', emissiveIntensity: 0.25, roughness: 0.4, toneMapped: false });
    const ring = f.mesh(new THREE.TorusGeometry(0.115, 0.018, 8, 22), this.flangeRing, [fx + s * 0.145, fy, fz], f.group, 'FeedFlangeLockRing');
    ring.rotation.y = Math.PI / 2;
    // 연결되면 보이는 바닥 소켓 ↔ 플랜지 연결 파이프
    const wr = this.d.ctx.config.layout.workshopRight;
    const socket = f.toStationLocal([wr.socketX, 0, f.base.z]);
    const pipe = new THREE.Group();
    pipe.name = 'AutomationFeedPipe';
    const elbow: [number, number, number] = [fx + s * 0.18, socket[1] + 0.12, fz];
    f.pipe([fx + s * 0.18, fy, fz], elbow, 0.07, this.m.steel, pipe);
    f.pipe(elbow, [socket[0], socket[1] + 0.12, socket[2]], 0.07, this.m.steel, pipe);
    pipe.visible = false;
    f.group.add(pipe);
    this.feedPipe = pipe;
    this.refreshFlange();
  }

  private refreshFlange(): void {
    const sock = this.d.floorSocket;
    if (this.flangeRing) {
      const color = sock.isConnected ? CYAN : sock.automationUnlockedState ? WHITE : '#3A4048';
      this.flangeRing.color.set(color);
      this.flangeRing.emissive.set(color);
      this.flangeRing.emissiveIntensity = sock.isConnected ? 2.2 : 0.25;
    }
    if (this.feedPipe) this.feedPipe.visible = sock.isConnected;
  }
}

/** 받침대 윗면 높이 (Step 5 HangarWorkshops 받침대 0.36m와 같다). */
export const PEDESTAL_TOP = 0.36;

/** "고압 용광로 & 주조기" → "고압 용광로" (프롬프트용 짧은 이름). */
export function shortName(displayName: string): string {
  return displayName.split(/[&·]/)[0].trim();
}
