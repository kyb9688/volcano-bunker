import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { QUERY_NODES_ONLY, QUERY_WORLD_AND_NODES, QUERY_WORLD_ONLY } from '../../Core/Physics/CollisionGroups.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import type { BreakableNodeField } from '../Nodes/BreakableNodeField.ts';
import type { BreakableVolcanicNode } from '../Nodes/BreakableVolcanicNode.ts';
import type { HarvestTarget } from '../Nodes/HarvestTarget.ts';
import type { CrustTile, VolcanicCrustTileField } from '../Tiles/VolcanicCrustTileField.ts';

type RapierModule = typeof RAPIER;

export interface AimPose {
  /** 카메라 눈 위치 (월드). */
  readonly origin: THREE.Vector3;
  /** 카메라 정면 단위 벡터 (월드). */
  readonly forward: THREE.Vector3;
  readonly pitchRad: number;
}

export interface TargetHit {
  readonly node: HarvestTarget;
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  /** 눈에서 타격점까지 거리(m). */
  readonly distance: number;
  readonly mode: 'ray' | 'assist';
  /** 보정 조준일 때 선택 점수 (정밀 레이캐스트는 1). */
  readonly score: number;
}

export interface AssistCandidate {
  readonly nodeId: string;
  readonly score: number;
  readonly distanceScore: number;
  readonly alignmentScore: number;
  readonly crackScore: number;
}

/**
 * 전방 투사 보정 조준 (0.8m 낮은 눈높이용 2단계 하이브리드).
 * 1) 카메라 정면으로 maxReach까지 정밀 레이캐스트 → 파괴 노드면 그대로 조준.
 * 2) 빗나갔고 Pitch가 정면 주시 범위면, 정면을 아래로 offset만큼 기울인 투사선 위
 *    [minReach, maxReach] 구간을 구체로 훑어 바닥 기포·잔해 후보를 모으고,
 *    거리 + 정면 정렬도 + 이미 균열 간 노드 우선 점수가 가장 높은 대상을 고른다.
 * 덕분에 지평선을 보고 달리면서도 발 앞 0.45m 기포를 칠 수 있다 (바닥 수직 내려다보기 강요 금지).
 * 3) 대규모 개편: 솟은 노드(파츠 매몰지 등)가 없으면, 같은 투사선이 바닥 껍질 타일 윗면과 만나는 칸을 찾는다.
 *    발 앞 [tileReachMin, tileReachMax] 수평 구간만 보고, 만난 칸이 이미 걷힌 흙이면 앞쪽(없으면 뒤쪽) 가장 가까운 미파괴 타일로 옮긴다.
 */
export class ForwardProjectionTargeter {
  /** 마지막 보정 조준의 후보 점수표 (검증·디버그용). */
  lastCandidates: AssistCandidate[] = [];

  private readonly R: RapierModule;
  private readonly world: RAPIER.World;
  private readonly field: BreakableNodeField;
  private readonly cfg: ChiselHarvestConfig['targeting'];
  private readonly ball: RAPIER.Ball;
  private readonly assistDir = new THREE.Vector3();
  private readonly sample = new THREE.Vector3();
  private readonly centroid = new THREE.Vector3();
  private readonly aimPoint = new THREE.Vector3();
  private readonly toNode = new THREE.Vector3();
  private readonly identity = { x: 0, y: 0, z: 0, w: 1 };
  private tiles: VolcanicCrustTileField | null = null;
  private stickyTile: CrustTile | null = null;

  constructor(rapier: RapierModule, world: RAPIER.World, field: BreakableNodeField, config: ChiselHarvestConfig['targeting']) {
    this.R = rapier;
    this.world = world;
    this.field = field;
    this.cfg = config;
    this.ball = new rapier.Ball(config.assistSphereRadiusMeters);
  }

  /** 대규모 개편: 바닥 껍질 타일 필드 연결 (외부 탐사). */
  setTileField(tiles: VolcanicCrustTileField | null): void {
    this.tiles = tiles;
  }

  /** 수평 보정이 켜지는 Pitch 범위인지. */
  isAssistPitch(pitchRad: number): boolean {
    const deg = THREE.MathUtils.radToDeg(pitchRad);
    return deg >= this.cfg.horizonAssistPitchMinDeg && deg <= this.cfg.horizonAssistPitchMaxDeg;
  }

  /** 보정 투사 벡터 f_assist = 정면을 카메라 오른쪽 축 기준으로 offset만큼 아래로 기울인 벡터. */
  assistDirection(forward: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const yaw = Math.atan2(-forward.x, -forward.z);
    const pitch = Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1)) - THREE.MathUtils.degToRad(this.cfg.horizonAssistDownwardOffsetDeg);
    return out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }

  findTarget(pose: AimPose): TargetHit | null {
    this.lastCandidates = [];
    const primary = this.castPrimary(pose);
    if (primary) return this.stickToTile(primary);
    if (!this.isAssistPitch(pose.pitchRad)) return this.stickToTile(null);
    return this.stickToTile(this.castAssist(pose) ?? this.castTileProjection(pose));
  }

  /**
   * 타일 조준 히스테리시스: 새 조준점이 직전 타일 경계에서 tileStickyMarginMeters 안이면 직전 타일을 유지한다.
   * 이음매 바로 위에 서서 연타해도 대상이 이웃 타일로 깜빡이지 않고, 친 타일을 끝까지 깬다.
   */
  private stickToTile(hit: TargetHit | null): TargetHit | null {
    const prev = this.stickyTile;
    const tiles = this.tiles;
    const isTile = (n: HarvestTarget | undefined): n is CrustTile => !!tiles && !!n && (n.targetKind === 'tile' || n.targetKind === 'special') && tiles.get(n.nodeId) === n;
    if (!hit || !isTile(hit.node)) {
      this.stickyTile = null;
      return hit;
    }
    if (prev && prev !== hit.node && !prev.isShattered) {
      const reach = prev.type.radiusMeters + this.cfg.tileStickyMarginMeters;
      const dx = hit.point.x - prev.placement.x;
      const dz = hit.point.z - prev.placement.z;
      if (Math.abs(dx) <= reach && Math.abs(dz) <= reach) {
        const inner = prev.type.radiusMeters * 0.85;
        const point = new THREE.Vector3(prev.placement.x + THREE.MathUtils.clamp(dx, -inner, inner), prev.topY, prev.placement.z + THREE.MathUtils.clamp(dz, -inner, inner));
        return { ...hit, node: prev, point, normal: new THREE.Vector3(0, 1, 0) };
      }
    }
    this.stickyTile = hit.node;
    return hit;
  }

  private castPrimary(pose: AimPose): TargetHit | null {
    const ray = new this.R.Ray(pose.origin, pose.forward);
    const hit = this.world.castRayAndGetNormal(ray, this.cfg.maxReachMeters, true, undefined, QUERY_WORLD_AND_NODES);
    if (!hit) return null;
    const node = this.field.targetForCollider(hit.collider);
    if (!node || node.isShattered) return null;
    const point = pose.origin.clone().addScaledVector(pose.forward, hit.timeOfImpact);
    return { node, point, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), distance: hit.timeOfImpact, mode: 'ray', score: 1 };
  }

  private castAssist(pose: AimPose): TargetHit | null {
    const cfg = this.cfg;
    const dir = this.assistDirection(pose.forward, this.assistDir);
    const candidates = new Set<BreakableVolcanicNode>();
    for (let s = cfg.minReachMeters; s <= cfg.maxReachMeters + 1e-6; s += cfg.assistSweepStepMeters) {
      this.sample.copy(pose.origin).addScaledVector(dir, s);
      this.world.intersectionsWithShape(this.sample, this.identity, this.ball, (collider) => {
        const node = this.field.nodeForCollider(collider);
        if (node && !node.isShattered) candidates.add(node);
        return true;
      }, undefined, QUERY_NODES_ONLY);
    }
    if (candidates.size === 0) return null;

    const fhLen = Math.hypot(pose.forward.x, pose.forward.z) || 1;
    const fx = pose.forward.x / fhLen;
    const fz = pose.forward.z / fhLen;
    const cosLimit = Math.cos(THREE.MathUtils.degToRad(45));
    let best: TargetHit | null = null;
    for (const node of candidates) {
      node.centroid(this.centroid);
      this.toNode.subVectors(this.centroid, pose.origin);
      const dh = Math.hypot(this.toNode.x, this.toNode.z);
      const distanceScore = 1 - THREE.MathUtils.clamp((dh - cfg.minReachMeters) / (cfg.maxReachMeters + cfg.assistSphereRadiusMeters - cfg.minReachMeters), 0, 1);
      const align = dh > 1e-6 ? (fx * this.toNode.x + fz * this.toNode.z) / dh : 1;
      const alignmentScore = THREE.MathUtils.clamp((align - cosLimit) / (1 - cosLimit), 0, 1);
      const crackScore = node.crackStage > 0 ? 1 : 0;
      const score = cfg.scoreWeightDistance * distanceScore + cfg.scoreWeightAlignment * alignmentScore + cfg.scoreWeightCracked * crackScore;
      this.lastCandidates.push({ nodeId: node.nodeId, score, distanceScore, alignmentScore, crackScore });
      if (alignmentScore <= 0) continue; // 옆·뒤 노드는 보정하지 않는다
      if (best && score <= best.score) continue;

      // 실제 타격점: 눈에서 노드 상부(높이 55%)를 향한 광선이 노드 표면에 닿는 점
      this.aimPoint.set(this.centroid.x, node.basePosition.y + node.type.heightMeters * 0.55, this.centroid.z);
      const aimDir = this.aimPoint.clone().sub(pose.origin);
      const aimLen = aimDir.length();
      aimDir.divideScalar(aimLen);
      const ray = new this.R.Ray(pose.origin, aimDir);
      const surface = node.collider.castRayAndGetNormal(ray, aimLen + node.type.radiusMeters, true);
      if (!surface || surface.timeOfImpact > cfg.maxReachMeters) continue;
      // 지형이 가로막으면 제외
      const blocker = this.world.castRay(ray, Math.max(0, surface.timeOfImpact - 0.02), true, undefined, QUERY_WORLD_ONLY);
      if (blocker) continue;
      best = {
        node,
        point: pose.origin.clone().addScaledVector(aimDir, surface.timeOfImpact),
        normal: new THREE.Vector3(surface.normal.x, surface.normal.y, surface.normal.z),
        distance: surface.timeOfImpact,
        mode: 'assist',
        score,
      };
    }
    return best;
  }

  /**
   * 전방 투사선 × 타일 윗면. 수평 거리 d를 [tileReachMin, tileReachMax]에서 0.05m씩 늘리며
   * 투사선 높이 eyeY + tan(pitch_assist)·d가 그 칸 윗면 아래로 내려가는 첫 칸을 찾는다.
   * 한 번도 내려가지 않으면(살짝 위를 볼 때) 가장 먼 칸을 고른다.
   */
  private castTileProjection(pose: AimPose): TargetHit | null {
    const tiles = this.tiles;
    if (!tiles) return null;
    const cfg = this.cfg;
    const dir = this.assistDirection(pose.forward, this.assistDir);
    const fhLen = Math.hypot(pose.forward.x, pose.forward.z) || 1;
    const fx = pose.forward.x / fhLen;
    const fz = pose.forward.z / fhLen;
    const slope = dir.y / Math.max(1e-6, Math.hypot(dir.x, dir.z));
    const step = 0.05;
    let landing = -1;
    let landingTile: CrustTile | undefined;
    for (let d = cfg.tileReachMinMeters; d <= cfg.tileReachMaxMeters + 1e-6; d += step) {
      const x = pose.origin.x + fx * d;
      const z = pose.origin.z + fz * d;
      const tile = tiles.tileAt(x, z);
      const surfaceY = tile && !tile.isShattered ? tile.topY : tile ? tile.placement.groundY : Number.NEGATIVE_INFINITY;
      if (pose.origin.y + slope * d <= surfaceY) {
        landing = d;
        landingTile = tile;
        break;
      }
    }
    if (landing < 0) landing = cfg.tileReachMaxMeters;
    let chosen: CrustTile | undefined = landingTile && !landingTile.isShattered ? landingTile : undefined;
    let chosenD = landing;
    if (!chosen) {
      // 앞쪽으로 먼저, 없으면 뒤쪽으로 가장 가까운 미파괴 타일
      for (let d = landing; d <= cfg.tileReachMaxMeters + 1e-6 && !chosen; d += step) {
        const t = tiles.tileAt(pose.origin.x + fx * d, pose.origin.z + fz * d);
        if (t && !t.isShattered) {
          chosen = t;
          chosenD = d;
        }
      }
      for (let d = landing; d >= cfg.tileReachMinMeters - 1e-6 && !chosen; d -= step) {
        const t = tiles.tileAt(pose.origin.x + fx * d, pose.origin.z + fz * d);
        if (t && !t.isShattered) {
          chosen = t;
          chosenD = d;
        }
      }
    }
    if (!chosen) return null;
    // 타격점: 고른 칸 윗면 위, 시선 방향 수평선 위의 점 (칸 안쪽으로 조금 당겨 가장자리를 피한다)
    const maxR = chosen.placement.innerRadius * 0.8;
    let px = pose.origin.x + fx * chosenD;
    let pz = pose.origin.z + fz * chosenD;
    const offR = Math.hypot(px - chosen.placement.x, pz - chosen.placement.z);
    if (offR > maxR) {
      px = chosen.placement.x + ((px - chosen.placement.x) * maxR) / offR;
      pz = chosen.placement.z + ((pz - chosen.placement.z) * maxR) / offR;
    }
    const point = new THREE.Vector3(px, chosen.topY, pz);
    const distance = point.distanceTo(pose.origin);
    return { node: chosen, point, normal: new THREE.Vector3(0, 1, 0), distance, mode: 'assist', score: 1 - (chosenD - cfg.tileReachMinMeters) / Math.max(1e-6, cfg.tileReachMaxMeters - cfg.tileReachMinMeters) };
  }
}
