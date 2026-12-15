/**
 * Step 1 아키텍처 자동 검증 하네스.
 * DOM·three·WebAudio에 의존하지 않으므로 브라우저(부트스트랩 씬)와 Node(`npm run verify:step1`) 양쪽에서 돈다.
 */
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap, GameStateChangedEvent, PartLifecycleChangedEvent } from '../Core/Events/GameEvents.ts';
import { describeFormula, evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import {
  evaluateAdditiveStep,
  evaluateExponentialCost,
  evaluateGaugeDrainPerSec,
  evaluateLinearMultiplier,
} from '../Core/Formulas/FormulaEvaluator.ts';
import { ALL_GAME_STATES, GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { STATE_TRANSITION_WHITELIST } from '../Core/StateMachine/TransitionTable.ts';
import { findUpgrade, loadStage1BalanceConfig } from '../Data/Configs/ConfigLoader.ts';
import { ExosuitPartId, PartLifecycleState, RawMaterialType } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { resolveEmergencyReturn, resolveNormalReturn } from '../Data/Models/SortieRecovery.ts';

export interface CheckResult {
  readonly name: string;
  readonly pass: boolean;
  readonly detail: string;
}

export interface TestResult {
  readonly id: 'A' | 'B' | 'C' | 'D';
  readonly title: string;
  readonly pass: boolean;
  readonly checks: readonly CheckResult[];
}

export interface Step1Report {
  readonly pass: boolean;
  readonly tests: readonly TestResult[];
  readonly text: string;
}

/** 경고·오류를 모아 두는 로거 (차단 경고가 실제로 남았는지 검사하는 데 쓴다). */
class CaptureLogger implements ILogger {
  readonly warnings: string[] = [];
  readonly errors: string[] = [];
  info(): void {}
  warn(...args: unknown[]): void {
    this.warnings.push(args.map(String).join(' '));
  }
  error(...args: unknown[]): void {
    this.errors.push(args.map(String).join(' '));
  }
}

class TestCase {
  readonly checks: CheckResult[] = [];

  check(name: string, pass: boolean, detail = ''): void {
    this.checks.push({ name, pass, detail });
  }

  equal(name: string, actual: unknown, expected: unknown): void {
    const pass = Object.is(actual, expected);
    this.check(name, pass, pass ? `= ${String(actual)}` : `기대 ${String(expected)}, 실제 ${String(actual)}`);
  }

  near(name: string, actual: number, expected: number, tolerance = 1e-9): void {
    const pass = Math.abs(actual - expected) <= tolerance;
    this.check(name, pass, pass ? `≈ ${actual}` : `기대 ${expected}, 실제 ${actual}`);
  }

  throws(name: string, fn: () => unknown): void {
    try {
      fn();
      this.check(name, false, '예외가 나야 하는데 통과함');
    } catch (error) {
      this.check(name, true, `예외: ${(error as Error).message}`);
    }
  }

  run(name: string, fn: () => void): void {
    try {
      fn();
    } catch (error) {
      this.check(`${name} (실행)`, false, `예상치 못한 예외: ${(error as Error).stack ?? String(error)}`);
    }
  }
}

function finish(id: TestResult['id'], title: string, test: TestCase): TestResult {
  return { id, title, pass: test.checks.length > 0 && test.checks.every((c) => c.pass), checks: test.checks };
}

/** 결정적 의사난수 (매 실행 같은 입력). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ───────────────────────────── 테스트 A ─────────────────────────────
function testStateWhitelist(): TestResult {
  const t = new TestCase();
  t.run('A', () => {
    const logger = new CaptureLogger();
    const bus = new EventBus<GameEventMap>(logger);
    const gsm = new GameStateManager(bus, logger);
    const published: GameStateChangedEvent[] = [];
    bus.subscribe('GameStateChanged', (e) => published.push(e));

    t.equal('초기 상태는 BUNKER_FPS', gsm.current, GameState.BUNKER_FPS);

    const path: GameState[] = [
      GameState.DRONE_LINK_TRANSITION,
      GameState.DRONE_SORTIE_FPV,
      GameState.DRONE_RETURN_NORMAL,
      GameState.BUNKER_FPS,
    ];
    let previous: GameState = gsm.current;
    for (const next of path) {
      const ok = gsm.requestTransition(next, '정상 경로 검증');
      t.check(`정상 전이 ${previous} → ${next} 통과`, ok && gsm.current === next, `반환 ${ok}, 현재 ${gsm.current}`);
      previous = next;
    }
    t.equal('정상 경로 이벤트 4건 발행', published.length, 4);
    t.check(
      '이벤트 previous/current가 경로와 일치',
      published.every((e, i) => e.current === path[i] && e.previous === (i === 0 ? GameState.BUNKER_FPS : path[i - 1])),
    );

    gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
    gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
    const eventsBefore = published.length;
    const warningsBefore = logger.warnings.length;
    const illegal = gsm.requestTransition(GameState.PART_RESTORATION_VIEW, '불법 전이 검증');
    t.equal('불법 전이 DRONE_SORTIE_FPV → PART_RESTORATION_VIEW 차단 (false 반환)', illegal, false);
    t.equal('차단 후 상태 유지 (DRONE_SORTIE_FPV)', gsm.current, GameState.DRONE_SORTIE_FPV);
    t.equal('차단된 전이는 이벤트를 발행하지 않음', published.length, eventsBefore);
    t.check(
      '차단 시 명시적 경고 로그',
      logger.warnings.length === warningsBefore + 1 && logger.warnings[warningsBefore].includes('PART_RESTORATION_VIEW'),
      logger.warnings[warningsBefore] ?? '(경고 없음)',
    );
    t.equal('같은 상태로의 전이도 차단', gsm.requestTransition(GameState.DRONE_SORTIE_FPV), false);

    // 화이트리스트가 명세와 정확히 같은지 (전 상태 × 전 상태 49쌍)
    const spec: Record<GameState, GameState[]> = {
      BUNKER_FPS: ['DRONE_LINK_TRANSITION', 'PART_RESTORATION_VIEW', 'STAGE1_FINALE_BOARDING'],
      DRONE_LINK_TRANSITION: ['DRONE_SORTIE_FPV'],
      DRONE_SORTIE_FPV: ['DRONE_RETURN_NORMAL', 'DRONE_RETURN_EMERGENCY'],
      DRONE_RETURN_NORMAL: ['BUNKER_FPS'],
      DRONE_RETURN_EMERGENCY: ['BUNKER_FPS'],
      PART_RESTORATION_VIEW: ['BUNKER_FPS'],
      STAGE1_FINALE_BOARDING: ['BUNKER_FPS'],
    };
    const mismatches: string[] = [];
    for (const from of ALL_GAME_STATES) {
      for (const to of ALL_GAME_STATES) {
        const expected = spec[from].includes(to);
        const actual = new GameStateManager(new EventBus<GameEventMap>(logger), logger, from).requestTransition(to);
        if (expected !== actual) mismatches.push(`${from}→${to}`);
      }
    }
    t.check('전이 테이블 49쌍이 명세 화이트리스트와 일치', mismatches.length === 0, mismatches.join(', ') || '불일치 0건');
    t.check(
      '화이트리스트 상수 자체가 명세와 일치',
      ALL_GAME_STATES.every((s) => STATE_TRANSITION_WHITELIST[s].join() === spec[s].join()),
    );
  });
  return finish('A', '상태 전이 화이트리스트', t);
}

// ───────────────────────────── 테스트 B ─────────────────────────────
function testEmergencyPartProtection(): TestResult {
  const t = new TestCase();
  t.run('B', () => {
    const logger = new CaptureLogger();
    const bus = new EventBus<GameEventMap>(logger);
    const config = loadStage1BalanceConfig();
    const lossRatio = config.recovery.emergencyLossRatio;
    t.equal('설정 파일 LossRatio = 0.35', lossRatio, 0.35);

    const legsOrigin = { x: 12.5, y: 0, z: 31.25 };
    const parts = new PartProgressModel(bus, logger, { [ExosuitPartId.Legs]: legsOrigin });
    const cargo = new CargoHold(bus, 60);
    const inventory = new BunkerInventory(bus);
    const gsm = new GameStateManager(bus, logger);
    const partEvents: PartLifecycleChangedEvent[] = [];
    bus.subscribe('PartLifecycleChanged', (e) => partEvents.push(e));

    gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
    gsm.requestTransition(GameState.DRONE_SORTIE_FPV);

    // 출격 중 적재
    cargo.tryAddRaw(RawMaterialType.VolcanicSlag, 20);
    cargo.tryAddRaw(RawMaterialType.CharredScrap, 10);
    cargo.tryAddRaw(RawMaterialType.RawObsidian, 7);
    cargo.tryAddRaw(RawMaterialType.MagmaCrystal, 1);
    parts.transition(ExosuitPartId.Legs, PartLifecycleState.InDroneCargo);
    cargo.tryAddPart(ExosuitPartId.Legs);
    t.equal('석화 파츠는 일반 적재량에 포함되지 않음 (38)', cargo.currentLoad, 38);
    t.throws('PetrifiedPart를 일반 원자재로 싣는 것은 거부', () => cargo.tryAddRaw(RawMaterialType.PetrifiedPart, 1));

    // 게이지 0 → 긴급 귀환
    t.equal('DRONE_SORTIE_FPV → DRONE_RETURN_EMERGENCY 허용', gsm.requestTransition(GameState.DRONE_RETURN_EMERGENCY), true);
    const report = resolveEmergencyReturn({ cargo, inventory, parts }, lossRatio);

    // 기대값은 Floor(수량 * 0.35) 손실을 직접 계산해 비교
    const expectRetained = (n: number) => n - Math.floor(n * 0.35 + 1e-9);
    t.equal('슬래그 20 → 회수 13 (손실 7)', inventory.binAmount(RawMaterialType.VolcanicSlag), expectRetained(20));
    t.equal('고철 10 → 회수 7 (손실 3)', inventory.binAmount(RawMaterialType.CharredScrap), expectRetained(10));
    t.equal('흑요석 7 → 회수 5 (손실 2)', inventory.binAmount(RawMaterialType.RawObsidian), expectRetained(7));
    t.equal('마그마 결정 1 → 회수 1 (손실 0, 내림)', inventory.binAmount(RawMaterialType.MagmaCrystal), expectRetained(1));
    const totalLost = Object.values(report.lost).reduce((a, b) => a + (b ?? 0), 0);
    t.equal('총 손실 12개', totalLost, 12);
    t.check('손실 비율은 항상 35% 이하', totalLost / 38 <= 0.35, `${((totalLost / 38) * 100).toFixed(1)}%`);

    t.equal('Legs 파츠는 BuriedInField로 복귀', parts.stateOf(ExosuitPartId.Legs), PartLifecycleState.BuriedInField);
    t.equal('파츠 재스폰 1건 보고', report.partsRespawned.length, 1);
    const respawn = report.partsRespawned[0]?.position;
    t.check(
      '재스폰 좌표 = 원래 필드 좌표',
      !!respawn && respawn.x === legsOrigin.x && respawn.y === legsOrigin.y && respawn.z === legsOrigin.z,
      JSON.stringify(respawn),
    );
    t.equal('파츠는 벙커 회수함에 들어가지 않음', report.partsDelivered.length, 0);
    t.check(
      '파츠 이벤트 순서: InDroneCargo → BuriedInField',
      partEvents.map((e) => e.newState).join() === 'InDroneCargo,BuriedInField',
      partEvents.map((e) => e.newState).join(' → '),
    );
    t.equal('적재함 비워짐', cargo.currentLoad + cargo.carriedParts.length, 0);
    t.equal('DRONE_RETURN_EMERGENCY → BUNKER_FPS 허용', gsm.requestTransition(GameState.BUNKER_FPS), true);

    // 재스폰 후 다시 주울 수 있어야 진행 불능이 없다
    t.equal('재스폰된 파츠를 다시 적재 가능', parts.transition(ExosuitPartId.Legs, PartLifecycleState.InDroneCargo), true);

    // 대조군: 정상 귀환은 100% 이관
    const cargo2 = new CargoHold(bus, 60);
    const inventory2 = new BunkerInventory(bus);
    cargo2.tryAddRaw(RawMaterialType.VolcanicSlag, 20);
    cargo2.tryAddPart(ExosuitPartId.Legs);
    const normal = resolveNormalReturn({ cargo: cargo2, inventory: inventory2, parts });
    t.equal('대조군 정상 귀환: 슬래그 20 전부 이관', inventory2.binAmount(RawMaterialType.VolcanicSlag), 20);
    t.equal('대조군 정상 귀환: 파츠 InBunkerRecoveryBin', parts.stateOf(ExosuitPartId.Legs), PartLifecycleState.InBunkerRecoveryBin);
    t.equal('대조군 정상 귀환: 손실 없음', Object.keys(normal.lost).length, 0);
    t.equal('예기치 않은 오류 로그 없음', logger.errors.length, 0);
  });
  return finish('B', '긴급 귀환 파츠 보호 로직', t);
}

// ───────────────────────────── 테스트 C ─────────────────────────────
function testFormulas(): TestResult {
  const t = new TestCase();
  t.run('C', () => {
    // 손으로 계산한 기준값
    t.equal('ExponentialCost(50, 1.15, Lv1) = 50', evaluateExponentialCost(50, 1.15, 1), 50);
    t.equal('ExponentialCost(50, 1.15, Lv5) = Round(87.45…) = 87', evaluateExponentialCost(50, 1.15, 5), 87);
    t.equal('ExponentialCost(8, 1.45, Lv10) = Round(226.67…) = 227', evaluateExponentialCost(8, 1.45, 10), 227);
    t.near('LinearMultiplier(10, 0.35, Lv4) = 20.5', evaluateLinearMultiplier(10, 0.35, 4), 20.5);
    t.near('LinearMultiplier(2.2, 0.12, Lv1) = 2.2', evaluateLinearMultiplier(2.2, 0.12, 1), 2.2);
    t.near('AdditiveStep(20, 6, Lv5) = 44', evaluateAdditiveStep(20, 6, 5), 44);
    t.near('GaugeDrain(2, 1.0, 0) = 2', evaluateGaugeDrainPerSec(2, 1.0, 0), 2);
    t.near('GaugeDrain(2, 2.5, 0.5) = 3.333…', evaluateGaugeDrainPerSec(2, 2.5, 0.5), 10 / 3);
    t.near('GaugeDrain(1.5, 1.6, 0.75) = 1.371…', evaluateGaugeDrainPerSec(1.5, 1.6, 0.75), 2.4 / 1.75);

    // 임의 입력 200건: 명세 수식을 그대로 다시 써서 대조 (결정적 시드)
    const rand = mulberry32(20261215);
    let mismatches = 0;
    const samples: string[] = [];
    for (let i = 0; i < 200; i++) {
      const level = 1 + Math.floor(rand() * 40);
      const base = Math.round((1 + rand() * 500) * 100) / 100;
      const growth = 1 + rand() * 0.9;
      const factor = rand() * 0.6;
      const heat = [1.0, 1.6, 2.5][Math.floor(rand() * 3)];
      const cooling = Math.floor(rand() * 8) * 0.25;
      const expCost = Math.round(base * growth ** (level - 1));
      const expLinear = base * (1 + factor * (level - 1));
      const expDrain = (base * heat) / (1 + cooling);
      if (
        evaluateExponentialCost(base, growth, level) !== expCost ||
        Math.abs(evaluateLinearMultiplier(base, factor, level) - expLinear) > 1e-9 * Math.max(1, expLinear) ||
        Math.abs(evaluateGaugeDrainPerSec(base, heat, cooling) - expDrain) > 1e-9 * Math.max(1, expDrain)
      ) {
        mismatches++;
      }
      if (i < 3) samples.push(`lv${level} base${base} heat${heat} cool${cooling}`);
    }
    t.check('임의 레벨·열기 배율 200건 대조', mismatches === 0, `불일치 ${mismatches}건 (예: ${samples.join(' / ')})`);

    // 레벨이 오르면 비용·효과가 단조 증가 (사전 계산 테이블이 아니라 수식이라 레벨 상한 없이 계산됨)
    let monotonic = true;
    for (let lv = 1; lv < 60; lv++) {
      if (evaluateExponentialCost(8, 1.45, lv + 1) < evaluateExponentialCost(8, 1.45, lv)) monotonic = false;
      if (evaluateLinearMultiplier(10, 0.35, lv + 1) <= evaluateLinearMultiplier(10, 0.35, lv)) monotonic = false;
    }
    t.check('Lv.1~60 비용·효과 단조 증가', monotonic);

    // 잘못된 입력은 조용히 넘기지 않음
    t.throws('Level 0은 거부', () => evaluateExponentialCost(10, 1.2, 0));
    t.throws('소수 레벨은 거부', () => evaluateLinearMultiplier(10, 0.1, 2.5));
    t.throws('NaN 입력은 거부', () => evaluateGaugeDrainPerSec(Number.NaN, 1, 0));
    t.throws('coolingResistFactor = -1은 거부 (0으로 나누기)', () => evaluateGaugeDrainPerSec(2, 1, -1));

    // 설정 파일(JSON)의 수식 정의가 런타임에 계산되는지
    const config = loadStage1BalanceConfig();
    const power = findUpgrade(config, 'ChiselPower');
    t.near(
      `설정 ChiselPower Damage(Lv4) = ${describeFormula(power.effectFormula)} = 20.5`,
      evaluateFormula(power.effectFormula, 4),
      20.5,
    );
    const cooling = findUpgrade(config, 'ThermalCooling');
    t.near('설정 ThermalCooling CoolingResistFactor(Lv3) = 0.5', evaluateFormula(cooling.effectFormula, 3), 0.5);
    const zone1C = config.zones.find((z) => z.id === 'Zone1C');
    t.near(
      '설정 Zone1C 열기 배율로 소모량 계산: 2 * 2.5 / (1 + 0.5)',
      evaluateGaugeDrainPerSec(2, zone1C?.heatMultiplier ?? Number.NaN, evaluateFormula(cooling.effectFormula, 3)),
      10 / 3,
    );
  });
  return finish('C', '원본 수식 런타임 계산', t);
}

// ───────────────────────────── 테스트 D ─────────────────────────────
function testEventBus(): TestResult {
  const t = new TestCase();
  t.run('D', () => {
    const logger = new CaptureLogger();
    const bus = new EventBus<GameEventMap>(logger);
    const gsm = new GameStateManager(bus, logger);
    const parts = new PartProgressModel(bus, logger);

    let a = 0;
    let b = 0;
    const handlerA = () => a++;
    const unsubA = bus.subscribe('GameStateChanged', handlerA);
    const unsubA2 = bus.subscribe('GameStateChanged', handlerA); // 같은 핸들러 중복 구독
    const unsubB = bus.subscribe('GameStateChanged', () => b++);
    t.equal('같은 핸들러 중복 구독은 1개로 취급', bus.subscriberCount('GameStateChanged'), 2);

    gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
    t.equal('상태 변경 1회 → 구독자 A 정확히 1회 수신', a, 1);
    t.equal('상태 변경 1회 → 구독자 B 정확히 1회 수신', b, 1);

    gsm.requestTransition(GameState.PART_RESTORATION_VIEW); // 불법 → 발행 없음
    t.equal('차단된 전이는 구독자에게 전달되지 않음', a, 1);

    unsubA();
    unsubA2(); // 멱등
    unsubA();
    gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
    t.equal('구독 해제 후 A는 더 이상 받지 않음', a, 1);
    t.equal('B는 계속 수신', b, 2);
    unsubB();
    t.equal('모두 해제 후 구독자 0 (누수 없음)', bus.subscriberCount('GameStateChanged'), 0);

    // 디스패치 도중 자기 해제 + 다른 구독자 해제
    const order: string[] = [];
    let unsubSecond: () => void = () => {};
    const unsubFirst = bus.subscribe('PartLifecycleChanged', () => {
      order.push('first');
      unsubFirst();
      unsubSecond();
    });
    unsubSecond = bus.subscribe('PartLifecycleChanged', () => order.push('second'));
    const received: PartLifecycleChangedEvent[] = [];
    const unsubThird = bus.subscribe('PartLifecycleChanged', (e) => received.push(e));
    parts.transition(ExosuitPartId.ChestArmor, PartLifecycleState.InDroneCargo);
    t.check('디스패치 중 해제된 구독자는 호출되지 않음', order.join() === 'first', order.join(' → '));
    t.equal('나머지 구독자는 정상 수신', received.length, 1);
    t.check(
      '파츠 이벤트 페이로드 정확 (ChestArmor, InDroneCargo)',
      received[0]?.partId === ExosuitPartId.ChestArmor && received[0]?.newState === PartLifecycleState.InDroneCargo,
      JSON.stringify(received[0]),
    );
    t.check('페이로드는 동결되어 구독자가 바꿀 수 없음', Object.isFrozen(received[0]));

    parts.transition(ExosuitPartId.ChestArmor, PartLifecycleState.InBunkerRecoveryBin);
    t.equal('두 번째 파츠 변경도 정확히 1회만 전달', received.length, 2);
    const skipped = parts.transition(ExosuitPartId.ChestArmor, PartLifecycleState.MountedOnDock);
    t.equal('파츠 불법 전이(InBunkerRecoveryBin → MountedOnDock) 차단', skipped, false);
    t.equal('차단된 파츠 전이는 발행 없음', received.length, 2);
    unsubThird();
    t.equal('파츠 채널 구독자 0 (누수 없음)', bus.subscriberCount('PartLifecycleChanged'), 0);

    // 한 구독자의 예외가 다른 구독자를 막지 않음
    let afterThrow = 0;
    const u1 = bus.subscribe('UpgradeLevelChanged', () => {
      throw new Error('의도된 테스트 예외');
    });
    const u2 = bus.subscribe('UpgradeLevelChanged', () => afterThrow++);
    bus.publish('UpgradeLevelChanged', { upgradeId: 'ChiselPower', newLevel: 2 });
    t.equal('예외 구독자 뒤의 구독자도 수신', afterThrow, 1);
    t.equal('예외는 오류 로그로 격리', logger.errors.length, 1);
    u1();
    u2();

    // once는 한 번만
    let onceCount = 0;
    bus.once('CargoUpdated', () => onceCount++);
    bus.publish('CargoUpdated', { currentLoad: 1, maxCapacity: 20 });
    bus.publish('CargoUpdated', { currentLoad: 2, maxCapacity: 20 });
    t.equal('once 구독은 한 번만 수신 후 자동 해제', onceCount, 1);

    // 발행 안에서 무한히 다시 발행해도 멈춤
    const loop = bus.subscribe('GaugeState', (e) => bus.publish('GaugeState', e));
    bus.publish('GaugeState', { current: 1, max: 1, isWarning: false, isDepleted: false });
    loop();
    t.check('무한 재발행은 깊이 제한으로 차단', logger.errors.some((m) => m.includes('재귀 깊이')));
    t.equal('테스트 종료 후 전체 구독자 0', bus.subscriberCount(), 0);
  });
  return finish('D', '이벤트 버스 발행·구독', t);
}

function formatReport(tests: readonly TestResult[]): string {
  const lines: string[] = ['===== Step 1 Architecture Verifier ====='];
  for (const test of tests) {
    lines.push(`[${test.pass ? 'PASS' : 'FAIL'}] 테스트 ${test.id}: ${test.title} (${test.checks.filter((c) => c.pass).length}/${test.checks.length})`);
    for (const check of test.checks) {
      lines.push(`   ${check.pass ? 'ok  ' : 'FAIL'} ${check.name}${check.detail ? ` — ${check.detail}` : ''}`);
    }
  }
  const pass = tests.every((test) => test.pass);
  lines.push(`===== 결과: ${pass ? 'ALL PASS' : 'FAIL'} (${tests.filter((x) => x.pass).length}/${tests.length}) =====`);
  return lines.join('\n');
}

export function runStep1Verification(output: Pick<ILogger, 'info' | 'error'> = console): Step1Report {
  const tests = [testStateWhitelist(), testEmergencyPartProtection(), testFormulas(), testEventBus()];
  const pass = tests.every((test) => test.pass);
  const text = formatReport(tests);
  if (pass) output.info(text);
  else output.error(text);
  return { pass, tests, text };
}
