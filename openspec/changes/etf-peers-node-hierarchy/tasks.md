# 任务：全市场对比模块层级与折叠交互统一

## 1. 模板与状态（`public/etf-peers.js`）
- [x] 新增 `chartFoldOpen / weekModuleOpen / outlookOpen / tableBlockOpen` 状态与捕获 `toggle` 更新
- [x] `#etpChartCard` 内新增 `#etpChartFold`（① 模块，默认展开，展开时重绘图表）
- [x] `#etpProjectFold` 增加 ② 编号与「模块」标签
- [x] `#etpWeekForecast` 内新增 `#etpWeekModuleFold`（③ 模块，默认展开）
- [x] `#etpWeekOutlook` 改为 ③-1 折叠卡（默认展开），保留点位对照图与方向表
- [x] `#etpWeekTableCard`（③-2）、`#etpWeekChartFold`（③-2-1）、`#etpWeekMore`（③-3）补齐编号/状态提示
- [x] 汇总 KPI + 排序工具栏 + 对比表包进 `#etpTableFold`（④ 模块，默认展开）

## 2. 视觉状态（`public/etf-peers.css`）
- [x] `.etp-node-idx` 编号徽标、`.etp-node-kind` 类型标签、summary 长说明换行
- [x] 收起态 = 虚线边框 + 暗底 + 灰色徽标 + 中性提示；展开态 = 强调边框/左强调条 + 强调浅底标题栏 + 实心徽标 + 强调提示
- [x] 去掉 `#etpChartCard`、`#etpWeekForecast` 旧外框避免框中框；适配五风格主题与旧页浅色主题
- [x] 桌面/手机无横向溢出、对比度 ≥ 4.5

## 3. 验收与文档
- [x] Playwright 桌面 1440×900 / 手机 390×844：折叠/展开全部节点、状态持久化、0 console/page error、无横向溢出
- [x] 既有 `verify-forecast-compare.js` 回归 6 路由 × 双视口通过
- [x] 对比度审计通过；截图人工核验
- [x] 更新 specs（ui-layout / etf-themed / components）、REQ 验收、README/AGENTS 2026-12-20 行、tasks 全勾
