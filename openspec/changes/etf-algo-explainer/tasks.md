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
