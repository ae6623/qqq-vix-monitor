# Tasks：页内导航左侧悬浮图标栏与全站共享组件（page-nav-rail）

## 阶段 1：共享组件与主题页接入

- [x] 新增 `public/page-rail.js`（`window.SitePageRail.mount`：图标映射、锚点渲染、点击/滚动高亮）
- [x] 新增 `public/page-rail.css`（宽屏左侧悬浮栏、窄屏隐藏、五主题主容器左侧避让）
- [x] `theme-chrome.js` 调用 `SitePageRail.mount(pack.subs)`，移除内联高亮逻辑；顶部 `.tc-subnav` 仅窄屏显示
- [x] 5 个主题页 HTML 引入 `/page-rail.css`（theme-chrome.css 后）与 `/page-rail.js`（theme-chrome.js 前）

## 阶段 2：视觉修正与全站旧页接入

- [x] 改为纯图标栏（无可见文字，`title`/`aria-label` 提示），半透明毛玻璃药丸背景、56px 宽、38×38 按钮
- [x] 修复浅色主题下非激活图标不可见：改用高对比图标色并量化对比度 ≥ 4.5
- [x] 配色跟随主题：`--rail-*` 变量按 `data-pack` / 旧页 `data-theme` 覆盖，V1/V3/V4 浅色透明框 + 深色图标 + 各自强调色，V2/V5 深色玻璃 + 主题强调色，默认暗色保持薄荷绿激活
- [x] `public/site-config.js` 新增 `RAILS`（`/etf` 8 个 + 10 个旧页 49 个，共 57 个锚点）并由 `public/nav.js` 统一挂载 `SitePageRail`
- [x] 11 个旧页补区块锚点 id（含 `/etf` 的 `etfForecastModule/etfVerdictCard/etfCompareSection`）；11 个旧页 HTML 引入 `/page-rail.css` 与 `/page-rail.js`
- [x] 旧页窄屏由组件生成 `.page-rail-mobile` 可换行文字锚点条
- [x] 旧页 `.wrap` 与五主题容器统一左侧安全区 `calc(var(--page-rail-w) + 26px)`

## 阶段 3：规范、回归与提交

- [x] `openspec/specs/components/spec.md` 登记 PageRail 与加载顺序；`etf-themed/spec.md`、`visual-design/spec.md`、`testing/spec.md` 同步全站 rail 与主题化口径及旧页断言
- [x] `scripts/verify-ui.js` 增加断言：旧页（含 `/etf?theme=default`）/主题页桌面 `#pageRail` 可见、手机 `#pageRail` 隐藏，旧页手机 `.page-rail-mobile` 可见，锚点数量 ≥3
- [x] 实测桌面 1440 / 手机 390：侧栏尺寸、主题化配色、与正文无重叠、页面无横向溢出、点击与滚动高亮生效；截图 `tmp/rail-theme-v1.png` / `v4` / `default`
- [x] 全矩阵 `node scripts/verify-ui.js` 32/32 通过（`/etf?theme=default` rail=true/8、mrail=true/8）

## 阶段 4：文档与提交

- [x] REQ 验收数据回填；`README.md` / `AGENTS.md` 顶部更新行追加
- [x] 语义化 commit 并 push
