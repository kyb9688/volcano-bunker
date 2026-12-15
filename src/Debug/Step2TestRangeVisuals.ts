import * as THREE from 'three';
import { createTokenMaterial } from '../Data/VisualTokens/TokenMaterials.ts';
import { VolcanicPaletteTokens } from '../Data/VisualTokens/VolcanicPaletteTokens.ts';
import { BUNKER_HATCH_POSITION, TEST_RANGE_LAYOUT, rampPose } from './Step2TestRange.ts';

export interface TestRangeVisuals {
  readonly root: THREE.Group;
  /** 안테나 유도등 점멸 등 시간 연출. */
  update(timeSec: number): void;
}

/**
 * 시험장 화면 구성 (브라우저 전용: 캔버스 텍스처 사용).
 * 0.8m 낮은 시점에서도 방향을 잃지 않도록 벙커 유도 안테나(점멸 적색등), 매몰 송전탑, 화산 능선을 지평선 위에 둔다.
 */
export function buildTestRangeVisuals(): TestRangeVisuals {
  const root = new THREE.Group();
  root.name = 'Step2TestRange';

  // ── 화산재 지면: 밝은 아이보리 + 절차적 재 질감 (이동감 확보) ──
  const ashTexture = createAshTexture();
  ashTexture.wrapS = ashTexture.wrapT = THREE.RepeatWrapping;
  ashTexture.repeat.set(90, 90);
  ashTexture.colorSpace = THREE.SRGBColorSpace;
  const groundMaterial = createTokenMaterial('AshTerrainLight', { colorT: 0.85, surfaceT: 0.6 });
  groundMaterial.map = ashTexture;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), groundMaterial);
  ground.name = 'AshGround';
  root.add(ground);

  // ── 구 문명 바닥 판재 단차 (슬레이트 + 노란 안전선) ──
  const slate = createTokenMaterial('ExposedCivilizationFloor', { surfaceT: 0.4 });
  const stripe = createTokenMaterial('SafetyStripeYellow');
  const debrisMaterial = new THREE.MeshStandardMaterial({ color: '#6E6A64', roughness: 0.9, metalness: 0.15 });
  for (const s of TEST_RANGE_LAYOUT.steps) {
    const material = s.kind === 'debris' ? debrisMaterial : slate;
    const box = new THREE.Mesh(new THREE.BoxGeometry(s.width, s.height, s.depth), material);
    box.position.set(s.x, s.height / 2, s.z);
    box.name = s.id;
    root.add(box);
    if (s.kind !== 'debris') {
      // 앞 모서리 노란 안전선
      const edge = new THREE.Mesh(new THREE.BoxGeometry(s.width, 0.012, 0.12), stripe);
      edge.position.set(s.x, s.height + 0.006, s.z + s.depth / 2 - 0.06);
      root.add(edge);
      root.add(makeLabel(`${Math.round(s.height * 100)}cm`, s.x, s.height + 0.5, s.z + s.depth / 2));
    }
  }
  for (const r of TEST_RANGE_LAYOUT.ramps) {
    const pose = rampPose(r);
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(r.width, pose.thickness, r.length), slate);
    ramp.position.set(pose.center.x, pose.center.y, pose.center.z);
    ramp.quaternion.set(pose.quaternion.x, pose.quaternion.y, pose.quaternion.z, pose.quaternion.w);
    ramp.name = r.id;
    root.add(ramp);
    root.add(makeLabel(`${r.angleDeg}°`, r.x, 1.0, r.zStart + 0.3));
  }

  // ── 바닥 용암 기포 자리표시 (Step 3에서 파괴 오브젝트로 교체) ──
  const crust = new THREE.MeshStandardMaterial({ color: '#8F8A82', roughness: 0.92 });
  const crack = createTokenMaterial('HeatDangerOrange', { colorT: 0.2, emissiveIntensity: 1.0 });
  for (const d of TEST_RANGE_LAYOUT.domes) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(d.radius, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), crust);
    dome.position.set(d.x, 0, d.z);
    root.add(dome);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(d.radius * 0.55, 0.018, 6, 24), crack);
    seam.rotation.x = -Math.PI / 2;
    seam.position.set(d.x, d.radius * 0.82, d.z);
    root.add(seam);
  }

  // ── 거리 표지 (10m 간격, 노랑·슬레이트 줄무늬 기둥) ──
  for (let m = 10; m <= 60; m += 10) {
    const post = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.12), i % 2 === 0 ? stripe : slate);
      seg.position.y = 0.1 + i * 0.2;
      post.add(seg);
    }
    post.position.set(-2.4, 0, -m);
    root.add(post, makeLabel(`${m}m`, -2.4, 1.5, -m));
  }

  // ── 벙커 + 귀환 해치 ──
  const concrete = new THREE.MeshStandardMaterial({ color: '#9C978F', roughness: 0.85, metalness: 0.05 });
  const bunker = new THREE.Mesh(new THREE.BoxGeometry(12, 4, 6), concrete);
  bunker.position.set(0, 2, 4);
  root.add(bunker);
  const hatchFrame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.3, 0.3), slate);
  hatchFrame.position.set(BUNKER_HATCH_POSITION.x, 0.65, 1.0);
  root.add(hatchFrame);
  const hatchLed = createTokenMaterial('RestorationCyan');
  const hatchStrip = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.05, 0.05), hatchLed);
  hatchStrip.position.set(BUNKER_HATCH_POSITION.x, 1.32, 0.84);
  root.add(hatchStrip);
  for (const x of [-1.35, 1.35]) {
    const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.3, 0.32), stripe);
    sideStripe.position.set(x, 0.65, 1.0);
    root.add(sideStripe);
  }

  // ── 대형 유도 안테나 + 점멸 적색 유도등 ──
  const mastMaterial = new THREE.MeshStandardMaterial({ color: '#4A4F57', roughness: 0.6, metalness: 0.6 });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 16, 10), mastMaterial);
  mast.position.set(4, 8, 4);
  root.add(mast);
  for (let i = 1; i <= 3; i++) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.2 - i * 0.4, 0.08, 0.08), mastMaterial);
    arm.position.set(4, 4 + i * 3.4, 4);
    root.add(arm);
  }
  const beaconMaterial = createTokenMaterial('HeatDangerOrange', { colorT: 0, emissiveIntensity: 1.0 });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), beaconMaterial);
  beacon.position.set(4, 16.3, 4);
  root.add(beacon);
  const beaconLight = new THREE.PointLight(VolcanicPaletteTokens.HeatDangerOrange.hex.min, 0, 40, 2);
  beaconLight.position.copy(beacon.position);
  root.add(beaconLight);

  // ── 멀리 매몰 송전탑 실루엣 ──
  root.add(makeTransmissionTower(-38, -120, 30), makeTransmissionTower(26, -175, 34));

  // ── 화산 능선 (지평선) ──
  const ridgeMaterial = new THREE.MeshStandardMaterial({ color: '#857F77', roughness: 1, flatShading: true });
  const ridges: Array<[number, number, number, number]> = [
    [-160, -360, 150, 70],
    [-40, -420, 210, 110],
    [110, -380, 170, 80],
    [240, -330, 120, 55],
  ];
  for (const [x, z, radius, height] of ridges) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 9, 1), ridgeMaterial);
    cone.position.set(x, height / 2 - 2, z);
    cone.rotation.y = x * 0.01;
    root.add(cone);
  }
  // 분화구 열기 (능선 꼭대기 주황 빛)
  const vent = new THREE.Mesh(new THREE.SphereGeometry(9, 12, 8), createTokenMaterial('HeatDangerOrange', { colorT: 0.6, emissiveIntensity: 1.0 }));
  vent.position.set(-40, 106, -420);
  vent.scale.set(1.6, 0.35, 1);
  root.add(vent);

  return {
    root,
    update(timeSec: number) {
      // 1Hz 점멸 (켜짐 40%)
      const on = timeSec % 1 < 0.4;
      beaconMaterial.emissiveIntensity = on ? 1.0 : 0.08;
      beaconLight.intensity = on ? 30 : 0;
    },
  };
}

function makeTransmissionTower(x: number, z: number, height: number): THREE.Group {
  const tower = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: '#4E535B', roughness: 0.7, metalness: 0.5 });
  const legSpread = height * 0.16;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, height, 0.35), material);
    leg.position.set((sx * legSpread) / 2, height / 2, (sz * legSpread) / 2);
    leg.rotation.set(sz * 0.08, 0, -sx * 0.08);
    tower.add(leg);
  }
  for (const [y, w] of [[height * 0.62, height * 0.55], [height * 0.82, height * 0.42], [height * 0.97, height * 0.3]] as const) {
    const crossArm = new THREE.Mesh(new THREE.BoxGeometry(w, 0.4, 0.4), material);
    crossArm.position.y = y;
    tower.add(crossArm);
  }
  // 화산재에 반쯤 묻혀 기울어진 탑
  tower.position.set(x, -height * 0.18, z);
  tower.rotation.z = 0.12;
  return tower;
}

function makeLabel(text: string, x: number, y: number, z: number): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(43,47,54,0.8)';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = VolcanicPaletteTokens.SafetyStripeYellow.hex.min;
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 90);
  ctx.fillStyle = '#F0F8FF';
  ctx.font = 'bold 56px Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 52);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture }));
  sprite.scale.set(0.9, 0.34, 1);
  sprite.position.set(x, y, z);
  return sprite;
}

/** 시멘트 가루 같은 화산재 질감: 밝은 바탕 위 옅은 얼룩·알갱이 (128px 반복 타일). */
function createAshTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  let seed = 1337;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const g = 228 + Math.floor(rand() * 22);
    ctx.fillStyle = `rgba(${g},${g - 3},${g - 8},0.55)`;
    ctx.beginPath();
    ctx.ellipse(rand() * size, rand() * size, 6 + rand() * 18, 4 + rand() * 12, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 900; i++) {
    const g = 200 + Math.floor(rand() * 55);
    ctx.fillStyle = `rgb(${g},${g - 2},${g - 6})`;
    ctx.fillRect(Math.floor(rand() * size), Math.floor(rand() * size), 1, 1);
  }
  return new THREE.CanvasTexture(canvas);
}
