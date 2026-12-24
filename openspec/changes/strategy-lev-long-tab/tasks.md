# Tasks: strategy-lev-long-tab

## 1. 文档
- [x] 创建 `docs/REQ-2026-12-24-策略库新增杠杆做多Tab.md`
- [x] 创建 `openspec/changes/strategy-lev-long-tab/{proposal,tasks}.md`

## 2. 配置与引擎
- [x] `lib/strategy-lab.config.js` 新增 `rec_lev_long` / `watch_lev_long` 分组与 `LL1/LL2/OL1/OL2` 策略，暴露 `allowShort`，规则文案标注仅做多不做空，`SNAP_KEY` 升为 `strategy-lab-v2`
- [x] `lib/strategy-lab.js` 快照/动作项透传 `allowShort`，`buildActionSummary` 新增 `levLongConsensusPct` 与 `verdictByScope`，临界列表不再提前截断

## 3. 前端三档 Tab
- [x] `public/strategy-lab.js` 顶栏新增「杠杆做多（不做空）」并默认选中，按顺序三档按钮
- [x] `levOk` 三档过滤联动四格决策卡、策略库分组/筛选计数
- [x] 共识卡主值/标题/进度条/副值与白话结论按口径切换
- [x] 桌面/手机三档按钮允许换行且不溢出

## 4. 测试与验收
- [x] `scripts/test-strategy-lab.js` 补测 4 套杠杆做多策略全历史仓位 ≥ 0、`levLongConsensusPct >= 0`、`verdictByScope` 三口径齐全、快照 24 策略/11 组
- [x] `/api/health` 与 `/api/strategy-lab` 冒烟，接口含新策略与字段
- [x] Playwright 双视口（1440×900 / 390×844）实测默认选中杠杆做多 Tab、切换三档、四格卡与表格联动、展开与 SPY 切换、无溢出 0 error
- [x] 实测数字写入 REQ

## 5. 规范与收尾
- [x] 更新 `openspec/specs/{components,data-and-cache,ui-layout}/spec.md`
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-24 单行、`docs/CHANGELOG.md`、`docs/README.md` 索引
- [x] 勾选 tasks，proposal 状态改「已实现」
- [x] `git status` 无运行时产物；语义化 commit 并 push
