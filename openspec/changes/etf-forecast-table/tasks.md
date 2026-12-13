# 任务拆解：etf-forecast-table

## 阶段 1：实现

- [x] 1.1 `public/etf.js`：`renderForecast` 预判条改为 `mkRow` 生成「场景 / 依据 / 判断 / 3 只基金」行，移除跑马灯挂载
- [x] 1.2 `public/etf.js`：收盘行展示 `较开盘` 偏差、实时行展示 `较收盘` 偏差、实时依据展示 `较隔夜预期` 差（`fc-delta` 按正负染色）
- [x] 1.3 `public/etf.css`：新增 `.etf-fc-table / .fc-row / .fc-head / .fc-scene / .fc-basis / .fc-dir / .fc-val / .fc-delta`，删除旧 `.pin-text / .pin-diff / .etf-pin-row` 规则
- [x] 1.4 `public/etf.css`：`≤880px` 折叠为分组列表（场景 + 方向一行，依据一行，基金各占一行）

## 阶段 2：验收

- [x] 2.1 1440 / 1100 / 1000 / 950 / 900 / 881：表头可见、`scrollWidth === clientWidth`、表格内部溢出 0
- [x] 2.2 880 / 390 / 360：列表形态、无裁字、`scrollWidth === clientWidth`
- [x] 2.3 全部宽度 console error 0
- [x] 2.4 断点实测：原 960 → 840 → 880 两轮调整，841–860 的 5–12px 内部溢出消除
- [x] 2.5 回填 `docs/REQ-2026-12-14-ETF预判条改表格列表.md`
