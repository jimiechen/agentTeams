import { AampOverImapTransport } from './aamp-imap.transport.js';
import { AampMeshmailTransport } from './aamp-meshmail.transport.js';

export type AampTransport = AampOverImapTransport | AampMeshmailTransport;

/**
 * AAMP Transport 工厂
 * 根据 AAMP_BACKEND 环境变量创建对应后端
 */
export function createAampTransport(): AampTransport | null {
  const backend = process.env.AAMP_BACKEND ?? 'imap';

  if (backend === 'meshmail') {
    const baseUrl = process.env.AAMP_MESHMAIL_BASE_URL;
    const email = process.env.AAMP_MESHMAIL_EMAIL;
    const smtpPassword = process.env.AAMP_MESHMAIL_SMTP_PASSWORD;
    const token = process.env.AAMP_MESHMAIL_TOKEN;

    if (!baseUrl || !email || !smtpPassword || !token) {
      console.warn('[aamp-factory] Missing meshmail config, skipping AAMP inbound');
      return null;
    }

    return new AampMeshmailTransport({
      baseUrl,
      email,
      smtpPassword,
      token,
      pollIntervalMs: 5000,
    });
  }

  // 默认 imap 模式
  const host = process.env.AAMP_IMAP_HOST;
  if (!host) {
    console.warn('[aamp-factory] AAMP_IMAP_HOST not set, skipping AAMP inbound');
    return null;
  }

  return new AampOverImapTransport({
    host,
    port: Number(process.env.AAMP_IMAP_PORT ?? 993),
    secure: process.env.AAMP_IMAP_SECURE !== 'false',
    user: process.env.AAMP_EMAIL || '',
    pass: process.env.AAMP_PASSWORD || '',
  });
}

/**
 * AAMP Outbound 工厂
 */
export function createAampOutbound(emitter: any): { start?: () => void } | null {
  const backend = process.env.AAMP_BACKEND ?? 'imap';

  if (backend === 'meshmail') {
    const baseUrl = process.env.AAMP_MESHMAIL_BASE_URL;
    const email = process.env.AAMP_MESHMAIL_EMAIL;
    const token = process.env.AAMP_MESHMAIL_TOKEN;

    if (!baseUrl || !email || !token) {
      console.warn('[aamp-factory] Missing meshmail config, skipping AAMP outbound');
      return null;
    }

    // 动态导入避免循环依赖
    const { AampMeshmailOutbound } = require('../outbound/aamp-meshmail.outbound.js');
    new AampMeshmailOutbound(emitter, { baseUrl, email, token });
    return { start: () => {} };
  }

  // 默认 imap/smtp 模式
  const smtpHost = process.env.AAMP_SMTP_HOST;
  if (!smtpHost) {
    console.warn('[aamp-factory] AAMP_SMTP_HOST not set, skipping AAMP outbound');
    return null;
  }

  const { AampOutbound } = require('../outbound/aamp.outbound.js');
  new AampOutbound(emitter, {
    host: smtpHost,
    port: Number(process.env.AAMP_SMTP_PORT || 587),
    secure: process.env.AAMP_SMTP_SECURE === 'true',
    user: process.env.AAMP_EMAIL || '',
    pass: process.env.AAMP_PASSWORD || '',
  });
  return { start: () => {} };
}
