// QQQ 三大稳健策略组件（共享：旧页 /etf 与五风格主题页；挂在模块 1 下方、中期选举之前）。
// 数据只读 /api/qqq-top3-strategy；手写 SVG，配色只走 qqq-top3-strategy.css 的 --q3s-* token。
(function () {
  'use strict';

  const TITLE = 'QQQ 三大稳健策略：超级趋势 / 50-20 均线 / 海龟突破';
  const DESC = '近 2 年 QQQ 走势、三策略触发点位与可执行仓位计划';
  const COST_KEY = '__qqq_top3_cost_v1';
  const RANGES = [['6M', '6M', 126], ['1Y', '1Y', 252], ['2Y', '2Y', 504]];
  const INDICATORS = [
    ['close', 'QQQ 收盘'], ['ma200', 'MA200 门控线'], ['st', '超级趋势线'],
    ['ma50', 'MA50'], ['ma20', 'MA20'], ['t10', '海龟 10H'], ['t5', '海龟 5L'], ['signals', '加减仓信号'],
  ];
  const SHARED_INDICATORS = ['close', 'ma200'];
  const STRATEGY_INDICATORS = {
    supertrend: ['st', 'signals'],
    ma50_20: ['ma50', 'ma20', 'signals'],
    turtle: ['t10', 't5', 'signals'],
  };
  const STRATEGY_NAMES = { all: '全部策略', supertrend: '超级趋势', ma50_20: '50-20 均线', turtle: '海龟突破' };
  const STRATEGY_SHORT = { supertrend: '超趋', ma50_20: '均线', turtle: '海龟' };
  const LEFT_SNAPSHOT_KEY = 'chandong-snapshot-v1';
  const LEFT_LINK = '/m5#m5ChandongSignal';
  const DEFAULT_INDICATORS = { close: true, ma200: true, st: true, ma50: true, ma20: true, t10: true, t5: true, signals: true };
  const STRATS = ['supertrend', 'ma50_20', 'turtle'];
  const STAT_KEYS = ['annualized', 'maxDrawdown', 'calmar', 'beatYears'];
  const STAT_HEAD = ['年化', '最大回撤', '年化÷回撤', '跑赢年数'];
  const DISCLAIMER = '以上为近期样本的净值与回撤对照，未计交易税费与滑点；策略信号与仓位计划仅供参考，不构成投资建议';

  const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');
  const num = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(d)}%`);
  const ratio = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(d));
  const dateShort = (s) => String(s || '').replace(/^\d{4}-/, '');
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const toneOf = (v) => (v == null || !Number.isFinite(Number(v)) || Math.abs(Number(v)) < 0.005 ? 'flat' : Number(v) > 0 ? 'up' : 'down');
  const signalLabel = (sig) => (sig === 'long' || sig === 1 ? '低吸区' : '过热区');
  const zoneLabel = (z) => (z === 'high' ? '过热区' : '低吸区');
  const SOURCE_LABEL = { tencent: '腾讯', sina: '新浪', yahoo: 'Yahoo', eastmoney: '东方财富', sqlite: 'SQLite' };
  const sourceLabel = (s) => String(s || 'tencent').split('+').map((x) => SOURCE_LABEL[x] || x).join(' + ');

  function disciplineNote(data) {
    const pp = (data && data.positionPlan) || {};
    const pg = pp.profitGate || (data && data.params && data.params.profitGate) || {};
    const pnum = (v) => (v == null ? NaN : Number(v));
    const minPct = pnum(pg.minProfitPct);
    const ma200Guard = pnum(pg.ma200Guard);
    const reentryDiscount = pnum(pg.reentryDiscount);
    const deepMul = pnum(pg.deepOversoldMul);
    const coverMul = pnum(pp.coverMul);
    const profitText = Number.isFinite(minPct) ? `${Math.round(minPct * 100)}%` : '门控';
    const guardText = Number.isFinite(ma200Guard) ? `MA200×${ma200Guard}` : 'MA200 门控';
    const reentryText = Number.isFinite(reentryDiscount) ? `${Math.round((1 - reentryDiscount) * 100)}%` : '回踩';
    const deepText = Number.isFinite(deepMul) ? ` / ≤ MA20×${deepMul}` : '';
    const coverText = Number.isFinite(coverMul) ? ` / 较成本 -${Math.round((1 - coverMul) * 100)}%` : '';
    return '四档阶梯波段纪律：40% / 60% / 80% / 100% 滚动高抛低吸（永不清仓，步长 20%）；高位过热后见顶拐头（收盘 ≥ MA20）步减 20% 锁利，低位超卖后止跌拐头（收盘 ≤ MA20×1.01）步加 20% 低吸；震荡底可同步对照左侧信号（禅动 预B / M5+ 恐慌试仓）。';
  }

  function normalizeAction(action) {
    if (action === 'add' || action === 'buy') return 'buy';
    if (action === 'reduce' || action === 'sell') return 'sell';
    return action;
  }

  function groupSignals(signalsByStrategy, opts) {
    const range = opts || {};
    const vStart = range.vStart != null ? Number(range.vStart) : -Infinity;
    const vEnd = range.vEnd != null ? Number(range.vEnd) : Infinity;
    const map = new Map();
    for (const k of STRATS) {
      const list = (signalsByStrategy && signalsByStrategy[k]) || [];
      for (const raw of list) {
        const i = Number(raw && raw.i);
        if (!Number.isFinite(i) || i < vStart || i > vEnd) continue;
        const action = normalizeAction(raw.action);
        if (action !== 'buy' && action !== 'sell') continue;
        const price = Number(raw.price);
        if (!Number.isFinite(price) || price <= 0) continue;
        const date = raw.date || '';
        const key = date ? `${date}|${action}` : `${i}|${action}`;
        let g = map.get(key);
        if (!g) {
          g = { key, date, action, i, price, strategies: [], strategyShorts: [], items: [] };
          map.set(key, g);
        }
        const sk = raw.strategyKey || k;
        if (!g.strategies.includes(sk)) {
          g.strategies.push(sk);
          g.strategyShorts.push(raw.strategyShort || STRATEGY_SHORT[sk] || sk);
          g.items.push(raw);
        }
        if (raw.date && !g.date) g.date = raw.date;
      }
    }
    const groups = Array.from(map.values());
    for (const g of groups) {
      if (g.strategies.length > 1) {
        const order = (sk) => {
          const idx = STRATS.indexOf(sk);
          return idx < 0 ? 99 : idx;
        };
        const pairs = g.strategies.map((sk, idx) => ({ sk, short: g.strategyShorts[idx], item: g.items[idx] }));
        pairs.sort((a, b) => order(a.sk) - order(b.sk));
        g.strategies = pairs.map((p) => p.sk);
        g.strategyShorts = pairs.map((p) => p.short);
        g.items = pairs.map((p) => p.item);
      }
    }
    return groups.sort((a, b) => a.i - b.i || (a.action === b.action ? 0 : a.action === 'buy' ? -1 : 1));
  }

  function signalGroupLabel(group) {
    const action = normalizeAction(group && group.action);
    const arrow = action === 'buy' ? '▲' : '▼';
    const price = Number(group && group.price);
    const priceText = Number.isFinite(price) ? `$${price.toFixed(2)}` : '—';
    const count = (group && Array.isArray(group.strategies)) ? group.strategies.length : 0;
    if (count >= 3) return `3/3全共振${arrow} ${priceText}`;
    if (count === 2) return `2/3共振${arrow} ${priceText}`;
    const short = (group && group.strategyShorts && group.strategyShorts[0])
      || STRATEGY_SHORT[group && group.strategies && group.strategies[0]]
      || '';
    return `${short}${arrow} ${priceText}`;
  }

  function estimateSignalLabelWidth(text, fontSize) {
    const fs = Number.isFinite(Number(fontSize)) && Number(fontSize) > 0 ? Number(fontSize) : 10;
    let w = 0;
    for (const ch of String(text || '')) {
      if (/[\u2e80-\u9fff\uff00-\uffef]/.test(ch)) w += fs;
      else if (ch === '▲' || ch === '▼') w += fs;
      else if (ch === ' ') w += fs * 0.3;
      else if (ch === '.' || ch === '/' || ch === '$') w += fs * 0.55;
      else w += fs * 0.62;
    }
    return w;
  }

  function layoutSignalLabels(items, opts) {
    const o = opts || {};
    const threshold = o.threshold != null ? Number(o.threshold) : 58;
    const step = o.step != null ? Number(o.step) : 14;
    const lineH = o.lineH != null ? Number(o.lineH) : 14;
    const minY = o.minY != null ? Number(o.minY) : -Infinity;
    const maxY = o.maxY != null ? Number(o.maxY) : Infinity;
    const placed = [];
    const out = [];
    const sorted = items.slice().sort((a, b) => a.x - b.x || a.baseY - b.baseY);
    for (const it of sorted) {
      const baseY = Number(it.baseY);
      const x = Number(it.x);
      const fontSize = Number(it.fontSize);
      const explicitH = Number(it.height);
      const hasMetrics = (Number.isFinite(fontSize) && fontSize > 0) || Number.isFinite(explicitH);
      const width = Number.isFinite(Number(it.width)) && Number(it.width) > 0
        ? Number(it.width)
        : (Number.isFinite(fontSize) && fontSize > 0 ? estimateSignalLabelWidth(it.text, fontSize) + 2 : 0);
      const height = Number.isFinite(explicitH) && explicitH > 0
        ? explicitH
        : (Number.isFinite(fontSize) && fontSize > 0 ? fontSize + 5 : lineH);
      const dirBase = it.action === 'sell' ? 1 : -1;
      const collides = (y) => placed.some((p) => {
        const hReq = Math.max(threshold, (p.width + width) / 2 + (p.hasMetrics && hasMetrics ? 3 : 0));
        const vReq = Math.max(lineH, (p.height + height) / 2 + (p.hasMetrics && hasMetrics ? 1.5 : 0));
        return Math.abs(p.x - x) < hReq && Math.abs(p.y - y) < vReq;
      });
      let chosen = null;
      for (let level = 0; level <= 10 && chosen == null; level++) {
        const y = clamp(level === 0 ? baseY : baseY + dirBase * level * step, minY, maxY);
        if (!collides(y)) chosen = y;
      }
      if (chosen == null) {
        for (let level = 1; level <= 10 && chosen == null; level++) {
          const y = clamp(baseY - dirBase * level * step, minY, maxY);
          if (!collides(y)) chosen = y;
        }
      }
      if (chosen == null) chosen = clamp(baseY + dirBase * step * 2, minY, maxY);
      const offset = Math.round((chosen - baseY) * 100) / 100;
      const res = {
        ...it,
        baseY,
        y: chosen,
        offset,
        leader: Math.abs(offset) >= 0.5,
        level: Math.round(Math.abs(offset) / step),
      };
      placed.push({ x, y: chosen, width, height, hasMetrics });
      out.push(res);
    }
    return out;
  }

  function regimeOf(data) {
    if (data && data.regime && data.regime.label) return data.regime;
    const lat = data && data.latest;
    if (!lat) return null;
    const close = Number(lat.close);
    const ma200 = Number(lat.ma200);
    const ma50 = Number(lat.ma50);
    const ma20 = Number(lat.ma20);
    const w = data.chart && data.chart.window2y;
    const stArr = w && w.supertrend;
    const stLast = Array.isArray(stArr) && stArr.length ? Number(stArr[stArr.length - 1]) : NaN;
    const strategies = lat.strategies || {};
    const longCount = STRATS.filter((k) => strategies[k] && strategies[k].signal === 'long').length;
    const fmt = (v) => (Number.isFinite(v) ? `$${v.toFixed(2)}` : '—');
    const gate = (data.params && data.params.profitGate) || {};
    const gateGuard = gate.ma200Guard == null ? NaN : Number(gate.ma200Guard);
    const gateMinPct = gate.minProfitPct == null ? NaN : Math.round(Number(gate.minProfitPct) * 100);
    const guardText = Number.isFinite(gateGuard) ? `MA200（${fmt(ma200)}）×${gateGuard}` : `MA200（${fmt(ma200)}）`;
    const profitText = Number.isFinite(gateMinPct) ? `+${gateMinPct}%` : '门控要求';
    const above = Number.isFinite(close) && Number.isFinite(ma200) && close >= ma200;
    const reboundCond = (Number.isFinite(ma50) && close >= ma50)
      || (Number.isFinite(stLast) && close >= stLast)
      || longCount >= 1;
    const base = {
      close: Number.isFinite(close) ? close : null,
      ma200: Number.isFinite(ma200) ? ma200 : null,
      ma50: Number.isFinite(ma50) ? ma50 : null,
      ma20: Number.isFinite(ma20) ? ma20 : null,
      supertrend: Number.isFinite(stLast) ? stLast : null,
      ma200DistancePct: Number.isFinite(close) && Number.isFinite(ma200) && ma200 > 0 ? Math.round((close / ma200 - 1) * 10000) / 100 : null,
      longCount,
      aboveMa200: above,
    };
    if (above) {
      return {
        ...base,
        key: 'bull',
        tone: 'up',
        label: 'MA200 上方 · 多头趋势',
        summary: `处于牛市趋势区间；仅当多头排列（MA20 ≥ MA50）、收盘站稳 ${guardText} 且盈利 ≥ ${profitText} 时，高位过热才减半止盈`,
        confirmLevel: Number.isFinite(ma200) ? ma200 : null,
        defenseLevel: Number.isFinite(ma20) ? ma20 : null,
      };
    }
    if (Number.isFinite(close) && Number.isFinite(ma200) && close < ma200 && reboundCond) {
      return {
        ...base,
        key: 'rebound',
        tone: 'warn',
        label: 'MA200 下方 · 右侧反弹修复',
        summary: `当前属反弹修复而非趋势反转；站稳 MA200（${fmt(ma200)}）确认反转，低位超卖可按波段补满，过热减半仍受多头排列（MA20 ≥ MA50）与 ${guardText} 门控约束`,
        confirmLevel: Number.isFinite(ma200) ? ma200 : null,
        defenseLevel: Number.isFinite(ma20) ? ma20 : (Number.isFinite(stLast) ? stLast : null),
      };
    }
    return {
      ...base,
      key: 'defense',
      tone: 'down',
      label: 'MA200 下方 · 弱势防守区',
      summary: `处于弱势防守区间，三策略永不清仓（50%–100% 滚动做 T）；关注 MA20（${fmt(ma20)}）企稳与低位超卖回踩信号，过热减半需多头排列（MA20 ≥ MA50）、盈利 ≥ ${profitText} 且站稳 ${guardText}`,
      confirmLevel: Number.isFinite(ma200) ? ma200 : null,
      defenseLevel: Number.isFinite(ma20) ? ma20 : null,
    };
  }

  function readLeftReference() {
    try {
      const raw = localStorage.getItem(LEFT_SNAPSHOT_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || saved.symbol !== 'QQQ' || !saved.data || saved.data.available === false) return null;
      const data = saved.data;
      const asOf = data.asOf ? String(data.asOf).slice(0, 10) : '';
      const recent = Array.isArray(data.signalsRecent) ? data.signalsRecent : [];
      const sig = recent.length ? recent[0] : null;
      if (sig) {
        const type = String(sig.type || '').toLowerCase();
        const side = sig.side || (/^(b|bull|warn_buy)/.test(type) ? 'buy' : 'sell');
        const shortLabel = sig.shortLabel || sig.label || sig.type || '信号';
        const date = sig.date ? `（${dateShort(sig.date)}）` : '';
        return {
          tone: side === 'buy' ? 'up' : 'down',
          label: `禅动 QQQ ${shortLabel} ${side === 'buy' ? '活跃' : '警示'}${date}`,
          meta: asOf ? `本地快照截至 ${asOf}` : '本地快照',
        };
      }
      if (data.kpis && data.kpis.bottomDiv) {
        return { tone: 'up', label: '禅动 QQQ 底背离支撑', meta: asOf ? `本地快照截至 ${asOf}` : '本地快照' };
      }
      return { tone: 'neutral', label: '禅动 QQQ 中性', meta: asOf ? `本地快照截至 ${asOf}` : '本地快照' };
    } catch (e) {
      return null;
    }
  }

  function renderRegimeBar(data) {
    const r = regimeOf(data);
    if (!r) return '';
    const tone = r.tone === 'up' || r.tone === 'down' ? r.tone : 'warn';
    return `<div class="q3s-regime q3s-regime-${esc(tone)}" data-q3s-regime="${esc(r.key || '')}" role="status">
      <span class="q3s-regime-pill">${esc(r.label)}</span>
      <span class="q3s-regime-text">${esc(r.summary)}</span>
    </div>`;
  }

  function readCost() {
    try {
      const raw = Number(localStorage.getItem(COST_KEY));
      return Number.isFinite(raw) && raw > 0 ? raw : null;
    } catch (e) { return null; }
  }
  function saveCost(v) {
    try { localStorage.setItem(COST_KEY, String(v)); } catch (e) { /* ignore */ }
  }

  function initState(host, data) {
    const saved = readCost();
    host._q3sState = {
      view: 'trend',
      range: '1Y',
      strategyFilter: 'all',
      indicators: { ...DEFAULT_INDICATORS },
      cost: saved || (data && data.positionPlan && data.positionPlan.defaultCost) || (data && data.latest && data.latest.close) || 0,
      costTouched: !!saved,
    };
  }

  function indicatorAllowed(id, filter) {
    if (!filter || filter === 'all') return true;
    return SHARED_INDICATORS.includes(id) || (STRATEGY_INDICATORS[filter] || []).includes(id);
  }

  function indicatorOn(state, id) {
    const ind = (state && state.indicators) || {};
    return ind[id] !== false;
  }

  function indicatorFocused(state, id) {
    if (!indicatorOn(state, id)) return false;
    const filter = (state && state.strategyFilter) || 'all';
    if (filter === 'all') return true;
    return SHARED_INDICATORS.includes(id) || (STRATEGY_INDICATORS[filter] || []).includes(id);
  }

  function indicatorFaded(state, id) {
    const filter = (state && state.strategyFilter) || 'all';
    if (filter === 'all') return false;
    if (SHARED_INDICATORS.includes(id)) return false;
    return !(STRATEGY_INDICATORS[filter] || []).includes(id);
  }

  function trendSlice(data, range) {
    const w = data && data.chart && data.chart.window2y;
    if (!w || !Array.isArray(w.dates) || !w.dates.length) return null;
    const def = RANGES.find((r) => r[0] === range) || RANGES[1];
    const n = w.dates.length;
    const start = Math.max(0, n - def[2]);
    const sl = (arr) => (Array.isArray(arr) ? arr.slice(start) : null);
    const states = {};
    for (const k of STRATS) {
      const st = (w.states && w.states[k]) || {};
      states[k] = {
        signal: sl(st.signal),
        exposure: sl(st.exposure),
      };
    }
    const signals = {};
    for (const k of STRATS) {
      const list = (w.signals && w.signals[k]) || [];
      signals[k] = list.filter((x) => x.i >= start).map((x) => ({
        ...x,
        i: x.i - start,
        action: normalizeAction(x.action),
        strategyKey: x.strategyKey || k,
        strategyShort: x.strategyShort || STRATEGY_SHORT[k] || k,
      }));
    }
    return {
      dates: sl(w.dates), close: sl(w.close), ma20: sl(w.ma20), ma50: sl(w.ma50), ma200: sl(w.ma200),
      supertrend: sl(w.supertrend), donchian10H: sl(w.donchian10H), donchian5L: sl(w.donchian5L),
      states, signals, levels: w.levels || (data.chart && data.chart.levels) || {},
      start,
    };
  }

  function renderTop(data, state) {
    const lat = data.latest;
    const filter = (state && state.strategyFilter) || 'all';
    const cards = STRATS.map((k) => {
      const s = lat.strategies[k];
      const trig = s.nextTrigger || {};
      let lines = [];
      if (k === 'supertrend') {
        lines = [
          `<div class="q3s-kv"><span>过热减半轨</span><b class="q3s-sky">$${esc(num(trig.upperPrice, 2))}</b><em class="${toneOf(trig.upperDistancePct)}">${esc(pct(trig.upperDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>超卖低吸轨</span><b class="q3s-cyan">$${esc(num(trig.lowerPrice, 2))}</b><em class="${toneOf(trig.lowerDistancePct)}">${esc(pct(trig.lowerDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>当前区域</span><span>${esc(zoneLabel(trig.zone || s.zone))}</span></div>`,
        ];
      } else if (k === 'ma50_20') {
        lines = [
          `<div class="q3s-kv"><span>低吸买满阈值</span><b class="q3s-amber">$${esc(num(trig.longPrice, 2))}</b><em class="${toneOf(trig.longDistancePct)}">${esc(pct(trig.longDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>过热减半阈值</span><b class="q3s-amber2">$${esc(num(trig.shortPrice, 2))}</b><em class="${toneOf(trig.shortDistancePct)}">${esc(pct(trig.shortDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>均线位置</span><span>MA50 $${esc(num(trig.ma50, 2))} · MA20 $${esc(num(trig.ma20, 2))}</span></div>`,
        ];
      } else {
        lines = [
          `<div class="q3s-kv"><span>过热减半阈值</span><b class="q3s-purple">$${esc(num(trig.shortPrice, 2))}</b><em class="${toneOf(trig.shortDistancePct)}">${esc(pct(trig.shortDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>超卖低吸阈值</span><b class="q3s-cyan">$${esc(num(trig.longPrice, 2))}</b><em class="${toneOf(trig.longDistancePct)}">${esc(pct(trig.longDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>通道位置</span><span>10日高 $${esc(num(trig.breakoutPrice, 2))} · 5日低 $${esc(num(trig.exitPrice, 2))}</span></div>`,
        ];
      }
      const sigTone = s.signal === 'long' ? 'long' : 'short';
      const active = filter === k;
      return `<article class="q3s-card q3s-card-${esc(k)} q3s-card-${esc(sigTone)}${active ? ' is-active' : ''}" data-q3s-card="${esc(k)}" role="button" tabindex="0" aria-pressed="${active}" title="点击只看${esc(s.name || k)}指标；再次点击恢复全部">
        <div class="q3s-card-head">
          <div><h4>${esc(s.name || k)}</h4><span class="q3s-card-reason">${esc(s.reason || '')}</span></div>
          <span class="q3s-badge q3s-badge-${esc(sigTone)}">${esc(s.badge || signalLabel(s.signal))}</span>
        </div>
        <div class="q3s-card-meta">
          <span>建议仓位 <b>${esc(String(s.positionPct ?? '—'))}%</b></span>
          <span>持仓成本 <b>$${esc(num(s.cost, 2))}</b></span>
        </div>
        <div class="q3s-card-lines">${lines.join('')}</div>
      </article>`;
    }).join('');

    return `<div class="q3s-top">
      <div class="q3s-top-meta">
        <div class="q3s-top-title"><span class="q3s-dot"></span>QQQ 最新收盘 <b>$${esc(num(lat.close, 2))}</b>
          <em class="${toneOf(lat.chgPct)}">${esc(pct(lat.chgPct))}</em>
          <span class="q3s-muted">${esc(lat.date || data.asOf || '')}</span>
        </div>
        <div class="q3s-top-sub">MA200 门控线 <b>$${esc(num(lat.ma200, 2))}</b>（距现价 ${esc(pct(lat.ma200DistancePct))}） · 数据源 ${esc(sourceLabel(data.source))}${data.stale ? ' · 缓存兜底' : ''}</div>
      </div>
      <div class="q3s-cards">${cards}</div>
    </div>`;
  }

  function renderIndicatorLegend(state) {
    const filter = state.strategyFilter || 'all';
    const items = INDICATORS.map(([id, label]) => {
      const allowed = indicatorAllowed(id, filter);
      const on = state.indicators[id] !== false && allowed;
      const cls = `q3s-lg-item q3s-ind-btn${on ? ' is-on' : ' is-off'}${allowed ? '' : ' is-filtered'}`;
      const title = allowed
        ? (on ? '点击隐藏该指标' : '点击显示该指标')
        : `当前仅显示${STRATEGY_NAMES[filter] || filter}指标，点击恢复全部并显示`;
      return `<button type="button" class="${cls}" data-q3s-ind="${esc(id)}" aria-pressed="${on}" title="${esc(title)}"><i class="q3s-swatch q3s-sw-${esc(id)}"></i>${esc(label)}</button>`;
    }).join('');
    return `${items}<span class="q3s-legend-hint">点击指标保留 / 隐藏，默认全显示</span>`;
  }

  function renderTrendPanel(data, state) {
    const w = data.chart && data.chart.window2y;
    const filter = state.strategyFilter || 'all';
    const rangeTabs = RANGES.map(([k, label]) => `<button type="button" class="q3s-tab${state.range === k ? ' active' : ''}" data-q3s-range="${esc(k)}">${esc(label)}</button>`).join('');
    const stratTabs = ['all', ...STRATS].map((k) => `<button type="button" class="q3s-schip${filter === k ? ' active' : ''}" data-q3s-strategy="${esc(k)}" aria-pressed="${filter === k}">${esc(STRATEGY_NAMES[k])}</button>`).join('');
    return `<div class="q3s-view-panel${state.view === 'trend' ? ' active' : ''}" data-q3s-panel="trend">
      <div class="q3s-panel-head">
        <div class="q3s-panel-title">QQQ 走势与三策略预测点位图 <span class="q3s-muted">（${esc((w && w.dates && w.dates[0]) || '')} 至 ${esc((w && w.dates && w.dates[w.dates.length - 1]) || '')} · 右侧虚线为下一交易日触发/门控参考）</span></div>
      </div>
      ${renderRegimeBar(data)}
      <div class="q3s-controls">
        <div class="q3s-control-group"><span class="q3s-ctrl-label">时间</span><div class="q3s-seg" role="tablist" aria-label="走势时间范围">${rangeTabs}</div></div>
        <div class="q3s-control-group"><span class="q3s-ctrl-label">策略</span><div class="q3s-seg q3s-strat-seg" role="group" aria-label="按策略筛选指标">${stratTabs}</div></div>
      </div>
      <div class="q3s-legend q3s-trend-legend" role="group" aria-label="点击指标保留或隐藏">${renderIndicatorLegend(state)}</div>
      <div class="q3s-chart-wrap q3s-trend-wrap" data-q3s-wrap="trend">
        <div class="q3s-chart-stage" data-q3s-stage></div>
        <div class="q3s-tip" data-q3s-tip hidden></div>
      </div>
      <div class="q3s-brush" data-q3s-brush="trend"></div>
      <div class="q3s-readout" data-q3s-readout="trend">悬停图表查看当日收盘、三策略状态与触发点位；点击指标或策略可筛选保留项</div>
    </div>`;
  }

  function renderPerfPanel(data, state) {
    const bt = data.backtest || {};
    const head = STAT_HEAD.map((h) => `<th>${esc(h)}</th>`).join('');
    const row = (name, cls, stats) => {
      const st = stats || {};
      const cells = STAT_KEYS.map((k) => {
        if (k === 'annualized') return `<td>${esc(pct(st[k] == null ? null : st[k] * 100))}</td>`;
        if (k === 'maxDrawdown') return `<td>${esc(pct(st[k] == null ? null : st[k] * 100))}</td>`;
        if (k === 'calmar') return `<td>${esc(ratio(st[k], 2))}</td>`;
        return `<td>${esc(st[k] == null ? '—' : String(st[k]))}</td>`;
      }).join('');
      return `<tr class="q3s-stat-row ${esc(cls)}"><td class="q3s-stat-name"><span class="q3s-swatch q3s-sw-${esc(cls)}"></span>${esc(name)}</td>${cells}</tr>`;
    };
    const rows = [];
    if (bt.buyHold) rows.push(row(bt.buyHold.name || '一直拿着 QQQ', 'bh', bt.buyHold.stats));
    for (const k of STRATS) {
      const s = bt.strategies && bt.strategies[k];
      if (s) rows.push(row(s.name || k, k, s.stats));
    }
    const first = bt.dates && bt.dates[0];
    const last = bt.dates && bt.dates[bt.dates.length - 1];
    return `<div class="q3s-view-panel${state.view === 'perf' ? ' active' : ''}" data-q3s-panel="perf">
      <div class="q3s-panel-head">
        <div class="q3s-panel-title">净值与回撤对照 <span class="q3s-muted">（近端样本 ${esc(first || '')} 至 ${esc(last || '')} · 上图为对数净值「1 元变成多少」）</span></div>
      </div>
      <div class="q3s-chart-wrap q3s-perf-wrap" data-q3s-wrap="perf">
        <div class="q3s-chart-stage" data-q3s-stage></div>
        <div class="q3s-tip" data-q3s-tip hidden></div>
      </div>
      <div class="q3s-brush" data-q3s-brush="perf"></div>
      <div class="q3s-readout" data-q3s-readout="perf">悬停图表查看各策略净值与回撤</div>
      <div class="q3s-stat-table"><table><thead><tr><th>口径</th>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>
      <div class="q3s-note">近期样本周频净值对照，未计交易税费与滑点；仅供参考。</div>
    </div>`;
  }

  function renderChecks(list) {
    if (!Array.isArray(list) || !list.length) return '';
    return `<ul class="q3s-checks">${list.map((c) => {
      const pass = !!c.pass;
      return `<li class="q3s-check ${pass ? 'is-pass' : 'is-fail'}"><span class="q3s-check-mark" role="img" aria-label="${pass ? '符合' : '不符合'}">${pass ? '✅' : '❌'}</span><span class="q3s-check-text">${esc(c.label)}</span></li>`;
    }).join('')}</ul>`;
  }

  function planBodyHtml(data, cost) {
    const lat = data.latest;
    const close = Number(lat.close);
    const c = Number(cost) > 0 ? Number(cost) : Number(data.positionPlan && data.positionPlan.defaultCost) || close;
    const pp = data.positionPlan || {};
    const params = data.params || {};
    const stP = params.supertrend || {};
    const maP = params.ma || {};
    const tuP = params.turtle || {};
    const pg = pp.profitGate || params.profitGate || {};
    const pnum = (v) => (v == null ? NaN : Number(v));
    const fmtParam = (v) => (Number.isFinite(pnum(v)) ? String(pnum(v)) : '—');
    const minProfitPct = pnum(pg.minProfitPct);
    const ma200Guard = pnum(pg.ma200Guard);
    const reentryDiscount = pnum(pg.reentryDiscount);
    const deepOversoldMul = pnum(pg.deepOversoldMul);
    const coverMul = pnum(pp.coverMul);
    const profitMul = 1 + minProfitPct;
    const costProfit = c * profitMul;
    const costCover = c * coverMul;
    const ma200 = Number(lat.ma200);
    const ma200Gate = Number.isFinite(ma200) && ma200 > 0 ? ma200 * ma200Guard : NaN;
    const distTo = (p) => (p > 0 && close > 0 ? pct((p / close - 1) * 100) : '—');
    const st = lat.strategies.supertrend || {};
    const ma = lat.strategies.ma50_20 || {};
    const tu = lat.strategies.turtle || {};
    const stT = st.nextTrigger || {};
    const maT = ma.nextTrigger || {};
    const tuT = tu.nextTrigger || {};
    const profitPctLabel = Number.isFinite(minProfitPct) ? `${Math.round(minProfitPct * 100)}%` : '—';
    const reentryPctLabel = Number.isFinite(reentryDiscount) ? `${Math.round((1 - reentryDiscount) * 100)}%` : '—';
    const coverPctLabel = Number.isFinite(coverMul) ? `${Math.round((1 - coverMul) * 100)}%` : '—';

    const planCards = [
      {
        key: 'supertrend', name: '超级趋势', s: st,
        add: `收盘 ≤ 下轨 $${num(stT.lowerPrice, 2)}（${distTo(stT.lowerPrice)}）→ 超卖低吸补满`,
        reduce: `收盘 ≥ 上轨 $${num(stT.upperPrice, 2)}（${distTo(stT.upperPrice)}）→ 高位过热减半`,
        extra: `波动率轨道：上轨 = MA20 + ${esc(fmtParam(stP.multiplier))}×ATR，下轨 = MA20 − ${esc(fmtParam(stP.lowerMultiplier))}×ATR；当前${esc(zoneLabel(stT.zone || st.zone))}`,
      },
      {
        key: 'ma50_20', name: '50-20 均线', s: ma,
        add: `收盘 ≤ 低吸阈值 $${num(maT.longPrice, 2)}（${distTo(maT.longPrice)}）→ 超卖低吸补满`,
        reduce: `收盘 ≥ 过热阈值 $${num(maT.shortPrice, 2)}（${distTo(maT.shortPrice)}）→ 高位过热减半`,
        extra: `MA50 $${num(maT.ma50, 2)} · MA20 $${num(maT.ma20, 2)}；过热需 ≥ MA20×${esc(fmtParam(maP.overheatShort))} 且 ≥ MA50×${esc(fmtParam(maP.overheatLong))}，低吸需 ≤ MA20×${esc(fmtParam(maP.oversoldShort))} 或 ≤ MA50×${esc(fmtParam(maP.oversoldLong))}`,
      },
      {
        key: 'turtle', name: '海龟突破', s: tu,
        add: `收盘 < ${esc(fmtParam(tuP.exitLow))} 日低 $${num(tuT.exitPrice, 2)} 且 ≤ MA20×${esc(fmtParam(tuP.oversoldMa20))}（低吸阈值 $${num(tuT.longPrice, 2)}，${distTo(tuT.longPrice)}）→ 超卖低吸补满`,
        reduce: `收盘 > ${esc(fmtParam(tuP.entryHigh))} 日高 $${num(tuT.breakoutPrice, 2)} 且 ≥ MA20×${esc(fmtParam(tuP.overheatMa20))}（过热阈值 $${num(tuT.shortPrice, 2)}，${distTo(tuT.shortPrice)}）→ 高位过热减半`,
        extra: `通道 ${esc(fmtParam(tuP.entryHigh))} 日高 $${num(tuT.breakoutPrice, 2)} / ${esc(fmtParam(tuP.exitLow))} 日低 $${num(tuT.exitPrice, 2)}；无周度检查与 ATR 止损 · 最新成本 $${num(tu.cost, 2)}`,
      },
    ];
    const cards = planCards.map((x) => {
      const s = x.s || {};
      const rules = s.rules || {};
      return `<article class="q3s-plan-card">
        <div class="q3s-plan-card-head"><h4>${esc(x.name)}</h4><span class="q3s-badge q3s-badge-${s.signal === 'long' ? 'long' : 'short'}">${esc(s.badge || '')}</span></div>
        <div class="q3s-plan-status">当前仓位 <b>${esc(String(s.positionPct ?? '—'))}%</b> · 成本 <b>$${num(s.cost, 2)}</b></div>
        <div class="q3s-plan-row q3s-plan-add"><span>低吸补满</span><b>${esc(x.add)}</b></div>
        <div class="q3s-plan-row q3s-plan-reduce"><span>过热减半</span><b>${esc(x.reduce)}</b></div>
        ${rules.formula ? `<div class="q3s-plan-formula"><span>算法口径</span>${esc(rules.formula)}</div>` : ''}
        ${rules.checks ? `<div class="q3s-plan-checks-title">当前计算条件（✅ 符合 / ❌ 不符合）</div>${renderChecks(rules.checks)}` : ''}
        <div class="q3s-plan-extra">${esc(x.extra)}</div>
      </article>`;
    }).join('');

    const fullCount = STRATS.filter((k) => Number(lat.strategies[k] && lat.strategies[k].positionPct) >= 75).length;
    const halfCount = STRATS.length - fullCount;
    const addPts = [
      { name: '超趋低吸轨', p: stT.lowerPrice }, { name: '均线低吸阈值', p: maT.longPrice },
      { name: '海龟低吸阈值', p: tuT.longPrice }, { name: `成本×${fmtParam(coverMul)}`, p: costCover },
    ].filter((x) => Number.isFinite(Number(x.p)));
    const redPts = [
      { name: '超趋过热轨', p: stT.upperPrice }, { name: '均线过热阈值', p: maT.shortPrice },
      { name: '海龟过热阈值', p: tuT.shortPrice }, { name: 'MA200门控线', p: ma200Gate },
    ].filter((x) => Number.isFinite(Number(x.p)));
    const sortByDist = (arr) => arr.slice().sort((a, b) => Math.abs(Number(a.p) / close - 1) - Math.abs(Number(b.p) / close - 1));
    const nearestAdd = sortByDist(addPts)[0];
    const nearestRed = sortByDist(redPts)[0];
    const maAbove = Number.isFinite(ma200) && close >= ma200;
    const sharedFormula = pp.sharedFormula || '三策略共用波段纪律：永不清仓（50%–100% 滚动做 T）；高位过热减半与低位超卖补满均按服务端下发参数执行，详见下方各策略计算条件。';
    const ma20Val = Number(lat.ma20);
    const ma50Val = Number(lat.ma50);
    const bullAlign = !Number.isFinite(ma20Val) || !Number.isFinite(ma50Val) || ma20Val >= ma50Val;
    const deepOversoldLine = Number.isFinite(ma20Val) && ma20Val > 0 ? ma20Val * deepOversoldMul : NaN;
    const deepOversold = Number.isFinite(deepOversoldLine) && close <= deepOversoldLine;
    const profitList = STRATS.map((k) => Number(lat.strategies[k] && lat.strategies[k].profitPrice)).filter((v) => Number.isFinite(v) && v > 0);
    const reentryLineText = profitList.length ? profitList.map((v) => `$${num(v, 2)}`).join(' / ') : '暂无';
    const reentryDiscountLine = profitList.length ? `（${profitList.map((v) => `$${num(v * reentryDiscount, 2)}`).join(' / ')}）` : '';
    const reentryPass = !profitList.length || profitList.some((v) => close <= v * reentryDiscount);
    const ma200GatePass = !Number.isFinite(ma200Gate) || close >= ma200Gate;
    const profitGatePass = bullAlign && (c <= 0 || close >= costProfit) && ma200GatePass;
    const sharedChecks = [
      { label: `过热减半门控：多头排列 MA20 $${num(ma20Val, 2)} ≥ MA50 $${num(ma50Val, 2)}（当前${bullAlign ? '满足' : '不满足'}）且收盘 $${num(close, 2)} ≥ 成本 +${profitPctLabel} 止盈线 $${num(costProfit, 2)} 且 ≥ MA200×${num(ma200Guard, 2)} 门控线 $${num(ma200Gate, 2)}`, pass: profitGatePass },
      { label: `低吸补满门控：收盘 $${num(close, 2)} ≤ 前次止盈价 ${reentryLineText} × ${num(reentryDiscount, 2)} ${reentryDiscountLine}（低至 -${reentryPctLabel}），或 ≤ MA20×${num(deepOversoldMul, 2)} 深度超卖线 $${num(deepOversoldLine, 2)}`, pass: reentryPass || deepOversold },
      { label: `成本回撤补仓：收盘 $${num(close, 2)} ≤ 成本×${num(coverMul, 2)} 补仓线 $${num(costCover, 2)} → 补至满仓`, pass: costCover > 0 && close <= costCover },
    ];
    const alignText = `多头排列 MA20 $${num(ma20Val, 2)} ≥ MA50 $${num(ma50Val, 2)}（${bullAlign ? '满足' : '不满足'}）`;
    const gateText = profitGatePass
      ? `当前收盘 $${num(close, 2)} 已同时满足${alignText}、成本 +${profitPctLabel}（$${num(costProfit, 2)}）与 MA200×${num(ma200Guard, 2)} 门控（$${num(ma200Gate, 2)}），高位过热时可减至半仓 50% 止盈`
      : `当前收盘 $${num(close, 2)} 尚未同时满足${alignText}、成本 +${profitPctLabel}（$${num(costProfit, 2)}）与 MA200×${num(ma200Guard, 2)} 门控（$${num(ma200Gate, 2)}），高位过热暂维持当前仓位，不提前止盈`;
    const leftRef = readLeftReference();
    const leftHtml = leftRef
      ? `<span class="q3s-plan-left-badge q3s-plan-left-badge-${esc(leftRef.tone)}">${esc(leftRef.label)}</span>${leftRef.meta ? `<span class="q3s-plan-left-meta">${esc(leftRef.meta)}</span>` : ''}`
      : `<a class="q3s-plan-left-link" href="${LEFT_LINK}">查看 策略与风控 · 禅动 QQQ 预B 与买卖力道 →</a>`;

    return `
      <div class="q3s-plan-intro">
        <div class="q3s-plan-intro-title">计算说明：这些策略和条件怎么算出来的</div>
        <p>${esc(sharedFormula)}</p>
        <p class="q3s-plan-intro-note">各策略按当日收盘核对下方「当前计算条件」：✅ 表示该条件当前成立，❌ 表示当前不成立；触发价按下一交易日收盘确认。</p>
      </div>
      <div class="q3s-plan-grid">
        ${cards}
        <article class="q3s-plan-card q3s-plan-shared">
          <div class="q3s-plan-card-head"><h4>通用波段纪律（三策略共用）</h4><span class="q3s-pill">成本 $${esc(num(c, 2))}</span></div>
          <div class="q3s-plan-row q3s-plan-add"><span>成本 -${esc(coverPctLabel)} 补至满仓</span><b>$${esc(num(costCover, 2))}（${esc(distTo(costCover))}）</b></div>
          <div class="q3s-plan-row q3s-plan-reduce"><span>过热减半门控：MA20 ≥ MA50、成本 +${esc(profitPctLabel)} 且 MA200×${esc(num(ma200Guard, 2))}</span><b>$${esc(num(costProfit, 2))} / $${esc(num(ma200Gate, 2))}（${esc(distTo(ma200Gate))}）</b></div>
          <div class="q3s-plan-row q3s-plan-ma200"><span>MA200 门控线（×${esc(num(ma200Guard, 2))}）</span><b>$${esc(num(ma200Gate, 2))}（${esc(distTo(ma200Gate))}）</b></div>
          <div class="q3s-plan-checks-title">当前共用门控条件（✅ 符合 / ❌ 不符合）</div>
          ${renderChecks(sharedChecks)}
          <div class="q3s-plan-extra q3s-plan-emph">永不清仓（40%–100% 四档阶梯滚动高抛低吸）：${esc(gateText)}。</div>
        </article>
      </div>
      <aside class="q3s-plan-left" data-q3s-left-card aria-label="左侧防洗盘对照">
        <div class="q3s-plan-left-title">左侧防洗盘对照 <span class="q3s-muted">四档阶梯波段 · 高抛低吸</span></div>
        <div class="q3s-plan-left-row">
          <span class="q3s-plan-left-tag">阶梯纪律</span>
          <p>三策略永不清仓，采用 40% / 60% / 80% / 100% 四档阶梯滚动高抛低吸（每次步进 ±20%，同向冷却 10 日、反向冷却 5 日）；高位过热见顶拐头（收盘 ≥ MA20）分批减仓锁利，低位超卖止跌拐头（收盘 ≤ MA20×1.01）分批加仓低吸，不再因一次满仓/半仓漏掉真正大顶大底。</p>
        </div>
        <div class="q3s-plan-left-row">
          <span class="q3s-plan-left-tag">左侧参考</span>
          ${leftHtml}
        </div>
      </aside>
      <div class="q3s-consensus">
        <div><span>当前共识</span><b>${fullCount}/3 满仓${halfCount ? ` · ${halfCount}/3 半仓` : ''} · 收盘${maAbove ? '站上' : '低于'} MA200 ${distTo(ma200)}</b></div>
        <div><span>最近加仓触发</span><b>${nearestAdd ? `${esc(nearestAdd.name)} $${num(nearestAdd.p, 2)}（${distTo(nearestAdd.p)}）` : '—'}</b></div>
        <div><span>最近减仓触发</span><b>${nearestRed ? `${esc(nearestRed.name)} $${num(nearestRed.p, 2)}（${distTo(nearestRed.p)}）` : '—'}</b></div>
      </div>`;
  }

  function renderPlanPanel(data, state) {
    const defCost = data.positionPlan && data.positionPlan.defaultCost;
    return `<section class="q3s-plan-panel" aria-label="仓位加仓减仓计划">
      <div class="q3s-panel-head">
        <div class="q3s-panel-title">仓位加仓 / 减仓计划点 <span class="q3s-muted">（输入你的 QQQ 持仓成本价，实时重算各触发价；默认取三策略建仓均价）</span></div>
      </div>
      <div class="q3s-plan-head">
        <label class="q3s-cost-label" for="q3sCostInput">我的 QQQ 持仓成本价</label>
        <div class="q3s-cost-input-wrap"><span>$</span><input id="q3sCostInput" type="number" inputmode="decimal" min="0" step="0.01" data-q3s-cost value="${esc(Number(state.cost || 0).toFixed(2))}" aria-label="QQQ 持仓成本价"><button type="button" class="q3s-reset-cost" data-q3s-cost-reset>恢复默认</button></div>
        <span class="q3s-cost-meta">默认成本 $${esc(num(defCost, 2))} · 现价 $${esc(num(data.latest.close, 2))}</span>
      </div>
      <div class="q3s-plan-body" data-q3s-plan-body>${planBodyHtml(data, state.cost)}</div>
      <div class="q3s-disclaimer">${esc(DISCLAIMER)}</div>
    </section>`;
  }

  function renderInner(data, state) {
    return `<div class="q3s-inner">
      ${renderTop(data, state)}
      <div class="q3s-chart-panel">
        <div class="q3s-view-tabs" role="tablist" aria-label="图表视图">
          <button type="button" class="q3s-vtab${state.view === 'trend' ? ' active' : ''}" data-q3s-view="trend">走势与预测点位图</button>
          <button type="button" class="q3s-vtab${state.view === 'perf' ? ' active' : ''}" data-q3s-view="perf">净值与回撤对比</button>
        </div>
        ${renderTrendPanel(data, state)}
        ${renderPerfPanel(data, state)}
      </div>
      ${renderPlanPanel(data, state)}
    </div>`;
  }

  function render(host) {
    if (!host || !host._q3sData) return;
    const data = host._q3sData;
    const state = host._q3sState;
    host.innerHTML = renderInner(data, state);
    requestAnimationFrame(() => {
      if (state.view === 'trend') paintTrend(host);
      else paintPerf(host);
    });
  }

  // ---------- SVG helpers ----------
  function xAxisTicks(dates, W, padL, padR) {
    const n = dates.length;
    if (!n) return [];
    const plotW = Math.max(60, W - padL - padR);
    const count = Math.min(n, Math.max(3, Math.min(8, Math.round(plotW / 90) + 1)));
    const out = [];
    for (let k = 0; k < count; k++) {
      const idx = count === 1 ? 0 : Math.round((k * (n - 1)) / (count - 1));
      if (out.length && out[out.length - 1].idx === idx) continue;
      out.push({ idx, label: dates[idx] });
    }
    return out;
  }

  function antiOverlapLabels(items, top, bottom, minGap) {
    const list = items.slice().sort((a, b) => a.y - b.y);
    let prev = top - minGap;
    for (const it of list) {
      if (it.y < prev + minGap) it.y = prev + minGap;
      prev = it.y;
    }
    let next = bottom + minGap;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].y > next - minGap) list[i].y = next - minGap;
      next = list[i].y;
    }
    for (const it of list) it.y = clamp(it.y, top, bottom);
    return list;
  }

  function bindHover(host) {
    if (host._q3sHoverBound) return;
    host._q3sHoverBound = true;
    host.addEventListener('pointermove', (ev) => {
      const wrap = ev.target.closest && ev.target.closest('.q3s-chart-wrap');
      if (!wrap || typeof wrap._q3sMove !== 'function') return;
      const rect = wrap._q3sRect || (wrap._q3sRect = wrap.getBoundingClientRect());
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      if (wrap._q3sRaf) return;
      wrap._q3sRaf = requestAnimationFrame(() => {
        wrap._q3sRaf = 0;
        wrap._q3sMove(px, py);
      });
    }, { passive: true });
    host.addEventListener('pointerleave', (ev) => {
      const wrap = ev.target.closest && ev.target.closest('.q3s-chart-wrap');
      if (wrap && typeof wrap._q3sLeave === 'function') wrap._q3sLeave();
    }, { passive: true });
    host.addEventListener('pointerout', (ev) => {
      const wrap = ev.target.closest && ev.target.closest('.q3s-chart-wrap');
      if (!wrap) return;
      const to = ev.relatedTarget;
      if (to && wrap.contains(to)) return;
      if (typeof wrap._q3sLeave === 'function') wrap._q3sLeave();
    }, { passive: true });
    const clearRects = () => {
      for (const w of host.querySelectorAll('.q3s-chart-wrap')) w._q3sRect = null;
    };
    host.addEventListener('pointerenter', clearRects, true);
    window.addEventListener('scroll', clearRects, { passive: true, capture: true });
  }

  function bind(host) {
    if (host._q3sBound) return;
    host._q3sBound = true;
    bindHover(host);
    host.addEventListener('click', (ev) => {
      const state = host._q3sState;
      if (!state || !host._q3sData) return;
      const vt = ev.target.closest('[data-q3s-view]');
      if (vt) {
        const v = vt.getAttribute('data-q3s-view');
        if (v && v !== state.view) { state.view = v; render(host); }
        return;
      }
      const rt = ev.target.closest('[data-q3s-range]');
      if (rt) {
        const r = rt.getAttribute('data-q3s-range');
        if (r && r !== state.range) { state.range = r; render(host); }
        return;
      }
      const indBtn = ev.target.closest('[data-q3s-ind]');
      if (indBtn) {
        const id = indBtn.getAttribute('data-q3s-ind');
        const filter = state.strategyFilter || 'all';
        if (!indicatorAllowed(id, filter)) {
          state.strategyFilter = 'all';
          state.indicators[id] = true;
        } else {
          state.indicators[id] = state.indicators[id] === false;
        }
        if (state.view !== 'trend') state.view = 'trend';
        render(host);
        return;
      }
      const stratBtn = ev.target.closest('[data-q3s-strategy]');
      if (stratBtn) {
        const k = stratBtn.getAttribute('data-q3s-strategy');
        if (k && k !== state.strategyFilter) {
          state.strategyFilter = k;
          if (state.view !== 'trend') state.view = 'trend';
          render(host);
        }
        return;
      }
      const card = ev.target.closest('[data-q3s-card]');
      if (card && host.contains(card)) {
        const k = card.getAttribute('data-q3s-card');
        if (k) {
          state.strategyFilter = state.strategyFilter === k ? 'all' : k;
          if (state.view !== 'trend') state.view = 'trend';
          render(host);
        }
        return;
      }
      const reset = ev.target.closest('[data-q3s-cost-reset]');
      if (reset) {
        const pp = host._q3sData.positionPlan || {};
        state.cost = Number(pp.defaultCost) || Number(host._q3sData.latest && host._q3sData.latest.close) || 0;
        state.costTouched = false;
        try { localStorage.removeItem(COST_KEY); } catch (e) { /* ignore */ }
        const input = host.querySelector('[data-q3s-cost]');
        if (input) input.value = Number(state.cost).toFixed(2);
        const body = host.querySelector('[data-q3s-plan-body]');
        if (body) body.innerHTML = planBodyHtml(host._q3sData, state.cost);
      }
    });
    host.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const card = ev.target.closest && ev.target.closest('[data-q3s-card]');
      if (!card) return;
      ev.preventDefault();
      card.click();
    });
    host.addEventListener('input', (ev) => {
      const input = ev.target.closest && ev.target.closest('[data-q3s-cost]');
      if (!input) return;
      const state = host._q3sState;
      if (!state || !host._q3sData) return;
      const v = Number(String(input.value || '').replace(/,/g, ''));
      if (!Number.isFinite(v) || v <= 0) return;
      state.cost = v;
      state.costTouched = true;
      saveCost(v);
      const body = host.querySelector('[data-q3s-plan-body]');
      if (body) body.innerHTML = planBodyHtml(host._q3sData, v);
    });
  }

  function paintTrend(host) {
    const data = host && host._q3sData;
    const state = host && host._q3sState;
    const wrap = host && host.querySelector('[data-q3s-wrap="trend"]');
    if (!data || !state || !wrap) return;
    const stage = wrap.querySelector('[data-q3s-stage]');
    if (!stage) return;
    const model = trendSlice(data, state.range);
    if (!model || !model.dates || !model.dates.length) {
      stage.innerHTML = '<div class="q3s-empty">暂无 QQQ 走势数据</div>';
      return;
    }
    const CZ = window.ChartZoom;
    const baseKey = `trend|${state.range}|${model.dates.length}|${data.asOf}`;
    if (CZ) CZ.ensureBase(wrap, baseKey);
    const czState = CZ ? CZ.state(wrap) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    const xView = CZ ? CZ.view(model.dates.length, czState, 6) : { vs: 0, ve: model.dates.length - 1, span: model.dates.length, zoom: 1 };
    const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
    const vStart = xView.vs;
    const vEnd = xView.ve;
    const W = Math.max(300, Math.floor(stage.clientWidth || wrap.clientWidth || 860));
    const compact = W < 560;
    const padL = compact ? 40 : 52;
    const padR = compact ? 96 : 128;
    const padT = compact ? 26 : 30;
    const padB = compact ? 34 : 40;
    const plotW = Math.max(80, W - padL - padR);
    const basePlotH = compact ? 300 : 440;
    const plotH = Math.round(basePlotH * yZoom);
    const H = padT + padB + plotH;

    const slice = (arr) => (Array.isArray(arr) ? arr.slice(vStart, vEnd + 1) : []);
    const visDates = slice(model.dates);
    const visClose = slice(model.close);
    const visMa200 = slice(model.ma200);
    const filter = state.strategyFilter || 'all';
    const showWith = (ind) => {
      if (!indicatorOn(state, ind)) return false;
      // 全部策略总览默认只画 QQQ 收盘 + MA200 门控线 + 信号，避免 7 条指标线缠成毛线；点选单策略时自动展开对应指标线
      if (filter === 'all' && !SHARED_INDICATORS.includes(ind)) return false;
      return true;
    };
    const visSt = showWith('st') ? slice(model.supertrend) : [];
    const visMa50 = showWith('ma50') ? slice(model.ma50) : [];
    const visMa20 = showWith('ma20') ? slice(model.ma20) : [];
    const visT10 = showWith('t10') ? slice(model.donchian10H) : [];
    const visT5 = showWith('t5') ? slice(model.donchian5L) : [];
    const levels = model.levels || {};
    const levelDefs = [
      { key: 'supertrendFlip', ind: 'st', text: `超趋轨道 $${num(levels.supertrendFlip, 2)}`, val: levels.supertrendFlip, cls: 'lv-st' },
      { key: 'ma50', ind: 'ma50', text: `MA50 $${num(levels.ma50, 2)}`, val: levels.ma50, cls: 'lv-ma50' },
      { key: 'ma20', ind: 'ma20', text: `MA20 $${num(levels.ma20, 2)}`, val: levels.ma20, cls: 'lv-ma20' },
      { key: 'turtle10H', ind: 't10', text: `海龟10H $${num(levels.turtle10H, 2)}`, val: levels.turtle10H, cls: 'lv-t10' },
      { key: 'turtle5L', ind: 't5', text: `海龟5L $${num(levels.turtle5L, 2)}`, val: levels.turtle5L, cls: 'lv-t5' },
      { key: 'ma200', ind: 'ma200', text: `MA200 门控 $${num(levels.ma200, 2)}`, val: levels.ma200, cls: 'lv-ma200' },
    ].filter((x) => showWith(x.ind) && Number.isFinite(Number(x.val)) && Number(x.val) > 0)
      .map((x) => ({ ...x, faded: indicatorFaded(state, x.ind) }));

    const vals = [];
    const scaleSeries = [];
    if (showWith('close')) scaleSeries.push(visClose);
    if (showWith('ma200')) scaleSeries.push(visMa200);
    if (showWith('st')) scaleSeries.push(visSt);
    if (showWith('ma50')) scaleSeries.push(visMa50);
    if (showWith('ma20')) scaleSeries.push(visMa20);
    if (showWith('t10')) scaleSeries.push(visT10);
    if (showWith('t5')) scaleSeries.push(visT5);
    for (const arr of scaleSeries) {
      for (const v of arr) if (Number.isFinite(Number(v)) && Number(v) > 0) vals.push(Number(v));
    }
    for (const lv of levelDefs) vals.push(Number(lv.val));
    if (!vals.length) {
      for (const v of visClose) if (Number.isFinite(Number(v)) && Number(v) > 0) vals.push(Number(v));
    }
    if (!vals.length) {
      stage.innerHTML = '<div class="q3s-empty">暂无有效点位数据</div>';
      return;
    }
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const span = Math.max(0.01, hi - lo);
    lo -= span * 0.06; hi += span * 0.06;
    const yOf = (v) => padT + ((hi - v) / (hi - lo)) * plotH;
    const stepV = Math.max(1, vEnd - vStart);
    const xOf = (i) => padL + ((i - vStart) / stepV) * plotW;

    const pathOf = (arr, startIdx = vStart) => {
      let d = '';
      let open = false;
      for (let j = 0; j < arr.length; j++) {
        const v = arr[j];
        const idx = startIdx + j;
        if (idx < vStart || idx > vEnd) continue;
        if (!Number.isFinite(Number(v)) || Number(v) <= 0) { open = false; continue; }
        const x = xOf(idx).toFixed(1);
        const y = yOf(Number(v)).toFixed(1);
        d += `${open ? 'L' : 'M'}${x},${y}`;
        open = true;
      }
      return d;
    };

    // 水平网格 + y 轴刻度
    let grid = '';
    const yTicks = compact ? 4 : 5;
    for (let k = 0; k <= yTicks; k++) {
      const v = lo + ((hi - lo) * k) / yTicks;
      const y = yOf(v).toFixed(1);
      grid += `<line class="q3s-grid" x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}"/>`;
      grid += `<text class="q3s-axis-y" x="${padL - 6}" y="${y}" text-anchor="end" dominant-baseline="middle">$${esc(v.toFixed(v > 100 ? 0 : 2))}</text>`;
    }

    // 右侧触发虚线 + 防重叠标签
    const labelItems = levelDefs.map((lv) => {
      const y = clamp(yOf(Number(lv.val)), padT + 6, padT + plotH - 6);
      return { ...lv, y };
    });
    const placed = antiOverlapLabels(labelItems, padT + 8, padT + plotH - 8, compact ? 12 : 14);
    let levelSvg = '';
    for (const lv of placed) {
      const y = clamp(yOf(Number(lv.val)), padT, padT + plotH);
      const fadedCls = lv.faded ? ' q3s-faded' : '';
      levelSvg += `<line class="q3s-level ${esc(lv.cls)}${fadedCls}" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>`;
      levelSvg += `<text class="q3s-level-label ${esc(lv.cls)}${fadedCls}" x="${W - padR + 6}" y="${lv.y.toFixed(1)}" text-anchor="start" dominant-baseline="middle">${esc(lv.text)}</text>`;
    }

    // 主线
    let lines = '';
    const addLine = (arr, cls, startIdx = vStart, faded = false) => {
      const d = pathOf(arr, startIdx);
      if (d) lines += `<path class="q3s-line ${cls}${faded ? ' q3s-faded' : ''}" d="${d}"/>`;
    };
    if (showWith('t10')) addLine(visT10, 'q3s-t10', vStart, indicatorFaded(state, 't10'));
    if (showWith('t5')) addLine(visT5, 'q3s-t5', vStart, indicatorFaded(state, 't5'));
    if (showWith('ma200')) addLine(visMa200, 'q3s-ma200', vStart, indicatorFaded(state, 'ma200'));
    if (showWith('ma50')) addLine(visMa50, 'q3s-ma50', vStart, indicatorFaded(state, 'ma50'));
    if (showWith('ma20')) addLine(visMa20, 'q3s-ma20', vStart, indicatorFaded(state, 'ma20'));
    if (showWith('st')) addLine(visSt, 'q3s-st', vStart, indicatorFaded(state, 'st'));
    if (showWith('close')) addLine(visClose, 'q3s-close', vStart, indicatorFaded(state, 'close'));

    // 历史加/减仓标记：同日同向多策略合并 + 策略归属标签 + 相邻标签错位引线
    let sigSvg = '';
    let sigLabelSvg = '';
    if (showWith('signals')) {
      const groups = groupSignals(model.signals, { vStart, vEnd });
      const labels = [];
      for (const g of groups) {
        const x = xOf(g.i);
        const price = Number(g.price);
        const y = yOf(price);
        const count = g.strategies.length;
        const faded = filter !== 'all' && !g.strategies.includes(filter);
        const fadedCls = faded ? ' q3s-faded' : '';
        const actionCls = g.action === 'buy' ? 'add' : 'reduce';
        const triH = count >= 3 ? 18 : count === 2 ? 15 : 12;
        const halfW = count >= 3 ? 11 : count === 2 ? 9 : 7;
        const d = g.action === 'buy'
          ? `M${x.toFixed(1)},${(y - triH).toFixed(1)} l${halfW},${triH} h-${halfW * 2} z`
          : `M${x.toFixed(1)},${(y + triH).toFixed(1)} l${halfW},-${triH} h-${halfW * 2} z`;
        if (count >= 3) {
          const haloCy = g.action === 'buy' ? y - triH * 0.42 : y + triH * 0.42;
          sigSvg += `<circle class="q3s-sig-halo q3s-sig-halo-${actionCls}${fadedCls}" cx="${x.toFixed(1)}" cy="${haloCy.toFixed(1)}" r="${triH + 5}"/>`;
        }
        sigSvg += `<path class="q3s-sig q3s-sig-${actionCls} q3s-sig-count-${count}${fadedCls}" d="${d}"/>`;
        // 全部策略模式下仅对 ≥2 策略共振点打文字标签，单策略点保留干净三角（悬停看详情），彻底消除文字糊成一团
        if (filter === 'all' && count < 2) continue;
        const text = signalGroupLabel(g);
        const fontSize = count >= 3 ? (compact ? 10 : 11) : count === 2 ? (compact ? 9.5 : 10.5) : (compact ? 9 : 10);
        const labelW = estimateSignalLabelWidth(text, fontSize) + 2;
        const baseY = g.action === 'buy' ? y - triH - 8 : y + triH + 8;
        const half = Math.min(labelW / 2, Math.max(16, plotW / 2 - 2));
        const lx = clamp(x, padL + half, padL + plotW - half);
        labels.push({
          x: lx,
          anchorX: x,
          anchorY: g.action === 'buy' ? y - triH : y + triH,
          baseY,
          action: g.action,
          text,
          fontSize,
          width: labelW,
          height: fontSize + 5,
          group: g,
          faded,
        });
      }
      const laid = layoutSignalLabels(labels, {
        threshold: 58,
        step: 18,
        lineH: 17,
        minY: padT + 10,
        maxY: padT + plotH - 10,
      });
      for (const lb of laid) {
        const fadedCls = lb.faded ? ' q3s-faded' : '';
        if (lb.leader) {
          const dy = lb.action === 'buy' ? 6 : -6;
          sigLabelSvg += `<line class="q3s-sig-leader${fadedCls}" x1="${lb.anchorX.toFixed(1)}" y1="${lb.anchorY.toFixed(1)}" x2="${lb.x.toFixed(1)}" y2="${(lb.y + dy).toFixed(1)}"/>`;
        }
        const count = lb.group.strategies.length;
        const extraCls = `${count >= 2 ? ' q3s-sig-label-merged' : ''}${count >= 3 ? ' q3s-sig-label-full' : ''}`;
        sigLabelSvg += `<text class="q3s-sig-label q3s-sig-label-${lb.action}${extraCls}${fadedCls}" x="${lb.x.toFixed(1)}" y="${lb.y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle">${esc(lb.text)}</text>`;
      }
    }

    // x 轴日期刻度
    const xt = xAxisTicks(visDates, W, padL, padR);
    let xTicks = `<line class="q3s-axis-base" x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}"/>`;
    for (const t of xt) {
      const x = xOf(vStart + t.idx).toFixed(1);
      xTicks += `<line class="q3s-grid-v" x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}"/>`;
      xTicks += `<line class="q3s-axis-tick" x1="${x}" y1="${padT + plotH}" x2="${x}" y2="${padT + plotH + 5}"/>`;
      xTicks += `<text class="q3s-axis-x" x="${x}" y="${H - 10}" text-anchor="middle">${esc(dateShort(t.label))}</text>`;
    }

    const svg = `<svg class="q3s-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="QQQ 走势与三策略预测点位图">
      <g class="q3s-grid-layer">${grid}${xTicks}</g>
      <g class="q3s-level-layer">${levelSvg}</g>
      <g class="q3s-line-layer">${lines}</g>
      <g class="q3s-sig-layer">${sigSvg}${sigLabelSvg}</g>
      <line class="q3s-cross" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" style="display:none"/>
      <circle class="q3s-cross-dot" cx="0" cy="0" r="3.5" style="display:none"/>
      <rect class="q3s-plot-hit" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="transparent"/>
    </svg>`;
    const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
    stage.innerHTML = `${toolbarHtml}${svg}`;
    wrap._q3sGeom = {
      W, H, padL, padT, plotW, plotH, vStart, vEnd, xt, yOf, xOf,
      visDates, visClose, states: model.states, model, levels, levelDefs, compact,
    };
    wrap._q3sRect = null;
    const readout = host.querySelector('[data-q3s-readout="trend"]');
    if (readout) readout.textContent = '悬停图表查看当日收盘、策略状态与触发点位；点击指标或策略可筛选保留项';

    wrap._q3sMove = (px, py) => {
      const g = wrap._q3sGeom;
      if (!g || !g.visDates.length) return;
      const svgEl = stage.querySelector('svg.q3s-svg');
      if (!svgEl) return;
      const x = clamp(px, g.padL, g.padL + g.plotW);
      const idx = clamp(Math.round(g.vStart + ((x - g.padL) / g.plotW) * Math.max(1, g.vEnd - g.vStart)), g.vStart, g.vEnd);
      const local = idx - g.vStart;
      const date = g.visDates[local];
      const closeVal = g.visClose[local];
      if (date == null || !Number.isFinite(Number(closeVal))) return;
      const xx = g.xOf(idx);
      const yy = g.yOf(Number(closeVal));
      const cross = svgEl.querySelector('.q3s-cross');
      const dot = svgEl.querySelector('.q3s-cross-dot');
      if (cross) { cross.setAttribute('x1', xx.toFixed(1)); cross.setAttribute('x2', xx.toFixed(1)); cross.style.display = ''; }
      if (dot) { dot.setAttribute('cx', xx.toFixed(1)); dot.setAttribute('cy', yy.toFixed(1)); dot.style.display = ''; }
      const m = g.model;
      const stBits = STRATS.map((k) => {
        const st = g.states[k] || {};
        const sig = st.signal && st.signal[local];
        const exp = st.exposure && st.exposure[local];
        const nm = STRATEGY_SHORT[k] || k;
        const long = sig === 1 || sig === 'long';
        return `<span class="q3s-tip-item q3s-tip-${long ? 'long' : 'short'}"><i>${nm}</i><b class="q3s-dir q3s-dir-${long ? 'long' : 'short'}">${long ? '低吸区' : '过热区'}</b> · ${exp != null ? Math.round(Number(exp)) + '%' : '—'}</span>`;
      }).join('');
      const daySigs = [];
      for (const k of STRATS) {
        const list = (m && m.signals && m.signals[k]) || [];
        for (const s of list) {
          if (s.date !== date) continue;
          daySigs.push({
            ...s,
            strategyKey: s.strategyKey || k,
            strategyShort: s.strategyShort || STRATEGY_SHORT[k] || k,
            action: normalizeAction(s.action),
          });
        }
      }
      const sigMap = new Map();
      for (const s of daySigs) {
        if (s.action !== 'buy' && s.action !== 'sell') continue;
        const expArr = m && m.states && m.states[s.strategyKey] && m.states[s.strategyKey].exposure;
        const prev = expArr && s.i > 0 ? Number(expArr[s.i - 1]) : null;
        const to = Number(s.targetPos != null ? s.targetPos : (s.positionPct != null ? s.positionPct : (s.action === 'buy' ? 100 : 50)));
        const from = Number.isFinite(prev) ? Math.round(prev) : (s.action === 'buy' ? Math.max(0, to - 50) : Math.min(100, to + 50));
        const key = `${s.action}|${from}|${to}`;
        let entry = sigMap.get(key);
        if (!entry) { entry = { action: s.action, from, to, names: [] }; sigMap.set(key, entry); }
        if (!entry.names.includes(s.strategyShort)) entry.names.push(s.strategyShort);
      }
      const dayParts = [];
      for (const e of sigMap.values()) {
        dayParts.push(`${e.names.join('+')} 触发${e.action === 'buy' ? '补满' : '减半'} (${e.from}% → ${e.to}%)`);
      }
      const daySigText = dayParts.length ? `当日信号：${dayParts.join('；')}` : '';
      const showDisciplineNote = daySigs.length > 0;
      const footBits = [];
      if (indicatorFocused(state, 'st')) footBits.push(`超趋轨 $${num(g.levels.supertrendFlip, 2)}`);
      if (indicatorFocused(state, 'ma50')) footBits.push(`MA50 $${num(g.levels.ma50, 2)}`);
      if (indicatorFocused(state, 't10')) footBits.push(`10H $${num(g.levels.turtle10H, 2)}`);
      if (indicatorFocused(state, 'ma200')) footBits.push(`MA200 $${num(g.levels.ma200, 2)}`);
      const tip = wrap.querySelector('[data-q3s-tip]');
      if (tip) {
        tip.hidden = false;
        tip.innerHTML = `<div class="q3s-tip-head"><b>${esc(date)}</b><span>QQQ $${esc(num(closeVal, 2))}</span></div>
          ${daySigText ? `<div class="q3s-tip-signals">${esc(daySigText)}</div>` : ''}
          <div class="q3s-tip-grid">${stBits}</div>
          ${footBits.length ? `<div class="q3s-tip-foot">${esc(footBits.join(' · '))}</div>` : ''}
          ${showDisciplineNote ? `<div class="q3s-tip-note">${esc(disciplineNote(data))}</div>` : ''}`;
        const tipH = tip.offsetHeight || (g.compact ? 110 : 100);
        const tipW = tip.offsetWidth || (g.compact ? 200 : 260);
        const left = clamp(px + 12, 4, Math.max(4, g.W - tipW - 4));
        tip.style.left = `${left}px`;
        tip.style.top = `${clamp(py - 10, 4, Math.max(4, g.H - tipH - 4))}px`;
      }
      const read = host.querySelector('[data-q3s-readout="trend"]');
      if (read) read.innerHTML = `<span class="q3s-rd-date">${esc(date)}</span><span>QQQ <b>$${esc(num(closeVal, 2))}</b></span>${stBits}`;
    };
    wrap._q3sLeave = () => {
      const svgEl = stage.querySelector('svg.q3s-svg');
      if (svgEl) {
        for (const sel of ['.q3s-cross', '.q3s-cross-dot']) {
          const el = svgEl.querySelector(sel);
          if (el) el.style.display = 'none';
        }
      }
      const tip = wrap.querySelector('[data-q3s-tip]');
      if (tip) tip.hidden = true;
    };
    if (CZ) {
      CZ.bind(wrap, {
        svgSelector: 'svg.q3s-svg',
        hitSelector: '.q3s-plot-hit',
        getTotal: () => model.dates.length,
        minPoints: 6,
        onChange: () => paintTrend(host),
      });
    }
    const brushEl = host.querySelector('[data-q3s-brush="trend"]');
    if (brushEl && window.ChartTimeBrush) {
      window.ChartTimeBrush.sync(wrap, brushEl, {
        dates: model.dates,
        baseKey,
        minPoints: 6,
        onChange: () => paintTrend(host),
      });
    }
  }

  function paintPerf(host) {
    const data = host && host._q3sData;
    const state = host && host._q3sState;
    const wrap = host && host.querySelector('[data-q3s-wrap="perf"]');
    if (!data || !state || !wrap) return;
    const stage = wrap.querySelector('[data-q3s-stage]');
    if (!stage) return;
    const bt = data.backtest;
    if (!bt || !Array.isArray(bt.dates) || !bt.dates.length) {
      stage.innerHTML = '<div class="q3s-empty">暂无净值对比数据</div>';
      return;
    }
    const CZ = window.ChartZoom;
    const baseKey = `perf|${bt.dates.length}|${bt.dates[bt.dates.length - 1]}`;
    if (CZ) CZ.ensureBase(wrap, baseKey);
    const czState = CZ ? CZ.state(wrap) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    const xView = CZ ? CZ.view(bt.dates.length, czState, 6) : { vs: 0, ve: bt.dates.length - 1 };
    const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
    const vStart = xView.vs;
    const vEnd = xView.ve;
    const W = Math.max(300, Math.floor(stage.clientWidth || wrap.clientWidth || 860));
    const compact = W < 560;
    const padL = compact ? 42 : 54;
    const padR = compact ? 14 : 20;
    const padT = compact ? 18 : 22;
    const padB = compact ? 24 : 28;
    const plotW = Math.max(80, W - padL - padR);
    const upperH = Math.round((compact ? 150 : 215) * yZoom);
    const lowerH = Math.round((compact ? 78 : 108) * yZoom);
    const gap = compact ? 20 : 26;
    const H = padT + upperH + gap + lowerH + padB;
    const lowerTop = padT + upperH + gap;

    const series = [];
    if (bt.buyHold) series.push({ key: 'bh', name: bt.buyHold.name || '一直拿着 QQQ', nav: bt.buyHold.nav || [], dd: bt.buyHold.drawdown || [] });
    for (const k of STRATS) {
      const s = bt.strategies && bt.strategies[k];
      if (s) series.push({ key: k, name: s.name || k, nav: s.nav || [], dd: s.drawdown || [] });
    }
    if (!series.length) { stage.innerHTML = '<div class="q3s-empty">暂无净值对比数据</div>'; return; }
    const slice = (arr) => (Array.isArray(arr) ? arr.slice(vStart, vEnd + 1) : []);
    const visDates = slice(bt.dates);
    const navVals = [];
    let maxDd = 0;
    for (const s of series) {
      s.vNav = slice(s.nav);
      s.vDd = slice(s.dd);
      for (const v of s.vNav) if (Number.isFinite(Number(v)) && Number(v) > 0) navVals.push(Number(v));
      for (const v of s.vDd) if (Number.isFinite(Number(v))) maxDd = Math.max(maxDd, Math.abs(Number(v)));
    }
    if (!navVals.length) { stage.innerHTML = '<div class="q3s-empty">暂无净值数据</div>'; return; }
    let lo = Math.min(...navVals);
    let hi = Math.max(...navVals);
    if (hi <= lo) { hi = lo * 1.02; lo *= 0.98; }
    const logLo = Math.log10(lo);
    const logHi = Math.log10(hi);
    const yNav = (v) => padT + ((logHi - Math.log10(Number(v))) / (logHi - logLo)) * upperH;
    const yDd = (dd) => lowerTop + (Math.min(1, Math.abs(Number(dd)) / Math.max(0.01, maxDd))) * lowerH;
    const stepV = Math.max(1, vEnd - vStart);
    const xOf = (i) => padL + ((i - vStart) / stepV) * plotW;

    let grid = '';
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const logv = logLo + (logHi - logLo) * (1 - t);
      const v = Math.pow(10, logv);
      const y = padT + t * upperH;
      grid += `<line class="q3s-grid" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>`;
      grid += `<text class="q3s-axis-y" x="${padL - 6}" y="${y.toFixed(1)}" text-anchor="end" dominant-baseline="middle">$${esc(v.toFixed(v >= 10 ? 1 : 2))}</text>`;
    }
    for (let k = 0; k <= 2; k++) {
      const dd = (maxDd * (1 - k / 2));
      const y = lowerTop + (k / 2) * lowerH;
      grid += `<line class="q3s-grid" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>`;
      grid += `<text class="q3s-axis-y" x="${padL - 6}" y="${y.toFixed(1)}" text-anchor="end" dominant-baseline="middle">${esc(dd <= 0.0001 ? '0%' : `-${(dd * 100).toFixed(0)}%`)}</text>`;
    }
    grid += `<text class="q3s-panel-sub" x="${padL}" y="${padT - 5}">对数净值（1 元变成多少）</text>`;
    grid += `<text class="q3s-panel-sub" x="${padL}" y="${lowerTop - 5}">水下回撤</text>`;

    let paths = '';
    for (const s of series) {
      let d = '';
      let fill = '';
      let open = false;
      s.vNav.forEach((v, j) => {
        if (!Number.isFinite(Number(v)) || Number(v) <= 0) { open = false; return; }
        const x = xOf(vStart + j).toFixed(1);
        const y = yNav(v).toFixed(1);
        d += `${open ? 'L' : 'M'}${x},${y}`;
        open = true;
      });
      if (d) paths += `<path class="q3s-nav-line q3s-nav-${esc(s.key)}" d="${d}"/>`;
      let ddOpen = false;
      s.vDd.forEach((v, j) => {
        if (!Number.isFinite(Number(v))) { ddOpen = false; return; }
        const x = xOf(vStart + j).toFixed(1);
        const y = yDd(v).toFixed(1);
        fill += `${ddOpen ? 'L' : 'M'}${x},${y}`;
        ddOpen = true;
      });
      if (fill) {
        if (s.key === 'bh') {
          const firstX = xOf(vStart).toFixed(1);
          const lastX = xOf(vEnd).toFixed(1);
          paths += `<path class="q3s-dd-area q3s-dd-area-bh" d="${fill}L${lastX},${lowerTop}L${firstX},${lowerTop}Z"/>`;
        }
        paths += `<path class="q3s-dd-line q3s-dd-${esc(s.key)}" d="${fill}"/>`;
      }
    }

    const xt = xAxisTicks(visDates, W, padL, padR);
    let xTicks = '';
    for (const t of xt) {
      if (t.idx < 0 || t.idx >= visDates.length) continue;
      const x = xOf(vStart + t.idx).toFixed(1);
      xTicks += `<line class="q3s-grid-v" x1="${x}" y1="${padT}" x2="${x}" y2="${lowerTop + lowerH}"/>`;
      xTicks += `<text class="q3s-axis-x" x="${x}" y="${H - 6}" text-anchor="middle">${esc(dateShort(t.label))}</text>`;
    }

    let legend = `<div class="q3s-legend">${series.map((s) => `<span class="q3s-lg-item"><i class="q3s-swatch q3s-sw-${esc(s.key)}"></i>${esc(s.name)}</span>`).join('')}</div>`;
    const svg = `<svg class="q3s-svg q3s-perf-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="三策略净值与回撤对比图">
      <g>${grid}${xTicks}</g>
      <g>${paths}</g>
      <line class="q3s-cross" x1="0" y1="${padT}" x2="0" y2="${lowerTop + lowerH}" style="display:none"/>
      <circle class="q3s-cross-dot" cx="0" cy="0" r="3.5" style="display:none"/>
      <rect class="q3s-plot-hit" x="${padL}" y="${padT}" width="${plotW}" height="${upperH + gap + lowerH}" fill="transparent"/>
    </svg>`;
    const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
    stage.innerHTML = `${toolbarHtml}${legend}${svg}`;
    wrap._q3sGeom = { W, H, padL, padT, plotW, upperH, lowerH, lowerTop, vStart, vEnd, visDates, series };
    wrap._q3sRect = null;
    const readout = host.querySelector('[data-q3s-readout="perf"]');
    if (readout) readout.textContent = '悬停图表查看各策略净值与回撤';

    wrap._q3sMove = (px, py) => {
      const g = wrap._q3sGeom;
      if (!g || !g.visDates.length) return;
      const svgEl = stage.querySelector('svg.q3s-perf-svg');
      if (!svgEl) return;
      const x = clamp(px, g.padL, g.padL + g.plotW);
      const idx = clamp(Math.round(g.vStart + ((x - g.padL) / g.plotW) * Math.max(1, g.vEnd - g.vStart)), g.vStart, g.vEnd);
      const local = idx - g.vStart;
      const date = g.visDates[local];
      if (!date) return;
      const xx = g.padL + ((idx - g.vStart) / Math.max(1, g.vEnd - g.vStart)) * g.plotW;
      const cross = svgEl.querySelector('.q3s-cross');
      const dot = svgEl.querySelector('.q3s-cross-dot');
      if (cross) { cross.setAttribute('x1', xx.toFixed(1)); cross.setAttribute('x2', xx.toFixed(1)); cross.style.display = ''; }
      const firstS = g.series[0];
      if (dot && firstS && firstS.vNav && Number.isFinite(Number(firstS.vNav[local]))) {
        const y = padT + ((logHi - Math.log10(Number(firstS.vNav[local]))) / (logHi - logLo)) * upperH;
        dot.setAttribute('cx', xx.toFixed(1)); dot.setAttribute('cy', y.toFixed(1)); dot.style.display = '';
      }
      const bits = g.series.map((s) => {
        const nav = s.vNav && s.vNav[local];
        const dd = s.vDd && s.vDd[local];
        return `<span class="q3s-tip-item q3s-tip-${esc(s.key)}"><i class="q3s-swatch q3s-sw-${esc(s.key)}"></i>${esc(s.name)}：$${esc(num(nav, 2))} / ${esc(pct(dd == null ? null : dd * 100, 1))}</span>`;
      }).join('');
      const tip = wrap.querySelector('[data-q3s-tip]');
      if (tip) {
        tip.hidden = false;
        tip.innerHTML = `<div class="q3s-tip-head"><b>${esc(date)}</b></div><div class="q3s-tip-grid">${bits}</div>`;
        tip.style.left = `${clamp(px + 12, 4, Math.max(4, g.W - (g.compact ? 200 : 280)))}px`;
        tip.style.top = `${clamp(py + 8, 4, Math.max(4, g.H - 120))}px`;
      }
      const read = host.querySelector('[data-q3s-readout="perf"]');
      if (read) read.innerHTML = `<span class="q3s-rd-date">${esc(date)}</span>${bits}`;
    };
    wrap._q3sLeave = () => {
      const svgEl = stage.querySelector('svg.q3s-perf-svg');
      if (svgEl) for (const sel of ['.q3s-cross', '.q3s-cross-dot']) {
        const el = svgEl.querySelector(sel);
        if (el) el.style.display = 'none';
      }
      const tip = wrap.querySelector('[data-q3s-tip]');
      if (tip) tip.hidden = true;
    };
    if (CZ) {
      CZ.bind(wrap, {
        svgSelector: 'svg.q3s-perf-svg',
        hitSelector: '.q3s-plot-hit',
        getTotal: () => bt.dates.length,
        minPoints: 6,
        onChange: () => paintPerf(host),
      });
    }
    const brushEl = host.querySelector('[data-q3s-brush="perf"]');
    if (brushEl && window.ChartTimeBrush) {
      window.ChartTimeBrush.sync(wrap, brushEl, {
        dates: bt.dates,
        baseKey,
        minPoints: 6,
        onChange: () => paintPerf(host),
      });
    }
  }

  function mount(host, opts) {
    if (!host) return;
    if (host._q3sMounted) return;
    host._q3sMounted = true;
    host._q3sOpts = opts || {};
    if (!opts || !opts.keepData) {
      host.innerHTML = '<div class="q3s-loading">正在加载 QQQ 三大稳健策略…</div>';
    }
    bind(host);
    const run = async (force) => {
      const id = (host._q3sReqId || 0) + 1;
      host._q3sReqId = id;
      try {
        const res = await fetch('/api/qqq-top3-strategy' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        if (json.error) throw new Error(json.error);
        if (id !== host._q3sReqId) return;
        host._q3sData = json;
        if (!host._q3sState) initState(host, json);
        else if (!host._q3sState.costTouched) host._q3sState.cost = Number(json.positionPlan && json.positionPlan.defaultCost) || host._q3sState.cost;
        render(host);
      } catch (e) {
        if (id !== host._q3sReqId) return;
        if (host._q3sData) render(host);
        else host.innerHTML = `<div class="q3s-empty">QQQ 三大稳健策略数据加载失败：${esc(e.message || e)}</div>`;
      }
    };
    host._q3sRun = run;
    run(false);
  }

  function mountTheme() {
    if (!document.documentElement.dataset.pack) return;
    const sec = document.getElementById('sec-forecast');
    const fcMod = document.getElementById('etfForecastModule');
    const anchor = fcMod || sec;
    if (!anchor) return;
    let box = document.getElementById('qqqTop3StrategyThemeBox');
    if (!box) {
      box = document.createElement('section');
      box.id = 'qqqTop3StrategyThemeBox';
      box.className = 'q3s-theme-box q3s-host etp-chart-scope';
      box.setAttribute('data-fold-title', TITLE);
      box.setAttribute('data-fold-sub', DESC);
      const fold = anchor.closest ? anchor.closest('details.site-fold-node') : null;
      if (fold && fold.parentElement) fold.parentElement.insertBefore(box, fold.nextSibling);
      else if (anchor.parentElement) anchor.parentElement.insertBefore(box, anchor.nextSibling);
      else anchor.appendChild(box);
      if (window.SiteModuleFold && typeof window.SiteModuleFold.sync === 'function') window.SiteModuleFold.sync();
    }
    mount(box, { node: true });
  }

  const A = {
    render: (containerEl, data) => {
      if (!containerEl) return;
      bind(containerEl);
      containerEl._q3sData = data;
      if (!containerEl._q3sState) initState(containerEl, data);
      render(containerEl);
    },
    mount,
    mountTheme,
    repaint: () => {
      const host = document.getElementById('qqqTop3StrategyBox') || document.getElementById('qqqTop3StrategyThemeBox');
      if (!host || !host._q3sData) return;
      if (host._q3sState.view === 'trend') paintTrend(host);
      else paintPerf(host);
    },
    refresh: (force) => {
      const host = document.getElementById('qqqTop3StrategyBox') || document.getElementById('qqqTop3StrategyThemeBox');
      if (host && typeof host._q3sRun === 'function') return host._q3sRun(!!force);
      return null;
    },
    _test: { groupSignals, signalGroupLabel, layoutSignalLabels, regimeOf, normalizeAction },
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { groupSignals, signalGroupLabel, layoutSignalLabels, regimeOf, normalizeAction };
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  window.SiteQqqTop3Strategy = A;

  function boot() {
    if (document.getElementById('qqqTop3StrategyBox')) mount(document.getElementById('qqqTop3StrategyBox'));
    if (document.documentElement.dataset.pack) mountTheme();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  let roRaf = 0;
  window.addEventListener('resize', () => {
    if (roRaf) return;
    roRaf = requestAnimationFrame(() => {
      roRaf = 0;
      const host = document.getElementById('qqqTop3StrategyBox') || document.getElementById('qqqTop3StrategyThemeBox');
      if (!host || !host._q3sData) return;
      for (const w of host.querySelectorAll('.q3s-chart-wrap')) w._q3sRect = null;
      if (host._q3sState.view === 'trend') paintTrend(host);
      else paintPerf(host);
    });
  }, { passive: true });
})();
