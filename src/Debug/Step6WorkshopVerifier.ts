/**
 * Step 6 우측 2차 가공 공방 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * Step 5 시뮬레이터(createSim: 실제 Rapier + 인간·드론 리그 + 외부 탐사 + 격납고 + 운반 + 시선 상호작용 + 콘솔 링크)를 그대로 쓴다.
 *  1. 호퍼 투입: 슬래그 바구니 들고 용광로 호퍼 응시 → "[E] 원석 투입하기 (종류 · 수량)" → E → 0.45초 쏟기 → DepositRawMaterials,
 *     빈 바구니 소멸·양손 비움·회수함 불변식 유지 / 유황 바구니 → 거부 라벨 + 테두리 #FF4D1A 점멸 + 손에 그대로
 *  2. 즉각 연출 3종: 레버 65°·0.3초 / 버튼 0.15초·프레스·0.6초 배선 펄스·작업등 1.45배 0.5초 / 노즐 90°·0.35초·액체 #6E6D68 → #00E5FF,
 *     첫 배치는 2.2~2.6초 안에 배출
 *  3. 백그라운드: 용광로 15개 + 레버 → 콘솔 출격 → 10초 비행 → 귀환. 그 사이 배치가 DRONE_SORTIE_FPV 상태에서 완료돼 트레이에 쌓임
 *  4. 산출: RefineryYield Lv.3 (×1.30)으로 10배치 → 정확히 13개 (소수 나머지 버퍼, 내림 손실 없음)
 *  5. 회수: [E] 완성 재화 회수 → BunkerInventoryChanged / 1.2m 근접 자석 회수 / 다음 출격 C 키로 냉각제 소모
 *  6. 자동화 소켓: 연결 → 잠금 링 #00E5FF → PushAutomatedInput → 레버 없이 BACKGROUND_RUNNING
 *  + 설정 교차 검증
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { BaseProcessingStation } from '../Bunker/Processing/BaseProcessingStation.ts';
import type { RawMaterialCrate } from '../Bunker/Carry/CarryItems.ts';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { evaluateBatchYield, evaluateOutputMultiplier } from '../Core/Formulas/ProcessingFormulas.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { IMMEDIATE_CYCLE_RANGE_SEC, loadProcessingStationsConfig, parseProcessingStationsConfig } from '../Data/Configs/ProcessingStationsConfig.ts';
import rawProcessing from '../Data/Configs/processing_stations.config.json' with { type: 'json' };
import { findUpgrade, loadStage1BalanceConfig } from '../Data/Configs/ConfigLoader.ts';
import { ProcessedCurrencyType, RawMaterialType } from '../Data/Enums/index.ts';
import { DT, createSim, frame, lookAtWorld, run, sortieFromConsole, standAt, teleportDrone } from './Step5BunkerVerifier.ts';
import type { Sim } from './Step5BunkerVerifier.ts';
import { TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const P = loadProcessingStationsConfig();
const balance = loadStage1BalanceConfig();

interface Recorder {
  deposited: GameEventMap['HopperDeposited'][];
  rejected: GameEventMap['HopperRejected'][];
  batches: GameEventMap['ProcessingBatchCompleted'][];
  collected: GameEventMap['ProcessingOutputCollected'][];
  inventory: GameEventMap['BunkerInventoryChanged'][];
  surges: GameEventMap['WorkshopPowerSurge'][];
  coolant: GameEventMap['CoolantUsed'][];
}

function record(sim: Sim): Recorder {
  const r: Recorder = { deposited: [], rejected: [], batches: [], collected: [], inventory: [], surges: [], coolant: [] };
  sim.bus.subscribe('HopperDeposited', (e) => r.deposited.push(e));
  sim.bus.subscribe('HopperRejected', (e) => r.rejected.push(e));
  sim.bus.subscribe('ProcessingBatchCompleted', (e) => r.batches.push(e));
  sim.bus.subscribe('ProcessingOutputCollected', (e) => r.collected.push(e));
  sim.bus.subscribe('BunkerInventoryChanged', (e) => r.inventory.push(e));
  sim.bus.subscribe('WorkshopPowerSurge', (e) => r.surges.push(e));
  sim.bus.subscribe('CoolantUsed', (e) => r.coolant.push(e));
  return r;
}

/** 설비 앞(격납고 중앙 쪽) offset m에 서서 설비를 바라본다. */
function standBefore(sim: Sim, s: BaseProcessingStation, offset: number, sideZ = 0): void {
  standAt(sim, s.frame.base.x - offset, s.frame.base.z + sideZ, -90);
}

function lookAtLocal(sim: Sim, s: BaseProcessingStation, local: readonly [number, number, number]): void {
  lookAtWorld(sim, s.frame.toWorld(local));
}

/** 설비가 IDLE로 돌아올 때까지 (최대 seconds). */
function runUntilIdle(sim: Sim, s: BaseProcessingStation, seconds: number): number {
  const t0 = sim.time;
  run(sim, seconds, () => s.cycleState === 'IDLE');
  return sim.time - t0;
}

function crateOf(sim: Sim, type: RawMaterialType): RawMaterialCrate | undefined {
  return sim.hangar.bin.allCrates.find((c) => c.material === type && !c.isDisposed && c.units > 0);
}

function invariantOk(sim: Sim): boolean {
  return [RawMaterialType.VolcanicSlag, RawMaterialType.SulfurDust, RawMaterialType.RawObsidian].every((m) => sim.hangar.bin.crateUnits(m) === sim.inventory.binAmount(m));
}

// ───────────── 1. 호퍼 투입 + 잘못된 재료 거부 ─────────────
function testHopper(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    const ev = record(sim);
    const furnace = sim.hangar.processing.furnace;
    sim.inventory.depositToBin(RawMaterialType.VolcanicSlag, 15);
    sim.inventory.depositToBin(RawMaterialType.SulfurDust, 6);
    sim.hangar.bin.reconcile('normal');
    const slag = crateOf(sim, RawMaterialType.VolcanicSlag);
    t.check('회수함에 슬래그 바구니 스폰', slag !== undefined);
    if (!slag) return;
    const units = slag.units;
    t.check('바구니 집기', sim.carry.pickUp(slag));
    run(sim, 0.4);

    standBefore(sim, furnace, 1.55);
    lookAtLocal(sim, furnace, [0, 1.62, -0.15]);
    const f1 = sim.interaction.focus;
    t.equal('호퍼 응시 라벨', f1.prompt, `[E] 원석 투입하기 (화산 슬래그 · ${units})`);
    t.check('라벨 막힘 아님 + 사거리 2.4m 안', !f1.blocked && f1.distance <= 2.4, `${f1.distance.toFixed(2)} m`);
    t.equal('E → 투입(place)', sim.interaction.press(), 'place');
    t.check('양손 즉시 비움', !sim.carry.isHoldingItem);
    t.check('호퍼 쏟기 연출 시작 (바구니 기울임 + 원석 낙하)', furnace.hopperIntake.isDumping);
    t.equal('쏟는 중에는 아직 대기열 0', furnace.queuedInputCount, 0);
    run(sim, 0.2);
    t.check('쏟는 중 원석 알갱이가 떨어짐', furnace.hopperIntake.fallingGrains > 0, `${furnace.hopperIntake.fallingGrains}개`);
    run(sim, P.hopper.dumpDurationSec - 0.2 + 2 * DT);
    t.check('0.45초 뒤 DepositRawMaterials (대기열 += 바구니 수량)', furnace.queuedInputCount === units, `대기 ${furnace.queuedInputCount}`);
    const dep = ev.deposited.at(-1);
    t.check('HopperDeposited(furnace_caster, VolcanicSlag, crate) 발행', dep?.stationId === 'furnace_caster' && dep.material === RawMaterialType.VolcanicSlag && dep.amount === units && dep.source === 'crate', JSON.stringify(dep));
    t.check('빈 바구니 소멸 (Dispose)', slag.isDisposed);
    t.check('회수함 재고에서 빠짐 + 바구니 합 == 재고 불변식', sim.inventory.binAmount(RawMaterialType.VolcanicSlag) === 15 - units && invariantOk(sim));
    run(sim, 0.1);
    t.check('설비 LED 원료 잔량 표시기 갱신', furnace.readoutText.includes(`대기 ${String(units).padStart(2, '0')}`), furnace.readoutText.replace(/\n/g, ' / '));

    // 잘못된 재료: 유황 분진 → 용광로
    const sulfur = crateOf(sim, RawMaterialType.SulfurDust);
    t.check('유황 바구니 집기', sulfur !== undefined && sim.carry.pickUp(sulfur));
    run(sim, 0.4);
    standBefore(sim, furnace, 1.55);
    lookAtLocal(sim, furnace, [0, 1.62, -0.15]);
    const f2 = sim.interaction.focus;
    t.check('거부 라벨 (막힘 표시)', f2.blocked && (f2.prompt ?? '').startsWith('투입 불가'), f2.prompt ?? '');
    t.equal('E → 거부(denied)', sim.interaction.press(), 'denied');
    t.equal('호퍼 테두리 붉은 경고 #FF4D1A 점멸', furnace.hopperIntake.rimEmissiveHex, P.hopper.rejectFlashColor);
    t.check('HopperRejected 발행 (SulfurDust)', ev.rejected.at(-1)?.material === RawMaterialType.SulfurDust);
    t.check('바구니는 손에 그대로', sim.carry.isHoldingItem && sim.carry.heldItem === sulfur);
    t.check('대기열·재고 변화 없음', furnace.queuedInputCount === units && sim.inventory.binAmount(RawMaterialType.SulfurDust) === 6);
    run(sim, P.hopper.rejectFlashDurationSec + 0.1);
    t.check('점멸 끝나면 경고 꺼짐', !furnace.hopperIntake.rejectFlashActive);
  });
  return finishTest('1', '호퍼 투입: 원석 투입 라벨 → 0.45초 쏟기 → 대기열 + 잘못된 재료 거부·#FF4D1A 점멸', t);
}

// ───────────── 2. 즉각 연출 3종 ─────────────
function testSpectacles(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    const ev = record(sim);
    const W = sim.hangar.processing;
    const { furnace, thermal, chemical } = W;
    standBefore(sim, thermal, 3.2);

    // 용광로
    const sf = furnace.config.spectacle;
    furnace.depositRawMaterials(RawMaterialType.VolcanicSlag, furnace.config.rawUnitsPerBatch);
    t.check('레버: 대기 원석이 한 배치면 가동', furnace.triggerPhysicalCycle());
    t.equal('ACTIVE_SPECTACLE', furnace.cycleState, 'ACTIVE_SPECTACLE');
    run(sim, sf.actuatorTravelSec);
    t.near('0.3초에 레버 65° 당겨 잠김', furnace.leverPullDeg, sf.actuatorTravel, 2);
    run(sim, sf.peakSec - sf.actuatorTravelSec);
    const glow = furnace.moltenGlow;
    t.check('용해로 발광 #FF8A00 계열 HDR (세기 ≥ 5)', glow.intensity >= 5 && glow.hex.startsWith('#FF'), `${glow.hex} · ${glow.intensity.toFixed(2)}`);
    t.check('호퍼 위로 붉은 불티', furnace.sparkCount > 20, `${furnace.sparkCount}개`);
    t.check('측면 배기관 고압 증기', furnace.steamCount > 5, `${furnace.steamCount}개`);
    run(sim, 0.2);
    t.check('주형으로 쇳물 쏟기', furnace.pourVisible);
    let firstAt = -1;
    const t0 = sim.time - sf.peakSec - 0.2;
    run(sim, 2, () => {
      if (furnace.readyOutputCount > 0) {
        firstAt = sim.time - t0;
        return true;
      }
    });
    t.check(`첫 주괴 배출 ${IMMEDIATE_CYCLE_RANGE_SEC[0]}~${IMMEDIATE_CYCLE_RANGE_SEC[1]}초`, firstAt >= IMMEDIATE_CYCLE_RANGE_SEC[0] && firstAt <= IMMEDIATE_CYCLE_RANGE_SEC[1] + DT, `${firstAt.toFixed(3)} s`);
    t.equal('ProcessingBatchCompleted(immediate)', ev.batches.at(-1)?.mode, 'immediate');
    run(sim, 0.6);
    t.check('주괴가 트레이에 떨어져 놓임', furnace.outputTray.restingItemCount === 1 && furnace.outputTray.landedCount === 1);
    t.equal('IDLE 복귀 (남은 원석 없음)', furnace.cycleState, 'IDLE');
    t.near('레버 원위치', furnace.leverPullDeg, 0, 1);

    // 열추출기
    const st = thermal.config.spectacle;
    thermal.depositRawMaterials(RawMaterialType.RawObsidian, thermal.config.rawUnitsPerBatch);
    const plateRest = thermal.pressPlateY;
    t.check('압축 버튼 강타', thermal.triggerPhysicalCycle());
    run(sim, st.actuatorTravelSec);
    t.near('0.15초에 버튼 깊숙이 눌림', thermal.buttonDepth, st.actuatorTravel, 0.004);
    run(sim, st.peakSec - st.actuatorTravelSec - 0.1);
    t.check('유압 프레스가 내려와 짓누름', thermal.pressPlateY < plateRest - 0.5, `${plateRest.toFixed(2)} → ${thermal.pressPlateY.toFixed(2)}`);
    t.check('플라즈마 코어 응축', thermal.coreScale > 1, thermal.coreScale.toFixed(2));
    t.equal('임계 전에는 서지 없음', ev.surges.length, 0);
    run(sim, 0.1 + DT);
    t.check('압축 임계 순간 WorkshopPowerSurge', ev.surges.length === 1 && ev.surges[0].lightMultiplier === P.powerSurge.lightMultiplier);
    const surgeAt = sim.time;
    run(sim, P.powerSurge.pulseTravelSec / 2);
    t.near('0.3초에 배선 펄스 절반 지점', thermal.conduitPulseFront, 0.5, 0.06);
    t.near('작업등 1.45배', sim.hangar.workLightSurge, P.powerSurge.lightMultiplier, 0.01);
    run(sim, P.powerSurge.pulseTravelSec / 2);
    t.near('0.6초에 펄스가 중앙 엑소슈트 도크 도착', thermal.conduitPulseFront, 1, 0.06);
    t.check('배선 길이: 설비 → 벽 → 천장 → 도크 (≥ 15m)', thermal.conduitLengthMeters > 15, `${thermal.conduitLengthMeters.toFixed(1)} m`);
    run(sim, P.powerSurge.lightSurgeSec + P.powerSurge.lightSettleSec - P.powerSurge.pulseTravelSec + 0.05);
    t.near('서지 뒤 작업등 안정화 (1.0)', sim.hangar.workLightSurge, 1, 1e-6);
    t.check('서지 지속 0.5초 + 안정화', sim.time - surgeAt >= P.powerSurge.lightSurgeSec);
    runUntilIdle(sim, thermal, 1);
    t.equal('고압 열전지 1개 배출', thermal.readyOutputCount, 1);
    t.near('열추출기 사이클 2.2초', ev.batches.at(-1)?.stationId === 'thermal_extractor' ? thermal.config.immediateCycleDurationSec : NaN, 2.2, 1e-9);

    // 화학 정제기
    const sc = chemical.config.spectacle;
    chemical.depositRawMaterials(RawMaterialType.SulfurDust, chemical.config.rawUnitsPerBatch);
    t.equal('정제 전 액체 회색 #6E6D68', chemical.liquidHex, sc.idleColor);
    t.check('분진 카트리지 회전 결합', chemical.triggerPhysicalCycle());
    run(sim, sc.actuatorTravelSec);
    t.near('0.35초에 노즐 90° 회전', chemical.nozzleDeg, sc.actuatorTravel, 1);
    const level0 = chemical.liquidLevel;
    run(sim, (sc.peakSec - sc.processStartSec) / 2);
    const mid = chemical.liquidClarity;
    t.check('수위 상승', chemical.liquidLevel > level0 + 0.2, `${level0.toFixed(2)} → ${chemical.liquidLevel.toFixed(2)}`);
    t.check('색상 보간 중간 (회색과 청록 사이)', mid > 0.2 && mid < 0.8, `${mid.toFixed(2)} · ${chemical.liquidHex}`);
    t.check('기포가 격렬하게 끓음', chemical.bubbleCount > 30, `${chemical.bubbleCount}개`);
    run(sim, (sc.peakSec - sc.processStartSec) / 2 + DT);
    t.equal('1.7초 뒤 맑은 청록 #00E5FF', chemical.liquidHex, sc.peakColor);
    run(sim, 0.25);
    t.check('정제 뒤 액체 배수', chemical.liquidLevel < 0.75, chemical.liquidLevel.toFixed(2));
    const dt3 = runUntilIdle(sim, chemical, 1);
    t.equal('냉각제 카트리지 1개 배출', chemical.readyOutputCount, 1);
    t.check('화학 정제 2.5초 안에 완료', dt3 < 0.5);
  });
  return finishTest('2', '즉각 연출 3종: 레버 65° 용융 주괴 / 버튼·프레스·배선 펄스·조명 서지 / 노즐 90°·액체 회색 → 청록', t);
}

// ───────────── 3. 백그라운드 정련 (드론 출격 중) ─────────────
function testBackground(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const ev = record(sim);
    const furnace = sim.hangar.processing.furnace;
    const C = furnace.config;
    furnace.depositRawMaterials(RawMaterialType.VolcanicSlag, 15);
    standBefore(sim, furnace, 1.6, 0.85);
    lookAtLocal(sim, furnace, [0.92, 1.25, 0.32]);
    t.equal('레버 응시 라벨', sim.interaction.focus.prompt, '[E] 용광로 레버 당기기');
    t.equal('E → 레버 당김', sim.interaction.press(), 'interact');
    const lever = sim.time;
    t.equal('ACTIVE_SPECTACLE', furnace.cycleState, 'ACTIVE_SPECTACLE');
    run(sim, C.immediateCycleDurationSec + DT);
    t.equal('첫 배치 뒤 BACKGROUND_RUNNING', furnace.cycleState, 'BACKGROUND_RUNNING');
    t.equal('대기 원석 15 − 3 − 3 = 9', furnace.queuedInputCount, 9);

    sortieFromConsole(sim);
    t.equal('드론 출격 DRONE_SORTIE_FPV', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    run(sim, 10);
    teleportDrone(sim, 0, -8);
    run(sim, 0.2);
    teleportDrone(sim, 0, -0.4);
    run(sim, 3, () => sim.gsm.current === GameState.BUNKER_FPS);
    t.equal('10초 뒤 귀환 → BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    const elapsed = sim.time - lever;
    const expected = Math.min(5, 1 + Math.floor((elapsed - C.immediateCycleDurationSec) / C.backgroundCycleDurationSec + 1e-9));
    t.equal(`레버 뒤 ${elapsed.toFixed(2)}초: 완료 배치 = 1 + ⌊(t − 2.4)/3.5⌋`, ev.batches.length, expected);
    const inSortie = ev.batches.filter((b) => b.mode === 'background' && b.gameState === GameState.DRONE_SORTIE_FPV).length;
    t.check('출격(DRONE_SORTIE_FPV) 중 백그라운드 배치 완료', inSortie >= 2, `${inSortie}개`);
    t.check('사람이 다른 구역(콘솔)에서 돌아와도 트레이에 주괴가 쌓여 있음', furnace.readyOutputCount === expected && furnace.outputTray.visibleItemCount === expected, `완성 ${furnace.readyOutputCount} · 트레이 ${furnace.outputTray.visibleItemCount}`);
    run(sim, 16.4 - elapsed + 0.3);
    t.equal('15개 → 5배치 모두 완료 (2.4 + 4 × 3.5 = 16.4초)', furnace.totalProduced, 5);
    t.equal('원석 소진 → IDLE', furnace.cycleState, 'IDLE');
    t.equal('대기 원석 0', furnace.queuedInputCount, 0);
    run(sim, 1);
    t.equal('트레이에 주괴 5개 정렬', furnace.outputTray.restingItemCount, 5);
  });
  return finishTest('3', '백그라운드: 용광로 15개 + 레버 → 출격 → 10초 뒤 귀환 → 그사이 배치가 트레이에', t);
}

// ───────────── 4. 산출 배율 + 소수 나머지 버퍼 ─────────────
function testYield(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const f = P.yieldFormula;
    t.near('Lv.1 배율 1.00', evaluateOutputMultiplier(f.baseMultiplier, f.factorPerLevel, 1), 1, 1e-12);
    t.near('Lv.3 배율 1.30', evaluateOutputMultiplier(f.baseMultiplier, f.factorPerLevel, 3), 1.3, 1e-12);
    // 순수 수식: Lv.3 10배치
    let rem = 0;
    let total = 0;
    const per: number[] = [];
    for (let i = 0; i < 10; i++) {
      const y = evaluateBatchYield(1, 1.3, rem);
      rem = y.fractionalOutputRemainder;
      total += y.wholeItems;
      per.push(y.wholeItems);
    }
    t.equal('수식: 1.3 × 10배치 = 정확히 13개', total, 13);
    t.check('내림만 했다면 10개 (손실 3개를 버퍼가 막음)', Math.floor(1.3) * 10 === 10 && total - 10 === 3, per.join(','));
    t.near('남은 나머지 0', rem, 0, 1e-9);

    // 실제 설비: RefineryYield Lv.3
    let level = 3;
    const sim = createSim({ refineryYieldLevel: () => level });
    const ev = record(sim);
    const chem = sim.hangar.processing.chemical;
    chem.depositRawMaterials(RawMaterialType.SulfurDust, chem.config.rawUnitsPerBatch * 10);
    t.check('정화 슬롯 결합', chem.triggerPhysicalCycle());
    const secs = chem.config.immediateCycleDurationSec + 9 * chem.config.backgroundCycleDurationSec;
    runUntilIdle(sim, chem, secs + 1);
    t.equal('10배치 완료', ev.batches.length, 10);
    t.near('런타임 배율 = 1.0 + 0.15 × (3 − 1)', ev.batches[0]?.outputMultiplier ?? NaN, 1.3, 1e-12);
    t.equal('실제 설비 Lv.3 10배치 → 13개', chem.totalProduced, 13);
    t.near('나머지 버퍼 0', chem.fractionalOutputRemainder, 0, 1e-9);
    t.check('배치별 1 또는 2개 (소수 누적)', ev.batches.every((b) => b.wholeItems === 1 || b.wholeItems === 2), ev.batches.map((b) => b.wholeItems).join(','));
    t.check('트레이 표시 상한 16 + 홀로그램', chem.outputTray.visibleItemCount === Math.min(13, chem.config.maxTrayVisibleItems), `${chem.outputTray.visibleItemCount} · ${chem.outputTray.hologramText}`);
    // Lv.2 → 1.15: 나머지 0.5 유지
    level = 2;
    chem.depositRawMaterials(RawMaterialType.SulfurDust, chem.config.rawUnitsPerBatch * 10);
    chem.triggerPhysicalCycle();
    runUntilIdle(sim, chem, secs + 1);
    t.equal('Lv.2 10배치 → 11개 (11.5)', chem.totalProduced - 13, 11);
    t.near('Lv.2 나머지 0.5 보존 (다음 배치로 이월)', chem.fractionalOutputRemainder, 0.5, 1e-9);
    // 트레이 표시 상한 초과 → 홀로그램 ×N
    t.check('트레이 넘침 → 홀로그램 ×N 표시', chem.outputTray.visibleItemCount === chem.config.maxTrayVisibleItems && chem.outputTray.hologramText.includes(`×${chem.readyOutputCount}`), chem.outputTray.hologramText);
  });
  return finishTest('4', '산출: RefineryYield Lv.3 (×1.30) 10배치 → 정확히 13개 (소수 나머지 버퍼)', t);
}

// ───────────── 5. 트레이 회수 → 인벤토리 → 드론 냉각제 ─────────────
function testCollect(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    const ev = record(sim);
    const { chemical, furnace } = sim.hangar.processing;
    chemical.depositRawMaterials(RawMaterialType.SulfurDust, 4);
    chemical.triggerPhysicalCycle();
    runUntilIdle(sim, chemical, 7);
    t.equal('냉각제 카트리지 2개 완성', chemical.readyOutputCount, 2);
    run(sim, 0.6);

    // 근접 반경(1.2m) 밖에서 응시 + E
    standBefore(sim, chemical, 2.45, 0.8);
    const tc = chemical.trayCenterWorld();
    const hp = sim.human.interpolatedPosition;
    t.check('서 있는 곳은 근접 회수 반경 밖', Math.hypot(tc.x - hp.x, tc.z - hp.z) > P.tray.collectRadiusMeters, `${Math.hypot(tc.x - hp.x, tc.z - hp.z).toFixed(2)} m`);
    lookAtWorld(sim, tc.clone().setY(tc.y + 0.05));
    t.equal('트레이 응시 라벨', sim.interaction.focus.prompt, '[E] 완성 재화 회수 — 냉각제 카트리지 ×2');
    t.equal('E → 회수', sim.interaction.press(), 'interact');
    t.equal('BunkerCurrencyInventory 냉각제 2', sim.inventory.currency(ProcessedCurrencyType.CoolantCartridge), 2);
    const inv = ev.inventory.at(-1);
    t.check('BunkerInventoryChanged(CoolantCartridge, 2) 발행', inv?.currency === ProcessedCurrencyType.CoolantCartridge && inv.newAmount === 2, JSON.stringify(inv));
    t.check('ProcessingOutputCollected(press)', ev.collected.at(-1)?.via === 'press' && ev.collected.at(-1)?.amount === 2);
    t.equal('완성 수량 0', chemical.readyOutputCount, 0);
    run(sim, P.tray.magnetDurationSec + 0.1);
    t.equal('자석 흡입 뒤 트레이 비움', chemical.outputTray.visibleItemCount, 0);

    // 근접 자석 회수 (용광로 트레이 1.2m 안으로 걸어 들어감)
    furnace.depositRawMaterials(RawMaterialType.VolcanicSlag, 3);
    furnace.triggerPhysicalCycle();
    runUntilIdle(sim, furnace, 3);
    run(sim, 0.6);
    const ft = furnace.trayCenterWorld();
    const local = ft.clone().sub(sim.hangar.origin);
    standAt(sim, local.x - 0.9, local.z, -90);
    run(sim, 0.1);
    t.check('1.2m 근접 → 자석 회수', ev.collected.at(-1)?.via === 'proximity' && sim.inventory.currency(ProcessedCurrencyType.RebuildAlloy) === 1, JSON.stringify(ev.collected.at(-1)));

    // 다음 출격: C 키로 냉각제 소모
    sortieFromConsole(sim);
    t.equal('출격', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    sim.ex.gauge.debugSetGauge(sim.ex.gauge.maxGauge * 0.5);
    frame(sim);
    t.check('C 키 → 냉각제 사용', sim.ex.director.useCoolant());
    t.equal('드론과 공유된 냉각제 2 → 1', sim.inventory.currency(ProcessedCurrencyType.CoolantCartridge), 1);
    t.check('CoolantUsed(cartridgesLeft 1) + BunkerInventoryChanged', ev.coolant.at(-1)?.cartridgesLeft === 1 && ev.inventory.at(-1)?.newAmount === 1);
  });
  return finishTest('5', '회수: [E] 완성 재화 회수 → BunkerInventoryChanged + 1.2m 근접 자석 + 출격 중 C로 냉각제 소모', t);
}

// ───────────── 6. 자동화 컨베이어 소켓 ─────────────
function testSocket(): TestResult {
  const t = new TestCase();
  t.run('6', () => {
    const sim = createSim();
    const thermal = sim.hangar.processing.thermal;
    t.check('1단계: 자동화 잠김 → 연결 거부', !thermal.tryAttachAutomationFeed('feed_A') && !thermal.isConnected);
    thermal.setAutomationUnlocked(true);
    t.check('해금 뒤 TryAttachAutomationFeed 성공', thermal.tryAttachAutomationFeed('feed_A') && thermal.isConnected);
    t.equal('잠금 링 시안 #00E5FF 점등', thermal.flangeRingHex, '#00E5FF');
    thermal.pushAutomatedInput(RawMaterialType.MagmaCrystal, 1);
    t.equal('한 배치 미만이면 대기', thermal.cycleState, 'IDLE');
    thermal.pushAutomatedInput(RawMaterialType.MagmaCrystal, 3);
    t.equal('PushAutomatedInput → 레버 없이 BACKGROUND_RUNNING', thermal.cycleState, 'BACKGROUND_RUNNING');
    run(sim, thermal.config.backgroundCycleDurationSec * 2 + 0.1);
    t.equal('자동 배치 2개 완료 → IDLE', thermal.totalProduced, 2);
    t.equal('잘못된 재료는 소켓이 거부', (thermal.pushAutomatedInput(RawMaterialType.SulfurDust, 2), thermal.queuedInputCount), 0);
  });
  return finishTest('6', '자동화 소켓: 연결 → 잠금 링 #00E5FF → PushAutomatedInput → BACKGROUND_RUNNING', t);
}

// ───────────── 설정 교차 검증 ─────────────
function testConfig(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    const ry = findUpgrade(balance, 'RefineryYield').effectFormula;
    t.check('수율 수식 = stage1 RefineryYield (linearMultiplier 1.0 + 0.15)', ry.kind === 'linearMultiplier' && P.yieldFormula.baseMultiplier === 1 && P.yieldFormula.factorPerLevel === 0.15);
    t.check('즉각 사이클 2.2~2.6초', P.stations.every((s) => s.immediateCycleDurationSec >= 2.2 && s.immediateCycleDurationSec <= 2.6));
    t.check('근접 회수 반경 1.2m', P.tray.collectRadiusMeters === 1.2);
    type Raw = typeof rawProcessing;
    const bad = (mutate: (o: Raw) => void) => {
      const o = JSON.parse(JSON.stringify(rawProcessing)) as Raw;
      mutate(o);
      try {
        parseProcessingStationsConfig(o);
        return false;
      } catch {
        return true;
      }
    };
    t.check('즉각 사이클 3초 → 거부', bad((o) => (o.stations[0].immediateCycleDurationSec = 3)));
    t.check('같은 원석을 두 설비가 받으면 거부', bad((o) => void o.stations[1].acceptedInputs.push('VolcanicSlag')));
    t.check('받침대 위치와 다른 오프셋 → 거부', bad((o) => (o.stations[2].localOffsetFromWorkshop[2] = 5)));
    t.check('수율 수식이 업그레이드 표와 다르면 거부', bad((o) => (o.yieldFormula.factorPerLevel = 0.2)));
    t.check('연출 시각이 사이클 밖이면 거부', bad((o) => (o.stations[0].spectacle.ejectStartSec = 2.6)));
  });
  return finishTest('cfg', '설정 교차 검증: 사이클·수율 수식·받침대 위치·원석 중복', t);
}

export async function runStep6Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testHopper(), testSpectacles(), testBackground(), testYield(), testCollect(), testSocket(), testConfig()];
  return buildReport('Step 6 2차 가공 공방', tests, output);
}
