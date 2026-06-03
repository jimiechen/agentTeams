#!/usr/bin/env tsx
/**
 * E2E-4: 并发 + 幂等 — 多入口同时进任务，验证 chatMutex 串行 + 幂等拦截
 *
 * 前置条件:
 *   1. mvp-runner 已启动
 *   2. 至少两个入口可用（HTTP注入 + 飞书IM 或 AAMP）
 *
 * 验收标准:
 *   - 任务 A 和任务 B 同时进入
 *   - chatMutex 保证串行执行（B 等 A 完成）
 *   - 同一 taskId 重复派发只执行一次
 *   - tasks.db 中无重复记录
 *
 * 当前状态: ⚠️ 骨架脚本，需多入口环境后可执行
 */
import { randomUUID } from 'crypto';
import { TaskStore } from '../../src/persist/task-store';

const INJECT_URL = process.env.INJECT_URL || 'http://localhost:3001/api/inject';
const DB_PATH = process.env.TASK_DB_PATH || './data/tasks.db';

async function main() {
  console.log('\n========================================');
  console.log('  E2E-4: 并发 + 幂等');
  console.log('========================================\n');

  const store = new TaskStore(DB_PATH);
  await store.init();

  const taskIdA = randomUUID();
  const taskIdB = randomUUID();

  console.log(`[E2E-4] 任务A: ${taskIdA}`);
  console.log(`[E2E-4] 任务B: ${taskIdB}`);

  // TODO: 并行注入两个任务
  // await Promise.all([
  //   injectTask('PMCLI', 'concurrent task A', taskIdA),
  //   injectTask('DEVCLI', 'concurrent task B', taskIdB),
  // ]);

  // TODO: 验证时序日志证明串行
  // TODO: 同一 taskId 重复注入验证幂等

  await store.close();
  console.log('[E2E-4] ⏭️ 跳过：骨架模式，需多入口环境后执行');
}

main().catch(e => { console.error(e); process.exit(1); });
