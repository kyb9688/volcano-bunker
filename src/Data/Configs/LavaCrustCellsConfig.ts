import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import rawCells from './lava_crust_cells.json' with { type: 'json' };

/**
 * 화산 지각 텍스처(lava_crust_albedo_clean.png) 속 돌 하나의 윤곽 템플릿.
 * scripts/extract-lava-crust-cells.mjs가 이미지 틈새를 따라 추출한다 (심리스: 경계를 넘는 돌은 하나로 이어 붙임).
 * uv는 v 위쪽(GL), 패치 경계를 넘는 꼭짓점은 0~1 밖일 수 있다. uvCenter는 항상 [0, 1).
 */
export interface LavaCrustCellTemplate {
  readonly cellTemplateId: string;
  readonly uvVertices: readonly (readonly [number, number])[];
  readonly uvCenter: readonly [number, number];
  readonly areaRatio: number;
  /** 맞닿은 돌: [템플릿 id, 패치 오프셋 du, dv]. */
  readonly neighbors: readonly (readonly [string, number, number])[];
}

export interface LavaCrustCellsConfig {
  readonly source: string;
  readonly cells: readonly LavaCrustCellTemplate[];
}

export function parseLavaCrustCellsConfig(raw: unknown): LavaCrustCellsConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const pair = (x: unknown, path: string): [number, number] => {
    const a = v.array(x, path);
    if (a.length !== 2) v.issues.push(`${path}: [u, v] 두 값이어야 합니다`);
    return [v.number(a[0], `${path}[0]`, -1, 2), v.number(a[1], `${path}[1]`, -1, 2)];
  };
  const cells = v.array(r.cells, 'cells').map((item, i): LavaCrustCellTemplate => {
    const path = `cells[${i}]`;
    const c = v.section(item, path);
    const uvVertices = v.array(c.uvVertices, `${path}.uvVertices`).map((p, k) => pair(p, `${path}.uvVertices[${k}]`));
    if (uvVertices.length < 3) v.issues.push(`${path}.uvVertices: 꼭짓점이 3개 이상이어야 합니다`);
    const uvCenter = pair(c.uvCenter, `${path}.uvCenter`);
    if (uvCenter[0] < 0 || uvCenter[0] >= 1 || uvCenter[1] < 0 || uvCenter[1] >= 1) v.issues.push(`${path}.uvCenter: [0, 1) 안이어야 합니다`);
    const neighbors = v.array(c.neighbors, `${path}.neighbors`).map((n, k) => {
      const a = v.array(n, `${path}.neighbors[${k}]`);
      return [v.string(a[0], `${path}.neighbors[${k}][0]`), v.number(a[1], `${path}.neighbors[${k}][1]`, -1, 1), v.number(a[2], `${path}.neighbors[${k}][2]`, -1, 1)] as const;
    });
    return { cellTemplateId: v.string(c.cellTemplateId, `${path}.cellTemplateId`), uvVertices, uvCenter, areaRatio: v.number(c.areaRatio, `${path}.areaRatio`, 0, 1), neighbors };
  });
  const ids = new Set(cells.map((c) => c.cellTemplateId));
  if (ids.size !== cells.length) v.issues.push('cells: cellTemplateId 중복');
  for (const c of cells) for (const [id] of c.neighbors) if (!ids.has(id)) v.issues.push(`${c.cellTemplateId}.neighbors: 없는 템플릿 ${id}`);
  const total = cells.reduce((s, c) => s + c.areaRatio, 0);
  if (Math.abs(total - 1) > 0.02) v.issues.push(`cells: 면적 비율 합 ${total.toFixed(3)} ≠ 1 (패치를 빈틈없이 덮어야 합니다)`);
  const config: LavaCrustCellsConfig = { source: v.string(r.source, 'source'), cells };
  v.finish('lava_crust_cells.json');
  return deepFreeze(config);
}

let cached: LavaCrustCellsConfig | null = null;

export function loadLavaCrustCellsConfig(): LavaCrustCellsConfig {
  return (cached ??= parseLavaCrustCellsConfig(rawCells));
}
