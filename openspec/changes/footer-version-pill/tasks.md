# 任务清单：全站统一底部页脚组件

- [x] `public/nav.js`：顶栏移除版本号胶囊
- [x] `public/nav.js`：新增 `.site-foot` 页脚注入（所有页面自动显示）
- [x] `public/nav.js`：`APP_VERSION` 更新为 `v1.11.0 · 2026-12-14 10:12 · 0a05d3d`
- [x] `public/components.css`：新增 `.site-foot` 样式（与 `.wrap` 同宽、居中、移动端收窄）
- [x] `public/styles.css`：删除失效的 `.topbar .ver-pill` 隐藏规则
- [x] `openspec/specs/ui-layout/spec.md`：登记「全站页脚由 nav.js 统一渲染」约定
- [x] 双视口验收：`/etf`、`/`、`/liquidity`、`/m5` 底部均显示版本号，顶栏无版本号，0 溢出 0 console error
- [x] commit + push main
