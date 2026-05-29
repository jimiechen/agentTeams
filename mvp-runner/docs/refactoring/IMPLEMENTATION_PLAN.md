# MVP-Runner 重大重构实施方案

## 文档信息
- **版本**: v1.0
- **日期**: 2026-05-29
- **状态**: 待评审

---

## 一、方案概述

### 1.1 重构目标

将 mvp-runner 从**飞书机器人驱动脚本**升级为**文档驱动的 Agent 执行引擎**，实现：

1. **协议解耦**: 支持 AAMP(邮件)、飞书 IM、HTTP API 多入口
2. **内容真源**: 飞书云盘 Markdown 作为唯一内容来源
3. **执行隔离**: CDP 单例 + chatMutex 串行执行
4. **生产稳定**: 幂等、降级、归档、恢复能力

### 1.2 五阶段重构路径

| 阶段 | 目标 | 工作量 | 风险 |
|------|------|--------|------|
| 阶段一 | 内部结构重构 | 中等 | 低 |
| 阶段二 | AAMP 协议接入 | 中等 | 中 |
| 阶段三 | CDP 单例化 | 低 | 低 |
| 阶段四 | 飞书云盘 Markdown 真源 | 高 | 高 |
| 阶段五 | 生产化韧性 | 中等 | 中 |

---

## 二、现状分析

### 2.1 当前架构

```
┌─────────────────────────────────────────────────────────────┐
│  Entry Points                                                │
│  - LarkBot (WebSocket)                                       │
│  - WikiBot Handler                                           │
└──────────────────────┬──────────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────────┐
│  MultiTaskRunner                                             │
│  - handle() 消息处理                                         │
│  - withChatMutex 串行执行                                    │
│  - HeartbeatDetector 心跳检测                                │
│  - LarkDocUploader 文档上传                                  │
└──────────────────────┬──────────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────────┐
│  Actions                                                     │
│  - switchTask, fillPrompt, submit, waitResponse             │
└──────────────────────┬──────────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────────┐
│  CDPClient (单实例，但非单例模式)                            │
│  - Runtime.evaluate                                          │
│  - DOM 操作                                                  │
└─────────────────────────────────────────────────────────────┘
```

### 2.2 现有代码结构

```
src/
├── actions/           # CDP 操作封装
├── cdp/              # CDP 客户端
├── core/             # 缺少统一核心抽象
├── heartbeat/        # 心跳检测系统
├── lark/             # 飞书客户端
├── runners/          # 缺少 Runner 抽象
├── skills/           # Wiki 技能
├── transports/       # 缺少 Transport 抽象
├── utils/            # 工具函数
├── wikibot/          # WikiBot 处理器
├── workspace/        # 工作空间管理
├── index.ts          # 启动入口
├── runner.ts         # 单任务 runner
├── runner-multi.ts   # 多任务 runner
└── mutex.ts          # 全局锁
```

### 2.3 关键依赖

```json
{
  "@larksuiteoapi/node-sdk": "^1.36.0",  // 飞书 SDK
  "async-mutex": "^0.5.0",               // 互斥锁
  "chrome-remote-interface": "^0.33.2",  // CDP
  "p-queue": "^9.2.0",                   // 队列
  "p-retry": "^6.2.0"                    // 重试
}
```

---

## 三、方案评审

### 3.1 与现有代码兼容性分析

#### ✅ 兼容部分

1. **chatMutex 已存在**
   - 当前已实现 `withChatMutex` 全局锁
   - 方案要求完全一致，可直接复用

2. **飞书 SDK 已集成**
   - 已使用 `@larksuiteoapi/node-sdk`
   - LarkDocUploader 已实现文件上传
   - 阶段四可直接复用

3. **Heartbeat 系统已存在**
   - 三层检测架构 (Layer1/2/3)
   - RecoveryExecutor 已实现
   - 阶段三只读限制需要验证

4. **多工作空间支持**
   - WorkspaceLoader 已实现
   - 可映射到方案中的 Runner 概念

#### ⚠️ 需要调整部分

1. **CDPClient 非单例**
   - 当前: `new CDPClient()` 多处调用
   - 需要: 改为 `CDPClient.getInstance()`

2. **缺少 Transport 抽象**
   - 当前: LarkBot 直接处理消息
   - 需要: LarkImTransport + TaskRequest 转换

3. **缺少 Router 层**
   - 当前: MultiTaskRunner 直接处理
   - 需要: TaskRouter 统一调度

4. **缺少 LifecycleEmitter**
   - 当前: 直接调用 bot.sendText
   - 需要: 事件驱动架构

5. **心跳检测器写 DOM 问题**
   - recovery-executor.ts 中多处 `el.click()`
   - 需要验证是否符合阶段三"只读"要求

#### ❌ 冲突部分

1. **inject-prompt.ts 脚本**
   - 存在 `scripts/inject-prompt.ts`
   - 阶段三要求删除或替换为 HTTP API

2. **Runner 职责不统一**
   - runner.ts: 单任务顺序执行
   - runner-multi.ts: 多任务并发管理
   - 需要合并为统一 Runner 基类

---

## 四、关键风险识别

### 4.1 高风险项

| 风险 | 影响 | 概率 | 缓解措施 |
|------|------|------|----------|
| **阶段四云盘 API 不稳定** | 系统不可用 | 中 | Fallback 机制、邮件正文兜底 |
| **心跳检测器写 DOM** | 阶段三验收失败 | 高 | 提前审计所有 CDP 调用 |
| **CDP 单例改造遗漏** | 并发竞争 | 中 | 全局搜索 + ESLint 规则 |
| **AAMP 邮件协议调试** | 阶段二延期 | 中 | 准备测试邮箱、本地 mock |

### 4.2 实施难点

1. **阶段四: Markdown ↔ Docx 转换**
   - 方案使用最简 block 写入
   - 复杂 Markdown 格式可能丢失
   - 建议: 先支持基础格式，逐步增强

2. **阶段五: 幂等实现**
   - 需要 SQLite 持久化
   - 需要处理进程重启恢复
   - 建议: 使用 better-sqlite3，简单可靠

3. **心跳与执行竞态**
   - 当前 RecoveryExecutor 会点击按钮
   - 阶段三要求 Heartbeat 只读
   - 需要明确边界：Heartbeat 检测，Recovery 执行

---

## 五、详细实施方案

### 5.1 阶段一：内部结构重构

#### 目标
将 mvp-runner 从"飞书机器人驱动脚本"重构为"协议无关的任务调度内核"

#### 新增/修改文件

```
src/
├── core/
│   ├── types.ts          # 新增: TaskRequest, LifecycleEvent
│   ├── router.ts         # 新增: TaskRouter
│   ├── emitter.ts        # 新增: LifecycleEmitter
│   └── mutex.ts          # 移动: 现有 mutex.ts
├── runners/
│   ├── base.ts           # 新增: Runner 抽象基类
│   ├── pmcli.runner.ts   # 新增: PMCLI Runner
│   ├── devcli.runner.ts  # 新增: DEVCLI Runner
│   └── quant.runner.ts   # 新增: QuantBot Runner
├── transports/
│   └── lark-im.transport.ts  # 新增: 飞书 IM Transport
├── outbound/
│   └── lark-im.outbound.ts   # 新增: 飞书 IM 出站
└── index.ts              # 修改: 重组启动逻辑
```

#### 关键代码变更

**1. core/types.ts (新增)**
```typescript
export type TaskTarget = 'PMCLI' | 'DEVCLI' | 'QuantBot';
export type TaskSource = 'lark-im' | 'http' | 'schedule';

export interface TaskRequest {
  taskId: string;
  source: TaskSource;
  target: TaskTarget;
  prompt: string;
  priority: 'urgent' | 'high' | 'normal';
  origin: {
    larkChatId?: string;
    larkUserId?: string;
  };
}
```

**2. runners/base.ts (新增)**
```typescript
export abstract class Runner {
  protected abstract _execute(req: TaskRequest): Promise<RunnerOutput>;
  
  async run(req: TaskRequest): Promise<void> {
    await withChatMutex(`run-${this.id}`, async () => {
      this.emitter.emitEvent({ kind: 'ack', ... });
      const result = await this._execute(req);
      this.emitter.emitEvent({ kind: 'result', payload: result, ... });
    });
  }
}
```

**3. transports/lark-im.transport.ts (新增)**
```typescript
export class LarkImTransport {
  constructor(private onTask: (req: TaskRequest) => void) {}
  
  handleMessage(message: any) {
    // 转换 Lark 消息为 TaskRequest
    const req: TaskRequest = {
      taskId: uuidv4(),
      source: 'lark-im',
      target: this.routeTarget(message),
      prompt: this.extractPrompt(message),
      priority: 'normal',
      origin: { larkChatId: message.chatId, larkUserId: message.userId },
    };
    this.onTask(req);
  }
}
```

**4. index.ts (修改)**
```typescript
const emitter = new LifecycleEmitter();
const router = new TaskRouter();

// 注册 Runner
router.register('PMCLI', new PMCLIRunner('PMCLI', emitter));
router.register('DEVCLI', new DEVCLIRunner('DEVCLI', emitter));

// 注册 Outbound
new LarkImOutbound(emitter);

// 启动 Transport
const larkTransport = new LarkImTransport((req) => router.dispatch(req));
await larkTransport.start();
```

#### 验收标准
- [ ] 飞书 @PMCLI 仍然能执行
- [ ] 代码中没有 Runner 直接发送飞书消息
- [ ] 所有 Trae 操作必须走 chatMutex
- [ ] 入口只产出 TaskRequest
- [ ] index.ts 不再包含业务逻辑

---

### 5.2 阶段二：AAMP 协议接入

#### 目标
将 AAMP（邮件）接成第一类入口，跑通 task.dispatch → task.ack → task.result

#### 新增依赖
```bash
npm install imapflow mailparser nodemailer uuid
```

#### 新增/修改文件

```
src/
├── transports/
│   ├── aamp-imap.transport.ts   # 新增: IMAP 收邮件
│   └── lark-im.transport.ts     # 已存在
├── outbound/
│   ├── aamp.outbound.ts         # 新增: SMTP 发邮件
│   └── lark-im.outbound.ts      # 已存在
├── core/
│   └── types.ts                 # 修改: 扩展 source = 'aamp'
└── index.ts                     # 修改: 注册 AAMP
```

#### 关键代码变更

**1. core/types.ts (修改)**
```typescript
export type TaskSource = 'lark-im' | 'aamp' | 'http' | 'schedule';

export interface TaskRequest {
  // ...
  origin: {
    larkChatId?: string;
    larkUserId?: string;
    aampFrom?: string;
    aampMessageId?: string;
  };
  rawHeaders?: Record<string, string>;
}
```

**2. transports/aamp-imap.transport.ts (新增)**
```typescript
export class AampOverImapTransport {
  async start() {
    await this.client.connect();
    for await (const msg of this.client.fetch({ seen: false }, { source: true })) {
      const parsed = await simpleParser(msg.source);
      await this.handleMessage(parsed, msg.uid);
    }
  }
  
  private async handleMessage(mail: any, uid: number) {
    const headers = this.extractHeaders(mail);
    if (headers['x-aamp-intent'] !== 'task.dispatch') return;
    
    const req: TaskRequest = {
      taskId: headers['x-aamp-taskid'] || uuidv4(),
      source: 'aamp',
      target: this.routeTarget(headers['to']),
      prompt: mail.text?.trim() ?? '',
      priority: headers['x-aamp-priority'] || 'normal',
      origin: {
        aampFrom: headers['from'],
        aampMessageId: headers['message-id'],
      },
      rawHeaders: headers,
    };
    
    this.onTask?.(req);
    await this.markSeen(uid);
  }
}
```

**3. outbound/aamp.outbound.ts (新增)**
```typescript
export class AampOutbound {
  constructor(emitter: LifecycleEmitter, smtp: SmtpConfig) {
    this.transporter = nodemailer.createTransport(smtp);
    emitter.onEvent('ack', (e) => this.sendAck(e));
    emitter.onEvent('result', (e) => this.sendResult(e));
  }
  
  private async sendResult(evt: any) {
    await this.transporter.sendMail({
      to: evt.origin?.aampFrom,
      headers: {
        'X-AAMP-Version': '1.1',
        'X-AAMP-Intent': 'task.result',
        'X-AAMP-TaskId': evt.taskId,
        'X-AAMP-Status': evt.payload.status,
      },
      text: evt.payload.markdown || '',
    });
  }
}
```

**4. index.ts (修改)**
```typescript
// AAMP Outbound
new AampOutbound(emitter, {
  host: process.env.AAMP_SMTP_HOST!,
  port: Number(process.env.AAMP_SMTP_PORT!),
  user: process.env.AAMP_EMAIL!,
  pass: process.env.AAMP_PASSWORD!,
});

// AAMP Inbound
const aampInbound = new AampOverImapTransport({
  host: process.env.AAMP_IMAP_HOST!,
  port: Number(process.env.AAMP_IMAP_PORT!),
  user: process.env.AAMP_EMAIL!,
  pass: process.env.AAMP_PASSWORD!,
});
aampInbound.onTaskRequest((req) => router.dispatch(req));
aampInbound.start();
```

#### 环境变量
```bash
# AAMP 邮件配置
AAMP_EMAIL=runner@example.com
AAMP_PASSWORD=xxx
AAMP_IMAP_HOST=imap.example.com
AMAP_IMAP_PORT=993
AAMP_SMTP_HOST=smtp.example.com
AAMP_SMTP_PORT=587
```

#### 验收标准
- [ ] `aamp-cli dispatch` 或邮件发出 `X-AAMP-Intent: task.dispatch`
- [ ] mvp-runner 日志出现 `[aamp-imap] received task.dispatch`
- [ ] Runner 执行，chatMutex 生效
- [ ] 收到 `X-AAMP-Intent: task.ack`
- [ ] 收到 `X-AAMP-Intent: task.result`
- [ ] 飞书 IM 入口仍可用

---

### 5.3 阶段三：CDP 单例化

#### 目标
全进程只有一个 CDPClient 实例，根治并发竞争

#### 修改文件

```
src/
├── cdp/
│   └── client.ts         # 修改: 单例模式
├── runners/
│   └── base.ts           # 修改: 使用 CDPClient.getInstance()
└── scripts/
    └── inject-prompt.ts  # 删除或替换
```

#### 关键代码变更

**1. cdp/client.ts (修改)**
```typescript
export class CDPClient {
  private static instance: CDPClient;
  private client: any;
  
  private constructor() {}
  
  static getInstance(): CDPClient {
    if (!CDPClient.instance) {
      CDPClient.instance = new CDPClient();
    }
    return CDPClient.instance;
  }
  
  async connect() {
    if (this.client) return;
    // ... 原有连接逻辑
  }
  
  disconnect(): void {
    // 单例禁止外部断开
    console.warn('[cdp] disconnect ignored (singleton)');
  }
}
```

**2. runners/base.ts (修改)**
```typescript
export abstract class Runner {
  protected async _execute(req: TaskRequest): Promise<RunnerOutput> {
    const cdp = CDPClient.getInstance();  // 使用单例
    // ...
  }
}
```

**3. 删除 inject-prompt.ts**
```bash
# 删除或替换为 HTTP API
rm scripts/inject-prompt.ts
```

**4. 新增 HTTP 调试入口 (可选)**
```typescript
// src/transports/http-api.transport.ts
export class HttpApiTransport {
  start(port = 3001) {
    app.post('/api/inject', (req, res) => {
      const task: TaskRequest = {
        taskId: uuidv4(),
        source: 'http',
        target: req.body.target,
        prompt: req.body.prompt,
        // ...
      };
      this.onTask(task);
      res.json({ ok: true });
    });
  }
}
```

**5. ESLint 规则 (推荐)**
```javascript
// .eslintrc.js
module.exports = {
  rules: {
    'no-restricted-imports': ['error', {
      paths: [{
        name: '../cdp/client',
        message: 'Only runners may import CDPClient. Use CDPClient.getInstance()',
      }],
    }],
  },
};
```

#### 验收标准
- [ ] 全仓库 `new CDPClient()` 次数 = 0
- [ ] CDPClient 构造函数 private
- [ ] 不存在 inject-prompt.ts
- [ ] HTTP 注入走 Router
- [ ] Runner 唯一调用 CDP
- [ ] Heartbeat 只读 (需要验证)
- [ ] 两封并发邮件串行执行

#### Heartbeat 只读验证清单
需要检查以下文件是否有 DOM 写操作：
- [ ] `src/heartbeat/detector.ts`
- [ ] `src/heartbeat/recovery-executor.ts`
- [ ] `src/heartbeat/layer1.ts`

---

### 5.4 阶段四：飞书云盘 Markdown 真源

#### 目标
任务提示词与执行结果不再通过 IM/邮件正文传递，prompt.md / result.md 成为唯一内容真源

#### 前置条件
飞书机器人权限：
- `docs:doc:readonly`
- `docs:doc`
- `drive:drive:readonly`
- `drive:drive`
- `contact:user.id:readonly`

#### 新增/修改文件

```
src/
├── docstore/
│   ├── lark.docstore.ts      # 新增: Docx 读写
│   ├── folder.resolver.ts    # 新增: 目录结构
│   └── permission.guard.ts   # 新增: 自动授权
├── core/
│   ├── doc.enricher.ts       # 新增: prompt.md → TaskRequest
│   └── router.ts             # 修改: 接入 DocEnricher
├── runners/
│   └── base.ts               # 修改: 输出改为 markdown
├── outbound/
│   └── aamp.outbound.ts      # 修改: 发送 doc_token
└── index.ts                  # 修改: 注册 DocEnricher
```

#### 关键代码变更

**1. docstore/lark.docstore.ts (新增)**
```typescript
export class LarkDocStore {
  async readMarkdown(docToken: string): Promise<string> {
    const resp = await this.client.docx.v1.document.rawContent({
      path: { document_id: docToken },
    });
    return resp.data?.content ?? '';
  }
  
  async writeMarkdown(opts: {
    title: string;
    content: string;
    folderToken: string;
  }): Promise<{ docToken: string; url: string }> {
    // 1. 创建文档
    const created = await this.client.docx.v1.document.create({
      data: { title: opts.title, folder_token: opts.folderToken },
    });
    
    // 2. 写入内容 (最简 block 方式)
    await this.client.docx.v1.documentBlockChildren.create({
      path: { document_id: docToken, block_id: docToken },
      data: {
        children: [{
          block_type: 2,
          text: { elements: [{ text_run: { content: opts.content } }] },
        }],
      },
    });
    
    return { docToken, url: `https://feishu.cn/docx/${docToken}` };
  }
  
  async grantRead(docToken: string, openId: string) {
    await this.client.drive.v1.permissionMember.create({
      path: { token: docToken },
      params: { type: 'docx', need_notification: false },
      data: { member_type: 'openid', member_id: openId, perm: 'view' },
    });
  }
}
```

**2. core/doc.enricher.ts (新增)**
```typescript
export class DocEnricher {
  constructor(private docStore: LarkDocStore) {}
  
  async enrich(req: TaskRequest): Promise<TaskRequest> {
    const token = req.rawHeaders?.['x-aamp-promptdoctoken'];
    if (!token) return req;  // 向后兼容
    
    const markdown = await this.docStore.readMarkdown(token);
    return { ...req, prompt: markdown };
  }
}
```

**3. runners/base.ts (修改)**
```typescript
export interface RunnerOutput {
  markdown: string;
  status: 'completed' | 'failed';
  artifacts?: any[];
}

export abstract class Runner {
  constructor(
    protected readonly id: string,
    protected readonly emitter: LifecycleEmitter,
    protected readonly docStore: LarkDocStore,  // 新增
    protected readonly folderResolver: FolderResolver,  // 新增
  ) {}
  
  async run(req: TaskRequest): Promise<void> {
    await withChatMutex(`run-${this.id}`, async () => {
      this.emitter.emitEvent({ kind: 'ack', ... });
      
      const result = await this._execute(req);
      
      // 写入 result.md
      const folder = this.folderResolver.resolve(req.taskId, req.target);
      const { docToken, url } = await this.docStore.writeMarkdown({
        title: `result-${req.taskId}`,
        content: result.markdown,
        folderToken: folder,
      });
      
      // 自动授权
      if (req.origin.aampFrom) {
        const openId = await this.lookupOpenId(req.origin.aampFrom);
        if (openId) await this.docStore.grantRead(docToken, openId);
      }
      
      this.emitter.emitEvent({
        kind: 'result',
        payload: { status: result.status, resultDocToken: docToken, resultDocUrl: url },
      });
    });
  }
}
```

**4. outbound/aamp.outbound.ts (修改)**
```typescript
private async sendResult(evt: any) {
  const payload = evt.payload;
  
  await this.transporter.sendMail({
    to: evt.origin?.aampFrom,
    headers: {
      'X-AAMP-Version': '1.1',
      'X-AAMP-Intent': 'task.result',
      'X-AAMP-TaskId': evt.taskId,
      'X-AAMP-Status': payload.status,
      'X-AAMP-ResultDocToken': payload.resultDocToken,
      'X-AAMP-ResultDocUrl': payload.resultDocUrl,
    },
    text: `Task completed.\n\nResult document:\n${payload.resultDocUrl}`,
  });
}
```

**5. core/router.ts (修改)**
```typescript
export class TaskRouter {
  async dispatch(req: TaskRequest): Promise<void> {
    const enriched = await this.docEnricher.enrich(req);  // 新增
    const runner = this.runners[enriched.target];
    await runner.run(enriched);
  }
}
```

#### 云盘目录结构
```
/AAMP-Tasks/
  └── 2026-05/
      └── PMCLI/
          └── <taskId>/
              ├── prompt.md
              └── result.md

/AAMP-Archive/
  └── 2026/
      └── 05/
```

#### 验收标准
- [ ] 用飞书云盘手动创建 `prompt.md`
- [ ] 邮件发送 `X-AAMP-PromptDocToken`
- [ ] mvp-runner 从云盘读取 Markdown
- [ ] Trae 正确执行 Markdown prompt
- [ ] 云盘生成 `result.md`
- [ ] dispatcher 打开链接可见结果
- [ ] 邮件正文不再包含执行结果
- [ ] Runner / CDP 完全不感知云盘存在

---

### 5.5 阶段五：生产化韧性

#### 目标
系统在网络抖动、邮件重复投递、飞书 API 限流、进程重启等情况下仍然稳定

#### 新增依赖
```bash
npm install better-sqlite3
```

#### 新增/修改文件

```
src/
├── core/
│   ├── task.repository.ts    # 新增: SQLite 任务持久化
│   └── router.ts             # 修改: 幂等判断
├── docstore/
│   └── lark.docstore.ts      # 修改: 重试机制
├── runners/
│   └── base.ts               # 修改: fallback 逻辑
├── scripts/
│   └── archive.ts            # 新增: 归档脚本
└── index.ts                  # 修改: 健康检查接口
```

#### 关键代码变更

**1. core/task.repository.ts (新增)**
```typescript
import Database from 'better-sqlite3';

export class TaskRepository {
  private db = new Database('tasks.db');
  
  constructor() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        taskId TEXT PRIMARY KEY,
        status TEXT,
        resultDocToken TEXT,
        createdAt TEXT
      )
    `);
  }
  
  get(taskId: string) {
    return this.db.prepare(`SELECT * FROM tasks WHERE taskId = ?`).get(taskId);
  }
  
  save(taskId: string, status: string, resultDocToken?: string) {
    this.db.prepare(`
      INSERT OR REPLACE INTO tasks (taskId, status, resultDocToken, createdAt)
      VALUES (?, ?, ?, ?)
    `).run(taskId, status, resultDocToken, new Date().toISOString());
  }
}
```

**2. core/router.ts (修改 - 幂等)**
```typescript
async dispatch(req: TaskRequest): Promise<void> {
  // 幂等检查
  const existing = this.taskRepo.get(req.taskId);
  if (existing && existing.status === 'completed') {
    console.log('[idempotent] returning cached result', req.taskId);
    this.emitter.emitEvent({
      kind: 'result',
      taskId: req.taskId,
      payload: { status: 'completed', resultDocToken: existing.resultDocToken },
    });
    return;
  }
  
  const enriched = await this.docEnricher.enrich(req);
  const runner = this.runners[enriched.target];
  await runner.run(enriched);
  
  // 保存结果
  this.taskRepo.save(req.taskId, 'completed', resultDocToken);
}
```

**3. docstore/lark.docstore.ts (修改 - 重试)**
```typescript
async safeWriteMarkdown(opts): Promise<{ docToken: string; url: string }> {
  for (let i = 0; i < 3; i++) {
    try {
      return await this.writeMarkdown(opts);
    } catch (e) {
      console.warn('[docstore retry]', i);
      await new Promise(r => setTimeout(r, 1000 * Math.pow(2, i)));
    }
  }
  throw new Error('DocStore failed after retries');
}
```

**4. runners/base.ts (修改 - fallback)**
```typescript
try {
  const doc = await this.docStore.safeWriteMarkdown(...);
} catch (e) {
  console.error('[fallback] using inline body');
  this.emitter.emitEvent({
    kind: 'result',
    taskId: req.taskId,
    payload: {
      status: result.status,
      markdown: result.markdown,
      fallbackInline: true,
    }
  });
}
```

**5. scripts/archive.ts (新增)**
```typescript
// 每月1号运行
// 读取 tasks.db 中 30 天前任务
// 调用 drive.move API 归档到 /AAMP-Archive/YYYY/MM/
```

**6. 健康检查接口 (新增)**
```typescript
// index.ts
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    tasks: taskRepo.getStats(),
  });
});
```

#### Cron 配置
```bash
# 每月1号凌晨3点归档
0 3 1 * * node scripts/archive.js
```

#### 验收标准
- [ ] 同一个 taskId 重发不重复执行
- [ ] 飞书 API 断网时系统不崩溃
- [ ] 重启后不丢未处理任务
- [ ] 归档脚本可运行
- [ ] 进程健康接口正常
- [ ] 7×24 小时运行 48 小时无异常

---

## 六、实施计划

### 6.1 时间线

```
Week 1: 阶段一 + 阶段三
  Day 1-2: core/ 抽象 (types, router, emitter)
  Day 3-4: runners/ 重构
  Day 5:   transports/ + outbound/
  Weekend: 测试 + 修复

Week 2: 阶段二
  Day 1-2: AAMP Inbound (IMAP)
  Day 3-4: AAMP Outbound (SMTP)
  Day 5:   集成测试
  Weekend: 文档 + 优化

Week 3: 阶段四
  Day 1-2: LarkDocStore
  Day 3-4: DocEnricher + Runner 改造
  Day 5:   端到端测试
  Weekend: 性能优化

Week 4: 阶段五
  Day 1-2: SQLite + 幂等
  Day 3-4: Fallback + 归档
  Day 5:   健康检查 + 监控
  Weekend: 生产演练
```

### 6.2 回滚策略

每个阶段完成后打 tag：
```bash
git tag -a v1.0-phase1 -m "阶段一完成"
git tag -a v1.0-phase2 -m "阶段二完成"
# ...
```

回滚命令：
```bash
git checkout v1.0-phase1
npm install
npm run start
```

### 6.3 测试策略

| 阶段 | 单元测试 | 集成测试 | E2E测试 |
|------|----------|----------|---------|
| 一 | Router, Emitter | LarkTransport | 飞书消息触发 |
| 二 | AAMP Parser | IMAP+SMTP | 邮件触发 |
| 三 | CDP Singleton | - | 并发邮件测试 |
| 四 | DocStore | DocEnricher | 云盘读写 |
| 五 | TaskRepo | Fallback | 故障注入 |

---

## 七、评审结论

### 7.1 方案可行性

| 维度 | 评估 | 说明 |
|------|------|------|
| 技术可行性 | ✅ 高 | 现有代码基础良好，依赖齐备 |
| 业务连续性 | ✅ 高 | 分阶段实施，每阶段可独立回滚 |
| 资源需求 | ⚠️ 中等 | 需要 4 周开发时间 |
| 风险可控 | ⚠️ 中等 | 阶段四云盘依赖是主要风险 |

### 7.2 关键建议

1. **优先实施阶段一和阶段三**
   - 这两阶段风险低、收益大
   - 可为后续阶段奠定基础

2. **阶段四采用渐进式**
   - 先支持简单 Markdown 格式
   - 复杂格式后续迭代

3. **Heartbeat 只读需要重点验证**
   - 当前 recovery-executor.ts 有 DOM 写操作
   - 需要明确 Heartbeat 和 Recovery 的边界

4. **建议增加阶段零：Heartbeat 审计**
   - 在阶段一之前，先审计所有 CDP 调用
   - 确保阶段三能顺利通过

### 7.3 决策建议

**建议批准实施**，但需满足以下条件：

1. 阶段零：完成 Heartbeat 只读审计
2. 阶段一/三：优先实施，验证架构稳定性
3. 阶段四：准备 Fallback 机制后再启动
4. 全程保持飞书 IM 入口可用

---

## 附录

### A. 术语表

| 术语 | 说明 |
|------|------|
| AAMP | Agent-to-Agent Messaging Protocol |
| CDP | Chrome DevTools Protocol |
| SSOT | Single Source of Truth (唯一内容真源) |
| chatMutex | 全局聊天操作互斥锁 |
| Docx | 飞书文档格式 |

### B. 参考文档

1. `TabAI会话_1780036181776.md` - 统一方案最终版
2. `TabAI会话_1780036220878.md` - 阶段一详细设计
3. `TabAI会话_1780036245544.md` - 阶段二详细设计
4. `TabAI会话_1780036541372.md` - 阶段三详细设计
5. `TabAI会话_1780042120404.md` - 阶段五详细设计
6. `TabAI会话_1780042162881.md` - 阶段四详细设计

### C. 变更记录

| 版本 | 日期 | 变更 |
|------|------|------|
| v1.0 | 2026-05-29 | 初始版本 |
