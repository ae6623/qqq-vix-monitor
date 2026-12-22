# 提案：非 ETF Tab 信息架构与模块重组（分析师视角）

- change-id：`analyst-tab-reorg`
- 状态：已实现
- 日期：2026-12-22
- 输入方案：`docs/ARCH-2026-12-22-分析师视角Tab模块重组方案.md`

## 为什么做

现有 10 个非 ETF Tab 按数据源堆叠，分析师完成一次盘前判断需跨 6–8 个页面；宏观流动性被拆在 `/fed`、`/liquidity`、`/buybacks`，情绪波动率与 M5+ 仓位信号割裂，风格因子与新闻藏在机构页，CTA 与 CFTC 两个小页同属持仓与资金流却分离。需要按投研决策链重组为 8 个高内聚 Tab，同时 100% 保持纳指 ETF、五风格主题页、24 个 `/api/*` 接口、算法与视觉风格不变。

## 设计决策

1. **导航单一配置源**：只改 `public/site-config.js` 的 `TABS` / `RAILS` / `ANALYTICS_MODULES`；`nav.js`、`page-rail.js` 自动渲染 8 Tab 与页内导航。
2. **模块组件化搬移**：新增 `public/market-panels.js` + `public/market-panels.css`，提供三个可独立挂载的面板（风格因子、新闻、CFTC），由 `/leading`、`/vol`、`/flows` 复用；删除 `institutional.js` / `institutional.css` / `institutional.html` 的独立实现。
3. **`/flows` 合并页**：复用原 CTA 的 DOM 结构与渲染逻辑（趋势总览 + 跨资产/品种信号）并挂载 CFTC 面板；旧 `/cta`、`/institutional` 302 到 `/flows` 对应锚点。
4. **`/liquidity` 整合页**：把原 `/fed` 的判定/定价/双重使命与 `/buybacks` 的传导/判定/基差/累计/期限桶/明细按编号折叠节点挂入 `/liquidity`；`fed.js`、`buybacks.js`、`liquidity.js` 改为可协同的页面模块，统一刷新/QQQ 叠加/状态条；旧 `/fed`、`/buybacks` 302 到 `/liquidity` 对应 hash。
5. **`/m5` 告警摘要**：在五盏灯上方新增「波动率核心告警摘要」折叠节点，拉取 `/api/vol/alerts?limit=12` 展示当前触发与最近记录摘要，并链接到 `/vol#volAlerts`。
6. **`/vol` 新闻**：底部新增「最新金融与 AI 动态」折叠节点，挂载共享新闻面板，拉取 `/api/institutional` 的 `news`。
7. **`/leading` 风格因子**：在「内部广度」之后新增「机构风格与 Smart Money 因子」折叠节点，挂载共享因子面板，拉取 `/api/institutional` 的 `factors`。
8. **接口零改动**：`/api/fed`、`/api/liquidity`、`/api/buybacks`、`/api/institutional`、`/api/cta`、`/api/leading`、`/api/vol/*`、`/api/state` 全部保持原 URL 与返回结构。

## 放弃的方案

- **保留 11 个 Tab 只做顺序调整**：无法解决宏观流动性三页割裂与两个小页空心化，不采用。
- **新增后端聚合接口**：违反“接口契约不变”约束且增加缓存/算法风险，不采用。
- **一次性重写各页面渲染**：风险高、无法独立验收，改为复用现有渲染逻辑并组件化挂载。
- **把五风格主题页一并纳入本次重组**：方案明确 ETF 冻结不动，不采用。

## 风险与回滚

- 风险：合并页多脚本事件冲突（重复 `const $`、重复 refresh 监听）。缓解：新页面脚本统一 IIFE/命名空间，面板提供 mount/load API，由页面编排器统一刷新。
- 风险：旧路由书签失效。缓解：服务端 302 保留 query，并在目标页通过 hash 自动展开对应折叠节点。
- 风险：模块迁移后样式缺失。缓解：共享面板 CSS 独立文件，按页面加载；双视口浏览器实测。
- 回滚：回退本 change 相关提交即可恢复旧 11 Tab 与独立页面，无数据/算法变更。
