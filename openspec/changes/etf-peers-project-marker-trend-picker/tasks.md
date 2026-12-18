# Tasks：纳指 ETF 预测图标记竖线、相遇后趋势与独立标的筛选

- [x] 写 REQ 与 openspec proposal/tasks
- [x] `public/ui-kit.js` 标记增加 `.ui-chart-marker-line` 日期竖线并导出 `resolveCompareWindow`
- [x] `public/ui-chart.css` 增加 `.ui-chart-marker-line` 样式（虚线、同色 token、不拦截事件）
- [x] `public/etf-peers.js` `analyzePair` 计算相对/个体 20 日趋势，两两卡新增「相遇后趋势」，标记 tooltip 与口径说明更新
- [x] `public/etf-peers.js` 拆分 `chartHidden` / `projHidden`，通用 `pickerHtml` / `syncPickers`，主图与预测图各自 picker、各自重绘，预测图基于全部标的按自身筛选过滤
- [x] `public/etf-peers.css` 增加 `.etp-project-controls` 与 `.v.trend` 样式及手机适配
- [x] `scripts/verify-ui.js` 更新双筛选器、相遇后趋势、标记竖线断言
- [x] 语法检查 + Playwright 桌面/手机实测（竖线、趋势、独立筛选、无溢出、console error 0）
- [x] `node scripts/verify-ui.js` 全矩阵 32/32 通过
- [x] 更新 components / etf-themed / testing 规范与 README / AGENTS 顶部更新说明
- [x] 回填 REQ 验收数字，proposal 状态改「已实现」，tasks 全勾
- [x] 语义化 commit 并 push
