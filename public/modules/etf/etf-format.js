'use strict';

(function (global) {
  const fmtP = (v) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(3));
  const fmtYi = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(2)}亿`);
  const premCls = (p) => (p == null ? 'ok' : p >= 10 ? 'danger' : p >= 3 ? 'warn' : 'ok');
  const sgStateCls = (s) => (s === 'paused' ? 'pause' : s === 'limited' ? 'limit' : s === 'open' ? 'open' : 'neutral');
  const SG_STATE_LABEL = { open: '开放申购', limited: '限制大额', paused: '暂停申购', secondary_only: '仅场内交易', unknown: '未知' };
  const premVal = (e) => (e.premiumPct != null ? e.premiumPct : e.navPremiumPct);
  const premTxtOf = (e) => {
    if (e.premiumPct != null) return `溢价 ${e.premiumPct >= 0 ? '+' : ''}${e.premiumPct.toFixed(2)}%`;
    if (e.navPremiumPct != null) return `净值溢价 ${e.navPremiumPct >= 0 ? '+' : ''}${e.navPremiumPct.toFixed(2)}%（IOPV 缺失）`;
    return '溢价 —';
  };
  const isPremNum = (v) => v != null && Number.isFinite(Number(v));
  const premDateMs = (d) => Date.parse(`${d}T00:00:00Z`);

  global.EtfFormat = {
    fmtP,
    fmtYi,
    premCls,
    sgStateCls,
    SG_STATE_LABEL,
    premVal,
    premTxtOf,
    isPremNum,
    premDateMs,
  };
})(window);
