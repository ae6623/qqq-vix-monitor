# tasks：设置面板跨主题文字与表面配色统一修复

## 文档与基线
- [x] `git pull --rebase` 同步基线，确认无冲突
- [x] 编写 `docs/REQ-2026-12-27-设置面板主题文字可见性修复.md`
- [x] 编写 `openspec/changes/fix-settings-theme-contrast/{proposal,tasks}.md`
- [x] 定位主题下设置面板低对比的真实计算值与冲突规则

## 实现
- [x] `public/site-settings.css` 全量改用 `.cfg-modal` 局部 `--cfg-*` → 规范 `--c-*` 语义 Token
- [x] `public/site-settings.js` 头部 eyebrow 改用 `.cfg-eyebrow`
- [x] 收敛未定义 Token（`--c-text-muted` → `--c-muted`，`--c-surface-alt` → `--c-bg`）
- [x] 删除 `public/themes.css` 中 `.cfg-dialog` 五主题覆盖与 tqqq 专用 `.cfg-*` 覆盖

## 测试与验收
- [x] `node --check public/site-settings.js`
- [x] `node scripts/lint-arch.js` 通过且无 Hex / `!important` 增量
- [x] 相关离线单测（component-library / site-notice / config-writeonly）通过
- [x] Playwright 桌面 1440×900：旧页默认 + editorial/terminal/briefing/tqqq/cyberhud、五主题页，设置两个 Tab 对比度实测 ≥4.5、0 console/pageerror/失败请求、无横向溢出
- [x] Playwright 手机 390×844：设置面板两个 Tab 无横向溢出、对比度正常、Aa 面板与设置面板尺寸正常
- [x] 将实测数据写入 REQ，勾选全部 tasks，proposal/REQ 状态改为已实现

## 文档与发布
- [x] 更新 `openspec/specs/components/spec.md` 设置面板/主题适配约束
- [x] 更新 `openspec/specs/visual-design/spec.md` 浮层对比度/主题 Token 约束
- [ ] 更新 `README.md` / `AGENTS.md` 2026-12-27 精简行与 `docs/CHANGELOG.md`
- [ ] 语义化 commit、push main、部署线上并验证线上页面
