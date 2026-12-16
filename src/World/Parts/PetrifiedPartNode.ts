import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { ExosuitPartPlacement, PartShellConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { VolcanicNodeTypeConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { BreakableVolcanicNode } from '../../Harvest/Nodes/BreakableVolcanicNode.ts';
import { buildVerticalClue } from './VerticalClueFactory.ts';
import type { VerticalClue } from './VerticalClueFactory.ts';

type RapierModule = typeof RAPIER;

/** 코어 맥동 주기 (Hz). 파츠 신호 리듬. */
const CORE_PULSE_HZ = 0.8;

export interface PetrifiedPartNodeOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly placement: ExosuitPartPlacement;
  readonly shell: PartShellConfig;
  readonly crackStages: number;
  /** 지형 높이 (spawnPosition.y는 0 = 지표 기준). */
  readonly groundY: number;
  readonly seed: number;
}

/** 파츠 배치 설정 → 파괴 노드 종류 (내구도·요구 티어는 파츠 설정 그대로, 일반 원자재 드롭 없음). */
export function partShellNodeType(placement: ExosuitPartPlacement, shell: PartShellConfig): VolcanicNodeTypeConfig {
  return {
    nodeTypeId: `petrified_part_${placement.partId}`,
    displayName: `석화 파츠 · ${placement.displayName}`,
    heightMeters: shell.heightMeters,
    radiusMeters: shell.radiusMeters,
    maxDurability: placement.shellDurability,
    requiredToolTier: placement.requiredChiselTier,
    revealsCivilizationFloor: true,
    drops: [],
  };
}

/**
 * 석화 외골격 파츠 노드 (IBreakableNode). 어두운 용암 껍질 + 맥동하는 #00E5FF 코어 + 2.5~4m 수직 단서.
 * 파쇄하면 PetrifiedPart 원석(partId)이 튀어나오고, 긴급 회수로 화물을 잃으면 respawn()으로 원래 좌표에 다시 묻힌다.
 * 영구 손실은 없다 (소프트락 방지).
 */
export class PetrifiedPartNode extends BreakableVolcanicNode {
  readonly placement: ExosuitPartPlacement;
  readonly clue: VerticalClue;

  private readonly core: THREE.Mesh;
  private readonly coreMaterial: THREE.MeshStandardMaterial;
  private readonly veinMaterial: THREE.MeshStandardMaterial;
  private readonly coreLight: THREE.PointLight;
  private pulse = 0;

  constructor(options: PetrifiedPartNodeOptions) {
    const { placement, shell } = options;
    const [x, , z] = placement.spawnPosition;
    super({
      rapier: options.rapier,
      world: options.world,
      type: partShellNodeType(placement, shell),
      placement: { nodeId: `PART_${placement.partId}`, nodeTypeId: `petrified_part_${placement.partId}`, x, z, y: options.groundY, partId: placement.partId },
      crackStages: options.crackStages,
      seed: options.seed,
      shapeOverride: 'petrified',
    });
    this.placement = placement;
    const rng = createSeededRandom(options.seed ^ 0x5a17);
    const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;

    // 껍질 꼭대기를 뚫고 살짝 드러난 코어
    this.coreMaterial = new THREE.MeshStandardMaterial({ color: '#0A3A40', emissive: cyan, emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.4, flatShading: true });
    this.core = new THREE.Mesh(new THREE.IcosahedronGeometry(shell.radiusMeters * 0.26, 1), this.coreMaterial);
    this.core.position.y = shell.heightMeters * 0.86;
    this.core.name = 'PartCore';
    this.decor.add(this.core);

    // 껍질 틈으로 새는 청록 이음새 (경선 방향 가는 조각)
    this.veinMaterial = new THREE.MeshStandardMaterial({ color: '#06262A', emissive: cyan, emissiveIntensity: 1.2, roughness: 0.4 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rng() * 0.5;
      const e = 0.35 + rng() * 0.6; // 고도각 (rad)
      const vein = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26 + rng() * 0.18, 0.012), this.veinMaterial);
      const r = shell.radiusMeters * Math.cos(e) * 0.99;
      vein.position.set(Math.cos(a) * r, shell.heightMeters * Math.sin(e) * 0.99, Math.sin(a) * r);
      // 경선 방향 접선으로 눕힌다 (아래 → 꼭대기)
      const tangent = new THREE.Vector3(-Math.sin(e) * Math.cos(a) * shell.radiusMeters, Math.cos(e) * shell.heightMeters, -Math.sin(e) * Math.sin(a) * shell.radiusMeters).normalize();
      vein.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
      this.decor.add(vein);
    }

    this.coreLight = new THREE.PointLight(cyan, 1.2, 4.5, 2);
    this.coreLight.position.y = shell.heightMeters + 0.25;
    this.decor.add(this.coreLight);

    this.clue = buildVerticalClue(options.rapier, options.world, placement.verticalClueType, shell, this.basePosition, rng);
    this.root.add(this.clue.root);
  }

  /** 지금 코어 맥동 값 (0~1). */
  get corePulse(): number {
    return this.pulse;
  }

  override update(dt: number, timeSec: number): void {
    super.update(dt, timeSec);
    this.pulse = 0.5 + 0.5 * Math.sin(timeSec * Math.PI * 2 * CORE_PULSE_HZ);
    this.coreMaterial.emissiveIntensity = 1.1 + 1.4 * this.pulse;
    this.veinMaterial.emissiveIntensity = 0.7 + 1.0 * this.pulse;
    this.coreLight.intensity = 0.6 + 1.2 * this.pulse;
    this.clue.update(timeSec);
  }

  /** 원래 spawnPosition에 다시 묻는다 (긴급 회수·미회수 파츠 원석). */
  override respawn(): void {
    super.respawn();
    this.clue.setActive(true);
  }

  /** 이미 벙커로 회수된 파츠: 필드에서 빼 둔다 (파괴 연출·드롭 없음). */
  retire(): void {
    if (!this.isShattered) this.shatter();
  }

  protected override shatter(): void {
    super.shatter();
    this.clue.setActive(false);
  }

  override dispose(world: RAPIER.World): void {
    this.clue.dispose(world);
    super.dispose(world);
  }
}
