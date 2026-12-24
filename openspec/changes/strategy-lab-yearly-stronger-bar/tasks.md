# Tasks: strategy-lab-yearly-stronger-bar

## 1. 文档
- [x] 创建 `docs/REQ-2026-12-24-策略库逐年对比仅留更强一方.md`（含原始诉求、根因、方案、验收）
- [x] 创建 `openspec/changes/strategy-lab-yearly-stronger-bar/{proposal,tasks}.md`（含放弃方案）

## 2. 前端改造
- [x] `public/strategy-lab.js`：`ensureState()` 增加 `yearlyFull: new Set()`，按 `${id}:${sym}` 记忆展开态
- [x] `yearlyHtml()`：默认仅渲染 `beat === true` 的年份；`showAll` 时渲染全部；无跑赢年份给提示
- [x] `yearlyHtml()`：每个可见年份保留策略/买入持有双柱；`maxAbs` 按可见行动态计算
- [x] `yearlyHtml()`：右侧数值第一列 `bhPct`（全年 QQQ/SPY）、第二列 `stratPct`；新增列头 `全年 ${symLabel}` / `策略`
- [x] `yearlyToolsHtml()` + `.sl-block-head`：右上角「展开全部 (16) / 收起」按钮与 `aria-expanded`
- [x] `onContainerClick()`：处理 `[data-sl-yearly-toggle]` 切换 `yearlyFull` 并重渲染
- [x] `public/strategy-lab.css`：`.sl-block-head` / `.sl-yearly-toggle`（hover/focus-visible/reduced-motion）/ `.sl-yr-head`，仅用 `--sl-*` token
- [x] 保留 24 套策略、服务端接口、回测公式与快照键不变；不改 V1

## 3. 测试与验收
- [x] 接口冒烟 `/api/health` 200、`/api/strategy-lab` 24 套策略 / 11 组
- [x] Playwright：F02A QQQ 默认 3 行（2018/2022/2025）、右上角 `展开全部 (16)`；点击后 16 行且按钮变 `收起`；再点收起回 3 行
- [x] Playwright：每行双柱存在；右侧第一列数值等于该年 `bhPct`、第二列等于 `stratPct`；列头为 `全年 QQQ` / `策略`
- [x] Playwright：切 SPY 后列头为 `全年 SPY` 且第一列等于 SPY 年度 `bhPct`，展开状态与 QQQ 独立
- [x] 双视口（1440×900 / 390×844）：0 console error / 0 pageerror / 0 站内失败请求、0 横向溢出、组件无溢出、展开/收起正常
- [x] 按钮与列头文字对比度 ≥ 4.5
- [x] 实测数字写入 REQ
- [x] 运行 `node scripts/test-strategy-lab.js` 通过

## 4. 规范与收尾
- [x] 更新 `openspec/specs/components/spec.md` 策略库逐年对比契约
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-24 单行（细节归档 `docs/CHANGELOG.md`）、`docs/README.md` 索引
- [x] 勾选 tasks，proposal/REQ 状态改「已实现」
- [x] `git status` 无运行时产物；语义化 commit 并 push
