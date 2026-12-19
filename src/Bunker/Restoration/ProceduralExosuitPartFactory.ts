/**
 * Step 7 엑소슈트 파츠 5종 절차적 3D 이중 구조 (ProceduralExosuitPartFactory, 외부 에셋 없음).
 *  1. 내부 정밀 기계 본체 (Inner Restored Mesh): 도크 슬롯 크기(scale, m) 상자에 꼭 맞게, 중심 = 원점, +z = 파츠 정면.
 *     - Legs          : 좌우 다리 프레임 + 이중 유압 피스톤 실린더(허벅지·정강이) + 무릎 관절 + 발목 접지 패드
 *     - ChestArmor    : 경사진 방열 장갑판(좌우 기울어진 판 + 냉각 홈) + 중앙 원형 코어 하우징(링 + 유리 코어)
 *     - OxygenBackpack: 쌍둥이 고압 냉각 탱크(캡슐) + 중앙 프레임 + 상단 방열 핀 배열 + 밸브 배관
 *     - HelmetVisor   : 헬멧 쉘 + 곡면 강화 바이저 창(부분 구면 유리) + 측면 통신 안테나 2개 + 목 링 + 바이저 스캔라인
 *     - PileBunkerArm : 중공업 건틀릿 프레임(어깨 마운트·위팔·팔뚝 건틀릿) + 전방 돌출 강철 파일 배럴 + 왕복 말뚝
 *     재질: 티타늄/건메탈 #7A8494 (Metallic 0.82, Roughness 0.28), 황동 통전 단자 #D4AF37,
 *           청록 #00E5FF 상태 LED 스트립 (복원 전 Emissive 0 → 통전 완료 2.5).
 *  2. 외부 화산암 껍질 (VolcanicCrustChunk × crustChunkCount): 본체 바운딩 타원체 표면에 피보나치 구면 분포로 배치한
 *     다면체 암석 청크. 청크 반지름은 타원체 표면적을 청크 수로 나눠 런타임 계산한다 (RestorationFormulas).
 */
import * as THREE from 'three';
import { evaluateCrustChunkRadius, fibonacciSpherePoints } from '../../Core/Formulas/RestorationFormulas.ts';
import type { Vec3Tuple } from '../../Data/Configs/BunkerHangarConfig.ts';
import type { RestorationBenchConfig } from '../../Data/Configs/PartRestorationConfig.ts';
import type { ExosuitPartId } from '../../Data/Enums/index.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { VolcanicCrustChunk } from './VolcanicCrustChunk.ts';

export const TITANIUM_HEX = '#7A8494';
export const BRASS_HEX = '#D4AF37';
const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;

/** 파츠 하나의 내부 정밀 기계 본체. */
export class RestoredPartModel {
  readonly partId: ExosuitPartId;
  readonly root = new THREE.Group();
  /** 본체 바운딩 크기 (m, 도크 슬롯 scale과 같다). */
  readonly size: Vec3Tuple;
  readonly titanium: THREE.MeshStandardMaterial;
  readonly gunmetal: THREE.MeshStandardMaterial;
  readonly brass: THREE.MeshStandardMaterial;
  readonly led: THREE.MeshStandardMaterial;
  readonly glass: THREE.MeshStandardMaterial;
  /** 점퍼 클램프가 무는 황동 통전 단자 2개 (본체 로컬 앵커). */
  readonly terminals: THREE.Object3D[] = [];
  /** 레이캐스트 대상 (본체 표면). */
  readonly pickMeshes: THREE.Mesh[] = [];
  /** 가동 애니메이션 대상: 이름 → 노드. */
  readonly movers = new Map<string, THREE.Object3D>();
  private powerLevel = 0;
  private ledMax = 2.5;

  constructor(partId: ExosuitPartId, size: Vec3Tuple) {
    this.partId = partId;
    this.size = [size[0], size[1], size[2]];
    this.root.name = `RestoredPart_${partId}`;
    this.titanium = new THREE.MeshStandardMaterial({ color: TITANIUM_HEX, metalness: 0.82, roughness: 0.28 });
    this.gunmetal = new THREE.MeshStandardMaterial({ color: '#4C5462', metalness: 0.82, roughness: 0.34 });
    this.brass = new THREE.MeshStandardMaterial({ color: BRASS_HEX, metalness: 0.9, roughness: 0.3 });
    this.led = new THREE.MeshStandardMaterial({ color: '#0B2A2E', emissive: CYAN, emissiveIntensity: 0, roughness: 0.35, metalness: 0.1, toneMapped: false });
    this.glass = new THREE.MeshStandardMaterial({ color: '#16323A', metalness: 0.2, roughness: 0.08, transparent: true, opacity: 0.78, emissive: CYAN, emissiveIntensity: 0 });
  }

  /** 상태 LED 밝기 (0 = 복원 전, 1 = 통전 완료 ledPoweredEmissive). */
  get power(): number {
    return this.powerLevel;
  }

  get ledEmissive(): number {
    return this.led.emissiveIntensity;
  }

  setPower(level01: number, ledPoweredEmissive = this.ledMax): void {
    this.ledMax = ledPoweredEmissive;
    this.powerLevel = Math.max(0, Math.min(1, level01));
    this.led.emissiveIntensity = ledPoweredEmissive * this.powerLevel;
    this.led.color.set(this.powerLevel > 0.02 ? CYAN : '#0B2A2E');
    this.glass.emissiveIntensity = 0.35 * this.powerLevel;
  }

  /** 부위별 가동 애니메이션 (running 0~1: 시운전 진폭). */
  animate(timeSec: number, running: number): void {
    const r = Math.max(0, Math.min(1, running));
    const h = this.size[1];
    switch (this.partId) {
      case 'Legs': {
        // 피스톤 로드 왕복 (허벅지·정강이 엇박자)
        for (const [name, node] of this.movers) {
          if (!name.startsWith('pistonRod')) continue;
          const phase = name.endsWith('B') ? Math.PI : 0;
          node.position.y = (node.userData.restY as number) + Math.sin(timeSec * 9 + phase) * h * 0.045 * r;
        }
        break;
      }
      case 'ChestArmor': {
        const ring = this.movers.get('coreRing');
        if (ring) ring.rotation.z = timeSec * 5.5 * r;
        break;
      }
      case 'OxygenBackpack': {
        const valve = this.movers.get('valveWheel');
        if (valve) valve.rotation.z = timeSec * 6 * r;
        const fins = this.movers.get('fins');
        if (fins) fins.position.y = (fins.userData.restY as number) + Math.sin(timeSec * 22) * 0.002 * r;
        break;
      }
      case 'HelmetVisor': {
        const scan = this.movers.get('scanline');
        if (scan) {
          scan.visible = r > 0.01;
          scan.position.y = (scan.userData.restY as number) + Math.sin(timeSec * 4.2) * h * 0.16;
        }
        break;
      }
      case 'PileBunkerArm': {
        const pile = this.movers.get('pile');
        if (pile) {
          // 말뚝 시운전: 빠르게 튀어나갔다가 천천히 되감김
          const u = (timeSec * 1.6) % 1;
          const stroke = u < 0.18 ? u / 0.18 : 1 - (u - 0.18) / 0.82;
          pile.position.z = (pile.userData.restZ as number) + stroke * this.size[2] * 0.22 * r;
        }
        break;
      }
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
    for (const m of [this.titanium, this.gunmetal, this.brass, this.led, this.glass]) m.dispose();
  }

  // ───────── 조립 도구 (본체 로컬, 단위 m) ─────────

  box(sx: number, sy: number, sz: number, x: number, y: number, z: number, material: THREE.Material, parent: THREE.Object3D = this.root, rot?: readonly [number, number, number]): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
    mesh.position.set(x, y, z);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    parent.add(mesh);
    this.pickMeshes.push(mesh);
    return mesh;
  }

  /** 축(axis) 방향 원기둥. */
  cyl(r0: number, r1: number, length: number, axis: 'x' | 'y' | 'z', x: number, y: number, z: number, material: THREE.Material, parent: THREE.Object3D = this.root, radial = 24): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, length, radial), material);
    mesh.position.set(x, y, z);
    if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    if (axis === 'z') mesh.rotation.x = Math.PI / 2;
    parent.add(mesh);
    this.pickMeshes.push(mesh);
    return mesh;
  }

  terminal(x: number, y: number, z: number, axis: 'x' | 'y' | 'z', parent: THREE.Object3D = this.root): THREE.Object3D {
    const r = Math.min(...this.size) * 0.06;
    const post = this.cyl(r, r, r * 1.6, axis, x, y, z, this.brass, parent, 10);
    const anchor = new THREE.Object3D();
    anchor.name = `Terminal_${this.terminals.length}`;
    post.add(anchor);
    anchor.position.set(0, r * 0.9, 0);
    this.terminals.push(anchor);
    return anchor;
  }
}

/** 부위별 내부 본체를 만든다 (크기 = 도크 슬롯 scale). */
export function buildRestoredPartModel(partId: ExosuitPartId, size: Vec3Tuple): RestoredPartModel {
  const model = new RestoredPartModel(partId, size);
  switch (partId) {
    case 'Legs':
      buildLegs(model);
      break;
    case 'ChestArmor':
      buildChest(model);
      break;
    case 'OxygenBackpack':
      buildBackpack(model);
      break;
    case 'HelmetVisor':
      buildHelmet(model);
      break;
    case 'PileBunkerArm':
      buildPileArm(model);
      break;
  }
  model.setPower(0);
  return model;
}

function buildLegs(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  const legX = w * 0.26;
  const top = h / 2;
  const kneeY = -h * 0.02;
  const ankleY = -h * 0.4;
  // 골반 바 + 황동 단자 (뒤쪽)
  m.box(w * 0.96, h * 0.08, d * 0.5, 0, top - h * 0.04, -d * 0.05, m.gunmetal);
  m.terminal(-w * 0.22, top - h * 0.04, -d * 0.32, 'z');
  m.terminal(w * 0.22, top - h * 0.04, -d * 0.32, 'z');
  for (const side of [-1, 1]) {
    const x = side * legX;
    // 허벅지·정강이 관절 프레임
    m.box(w * 0.24, top - h * 0.08 - kneeY, d * 0.42, x, (top - h * 0.08 + kneeY) / 2, -d * 0.04, m.titanium);
    m.box(w * 0.2, kneeY - ankleY, d * 0.36, x, (kneeY + ankleY) / 2, -d * 0.06, m.titanium);
    m.cyl(d * 0.17, d * 0.17, w * 0.3, 'x', x, kneeY, -d * 0.04, m.gunmetal);
    // 이중 유압 피스톤 실린더 (앞면): 하우징 + 로드
    for (const [seg, y0, y1] of [['A', top - h * 0.12, kneeY + h * 0.04], ['B', kneeY - h * 0.03, ankleY + h * 0.05]] as const) {
      const len = y0 - y1;
      const housing = m.cyl(d * 0.075, d * 0.075, len * 0.58, 'y', x, y0 - len * 0.29, d * 0.25, m.gunmetal);
      housing.name = `pistonHousing${seg}`;
      const rod = m.cyl(d * 0.035, d * 0.035, len * 0.55, 'y', x, y1 + len * 0.27, d * 0.25, m.brass);
      rod.userData.restY = rod.position.y;
      m.movers.set(`pistonRod_${side}_${seg}`, rod);
    }
    // 정강이 앞면 LED 스트립 (정강이 앞면 z = 0.12d 위로 살짝 돌출) + 허벅지 바깥쪽 짧은 표시등
    m.box(w * 0.08, (kneeY - ankleY) * 0.72, d * 0.04, x, (kneeY + ankleY) / 2, d * 0.14, m.led);
    m.box(w * 0.03, (top - h * 0.08 - kneeY) * 0.5, d * 0.16, x + side * w * 0.125, (top - h * 0.08 + kneeY) / 2, -d * 0.04, m.led);
    // 발목 접지 패드
    m.box(w * 0.28, h * 0.07, d * 0.92, x, -h / 2 + h * 0.035, d * 0.02, m.gunmetal);
    m.box(w * 0.26, h * 0.035, d * 0.2, x, -h / 2 + h * 0.07, d * 0.38, m.titanium);
  }
}

function buildChest(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  // 몸통 블록 (뒤가 좁다)
  m.box(w * 0.62, h * 0.86, d * 0.6, 0, -h * 0.02, -d * 0.1, m.gunmetal);
  // 경사진 방열 장갑판 좌우 + 냉각 홈
  for (const side of [-1, 1]) {
    const plate = m.box(w * 0.36, h * 0.8, d * 0.12, side * w * 0.3, 0, d * 0.24, m.titanium, m.root, [0, -side * 0.42, side * 0.08]);
    plate.name = 'SlopedArmorPlate';
    for (let k = 0; k < 4; k++) m.box(w * 0.3, h * 0.018, d * 0.02, side * w * 0.31, h * (0.24 - k * 0.12), d * 0.31 - Math.abs(side) * d * 0.01, m.gunmetal, m.root, [0, -side * 0.42, 0]);
    // 어깨 블록
    m.box(w * 0.2, h * 0.18, d * 0.62, side * w * 0.4, h * 0.38, -d * 0.04, m.titanium);
    m.box(w * 0.02, h * 0.5, d * 0.04, side * w * 0.47, -h * 0.05, d * 0.18, m.led);
  }
  // 중앙 원형 코어 하우징: 하우징 원통 + 회전 링 + 유리 코어
  const coreR = Math.min(w, h) * 0.17;
  m.cyl(coreR * 1.35, coreR * 1.45, d * 0.2, 'z', 0, h * 0.04, d * 0.36, m.gunmetal, m.root, 24);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(coreR * 1.12, coreR * 0.14, 8, 28), m.brass);
  ring.position.set(0, h * 0.04, d * 0.47);
  m.root.add(ring);
  m.pickMeshes.push(ring);
  m.movers.set('coreRing', ring);
  for (let k = 0; k < 6; k++) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(coreR * 0.2, coreR * 0.35, coreR * 0.12), m.brass);
    const a = (k / 6) * Math.PI * 2;
    tooth.position.set(Math.cos(a) * coreR * 1.12, Math.sin(a) * coreR * 1.12, 0);
    tooth.rotation.z = a;
    ring.add(tooth);
  }
  m.cyl(coreR, coreR, d * 0.04, 'z', 0, h * 0.04, d * 0.48, m.glass, m.root, 24);
  m.cyl(coreR * 0.55, coreR * 0.55, d * 0.05, 'z', 0, h * 0.04, d * 0.485, m.led, m.root, 18);
  // 황동 단자 (어깨 위)
  m.terminal(-w * 0.4, h * 0.48, -d * 0.04, 'y');
  m.terminal(w * 0.4, h * 0.48, -d * 0.04, 'y');
}

function buildBackpack(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  // 중앙 프레임 판 + 등 고정 브래킷
  m.box(w * 0.42, h * 0.84, d * 0.5, 0, -h * 0.04, -d * 0.12, m.gunmetal);
  m.box(w * 0.9, h * 0.06, d * 0.4, 0, -h * 0.42, -d * 0.08, m.titanium);
  // 쌍둥이 고압 냉각 탱크 (캡슐)
  for (const side of [-1, 1]) {
    const r = Math.min(w * 0.2, d * 0.46);
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(r, h * 0.62 - r * 2, 6, 16), m.titanium);
    tank.position.set(side * w * 0.28, -h * 0.04, d * 0.04);
    m.root.add(tank);
    m.pickMeshes.push(tank);
    // 탱크 띠 + 압력 LED 게이지
    for (const y of [h * 0.18, -h * 0.24]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, r * 0.08, 6, 18), m.brass);
      band.rotation.x = Math.PI / 2;
      band.position.set(side * w * 0.28, y, d * 0.04);
      m.root.add(band);
    }
    m.box(w * 0.03, h * 0.36, d * 0.03, side * w * 0.28, -h * 0.03, d * 0.04 + r * 1.0, m.led);
  }
  // 상단 방열 핀 배열
  const fins = new THREE.Group();
  fins.position.set(0, h * 0.42, -d * 0.06);
  fins.userData.restY = fins.position.y;
  m.root.add(fins);
  m.movers.set('fins', fins);
  const finCount = 9;
  for (let k = 0; k < finCount; k++) m.box(w * 0.012, h * 0.12, d * 0.6, -w * 0.38 + (k * w * 0.76) / (finCount - 1), 0, 0, m.gunmetal, fins);
  // 밸브 배관 + 밸브 휠
  m.cyl(d * 0.05, d * 0.05, w * 0.6, 'x', 0, h * 0.26, d * 0.18, m.brass);
  const valve = new THREE.Mesh(new THREE.TorusGeometry(d * 0.13, d * 0.025, 6, 16), m.brass);
  valve.position.set(0, h * 0.26, d * 0.28);
  for (let k = 0; k < 3; k++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(d * 0.25, d * 0.02, d * 0.02), m.brass);
    spoke.rotation.z = (k / 3) * Math.PI;
    valve.add(spoke);
  }
  m.root.add(valve);
  m.movers.set('valveWheel', valve);
  m.terminal(-w * 0.12, -h * 0.42, d * 0.12, 'z');
  m.terminal(w * 0.12, -h * 0.42, d * 0.12, 'z');
}

function buildHelmet(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  // 헬멧 쉘 (뒤·위를 감싸는 타원 구)
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 20), m.titanium);
  shell.scale.set(w * 0.94, h * 0.86, d * 0.9);
  shell.position.set(0, h * 0.04, -d * 0.03);
  m.root.add(shell);
  m.pickMeshes.push(shell);
  // 곡면 강화 바이저 창 (앞쪽 부분 구면 유리). SphereGeometry의 경도 φ = π/2가 정면(+z)이다.
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 14, Math.PI / 2 - Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.3, Math.PI * 0.32), m.glass);
  visor.scale.set(w * 1.0, h * 0.92, d * 0.98);
  visor.position.set(0, h * 0.04, 0);
  m.root.add(visor);
  m.pickMeshes.push(visor);
  // 바이저 위·아래 테두리 (청록 LED 곡선 튜브)
  for (const theta of [Math.PI * 0.3, Math.PI * 0.62]) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 16; k++) {
      const phi = -Math.PI * 0.32 + (k / 16) * Math.PI * 0.64;
      const ring = Math.sin(theta) * 0.5;
      pts.push(new THREE.Vector3(Math.sin(phi) * ring * w * 1.02, Math.cos(theta) * 0.5 * h * 0.92 + h * 0.04, Math.cos(phi) * ring * d * 1.0));
    }
    const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, Math.min(w, h) * 0.014, 6, false), m.led);
    m.root.add(rim);
  }
  // 바이저 청록 스캔라인 (통전 시 위아래로 훑는다)
  const scan = new THREE.Mesh(new THREE.BoxGeometry(w * 0.6, h * 0.015, d * 0.02), m.led);
  scan.position.set(0, h * 0.06, d * 0.47);
  scan.userData.restY = scan.position.y;
  scan.visible = false;
  m.root.add(scan);
  m.movers.set('scanline', scan);
  // 측면 통신 안테나
  for (const side of [-1, 1]) {
    m.cyl(w * 0.06, w * 0.07, w * 0.08, 'x', side * w * 0.47, h * 0.04, -d * 0.06, m.gunmetal);
    m.cyl(w * 0.008, w * 0.012, h * 0.32, 'y', side * w * 0.49, h * 0.24, -d * 0.12, m.titanium, m.root, 6);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(w * 0.022, 8, 6), m.led);
    tip.position.set(side * w * 0.49, h * 0.41, -d * 0.12);
    m.root.add(tip);
  }
  // 목 링 + 황동 단자 (뒤)
  const neck = new THREE.Mesh(new THREE.TorusGeometry(Math.min(w, d) * 0.34, h * 0.04, 8, 24), m.gunmetal);
  neck.rotation.x = Math.PI / 2;
  neck.position.set(0, -h * 0.44, -d * 0.02);
  m.root.add(neck);
  m.pickMeshes.push(neck);
  m.terminal(-w * 0.14, -h * 0.4, -d * 0.4, 'z');
  m.terminal(w * 0.14, -h * 0.4, -d * 0.4, 'z');
}

function buildPileArm(m: RestoredPartModel): void {
  const [w, h, d] = m.size;
  // 어깨 마운트 + 위팔 프레임 (위쪽, 뒤로 치우침)
  m.box(w * 0.98, h * 0.12, d * 0.46, 0, h * 0.44, -d * 0.22, m.gunmetal);
  m.box(w * 0.7, h * 0.4, d * 0.3, 0, h * 0.2, -d * 0.24, m.titanium);
  m.cyl(w * 0.07, w * 0.07, h * 0.36, 'y', -w * 0.42, h * 0.2, -d * 0.24, m.brass, m.root, 8);
  m.cyl(w * 0.3, w * 0.3, w * 0.96, 'x', 0, -h * 0.02, -d * 0.2, m.gunmetal);
  // 팔뚝 중공업 건틀릿 (아래쪽, 앞으로 뻗음)
  m.box(w * 0.96, h * 0.36, d * 0.62, 0, -h * 0.24, -d * 0.04, m.titanium);
  for (let k = 0; k < 3; k++) m.box(w * 1.0, h * 0.03, d * 0.5, 0, -h * (0.12 + k * 0.1), -d * 0.02, m.gunmetal);
  // 전방 돌출 강철 파일 배럴 (건틀릿 아래) + 왕복 말뚝
  const barrelR = Math.min(w, h) * 0.2;
  m.cyl(barrelR, barrelR * 1.08, d * 0.55, 'z', 0, -h * 0.38, d * 0.16, m.gunmetal, m.root, 16);
  for (const z of [d * 0.02, d * 0.3]) m.cyl(barrelR * 1.2, barrelR * 1.2, d * 0.04, 'z', 0, -h * 0.38, z, m.brass, m.root, 16);
  const pile = new THREE.Group();
  pile.position.set(0, -h * 0.38, d * 0.3);
  pile.userData.restZ = pile.position.z;
  m.root.add(pile);
  m.movers.set('pile', pile);
  const shaft = m.cyl(barrelR * 0.55, barrelR * 0.55, d * 0.36, 'z', 0, 0, 0, m.titanium, pile, 12);
  shaft.name = 'PileShaft';
  const tip = new THREE.Mesh(new THREE.ConeGeometry(barrelR * 0.55, d * 0.1, 12), m.titanium);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = d * 0.23;
  pile.add(tip);
  m.box(w * 0.04, h * 0.02, d * 0.42, w * 0.2, -h * 0.29, d * 0.1, m.led);
  m.box(w * 0.04, h * 0.02, d * 0.42, -w * 0.2, -h * 0.29, d * 0.1, m.led);
  m.terminal(-w * 0.3, h * 0.5, -d * 0.36, 'y');
  m.terminal(w * 0.3, h * 0.5, -d * 0.36, 'y');
}

/** 결정적 의사난수 (파츠마다 같은 껍질 모양). */
export function partSeed(partId: ExosuitPartId): number {
  let h = 2166136261;
  for (let i = 0; i < partId.length; i++) h = Math.imul(h ^ partId.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 본체 바운딩 타원체 표면에 화산암 껍질 청크를 피보나치 구면 분포로 배치한다.
 * 청크 로컬 +z = 타원체 바깥 법선. 청크는 본체 좌표(같은 부모)에 붙는다.
 */
export function buildCrustChunks(model: RestoredPartModel, bench: RestorationBenchConfig): VolcanicCrustChunk[] {
  const n = bench.crustChunkCount;
  const rand = rng32(partSeed(model.partId));
  const a = (model.size[0] / 2) * bench.crustShellInflate;
  const b = (model.size[1] / 2) * bench.crustShellInflate;
  const c = (model.size[2] / 2) * bench.crustShellInflate;
  const radius = evaluateCrustChunkRadius(a, b, c, n, bench.crustCoverageScale, bench.crustCapMinY);
  const chunks: VolcanicCrustChunk[] = [];
  fibonacciSpherePoints(n, bench.crustCapMinY).forEach(([ux, uy, uz], i) => {
    const anchor = new THREE.Vector3(ux * a, uy * b, uz * c);
    const normal = new THREE.Vector3(ux / a, uy / b, uz / c).normalize();
    const shade = new THREE.Color('#3D3A36').lerp(new THREE.Color('#5A5650'), rand());
    chunks.push(new VolcanicCrustChunk({
      index: i,
      anchor,
      normal,
      radius: radius * (0.86 + rand() * 0.28),
      thickness: bench.crustThicknessRatio,
      color: shade,
      rand,
    }));
  });
  return chunks;
}
