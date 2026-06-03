# 架构示意图 vs 实际代码差异分析报告

> 文档版本: v1.0
> 分析对象: `docs/Tabbit/重大重构/TabAI会话_1780069041955.md` 中的 Mermaid 拓扑图
> 对比基准: `mvp-runner/src/` 实际源码（截至 2026-05-30）

---

## 一、总体结论

**匹配度: 约 85%**

架构图准确描述了系统的五方拓扑关系和核心数据流，但在以下方面存在差异：
1. **Dispatcher 域**：图中未体现 `HTTP/api/inject` 入口
2. **Transport 域**：meshmail.ai 不是唯一网关，IMAP 是默认后端
3. **Runtime 域**：缺少 `LarkImTransport` 和 `HeartbeatDetector`
4. **Browser 域**：CDP 心跳是双向的，不只是"只读"
5. **Content 域**：`LarkImOutbound` 未在图中体现
6. **数据流**：DocEnricher 的读取时机和 FolderResolver 的分层策略与图有差异

---

## 二、逐域对比

### 2.1 Dispatcher 域（任务派发方）

#### 架构图描述
```
CLI["aamp-cli"] --> SCRIPT["send-task.ts"] --> CRON["SOLO Automation / cron"]
都通过 SMTP 投递到 meshmail.ai
```

#### 实际代码
| 项目 | 架构图 | 实际代码 | 差异等级 |
|------|--------|----------|----------|
| aamp-cli | ✅ 存在 | ❌ **不存在**。实际使用 `send-task.ts` 脚本或 HTTP 注入 | 🔴 高 |
| send-task.ts | ✅ 存在 | ✅ 存在，支持 SMTP 和 Meshmail JMAP 两种后端 | 🟢 无 |
| SOLO Automation / cron | ✅ 存在 | ⚠️ 存在 Wiki 调度器 (`setupWikiScheduler`)，但不是任务派发 cron | 🟡 中 |
| **HTTP/api/inject** | ❌ 未体现 | ✅ 存在 (`make inject PROMPT="..."`) | 🔴 高 |

**关键差异**：
- 架构图假设所有派发都走 SMTP → meshmail.ai，但实际上 `send-task.ts` 可以直接通过 JMAP 发送给 meshmail，也可以通过 SMTP 发送给任意邮件服务器
- **HTTP 注入入口** (`localhost:3001/api/inject`) 是架构图完全遗漏的第三条派发路径

---

### 2.2 Transport 域（协议路由层）

#### 架构图描述
```
MESH["meshmail.ai"] 是唯一的 AAMP 兼容邮件网关
```

#### 实际代码
| 项目 | 架构图 | 实际代码 | 差异等级 |
|------|--------|----------|----------|
| meshmail.ai | ✅ 作为唯一网关 | ⚠️ 是可选后端之一，**默认后端是 IMAP** | 🟡 中 |
| IMAP 服务器 | ❌ 未体现 | ✅ 默认后端 (`AAMP_BACKEND=imap`) | 🔴 高 |
| SMTP 服务器 | ❌ 未体现 | ✅ Outbound 默认使用 SMTP (`AampOutbound`) | 🟡 中 |
| JMAP API | ✅ 提到 | ✅ meshmail 使用 JMAP | 🟢 无 |

**关键差异**：
- 架构图把 meshmail.ai 画成唯一网关，但实际代码中 `AAMP_BACKEND` 默认是 `imap`，meshmail 是可选配置
- 工厂模式 (`aamp.factory.ts`) 根据环境变量动态选择后端：
  ```typescript
  const backend = process.env.AAMP_BACKEND ?? 'imap'; // 默认 IMAP
  ```

---

### 2.3 Runtime 域（mvp-runner 调度内核）

#### 架构图描述
```
IN["AAMP Inbound"] --> ROUTER["Router + chatMutex + DocEnricher"] --> RUN["Runners"] --> OUT["AAMP Outbound"]
```

#### 实际代码
| 组件 | 架构图 | 实际代码 | 差异等级 |
|------|--------|----------|----------|
| AAMP Inbound | ✅ 存在 | ✅ 存在，但工厂模式创建，可能为 null | 🟢 无 |
| Router | ✅ 存在 | ✅ `TaskRouter` 存在 | 🟢 无 |
| chatMutex | ✅ 在 Router 旁 | ⚠️ **实际在 Runner 层** (`withChatMutex` 在 `base.ts` 的 `run()` 中) | 🟡 中 |
| DocEnricher | ✅ 在 Router 旁 | ⚠️ **实际在 dispatch 流程中调用**，不是独立组件 | 🟡 中 |
| Runners | ✅ 存在 | ✅ 存在 | 🟢 无 |
| AAMP Outbound | ✅ 存在 | ✅ 存在 | 🟢 无 |
| **LarkImTransport** | ❌ 未体现 | ✅ 存在，处理飞书 IM 消息 | 🔴 高 |
| **HeartbeatDetector** | ❌ 未体现 | ✅ 存在，独立的心跳检测服务 | 🔴 高 |
| **TaskStore** | ❌ 未体现 | ✅ 存在，SQLite 持久化 | 🔴 高 |
| **HealthHttpServer** | ❌ 未体现 | ✅ 存在，8080 端口健康检查 | 🟡 中 |

**关键差异**：

1. **chatMutex 位置**：
   - 图：画在 Router 旁边，暗示 Router 持有锁
   - 代码：实际在 `Runner.run()` 中通过 `withChatMutex('run-${this.id}', ...)` 获取，锁的范围是 Runner 执行周期

2. **LarkImTransport 缺失**：
   - 图：完全未画飞书 IM 的 Inbound 路径
   - 代码：`LarkImTransport` 是独立的 Transport，接收飞书消息并转换为 TaskRequest

3. **HeartbeatDetector 缺失**：
   - 图：CDP 旁边只写了 "(Heartbeat 只读)"
   - 代码：`HeartbeatDetector` 是独立服务，有自己的轮询逻辑和恢复策略，不只是"只读"

---

### 2.4 Browser 域（CDP 执行层）

#### 架构图描述
```
CDP["CDPClient (singleton)"] --> TRAE["Trae IDE"]
标注: "(仅 Runners 可调用)" / "(Heartbeat 只读)"
```

#### 实际代码
| 项目 | 架构图 | 实际代码 | 差异等级 |
|------|--------|----------|----------|
| CDPClient 单例 | ✅ 正确 | ✅ `getInstance()` 单例模式 | 🟢 无 |
| localhost:9222 | ✅ 正确 | ✅ 默认端口 | 🟢 无 |
| "仅 Runners 可调用" | ⚠️ 暗示 | ⚠️ 实际任何模块都可 `getInstance()`，只是设计约定 | 🟡 中 |
| "Heartbeat 只读" | ⚠️ 不准确 | 🔴 **错误**。CDP 心跳执行 `Runtime.evaluate('1')`，是写操作 | 🔴 高 |
| 自动重连 | ❌ 未体现 | ✅ 指数退避重连，最多 5 次 | 🟡 中 |
| 断线监听 | ❌ 未体现 | ✅ `client.on('disconnect', ...)` | 🟡 中 |

**关键差异**：
- "Heartbeat 只读" 是**错误描述**。CDP 心跳每 10s 执行 `Runtime.evaluate({ expression: '1' })`，这是对 Trae 的**写操作**（执行 JS），不是只读
- 架构图未体现 CDP 的自动重连机制

---

### 2.5 Content 域（飞书生态）

#### 架构图描述
```
DOC["飞书云盘 Docx"] (prompt.md / result.md)
IM["飞书 IM / 审批卡片"] (help_needed · 人工协作)
```

#### 实际代码
| 项目 | 架构图 | 实际代码 | 差异等级 |
|------|--------|----------|----------|
| 飞书云盘 Docx | ✅ 存在 | ✅ `LarkDocStore` 读写 docx | 🟢 无 |
| prompt.md / result.md | ✅ 概念正确 | ⚠️ 实际是 `readMarkdown(token)` / `writeMarkdown({title, content})` | 🟡 中 |
| 飞书 IM | ✅ 存在 | ✅ `LarkBot` / `LarkClient` 存在 | 🟢 无 |
| 审批卡片 | ❌ 未体现 | ❌ 代码中无审批卡片逻辑 | 🟢 无（图中过度设计）|
| **LarkImOutbound** | ❌ 未体现 | ✅ 存在，但 TODO 未实现 | 🔴 高 |
| **FolderResolver** | ❌ 未体现 | ✅ 存在，但阶段四简化直接返回 root token | 🟡 中 |

**关键差异**：

1. **LarkImOutbound 缺失**：
   - 图：只画了 IM 作为可选入口 (`help_needed`)
   - 代码：`LarkImOutbound` 是独立组件，订阅 `result` / `ack` 事件，但 TODO 未实现发送逻辑

2. **FolderResolver 分层策略**：
   - 图：暗示有文件夹分层结构
   - 代码：阶段四简化实现，直接返回 `rootFolderToken`
     ```typescript
     // folder.resolver.ts
     resolve(taskId: string, target: string): string {
       return this.rootFolderToken; // 阶段四简化
     }
     ```

---

## 三、数据流差异

### 3.1 架构图描述的数据流

```
① SMTP 投递 → A · IMAP/JMAP fetch → C1 读 prompt → B 执行 → C2 写 result → D 回执
```

### 3.2 实际代码的数据流

```
入口层: AAMP邮件 / 飞书IM / HTTP注入
    ↓
Transport: AampImapTransport / AampMeshmailTransport / LarkImTransport
    ↓
Router.dispatch:
    1. 幂等性检查 (TaskStore.isDuplicate)
    2. 保存任务 (TaskStore.saveTask)
    3. DocEnricher.enrich (可选: 从飞书读 prompt.md)
    4. 路由到 Runner
    ↓
Runner.run (withChatMutex):
    1. 标记 running (TaskStore.markRunning)
    2. 发射 ack 事件 (LifecycleEmitter)
    3. _execute (CDP 操作 Trae)
    4. 回写结果:
       a. 尝试 LarkDocStore.safeWriteMarkdown (成功 → docToken + url)
       b. 失败 → LocalFallbackStore.save (本地文件)
    5. 标记 completed/failed (TaskStore)
    6. 发射 result 事件 (LifecycleEmitter)
    ↓
Outbound:
    - AampOutbound / AampMeshmailOutbound: 监听 ack/result → 发送邮件
    - LarkImOutbound: 监听 ack/result → TODO 发送飞书消息
```

### 3.3 关键差异点

| 差异 | 架构图 | 实际代码 |
|------|--------|----------|
| **DocEnricher 读取时机** | 画在 Router 之前，暗示进入 Router 前就读取 | 实际在 `Router.dispatch()` 中，保存任务**之后**才调用 `docEnricher.enrich()` |
| **TaskStore 持久化** | 未体现 | 在 dispatch 时 saveTask，run 时 markRunning/markCompleted |
| **LocalFallbackStore** | 未体现 | DocStore 失败时的降级路径 |
| **ack 事件** | 未体现 | Runner.run 开始时发射 ack，触发 Outbound 发送 Ack 邮件 |
| **result 事件** | 未体现 | Runner.run 结束时发射 result，触发 Outbound 发送 Result 邮件 |
| **飞书 IM 作为入口** | 未画 Inbound 路径 | `LarkImTransport.handleMessage()` 将飞书消息转为 TaskRequest |

---

## 四、组件缺失清单

### 架构图未画但实际存在的组件

| 组件 | 文件 | 功能 | 重要性 |
|------|------|------|--------|
| `LarkImTransport` | `src/transports/lark-im.transport.ts` | 飞书 IM 消息入口 | 🔴 高 |
| `HeartbeatDetector` | `src/heartbeat/detector.ts` | 三层心跳检测 + 恢复 | 🔴 高 |
| `TaskStore` | `src/persist/task-store.ts` | SQLite 任务持久化 | 🔴 高 |
| `LocalFallbackStore` | `src/persist/local-fallback.ts` | 本地文件降级 | 🟡 中 |
| `HealthHttpServer` | `src/health/http-server.ts` | 健康检查 HTTP 接口 | 🟡 中 |
| `HealthChecker` | `src/health/check.ts` | 健康状态检查逻辑 | 🟡 中 |
| `WikiScheduler` | `src/skills/wiki-scheduler.ts` | Wiki 定时任务 | 🟢 低 |
| `LarkImOutbound` | `src/outbound/lark-im.outbound.ts` | 飞书 IM 结果输出 | 🟡 中 |

### 架构图画了但实际不存在的组件

| 组件 | 架构图位置 | 实际情况 |
|------|------------|----------|
| `aamp-cli` | Dispatcher 域 | ❌ 不存在，实际使用 `send-task.ts` 脚本 |
| 审批卡片 | Content 域 IM | ❌ 代码中无此逻辑 |

---

## 五、建议修正

### 5.1 架构图修正建议

1. **Dispatcher 域**：
   - 删除 `aamp-cli`，改为 `send-task.ts (SMTP/JMAP)`
   - 增加 `HTTP/api/inject (调试入口)`

2. **Transport 域**：
   - meshmail.ai 改为 **"AAMP Gateway (IMAP default / meshmail optional)"**
   - 或画两个并行网关：IMAP Server 和 meshmail.ai

3. **Runtime 域**：
   - 增加 `LarkImTransport` 作为第二个 Inbound
   - 增加 `TaskStore (SQLite)` 在 Router 下方
   - 将 `chatMutex` 移到 Runner 层
   - 增加 `HeartbeatDetector`

4. **Browser 域**：
   - 删除 "(Heartbeat 只读)" 标注
   - 增加 "(auto-reconnect ×5)" 标注

5. **Content 域**：
   - 增加 `LarkImOutbound` 作为结果输出路径
   - 删除 "审批卡片"

### 5.2 数据流修正建议

在图中增加以下标注：
- `A'`：飞书 IM WebSocket 消息 → LarkImTransport
- `C1'`：DocEnricher 读取时机（在 Router.dispatch 中，saveTask 之后）
- `C2'`：LocalFallbackStore 降级路径（虚线）
- `E`：LifecycleEvent (ack/result) → Outbound

---

## 六、附录：核心文件索引

| 组件 | 文件路径 |
|------|----------|
| 启动入口 | [src/index.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/index.ts) |
| 任务路由 | [src/core/router.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/core/router.ts) |
| 文档增强 | [src/core/doc.enricher.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/core/doc.enricher.ts) |
| 事件总线 | [src/core/emitter.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/core/emitter.ts) |
| AAMP 工厂 | [src/transports/aamp.factory.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/transports/aamp.factory.ts) |
| IMAP 传输 | [src/transports/aamp-imap.transport.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/transports/aamp-imap.transport.ts) |
| Meshmail 传输 | [src/transports/aamp-meshmail.transport.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/transports/aamp-meshmail.transport.ts) |
| 飞书 IM 传输 | [src/transports/lark-im.transport.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/transports/lark-im.transport.ts) |
| AAMP SMTP 出站 | [src/outbound/aamp.outbound.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/outbound/aamp.outbound.ts) |
| AAMP Meshmail 出站 | [src/outbound/aamp-meshmail.outbound.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/outbound/aamp-meshmail.outbound.ts) |
| 飞书 IM 出站 | [src/outbound/lark-im.outbound.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/outbound/lark-im.outbound.ts) |
| CDP 客户端 | [src/cdp/client.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/cdp/client.ts) |
| 任务互斥锁 | [src/mutex.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/mutex.ts) |
| Runner 基类 | [src/runners/base.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/runners/base.ts) |
| 飞书文档存储 | [src/docstore/lark.docstore.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/docstore/lark.docstore.ts) |
| 文件夹解析 | [src/docstore/folder.resolver.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/docstore/folder.resolver.ts) |
| 任务存储 | [src/persist/task-store.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/persist/task-store.ts) |
| 本地回退 | [src/persist/local-fallback.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/persist/local-fallback.ts) |
| 心跳检测 | [src/heartbeat/detector.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/heartbeat/detector.ts) |
| 飞书客户端 | [src/lark/client.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/lark/client.ts) |
