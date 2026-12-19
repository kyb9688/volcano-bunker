/**
 * 드론 해치 옆 대형 물리 회수함 (BunkerRecoveryBin, 1.8 × 0.75 × 1.2m 열린 철제 바구니).
 * 귀환 데이터는 이미 BunkerInventory(원자재)·PartProgressModel(파츠)에 반영되어 있고, 회수함은 그것을 "실물"로 만든다:
 *  - 원자재: 종류별로 (재고량 − 이미 바구니로 나와 있는 수량)을 crateCapacityUnits씩 나눠 RawMaterialCrate로 스폰.
 *    불변식: 종류별 바구니 수량 합 == inventory.binAmount(종류).  (긴급 회수면 손실 뒤 남은 양만 스폰된다)
 *  - 파츠: InBunkerRecoveryBin 상태인데 아직 실물이 없는 파츠마다 CarryablePartItem 스폰.
 *  - 슬롯: 가로 slotColumns × 세로 slotRows × 층 layers 칸에 위에서 spawnDropHeightMeters 떨어뜨려 쌓고,
 *    칸이 모자라면 회수함 옆 바닥 대기열(overflowStart, overflowStepMeters 간격)에 놓는다.
 *  - 다시 넣기: ICarryReceiver라서 들고 있던 바구니·석화 파츠를 빈 칸에 되돌려 놓을 수 있다.
 * 파츠 상태 전이(→ InBunkerRecoveryBin) 이벤트 PartLifecycleChanged는 귀환 처리(SortieRecovery)가 발행하고,
 * 회수함은 스폰 결과를 RecoveryBinSpawned로 알린다.
 */
import * as THREE from 'three';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import { ALL_EXOSUIT_PARTS, BULK_RAW_MATERIALS, PartLifecycleState } from '../../Data/Enums/index.ts';
import type { ExosuitPartId, RawMaterialType } from '../../Data/Enums/index.ts';
import type { BunkerInventory } from '../../Data/Models/BunkerInventory.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { CarryablePartItem, MATERIAL_DISPLAY_NAMES, RawMaterialCrate } from '../Carry/CarryItems.ts';
import type { CarryProp, CarryPropContext } from '../Carry/CarryProp.ts';
import { FocusHighlighter, PALETTE, box, signPanel } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';
import type { InteractionRegistry } from '../Interaction/InteractionRegistry.ts';

/** 수량을 용량 단위 묶음으로 나눈다: 23, 10 → [10, 10, 3]. */
export function splitIntoCrates(units: number, capacity: number): number[] {
  const out: number[] = [];
  let left = Math.max(0, Math.floor(units));
  while (left > 0) {
    const n = Math.min(capacity, left);
    out.push(n);
    left -= n;
  }
  return out;
}

export interface RecoveryBinOptions {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly registry: InteractionRegistry;
  readonly propContext: CarryPropContext;
}

interface Slot {
  readonly local: THREE.Vector3;
  item: CarryProp | null;
}

export class BunkerRecoveryBin {
  readonly receiver: ICarryReceiver;
  readonly focusTarget: IInteractable;

  private readonly o: RecoveryBinOptions;
  private readonly slots: Slot[] = [];
  private readonly crates: RawMaterialCrate[] = [];
  private readonly partItems = new Map<ExosuitPartId, CarryablePartItem>();
  private overflowCursor = 0;
  private readonly origin: THREE.Vector3;
  private readonly binPos: THREE.Vector3;
  private readonly floorTop: number;

  constructor(options: RecoveryBinOptions) {
    this.o = options;
    const ctx = options.ctx;
    const cfg = ctx.config;
    const b = cfg.layout.recoveryBin;
    this.origin = ctx.origin.clone();
    this.binPos = new THREE.Vector3(b.position[0], b.position[1], b.position[2]);
    const [w, h, d] = b.sizeMeters;
    const m = ctx.materials;
    const wall = 0.06;
    const floorT = 0.1;
    this.floorTop = floorT;
    const [bx, , bz] = b.position;

    // ── 열린 바구니 몸체 (바닥판·4벽 모서리 비겹침 설계로 Z-파이팅 완전 제거) ──
    const floor = box(ctx, [w - 2 * wall, floorT, d - 2 * wall], [bx, floorT / 2 + 0.002, bz], { material: m.darkSteel, collider: 'fixture', name: 'RecoveryBinFloor' });
    const walls = [
      box(ctx, [w, h, wall], [bx, h / 2, bz - d / 2 + wall / 2], { material: m.structure, collider: 'fixture', name: 'RecoveryBinWall' }),
      box(ctx, [w, h, wall], [bx, h / 2, bz + d / 2 - wall / 2], { material: m.structure, collider: 'fixture', name: 'RecoveryBinWall' }),
      box(ctx, [wall, h, d - 2 * wall], [bx - w / 2 + wall / 2, h / 2, bz], { material: m.structure, collider: 'fixture', name: 'RecoveryBinWall' }),
      box(ctx, [wall, h, d - 2 * wall], [bx + w / 2 - wall / 2, h / 2, bz], { material: m.structure, collider: 'fixture', name: 'RecoveryBinWall' }),
    ];
    if (ctx.visuals) {
      box(ctx, [w + 0.04, 0.04, wall + 0.02], [bx, h + 0.02, bz - d / 2 + wall / 2], { material: m.stripe, collider: 'none' });
      box(ctx, [w + 0.04, 0.04, wall + 0.02], [bx, h + 0.02, bz + d / 2 - wall / 2], { material: m.stripe, collider: 'none' });
      // 해치 쪽에서 내려오는 이송 슈트 (드론 회수 → 회수함)
      const [hx, , hz] = cfg.layout.droneHatch.position;
      const chute = box(ctx, [0.7, 0.06, Math.hypot(bx - hx, bz - hz) - 0.6], [(bx + hx) / 2 + 0.3, h + 0.35, (bz + hz) / 2], { material: m.grate, collider: 'none', name: 'RecoveryChute' }).mesh;
      if (chute) chute.rotation.y = Math.atan2(bx - hx, bz - hz);
      signPanel(ctx, [
        { text: 'RECOVERY BIN', color: PALETTE.cyan, size: 0.42 },
        { text: '드론 회수함 · 귀환물 자동 이송', color: '#F0F8FF', size: 0.3 },
      ], 1.3, 0.34, [bx, h * 0.55, bz - d / 2 - 0.015], Math.PI, { border: PALETTE.cyan, emissive: 0.55 });
    }

    // ── 슬롯 격자 ──
    const cols = b.slotColumns;
    const rows = b.slotRows;
    const crateH = cfg.items.crateSizeMeters[1];
    for (let layer = 0; layer < b.layers; layer++) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = bx - w / 2 + wall + ((w - 2 * wall) * (c + 0.5)) / cols;
          const z = bz - d / 2 + wall + ((d - 2 * wall) * (r + 0.5)) / rows;
          this.slots.push({ local: new THREE.Vector3(x, floorT + layer * (crateH + 0.02), z), item: null });
        }
      }
    }

    const highlight = new FocusHighlighter([floor.mesh, ...walls.map((x) => x.mesh)], cfg.humanRig.interaction.focusEmissiveBoost);
    this.receiver = {
      receiverId: 'BunkerRecoveryBin',
      canReceive: (item: ICarryableItem) => {
        if (item.payload.kind === 'CarryablePart' && item.payload.partState !== PartLifecycleState.InBunkerRecoveryBin) {
          return { ok: false, reason: '복원 공정이 시작된 파츠는 회수함에 넣지 않습니다' };
        }
        if (!this.freeSlot(0)) return { ok: false, reason: '회수함 1층 칸이 가득 찼습니다 — 바닥에 [G]로 내려놓으세요' };
        return { ok: true, reason: '' };
      },
      receivePrompt: (item) => `[E] 회수함에 되돌려 놓기 — ${item.displayName}`,
      receive: (item) => {
        const slot = this.freeSlot(0) ?? this.freeSlot(1);
        if (!slot) return false;
        slot.item = item as CarryProp;
        item.onPlaced(this.toWorld(slot.local, 0.02), 0, 'dynamic');
        return true;
      },
    };
    const crates = this.crates;
    const partItems = this.partItems;
    this.focusTarget = {
      get diegeticPromptText() {
        const inBin = [...partItems.values()].filter((p) => p.partState === PartLifecycleState.InBunkerRecoveryBin).length;
        return `드론 회수함 — 원석 바구니 ${crates.filter((c) => !c.isDisposed).length}개 · 석화 파츠 ${inBin}개`;
      },
      canInteract: false,
      onFocusEnter: () => highlight.set(true),
      onFocusExit: () => highlight.set(false),
      interact: () => undefined,
    };
    for (const part of [floor, ...walls]) if (part.collider) ctx.registerInteractable(part.collider, this.focusTarget, this.receiver);
  }

  /** 지금 존재하는 바구니 (회수함 안·바닥·손 위 모두). */
  get allCrates(): readonly RawMaterialCrate[] {
    return this.crates.filter((c) => !c.isDisposed);
  }

  get allPartItems(): readonly CarryablePartItem[] {
    return [...this.partItems.values()];
  }

  /** 종류별 바구니 수량 합. */
  crateUnits(type: RawMaterialType): number {
    return this.allCrates.filter((c) => c.material === type).reduce((s, c) => s + c.units, 0);
  }

  /** 회수함 칸에 들어 있는 물체 수 (검증용). */
  get occupiedSlots(): number {
    this.releaseMovedSlots();
    return this.slots.filter((s) => s.item).length;
  }

  /**
   * 재고와 실물을 맞춘다: 모자란 만큼 바구니·파츠를 스폰하고 (넘치면 회수함 바구니부터 덜어 낸다).
   * kind는 이벤트 표시용 (정상/긴급 귀환, 시작 시 동기화는 'normal').
   */
  reconcile(kind: 'normal' | 'emergency'): { crates: Array<{ material: RawMaterialType; units: number }>; parts: ExosuitPartId[] } {
    this.releaseMovedSlots();
    const spawnedCrates: Array<{ material: RawMaterialType; units: number }> = [];
    const capacity = this.o.ctx.config.items.crateCapacityUnits;
    for (const type of BULK_RAW_MATERIALS) {
      const delta = this.o.inventory.binAmount(type) - this.crateUnits(type);
      if (delta > 0) {
        for (const units of splitIntoCrates(delta, capacity)) {
          const crate = new RawMaterialCrate(this.o.propContext, type, units);
          this.crates.push(crate);
          this.o.registry.registerCarryable(crate);
          this.spawnIntoSlot(crate);
          spawnedCrates.push({ material: type, units });
        }
      } else if (delta < 0) {
        this.removeUnits(type, -delta);
      }
    }
    const spawnedParts: ExosuitPartId[] = [];
    for (const partId of ALL_EXOSUIT_PARTS) {
      if (this.partItems.has(partId)) {
        this.partItems.get(partId)!.refreshLook();
        continue;
      }
      if (this.o.parts.stateOf(partId) !== PartLifecycleState.InBunkerRecoveryBin) continue;
      const name = this.o.partsConfig.parts.find((p) => p.partId === partId)?.displayName ?? partId;
      const item = new CarryablePartItem(this.o.propContext, partId, name, this.o.parts);
      this.partItems.set(partId, item);
      this.o.registry.registerCarryable(item);
      this.spawnIntoSlot(item);
      spawnedParts.push(partId);
    }
    if (spawnedCrates.length || spawnedParts.length) {
      this.o.bus.publish('RecoveryBinSpawned', { kind, crates: spawnedCrates, parts: spawnedParts });
      const summary = [
        ...spawnedCrates.reduce((acc, c) => acc.set(c.material, (acc.get(c.material) ?? 0) + c.units), new Map<RawMaterialType, number>()),
      ].map(([t, n]) => `${MATERIAL_DISPLAY_NAMES[t]} ${n}`);
      if (spawnedParts.length) summary.push(`석화 파츠 ${spawnedParts.length}`);
      this.o.bus.publish('BunkerNotice', { text: `회수함 도착 — ${summary.join(' · ')}`, tone: 'info' });
    }
    return { crates: spawnedCrates, parts: spawnedParts };
  }

  /**
   * Step 6: 바구니를 가공 설비 호퍼에 쏟는다 → 회수함 재고에서 그 수량을 빼고 상호작용 등록을 푼다.
   * 바구니 메시는 투입 연출(0.45초)에 쓰이고 호퍼가 끝에 dispose한다. 불변식(바구니 합 == 재고)은 그대로 유지된다.
   */
  releaseCrateForProcessing(crate: RawMaterialCrate): number {
    if (crate.isDisposed || crate.units <= 0) return 0;
    const units = crate.units;
    const taken = this.o.inventory.takeFromBin(crate.material, units);
    if (taken > 0) crate.consume(taken);
    this.o.registry.unregister(crate.colliderHandle);
    return taken;
  }

  /** 매 렌더 프레임: 바닥에 있는 물체 시각 동기화. */
  syncVisuals(): void {
    for (const c of this.crates) c.syncVisual();
    for (const p of this.partItems.values()) p.syncVisual();
  }

  private spawnIntoSlot(item: CarryProp): void {
    const slot = this.freeSlot(0) ?? this.freeSlot(1);
    const drop = this.o.ctx.config.items.spawnDropHeightMeters;
    if (slot) {
      slot.item = item;
      item.onPlaced(this.toWorld(slot.local, drop), 0, 'dynamic');
      return;
    }
    // 대기열: 회수함 옆 바닥 격자
    const b = this.o.ctx.config.layout.recoveryBin;
    const i = this.overflowCursor++;
    const col = i % b.overflowColumns;
    const row = Math.floor(i / b.overflowColumns);
    const local = new THREE.Vector3(b.overflowStart[0] + col * b.overflowStepMeters, b.overflowStart[1], b.overflowStart[2] + row * b.overflowStepMeters);
    item.onPlaced(this.toWorld(local, drop), 0, 'dynamic');
  }

  private freeSlot(layer: number): Slot | null {
    this.releaseMovedSlots();
    const perLayer = this.o.ctx.config.layout.recoveryBin.slotColumns * this.o.ctx.config.layout.recoveryBin.slotRows;
    const start = layer * perLayer;
    for (let i = start; i < Math.min(this.slots.length, start + perLayer); i++) {
      if (!this.slots[i].item) {
        // 2층 칸은 바로 아래 1층 칸이 차 있을 때만 쓴다
        if (layer > 0 && !this.slots[i - perLayer].item) continue;
        return this.slots[i];
      }
    }
    return null;
  }

  /** 칸에서 집혀 나갔거나 멀리 굴러간 물체는 칸을 비운다. */
  private releaseMovedSlots(): void {
    const center = new THREE.Vector3();
    const b = this.o.ctx.config.layout.recoveryBin;
    for (const slot of this.slots) {
      const item = slot.item;
      if (!item) continue;
      if (item.isDisposed || item.isCarried || item.pickupLocked) {
        slot.item = null;
        continue;
      }
      item.worldCenter(center);
      const local = center.sub(this.origin);
      if (Math.abs(local.x - this.binPos.x) > b.sizeMeters[0] / 2 || Math.abs(local.z - this.binPos.z) > b.sizeMeters[2] / 2) slot.item = null;
    }
  }

  private removeUnits(type: RawMaterialType, units: number): void {
    let left = units;
    // 손에 들린 바구니는 마지막에 덜어 낸다
    const ordered = this.allCrates.filter((c) => c.material === type).sort((a, b) => Number(a.isCarried) - Number(b.isCarried));
    for (const crate of ordered) {
      if (left <= 0) break;
      const take = Math.min(left, crate.units);
      left -= take;
      if (crate.consume(take)) {
        this.o.registry.unregister(crate.colliderHandle);
        crate.dispose();
      }
    }
  }

  private toWorld(local: THREE.Vector3, lift: number): { x: number; y: number; z: number } {
    return { x: local.x + this.origin.x, y: local.y + this.origin.y + lift, z: local.z + this.origin.z };
  }

  /** 바닥판 윗면 높이 (로컬). */
  get floorTopY(): number {
    return this.floorTop;
  }
}
