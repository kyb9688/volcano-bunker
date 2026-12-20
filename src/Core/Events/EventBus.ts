import type { ILogger } from '../Contracts/CommonTypes.ts';
import type { GameEventMap } from './GameEvents.ts';
import { HandlerSet } from './Signal.ts';
import type { Handler, Unsubscribe } from './Signal.ts';

/**
 * 중앙 강타입 이벤트 버스. 모듈 간 통신은 이 버스와 /Core/Contracts 인터페이스로만 한다.
 * 안전 규칙(중복 방지·멱등 해제·디스패치 중 해제·예외 격리·재귀 제한)은 HandlerSet을 따른다.
 */
export class EventBus<M extends object = GameEventMap> {
  private readonly channels = new Map<keyof M, HandlerSet<never>>();
  private readonly logger: ILogger;

  constructor(logger: ILogger = console) {
    this.logger = logger;
  }

  subscribe<K extends keyof M>(key: K, handler: Handler<M[K]>): Unsubscribe {
    return this.channel(key).add(handler);
  }

  /** 첫 발행 한 번만 받고 스스로 해제한다. */
  once<K extends keyof M>(key: K, handler: Handler<M[K]>): Unsubscribe {
    const unsubscribe = this.subscribe(key, (payload) => {
      unsubscribe();
      handler(payload);
    });
    return unsubscribe;
  }

  publish<K extends keyof M>(key: K, payload: M[K]): void {
    const channel = this.channels.get(key) as HandlerSet<M[K]> | undefined;
    if (!channel || channel.size === 0) return;
    channel.dispatch(Object.freeze({ ...payload }) as M[K]);
  }

  /** 구독 누수 점검용. key를 생략하면 전체 구독자 수. */
  subscriberCount(key?: keyof M): number {
    if (key !== undefined) return this.channels.get(key)?.size ?? 0;
    let total = 0;
    for (const channel of this.channels.values()) total += channel.size;
    return total;
  }

  clear(): void {
    for (const channel of this.channels.values()) channel.clear();
    this.channels.clear();
  }

  private channel<K extends keyof M>(key: K): HandlerSet<M[K]> {
    let channel = this.channels.get(key) as HandlerSet<M[K]> | undefined;
    if (!channel) {
      channel = new HandlerSet<M[K]>(String(key), this.logger);
      this.channels.set(key, channel as unknown as HandlerSet<never>);
    }
    return channel;
  }
}

export type GameEventBus = EventBus<GameEventMap>;
