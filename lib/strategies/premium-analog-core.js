'use strict';

/**
 * 纳指 ETF 溢价走势相似 K 线与区间回归纯算法核心（v2.0 二次评审定稿，无 IO）。
 * 1. 3 日 EMA 平滑消除日频 -0.46 负自相关测量噪音；
 * 2. 滚动 OU 参数化均值回归基准（防极端新高零样本）；
 * 3. 四维相似度（绝对水位 42% + 3日平滑轨迹 28% + 区间拉伸度 20% + 量能拥挤度 10% + 申赎体制乘子）+ NMS 独立波段去重；
 * 4. 半参数自适应融合（w_analog = ESS / (ESS + 4)）+ 双口径红绿预判 + 隐含纯溢价价格冲击；
 * 5. 方案 α 正交分解（资产趋势 × 溢价回归）与价格 0.618 × 溢价 0.618 双重共振判定。
 */

const { clamp, round, r1, r2, r3, pearson, sampleMeanStd } = require('./indicators');

const EPS = 1e-9;

const PREM_CFG = Object.freeze({
  VERSION: 'prem-analog-2.0',
  windows: [5, 10, 15],
  defaultWindow: 10,
  horizons: [3, 5, 10],
  defaultHorizon: 5,
  embargo: 5,
  ebPriorKappa: 6,
  ouBlendKappa: 4,
  softmaxTau: 0.12,
  topK: 8,
  emaAlpha: 0.5, // 3 日 EMA: 2 / (3 + 1) = 0.5
  phiClip: [0.65, 0.94],
  weights: { level: 0.42, shape: 0.28, zone: 0.20, vol: 0.10 },
  crossRegimeMult: 0.35,
  peerMinEss: 3.5,
  divergenceAlertPp: 15,
});

function isConstrained(sgState) {
  const s = String(sgState || '').toLowerCase();
  if (!s) return true; // 缺失申赎状态时按限购保守处理
  return s !== 'open';
}

function bandParamsFor(code) {
  const isTech = String(code) === '159509';
  return {
    maxBandPp: isTech ? 6.0 : 3.5,
    sigmaPp: isTech ? 3.2 : 1.8,
  };
}

function cosineSim(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 1) return 0;
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na > EPS && nb > EPS ? dot / Math.sqrt(na * nb) : 0;
}

function quantile(arr, q) {
  if (!arr || !arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  if (s.length === 1) return s[0];
  const pos = clamp(q, 0, 1) * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

function weightedQuantile(values, weights, q) {
  const pairs = [];
  let wSum = 0;
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i]);
    const w = Number(weights[i]);
    if (!Number.isFinite(v) || !(w > 0)) continue;
    pairs.push([v, w]);
    wSum += w;
  }
  if (!pairs.length || !(wSum > 0)) return 0;
  pairs.sort((a, b) => a[0] - b[0]);
  if (pairs.length === 1) return pairs[0][0];
  const target = clamp(q, 0, 1) * wSum;
  let cum = 0;
  for (let i = 0; i < pairs.length; i++) {
    const prev = cum;
    cum += pairs[i][1];
    if (cum >= target) {
      if (i === 0) return pairs[0][0];
      const frac = (target - prev) / Math.max(pairs[i][1], EPS);
      return pairs[i - 1][0] + (pairs[i][0] - pairs[i - 1][0]) * clamp(frac, 0, 1);
    }
  }
  return pairs[pairs.length - 1][0];
}

function smoothEma3(vals) {
  const out = new Array(vals.length);
  const a = PREM_CFG.emaAlpha;
  for (let i = 0; i < vals.length; i++) {
    out[i] = i === 0 ? vals[0] : a * vals[i] + (1 - a) * out[i - 1];
  }
  return out;
}

function normalizePremRows(rawRows) {
  const arr = Array.isArray(rawRows) ? rawRows : [];
  const byDate = new Map();
  for (const r of arr) {
    if (!r || typeof r !== 'object') continue;
    const d = String(r.d || r.date || '').slice(0, 10);
    const prem = Number(r.prem ?? r.v);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(prem)) continue;
    const amtYi = Number.isFinite(Number(r.amtYi)) && Number(r.amtYi) > 0 ? Number(r.amtYi) : null;
    const fv = Number.isFinite(Number(r.fv)) && Number(r.fv) > 0 ? Number(r.fv) : null;
    const close = Number.isFinite(Number(r.close)) && Number(r.close) > 0 ? Number(r.close) : null;
    byDate.set(d, {
      d,
      prem: r2(prem),
      sgState: r.sgState || 'constrained',
      amtYi,
      fv,
      close,
    });
  }
  const rows = [...byDate.values()].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const ema3 = smoothEma3(rows.map((x) => x.prem));
  for (let i = 0; i < rows.length; i++) {
    rows[i].premEma3 = r2(ema3[i]);
  }
  return rows;
}

/** 严格 as-of 滚动 OU 均值回归参数估计（基于 3日平滑溢价，避免 -0.46 单日噪音偏差） */
function estimateRollingOu(rows, asOfIdx, corridor = {}) {
  const end = Math.min(rows.length - 1, asOfIdx);
  const start = Math.max(0, end - 119);
  const curConstrained = isConstrained(rows[end].sgState);
  const sameRegimeVals = [];
  const smoothSlice = [];
  for (let i = start; i <= end; i++) {
    smoothSlice.push(rows[i].premEma3);
    if (isConstrained(rows[i].sgState) === curConstrained) {
      sameRegimeVals.push(rows[i].prem);
    }
  }
  const recent60 = sameRegimeVals.slice(-60);
  const med60 = recent60.length ? quantile(recent60, 0.5) : rows[end].prem;
  const corMed = Number.isFinite(Number(corridor.median)) ? Number(corridor.median) : med60;
  const mu = 0.6 * med60 + 0.4 * corMed;

  // 在 3日平滑序列上拟合 AR(1): x_t - mu = phi * (x_{t-1} - mu) + eps
  let num = 0; let den = 0;
  const rawVals = rows.slice(start, end + 1).map((r) => r.prem);
  for (let i = 1; i < smoothSlice.length; i++) {
    const x0 = smoothSlice[i - 1] - mu;
    const x1 = smoothSlice[i] - mu;
    num += x0 * x1;
    den += x0 * x0;
  }
  const phiRaw = den > EPS ? num / den : 0.85;
  const phi = clamp(phiRaw, PREM_CFG.phiClip[0], PREM_CFG.phiClip[1]);

  // 用原始日序列相对一步 OU 预测的残差标准差估算真实波动
  let rss = 0; let cnt = 0;
  for (let i = 1; i < rawVals.length; i++) {
    const pred = mu + phi * (rawVals[i - 1] - mu);
    const e = rawVals[i] - pred;
    rss += e * e;
    cnt += 1;
  }
  const sigmaEps = cnt > 2 ? Math.sqrt(rss / (cnt - 1)) : 2.0;
  const halfLife = Math.log(0.5) / Math.log(phi);
  return {
    mu: r2(mu),
    med60: r2(med60),
    phi: r3(phi),
    sigmaEps: r2(sigmaEps),
    halfLifeDays: r1(halfLife),
  };
}

/** 溢价专属关键点位（天花板 / 警戒线 / 溢价 0.618 / 杀后目标 / 中枢 / P15-P85） */
function computePremiumLevels(rows, corridor = {}) {
  const n = rows.length;
  const cur = rows[n - 1].prem;
  const slice = rows.slice(Math.max(0, n - 60));
  let hi = -Infinity; let hiIdx = 0;
  let lo = Infinity; let loIdx = 0;
  for (let i = 0; i < slice.length; i++) {
    if (slice[i].prem > hi) { hi = slice[i].prem; hiIdx = i; }
    if (slice[i].prem < lo) { lo = slice[i].prem; loIdx = i; }
  }
  const span = Math.max(hi - lo, 0.5);
  const dir = loIdx < hiIdx ? 'up' : 'down';
  const fib618 = dir === 'up' ? hi - 0.618 * span : lo + 0.618 * span;
  const sd = (d) => (d && d.length >= 10 ? d.slice(5) : d);
  const fibLabel = dir === 'up' ? '溢价 0.618 回撤位' : '溢价 0.618 反弹位';
  const fibSrc = dir === 'up'
    ? `${sd(slice[loIdx].d)} 低(${r1(lo)}%) → ${sd(slice[hiIdx].d)} 高(${r1(hi)}%)`
    : `${sd(slice[hiIdx].d)} 高(${r1(hi)}%) → ${sd(slice[loIdx].d)} 低(${r1(lo)}%)`;

  const vals60 = slice.map((r) => r.prem);
  const p85 = quantile(vals60, 0.85);
  const p15 = quantile(vals60, 0.15);

  const mk = (key, label, value, source) => ({
    key,
    label,
    value: r2(value),
    diffPp: r2(value - cur),
    priceImpactPct: r2(((value - cur) / (100 + cur)) * 100),
    source,
  });

  const items = [];
  if (Number.isFinite(Number(corridor.ceiling))) {
    items.push(mk('ceiling', '溢价天花板', Number(corridor.ceiling), '历史走廊上限'));
  }
  if (Number.isFinite(Number(corridor.warnLine))) {
    items.push(mk('warnLine', '高位警戒线', Number(corridor.warnLine), '走廊警戒阈值'));
  }
  items.push(mk('fib618', fibLabel, fib618, fibSrc));
  if (Number.isFinite(Number(corridor.targetAfterKill))) {
    items.push(mk('targetAfterKill', '杀溢价目标位', Number(corridor.targetAfterKill), '走廊回落目标'));
  }
  if (Number.isFinite(Number(corridor.median))) {
    items.push(mk('median', '历史溢价中枢', Number(corridor.median), '走廊长期中枢'));
  }
  items.push(
    mk('p85', '60日高位区 (P85)', p85, '近60日85分位'),
    mk('p15', '60日低位区 (P15)', p15, '近60日15分位'),
  );

  return {
    swing: { dir, high: r2(hi), highDate: slice[hiIdx].d, low: r2(lo), lowDate: slice[loIdx].d },
    fib618: r2(fib618),
    p85: r2(p85),
    p15: r2(p15),
    items,
  };
}

function precomputePremFeatures(rows) {
  const n = rows.length;
  const prem = rows.map((r) => r.prem);
  const smooth = rows.map((r) => r.premEma3);
  const z60 = new Array(n).fill(0);
  const d5 = new Array(n).fill(0);
  const logVolRatio = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    const winStart = Math.max(0, i - 59);
    const { mean, std } = sampleMeanStd(prem.slice(winStart, i + 1));
    z60[i] = std > 0.1 ? (prem[i] - mean) / std : 0;
    d5[i] = i >= 5 ? prem[i] - prem[i - 5] : prem[i] - prem[0];
    if (rows[i].amtYi != null) {
      let sum = 0; let cnt = 0;
      for (let k = Math.max(0, i - 19); k <= i; k++) {
        if (rows[k].amtYi != null) { sum += rows[k].amtYi; cnt += 1; }
      }
      const ma = cnt > 0 ? sum / cnt : rows[i].amtYi;
      logVolRatio[i] = Math.log(Math.max(rows[i].amtYi, 0.01) / Math.max(ma, 0.01));
    }
  }
  return { prem, smooth, z60, d5, logVolRatio };
}

function diff3Vec(arr, start, len) {
  const out = [];
  for (let k = 3; k < len; k++) {
    out.push(arr[start + k] - arr[start + k - 3]);
  }
  return out;
}

/** 纳指 ETF 溢价走势相似 K 线与半参数 OU 回归主分析入口（纯函数） */
function analyzePremiumAnalog(rawRows, opts = {}) {
  const rows = normalizePremRows(rawRows);
  const code = String(opts.code || '513300');
  const name = opts.name || code;
  const corridor = opts.corridor || {};
  const kill5d = opts.kill5d || null;
  const L = PREM_CFG.windows.includes(Number(opts.window)) ? Number(opts.window) : PREM_CFG.defaultWindow;
  const H = PREM_CFG.horizons.includes(Number(opts.horizon)) ? Number(opts.horizon) : PREM_CFG.defaultHorizon;
  const n = rows.length;
  if (n < Math.max(25, L + H + PREM_CFG.embargo + 2)) {
    return { ok: false, error: `有效溢价日序列不足（仅 ${n} 日）` };
  }

  const asOfIdx = opts.asOfIdx != null ? Math.min(n - 1, Number(opts.asOfIdx)) : n - 1;
  const qStart = asOfIdx - L + 1;
  if (qStart < 3) return { ok: false, error: '查询窗口起点越界' };

  const feat = precomputePremFeatures(rows);
  const ou = estimateRollingOu(rows, asOfIdx, corridor);
  const levels = computePremiumLevels(rows.slice(0, asOfIdx + 1), corridor);
  const { maxBandPp, sigmaPp } = bandParamsFor(code);

  const curPrem = rows[asOfIdx].prem;
  const curConstrained = isConstrained(rows[asOfIdx].sgState);
  const qSmooth = feat.smooth.slice(qStart, asOfIdx + 1);
  const qDiff3 = diff3Vec(feat.prem, qStart, L);
  const qZ60 = feat.z60[asOfIdx];
  const qD5 = feat.d5[asOfIdx];
  const qVol = feat.logVolRatio[asOfIdx];

  // 无条件同区间历史基准（经验贝叶斯先验）
  const lastCandEnd = asOfIdx - PREM_CFG.embargo - H;
  let allCnt = 0; let allKillEnd = 0; let allTouch2 = 0;
  let bandCnt = 0; let bandKillEnd = 0; let bandTouch2 = 0;
  for (let e = L - 1; e <= lastCandEnd; e++) {
    const p0 = feat.prem[e];
    const pEnd = feat.prem[e + H];
    let pMin = Infinity;
    for (let h = 1; h <= H; h++) {
      if (feat.prem[e + h] < pMin) pMin = feat.prem[e + h];
    }
    allCnt += 1;
    if (pEnd < p0) allKillEnd += 1;
    if (pMin <= p0 - 2.0) allTouch2 += 1;
    if (Math.abs(p0 - curPrem) <= maxBandPp && isConstrained(rows[e].sgState) === curConstrained) {
      bandCnt += 1;
      if (pEnd < p0) bandKillEnd += 1;
      if (pMin <= p0 - 2.0) bandTouch2 += 1;
    }
  }
  const baseKillEndPct = allCnt > 0 ? (allKillEnd / allCnt) * 100 : 50;
  const baseTouch2Pct = allCnt > 0 ? (allTouch2 / allCnt) * 100 : 35;
  const priorKillEndPct = bandCnt >= 4 ? (bandKillEnd / bandCnt) * 100 : (curPrem > ou.mu ? 65 : 35);
  const priorTouch2Pct = (kill5d && kill5d.similarHistoryStats && Number.isFinite(kill5d.similarHistoryStats.hitRate2pp) && H === 5)
    ? kill5d.similarHistoryStats.hitRate2pp
    : (bandCnt >= 4 ? (bandTouch2 / bandCnt) * 100 : baseTouch2Pct);

  // 扫描候选池（本标的 + 可选同指数互补池 513100 <-> 513300）
  const scanPool = (poolRows, poolFeat, poolCode, isPeer, peerCorridor) => {
    const out = [];
    const maxEnd = isPeer ? poolRows.length - 1 - H : lastCandEnd;
    const corSpanSelf = Math.max(2, (Number(corridor.ceiling) || (ou.mu + 6)) - (Number(corridor.median) || ou.mu));
    const corSpanPeer = peerCorridor
      ? Math.max(2, (Number(peerCorridor.ceiling) || 18) - (Number(peerCorridor.median) || 12))
      : corSpanSelf;
    const qNorm = (curPrem - (Number(corridor.median) || ou.mu)) / corSpanSelf;

    for (let e = L - 1; e <= maxEnd; e++) {
      const sIdx = e - L + 1;
      const pEnd = poolFeat.prem[e];
      const diffLvl = isPeer
        ? Math.abs(((pEnd - (Number(peerCorridor?.median) || 12)) / corSpanPeer) - qNorm) * corSpanSelf
        : Math.abs(pEnd - curPrem);
      const strict = diffLvl <= maxBandPp;
      const relaxed = !strict && diffLvl <= maxBandPp * 1.65;
      if (!strict && !relaxed) continue;

      const sLevel = Math.exp(-(diffLvl * diffLvl) / (2 * sigmaPp * sigmaPp));
      const cSmooth = poolFeat.smooth.slice(sIdx, e + 1);
      const rLvl = pearson(qSmooth, cSmooth);
      const cDiff3 = diff3Vec(poolFeat.prem, sIdx, L);
      const rD3 = qDiff3.length >= 2 ? cosineSim(qDiff3, cDiff3) : 0;
      const sShape = 0.6 * Math.max(0, rLvl) + 0.4 * Math.max(0, rD3);

      const dz = poolFeat.z60[e] - qZ60;
      const dd5 = poolFeat.d5[e] - qD5;
      const sZone = 0.6 * Math.exp(-(dz * dz) / (2 * 1.2 * 1.2)) + 0.4 * Math.exp(-(dd5 * dd5) / (2 * 2.5 * 2.5));
      const dv = poolFeat.logVolRatio[e] - qVol;
      const sVol = Math.exp(-(dv * dv) / (2 * 0.7 * 0.7));

      const sameRegime = isConstrained(poolRows[e].sgState) === curConstrained;
      const regMult = sameRegime ? 1.0 : PREM_CFG.crossRegimeMult;
      const peerMult = isPeer ? 0.88 : 1.0;
      const w = PREM_CFG.weights;
      const rawScore = (w.level * sLevel + w.shape * sShape + w.zone * sZone + w.vol * sVol) * regMult * peerMult;
      out.push({
        startIdx: sIdx,
        endIdx: e,
        score: rawScore,
        sLevel,
        sShape,
        sameRegime,
        strict,
        peer: isPeer ? poolCode : null,
        poolRows,
        poolFeat,
      });
    }
    return out;
  };

  const selfCands = scanPool(rows, feat, code, false, null);
  const nmsSelect = (cands, limit) => {
    const minGap = Math.max(5, Math.ceil(L * 0.6));
    const sorted = cands.slice().sort((a, b) => (b.strict - a.strict) || (b.score - a.score));
    const picked = [];
    for (const c of sorted) {
      if (picked.some((p) => p.peer === c.peer && Math.abs(p.endIdx - c.endIdx) < minGap)) continue;
      picked.push(c);
      if (picked.length >= limit) break;
    }
    return picked;
  };

  let selected = nmsSelect(selfCands.filter((c) => c.strict), PREM_CFG.topK);
  let fallbackMode = 'strict';
  if (selected.length < 3) {
    selected = nmsSelect(selfCands, PREM_CFG.topK);
    if (selected.length) fallbackMode = 'relaxed_band';
  }

  // 计算本标的独立波段 ESS；若 ESS < 3.5 且允许同指数借池（仅 513100 <-> 513300）则补充
  const calcWeightsAndEss = (list) => {
    if (!list.length) return { weights: [], ess: 0 };
    const sMax = Math.max(...list.map((x) => x.score));
    const rawW = list.map((x) => Math.exp((x.score - sMax) / PREM_CFG.softmaxTau));
    const wSum = rawW.reduce((a, b) => a + b, 0);
    const weights = rawW.map((w) => w / wSum);
    const wSq = weights.reduce((a, w) => a + w * w, 0);
    return { weights, ess: wSq > 0 ? 1 / wSq : 0 };
  };

  let { weights, ess } = calcWeightsAndEss(selected);
  let usedPeerPool = false;
  if (ess < PREM_CFG.peerMinEss && opts.peerRows && opts.peerCode && code !== '159509' && opts.peerCode !== '159509') {
    const peerNorm = normalizePremRows(opts.peerRows);
    if (peerNorm.length >= L + H + 5) {
      const peerFeat = precomputePremFeatures(peerNorm);
      const peerCands = scanPool(peerNorm, peerFeat, opts.peerCode, true, opts.peerCorridor || {});
      const merged = nmsSelect(selfCands.concat(peerCands), PREM_CFG.topK);
      if (merged.length > selected.length) {
        selected = merged;
        ({ weights, ess } = calcWeightsAndEss(selected));
        usedPeerPool = true;
      }
    }
  }

  // 半参数融合权重：w_analog = ESS / (ESS + 4)，极端新高零样本时平滑退化到纯 OU
  const wAnalog = selected.length ? ess / (ess + PREM_CFG.ouBlendKappa) : 0;
  const wOu = 1 - wAnalog;
  if (!selected.length) fallbackMode = 'ou_only';

  // 合成每个独立历史波段的未来溢价路径（百分点加性合成）
  const analogPaths = [];
  const analogs = [];
  let killEndW = 0;
  let touch2W = 0;
  let killCount = 0;
  let expandCount = 0;

  for (let m = 0; m < selected.length; m++) {
    const s = selected[m];
    const pArr = s.poolFeat.prem;
    const p0 = pArr[s.endIdx];
    const path = new Array(H + 1);
    path[0] = curPrem;
    let minDelta = 0;
    let maxDelta = 0;
    for (let h = 1; h <= H; h++) {
      const delta = pArr[s.endIdx + h] - p0;
      path[h] = curPrem + delta;
      if (delta < minDelta) minDelta = delta;
      if (delta > maxDelta) maxDelta = delta;
    }
    analogPaths.push(path);
    const endDelta = pArr[s.endIdx + H] - p0;
    if (endDelta < 0) {
      killCount += 1;
      killEndW += weights[m];
    } else {
      expandCount += 1;
    }
    if (minDelta <= -2.0) touch2W += weights[m];

    analogs.push({
      rank: m + 1,
      start: s.poolRows[s.startIdx].d,
      end: s.poolRows[s.endIdx].d,
      endPrem: r2(p0),
      score: r3(s.score),
      sameRegime: s.sameRegime,
      peer: s.peer,
      delta3Pp: H >= 3 ? r2(pArr[s.endIdx + 3] - p0) : null,
      delta5Pp: H >= 5 ? r2(pArr[s.endIdx + 5] - p0) : null,
      deltaHPp: r2(endDelta),
      maxDropPp: r2(minDelta),
      maxRisePp: r2(maxDelta),
    });
  }

  // 逐日半参数融合路径（OU + Analog）
  const hArr = [];
  const midArr = [];
  const bandLowArr = [];
  const bandHighArr = [];
  const upArr = [];
  const downArr = [];
  const ouMidArr = [];

  for (let h = 0; h <= H; h++) {
    hArr.push(h);
    const ouMean = ou.mu + Math.pow(ou.phi, h) * (curPrem - ou.mu);
    const ouVar = h === 0 ? 0 : (ou.sigmaEps * ou.sigmaEps) * ((1 - Math.pow(ou.phi, 2 * h)) / Math.max(1 - ou.phi * ou.phi, EPS));
    const ouStd = Math.sqrt(Math.max(0, ouVar));
    ouMidArr.push(r2(ouMean));

    if (h === 0) {
      midArr.push(r2(curPrem));
      bandLowArr.push(r2(curPrem));
      bandHighArr.push(r2(curPrem));
      upArr.push(r2(curPrem));
      downArr.push(r2(curPrem));
      continue;
    }
    const ouP25 = ouMean - 0.674 * ouStd;
    const ouP75 = ouMean + 0.674 * ouStd;
    const ouP10 = ouMean - 1.282 * ouStd;
    const ouP90 = ouMean + 1.282 * ouStd;

    if (selected.length) {
      const vals = analogPaths.map((p) => p[h]);
      const a25 = weightedQuantile(vals, weights, 0.25);
      const a50 = weightedQuantile(vals, weights, 0.50);
      const a75 = weightedQuantile(vals, weights, 0.75);
      const a10 = weightedQuantile(vals, weights, 0.10);
      const a90 = weightedQuantile(vals, weights, 0.90);
      midArr.push(r2(wAnalog * a50 + wOu * ouMean));
      bandLowArr.push(r2(wAnalog * a25 + wOu * ouP25));
      bandHighArr.push(r2(wAnalog * a75 + wOu * ouP75));
      downArr.push(r2(wAnalog * a10 + wOu * ouP10));
      upArr.push(r2(wAnalog * a90 + wOu * ouP90));
    } else {
      midArr.push(r2(ouMean));
      bandLowArr.push(r2(ouP25));
      bandHighArr.push(r2(ouP75));
      downArr.push(r2(ouP10));
      upArr.push(r2(ouP90));
    }
  }

  // 经验贝叶斯概率融合（OU 理论杀溢价概率作为无样本先验）
  const ouEndMean = ouMidArr[H];
  const ouEndStd = Math.sqrt(Math.max(EPS, (ou.sigmaEps * ou.sigmaEps) * ((1 - Math.pow(ou.phi, 2 * H)) / Math.max(1 - ou.phi * ou.phi, EPS))));
  // 标准正态 CDF 近似 P(X < curPrem)
  const zKill = (curPrem - ouEndMean) / ouEndStd;
  const ouKillEndPct = (0.5 * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * (zKill + 0.044715 * zKill * zKill * zKill)))) * 100;

  const rawKillEndPct = selected.length ? killEndW * 100 : ouKillEndPct;
  const rawTouch2Pct = selected.length ? touch2W * 100 : priorTouch2Pct;
  const ebW = ess / (ess + PREM_CFG.ebPriorKappa);
  const blendedPriorKill = 0.5 * priorKillEndPct + 0.5 * ouKillEndPct;
  const killEndProbPct = r1(clamp(ebW * rawKillEndPct + (1 - ebW) * blendedPriorKill, 5, 95));
  const expandEndProbPct = r1(Math.max(0, 100 - killEndProbPct));
  const touchDrop2ppProbPct = r1(clamp(ebW * rawTouch2Pct + (1 - ebW) * priorTouch2Pct, 5, 96));

  const endMidPrem = midArr[H];
  const deltaMidPp = r2(endMidPrem - curPrem);
  const impliedPriceImpactPct = r2((deltaMidPp / (100 + curPrem)) * 100);

  // 红绿预判（A 股口径：溢价扩张 = 红 ▲ / 杀溢价回落 = 绿 ▼）
  const isExpand = deltaMidPp > 0.15 || (Math.abs(deltaMidPp) <= 0.15 && expandEndProbPct >= 52);
  const strong = Math.abs(deltaMidPp) >= 0.8 || Math.abs(killEndProbPct - 50) >= 15;
  const verdict = {
    call: strong ? (isExpand ? 'red' : 'green') : (isExpand ? 'tilt_red' : 'tilt_green'),
    tone: isExpand ? 'up' : 'down',
    badge: strong
      ? (isExpand ? '溢价偏红扩张 ▲' : '杀溢价偏绿回落 ▼')
      : (isExpand ? '震荡略偏红扩张 ▲' : '震荡略偏绿回落 ▼'),
    shortBadge: strong ? (isExpand ? '溢价偏红 ▲' : '杀溢价偏绿 ▼') : (isExpand ? '略偏红 ▲' : '略偏绿 ▼'),
    confidence: (Math.abs(killEndProbPct - 50) >= 22 && ess >= 3) ? '高' : Math.abs(killEndProbPct - 50) >= 12 ? '中' : '低',
    expandProbPct: expandEndProbPct,
    killProbPct: killEndProbPct,
    touchDrop2ppProbPct,
    deltaMidPp,
    endMidPrem,
    impliedPriceImpactPct,
    horizonLabel: `未来${H}日`,
    summary: `当前溢价 ${curPrem.toFixed(2)}%（OU 半衰期 ${ou.halfLifeDays}日 / 均衡中枢 ${ou.mu.toFixed(2)}%），半参数融合预判 ${H} 日后中枢 ${endMidPrem.toFixed(2)}%（${deltaMidPp >= 0 ? '+' : ''}${deltaMidPp.toFixed(2)}pp），折算场内纯溢价冲击 ${impliedPriceImpactPct >= 0 ? '+' : ''}${impliedPriceImpactPct.toFixed(2)}%；${H}日末杀溢价概率 ${killEndProbPct}%，期间触及回落 ≥2pp 概率 ${touchDrop2ppProbPct}%。`,
  };

  // 与既有 kill5d 交叉验证（只读对齐，分歧 >15pp 显式提示）
  let kill5dCross = null;
  if (kill5d && kill5d.similarHistoryStats) {
    const sim = kill5d.similarHistoryStats;
    const k5Rate = Number.isFinite(sim.hitRate2pp) ? r1(sim.hitRate2pp) : null;
    const divPp = k5Rate != null ? r1(Math.abs(touchDrop2ppProbPct - k5Rate)) : null;
    kill5dCross = {
      hitRate2pp: k5Rate,
      sampleDays: sim.sampleCount ?? 0,
      medianMaxDropPp: sim.medianMaxDropPp ?? null,
      divergencePp: divPp,
      divergenceAlert: divPp != null && divPp > PREM_CFG.divergenceAlertPp,
    };
  }

  const displayStart = Math.max(0, asOfIdx - Math.max(45, L + 25) + 1);
  return {
    ok: true,
    version: PREM_CFG.VERSION,
    code,
    name,
    asOf: rows[asOfIdx].d,
    currentPrem: r2(curPrem),
    currentEma3: r2(rows[asOfIdx].premEma3),
    sgState: rows[asOfIdx].sgState,
    regimeLabel: curConstrained ? '限购/暂停申购体制' : '开放申购体制',
    window: L,
    horizon: H,
    samplePoolSize: asOfIdx + 1,
    independentEpisodes: selected.length,
    ess: r1(ess),
    blendWeights: { analog: r2(wAnalog), ou: r2(wOu) },
    fallbackMode,
    usedPeerPool,
    ou,
    corridor: {
      median: corridor.median ?? ou.mu,
      expandLo: corridor.expandLo ?? levels.p15,
      warnLine: corridor.warnLine ?? levels.p85,
      ceiling: corridor.ceiling ?? null,
      targetAfterKill: corridor.targetAfterKill ?? ou.mu,
    },
    levels,
    verdict,
    kill5dCross,
    history: rows.slice(displayStart, asOfIdx + 1).map((r) => ({
      d: r.d,
      prem: r.prem,
      ema3: r.premEma3,
      sgState: r.sgState,
    })),
    paths: {
      h: hArr,
      up: upArr,
      mid: midArr,
      down: downArr,
      ouMid: ouMidArr,
      bandLow: bandLowArr,
      bandHigh: bandHighArr,
    },
    analogs,
    stats: {
      killCount,
      expandCount,
      baseKillEndPct: r1(baseKillEndPct),
      baseTouch2Pct: r1(baseTouch2Pct),
      p25EndPrem: bandLowArr[H],
      p50EndPrem: midArr[H],
      p75EndPrem: bandHighArr[H],
    },
  };
}

/** 方案 α 正交联合推演：资产趋势(母标 QQQ 路径) × 溢价回归因子 + 价格/溢价双 0.618 共振判定 */
function buildOrthogonalJointForecast({ etfAnalog, qqqAnalog, premAnalog }) {
  if (!etfAnalog || !etfAnalog.ok || !premAnalog || !premAnalog.ok) return null;
  const spot = Number(etfAnalog.spot);
  if (!(spot > 0)) return null;

  const pPaths = premAnalog.paths;
  const curPrem = premAnalog.currentPrem;
  const etfPaths = etfAnalog.forecast && etfAnalog.forecast.paths;
  const qPaths = qqqAnalog && qqqAnalog.ok && qqqAnalog.forecast && qqqAnalog.forecast.paths;
  const nEtf = etfPaths && Array.isArray(etfPaths.h) ? etfPaths.h.length - 1 : 0;
  const nPrem = pPaths && Array.isArray(pPaths.h) ? pPaths.h.length - 1 : 0;
  if (!nEtf || !nPrem) return null;

  const qSpot = qPaths && qqqAnalog.spot > 0 ? Number(qqqAnalog.spot) : null;
  const premAt = (arr, h) => arr[Math.min(h, nPrem)];
  const assetRetAt = (arrKey, h) => {
    if (qPaths && qSpot && Array.isArray(qPaths[arrKey])) {
      const idx = Math.min(h, qPaths[arrKey].length - 1);
      return (qPaths[arrKey][idx] / qSpot) - 1;
    }
    const idx = Math.min(h, etfPaths[arrKey].length - 1);
    return (etfPaths[arrKey][idx] / spot) - 1;
  };

  const joint = { h: [], up: [], mid: [], down: [], bandLow: [], bandHigh: [], premMid: [], premLow: [], premHigh: [] };
  for (let h = 0; h <= nEtf; h++) {
    joint.h.push(h);
    const pMid = premAt(pPaths.mid, h);
    const pLo = premAt(pPaths.bandLow, h);
    const pHi = premAt(pPaths.bandHigh, h);
    const multMid = (100 + pMid) / (100 + curPrem);
    const multUp = (100 + pHi) / (100 + curPrem);
    const multDn = (100 + pLo) / (100 + curPrem);

    joint.premMid.push(r2(pMid));
    joint.premLow.push(r2(pLo));
    joint.premHigh.push(r2(pHi));
    joint.mid.push(round(spot * (1 + assetRetAt('mid', h)) * multMid, 3));
    joint.up.push(round(spot * (1 + assetRetAt('up', h)) * multUp, 3));
    joint.down.push(round(spot * (1 + assetRetAt('down', h)) * multDn, 3));
    joint.bandLow.push(round(spot * (1 + assetRetAt('bandLow', h)) * multDn, 3));
    joint.bandHigh.push(round(spot * (1 + assetRetAt('bandHigh', h)) * multUp, 3));
  }

  const assetEndPct = r2(assetRetAt('mid', nEtf) * 100);
  const premEndVal = premAt(pPaths.mid, nEtf);
  const premImpactPct = r2(((premEndVal - curPrem) / (100 + curPrem)) * 100);
  const jointEndPct = r2(((joint.mid[nEtf] / spot) - 1) * 100);

  // 价格 0.618 × 溢价 0.618 双重共振判定
  const lvItems = (etfAnalog.levels && etfAnalog.levels.items) || [];
  const resLv = lvItems.find((x) => x.key === 'resistance');
  const fibLv = lvItems.find((x) => x.key === 'fib618');
  const nearRes = resLv && Math.abs(resLv.pct) <= 2.0 && resLv.pct >= -0.5;
  const nearPriceFib = fibLv && Math.abs(fibLv.pct) <= 1.8;
  const premHot = curPrem >= (Number(premAnalog.corridor.warnLine) || premAnalog.levels.p85);
  const premCold = curPrem <= Math.min(Number(premAnalog.corridor.expandLo) || premAnalog.levels.p15, premAnalog.levels.fib618);

  let resonance = { key: 'balanced', tone: 'neutral', label: '中性平衡', desc: '价格与溢价均处于中性区间，按常规仓位应对。' };
  if (nearRes && premHot) {
    resonance = { key: 'double_kill', tone: 'down', label: '双杀预警（价格承压 + 溢价过热）', desc: `现价逼近压力位且溢价 ${curPrem.toFixed(2)}% 处于高位警戒区，谨防「美股回调 + 杀溢价」双杀。` };
  } else if (nearPriceFib && premCold) {
    resonance = { key: 'double_buy', tone: 'up', label: '双击机会（价格回踩 0.618 + 溢价低位）', desc: `现价贴近 0.618 强支撑且溢价 ${curPrem.toFixed(2)}% 已落至低位区，具备估值与溢价双修复弹性。` };
  } else if (premHot && assetEndPct >= 0) {
    resonance = { key: 'divergence_hot', tone: 'warn', label: '溢价过热分化（谨防美股涨、场内杀溢价）', desc: `母标趋势虽偏多（${assetEndPct >= 0 ? '+' : ''}${assetEndPct}%），但溢价回归带来 ${premImpactPct}% 逆风拖累。` };
  } else if (premCold && assetEndPct < 0) {
    resonance = { key: 'divergence_cold', tone: 'warn', label: '低溢价缓冲（杀跌空间受溢价托底）', desc: `溢价 ${curPrem.toFixed(2)}% 已处低位区，提供一定溢价扩张缓冲。` };
  }

  return {
    method: qPaths ? 'orthogonal_qqq_x_prem' : 'orthogonal_etf_x_prem',
    horizon: nEtf,
    premHorizon: nPrem,
    assetEndPct,
    premImpactPct,
    jointEndPct,
    jointEndPrice: joint.mid[nEtf],
    currentPrem: curPrem,
    predEndPrem: r2(premEndVal),
    premDeltaPp: r2(premEndVal - curPrem),
    paths: joint,
    resonance,
    formulaText: `联合预期 ${jointEndPct >= 0 ? '+' : ''}${jointEndPct.toFixed(2)}% = 资产趋势(${qPaths ? 'QQQ' : 'ETF'}) ${assetEndPct >= 0 ? '+' : ''}${assetEndPct.toFixed(2)}% + 溢价回归 ${premImpactPct >= 0 ? '+' : ''}${premImpactPct.toFixed(2)}%`,
  };
}

module.exports = {
  PREM_CFG,
  smoothEma3,
  normalizePremRows,
  estimateRollingOu,
  computePremiumLevels,
  analyzePremiumAnalog,
  buildOrthogonalJointForecast,
};
