'use strict';

/**
 * 华尔街 CIO 跨市场联动大脑（lib/ai/cio-desk.js）
 *
 * 零新增外部网络请求，100% 确定性跨资产联立推理：
 *   1. macroRegime      — 宏观政体四象限时钟（Growth × Real Yield/Inflation 拆解 US10Y = TIPS + BEI）
 *   2. contagionChains  — 5 条华尔街跨市场暗线危机传导雷达（基差踩踏 / VRP 暗雷 / 资金管道+CCC 尾部信用 / CTA 股债与轧空 / 美日套息×场内高溢价双杀）
 *   3. cioAllocation    — 机构级多策略统一仓位合成器（Volatility Targeting × 多策略加权 × 撤退雷达硬帽 × 美股/A股三ETF 双账户指令）
 *   4. scenarioPlaybook — 双向情景翻转触发器（Bull Pivot 轧空燃料 vs Bear Redline 硬红线）+ 4 情景「现货 / 1.3x 融资 / 513100 / 513300 / 159509」双杀压力测试矩阵
 */

const { buildQuantRadar } = require('./quant-radar');

function num(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function r1(v) {
  return Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null;
}

function r2(v) {
  return Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null;
}

function findByKey(arr, key) {
  return Array.isArray(arr) ? arr.find((x) => x && x.key === key) || null : null;
}

function parseFirstNum(str) {
  if (typeof str !== 'string') return num(str);
  const m = str.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? num(m[0]) : null;
}

function fmtSigned(v, suffix = '', digits = 1) {
  const n = num(v);
  if (n === null) return '--';
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}${suffix}`;
}

/* ==================== 1. 宏观政体四象限时钟 ==================== */

function buildMacroRegime({ liq, fed, comm, world }) {
  const curve = Array.isArray(liq?.curve) ? liq.curve : [];
  const credit = Array.isArray(liq?.credit) ? liq.credit : [];
  const rows = Array.isArray(liq?.rows) ? liq.rows : [];

  const y10 = num(findByKey(curve, 'y_10y')?.latest);
  const y2 = num(findByKey(curve, 'y_2y')?.latest);
  const y2s10s = num(findByKey(curve, 'y_2s10s')?.latest);
  const tips10 = num(findByKey(curve, 'tips_10y')?.latest);
  const bei10 = num(findByKey(curve, 'bei_10y')?.latest);
  const hyOas = num(findByKey(credit, 'hy_oas')?.latest); // bp (e.g. 355)
  const cccOas = num(findByKey(credit, 'ccc_oas')?.latest); // % (e.g. 13.32)
  const igOas = num(findByKey(credit, 'ig_oas')?.latest); // bp
  const netLiq = num(findByKey(rows, 'net')?.latest);
  const sofrIorb = num(findByKey(rows, 'sofr_iorb')?.latest);

  const sahmTriggered = !!(world?.coreSignals?.fed_policy?.sahmTriggered || fed?.verdict?.sahmTriggered);
  const sahmVal = num(world?.coreSignals?.fed_policy?.sahmValue ?? fed?.verdict?.sahm?.value);
  const commGrowth = (comm?.verdict?.indicators || []).find((i) => i.key === 'growth');
  const commEnergy = (comm?.verdict?.indicators || []).find((i) => i.key === 'energy');

  // 增长韧性得分 growthScore ∈ [-100, +100]（正=扩张/韧性，负=衰退/信用收缩）
  let growthScore = 20;
  if (hyOas !== null) {
    if (hyOas <= 360) growthScore += 30;
    else if (hyOas <= 420) growthScore += 10;
    else if (hyOas <= 500) growthScore -= 25;
    else growthScore -= 55;
  }
  if (y2s10s !== null) {
    if (y2s10s >= 10) growthScore += 15;
    else if (y2s10s < -20) growthScore -= 20;
  }
  if (sahmTriggered) growthScore -= 55;
  else if (sahmVal !== null && sahmVal >= 0.35) growthScore -= 15;
  if (commGrowth?.vote === 1) growthScore += 15;
  else if (commGrowth?.vote === -1) growthScore -= 20;
  if (cccOas !== null && cccOas >= 12.5) growthScore -= 10; // 低评级尾部承压拖累
  growthScore = clamp(Math.round(growthScore), -100, 100);

  // 利率/通胀估值压力得分 ratePressureScore ∈ [-100, +100]（正=高实利/再通胀压制估值，负=宽松友好）
  let ratePressure = 0;
  if (y10 !== null) {
    if (y10 >= 5.0) ratePressure += 42;
    else if (y10 >= 4.5) ratePressure += 24;
    else if (y10 >= 4.1) ratePressure += 6;
    else ratePressure -= 20;
  }
  if (tips10 !== null) {
    if (tips10 >= 2.5) ratePressure += 38;
    else if (tips10 >= 2.1) ratePressure += 20;
    else if (tips10 <= 1.6) ratePressure -= 25;
  }
  if (bei10 !== null) {
    if (bei10 >= 2.5) ratePressure += 20;
    else if (bei10 <= 1.9) ratePressure -= 10;
  }
  if (commEnergy?.vote === -1) ratePressure += 15;
  else if (commEnergy?.vote === 1) ratePressure -= 8;
  ratePressure = clamp(Math.round(ratePressure), -100, 100);

  // 判定四象限政体
  let key;
  let name;
  let enName;
  let status;
  let qqqBias;
  let playbook;
  if (growthScore >= 0 && ratePressure < 25) {
    key = 'goldilocks';
    name = '金发姑娘 · 顺风扩张';
    enName = 'Goldilocks Expansion';
    status = 'ok';
    qqqBias = '估值与盈利双顺风，可适度上行杠杆（1.2x–1.5x）';
    playbook = '成长股久期无压制，信用利差低位，顺势持有并逢回踩 MA20 低吸。';
  } else if (growthScore >= 0 && ratePressure >= 25) {
    key = 'reflation_cap';
    name = '高实利锁顶 · 韧性压估值';
    enName = 'Higher-for-Longer Valuation Cap';
    status = 'warn';
    qqqBias = '非信用危机，但高实际利率锁死 QQQ 估值上限，反弹逢高去杠杆、守 1x 底仓';
    playbook = '基本面与信用底托在（不盲目看崩），但 10Y 名义/实际利率高位封顶倍数；高溢价反弹是极佳降融窗口，等待利率回落确认再加弹性。';
  } else if (growthScore < 0 && ratePressure >= 20) {
    key = 'stagflation';
    name = '滞胀冲击 · 股债双杀';
    enName = 'Stagflation Shock';
    status = 'hit';
    qqqBias = '高通胀+增长转弱，严控总仓位至防御线（≤0.7x），现金/大宗优于长久期科技';
    playbook = '美联储降息受通胀掣肘，杀盈利又杀估值；清零杠杆，严守现金缓冲。';
  } else {
    key = 'deflation_crunch';
    name = '衰退收缩 · 信用出清';
    enName = 'Deflation / Credit Crunch';
    status = 'hit';
    qqqBias = '增长与信用同步恶化，长债避险优于科技股，等待政策强力降息左侧出清';
    playbook = '保护本金优先于博反弹，待 HY OAS 见顶回落与美联储开启降息后再分批回补。';
  }

  const decomposition = {
    us10y: y10,
    tips10y: tips10,
    bei10y: bei10,
    us2y: y2,
    spread2s10sBp: y2s10s,
    hyOasBp: hyOas,
    cccOasPct: cccOas,
    igOasBp: igOas,
    netLiqB: netLiq,
    sofrIorbBp: sofrIorb,
    sahmTriggered,
    driverNote: (tips10 !== null && bei10 !== null)
      ? (tips10 >= 2.4 && bei10 < 2.35
        ? `10Y(${y10 ?? '--'}%) = 实际利率 ${tips10}% + 通胀预期 ${bei10}%：压力主因来自高实际利率（紧缩/供债），而非失控通胀。`
        : `10Y(${y10 ?? '--'}%) = 实际利率 ${tips10}% + 通胀预期 ${bei10}%：通胀与实际利率共同定价长端折现率。`)
      : '名义/实际利率数据部分欠缺，沿用可用口径评估。',
  };

  return {
    key,
    name,
    enName,
    status,
    growthScore,
    ratePressureScore: ratePressure,
    qqqBias,
    playbook,
    decomposition,
    quadrants: [
      { key: 'goldilocks', label: '金发姑娘', sub: '增长强 + 利率友好', active: key === 'goldilocks' },
      { key: 'reflation_cap', label: '高实利锁顶', sub: '增长韧性 + 高实利压估值', active: key === 'reflation_cap' },
      { key: 'stagflation', label: '滞胀双杀', sub: '增长弱 + 通胀/利率高', active: key === 'stagflation' },
      { key: 'deflation_crunch', label: '衰退出清', sub: '增长弱 + 信用收缩', active: key === 'deflation_crunch' },
    ],
  };
}

/* ==================== 2. 五大跨市场暗线危机传导雷达 ==================== */

function buildContagionChains({ liq, bb, vol, cta, etfRaw, m5 }) {
  const rows = Array.isArray(liq?.rows) ? liq.rows : [];
  const curve = Array.isArray(liq?.curve) ? liq.curve : [];
  const credit = Array.isArray(liq?.credit) ? liq.credit : [];
  const carry = Array.isArray(liq?.carry) ? liq.carry : [];

  const y10 = num(findByKey(curve, 'y_10y')?.latest);
  const sofrIorb = num(findByKey(rows, 'sofr_iorb')?.latest);
  const sofrEffr = num(findByKey(rows, 'sofr_effr')?.latest);
  const netLiqChg = num(findByKey(rows, 'net')?.change);
  const wresbal = num(findByKey(rows, 'wresbal')?.latest);
  const hyOas = num(findByKey(credit, 'hy_oas')?.latest);
  const cccOas = num(findByKey(credit, 'ccc_oas')?.latest);
  const carry2y = findByKey(carry, 'carry_2y');
  const carry10y = findByKey(carry, 'carry_10y');

  // 链 1：美债基差踩踏链（Basis Trade Unwind）
  const bt = bb?.basisTrade || {};
  const crowdPct = num(bt.shortCrowdPct);
  const moveItem = Array.isArray(bt.items) ? bt.items[2] : null;
  const moveVal = parseFirstNum(moveItem?.value);
  let basisScore = 10;
  if (crowdPct !== null) basisScore += crowdPct >= 95 ? 30 : crowdPct >= 80 ? 18 : 5;
  if (sofrIorb !== null) basisScore += sofrIorb >= 6 ? 25 : sofrIorb >= 3 ? 15 : 0;
  if (y10 !== null && y10 >= 4.8) basisScore += 12;
  if (moveVal !== null) basisScore += moveVal >= 105 ? 30 : moveVal >= 95 ? 16 : 0;
  basisScore = clamp(basisScore, 0, 100);
  const basisStatus = basisScore >= 75 ? 'hit' : basisScore >= 50 ? 'warn' : 'ok';

  // 链 2：波动率负溢价 / Gamma 脆弱暗雷（Negative VRP）
  const vix = num(vol?.spot?.['^VIX']?.price);
  const vvix = num(vol?.spot?.['^VVIX']?.price);
  const ratio3m = num(vol?.term?.ratio3m);
  const vrpQqq = num(vol?.verdict?.vrpQqq);
  const tqqqVol30 = num(m5?.market?.tqqq?.vol30);
  let vrpScore = 10;
  if (vrpQqq !== null) {
    if (vrpQqq <= -6) vrpScore += 55;
    else if (vrpQqq <= -3) vrpScore += 35;
    else if (vrpQqq < 0) vrpScore += 15;
  }
  if (tqqqVol30 !== null && tqqqVol30 >= 90) vrpScore += 22;
  if (ratio3m !== null && ratio3m >= 0.98) vrpScore += 25;
  if (vvix !== null && vvix >= 105) vrpScore += 15;
  vrpScore = clamp(vrpScore, 0, 100);
  const vrpStatus = vrpScore >= 70 ? 'hit' : vrpScore >= 40 ? 'warn' : 'ok';

  // 链 3：资金管道堵点 & CCC 尾部信用分化链
  let pipeScore = 10;
  if (sofrIorb !== null) pipeScore += sofrIorb >= 6 ? 28 : sofrIorb >= 3 ? 20 : 0;
  if (sofrEffr !== null && sofrEffr >= 4) pipeScore += 14;
  if (cccOas !== null && cccOas >= 12.5) pipeScore += 22;
  else if (cccOas !== null && cccOas >= 10.5) pipeScore += 12;
  if (hyOas !== null && hyOas >= 420) pipeScore += 30;
  if (wresbal !== null && wresbal < 2900) pipeScore += 22;
  pipeScore = clamp(pipeScore, 0, 100);
  const pipeStatus = pipeScore >= 75 ? 'hit' : pipeScore >= 45 ? 'warn' : 'ok';

  // 链 4：CTA 跨资产股债联动 & 美债轧空燃料
  const ctaItems = Array.isArray(cta?.items) ? cta.items : [];
  const zbScore = num(ctaItems.find((x) => x.symbol === 'ZB=F')?.trendScore);
  const nqScore = num(ctaItems.find((x) => x.symbol === 'NQ=F')?.trendScore);
  const esScore = num(ctaItems.find((x) => x.symbol === 'ES=F')?.trendScore);
  const bondMaxShort = zbScore !== null && zbScore <= -3;
  const eqSplit = nqScore !== null && esScore !== null && Math.sign(nqScore) !== Math.sign(esScore);
  let ctaScore = 20;
  if (bondMaxShort) ctaScore += 30;
  if (eqSplit) ctaScore += 15;
  if (num(cta?.summary?.avgTrendScore, 0) <= -1.2) ctaScore += 25;
  ctaScore = clamp(ctaScore, 0, 100);
  const ctaStatus = ctaScore >= 70 ? 'hit' : ctaScore >= 45 ? 'warn' : 'ok';

  // 链 5：美日套息 × 境内 ETF 高溢价双杀链
  const etfs = Array.isArray(etfRaw?.etfs) ? etfRaw.etfs : [];
  const premOf = (code) => {
    const e = etfs.find((x) => String(x.code) === code);
    return e ? num(e.premiumPct, num(e.navPremiumPct)) : null;
  };
  const p100 = premOf('513100');
  const p300 = premOf('513300');
  const p509 = premOf('159509');
  const maxCorePrem = Math.max(p100 ?? 0, p300 ?? 0);
  const c2y = num(carry2y?.latest);
  const c2yChg = num(carry2y?.change);
  let carryScore = 10;
  if (maxCorePrem >= 18) carryScore += 45;
  else if (maxCorePrem >= 14) carryScore += 25;
  if (p509 !== null && p509 >= 25) carryScore += 20;
  if (c2yChg !== null && c2yChg <= -15) carryScore += 25; // 美日利差骤缩诱发套息平仓
  else if (c2y !== null && c2y < 220) carryScore += 15;
  carryScore = clamp(carryScore, 0, 100);
  const carryStatus = carryScore >= 70 ? 'hit' : carryScore >= 45 ? 'warn' : 'ok';

  return [
    {
      id: 'chain_vrp_shadow',
      name: '波动率负溢价暗雷（表面低 VIX vs 真实高波动）',
      tag: 'Vol / Gamma',
      score: vrpScore,
      status: vrpStatus,
      reading: `VIX ${vix ?? '--'} · VRP(QQQ) ${vrpQqq ?? '--'} · TQQQ RV30 ${tqqqVol30 ?? '--'}%`,
      mechanism: vrpQqq !== null && vrpQqq <= -5
        ? '表面 VIX 低位让人放松警惕，但 QQQ 实际波动远超期权隐含波动（深度负 VRP），做市商与期权卖方持续承压，极易诱发「低波突然跳空」二次急跌。'
        : '隐含波动与实际波动基本匹配，暂未出现期权定价失真。',
      triggerWatch: '关注 VIX 突破 20 或 VIX/VIX3M 站上 1.0（期限倒挂确认踩踏）',
      navHref: '/vol#volVerdictCard',
      lineageAssetId: 'std.vol.snapshot',
    },
    {
      id: 'chain_basis_unwind',
      name: '美债基差套利踩踏链（拥挤度 × MOVE × 回购）',
      tag: 'Rates / Repo',
      score: basisScore,
      status: basisStatus,
      reading: `空头拥挤 ${crowdPct ?? '--'}% · MOVE ${moveVal ?? '--'} · SOFR-IORB ${fmtSigned(sofrIorb, 'bp', 0)} · 10Y ${y10 ?? '--'}%`,
      mechanism: (crowdPct >= 90 && (moveVal === null || moveVal < 100))
        ? '对冲基金 10Y 美债期货净空头处于历史极值，但当前 MOVE 尚可控，属「高度拥挤但未踩踏」；一旦回购价差继续跳涨或 MOVE 破 105，将触发跨资产强平波及 QQQ。'
        : '美债基差压力进入高位警戒，需严防去杠杆外溢。',
      triggerWatch: '硬红线：MOVE ≥ 105 且 SOFR-IORB ≥ +8bp；反向燃料：通胀转弱触发美债空头暴涨回补',
      navHref: '/liquidity#buybacks',
      lineageAssetId: 'std.macro.buybacks',
    },
    {
      id: 'chain_liquidity_ccc',
      name: '资金管道堵点 & CCC 尾部信用分化链',
      tag: 'Credit / Pipe',
      score: pipeScore,
      status: pipeStatus,
      reading: `净流周变 ${fmtSigned(netLiqChg, 'B', 1)} · SOFR-EFFR ${fmtSigned(sofrEffr, 'bp', 0)} · HY ${hyOas ?? '--'}bp / CCC ${cccOas ?? '--'}%`,
      mechanism: (sofrIorb >= 3 && cccOas >= 12)
        ? '总量虽在放水，但回购资金价格偏紧（水滞留货币市场）；同时主流 HY 虽稳（355bp），但尾部 CCC 垃圾债利差高企（>13%），说明机构已在悄悄撤离高风险久期尾部。'
        : '货币市场与高低评级信用传导总体通畅。',
      triggerWatch: '若 HY OAS 突破 420bp 或银行准备金跌破 $2.9T，则从「管道偏紧」升级为「信用危机」',
      navHref: '/liquidity#liqCredit',
      lineageAssetId: 'std.macro.liquidity',
    },
    {
      id: 'chain_carry_etf_squeeze',
      name: '美日套息 × 境内 ETF 高溢价双杀链',
      tag: 'FX / Onshore',
      score: carryScore,
      status: carryStatus,
      reading: `美日2Y ${c2y ?? '--'}bp(${fmtSigned(c2yChg, 'bp', 0)}) · 513100 +${p100 ?? '--'}% · 513300 +${p300 ?? '--'}% · 159509 +${p509 ?? '--'}%`,
      mechanism: maxCorePrem >= 18
        ? '美日利差暂未收窄（未触发日元套息踩踏），但 A 股场内纳指 ETF 溢价已顶至 18%–40% 历史高压区；一旦美股回调 5% 叠加场内杀溢价，将发生「净值+溢价」双倍放大杀伤。'
        : '套息利差与场内溢价均处于温和区间，双杀风险较低。',
      triggerWatch: '警惕美日 2Y 利差单周骤缩 ≥ 20bp 或场内溢价破 20% 后遇大阴线杀溢价',
      navHref: '/etf#etfKillCard',
      lineageAssetId: 'std.etf.nasdaq_core',
    },
    {
      id: 'chain_cta_squeeze_fuel',
      name: 'CTA 跨资产仓位 & 美债轧空双向燃料链',
      tag: 'CTA / Squeeze',
      score: ctaScore,
      status: ctaStatus,
      reading: `ZB美债 ${zbScore ?? '--'} · NQ ${nqScore ?? '--'} · ES ${esScore ?? '--'} · 均值 ${cta?.summary?.avgTrendScore ?? '--'}`,
      mechanism: bondMaxShort
        ? 'CTA 30Y 美债已打满空头（-3）且与权益信号分化：短期压制估值，但也积累了极厚「反向轧空燃料」——只要下一份通胀/就业转弱，美债 CTA 空头回补将直接推升 QQQ 暴力估值修复。'
        : 'CTA 跨资产动量分布相对均衡，未达单边极端拥挤。',
      triggerWatch: '10Y 美债跌破 4.75% 将触发美债 CTA 回补，成为 QQQ 站稳 MA200 的最强助推器',
      navHref: '/flows#ctaVerdict',
      lineageAssetId: 'derived.cta',
    },
  ];
}

/* ==================== 3. 机构级多策略统一仓位合成器 ==================== */

function buildCioAllocation({ world, radar, m5, q3, etfRaw, macroRegime, contagionChains }) {
  const s = world?.coreSignals || {};
  const radarScore = num(radar?.totalScore, 0);

  // 1) 多策略原始仓位读数
  const m5Beta = num(s.m5_tier?.qqqBeta, 1.0);
  const q3AvgPct = num(s.qqq_top3?.avgExposurePct, 100);
  const q3Beta = r2(q3AvgPct / 100);
  const ctaSignal = s.cta_trend?.signal || 'neutral';
  const ctaBeta = ctaSignal === 'bullish' ? 1.15 : ctaSignal === 'bearish' ? 0.65 : 0.90;

  const baseBeta = r2(0.45 * m5Beta + 0.35 * q3Beta + 0.20 * ctaBeta);

  // 2) 华尔街经典 Volatility Targeting（目标年化波动率 22% / QQQ 实际 30d 波动率）
  const qqqVol30 = num(radar?.snapshotSummary?.qqqVol30) || (num(m5?.market?.tqqq?.vol30) ? r1(num(m5.market.tqqq.vol30) / 3) : null);
  const targetVolPct = 22;
  const volTargetScalar = qqqVol30 ? r2(clamp(targetVolPct / qqqVol30, 0.55, 1.15)) : 1.0;

  // 3) 撤退雷达杠杆硬帽（纪律高于一切）
  const radarCap = radarScore >= 75 ? 0.70 : radarScore >= 60 ? 1.00 : radarScore >= 35 ? 1.15 : 1.50;
  const radarCapLabel = radarScore >= 75 ? '黑灯对冲帽 ≤0.70x' : radarScore >= 60 ? '红灯清融帽 ≤1.00x（零融资）' : radarScore >= 35 ? '橙灯压融帽 ≤1.15x' : '绿灯进攻帽 ≤1.50x';

  // 4) 暗线高危扣减（有 P0/高危暗线时进一步约束波动弹性）
  const highStressCount = contagionChains.filter((c) => c.status === 'hit').length;
  const volAdjusted = r2(baseBeta * volTargetScalar);
  const targetUsBeta = r2(clamp(Math.min(radarCap, Math.max(0.60, volAdjusted)), 0.50, 1.50));
  const leverageAllowed = r2(Math.max(0, targetUsBeta - 1.0));
  const floorBeta = radarScore >= 75 ? 0.70 : 1.00;
  // 遵循「绝不卖 1x 底仓（黑灯才减仓/对冲）」纪律，展示「波动率参考弹性」与「最终纪律净敞口」
  const recommendedUsBeta = radarScore >= 60 && radarScore < 75 ? 1.00 : targetUsBeta;

  // 5) 境内 A 股三 ETF 独立操作建议（美股与 A 股场内解耦）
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

/* ==================== 4. 双向翻转触发器 & 双杀压力测试矩阵 ==================== */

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

  // 场内 ETF 变动近似公式：(1 + qqqChg) * (1 + newPrem) / (1 + oldPrem) - 1
  function simEtfChgPct(qqqPct, oldPremPct, premDeltaPp) {
    const newPrem = Math.max(-2, oldPremPct + premDeltaPp);
    const ratio = (1 + qqqPct / 100) * ((1 + newPrem / 100) / (1 + oldPremPct / 100)) - 1;
    return r1(ratio * 100);
  }

  const stressMatrix = [
    {
      id: 'bull_squeeze',
      name: '美债轧空 + 站稳 MA200',
      catalyst: '通胀/就业转弱 → 10Y 跌破 4.75% 引发 260 万张美债空头回补',
      prob: '25%',
      tone: 'ok',
      qqqPct: 6.0,
      margin13xPct: r1(6.0 * 1.3),
      etf513100Pct: simEtfChgPct(6.0, p100, -1.0),
      etf513300Pct: simEtfChgPct(6.0, p300, -0.5),
      etf159509Pct: simEtfChgPct(6.0, p509, -3.0),
      note: '溢价已高，主升时场内易跑输美股（溢价小幅收敛）',
    },
    {
      id: 'range_chop',
      name: '高利率拉锯 · 区间震荡',
      catalyst: `10Y 维持 4.8%–5.1%，QQQ 在 MA20($${ma20.toFixed(0)})–MA200($${ma200.toFixed(0)}) 间磨底`,
      prob: '40%',
      tone: 'warn',
      qqqPct: -1.5,
      margin13xPct: r1(-1.5 * 1.3 - 0.3),
      etf513100Pct: simEtfChgPct(-1.5, p100, -2.5),
      etf513300Pct: simEtfChgPct(-1.5, p300, -2.0),
      etf159509Pct: simEtfChgPct(-1.5, p509, -5.0),
      note: '震荡磨耗融资利息 + 场内高溢价缓慢阴跌',
    },
    {
      id: 'rate_cap_pullback',
      name: '高实利杀估值 · 跌破 MA20',
      catalyst: `10Y 冲破 5.25% 或 SOXX 破位，QQQ 回踩 $${(ma20 * 0.96).toFixed(0)}`,
      prob: '25%',
      tone: 'hit',
      qqqPct: -6.0,
      margin13xPct: r1(-6.0 * 1.3),
      etf513100Pct: simEtfChgPct(-6.0, p100, -5.0),
      etf513300Pct: simEtfChgPct(-6.0, p300, -4.5),
      etf159509Pct: simEtfChgPct(-6.0, p509, -10.0),
      note: '典型「净值+溢价双杀」，高溢价标的回撤接近两倍美股！',
    },
    {
      id: 'basis_vol_shock',
      name: '基差/负 VRP 尾部冲击',
      catalyst: 'MOVE > 105 + VIX/3M 倒挂 > 1.0 + 场内踩踏杀溢价',
      prob: '10%',
      tone: 'hit',
      qqqPct: -12.0,
      margin13xPct: r1(-12.0 * 1.35),
      etf513100Pct: simEtfChgPct(-12.0, p100, -9.0),
      etf513300Pct: simEtfChgPct(-12.0, p300, -8.0),
      etf159509Pct: simEtfChgPct(-12.0, p509, -16.0),
      note: '高杠杆 + 高溢价最致命情景，正是当前清零融资的核心意义',
    },
  ];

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
    stressMatrix,
    baseline: {
      qqqClose: r2(qqqClose),
      ma200: r2(ma200),
      ma20: r2(ma20),
      prem513100: r2(p100),
      prem513300: r2(p300),
      prem159509: r2(p509),
    },
  };
}

/* ==================== 主入口 ==================== */

function buildCioDesk({ world, radar, liq, fed, bb, vol, comm, cta, etfRaw, m5, q3, barsMap } = {}) {
  const macroRegime = buildMacroRegime({ liq, fed, comm, world });
  const contagionChains = buildContagionChains({ liq, bb, vol, cta, etfRaw, m5 });
  const cioAllocation = buildCioAllocation({ world, radar, m5, q3, etfRaw, macroRegime, contagionChains });
  const scenarioPlaybook = buildScenarioPlaybook({ radar, m5, q3, etfRaw, liq });
  const quantRadar = buildQuantRadar({ barsMap: barsMap || null });

  // 提取跨市场暗线中触发「警戒/高危」的隐蔽预警，供预警大脑统一归因
  const hiddenAlerts = contagionChains
    .filter((c) => c.status === 'hit')
    .map((c) => ({
      id: `mkt:cio:${c.id}`,
      track: 'market',
      line: 'macro',
      severity: c.score >= 80 ? 'P0' : 'P1',
      title: `华尔街跨市场暗线预警：${c.name}（压力 ${c.score}/100）`,
      summary: c.mechanism,
      score: c.score,
      threshold: c.triggerWatch,
      evidenceChain: [
        {
          step: 1,
          stage: c.tag,
          assetId: c.lineageAssetId,
          metric: c.name,
          value: c.reading,
          rule: `压力分 ${c.score}/100`,
          status: 'hit',
          contribution: '跨资产暗线主因',
          navHref: c.navHref,
        },
        {
          step: 2,
          stage: '宏观政体背景',
          assetId: 'std.macro.liquidity',
          metric: macroRegime.name,
          value: macroRegime.decomposition.driverNote,
          rule: `增长 ${macroRegime.growthScore} / 利率压 ${macroRegime.ratePressureScore}`,
          status: macroRegime.status,
          contribution: '背景约束',
          navHref: '/liquidity#liqCurve',
        },
      ],
      counterEvidence: [
        `当前统一配仓引擎已自动约束美股目标敞口至 ${cioAllocation.recommendedUsBeta.toFixed(2)}x（Vol-Target 参考 ${cioAllocation.volTargetReferenceBeta.toFixed(2)}x）`,
      ],
      recommendedActions: [
        cioAllocation.usAccountDirective,
        c.triggerWatch,
      ],
      navHref: c.navHref,
      lineageAssetId: c.lineageAssetId,
    }));

  return {
    macroRegime,
    contagionChains,
    cioAllocation,
    scenarioPlaybook,
    quantRadar,
    hiddenAlerts: [...hiddenAlerts, ...(quantRadar.alerts || [])],
  };
}

module.exports = {
  buildCioDesk,
  buildMacroRegime,
  buildContagionChains,
  buildCioAllocation,
  buildScenarioPlaybook,
};
