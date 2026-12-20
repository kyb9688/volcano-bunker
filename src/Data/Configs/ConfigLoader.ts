import type { Stage1BalanceConfig, UpgradeConfig, UpgradeCostConfig, ZoneConfig } from './ConfigSchema.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import rawStage1Balance from './stage1.balance.json' with { type: 'json' };

export { ConfigValidationError } from './ConfigValidator.ts';

type Json = unknown;

function parseZones(v: ConfigValidator, value: Json): ZoneConfig[] {
  const zones = v.array(value, 'zones').map((item, i): ZoneConfig => {
    const path = `zones[${i}]`;
    const o = v.section(item, path);
    return {
      id: v.string(o.id, `${path}.id`),
      displayName: v.string(o.displayName, `${path}.displayName`),
      startDistanceM: v.number(o.startDistanceM, `${path}.startDistanceM`, 0),
      endDistanceM: v.number(o.endDistanceM, `${path}.endDistanceM`, 0),
      heatMultiplier: v.number(o.heatMultiplier, `${path}.heatMultiplier`, 0),
    };
  });
  if (zones.length === 0) v.issues.push('zones: 최소 1개 구역이 필요합니다');
  zones.forEach((zone, i) => {
    if (zone.endDistanceM <= zone.startDistanceM) v.issues.push(`zones[${i}]: endDistanceM은 startDistanceM보다 커야 합니다`);
    if (i > 0 && zone.startDistanceM !== zones[i - 1].endDistanceM) {
      v.issues.push(`zones[${i}]: 앞 구역 끝(${zones[i - 1].endDistanceM}m)과 이어져야 합니다 (현재 ${zone.startDistanceM}m)`);
    }
  });
  return zones;
}

function parseUpgrades(v: ConfigValidator, value: Json): UpgradeConfig[] {
  const seen = new Set<string>();
  return v.array(value, 'upgrades').map((item, i): UpgradeConfig => {
    const path = `upgrades[${i}]`;
    const o = v.section(item, path);
    const id = v.string(o.id, `${path}.id`);
    if (seen.has(id)) v.issues.push(`${path}.id: 중복된 업그레이드 ID '${id}'`);
    seen.add(id);
    const costs = v.array(o.costs, `${path}.costs`).map((cost, j): UpgradeCostConfig => {
      const cp = `${path}.costs[${j}]`;
      const co = v.section(cost, cp);
      const formula = v.formula(co.formula, `${cp}.formula`);
      if (formula.kind !== 'exponentialCost') v.issues.push(`${cp}.formula: 비용은 exponentialCost 수식이어야 합니다`);
      return { currency: v.currency(co.currency, `${cp}.currency`), formula };
    });
    if (costs.length === 0) v.issues.push(`${path}.costs: 비용이 최소 1개 필요합니다`);
    return {
      id,
      displayName: v.string(o.displayName, `${path}.displayName`),
      effectKey: v.string(o.effectKey, `${path}.effectKey`),
      effectFormula: v.formula(o.effectFormula, `${path}.effectFormula`),
      costs,
      provisional: v.boolean(o.provisional, `${path}.provisional`),
      ...(o.maxLevel !== undefined ? { maxLevel: v.number(o.maxLevel, `${path}.maxLevel`, 1) } : {}),
      ...(o.visualTierLevels !== undefined
        ? {
            visualTierLevels: v
              .array(o.visualTierLevels, `${path}.visualTierLevels`)
              .map((lv, k) => v.number(lv, `${path}.visualTierLevels[${k}]`, 1)),
          }
        : {}),
      ...(o.provisionalNote !== undefined ? { provisionalNote: v.string(o.provisionalNote, `${path}.provisionalNote`) } : {}),
    };
  });
}

/** JSON 원본을 검증해 강타입 설정으로 바꾼다. 문제가 하나라도 있으면 전부 모아서 던진다. */
export function parseStage1BalanceConfig(raw: unknown): Stage1BalanceConfig {
  const v = new ConfigValidator();
  const root = v.section(raw, '(root)');
  v.literal(root.schemaVersion, 'schemaVersion', 1);
  const recovery = v.section(root.recovery, 'recovery');
  const gauge = v.section(root.gauge, 'gauge');
  const config: Stage1BalanceConfig = {
    schemaVersion: 1,
    recovery: {
      emergencyLossRatio: v.number(recovery.emergencyLossRatio, 'recovery.emergencyLossRatio', 0, 1),
      decontaminationDurationSec: v.number(recovery.decontaminationDurationSec, 'recovery.decontaminationDurationSec', 0),
    },
    gauge: { warningThresholdRatio: v.number(gauge.warningThresholdRatio, 'gauge.warningThresholdRatio', 0, 1) },
    zones: parseZones(v, root.zones),
    upgrades: parseUpgrades(v, root.upgrades),
  };
  v.finish('stage1.balance.json');
  return deepFreeze(config);
}

let cached: Stage1BalanceConfig | null = null;

/** 기본 1단계 밸런스 설정 (stage1.balance.json)을 검증해 불러온다. */
export function loadStage1BalanceConfig(): Stage1BalanceConfig {
  cached ??= parseStage1BalanceConfig(rawStage1Balance);
  return cached;
}

export function findUpgrade(config: Stage1BalanceConfig, upgradeId: string): UpgradeConfig {
  const upgrade = config.upgrades.find((u) => u.id === upgradeId);
  if (!upgrade) throw new Error(`업그레이드 설정이 없습니다: ${upgradeId}`);
  return upgrade;
}

export function findZoneAtDistance(config: Stage1BalanceConfig, distanceM: number): ZoneConfig {
  const zones = config.zones;
  const zone = zones.find((z) => distanceM >= z.startDistanceM && distanceM < z.endDistanceM);
  if (zone) return zone;
  return distanceM < zones[0].startDistanceM ? zones[0] : zones[zones.length - 1];
}

/** 가장 뜨거운 구역의 열기 배율 (FPV 열기 연출 강도의 정규화 기준). */
export function maxZoneHeatMultiplier(config: Stage1BalanceConfig): number {
  return Math.max(...config.zones.map((z) => z.heatMultiplier));
}
