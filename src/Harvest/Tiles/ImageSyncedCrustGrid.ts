import * as THREE from 'three';
import { insetPolygon } from '../../World/Terrain/CrustTileLayout.ts';
import type { CrustTilePlacement } from '../../World/Terrain/CrustTileLayout.ts';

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
