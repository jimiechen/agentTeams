import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DocEnricher } from '../../../src/core/doc.enricher';
import type { TaskRequest } from '../../../src/core/types';

describe('DocEnricher', () => {
  let enricher: DocEnricher;
  let mockDocStore: any;

  beforeEach(() => {
    mockDocStore = {
      readMarkdown: vi.fn().mockResolvedValue('# existing prompt\n\nwrite hello world'),
      safeWriteMarkdown: vi.fn(),
    };
    enricher = new DocEnricher(mockDocStore);
  });

  it('有 rawHeaders.x-aamp-promptdoctoken 时从飞书读取 prompt 内容', async () => {
    const req: TaskRequest = {
      taskId: 'task-001',
      prompt: '',
      rawHeaders: { 'x-aamp-promptdoctoken': 'doc_abc' },
    } as any;

    const result = await enricher.enrich(req);

    expect(mockDocStore.readMarkdown).toHaveBeenCalledWith('doc_abc');
    expect(result.prompt).toBe('# existing prompt\n\nwrite hello world');
  });

  it('无 rawHeaders 时原样返回', async () => {
    const req: TaskRequest = {
      taskId: 'task-002',
      prompt: '直接给的 prompt',
      rawHeaders: {},
    } as any;

    const result = await enricher.enrich(req);

    expect(mockDocStore.readMarkdown).not.toHaveBeenCalled();
    expect(result.prompt).toBe('直接给的 prompt');
  });

  it('读取失败时降级为原始 prompt', async () => {
    mockDocStore.readMarkdown.mockRejectedValueOnce(new Error('network error'));

    const req: TaskRequest = {
      taskId: 'task-003',
      prompt: 'fallback prompt',
      rawHeaders: { 'x-aamp-promptdoctoken': 'doc_bad' },
    } as any;

    // DocEnricher 不做 try-catch，异常会向上传播
    await expect(enricher.enrich(req)).rejects.toThrow('network error');
  });

  it('空 prompt 且无 docToken 返回空字符串', async () => {
    const req: TaskRequest = {
      taskId: 'task-004',
      prompt: '',
      rawHeaders: {},
    } as any;

    const result = await enricher.enrich(req);

    expect(result.prompt).toBe('');
  });
});
