/**
 * Step 7 파츠 복원대 · 조립 도크 디버그 하네스.
 * 자동 점검용 API: window.__volcano.restoration
 * 디버그 키 (BUNKER_FPS에서만):
 *  4 석화 파츠 5종을 모두 물리 회수함에 스폰 (필드 → 드론 화물 → 회수함 수명 주기 그대로)
 *  - 파츠 복원대 앞으로 순간이동 (작업대를 바라본다)
 *  = 중앙 엑소슈트 조립 도크 앞으로 순간이동 (2.6m 반경 안)
 * 정밀 복원 시점(PART_RESTORATION_VIEW)의 조작은 실제 마우스·키 그대로다: 좌드래그 박리, A·D/우드래그 회전, 집게·스위치 클릭.
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { PartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState } from '../Data/Enums/index.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { RestorationAndDockAudio } from '../Audio/RestorationAndDockAudio.ts';
import type { BunkerHangar } from '../Bunker/BunkerHangar.ts';
import type { CarrySlotController } from '../Bunker/Carry/CarrySlotController.ts';
import type { RestorationViewHud } from '../Bunker/Restoration/RestorationViewHud.ts';
import type { HumanBunkerRig } from '../Rigs/Human/HumanBunkerRig.ts';
import type { Step5BunkerHarness } from './Step5BunkerHarness.ts';
import { isDebugMode } from './DebugMode.ts';

export interface Step7HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly hangar: BunkerHangar;
  readonly carry: CarrySlotController;
  readonly human: HumanBunkerRig;
  readonly bunker: Step5BunkerHarness;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly hud: RestorationViewHud;
  readonly config: PartRestorationConfig;
  readonly audio: () => RestorationAndDockAudio | null;
  readonly camera: THREE.Camera;
}

/** 작업대 앞면에서 사람이 서는 거리 (m). */
export const BENCH_STAND_DISTANCE = 0.75;
/** 도크 중심에서 사람이 서는 거리 (엑소슈트 정면 쪽, m). */
export const DOCK_STAND_DISTANCE = 2.1;
const r3 = (v: number) => Number(v.toFixed(3));

export class Step7RestorationHarness {
  readonly log: Array<{ t: number; type: string; detail: string }> = [];
  /** 자동 점검이 A·D 대신 넣는 턴테이블 회전 축 (null = 실제 키). */
  scriptedRotate: number | null = null;
  private readonly d: Step7HarnessDeps;
  private readonly t0 = performance.now();

  constructor(deps: Step7HarnessDeps) {
    this.d = deps;
    const rec = (type: string, detail: string) => {
      this.log.push({ t: r3((performance.now() - this.t0) / 1000), type, detail });
      if (this.log.length > 500) this.log.splice(0, this.log.length - 500);
    };
    deps.bus.subscribe('GameStateChanged', (e) => rec('GameStateChanged', `${e.previous} → ${e.current}`));
    deps.bus.subscribe('RestorationBenchChanged', (e) => rec('RestorationBenchChanged', `${e.state} ${e.partId ?? '-'} ${e.removedChunks}/${e.totalChunks} ${e.powerStep}`));
    deps.bus.subscribe('CrustChunkDetached', (e) => rec('CrustChunkDetached', `${e.partId} #${e.chunkIndex} ${e.cause} ${e.removedChunks}/${e.totalChunks}`));
    deps.bus.subscribe('PartLifecycleChanged', (e) => rec('PartLifecycleChanged', `${e.partId} → ${e.newState}`));
    deps.bus.subscribe('DockPartMounted', (e) => rec('DockPartMounted', `${e.partId} ${e.mountedCount}/${e.totalRequired}`));
    deps.bus.subscribe('ExosuitDockCompleted', (e) => rec('ExosuitDockCompleted', `${e.mountedCount}`));
    deps.bus.subscribe('ExosuitIgnitionRequested', (e) => rec('ExosuitIgnitionRequested', `${e.mountedCount}`));
    deps.bus.subscribe('BunkerNotice', (e) => rec('BunkerNotice', e.text));
    if (isDebugMode()) window.addEventListener('keydown', (e) => this.onKey(e));
    this.installApi();
  }

  /** 석화 파츠를 필드 → 드론 화물 → 회수함으로 옮기고 회수함에 실물을 스폰한다. */
  spawnPetrifiedParts(ids: readonly ExosuitPartId[] = ALL_EXOSUIT_PARTS): ExosuitPartId[] {
    const moved: ExosuitPartId[] = [];
    for (const id of ids) {
      const st = this.d.parts.stateOf(id);
      if (st === PartLifecycleState.BuriedInField) this.d.parts.transition(id, PartLifecycleState.InDroneCargo);
      if (this.d.parts.stateOf(id) === PartLifecycleState.InDroneCargo && this.d.parts.transition(id, PartLifecycleState.InBunkerRecoveryBin)) moved.push(id);
    }
    this.d.hangar.bin.reconcile('normal');
    return moved;
  }

  gotoBench(pitchDeg = -38): boolean {
    const s = this.d.hangar.bench.standingSpot(BENCH_STAND_DISTANCE);
    return this.d.bunker.teleport(s.x, s.z, s.yawDeg, pitchDeg);
  }

  gotoDock(pitchDeg = 4): boolean {
    const c = this.d.hangar.dock.centerWorld();
    const o = this.d.hangar.origin;
    // 엑소슈트 정면(+z 로컬 = 월드 −z) 쪽에 서서 도크를 본다 (yaw 180° = +z 월드 방향)
    return this.d.bunker.teleport(c.x - o.x, c.z - o.z - DOCK_STAND_DISTANCE, 180, pitchDeg);
  }

  /** 1.8m 눈에서 월드 점을 바라본다. */
  lookAt(target: THREE.Vector3): void {
    const eye = new THREE.Vector3();
    this.d.human.getCameraAnchor().node.getWorldPosition(eye);
    const v = target.clone().sub(eye);
    this.d.human.setLook(Math.atan2(-v.x, -v.z), Math.atan2(v.y, Math.hypot(v.x, v.z)));
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat || this.d.gsm.current !== GameState.BUNKER_FPS) return;
    switch (e.code) {
      case 'Digit4': {
        const moved = this.spawnPetrifiedParts();
        this.notice(moved.length > 0 ? `석화 파츠 ${moved.length}종 회수함 스폰` : '회수함으로 옮길 석화 파츠가 없습니다');
        break;
      }
      case 'Minus':
        this.gotoBench();
        this.notice('파츠 복원대 앞');
        break;
      case 'Equal':
        this.gotoDock();
        this.notice('엑소슈트 조립 도크 앞');
        break;
      default:
    }
  }

  private notice(text: string): void {
    this.d.bus.publish('BunkerNotice', { text, tone: 'info' });
  }

  private installApi(): void {
    const d = this.d;
    const bench = d.hangar.bench;
    const dock = d.hangar.dock;
    const v3 = (v: THREE.Vector3) => ({ x: r3(v.x), y: r3(v.y), z: r3(v.z) });
    const api = {
      spawn: (ids?: ExosuitPartId[]) => this.spawnPetrifiedParts(ids),
      gotoBench: (pitchDeg?: number) => this.gotoBench(pitchDeg),
      gotoDock: (pitchDeg?: number) => this.gotoDock(pitchDeg),
      lookAt: (x: number, y: number, z: number) => this.lookAt(new THREE.Vector3(x, y, z)),
      /** 회수함 실물 파츠 하나를 바로 양손에 든다 (회수함까지 걸어가는 대신). */
      grab: (partId: ExosuitPartId) => {
        const item = d.hangar.bin.allPartItems.find((p) => p.partId === partId && !p.isCarried);
        return item ? d.carry.pickUp(item) : false;
      },
      held: () => (d.carry.heldItem ? { id: d.carry.heldItem.itemId, label: d.carry.heldItem.displayName } : null),
      state: () => ({
        game: d.gsm.current,
        bench: bench.state,
        power: bench.powerStep,
        part: bench.activePartId,
        removed: bench.removedChunks,
        total: bench.totalChunks,
        ratio: r3(bench.strippedRatio),
        turntableRad: r3(bench.turntableAngleRad),
        viseHalfGap: r3(bench.viseHalfGap),
        gripHalfGap: r3(bench.gripHalfGap),
        nozzle: { active: bench.nozzleActive, heat: bench.nozzleHeat, tip: v3(bench.nozzleTipWorld()) },
        switchDeg: r3(bench.switchAngleDeg),
        led: bench.model ? r3(bench.model.ledEmissive) : null,
        cam: { active: bench.cameraOverride.active, fov: r3(bench.cameraOverride.fovDeg), pos: v3(bench.cameraOverride.position) },
        hud: { visible: d.hud.visible, text: d.hud.text },
        pointerLocked: document.pointerLockElement !== null,
        parts: Object.fromEntries(ALL_EXOSUIT_PARTS.map((p) => [p, d.parts.stateOf(p)])),
        dock: {
          mounted: dock.mountedCount(),
          phase: dock.mountPhase,
          leds: Object.fromEntries(ALL_EXOSUIT_PARTS.map((p) => [p, dock.ledColorHex(p)])),
          holograms: Object.fromEntries(ALL_EXOSUIT_PARTS.map((p) => [p, dock.hologramVisible(p)])),
          holoOpacity: r3(dock.hologramOpacity()),
          beacon: dock.beaconHex,
          cover: r3(dock.coverOpen),
          unlocked: dock.ignitionUnlocked,
          sparks: dock.sparkCount,
          wrench: v3(dock.wrenchHeadWorld()),
          boltOrder: [...dock.boltOrder],
        },
      }),
      /** 붙은 껍질 청크 i의 월드 중심 (마우스로 겨눌 지점). */
      chunkWorld: (i: number) => {
        const c = bench.chunks[i];
        if (!c) return null;
        return { ...v3(c.mesh.getWorldPosition(new THREE.Vector3())), attached: c.isAttached, heat: r3(c.heatAccumulated) };
      },
      /** 앞을 보고 붙어 있는 청크들의 인덱스 (턴테이블을 돌리면 바뀐다). */
      facingChunks: () => {
        const cam = bench.cameraOverride.position;
        const out: number[] = [];
        bench.chunks.forEach((c, i) => {
          if (!c.isAttached) return;
          const p = c.mesh.getWorldPosition(new THREE.Vector3());
          if (c.worldNormal(new THREE.Vector3()).dot(cam.clone().sub(p)) > 0) out.push(i);
        });
        return out;
      },
      /** 월드 점의 지금 화면 정규 좌표 (마우스 커서 위치로 쓴다). */
      ndcOf: (x: number, y: number, z: number) => {
        d.camera.updateMatrixWorld();
        const p = new THREE.Vector3(x, y, z).project(d.camera);
        return { x: r3(p.x), y: r3(p.y) };
      },
      clampWorld: (i: number) => v3(bench.clampWorld(i)),
      switchWorld: () => v3(bench.switchWorld()),
      turntableWorld: () => v3(bench.turntableTopWorld()),
      slotWorld: (p: ExosuitPartId) => v3(dock.slotWorld(p)),
      dockCenter: () => v3(dock.centerWorld()),
      /** 실제 마우스 대신 복원대에 커서 이벤트를 넣는다 (NDC). */
      cursor: {
        down: (x: number, y: number, button = 0) => bench.pointerDown(x, y, button),
        move: (x: number, y: number, mx = 0) => bench.pointerMove(x, y, mx),
        up: (button = 0) => bench.pointerUp(button),
      },
      rotate: (axis: number | null) => {
        this.scriptedRotate = axis;
      },
      log: (type?: string) => (type ? this.log.filter((l) => l.type === type) : this.log),
      config: () => d.config,
    };
    const w = window as unknown as { __volcano?: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), restoration: api };
  }
}
