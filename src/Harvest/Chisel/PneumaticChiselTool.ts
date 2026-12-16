import * as THREE from 'three';
import type { HitResult, ShatterResult, StrikeContext, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import type { IHarvestTool } from '../../Core/Contracts/IHarvestTool.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { Signal } from '../../Core/Events/Signal.ts';
import { evaluateFormula } from '../../Core/Formulas/FormulaDefinition.ts';
import {
  evaluateChiselTier,
  evaluateRandomCount,
  evaluateSplashDamage,
  evaluateStrikeIntervalSec,
} from '../../Core/Formulas/HarvestFormulas.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade } from '../../Data/Configs/ConfigLoader.ts';
import type { Stage1BalanceConfig } from '../../Data/Configs/ConfigSchema.ts';
import { AudioFrequencyBand, RawMaterialType } from '../../Data/Enums/index.ts';
import type { HitStop } from '../Feel/HitStop.ts';
import type { BreakableNodeField } from '../Nodes/BreakableNodeField.ts';
import type { HarvestTarget } from '../Nodes/HarvestTarget.ts';
import type { CrustTile, VolcanicCrustField } from '../Nodes/VolcanicCrustField.ts';
import type { MagneticOreDropSystem, OreSpawnRequest } from '../Ore/MagneticOreDropSystem.ts';
import type { ShardPool } from '../Physics/ShardPool.ts';
import type { AimPose, ForwardProjectionTargeter, TargetHit } from '../Targeting/ForwardProjectionTargeter.ts';
import type { ImpactVfx } from '../Vfx/ImpactVfx.ts';

export type ChiselTier = 1 | 2 | 3;
export type ChiselArm = 'left' | 'right';

/** 1인칭 양팔 뷰모델 (Step 2 DroneViewmodel이 그대로 맞는다). */
export interface ChiselArmAnimator {
  setChiselTier(tier: ChiselTier): void;
  triggerStrikeRecoil(arm: ChiselArm, isShatterHit: boolean): void;
}

/** 카메라 펀치 반동을 받는 쪽 (Step 2 DroneCameraRig). */
export interface ImpactPunchReceiver {
  applyImpactPunch(backMeters: number, pitchUpRad: number): void;
}

export interface ChiselAudioSink {
  playChiselStrike(crackStage: 1 | 2): void;
  playNodeShatter(): void;
  /** Step 4: 티어 부족으로 튕겨 나갈 때의 금속성 '깡' 소리. */
  playBlockedClank?(): void;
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
 * 양팔 공압 해머 (1단계 IHarvestTool, 구 공압 치즐 도구의 인터페이스·이름을 이어받음).
 * - 클릭 단발이든 홀드든 1 / HitsPerSec(lv) 주기로 끊어지는 개별 해머 스윙만 낸다 (지속 드릴·레이저 금지).
 * - 피해량·연타 속도는 stage1.balance.json의 ChiselPower·ChiselAttackSpeed 수식으로 계산.
 * - Tier 1 오른팔 단타 / Tier 2 양팔 교대 / Tier 3 열선 코일 + 반경 내 인접 노드 열기 전이.
 * - 바닥 화산 껍질(VolcanicCrustField)을 때리면 해머 반경(AoE) 안의 타일들이 함께 피해를 받는다.
 *   ChiselPower 레벨이 오르면 피해량과 타격 반경이 커지고, 균열 단계가 깊어지다 HP 0에서 부서진다.
 * - 1·2타 '탕!' 균열 + 스파크 + 바닥 충격파 링, 최종타 = 0.018s 히트스톱 + 물리 파편 + 정화 파동 + 팝콘 원석.
 */
export class PneumaticChiselTool implements IHarvestTool {
  readonly audioBand = AudioFrequencyBand.Stage1_HighCrispOnly;
  readonly onStrikeExecuted = new Signal<StrikeContext>('ChiselStrikeExecuted');
  readonly onNodeDamaged = new Signal<HitResult>('ChiselNodeDamaged');
  readonly onNodeShattered = new Signal<ShatterResult>('ChiselNodeShattered');
  /** Step 4: 티어 부족으로 튕겨 나간 타격. */
  readonly onStrikeBlocked = new Signal<{ nodeId: string; requiredTier: number; toolTier: number }>('ChiselStrikeBlocked');

  private readonly d: PneumaticChiselDeps;
  private readonly cfg: ChiselHarvestConfig;
  private readonly rng: RandomSource;
  private tier: ChiselTier = 1;
  private powerLevel = 1;
  private speedLevel = 1;
  private damage = 0;
  private hitsPerSec = 1;
  private cooldown = 0;
  private held = false;
  private buffered = false;
  private nextArm: ChiselArm = 'right';
  private timeSec = 0;
  private target: TargetHit | null = null;
  private strikes = 0;
  private lastArmUsed: ChiselArm = 'right';
  private readonly centroid = new THREE.Vector3();
  private enabled = true;
  /** 외부 탐사에서만 연결되는 바닥 화산 껍질 그리드. */
  private crust: VolcanicCrustField | null = null;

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

  get hitstopDurationSec(): number {
    return this.cfg.impactFeel.hitstopDurationSec;
  }

  /** 주 타격 입력(누름). 쿨다운 중이면 한 번 저장했다가 준비되는 즉시 친다. */
  triggerPrimaryStrike(): void {
    if (!this.enabled) return;
    if (this.cooldown <= 0) this.executeStrike();
    else this.buffered = true;
  }

  /** 공압 치즐에는 보조 동작이 없다 (2·3단계 도구에서 쓰는 자리). */
  triggerSecondaryAction(): void {}

  setUpgradeLevel(powerLevel: number, speedLevel: number): void {
    this.powerLevel = powerLevel;
    this.speedLevel = speedLevel;
    this.damage = evaluateFormula(findUpgrade(this.d.balance, 'ChiselPower').effectFormula, powerLevel);
    this.hitsPerSec = evaluateFormula(findUpgrade(this.d.balance, 'ChiselAttackSpeed').effectFormula, speedLevel);
    const te = this.cfg.tierEvolution;
    const tier = evaluateChiselTier(powerLevel, te.tier2UnlockPowerLevel, te.tier3UnlockPowerLevel);
    if (tier !== this.tier || this.strikes === 0) {
      this.tier = tier;
      this.nextArm = 'right';
      this.d.arms?.setChiselTier(tier);
    }
  }

  // ───────────── 입력·갱신 ─────────────

  /** 버튼을 누르고 있는 동안 주기적으로 친다. */
  setTriggerHeld(held: boolean): void {
    if (held && !this.held) this.triggerPrimaryStrike();
    this.held = held;
  }

  /** 매 프레임 (시뮬레이션 dt). 조준 갱신 → 쿨다운 → 홀드·버퍼 타격. */
  update(dt: number, timeSec: number): void {
    this.timeSec = timeSec;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!this.enabled) return;
    this.refreshTarget();
    if ((this.held || this.buffered) && this.cooldown <= 0) {
      this.buffered = false;
      this.executeStrike();
    }
  }

  // ───────────── 조회 ─────────────

  /** 바닥 화산 껍질 그리드 연결 (Stage1HarvestKit.enableCrust). */
  setCrustField(crust: VolcanicCrustField | null): void {
    this.crust = crust;
  }

  /** 현재 해머 타격 반경 (m). ChiselPower 레벨이 오를수록 넓어진다. 껍질이 없으면 0. */
  get hammerRadiusMeters(): number {
    return this.crust ? this.crust.hammerRadiusFor(this.powerLevel) : 0;
  }

  get stats(): { damage: number; hitsPerSec: number; intervalSec: number; powerLevel: number; speedLevel: number; strikes: number; lastArm: ChiselArm; hammerRadiusMeters: number } {
    return {
      damage: this.damage,
      hitsPerSec: this.hitsPerSec,
      intervalSec: evaluateStrikeIntervalSec(this.hitsPerSec),
      powerLevel: this.powerLevel,
      speedLevel: this.speedLevel,
      strikes: this.strikes,
      lastArm: this.lastArmUsed,
      hammerRadiusMeters: this.hammerRadiusMeters,
    };
  }

  get currentTarget(): TargetHit | null {
    return this.target;
  }

  // ───────────── 내부 ─────────────

  /**
   * Step 4: 출격(DRONE_SORTIE_FPV) 상태에서만 도구가 동작한다. 끄면 홀드·버퍼를 비우고 조준을 해제한다.
   * 강제 회수 중에는 타격이 완전히 막힌다.
   */
  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) {
      this.held = false;
      this.buffered = false;
      if (this.target) {
        this.target.node.setTargeted(false);
        this.target = null;
        this.d.bus.publish('StrikeTargetChanged', { nodeId: null, distanceMeters: 0, mode: null });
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
      this.d.bus.publish('StrikeTargetChanged', { nodeId: nextId, distanceMeters: next?.distance ?? 0, mode: next?.mode ?? null });
    }
  }

  private executeStrike(): void {
    this.cooldown = evaluateStrikeIntervalSec(this.hitsPerSec);
    const arm: ChiselArm = this.tier === 1 ? 'right' : this.nextArm;
    if (this.tier >= 2) this.nextArm = arm === 'right' ? 'left' : 'right';
    this.lastArmUsed = arm;
    this.strikes++;

    // 쳐다보는 순간의 대상으로 다시 확인 (프레임 사이 시선 이동 반영)
    this.refreshTarget();
    const target = this.target;
    this.onStrikeExecuted.emit({
      toolTier: this.tier,
      armSide: arm,
      hitsPerSec: this.hitsPerSec,
      timestampSec: this.timeSec,
      targetNodeId: target?.node.nodeId ?? null,
    });
    if (!target) {
      // 허공: 피스톤만 움직인다 (반동 없음·소리 없음)
      this.d.arms?.triggerStrikeRecoil(arm, false);
      return;
    }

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
    this.feedback(target.node, result, target.point, target.normal, arm, true);

    // 바닥 화산 껍질 범위 파쇄(AoE): 망치가 닿은 반경 안 타일들이 함께 금이 가고 부서진다
    const crust = this.crust;
    if (crust && !result.blockedByTier) {
      const radius = crust.hammerRadiusFor(this.powerLevel);
      const source = target.node.targetKind === 'crust' ? (target.node as CrustTile) : null;
      const area = crust.strikeArea(source, target.point, radius, this.damage, this.tier, direction, this.tier >= 3, this.timeSec);
      let sfxPlayed = result.shattered;
      for (const hit of area) {
        this.onNodeDamaged.emit(hit.result);
        if (hit.result.shattered) {
          this.shatterCrust(hit.tile, hit.point, !sfxPlayed);
          sfxPlayed = true;
        } else if (!hit.result.blockedByTier) {
          const stage = Math.min(2, Math.max(1, hit.result.crackStage)) as 1 | 2;
          this.d.vfx?.strikeBurst(hit.point, { x: 0, y: 1, z: 0 }, 1, Math.max(2, Math.floor(this.cfg.impactFeel.sparkCountPerStrike / 4)), stage);
        }
      }
      // 매 타격마다 바닥 충격파 링: 바닥 타일이면 그 타격점, 노드면 그 아래 바닥 높이
      const ringPoint = target.node.targetKind === 'crust'
        ? target.point
        : new THREE.Vector3(target.point.x, crust.topHeightAt(target.point.x, target.point.z), target.point.z);
      this.d.vfx?.hammerShockwave(ringPoint, radius);
    }

    // Tier 3: 인접 노드 열기 전이 (노드 대상일 때)
    if (target.node.targetKind === 'node' && this.tier >= 3 && !result.blockedByTier) this.heatSplash(target.node, target.point, direction);
    // 파쇄된 대상은 조준 후보에서 빠지므로, 바로 다시 찾아 레티클 해제(StrikeTargetChanged null)까지 발행한다
    if (result.shattered) this.refreshTarget();
  }

  private feedback(node: HarvestTarget, result: HitResult, point: THREE.Vector3, normal: THREE.Vector3, arm: ChiselArm, playSfx: boolean): void {
    const feel = this.cfg.impactFeel;
    if (result.blockedByTier) {
      // 티어 부족: 금속성으로 튕겨 나간다 (반동 + 스파크만, 균열·피해 없음) → "상위 치즐 출력 필요"
      this.d.arms?.triggerStrikeRecoil(arm, false);
      this.d.punch?.applyImpactPunch(feel.cameraPunchPosMeters * 1.6, THREE.MathUtils.degToRad(feel.cameraPunchPitchDeg * 1.6));
      this.d.vfx?.strikeBurst(point, normal, 0, feel.sparkCountPerStrike, 1);
      this.d.audio?.playBlockedClank?.();
      const blocked = { nodeId: node.nodeId, requiredTier: node.requiredToolTier, toolTier: this.tier };
      this.onStrikeBlocked.emit(blocked);
      this.d.bus.publish('StrikeBlocked', blocked);
      return;
    }
    if (result.shattered) {
      this.d.arms?.triggerStrikeRecoil(arm, true);
      this.d.punch?.applyImpactPunch(feel.cameraPunchPosMeters * feel.shatterPunchMultiplier, THREE.MathUtils.degToRad(feel.cameraPunchPitchDeg * feel.shatterPunchMultiplier));
      if (node.targetKind === 'crust') this.shatterCrust(node as CrustTile, point, playSfx);
      else this.shatterNode(node, point);
      return;
    }
    this.d.arms?.triggerStrikeRecoil(arm, false);
    this.d.punch?.applyImpactPunch(feel.cameraPunchPosMeters, THREE.MathUtils.degToRad(feel.cameraPunchPitchDeg));
    const stage = Math.min(2, Math.max(1, result.crackStage)) as 1 | 2;
    this.d.vfx?.strikeBurst(point, normal, feel.chipCountPerStrike, feel.sparkCountPerStrike, stage);
    this.d.audio?.playChiselStrike(stage);
  }

  /** 파열 처리: 히트스톱 → 파편 폭발 → 먼지·스파크 → 팝콘 원석 → 신호. */
  private shatterNode(node: HarvestTarget, point: THREE.Vector3): void {
    this.d.hitStop.trigger(this.cfg.impactFeel.hitstopDurationSec);
    this.d.shards.burst({ basePosition: node.basePosition, radius: node.radiusMeters, height: node.heightMeters, material: node.shardMaterial });
    this.d.vfx?.shatterBurst(node.basePosition, node.radiusMeters, node.heightMeters);
    this.d.audio?.playNodeShatter();

    const requests: OreSpawnRequest[] = [];
    const drops: { type: RawMaterialType; amount: number }[] = [];
    for (const drop of node.drops) {
      const count = evaluateRandomCount(drop.minCount, drop.maxCount, this.rng());
      for (let i = 0; i < count; i++) requests.push({ type: drop.materialType, unitWeight: drop.unitWeight });
      if (count > 0) drops.push({ type: drop.materialType, amount: count });
    }
    if (node.partId) requests.push({ type: RawMaterialType.PetrifiedPart, unitWeight: 0, partId: node.partId });
    this.d.ores.spawnBurst(node.centroid(this.centroid), requests);
    this.onNodeShattered.emit({ nodeId: node.nodeId, hitPoint: point.clone(), drops, partId: node.partId });

    // 노드·파츠 껍질이 깨져 드러난 자리의 바닥 껍질 타일도 함께 부서져 1단계 풀밭이 드러난다
    const crust = this.crust;
    if (crust) {
      const under = crust.breakTileAt(node.basePosition.x, node.basePosition.z, this.tier, this.timeSec);
      if (under) this.shatterCrust(under, under.basePosition.clone(), false);
    }
  }

  /** 바닥 화산 껍질 타일 파쇄: 히트스톱 → 껍질 파편 → 먼지 → 정화 파동(청록/초록 링) → 팝콘 원석 → 신호. */
  private shatterCrust(tile: CrustTile, point: THREE.Vector3, playSfx: boolean): void {
    this.d.hitStop.trigger(this.cfg.impactFeel.hitstopDurationSec);
    this.d.shards.burst({ basePosition: tile.basePosition, radius: tile.radiusMeters, height: tile.heightMeters, material: tile.shardMaterial });
    this.d.vfx?.shatterBurst(tile.basePosition, tile.radiusMeters, tile.heightMeters);
    this.d.vfx?.purifyBurst(tile.basePosition, tile.radiusMeters * 2.4);
    if (playSfx) this.d.audio?.playNodeShatter();

    const requests = tile.rollDrops(this.rng);
    if (requests.length > 0) {
      const origin = tile.basePosition;
      this.d.ores.spawnBurst({ x: origin.x, y: origin.y + 0.04, z: origin.z }, requests);
    }
    const drops: { type: RawMaterialType; amount: number }[] = requests.map((r) => ({ type: r.type, amount: 1 }));
    this.onNodeShattered.emit({ nodeId: tile.nodeId, hitPoint: point.clone(), drops, partId: null });
  }

  /** Tier 3 열기 전이: 타격점 반경 안 인접 노드에 피해 × 비율, 붉은 충격파 링. 전이로 다시 전이하지는 않는다. */
  private heatSplash(source: HarvestTarget, point: THREE.Vector3, direction: THREE.Vector3): void {
    const te = this.cfg.tierEvolution;
    this.d.vfx?.heatShockwave(point, te.tier3SplashRadiusMeters);
    const splashDamage = evaluateSplashDamage(this.damage, te.tier3SplashDamageRatio);
    for (const neighbor of this.d.field.nodesWithin(point, te.tier3SplashRadiusMeters, source)) {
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
