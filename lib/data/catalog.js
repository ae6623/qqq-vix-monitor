'use strict';

/**
 * 全站声明式数据资产目录（Single Source of Truth Data Catalog）
 *
 * 将全站 L0 外部源 → L1 物理原始底仓 → L2 标准清洗资产 → L3 策略与模型派生 → L4 决策事实与触达
 * 统一固化为强约束资产清单（id / layer / domain / owner / storage / ttlMs / upstream[] / consumers[] / schema / fallbackPolicy）。
 * 启动及静态门禁强制校验无环 DAG（Kahn 拓扑排序）。
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const LAYER_ORDER = ['L0', 'L1', 'L2', 'L3', 'L4'];

const LAYER_META = {
  L0: { id: 'L0', name: '外部数据源', en: 'External Sources', desc: '10 大上游行情/宏观/期货/情绪官方与公开源连接器' },
  L1: { id: 'L1', name: '物理原始底仓', en: 'Physical Raw Core', desc: 'SQLite market_bars / macro_series 与原始采集落库' },
  L2: { id: 'L2', name: '标准清洗资产', en: 'Canonical Assets', desc: '经 Schema 校验、统一口径与缺数标记的标准数据资产' },
  L3: { id: 'L3', name: '策略与模型派生', en: 'Derived Models', desc: '26+ 套确定性量化/宏观/风控策略与预判引擎产出' },
  L4: { id: 'L4', name: '决策事实与触达', en: 'Data Products', desc: 'WorldState、0-Token 哨兵、AI 大脑、企微与全站消费' },
};

const DOMAIN_META = {
  source: { id: 'source', name: '上游连接器' },
  market: { id: 'market', name: '核心行情底仓' },
  etf: { id: 'etf', name: '纳指 ETF' },
  m5: { id: 'm5', name: '策略与风控' },
  vol: { id: 'vol', name: '波动率与情绪' },
  leading: { id: 'leading', name: '纳指先行' },
  flows: { id: 'flows', name: '资金流与仓位' },
  liquidity: { id: 'liquidity', name: '流动性与利率' },
  commodities: { id: 'commodities', name: '宏观大宗' },
  lihuo: { id: 'lihuo', name: '九紫离火' },
  ai: { id: 'ai', name: 'AI大脑' },
};

function pickAsOf(d) {
  if (!d || typeof d !== 'object') return '';
  if (typeof d.asOf === 'string') return d.asOf.slice(0, 16);
  if (d.asOf && typeof d.asOf === 'object') {
    return String(d.asOf.qqq || d.asOf.us || d.asOf.snapshot || d.asOf.cn || '').slice(0, 16);
  }
  if (typeof d.tradeDate === 'string') return d.tradeDate.slice(0, 16);
  if (typeof d.timestamp === 'string') return d.timestamp.slice(0, 16);
  if (typeof d.fetchedAt === 'string') return d.fetchedAt.slice(0, 16);
  if (typeof d.generatedAt === 'string') return d.generatedAt.slice(0, 16);
  return '';
}

const ASSETS = [
  /* ==================== L0：10 大外部数据源连接器 ==================== */
  {
    id: 'src.tencent', name: '腾讯证券行情', layer: 'L0', domain: 'source',
    owner: 'lib/tencent-kline.js', storage: { type: 'external', ref: 'web.ifzq.gtimg.cn' },
    ttlMs: null, cnDirect: true, upstream: [], consumers: ['raw.bars.qqq_1d', 'raw.bars.etf_peers_1d', 'derived.qqq_top3'],
    fallbackPolicy: 'yahoo_sina_fallback',
    schema: { version: 1, fields: ['date', 'open', 'high', 'low', 'close', 'volume'] },
    description: '中国境内直连美股/A股前复权日K与实时盘口主源（串行 300ms 防限流）',
  },
  {
    id: 'src.eastmoney', name: '东方财富 / 天天基金', layer: 'L0', domain: 'source',
    owner: 'lib/etf.js', storage: { type: 'external', ref: 'push2.eastmoney.com' },
    ttlMs: null, cnDirect: true, upstream: [], consumers: ['std.etf.nasdaq_core', 'std.etf.peers_market', 'raw.bars.qqq_1d'],
    fallbackPolicy: 'tencent_sina_fallback',
    schema: { version: 1, fields: ['code', 'price', 'iopv', 'nav', 'volume', 'amount'] },
    description: '中国境内直连纳指 ETF 实时行情、IOPV 估值、天天基金官方净值与申赎状态',
  },
  {
    id: 'src.sina', name: '新浪财经美股/期货', layer: 'L0', domain: 'source',
    owner: 'lib/etf.js', storage: { type: 'external', ref: 'hq.sinajs.cn' },
    ttlMs: null, cnDirect: true, upstream: [], consumers: ['std.etf.nasdaq_core', 'derived.etf_midterm', 'derived.lihuo'],
    fallbackPolicy: 'eastmoney_tencent_fallback',
    schema: { version: 1, fields: ['extPrice', 'nqFutures', 'dailyK'] },
    description: '中国境内直连 QQQ 夜盘/盘前盘后、NQ00Y 期货与美股日K主/备源',
  },
  {
    id: 'src.yahoo', name: 'Yahoo Finance', layer: 'L0', domain: 'source',
    owner: 'lib/vol-data.js', storage: { type: 'external', ref: 'query1.finance.yahoo.com' },
    ttlMs: null, cnDirect: false, upstream: [], consumers: ['raw.bars.qqq_1d', 'raw.bars.vix_1d', 'std.vol.snapshot', 'std.leading.structure', 'std.commodities.pricing'],
    fallbackPolicy: 'tencent_sqlite_stale',
    schema: { version: 1, fields: ['ohlcv', 'adjClose', 'intraday'] },
    description: 'VIX/VVIX/VXN 波动率、全球跨资产日线与美股 30 分钟 K 线',
  },
  {
    id: 'src.fred', name: 'FRED 美联储经济数据库', layer: 'L0', domain: 'source',
    owner: 'lib/liquidity.js', storage: { type: 'external', ref: 'fred.stlouisfed.org' },
    ttlMs: null, cnDirect: false, upstream: [], consumers: ['raw.macro.fred_core', 'std.macro.liquidity', 'std.macro.fed'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, fields: ['obs_date', 'value'] },
    description: 'DFF、DGS10、DFII10、HY/IG/BAA 信用利差、WALCL、TGA、RRP、SOFR、失业率与 CPI/PCE',
  },
  {
    id: 'src.cftc', name: 'CFTC 官方持仓报告', layer: 'L0', domain: 'source',
    owner: 'lib/cftc.js', storage: { type: 'external', ref: 'cftc.gov/files/dea/history' },
    ttlMs: null, cnDirect: false, upstream: [], consumers: ['raw.cftc.yearly_zip', 'std.flows.institutional', 'std.flows.cftc_spec'],
    fallbackPolicy: 'socrata_api_fallback',
    schema: { version: 1, fields: ['asOf', 'long', 'short', 'openInterest'] },
    description: '官方年度 TFF 金融期货与 Disaggregated 大宗商品持仓 ZIP（Socrata 兜底）',
  },
  {
    id: 'src.treasury', name: '美国财政部 & 日本财务省', layer: 'L0', domain: 'source',
    owner: 'lib/buybacks.js', storage: { type: 'external', ref: 'api.fiscaldata.treasury.gov' },
    ttlMs: null, cnDirect: false, upstream: [], consumers: ['std.macro.buybacks', 'std.macro.liquidity'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, fields: ['operationDate', 'parAccepted', 'jgb2y', 'jgb10y'] },
    description: '美债 Buybacks 操作明细、拍卖与日本国债收益率曲线',
  },
  {
    id: 'src.cnn', name: 'CNN Fear & Greed', layer: 'L0', domain: 'source',
    owner: 'lib/fear-greed.js', storage: { type: 'external', ref: 'production.dataviz.cnn.io' },
    ttlMs: null, cnDirect: false, upstream: [], consumers: ['std.sentiment.cnn_fng'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, fields: ['score', 'rating', 'put_call_options', 'safe_haven_demand'] },
    description: '市场恐慌贪婪总指数与官方 CBOE Put/Call 期权情绪子项',
  },
  {
    id: 'src.eastmoney_guba', name: '东方财富股吧(境内直连)', layer: 'L0', domain: 'source',
    owner: 'lib/retail-sentiment.js', storage: { type: 'external', ref: 'guba.eastmoney.com' },
    ttlMs: null, cnDirect: true, upstream: [], consumers: ['std.sentiment.retail_guba'],
    fallbackPolicy: 'apewisdom_then_missing',
    schema: { version: 1, fields: ['post_id', 'post_title', 'post_publish_time', 'post_click_count'] },
    description: '中国境内免代理直连 usQQQ/usTQQQ 股吧实时散户发帖流（失败降级 ApeWisdom，再失败标缺数）',
  },
  {
    id: 'src.rss', name: '多源金融/AI 新闻 RSS', layer: 'L0', domain: 'source',
    owner: 'lib/institutional.js', storage: { type: 'external', ref: '15 RSS/Atom Feeds' },
    ttlMs: null, cnDirect: false, upstream: [], consumers: ['std.flows.institutional'],
    fallbackPolicy: 'keep_english_summary',
    schema: { version: 1, fields: ['title', 'link', 'publishedAt', 'summary'] },
    description: '15 源海外金融与 AI 快讯聚合与自愈中文译文',
  },

  /* ==================== L1：物理原始底仓（SQLite 物理表 / 原始分片） ==================== */
  {
    id: 'raw.bars.qqq_1d', name: 'QQQ 标准复权日线底仓', layer: 'L1', domain: 'market',
    owner: 'lib/data/market-hub.js', storage: { type: 'table', table: 'market_bars', symbol: 'QQQ', freq: '1d', kvFallback: 'strategy-lab-bars-v1' },
    ttlMs: 12 * HOUR, upstream: ['src.tencent', 'src.yahoo', 'src.eastmoney'],
    consumers: ['derived.m5_state', 'derived.qqq_top3', 'derived.strategy_lab', 'derived.retreat_radar', 'derived.chandong_qqq', 'derived.etf_midterm'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['date', 'close'], fields: ['date', 'open', 'high', 'low', 'close', 'adjClose', 'volume'] },
    description: '全站唯一 QQQ 标准复权 OHLCV 日线物理底仓（兼容 daily_closes）',
  },
  {
    id: 'raw.bars.vix_1d', name: 'VIX 波动率日线底仓', layer: 'L1', domain: 'market',
    owner: 'lib/data/market-hub.js', storage: { type: 'table', table: 'market_bars', symbol: '^VIX', freq: '1d' },
    ttlMs: 12 * HOUR, upstream: ['src.yahoo'],
    consumers: ['std.vol.snapshot', 'derived.rally_driver', 'derived.retreat_radar'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['date', 'close'], fields: ['date', 'close'] },
    description: 'CBOE VIX 历史日线物理序列',
  },
  {
    id: 'raw.bars.etf_peers_1d', name: '全市场纳指 ETF 640日K底仓', layer: 'L1', domain: 'etf',
    owner: 'lib/etf-peers.js', storage: { type: 'kv', key: 'etf-nasdaq-period-v3' },
    ttlMs: 12 * HOUR, upstream: ['src.tencent'],
    consumers: ['std.etf.peers_market'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 3, required: ['byCode'], fields: ['byCode', 'periodKey', 'histAt'] },
    description: 'A 股全市场 13 只纳指 ETF 640 根前复权 OHLCV 与周/月/年基准',
  },
  {
    id: 'raw.macro.fred_core', name: 'FRED 核心宏观序列底仓', layer: 'L1', domain: 'liquidity',
    owner: 'lib/data/market-hub.js', storage: { type: 'table', table: 'macro_series', prefix: 'FRED:' },
    ttlMs: 6 * HOUR, upstream: ['src.fred'],
    consumers: ['std.macro.liquidity', 'std.macro.fed', 'derived.m5_state'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['obs_date', 'value'], fields: ['series_id', 'obs_date', 'value', 'unit'] },
    description: 'DFF、DGS10、DFII10、BAA10Y、HY OAS、WALCL、TGA、RRP、SOFR 物理时间序列',
  },
  {
    id: 'raw.cftc.yearly_zip', name: 'CFTC 近5年年度分片底仓', layer: 'L1', domain: 'flows',
    owner: 'lib/cftc-speculative.js', storage: { type: 'kv_prefix', prefix: 'cftc-' },
    ttlMs: 30 * DAY, upstream: ['src.cftc'],
    consumers: ['std.flows.cftc_spec', 'std.flows.institutional'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['rows'], fields: ['year', 'reportType', 'rows'] },
    description: 'TFF 金融组 + Disaggregated 大宗商品组近 5 年封账年度分片',
  },

  /* ==================== L2：标准清洗资产层（Canonical Assets） ==================== */
  {
    id: 'std.vol.snapshot', name: '实时波动率快照', layer: 'L2', domain: 'vol',
    owner: 'lib/vol-core.js', storage: { type: 'kv', key: 'vol-snapshot' },
    ttlMs: 30 * MIN, upstream: ['src.yahoo', 'raw.bars.vix_1d'],
    consumers: ['derived.m5_state', 'derived.retreat_radar', 'product.world_state', '/vol'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['spot', 'term'],
      summarize: (d) => ({ vix: d?.spot?.['^VIX']?.price ?? null, ratio3m: d?.term?.ratio3m ?? null, state: d?.term?.state ?? null }),
    },
    description: 'VIX / VVIX / VXN 现价、3M/6M 期限结构与日内波动率',
  },
  {
    id: 'std.sentiment.cnn_fng', name: 'CNN 恐慌贪婪与期权 Put/Call', layer: 'L2', domain: 'vol',
    owner: 'lib/fear-greed.js', storage: { type: 'kv', key: 'fear-greed' },
    ttlMs: 10 * MIN, upstream: ['src.cnn'],
    consumers: ['derived.retreat_radar', 'product.world_state', '/vol', '/m5'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 2, required: ['score', 'rating'],
      summarize: (d) => ({ score: d?.score != null ? Math.round(d.score) : null, rating: d?.rating ?? null, putCall: d?.putCall?.score ?? null }),
    },
    description: 'CNN 恐慌贪婪总指数 + 同响应提取的 CBOE Put/Call 期权情绪子项',
  },
  {
    id: 'std.sentiment.retail_guba', name: '境内散户社群情绪反指', layer: 'L2', domain: 'vol',
    owner: 'lib/retail-sentiment.js', storage: { type: 'kv', key: 'retail-sentiment-v1' },
    ttlMs: 30 * MIN, upstream: ['src.eastmoney_guba'],
    consumers: ['derived.retreat_radar', '/m5'],
    fallbackPolicy: 'mark_missing',
    schema: {
      version: 1, required: ['available', 'source'],
      summarize: (d) => ({ available: !!d?.available, source: d?.source ?? null, sampleSize: d?.sampleSize ?? null, euphoriaPct: d?.euphoriaPct ?? null }),
    },
    description: '东财股吧 usQQQ/usTQQQ 境内直连近 14 日散户发帖狂热/恐慌词频比',
  },
  {
    id: 'std.macro.liquidity', name: '全球美元流动性与曲线', layer: 'L2', domain: 'liquidity',
    owner: 'lib/liquidity.js', storage: { type: 'kv', key: 'liquidity' },
    ttlMs: 30 * MIN, upstream: ['src.fred', 'src.treasury', 'src.yahoo', 'raw.macro.fred_core'],
    consumers: ['derived.retreat_radar', 'std.macro.buybacks', 'product.world_state', '/liquidity'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['rows', 'curve', 'credit'],
      summarize: (d) => ({
        netLiq: (d?.rows || []).find((r) => r.key === 'net')?.latest ?? null,
        y10: (d?.curve || []).find((r) => r.key === 'y_10y')?.latest ?? null,
        hyOas: (d?.credit || []).find((r) => r.key === 'hy_oas')?.latest ?? null,
      }),
    },
    description: 'Fed 净流动性、SOFR/TGA/RRP、美债收益率曲线、信用利差与美日套利',
  },
  {
    id: 'std.macro.fed', name: '美联储政策路径与双重使命', layer: 'L2', domain: 'liquidity',
    owner: 'lib/fed.js', storage: { type: 'kv', key: 'fed' },
    ttlMs: 30 * MIN, upstream: ['src.fred', 'src.yahoo', 'raw.macro.fred_core'],
    consumers: ['product.world_state', '/liquidity'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['verdict'],
      summarize: (d) => ({ stance: d?.verdict?.label ?? d?.verdict?.stance ?? null, dff: d?.policy?.dff ?? null }),
    },
    description: '联邦基金期货隐含路径、CPI/PCE 通胀与萨姆规则就业监测',
  },
  {
    id: 'std.macro.buybacks', name: '美债回购与基差套利', layer: 'L2', domain: 'liquidity',
    owner: 'lib/buybacks.js', storage: { type: 'kv', key: 'buybacks' },
    ttlMs: 30 * MIN, upstream: ['src.treasury', 'std.macro.liquidity', 'std.flows.institutional'],
    consumers: ['product.world_state', '/liquidity'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['verdict'],
      summarize: (d) => ({ verdict: d?.verdict?.label ?? null, basis: d?.basisTrade?.conclusion ?? null }),
    },
    description: '财政部 Buybacks 操作、期限桶分布与 10Y 基差套利拥挤度',
  },
  {
    id: 'std.etf.nasdaq_core', name: '核心三纳指 ETF 实盘与溢价', layer: 'L2', domain: 'etf',
    owner: 'lib/etf.js', storage: { type: 'kv', key: 'etf' },
    ttlMs: 15 * MIN, upstream: ['src.eastmoney', 'src.sina', 'raw.bars.qqq_1d'],
    consumers: ['derived.etf_forecast_v1', 'derived.etf_forecast_v2', 'derived.retreat_radar', 'product.world_state', '/etf'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 4, required: ['etfs'],
      summarize: (d) => {
        const out = {};
        for (const e of (d?.etfs || [])) out[`p_${e.code}`] = e.premiumPct ?? e.navPremiumPct ?? null;
        return out;
      },
    },
    description: '513100/513300/159509 实时行情、IOPV 溢价、申赎限额与 5 日杀溢价评估',
  },
  {
    id: 'std.etf.peers_market', name: '全市场纳指 ETF 对比与追赶', layer: 'L2', domain: 'etf',
    owner: 'lib/etf-peers.js', storage: { type: 'kv', key: 'etf-nasdaq-universe-v2' },
    ttlMs: 12 * HOUR, upstream: ['src.eastmoney', 'raw.bars.etf_peers_1d'],
    consumers: ['std.etf.nasdaq_core', 'derived.etf_forecast_v2', '/etf'],
    fallbackPolicy: 'seed_baseline',
    schema: { version: 2, required: ['items'], fields: ['items', 'projection'] },
    description: 'A 股全市场 13 ETF + 161130 LOF 名单、实时行情与 OU 追赶预测',
  },
  {
    id: 'std.leading.structure', name: '纳指先行指标与 Mag7 结构', layer: 'L2', domain: 'leading',
    owner: 'lib/leading.js', storage: { type: 'kv', key: 'leading' },
    ttlMs: 30 * MIN, upstream: ['src.yahoo', 'raw.macro.fred_core'],
    consumers: ['derived.retreat_radar', 'product.world_state', '/leading'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['semi', 'mag7', 'indicators'],
      summarize: (d) => ({
        soxxDist60: (d?.semi?.cards || []).find((c) => c.key === 'SOXX')?.distMa60Pct ?? null,
        qqqe20d: (d?.indicators || []).find((i) => i.key === 'QQQE_QQQ')?.chg20dPct ?? null,
      }),
    },
    description: 'SOXX/SOXL 半导体先行、Mag7+MU 均线站位与 QQQE-QQQ 内部广度',
  },
  {
    id: 'std.flows.institutional', name: 'CFTC 机构持仓、风格因子与快讯', layer: 'L2', domain: 'flows',
    owner: 'lib/institutional.js', storage: { type: 'kv', key: 'institutional' },
    ttlMs: 30 * MIN, upstream: ['src.cftc', 'src.yahoo', 'src.rss', 'raw.cftc.yearly_zip'],
    consumers: ['derived.retreat_radar', 'std.macro.buybacks', '/flows', '/leading', '/vol'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 2, required: ['cot', 'factors'],
      summarize: (d) => ({ nqAmNet: (d?.cot || [])[0]?.amNet ?? null, newsCount: (d?.news || []).length }),
    },
    description: 'CFTC 资管/杠杆基金持仓、Smart Money 风格因子与 36 条金融/AI 译文快讯',
  },
  {
    id: 'std.flows.cftc_spec', name: 'CFTC 全球 8 资产投机持仓', layer: 'L2', domain: 'flows',
    owner: 'lib/cftc-speculative.js', storage: { type: 'kv', key: 'cftc-speculative-v1' },
    ttlMs: 6 * HOUR, upstream: ['raw.cftc.yearly_zip'],
    consumers: ['/flows'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['groups', 'items'],
      summarize: (d) => ({ asOf: d?.asOf ?? null, count: (d?.items || []).length }),
    },
    description: '金融 TFF 4 标的 + 大宗 Disaggregated 4 标的 5 年分位与 52 周趋势',
  },
  {
    id: 'std.commodities.pricing', name: '大宗商品宏观定价与价差', layer: 'L2', domain: 'commodities',
    owner: 'lib/commodities.js', storage: { type: 'kv', key: 'commodities' },
    ttlMs: 30 * MIN, upstream: ['src.yahoo', 'raw.macro.fred_core'],
    consumers: ['product.world_state', '/commodities'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['verdict'],
      summarize: (d) => ({ verdict: d?.verdict?.label ?? null }),
    },
    description: '原油、金银铜、3-2-1 裂解价差、铜金比与 QQQ 相关性',
  },
  {
    id: 'std.chandong.breadth', name: '量化大盘广度定锚 (SPX/NDX 2.0)', layer: 'L2', domain: 'm5',
    owner: 'lib/chandong-breadth.js', storage: { type: 'kv', key: 'chandong-breadth-v1' },
    ttlMs: 30 * MIN, upstream: ['src.tencent', 'src.yahoo'],
    consumers: ['derived.chandong_qqq', 'product.world_state', '/m5'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['available'],
      summarize: (d) => ({ ndx2: d?.ndx?.force2 ?? null, spx2: d?.spx?.force2 ?? null }),
    },
    description: 'SPX/NDX 买卖力道 2.0 与全市场 McClellan 1.0 广度代理口径',
  },

  /* ==================== L3：策略与模型派生层（Derived Models） ==================== */
  {
    id: 'derived.m5_state', name: 'M5+ 五档仓位与宏观/技术灯', layer: 'L3', domain: 'm5',
    owner: 'lib/m5-state.js', storage: { type: 'kv', key: 'm5-state' },
    ttlMs: 2 * MIN, upstream: ['raw.bars.qqq_1d', 'raw.macro.fred_core', 'std.vol.snapshot'],
    consumers: ['derived.retreat_radar', 'product.world_state', '/m5', 'pin-banner'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['signal', 'market', 'macro'],
      summarize: (d) => ({ tier: d?.signal?.tier ?? null, tierName: d?.signal?.tierName ?? null, qqq: d?.market?.qqq?.close ?? null }),
    },
    description: '2 技术灯 + 3 宏观灯 + 左侧试仓五档仓位核心决策状态',
  },
  {
    id: 'derived.retreat_radar', name: '本次反弹撤退雷达 (5维100分)', layer: 'L3', domain: 'm5',
    owner: 'lib/strategies/retreat-radar.js', storage: { type: 'computed', ref: 'api:/api/retreat-radar' },
    ttlMs: 15 * MIN,
    upstream: [
      'derived.m5_state', 'std.macro.liquidity', 'std.leading.structure', 'std.etf.nasdaq_core',
      'std.vol.snapshot', 'std.sentiment.cnn_fng', 'std.sentiment.retail_guba', 'std.flows.institutional', 'raw.bars.qqq_1d',
    ],
    consumers: ['product.world_state', '/m5#m5RetreatRadar'],
    fallbackPolicy: 'mark_missing',
    schema: {
      version: 2, required: ['totalScore', 'tier', 'dimensions', 'hardRedlines'],
      summarize: (d) => ({ totalScore: d?.totalScore ?? null, tier: d?.tier?.id ?? null, triggered: d?.triggeredCount ?? null, missing: d?.missingCount ?? null }),
    },
    description: '5 维 16 项加权撤退警报、四档杠杆阶梯、三条清融硬红线与 10 年反弹实测',
  },
  {
    id: 'derived.qqq_top3', name: 'QQQ 三大稳健策略 (v8 四档波段)', layer: 'L3', domain: 'etf',
    owner: 'lib/qqq-top3-strategy.js', storage: { type: 'kv', key: 'qqq-top3-strategy-v8' },
    ttlMs: 60 * MIN, upstream: ['src.tencent', 'raw.bars.qqq_1d'],
    consumers: ['product.world_state', '/etf'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 8, required: ['strategies'],
      summarize: (d) => ({ asOf: d?.asOf ?? null, regime: d?.regime?.label ?? null }),
    },
    description: '超级趋势 / 50-20 均线 / 海龟突破四档阶梯波段高抛低吸引擎',
  },
  {
    id: 'derived.etf_forecast_v1', name: '纳指 ETF 预判 V1 (冻结经典版)', layer: 'L3', domain: 'etf',
    owner: 'lib/etf.js', storage: { type: 'kv', key: 'etf-live-hourly-v1' },
    ttlMs: 15 * MIN, upstream: ['std.etf.nasdaq_core'],
    consumers: ['/etf', 'product.world_state'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['items'], fields: ['tradeDate', 'items'] },
    description: '冻结只读接入血缘：纳指 ETF V1 经典开/收/实时预判算法（严禁改动核心算法）',
  },
  {
    id: 'derived.etf_forecast_v2', name: '纳指 ETF 预判 V2 (多因子双擎)', layer: 'L3', domain: 'etf',
    owner: 'lib/etf-v2-engine.js', storage: { type: 'kv', key: 'etf-live-hourly-v2' },
    ttlMs: 15 * MIN, upstream: ['std.etf.nasdaq_core', 'std.etf.peers_market'],
    consumers: ['/etf', 'product.world_state'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 4, required: ['items'], fields: ['engineVersion', 'items', 'sources'] },
    description: 'QQQ 夜盘 + NQ00Y + 161130 均价 + 溢价走廊回归配置化多因子预判引擎',
  },
  {
    id: 'derived.etf_midterm', name: '中期选举标普/QQQ 归一化对比', layer: 'L3', domain: 'etf',
    owner: 'lib/etf-midterm.js', storage: { type: 'kv', key: 'etf-midterm-v1' },
    ttlMs: 12 * HOUR, upstream: ['src.sina', 'raw.bars.qqq_1d'],
    consumers: ['/etf'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['asOf'], summarize: (d) => ({ asOf: d?.asOf ?? null }) },
    description: '2018 vs 2026 中期选举选后走势归一化对比',
  },
  {
    id: 'derived.chandong_qqq', name: '量化美股买卖点分析 (三周期共振)', layer: 'L3', domain: 'm5',
    owner: 'lib/chandong.js', storage: { type: 'kv_prefix', prefix: 'chandong-sym-' },
    ttlMs: 15 * MIN, upstream: ['raw.bars.qqq_1d', 'std.chandong.breadth'],
    consumers: ['product.world_state', '/m5'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 3, required: ['symbol', 'score'],
      summarize: (d) => ({ symbol: d?.symbol ?? null, score: d?.score ?? null, stance: d?.stance ?? null }),
    },
    description: '周/日/30F 三周期共振、主力红线、三阶六级买卖点与全池扫描',
  },
  {
    id: 'derived.strategy_lab', name: '16年多策略回测与实盘加减仓 (24套)', layer: 'L3', domain: 'm5',
    owner: 'lib/strategy-lab.js', storage: { type: 'kv', key: 'strategy-lab-v3' },
    ttlMs: 30 * MIN, upstream: ['raw.bars.qqq_1d'],
    consumers: ['/m5'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 3, required: ['strategies'],
      summarize: (d) => ({ asOf: d?.asOf ?? null, count: (d?.strategies || []).length }),
    },
    description: '2011–2026 QQQ/SPY 24 套策略无前视回测与精准触发价反解',
  },
  {
    id: 'derived.rally_driver', name: '上涨驱动力拆解 (新增买盘 vs 空头回补)', layer: 'L3', domain: 'm5',
    owner: 'lib/rally-driver.js', storage: { type: 'kv', key: 'rally-driver-v1' },
    ttlMs: 30 * MIN, upstream: ['raw.bars.vix_1d', 'src.yahoo'],
    consumers: ['product.world_state', '/m5'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['windows'],
      summarize: (d) => ({ asOf: d?.asOf ?? null, newBuy10d: d?.windows?.['10']?.newBuyPct ?? null }),
    },
    description: 'RSP/SPY 广度、HYG 信用、ARKK/XLP、SPY 量能留存与 VIX 坍塌 5 维诊断',
  },
  {
    id: 'derived.cta', name: 'CTA 跨资产趋势与系统性仓位', layer: 'L3', domain: 'flows',
    owner: 'lib/cta.js', storage: { type: 'kv', key: 'cta' },
    ttlMs: 30 * MIN, upstream: ['src.yahoo', 'raw.macro.fred_core'],
    consumers: ['product.world_state', '/flows'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['verdict'],
      summarize: (d) => ({ verdict: d?.verdict?.label ?? null }),
    },
    description: '跨资产期货趋势分、波动率权重与系统性仓位流向',
  },
  {
    id: 'derived.lihuo', name: '九紫离火与水火既济择日', layer: 'L3', domain: 'lihuo',
    owner: 'lib/lihuo.js', storage: { type: 'kv', key: 'lihuo' },
    ttlMs: 30 * MIN, upstream: ['src.sina', 'src.eastmoney', 'raw.bars.qqq_1d'],
    consumers: ['/lihuo'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['verdict'],
      summarize: (d) => ({ score: d?.fireIndex?.score ?? null, hex: d?.verdict?.hexagram ?? null }),
    },
    description: '下元九运离火资产强弱指数、农历干支五行生克与水火既济择日',
  },

  /* ==================== L4：决策事实与触达层（Data Products） ==================== */
  {
    id: 'product.world_state', name: '全站统一事实快照 WorldState (~2KB)', layer: 'L4', domain: 'ai',
    owner: 'lib/data/fact-snapshot.js', storage: { type: 'table', table: 'market_facts' },
    ttlMs: 10 * MIN,
    upstream: [
      'derived.m5_state', 'derived.retreat_radar', 'derived.qqq_top3', 'derived.etf_forecast_v1', 'derived.etf_forecast_v2',
      'derived.chandong_qqq', 'derived.rally_driver', 'derived.cta',
      'std.vol.snapshot', 'std.sentiment.cnn_fng', 'std.macro.liquidity', 'std.macro.fed', 'std.macro.buybacks', 'std.leading.structure', 'std.commodities.pricing',
    ],
    consumers: ['product.ai_sentinel', 'product.ai_daily_plan', 'product.ai_digest', '/factory'],
    fallbackPolicy: 'sqlite_stale',
    schema: {
      version: 1, required: ['consensus', 'coreSignals'],
      summarize: (d) => ({
        bull: d?.consensus?.bullish ?? null,
        bear: d?.consensus?.bearish ?? null,
        conflict: d?.consensus?.conflictScore ?? null,
      }),
    },
    description: '将全站数 MB 缓存无损压缩为 ~2KB 结构化信号事实并按时间序列入库 market_facts',
  },
  {
    id: 'product.ai_sentinel', name: '0-Token 哨兵 Diff 与工程自愈', layer: 'L4', domain: 'ai',
    owner: 'lib/ai/autopilot.js', storage: { type: 'table', table: 'agent_events' },
    ttlMs: 10 * MIN, upstream: ['product.world_state', 'product.ai_daily_plan'],
    consumers: ['product.wecom_notify', '/factory'],
    fallbackPolicy: 'rule_engine',
    schema: { version: 1, required: ['events'], fields: ['events', 'healed'] },
    description: '每 10 分钟纯 JS 零 Token 扫描换档、冲突、溢价红线与工程陈旧自愈',
  },
  {
    id: 'product.ai_daily_plan', name: '每日交易定策 Plan', layer: 'L4', domain: 'ai',
    owner: 'lib/ai/autopilot.js', storage: { type: 'kv', key: 'ai-daily-plan-v1' },
    ttlMs: 12 * HOUR, upstream: ['product.world_state'],
    consumers: ['product.ai_sentinel', 'product.wecom_notify', 'SiteAiDrawer'],
    fallbackPolicy: 'rule_engine',
    schema: { version: 1, required: ['headline'], fields: ['headline', 'watchRules', 'etfWatch'] },
    description: '08:30 / 21:00 产出盘前定策、三 ETF 监控规则与纪律阈值',
  },
  {
    id: 'product.ai_digest', name: '盘后可视化复盘简报 Digest', layer: 'L4', domain: 'ai',
    owner: 'lib/ai/autopilot.js', storage: { type: 'kv', key: 'ai-latest-digest-v1' },
    ttlMs: 12 * HOUR, upstream: ['product.world_state', 'product.ai_sentinel'],
    consumers: ['product.wecom_notify', 'SiteAiDrawer'],
    fallbackPolicy: 'rule_engine',
    schema: { version: 1, required: ['summary'], fields: ['summary', 'charts'] },
    description: '15:15 / 05:30 产出盘后归因复盘与内嵌可视化图表数据',
  },
  {
    id: 'product.wecom_notify', name: '企业微信 / IM 主动触达', layer: 'L4', domain: 'ai',
    owner: 'lib/notify.js', storage: { type: 'external', ref: 'qyapi.weixin.qq.com' },
    ttlMs: null, cnDirect: true, upstream: ['product.ai_sentinel', 'product.ai_daily_plan', 'product.ai_digest'],
    consumers: ['企业微信群机器人'],
    fallbackPolicy: 'skip_if_unconfigured',
    schema: { version: 1, required: ['errcode'], fields: ['channel', 'errcode'] },
    description: '企业微信 Markdown 推送（校验 errcode === 0，未配即静音）',
  },
  {
    id: 'raw.bars.etf_1d_qfq', name: '三纳指 ETF 前复权日线底仓', layer: 'L1', domain: 'etf',
    owner: 'lib/kline-analog.js', storage: { type: 'sqlite_table', table: 'market_bars', freq: '1d' },
    ttlMs: 6 * HOUR, cnDirect: true, upstream: ['src.tencent', 'src.sina'],
    consumers: ['derived.etf_analog'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['date', 'close'] },
    description: '513100/513300/159509 腾讯 qfq 前复权分页历史日线（防拆分断崖）',
  },
  {
    id: 'raw.bars.etf_15m', name: '三纳指 ETF 15 分钟 K 线底仓', layer: 'L1', domain: 'etf',
    owner: 'lib/kline-analog.js', storage: { type: 'sqlite_table', table: 'market_bars', freq: '15m' },
    ttlMs: 15 * MIN, cnDirect: true, upstream: ['src.sina', 'src.tencent'],
    consumers: ['derived.etf_analog', 'derived.etf_forecast_v2'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['date', 'close'] },
    description: '新浪 1023 根主源 + 腾讯 m15 备源（O-C-H-L, 手×100），按 halt12/full16 模板对齐',
  },
  {
    id: 'derived.kline_analog_qqq', name: 'QQQ 相似 K 线形态与关键点位推演', layer: 'L3', domain: 'strategy',
    owner: 'lib/kline-analog.js', storage: { type: 'kv', key: 'kline-analog:QQQ:30:15' },
    ttlMs: 30 * MIN, upstream: ['raw.bars.qqq_1d'],
    consumers: ['product.world_state', '/m5'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['pattern', 'levels', 'forecast'] },
    description: 'QQQ 16 年日线四维去趋势相似匹配、体制加权、经验贝叶斯收缩与 Walk-Forward 自检',
  },
  {
    id: 'derived.etf_analog', name: '纳指 ETF 日 K 与 V2 15m 预测 K 图', layer: 'L3', domain: 'etf',
    owner: 'lib/kline-analog.js', storage: { type: 'kv_prefix', prefix: 'etf-analog:' },
    ttlMs: 15 * MIN, upstream: ['raw.bars.etf_1d_qfq', 'raw.bars.etf_15m', 'std.etf.nasdaq_core'],
    consumers: ['/etf'],
    fallbackPolicy: 'sqlite_stale',
    schema: { version: 1, required: ['ok'] },
    description: '三 ETF 日 K 相似形态（叠加溢价天花板）与 V2 每 15 分钟预测 K 图（线性终点锚定）',
  },
];

const BY_ID = new Map(ASSETS.map((a) => [a.id, a]));
const BY_KV_KEY = new Map();
const BY_KV_PREFIX = [];
for (const a of ASSETS) {
  if (a.storage && a.storage.type === 'kv' && a.storage.key) {
    BY_KV_KEY.set(a.storage.key, a);
  } else if (a.storage && a.storage.type === 'kv_prefix' && a.storage.prefix) {
    BY_KV_PREFIX.push({ prefix: a.storage.prefix, asset: a });
  }
}

function getAsset(id) {
  return BY_ID.get(String(id || '')) || null;
}

function findByKvKey(kvKey) {
  const k = String(kvKey || '');
  if (!k) return null;
  if (BY_KV_KEY.has(k)) return BY_KV_KEY.get(k);
  for (const item of BY_KV_PREFIX) {
    if (k.startsWith(item.prefix)) return item.asset;
  }
  return null;
}

/** Kahn 拓扑排序与 DAG 完整校验（无未知上游、无循环依赖） */
function validateDag(list = ASSETS) {
  const map = new Map(list.map((a) => [a.id, a]));
  const errors = [];
  const inDegree = new Map();
  const adj = new Map();

  for (const a of list) {
    if (!a.id || !a.layer || !LAYER_ORDER.includes(a.layer)) {
      errors.push(`资产元数据非法: ${a.id || '(empty)'}`);
    }
    inDegree.set(a.id, 0);
    adj.set(a.id, []);
  }

  for (const a of list) {
    for (const up of (a.upstream || [])) {
      if (!map.has(up)) {
        errors.push(`资产 ${a.id} 引用了未登记的上游: ${up}`);
        continue;
      }
      adj.get(up).push(a.id);
      inDegree.set(a.id, (inDegree.get(a.id) || 0) + 1);
    }
  }

  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const topoOrder = [];
  while (queue.length) {
    const cur = queue.shift();
    topoOrder.push(cur);
    for (const nxt of (adj.get(cur) || [])) {
      const d = inDegree.get(nxt) - 1;
      inDegree.set(nxt, d);
      if (d === 0) queue.push(nxt);
    }
  }

  if (topoOrder.length !== list.length) {
    const stuck = list.filter((a) => !topoOrder.includes(a.id)).map((a) => a.id);
    errors.push(`检测到循环依赖（Cycle）: ${stuck.join(', ')}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    topoOrder,
    nodeCount: list.length,
    edgeCount: list.reduce((s, a) => s + (a.upstream ? a.upstream.length : 0), 0),
  };
}

/** 递归获取某资产的全部上游溯源链（含层级深度） */
function getUpstreamChain(assetId) {
  const visited = new Set();
  const nodes = [];
  const edges = [];
  function walk(id, depth) {
    const a = BY_ID.get(id);
    if (!a) return;
    for (const up of (a.upstream || [])) {
      edges.push({ from: up, to: id });
      if (!visited.has(up)) {
        visited.add(up);
        nodes.push({ id: up, depth: depth + 1 });
        walk(up, depth + 1);
      }
    }
  }
  walk(assetId, 0);
  return { assetId, ancestors: nodes, edges };
}

/** 递归获取某资产的全部下游影响半径 */
function getDownstreamImpact(assetId) {
  const childrenMap = new Map();
  for (const a of ASSETS) {
    for (const up of (a.upstream || [])) {
      if (!childrenMap.has(up)) childrenMap.set(up, []);
      childrenMap.get(up).push(a.id);
    }
  }
  const visited = new Set();
  const nodes = [];
  const edges = [];
  function walk(id, depth) {
    for (const child of (childrenMap.get(id) || [])) {
      edges.push({ from: id, to: child });
      if (!visited.has(child)) {
        visited.add(child);
        nodes.push({ id: child, depth: depth + 1 });
        walk(child, depth + 1);
      }
    }
  }
  walk(assetId, 0);
  return { assetId, descendants: nodes, edges };
}

function getCatalogGraph() {
  const nodes = ASSETS.map((a) => ({
    id: a.id,
    name: a.name,
    layer: a.layer,
    domain: a.domain,
    owner: a.owner,
    storage: a.storage,
    ttlMs: a.ttlMs,
    cnDirect: a.cnDirect ?? null,
    upstream: a.upstream || [],
    consumers: a.consumers || [],
    fallbackPolicy: a.fallbackPolicy || 'sqlite_stale',
    schemaVersion: a.schema?.version || 1,
    requiredFields: a.schema?.required || [],
    fields: a.schema?.fields || [],
    description: a.description || '',
  }));
  const edges = [];
  for (const a of ASSETS) {
    for (const up of (a.upstream || [])) {
      edges.push({ from: up, to: a.id });
    }
  }
  return {
    layers: LAYER_ORDER.map((l) => LAYER_META[l]),
    domains: Object.values(DOMAIN_META),
    nodes,
    edges,
    dag: validateDag(),
  };
}

module.exports = {
  LAYER_ORDER,
  LAYER_META,
  DOMAIN_META,
  ASSETS,
  pickAsOf,
  getAsset,
  findByKvKey,
  validateDag,
  getUpstreamChain,
  getDownstreamImpact,
  getCatalogGraph,
};
