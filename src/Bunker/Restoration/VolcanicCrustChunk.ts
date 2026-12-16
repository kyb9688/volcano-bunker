/**
 * Step 7 외부 화산암 껍질 청크 (VolcanicCrustChunk).
 * - 모양: 꼭짓점을 위치 해시로 흔든 12면체를 바깥 법선 방향으로 납작하게 눌러 만든 다면체 암석 판 (같은 위치 꼭짓점은 같이 움직여 틈이 없다).
 * - 재질: 굳은 화산 슬래그·현무암 (#3D3A36 ~ #5A5650, Roughness 0.92, Metallic 0.05)
 *   + 셰이더 주입 열기 균열 에미시브 유니폼 uHeatGlow (평소 0.0, 노즐 접촉 시 #FF4D1A로 급상승).
 *   균열 패턴은 청크 로컬 좌표의 세 방향 사인 격자 골짜기라 가장자리·틈부터 붉게 달아오른다.
 * - 수명: attached(본체에 붙음) → detached(Rapier 동적 강체, 바깥 임펄스, 트레이 위로 튀어 구름) → 페이드 아웃 → gone(강체·메시 제거).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { GROUPS_CRUST_CHUNK } from '../../Core/Physics/CollisionGroups.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

export const CRUST_HEAT_HEX = VolcanicPaletteTokens.HeatDangerOrange.hex.min;

export interface CrustChunkSpec {
  readonly index: number;
  /** 본체 로컬 배치 중심 (타원체 표면). */
  readonly anchor: THREE.Vector3;
  /** 본체 로컬 바깥 법선. */
  readonly normal: THREE.Vector3;
  readonly radius: number;
  /** 두께 비율 (법선 방향 납작함). */
  readonly thickness: number;
  readonly color: THREE.Color;
  readonly rand: () => number;
}

export type CrustChunkPhase = 'attached' | 'detached' | 'gone';

export interface CrustDetachContext {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  /** 분리된 청크 메시를 옮길 부모 (벙커 루트) 와 그 월드 원점. */
  readonly parent: THREE.Object3D;
  readonly parentOrigin: THREE.Vector3;
  readonly massKg: number;
}

export class VolcanicCrustChunk {
  readonly index: number;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  readonly material: THREE.MeshStandardMaterial;
  readonly anchor: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly radius: number;
  /** 노즐 체류로 쌓인 열 (초). */
  heatAccumulated = 0;
  private phaseValue: CrustChunkPhase = 'attached';
  private glow = 0;
  private body: RAPIER.RigidBody | null = null;
  private world: RAPIER.World | null = null;
  private age = 0;
  private parentOrigin = new THREE.Vector3();
  private readonly uniforms = { uHeatGlow: { value: 0 }, uHeatColor: { value: new THREE.Color(CRUST_HEAT_HEX) } };
  private readonly baseColor: THREE.Color;
  private detachImpulseValue = 0;

  constructor(spec: CrustChunkSpec) {
    this.index = spec.index;
    this.anchor = spec.anchor.clone();
    this.normal = spec.normal.clone().normalize();
    this.radius = spec.radius;
    this.baseColor = spec.color.clone();
    this.material = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.92, metalness: 0.05, flatShading: true });
    const uniforms = this.uniforms;
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uHeatGlow = uniforms.uHeatGlow;
      shader.uniforms.uHeatColor = uniforms.uHeatColor;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCrustLocal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCrustLocal = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uHeatGlow;\nuniform vec3 uHeatColor;\nvarying vec3 vCrustLocal;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            // 세 방향 사인 격자 골짜기 = 균열선. 열이 오를수록 선이 굵어지고, 거의 다 달면 면 전체가 달아오른다.
            vec3 p = vCrustLocal * 26.0;
            float c1 = abs(sin(p.x * 1.3 + p.y * 0.7));
            float c2 = abs(sin(p.y * 1.1 - p.z * 0.9 + 1.7));
            float c3 = abs(sin(p.z * 1.2 + p.x * 0.8 + 3.1));
            float crack = 1.0 - smoothstep(0.0, 0.12 + 0.35 * uHeatGlow, min(c1, min(c2, c3)));
            float body = smoothstep(0.55, 1.0, uHeatGlow) * 0.55;
            totalEmissiveRadiance += uHeatColor * uHeatGlow * (crack * 2.6 + body);
          }`,
        );
    };
    this.material.customProgramCacheKey = () => 'VolcanicCrustChunk';
    this.mesh = new THREE.Mesh(buildRockPlate(spec.radius, spec.thickness, spec.rand), this.material);
    this.mesh.name = `CrustChunk_${spec.index}`;
    this.mesh.position.copy(this.anchor);
    this.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.normal);
    this.mesh.rotateZ(spec.rand() * Math.PI * 2);
  }

  get phase(): CrustChunkPhase {
    return this.phaseValue;
  }

  get isAttached(): boolean {
    return this.phaseValue === 'attached';
  }

  /** 열기 균열 발광 (0~1) = 셰이더 uHeatGlow. */
  get heatGlow(): number {
    return this.glow;
  }

  get rigidBody(): RAPIER.RigidBody | null {
    return this.body;
  }

  get detachAge(): number {
    return this.age;
  }

  get detachImpulse(): number {
    return this.detachImpulseValue;
  }

  get opacity(): number {
    return this.material.transparent ? this.material.opacity : 1;
  }

  /** 열 누적에 맞춰 발광을 올린다 (붙어 있을 때). */
  setHeatGlow(glow01: number): void {
    this.glow = Math.max(0, Math.min(1, glow01));
    this.uniforms.uHeatGlow.value = this.glow;
    // 달아오르면 표면색도 그을린 적갈색 쪽으로 살짝 (셰이더 없이도 보이는 단서)
    this.material.color.copy(this.baseColor).lerp(new THREE.Color('#5A2A1A'), this.glow * 0.45);
  }

  /** 본체 표면의 월드 법선 (카메라를 향한 면인지 판정용). */
  worldNormal(out: THREE.Vector3): THREE.Vector3 {
    const parent = this.mesh.parent;
    out.copy(this.normal);
    if (parent) out.transformDirection(parent.matrixWorld);
    return out;
  }

  /**
   * 본체에서 떼어 Rapier 동적 강체로 바꾼다: 지금 월드 위치·회전 그대로, 바깥(+위) 방향 임펄스(N·s).
   * 콜라이더는 청크 꼭짓점의 볼록 껍질(월드 크기), 실패하면 구로 대신한다.
   */
  detach(ctx: CrustDetachContext, impulseDir: THREE.Vector3, impulse: number): void {
    if (this.phaseValue !== 'attached') return;
    const R = ctx.rapier;
    this.mesh.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    this.mesh.matrixWorld.decompose(pos, quat, scale);
    this.world = ctx.world;
    this.parentOrigin.copy(ctx.parentOrigin);
    const body = ctx.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        .setLinearDamping(0.35)
        .setAngularDamping(0.6)
        .setCcdEnabled(true),
    );
    const positions = this.mesh.geometry.getAttribute('position');
    const hull = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      hull[i * 3] = positions.getX(i) * scale.x;
      hull[i * 3 + 1] = positions.getY(i) * scale.y;
      hull[i * 3 + 2] = positions.getZ(i) * scale.z;
    }
    const desc = R.ColliderDesc.convexHull(hull) ?? R.ColliderDesc.ball(this.radius * Math.max(scale.x, scale.y, scale.z) * 0.6);
    const collider = ctx.world.createCollider(desc.setFriction(0.85).setRestitution(0.25).setCollisionGroups(GROUPS_CRUST_CHUNK).setSolverGroups(GROUPS_CRUST_CHUNK), body);
    // 질량은 설정값으로 고정 (모양과 무관하게 같은 임펄스 = 같은 튐)
    collider.setMass(ctx.massKg);
    // 질량 속성은 다음 스텝에서야 다시 계산되므로, 임펄스 J를 설정 질량으로 직접 속도로 바꾼다: v = J / m
    const dir = impulseDir.clone().normalize();
    const speed = impulse / ctx.massKg;
    body.setLinvel({ x: dir.x * speed, y: dir.y * speed, z: dir.z * speed }, true);
    body.setAngvel({ x: (dir.z + 0.3) * speed * 3, y: speed * 1.5, z: -(dir.x + 0.2) * speed * 3 }, true);
    this.body = body;
    this.detachImpulseValue = impulse;
    this.mesh.removeFromParent();
    ctx.parent.add(this.mesh);
    this.mesh.scale.copy(scale);
    this.phaseValue = 'detached';
    this.age = 0;
    this.heatAccumulated = 0;
    this.setHeatGlow(Math.max(this.glow, 0.85));
    this.syncFromBody();
  }

  /** 분리 후 매 프레임: 강체 → 메시, 식으면서 발광이 줄고, 수명 끝 fadeOut초 동안 투명해진 뒤 사라진다. */
  update(dt: number, lifetimeSec: number, fadeOutSec: number, glowDecayPerSec: number): void {
    if (this.phaseValue === 'attached') {
      return;
    }
    if (this.phaseValue === 'gone') return;
    this.age += dt;
    this.syncFromBody();
    this.setHeatGlow(this.glow - glowDecayPerSec * dt);
    const fadeStart = lifetimeSec - fadeOutSec;
    if (this.age >= fadeStart) {
      this.material.transparent = true;
      this.material.depthWrite = false;
      this.material.opacity = Math.max(0, 1 - (this.age - fadeStart) / fadeOutSec);
    }
    if (this.age >= lifetimeSec) this.remove();
  }

  /** 강체와 메시를 모두 치운다 (gone). */
  remove(): void {
    if (this.body && this.world) this.world.removeRigidBody(this.body);
    this.body = null;
    this.mesh.removeFromParent();
    this.phaseValue = 'gone';
  }

  dispose(): void {
    this.remove();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }

  private syncFromBody(): void {
    if (!this.body) return;
    const t = this.body.translation();
    const r = this.body.rotation();
    this.mesh.position.set(t.x - this.parentOrigin.x, t.y - this.parentOrigin.y, t.z - this.parentOrigin.z);
    this.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}

/** 위치 해시로 꼭짓점을 흔든 납작한 12면체 (로컬 +z = 바깥 법선). */
function buildRockPlate(radius: number, thickness: number, rand: () => number): THREE.BufferGeometry {
  const geometry = new THREE.DodecahedronGeometry(1, 0);
  const pos = geometry.getAttribute('position');
  const jitter = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let j = jitter.get(key);
    if (!j) {
      j = [0.82 + rand() * 0.36, 0.82 + rand() * 0.36, 0.7 + rand() * 0.6];
      jitter.set(key, j);
    }
    // 안쪽 면(−z)은 본체 쪽으로 덜 튀어나오게 눌러 판처럼
    const inward = z < 0 ? 0.45 : 1;
    pos.setXYZ(i, x * radius * j[0], y * radius * j[1], z * radius * thickness * j[2] * inward);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}
