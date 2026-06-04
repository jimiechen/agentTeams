# AAMP 协议详细文档

> **版本**: v1.1  
> **日期**: 2026-06-04  
> **分支**: `trae/solo-agent-7GnOo7`  
> **范围**: AAMP 协议实现、传输层、Outbound、工厂模式、集成点、数据流

---

## 目录

1. [AAMP 协议概述](#1-aamp-协议概述)
2. [架构位置](#2-架构位置)
3. [双后端模式](#3-双后端模式)
4. [核心模块详解](#4-核心模块详解)
   - 4.1 [工厂层 (aamp.factory.ts)](#41-工厂层-aampfactoryts)
   - 4.2 [IMAP 传输 (aamp-imap.transport.ts)](#42-imap-传输-aamp-imaptransportts)
   - 4.3 [Meshmail 传输 (aamp-meshmail.transport.ts)](#43-meshmail-传输-aamp-meshmailtransportts)
   - 4.4 [SMTP Outbound (aamp.outbound.ts)](#44-smtp-outbound-aampoutboundts)
   - 4.5 [Meshmail Outbound (aamp-meshmail.outbound.ts)](#45-meshmail-outbound-aamp-meshmailoutboundts)
5. [AAMP 邮件协议规范](#5-aamp-邮件协议规范)
6. [数据流](#6-数据流)
7. [环境变量配置](#7-环境变量配置)
8. [与 TaskRouter 的集成](#8-与-taskrouter-的集成)
9. [与 LifecycleEmitter 的集成](#9-与-lifecycleemitter-的集成)
10. [与 DocEnricher 的集成](#10-与-docenricher-的集成)
11. [已知问题与 TODO](#11-已知问题与-todo)
12. [附录：代码引用](#12-附录代码引用)

---

## 1. AAMP 协议概述

**AAMP**（Agent-to-Agent Message Protocol）是 agentTeams 项目定义的**机器间任务调度协议**，基于电子邮件语义实现跨系统、跨网络的 Agent 任务派发与结果回传。

### 设计目标

| 目标 | 说明 |
|------|------|
| **去中心化** | 不依赖中心化消息队列，利用邮件基础设施 |
| **异步可靠** | 邮件天然支持离线投递、重试、持久化 |
| **双后端兼容** | 支持标准 IMAP/SMTP 和 meshmail.ai JMAP API |
| **人机可读** | 邮件正文人类可读，Header 机器可解析 |
| **内容真源** | 支持通过 Header 引用飞书 Docx 作为 Prompt 真源 |

### AAMP 在系统中的角色

AAMP 是 **四大任务入口** 之一：

1. **Lark IM**（飞书群聊 @Bot）— `source: 'lark-im'`
2. **AAMP**（邮件协议）— `source: 'aamp'`
3. **HTTP**（`/api/inject` 端点）— `source: 'http'`
4. **Schedule**（Wiki 定时任务）— `source: 'schedule'`

---

## 2. 架构位置

```
┌─────────────────────────────────────────────────────────────────┐
│                         入口层 (Transport)                        │
│  ┌─────────────────┐  ┌─────────────────────────────────────┐  │
│  │ Lark IM (WS)    │  │ AAMP                                │  │
│  │ @PMCLI / @DEVCLI│  │ ┌─────────────┐  ┌───────────────┐ │  │
│  └────────┬────────┘  │ │ IMAP Inbound│  │ SMTP Outbound │ │  │
│           │           │ │  or         │  │  or           │ │  │
│           │           │ │ Meshmail    │  │ Meshmail      │ │  │
│           └───────────┴─┴──────┬──────┴──┴───────┬───────┘ │  │
│                                │                 │         │  │
│                         TaskRouter.dispatch(req) │         │  │
│                                │                 │         │  │
└────────────────────────────────┼─────────────────┼─────────┘  │
                                 │                 │
                    ┌────────────┘                 └────────────┐
                    │                                          │
              Runner.run(req)                          LifecycleEmitter
                    │                                    (ack / result)
                    │                                          │
              CDPClient                                AAMP Outbound
                    │                                    (sendAck / sendResult)
                    │                                          │
              Trae IDE                                  邮件回传
```

---

## 3. 双后端模式

AAMP 支持两种后端实现，通过 `AAMP_BACKEND` 环境变量切换：

| 后端 | 协议 | 适用场景 | 依赖库 |
|------|------|----------|--------|
| **`imap`**（默认） | IMAP 收信 + SMTP 发信 | 标准邮件服务器 | `imapflow`、`nodemailer`、`mailparser` |
| **`meshmail`** | JMAP HTTP API | meshmail.ai 云服务 | 原生 `fetch` |

### 后端选择逻辑

```typescript
const backend = process.env.AAMP_BACKEND ?? 'imap';

if (backend === 'meshmail') {
  // 使用 MeshmailTransport + MeshmailOutbound
} else {
  // 默认使用 ImapTransport + SmtpOutbound
}
```

---

## 4. 核心模块详解

### 4.1 工厂层 (`aamp.factory.ts`)

**文件**: [mvp-runner/src/transports/aamp.factory.ts](file:///workspace/mvp-runner/src/transports/aamp.factory.ts)

工厂层负责根据环境变量创建对应的 Transport 和 Outbound 实例。

#### `createAampTransport(): AampTransport | null`

创建 Inbound Transport：

| 条件 | 行为 |
|------|------|
| `AAMP_BACKEND=meshmail` | 检查 `AAMP_MESHMAIL_BASE_URL`、`AAMP_MESHMAIL_EMAIL`、`AAMP_MESHMAIL_SMTP_PASSWORD`、`AAMP_MESHMAIL_TOKEN`，全部存在则创建 `AampMeshmailTransport` |
| 默认（imap） | 检查 `AAMP_IMAP_HOST`，存在则创建 `AampOverImapTransport` |
| 配置缺失 | 打印 warn，返回 `null` |

#### `createAampOutbound(emitter): { start?: () => void } | null`

创建 Outbound 处理器：

| 条件 | 行为 |
|------|------|
| `AAMP_BACKEND=meshmail` | 检查 `AAMP_MESHMAIL_BASE_URL`、`AAMP_MESHMAIL_EMAIL`、`AAMP_MESHMAIL_TOKEN`，创建 `AampMeshmailOutbound` |
| 默认（imap/smtp） | 检查 `AAMP_SMTP_HOST`，存在则创建 `AampOutbound` |
| 配置缺失 | 打印 warn，返回 `null` |

**注意**：Outbound 使用 `require()` 动态导入避免循环依赖。

---

### 4.2 IMAP 传输 (`aamp-imap.transport.ts`)

**文件**: [mvp-runner/src/transports/aamp-imap.transport.ts](file:///workspace/mvp-runner/src/transports/aamp-imap.transport.ts)

#### `AampOverImapTransport`

基于 `imapflow` 库实现的标准 IMAP 收信。

##### 配置接口 `AampImapConfig`

| 字段 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `host` | string | — | IMAP 服务器地址 |
| `port` | number | — | IMAP 端口（通常 993） |
| `secure` | boolean | — | 是否使用 TLS |
| `user` | string | — | 邮箱账号 |
| `pass` | string | — | 邮箱密码 |
| `mailbox` | string | `'INBOX'` | 监听的邮箱文件夹 |

##### 核心方法

| 方法 | 说明 |
|------|------|
| `onTaskRequest(cb)` | 注册任务回调函数 |
| `start()` | 连接 IMAP → 打开邮箱 → 遍历未读邮件 |
| `handleMessage(mail, uid)` | 解析单封邮件，提取 Header，生成 `TaskRequest` |
| `extractHeaders(mail)` | 将邮件 Header 转为小写键的 Record |
| `routeTarget(to)` | 根据收件人地址路由到 Runner |
| `markSeen(uid)` | 标记邮件为已读 |

##### 邮件过滤逻辑

```typescript
if (headers['x-aamp-intent'] !== 'task.dispatch') {
  await this.markSeen(uid);  // 非任务邮件直接标记已读并跳过
  return;
}
```

##### TaskRequest 构建

```typescript
const req: TaskRequest = {
  taskId: headers['x-aamp-taskid'] || uuidv4(),
  source: 'aamp',
  target: this.routeTarget(to),  // 根据收件人地址路由
  prompt: mail.text?.trim() ?? '',
  priority: headers['x-aamp-priority'] || 'normal',
  origin: {
    aampFrom: headers['from'],
    aampMessageId: headers['message-id'],
  },
  rawHeaders: headers,  // 保留全部 Header 供 DocEnricher 使用
};
```

##### 路由规则

```typescript
private routeTarget(to: string): TaskTarget {
  if (to.includes('pmcli')) return 'PMCLI';
  if (to.includes('devcli')) return 'DEVCLI';
  if (to.includes('quant')) return 'QuantBot';
  return 'PMCLI';  // 默认 fallback
}
```

---

### 4.3 Meshmail 传输 (`aamp-meshmail.transport.ts`)

**文件**: [mvp-runner/src/transports/aamp-meshmail.transport.ts](file:///workspace/mvp-runner/src/transports/aamp-meshmail.transport.ts)

#### `AampMeshmailTransport`

基于 JMAP HTTP API 的轮询式任务获取，替代标准 IMAP。

##### 配置接口 `MeshmailConfig`

| 字段 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `baseUrl` | string | — | Meshmail API 基础地址 |
| `email` | string | — | 接收任务的邮箱地址 |
| `smtpPassword` | string | — | SMTP 密码（用于认证） |
| `token` | string | — | API Token |
| `pollIntervalMs` | number | `5000` | 轮询间隔 |

##### 核心方法

| 方法 | 说明 |
|------|------|
| `onTaskRequest(cb)` | 注册任务回调 |
| `start()` | 启动轮询（立即执行一次 + `setInterval`） |
| `stop()` | 停止轮询 |
| `poll()` | 单次轮询：获取任务 → 转换 → 回调 → 确认 |
| `fetchTasks()` | JMAP `Task/query` API 调用 |
| `ackTask(taskId)` | JMAP `Task/ack` API 调用，标记已处理 |
| `toTaskRequest(task)` | `MeshmailTask` → `TaskRequest` 转换 |

##### JMAP API 调用

**获取任务** (`Task/query`)：

```http
POST /jmap/api
Content-Type: application/json
Authorization: Basic <token>

{
  "method": "Task/query",
  "params": {
    "filter": {
      "to": "<email>",
      "status": "pending"
    }
  }
}
```

**确认任务** (`Task/ack`)：

```http
POST /jmap/api
Content-Type: application/json
Authorization: Basic <token>

{
  "method": "Task/ack",
  "params": { "taskId": "<taskId>" }
}
```

---

### 4.4 SMTP Outbound (`aamp.outbound.ts`)

**文件**: [mvp-runner/src/outbound/aamp.outbound.ts](file:///workspace/mvp-runner/src/outbound/aamp.outbound.ts)

#### `AampOutbound`

基于 `nodemailer` 的 SMTP 结果回传。

##### 配置接口 `SmtpConfig`

| 字段 | 类型 | 说明 |
|------|------|------|
| `host` | string | SMTP 服务器地址 |
| `port` | number | SMTP 端口（通常 587） |
| `secure` | boolean | 是否使用 TLS |
| `user` | string | 邮箱账号 |
| `pass` | string | 邮箱密码 |

##### 事件订阅

```typescript
constructor(emitter: LifecycleEmitter, smtp: SmtpConfig) {
  // 订阅 ack 和 result 事件
  emitter.onEvent('ack', (e) => this.sendAck(e));
  emitter.onEvent('result', (e) => this.sendResult(e));
}
```

##### `sendAck(evt)`

发送任务确认邮件：

| Header | 值 |
|--------|-----|
| `X-AAMP-Version` | `1.1` |
| `X-AAMP-Intent` | `task.ack` |
| `X-AAMP-TaskId` | `<taskId>` |
| `In-Reply-To` | `<原始邮件 Message-ID>` |

##### `sendResult(evt)`

发送任务结果邮件：

| Header | 值 |
|--------|-----|
| `X-AAMP-Version` | `1.1` |
| `X-AAMP-Intent` | `task.result` |
| `X-AAMP-TaskId` | `<taskId>` |
| `X-AAMP-Status` | `completed` / `failed` |
| `X-AAMP-ResultDocToken` | 飞书 Docx Token（如有） |
| `X-AAMP-ResultDocUrl` | 飞书 Docx URL（如有） |
| `In-Reply-To` | `<原始邮件 Message-ID>` |

**阶段四变更**：邮件正文不再包含执行结果，仅发送 `doc_token` 和 `url`，结果内容存储在飞书云盘。

---

### 4.5 Meshmail Outbound (`aamp-meshmail.outbound.ts`)

**文件**: [mvp-runner/src/outbound/aamp-meshmail.outbound.ts](file:///workspace/mvp-runner/src/outbound/aamp-meshmail.outbound.ts)

#### `AampMeshmailOutbound`

基于 JMAP `Message/send` API 的结果回传，替代 SMTP。

##### 核心方法

| 方法 | 说明 |
|------|------|
| `sendAck(evt)` | JMAP 发送 Ack 消息 |
| `sendResult(evt)` | JMAP 发送 Result 消息 |
| `jmapCall(method, params)` | 通用 JMAP API 调用封装 |

##### JMAP `Message/send`

```http
POST /jmap/api
Content-Type: application/json
Authorization: Basic <token>

{
  "method": "Message/send",
  "params": {
    "from": "<email>",
    "to": ["<aampFrom>"],
    "subject": "Result: <taskId>",
    "headers": { /* X-AAMP-* */ },
    "body": "..."
  }
}
```

---

## 5. AAMP 邮件协议规范

### 5.1 任务派发邮件格式

```
From:    sender@example.com
To:      pmcli@agentteams.local
Subject: [Optional] Task Subject
X-AAMP-Version: 1.1
X-AAMP-Intent: task.dispatch
X-AAMP-TaskId: <uuid>              (可选，服务端自动生成)
X-AAMP-Priority: urgent|high|normal (可选，默认 normal)
X-AAMP-PromptDocToken: <doc_token>  (可选，飞书 Docx Token)

<任务 Prompt 正文>
```

### 5.2 任务确认邮件格式

```
From:    agentteams@local
To:      sender@example.com
Subject: Ack: <taskId>
In-Reply-To: <原始邮件 Message-ID>
X-AAMP-Version: 1.1
X-AAMP-Intent: task.ack
X-AAMP-TaskId: <taskId>

Task received and accepted.
```

### 5.3 任务结果邮件格式

```
From:    agentteams@local
To:      sender@example.com
Subject: Result: <taskId>
In-Reply-To: <原始邮件 Message-ID>
X-AAMP-Version: 1.1
X-AAMP-Intent: task.result
X-AAMP-TaskId: <taskId>
X-AAMP-Status: completed|failed
X-AAMP-ResultDocToken: <doc_token>  (如有)
X-AAMP-ResultDocUrl: <url>          (如有)

Task completed.

Result document:
https://example.com/doc/xxx

For machine processing, see X-AAMP-ResultDocToken.
```

### 5.4 Header 规范汇总

| Header | 方向 | 必填 | 说明 |
|--------|------|------|------|
| `X-AAMP-Version` | 双向 | 是 | 协议版本，当前 `1.1` |
| `X-AAMP-Intent` | 双向 | 是 | 意图类型：`task.dispatch` / `task.ack` / `task.result` |
| `X-AAMP-TaskId` | 双向 | 是 | 任务唯一标识 |
| `X-AAMP-Priority` | In | 否 | 优先级：`urgent` / `high` / `normal` |
| `X-AAMP-Status` | Out | 是 | 结果状态：`completed` / `failed` |
| `X-AAMP-ResultDocToken` | Out | 否 | 飞书结果文档 Token |
| `X-AAMP-ResultDocUrl` | Out | 否 | 飞书结果文档 URL |
| `X-AAMP-PromptDocToken` | In | 否 | 飞书 Prompt 文档 Token（DocEnricher 使用） |
| `In-Reply-To` | Out | 是 | 引用原始邮件 Message-ID |

---

## 6. 数据流

### 6.1 AAMP 任务派发完整流程

```
外部系统发送邮件
    │
    ▼
┌─────────────────────────────────────┐
│ AAMP Inbound                        │
│ ┌─────────────┐  ┌───────────────┐ │
│ │ IMAP 模式   │  │ Meshmail 模式 │ │
│ │ 监听 INBOX  │  │ 轮询 JMAP API │ │
│ │ 未读邮件    │  │ /jmap/api     │ │
│ └──────┬──────┘  └───────┬───────┘ │
│        │                  │         │
│        └────────┬─────────┘         │
│                 ▼                   │
│        解析邮件 Header               │
│        提取 X-AAMP-* 字段            │
│        构建 TaskRequest              │
│                 │                   │
│        ┌────────┴────────┐          │
│        ▼                 ▼          │
│   标记已读/确认      调用 onTask(req)│
└────────────────────┬────────────────┘
                     │
                     ▼
            TaskRouter.dispatch(req)
                     │
        ┌────────────┼────────────┐
        ▼            ▼            ▼
   幂等检查    持久化到 SQLite   DocEnricher
   (isDup)     (saveTask)       (enrich)
        │            │            │
        └────────────┴────────────┘
                     │
                     ▼
              Runner.run(enrichedReq)
                     │
              CDPClient → Trae IDE
                     │
              执行结果返回
                     │
              emitter.emitEvent({ kind: 'result', ... })
                     │
        ┌────────────┼────────────┐
        ▼            ▼            ▼
   LarkImOutbound  AAMP Outbound   TaskStore
   (打印日志)      (sendResult)    (markCompleted)
        │            │
        │            ▼
        │    ┌───────────────┐
        │    │ SMTP 模式     │
        │    │ nodemailer    │
        │    │ 发送结果邮件   │
        │    └───────────────┘
        │    ┌───────────────┐
        │    │ Meshmail 模式 │
        │    │ JMAP API      │
        │    │ Message/send  │
        │    └───────────────┘
        │
        ▼
   飞书群聊收到结果（TODO）
```

### 6.2 AAMP Outbound 结果回传流程

```
Runner 执行完成
    │
    ▼
emitter.emitEvent({
  kind: 'result',
  taskId,
  payload: {
    status: 'completed',
    markdown: '...',
    resultDocToken: '...',
    resultDocUrl: '...',
    origin: { aampFrom, aampMessageId }
  }
})
    │
    ▼
AampOutbound.onResult(evt)
    │
    ▼
检查 evt.payload.origin.aampFrom
    │
    ├── 不存在 → 静默返回（非 AAMP 来源任务）
    │
    └── 存在 → 构建邮件
              │
              ├── 有 docToken + docUrl
              │   → 正文：结果文档链接
              │   → Header：X-AAMP-ResultDocToken / X-AAMP-ResultDocUrl
              │
              └── 无 docToken
                  → 正文：直接返回 markdown 内容
              │
              ▼
        nodemailer.sendMail({ to: aampFrom, ... })
              │
              ▼
        外部系统收到结果邮件
```

---

## 7. 环境变量配置

### 7.1 IMAP 模式（默认）

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `AAMP_BACKEND` | 否 | `imap` | 后端类型 |
| `AAMP_IMAP_HOST` | **是** | — | IMAP 服务器地址 |
| `AAMP_IMAP_PORT` | 否 | `993` | IMAP 端口 |
| `AAMP_IMAP_SECURE` | 否 | `true` | 是否使用 TLS |
| `AAMP_EMAIL` | **是** | — | 邮箱账号 |
| `AAMP_PASSWORD` | **是** | — | 邮箱密码 |
| `AAMP_SMTP_HOST` | **是**（Outbound） | — | SMTP 服务器地址 |
| `AAMP_SMTP_PORT` | 否 | `587` | SMTP 端口 |
| `AAMP_SMTP_SECURE` | 否 | `false` | 是否使用 TLS |

### 7.2 Meshmail 模式

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `AAMP_BACKEND` | **是** | — | 必须设为 `meshmail` |
| `AAMP_MESHMAIL_BASE_URL` | **是** | — | Meshmail API 地址 |
| `AAMP_MESHMAIL_EMAIL` | **是** | — | 接收任务的邮箱 |
| `AAMP_MESHMAIL_SMTP_PASSWORD` | **是** | — | SMTP 密码 |
| `AAMP_MESHMAIL_TOKEN` | **是** | — | API Token |

### 7.3 配置示例

```bash
# IMAP 模式
AAMP_BACKEND=imap
AAMP_IMAP_HOST=imap.example.com
AAMP_IMAP_PORT=993
AAMP_IMAP_SECURE=true
AAMP_EMAIL=agent@example.com
AAMP_PASSWORD=secret
AAMP_SMTP_HOST=smtp.example.com
AAMP_SMTP_PORT=587
AAMP_SMTP_SECURE=false

# Meshmail 模式
AAMP_BACKEND=meshmail
AAMP_MESHMAIL_BASE_URL=https://api.meshmail.ai
AAMP_MESHMAIL_EMAIL=agent@meshmail.ai
AAMP_MESHMAIL_SMTP_PASSWORD=secret
AAMP_MESHMAIL_TOKEN=abc123
```

---

## 8. 与 TaskRouter 的集成

**文件**: [mvp-runner/src/index.ts](file:///workspace/mvp-runner/src/index.ts) 第104-115行

```typescript
const aampInbound = createAampTransport();
if (aampInbound) {
  aampInbound.onTaskRequest((req) => router.dispatch(req));

  // 异步启动轮询
  aampInbound.start().catch((err: any) => {
    console.error('[aamp] Failed to start:', err.message);
  });

  console.log('[aamp] Inbound started (backend=%s)', process.env.AAMP_BACKEND ?? 'imap');
  bootLogger.mark('AAMP inbound started');
}
```

AAMP Inbound 通过 `onTaskRequest` 注册回调，所有收到的邮件任务都会调用 `router.dispatch(req)`，与 Lark IM 入口共用同一路由逻辑。

---

## 9. 与 LifecycleEmitter 的集成

**文件**: [mvp-runner/src/index.ts](file:///workspace/mvp-runner/src/index.ts) 第85-88行

```typescript
const aampOutbound = createAampOutbound(emitter);
if (aampOutbound) {
  console.log('[aamp] Outbound registered (backend=%s)', process.env.AAMP_BACKEND ?? 'imap');
}
```

AAMP Outbound 在构造函数中订阅 `LifecycleEmitter` 的 `ack` 和 `result` 事件：

```typescript
// aamp.outbound.ts
emitter.onEvent('ack', (e) => this.sendAck(e));
emitter.onEvent('result', (e) => this.sendResult(e));
```

当 Runner 执行完成并触发 `result` 事件时，AAMP Outbound 自动发送结果邮件回原发件人。

---

## 10. 与 DocEnricher 的集成

**文件**: [mvp-runner/src/core/doc.enricher.ts](file:///workspace/mvp-runner/src/core/doc.enricher.ts)

AAMP 邮件可以通过 Header 引用飞书 Docx 作为 Prompt 真源：

```typescript
async enrich(req: TaskRequest): Promise<TaskRequest> {
  const token = req.rawHeaders?.['x-aamp-promptdoctoken'];

  if (!token) {
    // 向后兼容：仍允许 prompt 直接来自正文
    return req;
  }

  const markdown = await this.docStore.readMarkdown(token);

  return {
    ...req,
    prompt: markdown,  // 用飞书文档内容替换邮件正文
  };
}
```

**使用方式**：在任务派发邮件中添加 Header：

```
X-AAMP-PromptDocToken: doxcnxxxxxxxxxxxxxxxxxxxx
```

DocEnricher 会自动从飞书云盘读取该 Token 对应的文档内容，作为实际执行的 Prompt。

---

## 11. 已知问题与 TODO

### 11.1 飞书监听绑定缺失（已修复）

**问题**：`index.ts` 中 `LarkClient` 启动后，`LarkImTransport` 未通过 `onMessage()` 绑定到 `LarkClient`，导致飞书消息被静默丢弃。

**修复**：在 `index.ts` 第101行后添加：

```typescript
larkClient.onMessage((inbound) => {
  larkTransport.handleMessage({
    text: inbound.text,
    chatId: inbound.chatId,
    userId: inbound.senderId,
    messageId: inbound.messageId,
  });
});
```

### 11.2 AAMP 授权 TODO

**文件**: [mvp-runner/src/runners/base.ts](file:///workspace/mvp-runner/src/runners/base.ts) 第54-57行

```typescript
if (req.origin.aampFrom) {
  // TODO: 通过 aampFrom 查找 openId 并授权
  // const openId = await this.lookupOpenId(req.origin.aampFrom);
  // if (openId) await this.docStore.grantRead(docToken, openId);
}
```

AAMP 来源任务的结果文档，目前无法自动授权给原发件人访问。

### 11.3 LarkImOutbound 未实现

**文件**: [mvp-runner/src/outbound/lark-im.outbound.ts](file:///workspace/mvp-runner/src/outbound/lark-im.outbound.ts)

飞书结果回传目前仅打印日志，TODO 接入飞书 OpenAPI 实际发送消息。

### 11.4 CDP 连接失败（Trae 版本升级）

**问题**：Trae 版本升级后，CDP 端口 `9222` 仅暴露 `about:blank` 页面，无法匹配 `Trae` 或 `SOLO` 标题的目标。

**根因**：`cdp/client.ts` 第108行过滤条件：

```typescript
t.type === 'page' && (t.title?.includes('Trae') || t.title?.includes('SOLO'))
```

**建议**：检查 Trae IDE 的远程调试设置，确认 `--remote-debugging-port=9222` 参数是否仍然有效。

---

## 12. 附录：代码引用

### 12.1 核心文件清单

| 文件 | 职责 |
|------|------|
| [mvp-runner/src/transports/aamp.factory.ts](file:///workspace/mvp-runner/src/transports/aamp.factory.ts) | 工厂：创建 Transport 和 Outbound |
| [mvp-runner/src/transports/aamp-imap.transport.ts](file:///workspace/mvp-runner/src/transports/aamp-imap.transport.ts) | IMAP Inbound 实现 |
| [mvp-runner/src/transports/aamp-meshmail.transport.ts](file:///workspace/mvp-runner/src/transports/aamp-meshmail.transport.ts) | Meshmail JMAP Inbound 实现 |
| [mvp-runner/src/outbound/aamp.outbound.ts](file:///workspace/mvp-runner/src/outbound/aamp.outbound.ts) | SMTP Outbound 实现 |
| [mvp-runner/src/outbound/aamp-meshmail.outbound.ts](file:///workspace/mvp-runner/src/outbound/aamp-meshmail.outbound.ts) | Meshmail JMAP Outbound 实现 |
| [mvp-runner/src/core/types.ts](file:///workspace/mvp-runner/src/core/types.ts) | TaskRequest / LifecycleEvent 类型定义 |
| [mvp-runner/src/core/router.ts](file:///workspace/mvp-runner/src/core/router.ts) | TaskRouter 调度逻辑 |
| [mvp-runner/src/core/emitter.ts](file:///workspace/mvp-runner/src/core/emitter.ts) | LifecycleEmitter 事件总线 |
| [mvp-runner/src/core/doc.enricher.ts](file:///workspace/mvp-runner/src/core/doc.enricher.ts) | DocEnricher Prompt 富化 |
| [mvp-runner/src/index.ts](file:///workspace/mvp-runner/src/index.ts) | 启动入口，集成所有组件 |

### 12.2 依赖版本

```json
{
  "imapflow": "^1.0.164",
  "nodemailer": "^6.9.16",
  "mailparser": "^3.7.2"
}
```

---

*本文档基于 `trae/solo-agent-7GnOo7` 分支代码分析生成，涵盖截至 2026-06-04 的最新实现。*
