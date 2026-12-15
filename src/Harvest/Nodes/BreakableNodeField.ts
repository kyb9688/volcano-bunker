import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../../Core/Contracts/CommonTypes.ts';
import { findNodeType } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { VolcanicNodesConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import { BreakableVolcanicNode } from './BreakableVolcanicNode.ts';
import type { NodePlacement } from './BreakableVolcanicNode.ts';

type RapierModule = typeof RAPIER;

/**
 * 파괴 노드 묶음 관리자: 배치 → 생성, 콜라이더 → 노드 조회, 반경 안 노드 찾기, 갱신·재배치.
 * 조준기(ForwardProjectionTargeter)와 치즐 도구가 이 조회만으로 노드를 찾는다.
 */
export class BreakableNodeField {
  readonly root = new THREE.Group();

  private readonly rapier: RapierModule;
  private readonly world: RAPIER.World;
  private readonly config: VolcanicNodesConfig;
  private readonly crackStages: number;
  private readonly nodes: BreakableVolcanicNode[] = [];
  private readonly byCollider = new Map<number, BreakableVolcanicNode>();
  private readonly byId = new Map<string, BreakableVolcanicNode>();
  private readonly scratch = new THREE.Vector3();

  constructor(rapier: RapierModule, world: RAPIER.World, config: VolcanicNodesConfig, crackStages: number) {
    this.rapier = rapier;
    this.world = world;
    this.config = config;
    this.crackStages = crackStages;
    this.root.name = 'BreakableNodeField';
  }

  spawn(placements: readonly NodePlacement[], seedBase = 1): void {
    placements.forEach((placement, i) => {
      if (this.byId.has(placement.nodeId)) throw new Error(`노드 ID 중복: ${placement.nodeId}`);
      const node = new BreakableVolcanicNode({
        rapier: this.rapier,
        world: this.world,
        type: findNodeType(this.config, placement.nodeTypeId),
        placement,
        crackStages: this.crackStages,
        seed: seedBase * 7919 + i * 131,
      });
      this.nodes.push(node);
      this.byCollider.set(node.collider.handle, node);
      this.byId.set(node.nodeId, node);
      this.root.add(node.root);
    });
  }

  get all(): readonly BreakableVolcanicNode[] {
    return this.nodes;
  }

  get(nodeId: string): BreakableVolcanicNode | undefined {
    return this.byId.get(nodeId);
  }

  nodeForCollider(collider: RAPIER.Collider): BreakableVolcanicNode | undefined {
    return this.byCollider.get(collider.handle);
  }

  /** 점에서 노드 중심까지 반경 이내의 살아 있는 노드 (가까운 순). */
  nodesWithin(point: Vec3Like, radius: number, exclude?: BreakableVolcanicNode): BreakableVolcanicNode[] {
    const found: Array<{ node: BreakableVolcanicNode; d: number }> = [];
    for (const node of this.nodes) {
      if (node === exclude || node.isShattered) continue;
      const d = node.centroid(this.scratch).distanceTo(point as THREE.Vector3Like);
      if (d <= radius) found.push({ node, d });
    }
    return found.sort((a, b) => a.d - b.d).map((f) => f.node);
  }

  update(dt: number, timeSec: number): void {
    for (const node of this.nodes) node.update(dt, timeSec);
  }

  respawnAll(): void {
    for (const node of this.nodes) node.respawn();
  }

  dispose(): void {
    for (const node of this.nodes) node.dispose(this.world);
    this.nodes.length = 0;
    this.byCollider.clear();
    this.byId.clear();
  }
}
