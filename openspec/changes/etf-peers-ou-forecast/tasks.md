# Tasks：纳指 ETF 预测标记与 OU 预测

- [x] 写 REQ 与 openspec proposal/tasks
- [x] `public/etf-peers.js` 重写 `detectPairEvents`（残差 sigmaR + ZigZag + 显著度 + 关键回归 key_cross）
- [x] `public/etf-peers.js` 新增 `predictPairTrajectory`（AR(1)/OU ETA、20/60 日概率、半衰期、路径、边界降级）并在 `analyzePair` 接入
- [x] `public/etf-peers.js` 重写 `buildProjectionMarkers`（多对仅触底/触顶、聚焦含关键相遇、颜色/锚定/聚焦上限）
- [x] `public/etf-peers.js` 预测图接入有效配对 OU 虚线、预测区标注、`◇ 预计相遇`、预测摘要条、配对卡预测行与口径文案
- [x] `public/ui-kit.js` + `public/ui-chart.css` 支持通用预测区背景/标签与 `noEndLabel`
- [x] `public/etf-peers.css` 预测摘要条/预测行与手机适配
- [x] `scripts/verify-ui.js` 更新标记/预测区/OU 虚线/摘要条断言
- [x] 语法检查 + Playwright 桌面/手机实测（触底触顶数量/关键相遇/虚线/ETA/概率/无溢出/console error 0）
- [x] `node scripts/verify-ui.js` 全矩阵 32/32 通过
- [x] 更新 specs 与 README / AGENTS 顶部更新说明
- [x] 回填 REQ 验收数字，proposal 改「已实现」，tasks 全勾
- [x] 语义化 commit 并 push
