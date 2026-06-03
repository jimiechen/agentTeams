import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LarkImOutbound } from '../../../src/outbound/lark-im.outbound';
import { LifecycleEmitter } from '../../../src/core/emitter';
import type { LifecycleEvent } from '../../../src/core/types';

describe('LarkImOutbound', () => {
  let emitter: LifecycleEmitter;
  let ackSpy: ReturnType<typeof vi.fn>;
  let resultSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    emitter = new LifecycleEmitter();
    ackSpy = vi.spyOn(LarkImOutbound.prototype, 'onAck').mockImplementation(async () => {});
    resultSpy = vi.spyOn(LarkImOutbound.prototype, 'onResult').mockImplementation(async () => {});
    new LarkImOutbound(emitter);
  });

  afterEach(() => {
    ackSpy.mockRestore();
    resultSpy.mockRestore();
  });

  it('result 事件触发 onResult 回调', () => {
    emitter.emitEvent({
      kind: 'result',
      taskId: 't1',
      target: 'PMCLI',
      at: new Date().toISOString(),
      payload: { status: 'completed', markdown: '# done' },
    } as LifecycleEvent);

    expect(resultSpy).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'result', taskId: 't1' })
    );
  });

  it('ack 事件触发 onAck 回调', () => {
    emitter.emitEvent({
      kind: 'ack',
      taskId: 't2',
      target: 'PMCLI',
      at: new Date().toISOString(),
      payload: {},
    } as LifecycleEvent);

    expect(ackSpy).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'ack', taskId: 't2' })
    );
  });

  it('构造函数自动订阅 result 和 ack 事件', () => {
    expect(emitter.listenerCount('result')).toBeGreaterThan(0);
    expect(emitter.listenerCount('ack')).toBeGreaterThan(0);
  });
});
