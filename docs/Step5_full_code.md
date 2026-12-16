# Step 5 생성·수정 파일 전체 코드 (커밋 0c7d392 + cbbe840)

개방형 수직 격납고 벙커 화이트박스 · 인간 1.8m 1인칭 조작 · 드론 원격 관제 콘솔 링크 전환.

| 구분 | 파일 | 줄 수 |
|---|---|---|
| 신규 | `src/Audio/BunkerHangarAudio.ts` | 112 |
| 신규 | `src/Bunker/BunkerHangar.ts` | 163 |
| 신규 | `src/Bunker/Carry/CarryItems.ts` | 206 |
| 신규 | `src/Bunker/Carry/CarryProp.ts` | 162 |
| 신규 | `src/Bunker/Carry/CarrySlotController.ts` | 243 |
| 신규 | `src/Bunker/Console/ConsoleLinkTransitionController.ts` | 218 |
| 신규 | `src/Bunker/Console/DroneControlConsole.ts` | 249 |
| 신규 | `src/Bunker/Hangar/HangarDocks.ts` | 292 |
| 신규 | `src/Bunker/Hangar/HangarKit.ts` | 252 |
| 신규 | `src/Bunker/Hangar/HangarStructure.ts` | 406 |
| 신규 | `src/Bunker/Hangar/HangarWorkshops.ts` | 266 |
| 신규 | `src/Bunker/Interaction/BunkerHud.ts` | 99 |
| 신규 | `src/Bunker/Interaction/BunkerInteractionController.ts` | 172 |
| 신규 | `src/Bunker/Interaction/InteractionRegistry.ts` | 36 |
| 신규 | `src/Bunker/Recovery/BunkerRecoveryBin.ts` | 295 |
| 신규 | `src/Bunker/ViewLayers.ts` | 26 |
| 신규 | `src/Core/Contracts/ICarryableItem.ts` | 40 |
| 신규 | `src/Data/Configs/BunkerHangarConfig.ts` | 425 |
| 신규 | `src/Data/Configs/bunker_hangar.config.json` | 110 |
| 신규 | `src/Debug/Step5BunkerHarness.ts` | 235 |
| 신규 | `src/Debug/Step5BunkerVerifier.ts` | 695 |
| 신규 | `src/Rigs/Human/HumanBunkerRig.ts` | 371 |
| 수정 | `src/Bunker/README.md` | 20 |
| 수정 | `src/Core/Contracts/index.ts` | 10 |
| 수정 | `src/Core/Events/GameEvents.ts` | 186 |
| 수정 | `src/Core/Physics/CollisionGroups.ts` | 65 |
| 수정 | `src/Data/Configs/ExteriorZonesConfig.ts` | 234 |
| 수정 | `src/Data/Configs/exterior_zones.config.json` | 95 |
| 수정 | `src/Data/Configs/index.ts` | 9 |
| 수정 | `src/Debug/Step2DebugHarness.ts` | 312 |
| 수정 | `src/Debug/Step4ExteriorVerifier.ts` | 628 |
| 수정 | `src/Debug/runVerifiers.ts` | 17 |
| 수정 | `src/Rigs/Drone/Fpv/FpvEffectState.ts` | 117 |
| 수정 | `src/Rigs/Drone/Fpv/FpvPostProcess.ts` | 216 |
| 수정 | `src/Rigs/Shared/DesktopInput.ts` | 103 |
| 수정 | `src/World/ExteriorExpedition.ts` | 164 |
| 수정 | `src/World/Return/SortieReturnController.ts` | 360 |
| 수정 | `src/World/Terrain/ExteriorLayout.ts` | 363 |
| 수정 | `src/World/Terrain/ExteriorVolcanicWorldBuilder.ts` | 533 |
| 수정 | `src/main.ts` | 487 |

합계 40개 파일 · 8992줄

## 신규 — `src/Audio/BunkerHangarAudio.ts` (112줄)

```ts
import type { HangarAudioConfig } from '../Data/Configs/BunkerHangarConfig.ts';

/**
 * Step 5 벙커 격납고 절차적 효과음 (외부 에셋 없음). 출력은 AudioBandRouter 입구로 들어가므로
 * 인간 1인칭(HumanBunker)도 1단계 대역 규칙(140Hz 하이패스)을 그대로 따른다 → 발소리도 둔탁한 저음 대신 '챙' 하는 철판음.
 *  - playBunkerFootstep: 철판 격자 위 발소리 (짧은 금속 핑 + 고역 잡음 스침), 달리면 더 크고 밝게
 *  - playPickup / playPutDown: 철제 바구니·석화 덩어리를 드는 마찰음 / 내려놓는 '쿵' 금속 임팩트
 *  - playConsoleZoom: 콘솔 접속 상승 톤 (CRT 고주파 휘슬)
 *  - playSyncStatic: 링크 동기화 지직거림 (0.35초 잡음 + 수평 동기 버즈)
 *  - playHatch: 해치·셔터 유압 개폐 (공기 배출 + 기계 덜컹)
 *  - playDeny: 거절 2음 버저
 */
export class BunkerHangarAudio {
  private readonly ctx: BaseAudioContext;
  private readonly out: GainNode;
  private readonly gains: HangarAudioConfig;
  private readonly noise: AudioBuffer;
  private readonly rng: () => number;

  constructor(ctx: BaseAudioContext, destination: AudioNode, gains: HangarAudioConfig, rng: () => number = Math.random) {
    this.ctx = ctx;
    this.gains = gains;
    this.rng = rng;
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(destination);
    const length = Math.floor(ctx.sampleRate * 0.6);
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = rng() * 2 - 1;
  }

  playBunkerFootstep(intensity: number, sprinting: boolean, when = this.ctx.currentTime): void {
    const g = this.gains.footstepGain * (0.55 + 0.45 * Math.min(1, intensity)) * (sprinting ? 1.25 : 1);
    const j = 0.92 + this.rng() * 0.16;
    this.tone('triangle', 520 * j, 380 * j, when, 0.002, 0.06, g * 0.6);
    this.tone('sine', 1460 * j, 1300 * j, when, 0.001, 0.04, g * 0.25);
    this.noiseBurst(when, 0.05, 'bandpass', (sprinting ? 3200 : 2600) * j, 1.6, g * 0.55);
  }

  playPickup(heavy: boolean, when = this.ctx.currentTime): void {
    const g = this.gains.pickupGain;
    this.noiseBurst(when, 0.12, 'bandpass', heavy ? 900 : 1400, 1.1, g * 0.6);
    this.tone('triangle', heavy ? 260 : 340, heavy ? 420 : 520, when + 0.02, 0.01, 0.12, g * 0.45);
  }

  playPutDown(heavy: boolean, when = this.ctx.currentTime): void {
    const g = this.gains.pickupGain;
    this.tone('triangle', heavy ? 300 : 420, heavy ? 170 : 240, when, 0.002, 0.14, g * 0.8);
    this.tone('sine', 1800, 1500, when, 0.001, 0.05, g * 0.2);
    this.noiseBurst(when, 0.08, 'bandpass', 1100, 1.2, g * 0.5);
  }

  playConsoleZoom(duration: number, when = this.ctx.currentTime): void {
    const g = this.gains.syncGain;
    this.tone('sine', 900, 3400, when, 0.04, duration, g * 0.35);
    this.tone('square', 15700, 15600, when, 0.02, duration, g * 0.04);
    this.noiseBurst(when, duration, 'highpass', 2400, 0.7, g * 0.18);
  }

  playSyncStatic(duration: number, when = this.ctx.currentTime): void {
    const g = this.gains.syncGain;
    this.noiseBurst(when, duration, 'bandpass', 2000, 0.5, g * 0.9);
    // 수평 동기 버즈 (60Hz 배음 대신 대역 안의 고조파만)
    this.tone('sawtooth', 480, 470, when, 0.005, duration, g * 0.16);
    this.tone('square', 1920, 1880, when, 0.005, duration * 0.6, g * 0.08);
  }

  playHatch(open: boolean, duration: number, when = this.ctx.currentTime): void {
    const g = this.gains.hatchGain;
    this.noiseBurst(when, Math.min(0.35, duration), 'highpass', 3000, 0.8, g * 0.6);
    this.tone('triangle', open ? 220 : 300, open ? 340 : 200, when, 0.02, duration, g * 0.4);
    this.tone('triangle', 760, 640, when + duration, 0.002, 0.09, g * 0.7);
  }

  playDeny(when = this.ctx.currentTime): void {
    const g = this.gains.denyGain;
    this.tone('square', 520, 520, when, 0.005, 0.09, g * 0.35);
    this.tone('square', 390, 390, when + 0.11, 0.005, 0.12, g * 0.35);
  }

  private tone(type: OscillatorType, f0: number, f1: number, when: number, attack: number, duration: number, peak: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, when);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + duration);
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + attack);
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    osc.connect(env).connect(this.out);
    osc.start(when);
    osc.stop(when + duration + 0.02);
  }

  private noiseBurst(when: number, duration: number, type: BiquadFilterType, freq: number, q: number, peak: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = duration > this.noise.duration;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(peak, when + Math.min(0.004, duration * 0.2));
    env.gain.exponentialRampToValueAtTime(1e-4, when + duration);
    src.connect(filter).connect(env).connect(this.out);
    src.start(when, this.rng() * 0.2);
    src.stop(when + duration + 0.02);
  }
}
```

## 신규 — `src/Bunker/BunkerHangar.ts` (163줄)

```ts
/**
 * Step 5 개방형 수직 격납고 벙커 한 벌 조립 (BunkerHangarBuilder).
 * 원점(BunkerOrigin) = hangarDimensions.bunkerOriginOffset (0, 0, +18): 입구 벽 바깥면이 외부 지형 끝(rearBoundaryZ)에 붙고,
 * 외벽 드론 셔터가 외부 출격 해치(0, 0, 0) 바로 뒤에 온다.
 *  1. 입구 벽: 드론 회수 해치·승강 챔버, 물리 회수함, 원격 관제 콘솔, 강화 단말기 프레임, 2층 에어락(잠김), 초대형 방폭문(잠김)
 *  2. 중앙: 엑소슈트 조립 도크 + 비어 있는 7.5m 타이탄 도크, 2층 캣워크·벽면 계단, 천장 갠트리 크레인
 *  3. 우측 공방: 설비 받침대 3 + 구리 배선 + 자석 컨베이어 소켓 3
 *  4. 좌측 공방: 파츠 복원대 베이스 + 작업 스포트라이트
 * 모든 구조물은 절차적 PBR 메시 + Rapier 고정 콜라이더. visuals=false면 물리만 만든다 (Node 검증기).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver } from '../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { evaluateDampingAlpha } from '../Core/Formulas/Damping.ts';
import type { BunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { CarryPropContext } from './Carry/CarryProp.ts';
import { DroneControlConsole } from './Console/DroneControlConsole.ts';
import { buildHangarDocks } from './Hangar/HangarDocks.ts';
import type { HangarDocks } from './Hangar/HangarDocks.ts';
import { createHangarMaterials } from './Hangar/HangarKit.ts';
import type { HangarBuildContext } from './Hangar/HangarKit.ts';
import { buildHangarStructure } from './Hangar/HangarStructure.ts';
import type { HangarStructure } from './Hangar/HangarStructure.ts';
import { buildHangarWorkshops } from './Hangar/HangarWorkshops.ts';
import type { HangarWorkshops } from './Hangar/HangarWorkshops.ts';
import { InteractionRegistry } from './Interaction/InteractionRegistry.ts';
import { BunkerRecoveryBin } from './Recovery/BunkerRecoveryBin.ts';

export interface BunkerHangarOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly config: BunkerHangarConfig;
  readonly parts: PartProgressModel;
  readonly partsConfig: ExosuitPartsConfig;
  readonly inventory: BunkerInventory;
  /** 운반 물체 시각 메시가 붙는 월드 장면 (월드 좌표). */
  readonly propParent: THREE.Object3D;
  readonly console: {
    readonly isHoldingItem: () => boolean;
    readonly canLink: () => boolean;
    readonly onLinkRequested: () => void;
  };
  readonly deny: () => void;
  readonly visuals?: boolean;
}

export interface BunkerHangar {
  readonly root: THREE.Group;
  readonly origin: THREE.Vector3;
  readonly registry: InteractionRegistry;
  readonly structure: HangarStructure;
  readonly docks: HangarDocks;
  readonly workshops: HangarWorkshops;
  readonly bin: BunkerRecoveryBin;
  readonly console: DroneControlConsole;
  readonly colliders: readonly RAPIER.Collider[];
  /** 0 = 외부 조명, 1 = 벙커 실내 조명 (댐핑된 현재값). */
  readonly lightingBlend: number;
  /** 로컬(벙커 원점 기준) → 월드. */
  toWorld(local: readonly [number, number, number], out?: THREE.Vector3): THREE.Vector3;
  /** 월드 점이 격납고 실내(벽 안쪽, 바닥~천장)인가. */
  containsWorldPoint(p: THREE.Vector3Like): boolean;
  /** 매 렌더 프레임. insideBunker = 인간 리그 활성(실내 조명 목표). */
  update(dt: number, timeSec: number, insideBunker: boolean): void;
  /** 메인 장면의 전역 조명 2개와 환경맵 세기(scene.environmentIntensity)를 실내/외부 값으로 섞는다. */
  bindGlobalLights(hemisphere: THREE.HemisphereLight, sun: THREE.DirectionalLight, scene?: THREE.Scene): void;
}

export function buildBunkerHangar(o: BunkerHangarOptions): BunkerHangar {
  const cfg = o.config;
  const visuals = o.visuals ?? true;
  const off = cfg.hangarDimensions.bunkerOriginOffset;
  const origin = new THREE.Vector3(off[0], off[1], off[2]);
  const root = new THREE.Group();
  root.name = 'BunkerHangar';
  root.position.copy(origin);
  const registry = new InteractionRegistry();
  const colliders: RAPIER.Collider[] = [];
  const ctx: HangarBuildContext = {
    rapier: o.rapier,
    world: o.world,
    config: cfg,
    visuals,
    materials: createHangarMaterials(visuals),
    origin,
    root,
    colliders,
    registerInteractable: (collider: RAPIER.Collider, target: IInteractable, receiver?: ICarryReceiver) => registry.registerFixture(collider.handle, target, receiver ?? null),
  };

  const structure = buildHangarStructure(ctx, o.bus);
  const docks = buildHangarDocks(ctx, { bus: o.bus, parts: o.parts, partsConfig: o.partsConfig, audioDeny: o.deny });
  const workshops = buildHangarWorkshops(ctx, { bus: o.bus, parts: o.parts, depositToBin: (type, amount) => o.inventory.depositToBin(type, amount) });
  const propContext: CarryPropContext = { rapier: o.rapier, world: o.world, items: cfg.items, worldParent: o.propParent, visuals };
  const bin = new BunkerRecoveryBin({ ctx, bus: o.bus, inventory: o.inventory, parts: o.parts, partsConfig: o.partsConfig, registry, propContext });
  // 모니터 프리뷰: 외부 해치 착륙 패드 위 드론 눈높이에서 화산 쪽(−z)을 본다
  const consoleUnit = new DroneControlConsole({
    ctx,
    bus: o.bus,
    isHoldingItem: o.console.isHoldingItem,
    canLink: o.console.canLink,
    onLinkRequested: o.console.onLinkRequested,
    onDeny: o.deny,
    previewEye: new THREE.Vector3(0, 1.1, -1.2),
    previewTarget: new THREE.Vector3(0, 0.6, -30),
  });

  const d = cfg.hangarDimensions;
  const halfW = d.widthMeters / 2;
  const halfL = d.lengthMeters / 2;
  let blend = 1;
  let hemi: THREE.HemisphereLight | null = null;
  let sunLight: THREE.DirectionalLight | null = null;
  let envScene: THREE.Scene | null = null;

  return {
    root,
    origin,
    registry,
    structure,
    docks,
    workshops,
    bin,
    console: consoleUnit,
    colliders,
    get lightingBlend() {
      return blend;
    },
    toWorld: (local, out = new THREE.Vector3()) => out.set(local[0] + origin.x, local[1] + origin.y, local[2] + origin.z),
    containsWorldPoint: (p) => {
      const x = p.x - origin.x;
      const y = p.y - origin.y;
      const z = p.z - origin.z;
      return Math.abs(x) <= halfW && Math.abs(z) <= halfL && y >= -0.5 && y <= d.ceilingHeightMeters;
    },
    update: (dt, timeSec, insideBunker) => {
      structure.update(dt, timeSec);
      docks.update(dt, timeSec);
      workshops.update(dt, timeSec);
      consoleUnit.update(dt, timeSec);
      bin.syncVisuals();
      blend += ((insideBunker ? 1 : 0) - blend) * evaluateDampingAlpha(cfg.lighting.lightingBlendLambda, dt);
      const L = cfg.lighting;
      if (hemi) hemi.intensity = L.exteriorHemisphereIntensity + (L.bunkerHemisphereIntensity - L.exteriorHemisphereIntensity) * blend;
      if (sunLight) sunLight.intensity = L.exteriorSunIntensity + (L.bunkerSunIntensity - L.exteriorSunIntensity) * blend;
      if (envScene) envScene.environmentIntensity = L.exteriorEnvironmentIntensity + (L.bunkerEnvironmentIntensity - L.exteriorEnvironmentIntensity) * blend;
      // 실내 작업등은 실내 시점일 때만 켠다 (외부 출격 중에는 렌더 비용 절약)
      for (const light of structure.workLights) light.intensity = L.workLightIntensity * blend;
      if (workshops.benchSpot) workshops.benchSpot.intensity = L.benchSpotIntensity * blend;
    },
    bindGlobalLights: (h, s, sc) => {
      hemi = h;
      sunLight = s;
      envScene = sc ?? null;
    },
  };
}
```

## 신규 — `src/Bunker/Carry/CarryItems.ts` (206줄)

```ts
/**
 * 운반 물체 2종.
 * - RawMaterialCrate: 원자재 종류 + 수량(최대 crateCapacityUnits)을 담은 열린 철제 바구니. 안에 수량에 비례한 원석 메시가 보인다.
 * - CarryablePartItem: 석화된 엑소슈트 파츠 덩어리 (복원 전 = 회색 석화 껍질 + 청록 코어, 복원 후 = 금속 본체).
 *   상태(partState)는 PartProgressModel을 그대로 읽는다 (복사본을 들고 있지 않는다).
 */
import * as THREE from 'three';
import type { CarryPayload } from '../../Core/Contracts/ICarryableItem.ts';
import { PartLifecycleState, RawMaterialType } from '../../Data/Enums/index.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { CarryProp } from './CarryProp.ts';
import type { CarryPropContext } from './CarryProp.ts';

/** 원자재 이름 (다이제틱 라벨). */
export const MATERIAL_DISPLAY_NAMES: Readonly<Record<RawMaterialType, string>> = Object.freeze({
  VolcanicSlag: '화산 슬래그',
  CharredScrap: '탄화 고철',
  RawObsidian: '흑요석',
  MagmaCrystal: '마그마 결정',
  SulfurDust: '유황 분말',
  PetrifiedPart: '석화 파츠',
});

/** 원석 메시 모양·색 (외부 원석 드롭과 같은 시각 언어). */
interface MaterialLook {
  readonly color: string;
  readonly metalness: number;
  readonly roughness: number;
  readonly emissive: string;
  readonly emissiveIntensity: number;
  readonly geometry: () => THREE.BufferGeometry;
}

const ORE_HEAT = VolcanicPaletteTokens.HeatDangerOrange.hex.max;
const MATERIAL_LOOKS: Readonly<Record<RawMaterialType, MaterialLook>> = {
  VolcanicSlag: { color: '#5C5852', metalness: 0.1, roughness: 0.85, emissive: ORE_HEAT, emissiveIntensity: 0.08, geometry: () => new THREE.DodecahedronGeometry(1, 0) },
  CharredScrap: { color: '#3B3631', metalness: 0.7, roughness: 0.5, emissive: '#000000', emissiveIntensity: 0, geometry: () => new THREE.BoxGeometry(1.6, 0.45, 1.1) },
  RawObsidian: { color: '#1E2025', metalness: 0.2, roughness: 0.2, emissive: '#000000', emissiveIntensity: 0, geometry: () => new THREE.OctahedronGeometry(1.1, 0) },
  MagmaCrystal: { color: '#4A2A1C', metalness: 0.1, roughness: 0.4, emissive: ORE_HEAT, emissiveIntensity: 0.9, geometry: () => new THREE.OctahedronGeometry(1, 0) },
  SulfurDust: { color: '#C9B23A', metalness: 0, roughness: 0.95, emissive: '#000000', emissiveIntensity: 0, geometry: () => new THREE.IcosahedronGeometry(0.9, 0) },
  PetrifiedPart: { color: '#7C8088', metalness: 0.5, roughness: 0.6, emissive: VolcanicPaletteTokens.RestorationCyan.hex.min, emissiveIntensity: 0.12, geometry: () => new THREE.BoxGeometry(1.4, 0.9, 1.4) },
};

/** 바구니 안 원석 메시 수: ceil(수량 / 용량 × 8), 최소 1. */
export function crateRockCount(units: number, capacity: number): number {
  return Math.max(1, Math.min(8, Math.ceil((units / capacity) * 8)));
}

let crateSerial = 0;
let partSerial = 0;

export class RawMaterialCrate extends CarryProp {
  readonly carryKind = 'RawMaterialCrate' as const;
  readonly material: RawMaterialType;
  private unitsValue: number;
  private readonly capacity: number;
  private readonly rockGroup = new THREE.Group();
  private readonly rockMaterial: THREE.MeshStandardMaterial | null = null;
  private readonly rockGeometry: THREE.BufferGeometry | null = null;

  constructor(ctx: CarryPropContext, material: RawMaterialType, units: number) {
    super(ctx, `Crate_${material}_${++crateSerial}`, ctx.items.crateSizeMeters, ctx.items.crateMassKg);
    if (material === RawMaterialType.PetrifiedPart) throw new Error('[RawMaterialCrate] 석화 파츠는 바구니가 아니라 CarryablePartItem으로 옮깁니다.');
    if (!Number.isInteger(units) || units <= 0 || units > ctx.items.crateCapacityUnits) {
      throw new RangeError(`[RawMaterialCrate] 수량은 1~${ctx.items.crateCapacityUnits} 정수여야 합니다: ${units}`);
    }
    this.material = material;
    this.unitsValue = units;
    this.capacity = ctx.items.crateCapacityUnits;
    if (ctx.visuals) {
      const look = MATERIAL_LOOKS[material];
      this.rockMaterial = new THREE.MeshStandardMaterial({ color: look.color, metalness: look.metalness, roughness: look.roughness, emissive: look.emissive, emissiveIntensity: look.emissiveIntensity, flatShading: true });
      this.rockGeometry = look.geometry();
      this.buildCrateMesh();
      this.visual.add(this.rockGroup);
      this.refreshRocks();
    }
  }

  get units(): number {
    return this.unitsValue;
  }

  get displayName(): string {
    return `${MATERIAL_DISPLAY_NAMES[this.material]} 원석 바구니`;
  }

  get payload(): CarryPayload {
    return { kind: 'RawMaterialCrate', material: this.material, units: this.unitsValue };
  }

  get pickupPrompt(): string {
    return `[E] ${this.displayName} 들기 (${this.unitsValue})`;
  }

  /** 수량을 줄인다 (Step 6 설비 투입·재고 소비). 0이 되면 true (호출자가 폐기). */
  consume(units: number): boolean {
    if (!Number.isInteger(units) || units <= 0 || units > this.unitsValue) throw new RangeError(`[RawMaterialCrate] 소비 수량이 잘못되었습니다: ${units}/${this.unitsValue}`);
    this.unitsValue -= units;
    this.refreshRocks();
    return this.unitsValue === 0;
  }

  private buildCrateMesh(): void {
    const [w, h, d] = this.size;
    const steel = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.55, metalness: 0.6 });
    const rim = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.5, metalness: 0.15 });
    this.registerHighlight(steel);
    const t = 0.025;
    const add = (sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      mesh.position.set(x, y, z);
      this.visual.add(mesh);
    };
    add(w, t, d, 0, -h / 2 + t / 2, 0, steel);
    add(w, h, t, 0, 0, -d / 2 + t / 2, steel);
    add(w, h, t, 0, 0, d / 2 - t / 2, steel);
    add(t, h, d, -w / 2 + t / 2, 0, 0, steel);
    add(t, h, d, w / 2 - t / 2, 0, 0, steel);
    add(w + 0.01, 0.03, t + 0.01, 0, h / 2 - 0.015, -d / 2 + t / 2, rim);
    add(w + 0.01, 0.03, t + 0.01, 0, h / 2 - 0.015, d / 2 - t / 2, rim);
    // 양옆 손잡이
    for (const side of [-1, 1]) add(0.03, 0.04, d * 0.5, side * (w / 2 + 0.02), h / 2 - 0.07, 0, rim);
  }

  private refreshRocks(): void {
    if (!this.rockMaterial || !this.rockGeometry) return;
    this.rockGroup.clear();
    const [w, h, d] = this.size;
    const n = crateRockCount(this.unitsValue, this.capacity);
    const r = Math.min(w, d) * 0.15;
    for (let i = 0; i < n; i++) {
      const col = i % 4;
      const row = Math.floor(i / 4) % 2;
      const rock = new THREE.Mesh(this.rockGeometry, this.rockMaterial);
      rock.scale.setScalar(r * (0.75 + ((i * 37) % 10) / 30));
      rock.position.set(-w / 2 + w * (0.17 + col * 0.22), -h / 2 + r * 1.1 + (i >= 4 ? r * 0.8 : 0), -d / 4 + row * (d / 2) * 0.9 + (i % 2) * 0.02);
      rock.rotation.set(i * 1.3, i * 2.1, i * 0.7);
      this.rockGroup.add(rock);
    }
  }
}

export class CarryablePartItem extends CarryProp {
  readonly carryKind = 'CarryablePart' as const;
  readonly partId: ExosuitPartId;
  private readonly partName: string;
  private readonly parts: PartProgressModel;
  private readonly shellMaterial: THREE.MeshStandardMaterial | null = null;
  private readonly coreMaterial: THREE.MeshStandardMaterial | null = null;

  constructor(ctx: CarryPropContext, partId: ExosuitPartId, partName: string, parts: PartProgressModel) {
    super(ctx, `Part_${partId}_${++partSerial}`, ctx.items.partChunkSizeMeters, ctx.items.partMassKg);
    this.partId = partId;
    this.partName = partName;
    this.parts = parts;
    if (ctx.visuals) {
      const [w, h, d] = this.size;
      this.shellMaterial = new THREE.MeshStandardMaterial({ color: '#7C8088', roughness: 0.85, metalness: 0.25, flatShading: true });
      this.coreMaterial = new THREE.MeshStandardMaterial({ color: '#063238', emissive: VolcanicPaletteTokens.RestorationCyan.hex.min, emissiveIntensity: 1.4, roughness: 0.3, toneMapped: false });
      this.registerHighlight(this.shellMaterial);
      // 석화 껍질: 크기가 다른 다면체 여러 개를 붙여 바위 덩어리처럼
      const lumps: Array<[number, number, number, number]> = [[0, 0, 0, 0.5], [0.16, 0.08, -0.08, 0.36], [-0.15, -0.05, 0.1, 0.38], [0.05, 0.13, 0.13, 0.3]];
      lumps.forEach(([x, y, z, s], i) => {
        const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), this.shellMaterial!);
        lump.scale.set(w * s, h * s * 1.05, d * s);
        lump.position.set(x * w, y * h, z * d);
        lump.rotation.set(i * 0.9, i * 1.7, i * 0.4);
        this.visual.add(lump);
      });
      // 갈라진 틈 사이로 새어 나오는 청록 코어 (파츠 신호)
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(Math.min(w, d) * 0.2, 0), this.coreMaterial);
      core.position.set(w * 0.22, h * 0.1, -d * 0.2);
      this.visual.add(core);
      this.refreshLook();
    }
  }

  get displayName(): string {
    return this.partState === PartLifecycleState.InBunkerRecoveryBin ? `석화 파츠(${this.partName})` : `${this.partName} 파츠`;
  }

  get partState(): PartLifecycleState {
    return this.parts.stateOf(this.partId);
  }

  get payload(): CarryPayload {
    return { kind: 'CarryablePart', partId: this.partId, partState: this.partState };
  }

  get pickupPrompt(): string {
    return `[E] ${this.displayName} 들기`;
  }

  /** 상태에 따라 석화(회색) ↔ 복원(금속 광택) 외형을 바꾼다. */
  refreshLook(): void {
    if (!this.shellMaterial || !this.coreMaterial) return;
    const restored = this.partState === PartLifecycleState.PowerTested || this.partState === PartLifecycleState.MountedOnDock;
    this.shellMaterial.color.set(restored ? '#9AA3AE' : '#7C8088');
    this.shellMaterial.metalness = restored ? 0.85 : 0.25;
    this.shellMaterial.roughness = restored ? 0.35 : 0.85;
    this.coreMaterial.emissiveIntensity = restored ? 2.2 : 1.4;
  }
}
```

## 신규 — `src/Bunker/Carry/CarryProp.ts` (162줄)

```ts
/**
 * 운반 물체 공통 몸체: Rapier 동역학 상자 강체 + 월드 장면 시각 메시.
 * - 바닥에 있을 때: 동역학(dynamic) 강체로 쌓이고 굴러 떨어진다 (CCD 켬, CarryProp 충돌 그룹).
 * - 손에 들렸을 때: 강체를 끄고(setEnabled false) 시각 메시는 운반 슬롯이 1인칭 앵커로 옮긴다.
 * - 설비에 고정될 때(바이스·도크): 고정(fixed) 강체로 바꾸고 다시 집을 수 없게 잠근다.
 * 내려놓는 위치(position)는 물체 바닥 중심 기준이다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { CarryKind, CarryPayload, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import { GROUPS_CARRY_PROP } from '../../Core/Physics/CollisionGroups.ts';
import type { CarryItemsConfig, Vec3Tuple } from '../../Data/Configs/BunkerHangarConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export interface CarryPropContext {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly items: CarryItemsConfig;
  /** 바닥에 놓인 물체의 시각 메시가 붙는 월드 장면 부모. */
  readonly worldParent: THREE.Object3D;
  readonly visuals: boolean;
}

export abstract class CarryProp implements ICarryableItem {
  readonly itemId: string;
  abstract readonly carryKind: CarryKind;
  readonly visual = new THREE.Group();
  readonly size: Vec3Tuple;

  protected readonly ctx: CarryPropContext;
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private carried = false;
  private locked = false;
  private disposed = false;
  private readonly highlightMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly highlightBase: number[] = [];

  protected constructor(ctx: CarryPropContext, itemId: string, size: Vec3Tuple, massKg: number) {
    this.ctx = ctx;
    this.itemId = itemId;
    this.size = size;
    const R = ctx.rapier;
    this.body = ctx.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setLinearDamping(ctx.items.linearDamping)
        .setAngularDamping(ctx.items.angularDamping)
        .setCcdEnabled(true)
        .setCanSleep(true),
    );
    const volume = size[0] * size[1] * size[2];
    this.collider = ctx.world.createCollider(
      R.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
        .setDensity(massKg / volume)
        .setFriction(0.9)
        .setRestitution(0.02)
        .setCollisionGroups(GROUPS_CARRY_PROP)
        .setSolverGroups(GROUPS_CARRY_PROP),
      this.body,
    );
    this.visual.name = `CarryProp_${itemId}`;
    ctx.worldParent.add(this.visual);
  }

  abstract get displayName(): string;
  abstract get payload(): CarryPayload;
  /** 포커스 라벨 (예: "[E] 화산 슬래그 원석 바구니 들기 (10)"). */
  abstract get pickupPrompt(): string;

  get isCarried(): boolean {
    return this.carried;
  }

  /** 설비에 고정되어 다시 집을 수 없는가. */
  get pickupLocked(): boolean {
    return this.locked;
  }

  get colliderHandle(): number {
    return this.collider.handle;
  }

  get physicsCollider(): RAPIER.Collider {
    return this.collider;
  }

  get rigidBody(): RAPIER.RigidBody {
    return this.body;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** 물체 중심의 월드 위치. */
  worldCenter(out: THREE.Vector3): THREE.Vector3 {
    const t = this.body.translation();
    return out.set(t.x, t.y, t.z);
  }

  onPickedUp(): void {
    this.carried = true;
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setEnabled(false);
    this.setHighlight(false);
  }

  onPlaced(position: { x: number; y: number; z: number }, yawRad: number, settle: 'dynamic' | 'fixed'): void {
    const R = this.ctx.rapier;
    this.carried = false;
    this.locked = settle === 'fixed';
    this.body.setBodyType(settle === 'fixed' ? R.RigidBodyType.Fixed : R.RigidBodyType.Dynamic, true);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);
    this.body.setTranslation({ x: position.x, y: position.y + this.size[1] / 2, z: position.z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setEnabled(true);
    this.visual.removeFromParent();
    this.ctx.worldParent.add(this.visual);
    this.visual.position.set(0, 0, 0);
    this.visual.quaternion.identity();
    this.visual.scale.setScalar(1);
    this.syncVisual();
  }

  /** 바닥에 있을 때 매 프레임: 강체 위치·회전을 시각 메시에 복사한다. */
  syncVisual(): void {
    if (this.carried || this.disposed) return;
    const t = this.body.translation();
    const r = this.body.rotation();
    this.visual.position.set(t.x, t.y, t.z);
    this.visual.quaternion.set(r.x, r.y, r.z, r.w);
  }

  setHighlight(on: boolean): void {
    this.highlightMaterials.forEach((m, i) => {
      if (on) {
        m.emissive.set(VolcanicPaletteTokens.RestorationCyan.hex.min);
        m.emissiveIntensity = Math.max(this.highlightBase[i], 0.35);
      } else {
        m.emissive.set(m.userData.baseEmissive ?? '#000000');
        m.emissiveIntensity = this.highlightBase[i];
      }
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ctx.world.removeRigidBody(this.body);
    this.visual.removeFromParent();
  }

  /** 하이라이트 대상 재질 등록 (외곽 셸). */
  protected registerHighlight(material: THREE.MeshStandardMaterial): void {
    material.userData.baseEmissive = `#${material.emissive.getHexString()}`;
    this.highlightMaterials.push(material);
    this.highlightBase.push(material.emissiveIntensity);
  }
}
```

## 신규 — `src/Bunker/Carry/CarrySlotController.ts` (243줄)

```ts
/**
 * 1인칭 양손 운반 슬롯 (팝업 인벤토리 없음).
 * - 한 번에 하나만 든다: 양손이 차 있으면 다른 물체를 집을 수 없다.
 * - 집기: 물체 강체를 끄고 시각 메시를 뷰모델 카메라 앞 CarryAnchor(localOffset)로 pickupLiftDurationSec 동안 끌어온다.
 *   들고 걷는 동안 시선 회전 속도·보행 바운스에 따라 swayPosAmount 만큼 흔들리고 swayDampingLambda로 복귀한다.
 * - 설비에 놓기: ICarryReceiver.canReceive → receive (복원대 바이스·도크 슬롯·회수함·Step 6 투입구).
 * - G 내려놓기: 시선 앞 dropForwardMeters 지점 바닥을 레이로 찾고, 물체 상자가 겹치지 않으면 놓는다.
 *   막히면 dropMinForwardMeters로 한 번 더 시도하고, 그래도 막히면 다이제틱 안내만 띄운다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver } from '../../Core/Contracts/ICarryableItem.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import { QUERY_DROP_SURFACE } from '../../Core/Physics/CollisionGroups.ts';
import type { HumanRigConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import type { CarryProp } from './CarryProp.ts';

export interface CarryHolder {
  /** 시선 원점·전방 (월드). */
  eyeRay(outOrigin: THREE.Vector3, outForward: THREE.Vector3): void;
  readonly yaw: number;
  readonly yawRate: number;
  readonly pitchRate: number;
  readonly currentBobOffset: number;
  readonly physicsCollider: RAPIER.Collider | null;
}

export interface CarrySlotOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly config: HumanRigConfig;
  readonly holder: CarryHolder;
  /** 손에 든 물체가 붙는 1인칭 앵커 부모 (뷰모델 카메라: 벽에 파묻히지 않는다). */
  readonly anchorParent: THREE.Object3D;
  /** 메인 카메라: 집는 순간 물체의 화면 위치를 앵커 좌표로 옮길 때 쓴다. */
  readonly camera: THREE.Camera;
  readonly onPickup?: (item: CarryProp) => void;
  readonly onPutDown?: (item: CarryProp) => void;
  readonly onDeny?: () => void;
}

export type DropResult = { readonly ok: true; readonly forward: number } | { readonly ok: false; readonly reason: string };

/** 운반 흔들림 목표 오프셋: 시선 회전 반대 방향으로 밀리고, 보행 바운스만큼 위아래로. */
export function evaluateCarrySway(yawRate: number, pitchRate: number, bobOffset: number, amount: number): { x: number; y: number } {
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  // yawRate > 0 = 왼쪽으로 회전 → 손의 물체는 늦게 따라와 화면 오른쪽(+x)으로 밀린다 (반대 방향 관성)
  return { x: clamp(yawRate * 0.35) * amount, y: clamp(pitchRate * 0.35) * amount * 0.6 - bobOffset * 0.5 };
}

export class CarrySlotController {
  private readonly o: CarrySlotOptions;
  private held: CarryProp | null = null;
  private liftT = 1;
  private readonly liftFrom = new THREE.Vector3();
  private readonly liftFromQuat = new THREE.Quaternion();
  private readonly anchor = new THREE.Vector3();
  private readonly sway = new THREE.Vector2();
  private readonly tmpOrigin = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpVec = new THREE.Vector3();

  constructor(options: CarrySlotOptions) {
    this.o = options;
    const a = options.config.carryAnchor.localOffset;
    this.anchor.set(a[0], a[1], a[2]);
  }

  get heldItem(): CarryProp | null {
    return this.held;
  }

  get isHoldingItem(): boolean {
    return this.held !== null;
  }

  /** 현재 흔들림 오프셋 (검증용). */
  get swayOffset(): THREE.Vector2 {
    return this.sway;
  }

  /** 들기 애니메이션 진행도 (0~1). */
  get liftProgress(): number {
    return this.liftT;
  }

  canPickUp(item: CarryProp): { ok: boolean; reason: string } {
    if (this.held) return { ok: false, reason: '양손이 가득 찼습니다 — [G]로 먼저 내려놓으세요' };
    if (item.pickupLocked) return { ok: false, reason: `${item.displayName} — 설비에 고정되어 있습니다` };
    if (item.isCarried || item.isDisposed) return { ok: false, reason: '집을 수 없는 물체입니다' };
    return { ok: true, reason: '' };
  }

  pickUp(item: CarryProp): boolean {
    const check = this.canPickUp(item);
    if (!check.ok) {
      this.deny(check.reason);
      return false;
    }
    // 집는 순간의 물체 위치를 카메라 좌표로 바꿔 거기서부터 앵커까지 끌어온다
    item.visual.updateWorldMatrix(true, false);
    const cam = this.o.camera;
    cam.updateMatrixWorld();
    this.liftFrom.copy(item.visual.getWorldPosition(this.tmpVec));
    cam.worldToLocal(this.liftFrom);
    const camQuat = cam.getWorldQuaternion(new THREE.Quaternion());
    this.liftFromQuat.copy(camQuat.invert().multiply(item.visual.getWorldQuaternion(new THREE.Quaternion())));
    item.onPickedUp();
    item.visual.removeFromParent();
    this.o.anchorParent.add(item.visual);
    this.held = item;
    this.liftT = 0;
    this.sway.set(0, 0);
    this.place(0);
    this.o.onPickup?.(item);
    this.publish();
    return true;
  }

  /** 들고 있는 물체를 설비에 넣는다. */
  placeInto(receiver: ICarryReceiver): boolean {
    const item = this.held;
    if (!item) return false;
    const check = receiver.canReceive(item);
    if (!check.ok) {
      this.deny(check.reason);
      return false;
    }
    this.held = null;
    if (!receiver.receive(item)) {
      // 받기 실패: 손에 그대로 둔다
      this.held = item;
      this.deny('설비가 물체를 받지 못했습니다');
      return false;
    }
    this.o.onPutDown?.(item);
    this.publish();
    return true;
  }

  /** G: 시선 앞 바닥에 안전하게 내려놓는다. */
  drop(): DropResult {
    const item = this.held;
    if (!item) return { ok: false, reason: '들고 있는 물체가 없습니다' };
    const c = this.o.config.carryAnchor;
    for (const forward of [c.dropForwardMeters, c.dropMinForwardMeters]) {
      const spot = this.findDropSpot(item, forward);
      if (!spot) continue;
      this.held = null;
      item.onPlaced(spot, this.o.holder.yaw, 'dynamic');
      this.o.onPutDown?.(item);
      this.publish();
      return { ok: true, forward };
    }
    const reason = '내려놓을 공간이 없습니다 — 빈 바닥을 바라보세요';
    this.deny(reason);
    return { ok: false, reason };
  }

  /** 시선 앞 forward 거리의 바닥 지점 (벽 너머·겹침이면 null). */
  findDropSpot(item: CarryProp, forward: number): { x: number; y: number; z: number } | null {
    const R = this.o.rapier;
    const world = this.o.world;
    const human = this.o.holder.physicsCollider ?? undefined;
    this.o.holder.eyeRay(this.tmpOrigin, this.tmpForward);
    const flat = new THREE.Vector3(this.tmpForward.x, 0, this.tmpForward.z);
    if (flat.lengthSq() < 1e-6) flat.set(-Math.sin(this.o.holder.yaw), 0, -Math.cos(this.o.holder.yaw));
    flat.normalize();
    const [w, h, d] = item.size;
    const halfReach = Math.max(w, d) / 2;
    // 눈 → 내려놓을 지점 사이에 벽이 있으면 안 된다
    const wallHit = world.castRay(new R.Ray(this.tmpOrigin, flat), forward + halfReach, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DROP_SURFACE, human);
    if (wallHit) return null;
    const x = this.tmpOrigin.x + flat.x * forward;
    const z = this.tmpOrigin.z + flat.z * forward;
    const down = world.castRay(new R.Ray({ x, y: this.tmpOrigin.y, z }, { x: 0, y: -1, z: 0 }), this.tmpOrigin.y + 2, true, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DROP_SURFACE, human);
    if (!down) return null;
    const y = this.tmpOrigin.y - down.timeOfImpact;
    // 놓을 자리에 상자가 겹치면 안 된다 (살짝 띄워 바닥 자체는 제외)
    const yaw = this.o.holder.yaw;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const shape = new R.Cuboid(w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01);
    const blocking = world.intersectionWithShape({ x, y: y + h / 2 + 0.03, z }, { x: q.x, y: q.y, z: q.z, w: q.w }, shape, R.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_DROP_SURFACE, human);
    if (blocking) return null;
    // 사람 캡슐과도 겹치면 안 된다
    if (human) {
      const ht = human.translation();
      const hr = (human.shape as RAPIER.Capsule).radius ?? 0.32;
      if (Math.hypot(ht.x - x, ht.z - z) < hr + halfReach) return null;
    }
    return { x, y, z };
  }

  /** 매 렌더 프레임: 들기 보간 + 흔들림. */
  update(dt: number): void {
    if (!this.held) return;
    const c = this.o.config.carryAnchor;
    this.liftT = Math.min(1, this.liftT + dt / c.pickupLiftDurationSec);
    const h = this.o.holder;
    const target = evaluateCarrySway(h.yawRate, h.pitchRate, h.currentBobOffset, c.swayPosAmount);
    const a = evaluateDampingAlpha(c.swayDampingLambda, dt);
    this.sway.x += (target.x - this.sway.x) * a;
    this.sway.y += (target.y - this.sway.y) * a;
    this.place(this.liftT);
  }

  /** 상태 전환 등으로 손에 든 물체를 즉시 내려놓아야 할 때 (발밑에 놓는다). */
  forceDropAtFeet(position: { x: number; y: number; z: number }): void {
    const item = this.held;
    if (!item) return;
    this.held = null;
    item.onPlaced(position, this.o.holder.yaw, 'dynamic');
    this.publish();
  }

  private place(t: number): void {
    const item = this.held!;
    const e = t * t * (3 - 2 * t);
    const target = this.tmpVec.copy(this.anchor);
    target.x += this.sway.x;
    target.y += this.sway.y;
    item.visual.position.copy(this.liftFrom).lerp(target, e);
    // 들린 물체는 앞을 보게 살짝 기울어진다 (아래를 내려다보는 손 위치)
    const settled = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.12, 0, this.sway.x * 4));
    item.visual.quaternion.copy(this.liftFromQuat).slerp(settled, e);
  }

  private deny(reason: string): void {
    this.o.onDeny?.();
    this.o.bus.publish('BunkerNotice', { text: reason, tone: 'warn' });
  }

  private publish(): void {
    const item = this.held;
    this.o.bus.publish('CarrySlotChanged', {
      itemId: item?.itemId ?? null,
      carryKind: item?.carryKind ?? null,
      label: item ? `${item.displayName}${item.payload.kind === 'RawMaterialCrate' ? ` ×${item.payload.units}` : ''}` : null,
    });
  }
}
```

## 신규 — `src/Bunker/Console/ConsoleLinkTransitionController.ts` (218줄)

```ts
/**
 * 콘솔 ↔ 드론 시점 전환 컨트롤러.
 *
 * 출격 (콘솔에서 E):
 *  1) 인간 이동 잠금 → GameState DRONE_LINK_TRANSITION (정책: ConsoleZoom, 이동 불가)
 *  2) zoomDurationSec(0.65초): 카메라가 인간 눈에서 모니터 정면(consoleCameraOffset)으로 부드럽게 다가가며 FOV → zoomFovDeg
 *  3) syncStaticDurationSec(0.35초): 인간 비활성화(콜라이더 끔) → 드론을 외부 해치 출격 자세로 활성화,
 *     FPV 피드에 uSyncGlitch 1 → 0 동기화 글리치, 외벽 드론 셔터·바닥 해치 개방(hatchOpenDurationSec), 게이지 ResetToFull
 *  4) DRONE_SORTIE_FPV (드론 조종 시작)
 *
 * 귀환 (SortieReturnController가 BUNKER_FPS로 바꾸기 직전 handoffToBunker 호출):
 *  드론 비활성화 → 회수함 실물 스폰(reconcile) → 인간을 콘솔 앞 1.8m 시점으로 활성화 → 해치 닫힘 → (BUNKER_FPS)
 */
import * as THREE from 'three';
import type { RigSpawnPose } from '../../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { RigRegistry } from '../../Core/StateMachine/RigRegistry.ts';
import type { ConsoleTransitionConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import type { RigStage } from '../../Data/Enums/index.ts';

export type ConsoleLinkPhaseName = 'idle' | 'zoom' | 'sync';

/** 전환 중 카메라를 직접 잡는 덮어쓰기 자세. */
export interface CameraOverride {
  active: boolean;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  fovDeg: number;
}

export interface LinkHatch {
  open(durationSec: number): void;
  close(durationSec: number): void;
}

export interface LinkAudio {
  playConsoleZoom(duration: number): void;
  playSyncStatic(duration: number): void;
  playHatch(open: boolean, duration: number): void;
}

export interface ConsoleLinkOptions {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly config: ConsoleTransitionConfig;
  readonly humanStage: RigStage;
  readonly droneStage: RigStage;
  readonly human: { setMovementEnabled(enabled: boolean): void; readonly isActive: boolean };
  readonly droneSpawn: RigSpawnPose;
  /** 지금 화면 카메라 (줌 시작 자세를 읽는다). */
  readonly camera: THREE.PerspectiveCamera;
  readonly console: {
    zoomPose(outPosition: THREE.Vector3, outLookAt: THREE.Vector3): void;
    standingPose(): RigSpawnPose;
    setLinkAmount(amount: number): void;
  };
  readonly hatch: LinkHatch;
  readonly resetGauge: () => void;
  readonly overrides: { syncGlitch: number };
  /** 귀환물 실물 스폰. */
  readonly spawnRecovered: (kind: 'normal' | 'emergency') => void;
  readonly onLinkStarted?: () => void;
  readonly audio?: () => LinkAudio | null;
}

function smootherstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

export class ConsoleLinkTransitionController {
  readonly cameraOverride: CameraOverride = { active: false, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fovDeg: 70 };

  private readonly o: ConsoleLinkOptions;
  private phaseName: ConsoleLinkPhaseName = 'idle';
  private phaseTime = 0;
  private readonly fromPos = new THREE.Vector3();
  private readonly fromQuat = new THREE.Quaternion();
  private fromFov = 70;
  private readonly toPos = new THREE.Vector3();
  private readonly toQuat = new THREE.Quaternion();
  private readonly lookAt = new THREE.Vector3();
  private readonly lookMatrix = new THREE.Matrix4();
  private linkLog: Array<{ phase: string; atSec: number }> = [];
  private clock = 0;

  constructor(options: ConsoleLinkOptions) {
    this.o = options;
    options.bus.subscribe('GameStateChanged', (e) => {
      if (e.current === GameState.BUNKER_FPS && e.previous !== GameState.BUNKER_FPS) this.publishPhase('bunker');
    });
  }

  get phase(): ConsoleLinkPhaseName {
    return this.phaseName;
  }

  get phaseElapsed(): number {
    return this.phaseTime;
  }

  /** 단계 기록 (검증용: 단계 이름과 시작 시각). */
  get log(): ReadonlyArray<{ phase: string; atSec: number }> {
    return this.linkLog;
  }

  canBegin(): boolean {
    return this.phaseName === 'idle' && this.o.gsm.current === GameState.BUNKER_FPS && this.o.human.isActive;
  }

  /** 콘솔 E: 링크 전환 시작. */
  beginSortie(): boolean {
    if (!this.canBegin()) return false;
    this.o.human.setMovementEnabled(false);
    if (!this.o.gsm.requestTransition(GameState.DRONE_LINK_TRANSITION, 'console link')) return false;
    // 줌 시작 자세 = 지금 카메라 (인간 눈), 목표 = 모니터 정면
    this.o.camera.updateMatrixWorld();
    this.o.camera.getWorldPosition(this.fromPos);
    this.o.camera.getWorldQuaternion(this.fromQuat);
    this.fromFov = this.o.camera.fov;
    this.o.console.zoomPose(this.toPos, this.lookAt);
    this.lookMatrix.lookAt(this.toPos, this.lookAt, new THREE.Vector3(0, 1, 0));
    this.toQuat.setFromRotationMatrix(this.lookMatrix);
    this.cameraOverride.active = true;
    this.applyZoom(0);
    this.enter('zoom');
    this.o.onLinkStarted?.();
    this.o.audio?.()?.playConsoleZoom(this.o.config.zoomDurationSec);
    return true;
  }

  /** 디버그: 줌을 건너뛰고 바로 동기화 단계로. */
  debugInstantSortie(): boolean {
    if (!this.beginSortie()) return false;
    this.phaseTime = this.o.config.zoomDurationSec;
    this.update(0);
    return true;
  }

  /** 매 렌더 프레임 (실제 시간). */
  update(dt: number): void {
    this.clock += dt;
    if (this.phaseName === 'idle') return;
    this.phaseTime += dt;
    const c = this.o.config;
    if (this.phaseName === 'zoom') {
      const u = Math.min(1, this.phaseTime / c.zoomDurationSec);
      this.applyZoom(u);
      this.o.console.setLinkAmount(u);
      if (u >= 1) this.beginSync(this.phaseTime - c.zoomDurationSec);
      return;
    }
    // sync
    const u = Math.min(1, this.phaseTime / c.syncStaticDurationSec);
    this.o.overrides.syncGlitch = 1 - u;
    if (u >= 1) this.finishSync();
  }

  /**
   * 귀환 핸드오프 (SortieReturnController가 BUNKER_FPS 전환 직전에 부른다).
   * 드론 비활성화 → 회수함 실물 스폰 → 인간을 콘솔 앞에 활성화 → 해치 닫힘.
   */
  handoffToBunker(kind: 'normal' | 'emergency'): void {
    this.o.rigs.activeRig?.deactivateRig();
    this.o.spawnRecovered(kind);
    this.o.rigs.activate(this.o.humanStage, this.o.console.standingPose());
    this.o.hatch.close(this.o.config.hatchOpenDurationSec);
    this.o.audio?.()?.playHatch(false, this.o.config.hatchOpenDurationSec);
    this.o.console.setLinkAmount(0);
    this.o.overrides.syncGlitch = 0;
    this.cameraOverride.active = false;
    this.publishPhase('handoffToBunker');
  }

  private beginSync(carry: number): void {
    const c = this.o.config;
    // 카메라는 이제 드론 눈을 따른다 (덮어쓰기 해제)
    this.cameraOverride.active = false;
    this.o.rigs.activate(this.o.droneStage, this.o.droneSpawn);
    this.o.hatch.open(c.hatchOpenDurationSec);
    this.o.resetGauge();
    this.o.overrides.syncGlitch = 1;
    this.enter('sync');
    this.phaseTime = carry;
    this.o.audio?.()?.playSyncStatic(c.syncStaticDurationSec);
    this.o.audio?.()?.playHatch(true, c.hatchOpenDurationSec);
  }

  private finishSync(): void {
    this.o.overrides.syncGlitch = 0;
    this.phaseName = 'idle';
    this.phaseTime = 0;
    this.o.gsm.requestTransition(GameState.DRONE_SORTIE_FPV, 'console link synced');
    this.publishPhase('sortie');
  }

  private applyZoom(u: number): void {
    const e = smootherstep(u);
    this.cameraOverride.position.copy(this.fromPos).lerp(this.toPos, e);
    this.cameraOverride.quaternion.copy(this.fromQuat).slerp(this.toQuat, e);
    this.cameraOverride.fovDeg = this.fromFov + (this.o.config.zoomFovDeg - this.fromFov) * e;
  }

  private enter(phase: Exclude<ConsoleLinkPhaseName, 'idle'>): void {
    this.phaseName = phase;
    this.phaseTime = 0;
    this.publishPhase(phase);
  }

  private publishPhase(phase: 'zoom' | 'sync' | 'sortie' | 'handoffToBunker' | 'bunker'): void {
    this.linkLog.push({ phase, atSec: Number(this.clock.toFixed(4)) });
    if (this.linkLog.length > 32) this.linkLog.shift();
    this.o.bus.publish('ConsoleLinkPhase', { phase });
  }
}
```

## 신규 — `src/Bunker/Console/DroneControlConsole.ts` (249줄)

```ts
/**
 * 드론 원격 관제 콘솔 (DroneControlConsole, IInteractable).
 * - 경사진 제어 패널 + 아날로그 조이스틱 + 대형 CRT/홀로 모니터.
 * - 모니터: 외부 해치 착륙 패드의 실시간 프리뷰(저해상도 렌더 타깃, 약 10Hz 갱신) 위에 청록 스캔라인·신호 파형을 겹친다.
 * - E: 맨손이면 링크 전환 시작, 양손에 물체가 있으면 "먼저 내려놓기" 다이제틱 안내.
 * 로컬 좌표: 모니터는 +z를 바라보고 조종자는 +z 쪽(standDistance)에 서서 −z를 본다. 콘솔 그룹은 yawDeg만큼 회전한다.
 */
import * as THREE from 'three';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { RigSpawnPose } from '../../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { FocusHighlighter, PALETTE, box, fixedBox, signPanel, strut } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';

const MONITOR_W = 1.32;
const MONITOR_H = 0.84;
const PREVIEW_W = 320;
const PREVIEW_H = 204;

const MonitorShader = {
  uniforms: {
    tPreview: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uLink: { value: 0 },
    uHasPreview: { value: 0 },
    uCyan: { value: new THREE.Color(PALETTE.cyan) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tPreview;
    uniform float uTime;
    uniform float uLink;
    uniform float uHasPreview;
    uniform vec3 uCyan;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      // CRT 배럴 왜곡
      vec2 c = vUv - 0.5;
      vec2 uv = 0.5 + c * (1.0 + dot(c, c) * 0.18);
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
      vec3 feed = texture2D(tPreview, uv).rgb * uHasPreview;
      // 대기 중에는 청록 단색조, 링크가 잡힐수록 원래 색
      float luma = dot(feed, vec3(0.299, 0.587, 0.114));
      vec3 color = mix(uCyan * luma * 1.3, feed, uLink * 0.85);
      // 하단 신호 파형
      float wave = 0.16 + 0.05 * sin(uv.x * 38.0 + uTime * 6.0) * sin(uv.x * 7.0 - uTime * 2.3) + 0.012 * (hash(vec2(floor(uv.x * 160.0), floor(uTime * 20.0))) - 0.5);
      float line = smoothstep(0.006, 0.0, abs(uv.y - wave));
      color += uCyan * line * 1.4;
      // 테두리 눈금 + 중앙 조준점
      float grid = step(0.995, fract(uv.x * 8.0)) + step(0.993, fract(uv.y * 6.0));
      color += uCyan * grid * 0.06;
      float cross = (step(abs(uv.x - 0.5), 0.0015) + step(abs(uv.y - 0.5), 0.0025)) * step(length((uv - 0.5) * vec2(1.6, 1.0)), 0.05);
      color += uCyan * cross * 0.8;
      // 스캔라인 + 롤링 밝은 띠 + 그레인
      color *= 0.82 + 0.18 * sin(uv.y * 420.0);
      color += uCyan * 0.05 * smoothstep(0.03, 0.0, abs(fract(uv.y - uTime * 0.18) - 0.5));
      color += (hash(uv * 512.0 + fract(uTime * 41.0)) - 0.5) * 0.05;
      // 화면 가장자리 비네팅
      color *= smoothstep(0.75, 0.32, length(c * vec2(1.0, 1.25)));
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

export interface DroneControlConsoleOptions {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  /** 양손에 물체를 들고 있는가. */
  readonly isHoldingItem: () => boolean;
  /** 링크 전환이 지금 가능한가 (BUNKER_FPS이고 전환 중이 아님). */
  readonly canLink: () => boolean;
  readonly onLinkRequested: () => void;
  readonly onDeny: () => void;
  /** 모니터 프리뷰를 찍을 외부 카메라 위치·시선 (월드). */
  readonly previewEye: THREE.Vector3;
  readonly previewTarget: THREE.Vector3;
}

export class DroneControlConsole implements IInteractable {
  readonly root = new THREE.Group();
  readonly canInteract = true;

  private readonly o: DroneControlConsoleOptions;
  private readonly monitorMaterial: THREE.ShaderMaterial | null = null;
  private readonly renderTarget: THREE.WebGLRenderTarget | null = null;
  private readonly previewCamera: THREE.PerspectiveCamera;
  private readonly highlight: FocusHighlighter;
  private readonly stick: THREE.Object3D;
  private readonly monitorCenterLocal: THREE.Vector3;
  private previewClock = 0;
  private linkAmount = 0;
  private stickPhase = 0;

  constructor(options: DroneControlConsoleOptions) {
    this.o = options;
    const ctx = options.ctx;
    const L = ctx.config.layout.console;
    const m = ctx.materials;
    const deskH = L.deskHeightMeters;
    this.root.name = 'DroneControlConsole';
    this.root.position.set(L.position[0], L.position[1], L.position[2]);
    this.root.rotation.y = THREE.MathUtils.degToRad(L.yawDeg);
    if (ctx.visuals) ctx.root.add(this.root);
    this.root.updateMatrixWorld(true);

    // 로컬 → 루트 좌표 변환 (콜라이더는 루트 기준)
    const toRoot = (x: number, y: number, z: number): [number, number, number] => {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(this.root.matrix);
      return [v.x, v.y, v.z];
    };
    const yaw = this.root.rotation.y;

    // 받침대 + 경사 패널 (물리는 책상 본체 하나 + 모니터 하나)
    const deskCollider = fixedBox(ctx, [1.7, deskH, 0.85], toRoot(0, deskH / 2, 0), new THREE.Euler(0, yaw, 0), 'fixture');
    const deskMesh = box(ctx, [1.7, deskH - 0.12, 0.85], [0, (deskH - 0.12) / 2, 0], { material: m.darkSteel, collider: 'none', parent: this.root, name: 'ConsoleDesk' }).mesh;
    const panel = box(ctx, [1.72, 0.08, 0.92], [0, deskH - 0.02, 0.06], { material: m.steel, collider: 'none', parent: this.root, rotX: 0.32, name: 'ConsoleSlantedPanel' }).mesh;
    if (ctx.visuals) {
      // 패널 버튼·LED 줄
      for (let i = 0; i < 6; i++) {
        const mat = i % 3 === 0 ? m.lockedLed : i % 3 === 1 ? m.cyanLed : m.coldLed;
        box(ctx, [0.07, 0.03, 0.07], [-0.62 + i * 0.1, deskH + 0.06, -0.08 + i * 0.002], { material: mat, collider: 'none', parent: this.root, rotX: 0.32 });
      }
      for (let i = 0; i < 4; i++) box(ctx, [0.12, 0.025, 0.05], [0.38 + (i % 2) * 0.16, deskH + 0.03, 0.12 + Math.floor(i / 2) * 0.12], { material: m.stripe, collider: 'none', parent: this.root, rotX: 0.32 });
      box(ctx, [1.7, 0.06, 0.06], [0, 0.04, 0.4], { material: m.hazard, collider: 'none', parent: this.root });
    }
    // 아날로그 조이스틱
    this.stick = new THREE.Group();
    this.stick.position.set(-0.05, deskH + 0.04, 0.2);
    this.root.add(this.stick);
    if (ctx.visuals) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.05, 16), m.rubber);
      this.stick.add(base);
      strut(ctx, { x: 0, y: 0, z: 0 }, { x: 0, y: 0.2, z: 0 }, 0.016, m.steel, this.stick);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), m.lockedLed);
      knob.position.y = 0.21;
      this.stick.add(knob);
    }

    // 대형 CRT/홀로 모니터 (책상 뒤쪽 기둥 위, 조종자 쪽으로 약간 숙임)
    this.monitorCenterLocal = new THREE.Vector3(0, deskH + 0.5, -0.2);
    const monitorCollider = fixedBox(ctx, [MONITOR_W + 0.12, MONITOR_H + 0.12, 0.22], toRoot(0, this.monitorCenterLocal.y, this.monitorCenterLocal.z - 0.1), new THREE.Euler(0, yaw, 0), 'fixture');
    const housing = box(ctx, [MONITOR_W + 0.12, MONITOR_H + 0.12, 0.2], [0, this.monitorCenterLocal.y, this.monitorCenterLocal.z - 0.11], { material: m.darkSteel, collider: 'none', parent: this.root, rotX: -0.08, name: 'ConsoleMonitorHousing' }).mesh;
    if (ctx.visuals) {
      strut(ctx, { x: 0, y: deskH - 0.1, z: -0.32 }, { x: 0, y: this.monitorCenterLocal.y, z: -0.32 }, 0.05, m.steel, this.root);
      this.renderTarget = new THREE.WebGLRenderTarget(PREVIEW_W, PREVIEW_H, { colorSpace: THREE.SRGBColorSpace });
      this.monitorMaterial = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(MonitorShader.uniforms),
        vertexShader: MonitorShader.vertexShader,
        fragmentShader: MonitorShader.fragmentShader,
        toneMapped: false,
      });
      this.monitorMaterial.uniforms.tPreview.value = this.renderTarget.texture;
      this.monitorMaterial.uniforms.uCyan.value = new THREE.Color(PALETTE.cyan);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(MONITOR_W, MONITOR_H), this.monitorMaterial);
      screen.position.copy(this.monitorCenterLocal);
      screen.rotation.x = -0.08;
      screen.name = 'ConsoleMonitorScreen';
      this.root.add(screen);
      signPanel(ctx, [{ text: 'DRN-01 REMOTE LINK', color: PALETTE.cyan, size: 0.5 }, { text: '드론 원격 관제 콘솔', color: '#F0F8FF', size: 0.38 }], 0.9, 0.16, [0, this.monitorCenterLocal.y + MONITOR_H / 2 + 0.14, this.monitorCenterLocal.z - 0.0], 0, { parent: this.root, emissive: 0.8 });
    }
    this.previewCamera = new THREE.PerspectiveCamera(78, PREVIEW_W / PREVIEW_H, 0.05, 400);
    this.previewCamera.position.copy(options.previewEye);
    this.previewCamera.lookAt(options.previewTarget);

    this.highlight = new FocusHighlighter([deskMesh, panel, housing], ctx.config.humanRig.interaction.focusEmissiveBoost);
    ctx.registerInteractable(deskCollider, this);
    ctx.registerInteractable(monitorCollider, this);
  }

  get diegeticPromptText(): string {
    if (this.o.isHoldingItem()) return '드론 원격 관제 콘솔 — 양손의 물체를 먼저 내려놓으세요 [G]';
    return '[E] 드론 원격 관제 콘솔 접속';
  }

  onFocusEnter(): void {
    this.highlight.set(true);
  }

  onFocusExit(): void {
    this.highlight.set(false);
  }

  interact(): void {
    if (this.o.isHoldingItem()) {
      this.o.onDeny();
      this.o.bus.publish('BunkerNotice', { text: '양손에 든 물체를 먼저 내려놓으세요 — [G] 내려놓기', tone: 'warn' });
      return;
    }
    if (!this.o.canLink()) return;
    this.o.onLinkRequested();
  }

  /** 모니터 정면 앞의 줌 카메라 위치(책상 윗면 기준 consoleCameraOffset)와 바라볼 화면 중심 (월드). */
  zoomPose(outPosition: THREE.Vector3, outLookAt: THREE.Vector3): void {
    const off = this.o.ctx.config.consoleTransition.consoleCameraOffset;
    const deskH = this.o.ctx.config.layout.console.deskHeightMeters;
    this.worldPoint(off[0], deskH + off[1], off[2], outPosition);
    this.worldPoint(this.monitorCenterLocal.x, this.monitorCenterLocal.y, this.monitorCenterLocal.z, outLookAt);
  }

  /** 귀환 후 인간이 서는 위치: 콘솔 앞 standDistance, 모니터를 바라봄. */
  standingPose(): RigSpawnPose {
    const L = this.o.ctx.config.layout.console;
    const p = this.worldPoint(0, 0, L.standDistanceMeters, new THREE.Vector3());
    return { position: { x: p.x, y: p.y, z: p.z }, yawRad: THREE.MathUtils.degToRad(L.yawDeg), pitchRad: THREE.MathUtils.degToRad(-6) };
  }

  /** 0 = 대기 화면, 1 = 링크 연결 (전환 중 모니터가 컬러로 살아난다). */
  setLinkAmount(amount: number): void {
    this.linkAmount = amount;
  }

  update(dt: number, timeSec: number): void {
    if (this.monitorMaterial) {
      this.monitorMaterial.uniforms.uTime.value = timeSec;
      this.monitorMaterial.uniforms.uLink.value = this.linkAmount;
    }
    // 대기 중 조이스틱이 미세하게 흔들린다 (원격 링크 대기 신호)
    this.stickPhase += dt;
    this.stick.rotation.x = Math.sin(this.stickPhase * 1.3) * 0.04 + this.linkAmount * 0.25;
    this.stick.rotation.z = Math.sin(this.stickPhase * 0.9) * 0.03;
  }

  /** 외부 해치 프리뷰를 렌더 타깃에 찍는다 (intervalSec마다). */
  renderPreview(renderer: THREE.WebGLRenderer, scene: THREE.Scene, dt: number, intervalSec: number): boolean {
    if (!this.renderTarget || !this.monitorMaterial) return false;
    this.previewClock -= dt;
    if (this.previewClock > 0) return false;
    this.previewClock = intervalSec;
    const prevTarget = renderer.getRenderTarget();
    const prevTone = renderer.toneMapping;
    renderer.setRenderTarget(this.renderTarget);
    renderer.render(scene, this.previewCamera);
    renderer.setRenderTarget(prevTarget);
    renderer.toneMapping = prevTone;
    this.monitorMaterial.uniforms.uHasPreview.value = 1;
    return true;
  }

  private worldPoint(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrix();
    out.set(x, y, z).applyMatrix4(this.root.matrix).add(this.o.ctx.origin);
    return out;
  }
}
```

## 신규 — `src/Bunker/Hangar/HangarDocks.ts` (292줄)

```ts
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
```

## 신규 — `src/Bunker/Hangar/HangarKit.ts` (252줄)

```ts
/**
 * 격납고 빌더 공용 도구: VolcanicPaletteTokens 재질, "메시 + Rapier 고정 콜라이더" 상자 배치, 다이제틱 표시판 텍스처.
 * 메시는 벙커 로컬 좌표(root = BunkerOrigin)로, 콜라이더는 월드 좌표(로컬 + 원점)로 만든다.
 * visuals=false(Node 검증)면 메시·텍스처는 만들지 않고 물리만 만든다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { ICarryReceiver } from '../../Core/Contracts/ICarryableItem.ts';
import { GROUPS_INTERACTABLE_FIXTURE, GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import type { BunkerHangarConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export const PALETTE = {
  structure: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min,
  stripe: VolcanicPaletteTokens.SafetyStripeYellow.hex.min,
  coldWhite: VolcanicPaletteTokens.FacilityColdWhite.hex.min,
  cyan: VolcanicPaletteTokens.RestorationCyan.hex.min,
  locked: VolcanicPaletteTokens.HeatDangerOrange.hex.min,
} as const;

export interface HangarMaterials {
  readonly structure: THREE.MeshStandardMaterial;
  readonly concrete: THREE.MeshStandardMaterial;
  readonly steel: THREE.MeshStandardMaterial;
  readonly darkSteel: THREE.MeshStandardMaterial;
  readonly stripe: THREE.MeshStandardMaterial;
  readonly copper: THREE.MeshStandardMaterial;
  readonly rubber: THREE.MeshStandardMaterial;
  readonly coldLed: THREE.MeshStandardMaterial;
  readonly cyanLed: THREE.MeshStandardMaterial;
  readonly lockedLed: THREE.MeshStandardMaterial;
  readonly hazard: THREE.MeshStandardMaterial;
  readonly grate: THREE.MeshStandardMaterial;
}

export function createHangarMaterials(visuals: boolean): HangarMaterials {
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const floorPbr = VolcanicPaletteTokens.ExposedCivilizationFloor.pbr;
  const led = (hex: string, intensity: number) => std({ color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.4, metalness: 0, toneMapped: false });
  return {
    // 짙은 산업용 철판·콘크리트 슬레이트 (#2B2F36, Roughness 0.62, Metallic 0.35)
    structure: std({ color: PALETTE.structure, roughness: 0.62, metalness: 0.35 }),
    concrete: std({ color: '#7D7973', roughness: 0.92, metalness: 0.02 }),
    steel: std({ color: '#4A4F57', roughness: 0.48, metalness: Math.max(floorPbr.metallic.max, 0.7) }),
    darkSteel: std({ color: '#23262B', roughness: 0.55, metalness: 0.6 }),
    stripe: std({ color: PALETTE.stripe, roughness: 0.5, metalness: 0.1 }),
    copper: std({ color: '#B87333', roughness: 0.38, metalness: 0.9 }),
    rubber: std({ color: '#151719', roughness: 0.95, metalness: 0 }),
    coldLed: led(PALETTE.coldWhite, 1.6),
    cyanLed: led(PALETTE.cyan, 1.8),
    lockedLed: led(PALETTE.locked, 1.9),
    hazard: visuals ? std({ map: hazardStripeTexture(), roughness: 0.5, metalness: 0.1 }) : std({ color: PALETTE.stripe }),
    grate: std({ color: '#30343B', roughness: 0.7, metalness: 0.55 }),
  };
}

export interface HangarBuildContext {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly config: BunkerHangarConfig;
  readonly visuals: boolean;
  readonly materials: HangarMaterials;
  /** 벙커 로컬 원점의 월드 위치. */
  readonly origin: THREE.Vector3;
  readonly root: THREE.Group;
  readonly colliders: RAPIER.Collider[];
  /** 시선 상호작용 대상 등록 (콜라이더 handle → 대상). */
  registerInteractable(collider: RAPIER.Collider, target: IInteractable, receiver?: ICarryReceiver): void;
}

export interface BoxOptions {
  readonly material?: THREE.Material | THREE.Material[];
  /** 'world' = 막는 구조물, 'fixture' = 막으면서 시선 질의에도 잡힘, 'none' = 장식. */
  readonly collider?: 'world' | 'fixture' | 'none';
  readonly rotY?: number;
  readonly rotX?: number;
  readonly rotZ?: number;
  readonly parent?: THREE.Object3D;
  readonly name?: string;
}

/** 로컬 좌표 상자 메시 + (선택) 같은 자리의 월드 고정 콜라이더. */
export function box(ctx: HangarBuildContext, size: readonly [number, number, number], at: readonly [number, number, number], opts: BoxOptions = {}): { mesh: THREE.Mesh | null; collider: RAPIER.Collider | null } {
  let mesh: THREE.Mesh | null = null;
  const euler = new THREE.Euler(opts.rotX ?? 0, opts.rotY ?? 0, opts.rotZ ?? 0, 'YXZ');
  if (ctx.visuals) {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), opts.material ?? ctx.materials.structure);
    mesh.position.set(at[0], at[1], at[2]);
    mesh.rotation.copy(euler);
    if (opts.name) mesh.name = opts.name;
    (opts.parent ?? ctx.root).add(mesh);
  }
  let collider: RAPIER.Collider | null = null;
  const kind = opts.collider ?? 'world';
  if (kind !== 'none') {
    // 부모가 루트가 아니면 부모의 로컬 변환을 반영해야 하므로, 콜라이더는 항상 루트 기준 좌표로만 만든다
    collider = fixedBox(ctx, size, at, euler, kind);
  }
  return { mesh, collider };
}

/** 루트 로컬 좌표 기준 고정 상자 콜라이더. */
export function fixedBox(ctx: HangarBuildContext, size: readonly [number, number, number], at: readonly [number, number, number], euler = new THREE.Euler(), kind: 'world' | 'fixture' = 'world'): RAPIER.Collider {
  const R = ctx.rapier;
  const q = new THREE.Quaternion().setFromEuler(euler);
  const groups = kind === 'fixture' ? GROUPS_INTERACTABLE_FIXTURE : GROUPS_WORLD;
  const collider = ctx.world.createCollider(
    R.ColliderDesc.cuboid(size[0] / 2, size[1] / 2, size[2] / 2)
      .setTranslation(at[0] + ctx.origin.x, at[1] + ctx.origin.y, at[2] + ctx.origin.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCollisionGroups(groups)
      .setSolverGroups(groups),
  );
  ctx.colliders.push(collider);
  return collider;
}

/** 원기둥 메시 (장식). from→to 두 점을 잇는다. */
export function strut(ctx: HangarBuildContext, from: THREE.Vector3Like, to: THREE.Vector3Like, radius: number, material: THREE.Material, parent: THREE.Object3D = ctx.root, radial = 8): THREE.Mesh | null {
  if (!ctx.visuals) return null;
  const a = new THREE.Vector3(from.x, from.y, from.z);
  const b = new THREE.Vector3(to.x, to.y, to.z);
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, radial), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  parent.add(mesh);
  return mesh;
}

/** 바닥 안전 구획선 (얇은 판, 바닥보다 살짝 위). */
export function floorLine(ctx: HangarBuildContext, x: number, z: number, w: number, d: number, material?: THREE.Material): void {
  if (!ctx.visuals) return;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), material ?? ctx.materials.stripe);
  mesh.position.set(x, 0.006, z);
  mesh.renderOrder = 1;
  ctx.root.add(mesh);
}

/** 사각 구획 테두리 (4변). */
export function floorFrame(ctx: HangarBuildContext, cx: number, cz: number, w: number, d: number, line = 0.12, material?: THREE.Material): void {
  floorLine(ctx, cx, cz - d / 2, w, line, material);
  floorLine(ctx, cx, cz + d / 2, w, line, material);
  floorLine(ctx, cx - w / 2, cz, line, d, material);
  floorLine(ctx, cx + w / 2, cz, line, d, material);
}

let hazardCache: THREE.CanvasTexture | null = null;

/** 노란·검정 사선 스트라이프 (#EAB308). */
export function hazardStripeTexture(): THREE.CanvasTexture {
  if (hazardCache) return hazardCache;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#16181B';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = PALETTE.stripe;
  for (let i = -128; i < 256; i += 64) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 32, 0);
    g.lineTo(i + 32 + 128, 128);
    g.lineTo(i + 128, 128);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  hazardCache = tex;
  return tex;
}

export interface SignLine {
  readonly text: string;
  readonly color: string;
  readonly size: number;
}

/** 다이제틱 표시판 (설비 표면에 붙는 글자판, 팝업 아님). */
export function signPanel(ctx: HangarBuildContext, lines: readonly SignLine[], widthMeters: number, heightMeters: number, at: readonly [number, number, number], rotY: number, opts: { background?: string; border?: string; emissive?: number; parent?: THREE.Object3D } = {}): THREE.Mesh | null {
  if (!ctx.visuals) return null;
  const pxPerMeter = 256;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(widthMeters * pxPerMeter));
  canvas.height = Math.max(32, Math.round(heightMeters * pxPerMeter));
  const g = canvas.getContext('2d')!;
  g.fillStyle = opts.background ?? '#101215';
  g.fillRect(0, 0, canvas.width, canvas.height);
  if (opts.border) {
    g.strokeStyle = opts.border;
    g.lineWidth = Math.max(4, canvas.height * 0.05);
    g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, canvas.width - g.lineWidth, canvas.height - g.lineWidth);
  }
  const total = lines.reduce((s, l) => s + l.size * 1.25, 0);
  let y = (canvas.height - total * canvas.height) / 2;
  g.textAlign = 'center';
  g.textBaseline = 'top';
  for (const line of lines) {
    const px = Math.round(line.size * canvas.height);
    g.font = `700 ${px}px Consolas, "D2Coding", "Malgun Gothic", monospace`;
    g.fillStyle = line.color;
    g.fillText(line.text, canvas.width / 2, y, canvas.width * 0.92);
    y += line.size * 1.25 * canvas.height;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#FFFFFF', emissiveIntensity: opts.emissive ?? 0.55, roughness: 0.6, metalness: 0.1 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthMeters, heightMeters), mat);
  mesh.position.set(at[0], at[1], at[2]);
  mesh.rotation.y = rotY;
  (opts.parent ?? ctx.root).add(mesh);
  return mesh;
}

/** 포커스 하이라이트: 지정 메시들의 발광 강도를 잠깐 올린다 (림 하이라이트 대용, 재질을 복제해 공유 재질은 건드리지 않음). */
export class FocusHighlighter {
  private readonly targets: Array<{ mat: THREE.MeshStandardMaterial; base: number; baseColor: THREE.Color }> = [];
  private readonly boost: number;
  private readonly tint: THREE.Color;

  constructor(meshes: readonly (THREE.Mesh | null)[], boost: number, tintHex: string = PALETTE.cyan) {
    this.boost = boost;
    this.tint = new THREE.Color(tintHex);
    for (const mesh of meshes) {
      if (!mesh) continue;
      const src = mesh.material;
      if (!(src instanceof THREE.MeshStandardMaterial)) continue;
      const mat = src.clone();
      mesh.material = mat;
      this.targets.push({ mat, base: mat.emissiveIntensity, baseColor: mat.emissive.clone() });
    }
  }

  set(focused: boolean): void {
    for (const t of this.targets) {
      if (focused) {
        // 원래 발광이 없던 재질은 청록 림 빛을 boost 세기로만 얹는다
        if (t.baseColor.getHex() === 0) {
          t.mat.emissive.copy(this.tint);
          t.mat.emissiveIntensity = this.boost * 0.35;
        } else t.mat.emissiveIntensity = t.base + this.boost;
      } else {
        t.mat.emissive.copy(t.baseColor);
        t.mat.emissiveIntensity = t.base;
      }
    }
  }
}
```

## 신규 — `src/Bunker/Hangar/HangarStructure.ts` (406줄)

```ts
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
import { PALETTE, box, fixedBox, floorFrame, floorLine, signPanel, strut } from './HangarKit.ts';
import type { HangarBuildContext } from './HangarKit.ts';

export interface HangarStructure {
  readonly hatch: HangarHatchAnimator;
  readonly workLights: readonly THREE.PointLight[];
  readonly airlock: IInteractable;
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
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.2, z1 - z0), m.structure);
      mesh.position.set((x0 + x1) / 2, -0.1, (z0 + z1) / 2);
      mesh.name = 'HangarFloor';
      ctx.root.add(mesh);
    };
    floorPiece(-halfW, hx - hs / 2, -halfL, halfL);
    floorPiece(hx + hs / 2, halfW, -halfL, halfL);
    floorPiece(hx - hs / 2, hx + hs / 2, -halfL, hz - hs / 2);
    floorPiece(hx - hs / 2, hx + hs / 2, hz + hs / 2, halfL);
    // 바닥 철판 이음선 (격자감)
    const seam = new THREE.MeshStandardMaterial({ color: '#202328', roughness: 0.7, metalness: 0.3, polygonOffset: true, polygonOffsetFactor: -1 });
    for (let x = -halfW + 3; x < halfW; x += 3) floorLine(ctx, x, 0, 0.03, 2 * halfL, seam);
    for (let z = -halfL + 3; z < halfL; z += 3) floorLine(ctx, 0, z, 2 * halfW, 0.03, seam);
    // 보행 통로 안전선 (#EAB308): 중앙 도크 구역 · 입구 작업 구역 · 양쪽 공방 구역
    floorFrame(ctx, 0, (L.exosuitDock.position[2] + L.titanDock.position[2]) / 2, L.titanDock.widthMeters + 2.4, L.titanDock.position[2] - L.exosuitDock.position[2] + L.titanDock.depthMeters + 4.4);
    floorFrame(ctx, 0, -halfL + 3.2, 2 * halfW - 2, 5.6);
    floorFrame(ctx, L.workshopRight.x - 0.6, 0, 5.2, 16.4);
    floorFrame(ctx, L.workshopLeft.x + 0.4, L.workshopLeft.benchZ, 5.2, 6.4);
  }

  // ───────── 벽 4면 + 지붕 (안쪽 = 산업 철판, 바깥쪽 = 콘크리트) ─────────
  // BoxGeometry 면 순서: +x, −x, +y, −y, +z, −z
  const s = m.structure;
  const c = m.concrete;
  box(ctx, [2 * halfW + 2 * t, H, t], [0, H / 2, -halfL - t / 2], { material: [c, c, c, c, s, c], name: 'EntranceWall' });
  box(ctx, [2 * halfW + 2 * t, H, t], [0, H / 2, halfL + t / 2], { material: [c, c, c, c, c, s], name: 'BackWall' });
  box(ctx, [t, H, 2 * halfL], [-halfW - t / 2, H / 2, 0], { material: [s, c, c, c, c, c], name: 'LeftWall' });
  box(ctx, [t, H, 2 * halfL], [halfW + t / 2, H / 2, 0], { material: [c, s, c, c, c, c], name: 'RightWall' });
  box(ctx, [2 * halfW + 2 * t, roofT, 2 * halfL + 2 * t], [0, H + roofT / 2, 0], { material: [c, c, c, s, c, c], name: 'Roof' });

  // 벽 기둥 리브 (5m 간격) — 수직 스케일을 읽게 한다
  for (let z = -halfL + 5; z < halfL; z += 5) {
    for (const side of [-1, 1]) box(ctx, [0.35, H, 0.5], [side * (halfW - 0.175), H / 2, z], { material: m.darkSteel });
  }
  for (let x = -halfW + 4; x < halfW; x += 4) {
    if (Math.abs(x) < L.giantBlastDoor.widthMeters / 2 + 0.8) continue;
    box(ctx, [0.5, H, 0.35], [x, H / 2, -halfL + 0.175], { material: m.darkSteel });
    box(ctx, [0.5, H, 0.35], [x, H / 2, halfL - 0.175], { material: m.darkSteel });
  }

  // 천장 LED 패널 (#F0F8FF)
  if (ctx.visuals) {
    for (const x of [-7, 0, 7]) {
      for (let z = -12; z <= 12; z += 6) box(ctx, [2.6, 0.08, 0.5], [x, H - 0.1, z], { material: m.coldLed, collider: 'none' });
    }
  }
  const workLights: THREE.PointLight[] = [];
  if (ctx.visuals) {
    for (const [x, z] of [[-6.5, -8], [6.5, -8], [-6.5, 7], [6.5, 7]] as const) {
      const light = new THREE.PointLight(PALETTE.coldWhite, cfg.lighting.workLightIntensity, 30, 1.6);
      light.position.set(x, H - 2.2, z);
      light.name = 'HangarWorkLight';
      ctx.root.add(light);
      workLights.push(light);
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
    const hookMesh = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 8, 16, Math.PI * 1.4), m.steel);
    hookMesh.position.set(0, -0.75, 0);
    hookMesh.rotation.z = Math.PI * 0.8;
    hook.add(hookMesh);
    cables = [-0.2, 0.2].map((x) => {
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 6), m.darkSteel);
      cable.position.set(x, 0, 0);
      trolley!.add(cable);
      return cable;
    });
  }

  // ───────── 입구 벽: 초대형 경계선 방폭문 (3단계, 8 × 9m) ─────────
  const gd = L.giantBlastDoor;
  const doorZ = -halfL + 0.2;
  box(ctx, [gd.widthMeters, gd.heightMeters, 0.36], [0, gd.heightMeters / 2, doorZ], { material: m.steel, name: 'GiantBlastDoor' });
  if (ctx.visuals) {
    const frame = 0.45;
    box(ctx, [gd.widthMeters + 2 * frame, frame, 0.46], [0, gd.heightMeters + frame / 2, doorZ], { material: m.hazard, collider: 'none' });
    for (const side of [-1, 1]) box(ctx, [frame, gd.heightMeters, 0.46], [side * (gd.widthMeters / 2 + frame / 2), gd.heightMeters / 2, doorZ], { material: m.hazard, collider: 'none' });
    // 문 분할선 + 대각 보강재
    box(ctx, [0.08, gd.heightMeters, 0.4], [0, gd.heightMeters / 2, doorZ + 0.02], { material: m.darkSteel, collider: 'none' });
    for (let y = 1.5; y < gd.heightMeters; y += 2.2) box(ctx, [gd.widthMeters - 0.3, 0.16, 0.4], [0, y, doorZ + 0.02], { material: m.darkSteel, collider: 'none' });
    for (const side of [-1, 1]) {
      const led = box(ctx, [0.3, 0.3, 0.1], [side * (gd.widthMeters / 2 - 0.4), gd.heightMeters - 0.45, doorZ + 0.24], { material: m.lockedLed, collider: 'none' }).mesh;
      if (led) led.name = 'GiantDoorLockLed';
    }
    signPanel(ctx, [
      { text: 'LOCKED — TITAN-CLASS EXIT', color: PALETTE.locked, size: 0.32 },
      { text: '3단계 경계선 방폭문', color: '#F0F8FF', size: 0.22 },
    ], 4.4, 0.9, [0, gd.heightMeters + 1.3, -halfL + 0.06], 0, { border: PALETTE.locked, emissive: 0.8 });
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

  // ───────── 좌측 2층 에어락 방폭문 (2단계 인간 중형) ─────────
  const ad = L.airlockDoor;
  const airlockCollider = box(ctx, [0.3, ad.heightMeters, ad.widthMeters], [-halfW + 0.15, catY + ad.heightMeters / 2, ad.z], { material: m.steel, collider: 'fixture', name: 'AirlockBlastDoor' }).collider!;
  if (ctx.visuals) {
    box(ctx, [0.36, 0.3, ad.widthMeters + 0.6], [-halfW + 0.18, catY + ad.heightMeters + 0.15, ad.z], { material: m.hazard, collider: 'none' });
    for (const side of [-1, 1]) box(ctx, [0.36, ad.heightMeters, 0.3], [-halfW + 0.18, catY + ad.heightMeters / 2, ad.z + side * (ad.widthMeters / 2 + 0.15)], { material: m.hazard, collider: 'none' });
    // 원형 압력 바퀴 + 잠금 LED 띠
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 8, 24), m.darkSteel);
    wheel.position.set(-halfW + 0.36, catY + ad.heightMeters * 0.5, ad.z);
    wheel.rotation.y = Math.PI / 2;
    ctx.root.add(wheel);
    box(ctx, [0.08, 0.12, ad.widthMeters], [-halfW + 0.34, catY + ad.heightMeters - 0.2, ad.z], { material: m.lockedLed, collider: 'none', name: 'AirlockLockLed' });
    signPanel(ctx, [
      { text: 'LOCKED — EXOSUIT REQUIRED', color: PALETTE.locked, size: 0.3 },
      { text: '2단계 에어락 · 엑소슈트 탑승 후 개방', color: '#F0F8FF', size: 0.2 },
    ], 3.0, 0.72, [-halfW + 0.33, catY + ad.heightMeters + 0.75, ad.z], Math.PI / 2, { border: PALETTE.locked, emissive: 0.85 });
  }
  const airlock: IInteractable = {
    diegeticPromptText: '[E] 에어락 방폭문 — LOCKED · EXOSUIT REQUIRED',
    canInteract: true,
    onFocusEnter: () => undefined,
    onFocusExit: () => undefined,
    interact: (_c: InteractionContext) => bus.publish('BunkerNotice', { text: '에어락 잠김 — 엑소슈트를 완성해 탑승해야 열립니다', tone: 'warn' }),
  };
  ctx.registerInteractable(airlockCollider, airlock);

  // ───────── 바닥 드론 회수 해치 + 승강 챔버 ─────────
  const leafPivots: THREE.Object3D[] = [];
  let hatchLed: THREE.MeshStandardMaterial | null = null;
  if (ctx.visuals) {
    const depth = L.droneHatch.liftDepthMeters;
    // 승강 챔버 (바닥 아래 공동)
    for (const [w, dd, x, z] of [[hs, 0.1, hx, hz - hs / 2], [hs, 0.1, hx, hz + hs / 2], [0.1, hs, hx - hs / 2, hz], [0.1, hs, hx + hs / 2, hz]] as const) {
      box(ctx, [w, depth, dd], [x, -depth / 2, z], { material: m.darkSteel, collider: 'none' });
    }
    box(ctx, [hs - 0.1, 0.1, hs - 0.1], [hx, -depth + 0.05, hz], { material: m.grate, collider: 'none', name: 'DroneLiftPlatform' });
    hatchLed = m.cyanLed.clone();
    for (const [w, dd, x, z] of [[hs + 0.3, 0.08, hx, hz - hs / 2 - 0.15], [hs + 0.3, 0.08, hx, hz + hs / 2 + 0.15], [0.08, hs + 0.3, hx - hs / 2 - 0.15, hz], [0.08, hs + 0.3, hx + hs / 2 + 0.15, hz]] as const) {
      box(ctx, [w, 0.03, dd], [x, 0.015, z], { material: hatchLed, collider: 'none' });
    }
    floorFrame(ctx, hx, hz, hs + 0.8, hs + 0.8, 0.22, m.hazard);
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(hx + side * (hs / 2), -0.03, hz);
      pivot.name = 'DroneHatchLeafPivot';
      ctx.root.add(pivot);
      box(ctx, [hs / 2, 0.06, hs], [-side * (hs / 4), 0, 0], { material: m.hazard, collider: 'none', parent: pivot });
      leafPivots.push(pivot);
    }
    signPanel(ctx, [{ text: 'DRONE LIFT', color: PALETTE.cyan, size: 0.4 }, { text: '드론 회수 해치', color: '#F0F8FF', size: 0.3 }], 1.2, 0.4, [hx + hs / 2 + 0.6, 0.012, hz], 0, { emissive: 0.5 })?.rotateX(-Math.PI / 2);
  }
  // 해치 모서리 볼라드 (사람이 해치 위로 바로 걸어 들지 않게)
  for (const sx of [-1, 1]) for (const szz of [-1, 1]) box(ctx, [0.16, 0.9, 0.16], [hx + sx * (hs / 2 + 0.5), 0.45, hz + szz * (hs / 2 + 0.5)], { material: m.stripe });
  const hatch = new HangarHatchAnimator(leafPivots, shutter, os.heightMeters * 0.96, hatchLed);
  hatch.snap(false);

  return {
    hatch,
    workLights,
    airlock,
    railings,
    stair: { steps: riserCount, riser, topX: stairTopX, z: sz },
    update: (dt, timeSec) => {
      hatch.update(dt, timeSec);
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
```

## 신규 — `src/Bunker/Hangar/HangarWorkshops.ts` (266줄)

```ts
/**
 * 좌우 공방 구역 + 입구 쪽 강화 단말기 프레임.
 * - 우측 2차 가공 공방 베이스: Step 6 설비 3종(고압 용광로·열에너지 추출기·화학 정제기) 받침대, 구리 전력 배선,
 *   바닥 자석 컨베이어 연결 소켓 3개(IAttachableConveyorSocket, 1단계에서는 미연결 상태 유지).
 * - 좌측 정밀 복원 구역: 상부 작업 스포트라이트 아래 유압 바이스·전원 클램프 거치대가 놓인 파츠 복원대 베이스
 *   (ICarryReceiver: 회수함에서 꺼낸 석화 파츠를 바이스에 물리면 ClampedOnBench).
 * - 다이제틱 강화 단말기 프레임 (Step 8 연동용 물리 콘솔).
 */
import * as THREE from 'three';
import type { IAttachableConveyorSocket } from '../../Core/Contracts/IAttachableConveyorSocket.ts';
import type { ICarryReceiver, ICarryableItem } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { PartLifecycleState, isBulkRawMaterial } from '../../Data/Enums/index.ts';
import type { RawMaterialType } from '../../Data/Enums/index.ts';
import type { PartProgressModel } from '../../Data/Models/PartProgressModel.ts';
import { FocusHighlighter, PALETTE, box, signPanel, strut } from './HangarKit.ts';
import type { HangarBuildContext } from './HangarKit.ts';

/** 바닥 플랜지형 자석 컨베이어 소켓 (2단계 자동화 확장 예약). */
export class ConveyorSocketFlange implements IAttachableConveyorSocket {
  readonly socketId: string;
  private feedId: string | null = null;
  private automationUnlocked = false;
  private readonly deposit: (type: RawMaterialType, amount: number) => void;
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
  readonly benchReceiver: ICarryReceiver;
  readonly terminal: IInteractable;
  readonly benchSpot: THREE.SpotLight | null;
  /** 바이스에 물린 파츠 아이템 id (없으면 null). */
  clampedItemId(): string | null;
  update(dt: number, timeSec: number): void;
}

export interface HangarWorkshopsDeps {
  readonly bus: GameEventBus;
  readonly parts: PartProgressModel;
  readonly depositToBin: (type: RawMaterialType, amount: number) => void;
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
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 8), m.steel);
        bolt.position.set(wr.x + sx * (ps / 2 - 0.25), 0.41, z + sz * (ps / 2 - 0.25));
        ctx.root.add(bolt);
      }
      box(ctx, [ps + 0.3, 0.02, 0.15], [wr.x, 0.01, z - ps / 2 - 0.2], { material: m.hazard, collider: 'none' });
      box(ctx, [ps + 0.3, 0.02, 0.15], [wr.x, 0.01, z + ps / 2 + 0.2], { material: m.hazard, collider: 'none' });
      // 구리 전력 배선: 벽 전원반 → 바닥 케이블 트레이 → 받침대 단자함
      const panelX = halfW - 0.2;
      box(ctx, [0.3, 1.2, 0.8], [panelX, 2.2, z], { material: m.darkSteel, collider: 'none', name: 'PowerPanel' });
      box(ctx, [0.05, 0.12, 0.12], [panelX - 0.17, 2.6, z + 0.25], { material: m.coldLed, collider: 'none' });
      for (const dz of [-0.16, 0, 0.16]) {
        strut(ctx, { x: panelX - 0.1, y: 1.6, z: z + dz }, { x: panelX - 0.1, y: 0.06, z: z + dz }, 0.035, m.copper);
        strut(ctx, { x: panelX - 0.1, y: 0.06, z: z + dz }, { x: wr.x + ps / 2 + 0.05, y: 0.06, z: z + dz }, 0.035, m.copper);
      }
      box(ctx, [0.4, 0.3, 0.6], [wr.x + ps / 2 - 0.25, 0.51, z], { material: m.steel, collider: 'none', name: 'PedestalJunctionBox' });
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
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.06, 6), m.darkSteel);
        bolt.position.set(wr.socketX + Math.cos(a) * 0.35, 0.1, z + Math.sin(a) * 0.35);
        ctx.root.add(bolt);
      }
      status = new THREE.MeshStandardMaterial({ color: '#3A4048', emissive: '#3A4048', roughness: 0.4, toneMapped: false });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 6, 24), status);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(wr.socketX, 0.09, z);
      ctx.root.add(ring);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 16), m.darkSteel);
      cap.position.set(wr.socketX, 0.1, z);
      ctx.root.add(cap);
    }
    sockets.push(new ConveyorSocketFlange(`ConveyorSocket_${bay.id}`, deps.depositToBin, status));
  });

  // ───────── 좌측 정밀 복원 구역: 파츠 복원대 베이스 ─────────
  const wl = L.workshopLeft;
  const [bw, bh, bd] = wl.benchSizeMeters;
  const benchX = wl.x;
  const benchZ = wl.benchZ;
  const bench = box(ctx, [bw, bh, bd], [benchX, bh / 2, benchZ], { material: m.darkSteel, collider: 'fixture', name: 'PartRestorationBench' });
  let vise: THREE.Group | null = null;
  if (ctx.visuals) {
    box(ctx, [bw + 0.06, 0.06, bd + 0.06], [benchX, bh + 0.03, benchZ], { material: m.steel, collider: 'none' });
    // 유압 바이스 (고정 턱 + 이동 턱 + 스크루)
    vise = new THREE.Group();
    vise.name = 'HydraulicVise';
    vise.position.set(benchX, bh + 0.06, benchZ);
    ctx.root.add(vise);
    box(ctx, [0.18, 0.34, 0.62], [-0.42, 0.17, 0], { material: m.stripe, collider: 'none', parent: vise });
    box(ctx, [0.18, 0.34, 0.62], [0.42, 0.17, 0], { material: m.stripe, collider: 'none', parent: vise, name: 'ViseMovingJaw' });
    strut(ctx, { x: 0.5, y: 0.17, z: 0 }, { x: 0.95, y: 0.17, z: 0 }, 0.035, m.steel, vise);
    box(ctx, [1.0, 0.08, 0.7], [0, 0.04, 0], { material: m.steel, collider: 'none', parent: vise });
    // 전원 클램프 거치대 (양쪽 집게 + 케이블)
    for (const side of [-1, 1]) {
      box(ctx, [0.12, 0.5, 0.12], [benchX + side * (bw / 2 - 0.12), bh + 0.25, benchZ - bd / 2 + 0.12], { material: m.steel, collider: 'none' });
      box(ctx, [0.2, 0.08, 0.14], [benchX + side * (bw / 2 - 0.12), bh + 0.52, benchZ - bd / 2 + 0.12], { material: side < 0 ? m.lockedLed : m.rubber, collider: 'none', name: 'PowerClampHolder' });
      strut(ctx, { x: benchX + side * (bw / 2 - 0.12), y: bh + 0.5, z: benchZ - bd / 2 + 0.12 }, { x: benchX + side * (bw / 2 + 0.1), y: 0.05, z: benchZ - bd / 2 - 0.3 }, 0.02, side < 0 ? m.copper : m.rubber);
    }
    // 상부 작업 스포트라이트 붐
    strut(ctx, { x: -halfW + 0.3, y: wl.spotHeightMeters, z: benchZ }, { x: benchX, y: wl.spotHeightMeters, z: benchZ }, 0.06, m.darkSteel);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 0.4, 14, 1, true), m.darkSteel);
    head.position.set(benchX, wl.spotHeightMeters - 0.2, benchZ);
    ctx.root.add(head);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.3, 18), m.coldLed);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(benchX, wl.spotHeightMeters - 0.41, benchZ);
    ctx.root.add(lens);
    signPanel(ctx, [
      { text: 'PART RESTORATION BENCH', color: PALETTE.cyan, size: 0.32 },
      { text: '파츠 복원대 · 석화 파츠를 바이스에 고정', color: '#F0F8FF', size: 0.22 },
    ], 2.4, 0.52, [-halfW + 0.02, 2.4, benchZ], Math.PI / 2, { border: PALETTE.cyan, emissive: 0.6 });
  }
  let benchSpot: THREE.SpotLight | null = null;
  if (ctx.visuals) {
    benchSpot = new THREE.SpotLight(PALETTE.coldWhite, cfg.lighting.benchSpotIntensity, 9, Math.PI / 7, 0.45, 1.4);
    benchSpot.position.set(benchX, wl.spotHeightMeters - 0.45, benchZ);
    benchSpot.target.position.set(benchX, bh, benchZ);
    benchSpot.name = 'RestorationBenchSpot';
    ctx.root.add(benchSpot, benchSpot.target);
  }
  const benchHighlight = new FocusHighlighter([bench.mesh], cfg.humanRig.interaction.focusEmissiveBoost);
  let clamped: ICarryableItem | null = null;
  const benchReceiver: ICarryReceiver = {
    receiverId: 'PartRestorationBench',
    canReceive: (item) => {
      if (clamped) return { ok: false, reason: '바이스에 이미 파츠가 물려 있습니다' };
      if (item.payload.kind !== 'CarryablePart') return { ok: false, reason: '복원대에는 석화 파츠만 고정합니다 (원석 바구니는 가공 설비로)' };
      if (item.payload.partState !== PartLifecycleState.InBunkerRecoveryBin) return { ok: false, reason: '이 파츠는 복원대에 고정할 수 없는 상태입니다' };
      return { ok: true, reason: '' };
    },
    receivePrompt: (item) => `[E] 파츠 복원대 바이스에 고정 — ${item.displayName}`,
    receive: (item) => {
      if (item.payload.kind !== 'CarryablePart') return false;
      if (!deps.parts.transition(item.payload.partId, PartLifecycleState.ClampedOnBench)) return false;
      item.onPlaced({ x: benchX + ctx.origin.x, y: bh + 0.1 + ctx.origin.y, z: benchZ + ctx.origin.z }, Math.PI / 2, 'fixed');
      clamped = item;
      deps.bus.publish('BunkerNotice', { text: `${item.displayName} — 복원대 바이스 고정 완료`, tone: 'info' });
      return true;
    },
  };
  const benchFocus: IInteractable = {
    get diegeticPromptText() {
      return clamped ? `파츠 복원대 — ${clamped.displayName} 고정됨` : '파츠 복원대 — 석화 파츠를 들고 오면 바이스에 고정';
    },
    canInteract: false,
    onFocusEnter: () => benchHighlight.set(true),
    onFocusExit: () => benchHighlight.set(false),
    interact: () => undefined,
  };
  if (bench.collider) ctx.registerInteractable(bench.collider, benchFocus, benchReceiver);

  // ───────── 다이제틱 강화 단말기 프레임 ─────────
  const [ux, , uz] = L.upgradeTerminal.position;
  const terminalBody = box(ctx, [1.3, 1.7, 0.55], [ux, 0.85, uz], { material: m.darkSteel, collider: 'fixture', name: 'UpgradeTerminalAnchor' });
  let terminalScreen: THREE.MeshStandardMaterial | null = null;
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
  const terminal: IInteractable = {
    diegeticPromptText: '[E] 다이제틱 강화 단말기 — 전원 대기',
    canInteract: true,
    onFocusEnter: () => terminalHighlight.set(true),
    onFocusExit: () => terminalHighlight.set(false),
    interact: () => deps.bus.publish('BunkerNotice', { text: '강화 단말기 전원 대기 중 — 가공 재화 공급 라인 연결 필요', tone: 'info' }),
  };
  if (terminalBody.collider) ctx.registerInteractable(terminalBody.collider, terminal);

  return {
    sockets,
    benchReceiver,
    terminal,
    benchSpot,
    clampedItemId: () => clamped?.itemId ?? null,
    update: (_dt, timeSec) => {
      if (terminalScreen) terminalScreen.emissiveIntensity = 0.12 + 0.06 * (0.5 + 0.5 * Math.sin(timeSec * 1.3));
      if (vise) vise.children[1]?.position.setX(clamped ? 0.3 : 0.42);
    },
  };
}
```

## 신규 — `src/Bunker/Interaction/BunkerHud.ts` (99줄)

```ts
/**
 * 벙커 인간 1인칭 조준점 + 다이제틱 라벨 (팝업 창 아님: 화면 중앙 조준점 바로 아래 한 줄).
 * EventBus만 구독한다: GameStateChanged(시점 정책), InteractionFocusChanged, CarrySlotChanged, BunkerNotice.
 * 정책 view가 'HumanFPS'일 때만 보인다 → 드론 FPV HUD(조준 레티클·열기 셰이더)와 절대 겹치지 않는다.
 */
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../Core/Events/Signal.ts';
import { GAME_STATE_POLICIES } from '../../Core/StateMachine/GameState.ts';
import type { GameState } from '../../Core/StateMachine/GameState.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;
const WARN = VolcanicPaletteTokens.HeatDangerOrange.hex.min;
const WHITE = VolcanicPaletteTokens.FacilityColdWhite.hex.min;
const NOTICE_SEC = 2.6;

export class BunkerHud {
  readonly root: HTMLDivElement;
  private readonly dot: HTMLDivElement;
  private readonly prompt: HTMLDivElement;
  private readonly notice: HTMLDivElement;
  private readonly carry: HTMLDivElement;
  private readonly unsubscribers: Unsubscribe[] = [];
  private noticeTimer = 0;
  private visibleByPolicy = false;

  constructor(parent: HTMLElement, bus: GameEventBus, initialState: GameState) {
    this.root = document.createElement('div');
    this.root.className = 'bunker-hud';
    Object.assign(this.root.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '6', font: '600 14px/1.4 Consolas, "D2Coding", "Malgun Gothic", monospace' } satisfies Partial<CSSStyleDeclaration>);
    this.dot = this.el(`position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:${WHITE};box-shadow:0 0 0 1px rgba(0,0,0,0.55);opacity:0.85`);
    this.prompt = this.el(`position:absolute;left:50%;top:calc(50% + 22px);transform:translateX(-50%);padding:3px 10px;white-space:nowrap;color:${WHITE};background:rgba(16,18,21,0.55);border-left:3px solid ${CYAN};letter-spacing:0.04em;display:none`);
    this.notice = this.el(`position:absolute;left:50%;top:calc(50% + 56px);transform:translateX(-50%);white-space:nowrap;font-size:13px;color:${WARN};text-shadow:0 1px 2px #000;opacity:0;transition:opacity 0.2s`);
    this.carry = this.el(`position:absolute;right:28px;bottom:26px;padding:6px 12px;color:${WHITE};background:rgba(16,18,21,0.5);border:1px solid rgba(240,248,255,0.25);font-size:13px;display:none`);
    this.root.append(this.dot, this.prompt, this.notice, this.carry);
    parent.appendChild(this.root);

    this.applyPolicy(initialState);
    this.unsubscribers.push(
      bus.subscribe('GameStateChanged', (e) => this.applyPolicy(e.current)),
      bus.subscribe('InteractionFocusChanged', (e) => {
        if (!e.prompt) {
          this.prompt.style.display = 'none';
          this.dot.style.background = WHITE;
          return;
        }
        this.prompt.textContent = e.prompt;
        this.prompt.style.display = '';
        this.prompt.style.borderLeftColor = e.blocked ? WARN : CYAN;
        this.prompt.style.color = e.blocked ? '#FFD2BF' : WHITE;
        this.dot.style.background = e.blocked ? WARN : CYAN;
      }),
      bus.subscribe('CarrySlotChanged', (e) => {
        this.carry.style.display = e.label ? '' : 'none';
        this.carry.textContent = e.label ? `양손 운반: ${e.label}   [G] 내려놓기` : '';
      }),
      bus.subscribe('BunkerNotice', (e) => {
        this.notice.textContent = e.text;
        this.notice.style.color = e.tone === 'warn' ? WARN : CYAN;
        this.notice.style.opacity = '1';
        this.noticeTimer = NOTICE_SEC;
      }),
    );
  }

  get isVisible(): boolean {
    return this.visibleByPolicy;
  }

  get promptText(): string | null {
    return this.prompt.style.display === 'none' ? null : this.prompt.textContent;
  }

  get noticeText(): string {
    return this.noticeTimer > 0 ? this.notice.textContent ?? '' : '';
  }

  update(dt: number): void {
    if (this.noticeTimer <= 0) return;
    this.noticeTimer -= dt;
    if (this.noticeTimer <= 0) this.notice.style.opacity = '0';
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.root.remove();
  }

  private applyPolicy(state: GameState): void {
    this.visibleByPolicy = GAME_STATE_POLICIES[state].view === 'HumanFPS';
    this.root.style.display = this.visibleByPolicy ? '' : 'none';
  }

  private el(css: string): HTMLDivElement {
    const d = document.createElement('div');
    d.style.cssText = css;
    return d;
  }
}
```

## 신규 — `src/Bunker/Interaction/BunkerInteractionController.ts` (172줄)

```ts
/**
 * 벙커 1인칭 시선 상호작용 (BUNKER_FPS 상태에서만).
 * - 매 프레임 눈 위치에서 시선 방향으로 반지름 raycastRadiusMeters 구(sphere)를 reachMeters까지 쏜다 (Rapier castShape).
 *   벽·바닥(World)도 질의 대상이라 벽 너머 설비는 잡히지 않는다.
 * - 맞은 콜라이더가 등록소에 있으면 포커스: 설비 onFocusEnter(하이라이트) + 조준점 아래 다이제틱 라벨(InteractionFocusChanged).
 * - E / 좌클릭: 맨손이면 물체 집기 또는 설비 Interact, 양손이 차 있으면 설비(받는 곳)에 놓기.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { InteractionContext } from '../../Core/Contracts/HarvestTypes.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { QUERY_HUMAN_SIGHT } from '../../Core/Physics/CollisionGroups.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { HumanRigConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import { RigStage } from '../../Data/Enums/index.ts';
import type { CarrySlotController } from '../Carry/CarrySlotController.ts';
import type { InteractionEntry, InteractionRegistry } from './InteractionRegistry.ts';

export interface SightSource {
  eyeRay(outOrigin: THREE.Vector3, outForward: THREE.Vector3): void;
  readonly physicsCollider: RAPIER.Collider | null;
  readonly isActive: boolean;
}

export interface BunkerInteractionOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly config: HumanRigConfig;
  readonly registry: InteractionRegistry;
  readonly carry: CarrySlotController;
  readonly sight: SightSource;
}

export interface FocusInfo {
  readonly entry: InteractionEntry | null;
  readonly prompt: string | null;
  readonly blocked: boolean;
  readonly distance: number;
}

export class BunkerInteractionController {
  private readonly o: BunkerInteractionOptions;
  private readonly ball: RAPIER.Ball;
  private focused: InteractionEntry | null = null;
  private focusDistance = Infinity;
  private lastPrompt: string | null = null;
  private lastBlocked = false;
  private readonly origin = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly identity = { x: 0, y: 0, z: 0, w: 1 };
  private timeSec = 0;

  constructor(options: BunkerInteractionOptions) {
    this.o = options;
    this.ball = new options.rapier.Ball(options.config.interaction.raycastRadiusMeters);
  }

  get focus(): FocusInfo {
    const p = this.promptFor(this.focused);
    return { entry: this.focused, prompt: p.prompt, blocked: p.blocked, distance: this.focusDistance };
  }

  /** 매 렌더 프레임 (물리 스텝 뒤). */
  update(dt: number): void {
    this.timeSec += dt;
    const enabled = this.o.gsm.current === GameState.BUNKER_FPS && this.o.sight.isActive;
    const hit = enabled ? this.probe() : null;
    this.setFocus(hit?.entry ?? null, hit?.distance ?? Infinity);
    this.publishIfChanged();
  }

  /** 시선 구 투사 (검증용으로도 쓴다). */
  probe(): { entry: InteractionEntry | null; distance: number; collider: RAPIER.Collider } | null {
    const R = this.o.rapier;
    this.o.sight.eyeRay(this.origin, this.forward);
    const hit = this.o.world.castShape(
      this.origin,
      this.identity,
      this.forward,
      this.ball,
      0,
      this.o.config.interaction.reachMeters,
      true,
      R.QueryFilterFlags.EXCLUDE_SENSORS,
      QUERY_HUMAN_SIGHT,
      this.o.sight.physicsCollider ?? undefined,
    );
    if (!hit) return null;
    const entry = this.o.registry.lookup(hit.collider.handle);
    return { entry, distance: hit.time_of_impact, collider: hit.collider };
  }

  /** E 키 / 좌클릭. 무엇을 했는지 돌려준다 (검증용). */
  press(): 'none' | 'pickup' | 'place' | 'interact' | 'denied' {
    if (this.o.gsm.current !== GameState.BUNKER_FPS) return 'none';
    const entry = this.focused;
    const carry = this.o.carry;
    if (!entry) return 'none';
    if (entry.kind === 'carryable') {
      return carry.pickUp(entry.item) ? 'pickup' : 'denied';
    }
    if (carry.isHoldingItem && entry.receiver) {
      return carry.placeInto(entry.receiver) ? 'place' : 'denied';
    }
    if (!entry.target.canInteract && !carry.isHoldingItem) return 'none';
    entry.target.interact(this.context());
    return 'interact';
  }

  /** 상태 전환 등으로 포커스를 강제로 비운다. */
  clearFocus(): void {
    this.setFocus(null, Infinity);
    this.publishIfChanged();
  }

  private context(): InteractionContext {
    return {
      actorStage: RigStage.HumanBunker,
      inputKind: 'press',
      timestampSec: this.timeSec,
      rayOrigin: { x: this.origin.x, y: this.origin.y, z: this.origin.z },
      rayDirection: { x: this.forward.x, y: this.forward.y, z: this.forward.z },
    };
  }

  private setFocus(entry: InteractionEntry | null, distance: number): void {
    this.focusDistance = distance;
    if (entry === this.focused || (entry && this.focused && entry.id === this.focused.id)) return;
    this.exit(this.focused);
    this.focused = entry;
    this.enter(entry);
  }

  private enter(entry: InteractionEntry | null): void {
    if (!entry) return;
    if (entry.kind === 'fixture') entry.target.onFocusEnter();
    else entry.item.setHighlight(true);
  }

  private exit(entry: InteractionEntry | null): void {
    if (!entry) return;
    if (entry.kind === 'fixture') entry.target.onFocusExit();
    else if (!entry.item.isDisposed) entry.item.setHighlight(false);
  }

  /** 포커스 대상과 손 상태에 따른 다이제틱 라벨. */
  private promptFor(entry: InteractionEntry | null): { prompt: string | null; blocked: boolean } {
    if (!entry) return { prompt: null, blocked: false };
    const carry = this.o.carry;
    if (entry.kind === 'carryable') {
      const check = carry.canPickUp(entry.item);
      return check.ok ? { prompt: entry.item.pickupPrompt, blocked: false } : { prompt: `${entry.item.displayName} — ${check.reason}`, blocked: true };
    }
    const held = carry.heldItem;
    if (held && entry.receiver) {
      const check = entry.receiver.canReceive(held);
      return check.ok ? { prompt: entry.receiver.receivePrompt(held), blocked: false } : { prompt: check.reason, blocked: true };
    }
    return { prompt: entry.target.diegeticPromptText, blocked: !entry.target.canInteract };
  }

  private publishIfChanged(): void {
    const { prompt, blocked } = this.promptFor(this.focused);
    if (prompt === this.lastPrompt && blocked === this.lastBlocked) return;
    this.lastPrompt = prompt;
    this.lastBlocked = blocked;
    this.o.bus.publish('InteractionFocusChanged', { targetId: this.focused?.id ?? null, prompt, blocked });
  }
}
```

## 신규 — `src/Bunker/Interaction/InteractionRegistry.ts` (36줄)

```ts
/**
 * 시선 상호작용 등록소: Rapier 콜라이더 handle → 상호작용 대상.
 * 한 콜라이더는 고정 설비(IInteractable, 선택적으로 ICarryReceiver)이거나 운반 물체(CarryProp)다.
 */
import type { ICarryReceiver } from '../../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { CarryProp } from '../Carry/CarryProp.ts';

export type InteractionEntry =
  | { readonly kind: 'fixture'; readonly id: string; readonly target: IInteractable; readonly receiver: ICarryReceiver | null }
  | { readonly kind: 'carryable'; readonly id: string; readonly item: CarryProp };

export class InteractionRegistry {
  private readonly entries = new Map<number, InteractionEntry>();
  private fixtureSerial = 0;

  registerFixture(colliderHandle: number, target: IInteractable, receiver: ICarryReceiver | null = null, id?: string): void {
    this.entries.set(colliderHandle, { kind: 'fixture', id: id ?? receiver?.receiverId ?? `Fixture_${++this.fixtureSerial}`, target, receiver });
  }

  registerCarryable(item: CarryProp): void {
    this.entries.set(item.colliderHandle, { kind: 'carryable', id: item.itemId, item });
  }

  unregister(colliderHandle: number): void {
    this.entries.delete(colliderHandle);
  }

  lookup(colliderHandle: number): InteractionEntry | null {
    return this.entries.get(colliderHandle) ?? null;
  }

  get size(): number {
    return this.entries.size;
  }
}
```

## 신규 — `src/Bunker/Recovery/BunkerRecoveryBin.ts` (295줄)

```ts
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

    // ── 열린 바구니 몸체 (바닥판 + 4벽, 모두 물리 콜라이더) ──
    const floor = box(ctx, [w, floorT, d], [bx, floorT / 2, bz], { material: m.darkSteel, collider: 'fixture', name: 'RecoveryBinFloor' });
    const walls = [
      box(ctx, [w, h, wall], [bx, h / 2, bz - d / 2 + wall / 2], { material: m.steel, collider: 'fixture', name: 'RecoveryBinWall' }),
      box(ctx, [w, h, wall], [bx, h / 2, bz + d / 2 - wall / 2], { material: m.steel, collider: 'fixture', name: 'RecoveryBinWall' }),
      box(ctx, [wall, h, d], [bx - w / 2 + wall / 2, h / 2, bz], { material: m.steel, collider: 'fixture', name: 'RecoveryBinWall' }),
      box(ctx, [wall, h, d], [bx + w / 2 - wall / 2, h / 2, bz], { material: m.steel, collider: 'fixture', name: 'RecoveryBinWall' }),
    ];
    if (ctx.visuals) {
      box(ctx, [w + 0.04, 0.05, wall + 0.02], [bx, h, bz - d / 2 + wall / 2], { material: m.hazard, collider: 'none' });
      box(ctx, [w + 0.04, 0.05, wall + 0.02], [bx, h, bz + d / 2 - wall / 2], { material: m.hazard, collider: 'none' });
      // 해치 쪽에서 내려오는 이송 슈트 (드론 회수 → 회수함)
      const [hx, , hz] = cfg.layout.droneHatch.position;
      const chute = box(ctx, [0.7, 0.06, Math.hypot(bx - hx, bz - hz) - 0.6], [(bx + hx) / 2 + 0.3, h + 0.35, (bz + hz) / 2], { material: m.grate, collider: 'none', name: 'RecoveryChute' }).mesh;
      if (chute) chute.rotation.y = Math.atan2(bx - hx, bz - hz);
      signPanel(ctx, [
        { text: 'RECOVERY BIN', color: PALETTE.cyan, size: 0.42 },
        { text: '드론 회수함 · 귀환물 자동 이송', color: '#F0F8FF', size: 0.3 },
      ], 1.3, 0.34, [bx, h * 0.55, bz - d / 2 - 0.005], Math.PI, { border: PALETTE.cyan, emissive: 0.65 });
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
```

## 신규 — `src/Bunker/ViewLayers.ts` (26줄)

```ts
/**
 * 시점 레이어 격리 규칙 (한 곳에서만 정한다): 기체가 바뀌면 이전 기체의 화면 요소가 남지 않아야 한다.
 * - 드론 FPV 피드 셰이더(열기·스캔라인·동기화 글리치)와 치즐 뷰모델: 드론이 활성일 때만.
 * - 드론 FPV HUD(조준 레티클·게이지): 상태 정책 view가 DroneFPV일 때만 (FpvHud 자체 규칙과 같음).
 * - 벙커 조준점·라벨: 상태 정책 view가 HumanFPS일 때만 (BunkerHud 자체 규칙과 같음).
 * main.ts 렌더 루프와 Step 5 검증기가 같은 함수를 쓴다.
 */
import { GAME_STATE_POLICIES } from '../Core/StateMachine/GameState.ts';
import type { GameState } from '../Core/StateMachine/GameState.ts';

export interface ViewLayers {
  readonly fpvFeedPass: boolean;
  readonly droneViewmodel: boolean;
  readonly fpvHud: boolean;
  readonly bunkerHud: boolean;
}

export function resolveViewLayers(state: GameState, droneActive: boolean): ViewLayers {
  const view = GAME_STATE_POLICIES[state].view;
  return {
    fpvFeedPass: droneActive,
    droneViewmodel: droneActive,
    fpvHud: view === 'DroneFPV',
    bunkerHud: view === 'HumanFPS',
  };
}
```

## 신규 — `src/Core/Contracts/ICarryableItem.ts` (40줄)

```ts
import type { Object3D } from 'three';
import type { ExosuitPartId, PartLifecycleState, RawMaterialType } from '../../Data/Enums/index.ts';

/** Step 5: 1인칭 양손 운반 대상 종류. */
export type CarryKind = 'RawMaterialCrate' | 'CarryablePart';

/** 운반 물체가 담고 있는 실물 데이터 (바구니 = 원자재 묶음, 파츠 = 석화/복원 파츠). */
export type CarryPayload =
  | { readonly kind: 'RawMaterialCrate'; readonly material: RawMaterialType; readonly units: number }
  | { readonly kind: 'CarryablePart'; readonly partId: ExosuitPartId; readonly partState: PartLifecycleState };

/**
 * 1인칭 양손 운반 계약 (팝업 인벤토리 대신 물리 오브젝트를 직접 들고 옮긴다).
 * 운반 슬롯(CarrySlotController)이 집기·내려놓기 수명주기를 호출한다.
 */
export interface ICarryableItem {
  readonly itemId: string;
  readonly carryKind: CarryKind;
  readonly displayName: string;
  readonly payload: CarryPayload;
  readonly isCarried: boolean;
  /** 손에 들렸을 때 1인칭 앵커에 붙일 시각 메시. */
  readonly visual: Object3D;
  /** 물리 강체를 끄고 손으로 옮겨질 준비를 한다. */
  onPickedUp(): void;
  /** 월드의 지정 위치에 다시 내려놓는다 (물리 강체 재활성). */
  onPlaced(position: { x: number; y: number; z: number }, yawRad: number, settle: 'dynamic' | 'fixed'): void;
}

/**
 * 운반 물체를 받는 설비 (회수함·복원대·도크 슬롯·Step 6 설비 투입구).
 * 받을 수 없으면 reason에 다이제틱 안내 문구를 돌려준다.
 */
export interface ICarryReceiver {
  readonly receiverId: string;
  canReceive(item: ICarryableItem): { readonly ok: boolean; readonly reason: string };
  receive(item: ICarryableItem): boolean;
  /** 포커스 라벨: 예 "[E] 회수함에 되돌려 놓기". */
  receivePrompt(item: ICarryableItem): string;
}
```

## 신규 — `src/Data/Configs/BunkerHangarConfig.ts` (425줄)

```ts
/**
 * Step 5 개방형 수직 격납고 벙커 + 인간(1.8m) 1인칭 리그 + 콘솔 시점 전환 설정.
 * 좌표: layout.* 는 벙커 로컬(원점 = BunkerOrigin = 월드 bunkerOriginOffset, 입구 벽 z_local = −length/2).
 * 외부 탐사 설정(exterior_zones.config.json)과 맞물리는 값(입구 벽 위치·지붕 안테나 높이·벙커 폭)은 여기서 교차 검증한다.
 */
import { RigStage } from '../Enums/index.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadExteriorZonesConfig } from './ExteriorZonesConfig.ts';
import type { ExteriorZonesConfig } from './ExteriorZonesConfig.ts';
import rawHangar from './bunker_hangar.config.json' with { type: 'json' };

export type Vec3Tuple = readonly [number, number, number];

export interface HumanRigConfig {
  readonly rigStage: RigStage;
  readonly eyeHeightMeters: number;
  readonly collider: {
    readonly capsuleHalfHeight: number;
    readonly capsuleRadius: number;
    readonly maxStepHeight: number;
    readonly maxSlopeAngleDeg: number;
    readonly skinOffset: number;
    readonly snapToGroundDistance: number;
    readonly autostepMinWidth: number;
  };
  readonly movement: {
    readonly walkSpeed: number;
    readonly sprintSpeed: number;
    readonly accelLambda: number;
    readonly decelLambda: number;
    readonly gravity: number;
  };
  readonly camera: {
    readonly fovDeg: number;
    readonly mouseSensitivity: number;
    readonly minPitchDeg: number;
    readonly maxPitchDeg: number;
    readonly footstepBobFreqHz: number;
    readonly footstepBobAmpMeters: number;
    readonly stepHeightDampingLambda: number;
  };
  readonly interaction: {
    readonly reachMeters: number;
    readonly raycastRadiusMeters: number;
    readonly focusEmissiveBoost: number;
  };
  readonly carryAnchor: {
    readonly localOffset: Vec3Tuple;
    readonly swayPosAmount: number;
    readonly swayDampingLambda: number;
    readonly pickupLiftDurationSec: number;
    readonly dropForwardMeters: number;
    readonly dropMinForwardMeters: number;
  };
}

export interface HangarDimensions {
  readonly widthMeters: number;
  readonly lengthMeters: number;
  readonly ceilingHeightMeters: number;
  readonly catwalkHeightMeters: number;
  readonly bunkerOriginOffset: Vec3Tuple;
  readonly wallThicknessMeters: number;
  readonly roofThicknessMeters: number;
  readonly catwalkWidthMeters: number;
  readonly railingHeightMeters: number;
  readonly stairRiserMeters: number;
  readonly stairTreadMeters: number;
  readonly stairWidthMeters: number;
  readonly craneRailHeightMeters: number;
}

export interface ConsoleTransitionConfig {
  readonly zoomDurationSec: number;
  readonly syncStaticDurationSec: number;
  readonly hatchOpenDurationSec: number;
  readonly consoleCameraOffset: Vec3Tuple;
  readonly zoomFovDeg: number;
}

export interface PoseConfig {
  readonly position: Vec3Tuple;
  readonly yawDeg: number;
  readonly pitchDeg: number;
}

export interface HangarLayoutConfig {
  readonly startPose: PoseConfig;
  readonly droneHatch: { readonly position: Vec3Tuple; readonly sizeMeters: number; readonly liftDepthMeters: number };
  readonly outerShutter: { readonly widthMeters: number; readonly heightMeters: number };
  readonly giantBlastDoor: { readonly widthMeters: number; readonly heightMeters: number };
  readonly airlockDoor: { readonly z: number; readonly widthMeters: number; readonly heightMeters: number };
  readonly console: { readonly position: Vec3Tuple; readonly yawDeg: number; readonly deskHeightMeters: number; readonly standDistanceMeters: number };
  readonly upgradeTerminal: { readonly position: Vec3Tuple };
  readonly recoveryBin: {
    readonly position: Vec3Tuple;
    readonly sizeMeters: Vec3Tuple;
    readonly slotColumns: number;
    readonly slotRows: number;
    readonly layers: number;
    readonly overflowStart: Vec3Tuple;
    readonly overflowStepMeters: number;
    readonly overflowColumns: number;
  };
  readonly exosuitDock: { readonly position: Vec3Tuple; readonly platformSizeMeters: number; readonly frameHeightMeters: number; readonly leverOffset: Vec3Tuple };
  readonly titanDock: { readonly position: Vec3Tuple; readonly heightMeters: number; readonly widthMeters: number; readonly depthMeters: number };
  readonly workshopRight: { readonly x: number; readonly pedestalZ: readonly number[]; readonly pedestalSizeMeters: number; readonly socketX: number };
  readonly workshopLeft: { readonly x: number; readonly benchZ: number; readonly benchSizeMeters: Vec3Tuple; readonly spotHeightMeters: number };
  readonly backStair: { readonly z: number; readonly startX: number };
  readonly gantryBridgeZ: number;
}

export interface CarryItemsConfig {
  readonly crateCapacityUnits: number;
  readonly crateSizeMeters: Vec3Tuple;
  readonly partChunkSizeMeters: Vec3Tuple;
  readonly crateMassKg: number;
  readonly partMassKg: number;
  readonly spawnDropHeightMeters: number;
  readonly linearDamping: number;
  readonly angularDamping: number;
}

export interface HangarLightingConfig {
  readonly bunkerHemisphereIntensity: number;
  readonly bunkerSunIntensity: number;
  readonly exteriorHemisphereIntensity: number;
  readonly exteriorSunIntensity: number;
  readonly workLightIntensity: number;
  readonly benchSpotIntensity: number;
  readonly lightingBlendLambda: number;
  /** 금속 PBR 반사용 실내 환경맵(RoomEnvironment) 세기: 벙커 안 / 외부. */
  readonly bunkerEnvironmentIntensity: number;
  readonly exteriorEnvironmentIntensity: number;
}

export interface HangarAudioConfig {
  readonly footstepGain: number;
  readonly pickupGain: number;
  readonly hatchGain: number;
  readonly syncGain: number;
  readonly denyGain: number;
}

export interface BunkerHangarConfig {
  readonly humanRig: HumanRigConfig;
  readonly hangarDimensions: HangarDimensions;
  readonly consoleTransition: ConsoleTransitionConfig;
  readonly layout: HangarLayoutConfig;
  readonly items: CarryItemsConfig;
  readonly lighting: HangarLightingConfig;
  readonly audio: HangarAudioConfig;
}

export function parseBunkerHangarConfig(raw: unknown, exterior: ExteriorZonesConfig = loadExteriorZonesConfig()): BunkerHangarConfig {
  const v = new ConfigValidator();
  const r = v.section(raw as never, '');
  const vec3 = (value: unknown, path: string): Vec3Tuple => {
    const arr = v.array(value as never, path);
    if (arr.length !== 3) v.issues.push(`${path}: [x, y, z] 3개 숫자여야 합니다`);
    return [v.number(arr[0], `${path}[0]`), v.number(arr[1], `${path}[1]`), v.number(arr[2], `${path}[2]`)];
  };
  const pos = (value: unknown, path: string) => v.positive(value as never, path);
  const sec = (value: unknown, path: string) => v.number(value as never, path, 0.01, 30);

  // ── 인간 리그 ──
  const h = v.section(r.humanRig, 'humanRig');
  const hc = v.section(h.collider, 'humanRig.collider');
  const hm = v.section(h.movement, 'humanRig.movement');
  const hcam = v.section(h.camera, 'humanRig.camera');
  const hi = v.section(h.interaction, 'humanRig.interaction');
  const ha = v.section(h.carryAnchor, 'humanRig.carryAnchor');
  const rigStage = v.literal(h.rigStage, 'humanRig.rigStage', RigStage.HumanBunker) as RigStage;
  const humanRig: HumanRigConfig = {
    rigStage,
    eyeHeightMeters: v.number(h.eyeHeightMeters, 'humanRig.eyeHeightMeters', 1.0, 2.5),
    collider: {
      capsuleHalfHeight: pos(hc.capsuleHalfHeight, 'humanRig.collider.capsuleHalfHeight'),
      capsuleRadius: pos(hc.capsuleRadius, 'humanRig.collider.capsuleRadius'),
      maxStepHeight: v.number(hc.maxStepHeight, 'humanRig.collider.maxStepHeight', 0, 1),
      maxSlopeAngleDeg: v.number(hc.maxSlopeAngleDeg, 'humanRig.collider.maxSlopeAngleDeg', 0, 89),
      skinOffset: v.number(hc.skinOffset, 'humanRig.collider.skinOffset', 0.001, 0.2),
      snapToGroundDistance: v.number(hc.snapToGroundDistance, 'humanRig.collider.snapToGroundDistance', 0, 1),
      autostepMinWidth: v.number(hc.autostepMinWidth, 'humanRig.collider.autostepMinWidth', 0, 1),
    },
    movement: {
      walkSpeed: pos(hm.walkSpeed, 'humanRig.movement.walkSpeed'),
      sprintSpeed: pos(hm.sprintSpeed, 'humanRig.movement.sprintSpeed'),
      accelLambda: pos(hm.accelLambda, 'humanRig.movement.accelLambda'),
      decelLambda: pos(hm.decelLambda, 'humanRig.movement.decelLambda'),
      gravity: v.number(hm.gravity, 'humanRig.movement.gravity', -100, -0.1),
    },
    camera: {
      fovDeg: v.number(hcam.fovDeg, 'humanRig.camera.fovDeg', 30, 120),
      mouseSensitivity: pos(hcam.mouseSensitivity, 'humanRig.camera.mouseSensitivity'),
      minPitchDeg: v.number(hcam.minPitchDeg, 'humanRig.camera.minPitchDeg', -89, 0),
      maxPitchDeg: v.number(hcam.maxPitchDeg, 'humanRig.camera.maxPitchDeg', 0, 89),
      footstepBobFreqHz: pos(hcam.footstepBobFreqHz, 'humanRig.camera.footstepBobFreqHz'),
      footstepBobAmpMeters: v.number(hcam.footstepBobAmpMeters, 'humanRig.camera.footstepBobAmpMeters', 0, 0.1),
      stepHeightDampingLambda: pos(hcam.stepHeightDampingLambda, 'humanRig.camera.stepHeightDampingLambda'),
    },
    interaction: {
      reachMeters: v.number(hi.reachMeters, 'humanRig.interaction.reachMeters', 0.5, 6),
      raycastRadiusMeters: v.number(hi.raycastRadiusMeters, 'humanRig.interaction.raycastRadiusMeters', 0, 0.5),
      focusEmissiveBoost: v.number(hi.focusEmissiveBoost, 'humanRig.interaction.focusEmissiveBoost', 0, 3),
    },
    carryAnchor: {
      localOffset: vec3(ha.localOffset, 'humanRig.carryAnchor.localOffset'),
      swayPosAmount: v.number(ha.swayPosAmount, 'humanRig.carryAnchor.swayPosAmount', 0, 0.2),
      swayDampingLambda: pos(ha.swayDampingLambda, 'humanRig.carryAnchor.swayDampingLambda'),
      pickupLiftDurationSec: sec(ha.pickupLiftDurationSec, 'humanRig.carryAnchor.pickupLiftDurationSec'),
      dropForwardMeters: v.number(ha.dropForwardMeters, 'humanRig.carryAnchor.dropForwardMeters', 0.2, 3),
      dropMinForwardMeters: v.number(ha.dropMinForwardMeters, 'humanRig.carryAnchor.dropMinForwardMeters', 0.1, 3),
    },
  };

  // ── 격납고 치수 ──
  const d = v.section(r.hangarDimensions, 'hangarDimensions');
  const hangarDimensions: HangarDimensions = {
    widthMeters: v.number(d.widthMeters, 'hangarDimensions.widthMeters', 8, 80),
    lengthMeters: v.number(d.lengthMeters, 'hangarDimensions.lengthMeters', 8, 120),
    ceilingHeightMeters: v.number(d.ceilingHeightMeters, 'hangarDimensions.ceilingHeightMeters', 4, 40),
    catwalkHeightMeters: v.number(d.catwalkHeightMeters, 'hangarDimensions.catwalkHeightMeters', 2, 20),
    bunkerOriginOffset: vec3(d.bunkerOriginOffset, 'hangarDimensions.bunkerOriginOffset'),
    wallThicknessMeters: v.number(d.wallThicknessMeters, 'hangarDimensions.wallThicknessMeters', 0.1, 3),
    roofThicknessMeters: v.number(d.roofThicknessMeters, 'hangarDimensions.roofThicknessMeters', 0.1, 3),
    catwalkWidthMeters: v.number(d.catwalkWidthMeters, 'hangarDimensions.catwalkWidthMeters', 0.8, 4),
    railingHeightMeters: v.number(d.railingHeightMeters, 'hangarDimensions.railingHeightMeters', 0.6, 2),
    stairRiserMeters: v.number(d.stairRiserMeters, 'hangarDimensions.stairRiserMeters', 0.05, 0.5),
    stairTreadMeters: v.number(d.stairTreadMeters, 'hangarDimensions.stairTreadMeters', 0.15, 1),
    stairWidthMeters: v.number(d.stairWidthMeters, 'hangarDimensions.stairWidthMeters', 0.6, 4),
    craneRailHeightMeters: v.number(d.craneRailHeightMeters, 'hangarDimensions.craneRailHeightMeters', 2, 40),
  };

  // ── 콘솔 전환 ──
  const c = v.section(r.consoleTransition, 'consoleTransition');
  const consoleTransition: ConsoleTransitionConfig = {
    zoomDurationSec: sec(c.zoomDurationSec, 'consoleTransition.zoomDurationSec'),
    syncStaticDurationSec: sec(c.syncStaticDurationSec, 'consoleTransition.syncStaticDurationSec'),
    hatchOpenDurationSec: sec(c.hatchOpenDurationSec, 'consoleTransition.hatchOpenDurationSec'),
    consoleCameraOffset: vec3(c.consoleCameraOffset, 'consoleTransition.consoleCameraOffset'),
    zoomFovDeg: v.number(c.zoomFovDeg, 'consoleTransition.zoomFovDeg', 20, 120),
  };

  // ── 배치 ──
  const l = v.section(r.layout, 'layout');
  const sp = v.section(l.startPose, 'layout.startPose');
  const dh = v.section(l.droneHatch, 'layout.droneHatch');
  const os = v.section(l.outerShutter, 'layout.outerShutter');
  const gd = v.section(l.giantBlastDoor, 'layout.giantBlastDoor');
  const ad = v.section(l.airlockDoor, 'layout.airlockDoor');
  const co = v.section(l.console, 'layout.console');
  const ut = v.section(l.upgradeTerminal, 'layout.upgradeTerminal');
  const rb = v.section(l.recoveryBin, 'layout.recoveryBin');
  const ed = v.section(l.exosuitDock, 'layout.exosuitDock');
  const td = v.section(l.titanDock, 'layout.titanDock');
  const wr = v.section(l.workshopRight, 'layout.workshopRight');
  const wl = v.section(l.workshopLeft, 'layout.workshopLeft');
  const bs = v.section(l.backStair, 'layout.backStair');
  const count = (value: unknown, path: string) => Math.round(v.number(value as never, path, 1, 12));
  const layout: HangarLayoutConfig = {
    startPose: {
      position: vec3(sp.position, 'layout.startPose.position'),
      yawDeg: v.number(sp.yawDeg, 'layout.startPose.yawDeg', -360, 360),
      pitchDeg: v.number(sp.pitchDeg, 'layout.startPose.pitchDeg', -80, 80),
    },
    droneHatch: {
      position: vec3(dh.position, 'layout.droneHatch.position'),
      sizeMeters: pos(dh.sizeMeters, 'layout.droneHatch.sizeMeters'),
      liftDepthMeters: pos(dh.liftDepthMeters, 'layout.droneHatch.liftDepthMeters'),
    },
    outerShutter: { widthMeters: pos(os.widthMeters, 'layout.outerShutter.widthMeters'), heightMeters: pos(os.heightMeters, 'layout.outerShutter.heightMeters') },
    giantBlastDoor: { widthMeters: pos(gd.widthMeters, 'layout.giantBlastDoor.widthMeters'), heightMeters: pos(gd.heightMeters, 'layout.giantBlastDoor.heightMeters') },
    airlockDoor: { z: v.number(ad.z, 'layout.airlockDoor.z'), widthMeters: pos(ad.widthMeters, 'layout.airlockDoor.widthMeters'), heightMeters: pos(ad.heightMeters, 'layout.airlockDoor.heightMeters') },
    console: {
      position: vec3(co.position, 'layout.console.position'),
      yawDeg: v.number(co.yawDeg, 'layout.console.yawDeg', -360, 360),
      deskHeightMeters: v.number(co.deskHeightMeters, 'layout.console.deskHeightMeters', 0.5, 1.5),
      standDistanceMeters: v.number(co.standDistanceMeters, 'layout.console.standDistanceMeters', 0.5, 3),
    },
    upgradeTerminal: { position: vec3(ut.position, 'layout.upgradeTerminal.position') },
    recoveryBin: {
      position: vec3(rb.position, 'layout.recoveryBin.position'),
      sizeMeters: vec3(rb.sizeMeters, 'layout.recoveryBin.sizeMeters'),
      slotColumns: count(rb.slotColumns, 'layout.recoveryBin.slotColumns'),
      slotRows: count(rb.slotRows, 'layout.recoveryBin.slotRows'),
      layers: count(rb.layers, 'layout.recoveryBin.layers'),
      overflowStart: vec3(rb.overflowStart, 'layout.recoveryBin.overflowStart'),
      overflowStepMeters: pos(rb.overflowStepMeters, 'layout.recoveryBin.overflowStepMeters'),
      overflowColumns: count(rb.overflowColumns, 'layout.recoveryBin.overflowColumns'),
    },
    exosuitDock: {
      position: vec3(ed.position, 'layout.exosuitDock.position'),
      platformSizeMeters: pos(ed.platformSizeMeters, 'layout.exosuitDock.platformSizeMeters'),
      frameHeightMeters: pos(ed.frameHeightMeters, 'layout.exosuitDock.frameHeightMeters'),
      leverOffset: vec3(ed.leverOffset, 'layout.exosuitDock.leverOffset'),
    },
    titanDock: {
      position: vec3(td.position, 'layout.titanDock.position'),
      heightMeters: pos(td.heightMeters, 'layout.titanDock.heightMeters'),
      widthMeters: pos(td.widthMeters, 'layout.titanDock.widthMeters'),
      depthMeters: pos(td.depthMeters, 'layout.titanDock.depthMeters'),
    },
    workshopRight: {
      x: v.number(wr.x, 'layout.workshopRight.x'),
      pedestalZ: v.array(wr.pedestalZ, 'layout.workshopRight.pedestalZ').map((z, i) => v.number(z, `layout.workshopRight.pedestalZ[${i}]`)),
      pedestalSizeMeters: pos(wr.pedestalSizeMeters, 'layout.workshopRight.pedestalSizeMeters'),
      socketX: v.number(wr.socketX, 'layout.workshopRight.socketX'),
    },
    workshopLeft: {
      x: v.number(wl.x, 'layout.workshopLeft.x'),
      benchZ: v.number(wl.benchZ, 'layout.workshopLeft.benchZ'),
      benchSizeMeters: vec3(wl.benchSizeMeters, 'layout.workshopLeft.benchSizeMeters'),
      spotHeightMeters: pos(wl.spotHeightMeters, 'layout.workshopLeft.spotHeightMeters'),
    },
    backStair: { z: v.number(bs.z, 'layout.backStair.z'), startX: v.number(bs.startX, 'layout.backStair.startX') },
    gantryBridgeZ: v.number(l.gantryBridgeZ, 'layout.gantryBridgeZ'),
  };

  // ── 운반 아이템 ──
  const it = v.section(r.items, 'items');
  const items: CarryItemsConfig = {
    crateCapacityUnits: Math.round(v.number(it.crateCapacityUnits, 'items.crateCapacityUnits', 1, 1000)),
    crateSizeMeters: vec3(it.crateSizeMeters, 'items.crateSizeMeters'),
    partChunkSizeMeters: vec3(it.partChunkSizeMeters, 'items.partChunkSizeMeters'),
    crateMassKg: pos(it.crateMassKg, 'items.crateMassKg'),
    partMassKg: pos(it.partMassKg, 'items.partMassKg'),
    spawnDropHeightMeters: v.number(it.spawnDropHeightMeters, 'items.spawnDropHeightMeters', 0, 1),
    linearDamping: v.number(it.linearDamping, 'items.linearDamping', 0, 20),
    angularDamping: v.number(it.angularDamping, 'items.angularDamping', 0, 20),
  };

  const li = v.section(r.lighting, 'lighting');
  const lighting: HangarLightingConfig = {
    bunkerHemisphereIntensity: v.number(li.bunkerHemisphereIntensity, 'lighting.bunkerHemisphereIntensity', 0, 10),
    bunkerSunIntensity: v.number(li.bunkerSunIntensity, 'lighting.bunkerSunIntensity', 0, 10),
    exteriorHemisphereIntensity: v.number(li.exteriorHemisphereIntensity, 'lighting.exteriorHemisphereIntensity', 0, 10),
    exteriorSunIntensity: v.number(li.exteriorSunIntensity, 'lighting.exteriorSunIntensity', 0, 10),
    workLightIntensity: v.number(li.workLightIntensity, 'lighting.workLightIntensity', 0, 1000),
    benchSpotIntensity: v.number(li.benchSpotIntensity, 'lighting.benchSpotIntensity', 0, 5000),
    lightingBlendLambda: pos(li.lightingBlendLambda, 'lighting.lightingBlendLambda'),
    bunkerEnvironmentIntensity: v.number(li.bunkerEnvironmentIntensity, 'lighting.bunkerEnvironmentIntensity', 0, 5),
    exteriorEnvironmentIntensity: v.number(li.exteriorEnvironmentIntensity, 'lighting.exteriorEnvironmentIntensity', 0, 5),
  };

  const au = v.section(r.audio, 'audio');
  const gain = (value: unknown, path: string) => v.number(value as never, path, 0, 1);
  const audio: HangarAudioConfig = {
    footstepGain: gain(au.footstepGain, 'audio.footstepGain'),
    pickupGain: gain(au.pickupGain, 'audio.pickupGain'),
    hatchGain: gain(au.hatchGain, 'audio.hatchGain'),
    syncGain: gain(au.syncGain, 'audio.syncGain'),
    denyGain: gain(au.denyGain, 'audio.denyGain'),
  };

  // ── 교차 규칙 ──
  const halfW = hangarDimensions.widthMeters / 2;
  const halfL = hangarDimensions.lengthMeters / 2;
  const ceiling = hangarDimensions.ceilingHeightMeters;
  const origin = hangarDimensions.bunkerOriginOffset;
  const entranceWorldZ = origin[2] - halfL;
  if (origin[0] !== 0 || origin[1] !== 0) v.issues.push('bunkerOriginOffset: 외부 출격 해치(0,0,0)와 같은 x·높이에 있어야 합니다 (x = 0, y = 0)');
  // 벙커 입구 벽(z_local = −length/2)이 외부 해치 뒤 경계선과 맞닿아야 한다 (벽면을 맞댄 구조)
  if (Math.abs(entranceWorldZ - exterior.terrain.rearBoundaryZ) > 1e-9) v.issues.push(`입구 벽 월드 z(${entranceWorldZ}) ≠ exterior terrain.rearBoundaryZ(${exterior.terrain.rearBoundaryZ})`);
  const footprintHalf = halfW + hangarDimensions.wallThicknessMeters;
  if (Math.abs(footprintHalf - exterior.terrain.bunkerFootprintHalfWidthMeters) > 1e-9) v.issues.push(`벙커 외곽 반폭(${footprintHalf}) ≠ exterior terrain.bunkerFootprintHalfWidthMeters(${exterior.terrain.bunkerFootprintHalfWidthMeters})`);
  // 외부 안테나는 격납고 지붕 위에 선다
  const roofTop = ceiling + hangarDimensions.roofThicknessMeters;
  const antennaZLocal = exterior.landmarks.bunkerAntennaZ - origin[2];
  if (Math.abs(antennaZLocal) > halfL) v.issues.push('외부 안테나가 격납고 지붕 범위 밖에 있습니다');
  if (Math.abs(exterior.landmarks.bunkerAntennaBaseY - roofTop) > 1e-9) v.issues.push(`exterior landmarks.bunkerAntennaBaseY(${exterior.landmarks.bunkerAntennaBaseY}) ≠ 격납고 지붕 위(${roofTop})`);
  if (exterior.landmarks.bunkerAntennaZ - exterior.terrain.rearBoundaryZ < 0) v.issues.push('외부 안테나가 입구 벽 밖(외부 지형 위)에 있습니다');
  // 높이 관계
  if (hangarDimensions.catwalkHeightMeters + humanRig.eyeHeightMeters + 0.3 >= ceiling) v.issues.push('2층 캣워크 위에 사람이 설 천장 높이가 부족합니다');
  if (hangarDimensions.craneRailHeightMeters >= ceiling || hangarDimensions.craneRailHeightMeters <= layout.titanDock.heightMeters) v.issues.push('갠트리 크레인 레일은 타이탄 도크 위·천장 아래여야 합니다');
  if (layout.titanDock.heightMeters >= ceiling) v.issues.push('타이탄 도크가 천장보다 높습니다');
  if (layout.giantBlastDoor.heightMeters >= ceiling || layout.giantBlastDoor.widthMeters >= hangarDimensions.widthMeters) v.issues.push('초대형 방폭문이 입구 벽보다 큽니다');
  if (hangarDimensions.catwalkHeightMeters + layout.airlockDoor.heightMeters >= ceiling) v.issues.push('2층 에어락 방폭문이 천장을 뚫습니다');
  if (layout.outerShutter.widthMeters >= layout.giantBlastDoor.widthMeters || layout.outerShutter.heightMeters >= layout.giantBlastDoor.heightMeters) v.issues.push('드론 셔터는 초대형 방폭문 안에 들어가야 합니다');
  // 계단은 인간 캡슐이 오를 수 있는 단 높이
  if (hangarDimensions.stairRiserMeters > humanRig.collider.maxStepHeight) v.issues.push(`계단 단 높이(${hangarDimensions.stairRiserMeters}) > 인간 maxStepHeight(${humanRig.collider.maxStepHeight})`);
  if (humanRig.collider.capsuleHalfHeight * 2 + humanRig.collider.capsuleRadius * 2 < humanRig.eyeHeightMeters) v.issues.push('인간 캡슐 키가 눈높이보다 작습니다');
  if (humanRig.movement.sprintSpeed < humanRig.movement.walkSpeed) v.issues.push('달리기 속도가 걷기보다 느립니다');
  if (humanRig.camera.minPitchDeg >= humanRig.camera.maxPitchDeg) v.issues.push('humanRig.camera 시선 범위가 비었습니다');
  if (humanRig.carryAnchor.dropMinForwardMeters > humanRig.carryAnchor.dropForwardMeters) v.issues.push('carryAnchor.dropMinForwardMeters > dropForwardMeters');
  // 배치가 격납고 안쪽인지
  const inside = (p: Vec3Tuple, margin: number, path: string) => {
    if (Math.abs(p[0]) > halfW - margin || Math.abs(p[2]) > halfL - margin) v.issues.push(`${path}가 격납고 벽 밖에 있습니다`);
  };
  inside(layout.startPose.position, humanRig.collider.capsuleRadius, 'layout.startPose');
  inside(layout.console.position, 0.4, 'layout.console');
  inside(layout.recoveryBin.position, layout.recoveryBin.sizeMeters[0] / 2, 'layout.recoveryBin');
  inside(layout.exosuitDock.position, layout.exosuitDock.platformSizeMeters / 2, 'layout.exosuitDock');
  inside(layout.titanDock.position, layout.titanDock.depthMeters / 2, 'layout.titanDock');
  inside(layout.droneHatch.position, layout.droneHatch.sizeMeters / 2, 'layout.droneHatch');
  if (layout.droneHatch.position[2] > -halfL + 3) v.issues.push('드론 회수 해치는 입구 벽 구역(z_local ≈ −15)에 있어야 합니다');
  if (Math.abs(layout.recoveryBin.position[2] - layout.droneHatch.position[2]) > 3 || Math.abs(layout.recoveryBin.position[0] - layout.droneHatch.position[0]) > 4.5) v.issues.push('회수함은 드론 해치 바로 옆이어야 합니다');
  if (layout.workshopRight.pedestalZ.length !== 3) v.issues.push('우측 공방 받침대는 3개(용광로·열에너지 추출기·화학 정제기)여야 합니다');
  if (layout.exosuitDock.position[2] < 0 || layout.titanDock.position[2] > 10 + layout.titanDock.depthMeters / 2 || layout.titanDock.position[2] <= layout.exosuitDock.position[2]) v.issues.push('이중 조립 도크: 엑소슈트 도크(앞) → 타이탄 도크(안쪽) 순서로 z_local 0~+10m 구간에 있어야 합니다');
  const slots = layout.recoveryBin.slotColumns * layout.recoveryBin.slotRows;
  if (layout.recoveryBin.sizeMeters[0] / layout.recoveryBin.slotColumns < Math.max(items.crateSizeMeters[0], items.partChunkSizeMeters[0])) v.issues.push('회수함 칸 폭이 바구니·파츠보다 좁습니다');
  if (slots < 2) v.issues.push('회수함 칸은 최소 2개여야 합니다');
  // 계단은 뒤 캣워크 안쪽 가장자리에 붙어 있어야 위에서 바로 이어진다
  const backDeckInner = halfL - hangarDimensions.catwalkWidthMeters;
  if (Math.abs(layout.backStair.z + hangarDimensions.stairWidthMeters / 2 - backDeckInner) > 1e-9) v.issues.push(`backStair.z + 폭/2 (${layout.backStair.z + hangarDimensions.stairWidthMeters / 2}) ≠ 뒤 캣워크 안쪽 가장자리(${backDeckInner})`);
  const stairRun = Math.round(hangarDimensions.catwalkHeightMeters / hangarDimensions.stairRiserMeters) * hangarDimensions.stairTreadMeters;
  if (layout.backStair.startX + stairRun + hangarDimensions.stairWidthMeters > halfW - hangarDimensions.catwalkWidthMeters) v.issues.push('계단·착지가 우측 캣워크 밑으로 파고듭니다');
  if (layout.titanDock.position[2] + layout.titanDock.depthMeters / 2 > layout.backStair.z - hangarDimensions.stairWidthMeters / 2) v.issues.push('타이탄 도크가 계단과 겹칩니다');

  v.finish('bunker_hangar.config.json');
  return deepFreeze({ humanRig, hangarDimensions, consoleTransition, layout, items, lighting, audio });
}

let cached: BunkerHangarConfig | null = null;

export function loadBunkerHangarConfig(): BunkerHangarConfig {
  cached ??= parseBunkerHangarConfig(rawHangar);
  return cached;
}

/** 벙커 로컬 좌표 → 월드 좌표. */
export function hangarToWorld(config: BunkerHangarConfig, local: Vec3Tuple): [number, number, number] {
  const o = config.hangarDimensions.bunkerOriginOffset;
  return [local[0] + o[0], local[1] + o[1], local[2] + o[2]];
}
```

## 신규 — `src/Data/Configs/bunker_hangar.config.json` (110줄)

```json
{
  "humanRig": {
    "rigStage": 0,
    "eyeHeightMeters": 1.8,
    "collider": {
      "capsuleHalfHeight": 0.62,
      "capsuleRadius": 0.32,
      "maxStepHeight": 0.25,
      "maxSlopeAngleDeg": 42,
      "skinOffset": 0.02,
      "snapToGroundDistance": 0.3,
      "autostepMinWidth": 0.12
    },
    "movement": {
      "walkSpeed": 4.4,
      "sprintSpeed": 6.2,
      "accelLambda": 16.0,
      "decelLambda": 20.0,
      "gravity": -19.62
    },
    "camera": {
      "fovDeg": 70,
      "mouseSensitivity": 0.0022,
      "minPitchDeg": -78,
      "maxPitchDeg": 82,
      "footstepBobFreqHz": 1.85,
      "footstepBobAmpMeters": 0.018,
      "stepHeightDampingLambda": 14.0
    },
    "interaction": {
      "reachMeters": 2.4,
      "raycastRadiusMeters": 0.08,
      "focusEmissiveBoost": 0.55
    },
    "carryAnchor": {
      "localOffset": [0.0, -0.32, -0.68],
      "swayPosAmount": 0.018,
      "swayDampingLambda": 11.0,
      "pickupLiftDurationSec": 0.28,
      "dropForwardMeters": 0.95,
      "dropMinForwardMeters": 0.45
    }
  },
  "hangarDimensions": {
    "widthMeters": 24.0,
    "lengthMeters": 30.0,
    "ceilingHeightMeters": 14.0,
    "catwalkHeightMeters": 4.6,
    "bunkerOriginOffset": [0.0, 0.0, 18.0],
    "wallThicknessMeters": 0.6,
    "roofThicknessMeters": 0.6,
    "catwalkWidthMeters": 1.6,
    "railingHeightMeters": 1.1,
    "stairRiserMeters": 0.23,
    "stairTreadMeters": 0.3,
    "stairWidthMeters": 1.2,
    "craneRailHeightMeters": 12.4
  },
  "consoleTransition": {
    "zoomDurationSec": 0.65,
    "syncStaticDurationSec": 0.35,
    "hatchOpenDurationSec": 0.5,
    "consoleCameraOffset": [0.0, 0.42, 0.55],
    "zoomFovDeg": 62
  },
  "layout": {
    "startPose": { "position": [-8.0, 0.0, 12.5], "yawDeg": -30.0, "pitchDeg": 8.0 },
    "droneHatch": { "position": [0.0, 0.0, -13.4], "sizeMeters": 1.8, "liftDepthMeters": 2.4 },
    "outerShutter": { "widthMeters": 2.2, "heightMeters": 1.6 },
    "giantBlastDoor": { "widthMeters": 8.0, "heightMeters": 9.0 },
    "airlockDoor": { "z": -9.5, "widthMeters": 2.6, "heightMeters": 3.2 },
    "console": { "position": [-3.6, 0.0, -11.6], "yawDeg": 180.0, "deskHeightMeters": 0.95, "standDistanceMeters": 1.05 },
    "upgradeTerminal": { "position": [-7.8, 0.0, -14.1] },
    "recoveryBin": { "position": [3.4, 0.0, -12.4], "sizeMeters": [1.8, 0.75, 1.2], "slotColumns": 3, "slotRows": 2, "layers": 2, "overflowStart": [5.2, 0.0, -13.2], "overflowStepMeters": 0.62, "overflowColumns": 4 },
    "exosuitDock": { "position": [0.0, 0.0, 2.0], "platformSizeMeters": 4.2, "frameHeightMeters": 2.1, "leverOffset": [2.6, 0.0, -1.9] },
    "titanDock": { "position": [0.0, 0.0, 9.6], "heightMeters": 7.5, "widthMeters": 8.0, "depthMeters": 4.0 },
    "workshopRight": { "x": 8.5, "pedestalZ": [-6.0, 0.0, 6.0], "pedestalSizeMeters": 2.4, "socketX": 6.1 },
    "workshopLeft": { "x": -8.5, "benchZ": -2.5, "benchSizeMeters": [2.2, 0.92, 1.1], "spotHeightMeters": 4.2 },
    "backStair": { "z": 12.8, "startX": -0.4 },
    "gantryBridgeZ": 5.5
  },
  "items": {
    "crateCapacityUnits": 10,
    "crateSizeMeters": [0.52, 0.32, 0.42],
    "partChunkSizeMeters": [0.5, 0.42, 0.46],
    "crateMassKg": 14,
    "partMassKg": 32,
    "spawnDropHeightMeters": 0.12,
    "linearDamping": 0.6,
    "angularDamping": 1.2
  },
  "lighting": {
    "bunkerHemisphereIntensity": 0.55,
    "bunkerSunIntensity": 0.12,
    "exteriorHemisphereIntensity": 1.5,
    "exteriorSunIntensity": 1.8,
    "workLightIntensity": 26.0,
    "benchSpotIntensity": 90.0,
    "lightingBlendLambda": 6.0,
    "bunkerEnvironmentIntensity": 0.6,
    "exteriorEnvironmentIntensity": 0.0
  },
  "audio": {
    "footstepGain": 0.22,
    "pickupGain": 0.28,
    "hatchGain": 0.24,
    "syncGain": 0.2,
    "denyGain": 0.2
  }
}
```

## 신규 — `src/Debug/Step5BunkerHarness.ts` (235줄)

```ts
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
    window.addEventListener('keydown', (e) => this.onKey(e));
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
```

## 신규 — `src/Debug/Step5BunkerVerifier.ts` (695줄)

```ts
/**
 * Step 5 개방형 수직 격납고 벙커 + 인간 1.8m 1인칭 + 콘솔 링크 전환 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 인간·드론 리그 + 외부 탐사 + 격납고(물리만) + 운반 슬롯 + 시선 상호작용 + 콘솔 링크를 main.ts와 같은 순서로 돌린다.
 *  1. 격납고 스케일: 시작 위치 1.8m 시선 한 화면에 엑소슈트 도크·타이탄 도크·2층 캣워크·잠긴 방폭문 2종이 함께 보임
 *     + 1.8m 눈높이·걷기/달리기 속도·보행 바운스·발소리 + 계단으로 4.6m 캣워크까지 걸어 올라감
 *  2. 콘솔 전체 루프: E → 0.65초 줌 → 0.35초 동기화 글리치 → 드론 출격 → 원석 수집 → 해치 귀환 → 1.5초 제염 → 콘솔 앞 1.8m
 *  3. 기체 격리: 출격 중 인간 콜라이더 꺼짐(아무것도 막지 않음), 벙커에서는 드론 FPV 레티클·열기 셰이더·치즐 뷰모델 꺼짐
 *  4. 회수함 스폰(바구니 10/10/3) + E 집기·흔들림 + 양손 가득 거부 + 콘솔 거부 + G 내려놓기(벽 앞 거부) + 회수함에 되돌리기
 *  5. 긴급 회수: 원석 10 + Legs, 게이지 0 → 콘솔 앞으로 깔끔하게 복귀, 회수함에는 손실 뒤 7개만 스폰, Legs는 필드 재매장
 *  + 설정 교차 검증 (명세 수치·입구 접합·계단 단차)
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildBunkerHangar } from '../Bunker/BunkerHangar.ts';
import type { BunkerHangar } from '../Bunker/BunkerHangar.ts';
import { CarrySlotController } from '../Bunker/Carry/CarrySlotController.ts';
import type { CarryProp } from '../Bunker/Carry/CarryProp.ts';
import { ConsoleLinkTransitionController } from '../Bunker/Console/ConsoleLinkTransitionController.ts';
import { BunkerInteractionController } from '../Bunker/Interaction/BunkerInteractionController.ts';
import { resolveViewLayers } from '../Bunker/ViewLayers.ts';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { CollisionLayer, QUERY_HUMAN_SIGHT } from '../Core/Physics/CollisionGroups.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadBunkerHangarConfig, parseBunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import rawHangar from '../Data/Configs/bunker_hangar.config.json' with { type: 'json' };
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { PartLifecycleState, RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { HumanBunkerRig } from '../Rigs/Human/HumanBunkerRig.ts';
import type { HumanMoveInput } from '../Rigs/Human/HumanBunkerRig.ts';
import { EXTERIOR_DRONE_SPAWN, buildExteriorExpedition, partFieldOrigins } from '../World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';
import { buildBoundaryWalls, buildExteriorLayout } from '../World/Terrain/ExteriorLayout.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const zonesConfig = loadExteriorZonesConfig();
const partsConfig = loadExosuitPartsConfig();
const hangarConfig = loadBunkerHangarConfig();
const H = hangarConfig.humanRig;
const CT = hangarConfig.consoleTransition;
const SEQ = zonesConfig.returnSequence;
const effectAt = (id: string, level = 1) => evaluateFormula(findUpgrade(balance, id).effectFormula, level);
const deg = THREE.MathUtils.degToRad;

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly drone: DroneRig;
  readonly human: HumanBunkerRig;
  readonly kit: Stage1HarvestKit;
  readonly ex: ExteriorExpedition;
  readonly hangar: BunkerHangar;
  readonly carry: CarrySlotController;
  readonly interaction: BunkerInteractionController;
  readonly link: ConsoleLinkTransitionController;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly effects: FpvEffectState;
  readonly camera: THREE.PerspectiveCamera;
  readonly anchorParent: THREE.Object3D;
  readonly events: { notices: string[]; binSpawned: GameEventMap['RecoveryBinSpawned'][]; linkPhases: string[]; partChanges: string[]; footsteps: number };
  move: HumanMoveInput;
  time: number;
  accumulator: number;
}

let cachedLayout: ReturnType<typeof buildExteriorLayout> | null = null;

function createSim(): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  const scene = new THREE.Scene();
  const drone = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(drone);
  const human = new HumanBunkerRig({ rapier: RAPIER, world, config: H, bus, parent: scene, initialState: gsm.current });
  rigs.register(human);
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, logger, partFieldOrigins(partsConfig));
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  cachedLayout ??= buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER, world, bus, cargo, balance, chisel, nodes: nodesConfig, placements: cachedLayout.nodes,
    aim: () => readAimPose(drone.getCameraAnchor().node, drone.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(drone.interpolatedPosition),
    punch: drone.cameraRig,
    seed: 5,
  });
  let link: ConsoleLinkTransitionController | null = null;
  let carry: CarrySlotController | null = null;
  const ex = buildExteriorExpedition({
    rapier: RAPIER, world, bus, gsm, zonesConfig, partsConfig, layout: cachedLayout, kit,
    crackStages: chisel.impactFeel.crackStages, cargo, inventory, parts, drone, overrides: effects.overrides,
    effectAt: (id) => effectAt(id), visuals: false,
    handoffToBunker: (kind) => link?.handoffToBunker(kind),
  });
  const hangar = buildBunkerHangar({
    rapier: RAPIER, world, bus, config: hangarConfig, parts, partsConfig, inventory, propParent: scene,
    console: { isHoldingItem: () => carry?.isHoldingItem ?? false, canLink: () => link?.canBegin() ?? false, onLinkRequested: () => link?.beginSortie() },
    deny: () => undefined,
    visuals: false,
  });
  const camera = new THREE.PerspectiveCamera(H.camera.fovDeg, 16 / 10, 0.03, 900);
  scene.add(camera);
  const anchorParent = new THREE.Object3D();
  carry = new CarrySlotController({ rapier: RAPIER, world, bus, config: H, holder: human, anchorParent, camera });
  const interaction = new BunkerInteractionController({ rapier: RAPIER, world, bus, gsm, config: H, registry: hangar.registry, carry, sight: human });
  link = new ConsoleLinkTransitionController({
    bus, gsm, rigs, config: CT, humanStage: human.stage, droneStage: drone.stage, human, droneSpawn: EXTERIOR_DRONE_SPAWN, camera,
    console: hangar.console, hatch: hangar.structure.hatch, resetGauge: () => ex.gauge.resetToFull(), overrides: effects.overrides,
    spawnRecovered: (kind) => hangar.bin.reconcile(kind),
    onLinkStarted: () => interaction.clearFocus(),
  });
  const events: Sim['events'] = { notices: [], binSpawned: [], linkPhases: [], partChanges: [], footsteps: 0 };
  bus.subscribe('BunkerNotice', (e) => events.notices.push(e.text));
  bus.subscribe('RecoveryBinSpawned', (e) => events.binSpawned.push(e));
  bus.subscribe('ConsoleLinkPhase', (e) => events.linkPhases.push(e.phase));
  bus.subscribe('PartLifecycleChanged', (e) => events.partChanges.push(`${e.partId}:${e.newState}`));
  human.onFootstep.subscribe(() => events.footsteps++);
  const sim: Sim = {
    world, bus, gsm, rigs, drone, human, kit, ex, hangar, carry, interaction, link, cargo, inventory, parts, effects, camera, anchorParent, events,
    move: { forward: 0, right: 0, sprint: false }, time: 0, accumulator: 0,
  };
  const s = hangarConfig.layout.startPose;
  const w = hangar.toWorld(s.position);
  rigs.activate(human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: deg(s.yawDeg), pitchRad: deg(s.pitchDeg) });
  world.step();
  frame(sim);
  return sim;
}

/** main.ts 렌더 루프와 같은 순서 (렌더만 뺀다). */
function frame(sim: Sim, realDt = DT): void {
  sim.human.setMoveInput(sim.move);
  const simDt = sim.kit.consumeFrame(realDt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.drone.fixedUpdate(DT);
    sim.human.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  const alpha = Math.max(0, sim.accumulator / DT);
  sim.drone.update(simDt, alpha, sim.time);
  sim.human.update(simDt, alpha);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.ex.update(simDt, realDt, sim.time, sim.drone.interpolatedPosition);
  sim.effects.update(realDt, sim.time);
  sim.link.update(realDt);
  sim.interaction.update(realDt);
  sim.carry.update(realDt);
  sim.hangar.update(realDt, sim.time, sim.human.isActive);
  // 시점 감독 (main.ts와 동일)
  const ov = sim.link.cameraOverride;
  if (ov.active) {
    sim.camera.position.copy(ov.position);
    sim.camera.quaternion.copy(ov.quaternion);
    sim.camera.fov = ov.fovDeg;
  } else {
    const anchor = sim.rigs.activeRig?.getCameraAnchor();
    if (anchor) {
      anchor.node.updateWorldMatrix(true, false);
      anchor.node.getWorldPosition(sim.camera.position);
      anchor.node.getWorldQuaternion(sim.camera.quaternion);
      sim.camera.fov = anchor.fovDeg;
    }
  }
  sim.camera.updateProjectionMatrix();
  sim.camera.updateMatrixWorld();
  sim.anchorParent.quaternion.copy(sim.camera.quaternion);
  sim.time += simDt;
}

function run(sim: Sim, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    if (each?.() === true) return;
  }
}

/** 벙커 로컬 좌표에 인간을 세운다. */
function standAt(sim: Sim, x: number, z: number, yawDeg: number, pitchDeg = 0): void {
  const w = sim.hangar.toWorld([x, 0, z]);
  sim.rigs.activate(sim.human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: deg(yawDeg), pitchRad: deg(pitchDeg) });
  sim.world.step();
  frame(sim);
}

/** 인간 눈에서 월드 점을 바라보게 시선을 돌린다. */
function lookAtWorld(sim: Sim, target: THREE.Vector3): void {
  const eye = new THREE.Vector3();
  sim.human.eyeNode.getWorldPosition(eye);
  const d = target.clone().sub(eye);
  sim.human.setLook(Math.atan2(-d.x, -d.z), Math.atan2(d.y, Math.hypot(d.x, d.z)));
  frame(sim);
  frame(sim);
}

/** 드론을 외부에 순간이동 (Step 4 검증기와 같은 방식). */
function teleportDrone(sim: Sim, x: number, z: number): void {
  sim.drone.activateRig({ position: { x, y: 0, z }, yawRad: 0, pitchRad: 0 });
  sim.drone.setMovementEnabled(sim.gsm.current === GameState.DRONE_SORTIE_FPV);
  sim.world.step();
}

function loadTestCargo(sim: Sim, slag: number): void {
  sim.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, slag, 1);
  sim.cargo.tryAddPart('Legs');
  sim.parts.transition('Legs', PartLifecycleState.InDroneCargo);
  sim.ex.partField.nodeFor('Legs').retire();
}

/** 콘솔 앞에 서서 E로 출격, 동기화가 끝날 때까지 돌린다. */
function sortieFromConsole(sim: Sim): void {
  sim.rigs.activate(sim.human.stage, sim.hangar.console.standingPose());
  sim.world.step();
  run(sim, 0.1);
  sim.interaction.press();
  run(sim, CT.zoomDurationSec + CT.syncStaticDurationSec + 0.1);
}

/** 화면 안 + 물리 시야 (캣워크 난간처럼 화면에서는 뚫려 보이는 콜라이더는 빼고, 대상 표면 tolerance 안에서 맞으면 보이는 것). */
function visibleFromCamera(sim: Sim, local: readonly [number, number, number], tolerance: number): { inFrustum: boolean; los: boolean; detail: string } {
  const w = sim.hangar.toWorld(local);
  const ndc = w.clone().project(sim.camera);
  const inFrustum = ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1;
  const from = sim.camera.position.clone();
  const dir = w.clone().sub(from);
  const dist = dir.length();
  dir.normalize();
  const railings = new Set(sim.hangar.structure.railings.map((c) => c.handle));
  const hit = sim.world.castRay(new RAPIER.Ray(from, dir), dist, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT, sim.human.physicsCollider ?? undefined, undefined, (c) => !railings.has(c.handle));
  const los = !hit || hit.timeOfImpact >= dist - tolerance;
  return { inFrustum, los, detail: `화면 (${ndc.x.toFixed(2)}, ${ndc.y.toFixed(2)}) · ${dist.toFixed(1)}m${hit ? ` · 첫 충돌 ${hit.timeOfImpact.toFixed(2)}m` : ''}` };
}

function humanLocal(sim: Sim): THREE.Vector3 {
  return sim.human.interpolatedPosition.clone().sub(sim.hangar.origin).setY(sim.human.groundHeight - sim.hangar.origin.y);
}

function eyeAboveGround(sim: Sim): number {
  const eye = new THREE.Vector3();
  sim.human.eyeNode.getWorldPosition(eye);
  return eye.y - sim.human.smoothedGroundHeight - sim.human.currentBobOffset;
}

// ───────────── 1. 격납고 스케일 + 인간 리그 ─────────────
function testHangarScale(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim();
    t.equal('시작 상태 BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    t.equal('활성 기체 = 인간 (RigStage 0)', sim.rigs.activeRig?.stage, RigStage.HumanBunker);
    t.near('눈높이 1.80m', eyeAboveGround(sim), 1.8, 0.01);
    t.check('드론은 비활성 (콜라이더 없음/꺼짐)', !sim.drone.isActive && !(sim.drone.physicsCollider?.isEnabled() ?? false));
    t.check('시작 직후 마우스 시선 입력 가능', sim.human.isLookEnabled);

    // 시작 위치 한 화면 (회전 없이)
    const halfL = hangarConfig.hangarDimensions.lengthMeters / 2;
    const halfW = hangarConfig.hangarDimensions.widthMeters / 2;
    const cw = hangarConfig.hangarDimensions.catwalkWidthMeters;
    const catY = hangarConfig.hangarDimensions.catwalkHeightMeters;
    const L = hangarConfig.layout;
    const td = L.titanDock;
    const targets: Array<[string, [number, number, number], number]> = [
      ['엑소슈트 조립 도크 발판 (왼쪽 가장자리)', [L.exosuitDock.position[0] - L.exosuitDock.platformSizeMeters / 2 + 0.2, 0.3, L.exosuitDock.position[2] + 1], 0.3],
      ['엑소슈트 기초 프레임 (체인 거치)', [L.exosuitDock.position[0], 1.6, L.exosuitDock.position[2]], 0.3],
      ['타이탄 도크 앞 왼쪽 기둥 상단', [td.position[0] - td.widthMeters / 2, td.heightMeters - 0.6, td.position[2] - td.depthMeters / 2 + 0.3], 0.5],
      ['타이탄 도크 앞 오른쪽 기둥 상단', [td.position[0] + td.widthMeters / 2, td.heightMeters - 0.6, td.position[2] - td.depthMeters / 2 + 0.3], 0.5],
      ['2층 캣워크 (좌측) 바닥판 끝', [-(halfW - cw), catY - 0.1, -4], 0.3],
      ['2층 캣워크 (우측) 바닥판 끝', [halfW - cw, catY - 0.1, 0], 0.3],
      ['2단계 에어락 방폭문 (잠김)', [-halfW + 0.3, catY + L.airlockDoor.heightMeters / 2, L.airlockDoor.z], 0.3],
      ['3단계 초대형 방폭문 (잠김)', [0, L.giantBlastDoor.heightMeters / 2, -halfL + 0.4], 0.3],
    ];
    for (const [name, p, tol] of targets) {
      const v = visibleFromCamera(sim, p, tol);
      t.check(`시작 시점 한 화면: ${name}`, v.inFrustum && v.los, v.detail);
    }
    // 수직 스케일: 캣워크 4.6m · 타이탄 7.5m · 크레인 레일 12.4m · 천장 14m가 1.8m 눈높이 위로 층층이
    const down = (x: number, z: number, from = 13) => {
      const w = sim.hangar.toWorld([x, from, z]);
      const hit = sim.world.castRay(new RAPIER.Ray(w, { x: 0, y: -1, z: 0 }), 20, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT);
      return hit ? from - hit.timeOfImpact : NaN;
    };
    t.near('좌측 캣워크 바닥 높이 4.6m', down(-(halfW - cw / 2), -2), catY, 0.01);
    t.near('천장 안쪽 높이 14m (바닥에서 위로)', (() => {
      const w = sim.hangar.toWorld([3, 1, -5]);
      const hit = sim.world.castRay(new RAPIER.Ray(w, { x: 0, y: 1, z: 0 }), 30, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT);
      return hit ? 1 + hit.timeOfImpact : NaN;
    })(), hangarConfig.hangarDimensions.ceilingHeightMeters, 0.01);
    t.check('천장 크레인 레일 > 타이탄 도크 > 캣워크 > 눈높이', hangarConfig.hangarDimensions.craneRailHeightMeters > td.heightMeters && td.heightMeters > catY && catY > H.eyeHeightMeters);
    t.check('격납고 내부는 칸막이 없는 한 공간 (중앙 → 좌우 캣워크 기둥·앞 방폭문까지 막힘 없음)', (() => {
      const o = sim.hangar.toWorld([0, 1.2, -6]);
      const dirs: Array<[number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 0, -1]];
      return dirs.every(([x, y, z]) => {
        const hit = sim.world.castRay(new RAPIER.Ray(o, { x, y, z }), 40, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, QUERY_HUMAN_SIGHT);
        return hit !== null && hit.timeOfImpact > (x !== 0 ? halfW - cw - 0.6 : halfL - 6 - 1.5);
      });
    })());

    // 이동: 걷기 4.4 · 달리기 6.2 · 보행 바운스 ≤ 0.018m · 발소리
    standAt(sim, 0, -5, 90);
    sim.move = { forward: 1, right: 0, sprint: false };
    let maxBob = 0;
    run(sim, 1.2, () => {
      maxBob = Math.max(maxBob, Math.abs(sim.human.currentBobOffset));
    });
    t.near('걷기 속도 4.4 m/s', sim.human.horizontalSpeed, H.movement.walkSpeed, 0.05);
    t.check('보행 바운스 진폭 ≤ 0.018m, 0보다 큼', maxBob > 0.005 && maxBob <= H.camera.footstepBobAmpMeters + 1e-6, `${maxBob.toFixed(4)} m`);
    t.check('보행 중 발소리 신호 (playBunkerFootstep 훅)', sim.events.footsteps >= 2, `${sim.events.footsteps}회 / 1.2초`);
    sim.move = { forward: 1, right: 0, sprint: true };
    run(sim, 0.8);
    t.near('달리기 속도 6.2 m/s', sim.human.horizontalSpeed, H.movement.sprintSpeed, 0.05);
    sim.move = { forward: 0, right: 0, sprint: false };
    run(sim, 0.6);
    t.check('멈추면 속도 0 + 바운스 0', sim.human.horizontalSpeed < 0.02 && Math.abs(sim.human.currentBobOffset) < 0.002, `${sim.human.horizontalSpeed.toFixed(3)} m/s`);

    // 계단: 벽면 계단으로 4.6m 뒤쪽 캣워크까지 걸어 올라간다
    const st = sim.hangar.structure.stair;
    standAt(sim, L.backStair.startX - 1.2, st.z, -90);
    sim.move = { forward: 1, right: 0, sprint: false };
    run(sim, 2.6);
    sim.move = { forward: 0, right: 0, sprint: false };
    run(sim, 0.3);
    t.near(`계단 ${st.steps}단(단 높이 ${st.riser.toFixed(3)}m ≤ 최대 단차 ${H.collider.maxStepHeight}m)으로 4.6m 도달`, sim.human.groundHeight - sim.hangar.origin.y, catY, 0.06);
    sim.human.setLook(deg(180), 0);
    sim.move = { forward: 1, right: 0, sprint: false };
    run(sim, 0.5);
    sim.move = { forward: 0, right: 0, sprint: false };
    run(sim, 0.2);
    const onDeck = humanLocal(sim);
    t.check('계단참에서 뒤쪽 캣워크 위로 걸어 들어감 (높이 4.6m 유지)', onDeck.z > halfL - cw - 0.2 && Math.abs(onDeck.y - catY) < 0.06, `local (${onDeck.x.toFixed(2)}, ${onDeck.y.toFixed(2)}, ${onDeck.z.toFixed(2)})`);
    t.near('캣워크 위에서도 눈높이 1.80m', eyeAboveGround(sim), 1.8, 0.02);
  });
  return finishTest('1', '격납고 스케일 (1.8m 시점 한 화면) + 인간 리그 이동·계단', t);
}

// ───────────── 2. 콘솔 전체 루프 ─────────────
function testConsoleLoop(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    const stand = sim.hangar.console.standingPose();
    sim.rigs.activate(sim.human.stage, stand);
    sim.world.step();
    run(sim, 0.1);
    const focus = sim.interaction.focus;
    t.equal('콘솔 포커스 라벨', focus.prompt, '[E] 드론 원격 관제 콘솔 접속');
    t.check('포커스 거리 ≤ 2.4m', focus.distance <= H.interaction.reachMeters, `${focus.distance.toFixed(2)} m`);
    const eyeBefore = sim.camera.position.clone();

    t.equal('E → 상호작용', sim.interaction.press(), 'interact');
    t.equal('상태 DRONE_LINK_TRANSITION', sim.gsm.current, GameState.DRONE_LINK_TRANSITION);
    t.check('인간 이동 잠금 (setMovementEnabled(false))', !sim.human.isMovementEnabled);
    t.equal('단계 zoom', sim.link.phase, 'zoom');
    run(sim, CT.zoomDurationSec * 0.5);
    const zoomTarget = new THREE.Vector3();
    sim.hangar.console.zoomPose(zoomTarget, new THREE.Vector3());
    const half = sim.camera.position.distanceTo(zoomTarget) / eyeBefore.distanceTo(zoomTarget);
    t.check('줌 중간: 카메라가 모니터 쪽으로 다가가는 중', half > 0.05 && half < 0.95, `남은 거리 비율 ${half.toFixed(2)}`);
    t.check('줌 중간: FOV 70 → 62 사이', sim.camera.fov < H.camera.fovDeg && sim.camera.fov > CT.zoomFovDeg, `${sim.camera.fov.toFixed(1)}°`);
    t.check('줌 중에는 인간이 아직 활성', sim.human.isActive && !sim.drone.isActive);

    let syncAt = -1;
    let glitchStart = -1;
    const t0 = sim.time;
    run(sim, CT.zoomDurationSec, () => {
      if (sim.link.phase === 'sync') {
        syncAt = sim.time - t0 + CT.zoomDurationSec * 0.5;
        glitchStart = sim.effects.overrides.syncGlitch;
        return true;
      }
    });
    t.near('0.65초에 동기화 단계 시작', syncAt, CT.zoomDurationSec, DT * 1.5);
    t.check('동기화 시작 직후 uSyncGlitch ≈ 1', glitchStart > 0.9, glitchStart.toFixed(3));
    t.check('Human.deactivate (콜라이더 끔) → Drone.activate', !sim.human.isActive && !(sim.human.physicsCollider?.isEnabled() ?? true) && sim.drone.isActive);
    const dp = sim.drone.interpolatedPosition;
    t.check('드론은 외부 해치 출격 자세', Math.hypot(dp.x - EXTERIOR_DRONE_SPAWN.position.x, dp.z - EXTERIOR_DRONE_SPAWN.position.z) < 0.05, `(${dp.x.toFixed(2)}, ${dp.z.toFixed(2)})`);
    t.near('게이지 ResetToFull', sim.ex.gauge.currentGauge, sim.ex.gauge.maxGauge, 1e-6);
    run(sim, CT.syncStaticDurationSec * 0.5);
    const midGlitch = sim.effects.overrides.syncGlitch;
    t.check('동기화 중간 글리치 1 → 0 감소 중', midGlitch > 0.2 && midGlitch < 0.8, midGlitch.toFixed(3));
    t.check('외벽 셔터·바닥 해치 열리는 중', sim.hangar.structure.hatch.openAmount > 0 && sim.hangar.structure.hatch.targetOpen);
    run(sim, CT.syncStaticDurationSec * 0.5 + 2 * DT);
    t.equal('0.35초 뒤 DRONE_SORTIE_FPV', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    t.equal('글리치 해제', sim.effects.overrides.syncGlitch, 0);
    t.check('카메라 덮어쓰기 해제 → 드론 눈을 따름', !sim.link.cameraOverride.active && Math.abs(sim.camera.fov - droneConfig.camera.fovDeg) < 1e-6);
    run(sim, CT.hatchOpenDurationSec);
    t.equal('해치 완전 개방', sim.hangar.structure.hatch.openAmount, 1);
    t.equal('단계 기록', sim.events.linkPhases.join(','), 'zoom,sync,sortie');

    // 출격: 원석 수집 → 해치 귀환
    loadTestCargo(sim, 10);
    teleportDrone(sim, 0, -8);
    run(sim, 0.2);
    teleportDrone(sim, 0, -0.4);
    run(sim, 0.3, () => sim.gsm.current === GameState.DRONE_RETURN_NORMAL);
    t.equal('해치 센서 → DRONE_RETURN_NORMAL', sim.gsm.current, GameState.DRONE_RETURN_NORMAL);
    let returnedAt = -1;
    const r0 = sim.time;
    run(sim, SEQ.normalDeconDurationSec + 0.3, () => {
      if (sim.gsm.current === GameState.BUNKER_FPS) {
        returnedAt = sim.time - r0;
        return true;
      }
    });
    t.near('1.5초 제염 뒤 BUNKER_FPS', returnedAt, SEQ.normalDeconDurationSec, DT * 2);
    t.check('드론 비활성화 (콜라이더 끔)', !sim.drone.isActive && !(sim.drone.physicsCollider?.isEnabled() ?? false));
    t.check('인간 활성화', sim.human.isActive && (sim.human.physicsCollider?.isEnabled() ?? false));
    const hp = sim.human.interpolatedPosition;
    t.check('콘솔 앞 서는 자리로 복귀', Math.hypot(hp.x - stand.position.x, hp.z - stand.position.z) < 0.05, `(${hp.x.toFixed(2)}, ${hp.z.toFixed(2)})`);
    t.near('콘솔을 바라봄 (Yaw)', sim.human.yaw, stand.yawRad, 1e-6);
    run(sim, 0.1);
    t.near('다시 1.8m 눈높이', eyeAboveGround(sim), 1.8, 0.01);
    t.near('카메라 = 인간 눈 (FOV 70)', sim.camera.fov, H.camera.fovDeg, 1e-6);
    t.check('이동 다시 가능', sim.human.isMovementEnabled);
    t.equal('회수함 슬래그 바구니 수량 = 재고 10', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), 10);
    t.equal('재고 슬래그 10', sim.inventory.binAmount(RawMaterialType.VolcanicSlag), 10);
    t.check('Legs 석화 파츠 실물 스폰 (InBunkerRecoveryBin)', sim.hangar.bin.allPartItems.some((p) => p.partId === 'Legs' && p.partState === PartLifecycleState.InBunkerRecoveryBin));
    t.check('PartLifecycleChanged(Legs, InBunkerRecoveryBin) 발행', sim.events.partChanges.includes('Legs:InBunkerRecoveryBin'));
    const spawned = sim.events.binSpawned.at(-1);
    t.check('RecoveryBinSpawned: normal · 바구니 10 · Legs', spawned?.kind === 'normal' && spawned.crates.length === 1 && spawned.crates[0].units === 10 && spawned.parts.join() === 'Legs', JSON.stringify(spawned));
    t.check('핸드오프 → 벙커 단계 순서', sim.events.linkPhases.slice(-2).join(',') === 'handoffToBunker,bunker', sim.events.linkPhases.join(','));
    run(sim, CT.hatchOpenDurationSec + 0.1);
    t.equal('해치 닫힘', sim.hangar.structure.hatch.openAmount, 0);
    // 다시 출격 가능
    t.check('같은 콘솔에서 다시 출격 가능', sim.link.canBegin());
  });
  return finishTest('2', '콘솔 전체 루프: E → 줌 0.65s → 동기화 0.35s → 출격 → 귀환 → 제염 → 콘솔 앞 1.8m', t);
}

// ───────────── 3. 기체 격리 ─────────────
function testIsolation(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const bunker = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('벙커: FPV 피드(열기·스캔라인) 셰이더 꺼짐', !bunker.fpvFeedPass);
    t.check('벙커: 드론 FPV HUD(레티클) 꺼짐', !bunker.fpvHud);
    t.check('벙커: 드론 치즐 뷰모델 꺼짐', !bunker.droneViewmodel);
    t.check('벙커: 벙커 조준점 켜짐', bunker.bunkerHud);

    const stand = sim.hangar.console.standingPose();
    sim.rigs.activate(sim.human.stage, stand);
    sim.world.step();
    run(sim, 0.1);
    const humanCenter = sim.human.interpolatedPosition.clone();
    sim.interaction.press();
    run(sim, 0.2);
    const zoom = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('줌 단계: FPV 피드·HUD 아직 꺼짐 (모니터로 다가가는 1인칭 화면)', !zoom.fpvFeedPass && !zoom.fpvHud && !zoom.bunkerHud);
    run(sim, CT.zoomDurationSec + CT.syncStaticDurationSec);
    t.equal('출격 상태', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    const sortie = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('출격: FPV 피드·HUD·치즐 뷰모델 켜짐, 벙커 조준점 꺼짐', sortie.fpvFeedPass && sortie.fpvHud && sortie.droneViewmodel && !sortie.bunkerHud);
    t.check('출격 중 인간 콜라이더 꺼짐', !(sim.human.physicsCollider?.isEnabled() ?? true));
    // 인간이 서 있던 자리에 같은 크기 캡슐을 놓아 겹치는 것이 있는지: 인간 몸이 남아 있으면 걸린다
    const cap = new RAPIER.Capsule(H.collider.capsuleHalfHeight, H.collider.capsuleRadius);
    let blockers = 0;
    sim.world.intersectionsWithShape(humanCenter, { x: 0, y: 0, z: 0, w: 1 }, cap, () => {
      blockers++;
      return true;
    }, undefined, ((CollisionLayer.Human << 16) | CollisionLayer.Human) >>> 0);
    t.equal('출격 중 인간이 서 있던 자리에 막는 몸이 없음', blockers, 0);
    t.check('출격 중 시선 상호작용 정지 (포커스 없음)', sim.interaction.focus.entry === null);
    // 드론이 인간 자리로 들어가 보기 (콘솔 앞): 해치 셔터 안쪽은 벽이므로 드론을 직접 그 자리로 옮겨 움직여 본다
    sim.drone.activateRig({ position: { x: stand.position.x + 1, y: 0, z: stand.position.z }, yawRad: deg(90), pitchRad: 0 });
    sim.drone.setMovementEnabled(true);
    sim.world.step();
    sim.drone.setMoveInput({ forward: 1, right: 0 });
    const before = sim.drone.interpolatedPosition.clone();
    run(sim, 0.4);
    sim.drone.setMoveInput({ forward: 0, right: 0 });
    const moved = sim.drone.interpolatedPosition.clone().sub(before);
    t.check('드론이 인간이 서 있던 자리를 막힘 없이 통과', Math.abs(moved.x) > 1.2, `x 이동 ${moved.x.toFixed(2)} m`);
    // 다시 외부로 돌려놓고 긴급 회수로 벙커 복귀
    teleportDrone(sim, 0, -20);
    run(sim, 0.1);
    sim.ex.gauge.debugSetGauge(0);
    run(sim, SEQ.emergencyStaticDurationSec + SEQ.recoveryReportDurationSec + 0.3);
    t.equal('벙커 복귀', sim.gsm.current, GameState.BUNKER_FPS);
    const back = resolveViewLayers(sim.gsm.current, sim.drone.isActive);
    t.check('복귀 후: FPV 피드·HUD·뷰모델 꺼짐, 벙커 조준점 켜짐', !back.fpvFeedPass && !back.fpvHud && !back.droneViewmodel && back.bunkerHud);
    t.check('복귀 후: 드론 콜라이더 꺼짐 / 인간 콜라이더 켜짐', !(sim.drone.physicsCollider?.isEnabled() ?? false) && (sim.human.physicsCollider?.isEnabled() ?? false));
    const o = sim.effects.overrides;
    t.equal('복귀 후: 피드 덮어쓰기 모두 0', o.syncGlitch + o.staticAmount + o.blackout + o.wash + o.frost + o.forcePulse, 0);
    t.check('복귀 후: 드론 눈 앵커 숨김, 인간 눈 앵커 표시', !sim.drone.getCameraAnchor().node.visible && sim.human.eyeNode.visible);
  });
  return finishTest('3', '기체 격리: 출격 중 인간 콜라이더 꺼짐 · 벙커에서 FPV 레티클·열기 셰이더 꺼짐', t);
}

// ───────────── 4. 회수함 스폰 + 운반 ─────────────
function testBinAndCarry(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const sim = createSim();
    sim.inventory.depositToBin(RawMaterialType.VolcanicSlag, 23);
    const spawned = sim.hangar.bin.reconcile('normal');
    t.equal('23개 → 바구니 10/10/3', spawned.crates.map((c) => c.units).join('/'), '10/10/3');
    t.equal('바구니 수량 합 = 재고', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), sim.inventory.binAmount(RawMaterialType.VolcanicSlag));
    t.equal('다시 맞춰도 중복 스폰 없음', sim.hangar.bin.reconcile('normal').crates.length, 0);
    run(sim, 1.5);
    const b = hangarConfig.layout.recoveryBin;
    const inside = sim.hangar.bin.allCrates.every((c) => {
      const p = c.worldCenter(new THREE.Vector3()).sub(sim.hangar.origin);
      return Math.abs(p.x - b.position[0]) < b.sizeMeters[0] / 2 && Math.abs(p.z - b.position[2]) < b.sizeMeters[2] / 2 && p.y > 0 && p.y < b.sizeMeters[1] + 0.2;
    });
    t.check('물리로 떨어진 바구니 3개가 회수함 안에 안착', inside);
    t.check('바구니가 멈춤 (잠듦 또는 속도 ≈ 0)', sim.hangar.bin.allCrates.every((c) => c.rigidBody.isSleeping() || Math.hypot(c.rigidBody.linvel().x, c.rigidBody.linvel().y, c.rigidBody.linvel().z) < 0.05));

    // 회수함 앞에서 바구니를 바라보고 E
    standAt(sim, b.position[0], b.position[2] + 1.7, 0);
    const crate = [...sim.hangar.bin.allCrates].sort((a, c) => a.worldCenter(new THREE.Vector3()).z - c.worldCenter(new THREE.Vector3()).z).at(-1)!;
    lookAtWorld(sim, crate.worldCenter(new THREE.Vector3()));
    const f = sim.interaction.focus;
    t.check('바구니 포커스 라벨 "[E] 화산 슬래그 원석 바구니 들기 (N)"', f.entry?.kind === 'carryable' && /^\[E\] 화산 슬래그 원석 바구니 들기 \((10|3)\)$/.test(f.prompt ?? ''), f.prompt ?? 'null');
    const focusedItem = f.entry?.kind === 'carryable' ? f.entry.item : null;
    t.equal('E → 들기', sim.interaction.press(), 'pickup');
    t.check('양손 슬롯에 들림 + 강체 꺼짐', sim.carry.heldItem === focusedItem && focusedItem !== null && !focusedItem.rigidBody.isEnabled());
    run(sim, H.carryAnchor.pickupLiftDurationSec + 0.05);
    t.near('들기 애니메이션 완료 (0.28초)', sim.carry.liftProgress, 1, 1e-9);
    const a = H.carryAnchor.localOffset;
    const vp = focusedItem!.visual.position;
    t.check('CarryAnchor (0, −0.32, −0.68) 근처에 고정', Math.abs(vp.x - a[0]) < 0.03 && Math.abs(vp.y - a[1]) < 0.03 && Math.abs(vp.z - a[2]) < 1e-6, `(${vp.x.toFixed(3)}, ${vp.y.toFixed(3)}, ${vp.z.toFixed(3)})`);
    // 시선 회전 → 반대 방향 흔들림 → 멈추면 댐핑 복귀
    let peak = 0;
    for (let i = 0; i < 12; i++) {
      sim.human.applyLookDelta(30, 0);
      frame(sim);
      peak = Math.min(peak, sim.carry.swayOffset.x);
    }
    t.check('오른쪽으로 돌면 바구니가 왼쪽(−x)으로 흔들림, 최대 0.018m', peak < -0.004 && peak >= -H.carryAnchor.swayPosAmount - 1e-6, `${peak.toFixed(4)} m`);
    run(sim, 0.6);
    t.check('멈추면 λ=11 댐핑으로 제자리 복귀', Math.abs(sim.carry.swayOffset.x) < 0.0015, `${sim.carry.swayOffset.x.toFixed(4)} m`);

    // 양손 가득: 다른 바구니 거부
    const other = sim.hangar.bin.allCrates.find((c) => !c.isCarried)!;
    lookAtWorld(sim, other.worldCenter(new THREE.Vector3()));
    const f2 = sim.interaction.focus;
    t.check('다른 바구니 포커스: 막힘 표시', f2.entry?.kind === 'carryable' && f2.blocked, f2.prompt ?? 'null');
    t.equal('E → 거부', sim.interaction.press(), 'denied');
    t.check('거부 안내: 양손 가득', sim.events.notices.at(-1)?.startsWith('양손이 가득 찼습니다') ?? false, sim.events.notices.at(-1));
    t.equal('여전히 첫 바구니만 듦', sim.carry.heldItem, focusedItem);

    // 양손 가득으로 콘솔 접속 → 거부 (상태 그대로)
    sim.rigs.activate(sim.human.stage, sim.hangar.console.standingPose());
    sim.world.step();
    run(sim, 0.1);
    t.equal('들고 있는 동안 콘솔 라벨', sim.interaction.focus.prompt, '드론 원격 관제 콘솔 — 양손의 물체를 먼저 내려놓으세요 [G]');
    sim.interaction.press();
    run(sim, 0.1);
    t.equal('콘솔 거부: BUNKER_FPS 유지', sim.gsm.current, GameState.BUNKER_FPS);
    t.check('콘솔 거부 안내 "먼저 내려놓으세요"', sim.events.notices.at(-1)?.includes('먼저 내려놓으세요') ?? false, sim.events.notices.at(-1));

    // G: 벽 바로 앞이면 거부
    standAt(sim, -6, -hangarConfig.hangarDimensions.lengthMeters / 2 + 0.6, 0);
    const wallDrop = sim.carry.drop();
    t.check('벽 앞 G → 거부 (벽 너머로 떨어뜨리지 않음)', !wallDrop.ok && sim.carry.heldItem === focusedItem);

    // G: 빈 바닥에 안전하게
    standAt(sim, -2, -4, 0);
    const before = sim.human.interpolatedPosition.clone();
    const drop = sim.carry.drop();
    t.check('빈 바닥 G → 0.95m 앞에 내려놓음', drop.ok && drop.forward === H.carryAnchor.dropForwardMeters, JSON.stringify(drop));
    t.equal('양손 비움', sim.carry.heldItem, null);
    run(sim, 1.2);
    const c = focusedItem!.worldCenter(new THREE.Vector3());
    const forwardDist = before.z - c.z;
    t.check('바닥에 안착 (높이 = 바구니 반높이)', Math.abs(c.y - sim.hangar.origin.y - hangarConfig.items.crateSizeMeters[1] / 2) < 0.03, `${(c.y - sim.hangar.origin.y).toFixed(3)} m`);
    t.check('사람 앞 약 0.95m', Math.abs(forwardDist - H.carryAnchor.dropForwardMeters) < 0.12, `${forwardDist.toFixed(2)} m`);
    t.equal('내려놓아도 재고 불변식 유지', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), sim.inventory.binAmount(RawMaterialType.VolcanicSlag));

    // 다시 집어 회수함에 되돌리기
    lookAtWorld(sim, c);
    t.equal('바닥 바구니 다시 들기', sim.interaction.press(), 'pickup');
    standAt(sim, b.position[0], b.position[2] + 1.6, 0);
    lookAtWorld(sim, sim.hangar.toWorld([b.position[0], b.sizeMeters[1] - 0.1, b.position[2] + b.sizeMeters[2] / 2 - 0.03]));
    t.check('회수함 포커스: 되돌려 놓기 라벨', (sim.interaction.focus.prompt ?? '').startsWith('[E] 회수함에 되돌려 놓기'), sim.interaction.focus.prompt ?? 'null');
    t.equal('E → 회수함에 놓기', sim.interaction.press(), 'place');
    run(sim, 1.2);
    const back = (focusedItem as CarryProp).worldCenter(new THREE.Vector3()).sub(sim.hangar.origin);
    t.check('회수함 안으로 돌아감', Math.abs(back.x - b.position[0]) < b.sizeMeters[0] / 2 && Math.abs(back.z - b.position[2]) < b.sizeMeters[2] / 2, `(${back.x.toFixed(2)}, ${back.y.toFixed(2)}, ${back.z.toFixed(2)})`);
  });
  return finishTest('4', '회수함 스폰 + E 집기·흔들림 + 양손 가득·콘솔 거부 + G 내려놓기 + 되돌리기', t);
}

// ───────────── 5. 긴급 회수 → 벙커 ─────────────
function testEmergency(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    sortieFromConsole(sim);
    t.equal('콘솔 출격', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    loadTestCargo(sim, 10);
    teleportDrone(sim, 0, -40);
    run(sim, 0.1);
    sim.ex.gauge.debugSetGauge(0);
    run(sim, 0.1);
    t.equal('게이지 0 → DRONE_RETURN_EMERGENCY', sim.gsm.current, GameState.DRONE_RETURN_EMERGENCY);
    t.check('신호 두절 동안 회수함은 아직 비어 있음', sim.hangar.bin.allCrates.length === 0);
    run(sim, SEQ.emergencyStaticDurationSec + SEQ.recoveryReportDurationSec + 0.2);
    t.equal('BUNKER_FPS 복귀', sim.gsm.current, GameState.BUNKER_FPS);
    const stand = sim.hangar.console.standingPose();
    const hp = sim.human.interpolatedPosition;
    t.check('콘솔 앞 1.8m 인간으로 깔끔하게 복귀', sim.human.isActive && !sim.drone.isActive && Math.hypot(hp.x - stand.position.x, hp.z - stand.position.z) < 0.05);
    run(sim, 0.1);
    t.near('눈높이 1.80m', eyeAboveGround(sim), 1.8, 0.01);
    t.equal('재고 슬래그 7 (10 − floor(10 × 0.35))', sim.inventory.binAmount(RawMaterialType.VolcanicSlag), 7);
    t.equal('회수함에는 손실 뒤 7개만 스폰', sim.hangar.bin.crateUnits(RawMaterialType.VolcanicSlag), 7);
    t.equal('바구니 1개', sim.hangar.bin.allCrates.length, 1);
    t.equal('Legs 실물은 회수함에 없음', sim.hangar.bin.allPartItems.length, 0);
    t.equal('Legs는 필드로 돌아감 (BuriedInField)', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
    const sp = sim.events.binSpawned.at(-1);
    t.check('RecoveryBinSpawned: emergency · 7 · 파츠 없음', sp?.kind === 'emergency' && sp.crates.length === 1 && sp.crates[0].units === 7 && sp.parts.length === 0, JSON.stringify(sp));
    t.check('콘솔 링크 대기 상태로 정리 (덮어쓰기·글리치 없음)', sim.link.phase === 'idle' && !sim.link.cameraOverride.active && sim.effects.overrides.syncGlitch === 0);
    t.check('바로 다시 출격 가능', sim.link.canBegin());
  });
  return finishTest('5', '긴급 회수: 콘솔 앞 1.8m로 깔끔한 복귀 + 손실 뒤 7개만 스폰', t);
}

// ───────────── cfg ─────────────
function testConfig(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    t.equal('humanRig.rigStage 0', H.rigStage, RigStage.HumanBunker);
    t.equal('눈높이 1.8', H.eyeHeightMeters, 1.8);
    t.check('캡슐 0.62/0.32 · 단차 0.25 · 경사 42', H.collider.capsuleHalfHeight === 0.62 && H.collider.capsuleRadius === 0.32 && H.collider.maxStepHeight === 0.25 && H.collider.maxSlopeAngleDeg === 42);
    t.check('걷기 4.4 · 달리기 6.2 · 가속 16 · 감속 20 · 중력 −19.62', H.movement.walkSpeed === 4.4 && H.movement.sprintSpeed === 6.2 && H.movement.accelLambda === 16 && H.movement.decelLambda === 20 && H.movement.gravity === -19.62);
    t.check('FOV 70 · 감도 0.0022 · Pitch −78/82 · 바운스 1.85Hz/0.018m', H.camera.fovDeg === 70 && H.camera.mouseSensitivity === 0.0022 && H.camera.minPitchDeg === -78 && H.camera.maxPitchDeg === 82 && H.camera.footstepBobFreqHz === 1.85 && H.camera.footstepBobAmpMeters === 0.018);
    t.check('상호작용 2.4m / 반지름 0.08', H.interaction.reachMeters === 2.4 && H.interaction.raycastRadiusMeters === 0.08);
    t.check('운반 앵커 (0, −0.32, −0.68) · 흔들림 0.018 · λ 11', H.carryAnchor.localOffset.join() === '0,-0.32,-0.68' && H.carryAnchor.swayPosAmount === 0.018 && H.carryAnchor.swayDampingLambda === 11);
    const d = hangarConfig.hangarDimensions;
    t.check('격납고 24 × 30 × 14 · 캣워크 4.6 · 원점 (0, 0, 18)', d.widthMeters === 24 && d.lengthMeters === 30 && d.ceilingHeightMeters === 14 && d.catwalkHeightMeters === 4.6 && d.bunkerOriginOffset.join() === '0,0,18');
    t.check('콘솔 전환 0.65 / 0.35 / 0.5 · 카메라 오프셋 (0, 0.42, 0.55)', CT.zoomDurationSec === 0.65 && CT.syncStaticDurationSec === 0.35 && CT.hatchOpenDurationSec === 0.5 && CT.consoleCameraOffset.join() === '0,0.42,0.55');
    t.near('입구 벽 = 외부 지형 끝 (rearBoundaryZ)', d.bunkerOriginOffset[2] - d.lengthMeters / 2, zonesConfig.terrain.rearBoundaryZ, 1e-9);
    t.near('외부 지붕 안테나 받침 높이 = 천장 + 지붕 두께', zonesConfig.landmarks.bunkerAntennaBaseY, d.ceilingHeightMeters + d.roofThicknessMeters, 1e-9);
    const entranceZ = d.bunkerOriginOffset[2] - d.lengthMeters / 2;
    const intruders = buildBoundaryWalls(zonesConfig).filter((w) => w.centerZ + w.halfZ > entranceZ + 1e-6 && Math.abs(w.centerX) - w.halfX < d.widthMeters / 2 - 1e-6);
    t.equal('외부 경계 능선이 격납고 안(입구 벽 선 뒤 · 폭 안)으로 파고들지 않음', intruders.map((w) => w.id).join(), '');
    t.check('입구 벽 선에 닿는 능선은 끝 맞춤(flushEnds)', buildBoundaryWalls(zonesConfig).filter((w) => Math.abs(w.centerZ + w.halfZ - entranceZ) < 1e-6).every((w) => w.flushEnds === true));
    const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    const r1 = clone(rawHangar);
    r1.hangarDimensions.bunkerOriginOffset = [0, 0, 20];
    t.throws('입구 벽이 외부 지형 끝과 어긋나면 거부', () => parseBunkerHangarConfig(r1));
    const r2 = clone(rawHangar);
    r2.hangarDimensions.stairRiserMeters = 0.3;
    t.throws('계단 단 높이 > 최대 단차면 거부 (올라갈 수 없는 계단)', () => parseBunkerHangarConfig(r2));
    const r3 = clone(rawHangar);
    r3.layout.titanDock.heightMeters = 13;
    t.throws('타이탄 도크가 크레인 레일보다 높으면 거부', () => parseBunkerHangarConfig(r3));
    const r4 = clone(rawHangar);
    r4.humanRig.rigStage = 1;
    t.throws('humanRig.rigStage ≠ HumanBunker 거부', () => parseBunkerHangarConfig(r4));
  });
  return finishTest('cfg', '벙커 설정 명세 수치·교차 검증', t);
}

export async function runStep5Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testHangarScale(), testConsoleLoop(), testIsolation(), testBinAndCarry(), testEmergency(), testConfig()];
  return buildReport('Step 5 개방형 수직 격납고 벙커 · 인간 1.8m · 콘솔 링크 전환 검증', tests, output);
}
```

## 신규 — `src/Rigs/Human/HumanBunkerRig.ts` (371줄)

```ts
/**
 * Step 5 벙커 인간 1인칭 리그 (IPlayerRig, 눈높이 1.8m).
 * - Rapier 운동학 캡슐(반지름 0.32m, 반높이 0.62m) + 캐릭터 컨트롤러로 걷기/달리기, 계단 자동 오르기.
 * - 시선: Yaw·Pitch만 (Roll 0), BUNKER_FPS 상태에서만 마우스 입력을 받는다.
 * - 보행 카메라 바운스: 속도에 비례한 진폭(최대 footstepBobAmpMeters), 바운스 골마다 철판 발소리 신호.
 * - 계단에서 발밑 높이가 단번에 바뀌어도 눈높이는 지수 댐핑으로 부드럽게 따라간다.
 * 0.8m 드론과 상호 배타적으로 활성화된다 (RigRegistry가 교체, 비활성 시 콜라이더도 끈다).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { CameraAnchor, RigSpawnPose } from '../../Core/Contracts/CommonTypes.ts';
import type { IPlayerRig } from '../../Core/Contracts/IPlayerRig.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { Signal } from '../../Core/Events/Signal.ts';
import type { Unsubscribe } from '../../Core/Events/Signal.ts';
import { evaluateDampingAlpha } from '../../Core/Formulas/Damping.ts';
import { GROUPS_HUMAN, QUERY_DROP_SURFACE } from '../../Core/Physics/CollisionGroups.ts';
import { GAME_STATE_POLICIES, GameState } from '../../Core/StateMachine/GameState.ts';
import type { HumanRigConfig } from '../../Data/Configs/BunkerHangarConfig.ts';
import { RigStage } from '../../Data/Enums/index.ts';

export interface HumanMoveInput {
  readonly forward: number;
  readonly right: number;
  readonly sprint: boolean;
}

export interface HumanBunkerRigOptions {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly config: HumanRigConfig;
  readonly bus: GameEventBus;
  readonly parent: THREE.Object3D;
  /** 생성 시점의 게임 상태 (상태 변경 이벤트가 오기 전 시선 입력 허용 여부). 기본 BUNKER_FPS = 게임 시작 상태. */
  readonly initialState?: GameState;
}

export interface FootstepEvent {
  /** 0~1: 걷기 속도 기준 세기 (달리면 1을 넘을 수 있어 1로 자른다). */
  readonly intensity: number;
  readonly sprinting: boolean;
}

/** 보행 바운스 수식: 위상(사이클 수)과 속도 비율로 카메라 Y 오프셋. */
export function evaluateFootstepBob(cycles: number, speedRatio: number, ampMeters: number): number {
  return ampMeters * Math.min(1, Math.max(0, speedRatio)) * Math.sin(cycles * Math.PI * 2);
}

/** 발소리 시점: 바운스가 골(사이클 0.75 지점)을 지날 때. */
export function crossedFootstep(prevCycles: number, cycles: number): boolean {
  return Math.floor(prevCycles - 0.75) !== Math.floor(cycles - 0.75);
}

export class HumanBunkerRig implements IPlayerRig {
  readonly stage = RigStage.HumanBunker;
  readonly eyeHeightMeters: number;
  readonly eyeNode = new THREE.Object3D();
  readonly onFootstep = new Signal<FootstepEvent>('HumanFootstep');

  private readonly rapier: typeof RAPIER;
  private readonly world: RAPIER.World;
  private readonly config: HumanRigConfig;
  private readonly unsubscribers: Unsubscribe[] = [];
  private body: RAPIER.RigidBody | null = null;
  private collider: RAPIER.Collider | null = null;
  private controller: RAPIER.KinematicCharacterController | null = null;

  private active = false;
  private movementEnabled = false;
  private lookEnabled = false;
  private grounded = false;
  private input: HumanMoveInput = { forward: 0, right: 0, sprint: false };
  private readonly position = new THREE.Vector3();
  private readonly previousPosition = new THREE.Vector3();
  private readonly renderPosition = new THREE.Vector3();
  private readonly velocityXZ = new THREE.Vector2();
  private velocityY = 0;
  private groundY = 0;
  private previousGroundY = 0;
  private smoothedGroundY = 0;
  private yawRad = 0;
  private pitchRad = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private yawRateValue = 0;
  private pitchRateValue = 0;
  private bobCycles = 0;
  private bobOffset = 0;

  constructor(options: HumanBunkerRigOptions) {
    this.rapier = options.rapier;
    this.world = options.world;
    this.config = options.config;
    this.eyeHeightMeters = options.config.eyeHeightMeters;
    this.eyeNode.name = 'HumanEyeAnchor';
    this.eyeNode.rotation.order = 'YXZ';
    this.eyeNode.visible = false;
    options.parent.add(this.eyeNode);
    this.unsubscribers.push(
      options.bus.subscribe('GameStateChanged', (e) => {
        this.lookEnabled = GAME_STATE_POLICIES[e.current].view === 'HumanFPS';
      }),
    );
    this.lookEnabled = GAME_STATE_POLICIES[options.initialState ?? GameState.BUNKER_FPS].view === 'HumanFPS';
  }

  // ───────────── IPlayerRig ─────────────

  get isActive(): boolean {
    return this.active;
  }

  activateRig(spawnPose: RigSpawnPose): void {
    this.ensurePhysics();
    const center = new THREE.Vector3(spawnPose.position.x, spawnPose.position.y + this.centerToGround, spawnPose.position.z);
    this.position.copy(center);
    this.previousPosition.copy(center);
    this.renderPosition.copy(center);
    this.body!.setTranslation(center, true);
    this.body!.setNextKinematicTranslation(center);
    this.collider!.setEnabled(true);
    this.velocityXZ.set(0, 0);
    this.velocityY = 0;
    this.groundY = this.previousGroundY = this.smoothedGroundY = spawnPose.position.y;
    this.input = { forward: 0, right: 0, sprint: false };
    this.setLook(spawnPose.yawRad, spawnPose.pitchRad ?? 0);
    this.lastYaw = this.yawRad;
    this.lastPitch = this.pitchRad;
    this.yawRateValue = this.pitchRateValue = 0;
    this.bobCycles = 0;
    this.bobOffset = 0;
    this.placeEye();
    this.eyeNode.visible = true;
    this.active = true;
  }

  deactivateRig(): void {
    this.active = false;
    this.setMovementEnabled(false);
    // 비활성 기체의 캡슐이 길을 막지 않게 충돌체를 완전히 끈다
    this.collider?.setEnabled(false);
    this.eyeNode.visible = false;
  }

  setMovementEnabled(enabled: boolean): void {
    this.movementEnabled = enabled;
    if (!enabled) {
      this.velocityXZ.set(0, 0);
      this.input = { forward: 0, right: 0, sprint: false };
    }
  }

  getCameraAnchor(): CameraAnchor {
    return { node: this.eyeNode, eyeHeightMeters: this.eyeHeightMeters, fovDeg: this.config.camera.fovDeg };
  }

  // ───────────── 조작 ─────────────

  get isMovementEnabled(): boolean {
    return this.movementEnabled;
  }

  get isLookEnabled(): boolean {
    return this.lookEnabled && this.active;
  }

  setMoveInput(input: HumanMoveInput): void {
    if (!this.movementEnabled) return;
    const clamp = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
    this.input = { forward: clamp(input.forward), right: clamp(input.right), sprint: input.sprint };
  }

  applyLookDelta(movementX: number, movementY: number): void {
    if (!this.isLookEnabled) return;
    const s = this.config.camera.mouseSensitivity;
    this.setLook(this.yawRad - movementX * s, this.pitchRad - movementY * s);
  }

  setLook(yawRad: number, pitchRad: number): void {
    const cam = this.config.camera;
    this.yawRad = yawRad;
    this.pitchRad = THREE.MathUtils.clamp(pitchRad, THREE.MathUtils.degToRad(cam.minPitchDeg), THREE.MathUtils.degToRad(cam.maxPitchDeg));
    this.eyeNode.rotation.set(this.pitchRad, this.yawRad, 0, 'YXZ');
  }

  // ───────────── 조회 ─────────────

  get yaw(): number {
    return this.yawRad;
  }

  get pitch(): number {
    return this.pitchRad;
  }

  get roll(): number {
    return this.eyeNode.rotation.z;
  }

  /** 렌더 프레임당 시선 회전 속도 (rad/s) — 운반 스웨이용. */
  get yawRate(): number {
    return this.yawRateValue;
  }

  get pitchRate(): number {
    return this.pitchRateValue;
  }

  get centerToGround(): number {
    const c = this.config.collider;
    return c.capsuleHalfHeight + c.capsuleRadius + c.skinOffset;
  }

  get physicsCollider(): RAPIER.Collider | null {
    return this.collider;
  }

  get interpolatedPosition(): THREE.Vector3 {
    return this.renderPosition;
  }

  get groundHeight(): number {
    return this.groundY;
  }

  get smoothedGroundHeight(): number {
    return this.smoothedGroundY;
  }

  get horizontalSpeed(): number {
    return this.velocityXZ.length();
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  get currentBobOffset(): number {
    return this.bobOffset;
  }

  get maxSpeed(): number {
    return this.input.sprint ? this.config.movement.sprintSpeed : this.config.movement.walkSpeed;
  }

  /** 눈 위치(월드)와 정면 방향. */
  eyeRay(outOrigin: THREE.Vector3, outForward: THREE.Vector3): void {
    this.eyeNode.updateWorldMatrix(true, false);
    this.eyeNode.getWorldPosition(outOrigin);
    outForward.set(0, 0, -1).applyQuaternion(this.eyeNode.getWorldQuaternion(new THREE.Quaternion())).normalize();
  }

  // ───────────── 틱 ─────────────

  fixedUpdate(dt: number): void {
    if (!this.active || !this.collider || !this.controller || !this.body) return;
    this.previousPosition.copy(this.position);
    this.previousGroundY = this.groundY;
    const m = this.config.movement;

    let dx = 0;
    let dz = 0;
    if (this.movementEnabled) {
      const yaw = this.yawRad;
      dx = -Math.sin(yaw) * this.input.forward + Math.cos(yaw) * this.input.right;
      dz = -Math.cos(yaw) * this.input.forward - Math.sin(yaw) * this.input.right;
      const len = Math.hypot(dx, dz);
      if (len > 1) {
        dx /= len;
        dz /= len;
      }
    }
    const hasInput = dx !== 0 || dz !== 0;
    const speed = this.input.sprint ? m.sprintSpeed : m.walkSpeed;
    const alpha = evaluateDampingAlpha(hasInput ? m.accelLambda : m.decelLambda, dt);
    this.velocityXZ.x += (dx * speed - this.velocityXZ.x) * alpha;
    this.velocityXZ.y += (dz * speed - this.velocityXZ.y) * alpha;
    if (!hasInput && this.velocityXZ.lengthSq() < 1e-6) this.velocityXZ.set(0, 0);

    this.velocityY = this.grounded ? Math.min(0, this.velocityY) : this.velocityY;
    this.velocityY += m.gravity * dt;

    const desired = { x: this.velocityXZ.x * dt, y: this.velocityY * dt, z: this.velocityXZ.y * dt };
    this.controller.computeColliderMovement(this.collider, desired, this.rapier.QueryFilterFlags.EXCLUDE_SENSORS, GROUPS_HUMAN);
    const moved = this.controller.computedMovement();
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.velocityY < 0) this.velocityY = 0;
    this.position.set(this.position.x + moved.x, this.position.y + moved.y, this.position.z + moved.z);
    this.body.setNextKinematicTranslation(this.position);
    this.groundY = this.probeGroundY();
  }

  /** 렌더 틱: 보간 + 계단 눈높이 댐핑 + 보행 바운스 + 발소리. */
  update(dt: number, alpha: number): void {
    if (!this.active) return;
    const a = Math.max(0, Math.min(1, alpha));
    this.renderPosition.lerpVectors(this.previousPosition, this.position, a);
    const ground = this.previousGroundY + (this.groundY - this.previousGroundY) * a;
    // 위로 오르는 계단은 댐핑, 내려가거나 큰 낙차(>0.5m)는 즉시 따라간다 (바닥 밑으로 눈이 꺼지지 않게)
    const diff = ground - this.smoothedGroundY;
    if (diff < 0 || diff > 0.5) this.smoothedGroundY = ground;
    else this.smoothedGroundY += diff * evaluateDampingAlpha(this.config.camera.stepHeightDampingLambda, dt);

    const cam = this.config.camera;
    const ratio = this.grounded ? this.horizontalSpeed / this.config.movement.walkSpeed : 0;
    const prev = this.bobCycles;
    if (ratio > 0.05) this.bobCycles += cam.footstepBobFreqHz * Math.min(ratio, this.config.movement.sprintSpeed / this.config.movement.walkSpeed) * dt;
    else this.bobCycles = Math.round(this.bobCycles * 2) / 2; // 멈추면 중립 위상으로 정리
    this.bobOffset = evaluateFootstepBob(this.bobCycles, ratio, cam.footstepBobAmpMeters);
    if (ratio > 0.05 && crossedFootstep(prev, this.bobCycles)) {
      this.onFootstep.emit({ intensity: Math.min(1, ratio), sprinting: this.input.sprint });
    }

    if (dt > 0) {
      this.yawRateValue = wrapAngle(this.yawRad - this.lastYaw) / dt;
      this.pitchRateValue = (this.pitchRad - this.lastPitch) / dt;
    }
    this.lastYaw = this.yawRad;
    this.lastPitch = this.pitchRad;
    this.placeEye();
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    if (this.controller) this.world.removeCharacterController(this.controller);
    if (this.body) this.world.removeRigidBody(this.body);
    this.controller = null;
    this.body = null;
    this.collider = null;
    this.eyeNode.removeFromParent();
  }

  // ───────────── 내부 ─────────────

  private placeEye(): void {
    this.eyeNode.position.set(this.renderPosition.x, this.smoothedGroundY + this.eyeHeightMeters + this.bobOffset, this.renderPosition.z);
    this.eyeNode.rotation.set(this.pitchRad, this.yawRad, 0, 'YXZ');
  }

  private probeGroundY(): number {
    const fallback = this.position.y - this.centerToGround;
    if (!this.grounded || !this.collider || !this.body) return fallback;
    const reach = this.centerToGround + this.config.collider.snapToGroundDistance;
    const ray = new this.rapier.Ray({ x: this.position.x, y: this.position.y, z: this.position.z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, reach, true, undefined, QUERY_DROP_SURFACE, this.collider, this.body);
    return hit ? Math.max(this.position.y - hit.timeOfImpact, fallback) : fallback;
  }

  private ensurePhysics(): void {
    if (this.body) return;
    const R = this.rapier;
    const c = this.config.collider;
    this.body = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().lockRotations());
    this.collider = this.world.createCollider(
      R.ColliderDesc.capsule(c.capsuleHalfHeight, c.capsuleRadius).setCollisionGroups(GROUPS_HUMAN).setSolverGroups(GROUPS_HUMAN),
      this.body,
    );
    const controller = this.world.createCharacterController(c.skinOffset);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.enableAutostep(c.maxStepHeight, c.autostepMinWidth, false);
    controller.enableSnapToGround(c.snapToGroundDistance);
    controller.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(c.maxSlopeAngleDeg));
    controller.setMinSlopeSlideAngle(THREE.MathUtils.degToRad(c.maxSlopeAngleDeg + 2));
    controller.setSlideEnabled(true);
    this.controller = controller;
  }
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
```

## 수정 — `src/Bunker/README.md` (20줄)

```md
# Bunker

Step 5: 개방형 수직 격납고 벙커 화이트박스 + 인간 1.8m 1인칭 조작 + 드론 원격 관제 콘솔 전환.
작은 방으로 나누지 않은 24 × 30 × 14m 한 공간이며, 벙커 원점은 월드 (0, 0, 18)이다 (입구 벽 = 외부 지형 끝 z 3).

| 폴더/파일 | 역할 |
|---|---|
| `BunkerHangar.ts` | 격납고 전체 조립 (`buildBunkerHangar`), 조명 블렌드, 좌표 변환 |
| `ViewLayers.ts` | 기체별 화면 요소 격리 규칙 (FPV 피드·HUD·뷰모델 / 벙커 조준점) — main과 검증기가 공용 |
| `Hangar/HangarKit.ts` | 팔레트·재질·상자/콜라이더 공용 함수, 포커스 하이라이트 |
| `Hangar/HangarStructure.ts` | 바닥·벽·지붕, 2층 캣워크(4.6m)·계단, 천장 갠트리 크레인, 잠긴 2단계 에어락 / 3단계 초대형 방폭문, 드론 해치 |
| `Hangar/HangarDocks.ts` | 엑소슈트 조립 도크(파츠 LED 5개·레버) + 비어 있는 타이탄 도크 |
| `Hangar/HangarWorkshops.ts` | 2차 가공 공방 받침대 3종(컨베이어 소켓 잠김) · 파츠 복원대 · 업그레이드 단말 |
| `Carry/` | 양손 운반 (`CarrySlotController`: 들기 0.28초·흔들림·G 내려놓기), 원석 바구니·파츠 실물 |
| `Interaction/` | 시선 구 캐스트 2.4m 상호작용, 벙커 HUD(조준점·라벨·안내·운반 표시) |
| `Recovery/BunkerRecoveryBin.ts` | 재고 ↔ 회수함 실물 맞추기 (바구니 10개 단위, 손실 뒤 남은 양만 스폰) |
| `Console/` | 원격 관제 콘솔(모니터 미리보기), 0.65초 줌 → 0.35초 동기화 글리치 → 출격 / 귀환 핸드오프 |

검증: `node src/Debug/runVerifiers.ts` (Step 5 = `Debug/Step5BunkerVerifier.ts`), 브라우저 `window.__volcano.bunker`, 키 6·7·8·U.
Step 6~8 예정: 2차 가공 공방 3종 물리 공정(`IProcessingStation`), 파츠 복원, 엑소슈트 조립.
```

## 수정 — `src/Core/Contracts/index.ts` (10줄)

```ts
export type * from './CommonTypes.ts';
export type * from './HarvestTypes.ts';
export type * from './IPlayerRig.ts';
export type * from './IHarvestTool.ts';
export type * from './IBreakableNode.ts';
export * from './IGaugeSystem.ts';
export type * from './IProcessingStation.ts';
export type * from './IAttachableConveyorSocket.ts';
export type * from './IInteractable.ts';
export type * from './ICarryableItem.ts';
```

## 수정 — `src/Core/Events/GameEvents.ts` (186줄)

```ts
import type { GameState } from '../StateMachine/GameState.ts';
import type {
  ExosuitPartId,
  PartLifecycleState,
  ProcessedCurrencyType,
  RawMaterialType,
  RigStage,
} from '../../Data/Enums/index.ts';

/** 중앙 EventBus의 강타입 이벤트 페이로드. 발행 시 동결되어 구독자가 바꿀 수 없다. */

export interface GameStateChangedEvent {
  readonly previous: GameState;
  readonly current: GameState;
}

export interface ActiveRigChangedEvent {
  readonly stage: RigStage;
  readonly eyeHeightMeters: number;
}

export interface CargoUpdatedEvent {
  readonly currentLoad: number;
  readonly maxCapacity: number;
}

export interface BunkerInventoryChangedEvent {
  readonly currency: ProcessedCurrencyType;
  readonly newAmount: number;
}

export interface PartLifecycleChangedEvent {
  readonly partId: ExosuitPartId;
  readonly newState: PartLifecycleState;
}

export interface GaugeStateEvent {
  readonly current: number;
  readonly max: number;
  readonly isWarning: boolean;
  readonly isDepleted: boolean;
  /** Step 2 추가(선택): 연속 타격 열 부하 비율 0~1. HUD 열부하 바 표시용. */
  readonly heatLoadRatio?: number;
}

/** Step 2 추가: 드론이 다른 열기 구역에 들어갔을 때. FPV 열기 왜곡 강도의 입력. */
export interface ZoneHeatChangedEvent {
  readonly zoneId: string;
  readonly heatMultiplier: number;
  /** Step 4 추가(선택): 구역 고유 열기 연출 강도 0~1 (uHeatIntensity 하한). 없으면 배율에서 환산. */
  readonly ambientHeatVfxIntensity?: number;
  /** Step 4 추가(선택): HUD 표시용 구역 이름. */
  readonly displayName?: string;
}

export interface UpgradeLevelChangedEvent {
  readonly upgradeId: string;
  readonly newLevel: number;
}

/** 명세 외 추가 이벤트: 벙커 회수함(원자재 더미)이 바뀔 때. 회수함 다이제틱 표시용. */
export interface RecoveryBinChangedEvent {
  readonly material: RawMaterialType;
  readonly newAmount: number;
}

/** Step 3 추가: 적재함이 가득 차 원석을 흡입하지 못했을 때. 귀환을 유도하는 경고음·HUD 입력. */
export interface CargoFullEvent {
  readonly currentLoad: number;
  readonly maxCapacity: number;
  /** 들어가지 못하고 지면에 남은 원석 무게 합. */
  readonly strandedWeight: number;
}

/** Step 3 추가: 치즐 조준 대상이 바뀌었을 때 (null = 조준 대상 없음). 레티클 확장 표시용. */
export interface StrikeTargetChangedEvent {
  readonly nodeId: string | null;
  readonly distanceMeters: number;
  /** 'ray' = 정밀 레이캐스트, 'assist' = 수평 시선 투사 보정. */
  readonly mode: 'ray' | 'assist' | null;
}

/** Step 4 추가: 게이지 비율이 경고 기준(20%) 이하로 막 들어왔을 때 (IGaugeSystem.onWarningThresholdEntered 중계). */
export interface GaugeWarningEnteredEvent {
  readonly ratio: number;
}

/** Step 4 추가: 게이지가 0이 된 순간 (IGaugeSystem.onGaugeDepleted 중계). 긴급 강제 회수 트리거. */
export interface GaugeDepletedEvent {
  readonly heatLoad: number;
}

/** Step 4 추가: 치즐 티어가 모자라 노드가 타격을 튕겨 냈을 때 ("상위 치즐 출력 필요" 다이제틱 표시). */
export interface StrikeBlockedEvent {
  readonly nodeId: string;
  readonly requiredTier: number;
  readonly toolTier: number;
}

/** Step 4 추가: 냉각제 카트리지 사용 결과. */
export interface CoolantUsedEvent {
  readonly restoredGauge: number;
  readonly clearedHeat: number;
  readonly cartridgesLeft: number;
}

/** Step 4 추가: 파츠 스캐너 파동 발동. */
export interface ScannerPulseEvent {
  readonly originX: number;
  readonly originZ: number;
  readonly radiusMeters: number;
  readonly signalCount: number;
}

/** Step 4 추가: 귀환 시퀀스 단계 (정상 제염 / 긴급 강제 회수). */
export interface SortieReturnEvent {
  readonly kind: 'normal' | 'emergency';
  readonly phase: 'started' | 'resolved' | 'completed';
  /** resolved 이후: 회수·손실 수량과 재스폰된 파츠. */
  readonly delivered?: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly lost?: Readonly<Partial<Record<RawMaterialType, number>>>;
  readonly partsDelivered?: readonly ExosuitPartId[];
  readonly partsRespawned?: readonly ExosuitPartId[];
}

/** Step 5 추가: 인간 시선 상호작용 포커스 (레티클 아래 다이제틱 라벨이 구독한다). */
export interface InteractionFocusChangedEvent {
  readonly targetId: string | null;
  /** 예: "[E] 드론 원격 관제 콘솔 접속". 포커스가 없으면 null. */
  readonly prompt: string | null;
  /** 지금은 실행할 수 없는 상호작용인지 (양손 사용 중 등). */
  readonly blocked: boolean;
}

/** Step 5 추가: 양손 운반 슬롯 상태. */
export interface CarrySlotChangedEvent {
  readonly itemId: string | null;
  readonly carryKind: 'RawMaterialCrate' | 'CarryablePart' | null;
  readonly label: string | null;
}

/** Step 5 추가: 다이제틱 안내 한 줄 (팝업 아님). */
export interface BunkerNoticeEvent {
  readonly text: string;
  readonly tone: 'info' | 'warn';
}

/** Step 5 추가: 콘솔 ↔ 드론 시점 전환 단계. */
export interface ConsoleLinkPhaseEvent {
  readonly phase: 'zoom' | 'sync' | 'sortie' | 'handoffToBunker' | 'bunker';
}

/** Step 5 추가: 귀환물이 회수함에 물리 오브젝트로 스폰됨. */
export interface RecoveryBinSpawnedEvent {
  readonly kind: 'normal' | 'emergency';
  readonly crates: readonly { readonly material: RawMaterialType; readonly units: number }[];
  readonly parts: readonly ExosuitPartId[];
}

/** 이벤트 이름 → 페이로드 타입. 새 이벤트는 여기에 한 줄 추가하면 강타입으로 쓸 수 있다. */
export interface GameEventMap {
  GameStateChanged: GameStateChangedEvent;
  ActiveRigChanged: ActiveRigChangedEvent;
  CargoUpdated: CargoUpdatedEvent;
  BunkerInventoryChanged: BunkerInventoryChangedEvent;
  PartLifecycleChanged: PartLifecycleChangedEvent;
  GaugeState: GaugeStateEvent;
  UpgradeLevelChanged: UpgradeLevelChangedEvent;
  RecoveryBinChanged: RecoveryBinChangedEvent;
  ZoneHeatChanged: ZoneHeatChangedEvent;
  CargoFull: CargoFullEvent;
  StrikeTargetChanged: StrikeTargetChangedEvent;
  GaugeWarningEntered: GaugeWarningEnteredEvent;
  GaugeDepleted: GaugeDepletedEvent;
  StrikeBlocked: StrikeBlockedEvent;
  CoolantUsed: CoolantUsedEvent;
  ScannerPulse: ScannerPulseEvent;
  SortieReturn: SortieReturnEvent;
  InteractionFocusChanged: InteractionFocusChangedEvent;
  CarrySlotChanged: CarrySlotChangedEvent;
  BunkerNotice: BunkerNoticeEvent;
  ConsoleLinkPhase: ConsoleLinkPhaseEvent;
  RecoveryBinSpawned: RecoveryBinSpawnedEvent;
}

export type GameEventKey = keyof GameEventMap;
```

## 수정 — `src/Core/Physics/CollisionGroups.ts` (65줄)

```ts
/**
 * Rapier 충돌 그룹 (InteractionGroups = 상위 16비트 소속 | 하위 16비트 상대 필터).
 * 두 콜라이더는 (A.소속 & B.필터) && (B.소속 & A.필터)일 때만 부딪힌다.
 * Step 3: 파쇄 파편이 드론 캡슐 앞길을 막지 않도록 파편과 드론은 서로 필터에서 뺀다.
 */
export const CollisionLayer = {
  World: 1 << 0,
  Drone: 1 << 1,
  BreakableNode: 1 << 2,
  Shard: 1 << 3,
  /** Step 4: 귀환 해치 같은 센서(통과형 트리거). 드론하고만 교차를 감지한다. */
  Trigger: 1 << 4,
  /** Step 5: 벙커 인간 캡슐 (1.8m). */
  Human: 1 << 5,
  /** Step 5: 회수함 바구니·석화 파츠 같은 운반 물체 (동적 강체). */
  CarryProp: 1 << 6,
  /** Step 5: 시선 상호작용 대상 표시 비트 (콘솔·레버·운반 물체·받침대). 충돌이 아니라 질의용이다. */
  Interactable: 1 << 7,
} as const;

export type CollisionLayer = (typeof CollisionLayer)[keyof typeof CollisionLayer];

export function interactionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export function groupsMembership(groups: number): number {
  return (groups >>> 16) & 0xffff;
}

export function groupsFilter(groups: number): number {
  return groups & 0xffff;
}

/** 두 그룹이 서로 부딪히는지 (Rapier 규칙과 같은 판정). */
export function groupsInteract(a: number, b: number): boolean {
  return (groupsMembership(a) & groupsFilter(b)) !== 0 && (groupsMembership(b) & groupsFilter(a)) !== 0;
}

const L = CollisionLayer;

/** 지면·벙커·단차 등 정적 지형. */
export const GROUPS_WORLD = interactionGroups(L.World, L.Drone | L.BreakableNode | L.Shard | L.Human | L.CarryProp);
/** 드론 캡슐: 지형·파괴 노드와만 부딪힌다 (파편 통과). */
export const GROUPS_DRONE = interactionGroups(L.Drone, L.World | L.BreakableNode | L.Trigger);
/** 센서 트리거 (귀환 해치): 드론과만 교차. 지면·조준 질의(QUERY_*)에는 잡히지 않는다. */
export const GROUPS_TRIGGER = interactionGroups(L.Trigger, L.Drone);
/** 파괴 노드 (용암 기포·잔해). */
export const GROUPS_BREAKABLE_NODE = interactionGroups(L.BreakableNode, L.World | L.Drone | L.Shard);
/** 파쇄 파편: 지형·노드·다른 파편과만 부딪힌다. */
export const GROUPS_SHARD = interactionGroups(L.Shard, L.World | L.BreakableNode | L.Shard);
/** Step 5: 벙커 인간 캡슐 — 구조물과 운반 물체에 막힌다 (드론·센서와는 무관). */
export const GROUPS_HUMAN = interactionGroups(L.Human, L.World | L.CarryProp);
/** Step 5: 상호작용 가능한 고정 설비 (콘솔·레버·복원대): 벽처럼 막고 시선 질의에도 잡힌다. */
export const GROUPS_INTERACTABLE_FIXTURE = interactionGroups(L.World | L.Interactable, L.Drone | L.BreakableNode | L.Shard | L.Human | L.CarryProp);
/** Step 5: 운반 물체 (동적 강체): 구조물·다른 운반 물체·인간과 부딪히고 시선 질의에 잡힌다. */
export const GROUPS_CARRY_PROP = interactionGroups(L.CarryProp | L.Interactable, L.World | L.CarryProp | L.Human);
/** Step 5: 인간 시선 질의 — 벽에 가린 대상은 못 잡도록 구조물과 상호작용 대상을 함께 맞힌다. */
export const QUERY_HUMAN_SIGHT = interactionGroups(0xffff, L.World | L.Interactable | L.CarryProp);
/** Step 5: 운반 물체 내려놓기 바닥 탐색 (구조물 + 다른 운반 물체 위). */
export const QUERY_DROP_SURFACE = interactionGroups(0xffff, L.World | L.CarryProp);
/** 질의용: 지형만 / 노드만 / 지형+노드. */
export const QUERY_WORLD_ONLY = interactionGroups(0xffff, L.World);
export const QUERY_NODES_ONLY = interactionGroups(0xffff, L.BreakableNode);
export const QUERY_WORLD_AND_NODES = interactionGroups(0xffff, L.World | L.BreakableNode);
```

## 수정 — `src/Data/Configs/ExteriorZonesConfig.ts` (234줄)

```ts
import { GAUGE_WARNING_RATIO } from '../../Core/Contracts/IGaugeSystem.ts';
import { findUpgrade, loadStage1BalanceConfig } from './ConfigLoader.ts';
import type { Stage1BalanceConfig } from './ConfigSchema.ts';
import { ConfigValidator, deepFreeze } from './ConfigValidator.ts';
import { loadVolcanicNodesConfig } from './VolcanicNodeConfig.ts';
import type { VolcanicNodesConfig } from './VolcanicNodeConfig.ts';
import rawZones from './exterior_zones.config.json' with { type: 'json' };

/** Step 4 외부 화산 3개 서브존 + 생존 게이지 수식 파라미터 (exterior_zones.config.json). */
export interface GaugeFormulaParams {
  readonly baseMaxGauge: number;
  readonly baseDrainPerSec: number;
  readonly actionHeatCostPerStrike: number;
  readonly heatDecayPerSec: number;
  readonly heatToDrainMultiplier: number;
  readonly coolantRestoreRatio: number;
  readonly coolantHeatClearRatio: number;
  readonly warningThresholdRatio: number;
  readonly emergencyCargoLossRatio: number;
}

export interface ReturnSequenceConfig {
  readonly hatchTriggerRadiusMeters: number;
  readonly normalDeconDurationSec: number;
  readonly emergencyStaticDurationSec: number;
  /** 긴급 회수 뒤 벙커 화면 복구 리포트 표시 시간. */
  readonly recoveryReportDurationSec: number;
  /** 해치 센서가 다시 귀환을 받으려면 드론이 이만큼 멀어져야 한다 (출격 직후 오작동 방지). */
  readonly hatchRearmDistanceMeters: number;
  /** 센서 교차 판정을 현재 위치로 다시 확인할 때 더하는 여유 (드론 캡슐 반경 이상). */
  readonly sensorPositionMarginMeters: number;
  /** 제염 시퀀스 동안 드론이 해치 속으로 내려가는 깊이. */
  readonly deconDescentMeters: number;
  readonly coolantFrostDurationSec: number;
  readonly lowGaugeBeepIntervalSec: number;
}

export interface ScannerConfig {
  readonly baseScanRadiusMeters: number;
  readonly pulseExpandDurationSec: number;
  readonly pingHighlightDurationSec: number;
  readonly cooldownSec: number;
}

export interface TerrainConfig {
  /** 지표 미세 기복의 최고-최저 차 (Step 2 카메라 댐핑 범위 0.14m 이하). */
  readonly maxReliefMeters: number;
  readonly reliefWavelengthMeters: number;
  /** 해치 주변 평탄 반경 (착륙 패드). */
  readonly hatchFlatRadiusMeters: number;
  readonly backWallZ: number;
  readonly rearBoundaryZ: number;
  /** Step 5: 벙커 격납고 외곽 반폭(벽 두께 포함). 뒤 경계 둔덕은 이 폭만큼 비워 격납고 입구 벽과 맞닿는다. */
  readonly bunkerFootprintHalfWidthMeters: number;
  readonly ridgeHeightMeters: number;
  /** 벙커 → 160m 중앙 개척로 (노드를 두지 않는 폭의 절반). */
  readonly clearLaneHalfWidthMeters: number;
  readonly nodeMinSpacingMeters: number;
  readonly partClearRadiusMeters: number;
  readonly zoneEdgeMarginMeters: number;
}

export interface LandmarksConfig {
  readonly bunkerAntennaZ: number;
  /** Step 5: 안테나 탑이 서는 높이 = 격납고 지붕 윗면. */
  readonly bunkerAntennaBaseY: number;
  readonly bunkerAntennaHeightMeters: number;
  readonly beaconBlinkHz: number;
  readonly pylonZ: number;
  readonly pylonHeightMeters: number;
  readonly calderaZ: number;
}

export interface ExteriorZoneConfig {
  readonly zoneId: string;
  readonly displayName: string;
  /** 해치에서 −Z 방향으로 잰 거리 [시작, 끝] (m). 월드 z = −거리. */
  readonly zRangeMeters: readonly [number, number];
  readonly halfWidthMeters: number;
  readonly zoneHeatMultiplier: number;
  readonly ambientHeatVfxIntensity: number;
  /** 노드 종류 → 배치 개수. */
  readonly nodeDistribution: Readonly<Record<string, number>>;
}

export interface ExteriorZonesConfig {
  readonly gaugeFormulaParams: GaugeFormulaParams;
  readonly returnSequence: ReturnSequenceConfig;
  readonly scanner: ScannerConfig;
  readonly terrain: TerrainConfig;
  readonly landmarks: LandmarksConfig;
  readonly zones: readonly ExteriorZoneConfig[];
}

export function parseExteriorZonesConfig(
  raw: unknown,
  balance: Stage1BalanceConfig = loadStage1BalanceConfig(),
  nodes: VolcanicNodesConfig = loadVolcanicNodesConfig(),
): ExteriorZonesConfig {
  const v = new ConfigValidator();
  const r = v.section(raw, '(root)');

  const g = v.section(r.gaugeFormulaParams, 'gaugeFormulaParams');
  const ratio = (value: unknown, path: string) => v.number(value, `gaugeFormulaParams.${path}`, 0, 1);
  const gaugeFormulaParams: GaugeFormulaParams = {
    baseMaxGauge: v.positive(g.baseMaxGauge, 'gaugeFormulaParams.baseMaxGauge'),
    baseDrainPerSec: v.positive(g.baseDrainPerSec, 'gaugeFormulaParams.baseDrainPerSec'),
    actionHeatCostPerStrike: v.number(g.actionHeatCostPerStrike, 'gaugeFormulaParams.actionHeatCostPerStrike', 0, 100),
    heatDecayPerSec: v.number(g.heatDecayPerSec, 'gaugeFormulaParams.heatDecayPerSec', 0, 100),
    heatToDrainMultiplier: v.number(g.heatToDrainMultiplier, 'gaugeFormulaParams.heatToDrainMultiplier', 0, 10),
    coolantRestoreRatio: ratio(g.coolantRestoreRatio, 'coolantRestoreRatio'),
    coolantHeatClearRatio: ratio(g.coolantHeatClearRatio, 'coolantHeatClearRatio'),
    warningThresholdRatio: ratio(g.warningThresholdRatio, 'warningThresholdRatio'),
    emergencyCargoLossRatio: ratio(g.emergencyCargoLossRatio, 'emergencyCargoLossRatio'),
  };

  const s = v.section(r.returnSequence, 'returnSequence');
  const returnSequence: ReturnSequenceConfig = {
    hatchTriggerRadiusMeters: v.number(s.hatchTriggerRadiusMeters, 'returnSequence.hatchTriggerRadiusMeters', 0.5, 5),
    normalDeconDurationSec: v.number(s.normalDeconDurationSec, 'returnSequence.normalDeconDurationSec', 0.1, 10),
    emergencyStaticDurationSec: v.number(s.emergencyStaticDurationSec, 'returnSequence.emergencyStaticDurationSec', 0.1, 10),
    recoveryReportDurationSec: v.number(s.recoveryReportDurationSec, 'returnSequence.recoveryReportDurationSec', 0.5, 20),
    hatchRearmDistanceMeters: v.number(s.hatchRearmDistanceMeters, 'returnSequence.hatchRearmDistanceMeters', 0, 20),
    sensorPositionMarginMeters: v.number(s.sensorPositionMarginMeters, 'returnSequence.sensorPositionMarginMeters', 0.1, 2),
    deconDescentMeters: v.number(s.deconDescentMeters, 'returnSequence.deconDescentMeters', 0, 2),
    coolantFrostDurationSec: v.number(s.coolantFrostDurationSec, 'returnSequence.coolantFrostDurationSec', 0.1, 5),
    lowGaugeBeepIntervalSec: v.number(s.lowGaugeBeepIntervalSec, 'returnSequence.lowGaugeBeepIntervalSec', 0.2, 5),
  };

  const sc = v.section(r.scanner, 'scanner');
  const scanner: ScannerConfig = {
    baseScanRadiusMeters: v.positive(sc.baseScanRadiusMeters, 'scanner.baseScanRadiusMeters'),
    pulseExpandDurationSec: v.positive(sc.pulseExpandDurationSec, 'scanner.pulseExpandDurationSec'),
    pingHighlightDurationSec: v.positive(sc.pingHighlightDurationSec, 'scanner.pingHighlightDurationSec'),
    cooldownSec: v.number(sc.cooldownSec, 'scanner.cooldownSec', 0, 60),
  };

  const t = v.section(r.terrain, 'terrain');
  const terrain: TerrainConfig = {
    maxReliefMeters: v.number(t.maxReliefMeters, 'terrain.maxReliefMeters', 0, 0.14),
    reliefWavelengthMeters: v.positive(t.reliefWavelengthMeters, 'terrain.reliefWavelengthMeters'),
    hatchFlatRadiusMeters: v.number(t.hatchFlatRadiusMeters, 'terrain.hatchFlatRadiusMeters', 0, 20),
    backWallZ: v.number(t.backWallZ, 'terrain.backWallZ'),
    rearBoundaryZ: v.number(t.rearBoundaryZ, 'terrain.rearBoundaryZ', 0),
    bunkerFootprintHalfWidthMeters: v.number(t.bunkerFootprintHalfWidthMeters, 'terrain.bunkerFootprintHalfWidthMeters', 1, 60),
    ridgeHeightMeters: v.positive(t.ridgeHeightMeters, 'terrain.ridgeHeightMeters'),
    clearLaneHalfWidthMeters: v.number(t.clearLaneHalfWidthMeters, 'terrain.clearLaneHalfWidthMeters', 0, 10),
    nodeMinSpacingMeters: v.positive(t.nodeMinSpacingMeters, 'terrain.nodeMinSpacingMeters'),
    partClearRadiusMeters: v.number(t.partClearRadiusMeters, 'terrain.partClearRadiusMeters', 0, 20),
    zoneEdgeMarginMeters: v.number(t.zoneEdgeMarginMeters, 'terrain.zoneEdgeMarginMeters', 0, 20),
  };

  const l = v.section(r.landmarks, 'landmarks');
  const landmarks: LandmarksConfig = {
    bunkerAntennaZ: v.number(l.bunkerAntennaZ, 'landmarks.bunkerAntennaZ'),
    bunkerAntennaBaseY: v.number(l.bunkerAntennaBaseY, 'landmarks.bunkerAntennaBaseY', 0, 100),
    bunkerAntennaHeightMeters: v.positive(l.bunkerAntennaHeightMeters, 'landmarks.bunkerAntennaHeightMeters'),
    beaconBlinkHz: v.positive(l.beaconBlinkHz, 'landmarks.beaconBlinkHz'),
    pylonZ: v.number(l.pylonZ, 'landmarks.pylonZ'),
    pylonHeightMeters: v.positive(l.pylonHeightMeters, 'landmarks.pylonHeightMeters'),
    calderaZ: v.number(l.calderaZ, 'landmarks.calderaZ'),
  };

  const nodeTypeIds = new Set(nodes.nodes.map((n) => n.nodeTypeId));
  const zones = v.array(r.zones, 'zones').map((item, i): ExteriorZoneConfig => {
    const path = `zones[${i}]`;
    const z = v.section(item, path);
    const dist = v.section(z.nodeDistribution, `${path}.nodeDistribution`);
    const nodeDistribution: Record<string, number> = {};
    for (const [typeId, count] of Object.entries(dist)) {
      if (!nodeTypeIds.has(typeId)) v.issues.push(`${path}.nodeDistribution: volcanic_nodes.config.json에 없는 노드 종류 ${typeId}`);
      const n = v.number(count, `${path}.nodeDistribution.${typeId}`, 0, 500);
      if (!Number.isInteger(n)) v.issues.push(`${path}.nodeDistribution.${typeId}: 정수여야 합니다`);
      nodeDistribution[typeId] = n;
    }
    return {
      zoneId: v.string(z.zoneId, `${path}.zoneId`),
      displayName: v.string(z.displayName, `${path}.displayName`),
      zRangeMeters: v.range(z.zRangeMeters, `${path}.zRangeMeters`),
      halfWidthMeters: v.positive(z.halfWidthMeters, `${path}.halfWidthMeters`),
      zoneHeatMultiplier: v.number(z.zoneHeatMultiplier, `${path}.zoneHeatMultiplier`, 0, 20),
      ambientHeatVfxIntensity: v.number(z.ambientHeatVfxIntensity, `${path}.ambientHeatVfxIntensity`, 0, 1),
      nodeDistribution,
    };
  });

  // ── 교차 규칙 ──
  if (zones.length === 0) v.issues.push('zones: 최소 1개 구역이 필요합니다');
  zones.forEach((zone, i) => {
    if (i === 0 && zone.zRangeMeters[0] !== 0) v.issues.push(`zones[0]: 벙커 해치(0m)에서 시작해야 합니다`);
    if (i > 0 && zone.zRangeMeters[0] !== zones[i - 1].zRangeMeters[1]) v.issues.push(`zones[${i}]: 앞 구역 끝과 이어져야 합니다 (수평 전진 개척, 빈틈 금지)`);
    if (i > 0 && zone.zoneHeatMultiplier < zones[i - 1].zoneHeatMultiplier) v.issues.push(`zones[${i}]: 안쪽 구역일수록 열기 배율이 같거나 커야 합니다`);
    // Step 1 밸런스 파일의 구역 정의와 같은 값이어야 한다 (한 숫자는 한 곳에서만 의미를 가진다)
    const b = balance.zones[i];
    if (!b) v.issues.push(`zones[${i}]: stage1.balance.json에 대응 구역이 없습니다`);
    else {
      if (b.heatMultiplier !== zone.zoneHeatMultiplier) v.issues.push(`zones[${i}].zoneHeatMultiplier(${zone.zoneHeatMultiplier}) ≠ 밸런스 ${b.id}.heatMultiplier(${b.heatMultiplier})`);
      if (b.startDistanceM !== zone.zRangeMeters[0] || b.endDistanceM !== zone.zRangeMeters[1]) v.issues.push(`zones[${i}].zRangeMeters ≠ 밸런스 ${b.id} 거리`);
    }
  });
  if (zones.length !== balance.zones.length) v.issues.push(`구역 수(${zones.length})가 stage1.balance.json(${balance.zones.length})과 다릅니다`);
  const last = zones.at(-1);
  if (last && -last.zRangeMeters[1] <= terrain.backWallZ) v.issues.push(`terrain.backWallZ(${terrain.backWallZ})는 마지막 구역 끝(−${last.zRangeMeters[1]}m)보다 뒤(더 큰 z)에 있어서는 안 됩니다`);
  if (gaugeFormulaParams.warningThresholdRatio !== GAUGE_WARNING_RATIO) v.issues.push(`warningThresholdRatio ≠ IGaugeSystem.GAUGE_WARNING_RATIO(${GAUGE_WARNING_RATIO})`);
  if (gaugeFormulaParams.warningThresholdRatio !== balance.gauge.warningThresholdRatio) v.issues.push('warningThresholdRatio ≠ stage1.balance.json gauge.warningThresholdRatio');
  if (gaugeFormulaParams.emergencyCargoLossRatio !== balance.recovery.emergencyLossRatio) v.issues.push('emergencyCargoLossRatio ≠ stage1.balance.json recovery.emergencyLossRatio');
  if (returnSequence.normalDeconDurationSec !== balance.recovery.decontaminationDurationSec) v.issues.push('normalDeconDurationSec ≠ stage1.balance.json recovery.decontaminationDurationSec');
  const battery = findUpgrade(balance, 'DroneBatteryMax').effectFormula;
  if (battery.kind !== 'linearMultiplier' || battery.baseValue !== gaugeFormulaParams.baseMaxGauge) v.issues.push('baseMaxGauge ≠ DroneBatteryMax 수식 baseValue');
  const scan = findUpgrade(balance, 'PartScannerRange').effectFormula;
  if (scan.kind !== 'additiveStep' || scan.baseValue !== scanner.baseScanRadiusMeters) v.issues.push('scanner.baseScanRadiusMeters ≠ PartScannerRange 수식 baseValue');

  v.finish('exterior_zones.config.json');
  return deepFreeze({ gaugeFormulaParams, returnSequence, scanner, terrain, landmarks, zones });
}

let cached: ExteriorZonesConfig | null = null;

export function loadExteriorZonesConfig(): ExteriorZonesConfig {
  cached ??= parseExteriorZonesConfig(rawZones);
  return cached;
}

/** 해치에서 −Z로 잰 거리(m)의 구역. 범위 밖이면 가장 가까운 구역. */
export function exteriorZoneAtDistance(config: ExteriorZonesConfig, distanceM: number): ExteriorZoneConfig {
  for (const zone of config.zones) if (distanceM >= zone.zRangeMeters[0] && distanceM < zone.zRangeMeters[1]) return zone;
  return distanceM < config.zones[0].zRangeMeters[0] ? config.zones[0] : config.zones[config.zones.length - 1];
}

export function findExteriorZone(config: ExteriorZonesConfig, zoneId: string): ExteriorZoneConfig {
  const zone = config.zones.find((z) => z.zoneId === zoneId);
  if (!zone) throw new Error(`외부 구역이 없습니다: ${zoneId}`);
  return zone;
}
```

## 수정 — `src/Data/Configs/exterior_zones.config.json` (95줄)

```json
{
  "gaugeFormulaParams": {
    "baseMaxGauge": 100.0,
    "baseDrainPerSec": 1.25,
    "actionHeatCostPerStrike": 0.45,
    "heatDecayPerSec": 1.8,
    "heatToDrainMultiplier": 0.35,
    "coolantRestoreRatio": 0.45,
    "coolantHeatClearRatio": 0.8,
    "warningThresholdRatio": 0.2,
    "emergencyCargoLossRatio": 0.35
  },
  "returnSequence": {
    "hatchTriggerRadiusMeters": 1.6,
    "normalDeconDurationSec": 1.5,
    "emergencyStaticDurationSec": 1.2,
    "recoveryReportDurationSec": 2.5,
    "hatchRearmDistanceMeters": 3.0,
    "sensorPositionMarginMeters": 0.5,
    "deconDescentMeters": 0.55,
    "coolantFrostDurationSec": 1.0,
    "lowGaugeBeepIntervalSec": 0.9
  },
  "scanner": {
    "baseScanRadiusMeters": 28.0,
    "pulseExpandDurationSec": 1.1,
    "pingHighlightDurationSec": 3.5,
    "cooldownSec": 2.5
  },
  "terrain": {
    "maxReliefMeters": 0.12,
    "reliefWavelengthMeters": 9.0,
    "hatchFlatRadiusMeters": 4.0,
    "backWallZ": -165.0,
    "rearBoundaryZ": 3.0,
    "bunkerFootprintHalfWidthMeters": 12.6,
    "ridgeHeightMeters": 5.5,
    "clearLaneHalfWidthMeters": 1.4,
    "nodeMinSpacingMeters": 2.2,
    "partClearRadiusMeters": 3.2,
    "zoneEdgeMarginMeters": 2.5
  },
  "landmarks": {
    "bunkerAntennaZ": 4.0,
    "bunkerAntennaHeightMeters": 18.0,
    "bunkerAntennaBaseY": 14.6,
    "beaconBlinkHz": 1.2,
    "pylonZ": -95.0,
    "pylonHeightMeters": 22.0,
    "calderaZ": -240.0
  },
  "zones": [
    {
      "zoneId": "ZONE_1A",
      "displayName": "화산재 외곽",
      "zRangeMeters": [0.0, 45.0],
      "halfWidthMeters": 22.0,
      "zoneHeatMultiplier": 1.0,
      "ambientHeatVfxIntensity": 0.0,
      "nodeDistribution": {
        "lava_blister_basic": 18,
        "small_buried_debris": 8,
        "hardened_obsidian_blister": 0
      }
    },
    {
      "zoneId": "ZONE_1B",
      "displayName": "매몰 도로 · 변전 초입",
      "zRangeMeters": [45.0, 100.0],
      "halfWidthMeters": 26.0,
      "zoneHeatMultiplier": 1.6,
      "ambientHeatVfxIntensity": 0.28,
      "nodeDistribution": {
        "lava_blister_basic": 12,
        "small_buried_debris": 10,
        "hardened_obsidian_blister": 10
      }
    },
    {
      "zoneId": "ZONE_1C",
      "displayName": "심층 열기 균열 초입",
      "zRangeMeters": [100.0, 160.0],
      "halfWidthMeters": 30.0,
      "zoneHeatMultiplier": 2.5,
      "ambientHeatVfxIntensity": 0.65,
      "nodeDistribution": {
        "lava_blister_basic": 6,
        "small_buried_debris": 8,
        "hardened_obsidian_blister": 16,
        "magma_crystal_cluster": 8,
        "sulfur_vent_node": 6
      }
    }
  ]
}
```

## 수정 — `src/Data/Configs/index.ts` (9줄)

```ts
export type * from './ConfigSchema.ts';
export * from './ConfigLoader.ts';
export * from './ConfigValidator.ts';
export * from './DroneRigConfig.ts';
export * from './ChiselHarvestConfig.ts';
export * from './VolcanicNodeConfig.ts';
export * from './ExteriorZonesConfig.ts';
export * from './ExosuitPartsConfig.ts';
export * from './BunkerHangarConfig.ts';
```

## 수정 — `src/Debug/Step2DebugHarness.ts` (312줄)

```ts
/**
 * Step 2 브라우저 디버그 하네스 (개발 빌드 전용).
 * 단축키 — 1/2/3: 치즐 티어 · G: 게이지 100%↔15% · H: 구역 열기 1.0→1.6→2.5 (시험장만) · J: 적재 +4 (Step 4: C는 냉각제) · X: 적재 비움
 *          T: 카메라 Y 텔레메트리 그래프 · 클릭: 시선 잠금 / 잠긴 뒤 클릭 = 타격 반동 (Shift = 파쇄 타격)
 * 게이지·열기·적재 값은 실제 시스템(Step 5 이후) 대신 EventBus로 발행해 HUD·후처리가 구독만으로 반응하는지 본다.
 * 자동 점검용 API: window.__volcano.debug
 */
import * as THREE from 'three';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import type { RigSpawnPose } from '../Core/Contracts/CommonTypes.ts';
import type { Stage1BalanceConfig } from '../Data/Configs/ConfigSchema.ts';
import { RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { DroneRig, MoveInput } from '../Rigs/Drone/DroneRig.ts';
import type { ArmSide, ChiselTier, DroneViewmodel } from '../Rigs/Drone/DroneViewmodel.ts';
import type { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import type { FpvHud } from '../Rigs/Drone/Fpv/FpvHud.ts';
import type { DesktopInput } from '../Rigs/Shared/DesktopInput.ts';
import { DRONE_SPAWN } from './Step2TestRange.ts';

export interface Step2HarnessDeps {
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly rigs: RigRegistry;
  readonly drone: DroneRig;
  readonly viewmodel: DroneViewmodel;
  readonly hud: FpvHud;
  readonly effects: FpvEffectState;
  readonly cargo: CargoHold;
  readonly input: DesktopInput;
  readonly balance: Stage1BalanceConfig;
  readonly gaugeMax: number;
  /** Step 3부터: 1/2/3 키를 뷰모델 직접 전환 대신 치즐 업그레이드 레벨(1/4/7)로 보낸다. */
  readonly onTierKey?: (tier: ChiselTier) => void;
  /**
   * Step 4 외부 화산 월드: 실제 DroneGaugeSystem·구역 추적이 있으므로 가짜 게이지/열기 발행을 하지 않고,
   * G 키는 실제 게이지를 15%↔100%로 맞춘다. 출격 위치는 해치 착륙 패드.
   */
  readonly exterior?: {
    readonly spawn: RigSpawnPose;
    setGaugeRatio(ratio: number): void;
    groundHeightAt(x: number, z: number): number;
  };
  /** Step 5: 출격은 벙커 콘솔 링크 전환으로 한다 (디버그 출격도 이 경로). */
  readonly startSortieOverride?: () => void;
  /** Step 5: 벙커 1인칭 모드. 시작 화면 클릭은 포인터 잠금만 하고, BUNKER_FPS에서 G 키는 운반 내려놓기에 양보한다. */
  readonly bunkerMode?: boolean;
}

const GRAPH_SAMPLES = 240;

export class Step2DebugHarness {
  /** 자동 점검이 설정한 이동 입력 (키보드 입력보다 우선). */
  scriptedMove: MoveInput | null = null;

  private readonly d: Step2HarnessDeps;
  private readonly splash: HTMLDivElement;
  private readonly help: HTMLDivElement;
  private readonly graph: HTMLCanvasElement;
  private readonly history: Array<{ bottom: number; target: number; camera: number }> = [];
  private gaugeLow = false;
  private heatIndex = 0;
  private nextArm: ArmSide = 'right';
  private graphVisible = false;

  constructor(deps: Step2HarnessDeps) {
    this.d = deps;
    this.splash = this.buildSplash();
    this.help = this.buildHelp();
    this.graph = document.createElement('canvas');
    this.graph.width = 360;
    this.graph.height = 150;
    Object.assign(this.graph.style, {
      position: 'fixed', top: '96px', right: '18px', display: 'none', zIndex: '6',
      background: 'rgba(43,47,54,0.82)', border: '1px solid rgba(0,229,255,0.4)', borderRadius: '3px',
    } satisfies Partial<CSSStyleDeclaration>);
    document.body.append(this.splash, this.help, this.graph);

    window.addEventListener('keydown', (e) => this.onKey(e));
    deps.bus.subscribe('GameStateChanged', () => this.refreshSplash());
    deps.cargo.announce();
    if (!deps.exterior) {
      this.publishGauge(1);
      deps.bus.publish('ZoneHeatChanged', { zoneId: deps.balance.zones[0].id, heatMultiplier: deps.balance.zones[0].heatMultiplier });
    }
    this.installDebugApi();
    this.refreshSplash();
  }

  /** 링크 → 출격 (BUNKER_FPS → DRONE_LINK_TRANSITION → DRONE_SORTIE_FPV). Step 6 콘솔 연출 대신 즉시 전환. */
  startSortie(): void {
    if (this.d.startSortieOverride) {
      this.d.startSortieOverride();
      return;
    }
    const { gsm, rigs } = this.d;
    if (gsm.current === GameState.DRONE_SORTIE_FPV) return;
    rigs.activate(RigStage.Stage1_Drone, this.d.exterior?.spawn ?? DRONE_SPAWN);
    if (gsm.current === GameState.BUNKER_FPS) gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
    gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  }

  /** 매 렌더 프레임: 텔레메트리 기록·그래프. */
  update(): void {
    const tel = this.d.drone.cameraRig.lastTelemetry;
    this.history.push({ bottom: tel.rawColliderBottomY, target: tel.targetEyeY - this.d.drone.eyeHeightMeters, camera: tel.smoothedEyeY - this.d.drone.eyeHeightMeters });
    if (this.history.length > GRAPH_SAMPLES) this.history.shift();
    if (this.graphVisible) this.drawGraph();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    switch (e.code) {
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
        if (this.d.onTierKey) this.d.onTierKey(Number(e.code.slice(-1)) as ChiselTier);
        else this.d.viewmodel.setChiselTier(Number(e.code.slice(-1)) as ChiselTier);
        break;
      case 'KeyG':
        if (this.d.bunkerMode && this.d.gsm.current === GameState.BUNKER_FPS) return;
        this.gaugeLow = !this.gaugeLow;
        if (this.d.exterior) this.d.exterior.setGaugeRatio(this.gaugeLow ? 0.15 : 1);
        else this.publishGauge(this.gaugeLow ? 0.15 : 1);
        break;
      case 'KeyH': {
        if (this.d.exterior) return; // 외부 월드: 구역 열기는 드론 위치로만 정해진다
        const zones = this.d.balance.zones;
        this.heatIndex = (this.heatIndex + 1) % zones.length;
        this.d.bus.publish('ZoneHeatChanged', { zoneId: zones[this.heatIndex].id, heatMultiplier: zones[this.heatIndex].heatMultiplier });
        break;
      }
      case 'KeyC':
        if (this.d.exterior) return; // 외부 월드: C = 냉각제 카트리지
        this.d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, 4);
        break;
      case 'KeyJ':
        this.d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, 4);
        break;
      case 'KeyX':
        this.d.cargo.drainAll();
        break;
      case 'KeyT':
        this.graphVisible = !this.graphVisible;
        this.graph.style.display = this.graphVisible ? '' : 'none';
        break;
      default:
        return;
    }
    this.flash(e.code);
  }

  /** 마우스 클릭 타격 반동 (Tier 1은 오른팔만, Tier 2·3은 양팔 번갈아). */
  strike(isShatterHit: boolean): void {
    const vm = this.d.viewmodel;
    const arm: ArmSide = vm.currentTier === 1 ? 'right' : this.nextArm;
    vm.triggerStrikeRecoil(arm, isShatterHit);
    this.nextArm = arm === 'right' ? 'left' : 'right';
  }

  private publishGauge(ratio: number): void {
    const current = Math.round(this.d.gaugeMax * ratio);
    this.d.bus.publish('GaugeState', {
      current,
      max: this.d.gaugeMax,
      isWarning: ratio <= this.d.balance.gauge.warningThresholdRatio,
      isDepleted: current <= 0,
      heatLoadRatio: 1 - ratio,
    });
  }

  private refreshSplash(): void {
    const linked = this.d.gsm.current === GameState.DRONE_SORTIE_FPV;
    if (this.d.bunkerMode && !linked) {
      this.splash.querySelector<HTMLElement>('.title')!.textContent = 'VB-01 // HANGAR';
      this.splash.querySelector<HTMLElement>('.sub')!.textContent = '클릭하면 벙커 1인칭 조작을 시작합니다 (콘솔에서 [E]로 드론 출격)';
      return;
    }
    this.splash.querySelector<HTMLElement>('.title')!.textContent = linked ? 'LINK PAUSED' : 'DRN-01 // REMOTE LINK';
    this.splash.querySelector<HTMLElement>('.sub')!.textContent = linked ? '클릭하면 조종을 이어 갑니다' : '클릭하면 드론과 연결해 출격합니다';
  }

  private buildSplash(): HTMLDivElement {
    const el = document.createElement('div');
    el.innerHTML = `<div class="title">DRN-01 // REMOTE LINK</div><div class="sub">클릭하면 드론과 연결해 출격합니다</div>
      <div class="keys">WASD 이동 · 마우스 시선 · 클릭/홀드 치즐 타격 · 1/2/3 치즐 Power Lv.1/4/7 · P/O Power/Speed +1 · R 노드 복구 · V 조준 시험 위치 · B 전이 시험 위치
        · G 게이지 15% · H 구역 열기 · J/F/X 적재 +4/가득/비움 · T 카메라 그래프 · \` 검증 결과</div>`;
    Object.assign(el.style, {
      position: 'fixed', inset: '0', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px',
      background: 'rgba(28,31,36,0.55)', color: '#F0F8FF', font: '600 14px/1.5 Consolas, "D2Coding", monospace', zIndex: '20', cursor: 'pointer',
      textAlign: 'center', letterSpacing: '0.06em',
    } satisfies Partial<CSSStyleDeclaration>);
    (el.querySelector('.title') as HTMLElement).style.cssText = 'font-size:26px;color:#00E5FF;letter-spacing:0.2em';
    (el.querySelector('.keys') as HTMLElement).style.cssText = 'max-width:720px;opacity:0.75;font-size:12px;margin-top:12px';
    el.addEventListener('click', () => {
      if (!this.d.bunkerMode) this.startSortie();
      this.d.input.requestLock();
    });
    return el;
  }

  /** 포인터 잠금 상태에 따라 시작 화면을 보이거나 숨긴다. */
  setPointerLocked(locked: boolean): void {
    this.splash.style.display = locked ? 'none' : 'flex';
  }

  hideSplash(): void {
    this.splash.style.display = 'none';
  }

  private buildHelp(): HTMLDivElement {
    const el = document.createElement('div');
    Object.assign(el.style, {
      position: 'fixed', top: '42px', right: '18px', padding: '4px 8px', zIndex: '6', pointerEvents: 'none',
      color: '#F0F8FF', background: 'rgba(43,47,54,0.6)', font: '11px/1.4 Consolas, monospace', opacity: '0', transition: 'opacity 0.4s',
    } satisfies Partial<CSSStyleDeclaration>);
    return el;
  }

  private flash(code: string): void {
    const vm = this.d.viewmodel.getState();
    const labels: Record<string, string> = {
      KeyG: `게이지 ${this.gaugeLow ? '15%' : '100%'}`,
      KeyH: `구역 열기 ×${this.d.balance.zones[this.heatIndex].heatMultiplier}`,
      KeyC: '적재 +4',
      KeyJ: '적재 +4',
      KeyX: '적재 비움',
      KeyT: `카메라 그래프 ${this.graphVisible ? 'ON' : 'OFF'}`,
    };
    this.help.textContent = `[DEBUG] ${labels[code] ?? `치즐 Tier ${vm.tier}`}`;
    this.help.style.opacity = '1';
    window.clearTimeout(Number(this.help.dataset.timer));
    this.help.dataset.timer = String(window.setTimeout(() => (this.help.style.opacity = '0'), 1400));
  }

  private drawGraph(): void {
    const ctx = this.graph.getContext('2d')!;
    const { width: w, height: h } = this.graph;
    ctx.clearRect(0, 0, w, h);
    const range = 0.22; // y축: −0.02 ~ 0.20m
    const y = (v: number) => h - 18 - ((v + 0.02) / range) * (h - 34);
    ctx.strokeStyle = 'rgba(240,248,255,0.15)';
    for (const v of [0, 0.05, 0.1, 0.15]) {
      ctx.beginPath();
      ctx.moveTo(0, y(v));
      ctx.lineTo(w, y(v));
      ctx.stroke();
    }
    const series: Array<[keyof (typeof this.history)[number], string, string]> = [
      ['bottom', '#FF4D1A', '콜라이더 바닥'],
      ['target', 'rgba(240,248,255,0.6)', '목표 눈높이−0.8'],
      ['camera', '#00E5FF', '카메라 Y−0.8'],
    ];
    series.forEach(([key, color, label], i) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = key === 'camera' ? 2 : 1.2;
      ctx.beginPath();
      this.history.forEach((s, x) => {
        const px = (x / (GRAPH_SAMPLES - 1)) * w;
        if (x === 0) ctx.moveTo(px, y(s[key]));
        else ctx.lineTo(px, y(s[key]));
      });
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = '10px Consolas, monospace';
      ctx.fillText(label, 8 + i * 112, 12);
    });
  }

  private installDebugApi(): void {
    const d = this.d;
    const api = {
      startSortie: () => {
        this.startSortie();
        this.hideSplash();
      },
      state: () => d.gsm.current,
      setLook: (yawDeg: number, pitchDeg = 0) => d.drone.cameraRig.setLook(THREE.MathUtils.degToRad(yawDeg), THREE.MathUtils.degToRad(pitchDeg)),
      setMoveInput: (forward: number, right = 0) => {
        this.scriptedMove = forward === 0 && right === 0 ? null : { forward, right };
        d.drone.setMoveInput({ forward, right });
      },
      teleport: (x: number, z: number, yawDeg = 0) => {
        d.drone.activateRig({ position: { x, y: d.exterior?.groundHeightAt(x, z) ?? 0, z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: 0 });
        d.drone.setMovementEnabled(d.gsm.current === GameState.DRONE_SORTIE_FPV);
      },
      telemetry: () => ({ ...d.drone.cameraRig.lastTelemetry, groundY: d.drone.interpolatedGroundY, roll: d.drone.cameraRig.roll, speed: d.drone.horizontalSpeed }),
      history: () => this.history.slice(),
      setTier: (tier: ChiselTier) => d.viewmodel.setChiselTier(tier),
      viewmodel: () => d.viewmodel.getState(),
      setGauge: (ratio: number) => {
        this.gaugeLow = ratio <= d.balance.gauge.warningThresholdRatio;
        if (d.exterior) d.exterior.setGaugeRatio(ratio);
        else this.publishGauge(ratio);
      },
      setHeat: (multiplier: number) => d.bus.publish('ZoneHeatChanged', { zoneId: 'debug', heatMultiplier: multiplier }),
      effects: () => ({ heat: d.effects.heat, warning: d.effects.warning, pulse: d.effects.pulse }),
      addCargo: (n: number) => d.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, n),
      clearCargo: () => d.cargo.drainAll(),
      strike: (shatter = false) => this.strike(shatter),
      compass: () => d.hud.compassReadout,
      showGraph: (on = true) => {
        this.graphVisible = on;
        this.graph.style.display = on ? '' : 'none';
      },
    };
    (window as unknown as { __volcano: { debug: typeof api } }).__volcano = { debug: api };
  }
}
```

## 수정 — `src/Debug/Step4ExteriorVerifier.ts` (628줄)

```ts
/**
 * Step 4 외부 화산 서브존·파츠·게이지 리스크-리턴 자동 검증 (Node·브라우저 공용, DOM·WebGL 불필요).
 * 실제 Rapier 물리 + 드론 리그 + 채굴 키트 + 외부 탐사(지형·파츠·게이지·스캐너·귀환)를 고정 틱으로 돌려 수치로 확인한다.
 *  1. 해치 0m → 160m 주행: 구역 1-A → 1-B → 1-C 전환·열기 연출값, 지면 기복 ≤ 0.14m, 안테나 유도등(1.2Hz)이 어디서든 뒤돌면 보임
 *  2. 5개 파츠 수직 단서 2.5~4.0m가 0.8m 눈높이에서 보임 + Q 스캔: 청록 링 1.1초 확장·핑·거리 글자·3.5초·쿨다운
 *  3. 1-C(×2.5) 소모율 = 1-A(×1.0)의 2.5배, 타격 열 부하 +0.45·냉각 1.8/s, 경고 20%·냉각제
 *  4. 정상 귀환: 원자재 + 파츠 1개 → 해치 센서 → 1.5초 제염 → 100% 회수함 이송 → 게이지 100% → BUNKER_FPS
 *  5. 긴급 강제 회수: 원석 10 + Legs, 게이지 0 → 1.2초 신호 두절 → 7개 회수(LossRatio 0.35) → Legs가 [-6.5, 0, -34]에 재스폰 → 2.5초 리포트
 *  + 티어 부족 튕김, 미수거 파츠 원석 재스폰, 설정 교차 검증
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { ILogger } from '../Core/Contracts/CommonTypes.ts';
import { EventBus } from '../Core/Events/EventBus.ts';
import type { GameEventMap, SortieReturnEvent, StrikeBlockedEvent, ZoneHeatChangedEvent } from '../Core/Events/GameEvents.ts';
import { evaluateFormula } from '../Core/Formulas/FormulaDefinition.ts';
import { evaluateGaugeDrainPerSec } from '../Core/Formulas/FormulaEvaluator.ts';
import { GROUPS_DRONE, GROUPS_TRIGGER, QUERY_NODES_ONLY, QUERY_WORLD_AND_NODES, QUERY_WORLD_ONLY, groupsInteract } from '../Core/Physics/CollisionGroups.ts';
import { GameState } from '../Core/StateMachine/GameState.ts';
import { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from '../Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from '../Core/StateMachine/StatePolicyBinder.ts';
import { loadChiselHarvestConfig } from '../Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from '../Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from '../Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig, parseExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import rawParts from '../Data/Configs/exosuit_parts.config.json' with { type: 'json' };
import { loadExteriorZonesConfig, parseExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import rawZones from '../Data/Configs/exterior_zones.config.json' with { type: 'json' };
import { loadVolcanicNodesConfig } from '../Data/Configs/VolcanicNodeConfig.ts';
import { PartLifecycleState, ProcessedCurrencyType, RawMaterialType, RigStage } from '../Data/Enums/index.ts';
import { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import { CargoHold } from '../Data/Models/CargoHold.ts';
import { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import { Stage1HarvestKit, readAimPose } from '../Harvest/Stage1HarvestKit.ts';
import { DroneRig } from '../Rigs/Drone/DroneRig.ts';
import { FpvEffectState } from '../Rigs/Drone/Fpv/FpvEffectState.ts';
import { buildBunkerHangar } from '../Bunker/BunkerHangar.ts';
import { loadBunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import { EXTERIOR_DRONE_SPAWN, buildExteriorExpedition, partFieldOrigins } from '../World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from '../World/ExteriorExpedition.ts';
import { evaluateScanRingRadius } from '../World/Scanner/PartScannerSystem.ts';
import { buildExteriorLayout, buildHeightSamples, evaluateGroundHeight } from '../World/Terrain/ExteriorLayout.ts';
import { CaptureLogger, TestCase, buildReport, finishTest } from './VerifierKit.ts';
import type { TestResult, VerificationReport } from './VerifierKit.ts';

const DT = 1 / 60;
const droneConfig = loadDroneRigConfig();
const balance = loadStage1BalanceConfig();
const chisel = loadChiselHarvestConfig();
const nodesConfig = loadVolcanicNodesConfig();
const zonesConfig = loadExteriorZonesConfig();
const partsConfig = loadExosuitPartsConfig();
const effectAt = (id: string, level = 1) => evaluateFormula(findUpgrade(balance, id).effectFormula, level);
const GP = zonesConfig.gaugeFormulaParams;
const SEQ = zonesConfig.returnSequence;

interface Sim {
  readonly world: RAPIER.World;
  readonly bus: EventBus<GameEventMap>;
  readonly gsm: GameStateManager;
  readonly rig: DroneRig;
  readonly kit: Stage1HarvestKit;
  readonly ex: ExteriorExpedition;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly effects: FpvEffectState;
  readonly zoneEvents: ZoneHeatChangedEvent[];
  readonly returnEvents: SortieReturnEvent[];
  readonly blocked: StrikeBlockedEvent[];
  readonly warnings: number[];
  powerLevel: number;
  time: number;
  accumulator: number;
}

let cachedLayout: ReturnType<typeof buildExteriorLayout> | null = null;

function createSim(visuals = false): Sim {
  const logger = new CaptureLogger();
  const bus = new EventBus<GameEventMap>(logger);
  const gsm = new GameStateManager(bus, logger);
  const rigs = new RigRegistry(bus, logger);
  new StatePolicyBinder(bus, gsm, rigs);
  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = DT;
  const scene = new THREE.Scene();
  const rig = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(rig);
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, logger, partFieldOrigins(partsConfig));
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  cachedLayout ??= buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  const kit = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel,
    nodes: nodesConfig,
    placements: cachedLayout.nodes,
    aim: () => readAimPose(rig.getCameraAnchor().node, rig.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(rig.interpolatedPosition),
    punch: rig.cameraRig,
    seed: 11,
  });
  scene.add(kit.root);
  const ex = buildExteriorExpedition({
    rapier: RAPIER,
    world,
    bus,
    gsm,
    zonesConfig,
    partsConfig,
    layout: cachedLayout,
    kit,
    crackStages: chisel.impactFeel.crackStages,
    cargo,
    inventory,
    parts,
    drone: rig,
    overrides: effects.overrides,
    effectAt: (id) => effectAt(id),
    visuals,
  });
  scene.add(ex.root);
  // Step 5부터 외부 지형 끝(rearBoundaryZ)에 격납고 벙커가 붙어 있다: 물리 껍데기를 함께 세워 실제 월드와 같은 조건으로 검증한다
  const hangar = buildBunkerHangar({
    rapier: RAPIER, world, bus, config: loadBunkerHangarConfig(), parts, partsConfig, inventory, propParent: scene,
    console: { isHoldingItem: () => false, canLink: () => false, onLinkRequested: () => undefined },
    deny: () => undefined,
    visuals: false,
  });
  scene.add(hangar.root);
  const sim: Sim = {
    world, bus, gsm, rig, kit, ex, cargo, inventory, parts, effects,
    zoneEvents: [], returnEvents: [], blocked: [], warnings: [],
    powerLevel: 1, time: 0, accumulator: 0,
  };
  bus.subscribe('ZoneHeatChanged', (e) => sim.zoneEvents.push(e));
  bus.subscribe('SortieReturn', (e) => sim.returnEvents.push(e));
  bus.subscribe('StrikeBlocked', (e) => sim.blocked.push(e));
  bus.subscribe('GaugeWarningEntered', (e) => sim.warnings.push(e.ratio));
  kit.tool.setUpgradeLevel(1, 1);
  rigs.activate(RigStage.Stage1_Drone, EXTERIOR_DRONE_SPAWN);
  gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
  gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
  world.step();
  return sim;
}

/** 렌더 프레임 한 번 (main.ts 루프와 같은 순서). */
function frame(sim: Sim, realDt = DT): void {
  const simDt = sim.kit.consumeFrame(realDt);
  sim.kit.beforePhysics(simDt, sim.time);
  sim.accumulator += simDt;
  while (sim.accumulator >= DT - 1e-9) {
    sim.rig.fixedUpdate(DT);
    sim.world.step();
    sim.accumulator -= DT;
  }
  sim.rig.update(simDt, Math.max(0, sim.accumulator / DT), sim.time);
  sim.kit.afterPhysics(simDt, sim.time);
  sim.ex.update(simDt, realDt, sim.time, sim.rig.interpolatedPosition);
  sim.effects.update(realDt, sim.time);
  sim.time += simDt;
}

function run(sim: Sim, seconds: number, each?: () => boolean | void): void {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    frame(sim);
    if (each?.() === true) return;
  }
}

function teleport(sim: Sim, x: number, z: number, yawDeg = 0, pitchDeg = 0): void {
  sim.rig.activateRig({ position: { x, y: evaluateGroundHeight(zonesConfig, x, z), z }, yawRad: THREE.MathUtils.degToRad(yawDeg), pitchRad: THREE.MathUtils.degToRad(pitchDeg) });
  sim.rig.setMovementEnabled(sim.gsm.current === GameState.DRONE_SORTIE_FPV);
  sim.world.step();
}

function loadTestCargo(sim: Sim, slag: number, partId: 'Legs' | null): void {
  sim.cargo.tryAddRaw(RawMaterialType.VolcanicSlag, slag, 1);
  if (partId) {
    sim.cargo.tryAddPart(partId);
    sim.parts.transition(partId, PartLifecycleState.InDroneCargo);
    sim.ex.partField.nodeFor(partId).retire();
  }
}

/** 눈 → 목표 사이를 지형(+노드)이 가리는가. */
function lineOfSight(sim: Sim, from: THREE.Vector3, to: THREE.Vector3, filter = QUERY_WORLD_ONLY, ignoreLast = 0.05): boolean {
  const dir = to.clone().sub(from);
  const dist = dir.length();
  dir.normalize();
  const hit = sim.world.castRay(new RAPIER.Ray(from, dir), dist - ignoreLast, true, undefined, filter);
  return hit === null;
}

// ───────────── 1. 0 → 160m 주행: 구역 대비·열기 전환·안테나 유도등 ─────────────
function testTraverse(): TestResult {
  const t = new TestCase();
  t.run('1', () => {
    const sim = createSim(true);
    // 렌더 프레임 = 시뮬레이션 프레임: 해치 패드에서 −Z로 똑바로 주행 (중앙 개척로)
    sim.rig.cameraRig.setLook(0, 0);
    sim.rig.setMoveInput({ forward: 1, right: 0 });
    const zoneLog: Array<{ id: string; z: number }> = [];
    let maxEyeJump = 0;
    frame(sim);
    let lastEye = sim.rig.cameraRig.lastTelemetry.cameraY;
    let minGroundGap = Infinity;
    let maxGroundGap = -Infinity;
    const heatAt: Record<string, number> = {};
    run(sim, 40, () => {
      sim.rig.setMoveInput({ forward: 1, right: 0 });
      const z = sim.rig.interpolatedPosition.z;
      const id = sim.ex.zones.current.zoneId;
      if (zoneLog.at(-1)?.id !== id) zoneLog.push({ id, z });
      const tel = sim.rig.cameraRig.lastTelemetry;
      maxEyeJump = Math.max(maxEyeJump, Math.abs(tel.cameraY - lastEye));
      lastEye = tel.cameraY;
      const gap = tel.smoothedEyeY - sim.rig.interpolatedGroundY;
      if (z < -6) {
        minGroundGap = Math.min(minGroundGap, gap);
        maxGroundGap = Math.max(maxGroundGap, gap);
      }
      heatAt[id] = sim.effects.heat;
      return z <= -158;
    });
    const endZ = sim.rig.interpolatedPosition.z;
    t.check('개척로가 막히지 않고 −158m까지 주행', endZ <= -158, `z = ${endZ.toFixed(2)}`);
    t.equal('구역 순서 1-A → 1-B → 1-C', zoneLog.map((l) => l.id).join('>'), 'ZONE_1A>ZONE_1B>ZONE_1C');
    t.near('1-B 진입 z ≈ −45', zoneLog[1]?.z ?? 0, -45, 0.2);
    t.near('1-C 진입 z ≈ −100', zoneLog[2]?.z ?? 0, -100, 0.2);
    const evs = sim.zoneEvents.filter((e) => e.zoneId.startsWith('ZONE_'));
    t.check('ZoneHeatChanged 구역별 열기 배율 1.0 / 1.6 / 2.5', ['ZONE_1A:1', 'ZONE_1B:1.6', 'ZONE_1C:2.5'].every((k) => evs.some((e) => `${e.zoneId}:${e.heatMultiplier}` === k)), evs.map((e) => `${e.zoneId}×${e.heatMultiplier}`).join(', '));
    t.near('1-A uHeatIntensity = ambient 0.0', heatAt.ZONE_1A ?? -1, 0, 0.02);
    t.near('1-B uHeatIntensity → ambient 0.28', heatAt.ZONE_1B ?? -1, 0.28, 0.02);
    t.near('1-C uHeatIntensity → ambient 0.65 (용암 균열 열기)', heatAt.ZONE_1C ?? -1, 0.65, 0.02);
    t.check('눈높이 0.8m 유지 (지형 기복 위에서도 ± 2cm)', minGroundGap > 0.78 && maxGroundGap < 0.82, `${minGroundGap.toFixed(4)} ~ ${maxGroundGap.toFixed(4)}`);
    t.check('프레임당 카메라 높이 변화 < 1.5cm (Step 2 댐핑 범위 안)', maxEyeJump < 0.015, `${maxEyeJump.toFixed(4)} m`);

    // 지형 기복: 격자 전체의 최고-최저 차
    const heights = buildHeightSamples(zonesConfig, cachedLayout!.grid);
    let lo = Infinity;
    let hi = -Infinity;
    for (const h of heights) {
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    t.check('지표 미세 기복 최고-최저 ≤ 0.14m', hi - lo <= 0.14, `${(hi - lo).toFixed(4)} m`);

    // 안테나 유도등: 1.2Hz 점멸, 뒤돌면 어디서든 시야에 들어온다
    const beacons = sim.ex.world.beacons;
    t.equal('유도등 2개 (꼭대기·중간)', beacons.length, 2);
    t.check('유도등 안개 무시 + 화면 고정 크기', beacons.every((b) => b.material.fog === false && b.material.sizeAttenuation === false));
    const period = 1 / zonesConfig.landmarks.beaconBlinkHz;
    t.check('점멸 1.2Hz: 반주기마다 켜짐/꺼짐', sim.ex.world.beaconOn(period * 0.25) && !sim.ex.world.beaconOn(period * 0.75) && sim.ex.world.beaconOn(period * 1.25));
    const camera = new THREE.PerspectiveCamera(droneConfig.camera.fovDeg, 16 / 9, 0.03, 900);
    camera.rotation.order = 'YXZ';
    const lm = zonesConfig.landmarks;
    // Step 5: 안테나는 격납고 지붕(bunkerAntennaBaseY) 위에 선다 → 유도등 스프라이트의 실제 월드 위치를 쓴다
    sim.ex.root.updateMatrixWorld(true);
    const [top, mid] = beacons.map((b) => b.getWorldPosition(new THREE.Vector3())).sort((a, b) => b.y - a.y);
    t.check('유도등이 격납고 지붕 위에 있음', mid.y > lm.bunkerAntennaBaseY && top.y > mid.y, `중간 ${mid.y.toFixed(2)} / 꼭대기 ${top.y.toFixed(2)} m (지붕 ${lm.bunkerAntennaBaseY} m)`);
    const samples = [-12, -30, -60, -95, -130, -158];
    const visible: string[] = [];
    for (const z of samples) {
      for (const x of [-8, 0, 8]) {
        const eye = new THREE.Vector3(x, evaluateGroundHeight(zonesConfig, x, z) + droneConfig.eyeHeightMeters, z);
        camera.position.copy(eye);
        // 뒤돌아(해치 쪽, +Z) 본다: 가까우면 지붕 위 안테나를 향해 고개를 든다 (드론 최대 Pitch 안에서, 꼭대기~중간 사이 중앙)
        const aim = top.clone().add(mid).multiplyScalar(0.5);
        const flat = Math.hypot(aim.x - eye.x, aim.z - eye.z);
        const pitch = Math.min(Math.atan2(aim.y - eye.y, flat), THREE.MathUtils.degToRad(droneConfig.camera.maxPitchDeg));
        camera.rotation.set(Math.max(0, pitch), Math.atan2(eye.x - top.x, eye.z - top.z), 0);
        camera.updateMatrixWorld(true);
        const ok = [top, mid].some((b) => {
          const p = b.clone().project(camera);
          return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && p.z < 1 && lineOfSight(sim, eye, b);
        });
        if (ok) visible.push(`${x},${z}`);
      }
    }
    const missing = samples.flatMap((z) => [-8, 0, 8].map((x) => `${x},${z}`)).filter((k) => !visible.includes(k));
    t.check('뒤돌면 18개 지점 모두에서 유도등이 화면 안·시야 확보', missing.length === 0, missing.length ? `안 보임: ${missing.join(' / ')}` : `${visible.length}/18`);
  });
  return finishTest('1', '0 → 160m 주행: 구역 대비·열기 균열 전환·안테나 유도등', t);
}

// ───────────── 2. 파츠 수직 단서 + 스캐너 ─────────────
function testCluesAndScanner(): TestResult {
  const t = new TestCase();
  t.run('2', () => {
    const sim = createSim();
    for (const p of partsConfig.parts) {
      const node = sim.ex.partField.nodeFor(p.partId);
      const h = node.clue.heightMeters;
      t.check(`${p.partId} 단서 높이 2.5~4.0m (${p.verticalClueType})`, h >= 2.5 && h <= 4.0, `${h.toFixed(2)} m`);
      // 0.8m 눈높이, 25m 앞(벙커 쪽)에서 단서 꼭대기가 지형·노드에 가리지 않는가
      const base = node.basePosition;
      const eye = new THREE.Vector3(base.x, evaluateGroundHeight(zonesConfig, base.x, base.z + 25) + droneConfig.eyeHeightMeters, base.z + 25);
      const clueTop = new THREE.Vector3(base.x, base.y + h - 0.1, base.z);
      t.check(`${p.partId} 단서 꼭대기가 25m 밖 0.8m 눈높이에서 보임`, lineOfSight(sim, eye, clueTop, QUERY_WORLD_AND_NODES, 1.5), `eye z ${eye.z.toFixed(1)}`);
      t.check(`${p.partId} 노드가 설정 좌표에 묻힘`, Math.abs(base.x - p.spawnPosition[0]) < 1e-9 && Math.abs(base.z - p.spawnPosition[2]) < 1e-9);
      t.equal(`${p.partId} 내구도·요구 티어 = 설정`, `${node.maxDurability}/${node.requiredToolTier}`, `${p.shellDurability}/${p.requiredChiselTier}`);
    }

    // 스캐너: Legs(−6.5, −34) 앞 18m에서 Q
    const legs = sim.ex.partField.nodeFor('Legs');
    teleport(sim, legs.basePosition.x + 3, legs.basePosition.z + 17.7, 0);
    run(sim, 0.2);
    const pos = sim.rig.interpolatedPosition.clone();
    const radius = effectAt('PartScannerRange');
    t.equal('스캔 반경 = PartScannerRange Lv1 = 28m', radius, zonesConfig.scanner.baseScanRadiusMeters);
    t.check('Q 스캔 발동', sim.ex.director.scan(pos));
    t.check('쿨다운 2.5초 동안 재발동 불가', !sim.ex.director.scan(pos), `남은 ${sim.ex.scanner.cooldownRemaining.toFixed(2)}s`);
    const scheduled = sim.ex.scanner.activePings;
    t.check('반경 안 Legs 신호 예약', scheduled.some((p) => p.nodeId === 'PART_Legs'));
    t.check('반경 밖 파츠(흉부 장갑 −68m)는 없음', !scheduled.some((p) => p.nodeId === 'PART_ChestArmor'));
    const legsPing = scheduled.find((p) => p.nodeId === 'PART_Legs')!;
    // 링 확장: 0.55초에 이징 반경, 1.1초에 28m
    run(sim, 0.55);
    t.near('0.55초 링 반경 = 28 × (1 − 0.5³)', sim.ex.scanner.currentRingRadius, evaluateScanRingRadius(0.55, 1.1, 28), 0.6);
    run(sim, 0.53);
    t.near('1.1초에 링 반경 28m 도달', evaluateScanRingRadius(1.1, zonesConfig.scanner.pulseExpandDurationSec, radius), radius, 1e-9);
    const vis = sim.ex.scanner.visiblePings().find((p) => p.nodeId === 'PART_Legs');
    t.check('링이 닿은 뒤 Legs 핑 표시', !!vis);
    const dist = Math.round(Math.hypot(legs.basePosition.x - sim.rig.interpolatedPosition.x, legs.basePosition.z - sim.rig.interpolatedPosition.z));
    t.equal('거리 글자 "PART SIGNAL 18m"', vis?.label, `PART SIGNAL ${dist}m`);
    t.equal('드론-파츠 거리 18m', dist, 18);
    t.near('핑 유지 = 3.5초', legsPing.expireAtSec - legsPing.revealAtSec, zonesConfig.scanner.pingHighlightDurationSec, 1e-9);
    run(sim, legsPing.expireAtSec - sim.time + 0.05);
    t.check('3.5초 뒤 핑 사라짐', !sim.ex.scanner.visiblePings().some((p) => p.nodeId === 'PART_Legs'));
    t.check('쿨다운 뒤 재발동 가능', sim.ex.director.scan(sim.rig.interpolatedPosition));

    // 1-C 마그마 결정 신호
    teleport(sim, 0, -128, 0);
    run(sim, 2.6);
    sim.ex.director.scan(sim.rig.interpolatedPosition);
    t.check('1-C 스캔: 마그마 결정 신호 포함', sim.ex.scanner.activePings.some((p) => p.kind === 'magma'), `${sim.ex.scanner.activePings.filter((p) => p.kind === 'magma').length}개`);
    t.check('1-C 스캔: 헬멧 바이저 파츠 신호 포함', sim.ex.scanner.activePings.some((p) => p.nodeId === 'PART_HelmetVisor'));
  });
  return finishTest('2', '파츠 수직 단서 식별 + Q 스캐너 청록 파동·핑', t);
}

// ───────────── 3. 구역 열기 배율 소모율·타격 열 부하·경고·냉각제 ─────────────
function testDrain(): TestResult {
  const t = new TestCase();
  t.run('3', () => {
    const sim = createSim();
    const measure = (x: number, z: number, seconds: number): number => {
      teleport(sim, x, z, 0);
      sim.ex.gauge.resetToFull();
      run(sim, 0.05);
      const before = sim.ex.gauge.currentGauge;
      run(sim, seconds);
      return (before - sim.ex.gauge.currentGauge) / seconds;
    };
    const rateA = measure(0, -20, 8);
    const rateC = measure(0, -130, 8);
    const cr = effectAt('ThermalCooling');
    t.near('1-A 소모율 = 1.25 × 1.0 / (1 + 0)', rateA, evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 1.0, cr), 1e-6);
    t.near('1-C 소모율 = 1.25 × 2.5 / (1 + 0)', rateC, evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 2.5, cr), 1e-6);
    t.near('1-C / 1-A 비율 = 2.5 (수식 비율)', rateC / rateA, 2.5, 1e-6);
    t.near('1-B 소모율 = 1.25 × 1.6', measure(0, -70, 4), GP.baseDrainPerSec * 1.6, 1e-6);
    t.near('냉각 업그레이드 Lv3: 1-C 소모율 = 3.125 / (1 + 0.5)', evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 2.5, effectAt('ThermalCooling', 3)), 3.125 / 1.5, 1e-9);

    // 타격 열 부하: 한 번 = +0.45, 프레임마다 −1.8·dt, 총 소모에 반영
    teleport(sim, 0, -130, 0, -20);
    sim.ex.gauge.resetToFull();
    run(sim, 0.1);
    const h0 = sim.ex.gauge.currentHeatLoad;
    const strikes: number[] = [];
    const unsub = sim.kit.tool.onStrikeExecuted.subscribe(() => strikes.push(sim.ex.gauge.currentHeatLoad));
    sim.kit.tool.triggerPrimaryStrike();
    unsub();
    t.equal('타격 1회 발생', strikes.length, 1);
    t.near('타격 1회 열 부하 +0.45', sim.ex.gauge.currentHeatLoad - h0, GP.actionHeatCostPerStrike, 1e-9);
    // 30번 연속 타격으로 열 부하를 쌓는다 (허공 타격도 모터가 돈다)
    for (let i = 0; i < 30; i++) sim.ex.director.onStrike();
    const heat = sim.ex.gauge.currentHeatLoad;
    t.near('31회 누적 열 부하 = 31 × 0.45', heat, 31 * GP.actionHeatCostPerStrike, 1e-6);
    const g0 = sim.ex.gauge.currentGauge;
    run(sim, 1);
    const heat1 = sim.ex.gauge.currentHeatLoad;
    t.near('1초 자연 냉각 −1.8', heat - heat1, GP.heatDecayPerSec * 1, 1e-6);
    // 1초 동안 열 부하가 선형으로 줄었으므로 평균 열 부하로 적분
    const expectedDrain = (evaluateGaugeDrainPerSec(GP.baseDrainPerSec, 2.5, cr) + (((heat + heat1) / 2) / 100) * GP.baseDrainPerSec * GP.heatToDrainMultiplier) * 1;
    t.near('열 부하 반영 총 소모 = Env + (Heat/100)·1.25·0.35', g0 - sim.ex.gauge.currentGauge, expectedDrain, 1e-3);
    t.check('열 부하가 있으면 같은 구역에서 더 빨리 닳음', sim.ex.gauge.lastDrain.heatDrainPerSec > 0, `${sim.ex.gauge.lastDrain.heatDrainPerSec.toFixed(4)}/s`);

    // 경고 20%
    sim.ex.gauge.debugSetGauge(sim.ex.gauge.maxGauge * 0.21);
    const warnBefore = sim.warnings.length;
    run(sim, 1.2);
    t.equal('20% 아래로 내려가는 순간 경고 1회', sim.warnings.length - warnBefore, 1);
    t.check('경고 상태', sim.ex.gauge.isWarningState);
    t.near('경고 uHeatIntensity = max(0.65, 0.55) = 0.65 (1-C)', sim.effects.heat, 0.65, 0.02);
    teleport(sim, 0, -20, 0);
    run(sim, 2.5);
    t.near('1-A 경고 uHeatIntensity = max(0, 0.55)', sim.effects.heat, droneConfig.fpv.warningHeatIntensity, 1e-6);
    // 마지막 프레임의 효과 갱신 시각 = 시간 증가 직전
    t.near('uWarningPulse = 0.5 + 0.5·sin(8t)', sim.effects.pulse, 0.5 + 0.5 * Math.sin((sim.time - DT) * droneConfig.fpv.warningPulseRadPerSec), 1e-6);

    // 냉각제
    const g1 = sim.ex.gauge.currentGauge;
    t.check('카트리지 0개: 냉각제 사용 불가', !sim.ex.director.useCoolant());
    sim.inventory.addCurrency(ProcessedCurrencyType.CoolantCartridge, 2);
    for (let i = 0; i < 20; i++) sim.ex.director.onStrike();
    const heatBefore = sim.ex.gauge.currentHeatLoad;
    t.check('냉각제 사용', sim.ex.director.useCoolant());
    t.near('MaxGauge × 0.45 회복', sim.ex.gauge.currentGauge - g1, Math.min(sim.ex.gauge.maxGauge - g1, sim.ex.gauge.maxGauge * GP.coolantRestoreRatio), 0.05);
    t.near('열 부하 80% 제거', sim.ex.gauge.currentHeatLoad, heatBefore * (1 - GP.coolantHeatClearRatio), 1e-6);
    t.equal('카트리지 1개 소모', sim.inventory.currency(ProcessedCurrencyType.CoolantCartridge), 1);
    run(sim, 0.4);
    t.check('청록 성에 FPV 효과 진행 중', sim.effects.overrides.frost > 0.2, sim.effects.overrides.frost.toFixed(3));
    run(sim, 0.7);
    t.equal('1.0초 뒤 성에 사라짐', sim.effects.overrides.frost, 0);
    sim.ex.gauge.resetToFull();
    t.check('게이지 100%면 냉각제 사용 안 함', !sim.ex.director.useCoolant());
  });
  return finishTest('3', '1-C(×2.5) / 1-A(×1.0) 소모율·타격 열 부하·경고·냉각제', t);
}

// ───────────── 4. 정상 귀환 ─────────────
function testNormalReturn(): TestResult {
  const t = new TestCase();
  t.run('4', () => {
    const sim = createSim();
    t.check('충돌 그룹: 드론 ↔ 해치 센서 교차', groupsInteract(GROUPS_DRONE, GROUPS_TRIGGER));
    t.check('지면·조준 질의는 센서를 무시', !groupsInteract(QUERY_WORLD_AND_NODES, GROUPS_TRIGGER) && !groupsInteract(QUERY_NODES_ONLY, GROUPS_TRIGGER));
    run(sim, 0.5);
    t.check('출격 직후 해치 위: 센서 안이지만 귀환 잠김', sim.ex.returns.droneInsideSensor() && !sim.ex.returns.isArmed && sim.gsm.current === GameState.DRONE_SORTIE_FPV);
    // 회귀: 해치 위에서 물리 스텝 없이 멀리 순간이동 → 남은 접촉 데이터로 귀환이 잘못 발동하면 안 된다
    sim.rig.activateRig({ position: { x: -3.5, y: 0, z: -16 }, yawRad: 0, pitchRad: 0 });
    sim.rig.setMovementEnabled(true);
    sim.ex.update(DT, DT, sim.time, sim.rig.interpolatedPosition);
    sim.ex.update(DT, DT, sim.time, sim.rig.interpolatedPosition);
    t.equal('순간이동 직후 오래된 센서 접촉으로 귀환 발동 안 함', sim.gsm.current, GameState.DRONE_SORTIE_FPV);
    // 원자재 + Legs 파츠를 싣고, 해치에서 8m 나갔다가 돌아온다
    loadTestCargo(sim, 10, 'Legs');
    sim.cargo.tryAddRaw(RawMaterialType.RawObsidian, 2, 2);
    teleport(sim, 0, -8, 180);
    run(sim, 0.2);
    t.check('3m 밖으로 나가면 센서 재무장', sim.ex.returns.isArmed);
    const g = sim.ex.gauge.currentGauge;
    t.check('게이지 > 0', g > 0, g.toFixed(2));
    let enteredAt = -1;
    sim.rig.setMoveInput({ forward: 1, right: 0 });
    run(sim, 6, () => {
      if (sim.gsm.current === GameState.DRONE_SORTIE_FPV) sim.rig.setMoveInput({ forward: 1, right: 0 });
      if (enteredAt < 0 && sim.gsm.current === GameState.DRONE_RETURN_NORMAL) enteredAt = sim.time;
      return enteredAt >= 0;
    });
    t.equal('해치 센서 진입 → DRONE_RETURN_NORMAL', sim.gsm.current, GameState.DRONE_RETURN_NORMAL);
    const p = sim.rig.interpolatedPosition;
    t.check('센서 반경 1.6m 안에서 발동', Math.hypot(p.x, p.z) <= SEQ.hatchTriggerRadiusMeters + droneConfig.collider.capsuleRadius + 0.05, `${Math.hypot(p.x, p.z).toFixed(2)} m`);
    t.check('이동 잠김', !sim.rig.isMovementEnabled);
    t.check('치즐 잠김', !sim.kit.tool.isEnabled);
    run(sim, SEQ.normalDeconDurationSec * 0.5);
    t.check('제염 중: 드론 하강 (카메라 오프셋 < 0)', sim.rig.cameraRig.sequenceOffsetY < -0.2, sim.rig.cameraRig.sequenceOffsetY.toFixed(3));
    t.check('제염 중: FPV 재·열기 노이즈 세척 (wash > 0.4)', sim.effects.overrides.wash > 0.4, sim.effects.overrides.wash.toFixed(3));
    t.equal('제염 중에는 아직 출격 상태 유지 (BUNKER 전)', sim.gsm.current, GameState.DRONE_RETURN_NORMAL);
    run(sim, SEQ.normalDeconDurationSec * 0.5 + 0.05);
    t.equal('1.5초 뒤 BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    const bin = sim.inventory.binSnapshot();
    t.equal('회수함: 화산 슬래그 10 (100%)', bin[RawMaterialType.VolcanicSlag], 10);
    t.equal('회수함: 흑요석 2 (100%)', bin[RawMaterialType.RawObsidian], 2);
    t.equal('Legs: InDroneCargo → InBunkerRecoveryBin', sim.parts.stateOf('Legs'), PartLifecycleState.InBunkerRecoveryBin);
    t.equal('적재함 비움', sim.cargo.currentLoad, 0);
    t.near('게이지 100% 리셋', sim.ex.gauge.normalizedRatio, 1, 1e-12);
    t.equal('열 부하 0', sim.ex.gauge.currentHeatLoad, 0);
    t.equal('FPV 덮어쓰기 해제', sim.effects.overrides.wash + sim.rig.cameraRig.sequenceOffsetY, 0);
    t.equal('이벤트: started → resolved → completed', sim.returnEvents.map((e) => `${e.kind}:${e.phase}`).join(','), 'normal:started,normal:resolved,normal:completed');
    t.check('회수된 Legs 노드는 필드에서 빠짐 (재스폰 없음)', sim.ex.partField.nodeFor('Legs').isShattered);
  });
  return finishTest('4', '정상 귀환: 1.5초 제염 → 100% 이송 → 게이지 100%', t);
}

// ───────────── 5. 긴급 강제 회수 ─────────────
function testEmergencyReturn(): TestResult {
  const t = new TestCase();
  t.run('5', () => {
    const sim = createSim();
    teleport(sim, 2, -40, 0);
    run(sim, 0.2);
    loadTestCargo(sim, 10, 'Legs');
    t.equal('Legs 화물 적재 (InDroneCargo)', sim.parts.stateOf('Legs'), PartLifecycleState.InDroneCargo);
    t.check('Legs 노드는 필드에서 파쇄 상태', sim.ex.partField.nodeFor('Legs').isShattered);
    sim.ex.gauge.debugSetGauge(0);
    t.equal('게이지 0 → DRONE_RETURN_EMERGENCY', sim.gsm.current, GameState.DRONE_RETURN_EMERGENCY);
    t.check('이동·타격 차단', !sim.rig.isMovementEnabled && !sim.kit.tool.isEnabled);
    const strikesBefore = sim.kit.tool.stats.strikes;
    sim.kit.tool.triggerPrimaryStrike();
    t.equal('강제 회수 중 타격 무시', sim.kit.tool.stats.strikes, strikesBefore);
    run(sim, SEQ.emergencyStaticDurationSec * 0.6);
    t.equal('신호 두절: uWarningPulse = 1.0', sim.effects.pulse, 1);
    t.check('스캔라인 왜곡 급증 (static > 0.6)', sim.effects.overrides.staticAmount > 0.6, sim.effects.overrides.staticAmount.toFixed(3));
    t.equal('1.2초 전에는 아직 회수 처리 전', sim.inventory.binSnapshot()[RawMaterialType.VolcanicSlag] ?? 0, 0);
    run(sim, SEQ.emergencyStaticDurationSec * 0.4 + 0.05);
    t.check('암전 (blackout ≥ 0.8)', sim.effects.overrides.blackout >= 0.8, sim.effects.overrides.blackout.toFixed(3));
    const bin = sim.inventory.binSnapshot();
    const lost = Math.floor(10 * GP.emergencyCargoLossRatio);
    t.equal('손실 = floor(10 × 0.35) = 3', lost, 3);
    t.equal('회수함: 슬래그 7 (6~7 범위)', bin[RawMaterialType.VolcanicSlag], 10 - lost);
    t.equal('리포트 손실 3', sim.ex.returns.report?.lost[RawMaterialType.VolcanicSlag], 3);
    t.equal('Legs → BuriedInField (영구 손실 없음)', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
    const node = sim.ex.partField.nodeFor('Legs');
    t.check('Legs 노드 즉시 재스폰 (파쇄 해제·충돌체 켜짐)', !node.isShattered && node.collider.isEnabled());
    t.check('재스폰 좌표 = [-6.5, 0, -34] (+ 지형 높이)', node.basePosition.x === -6.5 && node.basePosition.z === -34 && Math.abs(node.basePosition.y) < 0.12, `(${node.basePosition.x}, ${node.basePosition.y.toFixed(3)}, ${node.basePosition.z})`);
    t.equal('재스폰 노드 내구도 가득', node.currentDurability, node.maxDurability);
    t.check('수직 단서 다시 켜짐', node.clue.root.visible);
    t.check('리포트: 파츠 신호 재감지', sim.ex.returns.report?.partsRespawned.some((r) => r.partId === 'Legs') ?? false);
    t.equal('적재함 비움', sim.cargo.currentLoad, 0);
    t.equal('리포트 단계', sim.ex.returns.phase, 'emergencyReport');
    run(sim, SEQ.recoveryReportDurationSec - 0.1);
    t.equal('리포트 2.5초 동안은 아직 회수 화면', sim.gsm.current, GameState.DRONE_RETURN_EMERGENCY);
    run(sim, 0.15);
    t.equal('2.5초 리포트 뒤 BUNKER_FPS', sim.gsm.current, GameState.BUNKER_FPS);
    t.equal('이벤트 순서', sim.returnEvents.map((e) => `${e.kind}:${e.phase}`).join(','), 'emergency:started,emergency:resolved,emergency:completed');

    // 재출격: 게이지 가득, Legs를 다시 캐서 실을 수 있다 (진행 불능 없음)
    sim.gsm.requestTransition(GameState.DRONE_LINK_TRANSITION);
    sim.gsm.requestTransition(GameState.DRONE_SORTIE_FPV);
    t.near('재출격 게이지 100%', sim.ex.gauge.normalizedRatio, 1, 1e-12);
    t.check('재출격: Legs 노드 그대로 매장', !sim.ex.partField.nodeFor('Legs').isShattered);
  });
  return finishTest('5', '긴급 강제 회수: 10개 중 7개 회수 + Legs 원래 좌표 재스폰', t);
}

// ───────────── 6. 티어 부족 튕김 + 미수거 파츠 원석 ─────────────
function testTierBlockAndLooseOre(): TestResult {
  const t = new TestCase();
  t.run('6', () => {
    const sim = createSim();
    // 산소 백팩 (요구 티어 2)을 Tier 1으로 친다
    const pack = sim.ex.partField.nodeFor('OxygenBackpack');
    teleport(sim, pack.basePosition.x, pack.basePosition.z + 1.75, 0, -12);
    run(sim, 0.3);
    t.equal('조준: 산소 백팩 노드', sim.kit.tool.currentTarget?.node.nodeId, 'PART_OxygenBackpack');
    sim.kit.tool.triggerPrimaryStrike();
    t.equal('StrikeBlocked 발행 ("상위 치즐 출력 필요")', sim.blocked.length, 1);
    t.equal('요구 티어 2 / 현재 1', `${sim.blocked[0]?.requiredTier}/${sim.blocked[0]?.toolTier}`, '2/1');
    t.equal('내구도 그대로', pack.currentDurability, pack.maxDurability);
    sim.kit.tool.setUpgradeLevel(4, 1);
    run(sim, 1);
    sim.kit.tool.triggerPrimaryStrike();
    t.check('Tier 2면 피해가 들어감', pack.currentDurability < pack.maxDurability, `${pack.currentDurability}/${pack.maxDurability}`);

    // Legs를 깨고 원석이 날아오기 전에 귀환 → 원래 좌표 재스폰
    const legs = sim.ex.partField.nodeFor('Legs');
    teleport(sim, legs.basePosition.x, legs.basePosition.z + 1.75, 0, -12);
    sim.kit.tool.setUpgradeLevel(7, 7);
    run(sim, 0.3);
    run(sim, 3, () => {
      sim.kit.tool.triggerPrimaryStrike();
      return legs.isShattered;
    });
    t.check('Legs 껍질 파쇄', legs.isShattered);
    t.equal('파츠 원석이 아직 화물에 없음', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
    sim.ex.gauge.debugSetGauge(0);
    run(sim, SEQ.emergencyStaticDurationSec + 0.1);
    t.check('미수거 파츠 원석 → 귀환 시 원래 좌표에 재스폰', !legs.isShattered);
    t.equal('Legs 상태 BuriedInField', sim.parts.stateOf('Legs'), PartLifecycleState.BuriedInField);
  });
  return finishTest('6', '티어 부족 튕김 + 미수거 파츠 원석 재스폰', t);
}

// ───────────── 설정 교차 검증 ─────────────
function testConfigs(): TestResult {
  const t = new TestCase();
  t.run('cfg', () => {
    const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
    t.equal('구역 3개', zonesConfig.zones.length, 3);
    t.equal('BaseDrainPerSec 1.25', GP.baseDrainPerSec, 1.25);
    t.equal('스캔 반경 28 = 밸런스 PartScannerRange 기본값', effectAt('PartScannerRange'), 28);
    const z1 = clone(rawZones);
    z1.zones[2].zoneHeatMultiplier = 3;
    t.throws('밸런스와 다른 열기 배율 거부', () => parseExteriorZonesConfig(z1));
    const z2 = clone(rawZones);
    z2.zones[1].zRangeMeters = [50, 100];
    t.throws('구역 사이 빈틈 거부', () => parseExteriorZonesConfig(z2));
    const z3 = clone(rawZones);
    z3.terrain.maxReliefMeters = 0.2;
    t.throws('기복 0.14m 초과 거부', () => parseExteriorZonesConfig(z3));
    const z4 = clone(rawZones);
    (z4.zones[0].nodeDistribution as Record<string, number>).unknown_node = 2;
    t.throws('없는 노드 종류 거부', () => parseExteriorZonesConfig(z4));
    const p1 = clone(rawParts);
    p1.parts[0].spawnPosition = [-6.5, 0, -80];
    t.throws('파츠가 선언 구역 밖이면 거부', () => parseExosuitPartsConfig(p1));
    const p2 = clone(rawParts);
    p2.parts.pop();
    t.throws('파츠 5종 중 하나라도 없으면 거부 (진행 불능 방지)', () => parseExosuitPartsConfig(p2));
    const p3 = clone(rawParts);
    p3.parts[0].spawnPosition = [-6.5, -2, -34];
    t.throws('지하 매장(수직 굴착) 거부', () => parseExosuitPartsConfig(p3));

    const layout = cachedLayout ?? buildExteriorLayout(zonesConfig, partsConfig, nodesConfig);
    for (const zone of zonesConfig.zones) {
      for (const [typeId, count] of Object.entries(zone.nodeDistribution)) {
        const placed = layout.nodes.filter((n) => n.nodeTypeId === typeId && -n.z >= zone.zRangeMeters[0] && -n.z < zone.zRangeMeters[1]).length;
        t.equal(`${zone.zoneId} ${typeId} ${count}개 배치`, placed, count);
      }
    }
    const laneHits = layout.nodes.filter((n) => Math.abs(n.x) < zonesConfig.terrain.clearLaneHalfWidthMeters);
    t.equal('중앙 개척로(|x| < 1.4m)에 노드 없음', laneHits.length, 0);
    const outOfBounds = layout.nodes.filter((n) => {
      const zone = zonesConfig.zones.find((z) => -n.z >= z.zRangeMeters[0] && -n.z < z.zRangeMeters[1]);
      return !zone || Math.abs(n.x) > zone.halfWidthMeters;
    });
    t.equal('모든 노드가 구역 폭 안', outOfBounds.length, 0);
  });
  return finishTest('cfg', '외부 구역·파츠 설정 교차 검증', t);
}

export async function runStep4Verification(output: Pick<ILogger, 'info' | 'error'> = console): Promise<VerificationReport> {
  await RAPIER.init();
  const tests = [testTraverse(), testCluesAndScanner(), testDrain(), testNormalReturn(), testEmergencyReturn(), testTierBlockAndLooseOre(), testConfigs()];
  return buildReport('Step 4 외부 화산 서브존·파츠·게이지 리스크-리턴 검증', tests, output);
}
```

## 수정 — `src/Debug/runVerifiers.ts` (17줄)

```ts
/**
 * 터미널 실행용: `npm run verify` (Step 1 ~ Step 5). 하나라도 실패하면 종료 코드 1.
 * Node의 TypeScript 타입 제거 실행 기능으로 그대로 돌린다.
 */
import { runStep1Verification } from './Step1ArchitectureVerifier.ts';
import { runStep2Verification } from './Step2RigVerifier.ts';
import { runStep3Verification } from './Step3HarvestVerifier.ts';
import { runStep4Verification } from './Step4ExteriorVerifier.ts';
import { runStep5Verification } from './Step5BunkerVerifier.ts';

const step1 = runStep1Verification(console);
const step2 = await runStep2Verification(console);
const step3 = await runStep3Verification(console);
const step4 = await runStep4Verification(console);
const step5 = await runStep5Verification(console);
const nodeProcess = (globalThis as { process?: { exitCode?: number } }).process;
if (nodeProcess) nodeProcess.exitCode = step1.pass && step2.pass && step3.pass && step4.pass && step5.pass ? 0 : 1;
```

## 수정 — `src/Rigs/Drone/Fpv/FpvEffectState.ts` (117줄)

```ts
import type { GameEventBus } from '../../../Core/Events/EventBus.ts';
import type { Unsubscribe } from '../../../Core/Events/Signal.ts';
import { dampScalar } from '../../../Core/Formulas/Damping.ts';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';

/** 게이지 표시 상태 (HUD 색·문구). 비율만으로 결정되는 순수 함수. */
export interface GaugeVisualState {
  readonly ratio: number;
  readonly isWarning: boolean;
  readonly color: string;
}

export function gaugeVisualState(current: number, max: number, warningRatio: number): GaugeVisualState {
  const ratio = max > 0 ? Math.max(0, Math.min(1, current / max)) : 0;
  const isWarning = ratio <= warningRatio;
  return {
    ratio,
    isWarning,
    color: isWarning ? VolcanicPaletteTokens.HeatDangerOrange.hex.min : VolcanicPaletteTokens.RestorationCyan.hex.min,
  };
}

/**
 * 열기 구역 배율 → 열기 연출 강도 (0~1). 구역 설정에 ambientHeatVfxIntensity가 없을 때의 대체 환산.
 *   intensity = clamp((heat − 1) / (maxHeat − 1), 0, 1)
 */
export function heatIntensityFromMultiplier(heatMultiplier: number, maxHeatMultiplier: number): number {
  if (maxHeatMultiplier <= 1) return heatMultiplier > 1 ? 1 : 0;
  return Math.max(0, Math.min(1, (heatMultiplier - 1) / (maxHeatMultiplier - 1)));
}

/** Step 4 명세 수식: uHeatIntensity = max(ambientHeatVfxIntensity, IsWarningState ? warningHeat : 0) */
export function evaluateHeatUniform(ambientHeatVfxIntensity: number, isWarning: boolean, warningHeatIntensity: number): number {
  return Math.max(ambientHeatVfxIntensity, isWarning ? warningHeatIntensity : 0);
}

/** Step 4 명세 수식: uWarningPulse = IsWarningState ? 0.5 + 0.5·sin(time × ω) : 0 */
export function evaluateWarningPulse(isWarning: boolean, timeSec: number, radPerSec: number): number {
  return isWarning ? 0.5 + 0.5 * Math.sin(timeSec * radPerSec) : 0;
}

/** 귀환·냉각제 시퀀스가 잠깐 덮어쓰는 피드 연출 (0~1). */
export interface FeedSequenceOverrides {
  /** 신호 두절 노이즈·스캔라인 왜곡 (긴급 회수). */
  staticAmount: number;
  /** 화면 암전. */
  blackout: number;
  /** 제염 세척: 재·열기 노이즈를 걷어 낸다 (1 = 완전히 맑음). */
  wash: number;
  /** 냉각제 청록 성에. */
  frost: number;
  /** 1이면 uWarningPulse를 1.0으로 고정 (긴급 회수). */
  forcePulse: number;
  /** Step 5 콘솔 링크 동기화 글리치 (1 → 0): 수평 동기 롤·찢김·RGB 분리. */
  syncGlitch: number;
}

/**
 * FPV 후처리 유니폼의 목표값과 현재값 (WebGL 없이 검증 가능한 순수 상태).
 * EventBus(GaugeState, ZoneHeatChanged)만 구독한다.
 *   heat  = max(구역 고유 열기(댐핑), 경고 ? 0.55 : 0)
 *   pulse = 경고 ? 0.5 + 0.5·sin(t × 8) : 0
 */
export class FpvEffectState {
  /** uHeatIntensity 최종값. */
  heat = 0;
  /** 경고 테두리 글로우 양 (댐핑). */
  warning = 0;
  /** uWarningPulse 최종값. */
  pulse = 0;
  ambient = 0;
  ambientTarget = 0;
  warningTarget = 0;
  isWarning = false;
  readonly overrides: FeedSequenceOverrides = { staticAmount: 0, blackout: 0, wash: 0, frost: 0, forcePulse: 0, syncGlitch: 0 };

  private readonly fpv: DroneRigConfig['fpv'];
  private readonly warningRatio: number;
  private readonly maxHeatMultiplier: number;
  private readonly unsubscribers: Unsubscribe[] = [];

  constructor(bus: GameEventBus, config: DroneRigConfig, maxHeatMultiplier: number) {
    this.fpv = config.fpv;
    this.warningRatio = config.gaugeWarningRatio;
    this.maxHeatMultiplier = maxHeatMultiplier;
    this.unsubscribers.push(
      bus.subscribe('GaugeState', (e) => {
        this.isWarning = e.isDepleted || gaugeVisualState(e.current, e.max, this.warningRatio).isWarning;
        this.warningTarget = this.isWarning ? 1 : 0;
      }),
      bus.subscribe('ZoneHeatChanged', (e) => {
        this.ambientTarget = e.ambientHeatVfxIntensity ?? heatIntensityFromMultiplier(e.heatMultiplier, this.maxHeatMultiplier);
      }),
    );
  }

  /** 구역 열기·경고를 즉시 목표값으로 맞춘다 (출격 시작·검증용). */
  snap(): void {
    this.ambient = this.ambientTarget;
    this.warning = this.warningTarget;
  }

  update(dt: number, timeSec: number): void {
    const lambda = this.fpv.effectResponseLambda;
    this.ambient = dampScalar(this.ambient, this.ambientTarget, lambda, dt);
    this.warning = dampScalar(this.warning, this.warningTarget, lambda, dt);
    const o = this.overrides;
    const wash = 1 - o.wash;
    this.heat = evaluateHeatUniform(this.ambient, this.isWarning, this.fpv.warningHeatIntensity) * wash;
    this.pulse = o.forcePulse > 0 ? 1 : evaluateWarningPulse(this.isWarning, timeSec, this.fpv.warningPulseRadPerSec);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
  }
}
```

## 수정 — `src/Rigs/Drone/Fpv/FpvPostProcess.ts` (216줄)

```ts
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { DroneRigConfig } from '../../../Data/Configs/DroneRigConfig.ts';
import { VolcanicPaletteTokens } from '../../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { FpvEffectState } from './FpvEffectState.ts';

/**
 * FPV 카메라 피드 셰이더. OutputPass 다음(sRGB 최종 색)에 걸어 경고 주황이 팔레트 값 그대로 나오게 한다.
 * - 렌즈 비네팅 + 은은한 수평 스캔라인 + 미세 그레인
 * - uHeat(열기 구역) / uWarning(게이지 20% 이하): 테두리 주황 맥동 글로우 + 아지랑이 UV 사인파 변위
 * - Step 4: uStatic(긴급 회수 신호 두절 찢김·노이즈) · uBlackout(암전) · uWash(제염 세척) · uFrost(냉각제 청록 성에)
 * - Step 5: uSyncGlitch(콘솔 링크 동기화: 수평 동기 롤 + 띠 찢김 + RGB 분리, 1 → 0으로 안정)
 */
const FpvFeedShader = {
  name: 'FpvFeedShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uHeatIntensity: { value: 0 },
    uWarningPulse: { value: 0 },
    uWarningAmount: { value: 0 },
    uVignette: { value: 0.4 },
    uScanlineOpacity: { value: 0.04 },
    uScanlineDensity: { value: 0.33 },
    uDistortion: { value: 0.006 },
    uHeatColor: { value: new THREE.Color() },
    uStatic: { value: 0 },
    uBlackout: { value: 0 },
    uWash: { value: 0 },
    uFrost: { value: 0 },
    uFrostColor: { value: new THREE.Color() },
    uSyncGlitch: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uResolution;
    uniform float uHeatIntensity;
    uniform float uWarningPulse;
    uniform float uWarningAmount;
    uniform float uVignette;
    uniform float uScanlineOpacity;
    uniform float uScanlineDensity;
    uniform float uDistortion;
    uniform vec3 uHeatColor;
    uniform float uStatic;
    uniform float uBlackout;
    uniform float uWash;
    uniform float uFrost;
    uniform vec3 uFrostColor;
    uniform float uSyncGlitch;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec2 centered = vUv - 0.5;
      float aspect = uResolution.x / max(uResolution.y, 1.0);
      // 0(중앙) → 1(모서리)
      float radial = length(centered * vec2(aspect, 1.0)) / length(vec2(aspect, 1.0) * 0.5);
      float edge = smoothstep(0.35, 1.0, radial);
      float hot = max(uHeatIntensity, uWarningAmount);

      // 아지랑이 굴절: 위로 흐르는 두 겹 사인파, 테두리일수록 강하게
      float waveA = sin(vUv.y * 58.0 - uTime * 6.3) * sin(vUv.x * 21.0 + uTime * 1.9);
      float waveB = sin(vUv.y * 29.0 + vUv.x * 11.0 - uTime * 4.2);
      vec2 offset = vec2(waveA, waveB) * uDistortion * hot * (0.3 + 0.7 * edge);
      // 신호 두절: 가로 띠 단위로 화면이 찢기며 밀린다
      float band = floor(vUv.y * 64.0);
      float tear = hash(vec2(band, floor(uTime * 24.0))) - 0.5;
      offset.x += tear * 0.09 * uStatic * step(0.55, hash(vec2(band * 1.7, floor(uTime * 12.0))));
      // 링크 동기화: 화면 전체가 세로로 롤링하고, 굵은 띠가 좌우로 크게 어긋난다
      float sync = uSyncGlitch * uSyncGlitch;
      vec2 syncUv = vUv;
      syncUv.y = fract(syncUv.y + sync * (0.35 * fract(uTime * 3.1) + 0.05 * sin(uTime * 40.0)));
      float syncBand = floor(syncUv.y * 18.0);
      offset.x += (hash(vec2(syncBand, floor(uTime * 30.0))) - 0.5) * 0.22 * sync;
      vec2 sampleUv = syncUv + offset;
      vec3 color = texture2D(tDiffuse, sampleUv).rgb;
      float split = 0.012 * uSyncGlitch;
      color.r = mix(color.r, texture2D(tDiffuse, sampleUv + vec2(split, 0.0)).r, step(0.001, uSyncGlitch));
      color.b = mix(color.b, texture2D(tDiffuse, sampleUv - vec2(split, 0.0)).b, step(0.001, uSyncGlitch));

      // 열기 상태에서 테두리 색수차 (값싼 렌즈 열변형 느낌)
      float ca = 0.0025 * hot * edge;
      color.r = mix(color.r, texture2D(tDiffuse, sampleUv + centered * ca).r, hot);

      // 스캔라인 (밝기만 살짝 깎는다)
      float scan = 0.5 + 0.5 * sin(vUv.y * uResolution.y * uScanlineDensity * 3.14159265);
      float washKeep = 1.0 - uWash;
      color *= 1.0 - (uScanlineOpacity * washKeep + 0.5 * uStatic) * scan;

      // 미세 그레인 (경고 시 조금 늘어남, 제염 세척 때 걷힘)
      float grain = hash(vUv * uResolution + fract(uTime * 37.0)) - 0.5;
      color += grain * (0.018 + 0.03 * uWarningAmount) * washKeep;

      // 신호 두절 백색 노이즈
      float snow = hash(vUv * uResolution * 0.5 + fract(uTime * 53.0));
      color = mix(color, vec3(snow), clamp(uStatic * 0.6 + uSyncGlitch * 0.45, 0.0, 0.85));

      // 렌즈 비네팅
      float vignette = smoothstep(1.15, 0.45, radial);
      color *= mix(1.0 - uVignette, 1.0, vignette);

      // 테두리 주황 맥동 글로우 (구역 열기는 고정, 게이지 경고는 맥동)
      float glow = edge * edge * (uHeatIntensity * 0.32 + uWarningAmount * (0.30 + 0.38 * uWarningPulse));
      color = mix(color, uHeatColor, clamp(glow, 0.0, 0.8));

      // 냉각제 성에: 테두리부터 얼어붙는 청록 결정 무늬
      if (uFrost > 0.0) {
        vec2 cell = vUv * vec2(aspect, 1.0) * 26.0;
        float crystal = abs(sin(cell.x * 1.7 + sin(cell.y * 2.3)) * cos(cell.y * 1.3 - cell.x * 0.7));
        float frostMask = smoothstep(0.2, 0.95, radial + crystal * 0.25) * uFrost;
        color = mix(color, uFrostColor, clamp(frostMask * 0.75, 0.0, 0.8));
        color += uFrostColor * 0.08 * uFrost;
      }

      // 제염 직후 맑아진 화면 (살짝 밝고 깨끗하게)
      color = mix(color, color * 1.06 + 0.015, uWash);
      color *= 1.0 - uBlackout;

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

export interface FpvPipelineOptions {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** 뷰모델 전용 장면·카메라: 깊이를 지운 뒤 위에 그려 양팔이 벽에 파묻히지 않게 한다. */
  readonly viewmodelScene: THREE.Scene;
  readonly viewmodelCamera: THREE.PerspectiveCamera;
  readonly config: DroneRigConfig;
  readonly effects: FpvEffectState;
}

/** EffectComposer 체인: 월드 → 뷰모델(깊이 클리어) → 톤 매핑 출력 → FPV 피드 셰이더. */
export class FpvPostProcess {
  readonly composer: EffectComposer;
  readonly feedPass: ShaderPass;

  private readonly effects: FpvEffectState;

  constructor(options: FpvPipelineOptions) {
    this.effects = options.effects;
    const fpv = options.config.fpv;
    this.composer = new EffectComposer(options.renderer);
    this.composer.addPass(new RenderPass(options.scene, options.camera));

    const viewmodelPass = new RenderPass(options.viewmodelScene, options.viewmodelCamera);
    viewmodelPass.clear = false;
    viewmodelPass.clearDepth = true;
    this.composer.addPass(viewmodelPass);

    this.composer.addPass(new OutputPass());

    this.feedPass = new ShaderPass(FpvFeedShader);
    const u = this.feedPass.uniforms;
    u.uVignette.value = fpv.vignetteStrength;
    u.uScanlineOpacity.value = fpv.scanlineOpacity;
    u.uScanlineDensity.value = fpv.scanlineDensity;
    u.uDistortion.value = fpv.heatDistortionAmplitude;
    (u.uHeatColor.value as THREE.Color).setStyle(VolcanicPaletteTokens.HeatDangerOrange.hex.min, THREE.NoColorSpace);
    (u.uFrostColor.value as THREE.Color).setStyle(VolcanicPaletteTokens.RestorationCyan.hex.min, THREE.NoColorSpace);
    this.composer.addPass(this.feedPass);
  }

  /**
   * FPV 피드 셰이더 켜기/끄기. 벙커 인간 시점에서는 끈다 (드론 열기·스캔라인이 벙커에 남지 않게).
   * 끄면 EffectComposer가 마지막 활성 패스(OutputPass)를 화면 출력으로 바꾼다.
   */
  setFeedEnabled(enabled: boolean): void {
    this.feedPass.enabled = enabled;
  }

  get feedEnabled(): boolean {
    return this.feedPass.enabled;
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    (this.feedPass.uniforms.uResolution.value as THREE.Vector2).set(width * pixelRatio, height * pixelRatio);
  }

  render(dt: number, timeSec: number): void {
    const u = this.feedPass.uniforms;
    u.uTime.value = timeSec;
    u.uHeatIntensity.value = this.effects.heat;
    u.uWarningAmount.value = this.effects.warning;
    u.uWarningPulse.value = this.effects.pulse;
    const o = this.effects.overrides;
    u.uStatic.value = o.staticAmount;
    u.uBlackout.value = o.blackout;
    u.uWash.value = o.wash;
    u.uFrost.value = o.frost;
    u.uSyncGlitch.value = o.syncGlitch;
    this.composer.render(dt);
  }

  dispose(): void {
    this.composer.dispose();
  }
}
```

## 수정 — `src/Rigs/Shared/DesktopInput.ts` (103줄)

```ts
/**
 * PC 키보드·마우스 입력. 게임 로직을 직접 알지 못하고, 넘겨받은 콜백만 부른다.
 * - Pointer Lock API: 캔버스 클릭으로 잠그고, 잠긴 동안의 movementX/Y를 시선 입력으로 넘긴다.
 * - WASD / 방향키: 앞뒤·좌우 축(−1~1)으로 모아 넘긴다.
 */
export interface DesktopInputHandlers {
  onLook(movementX: number, movementY: number): void;
  onMove(forward: number, right: number): void;
  onPrimary?(event: MouseEvent): void;
  /** 주 버튼을 뗐을 때 (홀드 연타 종료). */
  onPrimaryRelease?(event: MouseEvent): void;
  /** Step 4: 보조 버튼(우클릭) — 파츠 스캐너. 잠금 중에만. */
  onSecondary?(event: MouseEvent): void;
  onKey?(event: KeyboardEvent): void;
  onPointerLockChange?(locked: boolean): void;
}

/** 브라우저가 첫 잠금 직후 보내는 비정상적으로 큰 이동값을 걸러내는 한계(픽셀). */
const MAX_POINTER_DELTA = 300;

export class DesktopInput {
  private readonly canvas: HTMLElement;
  private readonly handlers: DesktopInputHandlers;
  private readonly pressed = new Set<string>();
  private readonly listeners: Array<[EventTarget, string, EventListener]> = [];

  constructor(canvas: HTMLElement, handlers: DesktopInputHandlers) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.listen(document, 'mousemove', (e) => {
      const m = e as MouseEvent;
      if (!this.isLocked) return;
      if (Math.abs(m.movementX) > MAX_POINTER_DELTA || Math.abs(m.movementY) > MAX_POINTER_DELTA) return;
      this.handlers.onLook(m.movementX, m.movementY);
    });
    this.listen(canvas, 'mousedown', (e) => {
      const m = e as MouseEvent;
      if (m.button === 0 && this.isLocked) this.handlers.onPrimary?.(m);
      if (m.button === 2 && this.isLocked) this.handlers.onSecondary?.(m);
    });
    // 우클릭 메뉴가 조종을 가로막지 않게
    this.listen(canvas, 'contextmenu', (e) => e.preventDefault());
    this.listen(document, 'mouseup', (e) => {
      const m = e as MouseEvent;
      if (m.button === 0) this.handlers.onPrimaryRelease?.(m);
    });
    this.listen(document, 'pointerlockchange', () => {
      if (!this.isLocked) {
        this.pressed.clear();
        this.handlers.onPrimaryRelease?.(new MouseEvent('mouseup'));
      }
      this.emitMove();
      this.handlers.onPointerLockChange?.(this.isLocked);
    });
    this.listen(window, 'keydown', (e) => {
      const k = e as KeyboardEvent;
      if (k.repeat) return;
      this.pressed.add(k.code);
      this.emitMove();
      this.handlers.onKey?.(k);
    });
    this.listen(window, 'keyup', (e) => {
      this.pressed.delete((e as KeyboardEvent).code);
      this.emitMove();
    });
    this.listen(window, 'blur', () => {
      this.pressed.clear();
      this.emitMove();
    });
  }

  get isLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** 지금 눌려 있는 키인가 (예: ShiftLeft 달리기). 포인터 잠금이 풀리면 모두 떼어진 것으로 본다. */
  isKeyDown(code: string): boolean {
    return this.pressed.has(code);
  }

  requestLock(): void {
    if (!this.isLocked) void this.canvas.requestPointerLock();
  }

  releaseLock(): void {
    if (this.isLocked) document.exitPointerLock();
  }

  dispose(): void {
    for (const [target, type, listener] of this.listeners.splice(0)) target.removeEventListener(type, listener);
  }

  private emitMove(): void {
    const axis = (pos: string[], neg: string[]) =>
      (pos.some((c) => this.pressed.has(c)) ? 1 : 0) - (neg.some((c) => this.pressed.has(c)) ? 1 : 0);
    this.handlers.onMove(axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']), axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']));
  }

  private listen(target: EventTarget, type: string, listener: EventListener): void {
    target.addEventListener(type, listener);
    this.listeners.push([target, type, listener]);
  }
}
```

## 수정 — `src/World/ExteriorExpedition.ts` (164줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Like } from '../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import type { GameStateManager } from '../Core/StateMachine/GameStateManager.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZonesConfig } from '../Data/Configs/ExteriorZonesConfig.ts';
import type { ExosuitPartId } from '../Data/Enums/index.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { CargoHold } from '../Data/Models/CargoHold.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { Stage1HarvestKit } from '../Harvest/Stage1HarvestKit.ts';
import { ExteriorSortieDirector } from './ExteriorSortieDirector.ts';
import type { DirectorAudioSink } from './ExteriorSortieDirector.ts';
import { DroneGaugeSystem } from './Gauge/DroneGaugeSystem.ts';
import { ExosuitPartField } from './Parts/ExosuitPartField.ts';
import { SortieReturnController } from './Return/SortieReturnController.ts';
import type { ReturnAudioSink, ReturnDroneHandle, ReturnFeedOverrides } from './Return/SortieReturnController.ts';
import { PartScannerSystem } from './Scanner/PartScannerSystem.ts';
import type { ExteriorLayout } from './Terrain/ExteriorLayout.ts';
import { buildExteriorVolcanicWorld } from './Terrain/ExteriorVolcanicWorldBuilder.ts';
import type { ExteriorWorld } from './Terrain/ExteriorVolcanicWorldBuilder.ts';
import { ExteriorZoneTracker } from './Terrain/ExteriorZoneTracker.ts';

type RapierModule = typeof RAPIER;

/** 외부 탐사 효과음 (Stage1ChiselAudio가 모두 구현한다: 같은 140Hz 하이패스 통로). */
export type ExpeditionAudioSink = DirectorAudioSink & ReturnAudioSink & { playScannerPulse(): void };

/** 해치 착륙 패드 위 출격 위치 (센서 안이지만 한 번 멀어지기 전에는 귀환이 잠겨 있다). */
export const EXTERIOR_DRONE_SPAWN = Object.freeze({ position: { x: 0, y: 0, z: -0.6 }, yawRad: 0, pitchRad: -0.08 });
export const EXTERIOR_HATCH_POSITION: Vec3Like = Object.freeze({ x: 0, y: 0, z: 0 });

export interface ExteriorExpeditionOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly zonesConfig: ExteriorZonesConfig;
  readonly partsConfig: ExosuitPartsConfig;
  readonly layout: ExteriorLayout;
  readonly kit: Stage1HarvestKit;
  readonly crackStages: number;
  readonly cargo: CargoHold;
  readonly inventory: BunkerInventory;
  readonly parts: PartProgressModel;
  readonly drone: ReturnDroneHandle;
  readonly overrides: ReturnFeedOverrides;
  /** 업그레이드 수식 결과 조회 (effectKey가 아니라 upgradeId). */
  readonly effectAt: (upgradeId: string) => number;
  readonly audio?: () => ExpeditionAudioSink | null;
  readonly onReturnedToBunker?: () => void;
  /** Step 5: BUNKER_FPS 전환 직전 핸드오프 (콘솔 링크 컨트롤러). */
  readonly handoffToBunker?: (kind: 'normal' | 'emergency') => void;
  /** false면 메시 없이 물리·로직만 (Node 검증기). */
  readonly visuals?: boolean;
}

/** Step 4 외부 탐사 한 벌: 지형·파츠·게이지·구역·스캐너·귀환·지휘자. */
export interface ExteriorExpedition {
  readonly root: THREE.Group;
  readonly world: ExteriorWorld;
  readonly gauge: DroneGaugeSystem;
  readonly zones: ExteriorZoneTracker;
  readonly partField: ExosuitPartField;
  readonly scanner: PartScannerSystem;
  readonly returns: SortieReturnController;
  readonly director: ExteriorSortieDirector;
  update(simDt: number, realDt: number, timeSec: number, dronePosition: THREE.Vector3): void;
}

export function partFieldOrigins(config: ExosuitPartsConfig): Partial<Record<ExosuitPartId, Vec3Like>> {
  const out: Partial<Record<ExosuitPartId, Vec3Like>> = {};
  for (const p of config.parts) out[p.partId] = { x: p.spawnPosition[0], y: p.spawnPosition[1], z: p.spawnPosition[2] };
  return out;
}

export function buildExteriorExpedition(o: ExteriorExpeditionOptions): ExteriorExpedition {
  const root = new THREE.Group();
  root.name = 'ExteriorExpedition';
  const world = buildExteriorVolcanicWorld({ rapier: o.rapier, world: o.world, config: o.zonesConfig, layout: o.layout, visuals: o.visuals });
  root.add(world.root);

  const gauge = new DroneGaugeSystem(o.bus, o.zonesConfig.gaugeFormulaParams, o.effectAt('DroneBatteryMax'));
  const zones = new ExteriorZoneTracker(o.bus, o.zonesConfig);
  const partField = new ExosuitPartField({
    rapier: o.rapier,
    world: o.world,
    config: o.partsConfig,
    field: o.kit.field,
    crackStages: o.crackStages,
    groundHeightAt: world.groundHeightAt,
  });
  partField.syncWithProgress(o.parts);

  const scanner = new PartScannerSystem({
    bus: o.bus,
    config: o.zonesConfig.scanner,
    nodes: () => o.kit.field.all,
    radius: () => o.effectAt('PartScannerRange'),
    groundHeightAt: world.groundHeightAt,
    onPulseSound: () => o.audio?.()?.playScannerPulse(),
  });
  root.add(scanner.root);

  const setToolEnabled = (enabled: boolean) => o.kit.tool.setEnabled(enabled);
  const returns = new SortieReturnController({
    rapier: o.rapier,
    world: o.world,
    bus: o.bus,
    gsm: o.gsm,
    config: o.zonesConfig,
    gauge,
    recovery: { cargo: o.cargo, inventory: o.inventory, parts: o.parts },
    partField,
    drone: o.drone,
    overrides: o.overrides,
    clearLooseOres: () => o.kit.ores.clear(),
    setToolEnabled,
    audio: o.audio,
    handoffToBunker: (report) => o.handoffToBunker?.(report.kind),
    onReturnedToBunker: () => o.onReturnedToBunker?.(),
  });
  root.add(returns.root);

  const director = new ExteriorSortieDirector({
    bus: o.bus,
    gsm: o.gsm,
    config: o.zonesConfig,
    gauge,
    zones,
    scanner,
    inventory: o.inventory,
    parts: o.parts,
    partField,
    overrides: o.overrides,
    coolingResist: () => o.effectAt('ThermalCooling'),
    maxGauge: () => o.effectAt('DroneBatteryMax'),
    setToolEnabled,
    respawnRegularNodes: () => o.kit.respawnRegularNodes(),
    audio: o.audio,
  });
  // 타격 1회마다 열 부하 +ActionHeatCostPerStrike
  o.kit.tool.onStrikeExecuted.subscribe(() => director.onStrike());

  zones.announce();
  gauge.announce();

  return {
    root,
    world,
    gauge,
    zones,
    partField,
    scanner,
    returns,
    director,
    update(simDt, realDt, timeSec, dronePosition) {
      world.update(timeSec);
      director.update(simDt, realDt, timeSec, dronePosition);
      returns.update(realDt, timeSec);
    },
  };
}
```

## 수정 — `src/World/Return/SortieReturnController.ts` (360줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { GROUPS_TRIGGER } from '../../Core/Physics/CollisionGroups.ts';
import { GameState } from '../../Core/StateMachine/GameState.ts';
import type { GameStateManager } from '../../Core/StateMachine/GameStateManager.ts';
import type { ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { resolveEmergencyReturn, resolveNormalReturn } from '../../Data/Models/SortieRecovery.ts';
import type { RecoveryContext, RecoveryReport } from '../../Data/Models/SortieRecovery.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import type { DroneGaugeSystem } from '../Gauge/DroneGaugeSystem.ts';
import type { ExosuitPartField } from '../Parts/ExosuitPartField.ts';

type RapierModule = typeof RAPIER;

/** 귀환 연출이 덮어쓰는 FPV 피드 값 (FpvEffectState.overrides와 같은 모양). */
export interface ReturnFeedOverrides {
  staticAmount: number;
  blackout: number;
  wash: number;
  frost: number;
  forcePulse: number;
}

export interface ReturnDroneHandle {
  readonly physicsCollider: RAPIER.Collider | null;
  readonly interpolatedPosition: THREE.Vector3;
  readonly cameraRig: { sequenceOffsetY: number };
}

export interface ReturnAudioSink {
  playDeconSpray(duration: number): void;
  playSignalLoss(duration: number): void;
}

export interface SortieReturnOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly bus: GameEventBus;
  readonly gsm: GameStateManager;
  readonly config: ExteriorZonesConfig;
  readonly gauge: DroneGaugeSystem;
  readonly recovery: RecoveryContext;
  readonly partField: ExosuitPartField;
  readonly drone: ReturnDroneHandle;
  readonly overrides: ReturnFeedOverrides;
  /** 아직 날고 있는(미수거) 원석을 모두 치운다. */
  readonly clearLooseOres: () => void;
  /** 치즐 사용 가능 여부 (출격 중에만). */
  readonly setToolEnabled: (enabled: boolean) => void;
  readonly audio?: () => ReturnAudioSink | null;
  /** Step 5: BUNKER_FPS로 바꾸기 직전 (드론 비활성화 → 회수함 스폰 → 인간 활성화). */
  readonly handoffToBunker?: (report: RecoveryReport) => void;
  /** BUNKER_FPS로 돌아간 뒤 (포인터 잠금 해제 등). */
  readonly onReturnedToBunker?: (report: RecoveryReport) => void;
}

export type ReturnPhase = 'idle' | 'normalDecon' | 'emergencyStatic' | 'emergencyReport';

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * 출격 귀환 컨트롤러.
 *  - 정상 귀환: 게이지 > 0으로 해치(0,0,0) 반경 1.6m Rapier 센서에 들어오면 DRONE_RETURN_NORMAL.
 *    1.5초 제염(드론 하강·좌우 노즐 에어 분사·FPV 재/열기 노이즈 세척) → 원자재·파츠 100% 회수함 이송 → ResetToFull → BUNKER_FPS.
 *  - 긴급 강제 회수: OnGaugeDepleted → DRONE_RETURN_EMERGENCY. 1.2초 신호 두절(경고 맥동 1.0·스캔라인 왜곡·통신 두절음·암전)
 *    → 원자재마다 lost = floor(count × 0.35) 손실, 나머지만 회수함 → 화물 속 파츠는 BuriedInField로 돌아가 원래 좌표에 즉시 재스폰
 *    → 2.5초 다이제틱 복구 리포트 → BUNKER_FPS.
 *  어떤 경우에도 파츠는 영구 손실되지 않는다 (소프트락 방지).
 */
export class SortieReturnController {
  readonly root = new THREE.Group();
  readonly sensor: RAPIER.Collider;

  private readonly o: SortieReturnOptions;
  private readonly sprayMaterial: THREE.ShaderMaterial;
  private readonly padMaterial: THREE.MeshStandardMaterial;
  private phaseName: ReturnPhase = 'idle';
  private phaseTime = 0;
  private armed = false;
  private lastReport: RecoveryReport | null = null;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(options: SortieReturnOptions) {
    this.o = options;
    const R = options.rapier;
    const seq = options.config.returnSequence;
    // 해치 센서: 반경 1.6m 원기둥 (드론 캡슐 높이를 덮도록 1.2m 반높이)
    this.sensor = options.world.createCollider(
      R.ColliderDesc.cylinder(1.2, seq.hatchTriggerRadiusMeters)
        .setTranslation(0, 1.0, 0)
        .setSensor(true)
        .setActiveCollisionTypes(R.ActiveCollisionTypes.DEFAULT | R.ActiveCollisionTypes.KINEMATIC_FIXED)
        .setCollisionGroups(GROUPS_TRIGGER)
        .setSolverGroups(GROUPS_TRIGGER),
    );

    this.root.name = 'BunkerHatchReturnPad';
    const pad = buildLandingPad(seq.hatchTriggerRadiusMeters);
    this.padMaterial = pad.glow;
    this.root.add(pad.group);
    const spray = buildNozzleSpray(seq.hatchTriggerRadiusMeters);
    this.sprayMaterial = spray.material;
    this.root.add(spray.group);

    this.unsubscribers.push(
      options.gauge.onGaugeDepleted.subscribe(() => {
        if (options.gsm.current === GameState.DRONE_SORTIE_FPV) this.beginEmergency();
      }),
      options.bus.subscribe('GameStateChanged', (e) => {
        // 출격 시작: 해치 위에서 출발하므로 한 번 멀어질 때까지 센서를 잠근다
        if (e.current === GameState.DRONE_SORTIE_FPV) this.armed = false;
      }),
    );
  }

  get phase(): ReturnPhase {
    return this.phaseName;
  }

  get isArmed(): boolean {
    return this.armed;
  }

  get report(): RecoveryReport | null {
    return this.lastReport;
  }

  /**
   * 드론 캡슐이 해치 센서 안에 있는가 (Rapier 교차 판정).
   * Rapier의 교차 쌍은 world.step()에서만 갱신되므로, 순간이동 직후 남은 이전 접촉을 막으려고
   * 드론의 현재 위치가 센서 반경(+여유) 안인지도 함께 확인한다.
   */
  droneInsideSensor(): boolean {
    const collider = this.o.drone.physicsCollider;
    if (!collider || !collider.isEnabled()) return false;
    // 충돌체 위치도 스텝 때 동기화되므로 리그의 현재 위치(순간이동 즉시 반영)를 쓴다
    const t = this.o.drone.interpolatedPosition;
    const c = this.sensor.translation();
    const seq = this.o.config.returnSequence;
    const reach = seq.hatchTriggerRadiusMeters + seq.sensorPositionMarginMeters;
    if (Math.hypot(t.x - c.x, t.z - c.z) > reach) return false;
    return this.o.world.intersectionPair(this.sensor, collider);
  }

  /** 매 렌더 프레임 (실제 시간 dt). */
  update(dt: number, timeSec: number): void {
    const { gsm, config } = this.o;
    const seq = config.returnSequence;
    this.padMaterial.emissiveIntensity = 0.8 + 0.6 * (0.5 + 0.5 * Math.sin(timeSec * 3.2));
    this.sprayMaterial.uniforms.uTime.value = timeSec;

    if (this.phaseName === 'idle') {
      if (gsm.current !== GameState.DRONE_SORTIE_FPV) return;
      const p = this.o.drone.interpolatedPosition;
      if (!this.armed) {
        // 무장된 프레임에는 판정하지 않는다 (다음 물리 스텝의 교차 결과부터 사용)
        if (Math.hypot(p.x, p.z) > seq.hatchRearmDistanceMeters) this.armed = true;
        return;
      }
      if (this.armed && this.o.gauge.currentGauge > 0 && this.droneInsideSensor()) this.beginNormal();
      return;
    }

    this.phaseTime += dt;
    const ov = this.o.overrides;
    switch (this.phaseName) {
      case 'normalDecon': {
        const u = Math.min(1, this.phaseTime / seq.normalDeconDurationSec);
        this.o.drone.cameraRig.sequenceOffsetY = -seq.deconDescentMeters * smoothstep(0, 1, u);
        ov.wash = smoothstep(0.12, 0.85, u);
        this.sprayMaterial.uniforms.uActive.value = smoothstep(0.02, 0.12, u) * (1 - smoothstep(0.85, 1, u));
        if (u >= 1) this.finishNormal();
        break;
      }
      case 'emergencyStatic': {
        const u = Math.min(1, this.phaseTime / seq.emergencyStaticDurationSec);
        ov.forcePulse = 1;
        ov.staticAmount = 0.35 + 0.65 * u;
        ov.blackout = smoothstep(0.65, 1, u);
        if (u >= 1) this.resolveEmergency();
        break;
      }
      case 'emergencyReport': {
        const u = Math.min(1, this.phaseTime / seq.recoveryReportDurationSec);
        ov.staticAmount = 0.12 * (1 - u);
        ov.blackout = 0.82;
        ov.forcePulse = 0;
        if (u >= 1) this.finishEmergency();
        break;
      }
    }
  }

  /** 정상 귀환 시작 (센서 진입). */
  beginNormal(): boolean {
    if (!this.o.gsm.requestTransition(GameState.DRONE_RETURN_NORMAL, 'hatch sensor')) return false;
    this.enter('normalDecon');
    this.o.audio?.()?.playDeconSpray(this.o.config.returnSequence.normalDeconDurationSec);
    this.o.bus.publish('SortieReturn', { kind: 'normal', phase: 'started' });
    return true;
  }

  /** 긴급 강제 회수 시작 (게이지 고갈). */
  beginEmergency(): boolean {
    if (!this.o.gsm.requestTransition(GameState.DRONE_RETURN_EMERGENCY, 'gauge depleted')) return false;
    this.enter('emergencyStatic');
    this.o.audio?.()?.playSignalLoss(this.o.config.returnSequence.emergencyStaticDurationSec);
    this.o.bus.publish('SortieReturn', { kind: 'emergency', phase: 'started' });
    return true;
  }

  dispose(): void {
    for (const u of this.unsubscribers.splice(0)) u();
    this.o.world.removeCollider(this.sensor, false);
    this.root.removeFromParent();
  }

  private enter(phase: ReturnPhase): void {
    this.phaseName = phase;
    this.phaseTime = 0;
    this.o.setToolEnabled(false);
  }

  private finishNormal(): void {
    this.o.clearLooseOres();
    const report = resolveNormalReturn(this.o.recovery);
    // 미수거 파츠 원석(화물에 못 실은 것)은 원래 좌표에 다시 묻는다
    this.o.partField.syncWithProgress(this.o.recovery.parts);
    this.o.gauge.resetToFull();
    this.publishResolved(report);
    this.toBunker(report);
  }

  private resolveEmergency(): void {
    this.o.clearLooseOres();
    const report = resolveEmergencyReturn(this.o.recovery, this.o.config.gaugeFormulaParams.emergencyCargoLossRatio);
    // 화물 속 파츠는 BuriedInField로 돌아갔다 → 원래 spawnPosition에 즉시 재스폰
    this.o.partField.syncWithProgress(this.o.recovery.parts);
    this.lastReport = report;
    this.publishResolved(report);
    this.phaseName = 'emergencyReport';
    this.phaseTime = 0;
  }

  private finishEmergency(): void {
    this.toBunker(this.lastReport!);
  }

  private publishResolved(report: RecoveryReport): void {
    this.lastReport = report;
    this.o.bus.publish('SortieReturn', {
      kind: report.kind,
      phase: 'resolved',
      delivered: report.delivered,
      lost: report.lost,
      partsDelivered: report.partsDelivered,
      partsRespawned: report.partsRespawned.map((r) => r.partId),
    });
  }

  private toBunker(report: RecoveryReport): void {
    const ov = this.o.overrides;
    ov.wash = ov.staticAmount = ov.blackout = ov.forcePulse = 0;
    this.o.drone.cameraRig.sequenceOffsetY = 0;
    this.sprayMaterial.uniforms.uActive.value = 0;
    this.phaseName = 'idle';
    this.o.handoffToBunker?.(report);
    this.o.gsm.requestTransition(GameState.BUNKER_FPS, `${report.kind} return complete`);
    this.o.bus.publish('SortieReturn', { kind: report.kind, phase: 'completed' });
    this.o.onReturnedToBunker?.(report);
  }
}

/** 해치 착륙 패드: 슬레이트 원판 + 청록 발광 테 + 안쪽을 가리키는 쉐브론 4개. */
function buildLandingPad(radius: number): { group: THREE.Group; glow: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const cyan = VolcanicPaletteTokens.RestorationCyan.hex.min;
  const slate = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min, roughness: 0.5, metalness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
  const glow = new THREE.MeshStandardMaterial({ color: '#04343A', emissive: cyan, emissiveIntensity: 1, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -4 });
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius * 1.25, 40).rotateX(-Math.PI / 2), slate);
  disc.position.y = 0.012;
  group.add(disc);
  const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.08, radius, 64).rotateX(-Math.PI / 2), glow);
  ring.position.y = 0.016;
  group.add(ring);
  const inner = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.38, 32).rotateX(-Math.PI / 2), glow);
  inner.position.y = 0.016;
  group.add(inner);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.3, 3).rotateX(Math.PI / 2).rotateY(-a - Math.PI / 2), glow);
    chevron.scale.y = 0.06;
    chevron.position.set(Math.cos(a) * radius * 0.7, 0.018, Math.sin(a) * radius * 0.7);
    group.add(chevron);
  }
  // 좌우 제염 노즐 기둥
  const steel = new THREE.MeshStandardMaterial({ color: '#5C6168', roughness: 0.45, metalness: 0.8 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.1, 10), steel);
    post.position.set(side * (radius + 0.25), 0.55, 0);
    group.add(post);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.22, 10).rotateZ((side * Math.PI) / 2), steel);
    head.position.set(side * (radius + 0.12), 0.95, 0);
    group.add(head);
  }
  return { group, glow };
}

/** 좌우 노즐에서 중앙으로 뿜는 하얀 에어 분사 (셰이더 입자, uActive로 켜고 끈다). */
function buildNozzleSpray(radius: number): { group: THREE.Group; material: THREE.ShaderMaterial } {
  const count = 90;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = i % 2 === 0 ? -1 : 1;
    seeds[i * 4 + 1] = Math.sin(i * 12.9898) * 0.5 + 0.5;
    seeds[i * 4 + 2] = (i * 0.618) % 1;
    seeds[i * 4 + 3] = Math.cos(i * 78.233) * 0.5 + 0.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), radius + 2);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uActive: { value: 0 }, uReach: { value: radius + 0.12 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uActive;
      uniform float uReach;
      varying float vAlpha;
      void main() {
        float t = fract(uTime * 2.4 + aSeed.z);
        float side = aSeed.x;
        // 노즐(±uReach, 0.95) → 중앙으로 퍼지며 분사
        vec3 p = vec3(side * uReach * (1.0 - t * 0.95), 0.95 - t * 0.35 + (aSeed.y - 0.5) * t * 0.5, (aSeed.w - 0.5) * t * 0.9);
        vAlpha = uActive * smoothstep(0.0, 0.1, t) * (1.0 - t);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (60.0 + 220.0 * t) / max(0.2, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(0.97, 0.98, 1.0), smoothstep(0.5, 0.05, d) * vAlpha * 0.55);
      }`,
  });
  const group = new THREE.Group();
  group.name = 'DeconNozzleSpray';
  const points = new THREE.Points(geo, material);
  points.renderOrder = 6;
  group.add(points);
  return { group, material };
}
```

## 수정 — `src/World/Terrain/ExteriorLayout.ts` (363줄)

```ts
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import type { ExosuitPartsConfig } from '../../Data/Configs/ExosuitPartsConfig.ts';
import type { ExteriorZoneConfig, ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import type { VolcanicNodesConfig } from '../../Data/Configs/VolcanicNodeConfig.ts';
import { findNodeType } from '../../Data/Configs/VolcanicNodeConfig.ts';
import type { NodePlacement } from '../../Harvest/Nodes/BreakableVolcanicNode.ts';

/**
 * 외부 화산 지형의 순수 배치 정의 (three·Rapier 없음).
 * 물리(하이트필드·콜라이더)와 화면(메시)이 같은 함수·같은 목록을 써서 서로 어긋나지 않는다.
 * 좌표: 벙커 해치 = 원점, 개척 방향 = −Z (수평 전진만, 수직 굴착 없음).
 */

/** 랜드마크 송전탑의 바닥 x (중앙 개척로에서 비켜 선다). */
export const PYLON_OFFSET_X = 14;

/** 지형 격자 간격 (m). 기복 파장(9m)보다 충분히 촘촘하다. */
export const TERRAIN_CELL_METERS = 1;

export interface TerrainGrid {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly cols: number;
  readonly rows: number;
}

export function terrainGrid(config: ExteriorZonesConfig): TerrainGrid {
  const maxHalf = Math.max(...config.zones.map((z) => z.halfWidthMeters));
  const half = Math.ceil(maxHalf + 4);
  const minZ = Math.floor(config.terrain.backWallZ - 3);
  // Step 5: 지형은 격납고 입구 벽(rearBoundaryZ)에서 끝난다 (격납고 바닥 슬래브와 겹치지 않게)
  const maxZ = Math.ceil(config.terrain.rearBoundaryZ);
  return {
    minX: -half,
    maxX: half,
    minZ,
    maxZ,
    cols: Math.round((2 * half) / TERRAIN_CELL_METERS) + 1,
    rows: Math.round((maxZ - minZ) / TERRAIN_CELL_METERS) + 1,
  };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * 지표 미세 기복 높이 (m). 두 겹 사인 → [−1, 1] → ×(maxRelief/2), 해치 주변은 평탄.
 * 최고-최저 차 ≤ maxReliefMeters (0.12) ≤ Step 2 카메라 댐핑 한계 0.14m.
 */
export function evaluateGroundHeight(config: ExteriorZonesConfig, x: number, z: number): number {
  const t = config.terrain;
  const k = (Math.PI * 2) / t.reliefWavelengthMeters;
  const n = Math.sin(x * k * 0.83 + 1.3) * Math.cos(z * k * 0.61 - 0.4) * 0.6 + Math.sin((x * 0.37 + z) * k * 1.71 + 2.1) * 0.4;
  const flat = smoothstep(t.hatchFlatRadiusMeters, t.hatchFlatRadiusMeters + 3, Math.hypot(x, z));
  return n * (t.maxReliefMeters / 2) * flat;
}

/** 격자 꼭짓점 높이 (열 우선: index = row + col × rows, Rapier heightfield 규약). */
export function buildHeightSamples(config: ExteriorZonesConfig, grid: TerrainGrid): Float32Array {
  const out = new Float32Array(grid.rows * grid.cols);
  for (let c = 0; c < grid.cols; c++) {
    const x = grid.minX + c * TERRAIN_CELL_METERS;
    for (let r = 0; r < grid.rows; r++) {
      const z = grid.minZ + r * TERRAIN_CELL_METERS;
      out[r + c * grid.rows] = evaluateGroundHeight(config, x, z);
    }
  }
  return out;
}

// ───────────── 경계 (재 능선·현무암 벽) ─────────────

export interface WallSegment {
  readonly id: string;
  readonly centerX: number;
  readonly centerZ: number;
  readonly halfX: number;
  readonly halfZ: number;
  readonly height: number;
  readonly kind: 'ashRidge' | 'basalt';
  /** 끝 덩어리가 상자 밖으로 삐져나오지 않게 한다 (격납고 외벽과 맞닿는 둔덕). */
  readonly flushEnds?: boolean;
}

/**
 * 구역마다 폭이 달라지는 양옆 경계 + 구역 사이 단차 연결 벽 + 뒤(−165m)·앞(벙커 뒤) 막음벽.
 * 벽은 구역 폭 바로 바깥에 세운다 (|x| > halfWidth).
 */
export function buildBoundaryWalls(config: ExteriorZonesConfig): WallSegment[] {
  const t = config.terrain;
  const thick = 1.5;
  const walls: WallSegment[] = [];
  const zones = config.zones;
  zones.forEach((zone, i) => {
    // 첫 구역 양옆 능선은 격납고 입구 벽 선(rearBoundaryZ)에서 정확히 끝난다 (상자 끝 = z0 + thick)
    const z0 = i === 0 ? t.rearBoundaryZ - thick : -zone.zRangeMeters[0];
    const z1 = i === zones.length - 1 ? t.backWallZ : -zone.zRangeMeters[1];
    const cz = (z0 + z1) / 2;
    const hz = Math.abs(z0 - z1) / 2;
    const kind = i === zones.length - 1 ? 'basalt' : 'ashRidge';
    for (const side of [-1, 1]) {
      walls.push({ id: `${zone.zoneId}_${side < 0 ? 'W' : 'E'}`, centerX: side * (zone.halfWidthMeters + thick), centerZ: cz, halfX: thick, halfZ: hz + thick, height: t.ridgeHeightMeters, kind, flushEnds: i === 0 });
    }
    // 다음 구역이 더 넓으면 그 경계에서 옆으로 이어 막는다
    const next = zones[i + 1];
    if (next && next.halfWidthMeters > zone.halfWidthMeters) {
      const span = next.halfWidthMeters - zone.halfWidthMeters;
      for (const side of [-1, 1]) {
        walls.push({
          id: `${zone.zoneId}_to_${next.zoneId}_${side < 0 ? 'W' : 'E'}`,
          centerX: side * (zone.halfWidthMeters + span / 2 + thick),
          centerZ: z1 - thick,
          halfX: span / 2 + thick,
          halfZ: thick,
          height: t.ridgeHeightMeters,
          kind: 'ashRidge',
        });
      }
    }
  });
  const widest = Math.max(...zones.map((z) => z.halfWidthMeters));
  const firstHalf = zones[0].halfWidthMeters;
  walls.push({ id: 'BackWall', centerX: 0, centerZ: t.backWallZ - thick, halfX: widest + 2 * thick, halfZ: thick, height: t.ridgeHeightMeters * 1.6, kind: 'basalt' });
  // Step 5: 가운데는 격납고 입구 벽이 막으므로, 뒤 경계 둔덕은 격납고 외곽 양옆만 채운다
  const inner = t.bunkerFootprintHalfWidthMeters;
  const outer = firstHalf + 2 * thick;
  for (const side of [-1, 1]) {
    walls.push({
      id: `RearWall_${side < 0 ? 'W' : 'E'}`,
      centerX: side * (inner + outer) / 2,
      centerZ: t.rearBoundaryZ + thick,
      halfX: (outer - inner) / 2,
      halfZ: thick,
      height: t.ridgeHeightMeters,
      kind: 'ashRidge',
      flushEnds: true,
    });
  }
  return walls;
}

// ───────────── 1-B 매몰 도로·변전 울타리·쓰러진 가로등 ─────────────

/** 바닥에 놓인 상자 장애물 (y = 밑면). 콜라이더와 메시가 같은 값을 쓴다. */
export interface PropBox {
  readonly id: string;
  readonly kind: 'fencePanel' | 'fencePost' | 'lampPole' | 'lampHead' | 'roadSlab';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly halfX: number;
  readonly halfY: number;
  readonly halfZ: number;
  readonly yawRad: number;
  /** 기울기 (X축 회전, rad). 반쯤 넘어진 울타리. */
  readonly tiltRad: number;
  /** 물리 콜라이더 여부 (도로 노면 조각은 장식). */
  readonly solid: boolean;
}

/** 2차선 도로 조각 (재 둔덕 사이로 드러난 부분만). 노란 중앙선 조각 포함. */
export interface RoadSegment {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly width: number;
  readonly yawRad: number;
  /** 중앙선 조각 시작·끝 비율 [0..1] 목록. */
  readonly lineDashes: ReadonlyArray<readonly [number, number]>;
}

/** 1-C 용암 균열 띠. */
export interface LavaStrip {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly length: number;
  readonly width: number;
  readonly yawRad: number;
  readonly phase: number;
}

/** 1-A 이미 드러난 구 문명 바닥 조각 (#2B2F36). */
export interface FloorReveal {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface ExteriorLayout {
  readonly grid: TerrainGrid;
  readonly walls: readonly WallSegment[];
  readonly roads: readonly RoadSegment[];
  readonly props: readonly PropBox[];
  readonly lavaStrips: readonly LavaStrip[];
  readonly floorReveals: readonly FloorReveal[];
  readonly nodes: readonly NodePlacement[];
}

interface Blocker {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

function zoneBounds(zone: ExteriorZoneConfig): { zNear: number; zFar: number } {
  return { zNear: -zone.zRangeMeters[0], zFar: -zone.zRangeMeters[1] };
}

/** 1-B 도로·울타리·가로등 배치 (구역 설정에서 위치를 계산). */
function buildRoadAndSubstation(zone: ExteriorZoneConfig, rng: RandomSource): { roads: RoadSegment[]; props: PropBox[] } {
  const { zNear, zFar } = zoneBounds(zone);
  const roads: RoadSegment[] = [];
  const props: PropBox[] = [];
  // 도로: 구역 중간을 비스듬히 가로지르고, 재 둔덕에 끊겨 3토막만 드러난다
  const roadZ = zNear + (zFar - zNear) * 0.42;
  const roadYaw = 0.22;
  const span = zone.halfWidthMeters * 2;
  const pieces = 3;
  for (let i = 0; i < pieces; i++) {
    const u = (i + 0.5) / pieces - 0.5;
    const len = (span / pieces) * (0.62 + rng() * 0.2);
    const along = u * span;
    roads.push({
      id: `Road_${i}`,
      x: Math.cos(roadYaw) * along,
      z: roadZ - Math.sin(roadYaw) * along,
      length: len,
      width: 7.2,
      yawRad: roadYaw,
      lineDashes: [[0.05, 0.22], [0.36, 0.5], [0.66, 0.78]].filter(() => rng() > 0.2) as Array<[number, number]>,
    });
  }
  // 기울어진 변전 울타리: 도로 너머 동쪽 (x > 0), 기둥 + 철망 패널
  const fenceZ0 = zNear + (zFar - zNear) * 0.62;
  const fenceX = zone.halfWidthMeters * 0.38;
  const fenceCount = 7;
  for (let i = 0; i < fenceCount; i++) {
    const z = fenceZ0 - i * 2.6;
    const tilt = 0.18 + rng() * 0.28;
    props.push({ id: `FencePost_${i}`, kind: 'fencePost', x: fenceX, y: 0, z, halfX: 0.06, halfY: 1.1, halfZ: 0.06, yawRad: 0, tiltRad: tilt, solid: true });
    if (i < fenceCount - 1 && rng() > 0.15) {
      props.push({ id: `FencePanel_${i}`, kind: 'fencePanel', x: fenceX, y: 0, z: z - 1.3, halfX: 0.03, halfY: 0.95, halfZ: 1.25, yawRad: 0, tiltRad: tilt, solid: true });
    }
  }
  // 쓰러진 가로등: 도로 옆에 눕혀져 반쯤 묻힘
  const lamps = [
    { x: -zone.halfWidthMeters * 0.55, z: roadZ + 4.2, yaw: 1.2 },
    { x: zone.halfWidthMeters * 0.7, z: roadZ - 7.5, yaw: -0.5 },
    { x: -zone.halfWidthMeters * 0.25, z: roadZ - 12, yaw: 2.4 },
  ];
  lamps.forEach((l, i) => {
    props.push({ id: `LampPole_${i}`, kind: 'lampPole', x: l.x, y: 0, z: l.z, halfX: 0.09, halfY: 0.09, halfZ: 3.4, yawRad: l.yaw, tiltRad: 0, solid: true });
    const hx = l.x + Math.sin(l.yaw) * 3.4;
    const hz = l.z + Math.cos(l.yaw) * 3.4;
    props.push({ id: `LampHead_${i}`, kind: 'lampHead', x: hx, y: 0, z: hz, halfX: 0.22, halfY: 0.12, halfZ: 0.45, yawRad: l.yaw, tiltRad: 0, solid: true });
  });
  return { roads, props };
}

function buildLavaStrips(zone: ExteriorZoneConfig, laneHalf: number, rng: RandomSource): LavaStrip[] {
  const { zNear, zFar } = zoneBounds(zone);
  const strips: LavaStrip[] = [];
  const count = 9;
  for (let i = 0; i < count; i++) {
    const z = zNear + ((i + 0.5) / count) * (zFar - zNear) + (rng() - 0.5) * 3;
    const side = i % 2 === 0 ? -1 : 1;
    const len = 6 + rng() * 9;
    // 중앙 개척로는 가로지르지 않게 한쪽에만
    const x = side * (laneHalf + 1.5 + len * 0.5 * 0.8 + rng() * (zone.halfWidthMeters - laneHalf - len * 0.5 - 4));
    strips.push({ id: `Lava_${i}`, x, z, length: len, width: 0.35 + rng() * 0.45, yawRad: (rng() - 0.5) * 1.2 + Math.PI / 2, phase: rng() * 10 });
  }
  return strips;
}

/**
 * 구역별 노드 분포 → 배치 (시드 고정). 거절 표본 추출:
 * 중앙 개척로·해치 평탄부·파츠 주변·도로 소품·다른 노드와 겹치지 않게.
 */
function scatterNodes(
  config: ExteriorZonesConfig,
  nodes: VolcanicNodesConfig,
  blockers: Blocker[],
  rng: RandomSource,
): NodePlacement[] {
  const t = config.terrain;
  const out: NodePlacement[] = [];
  const placed: Blocker[] = [];
  for (const zone of config.zones) {
    const { zNear, zFar } = zoneBounds(zone);
    for (const [typeId, count] of Object.entries(zone.nodeDistribution)) {
      const type = findNodeType(nodes, typeId);
      for (let n = 0; n < count; n++) {
        let ok = false;
        for (let attempt = 0; attempt < 400 && !ok; attempt++) {
          const x = (rng() * 2 - 1) * (zone.halfWidthMeters - t.zoneEdgeMarginMeters - type.radiusMeters);
          const z = zNear - t.zoneEdgeMarginMeters * 0.5 - rng() * (zNear - zFar - t.zoneEdgeMarginMeters);
          if (Math.abs(x) < t.clearLaneHalfWidthMeters + type.radiusMeters) continue;
          if (Math.hypot(x, z) < t.hatchFlatRadiusMeters + 2 + type.radiusMeters) continue;
          if (blockers.some((b) => Math.hypot(b.x - x, b.z - z) < b.r + type.radiusMeters)) continue;
          if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + type.radiusMeters + t.nodeMinSpacingMeters * 0.5)) continue;
          const id = `${zone.zoneId}_${typeId}_${n}`;
          out.push({ nodeId: id, nodeTypeId: typeId, x, z, y: evaluateGroundHeight(config, x, z) - 0.03, yawRad: rng() * Math.PI * 2 });
          placed.push({ x, z, r: type.radiusMeters + t.nodeMinSpacingMeters * 0.5 });
          ok = true;
        }
        if (!ok) throw new Error(`노드 배치 실패: ${zone.zoneId} ${typeId} #${n} (구역이 너무 좁거나 개수가 많습니다)`);
      }
    }
  }
  return out;
}

/** 외부 화산 전체 배치. 같은 시드면 언제나 같은 결과 (물리·화면·검증이 공유). */
export function buildExteriorLayout(
  config: ExteriorZonesConfig,
  parts: ExosuitPartsConfig,
  nodes: VolcanicNodesConfig,
  seed = 4242,
): ExteriorLayout {
  const rng = createSeededRandom(seed);
  const grid = terrainGrid(config);
  const walls = buildBoundaryWalls(config);
  const roads: RoadSegment[] = [];
  const props: PropBox[] = [];
  const lavaStrips: LavaStrip[] = [];
  const floorReveals: FloorReveal[] = [];
  const blockers: Blocker[] = [];
  const laneHalf = config.terrain.clearLaneHalfWidthMeters;

  config.zones.forEach((zone, i) => {
    // 구역 순서로 성격이 정해진다: 1번째 외곽(문명 바닥 조각), 2번째 매몰 도로·변전, 3번째 이후 용암 균열
    if (i === 0) {
      const { zNear, zFar } = zoneBounds(zone);
      for (let k = 0; k < 6; k++) {
        const side = k % 2 === 0 ? -1 : 1;
        floorReveals.push({ x: side * (laneHalf + 2 + rng() * (zone.halfWidthMeters - laneHalf - 6)), z: zNear - 8 - rng() * (zNear - zFar - 12), radius: 0.8 + rng() * 0.9 });
      }
    } else if (i === 1) {
      const built = buildRoadAndSubstation(zone, rng);
      roads.push(...built.roads);
      props.push(...built.props);
      for (const p of built.props) blockers.push({ x: p.x, z: p.z, r: Math.max(p.halfX, p.halfZ) + 1.2 });
    } else {
      const strips = buildLavaStrips(zone, laneHalf, rng);
      lavaStrips.push(...strips);
      for (const s of strips) blockers.push({ x: s.x, z: s.z, r: s.length * 0.5 + 0.8 });
    }
  });
  for (const part of parts.parts) {
    blockers.push({ x: part.spawnPosition[0], z: part.spawnPosition[2], r: config.terrain.partClearRadiusMeters });
  }
  // 랜드마크 송전탑 발치
  blockers.push({ x: PYLON_OFFSET_X, z: config.landmarks.pylonZ, r: 6 });
  const placements = scatterNodes(config, nodes, blockers, rng);
  return { grid, walls, roads, props, lavaStrips, floorReveals, nodes: placements };
}
```

## 수정 — `src/World/Terrain/ExteriorVolcanicWorldBuilder.ts` (533줄)

```ts
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { createSeededRandom } from '../../Core/Formulas/SeededRandom.ts';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';
import { GROUPS_WORLD } from '../../Core/Physics/CollisionGroups.ts';
import type { ExteriorZonesConfig } from '../../Data/Configs/ExteriorZonesConfig.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { buildHeightSamples, evaluateGroundHeight, PYLON_OFFSET_X, TERRAIN_CELL_METERS } from './ExteriorLayout.ts';
import type { ExteriorLayout, PropBox, WallSegment } from './ExteriorLayout.ts';

type RapierModule = typeof RAPIER;

/** 외부 화산 월드 결과: 장면 루트, 정적 콜라이더, 매 프레임 갱신(점멸·용암 맥동·연기). */
export interface ExteriorWorld {
  readonly root: THREE.Group;
  readonly colliders: readonly RAPIER.Collider[];
  /** 안테나 유도등 (점멸 검증용). */
  readonly beacons: readonly THREE.Sprite[];
  /** 지금 유도등이 켜져 있는가 (1.2Hz 점멸). */
  beaconOn(timeSec: number): boolean;
  groundHeightAt(x: number, z: number): number;
  update(timeSec: number): void;
  dispose(world: RAPIER.World): void;
}

export interface ExteriorWorldOptions {
  readonly rapier: RapierModule;
  readonly world: RAPIER.World;
  readonly config: ExteriorZonesConfig;
  readonly layout: ExteriorLayout;
  /** false면 물리만 만든다 (Node 검증기). */
  readonly visuals?: boolean;
  readonly seed?: number;
}

/** 지형 색 범위 #B8B5AE ~ #CFCBC2 (명세값). */
const ASH_DARK = new THREE.Color('#B8B5AE');
const ASH_LIGHT = new THREE.Color('#CFCBC2');
const ASPHALT_HEX = VolcanicPaletteTokens.ExposedCivilizationFloor.hex.min; // #2B2F36
const LINE_YELLOW_HEX = '#EAB308';
const LAVA_HEX = VolcanicPaletteTokens.HeatDangerOrange.hex.min; // #FF4D1A

/**
 * 외부 화산 3개 서브존 화이트박스 빌더.
 * 원점 = 벙커 해치. −Z로 160m 수평 전진 개척 지형 (수직 굴착·터널 없음).
 * 물리: Rapier 고정 하이트필드 지면 + 경계 벽 + 도로 소품 (모두 GROUPS_WORLD).
 * 화면: 절차적 PBR 메시, 랜드마크 (벙커 안테나 18m·송전탑 22m·칼데라 연기).
 */
export function buildExteriorVolcanicWorld(options: ExteriorWorldOptions): ExteriorWorld {
  const { rapier: R, world, config, layout } = options;
  const visuals = options.visuals ?? true;
  const rng = createSeededRandom(options.seed ?? 9001);
  const root = new THREE.Group();
  root.name = 'ExteriorVolcanicWorld';
  const colliders: RAPIER.Collider[] = [];
  const timed: Array<(t: number) => void> = [];
  const beacons: THREE.Sprite[] = [];
  const fixed = (desc: RAPIER.ColliderDesc): RAPIER.Collider => {
    const c = world.createCollider(desc.setCollisionGroups(GROUPS_WORLD).setSolverGroups(GROUPS_WORLD));
    colliders.push(c);
    return c;
  };

  // ───────── 지면: 화면 메시와 같은 격자의 삼각 메시 (내부 모서리 보정으로 KCC가 이음새에 걸리지 않게) ─────────
  // (하이트필드는 격자선 정확히 위의 수직 광선을 놓치는 경우가 있어 지면 높이 질의용으로 삼각 메시를 쓴다)
  const g = layout.grid;
  const heights = buildHeightSamples(config, g);
  const { vertices, indices } = buildTerrainTriangles(g, heights);
  fixed(R.ColliderDesc.trimesh(vertices, indices, R.TriMeshFlags.FIX_INTERNAL_EDGES));

  // ───────── 경계 벽 ─────────
  for (const w of layout.walls) {
    fixed(R.ColliderDesc.cuboid(w.halfX, w.height / 2, w.halfZ).setTranslation(w.centerX, w.height / 2 - 0.2, w.centerZ));
  }

  // ───────── 1-B 소품 ─────────
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const p of layout.props) {
    if (!p.solid) continue;
    const pose = propPose(config, p);
    q.setFromEuler(e.set(pose.tilt, p.yawRad, 0, 'YXZ'));
    fixed(R.ColliderDesc.cuboid(p.halfX, p.halfY, p.halfZ).setTranslation(pose.x, pose.y, pose.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }));
  }

  // ───────── 랜드마크 물리 (안테나 밑동·송전탑 다리) ─────────
  const lm = config.landmarks;
  // Step 5: 안테나 탑은 격납고 지붕 위에 선다 (밑동 충돌체도 지붕 위)
  fixed(R.ColliderDesc.cuboid(1.1, 2, 1.1).setTranslation(0, lm.bunkerAntennaBaseY + 2, lm.bunkerAntennaZ));
  fixed(R.ColliderDesc.cuboid(2.2, 3, 2.2).setTranslation(PYLON_OFFSET_X, 3, lm.pylonZ));

  if (visuals) {
    root.add(buildGroundMesh(config, layout, heights));
    root.add(buildWalls(layout.walls, rng));
    root.add(buildRoads(config, layout));
    root.add(buildProps(config, layout.props));
    root.add(buildFloorReveals(config, layout));
    root.add(buildLavaStrips(config, layout, timed));
    root.add(buildBunkerAntenna(config, beacons));
    root.add(buildTransmissionPylon(config));
    root.add(buildCaldera(config, timed));
  }

  const blinkHz = lm.beaconBlinkHz;
  const beaconOn = (t: number): boolean => Math.sin(t * Math.PI * 2 * blinkHz) >= 0;
  return {
    root,
    colliders,
    beacons,
    beaconOn,
    groundHeightAt: (x, z) => evaluateGroundHeight(config, x, z),
    update(timeSec: number): void {
      const on = beaconOn(timeSec);
      for (const b of beacons) b.material.opacity = on ? 1 : 0.08;
      for (const f of timed) f(timeSec);
    },
    dispose(w: RAPIER.World): void {
      for (const c of colliders) w.removeCollider(c, false);
      root.removeFromParent();
      root.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Sprite) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
    },
  };
}

/** 격자 → 삼각형 (위에서 볼 때 반시계: 법선 +Y). 꼭짓점 순서 = 열 우선 (index = row + col × rows). */
export function buildTerrainTriangles(g: ExteriorLayout['grid'], heights: Float32Array): { vertices: Float32Array; indices: Uint32Array } {
  const vertices = new Float32Array(g.rows * g.cols * 3);
  for (let c = 0; c < g.cols; c++) {
    for (let r = 0; r < g.rows; r++) {
      const i = r + c * g.rows;
      vertices[i * 3] = g.minX + c * TERRAIN_CELL_METERS;
      vertices[i * 3 + 1] = heights[i];
      vertices[i * 3 + 2] = g.minZ + r * TERRAIN_CELL_METERS;
    }
  }
  const indices = new Uint32Array((g.rows - 1) * (g.cols - 1) * 6);
  let k = 0;
  for (let c = 0; c < g.cols - 1; c++) {
    for (let r = 0; r < g.rows - 1; r++) {
      const a = r + c * g.rows;
      const b = r + (c + 1) * g.rows;
      const cc = r + 1 + c * g.rows;
      const d = r + 1 + (c + 1) * g.rows;
      indices.set([a, cc, b, b, cc, d], k);
      k += 6;
    }
  }
  return { vertices, indices };
}

/** 기울어진 소품의 실제 중심 (밑면이 지면에 붙은 채 tilt만큼 넘어짐). */
function propPose(config: ExteriorZonesConfig, p: PropBox): { x: number; y: number; z: number; tilt: number } {
  const ground = evaluateGroundHeight(config, p.x, p.z);
  const lying = p.kind === 'lampPole' || p.kind === 'lampHead';
  // 넘어진 가로등은 절반쯤 재에 묻힌다
  const y = ground + (lying ? p.halfY * 0.3 : Math.cos(p.tiltRad) * p.halfY - 0.15);
  // 기울면 윗부분이 +Z 쪽(벙커 쪽)으로 쏠린다 → 중심도 그만큼 이동
  const shift = lying ? 0 : Math.sin(p.tiltRad) * p.halfY;
  return { x: p.x + Math.sin(p.yawRad) * shift, y, z: p.z + Math.cos(p.yawRad) * shift, tilt: lying ? 0 : -p.tiltRad };
}

// ───────────── 화면 ─────────────

function buildGroundMesh(config: ExteriorZonesConfig, layout: ExteriorLayout, heights: Float32Array): THREE.Mesh {
  const g = layout.grid;
  // 화면 지형은 물리 격자를 그대로 + 두 배 촘촘한 미세 색 결만 다르게
  const geo = new THREE.PlaneGeometry((g.cols - 1) * TERRAIN_CELL_METERS, (g.rows - 1) * TERRAIN_CELL_METERS, g.cols - 1, g.rows - 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate((g.minX + g.maxX) / 2, 0, (g.minZ + g.maxZ) / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const col = Math.round((x - g.minX) / TERRAIN_CELL_METERS);
    const row = Math.round((z - g.minZ) / TERRAIN_CELL_METERS);
    pos.setY(i, heights[row + col * g.rows]);
    const n = 0.5 + 0.5 * Math.sin(x * 0.53 + Math.cos(z * 0.31) * 2.1) * Math.cos(z * 0.47 - x * 0.12);
    c.copy(ASH_DARK).lerp(ASH_LIGHT, n);
    // 깊은 열기 구역일수록 재가 그을린다 (명세 색 범위 안: 어두운 끝으로 치우침)
    const depth = Math.max(0, -z - config.zones[config.zones.length - 1].zRangeMeters[0]) / 60;
    c.lerp(ASH_DARK, Math.min(1, depth) * 0.8);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'AshGround';
  mesh.receiveShadow = true;
  return mesh;
}

function buildWalls(walls: readonly WallSegment[], rng: RandomSource): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BoundaryWalls';
  const ash = new THREE.MeshStandardMaterial({ color: '#A9A49B', roughness: 1, flatShading: true });
  const basalt = new THREE.MeshStandardMaterial({ color: '#2E2C2B', roughness: 0.85, metalness: 0.05, flatShading: true });
  for (const w of walls) {
    // 상자 벽 대신 울퉁불퉁한 덩어리 여러 개로 능선을 쌓는다 (콜라이더는 상자 그대로)
    const lengthAxis = w.halfZ >= w.halfX ? 'z' : 'x';
    const span = (lengthAxis === 'z' ? w.halfZ : w.halfX) * 2;
    const lumps = Math.max(2, Math.ceil(span / (w.flushEnds ? 2.0 : 3.2)));
    for (let i = 0; i < lumps; i++) {
      const u = (i + 0.5) / lumps - 0.5;
      const geo = new THREE.IcosahedronGeometry(1, 1);
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) * (0.85 + rng() * 0.3), p.getY(k) * (0.8 + rng() * 0.4), p.getZ(k) * (0.85 + rng() * 0.3));
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, w.kind === 'basalt' ? basalt : ash);
      const along = u * span;
      // 덩어리 정점은 최대 1.15배까지 부풀므로, 끝을 맞춰야 하는 벽은 덩어리 반폭을 간격/2.3 이하로 줄인다
      const alongScale = w.flushEnds ? Math.min(2.2, span / lumps / 2.3) : 2.2;
      const sx = lengthAxis === 'z' ? w.halfX * 1.5 : alongScale;
      const sz = lengthAxis === 'z' ? alongScale : w.halfZ * 1.5;
      mesh.scale.set(sx, w.height * (0.75 + rng() * 0.35), sz);
      mesh.position.set(w.centerX + (lengthAxis === 'x' ? along : 0), w.height * 0.1, w.centerZ + (lengthAxis === 'z' ? along : 0));
      // 끝을 맞춰야 하는 벽은 덩어리를 축에 맞춰 둔다 (임의 회전이면 길쭉한 덩어리가 격납고 벽 안으로 파고든다)
      const spin = rng();
      mesh.rotation.y = w.flushEnds ? (spin < 0.5 ? 0 : Math.PI) : spin * Math.PI;
      group.add(mesh);
    }
  }
  return group;
}

function buildRoads(config: ExteriorZonesConfig, layout: ExteriorLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'BuriedRoad';
  const asphalt = new THREE.MeshStandardMaterial({ color: ASPHALT_HEX, roughness: 0.78, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2 });
  const line = new THREE.MeshStandardMaterial({ color: LINE_YELLOW_HEX, roughness: 0.6, emissive: LINE_YELLOW_HEX, emissiveIntensity: 0.05, polygonOffset: true, polygonOffsetFactor: -4 });
  const ash = new THREE.MeshStandardMaterial({ color: '#C3BFB6', roughness: 1 });
  for (const r of layout.roads) {
    const y = evaluateGroundHeight(config, r.x, r.z) + 0.07;
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(r.length, r.width).rotateX(-Math.PI / 2), asphalt);
    slab.position.set(r.x, y, r.z);
    slab.rotation.y = r.yawRad;
    group.add(slab);
    for (const [a, b] of r.lineDashes) {
      const len = (b - a) * r.length;
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.16).rotateX(-Math.PI / 2), line);
      const mid = ((a + b) / 2 - 0.5) * r.length;
      dash.position.set(r.x + Math.cos(r.yawRad) * mid, y + 0.004, r.z - Math.sin(r.yawRad) * mid);
      dash.rotation.y = r.yawRad;
      group.add(dash);
    }
    // 노면 양 끝을 덮은 재 둔덕 (반쯤 매몰)
    for (const end of [-0.5, 0.5]) {
      const drift = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), ash);
      drift.scale.set(1.8, 0.22, r.width * 0.62);
      drift.position.set(r.x + Math.cos(r.yawRad) * end * r.length, y - 0.08, r.z - Math.sin(r.yawRad) * end * r.length);
      drift.rotation.y = r.yawRad;
      group.add(drift);
    }
  }
  return group;
}

function buildProps(config: ExteriorZonesConfig, props: readonly PropBox[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'SubstationProps';
  const post = new THREE.MeshStandardMaterial({ color: '#6C7077', roughness: 0.55, metalness: 0.7 });
  const mesh = new THREE.MeshStandardMaterial({ color: '#80858C', roughness: 0.6, metalness: 0.6, transparent: true, opacity: 0.55, side: THREE.DoubleSide, wireframe: false });
  const pole = new THREE.MeshStandardMaterial({ color: '#5B5F66', roughness: 0.5, metalness: 0.75 });
  const head = new THREE.MeshStandardMaterial({ color: '#3E4248', roughness: 0.4, metalness: 0.6, emissive: '#2A2210', emissiveIntensity: 0.2 });
  for (const p of props) {
    const pose = propPose(config, p);
    let m: THREE.Mesh;
    switch (p.kind) {
      case 'fencePanel':
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2, 1, 6, 10), mesh);
        break;
      case 'fencePost':
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2), post);
        break;
      case 'lampPole':
        m = new THREE.Mesh(new THREE.CylinderGeometry(p.halfX, p.halfX * 1.3, p.halfZ * 2, 10).rotateX(Math.PI / 2), pole);
        break;
      case 'lampHead':
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2), head);
        break;
      default:
        m = new THREE.Mesh(new THREE.BoxGeometry(p.halfX * 2, p.halfY * 2, p.halfZ * 2), post);
    }
    m.position.set(pose.x, pose.y, pose.z);
    m.rotation.set(pose.tilt, p.yawRad, 0, 'YXZ');
    m.name = p.id;
    group.add(m);
  }
  return group;
}

function buildFloorReveals(config: ExteriorZonesConfig, layout: ExteriorLayout): THREE.Group {
  const group = new THREE.Group();
  group.name = 'CivilizationFloorReveals';
  const slate = new THREE.MeshStandardMaterial({ color: ASPHALT_HEX, roughness: 0.55, metalness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
  const stripe = new THREE.MeshStandardMaterial({ color: VolcanicPaletteTokens.SafetyStripeYellow.hex.min, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4 });
  for (const f of layout.floorReveals) {
    const y = evaluateGroundHeight(config, f.x, f.z) + 0.065;
    const plate = new THREE.Mesh(new THREE.CircleGeometry(f.radius, 7).rotateX(-Math.PI / 2), slate);
    plate.position.set(f.x, y, f.z);
    group.add(plate);
    const band = new THREE.Mesh(new THREE.PlaneGeometry(f.radius * 1.5, f.radius * 0.14).rotateX(-Math.PI / 2), stripe);
    band.position.set(f.x, y + 0.003, f.z);
    band.rotation.y = f.x * 0.7;
    group.add(band);
  }
  return group;
}

/** 1-C 용암 균열 띠: #FF4D1A 자체 발광, 느리게 맥동 (톤 매핑 제외로 팔레트 값 유지). */
function buildLavaStrips(config: ExteriorZonesConfig, layout: ExteriorLayout, timed: Array<(t: number) => void>): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LavaCracks';
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(LAVA_HEX) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        // 균열 폭이 길이 방향으로 들쭉날쭉, 가운데가 가장 밝다
        float w = 0.35 + 0.25 * sin(vUv.x * 31.0) * sin(vUv.x * 7.0 + 1.3);
        float d = abs(vUv.y - 0.5) / max(w, 0.05);
        float core = smoothstep(1.0, 0.0, d);
        float flow = 0.75 + 0.25 * sin(vUv.x * 18.0 - uTime * 1.7);
        float taper = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
        vec3 col = mix(uColor * 0.55, mix(uColor, vec3(1.0, 0.85, 0.5), core * core * 0.5), core);
        gl_FragColor = vec4(col * (1.2 + 0.5 * flow), core * taper);
      }`,
  });
  material.toneMapped = false;
  const crust = new THREE.MeshStandardMaterial({ color: '#3A3330', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 });
  for (const s of layout.lavaStrips) {
    const y = evaluateGroundHeight(config, s.x, s.z) + 0.07;
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(s.length * 1.04, s.width * 2.6).rotateX(-Math.PI / 2), crust);
    edge.position.set(s.x, y - 0.004, s.z);
    edge.rotation.y = s.yawRad;
    group.add(edge);
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(s.length, s.width * 1.6, 24, 1).rotateX(-Math.PI / 2), material);
    strip.position.set(s.x, y, s.z);
    strip.rotation.y = s.yawRad;
    strip.renderOrder = 1;
    group.add(strip);
    const glow = new THREE.PointLight(LAVA_HEX, 2.2, 7, 2);
    glow.position.set(s.x, y + 0.6, s.z);
    group.add(glow);
  }
  timed.push((t) => {
    material.uniforms.uTime.value = t;
  });
  return group;
}

/** 18m 벙커 안테나 탑 (격자 철탑) + 꼭대기·중간 #FF4D1A 유도등 (화면 고정 크기, 안개 무시). */
function buildBunkerAntenna(config: ExteriorZonesConfig, beacons: THREE.Sprite[]): THREE.Group {
  const lm = config.landmarks;
  const h = lm.bunkerAntennaHeightMeters;
  const group = new THREE.Group();
  group.name = 'BunkerAntennaTower';
  group.position.set(0, lm.bunkerAntennaBaseY, lm.bunkerAntennaZ);
  const steelMat = new THREE.MeshStandardMaterial({ color: '#5C6168', roughness: 0.5, metalness: 0.75 });
  group.add(buildLatticeMast(h, 1.1, 0.25, steelMat));
  const sprite = beaconTexture();
  for (const [y, size] of [[h + 0.3, 0.05], [h * 0.55, 0.038]] as const) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: LAVA_HEX, toneMapped: false }));
    lamp.position.y = y;
    group.add(lamp);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: sprite, color: LAVA_HEX, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
    s.scale.set(size, size, 1);
    s.position.y = y;
    s.name = `AntennaBeacon_${y > h ? 'Top' : 'Mid'}`;
    s.renderOrder = 10;
    group.add(s);
    beacons.push(s);
  }
  return group;
}

/** 22m 송전탑: 반쯤 묻혀 기울어진 격자 철탑 + 늘어진 전선 팔. */
function buildTransmissionPylon(config: ExteriorZonesConfig): THREE.Group {
  const lm = config.landmarks;
  const group = new THREE.Group();
  group.name = 'TransmissionPylon';
  const steelMat = new THREE.MeshStandardMaterial({ color: '#6A6F76', roughness: 0.55, metalness: 0.7 });
  const mast = buildLatticeMast(lm.pylonHeightMeters, 3.2, 0.5, steelMat);
  // 가로 팔 2단
  for (const [y, w] of [[0.72, 9], [0.86, 6.5]] as const) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, 0.3), steelMat);
    arm.position.y = lm.pylonHeightMeters * y;
    mast.add(arm);
    for (const side of [-1, 1]) {
      const insulator = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 8), new THREE.MeshStandardMaterial({ color: '#B9C2C8', roughness: 0.3 }));
      insulator.position.set(side * w * 0.45, lm.pylonHeightMeters * y - 0.6, 0);
      mast.add(insulator);
    }
  }
  mast.position.y = -lm.pylonHeightMeters * 0.12; // 밑동 12% 매몰
  mast.rotation.z = 0.16;
  mast.rotation.x = -0.05;
  group.add(mast);
  group.position.set(PYLON_OFFSET_X, 0, lm.pylonZ);
  const drift = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#BDB9B0', roughness: 1 }));
  drift.scale.set(5, 1.2, 5);
  group.add(drift);
  return group;
}

/** 원거리 칼데라 실루엣 (−240m) + 거대한 연기 기둥. 물리 없음. */
function buildCaldera(config: ExteriorZonesConfig, timed: Array<(t: number) => void>): THREE.Group {
  const lm = config.landmarks;
  const group = new THREE.Group();
  group.name = 'CalderaSilhouette';
  group.position.set(0, 0, lm.calderaZ);
  const rock = new THREE.MeshStandardMaterial({ color: '#3B3634', roughness: 1, flatShading: true });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(38, 120, 70, 28, 3, true), rock);
  const p = cone.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 1 + 0.08 * Math.sin(a * 7) + 0.05 * Math.sin(a * 13 + 1);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * (p.getY(i) > 0 ? 1 + 0.12 * Math.sin(a * 5) : 1), p.getZ(i) * k);
  }
  cone.geometry.computeVertexNormals();
  cone.position.y = 30;
  group.add(cone);
  // 분화구 안쪽 붉은 빛
  const vent = new THREE.Mesh(new THREE.CircleGeometry(36, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: LAVA_HEX, toneMapped: false, fog: true }));
  vent.position.y = 62;
  group.add(vent);
  // 연기 기둥: 큰 입자 순환
  const count = 60;
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) seeds.set([Math.sin(i * 12.9898) * 14, Math.cos(i * 78.233) * 14, i / count, 0.6 + ((i * 17) % 10) / 20], i * 4);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 160, 0), 200);
  const smoke = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      varying float vAlpha;
      varying float vT;
      void main() {
        float t = fract(uTime * 0.012 * aSeed.w + aSeed.z);
        vec3 p = vec3(aSeed.x * (1.0 + t * 3.0) + t * t * 60.0, 60.0 + t * 230.0, aSeed.y * (1.0 + t * 3.0));
        vAlpha = smoothstep(0.0, 0.08, t) * (1.0 - t);
        vT = t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (9000.0 + 22000.0 * t) / max(1.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      varying float vT;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.15, d) * vAlpha * 0.35;
        vec3 col = mix(vec3(0.33, 0.26, 0.22), vec3(0.55, 0.53, 0.5), vT);
        gl_FragColor = vec4(col, a);
      }`,
  });
  group.add(new THREE.Points(geo, smoke));
  timed.push((t) => {
    smoke.uniforms.uTime.value = t;
  });
  return group;
}

/** 사각 격자 철탑: 네 기둥 + 층마다 가로대·X자 가새. 위로 갈수록 좁아진다. */
function buildLatticeMast(height: number, baseHalf: number, topHalf: number, material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const levels = Math.max(4, Math.round(height / 2.2));
  const halfAt = (y: number): number => THREE.MathUtils.lerp(baseHalf, topHalf, y / height);
  const corner = (y: number, sx: number, sz: number): THREE.Vector3 => new THREE.Vector3(sx * halfAt(y), y, sz * halfAt(y));
  const strut = (a: THREE.Vector3, b: THREE.Vector3, r: number): void => {
    const len = a.distanceTo(b);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 5), material);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(m);
  };
  const corners: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [sx, sz] of corners) strut(corner(0, sx, sz), corner(height, sx, sz), 0.07);
  for (let l = 0; l < levels; l++) {
    const y0 = (l / levels) * height;
    const y1 = ((l + 1) / levels) * height;
    for (let k = 0; k < 4; k++) {
      const [ax, az] = corners[k];
      const [bx, bz] = corners[(k + 1) % 4];
      strut(corner(y1, ax, az), corner(y1, bx, bz), 0.035);
      strut(corner(y0, ax, az), corner(y1, bx, bz), 0.025);
    }
  }
  return group;
}

let beaconTex: THREE.Texture | null = null;

/** 유도등 번짐 텍스처 (방사형 그라데이션). */
function beaconTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  if (beaconTex) return beaconTex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  beaconTex = new THREE.CanvasTexture(canvas);
  return beaconTex;
}
```

## 수정 — `src/main.ts` (487줄)

```ts
/**
 * Step 5 실행 진입점: 개방형 수직 격납고 벙커(인간 1.8m 1인칭)에서 시작해, 원격 관제 콘솔 줌인 링크로
 * 소형 원격 드론(0.8m) FPV로 갈아타 외부 화산 3개 서브존(0 → −160m)을 수평 개척하고, 해치로 귀환하면 다시 콘솔 앞 1.8m로 돌아온다.
 * 카메라는 어느 기체의 자식도 아니다: 매 프레임 활성 기체의 눈 앵커(또는 콘솔 전환 덮어쓰기 자세)를 복사한다.
 * 코어(Core·Data) 위에 드론 리그·뷰모델·FPV 후처리·다이제틱 HUD·채굴 시스템·외부 탐사(지형·파츠·게이지·스캐너·귀환)를 조립하고,
 * 고정 1/60초 물리 틱 + 렌더 보간 루프로 돌린다. 파쇄 순간 히트스톱이 시뮬레이션 시간을 0.018초 멈춘다.
 * `?scene=testrange`로 열면 Step 2·3 화이트박스 시험장을 그대로 쓴다.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AudioBandRouter } from './Audio/AudioBandRouter.ts';
import { BunkerHangarAudio } from './Audio/BunkerHangarAudio.ts';
import { Stage1ChiselAudio } from './Audio/Stage1ChiselAudio.ts';
import { buildBunkerHangar } from './Bunker/BunkerHangar.ts';
import { resolveViewLayers } from './Bunker/ViewLayers.ts';
import { CarrySlotController } from './Bunker/Carry/CarrySlotController.ts';
import { ConsoleLinkTransitionController } from './Bunker/Console/ConsoleLinkTransitionController.ts';
import { BunkerHud } from './Bunker/Interaction/BunkerHud.ts';
import { BunkerInteractionController } from './Bunker/Interaction/BunkerInteractionController.ts';
import { GameState } from './Core/StateMachine/GameState.ts';
import { loadBunkerHangarConfig } from './Data/Configs/BunkerHangarConfig.ts';
import { Step5BunkerHarness } from './Debug/Step5BunkerHarness.ts';
import { HumanBunkerRig } from './Rigs/Human/HumanBunkerRig.ts';
import { EventBus } from './Core/Events/EventBus.ts';
import type { GameEventMap } from './Core/Events/GameEvents.ts';
import { evaluateFormula } from './Core/Formulas/FormulaDefinition.ts';
import { GameStateManager } from './Core/StateMachine/GameStateManager.ts';
import { RigRegistry } from './Core/StateMachine/RigRegistry.ts';
import { StatePolicyBinder } from './Core/StateMachine/StatePolicyBinder.ts';
import { loadChiselHarvestConfig } from './Data/Configs/ChiselHarvestConfig.ts';
import { findUpgrade, loadStage1BalanceConfig, maxZoneHeatMultiplier } from './Data/Configs/ConfigLoader.ts';
import { loadDroneRigConfig } from './Data/Configs/DroneRigConfig.ts';
import { loadExosuitPartsConfig } from './Data/Configs/ExosuitPartsConfig.ts';
import { loadExteriorZonesConfig } from './Data/Configs/ExteriorZonesConfig.ts';
import { loadVolcanicNodesConfig } from './Data/Configs/VolcanicNodeConfig.ts';
import { BunkerInventory } from './Data/Models/BunkerInventory.ts';
import { CargoHold } from './Data/Models/CargoHold.ts';
import { PartProgressModel } from './Data/Models/PartProgressModel.ts';
import { UpgradeLevels } from './Data/Models/UpgradeLevels.ts';
import { showVerifierOverlay } from './Debug/DebugOverlay.ts';
import { runStep1Verification } from './Debug/Step1ArchitectureVerifier.ts';
import { Step2DebugHarness } from './Debug/Step2DebugHarness.ts';
import { runStep2Verification } from './Debug/Step2RigVerifier.ts';
import { Step3HarvestHarness } from './Debug/Step3HarvestHarness.ts';
import { runStep3Verification } from './Debug/Step3HarvestVerifier.ts';
import { Step4ExteriorHarness } from './Debug/Step4ExteriorHarness.ts';
import { runStep4Verification } from './Debug/Step4ExteriorVerifier.ts';
import { runStep5Verification } from './Debug/Step5BunkerVerifier.ts';
import { STEP3_NODE_PLACEMENTS } from './Debug/Step3NodeField.ts';
import { BUNKER_HATCH_POSITION, DRONE_SPAWN, buildTestRangePhysics } from './Debug/Step2TestRange.ts';
import { buildTestRangeVisuals } from './Debug/Step2TestRangeVisuals.ts';
import { Stage1HarvestKit, readAimPose } from './Harvest/Stage1HarvestKit.ts';
import { DroneRig } from './Rigs/Drone/DroneRig.ts';
import { DroneViewmodel } from './Rigs/Drone/DroneViewmodel.ts';
import { ExteriorHudLayer } from './Rigs/Drone/Fpv/ExteriorHudLayer.ts';
import { FpvEffectState } from './Rigs/Drone/Fpv/FpvEffectState.ts';
import { FpvHud } from './Rigs/Drone/Fpv/FpvHud.ts';
import { FpvPostProcess } from './Rigs/Drone/Fpv/FpvPostProcess.ts';
import { DesktopInput } from './Rigs/Shared/DesktopInput.ts';
import { EXTERIOR_DRONE_SPAWN, EXTERIOR_HATCH_POSITION, buildExteriorExpedition, partFieldOrigins } from './World/ExteriorExpedition.ts';
import type { ExteriorExpedition } from './World/ExteriorExpedition.ts';
import { buildExteriorLayout } from './World/Terrain/ExteriorLayout.ts';
import './style.css';

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;
const SKY = '#B4AFA6';

async function boot(): Promise<void> {
  await RAPIER.init();
  await runVerifiers();

  // ── 코어 ──
  const bus = new EventBus<GameEventMap>();
  const gsm = new GameStateManager(bus);
  const rigs = new RigRegistry(bus);
  new StatePolicyBinder(bus, gsm, rigs);
  const audioRouter = new AudioBandRouter(bus);
  const balance = loadStage1BalanceConfig();
  const droneConfig = loadDroneRigConfig();
  const chiselConfig = loadChiselHarvestConfig();
  const nodesConfig = loadVolcanicNodesConfig();
  const upgrades = new UpgradeLevels(bus);
  const effectAt = (upgradeId: string) => evaluateFormula(findUpgrade(balance, upgradeId).effectFormula, upgrades.levelOf(upgradeId));
  const cargo = new CargoHold(bus, effectAt('CargoCapacity'));
  const zonesConfig = loadExteriorZonesConfig();
  const partsConfig = loadExosuitPartsConfig();
  const inventory = new BunkerInventory(bus);
  const parts = new PartProgressModel(bus, console, partFieldOrigins(partsConfig));
  const exterior = new URLSearchParams(window.location.search).get('scene') !== 'testrange';
  const layout = exterior ? buildExteriorLayout(zonesConfig, partsConfig, nodesConfig) : null;
  const hangarConfig = exterior ? loadBunkerHangarConfig() : null;

  // ── 렌더러 ──
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  const pixelRatio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  // ACES는 발광 주황을 노랗게 밀어 팔레트 규칙을 깨뜨리므로 색상 보존이 좋은 Neutral을 쓴다.
  renderer.toneMapping = THREE.NeutralToneMapping;
  const app = document.querySelector<HTMLDivElement>('#app')!;
  app.appendChild(renderer.domElement);

  // ── 월드 장면 ──
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 40, 420);
  const hemi = new THREE.HemisphereLight('#F0F8FF', '#6B665D', 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#FFF6EA', 1.8);
  sun.position.set(-30, 60, 20);
  scene.add(sun);
  const range = exterior ? null : buildTestRangeVisuals();
  if (range) scene.add(range.root);

  const world = new RAPIER.World({ x: 0, y: droneConfig.movement.gravity, z: 0 });
  world.timestep = FIXED_DT;
  if (!exterior) buildTestRangePhysics(RAPIER, world);

  // ── 드론 리그 ──
  const drone = new DroneRig({ rapier: RAPIER, world, config: droneConfig, bus, parent: scene });
  rigs.register(drone);
  const camera = new THREE.PerspectiveCamera(droneConfig.camera.fovDeg, window.innerWidth / window.innerHeight, 0.03, 900);
  // 카메라는 장면 직속: 매 프레임 활성 기체 눈 앵커(또는 콘솔 전환 자세)를 따라간다
  scene.add(camera);
  const syncSpeed = () => drone.setSpeedMultiplier(effectAt('MoveSpeed'));
  syncSpeed();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'MoveSpeed') syncSpeed();
    if (e.upgradeId === 'CargoCapacity') cargo.setMaxCapacity(effectAt('CargoCapacity'));
  });

  // ── 1인칭 치즐 뷰모델 (별도 장면·카메라, 깊이 초기화 후 덧그림) ──
  const viewmodelScene = new THREE.Scene();
  const viewmodelCamera = new THREE.PerspectiveCamera(droneConfig.camera.viewmodelFovDeg, camera.aspect, 0.01, 10);
  viewmodelScene.add(viewmodelCamera);
  viewmodelScene.add(new THREE.HemisphereLight('#F0F8FF', '#5A554D', 1.3));
  const viewmodelSun = new THREE.DirectionalLight('#FFF6EA', 2.2);
  viewmodelSun.position.copy(sun.position).normalize();
  viewmodelScene.add(viewmodelSun);
  const viewmodel = new DroneViewmodel(droneConfig);
  viewmodelCamera.add(viewmodel.root);

  // ── FPV 피드 후처리 + 다이제틱 HUD ──
  const effects = new FpvEffectState(bus, droneConfig, maxZoneHeatMultiplier(balance));
  const post = new FpvPostProcess({ renderer, scene, camera, viewmodelScene, viewmodelCamera, config: droneConfig, effects });
  post.setSize(window.innerWidth, window.innerHeight, pixelRatio);
  const hud = new FpvHud(app, bus, droneConfig, exterior ? EXTERIOR_HATCH_POSITION : BUNKER_HATCH_POSITION);
  const exteriorHud = new ExteriorHudLayer(hud.root, bus);

  // ── Step 5 벙커 격납고 + 인간 1.8m 리그 (외부 탐사 모드에서만) ──
  let bunkerAudio: BunkerHangarAudio | null = null;
  let link: ConsoleLinkTransitionController | null = null;
  let carry: CarrySlotController | null = null;
  let interaction: BunkerInteractionController | null = null;
  let bunkerHud: BunkerHud | null = null;
  const human = hangarConfig ? new HumanBunkerRig({ rapier: RAPIER, world, config: hangarConfig.humanRig, bus, parent: scene, initialState: gsm.current }) : null;
  if (human) {
    rigs.register(human);
    human.onFootstep.subscribe((e) => bunkerAudio?.playBunkerFootstep(e.intensity, e.sprinting));
  }
  const hangar = hangarConfig
    ? buildBunkerHangar({
        rapier: RAPIER,
        world,
        bus,
        config: hangarConfig,
        parts,
        partsConfig,
        inventory,
        propParent: scene,
        console: {
          isHoldingItem: () => carry?.isHoldingItem ?? false,
          canLink: () => link?.canBegin() ?? false,
          onLinkRequested: () => link?.beginSortie(),
        },
        deny: () => bunkerAudio?.playDeny(),
      })
    : null;
  if (hangar) {
    scene.add(hangar.root);
    // 금속 PBR이 검게 죽지 않도록 실내 환경맵 (세기는 벙커 안/밖 설정값으로 섞는다)
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    hangar.bindGlobalLights(hemi, sun, scene);
  }

  // ── 1단계 채굴: 파괴 노드 + 전방 투사 조준 + 공압 치즐 + 파편·원석 ──
  let chiselAudio: Stage1ChiselAudio | null = null;
  const unlockAudio = () => {
    const ctx = audioRouter.unlock();
    if (!chiselAudio && audioRouter.inputNode) chiselAudio = new Stage1ChiselAudio(ctx, audioRouter.inputNode, chiselConfig.audio);
    if (!bunkerAudio && hangarConfig && audioRouter.inputNode) bunkerAudio = new BunkerHangarAudio(ctx, audioRouter.inputNode, hangarConfig.audio);
  };
  const aimBuffer = { origin: new THREE.Vector3(), forward: new THREE.Vector3(), pitchRad: 0 };
  drone.cameraRig.punchRecoveryLambda = chiselConfig.impactFeel.cameraPunchRecoveryLambda;
  const harvest = new Stage1HarvestKit({
    rapier: RAPIER,
    world,
    bus,
    cargo,
    balance,
    chisel: chiselConfig,
    nodes: nodesConfig,
    placements: layout ? layout.nodes : STEP3_NODE_PLACEMENTS,
    aim: () => readAimPose(drone.getCameraAnchor().node, drone.cameraRig.pitch, aimBuffer),
    droneCenter: (out) => out.copy(drone.interpolatedPosition),
    arms: viewmodel,
    punch: drone.cameraRig,
    audio: () => chiselAudio,
  });
  scene.add(harvest.root);
  const syncChisel = () => harvest.tool.setUpgradeLevel(upgrades.levelOf('ChiselPower'), upgrades.levelOf('ChiselAttackSpeed'));
  syncChisel();
  bus.subscribe('UpgradeLevelChanged', (e) => {
    if (e.upgradeId === 'ChiselPower' || e.upgradeId === 'ChiselAttackSpeed') syncChisel();
  });

  // ── Step 4 외부 탐사: 3개 서브존 지형·랜드마크·석화 파츠·게이지·스캐너·귀환 ──
  let input: DesktopInput | null = null;
  const expedition: ExteriorExpedition | null = layout
    ? buildExteriorExpedition({
        rapier: RAPIER,
        world,
        bus,
        gsm,
        zonesConfig,
        partsConfig,
        layout,
        kit: harvest,
        crackStages: chiselConfig.impactFeel.crackStages,
        cargo,
        inventory,
        parts,
        drone,
        overrides: effects.overrides,
        effectAt,
        audio: () => chiselAudio,
        // Step 5: 드론 비활성화 → 회수함 실물 스폰 → 콘솔 앞 1.8m 인간 활성화 (BUNKER_FPS 직전)
        handoffToBunker: (kind) => link?.handoffToBunker(kind),
      })
    : null;
  if (expedition) scene.add(expedition.root);

  // ── Step 5 양손 운반 + 시선 상호작용 + 콘솔 링크 전환 ──
  if (human && hangar && hangarConfig && expedition) {
    const heavy = (kind: string) => kind === 'CarryablePart';
    carry = new CarrySlotController({
      rapier: RAPIER,
      world,
      bus,
      config: hangarConfig.humanRig,
      holder: human,
      anchorParent: viewmodelCamera,
      camera,
      onPickup: (item) => bunkerAudio?.playPickup(heavy(item.carryKind)),
      onPutDown: (item) => bunkerAudio?.playPutDown(heavy(item.carryKind)),
      onDeny: () => bunkerAudio?.playDeny(),
    });
    interaction = new BunkerInteractionController({ rapier: RAPIER, world, bus, gsm, config: hangarConfig.humanRig, registry: hangar.registry, carry, sight: human });
    link = new ConsoleLinkTransitionController({
      bus,
      gsm,
      rigs,
      config: hangarConfig.consoleTransition,
      humanStage: human.stage,
      droneStage: drone.stage,
      human,
      droneSpawn: EXTERIOR_DRONE_SPAWN,
      camera,
      console: hangar.console,
      hatch: hangar.structure.hatch,
      resetGauge: () => expedition.gauge.resetToFull(),
      overrides: effects.overrides,
      spawnRecovered: (kind) => hangar.bin.reconcile(kind),
      onLinkStarted: () => interaction?.clearFocus(),
      audio: () => bunkerAudio,
    });
    bunkerHud = new BunkerHud(app, bus, gsm.current);
  }
  const humanControl = () => (human?.isActive ?? false) && gsm.current === GameState.BUNKER_FPS;

  // ── 입력 ──
  let keyboardMove = { forward: 0, right: 0 };
  let harness: Step2DebugHarness | null = null;
  let harvestHarness: Step3HarvestHarness | null = null;
  input = new DesktopInput(renderer.domElement, {
    onLook: (dx, dy) => {
      if (human?.isActive) human.applyLookDelta(dx, dy);
      else drone.cameraRig.applyLookDelta(dx, dy);
    },
    onMove: (forward, right) => {
      keyboardMove = { forward, right };
    },
    // 누르는 순간 1타, 누르고 있으면 1/HitsPerSec 주기로 개별 스트로크 (지속 드릴 아님)
    onPrimary: () => {
      unlockAudio();
      // 벙커 1인칭: 좌클릭 = 상호작용 (E와 같음)
      if (humanControl()) {
        interaction?.press();
        return;
      }
      harvest.tool.setTriggerHeld(true);
    },
    onPrimaryRelease: () => harvest.tool.setTriggerHeld(false),
    // Step 4: 우클릭 = 파츠 스캐너
    onSecondary: () => {
      unlockAudio();
      if (!drone.isActive) return;
      expedition?.director.scan(drone.interpolatedPosition);
    },
    onKey: (e) => {
      if (humanControl()) {
        if (e.code === 'KeyE' && !e.repeat) interaction?.press();
        if (e.code === 'KeyG' && !e.repeat) carry?.drop();
        return;
      }
      if (!expedition || !drone.isActive) return;
      if (e.code === 'KeyQ') expedition.director.scan(drone.interpolatedPosition);
      if (e.code === 'KeyC') expedition.director.useCoolant();
    },
    onPointerLockChange: (locked) => harness?.setPointerLocked(locked),
  });
  // 브라우저 자동재생 규칙: 사용자 입력(키·클릭) 뒤에만 AudioContext를 만든다
  window.addEventListener('keydown', unlockAudio, { once: true });
  harness = new Step2DebugHarness({
    bus, gsm, rigs, drone, viewmodel, hud, effects, cargo, input, balance,
    gaugeMax: effectAt('DroneBatteryMax'),
    startSortieOverride: link ? () => void link!.debugInstantSortie() : undefined,
    bunkerMode: link !== null,
    onTierKey: (tier) => harvestHarness?.setTier(tier),
    exterior: expedition
      ? {
          spawn: EXTERIOR_DRONE_SPAWN,
          setGaugeRatio: (ratio) => expedition.gauge.debugSetGauge(expedition.gauge.maxGauge * ratio),
          groundHeightAt: expedition.world.groundHeightAt,
        }
      : undefined,
  });
  harvestHarness = new Step3HarvestHarness({ bus, gsm, drone, kit: harvest, cargo, upgrades, hud, chisel: chiselConfig });
  if (expedition) {
    new Step4ExteriorHarness({
      bus, gsm, drone, kit: harvest, expedition, zonesConfig, partsConfig, cargo, inventory, parts, effects, exteriorHud, camera,
      startSortie: () => {
        harness?.startSortie();
        harness?.hideSplash();
      },
    });
  }
  const step5 =
    human && hangar && hangarConfig && carry && interaction && link && bunkerHud
      ? new Step5BunkerHarness({
          rapier: RAPIER, world, bus, gsm, rigs, human, drone, hangar, carry, interaction, link, bunkerHud,
          fpvHud: hud, viewmodel, post, inventory, parts, camera,
          startPose: hangarConfig.layout.startPose,
          binPosition: hangarConfig.layout.recoveryBin.position,
        })
      : null;
  renderer.domElement.addEventListener('pointerdown', unlockAudio, { once: true });
  if (human && hangar && hangarConfig) {
    // Step 5: 벙커 격납고 시작 위치에 1.8m 인간으로 선다 (드론은 콘솔 링크 때 활성화)
    const s = hangarConfig.layout.startPose;
    const w = hangar.toWorld(s.position);
    rigs.activate(human.stage, { position: { x: w.x, y: w.y, z: w.z }, yawRad: THREE.MathUtils.degToRad(s.yawDeg), pitchRad: THREE.MathUtils.degToRad(s.pitchDeg) });
    hangar.bin.reconcile('normal');
  } else {
    // 시험장: 드론을 출발점에 세워 둔다 (상태 BUNKER_FPS → 이동 잠금은 상태 정책이 정한다)
    rigs.activate(drone.stage, DRONE_SPAWN);
  }

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = viewmodelCamera.aspect = w / h;
    camera.updateProjectionMatrix();
    viewmodelCamera.updateProjectionMatrix();
    renderer.setSize(w, h);
    post.setSize(w, h, pixelRatio);
  });

  // ── 고정 틱 루프 ──
  const localVelocity = new THREE.Vector2();
  const eyeWorld = new THREE.Vector3();
  let accumulator = 0;
  let elapsed = 0;
  let simElapsed = 0;
  let last = -1;
  renderer.setAnimationLoop((timestamp) => {
    const dt = last < 0 ? FIXED_DT : Math.min(Math.max((timestamp - last) / 1000, 0), MAX_FRAME_DT);
    last = timestamp;
    elapsed += dt;
    // 히트스톱: 파쇄 순간 시뮬레이션 시간만 잠깐 멈춘다 (렌더·후처리 노이즈는 실제 시간)
    const simDt = harvest.consumeFrame(dt);
    harvestHarness?.recordFrame(dt, simDt);

    drone.setMoveInput(harness?.scriptedMove ?? keyboardMove);
    human?.setMoveInput(step5?.scriptedMove ?? { ...keyboardMove, sprint: input!.isKeyDown('ShiftLeft') || input!.isKeyDown('ShiftRight') });
    harvest.beforePhysics(simDt, simElapsed);
    accumulator += simDt;
    while (accumulator >= FIXED_DT) {
      drone.fixedUpdate(FIXED_DT);
      human?.fixedUpdate(FIXED_DT);
      world.step();
      accumulator -= FIXED_DT;
    }
    drone.update(simDt, accumulator / FIXED_DT, simElapsed);
    human?.update(simDt, accumulator / FIXED_DT);
    harvest.afterPhysics(simDt, simElapsed);
    expedition?.update(simDt, dt, elapsed, drone.interpolatedPosition);
    simElapsed += simDt;

    // Step 5 벙커: 콘솔 링크 전환 → 상호작용 → 운반 → 격납고 애니메이션·조명
    link?.update(dt);
    interaction?.update(dt);
    carry?.update(dt);
    hangar?.update(dt, elapsed, human?.isActive ?? false);

    // 시점 감독: 전환 덮어쓰기 자세가 있으면 그것, 아니면 활성 기체의 눈 앵커
    const override = link?.cameraOverride;
    let targetFov = camera.fov;
    if (override?.active) {
      camera.position.copy(override.position);
      camera.quaternion.copy(override.quaternion);
      targetFov = override.fovDeg;
    } else {
      const anchor = rigs.activeRig?.getCameraAnchor();
      if (anchor) {
        anchor.node.updateWorldMatrix(true, false);
        anchor.node.getWorldPosition(camera.position);
        anchor.node.getWorldQuaternion(camera.quaternion);
        targetFov = anchor.fovDeg;
      }
    }
    if (camera.fov !== targetFov) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    viewmodelCamera.quaternion.copy(camera.quaternion);
    const humanView = human?.isActive ?? false;
    const viewmodelFov = humanView && hangarConfig ? hangarConfig.humanRig.camera.fovDeg : droneConfig.camera.viewmodelFovDeg;
    if (viewmodelCamera.fov !== viewmodelFov) {
      viewmodelCamera.fov = viewmodelFov;
      viewmodelCamera.updateProjectionMatrix();
    }
    // 비활성 기체의 흔적을 남기지 않는다: 드론 치즐 뷰모델·FPV 피드 셰이더는 드론이 활성일 때만
    const layers = resolveViewLayers(gsm.current, drone.isActive);
    viewmodel.root.visible = layers.droneViewmodel;
    post.setFeedEnabled(layers.fpvFeedPass || !hangar);
    if (humanView) hangar?.console.renderPreview(renderer, scene, dt, 0.1);
    bunkerHud?.update(dt);
    step5?.update(dt);

    const eye = drone.getCameraAnchor().node;
    eye.updateWorldMatrix(true, false);
    eye.getWorldPosition(eyeWorld);
    drone.localHorizontalVelocity(localVelocity);
    viewmodel.update(simDt, {
      yawRate: drone.cameraRig.yawRate,
      pitchRate: drone.cameraRig.pitchRate,
      localVelocityX: localVelocity.x,
      localVelocityZ: localVelocity.y,
      maxSpeed: drone.effectiveMoveSpeed,
      timeSec: simElapsed,
    });
    effects.update(dt, elapsed);
    range?.update(elapsed);
    exteriorHud.update(dt);
    hud.update({ camera, eyePosition: eyeWorld, groundY: drone.interpolatedGroundY, yawRad: drone.cameraRig.yaw, timeSec: elapsed });
    harness?.update();
    post.render(dt, elapsed);
  });
}

/** Step 1~5 자동 검증을 콘솔에 남기고, 실패했을 때만 화면에 띄운다. */
async function runVerifiers(): Promise<void> {
  const step1 = runStep1Verification(console);
  const step2 = await runStep2Verification(console);
  const step3 = await runStep3Verification(console);
  const step4 = await runStep4Verification(console);
  const step5 = await runStep5Verification(console);
  for (const report of [step1, step2, step3, step4, step5]) if (!report.pass) showVerifierOverlay(report);
}

void boot();
```
