'use strict';

/** 相似 K 线形态匹配与关键点位推演（第 27 套策略契约适配） */

const core = require('./kline-analog-core');
const { defineStrategy } = require('./contract');
const { CFG } = core;

function evaluateKlineAnalog(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const params = input && input.params && typeof input.params === 'object' ? input.params : {};
  const bars = Array.isArray(input.bars) ? input.bars : (Array.isArray(ctx.bars) ? ctx.bars : null);
  if (!bars || bars.length < 55) {
    return { ok: false, error: '相似 K 线策略需要至少 55 根 OHLCV 日线 bars' };
  }
  const res = core.analyzeDailyAnalog(bars, {
    symbol: params.symbol || ctx.symbol || 'QQQ',
    window: Number(params.window || ctx.window || 30),
    horizon: Number(params.horizon || ctx.horizon || CFG.daily.defaultHorizon),
    currency: params.currency || ctx.currency || 'USD',
  });
  if (!res.ok) return { ok: false, error: res.error };
  const st = res.forecast.stats || {};
  const fib = (res.levels.items || []).find((x) => x.key === 'fib618');
  return {
    asOf: res.asOf,
    signal: res.signal,
    score: st.upProbPct ?? 50,
    exposure: null,
    confidence: res.forecast.degraded ? 0.25 : Math.min(1, (res.forecast.ess || 0) / 8),
    reasons: [
      `形态：${res.pattern.label}（${res.pattern.statusLabel}）`,
      `相似样本 ${res.forecast.hits} 例（ESS ${res.forecast.ess}），${res.horizon}日胜率 ${st.upProbPct ?? '--'}% vs 基准 ${st.baseRate ?? '--'}%（超额 ${st.edgePp >= 0 ? '+' : ''}${st.edgePp ?? 0}pp）`,
      fib ? `0.618 关键位：${fib.price}（${fib.pct >= 0 ? '+' : ''}${fib.pct}%）` : '',
    ].filter(Boolean),
    metrics: {
      patternType: res.pattern.type,
      patternLabel: res.pattern.label,
      patternStatus: res.pattern.status,
      hits: res.forecast.hits,
      ess: res.forecast.ess,
      upProbPct: st.upProbPct,
      baseRate: st.baseRate,
      edgePp: st.edgePp,
      p50Pct: st.p50Pct,
      fib618Price: fib ? fib.price : null,
      regimeLabel: res.forecast.regimeLabel,
    },
    detail: { pattern: res.pattern, levels: res.levels, forecast: res.forecast },
  };
}

const KLINE_ANALOG_QQQ_DEF = defineStrategy({
  id: 'kline_analog_qqq',
  group: 'kline_analog',
  groupLabel: '策略与风控 · 相似 K 线形态',
  category: 'quant',
  name: 'QQQ 相似 K 线形态匹配与关键点位推演',
  summary: 'ATR ZigZag 形态识别 + 压力/0.618/支撑共振 + 去趋势四维历史相似 K 线情景推演（含体制加权与经验贝叶斯收缩）。',
  definition: '基于 QQQ 16+ 年全量日线，先用 ATR 自适应 ZigZag 与触点/包含率门禁识别 6 类高信噪比几何形态并定位压力/0.618/支撑/量度目标/失效位；再以去趋势形态相关、收益与实体余弦、ATR 波动体制与相对量能四维打分（叠加 MA200 体制加权与经验贝叶斯向先验收缩）检索 Top-10 非重叠历史相似窗口，合成未来 5/10/15/20 日 P25–P75 置信带与多空双情景虚线。',
  standards: [
    '双硬门禁：原始收盘皮尔逊 r_raw ≥ 0.58、去趋势相关 r_detr ≥ 0.35，且窗口总趋势同向（窄幅 ±1.2% 豁免）。',
    '严格 as-of 隔离：候选未来 H 根必须在 as-of 之前完全发生且距当前窗口 ≥ 10 根，NMS 间距 ≥ max(15, ⌊L/2⌋)。',
    '形态门禁：两侧触点合计 ≥ 5、单侧 ≥ 3 且窗口收盘包含率 ≥ 85%，否则诚实退化为无经典形态。',
    '输出全样本基准胜率与超额 edgePp，|edgePp| < 8pp 判定为 neutral（与基准无显著差异）。',
  ],
  formulas: [
    { name: '四维相似度', expr: 'S = 0.42·max(0, 0.4·r_raw+0.6·r_detr) + 0.28·S_bar + 0.18·exp(-|ln(σ_Q/σ_i)|) + 0.12·S_volm' },
    { name: '经验贝叶斯收缩', expr: 'p_EB = (ESS/(ESS+6))·p_analog + (6/(ESS+6))·p_regime_base' },
    { name: '0.618 黄金位', expr: '上涨波段 P_H − 0.618·(P_H−P_L)；下跌波段 P_L + 0.618·(P_H−P_L)' },
  ],
  example: {
    scenario: 'QQQ 近 30 日走出弱势通道，匹配 16 年全量日线命中 6 例（ESS 5.5），15 日贝叶斯收缩胜率 59.8% vs 基准 64.0%（超额 -4.2pp）',
    result: 'signal = neutral（与基准无显著差异），同步输出压力位、0.618 黄金分割位、支撑位及 P25–P75 虚线推演区间',
  },
  tab: { href: '/m5', label: '策略与风控', module: 'QQQ 相似 K 线形态匹配与关键点位推演', anchor: '#m5KlineAnalog' },
  codeRef: { file: 'lib/strategies/kline-analog-core.js', fn: 'analyzeDailyAnalog' },
  evaluate: evaluateKlineAnalog,
});

module.exports = { KLINE_ANALOG_QQQ_DEF, evaluateKlineAnalog };
