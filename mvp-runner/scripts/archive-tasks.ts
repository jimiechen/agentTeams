#!/usr/bin/env tsx
/**
 * 归档脚本：将已完成/失败超过 N 天的任务从 SQLite 归档到 JSONL 文件
 * 用法: npx tsx scripts/archive-tasks.ts [--days=7] [--output=./data/archive]
 */
import { TaskStore } from '../src/persist/task-store.js';
import { mkdirSync, appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const daysArg = args.find((a) => a.startsWith('--days='));
const outputArg = args.find((a) => a.startsWith('--output='));

const DAYS = Number(daysArg?.replace('--days=', '') || 7);
const OUTPUT_DIR = outputArg?.replace('--output=', '') || './data/archive';

async function main() {
  const store = new TaskStore();
  await store.init();

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - DAYS);
  const cutoffStr = cutoff.toISOString();

  const all = await store.getRecentTasks(10000);
  const toArchive = all.filter((t) => {
    if (t.status !== 'completed' && t.status !== 'failed') return false;
    return t.completedAt && t.completedAt < cutoffStr;
  });

  if (toArchive.length === 0) {
    console.log('No tasks to archive.');
    await store.close();
    return;
  }

  mkdirSync(OUTPUT_DIR, { recursive: true });
  const fileName = `tasks-${new Date().toISOString().split('T')[0]}.jsonl`;
  const filePath = path.join(OUTPUT_DIR, fileName);

  for (const task of toArchive) {
    appendFileSync(filePath, JSON.stringify(task) + '\n', 'utf-8');
  }

  console.log(`Archived ${toArchive.length} tasks to ${filePath}`);
  await store.close();
}

main().catch((err) => {
  console.error('Archive failed:', err);
  process.exit(1);
});
