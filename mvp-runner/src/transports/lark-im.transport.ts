import { TaskRequest } from '../core/types.js';
import { v4 as uuidv4 } from 'uuid';

export interface LarkMessage {
  text: string;
  chatId: string;
  userId: string;
  messageId?: string;
}

export class LarkImTransport {
  constructor(private onTask: (req: TaskRequest) => void) {}

  handleMessage(message: LarkMessage) {
    const text = message.text;

    if (!text.includes('@PMCLI') && !text.includes('@DEVCLI') && !text.includes('@QuantBot')) {
      return;
    }

    const target = this.routeTarget(text);
    const prompt = text.replace(/@PMCLI|@DEVCLI|@QuantBot/g, '').trim();

    const req: TaskRequest = {
      taskId: uuidv4(),
      source: 'lark-im',
      target,
      prompt,
      priority: 'normal',
      origin: {
        larkChatId: message.chatId,
        larkUserId: message.userId,
      },
    };

    console.log('[lark-im] received task', req.taskId, 'target:', target);
    this.onTask(req);
  }

  private routeTarget(text: string): any {
    if (text.includes('@PMCLI')) return 'PMCLI';
    if (text.includes('@DEVCLI')) return 'DEVCLI';
    if (text.includes('@QuantBot')) return 'QuantBot';
    return 'PMCLI';
  }
}
