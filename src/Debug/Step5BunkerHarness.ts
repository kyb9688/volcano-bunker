/**
 * Step 5 벙커 디버그 하네스.
 * 자동 점검용 API: window.__volcano.bunker
 * 디버그 키 (BUNKER_FPS에서만): 6 시작 위치 · 7 콘솔 앞 · 8 회수함 앞 · U 시험 회수물(슬래그 23 + 흑요석 6) 회수함 스폰
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import type { PoseConfig, Vec3Tuple } from '../Data/Configs/BunkerHangarConfig.ts';
import { RawMaterialType } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { BunkerHangar } from '../Bunker/BunkerHangar.ts';
import type { CarrySlotController } from '../Bunker/Carry/CarrySlotController.ts';
import type { ConsoleLinkTransitionController } from '../Bunker/Console/ConsoleLinkTransitionController.ts';
import type { BunkerHud } from '../Bunker/Interaction/BunkerHud.ts';
import type { BunkerInteractionController } from '../Bunker/Interaction/BunkerInteractionController.ts';
import type { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import type { FpvHud } from '../Rigs/Drone/Fpv/FpvHud.ts';
import type { FpvPostProcess } from '../Rigs/Drone/Fpv/FpvPostProcess.ts';
import type { DroneViewmodel } from '../Rigs/Drone/DroneViewmodel.ts';
import type { HumanBunkerRig, HumanMoveInput } from '../Rigs/Human/HumanBunkerRig.ts';
import { isDebugMode } from './DebugMode.ts';

export interface Step5HarnessDeps {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly human: HumanBunkerRig;
  readonly drone: DroneRig;
  readonly hangar: BunkerHangar;
  readonly carry: CarrySlotController;
  readonly interaction: BunkerInteractionController;
  readonly link: ConsoleLinkTransitionController;
  readonly bunkerHud: BunkerHud;
  readonly fpvHud: FpvHud;
  readonly viewmodel: DroneViewmodel;
  readonly post: FpvPostProcess;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly camera: THREE.PerspectiveCamera;
  readonly startPose: PoseConfig;
  readonly binPosition: Vec3Tuple;
}

const r3 = (v: number) => Number(v.toFixed(3));

export class Step5BunkerHarness {
  /** 자동 점검이 설정한 인간 이동 입력 (키보드보다 우선). */
  scriptedMove: HumanMoveInput | null = null;

  private readonly d: Step5HarnessDeps;
  private readonly toast: HTMLDivElement;
  private toastTimer = 0;

  constructor(deps: Step5HarnessDeps) {
    this.d = deps;
    this.toast = document.createElement('div');
    Object.assign(this.toast.style, {
      position: 'fixed', left: '16px', top: '16px', padding: '4px 10px', color: '#F0F8FF', background: 'rgba(16,18,21,0.7)',
      font: '600 12px Consolas, monospace', zIndex: '30', opacity: '0', transition: 'opacity 0.3s', pointerEvents: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.appendChild(this.toast);
    if (isDebugMode()) window.addEventListener('keydown', (e) => this.onKey(e));
    this.installApi();
  }

  update(dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.style.opacity = '0';
    }
  }

  /** 벙커 로컬 좌표로 인간을 세운다. */
  teleport(localX: number, localZ: number, yawDeg: number, pitchDeg = 0): boolean {
    const { rigs, human, hangar, gsm } = this.d;
    if (gsm.current !== GameState.BUNKER_FPS) return false;
    const w = hangar.toWorld([localX, 0, localZ]);
    rigs.activate(human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
    return true;
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat || this.d.gsm.current !== GameState.BUNKER_FPS) return;
    const L = this.d.hangar.console;
    switch (e.code) {
      case 'Digit6': {
        const s = this.d.startPose;
        this.teleport(s.position[0], s.position[2], s.yawDeg, s.pitchDeg);
        this.flash('시작 위치');
        break;
      }
      case 'Digit7': {
        const pose = L.standingPose();
        this.d.rigs.activate(this.d.human.stage, pose);
        this.flash('콘솔 앞');
        break;
      }
      case 'Digit8': {
        const [bx, , bz] = this.d.binPosition;
        this.teleport(bx, bz + 1.8, 0, -28);
        this.flash('회수함 앞');
        break;
      }
      case 'KeyU':
        this.d.inventory.depositToBin(RawMaterialType.VolcanicSlag, 23);
        this.d.inventory.depositToBin(RawMaterialType.RawObsidian, 6);
        this.d.hangar.bin.reconcile('normal');
        this.flash('시험 회수물: 슬래그 23 + 흑요석 6');
        break;
      default:
        return;
    }
  }

  private flash(text: string): void {
    this.toast.textContent = `[DEBUG] ${text}`;
    this.toast.style.opacity = '1';
    this.toastTimer = 2;
  }

  private installApi(): void {
    const d = this.d;
    const eye = new THREE.Vector3();
    const api = {
      state: () => d.gsm.current,
      activeRig: () => d.rigs.activeRig?.stage ?? null,
      humanPose: () => {
        const p = d.human.interpolatedPosition;
        d.human.eyeNode.getWorldPosition(eye);
        const local = p.clone().sub(d.hangar.origin);
        return {
          world: [r3(p.x), r3(p.y), r3(p.z)],
          local: [r3(local.x), r3(local.y - d.human.centerToGround), r3(local.z)],
          eyeY: r3(eye.y - d.human.smoothedGroundHeight - d.human.currentBobOffset),
          eyeWorldY: r3(eye.y),
          groundY: r3(d.human.groundHeight),
          yawDeg: r3(THREE.MathUtils.radToDeg(d.human.yaw)),
          pitchDeg: r3(THREE.MathUtils.radToDeg(d.human.pitch)),
          speed: r3(d.human.horizontalSpeed),
          bob: r3(d.human.currentBobOffset),
          active: d.human.isActive,
          movement: d.human.isMovementEnabled,
        };
      },
      teleport: (x: number, z: number, yawDeg = 0, pitchDeg = 0) => this.teleport(x, z, yawDeg, pitchDeg),
      toConsole: () => d.rigs.activate(d.human.stage, d.hangar.console.standingPose()),
      setLook: (yawDeg: number, pitchDeg = 0) => d.human.setLook(THREE.MathUtils.degToRad(yawDeg), THREE.MathUtils.degToRad(pitchDeg)),
      setMove: (forward: number, right = 0, sprint = false) => {
        this.scriptedMove = forward === 0 && right === 0 ? null : { forward, right, sprint };
      },
      focus: () => {
        const f = d.interaction.focus;
        return { id: f.entry?.id ?? null, kind: f.entry?.kind ?? null, prompt: f.prompt, blocked: f.blocked, distance: Number.isFinite(f.distance) ? r3(f.distance) : null, hudPrompt: d.bunkerHud.promptText };
      },
      press: () => d.interaction.press(),
      drop: () => d.carry.drop(),
      carry: () => {
        const item = d.carry.heldItem;
        return {
          held: item ? { id: item.itemId, kind: item.carryKind, name: item.displayName, payload: item.payload } : null,
          sway: [r3(d.carry.swayOffset.x), r3(d.carry.swayOffset.y)],
          lift: r3(d.carry.liftProgress),
          visualLocal: item ? [r3(item.visual.position.x), r3(item.visual.position.y), r3(item.visual.position.z)] : null,
        };
      },
      bin: () => {
        const b = d.hangar.bin;
        return {
          crates: b.allCrates.map((c) => {
            const p = c.worldCenter(new THREE.Vector3()).sub(d.hangar.origin);
            return { id: c.itemId, material: c.material, units: c.units, carried: c.isCarried, local: [r3(p.x), r3(p.y), r3(p.z)] };
          }),
          parts: b.allPartItems.map((p) => ({ id: p.itemId, partId: p.partId, state: p.partState, carried: p.isCarried })),
          occupiedSlots: b.occupiedSlots,
          inventory: Object.fromEntries(Object.values(RawMaterialType).filter((t) => t !== 'PetrifiedPart').map((t) => [t, d.inventory.binAmount(t)])),
          crateUnits: Object.fromEntries(Object.values(RawMaterialType).filter((t) => t !== 'PetrifiedPart').map((t) => [t, b.crateUnits(t)])),
        };
      },
      spawnTestCargo: (slag = 23, obsidian = 6) => {
        if (slag > 0) d.inventory.depositToBin(RawMaterialType.VolcanicSlag, slag);
        if (obsidian > 0) d.inventory.depositToBin(RawMaterialType.RawObsidian, obsidian);
        return d.hangar.bin.reconcile('normal');
      },
      link: () => ({ phase: d.link.phase, elapsed: r3(d.link.phaseElapsed), log: d.link.log.slice(), override: d.link.cameraOverride.active, fov: r3(d.camera.fov) }),
      startLink: () => d.link.beginSortie(),
      isolation: () => ({
        humanActive: d.human.isActive,
        humanCollider: d.human.physicsCollider?.isEnabled() ?? false,
        droneActive: d.drone.isActive,
        droneCollider: d.drone.physicsCollider?.isEnabled() ?? false,
        feedPass: d.post.feedEnabled,
        bunkerHud: d.bunkerHud.isVisible,
        fpvHud: d.fpvHud.root.style.display !== 'none',
        droneViewmodel: d.viewmodel.root.visible,
        humanEye: d.human.eyeNode.visible,
      }),
      /**
       * 벙커 로컬 점의 화면 좌표와 카메라에서의 가시선.
       * 가시선은 화면에 그려지는 메시에 대한 Three.js 레이캐스트로 본다 (난간처럼 물리 판은 막혀도 눈으로는 뚫려 보이는 곳 때문).
       */
      project: (x: number, y: number, z: number) => {
        const w = d.hangar.toWorld([x, y, z]);
        const ndc = w.clone().project(d.camera);
        const inFrustum = ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1;
        const from = d.camera.getWorldPosition(new THREE.Vector3());
        const dir = w.clone().sub(from);
        const dist = dir.length();
        dir.normalize();
        const ray = new THREE.Raycaster(from, dir, 0.05, dist);
        const hits = ray.intersectObject(d.hangar.root, true).filter((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
        const blockedAt = hits.length ? hits[0].distance : null;
        return {
          screen: [r3(((ndc.x + 1) / 2) * window.innerWidth), r3(((1 - ndc.y) / 2) * window.innerHeight)],
          inFrustum,
          lineOfSight: blockedAt === null || blockedAt >= dist - 0.6,
          distance: r3(dist),
          blockedAt: blockedAt === null ? null : r3(blockedAt),
          blockedBy: hits[0]?.object.name || null,
        };
      },
      notice: () => d.bunkerHud.noticeText,
      hatch: () => r3(d.hangar.structure.hatch.openAmount),
      lighting: () => r3(d.hangar.lightingBlend),
      parts: () => Object.fromEntries(['Legs', 'ChestArmor', 'OxygenBackpack', 'HelmetVisor', 'PileBunkerArm'].map((p) => [p, d.parts.stateOf(p as never)])),
    };
    const w = window as unknown as { __volcano: Record<string, unknown> };
    w.__volcano = { ...(w.__volcano ?? {}), bunker: api };
  }
}
