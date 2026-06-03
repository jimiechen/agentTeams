import { TaskRequest } from './types.js';
import { LarkDocStore } from '../docstore/lark.docstore.js';

export class DocEnricher {
  constructor(private docStore: LarkDocStore) {}

  async enrich(req: TaskRequest): Promise<TaskRequest> {
    const token = req.rawHeaders?.['x-aamp-promptdoctoken'];

    if (!token) {
      // 向后兼容：仍允许 prompt 直接来自正文
      return req;
    }

    const markdown = await this.docStore.readMarkdown(token);

    return {
      ...req,
      prompt: markdown,
    };
  }
}
