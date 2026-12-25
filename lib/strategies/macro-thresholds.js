'use strict';

/**
 * 全站宏观与风控统一阈值常量（单一事实来源）。
 * 解决 liquidity / buybacks / fed / cta / vol 同指标阈值各自为政的漂移问题。
 */

const SOFR_IORB_BP = Object.freeze({
  LOOSE: -2,       // ≤ -2bp：回购资金偏松
  NORMAL_MAX: 2,   // ≤ +2bp：常态充裕
  WARN: 5,         // ≥ +5bp：回购融资趋紧警戒
  STRESS: 10,      // ≥ +10bp：回购融资明显压力（基差套利去杠杆警戒）
});

const NET_LIQ_4W_BILLIONS = Object.freeze({
  DEADBAND: 40,    // ±$40B（约 0.65% 净流动性存量），过滤 TGA/RRP 单周噪声
});

const CREDIT_FLOW = Object.freeze({
  HY_OAS_WEEK_DEADBAND_BP: 5, // ±5bp 死区，避免 1bp 抖动翻面
  DXY_WEEK_DEADBAND_PCT: 0.5, // ±0.5% 死区
  HY_OAS_STRESS_5D_BP: 20,    // 5 日走阔 > +20bp 触发信用压制
});

const BOND_VOL = Object.freeze({
  MOVE_CALM: 90,
  MOVE_STRESS: 115,
});

const EQUITY_VOL = Object.freeze({
  VIX_CALM: 18,
  VIX_WARN: 25,
  VIX_PANIC: 30,
  VVIX_WARN: 110,
  VRP_RICH: 4,     // IV - RV >= +4：期权恐慌溢价偏高
  VRP_STRESS: -3,  // IV - RV <= -3：实际波动失控超越隐含定价
});

const SAHM_RULE = Object.freeze({
  RECESSION_TRIGGER_PP: 0.50, // 3 个月均失业率较近 12 个月低点抬升 ≥ 0.50pp
});

module.exports = {
  SOFR_IORB_BP,
  NET_LIQ_4W_BILLIONS,
  CREDIT_FLOW,
  BOND_VOL,
  EQUITY_VOL,
  SAHM_RULE,
};
