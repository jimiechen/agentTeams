// src/actions/switch-task.ts - 切换到指定智能体（Agent）
//
// Trae IDE 架构：左侧有 AI 侧边栏面板，包含自定义智能体列表。
// 切换任务 = 展开侧边栏 → 点击目标智能体 → 验证面板切换
//
// DOM 结构（2026-06-03 CDP 探测确认）：
//   .icube-switch-ai-sidebar-btn              ← 侧边栏展开/折叠按钮
//   #icube-modules-ai-custom-agent-list-pane-container  ← 智能体列表容器
//     #custom_xxx (每个智能体容器)
//       .ai-agent-list-item-name = "PMCLI"   ← 智能体名称

import createDebug from 'debug';
import { CDPClient } from '../cdp/client.js';
import { TaskSwitchError } from '../errors.js';

const debug = createDebug('mvp:action:switch');

/** 扫描所有可用智能体 */
async function scanAgents(cdp: CDPClient): Promise<Array<{ id: string; name: string; index: number }>> {
  return await cdp.evaluate(`
    (() => {
      const nameEls = document.querySelectorAll('.ai-agent-list-item-name');
      const agents = [];
      nameEls.forEach((el, i) => {
        const name = el.textContent?.trim() || '';
        const container = el.closest('[id^="custom_"]') || el.parentElement;
        agents.push({
          id: container?.id || \`agent-\${i}\`,
          name,
          index: i,
        });
      });
      return agents;
    })()
  `);
}

/**
 * 确保 AI 侧边栏已展开
 * 如果侧边栏不可见，点击展开按钮
 */
async function ensureSidebarVisible(cdp: CDPClient): Promise<void> {
  const info = await cdp.evaluate(`
    (() => {
      const pane = document.getElementById('icube-modules-ai-custom-agent-list-pane-container');
      const btn = document.querySelector('.icube-switch-ai-sidebar-btn');
      return {
        paneExists: !!pane,
        paneVisible: pane ? (pane.offsetParent !== null && getComputedStyle(pane).display !== 'none') : false,
        btnExists: !!btn,
        btnVisible: btn ? btn.offsetParent !== null : false,
      };
    })()
  `);

  debug('Sidebar state: %o', info);

  // 如果面板存在但不可见，且按钮可用 → 点击展开
  if (info.paneExists && !info.paneVisible && info.btnExists && info.btnVisible) {
    debug('AI sidebar not visible, clicking toggle button...');
    await cdp.evaluate(`
      (() => {
        const btn = document.querySelector('.icube-switch-ai-sidebar-btn');
        if (btn) { btn.click(); return true; }
        return false;
      })()
    `);
    // 等待动画完成
    await sleep(1500);
    debug('Sidebar toggled');
  } else if (!info.paneExists) {
    debug('WARNING: Agent list pane not found in DOM');
  }
}

/**
 * 通过名称切换到指定智能体
 * @param cdp CDP 客户端
 * @param agentName 目标智能体名称（如 'PMCLI', 'DEVCI'）
 */
export async function switchTask(cdp: CDPClient, slot: number | string): Promise<void> {
  const targetName = typeof slot === 'string' ? slot : String(slot);
  debug(`Switching to agent: "${targetName}"`);

  // ① 确保侧边栏可见
  await ensureSidebarVisible(cdp);

  // ② 扫描当前智能体列表
  const agents = await scanAgents(cdp);
  debug(`Found ${agents.length} agents: ${agents.map(a => a.name).join(', ')}`);

  if (agents.length === 0) {
    throw new TaskSwitchError(slot, 'No agents found. Sidebar may be collapsed.');
  }

  // ③ 查找目标智能体（精确匹配 → 大小写不敏感 → 包含匹配）
  let target = agents.find(a => a.name === targetName)
    || agents.find(a => a.name.toLowerCase() === targetName.toLowerCase())
    || agents.find(a => a.name.toLowerCase().includes(targetName.toLowerCase()));

  if (!target && typeof slot === 'number' && slot < agents.length) {
    target = agents[slot];
  }

  if (!target) {
    throw new TaskSwitchError(
      slot,
      `Agent "${targetName}" not found. Available: [${agents.map(a => a.name).join(', ')}]`
    );
  }

  debug(`Target agent: [${target.index}] ${target.name} (domId=${target.id})`);

  // ④ 点击目标智能体
  const clickResult = await cdp.evaluate(`
    (() => {
      let el = null;

      // 优先通过 DOM ID 查找
      if ('${target.id}'.startsWith('custom_')) {
        el = document.getElementById('${target.id}');
      }

      // 回退: 通过名称查找
      if (!el) {
        const names = document.querySelectorAll('.ai-agent-list-item-name');
        for (const n of names) {
          if (n.textContent?.trim() === '${target.name}') {
            el = n.closest('[id]') || n.parentElement;
            break;
          }
        }
      }

      if (!el) return { success: false, error: 'element not found' };

      const rect = el.getBoundingClientRect();
      el.click();

      return {
        success: true,
        clickedId: el.id || 'unknown',
        clickedName: '${target.name}',
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
      };
    })()
  `);

  if (!clickResult.success) {
    throw new TaskSwitchError(slot, `Click failed: ${clickResult.error}`);
  }

  debug(`Clicked agent "${clickResult.clickedName}" (id=${clickResult.clickedId}), rect=%o`, clickResult.rect);

  // ⑤ 等待面板切换 + 渲染
  await sleep(2500);

  // ⑥ 验证: 确认聊天输入框就绪
  const verify = await cdp.evaluate(`
    (() => {
      const input = document.querySelector('.chat-input-v2-input-box-editable');
      return {
        inputFound: !!input,
        inputVisible: input ? input.offsetParent !== null : false,
      };
    })()
  `);

  if (!verify.inputFound || !verify.inputVisible) {
    debug('WARNING: Chat input box not visible after switch, may need more time');
    // 再等一下
    await sleep(2000);
  }

  debug(`Switched to agent "${targetName}" successfully (input visible=${verify.inputVisible})`);
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
