// 诊断脚本 v3 - 逐步验证 PMCLI 智能体切换流程
import { CDPClient } from '../src/cdp/client.js';

async function main() {
  const cdp = CDPClient.getInstance();
  await cdp.connect();

  console.log('=== Step 1: 扫描所有智能体 ===');
  const agents = await cdp.evaluate(`
    (() => {
      const nameEls = document.querySelectorAll('.ai-agent-list-item-name');
      return Array.from(nameEls).map((el, i) => ({
        index: i,
        name: el.textContent?.trim() || '',
        containerId: el.closest('[id]')?.id || 'no-id',
        parentTag: el.parentElement?.tagName,
        parentCls: (el.parentElement?.className || '').toString().slice(0, 80),
        visible: el.offsetParent !== null,
      }));
    })()
  `);
  console.log(JSON.stringify(agents, null, 2));

  console.log('\n=== Step 2: 检查侧边栏可见性 ===');
  const sidebar = await cdp.evaluate(`
    (() => {
      const pane = document.getElementById('icube-modules-ai-custom-agent-list-pane-container');
      const btn = document.querySelector('.icube-switch-ai-sidebar-btn');
      return {
        paneExists: !!pane,
        paneVisible: pane ? pane.offsetParent !== null : false,
        paneDisplay: pane ? getComputedStyle(pane).display : 'N/A',
        btnExists: !!btn,
        btnVisible: btn ? btn.offsetParent !== null : false,
      };
    })()
  `);
  console.log(JSON.stringify(sidebar, null, 2));

  console.log('\n=== Step 3: 点击 PMCLI 智能体 ===');
  // 先找 PMCLI 的容器
  const pmcliAgent = agents.find(a => a.name === 'PMCLI');
  if (!pmcliAgent) {
    console.error('PMCLI agent NOT found!');
    return;
  }

  console.log(`Target: id=${pmcliAgent.containerId}, visible=${pmcliAgent.visible}`);

  const clickResult = await cdp.evaluate(`
    (() => {
      const el = document.getElementById('${pmcliAgent.containerId}');
      if (!el) return { success: false, error: 'element not found' };

      // 记录点击前的状态
      const rect = el.getBoundingClientRect();
      
      el.click();

      return {
        success: true,
        clickedId: '${pmcliAgent.containerId}',
        rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
        visible: el.offsetParent !== null,
      };
    })()
  `);
  console.log(JSON.stringify(clickResult, null, 2));

  // 等待切换
  await new Promise(r => setTimeout(r, 2500));

  console.log('\n=== Step 4: 点击后验证当前活跃输入框 ===');
  const inputAfter = await cdp.evaluate(`
    (() => {
      const input = document.querySelector('.chat-input-v2-input-box-editable');
      if (!input) return { found: false };
      
      // 检查当前聊天面板的标题/上下文
      const chatPanel = input.closest('[class*="chat"]');
      const panelTitle = chatPanel ? (chatPanel.querySelector('[class*="title"], [class*="header"]')?.textContent?.trim() || 'no-title') : 'no-panel';
      
      return {
        found: true,
        visible: input.offsetParent !== null,
        text: (input.textContent || '').trim().slice(0, 50),
        panelTitle,
        panelCls: chatPanel ? (chatPanel.className || '').toString().slice(0, 100) : 'none',
      };
    })()
  `);
  console.log(JSON.stringify(inputAfter, null, 2));

  console.log('\n=== Step 5: 检测当前聊天区域内容（确认是否在 PMCLI 聊天中） ===');
  const chatContext = await cdp.evaluate(`
    (() => {
      // 查找所有聊天 turn
      const turns = document.querySelectorAll('.chat-turn, [class*="chat-turn"]');
      const lastTurn = turns[turns.length - 1];
      
      // 查找活动标签页
      const tabs = document.querySelectorAll('.tab.active, .tab.selected, [class*="tab"][class*="active"], [class*="tab"][class*="selected"]');
      const activeTabs = Array.from(tabs).map(t => ({
        cls: (t.className || '').toString().slice(0, 80),
        text: (t.textContent || '').trim().slice(0, 50),
      }));

      return {
        turnCount: turns.length,
        lastTurnText: lastTurn ? (lastTurn.textContent || '').trim().slice(0, 100) : 'none',
        activeTabCount: activeTabs.length,
        activeTabs,
      };
    })()
  `);
  console.log(JSON.stringify(chatContext, null, 2));
}

main().catch(console.error);
