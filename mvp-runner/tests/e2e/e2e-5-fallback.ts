#!/usr/bin/env tsx
/**
 * E2E-5: 故障兜底 — DocStore 失败 → LocalFallbackStore 降级
 *
 * 前置条件:
 *   1. mvp-runner 已启动
 *   2. 故意将 DOCSTORE_FOLDER_TOKEN 设为无效值
 *   3. CDP 可用（Runner 能正常执行）
 *
 * 验收标准:
 *   - DocStore 写入失败时自动降级
 *   - LocalFallbackStore 触发，本地 fallback/ 目录有文件
 *   - tasks.db 状态仍然是 completed（不是 failed）
 *   - AAMP 回执邮件含 fallbackInline 标记（如适用）
 *
 * 当前状态: ⚠️ 骨架脚本，需故意制造故障后可执行
 */
import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';

async function main() {
  console.log('\n========================================');
  console.log('  E2E-5: 故障兜底 (LocalFallback)');
  console.log('========================================\n');

  const fallbackDir = path.join(os.tmpdir(), 'test-e2e5-fallback');

  console.log(`[E2E-5] fallback 目录: ${fallbackDir}`);
  console.log(`[E2E-5] ⚠️ 此场景需要:`);
  console.log(`[E2E-5]   1. 设置 DOCSTORE_FOLDER_TOKEN=invalid_token`);
  console.log(`[E2E-5]   2. 重启 mvp-runner`);
  console.log(`[E2E-5]   3. 执行 HTTP 注入触发任务`);
  console.log(`[E2E-5]   4. 验证本地 fallback 文件生成`);

  // 清理旧数据
  if (fs.existsSync(fallbackDir)) {
    fs.rmSync(fallbackDir, { recursive: true });
  }

  // TODO: 触发任务并验证降级路径
  // const taskId = await injectTask('PMCLI', 'trigger fallback test');
  // const task = await pollUntilComplete(taskId);
  // assert(task.status === 'completed');
  // assert(fs.existsSync(path.join(fallbackDir, 'PMCLI', `${taskId}.result`)));

  console.log('[E2E-5] ⏭️ 跳过：骨架模式，需故障模拟环境后执行');
}

main().catch(e => { console.error(e); process.exit(1); });
