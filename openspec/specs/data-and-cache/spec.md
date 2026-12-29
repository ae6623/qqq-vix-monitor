# 数据存储与缓存规范

## 目的

定义本项目的数据分层、刷新频率与缓存策略，避免再次出现"每次请求都打上游"的问题。

## 数据分层

```
┌─────────────────────────────────────────┐
│ L1 内存（MemCache）                       │  µs 级，命中即返回
│    波动率快照 / 情绪指数 / 叠加图          │
└─────────────────────────────────────────┘
              ↓ 未命中
┌─────────────────────────────────────────┐
│ L2 SQLite（data/dashboard.db）           │  ms 级
│    kv / daily_closes / daily_meta       │
└─────────────────────────────────────────┘
              ↓ 无数据或已过期
┌─────────────────────────────────────────┐
│ L3 上游（Yahoo Finance / FRED / CNN）     │  秒级，有限流
└─────────────────────────────────────────┘
```

## 刷新频率（强制）

| 数据 | TTL | 存储位置 | 说明 |
|---|---|---|---|
| 波动率快照 | 30 分钟 | kv(`vol-snapshot`) + 内存 | 主源 Yahoo spark；失败时进入 CBOE 官方日线降级（6 个波动率指数 + QQQ/SPY 多源日线 + 新浪实时报价），`source:'fallback-daily', degraded:true`，缺失分钟线字段诚实置空；均失败返回旧快照并标 `stale:true`；启动 3s 起每 30 分钟 force 刷新 |
| 情绪指数 | 10 分钟 | kv + 内存 | CNN Fear & Greed（顺带保存同次响应内的 `putCall` CBOE 期权 Put/Call 子项与 `safeHaven` 避险需求子项，零新增请求）；服务端每 5 分钟 force 刷新（TTL 内两次机会），失败不推进 `updated_at` |
| 散户社群情绪反指 | 30 分钟 | kv(`retail-sentiment-v1`) + 内存 | `lib/retail-sentiment.js`：主源中国境内直连东方财富股吧（`guba.eastmoney.com/list,usQQQ,f.html` 与 `list,usTQQQ,f.html`），统计近 14 日发帖量与亢奋/恐慌词频比；主源不可用时降级尝试 ApeWisdom；均失败返回旧缓存并标 `stale:true`，无缓存返回 `{available:false}` 并在前端明示「数据欠缺」，绝不伪造 |
| 日线 | 12 小时 | daily_closes + 内存 | QQQ/SPY/VIX 按天数据 |
| 访问埋点（PV/UV/点击/曝光/复制/浏览记录/页面流转/主题维度/模块点击率） | 内存缓存 30 秒（`ANALYTICS_FLUSH_MS`）定时异步刷库；读取叠加未落库缓存 | analytics_* 表 + 内存缓存 | `lib/analytics.js`：`POST /api/analytics/collect` 写内存，`setInterval` 30s 单事务批量 upsert；保留 180 天（`ANALYTICS_RETENTION_DAYS`）；`GET /api/analytics/summary?days=7&recent=100`（含 `themes/topTheme`、`modules/topModule`）、`GET /api/analytics/count`（累计 PV/UV、近 5 分钟在线人数 `ANALYTICS_ONLINE_WINDOW_MS` 可调、排除 `default` 的主题访问排行 `themes/topTheme`，以及按点击率排序的模块排行 `modules/topModule`） |
| 分钟线 | 30 分钟 | 内存 | 仅用于日内 RV 和量比 |
| M5+ 状态 | 2 分钟 | state-cache.json + kv(`m5-state`) + 内存 | 价格类，实时性要求高；`lib/m5-state.js` 双写文件与 SQLite，启动 `warmFromDisk()` 兼容文件或 kv 恢复；日线/宏观统一经 `lib/data/market-hub.js`（QQQ/TQQQ/SGOV 日线 12h + FRED DFF/BAA10Y/DFII10 6h，保留同日期更新的 Yahoo 复权原始行，回退旧快照不推进时间），无缓存时主动初始化并落库；scheduler 启动 15s 后及每 2 分钟 `refreshNow(false)` 后台刷新，保证 `updated_at` 不因无访问超过陈旧阈值；`etf-pack-feed` 状态读取支持 SQLite 兜底 |
| 波动率告警缓存 | 随写入刷新 + 启动预热 | kv(`vol-alerts`) + data/vol/alerts.jsonl + 内存 | `lib/vol-alerts.js`：以文件 mtime/size 签名同步，日志追加写入内存与 `kv('vol-alerts')`（时间戳用文件 mtime）；文件缺失由 kv 重建，两者皆无时初始化空记录入 kv；启动 `warmupAlerts()` 预热，接口不再每次解析 JSONL |
| 本地历史单一来源与初始化 | 日线 12 小时 / 启动预热补齐缺失 | daily_closes + 内存（`lib/local-history.js`） | 合并 `daily_closes` 与既有快照（`etf.qqqHist`、市场模块 `qqq`、`lihuo` 资产历史、`chandong-sym-*`、`liquidity.stocks`）按日期去重、DB 优先；缺失日期回写 `daily_closes`；启动 `warmLocalHistories()` 仅在本地不足时用既有腾讯美股日线源补齐 `QQQ/NVDA/GOOGL/ORCL` 并落库（真实 `fetched_at`），失败不伪造、不阻塞监听 |
| Tab 模块缓存巡检 | 实时只读元信息 | `GET /api/cache/stats.modules`（`lib/cache-registry.js` + `db.kvMeta/kvMetaKeys`） | 登记所有 Tab 模块缓存 key/TTL/对应 Tab；只读 `kv` 元信息不解析大快照，输出 `has/fresh/updatedAt/ageMs/size/count/keys` 与 `moduleSummary{total,present,fresh,missing}`；保留原 vol/fng/overlay/db/rate/analytics 字段 |
| 流动性快照 | 30 分钟 | kv(`liquidity`) + 内存 | FRED 20+ 序列 + Yahoo DXY + 东财 EURIBOR + 财政部 Buyback + TreasuryDirect 拍卖；净流动性按 WALCL 周三截面计算；启动 5s 预热，服务端每 30 分钟 force 刷新 |
| 收益率曲线 / 信用周期 | 30 分钟 | kv(`liquidity`) + 内存 | FRED DGS1MO/3MO/6MO/1/2/5/10/30、DFII10、BAMLH0A0HYM2/BAMLH0A3HYC/BAMLC0A0CM + Yahoo `^MOVE`，随流动性快照一次采集 |
| 流动性页 QQQ 叠加 | 30 分钟 | kv(`liquidity`) + 内存 | Yahoo chart `QQQ` 1 年日线，随流动性快照一次采集，内嵌为 `qqq: [{d,v}]` |
| CDS 公开抓源 | 30 分钟 | kv(`liquidity`) + 内存 | World Government Bonds 美国主权 5Y + Investing.com Oracle 5Y 日度序列；随快照采集，失败行回退 `❓` |
| CDS 自动估算 | 30 分钟 | kv(`liquidity`) + 内存 | 英伟达/谷歌（FRED IG OAS + Yahoo NVDA/GOOGL 5日涨跌）、CDX IG（IG−34bp）、Apollo（IG/HY 组合）；随流动性快照派生，不是独立上游源 |
| CDS 个股叠加 | 30 分钟 | kv(`liquidity`) + 内存 | Yahoo chart `NVDA` / `GOOGL` / `ORCL` 1 年日线，内嵌为 `stocks`；随流动性快照一次采集，供英伟达/谷歌/Oracle 展开图白线使用 |
| 美日利差套利 | 30 分钟 | kv(`liquidity`) + 内存 | FRED `DGS2`/`DGS10` − 日本财务省 JGB 2Y/10Y 同日配对；Yahoo `JPY=X` 日线；随流动性快照采集，Carry 三档信号由 2Y 利差周变与 USD/JPY 周变派生 |
| CTA 动量快照 | 30 分钟 | kv(`cta`) + 内存 | `ES=F`/`NQ=F`/`ZB=F`/`CL=F`/`GC=F`/`DX-Y.NYB`/`JPY=X` 与 `QQQ` 2 年日线经 `market-hub` 多源降级（新浪期货/腾讯外汇/新浪美股/腾讯美股/Yahoo，失败回退旧快照 `fallbackRows`）+ FRED `BAMLH0A0HYM2`/`DGS10`（`getMacroSeries`）；趋势分/突破/ATR/年化波动/波动权重/有效仓位/流向/联动服务端派生；启动 6s 预热，服务端每 30 分钟 force 刷新；部分品种失败可出页，可用品种 < 4 才整体失败 |
| QQQ 先行快照 | 30 分钟 | kv(`leading`) + 内存 | `QQQ`/`SOXX`/`SOXL`/`SMH`/`MU`/`QQQE`/`IWM`/`XLY`/`XLP`/`TLT`/`HYG`/`LQD`/`HG=F`/`GC=F`/`BTC-USD`/Mag7+MU（NVDA/MSFT/AAPL/AMZN/META/GOOGL/TSLA/MU）2 年日线经 `market-hub` 多源降级（含拆股前复权修正与旧快照 `fallbackRows`）+ FRED `DFII10`（`getMacroSeries`）；四维预判、SOXX/SOXL 3x 波动损耗与领先相关性、MU/NVDA 与 SOXX/SOXL 60 日同日收益相关性及相对 SOXX 5/20 日超额服务端派生；启动 7s 预热，服务端每 30 分钟 force 刷新 |
| 大宗监控快照 | 30 分钟 | kv(`commodities`) + 内存 | `QQQ`/`CL=F`/`BZ=F`/`RB=F`/`HO=F`/`NG=F`/`GC=F`/`SI=F`/`PL=F`/`PA=F`/`HG=F`/`DX-Y.NYB` 2 年日线经 `market-hub` 多源降级（新浪全球期货/腾讯期货 `hf_XPT`/`hf_XPD` 实时报价 + 新浪 XPT/XPD 历史合并/腾讯外汇/新浪美股/Yahoo，HG 美分→美元换算、期货口径偏差 >20% 拒绝、旧快照 `fallbackRows`）+ FRED `DFII10`（`getMacroSeries`）；1D/5D/20D/YTD、14日 RSI、52周区间、金银比/金油比/铜金比/Brent−WTI/3-2-1 裂解价差（含 2 年分位与 Z-Score）服务端派生；启动 8s 预热，服务端每 30 分钟 force 刷新 |
| 美联储监控快照 | 30 分钟 | kv(`fed`) + 内存 | FRED `DFF`/`DFEDTARL`/`DFEDTARU`/`SOFR`/`IORB`/`DGS1MO`/`DGS3MO`/`DGS6MO`/`DGS1`/`DGS2`/`DGS10`/`T5YIE`/`T10YIE`/`T5YIFR`/`CPIAUCSL`/`CPILFESL`/`PCEPILFE`/`PPIFIS`/`PAYEMS`/`CES0500000003`/`ICSA`/`UNRATE`（3 路并发闸门）+ Yahoo `ZQ=F`/`QQQ`；四维政策路径判定、期货隐含利率与短端预期曲线服务端派生；启动 9s 预热，服务端每 30 分钟 force 刷新 |
| 机构监控快照 | 30 分钟 | kv(`institutional`) + 内存 | CFTC 官方年度 ZIP（`cftc.gov/files/dea/history/fut_fin_txt_<year>.zip`，取当年+去年，`209742`/`13874A`/`043602`/`1170E1` 近 55 周资管/对冲基金持仓；Socrata 仅兜底，1 小时内存缓存）+ Yahoo 风格因子（`XLK`/`XLU`/`SPLV`/`SPHB`/`MTUM`/`QUAL`/`RSP`/`HYG`/`IEF`/`AIQ`/`SPY`/`QQQ`）+ 15 源 RSS/Atom 聚合 36 条金融/AI 动态（金融 18 + AI 18，译文持久上限 800）；每条正文优先并发抓取原文页面（上限 2800 英文字符，JSON-LD `articleBody` / `<article>`/`<main>` 段落抽取并过滤样板，并发 6、单请求 9s，失败/付费墙/超时回退 RSS 摘要）；`news-zh` 记录 `enLen`，英文正文变长时只重译正文，失败保留旧中文并标 `contentStale` 由 `healUntranslated` 每请求最多补 3 条；快照 `newsVersion=2` 旧版缓存自动重采；`/api/institutional` 响应缓存指纹含 `newsVersion` 与中文正文总长度；启动 10s 预热，服务端每 30 分钟 force 刷新 |
| CFTC 全球资产投机资金持仓快照与年度分片 | 快照 6 小时；历史年度分片 30 天、当年分片 6 小时 | kv(`cftc-speculative-v1`) + 内存 `MemCache('cftc-speculative')`；按年 kv(`cftc-tff-year-<year>`)（金融组）/ kv(`cftc-disagg-year-<year>`)（大宗商品组） | `lib/cftc-speculative.js`：统一配置 `CFTC_GROUPS` + `CFTC_ASSETS` 双报告类型（报表规格集中在 `lib/cftc.js` 的 `REPORT_SPECS`，ZIP/CSV/Socrata 解析器复用，禁止两套解析）：① 金融资产 TFF Futures Only 年度 ZIP（`cftc.gov/files/dea/history/fut_fin_txt_<year>.zip`，列 `Lev_Money_Positions_*`，Socrata `gpe5-46if.json`）；② 大宗商品 Disaggregated Futures Only 年度 ZIP（`cftc.gov/files/dea/history/fut_disagg_txt_<year>.zip`，包内 `f_year.txt`，列 `M_Money_Positions_Long_All` / `M_Money_Positions_Short_All` / `Open_Interest_All`，Socrata `72hh-3qpy.json`，字段 `m_money_positions_long_all` / `m_money_positions_short_all` / `open_interest_all`）。近 5 年 `currentYear-4..currentYear`，并发 2，当年可 `force` 回源，已封账年份 30 天内读 SQLite 分片不复拉；Socrata 仅在年度记录缺失或需 5 年分位但行数 < 220 时按代码拉近 260 周兜底，与 ZIP 按日期去重且 ZIP 优先。八标的：金融组纳斯达克100（`20974+`→`209742`）、标普500（`13874+`→`13874A`）、BTC（`133741`）、10 年期美债（`043602`）取 Leveraged Funds；大宗商品组 WTI原油（`067651`）、天然气（`023651`）、钯金（`075651`）、玉米（`002602`）取 Managed Money。统一 `net = long - short`、`dNet = dLong - dShort`、`oiChgPct`、近 52/260 期样本；金融组股指（`hasFiveYearPct:false`）不输出 5 年分位，其余 6 标的输出多头/空头/净头寸 5 年分位与近 5 年极值排名（`hyperRank <= 5`）。服务端计算 `verdict/subNote/pct5y/hist52` 输出向后兼容的 `items`（合并 8 标的）+ `groups`（`financial` / `commodity`，含 `label`、`scopeNote`、`items`），两组用 `Promise.allSettled` 并行采集、单组失败不影响另一组（失败组回退旧快照并标 `stale:true`）并按 `updatedAt\|asOf\|prevDate\|cached\|stale\|分组签名\|errors` 缓存 `/api/cftc-speculative` 响应体（`?refresh=1` 强刷）；启动同步 SQLite 预热（旧版无 `groups` 快照自动触发重采），延迟后台 force 刷新，之后每 6 小时 force 刷新；上游失败沿用旧年度分片/旧快照并标 `stale:true`，全部失败无缓存返回 200 `{asOf:null,prevDate:null,scope,stale:true,groups:[],items:[],errors}`，绝不抛 500 |
| 美债回购快照 | 30 分钟 | kv(`buybacks`) + 内存 | 美国财政部 Fiscal Data Buybacks API（近 2 年全量 Results 记录，与 tftc.io/treasury-buybacks 同源）+ FRED `DGS10`/`DGS30` + Yahoo `QQQ`；四维长端托底判定、累计买回曲线、期限桶分布与近期 30 次明细服务端派生；基差套利卡使用 `lib/cftc.js` 的 CFTC 10Y（`043602`）`lfNet/lfPct1y`、全部流动性分组的 MOVE（缺失回退 CNBC 报价）、`sofr_iorb`（缺失回退 FRED `SOFR`/`IORB`），并输出 `basisTrade.conclusion`（利多 QQQ / 利空 QQQ / 观察）；启动 11s 预热，服务端每 30 分钟 force 刷新 |
| 纳指ETF快照 | 15 分钟 | kv(`etf`) + 内存 | 东方财富国内直连实时行情+IOPV（`513100`/`513300`/`159509`）失败降级腾讯实时行情（含 `f[78]` IOPV 与 `f[30]` 行情时间，经共享 `lib/tencent-quote.js` 解析）、日K线与成交量、天天基金 F10 官方净值与申赎状态（分页 `pageSize=20×6`）+ Yahoo `QQQ`；实时溢价率（真实东财或腾讯实时 IOPV，两者均缺失才回退官方净值且不参与实时溢价判定）、历史溢价曲线（官方净值事后口径）、00:00/09:00 隔夜 QQQ 传导预判与四维判定服务端派生；启动同步 SQLite 预热；服务端按 15 分钟自然刻度整点对齐 force 刷新（每小时 `:00/:15/:30/:45`，与北京时间整点对齐）：09:00 更新开盘/收盘/实时预判，随后每 15 分钟更新实时预判及全量快照；随快照附带 USD/CNY（Yahoo→FRED `DEXCHUS`）与基准指数日线（Yahoo→东财→新浪）用于 `analytics`；QQQ 日线额外回退本地 SQLite `daily_closes`，输出 `analytics` 与 `research` |
| 纳指ETF 全市场名单 | 12 小时 | kv(`etf-nasdaq-universe-v2`) | 东财搜索建议（`searchapi.eastmoney.com`，关键词「纳指」「纳斯达克」，过滤 `Classify=Fund`、`JYS=9|10`、名称含 ETF 或 LOF 且含纳指/纳斯达克，并剔除 `EXCLUDED_CODES` 中的 `513290`）动态发现 A 股全部场内纳指/纳斯达克 ETF 与场内 LOF 基金（名称含 LOF 的标 `lof: true`，如 161130 纳斯达克100LOF）；失败回退上次名单或内置 14 只种子（`SEED_ITEMS`，13 ETF + 1 LOF），名单缓存读取与最终列表也过滤排除代码，不伪造名单 |
| 纳指ETF 全市场行情 | 随 ETF 快照（15 分钟） | kv(`etf`) 快照 `nasdaqEtfs` + 内存 | 主源东财 `push2.eastmoney.com/api/qt/ulist.np/get` 一次拉全市场（f2/f3/f5/f6/f8/f21/f441/f402/f124），失败回退腾讯 `qt.gtimg.cn`（字段 3/32/6/37|57/38/72/77/78/30，名称取名单缓存避免 GBK 乱码）；随 `lib/etf.js collect()` 并行采集、15 分钟整点对齐刷新；双源失败沿用上次并标 `stale:true`，首次失败返回空列表+错误标记，不抛 500；除 `161130` 作为 V2 场内均价因子输入外，仅并入快照，不参与 3 只核心标的预判 |
| 纳指ETF V2 161130 场内均价采样 | 随 ETF 快照（15 分钟，保留 3 天） | kv(`etf-v2-lof161130-samples-v1`) | 复用 `nasdaqEtfs.items` 中 `161130`（纳斯达克100LOF）行情，不新增未缓存上游请求；`lib/etf.js` 每个刷新时点记录 `{ bjtMin, ts, chgPct, price }` 采样（仅交易时段与新鲜行情，按北京分钟去重，单日最多保留近 48 点），按 15 分钟前最近采样计算 `delta15mPct`（缺失按 0 不补造）；停牌/零成交/成交额 < 0.05 亿/非当日或陈旧行情统一 `available:false`，供 V2 因子引擎消费 |
| 纳指ETF 全市场周期基准与走势序列 | 周期基准按自然周/月/年边界失效（最长 7 天）；走势序列 12 小时 | kv(`etf-nasdaq-period-v3`) | 腾讯日 K `web.ifzq.gtimg.cn/appstock/app/newfqkline/get`（640 条 qfqday，与核心 ETF 共用 `lib/tencent-kline.js` 串行队列 300ms 间隔）；按北京时间 `periodKey = 本周一|本月1日|本年1月1日` 缓存各标的周/月/年基准收盘 `{d,c}`，同周期复用、跨边界全量刷新；同时在缓存 `byCode[code].ext` 留存最多 640 日完整 OHLCV 供服务端 Walk-Forward 样本外校准（`nasdaqEtfs.projection`），对前端 `nasdaqEtfs.hist` 输出维持近 250 个交易日 `{d,o,h,l,c,chg,wk,mo,ytd,vol,amt,tr,sh}`（开盘/最高/最低/收盘价/日内涨幅/周内涨幅/月内涨幅/今年涨幅/成交量万手/成交额亿元/换手率%/份额估算亿份，`histAt` 12 小时刷新，旧格式缺 `d[]` 或缺 `o`/`h`/`l`/`chg`/`vol` 自动补拉）；单只拉取失败不写缓存下次重试，无基准写 `{week:null,...}`；周期/历史失败只记 `periodError` 不标 `stale` |
| 纳指ETF 每周预测存档 | 随 ETF 快照（15 分钟）刷新/回填，无上游请求 | kv(`etf-week-forecast-archive-v1`) | `lib/etf-peers.js` 在 `attachPeersProjection` 注入 `forecastV2` 外生引导后，按锚点 `baseDate` 保存核心 3 只（`513100/513300/159509`）未来 5 个交易日预测 `{date,q50,chgPct}` 与 `anchor`；同一 `baseDate` 在首预测日开盘前允许随最新夜盘引导更新，一旦进入或越过首预测日实盘（`bjtDate >= dates[0]` 且 `baseDate < bjtDate`）即冻结预测点位仅回填 `actual` 收盘价（防止盘中无外生引导重算覆盖历史预测），旧锚点条目跨周保留不删除；每次刷新用 640 日周期缓存给已到期预测日期回填 `actual` 收盘价；保留最近 6 个锚点且不早于最新锚点前 60 天；随 `projection.weekForecast.history = { updatedAt, entries }` 下发，供预测结论点位对照图绘制实际 vs 预测差异 |
| 纳指ETF 5 日杀溢价溢价路径预测存档 | 随 ETF 快照（15 分钟）刷新/回填，无上游请求 | kv(`etf-premium-forecast-archive-v1`) | `lib/etf.js` 基于 `kill5d` 相似样本池 `btSim`（当前溢价 ±1.5pp / 不足 5 条放宽 ±3pp、同申赎状态）把历史样本 `futurePathPp` 平移到当前溢价，用 A 股日历 `nextCnTradingDates(bjtDate, 5)` 未来 5 个交易日输出 `kill5d.premiumForecast5d = { available, baseDate, anchorPremiumPct, dates, points[{date,q10,q50,q90,chgPp,cumChgPp}], sampleCount, windowPp, stateFilter, method, note, history }`；按锚点 `baseDate` 存档（同一锚点覆盖、最多 6 条、保留 60 天），每次刷新用 `dynPremHist + recent5dPremiumPath + currentPremiumPct` 给已到期历史预测日期回填 `actual`（单位 %），随 `premiumForecast5d.history = { updatedAt, entries }` 下发 |
| 全市场 ETF 每日收盘 IOPV 溢价快照 | 随 ETF 快照（交易日 15:00 后写入） | kv(`etf-peers-iopv-close-v1`) | 按 A 股交易日 key 累积全市场 13 只场内纳指 ETF 当日 15:00 后真实 IOPV 收盘溢价 `{ p, iopv, prem }`，同日已存在不覆盖，保留 750 天；仅真实 `iopv > 0` 写入，不回填/不伪造历史 IOPV，样本 <20 日时非核心标的溢价波动预测诚实标 `degraded` |
| 相似 K 线形态匹配（QQQ / 三 ETF 日 K） | 30 分钟（`stale:true` 结果 60 秒短重试） | `market_bars(freq='1d')` + kv(`kline-analog:*` / `etf-analog:*:daily:*`) + kv(`kline-analog-calibration:*`) | `lib/kline-analog.js`：QQQ 直读 `market_bars('QQQ','1d')`（4,271+ 根）；三 ETF 用腾讯前复权 `qfq` 分页回补（日常增量 60 日），抓取统一 `curlGet` 优先并拒绝 HTML/空响应后再降级 `fetchGet`；新鲜判定 = 6 小时 `fetchedAt` 窗口 + 最新本地日线覆盖 `expectedLatestCnDailyDate()`（北京时间 15:05 后为当日 A 股交易日，否则上一交易日），落后时 60 秒冷却后自动重抓；腾讯失败或空行时始终尝试新浪兜底（本地已有 >=60 根历史时仅追加晚于最后日期的行，不覆盖既有历史；`adjust` 由 `deriveEtfAdjust` 按历史来源占比推导（空 source 视作 qfq））；`stale:true` 内存结果 60 秒后自动重试；四维去趋势匹配 + MA200 体制加权 + 经验贝叶斯收缩 + Walk-Forward 每日校准；上游失败回退旧缓存标 `stale:true` |
| 纳指 ETF 15m 预测 K 图与 Shadow 观测 | 盘中 3 分钟 / 盘后 30 分钟 | `market_bars(freq='15m')` + kv(`etf-analog:*:15m`) + kv(`etf-analog15m-shadow`) | 主源新浪 `scale=15&datalen=1023`（增量 48 根）+ 备源腾讯 `m15`（O-C-H-L, 手×100, 时间规范化为 16 字符 `YYYY-MM-DD HH:MM`）；按 `halt12/full16/partial` 模板对齐；只读 `kv('etf').forecastV2` 线性终点锚定（λ=0.75）；V2 Shadow 因子 `intraday_analog_15m` 初始权重 0 且仅吃未锚定 raw 残差防自激 |
| ETF 每日收盘快照 | 随 ETF 快照（15:00 后写入） | kv(`etf-daily-snapshots-v1`) | 按交易日 key 累积 `closeIopvPremHist`（真实 IOPV 溢价三只收盘值），已存在不覆盖，保留 365 天；仅上线后累积，不回填/不补造历史 IOPV |
| ETF 预判时段快照 | 随 ETF 快照 | kv(`etf-forecast-snapshots-v1`) | 按 `tradeDate + slot`（`night`/`pre`/`open`/`mid`/`pm`/`late`/`close`）留痕，已存在不覆盖，保留 90 天；**仅作复盘证据，不覆盖页面旧预判展示** |
| ETF 实时预判历史（整点 + 半点） | 随 ETF 快照 | kv(`etf-live-hourly-v1`) | 按 `tradeDate + 北京整点/半点槽位`（`LIVE_HISTORY_SLOTS = ['10','10:30','11','11:30','12','12:30','13','13:30','14','14:30','15']`，共 11 槽、不含 `09`；整点键沿用 `'10'..'15'` 兼容旧 KV，半点键为 `'10:30'..'14:30'`，条目 `label` 统一 `HH:00`/`HH:30`）保存实时预判历史与最新槽位快照；10–14 点每半小时槽位首次采集冻结（该小时 `:00–:29` 归整点槽、`:30–:59` 归半点槽，现有 15 分钟对齐调度即可抓到半点；同一槽位首个快照冻结，缺失槽位不补造），15 点保存收盘前最后一条 `phase !== 'post'` 的实时预判（`finalPreClose: true`，无 `15:30`），回退统一走共享 `pickPreCloseHistoryLive`（缓存非 `post/off` 实时预判 → `LIVE_HISTORY_PRE_CLOSE_SLOTS` 已采集槽 → 当日 `late/pm/mid/open/pre/night` 快照）；兼容 `etf-forecast-snapshots-v1` 按实际采集北京时间映射到所属整点/半点补全 10:00–14:30 缺失槽（`source: 'legacy-slot'`），不推算不补造，保留 90 天；接口输出 `forecast.liveHistory = { tradeDate, hours, items, isPreviousDay, fallback }`，当日 11 槽均无数据时回退最近有数据交易日（`tradeDate` 为回退日，`isPreviousDay/fallback = true`） |
| ETF 预测 V2 双擎行情与停牌快照 | 随 ETF 快照（15 分钟） | kv(`etf`) 快照 `forecastV2` + kv(`etf-forecast-snapshots-v2`) + kv(`etf-live-hourly-v2`) + kv(`etf-intraday-ticks-v2`) + kv(`etf-nq00y-usclose-anchor-v1`) | 在完整保留 V1 `forecast` 的基础上并列输出 `forecastV2`（`schemaVersion: 4`，`engineVersion: 'v2-factor-engine-1.0'`）：由配置化多因子引擎（`lib/etf-v2-factors.config.js` + `lib/etf-v2-factors.js` + `lib/etf-v2-engine.js`）合成，因子含 QQQ 常规基准、QQQ 夜盘/盘后/盘前 + NQ00Y 双擎增量、USD/CNY、连续溢价结构与 OU、超跌修复、`161130` 场内均价锚与盘中海外/微观因子；叠加新浪 `usr_qqq`（腾讯 `usQQQ` 盘口中间价兜底）QQQ 夜盘/盘后/盘前价格 + 东财 `103.NQ00Y`（结合新浪 `hf_NQ` 交易日交叉校验）当月连续增量；`NQ00Y` 采用跨 CME 交易日三层锚点状态机（美股盘中置 0 防重计；CME 每日 07:00/06:00 切日前由 `trends2` 提取 `105.QQQ` `f80` 美股 16:00 ET 收盘分钟价并持久化至 `etf-nq00y-usclose-anchor-v1` 保留 15 天；CME 切日后含工作日 07:05–21:25 BJT 白天窗口优先读同美股交易日持久化 16:00 ET 锚点，冷启动无持久化锚点时直接采用新期货交易日相对昨结 `prevSettle` 的 `chgPct`，严禁在切日后重复扣减 `qqqRegChgPct`）；双源时间戳统一经 `normalizePseudoUtcSec(ts, 0)` 对齐真实 UTC 秒后按新鲜度与成交量动态赋权融合（休市超 2h 的旧盘后自动权重归零由期货 100% 接棒并在前端明示），结合稳健收缩 Beta、汇率、溢价结构与 OU 连续回归、`161130` 场内均价因子（常规盘中权重 0.34、核心 ETF 09:30–10:30 临停 0.45、非交易/停牌/零成交严格 0，`[-2.5%,+2.5%]` 裁剪，跨标的 β 1.0/1.15）、盘中三因子锚定（双擎海外增量 + 微观量价/溢价修正 + 本标的现价 `progress^0.85`）；动态区间半宽由 20 日波动率 + 因子贡献分歧度 + 剩余交易时间平方根决定；盘前 `pre`/`open` 定调锚点在开盘前（及全部标的早盘临停待 10:30 复牌前）随采集动态刷新、开盘/复牌后正式锁定（`anchorSchemaVersion: 3`），前端依据栏严格展示锁定 `preLockedDeltaPct` 保证公式闭合；工作日 09:35 后拉取核心 ETF `trends2` 当日 1 分钟分时并配合 `etf-intraday-ticks-v2`（保留 3 天）执行 H1–H4 四级停牌判定：其中 09:30–10:34（`bjtMin < 635`）早盘高溢价例行 1 小时临停（`f292=6` / 零成交且无跨日停牌）标为 `pendingResume: true, halted: false`（保留开盘/收盘/实时及 `10:00/10:30` 历史槽位双擎预测区间主显并附 `10:30复牌` 提示，不把未开盘 `0%` 混入盘中实价锚定），仅跨日连续停牌、10:35 后显式停牌或仍零成交未复牌（全天停牌）、或盘中已成交后连续 ≥20 分钟零成交中途临停才标 `halted: true` 并将预测结果短路锁定为停牌价/`haltChgPct`，复牌自动解锁；`forecastV2` 输出 `engineVersion / activeFactors / sources.lof161130 / items[].factorBreakdown{open,close} / live.items[].factorBreakdown`，快照落库时剔除 `factorBreakdown`；V2 时段快照与 10:00–15:00 整点/半点历史（同一 11 槽规则、`hourlySchemaVersion: 3`；15:00 槽与 V1 共用 `pickPreCloseHistoryLive` 回退含当日快照，直接采集/15:00 槽先写入后用 `etf-forecast-snapshots-v2` 按实际采集北京时间补全 10:00–14:30 缺失槽位 `source: 'legacy-slot'`，已有槽位不覆盖）独立落库保留 90 天，不覆盖 V1；`getEtf()` 以 `forecastV2.schemaVersion < 4` 触发旧缓存重算 |
| 九紫离火快照 | 30 分钟 | kv(`lihuo`) + 内存 | Node 原生 `Intl` 农历 + 干支/建除十二神/水命五行生克择日 + 8 大离火资产 `NVDA`/`SOXX`/`TSLA`/`SMH`/`META`/`MSFT`/`GOOGL`/`ANT` 与基准 `QQQ` 日线（东财 `push2his` 主源 → 新浪美股日 K `US_MinKService.getDailyK` → Yahoo chart → 东财实时报价 `push2.eastmoney.com/api/qt/stock/get` 兜底；`ANT` 为 Anthropic，2026-11-19 纳斯达克上市）；离火强弱总指数（全部资产均分）、支柱打分（不足 20 日新股的 20 日涨幅/相对 QQQ 留空，仅按可得均线位置计分）、水火既济卦象与未来 5 日择日服务端派生；启动同步 SQLite 预热，每 30 分钟刷新 |
| 多策略回测日线 | 12 小时 | kv(`strategy-lab-bars-v1`) + SQLite/JSON 降级 | `lib/strategy-lab.js`：`QQQ` / `SPY` 自 2010-01-01（MA200 预热）采集 Yahoo Chart API（`period1=1262304000`，3 次退避）→ 东财 `push2his` 前复权（`105.QQQ` / `107.SPY`，全局串行队列）→ Stooq CSV → SQLite 旧缓存；每源要求 ≥ 1000 根日线；输出 `{bars,sources,stale}`，`sources` 记录每标的实际来源（`yahoo` / `eastmoney` / `stooq` / `cache`）；仅显式 `getStrategyLab({force:true})` 且日线缓存过期时回源，启动预热与 30 分钟调度不强制刷新日线 |
| 多策略回测快照 | 30 分钟 | kv(`strategy-lab-v3`) + 内存 `MemCache('strategy-lab')` | `lib/strategy-lab.js`：指标用原始 `close`（SMA/EMA/Wilder RSI/布林/MACD/vol20），收益用 `adjClose`；统一回测器（无前视 `w_t × (adj_{t+1}/adj_t - 1)`、`confirmDays` 连续确认并记录 `lastConfirm {from,target,day}`、周频周键按周一锚定、MA200 多头保护、杠杆波动率目标）+ 24 套策略（11 组，含 `rec_lev_long`/`watch_lev_long` 与仅做多策略 `LL1/LL2/OL1/OL2`，策略对象暴露 `allowShort`）、2011–2026 逐年/累计/回撤 + 2021–2025 训练期与 2026-01-01 起样本外校验 + 实盘 7 档命中区间 / 规则核对（`ruleChecks` 含 `state=met|confirmed|pending|idle|unmet`，确认行按 `lastConfirm` 写明方向/触发条件/进度或确认日）/ 触发价反解 + 四格决策汇总（含 `levLongConsensusPct` 与 `verdictByScope: { nolev, lev_long, all }`，动作项透传 `allowShort`）；盘中可在市场开盘且 ET 日期匹配时叠加 `api-cache.peekVolEquity()` 的 QQQ/SPY 最新价作为末尾虚拟 bar（仅实盘评估，不写回历史）；`GET /api/strategy-lab`（`?refresh=1` 强制刷新快照），启动预热 + 30 分钟刷新；上游失败沿用旧快照并标 `stale: true`，冷启动无缓存返回 200 `{available:false,stale:true,error}`，绝不抛 500 |
| 上涨驱动力拆解快照 | 30 分钟 | kv(`rally-driver-v1`) + 内存 | `lib/rally-driver.js`：SPY（含 `volume`）/RSP/HYG/ARKK/XLP 近 3mo 日线（Yahoo Chart API 主源 3 次退避 → 东财 `push2his` `107.*` 串行 → 新浪美股日 K → 旧快照内该标的序列）；`^VIX` 优先读 `db.dailyGet('^VIX')`（12h TTL 内直接复用），过期/缺失走 `vol-core.loadDaily('^VIX')`（失败回退旧库并标 stale），仍失败用旧快照 VIX；6 条序列按 `date` 严格交集对齐；一次计算 5/10/20 日三窗口 5 维诊断（权重 0.26/0.24/0.20/0.15/0.15，缺失维度按可用权重重归一化，`newBuyPct + shortCoverPct = 100.0`，SPY 窗口 ≤ -0.5% 切下跌防呆），输出 `asOf/updatedAt/stale/defaultWindow/windows/recentSpyDays`；启动同步 SQLite 预热，延迟后台 force 刷新，之后每 30 分钟 force 刷新；上游失败返回旧快照并标 `stale: true`，无缓存时 `GET /api/rally-driver` 返回 200 `{available:false,stale:true,error}`，绝不抛 500 |
| 量化买卖点单标快照 | 15 分钟 | kv(`chandong-sym-<SYMBOL>`) + 进程内 LRU（上限 40，`lib/chandong.js`） | `lib/chandong.js` + 纯函数引擎 `lib/chandong-engine.js`：日线近 2 年 腾讯美股日 K（共享 `lib/tencent-kline.js#fetchTencentUsDaily`，smartbox 解析交易所后缀 + 640 根 qfq，串行）→ Yahoo (`range=2y&interval=1d`) → 东财 `push2his`（`105.`/`107.` 等市场前缀映射，串行）→ 新浪美股日 K `US_MinKService.getDailyK` → 本地 SQLite `daily_closes`（要求 ≥120 根）；腾讯为 `BTC-USD` 等无现货代码不做代理，继续走旧链兜底；`sources.daily` 记录实际来源（`tencent`/`yahoo`/`eastmoney`/`sina`/`local`）；周线不额外请求上游，直接由日线按自然周（周一起点）无损聚合，聚合根数 <50 时回退 Yahoo `range=5y&interval=1wk`；30 分钟 Yahoo `range=60d&interval=30m`（要求 ≥30 根），失败返回 `charts['30m'].available=false` 与 `note:'30F 暂缺，仅以日/周线共振'`、`min30Error` 仅诊断，不抛 500；输出完整分析载荷（三周期共振、0–100 综合分与最新 3 根 `warn_buy +4 / warn_sell -5` 的 `scoreAdjust.warn` 微调、杠杆 ETF `TQQQ/SOXL` 仓位 ×0.6 防损耗、主力红线/8·21 EMA/回归通道/因果中枢/24 档筹码峰/买卖力道与背离、三阶六级买卖点（`warn_buy/warn_sell` 一阶预警 + `B1/B2/B3/S1/S2/S3` 确认/强信号，`tier:'warn'`、`label:'预警B'/'预警S'`、`shortLabel:'预B'/'预S'`、全部触发条件写入 `reasons[]` 并保留 `reason` 拼接文本、严格因果、各自 4 根冷却、同根 `strong > confirm > warn` 互斥；读取兼容旧别名 `pre_buy/pre_sell` 与 `tier:'early'`，只输出新类型）、风控/分批计划/点位天梯、2 年 5/10/20 根无未来函数回测（`byType` 含 `warn_buy/warn_sell` 独立统计）、信号流水、`meta.quickSymbols` 16 只默认观察池）；响应组装阶段调用幂等 `applyMarketBreadth(analysis, marketBreadth)`：锚定 `QQQ/TQQQ/SOXL/NVDA/AAPL/MSFT/META/AMZN/GOOGL/AVGO/AMD/TSLA` 用 NDX 2.0、其余用 SPX 2.0，锚定值 `< 0` 且 `turningDown` 时置顶追加警示 `大盘买卖力道 2.0（<value>，较上日 <delta>）偏弱拐头，警惕个股假突破` 并将建议仓位上限 ×0.70（先按 `positionPlan` 重建基础仓位并过滤旧 `code:'breadth'` 项再追加，重复调用不重复扣减），`>= +20` 且 `delta1d > 0` 时追加确认 `大盘买卖力道 2.0（+<value>）广度多头共振，支持右侧顺势持仓`；单标快照与扫描快照均写入并校验 `engineVersion: 3`（`ENGINE_VERSION`），版本不匹配视为无缓存自动淘汰旧载荷；`GET /api/chandong?symbol=...` 正常命中内存/磁盘 15 分钟缓存并返回 `marketBreadth`，非强制请求若缓存过期但后台 `inflight` 刷新进行中则立即返回已有快照（`cached:true`）不等待回源，普通请求向广度层传 `allowStale:true` 避免广度过期刷新阻塞单票响应，`refresh=1`/`force=1` 强制回源并等待完整刷新；回源失败沿用旧快照并标 `stale:true`，无缓存返回 200 `{available:false,stale:true,error}`；启动同步 SQLite 预热，延迟后台刷新 QQQ 并每 15 分钟 force 刷新；`lib/chandong.js` 单飞复用同标的并发请求 |
| 量化买卖点全池扫描快照 | 15 分钟 | kv(`chandong-scanner-v1`) + 内存（按请求标的集合命中，`lib/chandong.js`） | `GET /api/chandong/scan?symbols=...`：默认 16 只核心美股 `QQQ/SPY/TQQQ/NVDA/TSLA/AAPL/MSFT/META/AMZN/GOOGL/AVGO/AMD/SOXL/BTC-USD/IBIT/GLD`，自定义观察池标的经 `symbols` 传入（去重上限 24），单标的内部复用 `getChandong` 15 分钟缓存；服务端 `mapLimit` 并发闸门最多 3 路（`SCAN_CONCURRENCY=3`）防上游限流；缓存保存 `rowsBySymbol` 映射与请求时间，15 分钟内相同或子集标的命中缓存，`refresh=1`/`force=1` 强制重算；单标的失败保留旧行并标 `stale:true` + `error`（无旧行时输出降级行），整体不抛 500；响应每行含 `flags{buy,buy_zone,sell,sell_zone,divergence,aboveRed}`（`buy_zone` 含 `B1/B2/B3` 与 `warn_buy` 等全部买点类型、`sell_zone` 含 `S1/S2/S3` 与 `warn_sell` 等全部卖点类型，`buy/sell` 保留兼容别名）、`resonanceShort`、`redLine/redLineDistPct`、`channelPos`、`netForce`、`latestSignal`、`latestSignal30m`、`stateLabel`、`isLeveraged` 与 `meta.quickSymbols`；扫描缓存同样写入并校验 `engineVersion: 3` |
| 量化大盘广度定锚 | 30 分钟 | kv(`chandong-breadth-v1`) + 内存（`lib/chandong-breadth.js`） | SPX / NDX `买卖力道 2.0 = clamp(1.4 × P50 + 0.6 × P200 − 100, −100, 100)`（`P50/P200` 为站上 50/200 日均线占比 %；等价 `0.7×(2P50−100)+0.3×(2P200−100)`；分档 `>=30 多头强势 / >=10 偏多健康 / >−10 多空拉锯 / >−30 偏弱承压 / 其余 深度超卖/空头主导`，`delta1d`、`turningDown=(cur<prev && prev<prev2)`）；全市场 McClellan `netAdvPct = 100×(Adv−Dec)/(Adv+Dec)`、`Osc = EMA(netAdvPct, 19) − EMA(netAdvPct, 39)`、`Force1.0_t = Force1.0_{t−1} + k × Osc_t`（`k` 默认 `1.51` 可配置）；主源尝试 TradingView 扫描接口（当前网络常失败），失败/不可用即用项目已有美股代表篮子 / 行业 ETF 复权日线代理（SPX 10 只 / NDX 10 只 / 全市场 12 只，日线加载器由 `lib/chandong.js` 注入复用 `fetchDailyChain`），响应显式标 `sourceMode:'proxy'` 与中文 `note` 口径说明，不伪装全成分精确值；并入 `/api/chandong` 响应 `marketBreadth`（与单票并行加载）：普通请求传 `allowStale:true`，当旧缓存过期但存在内存/磁盘快照时立即返回旧值（`cached:true`、`refreshing:true`）并在后台刷新，不阻塞单票首屏；无旧缓存或 `force` 时等待完整刷新；上游失败返回旧缓存并标 `stale:true`，无缓存返回 `{available:false,stale:true}`，绝不抛 500；启动与单票并行预热 QQQ，30 分钟 TTL 由广度模块自管 |
| QQQ 三大稳健策略快照 | 60 分钟 | kv(`qqq-top3-strategy-v7`) + 内存 `MemCache('qqq-top3-strategy')` | `lib/qqq-top3-strategy.js`：QQQ 近期 OHLC 日线以腾讯美股日 K 为主源（共享 `lib/tencent-kline.js#fetchTencentUsHistory('QQQ', { pageSize: 900, maxPages: 1 })`，单次近 900 根，覆盖 MA200 预热与 2 年图表），仅在腾讯失败或数据不足（`recentOk`: ≥300 根且最新日期 ≥ `2020-01-01`）时依次退回新浪美股日 K → Yahoo Chart → 东财 `push2his` → SQLite `daily_closes`，腾讯成功立即返回；只保留已完成交易日，严格因果零未来函数；左侧波段低买高卖引擎（永不清仓，50%–100% 滚动做 T）：超级趋势 MA20 ± ATR(7) 波动率通道（上轨 MA20 + 1.5×ATR 过热 -1 / 下轨 MA20 − 1.1×ATR 低吸 +1，区间滞回）、50-20 均线（收盘 ≥ MA20×1.026 且 ≥ MA50×1.028 过热 / 收盘 ≤ MA20×0.982 或 ≤ MA50×0.98 低吸，下一触发价用次日均线解析求解 `nextMaBound` 保证闭合）、海龟 10H/5L（收盘 > 前 10 日高且 ≥ MA20×1.022 过热 / 收盘 < 前 5 日低且 ≤ MA20×0.988 低吸，无周度检查与 ATR 止损）；共用仓位门控（过热减半须多头排列 MA20 ≥ MA50、盈利 ≥ +2% 且收盘 ≥ MA200×1.0；低吸补满须低于前次止盈价 2% 或收盘 ≤ MA20×0.985，或较持仓成本 ≤ -5%；单边手续费 0.05%）；输出最新状态与下一交易日闭合触发价、2 年图表序列（含三策略仓位 100/50 与历史信号）、近期样本周频净值/水下回撤与 4 列统计（年化 / 最大回撤 / 年化÷回撤 / 跑赢年数，不做长历史分段）；每策略输出 `rules: { formula, checks:[{ label, pass }] }`（含上下轨/均线乖离/通道检查与 4 项共用门控检查，过热门控含 MA20 ≥ MA50 与盈利 ≥ +2%、MA200×1 说明），并输出 `positionPlan.sharedFormula`、`positionPlan.profitGate` 与 `params.supertrend.{atrPeriod,multiplier,lowerMultiplier}`（7/1.5/1.1）、`params.ma.{short,long,overheatShort,overheatLong,oversoldShort,oversoldLong}`（20/50/1.026/1.028/0.982/0.98）、`params.turtle.{entryHigh,exitLow,overheatMa20,oversoldMa20}`（10/5/1.022/0.988）、`params.profitGate.{minProfitPct,ma200Guard,reentryDiscount,deepOversoldMul}`（0.02/1/0.98/0.985）供前端展示公式与 ✅/❌ 条件（缓存键升级 v7 以隔离旧波段阈值快照）；`GET /api/qqq-top3-strategy`（`?refresh=1` 强制回源），响应体按 `updatedAt\|cached\|stale\|asOf\|source\|errors` 缓存 `JSON.stringify`；启动预热 + 每 60 分钟 force 刷新；上游失败返回旧快照并标 `stale: true` 不抛 500，无旧快照返回 200 错误态 |

| 中期选举走势对比日线 | 12 小时 | kv(`etf-midterm-v1`) + 内存 | `lib/etf-midterm.js`：QQQ / 标普 500 日线（新浪美股日 K `US_MinKService.getDailyK?symbol=QQQ\|.INX` 主源，东财 `push2his` `105.QQQ` / `100.SPX` 兜底），按“11 月第一个星期一后的星期二”计算选举日（2018-11-06、2026-11-03），各自选举日收盘归一化为 100、按选后交易日对齐 D+0…；输出选后高点、低点回撤 `drawdownPct`、修复日与修复自然日；2018 窗口画到修复日（最多选后 160 个交易日），2026 窗口画到最新收盘。启动同步 SQLite 预热（未预热 2.5s 后主动刷新），`setInterval` 每 12 小时 force 刷新；`GET /api/etf-midterm`（`?refresh=1` 强制回源），响应体按 `updatedAt\|cached\|stale\|asOf\|errors` 缓存 `JSON.stringify` 结果；上游失败返回旧快照并标 `stale: true`，无旧快照才报错不抛 500 |

**新增数据源必须在本表登记 TTL，禁止使用"每次请求都回源"的实现。**

### 多源日线统一底座与降级口径（强制）

- **单一入口**：跨模块日线（`QQQ`/`TQQQ`/`SGOV`/期货/外汇/美股/ETF/波动率指数）与宏观序列统一经 `lib/data/market-hub.js` 的 `getDailyBars(symbol, opts)` / `getMacroSeries(fredId, opts)`，禁止业务模块（含 `lib/m5-state.js`、`lib/leading.js`、`lib/cta.js`、`lib/commodities.js`、`lib/vol-core.js`）各自维护 Yahoo/FRED 抓取解析链；Yahoo OHLC 解析统一复用 `lib/data/yahoo-ohlc.js`。
- **日线多源优先级**（每源校验最小行数，失败自动下一源并 `recordSource` 记录健康度）：
  - 美股/ETF：新浪美股日线 JSONP（`US_MinKService.getDailyK`）→ 腾讯美股日线（300ms 串行限频）→ Yahoo；
  - 期货：`PL=F`/`PA=F` 腾讯期货（`qt.gtimg.cn/q=hf_XPT`/`hf_XPD` 实时行情解析 OHLC，北京时间经 `Intl.DateTimeFormat('America/New_York')` 转美盘交易日，并与新浪 `XPT`/`XPD` 历史日线按日期合并覆盖）→ 新浪全球期货日线（`GlobalFuturesService.getGlobalFuturesDailyKLine`）→ Yahoo；其余期货新浪全球期货 → Yahoo；`HG=F` 新浪报价为美分/磅，统一 ×0.01 转美元/磅；`PL=F`/`PA=F` 的新浪映射历史统一复用 XPT/XPD（原 PL/PA 新浪合约已停更）；
  - 外汇：腾讯外汇日线（`whUSDJPY` 映射 `JPY=X`，数组顺序 `[date,open,close,high,low,vol]`）→ Yahoo；
  - 波动率指数：CBOE 官方历史 CSV（`cdn.cboe.com/api/global/us_indices/daily_prices/*_History.csv`，兼容 5 列与 2 列 `DATE,VVIX`；Windows curl schannel 易报 curl 35，优先 Node `fetch` 直连）→ Yahoo/Tencent/Fred；
  - 宏观：FRED 经 `getMacroSeries`（缓存 6 小时，失败返回旧值标 stale）。
- **标准行与拆股修正**：输出统一 `{date,open,high,low,close,volume}`（兼容 `{d,v}`、腾讯 `{t,o,h,l,c,v}`）；美股/ETF 整数拆股与反向合股自动检测并对历史价前复权折算（如 SOXX 3:1），拆股日及之后价格不变。
- **口径一致性校验**：映射的期货/外汇新源与本地最新历史存在重叠交易日时，若收盘相对偏差 >20% 拒绝该源并记录错误，禁止混入不同合约/口径序列（如新浪 NG 与旧快照偏差约 25% 已从映射排除）。
- **TTL 与失败口径**：日线本地 12 小时有效，宏观 6 小时；上游成功才写 `daily_closes`/`market_bars`/`macro_series` 并推进 `fetchedAt`；全部失败时返回本地历史或调用方旧快照 `fallbackRows`，标 `stale:true` 且 **不写库、不推进 `updated_at`/`fetchedAt`**，绝不抛 500。
- **波动率降级**：Yahoo spark 不可用时 `lib/vol-core.js` 以 CBOE 指数日线 + QQQ/SPY 多源日线 + 新浪实时报价构建 `source:'fallback-daily', degraded:true` 完整快照，缺失分钟量能字段置空不伪造。
- **调度刷新与旧告警归档**：`server/scheduler.js` 启动 15s 后及每 2 分钟 `m5-state.refreshNow(false)`、每 5 分钟 force 刷新情绪指数（TTL 10m，避免单次失败后长时间 stale）；`lib/ai/autopilot.js#reconcileRecoveredOpsEvents` 在每 10 分钟巡检开始时将已恢复新鲜度的历史 `ops:stale:*` 缓存告警与已不在 `degradedSources` 中的 `ops:source:*` 数据源告警自动归档为 `self_healed`（恢复摘要「已恢复正常新鲜度/已恢复，旧告警自动归档」），仍处于降级的数据源告警保持开启。

### 上游请求头约定

对**有反爬检测的上游**，请求头必须由该数据源的模块自己声明，不得依赖 `curlGet()` 的默认行为：

- `curlGet()` 在**本地 Windows 分支**带默认浏览器 UA，但在**云端沙箱分支走 Node `fetch` 时不带任何 UA** —— 两端行为不一致。
- CNN Fear & Greed（`lib/fear-greed.js`）对无浏览器 UA 的请求返回 `418 I'm a teapot. You're a bot.`，导致抓取失败、永久返回 stale 缓存。必须显式带：
  ```
  User-Agent: Mozilla/5.0 (...) Chrome/120 Safari/537.36
  Accept: application/json
  Referer: https://www.cnn.com/
  Origin: https://www.cnn.com
  ```
- **新增数据源若遇 403/418/429，先排查请求头，不要先改 TTL**：TTL 只决定缓存多久回源，不决定回源能否成功。
- FRED `api.stlouisfed.org` 必须带 `api_key`（由 `lib/config.js` 动态读取 `FRED_API_KEY`，未配置时该源报错、其余模块不受影响）；`RRPONTSYD`/`WRESBAL` 单位是十亿美元，`WALCL`/`WTREGEN`/`WSHOBL` 是百万美元。
- **代理可选，默认直连**：服务端不得内置任何代理默认值（尤其禁止把开发机的 `http://127.0.0.1:7897` 写死），因为线上部署访问不到开发机，写死会导致一切采集失败。代理只在运维显式设置 `HTTPS_PROXY` / `HTTP_PROXY`（含小写）时才启用：先走代理，失败自动回退直连。FRED `fetchFred()` 仍内置 3 次重试（间隔 0.8/1.6s）应对偶发 `schannel` 握手失败与直连超时。
- **上游错误信息必须短**：`execFile` 抛出的原始 `message` 包含整条 curl 命令与长 URL，禁止直接透传到页面。统一只输出 `主机名 + curl 退出码`（如 `query1.finance.yahoo.com curl 7`）；配置了代理且失败时追加「（代理 … 与直连均失败）」。上游返回 HTML（拦截页）时报「返回 HTML（疑似被网络拦截）」，禁止把 HTML 片段写进 errors。
- **curl 基座统一 `-4`**：部分网络/本机的 IPv6 出口「连上即断」（`curl (56)` / Node `UND_ERR_SOCKET`），统一经 `lib/http-client.js` 的 curl 基座（server/liquidity/vol-data 历史基座）强制 IPv4；云端沙箱走 fetch 不受影响。
- **东财 K 线（push2his）访问约束**：`push2his.eastmoney.com` 对 Node/OpenSSL 握手直接断连、并发突发会触发 WAF 断连（spot 域名 `push2.eastmoney.com` 不受影响），部分部署网络还会整体回 502。所有东财请求走 `curlGet`（全平台优先 curl，容器无 curl 时才回退 Node fetch）；`lib/etf.js` 的 `fetchJson` 内置 3 次退避重试，K 线请求全局串行（`push2hisSerial`），禁止并发直怼。
- **纳指 ETF 兜底序列**：QQQ 日线 Yahoo → 东财 `105.QQQ`（`fetchQqqDaily`）；纳指期货 Yahoo `NQ=F` → 东财 `103.NQ00Y`（`fetchNqDaily`）；ETF 实时行情 东财 ulist → 腾讯 `qt.gtimg.cn`（共享 `lib/tencent-quote.js` 解析 `f[78]` IOPV 与 `f[30]` 行情时间，有效 IOPV 时 `iopvSource='tencent'` 保持实时口径；仅 `f[78]` 缺失/`<= 0` 才回退官方净值）；ETF 日 K 东财 → 腾讯 `fqkline`（无成交额/换手率，相关派生字段置 null）。同一数据 东财失败但腾讯成功时不进 errors（数据真实可用）；两源都失败才记 errors 并保留前缀。腾讯 K 线并发会返回 HTML 拦截页：必须串行并留 300ms 间隔、单只失败退避重试一次；两源都失败时若已有上次快照 K 线则静默沿用（`console.warn` 记账，不占页面横幅），无历史数据才报错。QQQ 两源都失败时沿用上次 `qqqHist` 并在 errors 标注「沿用上次缓存」，禁止清空 20 日偏离 / 预判基准等派生区。东财 `JSON.parse` 失败统一报「东财返回空响应或非 JSON」，腾讯返回 HTML 统一报「返回 HTML 拦截页」，禁止把上游载荷片段透传到页面。
- Yahoo `DX-Y.NYB` 需浏览器 UA + `Accept: application/json` + `Referer: https://finance.yahoo.com/`，否则易 429。
- MOVE 取 Yahoo `^MOVE`（同样需浏览器头；配置了代理则走代理），日线收盘，单位点；Yahoo 无 CDX / 单名 CDS 行情。
- FRED 观测可能包含未来日期（如 IORB 预发布），入库前必须截断到「今天」。
- FRED 对同源突发并发敏感：`lib/liquidity.js` 内置 3 路并发闸门，禁止无限制 `Promise.all` 直怼 20+ 条序列，否则会成批超时并回退 stale。
- EURIBOR 3M 日度定盘走东财数据中心 `datacenter-web.eastmoney.com`（`RPT_IMP_INTRESTRATEN`，`CURRENCY_CODE=EUR`、`INDICATOR_ID=203`），与 EMMI 定盘一致；ECB SDW 与 FRED 均无该日频序列。
- 财政部 Buyback 走 `api.fiscal.treasury.gov/ap/exp/v1/marketable-securities/buybacks`，需带 TreasuryDirect 页面前端自带的只读头 `client_id` / `client_secret`；公开 Fiscal Data 数据集（v1/v2）不含买回，直接 404。
- 10Y 拍卖走 `treasurydirect.gov/TA_WS/securities/auctioned`，必须用 `type === 'Note'` 且期限为 `10-Year` / `9-Year 10-11-Month` 过滤，否则会把 10Y TIPS（`type=TIPS`）误算成普通国债。
- 拍卖 Tail 无公开 when-issued 报价：用拍卖日 FRED `DGS10` 收盘近似，页面必须标注「近似」，禁止伪装成精确 WI。
- **CDS 公开抓源**：美国主权 5Y 走 `worldgovernmentbonds.com`——GET 页面提取内嵌 `jsGlobalVars`，再 POST 回 `vars.ENDPOINT`，**必须带 `Origin: https://www.worldgovernmentbonds.com`**（缺 Origin 返回 403 `invalid origin`）与 `Referer`；页面上的 CDS 数值是异步占位符，禁止用正则在 HTML 里取数。Oracle 5Y 走 `api.investing.com/api/financialdata/historical/1253236`，**必须带 `domain-id: www`**。两者都是日度收盘、单位 bp，周末重复值需剔除。CDX IG / 机构定制篮子无免维护免费源，改用 AUTO_PROXY 估算（见下节），不再保持 `❓`；抓取失败时整行回退 `❓`，不保留旧值伪装实时。
- `/api/liquidity` 响应体已达 ~300KB（含 CDS 与 QQQ 日线），服务端按 `generatedAt|cached|stale|errors` 缓存 `JSON.stringify` 结果，避免每次请求重复序列化。
- **日本国债收益率**走财务省（MOF）英文 CSV：`historical/jgbcme_all.csv`（全历史，可能滞后约一个月）与 `jgbcme.csv`（当月增量）**按日期合并**，取第 10 列（10Y）与第 7 列（2Y）；单文件过期不代表源失效，禁止只读当月文件就判失败。两者都失败才回退 `❓`。
- USD/JPY 取 Yahoo `JPY=X` 日线收盘（同样需浏览器头；代理可选）；周涨跌用最近两个收盘的百分比变化，不用 bp。
- 美日利差只在美债与 JGB **同日都有观测**时计算，禁止跨日配对；JGB 缺失时对应行回退 `❓`，Carry 信号不输出伪造数值。
- **CTA 品种日线**：Yahoo chart `ES=F`/`NQ=F`/`ZB=F`/`CL=F`/`GC=F`/`DX-Y.NYB`/`JPY=X` 与 `QQQ`，range 2y、interval 1d；默认直连（本机开发环境直连可能返回 HTML 验证页 200，此时可显式配置 `HTTPS_PROXY` 走代理，失败自动回退直连），`fetchYahooOhlc()` 对 curl 失败与非 JSON 做 3 次退避重试（0.8s / 1.6s）；少于 130 个收盘点判数据不足。
- **CTA 派生指标**：趋势分 = 收盘价相对 20/60/120 日均线各 ±1（−3 ~ +3）；bias 阈值 ±2；突破基于前 N 日 high/low（不含当日）；波动权重 `clip(12 ÷ 年化波动率, 0.2, 1.5)`；全部在服务端计算，前端禁止重算。
- **CTA 有效仓位与流向**：逐日重算 `pos[k] = (scoreAt(k) / 3) × weightAt(k)`，`scoreAt/weightAt` 必须使用该日截面（当日均线与截至当日的 20 日年化波动，复用 `calcAnnVol`），禁止用今日权重套历史；`flow1d = pos[t] − pos[t−1]`、`flow5d = pos[t] − pos[t−5]`；动作阈值 `±0.25`（强力）/ `±0.06`（温和）；驱动归因 `|Δscore5d| ≥ 2` 优先、其次 `|Δweight5d| ≥ 0.08`。
- **CTA QQQ 联动**：`qqqLinkage` 由 QQQ 日线按日期查找计算，1 日 / 5 日涨跌用最近收盘；`corr20d` = 近 20 个交易日「逐日仓位变化 vs QQQ 当日涨跌」的 Pearson，样本 < 5 或任一方零方差时返回 `null`（禁止输出伪 0）；`regime` 四象限只对权益品种（`assetClass === '股指'`，ES / NQ）输出，其余品种恒为 `null`；汇总 `equityFlow5d` 只对 ES + NQ 的 `flow5d` 取均值，阈值 `±0.06` 与 QQQ `±0.5%`。
- **CTA 部分失败**：`Promise.allSettled` 下可用品种 ≥ 4 即返回快照，失败品种写入 `errors`；低于 4 个抛错并回退旧快照；HY OAS / DGS10 缺失只影响宏观背景显示，不阻断页面。
- **`/api/cta` 响应体**内嵌 `qqq`（320 点）与每个品种 320 点 `hist`（含 `m20/m60/m120`），由服务端缓存 `JSON.stringify`，禁止前端另开接口或直连 Yahoo。
- **期货连续合约**：Yahoo 不提供可靠复权，换月跳空不做平滑处理，页面必须在风险提示中明示；禁止把跳空当真实趋势信号宣传。
- 请求头声明遵循局部性：哪个源需要，就在哪个源的模块里加，不往通用 `curlGet()` 堆。

### CDS 自动估算口径（强制）

- 估算行的字段必须带 `AUTO_PROXY` 标记与完整公式，状态列写「估算 · 口径」，不得伪装成真实成交价。
- 单名估算：`IG OAS(bp) + 基差 − 敏感度 × 个股 5 日涨跌(%)`。当前参数：
  - 英伟达：`IG + 48bp − 0.8 × NVDA 5日涨跌`
  - 谷歌：`IG − 12bp − 0.5 × GOOGL 5日涨跌`
- 指数估算：CDX IG = `IG OAS − 34bp`。
- 篮子估算：Apollo = `round(IG × 1.15 + (HY − IG) × 0.25)`。
- `IG OAS` 取 FRED `BAMLC0A0CM`，`HY OAS` 取 `BAMLH0A0HYM2`，均从百分数 ×100 转 bp；个股 5 日涨跌取 Yahoo 日线，按 IG 观测日对齐。
- 基差参数按 2026-11 公开 ICE 报价校准（NVDA 约 147bp、Alphabet 约 85bp、CDX IG 约 62bp）；调整前必须在需求文档记录依据，禁止随手改系数。
- 估算序列随流动性快照 30 分钟刷新；IG/HY 或个股日线缺失时，对应行回退 `❓`，不得沿用旧值。

### CDS 个股叠加口径（强制）

- 叠加对象仅限英伟达（`NVDA`）、谷歌（`GOOGL`）、Oracle（`ORCL`）；CDX IG 与 Apollo 没有单一正股，不得叠加。
- 个股日线取 Yahoo chart 1 年日线收盘，随流动性快照采集并内嵌为 `stocks[key] = { label, hist }`；TTL 30 分钟，禁止前端直连或另开接口。
- 图表口径：`cum = (close / 可视窗口首日收盘 - 1) * 100`，与 QQQ 同轴；不能把美元股价画到 bp 左轴。
- 个股缺失时 `hist` 为空数组，图表隐藏白线与个股图例，不标记整页失败。

### ETF 实时预判口径（强制）

- 刷新节奏：服务端按自然整点 15 分钟刻度（`:00/:15/:30/:45`）递归调度 `getEtf({ force: true })`，禁止使用从启动时刻起算的 `setInterval`；`lib/etf.js` 的 TTL 必须与调度周期一致为 15 分钟；09:00 刻度更新开盘/收盘/实时预判，随后每 15 分钟更新一次实时预判。
- 实时预判必须同时消费**纳指期货增量**与**ETF 场内实时价**（`spotMap.chgPct`），禁止只参考期货。
- 时段相位以北京时间划分：`pre`(<09:30) / `am`(09:30–11:30) / `lunch`(11:30–13:00) / `pm`(13:00–15:00) / `post`(≥15:00)；交易日以「东财日 K 最后一条日期 === 今日北京日期」判定，非交易日为 `off`。
- 交易时段实时区间 = `w × 场内实时涨跌 + (1−w) × (隔夜模型收盘区间 + 期货增量修正)`，`w` = 已走交易分钟 / 240（午休 0.5）；期货增量只修正模型目标，不与已实现部分重复叠加。
- 收盘后区间收敛为实际收盘涨跌，direction 标「场内已收盘 · 以实盘为准」；盘前/非交易日退回纯期货增量逻辑，不得把上一交易日 `chgPct` 当实时。
- 期货源缺失时不得输出「+0.00% 较隔夜预期」，basis 必须标注「NQ=F 数据暂缺」，预判仍由场内实价驱动。
- **旧开盘/收盘/实时预判算法与展示保持原样（强制）**：不得因数据质量降级暂停、冻结或用快照覆盖 `forecast.items`/`forecast.live`；东财 IOPV 缺失时旧预判有效溢价沿用 `navPremiumPct`（`premiumPct ?? navPremiumPct`），保持数值不变。新口径预判只能作为旧预判下方新增模块独立实现。
- **实时预判历史槽位（整点 + 半点）**：V1（`forecast.liveHistory`）与 V2（`forecastV2.liveHistory`）固定输出 `hours=LIVE_HISTORY_SLOTS`（11 槽 `10/10:30/11/11:30/12/12:30/13/13:30/14/14:30/15`，前端共享源 `SITE_CONFIG.FORECAST_HISTORY_SLOTS`）与已采集 `items`（缺失槽位不补造、不填 0）；每项含 `hour/label/capturedAt/phase/phaseLabel/direction/spotAvgChgPct/nqChgPct/nqDeltaPct/items[{code,shortName,liveLowPct,liveHighPct,adjLivePct,etfChgPct,anchor,deltaVsClose}]`，`hour` 保持槽位键（整点 `'10'..'15'`、半点 `'10:30'..'14:30'`），`label` 为 `HH:00`/`HH:30`；每项可选附 `calc` 只读入参对象（服务端从冻结快照 `etf-forecast-snapshots-v1/v2` 按采集时间 ±5 秒匹配槽位补齐，15 点 `finalPreClose` 回退最近非 `post` 快照并标 `sourceExact: false`；不改写预判结果、不补造时点）：V1 `calc = {sourceSlot,sourceExact,qqq1dPct,sessionProgress,itemMap[code]{beta,premiumPct,closeLowPct,closeHighPct,volRatio,volWeight,premWeight,adjDelta,baseLowPct,baseHighPct}}`，V2 `calc = {sourceSlot,sourceExact,qqq1dPct,fusedDeltaPct,driverPrePct,sessionProgress,itemMap[code]{beta,premiumPct,premiumZ60,resumedFromHalt,haltMinutesToday,rawEstPct,closeLowPct,closeHighPct,adjClosePct,volRatio,itemProgress,spotWeight}}`（`spotWeight` 复用 `ENGINE_PARAMS.liveSpotWeightPower`）；15 点项带 `finalPreClose: true` 且只取非 `post` 预判；V1/V2 15 点槽统一调用共享 `pickPreCloseHistoryLive` 回退（缓存中非 `post/off` 实时预判 → `LIVE_HISTORY_PRE_CLOSE_SLOTS` 从 `14:30` 向前已采集槽 → 当日时段快照 `late/pm/mid/open/pre/night` 且 `live.phase !== 'post'`），禁止把实际收盘当预判；直接采集 10–14 槽与 15 点槽必须先于 `legacy-slot` 快照补缺写入（V1/V2 顺序一致，已有槽位不覆盖）；**回退规则**：当日（北京日期）11 槽均无已采集数据时，回退到最近一个存在槽位数据的交易日（`d < bjtDate`），输出 `tradeDate` = 回退日、`isPreviousDay: true`、`fallback: true`（无任何历史时保持当日、`items: []`，`isPreviousDay/fallback: false`）；历史区不改写 `forecast.live` 与旧预判展示。

### ETF 预判基准新鲜度与 V2 校准口径（强制）

- **V1 QQQ 日线新鲜度校验（唯一允许改动的 V1 数据源兜底）**：`collect()` 用 `v2Inputs.qqqExtended.usTradeDate || v2Inputs.emQqqMeta.usTradeDate` 作为 `liveUsDate` 校验 `qqqHist` 末日；仅当 `liveUsDate > qqqDate`、存在有限正 `regPrice` 且美股非交易时段（`emQqqMeta.tradeStatus !== 2` 且 `qqqExtended.session !== 'regular'`）时，补齐 `{ d: liveUsDate, v: r2(regPrice) }` 到 `qqqHist` 并先合并已有 `db.dailyGet('QQQ').closes` 再写回 `daily_closes`；禁止在美股盘中把未收盘价写入日线。输出 `forecast.qqqDailyBackfilled`、`forecast.qqqStale` 与 `forecast.dataQuality = { qqqDate, usTradeDate, qqqDailyBackfilled, qqqStale }`；未补齐且 `qqqDate` 相对 `liveUsDate || latestCompletedUsTradingDate()` 工作日滞后 > 2 天时 `qqqStale=true`。V1 预测公式、数值与既有字段不得因此改变；前端仅在 V1 依据栏显示「已补齐最新美股收盘基准」或「QQQ 基准日线滞后」。
- **V2 因子化引擎与 161130 场内均价因子（配置单一来源）**：
  - 架构强制：因子配置只允许写在 `lib/etf-v2-factors.config.js`（`engineVersion='v2-factor-engine-1.0'`、`bounds`、`factors[]`），因子纯函数只在 `lib/etf-v2-factors.js` 注册表登记，合成逻辑只在 `lib/etf-v2-engine.js`；新增因子仅追加配置 + `registerFactor({ id, fn })`，禁止改主引擎或前端因子渲染。`lib/etf.js` 不得再保留内联 V2 分支或私有 `V2_CALIB` 常量。
  - 引擎口径：逐标的逐场景（`open/close/live`）遍历已启用因子：`signal = clip(rawSignal, cfg.clip) × β_i`（`cfg.clip` 支持数组 `[min,max]` 或对象 `{min,max}`，裁剪发生时输出 `clipBounds` 供前端显示）；`weightEff = available ? weightBase × confidence : 0`，`weightBase` 优先取因子返回 `regimeKey` 命中 `regimeWeights` 的绝对权重，否则取 `regimeWeights` 中首个命中 `baseFlags` 状态键对应的绝对权重（未命中取 `baseWeight`）；`contributionPct = signal × weightEff`；中枢 = `Σ contributionPct`（r2 输出）。引擎接收可选 `bjtDate` 放入 `engineCtx`，并把每标的 `analyticsItem`（含 `dynPremHist` / `kill5d`）与 `bjtDate` 透传到 `sceneCtx`；因子不得依赖引擎内特判。**溢价输入正交化（强制）**：`resolvePremiumInfo(e, an, halt)` 统一解析，`iopvAvailable = Number.isFinite(e.premiumPct) && iopvSource === 'eastmoney'`（`iopvSource` 取自 `e.iopvSource || e.quality?.iopvSource`；`nav_fallback`/`null` 一律不视为可用 IOPV）；`an.fair.dynamicPremiumPct` 只允许作为 `fairDynamicPremiumPct` 展示/诊断，严禁进入 `effPrem` 参与溢价因子，避免与海外驱动方向性双计。`effPrem` 优先级：盘前或 `pendingResume` 时 `T-1 closeIopvPremHist 末值 → navPremiumPct → T-1 历史溢价 → 可用 eastmoney 实时溢价`；盘中 `可用 eastmoney 实时溢价 → navPremiumPct → T-1 closeIopvPremHist → T-1 历史溢价`；同步输出 `iopvAvailable/premiumSource/fairDynamicPremiumPct` 并在 `sceneCtx` 透传 `iopvAvailable`；引擎在 items 前预计算 `premInfoByCode` 并填 `peerPremByCode` 供价差因子使用。`live` 目标 = 收盘场景因子贡献 + live 专属因子（`161130` 锚、`intraday_overseas_drift`、`intraday_micro_tilt`；旧 `premium_history_regime` 仅当其 `enabled` 时参与）+ `spot_price_anchor`（`blend_anchor`：锚权重 `progress^0.85`，盘后 1；贡献 `w × (spotChg − target)`，保证 `Σ contributionPct ≈ adjLivePct`）。
  - 组贡献上限与连续性口径：配置 `GROUP_CAPS` 定义因子组各场景上下限（`microstructure: open [-0.85,0.95] / close [-0.65,0.85] / live [-0.55,0.70]`；`overseas_ext: open/close [-1.20,1.20] / live [-1.80,1.80]`；`volume_flow: open [-0.60,0.55] / close [-0.55,0.55] / live [-0.50,0.50]`），因子按 `capGroup || group` 归组；引擎在 additive 因子求和后、`blend_anchor` 前，若组贡献合计超出上下限则对该组成员等比缩放 `weightEff/contributionPct`（写 `meta.groupCap`，原 `active` 改 `capped`）并重算合计，保证拆解闭合。旧 `premium_structure_ou` / `premium_history_regime` 实现保留但默认 `enabled:false`（防与走廊因子双计，回归测试通过 `legacyConfig` 启用）；`premium_structure_ou` 处于启用态时以分段线性节点插值绝对溢价弹性 + `zPrem` 调节 + 状态溢价；开盘趋势弹性带死区 `openTrendGatePct=0.5`、满幅 `openTrendFullPct=1.45`（`|driver|<=gate` 不触发，区间内线性过渡）；下跌分支不再对 `isPaused` 加罚，`downAmp = clamp(structBoost × 0.72 + max(-0.12, 0.14×z), 0.18, 0.72)`；收盘/实时上涨 OU 回吐保持连续趋势门控，下跌收盘支撑 `ouSupport × ouSupportCloseMult(0.90)`；`oversold_rebound` 使用连续驱动门控；禁止恢复 V1 同构的三段阈值分支与固定偏移区间。
  - 区间口径：`half = clamp(sigmaCoef × sigma20 + dispCoef × 因子贡献分歧度, minHalf, maxHalf)`，其中因子贡献分歧度为有效非锚因子贡献的总体标准差；收盘与实时区间再乘 `sqrt(max(minConeSqrt, 1 − progress))`（盘前/非交易日 progress=0 不缩；post 由现价/收盘锚定），参数全部来自 `bounds` 与配置；`sigma20` 为近 20 日收盘收益率标准差（<8 样本回退 1.5%，159509 回退 2.0%）。
  - 海内外双擎阻尼与锚点：`overseas_dual_ext` 在 `regimeWeights` 中声明 `strongTrendCounterNoise=0.55` 与 `strongTrendSameDir=0.60`：`|rReg|>=1.0`、`0.005<|delta|<=0.45`、`sign(delta)!=sign(rReg)`、`wQqq===0` 时逆势微扰有效驱动乘 0.55；`|rReg|>=1.0`、`delta` 与 `rReg` 同向且 `wQqq===0 || extVolume<50000` 时同向增量有效驱动乘 0.60（温和日/放量夜盘保持 1.0）；引擎融合、锁定的 pre 锚与因子权重使用同一配置值。V2 时段快照沿用 `anchorSchemaVersion: 3`，写入有效驱动并记 `counterNoiseDampApplied: true`，盘前锚点锁定时不得重复阻尼；`pendingResume / halted / 动态 Beta / 汇率 / NQ00Y 三层锚点 / 91 分钟临停有效进度` 全部保留。
  - `161130` 因子：`available` 仅当 `tradedToday`、`phase in {am,pm}`、行情非陈旧且日期为当日、`volLots>0`、有效成交额 `>= minTurnoverYi(0.01亿)`、行情非停牌；否则 `weightEff=0, contributionPct=0`（绝不注入 0% 伪信号/陈旧价）。流动性置信度使用 `161130` 自身近 20 日均成交额 `avg20AmtYi`（缺失默认 `avg20AmtFallbackYi=0.15`）与已走进度：`expectedAmt = max(expectedAmtMinYi=0.02, avg20 × max(progressFloor=0.15, elapsedTradingMin/240))`、`conf_liq = clamp(sqrt(turnoverYi / expectedAmt), 0.45, 1.0)`，并输出 `avg20AmtYi/expectedAmtYi`；信号 `e = chgPct_161130 − driverPrePct`、`s = clip(e + 0.20 × delta15mPct, −2.5, +2.5)`、`signal_i = β_i,lof × s`（513100/513300=1.0，159509=1.15）；权重 `offSession=0`，核心 ETF `pendingResume` 且 161130 正常交易时 `0.45`，常规盘中 `0.34`；`weightEff = weightBase × conf_liq`。`sources.lof161130` 输出 `{ code, name, available, price, chgPct, delta15mPct, turnoverYi, halted, weightEff, confidence, momentumWeight15m, reason }`。
  - **溢价走廊与杀溢价回归专版（默认启用，配置单一来源）**：配置新增 `premiumCorridors`（`513100`: median 13.6 / expandLo 14.0 / warnLine 18.0 / ceiling 20.0 / targetAfterKill 18.0 / killStrength1d 0.45 / highPremBetaUp 0.72 / highPremBetaDown 0.62 / breachDropProbPct 80；`513300`: 10.1 / 13.5 / 16.0 / 18.0 / 15.8 / 0.50 / 0.72 / 0.65 / 100；`159509`: 27.0 / 28.0 / 35.0 / 38.0 / 35.5 / 0.40 / 0.78 / 0.72 / 63）与 `peerSpreadCorridor`（pair `['513100','513300']` / fairSpreadPp 2.45 / loBandPp 1.50 / hiBandPp 3.50 / reversionSpeed1d 0.12 / maxAdjPp 0.22）；三者均归 `microstructure` 组并受 `GROUP_CAPS` 封顶：
    - 驱动与钝化 Beta：`corridorDriverPct = r2(driverPrePct + 0.85 × fxChg1dPct)`；`prem >= warnLine` 时 `effectiveBeta = corridorDriverPct >= 0 ? highPremBetaUp : highPremBetaDown`，`rawEst = effectiveBeta × corridorDriverPct`；`high_premium_beta` 信号 `(effectiveBeta − beta) × corridorDriverPct`；`fx_usdcny` 信号为 `beta × fx` 与 0.85 权重配合，使基础 QQQ/海外双擎/汇率与钝化 Beta 贡献闭合为 `β_eff × D_pre`。
    - `premium_corridor_reversion` 分区间：`prem >= ceiling` 时 `rawKill = −clip(killStrength1d × (prem − targetAfterKill), 0.35, 1.60)`，`D_pre <= −0.5%` 时杀溢价 ×0.35、`D_pre >= −0.3%` 时 ×1，中间线性阻尼（防高溢价下跌日重复看空）；`warnLine <= prem < ceiling` 时 `−(0.20 + 0.30 × t)`，上涨驱动且 `scene='open'` 时按 `warnUpOpenMult=0.40` 缩减以体现收盘较开盘回吐，下跌驱动时按 `warnDownDayDamp=0.45`（与天花板同斜坡 `D_pre` 在 `-0.3%~-0.5%` 线性阻尼）防止双重看空与警示/天花板交界倒挂；`expandLo <= prem < warnLine && D_pre > 0.3%` 时按 gate 给 `+0.25 ~ +0.55pp`；`prem < median − 2.5` 时线性给 `+0.20 ~ +0.40pp` 修复。
    - `peer_spread_100_300`（默认 `enabled:false`，防同指数双标的被静态中枢硬劈成一红一绿；启用时）：`S = P513100 − P513300`，`S < 1.50` 时 513100 `+δ`、513300 `−δ`，`S > 3.50` 两者反向；`δ = min(0.22, 0.12 × 距中枢距离)`；159509 返回 `available:true, status:'inactive', signalPct:0, meta.excluded:true`。
    - 输出与提示：items 与 live items 均新增 `effectiveBeta`、`corridor`（median/expandLo/warnLine/ceiling/targetAfterKill/breachDropProbPct）、`premiumAlert`；`buildPremiumAlert` 在 `prem >= ceiling` 返回 `{ level:'ceiling', breached:true, label:'触XX%天花板·防杀溢价', message:'已触及 XX% 溢价天花板，历史回落概率 XX%', ceiling, warnLine, targetAfterKill, breachDropProbPct, source }`，在 `prem >= warnLine` 返回 `level:'warn'`；`modelLabel` 标记为「V2 溢价走廊专版」。保留 09:30–10:34 `pendingResume` 正常预判与 10:35+ 真停牌锁定。
  - **成交额区间与盘中 U 型量价拟合因子 `volume_turnover_regime`（默认启用，配置单一来源）**：`group/capGroup='volume_flow'`，`scenes=['open','close','live']`，`baseWeight=0.55`，`regimeWeights={open:0.55,close:0.50,live:0.60}`，`thresholds={shrinkRatio:0.85,expandRatio:1.25,crowdRatio:1.80,liveShrinkRatio:0.72,liveBurst15m:1.60}`，`clip=[-0.80,0.75]`，`minHistoryDays=21`；受 `GROUP_CAPS.volume_flow` 封顶。输入全部复用 `etf.hist[].amtYi`（严格 `d < bjtDate` 截断至 T-1）、`etf.turnoverYi` 与 `etf-intraday-ticks-v2` 上一 15 分钟采样，不新增上游请求。
    - Layer A（open/close，严格 T-1）：`resolveVolumeDailyHistory` 计算 `amtPrev/retPrev/MA5/MA10/MA20/r5/r10/r20/amtPct20/trend5v20`（`V-1` 为 hist 中最近 `d < bjtDate` 行，前 21 日不足返回 `available:false`）；`computeVolumeDailySignal`：缩量上涨 `retPrev>+0.5% && r20<0.85` → `-clip(0.35+0.50×(0.85−r20),0.25,0.60)`；放量大涨 `retPrev>+0.5% && r20>=1.25` → `-clip(0.18+0.28×(r20−1.25),0.15,0.45)`；放量大跌 `retPrev<-0.5% && r20>=1.25` → `+clip(0.25+0.35×(r20−1.25),0.20,0.65)`；缩量下跌 `retPrev<-0.5% && r20<0.85` → `+clip(0.22+0.40×(0.85−r20),0.18,0.55)`；天量拥挤 `r20>=1.80 && retPrev>=-0.5%` 追加 `-0.30×min(1,(r20−1.80)/0.70+0.50)`；`s_trend=clip(0.25×(trend5v20−1),−0.18,+0.22)`；`s_daily=clip(s_quad+s_crowd+s_trend,−0.80,+0.75)`。
    - Layer B（live）：`paceCurve(bjtMin,resumedFromHalt)` 分段 U 型累计进度——常规 240 分钟节点 `(0,0)/(30,0.22)/(120,0.55)/(210,0.80)/(240,1.00)`，早盘临停复牌 180 分钟节点（`m_eff=elapsedTradingMin(bjtMin)−60`）`(0,0)/(30,0.32)/(60,0.48)/(150,0.78)/(180,1.00)`；`estFullDay = turnoverYi / max(0.05,F)`，`refAmt = 0.25·MA5+0.25·MA10+0.50·MA20`，`paceRatio = estFullDay/refAmt`，`burst15m = ΔAmt15m / max(0.01, refAmt×ΔF)`（同交易日上一 15m 采样存在且 `prev15mBjtMin < bjtMin` 时计算）。分流：`paceRatio>=1.25 || burst15m>=1.60` 为放量——上涨(`spot > +0.3%`)且 `prem < ceiling` → `+clip(0.25×(paceRatio−1.0),0.10,0.45)`，上涨且 `prem >= ceiling` → `-clip(0.28×(paceRatio−1.0),0.12,0.50)`，盘中急跌(`spot < -0.5%`) → `+clip(0.22×(paceRatio−1.0),0.08,0.40)`；`paceRatio<0.72` 为缩量——上涨(`spot > +0.5%`) → `-clip(0.40×(0.72−paceRatio)+0.10,0.10,0.40)`，微跌(`spot < -0.3%`) → `+clip(0.30×(0.72−paceRatio)+0.08,0.08,0.30)`；轨道为 neutral 时 0；`signal = clip(s_live, −0.65, +0.60) × sqrt(max(0.15, 1 − itemProgress))`。安全门控：`pendingResume` / 非 `am|pm`（`off_session`）/ `F < 0.05`（`early_session`）禁用 Layer B（绝不把零成交当缩量）并平滑回退沿用 Layer A（T-1 昨日量价信号，`meta.layer='A_fallback'`、`meta.gatedLayerB`），保证盘前/临停/开盘极早期 `live` 与 `close` 零跳变；`halted` / `turnoverYi<=0`（`zero_turnover`）一律返回 `available:false, signalPct:0, weightEff:0`。引擎通过 `volumeByCode` 注入 `{daily, live:{turnoverYi, prev15mTurnoverYi, prev15mBjtMin, pendingResume, halted, resumedFromHalt, haltMinutesToday, bjtMin}}`；`factorBreakdown` 输出白话 reason（Layer A 含昨额与 5/10/20 日均额倍数/四象限；Layer B 含实时成交额 vs 同进度均额/预计全天倍数/15m 加速/天花板分流）。
  - `premium_history_regime` 旧版溢价历史轨迹与条件回归（默认 `enabled:false`，回归测试通过 `legacyConfig` 启用；与旧 `premium_structure_ou` 历史行为一致，`scenes=['open','close','live']`、`baseWeight=0.30`、`regimeWeights={ highPctOverheat:0.40, intradayLive:0.25, normal:0.30 }`、`clip=[-1.8,1.5]`）：历史序列严格过滤 `d < bjtDate`（剔除当日动态点）且最多 120 日，优先 `analyticsItem.dynPremHist`，不足 `minHistoryDays=20` 时回退 `etf.premHist`，有效天数 `<20` 时 `confidence=validDays/20`；无历史时 `available=false`（不造假）。120 日分位 `pct120` 由 T-1 序列与正交后的当前溢价重算，不信任可能含当日动态点的 `kill5d`。三项子信号：① 历史相似次日漂移：同申赎状态组、当前溢价 `±1.5pp` 内且次日仍早于当日的历史样本，`s_analog = 0.45 × median(next.v − cur.v) × clamp(N/8, 0, 1) × analogDriverMult`，其中 `analogDriverMult` 在 `|driver|<=0.5` 为 0、`0.5~1.0` 线性升至 1（防弱驱动噪声）；② 5 日斜率回归：`Δ5 = premNow − hist[len−5].v`，`Δ5>+3pp && pct120>80%` 为过热负修正、`Δ5<−3pp && driverPrePct>=0.5` 为超跌正修正，`s_slope = clip(−0.12×Δ5, −0.80, +0.60)`，未触发为 0；③ live 盘中 IOPV 超调（仅 `scene='live'` 且 `phase in {am,pm}`）：仅使用真实 eastmoney IOPV 的当前溢价（`Number.isFinite(etf.premiumPct) && iopvSource === 'eastmoney'`，否则 `iopvAvailable=false` 且 `sourceOk=false`），昨收优先 `closeIopvPremHist` 中 `d < bjtDate` 最后一条、缺失回退历史最后一条，`Δintraday>+1.5pp && pct120>85%` 时 `−0.22×(Δ−1.5)`，`Δintraday<−1.5pp && driverPrePct>0` 时 `+0.15×(−Δ−1.5)`；`iopvAvailable===false` 时盘中项强制为 0 且置信度封顶 `missingIopvConfCap=0.40`；IOPV 可用但盘中/昨收缺失时盘中项为 0 并以 `liveMissingIopvConf=0.65` 降权。总信号由引擎按 `[-1.8,1.5]` 裁剪；`regimeKey` 过热取 `highPctOverheat`，否则 live 取 `intradayLive`，其余 `normal`；`meta` 须记录历史源/有效天数/截止日/分位/`Δ5`/样本数/`analogDriverMult`/`iopvAvailable`/各子信号与是否缺 IOPV，在 `factorBreakdown` 中与 `premium_structure_ou` 分别独立列示。
  - 快照兼容：`schemaVersion=4`，`etf-forecast-snapshots-v2` / `etf-live-hourly-v2` 落库剔除 `factorBreakdown`；`review` / `compareHistory` 只读既有字段，旧快照缺因子拆解不影响复盘。
  - **V2 美股休市日境内独立定价模式 `us_holiday_onshore_solo`（强制，配置单一来源）**：配置唯一来源为 `lib/etf-v2-factors.config.js#usHolidayMode`：`staleThresholdSec=7200`、`factorWeightOverrides={overseas_dual_ext:0, lof_161130_anchor:{corePendingResume:0.55, intradayNormal:0.45}, premium_corridor_reversion:1.0, peer_spread_100_300:1.0, volume_turnover_regime:0.75}`、`liveSpotExponent=0.70`、`closeHalfWidthScale=0.85`；引擎/因子内禁止再写死休市权重、指数或阈值。
    - **绝对墙钟新鲜度**：引擎接收 `nowSec`（默认 `Math.floor(Date.now()/1000)`）、`isWeekday`、`prevCnTradeDate`（`lib/etf.js` 通过 `prevCnTradingDate(bjtDate)` 计算上一 A 股已完成交易日并传入）；对 `qqqExtended.extTs` 与 `nq00y.quoteAt` 计算 `absAgeSec = max(0, round(nowSec − ts))`（缺失为 `null`），`> staleThresholdSec` 或 `null` 即判源冻结：`active=false`、`weight=0`、`status='holiday_closed'`。双擎融合与 `alphaFresh/alphaLiq` 门控只允许活跃且绝对新鲜的源参与，禁止再以相对 `lagSec` 作为新鲜度判据。
    - **已定价隔离**：`regBasePricedIn = !!(effQqqDate && prevCnTradeDate && effQqqDate < prevCnTradeDate)`；为 `true` 时 `qqq_regular_base` 权重/信号置 0（`status='priced_in'`）且建模有效 `rRegEff=0`，防止经 `driverPrePct` / `corridorDriverPct` / 161130 excess 泄漏；API 顶层 `qqqDate` / `qqq1dPct` 仍保留原始事实值。`effQqqDate >= prevCnTradeDate`（如平安夜半日市收于 12-25 02:00 BJT）保留常规收盘基准。
    - **休市激活与边界**：仅工作日 `isWeekday===true` 且 `qExtActive===false && nqActive===false` 时 `usHolidayClosed=true`、`pricingMode='us_holiday_onshore_solo'`。休市态按 `factorWeightOverrides` 覆写权重并忽略旧快照海外 `preLockedDeltaPct` / `fusedPostDeltaPct` / `intradayDeltaPct`；`engineParams.liveSpotWeightPower = liveSpotExponent`（实价锚 `progress^0.70`）；收盘与实时半宽基底乘 `closeHalfWidthScale`。零权重/提权因子分别标 `holiday_closed` / `holiday_boosted`。周末不激活休市模式、保留周五常规收盘，但超时夜盘/期货源仍按 `absAgeSec` 冻结。
    - **接口兼容**：新增 `forecastV2.usHolidayClosed`、`pricingMode`、`prevCnTradeDate`、`regBasePricedIn`，`sources.qqqExtended` / `sources.nq00y` 补充 `absAgeSec`、`status`、`active`、`weight`，`live` 补充 `nqActive`、`qqqExtActive`（休市时海外价/涨跌置空）；原有字段保持向后兼容。V1 `forecast` 公式与字段零改动。
- **V2 同口径复盘与共同交易日对照**：读取 `etf-forecast-snapshots-v2`，输出 `review.v2`（`available/cnDate/usDate/usChgPct/open/close/realtime/win5/items`）与 `review.items[].v2`（开盘/收盘/实时 + 近 5 日命中；无 V2 盘前快照时 `reason='no_v2_snapshot'`，禁止伪造）；判定沿用 `snapDirHit`、区间容差 `±0.005pp`、`absErr`。`review.compareHistory` 只统计 V1 与 V2 均有快照的已收盘交易日交集：`{ overlapDays, sufficient: overlapDays >= 20, minRequiredDays: 20, open, close, realtime, buckets, daily }`，每指标输出 `v1Mae/v2Mae/v1DirRate/v2DirRate/v1RangeRate/v2RangeRate/v1DirHits/v2DirHits/v1RangeHits/v2RangeHits/wins{v1,v2,tie}/days/samples`，`daily` 为最近 15 个共同交易日 `{ date, open, close, realtime: { v1Mae, v2Mae, winner, samples } }`（最新在前）。V2 开盘/收盘复盘盘前槽位回退链固定为 `pre > open > night`（取首个未停牌且 `adjEstPct != null` 的快照项），缺槽才标 `no_v2_snapshot`，禁止补造。`research.backtest.v2Compare` 同步输出上述共同样本字段与 `buckets`。
- **分行情桶（≥20 日才解锁显著性）**：`buckets` 固定 `strong_up`（QQQ 当日涨跌 `>= +1.0%`）/ `strong_down`（`<= -1.0%`）/ `range`（其余）/ `halt`（V2 当日快照出现 `haltedCodes` 优先归入）；每桶输出 `{ days, open, close, realtime }`，字段与 `finalizeMetric` 一致；`overlapDays < 20` 时 `sufficient=false` 且页面/注释必须标「样本不足，仅供参考」，禁止在此之前做无依据参数拟合。

### ETF 溢价口径与数据可信度（强制）

- **溢价三口径分离**：`premiumPct` 只允许真实实时 IOPV 溢价，来源为东财主源（`iopvSource='eastmoney'`）或腾讯行情兜底（`iopvSource='tencent'`，解析 `qt.gtimg.cn` 的 `f[78]` IOPV 与 `f[30]` 行情时间，共享 `lib/tencent-quote.js`）；实时来源判定统一走 `lib/etf-iopv.js#isLiveIopvSource`。两源 IOPV 均缺失/回退官方净值时 `premiumPct = null`、`iopv = null`、`iopvSource = 'nav_fallback'`，另输出 `navPremiumPct`（官方净值溢价）与 `iopvDisplay`（回退时为官方净值）。页面 IOPV 位置缺失显示 `—`，官方净值单独成行/列，禁止把官方净值溢价标成「实时溢价」。
- **历史溢价曲线**：`premHist` 为官方净值事后口径（含 T 日美股，存在前视/滞后），`premHistMeta = { mode: 'nav_posthoc', label: '官方净值溢价（事后口径）', note }` 必须随接口输出且前端展示；`closeIopvPremHist` 只来自上线后每日 15:00 快照累积。
- **数据质量 `quality`**：`{ quoteAt, iopvAt, navDate, quoteSource, iopvSource, usableForForecast, warnings }`；`f124`/`f[30]` 为行情时间戳；`usableForForecast` 只用于警示条、卡片/表格标记与后续新预判，不影响旧预判。腾讯兜底携带有效 IOPV 时 `quoteSource='tencent'`、`iopvSource='tencent'`、`usableForForecast` 与东财实时口径一致，页面表格标「腾讯 IOPV」；腾讯兜底无 IOPV（`f[78]` 缺失/`<= 0`）时 `quoteSource='tencent'`、`iopvSource='nav_fallback'`、`usableForForecast=false` 并输出「无 IOPV」告警。
- **申赎状态枚举**：`normSubState` 输出 `open/limited/paused/secondary_only/unknown`，统一 `sgState/sgLabel/sgScore/shState/shLabel`、`paused30d/limited30d` 与四维判定维度 2 统计；`sgScore` 只对开放申购为正向，`secondary_only` 既不算暂停也不算限购。PCF 额度无官方结构化源时显示「额度未获取」，不硬编码。
- **资金流估算降级**：`flowEstimated: true`、`flowMethod: 'vol_over_turnover_x_nav'`；腾讯日 K 使用 `newfqkline/get`，第 8/9 列为换手率(%)/成交额(万元)，换算 `amtYi = 第9列/1e4`、`sharesYi = 成交量(手)×100 ÷ (换手率/100) ÷ 1e8`；旧 6 列格式或数值非法时字段降级为 `null`，不得中断 K 线解析；`flowHist` 项含 `{ d, sharesYiEst, netSharesYiEst, netAmtYiEst, anomaly }`；金额按净值而非收盘价；暂停/仅场内日仍出现正净申购标 `anomaly: 'paused_but_positive'`；盘中不计当日份额；`net5dIncomplete/net20dIncomplete` 按交易日完整性标注，不得按可用条数充当 N 日。
- **复盘只评估已收盘交易日**：当日北京日期且 <15:00 的 K 线剔除；`navForDay` 必须精确匹配 K 线 `d`，缺失不沿用更早净值；输出 `actualOpenPrice/actualClosePrice`（实际成交价）与开盘复盘 `dirHit/rangeHit/openAbsErr/baselineAbsErr`；无 `pre` 快照时回退 `legacy_rule`。
- **实时预判复盘**：对每个已收盘交易日取该日预判快照中 `late > pm > mid > open > pre > night` 最新且 `live.phase !== 'post'` 的快照（`findLiveSnapshot`），对比实际收盘涨跌幅，输出方向命中、区间命中（±0.005pp 容差）、`absErr`；复盘汇总 `review.realtime = { available, slot, capturedAt, dirHitCount, dirTotalCount, rangeHitCount, rangeTotalCount, avgAbsErr }`。当日无盘中快照时该行显示「盘中快照未捕获」，不得补造。

### ETF 分析模块口径（`analytics`, 强制）

- 顶层新增 `analytics`（`modelVersion='analytics-v2'`），与 `forecast` 完全独立；旧开盘/收盘/实时预判字段与算法不得被其覆盖或改写。
- **汇率**：USD/CNY 优先 Yahoo `CNY=X`（`fetchYahooOhlc`），失败回退 FRED `DEXCHUS`；`analytics.fx={source,date,value,chg1dPct}`，缺失时输出 warnings 且相关模型不算、不填 0。
- **基准指数**：513100/513300 用纳斯达克100（Yahoo `^NDX` → 东财 `100.NDX` → 新浪 `.NDX`）；159509 用纳斯达克科技市值加权 NDXTMC（Yahoo `^NDXTMC` → 东财 `251.NDXTMC` → 新浪 `.NDXT` 代理）。使用代理时 `benchmarkProxy=true`、`benchmarkLabel` 标明「代理」并在 `fair.warnings`/`transmission.warnings` 提示。
- **动态公允价值**：`fairNav = 官方净值 × (最新基准/净值日锚点基准) × (最新汇率/净值日锚点汇率)`；锚点取 `<= navDate` 与 `< navDate` 两种口径给出 `fairNavLow/High` 与 `dynamicPremiumLowPct/HighPct` 误差带；`dynamicPremiumPct = price / fairNav − 1`，与实时 IOPV 溢价差 `|diff|>5pp` 标 `divergence=true`。`dynPremHist` 回填近 120 日（使用早于 K 线日的官方净值避免前视；仅已收盘 K 线，当日盘中未收盘 K 线不进入历史标签），`dynPremHistMeta.mode='model_estimate'` 标注「模型估算」。
- **5 日杀溢价评估（`kill5d`，替代旧四情景 progress）**：
  - 输出 `asOfDate/valuationSource`（`dynamic_fv|iopv_snapshot|unavailable`）、`currentPremiumPct/premiumPercentile120d/premiumZ60/recentChange5dPp`、`recent5dPremiumPath[{date,val,source}]`、`currentState{state,label}`、`killProb5d`、`backtestProb5d`、`similarHistoryStats`、`allHistoryStats`、`pathSimilarStats`、`pricePressureEst`、`drivers[{type:pressure|buffer|info,text}]`、`lastReview5d`、`warnings`。
  - **事件定义**：t 日动态溢价 `P_t > 1.0%`，且未来 5 个交易日 `t+1..t+5` 内 `max(P_t − P_{t+k}) ≥ 2.0pp`；强度事件阈值 3.5pp 作为次要统计。当前 `P_t ≤ 1.0%` 返回 `available:false` 且注明「无溢价可杀」。
  - **防前视**：历史序列由各交易日 15:00 可得动态公允价值 `FV_t = NAV_{t−1} × (Idx_t/Idx_{t−1}) × (FX_t/FX_{t−1})` 计算 `P_t = Price_t/FV_t − 1`；不得用 T 日官方净值回溯、不得用盘中未收盘 K 线生成标签；特征只用 `≤ t` 数据，标签用 `t+1..t+5`；当前点与历史点均标注 `source='dynamic_fv'`，不与其他溢价口径混用。
  - **模型与门控**：特征 `premiumPct/premiumPct120d/premiumZ60/premiumChg5d/premiumAccel/statusCode/idxRet5d/fxChg5d/volRatio5d`（覆盖率 <70% 或 <15 条的因子自动剔除；缺失值标准化后置 0，并保留 `missingAny` 指示；成交额缺失时 `volRatio5d` 自动剔除，不填 0）；L2 逻辑回归；Purged Walk-Forward：训练至少 60 条、训练/验证间至少 5 个交易日 Embargo；样本门槛为有效样本 ≥60 且正例 ≥12，样本外 ≥20 条；仅当 `brierModel ≤ brierBaseline` 且 `ECE ≤ 0.12` 才 `passedValidation=true` 输出概率。未通过/样本不足必须 `available:false`、`pointEst=null`，只给原因、样本量、Brier/ECE 与历史相似样本统计。
  - **概率输出（仅通过后）**：`p_est = clamp(0.5×p_raw + 0.5×p_sim, 0.05, 0.95)`（`p_sim` 为历史相似样本命中率，样本 <3 时仅用 `p_raw`），概率字段 `pointEst/low80/high80` 为 0–100 百分数；80% 区间用 Wilson 区间（有效样本 `n_sim≥8` 用 `n_sim`，否则 `max(10, oosN)`）；置信度：`n_sim≥25` 且通过为「高」，`n_sim≥12` 且通过为「中」，否则「低」。
  - **历史相似场景与回撤/目标价位统计**：已收盘历史标签行中当前溢价 ±1.5pp 且同类申赎状态（open / 暂停·限购·仅场内）样本；同类不足 5 条时放宽为不限申赎状态并标 `stateFilter='未限定'`。`summarizeAnalogRows` 输出 `sampleCount/hitCount2pp/hitRate2pp/hitCount35pp/hitRate35pp/medianMaxDropPp/p90MaxDropPp/maxDrawdownPp/maxDrawdownPctOfPremium/medianMaxRisePp/maxRisePp/maxRisePctOfPremium/medianFutureEndPct/medianFutureMinPct/medianFutureMaxPct`，其中回撤/上冲为各样本未来 5 日最大回落/上冲 pp，比例为回撤/上冲除以当时溢价，样本 <5 时占比置 null 并标注不足。`targetMoves` 输出 5 档目标价位触及占比：`down1pp/down2pp/down3pp`（<= 当前溢价 −1/−2/−3pp）与 `up3pp/up5pp`（>= 当前溢价 +3/+5pp），每档 `{key,label,targetPct,hitCount,sampleCount,hitRatePct}`，hit 为未来 5 日 `futureMinPp<=target` 或 `futureMaxPp>=target`。
  - **全部历史对照**：`allHistoryStats` 用同一 `summarizeAnalogRows` 对全部已收盘历史标签行计算（不限当前溢价与申赎状态），供页面与相似样本对照，不冒充当前条件概率。
  - **近 5 日路径相似**：`pathSimilarStats` 在已收盘历史标签行中筛选 `|prem − 当前溢价| ≤ 2.5pp` 且 `|chg5 − 当前近5日溢价变动| ≤ 1.5pp` 的样本；不足 5 条时放宽为 `|prem − 当前溢价| ≤ 3pp` 且 5 日变动同方向；输出 `recentChange5dPp/filter/premiumWindowPp` + `summarizeAnalogRows` 统计（含 `targetMoves`）；当前 `chg5` 缺失时返回 unavailable 说明。
  - **历史类比回测概率（`backtestProb5d`，`method='historical_analog_backtest_v1'`）**：用于回答「当前相似条件下历史上未来 5 日回落 ≥2pp 的比例」。当前点取 `similarHistoryStats` 同口径相似样本命中率 `(hits+1)/(n+2)` 或原始命中率，`pointEst/low80/high80` 为 0–100 百分数，80% 区间用 Wilson 区间（z=1.2816），置信度按样本数（≥25 高、≥12 中、否则低）；样本 <5 或申赎状态未知时 `available:false, pointEst=null`。滚动回测 `rollingBacktest`：对历史每个交易日 t，只使用 `labeled.slice(0, t−5)`（池 ≥20 条，5 日 Embargo 防前视）中的相似样本估计概率，计算样本外 Brier/基线 Brier/ECE（5 bins）/方向命中率，输出 `{samples,brier,brierBaseline,ece,hitRate,baselineRate,passedValidation,reason}`；未通过时仍可展示当前历史频率，但必须标注「仅作历史频率参考」。

  - **价格压力**：默认 2.5pp（强回落 3.5pp），`impliedPriceChangePct = ((1+target)/(1+current) − 1) × 100`，`target = current − assumedDropPp`；只表示纯溢价收敛对应价格变化，不含指数与汇率涨跌；当前溢价不足该幅度返回 null。
  - **上次复盘（5 日前）**：优先取模型通过后的滚动样本外记录；模型未通过时取 `backtestProb5d` 滚动类比回测中 5 个交易日前日期的判断（`source='backtest_analog'`）；对比方向命中与实际最大回落；不存在则 `available:false` 并说明原因，不补造。
  - **降级**：动态溢价缺失时 `valuationSource='unavailable'` 且相关字段 null；若仅 IOPV 可用则 `valuationSource='iopv_snapshot'` 并警示历史样本口径不一致；禁止输出伪精确概率或硬编码历史 IOPV/PCF。
- **传导对齐**：`transmission.modelVersion='transmission-v2'`；`overnight`（基准指数优先、缺失才用 QQQ 并标代理）、`futures`（独立日期与 `overlapsOvernight`，禁止与隔夜直接相减/相加）、`fx`、`beta`（近 60 日滚动协方差，样本 <20 为 null，rawBeta 与截断 [0.5,1.6] 后值均输出，`betaSource='rolling_60d_cov'`）；`alignedExpectedPct = ((1+β×underlying/100)×(1+fxChg/100)−1)×100`，任一输入缺失输出 null 并写 warnings。
- **每日收益归因**：只用官方净值与 K 线同日期精确匹配的最近两日，输出 `priceChgPct/navChgPct/premStartPct/premEndPct/premiumEffectPct/residualPct`，满足 `1+r_price=(1+r_nav)×(1+prem_end)/(1+prem_start)`；另给基准/汇率分解与 `unexplainedNavPct`，数据未对齐显示 `available:false`。
- **PCF 额度**：无稳定免费官方结构化源，`pcfQuota={available:false,note}`，页面显示「额度未获取」；禁止硬编码或用量能反推。

### ETF 研究模块口径（`research`, 强制）

- 顶层新增 `research`（`modelVersion='research-v1'`），与旧 `forecast`、`analytics` 独立；旧三行预判字段与算法继续保持不变。
- **QQQ 日线兜底**：Yahoo → 东财 `105.QQQ` → 本地 SQLite `daily_closes`（`symbol='QQQ'`，服务端已落库历史，至少 130 点才采用）；三源都不足时 `qqqHist=[]` 并记录 errors，不伪造。
- **条件历史统计**：基于 `premHist`（官方净值事后溢价）未来 1/5/20 日 Δ溢价（pp）分布，按 6 个维度分组：溢价区间、申赎状态、5 日动量、成交额放大（前 20 日均额比）、前晚 QQQ、USD/CNY 变动；每组输出样本数、1/5/20 日 `{n,meanPp,medianPp,downRate}`；缺失因子归入「未知」，不得填 0。
- **概率模型门槛**：逻辑回归标签为「未来 5 日溢价收缩 ≥2pp」；仅纳入覆盖率 ≥80% 的因子（至少 2 个：溢价率、非开放申购、5 日动量、成交额放大、前晚 QQQ、汇率之一）；滚动样本外（最少 60 条训练、≥20 条样本外）；仅当样本外准确率 > 多数类基线 + 5pp 时才输出 `available:true` 与 `probabilityPct`，否则必须 `available:false` 并给出 `reason/样本数/样本外准确率/基线`，页面禁止显示概率数字。
- **滚动回测**：读取 `etf-forecast-snapshots-v1`，排除当日 15:00 前的未收盘日期；开盘预判对比实际开盘（基线为隔夜 QQQ 映射误差/方向），实时预判取收盘前最后盘中快照（`late` 优先且 `live.phase!=='post'`）对比实际收盘（基线为收盘预判误差）；输出方向命中率、区间覆盖率、MAE、基线 MAE 与改善；快照样本 <20 个交易日时 `sufficient=false` 且页面标注「样本不足，仅供参考」。杀溢价信号（单日溢价降 ≥2pp、溢价 ≥30% 后 5 日价格均值/下跌占比/Δ溢价均值）基于官方净值事后溢价与历史收盘价，同样受样本不足提示约束。
- **替代 ETF 对比与切换成本**：对比三只 ETF 的基准、溢价（无 IOPV 时用净值溢价并标注）、成交额、换手率、申赎状态、费率；费率无官方结构化源时 `feePct:null` 且 `feeNote='费率未获取（无官方结构化源）'`，禁止填 0。切换成本只对同基准对（513100↔513300）估算：假设双边佣金 0.04% + 双边滑点 0.06% = 0.10%，输出溢价差、假设成本、扣成本理论优势、盈亏平衡溢价差，并注明非交易建议；159509 基准不同，只输出 `crossBenchmark` 警示，不做切换估算。

### ETF 全市场对比口径（`nasdaqEtfs`，强制）

- 采集独立在 `lib/etf-peers.js`，仅在 `lib/etf.js collect()` 内调用并挂到 `/api/etf` 快照 `nasdaqEtfs`，请求处理函数只读缓存；不得改动 3 只核心标的（`513100`/`513300`/`159509`）既有预判/判定/杀溢价/研究口径。
- 字段口径：实时溢价 `premiumPct = (price / iopv − 1) × 100`（IOPV 缺失回退东财 `−f402` / 腾讯 `77`）；份额 `sharesYi = 总份额 ÷ 1e8`（东财 `f21 ÷ f2`，腾讯 `72`）；成交量输出 `volumeLots`（手）与 `volumeWanLots = volumeLots ÷ 1e4`；成交额 `turnoverYi = 成交额(元) ÷ 1e8`（腾讯万元 ÷ 1e4）；`turnoverRate` 换手率；跟踪口径按名称归类 `纳斯达克100` / `纳指科技市值加权` / `纳斯达克生物科技`，不得把不同指数标的当作同质对比。
- 上游失败错误信息必须短（如 `东财:push2.eastmoney.com curl 56`）；东财失败但腾讯成功时 `source='tencent'`、`stale=false`，不写入顶层 `errors`；双源都失败才进顶层 `errors` 并沿用旧快照 `stale:true`。
- 周期涨幅口径（强制）：`chgPct` 日内涨幅沿用行情源当日涨跌幅；`chg1wPct` 周内涨幅 = 现价相对上周最后交易日收盘 − 1；`chg1mPct` 月内涨幅 = 现价相对上月最后交易日收盘 − 1；`chgYtdPct` 今年涨幅 = 现价相对上年最后交易日收盘 − 1（自然周期，北京时间周一/每月 1 日/每年 1 月 1 日切界，`r2((price / baseClose − 1) × 100)`）；`periodBase = { week, month, year }` 记录基准交易日；基准缺失返回 `null`（页面显示 `—`、排序置底），不得用上市首日/发行价等替代口径。
- 周期基准采集（强制）：通过共享 `lib/tencent-kline.js` 的 `fetchTencentKline(secid, 640)` 拉腾讯日 K，按 `kv(etf-nasdaq-period-v3)` 的 `periodKey` 缓存周/月/年基准，同周期内不重复拉取；周期失败只记录 `periodError`，行情仍正常返回且 `stale=false`。东财实时行情只有 `f170`/`f291`/`f120`/`f121`/`f122`（日内/10/20/60日/年初至今），无自然周/月涨幅字段（`f174`/`f175` 为 52 周高低），不得把 20/60 日当作自然月或把 52 周高低当作周/月涨幅。
- 标的排除（强制）：`EXCLUDED_CODES = {'513290'}`（纳指生物科技 ETF，跟踪指数与纳指 100/科技不可比）；动态发现、名单缓存读取、最终 `items` 与失败回退 `prev` 均须过滤并重算 `summary`，`SEED_ITEMS` 不得包含该代码。
- 走势序列与校准预测（强制）：同一缓存项基于完整 640 行日 K 在缓存内保存 `ext`（640 日 OHLCV），向前端 `nasdaqEtfs.hist` 输出维持最近 **250 个交易日** 12 条序列：`o` 开盘价、`h` 最高价、`l` 最低价、`c` 收盘价、`chg` 日内涨幅（相对上一交易日收盘）、`wk` 周内涨幅、`mo` 月内涨幅、`ytd` 今年涨幅（分别以该日期所在自然周/月/年的上一基准收盘计算，与表格口径一致）、`vol = volLots ÷ 1e4` 万手、`amt = 第 9 列万元 ÷ 1e4` 亿元、`tr = 第 8 列` 换手率、`sh = 成交量×100 ÷ 换手率 ÷ 1e8` 亿份；`histAt` 超过 12 小时或旧格式缺 `d[]`/`o`/`h`/`l`/`chg`/`vol` 时随快照补拉；输出 `nasdaqEtfs.hist = { days: 250, dates:[并集升序], byCode:{ code:{ o,h,l,c,chg,wk,mo,ytd,vol,amt,tr,sh } } }`，按并集日期对齐、缺失补 `null`（停牌/上市不足）。交易日 15:00 后将真实 `iopv > 0` 的全市场收盘溢价落库 `kv('etf-peers-iopv-close-v1')`（保留 750 天，不伪造历史 IOPV）。服务端 `lib/etf-projection.js` 基于 640 日 OHLCV、中国 A 股法定节假日日历（`lib/cn-calendar.js`）、核心标的滞后 `T−1` 动态溢价与外生锚点（无前视），随快照派生 `nasdaqEtfs.projection = { asOf, modelVersion, dataQuality, backtest, pairs, weekForecast }`：用 Garman-Klass OHLC + 隔夜跳空 EWMA（`λ=0.94`）波动率、按指数分组（NDX / NDXT）经验贝叶斯收缩漂移与 Walk-Forward Split-Conformal 样本外经验分位数校准未来 5 个 A 股交易日（`T+1..T+5`）点位 `q50`、80% 区间 `q10–q90`、逐日相对前一日 `q50`（首日相对锚点收盘 `T`）的涨跌范围 `chgLowPct~chgHighPct`、预测涨跌 `chgPct`（中位 `q50` 相对前一日基准）与累计涨跌 `cumChgPct`（相对锚点收盘 `T`）以及上涨概率 `upProb`，`weekEnd` 同步输出相对锚点的 `cumChgPct`（`insufficient` 点位的 `chgPct/cumChgPct` 为 `null`，停牌锁定为 `0`），并用分层收缩 AR(1)/OU + 800 对偶路径 Brownian Bridge 首达模拟输出两两配对 `1/3/5/10/20` 日交叉概率与 3 日 Embargo 今日阶段顶/底条件概率。`hist` 与 `projection` 随既有快照缓存输出，不新增接口、不触发请求处理函数内采集。
- 共享腾讯日 K（强制）：核心 ETF 与全市场 ETF 的腾讯日 K 调用统一走 `lib/tencent-kline.js`（`newfqkline/get`、串行队列 300ms 间隔、单只退避重试一次、HTML 拦截页检查），不得在调用方另建并行队列；解析不得假设固定列数，缺少换手率/成交额时保留 K 线并降级为 `null`。量化美股日线同样复用该共享模块与串行队列：腾讯美股 K 线必须带交易所后缀（无后缀 `usQQQ` 只返回 2 条稀疏记录），后缀由 `smartbox.gtimg.cn/s3/?q=<SYMBOL>&t=us` 的 `v_hint` 精确匹配 ticker 解析并进程缓存/在途合并（`resolveTencentUsCode` → `usQQQ.OQ`/`usSPY.AM` 等），解析失败不猜后缀；`fetchTencentUsDaily(symbol, 640)` 行格式 `[date, open, close, high, low, volume, ...]` 转为 `{t,o,h,l,c,v}`，OHLC 无效行丢弃并按日期升序去重；无腾讯现货代码的标的（如 `BTC-USD`）禁止映射到同名 ETF 伪造数据，走原兜底链并如实降级。
- 页面共用 `public/etf-peers.css/.js`（`etp-` 前缀隔离），旧页 `/etf` 与 5 个主题页均显示同一对比模块：汇总 5 卡（纳入只数/合计份额/合计成交额/平均溢价/最高溢价标的）+ 13 只对比表（代码/名称/最新价/日内涨幅/周内涨幅/月内涨幅/今年涨幅/IOPV/实时溢价/份额/成交量/成交额/换手率）+ 排序（成交额/份额/溢价/涨跌快捷按钮 + 12 列表头升降序）+ 口径脚注；涨跌与周期涨幅沿用 A 股习惯涨红跌绿，基准缺失显示 `—`。- 主题配色按 `html[data-pack="v1".."v5"]` 与旧页 `html[data-theme]` 变量适配，浅色/深色主题下文字与溢价徽标对比度均须 ≥ 4.5（脚本实测）；窄屏只允许表格容器内部横向滚动，页面 `documentElement.scrollWidth === clientWidth`。
- 公共刷新（旧页刷新按钮、主题页 `#tcRefreshBtn`）与 60s 可见轮询均复用 `/api/etf`；前端按数据签名跳过无变化重绘。

## 配置管理（强制）

- 所有密钥/凭据/运行参数统一登记在 `lib/config.js` 的 `SCHEMA` 中，代码里**不得保留任何真实密钥默认值**；当前项：`FRED_API_KEY`、`TREASURY_API_CLIENT_ID`、`TREASURY_API_CLIENT_SECRET`、`BAIDU_TRANSLATE_APPID`、`BAIDU_TRANSLATE_SECRET`、`PORT`、`HOST`、`HTTPS_PROXY`、`DB_BACKUP_TOKEN`、`SITE_NOTICE_TEXT`、`SITE_NOTICE_URL`（以及 AI/IM 相关 `noDb` 项）。
- 读取优先级：**SQLite `kv('app-config')` → 本地 `.env` → `process.env`**。`config.enableDb()` 必须在 `ensureDirs()`（种子恢复）之后调用，避免在空库上过早读取。
- 写入（分块整体保存）：设置面板按 `SCHEMA` 分组渲染为配置块，块内提供「编辑本组 / 保存本组 / 取消」，整组一次提交 `POST /api/config { group, updates }`（兼容单项 `{ key, value }`）。服务端先整组校验（`PORT` 为 1–65535 整数、`HOST` 为合法监听地址、`HTTPS_PROXY` 为 http/https URL、`SITE_NOTICE_URL` 仅允许 http(s) 或站内单斜杠根路径；未知键/跨组键返回 400），全部通过后仅把与当前有效值有差异的键一次性更新到 SQLite `kv('app-config')`、本地 `.env`（保留注释与未知 key）与 `process.env`；空值表示清除该键；无变化返回 `unchanged: true` 且不写快照、不重启；任一校验失败不得写入部分配置或生成 pending。`PORT`/`HOST`/`HTTPS_PROXY` 标记 `restart: true`。`SITE_NOTICE_TEXT` 标记 `multiline: true`：保存时统一换行为 `\n`，写入 `.env` 时转义 `\`/`"`/换行并强制加引号，读取 `.env` 时仅对 `multiline` 项解码 `\n`/`\"`/`\\`，避免破坏快照与旧配置兼容。
- 全站信息提示（强制）：`GET /api/site-notice`（`Cache-Control: no-store`）只返回 `{ text, url, enabled }`，不暴露完整配置；`enabled` 仅由 `SITE_NOTICE_TEXT.trim()` 是否非空决定；配置中的非法 URL 在读取时静默降级为空串，不阻断页面。弹框由共享 `SiteNotice` 组件全站统一渲染，禁止在页面内直读 `/api/config` 或另写提示弹框。
- 保存前备份与 2 份成功快照（强制）：`data/config-history/` 为运行时目录（已在 `.gitignore` 忽略；快照含密钥明文，禁止提交）。需重启键变化时先写 `pending.json`（保存前 `before` 快照，必须同时包含 SQLite kv map、`.env` 原文与进程环境），非重启保存成功后直接轮换历史。成功历史固定保留 2 份：`current-success.json`（本次成功）与 `prev-success.json`（上次成功）；每次成功且有效配置值发生变化时 `prev ← 旧 current、current ← 新快照`，值相同只刷新当前时间、不覆盖 prev；回滚不得改动这两份成功快照。`GET /api/config` 的 `status` 只暴露快照时间与 `savedKeys`，不得返回密钥明文。
- 重启监督与回滚（强制）：需重启保存或手动 `POST /api/restart`（30s 冷却，经 `__RESTART_AT` 跨重启延续）由旧进程监督：先停止监听，再 `spawn` 带 IPC 的子进程（`__RESTART_FROM`/`__CONFIG_BOOT_CHECK=1`）；子进程监听成功才发送 `ready`，旧进程收到后调用 `commitBootSuccess` 轮换快照、写状态 `ok` 并退出；监听失败（如 `EADDRINUSE`，握手子进程每 250ms 重试最多 16 次；非握手直启 8 次）或超时/提前退出时子进程上报具体原因，旧进程调用 `rollbackPending` 还原 SQLite、`.env` 与进程环境，再拉起回滚子进程并写状态 `rolled-back`（`rolledBack: true` + 原因）；若回滚子进程也启动失败，旧进程自行重新 `listen` 兜底。非握手直启失败且存在 `pending.json` 时也先回滚再退出。`GET /api/restart/status` 返回状态（`pending/starting/ok/rolled-back/failed`）与是否回滚；`/api/health` 与 `/api/restart/status` 返回 `Access-Control-Allow-Origin: *` 供改端口时跨源探测。
- 前端重启等待与刷新（强制）：保存需重启块后前端轮询目标端口与旧源（`fetch` 加 AbortController 超时，避免被占用端口挂住）的 `/api/health` 直到 `pid` 变化，再读 `/api/restart/status`；之后统一用 URL 参数 `cfg_after=1` 导航（回滚附加 `cfg_rollback=1&cfg_msg=`，跨端口同时切 origin），新页面在 `DOMContentLoaded` 后清理 URL 参数，等待 `#refreshBtn` 可用再点击触发 `?refresh=1` 强制回源（禁止用 `sessionStorage` 传刷新标记，旧文档 load 可能提前消费）；若回滚则自动打开设置面板并红色提示「新配置启动失败，已自动回滚上次成功配置：原因」。面板底部展示「上次成功 / 本次成功」快照时间及「上次重启已回滚」。
- 脱敏：`GET /api/config` 列表对 `secret` 项只返回 `maskValue`（前 3 + `••••••` + 后 2，长度 ≤4 显示 `••••`）；`writeOnly` 密钥（当前为 `DEPLOY_TOKEN`）例外：列表 `value/masked` 恒为 `••••••••` 且带 `writeOnly:true`，`GET /api/config?reveal=KEY` 返回 403「该密钥保存后不可查看明文，仅支持重新输入覆盖」，`revealConfig` 不返回明文，设置面板不渲染「显示」按钮、编辑时留空保持原值、输入新值覆盖。其余 `secret` 项 `GET /api/config?reveal=KEY` 单项返回明文，供设置面板「显示/隐藏」与「编辑本组」使用；进入编辑组时按需逐键拉取明文填入，取消/保存后重新脱敏。禁止在列表接口一次性返回全部明文。
- 跨部署持久化（强制）：`.env`、SQLite `kv('app-config')`、`data/config-history/` 都是 gitignored 运行时文件，重新部署会重建（seed 不含 `app-config`），禁止把密钥/配置快照提交进仓库或运行时写入 `data/seed/`。提供三层跨部署通道：① `GET /api/config/backup`（`Cache-Control: no-store`）返回所有非空 SCHEMA 项明文 `{ version:1, exportedAt, values }`；② 设置面板打开/保存/导出/导入成功后同步当前实例备份到浏览器 `localStorage.__luoyu_cfg_backup_v1`（同源本浏览器可见），每次页面加载从该备份仅自动恢复服务端 `hasValue=false` 且非 `restart` 的项（不覆盖已有值/平台环境变量，不自动修改 `PORT/HOST/HTTPS_PROXY`），清空某组并保存会同步移除备份避免被误恢复；③ 面板「导出备份 / 导入备份」下载/读取 `luoyu-config-backup-YYYYMMDD.json`（含明文，UI 提示勿分享/提交），导入按 `SCHEMA` 过滤已知非空键，跨组提交 `POST /api/config { updates }`（不带 `group`），含需重启项时复用重启验证/失败回滚流程。
- 数据库备份下载（强制）：`DB_BACKUP_TOKEN`（`SCHEMA` 新增，`secret: true`，分组「数据备份」，无需重启，兼容 `.env`/环境变量）用于 `GET /api/db/backup`。鉴权接受 `Authorization: Bearer <token>`、`X-DB-Backup-Token`、`?token=`、`?backup_token=`、`Cookie: db_backup_token=` 或路径令牌 `/api/db/backup/<token>`（线上网关会剥离头与 query，拉取脚本优先用路径令牌），先 SHA-256 再 `crypto.timingSafeEqual`；未配置令牌返回 503，缺失/错误返回 401。导出由 `lib/db-backup.js` 执行：先 `PRAGMA wal_checkpoint(TRUNCATE)`，再用 `VACUUM INTO` 生成一致性快照（不支持时回退为 checkpoint 后复制主库），并用只读连接 `PRAGMA integrity_check` 校验为 `ok`；响应 `Content-Type: application/vnd.sqlite3`、`Content-Disposition: attachment; filename="dashboard-<UTC时间戳>.db"`、`Content-Length`、`Cache-Control: no-store`，附带 `X-DB-Backup-Sha256`/`X-DB-Backup-Mode`/`X-DB-Backup-Integrity`；临时文件写入 `data/backup-db/<时间戳>/` 并在响应结束后清理。禁止把 `data/dashboard.db` 作为静态文件暴露，禁止用公开 `sharecode` 当备份鉴权。拉取脚本 `scripts/pull-live-db.js` 支持 `--base/--token/--out` 与 `LIVE_DB_TOKEN`，保存到 `data/backup-live/` 且不覆盖本地运行库。
- `.env` 与 `.env.local` 已在 `.gitignore` 忽略，仅提交 `.env.example`（纯占位符，不含任何真实凭据或密码）；`.env` 与快照 JSON 均由保存逻辑以临时文件 + rename 原子写入。
- 设置面板由 `public/nav.js` 注入全站顶栏，默认脱敏；保存成功提示后刷新页面，回滚提示与强制回源逻辑见上条。

## 前端缓存与 HTTP 条件请求（强制）

- **静态资源与主题数据桥**：`serveFile(req, res, filePath)` 必须输出 `ETag: W/"size-mtimeMs"`（hex）+ `Cache-Control: no-cache`，请求带匹配 `If-None-Match` 时返回 `304` 且空 body；`/data/public_etf.json|public_vol.json|public_m5.json` 使用 feeds 指纹 ETag（`etf-pack-feed` key/长度 hash）并同样支持 304；禁止对线上静态资源使用 `immutable` 长缓存（主题频繁迭代，需 304 立即生效）。
- **API 实时接口**：`/api/etf` 等数据 API 保持 `Cache-Control: no-store`，不得由浏览器 HTTP 缓存。
- **服务端预热**：启动时在 `warmupEtf()` 后主动调用 `getPackFeedsJson()` 预热三个 public JSON，日志输出 `[cache] 主题页 feeds 预热=...`；上游刷新后 feeds 指纹变化自动失效。
- **前端会话缓存 `public/etf-pack-cache.js`（`window.EtfPackCache`）**：用 `sessionStorage` 缓存 `__etf_pack_feeds_v1`（`{etf, vol, m5}` 原文）与 `__etf_api_v1`（`/api/etf` 响应），TTL 5 分钟（不做 localStorage 永久缓存）；`fetchFeeds`/`fetchApi` 带 in-flight 去重与 `?token=` 鉴权头；缓存读取失败静默降级回源。
- **前端埋点缓存**：`public/site-analytics.js` 用 `localStorage.__site_vid_v1` 持久访客 ID、`sessionStorage.__site_sid_v1` 会话 ID、`sessionStorage.__site_prev_path_v1` 上一页 path；埋点队列仅内存缓存（满 30 条 / 4s 批量 `sendBeacon`），不做跨刷新本地队列，事件由服务端内存缓存定时异步落库。
- **预取与 hydrate**：旧页/首页由 `nav.js` 在 `load` 后空闲（`requestIdleCallback`/`setTimeout`）动态加载 `etf-pack-cache.js` 并 `warmAll()` 预取写入 sessionStorage；主题页 5 个 HTML 显式引入脚本，`live-adapter.js` 首屏同步 hydrate feeds、缓存有效时首次 `loadLiveEtfData('live')` 跳过网络，`site-forecast.js`/`etf-peers.js`/`theme-chrome.js` ticker 共用 `fetchApi`；用户主动刷新（`force`/刷新按钮）必须回源并写回缓存。

## 缓存规则

### 必须做

1. **读路径不阻塞（全模块统一）**：有旧值就返回旧值，后台刷新。所有快照缓存（`lib/kv-cache.js` 接入的市场模块、`lib/chandong.js` 全池扫描、广度定锚）过期但存在旧值时立即返回旧值并标记 `cached:true, stale:true, refreshing:true`，后台 single-flight 刷新，用户不该为"数据刚好过期"等网络。
2. **并发合并**：同一个 key 的并发请求必须共享一个 Promise（`MemCache` / `lib/kv-cache.js` single-flight 已实现）。
3. **失败降级**：上游失败时返回库里的旧数据并标记 `stale: true`，不要抛 500。
4. **大对象缓存序列化结果**：响应体超过 10KB 时，用 `json()` 缓存字符串，避免重复 `JSON.stringify`。
5. **共享缓存与初始化单一来源**：SQLite 快照缓存统一复用 `lib/kv-cache.js`（normalize 回写保留原 `updated_at`、force 失败回退旧快照并带 `errors`），跨模块日线合并与空字段初始化统一走 `lib/local-history.js`；禁止模块内复制 `mem/memAt/inflight/readCache/writeCache`；新增或修改 Tab 缓存必须登记 `lib/cache-registry.js`。
6. **空数据初始化落库**：normalize 修补后的空数组/空字段（如 `qqq`、`qqqHist`、`stocks.*.hist`）必须同时写回 SQLite `kv` 与进程内存；`m5-state`、`vol-alerts` 等非标准缓存也必须落 SQLite `kv` 并在启动预热，禁止只留文件或无缓存读上游。

### 禁止做

1. ❌ 在请求处理函数里直接调采集函数
2. ❌ 用 `new Date(obj).getTime()` 给非字符串字段当时间戳（`asOf` 是对象，不是字符串）
3. ❌ 启动预热时用 `force: true`（日线本来 12 小时有效，强制回源会触发 429）
4. ❌ 缓存时间戳硬编码为 `0`（曾导致缓存永不命中）
5. ❌ 模块内复制 `mem/memAt/inflight/readCache/writeCache` 或单接口打空数组补丁
6. ❌ 把 M5 状态 / 波动率告警等长期缓存只留 JSON/JSONL 文件不入 SQLite `kv`，或每次请求重新解析日志文件

## 数据库

### Schema

```sql
CREATE TABLE kv (
  key TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE daily_closes (
  symbol TEXT NOT NULL,
  day TEXT NOT NULL,        -- YYYY-MM-DD
  close REAL NOT NULL,
  PRIMARY KEY (symbol, day)
);

CREATE TABLE daily_meta (
  symbol TEXT PRIMARY KEY,
  fetched_at INTEGER NOT NULL
);

CREATE TABLE analytics_pv (
  day TEXT NOT NULL, path TEXT NOT NULL, pv INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, PRIMARY KEY (day, path)
);

CREATE TABLE analytics_clicks (
  day TEXT NOT NULL, path TEXT NOT NULL, target TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '', clicks INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, PRIMARY KEY (day, path, target, label)
);

CREATE TABLE analytics_visitors (
  day TEXT NOT NULL, visitor TEXT NOT NULL, first_ts INTEGER NOT NULL,
  last_ts INTEGER NOT NULL, pv INTEGER NOT NULL DEFAULT 0,
  ip TEXT NOT NULL DEFAULT '', ua TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, visitor)
);

CREATE TABLE analytics_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, day TEXT NOT NULL,
  visitor TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '', ua TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL, referer TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '',
  session TEXT NOT NULL DEFAULT '', prev_path TEXT NOT NULL DEFAULT ''
);

CREATE TABLE analytics_exposures (
  day TEXT NOT NULL, path TEXT NOT NULL, target TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '', exposures INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, PRIMARY KEY (day, path, target, label)
);

CREATE TABLE analytics_copies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, day TEXT NOT NULL,
  visitor TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '', ua TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT ''
);
CREATE TABLE analytics_module_clicks (
  day TEXT NOT NULL, path TEXT NOT NULL, target TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '', clicks INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL, PRIMARY KEY (day, path, target, label)
);
```

### 约定

- `daily_closes` 只增不改（同一天重复写入时 update，用于修正 Yahoo 的空值）
- `kv.updated_at` 用毫秒时间戳
- 首次启动自动从 `data/vol/*.json` 迁移，迁移后原文件可删
- `data/dashboard.db` 不提交到 git（见 `.gitignore`）

### 埋点数据（`lib/analytics.js` + `lib/db.js`）

- **写入路径**：`POST /api/analytics/collect`（48KB 上限，单批最多 80 条）只写内存缓存并立即返回 `{ok:true, accepted}`，不在请求线程里写 SQLite；`setInterval` 默认 30 秒交换快照并调用 `db.analyticsFlush` 单事务批量 upsert；flush 失败把快照并回内存、记录 `lastError`；高水位 1500 事件触发 `setImmediate(flushAsync)`；进程 `exit` 同步兜底 flush。
- **事件类型**：`pv / click / exposure / copy`；时间戳限制在服务器当前时间前 15 分钟至后 1 分钟，按 `Asia/Shanghai`（`ANALYTICS_TZ` 可调）自然日归档。
- **IP 与 UV**：每条 PV（`analytics_visits`）保存客户端 IP（`x-forwarded-for` 首个地址，缺省 socket 地址）、UA、referer、title、session、上一页 path、`theme`（`THEME_IDS` 校验，`/etf/<theme>` 路径回退，旧数据空值查表用 CASE 回退）；`analytics_visitors` 按 `day+visitor` 去重，前端合法 `visitorId` 优先，缺失时用 `sha1(ip|ua)` 前缀 `ip_` 兜底；`analytics_copies` 同样保存 IP/UA 与复制内容（≤2000 字）。
- **查询与聚合**：`GET /api/analytics/summary?days=7&recent=100` 返回 `today{day,pv,uv,clicks,exposures,copies}`、`days[]` 时间序列、`pages[]`（pv/clicks/exposures）、`clicks[]`、`exposures[]`、`copies[]`（最近复制记录含内容/IP/visitor）、`recent[]`（浏览记录含 IP/UA/prev/session/theme）、`themes[]` 与 `topTheme`（按主题维度累计访问次数排序，排除 `default` 默认主题）、`modules[]` 与 `topModule`（按模块点击率 CTR 排序）、`pageFlow{transitions[], paths[], sessions}`（按 session 时间序推导页面流转路径与相邻跳转）及 `buffer`（内存缓存/flush 状态）；查询结果始终叠加未落库内存缓存，flush 前后不重复计数。
- **模块点击率**：模块全名（`target`）为点分命名 `主题.一级.二级.三级[.四级…]`（层级可无限扩展，`SITE_CONFIG.ANALYTICS_MODULES` 为唯一映射，详见 components 规范）；曝光以模块全名写入 `analytics_exposures`，模块内点击额外写入 `analytics_module_clicks`；CTR = 模块内点击次数 / 模块曝光次数（仅计入 clicks>0 且 exposures>0，按 `path+target` 聚合，`label` 取最新），`rankModules` 按 rate 降序、clicks 降序、exposures 降序、label 升序。
- **页脚访问统计**：`GET /api/analytics/count` 返回 `{ok, pv, uv, online, onlineWindowMs, themes, topTheme, modules, topModule}`：`pv` 为全部保留期累计 PV（`analytics_pv` 求和），`uv` 为累计去重访客（`analytics_visitors` 跨日去重），`online` 为近 5 分钟内（`ANALYTICS_ONLINE_WINDOW_MS`，默认 300000ms）有访问的去重访客（`analytics_visits.ts >= now-window`），`themes/topTheme` 为排除 `default` 后的主题访问次数排行，`modules/topModule` 为叠加内存待落库曝光与模块点击后的 CTR 排行（`topModule` 含 `{path,target,label,clicks,exposures,rate,ratePct}`），并叠加内存中未落库的 PV/访客/访问记录；页脚组件 `SiteFooter` 展示 `访问次数：{pv} · 访问人数：{uv} · 当前在线：{online}`（当前在线高亮）、`最受欢迎的模块：{label} · {target}（点击率 {ratePct}%）` 与最下方 `最受欢迎的主题：{name}`（不显示次数）。
- **清理**：启动时 `analyticsPrune(180)` 删除 180 天前的 7 张埋点表记录（含 `analytics_module_clicks`）；无 SQLite 时降级写 `kv(analytics-store)`。
- **运维统计**：`GET /api/cache/stats` 的 `analytics` 字段返回 pending/flushCount/lastFlushAt/lastFlushMs/lastError/lastFlushed。

### 排查命令

```bash
# 查看缓存状态
curl http://127.0.0.1:8787/api/cache/stats

# 直接查库
node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('data/dashboard.db',{readOnly:true});
console.log(db.prepare('select symbol, count(*) from daily_closes group by symbol').all());
"
```

## 限流

| 项 | 值 |
|---|---|
| 单 IP 每分钟 | 300 次 |
| 并发上限 | 100 |
| 白名单 | `/api/health`、`/api/cache/stats` |

正常页面加载约 4 次请求，30 分钟内不刷新，300/分钟阈值有 75 倍余量。

## 发布注意

- 仓库自带 `data/seed/` 种子基线（约 936KB），首次部署自动恢复，**不需要联网即可渲染真实数据**
- 若种子也被删除（`rm -rf data/seed`）且运行时文件不存在，首次启动才需要联网采集约 20 秒，前端有骨架屏覆盖

## 种子数据（强制）

`data/seed/` 是仓库的一部分，**只读基线，禁止在运行时写入**。

### 恢复规则

| 规则 | 说明 |
|---|---|
| 缺失才复制 | 目标文件存在则跳过，绝不覆盖 |
| 执行时机 | `ensureDirs()` 内同步执行，必须早于 `db.init()` |
| 失败隔离 | 单个文件复制失败不影响其他文件 |
| 无种子不报错 | `data/seed/` 不存在时静默跳过（`skipped: true`） |

### 允许写入种子目录的情况

只有人工更新基线时，且必须按以下顺序：

```bash
# 1. 停服务
# 2. 强制 checkpoint（否则复制出空库）
node -e "const{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('data/dashboard.db');d.exec('PRAGMA wal_checkpoint(TRUNCATE)');d.close()"
# 3. 校验
node -e "const{DatabaseSync}=require('node:sqlite');console.log(new DatabaseSync('data/dashboard.db',{readOnly:true}).prepare('PRAGMA integrity_check').get())"
# 4. 复制
cp data/dashboard.db data/seed/base.db
```

### 禁止

1. ❌ 复制 `.db` / `.db-wal` / `.db-shm` 三件套 —— WAL 页引用依赖路径与 inode，换机器会失效
2. ❌ 在 `db.js` 或业务代码里读写 `data/seed/`
3. ❌ 为「让数据看起来新一点」而手动改种子里的数值
4. ❌ 把种子加回 `.gitignore`

### gitignore 例外写法（顺序敏感）

```gitignore
data/*.db              # 先忽略运行时库
!data/seed/            # 再放行父目录（不放行父目录，子规则无效）
!data/seed/**
!data/seed/vol/
!data/seed/vol/**
```

验证：

```bash
git check-ignore -v data/seed/base.db    # 应无输出（未被忽略）
git check-ignore -v data/dashboard.db    # 应匹配 data/*.db
```

## 踩坑

1. `node:sqlite` 会打印 `ExperimentalWarning`，属正常，不影响功能
2. Windows Git Bash 下 `pkill -f "node server.js"` 无效，需 `taskkill //F //PID <pid>`
3. 旧代码 `fngCache.at = 0` 的 bug 说明：**缓存恢复时务必用真实时间戳**
