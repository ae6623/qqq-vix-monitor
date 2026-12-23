# Tasks：etf-algo-explainer

## 阶段 0：文档与定位

- [x] 编写 `docs/REQ-2026-12-23-纳指ETF底部V1V2实时预判算法说明.md`
- [x] 建立 `openspec/changes/etf-algo-explainer/{proposal,tasks}.md`
- [x] 核对 `lib/etf.js` V1 实时预判公式与 V2 因子引擎字段
- [x] 确认 `/etf` 底部 DOM 顺序与 `etf.js` 移动质量提示逻辑

## 阶段 1：实现

- [x] `public/etf.html` 在 `#etfQualityBanner` 正上方新增 `#etfAlgoDoc`
- [x] `public/site-forecast.js` 新增 `renderAlgoDoc` 并导出
- [x] `public/site-forecast.css` 新增算法说明样式（仅用 `--sfc-*` token）
- [x] `public/modules/etf/etf-forecast.js` 在 `renderForecast` 调用 `renderAlgoDoc`
- [x] `public/etf.js` 保证 `#etfAlgoDoc` 位于 `#etfQualityBanner` 正上方

## 阶段 2：验收与收尾

- [x] 双视口浏览器实测（console 0 error / 无溢出 / 位置关系）
- [x] 示例数字与 `/api/etf` 2026-12-22 整点快照逐项比对一致
- [x] 更新规范、REQ 实测数字与文档索引
- [x] 更新 README/AGENTS 2026-12-23 摘要与 `docs/CHANGELOG.md` 详细记录
- [x] 语义化 commit 并 push origin main

## 阶段 3：昨日数据代入计算说明（用户追问补充）

- [x] 核对 `liveHistory` 缺少的计算入参，读取 SQLite 冻结快照复算 V1 13:00 / 14:00 / 15:00 与 V2 14:00 数值
- [x] `lib/etf.js` 新增只读历史入参 enrichment（`attachV1HourlyCalc` / `attachV2HourlyCalc`，±5s 匹配快照槽位，不改预测结果）
- [x] `public/site-forecast.js` 的 `renderAlgoDoc` 新增计算说明区（V1 完整代入链 + V2 双擎/停牌进度/现价锚链，动态选取示例时点）
- [x] `public/site-forecast.css` 新增 `.sfc-algo-calc*` 样式（仅 `--sfc-*` token，桌面两列 / ≤880px 单列）
- [x] `/api/etf` 冒烟与双视口浏览器实测（0 error / 无溢出 / 公式与结果表一致）
- [x] 更新 REQ、proposal、tasks、specs、README/AGENTS 摘要与 CHANGELOG
- [x] 语义化 commit 并 push origin main
