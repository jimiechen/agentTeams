import { TaskRequest, RunnerOutput, LifecycleEvent } from '../core/types.js';
import { withChatMutex } from '../mutex.js';
import { LifecycleEmitter } from '../core/emitter.js';
import { LarkDocStore } from '../docstore/lark.docstore.js';
import { FolderResolver } from '../docstore/folder.resolver.js';
import { TaskStore } from '../persist/task-store.js';
import { LocalFallbackStore } from '../persist/local-fallback.js';

export abstract class Runner {
  protected abstract _execute(req: TaskRequest): Promise<RunnerOutput>;
  protected taskStore?: TaskStore;
  protected fallbackStore = new LocalFallbackStore();

  constructor(
    protected readonly id: string,
    protected readonly emitter: LifecycleEmitter,
    protected readonly docStore: LarkDocStore,
    protected readonly folderResolver: FolderResolver
  ) {}

  setTaskStore(store: TaskStore) {
    this.taskStore = store;
  }

  async run(req: TaskRequest): Promise<void> {
    await withChatMutex(`run-${this.id}`, async () => {
      // 阶段五：标记为运行中
      await this.taskStore?.markRunning(req.taskId);

      this.emitter.emitEvent({
        kind: 'ack',
        taskId: req.taskId,
        target: req.target,
        at: new Date().toISOString(),
      });

      try {
        const result = await this._execute(req);

        // 写入 result.md 到飞书云盘（阶段五：失败时降级到本地文件）
        let docToken: string | undefined;
        let docUrl: string | undefined;
        try {
          const folder = this.folderResolver.resolve(req.taskId, req.target);
          const doc = await this.docStore.safeWriteMarkdown({
            title: `result-${req.taskId}`,
            content: result.markdown,
            folderToken: folder,
          });
          docToken = doc.docToken;
          docUrl = doc.url;

          // 自动授权 dispatcher（如果是 AAMP）
          if (req.origin.aampFrom) {
            // TODO: 通过 aampFrom 查找 openId 并授权
            // const openId = await this.lookupOpenId(req.origin.aampFrom);
            // if (openId) await this.docStore.grantRead(docToken, openId);
          }
        } catch (e) {
          console.error('[fallback] DocStore failed, using local file:', (e as Error).message);
          const fallback = this.fallbackStore.save({
            taskId: req.taskId,
            target: req.target,
            content: result.markdown,
            type: 'result',
          });
          docUrl = fallback.url;
          console.log('[fallback] result saved to', fallback.path);
        }

        // 阶段五：标记为完成
        await this.taskStore?.markCompleted(req.taskId, docToken, docUrl, result.markdown);

        this.emitter.emitEvent({
          kind: 'result',
          taskId: req.taskId,
          target: req.target,
          at: new Date().toISOString(),
          payload: {
            ...result,
            resultDocToken: docToken,
            resultDocUrl: docUrl,
            fallbackInline: !docToken,
          },
        });
      } catch (e: any) {
        // 阶段五：标记为失败
        await this.taskStore?.markFailed(req.taskId, e.message);

        this.emitter.emitEvent({
          kind: 'result',
          taskId: req.taskId,
          target: req.target,
          at: new Date().toISOString(),
          payload: {
            status: 'failed',
            markdown: e.message,
            error: e.stack,
          } as RunnerOutput,
        });
      }
    });
  }
}
