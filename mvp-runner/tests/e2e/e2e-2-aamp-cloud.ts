#!/usr/bin/env tsx
/**
 * E2E-2: AAMP + 云盘 — dispatch 邮件 → DocEnricher(读云盘) → Runner → 写云盘 result.md
 *
 * 前置条件:
 *   1. mvp-runner 已启动 (npm run start:aamp)
 *   2. AAMP IMAP/SMTP 或 meshmail.ai 凭证已配置
 *   3. DOCSTORE_FOLDER_TOKEN 已配置（云盘可写文件夹）
 *
 * 验收标准:
 *   - AAMP dispatch 邮件被接收并解析
 *   - DocEnricher 从云盘读取 prompt.md 成功
 *   - Runner 执行完成后 result.md 写入云盘
 *   - 文件路径符合规范: /AAMP-Tasks/<YYYY-MM>/<target>/<taskId>/
 *
 * 当前状态: ⚠️ 骨架脚本，需 AAMP + 飞书凭证后可执行
 */
import { randomUUID } from 'crypto';
import { TaskStore } from '../../src/persist/task-store.js';

const DB_PATH = process.env.TASK_DB_PATH || './data/tasks.db';
const DOCSTORE_FOLDER_TOKEN = process.env.DOCSTORE_FOLDER_TOKEN;

async function main() {
  console.log('\n========================================');
  console.log('  E2E-2: AAMP + 云盘 SSOT');
  console.log('========================================\n');

  if (!DOCSTORE_FOLDER_TOKEN) {
    console.error('[E2E-2] ❌ 缺少 DOCSTORE_FOLDER_TOKEN');
    process.exit(1);
  }

  const store = new TaskStore(DB_PATH);
  await store.init();

  const taskId = randomUUID();
  console.log(`[E2E-2] taskId: ${taskId}`);
  console.log(`[E2E-2] folderToken: ${DOCSTORE_FOLDER_TOKEN.slice(0, 12)}...`);
  console.log(`[E2E-2] ⚠️ 此场景需通过 AAMP 发送 task.dispatch 邮件触发`);

  // TODO: 实现 AAMP dispatch 邮件发送
  // const aampOutbound = new AampOutbound(...);
  // await aampOutbound.sendDispatch({ taskId, target: 'PMCLI', prompt: '' });

  // TODO: 轮询直到收到 task.result 回执
  // TODO: 用 LarkDocStore.readMarkdown 验证 result.md 存在

  await store.close();
  console.log('[E2E-2] ⏭️ 跳过：骨架模式，待 AAMP 凭证配置后执行完整链路');
}

main().catch(e => { console.error(e); process.exit(1); });
