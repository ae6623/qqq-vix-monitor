# 任务：5 日杀溢价评估整体块 + 溢价预测对照折线图

## 1. 服务端预测与存档（`lib/etf.js`）
- [x] 引入 `nextCnTradingDates`；`history` 样本补充 `futurePathPp`
- [x] `buildKill5dForEtf` 基于 `btSim` 生成 `premiumForecast5d`（q10/q50/q90、chgPp、cumChgPp）
- [x] 新增 `etf-premium-forecast-archive-v1` 存档（6 条/60 天）与逐日实际回填，挂到各标的 `history`
- [x] `node --check lib/etf.js` 通过；`/api/etf` 返回 `premiumForecast5d`

## 2. 共享折线图泛化（`public/etf-peers.js` / `public/etf-peers.css`）
- [x] `renderOutlookPointSvg` / `bindOutlookPointHover` 支持 `mode:'premium'`、自定义标题/图例/domId、行热区点击回调
- [x] `window.EtfStackChart = { render, bindHover }` 导出
- [x] `--etp-*` token 作用域扩展 `.etp-module, .etp-chart-scope`（含五风格与旧页浅色主题）
- [x] 价格模式（`#etpWeekOutlookPoint`）行为与既有断言不变

## 3. 旧页杀溢价卡布局与文案（`public/etf.js` / `public/etf.css`）
- [x] `.kl-ov` 整体块：折线图 + 行展开明细（默认收起，`killOpenCodes` 保持）
- [x] 渲染与事件绑定：行点击切换明细、`aria`/提示、resize 防抖重绘
- [x] 结论概率换算为实际溢价目标（模型概率与历史回测概率均含「≤xx.xx%（当前 xx.xx% − x.xpp）」）
- [x] 样式适配桌面/手机、对比度 ≥ 4.5、无横向溢出

## 4. 验收与文档
- [x] 接口与页面数值一致（513100/513300/159509 当前溢价、目标门槛、预测点位）
- [x] Playwright 桌面 1440×900 / 手机 390×844：0 console error / 0 pageerror / 0 失败请求、无横向溢出、行点击展开/收起、悬停 tooltip、历史预测存档注入
- [x] 既有 `verify-forecast-compare.js` 回归通过（6 路由 × 两视口）
- [x] 对比度审计通过；截图人工核验
- [x] 更新 REQ 验收、specs、README/AGENTS 2026-12-20 行、tasks 全勾
