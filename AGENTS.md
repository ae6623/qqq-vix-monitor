# AGENTS.md

**任何人类或 AI Agent 在本仓库提交代码前，必须完整阅读本文件。**

本文件是协作契约，不是建议。违反流程的改动会被拒绝合入。

---

## 一、这个项目是什么

美股波动率与 M5+ 策略监控看板。零第三方依赖的 Node.js HTTP 服务 + 原生 JS 前端。

| 层 | 技术 | 说明 |
|---|---|---|
| 服务端 | Node.js 22+，零框架 | 原生 `http` 模块，`node:sqlite` 内置数据库，原生 `zlib` Brotli/Gzip |
| 统一数据与策略 | `lib/data/*` + `lib/strategies/*` | 多源降级 `market-hub`、2KB `WorldState` 事实快照、26 套统一契约策略 + 共享指标/宏观阈值 |
| AI 哨兵与推送 | `lib/ai/*` + `lib/notify.js` | 10 分钟 0-Token Diff 哨兵、6 白名单工具自愈、DeepSeek 开箱即用（未配即关闭零 Token）、企业微信首选通道 |
| 存储 | SQLite（`node:sqlite`）+ JSON 降级 | `kv` / `daily_closes` / 7 张 `analytics_*` / 3 张 AI 运维表（`market_facts` / `agent_events` / `agent_runs`） |
| 前端 | 原生 HTML / CSS / JS + 手写 SVG | 无构建步骤、无打包器、无前端框架；`server/html-shell.js` 统一壳层 + 39 个共享组件 |

**这意味着：**
- 不要引入 npm 依赖。真的需要，先开 openspec 变更说明理由。
- 不要引入构建工具（webpack / vite / ts）。项目刻意保持「clone 下来就能跑」。
- 不要引入前端框架。现有渲染逻辑是命令式 DOM 操作，改写成本远高于收益。

### 规范索引（动手前必读）

| 规范 | 文件 | 强制内容 |
|---|---|---|
| 视觉规范 | `openspec/specs/visual-design/spec.md` | 涨红跌绿、主题 token、对比度 ≥ 4.5、字体、响应式 1440/390、图表尺寸、跑马灯与置顶条适配 |
| 组件规范 | `openspec/specs/components/spec.md` | 单一事实来源、共享配置/置顶条契约、HTML 加载顺序、抽取与复用规则 |
| 开发规范 | `openspec/specs/development/spec.md` | 零依赖、缓存与 TTL、前端约定、文档流程、失败即停、同类全量修 |
| 测试规范 | `openspec/specs/testing/spec.md` | 必测矩阵、自动回归脚本、硬性断言、发布门槛 G1–G8 |
| 数据与缓存 | `openspec/specs/data-and-cache/spec.md` | TTL 登记、上游请求头、失败 stale 口径 |
| 布局与主题页 | `openspec/specs/ui-layout/spec.md`、`openspec/specs/etf-themed/spec.md` | 区块/卡片顺序、评级口径、五风格主题页公共壳层与模块 |
| 部署与备份 | `openspec/specs/deploy-backup/spec.md` | 共享数据/配置目录、制品白名单与上传、版本目录/父子进程握手/自动回滚、DB 快照与保留策略、发布脚本与令牌安全 |

改代码前先查对应规范；规范与代码冲突时先改规范（附理由）再改代码。共享组件/配置（`public/site-config.js`、`public/pin-banner.{js,css}`、`nav.js`、`theme-chrome.*`）是单一来源，**禁止复制常量或重复实现**。

### 架构铁律（强制，优先级高于“先跑通”）

1. **能抽组件的一概不允许硬编码**：跨页面、跨主题、跨模块出现的结构 / 样式 / 颜色 / 间距 / 文案 / 渲染逻辑 / 事件交互 / 数据格式，只要可复用或可能被另一处用到，就必须抽成共享组件或配置，放在单一来源文件（`public/site-config.js`、`public/site-*.{js,css}`、`public/nav.js`、`public/etf-themed/theme-chrome.*` 等）并登记到 `openspec/specs/components/spec.md`。
2. **每一次需求迭代先做组件化判断**：改任何一块代码前，先问“这块是否已有共享组件？是否应该抽出来？是否在重复另一处的实现？”——改配色必须改 token/变量，改文案必须改配置，改交互必须改共享组件；禁止逐页、逐主题、逐模块复制粘贴或打补丁。
3. **禁止屎上雕花**：不允许在重复实现上继续叠加覆盖规则、`!important` 补丁、页面特判、硬编码覆盖或“只改当前截图那一处”；发现第二份实现，先合并成共享组件再改需求；发现同类问题必须全量收敛到单一来源。
4. **组件必须灵活**：通过 options / 配置 / CSS 变量 / 语义 token 适配多页面、多主题、多尺寸，不得把某页某主题的常量写死进组件或页面；新增页面/主题应只改配置或变量，不改组件内部逻辑。
5. **代码要整洁、面向好架构**：不写临时复制品、死代码、散落 magic number / 硬编码颜色文案；抽取后删除旧实现并更新全部引用页面（旧页 12 个 + 主题页 5 个）与规范，不留“两套都对”的过渡态。
6. **不合格判定**：本次改动如果新增了硬编码常量、重复样式/渲染、单页特判，且没有在 REQ/proposal 写明无法复用的理由，视为不合格，禁止提交。

---

## 二、强制开发流程

**顺序不可调换、不可跳过、不可合并。**

```
1. 拉最新代码        git pull --rebase
2. 编写需求文档      docs/REQ-YYYY-MM-DD-<主题>.md
3. openspec 拆解     openspec/changes/<change-id>/{proposal,tasks}.md
4. 读规范 + 查组件   先读对应 specs，grep 是否已有共享组件/实现；重复逻辑先抽组件
5. 开始实现          改代码（一次只做一件事）
6. 测试 + 发布门槛   打开改动页面浏览器实测（console 0 error/pageerror、交互与布局正常）+ 规范验收；默认不跑 `scripts/verify-ui.js`（费积分），仅用户明确要求全量回归时才执行
7. 完成 openspec     勾选 tasks、补验收数据、沉淀 specs
8. 提交              语义化 commit
9. push              推送到 main（或提 PR）
```

**发布门槛（Release Gate）**：完整定义见 `openspec/specs/testing/spec.md` 第 5 节。任一不通过禁止 commit/push：
- G1 文档完整（REQ 原文诉求/根因/方案/实测验收；proposal 含放弃方案；tasks 全勾）
- G2 规范与组件：新约束已沉淀 specs；无重复实现（置顶条/配置/跑马灯等只保留单一来源）
- G3 接口冒烟：`/api/health` 200；改动接口经 `curl` 与页面数值一致
- G4 页面冒烟（默认）：打开改动页面检查 0 console error / 0 pageerror / 0 失败请求、无横向溢出、关键交互正常；**默认不跑 `scripts/verify-ui.js`**，仅用户明确要求全量回归时才运行并作为门槛
- G5 针对性验收：按改动类型做尺寸/溢出/对比度/排序/图表/悬停实测，数字写入 REQ
- G6 变更卫生：`git status` 无运行时产物/临时文件；一个 commit 只做一件事
- G7 同步：`README.md` 与 `AGENTS.md` 顶部更新说明行已追加
- G8 提交：语义化 message；不 force push；不跳过 hooks

### 步骤 1：拉最新代码

```bash
git pull --rebase
```

与远端冲突时，**先解决冲突再开工**。不要带着冲突的基线开始写代码。

### 步骤 2：编写需求文档

路径：`docs/REQ-YYYY-MM-DD-<主题>.md`

必须包含四部分：

```markdown
# 需求记录：<一句话标题>

- 日期：YYYY-MM-DD
- 状态：进行中 / 已实现 / 已废弃

## 一、用户原始诉求
（原文照录，不改写、不总结。这是唯一的事实来源。）

## 二、问题根因
（改之前是什么样，为什么不对。有数据的写数据。）

## 三、解决方案
（怎么改，关键代码片段或公式。写给别人看能复现。）

## 四、验收结果
（用什么方法验的，实测数字是多少。）
```

**为什么强制**：需求文档是「原始意图」的存档。后续 Agent 修改同一块代码时，必须能查到当初为什么这么写。

### 步骤 3：openspec 拆解

```
openspec/changes/<change-id>/
├── proposal.md    # 为什么做 + 设计决策 + 放弃的方案 + 风险 + 回滚
└── tasks.md       # 可勾选的任务清单，按阶段分组
```

`change-id` 用小写短横线，例如 `perf-and-persistence`、`ui-layout-polish`。

**proposal.md 必须写「放弃的方案」和理由。** 只写「我选了 A」而没有「为什么不选 B」，下次 Agent 会把 B 重新提一遍。

tasks.md 用 `- [ ]` / `- [x]` 标记，**每完成一项立即勾选**。

### 步骤 4–5：实现与测试

**测试不是可选项。** 至少完成：

```bash
# 1. 起服务
node server.js

# 2. 接口冒烟
curl -s http://127.0.0.1:8787/api/health
curl -s http://127.0.0.1:8787/api/cache/stats

# 3. 真实浏览器验收（推荐 Playwright + 本机 Chrome）
```

验收清单：

- [ ] 页面能正常渲染，控制台零 error
- [ ] 桌面视口（1440×900）与手机视口（390×844）都检查
- [ ] `documentElement.scrollWidth === clientWidth`（无横向溢出）
- [ ] 改动涉及的交互实际点过（悬停、切换、刷新）
- [ ] 涉及数据的，比对接口返回值与页面显示一致

**禁止**「代码写完就算完成」。没跑过的不算实现。

### 步骤 6：完成 openspec

- tasks.md 全部勾选
- proposal.md 状态从「进行中」改为「已实现」
- 若产生长期约束（如新的缓存策略、新的配色规范），**沉淀到 `openspec/specs/<domain>/spec.md`**

specs 是「已经发生过的决策」，changes 是「一次性的提案」。同一个规则被验证两次以上，就该进 specs。

### 步骤 7–8：提交与推送

Commit message 格式：

```
<type>(<scope>): <中文简述>

<可选：为什么这么改，一两句>
```

`type` 取值：

| type | 用途 |
|---|---|
| `feat` | 新功能 |
| `fix` | 修 bug |
| `perf` | 性能优化 |
| `refactor` | 重构（不改行为） |
| `docs` | 只改文档 |
| `style` | 样式 / 格式 |
| `chore` | 杂项（配置、脚本） |

示例：

```
perf(cache): 加三层缓存与启动预热，首屏 20s → 0.83s

fear-greed 的磁盘缓存 at 恒为 0 导致从未命中，本次一并修复。
```

**一次 commit 只做一件事。** 不要把「修 bug + 改样式 + 写文档」塞进同一个 commit。

---

## 三、代码约定

### 服务端（AI-Native + 统一数据/策略架构）

- CommonJS（`require`），不用 ESM，零第三方依赖
- **统一数据底座（`lib/data/`）**：
  - 所有上游请求必须走缓存层（`lib/api-cache.js` / `lib/kv-cache.js`），**禁止在请求处理函数里直接调采集函数**；
  - 上游 HTTP 抓取统一调用 `lib/http-client.js`（`curlGet` / `PROXY`），**禁止业务模块反向依赖 `lib/liquidity.js`**；
  - 跨模块日线/宏观拉取与数据源健康度统一经 `lib/data/market-hub.js`（腾讯 → Yahoo → 新浪多源降级 + 失败计数追踪）；
  - `lib/data/fact-snapshot.js` 负责将全站核心策略压缩为 ~2KB `WorldState` 事实快照与零 Token `diffFacts` 变化检测。
- **统一策略层（`lib/strategies/`）**：
  - 除冻结的纳指 ETF V1 经典预判外，策略纯算法统一沉淀至 `lib/strategies/*`（26 套策略 / 14 分组、`strategy-contract-1.0` 契约含 `category: quant|macro|thematic`）；
  - 技术指标统一复用 `lib/strategies/indicators.js`，宏观阈值统一读取 `lib/strategies/macro-thresholds.js`，**禁止在各业务模块复制指标公式或硬编码冲突阈值**。
- **AI 哨兵与企业微信推送（`lib/ai/` + `lib/notify.js`）**：
  - `lib/ai/llm-client.js` & `lib/ai/agent.js`：DeepSeek 开箱即用（配 `AI_API_KEY` 默认直连 `https://api.deepseek.com/v1` + `deepseek-chat`，也支持自定义 OpenAI 兼容/Ollama）；**未配 Key/渠道时视为关闭 LLM，严格零网络调用、零 Token 走确定性规则引擎**，配置后启用分阶段专业量化投研 Prompt（支持 `AI_CUSTOM_PROMPT`）并保留每日 Token 硬顶熔断；
  - **敏感配置严禁入库**：`lib/config.js` 中全部 AI/IM 项（`WECOM_WEBHOOK_URL` / `NOTIFY_WEBHOOK_URL` / `AI_API_KEY` / `AI_BASE_URL` / `AI_MODEL` / `AI_DAILY_TOKEN_CAP` / `AI_CUSTOM_PROMPT`）标记 `noDb: true`，仅保存至 `.gitignore` 忽略的本机 `.env` 与进程环境变量，绝不写入 SQLite 或备份快照，防止开源 fork 泄漏；
  - `lib/ai/tools.js` 仅允许 6 个只读/有界安全白名单工具（`get_world_state` / `query_recent_facts` / `eval_strategy` / `check_ops_health` / `heal_module` / `send_notification`），禁止注入任意执行或外写权限；
  - `lib/ai/autopilot.js` + `server/scheduler.js` 驱动 10 分钟 0-Token 心跳、08:30/21:00 定策、15:15/05:30 简报，状态持久化于 SQLite `market_facts` / `agent_events` / `agent_runs` 三表，路由统一收口在 `server/routes/ai-api.js`（含 `/api/ai/notify/test` 与 `/api/ai/llm/test`）；
  - `lib/notify.js`：优先读取 `WECOM_WEBHOOK_URL`（企业微信群机器人 Markdown + 严格校验 `errcode === 0`），向后兼容 `NOTIFY_WEBHOOK_URL`（飞书/钉钉/Telegram）。
- **壳层、缓存与容错**：
  - 静态资源与页面 HTML 统一经 `server/middleware.js`（原生 `zlib` Brotli/Gzip + ETag/304）与 `server/html-shell.js`（旧页 + 五主题页统一壳层注入 & `/assets/bundle/*` 零构建内存合并，调试单文件可用 `NO_ASSET_BUNDLE=1`）输出；
  - 新增数据源必须在 `openspec/specs/data-and-cache/spec.md` 的 TTL 表登记；上游失败返回旧数据并标记 `stale: true`，不要抛 500。

### 前端（新架构开发模式）

- 原生 JS，`'use strict'`
- **统一运行时 `window.App`**（`public/core/{app-runtime,dom-utils,api-client,ui-primitives,svg-chart-kit,chart-time-brush}.js`）：
  - DOM 与格式化统一复用 `window.App.dom`（`$` / `esc` / `debounce` / `rafThrottle`）与 `window.App.fmt`，**禁止在业务脚本重复定义 `esc()`**；
  - 请求优先走 `window.App.api.getJson`（自动 in-flight 去重与超时控制）；
  - 跨模块/跨图表联动走 `window.App.bus`（事件总线）；通用状态卡/胶囊/术语提示复用 `window.App.ui`；
  - 新建 SVG 折线图/坐标刻度/十字准星优先复用 `window.App.chart`（`public/core/svg-chart-kit.js`）与 `window.ChartTimeBrush`（`public/core/chart-time-brush.js`）
- **统一壳层与声明式配置（37 共享组件）**：
  - 新增共享或页面脚本/样式，**只修改 `server/html-shell.js`（`BASE_CSS` / `BASE_JS` / `PAGE_SHELL` / `THEMED_SHELL`）**，**禁止**在 10 个旧页或 5 套主题页 HTML 中手写 `<link>/<script>`；
  - AI 哨兵抽屉 `SiteAiDrawer`（`public/site-ai-drawer.{js,css}`）经共享顶栏 `SiteHeader` `[data-ai-drawer-open]` 统一挂载，所有页面自动可用，禁止逐页再造 AI 入口；
  - 页面模块顺序、默认展开与懒加载元数据登记至 `public/config/page-modules.js`；
  - 公共配置只读 `window.SITE_CONFIG`（`public/site-config.js`）；置顶条/顶部/页脚只走共享组件并登记到 `lib/component-library.js`，禁止复制常量或重复实现
- **语义样式约束**：
  - **涨跌配色：涨红 `#f87171`、跌绿 `#34d399`**（A 股习惯，与欧美相反）；
  - 新增样式必须使用 `public/styles/tokens.css` 语义 Token（`--c-up` / `--c-down` / `--c-surface` / `--c-border` / `--c-accent` 等），**禁止新增 `!important` 与业务 CSS 硬编码 Hex**（由 `node scripts/lint-arch.js` 门禁拦截）
- 改公共组件/配置后需抽查受影响页面（桌面 + 手机）；默认不跑全量 `node scripts/verify-ui.js`（避免浪费积分），用户明确要求时才跑

### 布局与视觉

- 区块顺序、卡片顺序、评级口径见 `openspec/specs/ui-layout/spec.md`
- 视觉/响应式/对比度/图表尺寸/信息条规则见 `openspec/specs/visual-design/spec.md`
- 五风格主题页壳层与模块见 `openspec/specs/etf-themed/spec.md`

---

## 四、多 Agent 协作规则

本项目允许不同会话的 Agent 并行开发。为避免互相覆盖：

1. **禁止开启任何子 Agent（Agent 工具）**：开发、测试、修复、验收、文档等全部由当前主 Agent 直接完成；不得将任务委派给子 Agent，避免额外 token 消耗与弱模型引入缺陷
2. **一个 change 一个分支**：`feat/<change-id>` 或 `fix/<简述>`
3. **开工前先 `git pull --rebase`**，避免基于过期基线
4. **认领前先看 `openspec/changes/`**：同一个 change-id 已被别人占用的，不要重复开工
5. **不要修改别人正在进行的 change**。需要调整，先提 issue 或等对方合并
6. **冲突解决原则**：以 `openspec/specs/` 为准。specs 与代码冲突时，先改 specs（附理由），再改代码

### 禁止操作

- ❌ 开启任何子 Agent（Agent 工具）执行任务（含开发、测试、修复、验收与文档），必须由主 Agent 直接完成
- ❌ 提交 `data/*.db`、`data/raw-*.txt`、`data/state-cache.json`（运行时产物，已在 `.gitignore`）
  - **例外**：`data/seed/` 必须提交，它是首次部署的兜底基线
- ❌ 复制 `.db` + `.db-wal` + `.db-shm` 三件套当种子（WAL 页引用依赖路径，换机器会失效，必须先 `PRAGMA wal_checkpoint(TRUNCATE)`）
- ❌ 在运行时写入 `data/seed/`（它是只读基线，恢复逻辑只读不写）
- ❌ `git push --force` 到 `main`
- ❌ 删除 `docs/` 下的历史需求记录（是存档，不是草稿）
- ❌ 跳过 hooks（`--no-verify`）
- ❌ 在同一个 commit 里混入无关改动

---

## 五、常见陷阱

这些是真实踩过的坑，别再踩一遍。

| 陷阱 | 现象 | 正确做法 |
|---|---|---|
| Windows 杀进程 | `pkill -f "node server.js"` 无效，端口占用 `EADDRINUSE` | `taskkill //F //PID <pid>`，先 `netstat -ano \| grep 8787` 找 PID |
| 缓存时间戳 | 从磁盘恢复缓存时把 `at` 写成 `0`，导致永不命中 | 用真实时间戳（`updatedAt` 或文件 `mtime`） |
| 启动预热用 `force` | 强制回源触发 Yahoo 429 | 日线本来 12 小时有效，预热不带 `force` |
| 大对象序列化 | 130KB 响应体每次请求都 `JSON.stringify`，并发时成瓶颈 | 用 `MemCache.json()` 缓存序列化结果 |
| `asOf` 类型 | M5+ 状态里 `asOf` 是对象不是字符串，`new Date()` 得 `NaN` | 用 `fs.statSync(path).mtimeMs` |
| `node:sqlite` 警告 | 控制台打印 `ExperimentalWarning` | 正常现象，不影响功能 |
| `color-mix()` | 老浏览器不支持，浮层边框不变色 | 文字色走内联 `style`，不依赖 `color-mix` |
| 复制 WAL 库 | `data/dashboard.db` 只有 4KB，数据全在 `-wal` 里，直接复制得到空库 | 先 `PRAGMA wal_checkpoint(TRUNCATE)`，主库会涨到 372KB |
| gitignore 例外 | `!data/seed/**` 写在 `data/*.db` 之前无效 | 例外规则必须在忽略规则**之后**，且先放行父目录 |

---

## 六、快速自检清单

提交前逐项确认：

- [ ] `git pull --rebase` 已执行，无冲突
- [ ] `docs/REQ-*.md` 已写（含原始诉求 + 根因 + 方案 + 验收）
- [ ] `openspec/changes/<id>/proposal.md` 已写（含放弃的方案）
- [ ] `openspec/changes/<id>/tasks.md` 全部勾选
- [ ] 本地 `node server.js` 起得来，页面无 console error
- [ ] 已通过架构静态门禁 `node scripts/lint-arch.js`（壳层接入完整、`esc()` / `!important` / 硬编码 Hex 零增量债务）与相关离线单测
- [ ] 已打开改动页面实测：console 0 error、无横向溢出、桌面/手机关键交互正常（默认不跑 `scripts/verify-ui.js`，用户明确要求才跑）
- [ ] 桌面 + 手机视口都看过；改动类型的尺寸/对比度/排序/图表/交互实测数字已写入 REQ
- [ ] README/AGENTS 更新说明遵守精简规则：同一日期只能有一行大方向摘要，小细节合并为「细节优化」，不展开实现
- [ ] 共享配置/置顶条/跑马灯/顶部/页脚无重复实现，改动中可复用逻辑已抽组件，无新增硬编码或逐页补丁；新规范已沉淀到 `openspec/specs/`
- [ ] 发布门槛 G1–G8 全部通过（见 `openspec/specs/testing/spec.md`）
- [ ] 没有引入 npm 依赖 / 构建工具
- [ ] `.gitignore` 覆盖了新增的运行时产物
- [ ] commit message 符合语义化格式
- [ ] 已 push，且 CI（若有）通过

---

## 七、遇到不确定的情况

1. 先读 `openspec/specs/` —— 大概率已经有约定
2. 再读 `docs/` 里的历史需求记录 —— 可能之前有人踩过
3. 还是没有答案 → **开一个 issue 说明你的方案和顾虑**，不要直接改代码

宁可多问一句，不要制造一个没人知道为什么存在的实现。

---

## 八、更新说明（精简版）

README 与本文件同步维护「更新说明（精简版）」，按日期倒序（最新在上）记录**核心迭代变化**；同一日期**只能有一行**，只写大方向摘要，小细节合并为「细节优化」，不展开实现，任何实现细节统一归档到 [docs/CHANGELOG.md](docs/CHANGELOG.md)。每次迭代提交前，必须在两张表的顶部追加/更新核心变化，再执行 commit。

| 日期 | 核心迭代变化 |
|---|---|
| 2026-12-29 | 修复纳指 ETF V2 盘前实时预判跳水与华夏 513300 下跌日过度看空（量价因子前置回退、警示区下跌日阻尼 ×0.45、默认关闭静态价差割裂因子）；修复 QQQ 扩展时段新浪时间解析滞后 16h 误判并新增 Webull/CNBC 免登备源，调优 161130 早盘成交额门槛至 0.01 亿；新增 V2 横向三标的默认折叠算法日志；全站共享页脚新增数据源连通状态红绿点与一键重测（`/api/sources/status`）；`/m5` 与 `/etf`（含五主题页）新增首屏极简「模块 0」红/绿 B/S 信号大屏（上总 B/S + 下三栏分项，震荡归 B）；新增一键热更新部署 `scripts/deploy-live.js`、零 Token 线上版本自愈巡检 `scripts/watch-live-deploy.js` 与部署 skill；发布 Release 1.3.0（版本号同步 1.3.0，提供源码 tar.gz/zip 与 SHA-256 校验）；细节优化 |
| 2026-12-28 | 修复相似 K 线三只纳指 ETF 日线停在上一交易日（收盘后不更新）：抓取统一 curl 优先并拒绝 HTML/空响应、按 A 股交易日 15:05 收盘判定新鲜度并自动补齐、腾讯失败始终走新浪兜底且不覆盖 qfq 历史、stale 结果 60 秒自动重试；细节优化 |
| 2026-12-27 | 策略与风控与纳指 ETF（含五主题页）新增共享「相似 K 线形态匹配与关键点位推演」模块（压力/0.618/支撑/量度/失效、去趋势四维匹配、MA200 体制加权与经验贝叶斯收缩、Walk-Forward 自检）；纳指 ETF V2 新增每 15 分钟预测 K 图（兼容 10:30 停牌模板、线性终点锚定/纯形态切换与 Shadow 因子，V1 零改动）；策略增至 27 套、共享组件增至 38 个；新增接口推送式热更新部署与自动回滚（上传校验→不可变版本目录→健康/版本握手→失败自动回滚与手动回滚、发布脚本），以及数据库持久快照（部署前自动备份、每日定时快照、列表/下载/手动触发）；部署令牌设置只写脱敏（保存后仅掩码、不可查看明文）与自动更新使用指南；部署接口新增路径令牌兼容网关剥离请求头；共享相似 K 线日 K / 15m 升级统一悬停十字准星、高亮点、浮层四边翻转与鼠标/触控读数（并修复移动端摘要换行溢出）；共享相似 K 线日 K / 15m 接入共享横纵缩放与底部时间轴、重做头部信息层级并加宽移动端画布（M5 362px / 主题页 338px）、修复主题页嵌套缩放被外层容器重绘重置；相似 K 线顶部收敛为单一状态卡（左色条 + 实心方向胶囊 + 3 行键值）并将切换控件独立成行；相似 K 线双栏整块加统一外框（左右双栏共用单一外框、内部去重复边框且不缩窄移动端画布）；M5 策略与风控页模块重排（量化买卖点由模块 ③ 挪至 ②、撤退雷达顺延 ③，页内导航同步）；修复相似 K 线悬停准星、价格刻度等读数颜色不可见（未定义语义 token 收敛至 canonical token，并补齐五主题页 `--c-*` 语义 token 桥接）；新增全站 Tab（10 个）与模块（71 个）结构化注册表、数据源定义及设置面板动态排序（SQLite 持久化 + 内存缓存首屏注入与热生效）；相似 K 线双栏统一外框改用主题强调色 1px 描边提升各主题可见性；设置面板桌面弹窗由 720px 加宽至 1120px（移动端保持全宽）；修复布局注册表默认顺序覆盖 M5 模块重排（② 量化买卖点 / ③ 撤退雷达）；共享相似 K 线全档位斐波那契（0.382/0.5/0.618/0.786 及扩展 1.272/1.618）以亮琥珀底黑字胶囊与档位条完整展示、左右双栏分模块各自加主题强调色外框；设置面板桌面弹窗加宽至 1380px、加高至 calc(100vh - 24px) 并增大行内留白与输入宽度；全站新增共享 Aa 视图偏好面板（右上角入口，页面缩放默认 80% 三档、字体大小与模块间隔三档，localStorage 持久化，固定浮层反比缩放）；纳指 ETF 相似 K 线新增溢价走势半参数 OU+相似波段引擎与一核双视图（主图正交叠加开关 + 同步溢价副图 + 双 0.618 共振 + 可折叠独立溢价详图）；共享设置面板配色统一收敛到规范 `--c-*` 语义 Token（删除 `themes.css` 设置面板覆盖与 `.eyebrow` 类泄漏），修复白/黑主题下标题、未选中 Tab 与排序页文字不可见；全站顶栏新增运行时版本徽标（自动读取 `/api/version` 显示版本号+commit/旧版警示，支持移动端收敛与接口失败兜底）；顶栏精简为左上角纯 Logo（删除 Logo 旁全部介绍文字与静态兜底标题）、版本徽标移至最右上角独立角标区与更新时间同排、操作栏独占第二行不拥挤；相似 K 线双栏模块自适应等高（桌面顶部区与含溢价副图的图表按双栏最大值统一高度，脚注逐行对齐无底部空白，移动端保持单列自然高度）；PL/PA 期货改用腾讯数据源（`hf_XPT`/`hf_XPD` 实时行情 + 新浪 XPT/XPD 历史合并、北京时间转美盘交易日，消除 `yahoo:PL=F`/`PA=F` 连续失败告警）；已恢复数据源的旧 `ops:source:*` 告警自动归档；全站相似 K 线模块（M5 / 纳指 ETF 双栏 / 五主题页 / 独立溢价 / 接口与策略校准默认）默认推演周期统一为未来5日；相似 K 线解释说明按多空/方向语义着色（多红空绿、向上红+⬆️、向下绿+⬇️）并高亮判定价格、日K/15m压力线绿/支撑线红；细节优化 |
| 2026-12-26 | QQQ 三大稳健策略升级为四档阶梯波段「高抛低吸」引擎；完成架构现代组件化 P0–P3（Brotli/Gzip、零构建资产包、统一壳层与 App 运行时、架构门禁）；策略补齐至 26 套 / 14 分组；落地 AI-Native 智能盯盘闭环、L0–L4 物理数据底仓与尾 Tab `/factory` Three.js 3D 生产工厂、全站动态数据血缘图、AI 指标活体导航地图、华尔街 CIO 跨市场联动决策台（四象限政体/5 暗线/统一配仓/双杀压测/6 项量化微结构补盲雷达）、指标预警与技术全自动拉新自愈双模块拆分及报表大脑，并完成 AI 大脑前后端模块化重构；全站六大 Tab 反哺华尔街微结构指标、去 Yahoo 单点拦截兜底与 P0 漏读/MA20 空值修复；策略与风控模块 2 新增「本次反弹撤退雷达」（含境内东财股吧情绪源与诚实缺数标注）；新增全站可配置信息提示弹框；修复腾讯行情兜底未解析 IOPV；修复核心缓存长期陈旧与休市误报；细节优化 |
| 2026-12-25 | 资金流新增 CFTC 全球资产投机持仓；纳指 ETF V2 支持美股休市日境内定价；策略与风控新增量化美股买卖点分析系统；QQQ 三大稳健策略组件上线并统一全站模块编号折叠；共享组件库与 `/api` 组件库页发布；细节优化 |
| 2026-12-24 | 新增多策略回测与实盘加减仓引擎；策略库新增仅做多 Tab；顶部导航新增 A 股监控；修复 sharecode 透传回归；细节优化 |
| 2026-12-23 | 纳指 ETF V2 重构为配置化多因子引擎（溢价走廊与杀溢价回归、161130 均价因子）；策略与风控新增上涨驱动力拆解；补充 V1/V2 算法说明；细节优化 |
| 2026-12-22 | 非 ETF Tab 重组为 8 个并完成架构分层重构 Phase 1–6；新增线上 SQLite 备份下载；纳指 ETF V1/V2 校准、半点槽位、方向箭头与共享复盘增强；细节优化 |
| 2026-12-21 | 全站编号折叠节点与默认展开动效、预判 V1/V2 引导及差异对照、中期选举走势对比图、首页跳转 ETF、九紫离火扩员与 V2 停牌/跨日修复；细节优化 |
| 2026-12-20 | 纳指 ETF 预测升级（V2 夜盘双擎、未来一周与追赶预测、杀溢价评估）、全页编号折叠与共享节点组件、研究图表精简；细节优化 |
| 2026-12-19 | 纳指 ETF 每日复盘折叠区并入分标的开盘/收盘区间预判；细节优化 |
| 2026-12-18 | 全站折线图共享缩放与手势；纳指 ETF 对比与预测升级、每日复盘默认折叠；全站组件化与视觉优化；细节优化 |
| 2026-12-17 | 全站主题切换与五风格 ETF 主题页落地；新增全市场纳指 ETF 对比与走势图、共享顶栏/配置/置顶条/页内导航/自动回归与规范体系；细节优化 |
| 2026-12-16 | 纳指 ETF 实盘预测改为 15 分钟整点刷新，预判历史改为折线图并调整页面顺序与导航；细节优化 |
| 2026-12-15 | 发布 Release 1.2.0；新增设置面板与跨部署配置备份、机构新闻与美债基差监控；重构纳指 ETF 杀溢价算法与研究模块；细节优化 |
| 2026-12-14 | 新增九紫离火 Tab；ETF 预判改为场景×标的表格并增强多源容错；统一页脚与移动端适配；细节优化 |
| 2026-12-13 | 新增 QQQ 先行、机构持仓/新闻、美债回购 Tab；抽取公共 nav/ui-kit 并预热 SQLite 缓存；细节优化 |
| 2026-12-12 | 新增全球美元流动性监控页（指标历史曲线、CDS、收益率曲线、信贷周期、净流动性判定） |
| 2026-12-11 | 开源波动率总览 + M5+ 策略看板基础设施（零依赖 Node、原生前端、SQLite 缓存与种子基线） |
