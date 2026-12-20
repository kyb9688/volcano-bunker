import type { ILogger } from '../Contracts/CommonTypes.ts';

export type Unsubscribe = () => void;
export type Handler<T> = (payload: T) => void;

/** 구독만 가능한 읽기 전용 이벤트 (인터페이스에 노출되는 형태). */
export interface ISignal<T> {
  subscribe(handler: Handler<T>): Unsubscribe;
  readonly listenerCount: number;
}

const MAX_DISPATCH_DEPTH = 32;

/**
 * 안전한 다중 구독 디스패처. EventBus와 개별 Signal이 함께 쓴다.
 * - 같은 핸들러를 두 번 구독해도 한 번만 호출 (중복 방지)
 * - 구독 해제 함수는 여러 번 불러도 안전 (멱등)
 * - 디스패치 도중 구독/해제해도 안전 (스냅샷 순회 + 해제된 핸들러 건너뜀)
 * - 한 핸들러의 예외가 다른 구독자 전달을 막지 않음
 * - 발행 안에서 다시 발행하는 무한 재귀를 깊이 제한으로 차단
 */
export class HandlerSet<T> {
  private readonly handlers = new Set<Handler<T>>();
  private depth = 0;
  private readonly label: string;
  private readonly logger: ILogger;

  constructor(label: string, logger: ILogger) {
    this.label = label;
    this.logger = logger;
  }

  get size(): number {
    return this.handlers.size;
  }

  add(handler: Handler<T>): Unsubscribe {
    this.handlers.add(handler);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.handlers.delete(handler);
    };
  }

  dispatch(payload: T): void {
    if (this.depth >= MAX_DISPATCH_DEPTH) {
      this.logger.error(`[Event] '${this.label}' 발행 재귀 깊이 ${MAX_DISPATCH_DEPTH} 초과, 발행을 차단했습니다.`);
      return;
    }
    this.depth++;
    try {
      for (const handler of [...this.handlers]) {
        if (!this.handlers.has(handler)) continue;
        try {
          handler(payload);
        } catch (error) {
          this.logger.error(`[Event] '${this.label}' 구독자 처리 중 오류:`, error);
        }
      }
    } finally {
      this.depth--;
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}

/** 개별 객체가 소유하는 강타입 이벤트 (예: IGaugeSystem.onGaugeDepleted). */
export class Signal<T> implements ISignal<T> {
  private readonly set: HandlerSet<T>;

  constructor(label: string, logger: ILogger = console) {
    this.set = new HandlerSet<T>(label, logger);
  }

  get listenerCount(): number {
    return this.set.size;
  }

  subscribe(handler: Handler<T>): Unsubscribe {
    return this.set.add(handler);
  }

  emit(payload: T): void {
    this.set.dispatch(payload);
  }

  clear(): void {
    this.set.clear();
  }
}
