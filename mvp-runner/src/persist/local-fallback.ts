import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

export interface LocalFallbackOpts {
  taskId: string;
  target: string;
  content: string;
  type: 'prompt' | 'result';
}

export class LocalFallbackStore {
  private baseDir: string;

  constructor(baseDir = './data/fallback') {
    this.baseDir = baseDir;
    mkdirSync(this.baseDir, { recursive: true });
  }

  private resolvePath(taskId: string, target: string, type: 'prompt' | 'result'): string {
    const dir = path.join(this.baseDir, target);
    mkdirSync(dir, { recursive: true });
    return path.join(dir, `${taskId}.${type}.md`);
  }

  save(opts: LocalFallbackOpts): { path: string; url: string } {
    const filePath = this.resolvePath(opts.taskId, opts.target, opts.type);
    writeFileSync(filePath, opts.content, 'utf-8');
    return {
      path: filePath,
      url: `file://${filePath}`,
    };
  }

  read(taskId: string, target: string, type: 'prompt' | 'result'): string | undefined {
    const filePath = this.resolvePath(taskId, target, type);
    if (!existsSync(filePath)) return undefined;
    return readFileSync(filePath, 'utf-8');
  }

  readResult(taskId: string, target: string): { content: string; path: string } | undefined {
    const result = this.read(taskId, target, 'result');
    if (!result) return undefined;
    return {
      content: result,
      path: this.resolvePath(taskId, target, 'result'),
    };
  }
}
