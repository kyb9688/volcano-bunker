# Step 7 생성·수정 파일 전체 코드

좌측 파츠 복원대 (바이스·턴테이블 · 마우스 드래그 열선 박리 · Rapier 껍질 청크 · 90% 자동 마무리 · 전원 집게 → 토글 스위치 통전 시험) + 중앙 엑소슈트 조립 도크 (홀로그램 슬롯 · 0.4초 안착 · IK 공압 렌치 0.65초 체결 · 5/5 비콘 청록 · 기동 레버 커버 개방).

| 구분 | 파일 | 줄 수 |
|---|---|---|
| 신규 | `src/Audio/RestorationAndDockAudio.ts` | 240 |
| 신규 | `src/Bunker/Assembly/ExosuitAssemblyDock.ts` | 702 |
| 신규 | `src/Bunker/Restoration/PartRestorationBench.ts` | 1254 |
| 신규 | `src/Bunker/Restoration/ProceduralExosuitPartFactory.ts` | 425 |
| 신규 | `src/Bunker/Restoration/RestorationViewHud.ts` | 97 |
| 신규 | `src/Bunker/Restoration/VolcanicCrustChunk.ts` | 257 |
| 신규 | `src/Core/Formulas/RestorationFormulas.ts` | 94 |
| 신규 | `src/Data/Configs/PartRestorationConfig.ts` | 271 |
| 신규 | `src/Data/Configs/part_restoration.config.json` | 83 |
| 신규 | `src/Debug/Step7RestorationHarness.ts` | 219 |
| 신규 | `src/Debug/Step7RestorationVerifier.ts` | 500 |
| 수정 | `src/Bunker/BunkerHangar.ts` | 211 |
| 수정 | `src/Bunker/Carry/CarryItems.ts` | 250 |
| 수정 | `src/Bunker/Carry/CarryProp.ts` | 198 |
| 수정 | `src/Bunker/Carry/CarrySlotController.ts` | 256 |
| 수정 | `src/Bunker/Hangar/HangarDocks.ts` | 62 |
| 수정 | `src/Bunker/Hangar/HangarWorkshops.ts` | 197 |
| 수정 | `src/Bunker/README.md` | 26 |
| 수정 | `src/Core/Events/GameEvents.ts` | 295 |
| 수정 | `src/Core/Formulas/index.ts` | 8 |
| 수정 | `src/Core/Physics/CollisionGroups.ts` | 74 |
| 수정 | `src/Data/Configs/index.ts` | 11 |
| 수정 | `src/Debug/Step5BunkerVerifier.ts` | 723 |
| 수정 | `src/Debug/runVerifiers.ts` | 21 |
| 수정 | `src/Rigs/Shared/DesktopInput.ts` | 129 |
| 수정 | `src/main.ts` | 570 |

## src/Audio/RestorationAndDockAudio.ts (신규)

````typescript
import type { RestorationAudioConfig } from '../Data/Configs/PartRestorationConfig.ts';

/**
 * Step 7 절차적 복원·조립 오디오 (RestorationAndDockAudio, 외부 에셋 없음). 출력은 AudioBandRouter 입구로 들어간다.
 *  1. playViseClamp()            : 무거운 유압 바이스 턱이 맞물리는 금속 충격음 '철컥' (유압 쉭 + 금속 타격 + 링잉)
 *  2. playCrustSizzleAndCrack()  : 열선 노즐이 화산 껍질을 지지는 고주파 치직 노이즈(setSizzle 지속음) + 청크 분리 '파사삭!' (피치 랜덤)
 *  3. playJumperSpark()          : 단자 접촉 짧은 전기 아크 '파직!' (고역 노이즈 크래클 + 험)
 *  4. playPartPowerUp(spinUpSec) : 서보 모터 회전 상승음 220Hz → 640Hz + #00E5FF 점등 맑은 3화음 차임
 *  5. playPneumaticWrenchMount() : 공압 임팩트 렌치 연타 '드르륵-' 뒤 묵직한 잠금 락 '텅!'
 *  + playDockComplete / playToggleFlip / playViseRelease / playDeny: 5/5 완료 차임, 토글 스위치, 바이스 해제, 순서 거부
 * 저역(≤140Hz)은 AudioBandRouter 대역 규칙에서 잘리므로 무게감은 200Hz 이상 배음과 타격 잡음으로 만든다.
 */
export class RestorationAndDockAudio {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly gains: RestorationAudioConfig;
  private readonly noise: AudioBuffer;
  private readonly rng: () => number;
  private sizzleSource: AudioBufferSourceNode | null = null;
  private sizzleGain: GainNode | null = null;
  private sizzleLevel = 0;

  constructor(ctx: BaseAudioContext, destination: AudioNode, gains: RestorationAudioConfig, rng: () => number = Math.random) {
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

  /** 지금 지속 치직음 세기 (0~1, 검증용). */
  get sizzle(): number {
    return this.sizzleLevel;
  }

  /** 1. 유압 바이스 '철컥'. */
  playViseClamp(when = this.ctx.currentTime): void {
    const g = this.gains.viseGain;
    // 유압 밀어내기 쉭 (턱이 다가오는 동안)
    this.noiseBurst(when - 0.22, 0.24, 'bandpass', 2600, 1.2, g * 0.28, 0.08);
    // 금속 턱 충돌: 짧은 광대역 타격 + 중역 금속 공명 두 개
    this.noiseBurst(when, 0.05, 'bandpass', 1500, 1.4, g * 0.9);
    this.tone('square', 310, 190, when, 0.001, 0.09, g * 0.45);
    this.tone('triangle', 920, 870, when, 0.001, 0.35, g * 0.22);
    this.tone('sine', 1460, 1420, when + 0.005, 0.001, 0.28, g * 0.12);
    // 래칫 잠김 딸깍 2번
    this.noiseBurst(when + 0.07, 0.02, 'highpass', 5200, 2, g * 0.4);
    this.noiseBurst(when + 0.11, 0.02, 'highpass', 5600, 2, g * 0.32);
  }

  /** 바이스 풀림 (유압 해제 + 가벼운 금속음). */
  playViseRelease(when = this.ctx.currentTime): void {
    const g = this.gains.viseGain;
    this.noiseBurst(when, 0.3, 'bandpass', 3200, 0.9, g * 0.3, 0.02);
    this.tone('triangle', 640, 520, when + 0.02, 0.002, 0.14, g * 0.22);
  }

  /** 2a. 열선 노즐 접촉 지속 치직음 (0 = 끔, 1 = 껍질을 지지는 중). 매 프레임 불러도 된다. */
  setSizzle(level01: number): void {
    const level = Math.max(0, Math.min(1, level01));
    this.sizzleLevel = level;
    const now = this.ctx.currentTime;
    if (level > 0 && !this.sizzleSource) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3800;
      const peak = this.ctx.createBiquadFilter();
      peak.type = 'peaking';
      peak.frequency.value = 7200;
      peak.Q.value = 1.4;
      peak.gain.value = 9;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(hp).connect(peak).connect(gain).connect(this.out);
      src.start(now, this.rng() * 1.5);
      this.sizzleSource = src;
      this.sizzleGain = gain;
    }
    if (this.sizzleGain) {
      // 지지직 떨림: 목표 세기 주변을 살짝 흔든다
      const flutter = 0.75 + this.rng() * 0.5;
      this.sizzleGain.gain.setTargetAtTime(this.gains.sizzleGain * level * flutter, now, 0.03);
    }
    if (level === 0 && this.sizzleSource) {
      const src = this.sizzleSource;
      src.stop(now + 0.15);
      this.sizzleSource = null;
      this.sizzleGain = null;
    }
  }

  /**
   * 2b. 청크 분리 '파사삭!': 치직 꼬리 + 암석이 쪼개지는 크래클(피치 랜덤) + 작은 파편 굴러감.
   * burst = 한 번에 떨어지는 청크 수 (90% 자동 마무리는 남은 청크 수만큼 더 크게).
   */
  playCrustSizzleAndCrack(burst = 1, when = this.ctx.currentTime): void {
    const g = this.gains.crackGain;
    const n = Math.max(1, Math.min(8, Math.round(burst)));
    const pitch = 0.8 + this.rng() * 0.45;
    // 치직 꼬리
    this.noiseBurst(when, 0.12, 'highpass', 5200 * pitch, 0.8, this.gains.sizzleGain * 0.9, 0.003);
    for (let k = 0; k < n * 4 + 3; k++) {
      const at = when + 0.004 + this.rng() * (0.06 + n * 0.02);
      const f = (1600 + this.rng() * 4200) * pitch;
      this.noiseBurst(at, 0.012 + this.rng() * 0.025, 'bandpass', f, 4 + this.rng() * 6, g * (0.35 + this.rng() * 0.6));
    }
    // 쪼개지는 몸통 '삭'
    this.noiseBurst(when + 0.01, 0.08 + n * 0.015, 'bandpass', 2100 * pitch, 1.1, g * 0.7, 0.002);
    this.tone('triangle', 520 * pitch, 260 * pitch, when + 0.01, 0.001, 0.06, g * 0.25);
    // 작업대 트레이에 떨어져 구르는 작은 탁탁
    for (let k = 0; k < n + 2; k++) {
      const at = when + 0.18 + this.rng() * 0.45;
      this.noiseBurst(at, 0.02, 'bandpass', 2800 + this.rng() * 1800, 3, g * 0.22 * (1 - k / (n + 3)));
    }
  }

  /** 3. 점퍼 클램프 단자 접촉 '파직!'. */
  playJumperSpark(when = this.ctx.currentTime): void {
    const g = this.gains.sparkGain;
    // 집게 금속 '찰칵'
    this.noiseBurst(when, 0.025, 'bandpass', 4200, 3, g * 0.6);
    this.tone('square', 1800, 1500, when, 0.001, 0.03, g * 0.18);
    // 아크 크래클: 아주 짧은 고역 잡음 연타
    for (let k = 0; k < 9; k++) {
      const at = when + 0.01 + this.rng() * 0.12;
      this.noiseBurst(at, 0.006 + this.rng() * 0.012, 'highpass', 6000 + this.rng() * 5000, 0.7, g * (0.5 + this.rng() * 0.5));
    }
    // 전기 험 (240Hz 톱니, 대역 규칙 통과)
    this.tone('sawtooth', 240, 236, when + 0.01, 0.004, 0.16, g * 0.14);
  }

  /** 4. 서보 회전 상승 220Hz → 640Hz (spinUpSec) + 점등 3화음 차임 (chimeDelaySec 뒤). */
  playPartPowerUp(spinUpSec: number, chimeDelaySec: number, when = this.ctx.currentTime): void {
    const g = this.gains.powerUpGain;
    this.tone('sawtooth', 220, 640, when, 0.06, spinUpSec, g * 0.32);
    this.tone('sine', 440, 1280, when, 0.06, spinUpSec, g * 0.22);
    this.noiseBurst(when, spinUpSec, 'bandpass', 1800, 2, g * 0.12, 0.1);
    // 기어 물림 틱 (회전 상승에 맞춰 촘촘해진다)
    let t = 0;
    let step = 0.09;
    while (t < spinUpSec) {
      this.noiseBurst(when + t, 0.008, 'highpass', 4800, 1.5, g * 0.18);
      t += step;
      step = Math.max(0.025, step * 0.86);
    }
    this.chime(when + spinUpSec + chimeDelaySec, [880, 1108.73, 1318.51], this.gains.chimeGain, 0.9);
  }

  /** 토글 스위치 '딸깍'. */
  playToggleFlip(when = this.ctx.currentTime): void {
    const g = this.gains.sparkGain;
    this.noiseBurst(when, 0.02, 'bandpass', 3400, 4, g * 0.7);
    this.tone('triangle', 1250, 1100, when, 0.001, 0.05, g * 0.3);
  }

  /** 순서가 틀린 클릭 거부 (짧은 낮은 버저). */
  playDeny(when = this.ctx.currentTime): void {
    this.tone('square', 210, 200, when, 0.004, 0.12, this.gains.sparkGain * 0.25);
    this.tone('square', 210, 200, when + 0.15, 0.004, 0.12, this.gains.sparkGain * 0.25);
  }

  /** 5. 공압 임팩트 렌치 '드르륵-' (tightenSec 동안) → 잠금 '텅!'. */
  playPneumaticWrenchMount(tightenSec: number, when = this.ctx.currentTime): void {
    const g = this.gains.wrenchGain;
    // 공기 유입 쉭
    this.noiseBurst(when, tightenSec + 0.08, 'bandpass', 3000, 0.8, g * 0.25, 0.03);
    // 임팩트 연타 (초당 약 26회, 끝으로 갈수록 무거워진다)
    const hits = Math.max(4, Math.round(tightenSec * 26));
    for (let k = 0; k < hits; k++) {
      const u = k / hits;
      const at = when + u * tightenSec;
      this.noiseBurst(at, 0.018, 'bandpass', 1900 - u * 600, 2.5, g * (0.45 + u * 0.3));
      this.tone('square', 420 - u * 120, 300 - u * 80, at, 0.001, 0.02, g * 0.12);
    }
    // 잠금 '텅!': 무거운 금속 타격 + 링잉
    const lock = when + tightenSec;
    this.noiseBurst(lock, 0.07, 'bandpass', 900, 1.2, g * 1.0);
    this.tone('triangle', 330, 210, lock, 0.001, 0.22, g * 0.6);
    this.tone('sine', 660, 640, lock, 0.001, 0.5, g * 0.22);
    this.tone('sine', 1720, 1700, lock + 0.004, 0.001, 0.4, g * 0.08);
  }

  /** 5/5 장착 완료 차임 (상승 아르페지오 + 비콘 점등 험). */
  playDockComplete(when = this.ctx.currentTime): void {
    const g = this.gains.chimeGain;
    const notes = [659.25, 880, 1108.73, 1318.51, 1760];
    notes.forEach((f, i) => this.chime(when + i * 0.11, [f], g, 1.2 - i * 0.1));
    this.chime(when + notes.length * 0.11, [880, 1108.73, 1318.51, 1760], g * 0.8, 2.0);
    this.tone('sawtooth', 220, 224, when, 0.3, 1.8, g * 0.08);
  }

  private chime(when: number, freqs: readonly number[], gain: number, decaySec: number): void {
    for (const f of freqs) {
      this.tone('sine', f, f, when, 0.004, decaySec, gain * 0.5);
      this.tone('sine', f * 2.01, f * 2.01, when, 0.004, decaySec * 0.45, gain * 0.12);
    }
  }

  private tone(type: OscillatorType, f0: number, f1: number, when: number, attack: number, duration: number, peak: number): void {
    const at = Math.max(this.ctx.currentTime, when);
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), at + duration);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + attack);
    env.gain.exponentialRampToValueAtTime(1e-4, at + duration);
    osc.connect(env).connect(this.out);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  private noiseBurst(when: number, duration: number, type: BiquadFilterType, freq: number, q: number, peak: number, attack = 0.004): void {
    const at = Math.max(this.ctx.currentTime, when);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = duration > this.noise.duration;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, at);
    env.gain.linearRampToValueAtTime(peak, at + Math.min(attack, duration * 0.3));
    env.gain.setValueAtTime(peak, at + duration * 0.6);
    env.gain.exponentialRampToValueAtTime(1e-4, at + duration);
    src.connect(filter).connect(env).connect(this.out);
    src.start(at, this.rng() * 0.3);
    src.stop(at + duration + 0.02);
  }
}
````

## src/Bunker/Assembly/ExosuitAssemblyDock.ts (신규)

````typescript
/**
 * Step 7 중앙 엑소슈트 조립 도크 물리 장착 (ExosuitAssemblyDock).
 * 격납고 중앙 정면(Step 5 배치)의 발판 + 천장 체인에 걸린 빈 기초 프레임 위에, 파츠 5종을 실제로 끼워 넣는다.
 *  5-1. 반투명 홀로그램 가이드 슬롯: 손에 PowerTested 파츠를 들면 그 partId 슬롯(localPos)에 청록 #00E5FF 와이어프레임 실루엣이
 *       hologramPulseHz로 맥동하며 나타난다. 도크 반경 interactionRadiusMeters(2.6m) 안에서 슬롯을 보면 "[E] 파츠 도크 장착: {파츠명}".
 *  5-2. 체결: [E] → 손의 파츠가 mountSnapDurationSec(0.4s) 동안 슬롯 정위치로 안착 → 측면 기둥의 다관절 공압 정비 암이
 *       2관절 IK로 볼트 지점까지 스윙 → 렌치 헤드가 wrenchTightenDurationSec(0.65s) 회전 '드르륵- 텅!'
 *       → 체결 순간 #FF8A00 + #00E5FF 스파크, PartLifecycle → MountedOnDock, 상단 5구 LED 해당 칸 #FF4D1A → #00E5FF.
 *  5/5: 완료 차임, 상단 비콘 청록 전환, 우측 기둥 엑소슈트 기동 레버(ExosuitIgnitionLever) 잠금 커버 개방 → Step 8 피날레 준비.
 * 좌표: 엑소슈트 로컬(StationFrame) 원점 = 도크 발판 윗면 중심, +z = 엑소슈트 정면 (격납고 입구 쪽, 월드 −z).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { solveTwoBoneIk } from '../../Core/Formulas/RestorationFormulas.ts';
import { GROUPS_SIGHT_ONLY } from '../../Core/Physics/CollisionGroups.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { dockBoltPoint } from '../../Data/Configs/PartRestorationConfig.ts';
import type { DockPartSlotConfig, PartRestorationConfig } from '../../Data/Configs/PartRestorationConfig.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import type { RestorationAndDockAudio } from '../../Audio/RestorationAndDockAudio.ts';
import { CarryablePartItem } from '../Carry/CarryItems.ts';
import { FocusHighlighter, PALETTE, box, signPanel, strut } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';
import { StationFrame, phase01, smooth01 } from '../Processing/StationKit.ts';
import { ParticleEmitter } from '../Processing/WorkshopFx.ts';
import { buildRestoredPartModel } from '../Restoration/ProceduralExosuitPartFactory.ts';

const WELD_ORANGE = '#FF8A00';

export interface DockHooks {
  /** 사람 발 위치 (월드) — 도크 반경 판정. 없으면 반경 검사 생략. */
  readonly playerPosition?: () => THREE.Vector3 | null;
  readonly audio?: () => RestorationAndDockAudio | null;
}

export interface ExosuitAssemblyDockDeps {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly config: PartRestorationConfig;
  readonly hooks: DockHooks;
  readonly deny: () => void;
}

interface DockSlot {
  readonly config: DockPartSlotConfig;
  readonly hologram: THREE.Group;
  readonly collider: RAPIER.Collider;
  readonly receiver: ICarryReceiver;
  readonly focus: IInteractable;
  mounted: CarryablePartItem | null;
}

interface MountJob {
  readonly slot: DockSlot;
  readonly item: CarryablePartItem;
  readonly fromPos: THREE.Vector3;
  readonly fromQuat: THREE.Quaternion;
  readonly fromScale: number;
  t: number;
  bolted: boolean;
  audioStarted: boolean;
}

export class ExosuitAssemblyDock {
  readonly frame: StationFrame;
  readonly lever: IInteractable;
  readonly platformCollider: RAPIER.Collider;
  readonly leverCollider: RAPIER.Collider | null;

  private readonly d: ExosuitAssemblyDockDeps;
  private readonly cfg: PartRestorationConfig['assemblyDock'];
  private readonly slots = new Map<ExosuitPartId, DockSlot>();
  private readonly ledMaterials = new Map<ExosuitPartId, THREE.MeshStandardMaterial>();
  private readonly holoMaterial: THREE.MeshBasicMaterial;
  private readonly holoEdgeMaterial: THREE.LineBasicMaterial;
  private readonly arms: THREE.Group[] = [];
  private readonly wrenchYaw = new THREE.Group();
  private readonly wrenchShoulder = new THREE.Group();
  private readonly wrenchElbow = new THREE.Group();
  private readonly wrenchHead = new THREE.Group();
  private readonly wrenchRest: THREE.Vector3;
  private readonly wrenchTarget = new THREE.Vector3();
  private readonly beaconMaterial: THREE.MeshStandardMaterial;
  private readonly beaconPivot = new THREE.Group();
  private readonly beaconLight: THREE.PointLight | null;
  private readonly coverPivot = new THREE.Group();
  private readonly leverPivot = new THREE.Group();
  private readonly leverKnob: THREE.MeshStandardMaterial;
  private readonly sparksOrange: ParticleEmitter | null;
  private readonly sparksCyan: ParticleEmitter | null;
  private readonly leverHighlight: FocusHighlighter;
  private readonly platformTop = 0.28;
  private heldPartId: ExosuitPartId | null = null;
  private heldPartState: PartLifecycleState | null = null;
  private job: MountJob | null = null;
  private completeT = -1;
  private completeFired = false;
  private coverT = 0;
  private leverPull = 0;

  private boltLog: ExosuitPartId[] = [];

  constructor(deps: ExosuitAssemblyDockDeps) {
    this.d = deps;
    this.cfg = deps.config.assemblyDock;
    const ctx = deps.ctx;
    const hc = ctx.config;
    const ed = hc.layout.exosuitDock;
    const m = ctx.materials;
    const H = hc.hangarDimensions.ceilingHeightMeters;
    const ps = ed.platformSizeMeters;
    const top = this.platformTop;
    // 엑소슈트 정면(+z 로컬)이 격납고 입구(월드 −z)를 보도록 180° 돌린 프레임, 원점 = 발판 윗면
    this.frame = new StationFrame(ctx, new THREE.Vector3(ed.position[0], top, ed.position[2]), Math.PI, 'ExosuitAssemblyDock');
    const f = this.frame;

    // ── 발판 (물리) ──
    f.box([ps, top, ps], [0, -top / 2, 0], m.darkSteel, f.group, 'ExosuitDockPlatform');
    this.platformCollider = f.collider([ps, top, ps], [0, -top / 2, 0], 'fixture');
    if (ctx.visuals) {
      for (const side of [-1, 1]) {
        f.box([ps, 0.02, 0.22], [0, 0.01, side * (ps / 2 - 0.11)], m.hazard);
        f.box([0.22, 0.02, ps], [side * (ps / 2 - 0.11), 0.01, 0], m.hazard);
      }
    }

    // ── 빈 엑소슈트 기초 프레임 (슬롯 위치에서 뼈대를 계산) ──
    const slot = (id: ExosuitPartId) => this.cfg.partSlots.find((s) => s.partId === id)!;
    const legs = slot('Legs');
    const chest = slot('ChestArmor');
    const helmet = slot('HelmetVisor');
    const hipY = legs.localPos[1] + legs.scale[1] / 2;
    const footY = legs.localPos[1] - legs.scale[1] / 2;
    const shoulderY = chest.localPos[1] + chest.scale[1] / 2 - 0.04;
    const neckY = helmet.localPos[1] - helmet.scale[1] / 2;
    const shoulderX = chest.scale[0] / 2 + 0.04;
    if (ctx.visuals) {
      const bone = (a: [number, number, number], b: [number, number, number], r = 0.04) => f.pipe(a, b, r, m.steel);
      bone([0, hipY, -0.12], [0, neckY, -0.12], 0.06); // 척추 (등 쪽)
      bone([-shoulderX, shoulderY, -0.12], [shoulderX, shoulderY, -0.12], 0.045); // 어깨
      bone([-0.2, hipY, -0.12], [0.2, hipY, -0.12], 0.045); // 골반
      for (const side of [-1, 1]) {
        bone([side * 0.2, hipY, -0.12], [side * 0.22, footY + 0.05, -0.16], 0.03); // 다리 거치 레일
        f.box([0.16, 0.04, 0.3], [side * legs.scale[0] * 0.26, footY - 0.02, 0.02], m.darkSteel); // 발 고정판
        bone([side * shoulderX, shoulderY, -0.12], [side * (shoulderX + 0.1), shoulderY - 0.45, -0.1], 0.03); // 팔 거치
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(helmet.scale[0] * 0.55, 0.025, 6, 18), m.steel);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, neckY, 0);
      f.group.add(ring);
      // 천장 체인 (어깨 → 천장)
      for (const side of [-1, 1]) {
        const topY = H - top - 0.1;
        const links = 22;
        for (let i = 0; i < links; i++) {
          const y0 = shoulderY + ((topY - shoulderY) * i) / links;
          const link = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 4, 8), m.darkSteel);
          link.scale.set(1, 2.2, 1);
          link.position.set(side * shoulderX, y0 + 0.13, -0.12);
          link.rotation.y = i % 2 === 0 ? 0 : Math.PI / 2;
          f.group.add(link);
        }
      }
    }

    // ── 유압 정비 암 4개 (발판 모서리 장식, 천천히 숨 쉰다) ──
    const corners: Array<[number, number]> = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    corners.forEach(([sx, sz], i) => {
      const bx = sx * (ps / 2 - 0.35);
      const bz = sz * (ps / 2 - 0.35);
      f.box([0.36, 1.1, 0.36], [bx, 0.55 - top + top, bz], m.stripe);
      f.collider([0.36, 1.1, 0.36], [bx, 0.55, bz], 'world');
      if (!ctx.visuals) return;
      const arm = new THREE.Group();
      arm.position.set(bx, 1.1, bz);
      f.group.add(arm);
      const elbow = new THREE.Vector3(-sx * 0.45, 0.9, -sz * 0.45);
      const tip = new THREE.Vector3(-sx * 0.95, 0.35 + (i % 2) * 0.5, -sz * 0.95);
      strut(ctx, { x: 0, y: 0, z: 0 }, elbow, 0.08, m.steel, arm);
      strut(ctx, elbow, tip, 0.06, m.steel, arm);
      strut(ctx, { x: 0, y: 0.2, z: 0 }, elbow.clone().multiplyScalar(0.7), 0.035, m.copper, arm);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.2, 10), m.darkSteel);
      head.position.copy(tip);
      arm.add(head);
      this.arms.push(arm);
    });

    // ── 다관절 공압 정비 암 (전동 렌치 헤드) — 측면 기둥 꼭대기에 매달림 ──
    const [abx, aby, abz] = this.cfg.wrenchArmBase;
    f.box([0.22, aby + top, 0.22], [abx + 0.18, (aby - top) / 2, abz], m.darkSteel, f.group, 'WrenchArmColumn');
    f.collider([0.22, aby + top, 0.22], [abx + 0.18, (aby - top) / 2, abz], 'world');
    f.box([0.4, 0.14, 0.3], [abx + 0.1, aby + 0.06, abz], m.stripe);
    this.wrenchYaw.position.set(abx, aby, abz);
    this.wrenchYaw.name = 'PneumaticWrenchArm';
    f.group.add(this.wrenchYaw);
    this.wrenchYaw.add(this.wrenchShoulder);
    const L1 = this.cfg.wrenchUpperArmMeters;
    const L2 = this.cfg.wrenchForearmMeters;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(L1, 0.09, 0.09), m.steel);
    upper.position.x = L1 / 2;
    this.wrenchShoulder.add(upper);
    const shoulderHub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 14), m.stripe);
    shoulderHub.rotation.x = Math.PI / 2;
    this.wrenchShoulder.add(shoulderHub);
    const piston = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, L1 * 0.7, 8), m.copper);
    piston.rotation.z = Math.PI / 2;
    piston.position.set(L1 * 0.45, 0.07, 0);
    this.wrenchShoulder.add(piston);
    this.wrenchElbow.position.x = L1;
    this.wrenchShoulder.add(this.wrenchElbow);
    const elbowHub = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.12, 14), m.stripe);
    elbowHub.rotation.x = Math.PI / 2;
    this.wrenchElbow.add(elbowHub);
    const fore = new THREE.Mesh(new THREE.BoxGeometry(L2, 0.07, 0.07), m.steel);
    fore.position.x = L2 / 2;
    this.wrenchElbow.add(fore);
    const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, L2 * 0.9, 6), m.rubber);
    hose.rotation.z = Math.PI / 2;
    hose.position.set(L2 * 0.5, -0.06, 0.03);
    this.wrenchElbow.add(hose);
    this.wrenchHead.position.x = L2;
    this.wrenchElbow.add(this.wrenchHead);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 14), m.darkSteel);
    motor.rotation.z = Math.PI / 2;
    motor.position.x = -0.05;
    this.wrenchHead.add(motor);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.08, 6), m.copper);
    socket.rotation.z = Math.PI / 2;
    socket.position.x = 0.03;
    socket.name = 'WrenchSocket';
    this.wrenchHead.add(socket);
    for (let k = 0; k < 3; k++) {
      const flute = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.012), m.stripe);
      flute.rotation.x = (k / 3) * Math.PI;
      flute.position.x = -0.05;
      this.wrenchHead.add(flute);
    }
    this.wrenchRest = new THREE.Vector3(abx - 0.35, aby - 1.15, abz + 0.45);
    this.solveWrench(this.wrenchRest);
    this.sparksOrange = ctx.visuals ? new ParticleEmitter(220, { color: '#FFE2A8', endColor: WELD_ORANGE, sizeMeters: 0.03, additive: true, gravity: -7, drag: 1.6, opacity: 1 }) : null;
    this.sparksCyan = ctx.visuals ? new ParticleEmitter(160, { color: '#E8FDFF', endColor: PALETTE.cyan, sizeMeters: 0.024, additive: true, gravity: -6, drag: 2, opacity: 1 }) : null;
    if (this.sparksOrange) f.group.add(this.sparksOrange.points);
    if (this.sparksCyan) f.group.add(this.sparksCyan.points);

    // ── 상단 5구 물리 상태 LED 패널 + 표시판 + 비콘 ──
    const ledY = Math.max(...this.cfg.partSlots.map((s) => s.localPos[1] + s.scale[1] / 2)) + 0.95;
    const headerZ = 0.6;
    f.box([3.4, 0.32, 0.26], [0, ledY, headerZ], m.darkSteel, f.group, 'DockStatusHeader');
    if (ctx.visuals) {
      f.pipe([-1.6, ledY, headerZ], [-1.6, H - top, headerZ], 0.04, m.darkSteel);
      f.pipe([1.6, ledY, headerZ], [1.6, H - top, headerZ], 0.04, m.darkSteel);
    }
    ALL_EXOSUIT_PARTS.forEach((partId, i) => {
      const x = -1.36 + i * 0.68;
      const mat = m.lockedLed.clone();
      this.ledMaterials.set(partId, mat);
      f.box([0.2, 0.2, 0.08], [x, ledY, headerZ + 0.15], mat, f.group, `DockLed_${partId}`);
      signPanel(ctx, [{ text: this.partName(partId), color: '#F0F8FF', size: 0.5 }], 0.64, 0.14, [x, ledY - 0.28, headerZ + 0.135], 0, { emissive: 0.6, parent: f.group });
    });
    signPanel(ctx, [{ text: 'EXOSUIT ASSEMBLY DOCK', color: PALETTE.cyan, size: 0.42 }, { text: '엑소슈트 조립 도크 · 파츠 5종', color: '#F0F8FF', size: 0.3 }], 2.6, 0.5, [0, ledY + 0.5, headerZ + 0.135], 0, { border: PALETTE.cyan, emissive: 0.7, parent: f.group });
    // 비콘: 헤더 위 회전 경고등 (미완료 #FF4D1A → 완료 #00E5FF)
    this.beaconMaterial = new THREE.MeshStandardMaterial({ color: PALETTE.locked, emissive: PALETTE.locked, emissiveIntensity: 2, roughness: 0.3, toneMapped: false });
    this.beaconPivot.position.set(1.95, ledY + 0.05, headerZ);
    f.group.add(this.beaconPivot);
    f.box([0.2, 0.08, 0.2], [1.95, ledY - 0.1, headerZ], m.darkSteel);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.18, 14), this.beaconMaterial);
    dome.name = 'DockBeacon';
    this.beaconPivot.add(dome);
    const reflector = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.12), m.steel);
    reflector.position.x = 0.04;
    this.beaconPivot.add(reflector);
    this.beaconLight = ctx.visuals ? new THREE.PointLight(PALETTE.locked, 2.2, 7, 1.6) : null;
    if (this.beaconLight) {
      this.beaconLight.position.set(0.25, 0, 0);
      this.beaconPivot.add(this.beaconLight);
    }

    // ── 홀로그램 슬롯 + 시선 전용 콜라이더 ──
    const [o0, o1] = this.cfg.hologramOpacityRange;
    this.holoMaterial = new THREE.MeshBasicMaterial({ color: PALETTE.cyan, wireframe: true, transparent: true, opacity: o0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.holoEdgeMaterial = new THREE.LineBasicMaterial({ color: PALETTE.cyan, transparent: true, opacity: o1, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    for (const sc of this.cfg.partSlots) {
      const holo = new THREE.Group();
      holo.name = `DockHologram_${sc.partId}`;
      holo.position.set(sc.localPos[0], sc.localPos[1], sc.localPos[2]);
      const silhouette = buildRestoredPartModel(sc.partId, sc.scale);
      silhouette.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) mesh.material = this.holoMaterial;
      });
      holo.add(silhouette.root);
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(sc.scale[0], sc.scale[1], sc.scale[2])), this.holoEdgeMaterial);
      holo.add(outline);
      holo.visible = false;
      f.group.add(holo);
      const world = f.toWorld(sc.localPos);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.yaw);
      const collider = ctx.world.createCollider(
        ctx.rapier.ColliderDesc.cuboid(sc.scale[0] / 2, sc.scale[1] / 2, sc.scale[2] / 2)
          .setTranslation(world.x, world.y, world.z)
          .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
          .setCollisionGroups(GROUPS_SIGHT_ONLY)
          .setSolverGroups(GROUPS_SIGHT_ONLY),
      );
      collider.setEnabled(false);
      ctx.colliders.push(collider);
      const dockSlot: DockSlot = {
        config: sc,
        hologram: holo,
        collider,
        receiver: {
          receiverId: `ExosuitDockSlot_${sc.partId}`,
          canReceive: (item) => this.canMount(dockSlot, item),
          receivePrompt: () => `[E] 파츠 도크 장착: ${this.partName(sc.partId)}`,
          receive: (item) => this.beginMount(dockSlot, item),
        },
        focus: {
          diegeticPromptText: '',
          canInteract: false,
          onFocusEnter: () => undefined,
          onFocusExit: () => undefined,
          interact: () => undefined,
        },
        mounted: null,
      };
      const name = this.partName(sc.partId);
      Object.defineProperty(dockSlot.focus, 'diegeticPromptText', {
        get: () => (dockSlot.mounted ? `도크 슬롯 ${name} — 장착 완료` : `도크 슬롯 ${name} — 복원·통전한 파츠를 들고 오세요`),
      });
      this.slots.set(sc.partId, dockSlot);
      ctx.registerInteractable(collider, dockSlot.focus, dockSlot.receiver, `ExosuitDockSlot_${sc.partId}`);
    }

    // 발판 자체는 안내만 (장착은 홀로그램 슬롯을 보고)
    const dockHighlight = new FocusHighlighter([f.group.getObjectByName('ExosuitDockPlatform') as THREE.Mesh], hc.humanRig.interaction.focusEmissiveBoost);
    const platformFocus: IInteractable = {
      get diegeticPromptText() {
        return '엑소슈트 조립 도크 — 복원 파츠를 들고 청록 홀로그램 슬롯을 바라보세요';
      },
      canInteract: false,
      onFocusEnter: () => dockHighlight.set(true),
      onFocusExit: () => dockHighlight.set(false),
      interact: () => undefined,
    };
    ctx.registerInteractable(this.platformCollider, platformFocus, undefined, 'ExosuitDockPlatform');

    // ── 엑소슈트 기동 레버 (ExosuitIgnitionLever) + 잠금 커버 — 도크 우측 기둥 ──
    const [lx, , lz] = ed.leverOffset;
    const leverLocal = f.toStationLocal([ed.position[0] + lx, 0, ed.position[2] + lz]);
    const ly = -top;
    const standH = 1.0;
    const stand = box(ctx, [0.5, standH, 0.4], f.toHangarLocal([leverLocal[0], ly + standH / 2, leverLocal[2]]), { material: m.darkSteel, collider: 'fixture', name: 'ExosuitIgnitionLeverStand', rotY: f.yaw });
    this.leverCollider = stand.collider;
    this.leverPivot.position.set(leverLocal[0], ly + standH + 0.02, leverLocal[2]);
    this.leverPivot.name = 'ExosuitIgnitionLever';
    f.group.add(this.leverPivot);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.45, 10), m.stripe);
    handle.position.y = 0.225;
    this.leverPivot.add(handle);
    this.leverKnob = m.lockedLed.clone();
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), this.leverKnob);
    knob.position.y = 0.48;
    knob.name = 'IgnitionLeverKnob';
    this.leverPivot.add(knob);
    this.leverPivot.rotation.x = 0.5;
    // 잠금 커버: 레버를 덮는 해저드 철판 (위쪽 경첩, 5/5 완료 때 위로 젖혀 열린다)
    this.coverPivot.position.set(leverLocal[0], ly + standH + 0.62, leverLocal[2] + 0.24);
    this.coverPivot.name = 'IgnitionLockCover';
    f.group.add(this.coverPivot);
    const coverPlate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.03), m.hazard);
    coverPlate.position.set(0, -0.31, 0);
    this.coverPivot.add(coverPlate);
    const coverSide = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.62, 0.46), m.darkSteel);
    for (const sx of [-1, 1]) {
      const side = coverSide.clone();
      side.position.set(sx * 0.24, -0.31, -0.22);
      this.coverPivot.add(side);
    }
    const lockLed = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.02), m.lockedLed);
    lockLed.position.set(0, -0.5, 0.02);
    lockLed.name = 'CoverLockLed';
    this.coverPivot.add(lockLed);
    this.leverHighlight = new FocusHighlighter([stand.mesh, handle], hc.humanRig.interaction.focusEmissiveBoost);
    const dock = this;
    this.lever = {
      get diegeticPromptText() {
        const n = dock.mountedCount();
        return dock.ignitionUnlocked ? '[E] 엑소슈트 기동 레버 — 최초 탑승' : `엑소슈트 기동 레버 — 잠금 커버 닫힘 (장착 ${n}/${dock.cfg.totalRequiredParts})`;
      },
      get canInteract() {
        return true;
      },
      onFocusEnter: () => this.leverHighlight.set(true),
      onFocusExit: () => this.leverHighlight.set(false),
      interact: () => this.pullLever(),
    };
    if (this.leverCollider) ctx.registerInteractable(this.leverCollider, this.lever, undefined, 'ExosuitIgnitionLever');

    this.refreshLeds();
    deps.bus.subscribe('PartLifecycleChanged', () => this.refreshLeds());
    deps.bus.subscribe('CarrySlotChanged', (e) => {
      this.heldPartId = e.partId ?? null;
      this.heldPartState = e.partState ?? null;
    });
  }

  // ───────────── 조회 ─────────────

  mountedCount(): number {
    return ALL_EXOSUIT_PARTS.filter((p) => this.d.parts.stateOf(p) === PartLifecycleState.MountedOnDock).length;
  }

  ledState(partId: ExosuitPartId): 'locked' | 'mounted' {
    return this.d.parts.stateOf(partId) === PartLifecycleState.MountedOnDock ? 'mounted' : 'locked';
  }

  ledColorHex(partId: ExosuitPartId): string {
    return `#${this.ledMaterials.get(partId)!.color.getHexString().toUpperCase()}`;
  }

  get beaconHex(): string {
    return `#${this.beaconMaterial.color.getHexString().toUpperCase()}`;
  }

  get isComplete(): boolean {
    return this.completeFired;
  }

  /** 잠금 커버가 다 열려 레버를 당길 수 있는가. */
  get ignitionUnlocked(): boolean {
    return this.completeFired && this.coverT >= 1;
  }

  /** 잠금 커버 열림 정도 (0 닫힘 ~ 1 열림). */
  get coverOpen(): number {
    return this.coverT;
  }

  get busy(): boolean {
    return this.job !== null;
  }

  get mountPhase(): 'idle' | 'snap' | 'swing' | 'tighten' | 'retract' {
    const j = this.job;
    if (!j) return 'idle';
    const c = this.cfg;
    if (j.t < c.mountSnapDurationSec) return 'snap';
    if (j.t < c.mountSnapDurationSec + c.wrenchSwingDurationSec) return 'swing';
    if (j.t < c.mountSnapDurationSec + c.wrenchSwingDurationSec + c.wrenchTightenDurationSec) return 'tighten';
    return 'retract';
  }

  get boltOrder(): readonly ExosuitPartId[] {
    return this.boltLog;
  }

  hologramVisible(partId: ExosuitPartId): boolean {
    return this.slots.get(partId)!.hologram.visible;
  }

  hologramOpacity(): number {
    return this.holoMaterial.opacity;
  }

  mountedItem(partId: ExosuitPartId): CarryablePartItem | null {
    return this.slots.get(partId)?.mounted ?? null;
  }

  /** 슬롯 중심 월드 위치. */
  slotWorld(partId: ExosuitPartId, out = new THREE.Vector3()): THREE.Vector3 {
    return this.frame.toWorld(this.slots.get(partId)!.config.localPos, out);
  }

  /** 렌치 헤드 끝 월드 위치. */
  wrenchHeadWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.wrenchHead.updateWorldMatrix(true, false);
    return this.wrenchHead.getWorldPosition(out);
  }

  /** 기동 레버 손잡이 월드 위치. */
  leverWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.frame.group.updateWorldMatrix(true, false);
    return this.leverPivot.localToWorld(out.set(0, 0.2, 0));
  }

  /** 도크 중심(발판 윗면) 월드 위치. */
  centerWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.frame.toWorld([0, 0, 0], out);
  }

  get sparkCount(): number {
    return (this.sparksOrange?.aliveCount ?? 0) + (this.sparksCyan?.aliveCount ?? 0);
  }

  // ───────────── 장착 ─────────────

  private canMount(slot: DockSlot, item: ICarryableItem): { ok: boolean; reason: string } {
    const name = this.partName(slot.config.partId);
    if (item.payload.kind !== 'CarryablePart') return { ok: false, reason: '도크 슬롯에는 엑소슈트 파츠만 장착합니다' };
    if (slot.mounted) return { ok: false, reason: `${name} 슬롯은 이미 장착 완료` };
    if (item.payload.partState !== PartLifecycleState.PowerTested) return { ok: false, reason: '복원·전원 시험을 마친 파츠만 장착할 수 있습니다 (파츠 복원대 먼저)' };
    if (item.payload.partId !== slot.config.partId) return { ok: false, reason: `여기는 ${name} 슬롯 — ${this.partName(item.payload.partId)}은(는) 청록 홀로그램 자리로` };
    if (this.job) return { ok: false, reason: '정비 암 체결 중 — 잠시 기다리세요' };
    const player = this.d.hooks.playerPosition?.();
    if (player) {
      const c = this.centerWorld();
      const dist = Math.hypot(player.x - c.x, player.z - c.z);
      if (dist > this.cfg.interactionRadiusMeters) return { ok: false, reason: `도크 ${this.cfg.interactionRadiusMeters}m 안으로 다가가세요 (현재 ${dist.toFixed(1)}m)` };
    }
    if (!(item instanceof CarryablePartItem)) return { ok: false, reason: '장착할 수 없는 물체입니다' };
    return { ok: true, reason: '' };
  }

  private beginMount(slot: DockSlot, item: ICarryableItem): boolean {
    if (!this.canMount(slot, item).ok || !(item instanceof CarryablePartItem)) return false;
    item.holdInFixture();
    const model = item.restoredModelNode;
    this.job = {
      slot,
      item,
      fromPos: item.visual.position.clone(),
      fromQuat: item.visual.quaternion.clone(),
      fromScale: model ? model.scale.x : 1,
      t: 0,
      bolted: false,
      audioStarted: false,
    };
    slot.mounted = item;
    slot.hologram.visible = false;
    this.d.bus.publish('BunkerNotice', { text: `${this.partName(slot.config.partId)} — 도크 슬롯 안착, 정비 암 체결`, tone: 'info' });
    return true;
  }

  private updateJob(dt: number): void {
    const j = this.job;
    if (!j) return;
    const c = this.cfg;
    j.t += dt;
    const item = j.item;
    // 1) 슬롯 정위치 안착 (손 자세 → 슬롯, 손 축척 → 1배)
    const snapU = smooth01(phase01(j.t, 0, c.mountSnapDurationSec));
    const slotPos = this.frame.toWorld(j.slot.config.localPos).sub(this.d.ctx.origin).add(this.d.ctx.root.position);
    const parent = item.visual.parent;
    const target = slotPos.clone();
    if (parent) {
      parent.updateWorldMatrix(true, false);
      const world = this.frame.toWorld(j.slot.config.localPos);
      target.copy(world).applyMatrix4(parent.matrixWorld.clone().invert());
    }
    const slotQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.frame.yaw);
    item.visual.position.copy(j.fromPos).lerp(target, snapU);
    item.visual.quaternion.copy(j.fromQuat).slerp(slotQuat, snapU);
    const model = item.restoredModelNode;
    if (model) model.scale.setScalar(j.fromScale + (1 - j.fromScale) * snapU);
    // 2) 정비 암 스윙 → 3) 렌치 회전 → 볼트 체결 → 되돌아가기
    const t1 = c.mountSnapDurationSec;
    const t2 = t1 + c.wrenchSwingDurationSec;
    const t3 = t2 + c.wrenchTightenDurationSec;
    const t4 = t3 + c.wrenchRetractDurationSec;
    const bolt = dockBoltPoint(j.slot.config);
    const boltApproach = new THREE.Vector3(bolt[0] + 0.07, bolt[1], bolt[2]);
    if (j.t < t1) this.wrenchTarget.copy(this.wrenchRest);
    else if (j.t < t2) this.wrenchTarget.copy(this.wrenchRest).lerp(boltApproach, smooth01(phase01(j.t, t1, t2)));
    else if (j.t < t3) this.wrenchTarget.copy(boltApproach);
    else this.wrenchTarget.copy(boltApproach).lerp(this.wrenchRest, smooth01(phase01(j.t, t3, t4)));
    this.solveWrench(this.wrenchTarget);
    if (j.t >= t2 && j.t < t3) {
      if (!j.audioStarted) {
        j.audioStarted = true;
        this.d.hooks.audio?.()?.playPneumaticWrenchMount(c.wrenchTightenDurationSec);
      }
      this.wrenchHead.rotation.x += c.wrenchSpinRevPerSec * Math.PI * 2 * dt;
      // 조이는 동안 작은 불티
      if (this.sparksOrange && Math.random() < 0.6) this.sparksOrange.emit(2, boltApproach, (out) => out.set(Math.random() * 1.2, Math.random() * 1.4, (Math.random() - 0.5) * 1.2), [0.08, 0.2], 0.02);
    }
    if (!j.bolted && j.t >= t3) {
      j.bolted = true;
      this.onBolted(j, boltApproach);
    }
    if (j.t >= t4) {
      this.job = null;
      this.solveWrench(this.wrenchRest);
    }
  }

  private onBolted(j: MountJob, at: THREE.Vector3): void {
    const partId = j.slot.config.partId;
    const count = this.sparkBurst(at);
    void count;
    if (!this.d.parts.transition(partId, PartLifecycleState.MountedOnDock)) return;
    this.boltLog.push(partId);
    j.item.refreshLook();
    const mounted = this.mountedCount();
    this.d.bus.publish('DockPartMounted', { partId, mountedCount: mounted, totalRequired: this.cfg.totalRequiredParts });
    this.d.bus.publish('BunkerNotice', { text: `${this.partName(partId)} 체결 완료 — 도크 ${mounted}/${this.cfg.totalRequiredParts}`, tone: 'info' });
    if (mounted >= this.cfg.totalRequiredParts && this.completeT < 0) this.completeT = 0;
  }

  private sparkBurst(at: THREE.Vector3): number {
    const n = this.cfg.sparkBurstCount;
    const half = Math.ceil(n / 2);
    this.sparksOrange?.emit(half, at, (out) => out.set((Math.random() - 0.2) * 3, Math.random() * 3, (Math.random() - 0.5) * 3), [0.25, 0.6], 0.03);
    this.sparksCyan?.emit(n - half, at, (out) => out.set((Math.random() - 0.2) * 2.4, Math.random() * 2.6, (Math.random() - 0.5) * 2.4), [0.2, 0.45], 0.03);
    return n;
  }

  private pullLever(): void {
    this.leverPull = 1;
    const n = this.mountedCount();
    if (!this.ignitionUnlocked) {
      this.d.deny();
      this.d.hooks.audio?.()?.playDeny();
      this.d.bus.publish('BunkerNotice', { text: `기동 불가 — 잠금 커버 닫힘 (엑소슈트 파츠 ${n}/${this.cfg.totalRequiredParts} 장착)`, tone: 'warn' });
      return;
    }
    this.d.bus.publish('ExosuitIgnitionRequested', { mountedCount: n });
    this.d.bus.publish('BunkerNotice', { text: '엑소슈트 기동 레버 작동 — 최초 탑승 시퀀스 개시', tone: 'info' });
  }

  // ───────────── 틱 ─────────────

  update(dt: number, timeSec: number): void {

    // 정비 암 장식: 천천히 숨 쉬듯
    this.arms.forEach((arm, i) => {
      arm.rotation.y = Math.sin(timeSec * 0.4 + i * 1.7) * 0.12;
    });
    // 홀로그램: 손에 든 PowerTested 파츠의 슬롯만 맥동
    const [o0, o1] = this.cfg.hologramOpacityRange;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * Math.PI * 2 * this.cfg.hologramPulseHz);
    this.holoMaterial.opacity = o0 + (o1 - o0) * pulse;
    this.holoEdgeMaterial.opacity = Math.min(1, this.holoMaterial.opacity * 1.6);
    for (const [partId, slot] of this.slots) {
      const show = !slot.mounted && this.heldPartId === partId && this.heldPartState === PartLifecycleState.PowerTested;
      slot.hologram.visible = show;
      // 시선 콜라이더도 들고 있는 파츠의 슬롯만 켠다 (가슴 슬롯이 등 뒤 산소통 슬롯을 가리지 않게)
      if (slot.collider.isEnabled() !== show) slot.collider.setEnabled(show);
      if (show) slot.hologram.scale.setScalar(1 + 0.015 * pulse);
    }
    this.updateJob(dt);
    // 5/5 완료 연출: 차임 지연 뒤 비콘 청록 + 커버 개방
    if (this.completeT >= 0) {
      this.completeT += dt;
      if (!this.completeFired && this.completeT >= this.cfg.completeChimeDelaySec) {
        this.completeFired = true;
        this.d.hooks.audio?.()?.playDockComplete();
        this.beaconMaterial.color.set(PALETTE.cyan);
        this.beaconMaterial.emissive.set(PALETTE.cyan);
        this.beaconLight?.color.set(PALETTE.cyan);
        this.leverKnob.color.set(PALETTE.cyan);
        this.leverKnob.emissive.set(PALETTE.cyan);
        this.d.bus.publish('ExosuitDockCompleted', { mountedCount: this.mountedCount() });
        this.d.bus.publish('BunkerNotice', { text: '엑소슈트 파츠 5/5 장착 — 기동 레버 잠금 해제', tone: 'info' });
      }
      if (this.completeFired) this.coverT = Math.min(1, this.coverT + dt / this.cfg.ignitionCoverOpenDurationSec);
    }
    this.coverPivot.rotation.x = -smooth01(this.coverT) * THREE.MathUtils.degToRad(105);
    this.beaconPivot.rotation.y = timeSec * (this.completeFired ? 2.2 : 4.5);
    this.beaconMaterial.emissiveIntensity = 1.6 + 0.6 * Math.sin(timeSec * 6);
    this.leverPull = Math.max(0, this.leverPull - dt * 2.5);
    this.leverPivot.rotation.x = 0.5 - this.leverPull * 0.9;
    for (const mat of this.ledMaterials.values()) mat.emissiveIntensity = 1.4 + 0.5 * Math.sin(timeSec * 2.4);
    this.sparksOrange?.update(dt);
    this.sparksCyan?.update(dt);
  }

  // ───────────── 도우미 ─────────────

  private refreshLeds(): void {
    for (const [partId, mat] of this.ledMaterials) {
      const mounted = this.d.parts.stateOf(partId) === PartLifecycleState.MountedOnDock;
      mat.color.set(mounted ? PALETTE.cyan : PALETTE.locked);
      mat.emissive.set(mounted ? PALETTE.cyan : PALETTE.locked);
    }
  }

  /** 2관절 IK: 어깨에서 엑소슈트 로컬 목표점까지 정비 암을 편다 (팔꿈치는 위로 꺾인다). */
  private solveWrench(targetLocal: THREE.Vector3): void {
    const base = this.wrenchYaw.position;
    const dx = targetLocal.x - base.x;
    const dy = targetLocal.y - base.y;
    const dz = targetLocal.z - base.z;
    const h = Math.hypot(dx, dz);
    this.wrenchYaw.rotation.y = Math.atan2(-dz, dx);
    const ik = solveTwoBoneIk(this.cfg.wrenchUpperArmMeters, this.cfg.wrenchForearmMeters, Math.hypot(h, dy));
    const aim = Math.atan2(dy, h);
    this.wrenchShoulder.rotation.z = aim + ik.shoulderOffset;
    this.wrenchElbow.rotation.z = -ik.elbowBend;
    this.wrenchHead.rotation.z = -(aim + ik.shoulderOffset - ik.elbowBend) + aim;
  }

  private partName(partId: ExosuitPartId): string {
    return this.d.partsConfig.parts.find((p) => p.partId === partId)?.displayName ?? partId;
  }
}
````

## src/Bunker/Restoration/PartRestorationBench.ts (신규)

````typescript
/**
 * Step 7 파츠 복원대 — 10초 수동 박리 의식 (PartRestorationBench).
 * 좌측 정밀 복원 구역(x_local = −8.5m) 작업대: 상부 작업등(#F0F8FF), 중앙 회전 턴테이블, 좌우 유압 바이스 집게 2개,
 * 우측 거치대의 고압 열선 박리 노즐, 좌측 전원 집게(적색·청록 점퍼 클램프) 2개와 물리 토글 스위치.
 *
 * 상태 머신 (BenchState):
 *  EMPTY ──[E] 석화 파츠 고정──▶ CLAMPED: 파츠가 턴테이블 중앙에 놓이고 바이스 턱이 viseClampDurationSec 동안 안쪽으로 물린다 '철컥'.
 *          GameState → PART_RESTORATION_VIEW, PartLifecycle → ClampedOnBench,
 *          카메라가 cameraFocusOffset 자리로 cameraFocusDurationSec 동안 부드럽게 이동 (포인터 잠금 해제 = 상태 정책 cursorLocked false)
 *  STRIPPING: 좌클릭 드래그 → 화면 좌표 Raycaster → 노즐이 3D 히트 지점으로 따라가며 끝에서 #FF4D1A 플라즈마 분사,
 *          노즐 반경 안 + 카메라를 향한 청크의 heatAccumulated 증가(붉게 달아오름) → stripHeatDwellSec 도달 시 '파사삭!' 분리,
 *          Rapier 동적 강체 + 바깥 임펄스 → 트레이에 튀어 구르다 chunkLifetimeSec 뒤 페이드 아웃.
 *          A·D(또는 우클릭 드래그)로 턴테이블+바이스 회전 → 뒷면도 정면으로.
 *          제거율 ≥ autoFinishStrippedRatio(0.90) → 남은 청크 일괄 파열, PartLifecycle → Stripped
 *  POWER_TEST: 전원 집게·토글 스위치 청록 하이라이트. ① 집게 클릭 → 케이블 포물선 비행 clampSnapDurationSec, 황동 단자에 '철컥!' + 스파크
 *          ② 스위치 클릭 → 레버가 튕겨 오르고 파츠 가동 애니메이션 + 청록 LED 점등 spinUpDurationSec → PartLifecycle → PowerTested
 *          (순서가 틀린 클릭은 거부: 집게 전에 스위치)
 *  COMPLETE_AND_PICKUP: 점퍼 집게·바이스가 자동으로 풀리고 빛나는 복원 파츠가 1인칭 양손(CarrySlotController)에 들린다.
 *          카메라가 1.8m 눈 위치로 되돌아온 뒤 GameState → BUNKER_FPS (포인터 잠금 복귀는 상태 정책 훅이 처리)
 * [E] 한 번이나 목록 버튼으로 끝나는 경로는 없다: 껍질은 청크마다 열선 체류로만 떨어지고, 통전은 집게 → 스위치 두 번의 물리 클릭이다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { RestorationBenchChangedEvent, RestorationBenchState } from '../../Core/Events/GameEvents.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import {
  accumulateStripHeat,
  evaluateChunkImpulse,
  evaluateStrippedRatio,
  parabolicArcPoint,
  shouldAutoFinishStripping,
} from '../../Core/Formulas/RestorationFormulas.ts';
import { GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { findDockSlot } from '../../Data/Configs/PartRestorationConfig.ts';
import type { PartRestorationConfig } from '../../Data/Configs/PartRestorationConfig.ts';
import { PartLifecycleState } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { RestorationAndDockAudio } from '../../Audio/RestorationAndDockAudio.ts';
import { CarryablePartItem } from '../Carry/CarryItems.ts';
import type { CarrySlotController } from '../Carry/CarrySlotController.ts';
import { FocusHighlighter, PALETTE } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';
import { DiegeticReadout, StationFrame, smooth01 } from '../Processing/StationKit.ts';
import { ParticleEmitter } from '../Processing/WorkshopFx.ts';
import { buildCrustChunks, buildRestoredPartModel } from './ProceduralExosuitPartFactory.ts';
import type { RestoredPartModel } from './ProceduralExosuitPartFactory.ts';
import type { VolcanicCrustChunk } from './VolcanicCrustChunk.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const COLD_WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;

export type BenchState = RestorationBenchState;
export type PowerStep = RestorationBenchChangedEvent['powerStep'];

/** 시점 덮어쓰기 (main.ts 카메라 감독이 콘솔 전환과 같은 방식으로 읽는다). */
export interface BenchCameraOverride {
  active: boolean;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  fovDeg: number;
}

/** 외부 연결 (main.ts·검증기 createSim이 넘긴다). */
export interface RestorationHooks {
  readonly gsm?: GameStateManager;
  /** 메인 카메라 (마우스 레이캐스트). */
  readonly camera?: () => THREE.Camera | null;
  /** 1.8m 인간 눈 앵커 (포커스 시작·복귀 자세). */
  readonly humanEye?: () => THREE.Object3D | null;
  readonly carry?: () => CarrySlotController | null;
  readonly audio?: () => RestorationAndDockAudio | null;
}

export interface PartRestorationBenchDeps {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly config: PartRestorationConfig;
  readonly hooks: RestorationHooks;
  readonly deny: () => void;
}

interface JumperClamp {
  readonly group: THREE.Group;
  readonly grip: THREE.MeshStandardMaterial;
  readonly rest: THREE.Vector3;
  readonly socket: THREE.Vector3;
  readonly cable: THREE.Mesh | null;
  readonly cableMaterial: THREE.MeshStandardMaterial;
  /** 무는 대상 (본체 단자 앵커). */
  terminal: THREE.Object3D | null;
}

interface ActiveWork {
  readonly item: CarryablePartItem;
  readonly partId: ExosuitPartId;
  readonly model: RestoredPartModel;
  readonly chunks: VolcanicCrustChunk[];
  readonly benchScale: number;
  readonly gripHalfGap: number;
}

export class PartRestorationBench {
  readonly frame: StationFrame;
  readonly receiver: ICarryReceiver;
  readonly focusTarget: IInteractable;
  readonly cameraOverride: BenchCameraOverride = { active: false, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fovDeg: 70 };
  readonly spot: THREE.SpotLight | null;
  readonly readout: DiegeticReadout;
  readonly bodyCollider: RAPIER.Collider;

  private readonly d: PartRestorationBenchDeps;
  private readonly cfg: PartRestorationConfig;
  private readonly top: number;
  private readonly turntable = new THREE.Group();
  private readonly turntableMesh: THREE.Mesh;
  private readonly partHolder = new THREE.Group();
  private readonly jaws: THREE.Group[] = [];
  private readonly jawMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly nozzle = new THREE.Group();
  private readonly nozzleRest = new THREE.Vector3();
  private readonly nozzleRestQuat = new THREE.Quaternion();
  private readonly nozzleHose: THREE.Mesh | null;
  private readonly hoseMaterial: THREE.MeshStandardMaterial;
  private readonly nozzleLight: THREE.PointLight | null;
  private readonly plasma: ParticleEmitter | null;
  private readonly sparks: ParticleEmitter | null;
  private readonly clamps: JumperClamp[] = [];
  private readonly clampPick: THREE.Object3D[] = [];
  private readonly switchPivot = new THREE.Group();
  private readonly switchPick: THREE.Object3D[] = [];
  private readonly switchMaterial: THREE.MeshStandardMaterial;
  private readonly highlight: FocusHighlighter;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly rand: () => number;

  private stateValue: BenchState = 'EMPTY';
  private powerStepValue: PowerStep = 'none';
  private work: ActiveWork | null = null;
  private stateT = 0;
  private powerT = 0;
  private clampT = -1;
  private switchT = -1;
  private turntableAngle = 0;
  private rotateAxis = 0;
  private leftHeld = false;
  private rightHeld = false;
  private nozzleActiveValue = false;
  private nozzleHeating = 0;
  private lastHit = new THREE.Vector3();
  private hasHit = false;
  private removed = 0;
  private autoQueue: VolcanicCrustChunk[] = [];
  private autoTimer = 0;
  private autoFinished = false;
  private camFrom = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 70 };
  private camTo = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 70 };
  private camT = 1;
  private camDuration = 1;
  private returning = false;
  private pickedUp = false;
  private viseGap: number;
  private viseFrom = 0;
  private viseTo = 0;
  private viseT = 1;
  private viseDuration = 1;
  private viseClackPending = false;
  private readonly detachedLog: Array<{ chunk: VolcanicCrustChunk; cause: 'heat' | 'autoFinish' }> = [];
  private lastPublishKey = '';
  /** 떨어져 나가 수명이 남은 청크들. */
  private chunksAll: VolcanicCrustChunk[] = [];
  private releaseStarted = false;

  constructor(deps: PartRestorationBenchDeps) {
    this.d = deps;
    this.cfg = deps.config;
    const ctx = deps.ctx;
    const hc = ctx.config;
    const wl = hc.layout.workshopLeft;
    const [bw, bh, bd] = wl.benchSizeMeters;
    const B = this.cfg.bench;
    const m = ctx.materials;
    this.top = bh;
    this.rand = mulberry(0x5a17);
    this.viseGap = B.viseOpenHalfGapMeters;
    this.frame = new StationFrame(ctx, new THREE.Vector3(wl.x, 0, wl.benchZ), THREE.MathUtils.degToRad(B.benchYawDeg), 'PartRestorationBench');
    const f = this.frame;
    const top = this.top;

    // ── 작업대 몸체 (물리: 사람을 막고 시선 질의에 잡힌다, 청크가 떨어지는 바닥) ──
    f.box([bw, bh, bd], [0, bh / 2, 0], m.darkSteel, f.group, 'PartRestorationBenchBody');
    this.bodyCollider = f.collider([bw, bh, bd], [0, bh / 2, 0], 'fixture');
    f.box([bw + 0.06, 0.04, bd + 0.06], [0, bh - 0.02, 0], m.steel);
    // 작업대 트레이 테두리 (튀어 구르는 껍질 청크를 붙잡는 턱)
    const tx = bw / 2 - 0.35;
    const tz = bd / 2 - 0.06;
    const lip = B.trayLipHeightMeters;
    for (const [size, at] of [
      [[tx * 2 + 0.03, lip, 0.03], [0, top + lip / 2, -tz]],
      [[tx * 2 + 0.03, lip, 0.03], [0, top + lip / 2, tz]],
      [[0.03, lip, tz * 2], [-tx, top + lip / 2, 0]],
      [[0.03, lip, tz * 2], [tx, top + lip / 2, 0]],
    ] as const) {
      f.box([size[0], size[1], size[2]], at, m.stripe);
      f.collider([size[0], size[1], size[2]], at, 'world');
    }
    f.box([tx * 2, 0.006, tz * 2], [0, top + 0.003, 0], m.grate, f.group, 'BenchTrayFloor');
    // 다리·하부 선반
    if (ctx.visuals) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box([0.08, 0.06, 0.08], [sx * (bw / 2 - 0.08), 0.03, sz * (bd / 2 - 0.08)], m.rubber);
      f.box([bw - 0.1, 0.03, 0.02], [0, bh * 0.55, bd / 2 + 0.005], m.hazard);
    }

    // ── 회전 턴테이블 (+ 바이스가 함께 돈다) ──
    const R = B.turntableRadiusMeters;
    const th = B.turntableHeightMeters;
    this.turntable.name = 'RestorationTurntable';
    this.turntable.position.set(0, top, 0);
    f.group.add(this.turntable);
    this.turntableMesh = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 1.04, th, 40), m.steel);
    this.turntableMesh.position.y = th / 2;
    this.turntableMesh.name = 'TurntableDisc';
    this.turntable.add(this.turntableMesh);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.96, 0.008, 6, 48), m.cyanLed);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = th + 0.002;
    this.turntable.add(ring);
    for (let k = 0; k < 12; k++) {
      const notch = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.04), m.stripe);
      const a = (k / 12) * Math.PI * 2;
      notch.position.set(Math.cos(a) * R * 0.85, th + 0.003, Math.sin(a) * R * 0.85);
      notch.rotation.y = -a;
      this.turntable.add(notch);
    }
    // 턴테이블 고정 원통 콜라이더 (원통이라 회전과 무관)
    {
      const Rap = ctx.rapier;
      const c = f.toWorld([0, top + th / 2, 0]);
      const col = ctx.world.createCollider(Rap.ColliderDesc.cylinder(th / 2, R).setTranslation(c.x, c.y, c.z).setCollisionGroups(GROUPS_WORLD).setSolverGroups(GROUPS_WORLD));
      ctx.colliders.push(col);
    }
    // 바이스 레일 + 좌우 유압 턱
    const rail = new THREE.Mesh(new THREE.BoxGeometry((B.viseOpenHalfGapMeters + 0.08) * 2, 0.03, 0.1), m.darkSteel);
    rail.position.y = th + 0.015;
    this.turntable.add(rail);
    for (const side of [-1, 1]) {
      const jaw = new THREE.Group();
      jaw.name = side < 0 ? 'ViseJawLeft' : 'ViseJawRight';
      const jawMat = m.stripe.clone();
      this.jawMaterials.push(jawMat);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.2), jawMat);
      plate.position.set(side * 0.03, th + 0.11, 0);
      jaw.add(plate);
      const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.16, 0.18), m.darkSteel);
      teeth.position.set(-side * 0.003, th + 0.11, 0);
      jaw.add(teeth);
      // 유압 실린더 (턱 바깥)
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 12), m.steel);
      cyl.rotation.z = Math.PI / 2;
      cyl.position.set(side * 0.13, th + 0.06, 0);
      jaw.add(cyl);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.12, 8), m.copper);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(side * 0.06, th + 0.06, 0);
      jaw.add(rod);
      jaw.position.x = side * this.viseGap;
      this.turntable.add(jaw);
      this.jaws.push(jaw);
    }
    this.partHolder.name = 'RestorationPartHolder';
    this.turntable.add(this.partHolder);

    // ── 우측 고압 열선 박리 노즐 + 거치대 ──
    const standAt: [number, number, number] = [0.54, top, -0.34];
    f.pipe([standAt[0], top, standAt[2]], [standAt[0], top + 0.36, standAt[2]], 0.02, m.steel);
    f.box([0.12, 0.03, 0.12], [standAt[0], top + 0.015, standAt[2]], m.darkSteel);
    f.box([0.08, 0.02, 0.06], [standAt[0], top + 0.36, standAt[2] + 0.03], m.darkSteel);
    this.nozzle.name = 'HeatStripNozzle';
    const ceramic = new THREE.MeshStandardMaterial({ color: '#D9D2C4', roughness: 0.6, metalness: 0.05 });
    const tipGlowMat = new THREE.MeshStandardMaterial({ color: '#2A0F08', emissive: HEAT, emissiveIntensity: 0, roughness: 0.4, toneMapped: false });
    // 노즐 로컬: 끝(tip) = 원점, 몸통은 +y 쪽으로
    const tipCone = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.04, 10).rotateX(Math.PI), ceramic);
    tipCone.position.y = 0.02;
    this.nozzle.add(tipCone);
    const tipGlow = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), tipGlowMat);
    this.nozzle.add(tipGlow);
    this.nozzle.userData.tipGlow = tipGlowMat;
    for (let k = 0; k < 4; k++) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.004, 6, 14), m.copper);
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 0.05 + k * 0.014;
      this.nozzle.add(coil);
    }
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.16, 12), m.steel);
    barrel.position.y = 0.12;
    this.nozzle.add(barrel);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.1, 12), m.rubber);
    grip.position.y = 0.24;
    this.nozzle.add(grip);
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 6, 12, Math.PI), m.stripe);
    guard.position.set(0, 0.2, 0.02);
    guard.rotation.y = Math.PI / 2;
    this.nozzle.add(guard);
    this.nozzleRest.set(standAt[0], top + 0.2, standAt[2] + 0.05);
    this.nozzleRestQuat.identity();
    this.nozzle.position.copy(this.nozzleRest);
    f.group.add(this.nozzle);
    this.hoseMaterial = m.rubber;
    this.nozzleHose = ctx.visuals ? new THREE.Mesh(new THREE.BufferGeometry(), this.hoseMaterial) : null;
    if (this.nozzleHose) {
      this.nozzleHose.name = 'NozzleHose';
      f.group.add(this.nozzleHose);
    }
    this.nozzleLight = ctx.visuals ? new THREE.PointLight(HEAT, 0, 0.9, 1.6) : null;
    if (this.nozzleLight) f.group.add(this.nozzleLight);
    this.plasma = ctx.visuals ? new ParticleEmitter(220, { color: '#FFC07A', endColor: HEAT, sizeMeters: 0.016, additive: true, gravity: 0.3, drag: 5, opacity: 0.95 }) : null;
    this.sparks = ctx.visuals ? new ParticleEmitter(160, { color: '#F2FDFF', endColor: CYAN, sizeMeters: 0.012, additive: true, gravity: -6, drag: 2.5, opacity: 1 }) : null;
    if (this.plasma) f.group.add(this.plasma.points);
    if (this.sparks) f.group.add(this.sparks.points);

    // ── 좌측 전원 집게 2개 (적색·청록 케이블) + 물리 토글 스위치 ──
    const clampSpecs: Array<{ color: string; rest: [number, number, number]; socket: [number, number, number] }> = [
      { color: '#C8281E', rest: [-0.52, top + 0.24, -0.38], socket: [-0.62, top + 0.02, -0.5] },
      { color: CYAN, rest: [-0.4, top + 0.24, -0.4], socket: [-0.5, top + 0.02, -0.5] },
    ];
    for (const spec of clampSpecs) {
      f.pipe([spec.rest[0], top, spec.rest[2]], [spec.rest[0], spec.rest[1] - 0.03, spec.rest[2]], 0.012, m.steel);
      const grip = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.5, metalness: 0.1, emissive: '#000000' });
      grip.userData.baseEmissive = '#000000';
      const group = new THREE.Group();
      group.name = 'JumperClamp';
      const handleA = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.075, 0.03), grip);
      handleA.position.set(-0.012, 0.04, 0);
      handleA.rotation.z = 0.18;
      const handleB = handleA.clone();
      handleB.position.x = 0.012;
      handleB.rotation.z = -0.18;
      const jawA = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.035, 0.026), m.copper);
      jawA.position.set(-0.007, -0.01, 0);
      const jawB = jawA.clone();
      jawB.position.x = 0.007;
      const spring = new THREE.Mesh(new THREE.TorusGeometry(0.01, 0.003, 6, 10), m.steel);
      spring.position.y = 0.012;
      spring.rotation.y = Math.PI / 2;
      group.add(handleA, handleB, jawA, jawB, spring);
      group.position.set(...spec.rest);
      f.group.add(group);
      const cableMaterial = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.65, metalness: 0.05 });
      const cable = ctx.visuals ? new THREE.Mesh(new THREE.BufferGeometry(), cableMaterial) : null;
      if (cable) f.group.add(cable);
      f.box([0.05, 0.04, 0.03], spec.socket, m.darkSteel);
      const clamp: JumperClamp = { group, grip, rest: new THREE.Vector3(...spec.rest), socket: new THREE.Vector3(...spec.socket), cable, cableMaterial, terminal: null };
      this.clamps.push(clamp);
      group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) this.clampPick.push(o);
      });
      // 집게를 쉽게 클릭하도록 보이지 않는 넓은 손잡이 영역
      const hit = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.07), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.y = 0.02;
      group.add(hit);
      this.clampPick.push(hit);
    }
    // 토글 스위치: 받침 상자 + 보호 가드 + 레버(피벗 회전)
    const switchAt: [number, number, number] = [-0.46, top, 0.06];
    this.switchMaterial = new THREE.MeshStandardMaterial({ color: '#2A2E35', roughness: 0.45, metalness: 0.5, emissive: '#000000' });
    const switchBase = f.box([0.13, 0.07, 0.1], [switchAt[0], top + 0.035, switchAt[2]], this.switchMaterial, f.group, 'PowerToggleBase');
    this.switchPick.push(switchBase);
    for (const sx of [-1, 1]) f.box([0.01, 0.05, 0.08], [switchAt[0] + sx * 0.045, top + 0.095, switchAt[2]], m.stripe);
    this.switchPivot.position.set(switchAt[0], top + 0.07, switchAt[2]);
    this.switchPivot.name = 'PowerToggleLever';
    f.group.add(this.switchPivot);
    const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.09, 8), m.steel);
    lever.position.y = 0.045;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), m.lockedLed.clone());
    knob.position.y = 0.092;
    knob.name = 'ToggleKnob';
    this.switchPivot.add(lever, knob);
    this.switchPivot.rotation.x = THREE.MathUtils.degToRad(this.cfg.powerTest.toggleThrowDeg / 2);
    const switchHit = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.1), new THREE.MeshBasicMaterial({ visible: false }));
    switchHit.position.y = 0.05;
    this.switchPivot.add(switchHit);
    this.switchPick.push(lever, knob, switchHit);

    // ── 상부 작업등 붐 (#F0F8FF) + 표시기 ──
    const lampAt = f.toHangarLocal([0, hc.layout.workshopLeft.spotHeightMeters, 0]);
    if (ctx.visuals) {
      const halfW = hc.hangarDimensions.widthMeters / 2;
      const boomFrom = new THREE.Vector3(-halfW + 0.3, lampAt[1], lampAt[2]);
      const boomTo = new THREE.Vector3(lampAt[0], lampAt[1], lampAt[2]);
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, boomFrom.distanceTo(boomTo), 8), m.darkSteel);
      boom.position.copy(boomFrom).add(boomTo).multiplyScalar(0.5);
      boom.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), boomTo.clone().sub(boomFrom).normalize());
      ctx.root.add(boom);
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 0.4, 14, 1, true), m.darkSteel);
      head.position.set(lampAt[0], lampAt[1] - 0.2, lampAt[2]);
      ctx.root.add(head);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.3, 18), m.coldLed);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(lampAt[0], lampAt[1] - 0.41, lampAt[2]);
      ctx.root.add(lens);
      this.spot = new THREE.SpotLight(COLD_WHITE, hc.lighting.benchSpotIntensity, 9, Math.PI / 7, 0.45, 1.4);
      this.spot.position.set(lampAt[0], lampAt[1] - 0.45, lampAt[2]);
      const target = f.toHangarLocal([0, top, 0]);
      this.spot.target.position.set(target[0], target[1], target[2]);
      this.spot.name = 'RestorationBenchSpot';
      ctx.root.add(this.spot, this.spot.target);
    } else {
      this.spot = null;
    }
    this.readout = new DiegeticReadout(ctx.visuals, 0.56, 0.16, { border: '#1C3A3F' });
    if (this.readout.mesh) {
      this.readout.mesh.position.set(0, top + 0.3, -bd / 2 + 0.04);
      f.group.add(this.readout.mesh);
      f.box([0.6, 0.2, 0.03], [0, top + 0.3, -bd / 2 + 0.02], m.darkSteel);
      f.pipe([0, top, -bd / 2 + 0.02], [0, top + 0.2, -bd / 2 + 0.02], 0.015, m.steel);
    }

    this.highlight = new FocusHighlighter([f.group.getObjectByName('PartRestorationBenchBody') as THREE.Mesh], hc.humanRig.interaction.focusEmissiveBoost);

    // ── BUNKER_FPS 상호작용: 들고 온 석화 파츠를 바이스에 고정 ──
    this.receiver = {
      receiverId: 'PartRestorationBench',
      canReceive: (item) => this.canReceive(item),
      receivePrompt: (item) => `[E] 파츠 복원대 바이스에 고정 — ${item.displayName}`,
      receive: (item) => this.receive(item),
    };
    const bench = this;
    this.focusTarget = {
      get diegeticPromptText() {
        return bench.work ? `파츠 복원대 — ${bench.partName(bench.work.partId)} 작업 중` : '파츠 복원대 — 석화 파츠를 들고 오면 바이스에 고정';
      },
      canInteract: false,
      onFocusEnter: () => this.highlight.set(true),
      onFocusExit: () => this.highlight.set(false),
      interact: () => undefined,
    };
    ctx.registerInteractable(this.bodyCollider, this.focusTarget, this.receiver, 'PartRestorationBench');
    this.refreshReadout();
    this.publish(true);
  }

  // ───────────── 조회 (검증·디버그) ─────────────

  get state(): BenchState {
    return this.stateValue;
  }

  get powerStep(): PowerStep {
    return this.powerStepValue;
  }

  get activePartId(): ExosuitPartId | null {
    return this.work?.partId ?? null;
  }

  get activeItem(): CarryablePartItem | null {
    return this.work?.item ?? null;
  }

  get model(): RestoredPartModel | null {
    return this.work?.model ?? null;
  }

  get chunks(): readonly VolcanicCrustChunk[] {
    return this.work?.chunks ?? [];
  }

  get totalChunks(): number {
    return this.cfg.bench.crustChunkCount;
  }

  get removedChunks(): number {
    return this.removed;
  }

  get strippedRatio(): number {
    return evaluateStrippedRatio(this.removed, this.cfg.bench.crustChunkCount);
  }

  get turntableAngleRad(): number {
    return this.turntableAngle;
  }

  /** 바이스 턱 반간격 (m, 턴테이블 중심 → 턱 안쪽 면). */
  get viseHalfGap(): number {
    return this.viseGap;
  }

  get gripHalfGap(): number {
    return this.work?.gripHalfGap ?? this.cfg.bench.viseOpenHalfGapMeters;
  }

  get nozzleActive(): boolean {
    return this.nozzleActiveValue;
  }

  /** 노즐 접촉 세기 (0 = 허공, 1 = 껍질을 지지는 중). */
  get nozzleHeat(): number {
    return this.nozzleHeating;
  }

  /** 마지막 열선 히트 지점 (월드). */
  get lastHitWorld(): THREE.Vector3 | null {
    return this.hasHit ? this.lastHit : null;
  }

  get stateElapsed(): number {
    return this.stateT;
  }

  get detachLog(): ReadonlyArray<{ chunk: VolcanicCrustChunk; cause: 'heat' | 'autoFinish' }> {
    return this.detachedLog;
  }

  get clampAttached(): boolean {
    return this.powerStepValue === 'awaitSwitch' || this.powerStepValue === 'spinUp' || this.powerStepValue === 'done';
  }

  get switchAngleDeg(): number {
    return THREE.MathUtils.radToDeg(this.switchPivot.rotation.x);
  }

  get partHolderNode(): THREE.Object3D {
    return this.partHolder;
  }

  /** 노즐 끝 월드 위치. */
  nozzleTipWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.nozzle.updateWorldMatrix(true, false);
    return this.nozzle.getWorldPosition(out);
  }

  /** 점퍼 집게 i의 월드 위치. */
  clampWorld(i: number, out = new THREE.Vector3()): THREE.Vector3 {
    const c = this.clamps[i];
    c.group.updateWorldMatrix(true, false);
    return c.group.getWorldPosition(out);
  }

  /** 토글 스위치 받침 월드 위치. */
  switchWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.switchPivot.updateWorldMatrix(true, false);
    return this.switchPivot.getWorldPosition(out);
  }

  /** 턴테이블 윗면 중심 월드 위치. */
  turntableTopWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.frame.toWorld([0, this.top + this.cfg.bench.turntableHeightMeters, 0], out);
  }

  /** 작업대 앞(사람 쪽) dist m에 섰을 때의 벙커 로컬 x, z와 작업대를 바라보는 yaw(도). */
  standingSpot(dist: number): { x: number; z: number; yawDeg: number } {
    const [x, , z] = this.frame.toHangarLocal([0, 0, this.d.ctx.config.layout.workshopLeft.benchSizeMeters[2] / 2 + dist]);
    // 사람이 작업대 쪽(로컬 −z)을 본다: 로컬 −z의 월드 방향 = yaw + π
    return { x, z, yawDeg: THREE.MathUtils.radToDeg(this.frame.yaw) };
  }

  /** 복원 시점 상단 안내 한 줄 (HUD와 같은 글자). */
  get statusLine(): string {
    return restorationStatusLine({
      state: this.stateValue,
      partId: this.activePartId,
      removedChunks: this.removed,
      totalChunks: this.totalChunks,
      strippedRatio: this.strippedRatio,
      powerStep: this.powerStepValue,
    });
  }

  // ───────────── 입력 (PART_RESTORATION_VIEW에서만 main.ts가 넘긴다) ─────────────

  /** A·D 축 (−1 = A 왼쪽, +1 = D 오른쪽). */
  setRotateAxis(axis: number): void {
    this.rotateAxis = Number.isFinite(axis) ? Math.max(-1, Math.min(1, axis)) : 0;
  }

  /** 마우스 누름: 화면 정규 좌표(NDC −1~1), 버튼 0 = 좌(열선 박리·클릭), 2 = 우(회전 드래그). */
  pointerDown(ndcX: number, ndcY: number, button: number): void {
    this.ndc.set(ndcX, ndcY);
    if (button === 2) {
      this.rightHeld = true;
      return;
    }
    if (button !== 0) return;
    this.leftHeld = true;
    if (this.stateValue === 'POWER_TEST') this.powerClick();
  }

  /** 마우스 이동: 커서 NDC + 가로 이동 픽셀(우클릭 드래그 회전). */
  pointerMove(ndcX: number, ndcY: number, movementX = 0): void {
    this.ndc.set(ndcX, ndcY);
    if (this.rightHeld && this.canRotate()) this.turntableAngle += movementX * this.cfg.bench.rightDragRadPerPixel;
  }

  pointerUp(button: number): void {
    if (button === 2) this.rightHeld = false;
    if (button === 0) this.leftHeld = false;
  }

  // ───────────── 받기 ─────────────

  private canReceive(item: ICarryableItem): { ok: boolean; reason: string } {
    if (this.stateValue !== 'EMPTY') return { ok: false, reason: '복원대 사용 중 — 진행 중인 파츠를 먼저 마무리하세요' };
    if (item.payload.kind !== 'CarryablePart') return { ok: false, reason: '복원대에는 석화 파츠만 고정합니다 (원석 바구니는 가공 설비로)' };
    if (item.payload.partState !== PartLifecycleState.InBunkerRecoveryBin) return { ok: false, reason: '이미 복원한 파츠입니다 — 중앙 엑소슈트 도크로 가져가세요' };
    if (!(item instanceof CarryablePartItem)) return { ok: false, reason: '복원대에 고정할 수 없는 물체입니다' };
    const gsm = this.d.hooks.gsm;
    if (!gsm || !gsm.canTransition(GameState.PART_RESTORATION_VIEW)) return { ok: false, reason: '지금은 정밀 복원 시점으로 전환할 수 없습니다' };
    return { ok: true, reason: '' };
  }

  private receive(item: ICarryableItem): boolean {
    if (!this.canReceive(item).ok || !(item instanceof CarryablePartItem)) return false;
    const gsm = this.d.hooks.gsm!;
    const partId = item.partId;
    // 시작 자세 (전환 직전 1.8m 눈)
    this.captureEyePose(this.camFrom);
    if (!gsm.requestTransition(GameState.PART_RESTORATION_VIEW, `복원대 바이스 고정: ${partId}`)) return false;
    if (!this.d.parts.transition(partId, PartLifecycleState.ClampedOnBench)) {
      gsm.requestTransition(GameState.BUNKER_FPS, '복원대 고정 실패');
      return false;
    }
    item.holdInFixture();
    item.visual.visible = false;
    this.mount(item);
    return true;
  }

  /** 절차적 본체 + 껍질 청크를 턴테이블에 올리고 바이스를 문다. */
  private mount(item: CarryablePartItem): void {
    const B = this.cfg.bench;
    const slot = findDockSlot(this.cfg, item.partId);
    const model = buildRestoredPartModel(item.partId, slot.scale);
    const chunks = buildCrustChunks(model, B);
    const benchScale = B.partBenchFitMeters / Math.max(...slot.scale);
    const crustRoot = new THREE.Group();
    crustRoot.name = 'CrustShell';
    for (const c of chunks) crustRoot.add(c.mesh);
    this.partHolder.clear();
    model.root.add(crustRoot);
    model.root.scale.setScalar(benchScale);
    model.root.position.set(0, 0, 0);
    this.partHolder.add(model.root);
    const maxThick = Math.max(...chunks.map((c) => c.radius)) * B.crustThicknessRatio;
    const halfH = (slot.scale[1] / 2) * B.crustShellInflate + maxThick;
    this.partHolder.position.set(0, B.turntableHeightMeters + halfH * benchScale + 0.004, 0);
    const halfW = ((slot.scale[0] / 2) * B.crustShellInflate + maxThick * 0.5) * benchScale;
    const gripHalfGap = Math.min(B.viseOpenHalfGapMeters, halfW + B.viseGripMarginMeters);
    this.work = { item, partId: item.partId, model, chunks, benchScale, gripHalfGap };
    this.removed = 0;
    this.autoQueue = [];
    this.autoFinished = false;
    this.detachedLog.length = 0;
    this.turntableAngle = 0;
    this.pickedUp = false;
    this.returning = false;
    this.clamps.forEach((c, i) => {
      c.terminal = model.terminals[i] ?? model.terminals[0] ?? null;
    });
    this.animateVise(gripHalfGap, B.viseClampDurationSec);
    this.viseClackPending = true;
    // 카메라 포커스: 1.8m 눈 → 턴테이블 위 cameraFocusOffset
    this.focusPose(this.camTo);
    this.camT = 0;
    this.camDuration = B.cameraFocusDurationSec;
    this.cameraOverride.active = true;
    this.applyCamera(0);
    this.setState('CLAMPED');
    this.d.bus.publish('BunkerNotice', { text: `${this.partName(item.partId)} — 바이스 고정, 정밀 복원 시점`, tone: 'info' });
  }

  // ───────────── 틱 ─────────────

  update(dt: number, timeSec: number): void {
    this.stateT += dt;
    const B = this.cfg.bench;
    // 바이스 보간
    if (this.viseT < 1) {
      this.viseT = Math.min(1, this.viseT + dt / this.viseDuration);
      this.viseGap = this.viseFrom + (this.viseTo - this.viseFrom) * easeInOutCubic(this.viseT);
      if (this.viseT >= 1 && this.viseClackPending) {
        this.viseClackPending = false;
        this.d.hooks.audio?.()?.playViseClamp();
      }
    }
    this.jaws.forEach((jaw, i) => {
      jaw.position.x = (i === 0 ? -1 : 1) * this.viseGap;
    });
    // 턴테이블 회전 (박리·통전 중)
    if (this.canRotate()) this.turntableAngle += this.rotateAxis * B.turntableRotateSpeedRadPerSec * dt;
    this.turntable.rotation.y = this.turntableAngle;
    // 카메라 포커스·복귀 보간
    if (this.cameraOverride.active && this.camT < 1) {
      this.camT = Math.min(1, this.camT + dt / this.camDuration);
      if (this.returning) this.captureEyePose(this.camTo);
      this.applyCamera(this.camT);
    }

    switch (this.stateValue) {
      case 'CLAMPED':
        if (this.viseT >= 1 && this.camT >= 1) this.setState('STRIPPING');
        break;
      case 'STRIPPING':
        this.updateStripping(dt);
        break;
      case 'POWER_TEST':
        this.updatePowerTest(dt);
        break;
      case 'COMPLETE_AND_PICKUP':
        this.updateComplete();
        break;
      case 'EMPTY':
        break;
    }
    if (this.stateValue !== 'STRIPPING') this.setNozzle(false, dt);

    // 떨어져 나간 청크 (상태와 무관하게 수명을 다할 때까지)
    for (const c of this.chunksAll) c.update(dt, B.chunkLifetimeSec, B.chunkFadeOutSec, B.heatGlowDecayPerSec);
    this.cleanupGone();
    this.plasma?.update(dt);
    this.sparks?.update(dt);
    this.updateClampHighlights(timeSec);
    this.updateClampsAndCables(dt);
    if (this.work) this.work.model.animate(timeSec, this.powerStepValue === 'spinUp' || (this.stateValue === 'COMPLETE_AND_PICKUP' && !this.pickedUp) ? 1 : 0);
    this.refreshReadout();
    this.publish(false);
  }

  private updateStripping(dt: number): void {
    const work = this.work!;
    const B = this.cfg.bench;
    this.syncMatrices();
    // 90% 자동 마무리 진행 중: 남은 청크를 짧은 간격으로 한 번에 털어 낸다
    if (this.autoFinished) {
      this.autoTimer -= dt;
      while (this.autoQueue.length > 0 && this.autoTimer <= 0) {
        this.detachChunk(this.autoQueue.shift()!, 'autoFinish');
        this.autoTimer += B.autoFinishStaggerSec;
      }
      if (this.autoQueue.length === 0) this.enterPowerTest();
      this.setNozzle(false, dt);
      return;
    }
    // 좌클릭 드래그: 화면 좌표 레이캐스트 → 노즐 끝 위치 → 반경 안 청크 가열
    let heating = 0;
    if (this.leftHeld) {
      const hit = this.raycastStripTarget();
      if (hit) {
        this.hasHit = true;
        this.lastHit.copy(hit.point);
        const cam = this.cameraPosition(new THREE.Vector3());
        const center = new THREE.Vector3();
        const normal = new THREE.Vector3();
        const toCam = new THREE.Vector3();
        for (const chunk of work.chunks) {
          if (!chunk.isAttached) continue;
          chunk.mesh.getWorldPosition(center);
          const facing = chunk.worldNormal(normal).dot(toCam.copy(cam).sub(center)) > 0;
          // 노즐 반경: 레이가 직접 맞은 청크 + 청크 중심이 히트 지점에서 nozzleBrushRadiusMeters 안인 청크
          const inBrush = facing && (hit.object === chunk.mesh || center.distanceTo(hit.point) <= B.nozzleBrushRadiusMeters);
          if (!inBrush) continue;
          const r = accumulateStripHeat(chunk.heatAccumulated, dt, true, B.stripHeatDwellSec);
          chunk.heatAccumulated = r.heat;
          chunk.setHeatGlow(r.heat / B.stripHeatDwellSec);
          heating = 1;
          if (r.detach) this.detachChunk(chunk, 'heat');
        }
        this.setNozzle(true, dt, hit.point, hit.normal);
        if (!heating) heating = 0.3;
      } else {
        this.hasHit = false;
        this.setNozzle(false, dt);
      }
    } else {
      this.setNozzle(false, dt);
    }
    this.nozzleHeating = heating;
    this.d.hooks.audio?.()?.setSizzle(this.leftHeld && this.hasHit ? heating : 0);
    // 90% 임계 → 남은 청크 일괄 파열
    if (!this.autoFinished && shouldAutoFinishStripping(this.removed, B.crustChunkCount, B.autoFinishStrippedRatio)) {
      this.autoFinished = true;
      this.autoQueue = work.chunks.filter((c) => c.isAttached);
      this.autoTimer = 0;
      this.d.parts.transition(work.partId, PartLifecycleState.Stripped);
      this.d.hooks.audio?.()?.playCrustSizzleAndCrack(this.autoQueue.length + 2);
      this.d.hooks.audio?.()?.setSizzle(0);
      this.d.bus.publish('BunkerNotice', { text: `껍질 ${Math.round(B.autoFinishStrippedRatio * 100)}% 제거 — 남은 껍질 일괄 탈락`, tone: 'info' });
      if (this.autoQueue.length === 0) this.enterPowerTest();
    }
  }

  private enterPowerTest(): void {
    if (this.stateValue !== 'STRIPPING') return;
    this.powerStepValue = 'awaitClamp';
    this.powerT = 0;
    this.clampT = -1;
    this.switchT = -1;
    this.setState('POWER_TEST');
    this.d.bus.publish('BunkerNotice', { text: '박리 완료 — 전원 집게를 단자에 물리고 토글 스위치로 가동 시험', tone: 'info' });
  }

  private detachChunk(chunk: VolcanicCrustChunk, cause: 'heat' | 'autoFinish'): void {
    const work = this.work;
    if (!work || !chunk.isAttached) return;
    const B = this.cfg.bench;
    const n = chunk.worldNormal(new THREE.Vector3());
    // 바깥 법선의 수평 성분을 줄이고 위로 튀게 (트레이 안에 떨어지도록)
    const k = B.chunkOutwardRatio;
    const dir = new THREE.Vector3(n.x * k, 1, n.z * k).normalize();
    const impulse = evaluateChunkImpulse(B.chunkDetachImpulseMin, B.chunkDetachImpulseMax, this.rand());
    chunk.detach({ rapier: this.d.ctx.rapier, world: this.d.ctx.world, parent: this.d.ctx.root, parentOrigin: this.d.ctx.origin, massKg: B.chunkMassKg }, dir, impulse);
    this.chunksAll.push(chunk);
    this.removed++;
    this.detachedLog.push({ chunk, cause });
    if (cause === 'heat') this.d.hooks.audio?.()?.playCrustSizzleAndCrack(1);
    if (this.plasma) {
      const at = this.frame.group.worldToLocal(chunk.mesh.getWorldPosition(new THREE.Vector3()));
      this.plasma.emit(10, at, (out) => out.set((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.8, (Math.random() - 0.5) * 0.8), [0.15, 0.4], 0.02);
    }
    this.d.bus.publish('CrustChunkDetached', { partId: work.partId, chunkIndex: chunk.index, cause, removedChunks: this.removed, totalChunks: B.crustChunkCount });
  }

  private cleanupGone(): void {
    if (this.chunksAll.length === 0) return;
    this.chunksAll = this.chunksAll.filter((c) => c.phase !== 'gone');
  }

  // ───────────── 통전 시험 ─────────────

  private powerClick(): void {
    const hit = this.raycastPick([...this.clampPick, ...this.switchPick]);
    if (!hit) return;
    const isClamp = this.clampPick.includes(hit.object);
    const audio = this.d.hooks.audio?.();
    if (isClamp) {
      if (this.powerStepValue !== 'awaitClamp' || this.clampT >= 0) return;
      // 케이블이 포물선으로 날아가 clampSnapDurationSec 뒤 단자를 문다 (스파크·소리는 onClampsBite)
      this.clampT = 0;
      return;
    }
    // 스위치: 집게가 단자를 문 뒤에만
    if (this.powerStepValue === 'awaitClamp') {
      this.d.deny();
      audio?.playDeny();
      this.d.bus.publish('BunkerNotice', { text: '통전 불가 — 먼저 전원 집게를 파츠 황동 단자에 물리세요', tone: 'warn' });
      return;
    }
    if (this.powerStepValue !== 'awaitSwitch') return;
    this.switchT = 0;
    this.powerT = 0;
    this.powerStepValue = 'spinUp';
    audio?.playToggleFlip();
    audio?.playPartPowerUp(this.cfg.powerTest.spinUpDurationSec, this.cfg.powerTest.completeChimeDelaySec);
  }

  private updatePowerTest(dt: number): void {
    const P = this.cfg.powerTest;
    const work = this.work!;
    if (this.switchT >= 0) this.switchT += dt;
    if (this.powerStepValue === 'spinUp') {
      this.powerT += dt;
      const u = Math.min(1, this.powerT / P.spinUpDurationSec);
      work.model.setPower(smooth01(u), P.ledPoweredEmissive);
      if (this.powerT >= P.spinUpDurationSec + P.completeChimeDelaySec) {
        work.model.setPower(1, P.ledPoweredEmissive);
        this.powerStepValue = 'done';
        this.d.parts.transition(work.partId, PartLifecycleState.PowerTested);
        work.item.refreshLook();
        this.d.bus.publish('BunkerNotice', { text: `${this.partName(work.partId)} 가동 시험 통과 — 청록 LED 점등`, tone: 'info' });
        this.setState('COMPLETE_AND_PICKUP');
      }
    }
    // 토글 레버: 아래(+throw/2) → 위(−throw/2)로 튕겨 오름 (0.12초, 살짝 넘쳤다 돌아옴)
    const half = THREE.MathUtils.degToRad(P.toggleThrowDeg / 2);
    if (this.switchT >= 0) this.switchPivot.rotation.x = half - 2 * half * easeOutBack(Math.min(1, this.switchT / 0.12));
  }

  private updateComplete(): void {
    const P = this.cfg.powerTest;
    const B = this.cfg.bench;
    const work = this.work!;
    // 집게 되감기 + 바이스 풀림 (상태 진입 첫 프레임)
    if (!this.releaseStarted) {
      this.releaseStarted = true;
      this.clampT = -2;
      this.animateVise(B.viseOpenHalfGapMeters, P.viseReleaseDurationSec);
      this.d.hooks.audio?.()?.playViseRelease();
    }
    const releaseDone = Math.max(P.clampSnapDurationSec, P.viseReleaseDurationSec) + P.pickupDelaySec;
    if (!this.pickedUp && this.stateT >= releaseDone) {
      this.pickedUp = true;
      this.handToPlayer(work);
      // 카메라 복귀: 포커스 → 1.8m 눈
      this.camFrom.pos.copy(this.cameraOverride.position);
      this.camFrom.quat.copy(this.cameraOverride.quaternion);
      this.camFrom.fov = this.cameraOverride.fovDeg;
      this.captureEyePose(this.camTo);
      this.camT = 0;
      this.camDuration = B.cameraFocusDurationSec;
      this.returning = true;
    }
    if (this.pickedUp && this.camT >= 1) {
      this.cameraOverride.active = false;
      this.returning = false;
      const partId = work.partId;
      this.work = null;
      this.powerStepValue = 'none';
      this.clampT = -1;
      this.switchT = -1;
      this.releaseStarted = false;
      this.switchPivot.rotation.x = THREE.MathUtils.degToRad(P.toggleThrowDeg / 2);
      this.turntableAngle = 0;
      this.setState('EMPTY');
      this.d.hooks.gsm?.requestTransition(GameState.BUNKER_FPS, `복원 완료 회수: ${partId}`);
      this.d.bus.publish('BunkerNotice', { text: `${this.partName(partId)} 복원 완료 — 중앙 엑소슈트 도크에 장착하세요`, tone: 'info' });
    }
  }

  /** 복원된 본체를 운반 물체로 옮겨 1인칭 양손에 즉시 들린다. */
  private handToPlayer(work: ActiveWork): void {
    const item = work.item;
    const model = work.model;
    // 지금 턴테이블 위 본체의 월드 자세 그대로 운반 물체 시각 메시를 옮겨 놓고, 손 앵커로 끌어온다
    model.root.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    model.root.matrixWorld.decompose(pos, quat, new THREE.Vector3());
    const crust = model.root.getObjectByName('CrustShell');
    if (crust) model.root.remove(crust);
    item.setRestoredModel(model.root, model.size);
    item.visual.removeFromParent();
    const parent = this.d.ctx.root;
    parent.add(item.visual);
    item.visual.visible = true;
    parent.updateMatrixWorld();
    const inv = parent.matrixWorld.clone().invert();
    item.visual.position.copy(pos).applyMatrix4(inv);
    item.visual.quaternion.copy(quat);
    item.releaseFromFixture();
    const carry = this.d.hooks.carry?.();
    if (carry && carry.pickUp(item)) return;
    // 손이 연결되지 않은 경우(예외): 작업대 트레이 위에 내려놓는다
    const at = this.turntableTopWorld();
    item.onPlaced({ x: at.x, y: at.y + 0.02, z: at.z }, this.frame.yaw, 'dynamic');
  }

  private updateClampsAndCables(dt: number): void {
    const P = this.cfg.powerTest;
    const work = this.work;
    let biteNow = false;
    if (work && this.clampT >= 0 && this.clampT < P.clampSnapDurationSec) {
      this.clampT = Math.min(P.clampSnapDurationSec, this.clampT + dt);
      biteNow = this.clampT >= P.clampSnapDurationSec;
    }
    const local = new THREE.Vector3();
    const termWorld = new THREE.Vector3();
    for (const clamp of this.clamps) {
      let pos: THREE.Vector3 = clamp.rest;
      if (work && clamp.terminal && this.clampT !== -1) {
        clamp.terminal.updateWorldMatrix(true, false);
        const termLocal = this.frame.group.worldToLocal(clamp.terminal.getWorldPosition(termWorld));
        const from = this.clampT >= 0 ? clamp.rest : termLocal;
        const to = this.clampT >= 0 ? termLocal : clamp.rest;
        // 날아가기(clampT ≥ 0): 포물선으로 단자까지 / 되감기(COMPLETE): 상태 경과 시간으로 거치대까지
        const u = this.clampT >= 0 ? this.clampT / P.clampSnapDurationSec : Math.min(1, this.stateT / P.clampSnapDurationSec);
        const height = this.clampT >= 0 ? P.cableArcHeightMeters : P.cableArcHeightMeters * 0.6;
        const p = parabolicArcPoint([from.x, from.y, from.z], [to.x, to.y, to.z], height, easeInOutCubic(u));
        pos = local.set(p[0], p[1], p[2]);
      }
      clamp.group.position.copy(pos);
      this.rebuildCable(clamp);
    }
    if (biteNow) this.onClampsBite();
  }

  private onClampsBite(): void {
    this.powerStepValue = 'awaitSwitch';
    const audio = this.d.hooks.audio?.();
    audio?.playJumperSpark();
    if (this.sparks) {
      for (const clamp of this.clamps) {
        const at = clamp.group.position;
        this.sparks.emit(18, at, (out) => out.set((Math.random() - 0.5) * 1.6, Math.random() * 1.4, (Math.random() - 0.5) * 1.6), [0.08, 0.22], 0.01);
      }
    }
    this.d.bus.publish('BunkerNotice', { text: '전원 집게 체결 — 토글 스위치를 올리세요', tone: 'info' });
  }

  private updateClampHighlights(timeSec: number): void {
    const P = this.cfg.powerTest;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * Math.PI * 2 * P.highlightPulseHz);
    const clampsOn = this.stateValue === 'POWER_TEST' && this.powerStepValue === 'awaitClamp';
    const switchOn = this.stateValue === 'POWER_TEST' && (this.powerStepValue === 'awaitClamp' || this.powerStepValue === 'awaitSwitch');
    for (const clamp of this.clamps) {
      clamp.grip.emissive.set(clampsOn ? CYAN : '#000000');
      clamp.grip.emissiveIntensity = clampsOn ? 0.4 + 1.2 * pulse : 0;
    }
    this.switchMaterial.emissive.set(switchOn ? CYAN : '#000000');
    this.switchMaterial.emissiveIntensity = switchOn ? (this.powerStepValue === 'awaitSwitch' ? 0.5 + 1.3 * pulse : 0.25) : 0;
  }

  private rebuildCable(clamp: JumperClamp): void {
    if (!clamp.cable) return;
    const a = clamp.socket;
    const b = clamp.group.position;
    const mid = a.clone().lerp(b, 0.5);
    mid.y = Math.min(a.y, b.y) - 0.03;
    const curve = new THREE.QuadraticBezierCurve3(a.clone(), mid, b.clone().add(new THREE.Vector3(0, 0.03, 0)));
    clamp.cable.geometry.dispose();
    clamp.cable.geometry = new THREE.TubeGeometry(curve, 14, 0.006, 6, false);
  }

  // ───────────── 노즐 ─────────────

  private setNozzle(active: boolean, dt: number, hitWorld?: THREE.Vector3, hitNormal?: THREE.Vector3): void {
    const B = this.cfg.bench;
    const a = evaluateDampingAlpha(B.nozzleFollowLambda, dt);
    this.nozzleActiveValue = active;
    const glow = this.nozzle.userData.tipGlow as THREE.MeshStandardMaterial;
    if (active && hitWorld) {
      const targetWorld = hitWorld.clone().addScaledVector(hitNormal ?? new THREE.Vector3(0, 1, 0), B.nozzleHoverMeters);
      const target = this.frame.group.worldToLocal(targetWorld);
      this.nozzle.position.lerp(target, a);
      // 몸통(+y)은 끝에서 카메라 쪽 위로 기울어진다
      const cam = this.frame.group.worldToLocal(this.cameraPosition(new THREE.Vector3()));
      const back = cam.sub(this.nozzle.position).normalize().multiplyScalar(0.55).add(new THREE.Vector3(0, 0.45, 0)).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), back);
      this.nozzle.quaternion.slerp(q, a);
      glow.emissiveIntensity += (3.2 - glow.emissiveIntensity) * a;
      if (this.nozzleLight) {
        this.nozzleLight.position.copy(this.nozzle.position);
        this.nozzleLight.intensity = 0.5 + this.nozzleHeating * 0.9 + Math.random() * 0.25;
      }
      if (this.plasma) {
        const dir = new THREE.Vector3(0, -1, 0).applyQuaternion(this.nozzle.quaternion);
        const n = Math.max(1, Math.round(dt * 260));
        this.plasma.emit(n, this.nozzle.position, (out) => out.copy(dir).multiplyScalar(0.6 + Math.random() * 0.7).add(new THREE.Vector3((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.35)), [0.05, 0.16], 0.004);
      }
    } else {
      this.nozzle.position.lerp(this.nozzleRest, a * 0.6);
      this.nozzle.quaternion.slerp(this.nozzleRestQuat, a * 0.6);
      glow.emissiveIntensity *= 1 - a;
      if (this.nozzleLight) this.nozzleLight.intensity *= 1 - a;
      this.nozzleHeating = 0;
    }
    if (this.nozzleHose) {
      const a0 = new THREE.Vector3(0.54, this.top + 0.02, -0.4);
      const grip = new THREE.Vector3(0, 0.3, 0).applyQuaternion(this.nozzle.quaternion).add(this.nozzle.position);
      const mid = a0.clone().lerp(grip, 0.5);
      mid.y = Math.max(this.top + 0.05, Math.min(a0.y, grip.y) - 0.05);
      this.nozzleHose.geometry.dispose();
      this.nozzleHose.geometry = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a0, mid, grip), 16, 0.009, 6, false);
    }
  }

  // ───────────── 레이캐스트 ─────────────

  private raycastStripTarget(): THREE.Intersection | null {
    const work = this.work;
    if (!work) return null;
    const targets: THREE.Object3D[] = [this.turntableMesh, ...work.model.pickMeshes];
    const chunkMeshes = new Set<THREE.Object3D>();
    for (const c of work.chunks) if (c.isAttached) { targets.push(c.mesh); chunkMeshes.add(c.mesh); }
    const hits = this.raycastAll(targets);
    // 껍질은 복원체 바깥을 덮는다: 복원체 돌출부(어깨·단자)가 레이 앞에 있어도
    // 같은 레이 위에서 카메라를 향한 부착 청크가 있으면 그 청크를 우선 맞힌다.
    const cam = this.cameraPosition(new THREE.Vector3());
    const normal = new THREE.Vector3();
    const center = new THREE.Vector3();
    for (const h of hits) {
      if (!chunkMeshes.has(h.object)) continue;
      const chunk = work.chunks.find((c) => c.mesh === h.object);
      if (!chunk) continue;
      h.object.getWorldPosition(center);
      if (chunk.worldNormal(normal).dot(cam.clone().sub(center)) > 0) return h;
    }
    return hits[0] ?? null;
  }

  private raycastPick(targets: THREE.Object3D[]): THREE.Intersection | null {
    return this.raycastAll(targets)[0] ?? null;
  }

  private raycastAll(targets: THREE.Object3D[]): THREE.Intersection[] {
    const camera = this.d.hooks.camera?.();
    if (!camera) return [];
    this.syncMatrices();
    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.ndc, camera);
    return this.raycaster.intersectObjects(targets, false);
  }

  /** 작업대 자식 행렬만 갱신 (벙커 루트는 위치만 확인). */
  private syncMatrices(): void {
    this.d.ctx.root.updateWorldMatrix(true, false);
    this.frame.group.updateMatrixWorld(true);
  }

  private cameraPosition(out: THREE.Vector3): THREE.Vector3 {
    const camera = this.d.hooks.camera?.();
    if (camera) {
      camera.updateMatrixWorld();
      return camera.getWorldPosition(out);
    }
    return out.copy(this.cameraOverride.position);
  }

  // ───────────── 카메라 ─────────────

  private captureEyePose(into: { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number }): void {
    const eye = this.d.hooks.humanEye?.();
    into.fov = this.d.ctx.config.humanRig.camera.fovDeg;
    if (!eye) {
      this.focusPose(into);
      into.fov = this.d.ctx.config.humanRig.camera.fovDeg;
      return;
    }
    eye.updateWorldMatrix(true, false);
    eye.getWorldPosition(into.pos);
    eye.getWorldQuaternion(into.quat);
  }

  /** 턴테이블 윗면 중심 + cameraFocusOffset (작업대 로컬) 에서 턴테이블 위 cameraLookHeight 지점을 본다. */
  private focusPose(into: { pos: THREE.Vector3; quat: THREE.Quaternion; fov: number }): void {
    const B = this.cfg.bench;
    const th = B.turntableHeightMeters;
    const [ox, oy, oz] = B.cameraFocusOffset;
    this.frame.toWorld([ox, this.top + th + oy, oz], into.pos);
    const look = this.frame.toWorld([0, this.top + th + B.cameraLookHeightMeters, 0]);
    const m = new THREE.Matrix4().lookAt(into.pos, look, new THREE.Vector3(0, 1, 0));
    into.quat.setFromRotationMatrix(m);
    into.fov = B.cameraFocusFovDeg;
  }

  private applyCamera(t: number): void {
    const e = smooth01(t);
    this.cameraOverride.position.copy(this.camFrom.pos).lerp(this.camTo.pos, e);
    this.cameraOverride.quaternion.copy(this.camFrom.quat).slerp(this.camTo.quat, e);
    this.cameraOverride.fovDeg = this.camFrom.fov + (this.camTo.fov - this.camFrom.fov) * e;
  }

  // ───────────── 도우미 ─────────────

  private canRotate(): boolean {
    return this.stateValue === 'STRIPPING' || this.stateValue === 'POWER_TEST';
  }

  private animateVise(to: number, duration: number): void {
    this.viseFrom = this.viseGap;
    this.viseTo = to;
    this.viseT = 0;
    this.viseDuration = duration;
  }

  private setState(next: BenchState): void {
    this.stateValue = next;
    this.stateT = 0;
    if (next !== 'STRIPPING') {
      this.leftHeld = false;
      this.d.hooks.audio?.()?.setSizzle(0);
    }
    this.publish(true);
  }

  private partName(partId: ExosuitPartId): string {
    return this.d.partsConfig.parts.find((p) => p.partId === partId)?.displayName ?? partId;
  }

  private refreshReadout(): void {
    const pct = Math.round(this.strippedRatio * 100);
    const lines = (() => {
      switch (this.stateValue) {
        case 'EMPTY':
          return [{ text: 'RESTORATION BENCH // READY', color: CYAN, size: 0.3 }, { text: '석화 파츠 대기', color: COLD_WHITE, size: 0.26 }];
        case 'CLAMPED':
          return [{ text: 'VISE LOCK', color: PALETTE.stripe, size: 0.3 }, { text: this.work ? this.partName(this.work.partId) : '', color: COLD_WHITE, size: 0.26 }];
        case 'STRIPPING':
          return [{ text: `CRUST STRIP ${pct}%`, color: HEAT, size: 0.34 }, { text: `${this.removed}/${this.totalChunks} 청크`, color: COLD_WHITE, size: 0.26 }];
        case 'POWER_TEST':
          return [{ text: 'POWER TEST', color: CYAN, size: 0.34 }, { text: this.powerStepValue === 'awaitClamp' ? '집게 → 단자' : this.powerStepValue === 'awaitSwitch' ? '스위치 ON' : '가동 중', color: COLD_WHITE, size: 0.26 }];
        case 'COMPLETE_AND_PICKUP':
          return [{ text: 'RESTORED', color: CYAN, size: 0.34 }, { text: '회수', color: COLD_WHITE, size: 0.26 }];
      }
    })();
    this.readout.set(lines);
  }

  private publish(force: boolean): void {
    const key = `${this.stateValue}|${this.removed}|${this.powerStepValue}|${this.activePartId}`;
    if (!force && key === this.lastPublishKey) return;
    this.lastPublishKey = key;
    this.d.bus.publish('RestorationBenchChanged', {
      state: this.stateValue,
      partId: this.activePartId,
      removedChunks: this.removed,
      totalChunks: this.totalChunks,
      strippedRatio: this.strippedRatio,
      powerStep: this.powerStepValue,
    });
  }
}

/** 복원 시점 상단 다이제틱 안내 한 줄. */
export function restorationStatusLine(e: RestorationBenchChangedEvent): string {
  const pct = Math.round(e.strippedRatio * 100);
  switch (e.state) {
    case 'EMPTY':
      return '';
    case 'CLAMPED':
      return '바이스 고정 중…';
    case 'STRIPPING':
      return `껍질 제거율: ${pct}% (마우스 드래그로 박리 / A·D 키로 회전)`;
    case 'POWER_TEST':
      return e.powerStep === 'awaitClamp'
        ? '통전 시험: ① 전원 집게 클릭 → 황동 단자 체결 (A·D 회전)'
        : e.powerStep === 'awaitSwitch'
          ? '통전 시험: ② 토글 스위치 클릭 → 가동'
          : '통전 시험: 가동 중…';
    case 'COMPLETE_AND_PICKUP':
      return '복원 완료 — 파츠 회수';
  }
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
````

## src/Bunker/Restoration/ProceduralExosuitPartFactory.ts (신규)

````typescript
/**
 * Step 7 엑소슈트 파츠 5종 절차적 3D 이중 구조 (ProceduralExosuitPartFactory, 외부 에셋 없음).
 *  1. 내부 정밀 기계 본체 (Inner Restored Mesh): 도크 슬롯 크기(scale, m) 상자에 꼭 맞게, 중심 = 원점, +z = 파츠 정면.
 *     - Legs          : 좌우 다리 프레임 + 이중 유압 피스톤 실린더(허벅지·정강이) + 무릎 관절 + 발목 접지 패드
 *     - ChestArmor    : 경사진 방열 장갑판(좌우 기울어진 판 + 냉각 홈) + 중앙 원형 코어 하우징(링 + 유리 코어)
 *     - OxygenBackpack: 쌍둥이 고압 냉각 탱크(캡슐) + 중앙 프레임 + 상단 방열 핀 배열 + 밸브 배관
 *     - HelmetVisor   : 헬멧 쉘 + 곡면 강화 바이저 창(부분 구면 유리) + 측면 통신 안테나 2개 + 목 링 + 바이저 스캔라인
 *     - PileBunkerArm : 중공업 건틀릿 프레임(어깨 마운트·위팔·팔뚝 건틀릿) + 전방 돌출 강철 파일 배럴 + 왕복 말뚝
 *     재질: 티타늄/건메탈 #7A8494 (Metallic 0.82, Roughness 0.28), 황동 통전 단자 #D4AF37,
 *           청록 #00E5FF 상태 LED 스트립 (복원 전 Emissive 0 → 통전 완료 2.5).
 *  2. 외부 화산암 껍질 (VolcanicCrustChunk × crustChunkCount): 본체 바운딩 타원체 표면에 피보나치 구면 분포로 배치한
 *     다면체 암석 청크. 청크 반지름은 타원체 표면적을 청크 수로 나눠 런타임 계산한다 (RestorationFormulas).
 */
import * as THREE from 'three';
import { evaluateCrustChunkRadius, fibonacciSpherePoints } from '../../Core/Formulas/RestorationFormulas.ts';
import type { Vec3Tuple } from '../../Data/Configs/BunkerHangarConfig.ts';
import type { RestorationBenchConfig } from '../../Data/Configs/PartRestorationConfig.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { VolcanicCrustChunk } from './VolcanicCrustChunk.ts';

export const TITANIUM_HEX = '#7A8494';
export const BRASS_HEX = '#D4AF37';
const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;

/** 파츠 하나의 내부 정밀 기계 본체. */
export class RestoredPartModel {
  readonly partId: ExosuitPartId;
  readonly root = new THREE.Group();
  /** 본체 바운딩 크기 (m, 도크 슬롯 scale과 같다). */
  readonly size: Vec3Tuple;
  readonly titanium: THREE.MeshStandardMaterial;
  readonly gunmetal: THREE.MeshStandardMaterial;
  readonly brass: THREE.MeshStandardMaterial;
  readonly led: THREE.MeshStandardMaterial;
  readonly glass: THREE.MeshStandardMaterial;
  /** 점퍼 클램프가 무는 황동 통전 단자 2개 (본체 로컬 앵커). */
  readonly terminals: THREE.Object3D[] = [];
  /** 레이캐스트 대상 (본체 표면). */
  readonly pickMeshes: THREE.Mesh[] = [];
  /** 가동 애니메이션 대상: 이름 → 노드. */
  readonly movers = new Map<string, THREE.Object3D>();
  private powerLevel = 0;
  private ledMax = 2.5;

  constructor(partId: ExosuitPartId, size: Vec3Tuple) {
    this.partId = partId;
    this.size = [size[0], size[1], size[2]];
    this.root.name = `RestoredPart_${partId}`;
    this.titanium = new THREE.MeshStandardMaterial({ color: TITANIUM_HEX, metalness: 0.82, roughness: 0.28 });
    this.gunmetal = new THREE.MeshStandardMaterial({ color: '#4C5462', metalness: 0.82, roughness: 0.34 });
    this.brass = new THREE.MeshStandardMaterial({ color: BRASS_HEX, metalness: 0.9, roughness: 0.3 });
    this.led = new THREE.MeshStandardMaterial({ color: '#0B2A2E', emissive: CYAN, emissiveIntensity: 0, roughness: 0.35, metalness: 0.1, toneMapped: false });
    this.glass = new THREE.MeshStandardMaterial({ color: '#16323A', metalness: 0.2, roughness: 0.08, transparent: true, opacity: 0.78, emissive: CYAN, emissiveIntensity: 0 });
  }

  /** 상태 LED 밝기 (0 = 복원 전, 1 = 통전 완료 ledPoweredEmissive). */
  get power(): number {
    return this.powerLevel;
  }

  get ledEmissive(): number {
    return this.led.emissiveIntensity;
  }

  setPower(level01: number, ledPoweredEmissive = this.ledMax): void {
    this.ledMax = ledPoweredEmissive;
    this.powerLevel = Math.max(0, Math.min(1, level01));
    this.led.emissiveIntensity = ledPoweredEmissive * this.powerLevel;
    this.led.color.set(this.powerLevel > 0.02 ? CYAN : '#0B2A2E');
    this.glass.emissiveIntensity = 0.35 * this.powerLevel;
  }

  /** 부위별 가동 애니메이션 (running 0~1: 시운전 진폭). */
  animate(timeSec: number, running: number): void {
    const r = Math.max(0, Math.min(1, running));
    const h = this.size[1];
    switch (this.partId) {
      case 'Legs': {
        // 피스톤 로드 왕복 (허벅지·정강이 엇박자)
        for (const [name, node] of this.movers) {
          if (!name.startsWith('pistonRod')) continue;
          const phase = name.endsWith('B') ? Math.PI : 0;
          node.position.y = (node.userData.restY as number) + Math.sin(timeSec * 9 + phase) * h * 0.045 * r;
        }
        break;
      }
      case 'ChestArmor': {
        const ring = this.movers.get('coreRing');
        if (ring) ring.rotation.z = timeSec * 5.5 * r;
        break;
      }
      case 'OxygenBackpack': {
        const valve = this.movers.get('valveWheel');
        if (valve) valve.rotation.z = timeSec * 6 * r;
        const fins = this.movers.get('fins');
        if (fins) fins.position.y = (fins.userData.restY as number) + Math.sin(timeSec * 22) * 0.002 * r;
        break;
      }
      case 'HelmetVisor': {
        const scan = this.movers.get('scanline');
        if (scan) {
          scan.visible = r > 0.01;
          scan.position.y = (scan.userData.restY as number) + Math.sin(timeSec * 4.2) * h * 0.16;
        }
        break;
      }
      case 'PileBunkerArm': {
        const pile = this.movers.get('pile');
        if (pile) {
          // 말뚝 시운전: 빠르게 튀어나갔다가 천천히 되감김
          const u = (timeSec * 1.6) % 1;
          const stroke = u < 0.18 ? u / 0.18 : 1 - (u - 0.18) / 0.82;
          pile.position.z = (pile.userData.restZ as number) + stroke * this.size[2] * 0.22 * r;
        }
        break;
      }
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
    for (const m of [this.titanium, this.gunmetal, this.brass, this.led, this.glass]) m.dispose();
  }

  // ───────── 조립 도구 (본체 로컬, 단위 m) ─────────

  box(sx: number, sy: number, sz: number, x: number, y: number, z: number, material: THREE.Material, parent: THREE.Object3D = this.root, rot?: readonly [number, number, number]): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
    mesh.position.set(x, y, z);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(mesh);
    this.pickMeshes.push(mesh);
    return mesh;
  }

  /** 축(axis) 방향 원기둥. */
  cyl(r0: number, r1: number, length: number, axis: 'x' | 'y' | 'z', x: number, y: number, z: number, material: THREE.Material, parent: THREE.Object3D = this.root, radial = 14): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, length, radial), material);
    mesh.position.set(x, y, z);
    if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    if (axis === 'z') mesh.rotation.x = Math.PI / 2;
    parent.add(mesh);
    this.pickMeshes.push(mesh);
    return mesh;
  }

  terminal(x: number, y: number, z: number, axis: 'x' | 'y' | 'z', parent: THREE.Object3D = this.root): THREE.Object3D {
    const r = Math.min(...this.size) * 0.06;
    const post = this.cyl(r, r, r * 1.6, axis, x, y, z, this.brass, parent, 10);
    const anchor = new THREE.Object3D();
    anchor.name = `Terminal_${this.terminals.length}`;
    post.add(anchor);
    anchor.position.set(0, r * 0.9, 0);
    this.terminals.push(anchor);
    return anchor;
  }
}

/** 부위별 내부 본체를 만든다 (크기 = 도크 슬롯 scale). */
export function buildRestoredPartModel(partId: ExosuitPartId, size: Vec3Tuple): RestoredPartModel {
  const model = new RestoredPartModel(partId, size);
  switch (partId) {
    case 'Legs':
      buildLegs(model);
      break;
    case 'ChestArmor':
      buildChest(model);
      break;
    case 'OxygenBackpack':
      buildBackpack(model);
      break;
    case 'HelmetVisor':
      buildHelmet(model);
      break;
    case 'PileBunkerArm':
      buildPileArm(model);
      break;
  }
  model.setPower(0);
  return model;
}

function buildLegs(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  const legX = w * 0.26;
  const top = h / 2;
  const kneeY = -h * 0.02;
  const ankleY = -h * 0.4;
  // 골반 바 + 황동 단자 (뒤쪽)
  m.box(w * 0.96, h * 0.08, d * 0.5, 0, top - h * 0.04, -d * 0.05, m.gunmetal);
  m.terminal(-w * 0.22, top - h * 0.04, -d * 0.32, 'z');
  m.terminal(w * 0.22, top - h * 0.04, -d * 0.32, 'z');
  for (const side of [-1, 1]) {
    const x = side * legX;
    // 허벅지·정강이 관절 프레임
    m.box(w * 0.24, top - h * 0.08 - kneeY, d * 0.42, x, (top - h * 0.08 + kneeY) / 2, -d * 0.04, m.titanium);
    m.box(w * 0.2, kneeY - ankleY, d * 0.36, x, (kneeY + ankleY) / 2, -d * 0.06, m.titanium);
    m.cyl(d * 0.17, d * 0.17, w * 0.3, 'x', x, kneeY, -d * 0.04, m.gunmetal);
    // 이중 유압 피스톤 실린더 (앞면): 하우징 + 로드
    for (const [seg, y0, y1] of [['A', top - h * 0.12, kneeY + h * 0.04], ['B', kneeY - h * 0.03, ankleY + h * 0.05]] as const) {
      const len = y0 - y1;
      const housing = m.cyl(d * 0.075, d * 0.075, len * 0.58, 'y', x, y0 - len * 0.29, d * 0.25, m.gunmetal);
      housing.name = `pistonHousing${seg}`;
      const rod = m.cyl(d * 0.035, d * 0.035, len * 0.55, 'y', x, y1 + len * 0.27, d * 0.25, m.brass);
      rod.userData.restY = rod.position.y;
      m.movers.set(`pistonRod_${side}_${seg}`, rod);
    }
    // 정강이 앞면 LED 스트립 (정강이 앞면 z = 0.12d 위로 살짝 돌출) + 허벅지 바깥쪽 짧은 표시등
    m.box(w * 0.08, (kneeY - ankleY) * 0.72, d * 0.04, x, (kneeY + ankleY) / 2, d * 0.14, m.led);
    m.box(w * 0.03, (top - h * 0.08 - kneeY) * 0.5, d * 0.16, x + side * w * 0.125, (top - h * 0.08 + kneeY) / 2, -d * 0.04, m.led);
    // 발목 접지 패드
    m.box(w * 0.28, h * 0.07, d * 0.92, x, -h / 2 + h * 0.035, d * 0.02, m.gunmetal);
    m.box(w * 0.26, h * 0.035, d * 0.2, x, -h / 2 + h * 0.07, d * 0.38, m.titanium);
  }
}

function buildChest(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  // 몸통 블록 (뒤가 좁다)
  m.box(w * 0.62, h * 0.86, d * 0.6, 0, -h * 0.02, -d * 0.1, m.gunmetal);
  // 경사진 방열 장갑판 좌우 + 냉각 홈
  for (const side of [-1, 1]) {
    const plate = m.box(w * 0.36, h * 0.8, d * 0.12, side * w * 0.3, 0, d * 0.24, m.titanium, m.root, [0, -side * 0.42, side * 0.08]);
    plate.name = 'SlopedArmorPlate';
    for (let k = 0; k < 4; k++) m.box(w * 0.3, h * 0.018, d * 0.02, side * w * 0.31, h * (0.24 - k * 0.12), d * 0.31 - Math.abs(side) * d * 0.01, m.gunmetal, m.root, [0, -side * 0.42, 0]);
    // 어깨 블록
    m.box(w * 0.2, h * 0.18, d * 0.62, side * w * 0.4, h * 0.38, -d * 0.04, m.titanium);
    m.box(w * 0.02, h * 0.5, d * 0.04, side * w * 0.47, -h * 0.05, d * 0.18, m.led);
  }
  // 중앙 원형 코어 하우징: 하우징 원통 + 회전 링 + 유리 코어
  const coreR = Math.min(w, h) * 0.17;
  m.cyl(coreR * 1.35, coreR * 1.45, d * 0.2, 'z', 0, h * 0.04, d * 0.36, m.gunmetal, m.root, 24);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(coreR * 1.12, coreR * 0.14, 8, 28), m.brass);
  ring.position.set(0, h * 0.04, d * 0.47);
  m.root.add(ring);
  m.pickMeshes.push(ring);
  m.movers.set('coreRing', ring);
  for (let k = 0; k < 6; k++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(coreR * 0.2, coreR * 0.35, coreR * 0.12), m.brass);
    const a = (k / 6) * Math.PI * 2;
    tooth.position.set(Math.cos(a) * coreR * 1.12, Math.sin(a) * coreR * 1.12, 0);
    tooth.rotation.z = a;
    ring.add(tooth);
  }
  m.cyl(coreR, coreR, d * 0.04, 'z', 0, h * 0.04, d * 0.48, m.glass, m.root, 24);
  m.cyl(coreR * 0.55, coreR * 0.55, d * 0.05, 'z', 0, h * 0.04, d * 0.485, m.led, m.root, 18);
  // 황동 단자 (어깨 위)
  m.terminal(-w * 0.4, h * 0.48, -d * 0.04, 'y');
  m.terminal(w * 0.4, h * 0.48, -d * 0.04, 'y');
}

function buildBackpack(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  // 중앙 프레임 판 + 등 고정 브래킷
  m.box(w * 0.42, h * 0.84, d * 0.5, 0, -h * 0.04, -d * 0.12, m.gunmetal);
  m.box(w * 0.9, h * 0.06, d * 0.4, 0, -h * 0.42, -d * 0.08, m.titanium);
  // 쌍둥이 고압 냉각 탱크 (캡슐)
  for (const side of [-1, 1]) {
    const r = Math.min(w * 0.2, d * 0.46);
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(r, h * 0.62 - r * 2, 6, 16), m.titanium);
    tank.position.set(side * w * 0.28, -h * 0.04, d * 0.04);
    m.root.add(tank);
    m.pickMeshes.push(tank);
    // 탱크 띠 + 압력 LED 게이지
    for (const y of [h * 0.18, -h * 0.24]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, r * 0.08, 6, 18), m.brass);
      band.rotation.x = Math.PI / 2;
      band.position.set(side * w * 0.28, y, d * 0.04);
      m.root.add(band);
    }
    m.box(w * 0.03, h * 0.36, d * 0.03, side * w * 0.28, -h * 0.03, d * 0.04 + r * 1.0, m.led);
  }
  // 상단 방열 핀 배열
  const fins = new THREE.Group();
  fins.position.set(0, h * 0.42, -d * 0.06);
  fins.userData.restY = fins.position.y;
  m.root.add(fins);
  m.movers.set('fins', fins);
  const finCount = 9;
  for (let k = 0; k < finCount; k++) m.box(w * 0.012, h * 0.12, d * 0.6, -w * 0.38 + (k * w * 0.76) / (finCount - 1), 0, 0, m.gunmetal, fins);
  // 밸브 배관 + 밸브 휠
  m.cyl(d * 0.05, d * 0.05, w * 0.6, 'x', 0, h * 0.26, d * 0.18, m.brass);
  const valve = new THREE.Mesh(new THREE.TorusGeometry(d * 0.13, d * 0.025, 6, 16), m.brass);
  valve.position.set(0, h * 0.26, d * 0.28);
  for (let k = 0; k < 3; k++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(d * 0.25, d * 0.02, d * 0.02), m.brass);
    spoke.rotation.z = (k / 3) * Math.PI;
    valve.add(spoke);
  }
  m.root.add(valve);
  m.movers.set('valveWheel', valve);
  m.terminal(-w * 0.12, -h * 0.42, d * 0.12, 'z');
  m.terminal(w * 0.12, -h * 0.42, d * 0.12, 'z');
}

function buildHelmet(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  // 헬멧 쉘 (뒤·위를 감싸는 타원 구)
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 20), m.titanium);
  shell.scale.set(w * 0.94, h * 0.86, d * 0.9);
  shell.position.set(0, h * 0.04, -d * 0.03);
  m.root.add(shell);
  m.pickMeshes.push(shell);
  // 곡면 강화 바이저 창 (앞쪽 부분 구면 유리). SphereGeometry의 경도 φ = π/2가 정면(+z)이다.
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 14, Math.PI / 2 - Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.3, Math.PI * 0.32), m.glass);
  visor.scale.set(w * 1.0, h * 0.92, d * 0.98);
  visor.position.set(0, h * 0.04, 0);
  m.root.add(visor);
  m.pickMeshes.push(visor);
  // 바이저 위·아래 테두리 (청록 LED 곡선 튜브)
  for (const theta of [Math.PI * 0.3, Math.PI * 0.62]) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 16; k++) {
      const phi = -Math.PI * 0.32 + (k / 16) * Math.PI * 0.64;
      const ring = Math.sin(theta) * 0.5;
      pts.push(new THREE.Vector3(Math.sin(phi) * ring * w * 1.02, Math.cos(theta) * 0.5 * h * 0.92 + h * 0.04, Math.cos(phi) * ring * d * 1.0));
    }
    const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, Math.min(w, h) * 0.014, 6, false), m.led);
    m.root.add(rim);
  }
  // 바이저 청록 스캔라인 (통전 시 위아래로 훑는다)
  const scan = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, h * 0.015, d * 0.02), m.led);
  scan.position.set(0, h * 0.06, d * 0.47);
  scan.userData.restY = scan.position.y;
  scan.visible = false;
  m.root.add(scan);
  m.movers.set('scanline', scan);
  // 측면 통신 안테나
  for (const side of [-1, 1]) {
    m.cyl(w * 0.06, w * 0.07, w * 0.08, 'x', side * w * 0.47, h * 0.04, -d * 0.06, m.gunmetal);
    m.cyl(w * 0.008, w * 0.012, h * 0.32, 'y', side * w * 0.49, h * 0.24, -d * 0.12, m.titanium, m.root, 6);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(w * 0.022, 8, 6), m.led);
    tip.position.set(side * w * 0.49, h * 0.41, -d * 0.12);
    m.root.add(tip);
  }
  // 목 링 + 황동 단자 (뒤)
  const neck = new THREE.Mesh(new THREE.TorusGeometry(Math.min(w, d) * 0.34, h * 0.04, 8, 24), m.gunmetal);
  neck.rotation.x = Math.PI / 2;
  neck.position.set(0, -h * 0.44, -d * 0.02);
  m.root.add(neck);
  m.pickMeshes.push(neck);
  m.terminal(-w * 0.14, -h * 0.4, -d * 0.4, 'z');
  m.terminal(w * 0.14, -h * 0.4, -d * 0.4, 'z');
}

function buildPileArm(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  // 어깨 마운트 + 위팔 프레임 (위쪽, 뒤로 치우침)
  m.box(w * 0.98, h * 0.12, d * 0.46, 0, h * 0.44, -d * 0.22, m.gunmetal);
  m.box(w * 0.7, h * 0.4, d * 0.3, 0, h * 0.2, -d * 0.24, m.titanium);
  m.cyl(w * 0.07, w * 0.07, h * 0.36, 'y', -w * 0.42, h * 0.2, -d * 0.24, m.brass, m.root, 8);
  m.cyl(w * 0.3, w * 0.3, w * 0.96, 'x', 0, -h * 0.02, -d * 0.2, m.gunmetal);
  // 팔뚝 중공업 건틀릿 (아래쪽, 앞으로 뻗음)
  m.box(w * 0.96, h * 0.36, d * 0.62, 0, -h * 0.24, -d * 0.04, m.titanium);
  for (let k = 0; k < 3; k++) m.box(w * 1.0, h * 0.03, d * 0.5, 0, -h * (0.12 + k * 0.1), -d * 0.02, m.gunmetal);
  // 전방 돌출 강철 파일 배럴 (건틀릿 아래) + 왕복 말뚝
  const barrelR = Math.min(w, h) * 0.2;
  m.cyl(barrelR, barrelR * 1.08, d * 0.55, 'z', 0, -h * 0.38, d * 0.16, m.gunmetal, m.root, 16);
  for (const z of [d * 0.02, d * 0.3]) m.cyl(barrelR * 1.2, barrelR * 1.2, d * 0.04, 'z', 0, -h * 0.38, z, m.brass, m.root, 16);
  const pile = new THREE.Group();
  pile.position.set(0, -h * 0.38, d * 0.3);
  pile.userData.restZ = pile.position.z;
  m.root.add(pile);
  m.movers.set('pile', pile);
  const shaft = m.cyl(barrelR * 0.55, barrelR * 0.55, d * 0.36, 'z', 0, 0, 0, m.titanium, pile, 12);
  shaft.name = 'PileShaft';
  const tip = new THREE.Mesh(new THREE.ConeGeometry(barrelR * 0.55, d * 0.1, 12), m.titanium);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = d * 0.23;
  pile.add(tip);
  m.box(w * 0.04, h * 0.02, d * 0.42, w * 0.2, -h * 0.29, d * 0.1, m.led);
  m.box(w * 0.04, h * 0.02, d * 0.42, -w * 0.2, -h * 0.29, d * 0.1, m.led);
  m.terminal(-w * 0.3, h * 0.5, -d * 0.36, 'y');
  m.terminal(w * 0.3, h * 0.5, -d * 0.36, 'y');
}

/** 결정적 의사난수 (파츠마다 같은 껍질 모양). */
export function partSeed(partId: ExosuitPartId): number {
  let h = 2166136261;
  for (let i = 0; i < partId.length; i++) h = Math.imul(h ^ partId.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 본체 바운딩 타원체 표면에 화산암 껍질 청크를 피보나치 구면 분포로 배치한다.
 * 청크 로컬 +z = 타원체 바깥 법선. 청크는 본체 좌표(같은 부모)에 붙는다.
 */
export function buildCrustChunks(model: RestoredPartModel, bench: RestorationBenchConfig): VolcanicCrustChunk[] {
  const n = bench.crustChunkCount;
  const rand = rng32(partSeed(model.partId));
  const a = (model.size[0] / 2) * bench.crustShellInflate;
  const b = (model.size[1] / 2) * bench.crustShellInflate;
  const c = (model.size[2] / 2) * bench.crustShellInflate;
  const radius = evaluateCrustChunkRadius(a, b, c, n, bench.crustCoverageScale, bench.crustCapMinY);
  const chunks: VolcanicCrustChunk[] = [];
  fibonacciSpherePoints(n, bench.crustCapMinY).forEach(([ux, uy, uz], i) => {
    const anchor = new THREE.Vector3(ux * a, uy * b, uz * c);
    const normal = new THREE.Vector3(ux / a, uy / b, uz / c).normalize();
    const shade = new THREE.Color('#3D3A36').lerp(new THREE.Color('#5A5650'), rand());
    chunks.push(new VolcanicCrustChunk({
      index: i,
      anchor,
      normal,
      radius: radius * (0.86 + rand() * 0.28),
      thickness: bench.crustThicknessRatio,
      color: shade,
      rand,
    }));
  });
  return chunks;
}
````

## src/Bunker/Restoration/RestorationViewHud.ts (신규)

````typescript
/**
 * Step 7 정밀 복원 시점 상단 다이제틱 안내 (팝업 창 아님: 화면 위 가운데 한 줄 + 진행 막대 + 알림 한 줄).
 * "껍질 제거율: XX% (마우스 드래그로 박리 / A·D 키로 회전)" — 정책 view가 'WorkbenchFocus'일 때만 보인다.
 * EventBus만 구독한다: GameStateChanged, RestorationBenchChanged, BunkerNotice.
 * (BunkerHud는 HumanFPS에서만 보이므로 복원 시점의 알림도 여기서 띄운다.)
 */
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { RestorationBenchChangedEvent } from '../../Core/Events/GameEvents.ts';
import type { Unsubscribe } from '../../Core/Events/Signal.ts';
import { GAME_STATE_POLICIES } from '../../Core/StateMachine/GameState.ts';
import type { GameState } from '../../Core/StateMachine/GameState.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { restorationStatusLine } from './PartRestorationBench.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;
const NOTICE_SEC = 2.4;

export class RestorationViewHud {
  readonly root: HTMLDivElement;
  private readonly line: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly fill: HTMLDivElement;
  private readonly notice: HTMLDivElement;
  private readonly unsubscribers: Unsubscribe[] = [];
  private noticeTimer = 0;
  private visibleByPolicy = false;
  private lastText = '';

  constructor(parent: HTMLElement, bus: GameEventBus, initialState: GameState) {
    this.root = document.createElement('div');
    this.root.className = 'restoration-hud';
    Object.assign(this.root.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '7', font: '600 15px/1.4 Consolas, "D2Coding", "Malgun Gothic", monospace', display: 'none' } satisfies Partial<CSSStyleDeclaration>);
    this.line = this.el(`position:absolute;left:50%;top:22px;transform:translateX(-50%);padding:6px 16px;white-space:nowrap;color:${WHITE};background:rgba(16,18,21,0.6);border-left:3px solid ${HEAT};letter-spacing:0.04em`);
    this.bar = this.el(`position:absolute;left:50%;top:60px;width:340px;height:5px;margin-left:-170px;background:rgba(240,248,255,0.15)`);
    this.fill = document.createElement('div');
    this.fill.style.cssText = `height:100%;width:0%;background:${HEAT};transition:width 0.12s`;
    this.bar.appendChild(this.fill);
    this.notice = this.el(`position:absolute;left:50%;top:76px;transform:translateX(-50%);white-space:nowrap;font-size:13px;color:${CYAN};text-shadow:0 1px 2px #000;opacity:0;transition:opacity 0.2s`);
    this.root.append(this.line, this.bar, this.notice);
    parent.appendChild(this.root);
    this.applyPolicy(initialState);
    this.unsubscribers.push(
      bus.subscribe('GameStateChanged', (e) => this.applyPolicy(e.current)),
      bus.subscribe('RestorationBenchChanged', (e) => this.render(e)),
      bus.subscribe('BunkerNotice', (e) => {
        this.notice.textContent = e.text;
        this.notice.style.color = e.tone === 'warn' ? HEAT : CYAN;
        this.notice.style.opacity = '1';
        this.noticeTimer = NOTICE_SEC;
      }),
    );
  }

  /** 지금 화면 위 한 줄 (검증·디버그). */
  get text(): string {
    return this.lastText;
  }

  get visible(): boolean {
    return this.visibleByPolicy;
  }

  update(dt: number): void {
    if (this.noticeTimer > 0) {
      this.noticeTimer -= dt;
      if (this.noticeTimer <= 0) this.notice.style.opacity = '0';
    }
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.root.remove();
  }

  private render(e: RestorationBenchChangedEvent): void {
    this.lastText = restorationStatusLine(e);
    this.line.textContent = this.lastText;
    const power = e.state === 'POWER_TEST' || e.state === 'COMPLETE_AND_PICKUP';
    this.line.style.borderLeftColor = power ? CYAN : HEAT;
    this.fill.style.background = power ? CYAN : HEAT;
    this.fill.style.width = `${Math.round((power ? 1 : e.strippedRatio) * 100)}%`;
    this.bar.style.display = e.state === 'STRIPPING' || power ? '' : 'none';
  }

  private applyPolicy(state: GameState): void {
    this.visibleByPolicy = GAME_STATE_POLICIES[state].view === 'WorkbenchFocus';
    this.root.style.display = this.visibleByPolicy ? '' : 'none';
  }

  private el(css: string): HTMLDivElement {
    const d = document.createElement('div');
    d.style.cssText = css;
    return d;
  }
}
````

## src/Bunker/Restoration/VolcanicCrustChunk.ts (신규)

````typescript
/**
 * Step 7 외부 화산암 껍질 청크 (VolcanicCrustChunk).
 * - 모양: 꼭짓점을 위치 해시로 흔든 12면체를 바깥 법선 방향으로 납작하게 눌러 만든 다면체 암석 판 (같은 위치 꼭짓점은 같이 움직여 틈이 없다).
 * - 재질: 굳은 화산 슬래그·현무암 (#3D3A36 ~ #5A5650, Roughness 0.92, Metallic 0.05)
 *   + 셰이더 주입 열기 균열 에미시브 유니폼 uHeatGlow (평소 0.0, 노즐 접촉 시 #FF4D1A로 급상승).
 *   균열 패턴은 청크 로컬 좌표의 세 방향 사인 격자 골짜기라 가장자리·틈부터 붉게 달아오른다.
 * - 수명: attached(본체에 붙음) → detached(Rapier 동적 강체, 바깥 임펄스, 트레이 위로 튀어 구름) → 페이드 아웃 → gone(강체·메시 제거).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { GROUPS_CRUST_CHUNK } from '../../Core/Physics/CollisionGroups.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export const CRUST_HEAT_HEX = VolcanicPaletteTokens.HeatDangerOrange.hex.min;

export interface CrustChunkSpec {
  readonly index: number;
  /** 본체 로컬 배치 중심 (타원체 표면). */
  readonly anchor: THREE.Vector3;
  /** 본체 로컬 바깥 법선. */
  readonly normal: THREE.Vector3;
  readonly radius: number;
  /** 두께 비율 (법선 방향 납작함). */
  readonly thickness: number;
  readonly color: THREE.Color;
  readonly rand: () => number;
}

export type CrustChunkPhase = 'attached' | 'detached' | 'gone';

export interface CrustDetachContext {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  /** 분리된 청크 메시를 옮길 부모 (벙커 루트) 와 그 월드 원점. */
  readonly parent: THREE.Object3D;
  readonly parentOrigin: THREE.Vector3;
  readonly massKg: number;
}

export class VolcanicCrustChunk {
  readonly index: number;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly material: THREE.MeshStandardMaterial;
  readonly anchor: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly radius: number;
  /** 노즐 체류로 쌓인 열 (초). */
  heatAccumulated = 0;
  private phaseValue: CrustChunkPhase = 'attached';
  private glow = 0;
  private body: RAPIER.RigidBody | null = null;
  private world: RAPIER.World | null = null;
  private age = 0;
  private parentOrigin = new THREE.Vector3();
  private readonly uniforms = { uHeatGlow: { value: 0 }, uHeatColor: { value: new THREE.Color(CRUST_HEAT_HEX) } };
  private readonly baseColor: THREE.Color;
  private detachImpulseValue = 0;

  constructor(spec: CrustChunkSpec) {
    this.index = spec.index;
    this.anchor = spec.anchor.clone();
    this.normal = spec.normal.clone().normalize();
    this.radius = spec.radius;
    this.baseColor = spec.color.clone();
    this.material = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.92, metalness: 0.05, flatShading: true });
    const uniforms = this.uniforms;
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uHeatGlow = uniforms.uHeatGlow;
      shader.uniforms.uHeatColor = uniforms.uHeatColor;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCrustLocal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrustLocal = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uHeatGlow;\nuniform vec3 uHeatColor;\nvarying vec3 vCrustLocal;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            // 세 방향 사인 격자 골짜기 = 균열선. 열이 오를수록 선이 굵어지고, 거의 다 달면 면 전체가 달아오른다.
            vec3 p = vCrustLocal * 26.0;
            float c1 = abs(sin(p.x * 1.3 + p.y * 0.7));
            float c2 = abs(sin(p.y * 1.1 - p.z * 0.9 + 1.7));
            float c3 = abs(sin(p.z * 1.2 + p.x * 0.8 + 3.1));
            float crack = 1.0 - smoothstep(0.0, 0.12 + 0.35 * uHeatGlow, min(c1, min(c2, c3)));
            float body = smoothstep(0.55, 1.0, uHeatGlow) * 0.55;
            totalEmissiveRadiance += uHeatColor * uHeatGlow * (crack * 2.6 + body);
          }`,
        );
    };
    this.material.customProgramCacheKey = () => 'VolcanicCrustChunk';
    this.mesh = new THREE.Mesh(buildRockPlate(spec.radius, spec.thickness, spec.rand), this.material);
    this.mesh.name = `CrustChunk_${spec.index}`;
    this.mesh.position.copy(this.anchor);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.normal);
    this.mesh.rotateZ(spec.rand() * Math.PI * 2);
  }

  get phase(): CrustChunkPhase {
    return this.phaseValue;
  }

  get isAttached(): boolean {
    return this.phaseValue === 'attached';
  }

  /** 열기 균열 발광 (0~1) = 셰이더 uHeatGlow. */
  get heatGlow(): number {
    return this.glow;
  }

  get rigidBody(): RAPIER.RigidBody | null {
    return this.body;
  }

  get detachAge(): number {
    return this.age;
  }

  get detachImpulse(): number {
    return this.detachImpulseValue;
  }

  get opacity(): number {
    return this.material.transparent ? this.material.opacity : 1;
  }

  /** 열 누적에 맞춰 발광을 올린다 (붙어 있을 때). */
  setHeatGlow(glow01: number): void {
    this.glow = Math.max(0, Math.min(1, glow01));
    this.uniforms.uHeatGlow.value = this.glow;
    // 달아오르면 표면색도 그을린 적갈색 쪽으로 살짝 (셰이더 없이도 보이는 단서)
    this.material.color.copy(this.baseColor).lerp(new THREE.Color('#5A2A1A'), this.glow * 0.45);
  }

  /** 본체 표면의 월드 법선 (카메라를 향한 면인지 판정용). */
  worldNormal(out: THREE.Vector3): THREE.Vector3 {
    const parent = this.mesh.parent;
    out.copy(this.normal);
    if (parent) out.transformDirection(parent.matrixWorld);
    return out;
  }

  /**
   * 본체에서 떼어 Rapier 동적 강체로 바꾼다: 지금 월드 위치·회전 그대로, 바깥(+위) 방향 임펄스(N·s).
   * 콜라이더는 청크 꼭짓점의 볼록 껍질(월드 크기), 실패하면 구로 대신한다.
   */
  detach(ctx: CrustDetachContext, impulseDir: THREE.Vector3, impulse: number): void {
    if (this.phaseValue !== 'attached') return;
    const R = ctx.rapier;
    this.mesh.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    this.mesh.matrixWorld.decompose(pos, quat, scale);
    this.world = ctx.world;
    this.parentOrigin.copy(ctx.parentOrigin);
    const body = ctx.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        .setLinearDamping(0.35)
        .setAngularDamping(0.6)
        .setCcdEnabled(true),
    );
    const positions = this.mesh.geometry.getAttribute('position');
    const hull = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      hull[i * 3] = positions.getX(i) * scale.x;
      hull[i * 3 + 1] = positions.getY(i) * scale.y;
      hull[i * 3 + 2] = positions.getZ(i) * scale.z;
    }
    const desc = R.ColliderDesc.convexHull(hull) ?? R.ColliderDesc.ball(this.radius * Math.max(scale.x, scale.y, scale.z) * 0.6);
    const collider = ctx.world.createCollider(desc.setFriction(0.85).setRestitution(0.25).setCollisionGroups(GROUPS_CRUST_CHUNK).setSolverGroups(GROUPS_CRUST_CHUNK), body);
    // 질량은 설정값으로 고정 (모양과 무관하게 같은 임펄스 = 같은 튐)
    collider.setMass(ctx.massKg);
    // 질량 속성은 다음 스텝에서야 다시 계산되므로, 임펄스 J를 설정 질량으로 직접 속도로 바꾼다: v = J / m
    const dir = impulseDir.clone().normalize();
    const speed = impulse / ctx.massKg;
    body.setLinvel({ x: dir.x * speed, y: dir.y * speed, z: dir.z * speed }, true);
    body.setAngvel({ x: (dir.z + 0.3) * speed * 3, y: speed * 1.5, z: -(dir.x + 0.2) * speed * 3 }, true);
    this.body = body;
    this.detachImpulseValue = impulse;
    this.mesh.removeFromParent();
    ctx.parent.add(this.mesh);
    this.mesh.scale.copy(scale);
    this.phaseValue = 'detached';
    this.age = 0;
    this.heatAccumulated = 0;
    this.setHeatGlow(Math.max(this.glow, 0.85));
    this.syncFromBody();
  }

  /** 분리 후 매 프레임: 강체 → 메시, 식으면서 발광이 줄고, 수명 끝 fadeOut초 동안 투명해진 뒤 사라진다. */
  update(dt: number, lifetimeSec: number, fadeOutSec: number, glowDecayPerSec: number): void {
    if (this.phaseValue === 'attached') {
      return;
    }
    if (this.phaseValue === 'gone') return;
    this.age += dt;
    this.syncFromBody();
    this.setHeatGlow(this.glow - glowDecayPerSec * dt);
    const fadeStart = lifetimeSec - fadeOutSec;
    if (this.age >= fadeStart) {
      this.material.transparent = true;
      this.material.depthWrite = false;
      this.material.opacity = Math.max(0, 1 - (this.age - fadeStart) / fadeOutSec);
    }
    if (this.age >= lifetimeSec) this.remove();
  }

  /** 강체와 메시를 모두 치운다 (gone). */
  remove(): void {
    if (this.body && this.world) this.world.removeRigidBody(this.body);
    this.body = null;
    this.mesh.removeFromParent();
    this.phaseValue = 'gone';
  }

  dispose(): void {
    this.remove();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }

  private syncFromBody(): void {
    if (!this.body) return;
    const t = this.body.translation();
    const r = this.body.rotation();
    this.mesh.position.set(t.x - this.parentOrigin.x, t.y - this.parentOrigin.y, t.z - this.parentOrigin.z);
    this.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}

/** 위치 해시로 꼭짓점을 흔든 납작한 12면체 (로컬 +z = 바깥 법선). */
function buildRockPlate(radius: number, thickness: number, rand: () => number): THREE.BufferGeometry {
  const geometry = new THREE.DodecahedronGeometry(1, 0);
  const pos = geometry.getAttribute('position');
  const jitter = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let j = jitter.get(key);
    if (!j) {
      j = [0.82 + rand() * 0.36, 0.82 + rand() * 0.36, 0.7 + rand() * 0.6];
      jitter.set(key, j);
    }
    // 안쪽 면(−z)은 본체 쪽으로 덜 튀어나오게 눌러 판처럼
    const inward = z < 0 ? 0.45 : 1;
    pos.setXYZ(i, x * radius * j[0], y * radius * j[1], z * radius * thickness * j[2] * inward);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
````

## src/Core/Formulas/RestorationFormulas.ts (신규)

````typescript
/**
 * Step 7 파츠 복원·도크 장착 수식 (사전 계산 테이블 없음, 모두 런타임 계산).
 *  - 피보나치 구면 분포: i번째 점 y = 1 − 2(i + 0.5)/n, 반지름 √(1 − y²), 경도 = i × 황금각(π(3 − √5))
 *  - 타원체 표면적 근사 (Knud Thomsen, p = 1.6075): 4π((aᵖbᵖ + aᵖcᵖ + bᵖcᵖ)/3)^(1/p)
 *  - 청크 하나가 덮어야 할 반지름: √(표면적 / (π·n)) × coverageScale
 *  - 제거율 = 제거 청크 / 전체 청크, 자동 마무리 = 제거율 ≥ autoFinishStrippedRatio
 *  - 열선 체류: heat += dt (노즐 반경 안 + 카메라를 향한 면), heat ≥ stripHeatDwellSec 이면 분리
 *  - 분리 임펄스 = min + (max − min) × u  (u = 시드 난수 0~1)
 *  - 점퍼 케이블 포물선: P(t) = lerp(A, B, t) + up × 4h·t(1 − t)
 *  - 2관절 정비 암 IK (코사인 법칙): 팔꿈치 내각 = acos((L1² + L2² − d²) / 2L1L2)
 */

/** 단위 구면 위 n개 균일 분포 점 (피보나치 격자). */
export function fibonacciSpherePoints(n: number, minY = -1): Array<[number, number, number]> {
  if (!Number.isInteger(n) || n <= 0) throw new RangeError(`점 개수는 양의 정수여야 합니다: ${n}`);
  if (!(minY >= -1 && minY < 1)) throw new RangeError(`아래 한계 y는 −1 이상 1 미만이어야 합니다: ${minY}`);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const out: Array<[number, number, number]> = [];
  // 구면 띠 [minY, 1]의 면적은 높이에 비례하므로 y를 균등 간격으로 두면 띠 위에서도 고르게 퍼진다 (minY = −1이면 구 전체)
  for (let i = 0; i < n; i++) {
    const y = 1 - ((1 - minY) * (i + 0.5)) / n;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = golden * i;
    out.push([Math.cos(theta) * r, y, Math.sin(theta) * r]);
  }
  return out;
}

/** 반축 a, b, c 타원체의 표면적 근사. */
export function ellipsoidSurfaceArea(a: number, b: number, c: number): number {
  const p = 1.6075;
  const ap = Math.pow(a, p);
  const bp = Math.pow(b, p);
  const cp = Math.pow(c, p);
  return 4 * Math.PI * Math.pow((ap * bp + ap * cp + bp * cp) / 3, 1 / p);
}

/** 청크 n개가 타원체 표면을 덮도록 하는 청크 반지름. */
export function evaluateCrustChunkRadius(a: number, b: number, c: number, count: number, coverageScale: number, minY = -1): number {
  // 덮는 면적 = 타원체 표면적 × 구면 띠 비율 (1 − minY) / 2
  const area = ellipsoidSurfaceArea(a, b, c) * ((1 - minY) / 2);
  return Math.sqrt(area / (Math.PI * count)) * coverageScale;
}

export function evaluateStrippedRatio(removedChunks: number, totalChunks: number): number {
  if (totalChunks <= 0) return 1;
  return Math.max(0, Math.min(1, removedChunks / totalChunks));
}

/** 90% 규칙: 제거율이 임계 비율 이상이면 남은 청크를 한 번에 털어 낸다. */
export function shouldAutoFinishStripping(removedChunks: number, totalChunks: number, autoFinishRatio: number): boolean {
  return evaluateStrippedRatio(removedChunks, totalChunks) >= autoFinishRatio - 1e-9;
}

/** 열선 체류 누적 (반경 안일 때만 증가, 밖이면 그대로). 분리 여부를 함께 돌려준다. */
export function accumulateStripHeat(heat: number, dt: number, inBrush: boolean, dwellSec: number): { heat: number; detach: boolean } {
  const next = inBrush ? heat + Math.max(0, dt) : heat;
  return { heat: next, detach: next >= dwellSec };
}

/** 분리 임펄스 크기 (N·s). */
export function evaluateChunkImpulse(min: number, max: number, u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return min + (max - min) * t;
}

/** 점퍼 케이블 포물선 위 한 점 (out = [x, y, z]). */
export function parabolicArcPoint(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  heightMeters: number,
  t: number,
): [number, number, number] {
  const u = Math.max(0, Math.min(1, t));
  const lift = 4 * heightMeters * u * (1 - u);
  return [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u + lift, from[2] + (to[2] - from[2]) * u];
}

/**
 * 2관절 IK: 어깨에서 목표까지 거리 d에 대해
 *  - shoulderOffset: 어깨→목표 직선에서 위팔이 벌어지는 각
 *  - elbowBend: 위팔 연장선 대비 아래팔이 꺾이는 각 (0 = 일직선)
 * 닿지 않는 거리는 도달 범위로 잘라 쓴다 (reachable = false).
 */
export function solveTwoBoneIk(upper: number, fore: number, distance: number): { shoulderOffset: number; elbowBend: number; reachable: boolean } {
  const maxReach = upper + fore - 1e-6;
  const minReach = Math.abs(upper - fore) + 1e-6;
  const d = Math.max(minReach, Math.min(maxReach, distance));
  const cosShoulder = (upper * upper + d * d - fore * fore) / (2 * upper * d);
  const cosElbow = (upper * upper + fore * fore - d * d) / (2 * upper * fore);
  const shoulderOffset = Math.acos(Math.max(-1, Math.min(1, cosShoulder)));
  const elbowInterior = Math.acos(Math.max(-1, Math.min(1, cosElbow)));
  return { shoulderOffset, elbowBend: Math.PI - elbowInterior, reachable: distance <= upper + fore && distance >= Math.abs(upper - fore) };
}
````

## src/Data/Configs/PartRestorationConfig.ts (신규)

````typescript
/**
 * Step 7 파츠 복원대(10초 수동 박리 의식) + 중앙 엑소슈트 조립 도크 물리 장착 설정 (part_restoration.config.json).
 * 명세 스키마(bench / powerTest / assemblyDock) 그대로에, 연출·조작 값(작업대 방향·바이스·턴테이블·노즐·청크 질량·
 * 홀로그램·정비 암 관절 길이·오디오 세기)을 덧붙였다. 런타임 코드는 숫자를 직접 쓰지 않고 모두 여기서 읽는다.
 * 교차 검증:
 *  - partSlots가 파츠 5종을 정확히 한 번씩 덮고, totalRequiredParts가 파츠 수(5)와 같은지
 *  - 자동 마무리 임계 비율이 (0, 1] 안이고, 청크 수로 셌을 때 마지막 1개 이상이 실제로 "자동" 탈락하는지
 *  - 임펄스 최소 ≤ 최대, 페이드 아웃이 청크 수명 안에 들어가는지
 *  - 정비 암 두 마디 길이로 모든 슬롯에 손이 닿는지 (2관절 IK 도달 범위)
 */
import { ALL_EXOSUIT_PARTS } from '../Enums/index.ts';
import type { ExosuitPartId } from '../Enums/index.ts';
import type { Vec3Tuple } from './BunkerHangarConfig.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import rawRestoration from './part_restoration.config.json' with { type: 'json' };

export interface RestorationBenchConfig {
  readonly cameraFocusDurationSec: number;
  /** 턴테이블 윗면 중심 기준, 작업대 로컬(+z = 작업대 앞면 = 사람 쪽) 카메라 위치. */
  readonly cameraFocusOffset: Vec3Tuple;
  readonly turntableRotateSpeedRadPerSec: number;
  readonly crustChunkCount: number;
  readonly stripHeatDwellSec: number;
  readonly autoFinishStrippedRatio: number;
  readonly nozzleBrushRadiusMeters: number;
  readonly chunkDetachImpulseMin: number;
  readonly chunkDetachImpulseMax: number;
  readonly chunkLifetimeSec: number;
  /** 작업대 앞면(로컬 +z)이 격납고 중앙(월드 +x)을 보도록 돌리는 각도. */
  readonly benchYawDeg: number;
  readonly cameraFocusFovDeg: number;
  /** 포커스 카메라가 바라보는 점: 턴테이블 윗면 중심 위 높이. */
  readonly cameraLookHeightMeters: number;
  readonly viseClampDurationSec: number;
  readonly viseOpenHalfGapMeters: number;
  readonly viseGripMarginMeters: number;
  readonly turntableRadiusMeters: number;
  readonly turntableHeightMeters: number;
  readonly rightDragRadPerPixel: number;
  /** 작업대 위에서 파츠 가장 긴 변을 이 길이로 맞춘다 (도크 장착 크기 → 작업대 크기). */
  readonly partBenchFitMeters: number;
  /** 피보나치 구면 16청크가 표면을 빈틈없이 덮도록 키우는 배율. */
  readonly crustCoverageScale: number;
  readonly crustShellInflate: number;
  readonly crustThicknessRatio: number;
  /** 껍질 분포 아래 한계 (단위구 y, 턴테이블 받침에 닿는 바닥 캡은 제외 → 카메라에서 모두 닿는다). */
  readonly crustCapMinY: number;
  readonly chunkMassKg: number;
  readonly chunkFadeOutSec: number;
  readonly heatGlowDecayPerSec: number;
  readonly nozzleHoverMeters: number;
  readonly nozzleFollowLambda: number;
  readonly autoFinishStaggerSec: number;
  readonly trayLipHeightMeters: number;
  /** 분리 임펄스 방향의 수평(바깥 법선) 성분 비율 — 위로 튀어 트레이 안에 떨어지게. */
  readonly chunkOutwardRatio: number;
}

export interface PowerTestConfig {
  readonly clampSnapDurationSec: number;
  readonly spinUpDurationSec: number;
  readonly completeChimeDelaySec: number;
  readonly highlightPulseHz: number;
  readonly cableArcHeightMeters: number;
  readonly toggleThrowDeg: number;
  readonly ledPoweredEmissive: number;
  readonly viseReleaseDurationSec: number;
  readonly pickupDelaySec: number;
}

export interface DockPartSlotConfig {
  readonly partId: ExosuitPartId;
  /** 도크 발판 윗면 중심 기준, 엑소슈트 로컬(+z = 엑소슈트 정면) 장착 중심. */
  readonly localPos: Vec3Tuple;
  /** 장착 파츠 바운딩 크기 (m) = 절차적 내부 본체의 실제 크기. */
  readonly scale: Vec3Tuple;
}

export interface AssemblyDockConfig {
  readonly mountSnapDurationSec: number;
  readonly wrenchTightenDurationSec: number;
  readonly totalRequiredParts: number;
  readonly partSlots: readonly DockPartSlotConfig[];
  readonly interactionRadiusMeters: number;
  readonly hologramPulseHz: number;
  readonly hologramOpacityRange: readonly [number, number];
  readonly wrenchSwingDurationSec: number;
  readonly wrenchRetractDurationSec: number;
  readonly wrenchSpinRevPerSec: number;
  /** 엑소슈트 로컬 정비 암 어깨 위치 (도크 측면 기둥 꼭대기). */
  readonly wrenchArmBase: Vec3Tuple;
  readonly wrenchUpperArmMeters: number;
  readonly wrenchForearmMeters: number;
  readonly sparkBurstCount: number;
  readonly ignitionCoverOpenDurationSec: number;
  readonly completeChimeDelaySec: number;
}

export interface RestorationAudioConfig {
  readonly viseGain: number;
  readonly sizzleGain: number;
  readonly crackGain: number;
  readonly sparkGain: number;
  readonly powerUpGain: number;
  readonly wrenchGain: number;
  readonly chimeGain: number;
}

export interface PartRestorationConfig {
  readonly bench: RestorationBenchConfig;
  readonly powerTest: PowerTestConfig;
  readonly assemblyDock: AssemblyDockConfig;
  readonly audio: RestorationAudioConfig;
}

type Json = unknown;

/** 자동 마무리가 발동하는 제거 청크 수: ceil(임계 비율 × 청크 수). */
export function autoFinishChunkThreshold(chunkCount: number, ratio: number): number {
  return Math.ceil(ratio * chunkCount - 1e-9);
}

export function parsePartRestorationConfig(raw: Json): PartRestorationConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, 'part_restoration');
  const pos = (value: Json, path: string) => v.positive(value, path);
  const vec3 = (value: Json, path: string): Vec3Tuple => {
    const a = v.array(value, path);
    if (a.length !== 3) v.issues.push(`${path}: [x, y, z] 세 값이어야 합니다`);
    return [v.number(a[0], `${path}[0]`), v.number(a[1], `${path}[1]`), v.number(a[2], `${path}[2]`)];
  };

  const b = v.section(r.bench, 'bench');
  const chunkCount = v.number(b.crustChunkCount, 'bench.crustChunkCount', 4, 64);
  if (!Number.isInteger(chunkCount)) v.issues.push('bench.crustChunkCount: 정수여야 합니다');
  const bench: RestorationBenchConfig = {
    cameraFocusDurationSec: pos(b.cameraFocusDurationSec, 'bench.cameraFocusDurationSec'),
    cameraFocusOffset: vec3(b.cameraFocusOffset, 'bench.cameraFocusOffset'),
    turntableRotateSpeedRadPerSec: pos(b.turntableRotateSpeedRadPerSec, 'bench.turntableRotateSpeedRadPerSec'),
    crustChunkCount: chunkCount,
    stripHeatDwellSec: pos(b.stripHeatDwellSec, 'bench.stripHeatDwellSec'),
    autoFinishStrippedRatio: v.number(b.autoFinishStrippedRatio, 'bench.autoFinishStrippedRatio', 0.01, 0.99),
    nozzleBrushRadiusMeters: pos(b.nozzleBrushRadiusMeters, 'bench.nozzleBrushRadiusMeters'),
    chunkDetachImpulseMin: pos(b.chunkDetachImpulseMin, 'bench.chunkDetachImpulseMin'),
    chunkDetachImpulseMax: pos(b.chunkDetachImpulseMax, 'bench.chunkDetachImpulseMax'),
    chunkLifetimeSec: pos(b.chunkLifetimeSec, 'bench.chunkLifetimeSec'),
    benchYawDeg: v.number(b.benchYawDeg, 'bench.benchYawDeg', -360, 360),
    cameraFocusFovDeg: v.number(b.cameraFocusFovDeg, 'bench.cameraFocusFovDeg', 20, 100),
    cameraLookHeightMeters: v.number(b.cameraLookHeightMeters, 'bench.cameraLookHeightMeters', 0, 1),
    viseClampDurationSec: pos(b.viseClampDurationSec, 'bench.viseClampDurationSec'),
    viseOpenHalfGapMeters: pos(b.viseOpenHalfGapMeters, 'bench.viseOpenHalfGapMeters'),
    viseGripMarginMeters: v.number(b.viseGripMarginMeters, 'bench.viseGripMarginMeters', 0, 0.1),
    turntableRadiusMeters: pos(b.turntableRadiusMeters, 'bench.turntableRadiusMeters'),
    turntableHeightMeters: pos(b.turntableHeightMeters, 'bench.turntableHeightMeters'),
    rightDragRadPerPixel: pos(b.rightDragRadPerPixel, 'bench.rightDragRadPerPixel'),
    partBenchFitMeters: pos(b.partBenchFitMeters, 'bench.partBenchFitMeters'),
    crustCoverageScale: v.number(b.crustCoverageScale, 'bench.crustCoverageScale', 0.5, 3),
    crustShellInflate: v.number(b.crustShellInflate, 'bench.crustShellInflate', 1, 2),
    crustThicknessRatio: v.number(b.crustThicknessRatio, 'bench.crustThicknessRatio', 0.1, 1),
    crustCapMinY: v.number(b.crustCapMinY, 'bench.crustCapMinY', -1, 0.5),
    chunkMassKg: pos(b.chunkMassKg, 'bench.chunkMassKg'),
    chunkFadeOutSec: pos(b.chunkFadeOutSec, 'bench.chunkFadeOutSec'),
    heatGlowDecayPerSec: pos(b.heatGlowDecayPerSec, 'bench.heatGlowDecayPerSec'),
    nozzleHoverMeters: v.number(b.nozzleHoverMeters, 'bench.nozzleHoverMeters', 0, 0.3),
    nozzleFollowLambda: pos(b.nozzleFollowLambda, 'bench.nozzleFollowLambda'),
    autoFinishStaggerSec: v.number(b.autoFinishStaggerSec, 'bench.autoFinishStaggerSec', 0, 0.5),
    trayLipHeightMeters: pos(b.trayLipHeightMeters, 'bench.trayLipHeightMeters'),
    chunkOutwardRatio: v.number(b.chunkOutwardRatio, 'bench.chunkOutwardRatio', 0, 2),
  };

  const p = v.section(r.powerTest, 'powerTest');
  const powerTest: PowerTestConfig = {
    clampSnapDurationSec: pos(p.clampSnapDurationSec, 'powerTest.clampSnapDurationSec'),
    spinUpDurationSec: pos(p.spinUpDurationSec, 'powerTest.spinUpDurationSec'),
    completeChimeDelaySec: v.number(p.completeChimeDelaySec, 'powerTest.completeChimeDelaySec', 0, 5),
    highlightPulseHz: pos(p.highlightPulseHz, 'powerTest.highlightPulseHz'),
    cableArcHeightMeters: v.number(p.cableArcHeightMeters, 'powerTest.cableArcHeightMeters', 0, 1),
    toggleThrowDeg: v.number(p.toggleThrowDeg, 'powerTest.toggleThrowDeg', 10, 120),
    ledPoweredEmissive: pos(p.ledPoweredEmissive, 'powerTest.ledPoweredEmissive'),
    viseReleaseDurationSec: pos(p.viseReleaseDurationSec, 'powerTest.viseReleaseDurationSec'),
    pickupDelaySec: v.number(p.pickupDelaySec, 'powerTest.pickupDelaySec', 0, 2),
  };

  const d = v.section(r.assemblyDock, 'assemblyDock');
  const partSlots = v.array(d.partSlots, 'assemblyDock.partSlots').map((item, i): DockPartSlotConfig => {
    const path = `assemblyDock.partSlots[${i}]`;
    const s = v.section(item, path);
    const partId = v.string(s.partId, `${path}.partId`);
    if (!(ALL_EXOSUIT_PARTS as readonly string[]).includes(partId)) v.issues.push(`${path}.partId: 알 수 없는 파츠 ${partId}`);
    const scale = vec3(s.scale, `${path}.scale`);
    scale.forEach((n, k) => {
      if (n <= 0) v.issues.push(`${path}.scale[${k}]: 0보다 커야 합니다`);
    });
    return { partId: partId as ExosuitPartId, localPos: vec3(s.localPos, `${path}.localPos`), scale };
  });
  const assemblyDock: AssemblyDockConfig = {
    mountSnapDurationSec: pos(d.mountSnapDurationSec, 'assemblyDock.mountSnapDurationSec'),
    wrenchTightenDurationSec: pos(d.wrenchTightenDurationSec, 'assemblyDock.wrenchTightenDurationSec'),
    totalRequiredParts: v.number(d.totalRequiredParts, 'assemblyDock.totalRequiredParts', 1, 16),
    partSlots,
    interactionRadiusMeters: pos(d.interactionRadiusMeters, 'assemblyDock.interactionRadiusMeters'),
    hologramPulseHz: pos(d.hologramPulseHz, 'assemblyDock.hologramPulseHz'),
    hologramOpacityRange: v.range(d.hologramOpacityRange, 'assemblyDock.hologramOpacityRange'),
    wrenchSwingDurationSec: pos(d.wrenchSwingDurationSec, 'assemblyDock.wrenchSwingDurationSec'),
    wrenchRetractDurationSec: pos(d.wrenchRetractDurationSec, 'assemblyDock.wrenchRetractDurationSec'),
    wrenchSpinRevPerSec: pos(d.wrenchSpinRevPerSec, 'assemblyDock.wrenchSpinRevPerSec'),
    wrenchArmBase: vec3(d.wrenchArmBase, 'assemblyDock.wrenchArmBase'),
    wrenchUpperArmMeters: pos(d.wrenchUpperArmMeters, 'assemblyDock.wrenchUpperArmMeters'),
    wrenchForearmMeters: pos(d.wrenchForearmMeters, 'assemblyDock.wrenchForearmMeters'),
    sparkBurstCount: v.number(d.sparkBurstCount, 'assemblyDock.sparkBurstCount', 1, 400),
    ignitionCoverOpenDurationSec: pos(d.ignitionCoverOpenDurationSec, 'assemblyDock.ignitionCoverOpenDurationSec'),
    completeChimeDelaySec: v.number(d.completeChimeDelaySec, 'assemblyDock.completeChimeDelaySec', 0, 5),
  };

  const a = v.section(r.audio, 'audio');
  const gain = (key: keyof RestorationAudioConfig) => v.number(a[key], `audio.${key}`, 0, 2);
  const audio: RestorationAudioConfig = {
    viseGain: gain('viseGain'),
    sizzleGain: gain('sizzleGain'),
    crackGain: gain('crackGain'),
    sparkGain: gain('sparkGain'),
    powerUpGain: gain('powerUpGain'),
    wrenchGain: gain('wrenchGain'),
    chimeGain: gain('chimeGain'),
  };

  // ── 교차 규칙 ──
  if (bench.chunkDetachImpulseMin > bench.chunkDetachImpulseMax) v.issues.push('bench: chunkDetachImpulseMin ≤ chunkDetachImpulseMax여야 합니다');
  if (bench.chunkFadeOutSec >= bench.chunkLifetimeSec) v.issues.push('bench: chunkFadeOutSec는 chunkLifetimeSec보다 짧아야 합니다');
  const threshold = autoFinishChunkThreshold(bench.crustChunkCount, bench.autoFinishStrippedRatio);
  if (threshold >= bench.crustChunkCount) {
    v.issues.push(`bench.autoFinishStrippedRatio: 청크 ${bench.crustChunkCount}개 기준 자동 마무리로 남는 청크가 0개입니다 (임계 ${threshold}개)`);
  }
  if (bench.viseOpenHalfGapMeters <= bench.partBenchFitMeters / 2) v.issues.push('bench.viseOpenHalfGapMeters: 열린 바이스가 작업대 파츠(partBenchFitMeters/2)보다 넓어야 합니다');
  if (assemblyDock.totalRequiredParts !== ALL_EXOSUIT_PARTS.length) v.issues.push(`assemblyDock.totalRequiredParts: 파츠 ${ALL_EXOSUIT_PARTS.length}종과 같아야 합니다 (현재 ${assemblyDock.totalRequiredParts})`);
  const seen = new Set<string>();
  for (const slot of partSlots) {
    if (seen.has(slot.partId)) v.issues.push(`assemblyDock.partSlots: ${slot.partId} 중복`);
    seen.add(slot.partId);
    const [bx, by, bz] = assemblyDock.wrenchArmBase;
    const [px, py, pz] = dockBoltPoint(slot);
    const reach = Math.hypot(px - bx, py - by, pz - bz);
    const maxReach = assemblyDock.wrenchUpperArmMeters + assemblyDock.wrenchForearmMeters;
    const minReach = Math.abs(assemblyDock.wrenchUpperArmMeters - assemblyDock.wrenchForearmMeters);
    if (reach > maxReach * 0.98 || reach < minReach) v.issues.push(`assemblyDock: 정비 암이 ${slot.partId} 슬롯(거리 ${reach.toFixed(2)}m)에 닿지 않습니다 (도달 ${minReach.toFixed(2)}~${maxReach.toFixed(2)}m)`);
  }
  for (const id of ALL_EXOSUIT_PARTS) if (!seen.has(id)) v.issues.push(`assemblyDock.partSlots: 파츠 ${id} 슬롯이 없습니다 (장착 불능)`);
  const [o0, o1] = assemblyDock.hologramOpacityRange;
  if (o0 < 0 || o1 > 1) v.issues.push('assemblyDock.hologramOpacityRange: 0~1 범위여야 합니다');

  v.finish('part_restoration.config.json');
  return deepFreeze({ bench, powerTest, assemblyDock, audio });
}

let cached: PartRestorationConfig | null = null;

export function loadPartRestorationConfig(): PartRestorationConfig {
  cached ??= parsePartRestorationConfig(rawRestoration);
  return cached;
}

/** 정비 암 렌치 헤드가 볼트를 조이는 점: 슬롯 중심에서 정비 암 쪽(+x) 측면. */
export function dockBoltPoint(slot: DockPartSlotConfig): Vec3Tuple {
  return [slot.localPos[0] + slot.scale[0] / 2 + 0.02, slot.localPos[1], slot.localPos[2]];
}

export function findDockSlot(config: PartRestorationConfig, partId: ExosuitPartId): DockPartSlotConfig {
  const slot = config.assemblyDock.partSlots.find((s) => s.partId === partId);
  if (!slot) throw new Error(`도크 슬롯이 없습니다: ${partId}`);
  return slot;
}
````

## src/Data/Configs/part_restoration.config.json (신규)

````json
{
  "bench": {
    "cameraFocusDurationSec": 0.45,
    "cameraFocusOffset": [0.0, 0.58, 0.72],
    "turntableRotateSpeedRadPerSec": 2.4,
    "crustChunkCount": 16,
    "stripHeatDwellSec": 0.09,
    "autoFinishStrippedRatio": 0.90,
    "nozzleBrushRadiusMeters": 0.085,
    "chunkDetachImpulseMin": 1.4,
    "chunkDetachImpulseMax": 2.8,
    "chunkLifetimeSec": 1.4,

    "benchYawDeg": 90,
    "cameraFocusFovDeg": 52,
    "cameraLookHeightMeters": 0.2,
    "viseClampDurationSec": 0.3,
    "viseOpenHalfGapMeters": 0.36,
    "viseGripMarginMeters": 0.012,
    "turntableRadiusMeters": 0.3,
    "turntableHeightMeters": 0.05,
    "rightDragRadPerPixel": 0.009,
    "partBenchFitMeters": 0.44,
    "crustCoverageScale": 1.38,
    "crustShellInflate": 1.06,
    "crustThicknessRatio": 0.42,
    "crustCapMinY": -0.55,
    "chunkMassKg": 0.9,
    "chunkFadeOutSec": 0.35,
    "heatGlowDecayPerSec": 1.6,
    "nozzleHoverMeters": 0.035,
    "nozzleFollowLambda": 26,
    "autoFinishStaggerSec": 0.035,
    "trayLipHeightMeters": 0.07,
    "chunkOutwardRatio": 0.2
  },
  "powerTest": {
    "clampSnapDurationSec": 0.28,
    "spinUpDurationSec": 0.85,
    "completeChimeDelaySec": 0.2,

    "highlightPulseHz": 2.2,
    "cableArcHeightMeters": 0.2,
    "toggleThrowDeg": 68,
    "ledPoweredEmissive": 2.5,
    "viseReleaseDurationSec": 0.3,
    "pickupDelaySec": 0.15
  },
  "assemblyDock": {
    "mountSnapDurationSec": 0.4,
    "wrenchTightenDurationSec": 0.65,
    "totalRequiredParts": 5,
    "partSlots": [
      { "partId": "Legs", "localPos": [0.0, 0.65, 0.0], "scale": [0.42, 0.85, 0.35] },
      { "partId": "ChestArmor", "localPos": [0.0, 1.42, 0.04], "scale": [0.58, 0.55, 0.38] },
      { "partId": "OxygenBackpack", "localPos": [0.0, 1.45, -0.26], "scale": [0.44, 0.52, 0.24] },
      { "partId": "HelmetVisor", "localPos": [0.0, 1.88, 0.02], "scale": [0.30, 0.32, 0.32] },
      { "partId": "PileBunkerArm", "localPos": [0.44, 1.28, 0.14], "scale": [0.24, 0.78, 0.48] }
    ],

    "interactionRadiusMeters": 2.6,
    "hologramPulseHz": 1.4,
    "hologramOpacityRange": [0.16, 0.42],
    "wrenchSwingDurationSec": 0.3,
    "wrenchRetractDurationSec": 0.4,
    "wrenchSpinRevPerSec": 12,
    "wrenchArmBase": [1.55, 2.55, 0.35],
    "wrenchUpperArmMeters": 1.3,
    "wrenchForearmMeters": 1.2,
    "sparkBurstCount": 48,
    "ignitionCoverOpenDurationSec": 0.8,
    "completeChimeDelaySec": 0.25
  },
  "audio": {
    "viseGain": 0.5,
    "sizzleGain": 0.32,
    "crackGain": 0.55,
    "sparkGain": 0.45,
    "powerUpGain": 0.42,
    "wrenchGain": 0.55,
    "chimeGain": 0.36
  }
}
````

## src/Debug/Step7RestorationHarness.ts (신규)

````typescript
/**
 * Step 7 파츠 복원대 · 조립 도크 디버그 하네스.
 * 자동 점검용 API: window.__volcano.restoration
 * 디버그 키 (BUNKER_FPS에서만):
 *  4 석화 파츠 5종을 모두 물리 회수함에 스폰 (필드 → 드론 화물 → 회수함 수명 주기 그대로)
 *  - 파츠 복원대 앞으로 순간이동 (작업대를 바라본다)
 *  = 중앙 엑소슈트 조립 도크 앞으로 순간이동 (2.6m 반경 안)
 * 정밀 복원 시점(PART_RESTORATION_VIEW)의 조작은 실제 마우스·키 그대로다: 좌드래그 박리, A·D/우드래그 회전, 집게·스위치 클릭.
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { PartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState } from '../Data/Enums/index.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { RestorationAndDockAudio } from '../Audio/RestorationAndDockAudio.ts';
import type { BunkerHangar } from '../Bunker/BunkerHangar.ts';
import type { CarrySlotController } from '../Bunker/Carry/CarrySlotController.ts';
import type { RestorationViewHud } from '../Bunker/Restoration/RestorationViewHud.ts';
import type { HumanBunkerRig } from '../Rigs/Human/HumanBunkerRig.ts';
import type { Step5BunkerHarness } from './Step5BunkerHarness.ts';

export interface Step7HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly hangar: BunkerHangar;
  readonly carry: CarrySlotController;
  readonly human: HumanBunkerRig;
  readonly bunker: Step5BunkerHarness;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly hud: RestorationViewHud;
  readonly config: PartRestorationConfig;
  readonly audio: () => RestorationAndDockAudio | null;
  readonly camera: THREE.Camera;
}

/** 작업대 앞면에서 사람이 서는 거리 (m). */
export const BENCH_STAND_DISTANCE = 0.75;
/** 도크 중심에서 사람이 서는 거리 (엑소슈트 정면 쪽, m). */
export const DOCK_STAND_DISTANCE = 2.1;
const r3 = (v: number) => Number(v.toFixed(3));

export class Step7RestorationHarness {
  readonly log: Array<{ t: number; type: string; detail: string }> = [];
  /** 자동 점검이 A·D 대신 넣는 턴테이블 회전 축 (null = 실제 키). */
  scriptedRotate: number | null = null;
  private readonly d: Step7HarnessDeps;
  private readonly t0 = performance.now();

  constructor(deps: Step7HarnessDeps) {
    this.d = deps;
    const rec = (type: string, detail: string) => {
      this.log.push({ t: r3((performance.now() - this.t0) / 1000), type, detail });
      if (this.log.length > 500) this.log.splice(0, this.log.length - 500);
    };
    deps.bus.subscribe('GameStateChanged', (e) => rec('GameStateChanged', `${e.previous} → ${e.current}`));
    deps.bus.subscribe('RestorationBenchChanged', (e) => rec('RestorationBenchChanged', `${e.state} ${e.partId ?? '-'} ${e.removedChunks}/${e.totalChunks} ${e.powerStep}`));
    deps.bus.subscribe('CrustChunkDetached', (e) => rec('CrustChunkDetached', `${e.partId} #${e.chunkIndex} ${e.cause} ${e.removedChunks}/${e.totalChunks}`));
    deps.bus.subscribe('PartLifecycleChanged', (e) => rec('PartLifecycleChanged', `${e.partId} → ${e.newState}`));
    deps.bus.subscribe('DockPartMounted', (e) => rec('DockPartMounted', `${e.partId} ${e.mountedCount}/${e.totalRequired}`));
    deps.bus.subscribe('ExosuitDockCompleted', (e) => rec('ExosuitDockCompleted', `${e.mountedCount}`));
    deps.bus.subscribe('ExosuitIgnitionRequested', (e) => rec('ExosuitIgnitionRequested', `${e.mountedCount}`));
    deps.bus.subscribe('BunkerNotice', (e) => rec('BunkerNotice', e.text));
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.installApi();
  }

  /** 석화 파츠를 필드 → 드론 화물 → 회수함으로 옮기고 회수함에 실물을 스폰한다. */
  spawnPetrifiedParts(ids: readonly ExosuitPartId[] = ALL_EXOSUIT_PARTS): ExosuitPartId[] {
    const moved: ExosuitPartId[] = [];
    for (const id of ids) {
      const st = this.d.parts.stateOf(id);
      if (st === PartLifecycleState.BuriedInField) this.d.parts.transition(id, PartLifecycleState.InDroneCargo);
      if (this.d.parts.stateOf(id) === PartLifecycleState.InDroneCargo && this.d.parts.transition(id, PartLifecycleState.InBunkerRecoveryBin)) moved.push(id);
    }
    this.d.hangar.bin.reconcile('normal');
    return moved;
  }

  gotoBench(pitchDeg = -38): boolean {
    const s = this.d.hangar.bench.standingSpot(BENCH_STAND_DISTANCE);
    return this.d.bunker.teleport(s.x, s.z, s.yawDeg, pitchDeg);
  }

  gotoDock(pitchDeg = 4): boolean {
    const c = this.d.hangar.dock.centerWorld();
    const o = this.d.hangar.origin;
    // 엑소슈트 정면(+z 로컬 = 월드 −z) 쪽에 서서 도크를 본다 (yaw 180° = +z 월드 방향)
    return this.d.bunker.teleport(c.x - o.x, c.z - o.z - DOCK_STAND_DISTANCE, 180, pitchDeg);
  }

  /** 1.8m 눈에서 월드 점을 바라본다. */
  lookAt(target: THREE.Vector3): void {
    const eye = new THREE.Vector3();
    this.d.human.getCameraAnchor().node.getWorldPosition(eye);
    const v = target.clone().sub(eye);
    this.d.human.setLook(Math.atan2(-v.x, -v.z), Math.atan2(v.y, Math.hypot(v.x, v.z)));
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat || this.d.gsm.current !== GameState.BUNKER_FPS) return;
    switch (e.code) {
      case 'Digit4': {
        const moved = this.spawnPetrifiedParts();
        this.notice(moved.length > 0 ? `석화 파츠 ${moved.length}종 회수함 스폰` : '회수함으로 옮길 석화 파츠가 없습니다');
        break;
      }
      case 'Minus':
        this.gotoBench();
        this.notice('파츠 복원대 앞');
        break;
      case 'Equal':
        this.gotoDock();
        this.notice('엑소슈트 조립 도크 앞');
        break;
      default:
    }
  }

  private notice(text: string): void {
    this.d.bus.publish('BunkerNotice', { text, tone: 'info' });
  }

  private installApi(): void {
    const d = this.d;
    const bench = d.hangar.bench;
    const dock = d.hangar.dock;
    const v3 = (v: THREE.Vector3) => ({ x: r3(v.x), y: r3(v.y), z: r3(v.z) });
    const api = {
      spawn: (ids?: ExosuitPartId[]) => this.spawnPetrifiedParts(ids),
      gotoBench: (pitchDeg?: number) => this.gotoBench(pitchDeg),
      gotoDock: (pitchDeg?: number) => this.gotoDock(pitchDeg),
      lookAt: (x: number, y: number, z: number) => this.lookAt(new THREE.Vector3(x, y, z)),
      /** 회수함 실물 파츠 하나를 바로 양손에 든다 (회수함까지 걸어가는 대신). */
      grab: (partId: ExosuitPartId) => {
        const item = d.hangar.bin.allPartItems.find((p) => p.partId === partId && !p.isCarried);
        return item ? d.carry.pickUp(item) : false;
      },
      held: () => (d.carry.heldItem ? { id: d.carry.heldItem.itemId, label: d.carry.heldItem.displayName } : null),
      state: () => ({
        game: d.gsm.current,
        bench: bench.state,
        power: bench.powerStep,
        part: bench.activePartId,
        removed: bench.removedChunks,
        total: bench.totalChunks,
        ratio: r3(bench.strippedRatio),
        turntableRad: r3(bench.turntableAngleRad),
        viseHalfGap: r3(bench.viseHalfGap),
        gripHalfGap: r3(bench.gripHalfGap),
        nozzle: { active: bench.nozzleActive, heat: bench.nozzleHeat, tip: v3(bench.nozzleTipWorld()) },
        switchDeg: r3(bench.switchAngleDeg),
        led: bench.model ? r3(bench.model.ledEmissive) : null,
        cam: { active: bench.cameraOverride.active, fov: r3(bench.cameraOverride.fovDeg), pos: v3(bench.cameraOverride.position) },
        hud: { visible: d.hud.visible, text: d.hud.text },
        pointerLocked: document.pointerLockElement !== null,
        parts: Object.fromEntries(ALL_EXOSUIT_PARTS.map((p) => [p, d.parts.stateOf(p)])),
        dock: {
          mounted: dock.mountedCount(),
          phase: dock.mountPhase,
          leds: Object.fromEntries(ALL_EXOSUIT_PARTS.map((p) => [p, dock.ledColorHex(p)])),
          holograms: Object.fromEntries(ALL_EXOSUIT_PARTS.map((p) => [p, dock.hologramVisible(p)])),
          holoOpacity: r3(dock.hologramOpacity()),
          beacon: dock.beaconHex,
          cover: r3(dock.coverOpen),
          unlocked: dock.ignitionUnlocked,
          sparks: dock.sparkCount,
          wrench: v3(dock.wrenchHeadWorld()),
          boltOrder: [...dock.boltOrder],
        },
      }),
      /** 붙은 껍질 청크 i의 월드 중심 (마우스로 겨눌 지점). */
      chunkWorld: (i: number) => {
        const c = bench.chunks[i];
        if (!c) return null;
        return { ...v3(c.mesh.getWorldPosition(new THREE.Vector3())), attached: c.isAttached, heat: r3(c.heatAccumulated) };
      },
      /** 앞을 보고 붙어 있는 청크들의 인덱스 (턴테이블을 돌리면 바뀐다). */
      facingChunks: () => {
        const cam = bench.cameraOverride.position;
        const out: number[] = [];
        bench.chunks.forEach((c, i) => {
          if (!c.isAttached) return;
          const p = c.mesh.getWorldPosition(new THREE.Vector3());
          if (c.worldNormal(new THREE.Vector3()).dot(cam.clone().sub(p)) > 0) out.push(i);
        });
        return out;
      },
      /** 월드 점의 지금 화면 정규 좌표 (마우스 커서 위치로 쓴다). */
      ndcOf: (x: number, y: number, z: number) => {
        d.camera.updateMatrixWorld();
        const p = new THREE.Vector3(x, y, z).project(d.camera);
        return { x: r3(p.x), y: r3(p.y) };
      },
      clampWorld: (i: number) => v3(bench.clampWorld(i)),
      switchWorld: () => v3(bench.switchWorld()),
      turntableWorld: () => v3(bench.turntableTopWorld()),
      slotWorld: (p: ExosuitPartId) => v3(dock.slotWorld(p)),
      dockCenter: () => v3(dock.centerWorld()),
      /** 실제 마우스 대신 복원대에 커서 이벤트를 넣는다 (NDC). */
      cursor: {
        down: (x: number, y: number, button = 0) => bench.pointerDown(x, y, button),
        move: (x: number, y: number, mx = 0) => bench.pointerMove(x, y, mx),
        up: (button = 0) => bench.pointerUp(button),
      },
      rotate: (axis: number | null) => {
        this.scriptedRotate = axis;
      },
      log: (type?: string) => (type ? this.log.filter((l) => l.type === type) : this.log),
      config: () => d.config,
    };
    const w = window as unknown as { __volcano?: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), restoration: api };
  }
}
````

## src/Debug/Step7RestorationVerifier.ts (신규)

````typescript
/**
 * Step 7 자동 검증 — 파츠 복원대 10초 수동 박리 의식 + 중앙 엑소슈트 도크 물리 장착.
 * Step 5와 같은 헤드리스 시뮬레이션(Rapier + 상태 머신 + 1.8m 인간 + 양손 운반 + 시선 상호작용)에서
 * 실제 입력 경로(E 키 press, 화면 좌표 마우스 down/move/up, A·D 축)만으로 끝까지 진행한다.
 *  1. 바이스 고정 + 턴테이블 회전: [E] → PART_RESTORATION_VIEW·ClampedOnBench·바이스 0.3s·카메라 0.45s 포커스·포인터 잠금 해제 정책, A·D/우드래그 회전
 *  2. 열선 박리 + 90% 자동 마무리: 청크마다 0.09s 체류 → Rapier 동적 강체 분리·트레이 낙하·1.4s 소멸, 15/16에서 남은 껍질 일괄 탈락 → Stripped
 *  3. 전원 시험: 스위치 먼저 → 거부, 집게 클릭 → 0.28s 포물선 체결 → 스위치 → 0.85s LED 2.5 → PowerTested → 양손 회수·BUNKER_FPS 복귀
 *  4. 도크 장착: 손에 든 파츠 슬롯만 홀로그램, "[E] 파츠 도크 장착: {파츠명}", 0.4s 안착 → 렌치 0.65s → MountedOnDock·LED 청록
 *  5. 5/5 완성: 나머지 4종 의식 반복 → 비콘 청록·잠금 커버 개방·기동 레버(Step 8 요청 이벤트)
 *  + 설정 파서 교차 검사
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { autoFinishChunkThreshold, loadPartRestorationConfig, parsePartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';
import rawRestoration from '../Data/Configs/part_restoration.config.json' with { type: 'json' };
import { GAME_STATE_POLICIES, GameState } from '../Core/StateMachine/GameState.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState } from '../Data/Enums/index.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import { CarryablePartItem } from '../Bunker/Carry/CarryItems.ts';
import { DT, createSim, frame, lookAtWorld, run, standAt } from './Step5BunkerVerifier.ts';
import type { Sim } from './Step5BunkerVerifier.ts';
import { BENCH_STAND_DISTANCE, DOCK_STAND_DISTANCE } from './Step7RestorationHarness.ts';
import { TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const CFG = loadPartRestorationConfig();
const B = CFG.bench;
const P = CFG.powerTest;
const D = CFG.assemblyDock;
const CYAN = '#00E5FF';
const LOCKED = '#FF4D1A';

interface Rec {
  bench: GameEventMap['RestorationBenchChanged'][];
  chunks: GameEventMap['CrustChunkDetached'][];
  states: string[];
  mounted: GameEventMap['DockPartMounted'][];
  complete: number;
  ignition: number;
}

function record(sim: Sim): Rec {
  const r: Rec = { bench: [], chunks: [], states: [], mounted: [], complete: 0, ignition: 0 };
  sim.bus.subscribe('RestorationBenchChanged', (e) => r.bench.push(e));
  sim.bus.subscribe('CrustChunkDetached', (e) => r.chunks.push(e));
  sim.bus.subscribe('GameStateChanged', (e) => r.states.push(`${e.previous}>${e.current}`));
  sim.bus.subscribe('DockPartMounted', (e) => r.mounted.push(e));
  sim.bus.subscribe('ExosuitDockCompleted', () => r.complete++);
  sim.bus.subscribe('ExosuitIgnitionRequested', () => r.ignition++);
  return r;
}

/** 필드 → 드론 화물 → 회수함 (Step 5 회수 경로) 후 실물 스폰. */
function spawnParts(sim: Sim, ids: readonly ExosuitPartId[]): void {
  for (const id of ids) {
    sim.parts.transition(id, PartLifecycleState.InDroneCargo);
    sim.parts.transition(id, PartLifecycleState.InBunkerRecoveryBin);
  }
  sim.hangar.bin.reconcile('normal');
}

function partItem(sim: Sim, id: ExosuitPartId): CarryablePartItem | undefined {
  return sim.hangar.bin.allPartItems.find((p) => p.partId === id) as CarryablePartItem | undefined;
}

/** 작업대 앞에 서서 작업대 앞면을 바라본다. */
function faceBench(sim: Sim): void {
  const bench = sim.hangar.bench;
  const s = bench.standingSpot(BENCH_STAND_DISTANCE);
  standAt(sim, s.x, s.z, s.yawDeg, -30);
  lookAtWorld(sim, bench.frame.toWorld([0, 0.8, 0.55]));
}

/** 월드 점 → 화면 정규 좌표. */
function ndc(sim: Sim, w: THREE.Vector3): { x: number; y: number } {
  sim.camera.updateMatrixWorld();
  const p = w.clone().project(sim.camera);
  return { x: p.x, y: p.y };
}

/** 앞을 보는 붙은 청크 하나 (카메라 쪽 법선). */
function facingChunk(sim: Sim): number {
  const bench = sim.hangar.bench;
  const cam = sim.camera.getWorldPosition(new THREE.Vector3());
  let best = -1;
  let bestDot = 0.25;
  bench.chunks.forEach((c, i) => {
    if (!c.isAttached) return;
    const p = c.mesh.getWorldPosition(new THREE.Vector3());
    const dot = c.worldNormal(new THREE.Vector3()).dot(cam.clone().sub(p).normalize());
    if (dot > bestDot) {
      bestDot = dot;
      best = i;
    }
  });
  return best;
}

/**
 * 실제 마우스처럼 박리한다: 정면 청크를 겨눠 좌클릭을 누른 채 유지, 떨어지면 다음 청크로 커서를 옮긴다.
 * 정면에 남은 청크가 없으면 A·D(축 +1)로 턴테이블을 돌린다. 반환: 걸린 시간(초)·프레임별 기록.
 */
function stripByMouse(sim: Sim, maxSec = 40): { seconds: number; firstDetachFrames: number } {
  const bench = sim.hangar.bench;
  let t = 0;
  let firstDetachFrames = -1;
  let frames = 0;
  let target = -1;
  let held = false;
  while (bench.state === 'STRIPPING' && t < maxSec) {
    if (target < 0 || !bench.chunks[target]?.isAttached) {
      target = facingChunk(sim);
      if (held) {
        bench.pointerUp(0);
        held = false;
      }
    }
    if (target < 0) {
      bench.setRotateAxis(1);
    } else {
      bench.setRotateAxis(0);
      const p = ndc(sim, bench.chunks[target].mesh.getWorldPosition(new THREE.Vector3()));
      if (!held) {
        bench.pointerDown(p.x, p.y, 0);
        held = true;
      } else bench.pointerMove(p.x, p.y, 0);
    }
    frame(sim);
    frames++;
    t += DT;
    if (firstDetachFrames < 0 && bench.removedChunks > 0) firstDetachFrames = frames;
  }
  bench.pointerUp(0);
  bench.setRotateAxis(0);
  return { seconds: t, firstDetachFrames };
}

function clickWorld(sim: Sim, w: THREE.Vector3): void {
  const p = ndc(sim, w);
  sim.hangar.bench.pointerDown(p.x, p.y, 0);
  sim.hangar.bench.pointerUp(0);
}

/** 파츠 하나의 복원 의식 전체 (회수함 → 바이스 → 박리 → 통전 → 양손). */
function fullRitual(sim: Sim, id: ExosuitPartId, stripSeconds?: number[]): boolean {
  const item = partItem(sim, id);
  if (!item || !sim.carry.pickUp(item)) return false;
  run(sim, 0.4);
  faceBench(sim);
  if (sim.interaction.press() !== 'place') return false;
  run(sim, 0.5);
  const strip = stripByMouse(sim);
  stripSeconds?.push(strip.seconds);
  run(sim, 0.4);
  const bench = sim.hangar.bench;
  clickWorld(sim, bench.clampWorld(0));
  run(sim, P.clampSnapDurationSec + 0.05);
  clickWorld(sim, bench.switchWorld());
  run(sim, 3, () => sim.gsm.current === GameState.BUNKER_FPS && !bench.cameraOverride.active);
  run(sim, 0.4);
  return sim.carry.heldItem === item && sim.parts.stateOf(id) === PartLifecycleState.PowerTested;
}

/** 기동 레버 앞에 서서 바라보고 E. */
function pressLever(sim: Sim): string {
  const lw = sim.hangar.dock.leverWorld();
  const o = sim.hangar.origin;
  standAt(sim, lw.x - o.x, lw.z - o.z - 1.1, 180, -20);
  run(sim, 0.1);
  lookAtWorld(sim, lw);
  run(sim, 0.05);
  return sim.interaction.press();
}

/** 도크 정면에 서서 손에 든 파츠 슬롯을 바라보고 E. */
function mountHeld(sim: Sim, id: ExosuitPartId): { prompt: string | null; press: string } {
  const c = sim.hangar.dock.centerWorld();
  const o = sim.hangar.origin;
  standAt(sim, c.x - o.x, c.z - o.z - DOCK_STAND_DISTANCE, 180, 0);
  run(sim, 0.1);
  lookAtWorld(sim, sim.hangar.dock.slotWorld(id));
  run(sim, 0.05);
  const prompt = sim.interaction.focus.prompt;
  const press = sim.interaction.press();
  return { prompt, press };
}

// ───────────────────────── 1. 바이스 고정 + 턴테이블 ─────────────────────────
function testClampAndTurntable(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    const r = record(sim);
    const bench = sim.hangar.bench;
    spawnParts(sim, ['Legs']);
    const item = partItem(sim, 'Legs');
    t.check('회수함에 석화 Legs 실물', item !== undefined);
    if (!item) return;
    t.check('양손으로 집기', sim.carry.pickUp(item));
    run(sim, 0.4);
    faceBench(sim);
    const f = sim.interaction.focus;
    t.check('작업대 응시 라벨 "[E] 파츠 복원대 바이스에 고정"', (f.prompt ?? '').startsWith('[E] 파츠 복원대 바이스에 고정'), f.prompt ?? '');
    t.equal('E → 바이스에 놓기(place)', sim.interaction.press(), 'place');
    t.equal('GameState → PART_RESTORATION_VIEW', sim.gsm.current, GameState.PART_RESTORATION_VIEW);
    t.check('상태 정책: 포인터 잠금 해제(자유 커서)·이동 잠금', !GAME_STATE_POLICIES[sim.gsm.current].cursorLocked && !GAME_STATE_POLICIES[sim.gsm.current].movementEnabled);
    t.equal('PartLifecycle → ClampedOnBench', sim.parts.stateOf('Legs'), PartLifecycleState.ClampedOnBench);
    t.equal('복원대 상태 CLAMPED', bench.state, 'CLAMPED');
    t.check('양손 비움 + 운반 물체는 설비가 붙잡음', !sim.carry.isHoldingItem && item.heldByFixture);
    t.check('카메라 덮어쓰기 시작', bench.cameraOverride.active);
    t.equal('E 한 번으로는 끝나지 않음: 복원 시점에서 E는 무시', sim.interaction.press(), 'none');
    const startGap = bench.viseHalfGap;
    run(sim, B.viseClampDurationSec * 0.5);
    t.check('바이스 턱이 안쪽으로 이동 중 (0.3s 보간)', bench.viseHalfGap < startGap && bench.viseHalfGap > bench.gripHalfGap, `${bench.viseHalfGap.toFixed(3)}`);
    t.equal('0.15s 시점 아직 CLAMPED', bench.state, 'CLAMPED');
    run(sim, B.cameraFocusDurationSec);
    t.near('바이스 물림 = 파츠 반폭 + 여유', bench.viseHalfGap, bench.gripHalfGap, 1e-6);
    t.check('바이스가 파츠를 실제로 물음 (열림 폭보다 좁다)', bench.gripHalfGap < B.viseOpenHalfGapMeters);
    t.equal('카메라 포커스 끝 → STRIPPING', bench.state, 'STRIPPING');
    const tt = bench.turntableTopWorld();
    const camPos = bench.cameraOverride.position;
    t.near('카메라 높이 = 턴테이블 윗면 + 0.58', camPos.y - tt.y, B.cameraFocusOffset[1], 1e-3);
    t.near('카메라 거리(수평) = 0.72', Math.hypot(camPos.x - tt.x, camPos.z - tt.z), Math.hypot(B.cameraFocusOffset[0], B.cameraFocusOffset[2]), 1e-3);
    t.near('포커스 FOV', bench.cameraOverride.fovDeg, B.cameraFocusFovDeg, 1e-6);
    t.near('메인 카메라가 덮어쓰기 자세를 따른다', sim.camera.position.distanceTo(camPos), 0, 1e-6);
    t.check('RestorationBenchChanged: CLAMPED → STRIPPING', r.bench.some((e) => e.state === 'CLAMPED') && r.bench.at(-1)?.state === 'STRIPPING');
    // A·D 회전
    const a0 = bench.turntableAngleRad;
    bench.setRotateAxis(1);
    run(sim, 0.5);
    bench.setRotateAxis(0);
    t.near('D 0.5s → +2.4×0.5 rad', bench.turntableAngleRad - a0, B.turntableRotateSpeedRadPerSec * 0.5, B.turntableRotateSpeedRadPerSec * DT * 1.01);
    const a1 = bench.turntableAngleRad;
    bench.setRotateAxis(-1);
    run(sim, 0.25);
    bench.setRotateAxis(0);
    t.near('A 0.25s → −0.6 rad', bench.turntableAngleRad - a1, -B.turntableRotateSpeedRadPerSec * 0.25, B.turntableRotateSpeedRadPerSec * DT * 1.01);
    // 우클릭 드래그
    const a2 = bench.turntableAngleRad;
    bench.pointerDown(0, 0, 2);
    bench.pointerMove(0.1, 0, 120);
    bench.pointerUp(2);
    frame(sim);
    t.near('우클릭 드래그 120px → 120 × 0.009 rad', bench.turntableAngleRad - a2, 120 * B.rightDragRadPerPixel, 1e-9);
    // 바이스·파츠가 턴테이블과 같이 돈다
    const holder = bench.partHolderNode;
    holder.updateWorldMatrix(true, false);
    const q = holder.getWorldQuaternion(new THREE.Quaternion());
    const yaw = new THREE.Euler().setFromQuaternion(q, 'YXZ').y;
    const expected = THREE.MathUtils.euclideanModulo(bench.frame.yaw + bench.turntableAngleRad + Math.PI, Math.PI * 2) - Math.PI;
    t.near('파츠 홀더(바이스 위)도 턴테이블 각도로 회전', yaw, expected, 1e-4);
    t.equal('아직 껍질 0/16 (회전만으로는 박리 없음)', bench.removedChunks, 0);
  });
  return finishTest('step7.vise_turntable', '바이스 고정 + 턴테이블 회전 + 시점 전환', t);
}

// ───────────────────────── 2. 열선 박리 + 90% 자동 마무리 ─────────────────────────
function testStripping(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    const r = record(sim);
    const bench = sim.hangar.bench;
    spawnParts(sim, ['ChestArmor']);
    const item = partItem(sim, 'ChestArmor')!;
    sim.carry.pickUp(item);
    run(sim, 0.4);
    faceBench(sim);
    sim.interaction.press();
    run(sim, 0.6);
    t.equal('STRIPPING 진입', bench.state, 'STRIPPING');
    t.equal('껍질 청크 16개 (설정)', bench.chunks.length, B.crustChunkCount);
    // 허공 클릭은 가열하지 않는다
    bench.pointerDown(0.98, 0.98, 0);
    run(sim, 0.3);
    bench.pointerUp(0);
    t.equal('빈 공간 드래그 → 박리 없음', bench.removedChunks, 0);
    // 첫 청크: 체류 시간 확인
    const i0 = facingChunk(sim);
    t.check('정면 청크 존재', i0 >= 0);
    const c0 = bench.chunks[i0];
    const p0 = ndc(sim, c0.mesh.getWorldPosition(new THREE.Vector3()));
    bench.pointerDown(p0.x, p0.y, 0);
    const dwellFrames = Math.ceil(B.stripHeatDwellSec / DT - 1e-9);
    run(sim, (dwellFrames - 1) * DT);
    t.check(`${dwellFrames - 1}프레임: 아직 붙어 있고 달아오름 (uHeatGlow > 0.5)`, c0.isAttached && c0.heatGlow > 0.5, `glow ${c0.heatGlow.toFixed(2)}`);
    t.check('노즐이 히트 지점으로 이동 + 가열 중', bench.nozzleActive && bench.nozzleHeat === 1);
    const hit = bench.lastHitWorld;
    t.check('노즐 끝이 히트 지점 바로 위 (호버 3.5cm + 추종, ≤ 8cm)', hit !== null && bench.nozzleTipWorld().distanceTo(hit) < 0.08, hit ? `${bench.nozzleTipWorld().distanceTo(hit).toFixed(3)} m` : '');
    run(sim, 2 * DT);
    bench.pointerUp(0);
    t.check('체류 0.09s 도달 → 분리 (파사삭)', !c0.isAttached);
    const ev0 = r.chunks[0];
    t.check('CrustChunkDetached(heat, 1/16)', ev0?.cause === 'heat' && ev0.removedChunks === 1 && ev0.totalChunks === 16);
    const body = c0.rigidBody;
    t.check('Rapier 동적 강체 + CCD', body !== null && body.isDynamic() && body.isCcdEnabled());
    t.check('임펄스 1.4~2.8 N·s', c0.detachImpulse >= B.chunkDetachImpulseMin - 1e-9 && c0.detachImpulse <= B.chunkDetachImpulseMax + 1e-9, c0.detachImpulse.toFixed(2));
    const v = body ? body.linvel() : { x: 0, y: 0, z: 0 };
    t.check('위·바깥으로 튐 (vy = J/m 범위 안)', v.y > 0.3 && Math.hypot(v.x, v.y, v.z) <= B.chunkDetachImpulseMax / B.chunkMassKg + 1e-6, `vy ${v.y.toFixed(2)} |v| ${Math.hypot(v.x, v.y, v.z).toFixed(2)}`);
    run(sim, 0.8);
    const top = bench.turntableTopWorld().y - B.turntableHeightMeters;
    const cp = c0.mesh.getWorldPosition(new THREE.Vector3());
    const local = bench.frame.group.worldToLocal(cp.clone());
    t.check('0.8s 뒤: 트레이 위로 떨어져 멈춤 (작업대 윗면 근처, 트레이 안)', cp.y > top - 0.02 && cp.y < top + 0.35 && Math.abs(local.x) < 1.1 && Math.abs(local.z) < 0.55, `y ${cp.y.toFixed(2)} (윗면 ${top.toFixed(2)}) local ${local.x.toFixed(2)},${local.z.toFixed(2)}`);
    run(sim, B.chunkLifetimeSec);
    t.equal('1.4s 수명 뒤 페이드아웃·제거', c0.phase, 'gone');
    // 나머지: 마우스 드래그 + A·D 회전으로 계속
    const res = stripByMouse(sim);
    const threshold = autoFinishChunkThreshold(B.crustChunkCount, B.autoFinishStrippedRatio);
    const heatEvents = r.chunks.filter((e) => e.cause === 'heat').length;
    const autoEvents = r.chunks.filter((e) => e.cause === 'autoFinish').length;
    t.equal('수동 박리 청크 수 = 90% 임계 (15)', heatEvents, threshold);
    t.equal('남은 1개는 자동 일괄 탈락', autoEvents, B.crustChunkCount - threshold);
    t.check('수동 14개까지는 자동 마무리 안 함', r.chunks.slice(0, threshold - 1).every((e) => e.cause === 'heat'));
    t.equal('PartLifecycle → Stripped', sim.parts.stateOf('ChestArmor'), PartLifecycleState.Stripped);
    t.equal('POWER_TEST 진입 (awaitClamp)', `${bench.state}/${bench.powerStep}`, 'POWER_TEST/awaitClamp');
    t.check('회전으로 뒷면까지 돌려 가며 박리 (턴테이블 각 > 0)', bench.turntableAngleRad > 0.3, bench.turntableAngleRad.toFixed(2));
    t.check(`의식 시간이 즉시가 아님 (나머지 박리 ${res.seconds.toFixed(1)}s ≥ 2s)`, res.seconds >= 2);
    t.equal('제거율 100%', bench.strippedRatio, 1);
  });
  return finishTest('step7.stripping', '열선 박리(체류·Rapier 청크) + 90% 자동 마무리', t);
}

// ───────────────────────── 3. 전원 시험 + 양손 회수 ─────────────────────────
function testPowerTest(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const r = record(sim);
    const bench = sim.hangar.bench;
    spawnParts(sim, ['HelmetVisor']);
    const item = partItem(sim, 'HelmetVisor')!;
    sim.carry.pickUp(item);
    run(sim, 0.4);
    faceBench(sim);
    sim.interaction.press();
    run(sim, 0.6);
    stripByMouse(sim);
    run(sim, 0.3);
    t.equal('POWER_TEST/awaitClamp', `${bench.state}/${bench.powerStep}`, 'POWER_TEST/awaitClamp');
    const notices: string[] = [];
    sim.bus.subscribe('BunkerNotice', (e) => notices.push(e.text));
    clickWorld(sim, bench.switchWorld());
    run(sim, 0.1);
    t.equal('스위치 먼저 클릭 → 거부 (집게 대기 유지)', bench.powerStep, 'awaitClamp');
    t.check('거부 알림', notices.some((n) => n.includes('먼저 전원 집게')));
    const restPos = bench.clampWorld(0);
    clickWorld(sim, bench.clampWorld(0));
    run(sim, P.clampSnapDurationSec * 0.5);
    const mid = bench.clampWorld(0);
    t.check('집게 날아가는 중 (포물선: 출발점보다 높이 뜸)', mid.y > restPos.y - 0.05 && bench.powerStep === 'awaitClamp', `y ${mid.y.toFixed(3)}`);
    run(sim, P.clampSnapDurationSec * 0.5 + 0.03);
    t.equal('0.28s 뒤 단자 체결 → awaitSwitch', bench.powerStep, 'awaitSwitch');
    const term = bench.model!.terminals[0].getWorldPosition(new THREE.Vector3());
    t.check('집게가 황동 단자 위치에 물림 (≤ 1cm)', bench.clampWorld(0).distanceTo(term) < 0.01, `${bench.clampWorld(0).distanceTo(term).toFixed(4)} m`);
    t.near('아직 LED 꺼짐', bench.model!.ledEmissive, 0, 1e-9);
    clickWorld(sim, bench.switchWorld());
    t.equal('스위치 클릭 → spinUp', bench.powerStep, 'spinUp');
    run(sim, 0.15);
    t.check('토글 레버가 위로 젖혀짐 (각도 부호 반전)', bench.switchAngleDeg < 0, `${bench.switchAngleDeg.toFixed(1)}°`);
    run(sim, P.spinUpDurationSec * 0.5 - 0.15);
    const half = bench.model!.ledEmissive;
    t.check('0.42s: LED 점등 진행 중 (0 < e < 2.5)', half > 0.2 && half < P.ledPoweredEmissive - 0.2, half.toFixed(2));
    t.equal('spinUp 중에는 아직 Stripped', sim.parts.stateOf('HelmetVisor'), PartLifecycleState.Stripped);
    run(sim, P.spinUpDurationSec * 0.5 + 0.02);
    t.near('0.85s: LED 최대 2.5', bench.model!.ledEmissive, P.ledPoweredEmissive, 1e-6);
    run(sim, P.completeChimeDelaySec);
    t.equal('PartLifecycle → PowerTested', sim.parts.stateOf('HelmetVisor'), PartLifecycleState.PowerTested);
    t.equal('COMPLETE_AND_PICKUP', bench.state, 'COMPLETE_AND_PICKUP');
    run(sim, Math.max(P.clampSnapDurationSec, P.viseReleaseDurationSec) + P.pickupDelaySec + 0.03);
    t.check('바이스 풀림', bench.viseHalfGap > bench.gripHalfGap + 0.02, bench.viseHalfGap.toFixed(3));
    t.check('빛나는 복원 파츠가 양손에', sim.carry.heldItem === item);
    t.check('운반 물체에 복원 본체(LED 2.5) 부착', item.restoredModelNode !== null);
    t.equal('카메라 복귀 중엔 아직 PART_RESTORATION_VIEW', sim.gsm.current, GameState.PART_RESTORATION_VIEW);
    run(sim, B.cameraFocusDurationSec + 0.03);
    t.equal('카메라 1.8m 눈 복귀 → BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    t.check('카메라 덮어쓰기 끝', !bench.cameraOverride.active);
    const eye = sim.human.eyeNode.getWorldPosition(new THREE.Vector3());
    t.near('메인 카메라 = 인간 눈', sim.camera.position.distanceTo(eye), 0, 0.02);
    t.equal('복원대 EMPTY 복귀', bench.state, 'EMPTY');
    t.check('상태 전이 기록: BUNKER_FPS > PART_RESTORATION_VIEW > BUNKER_FPS', r.states.join(',').includes('BUNKER_FPS>PART_RESTORATION_VIEW') && r.states.at(-1) === 'PART_RESTORATION_VIEW>BUNKER_FPS');
    t.check('들고 있는 파츠가 PowerTested 라벨', item.partState === PartLifecycleState.PowerTested);
  });
  return finishTest('step7.power_test', '전원 집게 → 토글 스위치 → LED 점등 → 양손 회수', t);
}

// ───────────────────────── 4. 도크 장착 ─────────────────────────
function testDockMount(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const sim = createSim();
    const r = record(sim);
    const dock = sim.hangar.dock;
    spawnParts(sim, ['PileBunkerArm']);
    t.check('PileBunkerArm 복원 의식 완료', fullRitual(sim, 'PileBunkerArm'));
    run(sim, 0.1);
    t.check('들고 있는 파츠 슬롯만 홀로그램', dock.hologramVisible('PileBunkerArm') && ALL_EXOSUIT_PARTS.filter((p) => p !== 'PileBunkerArm').every((p) => !dock.hologramVisible(p)));
    const o1 = dock.hologramOpacity();
    run(sim, 0.3);
    t.check('홀로그램 맥동 (불투명도 변함, 범위 안)', Math.abs(dock.hologramOpacity() - o1) > 1e-3 && dock.hologramOpacity() >= D.hologramOpacityRange[0] - 1e-9 && dock.hologramOpacity() <= D.hologramOpacityRange[1] + 1e-9);
    t.equal('장착 전 LED 주황', dock.ledColorHex('PileBunkerArm'), LOCKED);
    const m = mountHeld(sim, 'PileBunkerArm');
    t.check('슬롯 응시 라벨 "[E] 파츠 도크 장착: …"', (m.prompt ?? '').startsWith('[E] 파츠 도크 장착: '), m.prompt ?? '(없음)');
    t.equal('E → 장착(place)', m.press, 'place');
    t.equal('홀로그램 숨김', dock.hologramVisible('PileBunkerArm'), false);
    t.equal('안착 단계', dock.mountPhase, 'snap');
    t.equal('아직 PowerTested (볼트 전)', sim.parts.stateOf('PileBunkerArm'), PartLifecycleState.PowerTested);
    run(sim, D.mountSnapDurationSec + 0.02);
    const item = dock.mountedItem('PileBunkerArm')!;
    const slot = dock.slotWorld('PileBunkerArm');
    t.check('0.4s 뒤 슬롯 정위치 (≤ 1cm)', item.visual.getWorldPosition(new THREE.Vector3()).distanceTo(slot) < 0.01, item.visual.getWorldPosition(new THREE.Vector3()).distanceTo(slot).toFixed(4));
    t.check('정비 암 스윙 단계', dock.mountPhase === 'swing');
    run(sim, D.wrenchSwingDurationSec);
    t.equal('렌치 체결 단계', dock.mountPhase, 'tighten');
    run(sim, D.wrenchTightenDurationSec * 0.5);
    t.equal('조이는 중엔 아직 PowerTested', sim.parts.stateOf('PileBunkerArm'), PartLifecycleState.PowerTested);
    run(sim, D.wrenchTightenDurationSec * 0.5 + 0.02);
    t.equal('볼트 체결 순간 → MountedOnDock', sim.parts.stateOf('PileBunkerArm'), PartLifecycleState.MountedOnDock);
    t.equal('LED 청록', dock.ledColorHex('PileBunkerArm'), CYAN);
    t.check('DockPartMounted 1/5', r.mounted.length === 1 && r.mounted[0].mountedCount === 1 && r.mounted[0].totalRequired === 5);
    t.check('양손 비움', !sim.carry.isHoldingItem);
    run(sim, D.wrenchRetractDurationSec + 0.05);
    t.equal('정비 암 복귀', dock.mountPhase, 'idle');
    t.equal('다른 LED는 주황 유지', dock.ledColorHex('Legs'), LOCKED);
    t.check('도크 미완성 → 커버 닫힘', !dock.ignitionUnlocked && dock.coverOpen === 0);
  });
  return finishTest('step7.dock_mount', '홀로그램 슬롯 → 0.4s 안착 → 렌치 0.65s → LED 청록', t);
}

// ───────────────────────── 5. 5/5 완성 ─────────────────────────
function testFullAssembly(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    const r = record(sim);
    const dock = sim.hangar.dock;
    spawnParts(sim, ALL_EXOSUIT_PARTS);
    // 미완성 상태에서 기동 레버 → 거부
    t.equal('미완성 기동 레버 E → 거부(상호작용은 되지만 요청 없음)', `${pressLever(sim)}/${r.ignition}`, 'interact/0');
    for (const id of ALL_EXOSUIT_PARTS) {
      const stripSec: number[] = [];
      const ok = fullRitual(sim, id, stripSec);
      // 복원체 돌출부가 껍질 앞을 가려 청크가 영영 안 맞는 정지(이전 흉부 장갑 버그)를 막는다
      t.check(`${id}: 마우스 박리만으로 15초 안에 껍질 제거 (${(stripSec[0] ?? -1).toFixed(2)}s)`, (stripSec[0] ?? 99) < 15);
      t.check(`${id}: 복원 의식 완료 (PowerTested, 양손)`, ok);
      if (!ok) return;
      const m = mountHeld(sim, id);
      t.equal(`${id}: 도크 E 장착`, m.press, 'place');
      run(sim, D.mountSnapDurationSec + D.wrenchSwingDurationSec + D.wrenchTightenDurationSec + D.wrenchRetractDurationSec + 0.1);
      t.equal(`${id}: MountedOnDock`, sim.parts.stateOf(id), PartLifecycleState.MountedOnDock);
    }
    t.equal('장착 5/5', dock.mountedCount(), 5);
    t.check('LED 5구 모두 청록', ALL_EXOSUIT_PARTS.every((p) => dock.ledColorHex(p) === CYAN));
    t.check('PartProgressModel.isAllMounted', sim.parts.isAllMounted());
    t.equal('볼트 순서 기록 5개', dock.boltOrder.length, 5);
    run(sim, D.completeChimeDelaySec + 0.05);
    t.equal('ExosuitDockCompleted 1회', r.complete, 1);
    t.equal('비콘 청록', dock.beaconHex, CYAN);
    run(sim, D.ignitionCoverOpenDurationSec + 0.05);
    t.check('잠금 커버 완전 개방', dock.coverOpen >= 1 && dock.ignitionUnlocked);
    t.equal('기동 레버 E → interact', pressLever(sim), 'interact');
    t.equal('ExosuitIgnitionRequested 1회 (Step 8 준비)', r.ignition, 1);
    t.equal('벙커 1인칭 유지', sim.gsm.current, GameState.BUNKER_FPS);
  });
  return finishTest('step7.full_assembly', '파츠 5/5 → 비콘 청록 + 기동 레버 커버 개방', t);
}

// ───────────────────────── 설정 ─────────────────────────
function testConfig(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    t.equal('자동 마무리 임계 ceil(0.9×16) = 15', autoFinishChunkThreshold(16, 0.9), 15);
    t.equal('슬롯 5개', CFG.assemblyDock.partSlots.length, 5);
    t.near('카메라 포커스 0.45s', B.cameraFocusDurationSec, 0.45);
    t.near('체류 0.09s', B.stripHeatDwellSec, 0.09);
    t.near('볼트 0.65s', D.wrenchTightenDurationSec, 0.65);
    const clone = () => JSON.parse(JSON.stringify(rawRestoration)) as Record<string, Record<string, unknown>>;
    const badRatio = clone();
    badRatio.bench.autoFinishStrippedRatio = 1;
    t.throws('자동 마무리 1.0 (남는 청크 없음) 거부', () => parsePartRestorationConfig(badRatio));
    const badImpulse = clone();
    badImpulse.bench.chunkDetachImpulseMin = 5;
    t.throws('임펄스 min > max 거부', () => parsePartRestorationConfig(badImpulse));
    const badSlots = clone();
    (badSlots.assemblyDock.partSlots as unknown[]).pop();
    t.throws('슬롯 4개 거부', () => parsePartRestorationConfig(badSlots));
    const badReach = clone();
    badReach.assemblyDock.wrenchUpperArmMeters = 0.4;
    t.throws('정비 암이 볼트에 닿지 않음 거부', () => parsePartRestorationConfig(badReach));
  });
  return finishTest('step7.config', 'part_restoration.config.json 파서 교차 검사', t);
}

export async function runStep7Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testClampAndTurntable(), testStripping(), testPowerTest(), testDockMount(), testFullAssembly(), testConfig()];
  return buildReport('Step 7 파츠 복원대 · 조립 도크', tests, output);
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
 *  4. 좌측 공방: Step 7 파츠 복원대(PartRestorationBench: 턴테이블·바이스·열선 노즐·전원 집게) + 작업등
 *  5. Step 7 중앙 엑소슈트 조립 도크(ExosuitAssemblyDock: 홀로그램 슬롯·공압 정비 암·5구 LED·기동 레버 커버)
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
import { ExosuitAssemblyDock } from './Assembly/ExosuitAssemblyDock.ts';
import type { DockHooks } from './Assembly/ExosuitAssemblyDock.ts';
import { buildTitanDock } from './Hangar/HangarDocks.ts';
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
import { PartRestorationBench } from './Restoration/PartRestorationBench.ts';
import type { RestorationHooks } from './Restoration/PartRestorationBench.ts';
import { loadPartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';
import type { PartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';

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
  /** Step 7 파츠 복원대·조립 도크 설정·외부 연결 (상태 머신·카메라·손·오디오). */
  readonly restoration?: { readonly config?: PartRestorationConfig; readonly hooks?: RestorationHooks & DockHooks };
}

export interface BunkerHangar {
  readonly root: THREE.Group;
  readonly origin: THREE.Vector3;
  readonly registry: InteractionRegistry;
  readonly structure: HangarStructure;
  readonly dock: ExosuitAssemblyDock;
  readonly bench: PartRestorationBench;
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
  buildTitanDock(ctx);
  const restorationConfig = o.restoration?.config ?? loadPartRestorationConfig();
  const restorationHooks = o.restoration?.hooks ?? {};
  const dock = new ExosuitAssemblyDock({ ctx, bus: o.bus, parts: o.parts, partsConfig: o.partsConfig, config: restorationConfig, hooks: restorationHooks, deny: o.deny });
  const bench = new PartRestorationBench({ ctx, bus: o.bus, parts: o.parts, partsConfig: o.partsConfig, config: restorationConfig, hooks: restorationHooks, deny: o.deny });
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
    dock,
    bench,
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
      dock.update(dt, timeSec);
      bench.update(dt, timeSec);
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
      if (bench.spot) bench.spot.intensity = L.benchSpotIntensity * Math.max(blend, bench.cameraOverride.active ? 1 : 0);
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
 *   Step 7: 복원대 통전 시험을 마치면 절차적 내부 본체(RestoredPartModel)로 겉모습이 통째로 바뀐다 (setRestoredModel).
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
  private restoredModel: THREE.Object3D | null = null;
  private restoredFit = 1;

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

  /** 파츠 표시 이름 (석화·복원 접두어 없이). */
  get partDisplayName(): string {
    return this.partName;
  }

  /** Step 7: 복원된 내부 본체 (없으면 null). */
  get restoredModelNode(): THREE.Object3D | null {
    return this.restoredModel;
  }

  /** 손에 들 때 내부 본체 축척 (가장 긴 변을 운반 상자 가장 긴 변에 맞춤). */
  get restoredHandScale(): number {
    return this.restoredFit;
  }

  /**
   * Step 7: 복원 완료된 절차적 내부 본체로 겉모습을 바꾼다 (석화 껍질·코어는 숨긴다).
   * modelSize = 본체 실제 크기(m, 도크 슬롯 scale). 손에서는 운반 상자 크기에 맞춰 줄이고, 도크에서는 1배로 돌아간다.
   */
  setRestoredModel(model: THREE.Object3D, modelSize: readonly [number, number, number]): void {
    for (const child of this.visual.children) if (child !== model) child.visible = false;
    model.removeFromParent();
    this.visual.add(model);
    this.restoredModel = model;
    this.restoredFit = Math.max(...this.size) / Math.max(...modelSize);
    model.position.set(0, 0, 0);
    model.quaternion.identity();
    model.scale.setScalar(this.restoredFit);
    model.visible = true;
    this.visual.visible = true;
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

## src/Bunker/Carry/CarryProp.ts (수정)

````typescript
/**
 * 운반 물체 공통 몸체: Rapier 동역학 상자 강체 + 월드 장면 시각 메시.
 * - 바닥에 있을 때: 동역학(dynamic) 강체로 쌓이고 굴러 떨어진다 (CCD 켬, CarryProp 충돌 그룹).
 * - 손에 들렸을 때: 강체를 끄고(setEnabled false) 시각 메시는 운반 슬롯이 1인칭 앵커로 옮긴다.
 * - 설비에 고정될 때(바이스·도크): 고정(fixed) 강체로 바꾸고 다시 집을 수 없게 잠근다.
 * - Step 7: 설비가 직접 붙잡을 때(holdInFixture): 강체를 끄고 잠근다 — 시각 메시는 설비(복원대 턴테이블·도크 슬롯)가 움직인다.
 * 내려놓는 위치(position)는 물체 바닥 중심 기준이다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { CarryKind, CarryPayload, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import { GROUPS_CARRY_PROP } from '../../Core/Physics/CollisionGroups.ts';
import type { CarryItemsConfig, Vec3Tuple } from '../../Data/Configs/BunkerHangarConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export interface CarryPropContext {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly items: CarryItemsConfig;
  /** 바닥에 놓인 물체의 시각 메시가 붙는 월드 장면 부모. */
  readonly worldParent: THREE.Object3D;
  readonly visuals: boolean;
}

export abstract class CarryProp implements ICarryableItem {
  readonly itemId: string;
  abstract readonly carryKind: CarryKind;
  readonly visual = new THREE.Group();
  readonly size: Vec3Tuple;

  protected readonly ctx: CarryPropContext;
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private carried = false;
  private locked = false;
  private disposed = false;
  private readonly highlightMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly highlightBase: number[] = [];

  protected constructor(ctx: CarryPropContext, itemId: string, size: Vec3Tuple, massKg: number) {
    this.ctx = ctx;
    this.itemId = itemId;
    this.size = size;
    const R = ctx.rapier;
    this.body = ctx.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setLinearDamping(ctx.items.linearDamping)
        .setAngularDamping(ctx.items.angularDamping)
        .setCcdEnabled(true)
        .setCanSleep(true),
    );
    const volume = size[0] * size[1] * size[2];
    this.collider = ctx.world.createCollider(
      R.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
        .setDensity(massKg / volume)
        .setFriction(0.9)
        .setRestitution(0.02)
        .setCollisionGroups(GROUPS_CARRY_PROP)
        .setSolverGroups(GROUPS_CARRY_PROP),
      this.body,
    );
    this.visual.name = `CarryProp_${itemId}`;
    ctx.worldParent.add(this.visual);
  }

  abstract get displayName(): string;
  abstract get payload(): CarryPayload;
  /** 포커스 라벨 (예: "[E] 화산 슬래그 원석 바구니 들기 (10)"). */
  abstract get pickupPrompt(): string;

  get isCarried(): boolean {
    return this.carried;
  }

  /** 설비에 고정되어 다시 집을 수 없는가. */
  get pickupLocked(): boolean {
    return this.locked;
  }

  get colliderHandle(): number {
    return this.collider.handle;
  }

  get physicsCollider(): RAPIER.Collider {
    return this.collider;
  }

  get rigidBody(): RAPIER.RigidBody {
    return this.body;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** 물체 중심의 월드 위치. */
  worldCenter(out: THREE.Vector3): THREE.Vector3 {
    const t = this.body.translation();
    return out.set(t.x, t.y, t.z);
  }

  onPickedUp(): void {
    this.carried = true;
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setEnabled(false);
    this.setHighlight(false);
  }

  onPlaced(position: { x: number; y: number; z: number }, yawRad: number, settle: 'dynamic' | 'fixed'): void {
    const R = this.ctx.rapier;
    this.carried = false;
    this.locked = settle === 'fixed';
    this.body.setBodyType(settle === 'fixed' ? R.RigidBodyType.Fixed : R.RigidBodyType.Dynamic, true);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);
    this.body.setTranslation({ x: position.x, y: position.y + this.size[1] / 2, z: position.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setEnabled(true);
    this.visual.removeFromParent();
    this.ctx.worldParent.add(this.visual);
    this.visual.position.set(0, 0, 0);
    this.visual.quaternion.identity();
    this.visual.scale.setScalar(1);
    this.syncVisual();
  }

  /** Step 7: 설비(복원대·도크)가 물체를 직접 붙잡는다 — 강체를 끄고 다시 집을 수 없게 잠근다. 시각 메시는 설비가 다룬다. */
  holdInFixture(): void {
    this.carried = false;
    this.locked = true;
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setEnabled(false);
    this.setHighlight(false);
  }

  /** Step 7: 설비가 놓아준다 — 다시 손으로 집을 수 있다 (강체는 집을 때 계속 꺼져 있다). */
  releaseFromFixture(): void {
    this.locked = false;
  }

  /** 설비가 붙잡은 동안 강체를 끈 채 시각 메시를 직접 움직이는가. */
  get heldByFixture(): boolean {
    return this.locked && !this.body.isEnabled();
  }

  /**
   * Step 7: 손 앵커(카메라 기준 좌표)에 붙은 시각 메시를 화면에 보이던 자리 그대로 월드 부모로 옮긴다.
   * 앵커 부모(뷰모델 카메라)는 원점에 메인 카메라와 같은 방향으로 있으므로, 월드 = 메인 카메라 월드 행렬 × 앵커 로컬 행렬.
   */
  detachVisualToWorld(camera: THREE.Camera): void {
    this.visual.updateMatrix();
    camera.updateMatrixWorld();
    const world = camera.matrixWorld.clone().multiply(this.visual.matrix);
    this.visual.removeFromParent();
    this.ctx.worldParent.add(this.visual);
    this.ctx.worldParent.updateMatrixWorld();
    const local = this.ctx.worldParent.matrixWorld.clone().invert().multiply(world);
    local.decompose(this.visual.position, this.visual.quaternion, this.visual.scale);
  }

  /** 바닥에 있을 때 매 프레임: 강체 위치·회전을 시각 메시에 복사한다. */
  syncVisual(): void {
    if (this.carried || this.disposed || this.heldByFixture) return;
    const t = this.body.translation();
    const r = this.body.rotation();
    this.visual.position.set(t.x, t.y, t.z);
    this.visual.quaternion.set(r.x, r.y, r.z, r.w);
  }

  setHighlight(on: boolean): void {
    this.highlightMaterials.forEach((m, i) => {
      if (on) {
        m.emissive.set(VolcanicPaletteTokens.RestorationCyan.hex.min);
        m.emissiveIntensity = Math.max(this.highlightBase[i], 0.35);
      } else {
        m.emissive.set(m.userData.baseEmissive ?? '#000000');
        m.emissiveIntensity = this.highlightBase[i];
      }
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ctx.world.removeRigidBody(this.body);
    this.visual.removeFromParent();
  }

  /** 하이라이트 대상 재질 등록 (외곽 셸). */
  protected registerHighlight(material: THREE.MeshStandardMaterial): void {
    material.userData.baseEmissive = `#${material.emissive.getHexString()}`;
    this.highlightMaterials.push(material);
    this.highlightBase.push(material.emissiveIntensity);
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
    // Step 7: 받는 설비가 손에 보이던 자리에서부터 물체를 옮겨 갈 수 있게 시각 메시를 같은 화면 위치의 월드로 넘긴다
    const savedPos = item.visual.position.clone();
    const savedQuat = item.visual.quaternion.clone();
    const savedScale = item.visual.scale.clone();
    item.detachVisualToWorld(this.o.camera);
    if (!receiver.receive(item)) {
      // 받기 실패: 손에 그대로 둔다
      item.visual.removeFromParent();
      this.o.anchorParent.add(item.visual);
      item.visual.position.copy(savedPos);
      item.visual.quaternion.copy(savedQuat);
      item.visual.scale.copy(savedScale);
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
      partId: item?.payload.kind === 'CarryablePart' ? item.payload.partId : null,
      partState: item?.payload.kind === 'CarryablePart' ? item.payload.partState : null,
    });
  }
}
````

## src/Bunker/Hangar/HangarDocks.ts (수정)

````typescript
/**
 * 1층 안쪽 타이탄 대형 도크: 1단계부터 압도적 스케일로 비어 있는 7.5m 보행 기체 거치 프레임.
 * (앞쪽 엑소슈트 조립 도크는 Step 7부터 Bunker/Assembly/ExosuitAssemblyDock.ts — 홀로그램 슬롯·정비 암·기동 레버)
 */
import * as THREE from 'three';
import { box, fixedBox, signPanel, strut, PALETTE } from './HangarKit.ts';
import type { HangarBuildContext } from './HangarKit.ts';

export function buildTitanDock(ctx: HangarBuildContext): void {
  const m = ctx.materials;
  const td = ctx.config.layout.titanDock;
  const [tx, , tz] = td.position;
  const w = td.widthMeters;
  const h = td.heightMeters;
  const d = td.depthMeters;
  const group = new THREE.Group();
  group.name = 'TitanLargeDockPlaceholder';
  group.position.set(tx, 0, tz);
  if (ctx.visuals) ctx.root.add(group);
  // 양쪽 격자 탑 (기둥 4개씩)
  for (const side of [-1, 1]) {
    for (const dzz of [-d / 2 + 0.3, d / 2 - 0.3]) {
      box(ctx, [0.42, h, 0.42], [tx + side * (w / 2), h / 2, tz + dzz], { material: m.steel, name: 'TitanDockColumn' });
    }
    if (ctx.visuals) {
      for (let y = 0.8; y < h; y += 1.6) {
        strut(ctx, { x: side * (w / 2), y, z: -d / 2 + 0.3 }, { x: side * (w / 2), y: y + 1.6, z: d / 2 - 0.3 }, 0.06, m.darkSteel, group);
        strut(ctx, { x: side * (w / 2), y, z: d / 2 - 0.3 }, { x: side * (w / 2), y: y + 1.6, z: -d / 2 + 0.3 }, 0.06, m.darkSteel, group);
      }
      // 거치 팔 (안쪽으로 뻗은 크래들) 2단
      for (const y of [h * 0.45, h * 0.78]) {
        box(ctx, [w * 0.28, 0.36, 0.5], [side * (w / 2 - w * 0.14), y, 0], { material: m.stripe, collider: 'none', parent: group });
        box(ctx, [0.3, 0.7, 0.9], [side * (w / 2 - w * 0.28), y, 0], { material: m.darkSteel, collider: 'none', parent: group });
      }
    }
  }
  // 상부 헤더 보 + 표시판
  box(ctx, [w + 0.6, 0.7, d], [tx, h + 0.35, tz], { material: m.darkSteel, collider: 'none', name: 'TitanDockHeader' });
  if (ctx.visuals) {
    box(ctx, [w + 0.6, 0.12, 0.2], [0, h + 0.76, -d / 2], { material: m.hazard, collider: 'none', parent: group });
    signPanel(ctx, [
      { text: 'TITAN-CLASS DOCK // EMPTY', color: PALETTE.stripe, size: 0.38 },
      { text: '대형 보행 기체 도크 — 3단계', color: '#F0F8FF', size: 0.26 },
    ], 4.2, 0.62, [tx, h + 0.35, tz - d / 2 - 0.01], Math.PI, { border: PALETTE.stripe, emissive: 0.7 });
    // 바닥 발 고정 클램프 2개 (빈 자리)
    for (const side of [-1, 1]) {
      box(ctx, [1.6, 0.06, 2.2], [side * 1.4, 0.03, 0], { material: m.hazard, collider: 'none', parent: group });
      box(ctx, [0.3, 0.5, 2.2], [side * 1.4 + side * 0.95, 0.25, 0], { material: m.darkSteel, collider: 'none', parent: group });
    }
    // 등판 프레임 (뒤쪽 X 보강)
    strut(ctx, { x: -w / 2, y: 0.5, z: d / 2 - 0.3 }, { x: w / 2, y: h - 0.4, z: d / 2 - 0.3 }, 0.08, m.darkSteel, group);
    strut(ctx, { x: w / 2, y: 0.5, z: d / 2 - 0.3 }, { x: -w / 2, y: h - 0.4, z: d / 2 - 0.3 }, 0.08, m.darkSteel, group);
    // 꼭대기 경고등 (빈 도크 대기)
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), m.coldLed);
      lamp.position.set(side * (w / 2), h + 0.85, -d / 2 + 0.3);
      group.add(lamp);
    }
  }
  // 바닥 클램프 받침 (물리)
  for (const side of [-1, 1]) fixedBox(ctx, [0.3, 0.5, 2.2], [tx + side * 1.4 + side * 0.95, 0.25, tz]);
}
````

## src/Bunker/Hangar/HangarWorkshops.ts (수정)

````typescript
/**
 * 좌우 공방 구역 + 입구 쪽 강화 단말기 프레임.
 * - 우측 2차 가공 공방 베이스: Step 6 설비 3종(고압 용광로·열에너지 추출기·화학 정제기) 받침대, 구리 전력 배선,
 *   바닥 자석 컨베이어 연결 소켓 3개(IAttachableConveyorSocket, 1단계에서는 미연결 상태 유지).
 * - 좌측 정밀 복원 구역 벽면 표시판 (작업대 본체·바이스·노즐·전원 집게는 Step 7 PartRestorationBench).
 * - 다이제틱 강화 단말기 프레임 (Step 8 연동용 물리 콘솔).
 */
import * as THREE from 'three';
import type { IAttachableConveyorSocket } from '../../Core/Contracts/IAttachableConveyorSocket.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { isBulkRawMaterial } from '../../Data/Enums/index.ts';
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
  readonly terminal: IInteractable;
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

  // ───────── 좌측 정밀 복원 구역: 벽면 표시판 (작업대 본체는 Step 7 Restoration/PartRestorationBench.ts) ─────────
  const wl = L.workshopLeft;
  if (ctx.visuals) {
    signPanel(ctx, [
      { text: 'PART RESTORATION BENCH', color: PALETTE.cyan, size: 0.32 },
      { text: '파츠 복원대 · 석화 파츠를 바이스에 고정', color: '#F0F8FF', size: 0.22 },
    ], 2.4, 0.52, [-halfW + 0.02, 2.4, wl.benchZ], Math.PI / 2, { border: PALETTE.cyan, emissive: 0.6 });
  }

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
    terminal,
    update: (_dt, timeSec) => {
      if (terminalScreen) terminalScreen.emissiveIntensity = 0.12 + 0.06 * (0.5 + 0.5 * Math.sin(timeSec * 1.3));
    },
  };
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
| `Hangar/HangarDocks.ts` | 비어 있는 타이탄 도크 (엑소슈트 도크는 Step 7에서 `Assembly/`로 이동) |
| `Hangar/HangarWorkshops.ts` | 2차 가공 공방 받침대 3종(컨베이어 소켓 잠김) · 복원 공방 벽 표지 · 업그레이드 단말 |
| `Carry/` | 양손 운반 (`CarrySlotController`: 들기 0.28초·흔들림·G 내려놓기), 원석 바구니·파츠 실물 |
| `Interaction/` | 시선 구 캐스트 2.4m 상호작용, 벙커 HUD(조준점·라벨·안내·운반 표시) |
| `Recovery/BunkerRecoveryBin.ts` | 재고 ↔ 회수함 실물 맞추기 (바구니 10개 단위, 손실 뒤 남은 양만 스폰) |
| `Processing/` | Step 6 2차 가공 공방: `BaseProcessingStation`(IDLE → ACTIVE_SPECTACLE → BACKGROUND_RUNNING, 소수 나머지 버퍼, 자동화 소켓) + `FurnaceStation`·`ThermalExtractorStation`·`ChemicalRefinerStation`, 호퍼(`HopperIntake`), 배출 트레이(`OutputTray`), 입자·배선 펄스(`WorkshopFx`), 조립(`ProcessingWorkshop`) |
| `Restoration/` | Step 7 파츠 복원대 (`PartRestorationBench`: EMPTY → CLAMPED → STRIPPING → POWER_TEST → COMPLETE_AND_PICKUP), 바이스·턴테이블(A·D 2.4 rad/s), 마우스 드래그 열선 박리(체류 0.09초, Rapier 껍질 청크 16개, 90% 자동 마무리), 전원 집게 → 토글 스위치 통전 시험, 5종 절차적 이중 메시(`ProceduralExosuitPartFactory`), 상단 HUD(`RestorationViewHud`) |
| `Assembly/ExosuitAssemblyDock.ts` | Step 7 중앙 엑소슈트 조립 도크: 손에 든 파츠 슬롯만 홀로그램·시선 콜라이더, 0.4초 안착 → 2관절 IK 공압 렌치 0.65초 체결·불꽃, LED 청록, 5/5 → 비콘 청록 + 기동 레버 커버 개방 |
| `Console/` | 원격 관제 콘솔(모니터 미리보기), 0.65초 줌 → 0.35초 동기화 글리치 → 출격 / 귀환 핸드오프 |

검증: `node src/Debug/runVerifiers.ts` (Step 5 = `Debug/Step5BunkerVerifier.ts`, Step 6 = `Debug/Step6WorkshopVerifier.ts`, Step 7 = `Debug/Step7RestorationVerifier.ts`),
브라우저 `window.__volcano.bunker` (키 6·7·8·U), `window.__volcano.workshop` (키 5 공방 순간이동 · Y RefineryYield +1 · I 시험 원석 바구니).
가공 설비 수치는 모두 `Data/Configs/processing_stations.config.json`, 정제 배율은 stage1 RefineryYield 수식(1.0 + 0.15 × (Lv − 1))에서 온다.
`window.__volcano.restoration` (키 4 석화 파츠 5종 회수함 스폰 · - 복원대 앞 · = 도크 앞).
복원·도크 수치는 모두 `Data/Configs/part_restoration.config.json`, 청크 크기·자동 마무리 임계는 `Core/Formulas/RestorationFormulas.ts` 수식에서 온다.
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
  /** Step 7 추가: 손에 든 것이 파츠면 그 파츠 id와 상태 (도크 홀로그램 슬롯 표시용). */
  readonly partId?: ExosuitPartId | null;
  readonly partState?: PartLifecycleState | null;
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

/** Step 7 추가: 파츠 복원대 단계. */
export type RestorationBenchState = 'EMPTY' | 'CLAMPED' | 'STRIPPING' | 'POWER_TEST' | 'COMPLETE_AND_PICKUP';

/** Step 7 추가: 파츠 복원대 상태·껍질 제거율이 바뀜 (작업대 표시기·복원 시점 상단 안내 한 줄). */
export interface RestorationBenchChangedEvent {
  readonly state: RestorationBenchState;
  readonly partId: ExosuitPartId | null;
  readonly removedChunks: number;
  readonly totalChunks: number;
  readonly strippedRatio: number;
  /** POWER_TEST 세부 단계: 집게 대기 → 스위치 대기 → 가동 중. */
  readonly powerStep: 'none' | 'awaitClamp' | 'awaitSwitch' | 'spinUp' | 'done';
}

/** Step 7 추가: 화산 껍질 청크 하나가 본체에서 분리됨 (열선 체류 / 90% 자동 마무리). */
export interface CrustChunkDetachedEvent {
  readonly partId: ExosuitPartId;
  readonly chunkIndex: number;
  readonly cause: 'heat' | 'autoFinish';
  readonly removedChunks: number;
  readonly totalChunks: number;
}

/** Step 7 추가: 도크 정비 암 볼트 체결 순간 — 파츠가 MountedOnDock으로 확정됨. */
export interface DockPartMountedEvent {
  readonly partId: ExosuitPartId;
  readonly mountedCount: number;
  readonly totalRequired: number;
}

/** Step 7 추가: 5/5 장착 완료 — 비콘 청록 전환, 기동 레버 잠금 커버 개방. */
export interface ExosuitDockCompletedEvent {
  readonly mountedCount: number;
}

/** Step 7 추가: 커버가 열린 엑소슈트 기동 레버를 당김 (Step 8 최초 탑승 피날레가 구독한다). */
export interface ExosuitIgnitionRequestedEvent {
  readonly mountedCount: number;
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
  RestorationBenchChanged: RestorationBenchChangedEvent;
  CrustChunkDetached: CrustChunkDetachedEvent;
  DockPartMounted: DockPartMountedEvent;
  ExosuitDockCompleted: ExosuitDockCompletedEvent;
  ExosuitIgnitionRequested: ExosuitIgnitionRequestedEvent;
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
export * from './RestorationFormulas.ts';
````

## src/Core/Physics/CollisionGroups.ts (수정)

````typescript
/**
 * Rapier 충돌 그룹 (InteractionGroups = 상위 16비트 소속 | 하위 16비트 상대 필터).
 * 두 콜라이더는 (A.소속 & B.필터) && (B.소속 & A.필터)일 때만 부딪힌다.
 * Step 3: 파쇄 파편이 드론 캡슐 앞길을 막지 않도록 파편과 드론은 서로 필터에서 뺀다.
 */
export const CollisionLayer = {
  World: 1 << 0,
  Drone: 1 << 1,
  BreakableNode: 1 << 2,
  Shard: 1 << 3,
  /** Step 4: 귀환 해치 같은 센서(통과형 트리거). 드론하고만 교차를 감지한다. */
  Trigger: 1 << 4,
  /** Step 5: 벙커 인간 캡슐 (1.8m). */
  Human: 1 << 5,
  /** Step 5: 회수함 바구니·석화 파츠 같은 운반 물체 (동적 강체). */
  CarryProp: 1 << 6,
  /** Step 5: 시선 상호작용 대상 표시 비트 (콘솔·레버·운반 물체·받침대). 충돌이 아니라 질의용이다. */
  Interactable: 1 << 7,
  /** Step 7: 파츠 복원대에서 떨어져 나간 화산 껍질 청크 (작업대 트레이 위로 튀어 구르는 동적 강체). */
  CrustChunk: 1 << 8,
} as const;

export type CollisionLayer = (typeof CollisionLayer)[keyof typeof CollisionLayer];

export function interactionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export function groupsMembership(groups: number): number {
  return (groups >>> 16) & 0xffff;
}

export function groupsFilter(groups: number): number {
  return groups & 0xffff;
}

/** 두 그룹이 서로 부딪히는지 (Rapier 규칙과 같은 판정). */
export function groupsInteract(a: number, b: number): boolean {
  return (groupsMembership(a) & groupsFilter(b)) !== 0 && (groupsMembership(b) & groupsFilter(a)) !== 0;
}

const L = CollisionLayer;

/** 지면·벙커·단차 등 정적 지형. */
export const GROUPS_WORLD = interactionGroups(L.World, L.Drone | L.BreakableNode | L.Shard | L.Human | L.CarryProp | L.CrustChunk);
/** 드론 캡슐: 지형·파괴 노드와만 부딪힌다 (파편 통과). */
export const GROUPS_DRONE = interactionGroups(L.Drone, L.World | L.BreakableNode | L.Trigger);
/** 센서 트리거 (귀환 해치): 드론과만 교차. 지면·조준 질의(QUERY_*)에는 잡히지 않는다. */
export const GROUPS_TRIGGER = interactionGroups(L.Trigger, L.Drone);
/** 파괴 노드 (용암 기포·잔해). */
export const GROUPS_BREAKABLE_NODE = interactionGroups(L.BreakableNode, L.World | L.Drone | L.Shard);
/** 파쇄 파편: 지형·노드·다른 파편과만 부딪힌다. */
export const GROUPS_SHARD = interactionGroups(L.Shard, L.World | L.BreakableNode | L.Shard);
/** Step 5: 벙커 인간 캡슐 — 구조물과 운반 물체에 막힌다 (드론·센서와는 무관). */
export const GROUPS_HUMAN = interactionGroups(L.Human, L.World | L.CarryProp);
/** Step 5: 상호작용 가능한 고정 설비 (콘솔·레버·복원대): 벽처럼 막고 시선 질의에도 잡힌다. */
export const GROUPS_INTERACTABLE_FIXTURE = interactionGroups(L.World | L.Interactable, L.Drone | L.BreakableNode | L.Shard | L.Human | L.CarryProp | L.CrustChunk);
/**
 * Step 7: 시선 질의에만 잡히는 표시용 상호작용 영역 (도크 홀로그램 슬롯). 아무것과도 부딪히지 않는다:
 * 소속은 Interactable뿐이라 인간·운반 물체·껍질 청크 필터에 없고, 필터의 Human 비트는 질의(소속 0xffff) 통과용이다.
 */
export const GROUPS_SIGHT_ONLY = interactionGroups(L.Interactable, L.Human);
/** Step 7: 박리된 화산 껍질 청크 — 작업대(구조물·설비)와 다른 청크하고만 부딪힌다 (사람 길을 막지 않는다). */
export const GROUPS_CRUST_CHUNK = interactionGroups(L.CrustChunk, L.World | L.CrustChunk);
/** Step 5: 운반 물체 (동적 강체): 구조물·다른 운반 물체·인간과 부딪히고 시선 질의에 잡힌다. */
export const GROUPS_CARRY_PROP = interactionGroups(L.CarryProp | L.Interactable, L.World | L.CarryProp | L.Human);
/** Step 5: 인간 시선 질의 — 벽에 가린 대상은 못 잡도록 구조물과 상호작용 대상을 함께 맞힌다. */
export const QUERY_HUMAN_SIGHT = interactionGroups(0xffff, L.World | L.Interactable | L.CarryProp);
/** Step 5: 운반 물체 내려놓기 바닥 탐색 (구조물 + 다른 운반 물체 위). */
export const QUERY_DROP_SURFACE = interactionGroups(0xffff, L.World | L.CarryProp);
/** 질의용: 지형만 / 노드만 / 지형+노드. */
export const QUERY_WORLD_ONLY = interactionGroups(0xffff, L.World);
export const QUERY_NODES_ONLY = interactionGroups(0xffff, L.BreakableNode);
export const QUERY_WORLD_AND_NODES = interactionGroups(0xffff, L.World | L.BreakableNode);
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
export * from './PartRestorationConfig.ts';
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
import type { PartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';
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
export function createSim(processing: { refineryYieldLevel?: () => number } = {}, restoration: { config?: PartRestorationConfig } = {}): Sim {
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
  const camera = new THREE.PerspectiveCamera(H.camera.fovDeg, 16 / 10, 0.03, 900);
  scene.add(camera);
  const hangar = buildBunkerHangar({
    rapier: RAPIER, world, bus, config: hangarConfig, parts, partsConfig, inventory, propParent: scene,
    // Step 7: main.ts와 같은 복원대·도크 연결 (상태 머신·카메라·1.8m 눈·손·사람 위치)
    restoration: {
      config: restoration.config,
      hooks: {
        gsm,
        camera: () => camera,
        humanEye: () => human.eyeNode,
        carry: () => carry,
        playerPosition: () => (human.isActive ? human.interpolatedPosition : null),
      },
    },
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
  // 시점 감독 (main.ts와 동일: 복원대 포커스 → 콘솔 전환 → 활성 기체 눈)
  const bench = sim.hangar.bench.cameraOverride;
  const ov = bench.active ? bench : sim.link.cameraOverride;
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
 * 터미널 실행용: `npm run verify` (Step 1 ~ Step 7). 하나라도 실패하면 종료 코드 1.
 * Node의 TypeScript 타입 제거 실행 기능으로 그대로 돌린다.
 */
import { runStep1Verification } from './Step1ArchitectureVerifier.ts';
import { runStep2Verification } from './Step2RigVerifier.ts';
import { runStep3Verification } from './Step3HarvestVerifier.ts';
import { runStep4Verification } from './Step4ExteriorVerifier.ts';
import { runStep5Verification } from './Step5BunkerVerifier.ts';
import { runStep6Verification } from './Step6WorkshopVerifier.ts';
import { runStep7Verification } from './Step7RestorationVerifier.ts';

const step1 = runStep1Verification(console);
const step2 = await runStep2Verification(console);
const step3 = await runStep3Verification(console);
const step4 = await runStep4Verification(console);
const step5 = await runStep5Verification(console);
const step6 = await runStep6Verification(console);
const step7 = await runStep7Verification(console);
const nodeProcess = (globalThis as { process?: { exitCode?: number } }).process;
if (nodeProcess) nodeProcess.exitCode = step1.pass && step2.pass && step3.pass && step4.pass && step5.pass && step6.pass && step7.pass ? 0 : 1;
````

## src/Rigs/Shared/DesktopInput.ts (수정)

````typescript
/**
 * PC 키보드·마우스 입력. 게임 로직을 직접 알지 못하고, 넘겨받은 콜백만 부른다.
 * - Pointer Lock API: 캔버스 클릭으로 잠그고, 잠긴 동안의 movementX/Y를 시선 입력으로 넘긴다.
 * - WASD / 방향키: 앞뒤·좌우 축(−1~1)으로 모아 넘긴다.
 */
export interface DesktopInputHandlers {
  onLook(movementX: number, movementY: number): void;
  onMove(forward: number, right: number): void;
  onPrimary?(event: MouseEvent): void;
  /** 주 버튼을 뗐을 때 (홀드 연타 종료). */
  onPrimaryRelease?(event: MouseEvent): void;
  /** Step 4: 보조 버튼(우클릭) — 파츠 스캐너. 잠금 중에만. */
  onSecondary?(event: MouseEvent): void;
  onKey?(event: KeyboardEvent): void;
  onPointerLockChange?(locked: boolean): void;
  /**
   * Step 7: 포인터 잠금이 풀린 자유 커서 상태(PART_RESTORATION_VIEW)의 마우스 — 캔버스 기준 정규 좌표(NDC −1~1).
   * 잠긴 동안에는 부르지 않는다 (1인칭 시선·상호작용과 겹치지 않게).
   */
  onCursorDown?(ndcX: number, ndcY: number, button: number, event: MouseEvent): void;
  onCursorMove?(ndcX: number, ndcY: number, movementX: number, event: MouseEvent): void;
  onCursorUp?(button: number, event: MouseEvent): void;
}

/** 브라우저가 첫 잠금 직후 보내는 비정상적으로 큰 이동값을 걸러내는 한계(픽셀). */
const MAX_POINTER_DELTA = 300;

export class DesktopInput {
  private readonly canvas: HTMLElement;
  private readonly handlers: DesktopInputHandlers;
  private readonly pressed = new Set<string>();
  private readonly listeners: Array<[EventTarget, string, EventListener]> = [];

  constructor(canvas: HTMLElement, handlers: DesktopInputHandlers) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.listen(document, 'mousemove', (e) => {
      const m = e as MouseEvent;
      if (!this.isLocked) {
        if (this.handlers.onCursorMove) {
          const [x, y] = this.toNdc(m);
          this.handlers.onCursorMove(x, y, Math.abs(m.movementX) > MAX_POINTER_DELTA ? 0 : m.movementX, m);
        }
        return;
      }
      if (Math.abs(m.movementX) > MAX_POINTER_DELTA || Math.abs(m.movementY) > MAX_POINTER_DELTA) return;
      this.handlers.onLook(m.movementX, m.movementY);
    });
    this.listen(canvas, 'mousedown', (e) => {
      const m = e as MouseEvent;
      if (m.button === 0 && this.isLocked) this.handlers.onPrimary?.(m);
      if (m.button === 2 && this.isLocked) this.handlers.onSecondary?.(m);
      if (!this.isLocked && this.handlers.onCursorDown) {
        const [x, y] = this.toNdc(m);
        this.handlers.onCursorDown(x, y, m.button, m);
      }
    });
    // 우클릭 메뉴가 조종을 가로막지 않게
    this.listen(canvas, 'contextmenu', (e) => e.preventDefault());
    this.listen(document, 'mouseup', (e) => {
      const m = e as MouseEvent;
      if (m.button === 0) this.handlers.onPrimaryRelease?.(m);
      if (!this.isLocked) this.handlers.onCursorUp?.(m.button, m);
    });
    this.listen(document, 'pointerlockchange', () => {
      if (!this.isLocked) {
        this.pressed.clear();
        this.handlers.onPrimaryRelease?.(new MouseEvent('mouseup'));
      }
      this.emitMove();
      this.handlers.onPointerLockChange?.(this.isLocked);
    });
    this.listen(window, 'keydown', (e) => {
      const k = e as KeyboardEvent;
      if (k.repeat) return;
      this.pressed.add(k.code);
      this.emitMove();
      this.handlers.onKey?.(k);
    });
    this.listen(window, 'keyup', (e) => {
      this.pressed.delete((e as KeyboardEvent).code);
      this.emitMove();
    });
    this.listen(window, 'blur', () => {
      this.pressed.clear();
      this.emitMove();
    });
  }

  get isLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** 지금 눌려 있는 키인가 (예: ShiftLeft 달리기). 포인터 잠금이 풀리면 모두 떼어진 것으로 본다. */
  isKeyDown(code: string): boolean {
    return this.pressed.has(code);
  }

  requestLock(): void {
    if (!this.isLocked) void this.canvas.requestPointerLock();
  }

  releaseLock(): void {
    if (this.isLocked) document.exitPointerLock();
  }

  dispose(): void {
    for (const [target, type, listener] of this.listeners.splice(0)) target.removeEventListener(type, listener);
  }

  /** 캔버스 기준 정규 좌표 (왼쪽 아래 −1, 오른쪽 위 +1). */
  private toNdc(m: MouseEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(1, r.width);
    const h = Math.max(1, r.height);
    return [((m.clientX - r.left) / w) * 2 - 1, -(((m.clientY - r.top) / h) * 2 - 1)];
  }

  private emitMove(): void {
    const axis = (pos: string[], neg: string[]) =>
      (pos.some((c) => this.pressed.has(c)) ? 1 : 0) - (neg.some((c) => this.pressed.has(c)) ? 1 : 0);
    this.handlers.onMove(axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']), axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']));
  }

  private listen(target: EventTarget, type: string, listener: EventListener): void {
    target.addEventListener(type, listener);
    this.listeners.push([target, type, listener]);
  }
}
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
import { loadPartRestorationConfig } from './Data/Configs/PartRestorationConfig.ts';
import { RestorationAndDockAudio } from './Audio/RestorationAndDockAudio.ts';
import { RestorationViewHud } from './Bunker/Restoration/RestorationViewHud.ts';
import { Step7RestorationHarness } from './Debug/Step7RestorationHarness.ts';
import { runStep7Verification } from './Debug/Step7RestorationVerifier.ts';
import { GAME_STATE_POLICIES } from './Core/StateMachine/GameState.ts';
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
  // Step 7: 파츠 복원대·조립 도크
  let restorationAudio: RestorationAndDockAudio | null = null;
  const restorationConfig = hangarConfig ? loadPartRestorationConfig() : null;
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
        // Step 7: 복원대(상태 머신 PART_RESTORATION_VIEW·카메라 포커스·양손 회수) + 조립 도크(반경 판정·정비 암 오디오)
        restoration: {
          config: restorationConfig ?? undefined,
          hooks: {
            gsm,
            camera: () => camera,
            humanEye: () => human?.getCameraAnchor().node ?? null,
            carry: () => carry,
            audio: () => restorationAudio,
            playerPosition: () => (human?.isActive ? human.interpolatedPosition : null),
          },
        },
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
    if (!restorationAudio && restorationConfig && audioRouter.inputNode) restorationAudio = new RestorationAndDockAudio(ctx, audioRouter.inputNode, restorationConfig.audio);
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
  const restorationHud = hangar ? new RestorationViewHud(app, bus, gsm.current) : null;
  const restorationView = () => gsm.current === GameState.PART_RESTORATION_VIEW && hangar !== null;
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
    // 시작 안내(클릭해서 잠금)는 잠금이 필요한 상태에서만: 정밀 복원 시점은 자유 커서가 정상이다
    onPointerLockChange: (locked) => harness?.setPointerLocked(locked || !GAME_STATE_POLICIES[gsm.current].cursorLocked),
    // Step 7: 자유 커서 — 좌클릭 드래그 = 열선 박리·집게/스위치 클릭, 우클릭 드래그 = 턴테이블 회전
    onCursorDown: (x, y, button) => {
      unlockAudio();
      if (restorationView()) hangar!.bench.pointerDown(x, y, button);
    },
    onCursorMove: (x, y, movementX) => {
      if (restorationView()) hangar!.bench.pointerMove(x, y, movementX);
    },
    onCursorUp: (button) => hangar?.bench.pointerUp(button),
  });
  // 상태 전이 훅: 정밀 복원 시점에 들어가면 포인터 잠금을 풀고, 벙커 1인칭으로 돌아오면 다시 잠근다
  bus.subscribe('GameStateChanged', (e) => {
    const policy = GAME_STATE_POLICIES[e.current];
    if (!policy.cursorLocked) input?.releaseLock();
    else if (e.previous === GameState.PART_RESTORATION_VIEW) input?.requestLock();
    harness?.setPointerLocked((input?.isLocked ?? false) || !policy.cursorLocked);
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
  const step7 =
    step5 && hangar && human && carry && restorationConfig && bunkerHud && restorationHud
      ? new Step7RestorationHarness({ bus, gsm, hangar, carry, human, bunker: step5, parts, partsConfig, hud: restorationHud, config: restorationConfig, audio: () => restorationAudio, camera })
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
    // Step 7: 정밀 복원 시점의 A·D = 턴테이블 회전 (이동은 상태 정책이 잠근다)
    hangar?.bench.setRotateAxis(restorationView() ? (step7?.scriptedRotate ?? keyboardMove.right) : 0);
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

    // 시점 감독: 복원대 포커스 → 콘솔 전환 덮어쓰기 → 활성 기체의 눈 앵커
    const benchOverride = hangar?.bench.cameraOverride;
    const override = benchOverride?.active ? benchOverride : link?.cameraOverride;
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
    restorationHud?.update(dt);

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

/** Step 1~7 자동 검증을 콘솔에 남기고, 실패했을 때만 화면에 띄운다. */
async function runVerifiers(): Promise<void> {
  const step1 = runStep1Verification(console);
  const step2 = await runStep2Verification(console);
  const step3 = await runStep3Verification(console);
  const step4 = await runStep4Verification(console);
  const step5 = await runStep5Verification(console);
  const step6 = await runStep6Verification(console);
  const step7 = await runStep7Verification(console);
  for (const report of [step1, step2, step3, step4, step5, step6, step7]) if (!report.pass) showVerifierOverlay(report);
}

void boot();
````
