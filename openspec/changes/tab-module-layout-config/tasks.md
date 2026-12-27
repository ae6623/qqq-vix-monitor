# Tasks: `tab-module-layout-config`

## Phase 1：服务端注册表、持久化与接口
- [x] 新建 `lib/layout-registry.js`：定义 10 个 Tab 与全部模块（含 `tabId/tabCode/tabName/index/dataSources`、`moduleId/moduleCode/moduleName/index/dataSource`、`aliases`）、SQLite `kv('site-layout-v1')` 持久化、进程内存缓存与安全合并逻辑
- [x] `server/routes/ops-api.js` 新增 `GET /api/layout`、`POST /api/layout`、`POST /api/layout/reset`
- [x] `server/html-shell.js` 在 `renderPage` 与 `renderThemedPage` 内联注入 `window.__SITE_LAYOUT__`（走 DB 内存缓存）

## Phase 2：前端动态排序运行时
- [x] `public/site-config.js` 读取 `window.__SITE_LAYOUT__` 重排 `TABS` 并暴露 `getOrderedTabs` / `applyLayout`
- [x] `public/nav.js` 与 `public/etf-themed/theme-chrome.js` 按 `SITE_CONFIG` 排序渲染顶部 Tab，并监听 `site:layoutchange` 热重排
- [x] `public/site-module-fold.js` 按当前 Tab 模块定义重排 DOM 顺序并重编 ①②③…（兼容 `data-no-fold` 区块如 `/factory`），并监听 `site:layoutchange` 热重排

## Phase 3：设置面板 UI
- [x] `public/site-settings.js` 与 `public/site-settings.css` 在 `#cfgModal` 增加「Tab 与模块排序」页签：展示 Tab 定义/数据源/排序与选中 Tab 的模块定义/数据源/排序，支持上移/下移/置顶/名称编辑、保存入库刷缓存、恢复默认

## Phase 4：验证与归档
- [x] 离线单测（注册表完整性、保存/持久化/刷缓存/重置）与 `node scripts/lint-arch.js` 门禁通过
- [x] 浏览器实测：打开设置面板调整 Tab 与模块顺序 → 保存 → 刷新页面验证顺序走 DB 缓存持久生效 → 恢复默认验证还原，0 console error / 0px 横向溢出
- [x] 补齐 REQ 验收、勾选 tasks、同步 `README.md` / `AGENTS.md` 并 commit & push
