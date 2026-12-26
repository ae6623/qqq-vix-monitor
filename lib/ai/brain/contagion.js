'use strict';

/**
 * 五大跨市场暗线危机传导雷达子模块（lib/ai/brain/contagion.js）
 */

const { num, clamp, findByKey, parseFirstNum, fmtSigned } = require('./shared');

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

  // 链 1：美债基差踩踏链
  const bt = bb?.basisTrade || {};
  const crowdPct = num(bt.shortCrowdPct);
  const moveVal = parseFirstNum((Array.isArray(bt.items) ? bt.items[2] : null)?.value);
  let basisScore = 10;
  if (crowdPct !== null) basisScore += crowdPct >= 95 ? 30 : crowdPct >= 80 ? 18 : 5;
  if (sofrIorb !== null) basisScore += sofrIorb >= 6 ? 25 : sofrIorb >= 3 ? 15 : 0;
  if (y10 !== null && y10 >= 4.8) basisScore += 12;
  if (moveVal !== null) basisScore += moveVal >= 105 ? 30 : moveVal >= 95 ? 16 : 0;
  basisScore = clamp(basisScore, 0, 100);
  const basisStatus = basisScore >= 75 ? 'hit' : basisScore >= 50 ? 'warn' : 'ok';

  // 链 2：波动率负溢价暗雷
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
  if (c2yChg !== null && c2yChg <= -15) carryScore += 25;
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

module.exports = { buildContagionChains };
