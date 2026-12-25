# Proposal：资金流与仓位新增 CFTC 全球资产投机资金持仓监控（模块 5）

- change-id：`cftc-speculative-positions`
- 日期：2026-12-25
- 状态：已实现

## 为什么做

「资金流与仓位」Tab 已有 CTA 趋势与机构持仓表，但缺少华尔街 Leveraged Funds 在纳斯达克100、标普500、BTC、10年期美债四大资产上的投机持仓视图。用户要求按 `docs/PLAN-2026-12-25-资金流与仓位-CFTC全球资产投机资金持仓监控技术方案.md` 在 Tab 内新增模块 5，提供增减仓拆解、5 年拥挤度分位与 52 周净头寸走势。

## 设计决策

1. **数据层独立模块** `lib/cftc-speculative.js`，复用 `lib/cftc.js` 的零依赖 ZIP/CSV 解析能力，新增严格的年度 ZIP 抓取 helper（失败抛错以区分缓存回退），不影响现有 `/api/institutional` 与 `lib/buybacks.js`。
2. **按年 SQLite 缓存**：历史已封账年份 TTL 30 天，当年与聚合快照 TTL 6 小时；内存 `MemCache` + SQLite 双层，启动预热，`force` 时只回源当年 ZIP（历史未过期直接复用）。
3. **计算纯函数可测**：`computeAsset`/`buildSnapshot` 导出，供离线单测覆盖恒等式、分位、极值排名与股指屏蔽。
4. **接口独立**：`GET /api/cftc-speculative`（`?refresh=1` 强制），JSON 缓存指纹避免重复序列化；上游失败保留旧快照标 `stale: true`，冷启动失败返回 200 空结构，绝不 500。
5. **前端共享组件**：`public/cftc-speculative.{js,css}` 暴露 `render(containerEl, data)`；所有颜色走 `--cs-*` token 并按默认暗色 + 五套主题覆盖；手写 SVG 折线与双向柱；hover 走 rAF + 缓存 rect；全部动态文本 `esc()` 转义。
6. **页面接入**：`/flows` 新增第 5 个顶层 `<section>`，自动进入 `site-module-fold.js` 编号折叠（⑤）；`SITE_CONFIG.RAILS['/flows']` 增加锚点，`flows.js` 与现有刷新/轮询联动。

## 放弃的方案

- **放弃新建独立页面/Tab**：用户明确要求放在「资金流与仓位」Tab 内作为模块 5，独立页面会拆散资金流与仓位分析路径并增加导航负担。
- **放弃并入现有 `/api/institutional`**：现有接口 30 分钟 TTL、以资管 vs 对冲基金表为主，且带新闻/风格因子采集；混入 5 年年度 ZIP 读取会放大现有接口延迟与失败耦合。独立接口拥有 6 小时 TTL、年度分片缓存与稳定契约。
- **放弃并入 `market-panels.js`**：其 `mountCftc` 与 52 周小图表绑定；新模块是研报式四卡网格和独立交互，抽成独立共享组件更符合单一来源与主题适配要求。
- **放弃每年整包实时拉取（不缓存）**：每次请求拉 5 个年度 ZIP 约数 MB 且受 CFTC 限流；按年缓存 30 天几乎零上游请求，当年 6 小时刷新满足周报频率。
- **放弃给股指硬算 5 年分位**：纳指100/标普500 跨 2023 合并口径调整，拼接旧口径会给出误导性分位；严格置 `null` 并展示「口径调整，分位暂缺」。
- **放弃用第三方图表/依赖**：项目零依赖约束；手写 SVG 足以满足折线、柱状与 hover 十字准线需求。
- **放弃把历史失败年份伪装为成功**：失败年份优先保留旧缓存并标 `stale: true`；全部无数据时返回 200 空结构 `stale: true`，不抛 500。

## 风险与回滚

- 风险：CFTC 年度 ZIP 未来命名/字段变化；Socrata 兜底可能返回旧数据或 403。缓解：解析失败保留旧年缓存；仅四标的主/兜底代码白名单；所有失败标 stale。
- 风险：浅色主题下青/蓝对比度不足。缓解：token 按主题选取 ≥4.5 对比度值，验收时用浏览器计算对比度。
- 回滚：新模块为独立文件与新增路由/第 5 节；回滚只需删除 `flows.html` 新增 section、`html-shell.js` 资源引用、路由与定时任务，并移除新增文件，不影响既有 4 个模块。

## 落地结果

- 新增 `lib/cftc-speculative.js`、`public/cftc-speculative.{js,css}`、`scripts/test-cftc-speculative.js`，扩展 `lib/cftc.js`；接入 `/api/cftc-speculative`、调度预热/6 小时刷新、`/flows` 模块 ⑤、RAILS/ANALYTICS/页底口径与加载顺序。
- 已沉淀 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/components/spec.md`。
- 验收：单测 11/11；接口 200（`asOf 2026-12-21` / `prevDate 2026-12-16`，四标的数值闭合，二次缓存 26ms）；Playwright 1440×900 与 390×844 0 error / 0 pageerror / 0 失败请求 / 0px 横向溢出，展开/折叠、悬停与触屏十字准线、刷新 `?refresh=1`、数值与接口一致；六主题对比度最低 4.53；`/m5` 公共配置抽查通过。详见 REQ 第四节。
