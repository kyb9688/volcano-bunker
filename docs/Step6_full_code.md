# Step 6 생성·수정 파일 전체 코드

우측 2차 가공 공방 3종 (고압 용광로 & 주조기 · 열에너지 추출·압축기 · 화학 정제기) — 투입 호퍼, 2단계 가공 사이클(즉각 연출 → 백그라운드 정련), 소수 나머지 산출 버퍼, 배출 트레이 회수, 자동화 소켓.

| 구분 | 파일 | 줄 수 |
|---|---|---|
| 신규 | `src/Audio/WorkshopProcessingAudio.ts` | 180 |
| 신규 | `src/Bunker/Processing/BaseProcessingStation.ts` | 650 |
| 신규 | `src/Bunker/Processing/ChemicalRefinerStation.ts` | 191 |
| 신규 | `src/Bunker/Processing/FurnaceStation.ts` | 218 |
| 신규 | `src/Bunker/Processing/HopperIntake.ts` | 265 |
| 신규 | `src/Bunker/Processing/OutputTray.ts` | 243 |
| 신규 | `src/Bunker/Processing/ProcessedProducts.ts` | 123 |
| 신규 | `src/Bunker/Processing/ProcessingWorkshop.ts` | 112 |
| 신규 | `src/Bunker/Processing/StationKit.ts` | 179 |
| 신규 | `src/Bunker/Processing/ThermalExtractorStation.ts` | 276 |
| 신규 | `src/Bunker/Processing/WorkshopFx.ts` | 191 |
| 신규 | `src/Core/Formulas/ProcessingFormulas.ts` | 36 |
| 신규 | `src/Data/Configs/ProcessingStationsConfig.ts` | 262 |
| 신규 | `src/Data/Configs/processing_stations.config.json` | 119 |
| 신규 | `src/Debug/Step6WorkshopHarness.ts` | 200 |
| 신규 | `src/Debug/Step6WorkshopVerifier.ts` | 422 |
| 수정 | `src/Bunker/BunkerHangar.ts` | 196 |
| 수정 | `src/Bunker/Carry/CarryItems.ts` | 215 |
| 수정 | `src/Bunker/Carry/CarrySlotController.ts` | 244 |
| 수정 | `src/Bunker/Hangar/HangarKit.ts` | 252 |
| 수정 | `src/Bunker/Hangar/HangarWorkshops.ts` | 275 |
| 수정 | `src/Bunker/Interaction/BunkerHud.ts` | 123 |
| 수정 | `src/Bunker/README.md` | 23 |
| 수정 | `src/Bunker/Recovery/BunkerRecoveryBin.ts` | 308 |
| 수정 | `src/Core/Contracts/ICarryableItem.ts` | 42 |
| 수정 | `src/Core/Contracts/IProcessingStation.ts` | 28 |
| 수정 | `src/Core/Events/GameEvents.ts` | 247 |
| 수정 | `src/Core/Formulas/index.ts` | 7 |
| 수정 | `src/Data/Configs/bunker_hangar.config.json` | 110 |
| 수정 | `src/Data/Configs/index.ts` | 10 |
| 수정 | `src/Data/Models/BunkerInventory.ts` | 116 |
| 수정 | `src/Debug/Step5BunkerVerifier.ts` | 710 |
| 수정 | `src/Debug/runVerifiers.ts` | 19 |
| 수정 | `src/main.ts` | 520 |

## src/Audio/WorkshopProcessingAudio.ts (신규)

````typescript
import type { ProcessingStationsConfig, StationSpectacleConfig } from '../Data/Configs/ProcessingStationsConfig.ts';

/**
 * Step 6 공방 절차적 오디오 (WorkshopProcessingAudio, 외부 에셋 없음). 출력은 AudioBandRouter 입구로 들어간다.
 *  1. playHopperDump(sec)        : 자갈·금속 원석이 철제 호퍼에 쏟아지는 연속 충돌 노이즈 버스트 (0.45초)
 *  2. playFurnaceCycle(timeline) : 무거운 레버 래칫 '철컥' + 저음 연소 럼블 + 고압 증기 '치이익!' 화이트노이즈
 *  3. playThermalSurge(timeline) : 유압 프레스 압축 공명(160Hz → 65Hz) + 전력 서지 차임(880Hz → 1760Hz) + 열전지 배출 '찰칵-팅!'
 *  4. playChemicalRefine(timeline): 슬롯 회전 잠금 '딸깍' + 밴드패스 변조 액체 기포 보글거림(1.6초) + 청록 완료 차임
 *  + playTrayDrop / playCollect / playBackgroundBatch: 트레이 '툭', 자석 흡입 회수, 자동 정련 배치 완료 짧은 신호
 * 모든 시각은 설비 설정의 연출 시간표(spectacle)와 같은 값을 쓴다 → 소리와 화면이 같은 순간에 맞는다.
 */
export class WorkshopProcessingAudio {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly gains: ProcessingStationsConfig['audio'];
  private readonly noise: AudioBuffer;
  private readonly rng: () => number;

  constructor(ctx: BaseAudioContext, destination: AudioNode, gains: ProcessingStationsConfig['audio'], rng: () => number = Math.random) {
    this.ctx = ctx;
    this.gains = gains;
    this.rng = rng;
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(destination);
    const length = Math.floor(ctx.sampleRate * 2.5);
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = rng() * 2 - 1;
  }

  /** 1. 호퍼 투입: 0.45초 동안 크고 작은 돌·금속 조각이 불규칙하게 부딪힌다. */
  playHopperDump(durationSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.hopperGain;
    this.noiseBurst(when, durationSec, 'bandpass', 1800, 0.7, g * 0.45, 0.02);
    const hits = 16;
    for (let i = 0; i < hits; i++) {
      // 앞쪽에 몰렸다가 잦아드는 충돌 분포
      const u = Math.pow(this.rng(), 1.6);
      const at = when + u * durationSec;
      const f = 700 + this.rng() * 2600;
      this.noiseBurst(at, 0.03 + this.rng() * 0.03, 'bandpass', f, 3 + this.rng() * 4, g * (0.35 + this.rng() * 0.5) * (1 - u * 0.6));
      if (i % 3 === 0) this.tone('triangle', 420 + this.rng() * 500, 260, at, 0.002, 0.07, g * 0.25);
    }
  }

  /** 2. 용광로 사이클. */
  playFurnaceCycle(s: StationSpectacleConfig, cycleSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.furnaceGain;
    // 래칫 '철컥': 레버가 내려가는 동안 톱니 3번 + 잠김 한 번
    for (let i = 0; i < 3; i++) this.noiseBurst(when + (i / 3) * s.actuatorTravelSec, 0.025, 'bandpass', 3200, 6, g * 0.5);
    this.tone('square', 260, 140, when + s.actuatorTravelSec, 0.002, 0.12, g * 0.55);
    this.noiseBurst(when + s.actuatorTravelSec, 0.06, 'bandpass', 1400, 2, g * 0.7);
    // 저음 연소 럼블 (대역 규칙 140Hz 하이패스를 지나도 남도록 기음 + 배음)
    const rumbleStart = when + s.actuatorTravelSec;
    const rumbleDur = cycleSec - s.actuatorTravelSec;
    this.tone('sawtooth', 95, 120, rumbleStart, 0.25, rumbleDur, g * 0.3);
    this.tone('triangle', 190, 240, rumbleStart, 0.3, rumbleDur, g * 0.22);
    this.noiseBurst(rumbleStart, rumbleDur, 'lowpass', 420, 0.8, g * 0.5, 0.3);
    // 쇳물 쏟기: 끓는 듯한 중역 잡음
    this.noiseBurst(when + s.processStartSec, s.processEndSec - s.processStartSec, 'bandpass', 900, 1.2, g * 0.35, 0.05);
    // 고압 증기 '치이익!'
    this.noiseBurst(when + s.ventStartSec, s.ventDurationSec, 'highpass', 4200, 0.6, g * 0.85, 0.01);
    this.noiseBurst(when + s.ventStartSec, s.ventDurationSec * 0.7, 'bandpass', 7800, 1.5, g * 0.4, 0.01);
    // 배출 게이트 '덜컥'
    this.tone('triangle', 520, 300, when + s.ejectStartSec, 0.002, 0.1, g * 0.5);
  }

  /** 3. 열추출기 압축 + 전력 서지. */
  playThermalSurge(s: StationSpectacleConfig, pulseTravelSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.thermalGain;
    // 버튼 강타 '쾅'
    this.tone('triangle', 340, 180, when, 0.002, 0.1, g * 0.6);
    this.noiseBurst(when, 0.05, 'bandpass', 2000, 2, g * 0.5);
    // 유압 프레스 압축 공명 160Hz → 65Hz
    const pressDur = s.processEndSec - s.processStartSec;
    this.tone('sawtooth', 160, 65, when + s.processStartSec, 0.08, pressDur, g * 0.5);
    this.tone('sine', 320, 130, when + s.processStartSec, 0.08, pressDur, g * 0.25);
    this.noiseBurst(when + s.processStartSec, pressDur, 'lowpass', 600, 1, g * 0.25, 0.2);
    // 구리 배선 전력 서지 고주파 차임 880Hz → 1760Hz
    this.tone('sine', 880, 1760, when + s.peakSec, 0.005, pulseTravelSec, g * 0.45);
    this.tone('sine', 1320, 2640, when + s.peakSec + 0.04, 0.005, pulseTravelSec * 0.9, g * 0.2);
    this.noiseBurst(when + s.peakSec, 0.12, 'highpass', 5000, 0.7, g * 0.4);
    // 열전지 탄창 배출 '찰칵-팅!'
    this.noiseBurst(when + s.ejectStartSec, 0.025, 'bandpass', 4200, 5, g * 0.7);
    this.tone('triangle', 2400, 2300, when + s.ejectStartSec + 0.07, 0.001, 0.35, g * 0.45);
    this.tone('sine', 3600, 3550, when + s.ejectStartSec + 0.07, 0.001, 0.25, g * 0.2);
  }

  /** 4. 화학 정제. */
  playChemicalRefine(s: StationSpectacleConfig, when = this.ctx.currentTime): void {
    const g = this.gains.chemicalGain;
    // 슬롯 회전 잠금 '딸깍-위잉'
    this.noiseBurst(when, 0.02, 'bandpass', 5200, 6, g * 0.7);
    this.tone('sawtooth', 300, 620, when + 0.02, 0.02, s.actuatorTravelSec, g * 0.2);
    this.noiseBurst(when + s.actuatorTravelSec, 0.03, 'bandpass', 3800, 6, g * 0.6);
    // 액체 기포 보글거림: 밴드패스 중심 주파수를 빠르게 흔든다
    this.bubbles(when + s.ventStartSec, s.ventDurationSec, g * 0.55);
    // 청록 완료 차임 (장3화음 상행)
    [1046.5, 1318.5, 1568].forEach((f, i) => this.tone('sine', f, f, when + s.peakSec + i * 0.07, 0.004, 0.5, g * 0.3));
    // 카트리지 밀려 나옴
    this.noiseBurst(when + s.ejectStartSec, 0.12, 'bandpass', 1500, 1.5, g * 0.4);
  }

  /** 완성품이 트레이에 '툭' 떨어짐. */
  playTrayDrop(metallic: boolean, when = this.ctx.currentTime): void {
    const g = this.gains.trayGain * (0.8 + this.rng() * 0.3);
    const j = 0.9 + this.rng() * 0.2;
    this.tone('triangle', (metallic ? 880 : 640) * j, (metallic ? 620 : 420) * j, when, 0.001, 0.09, g * 0.7);
    this.noiseBurst(when, 0.04, 'bandpass', 2600 * j, 2.5, g * 0.5);
  }

  /** 자석 흡입 회수 (수량이 많을수록 길게). */
  playCollect(amount: number, durationSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.collectGain;
    this.tone('sine', 420, 1400, when, 0.02, durationSec, g * 0.4);
    this.noiseBurst(when, durationSec, 'bandpass', 3000, 1, g * 0.3, 0.05);
    const clinks = Math.min(8, Math.max(1, amount));
    for (let i = 0; i < clinks; i++) this.tone('triangle', 2000 + i * 140, 1900 + i * 140, when + durationSec * (0.55 + (i / clinks) * 0.45), 0.001, 0.08, g * 0.25);
  }

  /** 자동 정련 배치 완료 (멀리서 들리는 짧은 기계음). */
  playBackgroundBatch(when = this.ctx.currentTime): void {
    const g = this.gains.trayGain * 0.6;
    this.tone('triangle', 300, 220, when, 0.005, 0.18, g * 0.5);
    this.noiseBurst(when, 0.2, 'highpass', 3500, 0.7, g * 0.3);
  }

  private bubbles(when: number, duration: number, peak: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 9;
    filter.frequency.setValueAtTime(700, when);
    // 기포가 터질 때마다 공진 주파수가 튄다 (불규칙 계단 변조)
    const steps = Math.round(duration * 26);
    for (let i = 0; i < steps; i++) filter.frequency.setValueAtTime(380 + this.rng() * 1300, when + (i / steps) * duration);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + 0.15);
    env.gain.setValueAtTime(peak, when + duration * 0.75);
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    src.connect(filter).connect(env).connect(this.out);
    src.start(when, this.rng() * 0.5);
    src.stop(when + duration + 0.02);
  }

  private tone(type: OscillatorType, f0: number, f1: number, when: number, attack: number, duration: number, peak: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, when);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + duration);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + attack);
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    osc.connect(env).connect(this.out);
    osc.start(when);
    osc.stop(when + duration + 0.02);
  }

  private noiseBurst(when: number, duration: number, type: BiquadFilterType, freq: number, q: number, peak: number, attack = 0.004): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = duration > this.noise.duration;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + Math.min(attack, duration * 0.3));
    env.gain.setValueAtTime(peak, when + duration * 0.6);
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    src.connect(filter).connect(env).connect(this.out);
    src.start(when, this.rng() * 0.3);
    src.stop(when + duration + 0.02);
  }
}
````

## src/Bunker/Processing/BaseProcessingStation.ts (신규)

````typescript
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
    const flange = f.mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 18), this.m.darkSteel, [fx + s * 0.12, fy, fz]);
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
````

## src/Bunker/Processing/ChemicalRefinerStation.ts (신규)

````typescript
/**
 * ③ 화학 정제기 (ChemicalRefinerStation → CoolantCartridge).
 * 3D 구성: 좌측 분진 카트리지 회전 장착 슬롯(RefinerSlotInteractable) + 그 위 유황 분말 투입 호퍼,
 *          중앙 투명 강화유리 원통 반응 실린더(내부 액체 메시 + 기포 입자), 우측 냉각 카트리지 배출 랙 + 트레이.
 * 2.5초 연출:
 *  0.00~0.35 장착 노즐이 90° 회전하며 잠김 ('딸깍-위잉')
 *  0.35~2.05 실린더 액체 수위가 차오르며 기포가 격렬하게 끓고, 색이 탁한 화산재 회색 #6E6D68 → 맑은 청록 #00E5FF로 부드럽게 보간
 *  2.05~2.50 정제 완료: 액체가 하단 배관으로 빠지고(배관이 청록으로 빛남), 2.2초부터 우측 랙에서 냉각제 카트리지가 밀려 나옴
 */
import * as THREE from 'three';
import { BaseProcessingStation } from './BaseProcessingStation.ts';
import type { StationAnimView, StationDeps, StationParts } from './BaseProcessingStation.ts';
import { phase01, smooth01 } from './StationKit.ts';
import { ParticleEmitter } from './WorkshopFx.ts';

const CYL_BOTTOM = 0.52;
const CYL_HEIGHT = 1.26;
const CYL_RADIUS = 0.34;
const LEVEL_IDLE = 0.12;
const LEVEL_FULL = 0.92;

export class ChemicalRefinerStation extends BaseProcessingStation {
  protected readonly actuatorLabels = { name: '분진 카트리지 슬롯', ready: '[E] 분진 카트리지 회전 결합' } as const;
  protected readonly readoutCode = 'CHEM';

  private nozzle!: THREE.Group;
  private liquid!: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>;
  private drainMaterial!: THREE.MeshStandardMaterial;
  private bubbles!: ParticleEmitter;
  private dustCartridge!: THREE.Group;
  private readonly dirty = new THREE.Color();
  private readonly clean = new THREE.Color();
  private bubbleAcc = 0;
  private levelNow = LEVEL_IDLE;
  private clarity = 0;

  constructor(deps: StationDeps) {
    super(deps, 'CHEM');
    this.dirty.set(this.spectacle.idleColor);
    this.clean.set(this.spectacle.peakColor);
    this.assemble();
  }

  /** 노즐 회전 각도 (도). */
  get nozzleDeg(): number {
    return THREE.MathUtils.radToDeg(this.nozzle.rotation.z);
  }

  /** 실린더 액체 수위 (0~1). */
  get liquidLevel(): number {
    return this.levelNow;
  }

  /** 액체 색 (#RRGGBB) — 회색에서 청록으로 보간. */
  get liquidHex(): string {
    return `#${this.liquid.material.color.getHexString().toUpperCase()}`;
  }

  /** 회색 → 청록 보간 진행도 (0~1). */
  get liquidClarity(): number {
    return this.clarity;
  }

  get bubbleCount(): number {
    return this.bubbles.aliveCount;
  }

  protected build(): StationParts {
    const f = this.frame;
    const m = this.m;
    // 하부 캐비닛
    const cabinet = f.box([1.7, 0.45, 1.2], [0, 0.225, -0.1], m.darkSteel, f.group, 'RefinerCabinet');
    const cabinetCollider = f.collider([1.7, 0.45, 1.2], [0, 0.225, -0.1]);
    f.box([1.74, 0.05, 1.24], [0, 0.45, -0.1], m.hazard);
    // 중앙 투명 강화유리 반응 실린더 + 상하 금속 캡 + 볼트 기둥
    const glass = new THREE.MeshStandardMaterial({ color: '#D8F6FA', transparent: true, opacity: 0.2, roughness: 0.03, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
    f.mesh(new THREE.CylinderGeometry(CYL_RADIUS, CYL_RADIUS, CYL_HEIGHT, 32, 1, true), glass, [0, CYL_BOTTOM + CYL_HEIGHT / 2, 0], f.group, 'ReactionCylinderGlass');
    const capTop = f.mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 28), m.steel, [0, CYL_BOTTOM + CYL_HEIGHT + 0.05, 0], f.group, 'CylinderCapTop');
    f.mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.08, 28), m.steel, [0, CYL_BOTTOM - 0.03, 0]);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      f.pipe([Math.cos(a) * 0.38, CYL_BOTTOM, Math.sin(a) * 0.38], [Math.cos(a) * 0.38, CYL_BOTTOM + CYL_HEIGHT, Math.sin(a) * 0.38], 0.018, m.darkSteel);
    }
    const cylCollider = f.collider([0.84, CYL_HEIGHT + 0.12, 0.84], [0, CYL_BOTTOM + CYL_HEIGHT / 2, 0]);
    // 액체 (밑면 기준으로 늘어나게 원점을 바닥에)
    const liquidGeometry = new THREE.CylinderGeometry(CYL_RADIUS - 0.025, CYL_RADIUS - 0.025, 1, 28);
    liquidGeometry.translate(0, 0.5, 0);
    this.liquid = f.mesh(liquidGeometry, new THREE.MeshStandardMaterial({ color: this.spectacle.idleColor, emissive: this.spectacle.idleColor, emissiveIntensity: 0.05, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.86 }), [0, CYL_BOTTOM + 0.01, 0], f.group, 'ReactionLiquid');
    this.liquid.scale.y = LEVEL_IDLE * CYL_HEIGHT;
    this.bubbles = new ParticleEmitter(200, { color: '#F0FBFF', endColor: '#9EEFFA', sizeMeters: 0.035, additive: false, gravity: 2.5, drag: 1.2, opacity: 0.8 });
    f.group.add(this.bubbles.points);
    // 좌측 분진 카트리지 회전 장착 슬롯 (하우징 + 앞으로 튀어나온 노즐 + T 손잡이 + 꽂힌 분진 카트리지)
    const housing = f.box([0.46, 0.6, 0.52], [-0.62, 0.75, 0.05], m.darkSteel, f.group, 'RefinerSlotHousing');
    f.pipe([-0.39, 0.62, 0.05], [-0.3, 0.62, 0.0], 0.05, m.steel);
    this.nozzle = new THREE.Group();
    this.nozzle.position.set(-0.62, 0.78, 0.33);
    f.group.add(this.nozzle);
    const nozzleBody = f.mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 6), m.steel, [0, 0, 0], this.nozzle, 'RefinerSlotNozzle');
    nozzleBody.rotation.x = Math.PI / 2;
    const handle = f.box([0.34, 0.05, 0.05], [0, 0, 0.08], new THREE.MeshStandardMaterial({ color: '#B3261E', roughness: 0.45, metalness: 0.2 }), this.nozzle, 'RefinerSlotHandle');
    this.dustCartridge = new THREE.Group();
    this.dustCartridge.position.set(0, 0, 0.17);
    this.nozzle.add(this.dustCartridge);
    const dustShell = f.mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.16, 12), new THREE.MeshStandardMaterial({ color: '#C9B23A', roughness: 0.9 }), [0, 0, 0], this.dustCartridge);
    dustShell.rotation.x = Math.PI / 2;
    const slotCollider = f.collider([0.5, 0.64, 0.66], [-0.62, 0.75, 0.12]);
    // 우측 냉각 카트리지 배출 랙 (기둥 + 선반 + 보관 카트리지)
    for (const x of [0.56, 1.04]) for (const z of [-0.3, 0.3]) f.box([0.05, 0.95, 0.05], [x, 0.93, z], m.steel);
    for (const y of [0.6, 0.92, 1.24]) f.box([0.52, 0.03, 0.64], [0.8, y, 0], m.grate);
    const rackCollider = f.collider([0.56, 0.95, 0.66], [0.8, 0.93, 0]);
    // 실린더 → 랙 배수관 (정제 완료 시 청록으로 빛남)
    this.drainMaterial = new THREE.MeshStandardMaterial({ color: '#3A4048', emissive: this.spectacle.peakColor, emissiveIntensity: 0, metalness: 0.7, roughness: 0.35, toneMapped: false });
    f.pipe([0.3, 0.55, 0], [0.62, 0.55, 0], 0.045, this.drainMaterial);
    f.pipe([0.62, 0.55, 0], [0.8, 0.7, 0.05], 0.045, this.drainMaterial);
    // 우측 앞 트레이
    const trayCenter: [number, number, number] = [0.8, 0.22, 0.86];
    const trayBase = f.box([0.6, 0.05, 0.5], [trayCenter[0], 0.195, trayCenter[2]], m.steel, f.group, 'OutputTrayBase');
    for (const [sx, sz, x, z] of [[0.62, 0.03, 0, -0.26], [0.62, 0.03, 0, 0.26], [0.03, 0.52, -0.31, 0], [0.03, 0.52, 0.31, 0]] as const) f.box([sx, 0.08, sz], [trayCenter[0] + x, 0.25, trayCenter[2] + z], m.hazard);
    f.box([0.46, 0.17, 0.4], [trayCenter[0], 0.085, trayCenter[2]], m.darkSteel);
    const trayCollider = f.collider([0.64, 0.3, 0.54], [trayCenter[0], 0.15, trayCenter[2]]);
    // 표시기 받침 (실린더 위)
    f.box([0.06, 0.24, 0.06], [0, CYL_BOTTOM + CYL_HEIGHT + 0.22, -0.05], m.steel);
    return {
      hopper: { mouth: [-0.62, 1.43, 0.05], mouthSize: [0.42, 0.42], depth: 0.36, pourFrom: [0, 0.44] },
      actuator: { collider: slotCollider, meshes: [nozzleBody, handle, housing] },
      body: { colliders: [cabinetCollider, cylCollider, rackCollider], meshes: [cabinet, capTop] },
      tray: { center: trayCenter, size: [0.54, 0.44], gate: [0.8, 0.5, 0.62], collider: trayCollider, meshes: [trayBase] },
      ejectFrom: [0.8, 0.66, 0.05],
      readout: { at: [0, CYL_BOTTOM + CYL_HEIGHT + 0.42, 0.0], size: [0.74, 0.26] },
      feedFlange: { at: [-0.88, 1.25, 0.05], side: -1 },
    };
  }

  protected onSpectacleStart(): void {
    this.d.audio()?.playChemicalRefine(this.spectacle);
  }

  protected animate(dt: number, timeSec: number, v: StationAnimView): void {
    const s = this.spectacle;
    const T = this.config.immediateCycleDurationSec;
    const t = v.spectacleT;
    // ── 노즐 90° 회전 잠금 → 배출 뒤 되돌림 ──
    let turn = 0;
    if (t >= 0) turn = t < s.actuatorTravelSec ? smooth01(t / s.actuatorTravelSec) : 1 - smooth01(phase01(t, s.ejectStartSec, T));
    this.nozzle.rotation.z = THREE.MathUtils.degToRad(s.actuatorTravel) * turn;
    this.dustCartridge.visible = v.inProcess > 0 || v.queued > 0;
    // ── 액체 수위·색 ──
    let level: number;
    let clarity: number;
    let boil: number;
    if (t >= 0) {
      const fill = smooth01(phase01(t, s.processStartSec, s.processEndSec));
      const drain = smooth01(phase01(t, s.peakSec, T));
      level = LEVEL_IDLE + (LEVEL_FULL - LEVEL_IDLE) * fill * (1 - drain * 0.9);
      clarity = smooth01(phase01(t, s.processStartSec, s.peakSec));
      boil = t >= s.ventStartSec && t < s.ventStartSec + s.ventDurationSec ? 1 : 0.1;
    } else if (v.state === 'BACKGROUND_RUNNING') {
      const p = v.backgroundProgress;
      level = LEVEL_IDLE + (LEVEL_FULL - LEVEL_IDLE) * 0.7 * Math.sin(Math.min(1, p) * Math.PI);
      clarity = smooth01(p);
      boil = 0.45;
    } else {
      level = LEVEL_IDLE;
      clarity = 0;
      boil = 0;
    }
    this.levelNow = level;
    this.clarity = clarity;
    this.liquid.scale.y = Math.max(0.01, level * CYL_HEIGHT);
    const mat = this.liquid.material;
    mat.color.copy(this.dirty).lerp(this.clean, clarity);
    mat.emissive.copy(mat.color);
    mat.emissiveIntensity = 0.05 + s.peakEmissiveIntensity * 0.5 * clarity;
    mat.opacity = 0.86 - 0.18 * clarity;
    // ── 배수관: 정제 완료 순간부터 청록으로 흐름 ──
    const draining = t >= s.peakSec && t < T;
    this.drainMaterial.emissiveIntensity = draining ? 2.6 * (0.6 + 0.4 * Math.sin(timeSec * 30)) : 0;
    // ── 기포 ──
    this.bubbleAcc += 160 * boil * dt;
    const n = Math.floor(this.bubbleAcc);
    if (n > 0) {
      this.bubbleAcc -= n;
      const top = level * CYL_HEIGHT;
      this.bubbles.emit(n, { x: 0, y: CYL_BOTTOM + 0.04, z: 0 }, (out) => {
        const a = Math.random() * Math.PI * 2;
        out.set(Math.cos(a) * 0.15 * Math.random(), 0.6 + Math.random() * 1.2 * boil, Math.sin(a) * 0.15 * Math.random());
      }, [0.2, 0.2 + top * 0.55], (CYL_RADIUS - 0.08) * 2);
    }
    this.bubbles.update(dt);
  }
}
````

## src/Bunker/Processing/FurnaceStation.ts (신규)

````typescript
/**
 * ① 고압 용광로 & 주조기 (FurnaceStation → RebuildAlloy).
 * 3D 구성: 상단 개방형 강철 투입 호퍼, 쇳물이 일렁이는 용해로 창, 우측 철제 레버(FurnaceLeverInteractable),
 *          측면 배기관, 하단 주형(Mold) + 배출 게이트, 좌측 경사 철제 배출 트레이.
 * 2.4초 연출 (processing_stations.config.json spectacle):
 *  0.00~0.30 레버 손잡이가 65° 묵직하게 당겨지며 잠김 (래칫)
 *  0.30~0.80 용해로 발광이 어두운 적색 #5A1206 → 눈부신 용융 주황 #FF8A00 (HDR 발광 6.0), 호퍼 위로 붉은 불티
 *  0.80~1.30 용해로 주둥이에서 주형으로 쇳물이 쏟아짐 (주형 윗면이 달아오름)
 *  0.60~2.20 측면 배기관에서 하얀 고압 증기 '치이익!'
 *  2.20~2.40 배출 게이트가 열리고 붉게 달아오른 주괴가 트레이로 툭툭 → 5초 동안 금속 광택으로 식음
 */
import * as THREE from 'three';
import { RawMaterialType } from '../../Data/Enums/index.ts';
import { createRawMaterialGrain } from '../Carry/CarryItems.ts';
import { BaseProcessingStation } from './BaseProcessingStation.ts';
import type { SpectacleCue, StationAnimView, StationDeps, StationParts } from './BaseProcessingStation.ts';
import { phase01, smooth01 } from './StationKit.ts';
import { ParticleEmitter } from './WorkshopFx.ts';

export class FurnaceStation extends BaseProcessingStation {
  protected readonly actuatorLabels = { name: '용광로 레버', ready: '[E] 용광로 레버 당기기' } as const;
  protected readonly readoutCode = 'FURNACE';

  private leverPivot!: THREE.Group;
  private moltenMaterial!: THREE.MeshStandardMaterial;
  private moldMaterial!: THREE.MeshStandardMaterial;
  private stream!: THREE.Mesh;
  private gate!: THREE.Group;
  private glowLight: THREE.PointLight | null = null;
  private sparks!: ParticleEmitter;
  private steam!: ParticleEmitter;
  private charge!: THREE.Group;
  private readonly idle = new THREE.Color();
  private readonly peak = new THREE.Color();
  private sparkAcc = 0;
  private steamAcc = 0;
  private puffT = -1;
  private readonly rest = THREE.MathUtils.degToRad(-22);

  constructor(deps: StationDeps) {
    super(deps, 'FURNACE');
    this.idle.set(this.spectacle.idleColor);
    this.peak.set(this.spectacle.peakColor);
    this.assemble();
  }

  /** 레버 각도 (도, 쉼 = 0, 당김 = actuatorTravel). 검증용. */
  get leverPullDeg(): number {
    return THREE.MathUtils.radToDeg(this.leverPivot.rotation.x - this.rest);
  }

  /** 용해로 창 발광 (색 #RRGGBB, 세기). */
  get moltenGlow(): { hex: string; intensity: number } {
    return { hex: `#${this.moltenMaterial.emissive.getHexString().toUpperCase()}`, intensity: this.moltenMaterial.emissiveIntensity };
  }

  get sparkCount(): number {
    return this.sparks.aliveCount;
  }

  get steamCount(): number {
    return this.steam.aliveCount;
  }

  get pourVisible(): boolean {
    return this.stream.visible;
  }

  protected build(): StationParts {
    const f = this.frame;
    const m = this.m;
    // 본체: 두꺼운 내화 철판 상자 + 리벳 띠
    const bodyMesh = f.box([1.5, 1.3, 1.3], [0, 0.65, -0.15], m.darkSteel, f.group, 'FurnaceBody');
    for (const y of [0.18, 1.2]) f.box([1.54, 0.08, 1.34], [0, y, -0.15], m.steel);
    for (const x of [-0.7, 0.7]) f.box([0.08, 1.26, 1.34], [x, 0.63, -0.15], m.steel);
    const bodyCollider = f.collider([1.5, 1.3, 1.3], [0, 0.65, -0.15]);
    // 용해로 관측창 (쇳물이 일렁이는 HDR 발광 면) + 창틀
    this.moltenMaterial = new THREE.MeshStandardMaterial({ color: '#1A0703', emissive: this.spectacle.idleColor, emissiveIntensity: 0.6, roughness: 0.6, toneMapped: false });
    f.mesh(new THREE.PlaneGeometry(0.62, 0.32), this.moltenMaterial, [0, 0.82, 0.503], f.group, 'MoltenWindow');
    for (const [sx, sy, x, y] of [[0.72, 0.05, 0, 1.0], [0.72, 0.05, 0, 0.64], [0.05, 0.37, -0.335, 0.82], [0.05, 0.37, 0.335, 0.82]] as const) f.box([sx, sy, 0.04], [x, y, 0.515], m.steel);
    // 쇳물 주둥이 → 주형
    f.box([0.16, 0.08, 0.22], [0, 0.6, 0.6], m.steel);
    this.stream = f.mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.2, 10), new THREE.MeshStandardMaterial({ color: '#331000', emissive: this.spectacle.peakColor, emissiveIntensity: 5, toneMapped: false }), [0, 0.47, 0.68], f.group, 'MoltenStream');
    this.stream.visible = false;
    f.box([0.62, 0.22, 0.36], [0, 0.11, 0.74], m.steel, f.group, 'CastingMold');
    this.moldMaterial = new THREE.MeshStandardMaterial({ color: '#2A2520', emissive: this.spectacle.peakColor, emissiveIntensity: 0, roughness: 0.5, toneMapped: false });
    f.mesh(new THREE.PlaneGeometry(0.5, 0.26).rotateX(-Math.PI / 2), this.moldMaterial, [0, 0.222, 0.74]);
    // 배출 게이트 (주형 왼쪽 경첩)
    this.gate = new THREE.Group();
    this.gate.position.set(-0.31, 0.11, 0.9);
    f.group.add(this.gate);
    f.box([0.03, 0.2, 0.32], [0, 0, -0.16], m.stripe, this.gate, 'EjectGate');
    // 측면 배기관 (증기 분출)
    f.pipe([-0.5, 1.3, -0.62], [-0.5, 2.25, -0.62], 0.08, m.steel);
    f.pipe([-0.5, 2.25, -0.62], [-0.85, 2.25, -0.62], 0.07, m.steel);
    f.mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.06, 12), m.darkSteel, [-0.87, 2.25, -0.62]).rotation.z = Math.PI / 2;
    // 우측 철제 레버 (받침 + 축 + 팔 + 붉은 손잡이)
    const leverBase = f.box([0.24, 0.5, 0.32], [0.9, 0.73, 0.25], m.darkSteel, f.group, 'FurnaceLeverBase');
    f.pipe([0.76, 1.0, 0.25], [1.04, 1.0, 0.25], 0.045, m.steel);
    this.leverPivot = new THREE.Group();
    this.leverPivot.position.set(0.9, 1.0, 0.25);
    this.leverPivot.rotation.x = this.rest;
    f.group.add(this.leverPivot);
    const arm = f.box([0.06, 0.62, 0.06], [0, 0.31, 0], m.steel, this.leverPivot, 'FurnaceLeverArm');
    const grip = f.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 12), new THREE.MeshStandardMaterial({ color: '#B3261E', roughness: 0.45, metalness: 0.2 }), [0, 0.64, 0], this.leverPivot, 'FurnaceLeverGrip');
    grip.rotation.z = Math.PI / 2;
    const leverCollider = f.collider([0.32, 0.95, 0.56], [0.92, 1.0, 0.3]);
    // 좌측 경사 배출 트레이 (받침 + 테두리)
    const trayCenter: [number, number, number] = [-0.62, 0.3, 0.8];
    const trayBase = f.box([0.7, 0.05, 0.56], [trayCenter[0], 0.275, trayCenter[2]], m.steel, f.group, 'OutputTrayBase');
    f.box([0.06, 0.27, 0.06], [trayCenter[0] - 0.3, 0.135, trayCenter[2] + 0.22], m.darkSteel);
    f.box([0.06, 0.27, 0.06], [trayCenter[0] + 0.3, 0.135, trayCenter[2] + 0.22], m.darkSteel);
    for (const [sx, sz, x, z] of [[0.72, 0.03, 0, -0.29], [0.72, 0.03, 0, 0.29], [0.03, 0.6, -0.36, 0]] as const) f.box([sx, 0.08, sz], [trayCenter[0] + x, 0.33, trayCenter[2] + z], m.hazard);
    const trayCollider = f.collider([0.74, 0.32, 0.6], [trayCenter[0], 0.16, trayCenter[2]]);
    // 불티·증기 입자 + 용광로 내부 빛
    this.sparks = new ParticleEmitter(220, { color: '#FFD08A', endColor: '#FF4D1A', sizeMeters: 0.05, additive: true, gravity: -6.5, drag: 0.6, opacity: 1 });
    this.steam = new ParticleEmitter(160, { color: '#F4F6F8', endColor: '#C9CED4', sizeMeters: 0.42, additive: false, gravity: 1.2, drag: 1.8, opacity: 0.55 });
    f.group.add(this.sparks.points, this.steam.points);
    if (f.visuals) {
      this.glowLight = new THREE.PointLight(this.spectacle.peakColor, 0, 6, 1.8);
      this.glowLight.position.set(0, 0.85, 0.8);
      f.group.add(this.glowLight);
    }
    // 호퍼 속 원석 더미 (대기 원석이 있을 때 보인다)
    this.charge = new THREE.Group();
    const grain = createRawMaterialGrain(RawMaterialType.VolcanicSlag);
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Mesh(grain.geometry, grain.material);
      g.scale.setScalar(0.07);
      g.position.set(((i % 3) - 1) * 0.12, 1.42 + (i % 2) * 0.03, -0.15 + (Math.floor(i / 3) - 1) * 0.12);
      g.rotation.set(i, i * 2, i * 0.5);
      this.charge.add(g);
    }
    f.group.add(this.charge);
    return {
      hopper: { mouth: [0, 1.78, -0.15], mouthSize: [0.95, 0.95], depth: 0.46, pourFrom: [0, 0.52] },
      actuator: { collider: leverCollider, meshes: [arm, grip, leverBase] },
      body: { colliders: [bodyCollider], meshes: [bodyMesh] },
      tray: { center: [trayCenter[0], 0.3, trayCenter[2]], size: [0.62, 0.5], gate: [-0.32, 0.26, 0.74], collider: trayCollider, meshes: [trayBase] },
      ejectFrom: [0, 0.24, 0.74],
      readout: { at: [0, 1.13, 0.535], size: [0.66, 0.22] },
      feedFlange: { at: [-0.62, 1.55, -0.15], side: -1 },
    };
  }

  protected onSpectacleStart(): void {
    this.d.audio()?.playFurnaceCycle(this.spectacle, this.config.immediateCycleDurationSec);
  }

  protected onCue(cue: SpectacleCue): void {
    if (cue === 'vent') this.steamAcc = 0;
  }

  protected onBatchCompleted(mode: 'immediate' | 'background'): void {
    // 자동 정련 배치마다 짧은 증기 '푸슉'
    if (mode === 'background') this.puffT = 0;
  }

  protected animate(dt: number, timeSec: number, v: StationAnimView): void {
    const s = this.spectacle;
    const T = this.config.immediateCycleDurationSec;
    const t = v.spectacleT;
    // ── 레버: 0.3초에 65° 당겨 잠금 → 배출 뒤 천천히 복귀 ──
    let pull = 0;
    if (t >= 0) pull = t < s.actuatorTravelSec ? easeOutBack(t / s.actuatorTravelSec) : 1 - smooth01(phase01(t, s.ejectStartSec, T));
    this.leverPivot.rotation.x = this.rest + THREE.MathUtils.degToRad(s.actuatorTravel) * pull;
    // ── 용해로 발광 ──
    let heat: number;
    if (t >= 0) {
      const rise = smooth01(phase01(t, s.actuatorTravelSec, s.peakSec));
      const fall = 1 - 0.45 * smooth01(phase01(t, s.ejectStartSec, T));
      heat = (0.15 + 0.85 * rise) * fall;
    } else if (v.state === 'BACKGROUND_RUNNING') heat = 0.45 + 0.12 * Math.sin(timeSec * 3.1) + 0.06 * Math.sin(timeSec * 11.7);
    else heat = v.queued > 0 ? 0.18 : 0.1;
    const flicker = 1 + 0.08 * Math.sin(timeSec * 23) + 0.05 * Math.sin(timeSec * 37);
    this.moltenMaterial.emissive.copy(this.idle).lerp(this.peak, Math.min(1, heat * 1.1));
    this.moltenMaterial.emissiveIntensity = (0.6 + (s.peakEmissiveIntensity - 0.6) * heat) * flicker;
    if (this.glowLight) this.glowLight.intensity = 9 * heat * heat * flicker;
    // ── 쇳물 쏟기 + 주형 달아오름 ──
    const pouring = t >= s.processStartSec && t < s.processEndSec;
    this.stream.visible = pouring || (v.state === 'BACKGROUND_RUNNING' && v.backgroundProgress > 0.35 && v.backgroundProgress < 0.5);
    this.stream.scale.x = this.stream.scale.z = 0.8 + 0.25 * Math.sin(timeSec * 40);
    const moldHeat = t >= 0 ? smooth01(phase01(t, s.processStartSec, s.processEndSec)) * (1 - 0.6 * phase01(t, s.processEndSec, T)) : v.state === 'BACKGROUND_RUNNING' ? 0.4 : 0;
    this.moldMaterial.emissiveIntensity = 3.2 * moldHeat;
    // ── 배출 게이트 ──
    const gateOpen = t >= 0 ? smooth01(phase01(t, s.ejectStartSec, s.ejectStartSec + 0.08)) : 0;
    this.gate.rotation.y = -1.25 * gateOpen;
    // ── 불티 (호퍼 위로 솟구침) ──
    const sparkRate = t >= 0 ? (t >= s.actuatorTravelSec && t < s.processEndSec ? 140 : t >= 0 && t < T ? 18 : 0) : v.state === 'BACKGROUND_RUNNING' ? 12 : 0;
    this.sparkAcc += sparkRate * dt;
    const nSpark = Math.floor(this.sparkAcc);
    if (nSpark > 0) {
      this.sparkAcc -= nSpark;
      this.sparks.emit(nSpark, { x: 0, y: 1.6, z: -0.15 }, (out) => out.set((Math.random() - 0.5) * 1.6, 2.4 + Math.random() * 2.6, (Math.random() - 0.5) * 1.6), [0.45, 1.1], 0.5);
    }
    // ── 고압 증기 (측면 배기관) ──
    const venting = (t >= s.ventStartSec && t < s.ventStartSec + s.ventDurationSec) || (this.puffT >= 0 && this.puffT < 0.35);
    if (this.puffT >= 0) this.puffT = this.puffT + dt > 0.35 ? -1 : this.puffT + dt;
    if (venting) {
      this.steamAcc += (t >= 0 ? 90 : 60) * dt;
      const n = Math.floor(this.steamAcc);
      if (n > 0) {
        this.steamAcc -= n;
        this.steam.emit(n, { x: -0.92, y: 2.25, z: -0.62 }, (out) => out.set(-3.2 - Math.random() * 1.6, 0.4 + Math.random() * 0.9, (Math.random() - 0.5) * 0.9), [0.6, 1.3], 0.08);
      }
    }
    this.sparks.update(dt);
    this.steam.update(dt);
    this.charge.visible = v.queued > 0 || v.inProcess > 0;
  }
}

function easeOutBack(x: number): number {
  const c1 = 1.70158 * 0.6;
  const c3 = c1 + 1;
  const u = Math.min(1, Math.max(0, x));
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
}
````

## src/Bunker/Processing/HopperIntake.ts (신규)

````typescript
/**
 * 투입 호퍼 (HopperInteractable): 원석 바구니를 들고 바라보면 "[E] 원석 투입하기 (종류 · 수량)".
 * - 맞는 원석: 손이 바로 비고(바구니는 회수함 재고에서 빠진다), 바구니가 호퍼 위에서 crateTiltDeg만큼 기울며
 *   원석 알갱이 grainCount개가 중력으로 호퍼 안으로 와르르 쏟아진다. dumpDurationSec(0.45초) 뒤 DepositRawMaterials 호출,
 *   빈 바구니는 소멸한다.
 * - 맞지 않는 원석·석화 파츠: 투입구 테두리가 #FF4D1A로 rejectFlashBlinks번 점멸 + 거부음(운반 슬롯 onDeny) + HopperRejected.
 */
import * as THREE from 'three';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { ProcessingStationsConfig } from '../../Data/Configs/ProcessingStationsConfig.ts';
import type { RawMaterialType } from '../../Data/Enums/index.ts';
import { MATERIAL_DISPLAY_NAMES, RawMaterialCrate, createRawMaterialGrain } from '../Carry/CarryItems.ts';
import { FocusHighlighter, PALETTE } from '../Hangar/HangarKit.ts';
import type { StationFrame } from './StationKit.ts';

/** 경고 점멸 때 테두리 몸통은 어둡게, 발광은 1.1배로: 톤매핑 뒤에도 #FF4D1A 붉은 주황으로 보인다 (세게 하면 노랗게 날아간다). */
const REJECT_BODY = new THREE.Color('#1A0602');
const REJECT_GLOW = 1.1;

export interface HopperLayout {
  /** 호퍼 입구 윗면 중앙 (설비 로컬). */
  readonly mouth: readonly [number, number, number];
  /** 입구 크기 [x, z]. */
  readonly mouthSize: readonly [number, number];
  /** 깔때기 깊이 (입구 → 아래 목). */
  readonly depth: number;
  /** 쏟을 때 바구니가 서는 쪽 (설비 로컬 수평 방향, 사람 쪽). */
  readonly pourFrom: readonly [number, number];
}

export interface HopperDeps {
  readonly frame: StationFrame;
  readonly stationId: string;
  readonly displayName: string;
  readonly accepts: readonly RawMaterialType[];
  readonly layout: HopperLayout;
  readonly cfg: ProcessingStationsConfig['hopper'];
  readonly bus: GameEventBus;
  readonly focusBoost: number;
  readonly bodyMaterial: THREE.Material;
  /** 바구니를 회수함 재고에서 빼고 등록을 푼다. 실제로 빠진 수량. */
  readonly releaseCrate: (crate: RawMaterialCrate) => number;
  /** 연출이 끝난 뒤 설비 대기열에 넣는다. */
  readonly onDeposit: (type: RawMaterialType, amount: number) => void;
  readonly queued: () => number;
  readonly onDumpStart?: () => void;
}

interface Grain {
  readonly mesh: THREE.Mesh;
  readonly vel: THREE.Vector3;
  delay: number;
  alive: boolean;
}

export class HopperIntake implements ICarryReceiver, IInteractable {
  readonly receiverId: string;
  readonly canInteract = false;
  readonly meshes: THREE.Mesh[] = [];
  private readonly d: HopperDeps;
  private readonly rimMaterial: THREE.MeshStandardMaterial;
  private readonly rimBase = new THREE.Color(PALETTE.stripe);
  private readonly rejectColor: THREE.Color;
  private readonly highlight: FocusHighlighter;
  private dump: { crate: RawMaterialCrate; material: RawMaterialType; units: number; t: number; grains: Grain[] } | null = null;
  private flashT = -1;
  private rejectCount = 0;
  private depositCount = 0;

  constructor(deps: HopperDeps) {
    this.d = deps;
    this.receiverId = `${deps.stationId}_Hopper`;
    this.rejectColor = new THREE.Color(deps.cfg.rejectFlashColor);
    const f = deps.frame;
    const [mx, my, mz] = deps.layout.mouth;
    const [w, dz] = deps.layout.mouthSize;
    const depth = deps.layout.depth;
    // 상단 개방형 사각 깔때기: 4각 원뿔대(열린 면) + 철판 두께 테두리
    const funnelMaterial = deps.bodyMaterial.clone();
    funnelMaterial.side = THREE.DoubleSide;
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2 * 0.42, 1, 4, 1, true), funnelMaterial);
    funnel.rotation.y = Math.PI / 4;
    funnel.scale.set(w, depth, dz);
    funnel.position.set(mx, my - depth / 2, mz);
    funnel.name = 'HopperFunnel';
    f.group.add(funnel);
    this.meshes.push(funnel);
    this.rimMaterial = new THREE.MeshStandardMaterial({ color: PALETTE.stripe, emissive: '#000000', emissiveIntensity: 0, roughness: 0.5, metalness: 0.15 });
    const t = 0.05;
    for (const [sx, sz, lx, lz] of [[w + t, t, 0, -dz / 2], [w + t, t, 0, dz / 2], [t, dz + t, -w / 2, 0], [t, dz + t, w / 2, 0]] as const) {
      const rim = f.box([sx, 0.05, sz], [mx + lx, my + 0.025, mz + lz], this.rimMaterial, f.group, 'HopperRim');
      this.meshes.push(rim);
    }
    this.highlight = new FocusHighlighter([funnel], deps.focusBoost);
  }

  /** 투입 연출 진행 중인가. */
  get isDumping(): boolean {
    return this.dump !== null;
  }

  get rejectFlashActive(): boolean {
    return this.flashT >= 0;
  }

  /** 테두리 현재 발광 색 (검증용, #RRGGBB). */
  get rimEmissiveHex(): string {
    return `#${this.rimMaterial.emissive.getHexString().toUpperCase()}`;
  }

  get rejects(): number {
    return this.rejectCount;
  }

  get deposits(): number {
    return this.depositCount;
  }

  /** 지금 쏟아지는 중인 알갱이 수. */
  get fallingGrains(): number {
    return this.dump ? this.dump.grains.filter((g) => g.alive && g.delay <= 0).length : 0;
  }

  get diegeticPromptText(): string {
    const names = this.d.accepts.map((m) => MATERIAL_DISPLAY_NAMES[m]).join('·');
    return `${this.d.displayName} 투입 호퍼 — ${names} 투입 · 대기 ${this.d.queued()}`;
  }

  onFocusEnter(): void {
    this.highlight.set(true);
  }

  onFocusExit(): void {
    this.highlight.set(false);
  }

  interact(): void {
    // 맨손으로는 호퍼를 조작하지 않는다 (원석 바구니를 들고 와 E로 투입)
  }

  canReceive(item: ICarryableItem): { readonly ok: boolean; readonly reason: string } {
    if (item.payload.kind !== 'RawMaterialCrate') return { ok: false, reason: `${this.d.displayName} 호퍼 — 석화 파츠는 넣지 않습니다 (좌측 파츠 복원대로)` };
    if (this.dump) return { ok: false, reason: `${this.d.displayName} 호퍼 — 투입 중입니다` };
    const m = item.payload.material;
    if (!this.d.accepts.includes(m)) {
      const names = this.d.accepts.map((x) => MATERIAL_DISPLAY_NAMES[x]).join('·');
      return { ok: false, reason: `투입 불가 — ${this.d.displayName}는 ${names}만 받습니다 (${MATERIAL_DISPLAY_NAMES[m]} ✕)` };
    }
    return { ok: true, reason: '' };
  }

  receivePrompt(item: ICarryableItem): string {
    if (item.payload.kind !== 'RawMaterialCrate') return '';
    return `[E] 원석 투입하기 (${MATERIAL_DISPLAY_NAMES[item.payload.material]} · ${item.payload.units})`;
  }

  onReceiveDenied(item: ICarryableItem, reason: string): void {
    // 거부 순간 바로 붉은 경고 (점멸은 update가 이어 간다)
    this.flashT = 0;
    this.rimMaterial.color.copy(REJECT_BODY);
    this.rimMaterial.emissive.copy(this.rejectColor);
    this.rimMaterial.emissiveIntensity = REJECT_GLOW;
    this.rejectCount++;
    this.d.bus.publish('HopperRejected', {
      stationId: this.d.stationId,
      material: item.payload.kind === 'RawMaterialCrate' ? item.payload.material : null,
      reason,
    });
  }

  receive(item: ICarryableItem): boolean {
    if (!(item instanceof RawMaterialCrate) || !this.canReceive(item).ok) return false;
    const material = item.material;
    const units = this.d.releaseCrate(item);
    if (units <= 0) return false;
    // 손에서 내려 호퍼 위로: 사람 쪽에서 호퍼 입구 쪽으로 기울어진다
    const f = this.d.frame;
    const [mx, my, mz] = this.d.layout.mouth;
    const [px, pz] = this.d.layout.pourFrom;
    f.group.add(item.visual);
    item.visual.scale.setScalar(1);
    item.visual.position.set(mx + px, my + 0.34, mz + pz);
    item.visual.rotation.set(0, Math.atan2(-px, -pz) + Math.PI, 0, 'YXZ');
    const grains: Grain[] = [];
    // 알갱이 궤적은 Node 검증에서도 같은 규칙으로 돈다 (메시는 화면이 있을 때만 그려질 뿐)
    const look = createRawMaterialGrain(material);
    for (let i = 0; i < this.d.cfg.grainCount; i++) {
      const mesh = new THREE.Mesh(look.geometry, look.material);
      mesh.scale.setScalar(0.035 + ((i * 7) % 5) * 0.006);
      mesh.visible = false;
      f.group.add(mesh);
      grains.push({ mesh, vel: new THREE.Vector3(), delay: (i / this.d.cfg.grainCount) * this.d.cfg.dumpDurationSec * 0.55 + 0.1, alive: true });
    }
    this.dump = { crate: item, material, units, t: 0, grains };
    this.d.onDumpStart?.();
    return true;
  }

  update(dt: number, timeSec: number): void {
    const cfg = this.d.cfg;
    // 거부 점멸: rejectFlashBlinks번 #FF4D1A ↔ 원래 노랑
    if (this.flashT >= 0) {
      this.flashT += dt;
      const u = this.flashT / cfg.rejectFlashDurationSec;
      if (u >= 1) {
        this.flashT = -1;
        this.rimMaterial.color.copy(this.rimBase);
        this.rimMaterial.emissive.set('#000000');
        this.rimMaterial.emissiveIntensity = 0;
      } else {
        const on = Math.cos(u * cfg.rejectFlashBlinks * Math.PI * 2) > -0.2; // 켜진 상태로 시작해 blinks번 깜빡
        this.rimMaterial.color.copy(on ? REJECT_BODY : this.rimBase);
        this.rimMaterial.emissive.copy(on ? this.rejectColor : new THREE.Color('#000000'));
        this.rimMaterial.emissiveIntensity = on ? REJECT_GLOW : 0;
      }
    }
    const dump = this.dump;
    if (!dump) return;
    dump.t += dt;
    const u = Math.min(1, dump.t / cfg.dumpDurationSec);
    const tilt = THREE.MathUtils.degToRad(cfg.crateTiltDeg);
    // 앞쪽 0.3구간에 빠르게 기울고, 남은 시간 동안 털어 내듯 흔들린다
    const e = Math.min(1, u / 0.3);
    const shake = u > 0.3 ? Math.sin(timeSec * 55) * 0.05 * (1 - u) : 0;
    dump.crate.visual.rotation.x = -tilt * (1 - (1 - e) * (1 - e)) + shake;
    const [mx, my, mz] = this.d.layout.mouth;
    const [px, pz] = this.d.layout.pourFrom;
    const lipX = mx + px * 0.35;
    const lipZ = mz + pz * 0.35;
    for (const g of dump.grains) {
      if (!g.alive) continue;
      if (g.delay > 0) {
        g.delay -= dt;
        if (g.delay <= 0) {
          g.mesh.visible = true;
          g.mesh.position.set(lipX + (Math.random() - 0.5) * 0.25, my + 0.3, lipZ + (Math.random() - 0.5) * 0.15);
          g.vel.set(-px * 0.9 + (Math.random() - 0.5) * 0.4, 0.2 + Math.random() * 0.4, -pz * 0.9 + (Math.random() - 0.5) * 0.4);
        }
        continue;
      }
      g.vel.y -= 9.81 * dt;
      g.mesh.position.addScaledVector(g.vel, dt);
      g.mesh.rotation.x += dt * 9;
      g.mesh.rotation.z += dt * 7;
      // 입구 안으로 들어가면 깔때기 벽을 따라 모이며 사라진다
      if (g.mesh.position.y < my) {
        g.vel.x += (mx - g.mesh.position.x) * 30 * dt;
        g.vel.z += (mz - g.mesh.position.z) * 30 * dt;
      }
      if (g.mesh.position.y < my - this.d.layout.depth * 0.8) {
        g.alive = false;
        g.mesh.visible = false;
      }
    }
    if (u >= 1) {
      for (const g of dump.grains) g.mesh.removeFromParent();
      dump.crate.dispose();
      this.dump = null;
      this.depositCount++;
      this.d.onDeposit(dump.material, dump.units);
    }
  }
}
````

## src/Bunker/Processing/OutputTray.ts (신규)

````typescript
/**
 * 배출 트레이 (OutputTray): 완성 재화가 실물 메시로 떨어져 쌓이는 경사진 철제 받침.
 * - ReadyOutputCount에 비례해 최대 maxTrayVisibleItems개까지 격자(가로 × 세로 × 층)로 쌓는다.
 *   새 완성품은 배출구(gate)에서 itemEjectIntervalSec 간격으로 한 개씩 나와 중력 포물선으로 떨어지고 '툭' 작게 튄다.
 * - 초과분은 트레이 위 홀로그램 카운터에 ×N (+초과) 로 표기한다 (팝업 아님).
 * - 회수: 남은 메시가 magnetDurationSec 동안 회수자(사람 손) 쪽으로 빨려 들어가며 작아지고 사라진다.
 */
import * as THREE from 'three';
import type { ProcessingStationsConfig } from '../../Data/Configs/ProcessingStationsConfig.ts';
import type { ProcessedCurrencyType } from '../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { CURRENCY_DISPLAY_NAMES, PRODUCT_SIZE, createProductMesh } from './ProcessedProducts.ts';
import type { ProductMesh } from './ProcessedProducts.ts';
import { DiegeticReadout } from './StationKit.ts';
import type { StationFrame } from './StationKit.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
/** 착지 튐 높이 (m). */
const BOUNCE_METERS = 0.028;

export interface TrayLayout {
  /** 트레이 바닥 윗면 중앙 (설비 로컬). */
  readonly center: readonly [number, number, number];
  /** 바닥 크기 [폭 x, 깊이 z]. */
  readonly size: readonly [number, number];
  /** 완성품이 나오는 배출구 (설비 로컬). */
  readonly gate: readonly [number, number, number];
}

interface TrayItem {
  readonly product: ProductMesh;
  readonly slot: number;
  phase: 'waiting' | 'falling' | 'resting' | 'magnet';
  t: number;
  delay: number;
  heatAge: number;
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  readonly spin: number;
}

export class OutputTray {
  readonly root = new THREE.Group();
  readonly hologram: DiegeticReadout;
  private readonly frame: StationFrame;
  private readonly layout: TrayLayout;
  private readonly currency: ProcessedCurrencyType;
  private readonly maxVisible: number;
  private readonly cfg: ProcessingStationsConfig['tray'];
  private readonly coolSec: number;
  private readonly items: TrayItem[] = [];
  private readonly leaving: TrayItem[] = [];
  private readonly slotPositions: THREE.Vector3[] = [];
  private readonly magnetTarget = new THREE.Vector3();
  private readyCount = 0;
  private landed = 0;
  private readonly onLand: () => void;

  constructor(o: { frame: StationFrame; layout: TrayLayout; currency: ProcessedCurrencyType; maxVisible: number; cfg: ProcessingStationsConfig['tray']; coolSec: number; onLand?: () => void }) {
    this.frame = o.frame;
    this.layout = o.layout;
    this.currency = o.currency;
    this.maxVisible = o.maxVisible;
    this.cfg = o.cfg;
    this.coolSec = o.coolSec;
    this.onLand = o.onLand ?? (() => undefined);
    this.root.name = `OutputTray_${o.currency}`;
    o.frame.group.add(this.root);
    this.computeSlots();
    const [cx, cy, cz] = o.layout.center;
    this.hologram = new DiegeticReadout(o.frame.visuals, 0.62, 0.2, { background: null, hologram: true });
    if (this.hologram.mesh) {
      this.hologram.mesh.position.set(cx, cy + this.stackTopY() + 0.32, cz);
      o.frame.group.add(this.hologram.mesh);
    }
    this.refreshHologram();
  }

  /** 지금 트레이 위(떨어지는 중 포함)에 보이는 메시 수. */
  get visibleItemCount(): number {
    return this.items.length;
  }

  /** 바닥에 내려앉은 메시 수. */
  get restingItemCount(): number {
    return this.items.filter((i) => i.phase === 'resting').length;
  }

  get hologramText(): string {
    return this.hologram.text;
  }

  /** 트레이 중심의 월드 위치 (근접 회수 반경 기준). */
  centerWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.frame.toWorld(this.layout.center, out);
  }

  /** 완성품 수가 바뀌었다: 보이는 메시를 min(ready, max)개로 맞춘다 (새것은 배출구에서 차례로 떨어진다). */
  setReadyCount(ready: number): void {
    this.readyCount = ready;
    const want = Math.min(ready, this.maxVisible);
    let delay = 0;
    while (this.items.length < want) {
      const slot = this.items.length;
      const product = createProductMesh(this.currency);
      const from = new THREE.Vector3(...this.layout.gate);
      product.object.position.copy(from);
      product.object.visible = false;
      this.root.add(product.object);
      this.items.push({ product, slot, phase: 'waiting', t: 0, delay, heatAge: 0, from, to: this.slotPositions[slot].clone(), spin: (slot % 2 ? 1 : -1) * (0.6 + (slot % 3) * 0.25) });
      delay += this.cfg.itemEjectIntervalSec;
    }
    this.refreshHologram();
  }

  /** 자석 흡입 회수 연출. targetWorld = 회수자 손 위치 (없으면 트레이 위쪽). */
  collectAll(targetWorld: THREE.Vector3 | null): number {
    const n = this.items.length;
    if (targetWorld) {
      this.frame.group.updateWorldMatrix(true, false);
      this.magnetTarget.copy(targetWorld);
      this.frame.group.worldToLocal(this.magnetTarget);
    } else {
      const [cx, cy, cz] = this.layout.center;
      this.magnetTarget.set(cx, cy + 1.2, cz);
    }
    for (const item of this.items.splice(0)) {
      item.phase = 'magnet';
      item.t = 0;
      item.product.object.visible = true;
      item.from.copy(item.product.object.position);
      this.leaving.push(item);
    }
    this.readyCount = 0;
    this.refreshHologram();
    return n;
  }

  update(dt: number): void {
    for (const item of this.items) {
      const obj = item.product.object;
      if (item.phase === 'waiting') {
        item.delay -= dt;
        if (item.delay > 0) continue;
        item.phase = 'falling';
        item.t = 0;
        obj.visible = true;
      }
      if (item.phase === 'falling') {
        item.t += dt / this.cfg.itemDropDurationSec;
        const u = Math.min(1, item.t);
        // 배출구에서 미끄러져 나와 중력으로 떨어지는 포물선 (수평은 감속, 수직은 가속)
        const ux = 1 - (1 - u) * (1 - u);
        obj.position.set(item.from.x + (item.to.x - item.from.x) * ux, item.from.y + (item.to.y - item.from.y) * u * u, item.from.z + (item.to.z - item.from.z) * ux);
        obj.rotation.set(0, item.spin * (1 - u), (1 - u) * 0.6 * Math.sign(item.spin));
        if (u >= 1) {
          item.phase = 'resting';
          item.t = 0;
          this.landed++;
          this.onLand();
        }
      } else if (item.phase === 'resting') {
        // 착지 직후 '툭' 하고 작게 튀었다 가라앉는다
        item.t += dt;
        const bounceSec = 0.16;
        const b = item.t < bounceSec ? Math.sin((item.t / bounceSec) * Math.PI) * (1 - item.t / bounceSec) * BOUNCE_METERS : 0;
        obj.position.set(item.to.x, item.to.y + b, item.to.z);
        obj.rotation.set(0, 0, 0);
      }
      // 배출된 순간부터 붉은 열기가 식어 금속 광택으로 (용광로 주괴)
      if (this.coolSec > 0) {
        item.heatAge += dt;
        item.product.setHeat(1 - item.heatAge / this.coolSec);
      }
    }
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const item = this.leaving[i];
      item.t += dt / this.cfg.magnetDurationSec;
      const u = Math.min(1, item.t);
      const e = u * u * u;
      const obj = item.product.object;
      obj.position.lerpVectors(item.from, this.magnetTarget, e);
      obj.position.y += Math.sin(u * Math.PI) * 0.18;
      obj.scale.setScalar(1 - 0.85 * e);
      obj.rotation.y += dt * 9;
      if (u >= 1) {
        obj.removeFromParent();
        this.leaving.splice(i, 1);
      }
    }
  }

  /** 지금까지 바닥에 내려앉은 횟수 (착지 '툭' 검증용). */
  get landedCount(): number {
    return this.landed;
  }

  private refreshHologram(): void {
    const n = this.readyCount;
    const over = Math.max(0, n - this.maxVisible);
    const name = CURRENCY_DISPLAY_NAMES[this.currency];
    this.hologram.set(
      n > 0
        ? [
            { text: `×${n}${over > 0 ? `  (+${over})` : ''}`, color: CYAN, size: 0.5 },
            { text: name, color: '#BFF8FF', size: 0.24 },
          ]
        : [{ text: `${name} 대기`, color: 'rgba(0,229,255,0.35)', size: 0.26 }],
    );
  }

  private stackTopY(): number {
    const h = PRODUCT_SIZE[this.currency][1];
    const perLayer = this.perLayer();
    return Math.ceil(this.maxVisible / perLayer) * h;
  }

  private perLayer(): number {
    const [w, , d] = PRODUCT_SIZE[this.currency];
    const cols = Math.max(1, Math.floor(this.layout.size[0] / (w * 1.12)));
    const rows = Math.max(1, Math.floor(this.layout.size[1] / (d * 1.25)));
    return cols * rows;
  }

  private computeSlots(): void {
    const [w, h, d] = PRODUCT_SIZE[this.currency];
    const [cx, cy, cz] = this.layout.center;
    const cols = Math.max(1, Math.floor(this.layout.size[0] / (w * 1.12)));
    const rows = Math.max(1, Math.floor(this.layout.size[1] / (d * 1.25)));
    const per = cols * rows;
    for (let i = 0; i < this.maxVisible; i++) {
      const layer = Math.floor(i / per);
      const k = i % per;
      const c = k % cols;
      const r = Math.floor(k / cols);
      // 위층은 반 칸 엇갈려 벽돌처럼 쌓는다
      const stagger = layer % 2 ? 0.5 : 0;
      const x = cx - (cols * w * 1.12) / 2 + w * 1.12 * (Math.min(c + stagger, cols - 0.5) + 0.5) - (stagger ? (w * 1.12) / 2 : 0);
      const z = cz - (rows * d * 1.25) / 2 + d * 1.25 * (r + 0.5);
      this.slotPositions.push(new THREE.Vector3(x, cy + h / 2 + layer * h, z));
    }
  }
}
````

## src/Bunker/Processing/ProcessedProducts.ts (신규)

````typescript
/**
 * 가공 재화 3종의 실물 메시 (배출 트레이에 쌓이는 물체).
 *  - RebuildAlloy 재건 합금 주괴: 사다리꼴 금속 블록. 막 나온 주괴는 붉은 열기(#FF4D1A → 0)가 감돌다 금속 광택으로 식는다.
 *  - ThermalCell 고압 열전지: 금속 실린더 + 청록 코어 띠.
 *  - CoolantCartridge 냉각제 카트리지: 짙은 철제 몸체 + 청록 액체 창.
 */
import * as THREE from 'three';
import { ProcessedCurrencyType } from '../../Data/Enums/index.ts';
import type { Vec3Tuple } from '../../Data/Configs/BunkerHangarConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export const CURRENCY_DISPLAY_NAMES: Readonly<Record<ProcessedCurrencyType, string>> = Object.freeze({
  RebuildAlloy: '재건 합금 주괴',
  ThermalCell: '고압 열전지',
  CoolantCartridge: '냉각제 카트리지',
});

const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;

export interface ProductMesh {
  readonly object: THREE.Object3D;
  /** 0 = 완전히 식음, 1 = 막 나온 열기 (주괴만 의미 있음). */
  setHeat(heat01: number): void;
}

/** 트레이에 쌓을 때 쓰는 물체 외곽 크기 (x 폭, y 높이, z 깊이). */
export const PRODUCT_SIZE: Readonly<Record<ProcessedCurrencyType, Vec3Tuple>> = Object.freeze({
  RebuildAlloy: [0.24, 0.08, 0.12] as Vec3Tuple,
  ThermalCell: [0.2, 0.09, 0.09] as Vec3Tuple,
  CoolantCartridge: [0.11, 0.2, 0.11] as Vec3Tuple,
});

const shared = new Map<string, THREE.Material>();
function sharedMaterial(key: string, make: () => THREE.Material): THREE.Material {
  let m = shared.get(key);
  if (!m) {
    m = make();
    shared.set(key, m);
  }
  return m;
}

let ingotGeometry: THREE.BufferGeometry | null = null;

function alloyIngot(): ProductMesh {
  if (!ingotGeometry) {
    // 위가 좁은 사다리꼴 주괴: 상자 윗면 정점을 안쪽으로 모은다
    const [w, h, d] = PRODUCT_SIZE.RebuildAlloy;
    const g = new THREE.BoxGeometry(w, h, d);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0) {
        p.setX(i, p.getX(i) * 0.78);
        p.setZ(i, p.getZ(i) * 0.72);
      }
    }
    g.computeVertexNormals();
    ingotGeometry = g;
  }
  const material = new THREE.MeshStandardMaterial({ color: '#A9AEB5', metalness: 0.92, roughness: 0.28, emissive: HEAT, emissiveIntensity: 0 });
  const mesh = new THREE.Mesh(ingotGeometry, material);
  mesh.name = 'RebuildAlloyIngot';
  return {
    object: mesh,
    setHeat: (heat) => {
      const h = Math.min(1, Math.max(0, heat));
      material.emissiveIntensity = 2.8 * h * h;
      // 식는 동안 거칠고 검붉은 표면 → 매끈한 금속 광택
      material.roughness = 0.28 + 0.3 * h;
      material.color.setRGB(0.66 - 0.25 * h, 0.68 - 0.36 * h, 0.71 - 0.42 * h);
    },
  };
}

function thermalCell(): ProductMesh {
  const [w, , d] = PRODUCT_SIZE.ThermalCell;
  const group = new THREE.Group();
  group.name = 'ThermalCell';
  const steel = sharedMaterial('cellSteel', () => new THREE.MeshStandardMaterial({ color: '#5B626C', metalness: 0.85, roughness: 0.32 }));
  const core = sharedMaterial('cellCore', () => new THREE.MeshStandardMaterial({ color: '#063238', emissive: CYAN, emissiveIntensity: 2.4, roughness: 0.25, toneMapped: false }));
  const cap = sharedMaterial('cellCap', () => new THREE.MeshStandardMaterial({ color: '#2A2E34', metalness: 0.7, roughness: 0.45 }));
  const r = d / 2;
  // 눕힌 실린더 (x축 방향): 양끝 캡 + 몸체 + 가운데 청록 코어 띠
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w * 0.82, 14), steel);
  body.rotation.z = Math.PI / 2;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.04, w * 0.3, 14), core);
  band.rotation.z = Math.PI / 2;
  for (const side of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.8, w * 0.09, 12), cap);
    c.rotation.z = Math.PI / 2;
    c.position.x = side * w * 0.455;
    group.add(c);
  }
  group.add(body, band);
  return { object: group, setHeat: () => undefined };
}

function coolantCartridge(): ProductMesh {
  const [w, h, d] = PRODUCT_SIZE.CoolantCartridge;
  const group = new THREE.Group();
  group.name = 'CoolantCartridge';
  const shell = sharedMaterial('cartShell', () => new THREE.MeshStandardMaterial({ color: '#2B2F36', metalness: 0.7, roughness: 0.42 }));
  const liquid = sharedMaterial('cartLiquid', () => new THREE.MeshStandardMaterial({ color: '#0A4A55', emissive: CYAN, emissiveIntensity: 1.9, roughness: 0.15, toneMapped: false }));
  const stripe = sharedMaterial('cartStripe', () => new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.5, metalness: 0.1 }));
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), shell);
  const window = new THREE.Mesh(new THREE.BoxGeometry(w * 0.5, h * 0.62, d * 1.02), liquid);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.28, w * 0.34, h * 0.12, 10), stripe);
  top.position.y = h * 0.56;
  group.add(body, window, top);
  return { object: group, setHeat: () => undefined };
}

export function createProductMesh(currency: ProcessedCurrencyType): ProductMesh {
  switch (currency) {
    case ProcessedCurrencyType.RebuildAlloy:
      return alloyIngot();
    case ProcessedCurrencyType.ThermalCell:
      return thermalCell();
    default:
      return coolantCartridge();
  }
}
````

## src/Bunker/Processing/ProcessingWorkshop.ts (신규)

````typescript
/**
 * Step 6 우측 2차 가공 공방 조립 (x_local = +8.5m, Step 5 받침대 3개 위).
 *  - 고압 용광로 & 주조기 (z −6.5) · 열에너지 추출·압축기 (z 0) · 화학 정제기 (z +6.5)
 *  - 매 프레임: OutputMultiplier = evaluateOutputMultiplier(baseMultiplier, factorPerLevel, RefineryYield Lv)을 런타임 계산해
 *    세 설비의 tickBackgroundProcessing에 넘긴다 (사람이 어디에 있든, 드론 출격 중이든 항상).
 *  - 근접 회수: 벙커 1인칭 사람이 트레이 중심 collectRadiusMeters(1.2m) 안에 들어오면 자석 흡입 회수.
 *  - 전력 서지: 열추출기 압축 임계 순간의 조명 배율을 격납고 천장 작업등에 넘긴다.
 */
import type * as THREE from 'three';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateOutputMultiplier } from '../../Core/Formulas/ProcessingFormulas.ts';
import type { GameState } from '../../Core/StateMachine/GameState.ts';
import type { ProcessingStationsConfig } from '../../Data/Configs/ProcessingStationsConfig.ts';
import { findStationConfig } from '../../Data/Configs/ProcessingStationsConfig.ts';
import type { BunkerCurrencyInventory } from '../../Data/Models/BunkerInventory.ts';
import type { WorkshopProcessingAudio } from '../../Audio/WorkshopProcessingAudio.ts';
import type { RawMaterialCrate } from '../Carry/CarryItems.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';
import type { ConveyorSocketFlange } from '../Hangar/HangarWorkshops.ts';
import type { BaseProcessingStation, StationDeps } from './BaseProcessingStation.ts';
import { ChemicalRefinerStation } from './ChemicalRefinerStation.ts';
import { FurnaceStation } from './FurnaceStation.ts';
import { ThermalExtractorStation } from './ThermalExtractorStation.ts';

/** 공방이 바깥(사람 리그·운반 슬롯·오디오·업그레이드)에서 받아 오는 값. 없으면 기본값으로 돈다 (Node 검증). */
export interface WorkshopHooks {
  /** RefineryYield 현재 레벨 (기본 1). */
  readonly refineryYieldLevel?: () => number;
  readonly isHoldingItem?: () => boolean;
  readonly audio?: () => WorkshopProcessingAudio | null;
  readonly gameState?: () => GameState | null;
  /** 근접 회수 판정용 사람 위치(월드 발밑)와 자석 목표(손 앞). 벙커 1인칭이 아니면 null. */
  readonly collector?: () => { readonly feet: THREE.Vector3; readonly hand: THREE.Vector3 } | null;
}

export interface ProcessingWorkshopDeps {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  readonly config: ProcessingStationsConfig;
  readonly currencyInventory: BunkerCurrencyInventory;
  readonly sockets: readonly ConveyorSocketFlange[];
  readonly releaseCrate: (crate: RawMaterialCrate) => number;
  readonly deny: () => void;
  readonly hooks: WorkshopHooks;
}

export class ProcessingWorkshop {
  readonly furnace: FurnaceStation;
  readonly thermal: ThermalExtractorStation;
  readonly chemical: ChemicalRefinerStation;
  readonly stations: readonly BaseProcessingStation[];
  private readonly d: ProcessingWorkshopDeps;
  private multiplier = 1;

  constructor(deps: ProcessingWorkshopDeps) {
    this.d = deps;
    const h = deps.hooks;
    const make = (stationId: string, socket: ConveyorSocketFlange): StationDeps => ({
      ctx: deps.ctx,
      shared: deps.config,
      config: findStationConfig(deps.config, stationId),
      bus: deps.bus,
      currencyInventory: deps.currencyInventory,
      floorSocket: socket,
      releaseCrate: deps.releaseCrate,
      isHoldingItem: () => h.isHoldingItem?.() ?? false,
      deny: (reason) => {
        deps.deny();
        deps.bus.publish('BunkerNotice', { text: reason, tone: 'warn' });
      },
      audio: () => h.audio?.() ?? null,
      gameState: () => h.gameState?.() ?? null,
      collectorHand: () => h.collector?.()?.hand ?? null,
    });
    const [s0, s1, s2] = deps.sockets;
    this.furnace = new FurnaceStation(make('furnace_caster', s0));
    this.thermal = new ThermalExtractorStation(make('thermal_extractor', s1));
    this.chemical = new ChemicalRefinerStation(make('chemical_refiner', s2));
    this.stations = [this.furnace, this.thermal, this.chemical];
  }

  station(stationId: string): BaseProcessingStation {
    const s = this.stations.find((x) => x.stationId === stationId);
    if (!s) throw new Error(`가공 설비가 없습니다: ${stationId}`);
    return s;
  }

  /** 이번 프레임에 쓴 정제 배율 (원본 수식 런타임 계산값). */
  get outputMultiplier(): number {
    return this.multiplier;
  }

  /** 천장 작업등 배율 (서지 중 1.45, 평소 1). */
  get lightSurgeMultiplier(): number {
    return Math.max(...this.stations.map((s) => s.lightSurgeMultiplier));
  }

  update(dt: number, timeSec: number): void {
    const cfg = this.d.config;
    const level = this.d.hooks.refineryYieldLevel?.() ?? 1;
    this.multiplier = evaluateOutputMultiplier(cfg.yieldFormula.baseMultiplier, cfg.yieldFormula.factorPerLevel, level);
    for (const s of this.stations) s.update(dt, timeSec, this.multiplier);
    // 근접 회수 (트레이 반경 1.2m)
    const c = this.d.hooks.collector?.();
    if (!c) return;
    for (const s of this.stations) {
      if (s.readyOutputCount <= 0) continue;
      const center = s.trayCenterWorld();
      if (Math.hypot(center.x - c.feet.x, center.z - c.feet.z) <= cfg.tray.collectRadiusMeters) s.collect('proximity');
    }
  }
}
````

## src/Bunker/Processing/StationKit.ts (신규)

````typescript
/**
 * Step 6 가공 설비 조립 공용 도구.
 * - StationFrame: 받침대 위 설비 하나의 로컬 좌표계. 설비 앞면(로컬 +z)이 격납고 중앙(월드 −x)을 보도록 yaw만큼 돌아 있다.
 *   로컬 +x = 설비를 마주 본 사람의 오른쪽(월드 +z). 메시는 그룹 자식으로, Rapier 콜라이더는 같은 변환을 거친 벙커 로컬 좌표로 만든다.
 * - DiegeticReadout: 설비 표면 숫자 LED / 트레이 위 홀로그램 카운터 (캔버스 텍스처, 팝업 아님). Node 검증에서는 글자만 기억한다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Tuple } from '../../Data/Configs/BunkerHangarConfig.ts';
import { fixedBox } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';

export class StationFrame {
  readonly group = new THREE.Group();
  readonly ctx: HangarBuildContext;
  /** 설비 바닥 기준점 (벙커 로컬, 받침대 윗면 중앙). */
  readonly base: THREE.Vector3;
  readonly yaw: number;
  private readonly cos: number;
  private readonly sin: number;

  constructor(ctx: HangarBuildContext, base: THREE.Vector3, yaw: number, name: string) {
    this.ctx = ctx;
    this.base = base.clone();
    this.yaw = yaw;
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
    this.group.name = name;
    this.group.position.copy(base);
    this.group.rotation.y = yaw;
    ctx.root.add(this.group);
  }

  get visuals(): boolean {
    return this.ctx.visuals;
  }

  /** 설비 로컬 → 벙커 로컬 (Three.js Y축 회전과 같은 식). */
  toHangarLocal(local: readonly [number, number, number]): [number, number, number] {
    const [x, y, z] = local;
    return [this.base.x + x * this.cos + z * this.sin, this.base.y + y, this.base.z - x * this.sin + z * this.cos];
  }

  /** 벙커 로컬 → 설비 로컬 (toHangarLocal의 역변환). */
  toStationLocal(hangarLocal: readonly [number, number, number]): [number, number, number] {
    const dx = hangarLocal[0] - this.base.x;
    const dz = hangarLocal[2] - this.base.z;
    return [dx * this.cos - dz * this.sin, hangarLocal[1] - this.base.y, dx * this.sin + dz * this.cos];
  }

  /** 설비 로컬 → 월드. */
  toWorld(local: readonly [number, number, number], out = new THREE.Vector3()): THREE.Vector3 {
    const [x, y, z] = this.toHangarLocal(local);
    return out.set(x + this.ctx.origin.x, y + this.ctx.origin.y, z + this.ctx.origin.z);
  }

  /** 설비 로컬 상자 콜라이더 ('fixture' = 막으면서 시선 질의에 잡힘). */
  collider(size: Vec3Tuple, at: readonly [number, number, number], kind: 'world' | 'fixture' = 'fixture', localYaw = 0): RAPIER.Collider {
    return fixedBox(this.ctx, size, this.toHangarLocal(at), new THREE.Euler(0, this.yaw + localYaw, 0, 'YXZ'), kind);
  }

  mesh<T extends THREE.BufferGeometry, M extends THREE.Material | THREE.Material[]>(geometry: T, material: M, at: readonly [number, number, number], parent: THREE.Object3D = this.group, name?: string): THREE.Mesh<T, M> {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(at[0], at[1], at[2]);
    if (name) m.name = name;
    parent.add(m);
    return m;
  }

  box<M extends THREE.Material>(size: Vec3Tuple, at: readonly [number, number, number], material: M, parent: THREE.Object3D = this.group, name?: string): THREE.Mesh<THREE.BoxGeometry, M> {
    return this.mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material, at, parent, name);
  }

  /** 두 로컬 점을 잇는 원기둥 (배관·레일). */
  pipe(from: readonly [number, number, number], to: readonly [number, number, number], radius: number, material: THREE.Material, parent: THREE.Object3D = this.group, radial = 10): THREE.Mesh {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), radial), material);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
    parent.add(m);
    return m;
  }
}

export interface ReadoutLine {
  readonly text: string;
  readonly color: string;
  /** 판 높이 대비 글자 크기 비율. */
  readonly size: number;
}

/** 설비 표면 LED 표시기·홀로그램 카운터. 같은 내용이면 다시 그리지 않는다. */
export class DiegeticReadout {
  readonly mesh: THREE.Mesh | null;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly texture: THREE.CanvasTexture | null;
  private readonly background: string | null;
  private readonly border: string | null;
  private current = '';
  private lines: readonly ReadoutLine[] = [];

  constructor(visuals: boolean, widthMeters: number, heightMeters: number, opts: { background?: string | null; border?: string | null; hologram?: boolean; pxPerMeter?: number } = {}) {
    this.background = opts.background === undefined ? '#06100F' : opts.background;
    this.border = opts.border ?? null;
    if (!visuals || typeof document === 'undefined') {
      this.mesh = null;
      this.canvas = null;
      this.texture = null;
      return;
    }
    const px = opts.pxPerMeter ?? 420;
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.max(64, Math.round(widthMeters * px));
    this.canvas.height = Math.max(32, Math.round(heightMeters * px));
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const material = opts.hologram
      ? new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide })
      : new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthMeters, heightMeters), material);
    this.mesh.name = opts.hologram ? 'HologramCounter' : 'DiegeticReadout';
  }

  /** 지금 표시 중인 글자 (검증용). */
  get text(): string {
    return this.lines.map((l) => l.text).join(' / ');
  }

  set(lines: readonly ReadoutLine[]): void {
    const key = lines.map((l) => `${l.text}|${l.color}|${l.size}`).join('\n');
    if (key === this.current) return;
    this.current = key;
    this.lines = lines;
    if (!this.canvas || !this.texture) return;
    const g = this.canvas.getContext('2d')!;
    const { width, height } = this.canvas;
    g.clearRect(0, 0, width, height);
    if (this.background) {
      g.fillStyle = this.background;
      g.fillRect(0, 0, width, height);
      // LED 격자 줄무늬
      g.fillStyle = 'rgba(255,255,255,0.03)';
      for (let y = 0; y < height; y += 4) g.fillRect(0, y, width, 1);
    }
    if (this.border) {
      g.strokeStyle = this.border;
      g.lineWidth = Math.max(3, height * 0.04);
      g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, width - g.lineWidth, height - g.lineWidth);
    }
    const total = lines.reduce((s, l) => s + l.size * 1.22, 0);
    let y = ((1 - total) / 2) * height;
    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (const line of lines) {
      const px = Math.round(line.size * height);
      g.font = `700 ${px}px Consolas, "D2Coding", "Malgun Gothic", monospace`;
      g.shadowColor = line.color;
      g.shadowBlur = px * 0.35;
      g.fillStyle = line.color;
      g.fillText(line.text, width / 2, y, width * 0.94);
      y += line.size * 1.22 * height;
    }
    g.shadowBlur = 0;
    this.texture.needsUpdate = true;
  }
}

/** 0~1 구간 보간 진행도 (구간 밖은 0 또는 1). */
export function phase01(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return Math.min(1, Math.max(0, (t - start) / (end - start)));
}

export function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
````

## src/Bunker/Processing/ThermalExtractorStation.ts (신규)

````typescript
/**
 * ② 열에너지 추출·압축기 (ThermalExtractorStation → ThermalCell).
 * 3D 구성: 전면 강화유리 압축 챔버, 상단 대형 유압 프레스 피스톤, 전면 돌출 붉은 링 + 청록 캡 대형 압축 버튼(CompressorButtonInteractable),
 *          좌측 측면 투입 호퍼, 하단 탄창식 배출 슈트,
 *          설비 상단 → 우측 벽면 → 천장 → 벙커 중앙 엑소슈트 도크로 뻗는 굵은 구리 전력 배선 3가닥(ConduitPulseLine).
 * 2.2초 연출:
 *  0.00~0.15 버튼이 깊숙이(0.06m) 눌리며 잠김
 *  0.15~1.25 유압 프레스가 내려와 챔버 속 흑요석·마그마 결정을 짓누르고, 청록·주황 플라즈마 코어가 응축
 *  1.25      압축 임계: 시안 #00E5FF 발광 펄스가 구리 배선을 타고 0.6초 동안 중앙 도크까지 흐르고,
 *            동시에 천장 작업등이 0.5초간 1.45배로 확 밝아졌다 안정화 (WorkshopPowerSurge)
 *  1.85~2.20 하단 배출 슈트에서 청록 코어 고압 열전지가 '찰칵-팅!' 튕겨 나와 트레이에 정렬
 */
import * as THREE from 'three';
import { RawMaterialType } from '../../Data/Enums/index.ts';
import { createRawMaterialGrain } from '../Carry/CarryItems.ts';
import { BaseProcessingStation } from './BaseProcessingStation.ts';
import type { SpectacleCue, StationAnimView, StationDeps, StationParts } from './BaseProcessingStation.ts';
import { phase01, smooth01 } from './StationKit.ts';
import { ConduitPulseLine, ParticleEmitter } from './WorkshopFx.ts';

const PLATE_REST_Y = 1.55;
const PLATE_PRESSED_Y = 0.74;

export class ThermalExtractorStation extends BaseProcessingStation {
  protected readonly actuatorLabels = { name: '압축 버튼', ready: '[E] 압축 버튼 강타' } as const;
  protected readonly readoutCode = 'THERMAL';

  readonly conduits: ConduitPulseLine[] = [];
  private buttonCap!: THREE.Group;
  private piston!: THREE.Group;
  private ores!: THREE.Group;
  private core!: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  private coreLight: THREE.PointLight | null = null;
  private plasma!: ParticleEmitter;
  private junctionLed!: THREE.MeshStandardMaterial;
  private readonly cyan = new THREE.Color();
  private readonly orange = new THREE.Color('#FF8A00');
  private pulseT = -1;
  private pulseGain = 0;
  private plasmaAcc = 0;

  constructor(deps: StationDeps) {
    super(deps, 'THERMAL');
    this.cyan.set(this.spectacle.peakColor);
    this.assemble();
  }

  /** 버튼 눌림 깊이 (m). */
  get buttonDepth(): number {
    return -this.buttonCap.position.z;
  }

  /** 프레스 판 높이 (설비 로컬 y). */
  get pressPlateY(): number {
    return this.piston.position.y;
  }

  get coreScale(): number {
    return this.core.scale.x;
  }

  /** 첫 번째 배선의 펄스 머리 위치 (0~1, 흐르지 않으면 범위 밖). */
  get conduitPulseFront(): number {
    return this.conduits[0]?.pulseFront ?? -1;
  }

  get conduitPulseGain(): number {
    return this.conduits[0]?.pulseGain ?? 0;
  }

  /** 배선 길이 (m). */
  get conduitLengthMeters(): number {
    return this.conduits[0]?.lengthMeters ?? 0;
  }

  protected build(): StationParts {
    const f = this.frame;
    const m = this.m;
    // 하부 기단 + 4 기둥 + 상부 헤드
    const baseMesh = f.box([1.6, 0.5, 1.3], [0, 0.25, -0.1], m.darkSteel, f.group, 'ExtractorBase');
    const baseCollider = f.collider([1.6, 0.5, 1.3], [0, 0.25, -0.1]);
    for (const x of [-0.7, 0.7]) for (const z of [-0.65, 0.45]) f.box([0.12, 1.2, 0.12], [x, 1.1, z], m.steel);
    const headMesh = f.box([1.6, 0.5, 1.3], [0, 1.95, -0.1], m.darkSteel, f.group, 'ExtractorHead');
    const headCollider = f.collider([1.6, 0.5, 1.3], [0, 1.95, -0.1]);
    f.box([1.64, 0.06, 1.34], [0, 1.72, -0.1], m.hazard);
    // 강화유리 압축 챔버 (앞면 개폐식 문틀 + 유리)
    const glass = new THREE.MeshStandardMaterial({ color: '#BFEFF5', transparent: true, opacity: 0.18, roughness: 0.04, metalness: 0, depthWrite: false });
    f.box([1.0, 1.18, 0.86], [0, 1.1, 0.0], glass, f.group, 'CompressionChamberGlass');
    for (const [sx, sy, sz, x, y, z] of [[1.06, 0.05, 0.05, 0, 0.53, 0.44], [1.06, 0.05, 0.05, 0, 1.67, 0.44], [0.05, 1.18, 0.05, -0.52, 1.1, 0.44], [0.05, 1.18, 0.05, 0.52, 1.1, 0.44]] as const) f.box([sx, sy, sz], [x, y, z], m.steel);
    const chamberCollider = f.collider([1.06, 1.18, 0.9], [0, 1.1, 0.0]);
    // 유압 프레스 피스톤 (로드 + 판)
    this.piston = new THREE.Group();
    this.piston.position.set(0, PLATE_REST_Y, 0);
    f.group.add(this.piston);
    f.box([0.86, 0.08, 0.7], [0, 0, 0], m.steel, this.piston, 'PressPlate');
    f.mesh(new THREE.CylinderGeometry(0.075, 0.075, 1.1, 14), new THREE.MeshStandardMaterial({ color: '#C9CED4', metalness: 0.95, roughness: 0.15 }), [0, 0.55, 0], this.piston, 'PressRod');
    // 챔버 속 원석 (흑요석·마그마 결정): 배치가 돌 때 보이고 프레스에 눌려 납작해진다
    this.ores = new THREE.Group();
    this.ores.position.set(0, 0.52, 0);
    f.group.add(this.ores);
    const obs = createRawMaterialGrain(RawMaterialType.RawObsidian);
    const mag = createRawMaterialGrain(RawMaterialType.MagmaCrystal);
    for (let i = 0; i < 6; i++) {
      const src = i % 2 ? mag : obs;
      const ore = new THREE.Mesh(src.geometry, src.material);
      ore.scale.setScalar(0.085 + (i % 3) * 0.012);
      ore.position.set(((i % 3) - 1) * 0.22, 0.09, (Math.floor(i / 3) - 0.5) * 0.25);
      ore.rotation.set(i * 0.7, i * 1.3, 0);
      this.ores.add(ore);
    }
    // 플라즈마 코어 + 내부 빛 + 입자
    this.core = f.mesh(new THREE.SphereGeometry(0.13, 20, 14), new THREE.MeshStandardMaterial({ color: '#022024', emissive: this.spectacle.peakColor, emissiveIntensity: 0, roughness: 0.2, toneMapped: false, transparent: true, opacity: 0.95 }), [0, 0.98, 0], f.group, 'PlasmaCore');
    this.core.scale.setScalar(0.001);
    this.plasma = new ParticleEmitter(140, { color: '#AFFBFF', endColor: '#FF8A00', sizeMeters: 0.045, additive: true, gravity: 0, drag: 3.5, opacity: 1 });
    f.group.add(this.plasma.points);
    if (f.visuals) {
      this.coreLight = new THREE.PointLight(this.spectacle.peakColor, 0, 6, 1.8);
      this.coreLight.position.set(0, 1.0, 0.35);
      f.group.add(this.coreLight);
    }
    // 좌측 측면 투입 호퍼 (받침 기둥 + 챔버로 들어가는 공급관)
    f.box([0.26, 1.06, 0.26], [-1.05, 0.53, 0.0], m.darkSteel);
    f.pipe([-1.05, 1.12, 0], [-0.52, 1.25, 0], 0.07, m.steel);
    f.collider([0.3, 1.06, 0.3], [-1.05, 0.53, 0.0], 'world');
    // 전면 돌출 대형 압축 버튼 (붉은 링 하우징 + 청록 캡)
    const housing = f.box([0.32, 0.86, 0.32], [1.0, 0.43, 0.45], m.darkSteel, f.group, 'CompressorButtonPost');
    // 붉은 링은 얇게 뒤쪽에: 눌린 청록 캡이 링보다 앞에 남아 보인다
    const ring = f.mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.03, 24), new THREE.MeshStandardMaterial({ color: '#B3261E', roughness: 0.4, metalness: 0.3 }), [1.0, 0.95, 0.615], f.group, 'CompressorButtonRing');
    ring.rotation.x = Math.PI / 2;
    this.buttonCap = new THREE.Group();
    this.buttonCap.position.set(0, 0, 0);
    const capHolder = new THREE.Group();
    capHolder.position.set(1.0, 0.95, 0.67);
    f.group.add(capHolder);
    capHolder.add(this.buttonCap);
    const cap = f.mesh(new THREE.CylinderGeometry(0.1, 0.105, 0.08, 24), new THREE.MeshStandardMaterial({ color: '#0B3A40', emissive: this.spectacle.peakColor, emissiveIntensity: 1.2, roughness: 0.3, toneMapped: false }), [0, 0, 0], this.buttonCap, 'CompressorButtonCap');
    cap.rotation.x = Math.PI / 2;
    f.box([0.34, 0.3, 0.06], [1.0, 0.95, 0.57], m.steel);
    const buttonCollider = f.collider([0.36, 1.02, 0.44], [1.0, 0.51, 0.5]);
    // 하단 탄창식 배출 슈트 + 좌측 트레이
    f.box([0.22, 0.14, 0.4], [-0.6, 0.36, 0.62], m.steel, f.group, 'MagazineChute');
    const trayCenter: [number, number, number] = [-0.6, 0.22, 0.9];
    const trayBase = f.box([0.66, 0.05, 0.5], [trayCenter[0], 0.195, trayCenter[2]], m.steel, f.group, 'OutputTrayBase');
    for (const [sx, sz, x, z] of [[0.68, 0.03, 0, -0.26], [0.68, 0.03, 0, 0.26], [0.03, 0.52, -0.34, 0], [0.03, 0.52, 0.34, 0]] as const) f.box([sx, 0.07, sz], [trayCenter[0] + x, 0.25, trayCenter[2] + z], m.hazard);
    f.box([0.5, 0.17, 0.4], [trayCenter[0], 0.085, trayCenter[2]], m.darkSteel);
    const trayCollider = f.collider([0.7, 0.3, 0.54], [trayCenter[0], 0.15, trayCenter[2]]);
    // 구리 전력 배선: 설비 상단 → 우측 벽 → 천장 → 중앙 엑소슈트 도크
    this.buildConduits();
    return {
      hopper: { mouth: [-1.05, 1.48, 0.0], mouthSize: [0.5, 0.5], depth: 0.38, pourFrom: [0, 0.46] },
      actuator: { collider: buttonCollider, meshes: [cap, housing] },
      body: { colliders: [baseCollider, headCollider, chamberCollider], meshes: [baseMesh, headMesh] },
      tray: { center: trayCenter, size: [0.6, 0.44], gate: [-0.6, 0.34, 0.66], collider: trayCollider, meshes: [trayBase] },
      ejectFrom: [-0.6, 0.36, 0.4],
      readout: { at: [0, 1.95, 0.556], size: [0.9, 0.3] },
      feedFlange: { at: [-1.32, 1.3, 0.0], side: -1 },
    };
  }

  private buildConduits(): void {
    const f = this.frame;
    const H = this.d.ctx.config.hangarDimensions;
    const dock = this.d.ctx.config.layout.exosuitDock;
    const wallX = H.widthMeters / 2 - 0.45;
    const ceilY = H.ceilingHeightMeters - 3.1;
    const dropX = dock.position[0] + dock.platformSizeMeters / 2 - 0.6;
    const endY = dock.frameHeightMeters + 0.3;
    const offsets = [0.3, 0.45, 0.6];
    offsets.forEach((xk, k) => {
      const start = f.toHangarLocal([xk, 2.2, -0.55]);
      const hz = start[2];
      const pts: Array<[number, number, number]> = [
        start,
        [start[0], 2.95, hz],
        [wallX, 2.95, hz],
        [wallX, ceilY + k * 0.14, hz],
        [dropX + k * 0.14, ceilY + k * 0.14, hz],
        [dropX + k * 0.14, ceilY + k * 0.14, dock.position[2]],
        [dropX + k * 0.14, endY, dock.position[2]],
      ];
      const local = pts.map((p) => new THREE.Vector3(...f.toStationLocal(p)));
      const line = new ConduitPulseLine(local, 0.045, this.spectacle.peakColor, this.d.shared.powerSurge.pulseWidth);
      f.group.add(line.mesh);
      this.conduits.push(line);
    });
    // 배선 고정 브래킷 (벽면 2m 간격) + 중앙 도크 접속함
    const bracketZ = f.toHangarLocal([0.45, 0, 0])[2];
    for (let y = 4; y < ceilY; y += 2) {
      const at = f.toStationLocal([wallX, y, bracketZ]);
      f.box([0.12, 0.08, 0.5], at, this.m.darkSteel);
    }
    this.junctionLed = new THREE.MeshStandardMaterial({ color: '#0B3A40', emissive: this.spectacle.peakColor, emissiveIntensity: 0.3, toneMapped: false });
    const jAt = f.toStationLocal([dropX + 0.14, endY - 0.18, dock.position[2]]);
    f.box([0.6, 0.32, 0.34], jAt, this.m.steel, f.group, 'DockPowerJunction');
    f.box([0.4, 0.06, 0.36], [jAt[0], jAt[1] + 0.08, jAt[2]], this.junctionLed);
  }

  protected onSpectacleStart(): void {
    this.d.audio()?.playThermalSurge(this.spectacle, this.d.shared.powerSurge.pulseTravelSec);
  }

  protected onCue(cue: SpectacleCue): void {
    if (cue === 'peak') {
      // 압축 임계 순간: 벙커 전체 전력 서지
      this.firePowerSurge();
      this.pulseT = 0;
      this.pulseGain = this.d.shared.powerSurge.pulseGain;
    }
  }

  protected onBatchCompleted(mode: 'immediate' | 'background'): void {
    if (mode === 'background') {
      // 자동 정련 배치는 조명 서지 없이 약한 배선 펄스만
      this.pulseT = 0;
      this.pulseGain = this.d.shared.powerSurge.backgroundPulseGain;
    }
  }

  protected animate(dt: number, timeSec: number, v: StationAnimView): void {
    const s = this.spectacle;
    const T = this.config.immediateCycleDurationSec;
    const t = v.spectacleT;
    // ── 버튼: 0.15초에 깊숙이 눌려 잠김 → 배출 뒤 튀어 오름 ──
    let press = 0;
    if (t >= 0) press = t < s.actuatorTravelSec ? smooth01(t / s.actuatorTravelSec) : 1 - smooth01(phase01(t, s.ejectStartSec, T));
    this.buttonCap.position.z = -s.actuatorTravel * press;
    // ── 프레스: 무겁게 내려와 짓누름 → 임계 뒤 올라감 ──
    let down: number;
    if (t >= 0) {
      const p = phase01(t, s.processStartSec, s.processEndSec);
      down = t < s.peakSec ? p * p * (1.6 - 0.6 * p) : 1 - smooth01(phase01(t, s.peakSec, s.peakSec + 0.6));
    } else if (v.state === 'BACKGROUND_RUNNING') {
      const p = v.backgroundProgress;
      down = p < 0.6 ? smooth01(p / 0.6) : 1 - smooth01((p - 0.6) / 0.4);
    } else down = 0;
    this.piston.position.y = PLATE_REST_Y + (PLATE_PRESSED_Y - PLATE_REST_Y) * down;
    // ── 원석 짓눌림 ──
    this.ores.visible = v.inProcess > 0;
    const plateBottom = this.piston.position.y - 0.04 - this.ores.position.y;
    const squash = Math.min(1, Math.max(0.28, plateBottom / 0.2));
    for (const ore of this.ores.children) ore.scale.y = ore.scale.x * squash;
    // ── 플라즈마 코어 응축 → 임계 섬광 → 소멸 ──
    let charge: number;
    if (t >= 0) charge = t < s.peakSec ? smooth01(phase01(t, s.processStartSec, s.peakSec)) : (1 - smooth01(phase01(t, s.peakSec, s.ejectStartSec))) * 1.0;
    else if (v.state === 'BACKGROUND_RUNNING') charge = 0.35 * Math.max(0, Math.sin(v.backgroundProgress * Math.PI));
    else charge = 0;
    const flash = t >= s.peakSec && t < s.peakSec + 0.15 ? 2.2 : 1;
    const mix = 0.5 + 0.5 * Math.sin(timeSec * 9);
    this.core.material.emissive.copy(this.cyan).lerp(this.orange, mix * 0.55 * (1 - charge * 0.5));
    this.core.material.emissiveIntensity = s.peakEmissiveIntensity * charge * flash;
    this.core.scale.setScalar(Math.max(0.001, 0.25 + 1.35 * charge) * (1 + 0.06 * Math.sin(timeSec * 31)));
    this.core.visible = charge > 0.01;
    if (this.coreLight) this.coreLight.intensity = 7 * charge * flash;
    // ── 플라즈마 입자 ──
    this.plasmaAcc += (charge > 0.05 ? 110 * charge : 0) * dt;
    const n = Math.floor(this.plasmaAcc);
    if (n > 0) {
      this.plasmaAcc -= n;
      this.plasma.emit(n, { x: 0, y: 0.98, z: 0 }, (out) => out.set((Math.random() - 0.5) * 2.4, (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 2), [0.15, 0.35], 0.06);
    }
    this.plasma.update(dt);
    // ── 구리 배선 펄스 (0 → 1을 pulseTravelSec 동안) ──
    const P = this.d.shared.powerSurge;
    if (this.pulseT >= 0) {
      this.pulseT += dt;
      const front = this.pulseT / P.pulseTravelSec;
      const fade = front > 1 ? Math.max(0, 1 - (front - 1) * 3) : 1;
      this.conduits.forEach((c, k) => c.setPulse(front - k * 0.03, this.pulseGain * fade));
      this.junctionLed.emissiveIntensity = 0.3 + (front >= 0.95 ? 4 * fade : 0);
      if (fade <= 0) {
        this.pulseT = -1;
        for (const c of this.conduits) c.setPulse(-1, 0);
      }
    } else this.junctionLed.emissiveIntensity = 0.3 + 0.15 * Math.sin(timeSec * 2);
  }
}
````

## src/Bunker/Processing/WorkshopFx.ts (신규)

````typescript
/**
 * Step 6 공방 시각 효과 (절차적, 외부 에셋 없음).
 * - ParticleEmitter: THREE.Points 고정 크기 풀. 불티(가산 혼합)·고압 증기(반투명)·기포·플라즈마 입자. CPU에서 위치·수명을 갱신한다.
 * - ConduitPulseLine: 굵은 구리 전력 배선 TubeGeometry. 길이 방향 좌표(arc 0~1)를 정점 속성으로 넣고
 *   MeshStandardMaterial 셰이더에 가우스 펄스 발광을 주입한다 → 시안 #00E5FF 펄스가 배선을 타고 흘러간다.
 */
import * as THREE from 'three';

let softDot: THREE.CanvasTexture | null = null;

/** 부드러운 원형 입자 텍스처 (브라우저에서만). */
export function softDotTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (softDot) return softDot;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  softDot = new THREE.CanvasTexture(c);
  softDot.colorSpace = THREE.SRGBColorSpace;
  return softDot;
}

export interface ParticleStyle {
  readonly color: string;
  /** 끝 색 (수명에 따라 보간). 없으면 color 유지. */
  readonly endColor?: string;
  readonly sizeMeters: number;
  readonly additive: boolean;
  /** m/s² (아래로 음수, 증기는 양수 = 떠오름). */
  readonly gravity: number;
  /** 초당 속도 감쇠 계수. */
  readonly drag: number;
  readonly opacity: number;
}

export class ParticleEmitter {
  readonly points: THREE.Points;
  private readonly style: ParticleStyle;
  private readonly capacity: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly colors: Float32Array;
  private readonly c0: THREE.Color;
  private readonly c1: THREE.Color;
  private cursor = 0;
  private alive = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(capacity: number, style: ParticleStyle) {
    this.capacity = capacity;
    this.style = style;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity).fill(1);
    this.colors = new Float32Array(capacity * 4);
    this.c0 = new THREE.Color(style.color);
    this.c1 = new THREE.Color(style.endColor ?? style.color);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.PointsMaterial({
      size: style.sizeMeters,
      map: softDotTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: style.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: !style.additive,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.name = 'WorkshopParticles';
  }

  /** 살아 있는 입자 수 (검증·디버그용). */
  get aliveCount(): number {
    return this.alive;
  }

  /** count개를 origin(부모 로컬)에서 쏜다. velocity(out, i)로 초기 속도를 정한다. */
  emit(count: number, origin: THREE.Vector3Like, velocity: (out: THREE.Vector3, i: number) => void, lifeSec: readonly [number, number], spread = 0): void {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      velocity(this.tmp.set(0, 0, 0), n);
      this.pos[i * 3] = origin.x + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 1] = origin.y + (Math.random() - 0.5) * spread;
      this.pos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * spread;
      this.vel[i * 3] = this.tmp.x;
      this.vel[i * 3 + 1] = this.tmp.y;
      this.vel[i * 3 + 2] = this.tmp.z;
      const l = lifeSec[0] + Math.random() * (lifeSec[1] - lifeSec[0]);
      this.life[i] = l;
      this.maxLife[i] = l;
    }
  }

  update(dt: number): void {
    const s = this.style;
    const damp = Math.exp(-s.drag * dt);
    let alive = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        this.colors[i * 4 + 3] = 0;
        continue;
      }
      this.life[i] -= dt;
      alive++;
      this.vel[i * 3] *= damp;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * damp + s.gravity * dt;
      this.vel[i * 3 + 2] *= damp;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const u = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      this.colors[i * 4] = this.c0.r + (this.c1.r - this.c0.r) * u;
      this.colors[i * 4 + 1] = this.c0.g + (this.c1.g - this.c0.g) * u;
      this.colors[i * 4 + 2] = this.c0.b + (this.c1.b - this.c0.b) * u;
      // 빨리 나타나고 천천히 사라진다
      this.colors[i * 4 + 3] = s.opacity * Math.min(1, u * 8) * (1 - u);
    }
    this.alive = alive;
    const g = this.points.geometry;
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('color').needsUpdate = true;
  }
}

/** 구리 전력 배선 + 시안 발광 펄스 웨이브. */
export class ConduitPulseLine {
  readonly mesh: THREE.Mesh;
  /** 배선 전체 길이 (m). */
  readonly lengthMeters: number;
  private readonly uniforms = {
    uPulseFront: { value: -1 },
    uPulseWidth: { value: 0.07 },
    uPulseGain: { value: 0 },
    uPulseColor: { value: new THREE.Color('#00E5FF') },
  };

  constructor(points: readonly THREE.Vector3[], radius: number, pulseColor: string, pulseWidth: number) {
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 0; i < points.length - 1; i++) path.add(new THREE.LineCurve3(points[i], points[i + 1]));
    this.lengthMeters = path.getLength();
    const segments = Math.max(32, Math.round(this.lengthMeters * 6));
    const geometry = new THREE.TubeGeometry(path, segments, radius, 8, false);
    // 길이 방향 좌표 = TubeGeometry uv.x (0 = 설비 쪽 시작, 1 = 중앙 도크 끝)
    const uv = geometry.getAttribute('uv');
    const arc = new Float32Array(uv.count);
    for (let i = 0; i < uv.count; i++) arc[i] = uv.getX(i);
    geometry.setAttribute('arc', new THREE.BufferAttribute(arc, 1));
    this.uniforms.uPulseColor.value.set(pulseColor);
    this.uniforms.uPulseWidth.value = pulseWidth;
    const material = new THREE.MeshStandardMaterial({ color: '#B87333', metalness: 0.9, roughness: 0.36 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = `attribute float arc;\nvarying float vArc;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvArc = arc;')}`;
      shader.fragmentShader = `uniform float uPulseFront;\nuniform float uPulseWidth;\nuniform float uPulseGain;\nuniform vec3 uPulseColor;\nvarying float vArc;\n${shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\tfloat pulseD = (vArc - uPulseFront) / uPulseWidth;\n\t// 앞머리는 날카롭게, 꼬리는 길게 남는 전류 펄스\n\tfloat pulseTail = vArc < uPulseFront ? exp(-abs(pulseD) * 0.6) * 0.35 : 0.0;\n\ttotalEmissiveRadiance += uPulseColor * uPulseGain * (exp(-pulseD * pulseD) + pulseTail);',
      )}`;
    };
    material.customProgramCacheKey = () => 'ConduitPulseLine';
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'CopperConduit';
  }

  /** front: 펄스 머리 위치 0~1 (범위 밖이면 보이지 않음), gain: 발광 세기. */
  setPulse(front: number, gain: number): void {
    this.uniforms.uPulseFront.value = front;
    this.uniforms.uPulseGain.value = gain;
  }

  get pulseFront(): number {
    return this.uniforms.uPulseFront.value;
  }

  get pulseGain(): number {
    return this.uniforms.uPulseGain.value;
  }
}
````

## src/Core/Formulas/ProcessingFormulas.ts (신규)

````typescript
/**
 * Step 6 2차 가공 산출 수식 (사전 계산 테이블 없음, 매 배치 런타임 계산).
 *  OutputMultiplier(lv) = baseMultiplier * (1 + factorPerLevel * (lv − 1))      ← evaluateLinearMultiplier
 *  exactOutput         = baseOutputPerBatch * OutputMultiplier + fractionalOutputRemainder
 *  wholeItems          = Floor(exactOutput)
 *  fractionalOutputRemainder' = exactOutput − wholeItems
 * 소수 버퍼를 다음 배치로 넘기므로 1.15·1.30 같은 배율도 버림으로 사라지지 않는다 (Lv.3 × 10배치 = 정확히 13개).
 */
import { evaluateLinearMultiplier } from './FormulaEvaluator.ts';

/** 부동소수 누적 오차 보정 (예: 0.3 × 10회 누적이 2.9999…가 되어 한 개를 잃는 경우). */
const YIELD_EPSILON = 1e-9;

export interface BatchYield {
  readonly exactOutput: number;
  readonly wholeItems: number;
  readonly fractionalOutputRemainder: number;
}

/** 정제 배율 (RefineryYield 업그레이드 레벨). */
export function evaluateOutputMultiplier(baseMultiplier: number, factorPerLevel: number, refineryYieldLevel: number): number {
  return evaluateLinearMultiplier(baseMultiplier, factorPerLevel, refineryYieldLevel);
}

/** 배치 1회 산출량: 정수 배출 수와 다음 배치로 넘길 소수 버퍼. */
export function evaluateBatchYield(baseOutputPerBatch: number, outputMultiplier: number, fractionalOutputRemainder: number): BatchYield {
  for (const [name, value] of [['baseOutputPerBatch', baseOutputPerBatch], ['outputMultiplier', outputMultiplier], ['fractionalOutputRemainder', fractionalOutputRemainder]] as const) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`${name}은(는) 0 이상의 유한한 숫자여야 합니다: ${value}`);
  }
  if (fractionalOutputRemainder >= 1) throw new RangeError(`fractionalOutputRemainder는 1 미만이어야 합니다: ${fractionalOutputRemainder}`);
  const exactOutput = baseOutputPerBatch * outputMultiplier + fractionalOutputRemainder;
  const wholeItems = Math.floor(exactOutput + YIELD_EPSILON);
  const remainder = exactOutput - wholeItems;
  // 보정으로 한 개를 올림했으면 남은 버퍼는 0 (음수 잔차 제거)
  return { exactOutput, wholeItems, fractionalOutputRemainder: remainder < YIELD_EPSILON ? 0 : remainder };
}
````

## src/Data/Configs/ProcessingStationsConfig.ts (신규)

````typescript
/**
 * Step 6 벙커 2차 가공 공방 3종 설정 (processing_stations.config.json).
 * 명세 스키마(yieldFormula + stations[]) 그대로에, 연출 타이밍(spectacle)·호퍼·트레이·전력 서지·오디오 값을 덧붙였다.
 * 교차 검증:
 *  - yieldFormula가 stage1.balance.json의 RefineryYield 효과 수식(linearMultiplier 1 / 0.15)과 같은지
 *  - 설비 위치(우측 공방 x + localOffsetFromWorkshop)가 Step 5 격납고 받침대(workshopRight.pedestalZ)와 맞는지
 *  - 즉각 연출 2.2~2.6초, 연출 단계 시각이 사이클 안에 들어가는지, 설비끼리 받는 원석이 겹치지 않는지
 */
import { BULK_RAW_MATERIALS } from '../Enums/index.ts';
import type { ProcessedCurrencyType, RawMaterialType } from '../Enums/index.ts';
import { loadBunkerHangarConfig } from './BunkerHangarConfig.ts';
import type { BunkerHangarConfig, Vec3Tuple } from './BunkerHangarConfig.ts';
import { findUpgrade, loadStage1BalanceConfig } from './ConfigLoader.ts';
import type { Stage1BalanceConfig } from './ConfigSchema.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import rawProcessing from './processing_stations.config.json' with { type: 'json' };

/** 즉각 연출(첫 배치) 허용 범위: 명세 "2.2 ~ 2.6초 안에 즉시 배출". */
export const IMMEDIATE_CYCLE_RANGE_SEC: readonly [number, number] = Object.freeze([2.2, 2.6]);

/**
 * 설비 고유 연출 시간표 (사이클 시작 = 0초). 설비마다 같은 이름을 다른 장면에 쓴다:
 *  - 용광로: 레버 65° 0.3s → 0.8s까지 용융 주황 급상승(peak) → 0.8~1.3s 주형 쏟기(process) → 0.6s부터 1.6s 증기(vent) → 2.2s 배출 게이트
 *  - 열추출기: 버튼 0.06m 0.15s → 0.15~1.25s 프레스 압축(process) → 1.25s 임계(peak) = 배선 펄스·조명 서지(vent 0.6s) → 1.85s 열전지 배출
 *  - 화학 정제기: 노즐 90° 0.35s → 0.35~2.05s 액체 차오름·색 보간(process), 기포(vent 1.7s) → 2.05s 맑은 청록(peak) → 2.2s 카트리지 배출
 */
export interface StationSpectacleConfig {
  readonly actuatorTravelSec: number;
  /** 레버·노즐은 각도(도), 버튼은 눌림 거리(m). */
  readonly actuatorTravel: number;
  readonly processStartSec: number;
  readonly processEndSec: number;
  readonly peakSec: number;
  readonly ventStartSec: number;
  readonly ventDurationSec: number;
  readonly ejectStartSec: number;
  readonly idleColor: string;
  readonly peakColor: string;
  readonly peakEmissiveIntensity: number;
  /** 배출 직후 붉은 열기가 금속 광택으로 식는 시간 (0이면 식는 연출 없음). */
  readonly productCoolDurationSec: number;
}

export interface ProcessingStationConfig {
  readonly stationId: string;
  readonly displayName: string;
  readonly acceptedInputs: readonly RawMaterialType[];
  readonly rawUnitsPerBatch: number;
  readonly baseOutputPerBatch: number;
  readonly outputCurrency: ProcessedCurrencyType;
  readonly immediateCycleDurationSec: number;
  readonly backgroundCycleDurationSec: number;
  readonly maxTrayVisibleItems: number;
  readonly localOffsetFromWorkshop: Vec3Tuple;
  readonly spectacle: StationSpectacleConfig;
}

export interface ProcessingStationsConfig {
  readonly yieldUpgradeId: string;
  readonly yieldFormula: { readonly baseMultiplier: number; readonly factorPerLevel: number };
  readonly stations: readonly ProcessingStationConfig[];
  readonly hopper: {
    readonly dumpDurationSec: number;
    readonly crateTiltDeg: number;
    readonly grainCount: number;
    readonly rejectFlashColor: string;
    readonly rejectFlashDurationSec: number;
    readonly rejectFlashBlinks: number;
  };
  readonly tray: {
    readonly collectRadiusMeters: number;
    readonly magnetDurationSec: number;
    readonly itemDropDurationSec: number;
    readonly itemEjectIntervalSec: number;
  };
  readonly powerSurge: {
    readonly pulseTravelSec: number;
    readonly pulseWidth: number;
    readonly pulseGain: number;
    readonly lightMultiplier: number;
    readonly lightSurgeSec: number;
    readonly lightSettleSec: number;
    readonly backgroundPulseGain: number;
  };
  readonly audio: {
    readonly hopperGain: number;
    readonly furnaceGain: number;
    readonly thermalGain: number;
    readonly chemicalGain: number;
    readonly collectGain: number;
    readonly trayGain: number;
  };
}

/** 명세가 정한 설비 3종 ID (순서 = 우측 공방 받침대 순서). */
export const PROCESSING_STATION_IDS = Object.freeze(['furnace_caster', 'thermal_extractor', 'chemical_refiner'] as const);
export type ProcessingStationId = (typeof PROCESSING_STATION_IDS)[number];

type Json = unknown;
const HEX = /^#[0-9A-Fa-f]{6}$/;

export function parseProcessingStationsConfig(
  raw: Json,
  hangar: BunkerHangarConfig = loadBunkerHangarConfig(),
  balance: Stage1BalanceConfig = loadStage1BalanceConfig(),
): ProcessingStationsConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, 'processing_stations');
  v.literal(r.schemaVersion, 'schemaVersion', 1);
  const pos = (value: Json, path: string) => v.positive(value, path);
  const color = (value: Json, path: string) => {
    const s = v.string(value, path);
    if (s && !HEX.test(s)) v.issues.push(`${path}: #RRGGBB 색이어야 합니다 (현재 ${s})`);
    return s;
  };
  const material = (value: Json, path: string): RawMaterialType => {
    if (typeof value !== 'string' || !(BULK_RAW_MATERIALS as readonly string[]).includes(value)) {
      v.issues.push(`${path}: ${BULK_RAW_MATERIALS.join(' | ')} 중 하나여야 합니다 (석화 파츠는 가공 불가)`);
      return BULK_RAW_MATERIALS[0];
    }
    return value as RawMaterialType;
  };
  const vec3 = (value: Json, path: string): Vec3Tuple => {
    const a = v.array(value, path);
    if (a.length !== 3) v.issues.push(`${path}: [x, y, z] 세 값이어야 합니다`);
    return [v.number(a[0], `${path}[0]`), v.number(a[1], `${path}[1]`), v.number(a[2], `${path}[2]`)];
  };

  const yieldUpgradeId = v.string(r.yieldUpgradeId, 'yieldUpgradeId');
  const yf = v.section(r.yieldFormula, 'yieldFormula');
  const yieldFormula = {
    baseMultiplier: pos(yf.baseMultiplier, 'yieldFormula.baseMultiplier'),
    factorPerLevel: v.number(yf.factorPerLevel, 'yieldFormula.factorPerLevel', 0, 10),
  };

  const stations = v.array(r.stations, 'stations').map((item, i): ProcessingStationConfig => {
    const path = `stations[${i}]`;
    const o = v.section(item, path);
    const sp = v.section(o.spectacle, `${path}.spectacle`);
    const spectacle: StationSpectacleConfig = {
      actuatorTravelSec: pos(sp.actuatorTravelSec, `${path}.spectacle.actuatorTravelSec`),
      actuatorTravel: pos(sp.actuatorTravel, `${path}.spectacle.actuatorTravel`),
      processStartSec: v.number(sp.processStartSec, `${path}.spectacle.processStartSec`, 0),
      processEndSec: pos(sp.processEndSec, `${path}.spectacle.processEndSec`),
      peakSec: pos(sp.peakSec, `${path}.spectacle.peakSec`),
      ventStartSec: v.number(sp.ventStartSec, `${path}.spectacle.ventStartSec`, 0),
      ventDurationSec: pos(sp.ventDurationSec, `${path}.spectacle.ventDurationSec`),
      ejectStartSec: pos(sp.ejectStartSec, `${path}.spectacle.ejectStartSec`),
      idleColor: color(sp.idleColor, `${path}.spectacle.idleColor`),
      peakColor: color(sp.peakColor, `${path}.spectacle.peakColor`),
      peakEmissiveIntensity: v.number(sp.peakEmissiveIntensity, `${path}.spectacle.peakEmissiveIntensity`, 0, 50),
      productCoolDurationSec: v.number(sp.productCoolDurationSec, `${path}.spectacle.productCoolDurationSec`, 0, 60),
    };
    const st: ProcessingStationConfig = {
      stationId: v.string(o.stationId, `${path}.stationId`),
      displayName: v.string(o.displayName, `${path}.displayName`),
      acceptedInputs: v.array(o.acceptedInputs, `${path}.acceptedInputs`).map((m, j) => material(m, `${path}.acceptedInputs[${j}]`)),
      rawUnitsPerBatch: Math.round(v.number(o.rawUnitsPerBatch, `${path}.rawUnitsPerBatch`, 1, 100)),
      baseOutputPerBatch: pos(o.baseOutputPerBatch, `${path}.baseOutputPerBatch`),
      outputCurrency: v.currency(o.outputCurrency, `${path}.outputCurrency`),
      immediateCycleDurationSec: v.number(o.immediateCycleDurationSec, `${path}.immediateCycleDurationSec`, IMMEDIATE_CYCLE_RANGE_SEC[0], IMMEDIATE_CYCLE_RANGE_SEC[1]),
      backgroundCycleDurationSec: pos(o.backgroundCycleDurationSec, `${path}.backgroundCycleDurationSec`),
      maxTrayVisibleItems: Math.round(v.number(o.maxTrayVisibleItems, `${path}.maxTrayVisibleItems`, 1, 64)),
      localOffsetFromWorkshop: vec3(o.localOffsetFromWorkshop, `${path}.localOffsetFromWorkshop`),
      spectacle,
    };
    if (st.acceptedInputs.length === 0) v.issues.push(`${path}.acceptedInputs: 최소 1종이 필요합니다`);
    if (!Number.isInteger(v.number(o.rawUnitsPerBatch, `${path}.rawUnitsPerBatch`))) v.issues.push(`${path}.rawUnitsPerBatch: 정수여야 합니다`);
    const T = st.immediateCycleDurationSec;
    const s = spectacle;
    if (s.actuatorTravelSec >= T) v.issues.push(`${path}: 액추에이터 동작(${s.actuatorTravelSec}s)이 사이클보다 깁니다`);
    if (s.processStartSec >= s.processEndSec || s.processEndSec > T) v.issues.push(`${path}: 공정 구간 ${s.processStartSec}~${s.processEndSec}s가 0~${T}s 안의 순서가 아닙니다`);
    if (s.peakSec > T || s.ventStartSec + s.ventDurationSec > T + 1e-9) v.issues.push(`${path}: 정점·분출 연출이 사이클(${T}s) 밖으로 나갑니다`);
    if (s.ejectStartSec <= s.actuatorTravelSec || s.ejectStartSec >= T) v.issues.push(`${path}: 배출 시작(${s.ejectStartSec}s)은 액추에이터 뒤·사이클 끝 전이어야 합니다`);
    return st;
  });

  const ho = v.section(r.hopper, 'hopper');
  const hopper = {
    dumpDurationSec: pos(ho.dumpDurationSec, 'hopper.dumpDurationSec'),
    crateTiltDeg: v.number(ho.crateTiltDeg, 'hopper.crateTiltDeg', 30, 180),
    grainCount: Math.round(v.number(ho.grainCount, 'hopper.grainCount', 1, 64)),
    rejectFlashColor: color(ho.rejectFlashColor, 'hopper.rejectFlashColor'),
    rejectFlashDurationSec: pos(ho.rejectFlashDurationSec, 'hopper.rejectFlashDurationSec'),
    rejectFlashBlinks: Math.round(v.number(ho.rejectFlashBlinks, 'hopper.rejectFlashBlinks', 1, 10)),
  };
  const tr = v.section(r.tray, 'tray');
  const tray = {
    collectRadiusMeters: pos(tr.collectRadiusMeters, 'tray.collectRadiusMeters'),
    magnetDurationSec: pos(tr.magnetDurationSec, 'tray.magnetDurationSec'),
    itemDropDurationSec: pos(tr.itemDropDurationSec, 'tray.itemDropDurationSec'),
    itemEjectIntervalSec: v.number(tr.itemEjectIntervalSec, 'tray.itemEjectIntervalSec', 0, 2),
  };
  const ps = v.section(r.powerSurge, 'powerSurge');
  const powerSurge = {
    pulseTravelSec: pos(ps.pulseTravelSec, 'powerSurge.pulseTravelSec'),
    pulseWidth: v.number(ps.pulseWidth, 'powerSurge.pulseWidth', 0.001, 1),
    pulseGain: v.number(ps.pulseGain, 'powerSurge.pulseGain', 0, 50),
    lightMultiplier: v.number(ps.lightMultiplier, 'powerSurge.lightMultiplier', 1, 5),
    lightSurgeSec: pos(ps.lightSurgeSec, 'powerSurge.lightSurgeSec'),
    lightSettleSec: pos(ps.lightSettleSec, 'powerSurge.lightSettleSec'),
    backgroundPulseGain: v.number(ps.backgroundPulseGain, 'powerSurge.backgroundPulseGain', 0, 50),
  };
  const au = v.section(r.audio, 'audio');
  const gain = (value: Json, path: string) => v.number(value, path, 0, 1);
  const audio = {
    hopperGain: gain(au.hopperGain, 'audio.hopperGain'),
    furnaceGain: gain(au.furnaceGain, 'audio.furnaceGain'),
    thermalGain: gain(au.thermalGain, 'audio.thermalGain'),
    chemicalGain: gain(au.chemicalGain, 'audio.chemicalGain'),
    collectGain: gain(au.collectGain, 'audio.collectGain'),
    trayGain: gain(au.trayGain, 'audio.trayGain'),
  };

  // ── 교차 규칙 ──
  const ids = stations.map((s) => s.stationId);
  if (ids.join() !== PROCESSING_STATION_IDS.join()) v.issues.push(`stations: ${PROCESSING_STATION_IDS.join(', ')} 3종이 이 순서로 있어야 합니다 (현재 ${ids.join(', ')})`);
  const currencies = new Set(stations.map((s) => s.outputCurrency));
  if (currencies.size !== stations.length) v.issues.push('stations: 설비마다 다른 가공 재화를 만들어야 합니다');
  const seenInputs = new Map<RawMaterialType, string>();
  for (const s of stations) {
    for (const m of s.acceptedInputs) {
      const owner = seenInputs.get(m);
      if (owner && owner !== s.stationId) v.issues.push(`${m}: ${owner}와 ${s.stationId} 두 설비가 같은 원석을 받습니다`);
      seenInputs.set(m, s.stationId);
    }
  }
  // 원본 수식과 RefineryYield 업그레이드 효과 수식 일치
  try {
    const upgrade = findUpgrade(balance, yieldUpgradeId);
    const f = upgrade.effectFormula;
    if (f.kind !== 'linearMultiplier' || f.baseValue !== yieldFormula.baseMultiplier || f.factorPerLevel !== yieldFormula.factorPerLevel) {
      v.issues.push(`yieldFormula(${yieldFormula.baseMultiplier} / ${yieldFormula.factorPerLevel})가 ${yieldUpgradeId} 효과 수식과 다릅니다`);
    }
  } catch (error) {
    v.issues.push(`yieldUpgradeId: ${(error as Error).message}`);
  }
  // Step 5 우측 공방 받침대와 위치 일치 (공방 기준점 = workshopRight.x, z 0)
  const wr = hangar.layout.workshopRight;
  stations.forEach((s, i) => {
    const z = s.localOffsetFromWorkshop[2];
    if (Math.abs(z - (wr.pedestalZ[i] ?? NaN)) > 1e-9) v.issues.push(`stations[${i}].localOffsetFromWorkshop z(${z}) ≠ 격납고 받침대 pedestalZ[${i}](${wr.pedestalZ[i]})`);
    if (Math.abs(s.localOffsetFromWorkshop[0]) > 1e-9 || Math.abs(s.localOffsetFromWorkshop[1]) > 1e-9) v.issues.push(`stations[${i}].localOffsetFromWorkshop: 받침대 위(x·y 오프셋 0)에 서야 합니다`);
  });
  if (tray.collectRadiusMeters >= hangar.humanRig.interaction.reachMeters) v.issues.push('tray.collectRadiusMeters는 시선 상호작용 거리보다 짧아야 합니다');

  v.finish('processing_stations.config.json');
  return deepFreeze({ yieldUpgradeId, yieldFormula, stations, hopper, tray, powerSurge, audio });
}

let cached: ProcessingStationsConfig | null = null;

export function loadProcessingStationsConfig(): ProcessingStationsConfig {
  cached ??= parseProcessingStationsConfig(rawProcessing);
  return cached;
}

export function findStationConfig(config: ProcessingStationsConfig, stationId: string): ProcessingStationConfig {
  const station = config.stations.find((s) => s.stationId === stationId);
  if (!station) throw new Error(`가공 설비 설정이 없습니다: ${stationId}`);
  return station;
}
````

## src/Data/Configs/processing_stations.config.json (신규)

````json
{
  "schemaVersion": 1,
  "yieldUpgradeId": "RefineryYield",
  "yieldFormula": {
    "baseMultiplier": 1.0,
    "factorPerLevel": 0.15
  },
  "stations": [
    {
      "stationId": "furnace_caster",
      "displayName": "고압 용광로 & 주조기",
      "acceptedInputs": ["VolcanicSlag", "CharredScrap"],
      "rawUnitsPerBatch": 3,
      "baseOutputPerBatch": 1,
      "outputCurrency": "RebuildAlloy",
      "immediateCycleDurationSec": 2.4,
      "backgroundCycleDurationSec": 3.5,
      "maxTrayVisibleItems": 24,
      "localOffsetFromWorkshop": [0.0, 0.0, -6.5],
      "spectacle": {
        "actuatorTravelSec": 0.3,
        "actuatorTravel": 65,
        "processStartSec": 0.8,
        "processEndSec": 1.3,
        "peakSec": 0.8,
        "ventStartSec": 0.6,
        "ventDurationSec": 1.6,
        "ejectStartSec": 2.2,
        "idleColor": "#5A1206",
        "peakColor": "#FF8A00",
        "peakEmissiveIntensity": 6.0,
        "productCoolDurationSec": 5.0
      }
    },
    {
      "stationId": "thermal_extractor",
      "displayName": "열에너지 추출·압축기",
      "acceptedInputs": ["RawObsidian", "MagmaCrystal"],
      "rawUnitsPerBatch": 2,
      "baseOutputPerBatch": 1,
      "outputCurrency": "ThermalCell",
      "immediateCycleDurationSec": 2.2,
      "backgroundCycleDurationSec": 3.2,
      "maxTrayVisibleItems": 24,
      "localOffsetFromWorkshop": [0.0, 0.0, 0.0],
      "spectacle": {
        "actuatorTravelSec": 0.15,
        "actuatorTravel": 0.06,
        "processStartSec": 0.15,
        "processEndSec": 1.25,
        "peakSec": 1.25,
        "ventStartSec": 1.25,
        "ventDurationSec": 0.6,
        "ejectStartSec": 1.85,
        "idleColor": "#0A2A30",
        "peakColor": "#00E5FF",
        "peakEmissiveIntensity": 5.0,
        "productCoolDurationSec": 0.0
      }
    },
    {
      "stationId": "chemical_refiner",
      "displayName": "화학 정제기",
      "acceptedInputs": ["SulfurDust"],
      "rawUnitsPerBatch": 2,
      "baseOutputPerBatch": 1,
      "outputCurrency": "CoolantCartridge",
      "immediateCycleDurationSec": 2.5,
      "backgroundCycleDurationSec": 3.8,
      "maxTrayVisibleItems": 16,
      "localOffsetFromWorkshop": [0.0, 0.0, 6.5],
      "spectacle": {
        "actuatorTravelSec": 0.35,
        "actuatorTravel": 90,
        "processStartSec": 0.35,
        "processEndSec": 2.05,
        "peakSec": 2.05,
        "ventStartSec": 0.35,
        "ventDurationSec": 1.7,
        "ejectStartSec": 2.2,
        "idleColor": "#6E6D68",
        "peakColor": "#00E5FF",
        "peakEmissiveIntensity": 2.2,
        "productCoolDurationSec": 0.0
      }
    }
  ],
  "hopper": {
    "dumpDurationSec": 0.45,
    "crateTiltDeg": 118,
    "grainCount": 14,
    "rejectFlashColor": "#FF4D1A",
    "rejectFlashDurationSec": 0.6,
    "rejectFlashBlinks": 3
  },
  "tray": {
    "collectRadiusMeters": 1.2,
    "magnetDurationSec": 0.38,
    "itemDropDurationSec": 0.34,
    "itemEjectIntervalSec": 0.12
  },
  "powerSurge": {
    "pulseTravelSec": 0.6,
    "pulseWidth": 0.07,
    "pulseGain": 7.0,
    "lightMultiplier": 1.45,
    "lightSurgeSec": 0.5,
    "lightSettleSec": 0.35,
    "backgroundPulseGain": 2.2
  },
  "audio": {
    "hopperGain": 0.3,
    "furnaceGain": 0.3,
    "thermalGain": 0.28,
    "chemicalGain": 0.26,
    "collectGain": 0.22,
    "trayGain": 0.16
  }
}
````

## src/Debug/Step6WorkshopHarness.ts (신규)

````typescript
/**
 * Step 6 2차 가공 공방 디버그 하네스.
 * 자동 점검용 API: window.__volcano.workshop
 * 디버그 키 (BUNKER_FPS에서만):
 *  5 공방 설비 앞으로 순간이동 (누를 때마다 용광로 → 열추출기 → 화학 정제기 순환)
 *  Y RefineryYield 레벨 +1 (정제 배율 1.0 + 0.15 × (Lv − 1))
 *  I 시험 원석 바구니 회수함 스폰 (슬래그 15 + 흑요석 6 + 마그마 결정 3 + 유황 분진 6)
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ProcessingStationsConfig } from '../Data/Configs/ProcessingStationsConfig.ts';
import { RawMaterialType } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { UpgradeLevels } from '../Data/Models/UpgradeLevels.ts';
import type { WorkshopProcessingAudio } from '../Audio/WorkshopProcessingAudio.ts';
import type { BunkerHangar } from '../Bunker/BunkerHangar.ts';
import type { CarrySlotController } from '../Bunker/Carry/CarrySlotController.ts';
import type { BunkerHud } from '../Bunker/Interaction/BunkerHud.ts';
import type { BaseProcessingStation } from '../Bunker/Processing/BaseProcessingStation.ts';
import type { HumanBunkerRig } from '../Rigs/Human/HumanBunkerRig.ts';
import type { Step5BunkerHarness } from './Step5BunkerHarness.ts';

export interface Step6HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly hangar: BunkerHangar;
  readonly carry: CarrySlotController;
  readonly human: HumanBunkerRig;
  readonly bunker: Step5BunkerHarness;
  readonly upgrades: UpgradeLevels;
  readonly inventory: BunkerInventory;
  readonly bunkerHud: BunkerHud;
  readonly config: ProcessingStationsConfig;
  readonly audio: () => WorkshopProcessingAudio | null;
}

/** 설비 앞 서는 거리 (설비 앞면에서 격납고 중앙 쪽으로, m). */
export const WORKSHOP_STAND_OFFSET = 2.3;
const r3 = (v: number) => Number(v.toFixed(3));

export class Step6WorkshopHarness {
  readonly log: Array<{ t: number; type: string; detail: string }> = [];
  private readonly d: Step6HarnessDeps;
  private gotoIndex = -1;
  private readonly t0 = performance.now();

  constructor(deps: Step6HarnessDeps) {
    this.d = deps;
    const rec = (type: string, detail: string) => {
      this.log.push({ t: r3((performance.now() - this.t0) / 1000), type, detail });
      if (this.log.length > 400) this.log.splice(0, this.log.length - 400);
    };
    deps.bus.subscribe('HopperDeposited', (e) => rec('HopperDeposited', `${e.stationId} ${e.material}×${e.amount} → 대기 ${e.queuedInputCount} (${e.source})`));
    deps.bus.subscribe('HopperRejected', (e) => rec('HopperRejected', `${e.stationId} ${e.material ?? '-'} · ${e.reason}`));
    deps.bus.subscribe('ProcessingBatchCompleted', (e) => rec('ProcessingBatchCompleted', `${e.stationId} ${e.mode} ×${e.outputMultiplier.toFixed(2)} → ${e.wholeItems}개 (정확 ${e.exactOutput.toFixed(3)}, 나머지 ${e.fractionalOutputRemainder.toFixed(3)}) 완성 ${e.readyOutputCount} · ${e.gameState}`));
    deps.bus.subscribe('ProcessingOutputCollected', (e) => rec('ProcessingOutputCollected', `${e.stationId} ${e.currency} +${e.amount} = ${e.newTotal} (${e.via})`));
    deps.bus.subscribe('BunkerInventoryChanged', (e) => rec('BunkerInventoryChanged', `${e.currency} = ${e.newAmount}`));
    deps.bus.subscribe('WorkshopPowerSurge', (e) => rec('WorkshopPowerSurge', `${e.stationId} ×${e.lightMultiplier}`));
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.installApi();
  }

  update(): void {
    // 이벤트는 구독으로만 기록한다 (폴링 없음)
  }

  get stations(): readonly BaseProcessingStation[] {
    return this.d.hangar.processing.stations;
  }

  /** i번째 설비 앞에 서서 설비를 바라본다. */
  gotoStation(i: number, pitchDeg = -12, offset = WORKSHOP_STAND_OFFSET): boolean {
    const s = this.stations[i];
    if (!s) return false;
    const base = s.frame.base;
    return this.d.bunker.teleport(base.x - offset, base.z, -90, pitchDeg);
  }

  spawnTestCrates(): void {
    const inv = this.d.inventory;
    inv.depositToBin(RawMaterialType.VolcanicSlag, 15);
    inv.depositToBin(RawMaterialType.RawObsidian, 6);
    inv.depositToBin(RawMaterialType.MagmaCrystal, 3);
    inv.depositToBin(RawMaterialType.SulfurDust, 6);
    this.d.hangar.bin.reconcile('normal');
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat || this.d.gsm.current !== GameState.BUNKER_FPS) return;
    switch (e.code) {
      case 'Digit5': {
        this.gotoIndex = (this.gotoIndex + 1) % this.stations.length;
        this.gotoStation(this.gotoIndex);
        this.notice(`공방: ${this.stations[this.gotoIndex].config.displayName}`);
        break;
      }
      case 'KeyY': {
        const lv = this.d.upgrades.increase('RefineryYield');
        this.notice(`RefineryYield Lv.${lv} — 정제 배율 ×${this.d.hangar.processing.outputMultiplier.toFixed(2)} (다음 프레임 반영)`);
        break;
      }
      case 'KeyI':
        this.spawnTestCrates();
        this.notice('시험 원석: 슬래그 15 · 흑요석 6 · 마그마 결정 3 · 유황 분진 6');
        break;
      default:
    }
  }

  private notice(text: string): void {
    this.d.bus.publish('BunkerNotice', { text, tone: 'info' });
  }

  private snapshot(s: BaseProcessingStation): Record<string, unknown> {
    const tray = s.outputTray;
    const hop = s.hopperIntake;
    return {
      id: s.stationId,
      state: s.cycleState,
      queued: s.queuedInputCount,
      inProcess: s.inProcessCount,
      ready: s.readyOutputCount,
      produced: s.totalProduced,
      remainder: r3(s.fractionalOutputRemainder),
      spectacleT: r3(s.spectacleElapsed),
      multiplier: r3(s.lastOutputMultiplier),
      tray: { visible: tray.visibleItemCount, resting: tray.restingItemCount, hologram: tray.hologramText, landed: tray.landedCount },
      hopper: { dumping: hop.isDumping, rejectFlash: hop.rejectFlashActive, rim: hop.rimEmissiveHex, rejects: hop.rejects, deposits: hop.deposits, grains: hop.fallingGrains },
      readout: s.readoutText,
      flangeRing: s.flangeRingHex,
      connected: s.isConnected,
      ejecting: s.ejecting,
      batches: s.batchLog.map((b) => `${b.mode}:${b.wholeItems}@${b.gameState}`),
    };
  }

  private installApi(): void {
    const d = this.d;
    const P = d.hangar.processing;
    const api = {
      stations: () => this.stations.map((s) => this.snapshot(s)),
      station: (id: string) => this.snapshot(P.station(id)),
      fx: () => ({
        furnace: { leverDeg: r3(P.furnace.leverPullDeg), molten: P.furnace.moltenGlow, sparks: P.furnace.sparkCount, steam: P.furnace.steamCount, pour: P.furnace.pourVisible },
        thermal: {
          buttonDepth: r3(P.thermal.buttonDepth),
          plateY: r3(P.thermal.pressPlateY),
          core: r3(P.thermal.coreScale),
          pulseFront: r3(P.thermal.conduitPulseFront),
          pulseGain: r3(P.thermal.conduitPulseGain),
          conduitMeters: r3(P.thermal.conduitLengthMeters),
          surge: r3(d.hangar.workLightSurge),
        },
        chemical: { nozzleDeg: r3(P.chemical.nozzleDeg), level: r3(P.chemical.liquidLevel), hex: P.chemical.liquidHex, clarity: r3(P.chemical.liquidClarity), bubbles: P.chemical.bubbleCount },
      }),
      goto: (i: number, pitchDeg?: number, offset?: number) => this.gotoStation(i, pitchDeg, offset),
      /** 설비 로컬 점을 월드로 (시선 맞추기용). */
      worldOf: (id: string, local: [number, number, number]) => {
        const w = P.station(id).frame.toWorld(local);
        return { x: r3(w.x), y: r3(w.y), z: r3(w.z) };
      },
      lookAtStationLocal: (id: string, local: [number, number, number]) => {
        const w = P.station(id).frame.toWorld(local);
        const eye = new THREE.Vector3();
        d.human.getCameraAnchor().node.getWorldPosition(eye);
        const v = w.sub(eye);
        d.human.setLook(Math.atan2(-v.x, -v.z), Math.atan2(v.y, Math.hypot(v.x, v.z)));
        return true;
      },
      deposit: (id: string, type: RawMaterialType, n: number) => P.station(id).depositRawMaterials(type, n),
      trigger: (id: string) => P.station(id).triggerPhysicalCycle(),
      collect: (id: string) => P.station(id).collectReadyOutput(),
      attachFeed: (id: string) => {
        const s = P.station(id);
        s.setAutomationUnlocked(true);
        return s.tryAttachAutomationFeed(`${id}_DebugFeed`);
      },
      pushFeed: (id: string, type: RawMaterialType, n: number) => P.station(id).pushAutomatedInput(type, n),
      spawnCrates: () => this.spawnTestCrates(),
      /** 회수함에서 해당 원석 바구니를 바로 든다 (호퍼 투입 시연용). */
      pickCrate: (type: RawMaterialType) => {
        const crate = d.hangar.bin.allCrates.find((c) => c.material === type && !c.isDisposed && c.units > 0);
        return crate ? d.carry.pickUp(crate) : false;
      },
      holding: () => d.carry.heldItem?.carryKind ?? null,
      setYield: (lv: number) => d.upgrades.setLevel('RefineryYield', lv),
      yieldLevel: () => d.upgrades.levelOf('RefineryYield'),
      multiplier: () => P.outputMultiplier,
      currency: () => d.inventory.currencySnapshot(),
      wallet: () => d.bunkerHud.walletText,
      audioReady: () => d.audio() !== null,
      log: (type?: string) => (type ? this.log.filter((e) => e.type === type) : this.log.slice(-40)),
      clearLog: () => void this.log.splice(0),
    };
    const w = window as unknown as { __volcano?: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), workshop: api };
  }
}
````

## src/Debug/Step6WorkshopVerifier.ts (신규)

````typescript
/**
 * Step 6 우측 2차 가공 공방 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * Step 5 시뮬레이터(createSim: 실제 Rapier + 인간·드론 리그 + 외부 탐사 + 격납고 + 운반 + 시선 상호작용 + 콘솔 링크)를 그대로 쓴다.
 *  1. 호퍼 투입: 슬래그 바구니 들고 용광로 호퍼 응시 → "[E] 원석 투입하기 (종류 · 수량)" → E → 0.45초 쏟기 → DepositRawMaterials,
 *     빈 바구니 소멸·양손 비움·회수함 불변식 유지 / 유황 바구니 → 거부 라벨 + 테두리 #FF4D1A 점멸 + 손에 그대로
 *  2. 즉각 연출 3종: 레버 65°·0.3초 / 버튼 0.15초·프레스·0.6초 배선 펄스·작업등 1.45배 0.5초 / 노즐 90°·0.35초·액체 #6E6D68 → #00E5FF,
 *     첫 배치는 2.2~2.6초 안에 배출
 *  3. 백그라운드: 용광로 15개 + 레버 → 콘솔 출격 → 10초 비행 → 귀환. 그 사이 배치가 DRONE_SORTIE_FPV 상태에서 완료돼 트레이에 쌓임
 *  4. 산출: RefineryYield Lv.3 (×1.30)으로 10배치 → 정확히 13개 (소수 나머지 버퍼, 내림 손실 없음)
 *  5. 회수: [E] 완성 재화 회수 → BunkerInventoryChanged / 1.2m 근접 자석 회수 / 다음 출격 C 키로 냉각제 소모
 *  6. 자동화 소켓: 연결 → 잠금 링 #00E5FF → PushAutomatedInput → 레버 없이 BACKGROUND_RUNNING
 *  + 설정 교차 검증
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { BaseProcessingStation } from '../Bunker/Processing/BaseProcessingStation.ts';
import type { RawMaterialCrate } from '../Bunker/Carry/CarryItems.ts';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { evaluateBatchYield, evaluateOutputMultiplier } from '../Core/Formulas/ProcessingFormulas.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { IMMEDIATE_CYCLE_RANGE_SEC, loadProcessingStationsConfig, parseProcessingStationsConfig } from '../Data/Configs/ProcessingStationsConfig.ts';
import rawProcessing from '../Data/Configs/processing_stations.config.json' with { type: 'json' };
import { findUpgrade, loadStage1BalanceConfig } from '../Data/Configs/ConfigLoader.ts';
import { ProcessedCurrencyType, RawMaterialType } from '../Data/Enums/index.ts';
import { DT, createSim, frame, lookAtWorld, run, sortieFromConsole, standAt, teleportDrone } from './Step5BunkerVerifier.ts';
import type { Sim } from './Step5BunkerVerifier.ts';
import { TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const P = loadProcessingStationsConfig();
const balance = loadStage1BalanceConfig();

interface Recorder {
  deposited: GameEventMap['HopperDeposited'][];
  rejected: GameEventMap['HopperRejected'][];
  batches: GameEventMap['ProcessingBatchCompleted'][];
  collected: GameEventMap['ProcessingOutputCollected'][];
  inventory: GameEventMap['BunkerInventoryChanged'][];
  surges: GameEventMap['WorkshopPowerSurge'][];
  coolant: GameEventMap['CoolantUsed'][];
}

function record(sim: Sim): Recorder {
  const r: Recorder = { deposited: [], rejected: [], batches: [], collected: [], inventory: [], surges: [], coolant: [] };
  sim.bus.subscribe('HopperDeposited', (e) => r.deposited.push(e));
  sim.bus.subscribe('HopperRejected', (e) => r.rejected.push(e));
  sim.bus.subscribe('ProcessingBatchCompleted', (e) => r.batches.push(e));
  sim.bus.subscribe('ProcessingOutputCollected', (e) => r.collected.push(e));
  sim.bus.subscribe('BunkerInventoryChanged', (e) => r.inventory.push(e));
  sim.bus.subscribe('WorkshopPowerSurge', (e) => r.surges.push(e));
  sim.bus.subscribe('CoolantUsed', (e) => r.coolant.push(e));
  return r;
}

/** 설비 앞(격납고 중앙 쪽) offset m에 서서 설비를 바라본다. */
function standBefore(sim: Sim, s: BaseProcessingStation, offset: number, sideZ = 0): void {
  standAt(sim, s.frame.base.x - offset, s.frame.base.z + sideZ, -90);
}

function lookAtLocal(sim: Sim, s: BaseProcessingStation, local: readonly [number, number, number]): void {
  lookAtWorld(sim, s.frame.toWorld(local));
}

/** 설비가 IDLE로 돌아올 때까지 (최대 seconds). */
function runUntilIdle(sim: Sim, s: BaseProcessingStation, seconds: number): number {
  const t0 = sim.time;
  run(sim, seconds, () => s.cycleState === 'IDLE');
  return sim.time - t0;
}

function crateOf(sim: Sim, type: RawMaterialType): RawMaterialCrate | undefined {
  return sim.hangar.bin.allCrates.find((c) => c.material === type && !c.isDisposed && c.units > 0);
}

function invariantOk(sim: Sim): boolean {
  return [RawMaterialType.VolcanicSlag, RawMaterialType.SulfurDust, RawMaterialType.RawObsidian].every((m) => sim.hangar.bin.crateUnits(m) === sim.inventory.binAmount(m));
}

// ───────────── 1. 호퍼 투입 + 잘못된 재료 거부 ─────────────
function testHopper(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    const ev = record(sim);
    const furnace = sim.hangar.processing.furnace;
    sim.inventory.depositToBin(RawMaterialType.VolcanicSlag, 15);
    sim.inventory.depositToBin(RawMaterialType.SulfurDust, 6);
    sim.hangar.bin.reconcile('normal');
    const slag = crateOf(sim, RawMaterialType.VolcanicSlag);
    t.check('회수함에 슬래그 바구니 스폰', slag !== undefined);
    if (!slag) return;
    const units = slag.units;
    t.check('바구니 집기', sim.carry.pickUp(slag));
    run(sim, 0.4);

    standBefore(sim, furnace, 1.55);
    lookAtLocal(sim, furnace, [0, 1.62, -0.15]);
    const f1 = sim.interaction.focus;
    t.equal('호퍼 응시 라벨', f1.prompt, `[E] 원석 투입하기 (화산 슬래그 · ${units})`);
    t.check('라벨 막힘 아님 + 사거리 2.4m 안', !f1.blocked && f1.distance <= 2.4, `${f1.distance.toFixed(2)} m`);
    t.equal('E → 투입(place)', sim.interaction.press(), 'place');
    t.check('양손 즉시 비움', !sim.carry.isHoldingItem);
    t.check('호퍼 쏟기 연출 시작 (바구니 기울임 + 원석 낙하)', furnace.hopperIntake.isDumping);
    t.equal('쏟는 중에는 아직 대기열 0', furnace.queuedInputCount, 0);
    run(sim, 0.2);
    t.check('쏟는 중 원석 알갱이가 떨어짐', furnace.hopperIntake.fallingGrains > 0, `${furnace.hopperIntake.fallingGrains}개`);
    run(sim, P.hopper.dumpDurationSec - 0.2 + 2 * DT);
    t.check('0.45초 뒤 DepositRawMaterials (대기열 += 바구니 수량)', furnace.queuedInputCount === units, `대기 ${furnace.queuedInputCount}`);
    const dep = ev.deposited.at(-1);
    t.check('HopperDeposited(furnace_caster, VolcanicSlag, crate) 발행', dep?.stationId === 'furnace_caster' && dep.material === RawMaterialType.VolcanicSlag && dep.amount === units && dep.source === 'crate', JSON.stringify(dep));
    t.check('빈 바구니 소멸 (Dispose)', slag.isDisposed);
    t.check('회수함 재고에서 빠짐 + 바구니 합 == 재고 불변식', sim.inventory.binAmount(RawMaterialType.VolcanicSlag) === 15 - units && invariantOk(sim));
    run(sim, 0.1);
    t.check('설비 LED 원료 잔량 표시기 갱신', furnace.readoutText.includes(`대기 ${String(units).padStart(2, '0')}`), furnace.readoutText.replace(/\n/g, ' / '));

    // 잘못된 재료: 유황 분진 → 용광로
    const sulfur = crateOf(sim, RawMaterialType.SulfurDust);
    t.check('유황 바구니 집기', sulfur !== undefined && sim.carry.pickUp(sulfur));
    run(sim, 0.4);
    standBefore(sim, furnace, 1.55);
    lookAtLocal(sim, furnace, [0, 1.62, -0.15]);
    const f2 = sim.interaction.focus;
    t.check('거부 라벨 (막힘 표시)', f2.blocked && (f2.prompt ?? '').startsWith('투입 불가'), f2.prompt ?? '');
    t.equal('E → 거부(denied)', sim.interaction.press(), 'denied');
    t.equal('호퍼 테두리 붉은 경고 #FF4D1A 점멸', furnace.hopperIntake.rimEmissiveHex, P.hopper.rejectFlashColor);
    t.check('HopperRejected 발행 (SulfurDust)', ev.rejected.at(-1)?.material === RawMaterialType.SulfurDust);
    t.check('바구니는 손에 그대로', sim.carry.isHoldingItem && sim.carry.heldItem === sulfur);
    t.check('대기열·재고 변화 없음', furnace.queuedInputCount === units && sim.inventory.binAmount(RawMaterialType.SulfurDust) === 6);
    run(sim, P.hopper.rejectFlashDurationSec + 0.1);
    t.check('점멸 끝나면 경고 꺼짐', !furnace.hopperIntake.rejectFlashActive);
  });
  return finishTest('1', '호퍼 투입: 원석 투입 라벨 → 0.45초 쏟기 → 대기열 + 잘못된 재료 거부·#FF4D1A 점멸', t);
}

// ───────────── 2. 즉각 연출 3종 ─────────────
function testSpectacles(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    const ev = record(sim);
    const W = sim.hangar.processing;
    const { furnace, thermal, chemical } = W;
    standBefore(sim, thermal, 3.2);

    // 용광로
    const sf = furnace.config.spectacle;
    furnace.depositRawMaterials(RawMaterialType.VolcanicSlag, furnace.config.rawUnitsPerBatch);
    t.check('레버: 대기 원석이 한 배치면 가동', furnace.triggerPhysicalCycle());
    t.equal('ACTIVE_SPECTACLE', furnace.cycleState, 'ACTIVE_SPECTACLE');
    run(sim, sf.actuatorTravelSec);
    t.near('0.3초에 레버 65° 당겨 잠김', furnace.leverPullDeg, sf.actuatorTravel, 2);
    run(sim, sf.peakSec - sf.actuatorTravelSec);
    const glow = furnace.moltenGlow;
    t.check('용해로 발광 #FF8A00 계열 HDR (세기 ≥ 5)', glow.intensity >= 5 && glow.hex.startsWith('#FF'), `${glow.hex} · ${glow.intensity.toFixed(2)}`);
    t.check('호퍼 위로 붉은 불티', furnace.sparkCount > 20, `${furnace.sparkCount}개`);
    t.check('측면 배기관 고압 증기', furnace.steamCount > 5, `${furnace.steamCount}개`);
    run(sim, 0.2);
    t.check('주형으로 쇳물 쏟기', furnace.pourVisible);
    let firstAt = -1;
    const t0 = sim.time - sf.peakSec - 0.2;
    run(sim, 2, () => {
      if (furnace.readyOutputCount > 0) {
        firstAt = sim.time - t0;
        return true;
      }
    });
    t.check(`첫 주괴 배출 ${IMMEDIATE_CYCLE_RANGE_SEC[0]}~${IMMEDIATE_CYCLE_RANGE_SEC[1]}초`, firstAt >= IMMEDIATE_CYCLE_RANGE_SEC[0] && firstAt <= IMMEDIATE_CYCLE_RANGE_SEC[1] + DT, `${firstAt.toFixed(3)} s`);
    t.equal('ProcessingBatchCompleted(immediate)', ev.batches.at(-1)?.mode, 'immediate');
    run(sim, 0.6);
    t.check('주괴가 트레이에 떨어져 놓임', furnace.outputTray.restingItemCount === 1 && furnace.outputTray.landedCount === 1);
    t.equal('IDLE 복귀 (남은 원석 없음)', furnace.cycleState, 'IDLE');
    t.near('레버 원위치', furnace.leverPullDeg, 0, 1);

    // 열추출기
    const st = thermal.config.spectacle;
    thermal.depositRawMaterials(RawMaterialType.RawObsidian, thermal.config.rawUnitsPerBatch);
    const plateRest = thermal.pressPlateY;
    t.check('압축 버튼 강타', thermal.triggerPhysicalCycle());
    run(sim, st.actuatorTravelSec);
    t.near('0.15초에 버튼 깊숙이 눌림', thermal.buttonDepth, st.actuatorTravel, 0.004);
    run(sim, st.peakSec - st.actuatorTravelSec - 0.1);
    t.check('유압 프레스가 내려와 짓누름', thermal.pressPlateY < plateRest - 0.5, `${plateRest.toFixed(2)} → ${thermal.pressPlateY.toFixed(2)}`);
    t.check('플라즈마 코어 응축', thermal.coreScale > 1, thermal.coreScale.toFixed(2));
    t.equal('임계 전에는 서지 없음', ev.surges.length, 0);
    run(sim, 0.1 + DT);
    t.check('압축 임계 순간 WorkshopPowerSurge', ev.surges.length === 1 && ev.surges[0].lightMultiplier === P.powerSurge.lightMultiplier);
    const surgeAt = sim.time;
    run(sim, P.powerSurge.pulseTravelSec / 2);
    t.near('0.3초에 배선 펄스 절반 지점', thermal.conduitPulseFront, 0.5, 0.06);
    t.near('작업등 1.45배', sim.hangar.workLightSurge, P.powerSurge.lightMultiplier, 0.01);
    run(sim, P.powerSurge.pulseTravelSec / 2);
    t.near('0.6초에 펄스가 중앙 엑소슈트 도크 도착', thermal.conduitPulseFront, 1, 0.06);
    t.check('배선 길이: 설비 → 벽 → 천장 → 도크 (≥ 15m)', thermal.conduitLengthMeters > 15, `${thermal.conduitLengthMeters.toFixed(1)} m`);
    run(sim, P.powerSurge.lightSurgeSec + P.powerSurge.lightSettleSec - P.powerSurge.pulseTravelSec + 0.05);
    t.near('서지 뒤 작업등 안정화 (1.0)', sim.hangar.workLightSurge, 1, 1e-6);
    t.check('서지 지속 0.5초 + 안정화', sim.time - surgeAt >= P.powerSurge.lightSurgeSec);
    runUntilIdle(sim, thermal, 1);
    t.equal('고압 열전지 1개 배출', thermal.readyOutputCount, 1);
    t.near('열추출기 사이클 2.2초', ev.batches.at(-1)?.stationId === 'thermal_extractor' ? thermal.config.immediateCycleDurationSec : NaN, 2.2, 1e-9);

    // 화학 정제기
    const sc = chemical.config.spectacle;
    chemical.depositRawMaterials(RawMaterialType.SulfurDust, chemical.config.rawUnitsPerBatch);
    t.equal('정제 전 액체 회색 #6E6D68', chemical.liquidHex, sc.idleColor);
    t.check('분진 카트리지 회전 결합', chemical.triggerPhysicalCycle());
    run(sim, sc.actuatorTravelSec);
    t.near('0.35초에 노즐 90° 회전', chemical.nozzleDeg, sc.actuatorTravel, 1);
    const level0 = chemical.liquidLevel;
    run(sim, (sc.peakSec - sc.processStartSec) / 2);
    const mid = chemical.liquidClarity;
    t.check('수위 상승', chemical.liquidLevel > level0 + 0.2, `${level0.toFixed(2)} → ${chemical.liquidLevel.toFixed(2)}`);
    t.check('색상 보간 중간 (회색과 청록 사이)', mid > 0.2 && mid < 0.8, `${mid.toFixed(2)} · ${chemical.liquidHex}`);
    t.check('기포가 격렬하게 끓음', chemical.bubbleCount > 30, `${chemical.bubbleCount}개`);
    run(sim, (sc.peakSec - sc.processStartSec) / 2 + DT);
    t.equal('1.7초 뒤 맑은 청록 #00E5FF', chemical.liquidHex, sc.peakColor);
    run(sim, 0.25);
    t.check('정제 뒤 액체 배수', chemical.liquidLevel < 0.75, chemical.liquidLevel.toFixed(2));
    const dt3 = runUntilIdle(sim, chemical, 1);
    t.equal('냉각제 카트리지 1개 배출', chemical.readyOutputCount, 1);
    t.check('화학 정제 2.5초 안에 완료', dt3 < 0.5);
  });
  return finishTest('2', '즉각 연출 3종: 레버 65° 용융 주괴 / 버튼·프레스·배선 펄스·조명 서지 / 노즐 90°·액체 회색 → 청록', t);
}

// ───────────── 3. 백그라운드 정련 (드론 출격 중) ─────────────
function testBackground(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const ev = record(sim);
    const furnace = sim.hangar.processing.furnace;
    const C = furnace.config;
    furnace.depositRawMaterials(RawMaterialType.VolcanicSlag, 15);
    standBefore(sim, furnace, 1.6, 0.85);
    lookAtLocal(sim, furnace, [0.92, 1.25, 0.32]);
    t.equal('레버 응시 라벨', sim.interaction.focus.prompt, '[E] 용광로 레버 당기기');
    t.equal('E → 레버 당김', sim.interaction.press(), 'interact');
    const lever = sim.time;
    t.equal('ACTIVE_SPECTACLE', furnace.cycleState, 'ACTIVE_SPECTACLE');
    run(sim, C.immediateCycleDurationSec + DT);
    t.equal('첫 배치 뒤 BACKGROUND_RUNNING', furnace.cycleState, 'BACKGROUND_RUNNING');
    t.equal('대기 원석 15 − 3 − 3 = 9', furnace.queuedInputCount, 9);

    sortieFromConsole(sim);
    t.equal('드론 출격 DRONE_SORTIE_FPV', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    run(sim, 10);
    teleportDrone(sim, 0, -8);
    run(sim, 0.2);
    teleportDrone(sim, 0, -0.4);
    run(sim, 3, () => sim.gsm.current === GameState.BUNKER_FPS);
    t.equal('10초 뒤 귀환 → BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    const elapsed = sim.time - lever;
    const expected = Math.min(5, 1 + Math.floor((elapsed - C.immediateCycleDurationSec) / C.backgroundCycleDurationSec + 1e-9));
    t.equal(`레버 뒤 ${elapsed.toFixed(2)}초: 완료 배치 = 1 + ⌊(t − 2.4)/3.5⌋`, ev.batches.length, expected);
    const inSortie = ev.batches.filter((b) => b.mode === 'background' && b.gameState === GameState.DRONE_SORTIE_FPV).length;
    t.check('출격(DRONE_SORTIE_FPV) 중 백그라운드 배치 완료', inSortie >= 2, `${inSortie}개`);
    t.check('사람이 다른 구역(콘솔)에서 돌아와도 트레이에 주괴가 쌓여 있음', furnace.readyOutputCount === expected && furnace.outputTray.visibleItemCount === expected, `완성 ${furnace.readyOutputCount} · 트레이 ${furnace.outputTray.visibleItemCount}`);
    run(sim, 16.4 - elapsed + 0.3);
    t.equal('15개 → 5배치 모두 완료 (2.4 + 4 × 3.5 = 16.4초)', furnace.totalProduced, 5);
    t.equal('원석 소진 → IDLE', furnace.cycleState, 'IDLE');
    t.equal('대기 원석 0', furnace.queuedInputCount, 0);
    run(sim, 1);
    t.equal('트레이에 주괴 5개 정렬', furnace.outputTray.restingItemCount, 5);
  });
  return finishTest('3', '백그라운드: 용광로 15개 + 레버 → 출격 → 10초 뒤 귀환 → 그사이 배치가 트레이에', t);
}

// ───────────── 4. 산출 배율 + 소수 나머지 버퍼 ─────────────
function testYield(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const f = P.yieldFormula;
    t.near('Lv.1 배율 1.00', evaluateOutputMultiplier(f.baseMultiplier, f.factorPerLevel, 1), 1, 1e-12);
    t.near('Lv.3 배율 1.30', evaluateOutputMultiplier(f.baseMultiplier, f.factorPerLevel, 3), 1.3, 1e-12);
    // 순수 수식: Lv.3 10배치
    let rem = 0;
    let total = 0;
    const per: number[] = [];
    for (let i = 0; i < 10; i++) {
      const y = evaluateBatchYield(1, 1.3, rem);
      rem = y.fractionalOutputRemainder;
      total += y.wholeItems;
      per.push(y.wholeItems);
    }
    t.equal('수식: 1.3 × 10배치 = 정확히 13개', total, 13);
    t.check('내림만 했다면 10개 (손실 3개를 버퍼가 막음)', Math.floor(1.3) * 10 === 10 && total - 10 === 3, per.join(','));
    t.near('남은 나머지 0', rem, 0, 1e-9);

    // 실제 설비: RefineryYield Lv.3
    let level = 3;
    const sim = createSim({ refineryYieldLevel: () => level });
    const ev = record(sim);
    const chem = sim.hangar.processing.chemical;
    chem.depositRawMaterials(RawMaterialType.SulfurDust, chem.config.rawUnitsPerBatch * 10);
    t.check('정화 슬롯 결합', chem.triggerPhysicalCycle());
    const secs = chem.config.immediateCycleDurationSec + 9 * chem.config.backgroundCycleDurationSec;
    runUntilIdle(sim, chem, secs + 1);
    t.equal('10배치 완료', ev.batches.length, 10);
    t.near('런타임 배율 = 1.0 + 0.15 × (3 − 1)', ev.batches[0]?.outputMultiplier ?? NaN, 1.3, 1e-12);
    t.equal('실제 설비 Lv.3 10배치 → 13개', chem.totalProduced, 13);
    t.near('나머지 버퍼 0', chem.fractionalOutputRemainder, 0, 1e-9);
    t.check('배치별 1 또는 2개 (소수 누적)', ev.batches.every((b) => b.wholeItems === 1 || b.wholeItems === 2), ev.batches.map((b) => b.wholeItems).join(','));
    t.check('트레이 표시 상한 16 + 홀로그램', chem.outputTray.visibleItemCount === Math.min(13, chem.config.maxTrayVisibleItems), `${chem.outputTray.visibleItemCount} · ${chem.outputTray.hologramText}`);
    // Lv.2 → 1.15: 나머지 0.5 유지
    level = 2;
    chem.depositRawMaterials(RawMaterialType.SulfurDust, chem.config.rawUnitsPerBatch * 10);
    chem.triggerPhysicalCycle();
    runUntilIdle(sim, chem, secs + 1);
    t.equal('Lv.2 10배치 → 11개 (11.5)', chem.totalProduced - 13, 11);
    t.near('Lv.2 나머지 0.5 보존 (다음 배치로 이월)', chem.fractionalOutputRemainder, 0.5, 1e-9);
    // 트레이 표시 상한 초과 → 홀로그램 ×N
    t.check('트레이 넘침 → 홀로그램 ×N 표시', chem.outputTray.visibleItemCount === chem.config.maxTrayVisibleItems && chem.outputTray.hologramText.includes(`×${chem.readyOutputCount}`), chem.outputTray.hologramText);
  });
  return finishTest('4', '산출: RefineryYield Lv.3 (×1.30) 10배치 → 정확히 13개 (소수 나머지 버퍼)', t);
}

// ───────────── 5. 트레이 회수 → 인벤토리 → 드론 냉각제 ─────────────
function testCollect(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    const ev = record(sim);
    const { chemical, furnace } = sim.hangar.processing;
    chemical.depositRawMaterials(RawMaterialType.SulfurDust, 4);
    chemical.triggerPhysicalCycle();
    runUntilIdle(sim, chemical, 7);
    t.equal('냉각제 카트리지 2개 완성', chemical.readyOutputCount, 2);
    run(sim, 0.6);

    // 근접 반경(1.2m) 밖에서 응시 + E
    standBefore(sim, chemical, 2.45, 0.8);
    const tc = chemical.trayCenterWorld();
    const hp = sim.human.interpolatedPosition;
    t.check('서 있는 곳은 근접 회수 반경 밖', Math.hypot(tc.x - hp.x, tc.z - hp.z) > P.tray.collectRadiusMeters, `${Math.hypot(tc.x - hp.x, tc.z - hp.z).toFixed(2)} m`);
    lookAtWorld(sim, tc.clone().setY(tc.y + 0.05));
    t.equal('트레이 응시 라벨', sim.interaction.focus.prompt, '[E] 완성 재화 회수 — 냉각제 카트리지 ×2');
    t.equal('E → 회수', sim.interaction.press(), 'interact');
    t.equal('BunkerCurrencyInventory 냉각제 2', sim.inventory.currency(ProcessedCurrencyType.CoolantCartridge), 2);
    const inv = ev.inventory.at(-1);
    t.check('BunkerInventoryChanged(CoolantCartridge, 2) 발행', inv?.currency === ProcessedCurrencyType.CoolantCartridge && inv.newAmount === 2, JSON.stringify(inv));
    t.check('ProcessingOutputCollected(press)', ev.collected.at(-1)?.via === 'press' && ev.collected.at(-1)?.amount === 2);
    t.equal('완성 수량 0', chemical.readyOutputCount, 0);
    run(sim, P.tray.magnetDurationSec + 0.1);
    t.equal('자석 흡입 뒤 트레이 비움', chemical.outputTray.visibleItemCount, 0);

    // 근접 자석 회수 (용광로 트레이 1.2m 안으로 걸어 들어감)
    furnace.depositRawMaterials(RawMaterialType.VolcanicSlag, 3);
    furnace.triggerPhysicalCycle();
    runUntilIdle(sim, furnace, 3);
    run(sim, 0.6);
    const ft = furnace.trayCenterWorld();
    const local = ft.clone().sub(sim.hangar.origin);
    standAt(sim, local.x - 0.9, local.z, -90);
    run(sim, 0.1);
    t.check('1.2m 근접 → 자석 회수', ev.collected.at(-1)?.via === 'proximity' && sim.inventory.currency(ProcessedCurrencyType.RebuildAlloy) === 1, JSON.stringify(ev.collected.at(-1)));

    // 다음 출격: C 키로 냉각제 소모
    sortieFromConsole(sim);
    t.equal('출격', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    sim.ex.gauge.debugSetGauge(sim.ex.gauge.maxGauge * 0.5);
    frame(sim);
    t.check('C 키 → 냉각제 사용', sim.ex.director.useCoolant());
    t.equal('드론과 공유된 냉각제 2 → 1', sim.inventory.currency(ProcessedCurrencyType.CoolantCartridge), 1);
    t.check('CoolantUsed(cartridgesLeft 1) + BunkerInventoryChanged', ev.coolant.at(-1)?.cartridgesLeft === 1 && ev.inventory.at(-1)?.newAmount === 1);
  });
  return finishTest('5', '회수: [E] 완성 재화 회수 → BunkerInventoryChanged + 1.2m 근접 자석 + 출격 중 C로 냉각제 소모', t);
}

// ───────────── 6. 자동화 컨베이어 소켓 ─────────────
function testSocket(): TestResult {
  const t = new TestCase();
  t.run('6', () => {
    const sim = createSim();
    const thermal = sim.hangar.processing.thermal;
    t.check('1단계: 자동화 잠김 → 연결 거부', !thermal.tryAttachAutomationFeed('feed_A') && !thermal.isConnected);
    thermal.setAutomationUnlocked(true);
    t.check('해금 뒤 TryAttachAutomationFeed 성공', thermal.tryAttachAutomationFeed('feed_A') && thermal.isConnected);
    t.equal('잠금 링 시안 #00E5FF 점등', thermal.flangeRingHex, '#00E5FF');
    thermal.pushAutomatedInput(RawMaterialType.MagmaCrystal, 1);
    t.equal('한 배치 미만이면 대기', thermal.cycleState, 'IDLE');
    thermal.pushAutomatedInput(RawMaterialType.MagmaCrystal, 3);
    t.equal('PushAutomatedInput → 레버 없이 BACKGROUND_RUNNING', thermal.cycleState, 'BACKGROUND_RUNNING');
    run(sim, thermal.config.backgroundCycleDurationSec * 2 + 0.1);
    t.equal('자동 배치 2개 완료 → IDLE', thermal.totalProduced, 2);
    t.equal('잘못된 재료는 소켓이 거부', (thermal.pushAutomatedInput(RawMaterialType.SulfurDust, 2), thermal.queuedInputCount), 0);
  });
  return finishTest('6', '자동화 소켓: 연결 → 잠금 링 #00E5FF → PushAutomatedInput → BACKGROUND_RUNNING', t);
}

// ───────────── 설정 교차 검증 ─────────────
function testConfig(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    const ry = findUpgrade(balance, 'RefineryYield').effectFormula;
    t.check('수율 수식 = stage1 RefineryYield (linearMultiplier 1.0 + 0.15)', ry.kind === 'linearMultiplier' && P.yieldFormula.baseMultiplier === 1 && P.yieldFormula.factorPerLevel === 0.15);
    t.check('즉각 사이클 2.2~2.6초', P.stations.every((s) => s.immediateCycleDurationSec >= 2.2 && s.immediateCycleDurationSec <= 2.6));
    t.check('근접 회수 반경 1.2m', P.tray.collectRadiusMeters === 1.2);
    type Raw = typeof rawProcessing;
    const bad = (mutate: (o: Raw) => void) => {
      const o = JSON.parse(JSON.stringify(rawProcessing)) as Raw;
      mutate(o);
      try {
        parseProcessingStationsConfig(o);
        return false;
      } catch {
        return true;
      }
    };
    t.check('즉각 사이클 3초 → 거부', bad((o) => (o.stations[0].immediateCycleDurationSec = 3)));
    t.check('같은 원석을 두 설비가 받으면 거부', bad((o) => void o.stations[1].acceptedInputs.push('VolcanicSlag')));
    t.check('받침대 위치와 다른 오프셋 → 거부', bad((o) => (o.stations[2].localOffsetFromWorkshop[2] = 5)));
    t.check('수율 수식이 업그레이드 표와 다르면 거부', bad((o) => (o.yieldFormula.factorPerLevel = 0.2)));
    t.check('연출 시각이 사이클 밖이면 거부', bad((o) => (o.stations[0].spectacle.ejectStartSec = 2.6)));
  });
  return finishTest('cfg', '설정 교차 검증: 사이클·수율 수식·받침대 위치·원석 중복', t);
}

export async function runStep6Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testHopper(), testSpectacles(), testBackground(), testYield(), testCollect(), testSocket(), testConfig()];
  return buildReport('Step 6 2차 가공 공방', tests, output);
}
````

## src/Bunker/BunkerHangar.ts (수정)

````typescript
/**
 * Step 5 개방형 수직 격납고 벙커 한 벌 조립 (BunkerHangarBuilder).
 * 원점(BunkerOrigin) = hangarDimensions.bunkerOriginOffset (0, 0, +18): 입구 벽 바깥면이 외부 지형 끝(rearBoundaryZ)에 붙고,
 * 외벽 드론 셔터가 외부 출격 해치(0, 0, 0) 바로 뒤에 온다.
 *  1. 입구 벽: 드론 회수 해치·승강 챔버, 물리 회수함, 원격 관제 콘솔, 강화 단말기 프레임, 2층 에어락(잠김), 초대형 방폭문(잠김)
 *  2. 중앙: 엑소슈트 조립 도크 + 비어 있는 7.5m 타이탄 도크, 2층 캣워크·벽면 계단, 천장 갠트리 크레인
 *  3. 우측 공방: 설비 받침대 3 + 구리 배선 + 자석 컨베이어 소켓 3
 *     + Step 6 2차 가공 설비 3종(ProcessingWorkshop: 용광로·열추출기·화학 정제기, 백그라운드 정련은 hangar.update에서 매 프레임)
 *  4. 좌측 공방: 파츠 복원대 베이스 + 작업 스포트라이트
 * 모든 구조물은 절차적 PBR 메시 + Rapier 고정 콜라이더. visuals=false면 물리만 만든다 (Node 검증기).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver } from '../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { evaluateDampingAlpha } from '../Core/Formulas/Damping.ts';
import type { BunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import { loadProcessingStationsConfig } from '../Data/Configs/ProcessingStationsConfig.ts';
import type { ProcessingStationsConfig } from '../Data/Configs/ProcessingStationsConfig.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { CarryPropContext } from './Carry/CarryProp.ts';
import { DroneControlConsole } from './Console/DroneControlConsole.ts';
import { buildHangarDocks } from './Hangar/HangarDocks.ts';
import type { HangarDocks } from './Hangar/HangarDocks.ts';
import { createHangarMaterials } from './Hangar/HangarKit.ts';
import type { HangarBuildContext } from './Hangar/HangarKit.ts';
import { buildHangarStructure } from './Hangar/HangarStructure.ts';
import type { HangarStructure } from './Hangar/HangarStructure.ts';
import { buildHangarWorkshops } from './Hangar/HangarWorkshops.ts';
import type { HangarWorkshops } from './Hangar/HangarWorkshops.ts';
import { InteractionRegistry } from './Interaction/InteractionRegistry.ts';
import { ProcessingWorkshop } from './Processing/ProcessingWorkshop.ts';
import type { WorkshopHooks } from './Processing/ProcessingWorkshop.ts';
import { BunkerRecoveryBin } from './Recovery/BunkerRecoveryBin.ts';

export interface BunkerHangarOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly config: BunkerHangarConfig;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly inventory: BunkerInventory;
  /** 운반 물체 시각 메시가 붙는 월드 장면 (월드 좌표). */
  readonly propParent: THREE.Object3D;
  readonly console: {
    readonly isHoldingItem: () => boolean;
    readonly canLink: () => boolean;
    readonly onLinkRequested: () => void;
  };
  readonly deny: () => void;
  readonly visuals?: boolean;
  /** Step 6 가공 공방 설정·외부 연결 (없으면 기본 설정 + RefineryYield Lv.1). */
  readonly processing?: { readonly config?: ProcessingStationsConfig; readonly hooks?: WorkshopHooks };
}

export interface BunkerHangar {
  readonly root: THREE.Group;
  readonly origin: THREE.Vector3;
  readonly registry: InteractionRegistry;
  readonly structure: HangarStructure;
  readonly docks: HangarDocks;
  readonly workshops: HangarWorkshops;
  readonly bin: BunkerRecoveryBin;
  readonly processing: ProcessingWorkshop;
  readonly console: DroneControlConsole;
  readonly colliders: readonly RAPIER.Collider[];
  /** 0 = 외부 조명, 1 = 벙커 실내 조명 (댐핑된 현재값). */
  readonly lightingBlend: number;
  /** Step 6: 천장 작업등 서지 배율 (평소 1, 열추출기 압축 임계 뒤 0.5초 1.45). */
  readonly workLightSurge: number;
  /** 로컬(벙커 원점 기준) → 월드. */
  toWorld(local: readonly [number, number, number], out?: THREE.Vector3): THREE.Vector3;
  /** 월드 점이 격납고 실내(벽 안쪽, 바닥~천장)인가. */
  containsWorldPoint(p: THREE.Vector3Like): boolean;
  /** 매 렌더 프레임. insideBunker = 인간 리그 활성(실내 조명 목표). */
  update(dt: number, timeSec: number, insideBunker: boolean): void;
  /** 메인 장면의 전역 조명 2개와 환경맵 세기(scene.environmentIntensity)를 실내/외부 값으로 섞는다. */
  bindGlobalLights(hemisphere: THREE.HemisphereLight, sun: THREE.DirectionalLight, scene?: THREE.Scene): void;
}

export function buildBunkerHangar(o: BunkerHangarOptions): BunkerHangar {
  const cfg = o.config;
  const visuals = o.visuals ?? true;
  const off = cfg.hangarDimensions.bunkerOriginOffset;
  const origin = new THREE.Vector3(off[0], off[1], off[2]);
  const root = new THREE.Group();
  root.name = 'BunkerHangar';
  root.position.copy(origin);
  const registry = new InteractionRegistry();
  const colliders: RAPIER.Collider[] = [];
  const ctx: HangarBuildContext = {
    rapier: o.rapier,
    world: o.world,
    config: cfg,
    visuals,
    materials: createHangarMaterials(visuals),
    origin,
    root,
    colliders,
    registerInteractable: (collider: RAPIER.Collider, target: IInteractable, receiver?: ICarryReceiver, id?: string) => registry.registerFixture(collider.handle, target, receiver ?? null, id),
  };

  const structure = buildHangarStructure(ctx, o.bus);
  const docks = buildHangarDocks(ctx, { bus: o.bus, parts: o.parts, partsConfig: o.partsConfig, audioDeny: o.deny });
  const workshops = buildHangarWorkshops(ctx, { bus: o.bus, parts: o.parts, depositToBin: (type, amount) => o.inventory.depositToBin(type, amount) });
  const propContext: CarryPropContext = { rapier: o.rapier, world: o.world, items: cfg.items, worldParent: o.propParent, visuals };
  const bin = new BunkerRecoveryBin({ ctx, bus: o.bus, inventory: o.inventory, parts: o.parts, partsConfig: o.partsConfig, registry, propContext });
  // Step 6: 우측 공방 받침대 위 2차 가공 설비 3종 (회수함 바구니 → 호퍼, 바닥 자석 소켓 → 설비 대기열)
  const processingHooks = o.processing?.hooks ?? {};
  const processing = new ProcessingWorkshop({
    ctx,
    bus: o.bus,
    config: o.processing?.config ?? loadProcessingStationsConfig(),
    currencyInventory: o.inventory,
    sockets: workshops.sockets,
    releaseCrate: (crate) => bin.releaseCrateForProcessing(crate),
    deny: o.deny,
    hooks: { ...processingHooks, isHoldingItem: processingHooks.isHoldingItem ?? o.console.isHoldingItem },
  });
  // 모니터 프리뷰: 외부 해치 착륙 패드 위 드론 눈높이에서 화산 쪽(−z)을 본다
  const consoleUnit = new DroneControlConsole({
    ctx,
    bus: o.bus,
    isHoldingItem: o.console.isHoldingItem,
    canLink: o.console.canLink,
    onLinkRequested: o.console.onLinkRequested,
    onDeny: o.deny,
    previewEye: new THREE.Vector3(0, 1.1, -1.2),
    previewTarget: new THREE.Vector3(0, 0.6, -30),
  });

  const d = cfg.hangarDimensions;
  const halfW = d.widthMeters / 2;
  const halfL = d.lengthMeters / 2;
  let blend = 1;
  let workLightSurge = 1;
  const coldLedBase = ctx.materials.coldLed.emissiveIntensity;
  let hemi: THREE.HemisphereLight | null = null;
  let sunLight: THREE.DirectionalLight | null = null;
  let envScene: THREE.Scene | null = null;

  return {
    root,
    origin,
    registry,
    structure,
    docks,
    workshops,
    bin,
    processing,
    console: consoleUnit,
    colliders,
    get lightingBlend() {
      return blend;
    },
    get workLightSurge() {
      return workLightSurge;
    },
    toWorld: (local, out = new THREE.Vector3()) => out.set(local[0] + origin.x, local[1] + origin.y, local[2] + origin.z),
    containsWorldPoint: (p) => {
      const x = p.x - origin.x;
      const y = p.y - origin.y;
      const z = p.z - origin.z;
      return Math.abs(x) <= halfW && Math.abs(z) <= halfL && y >= -0.5 && y <= d.ceilingHeightMeters;
    },
    update: (dt, timeSec, insideBunker) => {
      structure.update(dt, timeSec);
      docks.update(dt, timeSec);
      workshops.update(dt, timeSec);
      consoleUnit.update(dt, timeSec);
      bin.syncVisuals();
      blend += ((insideBunker ? 1 : 0) - blend) * evaluateDampingAlpha(cfg.lighting.lightingBlendLambda, dt);
      const L = cfg.lighting;
      if (hemi) hemi.intensity = L.exteriorHemisphereIntensity + (L.bunkerHemisphereIntensity - L.exteriorHemisphereIntensity) * blend;
      if (sunLight) sunLight.intensity = L.exteriorSunIntensity + (L.bunkerSunIntensity - L.exteriorSunIntensity) * blend;
      if (envScene) envScene.environmentIntensity = L.exteriorEnvironmentIntensity + (L.bunkerEnvironmentIntensity - L.exteriorEnvironmentIntensity) * blend;
      // Step 6: 가공 설비는 사람이 어디 있든(드론 출격 중에도) 매 프레임 정련을 진행한다
      processing.update(dt, timeSec);
      // 실내 작업등은 실내 시점일 때만 켠다 (외부 출격 중에는 렌더 비용 절약). 열추출기 압축 임계 때 1.45배 서지
      const surge = processing.lightSurgeMultiplier;
      for (const light of structure.workLights) light.intensity = L.workLightIntensity * blend * surge;
      ctx.materials.coldLed.emissiveIntensity = coldLedBase * surge;
      workLightSurge = surge;
      if (workshops.benchSpot) workshops.benchSpot.intensity = L.benchSpotIntensity * blend;
    },
    bindGlobalLights: (h, s, sc) => {
      hemi = h;
      sunLight = s;
      envScene = sc ?? null;
    },
  };
}
````

## src/Bunker/Carry/CarryItems.ts (수정)

````typescript
/**
 * 운반 물체 2종.
 * - RawMaterialCrate: 원자재 종류 + 수량(최대 crateCapacityUnits)을 담은 열린 철제 바구니. 안에 수량에 비례한 원석 메시가 보인다.
 * - CarryablePartItem: 석화된 엑소슈트 파츠 덩어리 (복원 전 = 회색 석화 껍질 + 청록 코어, 복원 후 = 금속 본체).
 *   상태(partState)는 PartProgressModel을 그대로 읽는다 (복사본을 들고 있지 않는다).
 */
import * as THREE from 'three';
import type { CarryPayload } from '../../Core/Contracts/ICarryableItem.ts';
import { PartLifecycleState, RawMaterialType } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { CarryProp } from './CarryProp.ts';
import type { CarryPropContext } from './CarryProp.ts';

/** 원자재 이름 (다이제틱 라벨). */
export const MATERIAL_DISPLAY_NAMES: Readonly<Record<RawMaterialType, string>> = Object.freeze({
  VolcanicSlag: '화산 슬래그',
  CharredScrap: '탄화 고철',
  RawObsidian: '흑요석',
  MagmaCrystal: '마그마 결정',
  SulfurDust: '유황 분말',
  PetrifiedPart: '석화 파츠',
});

/** 원석 메시 모양·색 (외부 원석 드롭과 같은 시각 언어). */
interface MaterialLook {
  readonly color: string;
  readonly metalness: number;
  readonly roughness: number;
  readonly emissive: string;
  readonly emissiveIntensity: number;
  readonly geometry: () => THREE.BufferGeometry;
}

const ORE_HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.max;
const MATERIAL_LOOKS: Readonly<Record<RawMaterialType, MaterialLook>> = {
  VolcanicSlag: { color: '#5C5852', metalness: 0.1, roughness: 0.85, emissive: ORE_HEAT, emissiveIntensity: 0.08, geometry: () => new THREE.DodecahedronGeometry(1, 0) },
  CharredScrap: { color: '#3B3631', metalness: 0.7, roughness: 0.5, emissive: '#000000', emissiveIntensity: 0, geometry: () => new THREE.BoxGeometry(1.6, 0.45, 1.1) },
  RawObsidian: { color: '#1E2025', metalness: 0.2, roughness: 0.2, emissive: '#000000', emissiveIntensity: 0, geometry: () => new THREE.OctahedronGeometry(1.1, 0) },
  MagmaCrystal: { color: '#4A2A1C', metalness: 0.1, roughness: 0.4, emissive: ORE_HEAT, emissiveIntensity: 0.9, geometry: () => new THREE.OctahedronGeometry(1, 0) },
  SulfurDust: { color: '#C9B23A', metalness: 0, roughness: 0.95, emissive: '#000000', emissiveIntensity: 0, geometry: () => new THREE.IcosahedronGeometry(0.9, 0) },
  PetrifiedPart: { color: '#7C8088', metalness: 0.5, roughness: 0.6, emissive: VolcanicPaletteTokens.RestorationCyan.hex.min, emissiveIntensity: 0.12, geometry: () => new THREE.BoxGeometry(1.4, 0.9, 1.4) },
};

/** Step 6: 호퍼로 쏟아지는 원석 알갱이 메시 재료 (바구니 속 원석과 같은 모양·색). */
export function createRawMaterialGrain(material: RawMaterialType): { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial } {
  const look = MATERIAL_LOOKS[material];
  return {
    geometry: look.geometry(),
    material: new THREE.MeshStandardMaterial({ color: look.color, metalness: look.metalness, roughness: look.roughness, emissive: look.emissive, emissiveIntensity: look.emissiveIntensity, flatShading: true }),
  };
}

/** 바구니 안 원석 메시 수: ceil(수량 / 용량 × 8), 최소 1. */
export function crateRockCount(units: number, capacity: number): number {
  return Math.max(1, Math.min(8, Math.ceil((units / capacity) * 8)));
}

let crateSerial = 0;
let partSerial = 0;

export class RawMaterialCrate extends CarryProp {
  readonly carryKind = 'RawMaterialCrate' as const;
  readonly material: RawMaterialType;
  private unitsValue: number;
  private readonly capacity: number;
  private readonly rockGroup = new THREE.Group();
  private readonly rockMaterial: THREE.MeshStandardMaterial | null = null;
  private readonly rockGeometry: THREE.BufferGeometry | null = null;

  constructor(ctx: CarryPropContext, material: RawMaterialType, units: number) {
    super(ctx, `Crate_${material}_${++crateSerial}`, ctx.items.crateSizeMeters, ctx.items.crateMassKg);
    if (material === RawMaterialType.PetrifiedPart) throw new Error('[RawMaterialCrate] 석화 파츠는 바구니가 아니라 CarryablePartItem으로 옮깁니다.');
    if (!Number.isInteger(units) || units <= 0 || units > ctx.items.crateCapacityUnits) {
      throw new RangeError(`[RawMaterialCrate] 수량은 1~${ctx.items.crateCapacityUnits} 정수여야 합니다: ${units}`);
    }
    this.material = material;
    this.unitsValue = units;
    this.capacity = ctx.items.crateCapacityUnits;
    if (ctx.visuals) {
      const look = MATERIAL_LOOKS[material];
      this.rockMaterial = new THREE.MeshStandardMaterial({ color: look.color, metalness: look.metalness, roughness: look.roughness, emissive: look.emissive, emissiveIntensity: look.emissiveIntensity, flatShading: true });
      this.rockGeometry = look.geometry();
      this.buildCrateMesh();
      this.visual.add(this.rockGroup);
      this.refreshRocks();
    }
  }

  get units(): number {
    return this.unitsValue;
  }

  get displayName(): string {
    return `${MATERIAL_DISPLAY_NAMES[this.material]} 원석 바구니`;
  }

  get payload(): CarryPayload {
    return { kind: 'RawMaterialCrate', material: this.material, units: this.unitsValue };
  }

  get pickupPrompt(): string {
    return `[E] ${this.displayName} 들기 (${this.unitsValue})`;
  }

  /** 수량을 줄인다 (Step 6 설비 투입·재고 소비). 0이 되면 true (호출자가 폐기). */
  consume(units: number): boolean {
    if (!Number.isInteger(units) || units <= 0 || units > this.unitsValue) throw new RangeError(`[RawMaterialCrate] 소비 수량이 잘못되었습니다: ${units}/${this.unitsValue}`);
    this.unitsValue -= units;
    this.refreshRocks();
    return this.unitsValue === 0;
  }

  private buildCrateMesh(): void {
    const [w, h, d] = this.size;
    const steel = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.55, metalness: 0.6 });
    const rim = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.5, metalness: 0.15 });
    this.registerHighlight(steel);
    const t = 0.025;
    const add = (sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      mesh.position.set(x, y, z);
      this.visual.add(mesh);
    };
    add(w, t, d, 0, -h / 2 + t / 2, 0, steel);
    add(w, h, t, 0, 0, -d / 2 + t / 2, steel);
    add(w, h, t, 0, 0, d / 2 - t / 2, steel);
    add(t, h, d, -w / 2 + t / 2, 0, 0, steel);
    add(t, h, d, w / 2 - t / 2, 0, 0, steel);
    add(w + 0.01, 0.03, t + 0.01, 0, h / 2 - 0.015, -d / 2 + t / 2, rim);
    add(w + 0.01, 0.03, t + 0.01, 0, h / 2 - 0.015, d / 2 - t / 2, rim);
    // 양옆 손잡이
    for (const side of [-1, 1]) add(0.03, 0.04, d * 0.5, side * (w / 2 + 0.02), h / 2 - 0.07, 0, rim);
  }

  private refreshRocks(): void {
    if (!this.rockMaterial || !this.rockGeometry) return;
    this.rockGroup.clear();
    const [w, h, d] = this.size;
    const n = crateRockCount(this.unitsValue, this.capacity);
    const r = Math.min(w, d) * 0.15;
    for (let i = 0; i < n; i++) {
      const col = i % 4;
      const row = Math.floor(i / 4) % 2;
      const rock = new THREE.Mesh(this.rockGeometry, this.rockMaterial);
      rock.scale.setScalar(r * (0.75 + ((i * 37) % 10) / 30));
      rock.position.set(-w / 2 + w * (0.17 + col * 0.22), -h / 2 + r * 1.1 + (i >= 4 ? r * 0.8 : 0), -d / 4 + row * (d / 2) * 0.9 + (i % 2) * 0.02);
      rock.rotation.set(i * 1.3, i * 2.1, i * 0.7);
      this.rockGroup.add(rock);
    }
  }
}

export class CarryablePartItem extends CarryProp {
  readonly carryKind = 'CarryablePart' as const;
  readonly partId: ExosuitPartId;
  private readonly partName: string;
  private readonly parts: PartProgressModel;
  private readonly shellMaterial: THREE.MeshStandardMaterial | null = null;
  private readonly coreMaterial: THREE.MeshStandardMaterial | null = null;

  constructor(ctx: CarryPropContext, partId: ExosuitPartId, partName: string, parts: PartProgressModel) {
    super(ctx, `Part_${partId}_${++partSerial}`, ctx.items.partChunkSizeMeters, ctx.items.partMassKg);
    this.partId = partId;
    this.partName = partName;
    this.parts = parts;
    if (ctx.visuals) {
      const [w, h, d] = this.size;
      this.shellMaterial = new THREE.MeshStandardMaterial({ color: '#7C8088', roughness: 0.85, metalness: 0.25, flatShading: true });
      this.coreMaterial = new THREE.MeshStandardMaterial({ color: '#063238', emissive: VolcanicPaletteTokens.RestorationCyan.hex.min, emissiveIntensity: 1.4, roughness: 0.3, toneMapped: false });
      this.registerHighlight(this.shellMaterial);
      // 석화 껍질: 크기가 다른 다면체 여러 개를 붙여 바위 덩어리처럼
      const lumps: Array<[number, number, number, number]> = [[0, 0, 0, 0.5], [0.16, 0.08, -0.08, 0.36], [-0.15, -0.05, 0.1, 0.38], [0.05, 0.13, 0.13, 0.3]];
      lumps.forEach(([x, y, z, s], i) => {
        const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), this.shellMaterial!);
        lump.scale.set(w * s, h * s * 1.05, d * s);
        lump.position.set(x * w, y * h, z * d);
        lump.rotation.set(i * 0.9, i * 1.7, i * 0.4);
        this.visual.add(lump);
      });
      // 갈라진 틈 사이로 새어 나오는 청록 코어 (파츠 신호)
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(Math.min(w, d) * 0.2, 0), this.coreMaterial);
      core.position.set(w * 0.22, h * 0.1, -d * 0.2);
      this.visual.add(core);
      this.refreshLook();
    }
  }

  get displayName(): string {
    return this.partState === PartLifecycleState.InBunkerRecoveryBin ? `석화 파츠(${this.partName})` : `${this.partName} 파츠`;
  }

  get partState(): PartLifecycleState {
    return this.parts.stateOf(this.partId);
  }

  get payload(): CarryPayload {
    return { kind: 'CarryablePart', partId: this.partId, partState: this.partState };
  }

  get pickupPrompt(): string {
    return `[E] ${this.displayName} 들기`;
  }

  /** 상태에 따라 석화(회색) ↔ 복원(금속 광택) 외형을 바꾼다. */
  refreshLook(): void {
    if (!this.shellMaterial || !this.coreMaterial) return;
    const restored = this.partState === PartLifecycleState.PowerTested || this.partState === PartLifecycleState.MountedOnDock;
    this.shellMaterial.color.set(restored ? '#9AA3AE' : '#7C8088');
    this.shellMaterial.metalness = restored ? 0.85 : 0.25;
    this.shellMaterial.roughness = restored ? 0.35 : 0.85;
    this.coreMaterial.emissiveIntensity = restored ? 2.2 : 1.4;
  }
}
````

## src/Bunker/Carry/CarrySlotController.ts (수정)

````typescript
/**
 * 1인칭 양손 운반 슬롯 (팝업 인벤토리 없음).
 * - 한 번에 하나만 든다: 양손이 차 있으면 다른 물체를 집을 수 없다.
 * - 집기: 물체 강체를 끄고 시각 메시를 뷰모델 카메라 앞 CarryAnchor(localOffset)로 pickupLiftDurationSec 동안 끌어온다.
 *   들고 걷는 동안 시선 회전 속도·보행 바운스에 따라 swayPosAmount 만큼 흔들리고 swayDampingLambda로 복귀한다.
 * - 설비에 놓기: ICarryReceiver.canReceive → receive (복원대 바이스·도크 슬롯·회수함·Step 6 투입구).
 * - G 내려놓기: 시선 앞 dropForwardMeters 지점 바닥을 레이로 찾고, 물체 상자가 겹치지 않으면 놓는다.
 *   막히면 dropMinForwardMeters로 한 번 더 시도하고, 그래도 막히면 다이제틱 안내만 띄운다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver } from '../../Core/Contracts/ICarryableItem.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import { QUERY_DROP_SURFACE } from '../../Core/Physics/CollisionGroups.ts';
import type { HumanRigConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import type { CarryProp } from './CarryProp.ts';

export interface CarryHolder {
  /** 시선 원점·전방 (월드). */
  eyeRay(outOrigin: THREE.Vector3, outForward: THREE.Vector3): void;
  readonly yaw: number;
  readonly yawRate: number;
  readonly pitchRate: number;
  readonly currentBobOffset: number;
  readonly physicsCollider: RAPIER.Collider | null;
}

export interface CarrySlotOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly config: HumanRigConfig;
  readonly holder: CarryHolder;
  /** 손에 든 물체가 붙는 1인칭 앵커 부모 (뷰모델 카메라: 벽에 파묻히지 않는다). */
  readonly anchorParent: THREE.Object3D;
  /** 메인 카메라: 집는 순간 물체의 화면 위치를 앵커 좌표로 옮길 때 쓴다. */
  readonly camera: THREE.Camera;
  readonly onPickup?: (item: CarryProp) => void;
  readonly onPutDown?: (item: CarryProp) => void;
  readonly onDeny?: () => void;
}

export type DropResult = { readonly ok: true; readonly forward: number } | { readonly ok: false; readonly reason: string };

/** 운반 흔들림 목표 오프셋: 시선 회전 반대 방향으로 밀리고, 보행 바운스만큼 위아래로. */
export function evaluateCarrySway(yawRate: number, pitchRate: number, bobOffset: number, amount: number): { x: number; y: number } {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  // yawRate > 0 = 왼쪽으로 회전 → 손의 물체는 늦게 따라와 화면 오른쪽(+x)으로 밀린다 (반대 방향 관성)
  return { x: clamp(yawRate * 0.35) * amount, y: clamp(pitchRate * 0.35) * amount * 0.6 - bobOffset * 0.5 };
}

export class CarrySlotController {
  private readonly o: CarrySlotOptions;
  private held: CarryProp | null = null;
  private liftT = 1;
  private readonly liftFrom = new THREE.Vector3();
  private readonly liftFromQuat = new THREE.Quaternion();
  private readonly anchor = new THREE.Vector3();
  private readonly sway = new THREE.Vector2();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();

  constructor(options: CarrySlotOptions) {
    this.o = options;
    const a = options.config.carryAnchor.localOffset;
    this.anchor.set(a[0], a[1], a[2]);
  }

  get heldItem(): CarryProp | null {
    return this.held;
  }

  get isHoldingItem(): boolean {
    return this.held !== null;
  }

  /** 현재 흔들림 오프셋 (검증용). */
  get swayOffset(): THREE.Vector2 {
    return this.sway;
  }

  /** 들기 애니메이션 진행도 (0~1). */
  get liftProgress(): number {
    return this.liftT;
  }

  canPickUp(item: CarryProp): { ok: boolean; reason: string } {
    if (this.held) return { ok: false, reason: '양손이 가득 찼습니다 — [G]로 먼저 내려놓으세요' };
    if (item.pickupLocked) return { ok: false, reason: `${item.displayName} — 설비에 고정되어 있습니다` };
    if (item.isCarried || item.isDisposed) return { ok: false, reason: '집을 수 없는 물체입니다' };
    return { ok: true, reason: '' };
  }

  pickUp(item: CarryProp): boolean {
    const check = this.canPickUp(item);
    if (!check.ok) {
      this.deny(check.reason);
      return false;
    }
    // 집는 순간의 물체 위치를 카메라 좌표로 바꿔 거기서부터 앵커까지 끌어온다
    item.visual.updateWorldMatrix(true, false);
    const cam = this.o.camera;
    cam.updateMatrixWorld();
    this.liftFrom.copy(item.visual.getWorldPosition(this.tmpVec));
    cam.worldToLocal(this.liftFrom);
    const camQuat = cam.getWorldQuaternion(new THREE.Quaternion());
    this.liftFromQuat.copy(camQuat.invert().multiply(item.visual.getWorldQuaternion(new THREE.Quaternion())));
    item.onPickedUp();
    item.visual.removeFromParent();
    this.o.anchorParent.add(item.visual);
    this.held = item;
    this.liftT = 0;
    this.sway.set(0, 0);
    this.place(0);
    this.o.onPickup?.(item);
    this.publish();
    return true;
  }

  /** 들고 있는 물체를 설비에 넣는다. */
  placeInto(receiver: ICarryReceiver): boolean {
    const item = this.held;
    if (!item) return false;
    const check = receiver.canReceive(item);
    if (!check.ok) {
      this.deny(check.reason);
      receiver.onReceiveDenied?.(item, check.reason);
      return false;
    }
    this.held = null;
    if (!receiver.receive(item)) {
      // 받기 실패: 손에 그대로 둔다
      this.held = item;
      this.deny('설비가 물체를 받지 못했습니다');
      return false;
    }
    this.o.onPutDown?.(item);
    this.publish();
    return true;
  }

  /** G: 시선 앞 바닥에 안전하게 내려놓는다. */
  drop(): DropResult {
    const item = this.held;
    if (!item) return { ok: false, reason: '들고 있는 물체가 없습니다' };
    const c = this.o.config.carryAnchor;
    for (const forward of [c.dropForwardMeters, c.dropMinForwardMeters]) {
      const spot = this.findDropSpot(item, forward);
      if (!spot) continue;
      this.held = null;
      item.onPlaced(spot, this.o.holder.yaw, 'dynamic');
      this.o.onPutDown?.(item);
      this.publish();
      return { ok: true, forward };
    }
    const reason = '내려놓을 공간이 없습니다 — 빈 바닥을 바라보세요';
    this.deny(reason);
    return { ok: false, reason };
  }

  /** 시선 앞 forward 거리의 바닥 지점 (벽 너머·겹침이면 null). */
  findDropSpot(item: CarryProp, forward: number): { x: number; y: number; z: number } | null {
    const R = this.o.rapier;
    const world = this.o.world;
    const human = this.o.holder.physicsCollider ?? undefined;
    this.o.holder.eyeRay(this.tmpOrigin, this.tmpForward);
    const flat = new THREE.Vector3(this.tmpForward.x, 0, this.tmpForward.z);
    if (flat.lengthSq() < 1e-6) flat.set(-Math.sin(this.o.holder.yaw), 0, -Math.cos(this.o.holder.yaw));
    flat.normalize();
    const [w, h, d] = item.size;
    const halfReach = Math.max(w, d) / 2;
    // 눈 → 내려놓을 지점 사이에 벽이 있으면 안 된다
    const wallHit = world.castRay(new R.Ray(this.tmpOrigin, flat), forward + halfReach, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DROP_SURFACE, human);
    if (wallHit) return null;
    const x = this.tmpOrigin.x + flat.x * forward;
    const z = this.tmpOrigin.z + flat.z * forward;
    const down = world.castRay(new R.Ray({ x, y: this.tmpOrigin.y, z }, { x: 0, y: -1, z: 0 }), this.tmpOrigin.y + 2, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DROP_SURFACE, human);
    if (!down) return null;
    const y = this.tmpOrigin.y - down.timeOfImpact;
    // 놓을 자리에 상자가 겹치면 안 된다 (살짝 띄워 바닥 자체는 제외)
    const yaw = this.o.holder.yaw;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const shape = new R.Cuboid(w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
    const blocking = world.intersectionWithShape({ x, y: y + h / 2 + 0.03, z }, { x: q.x, y: q.y, z: q.z, w: q.w }, shape, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DROP_SURFACE, human);
    if (blocking) return null;
    // 사람 캡슐과도 겹치면 안 된다
    if (human) {
      const ht = human.translation();
      const hr = (human.shape as RAPIER.Capsule).radius ?? 0.32;
      if (Math.hypot(ht.x - x, ht.z - z) < hr + halfReach) return null;
    }
    return { x, y, z };
  }

  /** 매 렌더 프레임: 들기 보간 + 흔들림. */
  update(dt: number): void {
    if (!this.held) return;
    const c = this.o.config.carryAnchor;
    this.liftT = Math.min(1, this.liftT + dt / c.pickupLiftDurationSec);
    const h = this.o.holder;
    const target = evaluateCarrySway(h.yawRate, h.pitchRate, h.currentBobOffset, c.swayPosAmount);
    const a = evaluateDampingAlpha(c.swayDampingLambda, dt);
    this.sway.x += (target.x - this.sway.x) * a;
    this.sway.y += (target.y - this.sway.y) * a;
    this.place(this.liftT);
  }

  /** 상태 전환 등으로 손에 든 물체를 즉시 내려놓아야 할 때 (발밑에 놓는다). */
  forceDropAtFeet(position: { x: number; y: number; z: number }): void {
    const item = this.held;
    if (!item) return;
    this.held = null;
    item.onPlaced(position, this.o.holder.yaw, 'dynamic');
    this.publish();
  }

  private place(t: number): void {
    const item = this.held!;
    const e = t * t * (3 - 2 * t);
    const target = this.tmpVec.copy(this.anchor);
    target.x += this.sway.x;
    target.y += this.sway.y;
    item.visual.position.copy(this.liftFrom).lerp(target, e);
    // 들린 물체는 앞을 보게 살짝 기울어진다 (아래를 내려다보는 손 위치)
    const settled = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0, this.sway.x * 4));
    item.visual.quaternion.copy(this.liftFromQuat).slerp(settled, e);
  }

  private deny(reason: string): void {
    this.o.onDeny?.();
    this.o.bus.publish('BunkerNotice', { text: reason, tone: 'warn' });
  }

  private publish(): void {
    const item = this.held;
    this.o.bus.publish('CarrySlotChanged', {
      itemId: item?.itemId ?? null,
      carryKind: item?.carryKind ?? null,
      label: item ? `${item.displayName}${item.payload.kind === 'RawMaterialCrate' ? ` ×${item.payload.units}` : ''}` : null,
    });
  }
}
````

## src/Bunker/Hangar/HangarKit.ts (수정)

````typescript
/**
 * 격납고 빌더 공용 도구: VolcanicPaletteTokens 재질, "메시 + Rapier 고정 콜라이더" 상자 배치, 다이제틱 표시판 텍스처.
 * 메시는 벙커 로컬 좌표(root = BunkerOrigin)로, 콜라이더는 월드 좌표(로컬 + 원점)로 만든다.
 * visuals=false(Node 검증)면 메시·텍스처는 만들지 않고 물리만 만든다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { ICarryReceiver } from '../../Core/Contracts/ICarryableItem.ts';
import { GROUPS_INTERACTABLE_FIXTURE, GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import type { BunkerHangarConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export const PALETTE = {
  structure: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min,
  stripe: VolcanicPaletteTokens.SafetyStripeYellow.hex.min,
  coldWhite: VolcanicPaletteTokens.FacilityColdWhite.hex.min,
  cyan: VolcanicPaletteTokens.RestorationCyan.hex.min,
  locked: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
} as const;

export interface HangarMaterials {
  readonly structure: THREE.MeshStandardMaterial;
  readonly concrete: THREE.MeshStandardMaterial;
  readonly steel: THREE.MeshStandardMaterial;
  readonly darkSteel: THREE.MeshStandardMaterial;
  readonly stripe: THREE.MeshStandardMaterial;
  readonly copper: THREE.MeshStandardMaterial;
  readonly rubber: THREE.MeshStandardMaterial;
  readonly coldLed: THREE.MeshStandardMaterial;
  readonly cyanLed: THREE.MeshStandardMaterial;
  readonly lockedLed: THREE.MeshStandardMaterial;
  readonly hazard: THREE.MeshStandardMaterial;
  readonly grate: THREE.MeshStandardMaterial;
}

export function createHangarMaterials(visuals: boolean): HangarMaterials {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const floorPbr = VolcanicPaletteTokens.ExposedCivilizationFloor.pbr;
  const led = (hex: string, intensity: number) => std({ color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.4, metalness: 0, toneMapped: false });
  return {
    // 짙은 산업용 철판·콘크리트 슬레이트 (#2B2F36, Roughness 0.62, Metallic 0.35)
    structure: std({ color: PALETTE.structure, roughness: 0.62, metalness: 0.35 }),
    concrete: std({ color: '#7D7973', roughness: 0.92, metalness: 0.02 }),
    steel: std({ color: '#4A4F57', roughness: 0.48, metalness: Math.max(floorPbr.metallic.max, 0.7) }),
    darkSteel: std({ color: '#23262B', roughness: 0.55, metalness: 0.6 }),
    stripe: std({ color: PALETTE.stripe, roughness: 0.5, metalness: 0.1 }),
    copper: std({ color: '#B87333', roughness: 0.38, metalness: 0.9 }),
    rubber: std({ color: '#151719', roughness: 0.95, metalness: 0 }),
    coldLed: led(PALETTE.coldWhite, 1.6),
    cyanLed: led(PALETTE.cyan, 1.8),
    lockedLed: led(PALETTE.locked, 1.9),
    hazard: visuals ? std({ map: hazardStripeTexture(), roughness: 0.5, metalness: 0.1 }) : std({ color: PALETTE.stripe }),
    grate: std({ color: '#30343B', roughness: 0.7, metalness: 0.55 }),
  };
}

export interface HangarBuildContext {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly config: BunkerHangarConfig;
  readonly visuals: boolean;
  readonly materials: HangarMaterials;
  /** 벙커 로컬 원점의 월드 위치. */
  readonly origin: THREE.Vector3;
  readonly root: THREE.Group;
  readonly colliders: RAPIER.Collider[];
  /** 시선 상호작용 대상 등록 (콜라이더 handle → 대상). */
  registerInteractable(collider: RAPIER.Collider, target: IInteractable, receiver?: ICarryReceiver, id?: string): void;
}

export interface BoxOptions {
  readonly material?: THREE.Material | THREE.Material[];
  /** 'world' = 막는 구조물, 'fixture' = 막으면서 시선 질의에도 잡힘, 'none' = 장식. */
  readonly collider?: 'world' | 'fixture' | 'none';
  readonly rotY?: number;
  readonly rotX?: number;
  readonly rotZ?: number;
  readonly parent?: THREE.Object3D;
  readonly name?: string;
}

/** 로컬 좌표 상자 메시 + (선택) 같은 자리의 월드 고정 콜라이더. */
export function box(ctx: HangarBuildContext, size: readonly [number, number, number], at: readonly [number, number, number], opts: BoxOptions = {}): { mesh: THREE.Mesh | null; collider: RAPIER.Collider | null } {
  let mesh: THREE.Mesh | null = null;
  const euler = new THREE.Euler(opts.rotX ?? 0, opts.rotY ?? 0, opts.rotZ ?? 0, 'YXZ');
  if (ctx.visuals) {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), opts.material ?? ctx.materials.structure);
    mesh.position.set(at[0], at[1], at[2]);
    mesh.rotation.copy(euler);
    if (opts.name) mesh.name = opts.name;
    (opts.parent ?? ctx.root).add(mesh);
  }
  let collider: RAPIER.Collider | null = null;
  const kind = opts.collider ?? 'world';
  if (kind !== 'none') {
    // 부모가 루트가 아니면 부모의 로컬 변환을 반영해야 하므로, 콜라이더는 항상 루트 기준 좌표로만 만든다
    collider = fixedBox(ctx, size, at, euler, kind);
  }
  return { mesh, collider };
}

/** 루트 로컬 좌표 기준 고정 상자 콜라이더. */
export function fixedBox(ctx: HangarBuildContext, size: readonly [number, number, number], at: readonly [number, number, number], euler = new THREE.Euler(), kind: 'world' | 'fixture' = 'world'): RAPIER.Collider {
  const R = ctx.rapier;
  const q = new THREE.Quaternion().setFromEuler(euler);
  const groups = kind === 'fixture' ? GROUPS_INTERACTABLE_FIXTURE : GROUPS_WORLD;
  const collider = ctx.world.createCollider(
    R.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
      .setTranslation(at[0] + ctx.origin.x, at[1] + ctx.origin.y, at[2] + ctx.origin.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCollisionGroups(groups)
      .setSolverGroups(groups),
  );
  ctx.colliders.push(collider);
  return collider;
}

/** 원기둥 메시 (장식). from→to 두 점을 잇는다. */
export function strut(ctx: HangarBuildContext, from: THREE.Vector3Like, to: THREE.Vector3Like, radius: number, material: THREE.Material, parent: THREE.Object3D = ctx.root, radial = 8): THREE.Mesh | null {
  if (!ctx.visuals) return null;
  const a = new THREE.Vector3(from.x, from.y, from.z);
  const b = new THREE.Vector3(to.x, to.y, to.z);
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, radial), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  parent.add(mesh);
  return mesh;
}

/** 바닥 안전 구획선 (얇은 판, 바닥보다 살짝 위). */
export function floorLine(ctx: HangarBuildContext, x: number, z: number, w: number, d: number, material?: THREE.Material): void {
  if (!ctx.visuals) return;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), material ?? ctx.materials.stripe);
  mesh.position.set(x, 0.006, z);
  mesh.renderOrder = 1;
  ctx.root.add(mesh);
}

/** 사각 구획 테두리 (4변). */
export function floorFrame(ctx: HangarBuildContext, cx: number, cz: number, w: number, d: number, line = 0.12, material?: THREE.Material): void {
  floorLine(ctx, cx, cz - d / 2, w, line, material);
  floorLine(ctx, cx, cz + d / 2, w, line, material);
  floorLine(ctx, cx - w / 2, cz, line, d, material);
  floorLine(ctx, cx + w / 2, cz, line, d, material);
}

let hazardCache: THREE.CanvasTexture | null = null;

/** 노란·검정 사선 스트라이프 (#EAB308). */
export function hazardStripeTexture(): THREE.CanvasTexture {
  if (hazardCache) return hazardCache;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#16181B';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = PALETTE.stripe;
  for (let i = -128; i < 256; i += 64) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 32, 0);
    g.lineTo(i + 32 + 128, 128);
    g.lineTo(i + 128, 128);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  hazardCache = tex;
  return tex;
}

export interface SignLine {
  readonly text: string;
  readonly color: string;
  readonly size: number;
}

/** 다이제틱 표시판 (설비 표면에 붙는 글자판, 팝업 아님). */
export function signPanel(ctx: HangarBuildContext, lines: readonly SignLine[], widthMeters: number, heightMeters: number, at: readonly [number, number, number], rotY: number, opts: { background?: string; border?: string; emissive?: number; parent?: THREE.Object3D } = {}): THREE.Mesh | null {
  if (!ctx.visuals) return null;
  const pxPerMeter = 256;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(widthMeters * pxPerMeter));
  canvas.height = Math.max(32, Math.round(heightMeters * pxPerMeter));
  const g = canvas.getContext('2d')!;
  g.fillStyle = opts.background ?? '#101215';
  g.fillRect(0, 0, canvas.width, canvas.height);
  if (opts.border) {
    g.strokeStyle = opts.border;
    g.lineWidth = Math.max(4, canvas.height * 0.05);
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, canvas.width - g.lineWidth, canvas.height - g.lineWidth);
  }
  const total = lines.reduce((s, l) => s + l.size * 1.25, 0);
  let y = (canvas.height - total * canvas.height) / 2;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (const line of lines) {
    const px = Math.round(line.size * canvas.height);
    g.font = `700 ${px}px Consolas, "D2Coding", "Malgun Gothic", monospace`;
    g.fillStyle = line.color;
    g.fillText(line.text, canvas.width / 2, y, canvas.width * 0.92);
    y += line.size * 1.25 * canvas.height;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#FFFFFF', emissiveIntensity: opts.emissive ?? 0.55, roughness: 0.6, metalness: 0.1 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthMeters, heightMeters), mat);
  mesh.position.set(at[0], at[1], at[2]);
  mesh.rotation.y = rotY;
  (opts.parent ?? ctx.root).add(mesh);
  return mesh;
}

/** 포커스 하이라이트: 지정 메시들의 발광 강도를 잠깐 올린다 (림 하이라이트 대용, 재질을 복제해 공유 재질은 건드리지 않음). */
export class FocusHighlighter {
  private readonly targets: Array<{ mat: THREE.MeshStandardMaterial; base: number; baseColor: THREE.Color }> = [];
  private readonly boost: number;
  private readonly tint: THREE.Color;

  constructor(meshes: readonly (THREE.Mesh | null)[], boost: number, tintHex: string = PALETTE.cyan) {
    this.boost = boost;
    this.tint = new THREE.Color(tintHex);
    for (const mesh of meshes) {
      if (!mesh) continue;
      const src = mesh.material;
      if (!(src instanceof THREE.MeshStandardMaterial)) continue;
      const mat = src.clone();
      mesh.material = mat;
      this.targets.push({ mat, base: mat.emissiveIntensity, baseColor: mat.emissive.clone() });
    }
  }

  set(focused: boolean): void {
    for (const t of this.targets) {
      if (focused) {
        // 원래 발광이 없던 재질은 청록 림 빛을 boost 세기로만 얹는다
        if (t.baseColor.getHex() === 0) {
          t.mat.emissive.copy(this.tint);
          t.mat.emissiveIntensity = this.boost * 0.35;
        } else t.mat.emissiveIntensity = t.base + this.boost;
      } else {
        t.mat.emissive.copy(t.baseColor);
        t.mat.emissiveIntensity = t.base;
      }
    }
  }
}
````

## src/Bunker/Hangar/HangarWorkshops.ts (수정)

````typescript
/**
 * 좌우 공방 구역 + 입구 쪽 강화 단말기 프레임.
 * - 우측 2차 가공 공방 베이스: Step 6 설비 3종(고압 용광로·열에너지 추출기·화학 정제기) 받침대, 구리 전력 배선,
 *   바닥 자석 컨베이어 연결 소켓 3개(IAttachableConveyorSocket, 1단계에서는 미연결 상태 유지).
 * - 좌측 정밀 복원 구역: 상부 작업 스포트라이트 아래 유압 바이스·전원 클램프 거치대가 놓인 파츠 복원대 베이스
 *   (ICarryReceiver: 회수함에서 꺼낸 석화 파츠를 바이스에 물리면 ClampedOnBench).
 * - 다이제틱 강화 단말기 프레임 (Step 8 연동용 물리 콘솔).
 */
import * as THREE from 'three';
import type { IAttachableConveyorSocket } from '../../Core/Contracts/IAttachableConveyorSocket.ts';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { PartLifecycleState, isBulkRawMaterial } from '../../Data/Enums/index.ts';
import type { RawMaterialType } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { FocusHighlighter, PALETTE, box, signPanel, strut } from './HangarKit.ts';
import type { HangarBuildContext } from './HangarKit.ts';

/** 바닥 플랜지형 자석 컨베이어 소켓 (2단계 자동화 확장 예약). */
export class ConveyorSocketFlange implements IAttachableConveyorSocket {
  readonly socketId: string;
  private feedId: string | null = null;
  private automationUnlocked = false;
  private deposit: (type: RawMaterialType, amount: number) => void;
  private readonly statusMaterial: THREE.MeshStandardMaterial | null;

  constructor(socketId: string, deposit: (type: RawMaterialType, amount: number) => void, statusMaterial: THREE.MeshStandardMaterial | null) {
    this.socketId = socketId;
    this.deposit = deposit;
    this.statusMaterial = statusMaterial;
    this.refresh();
  }

  get isConnected(): boolean {
    return this.feedId !== null;
  }

  get connectedFeedId(): string | null {
    return this.feedId;
  }

  /** Step 6: 공급선 원석이 회수함 대신 받침대 위 가공 설비 대기열로 들어가게 다시 잇는다. */
  bindDeposit(deposit: (type: RawMaterialType, amount: number) => void): void {
    this.deposit = deposit;
  }

  get automationUnlockedState(): boolean {
    return this.automationUnlocked;
  }

  /** 2단계(엑소슈트 이후) 자동화 해금 시 호출된다. 1단계에서는 false로 남아 연결을 거부한다. */
  setAutomationUnlocked(unlocked: boolean): void {
    this.automationUnlocked = unlocked;
    if (!unlocked) this.feedId = null;
    this.refresh();
  }

  tryAttachAutomationFeed(feedId: string): boolean {
    if (!this.automationUnlocked || feedId.trim() === '' || this.feedId !== null) return false;
    this.feedId = feedId;
    this.refresh();
    return true;
  }

  pushAutomatedInput(type: RawMaterialType, amount: number): void {
    if (!this.isConnected) throw new Error(`[ConveyorSocket] ${this.socketId}: 연결된 자동화 공급선이 없습니다.`);
    if (!isBulkRawMaterial(type)) throw new Error('[ConveyorSocket] 석화 파츠는 컨베이어로 옮길 수 없습니다.');
    if (!Number.isInteger(amount) || amount <= 0) throw new RangeError(`[ConveyorSocket] 수량이 잘못되었습니다: ${amount}`);
    this.deposit(type, amount);
  }

  private refresh(): void {
    if (!this.statusMaterial) return;
    const color = this.isConnected ? PALETTE.cyan : this.automationUnlocked ? PALETTE.coldWhite : '#3A4048';
    this.statusMaterial.color.set(color);
    this.statusMaterial.emissive.set(color);
    this.statusMaterial.emissiveIntensity = this.isConnected ? 1.6 : 0.25;
  }
}

export interface HangarWorkshops {
  readonly sockets: readonly ConveyorSocketFlange[];
  readonly benchReceiver: ICarryReceiver;
  readonly terminal: IInteractable;
  readonly benchSpot: THREE.SpotLight | null;
  /** 바이스에 물린 파츠 아이템 id (없으면 null). */
  clampedItemId(): string | null;
  update(dt: number, timeSec: number): void;
}

export interface HangarWorkshopsDeps {
  readonly bus: GameEventBus;
  readonly parts: PartProgressModel;
  readonly depositToBin: (type: RawMaterialType, amount: number) => void;
}

export function buildHangarWorkshops(ctx: HangarBuildContext, deps: HangarWorkshopsDeps): HangarWorkshops {
  const cfg = ctx.config;
  const m = ctx.materials;
  const L = cfg.layout;
  const halfW = cfg.hangarDimensions.widthMeters / 2;

  // ───────── 우측 2차 가공 공방: 설비 받침대 3개 ─────────
  const wr = L.workshopRight;
  const bays = [
    { id: 'FURNACE', title: 'HIGH-PRESSURE FURNACE BAY', ko: '고압 용광로 설치 구역' },
    { id: 'THERMAL', title: 'THERMAL EXTRACTOR BAY', ko: '열에너지 추출기 설치 구역' },
    { id: 'CHEM', title: 'CHEMICAL REFINER BAY', ko: '화학 정제기 설치 구역' },
  ] as const;
  const ps = wr.pedestalSizeMeters;
  const sockets: ConveyorSocketFlange[] = [];
  wr.pedestalZ.forEach((z, i) => {
    const bay = bays[i];
    box(ctx, [ps, 0.36, ps], [wr.x, 0.18, z], { material: m.darkSteel, name: `StationPedestal_${bay.id}` });
    if (ctx.visuals) {
      // 받침대 볼트 앵커 + 안전 테두리
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 8), m.steel);
        bolt.position.set(wr.x + sx * (ps / 2 - 0.25), 0.41, z + sz * (ps / 2 - 0.25));
        ctx.root.add(bolt);
      }
      box(ctx, [ps + 0.3, 0.02, 0.15], [wr.x, 0.01, z - ps / 2 - 0.2], { material: m.hazard, collider: 'none' });
      box(ctx, [ps + 0.3, 0.02, 0.15], [wr.x, 0.01, z + ps / 2 + 0.2], { material: m.hazard, collider: 'none' });
      // 구리 전력 배선: 벽 전원반 → 바닥 케이블 트레이 → 받침대 단자함
      const panelX = halfW - 0.2;
      box(ctx, [0.3, 1.2, 0.8], [panelX, 2.2, z], { material: m.darkSteel, collider: 'none', name: 'PowerPanel' });
      box(ctx, [0.05, 0.12, 0.12], [panelX - 0.17, 2.6, z + 0.25], { material: m.coldLed, collider: 'none' });
      for (const dz of [-0.16, 0, 0.16]) {
        strut(ctx, { x: panelX - 0.1, y: 1.6, z: z + dz }, { x: panelX - 0.1, y: 0.06, z: z + dz }, 0.035, m.copper);
        strut(ctx, { x: panelX - 0.1, y: 0.06, z: z + dz }, { x: wr.x + ps / 2 + 0.05, y: 0.06, z: z + dz }, 0.035, m.copper);
      }
      box(ctx, [0.4, 0.3, 0.6], [wr.x + ps / 2 - 0.25, 0.51, z], { material: m.steel, collider: 'none', name: 'PedestalJunctionBox' });
      signPanel(ctx, [
        { text: bay.title, color: PALETTE.stripe, size: 0.3 },
        { text: `${bay.ko} · 전력 배선 완료`, color: '#F0F8FF', size: 0.22 },
      ], 2.4, 0.5, [halfW - 0.02, 3.4, z], -Math.PI / 2, { border: PALETTE.stripe, emissive: 0.6 });
    }
    // 자석 컨베이어 연결 소켓 (바닥 플랜지)
    let status: THREE.MeshStandardMaterial | null = null;
    if (ctx.visuals) {
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.08, 24), m.steel);
      flange.position.set(wr.socketX, 0.04, z);
      flange.name = `ConveyorSocket_${bay.id}`;
      ctx.root.add(flange);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.06, 6), m.darkSteel);
        bolt.position.set(wr.socketX + Math.cos(a) * 0.35, 0.1, z + Math.sin(a) * 0.35);
        ctx.root.add(bolt);
      }
      status = new THREE.MeshStandardMaterial({ color: '#3A4048', emissive: '#3A4048', roughness: 0.4, toneMapped: false });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 6, 24), status);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(wr.socketX, 0.09, z);
      ctx.root.add(ring);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16), m.darkSteel);
      cap.position.set(wr.socketX, 0.1, z);
      ctx.root.add(cap);
    }
    sockets.push(new ConveyorSocketFlange(`ConveyorSocket_${bay.id}`, deps.depositToBin, status));
  });

  // ───────── 좌측 정밀 복원 구역: 파츠 복원대 베이스 ─────────
  const wl = L.workshopLeft;
  const [bw, bh, bd] = wl.benchSizeMeters;
  const benchX = wl.x;
  const benchZ = wl.benchZ;
  const bench = box(ctx, [bw, bh, bd], [benchX, bh / 2, benchZ], { material: m.darkSteel, collider: 'fixture', name: 'PartRestorationBench' });
  let vise: THREE.Group | null = null;
  if (ctx.visuals) {
    box(ctx, [bw + 0.06, 0.06, bd + 0.06], [benchX, bh + 0.03, benchZ], { material: m.steel, collider: 'none' });
    // 유압 바이스 (고정 턱 + 이동 턱 + 스크루)
    vise = new THREE.Group();
    vise.name = 'HydraulicVise';
    vise.position.set(benchX, bh + 0.06, benchZ);
    ctx.root.add(vise);
    box(ctx, [0.18, 0.34, 0.62], [-0.42, 0.17, 0], { material: m.stripe, collider: 'none', parent: vise });
    box(ctx, [0.18, 0.34, 0.62], [0.42, 0.17, 0], { material: m.stripe, collider: 'none', parent: vise, name: 'ViseMovingJaw' });
    strut(ctx, { x: 0.5, y: 0.17, z: 0 }, { x: 0.95, y: 0.17, z: 0 }, 0.035, m.steel, vise);
    box(ctx, [1.0, 0.08, 0.7], [0, 0.04, 0], { material: m.steel, collider: 'none', parent: vise });
    // 전원 클램프 거치대 (양쪽 집게 + 케이블)
    for (const side of [-1, 1]) {
      box(ctx, [0.12, 0.5, 0.12], [benchX + side * (bw / 2 - 0.12), bh + 0.25, benchZ - bd / 2 + 0.12], { material: m.steel, collider: 'none' });
      box(ctx, [0.2, 0.08, 0.14], [benchX + side * (bw / 2 - 0.12), bh + 0.52, benchZ - bd / 2 + 0.12], { material: side < 0 ? m.lockedLed : m.rubber, collider: 'none', name: 'PowerClampHolder' });
      strut(ctx, { x: benchX + side * (bw / 2 - 0.12), y: bh + 0.5, z: benchZ - bd / 2 + 0.12 }, { x: benchX + side * (bw / 2 + 0.1), y: 0.05, z: benchZ - bd / 2 - 0.3 }, 0.02, side < 0 ? m.copper : m.rubber);
    }
    // 상부 작업 스포트라이트 붐
    strut(ctx, { x: -halfW + 0.3, y: wl.spotHeightMeters, z: benchZ }, { x: benchX, y: wl.spotHeightMeters, z: benchZ }, 0.06, m.darkSteel);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 0.4, 14, 1, true), m.darkSteel);
    head.position.set(benchX, wl.spotHeightMeters - 0.2, benchZ);
    ctx.root.add(head);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.3, 18), m.coldLed);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(benchX, wl.spotHeightMeters - 0.41, benchZ);
    ctx.root.add(lens);
    signPanel(ctx, [
      { text: 'PART RESTORATION BENCH', color: PALETTE.cyan, size: 0.32 },
      { text: '파츠 복원대 · 석화 파츠를 바이스에 고정', color: '#F0F8FF', size: 0.22 },
    ], 2.4, 0.52, [-halfW + 0.02, 2.4, benchZ], Math.PI / 2, { border: PALETTE.cyan, emissive: 0.6 });
  }
  let benchSpot: THREE.SpotLight | null = null;
  if (ctx.visuals) {
    benchSpot = new THREE.SpotLight(PALETTE.coldWhite, cfg.lighting.benchSpotIntensity, 9, Math.PI / 7, 0.45, 1.4);
    benchSpot.position.set(benchX, wl.spotHeightMeters - 0.45, benchZ);
    benchSpot.target.position.set(benchX, bh, benchZ);
    benchSpot.name = 'RestorationBenchSpot';
    ctx.root.add(benchSpot, benchSpot.target);
  }
  const benchHighlight = new FocusHighlighter([bench.mesh], cfg.humanRig.interaction.focusEmissiveBoost);
  let clamped: ICarryableItem | null = null;
  const benchReceiver: ICarryReceiver = {
    receiverId: 'PartRestorationBench',
    canReceive: (item) => {
      if (clamped) return { ok: false, reason: '바이스에 이미 파츠가 물려 있습니다' };
      if (item.payload.kind !== 'CarryablePart') return { ok: false, reason: '복원대에는 석화 파츠만 고정합니다 (원석 바구니는 가공 설비로)' };
      if (item.payload.partState !== PartLifecycleState.InBunkerRecoveryBin) return { ok: false, reason: '이 파츠는 복원대에 고정할 수 없는 상태입니다' };
      return { ok: true, reason: '' };
    },
    receivePrompt: (item) => `[E] 파츠 복원대 바이스에 고정 — ${item.displayName}`,
    receive: (item) => {
      if (item.payload.kind !== 'CarryablePart') return false;
      if (!deps.parts.transition(item.payload.partId, PartLifecycleState.ClampedOnBench)) return false;
      item.onPlaced({ x: benchX + ctx.origin.x, y: bh + 0.1 + ctx.origin.y, z: benchZ + ctx.origin.z }, Math.PI / 2, 'fixed');
      clamped = item;
      deps.bus.publish('BunkerNotice', { text: `${item.displayName} — 복원대 바이스 고정 완료`, tone: 'info' });
      return true;
    },
  };
  const benchFocus: IInteractable = {
    get diegeticPromptText() {
      return clamped ? `파츠 복원대 — ${clamped.displayName} 고정됨` : '파츠 복원대 — 석화 파츠를 들고 오면 바이스에 고정';
    },
    canInteract: false,
    onFocusEnter: () => benchHighlight.set(true),
    onFocusExit: () => benchHighlight.set(false),
    interact: () => undefined,
  };
  if (bench.collider) ctx.registerInteractable(bench.collider, benchFocus, benchReceiver);

  // ───────── 다이제틱 강화 단말기 프레임 ─────────
  const [ux, , uz] = L.upgradeTerminal.position;
  const terminalBody = box(ctx, [1.3, 1.7, 0.55], [ux, 0.85, uz], { material: m.darkSteel, collider: 'fixture', name: 'UpgradeTerminalAnchor' });
  let terminalScreen: THREE.MeshStandardMaterial | null = null;
  if (ctx.visuals) {
    box(ctx, [1.1, 0.7, 0.06], [ux, 1.95, uz + 0.1], { material: m.steel, collider: 'none' });
    terminalScreen = new THREE.MeshStandardMaterial({ color: '#0B1A1D', emissive: PALETTE.cyan, emissiveIntensity: 0.15, roughness: 0.3, toneMapped: false });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.58), terminalScreen);
    screen.position.set(ux, 1.95, uz + 0.135);
    ctx.root.add(screen);
    signPanel(ctx, [{ text: 'UPGRADE LINK // STANDBY', color: PALETTE.cyan, size: 0.34 }, { text: '강화 단말기 · 전원 대기', color: '#F0F8FF', size: 0.26 }], 0.94, 0.28, [ux, 1.95, uz + 0.14], 0, { background: '#071214', emissive: 0.9 });
    box(ctx, [1.2, 0.08, 0.5], [ux, 1.2, uz + 0.4], { material: m.steel, collider: 'none', rotX: -0.3 });
  }
  const terminalHighlight = new FocusHighlighter([terminalBody.mesh], cfg.humanRig.interaction.focusEmissiveBoost);
  const terminal: IInteractable = {
    diegeticPromptText: '[E] 다이제틱 강화 단말기 — 전원 대기',
    canInteract: true,
    onFocusEnter: () => terminalHighlight.set(true),
    onFocusExit: () => terminalHighlight.set(false),
    interact: () => deps.bus.publish('BunkerNotice', { text: '강화 단말기 전원 대기 중 — 가공 재화 공급 라인 연결 필요', tone: 'info' }),
  };
  if (terminalBody.collider) ctx.registerInteractable(terminalBody.collider, terminal);

  return {
    sockets,
    benchReceiver,
    terminal,
    benchSpot,
    clampedItemId: () => clamped?.itemId ?? null,
    update: (_dt, timeSec) => {
      if (terminalScreen) terminalScreen.emissiveIntensity = 0.12 + 0.06 * (0.5 + 0.5 * Math.sin(timeSec * 1.3));
      if (vise) vise.children[1]?.position.setX(clamped ? 0.3 : 0.42);
    },
  };
}
````

## src/Bunker/Interaction/BunkerHud.ts (수정)

````typescript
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
````

## src/Bunker/README.md (수정)

````markdown
# Bunker

Step 5: 개방형 수직 격납고 벙커 화이트박스 + 인간 1.8m 1인칭 조작 + 드론 원격 관제 콘솔 전환.
작은 방으로 나누지 않은 24 × 30 × 14m 한 공간이며, 벙커 원점은 월드 (0, 0, 18)이다 (입구 벽 = 외부 지형 끝 z 3).

| 폴더/파일 | 역할 |
|---|---|
| `BunkerHangar.ts` | 격납고 전체 조립 (`buildBunkerHangar`), 조명 블렌드, 좌표 변환 |
| `ViewLayers.ts` | 기체별 화면 요소 격리 규칙 (FPV 피드·HUD·뷰모델 / 벙커 조준점) — main과 검증기가 공용 |
| `Hangar/HangarKit.ts` | 팔레트·재질·상자/콜라이더 공용 함수, 포커스 하이라이트 |
| `Hangar/HangarStructure.ts` | 바닥·벽·지붕, 2층 캣워크(4.6m)·계단, 천장 갠트리 크레인, 잠긴 2단계 에어락 / 3단계 초대형 방폭문, 드론 해치 |
| `Hangar/HangarDocks.ts` | 엑소슈트 조립 도크(파츠 LED 5개·레버) + 비어 있는 타이탄 도크 |
| `Hangar/HangarWorkshops.ts` | 2차 가공 공방 받침대 3종(컨베이어 소켓 잠김) · 파츠 복원대 · 업그레이드 단말 |
| `Carry/` | 양손 운반 (`CarrySlotController`: 들기 0.28초·흔들림·G 내려놓기), 원석 바구니·파츠 실물 |
| `Interaction/` | 시선 구 캐스트 2.4m 상호작용, 벙커 HUD(조준점·라벨·안내·운반 표시) |
| `Recovery/BunkerRecoveryBin.ts` | 재고 ↔ 회수함 실물 맞추기 (바구니 10개 단위, 손실 뒤 남은 양만 스폰) |
| `Processing/` | Step 6 2차 가공 공방: `BaseProcessingStation`(IDLE → ACTIVE_SPECTACLE → BACKGROUND_RUNNING, 소수 나머지 버퍼, 자동화 소켓) + `FurnaceStation`·`ThermalExtractorStation`·`ChemicalRefinerStation`, 호퍼(`HopperIntake`), 배출 트레이(`OutputTray`), 입자·배선 펄스(`WorkshopFx`), 조립(`ProcessingWorkshop`) |
| `Console/` | 원격 관제 콘솔(모니터 미리보기), 0.65초 줌 → 0.35초 동기화 글리치 → 출격 / 귀환 핸드오프 |

검증: `node src/Debug/runVerifiers.ts` (Step 5 = `Debug/Step5BunkerVerifier.ts`, Step 6 = `Debug/Step6WorkshopVerifier.ts`),
브라우저 `window.__volcano.bunker` (키 6·7·8·U), `window.__volcano.workshop` (키 5 공방 순간이동 · Y RefineryYield +1 · I 시험 원석 바구니).
가공 설비 수치는 모두 `Data/Configs/processing_stations.config.json`, 정제 배율은 stage1 RefineryYield 수식(1.0 + 0.15 × (Lv − 1))에서 온다.
Step 7~8 예정: 파츠 복원대 10초 수동 박리 의식, 엑소슈트 도크 장착.
````

## src/Bunker/Recovery/BunkerRecoveryBin.ts (수정)

````typescript
/**
 * 드론 해치 옆 대형 물리 회수함 (BunkerRecoveryBin, 1.8 × 0.75 × 1.2m 열린 철제 바구니).
 * 귀환 데이터는 이미 BunkerInventory(원자재)·PartProgressModel(파츠)에 반영되어 있고, 회수함은 그것을 "실물"로 만든다:
 *  - 원자재: 종류별로 (재고량 − 이미 바구니로 나와 있는 수량)을 crateCapacityUnits씩 나눠 RawMaterialCrate로 스폰.
 *    불변식: 종류별 바구니 수량 합 == inventory.binAmount(종류).  (긴급 회수면 손실 뒤 남은 양만 스폰된다)
 *  - 파츠: InBunkerRecoveryBin 상태인데 아직 실물이 없는 파츠마다 CarryablePartItem 스폰.
 *  - 슬롯: 가로 slotColumns × 세로 slotRows × 층 layers 칸에 위에서 spawnDropHeightMeters 떨어뜨려 쌓고,
 *    칸이 모자라면 회수함 옆 바닥 대기열(overflowStart, overflowStepMeters 간격)에 놓는다.
 *  - 다시 넣기: ICarryReceiver라서 들고 있던 바구니·석화 파츠를 빈 칸에 되돌려 놓을 수 있다.
 * 파츠 상태 전이(→ InBunkerRecoveryBin) 이벤트 PartLifecycleChanged는 귀환 처리(SortieRecovery)가 발행하고,
 * 회수함은 스폰 결과를 RecoveryBinSpawned로 알린다.
 */
import * as THREE from 'three';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { ALL_EXOSUIT_PARTS, BULK_RAW_MATERIALS, PartLifecycleState } from '../../Data/Enums/index.ts';
import type { ExosuitPartId, RawMaterialType } from '../../Data/Enums/index.ts';
import type { BunkerInventory } from '../../Data/Models/BunkerInventory.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { CarryablePartItem, MATERIAL_DISPLAY_NAMES, RawMaterialCrate } from '../Carry/CarryItems.ts';
import type { CarryProp, CarryPropContext } from '../Carry/CarryProp.ts';
import { FocusHighlighter, PALETTE, box, signPanel } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';
import type { InteractionRegistry } from '../Interaction/InteractionRegistry.ts';

/** 수량을 용량 단위 묶음으로 나눈다: 23, 10 → [10, 10, 3]. */
export function splitIntoCrates(units: number, capacity: number): number[] {
  const out: number[] = [];
  let left = Math.max(0, Math.floor(units));
  while (left > 0) {
    const n = Math.min(capacity, left);
    out.push(n);
    left -= n;
  }
  return out;
}

export interface RecoveryBinOptions {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly registry: InteractionRegistry;
  readonly propContext: CarryPropContext;
}

interface Slot {
  readonly local: THREE.Vector3;
  item: CarryProp | null;
}

export class BunkerRecoveryBin {
  readonly receiver: ICarryReceiver;
  readonly focusTarget: IInteractable;

  private readonly o: RecoveryBinOptions;
  private readonly slots: Slot[] = [];
  private readonly crates: RawMaterialCrate[] = [];
  private readonly partItems = new Map<ExosuitPartId, CarryablePartItem>();
  private overflowCursor = 0;
  private readonly origin: THREE.Vector3;
  private readonly binPos: THREE.Vector3;
  private readonly floorTop: number;

  constructor(options: RecoveryBinOptions) {
    this.o = options;
    const ctx = options.ctx;
    const cfg = ctx.config;
    const b = cfg.layout.recoveryBin;
    this.origin = ctx.origin.clone();
    this.binPos = new THREE.Vector3(b.position[0], b.position[1], b.position[2]);
    const [w, h, d] = b.sizeMeters;
    const m = ctx.materials;
    const wall = 0.06;
    const floorT = 0.1;
    this.floorTop = floorT;
    const [bx, , bz] = b.position;

    // ── 열린 바구니 몸체 (바닥판 + 4벽, 모두 물리 콜라이더) ──
    const floor = box(ctx, [w, floorT, d], [bx, floorT / 2, bz], { material: m.darkSteel, collider: 'fixture', name: 'RecoveryBinFloor' });
    const walls = [
      box(ctx, [w, h, wall], [bx, h / 2, bz - d / 2 + wall / 2], { material: m.steel, collider: 'fixture', name: 'RecoveryBinWall' }),
      box(ctx, [w, h, wall], [bx, h / 2, bz + d / 2 - wall / 2], { material: m.steel, collider: 'fixture', name: 'RecoveryBinWall' }),
      box(ctx, [wall, h, d], [bx - w / 2 + wall / 2, h / 2, bz], { material: m.steel, collider: 'fixture', name: 'RecoveryBinWall' }),
      box(ctx, [wall, h, d], [bx + w / 2 - wall / 2, h / 2, bz], { material: m.steel, collider: 'fixture', name: 'RecoveryBinWall' }),
    ];
    if (ctx.visuals) {
      box(ctx, [w + 0.04, 0.05, wall + 0.02], [bx, h, bz - d / 2 + wall / 2], { material: m.hazard, collider: 'none' });
      box(ctx, [w + 0.04, 0.05, wall + 0.02], [bx, h, bz + d / 2 - wall / 2], { material: m.hazard, collider: 'none' });
      // 해치 쪽에서 내려오는 이송 슈트 (드론 회수 → 회수함)
      const [hx, , hz] = cfg.layout.droneHatch.position;
      const chute = box(ctx, [0.7, 0.06, Math.hypot(bx - hx, bz - hz) - 0.6], [(bx + hx) / 2 + 0.3, h + 0.35, (bz + hz) / 2], { material: m.grate, collider: 'none', name: 'RecoveryChute' }).mesh;
      if (chute) chute.rotation.y = Math.atan2(bx - hx, bz - hz);
      signPanel(ctx, [
        { text: 'RECOVERY BIN', color: PALETTE.cyan, size: 0.42 },
        { text: '드론 회수함 · 귀환물 자동 이송', color: '#F0F8FF', size: 0.3 },
      ], 1.3, 0.34, [bx, h * 0.55, bz - d / 2 - 0.005], Math.PI, { border: PALETTE.cyan, emissive: 0.65 });
    }

    // ── 슬롯 격자 ──
    const cols = b.slotColumns;
    const rows = b.slotRows;
    const crateH = cfg.items.crateSizeMeters[1];
    for (let layer = 0; layer < b.layers; layer++) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = bx - w / 2 + wall + ((w - 2 * wall) * (c + 0.5)) / cols;
          const z = bz - d / 2 + wall + ((d - 2 * wall) * (r + 0.5)) / rows;
          this.slots.push({ local: new THREE.Vector3(x, floorT + layer * (crateH + 0.02), z), item: null });
        }
      }
    }

    const highlight = new FocusHighlighter([floor.mesh, ...walls.map((x) => x.mesh)], cfg.humanRig.interaction.focusEmissiveBoost);
    this.receiver = {
      receiverId: 'BunkerRecoveryBin',
      canReceive: (item: ICarryableItem) => {
        if (item.payload.kind === 'CarryablePart' && item.payload.partState !== PartLifecycleState.InBunkerRecoveryBin) {
          return { ok: false, reason: '복원 공정이 시작된 파츠는 회수함에 넣지 않습니다' };
        }
        if (!this.freeSlot(0)) return { ok: false, reason: '회수함 1층 칸이 가득 찼습니다 — 바닥에 [G]로 내려놓으세요' };
        return { ok: true, reason: '' };
      },
      receivePrompt: (item) => `[E] 회수함에 되돌려 놓기 — ${item.displayName}`,
      receive: (item) => {
        const slot = this.freeSlot(0) ?? this.freeSlot(1);
        if (!slot) return false;
        slot.item = item as CarryProp;
        item.onPlaced(this.toWorld(slot.local, 0.02), 0, 'dynamic');
        return true;
      },
    };
    const crates = this.crates;
    const partItems = this.partItems;
    this.focusTarget = {
      get diegeticPromptText() {
        const inBin = [...partItems.values()].filter((p) => p.partState === PartLifecycleState.InBunkerRecoveryBin).length;
        return `드론 회수함 — 원석 바구니 ${crates.filter((c) => !c.isDisposed).length}개 · 석화 파츠 ${inBin}개`;
      },
      canInteract: false,
      onFocusEnter: () => highlight.set(true),
      onFocusExit: () => highlight.set(false),
      interact: () => undefined,
    };
    for (const part of [floor, ...walls]) if (part.collider) ctx.registerInteractable(part.collider, this.focusTarget, this.receiver);
  }

  /** 지금 존재하는 바구니 (회수함 안·바닥·손 위 모두). */
  get allCrates(): readonly RawMaterialCrate[] {
    return this.crates.filter((c) => !c.isDisposed);
  }

  get allPartItems(): readonly CarryablePartItem[] {
    return [...this.partItems.values()];
  }

  /** 종류별 바구니 수량 합. */
  crateUnits(type: RawMaterialType): number {
    return this.allCrates.filter((c) => c.material === type).reduce((s, c) => s + c.units, 0);
  }

  /** 회수함 칸에 들어 있는 물체 수 (검증용). */
  get occupiedSlots(): number {
    this.releaseMovedSlots();
    return this.slots.filter((s) => s.item).length;
  }

  /**
   * 재고와 실물을 맞춘다: 모자란 만큼 바구니·파츠를 스폰하고 (넘치면 회수함 바구니부터 덜어 낸다).
   * kind는 이벤트 표시용 (정상/긴급 귀환, 시작 시 동기화는 'normal').
   */
  reconcile(kind: 'normal' | 'emergency'): { crates: Array<{ material: RawMaterialType; units: number }>; parts: ExosuitPartId[] } {
    this.releaseMovedSlots();
    const spawnedCrates: Array<{ material: RawMaterialType; units: number }> = [];
    const capacity = this.o.ctx.config.items.crateCapacityUnits;
    for (const type of BULK_RAW_MATERIALS) {
      const delta = this.o.inventory.binAmount(type) - this.crateUnits(type);
      if (delta > 0) {
        for (const units of splitIntoCrates(delta, capacity)) {
          const crate = new RawMaterialCrate(this.o.propContext, type, units);
          this.crates.push(crate);
          this.o.registry.registerCarryable(crate);
          this.spawnIntoSlot(crate);
          spawnedCrates.push({ material: type, units });
        }
      } else if (delta < 0) {
        this.removeUnits(type, -delta);
      }
    }
    const spawnedParts: ExosuitPartId[] = [];
    for (const partId of ALL_EXOSUIT_PARTS) {
      if (this.partItems.has(partId)) {
        this.partItems.get(partId)!.refreshLook();
        continue;
      }
      if (this.o.parts.stateOf(partId) !== PartLifecycleState.InBunkerRecoveryBin) continue;
      const name = this.o.partsConfig.parts.find((p) => p.partId === partId)?.displayName ?? partId;
      const item = new CarryablePartItem(this.o.propContext, partId, name, this.o.parts);
      this.partItems.set(partId, item);
      this.o.registry.registerCarryable(item);
      this.spawnIntoSlot(item);
      spawnedParts.push(partId);
    }
    if (spawnedCrates.length || spawnedParts.length) {
      this.o.bus.publish('RecoveryBinSpawned', { kind, crates: spawnedCrates, parts: spawnedParts });
      const summary = [
        ...spawnedCrates.reduce((acc, c) => acc.set(c.material, (acc.get(c.material) ?? 0) + c.units), new Map<RawMaterialType, number>()),
      ].map(([t, n]) => `${MATERIAL_DISPLAY_NAMES[t]} ${n}`);
      if (spawnedParts.length) summary.push(`석화 파츠 ${spawnedParts.length}`);
      this.o.bus.publish('BunkerNotice', { text: `회수함 도착 — ${summary.join(' · ')}`, tone: 'info' });
    }
    return { crates: spawnedCrates, parts: spawnedParts };
  }

  /**
   * Step 6: 바구니를 가공 설비 호퍼에 쏟는다 → 회수함 재고에서 그 수량을 빼고 상호작용 등록을 푼다.
   * 바구니 메시는 투입 연출(0.45초)에 쓰이고 호퍼가 끝에 dispose한다. 불변식(바구니 합 == 재고)은 그대로 유지된다.
   */
  releaseCrateForProcessing(crate: RawMaterialCrate): number {
    if (crate.isDisposed || crate.units <= 0) return 0;
    const units = crate.units;
    const taken = this.o.inventory.takeFromBin(crate.material, units);
    if (taken > 0) crate.consume(taken);
    this.o.registry.unregister(crate.colliderHandle);
    return taken;
  }

  /** 매 렌더 프레임: 바닥에 있는 물체 시각 동기화. */
  syncVisuals(): void {
    for (const c of this.crates) c.syncVisual();
    for (const p of this.partItems.values()) p.syncVisual();
  }

  private spawnIntoSlot(item: CarryProp): void {
    const slot = this.freeSlot(0) ?? this.freeSlot(1);
    const drop = this.o.ctx.config.items.spawnDropHeightMeters;
    if (slot) {
      slot.item = item;
      item.onPlaced(this.toWorld(slot.local, drop), 0, 'dynamic');
      return;
    }
    // 대기열: 회수함 옆 바닥 격자
    const b = this.o.ctx.config.layout.recoveryBin;
    const i = this.overflowCursor++;
    const col = i % b.overflowColumns;
    const row = Math.floor(i / b.overflowColumns);
    const local = new THREE.Vector3(b.overflowStart[0] + col * b.overflowStepMeters, b.overflowStart[1], b.overflowStart[2] + row * b.overflowStepMeters);
    item.onPlaced(this.toWorld(local, drop), 0, 'dynamic');
  }

  private freeSlot(layer: number): Slot | null {
    this.releaseMovedSlots();
    const perLayer = this.o.ctx.config.layout.recoveryBin.slotColumns * this.o.ctx.config.layout.recoveryBin.slotRows;
    const start = layer * perLayer;
    for (let i = start; i < Math.min(this.slots.length, start + perLayer); i++) {
      if (!this.slots[i].item) {
        // 2층 칸은 바로 아래 1층 칸이 차 있을 때만 쓴다
        if (layer > 0 && !this.slots[i - perLayer].item) continue;
        return this.slots[i];
      }
    }
    return null;
  }

  /** 칸에서 집혀 나갔거나 멀리 굴러간 물체는 칸을 비운다. */
  private releaseMovedSlots(): void {
    const center = new THREE.Vector3();
    const b = this.o.ctx.config.layout.recoveryBin;
    for (const slot of this.slots) {
      const item = slot.item;
      if (!item) continue;
      if (item.isDisposed || item.isCarried || item.pickupLocked) {
        slot.item = null;
        continue;
      }
      item.worldCenter(center);
      const local = center.sub(this.origin);
      if (Math.abs(local.x - this.binPos.x) > b.sizeMeters[0] / 2 || Math.abs(local.z - this.binPos.z) > b.sizeMeters[2] / 2) slot.item = null;
    }
  }

  private removeUnits(type: RawMaterialType, units: number): void {
    let left = units;
    // 손에 들린 바구니는 마지막에 덜어 낸다
    const ordered = this.allCrates.filter((c) => c.material === type).sort((a, b) => Number(a.isCarried) - Number(b.isCarried));
    for (const crate of ordered) {
      if (left <= 0) break;
      const take = Math.min(left, crate.units);
      left -= take;
      if (crate.consume(take)) {
        this.o.registry.unregister(crate.colliderHandle);
        crate.dispose();
      }
    }
  }

  private toWorld(local: THREE.Vector3, lift: number): { x: number; y: number; z: number } {
    return { x: local.x + this.origin.x, y: local.y + this.origin.y + lift, z: local.z + this.origin.z };
  }

  /** 바닥판 윗면 높이 (로컬). */
  get floorTopY(): number {
    return this.floorTop;
  }
}
````

## src/Core/Contracts/ICarryableItem.ts (수정)

````typescript
import type { Object3D } from 'three';
import type { ExosuitPartId, PartLifecycleState, RawMaterialType } from '../../Data/Enums/index.ts';

/** Step 5: 1인칭 양손 운반 대상 종류. */
export type CarryKind = 'RawMaterialCrate' | 'CarryablePart';

/** 운반 물체가 담고 있는 실물 데이터 (바구니 = 원자재 묶음, 파츠 = 석화/복원 파츠). */
export type CarryPayload =
  | { readonly kind: 'RawMaterialCrate'; readonly material: RawMaterialType; readonly units: number }
  | { readonly kind: 'CarryablePart'; readonly partId: ExosuitPartId; readonly partState: PartLifecycleState };

/**
 * 1인칭 양손 운반 계약 (팝업 인벤토리 대신 물리 오브젝트를 직접 들고 옮긴다).
 * 운반 슬롯(CarrySlotController)이 집기·내려놓기 수명주기를 호출한다.
 */
export interface ICarryableItem {
  readonly itemId: string;
  readonly carryKind: CarryKind;
  readonly displayName: string;
  readonly payload: CarryPayload;
  readonly isCarried: boolean;
  /** 손에 들렸을 때 1인칭 앵커에 붙일 시각 메시. */
  readonly visual: Object3D;
  /** 물리 강체를 끄고 손으로 옮겨질 준비를 한다. */
  onPickedUp(): void;
  /** 월드의 지정 위치에 다시 내려놓는다 (물리 강체 재활성). */
  onPlaced(position: { x: number; y: number; z: number }, yawRad: number, settle: 'dynamic' | 'fixed'): void;
}

/**
 * 운반 물체를 받는 설비 (회수함·복원대·도크 슬롯·Step 6 설비 투입구).
 * 받을 수 없으면 reason에 다이제틱 안내 문구를 돌려준다.
 */
export interface ICarryReceiver {
  readonly receiverId: string;
  canReceive(item: ICarryableItem): { readonly ok: boolean; readonly reason: string };
  receive(item: ICarryableItem): boolean;
  /** 포커스 라벨: 예 "[E] 회수함에 되돌려 놓기". */
  receivePrompt(item: ICarryableItem): string;
  /** Step 6 추가(선택): 놓기를 시도했다가 거절됐을 때 설비 쪽 피드백 (호퍼 테두리 점멸 등). */
  onReceiveDenied?(item: ICarryableItem, reason: string): void;
}
````

## src/Core/Contracts/IProcessingStation.ts (수정)

````typescript
import type { ProcessedCurrencyType, RawMaterialType } from '../../Data/Enums/index.ts';

/**
 * Step 6 가공 사이클 상태.
 * IDLE = 대기, ACTIVE_SPECTACLE = 레버·버튼·슬롯으로 돌린 첫 배치의 즉각 연출(2.2~2.5초),
 * BACKGROUND_RUNNING = 남은 원석을 배치 단위로 자동 정련 (출격 중에도 진행).
 */
export type ProcessingCycleState = 'IDLE' | 'ACTIVE_SPECTACLE' | 'BACKGROUND_RUNNING';

/** 2차 가공 설비 추상화 (용광로·주조기, 열에너지 추출·압축기, 화학 정제기). */
export interface IProcessingStation {
  readonly stationId: string;
  readonly acceptedInputs: readonly RawMaterialType[];
  readonly outputCurrency: ProcessedCurrencyType;
  readonly queuedInputCount: number;
  readonly readyOutputCount: number;
  /** Step 6 추가: 현재 가공 사이클 상태. */
  readonly cycleState: ProcessingCycleState;

  /** 받은 수량을 돌려준다 (받을 수 없는 종류면 0). */
  depositRawMaterials(type: RawMaterialType, amount: number): number;
  /** 레버·버튼·슬롯 결합 같은 물리 조작으로 한 사이클을 돌린다. 시작했으면 true. */
  triggerPhysicalCycle(): boolean;
  /** 출격하는 동안 백그라운드 정련. */
  tickBackgroundProcessing(deltaTime: number, outputMultiplier: number): void;
  /** 배출 트레이의 완성품을 거둬 수량을 돌려준다. */
  collectReadyOutput(): number;
}
````

## src/Core/Events/GameEvents.ts (수정)

````typescript
import type { GameState } from '../StateMachine/GameState.ts';
import type { ProcessingCycleState } from '../Contracts/IProcessingStation.ts';
import type {
  ExosuitPartId,
  PartLifecycleState,
  ProcessedCurrencyType,
  RawMaterialType,
  RigStage,
} from '../../Data/Enums/index.ts';

/** 중앙 EventBus의 강타입 이벤트 페이로드. 발행 시 동결되어 구독자가 바꿀 수 없다. */

export interface GameStateChangedEvent {
  readonly previous: GameState;
  readonly current: GameState;
}

export interface ActiveRigChangedEvent {
  readonly stage: RigStage;
  readonly eyeHeightMeters: number;
}

export interface CargoUpdatedEvent {
  readonly currentLoad: number;
  readonly maxCapacity: number;
}

export interface BunkerInventoryChangedEvent {
  readonly currency: ProcessedCurrencyType;
  readonly newAmount: number;
}

export interface PartLifecycleChangedEvent {
  readonly partId: ExosuitPartId;
  readonly newState: PartLifecycleState;
}

export interface GaugeStateEvent {
  readonly current: number;
  readonly max: number;
  readonly isWarning: boolean;
  readonly isDepleted: boolean;
  /** Step 2 추가(선택): 연속 타격 열 부하 비율 0~1. HUD 열부하 바 표시용. */
  readonly heatLoadRatio?: number;
}

/** Step 2 추가: 드론이 다른 열기 구역에 들어갔을 때. FPV 열기 왜곡 강도의 입력. */
export interface ZoneHeatChangedEvent {
  readonly zoneId: string;
  readonly heatMultiplier: number;
  /** Step 4 추가(선택): 구역 고유 열기 연출 강도 0~1 (uHeatIntensity 하한). 없으면 배율에서 환산. */
  readonly ambientHeatVfxIntensity?: number;
  /** Step 4 추가(선택): HUD 표시용 구역 이름. */
  readonly displayName?: string;
}

export interface UpgradeLevelChangedEvent {
  readonly upgradeId: string;
  readonly newLevel: number;
}

/** 명세 외 추가 이벤트: 벙커 회수함(원자재 더미)이 바뀔 때. 회수함 다이제틱 표시용. */
export interface RecoveryBinChangedEvent {
  readonly material: RawMaterialType;
  readonly newAmount: number;
}

/** Step 3 추가: 적재함이 가득 차 원석을 흡입하지 못했을 때. 귀환을 유도하는 경고음·HUD 입력. */
export interface CargoFullEvent {
  readonly currentLoad: number;
  readonly maxCapacity: number;
  /** 들어가지 못하고 지면에 남은 원석 무게 합. */
  readonly strandedWeight: number;
}

/** Step 3 추가: 치즐 조준 대상이 바뀌었을 때 (null = 조준 대상 없음). 레티클 확장 표시용. */
export interface StrikeTargetChangedEvent {
  readonly nodeId: string | null;
  readonly distanceMeters: number;
  /** 'ray' = 정밀 레이캐스트, 'assist' = 수평 시선 투사 보정. */
  readonly mode: 'ray' | 'assist' | null;
}

/** Step 4 추가: 게이지 비율이 경고 기준(20%) 이하로 막 들어왔을 때 (IGaugeSystem.onWarningThresholdEntered 중계). */
export interface GaugeWarningEnteredEvent {
  readonly ratio: number;
}

/** Step 4 추가: 게이지가 0이 된 순간 (IGaugeSystem.onGaugeDepleted 중계). 긴급 강제 회수 트리거. */
export interface GaugeDepletedEvent {
  readonly heatLoad: number;
}

/** Step 4 추가: 치즐 티어가 모자라 노드가 타격을 튕겨 냈을 때 ("상위 치즐 출력 필요" 다이제틱 표시). */
export interface StrikeBlockedEvent {
  readonly nodeId: string;
  readonly requiredTier: number;
  readonly toolTier: number;
}

/** Step 4 추가: 냉각제 카트리지 사용 결과. */
export interface CoolantUsedEvent {
  readonly restoredGauge: number;
  readonly clearedHeat: number;
  readonly cartridgesLeft: number;
}

/** Step 4 추가: 파츠 스캐너 파동 발동. */
export interface ScannerPulseEvent {
  readonly originX: number;
  readonly originZ: number;
  readonly radiusMeters: number;
  readonly signalCount: number;
}

/** Step 4 추가: 귀환 시퀀스 단계 (정상 제염 / 긴급 강제 회수). */
export interface SortieReturnEvent {
  readonly kind: 'normal' | 'emergency';
  readonly phase: 'started' | 'resolved' | 'completed';
  /** resolved 이후: 회수·손실 수량과 재스폰된 파츠. */
  readonly delivered?: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly lost?: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly partsDelivered?: readonly ExosuitPartId[];
  readonly partsRespawned?: readonly ExosuitPartId[];
}

/** Step 5 추가: 인간 시선 상호작용 포커스 (레티클 아래 다이제틱 라벨이 구독한다). */
export interface InteractionFocusChangedEvent {
  readonly targetId: string | null;
  /** 예: "[E] 드론 원격 관제 콘솔 접속". 포커스가 없으면 null. */
  readonly prompt: string | null;
  /** 지금은 실행할 수 없는 상호작용인지 (양손 사용 중 등). */
  readonly blocked: boolean;
}

/** Step 5 추가: 양손 운반 슬롯 상태. */
export interface CarrySlotChangedEvent {
  readonly itemId: string | null;
  readonly carryKind: 'RawMaterialCrate' | 'CarryablePart' | null;
  readonly label: string | null;
}

/** Step 5 추가: 다이제틱 안내 한 줄 (팝업 아님). */
export interface BunkerNoticeEvent {
  readonly text: string;
  readonly tone: 'info' | 'warn';
}

/** Step 5 추가: 콘솔 ↔ 드론 시점 전환 단계. */
export interface ConsoleLinkPhaseEvent {
  readonly phase: 'zoom' | 'sync' | 'sortie' | 'handoffToBunker' | 'bunker';
}

/** Step 5 추가: 귀환물이 회수함에 물리 오브젝트로 스폰됨. */
export interface RecoveryBinSpawnedEvent {
  readonly kind: 'normal' | 'emergency';
  readonly crates: readonly { readonly material: RawMaterialType; readonly units: number }[];
  readonly parts: readonly ExosuitPartId[];
}

/** Step 6 추가: 가공 설비 상태·대기 원석·완성품 수가 바뀜 (설비 표면 LED 표시기·검증용). */
export interface ProcessingStationChangedEvent {
  readonly stationId: string;
  readonly state: ProcessingCycleState;
  readonly queuedInputCount: number;
  readonly readyOutputCount: number;
}

/** Step 6 추가: 호퍼에 원석이 들어감 (바구니 투입 연출 0.45초 뒤 또는 컨베이어 자동 유입). */
export interface HopperDepositedEvent {
  readonly stationId: string;
  readonly material: RawMaterialType;
  readonly amount: number;
  readonly queuedInputCount: number;
  readonly source: 'crate' | 'conveyor' | 'debug';
}

/** Step 6 추가: 호퍼가 맞지 않는 물체를 거부함 (투입구 테두리 #FF4D1A 점멸). */
export interface HopperRejectedEvent {
  readonly stationId: string;
  readonly material: RawMaterialType | null;
  readonly reason: string;
}

/** Step 6 추가: 배치 1회 정련 완료 (원본 수식 + 소수 버퍼). */
export interface ProcessingBatchCompletedEvent {
  readonly stationId: string;
  readonly mode: 'immediate' | 'background';
  readonly outputMultiplier: number;
  readonly exactOutput: number;
  readonly wholeItems: number;
  readonly fractionalOutputRemainder: number;
  readonly readyOutputCount: number;
  /** 완료 순간의 게임 상태 (출격 중 백그라운드 정련 확인용). */
  readonly gameState: GameState | null;
}

/** Step 6 추가: 배출 트레이 완성품 회수. */
export interface ProcessingOutputCollectedEvent {
  readonly stationId: string;
  readonly currency: ProcessedCurrencyType;
  readonly amount: number;
  readonly newTotal: number;
  readonly via: 'press' | 'proximity' | 'debug';
}

/** Step 6 추가: 열에너지 추출기 압축 임계 → 구리 배선 펄스 + 천장 작업등 서지. */
export interface WorkshopPowerSurgeEvent {
  readonly stationId: string;
  readonly lightMultiplier: number;
  readonly pulseTravelSec: number;
  readonly lightSurgeSec: number;
}

/** 이벤트 이름 → 페이로드 타입. 새 이벤트는 여기에 한 줄 추가하면 강타입으로 쓸 수 있다. */
export interface GameEventMap {
  GameStateChanged: GameStateChangedEvent;
  ActiveRigChanged: ActiveRigChangedEvent;
  CargoUpdated: CargoUpdatedEvent;
  BunkerInventoryChanged: BunkerInventoryChangedEvent;
  PartLifecycleChanged: PartLifecycleChangedEvent;
  GaugeState: GaugeStateEvent;
  UpgradeLevelChanged: UpgradeLevelChangedEvent;
  RecoveryBinChanged: RecoveryBinChangedEvent;
  ZoneHeatChanged: ZoneHeatChangedEvent;
  CargoFull: CargoFullEvent;
  StrikeTargetChanged: StrikeTargetChangedEvent;
  GaugeWarningEntered: GaugeWarningEnteredEvent;
  GaugeDepleted: GaugeDepletedEvent;
  StrikeBlocked: StrikeBlockedEvent;
  CoolantUsed: CoolantUsedEvent;
  ScannerPulse: ScannerPulseEvent;
  SortieReturn: SortieReturnEvent;
  InteractionFocusChanged: InteractionFocusChangedEvent;
  CarrySlotChanged: CarrySlotChangedEvent;
  BunkerNotice: BunkerNoticeEvent;
  ConsoleLinkPhase: ConsoleLinkPhaseEvent;
  RecoveryBinSpawned: RecoveryBinSpawnedEvent;
  ProcessingStationChanged: ProcessingStationChangedEvent;
  HopperDeposited: HopperDepositedEvent;
  HopperRejected: HopperRejectedEvent;
  ProcessingBatchCompleted: ProcessingBatchCompletedEvent;
  ProcessingOutputCollected: ProcessingOutputCollectedEvent;
  WorkshopPowerSurge: WorkshopPowerSurgeEvent;
}

export type GameEventKey = keyof GameEventMap;
````

## src/Core/Formulas/index.ts (수정)

````typescript
export * from './FormulaEvaluator.ts';
export * from './FormulaDefinition.ts';
export * from './Damping.ts';
export * from './HarvestFormulas.ts';
export * from './GaugeFormulas.ts';
export * from './SeededRandom.ts';
export * from './ProcessingFormulas.ts';
````

## src/Data/Configs/bunker_hangar.config.json (수정)

````json
{
  "humanRig": {
    "rigStage": 0,
    "eyeHeightMeters": 1.8,
    "collider": {
      "capsuleHalfHeight": 0.62,
      "capsuleRadius": 0.32,
      "maxStepHeight": 0.25,
      "maxSlopeAngleDeg": 42,
      "skinOffset": 0.02,
      "snapToGroundDistance": 0.3,
      "autostepMinWidth": 0.12
    },
    "movement": {
      "walkSpeed": 4.4,
      "sprintSpeed": 6.2,
      "accelLambda": 16.0,
      "decelLambda": 20.0,
      "gravity": -19.62
    },
    "camera": {
      "fovDeg": 70,
      "mouseSensitivity": 0.0022,
      "minPitchDeg": -78,
      "maxPitchDeg": 82,
      "footstepBobFreqHz": 1.85,
      "footstepBobAmpMeters": 0.018,
      "stepHeightDampingLambda": 14.0
    },
    "interaction": {
      "reachMeters": 2.4,
      "raycastRadiusMeters": 0.08,
      "focusEmissiveBoost": 0.55
    },
    "carryAnchor": {
      "localOffset": [0.0, -0.32, -0.68],
      "swayPosAmount": 0.018,
      "swayDampingLambda": 11.0,
      "pickupLiftDurationSec": 0.28,
      "dropForwardMeters": 0.95,
      "dropMinForwardMeters": 0.45
    }
  },
  "hangarDimensions": {
    "widthMeters": 24.0,
    "lengthMeters": 30.0,
    "ceilingHeightMeters": 14.0,
    "catwalkHeightMeters": 4.6,
    "bunkerOriginOffset": [0.0, 0.0, 18.0],
    "wallThicknessMeters": 0.6,
    "roofThicknessMeters": 0.6,
    "catwalkWidthMeters": 1.6,
    "railingHeightMeters": 1.1,
    "stairRiserMeters": 0.23,
    "stairTreadMeters": 0.3,
    "stairWidthMeters": 1.2,
    "craneRailHeightMeters": 12.4
  },
  "consoleTransition": {
    "zoomDurationSec": 0.65,
    "syncStaticDurationSec": 0.35,
    "hatchOpenDurationSec": 0.5,
    "consoleCameraOffset": [0.0, 0.42, 0.55],
    "zoomFovDeg": 62
  },
  "layout": {
    "startPose": { "position": [-8.0, 0.0, 12.5], "yawDeg": -30.0, "pitchDeg": 8.0 },
    "droneHatch": { "position": [0.0, 0.0, -13.4], "sizeMeters": 1.8, "liftDepthMeters": 2.4 },
    "outerShutter": { "widthMeters": 2.2, "heightMeters": 1.6 },
    "giantBlastDoor": { "widthMeters": 8.0, "heightMeters": 9.0 },
    "airlockDoor": { "z": -9.5, "widthMeters": 2.6, "heightMeters": 3.2 },
    "console": { "position": [-3.6, 0.0, -11.6], "yawDeg": 180.0, "deskHeightMeters": 0.95, "standDistanceMeters": 1.05 },
    "upgradeTerminal": { "position": [-7.8, 0.0, -14.1] },
    "recoveryBin": { "position": [3.4, 0.0, -12.4], "sizeMeters": [1.8, 0.75, 1.2], "slotColumns": 3, "slotRows": 2, "layers": 2, "overflowStart": [5.2, 0.0, -13.2], "overflowStepMeters": 0.62, "overflowColumns": 4 },
    "exosuitDock": { "position": [0.0, 0.0, 2.0], "platformSizeMeters": 4.2, "frameHeightMeters": 2.1, "leverOffset": [2.6, 0.0, -1.9] },
    "titanDock": { "position": [0.0, 0.0, 9.6], "heightMeters": 7.5, "widthMeters": 8.0, "depthMeters": 4.0 },
    "workshopRight": { "x": 8.5, "pedestalZ": [-6.5, 0.0, 6.5], "pedestalSizeMeters": 2.4, "socketX": 6.1 },
    "workshopLeft": { "x": -8.5, "benchZ": -2.5, "benchSizeMeters": [2.2, 0.92, 1.1], "spotHeightMeters": 4.2 },
    "backStair": { "z": 12.8, "startX": -0.4 },
    "gantryBridgeZ": 5.5
  },
  "items": {
    "crateCapacityUnits": 10,
    "crateSizeMeters": [0.52, 0.32, 0.42],
    "partChunkSizeMeters": [0.5, 0.42, 0.46],
    "crateMassKg": 14,
    "partMassKg": 32,
    "spawnDropHeightMeters": 0.12,
    "linearDamping": 0.6,
    "angularDamping": 1.2
  },
  "lighting": {
    "bunkerHemisphereIntensity": 0.55,
    "bunkerSunIntensity": 0.12,
    "exteriorHemisphereIntensity": 1.5,
    "exteriorSunIntensity": 1.8,
    "workLightIntensity": 26.0,
    "benchSpotIntensity": 90.0,
    "lightingBlendLambda": 6.0,
    "bunkerEnvironmentIntensity": 0.6,
    "exteriorEnvironmentIntensity": 0.0
  },
  "audio": {
    "footstepGain": 0.22,
    "pickupGain": 0.28,
    "hatchGain": 0.24,
    "syncGain": 0.2,
    "denyGain": 0.2
  }
}
````

## src/Data/Configs/index.ts (수정)

````typescript
export type * from './ConfigSchema.ts';
export * from './ConfigLoader.ts';
export * from './ConfigValidator.ts';
export * from './DroneRigConfig.ts';
export * from './ChiselHarvestConfig.ts';
export * from './VolcanicNodeConfig.ts';
export * from './ExteriorZonesConfig.ts';
export * from './ExosuitPartsConfig.ts';
export * from './BunkerHangarConfig.ts';
export * from './ProcessingStationsConfig.ts';
````

## src/Data/Models/BunkerInventory.ts (수정)

````typescript
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { ALL_PROCESSED_CURRENCIES, BULK_RAW_MATERIALS, isBulkRawMaterial } from '../Enums/index.ts';
import type { ProcessedCurrencyType, RawMaterialType } from '../Enums/index.ts';

export interface CurrencyCost {
  readonly currency: ProcessedCurrencyType;
  readonly amount: number;
}

/**
 * Step 6: 가공 재화 쪽만 보는 좁은 계약 (배출 트레이 회수 → 합산 → BunkerInventoryChanged 발행).
 * 드론 출격 쪽(냉각제 C 키)도 같은 BunkerInventory를 읽으므로 회수한 CoolantCartridge가 자동으로 공유된다.
 */
export interface BunkerCurrencyInventory {
  currency(type: ProcessedCurrencyType): number;
  addCurrency(type: ProcessedCurrencyType, amount: number): void;
  currencySnapshot(): Readonly<Record<ProcessedCurrencyType, number>>;
}

/**
 * 벙커 쪽 재고 모델.
 * - 회수함(Recovery Bin): 드론이 가져온 1차 원자재가 물리적으로 쌓이는 곳
 * - 가공 재화: 합금 주괴·열전지·냉각제
 */
export class BunkerInventory implements BunkerCurrencyInventory {
  private readonly bin = new Map<RawMaterialType, number>();
  private readonly currencies = new Map<ProcessedCurrencyType, number>();

  private readonly bus: GameEventBus;

  constructor(bus: GameEventBus) {
    this.bus = bus;
  }

  binAmount(type: RawMaterialType): number {
    return this.bin.get(type) ?? 0;
  }

  currency(type: ProcessedCurrencyType): number {
    return this.currencies.get(type) ?? 0;
  }

  binSnapshot(): Readonly<Partial<Record<RawMaterialType, number>>> {
    const out: Partial<Record<RawMaterialType, number>> = {};
    for (const type of BULK_RAW_MATERIALS) {
      const amount = this.binAmount(type);
      if (amount > 0) out[type] = amount;
    }
    return Object.freeze(out);
  }

  currencySnapshot(): Readonly<Record<ProcessedCurrencyType, number>> {
    const out = {} as Record<ProcessedCurrencyType, number>;
    for (const type of ALL_PROCESSED_CURRENCIES) out[type] = this.currency(type);
    return Object.freeze(out);
  }

  depositToBin(type: RawMaterialType, amount: number): void {
    if (!isBulkRawMaterial(type)) throw new Error('[BunkerInventory] 석화 파츠는 PartProgressModel로 관리합니다.');
    BunkerInventory.assertAmount(amount);
    if (amount === 0) return;
    this.setBin(type, this.binAmount(type) + amount);
  }

  /** 회수함에서 꺼낸다 (가공 설비 투입용). 실제로 꺼낸 수량을 돌려준다. */
  takeFromBin(type: RawMaterialType, amount: number): number {
    BunkerInventory.assertAmount(amount);
    const taken = Math.min(amount, this.binAmount(type));
    if (taken > 0) this.setBin(type, this.binAmount(type) - taken);
    return taken;
  }

  addCurrency(type: ProcessedCurrencyType, amount: number): void {
    BunkerInventory.assertAmount(amount);
    if (amount === 0) return;
    this.setCurrency(type, this.currency(type) + amount);
  }

  canAfford(costs: readonly CurrencyCost[]): boolean {
    const needed = BunkerInventory.sumCosts(costs);
    for (const [type, amount] of needed) if (this.currency(type) < amount) return false;
    return true;
  }

  /** 여러 재화 비용을 한꺼번에 지불한다. 하나라도 부족하면 아무것도 빼지 않고 false. */
  trySpend(costs: readonly CurrencyCost[]): boolean {
    if (!this.canAfford(costs)) return false;
    for (const [type, amount] of BunkerInventory.sumCosts(costs)) {
      if (amount > 0) this.setCurrency(type, this.currency(type) - amount);
    }
    return true;
  }

  private setBin(type: RawMaterialType, value: number): void {
    this.bin.set(type, value);
    this.bus.publish('RecoveryBinChanged', { material: type, newAmount: value });
  }

  private setCurrency(type: ProcessedCurrencyType, value: number): void {
    this.currencies.set(type, value);
    this.bus.publish('BunkerInventoryChanged', { currency: type, newAmount: value });
  }

  private static sumCosts(costs: readonly CurrencyCost[]): Map<ProcessedCurrencyType, number> {
    const sum = new Map<ProcessedCurrencyType, number>();
    for (const cost of costs) {
      BunkerInventory.assertAmount(cost.amount);
      sum.set(cost.currency, (sum.get(cost.currency) ?? 0) + cost.amount);
    }
    return sum;
  }

  private static assertAmount(amount: number): void {
    if (!Number.isInteger(amount) || amount < 0) throw new RangeError(`수량은 0 이상의 정수여야 합니다: ${amount}`);
  }
}
````

## src/Debug/Step5BunkerVerifier.ts (수정)

````typescript
/**
 * Step 5 개방형 수직 격납고 벙커 + 인간 1.8m 1인칭 + 콘솔 링크 전환 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 인간·드론 리그 + 외부 탐사 + 격납고(물리만) + 운반 슬롯 + 시선 상호작용 + 콘솔 링크를 main.ts와 같은 순서로 돌린다.
 *  1. 격납고 스케일: 시작 위치 1.8m 시선 한 화면에 엑소슈트 도크·타이탄 도크·2층 캣워크·잠긴 방폭문 2종이 함께 보임
 *     + 1.8m 눈높이·걷기/달리기 속도·보행 바운스·발소리 + 계단으로 4.6m 캣워크까지 걸어 올라감
 *  2. 콘솔 전체 루프: E → 0.65초 줌 → 0.35초 동기화 글리치 → 드론 출격 → 원석 수집 → 해치 귀환 → 1.5초 제염 → 콘솔 앞 1.8m
 *  3. 기체 격리: 출격 중 인간 콜라이더 꺼짐(아무것도 막지 않음), 벙커에서는 드론 FPV 레티클·열기 셰이더·치즐 뷰모델 꺼짐
 *  4. 회수함 스폰(바구니 10/10/3) + E 집기·흔들림 + 양손 가득 거부 + 콘솔 거부 + G 내려놓기(벽 앞 거부) + 회수함에 되돌리기
 *  5. 긴급 회수: 원석 10 + Legs, 게이지 0 → 콘솔 앞으로 깔끔하게 복귀, 회수함에는 손실 뒤 7개만 스폰, Legs는 필드 재매장
 *  + 설정 교차 검증 (명세 수치·입구 접합·계단 단차)
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildBunkerHangar } from '../Bunker/BunkerHangar.ts';
import type { BunkerHangar } from '../Bunker/BunkerHangar.ts';
import { CarrySlotController } from '../Bunker/Carry/CarrySlotController.ts';
import type { CarryProp } from '../Bunker/Carry/CarryProp.ts';
import { ConsoleLinkTransitionController } from '../Bunker/Console/ConsoleLinkTransitionController.ts';
import { BunkerInteractionController } from '../Bunker/Interaction/BunkerInteractionController.ts';
import { resolveViewLayers } from '../Bunker/ViewLayers.ts';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { CollisionLayer, QUERY_HUMAN_SIGHT } from '../Core/Physics/CollisionGroups.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadBunkerHangarConfig, parseBunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import rawHangar from '../Data/Configs/bunker_hangar.config.json' with { type: 'json' };
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { PartLifecycleState, RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { HumanBunkerRig } from '../Rigs/Human/HumanBunkerRig.ts';
import type { HumanMoveInput } from '../Rigs/Human/HumanBunkerRig.ts';
import { EXTERIOR_DRONE_SPAWN, buildExteriorExpedition, partFieldOrigins } from '../World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';
import { buildBoundaryWalls, buildExteriorLayout } from '../World/Terrain/ExteriorLayout.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

export const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const zonesConfig = loadExteriorZonesConfig();
const partsConfig = loadExosuitPartsConfig();
const hangarConfig = loadBunkerHangarConfig();
const H = hangarConfig.humanRig;
const CT = hangarConfig.consoleTransition;
const SEQ = zonesConfig.returnSequence;
const effectAt = (id: string, level = 1) => evaluateFormula(findUpgrade(balance, id).effectFormula, level);
const deg = THREE.MathUtils.degToRad;

export interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly drone: DroneRig;
  readonly human: HumanBunkerRig;
  readonly kit: Stage1HarvestKit;
  readonly ex: ExteriorExpedition;
  readonly hangar: BunkerHangar;
  readonly carry: CarrySlotController;
  readonly interaction: BunkerInteractionController;
  readonly link: ConsoleLinkTransitionController;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly effects: FpvEffectState;
  readonly camera: THREE.PerspectiveCamera;
  readonly anchorParent: THREE.Object3D;
  readonly events: { notices: string[]; binSpawned: GameEventMap['RecoveryBinSpawned'][]; linkPhases: string[]; partChanges: string[]; footsteps: number };
  move: HumanMoveInput;
  time: number;
  accumulator: number;
}

let cachedLayout: ReturnType<typeof buildExteriorLayout> | null = null;

/** Step 6 검증이 RefineryYield 레벨 등을 바꿔 끼울 수 있게 가공 공방 훅을 받는다. */
export function createSim(processing: { refineryYieldLevel?: () => number } = {}): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  const scene = new THREE.Scene();
  const drone = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(drone);
  const human = new HumanBunkerRig({ rapier: RAPIER, world, config: H, bus, parent: scene, initialState: gsm.current });
  rigs.register(human);
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, logger, partFieldOrigins(partsConfig));
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  cachedLayout ??= buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER, world, bus, cargo, balance, chisel, nodes: nodesConfig, placements: cachedLayout.nodes,
    aim: () => readAimPose(drone.getCameraAnchor().node, drone.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(drone.interpolatedPosition),
    punch: drone.cameraRig,
    seed: 5,
  });
  let link: ConsoleLinkTransitionController | null = null;
  let carry: CarrySlotController | null = null;
  const ex = buildExteriorExpedition({
    rapier: RAPIER, world, bus, gsm, zonesConfig, partsConfig, layout: cachedLayout, kit,
    crackStages: chisel.impactFeel.crackStages, cargo, inventory, parts, drone, overrides: effects.overrides,
    effectAt: (id) => effectAt(id), visuals: false,
    handoffToBunker: (kind) => link?.handoffToBunker(kind),
  });
  const hangar = buildBunkerHangar({
    rapier: RAPIER, world, bus, config: hangarConfig, parts, partsConfig, inventory, propParent: scene,
    console: { isHoldingItem: () => carry?.isHoldingItem ?? false, canLink: () => link?.canBegin() ?? false, onLinkRequested: () => link?.beginSortie() },
    deny: () => undefined,
    visuals: false,
    processing: {
      hooks: {
        refineryYieldLevel: processing.refineryYieldLevel,
        gameState: () => gsm.current,
        // main.ts와 같은 근접 회수 조건: 벙커 1인칭 인간일 때만
        collector: () => {
          if (!human.isActive || gsm.current !== GameState.BUNKER_FPS) return null;
          const hand = new THREE.Vector3();
          human.eyeNode.getWorldPosition(hand);
          hand.y -= 0.45;
          return { feet: human.interpolatedPosition.clone(), hand };
        },
      },
    },
  });
  const camera = new THREE.PerspectiveCamera(H.camera.fovDeg, 16 / 10, 0.03, 900);
  scene.add(camera);
  const anchorParent = new THREE.Object3D();
  carry = new CarrySlotController({ rapier: RAPIER, world, bus, config: H, holder: human, anchorParent, camera });
  const interaction = new BunkerInteractionController({ rapier: RAPIER, world, bus, gsm, config: H, registry: hangar.registry, carry, sight: human });
  link = new ConsoleLinkTransitionController({
    bus, gsm, rigs, config: CT, humanStage: human.stage, droneStage: drone.stage, human, droneSpawn: EXTERIOR_DRONE_SPAWN, camera,
    console: hangar.console, hatch: hangar.structure.hatch, resetGauge: () => ex.gauge.resetToFull(), overrides: effects.overrides,
    spawnRecovered: (kind) => hangar.bin.reconcile(kind),
    onLinkStarted: () => interaction.clearFocus(),
  });
  const events: Sim['events'] = { notices: [], binSpawned: [], linkPhases: [], partChanges: [], footsteps: 0 };
  bus.subscribe('BunkerNotice', (e) => events.notices.push(e.text));
  bus.subscribe('RecoveryBinSpawned', (e) => events.binSpawned.push(e));
  bus.subscribe('ConsoleLinkPhase', (e) => events.linkPhases.push(e.phase));
  bus.subscribe('PartLifecycleChanged', (e) => events.partChanges.push(`${e.partId}:${e.newState}`));
  human.onFootstep.subscribe(() => events.footsteps++);
  const sim: Sim = {
    world, bus, gsm, rigs, drone, human, kit, ex, hangar, carry, interaction, link, cargo, inventory, parts, effects, camera, anchorParent, events,
    move: { forward: 0, right: 0, sprint: false }, time: 0, accumulator: 0,
  };
  const s = hangarConfig.layout.startPose;
  const w = hangar.toWorld(s.position);
  rigs.activate(human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: deg(s.yawDeg), pitchRad: deg(s.pitchDeg) });
  world.step();
  frame(sim);
  return sim;
}

/** main.ts 렌더 루프와 같은 순서 (렌더만 뺀다). */
export function frame(sim: Sim, realDt = DT): void {
  sim.human.setMoveInput(sim.move);
  const simDt = sim.kit.consumeFrame(realDt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.drone.fixedUpdate(DT);
    sim.human.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  const alpha = Math.max(0, sim.accumulator / DT);
  sim.drone.update(simDt, alpha, sim.time);
  sim.human.update(simDt, alpha);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.ex.update(simDt, realDt, sim.time, sim.drone.interpolatedPosition);
  sim.effects.update(realDt, sim.time);
  sim.link.update(realDt);
  sim.interaction.update(realDt);
  sim.carry.update(realDt);
  sim.hangar.update(realDt, sim.time, sim.human.isActive);
  // 시점 감독 (main.ts와 동일)
  const ov = sim.link.cameraOverride;
  if (ov.active) {
    sim.camera.position.copy(ov.position);
    sim.camera.quaternion.copy(ov.quaternion);
    sim.camera.fov = ov.fovDeg;
  } else {
    const anchor = sim.rigs.activeRig?.getCameraAnchor();
    if (anchor) {
      anchor.node.updateWorldMatrix(true, false);
      anchor.node.getWorldPosition(sim.camera.position);
      anchor.node.getWorldQuaternion(sim.camera.quaternion);
      sim.camera.fov = anchor.fovDeg;
    }
  }
  sim.camera.updateProjectionMatrix();
  sim.camera.updateMatrixWorld();
  sim.anchorParent.quaternion.copy(sim.camera.quaternion);
  sim.time += simDt;
}

export function run(sim: Sim, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    if (each?.() === true) return;
  }
}

/** 벙커 로컬 좌표에 인간을 세운다. */
export function standAt(sim: Sim, x: number, z: number, yawDeg: number, pitchDeg = 0): void {
  const w = sim.hangar.toWorld([x, 0, z]);
  sim.rigs.activate(sim.human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: deg(yawDeg), pitchRad: deg(pitchDeg) });
  sim.world.step();
  frame(sim);
}

/** 인간 눈에서 월드 점을 바라보게 시선을 돌린다. */
export function lookAtWorld(sim: Sim, target: THREE.Vector3): void {
  const eye = new THREE.Vector3();
  sim.human.eyeNode.getWorldPosition(eye);
  const d = target.clone().sub(eye);
  sim.human.setLook(Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)));
  frame(sim);
  frame(sim);
}

/** 드론을 외부에 순간이동 (Step 4 검증기와 같은 방식). */
export function teleportDrone(sim: Sim, x: number, z: number): void {
  sim.drone.activateRig({ position: { x, y: 0, z }, yawRad: 0, pitchRad: 0 });
  sim.drone.setMovementEnabled(sim.gsm.current === GameState.DRONE_SORTIE_FPV);
  sim.world.step();
}

export function loadTestCargo(sim: Sim, slag: number): void {
  sim.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, slag, 1);
  sim.cargo.tryAddPart('Legs');
  sim.parts.transition('Legs', PartLifecycleState.InDroneCargo);
  sim.ex.partField.nodeFor('Legs').retire();
}

/** 콘솔 앞에 서서 E로 출격, 동기화가 끝날 때까지 돌린다. */
export function sortieFromConsole(sim: Sim): void {
  sim.rigs.activate(sim.human.stage, sim.hangar.console.standingPose());
  sim.world.step();
  run(sim, 0.1);
  sim.interaction.press();
  run(sim, CT.zoomDurationSec + CT.syncStaticDurationSec + 0.1);
}

/** 화면 안 + 물리 시야 (캣워크 난간처럼 화면에서는 뚫려 보이는 콜라이더는 빼고, 대상 표면 tolerance 안에서 맞으면 보이는 것). */
function visibleFromCamera(sim: Sim, local: readonly [number, number, number], tolerance: number): { inFrustum: boolean; los: boolean; detail: string } {
  const w = sim.hangar.toWorld(local);
  const ndc = w.clone().project(sim.camera);
  const inFrustum = ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1;
  const from = sim.camera.position.clone();
  const dir = w.clone().sub(from);
  const dist = dir.length();
  dir.normalize();
  const railings = new Set(sim.hangar.structure.railings.map((c) => c.handle));
  const hit = sim.world.castRay(new RAPIER.Ray(from, dir), dist, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT, sim.human.physicsCollider ?? undefined, undefined, (c) => !railings.has(c.handle));
  const los = !hit || hit.timeOfImpact >= dist - tolerance;
  return { inFrustum, los, detail: `화면 (${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)}) · ${dist.toFixed(1)}m${hit ? ` · 첫 충돌 ${hit.timeOfImpact.toFixed(2)}m` : ''}` };
}

function humanLocal(sim: Sim): THREE.Vector3 {
  return sim.human.interpolatedPosition.clone().sub(sim.hangar.origin).setY(sim.human.groundHeight - sim.hangar.origin.y);
}

function eyeAboveGround(sim: Sim): number {
  const eye = new THREE.Vector3();
  sim.human.eyeNode.getWorldPosition(eye);
  return eye.y - sim.human.smoothedGroundHeight - sim.human.currentBobOffset;
}

// ───────────── 1. 격납고 스케일 + 인간 리그 ─────────────
function testHangarScale(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    t.equal('시작 상태 BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    t.equal('활성 기체 = 인간 (RigStage 0)', sim.rigs.activeRig?.stage, RigStage.HumanBunker);
    t.near('눈높이 1.80m', eyeAboveGround(sim), 1.8, 0.01);
    t.check('드론은 비활성 (콜라이더 없음/꺼짐)', !sim.drone.isActive && !(sim.drone.physicsCollider?.isEnabled() ?? false));
    t.check('시작 직후 마우스 시선 입력 가능', sim.human.isLookEnabled);

    // 시작 위치 한 화면 (회전 없이)
    const halfL = hangarConfig.hangarDimensions.lengthMeters / 2;
    const halfW = hangarConfig.hangarDimensions.widthMeters / 2;
    const cw = hangarConfig.hangarDimensions.catwalkWidthMeters;
    const catY = hangarConfig.hangarDimensions.catwalkHeightMeters;
    const L = hangarConfig.layout;
    const td = L.titanDock;
    const targets: Array<[string, [number, number, number], number]> = [
      ['엑소슈트 조립 도크 발판 (왼쪽 가장자리)', [L.exosuitDock.position[0] - L.exosuitDock.platformSizeMeters / 2 + 0.2, 0.3, L.exosuitDock.position[2] + 1], 0.3],
      ['엑소슈트 기초 프레임 (체인 거치)', [L.exosuitDock.position[0], 1.6, L.exosuitDock.position[2]], 0.3],
      ['타이탄 도크 앞 왼쪽 기둥 상단', [td.position[0] - td.widthMeters / 2, td.heightMeters - 0.6, td.position[2] - td.depthMeters / 2 + 0.3], 0.5],
      ['타이탄 도크 앞 오른쪽 기둥 상단', [td.position[0] + td.widthMeters / 2, td.heightMeters - 0.6, td.position[2] - td.depthMeters / 2 + 0.3], 0.5],
      ['2층 캣워크 (좌측) 바닥판 끝', [-(halfW - cw), catY - 0.1, -4], 0.3],
      ['2층 캣워크 (우측) 바닥판 끝', [halfW - cw, catY - 0.1, 0], 0.3],
      ['2단계 에어락 방폭문 (잠김)', [-halfW + 0.3, catY + L.airlockDoor.heightMeters / 2, L.airlockDoor.z], 0.3],
      ['3단계 초대형 방폭문 (잠김)', [0, L.giantBlastDoor.heightMeters / 2, -halfL + 0.4], 0.3],
    ];
    for (const [name, p, tol] of targets) {
      const v = visibleFromCamera(sim, p, tol);
      t.check(`시작 시점 한 화면: ${name}`, v.inFrustum && v.los, v.detail);
    }
    // 수직 스케일: 캣워크 4.6m · 타이탄 7.5m · 크레인 레일 12.4m · 천장 14m가 1.8m 눈높이 위로 층층이
    const down = (x: number, z: number, from = 13) => {
      const w = sim.hangar.toWorld([x, from, z]);
      const hit = sim.world.castRay(new RAPIER.Ray(w, { x: 0, y: -1, z: 0 }), 20, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT);
      return hit ? from - hit.timeOfImpact : NaN;
    };
    t.near('좌측 캣워크 바닥 높이 4.6m', down(-(halfW - cw / 2), -2), catY, 0.01);
    t.near('천장 안쪽 높이 14m (바닥에서 위로)', (() => {
      const w = sim.hangar.toWorld([3, 1, -5]);
      const hit = sim.world.castRay(new RAPIER.Ray(w, { x: 0, y: 1, z: 0 }), 30, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT);
      return hit ? 1 + hit.timeOfImpact : NaN;
    })(), hangarConfig.hangarDimensions.ceilingHeightMeters, 0.01);
    t.check('천장 크레인 레일 > 타이탄 도크 > 캣워크 > 눈높이', hangarConfig.hangarDimensions.craneRailHeightMeters > td.heightMeters && td.heightMeters > catY && catY > H.eyeHeightMeters);
    t.check('격납고 내부는 칸막이 없는 한 공간 (중앙 → 좌우 캣워크 기둥·앞 방폭문까지 막힘 없음)', (() => {
      const o = sim.hangar.toWorld([0, 1.2, -3]); // Step 6: z −6.5에 용광로가 서므로 설비 사이(z −3)에서 쏜다
      const dirs: Array<[number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 0, -1]];
      return dirs.every(([x, y, z]) => {
        const hit = sim.world.castRay(new RAPIER.Ray(o, { x, y, z }), 40, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT);
        return hit !== null && hit.timeOfImpact > (x !== 0 ? halfW - cw - 0.6 : halfL - 6 - 1.5);
      });
    })());

    // 이동: 걷기 4.4 · 달리기 6.2 · 보행 바운스 ≤ 0.018m · 발소리
    standAt(sim, 0, -5, 90);
    sim.move = { forward: 1, right: 0, sprint: false };
    let maxBob = 0;
    run(sim, 1.2, () => {
      maxBob = Math.max(maxBob, Math.abs(sim.human.currentBobOffset));
    });
    t.near('걷기 속도 4.4 m/s', sim.human.horizontalSpeed, H.movement.walkSpeed, 0.05);
    t.check('보행 바운스 진폭 ≤ 0.018m, 0보다 큼', maxBob > 0.005 && maxBob <= H.camera.footstepBobAmpMeters + 1e-6, `${maxBob.toFixed(4)} m`);
    t.check('보행 중 발소리 신호 (playBunkerFootstep 훅)', sim.events.footsteps >= 2, `${sim.events.footsteps}회 / 1.2초`);
    sim.move = { forward: 1, right: 0, sprint: true };
    run(sim, 0.8);
    t.near('달리기 속도 6.2 m/s', sim.human.horizontalSpeed, H.movement.sprintSpeed, 0.05);
    sim.move = { forward: 0, right: 0, sprint: false };
    run(sim, 0.6);
    t.check('멈추면 속도 0 + 바운스 0', sim.human.horizontalSpeed < 0.02 && Math.abs(sim.human.currentBobOffset) < 0.002, `${sim.human.horizontalSpeed.toFixed(3)} m/s`);

    // 계단: 벽면 계단으로 4.6m 뒤쪽 캣워크까지 걸어 올라간다
    const st = sim.hangar.structure.stair;
    standAt(sim, L.backStair.startX - 1.2, st.z, -90);
    sim.move = { forward: 1, right: 0, sprint: false };
    run(sim, 2.6);
    sim.move = { forward: 0, right: 0, sprint: false };
    run(sim, 0.3);
    t.near(`계단 ${st.steps}단(단 높이 ${st.riser.toFixed(3)}m ≤ 최대 단차 ${H.collider.maxStepHeight}m)으로 4.6m 도달`, sim.human.groundHeight - sim.hangar.origin.y, catY, 0.06);
    sim.human.setLook(deg(180), 0);
    sim.move = { forward: 1, right: 0, sprint: false };
    run(sim, 0.5);
    sim.move = { forward: 0, right: 0, sprint: false };
    run(sim, 0.2);
    const onDeck = humanLocal(sim);
    t.check('계단참에서 뒤쪽 캣워크 위로 걸어 들어감 (높이 4.6m 유지)', onDeck.z > halfL - cw - 0.2 && Math.abs(onDeck.y - catY) < 0.06, `local (${onDeck.x.toFixed(2)}, ${onDeck.y.toFixed(2)}, ${onDeck.z.toFixed(2)})`);
    t.near('캣워크 위에서도 눈높이 1.80m', eyeAboveGround(sim), 1.8, 0.02);
  });
  return finishTest('1', '격납고 스케일 (1.8m 시점 한 화면) + 인간 리그 이동·계단', t);
}

// ───────────── 2. 콘솔 전체 루프 ─────────────
function testConsoleLoop(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    const stand = sim.hangar.console.standingPose();
    sim.rigs.activate(sim.human.stage, stand);
    sim.world.step();
    run(sim, 0.1);
    const focus = sim.interaction.focus;
    t.equal('콘솔 포커스 라벨', focus.prompt, '[E] 드론 원격 관제 콘솔 접속');
    t.check('포커스 거리 ≤ 2.4m', focus.distance <= H.interaction.reachMeters, `${focus.distance.toFixed(2)} m`);
    const eyeBefore = sim.camera.position.clone();

    t.equal('E → 상호작용', sim.interaction.press(), 'interact');
    t.equal('상태 DRONE_LINK_TRANSITION', sim.gsm.current, GameState.DRONE_LINK_TRANSITION);
    t.check('인간 이동 잠금 (setMovementEnabled(false))', !sim.human.isMovementEnabled);
    t.equal('단계 zoom', sim.link.phase, 'zoom');
    run(sim, CT.zoomDurationSec * 0.5);
    const zoomTarget = new THREE.Vector3();
    sim.hangar.console.zoomPose(zoomTarget, new THREE.Vector3());
    const half = sim.camera.position.distanceTo(zoomTarget) / eyeBefore.distanceTo(zoomTarget);
    t.check('줌 중간: 카메라가 모니터 쪽으로 다가가는 중', half > 0.05 && half < 0.95, `남은 거리 비율 ${half.toFixed(2)}`);
    t.check('줌 중간: FOV 70 → 62 사이', sim.camera.fov < H.camera.fovDeg && sim.camera.fov > CT.zoomFovDeg, `${sim.camera.fov.toFixed(1)}°`);
    t.check('줌 중에는 인간이 아직 활성', sim.human.isActive && !sim.drone.isActive);

    let syncAt = -1;
    let glitchStart = -1;
    const t0 = sim.time;
    run(sim, CT.zoomDurationSec, () => {
      if (sim.link.phase === 'sync') {
        syncAt = sim.time - t0 + CT.zoomDurationSec * 0.5;
        glitchStart = sim.effects.overrides.syncGlitch;
        return true;
      }
    });
    t.near('0.65초에 동기화 단계 시작', syncAt, CT.zoomDurationSec, DT * 1.5);
    t.check('동기화 시작 직후 uSyncGlitch ≈ 1', glitchStart > 0.9, glitchStart.toFixed(3));
    t.check('Human.deactivate (콜라이더 끔) → Drone.activate', !sim.human.isActive && !(sim.human.physicsCollider?.isEnabled() ?? true) && sim.drone.isActive);
    const dp = sim.drone.interpolatedPosition;
    t.check('드론은 외부 해치 출격 자세', Math.hypot(dp.x - EXTERIOR_DRONE_SPAWN.position.x, dp.z - EXTERIOR_DRONE_SPAWN.position.z) < 0.05, `(${dp.x.toFixed(2)}, ${dp.z.toFixed(2)})`);
    t.near('게이지 ResetToFull', sim.ex.gauge.currentGauge, sim.ex.gauge.maxGauge, 1e-6);
    run(sim, CT.syncStaticDurationSec * 0.5);
    const midGlitch = sim.effects.overrides.syncGlitch;
    t.check('동기화 중간 글리치 1 → 0 감소 중', midGlitch > 0.2 && midGlitch < 0.8, midGlitch.toFixed(3));
    t.check('외벽 셔터·바닥 해치 열리는 중', sim.hangar.structure.hatch.openAmount > 0 && sim.hangar.structure.hatch.targetOpen);
    run(sim, CT.syncStaticDurationSec * 0.5 + 2 * DT);
    t.equal('0.35초 뒤 DRONE_SORTIE_FPV', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    t.equal('글리치 해제', sim.effects.overrides.syncGlitch, 0);
    t.check('카메라 덮어쓰기 해제 → 드론 눈을 따름', !sim.link.cameraOverride.active && Math.abs(sim.camera.fov - droneConfig.camera.fovDeg) < 1e-6);
    run(sim, CT.hatchOpenDurationSec);
    t.equal('해치 완전 개방', sim.hangar.structure.hatch.openAmount, 1);
    t.equal('단계 기록', sim.events.linkPhases.join(','), 'zoom,sync,sortie');

    // 출격: 원석 수집 → 해치 귀환
    loadTestCargo(sim, 10);
    teleportDrone(sim, 0, -8);
    run(sim, 0.2);
    teleportDrone(sim, 0, -0.4);
    run(sim, 0.3, () => sim.gsm.current === GameState.DRONE_RETURN_NORMAL);
    t.equal('해치 센서 → DRONE_RETURN_NORMAL', sim.gsm.current, GameState.DRONE_RETURN_NORMAL);
    let returnedAt = -1;
    const r0 = sim.time;
    run(sim, SEQ.normalDeconDurationSec + 0.3, () => {
      if (sim.gsm.current === GameState.BUNKER_FPS) {
        returnedAt = sim.time - r0;
        return true;
      }
    });
    t.near('1.5초 제염 뒤 BUNKER_FPS', returnedAt, SEQ.normalDeconDurationSec, DT * 2);
    t.check('드론 비활성화 (콜라이더 끔)', !sim.drone.isActive && !(sim.drone.physicsCollider?.isEnabled() ?? false));
    t.check('인간 활성화', sim.human.isActive && (sim.human.physicsCollider?.isEnabled() ?? false));
    const hp = sim.human.interpolatedPosition;
    t.check('콘솔 앞 서는 자리로 복귀', Math.hypot(hp.x - stand.position.x, hp.z - stand.position.z) < 0.05, `(${hp.x.toFixed(2)}, ${hp.z.toFixed(2)})`);
    t.near('콘솔을 바라봄 (Yaw)', sim.human.yaw, stand.yawRad, 1e-6);
    run(sim, 0.1);
    t.near('다시 1.8m 눈높이', eyeAboveGround(sim), 1.8, 0.01);
    t.near('카메라 = 인간 눈 (FOV 70)', sim.camera.fov, H.camera.fovDeg, 1e-6);
    t.check('이동 다시 가능', sim.human.isMovementEnabled);
    t.equal('회수함 슬래그 바구니 수량 = 재고 10', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), 10);
    t.equal('재고 슬래그 10', sim.inventory.binAmount(RawMaterialType.VolcanicSlag), 10);
    t.check('Legs 석화 파츠 실물 스폰 (InBunkerRecoveryBin)', sim.hangar.bin.allPartItems.some((p) => p.partId === 'Legs' && p.partState === PartLifecycleState.InBunkerRecoveryBin));
    t.check('PartLifecycleChanged(Legs, InBunkerRecoveryBin) 발행', sim.events.partChanges.includes('Legs:InBunkerRecoveryBin'));
    const spawned = sim.events.binSpawned.at(-1);
    t.check('RecoveryBinSpawned: normal · 바구니 10 · Legs', spawned?.kind === 'normal' && spawned.crates.length === 1 && spawned.crates[0].units === 10 && spawned.parts.join() === 'Legs', JSON.stringify(spawned));
    t.check('핸드오프 → 벙커 단계 순서', sim.events.linkPhases.slice(-2).join(',') === 'handoffToBunker,bunker', sim.events.linkPhases.join(','));
    run(sim, CT.hatchOpenDurationSec + 0.1);
    t.equal('해치 닫힘', sim.hangar.structure.hatch.openAmount, 0);
    // 다시 출격 가능
    t.check('같은 콘솔에서 다시 출격 가능', sim.link.canBegin());
  });
  return finishTest('2', '콘솔 전체 루프: E → 줌 0.65s → 동기화 0.35s → 출격 → 귀환 → 제염 → 콘솔 앞 1.8m', t);
}

// ───────────── 3. 기체 격리 ─────────────
function testIsolation(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const bunker = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('벙커: FPV 피드(열기·스캔라인) 셰이더 꺼짐', !bunker.fpvFeedPass);
    t.check('벙커: 드론 FPV HUD(레티클) 꺼짐', !bunker.fpvHud);
    t.check('벙커: 드론 치즐 뷰모델 꺼짐', !bunker.droneViewmodel);
    t.check('벙커: 벙커 조준점 켜짐', bunker.bunkerHud);

    const stand = sim.hangar.console.standingPose();
    sim.rigs.activate(sim.human.stage, stand);
    sim.world.step();
    run(sim, 0.1);
    const humanCenter = sim.human.interpolatedPosition.clone();
    sim.interaction.press();
    run(sim, 0.2);
    const zoom = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('줌 단계: FPV 피드·HUD 아직 꺼짐 (모니터로 다가가는 1인칭 화면)', !zoom.fpvFeedPass && !zoom.fpvHud && !zoom.bunkerHud);
    run(sim, CT.zoomDurationSec + CT.syncStaticDurationSec);
    t.equal('출격 상태', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    const sortie = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('출격: FPV 피드·HUD·치즐 뷰모델 켜짐, 벙커 조준점 꺼짐', sortie.fpvFeedPass && sortie.fpvHud && sortie.droneViewmodel && !sortie.bunkerHud);
    t.check('출격 중 인간 콜라이더 꺼짐', !(sim.human.physicsCollider?.isEnabled() ?? true));
    // 인간이 서 있던 자리에 같은 크기 캡슐을 놓아 겹치는 것이 있는지: 인간 몸이 남아 있으면 걸린다
    const cap = new RAPIER.Capsule(H.collider.capsuleHalfHeight, H.collider.capsuleRadius);
    let blockers = 0;
    sim.world.intersectionsWithShape(humanCenter, { x: 0, y: 0, z: 0, w: 1 }, cap, () => {
      blockers++;
      return true;
    }, undefined, ((CollisionLayer.Human << 16) | CollisionLayer.Human) >>> 0);
    t.equal('출격 중 인간이 서 있던 자리에 막는 몸이 없음', blockers, 0);
    t.check('출격 중 시선 상호작용 정지 (포커스 없음)', sim.interaction.focus.entry === null);
    // 드론이 인간 자리로 들어가 보기 (콘솔 앞): 해치 셔터 안쪽은 벽이므로 드론을 직접 그 자리로 옮겨 움직여 본다
    sim.drone.activateRig({ position: { x: stand.position.x + 1, y: 0, z: stand.position.z }, yawRad: deg(90), pitchRad: 0 });
    sim.drone.setMovementEnabled(true);
    sim.world.step();
    sim.drone.setMoveInput({ forward: 1, right: 0 });
    const before = sim.drone.interpolatedPosition.clone();
    run(sim, 0.4);
    sim.drone.setMoveInput({ forward: 0, right: 0 });
    const moved = sim.drone.interpolatedPosition.clone().sub(before);
    t.check('드론이 인간이 서 있던 자리를 막힘 없이 통과', Math.abs(moved.x) > 1.2, `x 이동 ${moved.x.toFixed(2)} m`);
    // 다시 외부로 돌려놓고 긴급 회수로 벙커 복귀
    teleportDrone(sim, 0, -20);
    run(sim, 0.1);
    sim.ex.gauge.debugSetGauge(0);
    run(sim, SEQ.emergencyStaticDurationSec + SEQ.recoveryReportDurationSec + 0.3);
    t.equal('벙커 복귀', sim.gsm.current, GameState.BUNKER_FPS);
    const back = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('복귀 후: FPV 피드·HUD·뷰모델 꺼짐, 벙커 조준점 켜짐', !back.fpvFeedPass && !back.fpvHud && !back.droneViewmodel && back.bunkerHud);
    t.check('복귀 후: 드론 콜라이더 꺼짐 / 인간 콜라이더 켜짐', !(sim.drone.physicsCollider?.isEnabled() ?? false) && (sim.human.physicsCollider?.isEnabled() ?? false));
    const o = sim.effects.overrides;
    t.equal('복귀 후: 피드 덮어쓰기 모두 0', o.syncGlitch + o.staticAmount + o.blackout + o.wash + o.frost + o.forcePulse, 0);
    t.check('복귀 후: 드론 눈 앵커 숨김, 인간 눈 앵커 표시', !sim.drone.getCameraAnchor().node.visible && sim.human.eyeNode.visible);
  });
  return finishTest('3', '기체 격리: 출격 중 인간 콜라이더 꺼짐 · 벙커에서 FPV 레티클·열기 셰이더 꺼짐', t);
}

// ───────────── 4. 회수함 스폰 + 운반 ─────────────
function testBinAndCarry(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const sim = createSim();
    sim.inventory.depositToBin(RawMaterialType.VolcanicSlag, 23);
    const spawned = sim.hangar.bin.reconcile('normal');
    t.equal('23개 → 바구니 10/10/3', spawned.crates.map((c) => c.units).join('/'), '10/10/3');
    t.equal('바구니 수량 합 = 재고', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), sim.inventory.binAmount(RawMaterialType.VolcanicSlag));
    t.equal('다시 맞춰도 중복 스폰 없음', sim.hangar.bin.reconcile('normal').crates.length, 0);
    run(sim, 1.5);
    const b = hangarConfig.layout.recoveryBin;
    const inside = sim.hangar.bin.allCrates.every((c) => {
      const p = c.worldCenter(new THREE.Vector3()).sub(sim.hangar.origin);
      return Math.abs(p.x - b.position[0]) < b.sizeMeters[0] / 2 && Math.abs(p.z - b.position[2]) < b.sizeMeters[2] / 2 && p.y > 0 && p.y < b.sizeMeters[1] + 0.2;
    });
    t.check('물리로 떨어진 바구니 3개가 회수함 안에 안착', inside);
    t.check('바구니가 멈춤 (잠듦 또는 속도 ≈ 0)', sim.hangar.bin.allCrates.every((c) => c.rigidBody.isSleeping() || Math.hypot(c.rigidBody.linvel().x, c.rigidBody.linvel().y, c.rigidBody.linvel().z) < 0.05));

    // 회수함 앞에서 바구니를 바라보고 E
    standAt(sim, b.position[0], b.position[2] + 1.7, 0);
    const crate = [...sim.hangar.bin.allCrates].sort((a, c) => a.worldCenter(new THREE.Vector3()).z - c.worldCenter(new THREE.Vector3()).z).at(-1)!;
    lookAtWorld(sim, crate.worldCenter(new THREE.Vector3()));
    const f = sim.interaction.focus;
    t.check('바구니 포커스 라벨 "[E] 화산 슬래그 원석 바구니 들기 (N)"', f.entry?.kind === 'carryable' && /^\[E\] 화산 슬래그 원석 바구니 들기 \((10|3)\)$/.test(f.prompt ?? ''), f.prompt ?? 'null');
    const focusedItem = f.entry?.kind === 'carryable' ? f.entry.item : null;
    t.equal('E → 들기', sim.interaction.press(), 'pickup');
    t.check('양손 슬롯에 들림 + 강체 꺼짐', sim.carry.heldItem === focusedItem && focusedItem !== null && !focusedItem.rigidBody.isEnabled());
    run(sim, H.carryAnchor.pickupLiftDurationSec + 0.05);
    t.near('들기 애니메이션 완료 (0.28초)', sim.carry.liftProgress, 1, 1e-9);
    const a = H.carryAnchor.localOffset;
    const vp = focusedItem!.visual.position;
    t.check('CarryAnchor (0, −0.32, −0.68) 근처에 고정', Math.abs(vp.x - a[0]) < 0.03 && Math.abs(vp.y - a[1]) < 0.03 && Math.abs(vp.z - a[2]) < 1e-6, `(${vp.x.toFixed(3)}, ${vp.y.toFixed(3)}, ${vp.z.toFixed(3)})`);
    // 시선 회전 → 반대 방향 흔들림 → 멈추면 댐핑 복귀
    let peak = 0;
    for (let i = 0; i < 12; i++) {
      sim.human.applyLookDelta(30, 0);
      frame(sim);
      peak = Math.min(peak, sim.carry.swayOffset.x);
    }
    t.check('오른쪽으로 돌면 바구니가 왼쪽(−x)으로 흔들림, 최대 0.018m', peak < -0.004 && peak >= -H.carryAnchor.swayPosAmount - 1e-6, `${peak.toFixed(4)} m`);
    run(sim, 0.6);
    t.check('멈추면 λ=11 댐핑으로 제자리 복귀', Math.abs(sim.carry.swayOffset.x) < 0.0015, `${sim.carry.swayOffset.x.toFixed(4)} m`);

    // 양손 가득: 다른 바구니 거부
    const other = sim.hangar.bin.allCrates.find((c) => !c.isCarried)!;
    lookAtWorld(sim, other.worldCenter(new THREE.Vector3()));
    const f2 = sim.interaction.focus;
    t.check('다른 바구니 포커스: 막힘 표시', f2.entry?.kind === 'carryable' && f2.blocked, f2.prompt ?? 'null');
    t.equal('E → 거부', sim.interaction.press(), 'denied');
    t.check('거부 안내: 양손 가득', sim.events.notices.at(-1)?.startsWith('양손이 가득 찼습니다') ?? false, sim.events.notices.at(-1));
    t.equal('여전히 첫 바구니만 듦', sim.carry.heldItem, focusedItem);

    // 양손 가득으로 콘솔 접속 → 거부 (상태 그대로)
    sim.rigs.activate(sim.human.stage, sim.hangar.console.standingPose());
    sim.world.step();
    run(sim, 0.1);
    t.equal('들고 있는 동안 콘솔 라벨', sim.interaction.focus.prompt, '드론 원격 관제 콘솔 — 양손의 물체를 먼저 내려놓으세요 [G]');
    sim.interaction.press();
    run(sim, 0.1);
    t.equal('콘솔 거부: BUNKER_FPS 유지', sim.gsm.current, GameState.BUNKER_FPS);
    t.check('콘솔 거부 안내 "먼저 내려놓으세요"', sim.events.notices.at(-1)?.includes('먼저 내려놓으세요') ?? false, sim.events.notices.at(-1));

    // G: 벽 바로 앞이면 거부
    standAt(sim, -6, -hangarConfig.hangarDimensions.lengthMeters / 2 + 0.6, 0);
    const wallDrop = sim.carry.drop();
    t.check('벽 앞 G → 거부 (벽 너머로 떨어뜨리지 않음)', !wallDrop.ok && sim.carry.heldItem === focusedItem);

    // G: 빈 바닥에 안전하게
    standAt(sim, -2, -4, 0);
    const before = sim.human.interpolatedPosition.clone();
    const drop = sim.carry.drop();
    t.check('빈 바닥 G → 0.95m 앞에 내려놓음', drop.ok && drop.forward === H.carryAnchor.dropForwardMeters, JSON.stringify(drop));
    t.equal('양손 비움', sim.carry.heldItem, null);
    run(sim, 1.2);
    const c = focusedItem!.worldCenter(new THREE.Vector3());
    const forwardDist = before.z - c.z;
    t.check('바닥에 안착 (높이 = 바구니 반높이)', Math.abs(c.y - sim.hangar.origin.y - hangarConfig.items.crateSizeMeters[1] / 2) < 0.03, `${(c.y - sim.hangar.origin.y).toFixed(3)} m`);
    t.check('사람 앞 약 0.95m', Math.abs(forwardDist - H.carryAnchor.dropForwardMeters) < 0.12, `${forwardDist.toFixed(2)} m`);
    t.equal('내려놓아도 재고 불변식 유지', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), sim.inventory.binAmount(RawMaterialType.VolcanicSlag));

    // 다시 집어 회수함에 되돌리기
    lookAtWorld(sim, c);
    t.equal('바닥 바구니 다시 들기', sim.interaction.press(), 'pickup');
    standAt(sim, b.position[0], b.position[2] + 1.6, 0);
    lookAtWorld(sim, sim.hangar.toWorld([b.position[0], b.sizeMeters[1] - 0.1, b.position[2] + b.sizeMeters[2] / 2 - 0.03]));
    t.check('회수함 포커스: 되돌려 놓기 라벨', (sim.interaction.focus.prompt ?? '').startsWith('[E] 회수함에 되돌려 놓기'), sim.interaction.focus.prompt ?? 'null');
    t.equal('E → 회수함에 놓기', sim.interaction.press(), 'place');
    run(sim, 1.2);
    const back = (focusedItem as CarryProp).worldCenter(new THREE.Vector3()).sub(sim.hangar.origin);
    t.check('회수함 안으로 돌아감', Math.abs(back.x - b.position[0]) < b.sizeMeters[0] / 2 && Math.abs(back.z - b.position[2]) < b.sizeMeters[2] / 2, `(${back.x.toFixed(2)}, ${back.y.toFixed(2)}, ${back.z.toFixed(2)})`);
  });
  return finishTest('4', '회수함 스폰 + E 집기·흔들림 + 양손 가득·콘솔 거부 + G 내려놓기 + 되돌리기', t);
}

// ───────────── 5. 긴급 회수 → 벙커 ─────────────
function testEmergency(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    sortieFromConsole(sim);
    t.equal('콘솔 출격', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    loadTestCargo(sim, 10);
    teleportDrone(sim, 0, -40);
    run(sim, 0.1);
    sim.ex.gauge.debugSetGauge(0);
    run(sim, 0.1);
    t.equal('게이지 0 → DRONE_RETURN_EMERGENCY', sim.gsm.current, GameState.DRONE_RETURN_EMERGENCY);
    t.check('신호 두절 동안 회수함은 아직 비어 있음', sim.hangar.bin.allCrates.length === 0);
    run(sim, SEQ.emergencyStaticDurationSec + SEQ.recoveryReportDurationSec + 0.2);
    t.equal('BUNKER_FPS 복귀', sim.gsm.current, GameState.BUNKER_FPS);
    const stand = sim.hangar.console.standingPose();
    const hp = sim.human.interpolatedPosition;
    t.check('콘솔 앞 1.8m 인간으로 깔끔하게 복귀', sim.human.isActive && !sim.drone.isActive && Math.hypot(hp.x - stand.position.x, hp.z - stand.position.z) < 0.05);
    run(sim, 0.1);
    t.near('눈높이 1.80m', eyeAboveGround(sim), 1.8, 0.01);
    t.equal('재고 슬래그 7 (10 − floor(10 × 0.35))', sim.inventory.binAmount(RawMaterialType.VolcanicSlag), 7);
    t.equal('회수함에는 손실 뒤 7개만 스폰', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), 7);
    t.equal('바구니 1개', sim.hangar.bin.allCrates.length, 1);
    t.equal('Legs 실물은 회수함에 없음', sim.hangar.bin.allPartItems.length, 0);
    t.equal('Legs는 필드로 돌아감 (BuriedInField)', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
    const sp = sim.events.binSpawned.at(-1);
    t.check('RecoveryBinSpawned: emergency · 7 · 파츠 없음', sp?.kind === 'emergency' && sp.crates.length === 1 && sp.crates[0].units === 7 && sp.parts.length === 0, JSON.stringify(sp));
    t.check('콘솔 링크 대기 상태로 정리 (덮어쓰기·글리치 없음)', sim.link.phase === 'idle' && !sim.link.cameraOverride.active && sim.effects.overrides.syncGlitch === 0);
    t.check('바로 다시 출격 가능', sim.link.canBegin());
  });
  return finishTest('5', '긴급 회수: 콘솔 앞 1.8m로 깔끔한 복귀 + 손실 뒤 7개만 스폰', t);
}

// ───────────── cfg ─────────────
function testConfig(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    t.equal('humanRig.rigStage 0', H.rigStage, RigStage.HumanBunker);
    t.equal('눈높이 1.8', H.eyeHeightMeters, 1.8);
    t.check('캡슐 0.62/0.32 · 단차 0.25 · 경사 42', H.collider.capsuleHalfHeight === 0.62 && H.collider.capsuleRadius === 0.32 && H.collider.maxStepHeight === 0.25 && H.collider.maxSlopeAngleDeg === 42);
    t.check('걷기 4.4 · 달리기 6.2 · 가속 16 · 감속 20 · 중력 −19.62', H.movement.walkSpeed === 4.4 && H.movement.sprintSpeed === 6.2 && H.movement.accelLambda === 16 && H.movement.decelLambda === 20 && H.movement.gravity === -19.62);
    t.check('FOV 70 · 감도 0.0022 · Pitch −78/82 · 바운스 1.85Hz/0.018m', H.camera.fovDeg === 70 && H.camera.mouseSensitivity === 0.0022 && H.camera.minPitchDeg === -78 && H.camera.maxPitchDeg === 82 && H.camera.footstepBobFreqHz === 1.85 && H.camera.footstepBobAmpMeters === 0.018);
    t.check('상호작용 2.4m / 반지름 0.08', H.interaction.reachMeters === 2.4 && H.interaction.raycastRadiusMeters === 0.08);
    t.check('운반 앵커 (0, −0.32, −0.68) · 흔들림 0.018 · λ 11', H.carryAnchor.localOffset.join() === '0,-0.32,-0.68' && H.carryAnchor.swayPosAmount === 0.018 && H.carryAnchor.swayDampingLambda === 11);
    const d = hangarConfig.hangarDimensions;
    t.check('격납고 24 × 30 × 14 · 캣워크 4.6 · 원점 (0, 0, 18)', d.widthMeters === 24 && d.lengthMeters === 30 && d.ceilingHeightMeters === 14 && d.catwalkHeightMeters === 4.6 && d.bunkerOriginOffset.join() === '0,0,18');
    t.check('콘솔 전환 0.65 / 0.35 / 0.5 · 카메라 오프셋 (0, 0.42, 0.55)', CT.zoomDurationSec === 0.65 && CT.syncStaticDurationSec === 0.35 && CT.hatchOpenDurationSec === 0.5 && CT.consoleCameraOffset.join() === '0,0.42,0.55');
    t.near('입구 벽 = 외부 지형 끝 (rearBoundaryZ)', d.bunkerOriginOffset[2] - d.lengthMeters / 2, zonesConfig.terrain.rearBoundaryZ, 1e-9);
    t.near('외부 지붕 안테나 받침 높이 = 천장 + 지붕 두께', zonesConfig.landmarks.bunkerAntennaBaseY, d.ceilingHeightMeters + d.roofThicknessMeters, 1e-9);
    const entranceZ = d.bunkerOriginOffset[2] - d.lengthMeters / 2;
    const intruders = buildBoundaryWalls(zonesConfig).filter((w) => w.centerZ + w.halfZ > entranceZ + 1e-6 && Math.abs(w.centerX) - w.halfX < d.widthMeters / 2 - 1e-6);
    t.equal('외부 경계 능선이 격납고 안(입구 벽 선 뒤 · 폭 안)으로 파고들지 않음', intruders.map((w) => w.id).join(), '');
    t.check('입구 벽 선에 닿는 능선은 끝 맞춤(flushEnds)', buildBoundaryWalls(zonesConfig).filter((w) => Math.abs(w.centerZ + w.halfZ - entranceZ) < 1e-6).every((w) => w.flushEnds === true));
    const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    const r1 = clone(rawHangar);
    r1.hangarDimensions.bunkerOriginOffset = [0, 0, 20];
    t.throws('입구 벽이 외부 지형 끝과 어긋나면 거부', () => parseBunkerHangarConfig(r1));
    const r2 = clone(rawHangar);
    r2.hangarDimensions.stairRiserMeters = 0.3;
    t.throws('계단 단 높이 > 최대 단차면 거부 (올라갈 수 없는 계단)', () => parseBunkerHangarConfig(r2));
    const r3 = clone(rawHangar);
    r3.layout.titanDock.heightMeters = 13;
    t.throws('타이탄 도크가 크레인 레일보다 높으면 거부', () => parseBunkerHangarConfig(r3));
    const r4 = clone(rawHangar);
    r4.humanRig.rigStage = 1;
    t.throws('humanRig.rigStage ≠ HumanBunker 거부', () => parseBunkerHangarConfig(r4));
  });
  return finishTest('cfg', '벙커 설정 명세 수치·교차 검증', t);
}

export async function runStep5Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testHangarScale(), testConsoleLoop(), testIsolation(), testBinAndCarry(), testEmergency(), testConfig()];
  return buildReport('Step 5 개방형 수직 격납고 벙커 · 인간 1.8m · 콘솔 링크 전환 검증', tests, output);
}
````

## src/Debug/runVerifiers.ts (수정)

````typescript
/**
 * 터미널 실행용: `npm run verify` (Step 1 ~ Step 6). 하나라도 실패하면 종료 코드 1.
 * Node의 TypeScript 타입 제거 실행 기능으로 그대로 돌린다.
 */
import { runStep1Verification } from './Step1ArchitectureVerifier.ts';
import { runStep2Verification } from './Step2RigVerifier.ts';
import { runStep3Verification } from './Step3HarvestVerifier.ts';
import { runStep4Verification } from './Step4ExteriorVerifier.ts';
import { runStep5Verification } from './Step5BunkerVerifier.ts';
import { runStep6Verification } from './Step6WorkshopVerifier.ts';

const step1 = runStep1Verification(console);
const step2 = await runStep2Verification(console);
const step3 = await runStep3Verification(console);
const step4 = await runStep4Verification(console);
const step5 = await runStep5Verification(console);
const step6 = await runStep6Verification(console);
const nodeProcess = (globalThis as { process?: { exitCode?: number } }).process;
if (nodeProcess) nodeProcess.exitCode = step1.pass && step2.pass && step3.pass && step4.pass && step5.pass && step6.pass ? 0 : 1;
````

## src/main.ts (수정)

````typescript
/**
 * Step 5 실행 진입점: 개방형 수직 격납고 벙커(인간 1.8m 1인칭)에서 시작해, 원격 관제 콘솔 줌인 링크로
 * 소형 원격 드론(0.8m) FPV로 갈아타 외부 화산 3개 서브존(0 → −160m)을 수평 개척하고, 해치로 귀환하면 다시 콘솔 앞 1.8m로 돌아온다.
 * 카메라는 어느 기체의 자식도 아니다: 매 프레임 활성 기체의 눈 앵커(또는 콘솔 전환 덮어쓰기 자세)를 복사한다.
 * 코어(Core·Data) 위에 드론 리그·뷰모델·FPV 후처리·다이제틱 HUD·채굴 시스템·외부 탐사(지형·파츠·게이지·스캐너·귀환)를 조립하고,
 * 고정 1/60초 물리 틱 + 렌더 보간 루프로 돌린다. 파쇄 순간 히트스톱이 시뮬레이션 시간을 0.018초 멈춘다.
 * `?scene=testrange`로 열면 Step 2·3 화이트박스 시험장을 그대로 쓴다.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioBandRouter } from './Audio/AudioBandRouter.ts';
import { BunkerHangarAudio } from './Audio/BunkerHangarAudio.ts';
import { WorkshopProcessingAudio } from './Audio/WorkshopProcessingAudio.ts';
import { Stage1ChiselAudio } from './Audio/Stage1ChiselAudio.ts';
import { buildBunkerHangar } from './Bunker/BunkerHangar.ts';
import { resolveViewLayers } from './Bunker/ViewLayers.ts';
import { CarrySlotController } from './Bunker/Carry/CarrySlotController.ts';
import { ConsoleLinkTransitionController } from './Bunker/Console/ConsoleLinkTransitionController.ts';
import { BunkerHud } from './Bunker/Interaction/BunkerHud.ts';
import { BunkerInteractionController } from './Bunker/Interaction/BunkerInteractionController.ts';
import { GameState } from './Core/StateMachine/GameState.ts';
import { loadBunkerHangarConfig } from './Data/Configs/BunkerHangarConfig.ts';
import { Step5BunkerHarness } from './Debug/Step5BunkerHarness.ts';
import { HumanBunkerRig } from './Rigs/Human/HumanBunkerRig.ts';
import { EventBus } from './Core/Events/EventBus.ts';
import type { GameEventMap } from './Core/Events/GameEvents.ts';
import { evaluateFormula } from './Core/Formulas/FormulaDefinition.ts';
import { GameStateManager } from './Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from './Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from './Core/StateMachine/StatePolicyBinder.ts';
import { loadChiselHarvestConfig } from './Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from './Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from './Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from './Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from './Data/Configs/ExteriorZonesConfig.ts';
import { loadVolcanicNodesConfig } from './Data/Configs/VolcanicNodeConfig.ts';
import { BunkerInventory } from './Data/Models/BunkerInventory.ts';
import { CargoHold } from './Data/Models/CargoHold.ts';
import { PartProgressModel } from './Data/Models/PartProgressModel.ts';
import { UpgradeLevels } from './Data/Models/UpgradeLevels.ts';
import { showVerifierOverlay } from './Debug/DebugOverlay.ts';
import { runStep1Verification } from './Debug/Step1ArchitectureVerifier.ts';
import { Step2DebugHarness } from './Debug/Step2DebugHarness.ts';
import { runStep2Verification } from './Debug/Step2RigVerifier.ts';
import { Step3HarvestHarness } from './Debug/Step3HarvestHarness.ts';
import { runStep3Verification } from './Debug/Step3HarvestVerifier.ts';
import { Step4ExteriorHarness } from './Debug/Step4ExteriorHarness.ts';
import { runStep4Verification } from './Debug/Step4ExteriorVerifier.ts';
import { runStep5Verification } from './Debug/Step5BunkerVerifier.ts';
import { Step6WorkshopHarness } from './Debug/Step6WorkshopHarness.ts';
import { runStep6Verification } from './Debug/Step6WorkshopVerifier.ts';
import { loadProcessingStationsConfig } from './Data/Configs/ProcessingStationsConfig.ts';
import { STEP3_NODE_PLACEMENTS } from './Debug/Step3NodeField.ts';
import { BUNKER_HATCH_POSITION, DRONE_SPAWN, buildTestRangePhysics } from './Debug/Step2TestRange.ts';
import { buildTestRangeVisuals } from './Debug/Step2TestRangeVisuals.ts';
import { Stage1HarvestKit, readAimPose } from './Harvest/Stage1HarvestKit.ts';
import { DroneRig } from './Rigs/Drone/DroneRig.ts';
import { DroneViewmodel } from './Rigs/Drone/DroneViewmodel.ts';
import { ExteriorHudLayer } from './Rigs/Drone/Fpv/ExteriorHudLayer.ts';
import { FpvEffectState } from './Rigs/Drone/Fpv/FpvEffectState.ts';
import { FpvHud } from './Rigs/Drone/Fpv/FpvHud.ts';
import { FpvPostProcess } from './Rigs/Drone/Fpv/FpvPostProcess.ts';
import { DesktopInput } from './Rigs/Shared/DesktopInput.ts';
import { EXTERIOR_DRONE_SPAWN, EXTERIOR_HATCH_POSITION, buildExteriorExpedition, partFieldOrigins } from './World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from './World/ExteriorExpedition.ts';
import { buildExteriorLayout } from './World/Terrain/ExteriorLayout.ts';
import './style.css';

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;
const SKY = '#B4AFA6';

async function boot(): Promise<void> {
  await RAPIER.init();
  await runVerifiers();

  // ── 코어 ──
  const bus = new EventBus<GameEventMap>();
  const gsm = new GameStateManager(bus);
  const rigs = new RigRegistry(bus);
  new StatePolicyBinder(bus, gsm, rigs);
  const audioRouter = new AudioBandRouter(bus);
  const balance = loadStage1BalanceConfig();
  const droneConfig = loadDroneRigConfig();
  const chiselConfig = loadChiselHarvestConfig();
  const nodesConfig = loadVolcanicNodesConfig();
  const upgrades = new UpgradeLevels(bus);
  const effectAt = (upgradeId: string) => evaluateFormula(findUpgrade(balance, upgradeId).effectFormula, upgrades.levelOf(upgradeId));
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const zonesConfig = loadExteriorZonesConfig();
  const partsConfig = loadExosuitPartsConfig();
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, console, partFieldOrigins(partsConfig));
  const exterior = new URLSearchParams(window.location.search).get('scene') !== 'testrange';
  const layout = exterior ? buildExteriorLayout(zonesConfig, partsConfig, nodesConfig) : null;
  const hangarConfig = exterior ? loadBunkerHangarConfig() : null;

  // ── 렌더러 ──
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  // ACES는 발광 주황을 노랗게 밀어 팔레트 규칙을 깨뜨리므로 색상 보존이 좋은 Neutral을 쓴다.
  renderer.toneMapping = THREE.NeutralToneMapping;
  const app = document.querySelector<HTMLDivElement>('#app')!;
  app.appendChild(renderer.domElement);

  // ── 월드 장면 ──
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 40, 420);
  const hemi = new THREE.HemisphereLight('#F0F8FF', '#6B665D', 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#FFF6EA', 1.8);
  sun.position.set(-30, 60, 20);
  scene.add(sun);
  const range = exterior ? null : buildTestRangeVisuals();
  if (range) scene.add(range.root);

  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = FIXED_DT;
  if (!exterior) buildTestRangePhysics(RAPIER, world);

  // ── 드론 리그 ──
  const drone = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(drone);
  const camera = new THREE.PerspectiveCamera(droneConfig.camera.fovDeg, window.innerWidth / window.innerHeight, 0.03, 900);
  // 카메라는 장면 직속: 매 프레임 활성 기체 눈 앵커(또는 콘솔 전환 자세)를 따라간다
  scene.add(camera);
  const syncSpeed = () => drone.setSpeedMultiplier(effectAt('MoveSpeed'));
  syncSpeed();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'MoveSpeed') syncSpeed();
    if (e.upgradeId === 'CargoCapacity') cargo.setMaxCapacity(effectAt('CargoCapacity'));
  });

  // ── 1인칭 치즐 뷰모델 (별도 장면·카메라, 깊이 초기화 후 덧그림) ──
  const viewmodelScene = new THREE.Scene();
  const viewmodelCamera = new THREE.PerspectiveCamera(droneConfig.camera.viewmodelFovDeg, camera.aspect, 0.01, 10);
  viewmodelScene.add(viewmodelCamera);
  viewmodelScene.add(new THREE.HemisphereLight('#F0F8FF', '#5A554D', 1.3));
  const viewmodelSun = new THREE.DirectionalLight('#FFF6EA', 2.2);
  viewmodelSun.position.copy(sun.position).normalize();
  viewmodelScene.add(viewmodelSun);
  const viewmodel = new DroneViewmodel(droneConfig);
  viewmodelCamera.add(viewmodel.root);

  // ── FPV 피드 후처리 + 다이제틱 HUD ──
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  const post = new FpvPostProcess({ renderer, scene, camera, viewmodelScene, viewmodelCamera, config: droneConfig, effects });
  post.setSize(window.innerWidth, window.innerHeight, pixelRatio);
  const hud = new FpvHud(app, bus, droneConfig, exterior ? EXTERIOR_HATCH_POSITION : BUNKER_HATCH_POSITION);
  const exteriorHud = new ExteriorHudLayer(hud.root, bus);

  // ── Step 5 벙커 격납고 + 인간 1.8m 리그 (외부 탐사 모드에서만) ──
  let bunkerAudio: BunkerHangarAudio | null = null;
  let workshopAudio: WorkshopProcessingAudio | null = null;
  const processingConfig = hangarConfig ? loadProcessingStationsConfig() : null;
  const collectorFeet = new THREE.Vector3();
  const collectorHand = new THREE.Vector3();
  let link: ConsoleLinkTransitionController | null = null;
  let carry: CarrySlotController | null = null;
  let interaction: BunkerInteractionController | null = null;
  let bunkerHud: BunkerHud | null = null;
  const human = hangarConfig ? new HumanBunkerRig({ rapier: RAPIER, world, config: hangarConfig.humanRig, bus, parent: scene, initialState: gsm.current }) : null;
  if (human) {
    rigs.register(human);
    human.onFootstep.subscribe((e) => bunkerAudio?.playBunkerFootstep(e.intensity, e.sprinting));
  }
  const hangar = hangarConfig
    ? buildBunkerHangar({
        rapier: RAPIER,
        world,
        bus,
        config: hangarConfig,
        parts,
        partsConfig,
        inventory,
        propParent: scene,
        console: {
          isHoldingItem: () => carry?.isHoldingItem ?? false,
          canLink: () => link?.canBegin() ?? false,
          onLinkRequested: () => link?.beginSortie(),
        },
        deny: () => bunkerAudio?.playDeny(),
        // Step 6: 2차 가공 공방 — RefineryYield 레벨, 오디오, 근접 회수(벙커 1인칭일 때만), 드론 출격 중 상태 기록
        processing: {
          config: processingConfig ?? undefined,
          hooks: {
            refineryYieldLevel: () => upgrades.levelOf('RefineryYield'),
            audio: () => workshopAudio,
            gameState: () => gsm.current,
            collector: () => {
              if (!human?.isActive || gsm.current !== GameState.BUNKER_FPS) return null;
              collectorFeet.copy(human.interpolatedPosition);
              const eye = human.getCameraAnchor().node;
              eye.updateWorldMatrix(true, false);
              eye.getWorldPosition(collectorHand);
              collectorHand.y -= 0.45;
              return { feet: collectorFeet, hand: collectorHand };
            },
          },
        },
      })
    : null;
  if (hangar) {
    scene.add(hangar.root);
    // 금속 PBR이 검게 죽지 않도록 실내 환경맵 (세기는 벙커 안/밖 설정값으로 섞는다)
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    hangar.bindGlobalLights(hemi, sun, scene);
  }

  // ── 1단계 채굴: 파괴 노드 + 전방 투사 조준 + 공압 치즐 + 파편·원석 ──
  let chiselAudio: Stage1ChiselAudio | null = null;
  const unlockAudio = () => {
    const ctx = audioRouter.unlock();
    if (!chiselAudio && audioRouter.inputNode) chiselAudio = new Stage1ChiselAudio(ctx, audioRouter.inputNode, chiselConfig.audio);
    if (!bunkerAudio && hangarConfig && audioRouter.inputNode) bunkerAudio = new BunkerHangarAudio(ctx, audioRouter.inputNode, hangarConfig.audio);
    if (!workshopAudio && processingConfig && audioRouter.inputNode) workshopAudio = new WorkshopProcessingAudio(ctx, audioRouter.inputNode, processingConfig.audio);
  };
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  drone.cameraRig.punchRecoveryLambda = chiselConfig.impactFeel.cameraPunchRecoveryLambda;
  const harvest = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel: chiselConfig,
    nodes: nodesConfig,
    placements: layout ? layout.nodes : STEP3_NODE_PLACEMENTS,
    aim: () => readAimPose(drone.getCameraAnchor().node, drone.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(drone.interpolatedPosition),
    arms: viewmodel,
    punch: drone.cameraRig,
    audio: () => chiselAudio,
  });
  scene.add(harvest.root);
  const syncChisel = () => harvest.tool.setUpgradeLevel(upgrades.levelOf('ChiselPower'), upgrades.levelOf('ChiselAttackSpeed'));
  syncChisel();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'ChiselPower' || e.upgradeId === 'ChiselAttackSpeed') syncChisel();
  });

  // ── Step 4 외부 탐사: 3개 서브존 지형·랜드마크·석화 파츠·게이지·스캐너·귀환 ──
  let input: DesktopInput | null = null;
  const expedition: ExteriorExpedition | null = layout
    ? buildExteriorExpedition({
        rapier: RAPIER,
        world,
        bus,
        gsm,
        zonesConfig,
        partsConfig,
        layout,
        kit: harvest,
        crackStages: chiselConfig.impactFeel.crackStages,
        cargo,
        inventory,
        parts,
        drone,
        overrides: effects.overrides,
        effectAt,
        audio: () => chiselAudio,
        // Step 5: 드론 비활성화 → 회수함 실물 스폰 → 콘솔 앞 1.8m 인간 활성화 (BUNKER_FPS 직전)
        handoffToBunker: (kind) => link?.handoffToBunker(kind),
      })
    : null;
  if (expedition) scene.add(expedition.root);

  // ── Step 5 양손 운반 + 시선 상호작용 + 콘솔 링크 전환 ──
  if (human && hangar && hangarConfig && expedition) {
    const heavy = (kind: string) => kind === 'CarryablePart';
    carry = new CarrySlotController({
      rapier: RAPIER,
      world,
      bus,
      config: hangarConfig.humanRig,
      holder: human,
      anchorParent: viewmodelCamera,
      camera,
      onPickup: (item) => bunkerAudio?.playPickup(heavy(item.carryKind)),
      onPutDown: (item) => bunkerAudio?.playPutDown(heavy(item.carryKind)),
      onDeny: () => bunkerAudio?.playDeny(),
    });
    interaction = new BunkerInteractionController({ rapier: RAPIER, world, bus, gsm, config: hangarConfig.humanRig, registry: hangar.registry, carry, sight: human });
    link = new ConsoleLinkTransitionController({
      bus,
      gsm,
      rigs,
      config: hangarConfig.consoleTransition,
      humanStage: human.stage,
      droneStage: drone.stage,
      human,
      droneSpawn: EXTERIOR_DRONE_SPAWN,
      camera,
      console: hangar.console,
      hatch: hangar.structure.hatch,
      resetGauge: () => expedition.gauge.resetToFull(),
      overrides: effects.overrides,
      spawnRecovered: (kind) => hangar.bin.reconcile(kind),
      onLinkStarted: () => interaction?.clearFocus(),
      audio: () => bunkerAudio,
    });
    bunkerHud = new BunkerHud(app, bus, gsm.current, inventory.currencySnapshot());
  }
  const humanControl = () => (human?.isActive ?? false) && gsm.current === GameState.BUNKER_FPS;

  // ── 입력 ──
  let keyboardMove = { forward: 0, right: 0 };
  let harness: Step2DebugHarness | null = null;
  let harvestHarness: Step3HarvestHarness | null = null;
  input = new DesktopInput(renderer.domElement, {
    onLook: (dx, dy) => {
      if (human?.isActive) human.applyLookDelta(dx, dy);
      else drone.cameraRig.applyLookDelta(dx, dy);
    },
    onMove: (forward, right) => {
      keyboardMove = { forward, right };
    },
    // 누르는 순간 1타, 누르고 있으면 1/HitsPerSec 주기로 개별 스트로크 (지속 드릴 아님)
    onPrimary: () => {
      unlockAudio();
      // 벙커 1인칭: 좌클릭 = 상호작용 (E와 같음)
      if (humanControl()) {
        interaction?.press();
        return;
      }
      harvest.tool.setTriggerHeld(true);
    },
    onPrimaryRelease: () => harvest.tool.setTriggerHeld(false),
    // Step 4: 우클릭 = 파츠 스캐너
    onSecondary: () => {
      unlockAudio();
      if (!drone.isActive) return;
      expedition?.director.scan(drone.interpolatedPosition);
    },
    onKey: (e) => {
      if (humanControl()) {
        if (e.code === 'KeyE' && !e.repeat) interaction?.press();
        if (e.code === 'KeyG' && !e.repeat) carry?.drop();
        return;
      }
      if (!expedition || !drone.isActive) return;
      if (e.code === 'KeyQ') expedition.director.scan(drone.interpolatedPosition);
      if (e.code === 'KeyC') expedition.director.useCoolant();
    },
    onPointerLockChange: (locked) => harness?.setPointerLocked(locked),
  });
  // 브라우저 자동재생 규칙: 사용자 입력(키·클릭) 뒤에만 AudioContext를 만든다
  window.addEventListener('keydown', unlockAudio, { once: true });
  harness = new Step2DebugHarness({
    bus, gsm, rigs, drone, viewmodel, hud, effects, cargo, input, balance,
    gaugeMax: effectAt('DroneBatteryMax'),
    startSortieOverride: link ? () => void link!.debugInstantSortie() : undefined,
    bunkerMode: link !== null,
    onTierKey: (tier) => harvestHarness?.setTier(tier),
    exterior: expedition
      ? {
          spawn: EXTERIOR_DRONE_SPAWN,
          setGaugeRatio: (ratio) => expedition.gauge.debugSetGauge(expedition.gauge.maxGauge * ratio),
          groundHeightAt: expedition.world.groundHeightAt,
        }
      : undefined,
  });
  harvestHarness = new Step3HarvestHarness({ bus, gsm, drone, kit: harvest, cargo, upgrades, hud, chisel: chiselConfig });
  if (expedition) {
    new Step4ExteriorHarness({
      bus, gsm, drone, kit: harvest, expedition, zonesConfig, partsConfig, cargo, inventory, parts, effects, exteriorHud, camera,
      startSortie: () => {
        harness?.startSortie();
        harness?.hideSplash();
      },
    });
  }
  const step5 =
    human && hangar && hangarConfig && carry && interaction && link && bunkerHud
      ? new Step5BunkerHarness({
          rapier: RAPIER, world, bus, gsm, rigs, human, drone, hangar, carry, interaction, link, bunkerHud,
          fpvHud: hud, viewmodel, post, inventory, parts, camera,
          startPose: hangarConfig.layout.startPose,
          binPosition: hangarConfig.layout.recoveryBin.position,
        })
      : null;
  const step6 =
    step5 && hangar && human && carry && processingConfig && bunkerHud
      ? new Step6WorkshopHarness({ bus, gsm, hangar, carry, human, bunker: step5, upgrades, inventory, bunkerHud, config: processingConfig, audio: () => workshopAudio })
      : null;
  renderer.domElement.addEventListener('pointerdown', unlockAudio, { once: true });
  if (human && hangar && hangarConfig) {
    // Step 5: 벙커 격납고 시작 위치에 1.8m 인간으로 선다 (드론은 콘솔 링크 때 활성화)
    const s = hangarConfig.layout.startPose;
    const w = hangar.toWorld(s.position);
    rigs.activate(human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: THREE.MathUtils.degToRad(s.yawDeg), pitchRad: THREE.MathUtils.degToRad(s.pitchDeg) });
    hangar.bin.reconcile('normal');
  } else {
    // 시험장: 드론을 출발점에 세워 둔다 (상태 BUNKER_FPS → 이동 잠금은 상태 정책이 정한다)
    rigs.activate(drone.stage, DRONE_SPAWN);
  }

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = viewmodelCamera.aspect = w / h;
    camera.updateProjectionMatrix();
    viewmodelCamera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.setSize(w, h, pixelRatio);
  });

  // ── 고정 틱 루프 ──
  const localVelocity = new THREE.Vector2();
  const eyeWorld = new THREE.Vector3();
  let accumulator = 0;
  let elapsed = 0;
  let simElapsed = 0;
  let last = -1;
  renderer.setAnimationLoop((timestamp) => {
    const dt = last < 0 ? FIXED_DT : Math.min(Math.max((timestamp - last) / 1000, 0), MAX_FRAME_DT);
    last = timestamp;
    elapsed += dt;
    // 히트스톱: 파쇄 순간 시뮬레이션 시간만 잠깐 멈춘다 (렌더·후처리 노이즈는 실제 시간)
    const simDt = harvest.consumeFrame(dt);
    harvestHarness?.recordFrame(dt, simDt);

    drone.setMoveInput(harness?.scriptedMove ?? keyboardMove);
    human?.setMoveInput(step5?.scriptedMove ?? { ...keyboardMove, sprint: input!.isKeyDown('ShiftLeft') || input!.isKeyDown('ShiftRight') });
    harvest.beforePhysics(simDt, simElapsed);
    accumulator += simDt;
    while (accumulator >= FIXED_DT) {
      drone.fixedUpdate(FIXED_DT);
      human?.fixedUpdate(FIXED_DT);
      world.step();
      accumulator -= FIXED_DT;
    }
    drone.update(simDt, accumulator / FIXED_DT, simElapsed);
    human?.update(simDt, accumulator / FIXED_DT);
    harvest.afterPhysics(simDt, simElapsed);
    expedition?.update(simDt, dt, elapsed, drone.interpolatedPosition);
    simElapsed += simDt;

    // Step 5 벙커: 콘솔 링크 전환 → 상호작용 → 운반 → 격납고 애니메이션·조명
    link?.update(dt);
    interaction?.update(dt);
    carry?.update(dt);
    hangar?.update(dt, elapsed, human?.isActive ?? false);

    // 시점 감독: 전환 덮어쓰기 자세가 있으면 그것, 아니면 활성 기체의 눈 앵커
    const override = link?.cameraOverride;
    let targetFov = camera.fov;
    if (override?.active) {
      camera.position.copy(override.position);
      camera.quaternion.copy(override.quaternion);
      targetFov = override.fovDeg;
    } else {
      const anchor = rigs.activeRig?.getCameraAnchor();
      if (anchor) {
        anchor.node.updateWorldMatrix(true, false);
        anchor.node.getWorldPosition(camera.position);
        anchor.node.getWorldQuaternion(camera.quaternion);
        targetFov = anchor.fovDeg;
      }
    }
    if (camera.fov !== targetFov) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    viewmodelCamera.quaternion.copy(camera.quaternion);
    const humanView = human?.isActive ?? false;
    const viewmodelFov = humanView && hangarConfig ? hangarConfig.humanRig.camera.fovDeg : droneConfig.camera.viewmodelFovDeg;
    if (viewmodelCamera.fov !== viewmodelFov) {
      viewmodelCamera.fov = viewmodelFov;
      viewmodelCamera.updateProjectionMatrix();
    }
    // 비활성 기체의 흔적을 남기지 않는다: 드론 치즐 뷰모델·FPV 피드 셰이더는 드론이 활성일 때만
    const layers = resolveViewLayers(gsm.current, drone.isActive);
    viewmodel.root.visible = layers.droneViewmodel;
    post.setFeedEnabled(layers.fpvFeedPass || !hangar);
    if (humanView) hangar?.console.renderPreview(renderer, scene, dt, 0.1);
    bunkerHud?.update(dt);
    step5?.update(dt);
    step6?.update();

    const eye = drone.getCameraAnchor().node;
    eye.updateWorldMatrix(true, false);
    eye.getWorldPosition(eyeWorld);
    drone.localHorizontalVelocity(localVelocity);
    viewmodel.update(simDt, {
      yawRate: drone.cameraRig.yawRate,
      pitchRate: drone.cameraRig.pitchRate,
      localVelocityX: localVelocity.x,
      localVelocityZ: localVelocity.y,
      maxSpeed: drone.effectiveMoveSpeed,
      timeSec: simElapsed,
    });
    effects.update(dt, elapsed);
    range?.update(elapsed);
    exteriorHud.update(dt);
    hud.update({ camera, eyePosition: eyeWorld, groundY: drone.interpolatedGroundY, yawRad: drone.cameraRig.yaw, timeSec: elapsed });
    harness?.update();
    post.render(dt, elapsed);
  });
}

/** Step 1~6 자동 검증을 콘솔에 남기고, 실패했을 때만 화면에 띄운다. */
async function runVerifiers(): Promise<void> {
  const step1 = runStep1Verification(console);
  const step2 = await runStep2Verification(console);
  const step3 = await runStep3Verification(console);
  const step4 = await runStep4Verification(console);
  const step5 = await runStep5Verification(console);
  const step6 = await runStep6Verification(console);
  for (const report of [step1, step2, step3, step4, step5, step6]) if (!report.pass) showVerifierOverlay(report);
}

void boot();
````
