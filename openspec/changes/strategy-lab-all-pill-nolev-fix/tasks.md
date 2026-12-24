# Tasks: strategy-lab-all-pill-nolev-fix

## 1. 文档
- [x] 创建 `docs/REQ-2026-12-24-策略库全部筛选胶囊失效修复.md`（原始诉求、根因、方案、验收）
- [x] 创建 `openspec/changes/strategy-lab-all-pill-nolev-fix/{proposal,tasks}.md`（含放弃方案）

## 2. 修复
- [x] `public/strategy-lab.js` 的 `all` 胶囊分支：`st.lev === 'nolev'` 时同时置 `st.lev = 'all'`
- [x] 保留 `lev_long` / `all` 口径下点「全部」仅复位筛选不清空口径
- [x] 不改服务端、数据、V1 与样式

## 3. 测试与验收
- [x] Playwright 双视口：初始 `lev_long` 4 行 → 仅看推荐 2 行 → 全部 4 行且口径仍 `lev_long`
- [x] Playwright 双视口：`不加杠杆` 胶囊 16 行 → 点「全部」24 行、顶部切 `all`、胶囊 `全部 (24)` 高亮
- [x] Playwright 双视口：顶部 Tab 切 `nolev` 后点「全部」同样回 24 行
- [x] 0 console error / 0 pageerror / 0 站内失败请求、横向溢出 0
- [x] 实测数字写入 REQ

## 4. 规范与收尾
- [x] 更新 `openspec/specs/components/spec.md` 策略库筛选胶囊契约
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-24 单行、`docs/CHANGELOG.md`、`docs/README.md` 索引
- [x] 勾选 tasks，proposal/REQ 状态改「已实现」
- [x] `git status` 无运行时产物；语义化 commit 并 push
