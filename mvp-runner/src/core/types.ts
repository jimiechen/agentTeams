export type TaskTarget = 'PMCLI' | 'DEVCLI' | 'QuantBot';

export type TaskSource = 'lark-im' | 'aamp' | 'http' | 'schedule';

export interface TaskRequest {
  taskId: string;
  source: TaskSource;
  target: TaskTarget;
  prompt: string;
  priority: 'urgent' | 'high' | 'normal';
  origin: {
    larkChatId?: string;
    larkUserId?: string;
    aampFrom?: string;
    aampMessageId?: string;
  };
  rawHeaders?: Record<string, string>;
}

export type LifecycleKind =
  | 'dispatch'
  | 'ack'
  | 'help_needed'
  | 'result'
  | 'cancel';

export interface LifecycleEvent {
  kind: LifecycleKind;
  taskId: string;
  target: TaskTarget;
  at: string;
  payload?: any;
}

export interface RunnerOutput {
  markdown: string;
  status: 'completed' | 'failed';
  artifacts?: any[];
  error?: string;
}
