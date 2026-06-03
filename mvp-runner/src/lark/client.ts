import lark from '@larksuiteoapi/node-sdk';
import debug from 'debug';
import type { WorkspaceLogger } from '../utils/workspace-logger.js';

const log = debug('mvp:lark');

export interface LarkInbound {
  chatId: string;
  messageId: string;
  senderId: string;
  text: string;
  rawContent: string;
  mentionedKeywords: string[];
}

export type LarkHandler = (msg: LarkInbound, keyword: string) => Promise<void> | void;

export class LarkBot {
  private client: lark.Client;
  private wsClient: lark.WSClient;
  private chatId: string;
  private mentionKeyword: string;
  private logger?: WorkspaceLogger;

  /** 关键字访问器 */
  get keyword(): string {
    return this.mentionKeyword;
  }

  constructor(opts: {
    appId: string;
    appSecret: string;
    chatId: string;
    mentionKeyword: string;
    workspacePath?: string;
    logger?: WorkspaceLogger;
  }) {
    this.chatId = opts.chatId;
    this.mentionKeyword = opts.mentionKeyword;
    this.logger = opts.logger;

    this.client = new lark.Client({
      appId: opts.appId,
      appSecret: opts.appSecret,
      disableTokenCache: false,
    });
    this.wsClient = new lark.WSClient({
      appId: opts.appId,
      appSecret: opts.appSecret,
    });
  }

  /** 设置logger（用于动态绑定工作空间） */
  setLogger(logger: WorkspaceLogger) {
    this.logger = logger;
  }

  /** 启动飞书 WS 长连接，收到 @PMCLI 的群消息时触发 handler。 */
  async start(handler: LarkHandler): Promise<void> {
    log('Starting LarkBot with chat_id=%s', this.chatId);
    this.logger?.info('Starting LarkBot', { chatId: this.chatId, keyword: this.mentionKeyword });

    const dispatcher = new lark.EventDispatcher({}).register({
      'im.message.receive_v1': async (data: any) => {
        try {
          log('Received message event: %o', data);
          const msg = data.message;

          // 只处理目标群
          if (msg.chat_id !== this.chatId) {
            log('skip: chat_id mismatch (%s)', msg.chat_id);
            this.logger?.debug('Skip message: chat_id mismatch', { chatId: msg.chat_id });
            return { code: 0 };
          }

          // 只处理群聊 text 消息（暂不支持富文本/图片/文件）
          if (msg.chat_type !== 'group' || msg.message_type !== 'text') {
            log('skip: not a group text (type=%s)', msg.message_type);
            this.logger?.debug('Skip message: not group text', { messageType: msg.message_type });
            return { code: 0 };
          }

          const content = safeJsonParse<{ text?: string }>(msg.content, {});
          const rawText = content.text ?? '';

          log('checking message: text="%s", mentions=%o', rawText.slice(0, 50), msg.mentions);

          // 检查是否 @ 了 PMCLI
          const mentions: Array<{ key: string; name: string; id: any }> = msg.mentions ?? [];
          const hitByMention = mentions.some(
            m => (m.name ?? '').toUpperCase() === this.mentionKeyword.toUpperCase(),
          );

          // 放宽文本匹配条件：支持 @PMCLI 或 PMCLI（不分大小写）
          const keywordPattern = new RegExp(`@?${escapeRegExp(this.mentionKeyword)}`, 'i');
          const hitByText = keywordPattern.test(rawText);

          log('hitByMention=%s, hitByText=%s, keyword=%s', hitByMention, hitByText, this.mentionKeyword);

          this.logger?.logLarkEvent('message_check', {
            hitByMention,
            hitByText,
            keyword: this.mentionKeyword,
            textPreview: rawText.slice(0, 50),
          });

          if (!hitByMention && !hitByText) {
            log('skip: no @%s mention in text="%s"', this.mentionKeyword, rawText.slice(0, 50));
            this.logger?.debug('Skip message: no mention', { keyword: this.mentionKeyword });
            return { code: 0 };
          }

          // 把 @_user_xxx 占位符换成 @PMCLI 便于 parser 处理
          const cleanedText = rawText.replace(/@_user_\d+/g, `@${this.mentionKeyword}`);

          const inbound: LarkInbound = {
            chatId: msg.chat_id,
            messageId: msg.message_id,
            senderId: data.sender?.sender_id?.open_id ?? 'unknown',
            text: cleanedText,
            rawContent: msg.content,
            mentionedKeywords: [this.mentionKeyword],
          };

          log('inbound id=%s sender=%s text="%s"',
            inbound.messageId, inbound.senderId, inbound.text.slice(0, 80));

          this.logger?.logLarkEvent('message_received', {
            messageId: inbound.messageId,
            senderId: inbound.senderId,
            textPreview: inbound.text.slice(0, 80),
          });

          // 异步处理，立即 ack 飞书服务器（prevent WS 心跳超时）
          Promise.resolve(handler(inbound, this.mentionKeyword)).catch(err => {
            log('handler error: %s', (err as Error).message);
            this.logger?.error('Handler error', {
              error: (err as Error).message,
              stack: (err as Error).stack,
            });
          });

          return { code: 0 };
        } catch (err) {
          const errorMsg = (err as Error).stack ?? (err as Error).message;
          log('dispatch error: %s', errorMsg);
          this.logger?.error('Dispatch error', {
            error: (err as Error).message,
            stack: (err as Error).stack,
          });
          return { code: 0 };
        }
      },
    });

    await this.wsClient.start({ eventDispatcher: dispatcher });
    log('lark ws started, chat_id=%s keyword=@%s', this.chatId, this.mentionKeyword);
    this.logger?.info('Lark WebSocket started', { chatId: this.chatId, keyword: this.mentionKeyword });
  }

  /** 往目标群发纯文本消息。 */
  async sendText(text: string): Promise<void> {
    try {
      this.logger?.logLarkEvent('send_text', { textPreview: text.slice(0, 50) });
      await this.client.im.message.create({
        params: { receive_id_type: 'chat_id' },
        data: {
          receive_id: this.chatId,
          msg_type: 'text',
          content: JSON.stringify({ text }),
        },
      });
      log('Message sent to chat %s', this.chatId);
    } catch (err: any) {
      // 静默处理发送失败（如机器人不在群聊中）
      const errorMsg = err?.msg || err?.message || 'unknown error';
      log('Failed to send message to chat %s: %s', this.chatId, errorMsg);
      this.logger?.error('Failed to send message', {
        error: errorMsg,
        chatId: this.chatId,
        textPreview: text.slice(0, 50),
      });
      // 不抛出异常，静默失败
    }
  }

  /**
   * 发送带 @mention 的文本消息（使用飞书 at 对象格式）
   * @param text 消息文本
   * @param atUserIds 要 @ 的用户 open_id 列表
   */
  async sendTextWithMention(text: string, atUserIds: string[]): Promise<void> {
    try {
      this.logger?.logLarkEvent('send_text_with_mention', { textPreview: text.slice(0, 50), atUserCount: atUserIds.length });
      
      // 构建飞书 at 对象
      const atObjects = atUserIds.map(userId => ({
        tag: 'at' as const,
        user_id: userId,
        user_name: '',
      }));
      
      // 构建 post 消息内容（支持 at mention）
      const content = {
        zh_cn: {
          title: '',
          content: [[
            ...atObjects,
            { tag: 'text' as const, text: ' ' + text },
          ]],
        },
      };
      
      await this.client.im.message.create({
        params: { receive_id_type: 'chat_id' },
        data: {
          receive_id: this.chatId,
          msg_type: 'post',
          content: JSON.stringify(content),
        },
      });
      log('Message with mention sent to chat %s', this.chatId);
    } catch (err: any) {
      const errorMsg = err?.msg || err?.message || 'unknown error';
      log('Failed to send mention message to chat %s: %s', this.chatId, errorMsg);
      this.logger?.error('Failed to send mention message', {
        error: errorMsg,
        chatId: this.chatId,
        textPreview: text.slice(0, 50),
      });
      // 降级为普通文本发送
      await this.sendText(text);
    }
  }

  /** 回复某条消息（引用回复，带上下文）。失败降级为 sendText。 */
  async reply(messageId: string, text: string): Promise<void> {
    try {
      this.logger?.logLarkEvent('reply', { messageId, textPreview: text.slice(0, 50) });
      await this.client.im.message.reply({
        path: { message_id: messageId },
        data: {
          msg_type: 'text',
          content: JSON.stringify({ text }),
        },
      });
    } catch (err) {
      log('reply failed, fallback to sendText: %s', (err as Error).message);
      this.logger?.error('Reply failed, fallback to sendText', {
        error: (err as Error).message,
        messageId,
      });
      await this.sendText(text);
    }
  }

  /** 回复富文本 post 消息，适合长内容（飞书对 text 消息有长度限制）。 */
  async replyPost(messageId: string, title: string, body: string): Promise<void> {
    const content = {
      zh_cn: {
        title,
        content: [[{ tag: 'text', text: body }]],
      },
    };
    try {
      this.logger?.logLarkEvent('reply_post', { messageId, title });
      await this.client.im.message.reply({
        path: { message_id: messageId },
        data: {
          msg_type: 'post',
          content: JSON.stringify(content),
        },
      });
    } catch (err) {
      log('replyPost failed, fallback to sendText: %s', (err as Error).message);
      this.logger?.error('ReplyPost failed, fallback to sendText', {
        error: (err as Error).message,
        messageId,
      });
      await this.sendText(`${title}\n${body}`);
    }
  }

  /**
   * 发送任务完成卡片消息（interactive）
   * 包含任务摘要、耗时、状态，以及查看完整报告的按钮
   */
  async sendTaskCompleteCard(
    messageId: string,
    params: {
      runId: string;
      taskName: string;
      durationSec: number;
      docUrl: string;
      relativePath: string;
      summary: string;
      status: 'success' | 'failed' | 'timeout';
    }
  ): Promise<void> {
    const statusEmoji = {
      success: '✅',
      failed: '❌',
      timeout: '⏱️',
    }[params.status];

    const card = {
      config: { wide_screen_mode: true },
      header: {
        title: { tag: 'plain_text', content: `${statusEmoji} 任务完成: ${params.taskName}` },
        template: params.status === 'success' ? 'green' : 'red',
      },
      elements: [
        {
          tag: 'div',
          fields: [
            { is_short: true, text: { tag: 'lark_md', content: `**Run ID**\n\`${params.runId}\`` } },
            { is_short: true, text: { tag: 'lark_md', content: `**耗时**\n${params.durationSec}s` } },
            { is_short: false, text: { tag: 'lark_md', content: `**相对路径**\n\`${params.relativePath}\`` } },
          ],
        },
        { tag: 'hr' },
        { tag: 'div', text: { tag: 'lark_md', content: `**摘要**\n${params.summary}` } },
        { tag: 'hr' },
        {
          tag: 'action',
          actions: [
            {
              tag: 'button',
              text: { tag: 'plain_text', content: '📄 查看完整报告' },
              url: params.docUrl,
              multi_open_url: {
                url: params.docUrl,
                android_url: params.docUrl,
                ios_url: params.docUrl,
                pc_url: params.docUrl,
              },
              type: 'primary',
            },
          ],
        },
      ],
    };

    try {
      this.logger?.logLarkEvent('send_task_complete_card', { messageId, runId: params.runId });
      await this.client.im.message.reply({
        path: { message_id: messageId },
        data: {
          msg_type: 'interactive',
          content: JSON.stringify(card),
        },
      });
    } catch (err) {
      log('sendTaskCompleteCard failed, fallback to replyPost: %s', (err as Error).message);
      this.logger?.error('SendTaskCompleteCard failed, fallback to replyPost', {
        error: (err as Error).message,
        messageId,
      });
      // 降级到 replyPost
      await this.replyPost(
        messageId,
        `${statusEmoji} 任务完成: ${params.taskName} (${params.durationSec}s)`,
        `${params.summary}\n\n查看完整报告: ${params.docUrl}`
      );
    }
  }
}

// 阶段二重构：添加 LarkClient 类作为兼容层
export class LarkClient {
  private bot: LarkBot | null = null;
  private messageHandler: ((msg: any) => void) | null = null;

  async connect(): Promise<void> {
    const appId = process.env.LARK_APP_ID;
    const appSecret = process.env.LARK_APP_SECRET;
    const chatId = process.env.LARK_CHAT_ID;
    const mentionKeyword = process.env.LARK_MENTION_KEYWORD || 'PMCLI';

    if (!appId || !appSecret || !chatId) {
      console.warn('[lark-client] Missing env vars, skipping connection');
      return;
    }

    this.bot = new LarkBot({
      appId,
      appSecret,
      chatId,
      mentionKeyword,
    });

    await this.bot.start(async (inbound, keyword) => {
      if (this.messageHandler) {
        this.messageHandler(inbound);
      }
    });

    console.log('[lark-client] Connected');
  }

  onMessage(handler: (msg: any) => void): void {
    this.messageHandler = handler;
  }

  disconnect(): void {
    console.log('[lark-client] Disconnecting...');
    // WS 连接由 LarkBot 内部管理
  }

  // 兼容旧接口
  async sendText(text: string): Promise<void> {
    await this.bot?.sendText(text);
  }

  async reply(messageId: string, text: string): Promise<void> {
    await this.bot?.reply(messageId, text);
  }
}

function safeJsonParse<T>(s: string, fallback: T): T {
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
