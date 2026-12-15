# 任务清单：etf-premium-algo-overhaul

## Phase 0 — 文档与准备

- [x] 逐条核实 GPT 6.3 六个问题（对照 `lib/etf.js`）
- [x] 写优化文档 `docs/REQ-2026-12-15-纳指ETF杀溢价算法审查与优化.md`（含优先级、放弃方案、验收标准）
- [x] 建 openspec change（proposal + tasks）
- [x] 更新 `docs/README.md` 索引

## Phase 1 — P0 口径修正与可信度

- [x] P0-1 溢价三口径分离：`premiumPct` 仅真实东财 IOPV；回退输出 `navPremiumPct` + `iopvSource`；`premHist` 改「官方净值溢价（事后口径）」并加前视说明；15:00 后写入 `etf-daily-snapshots-v1` 每日快照
- [x] P0-2 数据质量状态：解析 `f124`，输出 `quality`（quoteAt/iopvAt/navDate/quoteSource/iopvSource/usableForForecast/warnings）；前端警示条与来源小字。**按用户追加约束：旧开盘/收盘/实时预判不暂停、不改逻辑，`usableForForecast` 仅用于提示与后续新预判**
- [x] P0-3 申赎状态枚举：open/limited/paused/secondary_only/unknown，统一 `sgScore`、`paused30d/limited30d`、`buildEtfVerdict` 统计与前端标签；「额度未获取」提示
- [x] P0-4 快照留痕与已收盘复盘：`etf-forecast-snapshots-v1` 按 tradeDate+slot 不可覆盖（仅作复盘证据，不覆盖旧预判展示）；复盘只评估已收盘交易日；`navForDay` 对齐 `last.d`；输出 `dirHit/rangeHit/openAbsErr/基线误差`（旧预判原样保留，不暂停不冻结）
- [x] 每日复盘新增「实时预判」复盘行：取收盘前最后盘中快照 vs 实际收盘，输出方向/区间命中与误差；每条 ETF 亮出实际收盘价（成交价，如 ¥2.090）
- [x] P0-5 资金流估算降级：`netSharesYiEst/netAmtYiEst`、`flowEstimated`，金额按净值；暂停日正净申购标 anomaly；按交易日补齐/标注不完整；盘中不计当日份额
- [x] P0 本地冒烟：`GET /api/etf?refresh=1` 校验字段语义与真实降级场景（东财→腾讯无 IOPV、旧预判仍输出、实时复盘 3/3）
- [x] P0 浏览器验收：1440×900 + 390×844，console 0 error，无横向溢出，历史图例/警示条/K线/范围/对比/申赎面板交互点过
- [x] P0 更新 specs（data-and-cache ETF 口径、ui-layout 页面口径）并补验收数字

## Phase 2 — P1 算法重构

- [x] 验证 `CNY=X` 与纳指科技指数数据源（走 `fetchYahooOhlc`/东财兜底；实测本机走 FRED `DEXCHUS` + 新浪 `.NDX`/`.NDXT` 代理兜底）
- [x] P1-1 动态公允价值净值与动态溢价（含误差带、口径分歧警示、动态溢价历史回填标注「模型估算」）
- [x] P1-2 杀溢价进度卡（四情景目标、完成度边界条件、剩余价格压力公式）
- [x] P1-3 传导模型时间对齐（拆两段、去直接相减、纳入汇率与基准、beta 来源标注、缺失不补 0、modelVersion）
- [x] P1-4 PCF/申赎额度数据源可行性验证（验证无稳定免费源，已按计划显示「额度未获取」并记录）
- [x] P1-5 每日收益归因 `1+r = (1+r_underlying)×(1+prem_end)/(1+prem_start)`
- [x] P1 冒烟 + 浏览器验收 + specs 更新

## Phase 3 — P2 统计模型与扩展

- [x] P2-1 条件历史统计 + 逻辑回归（walk-forward 样本外，未通过前不展示概率；因子按覆盖率≥80%动态纳入，QQQ 日线网络失败回退 SQLite daily_closes）
- [x] P2-2 滚动回测与预测评估看板（方向/区间覆盖/MAE/相对 QQQ 基线、杀溢价信号表现；<20 交易日标样本不足）
- [x] P2-3 替代 ETF 对比与切换成本（费率未获取、假设成本 0.10%、159509 跨基准警示）
- [x] P2 验收 + specs 更新

## Phase 4 — 用户否定四情景后重做杀溢价模块（2026-12-15）

- [x] 逐条对照用户贴回方案，核实当前动态溢价历史仅 90 日 / 无 5 日事件概率 / 四情景无统计含义
- [x] 服务端 `kill5d`：扩展动态溢价历史至近 120 日（仅已收盘 K 线，防前视），主定义 `P_t>1%` 且未来 5 日 `max(P_t−P_{t+k})≥2pp`，强度事件 3.5pp
- [x] 特征工程（9 因子 + missingAny，覆盖率过滤，缺成交额自动剔除不填 0）与 L2 逻辑回归 Purged Walk-Forward（训练≥60、Embargo 5 日、样本外≥20）
- [x] 门控：有效样本≥60 且正例≥12；`Brier≤基线` 且 `ECE≤0.12` 才输出概率；未通过返回 `available:false` 与具体原因
- [x] 概率融合（原始模型 + 历史相似样本）、Wilson 80% 区间、置信度分档；相似历史统计、纯溢价收敛价格压力换算、驱动因子、近 5 日路径、5 日前复盘
- [x] 前端新增 `#etfKillCard` 5 日杀溢价评估卡；移除旧四情景进度条，保留动态公允价值/传导/归因卡与旧预判、复盘、研究卡
- [x] 本地 `GET /api/etf?refresh=1` 冒烟：errors=0、无 `progress`、三只 ETF `kill5d` 字段完整、旧 `forecast/review/research` 保留
- [x] 价格压力公式复算误差 ≤0.01pp；模型未通过时接口无概率数字（`pointEst=null`）
- [x] 浏览器双视口（1440×900 / 390×844）验收：3 张评估卡、无横向溢出、console 0 error、旧预判/复盘/分析/研究卡保留
- [x] 更新 REQ 文档、proposal、data-and-cache spec（analytics-v2 与 kill5d 口径）、ui-layout spec

## Phase 5 — 历史回测概率、目标价位与回撤统计（2026-12-15 追加）

- [x] `history` 扩展未来 5 日最低/最高/末值与最大上冲；新增 `summarizeAnalogRows` 输出最大回撤 pp 与占当时溢价比例、最大上冲、中位/P90、未来分布
- [x] `similarHistoryStats` 增加 `targetMoves`（下探 1/2/3pp、上冲 3/5pp 触及占比）与回撤/上冲统计；`allHistoryStats` 全部历史对照
- [x] `pathSimilarStats` 近 5 日变动 + 当前溢价相似样本统计（不足 5 条放宽 ±3pp + 同方向）
- [x] 历史类比回测算法 `historical_analog_backtest_v1`：当前点相似样本概率 + Wilson 80% 区间 + 置信度；滚动样本外（池≥20、Embargo 5 日）Brier/ECE/方向命中与 `passedValidation`
- [x] `backtestProb5d` 独立于逻辑回归门控：模型未过检时输出历史回测概率并标明原因；`lastReview5d` 回退取滚动类比回测 5 日前判断（`source='backtest_analog'`）
- [x] 前端 `renderKill5d`：模型概率/历史回测概率标签区分、目标价位概率区、回撤/上冲/全部历史对照、路径相似、复盘来源与双诊断行；`etf.css` 新样式
- [x] `AGENTS.md` 与 `README.md` 新增「更新说明（精简版）」日期 + 核心迭代变化表，并约定每次迭代追加
- [x] 更新 REQ 文档、proposal、data-and-cache spec、ui-layout spec
- [x] 本地接口冒烟 + 内置浏览器双视口验收
- [x] 停止测试服务、清理临时文件、提交推送
