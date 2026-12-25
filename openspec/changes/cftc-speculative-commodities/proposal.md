# Proposal：CFTC 全球资产投机资金持仓扩展「大宗商品组」

- change-id：`cftc-speculative-commodities`
- 日期：2026-12-25
- 状态：已实现

## 为什么做

现有「CFTC | 全球资产投机资金持仓」仅覆盖金融资产（TFF Futures Only · Leveraged Funds）。用户要求按 `docs/PLAN-2026-12-25-CFTC监控扩展大宗商品组-WTI原油天然气钯金玉米技术方案.md` 扩展 WTI原油、天然气、钯金、玉米四个大宗商品品种（Disaggregated Futures Only · Managed Money），并保持组件单一来源、零 npm 依赖与旧接口向后兼容。

## 设计决策

1. **数据解析参数化**：`lib/cftc.js` 抽 `REPORT_SPECS`（zip URL / Socrata 资源 / 多空列名），新增通用 `parseFuturesTxt(text, reportType)`，TFF 与 Disaggregated 复用同一套 ZIP 解压、CSV 解析与 Socrata 映射；`parseFinFutTxt` 保留旧输出契约，不影响 `/api/institutional` 与 `/api/buybacks`。
2. **统一资产配置**：`lib/cftc-speculative.js` 用 `CFTC_GROUPS` + `CFTC_ASSETS` 配置化描述两组 8 标的（金融组 TFF、大宗商品组 Disaggregated），后续新增品种只需追加配置项；指标计算 `computeAsset` / `pct5y` / `verdictOf` 全部复用。
3. **分层缓存与分组隔离**：两组按 `Promise.allSettled` 并行采集；历史年度缓存键分别为 `cftc-tff-year-<year>` 与 `cftc-disagg-year-<year>`（历史 30 天、当年 6 小时），聚合快照仍为 `kv('cftc-speculative-v1')` 6 小时；单组失败沿用该组旧 items 并标 `stale: true`，不影响另一组展示，无任何数据时抛错由外层降级 200 空结构。
4. **API 向后兼容**：响应保留 `items`（合并全量 8 标的），新增 `groups`（`financial` / `commodity`，各含 `label`、`scopeNote`、`items`）；旧缓存快照缺少 `groups` 时视为过期触发重采，并仍可作为旧数据兜底。
5. **前端组件扩展而非复制**：只改 `public/cftc-speculative.{js,css}`，复用现有 `cardHtml` 与 `buildChart`；顶部新增 `全部 / 金融资产 / 大宗商品` 分组胶囊，默认全部按组分节并显示各自 scopeNote；图表索引改为本次可见 items 数组，避免筛选重绘错位；全部样式只走 `--cs-*` token，保持桌面 4 / 中屏 2 / 手机 1 列与对比度 ≥ 4.5。

## 放弃的方案

- **放弃复制第二套商品组件**：会造成卡片、SVG 折线、hover、主题 token 双份维护，违反 AGENTS 单一来源与组件化铁律；扩展同一共享组件配置即可。
- **放弃新增第二个 API 或把商品并入 `/api/institutional`**：`/api/institutional` 是资管 vs 对冲基金表且含新闻/风格因子采集，TTL 与失败域完全不同；新接口通过 `groups` 向后兼容更清晰。
- **放弃另行新建年度缓存 key 前缀共用 TFF**：两组 ZIP 与报告口径不同，共用前缀会互相覆盖或误判 TTL，必须独立 `cftc-disagg-year-<year>`。
- **放弃单组失败导致整个接口失败/500**：两组上游独立，失败应隔离并保留旧数据标 `stale: true`，避免商品源异常拖垮金融组展示。
- **放弃在前端按 `item.id` 写死分组**：分组结构由服务端 `groups` 返回，前端按组渲染，后续新增资产只改配置。
- **放弃跨 2023 股指补算分位**：沿用现有规则，纳指100/标普500 继续屏蔽 5 年分位；4 个大宗商品全部开启 `hasFiveYearPct: true`。

## 风险与回滚

- 风险：CFTC Disaggregated ZIP 列名/合约代码未来变化；解析失败会保留旧年度缓存并标 stale。缓解：仅白名单 4 个合约代码，单测覆盖 CSV 字段解析。
- 风险：两组 5 年 ZIP 首次回源较慢。缓解：按年 30 天缓存、并发 2、启动预热，后续仅当年 6 小时刷新。
- 回滚：回退 `lib/cftc.js`、`lib/cftc-speculative.js`、`public/cftc-speculative.{js,css}` 与测试即可恢复单组金融持仓；`kv('cftc-disagg-year-*')` 独立键不会污染 TFF 分片。

## 落地结果

- 服务端：`lib/cftc.js` 新增 `REPORT_SPECS` / `parseFuturesTxt` 参数化 Disaggregated ZIP、CSV 与 Socrata `72hh-3qpy`；`lib/cftc-speculative.js` 配置化 `CFTC_GROUPS` + `CFTC_ASSETS` 双组 8 标的，分组并行隔离、独立年度缓存前缀、`groups` + 兼容 `items`；`server/routes/market-api.js` 指纹与空结构兼容 `groups`。
- 前端：`public/cftc-speculative.{js,css}` 分组胶囊 + 分节 + scopeNote + 动态 eyebrow，复用卡片与 52 周折线；`flows.html` / `flows.js` / `nav.js` 文案与降级同步；`public/themes.css` terminal 表头改用 `var(--muted)` 修复对比度 4.03 → 7.72。
- 规范：`openspec/specs/data-and-cache/spec.md` 登记 Disaggregated 数据源/缓存/TTL，`openspec/specs/components/spec.md` 更新双组组件契约。
- 验收：离线单测 14/14；接口 200 返回 `asOf=2026-12-21`、`prevDate=2026-12-16`、`stale=false`、`groups` 2 组 8 标的；Playwright 双视口（1440×900 / 390×844）0 error / 0 失败请求 / 0px 横向溢出，分组切换、悬停与接口数值一致；中屏 1024 2×2；六主题对比度最低 4.78。详见 `docs/REQ-2026-12-25-CFTC监控扩展大宗商品组.md`。
