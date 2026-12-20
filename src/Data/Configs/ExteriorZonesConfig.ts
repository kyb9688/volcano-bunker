import { GAUGE_WARNING_RATIO } from '../../Core/Contracts/IGaugeSystem.ts';
import { findUpgrade, loadStage1BalanceConfig } from './ConfigLoader.ts';
import type { Stage1BalanceConfig } from './ConfigSchema.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadVolcanicNodesConfig } from './VolcanicNodeConfig.ts';
import type { VolcanicNodesConfig } from './VolcanicNodeConfig.ts';
import rawZones from './exterior_zones.config.json' with { type: 'json' };

/** Step 4 외부 화산 3개 서브존 + 생존 게이지 수식 파라미터 (exterior_zones.config.json). */
export interface GaugeFormulaParams {
  readonly baseMaxGauge: number;
  readonly baseDrainPerSec: number;
  readonly actionHeatCostPerStrike: number;
  readonly heatDecayPerSec: number;
  readonly heatToDrainMultiplier: number;
  readonly coolantRestoreRatio: number;
  readonly coolantHeatClearRatio: number;
  readonly warningThresholdRatio: number;
  readonly emergencyCargoLossRatio: number;
}

export interface ReturnSequenceConfig {
  readonly hatchTriggerRadiusMeters: number;
  readonly normalDeconDurationSec: number;
  readonly emergencyStaticDurationSec: number;
  /** 긴급 회수 뒤 벙커 화면 복구 리포트 표시 시간. */
  readonly recoveryReportDurationSec: number;
  /** 해치 센서가 다시 귀환을 받으려면 드론이 이만큼 멀어져야 한다 (출격 직후 오작동 방지). */
  readonly hatchRearmDistanceMeters: number;
  /** 센서 교차 판정을 현재 위치로 다시 확인할 때 더하는 여유 (드론 캡슐 반경 이상). */
  readonly sensorPositionMarginMeters: number;
  /** 제염 시퀀스 동안 드론이 해치 속으로 내려가는 깊이. */
  readonly deconDescentMeters: number;
  readonly coolantFrostDurationSec: number;
  readonly lowGaugeBeepIntervalSec: number;
}

export interface ScannerConfig {
  readonly baseScanRadiusMeters: number;
  readonly pulseExpandDurationSec: number;
  readonly pingHighlightDurationSec: number;
  readonly cooldownSec: number;
}

export interface TerrainConfig {
  /** 지표 미세 기복의 최고-최저 차 (Step 2 카메라 댐핑 범위 0.14m 이하). */
  readonly maxReliefMeters: number;
  readonly reliefWavelengthMeters: number;
  /** 해치 주변 평탄 반경 (착륙 패드). */
  readonly hatchFlatRadiusMeters: number;
  readonly backWallZ: number;
  readonly rearBoundaryZ: number;
  /** Step 5: 벙커 격납고 외곽 반폭(벽 두께 포함). 뒤 경계 둔덕은 이 폭만큼 비워 격납고 입구 벽과 맞닿는다. */
  readonly bunkerFootprintHalfWidthMeters: number;
  readonly ridgeHeightMeters: number;
  /** 벙커 → 160m 중앙 개척로 (노드를 두지 않는 폭의 절반). */
  readonly clearLaneHalfWidthMeters: number;
  readonly nodeMinSpacingMeters: number;
  readonly partClearRadiusMeters: number;
  readonly zoneEdgeMarginMeters: number;
}

export interface LandmarksConfig {
  readonly bunkerAntennaZ: number;
  /** Step 5: 안테나 탑이 서는 높이 = 격납고 지붕 윗면. */
  readonly bunkerAntennaBaseY: number;
  readonly bunkerAntennaHeightMeters: number;
  readonly beaconBlinkHz: number;
  readonly pylonZ: number;
  readonly pylonHeightMeters: number;
  readonly calderaZ: number;
}

export interface ExteriorZoneConfig {
  readonly zoneId: string;
  readonly displayName: string;
  /** 해치에서 −Z 방향으로 잰 거리 [시작, 끝] (m). 월드 z = −거리. */
  readonly zRangeMeters: readonly [number, number];
  readonly halfWidthMeters: number;
  readonly zoneHeatMultiplier: number;
  readonly ambientHeatVfxIntensity: number;
  /** 노드 종류 → 배치 개수. */
  readonly nodeDistribution: Readonly<Record<string, number>>;
}

export interface ExteriorZonesConfig {
  readonly gaugeFormulaParams: GaugeFormulaParams;
  readonly returnSequence: ReturnSequenceConfig;
  readonly scanner: ScannerConfig;
  readonly terrain: TerrainConfig;
  readonly landmarks: LandmarksConfig;
  readonly zones: readonly ExteriorZoneConfig[];
}

export function parseExteriorZonesConfig(
  raw: unknown,
  balance: Stage1BalanceConfig = loadStage1BalanceConfig(),
  nodes: VolcanicNodesConfig = loadVolcanicNodesConfig(),
): ExteriorZonesConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');

  const g = v.section(r.gaugeFormulaParams, 'gaugeFormulaParams');
  const ratio = (value: unknown, path: string) => v.number(value, `gaugeFormulaParams.${path}`, 0, 1);
  const gaugeFormulaParams: GaugeFormulaParams = {
    baseMaxGauge: v.positive(g.baseMaxGauge, 'gaugeFormulaParams.baseMaxGauge'),
    baseDrainPerSec: v.positive(g.baseDrainPerSec, 'gaugeFormulaParams.baseDrainPerSec'),
    actionHeatCostPerStrike: v.number(g.actionHeatCostPerStrike, 'gaugeFormulaParams.actionHeatCostPerStrike', 0, 100),
    heatDecayPerSec: v.number(g.heatDecayPerSec, 'gaugeFormulaParams.heatDecayPerSec', 0, 100),
    heatToDrainMultiplier: v.number(g.heatToDrainMultiplier, 'gaugeFormulaParams.heatToDrainMultiplier', 0, 10),
    coolantRestoreRatio: ratio(g.coolantRestoreRatio, 'coolantRestoreRatio'),
    coolantHeatClearRatio: ratio(g.coolantHeatClearRatio, 'coolantHeatClearRatio'),
    warningThresholdRatio: ratio(g.warningThresholdRatio, 'warningThresholdRatio'),
    emergencyCargoLossRatio: ratio(g.emergencyCargoLossRatio, 'emergencyCargoLossRatio'),
  };

  const s = v.section(r.returnSequence, 'returnSequence');
  const returnSequence: ReturnSequenceConfig = {
    hatchTriggerRadiusMeters: v.number(s.hatchTriggerRadiusMeters, 'returnSequence.hatchTriggerRadiusMeters', 0.5, 5),
    normalDeconDurationSec: v.number(s.normalDeconDurationSec, 'returnSequence.normalDeconDurationSec', 0.1, 10),
    emergencyStaticDurationSec: v.number(s.emergencyStaticDurationSec, 'returnSequence.emergencyStaticDurationSec', 0.1, 10),
    recoveryReportDurationSec: v.number(s.recoveryReportDurationSec, 'returnSequence.recoveryReportDurationSec', 0.5, 20),
    hatchRearmDistanceMeters: v.number(s.hatchRearmDistanceMeters, 'returnSequence.hatchRearmDistanceMeters', 0, 20),
    sensorPositionMarginMeters: v.number(s.sensorPositionMarginMeters, 'returnSequence.sensorPositionMarginMeters', 0.1, 2),
    deconDescentMeters: v.number(s.deconDescentMeters, 'returnSequence.deconDescentMeters', 0, 2),
    coolantFrostDurationSec: v.number(s.coolantFrostDurationSec, 'returnSequence.coolantFrostDurationSec', 0.1, 5),
    lowGaugeBeepIntervalSec: v.number(s.lowGaugeBeepIntervalSec, 'returnSequence.lowGaugeBeepIntervalSec', 0.2, 5),
  };

  const sc = v.section(r.scanner, 'scanner');
  const scanner: ScannerConfig = {
    baseScanRadiusMeters: v.positive(sc.baseScanRadiusMeters, 'scanner.baseScanRadiusMeters'),
    pulseExpandDurationSec: v.positive(sc.pulseExpandDurationSec, 'scanner.pulseExpandDurationSec'),
    pingHighlightDurationSec: v.positive(sc.pingHighlightDurationSec, 'scanner.pingHighlightDurationSec'),
    cooldownSec: v.number(sc.cooldownSec, 'scanner.cooldownSec', 0, 60),
  };

  const t = v.section(r.terrain, 'terrain');
  const terrain: TerrainConfig = {
    maxReliefMeters: v.number(t.maxReliefMeters, 'terrain.maxReliefMeters', 0, 0.14),
    reliefWavelengthMeters: v.positive(t.reliefWavelengthMeters, 'terrain.reliefWavelengthMeters'),
    hatchFlatRadiusMeters: v.number(t.hatchFlatRadiusMeters, 'terrain.hatchFlatRadiusMeters', 0, 20),
    backWallZ: v.number(t.backWallZ, 'terrain.backWallZ'),
    rearBoundaryZ: v.number(t.rearBoundaryZ, 'terrain.rearBoundaryZ', 0),
    bunkerFootprintHalfWidthMeters: v.number(t.bunkerFootprintHalfWidthMeters, 'terrain.bunkerFootprintHalfWidthMeters', 1, 60),
    ridgeHeightMeters: v.positive(t.ridgeHeightMeters, 'terrain.ridgeHeightMeters'),
    clearLaneHalfWidthMeters: v.number(t.clearLaneHalfWidthMeters, 'terrain.clearLaneHalfWidthMeters', 0, 10),
    nodeMinSpacingMeters: v.positive(t.nodeMinSpacingMeters, 'terrain.nodeMinSpacingMeters'),
    partClearRadiusMeters: v.number(t.partClearRadiusMeters, 'terrain.partClearRadiusMeters', 0, 20),
    zoneEdgeMarginMeters: v.number(t.zoneEdgeMarginMeters, 'terrain.zoneEdgeMarginMeters', 0, 20),
  };

  const l = v.section(r.landmarks, 'landmarks');
  const landmarks: LandmarksConfig = {
    bunkerAntennaZ: v.number(l.bunkerAntennaZ, 'landmarks.bunkerAntennaZ'),
    bunkerAntennaBaseY: v.number(l.bunkerAntennaBaseY, 'landmarks.bunkerAntennaBaseY', 0, 100),
    bunkerAntennaHeightMeters: v.positive(l.bunkerAntennaHeightMeters, 'landmarks.bunkerAntennaHeightMeters'),
    beaconBlinkHz: v.positive(l.beaconBlinkHz, 'landmarks.beaconBlinkHz'),
    pylonZ: v.number(l.pylonZ, 'landmarks.pylonZ'),
    pylonHeightMeters: v.positive(l.pylonHeightMeters, 'landmarks.pylonHeightMeters'),
    calderaZ: v.number(l.calderaZ, 'landmarks.calderaZ'),
  };

  const nodeTypeIds = new Set(nodes.nodes.map((n) => n.nodeTypeId));
  const zones = v.array(r.zones, 'zones').map((item, i): ExteriorZoneConfig => {
    const path = `zones[${i}]`;
    const z = v.section(item, path);
    const dist = v.section(z.nodeDistribution, `${path}.nodeDistribution`);
    const nodeDistribution: Record<string, number> = {};
    for (const [typeId, count] of Object.entries(dist)) {
      if (!nodeTypeIds.has(typeId)) v.issues.push(`${path}.nodeDistribution: volcanic_nodes.config.json에 없는 노드 종류 ${typeId}`);
      const n = v.number(count, `${path}.nodeDistribution.${typeId}`, 0, 500);
      if (!Number.isInteger(n)) v.issues.push(`${path}.nodeDistribution.${typeId}: 정수여야 합니다`);
      nodeDistribution[typeId] = n;
    }
    return {
      zoneId: v.string(z.zoneId, `${path}.zoneId`),
      displayName: v.string(z.displayName, `${path}.displayName`),
      zRangeMeters: v.range(z.zRangeMeters, `${path}.zRangeMeters`),
      halfWidthMeters: v.positive(z.halfWidthMeters, `${path}.halfWidthMeters`),
      zoneHeatMultiplier: v.number(z.zoneHeatMultiplier, `${path}.zoneHeatMultiplier`, 0, 20),
      ambientHeatVfxIntensity: v.number(z.ambientHeatVfxIntensity, `${path}.ambientHeatVfxIntensity`, 0, 1),
      nodeDistribution,
    };
  });

  // ── 교차 규칙 ──
  if (zones.length === 0) v.issues.push('zones: 최소 1개 구역이 필요합니다');
  zones.forEach((zone, i) => {
    if (i === 0 && zone.zRangeMeters[0] !== 0) v.issues.push(`zones[0]: 벙커 해치(0m)에서 시작해야 합니다`);
    if (i > 0 && zone.zRangeMeters[0] !== zones[i - 1].zRangeMeters[1]) v.issues.push(`zones[${i}]: 앞 구역 끝과 이어져야 합니다 (수평 전진 개척, 빈틈 금지)`);
    if (i > 0 && zone.zoneHeatMultiplier < zones[i - 1].zoneHeatMultiplier) v.issues.push(`zones[${i}]: 안쪽 구역일수록 열기 배율이 같거나 커야 합니다`);
    // Step 1 밸런스 파일의 구역 정의와 같은 값이어야 한다 (한 숫자는 한 곳에서만 의미를 가진다)
    const b = balance.zones[i];
    if (!b) v.issues.push(`zones[${i}]: stage1.balance.json에 대응 구역이 없습니다`);
    else {
      if (b.heatMultiplier !== zone.zoneHeatMultiplier) v.issues.push(`zones[${i}].zoneHeatMultiplier(${zone.zoneHeatMultiplier}) ≠ 밸런스 ${b.id}.heatMultiplier(${b.heatMultiplier})`);
      if (b.startDistanceM !== zone.zRangeMeters[0] || b.endDistanceM !== zone.zRangeMeters[1]) v.issues.push(`zones[${i}].zRangeMeters ≠ 밸런스 ${b.id} 거리`);
    }
  });
  if (zones.length !== balance.zones.length) v.issues.push(`구역 수(${zones.length})가 stage1.balance.json(${balance.zones.length})과 다릅니다`);
  const last = zones.at(-1);
  if (last && -last.zRangeMeters[1] <= terrain.backWallZ) v.issues.push(`terrain.backWallZ(${terrain.backWallZ})는 마지막 구역 끝(−${last.zRangeMeters[1]}m)보다 뒤(더 큰 z)에 있어서는 안 됩니다`);
  if (gaugeFormulaParams.warningThresholdRatio !== GAUGE_WARNING_RATIO) v.issues.push(`warningThresholdRatio ≠ IGaugeSystem.GAUGE_WARNING_RATIO(${GAUGE_WARNING_RATIO})`);
  if (gaugeFormulaParams.warningThresholdRatio !== balance.gauge.warningThresholdRatio) v.issues.push('warningThresholdRatio ≠ stage1.balance.json gauge.warningThresholdRatio');
  if (gaugeFormulaParams.emergencyCargoLossRatio !== balance.recovery.emergencyLossRatio) v.issues.push('emergencyCargoLossRatio ≠ stage1.balance.json recovery.emergencyLossRatio');
  if (returnSequence.normalDeconDurationSec !== balance.recovery.decontaminationDurationSec) v.issues.push('normalDeconDurationSec ≠ stage1.balance.json recovery.decontaminationDurationSec');
  const battery = findUpgrade(balance, 'DroneBatteryMax').effectFormula;
  if (battery.kind !== 'linearMultiplier' || battery.baseValue !== gaugeFormulaParams.baseMaxGauge) v.issues.push('baseMaxGauge ≠ DroneBatteryMax 수식 baseValue');
  const scan = findUpgrade(balance, 'PartScannerRange').effectFormula;
  if (scan.kind !== 'additiveStep' || scan.baseValue !== scanner.baseScanRadiusMeters) v.issues.push('scanner.baseScanRadiusMeters ≠ PartScannerRange 수식 baseValue');

  v.finish('exterior_zones.config.json');
  return deepFreeze({ gaugeFormulaParams, returnSequence, scanner, terrain, landmarks, zones });
}

let cached: ExteriorZonesConfig | null = null;

export function loadExteriorZonesConfig(): ExteriorZonesConfig {
  cached ??= parseExteriorZonesConfig(rawZones);
  return cached;
}

/** 해치에서 −Z로 잰 거리(m)의 구역. 범위 밖이면 가장 가까운 구역. */
export function exteriorZoneAtDistance(config: ExteriorZonesConfig, distanceM: number): ExteriorZoneConfig {
  for (const zone of config.zones) if (distanceM >= zone.zRangeMeters[0] && distanceM < zone.zRangeMeters[1]) return zone;
  return distanceM < config.zones[0].zRangeMeters[0] ? config.zones[0] : config.zones[config.zones.length - 1];
}

export function findExteriorZone(config: ExteriorZonesConfig, zoneId: string): ExteriorZoneConfig {
  const zone = config.zones.find((z) => z.zoneId === zoneId);
  if (!zone) throw new Error(`외부 구역이 없습니다: ${zoneId}`);
  return zone;
}
