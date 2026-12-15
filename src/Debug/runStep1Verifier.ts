/**
 * 터미널 실행용: `npm run verify:step1`
 * Node의 TypeScript 타입 제거 실행 기능으로 그대로 돌린다. 실패하면 종료 코드 1.
 */
import { runStep1Verification } from './Step1ArchitectureVerifier.ts';

const report = runStep1Verification(console);
const nodeProcess = (globalThis as { process?: { exitCode?: number } }).process;
if (nodeProcess) nodeProcess.exitCode = report.pass ? 0 : 1;
