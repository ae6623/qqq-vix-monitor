# Proposal：禅动系统大盘买卖力道 2.0 / 1.0 定锚与聚警 B / 预 S 全链路补齐

- change-id：`chandong-breadth-and-pre-signals`
- 日期：2026-12-25
- 状态：已实现

## 为什么做

按 `docs/PLAN-2026-12-25-禅动系统大盘买卖力道2.0与1.0定锚及预B预S优化方案.md` 与用户补充的图表缩放要求，为「策略与风控」模块 2（禅动 · 美股买卖点分析系统）补齐两项核心能力：

1. 新增独立大盘广度定锚模块 `lib/chandong-breadth.js`，计算 SPX / NDX `买卖力道 2.0` 与全市场 McClellan `买卖力道 1.0`，写入 `/api/chandong.marketBreadth`，并在风控排雷与建议仓位上限上联动（弱势拐头 ×0.70）。
2. 将一阶预警字段对齐为 `warn_buy / warn_sell`（`tier: 'warn'`、`预警B / 预警S`、`shortLabel: 预B / 预S`），全链路接入主图、回测、流水、共振、风控/计划与扫描雷达。
3. 主图支持连续缩放（横/纵轴）与可拖动时间轴，优先复用共享 `ChartZoom` 与 `UIKit.mountTimeBrush`。

## 设计决策

1. **广度模块独立成文件并注入日线加载器**：`lib/chandong-breadth.js` 只负责公式、代理计算、TradingView 尝试与缓存；日线采集通过 `loadDaily` 依赖注入复用 `lib/chandong.js` 的 `fetchDailyChain`，避免复制采集链与循环依赖。路由并行加载单票与广度，单票缓存不因广度变化失效。
2. **代理口径显式透明**：TradingView 公开接口在当前网络可能超时/受限，主源失败即用已有美股代表篮子 / 行业 ETF 日线计算 `P50/P200` 与涨跌家数代理，响应固定带 `sourceMode: 'proxy'` 与中文 `note`；不把代理值伪装成全成分精确值。
3. **信号类型迁移到 `warn_buy / warn_sell` 并保留 B1..S3**：本次明确要求字段名 `warn_buy / warn_sell` 与 `tier: 'warn'`、`预警B / 预警S`；保留 `B1/B2/B3/S1/S2/S3` 作为 confirm/strong 层级与既有页面/历史文档一致，不引入第二套买卖点实现。`ENGINE_VERSION` 升至 3 淘汰旧缓存。
4. **`reasons[]` 与单字符串并存**：预警触发改为收集全部满足条件写入 `reasons[]`，`reason` 仍为拼接文本供现有卡片/流水直接消费，兼顾新契约与 UI。
5. **风控联动做成幂等函数**：`applyMarketBreadth(analysis, breadth)` 在响应组装阶段应用（并可在 `analyze` 传入 `breadth` 时调用）；每次调用先由 `positionPlan(score, isLeveraged)` 重建基础仓位与基础文案，再过滤旧的 `code:'breadth'` 排雷项后按当前广度结果重新追加，因此重复调用不会重复追加排雷项或重复 ×0.70，仓位折扣后重新格式化 `rangeLabel/note`，保留杠杆 0.6 与广度 0.70 叠加。
6. **图表复用共享组件而非引入新图表库**：现有主副图是 canvas 蜡烛 + 力道子图，共享 `SiteChart` 只支持 SVG line/bars/funnel，无法直接承载蜡烛/多层叠加/副图；因此适配共享 `ChartZoom` 支持 canvas 表面（`surfaceSelector` / `getSurface` 向后兼容 SVG），并直接复用 `UIKit.mountTimeBrush` 做底部时间区间带。纵向缩放作用于价格区间中点缩放，避免整页高度爆炸。
7. **语义 token 单一来源**：定锚条与缩放/时间轴样式只使用 `--cd-*` 与共享 `ui-chart.css` 的 `.ui-brush`/`.ui-chart-tools`，不写主题特判或硬编码颜色；扫描 flags 提供 `buy_zone / sell_zone` 并保留 `buy / sell` 兼容别名供既有调用。

## 放弃的方案

- **放弃直接用共享 `SiteChart.line` 重写禅动主图**：`SiteChart` 仅支持 SVG 折线/柱状/漏斗，不支持蜡烛图、通道、中枢、筹码峰与同步力道副图，重写会丢失现有 6 图层与十字线能力；只复用/适配共享 `ChartZoom` 与 `UIKit.mountTimeBrush`，沉浸成本最低。
- **放弃在请求处理函数里直接拉取广度上游**：违反 AGENTS 服务端缓存约定；由 `lib/chandong-breadth.js` 统一走 `kv + 内存 30 分钟` 与请求合并，路由只调用带缓存的 `getChandongBreadth`。
- **放弃把广度风险直接写进单票缓存快照**：广度 30 分钟与单票 15 分钟 TTL 不同，写进快照会导致仓位折扣滞后；响应阶段应用幂等联动，既不污染单票缓存又保证刷新及时。
- **放弃只做 TradingView 主源、失败返回不可用**：当前网络对 TradingView 超时，若没有代理兜底则整个定锚条长期空白；代理模式显式标注 `sourceMode: 'proxy'` 可透明降级。
- **放弃保留 `pre_buy/pre_sell` 作为输出类型**：与本次原始 API 字段契约冲突；统一迁移并在 `signalMeta` 中兼容旧别名（仅读取兼容，不输出旧类型），避免历史和外部旧数据崩溃。
- **放弃固定窗口 65/110/160 作为唯一缩放**：无法连续缩放/平移/选时间段；引入共享 `ChartZoom` + 时间轴后由时间区间带决定基础窗口，固定窗口按钮移除。
- **放弃逐页或逐主题补丁**：只改共享组件 `public/chandong-signal.{js,css}`、共享 `public/chart-zoom.js` 与引擎，旧页和 5 个主题页自动生效。

## 风险与回滚

- 风险：TradingView / 代理日线上游在冷启动或限流时可能较慢。广度并行加载，主源短超时后回退代理；代理篮子数量适中并复用单票 15 分钟日线缓存；失败返回 stale 上次缓存，不阻塞单票展示。
- 风险：代理计算 `P200` 需要每只标的 ≥200 根日线，冷启动首次较慢；仅选择已有 `fetchDailyChain` 的高流动性 ETF/成分篮子并限制数量，同时缓存 30 分钟。
- 风险：canvas 接入 `ChartZoom` 后可能与十字线指针事件冲突。方案是 `ChartZoom` 仅处理滚轮、按钮、非 touch pointer 拖拽与 touch pinch；十字线读数继续由 canvas pointermove 更新，拖拽期间同步重绘；桌面/手机实测验证。
- 风险：扫描表增加无新列，继续沿用 12 列；flags 新增 `buy_zone/sell_zone` 别名不改变列宽。
- 回滚：回退 `lib/chandong-breadth.js`、`lib/chandong-engine.js`、`lib/chandong.js`、路由、`public/chandong-signal.{js,css}`、`public/chart-zoom.js`、测试与文档/规范即可；`ENGINE_VERSION` 回退或保留均会自动重算缓存。
