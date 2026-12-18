# Tasks：纳指 ETF 多标的追赶与交叉预测

- [x] 写 REQ 与 openspec proposal/tasks
- [x] 共享 `UIKit.renderCompareChart` 新增通用 `markers`（圆点/文本/`<title>`/防重叠布局）与 `ui-chart.css` 标记样式
- [x] `public/etf-peers.js` 新增预测计算（单标的趋势回归、两两相对起点归一/回归、追平时间、带漂移首达概率、触底/触顶/相遇事件检测）与 `#etpProject` 渲染
- [x] 预测图复用共享 `UIKit.renderCompareChart`（历史相对起点变化 + 未来 20 个工作日推算曲线 + markers）
- [x] 与日期范围按钮、时间轴滑块、多选筛选、指标切换、排序/刷新联动；少于 2 只或 IOPV 隐藏；滑块拖动 rAF 合并重算
- [x] `public/etf-peers.css` 新增 `.etp-project-*` 主题化样式、marker kind token 映射与手机端单列
- [x] `scripts/verify-ui.js` 增加预测区 SVG/折线/趋势卡/两两卡片字段/标记类型/口径说明/溢出断言（旧页 + 5 主题页）
- [x] Playwright 实测全选、仅核心 3 只、1 只隐藏、3M 切换、滑块联动、IOPV 隐藏、实时溢价切换、悬停 tooltip、桌面/手机无溢出与 console error 0
- [x] 更新 `components` / `etf-themed` / `testing` 规范与 README / AGENTS 顶部更新说明
- [x] `node scripts/verify-ui.js` 全矩阵 32/32 通过
- [x] 语义化 commit 并 push
