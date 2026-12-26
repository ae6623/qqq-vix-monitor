'use strict';

/**
 * 华尔街量化微结构高置信度告警提取子模块（lib/ai/brain/quant-alerts.js）
 */

function buildQuantAlerts({ stockBondCorr, mag7Dispersion, tqqqDrag, distributionMicro, crossAssetCanaries }) {
  const alerts = [];

  if (tqqqDrag.status === 'hit') {
    alerts.push({
      id: 'mkt:quant:tqqq_drag', track: 'market', line: 'qqq', severity: 'P1',
      title: `华尔街杠杆损耗预警：TQQQ 理论年化波动损耗达 -${tqqqDrag.theoreticalAnnualDecayPct}%`,
      summary: tqqqDrag.note,
      score: Math.min(100, Math.round(tqqqDrag.theoreticalAnnualDecayPct * 2)),
      threshold: '年化波动损耗 ≥ 28% 或 60日滑点 ≤ -8pp',
      evidenceChain: [
        { step: 1, stage: '波动损耗', assetId: 'derived.m5_state', metric: '3x 理论年化损耗 (3σ²)', value: `-${tqqqDrag.theoreticalAnnualDecayPct}% (QQQ 20d RV ${tqqqDrag.rv20}%)`, rule: '≥28% 高失血区', status: 'hit', contribution: '主因', navHref: '/m5#m5Charts' },
        { step: 2, stage: '实盘滑点', assetId: 'derived.m5_state', metric: 'TQQQ vs 3×QQQ 跟踪偏差', value: `20日 ${tqqqDrag.slippage20Pp ?? '--'}pp · 60日 ${tqqqDrag.slippage60Pp ?? '--'}pp`, rule: '震荡磨耗验证', status: (tqqqDrag.slippage60Pp ?? 0) <= -5 ? 'hit' : 'warn', contribution: '实证', navHref: '/m5#m5Hero' },
      ],
      counterEvidence: ['仅在单边低波主升浪中杠杆正复利才大于波动损耗；高波拉锯期严守 1x 现货底仓'],
      recommendedActions: ['避免在高实现波动期重仓 TQQQ 或高倍融资，等待 QQQ 20d RV 回落至 22% 以下再恢复杠杆弹性'],
      navHref: '/m5#m5Charts', lineageAssetId: 'derived.m5_state',
    });
  }

  if (distributionMicro.status === 'hit') {
    alerts.push({
      id: 'mkt:quant:distribution_days', track: 'market', line: 'qqq', severity: 'P1',
      title: `O'Neil 机构派发预警：QQQ 近 25 交易日累计 ${distributionMicro.distDays25} 个放量派发日`,
      summary: distributionMicro.note,
      score: Math.min(100, distributionMicro.distDays25 * 14),
      threshold: '25交易日放量下跌(≥0.2%) ≥ 6天',
      evidenceChain: [
        { step: 1, stage: '量价派发', assetId: 'raw.bars.qqq_1d', metric: "O'Neil 25日派发日", value: `${distributionMicro.distDays25} 天（近次：${distributionMicro.distDates.slice(-3).map((x) => `${x.date.slice(5)}(${x.retPct}%)`).join('、')}）`, rule: '≥6 天机构出货红线', status: 'hit', contribution: '主因', navHref: '/m5#m5RallyDriver' },
        { step: 2, stage: '相对强弱', assetId: 'raw.bars.qqq_1d', metric: 'QQQ − SPY 20日 Alpha', value: `${distributionMicro.qqqSpyAlpha20Pp ?? '--'}pp · RV10/60 ${distributionMicro.volSqueezeRatio ?? '--'}`, rule: '相对强度对照', status: (distributionMicro.qqqSpyAlpha20Pp ?? 0) < -1 ? 'warn' : 'ok', contribution: '辅助', navHref: '/leading#leadBreadth' },
      ],
      counterEvidence: ['若后续 QQQ 放量突破 MA200 且新派发日停止增加，旧派发日将在 25 日滚动窗口外自然过期'],
      recommendedActions: ['机构放量派发窗口内不追突破买点，逢反抽降杠杆为主'],
      navHref: '/m5#m5RallyDriver', lineageAssetId: 'raw.bars.qqq_1d',
    });
  }

  if (stockBondCorr.status === 'hit') {
    alerts.push({
      id: 'mkt:quant:stock_bond_corr', track: 'market', line: 'macro', severity: 'P1',
      title: `股债正相关失灵预警：Corr(QQQ, TLT) 60日达 +${stockBondCorr.corr60}`,
      summary: stockBondCorr.note,
      score: Math.round(stockBondCorr.corr60 * 100),
      threshold: '60日股债相关系数 ≥ +0.35',
      evidenceChain: [
        { step: 1, stage: '股债政体', assetId: 'raw.bars.qqq_1d', metric: 'Corr(QQQ, TLT)', value: stockBondCorr.reading, rule: '≥ +0.35 失去对冲功能', status: 'hit', contribution: '主因', navHref: '/liquidity#liqCurve' },
      ],
      counterEvidence: [],
      recommendedActions: ['切勿把 TLT 当作当前纳指下跌的对冲仓位，防御配置优先现金/SGOV 短债'],
      navHref: '/liquidity#liqCurve', lineageAssetId: 'raw.bars.qqq_1d',
    });
  }

  if (mag7Dispersion.status === 'hit') {
    alerts.push({
      id: 'mkt:quant:mag7_corr_spike', track: 'market', line: 'qqq', severity: 'P1',
      title: `Mag7 相关性飙升预警：20日两两均相关 ${mag7Dispersion.corr20}（较 60日 ${mag7Dispersion.corrDelta >= 0 ? '+' : ''}${mag7Dispersion.corrDelta}）`,
      summary: mag7Dispersion.note,
      score: Math.round((mag7Dispersion.corr20 || 0) * 100),
      threshold: '20日均相关 ≥ 0.65 或 跃升 ≥ +0.18',
      evidenceChain: [
        { step: 1, stage: '离散度监控', assetId: 'std.leading.structure', metric: 'Mag7 21对均相关', value: mag7Dispersion.reading, rule: '相关性趋向 1 预警', status: 'hit', contribution: '主因', navHref: '/leading#leadMag7' },
      ],
      counterEvidence: [],
      recommendedActions: ['龙头进入宏观一刀切共振，单靠分散个股无法降风险，应从总敞口层面风控'],
      navHref: '/leading#leadMag7', lineageAssetId: 'std.leading.structure',
    });
  }

  const btcCanary = crossAssetCanaries.items.find((x) => x.id === 'btc');
  const jpyCanary = crossAssetCanaries.items.find((x) => x.id === 'usdjpy');
  if (jpyCanary && jpyCanary.status === 'hit') {
    alerts.push({
      id: 'mkt:quant:usdjpy_unwind', track: 'market', line: 'macro', severity: 'P0',
      title: `日元套息平仓冲击：USD/JPY 20日急跌 ${jpyCanary.chg20Pct}%（现 ${jpyCanary.latest}）`,
      summary: '日元短期急升正在触发全球日元套息交易被迫平仓，高 Beta 美股科技首当其冲',
      score: Math.min(100, Math.round(Math.abs(jpyCanary.chg20Pct) * 18)),
      threshold: 'USD/JPY 20日 ≤ -3.5%',
      evidenceChain: [
        { step: 1, stage: '日元套息', assetId: 'std.macro.liquidity', metric: 'USD/JPY 物理日线', value: `${jpyCanary.latest} (20日 ${jpyCanary.chg20Pct}% · Z=${jpyCanary.z252})`, rule: '≤ -3.5% 平仓红线', status: 'hit', contribution: '主因', navHref: '/liquidity#liqCarry' },
      ],
      counterEvidence: [],
      recommendedActions: ['严禁逆势接飞刀，等 USD/JPY 企稳且 VIX 期限结构修复后再做左侧评估'],
      navHref: '/liquidity#liqCarry', lineageAssetId: 'std.macro.liquidity',
    });
  } else if (btcCanary && btcCanary.status === 'hit') {
    alerts.push({
      id: 'mkt:quant:btc_canary', track: 'market', line: 'macro', severity: 'P1',
      title: `全球流动性金丝雀预警：BTC 20日急挫 ${btcCanary.chg20Pct}%（Z=${btcCanary.z252}）`,
      summary: '作为全球边际美元流动性最敏感的 24×7 风险资产，BTC 深度回撤往往领先科技股释放流动性收紧信号',
      score: Math.min(100, Math.round(Math.abs(btcCanary.chg20Pct) * 3.5)),
      threshold: 'BTC 20日 ≤ -18%',
      evidenceChain: [
        { step: 1, stage: '流动金丝雀', assetId: 'std.leading.structure', metric: 'BTC-USD 20日变幅', value: `$${btcCanary.latest} (${btcCanary.chg20Pct}% · Z=${btcCanary.z252})`, rule: '≤ -18% 流动性收缩信号', status: 'hit', contribution: '先锋信号', navHref: '/leading#leadCross' },
      ],
      counterEvidence: ['若 BTC 回撤源起于加密行业独立事件且 HYG/LQD 保持坚挺，对 QQQ 传导力度会打折扣'],
      recommendedActions: ['交叉验证 HYG/LQD 与美元流动性管道，警惕风险偏好向纳指蔓延'],
      navHref: '/leading#leadCross', lineageAssetId: 'std.leading.structure',
    });
  }

  return alerts;
}

module.exports = { buildQuantAlerts };
