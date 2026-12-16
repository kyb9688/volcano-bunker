/**
 * Step 7 파츠 복원대(10초 수동 박리 의식) + 중앙 엑소슈트 조립 도크 물리 장착 설정 (part_restoration.config.json).
 * 명세 스키마(bench / powerTest / assemblyDock) 그대로에, 연출·조작 값(작업대 방향·바이스·턴테이블·노즐·청크 질량·
 * 홀로그램·정비 암 관절 길이·오디오 세기)을 덧붙였다. 런타임 코드는 숫자를 직접 쓰지 않고 모두 여기서 읽는다.
 * 교차 검증:
 *  - partSlots가 파츠 5종을 정확히 한 번씩 덮고, totalRequiredParts가 파츠 수(5)와 같은지
 *  - 자동 마무리 임계 비율이 (0, 1] 안이고, 청크 수로 셌을 때 마지막 1개 이상이 실제로 "자동" 탈락하는지
 *  - 임펄스 최소 ≤ 최대, 페이드 아웃이 청크 수명 안에 들어가는지
 *  - 정비 암 두 마디 길이로 모든 슬롯에 손이 닿는지 (2관절 IK 도달 범위)
 */
import { ALL_EXOSUIT_PARTS } from '../Enums/index.ts';
import type { ExosuitPartId } from '../Enums/index.ts';
import type { Vec3Tuple } from './BunkerHangarConfig.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import rawRestoration from './part_restoration.config.json' with { type: 'json' };

export interface RestorationBenchConfig {
  readonly cameraFocusDurationSec: number;
  /** 턴테이블 윗면 중심 기준, 작업대 로컬(+z = 작업대 앞면 = 사람 쪽) 카메라 위치. */
  readonly cameraFocusOffset: Vec3Tuple;
  readonly turntableRotateSpeedRadPerSec: number;
  readonly crustChunkCount: number;
  readonly stripHeatDwellSec: number;
  readonly autoFinishStrippedRatio: number;
  readonly nozzleBrushRadiusMeters: number;
  readonly chunkDetachImpulseMin: number;
  readonly chunkDetachImpulseMax: number;
  readonly chunkLifetimeSec: number;
  /** 작업대 앞면(로컬 +z)이 격납고 중앙(월드 +x)을 보도록 돌리는 각도. */
  readonly benchYawDeg: number;
  readonly cameraFocusFovDeg: number;
  /** 포커스 카메라가 바라보는 점: 턴테이블 윗면 중심 위 높이. */
  readonly cameraLookHeightMeters: number;
  readonly viseClampDurationSec: number;
  readonly viseOpenHalfGapMeters: number;
  readonly viseGripMarginMeters: number;
  readonly turntableRadiusMeters: number;
  readonly turntableHeightMeters: number;
  readonly rightDragRadPerPixel: number;
  /** 작업대 위에서 파츠 가장 긴 변을 이 길이로 맞춘다 (도크 장착 크기 → 작업대 크기). */
  readonly partBenchFitMeters: number;
  /** 피보나치 구면 16청크가 표면을 빈틈없이 덮도록 키우는 배율. */
  readonly crustCoverageScale: number;
  readonly crustShellInflate: number;
  readonly crustThicknessRatio: number;
  /** 껍질 분포 아래 한계 (단위구 y, 턴테이블 받침에 닿는 바닥 캡은 제외 → 카메라에서 모두 닿는다). */
  readonly crustCapMinY: number;
  readonly chunkMassKg: number;
  readonly chunkFadeOutSec: number;
  readonly heatGlowDecayPerSec: number;
  readonly nozzleHoverMeters: number;
  readonly nozzleFollowLambda: number;
  readonly autoFinishStaggerSec: number;
  readonly trayLipHeightMeters: number;
  /** 분리 임펄스 방향의 수평(바깥 법선) 성분 비율 — 위로 튀어 트레이 안에 떨어지게. */
  readonly chunkOutwardRatio: number;
}

export interface PowerTestConfig {
  readonly clampSnapDurationSec: number;
  readonly spinUpDurationSec: number;
  readonly completeChimeDelaySec: number;
  readonly highlightPulseHz: number;
  readonly cableArcHeightMeters: number;
  readonly toggleThrowDeg: number;
  readonly ledPoweredEmissive: number;
  readonly viseReleaseDurationSec: number;
  readonly pickupDelaySec: number;
}

export interface DockPartSlotConfig {
  readonly partId: ExosuitPartId;
  /** 도크 발판 윗면 중심 기준, 엑소슈트 로컬(+z = 엑소슈트 정면) 장착 중심. */
  readonly localPos: Vec3Tuple;
  /** 장착 파츠 바운딩 크기 (m) = 절차적 내부 본체의 실제 크기. */
  readonly scale: Vec3Tuple;
}

export interface AssemblyDockConfig {
  readonly mountSnapDurationSec: number;
  readonly wrenchTightenDurationSec: number;
  readonly totalRequiredParts: number;
  readonly partSlots: readonly DockPartSlotConfig[];
  readonly interactionRadiusMeters: number;
  readonly hologramPulseHz: number;
  readonly hologramOpacityRange: readonly [number, number];
  readonly wrenchSwingDurationSec: number;
  readonly wrenchRetractDurationSec: number;
  readonly wrenchSpinRevPerSec: number;
  /** 엑소슈트 로컬 정비 암 어깨 위치 (도크 측면 기둥 꼭대기). */
  readonly wrenchArmBase: Vec3Tuple;
  readonly wrenchUpperArmMeters: number;
  readonly wrenchForearmMeters: number;
  readonly sparkBurstCount: number;
  readonly ignitionCoverOpenDurationSec: number;
  readonly completeChimeDelaySec: number;
}

export interface RestorationAudioConfig {
  readonly viseGain: number;
  readonly sizzleGain: number;
  readonly crackGain: number;
  readonly sparkGain: number;
  readonly powerUpGain: number;
  readonly wrenchGain: number;
  readonly chimeGain: number;
}

export interface PartRestorationConfig {
  readonly bench: RestorationBenchConfig;
  readonly powerTest: PowerTestConfig;
  readonly assemblyDock: AssemblyDockConfig;
  readonly audio: RestorationAudioConfig;
}

type Json = unknown;

/** 자동 마무리가 발동하는 제거 청크 수: ceil(임계 비율 × 청크 수). */
export function autoFinishChunkThreshold(chunkCount: number, ratio: number): number {
  return Math.ceil(ratio * chunkCount - 1e-9);
}

export function parsePartRestorationConfig(raw: Json): PartRestorationConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, 'part_restoration');
  const pos = (value: Json, path: string) => v.positive(value, path);
  const vec3 = (value: Json, path: string): Vec3Tuple => {
    const a = v.array(value, path);
    if (a.length !== 3) v.issues.push(`${path}: [x, y, z] 세 값이어야 합니다`);
    return [v.number(a[0], `${path}[0]`), v.number(a[1], `${path}[1]`), v.number(a[2], `${path}[2]`)];
  };

  const b = v.section(r.bench, 'bench');
  const chunkCount = v.number(b.crustChunkCount, 'bench.crustChunkCount', 4, 64);
  if (!Number.isInteger(chunkCount)) v.issues.push('bench.crustChunkCount: 정수여야 합니다');
  const bench: RestorationBenchConfig = {
    cameraFocusDurationSec: pos(b.cameraFocusDurationSec, 'bench.cameraFocusDurationSec'),
    cameraFocusOffset: vec3(b.cameraFocusOffset, 'bench.cameraFocusOffset'),
    turntableRotateSpeedRadPerSec: pos(b.turntableRotateSpeedRadPerSec, 'bench.turntableRotateSpeedRadPerSec'),
    crustChunkCount: chunkCount,
    stripHeatDwellSec: pos(b.stripHeatDwellSec, 'bench.stripHeatDwellSec'),
    autoFinishStrippedRatio: v.number(b.autoFinishStrippedRatio, 'bench.autoFinishStrippedRatio', 0.01, 0.99),
    nozzleBrushRadiusMeters: pos(b.nozzleBrushRadiusMeters, 'bench.nozzleBrushRadiusMeters'),
    chunkDetachImpulseMin: pos(b.chunkDetachImpulseMin, 'bench.chunkDetachImpulseMin'),
    chunkDetachImpulseMax: pos(b.chunkDetachImpulseMax, 'bench.chunkDetachImpulseMax'),
    chunkLifetimeSec: pos(b.chunkLifetimeSec, 'bench.chunkLifetimeSec'),
    benchYawDeg: v.number(b.benchYawDeg, 'bench.benchYawDeg', -360, 360),
    cameraFocusFovDeg: v.number(b.cameraFocusFovDeg, 'bench.cameraFocusFovDeg', 20, 100),
    cameraLookHeightMeters: v.number(b.cameraLookHeightMeters, 'bench.cameraLookHeightMeters', 0, 1),
    viseClampDurationSec: pos(b.viseClampDurationSec, 'bench.viseClampDurationSec'),
    viseOpenHalfGapMeters: pos(b.viseOpenHalfGapMeters, 'bench.viseOpenHalfGapMeters'),
    viseGripMarginMeters: v.number(b.viseGripMarginMeters, 'bench.viseGripMarginMeters', 0, 0.1),
    turntableRadiusMeters: pos(b.turntableRadiusMeters, 'bench.turntableRadiusMeters'),
    turntableHeightMeters: pos(b.turntableHeightMeters, 'bench.turntableHeightMeters'),
    rightDragRadPerPixel: pos(b.rightDragRadPerPixel, 'bench.rightDragRadPerPixel'),
    partBenchFitMeters: pos(b.partBenchFitMeters, 'bench.partBenchFitMeters'),
    crustCoverageScale: v.number(b.crustCoverageScale, 'bench.crustCoverageScale', 0.5, 3),
    crustShellInflate: v.number(b.crustShellInflate, 'bench.crustShellInflate', 1, 2),
    crustThicknessRatio: v.number(b.crustThicknessRatio, 'bench.crustThicknessRatio', 0.1, 1),
    crustCapMinY: v.number(b.crustCapMinY, 'bench.crustCapMinY', -1, 0.5),
    chunkMassKg: pos(b.chunkMassKg, 'bench.chunkMassKg'),
    chunkFadeOutSec: pos(b.chunkFadeOutSec, 'bench.chunkFadeOutSec'),
    heatGlowDecayPerSec: pos(b.heatGlowDecayPerSec, 'bench.heatGlowDecayPerSec'),
    nozzleHoverMeters: v.number(b.nozzleHoverMeters, 'bench.nozzleHoverMeters', 0, 0.3),
    nozzleFollowLambda: pos(b.nozzleFollowLambda, 'bench.nozzleFollowLambda'),
    autoFinishStaggerSec: v.number(b.autoFinishStaggerSec, 'bench.autoFinishStaggerSec', 0, 0.5),
    trayLipHeightMeters: pos(b.trayLipHeightMeters, 'bench.trayLipHeightMeters'),
    chunkOutwardRatio: v.number(b.chunkOutwardRatio, 'bench.chunkOutwardRatio', 0, 2),
  };

  const p = v.section(r.powerTest, 'powerTest');
  const powerTest: PowerTestConfig = {
    clampSnapDurationSec: pos(p.clampSnapDurationSec, 'powerTest.clampSnapDurationSec'),
    spinUpDurationSec: pos(p.spinUpDurationSec, 'powerTest.spinUpDurationSec'),
    completeChimeDelaySec: v.number(p.completeChimeDelaySec, 'powerTest.completeChimeDelaySec', 0, 5),
    highlightPulseHz: pos(p.highlightPulseHz, 'powerTest.highlightPulseHz'),
    cableArcHeightMeters: v.number(p.cableArcHeightMeters, 'powerTest.cableArcHeightMeters', 0, 1),
    toggleThrowDeg: v.number(p.toggleThrowDeg, 'powerTest.toggleThrowDeg', 10, 120),
    ledPoweredEmissive: pos(p.ledPoweredEmissive, 'powerTest.ledPoweredEmissive'),
    viseReleaseDurationSec: pos(p.viseReleaseDurationSec, 'powerTest.viseReleaseDurationSec'),
    pickupDelaySec: v.number(p.pickupDelaySec, 'powerTest.pickupDelaySec', 0, 2),
  };

  const d = v.section(r.assemblyDock, 'assemblyDock');
  const partSlots = v.array(d.partSlots, 'assemblyDock.partSlots').map((item, i): DockPartSlotConfig => {
    const path = `assemblyDock.partSlots[${i}]`;
    const s = v.section(item, path);
    const partId = v.string(s.partId, `${path}.partId`);
    if (!(ALL_EXOSUIT_PARTS as readonly string[]).includes(partId)) v.issues.push(`${path}.partId: 알 수 없는 파츠 ${partId}`);
    const scale = vec3(s.scale, `${path}.scale`);
    scale.forEach((n, k) => {
      if (n <= 0) v.issues.push(`${path}.scale[${k}]: 0보다 커야 합니다`);
    });
    return { partId: partId as ExosuitPartId, localPos: vec3(s.localPos, `${path}.localPos`), scale };
  });
  const assemblyDock: AssemblyDockConfig = {
    mountSnapDurationSec: pos(d.mountSnapDurationSec, 'assemblyDock.mountSnapDurationSec'),
    wrenchTightenDurationSec: pos(d.wrenchTightenDurationSec, 'assemblyDock.wrenchTightenDurationSec'),
    totalRequiredParts: v.number(d.totalRequiredParts, 'assemblyDock.totalRequiredParts', 1, 16),
    partSlots,
    interactionRadiusMeters: pos(d.interactionRadiusMeters, 'assemblyDock.interactionRadiusMeters'),
    hologramPulseHz: pos(d.hologramPulseHz, 'assemblyDock.hologramPulseHz'),
    hologramOpacityRange: v.range(d.hologramOpacityRange, 'assemblyDock.hologramOpacityRange'),
    wrenchSwingDurationSec: pos(d.wrenchSwingDurationSec, 'assemblyDock.wrenchSwingDurationSec'),
    wrenchRetractDurationSec: pos(d.wrenchRetractDurationSec, 'assemblyDock.wrenchRetractDurationSec'),
    wrenchSpinRevPerSec: pos(d.wrenchSpinRevPerSec, 'assemblyDock.wrenchSpinRevPerSec'),
    wrenchArmBase: vec3(d.wrenchArmBase, 'assemblyDock.wrenchArmBase'),
    wrenchUpperArmMeters: pos(d.wrenchUpperArmMeters, 'assemblyDock.wrenchUpperArmMeters'),
    wrenchForearmMeters: pos(d.wrenchForearmMeters, 'assemblyDock.wrenchForearmMeters'),
    sparkBurstCount: v.number(d.sparkBurstCount, 'assemblyDock.sparkBurstCount', 1, 400),
    ignitionCoverOpenDurationSec: pos(d.ignitionCoverOpenDurationSec, 'assemblyDock.ignitionCoverOpenDurationSec'),
    completeChimeDelaySec: v.number(d.completeChimeDelaySec, 'assemblyDock.completeChimeDelaySec', 0, 5),
  };

  const a = v.section(r.audio, 'audio');
  const gain = (key: keyof RestorationAudioConfig) => v.number(a[key], `audio.${key}`, 0, 2);
  const audio: RestorationAudioConfig = {
    viseGain: gain('viseGain'),
    sizzleGain: gain('sizzleGain'),
    crackGain: gain('crackGain'),
    sparkGain: gain('sparkGain'),
    powerUpGain: gain('powerUpGain'),
    wrenchGain: gain('wrenchGain'),
    chimeGain: gain('chimeGain'),
  };

  // ── 교차 규칙 ──
  if (bench.chunkDetachImpulseMin > bench.chunkDetachImpulseMax) v.issues.push('bench: chunkDetachImpulseMin ≤ chunkDetachImpulseMax여야 합니다');
  if (bench.chunkFadeOutSec >= bench.chunkLifetimeSec) v.issues.push('bench: chunkFadeOutSec는 chunkLifetimeSec보다 짧아야 합니다');
  const threshold = autoFinishChunkThreshold(bench.crustChunkCount, bench.autoFinishStrippedRatio);
  if (threshold >= bench.crustChunkCount) {
    v.issues.push(`bench.autoFinishStrippedRatio: 청크 ${bench.crustChunkCount}개 기준 자동 마무리로 남는 청크가 0개입니다 (임계 ${threshold}개)`);
  }
  if (bench.viseOpenHalfGapMeters <= bench.partBenchFitMeters / 2) v.issues.push('bench.viseOpenHalfGapMeters: 열린 바이스가 작업대 파츠(partBenchFitMeters/2)보다 넓어야 합니다');
  if (assemblyDock.totalRequiredParts !== ALL_EXOSUIT_PARTS.length) v.issues.push(`assemblyDock.totalRequiredParts: 파츠 ${ALL_EXOSUIT_PARTS.length}종과 같아야 합니다 (현재 ${assemblyDock.totalRequiredParts})`);
  const seen = new Set<string>();
  for (const slot of partSlots) {
    if (seen.has(slot.partId)) v.issues.push(`assemblyDock.partSlots: ${slot.partId} 중복`);
    seen.add(slot.partId);
    const [bx, by, bz] = assemblyDock.wrenchArmBase;
    const [px, py, pz] = dockBoltPoint(slot);
    const reach = Math.hypot(px - bx, py - by, pz - bz);
    const maxReach = assemblyDock.wrenchUpperArmMeters + assemblyDock.wrenchForearmMeters;
    const minReach = Math.abs(assemblyDock.wrenchUpperArmMeters - assemblyDock.wrenchForearmMeters);
    if (reach > maxReach * 0.98 || reach < minReach) v.issues.push(`assemblyDock: 정비 암이 ${slot.partId} 슬롯(거리 ${reach.toFixed(2)}m)에 닿지 않습니다 (도달 ${minReach.toFixed(2)}~${maxReach.toFixed(2)}m)`);
  }
  for (const id of ALL_EXOSUIT_PARTS) if (!seen.has(id)) v.issues.push(`assemblyDock.partSlots: 파츠 ${id} 슬롯이 없습니다 (장착 불능)`);
  const [o0, o1] = assemblyDock.hologramOpacityRange;
  if (o0 < 0 || o1 > 1) v.issues.push('assemblyDock.hologramOpacityRange: 0~1 범위여야 합니다');

  v.finish('part_restoration.config.json');
  return deepFreeze({ bench, powerTest, assemblyDock, audio });
}

let cached: PartRestorationConfig | null = null;

export function loadPartRestorationConfig(): PartRestorationConfig {
  cached ??= parsePartRestorationConfig(rawRestoration);
  return cached;
}

/** 정비 암 렌치 헤드가 볼트를 조이는 점: 슬롯 중심에서 정비 암 쪽(+x) 측면. */
export function dockBoltPoint(slot: DockPartSlotConfig): Vec3Tuple {
  return [slot.localPos[0] + slot.scale[0] / 2 + 0.02, slot.localPos[1], slot.localPos[2]];
}

export function findDockSlot(config: PartRestorationConfig, partId: ExosuitPartId): DockPartSlotConfig {
  const slot = config.assemblyDock.partSlots.find((s) => s.partId === partId);
  if (!slot) throw new Error(`도크 슬롯이 없습니다: ${partId}`);
  return slot;
}
