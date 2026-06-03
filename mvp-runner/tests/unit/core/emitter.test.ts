import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LifecycleEmitter } from '../../../src/core/emitter';
import type { LifecycleEvent } from '../../../src/core/types';

describe('LifecycleEmitter', () => {
  let emitter: LifecycleEmitter;

  beforeEach(() => {
    emitter = new LifecycleEmitter();
  });

  it('emitEvent + onEvent 基本收发', () => {
    const spy = vi.fn();
    emitter.onEvent('ack', spy);

    emitter.emitEvent({
      kind: 'ack',
      taskId: 't1',
      at: new Date().toISOString(),
    } as LifecycleEvent);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ack', taskId: 't1' }));
  });

  it('多监听器独立触发', () => {
    const spy1 = vi.fn();
    const spy2 = vi.fn();

    emitter.onEvent('ack', spy1);
    emitter.onEvent('ack', spy2);

    emitter.emitEvent({
      kind: 'ack',
      taskId: 't3',
    } as LifecycleEvent);

    expect(spy1).toHaveBeenCalledTimes(1);
    expect(spy2).toHaveBeenCalledTimes(1);
  });

  it('不同 kind 事件互不干扰', () => {
    const ackSpy = vi.fn();
    const resultSpy = vi.fn();

    emitter.onEvent('ack', ackSpy);
    emitter.onEvent('result', resultSpy);

    emitter.emitEvent({ kind: 'ack', taskId: 't4' } as LifecycleEvent);

    expect(ackSpy).toHaveBeenCalledTimes(1);
    expect(resultSpy).not.toHaveBeenCalled();
  });

  it('onEvent 使用 EventEmitter 的 on 方法注册', () => {
    const spy = vi.fn();
    emitter.onEvent('result', spy);

    emitter.emitEvent({ kind: 'result', taskId: 't5' } as LifecycleEvent);

    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ kind: 'result', taskId: 't5' }));
  });
});
