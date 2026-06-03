const groups: Record<string, Array<[string, string]>> = {
  '启动': [
    ['npm run dev', '开发模式'],
    ['npm start', '完整生产模式'],
    ['npm run start:lark', '仅飞书 IM 入口'],
    ['npm run start:aamp', '仅 AAMP 入口'],
  ],
  '测试': [
    ['npm test', '单元测试'],
    ['npm run test:watch', '监听模式'],
    ['npm run test:integration', '集成测试'],
    ['npm run test:all', '全量测试'],
    ['npm run test:coverage', '覆盖率报告'],
  ],
  'E2E': [
    ['npm run e2e', '5 个端到端场景'],
    ['npm run e2e:1', '飞书 IM 基线'],
    ['npm run e2e:2', 'AAMP + 云盘'],
    ['npm run e2e:3', 'HTTP 注入'],
    ['npm run e2e:4', '并发 + 幂等'],
    ['npm run e2e:5', '故障兜底'],
  ],
  'POC': [
    ['npm run poc:meshmail', 'meshmail 自环路'],
    ['npm run poc:imap', 'IMAP/SMTP 连通性'],
    ['npm run poc:pingpong', '双邮箱 ping-pong'],
  ],
  '任务派发': [
    ['npm run send -- --target PMCLI --prompt "..."', '发送任务'],
    ['npm run send -- --doc-token doc_xxx', '从云盘 prompt'],
  ],
  '检查': [
    ['npm run check:env', '环境变量校验'],
    ['npm run check:cdp', 'CDP 端口检查'],
    ['npm run check:health', '/health 接口'],
    ['npm run typecheck', 'TS 类型检查'],
    ['npm run lint', 'ESLint'],
  ],
  '运维': [
    ['npm run db:stats', '任务统计'],
    ['npm run db:reset', '重置任务库'],
  ],
};

console.log('\n  mvp-runner 命令清单 (Windows 友好)\n');
for (const [group, cmds] of Object.entries(groups)) {
  console.log(`  【${group}】`);
  for (const [cmd, desc] of cmds) {
    console.log(`    ${cmd.padEnd(56)} ${desc}`);
  }
  console.log();
}
