import { TaskRequest } from './types.js';
import { Runner } from '../runners/base.js';
import { DocEnricher } from './doc.enricher.js';
import { TaskStore } from '../persist/task-store.js';

export class TaskRouter {
  private runners: Record<string, Runner> = {};
  private docEnricher?: DocEnricher;
  private taskStore?: TaskStore;

  register(target: string, runner: Runner) {
    this.runners[target] = runner;
  }

  setDocEnricher(enricher: DocEnricher) {
    this.docEnricher = enricher;
  }

  setTaskStore(store: TaskStore) {
    this.taskStore = store;
  }

  async dispatch(req: TaskRequest): Promise<void> {
    // 阶段五：幂等性检查 + 持久化
    if (this.taskStore) {
      const isDup = await this.taskStore.isDuplicate(req.taskId);
      if (isDup) {
        console.log('[router] duplicate task ignored:', req.taskId);
        return;
      }
      await this.taskStore.saveTask(req);
    }

    // 阶段四：从飞书云盘读取 prompt.md
    const enriched = this.docEnricher
      ? await this.docEnricher.enrich(req)
      : req;

    const runner = this.runners[enriched.target];

    if (!runner) {
      throw new Error(`No runner registered for ${enriched.target}`);
    }

    await runner.run(enriched);
  }
}
