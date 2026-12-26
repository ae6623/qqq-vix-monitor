'use strict';

const db = require('./db');
const config = require('./config');
const { curlGet, fetchFred } = require('./liquidity');
const { getDailyBars } = require('./data/market-hub');
const { getContract: getCftcContract } = require('./cftc');
const { getLocalSeries } = require('./local-history');
const { createSnapshotCache } = require('./kv-cache');
const { SOFR_IORB_BP, BOND_VOL } = require('./strategies/macro-thresholds');

const KV_KEY = 'buybacks';
const TTL_MS = 30 * 60 * 1000; // 30 分钟

// 美国财政部 Buybacks API 只读凭据（来自配置面板 / .env，不再硬编码）
function treasuryBuybackHeaders() {
  return {
    client_id: config.getConfig('TREASURY_API_CLIENT_ID'),
    client_secret: config.getConfig('TREASURY_API_CLIENT_SECRET'),
  };
}

function r2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function isLongEndBucket(bucket) {
  return /10Y|20Y|30Y/i.test(String(bucket || ''));
}

async function fetchBuybacksAll() {
  const fmt = (ms) => new Date(ms).toISOString().slice(0, 10);
  const begin = fmt(Date.now() - 730 * 86400000) + 'T00:00:00Z';
  const end = fmt(Date.now() + 30 * 86400000) + 'T23:59:59Z';
  const url = 'https://api.fiscal.treasury.gov/ap/exp/v1/marketable-securities/buybacks'
    + `?operationStartDTMBegin=${encodeURIComponent(begin)}&operationStartDTMEnd=${encodeURIComponent(end)}`;
  const text = await curlGet(url, { timeout: 25, headers: treasuryBuybackHeaders() });
  let arr;
  try {
    arr = JSON.parse(text);
  } catch {
    throw new Error('财政部 Buybacks 返回非 JSON');
  }
  if (!Array.isArray(arr) || !arr.length) throw new Error('财政部 Buybacks 无数据');
  return arr
    .filter((o) => o.operationStatus === 'Results' && o.totalParAmountAccepted != null)
    .sort((a, b) => (String(a.operationStartDTM) < String(b.operationStartDTM) ? 1 : -1));
}

function buildBuybacksVerdict(summary) {
  const dims = [];
  let score = 0;

  // 1. 近30日买回节奏
  const d30 = summary.last30dB || 0;
  const p30 = summary.prev30dB || 0;
  const diff30 = d30 - p30;
  let paceTone = 'warn';
  let paceConclusion = '平稳托底';
  if (d30 >= 12 || (d30 >= 8 && diff30 > 2)) {
    paceTone = 'up';
    paceConclusion = '放量买回 · 流动性友好';
    score += 1;
  } else if (d30 < 4) {
    paceTone = 'down';
    paceConclusion = '节奏偏慢 · 托底偏弱';
    score -= 1;
  }
  dims.push({
    name: '近30日买回节奏',
    value: `$${r2(d30)}B (${summary.last30dOps}次)`,
    tone: paceTone,
    conclusion: paceConclusion,
    detail: `前30日 $${r2(p30)}B（环比 ${diff30 >= 0 ? '+' : ''}${r2(diff30)}B）`,
  });

  // 2. 长端 10Y-30Y 托底占比（优先近 90 日滚动占比，无操作时回退全样本累计）
  const has90d = Number.isFinite(summary.last90dLongSharePct) && (summary.last90dOps || 0) > 0;
  const longShare = has90d ? summary.last90dLongSharePct : (summary.longEndSharePct || 0);
  let longTone = 'warn';
  let longConclusion = '长短端均衡';
  if (longShare >= 40) {
    longTone = 'up';
    longConclusion = '重点呵护长端久期';
    score += 1;
  } else if (longShare < 20) {
    longTone = 'down';
    longConclusion = '长端占比偏低';
    score -= 1;
  }
  dims.push({
    name: '长端(10Y–30Y)占比',
    value: `${r2(longShare)}%`,
    tone: longTone,
    conclusion: longConclusion,
    detail: has90d
      ? `近90日长端 $${r2(summary.last90dLongB)}B / $${r2(summary.last90dB)}B（2年累计 ${r2(summary.longEndSharePct)}%）`
      : `累计长端买回 $${r2(summary.longEndB)}B / 总计 $${r2(summary.totalAcceptedB)}B`,
  });

  // 3. 一级交易商抛压 (Offer-to-Max)
  const otm = summary.avgOfferToMax;
  const fill = summary.avgFillPct;
  let otmTone = 'warn';
  let otmConclusion = '供需均衡';
  if (otm != null) {
    if (otm >= 4.0) {
      otmTone = 'down';
      otmConclusion = '交易商抛压偏重';
      score -= 1;
    } else if (otm <= 2.5) {
      otmTone = 'up';
      otmConclusion = '抛压温和 · 筹码稳定';
      score += 1;
    }
  }
  dims.push({
    name: '一级交易商抛压',
    value: otm != null ? `${r2(otm)}×` : '—',
    tone: otmTone,
    conclusion: otmConclusion,
    detail: `近10次均 Offer/Max，平均成交率 ${fill != null ? r2(fill) + '%' : '—'}`,
  });

  // 4. 长端利率与纳指反馈
  const d30bp = summary.dgs30?.d20bp;
  const q20 = summary.qqq?.d20pct;
  let rateTone = 'warn';
  let rateConclusion = '利率与纳指震荡';
  if (d30bp != null) {
    if (d30bp <= -10) {
      rateTone = 'up';
      rateConclusion = '30Y利率下行 · 利好纳指';
      score += 1;
    } else if (d30bp >= 15) {
      rateTone = 'down';
      rateConclusion = '30Y利率上行 · 压制估值';
      score -= 1;
    }
  }
  dims.push({
    name: '长端利率与纳指反馈',
    value: summary.dgs30?.latest != null ? `30Y ${r2(summary.dgs30.latest)}%` : '—',
    tone: rateTone,
    conclusion: rateConclusion,
    detail: `30Y 20日 ${d30bp != null ? (d30bp >= 0 ? '+' : '') + Math.round(d30bp) + 'bp' : '—'} · QQQ 20日 ${q20 != null ? (q20 >= 0 ? '+' : '') + r2(q20) + '%' : '—'}`,
  });

  let label = '中性托底 · 观察长端';
  let tone = 'warn';
  if (score >= 2) {
    label = '积极托底 · 利好长端与纳指';
    tone = 'up';
  } else if (score <= -2) {
    label = '抛压偏重 · 警惕长端利率';
    tone = 'down';
  }

  return {
    label,
    tone,
    score,
    summary: `财政部近30日买回 $${r2(d30)}B（${summary.last30dOps}次），长端(10Y–30Y)累计占比 ${r2(longShare)}%，近10次一级交易商平均报价倍数 ${otm != null ? r2(otm) + '×' : '—'}。`,
    dims,
  };
}

async function collect() {
  const errors = [];
  const [rawOps, dgs10Res, dgs30Res, qqqRes] = await Promise.all([
    fetchBuybacksAll().catch((e) => { errors.push(`Buybacks: ${e.message}`); return null; }),
    fetchFred('DGS10').catch((e) => { errors.push(`DGS10: ${e.message}`); return null; }),
    fetchFred('DGS30').catch((e) => { errors.push(`DGS30: ${e.message}`); return null; }),
    getDailyBars('QQQ', { minRows: 60, range: '2y' }).then((r) => r.rows).catch((e) => { errors.push(`QQQ: ${e.message}`); return null; }),
  ]);

  if (!rawOps || !rawOps.length) {
    throw new Error('财政部 Buybacks 数据采集失败: ' + errors.join('; '));
  }

  const nowMs = Date.now();
  const ms30d = 30 * 86400000;

  let totalAcceptedB = 0;
  let liqSupportB = 0;
  let liqSupportOps = 0;
  let cashMgmtB = 0;
  let cashMgmtOps = 0;
  let longEndB = 0;
  let last30dB = 0;
  let last30dOps = 0;
  let prev30dB = 0;
  let last90dB = 0;
  let last90dLongB = 0;
  let last90dOps = 0;

  const bucketMap = new Map();
  const byDate = new Map();

  const normalized = rawOps.map((o) => {
    const date = String(o.operationStartDTM || '').slice(0, 10);
    const ts = Date.parse(o.operationStartDTM || date);
    const acceptedB = (Number(o.totalParAmountAccepted) || 0) / 1e9;
    const offeredB = (Number(o.totalParAmountOffered) || 0) / 1e9;
    const maxB = (Number(o.maxParAmountRedeemed) || 0) / 1e9;
    const fillPct = maxB > 0 ? (acceptedB / maxB) * 100 : null;
    const offerToMax = maxB > 0 ? offeredB / maxB : null;
    const type = String(o.operationType || 'Other');
    const securityType = String(o.securityType || 'Nominal Coupons');
    const bucket = String(o.maturityBucket || 'Other');
    const isLongEnd = isLongEndBucket(bucket);

    totalAcceptedB += acceptedB;
    if (/Liquidity/i.test(type)) {
      liqSupportB += acceptedB;
      liqSupportOps += 1;
    } else if (/Cash/i.test(type)) {
      cashMgmtB += acceptedB;
      cashMgmtOps += 1;
    }
    if (isLongEnd) longEndB += acceptedB;

    if (Number.isFinite(ts)) {
      const age = nowMs - ts;
      if (age >= 0 && age <= ms30d) {
        last30dB += acceptedB;
        last30dOps += 1;
      } else if (age > ms30d && age <= 2 * ms30d) {
        prev30dB += acceptedB;
      }
      if (age >= 0 && age <= 3 * ms30d) {
        last90dB += acceptedB;
        last90dOps += 1;
        if (isLongEnd) last90dLongB += acceptedB;
      }
    }

    // 按日期聚合用于累计曲线
    if (date) {
      byDate.set(date, (byDate.get(date) || 0) + acceptedB);
    }

    // 按期限桶聚合
    const bKey = `${bucket}__${securityType}`;
    if (!bucketMap.has(bKey)) {
      bucketMap.set(bKey, {
        bucket,
        securityType,
        isLongEnd,
        ops: 0,
        totalB: 0,
        fillSum: 0,
        fillCnt: 0,
        otmSum: 0,
        otmCnt: 0,
      });
    }
    const b = bucketMap.get(bKey);
    b.ops += 1;
    b.totalB += acceptedB;
    if (fillPct != null) { b.fillSum += fillPct; b.fillCnt += 1; }
    if (offerToMax != null) { b.otmSum += offerToMax; b.otmCnt += 1; }

    return {
      date,
      type,
      securityType,
      bucket,
      isLongEnd,
      maxB: r2(maxB),
      offeredB: r2(offeredB),
      acceptedB: r2(acceptedB),
      fillPct: fillPct != null ? r2(fillPct) : null,
      offerToMax: offerToMax != null ? r2(offerToMax) : null,
      issuesAccepted: Number(o.numberIssuesAccepted) || 0,
      issuesEligible: Number(o.numberIssuesEligible) || 0,
    };
  });

  // 近10次操作均值
  const recent10 = normalized.slice(0, 10);
  const fills = recent10.map((x) => x.fillPct).filter((x) => x != null);
  const otms = recent10.map((x) => x.offerToMax).filter((x) => x != null);
  const avgFillPct = fills.length ? fills.reduce((a, b) => a + b, 0) / fills.length : null;
  const avgOfferToMax = otms.length ? otms.reduce((a, b) => a + b, 0) / otms.length : null;

  // 累计买回序列（按日期升序）
  const sortedDates = [...byDate.keys()].sort();
  let running = 0;
  const cumHist = sortedDates.map((d) => {
    running += byDate.get(d);
    return { d, v: r2(running) };
  });

  // 按日 / 月 / 年聚合（用于同比 YoY & 环比 MoM 对比图 + 长端占比走势 + Offer/Max 走势）
  const aggBy = (keyFn) => {
    const m = new Map();
    for (const o of normalized) {
      if (!o.date) continue;
      const k = keyFn(o.date);
      if (!m.has(k)) m.set(k, { key: k, totalB: 0, longB: 0, ops: 0, otmSum: 0, otmCnt: 0, fillSum: 0, fillCnt: 0 });
      const row = m.get(k);
      row.totalB += o.acceptedB || 0;
      if (o.isLongEnd) row.longB += o.acceptedB || 0;
      row.ops += 1;
      if (o.offerToMax != null) { row.otmSum += o.offerToMax; row.otmCnt += 1; }
      if (o.fillPct != null) { row.fillSum += o.fillPct; row.fillCnt += 1; }
    }
    return [...m.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  };

  const pctDiff = (cur, prev) => (prev && prev > 0 ? r2(((cur - prev) / prev) * 100) : null);

  const dailyRaw = aggBy((d) => d);
  const dailyTs = dailyRaw.map((x) => Date.parse(x.key + 'T00:00:00Z'));
  const daily = dailyRaw.map((row, i) => {
    const prev = i > 0 ? dailyRaw[i - 1] : null;
    // 找去年同期 ±20 天内最近的一次操作日计算按日同比 YoY
    const targetTs = dailyTs[i] - 365 * 86400000;
    let bestIdx = -1, bestDiff = 21 * 86400000;
    for (let j = 0; j < i; j++) {
      const diff = Math.abs(dailyTs[j] - targetTs);
      if (diff < bestDiff) { bestDiff = diff; bestIdx = j; }
    }
    const yoyRow = bestIdx >= 0 ? dailyRaw[bestIdx] : null;
    return {
      key: row.key,
      totalB: r2(row.totalB),
      longB: r2(row.longB),
      longPct: row.totalB > 0 ? r2((row.longB / row.totalB) * 100) : 0,
      avgOtm: row.otmCnt ? r2(row.otmSum / row.otmCnt) : null,
      avgFill: row.fillCnt ? r2(row.fillSum / row.fillCnt) : null,
      ops: row.ops,
      momPct: prev ? pctDiff(row.totalB, prev.totalB) : null,
      yoyPct: yoyRow ? pctDiff(row.totalB, yoyRow.totalB) : null,
    };
  });

  const monthlyRaw = aggBy((d) => d.slice(0, 7));
  const monthMap = new Map(monthlyRaw.map((x) => [x.key, x]));
  const monthly = monthlyRaw.map((row, i) => {
    const prev = i > 0 ? monthlyRaw[i - 1] : null;
    const [y, mo] = row.key.split('-');
    const yoyRow = monthMap.get(`${Number(y) - 1}-${mo}`);
    return {
      key: row.key,
      totalB: r2(row.totalB),
      longB: r2(row.longB),
      longPct: row.totalB > 0 ? r2((row.longB / row.totalB) * 100) : 0,
      avgOtm: row.otmCnt ? r2(row.otmSum / row.otmCnt) : null,
      avgFill: row.fillCnt ? r2(row.fillSum / row.fillCnt) : null,
      ops: row.ops,
      momPct: prev ? pctDiff(row.totalB, prev.totalB) : null,
      yoyPct: yoyRow ? pctDiff(row.totalB, yoyRow.totalB) : null,
    };
  });

  const yearlyRaw = aggBy((d) => d.slice(0, 4));
  const yearly = yearlyRaw.map((row, i) => {
    const prev = i > 0 ? yearlyRaw[i - 1] : null;
    const yoy = prev ? pctDiff(row.totalB, prev.totalB) : null;
    return {
      key: row.key,
      totalB: r2(row.totalB),
      longB: r2(row.longB),
      longPct: row.totalB > 0 ? r2((row.longB / row.totalB) * 100) : 0,
      avgOtm: row.otmCnt ? r2(row.otmSum / row.otmCnt) : null,
      avgFill: row.fillCnt ? r2(row.fillSum / row.fillCnt) : null,
      ops: row.ops,
      momPct: yoy,
      yoyPct: yoy,
    };
  });

  const periodic = { daily, monthly, yearly };

  // 期限桶分布表
  const buckets = [...bucketMap.values()]
    .map((b) => ({
      bucket: b.bucket,
      securityType: b.securityType,
      isLongEnd: b.isLongEnd,
      ops: b.ops,
      totalB: r2(b.totalB),
      sharePct: totalAcceptedB > 0 ? r2((b.totalB / totalAcceptedB) * 100) : 0,
      avgFillPct: b.fillCnt ? r2(b.fillSum / b.fillCnt) : null,
      avgOfferToMax: b.otmCnt ? r2(b.otmSum / b.otmCnt) : null,
    }))
    .sort((a, b) => b.totalB - a.totalB);

  // FRED DGS10 & DGS30 20日变化
  const parseFredStat = (arr) => {
    if (!Array.isArray(arr) || !arr.length) return null;
    const latest = arr[arr.length - 1];
    const prev20 = arr[Math.max(0, arr.length - 21)];
    return {
      latest: r2(latest.value),
      date: latest.date,
      d20bp: prev20 ? Math.round((latest.value - prev20.value) * 100) : null,
    };
  };

  const qqqHist = Array.isArray(qqqRes)
    ? qqqRes.map((b) => ({ d: b.date, v: r2(b.close) })).filter((b) => b.d && b.v != null)
    : [];
  let qqqStat = null;
  if (qqqHist.length >= 2) {
    const last = qqqHist[qqqHist.length - 1];
    const prev20 = qqqHist[Math.max(0, qqqHist.length - 21)];
    qqqStat = {
      latest: last.v,
      date: last.d,
      d20pct: prev20 && prev20.v > 0 ? r2(((last.v - prev20.v) / prev20.v) * 100) : null,
    };
  }

  const summary = {
    totalAcceptedB: r2(totalAcceptedB),
    totalOps: normalized.length,
    liqSupportB: r2(liqSupportB),
    liqSupportOps,
    cashMgmtB: r2(cashMgmtB),
    cashMgmtOps,
    longEndB: r2(longEndB),
    longEndSharePct: totalAcceptedB > 0 ? r2((longEndB / totalAcceptedB) * 100) : 0,
    last90dB: r2(last90dB),
    last90dLongB: r2(last90dLongB),
    last90dOps,
    last90dLongSharePct: last90dB > 0 ? r2((last90dLongB / last90dB) * 100) : null,
    last30dB: r2(last30dB),
    last30dOps,
    prev30dB: r2(prev30dB),
    avgFillPct: avgFillPct != null ? r2(avgFillPct) : null,
    avgOfferToMax: avgOfferToMax != null ? r2(avgOfferToMax) : null,
    latestDate: normalized[0]?.date || null,
    dgs10: parseFredStat(dgs10Res),
    dgs30: parseFredStat(dgs30Res),
    qqq: qqqStat,
  };

  // 美债基差套利 (Basis Trade) 对 QQQ 影响
  const instSnap = db.kvGet('institutional')?.value;
  const liqSnap = db.kvGet('liquidity')?.value;
  const allLiqRows = [].concat(
    liqSnap?.rows || [], liqSnap?.cross || [], liqSnap?.fiscal || [],
    liqSnap?.curve || [], liqSnap?.sovereign || [], liqSnap?.credit || [],
    liqSnap?.corpCds || [], liqSnap?.carry || [],
  );
  const findLiq = (key, re) => allLiqRows.find((r) => r && (r.key === key || re.test(String(r.name || ''))));

  // CFTC 10Y 净头寸：优先读取 5 年 cftc-speculative 缓存（含 OI 归一化），其次官方年度 ZIP，最后机构页缓存
  let levNetK = null;        // 千手（负数=净空头）
  let netPct = null;         // 净头寸升序分位（越低=越偏空）
  let shortCrowdPct = null;  // 空头拥挤度分位（越高=净空头越极端，100 - netPct 同向）
  let netPctOi = null;       // 净头寸占未平仓量 %
  let pctWindowLabel = '1Y';
  let tyAsOf = null;
  let tySource = '';
  const cftcErr = [];
  let tyRows = null;

  const specSnap = db.kvGet('cftc-speculative-v1')?.value;
  const specUst = (specSnap?.items || []).find((it) => it && it.id === 'ust10y' && Number.isFinite(Number(it.net)));
  if (specUst && specUst.pct5y && Number.isFinite(Number(specUst.pct5y.net))) {
    levNetK = r2(Number(specUst.net) / 1000);
    netPct = Math.round(Number(specUst.pct5y.net));
    shortCrowdPct = Math.max(0, Math.min(100, 100 - netPct));
    const lastHist = Array.isArray(specUst.hist52) && specUst.hist52.length ? specUst.hist52[specUst.hist52.length - 1] : null;
    if (lastHist && Number(lastHist.oi) > 0) netPctOi = r2((Number(specUst.net) / Number(lastHist.oi)) * 100);
    pctWindowLabel = '5Y';
    tyAsOf = specSnap.asOf || (lastHist && lastHist.d) || null;
    tySource = `CFTC 5Y TFF · ${tyAsOf || '--'}`;
  } else {
    try {
      tyRows = await getCftcContract('043602');
    } catch (e) {
      cftcErr.push(String(e.message || e));
    }
    if (Array.isArray(tyRows) && tyRows.length >= 2) {
      const lfVals = tyRows.map((r) => r.lfLong - r.lfShort);
      const lastRow = tyRows[tyRows.length - 1];
      const lastLf = lfVals[lfVals.length - 1];
      levNetK = r2(lastLf / 1000);
      netPct = Math.round((lfVals.filter((v) => v <= lastLf).length / lfVals.length) * 100);
      // 关键修正：空头拥挤度 = 历史净头寸 ≥ 当前值（即不如当前空）的占比，净空头创极值时趋近 100%
      shortCrowdPct = Math.round((lfVals.filter((v) => v >= lastLf).length / lfVals.length) * 100);
      if (Number(lastRow.oi) > 0) netPctOi = r2((lastLf / Number(lastRow.oi)) * 100);
      pctWindowLabel = '1Y';
      tyAsOf = lastRow.d;
      tySource = `CFTC 官方 TFF · ${tyAsOf}`;
    } else {
      const instCot = (instSnap?.cot || []).find(
        (c) => c.code === '043602' || c.key === 'ZN_COT' || /10Y|美债/i.test(c.label || c.name || '')
      );
      if (instCot) {
        if (instCot.lfNet != null) levNetK = r2(instCot.lfNet / 1000);
        const rawPct = instCot.lfPct1y ?? instCot.levPct ?? null;
        if (rawPct != null && Number.isFinite(Number(rawPct))) {
          netPct = Math.round(Number(rawPct));
          shortCrowdPct = Math.max(0, Math.min(100, 100 - netPct));
        }
        if (Number(instCot.oi) > 0 && instCot.lfNet != null) netPctOi = r2((instCot.lfNet / Number(instCot.oi)) * 100);
        tyAsOf = instCot.asOf || null;
        tySource = '机构页缓存';
      } else if (cftcErr.length) {
        errors.push(`CFTC 10Y: ${cftcErr.join('; ')}`);
      }
    }
  }

  // MOVE：流动性快照 credit 分组优先，缺失时 CNBC 现货报价兜底
  const moveRow = findLiq('move', /MOVE/i);
  let moveVal = moveRow?.latest ?? null;
  let moveSrc = moveVal != null ? '流动性页缓存' : '';
  if (moveVal == null) {
    try {
      const url = 'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=.MOVE&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1';
      const txt = await curlGet(url, { timeout: 15, headers: { Accept: 'application/json' } });
      const j = JSON.parse(txt);
      const q = j?.FormattedQuoteResult?.FormattedQuote?.[0] || j?.FormattedQuoteResult?.FormattedQuote;
      const last = Number(q?.last);
      if (Number.isFinite(last) && last > 0) {
        moveVal = r2(last);
        moveSrc = 'CNBC 报价';
      }
    } catch { /* 保留空值，下面展示占位 */ }
  }

  // SOFR − IORB：流动性页 sofr_iorb 优先，缺失时现场拉 FRED 计算
  const sofrRow = findLiq('sofr_iorb', /SOFR.*IORB|IORB/i);
  let sofrBp = sofrRow?.latest ?? null;
  let sofrSrc = sofrBp != null ? '流动性页缓存' : '';
  if (sofrBp == null) {
    try {
      const [sofrArr, iorbArr] = await Promise.all([fetchFred('SOFR', 30), fetchFred('IORB', 30)]);
      const lastSofr = sofrArr?.[sofrArr.length - 1];
      const iorbByDate = new Map((iorbArr || []).map((x) => [x.date, x.value]));
      let iorbVal = iorbByDate.get(lastSofr?.date);
      if (iorbVal == null && iorbArr?.length) iorbVal = iorbArr[iorbArr.length - 1].value;
      if (lastSofr && Number.isFinite(iorbVal)) {
        sofrBp = r2((lastSofr.value - iorbVal) * 100);
        sofrSrc = `FRED SOFR ${lastSofr.date}`;
      }
    } catch { /* 留空 */ }
  }

  const us10y = summary.dgs10?.latest ?? null;
  const us10yBp = summary.dgs10?.d20bp ?? null;
  const basisTrade = evaluateBasisTrade({
    levNetK,
    netPct,
    shortCrowdPct,
    netPctOi,
    pctWindowLabel,
    tyAsOf,
    tySource,
    us10y,
    us10yBp,
    moveVal,
    moveSrc,
    sofrBp,
    sofrSrc,
  });

  const verdict = buildBuybacksVerdict(summary);

  return {
    updatedAt: new Date().toISOString(),
    summary,
    verdict,
    basisTrade,
    cumHist,
    qqqHist,
    periodic,
    buckets,
    operations: normalized.slice(0, 30),
    errors,
  };
}

function qqqStatFromHist(hist) {
  if (!Array.isArray(hist) || hist.length < 2) return null;
  const last = hist[hist.length - 1];
  const prev20 = hist[Math.max(0, hist.length - 21)];
  return {
    latest: r2(last.v),
    date: last.d,
    d20pct: prev20 && prev20.v > 0 ? r2(((last.v - prev20.v) / prev20.v) * 100) : null,
  };
}

function normalizeBuybacksSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  let out = snap;
  let changed = false;
  if (!Array.isArray(out.qqqHist) || out.qqqHist.length === 0) {
    const qqq = getLocalSeries('QQQ', { limit: 320 });
    if (qqq.length) {
      out = { ...out, qqqHist: qqq };
      changed = true;
    }
  }
  if (changed || !out.summary?.qqq) {
    const stat = qqqStatFromHist(out.qqqHist || []);
    if (stat && out.summary) {
      out = { ...out, summary: { ...out.summary, qqq: stat } };
      changed = true;
    }
  }
  return changed ? out : snap;
}

const cache = createSnapshotCache({
  key: KV_KEY,
  ttlMs: TTL_MS,
  label: '美债回购',
  collect,
  validate: (v) => !!(v && Array.isArray(v.operations) && v.periodic),
  normalize: normalizeBuybacksSnapshot,
});

function warmupBuybacks() {
  return cache.warmup();
}

async function getBuybacks({ force = false } = {}) {
  return cache.get({ force });
}

/**
 * 纯函数：美债基差套利（Basis Trade）拥挤度、去杠杆风险与轧空燃料判定。
 * 修正空头拥挤度分位方向：净空头为极大负数时，shortCrowdPct（历史不如当前空的占比）趋近 100%，
 * 仅当净空头（levNetK < 0）且空头拥挤度 ≥ 75%（或净空头 < -150K 且缺分位）才判为 crowdedShort。
 */
function evaluateBasisTrade({
  levNetK = null,
  netPct = null,
  shortCrowdPct = null,
  netPctOi = null,
  pctWindowLabel = '5Y',
  tyAsOf = null,
  tySource = '',
  us10y = null,
  us10yBp = null,
  moveVal = null,
  moveSrc = '',
  sofrBp = null,
  sofrSrc = '',
} = {}) {
  const effShortCrowdPct = shortCrowdPct != null && Number.isFinite(Number(shortCrowdPct))
    ? Math.round(Number(shortCrowdPct))
    : (netPct != null && Number.isFinite(Number(netPct)) ? Math.max(0, Math.min(100, 100 - Math.round(Number(netPct)))) : null);
  const isNetShort = levNetK != null ? Number(levNetK) < 0 : true;
  const crowdedShort = isNetShort && (
    effShortCrowdPct != null
      ? effShortCrowdPct >= 75
      : (levNetK != null && Number(levNetK) < -150)
  );

  const signals = [];
  let score = 0;
  if (us10yBp != null && Number.isFinite(Number(us10yBp))) {
    const bp = Number(us10yBp);
    if (bp <= -10) { score += 1; signals.push(`10Y 20日 ${bp}bp（利率下行，利多估值）`); }
    else if (bp >= 15) {
      score -= (us10y != null && Number(us10y) >= 4.5 ? 1.5 : 1);
      signals.push(`10Y 20日 +${bp}bp${us10y != null && Number(us10y) >= 4.5 ? ` 且破 ${Number(us10y).toFixed(2)}% 阻力位` : ''}（利率上行，压制估值）`);
    } else signals.push(`10Y 20日 ${bp >= 0 ? '+' : ''}${bp}bp（区间震荡）`);
  }
  if (moveVal != null && Number.isFinite(Number(moveVal))) {
    const mv = Number(moveVal);
    if (mv >= BOND_VOL.MOVE_STRESS) { score -= 1; signals.push(`MOVE ${mv.toFixed(1)} 高位（套利平仓风险）`); }
    else if (mv < BOND_VOL.MOVE_CALM) { score += 0.5; signals.push(`MOVE ${mv.toFixed(1)} 低位（债市平稳）`); }
    else signals.push(`MOVE ${mv.toFixed(1)} 温和`);
  }
  if (sofrBp != null && Number.isFinite(Number(sofrBp))) {
    const sb = Number(sofrBp);
    if (sb >= SOFR_IORB_BP.STRESS) { score -= 1; signals.push(`SOFR−IORB +${sb}bp（回购融资压力）`); }
    else if (sb >= SOFR_IORB_BP.WARN) { score -= 0.5; signals.push(`SOFR−IORB +${sb}bp（回购融资趋紧）`); }
    else if (sb <= 0) { score += 0.5; signals.push(`SOFR−IORB ${sb}bp（流动性充裕）`); }
    else signals.push(`SOFR−IORB +${sb}bp（常态中性）`);
  }
  if (crowdedShort && us10yBp != null && Number(us10yBp) <= -10) {
    score += 0.5;
    signals.push(`空头极度拥挤(${effShortCrowdPct != null ? effShortCrowdPct + '%' : '高'}) + 利率下行（存在轧空燃料）`);
  }

  let basisLabel = '中性偏微空 · 纯套利扩表为主';
  let basisTone = 'warn';
  let basisNote = '对冲基金 10Y 美债净空头主要来自「买现货+空期货」基差套利；只要 MOVE 与回购利差平稳，暂不构成 QQQ 直接做空信号。';

  if (us10yBp != null && Number(us10yBp) >= 15 && ((moveVal != null && Number(moveVal) >= BOND_VOL.MOVE_STRESS) || (sofrBp != null && Number(sofrBp) >= SOFR_IORB_BP.STRESS))) {
    basisLabel = '实质利空 · 利率上行+去杠杆风险';
    basisTone = 'down';
    basisNote = '10Y 收益率放量上行且债市波动/回购融资承压，基差套利面临平仓去杠杆风险，易波及 QQQ 估值与 CTA 仓位。';
  } else if (us10yBp != null && Number(us10yBp) <= -12 && crowdedShort) {
    basisLabel = '潜在轧空燃料 · 利好 QQQ 修复';
    basisTone = 'up';
    basisNote = '10Y 收益率快速下行叠加极度空头拥挤，空头回补（轧空）有望加速压低长端利率，助推 QQQ 估值修复。';
  }

  let signal = '观察';
  let conclusionTitle = '观察 · 暂不构成 QQQ 方向性驱动';
  let conclusionTone = 'warn';
  if (score >= 1.5) {
    signal = '利多 QQQ';
    conclusionTitle = '利多 QQQ · 长端利率与波动率环境偏顺风';
    conclusionTone = 'up';
  } else if (score <= -1) {
    signal = '利空 QQQ';
    conclusionTitle = '利空 QQQ · 利率/波动率/融资压力偏逆风';
    conclusionTone = 'down';
  }
  const conclusion = {
    signal,
    tone: conclusionTone,
    headline: conclusionTitle,
    detail: signals.length ? signals.join('；') : '关键指标尚未取到，暂维持观察。',
    score: r2(score),
  };

  const oiSuffix = netPctOi != null ? ` · 占OI ${netPctOi >= 0 ? '+' : ''}${netPctOi}%` : '';
  return {
    label: basisLabel,
    tone: basisTone,
    note: basisNote,
    crowdedShort,
    shortCrowdPct: effShortCrowdPct,
    netPctOi,
    asOf: tyAsOf,
    conclusion,
    items: [
      {
        name: 'CFTC 10Y 对冲基金净头寸',
        value: levNetK != null ? `${levNetK > 0 ? '+' : ''}${levNetK} 千手` : '—',
        sub: levNetK != null
          ? `${pctWindowLabel} 空头拥挤度 ${effShortCrowdPct != null ? effShortCrowdPct + '%' : '--'}${oiSuffix} · ${tySource || 'CFTC'}`
          : '等待 CFTC / 机构页缓存',
        tone: crowdedShort ? 'warn' : 'up',
      },
      {
        name: '10Y 美债收益率 (US10Y)',
        value: us10y != null ? `${Number(us10y).toFixed(2)}%` : '—',
        sub: us10yBp != null ? `20日 ${us10yBp >= 0 ? '+' : ''}${us10yBp}bp（突破上行则杀估值）` : '—',
        tone: us10yBp != null && us10yBp >= 15 ? 'down' : us10yBp != null && us10yBp <= -10 ? 'up' : 'warn',
      },
      {
        name: '美债波动率 (MOVE 指数)',
        value: moveVal != null ? r2(Number(moveVal)).toFixed(1) : '—',
        sub: moveVal != null
          ? `${Number(moveVal) >= BOND_VOL.MOVE_STRESS ? '高位警戒 · 防套利平仓' : '低位平稳 · 套利盘安全'} · ${moveSrc || 'MOVE'}`
          : '等待流动性页 / CNBC 报价',
        tone: moveVal != null && Number(moveVal) >= BOND_VOL.MOVE_STRESS ? 'down' : 'up',
      },
      {
        name: '回购利差 (SOFR − IORB)',
        value: sofrBp != null ? `${r2(Number(sofrBp))} bp` : '—',
        sub: sofrBp != null
          ? `${Number(sofrBp) >= SOFR_IORB_BP.STRESS ? 'Repo 融资压力' : Number(sofrBp) >= SOFR_IORB_BP.WARN ? 'Repo 融资趋紧' : 'Repo 流动性充裕'} · ${sofrSrc || 'FRED'}`
          : '等待流动性页 / FRED',
        tone: sofrBp != null && Number(sofrBp) >= SOFR_IORB_BP.STRESS ? 'down' : (sofrBp != null && Number(sofrBp) >= SOFR_IORB_BP.WARN ? 'warn' : 'up'),
      },
    ],
  };
}

module.exports = {
  getBuybacks, warmupBuybacks, collect,
  buildBuybacksVerdict, evaluateBasisTrade,
  KV_KEY, TTL_MS,
};
