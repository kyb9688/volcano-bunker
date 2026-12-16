import { RawMaterialType } from '../Enums/index.ts';
import type { RawMaterialType as RawMaterialTypeT } from '../Enums/index.ts';
import { loadChiselHarvestConfig } from './ChiselHarvestConfig.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadExteriorZonesConfig } from './ExteriorZonesConfig.ts';
import rawCrust from './volcanic_crust.config.json' with { type: 'json' };

/**
 * 바닥 화산 껍질 그리드 + 1단계 정화 풀밭 + 공압 해머 설정 (volcanic_crust.config.json).
 * - 껍질 타일 하나가 HP·균열 단계(0→crackStages)를 갖고, 해머 한 방은 반경 안 타일을 함께 때린다.
 * - 타일이 부서지면 아래의 정화 풀밭이 드러나고 정화율(%)이 오른다.
 * - 해머 반경은 ChiselPower 레벨에 따라 커지고, 연타 속도는 ChiselAttackSpeed 수식 그대로다.
 */
export interface CrustDropConfig {
  readonly materialType: RawMaterialTypeT;
  /** 타일이 부서질 때 이 원자재가 나올 확률 0~1. */
  readonly chance: number;
  readonly minCount: number;
  readonly maxCount: number;
  /** 적재함에서 원석 1개가 차지하는 무게 (volcanic_nodes.config.json과 같은 값). */
  readonly unitWeight: number;
}

export interface CrustZoneTuning {
  readonly zoneId: string;
  readonly tileDurability: number;
  readonly drops: readonly CrustDropConfig[];
}

export interface VolcanicCrustConfig {
  /** 정사각 타일 한 변 (m). */
  readonly tileSizeMeters: number;
  readonly crustThicknessMeters: number;
  /** 껍질 윗면 높이 = 지면 + 이 값 (m). */
  readonly crustTopOffsetMeters: number;
  /** 드러난 풀밭 높이 = 지면 + 이 값 (m). */
  readonly purifiedOffsetMeters: number;
  /** 벙커 해치 착륙 패드 주변은 껍질을 깔지 않는다 (반경 m). */
  readonly hatchClearRadiusMeters: number;
  /** 0(무손상) → crackStages(파괴) 단계 수. chisel_harvest.config.json impactFeel.crackStages와 같아야 한다. */
  readonly crackStages: number;
  /** 해머 반경 가장자리 타일이 받는 피해 비율 (안쪽 1.0 → 가장자리 이 값). */
  readonly aoeMinDamageRatio: number;
  /** ChiselPower Lv.1 해머 타격 반경 (m). */
  readonly hammerBaseRadiusMeters: number;
  /** ChiselPower 1레벨마다 늘어나는 해머 반경 (m). */
  readonly hammerRadiusPerPowerLevel: number;
  readonly hammerMaxRadiusMeters: number;
  readonly zoneTuning: readonly CrustZoneTuning[];
}

const MATERIALS = Object.values(RawMaterialType) as string[];

export function parseVolcanicCrustConfig(raw: unknown): VolcanicCrustConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');
  const crackStages = Number(v.number(r.crackStages, 'crackStages', 2, 6));
  if (!Number.isInteger(crackStages)) v.issues.push('crackStages: 정수여야 합니다');
  const zoneTuning = v.array(r.zoneTuning, 'zoneTuning').map((item, i): CrustZoneTuning => {
    const path = `zoneTuning[${i}]`;
    const z = v.section(item, path);
    const drops = v.array(z.drops, `${path}.drops`).map((d, k): CrustDropConfig => {
      const dp = `${path}.drops[${k}]`;
      const o = v.section(d, dp);
      const materialType = v.string(o.materialType, `${dp}.materialType`);
      if (!MATERIALS.includes(materialType)) v.issues.push(`${dp}.materialType: 알 수 없는 원자재 ${materialType}`);
      if (materialType === RawMaterialType.PetrifiedPart) v.issues.push(`${dp}: 석화 파츠는 드롭이 아니라 파츠 노드가 맡는다`);
      const chance = v.number(o.chance, `${dp}.chance`, 0, 1);
      const minCount = Number(v.number(o.minCount, `${dp}.minCount`, 0, 99));
      const maxCount = Number(v.number(o.maxCount, `${dp}.maxCount`, 0, 99));
      const unitWeight = Number(v.number(o.unitWeight, `${dp}.unitWeight`, 1, 99));
      if (!Number.isInteger(minCount) || !Number.isInteger(maxCount) || !Number.isInteger(unitWeight)) v.issues.push(`${dp}: 수량·무게는 정수여야 합니다`);
      if (minCount > maxCount) v.issues.push(`${dp}: minCount ≤ maxCount여야 합니다`);
      return { materialType: materialType as RawMaterialTypeT, chance, minCount, maxCount, unitWeight };
    });
    return {
      zoneId: v.string(z.zoneId, `${path}.zoneId`),
      tileDurability: v.positive(z.tileDurability, `${path}.tileDurability`),
      drops,
    };
  });

  const config: VolcanicCrustConfig = {
    tileSizeMeters: v.number(r.tileSizeMeters, 'tileSizeMeters', 0.5, 4),
    crustThicknessMeters: v.number(r.crustThicknessMeters, 'crustThicknessMeters', 0.04, 1),
    crustTopOffsetMeters: v.number(r.crustTopOffsetMeters, 'crustTopOffsetMeters', 0, 0.3),
    purifiedOffsetMeters: v.number(r.purifiedOffsetMeters, 'purifiedOffsetMeters', 0, 0.3),
    hatchClearRadiusMeters: v.number(r.hatchClearRadiusMeters, 'hatchClearRadiusMeters', 0, 12),
    crackStages,
    aoeMinDamageRatio: v.number(r.aoeMinDamageRatio, 'aoeMinDamageRatio', 0, 1),
    hammerBaseRadiusMeters: v.positive(r.hammerBaseRadiusMeters, 'hammerBaseRadiusMeters'),
    hammerRadiusPerPowerLevel: v.number(r.hammerRadiusPerPowerLevel, 'hammerRadiusPerPowerLevel', 0, 1),
    hammerMaxRadiusMeters: v.positive(r.hammerMaxRadiusMeters, 'hammerMaxRadiusMeters'),
    zoneTuning,
  };

  // 교차 규칙
  if (config.purifiedOffsetMeters >= config.crustTopOffsetMeters) v.issues.push('purifiedOffsetMeters는 crustTopOffsetMeters보다 낮아야 합니다 (풀밭이 껍질 아래)');
  if (config.hammerBaseRadiusMeters > config.hammerMaxRadiusMeters) v.issues.push('hammerBaseRadiusMeters ≤ hammerMaxRadiusMeters여야 합니다');
  if (config.hammerBaseRadiusMeters < config.tileSizeMeters * 0.6) v.issues.push('hammerBaseRadiusMeters가 타일 한 변의 60%보다 작습니다 (한 방에 여러 타일을 때려야 합니다)');
  const ids = new Set<string>();
  for (const t of zoneTuning) {
    if (ids.has(t.zoneId)) v.issues.push(`zoneTuning.zoneId 중복: ${t.zoneId}`);
    ids.add(t.zoneId);
  }
  try {
    const zoneIds = loadExteriorZonesConfig().zones.map((z) => z.zoneId);
    for (const id of zoneIds) if (!ids.has(id)) v.issues.push(`zoneTuning에 외부 구역 ${id} 설정이 없습니다`);
    for (const id of ids) if (!zoneIds.includes(id)) v.issues.push(`zoneTuning의 ${id}는 exterior_zones.config.json에 없는 구역입니다`);
  } catch (error) {
    v.issues.push(`exterior_zones.config.json 교차 확인 실패: ${(error as Error).message}`);
  }
  try {
    const chiselStages = loadChiselHarvestConfig().impactFeel.crackStages;
    if (chiselStages !== config.crackStages) v.issues.push(`crackStages(${config.crackStages})가 chisel_harvest.config.json impactFeel.crackStages(${chiselStages})와 다릅니다`);
  } catch (error) {
    v.issues.push(`chisel_harvest.config.json 교차 확인 실패: ${(error as Error).message}`);
  }

  v.finish('volcanic_crust.config.json');
  return deepFreeze(config);
}

let cached: VolcanicCrustConfig | null = null;

export function loadVolcanicCrustConfig(): VolcanicCrustConfig {
  cached ??= parseVolcanicCrustConfig(rawCrust);
  return cached;
}

export function crustZoneTuning(config: VolcanicCrustConfig, zoneId: string): CrustZoneTuning {
  const found = config.zoneTuning.find((z) => z.zoneId === zoneId);
  if (!found) throw new Error(`바닥 껍질 구역 설정이 없습니다: ${zoneId}`);
  return found;
}
