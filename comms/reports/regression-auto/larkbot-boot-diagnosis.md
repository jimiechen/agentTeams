# LarkBot 启动诊断报告

## 执行时间
2026-05-21 23:02 CST

## Step D.1: 启动日志

### 关键启动日志片段

```
[2026-05-21T15:02:30.353Z] [INFO] === Multi-Task Runner 启动 ===
[2026-05-21T15:02:30.384Z] [INFO] 配置加载完成
[2026-05-21T15:02:30.397Z] [INFO] Loaded 4 workspaces: DEVCLI, PMCLI, TESTCLI, Wikibot
[2026-05-21T15:02:30.733Z] [INFO] CDP connected
[2026-05-21T15:02:30.942Z] [INFO] LarkBot started: DEVCLI
[2026-05-21T15:02:30.968Z] [INFO] LarkBot started: PMCLI
[2026-05-21T15:02:30.975Z] [INFO] LarkBot started: TESTCLI
[2026-05-21T15:02:30.982Z] [INFO] LarkBot started: Wikibot
[2026-05-21T15:02:30.987Z] [INFO] LarkBot started: Wikibot
[2026-05-21T15:02:30.990Z] [INFO] All Lark WS listening (5 bots)
[2026-05-21T15:02:31.813Z] [INFO] Online notice sent: DEVCLI
[2026-05-21T15:02:32.386Z] [INFO] Online notice sent: PMCLI
[2026-05-21T15:02:32.925Z] [INFO] Online notice sent: TESTCLI
[2026-05-21T15:02:33.472Z] [INFO] Online notice sent: Wikibot
[2026-05-21T15:02:33.890Z] [INFO] Online notice sent: Wikibot
[2026-05-21T15:02:33.892Z] [INFO] 🚀 Multi-Task Runner is up with 5 bots
```

### 含 lark 关键字的所有行

```
[2026-05-21T15:02:30.942Z] [INFO] LarkBot started: DEVCLI
[2026-05-21T15:02:30.968Z] [INFO] LarkBot started: PMCLI
[2026-05-21T15:02:30.975Z] [INFO] LarkBot started: TESTCLI
[2026-05-21T15:02:30.982Z] [INFO] LarkBot started: Wikibot
[2026-05-21T15:02:30.987Z] [INFO] LarkBot started: Wikibot
[2026-05-21T15:02:30.990Z] [INFO] All Lark WS listening (5 bots)
```

## Step D.2: 判定结论

| 检查项 | 结果 | 说明 |
|---|---|---|
| 工作空间加载 | ✅ 正常 | Loaded 4 workspaces: DEVCLI, PMCLI, TESTCLI, Wikibot |
| LarkBot 启动 | ✅ 正常 | 5 个 bot 全部启动成功 |
| WS 连接 | ✅ 正常 | `ws client ready` x5 |
| 上线通知 | ✅ 正常 | 5 个 bot 都发送了上线通知 |
| **消息接收** | ❌ **异常** | 真人手发 `@PMCLI 测试` 后，日志无任何变化 |

### 异常发现

**Wikibot 被启动了两次**：
- `LarkBot started: Wikibot` 出现两次
- `Online notice sent: Wikibot` 出现两次
- 原因：`loadWorkspaces()` 和 `loadWikiBotConfig()` 都加载了 Wikibot 配置

## Step D.3: 真人手发测试结果

**测试时间**: 2026-05-21 23:05 CST  
**测试内容**: 在飞书群 `oc_9f741c1f2d5b1fc1e98a0b42c04283c5` 手动发送 `@PMCLI 测试`  
**测试结果**: ❌ **无响应**

**终端日志表现**:  
- 没有任何新的日志输出
- 没有 `Received message event` 或 `message_check` 或 `message_received` 日志
- 没有 `inbound id=` 日志

## 根因判定

根据判定矩阵：
- LarkBot 启动正常 ✅
- 真人手发消息无响应 ❌
- **结论：权限缺失，需进入 Step E**

可能缺失的权限：
1. `im:message.group_at_msg:readonly` - 接收群聊中@机器人消息事件
2. `im:message.group_at_msg.include_bot:readonly` - 获取群组中其他机器人和用户@当前机器人的消息

## 下一步

进入 Step E：权限配置核对

---

**报告产出时间**: 2026-05-21 23:05 CST  
**报告路径**: `comms/reports/regression-auto/larkbot-boot-diagnosis.md`
