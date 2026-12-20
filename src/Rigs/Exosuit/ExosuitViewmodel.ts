import * as THREE from 'three';
import { dampScalar } from '../../Core/Formulas/Damping.ts';
import { VolcanicPaletteTokens } from '../../Data/VisualTokens/VolcanicPaletteTokens.ts';

const CYAN = VolcanicPaletteTokens.RestorationCyan.hex.min;

export interface ExosuitViewmodelMotion {
  readonly yawRate: number;
  readonly pitchRate: number;
  readonly horizontalSpeed: number;
  readonly maxSpeed: number;
  readonly bobOffset: number;
  readonly timeSec: number;
}

/**
 * 2단계 엑소슈트 1인칭 뷰모델 (ExosuitViewmodel).
 * viewmodelCamera 자식으로 붙어 3D 깊이 초기화 후 덧그려진다.
 *  - 좌·우 흉부/건틀릿 폐쇄 장갑 (피날레 3.2s ~ 4.3s 폐쇄 연출)
 *  - 곡면 강화 헬멧 바이저 3D 프레임 + 반투명 유리 셰이더 (0.25s 감광 + 시안 스캔라인 웨이브)
 *  - 우측 하단 유압 파일 벙커 팔 (PileBunkerArm) 3D 뷰모델
 */
export class ExosuitViewmodel {
  readonly root = new THREE.Group();

  private readonly armorLeft = new THREE.Group();
  private readonly armorRight = new THREE.Group();
  private readonly visorGroup = new THREE.Group();
  private readonly pileArm = new THREE.Group();
  private readonly pileShaft = new THREE.Group();
  private readonly visorGlassMat: THREE.ShaderMaterial;
  private readonly ledMat: THREE.MeshStandardMaterial;
  private readonly materials: THREE.Material[] = [];

  private armorClose = 0;
  private visorDescent = 0;
  private bootDim = 0;
  private scanWave = 0;
  private swayX = 0;
  private swayY = 0;

  constructor() {
    this.root.name = 'ExosuitViewmodel';

    const titanium = new THREE.MeshStandardMaterial({ color: '#7A8494', metalness: 0.82, roughness: 0.28 });
    const gunmetal = new THREE.MeshStandardMaterial({ color: '#39404B', metalness: 0.8, roughness: 0.35 });
    const brass = new THREE.MeshStandardMaterial({ color: '#D4AF37', metalness: 0.9, roughness: 0.28 });
    this.ledMat = new THREE.MeshStandardMaterial({
      color: CYAN,
      emissive: CYAN,
      emissiveIntensity: 1.8,
      roughness: 0.35,
      metalness: 0.1,
      toneMapped: false,
    });
    this.materials.push(titanium, gunmetal, brass, this.ledMat);

    // ── 좌·우 흉부·어깨 장갑 가장자리 프레임 ──
    for (const [side, grp] of [[-1, this.armorLeft], [1, this.armorRight]] as const) {
      grp.name = side < 0 ? 'ExosuitArmorLeft' : 'ExosuitArmorRight';
      const pauldron = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.22), titanium);
      pauldron.position.set(side * 0.04, -0.05, 0);
      pauldron.rotation.z = -side * 0.28;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, 0.2), this.ledMat);
      trim.position.set(-side * 0.04, -0.05, -0.01);
      grp.add(pauldron, trim);
      this.root.add(grp);
    }

    // ── 우측 하단 유압 파일 벙커 팔 (PileBunkerArm) ──
    this.pileArm.name = 'ExosuitPileBunkerArm';
    const gauntlet = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.32), titanium);
    gauntlet.position.set(0, 0, -0.04);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 0.28, 14), gunmetal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, -0.015, -0.2);
    const brassRing = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.025, 14), brass);
    brassRing.rotation.x = Math.PI / 2;
    brassRing.position.set(0, -0.015, -0.32);
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 0.24), this.ledMat);
    ledStrip.position.set(-0.042, 0.035, -0.14);
    this.pileShaft.position.set(0, -0.015, -0.31);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.18, 10), titanium);
    shaft.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.055, 8), titanium);
    tip.rotation.x = -Math.PI / 2;
    tip.position.z = -0.11;
    this.pileShaft.add(shaft, tip);
    this.pileArm.add(gauntlet, barrel, brassRing, ledStrip, this.pileShaft);
    this.armorRight.add(this.pileArm);
    this.pileArm.position.set(0.02, -0.02, -0.16);
    this.pileArm.rotation.set(0.08, 0.14, 0);

    // ── 곡면 강화 헬멧 바이저 3D 프레임 + 반투명 유리 셰이더 ──
    this.visorGroup.name = 'ExosuitHelmetVisorFrame';
    const topArch = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.042, 0.08), gunmetal);
    topArch.position.set(0, 0.175, -0.27);
    topArch.rotation.x = 0.22;
    const topLed = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.008, 0.02), this.ledMat);
    topLed.position.set(0, 0.153, -0.255);
    const botArch = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.048, 0.09), gunmetal);
    botArch.position.set(0, -0.185, -0.26);
    botArch.rotation.x = -0.25;
    const chinVent = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.04), titanium);
    chinVent.position.set(0, -0.165, -0.245);
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 0.07), gunmetal);
      strut.position.set(side * 0.285, 0, -0.25);
      strut.rotation.y = -side * 0.35;
      const sideLed = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.24, 0.015), this.ledMat);
      sideLed.position.set(side * 0.26, 0, -0.235);
      this.visorGroup.add(strut, sideLed);
    }
    this.visorGroup.add(topArch, topLed, botArch, chinVent);

    this.visorGlassMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: {
        uBootDim: { value: 0 },
        uScanWave: { value: 0 },
        uTime: { value: 0 },
        uCyan: { value: new THREE.Color(CYAN) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          // 중앙은 앞으로, 좌우는 감싸듯이 곡면 배치
          vec3 p = position;
          p.z -= (p.x * p.x) * 0.45;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uBootDim;
        uniform float uScanWave;
        uniform float uTime;
        uniform vec3 uCyan;
        varying vec2 vUv;
        void main() {
          // 위(1.0) → 아래(0.0) 스캔라인 웨이브
          float waveY = 1.0 - uScanWave;
          float activeScan = step(0.001, uScanWave) * step(uScanWave, 0.999);
          float beam = exp(-abs(vUv.y - waveY) * 42.0) * activeScan;
          float gridLines = 0.5 + 0.5 * sin(vUv.y * 220.0 + uTime * 8.0);
          // 스캔라인 통과 전에는 감광 틴트, 통과 후에는 맑은 가장자리 반사만 남김
          float cleared = smoothstep(waveY - 0.05, waveY + 0.05, vUv.y);
          float dimAlpha = uBootDim * mix(1.0, 0.08, cleared);
          float edgeRim = pow(max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)) * 2.0, 3.0);
          float alpha = clamp(dimAlpha + beam * 0.72 + edgeRim * 0.14, 0.0, 0.76);
          vec3 col = mix(vec3(0.02, 0.06, 0.08), uCyan, beam * 0.9 + edgeRim * 0.45);
          col += uCyan * beam * gridLines * 0.6;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.36, 16, 4), this.visorGlassMat);
    glass.position.set(0, -0.005, -0.24);
    glass.name = 'ExosuitVisorGlass';
    this.visorGroup.add(glass);
    this.materials.push(this.visorGlassMat);
    this.root.add(this.visorGroup);

    this.applyPoses();
  }

  // ───────────── 상태 조회 (검증용) ─────────────

  get armorCloseProgress(): number {
    return this.armorClose;
  }

  get visorDescentProgress(): number {
    return this.visorDescent;
  }

  get visorBootDim(): number {
    return this.bootDim;
  }

  get visorScanWave(): number {
    return this.scanWave;
  }

  // ───────────── 제어 ─────────────

  setArmorCloseProgress(p: number): void {
    this.armorClose = Math.max(0, Math.min(1, p));
    this.applyPoses();
  }

  setVisorDescentProgress(p: number): void {
    this.visorDescent = Math.max(0, Math.min(1, p));
    this.applyPoses();
  }

  setVisorBootState(dimAmount: number, scanWave01: number): void {
    this.bootDim = Math.max(0, Math.min(1, dimAmount));
    this.scanWave = Math.max(0, Math.min(1, scanWave01));
    this.visorGlassMat.uniforms.uBootDim.value = this.bootDim;
    this.visorGlassMat.uniforms.uScanWave.value = this.scanWave;
  }

  /** 2단계 엑소슈트 보행 활성화 상태 (장갑·바이저 완전히 체결됨). */
  snapEquipped(): void {
    this.setArmorCloseProgress(1);
    this.setVisorDescentProgress(1);
    this.setVisorBootState(0.02, 1);
  }

  update(dt: number, motion: ExosuitViewmodelMotion): void {
    this.visorGlassMat.uniforms.uTime.value = motion.timeSec;
    const speedRatio = motion.maxSpeed > 0 ? Math.min(1, motion.horizontalSpeed / motion.maxSpeed) : 0;
    const targetX = Math.tanh(motion.yawRate / 4) * 0.012;
    const targetY = Math.tanh(-motion.pitchRate / 4) * 0.012 - motion.bobOffset * 0.55;
    this.swayX = dampScalar(this.swayX, targetX, 10, dt);
    this.swayY = dampScalar(this.swayY, targetY, 10, dt);

    // 보행 중 유압 파일 벙커 팔의 묵직한 서보 진동
    const pulse = 1.6 + 0.3 * Math.sin(motion.timeSec * 3.2);
    this.ledMat.emissiveIntensity = pulse;
    this.pileArm.position.x = 0.02 + this.swayX * 1.4;
    this.pileArm.position.y = -0.02 + this.swayY * 1.4 - speedRatio * 0.006;
    this.pileShaft.position.z = -0.31 + Math.sin(motion.timeSec * 12) * 0.0015 * speedRatio;
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }

  private applyPoses(): void {
    const open = 1 - this.armorClose;
    this.armorLeft.position.set(-0.26 - open * 0.42, -0.22 - open * 0.08, -0.28 + open * 0.06);
    this.armorRight.position.set(0.24 + open * 0.42, -0.21 - open * 0.08, -0.28 + open * 0.06);
    this.armorLeft.visible = this.armorClose > 0.01;
    this.armorRight.visible = this.armorClose > 0.01;

    const up = 1 - this.visorDescent;
    this.visorGroup.position.set(0, up * 0.42, 0);
    this.visorGroup.visible = this.visorDescent > 0.01;
  }
}
