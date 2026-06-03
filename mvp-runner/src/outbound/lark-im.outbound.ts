import { LifecycleEmitter } from '../core/emitter.js';
import { LifecycleEvent } from '../core/types.js';

export class LarkImOutbound {
  constructor(private emitter: LifecycleEmitter) {
    this.emitter.onEvent('result', this.onResult.bind(this));
    this.emitter.onEvent('ack', this.onAck.bind(this));
  }

  async onAck(evt: LifecycleEvent) {
    console.log(`[lark-outbound] ack for ${evt.taskId}`);
    // TODO: 调用飞书 OpenAPI 发送确认消息
  }

  async onResult(evt: LifecycleEvent) {
    const result = evt.payload?.markdown || '';
    const status = evt.payload?.status || 'unknown';

    console.log(`[lark-outbound] result for ${evt.taskId}: ${status}`);
    console.log(`[lark-outbound] markdown length: ${result.length}`);

    // TODO: 调用飞书 OpenAPI 发送结果消息
    // 阶段一先只打印日志，后续接入飞书 API
  }
}
