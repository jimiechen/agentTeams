import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { TaskStore } from '../../../src/persist/task-store';

describe('TaskStore', () => {
  let store: TaskStore;
  let dbPath: string;

  beforeEach(async () => {
    dbPath = path.join(os.tmpdir(), `test-tasks-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.db`);
    store = new TaskStore(dbPath);
    await store.init();
  });

  afterEach(() => {
    try { fs.unlinkSync(dbPath); } catch {}
  });

  function makeReq(overrides: Partial<any> = {}): any {
    return {
      taskId: overrides.taskId ?? `task-${Date.now()}`,
      source: overrides.source ?? 'aamp',
      target: overrides.target ?? 'PMCLI',
      prompt: overrides.prompt ?? 'hello',
      priority: overrides.priority ?? 'normal',
      origin: overrides.origin ?? { aampFrom: 'a@b.com' },
      status: overrides.status ?? 'pending',
      createdAt: new Date().toISOString(),
      ...overrides,
    };
  }

  it('saveTask 后 isDuplicate 返回 true', async () => {
    await store.saveTask(makeReq({ taskId: 'task-001' }));
    const dup = await store.isDuplicate('task-001');
    expect(dup).toBe(true);
  });

  it('未保存的 taskId isDuplicate 返回 false', async () => {
    const dup = await store.isDuplicate('task-nonexist');
    expect(dup).toBe(false);
  });

  it('markRunning 更新状态为 running', async () => {
    await store.saveTask(makeReq({ taskId: 'task-002' }));
    await store.markRunning('task-002');
    const t = await store.getTask('task-002');
    expect(t?.status).toBe('running');
  });

  it('markCompleted 设置完成状态和文档信息', async () => {
    await store.saveTask(makeReq({ taskId: 'task-003' }));
    await store.markCompleted('task-003', 'doc_completed', 'https://feishu.cn/doc/completed');
    const t = await store.getTask('task-003');

    expect(t?.status).toBe('completed');
    expect(t?.resultDocToken).toBe('doc_completed');
    expect(t?.resultDocUrl).toBe('https://feishu.cn/doc/completed');
  });

  it('markFailed 设置失败状态和错误信息', async () => {
    await store.saveTask(makeReq({ taskId: 'task-004' }));
    await store.markFailed('task-004', 'CDP timeout after 30000ms');
    const t = await store.getTask('task-004');

    expect(t?.status).toBe('failed');
    expect(t?.error).toContain('CDP timeout');
  });

  it('getPendingTasks 只返回 pending 状态任务', async () => {
    const p1 = makeReq({ taskId: 'task-p1' });
    const r1 = makeReq({ taskId: 'task-r1' });
    const c1 = makeReq({ taskId: 'task-c1' });
    await store.saveTask(p1);  // stays pending
    await store.saveTask(r1); await store.markRunning('task-r1');
    await store.saveTask(c1); await store.markCompleted('task-c1');

    const pending = await store.getPendingTasks();
    expect(pending).toHaveLength(1);
    expect(pending[0].taskId).toBe('task-p1');
  });

  it('getRecentTasks 按时间倒序返回（基于插入顺序）', async () => {
    for (let i = 1; i <= 5; i++) {
      await store.saveTask(makeReq({ taskId: `task-recent-${i}` }));
    }

    const recent = await store.getRecentTasks(3);
    expect(recent).toHaveLength(3);
    expect(recent[0].taskId).toBe('task-recent-5');
    expect(recent[1].taskId).toBe('task-recent-4');
    expect(recent[2].taskId).toBe('task-recent-3');
  });
});
