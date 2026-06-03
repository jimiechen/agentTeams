import { EventEmitter } from 'events';
import { LifecycleEvent } from './types.js';

export class LifecycleEmitter extends EventEmitter {
  emitEvent(event: LifecycleEvent) {
    this.emit(event.kind, event);
  }

  onEvent(kind: LifecycleEvent['kind'], handler: (evt: LifecycleEvent) => void) {
    this.on(kind, handler);
  }
}
