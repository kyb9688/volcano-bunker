import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { createSeededRandom } from '../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../Core/Formulas/SeededRandom.ts';
import { QUERY_WORLD_ONLY } from '../Core/Physics/CollisionGroups.ts';
import type { ChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import type { Stage1BalanceConfig } from '../Data/Configs/ConfigSchema.ts';
import type { VolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import { PneumaticChiselTool } from './Chisel/PneumaticChiselTool.ts';
import type { ChiselArmAnimator, ChiselAudioSink, ImpactPunchReceiver } from './Chisel/PneumaticChiselTool.ts';
import { HitStop } from './Feel/HitStop.ts';
import { BreakableNodeField } from './Nodes/BreakableNodeField.ts';
import type { NodePlacement } from './Nodes/BreakableVolcanicNode.ts';
import { VolcanicCrustField } from './Nodes/VolcanicCrustField.ts';
import type { VolcanicCrustFieldOptions } from './Nodes/VolcanicCrustField.ts';
import { MagneticOreDropSystem } from './Ore/MagneticOreDropSystem.ts';
import type { OreAudioSink } from './Ore/MagneticOreDropSystem.ts';
import { ShardPool } from './Physics/ShardPool.ts';
import { ForwardProjectionTargeter } from './Targeting/ForwardProjectionTargeter.ts';
import type { AimPose } from './Targeting/ForwardProjectionTargeter.ts';
import { ImpactVfx } from './Vfx/ImpactVfx.ts';

type RapierModule = typeof RAPIER;

export interface Stage1HarvestKitOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly cargo: CargoHold;
  readonly balance: Stage1BalanceConfig;
  readonly chisel: ChiselHarvestConfig;
  readonly nodes: VolcanicNodesConfig;
  readonly placements: readonly NodePlacement[];
  readonly aim: () => AimPose;
  readonly droneCenter: (out: THREE.Vector3) => THREE.Vector3;
  readonly arms?: ChiselArmAnimator | null;
  readonly punch?: ImpactPunchReceiver | null;
  /** 치즐 타격음 + 원석 수거음 (Stage1ChiselAudio). 잠금 해제 전이면 null을 돌려준다. */
  readonly audio?: () => (ChiselAudioSink & OreAudioSink) | null;
  readonly seed?: number;
}

/**
 * 1단계 채굴 시스템 묶음: 파괴 노드 필드 + 전방 투사 조준 + 공압 치즐 + 히트스톱 + 물리 파편 + 자석 원석 + VFX.
 * 디버그 장면과 자동 검증기가 똑같은 조립을 쓰도록 한 곳에 모았다.
 * 순서: frame(realDt) → simDt(히트스톱 반영)로 물리 스텝 → afterPhysics(simDt) 로 파편·원석·노드 갱신.
 */
export class Stage1HarvestKit {
  readonly root = new THREE.Group();
  readonly field: BreakableNodeField;
  readonly targeter: ForwardProjectionTargeter;
  readonly shards: ShardPool;
  readonly ores: MagneticOreDropSystem;
  readonly hitStop = new HitStop();
  readonly vfx: ImpactVfx;
  readonly tool: PneumaticChiselTool;
  readonly rng: RandomSource;
  /** 외부 탐사에서만 까는 바닥 화산 껍질 그리드 (enableCrust로 연결). */
  private crustField: VolcanicCrustField | null = null;

  constructor(o: Stage1HarvestKitOptions) {
    this.rng = createSeededRandom(o.seed ?? 20261216);
    this.root.name = 'Stage1Harvest';
    this.field = new BreakableNodeField(o.rapier, o.world, o.nodes, o.chisel.impactFeel.crackStages);
    this.field.spawn(o.placements, o.seed ?? 1);
    this.targeter = new ForwardProjectionTargeter(o.rapier, o.world, this.field, o.chisel.targeting);
    this.shards = new ShardPool(o.rapier, o.world, o.chisel.shatterPhysics, this.rng);
    this.vfx = new ImpactVfx(this.rng);

    const down = new o.rapier.Ray({ x: 0, y: 3, z: 0 }, { x: 0, y: -1, z: 0 });
    const groundHeightAt = (x: number, z: number): number => {
      down.origin = { x, y: 3, z };
      const hit = o.world.castRay(down, 6, true, undefined, QUERY_WORLD_ONLY);
      return hit ? 3 - hit.timeOfImpact : 0;
    };
    this.ores = new MagneticOreDropSystem({
      bus: o.bus,
      cargo: o.cargo,
      config: o.chisel.orePickup,
      groundHeightAt,
      droneCenter: o.droneCenter,
      audio: { playOreCollect: (i) => o.audio?.()?.playOreCollect(i), playCargoFullBuzz: () => o.audio?.()?.playCargoFullBuzz() },
      rng: this.rng,
    });
    this.tool = new PneumaticChiselTool({
      bus: o.bus,
      config: o.chisel,
      balance: o.balance,
      targeter: this.targeter,
      field: this.field,
      shards: this.shards,
      ores: this.ores,
      hitStop: this.hitStop,
      aim: o.aim,
      arms: o.arms,
      punch: o.punch,
      audio: { playChiselStrike: (s) => o.audio?.()?.playChiselStrike(s), playNodeShatter: () => o.audio?.()?.playNodeShatter() },
      vfx: this.vfx,
      rng: this.rng,
    });
    this.root.add(this.field.root, this.shards.root, this.ores.root, this.vfx.root);
  }

  get crust(): VolcanicCrustField | null {
    return this.crustField;
  }

  /**
   * 바닥 화산 껍질 그리드 + 1단계 정화 풀밭 레이어를 켜고 조준기·해머에 연결한다.
   * 시험장(Step 3)처럼 부르지 않으면 기존 노드 전용 동작 그대로다.
   */
  enableCrust(options: VolcanicCrustFieldOptions): VolcanicCrustField {
    const field = new VolcanicCrustField(options);
    this.crustField = field;
    this.targeter.setCrustField(field);
    this.tool.setCrustField(field);
    this.root.add(field.root);
    return field;
  }

  /** 실제 프레임 시간 → 히트스톱을 뺀 시뮬레이션 시간. */
  consumeFrame(realDt: number): number {
    return this.hitStop.consume(realDt);
  }

  /** 물리 스텝 전: 조준·타격 (시뮬레이션 dt). */
  beforePhysics(simDt: number, timeSec: number): void {
    this.tool.update(simDt, timeSec);
  }

  /** 물리 스텝 뒤: 파편·원석·노드·바닥 껍질·VFX. */
  afterPhysics(simDt: number, timeSec: number): void {
    this.shards.update(simDt);
    this.ores.update(simDt, timeSec);
    this.field.update(simDt, timeSec);
    this.crustField?.update(simDt, timeSec);
    this.vfx.update(simDt);
  }

  /** 시험장 리셋: 일반 노드 복구, 파편·원석 회수. 석화 파츠 노드는 파츠 수명 상태(ExosuitPartField)가 맡는다. */
  reset(): void {
    this.shards.releaseAll();
    this.ores.clear();
    this.field.respawnAll((node) => node.partId === null);
    this.crustField?.respawnAll();
  }

  /** Step 4: 새 출격 때 일반 노드만 되살린다 (파편·원석은 그대로). */
  respawnRegularNodes(): void {
    this.field.respawnAll((node) => node.partId === null);
  }
}

/**
 * 카메라 눈 노드에서 조준 자세를 읽는다. 펀치로 살짝 들린 Pitch까지 실제 화면 정면 그대로 쓴다.
 * (카메라는 로컬 −Z를 본다)
 */
export function readAimPose(eye: THREE.Object3D, pitchRad: number, out: { origin: THREE.Vector3; forward: THREE.Vector3; pitchRad: number }): AimPose {
  eye.updateWorldMatrix(true, false);
  eye.getWorldPosition(out.origin);
  eye.getWorldDirection(out.forward).negate();
  out.pitchRad = pitchRad;
  return out;
}
