# Proposal：V5 图表尺寸统一、页内导航图标/高亮修复与图表悬停读数（chart-metrics-and-rail-fix）

- 状态：已实现
- 日期：2026-12-18

## 为什么做

用户截图反馈 `/etf/cyberhud` 1920 宽屏下因子柱状图明显比同页其他图表大、文字被放大截断；同时指出抽取页内导航组件后仍存在图标重复、滚动高亮不跟随、图表悬停没有数值。根因分别是：图表尺寸写死在 V5 各图表生成函数且无共享配置（viewBox 固定 460 被 CSS 拉满 857/617/302）；导航图标靠关键词正则推断导致同页多项命中同一图标；滚动高亮缓存了异步模块创建前的 `null` 节点并按错误顺序覆盖；V5 悬停用原生 `<title>` 且漏斗文字遮挡 polygon。回归脚本缺少图表比例与 rail 唯一性断言。

## 设计决策

- **主题级图表配置**：在 V5 `:root` 定义 `--chart-height/tick-font/label-font/legend-font/ml/mr/mt/mb/main-height/tooltip-font`，JS `CHART_CFG` 读取计算值；因子图与折线图共用，viewBox 宽度每次按 `.v5-factor-svg` 实际 `clientWidth` 重建，保证 1:1；标签按槽宽估算宽度截断、窄槽自动降字号。
- **显式图标 key**：`page-rail.js` 改为 37 个具名 SVG 图标表；`site-config.js` 92 个 rail 条目全部显式 `[label, href, iconKey]`，同页唯一；图标统一 `ICONS[it.icon] || FALLBACK_ICON`。
- **实时 scrollspy**：每次滚动实时 `getElementById` 解析目标，取 `top <= headerH + 120` 中 `top` 最大者；触底高亮末项；不缓存 DOM 节点。
- **即时 tooltip 组件化**：`bindChartTip` 统一创建 `.v5-chart-tip`，支持鼠标与触摸、贴边翻转；因子图用每槽透明 `rect.v5-bar-slot` 命中，漏斗 polygon 改 `.funnel-hit` 且 `text { pointer-events: none }`，替换原生 `<title>`。
- **脚本守门**：`verify-ui.js` 增加 rail 图标唯一/目标存在断言；对 `.chart-svg`、`.v5-factor-chart svg` 断言渲染尺寸与 viewBox 比例误差 ≤2%、有效字号 `computed × ratio ≤ 13.5px`。

## 放弃的方案

1. **在 `page-rail.js` 里继续扩充关键词正则**：同一个词根天然会被多个标签命中（策略总览/综合判定都是「总览/判定」类主页语义），且新增锚点随时回归；改为配置显式 icon key，脚本断言同页唯一。
2. **给 V5 每个图表分别传不同固定 px 高度/宽度**：只能各修各的，下次新增图表继续分叉；采用 `:root` CSS 变量 + `CHART_CFG` 作为主题级单一来源。
3. **继续用 CSS `width:100%;height:auto` 拉伸固定 viewBox**：本质就是放大失真来源；必须按容器实际宽度重建 viewBox，`height:auto` 只用于 1:1 显示。
4. **继续用原生 `<title>` 做 hover 读数**：延迟约 1 秒、不能展示多周期三行对照且移动端不可用；改为自绘即时 tooltip 组件。
5. **只在 `verify-ui.js` 里打印尺寸不失败**：用户已被「全绿但视觉错误」反复坑过；必须把比例与字号做成硬断言，违例即退出码非 0。

## 风险与回滚

- 风险：因子图 resize 时重复重绘。已用 `requestAnimationFrame` 合并并在 `paintFactorCharts` 中按 host 宽度 + 标的 code 缓存跳过相同尺寸。
- 风险：tooltip 遮挡/拦截点击。已设 `pointer-events:none`、`z-index:30`，并按容器边界翻转定位。
- 风险：窄屏标签截断。已用字符宽度估算与槽宽阈值自动降字号；390 实测 3 个区间标签完整。
- 回滚：`git revert` 本次提交即可恢复上一版 V5 内联尺寸与 `page-rail.js` 正则映射（但会重新引入已修复缺陷，不建议）。

## 验收命令

```bash
node server.js
node scripts/verify-ui.js --base=http://127.0.0.1:8787
```
