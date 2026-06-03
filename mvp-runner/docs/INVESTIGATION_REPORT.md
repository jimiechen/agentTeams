# 调研报告：飞书消息 → CDP 执行 完整链路分析

> 日期: 2026-06-03
> 触发: 主控评审 E2E-3 发现 prompt 发到了 SOLO Agent 而非 PMCLI 智能体

***

## 1. 架构总览（5 层）

```
┌──────────┐    ┌──────────┐    ┌─────────┐    ┌──────────┐    ┌──────────────┐
│ Transport │ →  │  Router  │ →  │ Runner   │ →  │ CDP Actions│ →  │ Trae IDE     │
│ (入口)    │    │ (路由)   │    │ (执行器) │    │ (DOM操作) │    │ (Agent执行)  │
└──────────┘    └──────────┘    └─────────┘    └──────────┘    └──────────────┘
```

## 2. 完整调用链（逐层追踪）

### Layer 1: Transport — 飞书消息接收

**文件**: [lark-im.transport.ts](src/transports/lark-im.transport.ts)

```typescript
// L14: handleMessage()
handleMessage(message: LarkMessage) {
  // L17: 过滤 — 只处理包含 @PMCLI / @DEVCLI / @QuantBot 的消息
  if (!text.includes('@PMCLI') && !text.includes('@DEVCI') && !text.includes('@QuantBot')) {
    return;  // 忽略非任务消息
  }

  // L21: 提取 target — 硬编码映射
  const target = this.routeTarget(text);  // @PMCLI → 'PMCLI'

  // L22: 清洗 prompt — 去掉 mention 标签
  const prompt = text.replace(/@PMCLI|@DEVCLI|@QuantBot/g, '').trim();

  // L24-34: 构建 TaskRequest
  const req: TaskRequest = {
    taskId: uuidv4(),
    source: 'lark-im',
    target,        // ← 'PMCLI'
    prompt,        // ← 纯文本内容
    priority: 'normal',
    origin: { larkChatId, larkUserId },
  };

  // L37: 回调到 router
  this.onTask(req);  // → router.dispatch(req)
}
```

**输入/输出**:

| 输入                                             | 输出                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------- |
| 飞书消息 `"@PMCLI 用Python写一行print('hello world')"` | `TaskRequest { target:'PMCLI', prompt:"用Python写一行print('hello world')" }` |

**问题点 P1**: `routeTarget()` 硬编码了 3 个目标，新增智能体需改代码。

***

### Layer 2: Router — 任务路由分发

**文件**: [router.ts](src/core/router.ts)

```typescript
// L23: dispatch()
async dispatch(req: TaskRequest): Promise<void> {
  // L25-31: 幂等检查 + 持久化
  if (await taskStore.isDuplicate(req.taskId)) return;
  await taskStore.saveTask(req);  // status = 'pending'

  // L35-37: 文档增强（可选）
  const enriched = docEnricher ? await docEnricher.enrich(req) : req;

  // L39: 查找 runner — 用 target 作为 key
  const runner = this.runners[enriched.target];  // runners['PMCLI']

  // L41-43: 兜底
  if (!runner) throw new Error(`No runner for ${enriched.target}`);

  // L45: 执行
  await runner.run(enriched);
}
```

**Runner 注册** ([index.ts:66-79](src/index.ts#L66-L79)):

```typescript
// 注册时 key = 'PMCLI'，与 transport 的 routeTarget() 返回值匹配
router.register('PMCLI', new PMCLIRunner('PMCLI', emitter, docStore, folderResolver));
router.register('DEVCLI', new DEVCLIRunner('DEVCLI', emitter, docStore, folderResolver));
router.register('QuantBot', new QuantRunner('QuantBot', emitter, docStore, folderResolver));
```

**输入/输出**:

| 输入                   | 输出                          |
| -------------------- | --------------------------- |
| `req.target='PMCLI'` | `runners['PMCLI'].run(req)` |

**此层无问题** ✅ — 路由逻辑正确，key 匹配无误。

***

### Layer 3: Runner — 任务编排

**文件**: [base.ts](src/runners/base.ts) + [pmcli.runner.ts](src/runners/pmcli.runner.ts)

```typescript
// base.ts:25 - run()
async run(req: TaskRequest): Promise<void> {
  await withChatMutex(`run-${this.id}`, async () => {  // 串行锁
    await taskStore?.markRunning(taskId);
    emitter.emitEvent({ kind: 'ack', taskId, target });

    try {
      const result = await this._execute(req);  // ← 子类实现

      // 写入结果...
      await taskStore?.markCompleted(taskId, token, url, markdown);
      emitter.emitEvent({ kind: 'result', ... });
    } catch (e) {
      await taskStore?.markFailed(taskId, e.message);
      emitter.emitEvent({ kind: 'result', status:'failed', ... });
    }
  });
}
```

```typescript
// pmcli.runner.ts:10 - _execute()
protected async _execute(req: TaskRequest): Promise<RunnerOutput> {
  const cdp = CDPClient.getInstance();
  await cdp.connect();

  await switchTask(cdp, 0);       // ★ 问题点：硬编码 slot=0
  await fillPrompt(cdp, req.prompt);
  await submit(cdp);              // Enter 键
  const output = await waitResponse(cdp, { taskName: 'PMCLI', timeoutMs: 300000 });
  return { status: 'completed', markdown: output };
}
```

**输入/输出**:

| 输入                                   | 输出                                 |
| ------------------------------------ | ---------------------------------- |
| `req.target='PMCLI'`, `prompt='...'` | `RunnerOutput { markdown: '...' }` |

**问题点 P2**: `switchTask(cdp, 0)` 的 `0` 是硬编码索引，没有利用 `req.target` 或 `this.id`（都是 `'PMCLI'`）。

***

### Layer 4: CDP Actions — DOM 操作

#### 4a. switchTask — 切换智能体 ⚠️ **核心故障点**

**文件**: [switch-task.ts](src/actions/switch-task.ts)

**旧代码（已过时）**:

```typescript
const TASK_ITEM_SELECTOR = '.index-module__task-item___zOpfg';  // ❌ 不存在！
// 点击 items[slot]
```

**新代码（2026-06-03 重写）**:

```typescript
const AGENT_MAP = { 0: 'PMCLI', 1: 'DEVCI', 2: 'TESTCLI' };
// 通过 .ai-agent-list-item-name 找 PMCLI → 点击其容器 #custom_xxx
```

**CDP DOM 探测结果（2026-06-03 09:20）**:

```
实际 DOM 结构:
┌─────────────────────────────────────────────────────┐
│ monaco-workbench                                     │
│ ├── icube-switch-ai-sidebar-btn-container            │  ← AI 侧边栏切换按钮
│ │   └── .icube-switch-ai-sidebar-btn                 │
│ ├── #icube-modules-ai-custom-agent-list-pane-container│ ← 智能体列表容器
│ │   └── .sc-eZCUIh.grNTNk                            │
│ │       └── #custom_69f436808384b731896c7754         │ ← PMCLI 容器
│ │           └── .ai-agent-list-item-name = "PMCLI"   │ ← 选择器 ✅
│ ├── .chat-input-v2-input-box-editable                │ ← 聊天输入框
│ └── ai-agent-chat-history-container                  │ ← 聊天历史
└─────────────────────────────────────────────────────┘
```

**问题点 P3（已部分修复）**:

* ❌ 旧选择器 `.index-module__task-item___zOpfg` 在当前 Trae IDE 中不存在

* ✅ 新选择器 `.ai-agent-list-item-name` 可正确找到 PMCLI 元素

* ⚠️ **未验证**: AI 侧边栏是否可见/展开。如果侧边栏折叠，点击无效

#### 4b. fillPrompt — 填充输入框

**文件**: [fill-prompt.ts](src/actions/fill-prompt.ts)

* 选择器: `.chat-input-v2-input-box-editable` ✅ 存在且可见

* 方法: `CDP.Input.insertText({ text: prompt })`

* **问题**: 如果没切换到 PMCLI 聊天面板，这个输入框属于当前活跃的 Agent（即 SOLO Agent）

#### 4c. submit — 提交

**文件**: [submit.ts](src/actions/submit.ts)

* 方法: `CDP.Input.dispatchKeyEvent({ key: 'Enter' })`

* 无问题 ✅

#### 4d. waitResponse — 等待完成

**文件**: [wait-response.ts](src/actions/wait-response.ts)

* 轮询 DOM 检测 5 种信号（按钮状态、输出内容等）

* 超时: 300s

* **问题**: 如果 prompt 发给了 SOLO Agent，这里读到的也是 SOLO Agent 的输出

***

### Layer 5: Trae IDE Agent — 实际执行

Trae IDE 内置的 AI Agent 执行 prompt 并返回结果。mvp-runner 通过 CDP 读取 `.chat-turn` 的 innerText 获取输出。

**关键发现**: 当前所有 E2E 测试的输出都以 `SOLO Agent\n手动终止输出` 或 `SOLO Agent\n思考过程...` 开头，证明 prompt **确实发到了 SOLO Agent** 而不是 PMCLI。

***

## 3. 问题汇总

| ID     | 严重度   | 层          | 问题                                           | 状态        |
| ------ | ----- | ---------- | -------------------------------------------- | --------- |
| P1     | 低     | Transport  | `routeTarget()` 硬编码 3 个目标                    | 已知，暂不影响   |
| **P2** | **高** | Runner     | `switchTask(cdp, 0)` 硬编码 slot=0，未使用动态 target | **根因之一**  |
| **P3** | **高** | CDP Action | switchTask 旧选择器过时，新选择器未验证侧边栏可见性              | **根因之二**  |
| P4     | 中     | CDP Action | recover.ts 手动终止按钮点击干扰 Agent 执行               | 已注释(0603) |
| P5     | 中     | Persist    | base.ts markCompleted 缺 resultMarkdown 参数    | 已修复       |

***

## 4. HTTP /api/inject 入口（新增）

**文件**: [http-server.ts](src/health/http-server.ts) (2026-06-03 新增)

```
POST /api/inject  Body: { target, prompt, taskId }
  → HealthHttpServer.dispatchFn(req)
  → router.dispatch(req)        // 与飞书入口共享同一链路
  → runners[target].run(req)    // 同样走到 switchTask(cdp, 0)
```

**结论**: `/api/inject` 和飞书 IM 走完全相同的链路，问题同样存在于 CDP 层。

***

## 5. 修复方案

### 方案 A: 修复 switch-task.ts（推荐）

```
switchTask(cdp, slot) 修改为:
  ① 检测 AI 侧边栏是否可见
     └─ 不可见 → 点击 .icube-switch-ai-sidebar-btn 展开
  ② 通过 .ai-agent-list-item-name 查找目标智能体
     └─ 支持 slot 索引 / 名称字符串 / PMCLI Runner 的 this.id
  ③ 点击目标智能体项
  ④ 等待 2s 面板切换
  ⑤ 验证: 检查聊天区域上下文确认已切换
```

### 方案 B: PMCLIRunner 传入动态参数

```typescript
// 改前
await switchTask(cdp, 0);

// 改后: 使用 Runner 自身的 id
await switchTask(cdp, this.id);  // 'PMCLI'
```

### 方案 C: 增加 CDP 操作日志

在每步 CDP 操作后记录截图/DOM 快照，便于调试。

***

## 6. 数据流图（修复前后对比）

### 修复前（当前行为 — BUG）

```
@PMCLI 写hello → LarkImTransport → {target:'PMCLI'} → Router
  → PMCLIRunner._execute()
    → switchTask(cdp, 0) → 选择器不存在/点击无效 → 未切换!
    → fillPrompt → 写入 SOLO Agent 的输入框  ← BUG
    → submit → SOLO Agent 执行
    → waitResponse → 读到 SOLO Agent 输出
    → 结果: "SOLO Agent\n手动终止输出"  ← 错误!
```

### 修复后（预期行为）

```
@PMCLI 写hello → LarkImTransport → {target:'PMCLI'} → Router
  → PMCLIRunner._execute()
    → switchTask(cdp, 'PMCLI')
      → 展开 AI 侧边栏 (如需要)
      → 点击 .ai-agent-list-item-name="PMCLI"
      → 等待面板切换 ✓
      → 验证输入框上下文属于 PMCLI ✓
    → fillPrompt → 写入 PMCLI 的输入框  ← 正确
    → submit → PMCLI Agent 执行
    → waitResponse → 读到 PMCLI 输出
    → 结果: "print('hello world')"  ← 正确!
```

***

## 7. 附录：相关文件清单

| 文件                                                                         | 角色          | 是否需修改              |
| -------------------------------------------------------------------------- | ----------- | ------------------ |
| [src/transports/lark-im.transport.ts](src/transports/lark-im.transport.ts) | 飞书入口        | 否                  |
| [src/core/router.ts](src/core/router.ts)                                   | 路由分发        | 否                  |
| [src/runners/base.ts](src/runners/base.ts)                                 | Runner 基类   | 已修(resultMarkdown) |
| [src/runners/pmcli.runner.ts](src/runners/pmcli.runner.ts)                 | PMCLI 执行器   | 是(switchTask参数)    |
| [src/actions/switch-task.ts](src/actions/switch-task.ts)                   | 智能体切换       | **是(核心修复)**        |
| [src/actions/fill-prompt.ts](src/actions/fill-prompt.ts)                   | 填充输入        | 否                  |
| [src/actions/submit.ts](src/actions/submit.ts)                             | 提交          | 否                  |
| [src/actions/wait-response.ts](src/actions/wait-response.ts)               | 等待响应        | 否                  |
| [src/actions/recover.ts](src/actions/recover.ts)                           | 失败恢复        | 已修(0603注释)         |
| [src/health/http-server.ts](src/health/http-server.ts)                     | HTTP inject | 否                  |
| [src/index.ts](src/index.ts)                                               | 启动入口        | 否                  |

