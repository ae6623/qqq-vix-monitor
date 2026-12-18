# Tasks：纳指 ETF 走势图扩展 250 日并增加日期范围图与缩放

- [x] 写 REQ 与 openspec proposal/tasks
- [x] `lib/etf-peers.js` `HIST_DAYS` 60 → 250，缓存键升级 `etf-nasdaq-period-v2`
- [x] `public/etf-peers.js` `chartView` 可见区间、动态标题与纵轴自适应
- [x] 底部日期范围图 `#etpRangeSvg`（选区/手柄/遮罩/拖动/平移/点轨道）
- [x] 缩放 `+` / `−` / `重置` 与 `#etpZoomPct`，状态跨指标/筛选/排序/刷新保持
- [x] `public/etf-peers.css` 日期范围图与缩放按钮样式、移动端适配
- [x] `scripts/verify-ui.js` 增加范围图/缩放/计数断言
- [x] Playwright 实测 `/etf` 桌面/手机与 `/etf/editorial` 手机：250 日、缩放、拖拽、重置、无溢出
- [x] 更新 data-and-cache / etf-themed / testing / components 规范
- [x] 更新 README / AGENTS 顶部更新说明行
- [x] `node scripts/verify-ui.js` 全矩阵通过
- [x] 语义化 commit 并 push
