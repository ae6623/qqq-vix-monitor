# Tasks: tabs-wallstreet-microstructure-p2

## 1. 六大业务 Tab 服务端联动与算法增强
- [x] `lib/vol-core.js`：休市 CBOE 收盘不再误报 `degraded: true`；反哺 `VXN/VIX`、`VIX9D/VIX`、`95% CVaR` 肥尾子卡
- [x] `lib/leading.js`：反哺 Mag7 两两相关/20日离散度与 O'Neil 25日机构派发日子卡
- [x] `lib/cta.js`：新增 CTA × CFTC 拥挤度双向轧空/踩踏象限矩阵与判定子卡
- [x] `lib/chandong.js` & `lib/strategies/retreat-radar.js`：缠动增加 60m 新浪兜底与友好降级；撤退雷达微观维度附注 O'Neil 派发日
- [x] `lib/etf.js`（严守 V1 零改动）：在 `review.v2` 追加只读 `factorAttribution` 与限购粘性参考
- [x] `lib/lihuo.js`：大盘撤退雷达 ≥60 红灯时附注克制风控对照提示

## 2. 全量门禁、单测与多 Tab 浏览器实测
- [x] 运行 `lint-arch.js` 与全部相关单测（`test-strategies`、`test-retreat-radar`、`test-chandong*`、`test-indicator-brain`、`test-cio-desk`、`test-quant-radar`、`test-ai-autopilot`）
- [x] Playwright 多 Tab 冒烟验证 `/vol`、`/leading`、`/flows`、`/m5`、`/lihuo`、`/factory`（0 console error、0px 溢出）
- [x] 更新 REQ、勾选 tasks、proposal 置已实现、同步 `README.md` 与 `AGENTS.md`，语义化提交并 push
