/**
 * 배출 트레이 (OutputTray): 완성 재화가 실물 메시로 떨어져 쌓이는 경사진 철제 받침.
 * - ReadyOutputCount에 비례해 최대 maxTrayVisibleItems개까지 격자(가로 × 세로 × 층)로 쌓는다.
 *   새 완성품은 배출구(gate)에서 itemEjectIntervalSec 간격으로 한 개씩 나와 중력 포물선으로 떨어지고 '툭' 작게 튄다.
 * - 초과분은 트레이 위 홀로그램 카운터에 ×N (+초과) 로 표기한다 (팝업 아님).
 * - 회수: 남은 메시가 magnetDurationSec 동안 회수자(사람 손) 쪽으로 빨려 들어가며 작아지고 사라진다.
 */
import * as THREE from 'three';
import type { ProcessingStationsConfig } from '../../Data/Configs/ProcessingStationsConfig.ts';
import type { ProcessedCurrencyType } from '../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { CURRENCY_DISPLAY_NAMES, PRODUCT_SIZE, createProductMesh } from './ProcessedProducts.ts';
import type { ProductMesh } from './ProcessedProducts.ts';
import { DiegeticReadout } from './StationKit.ts';
import type { StationFrame } from './StationKit.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
/** 착지 튐 높이 (m). */
const BOUNCE_METERS = 0.028;

export interface TrayLayout {
  /** 트레이 바닥 윗면 중앙 (설비 로컬). */
  readonly center: readonly [number, number, number];
  /** 바닥 크기 [폭 x, 깊이 z]. */
  readonly size: readonly [number, number];
  /** 완성품이 나오는 배출구 (설비 로컬). */
  readonly gate: readonly [number, number, number];
}

interface TrayItem {
  readonly product: ProductMesh;
  readonly slot: number;
  phase: 'waiting' | 'falling' | 'resting' | 'magnet';
  t: number;
  delay: number;
  heatAge: number;
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  readonly spin: number;
}

export class OutputTray {
  readonly root = new THREE.Group();
  readonly hologram: DiegeticReadout;
  private readonly frame: StationFrame;
  private readonly layout: TrayLayout;
  private readonly currency: ProcessedCurrencyType;
  private readonly maxVisible: number;
  private readonly cfg: ProcessingStationsConfig['tray'];
  private readonly coolSec: number;
  private readonly items: TrayItem[] = [];
  private readonly leaving: TrayItem[] = [];
  private readonly slotPositions: THREE.Vector3[] = [];
  private readonly magnetTarget = new THREE.Vector3();
  private readyCount = 0;
  private landed = 0;
  private readonly onLand: () => void;

  constructor(o: { frame: StationFrame; layout: TrayLayout; currency: ProcessedCurrencyType; maxVisible: number; cfg: ProcessingStationsConfig['tray']; coolSec: number; onLand?: () => void }) {
    this.frame = o.frame;
    this.layout = o.layout;
    this.currency = o.currency;
    this.maxVisible = o.maxVisible;
    this.cfg = o.cfg;
    this.coolSec = o.coolSec;
    this.onLand = o.onLand ?? (() => undefined);
    this.root.name = `OutputTray_${o.currency}`;
    o.frame.group.add(this.root);
    this.computeSlots();
    const [cx, cy, cz] = o.layout.center;
    this.hologram = new DiegeticReadout(o.frame.visuals, 0.62, 0.2, { background: null, hologram: true });
    if (this.hologram.mesh) {
      this.hologram.mesh.position.set(cx, cy + this.stackTopY() + 0.32, cz);
      o.frame.group.add(this.hologram.mesh);
    }
    this.refreshHologram();
  }

  /** 지금 트레이 위(떨어지는 중 포함)에 보이는 메시 수. */
  get visibleItemCount(): number {
    return this.items.length;
  }

  /** 바닥에 내려앉은 메시 수. */
  get restingItemCount(): number {
    return this.items.filter((i) => i.phase === 'resting').length;
  }

  get hologramText(): string {
    return this.hologram.text;
  }

  /** 트레이 중심의 월드 위치 (근접 회수 반경 기준). */
  centerWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.frame.toWorld(this.layout.center, out);
  }

  /** 완성품 수가 바뀌었다: 보이는 메시를 min(ready, max)개로 맞춘다 (새것은 배출구에서 차례로 떨어진다). */
  setReadyCount(ready: number): void {
    this.readyCount = ready;
    const want = Math.min(ready, this.maxVisible);
    let delay = 0;
    while (this.items.length < want) {
      const slot = this.items.length;
      const product = createProductMesh(this.currency);
      const from = new THREE.Vector3(...this.layout.gate);
      product.object.position.copy(from);
      product.object.visible = false;
      this.root.add(product.object);
      this.items.push({ product, slot, phase: 'waiting', t: 0, delay, heatAge: 0, from, to: this.slotPositions[slot].clone(), spin: (slot % 2 ? 1 : -1) * (0.6 + (slot % 3) * 0.25) });
      delay += this.cfg.itemEjectIntervalSec;
    }
    this.refreshHologram();
  }

  /** 자석 흡입 회수 연출. targetWorld = 회수자 손 위치 (없으면 트레이 위쪽). */
  collectAll(targetWorld: THREE.Vector3 | null): number {
    const n = this.items.length;
    if (targetWorld) {
      this.frame.group.updateWorldMatrix(true, false);
      this.magnetTarget.copy(targetWorld);
      this.frame.group.worldToLocal(this.magnetTarget);
    } else {
      const [cx, cy, cz] = this.layout.center;
      this.magnetTarget.set(cx, cy + 1.2, cz);
    }
    for (const item of this.items.splice(0)) {
      item.phase = 'magnet';
      item.t = 0;
      item.product.object.visible = true;
      item.from.copy(item.product.object.position);
      this.leaving.push(item);
    }
    this.readyCount = 0;
    this.refreshHologram();
    return n;
  }

  update(dt: number): void {
    for (const item of this.items) {
      const obj = item.product.object;
      if (item.phase === 'waiting') {
        item.delay -= dt;
        if (item.delay > 0) continue;
        item.phase = 'falling';
        item.t = 0;
        obj.visible = true;
      }
      if (item.phase === 'falling') {
        item.t += dt / this.cfg.itemDropDurationSec;
        const u = Math.min(1, item.t);
        // 배출구에서 미끄러져 나와 중력으로 떨어지는 포물선 (수평은 감속, 수직은 가속)
        const ux = 1 - (1 - u) * (1 - u);
        obj.position.set(item.from.x + (item.to.x - item.from.x) * ux, item.from.y + (item.to.y - item.from.y) * u * u, item.from.z + (item.to.z - item.from.z) * ux);
        obj.rotation.set(0, item.spin * (1 - u), (1 - u) * 0.6 * Math.sign(item.spin));
        if (u >= 1) {
          item.phase = 'resting';
          item.t = 0;
          this.landed++;
          this.onLand();
        }
      } else if (item.phase === 'resting') {
        // 착지 직후 '툭' 하고 작게 튀었다 가라앉는다
        item.t += dt;
        const bounceSec = 0.16;
        const b = item.t < bounceSec ? Math.sin((item.t / bounceSec) * Math.PI) * (1 - item.t / bounceSec) * BOUNCE_METERS : 0;
        obj.position.set(item.to.x, item.to.y + b, item.to.z);
        obj.rotation.set(0, 0, 0);
      }
      // 배출된 순간부터 붉은 열기가 식어 금속 광택으로 (용광로 주괴)
      if (this.coolSec > 0) {
        item.heatAge += dt;
        item.product.setHeat(1 - item.heatAge / this.coolSec);
      }
    }
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const item = this.leaving[i];
      item.t += dt / this.cfg.magnetDurationSec;
      const u = Math.min(1, item.t);
      const e = u * u * u;
      const obj = item.product.object;
      obj.position.lerpVectors(item.from, this.magnetTarget, e);
      obj.position.y += Math.sin(u * Math.PI) * 0.18;
      obj.scale.setScalar(1 - 0.85 * e);
      obj.rotation.y += dt * 9;
      if (u >= 1) {
        obj.removeFromParent();
        this.leaving.splice(i, 1);
      }
    }
  }

  /** 지금까지 바닥에 내려앉은 횟수 (착지 '툭' 검증용). */
  get landedCount(): number {
    return this.landed;
  }

  private refreshHologram(): void {
    const n = this.readyCount;
    const over = Math.max(0, n - this.maxVisible);
    const name = CURRENCY_DISPLAY_NAMES[this.currency];
    this.hologram.set(
      n > 0
        ? [
            { text: `×${n}${over > 0 ? `  (+${over})` : ''}`, color: CYAN, size: 0.5 },
            { text: name, color: '#BFF8FF', size: 0.24 },
          ]
        : [{ text: `${name} 대기`, color: 'rgba(0,229,255,0.35)', size: 0.26 }],
    );
  }

  private stackTopY(): number {
    const h = PRODUCT_SIZE[this.currency][1];
    const perLayer = this.perLayer();
    return Math.ceil(this.maxVisible / perLayer) * h;
  }

  private perLayer(): number {
    const [w, , d] = PRODUCT_SIZE[this.currency];
    const cols = Math.max(1, Math.floor(this.layout.size[0] / (w * 1.12)));
    const rows = Math.max(1, Math.floor(this.layout.size[1] / (d * 1.25)));
    return cols * rows;
  }

  private computeSlots(): void {
    const [w, h, d] = PRODUCT_SIZE[this.currency];
    const [cx, cy, cz] = this.layout.center;
    const cols = Math.max(1, Math.floor(this.layout.size[0] / (w * 1.12)));
    const rows = Math.max(1, Math.floor(this.layout.size[1] / (d * 1.25)));
    const per = cols * rows;
    for (let i = 0; i < this.maxVisible; i++) {
      const layer = Math.floor(i / per);
      const k = i % per;
      const c = k % cols;
      const r = Math.floor(k / cols);
      // 위층은 반 칸 엇갈려 벽돌처럼 쌓는다
      const stagger = layer % 2 ? 0.5 : 0;
      const x = cx - (cols * w * 1.12) / 2 + w * 1.12 * (Math.min(c + stagger, cols - 0.5) + 0.5) - (stagger ? (w * 1.12) / 2 : 0);
      const z = cz - (rows * d * 1.25) / 2 + d * 1.25 * (r + 0.5);
      this.slotPositions.push(new THREE.Vector3(x, cy + h / 2 + layer * h, z));
    }
  }
}
