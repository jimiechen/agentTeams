// src/actions/recover.ts - 恢复动作
// 三类失败的恢复函数
//
// [0603注释] 所有自动按钮点击逻辑已禁用（E2E 测试期间避免干扰 Trae IDE Agent）
// 恢复方式: 搜索 "0603注释" 取消对应 btn.click() 的注释即可

import createDebug from 'debug';
import { CDPClient } from '../cdp/client.js';
import type { WorkspaceLogger } from '../utils/workspace-logger.js';
import { isButtonAllowed, requiresConfirmation } from './button-whitelist.js';
import { recoveryRateLimiter } from '../utils/rate-limiter.js';

const debug = createDebug('mvp:recover');

export interface RecoveryResult {
  success: boolean;
  action: string;
  reason?: string;
}

export interface RecoveryOptions {
  taskId?: string;
  logger?: WorkspaceLogger;
}

/**
 * 恢复终端卡死
 * [0603注释] 点击"后台运行"或"取消"按钮 → 已禁用，仅记录日志
 */
export async function recoverTerminalHang(
  cdp: CDPClient,
  policy: 'background' | 'cancel' = 'background',
  options?: RecoveryOptions,
): Promise<RecoveryResult> {
  debug('Recovering terminal hang with policy: %s', policy);
  const startTime = Date.now();

  // 1. 按钮白名单检查
  const selector = '.icd-btn.icd-btn-tertiary';
  const whitelistCheck = isButtonAllowed(selector);
  if (!whitelistCheck.allowed) {
    debug('Button not in whitelist: %s', whitelistCheck.reason);
    options?.logger?.logRecoveryAudit({
      taskId: options?.taskId || 'unknown',
      action: 'click-stop',
      result: 'skipped',
      reason: whitelistCheck.reason || '不在白名单',
      durationMs: 0,
    });
    return { success: false, action: policy, reason: whitelistCheck.reason };
  }

  // 2. 速率限制检查
  const rateCheck = recoveryRateLimiter.checkLimit('recovery', 5, 3600000);
  if (!rateCheck.allowed) {
    debug('Rate limit exceeded: %s', rateCheck.reason);
    options?.logger?.logRecoveryAudit({
      taskId: options?.taskId || 'unknown',
      action: 'click-stop',
      result: 'skipped',
      reason: rateCheck.reason || '速率限制',
      durationMs: 0,
    });
    return { success: false, action: policy, reason: rateCheck.reason };
  }

  const selectorText = policy === 'background' ? '后台运行' : '取消';

  // [0603注释] 不再执行 btn.click()，仅检测按钮是否存在并记录日志
  const result = await cdp.evaluate<{
    found: boolean;
    visible: boolean;
    action: string;
    reason?: string;
  }>(`
    (() => {
      const buttons = document.querySelectorAll('.icd-btn.icd-btn-tertiary');
      const btn = Array.from(buttons).find(b =>
        b.textContent?.includes('${selectorText}')
      );

      if (!btn) {
        return { found: false, visible: false, action: '${policy}', reason: 'button-not-found' };
      }

      return {
        found: true,
        visible: btn.offsetParent !== null,
        action: '${policy}',
        reason: '[0603注释] 检测到终端超时按钮但点击已禁用',
      };
    })()
  `);

  // [0603注释] 日志保留，点击已禁用
  options?.logger?.logRecoveryAudit({
    taskId: options?.taskId || 'unknown',
    action: policy === 'background' ? 'click-stop' : 'send-esc',
    result: result.found ? 'detected-skipped' : 'not-found',
    reason: '[0603注释] 手动终止按钮(终端超时)点击已禁用',
    durationMs: Date.now() - startTime,
  });

  debug('[0603注释] Terminal hang detected but click disabled: %o', result);
  return { success: false, action: policy, reason: result.reason || '[0603注释] 手动终止按钮点击已禁用' };
}

/**
 * 恢复删除文件弹窗
 * [0603注释] 点击"保留"或"删除"按钮 → 已禁用，仅记录日志
 */
export async function recoverDeleteModal(
  cdp: CDPClient,
  policy: 'keep' | 'delete' = 'keep',
  options?: RecoveryOptions,
): Promise<RecoveryResult> {
  debug('Recovering delete modal with policy: %s', policy);
  const startTime = Date.now();

  const selector = policy === 'delete'
    ? '.icd-delete-files-command-card-v2-actions-delete'
    : '.icd-delete-files-command-card-v2-actions-cancel';

  // [0603注释] 仅检测弹窗存在，不执行点击
  const result = await cdp.evaluate<{
    found: boolean;
    action: string;
    reason?: string;
  }>(`
    (() => {
      const btn = document.querySelector('${selector}');
      if (!btn) {
        return { found: false, action: '${policy}', reason: 'modal-not-found' };
      }
      return {
        found: true,
        action: '${policy}',
        reason: '[0603注释] 检测到删除弹窗但点击已禁用',
      };
    })()
  `);

  options?.logger?.logRecoveryAudit({
    taskId: options?.taskId || 'unknown',
    action: policy === 'delete' ? 'click-delete' : 'click-retain',
    result: result.found ? 'detected-skipped' : 'not-found',
    reason: '[0603注释] 删除弹窗按钮点击已禁用',
    durationMs: Date.now() - startTime,
  });

  debug('[0603注释] Delete modal detected but click disabled: %o', result);
  return { success: false, action: policy, reason: result.reason || '[0603注释] 删除弹窗按钮点击已禁用' };
}

/**
 * 恢复覆盖文件弹窗
 * [0603注释] 点击"保留"或"覆盖"按钮 → 已禁用，仅记录日志
 */
export async function recoverOverwriteModal(
  cdp: CDPClient,
  policy: 'keep' | 'overwrite' = 'keep',
  options?: RecoveryOptions,
): Promise<RecoveryResult> {
  debug('Recovering overwrite modal with policy: %s', policy);
  const startTime = Date.now();

  const selector = policy === 'overwrite'
    ? '.icd-overwrite-files-command-card-v2-actions-overwrite'
    : '.icd-overwrite-files-command-card-v2-actions-cancel';

  // [0603注释] 仅检测弹窗存在，不执行点击
  const result = await cdp.evaluate<{
    found: boolean;
    action: string;
    reason?: string;
  }>(`
    (() => {
      const btn = document.querySelector('${selector}');
      if (!btn) {
        return { found: false, action: '${policy}', reason: 'modal-not-found' };
      }
      return {
        found: true,
        action: '${policy}',
        reason: '[0603注释] 检测到覆盖弹窗但点击已禁用',
      };
    })()
  `);

  options?.logger?.logRecoveryAudit({
    taskId: options?.taskId || 'unknown',
    action: policy === 'overwrite' ? 'click-overwrite' : 'click-keep',
    result: result.found ? 'detected-skipped' : 'not-found',
    reason: '[0603注释] 覆盖弹窗按钮点击已禁用',
    durationMs: Date.now() - startTime,
  });

  debug('[0603注释] Overwrite modal detected but click disabled: %o', result);
  return { success: false, action: policy, reason: result.reason || '[0603注释] 覆盖弹窗按钮点击已禁用' };
}

/**
 * 恢复模型停滞
 * 点击停止按钮让模型重新尝试（此功能保留启用，非手动终止场景）
 */
export async function recoverModelStalled(
  cdp: CDPClient,
  options?: RecoveryOptions,
): Promise<RecoveryResult> {
  debug('Recovering model stalled');
  const startTime = Date.now();

  // 先检查按钮状态
  const status = await cdp.evaluate<{
    isStop: boolean;
    found: boolean;
  }>(`
    (() => {
      const btn = document.querySelector('.chat-input-v2-send-button');
      const icon = btn?.querySelector('.codicon');
      return {
        isStop: (icon?.className || '').match(/stop/i) ? true : false,
        found: !!btn,
      };
    })()
  `);

  if (!status.found) {
    const result = { success: false, action: 'stop', reason: 'button-not-found' };
    options?.logger?.logRecoveryAudit({
      taskId: options?.taskId || 'unknown',
      action: 'click-stop',
      result: 'failed',
      reason: result.reason,
      durationMs: Date.now() - startTime,
    });
    return result;
  }

  if (!status.isStop) {
    const result = { success: false, action: 'stop', reason: 'not-in-stop-state' };
    options?.logger?.logRecoveryAudit({
      taskId: options?.taskId || 'unknown',
      action: 'click-stop',
      result: 'skipped',
      reason: result.reason,
      durationMs: Date.now() - startTime,
    });
    return result;
  }

  // 点击停止按钮（模型停滞恢复，非手动终止）
  const result = await cdp.evaluate<{
    success: boolean;
    action: string;
    reason?: string;
  }>(`
    (() => {
      const btn = document.querySelector('.chat-input-v2-send-button');
      if (!btn) {
        return { success: false, action: 'stop', reason: 'button-disappeared' };
      }

      try {
        btn.click();
        return { success: true, action: 'stop' };
      } catch (err) {
        return { success: false, action: 'stop', reason: err.message };
      }
    })()
  `);

  // 等待1秒验证按钮变为发送态
  if (result.success) {
    await new Promise(r => setTimeout(r, 1000));
    const verified = await cdp.evaluate<boolean>(`
      (() => {
        const btn = document.querySelector('.chat-input-v2-send-button');
        const icon = btn?.querySelector('.codicon');
        return (icon?.className || '').match(/ArrowUp/i) ? true : false;
      })()
    `);

    if (!verified) {
      debug('Model stalled recovery not verified');
      result.success = false;
      result.reason = 'not-verified';
    }
  }

  // 记录审计日志
  options?.logger?.logRecoveryAudit({
    taskId: options?.taskId || 'unknown',
    action: 'click-stop',
    result: result.success ? 'success' : 'failed',
    reason: result.reason || '执行成功',
    durationMs: Date.now() - startTime,
  });

  debug('Model stalled recovery result: %o', result);
  return result;
}

/**
 * 紧急回退：刷新页面
 * 极端情况下使用
 */
export async function emergencyReload(cdp: CDPClient): Promise<void> {
  debug('EMERGENCY: Reloading page');
  await cdp.evaluate<void>('location.reload()');
}

/**
 * 模拟 Ctrl+C
 * 给终端发送中断信号
 */
export async function sendCtrlC(cdp: CDPClient): Promise<void> {
  debug('Sending Ctrl+C to terminal');

  // 先找到终端textarea并focus
  await cdp.evaluate<void>(`
    (() => {
      const textarea = document.querySelector('.terminal textarea, [class*="terminal"] textarea');
      if (textarea) textarea.focus();
    })()
  `);

  // 发送 Ctrl+C
  await cdp.Input.dispatchKeyEvent({
    type: 'keyDown',
    modifiers: 2, // Ctrl
    key: 'c',
    code: 'KeyC',
  });

  await cdp.Input.dispatchKeyEvent({
    type: 'keyUp',
    modifiers: 2,
    key: 'c',
    code: 'KeyC',
  });
}
