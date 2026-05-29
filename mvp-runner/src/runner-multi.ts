import debug from 'debug';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import type { CDPClient } from './cdp/client.js';

import { switchTask } from './actions/switch-task.js';
import { fillPrompt } from './actions/fill-prompt.js';
import { submit } from './actions/submit.js';
import { waitResponse } from './actions/wait-response.js';
import { scanTasks, findTaskSlot, type TaskInfo } from './actions/scan-tasks.js';
import { withChatMutex } from './mutex.js';
import { parseCommand } from './lark/parser.js';
import type { LarkBot, LarkInbound } from './lark/client.js';
import type { AppConfig } from './config.js';
import type { WorkspaceConfig } from './workspace/loader.js';
import { findWorkspaceByMention } from './workspace/loader.js';
import { WorkspaceLogger, loggerManager } from './utils/workspace-logger.js';
import { injectWikiContext } from './skills/wiki-inject.js';
import { HeartbeatDetector } from './heartbeat/index.js';
import type { HeartbeatMode } from './heartbeat/index.js';
import { formatResponseToMarkdown, extractSummary } from './markdown-formatter.js';
import { LarkDocUploader } from './lark-doc-uploader.js';
import lark from '@larksuiteoapi/node-sdk';

const log = debug('mvp:runner-multi');

export class MultiTaskRunner {
  private runsDir: string;
  private loggers = new Map<string, WorkspaceLogger>();
  private heartbeatDetector?: HeartbeatDetector;
  private docUploader?: LarkDocUploader;

  constructor(
    private cfg: AppConfig,
    private cdp: CDPClient,
    private bots: LarkBot[],
    private workspaces: WorkspaceConfig[],
  ) {
    this.runsDir = path.resolve('./runs');
    mkdirSync(this.runsDir, { recursive: true });

    // 为每个工作空间初始化logger
    this.initWorkspaceLoggers();

    // 初始化心跳检测器
    this.initHeartbeatDetector();

    // 初始化飞书文档上传器（如果配置允许）
    this.initDocUploader();
  }

  /** 初始化所有工作空间的logger */
  private initWorkspaceLoggers(): void {
    for (const ws of this.workspaces) {
      const logger = loggerManager.getLogger(ws.dir, 'lark');
      this.loggers.set(ws.name, logger);

      // 为对应的bot设置logger
      const bot = this.bots.find(b => b.keyword === ws.mentionKeyword);
      if (bot) {
        bot.setLogger(logger);
      }
    }
  }

  /** 获取工作空间的logger */
  private getLogger(workspaceName: string): WorkspaceLogger | undefined {
    return this.loggers.get(workspaceName);
  }

  /** 初始化心跳检测器 */
  private initHeartbeatDetector(): void {
    try {
      this.heartbeatDetector = new HeartbeatDetector(
        this.cdp,
        {
          layer1Interval: 5000,
          layer2Interval: 15000,
          layer3Interval: 30000,
        },
        (from: HeartbeatMode, to: HeartbeatMode) => {
          this.onHeartbeatModeChange(from, to);
        }
      );

      // 启动心跳检测
      this.heartbeatDetector.start().catch((err) => {
        log('Failed to start heartbeat detector: %s', (err as Error).message);
      });

      log('Heartbeat detector initialized');
    } catch (err) {
      log('Failed to initialize heartbeat detector: %s', (err as Error).message);
    }
  }

  /** 初始化飞书文档上传器 */
  private initDocUploader(): void {
    const replyMode = (this.cfg as any).lark?.reply_mode || 'post';
    const rootFolderToken = (this.cfg as any).lark?.root_folder_token;
    const uploadEnabled = (this.cfg as any).lark?.upload_enabled ?? false;

    // hybrid/card 模式且配置了 root_folder_token 才初始化
    if ((replyMode === 'card' || replyMode === 'hybrid') && rootFolderToken && uploadEnabled) {
      try {
        // 使用第一个 bot 的 client 创建 uploader
        const firstBot = this.bots[0];
        if (firstBot) {
          // 注意：这里需要访问 bot 内部的 client，实际实现可能需要调整
          // 为简化，我们创建一个新的 client
          const client = new lark.Client({
            appId: this.cfg.lark.appId,
            appSecret: this.cfg.lark.appSecret,
            appType: lark.AppType.SelfBuild,
          });
          this.docUploader = new LarkDocUploader(
            client,
            rootFolderToken,
            { concurrency: (this.cfg as any).lark?.upload_concurrency || 3 }
          );
          log('DocUploader initialized (reply_mode=%s)', replyMode);
        }
      } catch (err) {
        log('Failed to init DocUploader: %s', (err as Error).message);
      }
    } else {
      log('DocUploader skipped (reply_mode=%s, upload_enabled=%s)', replyMode, uploadEnabled);
    }
  }

  /** 心跳状态变化回调 */
  private onHeartbeatModeChange(from: HeartbeatMode, to: HeartbeatMode, context?: { interruptedTasks?: string[] }): void {
    log('Heartbeat mode changed: %s -> %s', from, to);

    // 向所有群聊报告状态变化
    const statusEmoji: Record<HeartbeatMode, string> = {
      normal: '✅',
      idle: '💤',
      background: '⏳',
      frozen: '❄️',
      crashed: '💥',
    };

    const statusText: Record<HeartbeatMode, string> = {
      normal: '系统正常',
      idle: '系统空闲',
      background: '任务后台运行中',
      frozen: '系统冻结，正在恢复...',
      crashed: '系统崩溃，需要人工介入',
    };

    const emoji = statusEmoji[to] || '⚠️';
    const text = statusText[to] || `未知状态: ${to}`;

    // 构建通知消息
    let message = `${emoji} [心跳检测] ${text} (从 ${from} 切换到 ${to})`;
    
    // 如果有中断的任务，添加到消息中
    if (context?.interruptedTasks && context.interruptedTasks.length > 0) {
      message += `\n⚠️ 检测到中断任务: ${context.interruptedTasks.join(', ')}`;
    }

    // 仅异常状态才通知群聊
    if (to === 'frozen' || to === 'crashed') {
      // 如果有特定任务中断，只通知对应的 bot；否则通知第一个 bot
      const targetBots = new Set<LarkBot>();
      
      if (context?.interruptedTasks && context.interruptedTasks.length > 0) {
        // 为每个中断的任务找到对应的 bot
        for (const taskName of context.interruptedTasks) {
          const matchedBot = this.bots.find(b => 
            b.keyword.toUpperCase() === taskName.toUpperCase()
          );
          if (matchedBot) {
            targetBots.add(matchedBot);
          }
        }
      }
      
      // 如果没有匹配到特定 bot，使用第一个 bot 作为默认通知
      if (targetBots.size === 0 && this.bots.length > 0) {
        targetBots.add(this.bots[0]);
      }
      
      // 发送通知（避免重复）
      for (const bot of targetBots) {
        bot.sendText(message).catch((err) => {
          log('Failed to send heartbeat alert: %s', (err as Error).message);
        });
      }
    }
  }

  /** 获取心跳检测器统计 */
  getHeartbeatStats() {
    return this.heartbeatDetector?.getStats();
  }

  /** 通用消息处理器 */
  handle = async (msg: LarkInbound, botKeyword: string): Promise<void> => {
    const runId = new Date().toISOString().replace(/[:.]/g, '-');
    const startedAt = Date.now();

    // 1. 白名单
    const allowed = this.cfg.pmbot.allowed_users;
    if (allowed.length > 0 && !allowed.includes(msg.senderId)) {
      log('reject sender=%s (not in allowlist)', msg.senderId);
      await this.replyByKeyword(botKeyword, msg.messageId, `⛔ 权限不足`);
      return;
    }

    // 2. 解析指令
    const parsed = parseCommand(msg.text, this.cfg.pmbot.default_slot, botKeyword);
    if (!parsed || !parsed.prompt) {
      await this.replyByKeyword(botKeyword, msg.messageId,
        `⚠️ 指令为空。用法：\n` +
        `  @PMCLI <prompt> - 使用PMCLI执行任务\n` +
        `  @DEVCLI <prompt> - 使用DEVCLI执行任务`);
      return;
    }

    // 3. 扫描当前任务列表
    let targetSlot = parsed.slot;
    let targetTaskName: string | null = null;
    let matchedWorkspace: WorkspaceConfig | null = null;

    try {
      const tasks = await scanTasks(this.cdp);
      log('Scanned %d tasks: %s', tasks.length, tasks.map(t => t.name).join(', '));

      // 3.1 根据mention查找对应的工作空间
      const mentionedWs = findWorkspaceByMention(this.workspaces, msg.text);
      
      if (mentionedWs) {
        // 3.2 在工作空间中查找mention的任务名对应的slot
        const matchedSlot = findTaskSlot(tasks, mentionedWs.name);
        if (matchedSlot >= 0) {
          targetSlot = matchedSlot;
          targetTaskName = mentionedWs.name;
          matchedWorkspace = mentionedWs;
          log('Matched mention "%s" to task "%s" at slot #%d', mentionedWs.mentionKeyword, targetTaskName, targetSlot);
        } else {
          // mention了但任务列表中没有，尝试使用当前选中的任务
          const selectedTask = tasks.find(t => t.isSelected);
          if (selectedTask) {
            targetTaskName = selectedTask.name;
            targetSlot = selectedTask.index;
            matchedWorkspace = this.workspaces.find(w => w.name === targetTaskName) || mentionedWs;
            log('Task "%s" not in list, using selected task "%s" at slot #%d', mentionedWs.name, targetTaskName, targetSlot);
          } else {
            // 既没有找到任务，也没有选中的任务，使用默认
            matchedWorkspace = mentionedWs;
            log('No matching task found for "%s", using default slot #%d', mentionedWs.name, targetSlot);
          }
        }
      } else {
        // 3.3 没有mention任何工作空间，使用当前选中的任务
        const selectedTask = tasks.find(t => t.isSelected);
        if (selectedTask) {
          targetTaskName = selectedTask.name;
          targetSlot = selectedTask.index;
          matchedWorkspace = this.workspaces.find(w => w.name === targetTaskName) || null;
          log('No mention found, using selected task "%s" at slot #%d', targetTaskName, targetSlot);
        } else {
          // 使用第一个工作空间作为默认
          matchedWorkspace = this.workspaces[0];
          targetTaskName = matchedWorkspace.name;
          log('No task selected, using default workspace "%s"', matchedWorkspace.name);
        }
      }
    } catch (err) {
      log('Failed to scan tasks: %s', (err as Error).message);
      // 扫描失败时使用默认
      matchedWorkspace = this.workspaces[0];
      targetTaskName = matchedWorkspace?.name || null;
    }

    // 4. 立即 ACK
    const taskDisplay = targetTaskName || `slot #${targetSlot}`;
    const wsDisplay = matchedWorkspace ? `[${matchedWorkspace.name}] ` : '';

    // 获取logger
    const logger = matchedWorkspace ? this.getLogger(matchedWorkspace.name) : undefined;
    logger?.logTaskLifecycle(runId, 'start', {
      senderId: msg.senderId,
      taskName: targetTaskName,
      slot: targetSlot,
      prompt: parsed.prompt.slice(0, 100),
    });

    if (this.cfg.pmbot.ack_on_receive) {
      // 使用工作空间对应的bot发送，并@mention原始发送者
      const ackText = `✅ ${wsDisplay}已收到 (${taskDisplay})，排队中…`;
      if (matchedWorkspace) {
        await this.sendByWorkspaceWithMention(matchedWorkspace.name, ackText, [msg.senderId]);
      } else {
        await this.replyByKeyword(botKeyword, msg.messageId, ackText);
      }
      logger?.logTaskLifecycle(runId, 'ack', { taskDisplay });
    }

    // 5. 加锁执行
    try {
      await withChatMutex(`run-${runId}`, async () => {
        log('[%s] task=%s slot=%d prompt="%s"', runId, targetTaskName || 'unknown', targetSlot, parsed.prompt.slice(0, 40));
        logger?.logTaskLifecycle(runId, 'switch', { taskName: targetTaskName, slot: targetSlot });

        // 切换到目标slot
        if (matchedWorkspace) {
          await this.sendByWorkspaceWithMention(matchedWorkspace.name, `🔀 切换到 ${taskDisplay}…`, [msg.senderId]);
        } else {
          await this.sendByKeyword(botKeyword, `🔀 切换到 ${taskDisplay}…`);
        }
        await switchTask(this.cdp, targetSlot);

        // 注入Wiki Context（如果工作空间有wiki配置）
        let enrichedPrompt = parsed.prompt;
        if (matchedWorkspace) {
          try {
            enrichedPrompt = await injectWikiContext(matchedWorkspace.dir, parsed.prompt);
            logger?.logTaskLifecycle(runId, 'wiki-inject', {
              originalLength: parsed.prompt.length,
              enrichedLength: enrichedPrompt.length,
            });
          } catch (injectErr) {
            // 注入失败不阻断主流程，使用原始prompt
            log('[%s] wiki-inject failed: %s, using raw prompt', runId, (injectErr as Error).message);
            logger?.logTaskLifecycle(runId, 'wiki-inject-failed', {
              error: (injectErr as Error).message,
            });
          }
        }

        // 填充提示词
        await fillPrompt(this.cdp, enrichedPrompt);
        logger?.logTaskLifecycle(runId, 'fill', { promptLength: enrichedPrompt.length });

        // 提交
        await submit(this.cdp);
        if (matchedWorkspace) {
          await this.sendByWorkspaceWithMention(matchedWorkspace.name, `📤 已提交，等待 AI 响应…`, [msg.senderId]);
        } else {
          await this.sendByKeyword(botKeyword, `📤 已提交，等待 AI 响应…`);
        }
        logger?.logTaskLifecycle(runId, 'submit', {});

        // 等待响应
        const response = await waitResponse(this.cdp, {
          timeoutMs: this.cfg.pmbot.response_timeout_ms,
          taskName: targetTaskName || undefined,
          logger,  // 传入logger记录心跳
        });
        logger?.logTaskLifecycle(runId, 'wait', { responseLength: response.length });

        const duration = Date.now() - startedAt;

        // 保存到对应工作空间
        if (matchedWorkspace) {
          this.persistToWorkspace(runId, matchedWorkspace.name, parsed, response, duration, msg.senderId, targetSlot);
          logger?.logTaskLifecycle(runId, 'complete', {
            duration,
            responseLength: response.length,
            savedToWorkspace: matchedWorkspace.name,
          });
        }

        // 同时保存到runs目录（新结构：runs/{workspace}/{runId}/response.md）
        const workspaceName = matchedWorkspace?.name || 'default';
        const runDir = path.join(this.runsDir, workspaceName, runId);
        mkdirSync(runDir, { recursive: true });
        const relativePath = `runs/${workspaceName}/${runId}/response.md`;
        const localPath = path.join(runDir, 'response.md');

        // 生成标准 Markdown
        const markdownContent = formatResponseToMarkdown({
          runId,
          taskSlot: targetSlot,
          taskName: targetTaskName || undefined,
          senderId: msg.senderId,
          promptText: parsed.prompt,
          responseText: response,
          durationMs: duration,
          startedAt: new Date(startedAt).toISOString(),
          finishedAt: new Date().toISOString(),
        });

        // 写入本地文件
        writeFileSync(localPath, markdownContent, 'utf-8');
        writeFileSync(
          path.join(runDir, 'meta.json'),
          JSON.stringify({ runId, taskSlot: targetSlot, durationMs: duration, status: 'success' }, null, 2)
        );
        writeFileSync(
          path.join(runDir, 'prompt.md'),
          `# Prompt\n\n${parsed.prompt}\n`
        );
        log('[%s] persisted to %s', runId, localPath);

        // 同时保留旧的 persist 方式（兼容）
        this.persist(runId, parsed, response, duration, msg.senderId, targetTaskName, targetSlot);

        // 发送结果到群聊（主动发送，不是回复，和真人发飞书一致）
        const replyMode = (this.cfg as any).lark?.reply_mode || 'post';
        log('[%s] reply_mode=%s, sending result to group...', runId, replyMode);

        // 构建结果摘要
        const summary = extractSummary(response, 200);
        const durationSec = Math.round(duration / 1000);

        if ((replyMode === 'card' || replyMode === 'hybrid') && this.docUploader) {
          // 卡片模式：上传飞书 + 发送卡片到群聊
          try {
            const uploadResult = await this.docUploader.uploadMarkdown(localPath, relativePath);
            log('[%s] uploaded to lark: %s', runId, uploadResult.fileUrl);

            // 主动发送卡片消息到群聊（不是回复）
            if (matchedWorkspace) {
              const cardText = `✅ ${taskDisplay} 完成 (${durationSec}s)\n\n摘要：${summary}\n\n查看完整报告：${uploadResult.fileUrl}`;
              await this.sendByWorkspaceWithMention(matchedWorkspace.name, cardText, [msg.senderId]);
              log('[%s] card sent to group via workspace', runId);
            }
          } catch (uploadErr) {
            log('[%s] upload/card failed: %s', runId, (uploadErr as Error).message);
            if (replyMode === 'card') {
              throw uploadErr;
            }
            // hybrid 模式降级到主动发送文本
            await this.sendResultToGroup(matchedWorkspace, botKeyword, msg.senderId, taskDisplay, response, duration, runId, localPath);
          }
        } else {
          // post 模式：主动发送结果到群聊
          await this.sendResultToGroup(matchedWorkspace, botKeyword, msg.senderId, taskDisplay, response, duration, runId, localPath);
        }

        log('[%s] done in %dms', runId, duration);
      });
    } catch (err) {
      const errMsg = (err as Error).message;
      log('[%s] failed: %s', runId, errMsg);
      logger?.logTaskLifecycle(runId, 'error', {
        error: errMsg,
        stack: (err as Error).stack,
        duration: Date.now() - startedAt,
      });
      // 使用工作空间对应的bot发送错误通知，并@mention原始发送者
      if (matchedWorkspace) {
        await this.sendByWorkspaceWithMention(matchedWorkspace.name, `❌ 执行失败：${errMsg}`, [msg.senderId]);
      } else {
        await this.replyByKeyword(botKeyword, msg.messageId, `❌ 执行失败：${errMsg}`);
      }
      this.persist(runId, parsed, `<ERROR: ${errMsg}>`, Date.now() - startedAt, msg.senderId, targetTaskName, targetSlot);
    }
  };

  /** 根据keyword查找对应的bot并发送回复 */
  private async replyByKeyword(keyword: string, messageId: string, text: string, body?: string): Promise<void> {
    const bot = this.bots.find(b => b.keyword === keyword);
    if (!bot) {
      log('Bot not found for keyword: %s', keyword);
      return;
    }
    
    if (body) {
      await bot.replyPost(messageId, text, body);
    } else {
      await bot.reply(messageId, text);
    }
  }

  /** 发送 post 模式回复（兼容旧模式） */
  private async sendPostReply(
    botKeyword: string,
    messageId: string,
    taskDisplay: string,
    response: string,
    duration: number,
    runId: string,
    localPath: string
  ): Promise<void> {
    const maxChars = this.cfg.pmbot.response_max_chars;
    const body = response.length > maxChars
      ? response.slice(0, maxChars) + `\n\n… (truncated, full ${response.length} chars saved to ${localPath})`
      : response;

    try {
      await this.replyByKeyword(botKeyword, messageId,
        `🤖 ${taskDisplay} 响应 (${Math.round(duration / 1000)}s)`,
        body
      );
    } catch (replyErr) {
      log('[%s] replyPost failed: %s', runId, (replyErr as Error).message);
      try {
        await this.replyByKeyword(botKeyword, messageId, `🤖 ${taskDisplay} 响应:\n${body.slice(0, 1000)}`);
      } catch (fallbackErr) {
        log('[%s] fallback reply also failed: %s', runId, (fallbackErr as Error).message);
      }
    }
  }

  /** 主动发送结果到群聊（和真人发飞书一致） */
  private async sendResultToGroup(
    matchedWorkspace: WorkspaceConfig | null,
    botKeyword: string,
    senderId: string,
    taskDisplay: string,
    response: string,
    duration: number,
    runId: string,
    localPath: string
  ): Promise<void> {
    const maxChars = this.cfg.pmbot.response_max_chars;
    const durationSec = Math.round(duration / 1000);
    
    // 构建结果消息
    const summary = extractSummary(response, 200);
    let resultText = `✅ ${taskDisplay} 完成 (${durationSec}s)\n\n**摘要**\n${summary}`;
    
    // 如果响应不长，直接附加内容
    if (response.length <= maxChars) {
      resultText += `\n\n**详细内容**\n${response}`;
    } else {
      resultText += `\n\n（内容已截断，完整内容保存在 ${localPath}）`;
    }

    // 使用工作空间对应的bot主动发送到群聊，并@mention原始发送者
    if (matchedWorkspace) {
      await this.sendByWorkspaceWithMention(matchedWorkspace.name, resultText, [senderId]);
      log('[%s] result sent to group via workspace with mention', runId);
    } else {
      // 降级：使用keyword查找bot发送
      const bot = this.bots.find(b => b.keyword === botKeyword);
      if (bot) {
        await bot.sendTextWithMention(resultText, [senderId]);
        log('[%s] result sent to group via bot keyword', runId);
      }
    }
  }

  /** 根据keyword查找对应的bot并发送文本 */
  private async sendByKeyword(keyword: string, text: string): Promise<void> {
    const bot = this.bots.find(b => b.keyword === keyword);
    if (!bot) {
      log('Bot not found for keyword: %s', keyword);
      return;
    }
    await bot.sendText(text);
  }

  /**
   * 根据工作空间名称查找对应的bot并发送带mention的文本
   * @param workspaceName 工作空间名称（如 'Wikibot'）
   * @param text 消息文本
   * @param atUserIds 要@的用户open_id列表
   */
  private async sendByWorkspaceWithMention(workspaceName: string, text: string, atUserIds: string[]): Promise<void> {
    // 查找工作空间配置
    const workspace = this.workspaces.find(w => w.name === workspaceName);
    if (!workspace) {
      log('Workspace not found: %s', workspaceName);
      return;
    }
    
    // 查找对应的bot（通过mentionKeyword匹配）
    const bot = this.bots.find(b => b.keyword === workspace.mentionKeyword);
    if (!bot) {
      log('Bot not found for workspace: %s (keyword=%s)', workspaceName, workspace.mentionKeyword);
      return;
    }
    
    await bot.sendTextWithMention(text, atUserIds);
  }

  /**
   * 根据工作空间名称发送纯文本消息
   * @param workspaceName 工作空间名称（如 'Wikibot'）
   * @param text 消息文本
   */
  private async sendByWorkspace(workspaceName: string, text: string): Promise<void> {
    const workspace = this.workspaces.find(w => w.name === workspaceName);
    if (!workspace) {
      log('Workspace not found: %s', workspaceName);
      return;
    }
    
    const bot = this.bots.find(b => b.keyword === workspace.mentionKeyword);
    if (!bot) {
      log('Bot not found for workspace: %s (keyword=%s)', workspaceName, workspace.mentionKeyword);
      return;
    }
    
    await bot.sendText(text);
  }

  /** 保存到工作空间 */
  private persistToWorkspace(
    runId: string,
    taskName: string,
    parsed: { slot: number; prompt: string; raw: string },
    response: string,
    durationMs: number,
    senderId: string,
    actualSlot: number,
  ): void {
    const workspacesBaseDir = path.resolve(this.cfg.pmbot.workspaces_base_dir);
    const workspaceDir = path.join(workspacesBaseDir, taskName);
    
    // 从runId提取日期 (2026-04-28T08-09-58-004Z -> 20260428)
    const dateMatch = runId.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const dateStr = dateMatch ? `${dateMatch[1]}${dateMatch[2]}${dateMatch[3]}` : 'unknown';
    
    // 按日期分组存储: workspaces/DEVCLI/runs/20260428/
    const runsDir = path.join(workspaceDir, 'runs', dateStr);

    try {
      mkdirSync(runsDir, { recursive: true });

      const file = path.join(runsDir, `${runId}.md`);
      const md = [
        `# Run ${runId}`,
        ``,
        `- **Task**: ${taskName}`,
        `- **Slot**: ${actualSlot}`,
        `- **Sender**: ${senderId}`,
        `- **Duration**: ${durationMs} ms`,
        `- **Workspace**: ${workspaceDir}`,
        ``,
        `## Prompt`,
        ``,
        `> ${parsed.prompt.replace(/\n/g, '\n> ')}`,
        ``,
        `## Response`,
        ``,
        response,
      ].join('\n');

      writeFileSync(file, md, 'utf-8');
      log('persisted to workspace: %s', file);
    } catch (err) {
      log('Failed to persist to workspace: %s', (err as Error).message);
    }
  }

  /** 保存运行记录 */
  private persist(
    runId: string,
    parsed: { slot: number; prompt: string; raw: string },
    response: string,
    durationMs: number,
    senderId: string,
    taskName: string | null,
    actualSlot: number,
  ): void {
    const file = path.join(this.runsDir, `${runId}.md`);
    const md = [
      `# Run ${runId}`,
      ``,
      `- **Task**: ${taskName || 'unknown'}`,
      `- **Slot**: ${actualSlot}`,
      `- **Sender**: ${senderId}`,
      `- **Duration**: ${durationMs} ms`,
      ``,
      `## Prompt`,
      ``,
      `> ${parsed.prompt.replace(/\n/g, '\n> ')}`,
      ``,
      `## Response`,
      ``,
      response,
    ].join('\n');

    try {
      writeFileSync(file, md, 'utf-8');
      log('persisted: %s', file);
    } catch (err) {
      log('Failed to persist: %s', (err as Error).message);
    }
  }
}
