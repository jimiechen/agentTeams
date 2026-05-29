// scripts/send-lark-msg.ts
// ─────────────────────────────────────────────────────────────────
// 用途：调飞书 OpenAPI 发"带 @mention"的文本消息到测试群
//       触发 mvp-runner LarkBot 的 PMCLI / DEVCLI 路由
//
// 说明：
//   - PMCLI/DEVCLI 是 Trae IDE 工作空间任务，不是飞书机器人
//   - 所有任务在同一个群聊中，LarkBot 通过文本内容 @PMCLI/@DEVCLI 路由
//   - 本脚本使用应用身份（tenant_access_token）发送消息
//   - 注意：应用自消息不会触发本应用的 WS 事件，需由另一个应用或用户发送
//
// 用法：
//   tsx scripts/send-lark-msg.ts <PMCLI|DEVCLI> "<prompt 内容>"
// 例：
//   tsx scripts/send-lark-msg.ts PMCLI "写一个 hello world 的 python 函数"
//
// 必须环境变量：
//   LARK_APP_ID                 飞书自建应用 App ID
//   LARK_APP_SECRET             飞书自建应用 App Secret
//   LARK_TEST_CHAT_ID           测试群 chat_id（oc_ 前缀）
//
// 退出码：
//   0   发送成功
//   64  参数或环境变量错误
//   1   飞书 API 调用失败
// ─────────────────────────────────────────────────────────────────

import * as lark from '@larksuiteoapi/node-sdk';

// ---------- 1. 环境变量校验 ----------
const APP_ID = process.env.LARK_APP_ID;
const APP_SECRET = process.env.LARK_APP_SECRET;
const CHAT_ID = process.env.LARK_TEST_CHAT_ID;

function fail(msg: string, code = 64): never {
  console.error(`[send-lark-msg] ERROR: ${msg}`);
  process.exit(code);
}

if (!APP_ID) fail('missing env LARK_APP_ID');
if (!APP_SECRET) fail('missing env LARK_APP_SECRET');
if (!CHAT_ID) fail('missing env LARK_TEST_CHAT_ID');
if (!CHAT_ID.startsWith('oc_')) {
  fail(`LARK_TEST_CHAT_ID must start with "oc_", got: ${CHAT_ID}`);
}

// ---------- 2. CLI 参数校验 ----------
const botKey = (process.argv[2] || '').toUpperCase();
const promptBody = process.argv[3];

if (!['PMCLI', 'DEVCLI'].includes(botKey)) {
  fail('usage: tsx scripts/send-lark-msg.ts <PMCLI|DEVCLI> "<prompt>"');
}
if (!promptBody || promptBody.trim().length === 0) {
  fail('prompt body is empty');
}

// ---------- 3. 构造 @mention 消息 ----------
const text = `@${botKey} ${promptBody}`;
const content = JSON.stringify({ text });

// ---------- 4. 发送（使用应用身份） ----------
const client = new lark.Client({
  appId: APP_ID,
  appSecret: APP_SECRET,
  domain: lark.Domain.Feishu,
});

async function main() {
  const sentAt = new Date().toISOString();
  console.log(`[send-lark-msg] sentAt=${sentAt}`);
  console.log(`[send-lark-msg] bot=${botKey}`);
  console.log(`[send-lark-msg] chatId=${CHAT_ID}`);
  console.log(`[send-lark-msg] prompt=${promptBody}`);
  console.log(`[send-lark-msg] content payload=${content}`);

  const resp = await client.im.message.create({
    params: { receive_id_type: 'chat_id' },
    data: {
      receive_id: CHAT_ID!,
      msg_type: 'text',
      content,
    },
  });

  if (resp.code !== 0) {
    console.error(`[send-lark-msg] API returned non-zero code=${resp.code} msg=${resp.msg}`);
    process.exit(1);
  }

  console.log(`[send-lark-msg] OK message_id=${resp.data?.message_id}`);
  console.log(`[send-lark-msg] full response:`);
  console.log(JSON.stringify(resp.data, null, 2));
}

main().catch((e) => {
  console.error('[send-lark-msg] FAILED:', e?.message || e);
  if (e?.response?.data) {
    console.error('[send-lark-msg] api error detail:', JSON.stringify(e.response.data, null, 2));
  }
  process.exit(1);
});
