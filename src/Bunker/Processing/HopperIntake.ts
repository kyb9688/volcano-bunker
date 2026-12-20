/**
 * 투입 호퍼 (HopperInteractable): 원석 바구니를 들고 바라보면 "[E] 원석 투입하기 (종류 · 수량)".
 * - 맞는 원석: 손이 바로 비고(바구니는 회수함 재고에서 빠진다), 바구니가 호퍼 위에서 crateTiltDeg만큼 기울며
 *   원석 알갱이 grainCount개가 중력으로 호퍼 안으로 와르르 쏟아진다. dumpDurationSec(0.45초) 뒤 DepositRawMaterials 호출,
 *   빈 바구니는 소멸한다.
 * - 맞지 않는 원석·석화 파츠: 투입구 테두리가 #FF4D1A로 rejectFlashBlinks번 점멸 + 거부음(운반 슬롯 onDeny) + HopperRejected.
 */
import * as THREE from 'three';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { ProcessingStationsConfig } from '../../Data/Configs/ProcessingStationsConfig.ts';
import type { RawMaterialType } from '../../Data/Enums/index.ts';
import { MATERIAL_DISPLAY_NAMES, RawMaterialCrate, createRawMaterialGrain } from '../Carry/CarryItems.ts';
import { FocusHighlighter, PALETTE } from '../Hangar/HangarKit.ts';
import type { StationFrame } from './StationKit.ts';

/** 경고 점멸 때 테두리 몸통은 어둡게, 발광은 1.1배로: 톤매핑 뒤에도 #FF4D1A 붉은 주황으로 보인다 (세게 하면 노랗게 날아간다). */
const REJECT_BODY = new THREE.Color('#1A0602');
const REJECT_GLOW = 1.1;

export interface HopperLayout {
  /** 호퍼 입구 윗면 중앙 (설비 로컬). */
  readonly mouth: readonly [number, number, number];
  /** 입구 크기 [x, z]. */
  readonly mouthSize: readonly [number, number];
  /** 깔때기 깊이 (입구 → 아래 목). */
  readonly depth: number;
  /** 쏟을 때 바구니가 서는 쪽 (설비 로컬 수평 방향, 사람 쪽). */
  readonly pourFrom: readonly [number, number];
}

export interface HopperDeps {
  readonly frame: StationFrame;
  readonly stationId: string;
  readonly displayName: string;
  readonly accepts: readonly RawMaterialType[];
  readonly layout: HopperLayout;
  readonly cfg: ProcessingStationsConfig['hopper'];
  readonly bus: GameEventBus;
  readonly focusBoost: number;
  readonly bodyMaterial: THREE.Material;
  /** 바구니를 회수함 재고에서 빼고 등록을 푼다. 실제로 빠진 수량. */
  readonly releaseCrate: (crate: RawMaterialCrate) => number;
  /** 연출이 끝난 뒤 설비 대기열에 넣는다. */
  readonly onDeposit: (type: RawMaterialType, amount: number) => void;
  readonly queued: () => number;
  readonly onDumpStart?: () => void;
}

interface Grain {
  readonly mesh: THREE.Mesh;
  readonly vel: THREE.Vector3;
  delay: number;
  alive: boolean;
}

export class HopperIntake implements ICarryReceiver, IInteractable {
  readonly receiverId: string;
  readonly canInteract = false;
  readonly meshes: THREE.Mesh[] = [];
  private readonly d: HopperDeps;
  private readonly rimMaterial: THREE.MeshStandardMaterial;
  private readonly rimBase = new THREE.Color(PALETTE.stripe);
  private readonly rejectColor: THREE.Color;
  private readonly highlight: FocusHighlighter;
  private dump: { crate: RawMaterialCrate; material: RawMaterialType; units: number; t: number; grains: Grain[] } | null = null;
  private flashT = -1;
  private rejectCount = 0;
  private depositCount = 0;

  constructor(deps: HopperDeps) {
    this.d = deps;
    this.receiverId = `${deps.stationId}_Hopper`;
    this.rejectColor = new THREE.Color(deps.cfg.rejectFlashColor);
    const f = deps.frame;
    const [mx, my, mz] = deps.layout.mouth;
    const [w, dz] = deps.layout.mouthSize;
    const depth = deps.layout.depth;
    // 상단 개방형 사각 깔때기: 4각 원뿔대(열린 면) + 철판 두께 테두리
    const funnelMaterial = deps.bodyMaterial.clone();
    funnelMaterial.side = THREE.DoubleSide;
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2 * 0.42, 1, 4, 1, true), funnelMaterial);
    funnel.rotation.y = Math.PI / 4;
    funnel.scale.set(w, depth, dz);
    funnel.position.set(mx, my - depth / 2, mz);
    funnel.name = 'HopperFunnel';
    f.group.add(funnel);
    this.meshes.push(funnel);
    this.rimMaterial = new THREE.MeshStandardMaterial({ color: PALETTE.stripe, emissive: '#000000', emissiveIntensity: 0, roughness: 0.5, metalness: 0.15 });
    const t = 0.05;
    for (const [sx, sz, lx, lz] of [[w + t, t, 0, -dz / 2], [w + t, t, 0, dz / 2], [t, dz + t, -w / 2, 0], [t, dz + t, w / 2, 0]] as const) {
      const rim = f.box([sx, 0.05, sz], [mx + lx, my + 0.025, mz + lz], this.rimMaterial, f.group, 'HopperRim');
      this.meshes.push(rim);
    }
    this.highlight = new FocusHighlighter([funnel], deps.focusBoost);
  }

  /** 투입 연출 진행 중인가. */
  get isDumping(): boolean {
    return this.dump !== null;
  }

  get rejectFlashActive(): boolean {
    return this.flashT >= 0;
  }

  /** 테두리 현재 발광 색 (검증용, #RRGGBB). */
  get rimEmissiveHex(): string {
    return `#${this.rimMaterial.emissive.getHexString().toUpperCase()}`;
  }

  get rejects(): number {
    return this.rejectCount;
  }

  get deposits(): number {
    return this.depositCount;
  }

  /** 지금 쏟아지는 중인 알갱이 수. */
  get fallingGrains(): number {
    return this.dump ? this.dump.grains.filter((g) => g.alive && g.delay <= 0).length : 0;
  }

  get diegeticPromptText(): string {
    const names = this.d.accepts.map((m) => MATERIAL_DISPLAY_NAMES[m]).join('·');
    return `${this.d.displayName} 투입 호퍼 — ${names} 투입 · 대기 ${this.d.queued()}`;
  }

  onFocusEnter(): void {
    this.highlight.set(true);
  }

  onFocusExit(): void {
    this.highlight.set(false);
  }

  interact(): void {
    // 맨손으로는 호퍼를 조작하지 않는다 (원석 바구니를 들고 와 E로 투입)
  }

  canReceive(item: ICarryableItem): { readonly ok: boolean; readonly reason: string } {
    if (item.payload.kind !== 'RawMaterialCrate') return { ok: false, reason: `${this.d.displayName} 호퍼 — 석화 파츠는 넣지 않습니다 (좌측 파츠 복원대로)` };
    if (this.dump) return { ok: false, reason: `${this.d.displayName} 호퍼 — 투입 중입니다` };
    const m = item.payload.material;
    if (!this.d.accepts.includes(m)) {
      const names = this.d.accepts.map((x) => MATERIAL_DISPLAY_NAMES[x]).join('·');
      return { ok: false, reason: `투입 불가 — ${this.d.displayName}는 ${names}만 받습니다 (${MATERIAL_DISPLAY_NAMES[m]} ✕)` };
    }
    return { ok: true, reason: '' };
  }

  receivePrompt(item: ICarryableItem): string {
    if (item.payload.kind !== 'RawMaterialCrate') return '';
    return `[E] 원석 투입하기 (${MATERIAL_DISPLAY_NAMES[item.payload.material]} · ${item.payload.units})`;
  }

  onReceiveDenied(item: ICarryableItem, reason: string): void {
    // 거부 순간 바로 붉은 경고 (점멸은 update가 이어 간다)
    this.flashT = 0;
    this.rimMaterial.color.copy(REJECT_BODY);
    this.rimMaterial.emissive.copy(this.rejectColor);
    this.rimMaterial.emissiveIntensity = REJECT_GLOW;
    this.rejectCount++;
    this.d.bus.publish('HopperRejected', {
      stationId: this.d.stationId,
      material: item.payload.kind === 'RawMaterialCrate' ? item.payload.material : null,
      reason,
    });
  }

  receive(item: ICarryableItem): boolean {
    if (!(item instanceof RawMaterialCrate) || !this.canReceive(item).ok) return false;
    const material = item.material;
    const units = this.d.releaseCrate(item);
    if (units <= 0) return false;
    // 손에서 내려 호퍼 위로: 사람 쪽에서 호퍼 입구 쪽으로 기울어진다
    const f = this.d.frame;
    const [mx, my, mz] = this.d.layout.mouth;
    const [px, pz] = this.d.layout.pourFrom;
    f.group.add(item.visual);
    item.visual.scale.setScalar(1);
    item.visual.position.set(mx + px, my + 0.34, mz + pz);
    item.visual.rotation.set(0, Math.atan2(-px, -pz) + Math.PI, 0, 'YXZ');
    const grains: Grain[] = [];
    // 알갱이 궤적은 Node 검증에서도 같은 규칙으로 돈다 (메시는 화면이 있을 때만 그려질 뿐)
    const look = createRawMaterialGrain(material);
    for (let i = 0; i < this.d.cfg.grainCount; i++) {
      const mesh = new THREE.Mesh(look.geometry, look.material);
      mesh.scale.setScalar(0.035 + ((i * 7) % 5) * 0.006);
      mesh.visible = false;
      f.group.add(mesh);
      grains.push({ mesh, vel: new THREE.Vector3(), delay: (i / this.d.cfg.grainCount) * this.d.cfg.dumpDurationSec * 0.55 + 0.1, alive: true });
    }
    this.dump = { crate: item, material, units, t: 0, grains };
    this.d.onDumpStart?.();
    return true;
  }

  update(dt: number, timeSec: number): void {
    const cfg = this.d.cfg;
    // 거부 점멸: rejectFlashBlinks번 #FF4D1A ↔ 원래 노랑
    if (this.flashT >= 0) {
      this.flashT += dt;
      const u = this.flashT / cfg.rejectFlashDurationSec;
      if (u >= 1) {
        this.flashT = -1;
        this.rimMaterial.color.copy(this.rimBase);
        this.rimMaterial.emissive.set('#000000');
        this.rimMaterial.emissiveIntensity = 0;
      } else {
        const on = Math.cos(u * cfg.rejectFlashBlinks * Math.PI * 2) > -0.2; // 켜진 상태로 시작해 blinks번 깜빡
        this.rimMaterial.color.copy(on ? REJECT_BODY : this.rimBase);
        this.rimMaterial.emissive.copy(on ? this.rejectColor : new THREE.Color('#000000'));
        this.rimMaterial.emissiveIntensity = on ? REJECT_GLOW : 0;
      }
    }
    const dump = this.dump;
    if (!dump) return;
    dump.t += dt;
    const u = Math.min(1, dump.t / cfg.dumpDurationSec);
    const tilt = THREE.MathUtils.degToRad(cfg.crateTiltDeg);
    // 앞쪽 0.3구간에 빠르게 기울고, 남은 시간 동안 털어 내듯 흔들린다
    const e = Math.min(1, u / 0.3);
    const shake = u > 0.3 ? Math.sin(timeSec * 55) * 0.05 * (1 - u) : 0;
    dump.crate.visual.rotation.x = -tilt * (1 - (1 - e) * (1 - e)) + shake;
    const [mx, my, mz] = this.d.layout.mouth;
    const [px, pz] = this.d.layout.pourFrom;
    const lipX = mx + px * 0.35;
    const lipZ = mz + pz * 0.35;
    for (const g of dump.grains) {
      if (!g.alive) continue;
      if (g.delay > 0) {
        g.delay -= dt;
        if (g.delay <= 0) {
          g.mesh.visible = true;
          g.mesh.position.set(lipX + (Math.random() - 0.5) * 0.25, my + 0.3, lipZ + (Math.random() - 0.5) * 0.15);
          g.vel.set(-px * 0.9 + (Math.random() - 0.5) * 0.4, 0.2 + Math.random() * 0.4, -pz * 0.9 + (Math.random() - 0.5) * 0.4);
        }
        continue;
      }
      g.vel.y -= 9.81 * dt;
      g.mesh.position.addScaledVector(g.vel, dt);
      g.mesh.rotation.x += dt * 9;
      g.mesh.rotation.z += dt * 7;
      // 입구 안으로 들어가면 깔때기 벽을 따라 모이며 사라진다
      if (g.mesh.position.y < my) {
        g.vel.x += (mx - g.mesh.position.x) * 30 * dt;
        g.vel.z += (mz - g.mesh.position.z) * 30 * dt;
      }
      if (g.mesh.position.y < my - this.d.layout.depth * 0.8) {
        g.alive = false;
        g.mesh.visible = false;
      }
    }
    if (u >= 1) {
      for (const g of dump.grains) g.mesh.removeFromParent();
      dump.crate.dispose();
      this.dump = null;
      this.depositCount++;
      this.d.onDeposit(dump.material, dump.units);
    }
  }
}
