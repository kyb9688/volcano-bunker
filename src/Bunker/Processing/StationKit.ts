/**
 * Step 6 가공 설비 조립 공용 도구.
 * - StationFrame: 받침대 위 설비 하나의 로컬 좌표계. 설비 앞면(로컬 +z)이 격납고 중앙(월드 −x)을 보도록 yaw만큼 돌아 있다.
 *   로컬 +x = 설비를 마주 본 사람의 오른쪽(월드 +z). 메시는 그룹 자식으로, Rapier 콜라이더는 같은 변환을 거친 벙커 로컬 좌표로 만든다.
 * - DiegeticReadout: 설비 표면 숫자 LED / 트레이 위 홀로그램 카운터 (캔버스 텍스처, 팝업 아님). Node 검증에서는 글자만 기억한다.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Vec3Tuple } from '../../Data/Configs/BunkerHangarConfig.ts';
import { fixedBox } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';

export class StationFrame {
  readonly group = new THREE.Group();
  readonly ctx: HangarBuildContext;
  /** 설비 바닥 기준점 (벙커 로컬, 받침대 윗면 중앙). */
  readonly base: THREE.Vector3;
  readonly yaw: number;
  private readonly cos: number;
  private readonly sin: number;

  constructor(ctx: HangarBuildContext, base: THREE.Vector3, yaw: number, name: string) {
    this.ctx = ctx;
    this.base = base.clone();
    this.yaw = yaw;
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
    this.group.name = name;
    this.group.position.copy(base);
    this.group.rotation.y = yaw;
    ctx.root.add(this.group);
  }

  get visuals(): boolean {
    return this.ctx.visuals;
  }

  /** 설비 로컬 → 벙커 로컬 (Three.js Y축 회전과 같은 식). */
  toHangarLocal(local: readonly [number, number, number]): [number, number, number] {
    const [x, y, z] = local;
    return [this.base.x + x * this.cos + z * this.sin, this.base.y + y, this.base.z - x * this.sin + z * this.cos];
  }

  /** 벙커 로컬 → 설비 로컬 (toHangarLocal의 역변환). */
  toStationLocal(hangarLocal: readonly [number, number, number]): [number, number, number] {
    const dx = hangarLocal[0] - this.base.x;
    const dz = hangarLocal[2] - this.base.z;
    return [dx * this.cos - dz * this.sin, hangarLocal[1] - this.base.y, dx * this.sin + dz * this.cos];
  }

  /** 설비 로컬 → 월드. */
  toWorld(local: readonly [number, number, number], out = new THREE.Vector3()): THREE.Vector3 {
    const [x, y, z] = this.toHangarLocal(local);
    return out.set(x + this.ctx.origin.x, y + this.ctx.origin.y, z + this.ctx.origin.z);
  }

  /** 설비 로컬 상자 콜라이더 ('fixture' = 막으면서 시선 질의에 잡힘). */
  collider(size: Vec3Tuple, at: readonly [number, number, number], kind: 'world' | 'fixture' = 'fixture', localYaw = 0): RAPIER.Collider {
    return fixedBox(this.ctx, size, this.toHangarLocal(at), new THREE.Euler(0, this.yaw + localYaw, 0, 'YXZ'), kind);
  }

  mesh<T extends THREE.BufferGeometry, M extends THREE.Material | THREE.Material[]>(geometry: T, material: M, at: readonly [number, number, number], parent: THREE.Object3D = this.group, name?: string): THREE.Mesh<T, M> {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(at[0], at[1], at[2]);
    if (name) m.name = name;
    parent.add(m);
    return m;
  }

  box<M extends THREE.Material>(size: Vec3Tuple, at: readonly [number, number, number], material: M, parent: THREE.Object3D = this.group, name?: string): THREE.Mesh<THREE.BoxGeometry, M> {
    return this.mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material, at, parent, name);
  }

  /** 두 로컬 점을 잇는 원기둥 (배관·레일). */
  pipe(from: readonly [number, number, number], to: readonly [number, number, number], radius: number, material: THREE.Material, parent: THREE.Object3D = this.group, radial = 24): THREE.Mesh {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), radial), material);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
    parent.add(m);
    return m;
  }
}

export interface ReadoutLine {
  readonly text: string;
  readonly color: string;
  /** 판 높이 대비 글자 크기 비율. */
  readonly size: number;
}

/** 설비 표면 LED 표시기·홀로그램 카운터. 같은 내용이면 다시 그리지 않는다. */
export class DiegeticReadout {
  readonly mesh: THREE.Mesh | null;
  private readonly canvas: HTMLCanvasElement | null;
  private readonly texture: THREE.CanvasTexture | null;
  private readonly background: string | null;
  private readonly border: string | null;
  private current = '';
  private lines: readonly ReadoutLine[] = [];

  constructor(visuals: boolean, widthMeters: number, heightMeters: number, opts: { background?: string | null; border?: string | null; hologram?: boolean; pxPerMeter?: number } = {}) {
    this.background = opts.background === undefined ? '#06100F' : opts.background;
    this.border = opts.border ?? null;
    if (!visuals || typeof document === 'undefined') {
      this.mesh = null;
      this.canvas = null;
      this.texture = null;
      return;
    }
    const px = opts.pxPerMeter ?? 420;
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.max(64, Math.round(widthMeters * px));
    this.canvas.height = Math.max(32, Math.round(heightMeters * px));
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const material = opts.hologram
      ? new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide })
      : new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthMeters, heightMeters), material);
    this.mesh.name = opts.hologram ? 'HologramCounter' : 'DiegeticReadout';
  }

  /** 지금 표시 중인 글자 (검증용). */
  get text(): string {
    return this.lines.map((l) => l.text).join(' / ');
  }

  set(lines: readonly ReadoutLine[]): void {
    const key = lines.map((l) => `${l.text}|${l.color}|${l.size}`).join('\n');
    if (key === this.current) return;
    this.current = key;
    this.lines = lines;
    if (!this.canvas || !this.texture) return;
    const g = this.canvas.getContext('2d')!;
    const { width, height } = this.canvas;
    g.clearRect(0, 0, width, height);
    if (this.background) {
      g.fillStyle = this.background;
      g.fillRect(0, 0, width, height);
      // LED 격자 줄무늬
      g.fillStyle = 'rgba(255,255,255,0.03)';
      for (let y = 0; y < height; y += 4) g.fillRect(0, y, width, 1);
    }
    if (this.border) {
      g.strokeStyle = this.border;
      g.lineWidth = Math.max(3, height * 0.04);
      g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, width - g.lineWidth, height - g.lineWidth);
    }
    const total = lines.reduce((s, l) => s + l.size * 1.22, 0);
    let y = ((1 - total) / 2) * height;
    g.textAlign = 'center';
    g.textBaseline = 'top';
    for (const line of lines) {
      const px = Math.round(line.size * height);
      g.font = `700 ${px}px Consolas, "D2Coding", "Malgun Gothic", monospace`;
      g.shadowColor = line.color;
      g.shadowBlur = px * 0.35;
      g.fillStyle = line.color;
      g.fillText(line.text, width / 2, y, width * 0.94);
      y += line.size * 1.22 * height;
    }
    g.shadowBlur = 0;
    this.texture.needsUpdate = true;
  }
}

/** 0~1 구간 보간 진행도 (구간 밖은 0 또는 1). */
export function phase01(t: number, start: number, end: number): number {
  if (end <= start) return t >= end ? 1 : 0;
  return Math.min(1, Math.max(0, (t - start) / (end - start)));
}

export function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
