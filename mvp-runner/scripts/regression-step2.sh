#!/bin/bash
# 用途：Step 2 双任务并发回归测试触发器
#       T+0  发 PMCLI 长任务
#       T+5s 发 DEVCLI 干扰任务
#       通过 chat-mutex 自然排队，验证任务隔离

set -euo pipefail
cd "$(dirname "$0")/.."

PROMPT_LONG="${PROMPT_LONG:-写一份 500 字的 PRD 摘要，主题是任务隔离漏洞修复，包含背景/方案/验收三段，每段 150 字以上}"
PROMPT_SHORT="${PROMPT_SHORT:-现在几点}"

LOG_DIR="comms/reports/regression-auto/step2/$(date +%Y%m%dT%H%M%S)"
mkdir -p "$LOG_DIR"

echo "=== T+0 sending PMCLI long task ===" | tee -a "$LOG_DIR/run.log"
npx tsx scripts/send-lark-msg.ts PMCLI "$PROMPT_LONG" 2>&1 | tee -a "$LOG_DIR/run.log"

echo "=== sleeping 5s ===" | tee -a "$LOG_DIR/run.log"
sleep 5

echo "=== T+5s sending DEVCLI interrupt ===" | tee -a "$LOG_DIR/run.log"
npx tsx scripts/send-lark-msg.ts DEVCLI "$PROMPT_SHORT" 2>&1 | tee -a "$LOG_DIR/run.log"

echo "=== both messages sent, log at $LOG_DIR/run.log ===" | tee -a "$LOG_DIR/run.log"
