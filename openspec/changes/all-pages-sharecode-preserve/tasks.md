# Tasks: all-pages-sharecode-preserve

## 1. 文档与配置
- [x] 创建 `docs/REQ-2026-12-24-全站跳转保留sharecode.md`
- [x] 创建 `openspec/changes/all-pages-sharecode-preserve/{proposal,tasks}.md`
- [x] 新增 `public/site-query.js`（`window.SiteQuery`）

## 2. 共享组件接入
- [x] `server/html-shell.js` `BASE_JS` 在 `site-config.js` 前引入 `/site-query.js`
- [x] 5 个主题页 HTML 在 `common-modules.js` 前引入 `/site-query.js`
- [x] `public/nav.js` 删除私有 sharecode 持久化/点击兜底，统一走 `SiteQuery`
- [x] `public/etf-themed/theme-chrome.js` `withToken` 改走 `SiteQuery.append`
- [x] `public/etf-themed/common-modules.js` `withToken` 与模块下拉走 `SiteQuery`

## 3. 测试与验收
- [x] Playwright 验证 `/etf/cyberhud?sharecode=OAILIT5XPP` 所有站内链接、Tab、主题切换、模块下拉均带 sharecode
- [x] Playwright 验证旧页（`/m5`、`/etf?theme=default`）导航与内容区链接均保留 sharecode
- [x] 验证 `sessionStorage` 兜底与 `theme`/`token` 参数兼容
- [x] 桌面 1440×900 / 手机 390×844：0 console error / pageerror / 失败请求，无横向溢出
- [x] 实测数字回填 REQ

## 4. 规范与收尾
- [x] 更新 `openspec/specs/ui-layout/spec.md`、`components/spec.md`、`etf-themed/spec.md`
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-24 单行、`docs/CHANGELOG.md`、`docs/README.md` 索引
- [x] 勾选本 tasks，proposal 状态改「已实现」
- [x] `git status` 无运行时产物；语义化 commit 并 push
