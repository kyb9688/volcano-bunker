import type { ILogger } from '../Core/Contracts/CommonTypes.ts';

/** 검증 하네스 공용 도구 (Step 1, Step 2 … 공용). DOM·WebGL에 의존하지 않는다. */

export interface CheckResult {
  readonly name: string;
  readonly pass: boolean;
  readonly detail: string;
}

export interface TestResult {
  readonly id: string;
  readonly title: string;
  readonly pass: boolean;
  readonly checks: readonly CheckResult[];
}

export interface VerificationReport {
  readonly pass: boolean;
  readonly tests: readonly TestResult[];
  readonly text: string;
}

/** 경고·오류를 모아 두는 로거. */
export class CaptureLogger implements ILogger {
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

export class TestCase {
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
    this.check(name, pass, pass ? `≈ ${round(actual)}` : `기대 ${round(expected)} ± ${tolerance}, 실제 ${round(actual)}`);
  }

  throws(name: string, fn: () => unknown): void {
    try {
      fn();
      this.check(name, false, '예외가 나야 하는데 통과함');
    } catch (error) {
      this.check(name, true, `예외: ${(error as Error).message.split('\n')[0]}`);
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

export function finishTest(id: string, title: string, test: TestCase): TestResult {
  return { id, title, pass: test.checks.length > 0 && test.checks.every((c) => c.pass), checks: test.checks };
}

export function formatReport(title: string, tests: readonly TestResult[]): string {
  const lines: string[] = [`===== ${title} =====`];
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

export function buildReport(title: string, tests: readonly TestResult[], output: Pick<ILogger, 'info' | 'error'>): VerificationReport {
  const pass = tests.every((test) => test.pass);
  const text = formatReport(title, tests);
  if (pass) output.info(text);
  else output.error(text);
  return { pass, tests, text };
}

/** 결정적 의사난수 (매 실행 같은 입력). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(6).replace(/0+$/, '');
}
