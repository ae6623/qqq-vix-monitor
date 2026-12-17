# Tasks：顶部栏操作栏统一、标题精简与顶部/页脚/主题细节收敛

## 文档与规范
- [x] 写 REQ 与 openspec proposal/tasks
- [x] 更新 `openspec/specs/components/spec.md`（SiteHeader/SiteSettings、加载顺序、操作栏/LIVE/asof/QQQ 约定、页脚纯文本）
- [x] 更新 `openspec/specs/visual-design/spec.md`（标题、操作栏、V4 无黄/黑白、页脚）
- [x] 更新 `openspec/specs/testing/spec.md`（顶部栏、页脚与 V4 断言）
- [x] 更新 `openspec/specs/etf-themed/spec.md`、`ui-layout/spec.md`（V4 警告黑白、页脚单源）
- [x] 更新 `README.md` 与 `AGENTS.md` 顶部更新说明

## 实现
- [x] 新增 `public/site-header.js` 共享顶部栏模板与 `formatAsof`
- [x] 抽取 `public/site-settings.{js,css}` 共享设置面板并接入 16 页
- [x] 全部 16 个 HTML 引入 `site-header.js` / `site-settings.*`
- [x] `public/nav.js` 与 `public/etf-themed/theme-chrome.js` 改用 `SiteHeader.topbarHtml`；主题页补齐完整操作栏
- [x] `public/site-header.css` 操作栏右对齐、删除重复 `margin-left:auto`、统一移动端控件 32px、LIVE 贴左透明完整、桌面 asof 右上角无边框带日期
- [x] QQQ 开关 `currentColor` 并复用同主题主题选择按钮表面规则
- [x] `public/site-config.js` `/etf` `titleSub` 清空；同步 V5 静态旧标题
- [x] V4 全量去黄改黑白（`v4-tqqq.html`、`themes.css`、`site-header.css`、`theme-chrome.css`、`page-rail.css`、`site-forecast.css`、`etf-peers.css`、`site-config.js`）
- [x] 页脚纯文本灰色无背景无边框（`site-footer.css` 单源，删除 `themes.css` 五主题页脚覆盖）
- [x] `scripts/verify-ui.js` 增加标题/操作栏/LIVE/asof/QQQ 断言

## 验收
- [ ] `node scripts/verify-ui.js` 32/32 通过（最终轮按用户要求未重跑全矩阵，前期局部实测通过）
- [ ] Playwright 实测 320/360/390/768/1440 操作栏右对齐、控件等高、无横向溢出、无 console error
- [ ] 截图确认默认页与主题页移动端顶部栏
- [x] 将实测数字写入 REQ 与 proposal，状态改「已实现」
- [ ] 语义化 commit 并 push
