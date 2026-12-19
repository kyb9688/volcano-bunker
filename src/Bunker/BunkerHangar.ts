/**
 * Step 5 개방형 수직 격납고 벙커 한 벌 조립 (BunkerHangarBuilder).
 * 원점(BunkerOrigin) = hangarDimensions.bunkerOriginOffset (0, 0, +18): 입구 벽 바깥면이 외부 지형 끝(rearBoundaryZ)에 붙고,
 * 외벽 드론 셔터가 외부 출격 해치(0, 0, 0) 바로 뒤에 온다.
 *  1. 입구 벽: 드론 회수 해치·승강 챔버, 물리 회수함, 원격 관제 콘솔, 강화 단말기 프레임, 2층 에어락(잠김), 초대형 방폭문(잠김)
 *  2. 중앙: 엑소슈트 조립 도크 + 비어 있는 7.5m 타이탄 도크, 2층 캣워크·벽면 계단, 천장 갠트리 크레인
 *  3. 우측 공방: 설비 받침대 3 + 구리 배선 + 자석 컨베이어 소켓 3
 *     + Step 6 2차 가공 설비 3종(ProcessingWorkshop: 용광로·열추출기·화학 정제기, 백그라운드 정련은 hangar.update에서 매 프레임)
 *  4. 좌측 공방: Step 7 파츠 복원대(PartRestorationBench: 턴테이블·바이스·열선 노즐·전원 집게) + 작업등
 *  5. Step 7 중앙 엑소슈트 조립 도크(ExosuitAssemblyDock: 홀로그램 슬롯·공압 정비 암·5구 LED·기동 레버 커버)
 * 모든 구조물은 절차적 PBR 메시 + Rapier 고정 콜라이더. visuals=false면 물리만 만든다 (Node 검증기).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { ICarryReceiver } from '../Core/Contracts/ICarryableItem.ts';
import type { IInteractable } from '../Core/Contracts/IInteractable.ts';
import type { GameEventBus } from '../Core/Events/EventBus.ts';
import { evaluateDampingAlpha } from '../Core/Formulas/Damping.ts';
import type { BunkerHangarConfig } from '../Data/Configs/BunkerHangarConfig.ts';
import { loadProcessingStationsConfig } from '../Data/Configs/ProcessingStationsConfig.ts';
import type { ProcessingStationsConfig } from '../Data/Configs/ProcessingStationsConfig.ts';
import type { ExosuitPartsConfig } from '../Data/Configs/ExosuitPartsConfig.ts';
import type { BunkerInventory } from '../Data/Models/BunkerInventory.ts';
import type { PartProgressModel } from '../Data/Models/PartProgressModel.ts';
import type { CarryPropContext } from './Carry/CarryProp.ts';
import { DroneControlConsole } from './Console/DroneControlConsole.ts';
import { ExosuitAssemblyDock } from './Assembly/ExosuitAssemblyDock.ts';
import type { DockHooks } from './Assembly/ExosuitAssemblyDock.ts';
import { buildTitanDock } from './Hangar/HangarDocks.ts';
import { createHangarMaterials } from './Hangar/HangarKit.ts';
import type { HangarBuildContext } from './Hangar/HangarKit.ts';
import { buildHangarStructure } from './Hangar/HangarStructure.ts';
import type { HangarStructure } from './Hangar/HangarStructure.ts';
import { buildHangarWorkshops } from './Hangar/HangarWorkshops.ts';
import type { HangarWorkshops } from './Hangar/HangarWorkshops.ts';
import { InteractionRegistry } from './Interaction/InteractionRegistry.ts';
import { ProcessingWorkshop } from './Processing/ProcessingWorkshop.ts';
import type { WorkshopHooks } from './Processing/ProcessingWorkshop.ts';
import { BunkerRecoveryBin } from './Recovery/BunkerRecoveryBin.ts';
import { PartRestorationBench } from './Restoration/PartRestorationBench.ts';
import type { RestorationHooks } from './Restoration/PartRestorationBench.ts';
import { loadPartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';
import type { PartRestorationConfig } from '../Data/Configs/PartRestorationConfig.ts';
import { loadUpgradesConfig } from '../Data/Configs/UpgradesConfig.ts';
import { UpgradeLevels } from '../Data/Models/UpgradeLevels.ts';
import { UpgradeManager } from '../Data/Models/UpgradeManager.ts';
import { DiegeticUpgradeTerminal } from './Upgrade/DiegeticUpgradeTerminal.ts';
import type { UpgradeTerminalHooks } from './Upgrade/DiegeticUpgradeTerminal.ts';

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
  /** Step 6 가공 공방 설정·외부 연결 (없으면 기본 설정 + RefineryYield Lv.1). */
  readonly processing?: { readonly config?: ProcessingStationsConfig; readonly hooks?: WorkshopHooks };
  /** Step 7 파츠 복원대·조립 도크 설정·외부 연결 (상태 머신·카메라·손·오디오). */
  readonly restoration?: { readonly config?: PartRestorationConfig; readonly hooks?: RestorationHooks & DockHooks };
  /** Step 8 원본 수식 업그레이드 매니저 + 다이제틱 단말기 훅. */
  readonly upgradeTerminal?: { readonly manager?: UpgradeManager; readonly hooks?: UpgradeTerminalHooks };
}

export interface BunkerHangar {
  readonly root: THREE.Group;
  readonly origin: THREE.Vector3;
  readonly registry: InteractionRegistry;
  readonly structure: HangarStructure;
  readonly dock: ExosuitAssemblyDock;
  readonly bench: PartRestorationBench;
  readonly workshops: HangarWorkshops;
  readonly bin: BunkerRecoveryBin;
  readonly processing: ProcessingWorkshop;
  readonly console: DroneControlConsole;
  readonly upgradeTerminal: DiegeticUpgradeTerminal;
  readonly colliders: readonly RAPIER.Collider[];
  /** 0 = 외부 조명, 1 = 벙커 실내 조명 (댐핑된 현재값). */
  readonly lightingBlend: number;
  /** Step 6: 천장 작업등 서지 배율 (평소 1, 열추출기 압축 임계 뒤 0.5초 1.45). */
  readonly workLightSurge: number;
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
    registerInteractable: (collider: RAPIER.Collider, target: IInteractable, receiver?: ICarryReceiver, id?: string) => registry.registerFixture(collider.handle, target, receiver ?? null, id),
  };

  const structure = buildHangarStructure(ctx, o.bus);
  buildTitanDock(ctx);
  const restorationConfig = o.restoration?.config ?? loadPartRestorationConfig();
  const restorationHooks = o.restoration?.hooks ?? {};
  const dock = new ExosuitAssemblyDock({ ctx, bus: o.bus, parts: o.parts, partsConfig: o.partsConfig, config: restorationConfig, hooks: restorationHooks, deny: o.deny });
  const bench = new PartRestorationBench({ ctx, bus: o.bus, parts: o.parts, partsConfig: o.partsConfig, config: restorationConfig, hooks: restorationHooks, deny: o.deny });
  const workshops = buildHangarWorkshops(ctx, { bus: o.bus, parts: o.parts, depositToBin: (type, amount) => o.inventory.depositToBin(type, amount), skipPlaceholderTerminal: true });
  const upgradeManager = o.upgradeTerminal?.manager ?? new UpgradeManager(loadUpgradesConfig(), new UpgradeLevels(o.bus), o.inventory);
  const upgradeTerminal = new DiegeticUpgradeTerminal({
    ctx,
    bus: o.bus,
    upgrades: upgradeManager,
    inventory: o.inventory,
    hooks: {
      isHoldingItem: o.console.isHoldingItem,
      deny: o.deny,
      ...o.upgradeTerminal?.hooks,
    },
  });
  const propContext: CarryPropContext = { rapier: o.rapier, world: o.world, items: cfg.items, worldParent: o.propParent, visuals };
  const bin = new BunkerRecoveryBin({ ctx, bus: o.bus, inventory: o.inventory, parts: o.parts, partsConfig: o.partsConfig, registry, propContext });
  // Step 6: 우측 공방 받침대 위 2차 가공 설비 3종 (회수함 바구니 → 호퍼, 바닥 자석 소켓 → 설비 대기열)
  const processingHooks = o.processing?.hooks ?? {};
  const processing = new ProcessingWorkshop({
    ctx,
    bus: o.bus,
    config: o.processing?.config ?? loadProcessingStationsConfig(),
    currencyInventory: o.inventory,
    sockets: workshops.sockets,
    releaseCrate: (crate) => bin.releaseCrateForProcessing(crate),
    deny: o.deny,
    hooks: { ...processingHooks, isHoldingItem: processingHooks.isHoldingItem ?? o.console.isHoldingItem },
  });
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

  // 벙커 메시 그림자 설정: 큰 구조물·설비만 그림자를 드리우고, 작은 볼트·LED·표시판은 제외해 그림자 패스 드로우콜을 억제한다.
  // 모든 불투명 표준 재질 메시는 그림자를 받고(내부 스포트라이트 빛 웅덩이), 바닥·벽·장비에 그림자가 떨어진다.
  if (visuals) {
    const size = new THREE.Vector3();
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const solid = mats.some(
        (mat) => mat instanceof THREE.MeshStandardMaterial && !mat.transparent && mat.emissive.r + mat.emissive.g + mat.emissive.b < 0.15,
      );
      if (!(mats[0] instanceof THREE.MeshStandardMaterial) || mats.every((m) => m.transparent)) return;
      o.receiveShadow = true;
      if (!solid) return;
      const geo = o.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const bb = geo.boundingBox;
      if (!bb) return;
      bb.getSize(size);
      size.multiply(o.scale);
      const maxDim = Math.max(size.x, size.y, size.z);
      const midDim = Math.min(Math.max(size.x, size.y), Math.max(size.y, size.z), Math.max(size.x, size.z));
      if (maxDim >= 0.8 && midDim >= 0.12) o.castShadow = true;
    });
  }
  let blend = 1;
  let workLightSurge = 1;
  const coldLedBase = ctx.materials.coldLed.emissiveIntensity;
  let hemi: THREE.HemisphereLight | null = null;
  let sunLight: THREE.DirectionalLight | null = null;
  let envScene: THREE.Scene | null = null;
  let baseFogDensity: number | null = null;

  return {
    root,
    origin,
    registry,
    structure,
    dock,
    bench,
    workshops,
    bin,
    processing,
    console: consoleUnit,
    upgradeTerminal,
    colliders,
    get lightingBlend() {
      return blend;
    },
    get workLightSurge() {
      return workLightSurge;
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
      dock.update(dt, timeSec);
      bench.update(dt, timeSec);
      workshops.update(dt, timeSec);
      consoleUnit.update(dt, timeSec);
      upgradeTerminal.update(dt, timeSec);
      bin.syncVisuals();
      blend += ((insideBunker ? 1 : 0) - blend) * evaluateDampingAlpha(cfg.lighting.lightingBlendLambda, dt);
      const L = cfg.lighting;
      if (hemi) hemi.intensity = L.exteriorHemisphereIntensity + (L.bunkerHemisphereIntensity - L.exteriorHemisphereIntensity) * blend;
      if (sunLight) sunLight.intensity = L.exteriorSunIntensity + (L.bunkerSunIntensity - L.exteriorSunIntensity) * blend;
      if (envScene) {
        envScene.environmentIntensity = L.exteriorEnvironmentIntensity + (L.bunkerEnvironmentIntensity - L.exteriorEnvironmentIntensity) * blend;
        if (baseFogDensity !== null && envScene.fog instanceof THREE.FogExp2) {
          envScene.fog.density = baseFogDensity * Math.max(0, 1 - blend);
        }
      }
      // Step 6: 가공 설비는 사람이 어디 있든(드론 출격 중에도) 매 프레임 정련을 진행한다
      processing.update(dt, timeSec);
      // 실내 작업등은 실내 시점일 때만 켠다 (외부 출격 중에는 렌더 비용 절약). 열추출기 압축 임계 때 1.45배 서지
      const surge = processing.lightSurgeMultiplier;
      for (const light of structure.workLights) light.intensity = L.workLightIntensity * blend * surge;
      for (const spot of structure.keySpots) spot.intensity = (spot.userData.baseIntensity as number) * blend;
      for (const accent of structure.accentLights) accent.intensity = (accent.userData.baseIntensity as number) * blend;
      ctx.materials.coldLed.emissiveIntensity = coldLedBase * surge;
      workLightSurge = surge;
      if (bench.spot) bench.spot.intensity = L.benchSpotIntensity * Math.max(blend, bench.cameraOverride.active ? 1 : 0);
    },
    bindGlobalLights: (h, s, sc) => {
      hemi = h;
      sunLight = s;
      envScene = sc ?? null;
      baseFogDensity = sc && sc.fog instanceof THREE.FogExp2 ? sc.fog.density : null;
    },
  };
}
