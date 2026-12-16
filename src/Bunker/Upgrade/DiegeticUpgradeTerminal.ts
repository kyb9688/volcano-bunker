/**
 * Step 8 다이제틱 3D 강화 단말기 (DiegeticUpgradeTerminal).
 * 벙커 입구 좌측 벽면(UpgradeTerminalAnchor, [-7.8, 0, -14.1])에 세워진 물리 콘솔 위에
 * 고해상도 월드 스페이스 3D 디스플레이(THREE.CanvasTexture) + 상단 #00E5FF 펄스 라이트 + 물리 조작 데크를 구축한다.
 *
 * - [E] 상호작용 시 카메라가 콘솔 스크린 앞으로 부드럽게 포커스되며(ESC / [E]로 즉시 해제),
 *   원본 수식 기반 8종 업그레이드(현재 수치 → 다음 수치, 필요/보유 재화, 마일스톤 배지)를 실시간으로 렌더링한다.
 * - 마우스 Raycaster(스크린 카드 클릭) 및 키보드(1~8 / 방향키 / Enter / Space) 구매를 모두 지원한다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { RigSpawnPose } from '../../Core/Contracts/CommonTypes.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import { ProcessedCurrencyType } from '../../Data/Enums/index.ts';
import type { UpgradeId } from '../../Data/Configs/UpgradesConfig.ts';
import type { BunkerInventory } from '../../Data/Models/BunkerInventory.ts';
import type { UpgradeManager, UpgradeStatusSnapshot } from '../../Data/Models/UpgradeManager.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { Step8FinaleAndUpgradeAudio } from '../../Audio/Step8FinaleAndUpgradeAudio.ts';
import { FocusHighlighter, box } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';
import type { BenchCameraOverride } from '../Restoration/PartRestorationBench.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const AMBER = '#FF8A00';
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;

const SCREEN_W = 1.26;
const SCREEN_H = 0.84;
const TEX_W = 1280;
const TEX_H = 854;
const FOCUS_DURATION_SEC = 0.36;
const FOCUS_FOV_DEG = 52;

const CURRENCY_SHORT: Readonly<Record<ProcessedCurrencyType, string>> = {
  [ProcessedCurrencyType.RebuildAlloy]: '합금',
  [ProcessedCurrencyType.ThermalCell]: '열전지',
  [ProcessedCurrencyType.CoolantCartridge]: '냉각제',
};

interface CardRect {
  readonly index: number;
  readonly upgradeId: UpgradeId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const EXIT_RECT = { x: TEX_W - 170, y: 20, w: 144, h: 42 } as const;

export interface UpgradeTerminalHooks {
  readonly gsm?: GameStateManager;
  readonly activeEye?: () => THREE.Object3D | null;
  readonly isHoldingItem?: () => boolean;
  readonly setMovementEnabled?: (enabled: boolean) => void;
  readonly setCursorLocked?: (locked: boolean) => void;
  readonly audio?: () => Step8FinaleAndUpgradeAudio | null;
  readonly deny?: () => void;
}

export interface DiegeticUpgradeTerminalDeps {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  readonly upgrades: UpgradeManager;
  readonly inventory: BunkerInventory;
  readonly hooks: UpgradeTerminalHooks;
}

export class DiegeticUpgradeTerminal implements IInteractable {
  readonly root = new THREE.Group();
  readonly bodyCollider: RAPIER.Collider | null;
  readonly screenMesh: THREE.Mesh | null;
  readonly cameraOverride: BenchCameraOverride = {
    active: false,
    position: new THREE.Vector3(),
    quaternion: new THREE.Quaternion(),
    fovDeg: 70,
  };

  private readonly d: DiegeticUpgradeTerminalDeps;
  private readonly highlight: FocusHighlighter;
  private readonly pulseMaterial: THREE.MeshStandardMaterial | null;
  private readonly pulseLight: THREE.PointLight | null;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly texture: THREE.CanvasTexture | null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly cardRects: CardRect[] = [];
  private readonly screenCenterWorld = new THREE.Vector3();
  private readonly focusCamPos = new THREE.Vector3();
  private readonly focusCamQuat = new THREE.Quaternion();
  private readonly fromPos = new THREE.Vector3();
  private readonly fromQuat = new THREE.Quaternion();
  private fromFov = 70;
  private readonly anchorLocal: readonly [number, number, number];

  private focusPhase: 'idle' | 'entering' | 'focused' | 'exiting' = 'idle';
  private focusT = 0;
  private selectedIdx = 0;
  private hoveredIdx = -1;
  private hoverExit = false;
  private pulseTimer = 0;
  private rejectTimer = 0;
  private rejectIdx = -1;
  private dirty = true;
  private renderedSummary = '';

  constructor(deps: DiegeticUpgradeTerminalDeps) {
    this.d = deps;
    const ctx = deps.ctx;
    const m = ctx.materials;
    const L = ctx.config.layout.upgradeTerminal;
    this.anchorLocal = L.position;
    const [ux, , uz] = L.position;

    this.root.name = 'UpgradeTerminalRoot';
    this.root.position.set(ux, 0, uz);
    if (ctx.visuals) ctx.root.add(this.root);

    // ── 물리 본체 & 콜라이더 (UpgradeTerminalAnchor) ──
    const body = box(ctx, [1.52, 2.25, 0.58], [ux, 1.125, uz], {
      material: m.darkSteel,
      collider: 'fixture',
      name: 'UpgradeTerminalAnchor',
    });
    this.bodyCollider = body.collider;

    let deckMesh: THREE.Mesh | null = null;
    let screenMesh: THREE.Mesh | null = null;
    let pulseMaterial: THREE.MeshStandardMaterial | null = null;
    let pulseLight: THREE.PointLight | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let texture: THREE.CanvasTexture | null = null;

    if (ctx.visuals) {
      // 하단 기둥·사선 안전 테두리·경사 조작 데크
      box(ctx, [1.56, 0.08, 0.64], [0, 0.04, 0], { material: m.hazard, collider: 'none', parent: this.root });
      box(ctx, [1.44, 0.78, 0.52], [0, 1.72, 0.06], { material: m.steel, collider: 'none', parent: this.root, name: 'UpgradeTerminalBezel' });
      deckMesh = box(ctx, [1.46, 0.09, 0.54], [0, 1.08, 0.42], { material: m.steel, collider: 'none', parent: this.root, rotX: 0.34, name: 'UpgradeTerminalDeck' }).mesh;
      // 물리 버튼 8개 장식 (2×4)
      for (let i = 0; i < 8; i++) {
        const col = i % 4;
        const row = Math.floor(i / 4);
        box(ctx, [0.16, 0.025, 0.09], [-0.39 + col * 0.26, 1.13 + (row === 0 ? 0.02 : -0.02), 0.36 + row * 0.14], {
          material: i < 4 ? m.cyanLed : m.coldLed,
          collider: 'none',
          parent: this.root,
          rotX: 0.34,
        });
      }

      // 상단 #00E5FF 펄스 라이트 바 + 포인트 라이트
      pulseMaterial = new THREE.MeshStandardMaterial({
        color: CYAN,
        emissive: CYAN,
        emissiveIntensity: 0.6,
        roughness: 0.3,
        metalness: 0.1,
        toneMapped: false,
      });
      box(ctx, [1.34, 0.09, 0.12], [0, 2.24, 0.25], {
        material: pulseMaterial,
        collider: 'none',
        parent: this.root,
        name: 'UpgradeTerminalPulseBar',
      });
      pulseLight = new THREE.PointLight(CYAN, 0.6, 4.5, 1.6);
      pulseLight.position.set(0, 2.25, 0.5);
      this.root.add(pulseLight);

      // 고해상도 월드 스페이스 3D 스크린 (THREE.CanvasTexture)
      if (typeof document !== 'undefined') {
        canvas = document.createElement('canvas');
        canvas.width = TEX_W;
        canvas.height = TEX_H;
        texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
      }
      const screenMat = new THREE.MeshBasicMaterial({
        map: texture,
        color: '#FFFFFF',
        toneMapped: false,
      });
      screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), screenMat);
      screenMesh.position.set(0, 1.72, 0.33);
      screenMesh.name = 'UpgradeTerminalScreen3D';
      this.root.add(screenMesh);
    }

    this.screenMesh = screenMesh;
    this.pulseMaterial = pulseMaterial;
    this.pulseLight = pulseLight;
    this.canvas = canvas;
    this.texture = texture;

    // 2열 × 4행 카드 레이아웃 좌표 미리 계산 (히트 판정·렌더 공용)
    const padX = 28;
    const topY = 96;
    const gapX = 22;
    const gapY = 16;
    const cardW = (TEX_W - padX * 2 - gapX) / 2;
    const cardH = (TEX_H - topY - 38 - gapY * 3) / 4;
    deps.upgrades.definitions.forEach((def, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      this.cardRects.push({
        index: i,
        upgradeId: def.upgradeId,
        x: padX + col * (cardW + gapX),
        y: topY + row * (cardH + gapY),
        w: cardW,
        h: cardH,
      });
    });

    // 포커스 카메라 목표 계산 (스크린 정면 1.05m 앞)
    this.screenCenterWorld.set(ux + ctx.origin.x, 1.72 + ctx.origin.y, uz + 0.33 + ctx.origin.z);
    this.focusCamPos.set(ux + ctx.origin.x, 1.72 + ctx.origin.y, uz + 1.32 + ctx.origin.z);
    const mat = new THREE.Matrix4().lookAt(this.focusCamPos, this.screenCenterWorld, new THREE.Vector3(0, 1, 0));
    this.focusCamQuat.setFromRotationMatrix(mat);

    this.highlight = new FocusHighlighter([body.mesh, deckMesh], ctx.config.humanRig.interaction.focusEmissiveBoost);
    if (this.bodyCollider) ctx.registerInteractable(this.bodyCollider, this, undefined, 'UpgradeTerminalAnchor');

    deps.bus.subscribe('UpgradeLevelChanged', () => {
      this.dirty = true;
    });
    deps.bus.subscribe('BunkerInventoryChanged', () => {
      this.dirty = true;
    });
    this.renderTexture();
  }

  // ───────────── IInteractable ─────────────

  get canInteract(): boolean {
    return true;
  }

  get diegeticPromptText(): string {
    if (this.d.hooks.isHoldingItem?.()) return '강화 단말기 — 양손의 물체를 먼저 내려놓으세요 [G]';
    return '[E] 다이제틱 강화 단말기 접속 (드론·공방 8종 업그레이드)';
  }

  onFocusEnter(): void {
    this.highlight.set(true);
  }

  onFocusExit(): void {
    this.highlight.set(false);
  }

  interact(): void {
    if (this.d.hooks.isHoldingItem?.()) {
      this.d.hooks.deny?.();
      this.d.bus.publish('BunkerNotice', { text: '양손에 든 물체를 먼저 내려놓으세요 — [G] 내려놓기', tone: 'warn' });
      return;
    }
    this.enterFocus();
  }

  // ───────────── 조회 ─────────────

  get isFocused(): boolean {
    return this.focusPhase === 'entering' || this.focusPhase === 'focused';
  }

  get isActive(): boolean {
    return this.focusPhase !== 'idle';
  }

  get selectedIndex(): number {
    return this.selectedIdx;
  }

  get pulseIntensity(): number {
    return this.pulseMaterial?.emissiveIntensity ?? 0;
  }

  get screenSummaryText(): string {
    return this.renderedSummary;
  }

  standingPose(): RigSpawnPose {
    const [ux, , uz] = this.anchorLocal;
    const o = this.d.ctx.origin;
    return {
      position: { x: ux + o.x, y: o.y, z: uz + 1.55 + o.z },
      yawRad: 0,
      pitchRad: THREE.MathUtils.degToRad(-4),
    };
  }

  screenWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.screenCenterWorld);
  }

  // ───────────── 포커스 제어 ─────────────

  enterFocus(): boolean {
    if (this.focusPhase === 'entering' || this.focusPhase === 'focused') return false;
    const gsm = this.d.hooks.gsm;
    if (gsm && gsm.current !== GameState.BUNKER_FPS) return false;
    const eye = this.d.hooks.activeEye?.();
    if (eye) {
      eye.updateWorldMatrix(true, false);
      eye.getWorldPosition(this.fromPos);
      eye.getWorldQuaternion(this.fromQuat);
    } else {
      this.fromPos.copy(this.focusCamPos).add(new THREE.Vector3(0, 0.1, 0.5));
      this.fromQuat.copy(this.focusCamQuat);
    }
    this.fromFov = this.d.ctx.config.humanRig.camera.fovDeg;
    this.focusPhase = 'entering';
    this.focusT = 0;
    this.cameraOverride.active = true;
    this.applyCameraBlend(0);
    this.d.hooks.setMovementEnabled?.(false);
    this.d.hooks.setCursorLocked?.(false);
    this.d.hooks.audio?.()?.playUpgradeFocus(true);
    this.dirty = true;
    this.renderTexture();
    return true;
  }

  exitFocus(): boolean {
    if (this.focusPhase === 'idle' || this.focusPhase === 'exiting') return false;
    this.focusPhase = 'exiting';
    this.focusT = 0;
    this.hoveredIdx = -1;
    this.hoverExit = false;
    this.d.hooks.audio?.()?.playUpgradeFocus(false);
    return true;
  }

  /** 즉시 포커스 해제 (비상시/상태 전환). */
  snapExit(): void {
    this.focusPhase = 'idle';
    this.focusT = 0;
    this.cameraOverride.active = false;
    if (this.d.hooks.gsm?.current === GameState.BUNKER_FPS) {
      this.d.hooks.setMovementEnabled?.(true);
    }
  }

  // ───────────── 입력 (마우스 레이캐스트 · 키보드) ─────────────

  pointerMove(ndcX: number, ndcY: number, camera: THREE.Camera): void {
    if (!this.isFocused) return;
    const hit = this.hitTestScreen(ndcX, ndcY, camera);
    if (!hit) {
      if (this.hoveredIdx !== -1 || this.hoverExit) {
        this.hoveredIdx = -1;
        this.hoverExit = false;
        this.dirty = true;
      }
      return;
    }
    if (hit.exit !== this.hoverExit || hit.cardIndex !== this.hoveredIdx) {
      this.hoverExit = hit.exit;
      this.hoveredIdx = hit.cardIndex;
      if (hit.cardIndex >= 0) this.selectedIdx = hit.cardIndex;
      this.dirty = true;
    }
  }

  pointerDown(ndcX: number, ndcY: number, button: number, camera: THREE.Camera): boolean {
    if (!this.isFocused || button !== 0) return false;
    const hit = this.hitTestScreen(ndcX, ndcY, camera);
    if (!hit) return false;
    if (hit.exit) {
      this.exitFocus();
      return true;
    }
    if (hit.cardIndex >= 0) {
      this.selectedIdx = hit.cardIndex;
      this.purchaseIndex(hit.cardIndex);
      return true;
    }
    return false;
  }

  handleKey(code: string): boolean {
    if (!this.isFocused) return false;
    switch (code) {
      case 'Escape':
      case 'KeyE':
        this.exitFocus();
        return true;
      case 'ArrowLeft':
      case 'KeyA':
        this.moveSelection(-1);
        return true;
      case 'ArrowRight':
      case 'KeyD':
        this.moveSelection(1);
        return true;
      case 'ArrowUp':
      case 'KeyW':
        this.moveSelection(-2);
        return true;
      case 'ArrowDown':
      case 'KeyS':
        this.moveSelection(2);
        return true;
      case 'Enter':
      case 'Space':
        this.purchaseIndex(this.selectedIdx);
        return true;
      default: {
        const match = /^Digit([1-8])$/.exec(code);
        if (match) {
          const idx = Number(match[1]) - 1;
          this.selectedIdx = idx;
          this.purchaseIndex(idx);
          return true;
        }
        return false;
      }
    }
  }

  purchaseIndex(index: number): boolean {
    const def = this.d.upgrades.definitions[index];
    if (!def) return false;
    return this.purchaseUpgrade(def.upgradeId);
  }

  purchaseUpgrade(upgradeId: UpgradeId | string): boolean {
    const idx = this.d.upgrades.definitions.findIndex((u) => u.upgradeId === upgradeId);
    if (idx < 0) return false;
    this.selectedIdx = idx;
    const res = this.d.upgrades.tryPurchaseUpgrade(upgradeId);
    const snap = this.d.upgrades.snapshotOf(upgradeId);
    if (res.ok) {
      this.pulseTimer = 0.85;
      const isMilestone = snap.definition.milestones?.some((m) => m.level === res.newLevel) ?? false;
      this.d.hooks.audio?.()?.playUpgradePurchase(res.newLevel, isMilestone);
      const ms = snap.definition.milestones?.find((m) => m.level === res.newLevel);
      const text = ms ? `${snap.displayName} Lv.${res.newLevel} — ${ms.label}` : `${snap.displayName} Lv.${res.newLevel} 강화 완료`;
      this.d.bus.publish('BunkerNotice', { text, tone: 'info' });
      this.dirty = true;
      this.renderTexture();
      return true;
    }
    this.rejectIdx = idx;
    this.rejectTimer = 0.45;
    this.d.hooks.deny?.();
    const reason = res.reason === 'maxLevel' ? `${snap.displayName} — 이미 최대 레벨입니다` : `${snap.displayName} — 가공 재화가 부족합니다`;
    this.d.bus.publish('BunkerNotice', { text: reason, tone: 'warn' });
    this.dirty = true;
    this.renderTexture();
    return false;
  }

  // ───────────── 틱 ─────────────

  update(dt: number, timeSec: number): void {
    if (this.focusPhase === 'entering') {
      this.focusT += dt;
      const u = Math.min(1, this.focusT / FOCUS_DURATION_SEC);
      this.applyCameraBlend(smooth01(u));
      if (u >= 1) this.focusPhase = 'focused';
    } else if (this.focusPhase === 'exiting') {
      this.focusT += dt;
      const eye = this.d.hooks.activeEye?.();
      if (eye) {
        eye.updateWorldMatrix(true, false);
        eye.getWorldPosition(this.fromPos);
        eye.getWorldQuaternion(this.fromQuat);
      }
      const u = Math.min(1, this.focusT / (FOCUS_DURATION_SEC * 0.85));
      this.applyCameraBlend(1 - smooth01(u));
      if (u >= 1) {
        this.focusPhase = 'idle';
        this.cameraOverride.active = false;
        if (this.d.hooks.gsm?.current === GameState.BUNKER_FPS) {
          this.d.hooks.setMovementEnabled?.(true);
          this.d.hooks.setCursorLocked?.(true);
        }
      }
    }

    if (this.pulseTimer > 0) this.pulseTimer = Math.max(0, this.pulseTimer - dt);
    if (this.rejectTimer > 0) {
      this.rejectTimer = Math.max(0, this.rejectTimer - dt);
      if (this.rejectTimer === 0) {
        this.rejectIdx = -1;
        this.dirty = true;
      }
    }

    // 상단 #00E5FF 펄스 라이트 (구매 성공 시 강하게 점등 후 감쇠)
    if (this.pulseMaterial) {
      const idlePulse = 0.55 + 0.25 * Math.sin(timeSec * 2.2);
      const purchaseBoost = this.pulseTimer > 0 ? Math.sin((this.pulseTimer / 0.85) * Math.PI) * 3.8 : 0;
      const targetIntensity = idlePulse + purchaseBoost;
      this.pulseMaterial.emissiveIntensity += (targetIntensity - this.pulseMaterial.emissiveIntensity) * evaluateDampingAlpha(14, dt);
      if (this.pulseLight) this.pulseLight.intensity = 0.5 + this.pulseMaterial.emissiveIntensity * 0.9;
    }

    if (this.dirty) {
      this.renderTexture();
    }
  }

  // ───────────── 내부 ─────────────

  private moveSelection(delta: number): void {
    const n = this.d.upgrades.definitions.length;
    this.selectedIdx = (this.selectedIdx + delta + n) % n;
    this.dirty = true;
    this.renderTexture();
  }

  private applyCameraBlend(e: number): void {
    this.cameraOverride.position.copy(this.fromPos).lerp(this.focusCamPos, e);
    this.cameraOverride.quaternion.copy(this.fromQuat).slerp(this.focusCamQuat, e);
    this.cameraOverride.fovDeg = this.fromFov + (FOCUS_FOV_DEG - this.fromFov) * e;
  }

  private hitTestScreen(ndcX: number, ndcY: number, camera: THREE.Camera): { cardIndex: number; exit: boolean } | null {
    if (!this.screenMesh) return null;
    this.screenMesh.updateWorldMatrix(true, false);
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const hits = this.raycaster.intersectObject(this.screenMesh, false);
    const uv = hits[0]?.uv;
    if (!uv) return null;
    const px = uv.x * TEX_W;
    const py = (1 - uv.y) * TEX_H;
    if (px >= EXIT_RECT.x && px <= EXIT_RECT.x + EXIT_RECT.w && py >= EXIT_RECT.y && py <= EXIT_RECT.y + EXIT_RECT.h) {
      return { cardIndex: -1, exit: true };
    }
    for (const r of this.cardRects) {
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
        return { cardIndex: r.index, exit: false };
      }
    }
    return null;
  }

  private renderTexture(): void {
    this.dirty = false;
    const snaps = this.d.upgrades.snapshotAll();
    const wallet = this.d.inventory.currencySnapshot();
    this.renderedSummary = snaps.map((s) => `${s.upgradeId}:Lv${s.level}(${formatStat(s.upgradeId, s.currentValue)})`).join(' | ');

    const g = this.canvas?.getContext('2d');
    if (!g || !this.texture) return;

    // 배경 & 스캔라인 격자
    g.fillStyle = '#071115';
    g.fillRect(0, 0, TEX_W, TEX_H);
    g.fillStyle = 'rgba(0, 229, 255, 0.03)';
    for (let y = 0; y < TEX_H; y += 6) g.fillRect(0, y, TEX_W, 2);

    // 외곽 테두리
    g.strokeStyle = CYAN;
    g.lineWidth = 4;
    g.strokeRect(8, 8, TEX_W - 16, TEX_H - 16);

    // 헤더
    g.fillStyle = '#0C1E24';
    g.fillRect(14, 14, TEX_W - 28, 62);
    g.font = '700 24px Consolas, "D2Coding", "Malgun Gothic", monospace';
    g.fillStyle = CYAN;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText('DIEGETIC UPGRADE TERMINAL // STAGE 1', 30, 45);

    // 보유 재화
    const walletStr = (Object.keys(CURRENCY_SHORT) as ProcessedCurrencyType[])
      .map((c) => `${CURRENCY_SHORT[c]} ${wallet[c]}`)
      .join('   |   ');
    g.font = '700 22px Consolas, "D2Coding", "Malgun Gothic", monospace';
    g.fillStyle = WHITE;
    g.textAlign = 'right';
    g.fillText(walletStr, EXIT_RECT.x - 24, 45);

    // EXIT 버튼
    g.fillStyle = this.hoverExit ? '#1B3A42' : '#0E242A';
    g.fillRect(EXIT_RECT.x, EXIT_RECT.y, EXIT_RECT.w, EXIT_RECT.h);
    g.strokeStyle = this.hoverExit ? WHITE : CYAN;
    g.lineWidth = 2;
    g.strokeRect(EXIT_RECT.x, EXIT_RECT.y, EXIT_RECT.w, EXIT_RECT.h);
    g.fillStyle = WHITE;
    g.textAlign = 'center';
    g.font = '700 18px Consolas, "D2Coding", "Malgun Gothic", monospace';
    g.fillText('[ESC/E] 닫기', EXIT_RECT.x + EXIT_RECT.w / 2, EXIT_RECT.y + EXIT_RECT.h / 2);

    // 8개 업그레이드 카드
    this.cardRects.forEach((r, i) => {
      const s = snaps[i];
      const isSelected = i === this.selectedIdx;
      const isHovered = i === this.hoveredIdx;
      const isRejected = i === this.rejectIdx && this.rejectTimer > 0;
      this.drawCard(g, r, s, wallet, isSelected, isHovered, isRejected);
    });

    this.texture.needsUpdate = true;
  }

  private drawCard(
    g: CanvasRenderingContext2D,
    r: CardRect,
    s: UpgradeStatusSnapshot,
    wallet: Readonly<Record<ProcessedCurrencyType, number>>,
    selected: boolean,
    hovered: boolean,
    rejected: boolean,
  ): void {
    g.fillStyle = rejected ? '#2A120E' : hovered || selected ? '#0E262E' : '#0A181D';
    g.fillRect(r.x, r.y, r.w, r.h);

    g.strokeStyle = rejected ? HEAT : s.affordable ? (selected || hovered ? WHITE : CYAN) : selected ? AMBER : '#244149';
    g.lineWidth = selected || hovered || rejected ? 3.5 : 2;
    g.strokeRect(r.x, r.y, r.w, r.h);

    // 상단 제목 + 레벨
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.font = '700 22px Consolas, "D2Coding", "Malgun Gothic", monospace';
    g.fillStyle = WHITE;
    g.fillText(`[${r.index + 1}] ${s.displayName}`, r.x + 16, r.y + 14, r.w - 140);

    g.textAlign = 'right';
    g.fillStyle = s.isMaxLevel ? AMBER : CYAN;
    g.fillText(`Lv.${s.level} / ${s.maxLevel}`, r.x + r.w - 16, r.y + 14);

    // 설명 요약
    g.textAlign = 'left';
    g.font = '500 15px Consolas, "D2Coding", "Malgun Gothic", monospace';
    g.fillStyle = '#9BB8C0';
    g.fillText(s.description, r.x + 16, r.y + 46, r.w - 32);

    // 현재 수치 → 다음 수치 (원본 수식 실시간 계산)
    const curStr = formatStat(s.upgradeId, s.currentValue);
    const nextStr = s.nextValue === null ? 'MAX' : formatStat(s.upgradeId, s.nextValue);
    g.font = '700 21px Consolas, "D2Coding", "Malgun Gothic", monospace';
    g.fillStyle = WHITE;
    g.fillText(`${curStr}  →  ${nextStr}`, r.x + 16, r.y + 76, r.w - 32);

    // 마일스톤 배지 (ChiselPower Lv.4 / Lv.7 등)
    const nextMilestone = s.definition.milestones?.find((m) => m.level > s.level) ?? s.definition.milestones?.at(-1);
    if (nextMilestone) {
      const unlocked = s.level >= nextMilestone.level;
      g.font = '700 14px Consolas, "D2Coding", "Malgun Gothic", monospace';
      g.fillStyle = unlocked ? CYAN : AMBER;
      g.fillText(`${unlocked ? '★' : '◆'} Lv.${nextMilestone.level}: ${nextMilestone.label}`, r.x + 16, r.y + 106, r.w - 32);
    }

    // 하단 비용 표시 (보유/필요)
    const costY = r.y + r.h - 36;
    if (s.isMaxLevel) {
      g.font = '700 18px Consolas, "D2Coding", "Malgun Gothic", monospace';
      g.fillStyle = AMBER;
      g.fillText('MAX LEVEL REACHED', r.x + 16, costY);
    } else {
      let cx = r.x + 16;
      g.font = '700 18px Consolas, "D2Coding", "Malgun Gothic", monospace';
      for (const cost of s.costs) {
        const have = wallet[cost.currency] ?? 0;
        const ok = have >= cost.amount;
        g.fillStyle = ok ? CYAN : HEAT;
        const label = `${CURRENCY_SHORT[cost.currency]} ${have}/${cost.amount}`;
        g.fillText(label, cx, costY);
        cx += g.measureText(label).width + 22;
      }
      g.textAlign = 'right';
      g.fillStyle = s.affordable ? CYAN : '#7B564A';
      g.fillText(s.affordable ? '클릭 / Enter 강화' : '재화 부족', r.x + r.w - 16, costY);
    }
  }
}

export function formatStat(upgradeId: UpgradeId, value: number): string {
  switch (upgradeId) {
    case 'ChiselPower':
      return `${value.toFixed(1)} DMG`;
    case 'ChiselAttackSpeed':
      return `${value.toFixed(2)} /s`;
    case 'DroneBatteryMax':
      return `${Math.round(value)} CAP`;
    case 'ThermalCooling':
      return `+${(value * 100).toFixed(0)}% 냉각저항`;
    case 'CargoCapacity':
      return `${Math.round(value)} WT`;
    case 'MoveSpeed':
      return `${value.toFixed(2)} m/s`;
    case 'PartScannerRange':
      return `${Math.round(value)} m`;
    case 'RefineryYield':
      return `×${value.toFixed(2)}`;
  }
}

function smooth01(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}
