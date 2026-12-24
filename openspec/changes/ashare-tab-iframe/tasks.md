# Tasks: ashare-tab-iframe

## 1. 文档与配置
- [x] 创建 `docs/REQ-2026-12-24-A股监控Tab-iframe嵌入.md`
- [x] 创建 `openspec/changes/ashare-tab-iframe/{proposal,tasks}.md`
- [x] `public/site-config.js` 的 `TABS` 第 3 位插入 A股监控（`/ashare`），补 `RAILS['/ashare']`、`ANALYTICS_MODULES.ashareFrame`
- [x] `public/nav.js` 的 `PAGE_GLOSSARY` 补 `/ashare`

## 2. 页面与路由
- [x] 新增 `public/ashare.html`（共享壳层占位 + `section#ashareShell.card.ashare-shell[data-no-fold]` + iframe）
- [x] 新增 `public/ashare.css`（iframe 宿主样式，走主题 token，桌面/手机自适应）
- [x] 新增 `public/ashare.js`（LIVE/asof 更新、刷新重载 iframe、保留 sharecode）
- [x] `server/html-shell.js` 注册 `'ashare.html'`
- [x] `server/routes/pages.js` 注册 `/ashare` 与 `/ashare/`

## 3. 验收
- [x] `node server.js` 重启；`/api/health`、`/ashare` 200
- [x] Playwright 桌面 1440×900 / 手机 390×844：9 个 Tab 且第 3 为 A股监控；0 console error / pageerror / 失败请求；无横向溢出；iframe 加载外链内容；刷新按钮重载；切 Tab 保留 sharecode
- [x] `scripts/verify-ui.js` 补 `/ashare` 路由与 iframe 断言，`navLinks` 阈值改 9（默认不跑全量 verify-ui.js）
  - 实测：桌面 iframe 1304×638、手机 338×656；`#ashareShell` 未套 details；主题页 `/etf/editorial` 第 3 项同样出现（sharecode 保留）

## 4. 规范与收尾
- [x] 更新 `openspec/specs/ui-layout/spec.md`、`components/spec.md`、`testing/spec.md`、`visual-design/spec.md`
- [x] 更新 `README.md` / `AGENTS.md` 顶部 2026-12-24 更新行、`docs/CHANGELOG.md`、`docs/README.md`
- [x] `git status` 检查无运行时产物；语义化 commit 并 push
