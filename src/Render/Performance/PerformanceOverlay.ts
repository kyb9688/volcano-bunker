import * as THREE from 'three';
import { QUALITY_LABEL, QUALITY_TIERS, type QualityController } from './QualityController';

/**
 * F3: 성능 진단 패널 (GPU·CPU·화면·FPS·프레임 시간·드로우콜·폴리곤·렌더 배율).
 * F4: 품질 순환 (자동 → 높음 → 보통 → 낮음). 주소에 ?perf=1 이면 처음부터 켠다.
 *
 * 프레임 시간은 실제 화면 갱신 간격(GPU 포함), CPU는 한 프레임의 스크립트 처리 시간이다.
 * CPU가 간격에 가까우면 스크립트·물리가, 한참 작으면 GPU(그리기)가 병목이다.
 */
export interface PerfFrameSample {
  /** 이전 프레임부터의 실제 간격 (ms). */
  readonly frameMs: number;
  /** 이번 프레임에서 시뮬레이션+그리기 명령을 만드는 데 쓴 CPU 시간 (ms). */
  readonly cpuMs: number;
}

const WINDOW = 120;

export class PerformanceOverlay {
  private readonly root: HTMLDivElement;
  private readonly body: HTMLPreElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly quality: QualityController;
  private readonly frames = new Float32Array(WINDOW);
  private readonly cpu = new Float32Array(WINDOW);
  private count = 0;
  private head = 0;
  private refresh = 0;
  private calls = 0;
  private triangles = 0;
  private visible: boolean;
  private toast: HTMLDivElement;
  private toastTimer = 0;

  constructor(parent: HTMLElement, renderer: THREE.WebGLRenderer, quality: QualityController) {
    this.renderer = renderer;
    this.quality = quality;
    // 후처리 체인이 렌더를 여러 번 부르므로 프레임 단위로 직접 초기화한다
    renderer.info.autoReset = false;

    this.root = document.createElement('div');
    Object.assign(this.root.style, {
      position: 'fixed', top: '10px', right: '10px', zIndex: '900', padding: '10px 12px', minWidth: '260px', maxWidth: 'min(440px, 90vw)',
      background: 'rgba(12,14,18,0.82)', color: '#d7f8ff', border: '1px solid rgba(0,229,255,0.35)',
      font: "12px/1.5 ui-monospace,'Cascadia Mono',Consolas,'Noto Sans KR',monospace", pointerEvents: 'none', whiteSpace: 'pre',
    } satisfies Partial<CSSStyleDeclaration>);
    const title = document.createElement('div');
    title.textContent = '성능 진단  [F3 닫기 · F4 품질]';
    title.style.color = '#00e5ff';
    title.style.marginBottom = '4px';
    this.body = document.createElement('pre');
    this.body.style.margin = '0';
    this.body.style.font = 'inherit';
    this.body.style.whiteSpace = 'pre-wrap';
    this.root.append(title, this.body);
    parent.appendChild(this.root);

    this.toast = document.createElement('div');
    Object.assign(this.toast.style, {
      position: 'fixed', top: '18px', left: '50%', transform: 'translateX(-50%)', zIndex: '901', padding: '6px 14px',
      background: 'rgba(12,14,18,0.85)', color: '#00e5ff', font: "700 14px 'Malgun Gothic','Noto Sans KR',system-ui,sans-serif",
      pointerEvents: 'none', display: 'none',
    } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(this.toast);

    this.visible = new URLSearchParams(window.location.search).get('perf') === '1';
    this.root.style.display = this.visible ? 'block' : 'none';

    // F3/F4 단축키는 개발자 모드(?debug=1)나 ?perf=1 진단 세션에서만 받는다
    if (this.visible || new URLSearchParams(window.location.search).get('debug') === '1') window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.visible = !this.visible;
        this.root.style.display = this.visible ? 'block' : 'none';
        if (this.visible) this.draw();
      } else if (e.code === 'F4') {
        e.preventDefault();
        quality.cycle();
        this.showToast(`그래픽 품질: ${QUALITY_LABEL[quality.setting]}${quality.setting === 'auto' ? ` (${QUALITY_LABEL[quality.tier]})` : ''}`);
      }
    });
  }

  /** 프레임 시작 시: 렌더 통계를 비운다. */
  beginFrame(): void {
    this.renderer.info.reset();
  }

  /** 프레임 끝에서: 이번 프레임 측정값을 기록한다. */
  endFrame(sample: PerfFrameSample, dt: number): void {
    this.calls = this.renderer.info.render.calls;
    this.triangles = this.renderer.info.render.triangles;
    this.frames[this.head] = sample.frameMs;
    this.cpu[this.head] = sample.cpuMs;
    this.head = (this.head + 1) % WINDOW;
    this.count = Math.min(this.count + 1, WINDOW);
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.style.display = 'none';
    }
    if (!this.visible) return;
    this.refresh -= dt;
    if (this.refresh > 0) return;
    this.refresh = 0.5;
    this.draw();
  }

  /** 현재 통계를 글로 (콘솔·자동 측정용). */
  snapshot(): Record<string, number | string> {
    const s = this.stats();
    const canvas = this.renderer.domElement;
    return {
      gpu: this.quality.gpu.renderer,
      fps: Math.round(s.fps),
      low1: Math.round(s.low),
      frameMs: +s.avg.toFixed(1),
      cpuMs: +s.cpu.toFixed(1),
      calls: this.calls,
      triangles: this.triangles,
      renderSize: `${canvas.width}x${canvas.height}`,
      quality: `${this.quality.setting}/${this.quality.tier}`,
      pixelRatio: this.quality.pixelRatio,
    };
  }

  private stats(): { fps: number; low: number; avg: number; cpu: number } {
    if (this.count === 0) return { fps: 0, low: 0, avg: 0, cpu: 0 };
    let sum = 0;
    let cpu = 0;
    const sorted: number[] = [];
    for (let i = 0; i < this.count; i++) {
      sum += this.frames[i];
      cpu += this.cpu[i];
      sorted.push(this.frames[i]);
    }
    sorted.sort((a, b) => b - a);
    // 하위 1% 대신 표본이 적으니 가장 느린 3% 평균
    const k = Math.max(1, Math.round(this.count * 0.03));
    let worst = 0;
    for (let i = 0; i < k; i++) worst += sorted[i];
    const avg = sum / this.count;
    return { fps: 1000 / avg, low: 1000 / (worst / k), avg, cpu: cpu / this.count };
  }

  private draw(): void {
    const s = this.stats();
    const q = this.quality;
    const canvas = this.renderer.domElement;
    const nav = navigator as Navigator & { deviceMemory?: number };
    const spec = QUALITY_TIERS[q.tier];
    const bottleneck = s.avg < 18 ? '여유' : s.cpu > s.avg * 0.7 ? 'CPU(스크립트·물리)' : 'GPU(그리기)';
    const gpuKind = q.gpu.software ? '소프트웨어 렌더 ⚠ GPU 가속 꺼짐' : q.gpu.integrated ? '내장 그래픽' : '외장/고성능';
    this.body.textContent = [
      `GPU    ${q.gpu.renderer}`,
      `       ${gpuKind}`,
      `CPU    ${navigator.hardwareConcurrency ?? '?'} 스레드${nav.deviceMemory ? ` · RAM ≥${nav.deviceMemory}GB` : ''}`,
      `화면   ${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`,
      `렌더   ${canvas.width}×${canvas.height} (배율 ${q.pixelRatio.toFixed(2)})`,
      `품질   ${QUALITY_LABEL[q.setting]}${q.setting === 'auto' ? `→${QUALITY_LABEL[q.tier]}` : ''} · 동적 ${Math.round(q.scale * 100)}%`,
      `       그림자 ${spec.shadowMapSize} · 블룸 ${spec.bloom ? '켬' : '끔'}`,
      ``,
      `FPS    ${s.fps.toFixed(0)}  (최저 ${s.low.toFixed(0)})`,
      `프레임 ${s.avg.toFixed(1)} ms · CPU ${s.cpu.toFixed(1)} ms`,
      `병목   ${bottleneck}`,
      `드로우 ${this.calls} · 삼각형 ${(this.triangles / 1000).toFixed(0)}k`,
    ].join('\n');
  }

  private showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.style.display = 'block';
    this.toastTimer = 1.6;
  }
}
