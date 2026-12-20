/**
 * Step 6 벙커 2차 가공 공방 3종 설정 (processing_stations.config.json).
 * 명세 스키마(yieldFormula + stations[]) 그대로에, 연출 타이밍(spectacle)·호퍼·트레이·전력 서지·오디오 값을 덧붙였다.
 * 교차 검증:
 *  - yieldFormula가 stage1.balance.json의 RefineryYield 효과 수식(linearMultiplier 1 / 0.15)과 같은지
 *  - 설비 위치(우측 공방 x + localOffsetFromWorkshop)가 Step 5 격납고 받침대(workshopRight.pedestalZ)와 맞는지
 *  - 즉각 연출 2.2~2.6초, 연출 단계 시각이 사이클 안에 들어가는지, 설비끼리 받는 원석이 겹치지 않는지
 */
import { BULK_RAW_MATERIALS } from '../Enums/index.ts';
import type { ProcessedCurrencyType, RawMaterialType } from '../Enums/index.ts';
import { loadBunkerHangarConfig } from './BunkerHangarConfig.ts';
import type { BunkerHangarConfig, Vec3Tuple } from './BunkerHangarConfig.ts';
import { findUpgrade, loadStage1BalanceConfig } from './ConfigLoader.ts';
import type { Stage1BalanceConfig } from './ConfigSchema.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import rawProcessing from './processing_stations.config.json' with { type: 'json' };

/** 즉각 연출(첫 배치) 허용 범위: 명세 "2.2 ~ 2.6초 안에 즉시 배출". */
export const IMMEDIATE_CYCLE_RANGE_SEC: readonly [number, number] = Object.freeze([2.2, 2.6]);

/**
 * 설비 고유 연출 시간표 (사이클 시작 = 0초). 설비마다 같은 이름을 다른 장면에 쓴다:
 *  - 용광로: 레버 65° 0.3s → 0.8s까지 용융 주황 급상승(peak) → 0.8~1.3s 주형 쏟기(process) → 0.6s부터 1.6s 증기(vent) → 2.2s 배출 게이트
 *  - 열추출기: 버튼 0.06m 0.15s → 0.15~1.25s 프레스 압축(process) → 1.25s 임계(peak) = 배선 펄스·조명 서지(vent 0.6s) → 1.85s 열전지 배출
 *  - 화학 정제기: 노즐 90° 0.35s → 0.35~2.05s 액체 차오름·색 보간(process), 기포(vent 1.7s) → 2.05s 맑은 청록(peak) → 2.2s 카트리지 배출
 */
export interface StationSpectacleConfig {
  readonly actuatorTravelSec: number;
  /** 레버·노즐은 각도(도), 버튼은 눌림 거리(m). */
  readonly actuatorTravel: number;
  readonly processStartSec: number;
  readonly processEndSec: number;
  readonly peakSec: number;
  readonly ventStartSec: number;
  readonly ventDurationSec: number;
  readonly ejectStartSec: number;
  readonly idleColor: string;
  readonly peakColor: string;
  readonly peakEmissiveIntensity: number;
  /** 배출 직후 붉은 열기가 금속 광택으로 식는 시간 (0이면 식는 연출 없음). */
  readonly productCoolDurationSec: number;
}

export interface ProcessingStationConfig {
  readonly stationId: string;
  readonly displayName: string;
  readonly acceptedInputs: readonly RawMaterialType[];
  readonly rawUnitsPerBatch: number;
  readonly baseOutputPerBatch: number;
  readonly outputCurrency: ProcessedCurrencyType;
  readonly immediateCycleDurationSec: number;
  readonly backgroundCycleDurationSec: number;
  readonly maxTrayVisibleItems: number;
  readonly localOffsetFromWorkshop: Vec3Tuple;
  readonly spectacle: StationSpectacleConfig;
}

export interface ProcessingStationsConfig {
  readonly yieldUpgradeId: string;
  readonly yieldFormula: { readonly baseMultiplier: number; readonly factorPerLevel: number };
  readonly stations: readonly ProcessingStationConfig[];
  readonly hopper: {
    readonly dumpDurationSec: number;
    readonly crateTiltDeg: number;
    readonly grainCount: number;
    readonly rejectFlashColor: string;
    readonly rejectFlashDurationSec: number;
    readonly rejectFlashBlinks: number;
  };
  readonly tray: {
    readonly collectRadiusMeters: number;
    readonly magnetDurationSec: number;
    readonly itemDropDurationSec: number;
    readonly itemEjectIntervalSec: number;
  };
  readonly powerSurge: {
    readonly pulseTravelSec: number;
    readonly pulseWidth: number;
    readonly pulseGain: number;
    readonly lightMultiplier: number;
    readonly lightSurgeSec: number;
    readonly lightSettleSec: number;
    readonly backgroundPulseGain: number;
  };
  readonly audio: {
    readonly hopperGain: number;
    readonly furnaceGain: number;
    readonly thermalGain: number;
    readonly chemicalGain: number;
    readonly collectGain: number;
    readonly trayGain: number;
  };
}

/** 명세가 정한 설비 3종 ID (순서 = 우측 공방 받침대 순서). */
export const PROCESSING_STATION_IDS = Object.freeze(['furnace_caster', 'thermal_extractor', 'chemical_refiner'] as const);
export type ProcessingStationId = (typeof PROCESSING_STATION_IDS)[number];

type Json = unknown;
const HEX = /^#[0-9A-Fa-f]{6}$/;

export function parseProcessingStationsConfig(
  raw: Json,
  hangar: BunkerHangarConfig = loadBunkerHangarConfig(),
  balance: Stage1BalanceConfig = loadStage1BalanceConfig(),
): ProcessingStationsConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, 'processing_stations');
  v.literal(r.schemaVersion, 'schemaVersion', 1);
  const pos = (value: Json, path: string) => v.positive(value, path);
  const color = (value: Json, path: string) => {
    const s = v.string(value, path);
    if (s && !HEX.test(s)) v.issues.push(`${path}: #RRGGBB 색이어야 합니다 (현재 ${s})`);
    return s;
  };
  const material = (value: Json, path: string): RawMaterialType => {
    if (typeof value !== 'string' || !(BULK_RAW_MATERIALS as readonly string[]).includes(value)) {
      v.issues.push(`${path}: ${BULK_RAW_MATERIALS.join(' | ')} 중 하나여야 합니다 (석화 파츠는 가공 불가)`);
      return BULK_RAW_MATERIALS[0];
    }
    return value as RawMaterialType;
  };
  const vec3 = (value: Json, path: string): Vec3Tuple => {
    const a = v.array(value, path);
    if (a.length !== 3) v.issues.push(`${path}: [x, y, z] 세 값이어야 합니다`);
    return [v.number(a[0], `${path}[0]`), v.number(a[1], `${path}[1]`), v.number(a[2], `${path}[2]`)];
  };

  const yieldUpgradeId = v.string(r.yieldUpgradeId, 'yieldUpgradeId');
  const yf = v.section(r.yieldFormula, 'yieldFormula');
  const yieldFormula = {
    baseMultiplier: pos(yf.baseMultiplier, 'yieldFormula.baseMultiplier'),
    factorPerLevel: v.number(yf.factorPerLevel, 'yieldFormula.factorPerLevel', 0, 10),
  };

  const stations = v.array(r.stations, 'stations').map((item, i): ProcessingStationConfig => {
    const path = `stations[${i}]`;
    const o = v.section(item, path);
    const sp = v.section(o.spectacle, `${path}.spectacle`);
    const spectacle: StationSpectacleConfig = {
      actuatorTravelSec: pos(sp.actuatorTravelSec, `${path}.spectacle.actuatorTravelSec`),
      actuatorTravel: pos(sp.actuatorTravel, `${path}.spectacle.actuatorTravel`),
      processStartSec: v.number(sp.processStartSec, `${path}.spectacle.processStartSec`, 0),
      processEndSec: pos(sp.processEndSec, `${path}.spectacle.processEndSec`),
      peakSec: pos(sp.peakSec, `${path}.spectacle.peakSec`),
      ventStartSec: v.number(sp.ventStartSec, `${path}.spectacle.ventStartSec`, 0),
      ventDurationSec: pos(sp.ventDurationSec, `${path}.spectacle.ventDurationSec`),
      ejectStartSec: pos(sp.ejectStartSec, `${path}.spectacle.ejectStartSec`),
      idleColor: color(sp.idleColor, `${path}.spectacle.idleColor`),
      peakColor: color(sp.peakColor, `${path}.spectacle.peakColor`),
      peakEmissiveIntensity: v.number(sp.peakEmissiveIntensity, `${path}.spectacle.peakEmissiveIntensity`, 0, 50),
      productCoolDurationSec: v.number(sp.productCoolDurationSec, `${path}.spectacle.productCoolDurationSec`, 0, 60),
    };
    const st: ProcessingStationConfig = {
      stationId: v.string(o.stationId, `${path}.stationId`),
      displayName: v.string(o.displayName, `${path}.displayName`),
      acceptedInputs: v.array(o.acceptedInputs, `${path}.acceptedInputs`).map((m, j) => material(m, `${path}.acceptedInputs[${j}]`)),
      rawUnitsPerBatch: Math.round(v.number(o.rawUnitsPerBatch, `${path}.rawUnitsPerBatch`, 1, 100)),
      baseOutputPerBatch: pos(o.baseOutputPerBatch, `${path}.baseOutputPerBatch`),
      outputCurrency: v.currency(o.outputCurrency, `${path}.outputCurrency`),
      immediateCycleDurationSec: v.number(o.immediateCycleDurationSec, `${path}.immediateCycleDurationSec`, IMMEDIATE_CYCLE_RANGE_SEC[0], IMMEDIATE_CYCLE_RANGE_SEC[1]),
      backgroundCycleDurationSec: pos(o.backgroundCycleDurationSec, `${path}.backgroundCycleDurationSec`),
      maxTrayVisibleItems: Math.round(v.number(o.maxTrayVisibleItems, `${path}.maxTrayVisibleItems`, 1, 64)),
      localOffsetFromWorkshop: vec3(o.localOffsetFromWorkshop, `${path}.localOffsetFromWorkshop`),
      spectacle,
    };
    if (st.acceptedInputs.length === 0) v.issues.push(`${path}.acceptedInputs: 최소 1종이 필요합니다`);
    if (!Number.isInteger(v.number(o.rawUnitsPerBatch, `${path}.rawUnitsPerBatch`))) v.issues.push(`${path}.rawUnitsPerBatch: 정수여야 합니다`);
    const T = st.immediateCycleDurationSec;
    const s = spectacle;
    if (s.actuatorTravelSec >= T) v.issues.push(`${path}: 액추에이터 동작(${s.actuatorTravelSec}s)이 사이클보다 깁니다`);
    if (s.processStartSec >= s.processEndSec || s.processEndSec > T) v.issues.push(`${path}: 공정 구간 ${s.processStartSec}~${s.processEndSec}s가 0~${T}s 안의 순서가 아닙니다`);
    if (s.peakSec > T || s.ventStartSec + s.ventDurationSec > T + 1e-9) v.issues.push(`${path}: 정점·분출 연출이 사이클(${T}s) 밖으로 나갑니다`);
    if (s.ejectStartSec <= s.actuatorTravelSec || s.ejectStartSec >= T) v.issues.push(`${path}: 배출 시작(${s.ejectStartSec}s)은 액추에이터 뒤·사이클 끝 전이어야 합니다`);
    return st;
  });

  const ho = v.section(r.hopper, 'hopper');
  const hopper = {
    dumpDurationSec: pos(ho.dumpDurationSec, 'hopper.dumpDurationSec'),
    crateTiltDeg: v.number(ho.crateTiltDeg, 'hopper.crateTiltDeg', 30, 180),
    grainCount: Math.round(v.number(ho.grainCount, 'hopper.grainCount', 1, 64)),
    rejectFlashColor: color(ho.rejectFlashColor, 'hopper.rejectFlashColor'),
    rejectFlashDurationSec: pos(ho.rejectFlashDurationSec, 'hopper.rejectFlashDurationSec'),
    rejectFlashBlinks: Math.round(v.number(ho.rejectFlashBlinks, 'hopper.rejectFlashBlinks', 1, 10)),
  };
  const tr = v.section(r.tray, 'tray');
  const tray = {
    collectRadiusMeters: pos(tr.collectRadiusMeters, 'tray.collectRadiusMeters'),
    magnetDurationSec: pos(tr.magnetDurationSec, 'tray.magnetDurationSec'),
    itemDropDurationSec: pos(tr.itemDropDurationSec, 'tray.itemDropDurationSec'),
    itemEjectIntervalSec: v.number(tr.itemEjectIntervalSec, 'tray.itemEjectIntervalSec', 0, 2),
  };
  const ps = v.section(r.powerSurge, 'powerSurge');
  const powerSurge = {
    pulseTravelSec: pos(ps.pulseTravelSec, 'powerSurge.pulseTravelSec'),
    pulseWidth: v.number(ps.pulseWidth, 'powerSurge.pulseWidth', 0.001, 1),
    pulseGain: v.number(ps.pulseGain, 'powerSurge.pulseGain', 0, 50),
    lightMultiplier: v.number(ps.lightMultiplier, 'powerSurge.lightMultiplier', 1, 5),
    lightSurgeSec: pos(ps.lightSurgeSec, 'powerSurge.lightSurgeSec'),
    lightSettleSec: pos(ps.lightSettleSec, 'powerSurge.lightSettleSec'),
    backgroundPulseGain: v.number(ps.backgroundPulseGain, 'powerSurge.backgroundPulseGain', 0, 50),
  };
  const au = v.section(r.audio, 'audio');
  const gain = (value: Json, path: string) => v.number(value, path, 0, 1);
  const audio = {
    hopperGain: gain(au.hopperGain, 'audio.hopperGain'),
    furnaceGain: gain(au.furnaceGain, 'audio.furnaceGain'),
    thermalGain: gain(au.thermalGain, 'audio.thermalGain'),
    chemicalGain: gain(au.chemicalGain, 'audio.chemicalGain'),
    collectGain: gain(au.collectGain, 'audio.collectGain'),
    trayGain: gain(au.trayGain, 'audio.trayGain'),
  };

  // ── 교차 규칙 ──
  const ids = stations.map((s) => s.stationId);
  if (ids.join() !== PROCESSING_STATION_IDS.join()) v.issues.push(`stations: ${PROCESSING_STATION_IDS.join(', ')} 3종이 이 순서로 있어야 합니다 (현재 ${ids.join(', ')})`);
  const currencies = new Set(stations.map((s) => s.outputCurrency));
  if (currencies.size !== stations.length) v.issues.push('stations: 설비마다 다른 가공 재화를 만들어야 합니다');
  const seenInputs = new Map<RawMaterialType, string>();
  for (const s of stations) {
    for (const m of s.acceptedInputs) {
      const owner = seenInputs.get(m);
      if (owner && owner !== s.stationId) v.issues.push(`${m}: ${owner}와 ${s.stationId} 두 설비가 같은 원석을 받습니다`);
      seenInputs.set(m, s.stationId);
    }
  }
  // 원본 수식과 RefineryYield 업그레이드 효과 수식 일치
  try {
    const upgrade = findUpgrade(balance, yieldUpgradeId);
    const f = upgrade.effectFormula;
    if (f.kind !== 'linearMultiplier' || f.baseValue !== yieldFormula.baseMultiplier || f.factorPerLevel !== yieldFormula.factorPerLevel) {
      v.issues.push(`yieldFormula(${yieldFormula.baseMultiplier} / ${yieldFormula.factorPerLevel})가 ${yieldUpgradeId} 효과 수식과 다릅니다`);
    }
  } catch (error) {
    v.issues.push(`yieldUpgradeId: ${(error as Error).message}`);
  }
  // Step 5 우측 공방 받침대와 위치 일치 (공방 기준점 = workshopRight.x, z 0)
  const wr = hangar.layout.workshopRight;
  stations.forEach((s, i) => {
    const z = s.localOffsetFromWorkshop[2];
    if (Math.abs(z - (wr.pedestalZ[i] ?? NaN)) > 1e-9) v.issues.push(`stations[${i}].localOffsetFromWorkshop z(${z}) ≠ 격납고 받침대 pedestalZ[${i}](${wr.pedestalZ[i]})`);
    if (Math.abs(s.localOffsetFromWorkshop[0]) > 1e-9 || Math.abs(s.localOffsetFromWorkshop[1]) > 1e-9) v.issues.push(`stations[${i}].localOffsetFromWorkshop: 받침대 위(x·y 오프셋 0)에 서야 합니다`);
  });
  if (tray.collectRadiusMeters >= hangar.humanRig.interaction.reachMeters) v.issues.push('tray.collectRadiusMeters는 시선 상호작용 거리보다 짧아야 합니다');

  v.finish('processing_stations.config.json');
  return deepFreeze({ yieldUpgradeId, yieldFormula, stations, hopper, tray, powerSurge, audio });
}

let cached: ProcessingStationsConfig | null = null;

export function loadProcessingStationsConfig(): ProcessingStationsConfig {
  cached ??= parseProcessingStationsConfig(rawProcessing);
  return cached;
}

export function findStationConfig(config: ProcessingStationsConfig, stationId: string): ProcessingStationConfig {
  const station = config.stations.find((s) => s.stationId === stationId);
  if (!station) throw new Error(`가공 설비 설정이 없습니다: ${stationId}`);
  return station;
}
