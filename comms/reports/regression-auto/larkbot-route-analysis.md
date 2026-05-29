# LarkBot 路由实现调研报告

## 1. grep 命中文件清单

| 文件路径 | 命中行数 | 说明 |
|---|---|---|
| `src/lark/client.ts` | ~40 行 | LarkBot 主类，消息接收与路由判定 |
| `src/lark/parser.ts` | ~73 行 | 命令解析器，提取 mention 任务名称 |

## 2. 当前路由策略判定

路由类型：
- [x] **类型 1**：`mentions[].name` 匹配 keyword（`PMCLI` / `DEVCLI`）
- [x] **类型 2**：`content.text` 文本正则匹配 `@PMCLI` / `@DEVCLI`
- [ ] 类型 3：`sender.sender_id.open_id` 路由
- [ ] 类型 4：未实现 mention 路由

**结论**：当前为 **类型 1 + 类型 2 混合路由**，两种路径任一命中即可触发 handler。

### 关键代码片段

```typescript
// src/lark/client.ts:L95-L115
const mentions: Array<{ key: string; name: string; id: any }> = msg.mentions ?? [];
const hitByMention = mentions.some(
  m => (m.name ?? '').toUpperCase() === this.mentionKeyword.toUpperCase(),
);

const keywordPattern = new RegExp(`@?${escapeRegExp(this.mentionKeyword)}`, 'i');
const hitByText = keywordPattern.test(rawText);

if (!hitByMention && !hitByText) {
  log('skip: no @%s mention in text="%s"', this.mentionKeyword, rawText.slice(0, 50));
  return { code: 0 };
}
```

```typescript
// src/lark/parser.ts:L12-L22
export function extractMentionTask(rawText: string): string | null {
  for (const task of SUPPORTED_TASKS) {
    const regex = new RegExp(`@\\b${task}\\b`, 'i');
    if (regex.test(rawText)) {
      return task;
    }
  }
  return null;
}
```

## 3. 是否需要 LarkBot 侧补丁

**不需要。**

原因：
1. `send-lark-msg.ts` 发送 `<at user_id="ou_xxx">PMCLI</at>` 后，飞书服务端会在 `mentions` 数组中填充 `name: "PMCLI"`
2. `hitByMention` 逻辑会按 `mentions[].name` 匹配 keyword，命中条件与纯文本 `@PMCLI` 完全一致
3. `cleanedText` 替换逻辑也会把 `@_user_xxx` 占位符替换回 `@PMCLI`，parser 侧无感知差异

## 4. 阻塞主控决策的问题

无阻塞项。LarkBot 侧无需修改，可直接进入 smoke test。

---

*报告生成时间：2026-05-21*
