# tasks：右上角运行时版本号徽标

## 文档与基线
- [x] `git pull --rebase` 同步基线，确认无冲突
- [x] 编写 `docs/REQ-2026-12-27-右上角版本号显示.md`
- [x] 编写 `openspec/changes/add-header-version-badge/{proposal,tasks}.md`
- [x] 查规范与共享组件，确认由 `SiteHeader` 单点承载

## 实现
- [x] `public/site-header.js` `topbarHtml` 输出 `.ver-badge[data-site-version]`，自动请求 `/api/version` 更新版本、commit、legacy 与 title
- [x] `public/site-header.css` 新增 `.ver-badge` 基础样式、五主题分组配色与移动端收敛
- [x] 更新 `lib/component-library.js` 顶部组件契约说明

## 测试与验收
- [x] `node --check public/site-header.js`
- [x] `node scripts/lint-arch.js` 通过且无 Hex / `!important` 增量
- [x] 相关离线单测（component-library / site-notice / config-writeonly）通过
- [x] Playwright 桌面 1440×900：旧页默认 + 五主题、五主题页，版本徽标显示正确、0 console/pageerror/失败请求、无横向溢出
- [x] Playwright 手机 390×844：版本徽标不溢出、不换行挤压其他控件，0 报错
- [x] 模拟 `legacy:true` 与接口失败场景验证旧版标识与静态兜底
- [x] 将实测数据写入 REQ，勾选全部 tasks，proposal/REQ 状态改为已实现

## 文档与发布
- [x] 更新 `openspec/specs/components/spec.md` 顶部组件版本徽标契约
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-27 精简行与 `docs/CHANGELOG.md`
- [x] 语义化 commit、push main、部署线上并复核部署日志与线上版本
