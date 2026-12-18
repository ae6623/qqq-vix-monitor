# Tasks：默认仅展示核心标的折线

- [x] 阅读 `openspec/specs/etf-themed/spec.md`、`components/spec.md`、`testing/spec.md` 并确认 `items[].core` 来源
- [x] 在 `public/etf-peers.js` 增加一次性 `applyDefaultCoreHidden(items)` 初始化两图隐藏集合
- [x] `render(data)` 调用初始化并更新筛选口径注释
- [x] 更新 `scripts/verify-ui.js` 默认核心筛选/折线/趋势断言
- [x] 更新 `etf-themed`、`testing`、`components` 规范与 README/AGENTS 更新说明
- [x] 运行 `node scripts/verify-ui.js` 全矩阵 32/32 通过
- [x] 桌面 1440 / 手机 390 实测默认 `已选 3/13`、主图 3 条线、预测图 3 核心 + 2 OU 虚线、全选独立生效、无溢出无报错
- [x] 补齐 REQ 验收数字并提交
