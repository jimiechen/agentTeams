import { TaskStore } from '../persist/task-store.js';
import { CDPClient } from '../cdp/client.js';

export interface HealthStatus {
  overall: 'healthy' | 'degraded' | 'unhealthy';
  checks: {
    cdp: 'ok' | 'error';
    sqlite: 'ok' | 'error';
    docstore: 'ok' | 'error';
    heartbeat: 'ok' | 'stalled' | 'error';
  };
  stats: {
    pendingTasks: number;
    runningTasks: number;
    completedTasks: number;
    failedTasks: number;
  };
  timestamp: string;
}

export class HealthChecker {
  constructor(
    private taskStore: TaskStore,
    private cdp: CDPClient
  ) {}

  async check(): Promise<HealthStatus> {
    const timestamp = new Date().toISOString();
    const checks: HealthStatus['checks'] = {
      cdp: 'error',
      sqlite: 'error',
      docstore: 'error',
      heartbeat: 'ok',
    };

    // CDP 检查
    try {
      checks.cdp = this.cdp.isConnected ? 'ok' : 'error';
    } catch {
      checks.cdp = 'error';
    }

    // SQLite 检查
    try {
      await this.taskStore.getRecentTasks(1);
      checks.sqlite = 'ok';
    } catch {
      checks.sqlite = 'error';
    }

    // DocStore 检查（通过 TaskStore 间接判断）
    try {
      const recent = await this.taskStore.getRecentTasks(10);
      const hasFallback = recent.some((t) => t.status === 'completed' && !t.resultDocToken && !t.resultDocUrl);
      checks.docstore = hasFallback ? 'error' : 'ok';
    } catch {
      checks.docstore = 'error';
    }

    // 统计
    const pending = (await this.taskStore.getPendingTasks()).length;
    const running = (await this.taskStore.getRunningTasks()).length;
    const recent = await this.taskStore.getRecentTasks(1000);
    const completed = recent.filter((t) => t.status === 'completed').length;
    const failed = recent.filter((t) => t.status === 'failed').length;

    // 整体状态
    let overall: HealthStatus['overall'] = 'healthy';
    if (checks.cdp === 'error' || checks.sqlite === 'error') {
      overall = 'unhealthy';
    } else if (checks.docstore === 'error' || pending > 10 || failed > 5) {
      overall = 'degraded';
    }

    return {
      overall,
      checks,
      stats: {
        pendingTasks: pending,
        runningTasks: running,
        completedTasks: completed,
        failedTasks: failed,
      },
      timestamp,
    };
  }
}
