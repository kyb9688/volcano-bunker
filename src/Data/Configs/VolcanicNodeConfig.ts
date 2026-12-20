import { RawMaterialType } from '../Enums/index.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import rawNodes from './volcanic_nodes.config.json' with { type: 'json' };

/** 1단계 파괴 오브젝트 정의 (volcanic_nodes.config.json). */
export interface NodeDropConfig {
  readonly materialType: RawMaterialType;
  readonly minCount: number;
  readonly maxCount: number;
  /** 적재함에서 원석 1개가 차지하는 무게. */
  readonly unitWeight: number;
}

export interface VolcanicNodeTypeConfig {
  readonly nodeTypeId: string;
  readonly displayName: string;
  readonly heightMeters: number;
  readonly radiusMeters: number;
  readonly maxDurability: number;
  readonly requiredToolTier: number;
  readonly revealsCivilizationFloor: boolean;
  readonly drops: readonly NodeDropConfig[];
}

export interface VolcanicNodesConfig {
  readonly nodes: readonly VolcanicNodeTypeConfig[];
}

const MATERIALS = Object.values(RawMaterialType) as string[];

export function parseVolcanicNodesConfig(raw: unknown): VolcanicNodesConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const nodes = v.array(r.nodes, 'nodes').map((item, i): VolcanicNodeTypeConfig => {
    const path = `nodes[${i}]`;
    const n = v.section(item, path);
    const drops = v.array(n.drops, `${path}.drops`).map((d, k): NodeDropConfig => {
      const dp = `${path}.drops[${k}]`;
      const o = v.section(d, dp);
      const materialType = v.string(o.materialType, `${dp}.materialType`);
      if (!MATERIALS.includes(materialType)) v.issues.push(`${dp}.materialType: 알 수 없는 원자재 ${materialType}`);
      if (materialType === RawMaterialType.PetrifiedPart) v.issues.push(`${dp}: 석화 파츠는 드롭 테이블이 아니라 노드 배치(partId)로 지정합니다`);
      const minCount = v.number(o.minCount, `${dp}.minCount`, 0, 99);
      const maxCount = v.number(o.maxCount, `${dp}.maxCount`, 0, 99);
      const unitWeight = v.number(o.unitWeight, `${dp}.unitWeight`, 1, 99);
      if (!Number.isInteger(minCount) || !Number.isInteger(maxCount) || !Number.isInteger(unitWeight)) v.issues.push(`${dp}: 수량·무게는 정수여야 합니다`);
      if (minCount > maxCount) v.issues.push(`${dp}: minCount ≤ maxCount여야 합니다`);
      return { materialType: materialType as RawMaterialType, minCount, maxCount, unitWeight };
    });
    return {
      nodeTypeId: v.string(n.nodeTypeId, `${path}.nodeTypeId`),
      displayName: v.string(n.displayName, `${path}.displayName`),
      heightMeters: v.number(n.heightMeters, `${path}.heightMeters`, 0.05, 5),
      radiusMeters: v.number(n.radiusMeters, `${path}.radiusMeters`, 0.05, 5),
      maxDurability: v.positive(n.maxDurability, `${path}.maxDurability`),
      requiredToolTier: v.number(n.requiredToolTier, `${path}.requiredToolTier`, 1, 3),
      revealsCivilizationFloor: v.boolean(n.revealsCivilizationFloor, `${path}.revealsCivilizationFloor`),
      drops,
    };
  });

  // 교차 규칙: ID 중복 금지, 같은 원자재는 어느 노드에서 나와도 같은 무게
  const ids = new Set<string>();
  const weights = new Map<string, number>();
  for (const node of nodes) {
    if (ids.has(node.nodeTypeId)) v.issues.push(`nodeTypeId 중복: ${node.nodeTypeId}`);
    ids.add(node.nodeTypeId);
    for (const drop of node.drops) {
      const known = weights.get(drop.materialType);
      if (known !== undefined && known !== drop.unitWeight) {
        v.issues.push(`${drop.materialType}의 unitWeight가 노드마다 다릅니다 (${known} vs ${drop.unitWeight})`);
      }
      weights.set(drop.materialType, drop.unitWeight);
    }
  }

  v.finish('volcanic_nodes.config.json');
  return deepFreeze({ nodes });
}

let cached: VolcanicNodesConfig | null = null;

export function loadVolcanicNodesConfig(): VolcanicNodesConfig {
  cached ??= parseVolcanicNodesConfig(rawNodes);
  return cached;
}

export function findNodeType(config: VolcanicNodesConfig, nodeTypeId: string): VolcanicNodeTypeConfig {
  const found = config.nodes.find((n) => n.nodeTypeId === nodeTypeId);
  if (!found) throw new Error(`파괴 오브젝트 정의가 없습니다: ${nodeTypeId}`);
  return found;
}
