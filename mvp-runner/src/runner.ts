// src/runner.ts - MVP Runner 主循环

import fs from 'fs';
import path from 'path';
import { parse as parseYaml } from 'yaml';
import createDebug from 'debug';
import { CDPClient } from './cdp/client.js';
import { switchTask, fillPrompt, submit, waitResponse } from './actions/index.js';
import {
  MvpError,
  SelectorResolutionError,
} from './errors.js';

const debug = createDebug('mvp:runner');

interface TaskConfig {
  id: string;
  slot_index: number;
  prompt: string;
}

interface RunConfig {
  tasks: TaskConfig[];
  output_dir: string;
}

interface TaskResult {
  id: string;
  slotIndex: number;
  prompt: string;
  response: string;
  success: boolean;
  error?: string;
}

/**
 * 运行单轮任务（顺序执行）
 */
export async function run(configPath: string): Promise<TaskResult[]> {
  const configContent = fs.readFileSync(configPath, 'utf-8');
  const config: RunConfig = parseYaml(configContent);

  // 创建输出目录
  const runTimestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = path.resolve(config.output_dir, runTimestamp);
  fs.mkdirSync(runDir, { recursive: true });
  console.log(`Run directory: ${runDir}\n`);

  // 连接 CDP（使用单例）
  const cdp = CDPClient.getInstance();
  console.log('Connecting to Trae via CDP...');

  try {
    await cdp.connect();
    console.log('✅ CDP connected\n');
  } catch (err) {
    console.error(`\n❌ CDP connection failed: ${(err as Error).message}`);
    console.error('Make sure Trae is running with --remote-debugging-port=9222');
    process.exit(1);
  }

  const results: TaskResult[] = [];

  for (const task of config.tasks) {
    console.log(`▶️ Task: ${task.id} (slot ${task.slot_index})`);
    debug('Running task: %o', task);

    try {
      // 1. 切换到目标 slot
      await switchTask(cdp, task.slot_index);
      console.log(`  Switched to slot ${task.slot_index}`);

      // 2. 填充 prompt
      await fillPrompt(cdp, task.prompt);
      console.log('  Prompt filled');

      // 3. 提交
      await submit(cdp);
      console.log('  Submitted');

      // 4. 等待响应
      const response = await waitResponse(cdp, { taskName: task.id, timeoutMs: 300000 });
      console.log(`  ✅ Response received (${response.length} chars)\n`);

      // 保存结果
      const resultFile = path.join(runDir, `${task.id}.md`);
      fs.writeFileSync(resultFile, response, 'utf-8');

      results.push({
        id: task.id,
        slotIndex: task.slot_index,
        prompt: task.prompt,
        response,
        success: true,
      });
    } catch (err) {
      const errorMsg = err instanceof MvpError ? err.message : (err as Error).message;
      console.error(`  ❌ Failed: ${errorMsg}\n`);

      results.push({
        id: task.id,
        slotIndex: task.slot_index,
        prompt: task.prompt,
        response: '',
        success: false,
        error: errorMsg,
      });
    }
  }

  // 保存汇总
  const summaryFile = path.join(runDir, 'summary.json');
  fs.writeFileSync(summaryFile, JSON.stringify({
    timestamp: runTimestamp,
    total: config.tasks.length,
    success: results.filter(r => r.success).length,
    failed: results.filter(r => !r.success).length,
    results,
  }, null, 2), 'utf-8');

  console.log(`\n📊 Summary: ${results.filter(r => r.success).length}/${config.tasks.length} tasks succeeded`);
  console.log(`📁 Results saved to: ${runDir}`);

  return results;
}
