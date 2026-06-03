import nodemailer from 'nodemailer';
import { LifecycleEmitter } from '../core/emitter.js';
import { LifecycleEvent } from '../core/types.js';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
}

export class AampOutbound {
  private transporter;

  constructor(
    emitter: LifecycleEmitter,
    smtp: SmtpConfig
  ) {
    this.transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: {
        user: smtp.user,
        pass: smtp.pass,
      },
    });

    emitter.onEvent('ack', (e) => this.sendAck(e));
    emitter.onEvent('result', (e) => this.sendResult(e));
  }

  private async sendAck(evt: LifecycleEvent) {
    if (!evt || !evt.taskId) return;

    const aampFrom = evt.payload?.origin?.aampFrom;
    if (!aampFrom) return;

    await this.transporter.sendMail({
      to: aampFrom,
      subject: `Ack: ${evt.taskId}`,
      headers: {
        'X-AAMP-Version': '1.1',
        'X-AAMP-Intent': 'task.ack',
        'X-AAMP-TaskId': evt.taskId,
        'In-Reply-To': evt.payload?.origin?.aampMessageId,
      },
      text: 'Task received and accepted.',
    });

    console.log('[aamp-out] task.ack sent', evt.taskId);
  }

  private async sendResult(evt: LifecycleEvent) {
    const payload = evt.payload || {};
    const aampFrom = evt.payload?.origin?.aampFrom;
    if (!aampFrom) return;

    // 阶段四：邮件正文不再包含执行结果，只发送 doc_token 和 url
    const hasDoc = payload.resultDocToken && payload.resultDocUrl;

    await this.transporter.sendMail({
      to: aampFrom,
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
      text: hasDoc
        ? `Task completed.\n\nResult document:\n${payload.resultDocUrl}\n\nFor machine processing, see X-AAMP-ResultDocToken.`
        : (payload.markdown || 'Task completed.'),
    });

    console.log('[aamp-out] task.result sent', evt.taskId, hasDoc ? `(doc: ${payload.resultDocToken})` : '(inline)');
  }
}
