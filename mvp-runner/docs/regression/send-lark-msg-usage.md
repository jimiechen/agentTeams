# send-lark-msg.ts 使用指南

## 1. 前置条件
- 飞书自建应用已创建并开通 `im:message:send_as_bot` 权限
- 应用机器人已被加入测试群
- PMCLI / DEVCLI 两个 bot 已被加入同一测试群
- mvp-runner 主进程在跑，LarkBot WS 已连接

## 2. 获取必要 ID

### 2.1 测试群 chat_id
- 方法 A：在飞书 PC 端右键群名 → "群信息" → 复制群 ID（`oc_` 前缀）
- 方法 B：调 GET /open-apis/im/v1/chats 列出所有群

### 2.2 bot 的 open_id
**首选**：`tsx scripts/lark-list-chat-members.ts`

**备选**：飞书开放平台 → 应用详情 → 凭证页

> 注意：调用群成员接口需要 `im:chat:readonly` 或 `im:chat` 权限。如应用未开通，改用飞书开放平台后台手动获取。

## 3. 单条发送

```bash
cd mvp-runner
npx tsx scripts/send-lark-msg.ts PMCLI "写一个 hello world"
```

## 4. Step 2 并发触发

```bash
cd mvp-runner
bash scripts/regression-step2.sh
```

## 5. 验证 mention 是否生效

不要只看飞书群 UI（蓝色块不代表生效），必须看 mvp-runner runner.log：

```bash
grep "mentions" logs/runner.log | tail -5
```

应看到 mentions 数组里 `id.open_id` 字段非空。

## 6. 常见错误

| 错误 | 原因 | 解决 |
|---|---|---|
| `code=99991663` | tenant_access_token 失效 | sdk 自动刷新，重试 |
| `code=230002` | bot 没在该群 | 把 bot 加到群里 |
| mentions 数组为空 | open_id 错误或非 `ou_` 格式 | 重跑 `lark-list-chat-members` 核对 |
| `missing env LARK_BOT_OPEN_ID_PMCLI` | 环境变量未配置 | 写入 `.env` 后重新加载 |

## 7. 环境变量清单

| 变量名 | 说明 | 示例 |
|---|---|---|
| `LARK_APP_ID` | 飞书自建应用 App ID | `cli_a9645d1646a31bc9` |
| `LARK_APP_SECRET` | 飞书自建应用 App Secret | `X56Mx...` |
| `LARK_TEST_CHAT_ID` | 测试群 chat_id | `oc_9f741c...` |
| `LARK_BOT_OPEN_ID_PMCLI` | PMCLI bot open_id | `ou_xxxxxxxx` |
| `LARK_BOT_OPEN_ID_DEVCLI` | DEVCLI bot open_id | `ou_xxxxxxxx` |
