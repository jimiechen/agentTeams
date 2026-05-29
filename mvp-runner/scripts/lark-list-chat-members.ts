// scripts/lark-list-chat-members.ts
// 用途：列出测试群所有成员的 open_id 和 name，辅助查找 PMCLI / DEVCLI 的 open_id
// 用法：tsx scripts/lark-list-chat-members.ts
// 必须环境变量：LARK_APP_ID / LARK_APP_SECRET / LARK_TEST_CHAT_ID
// 文档：https://open.feishu.cn/document/server-docs/group/chat-member/get

import * as lark from '@larksuiteoapi/node-sdk';

const APP_ID = process.env.LARK_APP_ID;
const APP_SECRET = process.env.LARK_APP_SECRET;
const CHAT_ID = process.env.LARK_TEST_CHAT_ID;

if (!APP_ID || !APP_SECRET || !CHAT_ID) {
  console.error('missing env: LARK_APP_ID / LARK_APP_SECRET / LARK_TEST_CHAT_ID');
  process.exit(64);
}

const client = new lark.Client({
  appId: APP_ID,
  appSecret: APP_SECRET,
  domain: lark.Domain.Feishu,
});

async function main() {
  const resp = await client.im.chatMembers.get({
    path: { chat_id: CHAT_ID! },
    params: { member_id_type: 'open_id', page_size: 100 },
  });

  if (resp.code !== 0) {
    console.error(`API error code=${resp.code} msg=${resp.msg}`);
    process.exit(1);
  }

  console.log('=== chat members ===');
  console.log('open_id'.padEnd(40), 'name');
  console.log('-'.repeat(80));
  for (const m of resp.data?.items || []) {
    console.log((m.member_id || '').padEnd(40), m.name || '(no name)');
  }
  console.log(`-`.repeat(80));
  console.log(`total: ${resp.data?.items?.length || 0}`);
  console.log('\n→ 找到 PMCLI / DEVCLI 后，写入 .env：');
  console.log('   LARK_BOT_OPEN_ID_PMCLI=ou_...');
  console.log('   LARK_BOT_OPEN_ID_DEVCLI=ou_...');
}

main().catch((e) => {
  console.error('FAILED:', e?.message || e);
  process.exit(1);
});
