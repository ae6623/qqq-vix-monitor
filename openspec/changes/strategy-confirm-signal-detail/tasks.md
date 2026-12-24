# Tasks: strategy-confirm-signal-detail

## 1. 文档
- [x] 创建 `docs/REQ-2026-12-24-策略库信号确认展示与高亮.md`
- [x] 创建 `openspec/changes/strategy-confirm-signal-detail/{proposal,tasks}.md`

## 2. 服务端确认事件与规则文案
- [x] `simulate()` 记录 `lastConfirm = { from, target, day }`，`analyzeSymbol → buildLive → buildRuleChecks` 透传
- [x] `buildRuleChecks()` 新增 `signalDirectionLabel` / `signalReasonText`，确认行区分为 `pending` / `confirmed` / `idle` 并写明方向、触发条件、进度或确认日
- [x] `CACHE.SNAP_KEY` 升为 `strategy-lab-v3`

## 3. 前端高亮与状态
- [x] `public/strategy-lab.js` `ruleChecksHtml()` 支持 `met / confirmed / pending / idle / unmet` 状态、图标与徽标
- [x] `public/strategy-lab.css` 用 `--sl-sky*` / `--sl-warn*` token 高亮符合及确认中条件，双视口不溢出

## 4. 测试与验收
- [x] `scripts/test-strategy-lab.js` 补测 pending / confirmed / 维持已确认 / idle 文案与状态，仅做多策略无做空文案
- [x] `node scripts/test-strategy-lab.js` 全部通过
- [x] `/api/health` 与 `/api/strategy-lab` 冒烟，LL1 确认行含方向/触发条件/确认日且 `state` 正确
- [x] Playwright 双视口（1440×900 / 390×844）实测展开 LL1/OL2 等策略：确认文案清晰、高亮正确、0 console error/pageerror/站内失败请求、0px 横向溢出
- [x] 实测数字写入 REQ

## 5. 规范与收尾
- [x] 更新 `openspec/specs/{components,data-and-cache}/spec.md`
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-24 单行、`docs/CHANGELOG.md`、`docs/README.md` 索引
- [x] 勾选 tasks，proposal 状态改「已实现」
- [x] `git status` 无运行时产物；语义化 commit 并 push
