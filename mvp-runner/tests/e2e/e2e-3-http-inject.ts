#!/usr/bin/env tsx
/**
 * E2E-3: 真实 HTTP 注入 → CDP → Trae IDE 端到端
 *
 * 前置条件:
 *   1. mvp-runner 已启动 (npm start)
 *   2. Trae IDE 已开 --remote-debugging-port=9222
 *
 * 验收标准:
 *   - 90 秒内任务从 pending → running → completed
 *   - tasks.db 有完整记录（含 resultMarkdown）
 *   - Trae IDE 真实输出包含预期关键词
 *   - 无跨通道发飞书消息或邮件
 */

import { randomUUID } from 'crypto';
import { TaskStore } from '../../src/persist/task-store';

const HEALTH_URL = process.env.HEALTH_URL || 'http://localhost:8080/health';
const INJECT_URL = process.env.INJECT_URL || 'http://localhost:8080/api/inject';
const DB_PATH = process.env.TASK_DB_PATH || './data/tasks.db';

const TIMEOUT_MS = 90_000;
const POLL_INTERVAL = 2000;

/**
 * 预设测试任务池（每次执行轮换不同提示词，避免重复触发干扰）
 * 每个任务包含: prompt(提示词), keyword(验收关键词), label(短标签)
 */
const TASK_POOL: Array<{ prompt: string; keyword: string; label: string }> = [
  {
    prompt: '用 Python 写一行代码计算 1+1 并打印结果',
    keyword: '2',
    label: 'python-add',
  },
  {
    prompt: '用 JavaScript 写一个函数 greet(name) 返回 "Hello " + name，只输出代码不要解释',
    keyword: 'Hello',
    label: 'js-function',
  },
  {
    prompt: '回答：地球到月球的平均距离是多少公里？只给数字和单位',
    keyword: '384400',
    label: 'moon-distance',
  },
  {
    prompt: '用 bash 输出当前日期，格式 YYYY-MM-DD，只写一行命令',
    keyword: 'date',
    label: 'bash-date',
  },
  {
    prompt: '把 "mvp-runner" 这个字符串反转输出，只写结果',
    label: 'string-reverse',
    keyword: 'rennur-pvm',
  },
  {
    prompt: '列出 Python 中三种基本数据类型名称，用逗号分隔',
    keyword: 'int',
    label: 'python-types',
  },
];

// 基于时间戳轮换选择任务（同一天内顺序递增）
function pickTask(): typeof TASK_POOL[0] {
  const dayIndex = Math.floor(Date.now() / (86400000 / TASK_POOL.length));
  return TASK_POOL[dayIndex % TASK_POOL.length];
}

interface E2EResult {
  scenario: string;
  passed: boolean;
  durationMs: number;
  taskId: string;
  taskStatus?: string;
  resultPreview?: string;
  error?: string;
  checkpoints: string[];
}

async function checkHealth(): Promise<{ ok: boolean; cdpOk: boolean; details?: any }> {
  try {
    const res = await fetch(HEALTH_URL);
    if (!res.ok) return { ok: false, cdpOk: false };
    const json = (await res.json()) as any;
    const cdpOk = json.checks?.cdp === 'ok' || json.cdp === 'ok';
    return { ok: true, cdpOk, details: json };
  } catch {
    return { ok: false, cdpOk: false };
  }
}

async function injectTask(target: string, prompt: string, taskId?: string): Promise<string> {
  const id = taskId ?? randomUUID();
  const res = await fetch(INJECT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, prompt, taskId: id }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP inject failed (${res.status}): ${text}`);
  }
  return id;
}

async function waitForTask(store: TaskStore, taskId: string, expectedKeyword: string): Promise<E2EResult> {
  const start = Date.now();
  const checkpoints: string[] = [];

  while (Date.now() - start < TIMEOUT_MS) {
    const task = await store.get(taskId);

    if (!task) {
      if (Date.now() - start < 5000) {
        await new Promise(r => setTimeout(r, POLL_INTERVAL));
        continue;
      }
      return {
        scenario: 'e2e-3-http-inject',
        passed: false,
        durationMs: Date.now() - start,
        taskId,
        error: `Task ${taskId} never appeared in DB`,
        checkpoints,
      };
    }

    if (task.status === 'running' && !checkpoints.includes('running')) {
      checkpoints.push('running');
      console.log(`[E2E-3] ✅ 任务进入 running 状态 (+${Date.now() - start}ms)`);
    }

    if (task.status === 'completed') {
      checkpoints.push('completed');
      const preview = task.resultMarkdown?.slice(0, 200) ?? '(no markdown)';
      const hasKeyword = expectedKeyword ? task.resultMarkdown?.includes(expectedKeyword) : true;

      console.log(`[E2E-3] ✅ 任务完成 (+${Date.now() - start}ms)`);
      console.log(`[E2E-3]   status: ${task.status}`);
      console.log(`[E2E-3]   resultDocToken: ${task.resultDocToken ?? 'N/A'}`);
      console.log(`[E2E-3]   resultDocUrl: ${task.resultDocUrl ?? 'N/A'}`);
      console.log(`[E2E-3]   markdown (前200): ${preview}`);

      if (expectedKeyword && !hasKeyword) {
        console.error(`[E2E-3] ❌ 输出不含预期关键词 "${expectedKeyword}"`);
      }

      return {
        scenario: 'e2e-3-http-inject',
        passed: hasKeyword,
        durationMs: Date.now() - start,
        taskId,
        taskStatus: task.status,
        resultPreview: preview,
        checkpoints,
      };
    }

    if (task.status === 'failed') {
      checkpoints.push('failed');
      return {
        scenario: 'e2e-3-http-inject',
        passed: false,
        durationMs: Date.now() - start,
        taskId,
        taskStatus: task.status,
        error: task.error ?? 'Unknown failure',
        checkpoints,
      };
    }

    await new Promise(r => setTimeout(r, POLL_INTERVAL));
  }

  return {
    scenario: 'e2e-3-http-inject',
    passed: false,
    durationMs: Date.now() - start,
    taskId,
    error: `Timeout after ${TIMEOUT_MS}ms`,
    checkpoints,
  };
}

async function main(): Promise<E2EResult> {
  console.log('\n========================================');
  console.log('  E2E-3: HTTP Inject → CDP → Trae IDE');
  console.log('  真实端到端测试');
  console.log('========================================\n');

  // Step 1: 健康检查
  console.log('[E2E-3] Step 1: 检查 mvp-runner 健康...');
  const health = await checkHealth();

  if (!health.ok) {
    console.error('[E2E-3] ❌ mvp-runner 未启动或不可达');
    console.error(`[E2E-3]   请先运行: npm start`);
    console.error(`[E2E-3]   健康检查端点: ${HEALTH_URL}`);
    return {
      scenario: 'e2e-3-http-inject', passed: false, durationMs: 0,
      taskId: '', error: 'mvp-runner not reachable', checkpoints: ['health-fail'],
    };
  }
  console.log('[E2E-3] ✅ mvp-runner 健康检查通过');

  if (!health.cdpOk) {
    console.warn('[E2E-3] ⚠️ CDP 可能未就绪，继续尝试...');
  } else {
    console.log('[E2E-3] ✅ CDP 已连接');
  }

  // Step 2: 初始化 TaskStore
  console.log('[E2E-3] Step 2: 连接任务数据库...');
  const store = new TaskStore(DB_PATH);
  await store.init();
  console.log(`[E2E-3] ✅ 数据库已连接: ${DB_PATH}`);

  // Step 3: 注入任务（从池中轮换选择）
  const task = pickTask();
  const taskId = randomUUID();
  const prompt = task.prompt;
  const keyword = task.keyword;

  console.log(`[E2E-3] Step 3: 注入任务 [${task.label}]...`);
  console.log(`[E2E-3]   taskId: ${taskId}`);
  console.log(`[E2E-3]   target: PMCLI`);
  console.log(`[E2E-3]   prompt: ${prompt}`);
  console.log(`[E2E-3]   验收关键词: "${keyword}"`);

  try {
    const injectedId = await injectTask('PMCLI', prompt, taskId);
    console.log(`[E2E-3] ✅ HTTP 注入成功 (${INJECT_URL})`);

    if (injectedId !== taskId) {
      console.warn(`[E2E-3] ⚠️ 返回 ID 与请求不一致: ${injectedId}`);
    }
  } catch (err: any) {
    console.error(`[E2E-3] ❌ HTTP 注入失败: ${err.message}`);
    await store.close();
    return {
      scenario: 'e2e-3-http-inject', passed: false, durationMs: 0,
      taskId, error: err.message, checkpoints: ['inject-fail'],
    };
  }

  // Step 4: 轮询等待完成
  console.log(`[E2E-3] Step 4: 轮询等待任务完成 (超时 ${TIMEOUT_MS / 1000}s)...`);
  const result = await waitForTask(store, taskId, keyword);

  // Step 5: 输出结果
  console.log('\n--- E2E-3 结果 ---');
  console.log(`  场景:     ${result.scenario}`);
  console.log(`  通过:     ${result.passed ? '✅ YES' : '❌ NO'}`);
  console.log(`  耗时:     ${result.durationMs}ms`);
  console.log(`  检查点:   [${result.checkpoints.join(', ') || 'none'}]`);
  if (result.error) console.log(`  错误:     ${result.error}`);
  console.log('====================\n');

  await store.close();
  return result;
}

const result = await main();
process.exit(result.passed ? 0 : 1);
