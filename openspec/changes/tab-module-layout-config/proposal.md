# Proposal: Tab 与模块结构化定义及动态排序配置（`tab-module-layout-config`）

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-27-Tab与模块定义及动态排序配置.md`

## 背景与目标
为全站 10 个 Tab 与各 Tab 内部模块建立统一的结构化注册表（含 `TabId/TabCode/TabName/index/dataSources` 与 `ModuleId/ModuleCode/ModuleName/index/dataSource`），在共享设置面板中提供可视化排序与名称编辑，保存后持久化至 SQLite 并刷新服务端缓存，页面加载直接走 DB 缓存实现动态排序。

## 设计决策
1. **服务端单一注册表 + HTML 壳层内联注入**：在 `lib/layout-registry.js` 维护全站 10 Tab 及全部模块默认定义，持久化到 `db.kv('site-layout-v1')` 并常驻服务端内存缓存；`server/html-shell.js` 在输出旧页与五主题页 HTML 时直接内联 `window.__SITE_LAYOUT__`，避免客户端异步拉取导致的导航与模块二次重排闪烁。
2. **前端集中消费**：`site-config.js` / `nav.js` / `theme-chrome.js` 负责 Tab 排序与热重排；`site-module-fold.js` 负责页面内模块 DOM 重排与编号 ①②③… 重算（并兼容 `data-no-fold` 区块排序）。
3. **设置面板页签化扩展**：在共享 `#cfgModal` 增加「Tab 与模块排序」页签，复用全部既有弹窗壳层、toast 与权限语义，不另造第二套设置弹窗。

## 放弃的方案及理由
- **放弃仅存浏览器 `localStorage`**：跨设备/清理缓存会丢失，且违背“存入 DB 刷缓存、页面加载走 DB 缓存”的诉求。
- **放弃修改各 HTML 文件静态顺序或新建独立排序管理页**：违反组件单一来源原则，且无法热更新。
- **放弃引入第三方拖拽库（如 SortableJS）**：违反项目零 npm 依赖铁律；采用原生上移/下移/置顶/序号输入 + 可选原生 Drag & Drop 即可零依赖稳定完成。

## 风险与回滚
- **风险**：主题页（`v1–v5`）模块 DOM ID 与旧页 `/etf` 存在差异。缓解：在 `etf` 模块定义中补充 `aliases`（对应五主题页 section ID），重排时按 `id` 或 `aliases` 匹配。
- **回滚**：执行 `POST /api/layout/reset` 或清空 `kv('site-layout-v1')` 即可瞬间恢复默认顺序；代码层面直接 `git revert` 单次提交即可无损回滚。
