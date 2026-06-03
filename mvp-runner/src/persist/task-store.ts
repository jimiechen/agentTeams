import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import { TaskRequest, TaskTarget, TaskSource } from '../core/types.js';

export interface PersistedTask {
  taskId: string;
  source: TaskSource;
  target: TaskTarget;
  prompt: string;
  priority: string;
  originJson: string;
  rawHeadersJson?: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'recovered';
  resultDocToken?: string;
  resultDocUrl?: string;
  resultMarkdown?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export class TaskStore {
  private db?: Database<sqlite3.Database>;
  private dbPath: string;

  constructor(dbPath = './data/tasks.db') {
    this.dbPath = dbPath;
  }

  async init(): Promise<void> {
    this.db = await open({
      filename: this.dbPath,
      driver: sqlite3.Database,
    });

    await this.db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        task_id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        target TEXT NOT NULL,
        prompt TEXT NOT NULL,
        priority TEXT NOT NULL,
        origin_json TEXT NOT NULL,
        raw_headers_json TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        result_doc_token TEXT,
        result_doc_url TEXT,
        result_markdown TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
      CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at);
      CREATE INDEX IF NOT EXISTS idx_tasks_target ON tasks(target);
    `);

    try {
      const columns = await this.db.all<{ name: string }[]>('PRAGMA table_info(tasks)');
      const hasMarkdown = columns.some(c => c.name === 'result_markdown');
      if (!hasMarkdown) {
        await this.db.exec('ALTER TABLE tasks ADD COLUMN result_markdown TEXT');
      }
    } catch {
      // ignore: column may already exist
    }
  }

  async saveTask(req: TaskRequest): Promise<void> {
    if (!this.db) throw new Error('TaskStore not initialized');

    const now = new Date().toISOString();
    await this.db.run(
      `INSERT OR REPLACE INTO tasks (
        task_id, source, target, prompt, priority,
        origin_json, raw_headers_json, status,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      req.taskId,
      req.source,
      req.target,
      req.prompt,
      req.priority,
      JSON.stringify(req.origin),
      req.rawHeaders ? JSON.stringify(req.rawHeaders) : null,
      'pending',
      now,
      now
    );
  }

  async markRunning(taskId: string): Promise<void> {
    if (!this.db) throw new Error('TaskStore not initialized');
    await this.db.run(
      `UPDATE tasks SET status = ?, updated_at = ? WHERE task_id = ?`,
      'running',
      new Date().toISOString(),
      taskId
    );
  }

  async markCompleted(taskId: string, resultDocToken: string, resultDocUrl: string, resultMarkdown?: string): Promise<void> {
    if (!this.db) throw new Error('TaskStore not initialized');
    const now = new Date().toISOString();
    await this.db.run(
      `UPDATE tasks SET status = ?, result_doc_token = ?, result_doc_url = ?, result_markdown = ?, completed_at = ?, updated_at = ? WHERE task_id = ?`,
      'completed',
      resultDocToken ?? null,
      resultDocUrl ?? null,
      resultMarkdown ?? null,
      now,
      now,
      taskId
    );
  }

  async markFailed(taskId: string, error: string): Promise<void> {
    if (!this.db) throw new Error('TaskStore not initialized');
    const now = new Date().toISOString();
    await this.db.run(
      `UPDATE tasks SET status = ?, error = ?, completed_at = ?, updated_at = ? WHERE task_id = ?`,
      'failed',
      error,
      now,
      now,
      taskId
    );
  }

  async markRecovered(taskId: string): Promise<void> {
    if (!this.db) throw new Error('TaskStore not initialized');
    await this.db.run(
      `UPDATE tasks SET status = ?, updated_at = ? WHERE task_id = ?`,
      'recovered',
      new Date().toISOString(),
      taskId
    );
  }

  async getTask(taskId: string): Promise<PersistedTask | undefined> {
    if (!this.db) throw new Error('TaskStore not initialized');
    const row = await this.db.get<any>(`SELECT * FROM tasks WHERE task_id = ?`, taskId);
    if (!row) return undefined;
    return this.rowToTask(row);
  }

  async getPendingTasks(): Promise<PersistedTask[]> {
    if (!this.db) throw new Error('TaskStore not initialized');
    const rows = await this.db.all<any[]>(`SELECT * FROM tasks WHERE status = 'pending' ORDER BY created_at ASC`);
    return rows.map((r) => this.rowToTask(r));
  }

  async getRunningTasks(): Promise<PersistedTask[]> {
    if (!this.db) throw new Error('TaskStore not initialized');
    const rows = await this.db.all<any[]>(`SELECT * FROM tasks WHERE status = 'running' ORDER BY created_at ASC`);
    return rows.map((r) => this.rowToTask(r));
  }

  async getRecentTasks(limit = 100): Promise<PersistedTask[]> {
    if (!this.db) throw new Error('TaskStore not initialized');
    const rows = await this.db.all<any[]>(
      `SELECT * FROM tasks ORDER BY created_at DESC LIMIT ?`,
      limit
    );
    return rows.map((r) => this.rowToTask(r));
  }

  async isDuplicate(taskId: string): Promise<boolean> {
    if (!this.db) throw new Error('TaskStore not initialized');
    const row = await this.db.get<{ count: number }>(
      `SELECT COUNT(*) as count FROM tasks WHERE task_id = ?`,
      taskId
    );
    return (row?.count ?? 0) > 0;
  }

  async close(): Promise<void> {
    await this.db?.close();
  }

  private rowToTask(row: any): PersistedTask {
    return {
      taskId: row.task_id,
      source: row.source,
      target: row.target,
      prompt: row.prompt,
      priority: row.priority,
      originJson: row.origin_json,
      rawHeadersJson: row.raw_headers_json,
      status: row.status,
      resultDocToken: row.result_doc_token,
      resultDocUrl: row.result_doc_url,
      resultMarkdown: row.result_markdown,
      error: row.error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      completedAt: row.completed_at,
    };
  }

  async get(taskId: string): Promise<PersistedTask | undefined> {
    return this.getTask(taskId);
  }
}
