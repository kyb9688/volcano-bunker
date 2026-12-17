import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { HitResult, StrikePayload } from '../../Core/Contracts/HarvestTypes.ts';
import type { IBreakableNode } from '../../Core/Contracts/IBreakableNode.ts';
import { dampScalar } from '../../Core/Formulas/Damping.ts';
import { evaluateCrackStage } from '../../Core/Formulas/HarvestFormulas.ts';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import { GROUPS_BREAKABLE_NODE } from '../../Core/Physics/CollisionGroups.ts';
import type { VolcanicNodeTypeConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { createCrackMaterial } from './CrackMaterial.ts';
import type { CrackUniforms } from './CrackMaterial.ts';
import type { HarvestTarget, HarvestTargetKind } from './HarvestTarget.ts';
import { buildNodeGeometry, hullPoints, shapeKindForType } from './NodeShapes.ts';
import type { NodeShapeKind } from './NodeShapes.ts';

type RapierModule = typeof RAPIER;

export interface NodePlacement {
  readonly nodeId: string;
  readonly nodeTypeId: string;
  readonly x: number;
  readonly z: number;
  readonly yawRad?: number;
  /** Step 4: 바닥 높이 (지형 기복 위에 놓을 때). 없으면 0. */
  readonly y?: number;
  /** 석화 파츠가 묻힌 노드라면 그 파츠 (파쇄 시 청록 코어 파츠가 튀어나온다). */
  readonly partId?: ExosuitPartId;
}

export interface BreakableNodeOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly type: VolcanicNodeTypeConfig;
  readonly placement: NodePlacement;
  readonly crackStages: number;
  readonly seed: number;
  /** Step 4: 형상을 노드 종류 이름 대신 직접 지정 (석화 파츠 껍질 등). */
  readonly shapeOverride?: NodeShapeKind;
  /** 수정사항 #2: 형상 볼록 껍질 대신 납작한 원기둥 콜라이더 (매몰 파츠). centerY는 바닥(placement.y) 기준. */
  readonly flatCollider?: { readonly radius: number; readonly halfHeight: number; readonly centerY: number };
}

/** 균열 단계별 셰이더 목표값: [퍼짐 반경 0~1, 열압 발광]. Stage 2 발광 = Stage 1의 2배. */
const STAGE_VISUALS: Readonly<Record<number, readonly [number, number]>> = { 0: [0, 0], 1: [0.42, 0.9], 2: [1, 1.8] };
const VISUAL_LAMBDA = 14;

/**
 * 화산 파괴 오브젝트 (용암 기포·소형 잔해·흑요석 기포).
 * 내구도 비율 r로 균열 단계를 정하고(0 → 1 → 2 → 파열), 파열되면 콜라이더를 끄고 아래 구 문명 바닥을 드러낸다.
 * 파편 폭발·원석 드롭은 도구(PneumaticChiselTool)가 ShardPool·MagneticOreDropSystem으로 처리한다.
 */
export class BreakableVolcanicNode implements IBreakableNode, HarvestTarget {
  readonly nodeId: string;
  readonly type: VolcanicNodeTypeConfig;
  readonly shape: NodeShapeKind;
  readonly partId: ExosuitPartId | null;
  /** 바닥 중심 (월드). */
  readonly basePosition: THREE.Vector3;
  readonly root = new THREE.Group();
  readonly collider: RAPIER.Collider;
  /** 파편 재질 (껍질 색). */
  readonly shardMaterial: THREE.MeshStandardMaterial;

  private readonly crackStages: number;
  protected readonly body: THREE.Mesh;
  protected readonly uniforms: CrackUniforms;
  /** 몸체에 붙은 장식 (철근·결정 가시·유황 테 등). 파쇄 때 함께 사라지고 재배치 때 돌아온다. */
  protected readonly decor = new THREE.Group();
  private readonly decorTimers: THREE.ShaderMaterial[] = [];
  private readonly floorPatch: THREE.Group;
  private readonly smoke: THREE.Points;
  private readonly smokeMaterial: THREE.ShaderMaterial;
  private durability: number;
  private stage = 0;
  private shattered = false;
  private targeted = false;
  private crackTarget = 0;
  private heatTarget = 0;

  constructor(options: BreakableNodeOptions) {
    const { type, placement } = options;
    this.type = type;
    this.nodeId = placement.nodeId;
    this.partId = placement.partId ?? null;
    this.crackStages = options.crackStages;
    this.durability = type.maxDurability;
    this.shape = options.shapeOverride ?? shapeKindForType(type.nodeTypeId);
    const baseY = placement.y ?? 0;
    this.basePosition = new THREE.Vector3(placement.x, baseY, placement.z);

    const rng = createSeededRandom(options.seed);
    const geometry = buildNodeGeometry(this.shape, type.radiusMeters, type.heightMeters, rng);
    const look = SHAPE_LOOKS[this.shape];
    const { material, uniforms } = createCrackMaterial({
      color: look.color,
      roughness: look.roughness,
      metalness: look.metalness,
      flatShading: this.shape !== 'blister',
      sizeMeters: Math.max(type.radiusMeters, type.heightMeters),
      seed: options.seed,
      grain: look.grain,
    });
    this.uniforms = uniforms;
    this.body = new THREE.Mesh(geometry, material);
    this.body.name = `${this.nodeId}_Body`;
    this.root.name = this.nodeId;
    this.root.position.copy(this.basePosition);
    this.root.rotation.y = placement.yawRad ?? 0;
    this.root.add(this.body);
    this.decor.name = 'Decor';
    this.root.add(this.decor);
    if (this.shape === 'debris') this.decor.add(buildRebar(type, rng));
    if (this.shape === 'crystal') this.decor.add(buildCrystalSpikes(type, rng));
    if (this.shape === 'vent') {
      this.decor.add(buildSulfurCrust(type, rng));
      const steam = buildHeatSmoke(type.radiusMeters * 0.5, type.heightMeters, rng, [0.86, 0.84, 0.72], 1.6, 0.26);
      this.decor.add(steam.points);
      this.decorTimers.push(steam.material);
    }

    this.shardMaterial = new THREE.MeshStandardMaterial({
      color: look.color,
      roughness: look.roughness,
      metalness: look.metalness,
      flatShading: true,
      emissive: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
      emissiveIntensity: 0.18,
    });

    this.floorPatch = buildCivilizationFloorPatch(type.radiusMeters, rng);
    this.floorPatch.visible = false;
    this.root.add(this.floorPatch);

    const smoke = buildHeatSmoke(type.radiusMeters, type.heightMeters, rng);
    this.smoke = smoke.points;
    this.smokeMaterial = smoke.material;
    this.smoke.visible = false;
    this.root.add(this.smoke);

    // 물리: 형상 그대로의 볼록 껍질 (바닥 아래로 묻힌 부분은 지면 높이로 자름)
    const R = options.rapier;
    const flat = options.flatCollider;
    const desc = (flat ? R.ColliderDesc.cylinder(flat.halfHeight, flat.radius) : R.ColliderDesc.convexHull(hullPoints(geometry, 0)) ?? R.ColliderDesc.ball(type.radiusMeters))
      .setTranslation(placement.x, baseY + (flat?.centerY ?? 0), placement.z)
      .setRotation(yawQuaternion(placement.yawRad ?? 0))
      .setCollisionGroups(GROUPS_BREAKABLE_NODE)
      .setSolverGroups(GROUPS_BREAKABLE_NODE);
    this.collider = options.world.createCollider(desc);
  }

  // ───────────── IBreakableNode ─────────────

  /** 대규모 개편: 크로스헤어 색 기준 (석화 파츠 = 청록, 그 밖 노드 = 주황). */
  get targetKind(): HarvestTargetKind {
    return this.partId ? 'part' : 'node';
  }

  get maxDurability(): number {
    return this.type.maxDurability;
  }

  get currentDurability(): number {
    return this.durability;
  }

  get requiredToolTier(): number {
    return this.type.requiredToolTier;
  }

  get crackStage(): number {
    return this.stage;
  }

  get isShattered(): boolean {
    return this.shattered;
  }

  canBeDamagedBy(toolTier: number): boolean {
    return toolTier >= this.type.requiredToolTier;
  }

  applyStrike(payload: StrikePayload): HitResult {
    if (this.shattered) {
      return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: 0, crackStage: this.crackStages, blockedByTier: false, shattered: false };
    }
    if (!this.canBeDamagedBy(payload.toolTier)) {
      return { nodeId: this.nodeId, damageApplied: 0, remainingDurability: this.durability, crackStage: this.stage, blockedByTier: true, shattered: false };
    }
    const before = this.durability;
    this.durability = Math.max(0, this.durability - Math.max(0, payload.damage));
    this.stage = evaluateCrackStage(this.durability / this.type.maxDurability, this.crackStages);
    // 가장 최근 타격점에서 균열이 퍼진다
    this.root.updateMatrixWorld(true);
    this.uniforms.uHitLocal.value.set(payload.hitPoint.x, payload.hitPoint.y, payload.hitPoint.z);
    this.body.worldToLocal(this.uniforms.uHitLocal.value);
    const shatteredNow = this.durability <= 0;
    if (shatteredNow) this.shatter();
    else this.applyStageVisuals();
    return {
      nodeId: this.nodeId,
      damageApplied: before - this.durability,
      remainingDurability: this.durability,
      crackStage: this.stage,
      blockedByTier: false,
      shattered: shatteredNow,
    };
  }

  // ───────────── 조회 ─────────────

  /** 노드 중심 (바닥 + 높이/2). 조준 점수·전이 거리 기준. */
  centroid(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.basePosition.x, this.basePosition.y + this.type.heightMeters * 0.5, this.basePosition.z);
  }

  get isTargeted(): boolean {
    return this.targeted;
  }

  get isFloorRevealed(): boolean {
    return this.floorPatch.visible;
  }

  /** 셰이더 상태 (검증·디버그용). */
  get visualState(): { crack: number; heat: number; highlight: number; smoke: boolean; bodyVisible: boolean } {
    return {
      crack: this.uniforms.uCrack.value,
      heat: this.uniforms.uHeat.value,
      highlight: this.uniforms.uHighlight.value,
      smoke: this.smoke.visible,
      bodyVisible: this.body.visible,
    };
  }

  setTargeted(targeted: boolean): void {
    this.targeted = targeted && !this.shattered;
  }

  update(dt: number, timeSec: number): void {
    const u = this.uniforms;
    u.uTime.value = timeSec;
    u.uCrack.value = dampScalar(u.uCrack.value, this.crackTarget, VISUAL_LAMBDA, dt);
    u.uHeat.value = dampScalar(u.uHeat.value, this.heatTarget, VISUAL_LAMBDA * 0.5, dt);
    u.uHighlight.value = dampScalar(u.uHighlight.value, this.targeted ? 1 : 0, VISUAL_LAMBDA, dt);
    this.smokeMaterial.uniforms.uTime.value = timeSec;
    for (const m of this.decorTimers) m.uniforms.uTime.value = timeSec;
  }

  /** 처음 상태로 되돌린다 (디버그 재배치). */
  respawn(): void {
    this.durability = this.type.maxDurability;
    this.stage = 0;
    this.shattered = false;
    this.targeted = false;
    this.crackTarget = this.heatTarget = 0;
    this.uniforms.uCrack.value = this.uniforms.uHeat.value = this.uniforms.uHighlight.value = 0;
    this.body.visible = true;
    this.decor.visible = true;
    this.floorPatch.visible = false;
    this.smoke.visible = false;
    this.collider.setEnabled(true);
  }

  dispose(world: RAPIER.World): void {
    world.removeCollider(this.collider, false);
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      }
    });
    this.shardMaterial.dispose();
  }

  private applyStageVisuals(): void {
    const [crack, heat] = STAGE_VISUALS[Math.min(this.stage, 2)] ?? [1, 1.8];
    this.crackTarget = crack;
    this.heatTarget = heat;
    this.smoke.visible = this.stage >= 2;
  }

  /** 파열 처리. 하위 클래스(석화 파츠)는 super.shatter() 뒤에 자기 연출을 덧붙인다. */
  protected shatter(): void {
    this.shattered = true;
    this.targeted = false;
    this.collider.setEnabled(false);
    this.body.visible = false;
    this.decor.visible = false;
    this.smoke.visible = false;
    if (this.type.revealsCivilizationFloor) this.floorPatch.visible = true;
  }
}

const SHAPE_LOOKS: Readonly<Record<NodeShapeKind, { color: string; roughness: number; metalness: number; grain: number }>> = {
  // 밝은 회색 화산재·용암 껍질
  blister: { color: '#B9B3A9', roughness: 0.92, metalness: 0.02, grain: 0.14 },
  // 재를 뒤집어쓴 탄 금속·콘크리트 잔해
  debris: { color: '#7A746C', roughness: 0.85, metalness: 0.25, grain: 0.2 },
  // 검고 매끈한 흑요석 껍질
  obsidian: { color: '#24262B', roughness: 0.28, metalness: 0.15, grain: 0.1 },
  // Step 4: 마그마 결정 군락의 검붉은 현무암 받침
  crystal: { color: '#3A2A26', roughness: 0.7, metalness: 0.1, grain: 0.18 },
  // Step 4: 유황 분기공의 누런 재 둔덕
  vent: { color: '#A39A78', roughness: 0.95, metalness: 0.02, grain: 0.16 },
  // Step 4: 석화 파츠를 감싼 어두운 용암 껍질
  petrified: { color: '#2B2724', roughness: 0.82, metalness: 0.12, grain: 0.22 },
};

function yawQuaternion(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

/** 잔해에서 삐져나온 녹슨 철근 (시각 장식). */
function buildRebar(type: VolcanicNodeTypeConfig, rng: () => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Rebar';
  const material = new THREE.MeshStandardMaterial({ color: '#5A3A28', roughness: 0.7, metalness: 0.6 });
  for (let i = 0; i < 3; i++) {
    const len = type.heightMeters * (0.5 + rng() * 0.5);
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 6), material);
    const a = rng() * Math.PI * 2;
    bar.position.set(Math.cos(a) * type.radiusMeters * 0.35, type.heightMeters * 0.65, Math.sin(a) * type.radiusMeters * 0.35);
    bar.rotation.set((rng() - 0.5) * 1.1, rng() * Math.PI, (rng() - 0.5) * 1.1);
    group.add(bar);
  }
  return group;
}

/** 파쇄 후 드러나는 구 문명 슬레이트 철판 바닥 + 노란 산업 안전선 + 볼트. */
function buildCivilizationFloorPatch(radius: number, rng: () => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CivilizationFloorPatch';
  const slate = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.55, metalness: 0.55 });
  const stripe = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.6, metalness: 0.1 });
  const ashRim = new THREE.MeshStandardMaterial({ color: '#8D877D', roughness: 1, metalness: 0 });
  const plateRadius = radius * 0.9;
  const plate = new THREE.Mesh(new THREE.CircleGeometry(plateRadius, 28).rotateX(-Math.PI / 2), slate);
  plate.position.y = 0.006;
  group.add(plate);
  // 깨진 자리 가장자리의 어두운 재 테
  const rim = new THREE.Mesh(new THREE.RingGeometry(plateRadius, radius * 1.08, 28).rotateX(-Math.PI / 2), ashRim);
  rim.position.y = 0.005;
  group.add(rim);
  // 사선 안전선 2줄 (판 안쪽으로 잘린 줄무늬)
  const angle = rng() * Math.PI;
  for (const offset of [-0.22, 0.22]) {
    const half = Math.sqrt(Math.max(0, plateRadius * plateRadius - (offset * plateRadius) ** 2));
    const band = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 * 0.96, plateRadius * 0.12).rotateX(-Math.PI / 2), stripe);
    band.position.set(-Math.sin(angle) * offset * plateRadius, 0.008, Math.cos(angle) * offset * plateRadius);
    band.rotation.y = -angle;
    group.add(band);
  }
  // 철판 이음새 볼트
  const boltMaterial = new THREE.MeshStandardMaterial({ color: '#4A4F57', roughness: 0.4, metalness: 0.8 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + angle;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 8), boltMaterial);
    bolt.position.set(Math.cos(a) * plateRadius * 0.78, 0.012, Math.sin(a) * plateRadius * 0.78);
    group.add(bolt);
  }
  return group;
}

/** 마그마 결정: 받침 위로 솟은 육각 결정 가시 (#FF4D1A 자체 발광). */
function buildCrystalSpikes(type: VolcanicNodeTypeConfig, rng: () => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CrystalSpikes';
  const material = new THREE.MeshStandardMaterial({
    color: '#5A1A10',
    emissive: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.1,
    flatShading: true,
  });
  const count = 6;
  for (let i = 0; i < count; i++) {
    const len = type.heightMeters * (0.7 + rng() * 0.7);
    const geo = new THREE.CylinderGeometry(0, 0.06 + rng() * 0.04, len, 6).translate(0, len / 2, 0);
    const spike = new THREE.Mesh(geo, material);
    const a = (i / count) * Math.PI * 2 + rng() * 0.6;
    const r = type.radiusMeters * (i === 0 ? 0 : 0.25 + rng() * 0.35);
    spike.position.set(Math.cos(a) * r, type.heightMeters * 0.45, Math.sin(a) * r);
    spike.rotation.set(Math.cos(a) * 0.45 * (r > 0 ? 1 : 0), 0, -Math.sin(a) * 0.45 * (r > 0 ? 1 : 0));
    group.add(spike);
  }
  return group;
}

/** 유황 분기공: 구멍 둘레의 노란 유황 결정 테. */
function buildSulfurCrust(type: VolcanicNodeTypeConfig, rng: () => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'SulfurCrust';
  const material = new THREE.MeshStandardMaterial({ color: '#D8C23C', emissive: '#6B5A00', emissiveIntensity: 0.35, roughness: 0.8, metalness: 0 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(type.radiusMeters * 0.32, 0.05, 6, 18).rotateX(Math.PI / 2), material);
  rim.position.y = type.heightMeters * 0.95;
  group.add(rim);
  const hole = new THREE.Mesh(
    new THREE.CircleGeometry(type.radiusMeters * 0.3, 16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#1A1408' }),
  );
  hole.position.y = type.heightMeters * 0.97;
  group.add(hole);
  for (let i = 0; i < 7; i++) {
    const a = rng() * Math.PI * 2;
    const r = type.radiusMeters * (0.45 + rng() * 0.4);
    const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(0.04 + rng() * 0.04, 0), material);
    lump.position.set(Math.cos(a) * r, type.heightMeters * (0.55 - (r / type.radiusMeters) * 0.45), Math.sin(a) * r);
    group.add(lump);
  }
  return group;
}

/** Stage 2 열기 연기 (그리고 Step 4 분기공 증기): 셰이더로 순환하는 소수 입자 (CPU 갱신 없음). */
function buildHeatSmoke(
  radius: number,
  height: number,
  rng: () => number,
  rgb: readonly [number, number, number] = [0.42, 0.39, 0.36],
  rise = 0.9,
  alpha = 0.32,
): { points: THREE.Points; material: THREE.ShaderMaterial } {
  const count = 10;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = (rng() - 0.5) * radius;
    seeds[i * 4 + 1] = (rng() - 0.5) * radius;
    seeds[i * 4 + 2] = rng();
    seeds[i * 4 + 3] = 0.6 + rng() * 0.6;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, height + 0.4, 0), radius + 1);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uBaseY: { value: height * 0.8 },
      uRise: { value: rise },
      uColor: { value: new THREE.Vector3(rgb[0], rgb[1], rgb[2]) },
      uAlpha: { value: alpha },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uBaseY;
      uniform float uRise;
      varying float vAlpha;
      void main() {
        float t = fract(uTime * 0.35 * aSeed.w + aSeed.z);
        vec3 p = vec3(aSeed.x * (1.0 + t), uBaseY + t * uRise, aSeed.y * (1.0 + t));
        p.x += sin(uTime * 1.3 + aSeed.z * 6.28) * 0.06 * t;
        vAlpha = smoothstep(0.0, 0.2, t) * (1.0 - t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (70.0 + 110.0 * t) / max(0.3, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uAlpha;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.1, d) * vAlpha * uAlpha;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  return { points: new THREE.Points(geometry, material), material };
}
