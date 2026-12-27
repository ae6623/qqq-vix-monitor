# OpenSpec Tasks: `site-view-prefs`

- [x] `docs/REQ-2026-12-27-全站Aa视图偏好面板.md` 与 proposal/tasks 建立
- [x] 新增共享 `public/site-view-prefs.js`（默认 80% 缩放、三组三段配置、localStorage 持久化、恢复默认、CSSOM/MutationObserver 字号缩放、焦点与 ESC 交互）
- [x] 新增共享 `public/site-view-prefs.css`（根缩放与反比变量、固定浮层反比 zoom、各主题/交付包间隔基线、Aa 按钮与 `.vp-*` 面板语义 Token 样式、移动端适配）
- [x] `public/site-header.js` 右上角操作栏新增 Aa 入口 `[data-view-prefs-open]`
- [x] `server/html-shell.js` 旧页与主题页壳层清单按序接入 `site-view-prefs.{css,js}`
- [x] `lib/component-library.js` 登记组件与加载顺序，`scripts/test-component-library.js` 计数同步 39 / noImages 18
- [x] 规范沉淀（components / visual-design）与 README/AGENTS/CHANGELOG
- [x] 离线 lint + 单测 + 桌面/移动端/全主题浏览器实测并回填 REQ
- [x] 语义化 commit + push + 线上部署验收
