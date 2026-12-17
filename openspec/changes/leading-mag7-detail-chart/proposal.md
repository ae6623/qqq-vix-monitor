# Mag7 点击展开日线图（MA5 / MA20 / MA200）与股价涨跌色

- 状态：已实现
- 日期：2026-12-18

## 为什么做

纳指监控页 Mag7 卡片无下钻图表，用户要求点击任意股票给出带 MA5/MA20/MA200 的折线图；同时浅色主题下卡片文字（股价/代码）对比度不足，股价需按红涨绿跌着色，其他主题一并修复。

## 设计决策

- 复用 `ui-kit.js` 的 `renderDetailChart`，新增可选 `maLines` 参数配置均线序列；图表引擎、悬停、brush、QQQ 叠加全部复用，不写第二套折线代码。
- 均线数据由 `lib/leading.js` 后端计算并随 Mag7 的 `hist` 下发（`extraMa: [5,200]`，`m20` 复用已有序列），前端只读不重算。
- 缓存 `schema` 升到 3，确保旧缓存自动重取带 `m5/m200` 的历史。
- 股价 `up/down` 按 `chg1dPct`（涨红跌绿）；浅色主题使用主题 `--rose/--emerald` 与 `--text/--muted` 覆盖，暗色主题保留 `#f87171/#34d399`。

## 放弃的方案

- 在前端从 hist 重算均线：会与后端口径重复，且首屏多一次计算。
- 另写一套 Mag7 专用折线渲染：违反共享图表单一来源，已有 `renderDetailChart` 可扩展。
- 用固定 `#1a1a1a` 给股价着色：丢失红涨绿跌语义，用户明确要求涨跌色。
- 给浅色主题单独维护一套 Mag7 卡片样式文件：集中写进 `themes.css` 浅色覆盖段，遵循现有主题覆盖机制。

## 风险与回滚

- 风险：`leading` 缓存 schema 变化触发一次全量重取；已确认接口返回正常。`ui-kit.js` 改动向后兼容（`maLines` 为空时沿用默认 MA20/MA60）。
- 回滚：还原 `lib/leading.js`、`public/ui-kit.js`、`public/leading.js`、`public/leading.html`、`public/leading.css`、`public/themes.css` 本次提交。
