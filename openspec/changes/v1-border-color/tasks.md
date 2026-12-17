# Tasks

## 单一 token 与换色
- [x] `public/site-header.css` 定义 `html[data-theme="editorial"] { --v1-border: #8b92a0; }`
- [x] `public/themes.css` V1 区块全部中性边框改用 `var(--v1-border, #8b92a0)`（含卡片上下 2px/3px 主线、`.card-head`、`th`、`.level-row.head`、结论卡/`.pulse`、页脚、内部结构）
- [x] `public/site-header.css` V1 顶栏/第二行/控件边框改用 token
- [x] 主题页 `theme-chrome.css` / `etf-forecast.css` / `etf-peers.css` / `v1-editorial.html` token 引用同一变量
- [x] 更新 `openspec/specs/visual-design/spec.md` 与 `testing/spec.md`（V1 灰色边框 #8b92a0 + 单一 token 约束）

## 验证与文档
- [x] Playwright 实测 `/m5?theme=editorial`、`/etf/editorial` 边框计算色 `rgb(139,146,160)`、无横向溢出、console error 0
- [x] `node scripts/verify-ui.js` 32/32 通过
- [x] 新增/更新 REQ 与 openspec change
- [x] 追加 `README.md` 与 `AGENTS.md` 更新说明行
