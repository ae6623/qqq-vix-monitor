'use strict';

// 纳指 ETF 全市场多标的追赶、阶段顶底识别与未来一周（5 交易日）校准预测引擎
// 严格遵循无前视（as-of）原则：
// 1. 单标的：Garman-Klass OHLC + 隔夜跳空 EWMA(λ=0.94) 时变波动率 + 按指数分组（NDX / NDXT）经验贝叶斯收缩漂移
//    + 640 日 Walk-Forward 样本外 Split-Conformal 经验分位数校准（80% 区间 q10–q90、中位 q50、校准上涨概率 upProb）
// 2. 两两配对：去趋势价差残差对称 ZigZag（历史确认拐点）+ 3 日 Embargo 岭逻辑回归实时顶/底条件概率
//    + 分层收缩 AR(1)/OU + 800 对偶路径 Rao-Blackwellized Brownian Bridge 首达交叉分布

const { nextCnTradingDates } = require('./cn-calendar');

const MODEL_VERSION = 'etp-proj-v2';
const CORE_CODES = ['513100', '513300', '159509'];
const WEEK_HORIZON = 5;
const PAIR_SIM_HORIZON = 60;
const PAIR_SIM_HALF_PATHS = 400; // 400 对偶对 = 800 条路径

function cleanZero(n, eps = 1e-12) {
  if (!Number.isFinite(n)) return null;
  return Math.abs(n) < eps ? 0 : n;
}

function r1(n) {
  const v = cleanZero(n);
  return v == null ? null : cleanZero(Math.round(v * 10) / 10);
}

function r2(n) {
  const v = cleanZero(n);
  return v == null ? null : cleanZero(Math.round(v * 100) / 100);
}

function r3(n) {
  const v = cleanZero(n);
  return v == null ? null : cleanZero(Math.round(v * 1000) / 1000);
}

function r4(n) {
  const v = cleanZero(n);
  return v == null ? null : cleanZero(Math.round(v * 10000) / 10000);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normCdf(z) {
  if (!Number.isFinite(z)) return 0.5;
  if (z <= -8) return 0;
  if (z >= 8) return 1;
  const x = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * x);
  const d = 0.3989422804014327 * Math.exp(-0.5 * x * x);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

function hash32(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function makeNormalRng(seedInt) {
  let a = (seedInt >>> 0) || 1;
  const rand = () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare = null;
  return () => {
    if (spare != null) {
      const v = spare;
      spare = null;
      return v;
    }
    const u1 = Math.max(1e-12, rand());
    const u2 = rand();
    const mag = Math.sqrt(-2 * Math.log(u1));
    const ang = 2 * Math.PI * u2;
    spare = mag * Math.sin(ang);
    return mag * Math.cos(ang);
  };
}

function medianOf(arr) {
  if (!arr || !arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

function conformalQuantile(sortedArr, p) {
  const n = sortedArr.length;
  if (!n) return 0;
  if (n === 1) return sortedArr[0];
  // Split-conformal 有限样本分位秩：对上界 (p>0.5) 向上取保守秩，对下界 (p<0.5) 向下取保守秩
  const pos = p * (n + 1) - 1;
  const clamped = clamp(pos, 0, n - 1);
  const lo = Math.floor(clamped);
  const hi = Math.ceil(clamped);
  if (lo === hi) return sortedArr[lo];
  const w = clamped - lo;
  return sortedArr[lo] * (1 - w) + sortedArr[hi] * w;
}

function linReg(ys) {
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < ys.length; i++) {
    const y = ys[i];
    if (y == null || !Number.isFinite(y)) continue;
    n++;
    sx += i;
    sy += y;
    sxx += i * i;
    sxy += i * y;
  }
  if (n < 2) return null;
  const denom = n * sxx - sx * sx;
  const slope = denom === 0 ? 0 : (n * sxy - sx * sy) / denom;
  const intercept = (sy - slope * sx) / n;
  let sse = 0;
  for (let i = 0; i < ys.length; i++) {
    const y = ys[i];
    if (y == null || !Number.isFinite(y)) continue;
    const e = y - (intercept + slope * i);
    sse += e * e;
  }
  return { n, slope, intercept, sigma: n > 2 ? Math.sqrt(sse / (n - 2)) : 0 };
}

function extractRawSeries({ code, byCode, hist, asOfDate }) {
  // 优先读取 640 日完整 OHLCV (byCode[code].ext)，回退 250 日 hist
  const recExt = byCode && byCode[code] && byCode[code].ext;
  let dArr = null;
  let oArr = null;
  let hArr = null;
  let lArr = null;
  let cArr = null;
  let vArr = null;
  if (recExt && Array.isArray(recExt.d) && Array.isArray(recExt.c) && recExt.d.length) {
    dArr = recExt.d;
    oArr = recExt.o || [];
    hArr = recExt.h || [];
    lArr = recExt.l || [];
    cArr = recExt.c;
    vArr = recExt.vol || [];
  } else if (byCode && byCode[code] && Array.isArray(byCode[code].d) && Array.isArray(byCode[code].c)) {
    const r = byCode[code];
    dArr = r.d;
    oArr = r.o || [];
    hArr = r.h || [];
    lArr = r.l || [];
    cArr = r.c;
    vArr = r.vol || [];
  } else if (hist && Array.isArray(hist.dates) && hist.byCode && hist.byCode[code]) {
    const r = hist.byCode[code];
    dArr = hist.dates;
    oArr = r.o || [];
    hArr = r.h || [];
    lArr = r.l || [];
    cArr = r.c || [];
    vArr = r.vol || [];
  }
  if (!dArr || !cArr || !dArr.length) return [];
  const rows = [];
  for (let i = 0; i < dArr.length; i++) {
    const d = dArr[i];
    if (!d) continue;
    if (asOfDate && d > asOfDate) continue;
    const c = Number(cArr[i]);
    if (!Number.isFinite(c) || c <= 0) continue;
    const oRaw = Number(oArr[i]);
    const hRaw = Number(hArr[i]);
    const lRaw = Number(lArr[i]);
    const hasOhlc = Number.isFinite(oRaw) && oRaw > 0
      && Number.isFinite(hRaw) && hRaw > 0
      && Number.isFinite(lRaw) && lRaw > 0
      && hRaw >= lRaw;
    const vol = Number.isFinite(Number(vArr[i])) && Number(vArr[i]) >= 0 ? Number(vArr[i]) : null;
    rows.push({
      d,
      o: hasOhlc ? oRaw : c,
      h: hasOhlc ? Math.max(hRaw, oRaw, c) : c,
      l: hasOhlc ? Math.min(lRaw, oRaw, c) : c,
      c,
      hasOhlc,
      vol,
    });
  }
  return rows;
}

function computeCausalVolAndReturns(rows) {
  const n = rows.length;
  const ret = new Array(n).fill(0);
  const rawVar = new Array(n).fill(0);
  const sigma = new Array(n).fill(0.012);
  if (n < 2) return { ret, rawVar, sigma };

  const GK_COEFF = 2 * Math.LN2 - 1; // ~0.386294
  for (let t = 1; t < n; t++) {
    const prevC = rows[t - 1].c;
    const cur = rows[t];
    const r = Math.log(cur.c / prevC);
    ret[t] = r;
    let v = r * r;
    if (cur.hasOhlc && prevC > 0) {
      const uJump = Math.log(cur.o / prevC);
      const hl = Math.log(Math.max(cur.h, cur.l) / Math.max(1e-8, cur.l));
      const co = Math.log(cur.c / cur.o);
      const vGk = uJump * uJump + 0.5 * hl * hl - GK_COEFF * co * co;
      v = Math.max(vGk, 0.3 * r * r, 1e-8);
    } else {
      v = Math.max(r * r, 1e-8);
    }
    // 严格因果 Winsorize：仅使用 <= t-1 的过去 60 日方差中位数限制极端单日跳空
    if (t >= 15) {
      const past = rawVar.slice(Math.max(1, t - 60), t);
      const med = Math.max(1e-7, medianOf(past));
      v = Math.min(v, 9 * med);
    }
    rawVar[t] = v;
  }

  // 初始化前 10 日因果样本方差，随后走 EWMA(λ=0.94)
  const initEnd = Math.min(n - 1, 10);
  let initSum = 0;
  for (let k = 1; k <= initEnd; k++) initSum += rawVar[k];
  let s2 = Math.max(1e-7, initEnd > 0 ? initSum / initEnd : 0.00015);
  sigma[0] = Math.sqrt(s2);
  const LAMBDA = 0.94;
  for (let t = 1; t < n; t++) {
    if (t <= initEnd) {
      let part = 0;
      for (let k = 1; k <= t; k++) part += rawVar[k];
      s2 = Math.max(1e-7, part / t);
    } else {
      s2 = LAMBDA * s2 + (1 - LAMBDA) * rawVar[t];
    }
    sigma[t] = clamp(Math.sqrt(s2), 0.0025, 0.12);
  }
  return { ret, rawVar, sigma };
}

// 对称去趋势价差残差 ZigZag（交换 A/B 时拐点日期 100% 不变，top <-> bottom 互换）
function detectSymmetricPairEvents(dates, aVals, bVals, logMode) {
  const n = dates.length;
  if (n < 10) return { events: [], latest: null, sigmaR: 0, deadband: 0 };
  let baseIdx = -1;
  for (let i = 0; i < n; i++) {
    const av = aVals[i];
    const bv = bVals[i];
    if (av == null || bv == null || !Number.isFinite(av) || !Number.isFinite(bv)) continue;
    if (logMode && (av <= 0 || bv <= 0)) continue;
    baseIdx = i;
    break;
  }
  if (baseIdx < 0 || n - baseIdx < 10) return { events: [], latest: null, sigmaR: 0, deadband: 0 };

  const a0 = aVals[baseIdx];
  const b0 = bVals[baseIdx];
  const x = new Array(n).fill(null);
  const yA = new Array(n).fill(null);
  const yB = new Array(n).fill(null);
  for (let i = baseIdx; i < n; i++) {
    const av = aVals[i];
    const bv = bVals[i];
    if (av == null || bv == null || !Number.isFinite(av) || !Number.isFinite(bv)) continue;
    if (logMode && (av <= 0 || bv <= 0)) continue;
    x[i] = logMode ? Math.log(av / a0) - Math.log(bv / b0) : (av - a0) - (bv - b0);
    yA[i] = logMode ? (av / a0 - 1) * 100 : av - a0;
    yB[i] = logMode ? (bv / b0 - 1) * 100 : bv - b0;
  }

  const reg = linReg(x);
  if (!reg || reg.n < 10) return { events: [], latest: null, sigmaR: 0, deadband: 0 };
  const resid = new Array(n).fill(null);
  let rMin = Infinity;
  let rMax = -Infinity;
  const rValid = [];
  const drValid = [];
  let prevR = null;
  for (let i = 0; i < n; i++) {
    if (x[i] == null) continue;
    const rv = x[i] - (reg.intercept + reg.slope * i);
    resid[i] = rv;
    rValid.push(rv);
    if (rv < rMin) rMin = rv;
    if (rv > rMax) rMax = rv;
    if (prevR != null) drValid.push(rv - prevR);
    prevR = rv;
  }
  const rSpan = rMax - rMin;
  if (rValid.length < 10 || !(rSpan > 1e-6)) return { events: [], latest: null, sigmaR: 0, deadband: 0 };
  const meanR = rValid.reduce((s, v) => s + v, 0) / rValid.length;
  const sigmaR = Math.sqrt(rValid.reduce((s, v) => s + (v - meanR) * (v - meanR), 0) / Math.max(1, rValid.length - 1));
  const sigmaDr = drValid.length > 2
    ? Math.sqrt(drValid.reduce((s, v) => s + v * v, 0) / drValid.length)
    : sigmaR * 0.5;
  if (!(sigmaR > 1e-6)) return { events: [], latest: null, sigmaR: 0, deadband: 0 };

  const floor = logMode ? 0.0035 : rSpan * 0.12;
  const revThresh = Math.max(1.25 * sigmaR, 1.8 * sigmaDr, floor);
  const minBars = Math.max(3, Math.min(8, Math.floor(n / 35)));

  // 对称初始化：同时跟踪最高点与最低点，避免首个极值偏向正/负导致交换 A/B 不对称
  let firstIdx = -1;
  for (let i = 0; i < n; i++) {
    if (resid[i] != null) { firstIdx = i; break; }
  }
  let dir = 0; // 1 = 上行寻顶, -1 = 下行寻底
  let hiIdx = firstIdx;
  let hiVal = resid[firstIdx];
  let loIdx = firstIdx;
  let loVal = resid[firstIdx];
  let extIdx = firstIdx;
  let extVal = resid[firstIdx];
  let lastConfIdx = firstIdx;
  let lastConfVal = resid[firstIdx];
  const rawPivots = [];

  for (let i = firstIdx + 1; i < n; i++) {
    const rv = resid[i];
    if (rv == null) continue;
    if (dir === 0) {
      if (rv > hiVal) { hiVal = rv; hiIdx = i; }
      if (rv < loVal) { loVal = rv; loIdx = i; }
      const upMove = rv - loVal;
      const dnMove = hiVal - rv;
      if (upMove >= revThresh && upMove >= dnMove && i - loIdx >= 1) {
        rawPivots.push({ idx: loIdx, kind: 'bottom', val: loVal, confirmIdx: i });
        lastConfIdx = loIdx;
        lastConfVal = loVal;
        dir = 1;
        extIdx = i;
        extVal = rv;
      } else if (dnMove >= revThresh && dnMove > upMove && i - hiIdx >= 1) {
        rawPivots.push({ idx: hiIdx, kind: 'top', val: hiVal, confirmIdx: i });
        lastConfIdx = hiIdx;
        lastConfVal = hiVal;
        dir = -1;
        extIdx = i;
        extVal = rv;
      }
    } else if (dir === 1) {
      if (rv > extVal) {
        extVal = rv;
        extIdx = i;
      } else if (extVal - rv >= revThresh && extIdx - lastConfIdx >= minBars) {
        const prom = Math.abs(extVal - lastConfVal) / sigmaR;
        if (prom >= 1.2) {
          rawPivots.push({ idx: extIdx, kind: 'top', val: extVal, prominence: prom, confirmIdx: i });
        }
        lastConfIdx = extIdx;
        lastConfVal = extVal;
        dir = -1;
        extIdx = i;
        extVal = rv;
      }
    } else if (dir === -1) {
      if (rv < extVal) {
        extVal = rv;
        extIdx = i;
      } else if (rv - extVal >= revThresh && extIdx - lastConfIdx >= minBars) {
        const prom = Math.abs(extVal - lastConfVal) / sigmaR;
        if (prom >= 1.2) {
          rawPivots.push({ idx: extIdx, kind: 'bottom', val: extVal, prominence: prom, confirmIdx: i });
        }
        lastConfIdx = extIdx;
        lastConfVal = extVal;
        dir = 1;
        extIdx = i;
        extVal = rv;
      }
    }
  }

  // 首个初始化极值补算与后续确认极值的显著度，保证交换对称
  const pivots = [];
  for (let k = 0; k < rawPivots.length; k++) {
    const p = rawPivots[k];
    let prom = p.prominence;
    if (prom == null) {
      const refVal = k + 1 < rawPivots.length ? rawPivots[k + 1].val : extVal;
      prom = Math.abs(refVal - p.val) / sigmaR;
    }
    if (prom >= 1.2 && yA[p.idx] != null && yB[p.idx] != null) {
      pivots.push({
        idx: p.idx,
        date: dates[p.idx],
        kind: p.kind,
        yA: yA[p.idx],
        yB: yB[p.idx],
        x: x[p.idx],
        resid: p.val,
        prominence: r2(prom),
        confirmIdx: p.confirmIdx,
      });
    }
  }

  // 关键相遇（cross）：在偏离超过 minExcursion 且持续 >=2 根大于 deadband 后穿越零线
  const deadband = Math.max(0.35 * sigmaR, logMode ? 0.0015 : rSpan * 0.02);
  const minExcursion = 0.8 * sigmaR;
  const crosses = [];
  let sign = 0;
  let runBars = 0;
  let maxExc = 0;
  let prevValidIdx = -1;
  for (let i = baseIdx; i < n; i++) {
    const xv = x[i];
    if (xv == null) continue;
    if (sign === 0) {
      if (Math.abs(xv) > deadband) {
        sign = xv > 0 ? 1 : -1;
        runBars = 1;
        maxExc = Math.abs(xv);
      }
    } else if (xv * sign > deadband) {
      runBars++;
      if (Math.abs(xv) > maxExc) maxExc = Math.abs(xv);
    } else if (xv * sign <= 0) {
      if (runBars >= 2 && maxExc >= minExcursion) {
        const pickIdx = (prevValidIdx >= 0 && x[prevValidIdx] != null && Math.abs(x[prevValidIdx]) < Math.abs(xv))
          ? prevValidIdx
          : i;
        if (yA[pickIdx] != null && yB[pickIdx] != null) {
          crosses.push({
            idx: pickIdx,
            date: dates[pickIdx],
            kind: 'cross',
            yA: yA[pickIdx],
            yB: yB[pickIdx],
            yMid: 0.5 * (yA[pickIdx] + yB[pickIdx]),
            x: x[pickIdx],
            prominence: r2(maxExc / sigmaR),
            confirmIdx: i,
          });
        }
      }
      if (Math.abs(xv) > deadband) {
        sign = xv > 0 ? 1 : -1;
        runBars = 1;
        maxExc = Math.abs(xv);
      } else {
        sign = 0;
        runBars = 0;
        maxExc = 0;
      }
    }
    prevValidIdx = i;
  }

  // 同日去重：bottom/top 优先于 cross
  const byIdx = new Map();
  for (const p of pivots) {
    const old = byIdx.get(p.idx);
    if (!old || p.prominence > old.prominence) byIdx.set(p.idx, p);
  }
  for (const c of crosses) {
    if (!byIdx.has(c.idx)) byIdx.set(c.idx, c);
  }
  const events = [...byIdx.values()].sort((a, b) => a.idx - b.idx);
  const latest = events.length ? events[events.length - 1] : null;
  return { events, pivots, crosses, latest, sigmaR, deadband, minBars, x, yA, yB };
}

// 统一分层收缩 AR(1)/OU + 800 对偶路径 Rao-Blackwellized Brownian-Bridge 首达交叉引擎
function predictPairTrajectoryUnified({
  dates,
  aVals,
  bVals,
  logMode,
  sameBenchmark = true,
  codeA = 'A',
  codeB = 'B',
  horizon = 20,
}) {
  const n = dates.length;
  let baseIdx = -1;
  for (let i = 0; i < n; i++) {
    const av = aVals[i];
    const bv = bVals[i];
    if (av == null || bv == null || !Number.isFinite(av) || !Number.isFinite(bv)) continue;
    if (logMode && (av <= 0 || bv <= 0)) continue;
    baseIdx = i;
    break;
  }
  if (baseIdx < 0) return { status: 'insufficient', reason: '有效样本不足 30 日' };
  const a0 = aVals[baseIdx];
  const b0 = bVals[baseIdx];
  const xs = [];
  let lastDate = dates[n - 1] || '';
  for (let i = baseIdx; i < n; i++) {
    const av = aVals[i];
    const bv = bVals[i];
    if (av == null || bv == null || !Number.isFinite(av) || !Number.isFinite(bv)) continue;
    if (logMode && (av <= 0 || bv <= 0)) continue;
    xs.push(logMode ? Math.log(av / a0) - Math.log(bv / b0) : (av - a0) - (bv - b0));
    lastDate = dates[i];
  }
  if (xs.length < 30) {
    return { status: 'insufficient', reason: `有效重叠样本仅 ${xs.length} 日（需 ≥30 日）`, sampleN: xs.length };
  }

  const tail = xs.slice(-120);
  const m = tail.length;
  const meanX = tail.reduce((s, v) => s + v, 0) / m;
  const varX = tail.reduce((s, v) => s + (v - meanX) * (v - meanX), 0) / Math.max(1, m - 1);
  if (!(varX > 1e-12)) {
    return { status: 'flat', reason: '两标的价差近似恒定', sampleN: m };
  }

  // OLS AR(1): x_t = c + phi * x_{t-1} + eps_t
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  const k = m - 1;
  const diffs = [];
  for (let i = 1; i < m; i++) {
    const x0 = tail[i - 1];
    const x1 = tail[i];
    sx += x0;
    sy += x1;
    sxx += x0 * x0;
    sxy += x0 * x1;
    diffs.push(x1 - x0);
  }
  const denom = k * sxx - sx * sx;
  const phiOls = denom === 0 ? 0.9 : (k * sxy - sx * sy) / denom;
  // Kendall 有限样本偏差修正 + 按同指数/跨指数经验贝叶斯先验收缩
  const phiKendall = clamp((m * phiOls + 1) / Math.max(2, m - 3), -0.4, 0.996);
  const phiPrior = sameBenchmark ? 0.90 : 0.965;
  const shrinkW = (sameBenchmark ? 14 : 10) / (m + (sameBenchmark ? 14 : 10));
  const phi = clamp((1 - shrinkW) * phiKendall + shrinkW * phiPrior, -0.4, 0.995);

  const cEst = (sy - phi * sx) / k;
  const resids = [];
  for (let i = 1; i < m; i++) {
    resids.push(tail[i] - (cEst + phi * tail[i - 1]));
  }
  // 稳健 MAD + RMSE 融合防极端日虚胖
  const madEps = medianOf(resids.map((e) => Math.abs(e))) * 1.4826;
  const rmseEps = Math.sqrt(resids.reduce((s, e) => s + e * e, 0) / Math.max(1, k - 2));
  const sigmaEps = Math.max(1e-6, madEps > 0 ? 0.65 * madEps + 0.35 * rmseEps : rmseEps);

  const xLast = tail[m - 1];
  const deadband = Math.max(0.28 * sigmaEps, logMode ? 0.0012 : Math.sqrt(varX) * 0.06);
  const futureDates = nextCnTradingDates(lastDate, Math.max(horizon, WEEK_HORIZON));

  if (Math.abs(xLast) <= deadband) {
    const zeroCum = new Array(PAIR_SIM_HORIZON).fill(1);
    const zeroDaily = zeroCum.map((_, idx) => (idx === 0 ? 1 : 0));
    return {
      status: 'near',
      model: 'ou_calibrated',
      phi: r3(phi),
      halfLife: phi > 0.02 && phi < 0.985 ? r1(Math.LN2 / -Math.log(phi)) : 1,
      mu: r4(meanX),
      sigmaEps: r4(sigmaEps),
      xLast: r4(xLast),
      etaDays: 0,
      etaP10: 0,
      etaP90: 1,
      etaDate: lastDate,
      prob20: 1,
      prob60: 1,
      crossCloseProb1: 1,
      crossProbCum: zeroCum,
      crossProbDaily: zeroDaily,
      pathX: new Array(horizon).fill(r4(xLast)),
      pathQ10: new Array(horizon).fill(r4(xLast - 1.28 * sigmaEps)),
      pathQ90: new Array(horizon).fill(r4(xLast + 1.28 * sigmaEps)),
      aOutperformProb: new Array(horizon).fill(0.5),
      futureDates,
      sampleN: m,
    };
  }

  // -0.40 <= phi < 0.985 均走均值回归；仅 phi >= 0.985 走漂移随机游走 (trend_rw)
  const isMeanRev = phi < 0.985;
  const modelName = isMeanRev ? 'ou_calibrated' : 'trend_rw';
  const medX = medianOf(tail);
  const rawMu = isMeanRev ? cEst / (1 - phi) : medX;
  // 对长期均值做温和稳健收缩，防止短样本趋势斜率把 mu 推到样本值域外
  const sdX = Math.sqrt(varX);
  const mu = isMeanRev ? clamp(0.75 * rawMu + 0.25 * medX, medX - 2.5 * sdX, medX + 2.5 * sdX) : medX;
  const cEff = isMeanRev ? mu * (1 - phi) : clamp(0.25 * (diffs.reduce((s, d) => s + d, 0) / Math.max(1, diffs.length)), -0.2 * sigmaEps, 0.2 * sigmaEps);
  const phiEff = isMeanRev ? phi : 1;
  const halfLife = !isMeanRev
    ? null
    : (Math.abs(phi) <= 0.02 ? 0.5 : r1(Math.LN2 / -Math.log(Math.abs(phi))));

  // 对称确定性种子：对 [codeA, codeB] 字典序排序，若 codeA > codeB 则对偶路径正负天然镜像，保证 (A,B) 与 (B,A) 概率 100% 一致
  const pairSorted = [String(codeA), String(codeB)].sort();
  const flipSign = String(codeA) > String(codeB) ? -1 : 1;
  const rng = makeNormalRng(hash32(`${pairSorted[0]}|${pairSorted[1]}|${lastDate}|${m}`));

  const maxH = Math.max(PAIR_SIM_HORIZON, horizon);
  const totalPaths = PAIR_SIM_HALF_PATHS * 2;
  const survSum = new Array(maxH).fill(0);
  const stepValues = Array.from({ length: horizon }, () => []);
  const aBeatCount = new Array(horizon).fill(0);
  const initSign = xLast > 0 ? 1 : -1;
  const varEps = sigmaEps * sigmaEps;

  for (let p = 0; p < PAIR_SIM_HALF_PATHS; p++) {
    let xPos = xLast;
    let xNeg = xLast;
    let sPos = 1;
    let sNeg = 1;
    for (let h = 0; h < maxH; h++) {
      const z = rng() * flipSign;
      const nextPos = cEff + phiEff * xPos + sigmaEps * z;
      const nextNeg = cEff + phiEff * xNeg - sigmaEps * z;

      if (sPos > 0) {
        if (nextPos * initSign <= 0 || Math.abs(nextPos) <= deadband * 0.45) {
          sPos = 0;
        } else {
          const pBb = Math.exp((-2 * Math.abs(xPos * nextPos)) / Math.max(1e-12, varEps));
          sPos *= (1 - clamp(pBb, 0, 1));
        }
      }
      if (sNeg > 0) {
        if (nextNeg * initSign <= 0 || Math.abs(nextNeg) <= deadband * 0.45) {
          sNeg = 0;
        } else {
          const pBb = Math.exp((-2 * Math.abs(xNeg * nextNeg)) / Math.max(1e-12, varEps));
          sNeg *= (1 - clamp(pBb, 0, 1));
        }
      }

      xPos = nextPos;
      xNeg = nextNeg;
      survSum[h] += sPos + sNeg;
      if (h < horizon) {
        stepValues[h].push(xPos, xNeg);
        if (xPos > xLast) aBeatCount[h]++;
        if (xNeg > xLast) aBeatCount[h]++;
      }
    }
  }

  const crossProbCum = survSum.map((sv) => clamp(1 - sv / totalPaths, 0, 0.995));
  const crossProbDaily = crossProbCum.map((cum, idx) => clamp(idx === 0 ? cum : cum - crossProbCum[idx - 1], 0, 1));

  // 首日收盘离散交叉概率（不含盘中布朗桥触及后拉回）
  const meanStep1 = cEff + phiEff * xLast;
  const crossCloseProb1 = clamp(normCdf((-initSign * meanStep1) / Math.max(1e-8, sigmaEps)), 0, crossProbCum[0]);

  const findQuantileDay = (q) => {
    for (let h = 0; h < maxH; h++) {
      if (crossProbCum[h] >= q) return h + 1;
    }
    return null;
  };
  const etaDays = findQuantileDay(0.5);
  const etaP10 = findQuantileDay(0.1);
  const etaP90 = findQuantileDay(0.9);
  const etaDate = etaDays != null && etaDays <= futureDates.length
    ? futureDates[etaDays - 1]
    : (etaDays != null ? nextCnTradingDates(lastDate, etaDays)[etaDays - 1] : null);

  const pathX = [];
  const pathQ10 = [];
  const pathQ90 = [];
  const aOutperformProb = [];
  for (let h = 0; h < horizon; h++) {
    const arr = stepValues[h].sort((a, b) => a - b);
    pathQ10.push(r4(conformalQuantile(arr, 0.10)));
    pathX.push(r4(conformalQuantile(arr, 0.50)));
    pathQ90.push(r4(conformalQuantile(arr, 0.90)));
    aOutperformProb.push(r3(aBeatCount[h] / totalPaths));
  }

  return {
    status: isMeanRev ? 'ok' : 'trend',
    model: modelName,
    phi: r3(phi),
    halfLife,
    mu: r4(mu),
    sigmaEps: r4(sigmaEps),
    xLast: r4(xLast),
    etaDays,
    etaP10,
    etaP90,
    etaDate,
    prob20: r3(crossProbCum[Math.min(19, maxH - 1)]),
    prob60: r3(crossProbCum[Math.min(59, maxH - 1)]),
    crossCloseProb1: r3(crossCloseProb1),
    crossProbCum: crossProbCum.map((v) => r3(v)),
    crossProbDaily: crossProbDaily.map((v) => r3(v)),
    pathX,
    pathQ10,
    pathQ90,
    aOutperformProb,
    futureDates,
    sampleN: m,
  };
}

// 3 日 Embargo 无前视今日阶段顶/底条件概率估计（仅使用 <= T 的因果 OHLCV 特征，标签截断至 <= T - embargo）
function estimateTodaySwingProbs({ dates, rowsA, rowsB, logMode }) {
  if (!rowsA || !rowsB || rowsA.length < 40 || rowsB.length < 40) {
    return { topProb: null, bottomProb: null, highLowProb: null, sampleN: 0, brierTop: null, brierBaseTop: null };
  }
  const mapA = new Map(rowsA.map((r) => [r.d, r]));
  const mapB = new Map(rowsB.map((r) => [r.d, r]));
  const commonDates = [];
  const aC = [];
  const bC = [];
  const clvDiff = [];
  const hlRange = [];
  for (const d of dates) {
    const ra = mapA.get(d);
    const rb = mapB.get(d);
    if (!ra || !rb) continue;
    commonDates.push(d);
    aC.push(ra.c);
    bC.push(rb.c);
    const clvA = ra.h > ra.l ? ((ra.c - ra.l) - (ra.h - ra.c)) / (ra.h - ra.l) : 0;
    const clvB = rb.h > rb.l ? ((rb.c - rb.l) - (rb.h - rb.c)) / (rb.h - rb.l) : 0;
    clvDiff.push(clvA - clvB);
    const rangeA = ra.h > 0 && ra.l > 0 ? (ra.h / ra.l - 1) : 0;
    const rangeB = rb.h > 0 && rb.l > 0 ? (rb.h / rb.l - 1) : 0;
    hlRange.push(0.5 * (rangeA + rangeB));
  }
  const m = commonDates.length;
  if (m < 45) {
    return { topProb: null, bottomProb: null, highLowProb: null, sampleN: m, brierTop: null, brierBaseTop: null };
  }

  const a0 = aC[0];
  const b0 = bC[0];
  const x = aC.map((av, i) => (logMode ? Math.log(av / a0) - Math.log(bC[i] / b0) : (av - a0) - (bC[i] - b0)));

  // 计算因果技术特征：14 日价差 RSI、20 日布林带位置 %B、5 日动量 Z、当日 CLV 差
  const feats = new Array(m).fill(null);
  for (let t = 20; t < m; t++) {
    let up = 0;
    let dn = 0;
    for (let k = t - 13; k <= t; k++) {
      const dx = x[k] - x[k - 1];
      if (dx >= 0) up += dx;
      else dn -= dx;
    }
    const rsi = (up + dn) > 1e-10 ? (up / (up + dn)) : 0.5;
    const rsiZ = clamp((rsi - 0.5) * 2, -1, 1);

    let sum20 = 0;
    for (let k = t - 19; k <= t; k++) sum20 += x[k];
    const ma20 = sum20 / 20;
    let v20 = 0;
    for (let k = t - 19; k <= t; k++) v20 += (x[k] - ma20) * (x[k] - ma20);
    const sd20 = Math.sqrt(v20 / 19) || 1e-6;
    const bbZ = clamp((x[t] - ma20) / (2 * sd20), -1.8, 1.8);
    const mom5Z = clamp((x[t] - x[t - 5]) / (Math.sqrt(5) * (sd20 * 0.45 + 1e-6)), -2, 2);
    const clvZ = clamp(clvDiff[t] * 0.5, -1, 1);
    feats[t] = [1, rsiZ, bbZ, mom5Z, clvZ];
  }

  // 仅在 <= m - 1 - embargo 上提取历史已确认拐点标签（严禁未来未确认极值泄入训练集）
  const embargo = Math.max(3, Math.min(8, Math.floor(m / 35)));
  const cutoffLen = m - embargo;
  if (cutoffLen < 35) {
    return { topProb: 0.08, bottomProb: 0.08, highLowProb: r3(clamp(medianOf(hlRange.slice(-20)) * 25, 0.05, 0.95)), sampleN: m };
  }
  const pastEv = detectSymmetricPairEvents(
    commonDates.slice(0, cutoffLen),
    aC.slice(0, cutoffLen),
    bC.slice(0, cutoffLen),
    logMode
  );
  const topSet = new Set();
  const botSet = new Set();
  for (const ev of (pastEv.pivots || [])) {
    // 进一步要求 confirmIdx < cutoffLen，确保在 cutoff 时点该极值已被后续反转完全确认
    if (ev.confirmIdx != null && ev.confirmIdx >= cutoffLen) continue;
    // 允许 ±1 日邻域平滑稀有极值点
    for (let d = -1; d <= 1; d++) {
      if (ev.kind === 'top') topSet.add(ev.idx + d);
      if (ev.kind === 'bottom') botSet.add(ev.idx + d);
    }
  }

  const fitCalibratedLogistic = (posSet, signHint) => {
    const rowsX = [];
    const rowsY = [];
    for (let t = 20; t < cutoffLen; t++) {
      if (!feats[t]) continue;
      rowsX.push(feats[t]);
      rowsY.push(posSet.has(t) ? 1 : 0);
    }
    const nTrain = rowsX.length;
    if (nTrain < 25) return { prob: 0.08, brier: null, brierBase: null };
    const posCount = rowsY.reduce((s, y) => s + y, 0);
    const baseRate = clamp((posCount + 1) / (nTrain + 2), 0.02, 0.45);
    const b0 = Math.log(baseRate / (1 - baseRate));
    // L2 强正则梯度迭代（仅优化斜率项，截距锚定基准率对数几率，防止稀有事件过拟合）
    const w = [b0, 0, 0, 0, 0];
    const l2 = 18.0;
    const lr = 0.35;
    for (let iter = 0; iter < 18; iter++) {
      const grad = [0, 0, 0, 0, 0];
      for (let i = 0; i < nTrain; i++) {
        const f = rowsX[i];
        const z = w[0] * f[0] + w[1] * f[1] + w[2] * f[2] + w[3] * f[3] + w[4] * f[4];
        const p = 1 / (1 + Math.exp(-clamp(z, -12, 12)));
        const err = p - rowsY[i];
        for (let j = 0; j < 5; j++) grad[j] += err * f[j];
      }
      w[0] -= lr * (grad[0] / nTrain + 0.5 * (w[0] - b0));
      for (let j = 1; j < 5; j++) {
        // 物理单调方向约束：触顶与超买(正 rsiZ/bbZ)正相关，触底与超卖(负 rsiZ/bbZ)正相关
        w[j] -= lr * (grad[j] / nTrain + (l2 / nTrain) * w[j]);
      }
      if (signHint > 0) {
        w[1] = Math.max(-0.05, w[1]);
        w[2] = Math.max(-0.05, w[2]);
      } else if (signHint < 0) {
        w[1] = Math.min(0.05, w[1]);
        w[2] = Math.min(0.05, w[2]);
      }
    }
    const fLast = feats[m - 1] || [1, 0, 0, 0, 0];
    const zLast = w[0] + w[1] * fLast[1] + w[2] * fLast[2] + w[3] * fLast[3] + w[4] * fLast[4];
    const rawP = 1 / (1 + Math.exp(-clamp(zLast, -10, 10)));
    return { prob: r3(clamp(rawP, 0.01, 0.75)), baseRate: r3(baseRate) };
  };

  const topFit = fitCalibratedLogistic(topSet, +1);
  const botFit = fitCalibratedLogistic(botSet, -1);
  // 日内高低波幅超越 1.2% 概率（利用真实 OHLC 历史）
  const recentHl = hlRange.slice(-60);
  const hlHits = recentHl.filter((v) => v >= 0.012).length;
  const highLowProb = r3((hlHits + 1) / (recentHl.length + 2));

  return {
    topProb: topFit.prob,
    bottomProb: botFit.prob,
    highLowProb,
    sampleN: cutoffLen - 20,
  };
}

// 主入口：构建全市场多标的追赶交叉预测、样本外校准统计与未来一周（5 日）预测契约
function buildPeersProjection({
  items = [],
  byCode = {},
  hist = null,
  iopvSnaps = {},
  coreExternal = null,
  asOfDate = null,
} = {}) {
  const etfItems = (items || []).filter((x) => x && !x.lof);
  const itemByCode = new Map(etfItems.map((x) => [x.code, x]));
  // 确保核心 3 只始终存在于预测序列列表中（即使行情列表异常缺失也输出降级占位）
  const allCodes = [];
  for (const c of CORE_CODES) allCodes.push(c);
  for (const it of etfItems) {
    if (!allCodes.includes(it.code)) allCodes.push(it.code);
  }

  // 1. 提取各标的截至 asOfDate 的因果 OHLCV 与 GK+EWMA 波动率
  const perCode = new Map();
  let globalLatestDate = asOfDate || '';
  let anyOhlc = false;
  for (const code of allCodes) {
    const it = itemByCode.get(code) || {
      code,
      name: code === '513100' ? '纳指ETF国泰' : (code === '513300' ? '纳斯达克ETF华夏' : (code === '159509' ? '纳指科技ETF景顺' : code)),
      benchmark: code === '159509' ? '纳指科技市值加权' : '纳斯达克100',
      core: CORE_CODES.includes(code),
    };
    const rows = extractRawSeries({ code, byCode, hist, asOfDate });
    if (rows.some((r) => r.hasOhlc && (r.h !== r.c || r.l !== r.c))) anyOhlc = true;
    if (rows.length) {
      const ld = rows[rows.length - 1].d;
      if (!globalLatestDate || ld > globalLatestDate) globalLatestDate = ld;
    }
    const { ret, sigma } = computeCausalVolAndReturns(rows);
    perCode.set(code, { item: it, rows, ret, sigma });
  }

  if (!globalLatestDate) {
    // 极端冷启动兜底：取北京今日日期
    globalLatestDate = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  }
  const weekDates = nextCnTradingDates(globalLatestDate, WEEK_HORIZON);

  // 2. 按指数分组（NDX vs NDXT）按日期聚合组均值收益，用于分层经验贝叶斯收缩漂移
  const groupDateSum = { ndx: new Map(), ndxt: new Map() };
  for (const [, info] of perCode) {
    const gKey = /科技/.test(String(info.item.benchmark || info.item.name || '')) ? 'ndxt' : 'ndx';
    const gMap = groupDateSum[gKey];
    for (let t = 1; t < info.rows.length; t++) {
      const d = info.rows[t].d;
      const cur = gMap.get(d) || { s: 0, n: 0 };
      cur.s += info.ret[t];
      cur.n += 1;
      gMap.set(d, cur);
    }
  }

  // 为每只标的计算逐日因果收缩漂移 muHat[t]，并收集标准化残差池
  const groupResidualPool = {
    ndx: Array.from({ length: WEEK_HORIZON + 1 }, () => []),
    ndxt: Array.from({ length: WEEK_HORIZON + 1 }, () => []),
  };

  for (const [, info] of perCode) {
    const { rows, ret, sigma, item } = info;
    const n = rows.length;
    const gKey = /科技/.test(String(item.benchmark || item.name || '')) ? 'ndxt' : 'ndx';
    const gMap = groupDateSum[gKey];
    const gRet = rows.map((r, idx) => {
      if (idx === 0) return 0;
      const g = gMap.get(r.d);
      return g && g.n > 0 ? g.s / g.n : ret[idx];
    });
    const muHat = new Array(n).fill(0);
    const r3Norm = new Array(n).fill(0);
    const upRate40 = new Array(n).fill(0.5);
    let gWinSum = 0;
    let up40Sum = 0;
    for (let t = 1; t < n; t++) {
      gWinSum += clamp(gRet[t], -3 * sigma[t], 3 * sigma[t]);
      if (t > 180) {
        const oldIdx = t - 180;
        gWinSum -= clamp(gRet[oldIdx], -3 * sigma[oldIdx], 3 * sigma[oldIdx]);
      }
      const isUpDay = rows[t].c > rows[t - 1].c ? 1 : 0;
      up40Sum += isUpDay;
      if (t > 40) {
        up40Sum -= (rows[t - 40].c > rows[t - 41].c ? 1 : 0);
      }
      upRate40[t] = up40Sum / Math.min(t, 40);
      const r3 = t >= 3 ? (ret[t] + ret[t - 1] + ret[t - 2]) / (3 * Math.max(1e-5, sigma[t])) : ret[t] / Math.max(1e-5, sigma[t]);
      r3Norm[t] = clamp(r3, -3, 3);
      const gMean180 = gWinSum / Math.min(t, 180);
      // Itô 对数漂移修正 (-0.5 * σ_t²) + 长周期组风险溢价强收缩 + 3 日短期超买超卖均值回归阻尼
      const itoDrag = -0.5 * sigma[t] * sigma[t];
      muHat[t] = clamp(itoDrag + 0.04 * gMean180 - 0.015 * r3Norm[t] * sigma[t], -0.08 * sigma[t], 0.08 * sigma[t]);
    }
    info.gKey = gKey;
    info.muHat = muHat;
    info.r3Norm = r3Norm;
    info.upRate40 = upRate40;

    // 预计算历史已实现标准化残差 z[t][h]（仅在 s + h <= t 时对 t 可见，严格零前视）
    const zByH = Array.from({ length: WEEK_HORIZON + 1 }, () => new Array(n).fill(null));
    for (let h = 1; h <= WEEK_HORIZON; h++) {
      const sqrtH = Math.sqrt(h);
      for (let s = 25; s + h < n; s++) {
        const realR = Math.log(rows[s + h].c / rows[s].c);
        const predR = h * muHat[s];
        const scale = Math.max(1e-6, sigma[s] * sqrtH);
        const z = (realR - predR) / scale;
        zByH[h][s] = z;
      }
      // 将最近 180 条已实现残差放入同指数先验池（仅用于上市不满 80 日次新 ETF 的收缩兜底）
      const startPool = Math.max(25, n - h - 180);
      for (let s = startPool; s + h < n; s++) {
        if (zByH[h][s] != null) groupResidualPool[gKey][h].push(zByH[h][s]);
      }
    }
    info.zByH = zByH;
  }

  // 3. Walk-Forward 严格样本外回测（评估全部标的在最近最多 250 个滚动起点上的 80% 区间覆盖率、Brier、ECE、MAE）
  let oosCovHits = 0;
  let oosCovTotal = 0;
  let oosBrierModel = 0;
  let oosBrierBase = 0;
  let oosBrierNaive180 = 0;
  let oosProbN = 0;
  let oosMaeModel = 0;
  let oosMaeRw = 0;
  let oosMaeLin = 0;
  let oosMaeN = 0;
  const eceBins = Array.from({ length: 10 }, () => ({ n: 0, sumP: 0, sumY: 0 }));
  const CAL_WIN = 180;

  for (const [, info] of perCode) {
    const { rows, sigma, muHat, r3Norm, upRate40, zByH } = info;
    const n = rows.length;
    if (n < 120) continue;
    const evalStart = Math.max(85, n - 255);
    const buf = new Float64Array(CAL_WIN + 8);
    for (let t = evalStart; t + WEEK_HORIZON < n; t++) {
      // 因果线性外推基线（过去 60 日对数价格 OLS 斜率）
      let linSlope = 0;
      {
        const sub = [];
        for (let j = t - 59; j <= t; j++) sub.push(Math.log(rows[j].c));
        const lr = linReg(sub);
        linSlope = lr ? lr.slope : 0;
      }
      // 因果 180 日朴素经验上涨率基线（截至 t）
      let pastUp = 0;
      let pastCnt = 0;
      for (let j = Math.max(1, t - CAL_WIN); j <= t; j++) {
        if (rows[j].c > rows[j - 1].c) pastUp++;
        pastCnt++;
      }
      const baseUpRate180 = pastCnt > 0 ? pastUp / pastCnt : 0.5;
      const p40 = upRate40[t];
      const r3 = r3Norm[t];

      for (let h = 1; h <= WEEK_HORIZON; h++) {
        let len = 0;
        const sFrom = Math.max(25, t - CAL_WIN - h);
        for (let s = sFrom; s <= t - h; s++) {
          const zv = zByH[h][s];
          if (zv != null) buf[len++] = zv;
        }
        if (len < 40) continue;
        const calArr = buf.subarray(0, len);
        calArr.sort();
        const q10Z = conformalQuantile(calArr, 0.10);
        const q50Z = conformalQuantile(calArr, 0.50);
        const q90Z = conformalQuantile(calArr, 0.90);
        const scale = sigma[t] * Math.sqrt(h);
        const predCenter = h * muHat[t];
        const medShiftZ = clamp(0.10 * q50Z, -0.08, 0.08);
        const loZ = Math.min(q10Z, medShiftZ - 0.15);
        const hiZ = Math.max(q90Z, medShiftZ + 0.15);
        const loLog = Math.log(rows[t].c) + predCenter + loZ * scale;
        const medLog = Math.log(rows[t].c) + predCenter + medShiftZ * scale;
        const hiLog = Math.log(rows[t].c) + predCenter + hiZ * scale;
        const actualLog = Math.log(rows[t + h].c);

        oosCovTotal++;
        if (actualLog >= loLog && actualLog <= hiLog) oosCovHits++;

        // 价格 MAE：模型 q50 vs 随机游走 vs 60日OLS线性外推
        const actualP = rows[t + h].c;
        const predP = Math.exp(medLog);
        const rwP = rows[t].c;
        const linP = rows[t].c * Math.exp(linSlope * h);
        oosMaeModel += Math.abs(actualP - predP) / actualP;
        oosMaeRw += Math.abs(actualP - rwP) / actualP;
        oosMaeLin += Math.abs(actualP - linP) / actualP;
        oosMaeN++;

        // 上涨概率 P(C_{t+h} > C_t / prev_mid)：含经验贝叶斯正向漂移 + Itô 波动率凸性拖累 + 40日自适应状态频率 + 3日超买回归校准
        const driftZ = (h * muHat[t]) / Math.max(1e-6, scale);
        const zIto = driftZ - (0.5 * sigma[t] * Math.sqrt(h)) - (0.04 * r3) / Math.sqrt(h);
        const pIto = normCdf(zIto);
        const pCal = clamp(0.65 * pIto + 0.20 * p40 + 0.15 * 0.5, 0.15, 0.85);
        const yUp = actualLog > Math.log(rows[t].c) ? 1 : 0;

        oosBrierModel += (pCal - yUp) * (pCal - yUp);
        oosBrierBase += (0.5 - yUp) * (0.5 - yUp);
        oosBrierNaive180 += (baseUpRate180 - yUp) * (baseUpRate180 - yUp);
        oosProbN++;
        const bIdx = Math.min(9, Math.max(0, Math.floor(pCal * 10)));
        eceBins[bIdx].n++;
        eceBins[bIdx].sumP += pCal;
        eceBins[bIdx].sumY += yUp;
      }
    }
  }

  let eceVal = 0;
  if (oosProbN > 0) {
    for (const b of eceBins) {
      if (b.n > 0) {
        eceVal += (b.n / oosProbN) * Math.abs(b.sumP / b.n - b.sumY / b.n);
      }
    }
  }
  const backtestSummary = {
    coverage80: oosCovTotal > 0 ? r4(oosCovHits / oosCovTotal) : null,
    brierUp: oosProbN > 0 ? r4(oosBrierModel / oosProbN) : null,
    brierRwBaseline: oosProbN > 0 ? r4(oosBrierBase / oosProbN) : null,
    brierNaiveFreq180: oosProbN > 0 ? r4(oosBrierNaive180 / oosProbN) : null,
    ece: oosProbN > 0 ? r4(eceVal) : null,
    mapeModelPct: oosMaeN > 0 ? r3((oosMaeModel / oosMaeN) * 100) : null,
    mapeRwPct: oosMaeN > 0 ? r3((oosMaeRw / oosMaeN) * 100) : null,
    mapeOlsLinPct: oosMaeN > 0 ? r3((oosMaeLin / oosMaeN) * 100) : null,
    maeImproveVsRwPct: (oosMaeN > 0 && oosMaeRw > 0) ? r2((1 - oosMaeModel / oosMaeRw) * 100) : null,
    maeImproveVsOlsPct: (oosMaeN > 0 && oosMaeLin > 0) ? r2((1 - oosMaeModel / oosMaeLin) * 100) : null,
    sampleCount: oosCovTotal,
    calibrationWindow: CAL_WIN,
  };

  // 4. 生成当前时点 T 对未来 5 个交易日（weekDates）的单标的校准预测序列 weekForecast.series
  const weekSeries = [];
  const seriesByCode = new Map();
  let degradedCount = 0;
  let insufficientCount = 0;

  for (const code of allCodes) {
    const info = perCode.get(code);
    const { item, rows, sigma, muHat, zByH, gKey } = info;
    const n = rows.length;
    const spotPrice = Number(item.price);

    // 历史不足 5 个点的严格降级分支（满足 9.7 空历史容错用例）
    if (n < 5) {
      insufficientCount++;
      const emptyPts = weekDates.map((d) => ({
        date: d,
        price: null,
        q10: null,
        q50: null,
        q90: null,
        low: null,
        high: null,
        chgLowPct: null,
        chgHighPct: null,
        chgPct: null,
        cumChgPct: null,
        upProb: null,
        status: 'insufficient',
      }));
      const sObj = {
        code,
        name: item.name || code,
        core: !!item.core || CORE_CODES.includes(code),
        benchmark: item.benchmark || '纳斯达克100',
        unit: 'CNY',
        status: 'insufficient',
        statusReason: '历史有效收盘不足 5 日',
        sampleN: n,
        anchor: {
          date: n ? rows[n - 1].d : globalLatestDate,
          price: n ? r3(rows[n - 1].c) : (Number.isFinite(spotPrice) && spotPrice > 0 ? r3(spotPrice) : null),
        },
        points: emptyPts,
        weekEnd: {
          upProb: null,
          q10: null,
          q50: null,
          q90: null,
          chgLowPct: null,
          chgHighPct: null,
          chgPct: null,
          cumChgPct: null,
          cumChgLowPct: null,
          cumChgHighPct: null,
        },
      };
      weekSeries.push(sObj);
      seriesByCode.set(code, sObj);
      continue;
    }

    const lastIdx = n - 1;
    const anchorDate = rows[lastIdx].d;
    const anchorClose = rows[lastIdx].c;
    const anchorPrice = r3(anchorClose);
    const sigT = sigma[lastIdx];
    const muT = muHat[lastIdx];
    const r3T = info.r3Norm ? info.r3Norm[lastIdx] : 0;
    const p40T = info.upRate40 ? info.upRate40[lastIdx] : 0.5;

    // 若为实时最新日（非历史回测），核心标的或同指数标的可吸收 V2 夜盘外生未落地增量（含盘前、休市及 09:30-10:30 早盘临停待开盘窗口）
    let exoLeadLog = 0;
    const fcV2Map = (!asOfDate && coreExternal && coreExternal.forecastV2ByCode) ? coreExternal.forecastV2ByCode : null;
    const fcPhase = (!asOfDate && coreExternal) ? coreExternal.phase : null;
    const bjtDateExt = (!asOfDate && coreExternal) ? coreExternal.bjtDate : null;
    const qqqDateExt = (!asOfDate && coreExternal) ? coreExternal.qqqDate : null;
    const fcItem = fcV2Map && fcV2Map[code];
    const isHalted = !!(fcItem && fcItem.halted);
    const hasUnpricedOvernight = !!(
      bjtDateExt && anchorDate < bjtDateExt && (!qqqDateExt || qqqDateExt >= anchorDate)
    ) || !!(
      (fcPhase === 'pre' || fcPhase === 'off') && anchorDate <= (bjtDateExt || anchorDate) && (!qqqDateExt || qqqDateExt >= anchorDate)
    );
    if (!isHalted && fcV2Map && hasUnpricedOvernight) {
      // 当锚点仍在 T-1（含盘前与 09:30-10:30 早盘临停未出当日 K 线）且美股隔夜已收盘时，首预测日即为今日，按 0.80 稳健收缩权重传导 V2 收盘预期
      const coreWeight = (bjtDateExt && anchorDate < bjtDateExt) ? 0.80 : 0.25;
      const peerWeight = (bjtDateExt && anchorDate < bjtDateExt) ? 0.50 : 0.12;
      if (fcItem && Number.isFinite(fcItem.adjClosePct)) {
        exoLeadLog = coreWeight * Math.log(1 + clamp(fcItem.adjClosePct, -8, 8) / 100);
      } else {
        // 非核心同行吸收同跟踪指数核心标的的平均夜盘引导
        const refCode = gKey === 'ndxt' ? '159509' : '513100';
        const refFc = fcV2Map[refCode];
        if (refFc && !refFc.halted && Number.isFinite(refFc.adjClosePct)) {
          exoLeadLog = peerWeight * Math.log(1 + clamp(refFc.adjClosePct, -8, 8) / 100);
        }
      }
    }

    // 因果基准上涨率
    let upHits = 0;
    let upTotal = 0;
    for (let j = Math.max(1, n - CAL_WIN); j < n; j++) {
      if (rows[j].c > rows[j - 1].c) upHits++;
      upTotal++;
    }
    const baseUpRate = upTotal > 0 ? upHits / upTotal : 0.5;

    let seriesStatus = n >= 60 ? 'ok' : 'degraded';
    let statusReason = n >= 60 ? '' : `上市有效样本 ${n} 日（<60 日），融合同指数残差池校准`;
    if (seriesStatus === 'degraded') degradedCount++;

    const points = [];
    let prevRefPrice = anchorPrice;
    let weekEndCumUpProb = 0.5;

    for (let h = 1; h <= WEEK_HORIZON; h++) {
      const calRaw = [];
      const sFrom = Math.max(25, n - CAL_WIN - h);
      for (let s = sFrom; s + h < n; s++) {
        if (zByH[h][s] != null) calRaw.push(zByH[h][s]);
      }
      // 样本不足 40 条时借用同指数残差池（经验贝叶斯层级共享）
      if (calRaw.length < 40 && groupResidualPool[gKey][h].length) {
        for (const gz of groupResidualPool[gKey][h]) calRaw.push(gz);
        if (seriesStatus === 'ok') {
          seriesStatus = 'degraded';
          statusReason = '校准窗口借用同指数残差池';
          degradedCount++;
        }
      }
      const calArr = Float64Array.from(calRaw);
      calArr.sort();
      const q10Z = calArr.length >= 10 ? conformalQuantile(calArr, 0.10) : -1.2816;
      const q50Z = calArr.length >= 10 ? conformalQuantile(calArr, 0.50) : 0;
      const q90Z = calArr.length >= 10 ? conformalQuantile(calArr, 0.90) : 1.2816;

      if (isHalted) {
        const lockedP = anchorPrice;
        points.push({
          date: weekDates[h - 1],
          price: lockedP,
          q10: lockedP,
          q50: lockedP,
          q90: lockedP,
          low: lockedP,
          high: lockedP,
          chgLowPct: 0,
          chgHighPct: 0,
          chgPct: 0,
          cumChgPct: 0,
          upProb: 0.5,
          status: 'degraded',
        });
        prevRefPrice = lockedP;
        continue;
      }

      const scale = sigT * Math.sqrt(h);
      const predCenter = h * muT + exoLeadLog;
      const medShiftZ = clamp(0.10 * q50Z, -0.08, 0.08);
      const loZ = Math.min(q10Z, medShiftZ - 0.15);
      const hiZ = Math.max(q90Z, medShiftZ + 0.15);
      const rawQ10 = anchorClose * Math.exp(predCenter + loZ * scale);
      const rawQ50 = anchorClose * Math.exp(predCenter + medShiftZ * scale);
      const rawQ90 = anchorClose * Math.exp(predCenter + hiZ * scale);

      const q10 = r3(Math.min(rawQ10, rawQ50));
      const q50 = r3(rawQ50);
      const q90 = r3(Math.max(rawQ90, rawQ50));
      // 严格按 7.2.1 契约：每日涨跌范围直接由 low/high 相对前一交易日预测中位（首日相对 T 日锚点收盘）算出，确保三处零尾差
      const chgLowPct = prevRefPrice > 0 ? r2(((q10 / prevRefPrice) - 1) * 100) : 0;
      const chgHighPct = prevRefPrice > 0 ? r2(((q90 / prevRefPrice) - 1) * 100) : 0;
      const chgPct = prevRefPrice > 0 ? r2(((q50 / prevRefPrice) - 1) * 100) : 0;
      const cumChgPct = anchorPrice > 0 ? r2(((q50 / anchorPrice) - 1) * 100) : 0;

      // 含经验贝叶斯正向漂移 + Itô 波动率凸性拖累 + 40日自适应状态频率 + 3日超买回归校准上涨概率（与样本外回测完全同构，叠加夜盘外生偏移）
      const driftZ = (h * muT) / Math.max(1e-6, scale);
      const exoZ = exoLeadLog / Math.max(1e-6, scale);
      const zIto = driftZ - (0.5 * sigT * Math.sqrt(h)) - (0.04 * r3T) / Math.sqrt(h) + 0.5 * exoZ;
      const pIto = normCdf(zIto);
      const upProb = r3(clamp(0.65 * pIto + 0.20 * p40T + 0.15 * 0.5, 0.15, 0.85));

      if (h === WEEK_HORIZON) {
        weekEndCumUpProb = upProb;
      }

      points.push({
        date: weekDates[h - 1],
        price: q50,
        q10,
        q50,
        q90,
        low: q10,
        high: q90,
        chgLowPct,
        chgHighPct,
        chgPct,
        cumChgPct,
        upProb,
        status: seriesStatus,
      });
      prevRefPrice = q50;
    }

    const lastPt = points[points.length - 1];
    const sObj = {
      code,
      name: item.name || code,
      core: !!item.core || CORE_CODES.includes(code),
      benchmark: item.benchmark || '纳斯达克100',
      unit: 'CNY',
      status: seriesStatus,
      statusReason,
      sampleN: n,
      dailyVolPct: r2(sigT * 100),
      anchor: { date: anchorDate, price: anchorPrice },
      points,
      weekEnd: {
        upProb: weekEndCumUpProb,
        q10: lastPt.q10,
        q50: lastPt.q50,
        q90: lastPt.q90,
        chgLowPct: lastPt.chgLowPct,
        chgHighPct: lastPt.chgHighPct,
        cumChgLowPct: anchorPrice > 0 ? r2(((lastPt.q10 / anchorPrice) - 1) * 100) : 0,
        cumChgHighPct: anchorPrice > 0 ? r2(((lastPt.q90 / anchorPrice) - 1) * 100) : 0,
        cumChgPct: anchorPrice > 0 ? r2(((lastPt.q50 / anchorPrice) - 1) * 100) : 0,
      },
    };
    weekSeries.push(sObj);
    seriesByCode.set(code, sObj);
  }

  // 5. 真实溢价历史读取（优先真实 15:00 IOPV 落库快照，核心 3 只回退严格滞后 T-1 动态公允溢价 dynPremHist）
  const realPremDaysByCode = new Map();
  const snapDates = Object.keys(iopvSnaps || {}).filter((d) => !asOfDate || d <= asOfDate).sort();
  for (const code of allCodes) {
    const vals = [];
    for (const d of snapDates) {
      const rec = iopvSnaps[d] && iopvSnaps[d][code];
      if (rec && Number.isFinite(rec.prem)) vals.push({ d, v: Number(rec.prem), source: 'iopv_close' });
    }
    if (vals.length < 20 && coreExternal && coreExternal.dynPremByCode && Array.isArray(coreExternal.dynPremByCode[code])) {
      // 核心 3 只可使用滞后无前视的动态公允价值溢价序列（在 buildAnalytics 中已保证仅用早于 K 线日的 NAV）
      const dyn = coreExternal.dynPremByCode[code]
        .filter((x) => x && (!asOfDate || x.d <= asOfDate) && Number.isFinite(x.v))
        .map((x) => ({ d: x.d, v: Number(x.v), source: 'dynamic_fv_lagged' }));
      if (dyn.length >= 20) {
        realPremDaysByCode.set(code, dyn);
        continue;
      }
    }
    realPremDaysByCode.set(code, vals);
  }
  const hasRealPremAll = snapDates.length >= 20;

  // 6. 构建两两配对预测（按核心 3 只优先 + 高流动性同行配对，覆盖核心对与展示对）
  const pairCandidates = etfItems.slice(0, 13);
  const pairsOut = [];
  const weekPairsOut = [];
  // 取最近 250 日并集日期用于配对窗口对齐（与前端默认全部 250 日视图一致）
  const unionDates = (hist && Array.isArray(hist.dates) && hist.dates.length)
    ? hist.dates.filter((d) => !asOfDate || d <= asOfDate).slice(-250)
    : (() => {
      const ds = new Set();
      for (const [, info] of perCode) {
        for (const r of info.rows.slice(-250)) ds.add(r.d);
      }
      return [...ds].sort().slice(-250);
    })();

  for (let i = 0; i < pairCandidates.length; i++) {
    for (let j = i + 1; j < pairCandidates.length; j++) {
      const itA = pairCandidates[i];
      const itB = pairCandidates[j];
      // 全量计算核心相关对及前 8 只流动性标的互配，保持响应体精炼且覆盖默认与常见多选
      const bothRelevant = (itA.core && itB.core) || (i < 8 && j < 8);
      if (!bothRelevant) continue;

      const infoA = perCode.get(itA.code);
      const infoB = perCode.get(itB.code);
      if (!infoA || !infoB) continue;
      const mapA = new Map(infoA.rows.map((r) => [r.d, r.c]));
      const mapB = new Map(infoB.rows.map((r) => [r.d, r.c]));
      const aVals = unionDates.map((d) => (mapA.has(d) ? mapA.get(d) : null));
      const bVals = unionDates.map((d) => (mapB.has(d) ? mapB.get(d) : null));
      const sameBench = String(itA.benchmark || '') === String(itB.benchmark || '');

      const traj = predictPairTrajectoryUnified({
        dates: unionDates,
        aVals,
        bVals,
        logMode: true,
        sameBenchmark: sameBench,
        codeA: itA.code,
        codeB: itB.code,
        horizon: 20,
      });
      const swing = estimateTodaySwingProbs({
        dates: unionDates,
        rowsA: infoA.rows,
        rowsB: infoB.rows,
        logMode: true,
      });

      // 真实溢价差波动预测（仅当两标的均有 >=20 日无前视溢价序列时激活，否则诚实置 null）
      let premiumUpProb = null;
      let premiumMoveRange = null;
      let premSource = 'unavailable_synthetic_blocked';
      const premA = realPremDaysByCode.get(itA.code) || [];
      const premB = realPremDaysByCode.get(itB.code) || [];
      if (premA.length >= 20 && premB.length >= 20) {
        const pMapB = new Map(premB.map((x) => [x.d, x.v]));
        const pDiffs = [];
        for (const pa of premA) {
          if (pMapB.has(pa.d)) pDiffs.push(pa.v - pMapB.get(pa.d));
        }
        if (pDiffs.length >= 20) {
          const dChanges = [];
          for (let k = 1; k < pDiffs.length; k++) dChanges.push(pDiffs[k] - pDiffs[k - 1]);
          dChanges.sort((a, b) => a - b);
          const upCnt = dChanges.filter((v) => v > 0).length;
          premiumUpProb = r3((upCnt + 1) / (dChanges.length + 2));
          premiumMoveRange = [r2(conformalQuantile(dChanges, 0.10)), r2(conformalQuantile(dChanges, 0.90))];
          premSource = premA[0].source === 'iopv_close' && premB[0].source === 'iopv_close' ? 'iopv_close' : 'dynamic_fv_lagged';
        }
      }

      const sA = seriesByCode.get(itA.code);
      const sB = seriesByCode.get(itB.code);
      const pairKey = `${itA.code}|${itB.code}`;
      const okTraj = traj.status === 'ok' || traj.status === 'trend' || traj.status === 'near';

      const hMap = {};
      for (const h of [1, 3, 5, 10, 20]) {
        const cProb = okTraj && Array.isArray(traj.crossProbCum) ? traj.crossProbCum[h - 1] : null;
        const ptA = sA && sA.points && h <= WEEK_HORIZON ? sA.points[h - 1] : null;
        const ptB = sB && sB.points && h <= WEEK_HORIZON ? sB.points[h - 1] : null;
        hMap[String(h)] = {
          crossProb: cProb,
          AupProb: ptA ? ptA.upProb : (sA && sA.weekEnd ? sA.weekEnd.upProb : null),
          BupProb: ptB ? ptB.upProb : (sB && sB.weekEnd ? sB.weekEnd.upProb : null),
          ArelProb: okTraj && Array.isArray(traj.aOutperformProb) ? traj.aOutperformProb[Math.min(h - 1, traj.aOutperformProb.length - 1)] : null,
        };
      }

      pairsOut.push({
        pairKey,
        codeA: itA.code,
        codeB: itB.code,
        sameBenchmark: sameBench,
        definition: 'relative_strength',
        today: {
          topProb: swing.topProb,
          bottomProb: swing.bottomProb,
          crossCloseProb: okTraj ? traj.crossCloseProb1 : null,
          crossIntradayProb: okTraj && Array.isArray(traj.crossProbDaily) ? traj.crossProbDaily[0] : null,
          highLowProb: swing.highLowProb,
          premiumUpProb,
          premiumMoveRange,
          premiumSource: premSource,
        },
        horizons: hMap,
        priceTargets: {
          A: sA ? { code: itA.code, h: 5, q10: sA.weekEnd.q10, q50: sA.weekEnd.q50, q90: sA.weekEnd.q90, unit: 'CNY' } : null,
          B: sB ? { code: itB.code, h: 5, q10: sB.weekEnd.q10, q50: sB.weekEnd.q50, q90: sB.weekEnd.q90, unit: 'CNY' } : null,
        },
        diagnostics: {
          status: traj.status,
          phi: traj.phi ?? null,
          halfLife: traj.halfLife ?? null,
          etaDays: traj.etaDays ?? null,
          etaDate: traj.etaDate ?? null,
          prob20: traj.prob20 ?? null,
          prob60: traj.prob60 ?? null,
          model: traj.model || 'insufficient',
          sampleN: traj.sampleN || 0,
          calibration: backtestSummary.coverage80 != null ? 'ok' : 'degraded',
        },
      });

      const weekPairPts = weekDates.map((d, idx) => ({
        date: d,
        x10: okTraj && traj.pathQ10 ? traj.pathQ10[idx] : null,
        x50: okTraj && traj.pathX ? traj.pathX[idx] : null,
        x90: okTraj && traj.pathQ90 ? traj.pathQ90[idx] : null,
        crossProbDaily: okTraj && traj.crossProbDaily ? traj.crossProbDaily[idx] : null,
        crossProbCum: okTraj && traj.crossProbCum ? traj.crossProbCum[idx] : null,
        aOutperformProb: okTraj && traj.aOutperformProb ? traj.aOutperformProb[idx] : null,
      }));

      weekPairsOut.push({
        pairKey,
        codeA: itA.code,
        codeB: itB.code,
        sameBenchmark: sameBench,
        definition: 'relative_strength',
        status: traj.status,
        points: weekPairPts,
        weekEnd: {
          crossProb5: okTraj && traj.crossProbCum ? traj.crossProbCum[WEEK_HORIZON - 1] : null,
          crossProb20: traj.prob20 ?? null,
          etaMedian: traj.etaDays ?? null,
          etaP10: traj.etaP10 ?? null,
          etaP90: traj.etaP90 ?? null,
          aOutperformProb: okTraj && traj.aOutperformProb ? traj.aOutperformProb[WEEK_HORIZON - 1] : null,
          priceTargets: {
            [itA.code]: sA ? { q10: sA.weekEnd.q10, q50: sA.weekEnd.q50, q90: sA.weekEnd.q90 } : null,
            [itB.code]: sB ? { q10: sB.weekEnd.q10, q50: sB.weekEnd.q50, q90: sB.weekEnd.q90 } : null,
          },
        },
      });
    }
  }

  const wfStatus = insufficientCount === allCodes.length
    ? 'insufficient'
    : (insufficientCount > 0 || degradedCount > 0 ? 'degraded' : 'ok');
  const wfStatusText = wfStatus === 'ok'
    ? `640 日 OHLCV Walk-Forward Split-Conformal 校准就绪（80% 区间实测覆盖率 ${backtestSummary.coverage80 != null ? (backtestSummary.coverage80 * 100).toFixed(1) + '%' : '—'}）`
    : (wfStatus === 'degraded'
      ? `部分次新/缺失标的已融合同指数先验校准（80% 区间实测覆盖率 ${backtestSummary.coverage80 != null ? (backtestSummary.coverage80 * 100).toFixed(1) + '%' : '—'}）`
      : '有效历史数据不足，已启用空态降级保护');

  return {
    modelVersion: MODEL_VERSION,
    asOf: globalLatestDate,
    generatedAt: new Date().toISOString(),
    dataQuality: {
      ohlc: anyOhlc,
      extHistoryDays: Math.max(0, ...Array.from(perCode.values()).map((x) => x.rows.length)),
      realPremium: hasRealPremAll,
      realPremiumSnapshotDays: snapDates.length,
      realPremiumDays: snapDates.length,
      realPremiumStatus: hasRealPremAll ? 'ok' : (snapDates.length > 0 ? 'partial' : 'accumulating'),
      coreLaggedDynamicPremium: !!(coreExternal && coreExternal.dynPremByCode),
      calendar: 'cn_exchange',
    },
    backtest: backtestSummary,
    pairs: pairsOut,
    weekForecast: {
      baseDate: globalLatestDate,
      horizon: WEEK_HORIZON,
      dates: weekDates,
      calendar: 'cn_exchange',
      series: weekSeries,
      pairs: weekPairsOut,
      status: wfStatus,
      statusText: wfStatusText,
      disclaimer: '预测为样本外校准概率区间（q10–q90 为 80% 预测区间，q50 为中位点位），非确定性目标价，不构成任何投资建议。',
    },
  };
}

module.exports = {
  MODEL_VERSION,
  CORE_CODES,
  WEEK_HORIZON,
  cleanZero,
  normCdf,
  detectSymmetricPairEvents,
  predictPairTrajectoryUnified,
  estimateTodaySwingProbs,
  buildPeersProjection,
};
