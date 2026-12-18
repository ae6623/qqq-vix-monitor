# Tasks：纳指 ETF 预测标记算法改造

- [x] 写 REQ 与 openspec proposal/tasks
- [x] `public/etf-peers.js` 重写 `detectPairEvents`（去趋势残差 + 自适应 ZigZag + 死区相遇 + prominence）并在 `analyzePair` 传 `alpha`
- [x] `public/etf-peers.js` 新标记映射 `buildProjectionMarkers`（A 曲线锚定 / cross 交点 / 不跨组合并 / 显著度截断 / 聚焦配对）
- [x] 预测区聚焦下拉 `#etpProjFocus` 与样式、手机适配
- [x] `public/ui-kit.js` + `public/ui-chart.css` 支持 `markers[].spanTo` 悬停 A-B 价差连线
- [x] `scripts/verify-ui.js` 更新标记/聚焦断言
- [x] 语法检查 + Playwright 桌面/手机实测（事件/标记/聚焦/悬停/无溢出/console error 0）
- [x] `node scripts/verify-ui.js` 全矩阵 32/32 通过
- [x] 更新 components / etf-themed / testing 规范与 README / AGENTS 顶部更新说明
- [x] 回填 REQ 验收数字，proposal 状态改「已实现」，tasks 全勾
- [x] 语义化 commit 并 push
