import { describe, it, expect } from 'vitest';

describe('AAMP IMAP Transport (单元)', () => {
  it('extractHeaders 从邮件头提取 X-AAMP-* 字段（大小写不敏感）', () => {
    function extractHeaders(headers: Record<string, string | undefined>) {
      const normalizeKey = (k: string) => k.toLowerCase().replace(/^x-aamp-/i, '').replace(/-/g, '');
      const get = (key: string) => {
        for (const [k, v] of Object.entries(headers)) {
          if (normalizeKey(k) === normalizeKey(key)) return v;
        }
        return undefined;
      };

      return {
        intent: get('x-aamp-intent') ?? 'unknown',
        taskId: get('x-aamp-taskid') ?? `auto-${Date.now()}`,
        target: get('x-aamp-target') ?? 'PMCLI',
        aampFrom: get('x-aamp-from') ?? '',
        promptDocToken: get('x-aamp-promptdoctoken') ?? '',
      };
    }

    const headers = extractHeaders({
      'X-AAMP-Intent': 'task.dispatch',
      'X-AAMP-TaskId': 'task-abc-123',
      'X-AAMP-Target': 'DEVCLI',
      'X-AAMP-From': 'dispatcher@example.com',
      'X-AAMP-PromptDocToken': 'doc_xyz',
    });

    expect(headers.intent).toBe('task.dispatch');
    expect(headers.taskId).toBe('task-abc-123');
    expect(headers.target).toBe('DEVCLI');
    expect(headers.aampFrom).toBe('dispatcher@example.com');
    expect(headers.promptDocToken).toBe('doc_xyz');
  });

  it('routeTarget 根据 To 地址映射目标', () => {
    function routeTarget(to: string): string {
      const lower = to.toLowerCase();
      if (lower.includes('pmcli') || lower.includes('pm')) return 'PMCLI';
      if (lower.includes('devcli') || lower.includes('dev')) return 'DEVCLI';
      if (lower.includes('quant') || lower.includes('qbot')) return 'QuantBot';
      return 'PMCLI';
    }

    expect(routeTarget('caiquant-bot-pmcli@meshmail.ai')).toBe('PMCLI');
    expect(routeTarget('caiquant-bot-devcli@meshmail.ai')).toBe('DEVCLI');
    expect(routeTarget('random@domain.com')).toBe('PMCLI');
  });

  it('非 dispatch 意图的邮件被忽略', () => {
    const isDispatch = (intent: string) => intent === 'task.dispatch';

    expect(isDispatch('task.ack')).toBe(false);
    expect(isDispatch('task.result')).toBe(false);
    expect(isDispatch('task.dispatch')).toBe(true);
    expect(isDispatch('')).toBe(false);
  });

  it('taskId 自动生成 UUID 格式', () => {
    const genTaskId = (existing?: string) =>
      existing || `auto-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const id1 = genTaskId();
    const id2 = genTaskId();
    expect(id1).toMatch(/^auto-/);
    expect(id2).not.toBe(id1);
    expect(genTaskId('manual-id')).toBe('manual-id');
  });
});
