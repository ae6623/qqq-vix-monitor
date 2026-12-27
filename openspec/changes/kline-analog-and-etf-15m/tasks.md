# OpenSpec Tasks: `kline-analog-and-etf-15m`

## Phase 0：设计
- [x] 初版设计与数据源实测
- [x] v3 复审：15m 停牌模板实测、腾讯 m15 字段映射、去趋势相似度、ESS、基准超额、形态门禁、walk-forward、V2 字段与接口位置核对
- [x] 产出 Gemini 实施提示词

## Phase 1：/m5 QQQ 日 K
- [x] `lib/strategies/kline-analog.config.js`
- [x] `lib/strategies/kline-analog-core.js`：形态（触点+包含率门禁）、关键点位、相似匹配（门禁/四维/NMS/ESS/基准超额）、路径
- [x] `scripts/test-kline-analog.js` 覆盖设计 §7.1 中日 K 相关用例并通过
- [x] `lib/kline-analog.js` + `GET /api/kline-analog`（`server/routes/market-api.js`，TTL 30m，stale 降级）
- [x] `lib/strategies/kline-analog.js` 策略契约并登记 `lib/strategies/index.js`
- [x] `public/kline-analog.{js,css}` 共享组件（`mount`）
- [x] `server/html-shell.js` 注入 + `public/index.html` 新增 `#m5KlineAnalog`
- [x] `scripts/backtest-kline-analog.js` + `calibration` 字段与前端展示
- [x] `/m5` 浏览器实测（1440×900 / 390×844）

## Phase 2A：/etf 日 K
- [x] 腾讯 qfq 分页回补与增量写入 `market_bars(freq='1d')`，新浪兜底标 `unadjusted`
- [x] `GET /api/etf/analog?mode=daily`（溢价天花板 overlay、高溢价提示、159509 样本说明）
- [x] `public/etf.html` 新增 `#etfAnalogBox`；`mountTheme()` 自动挂载主题页；`THEMED_COMMON_CSS / THEMED_POST_JS` 注入
- [x] `/etf` 与 1 套主题页实测；确认 V1 零改动

## Phase 2B：/etf V2 15m
- [x] 新浪 / 腾讯 15m 解析（腾讯 O-C-H-L、手×100、时间戳 16 字符）与写库
- [x] `server/scheduler.js`：首次回补 1023 根，之后每根收线 +60s 增量 48 根
- [x] 交易时段模板分类（`halt12 / full16 / partial`）与槽位对齐
- [x] 15m 匹配（m=0 / m=1 / m≥2）、混池规则、线性终点锚定、预测 K 线、日内关键位
- [x] `GET /api/etf/analog?mode=15m`（只读 `kv('etf').forecastV2`）
- [x] `public/site-forecast.js` V2 分支加 `[15分钟预测K图 | 预判历史]` 与 `[锚定 V2 | 纯形态]` 切换；`SiteKlineAnalog.render15m`
- [x] Shadow 因子 `intraday_analog_15m`（`baseWeight: 0`，仅 raw 输入，`lib/etf.js` 透传）
- [x] Shadow 日志 `kv('etf-analog15m-shadow')` 与每日反事实评估、V2 面板只读统计
- [x] 15m 相关单测通过；`/etf` 与主题页实测

## Phase 3：登记、规范与发布
- [x] `lib/component-library.js`（同步 `scripts/test-component-library.js`）、`public/config/page-modules.js`
- [x] `lib/data/catalog.js` 血缘资产、`lib/data/fact-snapshot.js` WorldState 摘要
- [x] `openspec/specs/{components,data-and-cache,ui-layout}/spec.md` 沉淀
- [x] `node scripts/lint-arch.js` 0 error；全部单测通过；接口冒烟
- [x] REQ 第四节回填实测数据；README / AGENTS 当日更新行
- [x] 按 Phase 分 commit，push
