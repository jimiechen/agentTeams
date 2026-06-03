import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TaskRouter } from '../../src/core/router';
import { DocEnricher } from '../../src/core/doc.enricher';
import { LifecycleEmitter } from '../../src/core/emitter';
import { TaskStore } from '../../src/persist/task-store';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('集成: Router + Enricher + Store 完整派发链路', () => {
  let router: TaskRouter;
  let emitter: LifecycleEmitter;
  let store: TaskStore;
  let dbPath: string;
  let mockRunner: any;

  beforeEach(async () => {
    emitter = new LifecycleEmitter();
    router = new TaskRouter();
    mockRunner = { run: vi.fn().mockResolvedValue(undefined) };

    dbPath = path.join(os.tmpdir(), `int-test-${Date.now()}.db`);
    store = new TaskStore(dbPath);
    await store.init();

    const docStore = {
      readMarkdown: vi.fn().mockResolvedValue('# enriched prompt\n\nfrom feishu'),
      safeWriteMarkdown: vi.fn(),
    };
    const enricher = new DocEnricher(docStore as any);

    router.register('PMCLI', mockRunner);
    router.setDocEnricher(enricher);
    router.setTaskStore(store);
  });

  afterEach(() => {
    try { fs.unlinkSync(dbPath); } catch {}
  });

  it('完整链路: dispatch -> 幂等检查 -> save -> enrich -> run', async () => {
    await router.dispatch({
      taskId: 'int-001',
      source: 'aamp',
      target: 'PMCLI',
      prompt: '',
      rawHeaders: { 'x-aamp-promptdoctoken': 'doc_int_001' },
      priority: 'normal',
      origin: { aampFrom: 'dispatcher@test.com' },
    });

    expect(mockRunner.run).toHaveBeenCalledTimes(1);

    const task = await store.getTask('int-001');
    expect(task).toBeDefined();
    expect(task?.status).toBe('pending');

    const isDup = await store.isDuplicate('int-001');
    expect(isDup).toBe(true);
  });

  it('幂等拦截：重复 dispatch 不触发 runner', async () => {
    await router.dispatch({
      taskId: 'int-002',
      source: 'aamp',
      target: 'PMCLI',
      prompt: 'first time',
      priority: 'normal',
      origin: {},
    } as any);

    await router.dispatch({
      taskId: 'int-002',
      source: 'aamp',
      target: 'PMCLI',
      prompt: 'second time (should be ignored)',
      priority: 'normal',
      origin: {},
    } as any);

    expect(mockRunner.run).toHaveBeenCalledTimes(1);
  });
});
