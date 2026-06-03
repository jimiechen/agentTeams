import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TaskRouter } from '../../../src/core/router';
import { LifecycleEmitter } from '../../../src/core/emitter';
import type { TaskRequest } from '../../../src/core/types';

describe('TaskRouter', () => {
  let router: TaskRouter;
  let emitter: LifecycleEmitter;
  let mockRunner: any;
  let mockEnricher: any;
  let mockStore: any;

  beforeEach(() => {
    emitter = new LifecycleEmitter();
    router = new TaskRouter();
    mockRunner = { run: vi.fn().mockResolvedValue(undefined) };
    mockEnricher = { enrich: vi.fn((req: TaskRequest) => Promise.resolve(req)) };
    mockStore = {
      isDuplicate: vi.fn().mockResolvedValue(false),
      saveTask: vi.fn().mockResolvedValue(undefined),
      getCached: vi.fn().mockResolvedValue(null),
    };

    router.register('PMCLI', mockRunner);
    router.setDocEnricher(mockEnricher);
    router.setTaskStore(mockStore);
  });

  it('正常派发：保存 -> enrich -> runner.run', async () => {
    const req: TaskRequest = {
      taskId: 'test-001',
      source: 'aamp',
      target: 'PMCLI',
      prompt: 'hello',
      priority: 'normal',
      origin: { aampFrom: 'a@b.com' },
    };

    await router.dispatch(req);

    expect(mockStore.saveTask).toHaveBeenCalledWith(req);
    expect(mockEnricher.enrich).toHaveBeenCalledWith(req);
    expect(mockRunner.run).toHaveBeenCalled();
  });

  it('幂等：重复 taskId 直接返回（不执行 runner）', async () => {
    mockStore.isDuplicate.mockResolvedValueOnce(true);

    const req: TaskRequest = { taskId: 'test-001' } as TaskRequest;
    await router.dispatch(req);

    expect(mockRunner.run).not.toHaveBeenCalled();
  });

  it('未知 target -> 抛错', async () => {
    mockStore.isDuplicate.mockResolvedValue(false);

    await expect(
      router.dispatch({ taskId: 't', target: 'UNKNOWN' } as TaskRequest)
    ).rejects.toThrow('No runner registered for UNKNOWN');
  });

  it('不同 target 路由到不同 runner', async () => {
    const devcliRunner = { run: vi.fn().mockResolvedValue(undefined) };
    router.register('DEVCLI', devcliRunner);

    await router.dispatch({
      taskId: 'test-002',
      target: 'DEVCLI',
      prompt: 'dev task',
    } as TaskRequest);

    expect(devcliRunner.run).toHaveBeenCalled();
    expect(mockRunner.run).not.toHaveBeenCalled();
  });

  it('无 taskStore 时正常派发（不检查幂等）', async () => {
    const bareRouter = new TaskRouter();
    bareRouter.register('PMCLI', mockRunner);

    await bareRouter.dispatch({
      taskId: 'test-003',
      target: 'PMCLI',
      prompt: 'no store',
    } as TaskRequest);

    expect(mockRunner.run).toHaveBeenCalled();
  });
});
