import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LarkImTransport } from '../../src/transports/lark-im.transport';
import { TaskRouter } from '../../src/core/router';
import { LifecycleEmitter } from '../../src/core/emitter';

describe('集成: LarkImTransport -> Router -> Runner', () => {
  it('飞书消息触发完整路由链路', async () => {
    const emitter = new LifecycleEmitter();
    const router = new TaskRouter();
    const mockRunner = { run: vi.fn().mockResolvedValue(undefined) };
    router.register('PMCLI', mockRunner);

    const dispatchedReqs: any[] = [];
    const transport = new LarkImTransport((req) => {
      dispatchedReqs.push(req);
      router.dispatch(req).catch(() => {});
    });

    transport.handleMessage({
      text: '@PMCLI 写一个排序算法',
      chatId: 'oc_lark_test',
      userId: 'ou_user_test',
    });

    expect(dispatchedReqs).toHaveLength(1);
    expect(dispatchedReqs[0].target).toBe('PMCLI');
    expect(dispatchedReqs[0].prompt).toBe('写一个排序算法');
    expect(dispatchedReqs[0].source).toBe('lark-im');
  });

  it('DEVCLI 消息路由到 DEVCLI runner', async () => {
    const router = new TaskRouter();
    const pmcliRunner = { run: vi.fn() };
    const devcliRunner = { run: vi.fn() };
    router.register('PMCLI', pmcliRunner);
    router.register('DEVCLI', devcliRunner);

    const reqs: any[] = [];
    new LarkImTransport((req) => {
      reqs.push(req);
      router.dispatch(req).catch(() => {});
    }).handleMessage({
      text: '@DEVCLI debug the API',
      chatId: '',
      userId: '',
    });

    expect(reqs[0].target).toBe('DEVCLI');
  });
});
