# tasks：顶栏精简为纯 Logo 与右上角版本徽标

## 文档与基线
- [x] `git pull --rebase` 同步基线，确认无冲突
- [x] 编写 `docs/REQ-2026-12-27-顶栏精简与纯Logo.md`
- [x] 编写 `openspec/changes/simplify-header-logo-only/{proposal,tasks}.md`
- [x] 查规范与共享组件，确认由 `SiteHeader` 单点承载

## 实现
- [x] `public/site-header.js` `.brand` 仅保留 Logo，移除可见标题/副标题
- [x] 版本徽标移至右上角元信息区域，不再占用 `.top-actions`
- [x] `public/site-header.css` 调整桌面/移动布局与主题适配，无新增 Hex / `!important`
- [x] 更新 `lib/component-library.js` 与组件/视觉/测试规范中的顶栏契约

## 测试与验收
- [x] `node --check public/site-header.js` 与 `node scripts/lint-arch.js` 通过
- [x] Playwright 桌面 1440×900：旧页与五主题页仅显示左上角 Logo、版本徽标位于最右上角、无重叠/溢出、0 报错
- [x] Playwright 手机 390×844：仅显示 Logo、版本徽标不挤压操作行、无横向溢出、0 报错
- [x] 将实测数据写入 REQ，勾选全部 tasks，proposal/REQ 状态改为已实现

## 文档与发布
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-27 精简行与 `docs/CHANGELOG.md`
- [ ] 语义化 commit、push main
