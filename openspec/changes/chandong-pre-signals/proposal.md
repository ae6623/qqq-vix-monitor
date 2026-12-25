# Proposal：禅动系统补齐预B / 预S 一阶预警信号

- change-id：`chandong-pre-signals`
- 日期：2026-12-25
- 状态：已实现

## 为什么做

按 `docs/PLAN-2026-12-25-禅动系统补齐预B预S一阶预警信号技术方案.md`，为「策略与风控」模块 2（禅动 · 美股买卖点分析系统）补齐一阶预警信号 `pre_buy`（`预B`）与 `pre_sell`（`预S`），与既有确认级 `B1/B2`、`S1/S2` 和强共振级 `B3/S3` 组成完整三阶预警体系，并将预警信号贯通主图、回测、流水、共振、风控/计划与全池扫描雷达。

## 设计决策

1. **保留既有信号类型，增量补齐 `pre_buy/pre_sell`**：既有 `B1/B2/B3/S1/S2/S3` 已被页面、测试和用户历史文档使用；不把类型改名为方案示例的 `buy/strong_buy/warn_buy`，而是统一附加 `tier`（`early/confirm/strong`）与 `shortLabel` 元数据：`pre_buy/pre_sell -> early`，`B1/B2/S1/S2 -> confirm`，`B3/S3 -> strong`。方向统一走 `SIGNAL_META`/`signalSide`，杜绝 `startsWith('B')` 误判。
2. **预估信号严格因果与优先级**：在既有逐根循环中，先判定确认级；同根已有确认级（含冷却拦截）即跳过预警。预警仅在无确认级时判断，`pre_buy` 与 `pre_sell` 互斥，各自独立 4 根 K 线冷却。所有背离/红线/通道/力道条件只读 `0..i`。
3. **超卖阈值兼顾价格量纲**：既有 `netForce` 为价格差 × 量能归一 EMA，`netForce <= -20` 对高价股与低价股敏感度不同；保留方案绝对阈值，并补充等价相对阈值（`net/close*100 <= -2`），避免低价标永远无法触发深度超卖条件。
4. **评分微调不重复计分**：综合分在原始加权分之上对最近 3 根日线的 `pre_buy/+4`、`pre_sell/-5` 做温和修正并暴露 `scoreAdjust.early`；`scoreTimeframe` 的既有 ±10 只作用于确认/强信号，不重复作用于 `early`。
5. **中性预警语义 token**：六个主题块统一新增 `--cd-pre-bg/--cd-pre-fg/--cd-pre-bd`（暗色 `#334155/#cbd5e1/#64748b`，浅色 `#e2e8f0/#334155/#94a3b8`），主图预警使用胶囊 + 描边，确认信号保持涨红/跌绿实心胶囊；所有渲染只消费 token，无主题特判。
6. **扫描雷达新增 30F 信号列**：保留 `latestSignal` 为日线最新信号，新增 `latestSignal30m`；表格由 11 列扩为 12 列，外层 `.cd-scan-wrap` 继续承担移动端横向滚动。筛选 flags 的买卖归类纳入预信号。
7. **引擎版本淘汰旧缓存**：`ENGINE_VERSION` 升至 2，写入单标快照与扫描快照，读取时校验版本不匹配即视为无缓存，确保上线后首个请求即可得到含预信号的新载荷（TTL 仍 15 分钟）。

## 放弃的方案

- **放弃把既有 B1/B2/B3 全部改名为 buy/strong_buy**：会破坏既有接口/页面/单测/历史 REQ 对 B1..S3 的契约，收益仅是命名对齐；采用 tier/shortLabel 满足三阶六级语义，风险最小。
- **放弃把 `pre_buy/pre_sell` 放进独立扫描循环**：会重复指标读取与冷却状态，且难以保证单根唯一主信号；在既有因果循环内先确认后预警可天然保证互斥与单源。
- **放弃在 `scoreTimeframe` 内直接加 `+4/-5`**：力值与 30F 的时间框架不同，且已有 ±10 信号分；集中到日线综合分后修正并显式暴露 `scoreAdjust`，便于单测与解释。
- **放弃通过提升缓存 TTL/等待自然过期上线**：旧快照缺字段会在最长 15 分钟内展示空预警；用已有 `engineVersion` 机制做版本失效，改动小且确定。
- **放弃在 5 个主题页/旧页分别打补丁**：只修改共享组件 `public/chandong-signal.{js,css}` 与引擎，所有引用页面自动生效。

## 风险与回滚

- 风险：预警信号数量增加可能使主图/副图标签更密。已设 4 根冷却与同根确认互斥，且预警胶囊为中性小标签，置于 K 线外侧；回测与扫描可继续验证。
- 风险：引擎版本升级后首次请求会回源重算 QQQ/扫描池，可能较慢或受上游限流。已有三源兜底、3 路并发与旧快照 stale 回退，不改变既有降级路径。
- 风险：扫描表新增第 12 列在 390px 手机视口下更宽。由 `.cd-scan-wrap` 内部横向滚动承载，实测 `documentElement.scrollWidth === clientWidth`。
- 回滚：回退 `lib/chandong-engine.js`、`lib/chandong.js`（版本号）、`public/chandong-signal.{js,css}`、单测与文档/规范改动即可；缓存版本回退后旧快照会被重新识别或重算，不影响其他模块。

## 落地结果

- 引擎：`lib/chandong-engine.js` 新增 `SIGNAL_ORDER` / `SIGNAL_LABELS` / `SIGNAL_META` / `signalMeta`，`detectSignals` 同根先确认后预警、独立 4 根冷却，回测 `byType` 纳入 `pre_buy/pre_sell`，评分 `scoreAdjust.early` 与 `scoreTimeframe` 去重，风控/计划/扫描行（含 `latestSignal30m` 与买卖 flags）全链路联动；`lib/chandong.js` 升至 `ENGINE_VERSION = 2` 并校验单标与扫描缓存版本。
- 前端：`public/chandong-signal.{js,css}` 六主题新增 `--cd-pre-bg/--cd-pre-fg/--cd-pre-bd`，主图绘制 `预B`（low 下方）/`预S`（high 上方）中性胶囊，十字线读数、共振卡、信号流水、回测分类型独立表、扫描雷达 12 列（日线/30F 禅动）与筛选归类全部接入；回测分类型表桌面全列可见（`622/622`），窄屏容器内滚动。
- 其他：`public/index.html` 模块 2 折叠副标题同步为「三阶六级买卖点（预B/预S + B1/B2/B3/S1/S2/S3）」；`scripts/test-chandong-engine.js` 扩至 17 项全通过；`openspec/specs/{components,data-and-cache,ui-layout}/spec.md` 已沉淀新契约。
- 实测：QQQ 接口返回 `pre_buy 26 / pre_sell 10` 与回测独立统计；全池 16 行出现 `预B` 5 只、`预S` 3 只，筛选 `buy=10 / sell=12`；桌面 `1440×900` 与手机 `390×844` 均 0 console error / 0 pageerror / 0 失败请求 / 0px 横向溢出；六主题预警文字对比度 6.97（暗）与 8.40（浅）。验收明细见 `docs/REQ-2026-12-25-禅动系统补齐预B预S预警信号.md`。
