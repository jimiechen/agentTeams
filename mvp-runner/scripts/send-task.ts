#!/usr/bin/env tsx
/**
 * 任务触发脚本：不依赖 aamp-cli，直接通过 SMTP/JMAP 发送 AAMP 任务邮件
 * 用法:
 *   npx tsx scripts/send-task.ts --to pmcli-bot@meshmail.ai --prompt "写 hello world"
 *   npx tsx scripts/send-task.ts --to pmcli-bot@meshmail.ai --prompt-doc doc_xxx
 *   npx tsx scripts/send-task.ts --to pmcli-bot@meshmail.ai --prompt-file ./task.md
 */
import nodemailer from 'nodemailer';
import { readFileSync } from 'node:fs';
import { v4 as uuidv4 } from 'uuid';

const args = process.argv.slice(2);

function getArg(name: string): string | undefined {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function hasFlag(name: string): boolean {
  return args.includes(name);
}

async function sendViaSmtp(opts: {
  to: string;
  subject: string;
  body: string;
  headers: Record<string, string>;
}) {
  const host = process.env.AAMP_SMTP_HOST || process.env.AAMP_MESHMAIL_BASE_URL?.replace(/^https?:\/\//, '');
  const port = Number(process.env.AAMP_SMTP_PORT || 587);
  const secure = process.env.AAMP_SMTP_SECURE === 'true';
  const user = process.env.AAMP_EMAIL || process.env.AAMP_MESHMAIL_EMAIL || '';
  const pass = process.env.AAMP_PASSWORD || process.env.AAMP_MESHMAIL_SMTP_PASSWORD || '';

  if (!host || !user || !pass) {
    throw new Error('Missing SMTP config. Set AAMP_SMTP_HOST + AAMP_EMAIL + AAMP_PASSWORD (or meshmail equivalents)');
  }

  const transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass } });

  await transporter.sendMail({
    from: user,
    to: opts.to,
    subject: opts.subject,
    text: opts.body,
    headers: opts.headers,
  });

  console.log('[send-task] SMTP sent to', opts.to);
}

async function sendViaMeshmail(opts: {
  to: string;
  subject: string;
  body: string;
  headers: Record<string, string>;
}) {
  const baseUrl = process.env.AAMP_MESHMAIL_BASE_URL;
  const token = process.env.AAMP_MESHMAIL_TOKEN;

  if (!baseUrl || !token) {
    throw new Error('Missing meshmail config. Set AAMP_MESHMAIL_BASE_URL + AAMP_MESHMAIL_TOKEN');
  }

  const resp = await fetch(`${baseUrl}/jmap/api`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Basic ${token}`,
    },
    body: JSON.stringify({
      method: 'Message/send',
      params: {
        from: process.env.AAMP_MESHMAIL_EMAIL,
        to: [opts.to],
        subject: opts.subject,
        body: opts.body,
        headers: opts.headers,
      },
    }),
  });

  if (!resp.ok) {
    throw new Error(`JMAP send failed: ${resp.status} ${resp.statusText}`);
  }

  console.log('[send-task] Meshmail sent to', opts.to);
}

async function main() {
  const to = getArg('--to');
  const prompt = getArg('--prompt');
  const promptDoc = getArg('--prompt-doc');
  const promptFile = getArg('--prompt-file');
  const target = getArg('--target') || 'PMCLI';
  const priority = getArg('--priority') || 'normal';

  if (!to) {
    console.error('Usage: npx tsx scripts/send-task.ts --to <email> [--prompt <text> | --prompt-doc <token> | --prompt-file <path>] [--target PMCLI|DEVCLI|QuantBot] [--priority normal|high|urgent]');
    process.exit(1);
  }

  // 获取 prompt 内容
  let body = prompt || '';
  if (promptFile) {
    body = readFileSync(promptFile, 'utf-8');
  }

  const taskId = uuidv4();
  const headers: Record<string, string> = {
    'X-AAMP-Version': '1.1',
    'X-AAMP-Intent': 'task.dispatch',
    'X-AAMP-TaskId': taskId,
    'X-AAMP-Priority': priority,
    'X-AAMP-Target': target,
  };

  if (promptDoc) {
    headers['X-AAMP-PromptDocToken'] = promptDoc;
  }

  const backend = process.env.AAMP_BACKEND ?? 'imap';

  if (backend === 'meshmail') {
    await sendViaMeshmail({ to, subject: `Task: ${taskId}`, body, headers });
  } else {
    await sendViaSmtp({ to, subject: `Task: ${taskId}`, body, headers });
  }

  console.log('[send-task] Task dispatched:', taskId);
  console.log('[send-task] Backend:', backend);
  console.log('[send-task] Target:', target);
  console.log('[send-task] To:', to);
  if (promptDoc) console.log('[send-task] PromptDoc:', promptDoc);
}

main().catch((err) => {
  console.error('❌ Failed:', err.message);
  process.exit(1);
});
