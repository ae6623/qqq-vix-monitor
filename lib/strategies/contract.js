'use strict';

/**
 * 全站策略统一契约：所有策略模块通过 defineStrategy 声明元数据与 evaluate，
 * 入参使用统一字段（bars/series/points/rows/state/context/params 等），
 * 出参统一为 { ok, strategyId, name, asOf, signal, score, exposure, confidence, reasons, metrics, detail, error }。
 */

const CONTRACT_VERSION = 'strategy-contract-1.0';

const INPUT_FIELDS = [
  'asOf', 'symbol', 'bars', 'weeklyBars', 'min30Bars', 'series', 'points', 'rows',
  'state', 'market', 'context', 'params',
];

const OUTPUT_FIELDS = [
  'ok', 'strategyId', 'name', 'asOf', 'signal', 'score', 'exposure',
  'confidence', 'reasons', 'metrics', 'detail', 'error',
];

const SIGNAL_VALUES = ['bullish', 'bearish', 'neutral'];
const CATEGORY_VALUES = ['quant', 'macro', 'thematic'];

const SIGNAL_ALIASES = {
  bullish: 'bullish', bearish: 'bearish', neutral: 'neutral',
  long: 'bullish', short: 'bearish', buy: 'bullish', sell: 'bearish',
  up: 'bullish', down: 'bearish', warn: 'neutral', flat: 'neutral', sky: 'neutral',
  add: 'bullish', reduce: 'bearish', hold: 'neutral',
};

function normalizeSignal(value) {
  if (value == null) return 'neutral';
  const key = String(value).trim().toLowerCase();
  return SIGNAL_ALIASES[key] || 'neutral';
}

function finiteOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function asOfFromBars(bars) {
  if (!Array.isArray(bars) || !bars.length) return null;
  const last = bars[bars.length - 1];
  if (!last || typeof last !== 'object') return null;
  const date = last.date || last.t || last.d || null;
  return date == null ? null : String(date).slice(0, 10);
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function validateText(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`策略元数据缺少 ${label}`);
  }
}

function validateStrategy(def) {
  if (!isPlainObject(def)) throw new Error('策略定义必须是对象');
  validateText(def.id, 'id');
  if (!/^[a-z0-9_]+$/.test(def.id)) throw new Error(`策略 id 非法: ${def.id}`);
  validateText(def.group, 'group');
  validateText(def.groupLabel, 'groupLabel');
  validateText(def.name, 'name');
  validateText(def.summary, 'summary');
  validateText(def.definition, 'definition');
  if (!Array.isArray(def.standards) || !def.standards.length) throw new Error(`策略 ${def.id} 缺少 standards`);
  if (!Array.isArray(def.formulas) || !def.formulas.length) throw new Error(`策略 ${def.id} 缺少 formulas`);
  if (!isPlainObject(def.example) || !def.example.scenario || !def.example.result) {
    throw new Error(`策略 ${def.id} 缺少 example.scenario / example.result`);
  }
  if (!isPlainObject(def.tab) || !def.tab.href || !def.tab.label || !def.tab.module) {
    throw new Error(`策略 ${def.id} 缺少 tab 位置信息`);
  }
  if (!String(def.tab.anchor || '').startsWith('#')) {
    throw new Error(`策略 ${def.id} 缺少 tab.anchor 锚点`);
  }
  if (!isPlainObject(def.codeRef) || !def.codeRef.file) {
    throw new Error(`策略 ${def.id} 缺少 codeRef`);
  }
  if (typeof def.evaluate !== 'function') throw new Error(`策略 ${def.id} 缺少 evaluate`);
}

function normalizeOutput(def, raw, input) {
  const r = isPlainObject(raw) ? raw : {};
  const ok = r.ok !== false;
  const detail = isPlainObject(r.detail) ? r.detail : {};
  const metrics = isPlainObject(r.metrics) ? r.metrics : {};
  const reasons = Array.isArray(r.reasons)
    ? r.reasons.map((x) => String(x)).filter(Boolean)
    : (r.reason ? [String(r.reason)] : []);
  const asOf = r.asOf != null
    ? String(r.asOf).slice(0, 10)
    : (input && input.asOf != null ? String(input.asOf).slice(0, 10) : (asOfFromBars(input && input.bars) || null));
  const out = {
    ok,
    strategyId: def.id,
    name: def.name,
    asOf,
    signal: normalizeSignal(r.signal),
    score: finiteOrNull(r.score),
    exposure: finiteOrNull(r.exposure),
    confidence: finiteOrNull(r.confidence),
    reasons,
    metrics,
    detail,
    error: r.error != null ? String(r.error) : null,
  };
  if (!ok && !out.error) out.error = '策略执行失败';
  return out;
}

function defineStrategy(def) {
  validateStrategy(def);
  const evaluate = def.evaluate;
  const category = CATEGORY_VALUES.includes(def.category) ? def.category : 'quant';
  const wrapped = Object.assign({}, def, {
    category,
    evaluate(input) {
      let safeInput = isPlainObject(input) ? input : {};
      if (!isPlainObject(safeInput)) safeInput = {};
      try {
        return normalizeOutput(def, evaluate(safeInput), safeInput);
      } catch (e) {
        return normalizeOutput(def, {
          ok: false,
          error: String((e && e.message) || e || '策略执行失败'),
        }, safeInput);
      }
    },
  });
  return Object.freeze(wrapped);
}

function describeStrategy(def) {
  const out = {};
  for (const key of Object.keys(def)) {
    if (key === 'evaluate') continue;
    out[key] = def[key];
  }
  return out;
}

module.exports = {
  CONTRACT_VERSION,
  INPUT_FIELDS,
  OUTPUT_FIELDS,
  SIGNAL_VALUES,
  CATEGORY_VALUES,
  defineStrategy,
  describeStrategy,
  normalizeSignal,
  normalizeOutput,
  asOfFromBars,
  isPlainObject,
};
