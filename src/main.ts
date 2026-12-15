// 부트스트랩 확인용 최소 장면: three 렌더링 + Rapier 물리 동작 여부만 검사한다.
// 실제 게임 구조(인터페이스·상태 머신·씬)는 Step 1 명세에 맞춰 새로 작성한다.
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import './style.css';

async function boot(): Promise<void> {
  await RAPIER.init();

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.querySelector<HTMLDivElement>('#app')!.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9a958c');
  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 500);
  camera.position.set(0, 0.8, 4); // 드론 눈높이 0.8m

  scene.add(new THREE.HemisphereLight('#f0f8ff', '#5a554d', 1.2));
  const sun = new THREE.DirectionalLight('#ffffff', 1.5);
  sun.position.set(5, 10, 3);
  scene.add(sun);

  // 화산재 바닥 (#CFCBC2)
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#cfcbc2', roughness: 1 }),
  );
  scene.add(ground);

  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.1, 20).setTranslation(0, -0.1, 0));

  // 떨어지는 용암 기포 자리표시 (지름 0.45m)
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 3, 0));
  world.createCollider(RAPIER.ColliderDesc.ball(0.225), body);
  const blob = new THREE.Mesh(
    new THREE.SphereGeometry(0.225, 24, 16),
    new THREE.MeshStandardMaterial({ color: '#ff4d1a', emissive: '#ff4d1a', emissiveIntensity: 0.3 }),
  );
  scene.add(blob);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  renderer.setAnimationLoop(() => {
    world.step();
    const p = body.translation();
    blob.position.set(p.x, p.y, p.z);
    renderer.render(scene, camera);
  });
}

boot();
