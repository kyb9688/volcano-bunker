/**
 * Step 7 자동 검증 — 파츠 복원대 10초 수동 박리 의식 + 중앙 엑소슈트 도크 물리 장착.
 * Step 5와 같은 헤드리스 시뮬레이션(Rapier + 상태 머신 + 1.8m 인간 + 양손 운반 + 시선 상호작용)에서
 * 실제 입력 경로(E 키 press, 화면 좌표 마우스 down/move/up, A·D 축)만으로 끝까지 진행한다.
 *  1. 바이스 고정 + 턴테이블 회전: [E] → PART_RESTORATION_VIEW·ClampedOnBench·바이스 0.3s·카메라 0.45s 포커스·포인터 잠금 해제 정책, A·D/우드래그 회전
 *  2. 열선 박리 + 90% 자동 마무리: 청크마다 0.09s 체류 → Rapier 동적 강체 분리·트레이 낙하·1.4s 소멸, 15/16에서 남은 껍질 일괄 탈락 → Stripped
 *  3. 전원 시험: 스위치 먼저 → 거부, 집게 클릭 → 0.28s 포물선 체결 → 스위치 → 0.85s LED 2.5 → PowerTested → 양손 회수·BUNKER_FPS 복귀
 *  4. 도크 장착: 손에 든 파츠 슬롯만 홀로그램, "[E] 파츠 도크 장착: {파츠명}", 0.4s 안착 → 렌치 0.65s → MountedOnDock·LED 청록
 *  5. 5/5 완성: 나머지 4종 의식 반복 → 비콘 청록·잠금 커버 개방·기동 레버(Step 8 요청 이벤트)
 *  + 설정 파서 교차 검사
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { autoFinishChunkThreshold, loadPartRestorationConfig, parsePartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';
import rawRestoration from '../Data/Configs/part_restoration.config.json' with { type: 'json' };
import { GAME_STATE_POLICIES, GameState } from '../Core/StateMachine/GameState.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState } from '../Data/Enums/index.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import { CarryablePartItem } from '../Bunker/Carry/CarryItems.ts';
import { DT, createSim, frame, lookAtWorld, run, standAt } from './Step5BunkerVerifier.ts';
import type { Sim } from './Step5BunkerVerifier.ts';
import { BENCH_STAND_DISTANCE, DOCK_STAND_DISTANCE } from './Step7RestorationHarness.ts';
import { TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const CFG = loadPartRestorationConfig();
const B = CFG.bench;
const P = CFG.powerTest;
const D = CFG.assemblyDock;
const CYAN = '#00E5FF';
const LOCKED = '#FF4D1A';

interface Rec {
  bench: GameEventMap['RestorationBenchChanged'][];
  chunks: GameEventMap['CrustChunkDetached'][];
  states: string[];
  mounted: GameEventMap['DockPartMounted'][];
  complete: number;
  ignition: number;
}

function record(sim: Sim): Rec {
  const r: Rec = { bench: [], chunks: [], states: [], mounted: [], complete: 0, ignition: 0 };
  sim.bus.subscribe('RestorationBenchChanged', (e) => r.bench.push(e));
  sim.bus.subscribe('CrustChunkDetached', (e) => r.chunks.push(e));
  sim.bus.subscribe('GameStateChanged', (e) => r.states.push(`${e.previous}>${e.current}`));
  sim.bus.subscribe('DockPartMounted', (e) => r.mounted.push(e));
  sim.bus.subscribe('ExosuitDockCompleted', () => r.complete++);
  sim.bus.subscribe('ExosuitIgnitionRequested', () => r.ignition++);
  return r;
}

/** 필드 → 드론 화물 → 회수함 (Step 5 회수 경로) 후 실물 스폰. */
function spawnParts(sim: Sim, ids: readonly ExosuitPartId[]): void {
  for (const id of ids) {
    sim.parts.transition(id, PartLifecycleState.InDroneCargo);
    sim.parts.transition(id, PartLifecycleState.InBunkerRecoveryBin);
  }
  sim.hangar.bin.reconcile('normal');
}

function partItem(sim: Sim, id: ExosuitPartId): CarryablePartItem | undefined {
  return sim.hangar.bin.allPartItems.find((p) => p.partId === id) as CarryablePartItem | undefined;
}

/** 작업대 앞에 서서 작업대 앞면을 바라본다. */
function faceBench(sim: Sim): void {
  const bench = sim.hangar.bench;
  const s = bench.standingSpot(BENCH_STAND_DISTANCE);
  standAt(sim, s.x, s.z, s.yawDeg, -30);
  lookAtWorld(sim, bench.frame.toWorld([0, 0.8, 0.55]));
}

/** 월드 점 → 화면 정규 좌표. */
function ndc(sim: Sim, w: THREE.Vector3): { x: number; y: number } {
  sim.camera.updateMatrixWorld();
  const p = w.clone().project(sim.camera);
  return { x: p.x, y: p.y };
}

/** 앞을 보는 붙은 청크 하나 (카메라 쪽 법선). */
function facingChunk(sim: Sim): number {
  const bench = sim.hangar.bench;
  const cam = sim.camera.getWorldPosition(new THREE.Vector3());
  let best = -1;
  let bestDot = 0.25;
  bench.chunks.forEach((c, i) => {
    if (!c.isAttached) return;
    const p = c.mesh.getWorldPosition(new THREE.Vector3());
    const dot = c.worldNormal(new THREE.Vector3()).dot(cam.clone().sub(p).normalize());
    if (dot > bestDot) {
      bestDot = dot;
      best = i;
    }
  });
  return best;
}

/**
 * 실제 마우스처럼 박리한다: 정면 청크를 겨눠 좌클릭을 누른 채 유지, 떨어지면 다음 청크로 커서를 옮긴다.
 * 정면에 남은 청크가 없으면 A·D(축 +1)로 턴테이블을 돌린다. 반환: 걸린 시간(초)·프레임별 기록.
 */
function stripByMouse(sim: Sim, maxSec = 40): { seconds: number; firstDetachFrames: number } {
  const bench = sim.hangar.bench;
  let t = 0;
  let firstDetachFrames = -1;
  let frames = 0;
  let target = -1;
  let held = false;
  while (bench.state === 'STRIPPING' && t < maxSec) {
    if (target < 0 || !bench.chunks[target]?.isAttached) {
      target = facingChunk(sim);
      if (held) {
        bench.pointerUp(0);
        held = false;
      }
    }
    if (target < 0) {
      bench.setRotateAxis(1);
    } else {
      bench.setRotateAxis(0);
      const p = ndc(sim, bench.chunks[target].mesh.getWorldPosition(new THREE.Vector3()));
      if (!held) {
        bench.pointerDown(p.x, p.y, 0);
        held = true;
      } else bench.pointerMove(p.x, p.y, 0);
    }
    frame(sim);
    frames++;
    t += DT;
    if (firstDetachFrames < 0 && bench.removedChunks > 0) firstDetachFrames = frames;
  }
  bench.pointerUp(0);
  bench.setRotateAxis(0);
  return { seconds: t, firstDetachFrames };
}

function clickWorld(sim: Sim, w: THREE.Vector3): void {
  const p = ndc(sim, w);
  sim.hangar.bench.pointerDown(p.x, p.y, 0);
  sim.hangar.bench.pointerUp(0);
}

/** 파츠 하나의 복원 의식 전체 (회수함 → 바이스 → 박리 → 통전 → 양손). */
function fullRitual(sim: Sim, id: ExosuitPartId, stripSeconds?: number[]): boolean {
  const item = partItem(sim, id);
  if (!item || !sim.carry.pickUp(item)) return false;
  run(sim, 0.4);
  faceBench(sim);
  if (sim.interaction.press() !== 'place') return false;
  run(sim, 0.5);
  const strip = stripByMouse(sim);
  stripSeconds?.push(strip.seconds);
  run(sim, 0.4);
  const bench = sim.hangar.bench;
  clickWorld(sim, bench.clampWorld(0));
  run(sim, P.clampSnapDurationSec + 0.05);
  clickWorld(sim, bench.switchWorld());
  run(sim, 3, () => sim.gsm.current === GameState.BUNKER_FPS && !bench.cameraOverride.active);
  run(sim, 0.4);
  return sim.carry.heldItem === item && sim.parts.stateOf(id) === PartLifecycleState.PowerTested;
}

/** 기동 레버 앞에 서서 바라보고 E. */
function pressLever(sim: Sim): string {
  const lw = sim.hangar.dock.leverWorld();
  const o = sim.hangar.origin;
  standAt(sim, lw.x - o.x, lw.z - o.z - 1.1, 180, -20);
  run(sim, 0.1);
  lookAtWorld(sim, lw);
  run(sim, 0.05);
  return sim.interaction.press();
}

/** 도크 정면에 서서 손에 든 파츠 슬롯을 바라보고 E. */
function mountHeld(sim: Sim, id: ExosuitPartId): { prompt: string | null; press: string } {
  const c = sim.hangar.dock.centerWorld();
  const o = sim.hangar.origin;
  standAt(sim, c.x - o.x, c.z - o.z - DOCK_STAND_DISTANCE, 180, 0);
  run(sim, 0.1);
  lookAtWorld(sim, sim.hangar.dock.slotWorld(id));
  run(sim, 0.05);
  const prompt = sim.interaction.focus.prompt;
  const press = sim.interaction.press();
  return { prompt, press };
}

// ───────────────────────── 1. 바이스 고정 + 턴테이블 ─────────────────────────
function testClampAndTurntable(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    const r = record(sim);
    const bench = sim.hangar.bench;
    spawnParts(sim, ['Legs']);
    const item = partItem(sim, 'Legs');
    t.check('회수함에 석화 Legs 실물', item !== undefined);
    if (!item) return;
    t.check('양손으로 집기', sim.carry.pickUp(item));
    run(sim, 0.4);
    faceBench(sim);
    const f = sim.interaction.focus;
    t.check('작업대 응시 라벨 "[E] 파츠 복원대 바이스에 고정"', (f.prompt ?? '').startsWith('[E] 파츠 복원대 바이스에 고정'), f.prompt ?? '');
    t.equal('E → 바이스에 놓기(place)', sim.interaction.press(), 'place');
    t.equal('GameState → PART_RESTORATION_VIEW', sim.gsm.current, GameState.PART_RESTORATION_VIEW);
    t.check('상태 정책: 포인터 잠금 해제(자유 커서)·이동 잠금', !GAME_STATE_POLICIES[sim.gsm.current].cursorLocked && !GAME_STATE_POLICIES[sim.gsm.current].movementEnabled);
    t.equal('PartLifecycle → ClampedOnBench', sim.parts.stateOf('Legs'), PartLifecycleState.ClampedOnBench);
    t.equal('복원대 상태 CLAMPED', bench.state, 'CLAMPED');
    t.check('양손 비움 + 운반 물체는 설비가 붙잡음', !sim.carry.isHoldingItem && item.heldByFixture);
    t.check('카메라 덮어쓰기 시작', bench.cameraOverride.active);
    t.equal('E 한 번으로는 끝나지 않음: 복원 시점에서 E는 무시', sim.interaction.press(), 'none');
    const startGap = bench.viseHalfGap;
    run(sim, B.viseClampDurationSec * 0.5);
    t.check('바이스 턱이 안쪽으로 이동 중 (0.3s 보간)', bench.viseHalfGap < startGap && bench.viseHalfGap > bench.gripHalfGap, `${bench.viseHalfGap.toFixed(3)}`);
    t.equal('0.15s 시점 아직 CLAMPED', bench.state, 'CLAMPED');
    run(sim, B.cameraFocusDurationSec);
    t.near('바이스 물림 = 파츠 반폭 + 여유', bench.viseHalfGap, bench.gripHalfGap, 1e-6);
    t.check('바이스가 파츠를 실제로 물음 (열림 폭보다 좁다)', bench.gripHalfGap < B.viseOpenHalfGapMeters);
    t.equal('카메라 포커스 끝 → STRIPPING', bench.state, 'STRIPPING');
    const tt = bench.turntableTopWorld();
    const camPos = bench.cameraOverride.position;
    t.near('카메라 높이 = 턴테이블 윗면 + 0.58', camPos.y - tt.y, B.cameraFocusOffset[1], 1e-3);
    t.near('카메라 거리(수평) = 0.72', Math.hypot(camPos.x - tt.x, camPos.z - tt.z), Math.hypot(B.cameraFocusOffset[0], B.cameraFocusOffset[2]), 1e-3);
    t.near('포커스 FOV', bench.cameraOverride.fovDeg, B.cameraFocusFovDeg, 1e-6);
    t.near('메인 카메라가 덮어쓰기 자세를 따른다', sim.camera.position.distanceTo(camPos), 0, 1e-6);
    t.check('RestorationBenchChanged: CLAMPED → STRIPPING', r.bench.some((e) => e.state === 'CLAMPED') && r.bench.at(-1)?.state === 'STRIPPING');
    // A·D 회전
    const a0 = bench.turntableAngleRad;
    bench.setRotateAxis(1);
    run(sim, 0.5);
    bench.setRotateAxis(0);
    t.near('D 0.5s → +2.4×0.5 rad', bench.turntableAngleRad - a0, B.turntableRotateSpeedRadPerSec * 0.5, B.turntableRotateSpeedRadPerSec * DT * 1.01);
    const a1 = bench.turntableAngleRad;
    bench.setRotateAxis(-1);
    run(sim, 0.25);
    bench.setRotateAxis(0);
    t.near('A 0.25s → −0.6 rad', bench.turntableAngleRad - a1, -B.turntableRotateSpeedRadPerSec * 0.25, B.turntableRotateSpeedRadPerSec * DT * 1.01);
    // 우클릭 드래그
    const a2 = bench.turntableAngleRad;
    bench.pointerDown(0, 0, 2);
    bench.pointerMove(0.1, 0, 120);
    bench.pointerUp(2);
    frame(sim);
    t.near('우클릭 드래그 120px → 120 × 0.009 rad', bench.turntableAngleRad - a2, 120 * B.rightDragRadPerPixel, 1e-9);
    // 바이스·파츠가 턴테이블과 같이 돈다
    const holder = bench.partHolderNode;
    holder.updateWorldMatrix(true, false);
    const q = holder.getWorldQuaternion(new THREE.Quaternion());
    const yaw = new THREE.Euler().setFromQuaternion(q, 'YXZ').y;
    const expected = THREE.MathUtils.euclideanModulo(bench.frame.yaw + bench.turntableAngleRad + Math.PI, Math.PI * 2) - Math.PI;
    t.near('파츠 홀더(바이스 위)도 턴테이블 각도로 회전', yaw, expected, 1e-4);
    t.equal('아직 껍질 0/16 (회전만으로는 박리 없음)', bench.removedChunks, 0);
  });
  return finishTest('step7.vise_turntable', '바이스 고정 + 턴테이블 회전 + 시점 전환', t);
}

// ───────────────────────── 2. 열선 박리 + 90% 자동 마무리 ─────────────────────────
function testStripping(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    const r = record(sim);
    const bench = sim.hangar.bench;
    spawnParts(sim, ['ChestArmor']);
    const item = partItem(sim, 'ChestArmor')!;
    sim.carry.pickUp(item);
    run(sim, 0.4);
    faceBench(sim);
    sim.interaction.press();
    run(sim, 0.6);
    t.equal('STRIPPING 진입', bench.state, 'STRIPPING');
    t.equal('껍질 청크 16개 (설정)', bench.chunks.length, B.crustChunkCount);
    // 허공 클릭은 가열하지 않는다
    bench.pointerDown(0.98, 0.98, 0);
    run(sim, 0.3);
    bench.pointerUp(0);
    t.equal('빈 공간 드래그 → 박리 없음', bench.removedChunks, 0);
    // 첫 청크: 체류 시간 확인
    const i0 = facingChunk(sim);
    t.check('정면 청크 존재', i0 >= 0);
    const c0 = bench.chunks[i0];
    const p0 = ndc(sim, c0.mesh.getWorldPosition(new THREE.Vector3()));
    bench.pointerDown(p0.x, p0.y, 0);
    const dwellFrames = Math.ceil(B.stripHeatDwellSec / DT - 1e-9);
    run(sim, (dwellFrames - 1) * DT);
    t.check(`${dwellFrames - 1}프레임: 아직 붙어 있고 달아오름 (uHeatGlow > 0.5)`, c0.isAttached && c0.heatGlow > 0.5, `glow ${c0.heatGlow.toFixed(2)}`);
    t.check('노즐이 히트 지점으로 이동 + 가열 중', bench.nozzleActive && bench.nozzleHeat === 1);
    const hit = bench.lastHitWorld;
    t.check('노즐 끝이 히트 지점 바로 위 (호버 3.5cm + 추종, ≤ 8cm)', hit !== null && bench.nozzleTipWorld().distanceTo(hit) < 0.08, hit ? `${bench.nozzleTipWorld().distanceTo(hit).toFixed(3)} m` : '');
    run(sim, 2 * DT);
    bench.pointerUp(0);
    t.check('체류 0.09s 도달 → 분리 (파사삭)', !c0.isAttached);
    const ev0 = r.chunks[0];
    t.check('CrustChunkDetached(heat, 1/16)', ev0?.cause === 'heat' && ev0.removedChunks === 1 && ev0.totalChunks === 16);
    const body = c0.rigidBody;
    t.check('Rapier 동적 강체 + CCD', body !== null && body.isDynamic() && body.isCcdEnabled());
    t.check('임펄스 1.4~2.8 N·s', c0.detachImpulse >= B.chunkDetachImpulseMin - 1e-9 && c0.detachImpulse <= B.chunkDetachImpulseMax + 1e-9, c0.detachImpulse.toFixed(2));
    const v = body ? body.linvel() : { x: 0, y: 0, z: 0 };
    t.check('위·바깥으로 튐 (vy = J/m 범위 안)', v.y > 0.3 && Math.hypot(v.x, v.y, v.z) <= B.chunkDetachImpulseMax / B.chunkMassKg + 1e-6, `vy ${v.y.toFixed(2)} |v| ${Math.hypot(v.x, v.y, v.z).toFixed(2)}`);
    run(sim, 0.8);
    const top = bench.turntableTopWorld().y - B.turntableHeightMeters;
    const cp = c0.mesh.getWorldPosition(new THREE.Vector3());
    const local = bench.frame.group.worldToLocal(cp.clone());
    t.check('0.8s 뒤: 트레이 위로 떨어져 멈춤 (작업대 윗면 근처, 트레이 안)', cp.y > top - 0.02 && cp.y < top + 0.35 && Math.abs(local.x) < 1.1 && Math.abs(local.z) < 0.55, `y ${cp.y.toFixed(2)} (윗면 ${top.toFixed(2)}) local ${local.x.toFixed(2)},${local.z.toFixed(2)}`);
    run(sim, B.chunkLifetimeSec);
    t.equal('1.4s 수명 뒤 페이드아웃·제거', c0.phase, 'gone');
    // 나머지: 마우스 드래그 + A·D 회전으로 계속
    const res = stripByMouse(sim);
    const threshold = autoFinishChunkThreshold(B.crustChunkCount, B.autoFinishStrippedRatio);
    const heatEvents = r.chunks.filter((e) => e.cause === 'heat').length;
    const autoEvents = r.chunks.filter((e) => e.cause === 'autoFinish').length;
    t.equal('수동 박리 청크 수 = 90% 임계 (15)', heatEvents, threshold);
    t.equal('남은 1개는 자동 일괄 탈락', autoEvents, B.crustChunkCount - threshold);
    t.check('수동 14개까지는 자동 마무리 안 함', r.chunks.slice(0, threshold - 1).every((e) => e.cause === 'heat'));
    t.equal('PartLifecycle → Stripped', sim.parts.stateOf('ChestArmor'), PartLifecycleState.Stripped);
    t.equal('POWER_TEST 진입 (awaitClamp)', `${bench.state}/${bench.powerStep}`, 'POWER_TEST/awaitClamp');
    t.check('회전으로 뒷면까지 돌려 가며 박리 (턴테이블 각 > 0)', bench.turntableAngleRad > 0.3, bench.turntableAngleRad.toFixed(2));
    t.check(`의식 시간이 즉시가 아님 (나머지 박리 ${res.seconds.toFixed(1)}s ≥ 2s)`, res.seconds >= 2);
    t.equal('제거율 100%', bench.strippedRatio, 1);
  });
  return finishTest('step7.stripping', '열선 박리(체류·Rapier 청크) + 90% 자동 마무리', t);
}

// ───────────────────────── 3. 전원 시험 + 양손 회수 ─────────────────────────
function testPowerTest(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const r = record(sim);
    const bench = sim.hangar.bench;
    spawnParts(sim, ['HelmetVisor']);
    const item = partItem(sim, 'HelmetVisor')!;
    sim.carry.pickUp(item);
    run(sim, 0.4);
    faceBench(sim);
    sim.interaction.press();
    run(sim, 0.6);
    stripByMouse(sim);
    run(sim, 0.3);
    t.equal('POWER_TEST/awaitClamp', `${bench.state}/${bench.powerStep}`, 'POWER_TEST/awaitClamp');
    const notices: string[] = [];
    sim.bus.subscribe('BunkerNotice', (e) => notices.push(e.text));
    clickWorld(sim, bench.switchWorld());
    run(sim, 0.1);
    t.equal('스위치 먼저 클릭 → 거부 (집게 대기 유지)', bench.powerStep, 'awaitClamp');
    t.check('거부 알림', notices.some((n) => n.includes('먼저 전원 집게')));
    const restPos = bench.clampWorld(0);
    clickWorld(sim, bench.clampWorld(0));
    run(sim, P.clampSnapDurationSec * 0.5);
    const mid = bench.clampWorld(0);
    t.check('집게 날아가는 중 (포물선: 출발점보다 높이 뜸)', mid.y > restPos.y - 0.05 && bench.powerStep === 'awaitClamp', `y ${mid.y.toFixed(3)}`);
    run(sim, P.clampSnapDurationSec * 0.5 + 0.03);
    t.equal('0.28s 뒤 단자 체결 → awaitSwitch', bench.powerStep, 'awaitSwitch');
    const term = bench.model!.terminals[0].getWorldPosition(new THREE.Vector3());
    t.check('집게가 황동 단자 위치에 물림 (≤ 1cm)', bench.clampWorld(0).distanceTo(term) < 0.01, `${bench.clampWorld(0).distanceTo(term).toFixed(4)} m`);
    t.near('아직 LED 꺼짐', bench.model!.ledEmissive, 0, 1e-9);
    clickWorld(sim, bench.switchWorld());
    t.equal('스위치 클릭 → spinUp', bench.powerStep, 'spinUp');
    run(sim, 0.15);
    t.check('토글 레버가 위로 젖혀짐 (각도 부호 반전)', bench.switchAngleDeg < 0, `${bench.switchAngleDeg.toFixed(1)}°`);
    run(sim, P.spinUpDurationSec * 0.5 - 0.15);
    const half = bench.model!.ledEmissive;
    t.check('0.42s: LED 점등 진행 중 (0 < e < 2.5)', half > 0.2 && half < P.ledPoweredEmissive - 0.2, half.toFixed(2));
    t.equal('spinUp 중에는 아직 Stripped', sim.parts.stateOf('HelmetVisor'), PartLifecycleState.Stripped);
    run(sim, P.spinUpDurationSec * 0.5 + 0.02);
    t.near('0.85s: LED 최대 2.5', bench.model!.ledEmissive, P.ledPoweredEmissive, 1e-6);
    run(sim, P.completeChimeDelaySec);
    t.equal('PartLifecycle → PowerTested', sim.parts.stateOf('HelmetVisor'), PartLifecycleState.PowerTested);
    t.equal('COMPLETE_AND_PICKUP', bench.state, 'COMPLETE_AND_PICKUP');
    run(sim, Math.max(P.clampSnapDurationSec, P.viseReleaseDurationSec) + P.pickupDelaySec + 0.03);
    t.check('바이스 풀림', bench.viseHalfGap > bench.gripHalfGap + 0.02, bench.viseHalfGap.toFixed(3));
    t.check('빛나는 복원 파츠가 양손에', sim.carry.heldItem === item);
    t.check('운반 물체에 복원 본체(LED 2.5) 부착', item.restoredModelNode !== null);
    t.equal('카메라 복귀 중엔 아직 PART_RESTORATION_VIEW', sim.gsm.current, GameState.PART_RESTORATION_VIEW);
    run(sim, B.cameraFocusDurationSec + 0.03);
    t.equal('카메라 1.8m 눈 복귀 → BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    t.check('카메라 덮어쓰기 끝', !bench.cameraOverride.active);
    const eye = sim.human.eyeNode.getWorldPosition(new THREE.Vector3());
    t.near('메인 카메라 = 인간 눈', sim.camera.position.distanceTo(eye), 0, 0.02);
    t.equal('복원대 EMPTY 복귀', bench.state, 'EMPTY');
    t.check('상태 전이 기록: BUNKER_FPS > PART_RESTORATION_VIEW > BUNKER_FPS', r.states.join(',').includes('BUNKER_FPS>PART_RESTORATION_VIEW') && r.states.at(-1) === 'PART_RESTORATION_VIEW>BUNKER_FPS');
    t.check('들고 있는 파츠가 PowerTested 라벨', item.partState === PartLifecycleState.PowerTested);
  });
  return finishTest('step7.power_test', '전원 집게 → 토글 스위치 → LED 점등 → 양손 회수', t);
}

// ───────────────────────── 4. 도크 장착 ─────────────────────────
function testDockMount(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const sim = createSim();
    const r = record(sim);
    const dock = sim.hangar.dock;
    spawnParts(sim, ['PileBunkerArm']);
    t.check('PileBunkerArm 복원 의식 완료', fullRitual(sim, 'PileBunkerArm'));
    run(sim, 0.1);
    t.check('들고 있는 파츠 슬롯만 홀로그램', dock.hologramVisible('PileBunkerArm') && ALL_EXOSUIT_PARTS.filter((p) => p !== 'PileBunkerArm').every((p) => !dock.hologramVisible(p)));
    const o1 = dock.hologramOpacity();
    run(sim, 0.3);
    t.check('홀로그램 맥동 (불투명도 변함, 범위 안)', Math.abs(dock.hologramOpacity() - o1) > 1e-3 && dock.hologramOpacity() >= D.hologramOpacityRange[0] - 1e-9 && dock.hologramOpacity() <= D.hologramOpacityRange[1] + 1e-9);
    t.equal('장착 전 LED 주황', dock.ledColorHex('PileBunkerArm'), LOCKED);
    const m = mountHeld(sim, 'PileBunkerArm');
    t.check('슬롯 응시 라벨 "[E] 파츠 도크 장착: …"', (m.prompt ?? '').startsWith('[E] 파츠 도크 장착: '), m.prompt ?? '(없음)');
    t.equal('E → 장착(place)', m.press, 'place');
    t.equal('홀로그램 숨김', dock.hologramVisible('PileBunkerArm'), false);
    t.equal('안착 단계', dock.mountPhase, 'snap');
    t.equal('아직 PowerTested (볼트 전)', sim.parts.stateOf('PileBunkerArm'), PartLifecycleState.PowerTested);
    run(sim, D.mountSnapDurationSec + 0.02);
    const item = dock.mountedItem('PileBunkerArm')!;
    const slot = dock.slotWorld('PileBunkerArm');
    t.check('0.4s 뒤 슬롯 정위치 (≤ 1cm)', item.visual.getWorldPosition(new THREE.Vector3()).distanceTo(slot) < 0.01, item.visual.getWorldPosition(new THREE.Vector3()).distanceTo(slot).toFixed(4));
    t.check('정비 암 스윙 단계', dock.mountPhase === 'swing');
    run(sim, D.wrenchSwingDurationSec);
    t.equal('렌치 체결 단계', dock.mountPhase, 'tighten');
    run(sim, D.wrenchTightenDurationSec * 0.5);
    t.equal('조이는 중엔 아직 PowerTested', sim.parts.stateOf('PileBunkerArm'), PartLifecycleState.PowerTested);
    run(sim, D.wrenchTightenDurationSec * 0.5 + 0.02);
    t.equal('볼트 체결 순간 → MountedOnDock', sim.parts.stateOf('PileBunkerArm'), PartLifecycleState.MountedOnDock);
    t.equal('LED 청록', dock.ledColorHex('PileBunkerArm'), CYAN);
    t.check('DockPartMounted 1/5', r.mounted.length === 1 && r.mounted[0].mountedCount === 1 && r.mounted[0].totalRequired === 5);
    t.check('양손 비움', !sim.carry.isHoldingItem);
    run(sim, D.wrenchRetractDurationSec + 0.05);
    t.equal('정비 암 복귀', dock.mountPhase, 'idle');
    t.equal('다른 LED는 주황 유지', dock.ledColorHex('Legs'), LOCKED);
    t.check('도크 미완성 → 커버 닫힘', !dock.ignitionUnlocked && dock.coverOpen === 0);
  });
  return finishTest('step7.dock_mount', '홀로그램 슬롯 → 0.4s 안착 → 렌치 0.65s → LED 청록', t);
}

// ───────────────────────── 5. 5/5 완성 ─────────────────────────
function testFullAssembly(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    const r = record(sim);
    const dock = sim.hangar.dock;
    spawnParts(sim, ALL_EXOSUIT_PARTS);
    // 미완성 상태에서 기동 레버 → 거부
    t.equal('미완성 기동 레버 E → 거부(상호작용은 되지만 요청 없음)', `${pressLever(sim)}/${r.ignition}`, 'interact/0');
    for (const id of ALL_EXOSUIT_PARTS) {
      const stripSec: number[] = [];
      const ok = fullRitual(sim, id, stripSec);
      // 복원체 돌출부가 껍질 앞을 가려 청크가 영영 안 맞는 정지(이전 흉부 장갑 버그)를 막는다
      t.check(`${id}: 마우스 박리만으로 15초 안에 껍질 제거 (${(stripSec[0] ?? -1).toFixed(2)}s)`, (stripSec[0] ?? 99) < 15);
      t.check(`${id}: 복원 의식 완료 (PowerTested, 양손)`, ok);
      if (!ok) return;
      const m = mountHeld(sim, id);
      t.equal(`${id}: 도크 E 장착`, m.press, 'place');
      run(sim, D.mountSnapDurationSec + D.wrenchSwingDurationSec + D.wrenchTightenDurationSec + D.wrenchRetractDurationSec + 0.1);
      t.equal(`${id}: MountedOnDock`, sim.parts.stateOf(id), PartLifecycleState.MountedOnDock);
    }
    t.equal('장착 5/5', dock.mountedCount(), 5);
    t.check('LED 5구 모두 청록', ALL_EXOSUIT_PARTS.every((p) => dock.ledColorHex(p) === CYAN));
    t.check('PartProgressModel.isAllMounted', sim.parts.isAllMounted());
    t.equal('볼트 순서 기록 5개', dock.boltOrder.length, 5);
    run(sim, D.completeChimeDelaySec + 0.05);
    t.equal('ExosuitDockCompleted 1회', r.complete, 1);
    t.equal('비콘 청록', dock.beaconHex, CYAN);
    run(sim, D.ignitionCoverOpenDurationSec + 0.05);
    t.check('잠금 커버 완전 개방', dock.coverOpen >= 1 && dock.ignitionUnlocked);
    t.equal('기동 레버 E → interact', pressLever(sim), 'interact');
    t.equal('ExosuitIgnitionRequested 1회 (Step 8 준비)', r.ignition, 1);
    t.equal('벙커 1인칭 유지', sim.gsm.current, GameState.BUNKER_FPS);
  });
  return finishTest('step7.full_assembly', '파츠 5/5 → 비콘 청록 + 기동 레버 커버 개방', t);
}

// ───────────────────────── 설정 ─────────────────────────
function testConfig(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    t.equal('자동 마무리 임계 ceil(0.9×16) = 15', autoFinishChunkThreshold(16, 0.9), 15);
    t.equal('슬롯 5개', CFG.assemblyDock.partSlots.length, 5);
    t.near('카메라 포커스 0.45s', B.cameraFocusDurationSec, 0.45);
    t.near('체류 0.09s', B.stripHeatDwellSec, 0.09);
    t.near('볼트 0.65s', D.wrenchTightenDurationSec, 0.65);
    const clone = () => JSON.parse(JSON.stringify(rawRestoration)) as Record<string, Record<string, unknown>>;
    const badRatio = clone();
    badRatio.bench.autoFinishStrippedRatio = 1;
    t.throws('자동 마무리 1.0 (남는 청크 없음) 거부', () => parsePartRestorationConfig(badRatio));
    const badImpulse = clone();
    badImpulse.bench.chunkDetachImpulseMin = 5;
    t.throws('임펄스 min > max 거부', () => parsePartRestorationConfig(badImpulse));
    const badSlots = clone();
    (badSlots.assemblyDock.partSlots as unknown[]).pop();
    t.throws('슬롯 4개 거부', () => parsePartRestorationConfig(badSlots));
    const badReach = clone();
    badReach.assemblyDock.wrenchUpperArmMeters = 0.4;
    t.throws('정비 암이 볼트에 닿지 않음 거부', () => parsePartRestorationConfig(badReach));
  });
  return finishTest('step7.config', 'part_restoration.config.json 파서 교차 검사', t);
}

export async function runStep7Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testClampAndTurntable(), testStripping(), testPowerTest(), testDockMount(), testFullAssembly(), testConfig()];
  return buildReport('Step 7 파츠 복원대 · 조립 도크', tests, output);
}
