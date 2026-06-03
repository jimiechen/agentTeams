import { LocalFallbackStore } from './local-fallback.js';
import { rmSync, existsSync } from 'node:fs';

const TEST_DIR = './data/test-fallback';

async function main() {
  // 清理
  if (existsSync(TEST_DIR)) rmSync(TEST_DIR, { recursive: true });

  const store = new LocalFallbackStore(TEST_DIR);

  // 1. 保存结果
  const result = store.save({
    taskId: 'task-001',
    target: 'PMCLI',
    content: '# Result\n\nTest output',
    type: 'result',
  });
  console.assert(result.path.includes('task-001.result.md'), 'path should include task id');
  console.assert(result.url.startsWith('file://'), 'url should be file protocol');
  console.log('✅ save result');

  // 2. 读取结果
  const read = store.read('task-001', 'PMCLI', 'result');
  console.assert(read === '# Result\n\nTest output', 'content mismatch');
  console.log('✅ read result');

  // 3. readResult 便捷方法
  const read2 = store.readResult('task-001', 'PMCLI');
  console.assert(read2?.content === '# Result\n\nTest output', 'readResult content mismatch');
  console.log('✅ readResult');

  // 4. 读取不存在的文件
  const notFound = store.read('task-999', 'PMCLI', 'result');
  console.assert(notFound === undefined, 'should return undefined for missing file');
  console.log('✅ read missing');

  // 5. 保存 prompt
  store.save({
    taskId: 'task-002',
    target: 'DEVCLI',
    content: 'Please review the code',
    type: 'prompt',
  });
  const prompt = store.read('task-002', 'DEVCLI', 'prompt');
  console.assert(prompt === 'Please review the code', 'prompt mismatch');
  console.log('✅ save prompt');

  // 清理
  if (existsSync(TEST_DIR)) rmSync(TEST_DIR, { recursive: true });

  console.log('\n🎉 All LocalFallbackStore tests passed!');
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
