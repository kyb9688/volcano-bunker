import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { QUERY_NODES_ONLY, QUERY_WORLD_AND_NODES, QUERY_WORLD_ONLY } from '../../Core/Physics/CollisionGroups.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import type { BreakableNodeField } from '../Nodes/BreakableNodeField.ts';
import type { BreakableVolcanicNode } from '../Nodes/BreakableVolcanicNode.ts';
import type { HarvestTarget } from '../Nodes/HarvestTarget.ts';
import type { CrustTile, VolcanicCrustField } from '../Nodes/VolcanicCrustField.ts';

type RapierModule = typeof RAPIER;

export interface AimPose {
  /** 카메라 눈 위치 (월드). */
  readonly origin: THREE.Vector3;
  /** 카메라 정면 단위 벡터 (월드). */
  readonly forward: THREE.Vector3;
  readonly pitchRad: number;
}

export interface TargetHit {
  /** 노출된 화산 노드 또는 바닥 화산 껍질 타일 (공통 HarvestTarget). */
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
 *    노드가 없으면 시선이 바닥 화산 껍질을 뚫는 지점의 타일을 조준한다 (Pitch를 아래로 내리면 정확히 그 타일).
 * 2) 빗나갔고 Pitch가 정면 주시 범위면, 정면을 아래로 offset만큼 기울인 투사선 위
 *    [minReach, maxReach] 구간을 구체로 훑어 바닥 기포·잔해 후보를 모으고,
 *    거리 + 정면 정렬도 + 이미 균열 간 노드 우선 점수가 가장 높은 대상을 고른다.
 *    노드 후보가 없으면 보정 투사선이 바닥 껍질과 만나는 지점(또는 최대 사거리 앞)의 타일을 고른다.
 * 덕분에 지평선을 보고 달리면서도 발 앞 바닥 껍질을 해머로 찍을 수 있다 (바닥 수직 내려다보기 강요 금지).
 */
export class ForwardProjectionTargeter {
  /** 마지막 보정 조준의 후보 점수표 (검증·디버그용). */
  lastCandidates: AssistCandidate[] = [];

  private readonly R: RapierModule;
  private readonly world: RAPIER.World;
  private readonly field: BreakableNodeField;
  private readonly cfg: ChiselHarvestConfig['targeting'];
  private readonly ball: RAPIER.Ball;
  private crust: VolcanicCrustField | null = null;
  private readonly assistDir = new THREE.Vector3();
  private readonly sample = new THREE.Vector3();
  private readonly centroid = new THREE.Vector3();
  private readonly aimPoint = new THREE.Vector3();
  private readonly toNode = new THREE.Vector3();
  private readonly identity = { x: 0, y: 0, z: 0, w: 1 };

  constructor(rapier: RapierModule, world: RAPIER.World, field: BreakableNodeField, config: ChiselHarvestConfig['targeting']) {
    this.R = rapier;
    this.world = world;
    this.field = field;
    this.cfg = config;
    this.ball = new rapier.Ball(config.assistSphereRadiusMeters);
  }

  /** 바닥 화산 껍질 그리드 연결 (외부 탐사에서만). */
  setCrustField(crust: VolcanicCrustField | null): void {
    this.crust = crust;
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
    if (primary) return primary;
    const crustRay = this.castCrustRay(pose);
    if (crustRay) return crustRay;
    if (!this.isAssistPitch(pose.pitchRad)) return null;
    const assist = this.castAssist(pose);
    if (assist) return assist;
    return this.castCrustAssist(pose);
  }

  private castPrimary(pose: AimPose): TargetHit | null {
    const ray = new this.R.Ray(pose.origin, pose.forward);
    const hit = this.world.castRayAndGetNormal(ray, this.cfg.maxReachMeters, true, undefined, QUERY_WORLD_AND_NODES);
    if (!hit) return null;
    const node = this.field.nodeForCollider(hit.collider);
    if (!node || node.isShattered) return null;
    const point = pose.origin.clone().addScaledVector(pose.forward, hit.timeOfImpact);
    return { node, point, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), distance: hit.timeOfImpact, mode: 'ray', score: 1 };
  }

  /** 정면 시선이 바닥 화산 껍질 윗면을 통과하는 첫 타일을 조준한다. */
  private castCrustRay(pose: AimPose): TargetHit | null {
    const crust = this.crust;
    if (!crust) return null;
    const origin = pose.origin;
    const dir = pose.forward;
    const maxReach = this.cfg.maxReachMeters;
    const step = 0.06;
    let prevX = origin.x;
    let prevZ = origin.z;
    for (let s = 0.05; s <= maxReach + 1e-6; s += step) {
      const x = origin.x + dir.x * s;
      const y = origin.y + dir.y * s;
      const z = origin.z + dir.z * s;
      if (y <= crust.topHeightAt(x, z) + 0.015) {
        // 울타리·가로등 같은 지형 소품이 시선을 가로막으면 바닥 타일을 찍지 않는다
        if (s > 0.15) {
          const blocker = this.world.castRay(new this.R.Ray(origin, dir), s - 0.12, true, undefined, QUERY_WORLD_ONLY);
          if (blocker) return null;
        }
        const tile = crust.findAliveTileAt(x, z) ?? crust.findAliveTileAt(prevX, prevZ);
        if (!tile) return null;
        const px = THREE.MathUtils.clamp(x, tile.centerX - tile.radiusMeters, tile.centerX + tile.radiusMeters);
        const pz = THREE.MathUtils.clamp(z, tile.centerZ - tile.radiusMeters, tile.centerZ + tile.radiusMeters);
        const point = new THREE.Vector3(px, tile.basePosition.y, pz);
        return { node: tile, point, normal: new THREE.Vector3(0, 1, 0), distance: origin.distanceTo(point), mode: 'ray', score: 1 };
      }
      prevX = x;
      prevZ = z;
    }
    return null;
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

  /** 노드 후보가 없을 때: 보정 투사선이 닿는 앞쪽 바닥 껍질 타일을 조준한다. */
  private castCrustAssist(pose: AimPose): TargetHit | null {
    const crust = this.crust;
    if (!crust) return null;
    const cfg = this.cfg;
    const dir = this.assistDirection(pose.forward, this.assistDir);
    let sx = pose.origin.x + dir.x * cfg.maxReachMeters;
    let sz = pose.origin.z + dir.z * cfg.maxReachMeters;
    for (let s = cfg.minReachMeters; s <= cfg.maxReachMeters + 1e-6; s += 0.1) {
      const px = pose.origin.x + dir.x * s;
      const py = pose.origin.y + dir.y * s;
      const pz = pose.origin.z + dir.z * s;
      if (py <= crust.topHeightAt(px, pz) + 0.12) {
        sx = px;
        sz = pz;
        break;
      }
    }
    const dx = sx - pose.origin.x;
    const dz = sz - pose.origin.z;
    const horiz = Math.hypot(dx, dz);
    if (horiz < 1e-4) return null;
    const fhLen = Math.hypot(pose.forward.x, pose.forward.z) || 1;
    const fx = pose.forward.x / fhLen;
    const fz = pose.forward.z / fhLen;
    const align = (fx * dx + fz * dz) / horiz;
    const cosLimit = Math.cos(THREE.MathUtils.degToRad(45));
    if (align < cosLimit) return null;

    const tile: CrustTile | null = crust.findAliveTileAt(sx, sz) ?? crust.findNearestAliveTile(sx, sz, 1.6);
    if (!tile) return null;
    const px = THREE.MathUtils.clamp(sx, tile.centerX - tile.radiusMeters, tile.centerX + tile.radiusMeters);
    const pz = THREE.MathUtils.clamp(sz, tile.centerZ - tile.radiusMeters, tile.centerZ + tile.radiusMeters);
    const point = new THREE.Vector3(px, tile.basePosition.y, pz);
    const distance = pose.origin.distanceTo(point);
    if (distance > cfg.maxReachMeters + tile.radiusMeters) return null;
    const distanceScore = 1 - THREE.MathUtils.clamp((horiz - cfg.minReachMeters) / (cfg.maxReachMeters + cfg.assistSphereRadiusMeters - cfg.minReachMeters), 0, 1);
    const alignmentScore = THREE.MathUtils.clamp((align - cosLimit) / (1 - cosLimit), 0, 1);
    const crackScore = tile.crackStage > 0 ? 1 : 0;
    const score = cfg.scoreWeightDistance * distanceScore + cfg.scoreWeightAlignment * alignmentScore + cfg.scoreWeightCracked * crackScore;
    this.lastCandidates.push({ nodeId: tile.nodeId, score, distanceScore, alignmentScore, crackScore });
    return { node: tile, point, normal: new THREE.Vector3(0, 1, 0), distance, mode: 'assist', score };
  }
}
