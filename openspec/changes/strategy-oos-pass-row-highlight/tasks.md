# Tasks: strategy-oos-pass-row-highlight

## 1. 文档
- [x] 创建 `docs/REQ-2026-12-24-策略库样本外通过标识.md`
- [x] 创建 `openspec/changes/strategy-oos-pass-row-highlight/{proposal,tasks}.md`

## 2. 实现
- [x] `public/strategy-lab.js` 新增 `oosBadge`，表格样本外列与展开详情卡改为 ✅ / ❌
- [x] `rowHtml()` 给样本外通过行加 `is-pass` class，未通过行不变
- [x] `public/strategy-lab.css` 新增 `--sl-pass-row-bg` 温柔浅红 token，适配默认暗色与五主题；通过行 hover/展开保持浅红

## 3. 测试与验收
- [x] Playwright 验证 `/m5` 策略库通过行显示 ✅ 且有浅红底、未通过行显示 ❌ 且背景不变
- [x] 行展开/收起、hover、QQQ/SPY 切换后状态与颜色正确
- [x] 桌面 1440×900 / 手机 390×844：0 console error / pageerror / 站内失败请求，无横向溢出
- [x] 实测数字与颜色值回填 REQ

## 4. 规范与收尾
- [x] 更新 `openspec/specs/components/spec.md` 策略库契约
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-24 单行、`docs/CHANGELOG.md`、`docs/README.md` 索引
- [x] 勾选本 tasks，proposal 状态改「已实现」
- [x] `git status` 无运行时产物；语义化 commit 并 push
