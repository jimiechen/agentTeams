import { Runner, RunnerOutput } from './base.js';
import { TaskRequest } from '../core/types.js';
import { CDPClient } from '../cdp/client.js';
import { switchTask } from '../actions/switch-task.js';
import { fillPrompt } from '../actions/fill-prompt.js';
import { submit } from '../actions/submit.js';
import { waitResponse } from '../actions/wait-response.js';

export class PMCLIRunner extends Runner {
  protected async _execute(req: TaskRequest): Promise<RunnerOutput> {
    const cdp = CDPClient.getInstance();

    // 确保已连接
    await cdp.connect();

    // 切换到 PMCLI 智能体（使用 Runner 自身 id 而非硬编码索引）
    await switchTask(cdp, this.id);

    // 填充 prompt
    await fillPrompt(cdp, req.prompt);

    // 提交
    await submit(cdp);

    // 等待响应
    const output = await waitResponse(cdp, {
      taskName: 'PMCLI',
      timeoutMs: 300000,
    });

    return {
      status: 'completed',
      markdown: output,
    };
  }
}
