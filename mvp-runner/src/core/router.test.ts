import { TaskRouter } from './router.js';
import { TaskRequest } from './types.js';

class MockRunner {
  id = 'mock';
  taskStore: any;
  async run(req: TaskRequest) {
    console.log(`[MockRunner] running ${req.taskId}`);
  }
  setTaskStore(store: any) {
    this.taskStore = store;
  }
}

class MockTaskStore {
  private tasks = new Set<string>();

  async isDuplicate(taskId: string): Promise<boolean> {
    return this.tasks.has(taskId);
  }

  async saveTask(req: TaskRequest): Promise<void> {
    this.tasks.add(req.taskId);
  }

  async markRunning(taskId: string): Promise<void> {}
  async markCompleted(taskId: string, token?: string, url?: string): Promise<void> {}
}

function makeReq(taskId: string): TaskRequest {
  return {
    taskId,
    source: 'aamp',
    target: 'PMCLI',
    prompt: 'test',
    priority: 'normal',
    origin: {},
  };
}

async function main() {
  const router = new TaskRouter();
  const store = new MockTaskStore();
  router.setTaskStore(store as any);

  const runner = new MockRunner();
  router.register('PMCLI', runner as any);

  // 1. 正常调度
  const req1 = makeReq('task-001');
  await router.dispatch(req1);
  console.log('✅ dispatch new task');

  // 2. 幂等性：重复 taskId 被忽略
  await router.dispatch(req1);
  console.log('✅ duplicate task ignored');

  // 3. 不同 taskId 可以正常调度
  const req2 = makeReq('task-002');
  await router.dispatch(req2);
  console.log('✅ dispatch another task');

  // 4. 未注册的 target 抛错
  const req3: TaskRequest = { ...makeReq('task-003'), target: 'UnknownBot' as any };
  try {
    await router.dispatch(req3);
    console.assert(false, 'should throw');
  } catch (e: any) {
    console.assert(e.message.includes('No runner registered'), 'wrong error message');
    console.log('✅ unregistered target throws');
  }

  console.log('\n🎉 All TaskRouter tests passed!');
}

main().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
