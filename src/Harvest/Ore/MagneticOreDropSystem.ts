import * as THREE from 'three';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { Signal } from '../../Core/Events/Signal.ts';
import { stepMagnetPull } from '../../Core/Formulas/HarvestFormulas.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { ChiselHarvestConfig } from '../../Data/Configs/ChiselHarvestConfig.ts';
import { RawMaterialType } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { CargoHold } from '../../Data/Models/CargoHold.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const GRAVITY = -9.81;
const ORE_CORE_HEX = '#FF8A00';

export interface OreSpawnRequest {
  readonly type: RawMaterialType;
  readonly unitWeight: number;
  /** PetrifiedPart일 때 파츠 ID (용량을 차지하지 않는 별도 칸). */
  readonly partId?: ExosuitPartId;
}

export interface OreAudioSink {
  playOreCollect(comboIndex: number): void;
  playCargoFullBuzz(): void;
}

export interface OreDropOptions {
  readonly bus: GameEventBus;
  readonly cargo: CargoHold;
  readonly config: ChiselHarvestConfig['orePickup'];
  /** (x, z)의 지면 높이 (원석이 튕길 바닥). */
  readonly groundHeightAt: (x: number, z: number) => number;
  /** 드론 몸체 중심 (월드). 흡입구 = 이 점 − 위 × intakeOffset. */
  readonly droneCenter: (out: THREE.Vector3) => THREE.Vector3;
  readonly audio?: OreAudioSink | null;
  readonly rng?: RandomSource;
}

export type OreState = 'pop' | 'magnet' | 'stranded';

export interface OreCollectedEvent {
  readonly type: RawMaterialType;
  readonly unitWeight: number;
  readonly partId: ExosuitPartId | null;
  readonly comboIndex: number;
  readonly flightTimeSec: number;
}

interface OreItem {
  readonly group: THREE.Group;
  readonly shell: THREE.Mesh;
  readonly core: THREE.Mesh;
  readonly shellMaterial: THREE.MeshStandardMaterial;
  readonly coreMaterial: THREE.MeshBasicMaterial;
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  active: boolean;
  state: OreState;
  age: number;
  type: RawMaterialType;
  weight: number;
  partId: ExosuitPartId | null;
  recheck: number;
  hopTimer: number;
  spin: number;
  spawnOrder: number;
}

/**
 * 팝콘 원석 드롭 + 자석 흡입 수거.
 * 0 ~ 0.28s: 위로 분수처럼 튀어 오름 → 0.28s 뒤 적재 여유가 있으면 드론 하단 흡입구로 곡선 가속 흡입,
 * 0.28m 안에 들어오면 적재함에 넣고(CargoUpdated는 CargoHold가 발행) 콤보 피치 수거음.
 * 여유가 없으면 지면에 남아 제자리에서 통통 튀며 #FF4D1A로 맥동하고 CargoFull을 발행한다.
 */
export class MagneticOreDropSystem {
  readonly root = new THREE.Group();
  readonly onCollected = new Signal<OreCollectedEvent>('OreCollected');

  private readonly o: OreDropOptions;
  private readonly cfg: ChiselHarvestConfig['orePickup'];
  private readonly rng: RandomSource;
  private readonly items: OreItem[] = [];
  private readonly intake = new THREE.Vector3();
  private readonly geometries: Record<string, THREE.BufferGeometry>;
  private reserved = 0;
  private combo = -1;
  private lastCollectAt = -Infinity;
  private lastAlertAt = -Infinity;
  private clock = 0;
  private spawnCounter = 0;
  private alerts = 0;

  constructor(options: OreDropOptions) {
    this.o = options;
    this.cfg = options.config;
    this.rng = options.rng ?? Math.random;
    this.root.name = 'MagneticOreDrops';
    this.geometries = {
      [RawMaterialType.VolcanicSlag]: new THREE.DodecahedronGeometry(0.05, 0),
      [RawMaterialType.CharredScrap]: new THREE.BoxGeometry(0.085, 0.02, 0.06),
      [RawMaterialType.RawObsidian]: new THREE.OctahedronGeometry(0.06, 0),
      [RawMaterialType.MagmaCrystal]: new THREE.OctahedronGeometry(0.05, 0),
      [RawMaterialType.SulfurDust]: new THREE.IcosahedronGeometry(0.045, 0),
      [RawMaterialType.PetrifiedPart]: new THREE.BoxGeometry(0.11, 0.07, 0.11),
    };
    const coreGeometry = new THREE.IcosahedronGeometry(0.03, 0);
    for (let i = 0; i < this.cfg.orePoolSize; i++) {
      const shellMaterial = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2, flatShading: true });
      const coreMaterial = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const shell = new THREE.Mesh(this.geometries[RawMaterialType.VolcanicSlag], shellMaterial);
      const core = new THREE.Mesh(coreGeometry, coreMaterial);
      const group = new THREE.Group();
      group.add(shell, core);
      group.visible = false;
      this.root.add(group);
      this.items.push({
        group, shell, core, shellMaterial, coreMaterial,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        active: false, state: 'pop', age: 0, type: RawMaterialType.VolcanicSlag, weight: 1, partId: null,
        recheck: 0, hopTimer: 0, spin: 0, spawnOrder: 0,
      });
    }
  }

  // ───────────── 조회 ─────────────

  get activeCount(): number {
    return this.items.filter((i) => i.active).length;
  }

  countInState(state: OreState): number {
    return this.items.filter((i) => i.active && i.state === state).length;
  }

  /** 지면에 남은(흡입 못 한) 원석 무게 합. */
  get strandedWeight(): number {
    return this.items.reduce((w, i) => w + (i.active && i.state === 'stranded' ? i.weight : 0), 0);
  }

  get reservedWeight(): number {
    return this.reserved;
  }

  get cargoFullAlertCount(): number {
    return this.alerts;
  }

  /** 활성 원석 높이·상태 (검증용). */
  snapshot(): Array<{ state: OreState; y: number; age: number; type: RawMaterialType }> {
    return this.items.filter((i) => i.active).map((i) => ({ state: i.state, y: i.pos.y, age: i.age, type: i.type }));
  }

  // ───────────── 스폰 ─────────────

  /** 파쇄 지점에서 원석을 분수처럼 튀긴다. */
  spawnBurst(origin: THREE.Vector3Like, requests: readonly OreSpawnRequest[]): void {
    const c = this.cfg;
    for (const req of requests) {
      const item = this.acquire();
      const a = this.rng() * Math.PI * 2;
      // 흡입 시작(popUpDelay) 즈음 수평으로 popUpSpreadRadius만큼 퍼지는 속도
      const spread = (c.popUpSpreadRadius / c.popUpDelaySec) * (0.35 + this.rng() * 0.65);
      item.pos.set(origin.x, origin.y, origin.z);
      item.vel.set(Math.cos(a) * spread, c.popUpVelocityYMin + this.rng() * (c.popUpVelocityYMax - c.popUpVelocityYMin), Math.sin(a) * spread);
      item.state = 'pop';
      item.age = 0;
      item.type = req.type;
      item.weight = req.unitWeight;
      item.partId = req.partId ?? null;
      item.recheck = 0;
      item.hopTimer = 0;
      item.spin = (this.rng() * 2 - 1) * 12;
      item.active = true;
      item.spawnOrder = ++this.spawnCounter;
      this.dress(item);
      item.group.visible = true;
      item.group.position.copy(item.pos);
    }
  }

  // ───────────── 갱신 ─────────────

  update(dt: number, timeSec?: number): void {
    this.clock = timeSec ?? this.clock + dt;
    this.o.droneCenter(this.intake);
    this.intake.y -= this.cfg.intakeOffsetMeters;
    for (const item of this.items) {
      if (!item.active) continue;
      item.age += dt;
      switch (item.state) {
        case 'pop':
          this.ballistic(item, dt, 0.42);
          if (item.age >= this.cfg.popUpDelaySec) this.decide(item);
          break;
        case 'stranded':
          this.updateStranded(item, dt);
          break;
        case 'magnet': {
          const dist = stepMagnetPull(item.pos, item.vel, this.intake, {
            magnetAccel: this.cfg.magnetAccel,
            magnetMaxSpeed: this.cfg.magnetMaxSpeed,
            lateralDampingLambda: this.cfg.magnetLateralDampingLambda,
          }, dt);
          if (dist <= this.cfg.collectDistanceMeters) this.collect(item);
          break;
        }
      }
      if (!item.active) continue;
      item.group.position.copy(item.pos);
      item.shell.rotation.x += item.spin * dt;
      item.shell.rotation.y += item.spin * 0.7 * dt;
      // 흡입 중엔 드론에 가까울수록 작아진다 (빨려 들어가는 느낌)
      if (item.state === 'magnet') {
        const d = item.pos.distanceTo(this.intake);
        item.group.scale.setScalar(THREE.MathUtils.clamp(d / 0.8, 0.45, 1));
      } else {
        item.group.scale.setScalar(1);
      }
    }
  }

  clear(): void {
    for (const item of this.items) this.release(item);
    this.reserved = 0;
  }

  // ───────────── 내부 ─────────────

  private decide(item: OreItem): void {
    if (item.partId !== null || this.o.cargo.canFit(this.reserved + item.weight)) {
      if (item.partId === null) this.reserved += item.weight;
      item.state = 'magnet';
      item.coreMaterial.opacity = 1;
      return;
    }
    item.state = 'stranded';
    item.recheck = this.cfg.strandedRecheckSec;
    this.alertCargoFull();
  }

  private updateStranded(item: OreItem, dt: number): void {
    this.ballistic(item, dt, 0.35);
    // 바닥에 닿아 있으면 제자리에서 통통 튄다
    const ground = this.o.groundHeightAt(item.pos.x, item.pos.z) + 0.03;
    item.hopTimer -= dt;
    if (item.pos.y <= ground + 0.002 && item.hopTimer <= 0) {
      item.vel.set(0, 1.1 + this.rng() * 0.4, 0);
      item.hopTimer = 0.55 + this.rng() * 0.3;
    }
    // #FF4D1A 경고 맥동
    const pulse = 0.5 + 0.5 * Math.sin(this.clock * Math.PI * 2 * 2.2 + item.spawnOrder);
    item.coreMaterial.color.set(VolcanicPaletteTokens.HeatDangerOrange.hex.min);
    item.coreMaterial.opacity = 0.35 + 0.65 * pulse;
    item.core.scale.setScalar(1 + pulse * 0.6);
    item.shellMaterial.emissive.set(VolcanicPaletteTokens.HeatDangerOrange.hex.min);
    item.shellMaterial.emissiveIntensity = 0.15 + 0.6 * pulse;
    // 자리가 나면 다시 흡입
    item.recheck -= dt;
    if (item.recheck <= 0) {
      item.recheck = this.cfg.strandedRecheckSec;
      if (this.o.cargo.canFit(this.reserved + item.weight)) {
        this.reserved += item.weight;
        item.state = 'magnet';
        item.vel.y = Math.max(item.vel.y, 1.5);
        this.dress(item);
      }
    }
  }

  private ballistic(item: OreItem, dt: number, restitution: number): void {
    item.vel.y += GRAVITY * dt;
    item.pos.addScaledVector(item.vel, dt);
    const ground = this.o.groundHeightAt(item.pos.x, item.pos.z) + 0.03;
    if (item.pos.y < ground) {
      item.pos.y = ground;
      if (item.vel.y < 0) item.vel.y = -item.vel.y * restitution;
      item.vel.x *= 0.55;
      item.vel.z *= 0.55;
      if (Math.abs(item.vel.y) < 0.25) item.vel.y = 0;
    }
  }

  private collect(item: OreItem): void {
    const cargo = this.o.cargo;
    if (item.partId !== null) {
      cargo.tryAddPart(item.partId);
    } else {
      this.reserved = Math.max(0, this.reserved - item.weight);
      cargo.tryAddRaw(item.type, 1, item.weight);
    }
    this.combo = this.clock - this.lastCollectAt <= this.cfg.comboWindowSec ? this.combo + 1 : 0;
    this.lastCollectAt = this.clock;
    this.o.audio?.playOreCollect(this.combo);
    this.onCollected.emit({ type: item.type, unitWeight: item.weight, partId: item.partId, comboIndex: this.combo, flightTimeSec: item.age });
    this.release(item);
  }

  private alertCargoFull(): void {
    if (this.clock - this.lastAlertAt < this.cfg.cargoFullAlertCooldownSec) return;
    this.lastAlertAt = this.clock;
    this.alerts++;
    const cargo = this.o.cargo;
    this.o.bus.publish('CargoFull', { currentLoad: cargo.currentLoad, maxCapacity: cargo.maxCapacity, strandedWeight: this.strandedWeight });
    this.o.audio?.playCargoFullBuzz();
  }

  private acquire(): OreItem {
    const free = this.items.find((i) => !i.active);
    if (free) return free;
    // 풀이 모자라면 가장 오래된 지면 원석(없으면 가장 오래된 것)을 재사용
    const pool = this.items.filter((i) => i.state === 'stranded');
    const victim = (pool.length ? pool : this.items).reduce((a, b) => (a.spawnOrder < b.spawnOrder ? a : b));
    this.release(victim);
    return victim;
  }

  private release(item: OreItem): void {
    if (item.active && item.state === 'magnet' && item.partId === null) this.reserved = Math.max(0, this.reserved - item.weight);
    item.active = false;
    item.group.visible = false;
  }

  /** 원자재 종류별 모양·색. 광석 결정 #FF8A00 코어, 석화 파츠 #00E5FF 코어. */
  private dress(item: OreItem): void {
    item.shell.geometry = this.geometries[item.type];
    const isPart = item.type === RawMaterialType.PetrifiedPart;
    const shell = item.shellMaterial;
    switch (item.type) {
      case RawMaterialType.CharredScrap:
        shell.color.set('#3B3631');
        shell.metalness = 0.7;
        shell.roughness = 0.5;
        break;
      case RawMaterialType.RawObsidian:
        shell.color.set('#1E2025');
        shell.metalness = 0.2;
        shell.roughness = 0.2;
        break;
      case RawMaterialType.PetrifiedPart:
        shell.color.set('#7C8088');
        shell.metalness = 0.5;
        shell.roughness = 0.6;
        break;
      default:
        shell.color.set('#5C5852');
        shell.metalness = 0.1;
        shell.roughness = 0.85;
    }
    const coreHex = isPart ? VolcanicPaletteTokens.RestorationCyan.hex.min : ORE_CORE_HEX;
    shell.emissive.set(coreHex);
    shell.emissiveIntensity = 0.12;
    item.coreMaterial.color.set(coreHex);
    item.coreMaterial.opacity = 1;
    item.core.scale.setScalar(isPart ? 1.4 : 1);
  }
}
