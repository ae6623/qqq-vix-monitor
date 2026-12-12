# 任务清单：tab 跳转保留 sharecode

- [x] 新增 `public/nav.js`：把 `location.search` 拼到 `.top-nav a[href^="/"]`
- [x] `vol.html` / `index.html` / `liquidity.html` 引入 `nav.js`
- [x] 规范：`openspec/specs/ui-layout/spec.md` 导航一节补「查询参数不得丢失」
- [x] 验收：带 `?sharecode=` 访问三页，tab href 均保留参数；点击跳转后地址栏参数仍在
- [x] 验收：无参数访问行为与改动前一致，console error = 0
- [ ] 提交并 push main
