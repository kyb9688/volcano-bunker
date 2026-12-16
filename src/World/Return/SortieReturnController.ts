import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { GROUPS_TRIGGER } from '../../Core/Physics/CollisionGroups.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { resolveEmergencyReturn, resolveNormalReturn } from '../../Data/Models/SortieRecovery.ts';
import type { RecoveryContext, RecoveryReport } from '../../Data/Models/SortieRecovery.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { DroneGaugeSystem } from '../Gauge/DroneGaugeSystem.ts';
import type { ExosuitPartField } from '../Parts/ExosuitPartField.ts';

type RapierModule = typeof RAPIER;

/** 귀환 연출이 덮어쓰는 FPV 피드 값 (FpvEffectState.overrides와 같은 모양). */
export interface ReturnFeedOverrides {
  staticAmount: number;
  blackout: number;
  wash: number;
  frost: number;
  forcePulse: number;
}

export interface ReturnDroneHandle {
  readonly physicsCollider: RAPIER.Collider | null;
  readonly interpolatedPosition: THREE.Vector3;
  readonly cameraRig: { sequenceOffsetY: number };
}

export interface ReturnAudioSink {
  playDeconSpray(duration: number): void;
  playSignalLoss(duration: number): void;
}

export interface SortieReturnOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly config: ExteriorZonesConfig;
  readonly gauge: DroneGaugeSystem;
  readonly recovery: RecoveryContext;
  readonly partField: ExosuitPartField;
  readonly drone: ReturnDroneHandle;
  readonly overrides: ReturnFeedOverrides;
  /** 아직 날고 있는(미수거) 원석을 모두 치운다. */
  readonly clearLooseOres: () => void;
  /** 치즐 사용 가능 여부 (출격 중에만). */
  readonly setToolEnabled: (enabled: boolean) => void;
  readonly audio?: () => ReturnAudioSink | null;
  /** Step 5: BUNKER_FPS로 바꾸기 직전 (드론 비활성화 → 회수함 스폰 → 인간 활성화). */
  readonly handoffToBunker?: (report: RecoveryReport) => void;
  /** BUNKER_FPS로 돌아간 뒤 (포인터 잠금 해제 등). */
  readonly onReturnedToBunker?: (report: RecoveryReport) => void;
}

export type ReturnPhase = 'idle' | 'normalDecon' | 'emergencyStatic' | 'emergencyReport';

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * 출격 귀환 컨트롤러.
 *  - 정상 귀환: 게이지 > 0으로 해치(0,0,0) 반경 1.6m Rapier 센서에 들어오면 DRONE_RETURN_NORMAL.
 *    1.5초 제염(드론 하강·좌우 노즐 에어 분사·FPV 재/열기 노이즈 세척) → 원자재·파츠 100% 회수함 이송 → ResetToFull → BUNKER_FPS.
 *  - 긴급 강제 회수: OnGaugeDepleted → DRONE_RETURN_EMERGENCY. 1.2초 신호 두절(경고 맥동 1.0·스캔라인 왜곡·통신 두절음·암전)
 *    → 원자재마다 lost = floor(count × 0.35) 손실, 나머지만 회수함 → 화물 속 파츠는 BuriedInField로 돌아가 원래 좌표에 즉시 재스폰
 *    → 2.5초 다이제틱 복구 리포트 → BUNKER_FPS.
 *  어떤 경우에도 파츠는 영구 손실되지 않는다 (소프트락 방지).
 */
export class SortieReturnController {
  readonly root = new THREE.Group();
  readonly sensor: RAPIER.Collider;

  private readonly o: SortieReturnOptions;
  private readonly sprayMaterial: THREE.ShaderMaterial;
  private readonly padMaterial: THREE.MeshStandardMaterial;
  private phaseName: ReturnPhase = 'idle';
  private phaseTime = 0;
  private armed = false;
  private lastReport: RecoveryReport | null = null;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(options: SortieReturnOptions) {
    this.o = options;
    const R = options.rapier;
    const seq = options.config.returnSequence;
    // 해치 센서: 반경 1.6m 원기둥 (드론 캡슐 높이를 덮도록 1.2m 반높이)
    this.sensor = options.world.createCollider(
      R.ColliderDesc.cylinder(1.2, seq.hatchTriggerRadiusMeters)
        .setTranslation(0, 1.0, 0)
        .setSensor(true)
        .setActiveCollisionTypes(R.ActiveCollisionTypes.DEFAULT | R.ActiveCollisionTypes.KINEMATIC_FIXED)
        .setCollisionGroups(GROUPS_TRIGGER)
        .setSolverGroups(GROUPS_TRIGGER),
    );

    this.root.name = 'BunkerHatchReturnPad';
    const pad = buildLandingPad(seq.hatchTriggerRadiusMeters);
    this.padMaterial = pad.glow;
    this.root.add(pad.group);
    const spray = buildNozzleSpray(seq.hatchTriggerRadiusMeters);
    this.sprayMaterial = spray.material;
    this.root.add(spray.group);

    this.unsubscribers.push(
      options.gauge.onGaugeDepleted.subscribe(() => {
        if (options.gsm.current === GameState.DRONE_SORTIE_FPV) this.beginEmergency();
      }),
      options.bus.subscribe('GameStateChanged', (e) => {
        // 출격 시작: 해치 위에서 출발하므로 한 번 멀어질 때까지 센서를 잠근다
        if (e.current === GameState.DRONE_SORTIE_FPV) this.armed = false;
      }),
    );
  }

  get phase(): ReturnPhase {
    return this.phaseName;
  }

  get isArmed(): boolean {
    return this.armed;
  }

  get report(): RecoveryReport | null {
    return this.lastReport;
  }

  /**
   * 드론 캡슐이 해치 센서 안에 있는가 (Rapier 교차 판정).
   * Rapier의 교차 쌍은 world.step()에서만 갱신되므로, 순간이동 직후 남은 이전 접촉을 막으려고
   * 드론의 현재 위치가 센서 반경(+여유) 안인지도 함께 확인한다.
   */
  droneInsideSensor(): boolean {
    const collider = this.o.drone.physicsCollider;
    if (!collider || !collider.isEnabled()) return false;
    // 충돌체 위치도 스텝 때 동기화되므로 리그의 현재 위치(순간이동 즉시 반영)를 쓴다
    const t = this.o.drone.interpolatedPosition;
    const c = this.sensor.translation();
    const seq = this.o.config.returnSequence;
    const reach = seq.hatchTriggerRadiusMeters + seq.sensorPositionMarginMeters;
    if (Math.hypot(t.x - c.x, t.z - c.z) > reach) return false;
    return this.o.world.intersectionPair(this.sensor, collider);
  }

  /** 매 렌더 프레임 (실제 시간 dt). */
  update(dt: number, timeSec: number): void {
    const { gsm, config } = this.o;
    const seq = config.returnSequence;
    this.padMaterial.emissiveIntensity = 0.8 + 0.6 * (0.5 + 0.5 * Math.sin(timeSec * 3.2));
    this.sprayMaterial.uniforms.uTime.value = timeSec;

    if (this.phaseName === 'idle') {
      if (gsm.current !== GameState.DRONE_SORTIE_FPV) return;
      const p = this.o.drone.interpolatedPosition;
      if (!this.armed) {
        // 무장된 프레임에는 판정하지 않는다 (다음 물리 스텝의 교차 결과부터 사용)
        if (Math.hypot(p.x, p.z) > seq.hatchRearmDistanceMeters) this.armed = true;
        return;
      }
      if (this.armed && this.o.gauge.currentGauge > 0 && this.droneInsideSensor()) this.beginNormal();
      return;
    }

    this.phaseTime += dt;
    const ov = this.o.overrides;
    switch (this.phaseName) {
      case 'normalDecon': {
        const u = Math.min(1, this.phaseTime / seq.normalDeconDurationSec);
        this.o.drone.cameraRig.sequenceOffsetY = -seq.deconDescentMeters * smoothstep(0, 1, u);
        ov.wash = smoothstep(0.12, 0.85, u);
        this.sprayMaterial.uniforms.uActive.value = smoothstep(0.02, 0.12, u) * (1 - smoothstep(0.85, 1, u));
        if (u >= 1) this.finishNormal();
        break;
      }
      case 'emergencyStatic': {
        const u = Math.min(1, this.phaseTime / seq.emergencyStaticDurationSec);
        ov.forcePulse = 1;
        ov.staticAmount = 0.35 + 0.65 * u;
        ov.blackout = smoothstep(0.65, 1, u);
        if (u >= 1) this.resolveEmergency();
        break;
      }
      case 'emergencyReport': {
        const u = Math.min(1, this.phaseTime / seq.recoveryReportDurationSec);
        ov.staticAmount = 0.12 * (1 - u);
        ov.blackout = 0.82;
        ov.forcePulse = 0;
        if (u >= 1) this.finishEmergency();
        break;
      }
    }
  }

  /** 정상 귀환 시작 (센서 진입). */
  beginNormal(): boolean {
    if (!this.o.gsm.requestTransition(GameState.DRONE_RETURN_NORMAL, 'hatch sensor')) return false;
    this.enter('normalDecon');
    this.o.audio?.()?.playDeconSpray(this.o.config.returnSequence.normalDeconDurationSec);
    this.o.bus.publish('SortieReturn', { kind: 'normal', phase: 'started' });
    return true;
  }

  /** 긴급 강제 회수 시작 (게이지 고갈). */
  beginEmergency(): boolean {
    if (!this.o.gsm.requestTransition(GameState.DRONE_RETURN_EMERGENCY, 'gauge depleted')) return false;
    this.enter('emergencyStatic');
    this.o.audio?.()?.playSignalLoss(this.o.config.returnSequence.emergencyStaticDurationSec);
    this.o.bus.publish('SortieReturn', { kind: 'emergency', phase: 'started' });
    return true;
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.o.world.removeCollider(this.sensor, false);
    this.root.removeFromParent();
  }

  private enter(phase: ReturnPhase): void {
    this.phaseName = phase;
    this.phaseTime = 0;
    this.o.setToolEnabled(false);
  }

  private finishNormal(): void {
    this.o.clearLooseOres();
    const report = resolveNormalReturn(this.o.recovery);
    // 미수거 파츠 원석(화물에 못 실은 것)은 원래 좌표에 다시 묻는다
    this.o.partField.syncWithProgress(this.o.recovery.parts);
    this.o.gauge.resetToFull();
    this.publishResolved(report);
    this.toBunker(report);
  }

  private resolveEmergency(): void {
    this.o.clearLooseOres();
    const report = resolveEmergencyReturn(this.o.recovery, this.o.config.gaugeFormulaParams.emergencyCargoLossRatio);
    // 화물 속 파츠는 BuriedInField로 돌아갔다 → 원래 spawnPosition에 즉시 재스폰
    this.o.partField.syncWithProgress(this.o.recovery.parts);
    this.lastReport = report;
    this.publishResolved(report);
    this.phaseName = 'emergencyReport';
    this.phaseTime = 0;
  }

  private finishEmergency(): void {
    this.toBunker(this.lastReport!);
  }

  private publishResolved(report: RecoveryReport): void {
    this.lastReport = report;
    this.o.bus.publish('SortieReturn', {
      kind: report.kind,
      phase: 'resolved',
      delivered: report.delivered,
      lost: report.lost,
      partsDelivered: report.partsDelivered,
      partsRespawned: report.partsRespawned.map((r) => r.partId),
    });
  }

  private toBunker(report: RecoveryReport): void {
    const ov = this.o.overrides;
    ov.wash = ov.staticAmount = ov.blackout = ov.forcePulse = 0;
    this.o.drone.cameraRig.sequenceOffsetY = 0;
    this.sprayMaterial.uniforms.uActive.value = 0;
    this.phaseName = 'idle';
    this.o.handoffToBunker?.(report);
    this.o.gsm.requestTransition(GameState.BUNKER_FPS, `${report.kind} return complete`);
    this.o.bus.publish('SortieReturn', { kind: report.kind, phase: 'completed' });
    this.o.onReturnedToBunker?.(report);
  }
}

/** 해치 착륙 패드: 슬레이트 원판 + 청록 발광 테 + 안쪽을 가리키는 쉐브론 4개. */
function buildLandingPad(radius: number): { group: THREE.Group; glow: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;
  const slate = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.5, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  const glow = new THREE.MeshStandardMaterial({ color: '#04343A', emissive: cyan, emissiveIntensity: 1, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -4 });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.25, 40).rotateX(-Math.PI / 2), slate);
  disc.position.y = 0.012;
  group.add(disc);
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.08, radius, 64).rotateX(-Math.PI / 2), glow);
  ring.position.y = 0.016;
  group.add(ring);
  const inner = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.38, 32).rotateX(-Math.PI / 2), glow);
  inner.position.y = 0.016;
  group.add(inner);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 3).rotateX(Math.PI / 2).rotateY(-a - Math.PI / 2), glow);
    chevron.scale.y = 0.06;
    chevron.position.set(Math.cos(a) * radius * 0.7, 0.018, Math.sin(a) * radius * 0.7);
    group.add(chevron);
  }
  // 좌우 제염 노즐 기둥
  const steel = new THREE.MeshStandardMaterial({ color: '#5C6168', roughness: 0.45, metalness: 0.8 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.1, 10), steel);
    post.position.set(side * (radius + 0.25), 0.55, 0);
    group.add(post);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.22, 10).rotateZ((side * Math.PI) / 2), steel);
    head.position.set(side * (radius + 0.12), 0.95, 0);
    group.add(head);
  }
  return { group, glow };
}

/** 좌우 노즐에서 중앙으로 뿜는 하얀 에어 분사 (셰이더 입자, uActive로 켜고 끈다). */
function buildNozzleSpray(radius: number): { group: THREE.Group; material: THREE.ShaderMaterial } {
  const count = 90;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = i % 2 === 0 ? -1 : 1;
    seeds[i * 4 + 1] = Math.sin(i * 12.9898) * 0.5 + 0.5;
    seeds[i * 4 + 2] = (i * 0.618) % 1;
    seeds[i * 4 + 3] = Math.cos(i * 78.233) * 0.5 + 0.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), radius + 2);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uActive: { value: 0 }, uReach: { value: radius + 0.12 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uActive;
      uniform float uReach;
      varying float vAlpha;
      void main() {
        float t = fract(uTime * 2.4 + aSeed.z);
        float side = aSeed.x;
        // 노즐(±uReach, 0.95) → 중앙으로 퍼지며 분사
        vec3 p = vec3(side * uReach * (1.0 - t * 0.95), 0.95 - t * 0.35 + (aSeed.y - 0.5) * t * 0.5, (aSeed.w - 0.5) * t * 0.9);
        vAlpha = uActive * smoothstep(0.0, 0.1, t) * (1.0 - t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (60.0 + 220.0 * t) / max(0.2, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(0.97, 0.98, 1.0), smoothstep(0.5, 0.05, d) * vAlpha * 0.55);
      }`,
  });
  const group = new THREE.Group();
  group.name = 'DeconNozzleSpray';
  const points = new THREE.Points(geo, material);
  points.renderOrder = 6;
  group.add(points);
  return { group, material };
}
