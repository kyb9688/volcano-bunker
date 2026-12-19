/**
 * 1층 안쪽 타이탄 대형 도크: 1단계부터 압도적 스케일로 비어 있는 7.5m 보행 기체 거치 프레임.
 * (앞쪽 엑소슈트 조립 도크는 Step 7부터 Bunker/Assembly/ExosuitAssemblyDock.ts — 홀로그램 슬롯·정비 암·기동 레버)
 */
import * as THREE from 'three';
import { box, fixedBox, signPanel, PALETTE } from './HangarKit.ts';
import type { HangarBuildContext } from './HangarKit.ts';

export function buildTitanDock(ctx: HangarBuildContext): void {
  const m = ctx.materials;
  const td = ctx.config.layout.titanDock;
  const [tx, , tz] = td.position;
  const w = td.widthMeters;
  const h = td.heightMeters;
  const d = td.depthMeters;
  const group = new THREE.Group();
  group.name = 'TitanLargeDockPlaceholder';
  group.position.set(tx, 0, tz);
  if (ctx.visuals) ctx.root.add(group);
  // 양쪽 클린 화이트 SF 연구소 수직 기둥 (레퍼런스 톤 통일, 과도한 X자 철골 제거)
  for (const side of [-1, 1]) {
    for (const dzz of [-d / 2 + 0.3, d / 2 - 0.3]) {
      box(ctx, [0.42, h, 0.42], [tx + side * (w / 2), h / 2, tz + dzz], { material: m.structure, name: 'TitanDockColumn' });
    }
    if (ctx.visuals) {
      // 거치 암 (화이트 + 오렌지 포인트) 2단
      for (const y of [h * 0.45, h * 0.78]) {
        box(ctx, [w * 0.22, 0.26, 0.36], [side * (w / 2 - w * 0.11), y, 0], { material: m.stripe, collider: 'none', parent: group });
        box(ctx, [0.24, 0.5, 0.65], [side * (w / 2 - w * 0.22), y, 0], { material: m.darkSteel, collider: 'none', parent: group });
      }
    }
  }
  // 상부 헤더 보 + 표시판
  box(ctx, [w + 0.6, 0.7, d], [tx, h + 0.35, tz], { material: m.structure, collider: 'none', name: 'TitanDockHeader' });
  if (ctx.visuals) {
    box(ctx, [w + 0.6, 0.12, 0.2], [0, h + 0.76, -d / 2], { material: m.stripe, collider: 'none', parent: group });
    signPanel(ctx, [
      { text: 'TITAN-CLASS DOCK // EMPTY', color: PALETTE.stripe, size: 0.38 },
      { text: '대형 보행 기체 도크 — 3단계', color: '#F0F8FF', size: 0.26 },
    ], 4.2, 0.62, [tx, h + 0.35, tz - d / 2 - 0.01], Math.PI, { border: PALETTE.stripe, emissive: 0.55 });
    // 바닥 발 고정 클램프 2개 (빈 자리 — 바닥면 Z-파이팅 방지)
    for (const side of [-1, 1]) {
      box(ctx, [1.6, 0.05, 2.2], [side * 1.4, 0.038, 0], { material: m.darkSteel, collider: 'none', parent: group });
      box(ctx, [0.3, 0.5, 2.2], [side * 1.4 + side * 0.95, 0.26, 0], { material: m.structure, collider: 'none', parent: group });
    }
    // 꼭대기 상태등
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), m.cyanLed);
      lamp.position.set(side * (w / 2), h + 0.85, -d / 2 + 0.3);
      group.add(lamp);
    }
  }
  // 바닥 클램프 받침 (물리)
  for (const side of [-1, 1]) fixedBox(ctx, [0.3, 0.5, 2.2], [tx + side * 1.4 + side * 0.95, 0.25, tz]);
}
