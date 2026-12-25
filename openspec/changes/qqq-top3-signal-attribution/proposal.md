# QQQ 三策略信号归属标注、反弹反转定调与左侧防洗盘提示

- 状态：已实现
- 日期：2026-12-25

## 为什么做

用户复盘 2026-12-14（QQQ 收盘 `$631.80`）发现：折线图只画了无署名的绿三角 `▼ $631.80`，容易误判为三策略共振看空（实际缓存数据中当日仅超趋触发减半，三策略此前均已看空 50%；方案示例所写「仅海龟、超趋看多 100%」与接口事实不同，实现以接口为准并在 REQ 说明）；同日多策略（`$647.05`）出现叠三角，相邻日期 `$677.90` / `$677.99` 标签紧贴；同时缺少基于 MA200 的「反弹 vs 反转」客观定调，以及 MA200 下方减半时「永不清仓、保留 50% 底仓、较成本 -5% 补满、对照左侧信号防洗盘」的提示。要求 100% 保留原三策略与 21 年回测规则及净值/回撤数值不变。

## 设计决策

1. **后端仅做展示字段扩展**：`buildChartData` 将内部 `add/reduce` 动作映射为信号 `buy/sell` 并附带 `strategyKey / strategyShort / targetPos / belowMa200`；`simulateStrategy` 的仓位与回测计算零改动。`buildRegime` 为纯函数并导出，`buildSnapshot` 输出根级 `regime`；旧缓存读取时纯派生补齐 `regime` 与归属字段，避免旧 SQLite 载荷缺字段。
2. **前端共享组件单一来源**：信号合并、标签生成、错位排版纯函数内置 `public/qqq-top3-strategy.js`，同时供浏览器与 Node 单测使用；旧页与五主题页共用，不做任何页面特判。
3. **信号合并口径**：按 `date + action` 分组，单策略 `海龟▼ $631.80` / `超趋▲ $677.90` / `均线▲ $677.99`，2 策略 `2/3共振▼ $647.05` 单个稍大三角，3 策略 `3/3全共振▲ $xxx` 带光环；同日反方向动作独立分组。
4. **防重叠口径**：标签按 x 排序，水平距离 `< 58px` 且垂直带相交即逐级错位（加仓向上、减仓向下），错位标签绘制细引线连接标记。碰撞按标签宽高计算（`estimateSignalLabelWidth` 估算或显式 `width/height`）；浏览器实测 SVG 文字盒高 15–16px，渲染时采用步长 `18px`、`lineH=17`（纯函数默认仍为 `14px` 兼容旧单测），避免方案示例 14px 造成 1–2px 压盖。
5. **策略筛选淡化**：选中单策略时保留所有指标/参考位/信号组绘制，其余策略加 `.q3s-faded { opacity: 0.15 }`，选中策略与公共基线正常高亮；含所选策略的合并组保持高亮。
6. **Regime 三态与配色**：`close >= MA200` → `bull` 红色系；`close < MA200` 且（`close >= MA50` 或 `close >= SuperTrend` 或 ≥1 策略看多）→ `rebound` 琥珀色系；否则 `defense` 绿色系。全部走 `--q3s-up / --q3s-warn / --q3s-down` 与既有/新增主题 token，新增 `--q3s-warn-bg/text/border` 覆盖默认暗色、旧页浅色与 V1–V5，对比度 ≥ 4.5。
7. **左侧参考只读零请求**：仓位计划卡读取 `localStorage['chandong-snapshot-v1']` 的 QQQ 快照（禅动 `signalsRecent` 最新信号与 `kpis.bottomDiv`），不发起任何额外 fetch；无缓存显示静态链接 `查看 策略与风控 · 禅动 QQQ 预B 与买卖力道 →` 指向 `/m5#m5ChandongSignal`。Tooltip 同样只读本地状态并在 MA200 下方减半日显示柔和纪律提示。
8. **测试锁死**：新增 `buildRegime` 三态、信号合并/标签/错位单测；固定 flat 260 根与 cycle 520 根确定性 K 线三策略 + 买入持有的周频净值/回撤 SHA-256 与四项统计值改动前基线写入单测，任何回测逻辑变动即失败。

## 放弃的方案

- **放弃修改 `simulateStrategy` 动作字段为 `buy/sell`**：现有单测与内部逻辑依赖 `add/reduce`，且模拟器属于回测核心；改为在 `buildChartData` 展示映射层转换，零风险保持回测纯净。
- **放弃在前端按逐策略循环继续画三角再各自加偏移**：无法消除同日同向叠三角与策略归属不明；必须按 `date + action` 先合并成组再渲染单标记。
- **放弃把信号合并/标签/regime 逻辑分别写进旧页与主题页**：违反单一来源，五主题页会再次分叉；全部收敛到共享 `public/qqq-top3-strategy.js` 与 `lib/qqq-top3-strategy.js`。
- **放弃让组件额外请求 `/api/chandong` 或 `/api/state` 获取左侧状态**：会新增慢请求并可能阻塞首屏，违背零新增请求约束；只读已有 localStorage 快照，无缓存给静态入口。
- **放弃用新固定色硬编码状态栏**：五主题 + 旧页浅/暗共 8 套配色会对比度失控；必须扩展 `--q3s-*` token 并复用现有 badge/up/down/amber 语义。
- **放弃只做人工比对不写回归单测**：回测规则是本次红线，必须用确定性数据哈希锁死 nav/drawdown 与统计值。

## 风险与回滚

- 风险：旧 SQLite 缓存缺少新字段导致页面无 regime；通过 `getQqqTop3Strategy` 纯派生补齐并在前端对缺失字段做兜底，无需清缓存或回源。
- 风险：合并组标签更长，窄屏 390px 可能超出绘图区；标签 x 做 padL/padW 钳制，错位偏移加引线并做边界 clamp，双视口实测溢出与重叠。
- 风险：策略筛选改为淡化后 y 轴比例纳入被淡化线导致视觉轻微变化；实际比例仍覆盖所有已开启指标，避免切换时坐标跳动。
- 风险：`public/qqq-top3-strategy.js` 增加 Node 导出分支需保证浏览器环境不受影响；用 `typeof module/window/document` 守卫并 `node --check`。
- 回滚：回退本次 commit 即可；无数据库 schema 变更、无接口删除、无缓存键变更。

## 影响文件

- `lib/qqq-top3-strategy.js`
- `public/qqq-top3-strategy.js`、`public/qqq-top3-strategy.css`
- `scripts/test-qqq-top3-strategy.js`
- `docs/REQ-2026-12-25-QQQ三策略折线图信号标注与防洗盘优化.md`、`docs/CHANGELOG.md`
- `openspec/changes/qqq-top3-signal-attribution/*`、`openspec/specs/{etf-themed,components,ui-layout,visual-design}/spec.md`
- `README.md`、`AGENTS.md` 更新说明行
