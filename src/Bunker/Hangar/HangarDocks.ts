/**
 * 중앙 이중 조립 도크.
 * - 1층 앞쪽 엑소슈트 조립 도크: 유압 정비 암 4개, 천장 체인에 수직으로 걸린 빈 엑소슈트 기초 프레임,
 *   상단 상태 LED 5구(파츠별: 미장착 #FF4D1A / 장착 #00E5FF), 기동 레버 스탠드.
 *   도크 슬롯은 ICarryReceiver: 복원·전원 시험(PowerTested)을 마친 파츠만 받아 MountedOnDock으로 장착한다.
 * - 1층 안쪽 타이탄 대형 도크: 1단계부터 압도적 스케일로 비어 있는 7.5m 보행 기체 거치 프레임.
 */
import * as THREE from 'three';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { ALL_EXOSUIT_PARTS, PartLifecycleState } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { FocusHighlighter, PALETTE, box, fixedBox, signPanel, strut } from './HangarKit.ts';
import type { HangarBuildContext } from './HangarKit.ts';

/** 프레임 기준(발판 위) 파츠 장착 위치 (도크 로컬). */
const PART_MOUNT_OFFSETS: Readonly<Record<ExosuitPartId, readonly [number, number, number]>> = {
  Legs: [0, 0.55, 0],
  ChestArmor: [0, 1.45, 0.05],
  OxygenBackpack: [0, 1.5, 0.42],
  HelmetVisor: [0, 2.0, 0],
  PileBunkerArm: [0.62, 1.32, 0],
};

export interface HangarDocks {
  readonly exosuitReceiver: ICarryReceiver;
  readonly lever: IInteractable;
  /** 장착된 파츠 수 (0~5). */
  mountedCount(): number;
  ledState(partId: ExosuitPartId): 'locked' | 'mounted';
  update(dt: number, timeSec: number): void;
}

export interface HangarDocksDeps {
  readonly bus: GameEventBus;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly audioDeny: () => void;
}

export function buildHangarDocks(ctx: HangarBuildContext, deps: HangarDocksDeps): HangarDocks {
  const cfg = ctx.config;
  const m = ctx.materials;
  const ed = cfg.layout.exosuitDock;
  const H = cfg.hangarDimensions.ceilingHeightMeters;
  const [dx, , dz] = ed.position;
  const ps = ed.platformSizeMeters;
  const platformTop = 0.28;

  // ───────── 엑소슈트 조립 도크 ─────────
  const dock = new THREE.Group();
  dock.name = 'ExosuitAssemblyDock';
  dock.position.set(dx, 0, dz);
  if (ctx.visuals) ctx.root.add(dock);
  const platform = box(ctx, [ps, platformTop, ps], [dx, platformTop / 2, dz], { material: m.darkSteel, collider: 'fixture', name: 'ExosuitDockPlatform' });
  if (ctx.visuals) {
    for (const side of [-1, 1]) {
      box(ctx, [ps, 0.02, 0.22], [0, platformTop + 0.01, side * (ps / 2 - 0.11)], { material: m.hazard, collider: 'none', parent: dock });
      box(ctx, [0.22, 0.02, ps], [side * (ps / 2 - 0.11), platformTop + 0.01, 0], { material: m.hazard, collider: 'none', parent: dock });
    }
  }
  // 빈 엑소슈트 기초 프레임 (천장 체인에 수직 거치, 발끝이 발판 위 0.35m)
  const frame = new THREE.Group();
  frame.name = 'ExosuitBaseFrame';
  const feetY = platformTop + 0.35;
  frame.position.set(0, feetY, 0);
  dock.add(frame);
  const fh = ed.frameHeightMeters;
  if (ctx.visuals) {
    const bone = (a: [number, number, number], b: [number, number, number], r = 0.045) => strut(ctx, { x: a[0], y: a[1], z: a[2] }, { x: b[0], y: b[1], z: b[2] }, r, m.steel, frame);
    bone([0, fh * 0.46, 0], [0, fh * 0.86, 0], 0.07); // 척추
    bone([-0.34, fh * 0.82, 0], [0.34, fh * 0.82, 0], 0.05); // 어깨
    bone([-0.2, fh * 0.46, 0], [0.2, fh * 0.46, 0], 0.05); // 골반
    for (const side of [-1, 1]) {
      bone([side * 0.2, fh * 0.46, 0], [side * 0.22, fh * 0.24, 0.04]); // 허벅지
      bone([side * 0.22, fh * 0.24, 0.04], [side * 0.2, 0.02, 0]); // 정강이
      bone([side * 0.34, fh * 0.82, 0], [side * 0.46, fh * 0.6, 0.02], 0.04); // 상완
      bone([side * 0.46, fh * 0.6, 0.02], [side * 0.5, fh * 0.42, 0.08], 0.035); // 하완
      box(ctx, [0.16, 0.05, 0.3], [side * 0.2, 0.025, 0.05], { material: m.darkSteel, collider: 'none', parent: frame }); // 발판
    }
    box(ctx, [0.5, 0.42, 0.1], [0, fh * 0.66, -0.08], { material: m.grate, collider: 'none', parent: frame }); // 흉곽 거치판
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.03, 6, 18), m.steel);
    ring.position.set(0, fh * 0.98, 0);
    frame.add(ring); // 헬멧 고정 링
    // 천장 체인 (프레임 어깨 → 천장)
    for (const side of [-1, 1]) {
      const top = H - feetY - 0.1;
      const links = 22;
      for (let i = 0; i < links; i++) {
        const y0 = fh * 0.82 + ((top - fh * 0.82) * i) / links;
        const link = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 4, 8), m.darkSteel);
        link.scale.set(1, 2.2, 1);
        link.position.set(side * 0.34, y0 + 0.13, 0);
        link.rotation.y = i % 2 === 0 ? 0 : Math.PI / 2;
        frame.add(link);
      }
    }
  }
  // 유압 정비 암 4개 (발판 모서리 → 프레임 쪽)
  const arms: THREE.Group[] = [];
  const corners: Array<[number, number]> = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  corners.forEach(([sx, sz], i) => {
    const bx = sx * (ps / 2 - 0.35);
    const bz = sz * (ps / 2 - 0.35);
    box(ctx, [0.36, 1.1, 0.36], [dx + bx, platformTop + 0.55, dz + bz], { material: m.stripe, collider: 'world' });
    if (!ctx.visuals) return;
    const arm = new THREE.Group();
    arm.position.set(bx, platformTop + 1.1, bz);
    arm.name = `HydraulicArm_${i}`;
    dock.add(arm);
    const elbow = new THREE.Vector3(-sx * 0.45, 0.9, -sz * 0.45);
    const tip = new THREE.Vector3(-sx * 0.95, 0.35 + (i % 2) * 0.5, -sz * 0.95);
    strut(ctx, { x: 0, y: 0, z: 0 }, elbow, 0.08, m.steel, arm);
    strut(ctx, elbow, tip, 0.06, m.steel, arm);
    strut(ctx, { x: 0, y: 0.2, z: 0 }, elbow.clone().multiplyScalar(0.7), 0.035, m.copper, arm); // 유압 피스톤
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.2, 10), m.darkSteel);
    head.position.copy(tip);
    arm.add(head);
    arms.push(arm);
  });

  // 상단 상태 LED 5구 + 파츠 이름
  const ledY = feetY + fh + 0.85;
  const ledMaterials = new Map<ExosuitPartId, THREE.MeshStandardMaterial>();
  box(ctx, [3.4, 0.32, 0.26], [dx, ledY, dz - 0.6], { material: m.darkSteel, collider: 'none', name: 'DockStatusHeader' });
  if (ctx.visuals) {
    strut(ctx, { x: dx - 1.6, y: ledY, z: dz - 0.6 }, { x: dx - 1.6, y: H, z: dz - 0.6 }, 0.04, m.darkSteel);
    strut(ctx, { x: dx + 1.6, y: ledY, z: dz - 0.6 }, { x: dx + 1.6, y: H, z: dz - 0.6 }, 0.04, m.darkSteel);
  }
  ALL_EXOSUIT_PARTS.forEach((partId, i) => {
    const x = dx - 1.36 + i * 0.68;
    const mat = m.lockedLed.clone();
    ledMaterials.set(partId, mat);
    box(ctx, [0.2, 0.2, 0.08], [x, ledY, dz - 0.6 - 0.15], { material: mat, collider: 'none', name: `DockLed_${partId}` });
    const name = deps.partsConfig.parts.find((p) => p.partId === partId)?.displayName ?? partId;
    signPanel(ctx, [{ text: name, color: '#F0F8FF', size: 0.5 }], 0.64, 0.14, [x, ledY - 0.28, dz - 0.6 - 0.135], Math.PI, { emissive: 0.6 });
  });
  signPanel(ctx, [{ text: 'EXOSUIT ASSEMBLY DOCK', color: PALETTE.cyan, size: 0.42 }, { text: '엑소슈트 조립 도크 · 파츠 5종', color: '#F0F8FF', size: 0.3 }], 2.6, 0.5, [dx, ledY + 0.5, dz - 0.6 - 0.135], Math.PI, { border: PALETTE.cyan, emissive: 0.7 });

  // 기동 레버 스탠드
  const [lx, , lz] = ed.leverOffset;
  const leverBase = box(ctx, [0.5, 1.0, 0.4], [dx + lx, 0.5, dz + lz], { material: m.darkSteel, collider: 'fixture', name: 'DockLeverStand' });
  const leverPivot = new THREE.Group();
  leverPivot.position.set(dx + lx, 1.02, dz + lz);
  if (ctx.visuals) ctx.root.add(leverPivot);
  const leverHandle = ctx.visuals ? strut(ctx, { x: 0, y: 0, z: 0 }, { x: 0, y: 0.45, z: 0 }, 0.035, m.stripe, leverPivot) : null;
  if (ctx.visuals) {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), m.lockedLed.clone());
    knob.position.y = 0.48;
    knob.name = 'DockLeverKnob';
    leverPivot.add(knob);
    leverPivot.rotation.x = -0.5;
  }
  const leverHighlight = new FocusHighlighter([leverBase.mesh, leverHandle], cfg.humanRig.interaction.focusEmissiveBoost);
  const dockHighlight = new FocusHighlighter([platform.mesh], cfg.humanRig.interaction.focusEmissiveBoost);

  const mountedCount = () => ALL_EXOSUIT_PARTS.filter((p) => deps.parts.stateOf(p) === PartLifecycleState.MountedOnDock).length;
  let leverPull = 0;

  const lever: IInteractable = {
    get diegeticPromptText() {
      return `[E] 엑소슈트 기동 레버 (장착 ${mountedCount()}/${ALL_EXOSUIT_PARTS.length})`;
    },
    canInteract: true,
    onFocusEnter: () => leverHighlight.set(true),
    onFocusExit: () => leverHighlight.set(false),
    interact: () => {
      leverPull = 1;
      const n = mountedCount();
      if (n < ALL_EXOSUIT_PARTS.length) {
        deps.audioDeny();
        deps.bus.publish('BunkerNotice', { text: `기동 불가 — 엑소슈트 파츠 ${n}/${ALL_EXOSUIT_PARTS.length} 장착`, tone: 'warn' });
      } else {
        deps.bus.publish('BunkerNotice', { text: '엑소슈트 기동 준비 완료 — 전원 결합 대기', tone: 'info' });
      }
    },
  };
  if (leverBase.collider) ctx.registerInteractable(leverBase.collider, lever);

  const exosuitReceiver: ICarryReceiver = {
    receiverId: 'ExosuitAssemblyDock',
    canReceive: (item: ICarryableItem) => {
      if (item.payload.kind !== 'CarryablePart') return { ok: false, reason: '도크 슬롯에는 엑소슈트 파츠만 장착합니다' };
      if (item.payload.partState !== PartLifecycleState.PowerTested) return { ok: false, reason: '복원·전원 시험을 마친 파츠만 장착할 수 있습니다 (파츠 복원대 먼저)' };
      return { ok: true, reason: '' };
    },
    receivePrompt: (item) => (item.payload.kind === 'CarryablePart' ? `[E] 엑소슈트 도크에 장착 — ${item.displayName}` : '[E] 엑소슈트 도크'),
    receive: (item) => {
      if (item.payload.kind !== 'CarryablePart') return false;
      const partId = item.payload.partId;
      if (!deps.parts.transition(partId, PartLifecycleState.MountedOnDock)) return false;
      const o = PART_MOUNT_OFFSETS[partId];
      item.onPlaced({ x: dx + o[0] + ctx.origin.x, y: feetY + o[1] + ctx.origin.y, z: dz + o[2] + ctx.origin.z }, Math.PI, 'fixed');
      return true;
    },
  };
  const dockFocus: IInteractable = {
    diegeticPromptText: '엑소슈트 조립 도크 — 복원 파츠를 들고 오면 장착',
    canInteract: false,
    onFocusEnter: () => dockHighlight.set(true),
    onFocusExit: () => dockHighlight.set(false),
    interact: () => undefined,
  };
  if (platform.collider) ctx.registerInteractable(platform.collider, dockFocus, exosuitReceiver);

  const refreshLeds = () => {
    for (const [partId, mat] of ledMaterials) {
      const mounted = deps.parts.stateOf(partId) === PartLifecycleState.MountedOnDock;
      mat.color.set(mounted ? PALETTE.cyan : PALETTE.locked);
      mat.emissive.set(mounted ? PALETTE.cyan : PALETTE.locked);
    }
  };
  refreshLeds();
  deps.bus.subscribe('PartLifecycleChanged', refreshLeds);

  // ───────── 타이탄 대형 도크 (비어 있는 7.5m 거치 프레임) ─────────
  buildTitanDock(ctx);

  return {
    exosuitReceiver,
    lever,
    mountedCount,
    ledState: (partId) => (deps.parts.stateOf(partId) === PartLifecycleState.MountedOnDock ? 'mounted' : 'locked'),
    update: (dt, timeSec) => {
      // 정비 암이 천천히 숨 쉬듯 움직이고, 레버는 당긴 뒤 돌아온다
      arms.forEach((arm, i) => {
        arm.rotation.y = Math.sin(timeSec * 0.4 + i * 1.7) * 0.12;
      });
      leverPull = Math.max(0, leverPull - dt * 2.5);
      leverPivot.rotation.x = -0.5 + leverPull * 0.9;
      for (const mat of ledMaterials.values()) mat.emissiveIntensity = 1.4 + 0.5 * Math.sin(timeSec * 2.4);
    },
  };
}

function buildTitanDock(ctx: HangarBuildContext): void {
  const m = ctx.materials;
  const td = ctx.config.layout.titanDock;
  const [tx, , tz] = td.position;
  const w = td.widthMeters;
  const h = td.heightMeters;
  const d = td.depthMeters;
  const group = new THREE.Group();
  group.name = 'TitanLargeDockPlaceholder';
  group.position.set(tx, 0, tz);
  if (ctx.visuals) ctx.root.add(group);
  // 양쪽 격자 탑 (기둥 4개씩)
  for (const side of [-1, 1]) {
    for (const dzz of [-d / 2 + 0.3, d / 2 - 0.3]) {
      box(ctx, [0.42, h, 0.42], [tx + side * (w / 2), h / 2, tz + dzz], { material: m.steel, name: 'TitanDockColumn' });
    }
    if (ctx.visuals) {
      for (let y = 0.8; y < h; y += 1.6) {
        strut(ctx, { x: side * (w / 2), y, z: -d / 2 + 0.3 }, { x: side * (w / 2), y: y + 1.6, z: d / 2 - 0.3 }, 0.06, m.darkSteel, group);
        strut(ctx, { x: side * (w / 2), y, z: d / 2 - 0.3 }, { x: side * (w / 2), y: y + 1.6, z: -d / 2 + 0.3 }, 0.06, m.darkSteel, group);
      }
      // 거치 팔 (안쪽으로 뻗은 크래들) 2단
      for (const y of [h * 0.45, h * 0.78]) {
        box(ctx, [w * 0.28, 0.36, 0.5], [side * (w / 2 - w * 0.14), y, 0], { material: m.stripe, collider: 'none', parent: group });
        box(ctx, [0.3, 0.7, 0.9], [side * (w / 2 - w * 0.28), y, 0], { material: m.darkSteel, collider: 'none', parent: group });
      }
    }
  }
  // 상부 헤더 보 + 표시판
  box(ctx, [w + 0.6, 0.7, d], [tx, h + 0.35, tz], { material: m.darkSteel, collider: 'none', name: 'TitanDockHeader' });
  if (ctx.visuals) {
    box(ctx, [w + 0.6, 0.12, 0.2], [0, h + 0.76, -d / 2], { material: m.hazard, collider: 'none', parent: group });
    signPanel(ctx, [
      { text: 'TITAN-CLASS DOCK // EMPTY', color: PALETTE.stripe, size: 0.38 },
      { text: '대형 보행 기체 도크 — 3단계', color: '#F0F8FF', size: 0.26 },
    ], 4.2, 0.62, [tx, h + 0.35, tz - d / 2 - 0.01], Math.PI, { border: PALETTE.stripe, emissive: 0.7 });
    // 바닥 발 고정 클램프 2개 (빈 자리)
    for (const side of [-1, 1]) {
      box(ctx, [1.6, 0.06, 2.2], [side * 1.4, 0.03, 0], { material: m.hazard, collider: 'none', parent: group });
      box(ctx, [0.3, 0.5, 2.2], [side * 1.4 + side * 0.95, 0.25, 0], { material: m.darkSteel, collider: 'none', parent: group });
    }
    // 등판 프레임 (뒤쪽 X 보강)
    strut(ctx, { x: -w / 2, y: 0.5, z: d / 2 - 0.3 }, { x: w / 2, y: h - 0.4, z: d / 2 - 0.3 }, 0.08, m.darkSteel, group);
    strut(ctx, { x: w / 2, y: 0.5, z: d / 2 - 0.3 }, { x: -w / 2, y: h - 0.4, z: d / 2 - 0.3 }, 0.08, m.darkSteel, group);
    // 꼭대기 경고등 (빈 도크 대기)
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), m.coldLed);
      lamp.position.set(side * (w / 2), h + 0.85, -d / 2 + 0.3);
      group.add(lamp);
    }
  }
  // 바닥 클램프 받침 (물리)
  for (const side of [-1, 1]) fixedBox(ctx, [0.3, 0.5, 2.2], [tx + side * 1.4 + side * 0.95, 0.25, tz]);
}
