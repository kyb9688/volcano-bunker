import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { ExosuitPartPlacement, PartShellConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { VolcanicNodeTypeConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { BreakableVolcanicNode } from '../../Harvest/Nodes/BreakableVolcanicNode.ts';
import { ProceduralPbrTextureFactory } from '../../Render/Textures/ProceduralPbrTextureFactory.ts';

type RapierModule = typeof RAPIER;

/** 드러난 파츠 청록 반짝임 주기 (Hz). */
const CORE_PULSE_HZ = 0.8;

export interface PetrifiedPartNodeOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly placement: ExosuitPartPlacement;
  readonly shell: PartShellConfig;
  readonly crackStages: number;
  /** 그 자리 지면 높이. 몸체 바닥 = 지면 + shell.buriedBottomOffsetMeters. */
  readonly groundY: number;
  readonly seed: number;
}

/** 파츠 배치 설정 → 파괴 노드 종류 (내구도·요구 티어는 파츠 설정 그대로, 일반 원자재 드롭 없음). */
export function partShellNodeType(placement: ExosuitPartPlacement, shell: PartShellConfig): VolcanicNodeTypeConfig {
  return {
    nodeTypeId: `petrified_part_${placement.partId}`,
    displayName: `매몰 파츠 · ${placement.displayName}`,
    heightMeters: shell.heightMeters,
    radiusMeters: shell.radiusMeters,
    maxDurability: placement.shellDurability,
    requiredToolTier: placement.requiredChiselTier,
    revealsCivilizationFloor: false,
    drops: [],
  };
}

/**
 * 수정사항 #2: 지각 셀 아래 납작하게 묻힌 외골격 파츠 (돔·수직 기둥·라벨 없음).
 * - 몸체: 그을린 금속 PBR 기계 덩어리 (파츠마다 실루엣이 다르다), 윗면이 지면 +0.02m로 셀(0.06~0.10m) 아래에 숨는다.
 * - 덮은 셀이 절반 이상 걷히면 reveal(): 살짝 떠오르며 청록 반짝임이 켜지고 콜라이더가 살아나 해머로 3~4타에 회수.
 *   남은 셀까지 다 걷으면 SubsurfacePartDiscovery가 자동 회수시킨다.
 * - 드러나기 전에는 어떤 타격(열 전이 포함)도 받지 않는다.
 * 긴급 회수로 화물을 잃으면 respawn()으로 원래 좌표에 다시 묻힌다 (영구 손실 없음).
 */
export class PetrifiedPartNode extends BreakableVolcanicNode {
  readonly placement: ExosuitPartPlacement;
  readonly shell: PartShellConfig;

  private readonly glintMaterial: THREE.MeshStandardMaterial;
  private readonly glint: THREE.Sprite;
  private readonly coreLight: THREE.PointLight;
  private pulse = 0;
  private revealed = false;
  private revealedAt = -Infinity;
  private now = 0;

  constructor(options: PetrifiedPartNodeOptions) {
    const { placement, shell } = options;
    const [x, , z] = placement.spawnPosition;
    super({
      rapier: options.rapier,
      world: options.world,
      type: partShellNodeType(placement, shell),
      placement: { nodeId: `PART_${placement.partId}`, nodeTypeId: `petrified_part_${placement.partId}`, x, z, y: options.groundY + shell.buriedBottomOffsetMeters, partId: placement.partId },
      crackStages: options.crackStages,
      seed: options.seed,
      shapeOverride: 'petrified',
      flatCollider: { radius: shell.radiusMeters * 0.95, halfHeight: shell.heightMeters * 0.5, centerY: shell.heightMeters * 0.5 },
    });
    this.placement = placement;
    this.shell = shell;
    this.body.visible = false;
    this.collider.setEnabled(false);
    const rng = createSeededRandom(options.seed ^ 0x5a17);
    const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;

    const metal = new THREE.MeshStandardMaterial({ color: '#8A8580', roughness: 1, metalness: 1, name: 'BuriedPartMetal' });
    ProceduralPbrTextureFactory.apply(metal, 'metal', 1.0);
    const rust = new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 1, metalness: 1, name: 'BuriedPartRust' });
    ProceduralPbrTextureFactory.apply(rust, 'rust', 1.2);
    this.glintMaterial = new THREE.MeshStandardMaterial({ color: '#0A3A40', emissive: cyan, emissiveIntensity: 0, roughness: 0.3, metalness: 0.5, name: 'BuriedPartGlintSeam' });
    const body = buildPartSilhouette(placement.partId, shell, metal, rust, this.glintMaterial, rng);
    body.name = `PART_${placement.partId}_Buried`;
    this.decor.add(body);

    this.glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTexture(), color: cyan, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, toneMapped: false }));
    this.glint.name = 'PartGlint';
    this.glint.position.set(shell.radiusMeters * 0.3, shell.heightMeters + 0.03, -shell.radiusMeters * 0.2);
    this.glint.scale.setScalar(0.5);
    this.decor.add(this.glint);

    this.coreLight = new THREE.PointLight(cyan, 0, 3.0, 2);
    this.coreLight.position.y = shell.heightMeters + 0.2;
    this.decor.add(this.coreLight);
  }

  /** 지금 반짝임 맥동 값 (0~1). 드러나기 전에는 0. */
  get corePulse(): number {
    return this.revealed ? this.pulse : 0;
  }

  /** 덮은 셀이 절반 이상 걷혀 지면 위로 드러났는가. */
  get isRevealed(): boolean {
    return this.revealed;
  }

  /** 드러난 정도 0~1 (떠오름 이징). */
  get emergence(): number {
    if (!this.revealed) return 0;
    const t = Math.min(1, Math.max(0, (this.now - this.revealedAt) / this.shell.revealRiseDurationSec));
    return 1 - (1 - t) ** 3;
  }

  /** 지면 위로 드러낸다: 떠오름 + 청록 반짝임 + 콜라이더 켬. 이미 드러났거나 회수됐으면 false. */
  reveal(timeSec: number): boolean {
    if (this.revealed || this.isShattered) return false;
    this.revealed = true;
    this.revealedAt = timeSec;
    this.now = timeSec;
    this.collider.setEnabled(true);
    return true;
  }

  override applyStrike(payload: StrikePayload): HitResult {
    if (!this.revealed && !this.isShattered) {
      return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: this.currentDurability, crackStage: 0, blockedByTier: false, shattered: false };
    }
    return super.applyStrike(payload);
  }

  override update(dt: number, timeSec: number): void {
    super.update(dt, timeSec);
    this.now = timeSec;
    this.pulse = 0.5 + 0.5 * Math.sin(timeSec * Math.PI * 2 * CORE_PULSE_HZ);
    this.decor.position.y = this.shell.revealRiseMeters * this.emergence;
    // 드러나는 순간 강한 반짝임 1회 → 은은한 맥동
    const flash = this.revealed ? Math.max(0, 1 - (timeSec - this.revealedAt) / 0.6) : 0;
    const p = this.revealed ? this.pulse : 0;
    this.glintMaterial.emissiveIntensity = this.revealed ? 0.6 + 1.6 * p + 3 * flash : 0.05;
    (this.glint.material as THREE.SpriteMaterial).opacity = this.revealed ? Math.min(1, 0.25 + 0.5 * Math.max(0, Math.sin(timeSec * 5.3)) ** 8 + flash) : 0;
    this.glint.scale.setScalar(0.35 + 0.5 * flash + 0.1 * p);
    this.coreLight.intensity = this.revealed ? 0.4 + 0.8 * p + 2 * flash : 0;
  }

  /** 원래 spawnPosition에 다시 묻는다 (긴급 회수·미회수 파츠). */
  override respawn(): void {
    super.respawn();
    this.body.visible = false;
    this.revealed = false;
    this.revealedAt = -Infinity;
    this.decor.position.y = 0;
    this.collider.setEnabled(false);
  }

  /** 이미 벙커로 회수된 파츠: 필드에서 빼 둔다 (파괴 연출·드롭 없음). */
  retire(): void {
    if (!this.isShattered) this.shatter();
  }

  protected override shatter(): void {
    super.shatter();
    this.revealed = false;
  }
}

/**
 * 파츠마다 다른 매몰 실루엣 (윗면 = shell.heightMeters, 아래는 흙 속으로 묻힌다).
 * 그을린 금속 판·실린더·볼트, 틈으로 새는 청록 이음새.
 */
function buildPartSilhouette(partId: ExosuitPartId, shell: PartShellConfig, metal: THREE.Material, rust: THREE.Material, seam: THREE.Material, rng: RandomSource): THREE.Group {
  const g = new THREE.Group();
  const R = shell.radiusMeters;
  const top = shell.heightMeters;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  // 공통: 기울어진 받침 장갑판 + 볼트
  add(new THREE.CylinderGeometry(R * 0.92, R, 0.06, 8), rust, 0, top - 0.06, 0, 0.05, rng() * Math.PI, -0.04);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    add(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 6), metal, Math.cos(a) * R * 0.78, top - 0.02, Math.sin(a) * R * 0.78);
  }
  switch (partId) {
    case 'Legs': {
      // 누운 유압 실린더 + 발판
      add(new THREE.CylinderGeometry(0.07, 0.07, R * 1.5, 12), metal, 0, top - 0.04, 0, 0, 0.4, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.035, 0.035, R * 0.9, 10), metal, R * 0.55, top - 0.03, R * 0.22, 0, 0.4, Math.PI / 2);
      add(new THREE.BoxGeometry(0.28, 0.06, 0.2), rust, -R * 0.55, top - 0.07, -R * 0.2, 0, 0.4, 0.1);
      break;
    }
    case 'ChestArmor': {
      // 곡면 흉갑판 + 갈비 보강대
      add(new THREE.CylinderGeometry(R * 0.85, R * 0.85, R * 1.2, 16, 1, true, -0.9, 1.8), metal, 0, top - R * 0.85 + 0.02, 0, Math.PI / 2, 0, 0);
      for (let i = -1; i <= 1; i++) add(new THREE.BoxGeometry(0.05, 0.05, R * 1.1), rust, i * 0.14, top - 0.025, 0);
      break;
    }
    case 'OxygenBackpack': {
      // 나란히 누운 산소통 2개
      for (const s of [-1, 1]) {
        add(new THREE.CylinderGeometry(0.085, 0.085, R * 1.4, 14), metal, s * 0.11, top - 0.085, 0, Math.PI / 2, 0, 0);
        add(new THREE.SphereGeometry(0.085, 12, 8), metal, s * 0.11, top - 0.085, R * 0.7);
      }
      break;
    }
    case 'HelmetVisor': {
      // 반쯤 묻힌 헬멧 돔 + 바이저 띠
      const dome = add(new THREE.SphereGeometry(R * 0.55, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), metal, 0, top - R * 0.55 * 0.35, 0);
      dome.scale.y = 0.35;
      add(new THREE.TorusGeometry(R * 0.5, 0.02, 6, 24, Math.PI * 0.9), seam, 0, top - 0.015, 0, Math.PI / 2, 0, 0.3);
      break;
    }
    case 'PileBunkerArm': {
      // 긴 파일 축 + 끝 쐐기
      add(new THREE.CylinderGeometry(0.06, 0.06, R * 1.8, 12), metal, 0, top - 0.05, 0, 0, -0.5, Math.PI / 2);
      add(new THREE.ConeGeometry(0.07, 0.2, 8), metal, Math.cos(0.5) * R * 0.95, top - 0.05, Math.sin(0.5) * R * 0.95, 0, -0.5, -Math.PI / 2);
      add(new THREE.BoxGeometry(0.24, 0.1, 0.18), rust, -R * 0.4, top - 0.08, -R * 0.2, 0, -0.5, 0);
      break;
    }
  }
  // 틈으로 새는 청록 이음새 (드러나면 반짝인다)
  for (let i = 0; i < 4; i++) {
    const a = rng() * Math.PI * 2;
    add(new THREE.BoxGeometry(0.18 + rng() * 0.12, 0.012, 0.014), seam, Math.cos(a) * R * 0.45, top - 0.005, Math.sin(a) * R * 0.45, 0, a, 0);
  }
  return g;
}

let glintCache: THREE.Texture | null = null;

/** 네 갈래 반짝임 별 (작은 캔버스). 문서가 없으면(Node 검증기) null. */
function glintTexture(): THREE.Texture | null {
  if (glintCache) return glintCache;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.15, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(31, 2, 2, 60);
  ctx.fillRect(2, 31, 60, 2);
  glintCache = new THREE.CanvasTexture(c);
  glintCache.colorSpace = THREE.SRGBColorSpace;
  return glintCache;
}
