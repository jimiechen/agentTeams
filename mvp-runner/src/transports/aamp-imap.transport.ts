import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { v4 as uuidv4 } from 'uuid';
import { TaskRequest } from '../core/types.js';

export interface AampImapConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  mailbox?: string;
}

export class AampOverImapTransport {
  private client: ImapFlow;
  private onTask?: (req: TaskRequest) => void;

  constructor(private cfg: AampImapConfig) {
    this.client = new ImapFlow({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
    });
  }

  onTaskRequest(cb: (req: TaskRequest) => void) {
    this.onTask = cb;
  }

  async start() {
    await this.client.connect();
    await this.client.mailboxOpen(this.cfg.mailbox ?? 'INBOX');

    console.log('[aamp-imap] connected, polling inbox');

    for await (const msg of this.client.fetch({ seen: false }, { source: true })) {
      if (!msg.source) continue;
      const parsed = await simpleParser(msg.source);
      await this.handleMessage(parsed, msg.uid);
    }
  }

  private async handleMessage(mail: any, uid: number) {
    const headers = this.extractHeaders(mail);

    if (headers['x-aamp-intent'] !== 'task.dispatch') {
      await this.markSeen(uid);
      return;
    }

    const taskId = headers['x-aamp-taskid'] || uuidv4();
    const to = headers['to'] || '';
    const target = this.routeTarget(to);

    const req: TaskRequest = {
      taskId,
      source: 'aamp',
      target,
      prompt: mail.text?.trim() ?? '',
      priority: (headers['x-aamp-priority'] as any) || 'normal',
      origin: {
        aampFrom: headers['from'],
        aampMessageId: headers['message-id'],
      },
      rawHeaders: headers,
    };

    console.log('[aamp-imap] received task.dispatch', taskId);

    this.onTask?.(req);
    await this.markSeen(uid);
  }

  private extractHeaders(mail: any): Record<string, string> {
    const h: Record<string, string> = {};
    for (const [k, v] of mail.headers) {
      h[k.toLowerCase()] = Array.isArray(v) ? v.join(',') : String(v);
    }
    return h;
  }

  private routeTarget(to: string): any {
    if (to.includes('pmcli')) return 'PMCLI';
    if (to.includes('devcli')) return 'DEVCLI';
    if (to.includes('quant')) return 'QuantBot';
    return 'PMCLI';
  }

  private async markSeen(uid: number) {
    await this.client.messageFlagsAdd(uid, ['\\Seen']);
  }
}
