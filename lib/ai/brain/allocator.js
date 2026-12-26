'use strict';

/**
 * 机构级统一配仓合成器与双向情景/双杀压力测试子模块（lib/ai/brain/allocator.js）
 */

const { num, clamp, r1, r2, findByKey, fmtSigned } = require('./shared');

function buildCioAllocation({ world, radar, m5, etfRaw, macroRegime, contagionChains }) {
  const s = world?.coreSignals || {};
  const radarScore = num(radar?.totalScore, 0);

  const m5Beta = num(s.m5_tier?.qqqBeta, 1.0);
  const q3AvgPct = num(s.qqq_top3?.avgExposurePct, 100);
  const q3Beta = r2(q3AvgPct / 100);
  const ctaSignal = s.cta_trend?.signal || 'neutral';
  const ctaBeta = ctaSignal === 'bullish' ? 1.15 : ctaSignal === 'bearish' ? 0.65 : 0.90;
  const baseBeta = r2(0.45 * m5Beta + 0.35 * q3Beta + 0.20 * ctaBeta);

  const qqqVol30 = num(radar?.snapshotSummary?.qqqVol30) || (num(m5?.market?.tqqq?.vol30) ? r1(num(m5.market.tqqq.vol30) / 3) : null);
  const targetVolPct = 22;
  const volTargetScalar = qqqVol30 ? r2(clamp(targetVolPct / qqqVol30, 0.55, 1.15)) : 1.0;

  const radarCap = radarScore >= 75 ? 0.70 : radarScore >= 60 ? 1.00 : radarScore >= 35 ? 1.15 : 1.50;
  const radarCapLabel = radarScore >= 75 ? '黑灯对冲帽 ≤0.70x' : radarScore >= 60 ? '红灯清融帽 ≤1.00x（零融资）' : radarScore >= 35 ? '橙灯压融帽 ≤1.15x' : '绿灯进攻帽 ≤1.50x';

  const highStressCount = contagionChains.filter((c) => c.status === 'hit').length;
  const volAdjusted = r2(baseBeta * volTargetScalar);
  const targetUsBeta = r2(clamp(Math.min(radarCap, Math.max(0.60, volAdjusted)), 0.50, 1.50));
  const leverageAllowed = r2(Math.max(0, targetUsBeta - 1.0));
  const floorBeta = radarScore >= 75 ? 0.70 : 1.00;
  const recommendedUsBeta = radarScore >= 60 && radarScore < 75 ? 1.00 : targetUsBeta;

  const etfs = Array.isArray(etfRaw?.etfs) ? etfRaw.etfs : [];
  const etfActions = [
    { code: '513100', name: '国泰纳指', warn: 18 },
    { code: '513300', name: '华夏纳指', warn: 16 },
    { code: '159509', name: '纳指科技', warn: 20 },
  ].map((item) => {
    const row = etfs.find((x) => String(x.code) === item.code);
    const prem = row ? num(row.premiumPct, num(row.navPremiumPct)) : null;
    let action = '底仓持有，暂不追买';
    let tone = 'ok';
    if (prem === null) {
      action = '行情欠缺，观望';
      tone = 'missing';
    } else if (prem >= item.warn + 10) {
      action = `极度高溢价(+${prem.toFixed(1)}%)：严禁开新仓；有仓位可逢反弹切至低溢价标的或还融`;
      tone = 'hit';
    } else if (prem >= item.warn) {
      action = radarScore >= 35
        ? `超警戒线(+${prem.toFixed(1)}%)：优先借高溢价分批卖券还融，保住 1x 现货底仓`
        : `触及天花板(+${prem.toFixed(1)}%)：暂停追买，等溢价回吐再加`;
      tone = 'hit';
    } else if (prem >= item.warn - 3) {
      action = `偏高观察(+${prem.toFixed(1)}%)：只保留底仓，不追高`;
      tone = 'warn';
    } else {
      action = `走廊内温和(+${prem.toFixed(1)}%)：可作为场内低溢价优选底仓`;
      tone = 'ok';
    }
    return { code: item.code, name: item.name, premPct: r2(prem), warnLine: item.warn, action, tone };
  });

  return {
    recommendedUsBeta,
    volTargetReferenceBeta: targetUsBeta,
    maxLeverageAllowed: leverageAllowed,
    floorBeta,
    baseBeta,
    volTargetScalar,
    qqqVol30Pct: qqqVol30,
    targetVolPct,
    radarCap,
    radarCapLabel,
    highStressCount,
    regimeKey: macroRegime.key,
    breakdown: [
      { source: 'M5+ 五档模型 (45%)', raw: `第 ${s.m5_tier?.tier ?? '--'} 档 · 等效 ${m5Beta}x`, weight: '45%' },
      { source: 'QQQ 三大稳健策略 (35%)', raw: `${s.qqq_top3?.resonance || '--'} · 均仓 ${q3AvgPct}%`, weight: '35%' },
      { source: 'CTA 跨资产动量 (20%)', raw: `${s.cta_trend?.verdict || '--'} · 映射 ${ctaBeta}x`, weight: '20%' },
      { source: 'Vol-Target 波动率缩放', raw: qqqVol30 ? `目标 ${targetVolPct}% / 实波 ${qqqVol30}% = ×${volTargetScalar}` : '默认 ×1.0', weight: '乘数' },
      { source: '撤退雷达纪律硬帽', raw: `${radarScore}/100 → ${radarCapLabel}`, weight: '上限' },
    ],
    usAccountDirective: radarScore >= 75
      ? `黑灯防守：净敞口压降至 ${recommendedUsBeta.toFixed(2)}x，清零全部融资并配 20%–30% 短债/现金或 Put 对冲。`
      : radarScore >= 60
        ? `红灯清融：严格执行「1.00x 纯现货底仓、零融资」纪律（Vol-Target 弹性参考 ${targetUsBeta.toFixed(2)}x，绝不在高实利+负VRP 下加杠杆）。`
        : radarScore >= 35
          ? `橙灯控融：允许净敞口 ${recommendedUsBeta.toFixed(2)}x（杠杆上限 ≤1.15x），高波阶段不追突破。`
          : `绿灯进攻：允许净敞口 ${recommendedUsBeta.toFixed(2)}x，顺势执行 M5+ 与 QQQ 三策略信号。`,
    etfActions,
  };
}

function buildScenarioPlaybook({ radar, m5, q3, etfRaw, liq }) {
  const qqqClose = num(radar?.snapshotSummary?.qqqClose ?? q3?.latest?.close ?? m5?.market?.qqq?.close, 680);
  const ma200 = num(radar?.snapshotSummary?.qqqMa200 ?? q3?.latest?.ma200 ?? m5?.market?.qqq?.ma200, 687);
  const ma20 = num(radar?.snapshotSummary?.qqqMa20 ?? q3?.latest?.ma20, 657);
  const y10 = num(findByKey(liq?.curve, 'y_10y')?.latest, 5.0);

  const etfs = Array.isArray(etfRaw?.etfs) ? etfRaw.etfs : [];
  const prem = (code, def) => {
    const e = etfs.find((x) => String(x.code) === code);
    return num(e?.premiumPct, num(e?.navPremiumPct, def));
  };
  const p100 = prem('513100', 18);
  const p300 = prem('513300', 16);
  const p509 = prem('159509', 30);

  function simEtfChgPct(qqqPct, oldPremPct, premDeltaPp) {
    const newPrem = Math.max(-2, oldPremPct + premDeltaPp);
    return r1(((1 + qqqPct / 100) * ((1 + newPrem / 100) / (1 + oldPremPct / 100)) - 1) * 100);
  }

  return {
    bullPivots: [
      {
        title: '利率破冰（美债轧空触发）',
        condition: `US10Y 从当前 ${y10.toFixed(2)}% 回落至 < 4.75% 且 TIPS 实利 < 2.40%`,
        impact: '触发 260 万张美债空头回补，释放 QQQ 估值天花板',
        navHref: '/liquidity#liqCurve',
      },
      {
        title: '趋势收复（夺回牛熊线）',
        condition: `QQQ 连续 2 日放量站稳 MA200 ($${ma200.toFixed(1)}) 上方，当前差 ${fmtSigned(((ma200 - qqqClose) / qqqClose) * 100, '%', 1)}`,
        impact: 'M5+ 与 QQQ 三策略同步切回进攻区，可恢复 1.15x–1.30x 弹性',
        navHref: '/m5#m5Levels',
      },
      {
        title: '领涨共振（半导体归队）',
        condition: 'SOXX 收复 MA60 且 QQQ VRP 回升至 > -3（隐含/实际波动收敛）',
        impact: '确认真反转而非空头回补伪反弹',
        navHref: '/leading#leadSemi',
      },
    ],
    bearRedlines: [
      {
        title: '技术硬红线失守',
        condition: `QQQ 跌破 MA20 ($${ma20.toFixed(1)}) 且 VIX/VIX3M 期限倒挂 > 1.0`,
        impact: '立即触发撤退雷达黑灯评估，总仓位由 1.0x 降防至 0.7x 或对冲',
        navHref: '/m5#m5RetreatRadar',
      },
      {
        title: '利率与信用双杀',
        condition: 'US10Y 突破 5.25% 或 HY OAS 飙破 420bp（信用风险外溢）',
        impact: '政体由「高实利锁顶」恶化为「滞胀/信用危机」，严守现金缓冲',
        navHref: '/liquidity#liqCredit',
      },
      {
        title: '基差/回购踩踏引爆',
        condition: 'MOVE 指数突破 105 且 SOFR-IORB 跳升至 ≥ +8bp',
        impact: '对冲基金被动平仓波及高 Beta 科技股，规避接飞刀',
        navHref: '/liquidity#buybacks',
      },
    ],
    stressMatrix: [
      {
        id: 'bull_squeeze', name: '美债轧空 + 站稳 MA200',
        catalyst: '通胀/就业转弱 → 10Y 跌破 4.75% 引发 260 万张美债空头回补',
        prob: '25%', tone: 'ok', qqqPct: 6.0, margin13xPct: r1(6.0 * 1.3),
        etf513100Pct: simEtfChgPct(6.0, p100, -1.0), etf513300Pct: simEtfChgPct(6.0, p300, -0.5), etf159509Pct: simEtfChgPct(6.0, p509, -3.0),
        note: '溢价已高，主升时场内易跑输美股（溢价小幅收敛）',
      },
      {
        id: 'range_chop', name: '高利率拉锯 · 区间震荡',
        catalyst: `10Y 维持 4.8%–5.1%，QQQ 在 MA20($${ma20.toFixed(0)})–MA200($${ma200.toFixed(0)}) 间磨底`,
        prob: '40%', tone: 'warn', qqqPct: -1.5, margin13xPct: r1(-1.5 * 1.3 - 0.3),
        etf513100Pct: simEtfChgPct(-1.5, p100, -2.5), etf513300Pct: simEtfChgPct(-1.5, p300, -2.0), etf159509Pct: simEtfChgPct(-1.5, p509, -5.0),
        note: '震荡磨耗融资利息 + 场内高溢价缓慢阴跌',
      },
      {
        id: 'rate_cap_pullback', name: '高实利杀估值 · 跌破 MA20',
        catalyst: `10Y 冲破 5.25% 或 SOXX 破位，QQQ 回踩 $${(ma20 * 0.96).toFixed(0)}`,
        prob: '25%', tone: 'hit', qqqPct: -6.0, margin13xPct: r1(-6.0 * 1.3),
        etf513100Pct: simEtfChgPct(-6.0, p100, -5.0), etf513300Pct: simEtfChgPct(-6.0, p300, -4.5), etf159509Pct: simEtfChgPct(-6.0, p509, -10.0),
        note: '典型「净值+溢价双杀」，高溢价标的回撤接近两倍美股！',
      },
      {
        id: 'basis_vol_shock', name: '基差/负 VRP 尾部冲击',
        catalyst: 'MOVE > 105 + VIX/3M 倒挂 > 1.0 + 场内踩踏杀溢价',
        prob: '10%', tone: 'hit', qqqPct: -12.0, margin13xPct: r1(-12.0 * 1.35),
        etf513100Pct: simEtfChgPct(-12.0, p100, -9.0), etf513300Pct: simEtfChgPct(-12.0, p300, -8.0), etf159509Pct: simEtfChgPct(-12.0, p509, -16.0),
        note: '高杠杆 + 高溢价最致命情景，正是当前清零融资的核心意义',
      },
    ],
    baseline: { qqqClose: r2(qqqClose), ma200: r2(ma200), ma20: r2(ma20), prem513100: r2(p100), prem513300: r2(p300), prem159509: r2(p509) },
  };
}

module.exports = { buildCioAllocation, buildScenarioPlaybook };
