# AGENTS.md

**任何人类或 AI Agent 在本仓库提交代码前，必须完整阅读本文件。**

本文件是协作契约，不是建议。违反流程的改动会被拒绝合入。

---

## 一、这个项目是什么

美股波动率与 M5+ 策略监控看板。零第三方依赖的 Node.js HTTP 服务 + 原生 JS 前端。

| 层 | 技术 | 说明 |
|---|---|---|
| 服务端 | Node.js 22+，零框架 | 原生 `http` 模块，`node:sqlite` 内置数据库 |
| 存储 | SQLite（`node:sqlite`）+ JSON 降级 | 无外部依赖，失败自动退回文件 |
| 前端 | 原生 HTML / CSS / JS | 无构建步骤，无打包器 |
| 图表 | 手写 SVG | 没有 ECharts / D3 |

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
5. **代码要整洁、面向好架构**：不写临时复制品、死代码、散落 magic number / 硬编码颜色文案；抽取后删除旧实现并更新全部引用页面（旧页 11 个 + 主题页 5 个）与规范，不留“两套都对”的过渡态。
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
6. 测试 + 发布门槛   node scripts/verify-ui.js 全矩阵通过 + 针对性实测 + 规范验收
7. 完成 openspec     勾选 tasks、补验收数据、沉淀 specs
8. 提交              语义化 commit
9. push              推送到 main（或提 PR）
```

**发布门槛（Release Gate）**：完整定义见 `openspec/specs/testing/spec.md` 第 5 节。任一不通过禁止 commit/push：
- G1 文档完整（REQ 原文诉求/根因/方案/实测验收；proposal 含放弃方案；tasks 全勾）
- G2 规范与组件：新约束已沉淀 specs；无重复实现（置顶条/配置/跑马灯等只保留单一来源）
- G3 接口冒烟：`/api/health` 200；改动接口经 `curl` 与页面数值一致
- G4 自动回归：`node scripts/verify-ui.js` 退出码 0（16 页 × 桌面/手机：0 console error/pageerror/失败请求、无横向溢出、11 Tab、置顶条与页脚断言、主题页模块完整）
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

### 服务端

- CommonJS（`require`），不用 ESM
- 所有上游请求必须走缓存层，**禁止在请求处理函数里直接调采集函数**
- 新增数据源必须在 `openspec/specs/data-and-cache/spec.md` 的 TTL 表登记
- 上游失败返回旧数据并标记 `stale: true`，不要抛 500

### 前端

- 原生 JS，`'use strict'`
- DOM 查询统一用 `const $ = (id) => document.getElementById(id)`
- 用户输入插入 HTML 前必须 `esc()` 转义
- 图表 hover 必须走 `requestAnimationFrame` 合并，`getBoundingClientRect` 要缓存
- **涨跌配色：涨红 `#f87171`、跌绿 `#34d399`**（A 股习惯，与欧美相反）
- 公共配置只读 `window.SITE_CONFIG`（`public/site-config.js`）；置顶条只走 `window.SitePinBanner`（`public/pin-banner.js`）；顶部/页脚只走共享组件 `site-header.css` / `SiteFooter`（`public/site-footer.{js,css}`），禁止在页面里复制 `THEMES/TABS/APP_VERSION`、置顶条、页脚或顶栏渲染/样式
- 新增共享脚本/样式必须更新全部旧页（11 个）与主题页（5 个）HTML 引用，加载顺序见 `openspec/specs/components/spec.md`
- 改公共组件/配置后必须跑全矩阵（`node scripts/verify-ui.js`），不只是看当前页

### 布局与视觉

- 区块顺序、卡片顺序、评级口径见 `openspec/specs/ui-layout/spec.md`
- 视觉/响应式/对比度/图表尺寸/信息条规则见 `openspec/specs/visual-design/spec.md`
- 五风格主题页壳层与模块见 `openspec/specs/etf-themed/spec.md`

---

## 四、多 Agent 协作规则

本项目允许多个 Agent 并行开发。为避免互相覆盖：

1. **一个 change 一个分支**：`feat/<change-id>` 或 `fix/<简述>`
2. **开工前先 `git pull --rebase`**，避免基于过期基线
3. **认领前先看 `openspec/changes/`**：同一个 change-id 已被别人占用的，不要重复开工
4. **不要修改别人正在进行的 change**。需要调整，先提 issue 或等对方合并
5. **冲突解决原则**：以 `openspec/specs/` 为准。specs 与代码冲突时，先改 specs（附理由），再改代码

### 禁止操作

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
- [ ] `node scripts/verify-ui.js` 退出码 0（桌面 1440×900 + 手机 390×844 全部 16 页通过）
- [ ] 桌面 + 手机视口都看过；改动类型的尺寸/对比度/排序/图表/交互实测数字已写入 REQ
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

README 与本文件同步维护「更新说明（精简版）」，按日期倒序（最新在上）记录**核心迭代变化**（只写一行，不展开细节）。每次迭代提交前，必须在两张表的顶部追加/更新核心变化，再执行 commit。

| 日期 | 核心迭代变化 |
|---|---|
| 2026-12-18 | 全站折线图复用横竖缩放与鼠标/手势：新增共享组件 `public/chart-zoom.js` + `ui-chart.css` 工具栏/光标样式并全 16 页按序加载，统一状态/视窗、工具栏横纵 `−/+ /重置 ×N`、滚轮与 ctrl/双指捏合横轴、Shift+滚轮纵轴、拖动平移、双击重置（AbortController 持久绑定、baseKey 切换自动重置、纵轴画布自适应加高）；接入 UIKit detail/compare、SiteChart.line、site-forecast、etf 多线、vol/app/liquidity/fed/buybacks 折线、etf-peers 预测图并删除 cta 死图表代码；修正拖动 span 偏移与稀疏时段回退；verify-ui.js 新增全站 sharedZoom 审计 32/32 通过 |
| 2026-12-18 | 纳指 ETF 预测图聚焦收敛与横轴缩放：去掉预测标记/配对卡「最近信号」冗余文案；删除「全部配对」模式（`#etpProjFocus` 仅列具体配对并默认首个，标记单对上限触底/触顶 ≤12、相遇 ≤4、最新点位 1）；预测图新增横轴缩放（`projXZoom/projXCenter` 最小 12 点、工具栏横轴 −/+/重置/×N、滚轮/ctrl+滚轮捏合、鼠标拖动平移、触屏双指捏合/单指平移、双击重置，`AbortController` 清理重绘监听，缩放只重绘图表不重算配对卡）；`verify-ui.js` 更新聚焦/无冗余文案/横轴缩放断言 |
| 2026-12-18 | 纳指 ETF 配对卡「下一次相遇预测（OU）」「相遇后趋势」改为上下分行（`stacked`，预测拆 ETA/概率行、趋势拆相对/A/B 三行），趋势方向与幅度按红涨绿跌语义色（`.tone-up`/`.tone-down`/`.tone-flat` 复用 `--etp-*` token）着色；`verify-ui.js` 增加分行与 tone 色断言 |
| 2026-12-18 | 纳指 ETF 全市场对比主走势图与追赶预测图默认仅展示核心标的折线（首次加载将非核心非 LOF 代码写入独立 `chartHidden`/`projHidden`，摘要 `已选 3/13`，两图筛选/全选互不影响）；`verify-ui.js` 默认核心筛选、折线数、趋势卡数断言同步更新 |
| 2026-12-18 | 纳指 ETF 预测图改造：触底/触顶检测改用残差标准差 σR 驱动 ZigZag（显著度 ≥1.2）与关键回归相遇（多对默认隐藏、聚焦单对最多 4 个），标记按红/绿/灰区分并锚定 A 曲线；新增 AR(1)/OU 均值回归预测（`predictPairTrajectory`：20 日路径、ETA 日期/交易日、20/60 日相遇概率、半衰期），当前有效配对未来段改画同色虚线 + 灰色预测区标注，新增 `#etpProjForecast` 摘要条、配对卡预测行与 `◇ 预计相遇` 标记；共享 `UIKit` 增加通用 `forecastFrom/forecastLabel` 与 `noEndLabel`，`verify-ui.js` 增加预测区/虚线/聚焦断言 |
| 2026-12-18 | 纳指 ETF 预测标记算法改造：`detectPairEvents` 改为线性去趋势残差 + 波动率自适应 ZigZag（自适应反转阈值/最小波段间隔/确认回撤/`prominence`）与死区滞回相遇；`bottom/top` 标记锚定主体 A 曲线并附 `spanTo`（悬停显示 A-B 价差连线 `.ui-chart-marker-span`），`cross` 落两曲线交点中值，禁止跨组合并平均 y；多对标 `图标 + A/B 简称`、按显著度+时间近度截断（每对 ≤2、≤4 对 3、总 ≤12），新增 `#etpProjFocus` 聚焦单对并精简标签；UIKit 标记层移到命中层之上并支持悬停连线，`verify-ui.js` 增加 span/聚焦/层级断言 |
| 2026-12-18 | 纳指 ETF 走势图纵轴缩放改为画布自适应：共享 `UIKit.renderCompareChart` 不再收窄纵轴 y 范围，改为全量 y 范围 + `H = T+B+(baseH−T−B)×yZoom` 加高画布（主图与预测图同步生效，`重置` 恢复基准高度），折线不裁切；`verify-ui.js` 增加缩放后倍率/viewBox 增高/绘图区比例/折线路径全在绘图区/重置断言 |
| 2026-12-18 | 纳指 ETF 追赶预测图标记增加贯穿绘图区的日期竖线 `.ui-chart-marker-line`（同色虚线），两两预测卡新增「相遇后趋势」（相对走强/走弱/震荡 + 各自 20 日趋势）且标记悬停含后续摘要；主走势图 `#etpChartPicker`（`chartHidden`）与预测图 `#etpProjPicker`（`projHidden`）拆为两套独立筛选/重绘互不影响，`UIKit` 导出 `resolveCompareWindow` |
| 2026-12-18 | 纳指 ETF 走势图下方新增多标的追赶与交叉预测 `#etpProject`（≥2 只可见且有历史时显示）：预测图复用共享 `UIKit.renderCompareChart`（历史相对区间起点变化 + 未来 20 个工作日外推 + 纵轴缩放/悬停），趋势芯片给出各标的上行/下行/震荡与 20 日推算，两两预测卡按追平时间优先展示前 10 组（总组数提示）含当前差距/追平估算/未来 20 日再相遇概率/最近信号；共享 `UIKit` 新增通用 `opts.markers`（触底 ⬆️ / 触顶 ⬇️ / 相遇 ◆，防重叠布局与 `--ui-chart-marker-color` 主题映射），`ui-chart.css` 补标记样式，与日期范围/时间轴滑块/多选筛选/指标切换联动 |
| 2026-12-18 | 纳指 ETF 全市场对比走势图 159941 固定为黑色（`CORE_COLORS` 单一映射，折线/末端标签/图例/表格色点一致） |
| 2026-12-18 | 纳指 ETF 全市场对比走势图升级：历史 60→250 个交易日（缓存键 `etf-nasdaq-period-v2`），走势图改由共享 `UIKit.renderCompareChart` 绘制（对齐日期原始值模式 + 内建底部时间轴滑块 `.ui-brush` + `#etpChartRange` `.liq-range` 3M/6M/1Y/全部 日期按钮 + `[data-ui-zoom]` 纵轴缩放 `+`/`−`/`重置`/`.ui-zoom-val`，纵轴按倍率收窄不改变日期范围），共享样式抽为 `public/ui-chart.css`（`.ui-chart-*`/`.ui-brush*`/`.liq-range` 单一来源，全站 16 页加载，5 主题页补 `ui-kit.js`）；新增多选标的筛选 `#etpChartPicker`（摘要 `已选 N/M`、全选/仅核心），只渲染所选标的折线/标签/tooltip/静态图例，图例点击与聚焦同步，日期区间与纵轴倍率跨指标/排序/刷新保持；`verify-ui.js` 更新共享组件/滑块/纵轴缩放断言 |
| 2026-12-18 | 共享页脚最下方新增风险声明行 `#footerNotice`（文案唯一来源 `SITE_CONFIG.FOOTER_NOTICE`）：「⚠️本站仅作为个人风险观察专用，所有指标与信号仅供参考与记录，不构成任何投资建议。九紫离火模块为命理研究与娱乐模块，同样不构成投资建议」，全站 16 页统一渲染为灰字自动换行，`verify-ui.js` 增加文案与最下方位置断言 |
| 2026-12-18 | 全站埋点组件 `site-analytics.js`（16 页统一）：PV/UV、主题维度、点击、曝光、复制（含复制内容）、浏览记录与页面流转路径；保存用户 IP/UA/referer/session；事件先写内存缓存并按 30 秒定时异步批量刷 SQLite（失败并回缓存），新增 `/api/analytics/collect`、`/api/analytics/summary`（日时间序列/页面/点击/曝光/复制/页面流转/主题排行/模块 CTR 排行）、`/api/analytics/count` 与 `/api/cache/stats.analytics`，保留 180 天；模块埋点采用点分命名（`主题.一级.二级.三级…`，层级无限扩展，大模块跨主题统一、主题前缀区分，`SITE_CONFIG.ANALYTICS_MODULES` 单一映射），点击归属最近模块并写入 `analytics_module_clicks`；共享页脚紧凑靠上对齐显示版本号、「访问次数（累计 PV）· 访问人数（累计去重 UV）· 当前在线（近 5 分钟去重访客，高亮）」、「最受欢迎的模块（模块内点击/曝光 CTR 最高）」与最下方「最受欢迎的主题（按主题访问次数，排除默认主题、不显示数字）」并收敛正文末尾留白，`verify-ui.js` 增加埋点与页脚统计/高亮/模块/主题断言；README 架构图（architecture / data-flow / component-interaction）与接口清单同步埋点链路 |
| 2026-12-18 | 默认主题与全部旧页去掉 `max-width: 1440px`：`.wrap` 与共享顶部栏/行情条改 `max-width:none; width:100%`，宽屏铺满视口 |
| 2026-12-18 | 全站顶部栏抽为共享 `site-header.{js,css}` + 共享设置面板 `site-settings.{js,css}`，16 页统一完整操作栏（LIVE/时间/QQQ/设置/刷新/主题）且整组靠右对齐、移动端控件 32px 同高；纳指 ETF 标题去掉「溢价与申赎监控」；手机端 LIVE 无背景线框贴最左并完整显示，桌面更新时间移至右上角无边框带日期；QQQ 叠加开关用 `currentColor` 与同主题最右侧主题选择按钮同表面配色；V4（TQQQ）彻底去黄改黑白/中性强调（覆盖主题页/旧页/预判/对比/壳层）；页脚改为透明无边框灰色版本号纯文本并删除各主题页脚覆盖 |
| 2026-12-18 | 预判模块抽为全站共享组件 `site-forecast.{js,css}`（旧默认页与五主题页唯一实现，删除 `etf-themed/etf-forecast.*`），沿用旧默认页精简三行预判 + ≤880px 分组列表，无横向滚动条，主题仅覆盖 `--sfc-*` 变量；实时预判历史始终展开（9 点前回退上一交易日 `isPreviousDay/fallback`），预判依据/历史标题/x 轴/悬停全部补日期；V1 移动端隐藏 `.hero`；`verify-ui.js` 增加历史/日期/无溢出/首位断言，32/32 通过 |
| 2026-12-18 | 主题页页脚去掉「当前风格 / 数据说明」多余话术，共享页脚只保留「版本号（免责声明）」：版本号读 `SITE_CONFIG.APP_VERSION`，免责声明读 `SITE_CONFIG.FOOTER_DISCLAIMER`，组件动态拼接不写死 |
| 2026-12-18 | 抽取全站共享页脚组件 `site-footer.{js,css}`（16 页统一 `footer#tcFooter.site-foot`，旧页/主题页收起两套 `.site-foot/.tc-footer` 样式，版本号文案改为 `Release 1.2.0（不构成任何投资建议，投资要谨慎再谨慎！）`，移动端长版本号自动换行）；修复全站顶部右上角控件：`.top-actions` 统一 flex、刷新按钮/主题选择框同高居中且文字不换行（覆盖 V4 交付包 40×40 内联规则）；修复 V4 及五主题页盘中预测折线图 0% 虚线与最小/最大百分比标签重叠（0% 线距两端至少 86px） |
| 2026-12-18 | 纳指监控 Mag7 模块点击卡片展开日线折线图（复用 `renderDetailChart`，`maLines` 展示 MA5 / MA20 / MA200，支持 3M/6M/1Y/全部区间与 QQQ 叠加），Mag7 股价按当日涨跌红涨绿跌并为 V1/V3/V4 浅色主题修复卡片文字/图表对比度 |
| 2026-12-18 | 纳指监控页区块顺序调整：Mag7 科技七巨头趋势站位上移一格、内部广度/跨市场先行与估值压制下移一格，固定 `#leadVerdict → #leadSemi → #leadMag7 → #leadBreadth`，页内 rail 锚点同步 |
| 2026-12-18 | V1 研究年鉴主题区块上下左右边框统一为灰色：新增单一 token `--v1-border: #8b92a0`（`site-header.css`，16 页共用），`themes.css` V1 区块与五主题页相关 token 全部改为 `var(--v1-border)`，改色只需改一处；保留 `2px/3px` 主线线宽与语义色红/蓝左边框 |
| 2026-12-18 | 顶部抽取共享组件 `public/site-header.css`（全部 16 页加载），旧页与五主题页统一渲染 `header.topbar.site-header` + `div.ticker.site-header` 同构 DOM，主题页设置 `data-theme` 复用旧页五主题 token，五主题 `/etf?theme=x` vs `/etf/x` 顶部 11 项属性 0 diff；修复切主题后点纳指 ETF Tab 跳回默认主题（`?theme=` 解析后清除 + `/etf` 链接按当前主题映射 `PACK_THEME_PATHS`）；M5+ `.hero/.grid-2/.charts-grid` 改 `repeat(2,minmax(0,1fr))` 等宽；V1 研究年鉴卡片改 2px 黑上下边 + `#8b92a0` 灰框并加深内部结构/主题页/预判/对比 token；主题页策略置顶条补齐 `--tc-pin-*` 配色与浅色主题可读覆盖，200/250 日线百分比输出 `.pin-pct.pos|neg` 绿涨红跌，10 页合成背景对比度全部 ≥ 4.5；V1 5 日杀溢价评估默认三只并排（`killAllMode=true`，可切单只）；`verify-ui.js` 32/32 通过 |
| 2026-12-18 | 五主题页顶部重构：品牌行补全 `落雨 · 纳指 ETF 溢价与申赎监控` + 副标题（读 `SITE_CONFIG.TABS`），导航移入独立全宽 `.tc-navrow` 第二行；V1–V5 品牌 logo/字号/圆点/顶栏底色/导航带/激活态 1:1 对齐旧页（V4 恢复 `#f2da1d` 黄带与黑框偏移 logo）；全站移除 `scrollIntoView`/横向滚动遮罩，修复移动端顶栏与网格 min-width、V4 fng 装饰圆等溢出源，6 主题全路由 320–1440 扫描 0 溢出，`verify-ui.js` 32/32 通过 |
| 2026-12-18 | 图表统一为共享组件 `SiteChart`（`public/site-chart.{js,css}`：`line/bars/funnel/tip` + 全局 `--chart-*` 尺寸/配色配置 + `ResizeObserver` 自动重建），五主题页改调组件并删除 `etf-themed/charts.js` 与 V5 内联图表代码（统一主折线 270px/柱状 164px），`verify-ui.js` 增加主题页组件守门断言，全矩阵 32/32 通过；默认主题页内导航高亮改为 web 红（`#ff0000` 底 + 黑色图标，对比度 5.25:1） |
| 2026-12-17 | 全站右上角新增主题切换按钮（默认暗色 + 其他 Tab 沿用 `public/themes.css` 五套主题样式层，localStorage 持久化与 `?theme=` 直选）；纳指 ETF 的 V1–V5 改为直接使用交付包 5 套完整 HTML（`/etf/editorial|terminal|briefing|tqqq|cyberhud`，`public/etf-themed/`），新增服务端数据桥 `/data/public_etf.json|public_vol.json|public_m5.json` 注入本站实时缓存，旧 `/etf` 按选中主题自动跳转，主题页切换到对应 HTML 并拉满页面宽度；五风格 ETF 页接入公共顶部栏/底部栏（全站 11 Tab + 右上角统一主题切换 + 页内锚点，配色随主题）、修复模块链接 404、五风格统一保留实时预判矩阵/09:00–15:00 折线图/每日复盘模块（`/api/etf` 实时渲染 + 悬停）、修复 V1/V3/V4 浅色主题对比度；纳指 ETF Tab 新增 A 股全市场纳指 ETF 对比模块（动态发现 14 只：代码/名称/价格/涨跌/IOPV/实时溢价/份额/成交量/成交额/换手率，东财主源+腾讯兜底，`/api/etf.nasdaqEtfs` 随 15 分钟快照刷新，旧页与五风格主题页共用并适配主题、排序与刷新联动）；全市场对比表升级为 9 列表头点击排序（升/降序切换、`aria-sort` 与方向指示，与成交额/份额/溢价/涨跌快捷按钮同步，缺失值置底）；全市场对比表新增日内/周内/月内/今年涨幅列（日内沿用行情、周/月/今年按腾讯日 K 自然周期基准计算并随周期缓存，12 列表头均可升降序排序）；主题页公共顶栏改为三行（页面标题独立行 + 右上角行情轮播补齐），折线图点位/收盘标签新增全角括号涨跌幅（红涨绿跌）并统一 sans 字体，修复 V1 浅色警告色与透明 hero、V3 字体发虚、V4 深色块改浅色半透明，主题切换新增静态/数据桥 ETag 304 与 sessionStorage 5 分钟预取缓存（首页空闲预热、主题页 hydrate 零重复请求）；V5 设为缺省主题（`?theme=default` 仍可用）；V5 顶部沙漏改为实时「溢价收敛漏斗」（当前溢价/分位、5日杀溢价概率/样本、压力位/收敛目标、扣费切换优势，随选中标的联动）；每日复盘改为 KPI+三标的卡片并接入 `/api/etf.review` 实时日期与命中（开盘 3/3、实时方向 3/3、区间 1/3、MAE 0.27pp），V1–V4 隐藏旧 12-16 静态复盘；条件统计/回测/替代 ETF 对比与 V5 因子表新增手写 SVG 柱状图；腾讯日 K 改用 `newfqkline` 解析换手率/成交额恢复 `flowHist`，旧页默认展开 513100 资金流、V5 净申赎页签真实折线；M5+ 图表等宽；全市场对比顶部新增近 60 日走势折线（累计涨幅/成交额/换手率/份额可切换，图例显隐 + 悬停逐日读数，服务端周期缓存同日留存历史序列）；修复 V5 移动端星轨矩阵内联网格定位压过媒体查询导致圆环遮挡 01 卡、04/05 挤入窄列的问题（640px 以下单列纵向 + 圆环置顶）；全市场对比走势图指标选项补齐对比表全部 11 个数值表头（默认最新价，图例直出最新值并按降序、IOPV 标注无历史、实时溢价按最新快照溢价锚定每日收盘价估算绘制（今日无收盘落到昨日）），对比池剔除 513290（纳指生物科技）；折线图折线末端与图例直接标注 `名称 (代码) 最新值`（自动避让、点击显隐）；场内基金 LOF（161130）纳入对比表并置灰标注「场内基金」、汇总不计入，走势图剔除场内基金并加高图表与标签间距；顶部全站导航与页内锚点窄屏自动换行不再裁切（旧页 `.top-nav` / `.ticker-nav` 与主题页 `.tc-nav` / `.tc-subnav` 均 `flex-wrap: wrap`，v4 激活态不跳行、`--tc-h` 锚点留白自适应）；确认 159696 纳指ETF易方达为场内 ETF（161130 为其联接 LOF，置灰剔除折线），表内正常参与对比与走势图并在口径注释说明；走势图核心 3 只（513100/513300/159509）折线加粗虚线、其余非核心标的实线（图例/末端标签不变），图表再调高至桌面 440 / 手机 330、末端标签最小间隔 字号+8 ；对比表核心监控 3 行与图例核心芯片新增主题化背景突出色与左侧强调条（文字沿用原主题色，对比度 ≥ 4.5） ；修复实时预判历史折线图 viewBox 宽度封顶 1400 导致宽屏下高度被等比放大的问题（改为跟随容器实际宽度，桌面 310 / 手机 230） ；实时预判历史折线图去掉 09:00 空刻度（服务端与前端小时槽改为 10:00–15:00、范围标签与口径注释同步） ；主题页第二行标题只保留「纳指 ETF」，去掉标题/Tab 旁多余的「· Vx 主题名」 ；全站「策略置顶」条开头新增 QQQ 现价/200日线/250日线及还差点数与百分比（`/api/state.market.qqq` 补 `ma250/ma250GapPct`），五主题页经 `theme-chrome.js` 统一补齐置顶条；修复 V1 桌面首屏 hero 右侧大片空白（两列 grid 放 badges，高度 238→175） ；修复主题页策略置顶条宽屏限宽居中与桌面宽度下跑马灯裁掉开头的问题（置顶条拉满宽度、文案压缩到 12px 桌面完整显示，仅窄屏滚动）；收整视觉/组件/开发/测试四份规范并写入 AGENTS 规范索引、9 步流程与 G1–G8 发布门槛；抽取全站配置 site-config.js 与策略置顶条共享组件 pin-banner.{js,css}（旧页/五主题页/跑马灯单一来源，删除 ui-kit/theme-chrome 重复实现）；新增 scripts/verify-ui.js（16 页×桌面/手机）自动回归，32/32 通过；修复九紫离火 tooltip 边缘溢出 ；全站页内锚点导航抽取共享组件 `page-rail.{js,css}`：宽屏（≥1180px）左侧 56px 主题化半透明毛玻璃纯图标栏（38×38；默认暗色/V2/V5 深色玻璃 + 亮图标，V1/V3/V4 浅色透明框 + 深色图标，激活色分别匹配各主题强调色，对比度 4.89–13.02:1），11 个旧页（含 `/etf?theme=default`）读 `SITE_CONFIG.RAILS`（57 个锚点 id 校验 0 缺失）、主题页读 `PACKS`，窄屏主题页沿用 `.tc-subnav`、旧页自动生成 `.page-rail-mobile` 换行胶囊；纳指监控半导体模块新增 MU/NVDA 指标卡、MU/NVDA 与 SOXX/SOXL 60 日同日收益相关及 5/20 日超额联动与对比折线，Mag7 站位扩为 8 只含美光 MU 且预判阈值/计数按列表长度动态化；修复 `lib/liquidity.js` `curlGet` 直连回退被 `HTTPS_PROXY` 隐式代理导致 FRED 超时的问题（`--noproxy '*'`）。 |
| 2026-12-16 | ETF 实盘预测提速为 09:00 起按整点 15 分钟对齐刷新（服务端 TTL/调度与前端自动刷新同步，页脚与缓存规范更新）；ETF 页每日复盘上移至实时预判下方，分标的区间预判卡片下移；预判与每日复盘模块整体置顶首屏可见；ETF Tab 置首，ETF 数据质量提示移至页底；ETF 实时预判新增 9–15 点历史值（时间按 15:00 → 09:00 倒序展示）；历史区默认展开并新增 09:00 → 15:00 正序手写 SVG 折线图：实线预测价 + 最后一段虚线实际收盘价（同 ETF 同色、红涨绿跌仅数值），点位/图例/悬停显示预测 / 收盘 / 误差（误差正橙负蓝，缺失小时不补点），最右侧最终收盘价后标 ETF 名称；预判历史模块仅保留折线图，移除下方倒序小时表格 |
| 2026-12-15 | 发布 Release 1.2.0（全站 11 模块源码包 + 含 DB/配置的脱敏完整包）；全站设置面板与跨部署配置备份恢复；机构新闻正文与 36 源；美债基差套利监控；纳指 ETF 杀溢价算法 P0–P2 重构（三口径、动态公允价值、传导对齐、归因、研究模块）、5 日杀溢价评估卡与历史类比回测概率/目标价位/回撤统计；README 补全 11 个模块介绍与截图、更新说明改倒序 |
| 2026-12-14 | 新增「九紫离火」Tab；ETF 预判改为场景×标的表格并增强多源容错；全站统一页脚版本号/底部说明/跑马灯与移动端适配 |
| 2026-12-13 | 新增 QQQ 先行、机构持仓/新闻、美债回购 Tab；抽取公共 nav/ui-kit 组件并预热 SQLite 缓存 |
| 2026-12-12 | 新增全球美元流动性监控页（指标展开历史曲线、CDS、收益率曲线、信贷周期、净流动性四层判定） |
| 2026-12-11 | 开源波动率总览 + M5+ 策略看板基础设施（零依赖 Node + 原生前端 + SQLite 缓存 + 内置种子数据基线） |
