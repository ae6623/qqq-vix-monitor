# Tasks: 大宗与贵金属叠加监控 Tab + 纳指监控置顶（`commodities-qqq-tab`）

- [x] 将第 5 个 Tab 改名为「纳指监控」并移至导航第一位，末尾新增「大宗」
- [x] 在 `lib/leading.js` 导出公共工具函数，新建 `lib/commodities.js` 并在 `server.js` 注册 `/api/commodities`、`/commodities` 与预热
- [x] 新建 `public/commodities.html`、`public/commodities.js`、`public/commodities.css`
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/ui-layout/spec.md`
- [x] 本地起服务冒烟 `/api/commodities` 并双端浏览器验收 `/commodities` 与 `/leading`
- [x] 完成 openspec 与 REQ 文档，语义化提交并 push
