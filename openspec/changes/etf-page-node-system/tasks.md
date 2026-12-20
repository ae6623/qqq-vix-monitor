# 任务：纳指 ETF 全页编号折叠节点系统

## 1. 共享组件与脚本引用
- [x] 新增 `public/etf-node.js`（`EtfNode.formatIdx / summaryHtml / headHtml / mountSummaries`，不输出类型标签）
- [x] `etf.html` 与五个主题页在 `site-forecast.js` / `etf-peers.js` 之前引入 `/etf-node.js`
- [x] 旧页 `<main>` 挂 `.etp-chart-scope`，`etf-peers.css` 让该 scope 同时提供 `--ui-chart-*`

## 2. 旧页节点化（`public/etf.html` + `public/etf.js` + `public/site-forecast.js`）
- [x] `#etfForecastModule` 拆为 `#etfForecastMain`（V1 静态 ① + V2 折叠 ②）+ `#etfReviewBox`（③ 每日复盘）
- [x] `site-forecast.js` 支持 `opts.nodes`：V1 `.etp-node-static` 常显，V2 `.sfc-node-fold` 默认收起且 `_sfcOpen` 持久化
- [x] 每日复盘改为 ③ 节点，默认收起，保留 KPI 与分标的区间预判
- [x] ④ `#etfPeersCard` 包装 `#etfPeersModule`（`data-node-prefix="④"`）
- [x] ⑤–⑬ 全部改为 `.etp-fold.etp-node-fold.etf-page-node` 默认收起，保留全部业务 id/控件
- [x] 文档级捕获 `toggle`：展开时重绘杀溢价/分析/研究/对比/溢价/资金流/成交表/全市场对比内部图表

## 3. 全市场对比适配（`public/etf-peers.js`）
- [x] 改用 `EtfNode.summaryHtml`，删除本地 `nodeSummaryHtml` 与 kind 参数
- [x] 按 `data-node-prefix` 生成 ④-1…④-4 层级编号；无前缀主题页保持 ①–④
- [x] 8 个内部节点默认全部收起；暴露 `window.repaintEtfPeers` 供外层 ④ 展开时重绘
- [x] ④-1 走势 / ④-2 追赶 / ④-3 未来一周 / ④-4 汇总改为同级可见卡片（`#etpProject`、`#etpWeekForecast` 移出 ④-1 折叠体）
- [x] 节点前缀模式下去掉重复的 kicker/标题，仅保留元信息与徽标行

## 4. 样式（`public/etf-peers.css` / `public/etf.css` / `public/site-forecast.css`）
- [x] 删除 `.etp-node-kind` 样式，新增 `.etp-node-static` / `.etp-node-head`
- [x] 页面节点布局、内边距、工具栏、综合判定 kicker 行、每日复盘 KPI 与卡片 token 化
- [x] 桌面/手机无横向溢出；五风格与旧页浅色主题对比度 ≥ 4.5

## 5. 文档、验收与提交
- [x] 更新 `openspec/specs/components|ui-layout|etf-themed` 规范
- [x] 最小浏览器验证（桌面 1440×900 / 手机 390×844）：默认态、① 常显、编号、展开重绘、无 console error/溢出、对比度
- [x] 填写 REQ 验收结果；更新 README/AGENTS 2026-12-20 行；提交并 push
