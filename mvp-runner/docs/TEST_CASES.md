# mvp-runner 测试用例文档

> 文档版本: v1.1
> 适用范围: mvp-runner 项目全量测试
> 最后更新: 2026-05-30

---

## 目录

1. [测试策略概述](#一测试策略概述)
2. [单元测试](#二单元测试)
3. [集成测试](#三集成测试)
4. [冒烟测试](#四冒烟测试)
5. [POC 验证测试](#五poc-验证测试)
6. [测试执行命令](#六测试执行命令)
7. [测试覆盖矩阵](#七测试覆盖矩阵)

---

## 一、测试策略概述

### 1.1 测试分层

| 层级 | 类型 | 目标 | 执行频率 |
|------|------|------|----------|
| L1 | 单元测试 | 验证单个模块/函数的正确性 | 每次提交前 |
| L2 | 集成测试 | 验证模块间协作 | 每日构建 |
| L3 | 冒烟测试 | 验证核心链路可用 | 每次部署前 |
| L4 | POC 验证 | 验证外部依赖连通性 | 按需执行 |

### 1.2 系统架构与测试边界

```
┌─────────────────────────────────────────────────────────────┐
│                        外部入口层                             │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────────────┐  │
│  │ AAMP邮件  │  │ 飞书IM   │  │ HTTP/api/inject         │  │
│  │ (IMAP/   │  │ (Webhook)│  │ (调试接口)               │  │
│  │  Meshmail)│  │          │  │                         │  │
│  └────┬─────┘  └────┬─────┘  └───────────┬──────────────┘  │
│       │             │                    │                 │
│       └─────────────┴────────────────────┘                 │
│                     │                                       │
│                     ▼                                       │
│  ┌─────────────────────────────────────────────────────┐   │
│  │              核心调度层 (Core Layer)                  │   │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │   │
│  │  │TaskRouter│  │TaskStore │  │ LifecycleEmitter │  │   │
│  │  │ (路由)    │  │(SQLite)  │  │ (事件总线)        │  │   │
│  │  └────┬─────┘  └──────────┘  └──────────────────┘  │   │
│  └───────┼─────────────────────────────────────────────┘   │
│          │                                                  │
│          ▼                                                  │
│  ┌─────────────────────────────────────────────────────┐   │
│  │              Runner 执行层                            │   │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │   │
│  │  │PMCLIRunner│  │DEVCLIRunner│  │  QuantRunner    │  │   │
│  │  │(slot=0)  │  │(slot=1)   │  │  (slot=2)       │  │   │
│  │  └────┬─────┘  └────┬─────┘  └──────────────────┘  │   │
│  └───────┼─────────────┼───────────────────────────────┘   │
│          │             │                                   │
│          ▼             ▼                                   │
│  ┌─────────────────────────────────────────────────────┐   │
│  │              CDP 操作层 (Trae IDE)                    │   │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │   │
│  │  │switchTask│  │fillPrompt│  │ submit/waitResp  │  │   │
│  │  │(切换slot) │  │(填充输入) │  │ (提交/等待响应)   │  │   │
│  │  └──────────┘  └──────────┘  └──────────────────┘  │   │
│  └─────────────────────────────────────────────────────┘   │
│                            │                                │
│                            ▼                                │
│  ┌─────────────────────────────────────────────────────┐   │
│  │               outbound 输出层                         │   │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────────────┐  │   │
│  │  │AampOutbound│  │LarkImOutbound│  │ 飞书文档同步    │  │   │
│  │  │(SMTP回执) │  │(IM消息)    │  │ (DocStore)      │  │   │
│  │  └──────────┘  └──────────┘  └──────────────────┘  │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### 1.3 测试工具

- **测试框架**: Node.js 原生 `node:test` + `node:assert`
- **运行器**: `tsx` (TypeScript 执行)
- **触发方式**: `npx make <target>` 或 `npm run <script>`

---

## 二、单元测试

### 2.1 TaskRouter 路由调度测试

**文件**: [src/core/router.test.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/core/router.test.ts)

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-RTR-01 | 正常调度新任务 | 已注册 PMCLI runner | dispatch 新 taskId | 任务被成功调度 | P0 |
| TC-RTR-02 | 幂等性-重复任务忽略 | 同一 taskId 已调度 | 再次 dispatch 相同 taskId | 任务被忽略，不重复执行 | P0 |
| TC-RTR-03 | 不同任务独立调度 | 已有 task-001 | dispatch task-002 | task-002 正常调度 | P0 |
| TC-RTR-04 | 未注册 target 抛错 | 未注册 UnknownBot | dispatch 到 UnknownBot | 抛出错误，提示 No runner registered | P0 |

**执行命令**:
```bash
npx tsx src/core/router.test.ts
```

---

### 2.2 TaskStore 持久化测试

**文件**: [src/persist/task-store.test.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/persist/task-store.test.ts)

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-TS-01 | 保存任务 | 空数据库 | saveTask 新任务 | 任务被保存，状态为 pending | P0 |
| TC-TS-02 | 幂等性检查-重复 | task-001 已存在 | isDuplicate('task-001') | 返回 true | P0 |
| TC-TS-03 | 幂等性检查-新任务 | task-001 已存在 | isDuplicate('task-999') | 返回 false | P0 |
| TC-TS-04 | 获取任务详情 | task-001 已保存 | getTask('task-001') | 返回完整任务对象 | P0 |
| TC-TS-05 | 标记运行中 | task-001 状态为 pending | markRunning('task-001') | 状态变为 running | P0 |
| TC-TS-06 | 标记完成 | task-001 状态为 running | markCompleted + docToken + docUrl | 状态变为 completed，记录结果文档 | P0 |
| TC-TS-07 | 标记失败 | task-002 状态为 running | markFailed('task-002', 'CDP timeout') | 状态变为 failed，记录错误信息 | P0 |
| TC-TS-08 | 查询待处理任务 | 无 pending 任务 | getPendingTasks() | 返回空数组 | P1 |
| TC-TS-09 | 查询运行中任务 | 无 running 任务 | getRunningTasks() | 返回空数组 | P1 |
| TC-TS-10 | 查询最近任务 | 已保存 2 个任务 | getRecentTasks(10) | 返回 2 条记录 | P1 |
| TC-TS-11 | 标记恢复 | task-002 状态为 failed | markRecovered('task-002') | 状态变为 recovered | P1 |

**执行命令**:
```bash
npx tsx src/persist/task-store.test.ts
```

---

### 2.3 LocalFallbackStore 本地回退测试

**文件**: [src/persist/local-fallback.test.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/persist/local-fallback.test.ts)

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-LFB-01 | 保存结果 | 空目录 | save result 类型数据 | 返回包含 taskId 的路径，URL 为 file 协议 | P0 |
| TC-LFB-02 | 读取结果 | 已保存 task-001 result | read('task-001', 'PMCLI', 'result') | 返回正确内容 | P0 |
| TC-LFB-03 | readResult 便捷方法 | 已保存 task-001 result | readResult('task-001', 'PMCLI') | 返回完整结果对象 | P0 |
| TC-LFB-04 | 读取不存在文件 | 空目录 | read('task-999', 'PMCLI', 'result') | 返回 undefined | P0 |
| TC-LFB-05 | 保存 prompt | 空目录 | save prompt 类型数据 | 可正确读取 prompt 内容 | P0 |

**执行命令**:
```bash
npx tsx src/persist/local-fallback.test.ts
```

---

### 2.4 MarkdownFormatter 格式化测试

**文件**: [src/markdown-formatter.test.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/markdown-formatter.test.ts)

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-MDF-01 | 基本格式化 | 完整 meta 对象 | formatResponseToMarkdown | 包含标题、任务名、prompt、响应、耗时、JSON 块 | P0 |
| TC-MDF-02 | 无任务名默认值 | meta 不含 taskName | formatResponseToMarkdown | 包含"未命名" | P0 |
| TC-MDF-03 | 代码块占位 | 含 ```typescript 代码块 | extractSummary | 替换为 [代码块]，不含 ``` | P0 |
| TC-MDF-04 | 表格保留 | 含 Markdown 表格 | extractSummary(100) | 保留表格原文 | P0 |
| TC-MDF-05 | 超长截断 | 300 字符文本 | extractSummary(50) | 长度 <= 53，以 ... 结尾 | P0 |
| TC-MDF-06 | 空响应 | 空字符串 | extractSummary | 返回"（无内容）" | P0 |
| TC-MDF-07 | 空白响应 | 仅空格 | extractSummary | 返回"（无内容）" | P0 |
| TC-MDF-08 | 图片占位 | 含 ![alt](url) | extractSummary | 替换为 [图片]，不含 ![ | P0 |
| TC-MDF-09 | 链接文本保留 | 含 [文本](url) | extractSummary | 保留"文本"，去除 URL | P0 |
| TC-MDF-10 | 多行压缩 | 含多个空行 | extractSummary | 压缩为单空格 | P0 |

**执行命令**:
```bash
npx tsx src/markdown-formatter.test.ts
```

---

### 2.5 AAMP 消息收发测试

**文件**: [src/transports/aamp-imap.transport.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/transports/aamp-imap.transport.ts) / [src/transports/aamp-meshmail.transport.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/transports/aamp-meshmail.transport.ts) / [src/outbound/aamp.outbound.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/outbound/aamp.outbound.ts)

#### 2.5.1 AAMP Inbound - IMAP 传输

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-AAMP-I-01 | IMAP 连接建立 | 配置正确的 IMAP 服务器 | start() | 成功连接并打开 INBOX | P0 |
| TC-AAMP-I-02 | 接收 task.dispatch 邮件 | 收件箱有未读 dispatch 邮件 | 轮询收件箱 | 解析出 TaskRequest 并回调 onTask | P0 |
| TC-AAMP-I-03 | 忽略非 dispatch 邮件 | 收件箱有普通邮件 | 轮询收件箱 | 标记已读后忽略，不产生任务 | P0 |
| TC-AAMP-I-04 | 邮件头解析 | 邮件含 X-AAMP-* 头 | extractHeaders | 正确提取所有自定义头字段 | P0 |
| TC-AAMP-I-05 | 路由目标解析 | 收件人含 pmcli/devcli/quant | routeTarget | 正确映射到 PMCLI/DEVCLI/QuantBot | P0 |
| TC-AAMP-I-06 | 默认路由 | 收件人不含关键字 | routeTarget | 默认返回 PMCLI | P1 |
| TC-AAMP-I-07 | 标记已读 | 处理完邮件后 | markSeen | 邮件被标记为 \\Seen | P0 |
| TC-AAMP-I-08 | 生成 taskId | 邮件无 X-AAMP-TaskId | handleMessage | 自动生成 uuid 作为 taskId | P1 |

#### 2.5.2 AAMP Inbound - Meshmail 传输

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-AAMP-M-01 | Meshmail 轮询启动 | 配置正确的 meshmail API | start() | 按间隔定时调用 fetchTasks | P0 |
| TC-AAMP-M-02 | 获取待处理任务 | API 返回 pending 任务列表 | fetchTasks | 返回 MeshmailTask 数组 | P0 |
| TC-AAMP-M-03 | 任务转换为 Request | 获取到 MeshmailTask | toTaskRequest | 生成正确的 TaskRequest 对象 | P0 |
| TC-AAMP-M-04 | 确认任务已接收 | 处理完任务后 | ackTask | 调用 Task/ack API 标记已处理 | P0 |
| TC-AAMP-M-05 | 轮询停止 | 调用 stop() | 清除定时器 | 不再发起轮询请求 | P1 |
| TC-AAMP-M-06 | 错误处理 | API 返回非 200 | poll | 捕获错误，不影响下次轮询 | P0 |

#### 2.5.3 AAMP Outbound - SMTP 回执

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-AAMP-O-01 | 发送 Ack 回执 | 任务被接收，emitter 触发 ack | sendAck | 发送 Ack 邮件到 aampFrom | P0 |
| TC-AAMP-O-02 | Ack 邮件头 | 发送 Ack | sendMail | 包含 X-AAMP-Intent=task.ack 等头 | P0 |
| TC-AAMP-O-03 | 发送 Result 回执-含文档 | 任务完成，有 docToken | sendResult | 发送 Result 邮件，头含 X-AAMP-ResultDocToken | P0 |
| TC-AAMP-O-04 | 发送 Result 回执-内联 | 任务完成，无 docToken | sendResult | 发送 Result 邮件，正文含 markdown | P0 |
| TC-AAMP-O-05 | 非 AAMP 来源不发送 | 任务来源非 AAMP | onEvent | 不触发任何邮件发送 | P1 |
| TC-AAMP-O-06 | 失败任务回执 | 任务执行失败 | sendResult | 邮件头 X-AAMP-Status=failed | P0 |

**执行命令**:
```bash
# IMAP 传输测试（需配置 IMAP 环境变量）
npx tsx scripts/poc/imap-smtp-check.ts

# Meshmail 传输测试
npx tsx scripts/poc/meshmail-loopback.ts

# Outbound 测试（需配置 SMTP 环境变量）
# 通过集成测试触发
```

---

### 2.6 CDP 操作 Trae 测试

**文件**: [src/cdp/client.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/cdp/client.ts) / [src/actions/*.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/actions/)

#### 2.6.1 CDPClient 连接管理

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-CDP-01 | 单例模式 | 首次 getInstance | 返回实例 | 多次调用返回同一实例 | P0 |
| TC-CDP-02 | 连接 CDP | Trae 已启动 9222 端口 | connect() | 成功连接，启用 Runtime/DOM/Page | P0 |
| TC-CDP-03 | 目标过滤 | 多个 CDP target | 连接 | 自动选择含 Trae/SOLO 的 page | P0 |
| TC-CDP-04 | 无匹配目标 | 无 Trae/SOLO target | connect() | 抛出 ConnectionError | P0 |
| TC-CDP-05 | 重复连接 | 已连接状态 | connect() | 跳过，不重复连接 | P1 |
| TC-CDP-06 | 心跳保活 | 连接成功 | 每 10s | 执行 Runtime.evaluate('1') | P0 |
| TC-CDP-07 | 断线重连 | 心跳失败 | 检测断开 | 指数退避重连，最多 5 次 | P0 |
| TC-CDP-08 | 执行表达式 | 已连接 | evaluate('1+1') | 返回 2 | P0 |
| TC-CDP-09 | 未连接时执行 | 未连接 | evaluate | 抛出 ConnectionError | P0 |

#### 2.6.2 CDP Actions - 任务切换

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-ACT-SW-01 | 扫描任务列表 | Trae 有多个任务 | scanTasks | 返回所有任务索引和名称 | P0 |
| TC-ACT-SW-02 | 按索引切换 | 目标索引存在 | switchTask(cdp, 0) | 点击对应任务项，等待 1.5s | P0 |
| TC-ACT-SW-03 | 按名称切换 | 索引无效但名称匹配 | switchTask | 通过名称找到并切换 | P1 |
| TC-ACT-SW-04 | 已选中不切换 | 目标已是当前选中 | switchTask | 不执行点击，直接返回 | P1 |
| TC-ACT-SW-05 | 无任务抛错 | 任务列表为空 | switchTask | 抛出 TaskSwitchError | P0 |
| TC-ACT-SW-06 | 无效索引抛错 | 索引超出范围且无名称匹配 | switchTask | 抛出 TaskSwitchError | P0 |

#### 2.6.3 CDP Actions - Prompt 填充

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-ACT-FL-01 | 聚焦输入框 | 输入框存在 | fillPrompt | 执行 focus + click | P0 |
| TC-ACT-FL-02 | 清空现有内容 | 输入框有内容 | fillPrompt | 清空 innerHTML 并触发 input 事件 | P0 |
| TC-ACT-FL-03 | 插入文本 | 输入框已聚焦 | Input.insertText | 文本被插入，触发 Lexical 事件 | P0 |
| TC-ACT-FL-04 | 验证填充结果 | 文本插入后 | evaluate | 检查 innerText 长度 > 0 | P0 |
| TC-ACT-FL-05 | 填充失败抛错 | 输入框不存在 | fillPrompt | 抛出 FillPromptError | P0 |

#### 2.6.4 CDP Actions - 提交

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-ACT-SB-01 | 聚焦后发送 Enter | 输入框有内容 | submit | 聚焦 + dispatch Enter keyDown/keyUp | P0 |
| TC-ACT-SB-02 | 触发 Lexical 提交 | Enter 键发送后 | - | Lexical 原生提交行为被触发 | P0 |

#### 2.6.5 CDP Actions - 等待响应

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-ACT-WT-01 | 采集快照 | 任务运行中 | captureSnapshot | 返回5信号快照（btn/task/terminal/delete/overwrite） | P0 |
| TC-ACT-WT-02 | 检测删除弹窗 | 快照连续显示 delete_modal | detectBlocking | 返回 type='delete_modal' | P0 |
| TC-ACT-WT-03 | 恢复删除弹窗 | delete_modal 检测成功 | recoverDeleteModal | 点击 Keep/Delete，返回 success | P0 |
| TC-ACT-WT-04 | 检测覆盖弹窗 | 快照显示 overwrite_modal | detectBlocking | 返回 type='overwrite_modal' | P0 |
| TC-ACT-WT-05 | 检测终端挂起 | 终端按钮存在 >5s | detectBlocking | 返回 type='terminal_hang' | P0 |
| TC-ACT-WT-06 | 恢复终端挂起 | terminal_hang 检测成功 | recoverTerminalHang | 点击 Background/Cancel | P0 |
| TC-ACT-WT-07 | 检测模型停滞 | 30s 无内容变化 | isModelStalled | 返回 true | P0 |
| TC-ACT-WT-08 | 恢复模型停滞 | 停滞检测成功 | recoverModelStalled | 执行恢复操作 | P0 |
| TC-ACT-WT-09 | 检测任务完成 | 停止按钮消失 | isTaskCompleted | 返回 true，退出循环 | P0 |
| TC-ACT-WT-10 | 获取 AI 响应 | 任务完成后 | getLastAIResponse | 返回最后一个非 user chat-turn 的文本 | P0 |
| TC-ACT-WT-11 | 任务作用域隔离 | 多个任务同时运行 | getLastAIResponse | 只获取当前选中任务的 chat-turn | P0 |
| TC-ACT-WT-12 | 超时处理 | 任务超过 5 分钟未完成 | waitResponse | 抛出 ResponseTimeoutError | P0 |
| TC-ACT-WT-13 | 信号状态持久化 | 检测到阻塞信号 | updateSignalState | 状态写入文件，下次加载可恢复 | P1 |

**执行命令**:
```bash
# 需 Trae IDE 启动并开启 --remote-debugging-port=9222
npx make cdp-check
npx make dev
```

---

### 2.7 飞书文档同步测试

**文件**: [src/docstore/lark.docstore.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/docstore/lark.docstore.ts) / [src/runners/base.ts](file:///d:/TraeProject/agentTeams/mvp-runner/src/runners/base.ts)

#### 2.7.1 LarkDocStore 文档操作

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-DOC-01 | 创建文档 | 正确的 folderToken | writeMarkdown | 创建 docx 文档，返回 docToken 和 url | P0 |
| TC-DOC-02 | 写入内容 | 文档已创建 | documentBlockChildren.create | 内容写入文档第一个块 | P0 |
| TC-DOC-03 | 读取文档 | 文档已存在 | readMarkdown | 返回文档原始内容 | P0 |
| TC-DOC-04 | 读取失败 | 文档不存在或无权 | readMarkdown | 抛出错误，含 docToken 和错误信息 | P0 |
| TC-DOC-05 | 授权读取 | 正确的 openId | grantRead | 授予 view 权限 | P1 |
| TC-DOC-06 | 重试写入 | 首次写入失败 | safeWriteMarkdown | 最多重试 3 次，指数退避 | P0 |
| TC-DOC-07 | 重试耗尽 | 连续 3 次写入失败 | safeWriteMarkdown | 抛出错误 | P0 |

#### 2.7.2 Runner 文档回写流程

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-RUN-D-01 | 成功回写飞书 | DocStore 正常 | runner.run 完成 | 结果写入飞书文档，标记 completed | P0 |
| TC-RUN-D-02 | 回写失败降级 | DocStore 写入失败 | runner.run 完成 | 降级到 LocalFallbackStore，保存本地文件 | P0 |
| TC-RUN-D-03 | AAMP 来源授权 | 任务来源为 AAMP | 文档创建后 | 自动调用 grantRead 授权 dispatcher | P1 |
| TC-RUN-D-04 | 事件触发 | 任务完成 | emitter.emitEvent('result') | payload 包含 resultDocToken 和 resultDocUrl | P0 |
| TC-RUN-D-05 | 失败事件 | 任务执行抛错 | emitter.emitEvent('result') | payload 包含 status=failed 和 error | P0 |

**执行命令**:
```bash
# 需配置 LARK_APP_ID / LARK_APP_SECRET / DOCSTORE_FOLDER_TOKEN
npx tsx scripts/verify-lark-bots.ts
```

---

## 三、集成测试

### 3.1 完整流程测试

**文件**: [scripts/test-full-pipeline.ts](file:///d:/TraeProject/agentTeams/mvp-runner/scripts/test-full-pipeline.ts)

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-PL-01 | 发送-接收-解析全流程 | 服务正常运行 | 发送消息 → 等待响应 → 解析结果 | 各步骤无报错，输出完整 | P0 |

**执行命令**:
```bash
npx tsx scripts/test-full-pipeline.ts "测试消息"
```

### 3.2 AAMP 端到端链路

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-PL-02 | AAMP 邮件触发完整链路 | AAMP Inbound 运行中 | 发送 task.dispatch 邮件 | 任务被路由 → Runner 执行 → CDP 操作 → 结果回写 → AAMP Ack/Result 发送 | P0 |
| TC-PL-03 | 飞书 IM 触发完整链路 | LarkTransport 运行中 | 发送任务消息 | 任务被路由 → Runner 执行 → CDP 操作 → 结果回写 → 飞书消息通知 | P0 |

---

## 四、冒烟测试

### 4.1 端到端冒烟测试

**文件**: [scripts/smoke/e2e.ts](file:///d:/TraeProject/agentTeams/mvp-runner/scripts/smoke/e2e.ts)

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-SMK-01 | 核心链路可用性 | 环境就绪 | 启动服务 → 发送任务 → 验证回执 | 服务启动成功，任务完成，回执正确 | P0 |
| TC-SMK-02 | CDP 连接可用 | Trae 已启动 | npx make cdp-check | CDP 端口可连接，目标可发现 | P0 |
| TC-SMK-03 | 飞书连接可用 | 配置正确 | LarkClient.connect | 飞书 API 认证通过 | P0 |
| TC-SMK-04 | 健康检查接口 | 服务运行中 | GET /health | 返回 JSON 状态，含各组件健康信息 | P0 |

**执行命令**:
```bash
npx make smoke
# 或
npm run smoke
```

**当前状态**: ⚠️ 占位脚本，待实现完整逻辑

---

## 五、POC 验证测试

### 5.1 Meshmail 自环路测试

**文件**: [scripts/poc/meshmail-loopback.ts](file:///d:/TraeProject/agentTeams/mvp-runner/scripts/poc/meshmail-loopback.ts)

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-POC-01 | meshmail 发件收件闭环 | meshmail 配置正确 | 发送邮件给自己 | 成功发送并成功接收 | P1 |

**执行命令**:
```bash
npx make poc-meshmail
# 或
npm run poc:meshmail
```

**当前状态**: ⚠️ 占位脚本，待实现完整逻辑

---

### 5.2 IMAP/SMTP 连接测试

**文件**: [scripts/poc/imap-smtp-check.ts](file:///d:/TraeProject/agentTeams/mvp-runner/scripts/poc/imap-smtp-check.ts)

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-POC-02 | 飞书邮箱连接 | IMAP/SMTP 配置正确 | 连接服务器 | 连接成功，认证通过 | P1 |

**执行命令**:
```bash
npx make poc-imap
# 或
npm run poc:imap
```

**当前状态**: ⚠️ 占位脚本，待实现完整逻辑

---

### 5.3 双邮箱 Ping-Pong 测试

**文件**: [scripts/poc/aamp-pingpong.ts](file:///d:/TraeProject/agentTeams/mvp-runner/scripts/poc/aamp-pingpong.ts)

| ID | 用例名称 | Given | When | Then | 优先级 |
|----|---------|-------|------|------|--------|
| TC-POC-03 | 双邮箱完整链路 | 两个邮箱配置正确 | dispatch → ack → result | 完整链路各阶段消息正常流转 | P1 |

**执行命令**:
```bash
npx make poc-pingpong
# 或
npm run poc:pingpong
```

**当前状态**: ⚠️ 占位脚本，待实现完整逻辑

---

## 六、测试执行命令

### 6.1 Makefile 方式（推荐）

```bash
# 查看所有测试命令
npx make help

# 环境检查
npx make env-check
npx make cdp-check

# 执行全部单元测试
npx make test

# 监听模式
npx make test-watch

# 冒烟测试
npx make smoke

# TypeScript 类型检查
npx make typecheck

# POC 验证
npx make poc-meshmail
npx make poc-imap
npx make poc-pingpong
```

### 6.2 npm scripts 方式

```bash
# 单元测试文件直接运行
npx tsx src/core/router.test.ts
npx tsx src/persist/task-store.test.ts
npx tsx src/persist/local-fallback.test.ts
npx tsx src/markdown-formatter.test.ts

# 集成测试
npx tsx scripts/test-full-pipeline.ts "测试消息"

# POC 测试
npm run poc:meshmail
npm run poc:imap
npm run poc:pingpong

# 冒烟测试
npm run smoke
```

---

## 七、测试覆盖矩阵

| 模块 | 单元测试 | 集成测试 | 冒烟测试 | POC | 覆盖率 |
|------|---------|---------|---------|-----|--------|
| TaskRouter | ✅ TC-RTR-01~04 | - | - | - | 4/4 |
| TaskStore | ✅ TC-TS-01~11 | - | - | - | 11/11 |
| LocalFallbackStore | ✅ TC-LFB-01~05 | - | - | - | 5/5 |
| MarkdownFormatter | ✅ TC-MDF-01~10 | - | - | - | 10/10 |
| **AAMP Inbound (IMAP)** | ⚠️ TC-AAMP-I-01~08 | - | - | ⚠️ TC-POC-02 | 0/9 |
| **AAMP Inbound (Meshmail)** | ⚠️ TC-AAMP-M-01~06 | - | - | ⚠️ TC-POC-01 | 0/7 |
| **AAMP Outbound (SMTP)** | ⚠️ TC-AAMP-O-01~06 | - | - | - | 0/6 |
| **CDPClient** | ⚠️ TC-CDP-01~09 | - | ⚠️ TC-SMK-02 | - | 0/10 |
| **CDP Actions (switch)** | ⚠️ TC-ACT-SW-01~06 | - | - | - | 0/6 |
| **CDP Actions (fill)** | ⚠️ TC-ACT-FL-01~05 | - | - | - | 0/5 |
| **CDP Actions (submit)** | ⚠️ TC-ACT-SB-01~02 | - | - | - | 0/2 |
| **CDP Actions (wait)** | ⚠️ TC-ACT-WT-01~13 | - | - | - | 0/13 |
| **LarkDocStore** | ⚠️ TC-DOC-01~07 | - | - | - | 0/7 |
| **Runner 文档回写** | ⚠️ TC-RUN-D-01~05 | - | - | - | 0/5 |
| Full Pipeline | - | ✅ TC-PL-01 | - | - | 1/1 |
| **AAMP E2E 链路** | - | ⚠️ TC-PL-02 | - | - | 0/1 |
| **飞书 E2E 链路** | - | ⚠️ TC-PL-03 | - | - | 0/1 |
| E2E Smoke | - | - | ⚠️ TC-SMK-01~04 | - | 0/4 |
| Meshmail POC | - | - | - | ⚠️ TC-POC-01 | 0/1 |
| IMAP/SMTP POC | - | - | - | ⚠️ TC-POC-02 | 0/1 |
| PingPong POC | - | - | - | ⚠️ TC-POC-03 | 0/1 |

**图例**:
- ✅ 已实现（有对应测试文件可执行）
- ⚠️ 已定义用例，待实现测试代码
- ❌ 未定义用例

**统计**:
- 已实现: 31 条
- 已定义待实现: 72 条
- 总计: 103 条

---

## 附录

### A. 测试数据规范

- **测试数据库**: `./data/test-tasks.db`（自动清理）
- **测试回退目录**: `./data/test-fallback`（自动清理）
- **测试任务 ID 格式**: `task-{3位数字}`，如 `task-001`

### B. 环境要求

- Node.js >= 18
- `.env` 文件已配置
- SQLite 可写权限
- **CDP 测试**: Trae IDE 启动并加 `--remote-debugging-port=9222`
- **AAMP 测试**: 配置 IMAP/SMTP 或 meshmail 环境变量
- **飞书测试**: 配置 `LARK_APP_ID` / `LARK_APP_SECRET` / `DOCSTORE_FOLDER_TOKEN`

### C. 新增测试规范

1. 每个测试文件需包含 `main()` 入口函数
2. 使用 `console.assert()` 或 `node:assert` 进行断言
3. 测试通过后输出 `🎉 All XXX tests passed!`
4. 测试失败时输出 `❌ Test failed:` 并 `process.exit(1)`
5. 测试数据需自动清理，不污染生产环境
6. **外部依赖测试**（CDP/飞书/AAMP）需检查环境变量，缺失时跳过并输出 `[SKIP]`
