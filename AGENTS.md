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

---

## 二、强制开发流程

**顺序不可调换、不可跳过、不可合并。**

```
1. 拉最新代码        git pull --rebase
2. 编写需求文档      docs/REQ-YYYY-MM-DD-<主题>.md
3. openspec 拆解     openspec/changes/<change-id>/{proposal,tasks}.md
4. 开始实现          改代码
5. 测试              本地起服务 + 真实浏览器验收
6. 完成 openspec     勾选 tasks、补验收数据、必要时沉淀 specs
7. 提交              语义化 commit
8. push              推送到 main（或提 PR）
```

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

### 布局

区块顺序、卡片顺序、评级口径见 `openspec/specs/ui-layout/spec.md`，改动前先读。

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
- [ ] 桌面 + 手机视口都看过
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
| 2026-12-17 | 全站右上角新增主题切换按钮（默认暗色 + 其他 Tab 沿用 `public/themes.css` 五套主题样式层，localStorage 持久化与 `?theme=` 直选）；纳指 ETF 的 V1–V5 改为直接使用交付包 5 套完整 HTML（`/etf/editorial|terminal|briefing|tqqq|cyberhud`，`public/etf-themed/`），新增服务端数据桥 `/data/public_etf.json|public_vol.json|public_m5.json` 注入本站实时缓存，旧 `/etf` 按选中主题自动跳转，主题页切换到对应 HTML 并拉满页面宽度；五风格 ETF 页接入公共顶部栏/底部栏（全站 11 Tab + 右上角统一主题切换 + 页内锚点，配色随主题）、修复模块链接 404、五风格统一保留实时预判矩阵/09:00–15:00 折线图/每日复盘模块（`/api/etf` 实时渲染 + 悬停）、修复 V1/V3/V4 浅色主题对比度；纳指 ETF Tab 新增 A 股全市场纳指 ETF 对比模块（动态发现 14 只：代码/名称/价格/涨跌/IOPV/实时溢价/份额/成交量/成交额/换手率，东财主源+腾讯兜底，`/api/etf.nasdaqEtfs` 随 15 分钟快照刷新，旧页与五风格主题页共用并适配主题、排序与刷新联动）；全市场对比表升级为 9 列表头点击排序（升/降序切换、`aria-sort` 与方向指示，与成交额/份额/溢价/涨跌快捷按钮同步，缺失值置底）；全市场对比表新增日内/周内/月内/今年涨幅列（日内沿用行情、周/月/今年按腾讯日 K 自然周期基准计算并随周期缓存，12 列表头均可升降序排序）；主题页公共顶栏改为三行（页面标题独立行 + 右上角行情轮播补齐），折线图点位/收盘标签新增全角括号涨跌幅（红涨绿跌）并统一 sans 字体，修复 V1 浅色警告色与透明 hero、V3 字体发虚、V4 深色块改浅色半透明，主题切换新增静态/数据桥 ETag 304 与 sessionStorage 5 分钟预取缓存（首页空闲预热、主题页 hydrate 零重复请求）；V5 设为缺省主题（`?theme=default` 仍可用）；V5 顶部沙漏改为实时「溢价收敛漏斗」（当前溢价/分位、5日杀溢价概率/样本、压力位/收敛目标、扣费切换优势，随选中标的联动）；每日复盘改为 KPI+三标的卡片并接入 `/api/etf.review` 实时日期与命中（开盘 3/3、实时方向 3/3、区间 1/3、MAE 0.27pp），V1–V4 隐藏旧 12-16 静态复盘；条件统计/回测/替代 ETF 对比与 V5 因子表新增手写 SVG 柱状图；腾讯日 K 改用 `newfqkline` 解析换手率/成交额恢复 `flowHist`，旧页默认展开 513100 资金流、V5 净申赎页签真实折线；M5+ 图表等宽 |
| 2026-12-16 | ETF 实盘预测提速为 09:00 起按整点 15 分钟对齐刷新（服务端 TTL/调度与前端自动刷新同步，页脚与缓存规范更新）；ETF 页每日复盘上移至实时预判下方，分标的区间预判卡片下移；预判与每日复盘模块整体置顶首屏可见；ETF Tab 置首，ETF 数据质量提示移至页底；ETF 实时预判新增 9–15 点历史值（时间按 15:00 → 09:00 倒序展示）；历史区默认展开并新增 09:00 → 15:00 正序手写 SVG 折线图：实线预测价 + 最后一段虚线实际收盘价（同 ETF 同色、红涨绿跌仅数值），点位/图例/悬停显示预测 / 收盘 / 误差（误差正橙负蓝，缺失小时不补点），最右侧最终收盘价后标 ETF 名称；预判历史模块仅保留折线图，移除下方倒序小时表格 |
| 2026-12-15 | 发布 Release 1.2.0（全站 11 模块源码包 + 含 DB/配置的脱敏完整包）；全站设置面板与跨部署配置备份恢复；机构新闻正文与 36 源；美债基差套利监控；纳指 ETF 杀溢价算法 P0–P2 重构（三口径、动态公允价值、传导对齐、归因、研究模块）、5 日杀溢价评估卡与历史类比回测概率/目标价位/回撤统计；README 补全 11 个模块介绍与截图、更新说明改倒序 |
| 2026-12-14 | 新增「九紫离火」Tab；ETF 预判改为场景×标的表格并增强多源容错；全站统一页脚版本号/底部说明/跑马灯与移动端适配 |
| 2026-12-13 | 新增 QQQ 先行、机构持仓/新闻、美债回购 Tab；抽取公共 nav/ui-kit 组件并预热 SQLite 缓存 |
| 2026-12-12 | 新增全球美元流动性监控页（指标展开历史曲线、CDS、收益率曲线、信贷周期、净流动性四层判定） |
| 2026-12-11 | 开源波动率总览 + M5+ 策略看板基础设施（零依赖 Node + 原生前端 + SQLite 缓存 + 内置种子数据基线） |
