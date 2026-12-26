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
| 前端 | 原生 HTML / CSS / JS + 手写 SVG | 无构建步骤、无打包器、无前端框架；`server/html-shell.js` 统一壳层 + 33 个共享组件 |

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
- **统一壳层与声明式配置（33 共享组件）**：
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
| 2026-12-26 | QQQ 三大稳健策略升级为四档阶梯波段「高抛低吸」引擎（40%/60%/80%/100% 永不清仓，缓存 v8）；完成架构现代组件化 P0–P3 首阶段（Brotli/Gzip 与 5 零构建资产包、15 页统一 html-shell、lint-arch 门禁与统一 App 运行时）；全站组件去重与策略组件化补齐（13→26 策略 / 14 分组，新增共享指标库与统一宏观阈值，完成除 ETF V1 外全站量化算法深度优化）；落地 AI-Native 极简智能盯盘全链路重构（统一数据底座 `market-hub` + 2KB `WorldState` 事实层 + 纳指国泰/华夏/纳指科技三标的监控 Plan + 零 Token 哨兵 Diff + 6 白名单工具与分阶段专业量化 Prompt + DeepSeek 开箱即用且未配即关闭零 Token + 企业微信首选通道 + 全站五页签 `SiteAiDrawer` 含 SVG 图表复盘简报、问/答气泡流与不落库 `.env` 专属配置面板，精简 README 并同步 AGENTS 与 33 组件库）；细节优化 |
| 2026-12-25 | 资金流与仓位新增模块 5「CFTC 全球资产投机资金持仓」并扩展大宗商品组（金融组 TFF Leveraged Funds 纳斯达克100 / 标普500 / BTC / 10 年期美债 + 大宗商品组 Disaggregated Managed Money WTI原油 / 天然气 / 钯金 / 玉米共 8 标的、分组胶囊与分节口径说明，年度 ZIP 按年缓存 + Socrata 兜底，多空增减仓拆解 / 5 年分位 / 近 52 周净头寸折线，全主题共享组件）；纳指 ETF 预判 V2 新增美股休市日境内独立定价模式（绝对墙钟新鲜度屏蔽冻结海外源、已定价隔离与配置化境内权重矩阵，休市芯片/依据/因子拆解全主题适配）；策略与风控模块 2 新增「量化 · 美股买卖点分析系统」（周/日/30F 三周期共振定调、主副同步双图 6 图层、风控/分批计划/点位天梯/2 年无未来函数回测、16 只全池扫描雷达与观察池，零依赖共享组件全主题适配）并补齐三阶六级预B/预S 一阶预警信号与大盘广度定锚（主图中性胶囊、回测独立统计、风控/分批计划及全池扫描 12 列联动、SPX/NDX 买卖力道 2.0 与 McClellan 1.0 定锚条、弱势拐头排雷置顶与仓位 ×0.70、主图共享缩放与时间轴、量化日线腾讯主源与全池扫描首屏自动加载、深度拆解双栏自动均衡排布）；纳指 ETF 预判 V2 实时预判历史补齐 15:00 与收盘尾段（共享盘前末笔兜底与 V1/V2 实际收盘价）；纳指 ETF 模块 1 下方新增「QQQ 三大稳健策略」共享组件（超级趋势 / 50-20 均线 / 海龟突破，腾讯主源近期日线、近端样本净值回撤对照、下一触发点位与自定义成本仓位计划，旧页编号折叠 ⑥ 与五主题页同步适配，并完善看多红/看空绿高亮、时间轴与大号信号三角点位价、仓位计划公式与条件 ✅/❌、主题页图表加大与指标/策略筛选；量化买卖点首屏新增本地快照与广度/单票旧缓存先返，接口毫秒返回；ETF 与全部非 iframe Tab 统一模块编号与父子折叠层级（旧页与五主题页 ① 预判→② QQQ 三策略→③ 中期选举→④ 全市场对比，动态插入自动重排、子节点父前缀派生，其余 Tab 顶层编号折叠全量回归）；QQQ 三策略折线图新增信号归属与同日共振合并标注、按宽高错位防重叠与单策略筛选淡化高亮，「反弹 vs 反转」MA200 状态栏，浮层与仓位计划联动右侧减仓纪律及只读本地快照的左侧防洗盘参考（零新增请求）；QQQ 三策略核心信号算法调优（超级趋势 2 日确认、50-20 双均线条件与下一触发价闭合、海龟非周五 2ATR 硬止损、MA200 下超卖暂缓割肉与成本止盈仅在转弱/过热触发，规则/参数/缓存 v3 同步）；策略核心算法统一模块化与底部策略说明弹窗（`lib/strategies/` 统一契约 13 个策略 / 7 分组、纯核心拆分与 `GET /api/strategies` + `POST /api/strategies/evaluate`，全站页脚入口动画弹层展示定义/标准/公式/示例/参数/代码入口与 Tab/主题页锚点，支持筛选搜索与 sharecode 透传）；共享组件库文档与 `/api` 组件库页（`lib/component-library.js` 单一注册表、`GET /api/components`、28 组件/5 分类/20 张真实截图与调用说明、页脚「组件库」入口、全主题适配与返回首页 sharecode 透传）；全 Tab 模块缓存巡检与空数据初始化（共享 `kv-cache`/`local-history`/`cache-registry`、38 项缓存 38/38 命中、M5 状态与告警双写 SQLite、过期快照与全池扫描 SWR 不阻塞）；修复 QQQ 三大稳健策略采集入口 shiftDateStr 未定义导致 HTTP 500（核心导出日期辅助函数）；细节优化 |
| 2026-12-24 | 策略与风控模块 2 新增「多策略回测与实盘加减仓引擎」（2011–2026 16 年 11 组 24 套策略、四格决策卡 / 精准触发价 / 逐年与样本外校验，共享组件全主题适配）；策略库新增「杠杆做多（不做空）」Tab 并默认选中（4 套仅做多策略真实回测、仓位恒 ≥ 0%）；策略库信号确认写明方向/触发条件并整行高亮已满足条件；策略库样本外校验改 ✅/❌ 并通过行加温柔浅红底；策略库逐年收益对比默认仅列跑赢年份并支持展开全部与全年涨跌列；修复不加杠杆口径下全部筛选点不动；全站顶部导航第 3 位新增「A股监控」Tab（`/ashare`，iframe 嵌入）；修复全站（含五风格主题页、根路径与旧路由跳转）sharecode 透传回归；细节优化 |
| 2026-12-23 | 纳指 ETF 预判 V2 重构为配置化多因子引擎并接入 161130 场内均价因子，升级为溢价走廊与杀溢价回归专版（按标的溢价天花板与高溢价钝化 Beta、国泰-华夏价差走廊、161130 均价锚、实时天花板警示胶囊，旧溢价轨迹/结构因子默认关闭），新增成交额区间与盘中 U 型量价拟合因子（5/10/20 日均额四象限 + 15 分钟进度拟合与天花板分流 + 停牌/零成交安全门控），旧页与五主题页共享因子贡献拆解；修复 V2 动态溢价双计与因子权重（正交溢价输入、T-1 历史、暂停申购去惩罚与组上限、双擎同向阻尼、161130 置信度提权、V2 复盘回退）；旧页底部新增 V1/V2 实时预判算法说明、昨日整点实例与逐步代入计算说明；策略与风控新增上涨驱动力拆解模块（5 维模型、三窗口切换、多源日线交集与 VIX 复用、全主题共享组件）；新增因子引擎单测与双视口验收；精简 README/AGENTS 更新说明并归档详细记录；细节优化 |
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
