/**
 * 좌우 공방 구역 + 입구 쪽 강화 단말기 프레임.
 * - 우측 2차 가공 공방 베이스: Step 6 설비 3종(고압 용광로·열에너지 추출기·화학 정제기) 받침대, 구리 전력 배선,
 *   바닥 자석 컨베이어 연결 소켓 3개(IAttachableConveyorSocket, 1단계에서는 미연결 상태 유지).
 * - 좌측 정밀 복원 구역 벽면 표시판 (작업대 본체·바이스·노즐·전원 집게는 Step 7 PartRestorationBench).
 * - 다이제틱 강화 단말기 프레임 (Step 8 연동용 물리 콘솔).
 */
import * as THREE from 'three';
import type { IAttachableConveyorSocket } from '../../Core/Contracts/IAttachableConveyorSocket.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { isBulkRawMaterial } from '../../Data/Enums/index.ts';
import type { RawMaterialType } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { FocusHighlighter, PALETTE, box, signPanel, strut } from './HangarKit.ts';
import type { HangarBuildContext } from './HangarKit.ts';

/** 바닥 플랜지형 자석 컨베이어 소켓 (2단계 자동화 확장 예약). */
export class ConveyorSocketFlange implements IAttachableConveyorSocket {
  readonly socketId: string;
  private feedId: string | null = null;
  private automationUnlocked = false;
  private deposit: (type: RawMaterialType, amount: number) => void;
  private readonly statusMaterial: THREE.MeshStandardMaterial | null;

  constructor(socketId: string, deposit: (type: RawMaterialType, amount: number) => void, statusMaterial: THREE.MeshStandardMaterial | null) {
    this.socketId = socketId;
    this.deposit = deposit;
    this.statusMaterial = statusMaterial;
    this.refresh();
  }

  get isConnected(): boolean {
    return this.feedId !== null;
  }

  get connectedFeedId(): string | null {
    return this.feedId;
  }

  /** Step 6: 공급선 원석이 회수함 대신 받침대 위 가공 설비 대기열로 들어가게 다시 잇는다. */
  bindDeposit(deposit: (type: RawMaterialType, amount: number) => void): void {
    this.deposit = deposit;
  }

  get automationUnlockedState(): boolean {
    return this.automationUnlocked;
  }

  /** 2단계(엑소슈트 이후) 자동화 해금 시 호출된다. 1단계에서는 false로 남아 연결을 거부한다. */
  setAutomationUnlocked(unlocked: boolean): void {
    this.automationUnlocked = unlocked;
    if (!unlocked) this.feedId = null;
    this.refresh();
  }

  tryAttachAutomationFeed(feedId: string): boolean {
    if (!this.automationUnlocked || feedId.trim() === '' || this.feedId !== null) return false;
    this.feedId = feedId;
    this.refresh();
    return true;
  }

  pushAutomatedInput(type: RawMaterialType, amount: number): void {
    if (!this.isConnected) throw new Error(`[ConveyorSocket] ${this.socketId}: 연결된 자동화 공급선이 없습니다.`);
    if (!isBulkRawMaterial(type)) throw new Error('[ConveyorSocket] 석화 파츠는 컨베이어로 옮길 수 없습니다.');
    if (!Number.isInteger(amount) || amount <= 0) throw new RangeError(`[ConveyorSocket] 수량이 잘못되었습니다: ${amount}`);
    this.deposit(type, amount);
  }

  private refresh(): void {
    if (!this.statusMaterial) return;
    const color = this.isConnected ? PALETTE.cyan : this.automationUnlocked ? PALETTE.coldWhite : '#3A4048';
    this.statusMaterial.color.set(color);
    this.statusMaterial.emissive.set(color);
    this.statusMaterial.emissiveIntensity = this.isConnected ? 1.6 : 0.25;
  }
}

export interface HangarWorkshops {
  readonly sockets: readonly ConveyorSocketFlange[];
  readonly terminal: IInteractable | null;
  update(dt: number, timeSec: number): void;
}

export interface HangarWorkshopsDeps {
  readonly bus: GameEventBus;
  readonly parts: PartProgressModel;
  readonly depositToBin: (type: RawMaterialType, amount: number) => void;
  /** Step 8: true면 다이제틱 3D 강화 단말기(DiegeticUpgradeTerminal)가 자리와 콜라이더를 전담한다. */
  readonly skipPlaceholderTerminal?: boolean;
}

export function buildHangarWorkshops(ctx: HangarBuildContext, deps: HangarWorkshopsDeps): HangarWorkshops {
  const cfg = ctx.config;
  const m = ctx.materials;
  const L = cfg.layout;
  const halfW = cfg.hangarDimensions.widthMeters / 2;

  // ───────── 우측 2차 가공 공방: 설비 받침대 3개 ─────────
  const wr = L.workshopRight;
  const bays = [
    { id: 'FURNACE', title: 'HIGH-PRESSURE FURNACE BAY', ko: '고압 용광로 설치 구역' },
    { id: 'THERMAL', title: 'THERMAL EXTRACTOR BAY', ko: '열에너지 추출기 설치 구역' },
    { id: 'CHEM', title: 'CHEMICAL REFINER BAY', ko: '화학 정제기 설치 구역' },
  ] as const;
  const ps = wr.pedestalSizeMeters;
  const sockets: ConveyorSocketFlange[] = [];
  wr.pedestalZ.forEach((z, i) => {
    const bay = bays[i];
    box(ctx, [ps, 0.36, ps], [wr.x, 0.18, z], { material: m.darkSteel, name: `StationPedestal_${bay.id}` });
    if (ctx.visuals) {
      // 받침대 볼트 앵커 + 안전 테두리
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 16), m.steel);
        bolt.position.set(wr.x + sx * (ps / 2 - 0.25), 0.41, z + sz * (ps / 2 - 0.25));
        ctx.root.add(bolt);
      }
      box(ctx, [ps + 0.3, 0.016, 0.15], [wr.x, 0.018, z - ps / 2 - 0.2], { material: m.hazard, collider: 'none' });
      box(ctx, [ps + 0.3, 0.016, 0.15], [wr.x, 0.018, z + ps / 2 + 0.2], { material: m.hazard, collider: 'none' });
      // 구리 전력 배선: 벽 전원반 → 바닥 케이블 트레이 → 받침대 단자함
      const panelX = halfW - 0.2;
      box(ctx, [0.3, 1.2, 0.8], [panelX, 2.2, z], { material: m.darkSteel, collider: 'none', name: 'PowerPanel' });
      box(ctx, [0.05, 0.12, 0.12], [panelX - 0.17, 2.6, z + 0.25], { material: m.coldLed, collider: 'none' });
      for (const dz of [-0.16, 0, 0.16]) {
        strut(ctx, { x: panelX - 0.1, y: 1.6, z: z + dz }, { x: panelX - 0.1, y: 0.06, z: z + dz }, 0.035, m.copper);
        strut(ctx, { x: panelX - 0.1, y: 0.06, z: z + dz }, { x: wr.x + ps / 2 + 0.05, y: 0.06, z: z + dz }, 0.035, m.copper);
      }
      box(ctx, [0.4, 0.3, 0.6], [wr.x + ps / 2 - 0.25, 0.51, z], { material: m.steel, collider: 'none', name: 'PedestalJunctionBox' });
      // 우측 벽면 지열 용암 유리 탱크 (클린 화이트 연구소 레퍼런스 장식, 콜라이더 없음)
      const podX = halfW - 1.25;
      const podBase = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.8, 0.72, 24), m.structure);
      podBase.position.set(podX, 0.36, z);
      ctx.root.add(podBase);
      const podAccent = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.035, 8, 32), m.stripe);
      podAccent.rotation.x = Math.PI / 2;
      podAccent.position.set(podX, 0.72, z);
      ctx.root.add(podAccent);
      const lavaCoreMat = new THREE.MeshStandardMaterial({
        color: '#E86A1E',
        emissive: '#B84208',
        emissiveIntensity: 0.4,
        roughness: 0.32,
        metalness: 0.05,
      });
      const lavaCore = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 1.95, 24), lavaCoreMat);
      lavaCore.position.set(podX, 1.72, z);
      ctx.root.add(lavaCore);
      const podGlassMat = new THREE.MeshPhysicalMaterial({
        color: '#FFF4EB',
        transparent: true,
        opacity: 0.22,
        roughness: 0.08,
        metalness: 0.05,
        depthWrite: false,
      });
      const podGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 2.55, 24), podGlassMat);
      podGlass.position.set(podX, 2.02, z);
      ctx.root.add(podGlass);
      const podCap = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.26, 24), m.structure);
      podCap.position.set(podX, 3.38, z);
      ctx.root.add(podCap);
      strut(ctx, { x: podX, y: 3.5, z }, { x: halfW - 0.1, y: 3.9, z }, 0.14, m.copper);
      signPanel(ctx, [
        { text: bay.title, color: PALETTE.stripe, size: 0.3 },
        { text: `${bay.ko} · 전력 배선 완료`, color: '#F0F8FF', size: 0.22 },
      ], 2.4, 0.5, [halfW - 0.02, 3.4, z], -Math.PI / 2, { border: PALETTE.stripe, emissive: 0.6 });
    }
    // 자석 컨베이어 연결 소켓 (바닥 플랜지)
    let status: THREE.MeshStandardMaterial | null = null;
    if (ctx.visuals) {
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.08, 24), m.steel);
      flange.position.set(wr.socketX, 0.04, z);
      flange.name = `ConveyorSocket_${bay.id}`;
      ctx.root.add(flange);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.06, 12), m.darkSteel);
        bolt.position.set(wr.socketX + Math.cos(a) * 0.35, 0.1, z + Math.sin(a) * 0.35);
        ctx.root.add(bolt);
      }
      status = new THREE.MeshStandardMaterial({ color: '#3A4048', emissive: '#3A4048', roughness: 0.4, toneMapped: false });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 6, 24), status);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(wr.socketX, 0.09, z);
      ctx.root.add(ring);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 24), m.darkSteel);
      cap.position.set(wr.socketX, 0.1, z);
      ctx.root.add(cap);
    }
    sockets.push(new ConveyorSocketFlange(`ConveyorSocket_${bay.id}`, deps.depositToBin, status));
  });

  // ───────── 좌측 정밀 복원 구역: 벽면 표시판 (작업대 본체는 Step 7 Restoration/PartRestorationBench.ts) ─────────
  const wl = L.workshopLeft;
  if (ctx.visuals) {
    signPanel(ctx, [
      { text: 'PART RESTORATION BENCH', color: PALETTE.cyan, size: 0.32 },
      { text: '파츠 복원대 · 석화 파츠를 바이스에 고정', color: '#F0F8FF', size: 0.22 },
    ], 2.4, 0.52, [-halfW + 0.02, 2.4, wl.benchZ], Math.PI / 2, { border: PALETTE.cyan, emissive: 0.6 });
  }

  // ───────── 다이제틱 강화 단말기 프레임 (Step 8 미사용 시 임시 자리) ─────────
  let terminalScreen: THREE.MeshStandardMaterial | null = null;
  let terminal: IInteractable | null = null;
  if (!deps.skipPlaceholderTerminal) {
    const [ux, , uz] = L.upgradeTerminal.position;
    const terminalBody = box(ctx, [1.3, 1.7, 0.55], [ux, 0.85, uz], { material: m.darkSteel, collider: 'fixture', name: 'UpgradeTerminalAnchor' });
    if (ctx.visuals) {
      box(ctx, [1.1, 0.7, 0.06], [ux, 1.95, uz + 0.1], { material: m.steel, collider: 'none' });
      terminalScreen = new THREE.MeshStandardMaterial({ color: '#0B1A1D', emissive: PALETTE.cyan, emissiveIntensity: 0.15, roughness: 0.3, toneMapped: false });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.58), terminalScreen);
      screen.position.set(ux, 1.95, uz + 0.135);
      ctx.root.add(screen);
      signPanel(ctx, [{ text: 'UPGRADE LINK // STANDBY', color: PALETTE.cyan, size: 0.34 }, { text: '강화 단말기 · 전원 대기', color: '#F0F8FF', size: 0.26 }], 0.94, 0.28, [ux, 1.95, uz + 0.14], 0, { background: '#071214', emissive: 0.9 });
      box(ctx, [1.2, 0.08, 0.5], [ux, 1.2, uz + 0.4], { material: m.steel, collider: 'none', rotX: -0.3 });
    }
    const terminalHighlight = new FocusHighlighter([terminalBody.mesh], cfg.humanRig.interaction.focusEmissiveBoost);
    terminal = {
      diegeticPromptText: '[E] 다이제틱 강화 단말기 — 전원 대기',
      canInteract: true,
      onFocusEnter: () => terminalHighlight.set(true),
      onFocusExit: () => terminalHighlight.set(false),
      interact: () => deps.bus.publish('BunkerNotice', { text: '강화 단말기 전원 대기 중 — 가공 재화 공급 라인 연결 필요', tone: 'info' }),
    };
    if (terminalBody.collider) ctx.registerInteractable(terminalBody.collider, terminal);
  }

  return {
    sockets,
    terminal,
    update: (_dt, timeSec) => {
      if (terminalScreen) terminalScreen.emissiveIntensity = 0.12 + 0.06 * (0.5 + 0.5 * Math.sin(timeSec * 1.3));
    },
  };
}
