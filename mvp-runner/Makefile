# ============================================================
# mvp-runner Makefile
# 一站式启停 / 测试 / POC / 运维入口
# 用法：make help
# ============================================================

.DEFAULT_GOAL := help

# ---------- 全局变量 ----------
NODE_BIN     := node
NPM_BIN      := npm
NPX_BIN      := npx
TSX_BIN      := npx tsx
PROJECT_NAME := mvp-runner

CDP_HOST     ?= localhost
CDP_PORT     ?= 9222
HEALTH_PORT  ?= 8080
TASK_DB_PATH ?= ./data/tasks.db

ENV_FILE     := .env
ENV_EXAMPLE  := .env.example

# ---------- 颜色输出 ----------
COLOR_RESET  := \033[0m
COLOR_TITLE  := \033[1;36m
COLOR_OK     := \033[1;32m
COLOR_WARN   := \033[1;33m
COLOR_ERR    := \033[1;31m
COLOR_DIM    := \033[2m

# ============================================================
# help - 自动从注释提取所有指令
# ============================================================

.PHONY: help
help:  ## [元命令] 显示所有可用命令（按分组）
	@echo ""
	@echo "$(COLOR_TITLE)mvp-runner - one-click start/stop/test/ops$(COLOR_RESET)"
	@echo ""
	@awk 'BEGIN {FS = ":.*?## "} \
		/^[a-zA-Z0-9_-]+:.*?## / { \
			split($$2, parts, "] "); \
			group = parts[1]; sub(/^\[/, "", group); \
			desc = parts[2]; \
			printf "%-30s %-12s %s\n", $$1, "["group"]", desc \
		}' $(MAKEFILE_LIST) | sort -k2,2
	@echo ""
	@echo "$(COLOR_DIM)example: make dev | make poc-meshmail | make smoke$(COLOR_RESET)"
	@echo ""

# ============================================================
# 环境与依赖
# ============================================================

.PHONY: install
install:  ## [环境] 安装 npm 依赖
	@echo "$(COLOR_TITLE)>> install dependencies...$(COLOR_RESET)"
	$(NPM_BIN) install

.PHONY: env-check
env-check:  ## [环境] 检查 .env 与 Node 版本
	@if [ ! -f $(ENV_FILE) ]; then \
		echo "$(COLOR_ERR)[X] missing $(ENV_FILE)$(COLOR_RESET)"; \
		echo "$(COLOR_WARN)please run: make env-init$(COLOR_RESET)"; \
		exit 1; \
	fi
	@echo "$(COLOR_OK)[OK] $(ENV_FILE) exists$(COLOR_RESET)"
	@$(NODE_BIN) -e "const v=process.version.slice(1).split('.')[0];if(v<18){console.log('[X] Node version too low ('+v+'), need >= 18');process.exit(1)}else{console.log('[OK] Node '+process.version+' version check passed')}"
	@echo "$(COLOR_OK)[OK] env check passed$(COLOR_RESET)"

.PHONY: env-init
env-init:  ## [环境] 从 .env.example 初始化 .env
	@if [ -f $(ENV_FILE) ]; then \
		echo "$(COLOR_WARN)[!] $(ENV_FILE) already exists, skip$(COLOR_RESET)"; \
	else \
		cp $(ENV_EXAMPLE) $(ENV_FILE); \
		echo "$(COLOR_OK)[OK] created $(ENV_FILE), please fill credentials$(COLOR_RESET)"; \
	fi

.PHONY: env-print
env-print:  ## [环境] 打印关键环境变量（脱敏）
	@echo "AAMP_BACKEND       = $${AAMP_BACKEND:-not set}"
	@echo "AAMP_EMAIL         = $${AAMP_EMAIL:-not set}"
	@echo "LARK_APP_ID        = $${LARK_APP_ID:-not set}"
	@echo "DOCSTORE_FOLDER    = $${DOCSTORE_FOLDER_TOKEN:-not set}"
	@echo "CDP_PORT           = $(CDP_PORT)"
	@echo "HEALTH_PORT        = $(HEALTH_PORT)"

# ============================================================
# 启动 - 主服务
# ============================================================

.PHONY: dev
dev: env-check  ## [启动] 开发模式（仅本地，跳过 AAMP）
	@echo "$(COLOR_TITLE)>> start dev mode...$(COLOR_RESET)"
	AAMP_BACKEND=disabled $(TSX_BIN) src/index.ts

.PHONY: start
start: env-check cdp-check  ## [启动] 完整生产模式（AAMP + Lark + CDP）
	@echo "$(COLOR_TITLE)>> start mvp-runner...$(COLOR_RESET)"
	$(TSX_BIN) src/index.ts

.PHONY: start-lark-only
start-lark-only: env-check cdp-check  ## [启动] 仅启用飞书 IM 入口（关 AAMP）
	@echo "$(COLOR_TITLE)>> start (Lark Only)...$(COLOR_RESET)"
	AAMP_BACKEND=disabled $(TSX_BIN) src/index.ts

.PHONY: start-aamp-only
start-aamp-only: env-check cdp-check  ## [启动] 仅启用 AAMP 入口（关飞书 IM）
	@echo "$(COLOR_TITLE)>> start (AAMP Only)...$(COLOR_RESET)"
	LARK_DISABLED=true $(TSX_BIN) src/index.ts

.PHONY: stop
stop:  ## [启动] 停止所有 mvp-runner 进程
	@echo "$(COLOR_WARN)>> stop mvp-runner...$(COLOR_RESET)"
	-taskkill /F /IM "node.exe" /FI "WINDOWTITLE eq tsx*" 2>/dev/null || true
	@echo "$(COLOR_OK)[OK] stopped$(COLOR_RESET)"

.PHONY: restart
restart: stop start  ## [启动] 重启完整服务

# ============================================================
# CDP / Trae IDE
# ============================================================

.PHONY: cdp-check
cdp-check:  ## [CDP] 检查 Chrome DevTools 端口是否可用
	@curl -s http://$(CDP_HOST):$(CDP_PORT)/json/version > /dev/null 2>&1; \
	if [ $$? -ne 0 ]; then \
		echo "$(COLOR_ERR)[X] CDP not running (port $(CDP_PORT))$(COLOR_RESET)"; \
		echo "$(COLOR_WARN)please start Trae IDE with --remote-debugging-port=$(CDP_PORT)$(COLOR_RESET)"; \
		exit 1; \
	fi
	@echo "$(COLOR_OK)[OK] CDP connected$(COLOR_RESET)"

.PHONY: cdp-targets
cdp-targets:  ## [CDP] 列出所有 CDP target（Trae 标签页）
	@curl -s http://$(CDP_HOST):$(CDP_PORT)/json/list | \
		$(NODE_BIN) -e "JSON.parse(require('fs').readFileSync(0)).forEach(t => console.log(t.title, '|', t.url))"

# ============================================================
# AAMP POC（阶段二验证）
# ============================================================

.PHONY: poc-meshmail
poc-meshmail:  ## [POC] meshmail.ai 自环路测试（发自己 -> 收自己）
	@echo "$(COLOR_TITLE)>> start meshmail self-loopback POC...$(COLOR_RESET)"
	$(TSX_BIN) scripts/poc/meshmail-loopback.ts

.PHONY: poc-imap
poc-imap:  ## [POC] 通用 IMAP/SMTP 连接测试（飞书企业邮箱）
	$(TSX_BIN) scripts/poc/imap-smtp-check.ts

.PHONY: poc-pingpong
poc-pingpong:  ## [POC] 双邮箱 ping-pong（dispatch -> ack -> result）
	$(TSX_BIN) scripts/poc/aamp-pingpong.ts

# ============================================================
# 任务派发（开发触发器）
# ============================================================

.PHONY: send-task
send-task:  ## [任务] 发送任务到 PMCLI（用法：make send-task PROMPT="..."）
	@if [ -z "$(PROMPT)" ]; then \
		echo "$(COLOR_ERR)[X] usage: make send-task PROMPT=\"hello world\"$(COLOR_RESET)"; \
		exit 1; \
	fi
	$(TSX_BIN) scripts/send-task.ts --target PMCLI --prompt "$(PROMPT)"

.PHONY: send-task-doc
send-task-doc:  ## [任务] 通过 prompt.md 派发任务（用法：DOC_TOKEN=xxx make send-task-doc）
	@if [ -z "$(DOC_TOKEN)" ]; then \
		echo "$(COLOR_ERR)[X] usage: DOC_TOKEN=doc_xxx make send-task-doc$(COLOR_RESET)"; \
		exit 1; \
	fi
	$(TSX_BIN) scripts/send-task.ts --target PMCLI --prompt-doc $(DOC_TOKEN)

.PHONY: inject
inject:  ## [任务] HTTP 调试注入（用法：make inject PROMPT="..."）
	@curl -X POST http://localhost:3001/api/inject \
		-H "Content-Type: application/json" \
		-d '{"target":"PMCLI","prompt":"$(PROMPT)"}'

# ============================================================
# 测试与冒烟
# ============================================================

.PHONY: test
test:  ## [测试] 跑全部单元测试
	$(NPM_BIN) test

.PHONY: test-watch
test-watch:  ## [测试] 监听模式（开发时用）
	$(NPM_BIN) test -- --watch

.PHONY: smoke
smoke:  ## [测试] 端到端冒烟测试（启动 + 发任务 + 验回执）
	@echo "$(COLOR_TITLE)>> run smoke test...$(COLOR_RESET)"
	$(TSX_BIN) scripts/smoke/e2e.ts

.PHONY: lint
lint:  ## [测试] ESLint 全量检查
	$(NPM_BIN) run lint

.PHONY: typecheck
typecheck:  ## [测试] TypeScript 类型检查（不编译）
	$(NPX_BIN) tsc --noEmit

# ============================================================
# 健康检查与监控
# ============================================================

.PHONY: health
health:  ## [运维] 调用 /health 接口查看服务状态
	@curl -s http://localhost:$(HEALTH_PORT)/health | $(NODE_BIN) -e \
		"console.log(JSON.stringify(JSON.parse(require('fs').readFileSync(0)), null, 2))"

.PHONY: logs
logs:  ## [运维] 查看 mvp-runner 实时日志（PM2 模式）
	@if command -v pm2 >/dev/null 2>&1; then \
		pm2 logs $(PROJECT_NAME) --lines 100; \
	else \
		if [ -f logs/mvp-runner.log ]; then \
			tail -f logs/mvp-runner.log; \
		else \
			echo "log file not found: logs/mvp-runner.log"; \
		fi \
	fi

.PHONY: db-stats
db-stats:  ## [运维] 查看 SQLite 任务统计
	@$(NODE_BIN) -e "const sqlite3 = require('sqlite3').verbose(); const db = new sqlite3.Database('$(TASK_DB_PATH)'); db.all('SELECT status, COUNT(*) as cnt FROM tasks GROUP BY status', (err, rows) => { if(err) { console.error(err); } else { console.table(rows); } db.close(); });"

# ============================================================
# 数据与清理
# ============================================================

.PHONY: db-reset
db-reset:  ## [运维] 重置 SQLite 任务库（危险）
	@echo "$(COLOR_WARN)[!] will delete $(TASK_DB_PATH)$(COLOR_RESET)"
	@read -p "confirm (y/N): " ans && [ "$$ans" = "y" ]
	rm -f $(TASK_DB_PATH)
	@echo "$(COLOR_OK)[OK] reset$(COLOR_RESET)"

.PHONY: clean
clean:  ## [运维] 清理构建产物（保留 .env / tasks.db）
	rm -rf dist node_modules/.cache
	@echo "$(COLOR_OK)[OK] cleaned$(COLOR_RESET)"

.PHONY: clean-all
clean-all: clean  ## [运维] 深度清理（含 node_modules，需重新 install）
	rm -rf node_modules
	@echo "$(COLOR_OK)[OK] deep cleaned$(COLOR_RESET)"

# ============================================================
# 归档（阶段五）
# ============================================================

.PHONY: archive
archive:  ## [归档] 执行月度归档脚本（移动到 /AAMP-Archive）
	$(TSX_BIN) scripts/archive-tasks.ts

.PHONY: archive-dry
archive-dry:  ## [归档] 归档预演（只列出，不执行）
	$(TSX_BIN) scripts/archive-tasks.ts --dry-run

# ============================================================
# Docker（可选）
# ============================================================

.PHONY: docker-build
docker-build:  ## [Docker] 构建镜像
	docker build -t $(PROJECT_NAME):latest .

.PHONY: docker-up
docker-up:  ## [Docker] 启动 docker-compose 服务
	docker-compose up -d

.PHONY: docker-down
docker-down:  ## [Docker] 停止 docker-compose 服务
	docker-compose down
