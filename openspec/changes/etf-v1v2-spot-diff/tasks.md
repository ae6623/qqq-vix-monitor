# 任务清单：V1 / V2 预判与现价差异对照

## 文档

- [x] 编写 `docs/REQ-2026-12-21-V1V2预判与现价差异对照.md`
- [x] 编写 `openspec/changes/etf-v1v2-spot-diff/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/components/spec.md`、`openspec/specs/ui-layout/spec.md`
- [x] 更新 `README.md` 与 `AGENTS.md` 2026-12-21 行

## 实现

- [x] 新增 `public/etf-diff.css` 语义 token、摘要 / 表格 / SVG 图表 / 响应式样式
- [x] 新增 `public/etf-diff.js`：数据归一化、偏差与胜负计算、摘要、表格、区间对照图、偏差条形图、折叠展开与 resize 重绘
- [x] `public/etf.html` 插入 `#etfDiffBox`（每日复盘之上）、引入样式与脚本、旧页节点编号顺延 ④–⑮
- [x] `public/etf.js` 调用 `EtfDiff.render(...)` 并更新每日复盘编号为 ⑤
- [x] 旧页下游编号（`etf-peers.js` 前缀）与注释同步更新
- [x] 图表可读性优化：V1/V2 双泳道标签、实心圆点 vs 斜纹菱形、行间连线直标 `V2−V1`、偏差条泳道标签与胜负描边

## 验收

- [x] `node --check public/etf-diff.js public/etf.js public/etf-peers.js`
- [x] 桌面 1440×900 实测：节点顺序、展开交互、表格/图表数值与 `/api/etf` 一致、0 console error / 0 pageerror / 0 失败请求、无横向溢出
- [x] 手机 390×844 实测：同上，表格容器内滚动不撑破页面
- [x] 刷新保持展开、resize 重绘、0 误差口径与对比度检查
- [x] 补全 REQ 验收数据、勾选 tasks

## 提交

- [x] 语义化 commit 并 push 到 main
