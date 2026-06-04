// src/index.ts - MVP Runner 启动入口（阶段四重构后）
// 文档驱动的 Agent 执行引擎，支持 AAMP + Lark IM 双入口
// prompt.md / result.md 成为唯一内容真源

import { LifecycleEmitter } from './core/emitter.js';
import { TaskRouter } from './core/router.js';
import { DocEnricher } from './core/doc.enricher.js';
import { PMCLIRunner } from './runners/pmcli.runner.js';
import { DEVCLIRunner } from './runners/devcli.runner.js';
import { QuantRunner } from './runners/quant.runner.js';
import { LarkImOutbound } from './outbound/lark-im.outbound.js';
import { LarkImTransport } from './transports/lark-im.transport.js';
import { createAampTransport, createAampOutbound } from './transports/aamp.factory.js';
import { CDPClient } from './cdp/client.js';
import { LarkClient } from './lark/client.js';
import { HeartbeatDetector } from './heartbeat/detector.js';
import { LarkDocStore } from './docstore/lark.docstore.js';
import { FolderResolver } from './docstore/folder.resolver.js';
import { TaskStore } from './persist/task-store.js';
import { HealthChecker } from './health/check.js';
import { HealthHttpServer } from './health/http-server.js';
import { BootLogger } from './utils/boot-logger.js';
import { setupWikiScheduler } from './skills/wiki-scheduler.js';
import { mkdirSync } from 'node:fs';
import createDebug from 'debug';

const debug = createDebug('mvp:main');

async function main() {
  const bootLogger = new BootLogger();
  bootLogger.start();

  try {
    // ========== 1. 初始化核心组件 ==========
    const emitter = new LifecycleEmitter();
    const router = new TaskRouter();

    // 阶段五：初始化 SQLite 任务持久化
    mkdirSync('./data', { recursive: true });
    const taskStore = new TaskStore('./data/tasks.db');
    await taskStore.init();
    router.setTaskStore(taskStore);
    bootLogger.mark('TaskStore initialized');

    // ========== 2. 初始化 DocStore（阶段四：内容真源） ==========
    const larkAppId = process.env.LARK_APP_ID || '';
    const larkAppSecret = process.env.LARK_APP_SECRET || '';
    const docStoreFolderToken = process.env.DOCSTORE_FOLDER_TOKEN || '';

    let docStore: LarkDocStore | undefined;
    let folderResolver: FolderResolver | undefined;
    let docEnricher: DocEnricher | undefined;

    if (larkAppId && larkAppSecret) {
      docStore = new LarkDocStore(larkAppId, larkAppSecret);
      folderResolver = new FolderResolver(docStoreFolderToken);
      docEnricher = new DocEnricher(docStore);
      router.setDocEnricher(docEnricher);
      console.log('[docstore] LarkDocStore initialized');
    } else {
      console.warn('[docstore] Missing LARK_APP_ID or LARK_APP_SECRET, DocStore disabled');
    }

    // ========== 3. 注册 Runner ==========
    const runners: Array<{ key: string; runner: any }> = [];
    if (docStore && folderResolver) {
      runners.push({ key: 'PMCLI', runner: new PMCLIRunner('PMCLI', emitter, docStore, folderResolver) });
      runners.push({ key: 'DEVCLI', runner: new DEVCLIRunner('DEVCLI', emitter, docStore, folderResolver) });
      runners.push({ key: 'QuantBot', runner: new QuantRunner('QuantBot', emitter, docStore, folderResolver) });
    } else {
      // Fallback: 无 DocStore 时使用旧模式
      runners.push({ key: 'PMCLI', runner: new PMCLIRunner('PMCLI', emitter, docStore!, folderResolver!) });
      runners.push({ key: 'DEVCLI', runner: new DEVCLIRunner('DEVCLI', emitter, docStore!, folderResolver!) });
      runners.push({ key: 'QuantBot', runner: new QuantRunner('QuantBot', emitter, docStore!, folderResolver!) });
    }
    for (const { key, runner } of runners) {
      runner.setTaskStore(taskStore);
      router.register(key, runner);
    }

    // ========== 4. 注册 Outbound ==========
    new LarkImOutbound(emitter);

    // AAMP Outbound（根据 AAMP_BACKEND 自动选择 meshmail / smtp）
    const aampOutbound = createAampOutbound(emitter);
    if (aampOutbound) {
      console.log('[aamp] Outbound registered (backend=%s)', process.env.AAMP_BACKEND ?? 'imap');
    }

    // ========== 5. 初始化 CDP 单例 ==========
    const cdp = CDPClient.getInstance();
    await cdp.connect();
    bootLogger.mark('CDP connected');

    // ========== 6. 初始化飞书客户端（兼容旧入口） ==========
    const larkClient = new LarkClient();
    await larkClient.connect();
    bootLogger.mark('Lark connected');

    // ========== 7. 启动新 Transport 层 ==========
    const larkTransport = new LarkImTransport((req) => router.dispatch(req));

    // 绑定飞书消息处理器：将 LarkClient 收到的消息转发给 LarkImTransport
    larkClient.onMessage((inbound) => {
      larkTransport.handleMessage({
        text: inbound.text,
        chatId: inbound.chatId,
        userId: inbound.senderId,
        messageId: inbound.messageId,
      });
    });
    console.log('[lark-im] Message handler bound to LarkClient');

    // ========== 8. 启动 AAMP Inbound（根据 AAMP_BACKEND 自动选择） ==========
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

    // ========== 9. 启动旧入口（功能对等，逐步迁移） ==========
    // TODO: 阶段五完成后移除旧模式
    // const workspaceLoader = new WorkspaceLoader();
    // const larkDocUploader = new LarkDocUploaderLegacy();
    // const multiRunner = new MultiTaskRunner(cfg, cdp, bots, workspaces);
    // larkClient.onMessage(async (message) => {
    //   await multiRunner.handle(message, botKeyword);
    // });

    // ========== 10. 启动心跳检测 ==========
    const heartbeat = new HeartbeatDetector(cdp, {
      pollMs: 5000,
      onStall: (info) => {
        console.warn('[heartbeat] stall detected:', info);
      },
    });
    heartbeat.start();
    bootLogger.mark('Heartbeat started');

    // ========== 11. 启动 Wiki 调度器 ==========
    setupWikiScheduler(larkClient);
    bootLogger.mark('Wiki scheduler started');

    // ========== 12. 启动健康检查 HTTP 接口 ==========
    const healthPort = Number(process.env.HEALTH_PORT || 8080);
    const healthChecker = new HealthChecker(taskStore, cdp);
    const healthServer = new HealthHttpServer(healthChecker, healthPort, (req) => router.dispatch(req));
    healthServer.start();
    bootLogger.mark('Health HTTP server started');

    bootLogger.finish();
    console.log('[mvp-runner] All systems initialized');

    // ========== 13. 优雅关闭 ==========
    process.on('SIGINT', async () => {
      console.log('\n[mvp-runner] Shutting down...');
      heartbeat.stop();
      healthServer.stop();
      larkClient.disconnect();
      await taskStore.close();
      // CDP 单例不主动断开，保持连接
      process.exit(0);
    });

  } catch (err) {
    bootLogger.finish();
    console.error('[mvp-runner] Fatal error:', err);
    process.exit(1);
  }
}

main();
