# Tasks：QQQ 三策略图表交互、规则说明与模块编号完善

## 一、文档与方案
- [x] 编写 `docs/REQ-2026-12-25-QQQ三策略图表交互与规则说明.md`
- [x] 编写 `openspec/changes/qqq-top3-strategy-polish/{proposal,tasks}.md`
- [x] 阅读相关 specs 并确认共享组件/规范改动点

## 二、后端规则条件
- [x] `lib/qqq-top3-strategy.js` 输出每策略 `rules.formula/checks` 与 `positionPlan.sharedFormula`
- [x] 缓存键升级 `qqq-top3-strategy-v2`
- [x] 补单测断言规则结构与条件判定

## 三、前端交互与视觉
- [x] 看多红 / 看空绿高亮 token（badge、卡片、tooltip、读数条）
- [x] 时间轴刻度补齐（横轴、刻度线、缩放后仍完整）
- [x] 放大加减仓三角 + 点位价格标签 + 防重叠
- [x] 仓位计划计算说明 + 每条条件 ✅/❌（含动态成本条件）
- [x] 主题页补 ⑥ 编号与标题（复用 EtfNode.headHtml）
- [x] 图表加大（桌面 440 / 手机 300）
- [x] 指标点击保留/去掉（默认全开）+ 策略筛选（胶囊 + 顶部卡片）
- [x] 指标/策略筛选与触发虚线、标签、信号联动

## 四、验证与收尾
- [x] `node --check` 相关 JS、`node scripts/test-qqq-top3-strategy.js`
- [x] 起服务 curl `/api/health` 与 `/api/qqq-top3-strategy` 核对新字段
- [x] 旧页 + 五主题页桌面 1440×900 / 手机 390×844 浏览器验收（0 error、无溢出、筛选举例、截图）
- [x] 勾选 tasks、proposal 状态改已实现、REQ 补验收数字
- [x] 沉淀 specs、更新 CHANGELOG/README/AGENTS
- [x] 语义化 commit + push main
