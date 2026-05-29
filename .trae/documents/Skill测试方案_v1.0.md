# Skill 可用性测试方案

> **版本**: v1.0  
> **日期**: 2026-04-29  
> **作者**: TESTCLI  
> **状态**: 待评审  

---

## 1. 测试概述

### 1.1 测试目标

验证 `agentTeams` 项目下 6 个 Skill 的功能可用性，确保各 Skill 在独立执行时能够正常运行，为后续飞书应用集成提供质量基线。

### 1.2 测试范围

| # | Skill 名称 | 测试类型 | 依赖环境 |
|---|-----------|----------|----------|
| 1 | feishu-bitable-manager | 功能测试、API 测试 | 飞书应用权限、网络 |
| 2 | tdx-3bl-updater | 功能测试、数据测试 | 通达信客户端、tqcenter |
| 3 | tdx-realtime-monitor | 功能测试、监控测试 | 通达信客户端、交易时间 |
| 4 | tdx-test-screenshot | GUI 自动化测试 | 通达信测试版、Windows GUI |
| 5 | tlby-automation | GUI 自动化测试 | 天龙博弈软件、Windows GUI |
| 6 | triple-volume-picker | 功能测试、数据测试 | 通达信客户端、tqcenter |

### 1.3 测试环境

```
操作系统: Windows 10/11
Python: 3.8+
通达信: 金融终端/专业研究版 (已启动)
飞书: 应用已创建并授权
网络: 可访问飞书开放平台和通达信服务器
```

---

## 2. 测试前置条件

### 2.1 环境检查清单

| 检查项 | 命令/方法 | 预期结果 |
|--------|----------|----------|
| Python 版本 | `python --version` | >= 3.8 |
| 通达信运行状态 | 检查进程 `tdxw.exe` | 进程存在 |
| tqcenter 模块 | `python -c "from tqcenter import tq; print('OK')"` | 输出 OK |
| 飞书网络连通 | `curl https://open.feishu.cn` | HTTP 200 |
| pyautogui 安装 | `python -c "import pyautogui; print('OK')"` | 输出 OK |
| PIL 安装 | `python -c "from PIL import Image; print('OK')"` | 输出 OK |

### 2.2 配置文件检查

```bash
# 检查环境变量是否设置
echo %FEISHU_APP_ID%
echo %FEISHU_APP_SECRET%
echo %LARK_APP_ID%
echo %LARK_APP_SECRET%
echo %LARK_CHAT_ID%
```

---

## 3. 分 Skill 测试方案

---

### 3.1 feishu-bitable-manager

#### 3.1.1 测试目标

验证飞书多维表格的创建、盘后提醒发送、每日复盘功能是否正常。

#### 3.1.2 测试用例

| 用例ID | 用例名称 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
|--------|----------|----------|----------|----------|--------|
| FBM-01 | 创建多维表格 | 飞书应用有 Bitable 权限 | 1. 运行 `create_bitable.py --name "测试表格" --config test_config.json` | 表格创建成功，返回 app_token 和 table_id | P0 |
| FBM-02 | 发送盘后提醒 | 已配置 chat_id | 1. 运行 `send_postmarket_reminder.py --chat <chat_id>` | 飞书群聊收到提醒卡片 | P0 |
| FBM-03 | 每日复盘-突破检测 | 表格中有在池股票 | 1. 运行 `daily_review.py --app-token <token> --table-id <id> --chat <chat_id>` | 更新突破状态，发送告警消息 | P0 |
| FBM-04 | 定时任务配置 | Windows 任务计划程序可用 | 1. 运行 `scheduler.py --setup` | 创建定时任务成功 | P1 |
| FBM-05 | 异常-无效 token | 使用错误的 app_token | 1. 运行 `daily_review.py --app-token invalid` | 返回认证失败错误 | P1 |

#### 3.1.3 测试命令

```bash
# 测试1: 创建表格
python .trae\skills\feishu-bitable-manager\scripts\create_bitable.py --name "测试3倍量追踪" --config test_bitable.json

# 测试2: 发送提醒
python .trae\skills\feishu-bitable-manager\scripts\send_postmarket_reminder.py --chat oc_9f741c1f2d5b1fc1e98a0b42c04283c5

# 测试3: 每日复盘（需替换实际token）
python .trae\skills\feishu-bitable-manager\scripts\daily_review.py --app-token bascnxxx --table-id tblxxx --chat oc_9f741c1f2d5b1fc1e98a0b42c04283c5
```

#### 3.1.4 通过标准

- FBM-01: 返回 JSON 配置文件，包含有效 app_token 和 table_id
- FBM-02: 飞书群聊收到格式正确的 Markdown 卡片消息
- FBM-03: 表格中突破状态字段更新，群聊收到告警消息
- FBM-04: Windows 任务计划程序中出现对应任务
- FBM-05: 返回明确的错误码和错误信息

---

### 3.2 tdx-3bl-updater

#### 3.2.1 测试目标

验证从通达信读取 3BL 板块数据、计算地量指标、更新飞书表格的完整流程。

#### 3.2.2 测试用例

| 用例ID | 用例名称 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
|--------|----------|----------|----------|----------|--------|
| T3U-01 | 读取板块文件 | 通达信已创建 3BL 板块 | 1. 运行 `update_with_tdx.py` | 成功读取板块内股票列表 | P0 |
| T3U-02 | 获取 K 线数据 | 通达信已启动 | 1. 调用 `get_kline_data_tdx` | 返回指定股票的 K 线数据 | P0 |
| T3U-03 | 计算地量指标 | 已有 K 线数据 | 1. 调用 `calculate_diliang_tdx` | 返回 5/10/20/30/60 日地量结果 | P0 |
| T3U-04 | 更新飞书表格 | 已配置表格 token | 1. 运行完整更新流程 | 表格数据更新成功 | P0 |
| T3U-05 | 异常-通达信未启动 | 关闭通达信 | 1. 运行脚本 | 返回"通达信未启动"错误 | P1 |

#### 3.2.3 测试命令

```bash
# 测试1: 完整更新流程
python .trae\skills\tdx-3bl-updater\update_with_tdx.py

# 测试2: 单独测试API模块
python -c "
from tdx_api import init_tdx, get_stock_name_tdx
if init_tdx():
    name = get_stock_name_tdx('000001')
    print(f'股票名称: {name}')
else:
    print('初始化失败')
"
```

#### 3.2.4 通过标准

- T3U-01: 成功读取至少一个 3BL 板块文件，股票数量 > 0
- T3U-02: 返回的 K 线数据包含 Open/High/Low/Close/Volume 字段
- T3U-03: 地量计算结果包含布尔值列表，格式正确
- T3U-04: 飞书表格中对应记录更新，无 API 错误
- T3U-05: 返回错误码，提示用户启动通达信

---

### 3.3 tdx-realtime-monitor

#### 3.3.1 测试目标

验证盘中实时监控板块股价、涨幅预警、飞书通知功能。

#### 3.3.2 测试用例

| 用例ID | 用例名称 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
|--------|----------|----------|----------|----------|--------|
| TRM-01 | 单板块监控 | 通达信已启动，存在 3BL 板块 | 1. 运行 `tdx_sector_monitor.py --sector "3倍量20260429"` | 开始监控，输出股票列表和实时价格 | P0 |
| TRM-02 | 多板块监控 | 存在多个历史板块 | 1. 运行 `tdx_sector_monitor.py --days 5` | 合并监控最近 5 天板块 | P0 |
| TRM-03 | 涨幅预警 | 设置低阈值便于触发 | 1. 运行 `--threshold 0.1` | 价格变动时触发预警 | P0 |
| TRM-04 | 飞书通知 | 已配置 webhook | 1. 触发预警 | 飞书群聊收到预警消息 | P1 |
| TRM-05 | 交易时间检查 | 非交易时间运行 | 1. 运行脚本 | 提示非交易时间并退出 | P1 |
| TRM-06 | 防抖机制 | 同一股票连续触发 | 1. 快速多次触发同一股票 | 10 秒内只发送一次通知 | P1 |

#### 3.3.3 测试命令

```bash
# 测试1: 单板块监控（5秒间隔，便于观察）
python .trae\skills\tdx-realtime-monitor\scripts\tdx_sector_monitor.py --sector "3倍量20260429" --interval 5

# 测试2: 多板块监控
python .trae\skills\tdx-realtime-monitor\scripts\tdx_sector_monitor.py --days 3 --interval 5

# 测试3: 低阈值测试（容易触发）
python .trae\skills\tdx-realtime-monitor\scripts\tdx_sector_monitor.py --sector "3倍量20260429" --threshold 0.1 --interval 3

# 测试4: 带飞书通知
python .trae\skills\tdx-realtime-monitor\scripts\tdx_sector_monitor.py --sector "3倍量20260429" --feishu-webhook "https://open.feishu.cn/open-apis/bot/v2/hook/xxx"
```

#### 3.3.4 通过标准

- TRM-01: 控制台输出板块内所有股票代码、名称、当前价格
- TRM-02: 成功合并多个板块，无重复股票
- TRM-03: 价格变动超过阈值时，控制台输出预警信息
- TRM-04: 飞书群聊收到格式正确的预警卡片
- TRM-05: 非交易时间运行，提示"当前非交易时间"并优雅退出
- TRM-06: 同一股票 10 秒内多次触发，只收到一次飞书通知

---

### 3.4 tdx-test-screenshot

#### 3.4.1 测试目标

验证通达信测试版 GUI 自动化操作、截图保存功能。

#### 3.4.2 测试用例

| 用例ID | 用例名称 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
|--------|----------|----------|----------|----------|--------|
| TTS-01 | 基础截图 | 通达信测试版已启动 | 1. 运行 `tdx_test_screenshot.py --code 000001 --no-launch` | 截图保存成功，返回文件路径 | P0 |
| TTS-02 | 自动启动软件 | 通达信测试版未启动 | 1. 运行 `tdx_test_screenshot.py --code 000001` | 自动启动软件，完成截图 | P0 |
| TTS-03 | 指定输出目录 | 目录存在或可创建 | 1. 运行 `--output-dir ./test_screenshots` | 截图保存到指定目录 | P1 |
| TTS-04 | 不同股票代码 | 提供多个代码 | 1. 依次运行 000001, 600000, 000858 | 每只股票截图成功 | P1 |
| TTS-05 | 异常-软件未安装 | 路径不存在 | 1. 修改 app_path 为无效路径 | 返回"未找到程序"错误 | P1 |
| TTS-06 | 异常-无效代码 | 输入不存在的代码 | 1. 运行 `--code 999999` | 截图成功（显示空数据或错误页面） | P2 |

#### 3.4.3 测试命令

```bash
# 测试1: 基础截图（软件已启动）
python .trae\skills\tdx-test-screenshot\scripts\tdx_test_screenshot.py --code 000001 --no-launch

# 测试2: 完整流程（自动启动）
python .trae\skills\tdx-test-screenshot\scripts\tdx_test_screenshot.py --code 600000

# 测试3: 指定输出目录
python .trae\skills\tdx-test-screenshot\scripts\tdx_test_screenshot.py --code 000858 --output-dir ./test_output

# 测试4: 批量测试
python .trae\skills\tdx-test-screenshot\scripts\tdx_test_screenshot.py --code 000002 --no-launch
python .trae\skills\tdx-test-screenshot\scripts\tdx_test_screenshot.py --code 600519 --no-launch
```

#### 3.4.4 通过标准

- TTS-01: 输出目录生成 `tdx_000001_YYYYMMDD_HHMMSS.png`，文件大小 > 0
- TTS-02: 通达信测试版窗口出现，完成截图后窗口保持打开
- TTS-03: 截图保存到 `./test_screenshots/` 目录
- TTS-04: 所有股票截图文件均生成，无异常中断
- TTS-05: 返回错误信息，提示检查程序路径
- TTS-06: 截图生成，内容可能显示"无数据"或空白

---

### 3.5 tlby-automation

#### 3.5.1 测试目标

验证天龙博弈软件 GUI 自动化操作、双截图、分析报告生成功能。

#### 3.5.2 测试用例

| 用例ID | 用例名称 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
|--------|----------|----------|----------|----------|--------|
| TLA-01 | 基础截图分析 | 天龙博弈已启动 | 1. 运行 `tlby_auto.py --code 002735 --no-launch` | 生成分时图、日K线图、分析报告 | P0 |
| TLA-02 | 自动启动软件 | 天龙博弈未启动 | 1. 运行 `tlby_auto.py --code 002735` | 自动启动软件，完成分析 | P0 |
| TLA-03 | 批量处理 | 提供 CSV 文件 | 1. 运行 `batch_screenshot_from_csv.py --input stocks.csv` | 批量生成截图和分析报告 | P1 |
| TLA-04 | 分析报告内容 | 完成截图后 | 1. 检查生成的 `.md` 文件 | 包含股票信息、分时图分析、日K线分析 | P1 |
| TLA-05 | 异常-软件未安装 | 路径不存在 | 1. 修改 app_path 为无效路径 | 返回"未找到程序"错误 | P1 |

#### 3.5.3 测试命令

```bash
# 测试1: 基础分析（软件已启动）
python .trae\skills\tlby-automation\scripts\tlby_auto.py --code 002735 --no-launch

# 测试2: 完整流程（自动启动）
python .trae\skills\tlby-automation\scripts\tlby_auto.py --code 600000

# 测试3: 指定输出目录
python .trae\skills\tlby-automation\scripts\tlby_auto.py --code 000001 --output-dir ./tlby_test --no-launch
```

#### 3.5.4 通过标准

- TLA-01: 输出目录生成 3 个文件：`intraday_002735_*.png`、`daily_002735_*.png`、`analysis_002735_*.md`
- TLA-02: 天龙博弈窗口出现，完成操作后保持打开
- TLA-03: CSV 中每只股票生成对应截图和分析报告
- TLA-04: Markdown 文件包含：基本信息、分时图分析、日K线分析、综合分析
- TLA-05: 返回错误信息，提示检查程序路径

---

### 3.6 triple-volume-picker

#### 3.6.1 测试目标

验证 3 倍量选股逻辑、板块创建、结果输出功能。

#### 3.6.2 测试用例

| 用例ID | 用例名称 | 前置条件 | 测试步骤 | 预期结果 | 优先级 |
|--------|----------|----------|----------|----------|--------|
| TVP-01 | 今日选股 | 通达信已启动 | 1. 运行 `tdx_triple_volume.py` | 筛选出今日 3 倍量股票，创建板块 | P0 |
| TVP-02 | 指定日期选股 | 历史数据可用 | 1. 运行 `tdx_triple_volume.py --date 2026-04-28` | 筛选指定日期的 3 倍量股票 | P0 |
| TVP-03 | 板块创建 | 选股成功 | 1. 检查通达信自定义板块 | 存在 `3倍量YYYYMMDD` 板块 | P0 |
| TVP-04 | 结果文件 | 选股成功 | 1. 检查输出目录 | 生成 CSV、JSON、Markdown 文件 | P0 |
| TVP-05 | 数据准确性 | 对比通达信数据 | 1. 手动检查几只股票的成交量 | 计算结果与通达信一致 | P1 |
| TVP-06 | 异常-通达信未启动 | 关闭通达信 | 1. 运行脚本 | 返回"无法导入 tqcenter"错误 | P1 |
| TVP-07 | 异常-非交易日 | 周末或节假日 | 1. 运行脚本 | 返回"非交易日"提示或空结果 | P1 |

#### 3.6.3 测试命令

```bash
# 测试1: 今日选股
python .trae\skills\triple-volume-picker\scripts\tdx_triple_volume.py

# 测试2: 指定日期
python .trae\skills\triple-volume-picker\scripts\tdx_triple_volume.py --date 2026-04-28

# 测试3: 指定输出目录
python .trae\skills\triple-volume-picker\scripts\tdx_triple_volume.py --output ./test_triple_volume

# 测试4: 批量选股（多日期）
python .trae\skills\triple-volume-picker\scripts\tdx_triple_volume_batch.py --start-date 2026-04-25 --end-date 2026-04-29
```

#### 3.6.4 通过标准

- TVP-01: 输出显示"找到 X 只 3 倍量股票"，X >= 0
- TVP-02: 指定日期的选股结果与当日实际数据匹配
- TVP-03: 通达信板块管理器中可见 `3倍量YYYYMMDD` 板块
- TVP-04: 输出目录包含 3 个文件（CSV/JSON/Markdown）
- TVP-05: 随机抽查 3 只股票，放量倍数计算正确
- TVP-06: 返回错误信息，提示启动通达信
- TVP-07: 返回提示信息，不创建空板块

---

## 4. 集成测试

### 4.1 端到端流程测试

| 用例ID | 用例名称 | 测试步骤 | 预期结果 |
|--------|----------|----------|----------|
| E2E-01 | 完整选股→监控→复盘流程 | 1. 执行 triple-volume-picker 选股<br>2. 使用 tdx-realtime-monitor 监控新板块<br>3. 收盘后执行 feishu-bitable-manager 复盘 | 选股成功→监控正常→复盘数据更新 |
| E2E-02 | 选股→截图→分析流程 | 1. 执行 triple-volume-picker 选股<br>2. 对 TOP5 股票执行 tdx-test-screenshot<br>3. 对重点股票执行 tlby-automation | 截图成功，分析报告生成 |
| E2E-03 | 数据同步→更新→复盘流程 | 1. 执行 check_tdx_data_sync 检查<br>2. 执行 tdx-3bl-updater 更新<br>3. 执行 feishu-bitable-manager 复盘 | 数据同步→表格更新→复盘完成 |

### 4.2 并发测试

| 用例ID | 用例名称 | 测试步骤 | 预期结果 |
|--------|----------|----------|----------|
| CON-01 | 监控+选股并发 | 1. 启动 tdx-realtime-monitor<br>2. 同时执行 triple-volume-picker | 两个 Skill 都能正常执行，无资源冲突 |
| CON-02 | 双截图并发 | 1. 同时启动 tdx-test-screenshot 和 tlby-automation | 由于都操作 GUI，应串行执行或报错 |

---

## 5. 测试执行计划

### 5.1 执行顺序

```
Phase 1: 环境准备（30分钟）
├── 检查 Python 版本
├── 检查通达信运行状态
├── 检查飞书应用权限
└── 安装缺失依赖

Phase 2: 独立 Skill 测试（每 Skill 15-30分钟）
├── feishu-bitable-manager (30分钟)
├── tdx-3bl-updater (20分钟)
├── tdx-realtime-monitor (30分钟)
├── tdx-test-screenshot (20分钟)
├── tlby-automation (20分钟)
└── triple-volume-picker (20分钟)

Phase 3: 集成测试（60分钟）
├── E2E-01: 选股→监控→复盘
├── E2E-02: 选股→截图→分析
├── E2E-03: 同步→更新→复盘
└── CON-01/02: 并发测试

Phase 4: 报告输出（30分钟）
├── 汇总测试结果
├── 标记阻塞问题
└── 输出测试报告
```

### 5.2 测试时间表

| 阶段 | 预计时间 | 负责人 |
|------|----------|--------|
| 环境准备 | 30分钟 | TESTCLI |
| feishu-bitable-manager | 30分钟 | TESTCLI |
| tdx-3bl-updater | 20分钟 | TESTCLI |
| tdx-realtime-monitor | 30分钟 | TESTCLI |
| tdx-test-screenshot | 20分钟 | TESTCLI |
| tlby-automation | 20分钟 | TESTCLI |
| triple-volume-picker | 20分钟 | TESTCLI |
| 集成测试 | 60分钟 | TESTCLI |
| 报告输出 | 30分钟 | TESTCLI |
| **总计** | **约 4.5 小时** | |

---

## 6. 测试通过标准

### 6.1 总体标准

- P0 用例 100% 通过
- P1 用例 >= 80% 通过
- P2 用例 >= 60% 通过
- 无阻塞性缺陷（导致系统无法运行的缺陷）

### 6.2 缺陷分级

| 级别 | 定义 | 处理策略 |
|------|------|----------|
| **阻塞** | Skill 完全无法执行 | 必须修复后才能进入下一阶段 |
| **严重** | 核心功能不可用 | 必须修复，可延期但需记录 |
| **一般** | 非核心功能异常 | 记录，可在后续迭代修复 |
| **轻微** | UI/文案问题 | 记录，低优先级修复 |

---

## 7. 风险与应对

| 风险 | 影响 | 概率 | 应对策略 |
|------|------|------|----------|
| 通达信未启动 | 4 个 Skill 无法测试 | 高 | 测试前确认，准备启动脚本 |
| 飞书 API 限流 | 消息发送失败 | 中 | 控制测试频率，避免频繁调用 |
| GUI 自动化失败 | 截图 Skill 无法测试 | 中 | 检查分辨率、窗口状态，准备手动备用方案 |
| 交易时间限制 | 实时监控无法测试 | 中 | 使用 `--ignore-trading-hours` 参数或 mock 数据 |
| 数据缺失 | 历史日期选股无结果 | 低 | 使用最近交易日作为测试日期 |

---

## 8. 测试输出物

### 8.1 测试报告模板

```markdown
# Skill 测试报告

## 执行摘要
- 执行日期: YYYY-MM-DD
- 执行人: TESTCLI
- 测试环境: Windows 10, Python 3.9, 通达信 X.X
- 总体结果: 通过/部分通过/未通过

## 各 Skill 结果

### feishu-bitable-manager
| 用例 | 结果 | 备注 |
|------|------|------|
| FBM-01 | ✅/❌ | |
| ... | | |

### triple-volume-picker
| 用例 | 结果 | 备注 |
|------|------|------|
| TVP-01 | ✅/❌ | |
| ... | | |

## 缺陷列表
| ID | Skill | 级别 | 描述 | 复现步骤 |
|----|-------|------|------|----------|
| BUG-01 | xxx | 阻塞/严重/一般/轻微 | | |

## 结论与建议
```

### 8.2 输出文件清单

| 文件 | 路径 | 说明 |
|------|------|------|
| 测试方案 | `.trae\documents\Skill测试方案_v1.0.md` | 本文档 |
| 测试报告 | `.trae\documents\Skill测试报告_YYYYMMDD.md` | 执行后生成 |
| 日志文件 | `workspaces\TESTCLI\runs\test_*.log` | 各 Skill 执行日志 |
| 截图文件 | `output/test_screenshots/` | GUI 测试截图 |
| 选股结果 | `output/test_triple_volume/` | 选股测试输出 |

---

## 9. 附录

### 9.1 快速检查脚本

```bash
# check_env.ps1 - 环境检查脚本
Write-Host "=== Skill 测试环境检查 ==="

# Python 版本
python --version

# 通达信进程
$tdx = Get-Process tdxw -ErrorAction SilentlyContinue
if ($tdx) { Write-Host "✓ 通达信运行中" } else { Write-Host "✗ 通达信未启动" }

# 关键模块
python -c "from tqcenter import tq; print('✓ tqcenter')" 2>$null || Write-Host "✗ tqcenter"
python -c "import pyautogui; print('✓ pyautogui')" 2>$null || Write-Host "✗ pyautogui"
python -c "from PIL import Image; print('✓ PIL')" 2>$null || Write-Host "✗ PIL"
python -c "import requests; print('✓ requests')" 2>$null || Write-Host "✗ requests"
python -c "import pandas; print('✓ pandas')" 2>$null || Write-Host "✗ pandas"

# 环境变量
@('FEISHU_APP_ID', 'FEISHU_APP_SECRET', 'LARK_APP_ID', 'LARK_APP_SECRET') | ForEach-Object {
    if (Test-Path Env:$_) { Write-Host "✓ $_" } else { Write-Host "✗ $_ 未设置" }
}
```

### 9.2 术语表

| 术语 | 说明 |
|------|------|
| **3BL** | 3倍量板块（Triple Volume Block） |
| **tqcenter** | 通达信量化平台 Python 接口模块 |
| **PYPlugins** | 通达信 Python 插件目录 |
| **tdxw.exe** | 通达信测试版主程序 |
| **tlby.exe** | 天龙博弈主程序 |

---

*本文档由 TESTCLI 生成，待评审确认后进入测试执行阶段。*
