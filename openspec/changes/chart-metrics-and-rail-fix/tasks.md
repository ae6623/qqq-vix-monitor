# Tasks：V5 图表尺寸统一、页内导航图标/高亮修复与图表悬停读数（chart-metrics-and-rail-fix）

## 阶段 1：V5 图表尺寸统一（主题级配置）

- [x] `v5-cyberhud.html` `:root` 新增共享变量 `--chart-height/tick-font/label-font/legend-font/ml/mr/mt/mb/main-height/tooltip-font`
- [x] 新增 `CHART_CFG` 读取计算样式，因子图 `buildFactorChart`、漏斗图 `renderFunnel`、主折线图 `renderCharts` 统一读取
- [x] `paintFactorCharts` 按 `.v5-factor-svg` 实际宽度重建 viewBox（1:1 不缩放），相同宽度/code 跳过重绘；resize 用 rAF 合并
- [x] 因子图标签按槽宽 `textW` 估算截断，窄槽（<100px）自动降为 tick 字号；三视口标签完整

## 阶段 2：图表悬停即时读数

- [x] 新增 `bindChartTip` 共享 tooltip 组件（鼠标/触摸、贴边翻转、`.t-title/.t-row/.t-note`）
- [x] 因子图每槽增加透明 `.v5-bar-slot` 命中层，悬停显示区间 + 样本 + 次日Δ/3日Δ/5日Δ 三行
- [x] 漏斗 polygon 改 `.funnel-hit`，`.funnel-svg text { pointer-events: none }`，悬停显示分层标题/数值/口径
- [x] 主折线图保持 `.chart-tooltip` 悬停读数，三视口实测 `display:block`

## 阶段 3：页内导航图标唯一与滚动高亮

- [x] `page-rail.js` 删除关键词正则，改为 37 个具名图标 `ICONS` 映射与 `iconFor(it)`
- [x] `site-config.js` 全部 `RAILS`（57）与 `PACKS[*].subs`（35）补显式第三项 icon key，共 92 项、同页重复 0
- [x] `scrollSpy` 改为实时 `getElementById` 解析目标，取 `top <= headerH+120` 最大者；触底高亮末项
- [x] 实测滚动高亮：`/etf/cyberhud` 8/8、`/etf/editorial` 8/8、`/liquidity` 7/7、`/etf?theme=default` 8/8

## 阶段 4：回归脚本与规范

- [x] `verify-ui.js` 增加 rail 图标唯一性（`railIconUnique === railLinks`）与锚点目标存在性断言
- [x] `verify-ui.js` 增加图表尺寸断言：`.chart-svg` / `.v5-factor-chart svg` 比例误差 ≤2%、有效字号 ≤13.5px
- [x] `openspec/specs/components/spec.md` 更新显式图标 key、同页唯一、实时 scrollspy
- [x] `openspec/specs/visual-design/spec.md` 更新主题级 `--chart-*` 共享配置与自绘即时 tooltip
- [x] `openspec/specs/testing/spec.md` 更新图表与 rail 硬性断言
- [x] 全矩阵 `node scripts/verify-ui.js` 32/32 通过
- [x] REQ 验收数据回填；`README.md` / `AGENTS.md` 顶部更新说明追加；语义化 commit 并 push
