#!/usr/bin/env tsx
/**
 * E2E Test Runner (真实端到端版)
 * 用法: npx tsx tests/e2e/runner.ts [all | e2e-1 | e2e-2 | e2e-3 | e2e-4 | e2e-5]
 *
 * 场景说明:
 *   e2e-1: 飞书 IM 基线 (@PMCLI → Router → Runner → 飞书回执)
 *   e2e-2: AAMP + 云盘 (dispatch → DocEnricher → Runner → result.md)
 *   e2e-3: HTTP 注入 (POST /api/inject → CDP → Trae IDE) ← 最易跑通
 *   e2e-4: 并发 + 幂等 (多入口同时进，chatMutex 串行)
 *   e2e-5: 故障兜底 (DocStore 失败 → LocalFallback 降级)
 */

const scenarios = [
  { id: 'e2e-1', name: '飞书 IM 基线', script: './tests/e2e/e2e-1-lark-im.ts', needs: ['LARK_CHAT_ID'] },
  { id: 'e2e-2', name: 'AAMP + 云盘', script: './tests/e2e/e2e-2-aamp-cloud.ts', needs: ['DOCSTORE_FOLDER_TOKEN'] },
  { id: 'e2e-3', name: 'HTTP 注入', script: './tests/e2e/e2e-3-http-inject.ts', needs: [] },
  { id: 'e2e-4', name: '并发 + 幂等', script: './tests/e2e/e2e-4-concurrent.ts', needs: [] },
  { id: 'e2e-5', name: '故障兜底', script: './tests/e2e/e2e-5-fallback.ts', needs: [] },
];

const target = process.argv[2] || 'all';

function checkEnv(needs: string[]): boolean {
  for (const key of needs) {
    if (!process.env[key]) {
      return false;
    }
  }
  return true;
}

import { execFileSync, spawnSync } from 'child_process';

function runScript(scriptPath: string): { code: number; output: string; duration: number } {
  const start = Date.now();
  try {
    const result = spawnSync(
      'npx', ['tsx', scriptPath],
      { shell: true, encoding: 'utf8', timeout: 180000 }
    );
    return {
      code: result.status ?? (result.error ? 1 : 0),
      output: result.stdout ? result.stdout.toString() : '',
      duration: Date.now() - start,
    };
  } catch (err: any) {
    return { code: 1, output: String(err), duration: Date.now() - start };
  }
}

console.log('\n========================================');
console.log(`  mvp-runner E2E Test Suite (真实端到端)`);
console.log(`  Target: ${target}`);
console.log('========================================\n');

if (target === 'all') {
  const results: Array<{ id: string; passed: boolean; duration: number; skipped?: boolean; reason?: string }> = [];

  for (const s of scenarios) {
    console.log(`\n--- [${s.id}] ${s.name} ---`);

    // 检查环境变量
    if (!checkEnv(s.needs)) {
      console.log(`  ⏭️ 跳过：缺少环境变量 ${s.needs.join(', ')}`);
      results.push({ ...s, passed: false, skipped: true, reason: `missing env: ${s.needs.join(', ')}` });
      continue;
    }

    const r = runScript(s.script);
    console.log(r.output);
    console.log(`  ${r.code === 0 ? '✅ PASS' : '❌ FAIL'} (${r.duration}ms)`);
    results.push({ ...s, passed: r.code === 0, duration: r.duration });
  }

  const passed = results.filter(r => r.passed).length;
  const skipped = results.filter(r => r.skipped).length;
  const failed = results.length - passed - skipped;

  console.log('\n========================================');
  console.log(`  结果: ${passed} 通过 / ${skipped} 跳过 / ${failed} 失败`);
  if (failed === 0 && skipped > 0) console.log(`  ⚠️  ${skipped} 个场景因缺少凭证跳过（骨架模式）`);
  else if (passed === results.length) console.log('  🎉 全部通过！');
  else console.log(`  ❌ ${failed} 个场景失败`);
  console.log('========================================\n');

  process.exit(failed > 0 ? 1 : 0);
} else {
  const s = scenarios.find(x => x.id === target);
  if (!s) {
    console.error(`未知目标: ${target}`);
    console.error(`可用: all, ${scenarios.map(x => x.id).join(', ')}`);
    process.exit(1);
  }

  if (!checkEnv(s.needs)) {
    console.error(`缺少环境变量: ${s.needs.join(', ')}`);
    process.exit(1);
  }

  const r = runScript(s.script);
  process.stdout.write(r.output);
  process.exit(r.code);
}
