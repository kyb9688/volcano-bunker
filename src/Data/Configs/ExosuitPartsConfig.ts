import { ALL_EXOSUIT_PARTS } from '../Enums/index.ts';
import type { ExosuitPartId } from '../Enums/index.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadExteriorZonesConfig } from './ExteriorZonesConfig.ts';
import type { ExteriorZonesConfig } from './ExteriorZonesConfig.ts';
import rawParts from './exosuit_parts.config.json' with { type: 'json' };

/** 석화 파츠 노드 위에 세우는 원거리 식별용 수직 단서. */
export const VerticalClueType = {
  ProtrudingPipeWithSteam: 'ProtrudingPipeWithSteam',
  BuriedVehicleChassis: 'BuriedVehicleChassis',
  SubstationAntennaWithLight: 'SubstationAntennaWithLight',
  ThermalLightBeam: 'ThermalLightBeam',
  ThermalLightBeamAndSteam: 'ThermalLightBeamAndSteam',
} as const;

export type VerticalClueType = (typeof VerticalClueType)[keyof typeof VerticalClueType];

export interface ExosuitPartPlacement {
  readonly partId: ExosuitPartId;
  readonly displayName: string;
  readonly spawnZoneId: string;
  readonly spawnPosition: readonly [number, number, number];
  readonly shellDurability: number;
  readonly requiredChiselTier: number;
  readonly verticalClueType: VerticalClueType;
}

export interface PartShellConfig {
  readonly heightMeters: number;
  readonly radiusMeters: number;
  readonly clueHeightMinMeters: number;
  readonly clueHeightMaxMeters: number;
}

export interface ExosuitPartsConfig {
  readonly parts: readonly ExosuitPartPlacement[];
  readonly shell: PartShellConfig;
}

export function parseExosuitPartsConfig(raw: unknown, zones: ExteriorZonesConfig = loadExteriorZonesConfig()): ExosuitPartsConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const clueTypes = Object.values(VerticalClueType) as string[];
  const parts = v.array(r.parts, 'parts').map((item, i): ExosuitPartPlacement => {
    const path = `parts[${i}]`;
    const p = v.section(item, path);
    const partId = v.string(p.partId, `${path}.partId`);
    if (!(ALL_EXOSUIT_PARTS as readonly string[]).includes(partId)) v.issues.push(`${path}.partId: 알 수 없는 파츠 ${partId}`);
    const pos = v.array(p.spawnPosition, `${path}.spawnPosition`);
    if (pos.length !== 3) v.issues.push(`${path}.spawnPosition: [x, y, z] 세 값이어야 합니다`);
    const spawnPosition = [0, 1, 2].map((k) => v.number(pos[k], `${path}.spawnPosition[${k}]`)) as [number, number, number];
    const clue = v.string(p.verticalClueType, `${path}.verticalClueType`);
    if (!clueTypes.includes(clue)) v.issues.push(`${path}.verticalClueType: ${clueTypes.join(' | ')} 중 하나여야 합니다`);
    const durability = v.positive(p.shellDurability, `${path}.shellDurability`);
    const tier = v.number(p.requiredChiselTier, `${path}.requiredChiselTier`, 1, 3);
    if (!Number.isInteger(tier)) v.issues.push(`${path}.requiredChiselTier: 정수여야 합니다`);
    return {
      partId: partId as ExosuitPartId,
      displayName: v.string(p.displayName, `${path}.displayName`),
      spawnZoneId: v.string(p.spawnZoneId, `${path}.spawnZoneId`),
      spawnPosition,
      shellDurability: durability,
      requiredChiselTier: tier,
      verticalClueType: clue as VerticalClueType,
    };
  });
  const s = v.section(r.shell, 'shell');
  const shell: PartShellConfig = {
    heightMeters: v.number(s.heightMeters, 'shell.heightMeters', 0.1, 3),
    radiusMeters: v.number(s.radiusMeters, 'shell.radiusMeters', 0.1, 3),
    clueHeightMinMeters: v.number(s.clueHeightMinMeters, 'shell.clueHeightMinMeters', 0.5, 10),
    clueHeightMaxMeters: v.number(s.clueHeightMaxMeters, 'shell.clueHeightMaxMeters', 0.5, 10),
  };
  if (shell.clueHeightMinMeters > shell.clueHeightMaxMeters) v.issues.push('shell: clueHeightMin ≤ clueHeightMax여야 합니다');

  // ── 교차 규칙: 5종 모두 정확히 한 번, 각자 선언한 구역 안, 구역 폭 안 ──
  const seen = new Set<string>();
  for (const part of parts) {
    if (seen.has(part.partId)) v.issues.push(`partId 중복: ${part.partId}`);
    seen.add(part.partId);
    const zone = zones.zones.find((z) => z.zoneId === part.spawnZoneId);
    if (!zone) {
      v.issues.push(`${part.partId}.spawnZoneId: exterior_zones.config.json에 없는 구역 ${part.spawnZoneId}`);
      continue;
    }
    const [x, y, z] = part.spawnPosition;
    const distance = -z;
    if (distance < zone.zRangeMeters[0] || distance >= zone.zRangeMeters[1]) v.issues.push(`${part.partId}: z ${z}가 ${zone.zoneId} 범위(−${zone.zRangeMeters[0]} ~ −${zone.zRangeMeters[1]})를 벗어납니다`);
    if (Math.abs(x) > zone.halfWidthMeters - zones.terrain.zoneEdgeMarginMeters) v.issues.push(`${part.partId}: x ${x}가 ${zone.zoneId} 폭(±${zone.halfWidthMeters}m) 경계에 너무 가깝습니다`);
    if (y !== 0) v.issues.push(`${part.partId}: 파츠는 지표면(y=0 기준)에 묻혀야 합니다 (수직 굴착 금지)`);
  }
  for (const id of ALL_EXOSUIT_PARTS) if (!seen.has(id)) v.issues.push(`파츠 ${id}의 배치가 없습니다 (진행 불능)`);

  v.finish('exosuit_parts.config.json');
  return deepFreeze({ parts, shell });
}

let cached: ExosuitPartsConfig | null = null;

export function loadExosuitPartsConfig(): ExosuitPartsConfig {
  cached ??= parseExosuitPartsConfig(rawParts);
  return cached;
}

export function findPartPlacement(config: ExosuitPartsConfig, partId: ExosuitPartId): ExosuitPartPlacement {
  const found = config.parts.find((p) => p.partId === partId);
  if (!found) throw new Error(`파츠 배치가 없습니다: ${partId}`);
  return found;
}
