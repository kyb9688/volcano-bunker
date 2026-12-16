/**
 * PC 키보드·마우스 입력. 게임 로직을 직접 알지 못하고, 넘겨받은 콜백만 부른다.
 * - Pointer Lock API: 캔버스 클릭으로 잠그고, 잠긴 동안의 movementX/Y를 시선 입력으로 넘긴다.
 * - WASD / 방향키: 앞뒤·좌우 축(−1~1)으로 모아 넘긴다.
 */
export interface DesktopInputHandlers {
  onLook(movementX: number, movementY: number): void;
  onMove(forward: number, right: number): void;
  onPrimary?(event: MouseEvent): void;
  /** 주 버튼을 뗐을 때 (홀드 연타 종료). */
  onPrimaryRelease?(event: MouseEvent): void;
  /** Step 4: 보조 버튼(우클릭) — 파츠 스캐너. 잠금 중에만. */
  onSecondary?(event: MouseEvent): void;
  onKey?(event: KeyboardEvent): void;
  onPointerLockChange?(locked: boolean): void;
  /**
   * Step 7: 포인터 잠금이 풀린 자유 커서 상태(PART_RESTORATION_VIEW)의 마우스 — 캔버스 기준 정규 좌표(NDC −1~1).
   * 잠긴 동안에는 부르지 않는다 (1인칭 시선·상호작용과 겹치지 않게).
   */
  onCursorDown?(ndcX: number, ndcY: number, button: number, event: MouseEvent): void;
  onCursorMove?(ndcX: number, ndcY: number, movementX: number, event: MouseEvent): void;
  onCursorUp?(button: number, event: MouseEvent): void;
}

/** 브라우저가 첫 잠금 직후 보내는 비정상적으로 큰 이동값을 걸러내는 한계(픽셀). */
const MAX_POINTER_DELTA = 300;

export class DesktopInput {
  private readonly canvas: HTMLElement;
  private readonly handlers: DesktopInputHandlers;
  private readonly pressed = new Set<string>();
  private readonly listeners: Array<[EventTarget, string, EventListener]> = [];

  constructor(canvas: HTMLElement, handlers: DesktopInputHandlers) {
    this.canvas = canvas;
    this.handlers = handlers;
    this.listen(document, 'mousemove', (e) => {
      const m = e as MouseEvent;
      if (!this.isLocked) {
        if (this.handlers.onCursorMove) {
          const [x, y] = this.toNdc(m);
          this.handlers.onCursorMove(x, y, Math.abs(m.movementX) > MAX_POINTER_DELTA ? 0 : m.movementX, m);
        }
        return;
      }
      if (Math.abs(m.movementX) > MAX_POINTER_DELTA || Math.abs(m.movementY) > MAX_POINTER_DELTA) return;
      this.handlers.onLook(m.movementX, m.movementY);
    });
    this.listen(canvas, 'mousedown', (e) => {
      const m = e as MouseEvent;
      if (m.button === 0 && this.isLocked) this.handlers.onPrimary?.(m);
      if (m.button === 2 && this.isLocked) this.handlers.onSecondary?.(m);
      if (!this.isLocked && this.handlers.onCursorDown) {
        const [x, y] = this.toNdc(m);
        this.handlers.onCursorDown(x, y, m.button, m);
      }
    });
    // 우클릭 메뉴가 조종을 가로막지 않게
    this.listen(canvas, 'contextmenu', (e) => e.preventDefault());
    this.listen(document, 'mouseup', (e) => {
      const m = e as MouseEvent;
      if (m.button === 0) this.handlers.onPrimaryRelease?.(m);
      if (!this.isLocked) this.handlers.onCursorUp?.(m.button, m);
    });
    this.listen(document, 'pointerlockchange', () => {
      if (!this.isLocked) {
        this.pressed.clear();
        this.handlers.onPrimaryRelease?.(new MouseEvent('mouseup'));
      }
      this.emitMove();
      this.handlers.onPointerLockChange?.(this.isLocked);
    });
    this.listen(window, 'keydown', (e) => {
      const k = e as KeyboardEvent;
      if (k.repeat) return;
      this.pressed.add(k.code);
      this.emitMove();
      this.handlers.onKey?.(k);
    });
    this.listen(window, 'keyup', (e) => {
      this.pressed.delete((e as KeyboardEvent).code);
      this.emitMove();
    });
    this.listen(window, 'blur', () => {
      this.pressed.clear();
      this.emitMove();
    });
  }

  get isLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** 지금 눌려 있는 키인가 (예: ShiftLeft 달리기). 포인터 잠금이 풀리면 모두 떼어진 것으로 본다. */
  isKeyDown(code: string): boolean {
    return this.pressed.has(code);
  }

  requestLock(): void {
    if (this.isLocked) return;
    try {
      const req = this.canvas.requestPointerLock() as unknown;
      if (req && typeof (req as Promise<unknown>).catch === 'function') {
        (req as Promise<unknown>).catch(() => {});
      }
    } catch {
      // 포인터 잠금이 허용되지 않는 뷰포트/헤드리스 환경에서도 미처리 예외를 남기지 않는다.
    }
  }

  releaseLock(): void {
    if (this.isLocked) document.exitPointerLock();
  }

  dispose(): void {
    for (const [target, type, listener] of this.listeners.splice(0)) target.removeEventListener(type, listener);
  }

  /** 캔버스 기준 정규 좌표 (왼쪽 아래 −1, 오른쪽 위 +1). */
  private toNdc(m: MouseEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(1, r.width);
    const h = Math.max(1, r.height);
    return [((m.clientX - r.left) / w) * 2 - 1, -(((m.clientY - r.top) / h) * 2 - 1)];
  }

  private emitMove(): void {
    const axis = (pos: string[], neg: string[]) =>
      (pos.some((c) => this.pressed.has(c)) ? 1 : 0) - (neg.some((c) => this.pressed.has(c)) ? 1 : 0);
    this.handlers.onMove(axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']), axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']));
  }

  private listen(target: EventTarget, type: string, listener: EventListener): void {
    target.addEventListener(type, listener);
    this.listeners.push([target, type, listener]);
  }
}
