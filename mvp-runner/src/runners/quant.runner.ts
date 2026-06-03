import { Runner, RunnerOutput } from './base.js';
import { TaskRequest } from '../core/types.js';

export class QuantRunner extends Runner {
  protected async _execute(req: TaskRequest): Promise<RunnerOutput> {
    // TODO: 实现 QuantBot 执行逻辑
    // 目前返回占位符
    return {
      status: 'completed',
      markdown: '## QuantBot Result\n\nQuantitative analysis completed.\n',
    };
  }
}
