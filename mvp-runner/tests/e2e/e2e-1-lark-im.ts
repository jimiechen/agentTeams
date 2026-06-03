#!/usr/bin/env tsx
/**
 * E2E-1: 飞书 IM 基线 — @PMCLI 消息 → Router → Runner → 飞书回执
 *
 * 前置条件:
 *   1. mvp-runner 已启动 (npm start / npm run start:lark)
 *   2. LARK_APP_ID / LARK_APP_SECRET 已配置
 *   3. 测试群 chat_id 已配置 (LARK_CHAT_ID)
 *
 * 验收标准:
 *   - 飞书消息触发后任务被路由到 PMCLI runner
 *   - 任务完成后飞书群收到回执消息（含文档链接）
 *   - tasks.db 记录完整
 *
 * 当前状态: ⚠️ 骨架脚本，需配置飞书凭证后可执行
 */
import { randomUUID } from 'crypto';
import { TaskStore } from '../../src/persist/task-store.js';

const DB_PATH = process.env.TASK_DB_PATH || './data/tasks.db';
const LARK_CHAT_ID = process.env.LARK_CHAT_ID;
const TIMEOUT_MS = 120_000;

async function main() {
  console.log('\n========================================');
  console.log('  E2E-1: 飞书 IM 基线');
  console.log('========================================\n');

  if (!LARK_CHAT_ID) {
    console.error('[E2E-1] ❌ 缺少 LARK_CHAT_ID 环境变量');
    console.error('[E2E-1]   请设置: $env:LARK_CHAT_ID="oc_xxx"');
    process.exit(1);
  }

  const store = new TaskStore(DB_PATH);
  await store.init();

  const taskId = randomUUID();
  console.log(`[E2E-1] taskId: ${taskId}`);
  console.log(`[E2E-1] chatId: ${LARK_CHAT_ID}`);
  console.log(`[E2E-1] ⚠️ 此场景需通过飞书群发送 @PMCLI 消息触发`);
  console.log(`[E2E-1] 或使用 LarkBot API 自动发送（需实现）`);

  // TODO: 实现自动发送飞书消息
  // const larkBot = new LarkBot(process.env.LARK_APP_ID!, process.env.LARK_APP_SECRET!);
  // await larkBot.sendMessage(LARK_CHAT_ID, '@PMCLI E2E-1 test message');

  // TODO: 轮询 TaskStore 等待 completed

  await store.close();
  console.log('[E2E-1] ⏭️ 跳过：骨架模式，待飞书凭证配置后执行完整链路');
}

main().catch(e => { console.error(e); process.exit(1); });
