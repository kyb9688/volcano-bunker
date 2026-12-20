/**
 * 드론 원격 관제 콘솔 (DroneControlConsole, IInteractable).
 * - 경사진 제어 패널 + 아날로그 조이스틱 + 대형 CRT/홀로 모니터.
 * - 모니터: 외부 해치 착륙 패드의 실시간 프리뷰(저해상도 렌더 타깃, 약 10Hz 갱신) 위에 청록 스캔라인·신호 파형을 겹친다.
 * - E: 맨손이면 링크 전환 시작, 양손에 물체가 있으면 "먼저 내려놓기" 다이제틱 안내.
 * 로컬 좌표: 모니터는 +z를 바라보고 조종자는 +z 쪽(standDistance)에 서서 −z를 본다. 콘솔 그룹은 yawDeg만큼 회전한다.
 */
import * as THREE from 'three';
import type { IInteractable } from '../../Core/Contracts/IInteractable.ts';
import type { RigSpawnPose } from '../../Core/Contracts/CommonTypes.ts';
import type { GameEventBus } from '../../Core/Events/EventBus.ts';
import { FocusHighlighter, PALETTE, box, fixedBox, signPanel, strut } from '../Hangar/HangarKit.ts';
import type { HangarBuildContext } from '../Hangar/HangarKit.ts';

const MONITOR_W = 1.32;
const MONITOR_H = 0.84;
const PREVIEW_W = 320;
const PREVIEW_H = 204;

const MonitorShader = {
  uniforms: {
    tPreview: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uLink: { value: 0 },
    uHasPreview: { value: 0 },
    uCyan: { value: new THREE.Color(PALETTE.cyan) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tPreview;
    uniform float uTime;
    uniform float uLink;
    uniform float uHasPreview;
    uniform vec3 uCyan;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      // CRT 배럴 왜곡
      vec2 c = vUv - 0.5;
      vec2 uv = 0.5 + c * (1.0 + dot(c, c) * 0.18);
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
      vec3 feed = texture2D(tPreview, uv).rgb * uHasPreview;
      // 대기 중에는 청록 단색조, 링크가 잡힐수록 원래 색
      float luma = dot(feed, vec3(0.299, 0.587, 0.114));
      vec3 color = mix(uCyan * luma * 1.3, feed, uLink * 0.85);
      // 하단 신호 파형
      float wave = 0.16 + 0.05 * sin(uv.x * 38.0 + uTime * 6.0) * sin(uv.x * 7.0 - uTime * 2.3) + 0.012 * (hash(vec2(floor(uv.x * 160.0), floor(uTime * 20.0))) - 0.5);
      float line = smoothstep(0.006, 0.0, abs(uv.y - wave));
      color += uCyan * line * 1.4;
      // 테두리 눈금 + 중앙 조준점
      float grid = step(0.995, fract(uv.x * 8.0)) + step(0.993, fract(uv.y * 6.0));
      color += uCyan * grid * 0.06;
      float cross = (step(abs(uv.x - 0.5), 0.0015) + step(abs(uv.y - 0.5), 0.0025)) * step(length((uv - 0.5) * vec2(1.6, 1.0)), 0.05);
      color += uCyan * cross * 0.8;
      // 스캔라인 + 롤링 밝은 띠 + 그레인
      color *= 0.82 + 0.18 * sin(uv.y * 420.0);
      color += uCyan * 0.05 * smoothstep(0.03, 0.0, abs(fract(uv.y - uTime * 0.18) - 0.5));
      color += (hash(uv * 512.0 + fract(uTime * 41.0)) - 0.5) * 0.05;
      // 화면 가장자리 비네팅
      color *= smoothstep(0.75, 0.32, length(c * vec2(1.0, 1.25)));
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

export interface DroneControlConsoleOptions {
  readonly ctx: HangarBuildContext;
  readonly bus: GameEventBus;
  /** 양손에 물체를 들고 있는가. */
  readonly isHoldingItem: () => boolean;
  /** 링크 전환이 지금 가능한가 (BUNKER_FPS이고 전환 중이 아님). */
  readonly canLink: () => boolean;
  readonly onLinkRequested: () => void;
  readonly onDeny: () => void;
  /** 모니터 프리뷰를 찍을 외부 카메라 위치·시선 (월드). */
  readonly previewEye: THREE.Vector3;
  readonly previewTarget: THREE.Vector3;
}

export class DroneControlConsole implements IInteractable {
  readonly root = new THREE.Group();
  readonly canInteract = true;

  private readonly o: DroneControlConsoleOptions;
  private readonly monitorMaterial: THREE.ShaderMaterial | null = null;
  private readonly renderTarget: THREE.WebGLRenderTarget | null = null;
  private readonly previewCamera: THREE.PerspectiveCamera;
  private readonly highlight: FocusHighlighter;
  private readonly stick: THREE.Object3D;
  private readonly monitorCenterLocal: THREE.Vector3;
  private previewClock = 0;
  private linkAmount = 0;
  private stickPhase = 0;

  constructor(options: DroneControlConsoleOptions) {
    this.o = options;
    const ctx = options.ctx;
    const L = ctx.config.layout.console;
    const m = ctx.materials;
    const deskH = L.deskHeightMeters;
    this.root.name = 'DroneControlConsole';
    this.root.position.set(L.position[0], L.position[1], L.position[2]);
    this.root.rotation.y = THREE.MathUtils.degToRad(L.yawDeg);
    if (ctx.visuals) ctx.root.add(this.root);
    this.root.updateMatrixWorld(true);

    // 로컬 → 루트 좌표 변환 (콜라이더는 루트 기준)
    const toRoot = (x: number, y: number, z: number): [number, number, number] => {
      const v = new THREE.Vector3(x, y, z).applyMatrix4(this.root.matrix);
      return [v.x, v.y, v.z];
    };
    const yaw = this.root.rotation.y;

    // 받침대 + 경사 패널 (클린 화이트 SF 연구소 데스크)
    const deskCollider = fixedBox(ctx, [1.7, deskH, 0.85], toRoot(0, deskH / 2, 0), new THREE.Euler(0, yaw, 0), 'fixture');
    const deskMesh = box(ctx, [1.7, deskH - 0.12, 0.85], [0, (deskH - 0.12) / 2, 0], { material: m.structure, collider: 'none', parent: this.root, name: 'ConsoleDesk' }).mesh;
    const panel = box(ctx, [1.76, 0.08, 0.94], [0, deskH - 0.02, 0.06], { material: m.structure, collider: 'none', parent: this.root, rotX: 0.24, name: 'ConsoleSlantedPanel' }).mesh;
    if (ctx.visuals) {
      // 패널 버튼·LED 줄
      for (let i = 0; i < 6; i++) {
        const mat = i % 3 === 0 ? m.lockedLed : i % 3 === 1 ? m.cyanLed : m.coldLed;
        box(ctx, [0.07, 0.03, 0.07], [-0.62 + i * 0.1, deskH + 0.06, -0.08 + i * 0.002], { material: mat, collider: 'none', parent: this.root, rotX: 0.32 });
      }
      for (let i = 0; i < 4; i++) box(ctx, [0.12, 0.025, 0.05], [0.38 + (i % 2) * 0.16, deskH + 0.03, 0.12 + Math.floor(i / 2) * 0.12], { material: m.stripe, collider: 'none', parent: this.root, rotX: 0.32 });
      box(ctx, [1.7, 0.06, 0.06], [0, 0.04, 0.4], { material: m.hazard, collider: 'none', parent: this.root });
    }
    // 아날로그 조이스틱
    this.stick = new THREE.Group();
    this.stick.position.set(-0.05, deskH + 0.04, 0.2);
    this.root.add(this.stick);
    if (ctx.visuals) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.05, 16), m.rubber);
      this.stick.add(base);
      strut(ctx, { x: 0, y: 0, z: 0 }, { x: 0, y: 0.2, z: 0 }, 0.016, m.steel, this.stick);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), m.lockedLed);
      knob.position.y = 0.21;
      this.stick.add(knob);
    }

    // 대형 CRT/홀로 모니터 (책상 뒤쪽 기둥 위, 조종자 쪽으로 약간 숙임)
    this.monitorCenterLocal = new THREE.Vector3(0, deskH + 0.5, -0.2);
    const monitorCollider = fixedBox(ctx, [MONITOR_W + 0.12, MONITOR_H + 0.12, 0.22], toRoot(0, this.monitorCenterLocal.y, this.monitorCenterLocal.z - 0.1), new THREE.Euler(0, yaw, 0), 'fixture');
    const housing = box(ctx, [MONITOR_W + 0.12, MONITOR_H + 0.12, 0.2], [0, this.monitorCenterLocal.y, this.monitorCenterLocal.z - 0.11], { material: m.darkSteel, collider: 'none', parent: this.root, rotX: -0.08, name: 'ConsoleMonitorHousing' }).mesh;
    if (ctx.visuals) {
      strut(ctx, { x: 0, y: deskH - 0.1, z: -0.32 }, { x: 0, y: this.monitorCenterLocal.y, z: -0.32 }, 0.05, m.steel, this.root);
      this.renderTarget = new THREE.WebGLRenderTarget(PREVIEW_W, PREVIEW_H, { colorSpace: THREE.SRGBColorSpace });
      this.monitorMaterial = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(MonitorShader.uniforms),
        vertexShader: MonitorShader.vertexShader,
        fragmentShader: MonitorShader.fragmentShader,
        toneMapped: false,
      });
      this.monitorMaterial.uniforms.tPreview.value = this.renderTarget.texture;
      this.monitorMaterial.uniforms.uCyan.value = new THREE.Color(PALETTE.cyan);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(MONITOR_W, MONITOR_H), this.monitorMaterial);
      screen.position.copy(this.monitorCenterLocal);
      screen.rotation.x = -0.08;
      screen.name = 'ConsoleMonitorScreen';
      this.root.add(screen);
      // 좌우 플로팅 청록 홀로그램 보조 모니터 2장 (레퍼런스 좌측 콘솔 3스크린 구성)
      const holoSideMat = new THREE.MeshBasicMaterial({
        color: PALETTE.cyan,
        transparent: true,
        opacity: 0.26,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      for (const sx of [-1, 1]) {
        const sideScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.54), holoSideMat);
        sideScreen.position.set(sx * 1.08, this.monitorCenterLocal.y - 0.04, this.monitorCenterLocal.z + 0.14);
        sideScreen.rotation.y = -sx * 0.34;
        this.root.add(sideScreen);
        const sideBorder = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.68, 0.54)),
          new THREE.LineBasicMaterial({ color: PALETTE.cyan, transparent: true, opacity: 0.85 }),
        );
        sideBorder.position.copy(sideScreen.position);
        sideBorder.rotation.copy(sideScreen.rotation);
        this.root.add(sideBorder);
      }
      signPanel(ctx, [{ text: 'DRN-01 REMOTE LINK', color: PALETTE.cyan, size: 0.5 }, { text: '드론 원격 관제 콘솔', color: '#F0F8FF', size: 0.38 }], 0.9, 0.16, [0, this.monitorCenterLocal.y + MONITOR_H / 2 + 0.14, this.monitorCenterLocal.z - 0.0], 0, { parent: this.root, emissive: 0.8 });
    }
    this.previewCamera = new THREE.PerspectiveCamera(78, PREVIEW_W / PREVIEW_H, 0.05, 400);
    this.previewCamera.position.copy(options.previewEye);
    this.previewCamera.lookAt(options.previewTarget);

    this.highlight = new FocusHighlighter([deskMesh, panel, housing], ctx.config.humanRig.interaction.focusEmissiveBoost);
    ctx.registerInteractable(deskCollider, this);
    ctx.registerInteractable(monitorCollider, this);
  }

  get diegeticPromptText(): string {
    if (this.o.isHoldingItem()) return '드론 원격 관제 콘솔 — 양손의 물체를 먼저 내려놓으세요 [G]';
    return '[E] 드론 원격 관제 콘솔 접속';
  }

  onFocusEnter(): void {
    this.highlight.set(true);
  }

  onFocusExit(): void {
    this.highlight.set(false);
  }

  interact(): void {
    if (this.o.isHoldingItem()) {
      this.o.onDeny();
      this.o.bus.publish('BunkerNotice', { text: '양손에 든 물체를 먼저 내려놓으세요 — [G] 내려놓기', tone: 'warn' });
      return;
    }
    if (!this.o.canLink()) return;
    this.o.onLinkRequested();
  }

  /** 모니터 정면 앞의 줌 카메라 위치(책상 윗면 기준 consoleCameraOffset)와 바라볼 화면 중심 (월드). */
  zoomPose(outPosition: THREE.Vector3, outLookAt: THREE.Vector3): void {
    const off = this.o.ctx.config.consoleTransition.consoleCameraOffset;
    const deskH = this.o.ctx.config.layout.console.deskHeightMeters;
    this.worldPoint(off[0], deskH + off[1], off[2], outPosition);
    this.worldPoint(this.monitorCenterLocal.x, this.monitorCenterLocal.y, this.monitorCenterLocal.z, outLookAt);
  }

  /** 귀환 후 인간이 서는 위치: 콘솔 앞 standDistance, 모니터를 바라봄. */
  standingPose(): RigSpawnPose {
    const L = this.o.ctx.config.layout.console;
    const p = this.worldPoint(0, 0, L.standDistanceMeters, new THREE.Vector3());
    return { position: { x: p.x, y: p.y, z: p.z }, yawRad: THREE.MathUtils.degToRad(L.yawDeg), pitchRad: THREE.MathUtils.degToRad(-6) };
  }

  /** 대규모 개편 1: 콘솔 최상단(모니터 위 간판 꼭대기) 월드 좌표 — 유도 표지는 여기서 0.6m 위에 뜬다. */
  topWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.worldPoint(0, this.monitorCenterLocal.y + MONITOR_H / 2 + 0.22, this.monitorCenterLocal.z, out);
  }

  /** 대규모 개편 1: 콘솔 중심(책상 위) 월드 좌표 — 시작 시점이 화면 중앙에 두는 기준점. */
  centerWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.worldPoint(0, this.o.ctx.config.layout.console.deskHeightMeters, 0, out);
  }

  /** 0 = 대기 화면, 1 = 링크 연결 (전환 중 모니터가 컬러로 살아난다). */
  setLinkAmount(amount: number): void {
    this.linkAmount = amount;
  }

  update(dt: number, timeSec: number): void {
    if (this.monitorMaterial) {
      this.monitorMaterial.uniforms.uTime.value = timeSec;
      this.monitorMaterial.uniforms.uLink.value = this.linkAmount;
    }
    // 대기 중 조이스틱이 미세하게 흔들린다 (원격 링크 대기 신호)
    this.stickPhase += dt;
    this.stick.rotation.x = Math.sin(this.stickPhase * 1.3) * 0.04 + this.linkAmount * 0.25;
    this.stick.rotation.z = Math.sin(this.stickPhase * 0.9) * 0.03;
  }

  /** 외부 해치 프리뷰를 렌더 타깃에 찍는다 (intervalSec마다). */
  renderPreview(renderer: THREE.WebGLRenderer, scene: THREE.Scene, dt: number, intervalSec: number): boolean {
    if (!this.renderTarget || !this.monitorMaterial) return false;
    this.previewClock -= dt;
    if (this.previewClock > 0) return false;
    this.previewClock = intervalSec;
    const prevTarget = renderer.getRenderTarget();
    const prevTone = renderer.toneMapping;
    renderer.setRenderTarget(this.renderTarget);
    renderer.render(scene, this.previewCamera);
    renderer.setRenderTarget(prevTarget);
    renderer.toneMapping = prevTone;
    this.monitorMaterial.uniforms.uHasPreview.value = 1;
    return true;
  }

  private worldPoint(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrix();
    out.set(x, y, z).applyMatrix4(this.root.matrix).add(this.o.ctx.origin);
    return out;
  }
}
