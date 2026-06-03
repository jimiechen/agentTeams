import { TaskStore } from './task-store.js';
import { TaskRequest } from '../core/types.js';
import { rmSync, existsSync } from 'node:fs';

const TEST_DB = './data/test-tasks.db';

function makeReq(taskId: string, prompt = 'test'): TaskRequest {
  return {
    taskId,
    source: 'aamp',
    target: 'PMCLI',
    prompt,
    priority: 'normal',
    origin: { aampFrom: 'test@example.com' },
    rawHeaders: { 'x-aamp-promptdoctoken': 'doc_123' },
  };
}

async function main() {
  // 清理
  if (existsSync(TEST_DB)) rmSync(TEST_DB);

  const store = new TaskStore(TEST_DB);
  await store.init();

  // 1. 保存任务
  const req = makeReq('task-001', 'hello world');
  await store.saveTask(req);
  console.log('✅ saveTask');

  // 2. 幂等性检查
  const isDup = await store.isDuplicate('task-001');
  console.assert(isDup === true, 'should be duplicate');
  console.log('✅ isDuplicate (true)');

  const isNew = await store.isDuplicate('task-999');
  console.assert(isNew === false, 'should not be duplicate');
  console.log('✅ isDuplicate (false)');

  // 3. 获取任务
  const task = await store.getTask('task-001');
  console.assert(task?.taskId === 'task-001', 'taskId mismatch');
  console.assert(task?.status === 'pending', 'status should be pending');
  console.assert(task?.prompt === 'hello world', 'prompt mismatch');
  console.log('✅ getTask');

  // 4. 标记运行中
  await store.markRunning('task-001');
  const running = await store.getTask('task-001');
  console.assert(running?.status === 'running', 'status should be running');
  console.log('✅ markRunning');

  // 5. 标记完成
  await store.markCompleted('task-001', 'doc_token_abc', 'https://feishu.cn/docx/abc');
  const completed = await store.getTask('task-001');
  console.assert(completed?.status === 'completed', 'status should be completed');
  console.assert(completed?.resultDocToken === 'doc_token_abc', 'docToken mismatch');
  console.assert(completed?.resultDocUrl === 'https://feishu.cn/docx/abc', 'docUrl mismatch');
  console.assert(completed?.completedAt !== undefined, 'completedAt should be set');
  console.log('✅ markCompleted');

  // 6. 标记失败
  const req2 = makeReq('task-002');
  await store.saveTask(req2);
  await store.markRunning('task-002');
  await store.markFailed('task-002', 'CDP timeout');
  const failed = await store.getTask('task-002');
  console.assert(failed?.status === 'failed', 'status should be failed');
  console.assert(failed?.error === 'CDP timeout', 'error mismatch');
  console.log('✅ markFailed');

  // 7. 查询列表
  const pending = await store.getPendingTasks();
  console.assert(pending.length === 0, 'no pending tasks');
  console.log('✅ getPendingTasks');

  const runningTasks = await store.getRunningTasks();
  console.assert(runningTasks.length === 0, 'no running tasks');
  console.log('✅ getRunningTasks');

  const recent = await store.getRecentTasks(10);
  console.assert(recent.length === 2, 'should have 2 tasks');
  console.log('✅ getRecentTasks');

  // 8. 标记恢复
  await store.markRecovered('task-002');
  const recovered = await store.getTask('task-002');
  console.assert(recovered?.status === 'recovered', 'status should be recovered');
  console.log('✅ markRecovered');

  await store.close();
  if (existsSync(TEST_DB)) rmSync(TEST_DB);

  console.log('\n🎉 All TaskStore tests passed!');
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
