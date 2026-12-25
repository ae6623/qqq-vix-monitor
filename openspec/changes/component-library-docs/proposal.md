# Proposal：共享组件库文档与 /api 组件库页

- 日期：2026-12-25
- 状态：已实现

## 为什么做

共享组件的清单、契约、调用说明和截图只存在于规范文档与源码中，维护和外部审阅（如 Gemini）需要逐个文件翻阅；页脚也缺少组件库入口。需要单一结构化注册表 + `/api` 可视化文档页 + 底部全站入口，并在页面内可返回首页。

## 设计决策

1. **结构化注册表作为唯一事实来源**：`lib/component-library.js` 统一维护组件分类、规范、调用说明、示例、页面锚点与截图路径；页面与 `GET /api/components` 都读它，禁止在 HTML/JS 里再复制一份组件文案。`openspec/specs/components/spec.md` 继续作为规范文档，页面卡片展示其摘要并标注规范出处。
2. **`/api` 复用旧页共享壳层**：新增 `public/api.html`（带 `<!-- SHELL:HEAD -->` / `<!-- SHELL:SCRIPTS -->` 占位），通过 `PAGE_SHELL['api.html']` 注入全站页面壳层；自动获得 `SiteHeader`/`SiteFooter`/`SiteAnalytics`/`SiteQuery`/`StrategyGuide`/设置面板与主题切换，不需要第二套页头页脚。
3. **辅助页配置进 `SITE_CONFIG`**：`AUX_PAGES['/api']` 声明标题/副标题、`showLive:false`、`showRefresh:false`、`tickerId`、`tickerMarquee:false`；`nav.js` 统一从 `TABS` 或 `AUX_PAGES` 取当前页元数据并仅对 `tickerMarquee !== false` 的 `.vol-ticker` 做跑马灯克隆，不写 `if (path === '/api')` 的页面特判。
4. **页面结构不参与自动折叠**：`site-module-fold.js` 只包装 `main.wrap` 的直接 `SECTION` 子元素；组件库页在 `main.wrap` 内使用单一 `div#componentLibraryApp` 包裹区块，避免文档页被编号折叠包裹。
5. **页脚入口复用 `.sg-entry`**：`SiteFooter` 新增“组件库”链接，与“策略说明”按钮共同放在 `.foot-guide-links` 容器中，保持页脚紧凑；入口由共享 `SiteFooter` 输出，旧页与五主题页自动一致。
6. **真实截图作为图片示例**：截图存放 `public/component-library/`，通过注册表 `image` 字段引用；常规组件 1440×900、全宽横条（`pin-banner`/`site-footer`）720×900，页面按图片自然宽高展示缩略图 + 点击查看原图，不引入图片库/弹窗库。

## 放弃的方案

- **放弃单独写一份 `docs/COMPONENTS.md` 并在页面里复制表格**：两份清单会分叉；以 `lib/component-library.js` 为数据源、`openspec/specs/components/spec.md` 为规范正文，页面通过 API 展示即可。
- **放弃把 `/api` 做成主题页或 iframe**：组件库需要跟随全站主题切换并演示共享壳层，走旧页共享壳层最自然；iframe 会重复加载埋点且无法继承主题与 `sharecode`。
- **放弃把 `/api` 加到顶部 TABS 导航**：用户明确要求入口在底部；加入 TABS 会改变全站导航 9 个 Tab 的布局与回归断言。
- **放弃为组件库页单独写顶部/底部**：会违反单一事实来源并增加维护面；复用 `nav.js` + `SiteFooter` + `SiteHeader`。
- **放弃前端硬编码截图/组件数组**：无法通过接口给外部审阅；统一走 `GET /api/components`。
- **放弃引入图片缩放/灯箱插件**：零依赖约束，使用原生链接新窗口查看原图即可。

## 风险与回滚

- 风险：`/api` 路由与 `/api/*` 数据接口命名空间接近；`/api` 精确路径在 `pages.js` 兜底且现有接口均为 `/api/<name>`，不会冲突。
- 风险：`nav.js` 改动影响全部旧页；只增加 `AUX_PAGES` 回退分支，`TABS` 命中逻辑与其余选项保持原值，回归 `/etf` 与其它旧页顶部即可。
- 风险：页脚 DOM 增加容器可能影响既有断言；`#footerNotice` 仍为 `.site-foot-inner` 最后一个子元素，`#footStrategyGuide` ID 与属性保持不变，新增 `#footComponentLibrary` 并在测试/规范中补断言。
- 风险：浅色主题下组件库卡片对比度；全部文字使用主题 `--text/--muted` 与卡片 `--card/--line` 变量，实测默认暗色与 V1 研究年鉴。
- 回滚：回退本次 commit 即可；无数据库变更、无外部依赖、无已有路由删除。

## 影响文件

- 新增：`lib/component-library.js`、`server/routes/component-api.js`、`public/api.html`、`public/component-library.{js,css}`、`public/component-library/*.jpg`、`scripts/test-component-library.js`
- 修改：`server.js`、`server/routes/pages.js`、`server/html-shell.js`、`public/site-config.js`、`public/nav.js`、`public/site-footer.js`、`public/site-footer.css`
- 文档/规范：`docs/REQ-2026-12-25-组件库与API文档页.md`、`docs/CHANGELOG.md`、`README.md`、`AGENTS.md`、`openspec/specs/{components,development,testing}/spec.md`
