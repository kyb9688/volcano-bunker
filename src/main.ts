/**
 * Step 1 부트스트랩 씬.
 * 게임 플레이는 아직 없다. 렌더러·물리 엔진이 뜨는지, 팔레트 토큰이 규격대로 보이는지,
 * 그리고 Step 1 아키텍처 검증(테스트 A~D)이 통과하는지만 확인한다.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { ALL_PALETTE_TOKEN_KEYS } from './Data/VisualTokens/VolcanicPaletteTokens.ts';
import { createTokenMaterial } from './Data/VisualTokens/TokenMaterials.ts';
import { runStep1Verification } from './Debug/Step1ArchitectureVerifier.ts';
import { showVerifierOverlay } from './Debug/DebugOverlay.ts';
import './style.css';

async function boot(): Promise<void> {
  const report = runStep1Verification(console);
  showVerifierOverlay(report);

  await RAPIER.init();
  const physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  // ACES는 발광 주황을 노랗게 밀어 팔레트 규칙(붉은 주황 vs 청록)을 깨뜨려서, 색상 보존이 좋은 Neutral을 쓴다.
  renderer.toneMapping = THREE.NeutralToneMapping;
  document.querySelector<HTMLDivElement>('#app')!.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#A9A59D');
  scene.fog = new THREE.Fog('#A9A59D', 25, 90);
  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 500);
  camera.position.set(0, 0.8, 4.5); // 1단계 드론 눈높이 0.8m
  camera.lookAt(0, 0.45, 0);

  scene.add(new THREE.HemisphereLight('#F0F8FF', '#6B665D', 1.4));
  const sun = new THREE.DirectionalLight('#FFFFFF', 1.6);
  sun.position.set(6, 12, 4);
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), createTokenMaterial('AshTerrainLight', { colorT: 1 }));
  scene.add(ground);
  physics.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.1, 100).setTranslation(0, -0.1, 0));

  // 팔레트 토큰 견본 6종 (높이 0.45m: 용암 기포 규격 높이)
  const swatchGeometry = new THREE.BoxGeometry(0.5, 0.45, 0.5).translate(0, 0.225, 0);
  ALL_PALETTE_TOKEN_KEYS.forEach((key, i) => {
    const swatch = new THREE.Mesh(swatchGeometry, createTokenMaterial(key));
    swatch.position.set((i - (ALL_PALETTE_TOKEN_KEYS.length - 1) / 2) * 0.75, 0, 0);
    swatch.name = `Swatch_${key}`;
    scene.add(swatch);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  renderer.setAnimationLoop(() => {
    physics.step();
    renderer.render(scene, camera);
  });
}

void boot();
