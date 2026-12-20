# 提案：五风格主题页模块编号折叠适配

- 日期：2026-12-21
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-21-五主题页节点折叠适配.md`

## 为什么做

全站 10 个旧页已接入共享编号折叠节点，但 5 个五风格主题页仍整页平铺，且 `#etfPeersModule` 无父级编号前缀。需要把同一套折叠体验推广到主题页，同时保持交付包 DOM 与主题视觉不被破坏。

## 设计决策

1. `SITE_CONFIG.PACKS[pack].fold = { host, skip }` 声明每套主题主容器与需跳过折叠的隐藏 section（v1/v5 `sec-forecast`）。
2. 复用唯一 `public/site-module-fold.js`，新增 `resolveHost()` 按 pack 配置解析宿主、`tidyThemeHeader()` 去重主题标题、`aria-label` 与 `data-fold-title/sub` 作为标题来源；旧页逻辑不变。
3. 5 个主题 HTML 在 `/etf-peers.js` 之后加载 `/site-module-fold.js`，保证动态预判/对比模块已挂载并可纳入编号。
4. `etf-peers.js` 暴露 `setEtfPeersPrefix(prefix)`，包装到 ② 时将外层徽标写入 `data-node-prefix`，内部节点自动渲染 ②-1/②-2…。
5. `etf-peers.css` 补齐 `html[data-pack=v1..v5] .site-fold-node` 五套 token 与 V1 外边距规则；不改交付包内部逻辑。

## 放弃的方案

- **为五主题页复制一份 `theme-module-fold.js`**：与旧页折叠逻辑重复，后续动效/联动/标题规则要改两处；放弃。
- **在 `theme-chrome.js` 里做折叠包装**：壳层脚本在底部执行时机早于 `etf-peers.js` 动态模块插入，会漏包预判/对比且把壳层与模块折叠耦合；放弃。
- **全局隐藏所有主题页 `h2`**：V2 workspace-grid 与 V3 dual-grid 有两列标题，全局隐藏会破坏右侧卡片标题；改为仅单 `h2` section 去重；放弃。
- **每主题写死 CSS 选择器到折叠脚本**：新增主题需改组件；改为配置驱动，放弃硬编码。

## 风险与回滚

- 风险：交付包 CSS 依赖 section 作为主容器直接子级（如 `.panel:nth-of-type(even)`）在包装后失效；已统一用 `.site-fold-inner` 重置卡片外框/内边距并由主题 token 接管节点头样式，五主题桌手机截图验收。
- 风险：包装时 `#etfPeersModule` 已渲染旧编号；`setEtfPeersPrefix` 在写 dataset 前比对并触发重绘，签名含前缀，避免漏刷。
- 回滚：删除 5 个主题 HTML 的 `/site-module-fold.js` 引用、`PACKS[].fold` 配置、`setEtfPeersPrefix` 与 pack token 规则即可恢复平铺。
