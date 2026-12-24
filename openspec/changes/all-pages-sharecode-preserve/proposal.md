# 提案：全站任意站内跳转保留 sharecode 查询参数

- 状态：已实现
- 日期：2026-12-24
- 关联需求：[REQ-2026-12-24-全站跳转保留sharecode](../../../docs/REQ-2026-12-24-全站跳转保留sharecode.md)

## 为什么做

线上网关要求访问任意页面都携带 `?sharecode=`。历史修复只覆盖旧页 `nav.js` 的 `.top-nav`；主题页使用独立的 `theme-chrome.js` 壳层，导航、主题切换、模块下拉与静态内容链接均会丢 sharecode，点击后被网关拦截。

## 设计决策

1. **新增共享脚本 `public/site-query.js` 作为单一来源**
   旧页、5 个主题页、模块下拉、主题切换、静态内容链接全部通过 `window.SiteQuery` 的 `append/search/apply` 处理，删除 `nav.js` / `theme-chrome.js` / `common-modules.js` 各自的 token/sharecode 拼接逻辑，禁止再出现第二份实现。
2. **保留链接自身 query，再合入当前透传参数**
   旧 `nav.js` 直接 `url.search = activeQs` 会覆盖链接自带查询串（例如 `/etf?theme=default`）。新实现保留链接原 query/hash，再合入当前 `sharecode`/`token` 等参数，兼容已有主题直链。
3. **过滤一次性参数**
   透传当前 `location.search` 时剔除 `theme` 与 `cfg_after`/`cfg_rollback`/`cfg_msg`，避免配置保存后的临时参数或主题直选参数污染其他页面；`sharecode` 与 `token` 保留。
4. **sessionStorage 兜底全站统一**
   沿用历史键 `__dashboard_share_qs`；任一页面落地带 sharecode 即保存，后续同标签页访问无参数站内地址时自动补回并 `replaceState`（保留用户显式 `theme` 等已有参数，只补缺失的 sharecode）。
5. **文档级点击兜底 + 初始化批量改写**
   脚本对 `document` 与 `window.load` 执行 `apply`，改写静态链接；全局捕获阶段点击监听处理运行时生成的任意站内链接，避免遗漏动态 DOM 或中键/新标签打开。
6. **加载顺序固定**
   旧页在 `server/html-shell.js` `BASE_JS` 中置于 `site-config.js` 之前；主题页置于 `common-modules.js` 之前（`bindModuleDropdown` 与 pack 脚本执行时即可用）。

## 放弃的方案

- **把 `theme-chrome.js` 改成加载 `nav.js`**：`nav.js` 负责旧页 header/nav/glossary 注入，会在主题页重复渲染旧壳层并与 `theme-chrome.js` 冲突，且主题页不使用旧页导航 DOM。
- **只在 `theme-chrome.js` 与 HTML 内逐个链接补 sharecode**：会遗漏 `common-modules.js` 动态下拉、`#styleDock`、旧页内容区 `/vol` 等链接，且形成多处硬编码/重复实现，违反单一来源与「同类全量修」。
- **用服务端模板统一注入 query**：项目为纯静态 HTML 直出、无模板层；且客户端跳转/动态链接仍需前端改写，服务端方案无法覆盖 SPA 式站内跳转。
- **只在每个页面写一个点击监听**：会重复 14 份逻辑且新标签打开仍拿到裸 href；抽共享脚本可同时完成初始化改写与兜底。

## 风险与回滚

- 风险：页面存在外部链接或 `#` 锚点需跳过；`SiteQuery.append` 只改写同源 http(s) 站内链接，hash-only 不改写（浏览器自动保留当前 query）。`cfg_*` 从透传中剔除，不影响 SiteSettings 自身的 `new URL(location.href)` 刷新逻辑。
- 回滚：删除 `public/site-query.js` 及 14 页引用，恢复 `nav.js` 旧 sharecode 块即可，无数据影响。
