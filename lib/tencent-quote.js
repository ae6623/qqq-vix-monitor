'use strict';

// 腾讯 qt.gtimg.cn 实时行情文本共享解析（核心 ETF 兜底与全市场对比共用，字段索引唯一来源）
// 字段：3 现价 / 4 昨收 / 5 开盘 / 6 成交量(手) / 30 行情时间 / 32 涨跌幅 / 33 高 / 34 低
// 37、57 成交额(万元，57 优先) / 38 换手率 / 49 量比 / 72|76|73 份额 / 77 溢价率 / 78 IOPV

function numField(v) {
  if (v == null || v === '' || v === '-') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseTencentTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(s || '').trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 8, Number(m[5]), Number(m[6]));
}

function parseTencentQuoteFields(f) {
  const arr = Array.isArray(f) ? f : [];
  const code = String(arr[2] || '').trim();
  const price = numField(arr[3]);
  const iopvRaw = numField(arr[78]);
  const iopv = iopvRaw != null && iopvRaw > 0 ? iopvRaw : null;
  const premField = numField(arr[77]);
  const premiumPct = price != null && price > 0 && iopv != null
    ? ((price / iopv) - 1) * 100
    : (premField != null ? premField : null);
  const sharesRaw = numField(arr[72]) != null
    ? numField(arr[72])
    : (numField(arr[76]) != null ? numField(arr[76]) : numField(arr[73]));
  const turnoverWan = numField(arr[57]) != null ? numField(arr[57]) : numField(arr[37]);
  return {
    code,
    price,
    chgPct: numField(arr[32]),
    volLots: numField(arr[6]),
    turnoverYi: turnoverWan != null ? turnoverWan / 1e4 : null,
    turnoverRate: numField(arr[38]),
    volRatio: numField(arr[49]),
    high: numField(arr[33]),
    low: numField(arr[34]),
    open: numField(arr[5]),
    prevClose: numField(arr[4]),
    iopv,
    premiumPct,
    sharesRaw,
    quoteAtMs: parseTencentTime(arr[30]),
  };
}

function parseTencentQuoteText(text) {
  const map = new Map();
  for (const m of String(text || '').matchAll(/v_(\w+)="([^"]*)"/g)) {
    const q = parseTencentQuoteFields(m[2].split('~'));
    if (!q.code) continue;
    map.set(q.code, q);
  }
  return map;
}

module.exports = { numField, parseTencentTime, parseTencentQuoteFields, parseTencentQuoteText };
