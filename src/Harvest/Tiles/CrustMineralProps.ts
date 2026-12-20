import * as THREE from 'three';
import type { CrustTileCue } from '../../Data/Configs/CrustTileConfig.ts';
import { ProceduralPbrTextureFactory } from '../../Render/Textures/ProceduralPbrTextureFactory.ts';

/** 광물 소품이 박힐 돌 하나 (필드의 CrustTile에서 필요한 것만). */
export interface MineralHost {
  readonly cue: CrustTileCue;
  readonly x: number;
  readonly z: number;
  readonly topY: number;
  readonly innerRadius: number;
  readonly seed: number;
}

interface PieceSpec {
  /** 로컬 오프셋 (돌 중심 기준, m). */
  readonly ox: number;
  readonly oz: number;
  /** 윗면 기준 높이 (음수면 박힘). */
  readonly oy: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly yaw: number;
  readonly tiltX: number;
  readonly tiltZ: number;
}

interface PieceKind {
  readonly name: string;
  readonly cue: CrustTileCue;
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material;
  readonly make: (h: MineralHost, rand: () => number) => PieceSpec[];
}

/**
 * 특수 돌 윗면에 박힌 3D 광물 소품 (글자 라벨 없음).
 * - 흑요석: 0.15~0.28m 각기둥 3~5개, #0D0F18, 거칠기 0.07, 클리어코트 1 (유리 광택)
 * - 마그마 결정: 0.20~0.35m 육각 결정 군집, 밑동 #FF3B00 → 끝 #FFB326 발광, 맥동
 * - 유황: #D4BE2A 층층 결정 껍질 (거칠기 0.78), 노란 김은 필드가 맡는다
 * - 고철: 철근·찢긴 판재·톱니 테 (금속성 0.78, 거칠기 0.52)
 * 돌이 깨지면 그 돌의 소품도 함께 사라지고(파편이 대신 날아감), 종류별 InstancedMesh 하나씩만 그린다.
 */
export class CrustMineralProps {
  readonly root = new THREE.Group();
  private readonly meshes = new Map<string, THREE.InstancedMesh>();
  private readonly owned = new Map<object, Array<{ mesh: THREE.InstancedMesh; index: number }>>();
  private readonly magmaUniforms = { uTime: { value: 0 } };
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(hosts: ReadonlyArray<{ key: object; host: MineralHost }>) {
    this.root.name = 'CrustMineralProps';
    const kinds = this.kinds();
    const specs = new Map<PieceKind, Array<{ key: object; spec: PieceSpec; host: MineralHost }>>();
    for (const { key, host } of hosts) {
      let s = Math.floor(host.seed * 2 ** 31) || 1;
      const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (const kind of kinds) {
        if (kind.cue !== host.cue) continue;
        let list = specs.get(kind);
        if (!list) specs.set(kind, (list = []));
        for (const spec of kind.make(host, rand)) list.push({ key, spec, host });
      }
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    for (const [kind, list] of specs) {
      const mesh = new THREE.InstancedMesh(kind.geometry, kind.material, list.length);
      mesh.name = `Mineral_${kind.name}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      list.forEach(({ key, spec, host }, i) => {
        e.set(spec.tiltX, spec.yaw, spec.tiltZ, 'YXZ');
        q.setFromEuler(e);
        p.set(host.x + spec.ox, host.topY + spec.oy, host.z + spec.oz);
        sc.set(spec.sx, spec.sy, spec.sz);
        mesh.setMatrixAt(i, m.compose(p, q, sc));
        let o = this.owned.get(key);
        if (!o) this.owned.set(key, (o = []));
        o.push({ mesh, index: i });
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.meshes.set(kind.name, mesh);
      this.root.add(mesh);
    }
  }

  /** 소품 종류별 인스턴스 수 (검증용). */
  counts(): Record<string, number> {
    return Object.fromEntries([...this.meshes].map(([k, v]) => [k, v.count]));
  }

  has(key: object): boolean {
    return this.owned.has(key);
  }

  /** 돌이 깨짐: 그 돌의 소품을 숨긴다. */
  hide(key: object): void {
    const list = this.owned.get(key);
    if (!list) return;
    for (const { mesh, index } of list) {
      mesh.setMatrixAt(index, this.zero);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  isHidden(key: object): boolean {
    const list = this.owned.get(key);
    if (!list) return true;
    const m = new THREE.Matrix4();
    list[0].mesh.getMatrixAt(list[0].index, m);
    return m.elements[0] === 0 && m.elements[5] === 0;
  }

  update(timeSec: number): void {
    this.magmaUniforms.uTime.value = timeSec;
  }

  private kinds(): PieceKind[] {
    const range = (r: () => number, a: number, b: number) => a + (b - a) * r();
    const around = (h: MineralHost, r: () => number, spread: number) => {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * h.innerRadius * spread;
      return [Math.cos(a) * d, Math.sin(a) * d] as const;
    };

    // 흑요석 각기둥
    const obsidianMat = new THREE.MeshPhysicalMaterial({ color: '#0D0F18', roughness: 0.07, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05, flatShading: true, name: 'RawObsidian' });
    const prism = new THREE.CylinderGeometry(0.5, 0.62, 1, 5, 1).translate(0, 0.5, 0);
    // 마그마 결정 (육각)
    const crystal = new THREE.CylinderGeometry(0.32, 0.5, 1, 6, 1).translate(0, 0.5, 0);
    const tip = new THREE.ConeGeometry(0.32, 0.35, 6, 1).translate(0, 1.175, 0);
    const magmaGeo = mergeSimple([crystal, tip]);
    const magmaMat = new THREE.MeshStandardMaterial({ color: '#2A1008', roughness: 0.35, metalness: 0.1, flatShading: true, emissive: '#FF3B00', name: 'MagmaCrystal' });
    magmaMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.magmaUniforms, { uBase: { value: new THREE.Color('#FF3B00') }, uTip: { value: new THREE.Color('#FFB326') } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vCrystalH;\nvarying float vCrystalSeed;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrystalH = clamp(position.y / 1.35, 0.0, 1.0);\n#ifdef USE_INSTANCING\nvCrystalSeed = fract(instanceMatrix[3].x * 3.7 + instanceMatrix[3].z * 1.3);\n#else\nvCrystalSeed = 0.0;\n#endif');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec3 uBase;\nuniform vec3 uTip;\nvarying float vCrystalH;\nvarying float vCrystalSeed;')
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\nfloat pulse = 0.75 + 0.25 * sin(uTime * 2.6 + vCrystalSeed * 6.2831);\ntotalEmissiveRadiance = mix(uBase, uTip, smoothstep(0.1, 0.95, vCrystalH)) * (0.9 + 1.3 * vCrystalH) * pulse;',
        );
    };
    magmaMat.customProgramCacheKey = () => 'magma-crystal-v1';
    // 유황 층 결정
    const sulfurGeo = new THREE.CylinderGeometry(0.5, 0.56, 1, 7, 1).translate(0, 0.5, 0);
    const sulfurMat = new THREE.MeshStandardMaterial({ color: '#D4BE2A', roughness: 0.78, metalness: 0.02, flatShading: true, emissive: '#3A2E00', emissiveIntensity: 0.15, name: 'SulfurDust' });
    // 고철
    const metalMat = new THREE.MeshStandardMaterial({ color: '#6E5A4C', roughness: 0.52, metalness: 0.78, name: 'CharredScrap' });
    ProceduralPbrTextureFactory.apply(metalMat, 'rust', 0.8);
    metalMat.roughness = 0.52;
    metalMat.metalness = 0.78;
    const rebar = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1).rotateZ(Math.PI / 2);
    const sheet = new THREE.BoxGeometry(1, 1, 1, 2, 1, 2);
    bendSheet(sheet);
    const gear = new THREE.TorusGeometry(0.5, 0.12, 4, 14).rotateX(Math.PI / 2);

    return [
      {
        name: 'Obsidian',
        cue: 'obsidianVein',
        geometry: prism,
        material: obsidianMat,
        make: (h, r) => {
          const n = 3 + Math.floor(r() * 3);
          return Array.from({ length: n }, () => {
            const [ox, oz] = around(h, r, 0.45);
            const len = range(r, 0.15, 0.28);
            const w = range(r, 0.045, 0.075);
            return { ox, oz, oy: -0.03, sx: w, sy: len, sz: w * range(r, 0.8, 1.2), yaw: r() * 6.28, tiltX: range(r, -0.6, 0.6), tiltZ: range(r, -0.6, 0.6) };
          });
        },
      },
      {
        name: 'MagmaCrystal',
        cue: 'magmaVein',
        geometry: magmaGeo,
        material: magmaMat,
        make: (h, r) => {
          const n = 4 + Math.floor(r() * 3);
          return Array.from({ length: n }, (_, i) => {
            const [ox, oz] = i === 0 ? [0, 0] : around(h, r, 0.3);
            const len = (i === 0 ? 0.35 : range(r, 0.2, 0.3)) / 1.35;
            const w = range(r, 0.06, 0.09);
            const out = i === 0 ? 0 : Math.atan2(oz, ox);
            const lean = i === 0 ? 0 : range(r, 0.25, 0.6);
            return { ox, oz, oy: -0.025, sx: w, sy: len, sz: w, yaw: r() * 6.28, tiltX: Math.sin(out) * lean, tiltZ: -Math.cos(out) * lean };
          });
        },
      },
      {
        name: 'Sulfur',
        cue: 'sulfurSteam',
        geometry: sulfurGeo,
        material: sulfurMat,
        make: (h, r) => {
          const n = 3 + Math.floor(r() * 2);
          return Array.from({ length: n }, (_, i) => {
            const [ox, oz] = around(h, r, 0.35);
            const w = h.innerRadius * range(r, 0.55, 0.95) * (1 - i * 0.18);
            return { ox, oz, oy: -0.006 + i * 0.012, sx: w, sy: 0.014, sz: w * range(r, 0.6, 0.9), yaw: r() * 6.28, tiltX: range(r, -0.05, 0.05), tiltZ: range(r, -0.05, 0.05) };
          });
        },
      },
      {
        name: 'ScrapRebar',
        cue: 'scrap',
        geometry: rebar,
        material: metalMat,
        make: (h, r) =>
          Array.from({ length: 2 }, () => {
            const [ox, oz] = around(h, r, 0.4);
            return { ox, oz, oy: 0.004, sx: range(r, 0.3, 0.5), sy: 0.016, sz: 0.016, yaw: r() * 6.28, tiltX: 0, tiltZ: range(r, -0.25, 0.1) };
          }),
      },
      {
        name: 'ScrapSheet',
        cue: 'scrap',
        geometry: sheet,
        material: metalMat,
        make: (h, r) => {
          const [ox, oz] = around(h, r, 0.3);
          return [{ ox, oz, oy: -0.004, sx: range(r, 0.16, 0.26), sy: 0.008, sz: range(r, 0.12, 0.2), yaw: r() * 6.28, tiltX: range(r, -0.2, 0.2), tiltZ: range(r, -0.2, 0.2) }];
        },
      },
      {
        name: 'ScrapGearRim',
        cue: 'scrap',
        geometry: gear,
        material: metalMat,
        make: (h, r) => {
          if (r() < 0.45) return [];
          const [ox, oz] = around(h, r, 0.3);
          const s = range(r, 0.1, 0.16);
          return [{ ox, oz, oy: 0.0, sx: s, sy: s, sz: s, yaw: r() * 6.28, tiltX: range(r, -0.3, 0.3), tiltZ: range(r, -0.3, 0.3) }];
        },
      },
    ];
  }
}

/** 판재를 살짝 구겨 찢긴 철판처럼. */
function bendSheet(g: THREE.BufferGeometry): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, pos.getY(i) + Math.sin(x * 4 + z * 2) * 0.9 + (x > 0.3 ? 1.2 : 0));
  }
  g.computeVertexNormals();
}

/** 같은 속성(position·normal·uv)만 가진 지오메트리 몇 개를 하나로. */
function mergeSimple(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const size = parts[0].attributes[name].itemSize;
    const arr = new Float32Array(total * size);
    let o = 0;
    for (const g of parts) {
      arr.set(g.attributes[name].array as Float32Array, o);
      o += g.attributes[name].count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}
