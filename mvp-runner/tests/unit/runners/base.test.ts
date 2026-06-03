import { describe, it, expect, vi } from 'vitest';
import { withChatMutex } from '../../../src/mutex';

describe('withChatMutex (Runner Base)', () => {
  it('同一 key 的任务串行执行', async () => {
    const order: string[] = [];
    const results: Promise<void>[] = [];

    for (let i = 0; i < 3; i++) {
      const idx = i;
      results.push(
        withChatMutex(`run-test-${idx}`, async () => {
          order.push(`start-${idx}`);
          await new Promise(r => setTimeout(r, 10));
          order.push(`end-${idx}`);
        })
      );
    }

    await Promise.all(results);

    expect(order[0]).toBe('start-0');
    expect(order[1]).toBe('end-0');
    expect(order[2]).toBe('start-1');
    expect(order[3]).toBe('end-1');
    expect(order[4]).toBe('start-2');
    expect(order[5]).toBe('end-2');
  }, 15000);

  it('不同 key 并行执行', async () => {
    const order: string[] = [];

    const p1 = withChatMutex('run-pmcli', async () => {
      order.push('PMCLI-start');
      await new Promise(r => setTimeout(r, 10));
      order.push('PMCLI-end');
    });
    const p2 = withChatMutex('run-devcli', async () => {
      order.push('DEVCLI-start');
      await new Promise(r => setTimeout(r, 10));
      order.push('DEVCLI-end');
    });

    await Promise.all([p1, p2]);

    const starts = order.filter(x => x.endsWith('-start'));
    const ends = order.filter(x => x.endsWith('-end'));
    expect(starts).toHaveLength(2);
    expect(ends).toHaveLength(2);
  }, 15000);

  it('异常传播：fn 抛错时 mutex 正常释放', async () => {
    const errorFn = vi.fn().mockRejectedValue(new Error('boom'));

    await expect(withChatMutex('run-error', errorFn)).rejects.toThrow('boom');

    const successFn = vi.fn().mockResolvedValue('ok');
    const result = await withChatMutex('run-error', successFn);
    expect(result).toBe('ok');
  }, 10000);
});
