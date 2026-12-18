import * as THREE from 'three';
import type { HitResult, ShatterResult, StrikeContext, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import type { IHarvestTool } from '../../Core/Contracts/IHarvestTool.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { Signal } from '../../Core/Events/Signal.ts';
import { evaluateFormula } from '../../Core/Formulas/FormulaDefinition.ts';
import {
  evaluateChiselTier,
  evaluateHammerTimeline,
  evaluateRandomCount,
  evaluateSplashDamage,
  evaluateStrikeIntervalSec,
  isWithinInputBuffer,
} from '../../Core/Formulas/HarvestFormulas.ts';
import type { HammerTimeline } from '../../Core/Formulas/HarvestFormulas.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade } from '../../Data/Configs/ConfigLoader.ts';
import type { Stage1BalanceConfig } from '../../Data/Configs/ConfigSchema.ts';
import { AudioFrequencyBand, RawMaterialType } from '../../Data/Enums/index.ts';
import type { HitStop } from '../Feel/HitStop.ts';
import type { BreakableNodeField } from '../Nodes/BreakableNodeField.ts';
import type { HarvestTarget } from '../Nodes/HarvestTarget.ts';
import type { MagneticOreDropSystem, OreSpawnRequest } from '../Ore/MagneticOreDropSystem.ts';
import type { ShardPool } from '../Physics/ShardPool.ts';
import type { AimPose, ForwardProjectionTargeter, TargetHit } from '../Targeting/ForwardProjectionTargeter.ts';
import type { ImpactVfx } from '../Vfx/ImpactVfx.ts';

export type ChiselTier = 1 | 2 | 3;
export type ChiselArm = 'left' | 'right';
export type HammerOutcome = 'whiff' | 'blocked' | 'crack' | 'shatter';
export type HammerPhase = 'ready' | 'windup' | 'recovery';

/** 1인칭 팔 뷰모델 (대규모 개편: 오른팔 일체형 유압 해머 암 IntegratedHammerArm). */
export interface ChiselArmAnimator {
  setChiselTier(tier: ChiselTier): void;
  /** 타격 판정 순간 (Phase B 끝). */
  triggerStrikeRecoil(arm: ChiselArm, isShatterHit: boolean): void;
  /**
   * Phase A 시작: ① 들기(easeOut) → ② 정점 멈칫 → ③ 내리꽂기(t³). isShatterHit = 이번 타격이 파괴 막타일 것으로 예상될 때
   * (더 높이 들고 정점에서 더 오래 멈칫). 실제 결과는 triggerStrikeRecoil이 확정한다.
   */
  beginHammerSwing?(arm: ChiselArm, windupSec: number, strikeSec: number, isShatterHit?: boolean): void;
  /** Phase D 시작: 반동(easeOutBack) → 증기 분출 → 피스톤 재장전. */
  beginHammerRecovery?(arm: ChiselArm, recoverySec: number, outcome: HammerOutcome): void;
}

/** 해머 임팩트 카메라 주스 (Pitch/Roll 펀치, 파괴 흔들림, FOV 펀치). */
export interface HammerJuice {
  readonly pitchRad: number;
  readonly rollRad: number;
  readonly shakeSec: number;
  readonly shakeAmpRad: number;
  readonly shakeHz: number;
  readonly fovPunchDeg: number;
  readonly fovPunchSec: number;
}

/** 카메라 펀치 반동을 받는 쪽 (DroneCameraRig). */
export interface ImpactPunchReceiver {
  /** 뒤로 밀림·위로 들림 + fovPunchDeg만큼 FOV 순간 조임 (탄성 복귀). */
  applyImpactPunch(backMeters: number, pitchUpRad: number, fovPunchDeg?: number): void;
  applyHammerJuice?(juice: HammerJuice): void;
  /** 수정사항 #2: 백스윙 동안 카메라를 pitchRad만큼 따라 올렸다가 타격 펀치로 넘긴다. fovWidenDeg = 들기 동안 FOV 넓힘. */
  applyWindupLift?(pitchRad: number, durationSec: number, fovWidenDeg?: number): void;
}

export interface ChiselAudioSink {
  /** 금속 해머가 현무암을 때리는 소리 (단계 1~3: 균열이 깊을수록 날카로운 크랙 층이 커진다). */
  playChiselStrike(crackStage: 1 | 2 | 3): void;
  playNodeShatter(): void;
  /** Step 4: 티어 부족으로 튕겨 나갈 때의 금속성 '깡' 소리. */
  playBlockedClank?(): void;
  /** Phase A: 짧은 공기 흡입음. */
  playHammerWindup?(): void;
  /** Phase D: 하얀 증기 '치익'. */
  playSteamVent?(): void;
  /** Phase D: 피스톤 재장전 '철컥'. */
  playPistonReload?(): void;
}

export interface PneumaticChiselDeps {
  readonly bus: GameEventBus;
  readonly config: ChiselHarvestConfig;
  readonly balance: Stage1BalanceConfig;
  readonly targeter: ForwardProjectionTargeter;
  readonly field: BreakableNodeField;
  readonly shards: ShardPool;
  readonly ores: MagneticOreDropSystem;
  readonly hitStop: HitStop;
  /** 매 프레임 눈 위치·정면·Pitch. */
  readonly aim: () => AimPose;
  readonly arms?: ChiselArmAnimator | null;
  readonly punch?: ImpactPunchReceiver | null;
  readonly audio?: ChiselAudioSink | null;
  readonly vfx?: ImpactVfx | null;
  readonly rng?: RandomSource;
}

/**
 * 1단계 타격 도구 = 오른팔 일체형 유압 해머 (IHarvestTool). 클래스 이름은 Step 3 호환을 위해 그대로 둔다.
 * - 비대칭 4단계: A 백스윙(windup) → B 대각선 내려찍기 → [타격 판정] → C 히트스톱(일반 0.025s / 파괴 0.05s) → D 반동·재장전.
 *   Lv.1(주기 0.75s): 클릭 후 0.19s에 타격, 기본 지각은 4타에 파괴. 업그레이드는 주로 D 구간을 줄인다.
 * - 입력 버퍼: D가 끝나기 0.18s 전부터의 클릭은 저장했다가 재장전이 끝나는 즉시 발사 (그보다 이른 클릭은 무시).
 * - 홀드: 주기마다 끊어진 개별 스트로크.
 * - 피해량·주기는 stage1.balance.json(upgrades.config.json 병합)의 ChiselPower·ChiselAttackSpeed 수식.
 * - Tier 1 오른팔 단독 / Tier 2 양팔 교대 / Tier 3 해머 면 열선 코일 + 반경 내 인접 타일·노드 열기 전이.
 */
export class PneumaticChiselTool implements IHarvestTool {
  readonly audioBand = AudioFrequencyBand.Stage1_HighCrispOnly;
  readonly onStrikeExecuted = new Signal<StrikeContext>('ChiselStrikeExecuted');
  readonly onNodeDamaged = new Signal<HitResult>('ChiselNodeDamaged');
  readonly onNodeShattered = new Signal<ShatterResult>('ChiselNodeShattered');
  /** Step 4: 티어 부족으로 튕겨 나간 타격. */
  readonly onStrikeBlocked = new Signal<{ nodeId: string; requiredTier: number; toolTier: number }>('ChiselStrikeBlocked');
  /** 대규모 개편: 스윙 시작(Phase A) 신호 (검증·HUD). */
  readonly onSwingStarted = new Signal<{ arm: ChiselArm; timestampSec: number; timeline: HammerTimeline }>('HammerSwingStarted');

  private readonly d: PneumaticChiselDeps;
  private readonly cfg: ChiselHarvestConfig;
  private readonly rng: RandomSource;
  private tier: ChiselTier = 1;
  private powerLevel = 1;
  private speedLevel = 1;
  private damage = 0;
  private hitsPerSec = 1;
  /** Lv.1 초당 타격 (백스윙 길이 비례 기준). */
  private baseHitsPerSec = 1;
  private held = false;
  private buffered = false;
  private nextArm: ChiselArm = 'right';
  private timeSec = 0;
  private target: TargetHit | null = null;
  private strikes = 0;
  private swings = 0;
  private ignoredClicks = 0;
  private lastArmUsed: ChiselArm = 'right';
  private swingArm: ChiselArm = 'right';
  private readonly centroid = new THREE.Vector3();
  private enabled = true;
  private phase: HammerPhase = 'ready';
  private phaseTime = 0;
  private phaseDuration = 0;
  private recoveryEvents = { steam: false, reload: false };
  private lastOutcome: HammerOutcome = 'whiff';
  private rollSign = 1;

  constructor(deps: PneumaticChiselDeps) {
    this.d = deps;
    this.cfg = deps.config;
    this.rng = deps.rng ?? Math.random;
    this.setUpgradeLevel(1, 1);
  }

  // ───────────── IHarvestTool ─────────────

  get currentTier(): number {
    return this.tier;
  }

  /** 균열 타격의 히트스톱 (파괴 타격은 hammerTimeline.hitstopShatterSec). */
  get hitstopDurationSec(): number {
    return this.cfg.hammerTimeline.hitstopCrackSec;
  }

  /**
   * 주 타격 입력(누름).
   * 준비 상태면 즉시 장전 시작. 재장전 마지막 0.20s 안이면 버퍼에 저장. 그보다 이르면 무시 (해머는 장전 중에 다시 휘두를 수 없다).
   */
  triggerPrimaryStrike(): void {
    if (!this.enabled) return;
    if (this.phase === 'ready') {
      this.beginSwing(0);
      return;
    }
    if (this.phase === 'recovery' && isWithinInputBuffer(this.phaseDuration - this.phaseTime, this.cfg.hammerTimeline.inputBufferSec)) {
      this.buffered = true;
      return;
    }
    this.ignoredClicks++;
  }

  /** 일체형 해머에는 보조 동작이 없다 (2·3단계 도구에서 쓰는 자리). */
  triggerSecondaryAction(): void {}

  setUpgradeLevel(powerLevel: number, speedLevel: number): void {
    this.powerLevel = powerLevel;
    this.speedLevel = speedLevel;
    this.damage = evaluateFormula(findUpgrade(this.d.balance, 'ChiselPower').effectFormula, powerLevel);
    const speedFormula = findUpgrade(this.d.balance, 'ChiselAttackSpeed').effectFormula;
    this.hitsPerSec = evaluateFormula(speedFormula, speedLevel);
    this.baseHitsPerSec = evaluateFormula(speedFormula, 1);
    const te = this.cfg.tierEvolution;
    const tier = evaluateChiselTier(powerLevel, te.tier2UnlockPowerLevel, te.tier3UnlockPowerLevel);
    if (tier !== this.tier || this.strikes === 0) {
      this.tier = tier;
      this.nextArm = 'right';
      this.d.arms?.setChiselTier(tier);
    }
  }

  // ───────────── 입력·갱신 ─────────────

  /** 버튼을 누르고 있는 동안 주기마다 친다. */
  setTriggerHeld(held: boolean): void {
    if (held && !this.held) this.triggerPrimaryStrike();
    this.held = held;
  }

  /** 매 프레임 (시뮬레이션 dt: 히트스톱 동안은 0). 조준 갱신 → 단계 진행 → 타격 판정·재장전·버퍼 발사. */
  update(dt: number, timeSec: number): void {
    this.timeSec = timeSec;
    if (this.enabled) this.refreshTarget();
    if (this.phase === 'ready') {
      if (this.enabled && (this.held || this.buffered)) {
        this.buffered = false;
        this.beginSwing(0);
      }
      return;
    }
    this.phaseTime += dt;
    if (this.phase === 'windup' && this.phaseTime >= this.phaseDuration - 1e-9) {
      const leftover = this.phaseTime - this.phaseDuration;
      this.impact();
      this.phaseTime = leftover;
    }
    if (this.phase === 'recovery') {
      const r = this.phaseDuration > 0 ? this.phaseTime / this.phaseDuration : 1;
      const tl = this.cfg.hammerTimeline;
      if (!this.recoveryEvents.steam && r >= tl.steamVentShare) {
        this.recoveryEvents.steam = true;
        if (this.lastOutcome !== 'whiff') this.d.audio?.playSteamVent?.();
      }
      if (!this.recoveryEvents.reload && r >= tl.reloadShare) {
        this.recoveryEvents.reload = true;
        this.d.audio?.playPistonReload?.();
      }
      if (this.phaseTime >= this.phaseDuration - 1e-9) {
        const leftover = this.phaseTime - this.phaseDuration;
        this.phase = 'ready';
        this.phaseTime = 0;
        if (this.enabled && (this.held || this.buffered)) {
          this.buffered = false;
          this.beginSwing(leftover);
        }
      }
    }
  }

  // ───────────── 조회 ─────────────

  get stats(): { damage: number; hitsPerSec: number; intervalSec: number; powerLevel: number; speedLevel: number; strikes: number; swings: number; ignoredClicks: number; lastArm: ChiselArm } {
    return {
      damage: this.damage,
      hitsPerSec: this.hitsPerSec,
      intervalSec: evaluateStrikeIntervalSec(this.hitsPerSec),
      powerLevel: this.powerLevel,
      speedLevel: this.speedLevel,
      strikes: this.strikes,
      swings: this.swings,
      ignoredClicks: this.ignoredClicks,
      lastArm: this.lastArmUsed,
    };
  }

  /** 현재 레벨의 4단계 타임라인 (결과별 히트스톱 반영). */
  timeline(outcome: HammerOutcome = 'crack'): HammerTimeline {
    return evaluateHammerTimeline(this.hitsPerSec, this.cfg.hammerTimeline, outcome, this.baseHitsPerSec);
  }

  /** 클릭 → 타격 판정까지 (windup + strike). */
  get impactDelaySec(): number {
    return this.timeline().impactDelaySec;
  }

  get swingPhase(): { phase: HammerPhase; t: number; duration: number; buffered: boolean; lastOutcome: HammerOutcome } {
    return { phase: this.phase, t: this.phaseTime, duration: this.phaseDuration, buffered: this.buffered, lastOutcome: this.lastOutcome };
  }

  get currentTarget(): TargetHit | null {
    return this.target;
  }

  // ───────────── 내부 ─────────────

  /**
   * Step 4: 출격(DRONE_SORTIE_FPV) 상태에서만 도구가 동작한다. 끄면 홀드·버퍼를 비우고 조준을 해제한다.
   * 진행 중이던 스윙은 타격 없이 준비 상태로 돌린다. 강제 회수 중에는 타격이 완전히 막힌다.
   */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.held = false;
      this.buffered = false;
      this.phase = 'ready';
      this.phaseTime = 0;
      if (this.target) {
        this.target.node.setTargeted(false);
        this.target = null;
        this.d.bus.publish('StrikeTargetChanged', { nodeId: null, distanceMeters: 0, mode: null, kind: null });
      }
    }
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  private refreshTarget(): void {
    const next = this.d.targeter.findTarget(this.d.aim());
    const prevId = this.target?.node.nodeId ?? null;
    const nextId = next?.node.nodeId ?? null;
    if (this.target && this.target.node !== next?.node) this.target.node.setTargeted(false);
    next?.node.setTargeted(true);
    const modeChanged = (this.target?.mode ?? null) !== (next?.mode ?? null);
    this.target = next;
    if (prevId !== nextId || modeChanged) {
      this.d.bus.publish('StrikeTargetChanged', { nodeId: nextId, distanceMeters: next?.distance ?? 0, mode: next?.mode ?? null, kind: next?.node.targetKind ?? null });
    }
  }

  /** Phase A 시작. elapsed = 이전 단계에서 넘어온 시간 (홀드 연타 주기를 프레임 단위로 어긋나지 않게). */
  private beginSwing(elapsed: number): void {
    const tl = this.timeline();
    const arm: ChiselArm = this.tier === 1 ? 'right' : this.nextArm;
    if (this.tier >= 2) this.nextArm = arm === 'right' ? 'left' : 'right';
    this.swingArm = arm;
    this.swings++;
    this.phase = 'windup';
    this.phaseTime = elapsed;
    this.phaseDuration = tl.impactDelaySec;
    this.d.arms?.beginHammerSwing?.(arm, tl.windupSec, tl.strikeSec, this.predictShatter());
    this.d.audio?.playHammerWindup?.();
    // 백스윙 동안 카메라가 아주 조금 따라 올라가며 힘을 모은다 (FOV도 살짝 넓어졌다가 타격 순간 조여진다)
    this.d.punch?.applyWindupLift?.(THREE.MathUtils.degToRad(this.cfg.impactJuice.windupCameraPitchDeg), tl.windupSec, this.cfg.impactJuice.fovWindupWidenDeg);
    this.onSwingStarted.emit({ arm, timestampSec: this.timeSec, timeline: tl });
    // 아주 높은 레벨에서 넘어온 시간이 판정 시점을 넘으면 바로 판정
    if (this.phaseTime >= this.phaseDuration - 1e-9) {
      const leftover = this.phaseTime - this.phaseDuration;
      this.impact();
      this.phaseTime = leftover;
    }
  }

  /** 지금 조준한 대상이 이번 한 방에 부서질지 (뷰모델이 막타 스윙을 미리 크게 하도록). 판정은 impact()가 다시 한다. */
  private predictShatter(): boolean {
    const node = this.target?.node;
    return !!node && !node.isShattered && node.requiredToolTier <= this.tier && node.currentDurability <= this.damage + 1e-9;
  }

  /** Phase B 끝 = 타격 판정 → Phase C 히트스톱 → Phase D 재장전 시작. */
  private impact(): void {
    const arm = this.swingArm;
    this.lastArmUsed = arm;
    this.strikes++;
    // 내려치는 순간의 대상으로 다시 확인 (장전 중 시선 이동 반영)
    if (this.enabled) this.refreshTarget();
    const target = this.target;
    this.onStrikeExecuted.emit({
      toolTier: this.tier,
      armSide: arm,
      hitsPerSec: this.hitsPerSec,
      timestampSec: this.timeSec,
      targetNodeId: target?.node.nodeId ?? null,
    });
    let outcome: HammerOutcome = 'whiff';
    if (target) {
      const aim = this.d.aim();
      const direction = target.point.clone().sub(aim.origin).normalize();
      const payload: StrikePayload = {
        damage: this.damage,
        toolTier: this.tier,
        hitPoint: target.point,
        hitNormal: target.normal,
        direction,
        spreadsCracks: this.tier >= 3,
        timestampSec: this.timeSec,
      };
      const result = target.node.applyStrike(payload);
      this.onNodeDamaged.emit(result);
      outcome = result.blockedByTier ? 'blocked' : result.shattered ? 'shatter' : 'crack';
      this.feedback(target.node, result, target.point, target.normal, arm);
      // Tier 3: 인접 타일·노드 열기 전이
      if (this.tier >= 3 && !result.blockedByTier) this.heatSplash(target.node, target.point, direction);
      // 파괴된 대상은 조준 후보에서 빠지므로, 바로 다시 찾아 크로스헤어 해제(StrikeTargetChanged)까지 발행한다
      if (result.shattered) this.refreshTarget();
    } else {
      // 허공: 피스톤만 움직인다 (반동·소리 없음)
      this.d.arms?.triggerStrikeRecoil(arm, false);
    }
    this.lastOutcome = outcome;
    this.d.bus.publish('HammerImpact', { outcome, targetKind: target?.node.targetKind ?? null });
    const tl = this.timeline(outcome);
    if (tl.hitstopSec > 0) this.d.hitStop.trigger(tl.hitstopSec);
    this.phase = 'recovery';
    this.phaseTime = 0;
    this.phaseDuration = tl.recoverySec;
    this.recoveryEvents = { steam: false, reload: false };
    this.d.arms?.beginHammerRecovery?.(arm, tl.recoverySec, outcome);
  }

  private juice(kind: 'crack' | 'shatter' | 'blocked'): void {
    const j = this.cfg.impactJuice;
    const deg = THREE.MathUtils.degToRad;
    this.rollSign = -this.rollSign;
    const pitch = kind === 'shatter' ? j.shatterPitchDeg : kind === 'blocked' ? j.strikePitchDeg * 0.6 : j.strikePitchDeg;
    const roll = j.strikeRollDeg * this.rollSign * (kind === 'shatter' ? 1.3 : 1);
    const receiver = this.d.punch;
    // 카메라 펀치: 파괴 막타는 뒤로 밀림 × shatterPunchScale(≥1.5), FOV 조임 −9° (일반 −6°, 1.5배)
    const back = j.impactPunchBackMeters * (kind === 'shatter' ? j.shatterPunchScale : kind === 'blocked' ? 0.6 : 1);
    const fov = kind === 'shatter' ? j.fovShatterPunchDeg : kind === 'blocked' ? j.fovStrikePunchDeg * 0.4 : j.fovStrikePunchDeg;
    receiver?.applyImpactPunch(back, 0, fov);
    if (receiver?.applyHammerJuice) {
      receiver.applyHammerJuice({
        pitchRad: deg(pitch),
        rollRad: deg(roll),
        shakeSec: kind === 'shatter' ? j.shatterShakeDurationSec : 0,
        shakeAmpRad: deg(j.shatterShakeAmplitudeDeg),
        shakeHz: j.shatterShakeHz,
        fovPunchDeg: 0,
        fovPunchSec: 0,
      });
    } else {
      receiver?.applyImpactPunch(back, deg(-pitch) * 0.3);
    }
  }

  private feedback(node: HarvestTarget, result: HitResult, point: THREE.Vector3, normal: THREE.Vector3, arm: ChiselArm): void {
    const feel = this.cfg.impactFeel;
    const j = this.cfg.impactJuice;
    if (result.blockedByTier) {
      // 티어 부족: 금속성으로 튕겨 나간다 (반동 + 스파크만, 균열·피해 없음) → "해머 출력 필요"
      this.d.arms?.triggerStrikeRecoil(arm, false);
      this.juice('blocked');
      this.d.vfx?.strikeBurst(point, normal, 0, feel.sparkCountPerStrike, 1);
      this.d.audio?.playBlockedClank?.();
      const blocked = { nodeId: node.nodeId, requiredTier: node.requiredToolTier, toolTier: this.tier };
      this.onStrikeBlocked.emit(blocked);
      this.d.bus.publish('StrikeBlocked', blocked);
      return;
    }
    if (result.shattered) {
      // 완파: 순간 주황 광원 플래시 (평소 타격보다 강하고 넓게)
      this.d.vfx?.impactFlash(point, j.flashColor, j.flashIntensity * 1.8, j.flashDurationSec * 1.6, j.flashDistanceMeters * 1.5);
    } else {
      this.d.vfx?.impactFlash(point, j.flashColor, j.flashIntensity, j.flashDurationSec, j.flashDistanceMeters);
    }
    if (result.shattered) {
      this.d.arms?.triggerStrikeRecoil(arm, true);
      this.juice('shatter');
      this.shatterNode(node, point);
      return;
    }
    this.d.arms?.triggerStrikeRecoil(arm, false);
    this.juice('crack');
    // 연출 세기 1~3 = 정규화 단계 s(= crackStage / 단계 수)로 (노드 4단계: 1 → 1, 2 → 2, 3 → 3 / 지각 돌 10단계: 1~3 → 1, 4~6 → 2, 7~9 → 3)
    const stageCount = result.stageCount ?? feel.crackStages;
    const s = result.crackStage / stageCount;
    const stage: 1 | 2 | 3 = s < 0.4 ? 1 : s < 0.7 ? 2 : 3;
    const chips = evaluateRandomCount(feel.chipCountMin, feel.chipCountMax, this.rng());
    if (result.residualGlow === 0) {
      // 잔열 없는 초기 균열 (지각 돌 stage 1~3): 회색 돌가루와 작은 파편만, 열기 스파크 없음
      this.d.vfx?.strikeBurst(point, normal, chips, 0, 1);
      this.d.vfx?.stoneDust?.(point, normal, 6);
    } else {
      this.d.vfx?.strikeBurst(point, normal, chips, feel.sparkCountPerStrike, stage);
    }
    this.d.vfx?.shockwaveRing?.(point, j.shockwaveRingRadiusMeters, j.shockwaveRingDurationSec, stage);
    this.d.audio?.playChiselStrike(stage);
  }

  /** 파괴 처리: 파편 폭발(12~16) → 먼지·불씨(20+) → 팝콘 원석 → 신호. 히트스톱은 impact()가 건다. */
  /**
   * 수정사항 #2: 덮개 셀을 모두 걷어 드러난 매몰 파츠를 해머 없이 바로 회수한다 (파편·먼지 + 파츠 원석 튀어나옴).
   * 이미 회수됐으면 false.
   */
  collectUncovered(node: HarvestTarget): boolean {
    if (node.isShattered) return false;
    const point = node.centroid(new THREE.Vector3());
    const result = node.applyStrike({
      damage: node.currentDurability,
      toolTier: Number.MAX_SAFE_INTEGER,
      hitPoint: point,
      hitNormal: new THREE.Vector3(0, 1, 0),
      direction: new THREE.Vector3(0, -1, 0),
      spreadsCracks: false,
      timestampSec: this.timeSec,
    });
    this.onNodeDamaged.emit(result);
    if (!result.shattered) return false;
    this.shatterNode(node, point);
    return true;
  }

  private shatterNode(node: HarvestTarget, point: THREE.Vector3): void {
    const j = this.cfg.impactJuice;
    this.d.shards.burst({ basePosition: node.basePosition, radius: node.type.radiusMeters, height: node.type.heightMeters, material: node.shardMaterial, count: node.shatterDebrisCount });
    this.d.vfx?.shatterBurst(node.basePosition, node.type.radiusMeters, node.type.heightMeters, j.shatterEmberCount, j.shatterDustCount);
    this.d.vfx?.shockwaveRing?.(point, j.shatterDustRingRadiusMeters, j.shockwaveRingDurationSec * 1.6, 4);
    this.d.audio?.playNodeShatter();

    const requests: OreSpawnRequest[] = [];
    const drops: { type: RawMaterialType; amount: number }[] = [];
    for (const drop of node.type.drops) {
      const count = evaluateRandomCount(drop.minCount, drop.maxCount, this.rng());
      for (let i = 0; i < count; i++) requests.push({ type: drop.materialType, unitWeight: drop.unitWeight });
      if (count > 0) drops.push({ type: drop.materialType, amount: count });
    }
    if (node.partId) requests.push({ type: RawMaterialType.PetrifiedPart, unitWeight: 0, partId: node.partId });
    this.d.ores.spawnBurst(node.centroid(this.centroid), requests);
    this.onNodeShattered.emit({ nodeId: node.nodeId, hitPoint: point.clone(), drops, partId: node.partId });
  }

  /** Tier 3 열기 전이: 타격점 반경 안 인접 타일·노드에 피해 × 비율, 붉은 충격파 링. 전이로 다시 전이하지는 않는다. */
  private heatSplash(source: HarvestTarget, point: THREE.Vector3, direction: THREE.Vector3): void {
    const te = this.cfg.tierEvolution;
    this.d.vfx?.heatShockwave(point, te.tier3SplashRadiusMeters);
    const splashDamage = evaluateSplashDamage(this.damage, te.tier3SplashDamageRatio);
    for (const neighbor of this.d.field.targetsWithin(point, te.tier3SplashRadiusMeters, source)) {
      // 충격파가 닿는 면: 이웃 중심에서 타격점 쪽으로 반지름만큼
      const c = neighbor.centroid(new THREE.Vector3());
      const toward = point.clone().sub(c).setY(0);
      if (toward.lengthSq() > 1e-6) toward.normalize().multiplyScalar(neighbor.type.radiusMeters * 0.8);
      const hitPoint = c.clone().add(toward);
      const result = neighbor.applyStrike({
        damage: splashDamage,
        toolTier: this.tier,
        hitPoint,
        hitNormal: toward.clone().normalize(),
        direction,
        spreadsCracks: true,
        timestampSec: this.timeSec,
      });
      this.onNodeDamaged.emit(result);
      if (result.shattered) this.shatterNode(neighbor, hitPoint);
      else if (!result.blockedByTier) this.d.vfx?.strikeBurst(hitPoint, toward, 0, Math.ceil(this.cfg.impactFeel.sparkCountPerStrike / 2), 2);
    }
  }
}
