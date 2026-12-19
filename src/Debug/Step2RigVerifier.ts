/**
 * Step 2 드론 리그 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 시험장 충돌체 위에서 드론을 고정 틱으로 몰아 보며 수치로 확인한다.
 *  1. 눈높이 0.80m ± 0.01m
 *  2. 0.15m 단차 통과 시 카메라 Y 지수 댐핑 (스파이크·오버슈트 없음, 이론 곡선 일치)
 *  3. 360° 회전 시 벙커 귀환 마커 방위 = 실제 카메라 기준 방향
 *  4. 뷰모델 티어 1/2/3 전환 + 타격 반동
 *  5. 게이지 15% 경고 상태 (색·후처리 목표값)
 *  + 가감속 수식, Pitch 제한·Roll 0, 단차·경사 한계, 마우스 룩 상태 게이트, 설정 검증
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { evaluateDampingAlpha } from '../Core/Formulas/Damping.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig, parseDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import rawDroneRig from '../Data/Configs/drone_rig.config.json' with { type: 'json' };
import { RigStage } from '../Data/Enums/index.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import type { MoveInput } from '../Rigs/Drone/DroneRig.ts';
import { DroneViewmodel } from '../Rigs/Drone/DroneViewmodel.ts';
import { relativeBearing, horizontalDistance } from '../Rigs/Drone/Fpv/CompassMath.ts';
import { FpvEffectState, gaugeVisualState, heatIntensityFromMultiplier } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { BUNKER_HATCH_POSITION, DRONE_SPAWN, buildTestRangePhysics } from './Step2TestRange.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const config = loadDroneRigConfig();

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rig: DroneRig;
  readonly scene: THREE.Scene;
  readonly logger: CaptureLogger;
  time: number;
}

interface Sample {
  readonly t: number;
  readonly rawBottomY: number;
  readonly targetEyeY: number;
  readonly smoothedEyeY: number;
  readonly cameraY: number;
  readonly z: number;
  readonly speed: number;
  readonly roll: number;
}

function createSim(): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = DT;
  buildTestRangePhysics(RAPIER, world);
  const scene = new THREE.Scene();
  const rig = new DroneRig({ rapier: RAPIER, world, config, bus, parent: scene });
  rigs.register(rig);
  rigs.activate(RigStage.Stage1_Drone, DRONE_SPAWN);
  gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
  gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  world.step();
  return { world, bus, gsm, rig, scene, logger, time: 0 };
}

function teleport(sim: Sim, x: number, z: number, yawRad = 0): void {
  sim.rig.activateRig({ position: { x, y: 0, z }, yawRad, pitchRad: 0 });
  sim.rig.setMovementEnabled(true);
  sim.world.step();
}

function simulate(sim: Sim, seconds: number, input: MoveInput, record?: Sample[]): void {
  const ticks = Math.round(seconds / DT);
  for (let i = 0; i < ticks; i++) {
    sim.rig.setMoveInput(input);
    sim.rig.fixedUpdate(DT);
    sim.world.step();
    sim.time += DT;
    sim.rig.update(DT, 1, sim.time);
    if (record) {
      const tel = sim.rig.cameraRig.lastTelemetry;
      record.push({
        t: sim.time,
        rawBottomY: tel.rawColliderBottomY,
        targetEyeY: tel.targetEyeY,
        smoothedEyeY: tel.smoothedEyeY,
        cameraY: tel.cameraY,
        z: sim.rig.physicsPosition.z,
        speed: sim.rig.horizontalSpeed,
        roll: sim.rig.cameraRig.roll,
      });
    }
  }
}

const IDLE: MoveInput = { forward: 0, right: 0 };
const FORWARD: MoveInput = { forward: 1, right: 0 };

// ───────────── 1. 눈높이 ─────────────
function testEyeHeight(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    simulate(sim, 1.5, IDLE);
    const samples: Sample[] = [];
    simulate(sim, 2.0, IDLE, samples); // 호버 호흡 1.6Hz × 2초 = 3.2주기 포함
    const groundY = 0;
    const deviations = samples.map((s) => s.cameraY - groundY - config.eyeHeightMeters);
    const maxDev = Math.max(...deviations.map(Math.abs));
    const mean = deviations.reduce((a, b) => a + b, 0) / deviations.length;
    t.check('평지 정지: 카메라 Y − 지면 = 0.80m ± 0.01m (호버 호흡 포함 최대 오차)', maxDev <= 0.01, `최대 오차 ${(maxDev * 1000).toFixed(2)}mm`);
    t.check('평균 눈높이 오차 1mm 이하', Math.abs(mean) <= 0.001, `평균 ${(mean * 1000).toFixed(3)}mm`);
    t.check('호버 호흡 진폭은 8mm 이내', Math.max(...samples.map((s) => Math.abs(s.cameraY - s.smoothedEyeY))) <= 0.008 + 1e-9);
    t.check('지면에 닿아 있음 (grounded)', sim.rig.isGrounded);
    t.check('정지 상태 콜라이더 바닥 ≈ 지면 + 틈(skinOffset)', Math.abs(sim.rig.rawColliderBottomY - config.collider.skinOffset) < 0.003, `${sim.rig.rawColliderBottomY.toFixed(4)}m`);
  });
  return finishTest('1', '눈높이 0.80m ± 0.01m', t);
}

// ───────────── 2. 멀미 방지 댐핑 ─────────────
function testDamping(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    teleport(sim, 0, -5);
    simulate(sim, 0.5, IDLE);
    const samples: Sample[] = [];
    simulate(sim, 2.6, FORWARD, samples);

    const maxBottom = Math.max(...samples.map((s) => s.rawBottomY));
    t.check('0.15m 단차 위로 올라섰음', maxBottom >= 0.14, `콜라이더 바닥 최고 ${maxBottom.toFixed(3)}m`);
    t.check('단차를 지나 계속 전진 (z < −12.5)', samples[samples.length - 1].z < -12.5, `최종 z ${samples[samples.length - 1].z.toFixed(2)}`);

    // 오르는 구간만 분석: 콜라이더가 처음 올라선 틱 ~ 단차 끝에서 내려오기 직전
    const riseIndex = samples.findIndex((s) => s.rawBottomY > 0.05);
    // 내려오기 시작 = 목표 눈높이가 5mm 이상 떨어지는 첫 틱
    const dropIndex = samples.findIndex((s, i) => i > riseIndex && s.targetEyeY < samples[i - 1].targetEyeY - 0.005);
    const ascent = samples.slice(Math.max(1, riseIndex - 5), dropIndex > 0 ? dropIndex : samples.length);
    const stepRise = Math.max(...ascent.map((s) => s.targetEyeY)) - ascent[0].targetEyeY;
    const alpha = evaluateDampingAlpha(config.camera.verticalDampingLambda, DT);
    let maxColliderStep = 0;
    let maxCamStep = 0;
    let overshoot = 0;
    for (let i = 1; i < ascent.length; i++) {
      maxColliderStep = Math.max(maxColliderStep, Math.abs(ascent[i].rawBottomY - ascent[i - 1].rawBottomY));
      maxCamStep = Math.max(maxCamStep, Math.abs(ascent[i].smoothedEyeY - ascent[i - 1].smoothedEyeY));
      overshoot = Math.max(overshoot, ascent[i].smoothedEyeY - ascent[i].targetEyeY);
    }
    t.check(
      '카메라 틱당 최대 상승 ≤ 단차 높이 × α (순간 튐 없음)',
      maxCamStep <= stepRise * alpha + 1e-6,
      `콜라이더 최대 ${(maxColliderStep * 1000).toFixed(1)}mm/틱 → 카메라 최대 ${(maxCamStep * 1000).toFixed(1)}mm/틱 (한계 ${(stepRise * alpha * 1000).toFixed(1)}mm, α=${alpha.toFixed(3)})`,
    );
    t.check('오르는 동안 오버슈트 0.1mm 이하 (자동 계단 넘기의 5mm 순간 들림도 흡수)', overshoot <= 1e-4, `${(overshoot * 1000).toFixed(4)}mm`);
    t.check('주행 중 Roll은 항상 0', samples.every((s) => s.roll === 0));

    // 이론 곡선 비교: 목표가 일정해진 뒤 남은 간격 = 처음 간격 · e^(−λ·n·dt)
    const plateauStart = ascent.findIndex((s, i) => i > 0 && s.rawBottomY > 0.14 && Math.abs(s.targetEyeY - ascent[i - 1].targetEyeY) < 1e-4);
    const n = Math.round(1 / (config.camera.verticalDampingLambda * DT));
    if (plateauStart > 0 && plateauStart + n < ascent.length) {
      const gap0 = ascent[plateauStart].targetEyeY - ascent[plateauStart].smoothedEyeY;
      const s = ascent[plateauStart + n];
      const gapN = s.targetEyeY - s.smoothedEyeY;
      const expected = gap0 * Math.pow(1 - alpha, n);
      t.check(
        `시간 상수 1/λ(${n}틱) 뒤 남은 간격 = 처음 × e^(−λ·n·dt) (오차 0.3mm 이내)`,
        gap0 > 0.005 && Math.abs(gapN - expected) <= 0.0003,
        `처음 ${(gap0 * 1000).toFixed(2)}mm → ${(gapN * 1000).toFixed(2)}mm (이론 ${(expected * 1000).toFixed(2)}mm)`,
      );
      const maxDip = Math.max(0, ...ascent.map((x, i) => (i === 0 ? 0 : ascent[i - 1].smoothedEyeY - x.smoothedEyeY)));
      t.check('상승 구간 카메라 되내려감 0.1mm 이하 (떨림 없음)', maxDip <= 1e-4, `${(maxDip * 1000).toFixed(4)}mm`);
      const settle = ascent[ascent.length - 1];
      t.check('단차 위에서 눈높이 0.80m로 수렴', Math.abs(settle.smoothedEyeY - settle.targetEyeY) < 0.002, `${((settle.smoothedEyeY - settle.targetEyeY) * 1000).toFixed(2)}mm`);
    } else {
      t.check('단차 위 평탄 구간 탐지', false, `plateau ${plateauStart}, 길이 ${ascent.length}`);
    }

    // 내려올 때도 튐 없음
    if (dropIndex > 0) {
      const descent = samples.slice(dropIndex - 1, dropIndex + 40);
      let maxDown = 0;
      for (let i = 1; i < descent.length; i++) maxDown = Math.max(maxDown, descent[i - 1].smoothedEyeY - descent[i].smoothedEyeY);
      t.check('단차에서 내려올 때도 카메라 틱당 하강 ≤ 단차 높이 × α', maxDown <= stepRise * alpha + 1e-6, `${(maxDown * 1000).toFixed(1)}mm/틱`);
    }

    // 그래프용 요약 (리포트에 남김)
    const k = Math.max(0, riseIndex - 3);
    const trace = samples
      .slice(k, k + 12)
      .map((x) => `${(x.rawBottomY * 100).toFixed(1)}/${((x.smoothedEyeY - config.eyeHeightMeters) * 100).toFixed(1)}`)
      .join(' ');
    t.check('단차 진입 12틱 기록 (콜라이더바닥cm/카메라기준cm)', true, trace);
  });
  return finishTest('2', '0.15m 단차 멀미 방지 댐핑', t);
}

// ───────────── 2b. 이동 물리 (가감속·단차·경사) ─────────────
function testMovementPhysics(): TestResult {
  const t = new TestCase();
  t.run('2b', () => {
    const sim = createSim();
    teleport(sim, 20, -5); // 장애물 없는 평지
    simulate(sim, 0.3, IDLE);
    const v = sim.rig.effectiveMoveSpeed;
    const n = Math.round(1 / (config.movement.accelLambda * DT));
    simulate(sim, n * DT, FORWARD);
    const expectedAccel = v * (1 - Math.pow(1 - evaluateDampingAlpha(config.movement.accelLambda, DT), n));
    t.near(`가속: ${n}틱(≈1/λ) 뒤 속도 = v·(1 − e^(−λt))`, sim.rig.horizontalSpeed, expectedAccel, 0.01);
    simulate(sim, 1.0, FORWARD);
    t.near('최고 속도 = baseMaxSpeed 5.2m/s', sim.rig.horizontalSpeed, v, 0.01);
    const m = Math.round(1 / (config.movement.decelLambda * DT));
    simulate(sim, m * DT, IDLE);
    const expectedDecel = v * Math.pow(1 - evaluateDampingAlpha(config.movement.decelLambda, DT), m);
    t.near(`감속: ${m}틱 뒤 속도 = v·e^(−λt) (미끄러짐 없이 빠른 제동)`, sim.rig.horizontalSpeed, expectedDecel, 0.01);
    simulate(sim, 0.5, FORWARD);
    sim.rig.setMovementEnabled(false);
    t.equal('setMovementEnabled(false) 즉시 수평 속도 0', sim.rig.horizontalSpeed, 0);
    sim.rig.setMovementEnabled(true);

    sim.rig.setSpeedMultiplier(1.24);
    t.near('MoveSpeed 배율 반영: 5.2 × 1.24', sim.rig.effectiveMoveSpeed, 5.2 * 1.24, 1e-9);
    sim.rig.setSpeedMultiplier(1);

    const climb = (x: number) => {
      teleport(sim, x, -5);
      let maxBottom = 0;
      for (let i = 0; i < 120; i++) {
        simulate(sim, DT, FORWARD);
        maxBottom = Math.max(maxBottom, sim.rig.rawColliderBottomY);
      }
      return { maxBottom, z: sim.rig.physicsPosition.z };
    };
    const s10 = climb(4.5);
    t.check('0.10m 단차 자동 극복', s10.maxBottom >= 0.09, `${s10.maxBottom.toFixed(3)}m`);
    const s17 = climb(-4.5);
    t.check(`0.17m 단차 자동 극복 (maxStepHeight ${config.collider.maxStepHeight}m 이내)`, s17.maxBottom >= 0.16, `${s17.maxBottom.toFixed(3)}m`);
    const s36 = climb(-9);
    t.check('0.36m 턱은 넘지 못함 (maxStepHeight 초과, 앞에서 멈춤)', s36.maxBottom < 0.05 && s36.z > -9.2, `바닥 최고 ${s36.maxBottom.toFixed(3)}m, z ${s36.z.toFixed(2)}`);
    const r20 = climb(10);
    t.check('20° 경사 등판', r20.maxBottom > 1.0, `${r20.maxBottom.toFixed(2)}m`);
    const r45 = climb(-14);
    t.check('45° 경사는 오르지 못함 (최대 38°)', r45.maxBottom < 0.5, `${r45.maxBottom.toFixed(2)}m`);
  });
  return finishTest('2b', '이동 물리 (가감속 수식·단차·경사)', t);
}

// ───────────── 2c. 시선 제한·상태 게이트 ─────────────
function testLookLimits(): TestResult {
  const t = new TestCase();
  t.run('2c', () => {
    const sim = createSim();
    const cam = sim.rig.cameraRig;
    t.check('DRONE_SORTIE_FPV에서 마우스 룩 허용', cam.isLookEnabled);
    cam.applyLookDelta(0, -1e6);
    t.near('Pitch 상한 +62°', THREE.MathUtils.radToDeg(cam.pitch), config.camera.maxPitchDeg, 1e-6);
    cam.applyLookDelta(0, 1e6);
    t.near(`Pitch 하한 ${config.camera.minPitchDeg}° (자연스러운 하단 채굴 시야 + 짐벌락 방지)`, THREE.MathUtils.radToDeg(cam.pitch), config.camera.minPitchDeg, 1e-6);
    cam.applyLookDelta(12345, 0);
    simulate(sim, DT, IDLE);
    t.equal('회전 후에도 Roll = 0', cam.roll, 0);
    t.equal('Euler 순서 YXZ', cam.eyeNode.rotation.order, 'YXZ');

    sim.gsm.requestTransition(GameState.DRONE_RETURN_NORMAL);
    const before = cam.yaw;
    cam.applyLookDelta(500, 0);
    t.check('DRONE_RETURN_NORMAL에서는 마우스 룩 무시', cam.yaw === before && !cam.isLookEnabled);
    sim.rig.setMoveInput(FORWARD);
    simulate(sim, 0.3, FORWARD);
    t.equal('귀환 상태(이동 잠금)에서는 이동하지 않음', sim.rig.horizontalSpeed, 0);
  });
  return finishTest('2c', '시선 제한·Roll 0·상태 게이트', t);
}

// ───────────── 3. 360° 벙커 마커 ─────────────
function testCompass(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    teleport(sim, 12, -30);
    simulate(sim, 0.5, IDLE);
    const eye = sim.rig.cameraRig.eyeNode;
    const local = new THREE.Vector3();
    let maxError = 0;
    let onStripMismatch = 0;
    const half = config.fpv.compassSpanDeg / 2;
    for (let deg = 0; deg < 360; deg += 5) {
      sim.rig.cameraRig.setLook(THREE.MathUtils.degToRad(deg), 0);
      sim.scene.updateMatrixWorld(true);
      const eyePos = eye.getWorldPosition(new THREE.Vector3());
      const rel = THREE.MathUtils.radToDeg(relativeBearing(eyePos, BUNKER_HATCH_POSITION, sim.rig.cameraRig.yaw));
      // 독립 계산: 벙커를 카메라 좌표계로 옮겨 오른쪽(+x)·앞(−z) 각도를 잰다
      local.set(BUNKER_HATCH_POSITION.x, eyePos.y, BUNKER_HATCH_POSITION.z);
      eye.worldToLocal(local);
      const truth = THREE.MathUtils.radToDeg(Math.atan2(local.x, -local.z));
      maxError = Math.max(maxError, Math.abs(wrapDeg180(rel - truth)));
      const truthOnStrip = Math.abs(truth) <= half;
      if (truthOnStrip !== Math.abs(rel) <= half) onStripMismatch++;
    }
    t.check('72개 방향에서 마커 방위 = 카메라 기준 실제 방향 (오차 0.001° 이하)', maxError <= 1e-3, `최대 오차 ${maxError.toExponential(2)}°`);
    t.equal('나침반 띠 안/밖(가장자리 고정) 판정 일치', onStripMismatch, 0);
    const pos = sim.rig.physicsPosition;
    t.near('벙커 거리 = 수평 직선거리', horizontalDistance(pos, BUNKER_HATCH_POSITION), Math.hypot(12, 30), 0.05);

    // 벙커를 정면으로 보면 0°, 등지면 ±180°
    const facing = Math.atan2(-(BUNKER_HATCH_POSITION.x - pos.x), -(BUNKER_HATCH_POSITION.z - pos.z));
    sim.rig.cameraRig.setLook(facing, 0);
    t.near('벙커 정면 응시 → 상대 방위 0°', THREE.MathUtils.radToDeg(relativeBearing(pos, BUNKER_HATCH_POSITION, sim.rig.cameraRig.yaw)), 0, 1e-6);
    sim.rig.cameraRig.setLook(facing + Math.PI / 2, 0);
    t.near('왼쪽으로 90° 돌면 벙커는 오른쪽 +90°', THREE.MathUtils.radToDeg(relativeBearing(pos, BUNKER_HATCH_POSITION, sim.rig.cameraRig.yaw)), 90, 1e-6);
  });
  return finishTest('3', '360° 벙커 귀환 마커', t);
}

// ───────────── 4. 뷰모델 티어 ─────────────
function testViewmodel(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const vm = new DroneViewmodel(config);
    const still = { yawRate: 0, pitchRate: 0, localVelocityX: 0, localVelocityZ: 0, maxSpeed: 5.2, timeSec: 0 };
    const settle = (sec: number) => {
      for (let i = 0; i < Math.round(sec / DT); i++) vm.update(DT, { ...still, timeSec: i * DT });
    };
    vm.setChiselTier(1);
    settle(0.6);
    let s = vm.getState();
    t.check('Tier 1: 오른팔만 전진, 왼팔 수납', s.rightDeploy > 0.99 && s.leftDeploy < 0.01, `R ${s.rightDeploy.toFixed(3)} / L ${s.leftDeploy.toFixed(3)}`);
    t.check('Tier 1: 열선 코일 꺼짐', !s.heatCoilVisible);
    vm.setChiselTier(2);
    settle(0.6);
    s = vm.getState();
    t.check('Tier 2: 양팔 전진', s.rightDeploy > 0.99 && s.leftDeploy > 0.99, `R ${s.rightDeploy.toFixed(3)} / L ${s.leftDeploy.toFixed(3)}`);
    t.check('Tier 2: 열선 코일 꺼짐', !s.heatCoilVisible);
    vm.setChiselTier(3);
    t.check('Tier 3: 열선 코일 즉시 표시', vm.getState().heatCoilVisible);
    settle(0.6);
    s = vm.getState();
    t.equal('Tier 3: 코일 발광색 #FF4D1A', s.heatCoilEmissiveHex, '#FF4D1A');
    t.check('Tier 3: 코일 발광 강도 > 1 (HDR)', s.heatCoilEmissiveIntensity > 1, s.heatCoilEmissiveIntensity.toFixed(2));

    // 대규모 개편 4: 일체형 유압 해머 암 — A 장전(뒤·위) → B 스매시(앞·아래, 피스톤 연장) → 판정 고정 → D 반동·증기·재장전
    t.check('일체형 해머 암 구조 (8각 헤드·유압 피스톤)', !!vm.getArmObject('right').getObjectByName('HammerHead') && !!vm.getArmObject('right').getObjectByName('HydraulicPiston'));
    const piston = vm.getArmObject('right').getObjectByName('HydraulicPiston')!;
    vm.beginHammerSwing('right', 0.11, 0.05);
    for (let i = 0; i < 5; i++) vm.update(DT, still);
    s = vm.getState();
    t.check('A 장전: 팔이 뒤로 젖혀짐 (swing < −0.8)', s.rightPhase === 'windup' && s.rightSwing < -0.8, `${s.rightPhase} ${s.rightSwing.toFixed(2)}`);
    vm.update(DT * 2, still);
    vm.triggerStrikeRecoil('right', true);
    vm.update(DT, still);
    const punched = piston.position.z;
    t.check('B→판정: 피스톤이 앞(−Z)으로 폭발 연장', punched < -0.05, `${(punched * 1000).toFixed(1)}mm`);
    vm.beginHammerRecovery('right', 0.7, 'shatter');
    const puffsBefore = vm.getState().steamPuffs;
    const clacksBefore = vm.getState().reloadClacks;
    settle(0.8);
    s = vm.getState();
    t.check('D: 측면 배출구 증기 분출 1회', s.steamPuffs === puffsBefore + 1, `${s.steamPuffs - puffsBefore}회`);
    t.check('D: 피스톤 재장전 철컥 1회', s.reloadClacks === clacksBefore + 1, `${s.reloadClacks - clacksBefore}회`);
    t.check('복귀 후 대기 자세·피스톤 원위치', s.rightPhase === 'idle' && Math.abs(piston.position.z) < 0.001, `${s.rightPhase} ${(piston.position.z * 1000).toFixed(3)}mm`);
    vm.setChiselTier(1);
    settle(0.6);
    vm.triggerStrikeRecoil('left', false);
    vm.update(DT, still);
    t.near('수납된 왼팔은 반동하지 않음 (Tier 1)', vm.getArmObject('left').getObjectByName('HydraulicPiston')!.position.z, 0, 1e-12);
    t.throws('잘못된 티어(4)는 거부', () => vm.setChiselTier(4 as 1));
    vm.dispose();
  });
  return finishTest('4', '뷰모델 티어 전환·반동', t);
}

// ───────────── 5. 경고 임계 상태 ─────────────
function testWarningState(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const logger = new CaptureLogger();
    const bus = new EventBus<GameEventMap>(logger);
    const maxHeat = maxZoneHeatMultiplier(loadStage1BalanceConfig());
    const fx = new FpvEffectState(bus, config, maxHeat);
    t.equal('게이지 50%: 청록', gaugeVisualState(50, 100, config.gaugeWarningRatio).color, '#00E5FF');
    t.equal('게이지 20%: 경고 진입 (≤ 20%)', gaugeVisualState(20, 100, config.gaugeWarningRatio).isWarning, true);
    t.equal('게이지 15%: #FF4D1A', gaugeVisualState(15, 100, config.gaugeWarningRatio).color, '#FF4D1A');

    bus.publish('GaugeState', { current: 15, max: 100, isWarning: true, isDepleted: false });
    t.equal('15% 이벤트 → 후처리 경고 목표 1', fx.warningTarget, 1);
    for (let i = 0; i < 180; i++) fx.update(DT, i * DT);
    t.check('3초 뒤 경고 왜곡 강도 ≈ 1 (서서히 상승)', fx.warning > 0.99, fx.warning.toFixed(4));
    bus.publish('GaugeState', { current: 80, max: 100, isWarning: false, isDepleted: false });
    t.equal('80% 이벤트 → 경고 해제', fx.warningTarget, 0);

    bus.publish('ZoneHeatChanged', { zoneId: 'Zone1A', heatMultiplier: 1.0 });
    t.equal('Zone 1-A (×1.0, 연출값 없음) → 배율 환산 0', fx.ambientTarget, 0);
    bus.publish('ZoneHeatChanged', { zoneId: 'Zone1B', heatMultiplier: 1.6 });
    t.near('Zone 1-B (×1.6, 연출값 없음) → 0.4', fx.ambientTarget, 0.4, 1e-9);
    bus.publish('ZoneHeatChanged', { zoneId: 'ZONE_1C', heatMultiplier: 2.5, ambientHeatVfxIntensity: 0.65 });
    t.equal('Step 4: 구역 연출값이 있으면 그 값 (1-C 0.65)', fx.ambientTarget, 0.65);
    t.equal('최대 열기 배율은 설정 파일에서 (2.5)', maxHeat, 2.5);
    t.equal('수식: heatIntensity(2.0, 2.5) = 2/3', heatIntensityFromMultiplier(2.0, 2.5), 2 / 3);
    fx.dispose();
    t.equal('구독 해제 후 누수 없음', bus.subscriberCount(), 0);
  });
  return finishTest('5', '게이지 15% 경고 상태', t);
}

// ───────────── 설정 검증 ─────────────
function testConfig(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    t.equal('drone_rig.config.json 눈높이 0.8', config.eyeHeightMeters, 0.8);
    t.equal('캡슐 전체 높이 1.06m', 2 * (config.collider.capsuleHalfHeight + config.collider.capsuleRadius), 1.06);
    t.throws('눈높이 1.2m(허용 0.7~0.9 밖)는 거부', () => parseDroneRigConfig({ ...rawDroneRig, eyeHeightMeters: 1.2 }));
    t.throws('호버 진폭 1cm(8mm 초과)는 거부', () =>
      parseDroneRigConfig({ ...rawDroneRig, camera: { ...rawDroneRig.camera, hoverBobAmplitudeMeters: 0.01 } }),
    );
    t.throws('경고 비율이 밸런스 설정과 다르면 거부', () => parseDroneRigConfig({ ...rawDroneRig, gaugeWarningRatio: 0.25 }));
  });
  return finishTest('cfg', '드론 설정 파일 검증', t);
}

function wrapDeg180(d: number): number {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

export async function runStep2Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testEyeHeight(), testDamping(), testMovementPhysics(), testLookLimits(), testCompass(), testViewmodel(), testWarningState(), testConfig()];
  return buildReport('Step 2 Drone Rig Verifier', tests, output);
}
