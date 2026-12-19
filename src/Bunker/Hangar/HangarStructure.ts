/**
 * 개방형 수직 격납고 골조: 바닥·벽·지붕(외벽 콘크리트), 천장 LED, 2층 철제 캣워크(난간), 벽면 계단, 천장 갠트리 크레인,
 * 입구 벽의 초대형 경계선 방폭문(외벽 쪽 드론 셔터 포함), 좌측 2층 에어락 방폭문, 바닥 드론 회수 해치 + 승강 챔버.
 * 작은 방으로 나누지 않는다: 내부는 벽 하나 없이 24 × 30 × 14m 한 공간이다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { InteractionContext } from '../../Core/Contracts/HarvestTypes.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import { PALETTE, applyScaledBoxUv, box, fixedBox, floorFrame, floorLine, signPanel, strut } from './HangarKit.ts';
import type { HangarBuildContext } from './HangarKit.ts';

/** 실내 조명 위계: 천장 키 스포트라이트·콘솔 시안·공방 앰버 (candela, decay 2). */
const KEY_SPOT_INTENSITY = 150;
const CONSOLE_LIGHT_INTENSITY = 2.4;
const WORKSHOP_GLOW_INTENSITY = 4.5;

export interface AirlockController {
  readonly openAmount: number;
  readonly isUnlocked: boolean;
  readonly isOpen: boolean;
  readonly lockLedHex: string;
  readonly colliderEnabled: boolean;
  readonly doorwayWorld: THREE.Vector3;
  unlockAndOpen(durationSec: number): void;
  setOpenProgress(amount01: number): void;
}

export interface HangarStructure {
  readonly hatch: HangarHatchAnimator;
  readonly workLights: readonly THREE.PointLight[];
  /** 천장 중심을 내려쬐는 그림자 있는 키 스포트라이트 (실내 조명 위계의 주역). */
  readonly keySpots: readonly THREE.SpotLight[];
  /** 콘솔(시안)·공방(앰버) 포인트 라이트 — 핵심 인터랙션 장치로 시선을 모은다. */
  readonly accentLights: readonly THREE.PointLight[];
  readonly airlock: IInteractable;
  readonly airlockController: AirlockController;
  /** 캣워크·계단 난간 콜라이더 (물리로는 막히지만 화면에서는 기둥·봉 사이로 뚫려 보인다: 시야 검증에서 제외). */
  readonly railings: readonly RAPIER.Collider[];
  /** 계단 정보 (검증용). */
  readonly stair: { readonly steps: number; readonly riser: number; readonly topX: number; readonly z: number };
  update(dt: number, timeSec: number): void;
}

/** 드론 회수 해치 개폐 (바닥 해치 문짝 + 외벽 셔터 + 승강 챔버 표시등). */
export class HangarHatchAnimator {
  private amount = 0;
  private target = 0;
  private rate = 1;
  private readonly leafPivots: THREE.Object3D[];
  private readonly shutter: THREE.Object3D | null;
  private readonly shutterTravel: number;
  private readonly ledMaterial: THREE.MeshStandardMaterial | null;

  constructor(leafPivots: THREE.Object3D[], shutter: THREE.Object3D | null, shutterTravel: number, ledMaterial: THREE.MeshStandardMaterial | null) {
    this.leafPivots = leafPivots;
    this.shutter = shutter;
    this.shutterTravel = shutterTravel;
    this.ledMaterial = ledMaterial;
  }

  /** 0 = 닫힘, 1 = 열림. */
  get openAmount(): number {
    return this.amount;
  }

  get isFullyOpen(): boolean {
    return this.amount >= 1;
  }

  get isFullyClosed(): boolean {
    return this.amount <= 0;
  }

  get targetOpen(): boolean {
    return this.target > 0;
  }

  open(durationSec: number): void {
    this.target = 1;
    this.rate = 1 / Math.max(1e-3, durationSec);
  }

  close(durationSec: number): void {
    this.target = 0;
    this.rate = 1 / Math.max(1e-3, durationSec);
  }

  snap(open: boolean): void {
    this.amount = this.target = open ? 1 : 0;
    this.apply(0);
  }

  update(dt: number, timeSec: number): void {
    const step = this.rate * dt;
    this.amount = this.target > this.amount ? Math.min(this.target, this.amount + step) : Math.max(this.target, this.amount - step);
    this.apply(timeSec);
  }

  private apply(timeSec: number): void {
    const eased = this.amount * this.amount * (3 - 2 * this.amount);
    this.leafPivots.forEach((pivot, i) => {
      pivot.rotation.z = (i === 0 ? 1 : -1) * eased * (Math.PI / 2) * 0.96;
    });
    if (this.shutter) this.shutter.position.y = this.shutterBaseY + eased * this.shutterTravel;
    if (this.ledMaterial) {
      const moving = this.amount > 0 && this.amount < 1;
      this.ledMaterial.emissiveIntensity = this.amount > 0 ? (moving ? 1.2 + Math.sin(timeSec * 18) * 0.8 : 2.2) : 0.35;
    }
  }

  private get shutterBaseY(): number {
    return this.shutter?.userData.baseY ?? 0;
  }
}

export function buildHangarStructure(ctx: HangarBuildContext, bus: GameEventBus): HangarStructure {
  const cfg = ctx.config;
  const d = cfg.hangarDimensions;
  const L = cfg.layout;
  const m = ctx.materials;
  const halfW = d.widthMeters / 2;
  const halfL = d.lengthMeters / 2;
  const H = d.ceilingHeightMeters;
  const t = d.wallThicknessMeters;
  const roofT = d.roofThicknessMeters;
  const catY = d.catwalkHeightMeters;
  const cw = d.catwalkWidthMeters;

  // ───────── 바닥 (물리는 통짜 슬래브, 메시는 해치 구멍을 비운 4조각) ─────────
  fixedBox(ctx, [2 * halfW + 2 * t, 0.6, 2 * halfL + 2 * t], [0, -0.3, 0]);
  const hx = L.droneHatch.position[0];
  const hz = L.droneHatch.position[2];
  const hs = L.droneHatch.sizeMeters;
  if (ctx.visuals) {
    const floorPiece = (x0: number, x1: number, z0: number, z1: number) => {
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const geo = new THREE.BoxGeometry(x1 - x0, 0.2, z1 - z0);
      applyScaledBoxUv(geo, m.floor, [cx, -0.1, cz]);
      const mesh = new THREE.Mesh(geo, m.floor);
      mesh.position.set(cx, -0.1, cz);
      mesh.name = 'HangarFloor';
      mesh.receiveShadow = true;
      ctx.root.add(mesh);
    };
    floorPiece(-halfW, hx - hs / 2, -halfL, halfL);
    floorPiece(hx + hs / 2, halfW, -halfL, halfL);
    floorPiece(hx - hs / 2, hx + hs / 2, -halfL, hz - hs / 2);
    floorPiece(hx - hs / 2, hx + hs / 2, hz + hs / 2, halfL);
    // 바닥 세라믹 패널 이음선 (가로/세로 높이 분리 + 해치 구멍 회피로 Z-파이팅 0건)
    const seam = new THREE.MeshStandardMaterial({ color: '#B7C0C9', roughness: 0.62, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -1 });
    for (let x = -halfW + 3; x < halfW; x += 3) {
      if (Math.abs(x - hx) <= hs / 2 + 0.45) {
        const frontLen = (hz - hs / 2 - 0.45) - (-halfL);
        if (frontLen > 0.2) floorLine(ctx, x, -halfL + frontLen / 2, 0.035, frontLen, seam, 0.003);
        const backLen = halfL - (hz + hs / 2 + 0.45);
        if (backLen > 0.2) floorLine(ctx, x, halfL - backLen / 2, 0.035, backLen, seam, 0.003);
      } else {
        floorLine(ctx, x, 0, 0.035, 2 * halfL, seam, 0.003);
      }
    }
    for (let z = -halfL + 3; z < halfL; z += 3) floorLine(ctx, 0, z, 2 * halfW, 0.035, seam, 0.0045);
    // 클린 화이트 연구소 오렌지 포인트 바닥 유도 라인 (이음선보다 3mm 위)
    floorLine(ctx, -3.6, 0, 0.18, 2 * halfL - 2.4, m.stripe, 0.0075);
    floorLine(ctx, 3.6, 0, 0.18, 2 * halfL - 2.4, m.stripe, 0.0075);
    // 보행 통로 안전선 (#E65C28): 중앙 도크 구역 · 입구 작업 구역 · 양쪽 공방 구역
    floorFrame(ctx, 0, (L.exosuitDock.position[2] + L.titanDock.position[2]) / 2, L.titanDock.widthMeters + 2.4, L.titanDock.position[2] - L.exosuitDock.position[2] + L.titanDock.depthMeters + 4.4, 0.12, m.stripe, 0.009);
    floorFrame(ctx, 0, -halfL + 3.2, 2 * halfW - 2, 5.6, 0.12, m.stripe, 0.009);
    floorFrame(ctx, L.workshopRight.x - 0.6, 0, 5.2, 16.4, 0.12, m.stripe, 0.009);
    floorFrame(ctx, L.workshopLeft.x + 0.4, L.workshopLeft.benchZ, 5.2, 6.4, 0.12, m.stripe, 0.009);
  }

  // ───────── 벽 4면 + 지붕 (안쪽 = 산업 철판, 바깥쪽 = 콘크리트) ─────────
  // BoxGeometry 면 순서: +x, −x, +y, −y, +z, −z
  const s = m.structure;
  const c = m.concrete;
  const ad = L.airlockDoor;
  const adZ0 = ad.z - ad.widthMeters / 2;
  const adZ1 = ad.z + ad.widthMeters / 2;
  const adY1 = catY + ad.heightMeters;
  box(ctx, [2 * halfW + 2 * t, H, t], [0, H / 2, -halfL - t / 2], { material: [c, c, c, c, s, c], name: 'EntranceWall' });
  box(ctx, [2 * halfW + 2 * t, H, t], [0, H / 2, halfL + t / 2], { material: [c, c, c, c, c, s], name: 'BackWall' });
  // 좌측 벽: 2층 에어락 개구부(z ∈ [adZ0, adZ1], y ∈ [catY, adY1])만 비운 4분할 구조
  const leftMat = [s, c, c, c, c, c];
  const leftX = -halfW - t / 2;
  box(ctx, [t, catY, 2 * halfL], [leftX, catY / 2, 0], { material: leftMat, name: 'LeftWall' });
  box(ctx, [t, H - adY1, 2 * halfL], [leftX, (H + adY1) / 2, 0], { material: leftMat, name: 'LeftWallUpper' });
  const frontSpan = adZ0 - -halfL;
  if (frontSpan > 0.05) {
    box(ctx, [t, ad.heightMeters, frontSpan], [leftX, catY + ad.heightMeters / 2, (-halfL + adZ0) / 2], { material: leftMat, name: 'LeftWallFront' });
  }
  const backSpan = halfL - adZ1;
  if (backSpan > 0.05) {
    box(ctx, [t, ad.heightMeters, backSpan], [leftX, catY + ad.heightMeters / 2, (adZ1 + halfL) / 2], { material: leftMat, name: 'LeftWallBack' });
  }
  box(ctx, [t, H, 2 * halfL], [halfW + t / 2, H / 2, 0], { material: [c, s, c, c, c, c], name: 'RightWall' });
  box(ctx, [2 * halfW + 2 * t, roofT, 2 * halfL + 2 * t], [0, H + roofT / 2, 0], { material: [c, c, c, s, c, c], name: 'Roof' });

  // 벽 기둥 리브 (5m 간격) — 수직 스케일을 읽게 한다 (좌측 에어락 개구부 자리 제외)
  for (let z = -halfL + 5; z < halfL; z += 5) {
    for (const side of [-1, 1]) {
      if (side === -1 && z >= adZ0 - 0.35 && z <= adZ1 + 0.35) {
        box(ctx, [0.35, catY, 0.5], [side * (halfW - 0.175), catY / 2, z], { material: m.darkSteel });
      } else {
        box(ctx, [0.35, H, 0.5], [side * (halfW - 0.175), H / 2, z], { material: m.darkSteel });
      }
    }
  }
  for (let x = -halfW + 4; x < halfW; x += 4) {
    if (Math.abs(x) < L.giantBlastDoor.widthMeters / 2 + 0.8) continue;
    box(ctx, [0.5, H, 0.35], [x, H / 2, -halfL + 0.175], { material: m.darkSteel });
    box(ctx, [0.5, H, 0.35], [x, H / 2, halfL - 0.175], { material: m.darkSteel });
  }

  // 천장 매립형 사각 LED 라이트 타일 + 짙은 회색 환기 루버 (레퍼런스 천장 격자)
  if (ctx.visuals) {
    for (const x of [-7.5, -2.5, 2.5, 7.5]) {
      for (let z = -12; z <= 12; z += 4.8) {
        box(ctx, [3.6, 0.14, 3.2], [x, H - 0.08, z], { material: m.darkSteel, collider: 'none' });
        box(ctx, [3.2, 0.08, 2.8], [x, H - 0.15, z], { material: m.coldLed, collider: 'none' });
      }
    }
    // 천장 격자 짙은 슬레이트 환기구 띠
    for (const x of [-5.0, 0, 5.0]) {
      box(ctx, [0.55, 0.12, 2 * halfL - 2], [x, H - 0.08, 0], { material: m.darkSteel, collider: 'none' });
    }
    // 좌우 벽면 하단 짙은 회색 걸레받이 + 상단 환기 루버 + 얇은 오렌지 포인트 라인
    for (const side of [-1, 1]) {
      box(ctx, [0.12, 0.28, 2 * halfL - 0.8], [side * (halfW - 0.06), 0.14, 0], { material: m.darkSteel, collider: 'none' });
      box(ctx, [0.18, 0.45, 2 * halfL - 1.2], [side * (halfW - 0.09), H - 0.9, 0], { material: m.darkSteel, collider: 'none' });
      box(ctx, [0.06, 0.1, 2 * halfL - 1.5], [side * (halfW - 0.05), 1.2, 0], { material: m.stripe, collider: 'none' });
    }
  }
  const workLights: THREE.PointLight[] = [];
  const keySpots: THREE.SpotLight[] = [];
  const accentLights: THREE.PointLight[] = [];
  if (ctx.visuals) {
    // 천장 작업등 4개 (넓은 기본 채움광 — decay 2로 바닥 쪽에 부드러운 풀 생성)
    for (const [x, z] of [[-6.5, -8], [6.5, -8], [-6.5, 7], [6.5, 7]] as const) {
      const light = new THREE.PointLight(PALETTE.coldWhite, cfg.lighting.workLightIntensity, 34, 2);
      light.position.set(x, H - 2.2, z);
      light.name = 'HangarWorkLight';
      ctx.root.add(light);
      workLights.push(light);
    }
    // 키 스포트라이트 2개: 중앙 통로·엑소슈트 도크·콘솔 방향에 밝은 빛 웅덩이와 진짜 그림자를 만든다
    for (const [px, pz, tx, tz] of [[0.0, -6.0, 0.0, -5.0], [0.0, 4.5, 0.0, 3.2]] as const) {
      const spot = new THREE.SpotLight('#E4F1FF', KEY_SPOT_INTENSITY, 30, 0.58, 0.85, 2);
      spot.position.set(px, H - 0.75, pz);
      spot.target.position.set(tx, 0, tz);
      spot.name = 'HangarKeySpot';
      spot.userData.baseIntensity = KEY_SPOT_INTENSITY;
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 2;
      spot.shadow.camera.far = 26;
      spot.shadow.bias = -0.0004;
      spot.shadow.normalBias = 0.03;
      ctx.root.add(spot, spot.target);
      keySpots.push(spot);
    }
    // 핵심 인터랙션 장치 포인트 라이트: 드론 출격 콘솔(시안) + 우측 가공 공방(앰버)
    const consoleLight = new THREE.PointLight(PALETTE.cyan, CONSOLE_LIGHT_INTENSITY, 6, 2);
    consoleLight.position.set(L.console.position[0], 1.9, L.console.position[2] + 0.9);
    consoleLight.name = 'ConsoleCyanLight';
    consoleLight.userData.baseIntensity = CONSOLE_LIGHT_INTENSITY;
    ctx.root.add(consoleLight);
    accentLights.push(consoleLight);
    for (const z of L.workshopRight.pedestalZ) {
      const glow = new THREE.PointLight('#FF8A3D', WORKSHOP_GLOW_INTENSITY, 7, 2);
      glow.position.set(halfW - 2.4, 2.5, z);
      glow.name = 'WorkshopAmberLight';
      glow.userData.baseIntensity = WORKSHOP_GLOW_INTENSITY;
      ctx.root.add(glow);
      accentLights.push(glow);
    }
  }

  // ───────── 2층 철제 캣워크 (좌·우·뒤 U자) + 난간 ─────────
  const deckT = 0.14;
  const deckY = catY - deckT / 2;
  box(ctx, [cw, deckT, 2 * halfL], [-halfW + cw / 2, deckY, 0], { material: m.grate, name: 'CatwalkLeft' });
  box(ctx, [cw, deckT, 2 * halfL], [halfW - cw / 2, deckY, 0], { material: m.grate, name: 'CatwalkRight' });
  box(ctx, [2 * halfW - 2 * cw, deckT, cw], [0, deckY, halfL - cw / 2], { material: m.grate, name: 'CatwalkBack' });
  // 지지 기둥 (안쪽 가장자리, 6m 간격)
  for (let z = -halfL + 3; z < halfL - cw; z += 6) {
    for (const side of [-1, 1]) box(ctx, [0.2, catY - deckT, 0.2], [side * (halfW - cw + 0.15), (catY - deckT) / 2, z], { material: m.steel });
  }
  for (const x of [-6, 6]) box(ctx, [0.2, catY - deckT, 0.2], [x, (catY - deckT) / 2, halfL - cw + 0.15], { material: m.steel });

  const railings: RAPIER.Collider[] = [];
  // 계단 (뒤 캣워크로 오르는 벽면 계단)
  const riserCount = Math.round(catY / d.stairRiserMeters);
  const riser = catY / riserCount;
  const tread = d.stairTreadMeters;
  const sw = d.stairWidthMeters;
  const sz = L.backStair.z;
  const sx0 = L.backStair.startX;
  for (let i = 1; i <= riserCount; i++) {
    const top = i * riser;
    box(ctx, [tread, top, sw], [sx0 + (i - 0.5) * tread, top / 2, sz], { material: i % 2 === 0 ? m.grate : m.steel, name: 'StairStep' });
    if (ctx.visuals) box(ctx, [tread, 0.02, 0.08], [sx0 + (i - 0.5) * tread, top + 0.011, sz - sw / 2 + 0.06], { material: m.stripe, collider: 'none' });
  }
  const stairTopX = sx0 + riserCount * tread;
  const landingLen = sw;
  box(ctx, [landingLen, catY, sw], [stairTopX + landingLen / 2, catY / 2, sz], { material: m.grate, name: 'StairLanding' });
  // 계단 바깥 난간 (경사)
  const railH = d.railingHeightMeters;
  const stairRailFrom = new THREE.Vector3(sx0, railH, sz - sw / 2);
  const stairRailTo = new THREE.Vector3(stairTopX, catY + railH, sz - sw / 2);
  strut(ctx, stairRailFrom, stairRailTo, 0.03, m.stripe);
  for (let i = 0; i <= riserCount; i += 4) {
    const x = sx0 + i * tread;
    strut(ctx, { x, y: i * riser, z: sz - sw / 2 }, { x, y: i * riser + railH, z: sz - sw / 2 }, 0.025, m.steel);
  }
  {
    const len = stairRailFrom.distanceTo(stairRailTo);
    const angle = Math.atan2(catY, stairTopX - sx0);
    railings.push(fixedBox(ctx, [len, 0.9, 0.06], [(sx0 + stairTopX) / 2, (catY) / 2 + railH - 0.45, sz - sw / 2 - 0.03], new THREE.Euler(0, 0, angle)));
  }

  // 캣워크 난간 (안쪽 가장자리) — 계단 착지 구간은 비운다
  const railing = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) return;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const rotY = Math.atan2(-(z1 - z0), x1 - x0);
    railings.push(fixedBox(ctx, [len, railH, 0.06], [cx, catY + railH / 2, cz], new THREE.Euler(0, rotY, 0)));
    if (!ctx.visuals) return;
    for (const y of [railH, railH * 0.5]) {
      strut(ctx, { x: x0, y: catY + y, z: z0 }, { x: x1, y: catY + y, z: z1 }, 0.028, y === railH ? m.stripe : m.steel);
    }
    const posts = Math.max(1, Math.round(len / 1.5));
    for (let i = 0; i <= posts; i++) {
      const u = i / posts;
      const x = x0 + (x1 - x0) * u;
      const z = z0 + (z1 - z0) * u;
      strut(ctx, { x, y: catY, z }, { x, y: catY + railH, z }, 0.03, m.steel);
    }
  };
  const inX = halfW - cw;
  const inZ = halfL - cw;
  railing(-inX, -halfL + 0.05, -inX, inZ);
  railing(inX, -halfL + 0.05, inX, inZ);
  const gapFrom = stairTopX - tread;
  const gapTo = stairTopX + landingLen;
  railing(-inX, inZ, gapFrom, inZ);
  railing(gapTo, inZ, inX, inZ);
  // 계단 착지 바깥쪽 난간
  railing(stairTopX, sz - sw / 2, gapTo, sz - sw / 2);
  railing(gapTo, sz - sw / 2, gapTo, inZ);

  // ───────── 천장 갠트리 크레인 ─────────
  const railY = d.craneRailHeightMeters;
  let trolley: THREE.Object3D | null = null;
  let hook: THREE.Object3D | null = null;
  let cables: THREE.Mesh[] = [];
  const bridgeZ = L.gantryBridgeZ;
  if (ctx.visuals) {
    for (const side of [-1, 1]) {
      box(ctx, [0.45, 0.55, 2 * halfL], [side * (halfW - 0.6), railY, 0], { material: m.darkSteel, collider: 'none', name: 'CraneRail' });
      for (let z = -halfL + 2.5; z < halfL; z += 5) box(ctx, [0.9, 0.25, 0.25], [side * (halfW - 0.45), railY - 0.4, z], { material: m.steel, collider: 'none' });
    }
    const bridge = new THREE.Group();
    bridge.name = 'GantryCraneBridge';
    bridge.position.set(0, 0, bridgeZ);
    ctx.root.add(bridge);
    for (const dz of [-0.5, 0.5]) box(ctx, [2 * halfW - 1.2, 0.75, 0.32], [0, railY + 0.65, dz], { material: m.stripe, collider: 'none', parent: bridge });
    for (const side of [-1, 1]) box(ctx, [0.7, 0.6, 1.9], [side * (halfW - 0.6), railY + 0.55, 0], { material: m.darkSteel, collider: 'none', parent: bridge });
    trolley = new THREE.Group();
    trolley.name = 'GantryTrolley';
    trolley.position.set(0, railY + 0.35, 0);
    bridge.add(trolley);
    box(ctx, [1.5, 0.6, 1.5], [0, 0, 0], { material: m.darkSteel, collider: 'none', parent: trolley });
    box(ctx, [0.7, 0.5, 0.7], [0, -0.45, 0], { material: m.steel, collider: 'none', parent: trolley });
    hook = new THREE.Group();
    hook.position.set(0, -4.2, 0);
    trolley.add(hook);
    box(ctx, [0.7, 0.9, 0.45], [0, 0, 0], { material: m.hazard, collider: 'none', parent: hook });
    const hookMesh = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 12, 32, Math.PI * 1.4), m.steel);
    hookMesh.position.set(0, -0.75, 0);
    hookMesh.rotation.z = Math.PI * 0.8;
    hook.add(hookMesh);
    cables = [-0.2, 0.2].map((x) => {
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 12), m.darkSteel);
      cable.position.set(x, 0, 0);
      trolley!.add(cable);
      return cable;
    });
  }

  // ───────── 입구 벽: 초대형 클린 화이트 방폭문 (3단계, 8 × 9m — 깔끔한 연구소 격벽) ─────────
  const gd = L.giantBlastDoor;
  const doorZ = -halfL + 0.2;
  box(ctx, [gd.widthMeters, gd.heightMeters, 0.36], [0, gd.heightMeters / 2, doorZ], { material: m.structure, name: 'GiantBlastDoor' });
  if (ctx.visuals) {
    const frame = 0.45;
    box(ctx, [gd.widthMeters + 2 * frame, frame, 0.48], [0, gd.heightMeters + frame / 2, doorZ], { material: m.darkSteel, collider: 'none' });
    for (const side of [-1, 1]) box(ctx, [frame, gd.heightMeters, 0.48], [side * (gd.widthMeters / 2 + frame / 2), gd.heightMeters / 2, doorZ], { material: m.darkSteel, collider: 'none' });
    // 깔끔한 화이트 방폭문 분할선 + 수평 리브 + 오렌지 포인트 핸들
    box(ctx, [0.08, gd.heightMeters - 0.2, 0.08], [0, gd.heightMeters / 2, doorZ + 0.2], { material: m.darkSteel, collider: 'none' });
    for (const y of [2.2, 4.6, 7.0]) {
      box(ctx, [gd.widthMeters - 0.5, 0.1, 0.06], [0, y, doorZ + 0.2], { material: m.steel, collider: 'none' });
    }
    box(ctx, [0.1, 1.8, 0.14], [gd.widthMeters / 2 + 0.22, 2.2, doorZ + 0.28], { material: m.stripe, collider: 'none' });
    for (const side of [-1, 1]) {
      const led = box(ctx, [0.3, 0.3, 0.1], [side * (gd.widthMeters / 2 - 0.4), gd.heightMeters - 0.45, doorZ + 0.24], { material: m.lockedLed, collider: 'none' }).mesh;
      if (led) led.name = 'GiantDoorLockLed';
    }
    signPanel(ctx, [
      { text: 'LOCKED — TITAN-CLASS EXIT', color: PALETTE.locked, size: 0.3 },
      { text: '3단계 경계선 방폭문 (잠김)', color: '#F0F8FF', size: 0.22 },
    ], 4.6, 0.85, [0, gd.heightMeters + 1.25, -halfL + 0.06], 0, { border: PALETTE.stripe, emissive: 0.55 });
  }

  // 외벽 쪽: 같은 방폭문 바깥면 + 하단 중앙 드론 셔터 (외부 출격 해치 바로 뒤)
  const outerZ = -halfL - t;
  let shutter: THREE.Object3D | null = null;
  const os = L.outerShutter;
  if (ctx.visuals) {
    box(ctx, [gd.widthMeters, gd.heightMeters, 0.2], [0, gd.heightMeters / 2, outerZ - 0.1], { material: m.steel, collider: 'none', name: 'GiantBlastDoorOuter' });
    for (const side of [-1, 1]) box(ctx, [0.45, gd.heightMeters, 0.3], [side * (gd.widthMeters / 2 + 0.22), gd.heightMeters / 2, outerZ - 0.15], { material: m.hazard, collider: 'none' });
    box(ctx, [gd.widthMeters + 0.9, 0.45, 0.3], [0, gd.heightMeters + 0.22, outerZ - 0.15], { material: m.hazard, collider: 'none' });
    // 셔터 뒤 승강 챔버 출구 (어두운 공동)
    box(ctx, [os.widthMeters, os.heightMeters, 0.05], [0, os.heightMeters / 2, outerZ - 0.21], { material: m.rubber, collider: 'none' });
    box(ctx, [os.widthMeters + 0.3, 0.12, 0.25], [0, os.heightMeters + 0.06, outerZ - 0.3], { material: m.cyanLed, collider: 'none' });
    shutter = new THREE.Group();
    shutter.name = 'DroneOuterShutter';
    shutter.position.set(0, 0, outerZ - 0.3);
    shutter.userData.baseY = 0;
    ctx.root.add(shutter);
    box(ctx, [os.widthMeters, os.heightMeters, 0.12], [0, os.heightMeters / 2, 0], { material: m.hazard, collider: 'none', parent: shutter });
    signPanel(ctx, [{ text: 'VB-01', color: '#F0F8FF', size: 0.55 }, { text: 'VOLCANO BUNKER', color: PALETTE.stripe, size: 0.25 }], 5.2, 1.6, [0, gd.heightMeters + 2.4, outerZ - 0.02], Math.PI, { background: '#2B2F36', emissive: 0.25 });
  }

  // ───────── 좌측 2층 에어락 방폭문 (2단계 인간 중형, Step 8 개방 연동) ─────────
  const airlockDoorGroup = new THREE.Group();
  airlockDoorGroup.name = 'AirlockBlastDoorShutter';
  airlockDoorGroup.position.set(-halfW + 0.15, catY + ad.heightMeters / 2, ad.z);
  if (ctx.visuals) ctx.root.add(airlockDoorGroup);
  const airlockCollider = fixedBox(ctx, [0.3, ad.heightMeters, ad.widthMeters], [-halfW + 0.15, catY + ad.heightMeters / 2, ad.z], new THREE.Euler(), 'fixture');
  const airlockLedMat = m.lockedLed.clone();
  let airlockLockedSign: THREE.Mesh | null = null;
  let airlockUnlockedSign: THREE.Mesh | null = null;
  if (ctx.visuals) {
    box(ctx, [0.3, ad.heightMeters, ad.widthMeters], [0, 0, 0], { material: m.steel, collider: 'none', parent: airlockDoorGroup, name: 'AirlockBlastDoor' });
    box(ctx, [0.36, 0.3, ad.widthMeters + 0.6], [-halfW + 0.18, catY + ad.heightMeters + 0.15, ad.z], { material: m.hazard, collider: 'none' });
    for (const side of [-1, 1]) box(ctx, [0.36, ad.heightMeters, 0.3], [-halfW + 0.18, catY + ad.heightMeters / 2, ad.z + side * (ad.widthMeters / 2 + 0.15)], { material: m.hazard, collider: 'none' });
    // 원형 압력 바퀴 + 잠금 LED 띠 (문짝과 함께 위로 올라간다)
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 12, 32), m.darkSteel);
    wheel.position.set(0.21, 0, 0);
    wheel.rotation.y = Math.PI / 2;
    airlockDoorGroup.add(wheel);
    box(ctx, [0.08, 0.12, ad.widthMeters], [0.19, ad.heightMeters / 2 - 0.2, 0], { material: airlockLedMat, collider: 'none', parent: airlockDoorGroup, name: 'AirlockLockLed' });
    // 프레임 상단 고정 LED 스트립
    box(ctx, [0.08, 0.12, ad.widthMeters], [-halfW + 0.34, catY + ad.heightMeters - 0.05, ad.z], { material: airlockLedMat, collider: 'none', name: 'AirlockFrameLed' });
    airlockLockedSign = signPanel(ctx, [
      { text: 'LOCKED — EXOSUIT REQUIRED', color: PALETTE.locked, size: 0.3 },
      { text: '2단계 에어락 · 엑소슈트 탑승 후 개방', color: '#F0F8FF', size: 0.2 },
    ], 3.0, 0.72, [-halfW + 0.33, catY + ad.heightMeters + 0.75, ad.z], Math.PI / 2, { border: PALETTE.locked, emissive: 0.85 });
    airlockUnlockedSign = signPanel(ctx, [
      { text: 'UNLOCKED — SURFACE EXPEDITION', color: PALETTE.cyan, size: 0.3 },
      { text: '2단계 에어락 개방 · 지상 탐사 준비 완료', color: '#F0F8FF', size: 0.2 },
    ], 3.0, 0.72, [-halfW + 0.33, catY + ad.heightMeters + 0.75, ad.z], Math.PI / 2, { border: PALETTE.cyan, emissive: 0.95 });
    if (airlockUnlockedSign) airlockUnlockedSign.visible = false;

    // ── 에어락 바깥 외부 전망 데크 + 화산 지평선 연장부 (1.8m 눈높이 외부 조망용) ──
    const extY = catY - 0.07;
    box(ctx, [7.6, 0.14, 4.0], [-halfW - t - 3.6, extY, ad.z], { material: m.grate, name: 'AirlockExteriorDeck' });
    // 외부 데크 안전 난간 (북·남·서쪽 끝 — 벽과 닿는 동쪽만 비움)
    const deckX0 = -halfW - t;
    const deckX1 = -halfW - t - 7.4;
    const deckZ0 = ad.z - 2.0;
    const deckZ1 = ad.z + 2.0;
    const extRail = (rx0: number, rz0: number, rx1: number, rz1: number) => {
      const len = Math.hypot(rx1 - rx0, rz1 - rz0);
      const rotY = Math.atan2(-(rz1 - rz0), rx1 - rx0);
      fixedBox(ctx, [len, railH, 0.06], [(rx0 + rx1) / 2, catY + railH / 2, (rz0 + rz1) / 2], new THREE.Euler(0, rotY, 0));
      strut(ctx, { x: rx0, y: catY + railH, z: rz0 }, { x: rx1, y: catY + railH, z: rz1 }, 0.03, m.stripe);
      strut(ctx, { x: rx0, y: catY + railH * 0.5, z: rz0 }, { x: rx1, y: catY + railH * 0.5, z: rz1 }, 0.025, m.steel);
    };
    extRail(deckX0, deckZ0, deckX1, deckZ0);
    extRail(deckX0, deckZ1, deckX1, deckZ1);
    extRail(deckX1, deckZ0, deckX1, deckZ1);
    // 외부 지평선 연속 지형 (화산재 평원 + 원경 매몰 송전탑 실루엣, 시각 전용)
    const ashApron = new THREE.Mesh(
      new THREE.PlaneGeometry(140, 200).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#BEB9B0', roughness: 0.96, metalness: 0 }),
    );
    // 외부 흙 바닥(y −0.04)과 같은 평면이면 깜빡이므로 조금 아래에 둔다
    ashApron.position.set(-halfW - 72, -ctx.origin.y - 0.1, -50);
    ashApron.name = 'AirlockExteriorAshHorizon';
    ctx.root.add(ashApron);
    // 서북방 원경 매몰 송전탑 랜드마크 (문 열릴 때 지평선에 즉시 보임)
    const pylon = new THREE.Group();
    pylon.name = 'AirlockHorizonPylon';
    pylon.position.set(-38, -ctx.origin.y, -26);
    pylon.rotation.z = 0.14;
    strut(ctx, { x: -1.4, y: 0, z: -1.4 }, { x: -0.3, y: 20, z: -0.3 }, 0.08, m.steel, pylon);
    strut(ctx, { x: 1.4, y: 0, z: -1.4 }, { x: 0.3, y: 20, z: -0.3 }, 0.08, m.steel, pylon);
    strut(ctx, { x: -1.4, y: 0, z: 1.4 }, { x: -0.3, y: 20, z: 0.3 }, 0.08, m.steel, pylon);
    strut(ctx, { x: 1.4, y: 0, z: 1.4 }, { x: 0.3, y: 20, z: 0.3 }, 0.08, m.steel, pylon);
    box(ctx, [7.5, 0.28, 0.28], [0, 15.2, 0], { material: m.steel, collider: 'none', parent: pylon });
    box(ctx, [5.4, 0.25, 0.25], [0, 17.8, 0], { material: m.steel, collider: 'none', parent: pylon });
    ctx.root.add(pylon);
  } else {
    // 헤드리스 물리 검증용 외부 데크 콜라이더
    fixedBox(ctx, [7.6, 0.14, 4.0], [-halfW - t - 3.6, catY - 0.07, ad.z]);
  }

  let airlockOpen = 0;
  let airlockTarget = 0;
  let airlockRate = 1;
  let airlockUnlocked = false;
  const airlockDoorBaseY = catY + ad.heightMeters / 2;
  const airlockTravel = ad.heightMeters * 0.96;
  const applyAirlock = () => {
    const eased = airlockOpen * airlockOpen * (3 - 2 * airlockOpen);
    airlockDoorGroup.position.y = airlockDoorBaseY + eased * airlockTravel;
    const passable = airlockUnlocked && airlockOpen >= 0.45;
    if (airlockCollider.isEnabled() === passable) airlockCollider.setEnabled(!passable);
  };
  const airlockController: AirlockController = {
    get openAmount() {
      return airlockOpen;
    },
    get isUnlocked() {
      return airlockUnlocked;
    },
    get isOpen() {
      return airlockOpen >= 0.99;
    },
    get lockLedHex() {
      return `#${airlockLedMat.color.getHexString().toUpperCase()}`;
    },
    get colliderEnabled() {
      return airlockCollider.isEnabled();
    },
    get doorwayWorld() {
      return new THREE.Vector3(-halfW + ctx.origin.x, catY + ctx.origin.y, ad.z + ctx.origin.z);
    },
    unlockAndOpen(durationSec: number) {
      airlockUnlocked = true;
      airlockTarget = 1;
      airlockRate = 1 / Math.max(1e-3, durationSec);
      airlockLedMat.color.set(PALETTE.cyan);
      airlockLedMat.emissive.set(PALETTE.cyan);
      airlockLedMat.emissiveIntensity = 2.2;
      if (airlockLockedSign) airlockLockedSign.visible = false;
      if (airlockUnlockedSign) airlockUnlockedSign.visible = true;
    },
    setOpenProgress(amount01: number) {
      airlockUnlocked = amount01 > 0;
      airlockOpen = airlockTarget = Math.max(0, Math.min(1, amount01));
      if (airlockUnlocked) {
        airlockLedMat.color.set(PALETTE.cyan);
        airlockLedMat.emissive.set(PALETTE.cyan);
        if (airlockLockedSign) airlockLockedSign.visible = false;
        if (airlockUnlockedSign) airlockUnlockedSign.visible = true;
      }
      applyAirlock();
    },
  };

  const airlock: IInteractable = {
    get diegeticPromptText() {
      return airlockUnlocked ? '에어락 방폭문 — 개방 완료 (지상 탐사 통로)' : '[E] 에어락 방폭문 — LOCKED · EXOSUIT REQUIRED';
    },
    get canInteract() {
      return !airlockUnlocked;
    },
    onFocusEnter: () => undefined,
    onFocusExit: () => undefined,
    interact: (_c: InteractionContext) => {
      if (!airlockUnlocked) bus.publish('BunkerNotice', { text: '에어락 잠김 — 엑소슈트를 완성해 탑승해야 열립니다', tone: 'warn' });
    },
  };
  ctx.registerInteractable(airlockCollider, airlock);

  // ───────── 바닥 드론 회수 해치 + 승강 챔버 (면 겹침·Z-파이팅 완전 제거) ─────────
  const leafPivots: THREE.Object3D[] = [];
  let hatchLed: THREE.MeshStandardMaterial | null = null;
  if (ctx.visuals) {
    const depth = L.droneHatch.liftDepthMeters;
    const wallTopGap = 0.08;
    const pitH = depth - wallTopGap;
    // 승강 챔버 벽 (바닥면 y=0 및 해치 문짝 아래로 8cm 내려서 Z-파이팅 차단)
    for (const [w, dd, x, z] of [
      [hs - 0.04, 0.08, hx, hz - hs / 2 + 0.04],
      [hs - 0.04, 0.08, hx, hz + hs / 2 - 0.04],
      [0.08, hs - 0.2, hx - hs / 2 + 0.04, hz],
      [0.08, hs - 0.2, hx + hs / 2 - 0.04, hz],
    ] as const) {
      box(ctx, [w, pitH, dd], [x, -wallTopGap - pitH / 2, z], { material: m.darkSteel, collider: 'none' });
    }
    box(ctx, [hs - 0.2, 0.1, hs - 0.2], [hx, -depth + 0.05, hz], { material: m.grate, collider: 'none', name: 'DroneLiftPlatform' });
    hatchLed = m.cyanLed.clone();
    // 청록 LED 테두리 (가로·세로 코너 비겹침)
    for (const [w, dd, x, z] of [
      [hs + 0.36, 0.07, hx, hz - hs / 2 - 0.14],
      [hs + 0.36, 0.07, hx, hz + hs / 2 + 0.14],
      [0.07, hs + 0.21, hx - hs / 2 - 0.14, hz],
      [0.07, hs + 0.21, hx + hs / 2 + 0.14, hz],
    ] as const) {
      box(ctx, [w, 0.025, dd], [x, 0.018, z], { material: hatchLed, collider: 'none' });
    }
    floorFrame(ctx, hx, hz, hs + 0.78, hs + 0.78, 0.2, m.hazard, 0.011);
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(hx + side * (hs / 2 - 0.01), -0.028, hz);
      pivot.name = 'DroneHatchLeafPivot';
      ctx.root.add(pivot);
      box(ctx, [hs / 2 - 0.02, 0.052, hs - 0.04], [-side * ((hs / 2 - 0.02) / 2), 0, 0], { material: m.hazard, collider: 'none', parent: pivot });
      leafPivots.push(pivot);
    }
    // 해치 안내판은 주황 테두리 바깥으로 깔끔히 이동해 겹침 제거
    signPanel(ctx, [{ text: 'DRONE LIFT', color: PALETTE.cyan, size: 0.4 }, { text: '드론 회수 해치', color: '#F0F8FF', size: 0.3 }], 1.15, 0.38, [hx + hs / 2 + 1.15, 0.016, hz], 0, { emissive: 0.5 })?.rotateX(-Math.PI / 2);
  }
  // 해치 모서리 볼라드 (사람이 해치 위로 바로 걸어 들지 않게)
  for (const sx of [-1, 1]) for (const szz of [-1, 1]) box(ctx, [0.16, 0.9, 0.16], [hx + sx * (hs / 2 + 0.5), 0.45, hz + szz * (hs / 2 + 0.5)], { material: m.stripe });
  const hatch = new HangarHatchAnimator(leafPivots, shutter, os.heightMeters * 0.96, hatchLed);
  hatch.snap(false);

  return {
    hatch,
    workLights,
    keySpots,
    accentLights,
    airlock,
    airlockController,
    railings,
    stair: { steps: riserCount, riser, topX: stairTopX, z: sz },
    update: (dt, timeSec) => {
      hatch.update(dt, timeSec);
      if (airlockTarget > airlockOpen) {
        airlockOpen = Math.min(airlockTarget, airlockOpen + airlockRate * dt);
        applyAirlock();
      }
      if (trolley && hook) {
        // 크레인 트롤리가 천천히 레일을 오가며, 훅은 조금씩 오르내린다 (살아 있는 시설감)
        trolley.position.x = Math.sin(timeSec * 0.11) * (halfW - 3);
        const drop = 4.2 + Math.sin(timeSec * 0.23) * 0.6;
        hook.position.y += (-drop - hook.position.y) * evaluateDampingAlpha(2, dt);
        for (const cable of cables) {
          cable.scale.y = -hook.position.y;
          cable.position.y = hook.position.y / 2;
        }
      }
    },
  };
}
