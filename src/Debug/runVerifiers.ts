/**
 * 터미널 실행용: `npm run verify` (Step 1 ~ Step 8 + 대규모 개편). 하나라도 실패하면 종료 코드 1.
 * Node의 TypeScript 타입 제거 실행 기능으로 그대로 돌린다.
 */
import { runStep1Verification } from './Step1ArchitectureVerifier.ts';
import { runStep2Verification } from './Step2RigVerifier.ts';
import { runStep3Verification } from './Step3HarvestVerifier.ts';
import { runStep4Verification } from './Step4ExteriorVerifier.ts';
import { runStep5Verification } from './Step5BunkerVerifier.ts';
import { runStep6Verification } from './Step6WorkshopVerifier.ts';
import { runStep7Verification } from './Step7RestorationVerifier.ts';
import { runStep8Verification } from './Step8FinaleVerifier.ts';
import { runOverhaulVerification } from './OverhaulStage1Verifier.ts';

const step1 = runStep1Verification(console);
const step2 = await runStep2Verification(console);
const step3 = await runStep3Verification(console);
const step4 = await runStep4Verification(console);
const step5 = await runStep5Verification(console);
const step6 = await runStep6Verification(console);
const step7 = await runStep7Verification(console);
const step8 = await runStep8Verification(console);
const overhaul = await runOverhaulVerification(console);
const nodeProcess = (globalThis as { process?: { exitCode?: number } }).process;
if (nodeProcess) nodeProcess.exitCode = step1.pass && step2.pass && step3.pass && step4.pass && step5.pass && step6.pass && step7.pass && step8.pass && overhaul.pass ? 0 : 1;
