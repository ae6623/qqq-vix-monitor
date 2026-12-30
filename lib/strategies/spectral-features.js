'use strict';

/**
 * 极简频域曲率特征与轻量化线性分类器（零第三方依赖，纯 JS 数学实现）。
 *
 * 灵感来源：二阶导曲率（X * gradient(gradient(X))）+ 低频 DFT 骨架过滤高频毛刺 + 极简线性点积推理。
 * 单一共享来源，供以下模块复用：
 *   1. lib/strategies/kline-analog-core.js（相似 K 线形态匹配接入频域曲率维度）
 *   2. lib/etf-v2-factors.js（纳指 ETF V2 极简频域曲率校验因子）
 *   3. scripts/backtest-spectral-etf.js（Walk-forward 样本外离线回测与权重校准）
 */

const EPS = 1e-9;
const TWO_PI = Math.PI * 2;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function zNormalize(series) {
  const n = Array.isArray(series) ? series.length : 0;
  if (n === 0) return [];
  let sum = 0;
  for (let i = 0; i < n; i++) sum += series[i];
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = series[i] - mean;
    sq += d * d;
  }
  const std = Math.sqrt(sq / n);
  const out = new Array(n);
  if (!(std > EPS)) {
    for (let i = 0; i < n; i++) out[i] = 0;
    return out;
  }
  for (let i = 0; i < n; i++) out[i] = (series[i] - mean) / std;
  return out;
}

/**
 * 离散二阶导加权曲率：S[i] = z[i] * d²z[i]
 * 对应 X * gradient(gradient(X))，用于突出「加速赶顶 / 减速筑底」等曲率拐点。
 */
function secondOrderCurvature(series) {
  const z = zNormalize(series);
  const n = z.length;
  if (n < 3) return z.slice();
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let d2;
    if (i === 0) {
      d2 = z[2] - 2 * z[1] + z[0];
    } else if (i === n - 1) {
      d2 = z[n - 1] - 2 * z[n - 2] + z[n - 3];
    } else {
      d2 = z[i + 1] - 2 * z[i] + z[i - 1];
    }
    out[i] = z[i] * d2;
  }
  return out;
}

/**
 * 实数序列的低频离散傅里叶变换（DFT）前 K 个谐波（实部 + 虚部），滤除高频毛刺噪声。
 * 返回长度 2 * K 的数组：[Re_1, Im_1, Re_2, Im_2, ..., Re_K, Im_K]。
 */
function lowFreqDftSkeleton(series, maxHarmonics = 4) {
  const n = Array.isArray(series) ? series.length : 0;
  const kMax = Math.max(1, Math.min(maxHarmonics, Math.floor(n / 2)));
  const out = new Array(maxHarmonics * 2).fill(0);
  if (n < 4) return out;

  const invN = 1 / n;
  for (let k = 1; k <= kMax; k++) {
    let re = 0;
    let im = 0;
    const step = (TWO_PI * k) * invN;
    for (let t = 0; t < n; t++) {
      const ang = step * t;
      const v = series[t];
      re += v * Math.cos(ang);
      im -= v * Math.sin(ang);
    }
    out[(k - 1) * 2] = re * invN;
    out[(k - 1) * 2 + 1] = im * invN;
  }
  return out;
}

function l2Normalize(vec) {
  let sq = 0;
  for (let i = 0; i < vec.length; i++) sq += vec[i] * vec[i];
  const norm = Math.sqrt(sq);
  if (!(norm > EPS)) return vec.slice();
  return vec.map((v) => v / norm);
}

/**
 * 提取窗口的「低频波形 + 二阶曲率频域」联合特征向量（L2 归一化，默认 16 维）。
 */
function extractSpectralVector(series, maxHarmonics = 4) {
  const z = zNormalize(series);
  const curv = secondOrderCurvature(series);
  const priceSpec = lowFreqDftSkeleton(z, maxHarmonics);
  const curvSpec = lowFreqDftSkeleton(curv, maxHarmonics);
  // 曲率频域权重 0.75，平衡主波形与拐点曲率
  const combined = priceSpec.concat(curvSpec.map((v) => v * 0.75));
  return l2Normalize(combined);
}

function dotCosine(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 1) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na > EPS && nb > EPS ? dot / Math.sqrt(na * nb) : 0;
}

/** 计算两段价格序列在频域曲率空间的余弦相似度（范围 [-1, 1]） */
function spectralSimilarity(seriesA, seriesB, maxHarmonics = 4) {
  if (!seriesA || !seriesB || seriesA.length < 6 || seriesB.length < 6) return 0;
  const va = extractSpectralVector(seriesA, maxHarmonics);
  const vb = extractSpectralVector(seriesB, maxHarmonics);
  return dotCosine(va, vb);
}

/**
 * 从最近收盘价序列（建议 >= 25 根日线）提取 8 维频域曲率微特征，供极简线性分类器推理。
 * 返回长度 8 的数值数组，所有维度天然有界且零未来函数。
 */
function extractBarSpectralFeatures(closes) {
  if (!Array.isArray(closes) || closes.length < 22) return null;
  const win = closes.slice(-21);
  const n = win.length;
  const last = win[n - 1];
  const prev5 = win[n - 6];
  const prev20 = win[0];
  if (!(last > 0) || !(prev5 > 0) || !(prev20 > 0)) return null;

  // 日收益率与 20 日波动率
  const rets = [];
  for (let i = 1; i < n; i++) {
    rets.push(Math.log(win[i] / Math.max(win[i - 1], EPS)));
  }
  let meanR = 0;
  for (const r of rets) meanR += r;
  meanR /= rets.length;
  let varR = 0;
  for (const r of rets) varR += (r - meanR) * (r - meanR);
  const vol20 = Math.sqrt(varR / rets.length) + 1e-4;

  const ret5 = clamp((last / prev5 - 1) / (vol20 * Math.sqrt(5)), -3, 3);
  const ret20 = clamp((last / prev20 - 1) / (vol20 * Math.sqrt(20)), -3, 3);

  const z = zNormalize(win);
  const curv = secondOrderCurvature(win);
  const curvTail3 = (curv[n - 1] + curv[n - 2] + curv[n - 3]) / 3;
  const curvPrev3 = (curv[n - 4] + curv[n - 5] + curv[n - 6]) / 3;
  const curvAccel = clamp(curvTail3 - curvPrev3, -3, 3);

  const priceSpec = lowFreqDftSkeleton(z, 4);
  const curvSpec = lowFreqDftSkeleton(curv, 3);

  // 低频能量占比（前 3 阶谐波能量 / 总能量）：区分顺畅趋势 vs 高频震荡毛刺
  let lowEnergy = 0;
  for (let k = 0; k < 6; k++) lowEnergy += priceSpec[k] * priceSpec[k];
  let totalVar = 0;
  for (let i = 0; i < n; i++) totalVar += z[i] * z[i];
  const lowFreqRatio = clamp((2 * lowEnergy) / Math.max(totalVar / n, EPS), 0, 1.2);

  return [
    ret5,                                     // 0: 5日波动标准化动量
    ret20,                                    // 1: 20日波动标准化趋势
    clamp(curvTail3, -3, 3),                  // 2: 近3日二阶曲率（加速/拐点）
    curvAccel,                                // 3: 曲率加速度变化
    clamp(priceSpec[1] * 2.5, -3, 3),         // 4: 主波形低频相位（Im_1）
    clamp((curvSpec[0] + curvSpec[2]) * 3, -3, 3), // 5: 曲率低频凸性（Re_1 + Re_2）
    clamp(lowFreqRatio - 0.5, -1, 1),         // 6: 低频信噪比（趋势纯净度）
    clamp(z[n - 1], -3, 3),                   // 7: 20日均值回归 Z-score
  ];
}

function sigmoid(x) {
  if (x >= 20) return 1;
  if (x <= -20) return 0;
  return 1 / (1 + Math.exp(-x));
}

/**
 * 极简 L2 正则化逻辑回归（纯 JS 梯度下降，用于离线 Walk-forward 拟合与校准）。
 */
function fitRidgeLogistic(X, y, opts = {}) {
  const n = X.length;
  if (!n) return null;
  const d = X[0].length;
  const lambda = opts.lambda != null ? opts.lambda : 1.5;
  const lr = opts.lr != null ? opts.lr : 0.08;
  const epochs = opts.epochs != null ? opts.epochs : 260;

  // 特征标准化参数
  const mean = new Array(d).fill(0);
  const std = new Array(d).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < d; j++) mean[j] += X[i][j];
  }
  for (let j = 0; j < d; j++) mean[j] /= n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < d; j++) {
      const diff = X[i][j] - mean[j];
      std[j] += diff * diff;
    }
  }
  for (let j = 0; j < d; j++) {
    std[j] = Math.sqrt(std[j] / n);
    if (!(std[j] > EPS)) std[j] = 1;
  }

  const Xs = X.map((row) => row.map((v, j) => (v - mean[j]) / std[j]));
  const weights = new Array(d).fill(0);
  let bias = 0;

  for (let ep = 0; ep < epochs; ep++) {
    const gradW = new Array(d).fill(0);
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      let z = bias;
      for (let j = 0; j < d; j++) z += weights[j] * Xs[i][j];
      const err = sigmoid(z) - y[i];
      gradB += err;
      for (let j = 0; j < d; j++) gradW[j] += err * Xs[i][j];
    }
    bias -= (lr * gradB) / n;
    for (let j = 0; j < d; j++) {
      weights[j] -= lr * (gradW[j] / n + (lambda * weights[j]) / n);
    }
  }

  return {
    bias: Math.round(bias * 10000) / 10000,
    weights: weights.map((w) => Math.round(w * 10000) / 10000),
    mean: mean.map((m) => Math.round(m * 10000) / 10000),
    std: std.map((s) => Math.round(s * 10000) / 10000),
  };
}

/**
 * 极简微分类器推理：单次 O(d) 点积 + sigmoid（< 0.01ms）。
 */
function evalMicroClassifier(features, model) {
  if (!Array.isArray(features) || !model || !Array.isArray(model.weights)) return null;
  const d = Math.min(features.length, model.weights.length);
  let logit = Number(model.bias) || 0;
  for (let j = 0; j < d; j++) {
    const m = model.mean ? model.mean[j] : 0;
    const s = model.std && model.std[j] > EPS ? model.std[j] : 1;
    const x = (features[j] - m) / s;
    logit += model.weights[j] * x;
  }
  const probUp = sigmoid(logit);
  return {
    probUp: Math.round(probUp * 1000) / 1000,
    edge: Math.round((probUp - 0.5) * 2000) / 1000, // [-1, +1]
    logit: Math.round(logit * 1000) / 1000,
  };
}

module.exports = {
  zNormalize,
  secondOrderCurvature,
  lowFreqDftSkeleton,
  extractSpectralVector,
  spectralSimilarity,
  extractBarSpectralFeatures,
  fitRidgeLogistic,
  evalMicroClassifier,
};
