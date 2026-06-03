import { TaskRequest } from '../core/types.js';
import { v4 as uuidv4 } from 'uuid';

export interface MeshmailConfig {
  baseUrl: string;
  email: string;
  smtpPassword: string;
  token: string;
  pollIntervalMs?: number;
}

interface MeshmailTask {
  taskId: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  priority?: string;
  headers: Record<string, string>;
  messageId: string;
}

/**
 * meshmail.ai AAMP 后端 Transport
 * 通过 JMAP API 轮询获取任务，而非标准 IMAP
 */
export class AampMeshmailTransport {
  private onTask?: (req: TaskRequest) => void;
  private isRunning = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private cfg: MeshmailConfig) {}

  onTaskRequest(cb: (req: TaskRequest) => void) {
    this.onTask = cb;
  }

  async start(): Promise<void> {
    if (this.isRunning) return;
    this.isRunning = true;

    const pollMs = this.cfg.pollIntervalMs ?? 5000;
    console.log('[aamp-meshmail] starting poll (interval=%dms)', pollMs);

    // 立即执行一次，然后定时轮询
    await this.poll();
    this.timer = setInterval(() => this.poll(), pollMs);
  }

  stop(): void {
    this.isRunning = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    console.log('[aamp-meshmail] stopped');
  }

  private async poll(): Promise<void> {
    if (!this.isRunning) return;

    try {
      const tasks = await this.fetchTasks();
      for (const task of tasks) {
        const req = this.toTaskRequest(task);
        console.log('[aamp-meshmail] received task.dispatch', req.taskId);
        this.onTask?.(req);
        await this.ackTask(task.taskId);
      }
    } catch (err) {
      console.error('[aamp-meshmail] poll error:', (err as Error).message);
    }
  }

  /**
   * 通过 JMAP API 获取待处理任务列表
   */
  private async fetchTasks(): Promise<MeshmailTask[]> {
    const resp = await fetch(`${this.cfg.baseUrl}/jmap/api`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${this.cfg.token}`,
      },
      body: JSON.stringify({
        method: 'Task/query',
        params: {
          filter: {
            to: this.cfg.email,
            status: 'pending',
          },
        },
      }),
    });

    if (!resp.ok) {
      throw new Error(`JMAP query failed: ${resp.status} ${resp.statusText}`);
    }

    const data = await resp.json() as { tasks?: MeshmailTask[] };
    return data.tasks ?? [];
  }

  /**
   * 确认任务已接收（服务端标记为已处理）
   */
  private async ackTask(taskId: string): Promise<void> {
    await fetch(`${this.cfg.baseUrl}/jmap/api`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${this.cfg.token}`,
      },
      body: JSON.stringify({
        method: 'Task/ack',
        params: { taskId },
      }),
    });
  }

  private toTaskRequest(task: MeshmailTask): TaskRequest {
    const headers = task.headers || {};
    return {
      taskId: task.taskId || uuidv4(),
      source: 'aamp',
      target: this.routeTarget(task.to),
      prompt: task.body?.trim() ?? '',
      priority: (task.priority as any) || 'normal',
      origin: {
        aampFrom: task.from,
        aampMessageId: task.messageId,
      },
      rawHeaders: headers,
    };
  }

  private routeTarget(to: string): any {
    if (to.includes('pmcli')) return 'PMCLI';
    if (to.includes('devcli')) return 'DEVCLI';
    if (to.includes('quant')) return 'QuantBot';
    return 'PMCLI';
  }
}
