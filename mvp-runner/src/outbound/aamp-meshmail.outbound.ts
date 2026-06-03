import { LifecycleEmitter } from '../core/emitter.js';
import { LifecycleEvent } from '../core/types.js';

export interface MeshmailOutboundConfig {
  baseUrl: string;
  email: string;
  token: string;
}

/**
 * meshmail.ai AAMP 后端 Outbound
 * 通过 JMAP API 发送 Ack/Result，替代 nodemailer SMTP
 */
export class AampMeshmailOutbound {
  constructor(
    emitter: LifecycleEmitter,
    private cfg: MeshmailOutboundConfig
  ) {
    emitter.onEvent('ack', (e) => this.sendAck(e));
    emitter.onEvent('result', (e) => this.sendResult(e));
  }

  private async sendAck(evt: LifecycleEvent) {
    if (!evt || !evt.taskId) return;

    const aampFrom = evt.payload?.origin?.aampFrom;
    if (!aampFrom) return;

    await this.jmapCall('Message/send', {
      from: this.cfg.email,
      to: [aampFrom],
      subject: `Ack: ${evt.taskId}`,
      headers: {
        'X-AAMP-Version': '1.1',
        'X-AAMP-Intent': 'task.ack',
        'X-AAMP-TaskId': evt.taskId,
        'In-Reply-To': evt.payload?.origin?.aampMessageId,
      },
      body: 'Task received and accepted.',
    });

    console.log('[aamp-meshmail-out] task.ack sent', evt.taskId);
  }

  private async sendResult(evt: LifecycleEvent) {
    const payload = evt.payload || {};
    const aampFrom = evt.payload?.origin?.aampFrom;
    if (!aampFrom) return;

    const hasDoc = payload.resultDocToken && payload.resultDocUrl;

    await this.jmapCall('Message/send', {
      from: this.cfg.email,
      to: [aampFrom],
      subject: `Result: ${evt.taskId}`,
      headers: {
        'X-AAMP-Version': '1.1',
        'X-AAMP-Intent': 'task.result',
        'X-AAMP-TaskId': evt.taskId,
        'X-AAMP-Status': payload.status,
        ...(hasDoc ? {
          'X-AAMP-ResultDocToken': payload.resultDocToken,
          'X-AAMP-ResultDocUrl': payload.resultDocUrl,
        } : {}),
        'In-Reply-To': evt.payload?.origin?.aampMessageId,
      },
      body: hasDoc
        ? `Task completed.\n\nResult document:\n${payload.resultDocUrl}\n\nFor machine processing, see X-AAMP-ResultDocToken.`
        : (payload.markdown || 'Task completed.'),
    });

    console.log('[aamp-meshmail-out] task.result sent', evt.taskId, hasDoc ? `(doc: ${payload.resultDocToken})` : '(inline)');
  }

  private async jmapCall(method: string, params: any): Promise<void> {
    const resp = await fetch(`${this.cfg.baseUrl}/jmap/api`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${this.cfg.token}`,
      },
      body: JSON.stringify({ method, params }),
    });

    if (!resp.ok) {
      throw new Error(`JMAP ${method} failed: ${resp.status} ${resp.statusText}`);
    }
  }
}
