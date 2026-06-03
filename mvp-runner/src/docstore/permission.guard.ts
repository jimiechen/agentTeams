import { LarkDocStore } from './lark.docstore.js';

export class PermissionGuard {
  constructor(private docStore: LarkDocStore) {}

  async grantRead(docToken: string, openId: string): Promise<void> {
    await this.docStore.grantRead(docToken, openId);
  }
}
