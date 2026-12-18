# Tasks：纳指 ETF 对比走势图多选标的筛选

- [x] 写 REQ 与 openspec proposal/tasks
- [x] `public/etf-peers.js` 新增 `pickerCodes()` / `syncPicker()`，复用 `chartHidden` 过滤折线、末端标签、tooltip 与无历史静态图例
- [x] 走势图右上角新增 `#etpChartPicker`（摘要、全选、仅核心、标的复选框）
- [x] `public/etf-peers.css` 新增筛选按钮/下拉面板/移动端适配样式
- [x] `scripts/verify-ui.js` 增加 `#etpChartPicker`、摘要格式与默认全选断言
- [x] Playwright 实测 `/etf` 桌面/手机多选、仅核心、全选与无溢出
- [x] 更新 `openspec/specs/etf-themed/spec.md`、`components/spec.md`、`testing/spec.md`
- [x] 更新 README / AGENTS 顶部更新说明行
- [x] `node scripts/verify-ui.js` 32/32 通过
- [x] 语义化 commit 并 push
