# agentTeams Code Wiki

> **版本**: v1.0  
> **分支**: `trae/solo-agent-7GnOo7`  
> **日期**: 2026-06-04  
> **范围**: 项目整体架构、主要模块职责、关键类与函数说明、依赖关系、运行方式

---

## 目录

1. [项目概述](#1-项目概述)
2. [整体架构](#2-整体架构)
3. [目录结构](#3-目录结构)
4. [核心模块详解](#4-核心模块详解)
   - 4.1 [启动与配置 (mvp-runner/src/index.ts / config.ts)](#41-启动与配置)
   - 4.2 [任务路由与生命周期 (core/)](#42-任务路由与生命周期-core)
   - 4.3 [Runner 层 (runners/)](#43-runner-层-runners)
   - 4.4 [CDP 自动化 (cdp/)](#44-cdp-自动化-cdp)
   - 4.5 [Actions 原子操作 (actions/)](#45-actions-原子操作-actions)
   - 4.6 [心跳检测与恢复 (heartbeat/)](#46-心跳检测与恢复-heartbeat)
   - 4.7 [持久化与文档存储 (persist / docstore)](#47-持久化与文档存储-persist--docstore)
   - 4.8 [飞书集成 (lark / outbound / transports)](#48-飞书集成-lark--outbound--transports)
   - 4.9 [AAMP 传输层 (transports/aamp-*)](#49-aamp-传输层-transportsaamp-)
   - 4.10 [Wiki 技能与调度 (skills / wikibot)](#410-wiki-技能与调度-skills--wikibot)
   - 4.11 [健康检查与 HTTP 服务 (health/)](#411-健康检查与-http-服务-health)
   - 4.12 [工具与辅助模块 (utils / selectors / dom)](#412-工具与辅助模块-utils--selectors--dom)
5. [关键数据流](#5-关键数据流)
6. [依赖关系](#6-依赖关系)
7. [环境变量与配置](#7-环境变量与配置)
8. [项目运行方式](#8-项目运行方式)
9. [错误码与异常体系](#9-错误码与异常体系)
10. [附录：心跳方案文档体系](#10-附录心跳方案文档体系)

---

## 1. 项目概述

`agentTeams` 是一个基于 **CDP (Chrome DevTools Protocol)** 的自动化 Agent 执行引擎，用于驱动 Trae IDE 内的多个 AI 智能体（PMCLI、DEVCLI、QuantBot 等）。系统支持双入口任务派发（飞书 Lark IM + AAMP 邮件网关），具备任务持久化、心跳检测、自动恢复、Wiki 自进化记忆等能力。

### 主要能力

| 能力 | 说明 |
|------|------|
| **双入口任务接收** | 飞书群聊 @Bot / AAMP 邮件网关 |
| **多智能体调度** | PMCLI、DEVCLI、QuantBot 三 Runner |
| **CDP 自动化** | 切换智能体、填充 Prompt、提交、等待响应 |
| **三层心跳检测** | Layer1 快速 / Layer2 内容 / Layer3 深度 |
| **自动恢复** | 终端卡死、弹窗阻塞、模型停滞、后台超时 |
| **任务持久化** | SQLite 存储任务全生命周期 |
| **飞书文档存储** | 结果自动写入 Lark Docx，失败降级本地文件 |
| **Wiki 记忆系统** | 每日蒸馏、每周合并、Context 注入 |
| **健康检查 HTTP** | `/health` 端点 + `/api/inject` 任务注入 |

---

## 2. 整体架构

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              入口层 (Transport)                               │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────────┐  │
│  │ Lark IM (WS)    │  │ AAMP IMAP       │  │ AAMP Meshmail               │  │
│  │ @PMCLI / @DEVCLI│  │ 邮件触发        │  │ HTTP API 轮询               │  │
│  └────────┬────────┘  └────────┬────────┘  └─────────────┬───────────────┘  │
│           │                    │                          │                  │
│           └────────────────────┴──────────────────────────┘                  │
│                                    │                                         │
│                              TaskRouter (核心路由)                           │
│                                    │                                         │
├────────────────────────────────────┼─────────────────────────────────────────┤
│                            执行层 (Runner)                                  │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────────────────┐  │
│  │ PMCLIRunner │  │ DEVCLIRunner│  │ QuantRunner (占位)                  │  │
│  │ Slot 0      │  │ Slot 1      │  │                                     │  │
│  └──────┬──────┘  └──────┬──────┘  └─────────────────────────────────────┘  │
│         │                │                                                  │
│         └────────────────┴──────────────────────────────────────────────────┤
│                                    │                                         │
│                           CDPClient (单例长连接)                             │
│                           ├─ Runtime.evaluate                               │
│                           ├─ DOM.enable                                     │
│                           ├─ Input.insertText / dispatchKeyEvent            │
│                           └─ Page.enable                                    │
│                                    │                                         │
├────────────────────────────────────┼─────────────────────────────────────────┤
│                           状态与恢复层                                       │
│  ┌─────────────────┐  ┌─────────────────────────────────────────────────┐   │
│  │ HeartbeatDetector│  │ RecoveryExecutor (按钮白名单 + 审计日志 + 熔断)  │   │
│  │ 三层检测 + 状态机 │  │ 终端卡死 / 弹窗 / 模型停滞 / 后台超时恢复       │   │
│  └─────────────────┘  └─────────────────────────────────────────────────┘   │
│                                    │                                         │
├────────────────────────────────────┼─────────────────────────────────────────┤
│                           输出与存储层                                       │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐ │
│  │ LarkDocStore│  │ TaskStore   │  │ LocalFallback│  │ LifecycleEmitter    │ │
│  │ 飞书云盘    │  │ SQLite      │  │ 本地降级     │  │ 事件总线            │ │
│  └─────────────┘  └─────────────┘  └─────────────┘  └─────────────────────┘ │
│                                    │                                         │
├────────────────────────────────────┼─────────────────────────────────────────┤
│                           运维与扩展层                                       │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐ │
│  │ Health HTTP │  │ WikiBot     │  │ WikiScheduler│  │ Skills (distill/   │ │
│  │ /health     │  │ 飞书命令    │  │ 定时蒸馏合并 │  │  merge/inject)     │ │
│  └─────────────┘  └─────────────┘  └─────────────┘  └─────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. 目录结构

```
/workspace/
├── README.md                          # 项目根 README
├── mvp-runner/                        # 核心运行引擎
│   ├── src/
│   │   ├── index.ts                   # 启动入口（阶段四重构后）
│   │   ├── config.ts                  # 配置加载（YAML + ENV）
│   │   ├── errors.ts                  # 统一错误体系
│   │   ├── mutex.ts                   # 全局 ChatMutex
│   │   ├── markdown-formatter.ts      # Markdown 格式化
│   │   ├── core/                      # 核心路由与类型
│   │   │   ├── types.ts               # TaskRequest / LifecycleEvent / RunnerOutput
│   │   │   ├── router.ts              # TaskRouter（幂等 + 持久化 + 富化）
│   │   │   ├── emitter.ts             # LifecycleEmitter（EventEmitter 封装）
│   │   │   └── doc.enricher.ts        # DocEnricher（从飞书云盘读取 prompt.md）
│   │   ├── runners/                   # Runner 实现
│   │   │   ├── base.ts                # Runner 抽象基类（mutex + fallback）
│   │   │   ├── pmcli.runner.ts        # PMCLI Runner
│   │   │   ├── devcli.runner.ts       # DEVCLI Runner
│   │   │   └── quant.runner.ts        # QuantBot Runner（占位）
│   │   ├── cdp/                       # CDP 客户端
│   │   │   └── client.ts              # CDPClient 单例（心跳保活 + 自动重连）
│   │   ├── actions/                   # 原子操作
│   │   │   ├── index.ts               # 统一导出
│   │   │   ├── switch-task.ts         # 切换智能体（扫描 + 点击 + 验证）
│   │   │   ├── fill-prompt.ts         # 填充 Prompt（Lexical 原生事件）
│   │   │   ├── submit.ts              # 提交（Enter 键触发）
│   │   │   ├── wait-response.ts       # 等待响应（5信号 + 三类恢复）
│   │   │   ├── state-probe.ts         # 状态探针（SystemSnapshot）
│   │   │   ├── recover.ts             # 恢复动作（终端/弹窗/模型停滞）
│   │   │   ├── signal-persist.ts      # 信号状态持久化
│   │   │   └── button-whitelist.ts    # 按钮白名单
│   │   ├── heartbeat/                 # 心跳检测
│   │   │   ├── index.ts               # 统一导出
│   │   │   ├── detector.ts            # HeartbeatDetector（三层检测）
│   │   │   ├── state-machine.ts       # HealthStateMachine（5状态 + 转换矩阵）
│   │   │   ├── recovery-executor.ts   # RecoveryExecutor（权限边界 + 审计 + 熔断）
│   │   │   ├── types.ts               # 心跳类型与默认配置
│   │   │   └── layer1.ts              # Layer1 快速检测辅助
│   │   ├── persist/                   # 持久化
│   │   │   ├── task-store.ts          # TaskStore（SQLite）
│   │   │   └── local-fallback.ts      # LocalFallbackStore（本地文件降级）
│   │   ├── docstore/                  # 文档存储
│   │   │   ├── lark.docstore.ts       # LarkDocStore（读写 Docx）
│   │   │   ├── folder.resolver.ts     # FolderResolver（文件夹解析）
│   │   │   └── permission.guard.ts    # 权限守卫
│   │   ├── lark/                      # 飞书客户端
│   │   │   ├── client.ts              # LarkBot / LarkClient（WS + REST）
│   │   │   └── parser.ts              # 消息解析器
│   │   ├── outbound/                  #  outbound 处理器
│   │   │   ├── lark-im.outbound.ts    # LarkImOutbound（结果回传飞书）
│   │   │   ├── aamp.outbound.ts       # AAMP SMTP  outbound
│   │   │   └── aamp-meshmail.outbound.ts # AAMP Meshmail outbound
│   │   ├── transports/                # 传输层
│   │   │   ├── lark-im.transport.ts   # LarkImTransport（消息 → TaskRequest）
│   │   │   ├── aamp-imap.transport.ts # AAMP IMAP 轮询
│   │   │   ├── aamp-meshmail.transport.ts # AAMP Meshmail 轮询
│   │   │   └── aamp.factory.ts        # AAMP Transport / Outbound 工厂
│   │   ├── skills/                    # Wiki 技能
│   │   │   ├── index.ts               # 统一导出
│   │   │   ├── wiki-distill.ts        # 每日蒸馏
│   │   │   ├── wiki-merge.ts          # 每周合并
│   │   │   ├── wiki-inject.ts         # Context 注入
│   │   │   └── wiki-scheduler.ts      # 调度器（重试 + 告警）
│   │   ├── wikibot/                   # WikiBot 飞书命令处理器
│   │   │   ├── index.ts               # 统一导出
│   │   │   ├── handler.ts             # WikiBotHandler（命令解析 + 执行）
│   │   │   └── query.ts               # Wiki 查询接口
│   │   ├── health/                    # 健康检查
│   │   │   ├── check.ts               # HealthChecker（CDP/SQLite/DocStore）
│   │   │   └── http-server.ts         # HealthHttpServer（/health + /api/inject）
│   │   ├── dom/                       # DOM 辅助
│   │   │   └── task-scope.ts          # 任务作用域选择器 + GET_SCOPED_CHAT_ROOT_SCRIPT
│   │   ├── selectors/                 # 选择器配置
│   │   │   ├── resolver.ts            # SelectorResolver（JSON 配置外化）
│   │   │   └── resolver-class.ts      # 类式封装
│   │   └── utils/                     # 工具
│   │       ├── boot-logger.ts         # 启动日志
│   │       ├── terminal-logger.ts     # 终端日志
│   │       ├── workspace-logger.ts    # 工作空间日志
│   │       └── rate-limiter.ts        # 恢复速率限制器
│   ├── config/
│   │   ├── pmbot.yaml                 # PMCLI Bot 配置
│   │   ├── wikibot.yaml               # WikiBot 配置
│   │   └── selectors.v2026-04-26.json # 选择器版本配置
│   ├── scripts/                       # 调试与运维脚本
│   ├── tests/                         # 测试（unit / integration / e2e）
│   ├── package.json                   # 依赖与脚本
│   └── .env.example                   # 环境变量示例
│
├── docs/                              # 项目文档
│   ├── ARCHITECTURE_LLM_WIKI.md       # Wiki 记忆系统架构 v1
│   ├── ARCHITECTURE_LLM_WIKI_v2.md    # Wiki 记忆系统架构 v2（当前）
│   ├── CODE_REVIEW_LLM_WIKI.md        # Code Review Wiki
│   └── ...                            # 各类设计文档、事故报告、测试报告
│
├── heartbeat-scheme/                  # 心跳方案详细设计（11 部分）
│   ├── README.md
│   ├── part1-problem-diagnosis/       # 问题诊断
│   ├── part2-three-layer-architecture/# 三层架构
│   ├── part3-health-state-machine/    # 健康状态机
│   ├── part4-heartbeat-detector/      # 心跳检测器
│   ├── part5-recovery-executor/       # 恢复执行器
│   ├── part6-heartbeat-daemon/        # 心跳守护进程
│   ├── part7-lark-notification/       # 飞书通知
│   ├── part8-config-ops/              # 配置与运维
│   ├── part9-architecture-integration/# 架构集成
│   ├── part10-testing-validation/     # 测试验证
│   └── part11-roadmap/                # 路线图
│
├── .trae/                             # Trae IDE 配置
│   ├── agents/                        # Agent 角色定义
│   ├── skills/                        # Skill 定义（飞书、通达信等）
│   └── documents/                     # 内部文档
│
└── workspaces/                        # 工作区（PMCLI / DEVCLI / shared）
    ├── PMCLI/
    ├── DEVCLI/
    └── shared/
```

---

## 4. 核心模块详解

### 4.1 启动与配置

#### `mvp-runner/src/index.ts`

启动入口，按顺序初始化 13 个步骤：

1. `LifecycleEmitter` + `TaskRouter`
2. `TaskStore`（SQLite 初始化）
3. `LarkDocStore` + `FolderResolver` + `DocEnricher`
4. 注册 Runner（PMCLI / DEVCLI / QuantBot）
5. 注册 Outbound（Lark IM + AAMP）
6. `CDPClient.getInstance().connect()`
7. `LarkClient.connect()`
8. 启动 `LarkImTransport`
9. 启动 AAMP Inbound
10. 启动 `HeartbeatDetector`
11. 启动 `WikiScheduler`
12. 启动 `HealthHttpServer`
13. 优雅关闭（SIGINT 处理）

#### `mvp-runner/src/config.ts`

- 加载 `config/pmbot.yaml`（mention_keyword、allowed_users、workspaces_base_dir 等）
- 合并环境变量（`LARK_APP_ID`、`LARK_APP_SECRET`、`LARK_CHAT_ID`、`CDP_HOST`、`CDP_PORT` 等）
- 校验必填字段，提供默认值

---

### 4.2 任务路由与生命周期 (`core/`)

#### `core/types.ts`

```typescript
type TaskTarget = 'PMCLI' | 'DEVCLI' | 'QuantBot';
type TaskSource = 'lark-im' | 'aamp' | 'http' | 'schedule';

interface TaskRequest {
  taskId: string;
  source: TaskSource;
  target: TaskTarget;
  prompt: string;
  priority: 'urgent' | 'high' | 'normal';
  origin: { larkChatId?, larkUserId?, aampFrom?, aampMessageId? };
}

type LifecycleKind = 'dispatch' | 'ack' | 'help_needed' | 'result' | 'cancel';
interface LifecycleEvent { kind, taskId, target, at, payload? }

interface RunnerOutput {
  markdown: string;
  status: 'completed' | 'failed';
  artifacts?, error?
}
```

#### `core/router.ts` — `TaskRouter`

| 方法 | 职责 |
|------|------|
| `register(target, runner)` | 注册 Runner |
| `setDocEnricher(enricher)` | 设置文档富化器 |
| `setTaskStore(store)` | 设置任务存储 |
| `dispatch(req)` | **核心调度**：幂等检查 → 持久化 → 富化 prompt → 分发 Runner |

#### `core/emitter.ts` — `LifecycleEmitter`

基于 Node.js `EventEmitter` 封装，支持按 `LifecycleKind` 订阅事件（`ack`、`result` 等）。

#### `core/doc.enricher.ts` — `DocEnricher`

从飞书云盘读取 `prompt.md`，将 `TaskRequest.prompt` 替换为文档内容，实现"文档驱动"的内容真源。

---

### 4.3 Runner 层 (`runners/`)

#### `runners/base.ts` — `Runner`（抽象基类）

```typescript
abstract class Runner {
  protected abstract _execute(req: TaskRequest): Promise<RunnerOutput>;

  async run(req: TaskRequest): Promise<void> {
    await withChatMutex(`run-${this.id}`, async () => {
      await taskStore?.markRunning(taskId);
      emitter.emitEvent({ kind: 'ack', ... });
      try {
        const result = await this._execute(req);
        // 写入 Lark Docx，失败降级本地文件
        const doc = await docStore.safeWriteMarkdown(...);
        await taskStore?.markCompleted(taskId, docToken, docUrl, result.markdown);
        emitter.emitEvent({ kind: 'result', payload: { ...result, resultDocToken, resultDocUrl } });
      } catch (e) {
        await taskStore?.markFailed(taskId, e.message);
        emitter.emitEvent({ kind: 'result', payload: { status: 'failed', error: e.stack } });
      }
    });
  }
}
```

#### `runners/pmcli.runner.ts` / `devcli.runner.ts`

执行流程（完全一致）：

1. `cdp.connect()`
2. `switchTask(cdp, this.id)` — 切换到对应智能体
3. `fillPrompt(cdp, req.prompt)` — 填充 Prompt
4. `submit(cdp)` — 提交
5. `waitResponse(cdp, { taskName, timeoutMs: 300000 })` — 等待响应

#### `runners/quant.runner.ts`

占位实现，直接返回固定 Markdown。

---

### 4.4 CDP 自动化 (`cdp/`)

#### `cdp/client.ts` — `CDPClient`（单例）

| 属性/方法 | 说明 |
|-----------|------|
| `static getInstance(opts?)` | 获取单例 |
| `connect()` | 连接 CDP，自动查找 Trae/SOLO 目标页面 |
| `Runtime / DOM / Input / Page` | CDP Domain 代理 |
| `evaluate<T>(expr)` | 执行 JS 表达式并返回值 |
| `heartbeatTimer` | 心跳保活（默认 10s，`HEARTBEAT_INTERVAL_MS`） |
| `handleDisconnect()` | 自动重连（指数退避，最多 5 次） |

连接目标过滤：

```typescript
t.type === 'page' && (t.title?.includes('Trae') || t.title?.includes('SOLO'))
```

---

### 4.5 Actions 原子操作 (`actions/`)

#### `actions/switch-task.ts` — `switchTask(cdp, slot)`

- 确保 AI 侧边栏展开（`.icube-switch-ai-sidebar-btn`）
- 扫描智能体列表（`.ai-agent-list-item-name`）
- 精确匹配 → 大小写不敏感匹配 → 包含匹配
- 点击目标智能体，等待 2.5s
- 验证聊天输入框就绪（`.chat-input-v2-input-box-editable`）

#### `actions/fill-prompt.ts` — `fillPrompt(cdp, prompt)`

- 聚焦并清空输入框
- 使用 `CDP.Input.insertText({ text: prompt })` 触发 Lexical 原生事件
- 验证填充结果（文本长度 > 0）

#### `actions/submit.ts` — `submit(cdp)`

- 聚焦输入框
- `Input.dispatchKeyEvent` 发送 Enter 键（keyDown + keyUp）

#### `actions/wait-response.ts` — `waitResponse(cdp, opts?)`

**核心心跳循环**（默认 2s 轮询，5min 超时）：

1. `captureSnapshot(cdp)` — 采集 5 信号快照
2. **优先级1**：检测阻塞性弹窗（delete / overwrite / terminal hang）→ 调用恢复函数
3. **优先级2**：检测所有任务状态（中断任务报告）
4. **优先级3**：`isTaskCompleted(snapshots)` → 跳出循环
5. **优先级3**：`isModelStalled(snapshots, 30000)` → 停止按钮恢复，最多重试 `maxModelRetries`
6. 超时抛出 `ResponseTimeoutError`

完成后调用 `getLastAIResponse(cdp)` 解析最终结果，使用 **任务作用域限定**（`GET_SCOPED_CHAT_ROOT_SCRIPT`）避免跨任务污染。

#### `actions/state-probe.ts` — `captureSnapshot(cdp)`

采集的 5 信号 + 1 扩展：

| 信号 | DOM 来源 |
|------|----------|
| `btnFunction` | `.chat-input-v2-send-button` 的 icon 类名（send/stop/disabled） |
| `lastTurnTextLen` | 当前活动任务作用域内最后一个 `.chat-turn` 文本长度 |
| `hasTerminalBtn` | `.icd-btn.icd-btn-tertiary` 包含"后台运行/取消" |
| `hasDeleteCard` | `.icd-delete-files-command-card-v2-actions-delete` |
| `hasOverwriteCard` | `.icd-overwrite-files-command-card-v2-actions-overwrite` |
| `allTasks` | `.index-module__task-item___zOpfg` 所有任务独立快照 |

#### `actions/recover.ts`

| 函数 | 场景 | 状态（2026-06-03） |
|------|------|-------------------|
| `recoverTerminalHang` | 终端超时按钮 | **点击已禁用**（仅检测 + 日志） |
| `recoverDeleteModal` | 删除文件弹窗 | **点击已禁用**（仅检测 + 日志） |
| `recoverOverwriteModal` | 覆盖文件弹窗 | **点击已禁用**（仅检测 + 日志） |
| `recoverModelStalled` | 模型停滞（stop 按钮）| **保留启用** |
| `emergencyReload` | 紧急刷新 | 保留 |
| `sendCtrlC` | 发送 Ctrl+C | 保留 |

> **0603 注释**：E2E 测试期间为避免干扰 Trae IDE Agent，手动终止类按钮点击已全局禁用。

---

### 4.6 心跳检测与恢复 (`heartbeat/`)

#### `heartbeat/detector.ts` — `HeartbeatDetector`

三层检测架构：

| 层级 | 触发条件 | 检测内容 | 频率 |
|------|----------|----------|------|
| **Layer 1** | 始终执行 | 任务状态、取消/重试/后台按钮、弹窗 | `pollMs`（默认 5s） |
| **Layer 2** | 非 `normal` 状态 | 网络活动、用户交互 | 同 Layer 1 |
| **Layer 3** | `frozen` 或 `crashed` | 页面响应性（JS 执行耗时） | 同 Layer 1 |

模式判定逻辑（Layer 1）：

```
hasModal → frozen (0.9)
hasRetryButton → frozen (0.8)
hasBackgroundButton && !hasActiveTask → background (0.7)
!hasActiveTask && !hasCancelButton && !hasBackgroundTask → idle (0.6)
hasActiveTask && hasCancelButton → normal (0.9)
```

#### `heartbeat/state-machine.ts` — `HealthStateMachine`

5 种状态 + 转换矩阵：

```
normal  --no-activity-5min-->  idle
normal  --background-detected--> background
normal  --frozen-signal--> frozen
normal  --crash-signal--> crashed
idle    --activity-resumed--> normal
idle    --frozen-signal--> frozen
background --foreground-detected--> normal
background --frozen-signal--> frozen
frozen  --recovery-success--> normal
frozen  --recovery-failed--> crashed
crashed --manual-restart--> normal
```

特性：
- **Cooldown 机制**：30s 内不重复触发恢复
- **Background 上下文**：进入 background 时初始化，记录 DOM 快照与活动时间
- **非活动 in_progress 任务检测**：超过 5min 自动切换检查

#### `heartbeat/recovery-executor.ts` — `RecoveryExecutor`

核心特性：

| 特性 | 说明 |
|------|------|
| **Promise 门闩** | `this.recoveryPromise` 防止并发恢复竞态 |
| **按钮白名单** | `actions/button-whitelist.ts` 限制可点击的 DOM 元素 |
| **速率限制** | `utils/rate-limiter.ts` 每小时最多 5 次 |
| **高风险确认** | 默认自动拒绝（安全优先） |
| **审计日志** | `./logs/recovery-audit.jsonl` JSONL 格式 |
| **三级熔断** | Level 1(30s冷却) → Level 2(暂停心跳) → Level 3(停止daemon) |
| **Background 超时恢复** | 点击"后台运行" → 等待"取消"按钮 → 点击"取消" |

预定义恢复动作（`RECOVERY_ACTIONS`）：

| ID | 类型 | 目标选择器 | 风险等级 | 需确认 |
|----|------|-----------|----------|--------|
| `clickBackground` | click | `.icd-btn.icd-btn-tertiary` | medium | 否 |
| `clickCancel` | click | `.icd-btn.icd-btn-tertiary` | medium | 否 |
| `clickRetainDelete` | click | `.icd-delete-files-command-card-v2-actions-cancel` | low | 否 |
| `clickDeleteConfirm` | click | `.icd-delete-files-command-card-v2-actions-delete` | high | **是** |
| `clickRetainOverwrite` | click | `.icd-overwrite-files-command-card-v2-actions-cancel` | low | 否 |
| `clickOverwriteConfirm` | click | `.icd-overwrite-files-command-card-v2-actions-overwrite` | high | **是** |
| `clickStop` | click | `.chat-input-v2-send-button` | medium | 否 |
| `reportToGroup` | report | — | low | 否 |

---

### 4.7 持久化与文档存储 (`persist` / `docstore`)

#### `persist/task-store.ts` — `TaskStore`

SQLite 表结构 `tasks`：

| 字段 | 说明 |
|------|------|
| `task_id` (PK) | 任务唯一标识 |
| `source` | 来源（lark-im / aamp / http / schedule） |
| `target` | 目标 Runner |
| `prompt` | 原始 Prompt |
| `priority` | 优先级 |
| `status` | pending / running / completed / failed / recovered |
| `result_doc_token` | 飞书 Docx Token |
| `result_doc_url` | 飞书 Docx URL |
| `result_markdown` | 结果 Markdown 内容 |
| `error` | 失败原因 |
| `created_at` / `updated_at` / `completed_at` | 时间戳 |

核心方法：`saveTask`、`markRunning`、`markCompleted`、`markFailed`、`markRecovered`、`isDuplicate`、`getRecentTasks`

#### `docstore/lark.docstore.ts` — `LarkDocStore`

- `readMarkdown(docToken)` — 读取 Docx 原始内容
- `writeMarkdown(opts)` — 创建 Docx 并写入 Markdown
- `safeWriteMarkdown(opts, retries=3)` — 带指数退避重试
- `grantRead(docToken, openId)` — 授权读取权限

#### `docstore/folder.resolver.ts` — `FolderResolver`

根据 `taskId` 和 `target` 解析飞书云盘文件夹 Token。

---

### 4.8 飞书集成 (`lark` / `outbound` / `transports`)

#### `lark/client.ts` — `LarkBot` / `LarkClient`

`LarkBot`：
- 基于 `@larksuiteoapi/node-sdk` 的 `Client` + `WSClient`
- `start(handler)` — 启动 WS 长连接，监听 `im.message.receive_v1`
- 消息过滤：只处理目标群聊（`chat_id`）的 text 类型消息
- 匹配规则：`@PMCLI` mention 或文本包含 `PMCLI`（不区分大小写）
- `sendText(text)` / `reply(messageId, text)` / `replyPost(messageId, title, body)` / `sendTaskCompleteCard(...)`

`LarkClient`（兼容层）：
- 封装 `LarkBot`，提供 `connect()` / `onMessage(handler)` / `disconnect()`
- 从环境变量读取配置

#### `transports/lark-im.transport.ts` — `LarkImTransport`

将 `LarkMessage` 转换为 `TaskRequest`：
- 解析 `@PMCLI` / `@DEVCLI` / `@QuantBot`
- 生成 UUID 作为 `taskId`
- 调用 `router.dispatch(req)`

#### `outbound/lark-im.outbound.ts` — `LarkImOutbound`

订阅 `LifecycleEmitter` 的 `ack` 和 `result` 事件，将任务结果回传飞书（当前阶段仅打印日志，TODO 接入飞书 OpenAPI）。

---

### 4.9 AAMP 传输层 (`transports/aamp-*`)

#### `transports/aamp.factory.ts`

根据 `AAMP_BACKEND` 环境变量创建对应后端：

| 后端 | 环境变量 | 说明 |
|------|----------|------|
| `imap`（默认） | `AAMP_IMAP_HOST` | IMAP 收信 + SMTP 发信 |
| `meshmail` | `AAMP_MESHMAIL_BASE_URL`、`AAMP_MESHMAIL_EMAIL`、`AAMP_MESHMAIL_SMTP_PASSWORD`、`AAMP_MESHMAIL_TOKEN` | HTTP API 轮询 |

工厂函数：
- `createAampTransport()` → `AampTransport | null`
- `createAampOutbound(emitter)` → `AampOutbound | null`

---

### 4.10 Wiki 技能与调度 (`skills` / `wikibot`)

#### `skills/wiki-distill.ts` / `wiki-merge.ts` / `wiki-inject.ts`

三层蒸馏架构：

| 层级 | 文件 | 保留策略 |
|------|------|----------|
| Layer 0 原始层 | `runs/YYYYMMDD/*.md` | 7 天后归档 |
| Layer 1 蒸馏层 | `wiki/daily/YYYYMMDD.md` | 最近 30 天 |
| Layer 2 核心层 | `wiki/core/knowledge.md` | 永久保留，硬上限 300 字 |

Context 注入优先级：私有 L2 Core > shared Core > 私有 L1 Recent，总占比不超过上下文窗口的 15%。

#### `skills/wiki-scheduler.ts`

- `runScheduledDistill(config)` — 每日蒸馏（带任务锁检测 + 重试 + 告警）
- `runScheduledMerge(config)` — 每周合并
- 连续失败超过 `alertThreshold` 次时，发送飞书告警

#### `wikibot/handler.ts` — `WikiBotHandler`

飞书命令处理器，支持：

| 命令 | 功能 |
|------|------|
| `distill [workspace]` | 执行每日蒸馏 |
| `merge [workspace]` | 执行每周合并 |
| `inject [workspace]` | 测试 Context 注入 |
| `status` | 查看 Wiki 状态 |
| `query / 上次 / 上周 / 历史` | 查询记忆 |
| `todo [workspace]` | 查看待办 |
| `promote` | 检查晋升候选 |

---

### 4.11 健康检查与 HTTP 服务 (`health/`)

#### `health/check.ts` — `HealthChecker`

检查项：

| 检查 | 方式 | 状态 |
|------|------|------|
| CDP | `cdp.isConnected` | ok / error |
| SQLite | `taskStore.getRecentTasks(1)` | ok / error |
| DocStore | 检查最近完成的任务是否有 fallback（无 docToken） | ok / error |
| Heartbeat | 默认 ok | ok / stalled / error |

整体状态：`healthy` / `degraded` / `unhealthy`

#### `health/http-server.ts` — `HealthHttpServer`

端点：

| 端点 | 方法 | 功能 |
|------|------|------|
| `/health` | GET | 返回健康状态 JSON |
| `/api/inject` | POST | 接收 `{ target, prompt, taskId }`，调用 `router.dispatch` |

---

### 4.12 工具与辅助模块 (`utils` / `selectors` / `dom`)

#### `mutex.ts` — `chatMutex`

基于 `async-mutex` 的全局互斥锁，保证同一时刻只有一条飞书指令在操作 Trae Chat。

#### `selectors/resolver.ts` — `SelectorResolver`

- 从 `config/selectors.v*.json` 加载选择器配置
- 支持 `primary` + `fallback` 多路查找
- CDP 实时验证 DOM 存在性，命中后缓存
- `clearCache()` 用于 Trae 升级后刷新

#### `dom/task-scope.ts`

任务作用域限定脚本（`GET_SCOPED_CHAT_ROOT_SCRIPT`）：
- 从当前选中的 `task-item` 向上找到 `split-view-container`
- 再找到包含 `.chat-turn` 的 `split-view-view`
- 使用 `:scope >` 限定直接子元素，避免嵌套污染

---

## 5. 关键数据流

### 5.1 飞书消息触发任务

```
飞书群聊 @PMCLI "写一个函数"
    │
    ▼
LarkBot WS 接收消息
    │
    ▼
LarkImTransport.handleMessage(msg)
    │ 生成 TaskRequest { taskId: uuid, target: 'PMCLI', prompt: '写一个函数', source: 'lark-im' }
    ▼
TaskRouter.dispatch(req)
    │ ① isDuplicate? → 是则忽略
    │ ② taskStore.saveTask(req)
    │ ③ docEnricher.enrich(req) → 从飞书云盘读取 prompt.md
    ▼
PMCLIRunner.run(enrichedReq)
    │ withChatMutex 加锁
    │ taskStore.markRunning(taskId)
    │ emitter.emitEvent({ kind: 'ack', ... })
    ▼
_execute(req)
    │ switchTask(cdp, 'PMCLI')
    │ fillPrompt(cdp, prompt)
    │ submit(cdp)
    │ waitResponse(cdp, { timeoutMs: 300000 })
    │   └─ 心跳循环：captureSnapshot → 检测完成/停滞/弹窗 → 恢复
    ▼
结果返回
    │ docStore.safeWriteMarkdown({ title: 'result-${taskId}', content: markdown })
    │ 失败 → localFallbackStore.save(...)
    │ taskStore.markCompleted(taskId, docToken, docUrl, markdown)
    │ emitter.emitEvent({ kind: 'result', payload: { markdown, resultDocUrl } })
    ▼
LarkImOutbound.onResult(evt)
    │ TODO: 调用飞书 API 发送结果
    ▼
用户收到结果
```

### 5.2 心跳检测与恢复

```
HeartbeatDetector.start()
    │ 每 5s 执行 tick()
    ▼
Layer 1: runLayer1()
    │ 采集任务状态、按钮、弹窗 → 判定模式
    ▼
processResult(result)
    │ 信号入缓冲区 → 置信度 >= threshold → 状态机转换
    ▼
handleStateTransition(from, to)
    │ to === 'frozen' / 'crashed' → recoveryExecutor.executeRecovery(to)
    ▼
RecoveryExecutor.executeRecovery(fromState)
    │ ① 熔断检查 → ② Cooldown 检查 → ③ Promise 门闩
    ▼
doExecuteRecovery()
    │ frozen → executeFrozenRecovery()
    │   ├─ 查找中断任务 → switchToTask → clickRetryButtonWithObserver
    │ crashed → executeCrashedRecovery() → 请求人工介入
    │ background → executeBackgroundRecovery() → 处理弹窗
    ▼
executeAction(action)
    │ ① 自动恢复开关 ② 白名单 ③ 速率限制 ④ 高风险确认 ⑤ 执行
    ▼
performClick(selector) / performReport()
    │ CDP evaluate 点击 / 记录审计日志
    ▼
状态机 transition('recovery-success' / 'recovery-failed')
```

---

## 6. 依赖关系

### 6.1 运行时依赖 (`mvp-runner/package.json`)

| 依赖 | 用途 |
|------|------|
| `@larksuiteoapi/node-sdk` | 飞书 OpenAPI + WS |
| `chrome-remote-interface` | CDP 客户端 |
| `sqlite` / `sqlite3` | SQLite 持久化 |
| `uuid` | 任务 ID 生成 |
| `yaml` | 配置文件解析 |
| `dotenv` | 环境变量加载 |
| `debug` | 调试日志 |
| `async-mutex` | ChatMutex |
| `p-queue` / `p-retry` | 队列与重试 |
| `imapflow` / `nodemailer` / `mailparser` | AAMP IMAP/SMTP |
| `ws` | WebSocket（AAMP Meshmail） |

### 6.2 开发依赖

| 依赖 | 用途 |
|------|------|
| `typescript` / `tsx` | TS 编译与运行 |
| `vitest` / `@vitest/coverage-v8` | 测试框架 |
| `cross-env` | 跨平台环境变量 |
| `esbuild` | 构建工具 |

### 6.3 模块依赖图（简化）

```
index.ts
├── core/
│   ├── router.ts ←── types.ts, runners/base.ts, doc.enricher.ts, persist/task-store.ts
│   ├── emitter.ts ←── types.ts
│   └── doc.enricher.ts ←── docstore/lark.docstore.ts
├── runners/
│   ├── pmcli.runner.ts ←── base.ts, cdp/client.ts, actions/*.ts
│   ├── devcli.runner.ts ←── base.ts, cdp/client.ts, actions/*.ts
│   └── quant.runner.ts ←── base.ts
├── cdp/client.ts ←── errors.ts
├── actions/
│   ├── switch-task.ts ←── cdp/client.ts, errors.ts
│   ├── fill-prompt.ts ←── cdp/client.ts, errors.ts
│   ├── submit.ts ←── cdp/client.ts, errors.ts
│   ├── wait-response.ts ←── cdp/client.ts, errors.ts, dom/task-scope.ts, actions/state-probe.ts, actions/recover.ts, actions/signal-persist.ts
│   ├── state-probe.ts ←── cdp/client.ts, dom/task-scope.ts
│   └── recover.ts ←── cdp/client.ts, actions/button-whitelist.ts, utils/rate-limiter.ts
├── heartbeat/
│   ├── detector.ts ←── cdp/client.ts, recovery-executor.ts, state-machine.ts, types.ts
│   ├── state-machine.ts ←── types.ts
│   ├── recovery-executor.ts ←── cdp/client.ts, state-machine.ts, actions/button-whitelist.ts, utils/rate-limiter.ts, dom/task-scope.ts
│   └── types.ts
├── persist/
│   ├── task-store.ts ←── core/types.ts
│   └── local-fallback.ts
├── docstore/
│   ├── lark.docstore.ts
│   ├── folder.resolver.ts
│   └── permission.guard.ts
├── lark/
│   ├── client.ts ←── utils/workspace-logger.ts
│   └── parser.ts
├── transports/
│   ├── lark-im.transport.ts ←── core/types.ts
│   ├── aamp-imap.transport.ts
│   ├── aamp-meshmail.transport.ts
│   └── aamp.factory.ts ←── 上述 transport + outbound
├── outbound/
│   ├── lark-im.outbound.ts ←── core/emitter.ts, core/types.ts
│   ├── aamp.outbound.ts
│   └── aamp-meshmail.outbound.ts
├── skills/
│   ├── wiki-scheduler.ts ←── wiki-distill.ts, wiki-merge.ts, wiki-inject.ts
│   ├── wiki-distill.ts
│   ├── wiki-merge.ts
│   └── wiki-inject.ts
├── wikibot/
│   ├── handler.ts ←── skills/*.ts, wikibot/query.ts, cdp/client.ts, lark/client.ts, mutex.ts
│   └── query.ts
├── health/
│   ├── check.ts ←── persist/task-store.ts, cdp/client.ts
│   └── http-server.ts ←── health/check.ts, core/types.ts
├── dom/task-scope.ts ←── cdp/client.ts
├── selectors/resolver.ts ←── cdp/client.ts, errors.ts
└── utils/
    ├── boot-logger.ts
    ├── terminal-logger.ts
    ├── workspace-logger.ts
    └── rate-limiter.ts
```

---

## 7. 环境变量与配置

### 7.1 必填环境变量

| 变量 | 说明 |
|------|------|
| `LARK_APP_ID` | 飞书应用 ID |
| `LARK_APP_SECRET` | 飞书应用密钥 |
| `LARK_CHAT_ID` | 目标群聊 ID |

### 7.2 可选环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `LARK_MENTION_KEYWORD` | `PMCLI` | 触发关键字 |
| `LARK_REPLY_MODE` | `post` | 回复模式（post/card/hybrid） |
| `LARK_ROOT_FOLDER_TOKEN` | — | 飞书云盘根文件夹 |
| `LARK_UPLOAD_ENABLED` | `false` | 是否启用上传 |
| `CDP_HOST` | `localhost` | CDP 主机 |
| `CDP_PORT` | `9222` | CDP 端口 |
| `HEARTBEAT_INTERVAL_MS` | `10000` | CDP 心跳间隔 |
| `HEALTH_PORT` | `8080` | 健康检查 HTTP 端口 |
| `AAMP_BACKEND` | `imap` | AAMP 后端（imap/meshmail） |
| `AAMP_IMAP_HOST` | — | IMAP 主机 |
| `AAMP_EMAIL` / `AAMP_PASSWORD` | — | AAMP 邮箱账号 |
| `AAMP_SMTP_HOST` | — | SMTP 主机 |
| `AAMP_MESHMAIL_BASE_URL` | — | Meshmail API 地址 |

### 7.3 配置文件

- `mvp-runner/config/pmbot.yaml` — mention_keyword、allowed_users、default_slot、response_timeout_ms 等
- `mvp-runner/config/wikibot.yaml` — WikiBot 配置
- `mvp-runner/config/selectors.v2026-04-26.json` — DOM 选择器版本配置

---

## 8. 项目运行方式

### 8.1 安装依赖

```bash
cd mvp-runner
npm install
```

### 8.2 配置环境变量

```bash
cp .env.example .env
# 编辑 .env 填入 LARK_APP_ID、LARK_APP_SECRET、LARK_CHAT_ID 等
```

### 8.3 启动

```bash
# 开发模式（热重载）
npm run dev

# 生产模式
npm run start

# 仅飞书（禁用 AAMP）
npm run start:lark

# 仅 AAMP（禁用飞书）
npm run start:aamp
```

### 8.4 检查

```bash
npm run check:env      # 检查 .env 是否存在
npm run check:cdp      # 检查 CDP 是否可连接
npm run check:health   # 检查健康接口
```

### 8.5 测试

```bash
npm run test           # 单元测试
npm run test:integration # 集成测试
npm run test:all       # 全部测试
npm run e2e            # E2E 测试
```

### 8.6 其他工具

```bash
npm run db:stats       # 查看任务统计
npm run db:reset       # 重置数据库
npm run lint           # ESLint
npm run typecheck      # TypeScript 类型检查
```

---

## 9. 错误码与异常体系

统一错误基类 `MvpError`，所有错误均包含 `code` 字段：

| 错误类 | Code | 场景 |
|--------|------|------|
| `ConnectionError` | `CDP_CONNECTION` | CDP 连接失败 |
| `SelectorResolutionError` | `SELECTOR_FAILED` | 选择器解析失败 |
| `TaskSwitchError` | `TASK_SWITCH` | 智能体切换失败 |
| `FillPromptError` | `FILL_PROMPT` | Prompt 填充失败 |
| `SubmitError` | `SUBMIT` | 提交失败 |
| `ResponseTimeoutError` | `RESPONSE_TIMEOUT` | 响应超时 |

---

## 10. 附录：心跳方案文档体系

`heartbeat-scheme/` 目录包含完整的三层心跳检测设计文档，共 11 个部分：

| 部分 | 内容 |
|------|------|
| Part 1 | 问题诊断（中断模式、心跳局限、设计原则） |
| Part 2 | 三层架构（Layer1/2/3 检测、信号传递、频率优化） |
| Part 3 | 健康状态机（5 种状态、转换矩阵、优先级规则、恢复机制） |
| Part 4 | 心跳检测器（类结构、各层检测实现、模式决策算法） |
| Part 5 | 恢复执行器（权限边界、工作空间策略、恢复动作、防抖幂等） |
| Part 6 | 心跳守护进程（生命周期、定时器、WaitResponse 集成、错误清理） |
| Part 7 | 飞书通知（通知级别、信息恢复格式、关键告警格式、频率控制、WikiBot 集成） |
| Part 8 | 配置运维（heartbeat YAML、环境变量、运行时管理 API、健康 Dashboard） |
| Part 9 | 架构集成（任务状态机变更、ChatMutex 协调、Runner 多隔离、runs 写入影响） |
| Part 10 | 测试验证（手动触发、E2E 用例、长时验证、回滚策略） |
| Part 11 | 路线图（MVP 范围、完整版、迭代计划） |

---

*本文档基于 `trae/solo-agent-7GnOo7` 分支代码分析生成，涵盖截至 2026-06-04 的最新实现。*
