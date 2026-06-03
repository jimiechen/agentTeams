import http from 'node:http';
import { HealthChecker } from './check.js';
import type { TaskRequest } from '../core/types.js';

export class HealthHttpServer {
  private server?: http.Server;

  constructor(
    private checker: HealthChecker,
    private port = 8080,
    private dispatchFn?: (req: TaskRequest) => Promise<void>
  ) {}

  start(): void {
    this.server = http.createServer(async (req, res) => {
      const url = req.url ?? '';

      if (url === '/health') {
        const status = await this.checker.check();
        const code = status.overall === 'healthy' ? 200 : status.overall === 'degraded' ? 200 : 503;
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(status, null, 2));
        return;
      }

      if (url === '/api/inject' && req.method === 'POST') {
        await this.handleInject(req, res);
        return;
      }

      res.writeHead(404);
      res.end('Not Found');
    });

    this.server.listen(this.port, () => {
      console.log(`[health] HTTP server listening on :${this.port}`);
    });
  }

  private async handleInject(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      const body = await this.readBody(req);
      const parsed = JSON.parse(body);

      const target = parsed.target;
      const prompt = parsed.prompt;
      const taskId = parsed.taskId;

      if (!target || !prompt || !taskId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing required fields: target, prompt, taskId' }));
        return;
      }

      const taskReq: TaskRequest = {
        taskId,
        source: 'http',
        target,
        prompt,
        priority: 'normal',
        origin: {},
      };

      if (!this.dispatchFn) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Dispatch function not configured' }));
        return;
      }

      await this.dispatchFn(taskReq);

      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        taskId,
        target,
        message: 'Task accepted',
      }));
    } catch (err: any) {
      console.error('[inject] Error:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
      req.on('error', reject);
    });
  }

  stop(): void {
    this.server?.close();
  }
}
