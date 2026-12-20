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
