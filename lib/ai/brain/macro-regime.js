'use strict';

/**
 * 华尔街宏观政体四象限时钟子模块（lib/ai/brain/macro-regime.js）
 * 拆解 US10Y = TIPS 实际利率 + BEI 通胀预期，结合增长/信用/大宗判定 4 象限政体。
 */

const { num, clamp, findByKey } = require('./shared');

function buildMacroRegime({ liq, fed, comm, world }) {
  const curve = Array.isArray(liq?.curve) ? liq.curve : [];
  const credit = Array.isArray(liq?.credit) ? liq.credit : [];
  const rows = Array.isArray(liq?.rows) ? liq.rows : [];

  const y10 = num(findByKey(curve, 'y_10y')?.latest);
  const y2 = num(findByKey(curve, 'y_2y')?.latest);
  const y2s10s = num(findByKey(curve, 'y_2s10s')?.latest);
  const tips10 = num(findByKey(curve, 'tips_10y')?.latest);
  const bei10 = num(findByKey(curve, 'bei_10y')?.latest);
  const hyOas = num(findByKey(credit, 'hy_oas')?.latest);
  const cccOas = num(findByKey(credit, 'ccc_oas')?.latest);
  const igOas = num(findByKey(credit, 'ig_oas')?.latest);
  const netLiq = num(findByKey(rows, 'net')?.latest);
  const sofrIorb = num(findByKey(rows, 'sofr_iorb')?.latest);

  const sahmTriggered = !!(world?.coreSignals?.fed_policy?.sahmTriggered || fed?.verdict?.sahmTriggered);
  const sahmVal = num(world?.coreSignals?.fed_policy?.sahmValue ?? fed?.verdict?.sahm?.value);
  const commGrowth = (comm?.verdict?.indicators || []).find((i) => i.key === 'growth');
  const commEnergy = (comm?.verdict?.indicators || []).find((i) => i.key === 'energy');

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
  if (cccOas !== null && cccOas >= 12.5) growthScore -= 10;
  growthScore = clamp(Math.round(growthScore), -100, 100);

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

  let key, name, enName, status, qqqBias, playbook;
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

  return {
    key,
    name,
    enName,
    status,
    growthScore,
    ratePressureScore: ratePressure,
    qqqBias,
    playbook,
    decomposition: {
      us10y: y10, tips10y: tips10, bei10y: bei10, us2y: y2,
      spread2s10sBp: y2s10s, hyOasBp: hyOas, cccOasPct: cccOas, igOasBp: igOas,
      netLiqB: netLiq, sofrIorbBp: sofrIorb, sahmTriggered,
      driverNote: (tips10 !== null && bei10 !== null)
        ? (tips10 >= 2.4 && bei10 < 2.35
          ? `10Y(${y10 ?? '--'}%) = 实际利率 ${tips10}% + 通胀预期 ${bei10}%：压力主因来自高实际利率（紧缩/供债），而非失控通胀。`
          : `10Y(${y10 ?? '--'}%) = 实际利率 ${tips10}% + 通胀预期 ${bei10}%：通胀与实际利率共同定价长端折现率。`)
        : '名义/实际利率数据部分欠缺，沿用可用口径评估。',
    },
    quadrants: [
      { key: 'goldilocks', label: '金发姑娘', sub: '增长强 + 利率友好', active: key === 'goldilocks' },
      { key: 'reflation_cap', label: '高实利锁顶', sub: '增长韧性 + 高实利压估值', active: key === 'reflation_cap' },
      { key: 'stagflation', label: '滞胀双杀', sub: '增长弱 + 通胀/利率高', active: key === 'stagflation' },
      { key: 'deflation_crunch', label: '衰退出清', sub: '增长弱 + 信用收缩', active: key === 'deflation_crunch' },
    ],
  };
}

module.exports = { buildMacroRegime };
