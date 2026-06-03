import lark from '@larksuiteoapi/node-sdk';

export interface WriteMarkdownOpts {
  title: string;
  content: string;
  folderToken: string;
}

export interface WriteMarkdownResult {
  docToken: string;
  url: string;
}

export class LarkDocStore {
  private client: lark.Client;

  constructor(appId: string, appSecret: string) {
    this.client = new lark.Client({
      appId,
      appSecret,
      disableTokenCache: false,
    });
  }

  async readMarkdown(docToken: string): Promise<string> {
    const resp = await this.client.docx.v1.document.rawContent({
      path: { document_id: docToken },
    });

    if (resp.code !== 0) {
      throw new Error(`Failed to read docx ${docToken}: ${resp.msg}`);
    }

    return (resp.data as any)?.content ?? '';
  }

  async writeMarkdown(opts: WriteMarkdownOpts): Promise<WriteMarkdownResult> {
    const created = await this.client.docx.v1.document.create({
      data: {
        title: opts.title,
        folder_token: opts.folderToken,
      } as any,
    });

    const docToken = (created.data as any)?.document?.document_id;
    if (!docToken) {
      throw new Error('Failed to create document: no document_id returned');
    }

    await this.client.docx.v1.documentBlockChildren.create({
      path: { document_id: docToken, block_id: docToken },
      data: {
        children: [
          {
            block_type: 2,
            text: {
              elements: [{ text_run: { content: opts.content } }],
            },
          },
        ],
      } as any,
    });

    return {
      docToken,
      url: `https://feishu.cn/docx/${docToken}`,
    };
  }

  async grantRead(docToken: string, openId: string): Promise<void> {
    await this.client.drive.v1.permissionMember.create({
      path: { token: docToken },
      params: { type: 'docx', need_notification: false },
      data: {
        member_type: 'openid',
        member_id: openId,
        perm: 'view',
      } as any,
    });
  }

  async safeWriteMarkdown(opts: WriteMarkdownOpts, retries = 3): Promise<WriteMarkdownResult> {
    for (let i = 0; i < retries; i++) {
      try {
        return await this.writeMarkdown(opts);
      } catch (e) {
        console.warn('[docstore retry]', i, (e as Error).message);
        await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, i)));
      }
    }
    throw new Error('DocStore failed after retries');
  }
}
