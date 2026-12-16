import * as THREE from 'three';
import type { RandomSource } from '../../Core/Formulas/SeededRandom.ts';

/**
 * 파괴 노드의 절차적 형상. 같은 형상을 화면(메시)과 물리(볼록 껍질 콜라이더)가 함께 쓴다.
 * 모든 좌표는 노드 바닥 중심이 원점인 미터 단위.
 */

export type NodeShapeKind = 'blister' | 'debris' | 'obsidian' | 'crystal' | 'vent' | 'petrified';

export function shapeKindForType(nodeTypeId: string): NodeShapeKind {
  if (nodeTypeId.includes('obsidian')) return 'obsidian';
  if (nodeTypeId.includes('debris')) return 'debris';
  if (nodeTypeId.includes('crystal')) return 'crystal';
  if (nodeTypeId.includes('vent')) return 'vent';
  if (nodeTypeId.includes('petrified')) return 'petrified';
  return 'blister';
}

/** 형상 종류별 몸체 메시 (콜라이더 볼록 껍질도 같은 점을 쓴다). */
export function buildNodeGeometry(shape: NodeShapeKind, radius: number, height: number, rng: RandomSource): THREE.BufferGeometry {
  switch (shape) {
    case 'debris':
      return buildDebrisGeometry(radius, height, rng);
    case 'obsidian':
      return buildBlisterGeometry(radius, height, rng, 0.11);
    case 'crystal':
      // 결정 가시는 장식, 몸체는 낮고 거친 현무암 받침
      return buildBlisterGeometry(radius, height * 0.55, rng, 0.16);
    case 'vent':
      // 납작한 분기공 둔덕 (꼭대기 구멍은 장식)
      return buildBlisterGeometry(radius, height, rng, 0.05);
    case 'petrified':
      // 굵게 울퉁불퉁한 용암 껍질 (청록 코어 이음새는 PetrifiedPartNode 장식)
      return buildBlisterGeometry(radius, height, rng, 0.17);
    default:
      return buildBlisterGeometry(radius, height, rng, 0.07);
  }
}

/** 용암 기포: 납작한 반구 + 표면 울퉁불퉁 (바닥 테두리는 지면에 붙은 채 유지). */
export function buildBlisterGeometry(radius: number, height: number, rng: RandomSource, lumpiness = 0.07): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 30, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const phase = [rng() * 10, rng() * 10, rng() * 10];
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const up = v.y; // 0(테두리) ~ 1(꼭대기)
    const n =
      Math.sin(v.x * 5.1 + phase[0]) * Math.cos(v.z * 4.3 + phase[1]) * 0.6 +
      Math.sin((v.x + v.z) * 9.7 + phase[2]) * 0.4;
    const bump = 1 + n * lumpiness * Math.sin(up * Math.PI * 0.95);
    pos.setXYZ(i, v.x * radius * bump, v.y * height * (1 + n * lumpiness * 0.5 * up), v.z * radius * bump);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 재에 묻힌 잔해: 찌그러진 덩어리, 아랫부분이 재에 살짝 묻힘. */
export function buildDebrisGeometry(radius: number, height: number, rng: RandomSource): THREE.BufferGeometry {
  // IcosahedronGeometry는 이미 비색인(면마다 꼭짓점 따로) 형태라 각진 면 셰이딩이 그대로 나온다
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const offsets = new Map<string, number>();
  const v = new THREE.Vector3();
  const embed = height * 0.14;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // 같은 꼭짓점은 같은 변위 (면이 찢어지지 않게)
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    let k = offsets.get(key);
    if (k === undefined) {
      k = 0.78 + rng() * 0.36;
      offsets.set(key, k);
    }
    const y = v.y * k;
    // y ∈ [−1, 1] → [−embed, height]: 바닥 embed만큼 재 속에 묻힌다
    const yOut = ((Math.min(1, Math.max(-1, y)) + 1) / 2) * (height + embed) - embed;
    pos.setXYZ(i, v.x * k * radius, yOut, v.z * k * radius * 0.85);
  }
  geo.computeVertexNormals();
  return geo;
}

/** 볼록 껍질용 점 목록 (Rapier convexHull 입력). */
export function hullPoints(geometry: THREE.BufferGeometry, clampMinY = -Infinity): Float32Array {
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  const out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    out[i * 3] = pos.getX(i);
    out[i * 3 + 1] = Math.max(clampMinY, pos.getY(i));
    out[i * 3 + 2] = pos.getZ(i);
  }
  return out;
}

/** 파편 원형: 무작위 볼록 다면체 (한 변 약 1). ConvexGeometry와 콜라이더가 같은 점을 쓴다. */
export function buildShardPrototypePoints(rng: RandomSource, pointCount = 9): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  // 납작하게 깨진 껍질 조각 느낌: 한 축을 얇게
  const thin = 0.35 + rng() * 0.25;
  for (let i = 0; i < pointCount; i++) {
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(2 * rng() - 1);
    const r = 0.35 + rng() * 0.25;
    points.push(new THREE.Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi) * thin, r * Math.sin(phi) * Math.sin(theta)));
  }
  return points;
}
