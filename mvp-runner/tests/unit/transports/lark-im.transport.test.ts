import { describe, it, expect, vi } from 'vitest';
import { LarkImTransport } from '../../../src/transports/lark-im.transport';

describe('LarkImTransport', () => {
  it('解析 @PMCLI 消息 -> TaskRequest', () => {
    const onTask = vi.fn();
    const transport = new LarkImTransport(onTask);

    transport.handleMessage({
      text: '@PMCLI 写 hello world',
      chatId: 'oc_test',
      userId: 'ou_user',
    });

    expect(onTask).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'lark-im',
        target: 'PMCLI',
        prompt: '写 hello world',
        origin: { larkChatId: 'oc_test', larkUserId: 'ou_user' },
      })
    );
  });

  it('解析 @DEVCLI 消息 -> DEVCLI target', () => {
    const onTask = vi.fn();
    new LarkImTransport(onTask).handleMessage({
      text: '@DEVCLI debug something',
      chatId: 'oc_dev',
      userId: 'ou_user2',
    });

    expect(onTask).toHaveBeenCalledWith(
      expect.objectContaining({
        target: 'DEVCLI',
        prompt: 'debug something',
      })
    );
  });

  it('无 mention 消息 -> 不触发', () => {
    const onTask = vi.fn();
    new LarkImTransport(onTask).handleMessage({ text: '随便说一句', chatId: '', userId: '' });
    expect(onTask).not.toHaveBeenCalled();
  });

  it('多个 mention 取第一个 @bot（PMCLI 优先）', () => {
    const onTask = vi.fn();
    new LarkImTransport(onTask).handleMessage({
      text: '@PMCLI @DEVCLI 双重指令',
      chatId: '',
      userId: '',
    });

    expect(onTask).toHaveBeenCalledWith(
      expect.objectContaining({ target: 'PMCLI' })
    );
  });

  it('空文本消息不触发', () => {
    const onTask = vi.fn();
    new LarkImTransport(onTask).handleMessage({ text: '', chatId: '', userId: '' });
    expect(onTask).not.toHaveBeenCalled();
  });
});
