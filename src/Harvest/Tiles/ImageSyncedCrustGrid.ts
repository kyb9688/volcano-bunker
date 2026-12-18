import * as THREE from 'three';
import type { LavaCrustCellTemplate, LavaCrustSubShard } from '../../Data/Configs/LavaCrustCellsConfig.ts';
import { insetPolygon, polygonArea } from '../../World/Terrain/CrustTileLayout.ts';
import type { CrustTilePlacement } from '../../World/Terrain/CrustTileLayout.ts';

/** 하위 조각 하나의 로컬 윤곽 (돌 중심 기준 x, z m). */
export interface ShardLocalShape {
  /** 바깥 변은 돌 틈(seamGap), 절단 변은 실금(cutGap/2)만큼 줄인 다각형. */
  readonly polygon: number[];
  /** 넓이 무게중심 (로컬 x, z). */
  readonly centroid: readonly [number, number];
  /** 돌 원래 윤곽 (줄이지 않음, 절단면 판정용). */
  readonly stoneOutline: number[];
}

/**
 * 템플릿 uv 조각 → 돌 로컬 다각형. 로컬 (x, z) = ((u − uc)·P, −(v − vc)·P) (돌 윗면 UV와 같은 변환).
 * 돌 윤곽 위의 변은 seamGap(이웃 돌과의 틈), 안쪽 절단 변은 cutGap/2만 줄여 조각끼리 실금 하나로 맞물리게 한다.
 */
export function shardLocalShape(template: LavaCrustCellTemplate, shard: LavaCrustSubShard, patchSizeMeters: number, seamGapMeters: number, cutGapMeters: number): ShardLocalShape {
  const [uc, vc] = template.uvCenter;
  const P = patchSizeMeters;
  const toLocal = (pts: readonly (readonly [number, number])[]): number[] => pts.flatMap(([u, v]) => [(u - uc) * P, -(v - vc) * P]);
  const stoneOutline = toLocal(template.uvVertices);
  const raw = toLocal(shard.uvVertices);
  const n = raw.length / 2;
  const gaps: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const mx = (raw[i * 2] + raw[j * 2]) * 0.5;
    const mz = (raw[i * 2 + 1] + raw[j * 2 + 1]) * 0.5;
    gaps.push(distanceToOutline(mx, mz, stoneOutline) > 2e-3 ? cutGapMeters * 0.5 : seamGapMeters);
  }
  const polygon = insetPolygonVariable(raw, gaps);
  return { polygon, centroid: polygonCentroid(polygon), stoneOutline };
}

export interface ShardGeometryOptions {
  readonly patchSizeMeters: number;
  readonly sinkMeters: number;
  readonly bevelThicknessMeters: number;
  readonly bevelSizeMeters: number;
  readonly sideUvCenter: readonly [number, number];
}

/**
 * 하위 조각 하나를 THREE.ExtrudeGeometry로 압출 (돌 로컬 좌표, y = 0이 흙 바닥).
 * 윗면은 베벨 1단(bevelThickness·bevelSize, bevelSegments 1) 뒤 원본 (u, v) 100% 일치, 옆면·절단면은 이미지 속 어두운 현무암 속살 영역.
 * 셰이더 속성: aDamage(정규화 단계 s), aHitPointLocal(최초 타격점 로컬 x, z), aStone(반경·시드·명도·단서), aFace(윗면 1/옆면 0, 절단면 1/0, 높이 비율).
 */
export function buildShardGeometry(shape: ShardLocalShape, placement: CrustTilePlacement, template: LavaCrustCellTemplate, o: ShardGeometryOptions): THREE.BufferGeometry {
  const height = placement.heightMeters;
  const bt = Math.min(o.bevelThicknessMeters, height * 0.4);
  const inner = insetPolygon(shape.polygon, o.bevelSizeMeters);
  // shape 좌표 (x, y) = (로컬 x, −로컬 z): rotateX(−90°)가 (x, y, z) → (x, z, −y)로 돌려 압출축이 위(+y)가 된다
  const contour = Array.from({ length: inner.length / 2 }, (_, i) => new THREE.Vector2(inner[i * 2], -inner[i * 2 + 1]));
  const depth = Math.max(0.005, height + o.sinkMeters - 2 * bt);
  const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(contour), {
    depth,
    bevelEnabled: true,
    bevelThickness: bt,
    bevelSize: o.bevelSizeMeters,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -o.sinkMeters + bt, 0);
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const nor = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const count = pos.count;
  const uv = new Float32Array(count * 2);
  const face = new Float32Array(count * 3);
  const P = o.patchSizeMeters;
  const [uc, vc] = template.uvCenter;
  const [su, sv] = o.sideUvCenter;
  const bottom = -o.sinkMeters;
  for (let t = 0; t < count; t += 3) {
    // 삼각형 단위: 위를 보면 윗면(이미지 uv), 아니면 옆면; 옆면 중 돌 원래 윤곽에서 떨어진 면 = 절단면(쪼개진 단면)
    const ny = (nor.getY(t) + nor.getY(t + 1) + nor.getY(t + 2)) / 3;
    const top = ny > 0.35 ? 1 : 0;
    const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
    const cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
    // 바깥 옆면은 돌 틈(seamGap 6mm)만큼 원래 윤곽에서 떨어져 있으므로, 그보다 충분히 안쪽(12mm 초과)만 절단면
    const cut = !top && distanceToOutline(cx, cz, shape.stoneOutline) > 0.012 ? 1 : 0;
    for (let k = t; k < t + 3; k++) {
      const x = pos.getX(k);
      const y = pos.getY(k);
      const z = pos.getZ(k);
      if (top) {
        uv[k * 2] = uc + x / P;
        uv[k * 2 + 1] = vc - z / P;
      } else {
        uv[k * 2] = su + (((((x * 0.7 + z * 0.3) / P) % 0.06) + 0.06) % 0.06) - 0.03;
        uv[k * 2 + 1] = sv - (height - y) / P;
      }
      face[k * 3] = top;
      face[k * 3 + 1] = cut;
      face[k * 3 + 2] = Math.min(1, Math.max(0, (y - bottom) / (height - bottom)));
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('aFace', new THREE.BufferAttribute(face, 3));
  geometry.setAttribute('aDamage', new THREE.BufferAttribute(new Float32Array(count), 1));
  geometry.setAttribute('aHitPointLocal', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setAttribute('aStone', new THREE.BufferAttribute(new Float32Array(count * 4), 4));
  geometry.computeBoundingSphere();
  return geometry;
}

/** 점에서 닫힌 다각형 윤곽(x, z 쌍)까지 최단 거리. */
export function distanceToOutline(x: number, z: number, poly: readonly number[]): number {
  const n = poly.length / 2;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = poly[i * 2];
    const az = poly[i * 2 + 1];
    const ex = poly[j * 2] - ax;
    const ez = poly[j * 2 + 1] - az;
    const s = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / Math.max(1e-12, ex * ex + ez * ez)));
    best = Math.min(best, Math.hypot(ax + ex * s - x, az + ez * s - z));
  }
  return best;
}

export function polygonCentroid(poly: readonly number[]): [number, number] {
  const n = poly.length / 2;
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const c = poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1];
    a += c;
    cx += (poly[i * 2] + poly[j * 2]) * c;
    cz += (poly[i * 2 + 1] + poly[j * 2 + 1]) * c;
  }
  if (Math.abs(a) < 1e-12) return [poly[0], poly[1]];
  return [cx / (3 * a), cz / (3 * a)];
}

/** 변마다 다른 거리로 안쪽으로 미는 insetPolygon (바깥 변 = 돌 틈, 절단 변 = 실금). */
function insetPolygonVariable(poly: readonly number[], gaps: readonly number[]): number[] {
  const n = poly.length / 2;
  const sign = polygonArea(poly) >= 0 ? 1 : -1;
  const lines = Array.from({ length: n }, (_, i) => {
    const ax = poly[i * 2];
    const az = poly[i * 2 + 1];
    let dx = poly[((i + 1) % n) * 2] - ax;
    let dz = poly[((i + 1) % n) * 2 + 1] - az;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    return { px: ax - dz * gaps[i] * sign, pz: az + dx * gaps[i] * sign, dx, dz };
  });
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const L1 = lines[(i - 1 + n) % n];
    const L2 = lines[i];
    const den = L1.dx * L2.dz - L1.dz * L2.dx;
    if (Math.abs(den) < 1e-3) {
      out.push(L2.px, L2.pz);
      continue;
    }
    const t = ((L2.px - L1.px) * L2.dz - (L2.pz - L1.pz) * L2.dx) / den;
    let x = L1.px + L1.dx * t;
    let z = L1.pz + L1.dz * t;
    const d = Math.max(gaps[i], gaps[(i - 1 + n) % n]);
    const ox = poly[i * 2];
    const oz = poly[i * 2 + 1];
    const m = Math.hypot(x - ox, z - oz);
    if (m > 3 * d && m > 0) {
      x = ox + ((x - ox) * 3 * d) / m;
      z = oz + ((z - oz) * 3 * d) / m;
    }
    out.push(x, z);
  }
  return out;
}

export interface StoneGeometryOptions {
  /** 패치 한 장(UV 0~1)의 월드 크기. */
  readonly patchSizeMeters: number;
  /** 흙 아래로 묻는 깊이 (옆면이 흙과 틈 없이 닿게). */
  readonly sinkMeters: number;
  readonly bevelThicknessMeters: number;
  readonly bevelSizeMeters: number;
  /** 옆면(단면)에 쓰는 이미지 속 현무암 속살 영역의 중심 uv. */
  readonly sideUvCenter: readonly [number, number];
}

export interface StoneGeometryInput {
  readonly placement: CrustTilePlacement;
  /** 전역 돌 번호 (데이터 텍스처 texel). */
  readonly cell: number;
}

interface TemplateCap {
  /** 베벨만큼 줄인 윗면 다각형 (로컬 x, z). */
  readonly inner: number[];
  /** 윗면 삼각형 (inner 꼭짓점 번호). */
  readonly triangles: number[];
  /** 꼭짓점별 바깥 법선 (x, z). */
  readonly normals: number[];
}

/**
 * 이미지 동기 돌 격자의 화면 메시: 돌 여러 개를 한 BufferGeometry로 합친다 (월드 좌표, 공간 청크 하나).
 * 돌 하나 = 이미지 속 그 돌 윤곽 그대로 돌출(Extrude):
 *   윗면(베벨만큼 줄인 다각형, 이미지 UV) → 1단 베벨(bevelSize 안쪽 → 바깥, bevelThickness 아래) → 옆면(흙 아래 sink까지, 어두운 속살 UV).
 * 아랫면은 흙 속이라 만들지 않는다. 윗면 UV = 원본 (u, v) 그대로라 돌을 붙여 놓으면 이미지가 끊김 없이 이어진다.
 * 템플릿(같은 돌 모양)마다 삼각분할·법선은 한 번만 계산해 재사용한다.
 * 속성: aCell(돌 번호), aLocal.x = 테두리 정도(윗면 0.85 → 베벨 바깥 1), aLocal.y = 윗면·베벨 1 / 옆면 0.45 → 0.
 */
export class ImageSyncedCrustGrid {
  private readonly caps = new Map<number, TemplateCap>();
  private readonly o: StoneGeometryOptions;

  constructor(options: StoneGeometryOptions) {
    this.o = options;
  }

  private cap(p: CrustTilePlacement): TemplateCap {
    let c = this.caps.get(p.templateIndex);
    if (c) return c;
    const outer = p.polygon;
    const n = outer.length / 2;
    const inner = insetPolygon(outer, this.o.bevelSizeMeters);
    const contour = Array.from({ length: n }, (_, i) => new THREE.Vector2(inner[i * 2], inner[i * 2 + 1]));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const triangles = faces.flat();
    let area = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      area += outer[i * 2] * outer[j * 2 + 1] - outer[j * 2] * outer[i * 2 + 1];
    }
    const sign = area >= 0 ? 1 : -1;
    const edgeN: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ex = outer[j * 2] - outer[i * 2];
      const ez = outer[j * 2 + 1] - outer[i * 2 + 1];
      const len = Math.hypot(ex, ez) || 1;
      edgeN.push((ez / len) * sign, (-ex / len) * sign);
    }
    const normals: number[] = [];
    for (let i = 0; i < n; i++) {
      const k = (i - 1 + n) % n;
      const nx = edgeN[i * 2] + edgeN[k * 2];
      const nz = edgeN[i * 2 + 1] + edgeN[k * 2 + 1];
      const len = Math.hypot(nx, nz) || 1;
      normals.push(nx / len, nz / len);
    }
    c = { inner, triangles, normals };
    this.caps.set(p.templateIndex, c);
    return c;
  }

  /**
   * @param lite 먼 거리용: 윗면만 (베벨·옆면 없음, 삼각형 약 1/5). 윗면은 베벨 바깥 윤곽까지 넓혀 틈새 폭을 맞춘다.
   */
  build(stones: readonly StoneGeometryInput[], lite = false): THREE.BufferGeometry {
    let vCount = 0;
    let iCount = 0;
    for (const s of stones) {
      const n = s.placement.polygon.length / 2;
      const cap = this.cap(s.placement);
      vCount += lite ? n : 5 * n;
      iCount += cap.triangles.length + (lite ? 0 : 4 * n * 3);
    }
    const pos = new Float32Array(vCount * 3);
    const nor = new Float32Array(vCount * 3);
    const uv = new Float32Array(vCount * 2);
    const cellAttr = new Float32Array(vCount);
    const local = new Float32Array(vCount * 2);
    const index = new Uint32Array(iCount);
    let v = 0;
    let ii = 0;
    const P = this.o.patchSizeMeters;
    const [su, sv] = this.o.sideUvCenter;
    const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number, cell: number, radial: number, h: number): number => {
      pos[v * 3] = x;
      pos[v * 3 + 1] = y;
      pos[v * 3 + 2] = z;
      nor[v * 3] = nx;
      nor[v * 3 + 1] = ny;
      nor[v * 3 + 2] = nz;
      uv[v * 2] = u;
      uv[v * 2 + 1] = w;
      cellAttr[v] = cell;
      local[v * 2] = radial;
      local[v * 2 + 1] = h;
      return v++;
    };
    // 삼각형 감김을 바깥(hint) 방향으로 맞춘다
    const tri = (a: number, b: number, c: number, hx: number, hy: number, hz: number): void => {
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const e1x = pos[b * 3] - ax, e1y = pos[b * 3 + 1] - ay, e1z = pos[b * 3 + 2] - az;
      const e2x = pos[c * 3] - ax, e2y = pos[c * 3 + 1] - ay, e2z = pos[c * 3 + 2] - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      if (nx * hx + ny * hy + nz * hz >= 0) index.set([a, b, c], ii);
      else index.set([a, c, b], ii);
      ii += 3;
    };
    const BEVEL_TILT = 0.75;
    for (const s of stones) {
      const p = s.placement;
      const cap = this.cap(p);
      const outer = p.polygon;
      const n = outer.length / 2;
      const top = p.groundY + p.heightMeters;
      const bevelBottom = top - Math.min(this.o.bevelThicknessMeters, p.heightMeters * 0.5);
      const bottom = p.groundY - this.o.sinkMeters;
      const [uc, vc] = p.uvCenter;
      const imgU = (lx: number) => uc + lx / P;
      const imgV = (lz: number) => vc - lz / P;
      const capIdx: number[] = [];
      const bevIn: number[] = [];
      const bevOut: number[] = [];
      const sideTop: number[] = [];
      const sideBot: number[] = [];
      let perim = 0;
      for (let i = 0; i < n; i++) {
        const ix = cap.inner[i * 2];
        const iz = cap.inner[i * 2 + 1];
        const ox = outer[i * 2];
        const oz = outer[i * 2 + 1];
        const nx = cap.normals[i * 2];
        const nz = cap.normals[i * 2 + 1];
        const bl = Math.hypot(nx * BEVEL_TILT, 1);
        if (lite) {
          capIdx.push(put(p.x + ox, top, p.z + oz, 0, 1, 0, imgU(ox), imgV(oz), s.cell, 0.85, 1));
          continue;
        }
        capIdx.push(put(p.x + ix, top, p.z + iz, 0, 1, 0, imgU(ix), imgV(iz), s.cell, 0.85, 1));
        bevIn.push(put(p.x + ix, top, p.z + iz, (nx * BEVEL_TILT) / bl, 1 / bl, (nz * BEVEL_TILT) / bl, imgU(ix), imgV(iz), s.cell, 0.9, 1));
        bevOut.push(put(p.x + ox, bevelBottom, p.z + oz, (nx * BEVEL_TILT) / bl, 1 / bl, (nz * BEVEL_TILT) / bl, imgU(ox), imgV(oz), s.cell, 1, 1));
        if (i > 0) perim += Math.hypot(ox - outer[(i - 1) * 2], oz - outer[(i - 1) * 2 + 1]);
        const sideU = su + ((perim / P) % 0.06) - 0.03;
        sideTop.push(put(p.x + ox, bevelBottom, p.z + oz, nx, 0, nz, sideU, sv, s.cell, 1, 0.45));
        sideBot.push(put(p.x + ox, bottom, p.z + oz, nx, 0, nz, sideU, sv - (bevelBottom - bottom) / P, s.cell, 1, 0));
      }
      for (let t = 0; t < cap.triangles.length; t += 3) tri(capIdx[cap.triangles[t]], capIdx[cap.triangles[t + 1]], capIdx[cap.triangles[t + 2]], 0, 1, 0);
      if (lite) continue;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const hx = (cap.normals[i * 2] + cap.normals[j * 2]) * 0.5;
        const hz = (cap.normals[i * 2 + 1] + cap.normals[j * 2 + 1]) * 0.5;
        tri(bevIn[i], bevOut[i], bevOut[j], hx, 1, hz);
        tri(bevIn[i], bevOut[j], bevIn[j], hx, 1, hz);
        tri(sideTop[i], sideBot[i], sideBot[j], hx, 0, hz);
        tri(sideTop[i], sideBot[j], sideTop[j], hx, 0, hz);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.setAttribute('aCell', new THREE.BufferAttribute(cellAttr, 1));
    geometry.setAttribute('aLocal', new THREE.BufferAttribute(local, 2));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}
