/**
 * 터미널 실행용: `npm run verify` (Step 1 + Step 2). 하나라도 실패하면 종료 코드 1.
 * Node의 TypeScript 타입 제거 실행 기능으로 그대로 돌린다.
 */
import { runStep1Verification } from './Step1ArchitectureVerifier.ts';
import { runStep2Verification } from './Step2RigVerifier.ts';

const step1 = runStep1Verification(console);
const step2 = await runStep2Verification(console);
const nodeProcess = (globalThis as { process?: { exitCode?: number } }).process;
if (nodeProcess) nodeProcess.exitCode = step1.pass && step2.pass ? 0 : 1;
