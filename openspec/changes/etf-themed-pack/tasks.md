# 任务清单：etf-themed-pack

- [x] 写需求文档与 openspec change（proposal 含放弃方案）
- [x] 复制交付包 5 套 HTML 与共享脚本到 `public/etf-themed/`，改绝对资源路径、加 `data-pack` 与 favicon
- [x] 新增 `public/etf-themed/pack-overrides.css`：`@media screen` 下 5 套页面宽度拉满
- [x] 新增 `public/etf-themed/theme-sync.js`：主题页同步 localStorage 与底部切换条
- [x] 新增 `lib/etf-pack-feed.js`：本站缓存 → 交付包原始 JSON（etf / vol / m5），只读缓存
- [x] `server.js` 增加 `/etf/editorial|terminal|briefing|tqqq|cyberhud` 与 `/data/public_etf.json|public_vol.json|public_m5.json` 路由
- [x] `public/nav.js`：`?theme=` 持久化、`/etf` 按主题跳转主题页、下拉选择 V1–V5 跳转
- [x] 验收：5 个主题页桌面 1440×900 + 手机 390×844 渲染正常、console 零 error、无横向溢出、页面数值与 `/api/etf` 一致、主题跳转/切换条互通
- [x] 更新 `.gitignore`（`data/backup-*/`、`.qoder-credits/`）、`openspec/specs/etf-themed/spec.md`、README.md、AGENTS.md 更新说明
- [x] 提交并 push main
