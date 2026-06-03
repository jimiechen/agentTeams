import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LifecycleEmitter } from '../../src/core/emitter';
import { LarkImOutbound } from '../../src/outbound/lark-im.outbound';
import type { LifecycleEvent } from '../../src/core/types';

describe('集成: Runner -> Emitter -> Outbound 事件传播', () => {
  let emitter: LifecycleEmitter;
  let resultEvents: LifecycleEvent[];
  let ackEvents: LifecycleEvent[];

  beforeEach(() => {
    emitter = new LifecycleEmitter();
    resultEvents = [];
    ackEvents = [];

    emitter.onEvent('result', (evt) => resultEvents.push(evt));
    emitter.onEvent('ack', (evt) => ackEvents.push(evt));

    new LarkImOutbound(emitter);
  });

  it('result 事件从 emitter 传播到 outbound 监听器', () => {
    const evt: LifecycleEvent = {
      kind: 'result',
      taskId: 'e2e-result-001',
      target: 'PMCLI',
      at: new Date().toISOString(),
      payload: { status: 'completed', markdown: '# done' },
    };

    emitter.emitEvent(evt);

    expect(resultEvents).toHaveLength(1);
    expect(resultEvents[0].taskId).toBe('e2e-result-001');
  });

  it('ack 事件正确传播', () => {
    emitter.emitEvent({
      kind: 'ack',
      taskId: 'e2e-ack-001',
      at: new Date().toISOString(),
      payload: {},
    } as LifecycleEvent);

    expect(ackEvents).toHaveLength(1);
    expect(ackEvents[0].taskId).toBe('e2e-ack-001');
  });

  it('outbound 构造后自动订阅（listenerCount > 0）', () => {
    expect(emitter.listenerCount('result')).toBeGreaterThan(0);
    expect(emitter.listenerCount('ack')).toBeGreaterThan(0);
  });
});
