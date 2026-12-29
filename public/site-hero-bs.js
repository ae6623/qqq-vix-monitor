/* 全站共享首屏「模块 0」极简 B/S 信号大屏（唯一实现）：
 *   - 覆盖 /m5（策略与风控）与 /etf（含 5 套 /etf/* 主题页）；
 *   - 1 放上面（主大字 B/S）+ 2 放下面（横向三栏分项 B/S）；
 *   - 严格 A 股涨红跌绿（--c-up / --c-down），震荡/中性一律归 B。
 */
(function () {
  'use strict';

  const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');
  const COLLAPSE_KEY = 'site_hero_bs_collapsed_v1';

  function detectMode() {
    const p = (location.pathname || '/').replace(/\/+$/, '') || '/';
    if (p === '/m5' || p === '/index.html') return 'm5';
    if (p === '/' || p === '/etf' || p.startsWith('/etf/')) return 'etf';
    return null;
  }

  function getJson(url) {
    if (window.App && window.App.api && typeof window.App.api.getJson === 'function') {
      return window.App.api.getJson(url, { timeoutMs: 12000 }).catch(() => null);
    }
    return fetch(url, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }

  function fmtPct(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return '--';
    return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
  }

  function isCollapsed(mode) {
    try {
      return localStorage.getItem(`${COLLAPSE_KEY}:${mode}`) === '1';
    } catch {
      return false;
    }
  }

  function setCollapsed(mode, val) {
    try {
      localStorage.setItem(`${COLLAPSE_KEY}:${mode}`, val ? '1' : '0');
    } catch {}
  }

  function buildMiniKlineSvg(bars, opts) {
    const arr = (Array.isArray(bars) ? bars : []).filter((b) => b && Number.isFinite(Number(b.close ?? b.v))).slice(-22);
    if (arr.length < 3) return '';
    const W = (opts && opts.w) || 260;
    const H = (opts && opts.h) || 110;
    const padL = 6;
    const padR = 42;
    const padT = 10;
    const padB = 18;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const norm = arr.map((b, i) => {
      const close = Number(b.close ?? b.v);
      const prevC = i > 0 ? Number(arr[i - 1].close ?? arr[i - 1].v) : close;
      const open = Number.isFinite(Number(b.open)) ? Number(b.open) : prevC;
      const high = Number.isFinite(Number(b.high)) ? Number(b.high) : Math.max(open, close);
      const low = Number.isFinite(Number(b.low)) ? Number(b.low) : Math.min(open, close);
      const date = String(b.date || b.d || '').slice(5, 10);
      return { open, high, low, close, date };
    });
    let minP = Infinity;
    let maxP = -Infinity;
    for (const b of norm) {
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
    }
    const span = Math.max(1e-6, maxP - minP);
    const lo = minP - span * 0.08;
    const hi = maxP + span * 0.08;
    const yOf = (p) => padT + ((hi - p) / (hi - lo)) * plotH;
    const step = plotW / norm.length;
    const bodyW = Math.max(3, Math.min(9, step * 0.62));
    const dec = (opts && opts.dec != null) ? opts.dec : (maxP < 20 ? 3 : 2);
    const last = norm[norm.length - 1];
    const first = norm[0];
    const ret1m = first.close > 0 ? ((last.close / first.close) - 1) * 100 : null;

    // 蜡烛 + MA5 折线
    const candles = norm.map((b, i) => {
      const cx = padL + (i + 0.5) * step;
      const up = b.close >= b.open;
      const cls = up ? 'is-up' : 'is-down';
      const yH = yOf(b.high);
      const yL = yOf(b.low);
      const yO = yOf(b.open);
      const yC = yOf(b.close);
      const rectY = Math.min(yO, yC);
      const rectH = Math.max(1.8, Math.abs(yC - yO));
      return `<line class="shbs-k-wick ${cls}" x1="${cx.toFixed(1)}" y1="${yH.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yL.toFixed(1)}"/>`
        + `<rect class="shbs-k-body ${cls}" x="${(cx - bodyW / 2).toFixed(1)}" y="${rectY.toFixed(1)}" width="${bodyW.toFixed(1)}" height="${rectH.toFixed(1)}" rx="1"/>`;
    }).join('');

    const maPts = [];
    for (let i = 0; i < norm.length; i++) {
      const w = Math.min(5, i + 1);
      let s = 0;
      for (let k = i - w + 1; k <= i; k++) s += norm[k].close;
      const cx = padL + (i + 0.5) * step;
      maPts.push(`${cx.toFixed(1)},${yOf(s / w).toFixed(1)}`);
    }
    const lastY = yOf(last.close);
    const retCls = ret1m != null && ret1m < 0 ? 'is-down' : 'is-up';
    const retTxt = ret1m != null ? `近1月 ${ret1m >= 0 ? '+' : ''}${ret1m.toFixed(1)}%` : '近1月日K';

    return `<div class="shbs-kline-wrap">
      <div class="shbs-kline-head">
        <span class="shbs-kline-lbl">近 1 月日 K</span>
        <span class="shbs-kline-ret ${retCls}">${esc(retTxt)}</span>
      </div>
      <svg class="shbs-kline-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="近一个月日K线图">
        <line class="shbs-k-grid" x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}"/>
        <line class="shbs-k-grid" x1="${padL}" y1="${(padT + plotH / 2).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH / 2).toFixed(1)}"/>
        <line class="shbs-k-grid" x1="${padL}" y1="${(padT + plotH).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH).toFixed(1)}"/>
        <line class="shbs-k-last" x1="${padL}" y1="${lastY.toFixed(1)}" x2="${W - padR}" y2="${lastY.toFixed(1)}"/>
        ${candles}
        <polyline class="shbs-k-ma5" fill="none" points="${maPts.join(' ')}"/>
        <text class="shbs-k-axis" x="${W - padR + 4}" y="${padT + 4}">${maxP.toFixed(dec)}</text>
        <text class="shbs-k-axis is-spot" x="${W - padR + 4}" y="${Math.min(padT + plotH - 2, Math.max(padT + 10, lastY + 3)).toFixed(1)}">${last.close.toFixed(dec)}</text>
        <text class="shbs-k-axis" x="${W - padR + 4}" y="${padT + plotH}">${minP.toFixed(dec)}</text>
        <text class="shbs-k-date" x="${padL}" y="${H - 3}">${esc(first.date)}</text>
        <text class="shbs-k-date" x="${W - padR}" y="${H - 3}" text-anchor="end">${esc(last.date)}</text>
      </svg>
    </div>`;
  }

  function buildEtfModel(etfJson, qqqAnalog) {
    const v2 = etfJson && etfJson.forecastV2;
    const etfs = (etfJson && Array.isArray(etfJson.etfs)) ? etfJson.etfs : [];
    const items = (v2 && Array.isArray(v2.items)) ? v2.items : [];
    const liveItems = (v2 && v2.live && Array.isArray(v2.live.items)) ? v2.live.items : [];
    const codes = ['513100', '513300', '159509'];
    const fallbackNames = { '513100': '国泰纳指', '513300': '华夏纳指', '159509': '纳指科技' };

    const cards = codes.map((code) => {
      const rawEtf = etfs.find((x) => x && x.code === code) || {};
      const it = items.find((x) => x && x.code === code) || {};
      const li = liveItems.find((x) => x && x.code === code) || {};
      const pct = Number.isFinite(li.adjLivePct)
        ? li.adjLivePct
        : (Number.isFinite(it.adjClosePct) ? it.adjClosePct : null);
      const prem = Number.isFinite(it.premiumPct) ? it.premiumPct : null;
      const ceil = !!(it.premiumAlert && it.premiumAlert.level === 'ceiling');
      // 震荡归 B：仅明确偏空（<= -0.30% 或 触天花板且下跌）出 S
      const isSell = pct != null && ((ceil && pct < 0) || pct <= -0.30);
      const sig = isSell ? 'S' : 'B';
      const tag = isSell
        ? (ceil ? '触天花板·偏空' : '实时偏空')
        : (pct != null && pct > 0.15 ? '实时偏多' : '震荡归 B');
      const price = Number.isFinite(Number(rawEtf.price)) ? Number(rawEtf.price) : null;
      const chgPct = Number.isFinite(Number(rawEtf.chgPct)) ? Number(rawEtf.chgPct) : null;
      const priceTxt = price != null ? `¥${price.toFixed(3)}${chgPct != null ? ` (${fmtPct(chgPct)})` : ''}` : '';
      const sub = `V2 实时 ${fmtPct(pct)} · 溢价 ${prem != null ? `${prem.toFixed(2)}%` : '--'}`;
      return {
        title: `${code} ${it.shortName || fallbackNames[code]}`,
        sig,
        tag,
        priceTxt,
        sub,
        bars: Array.isArray(rawEtf.hist) ? rawEtf.hist : [],
        dec: 3,
      };
    });

    const bCount = cards.filter((c) => c.sig === 'B').length;
    const sCount = cards.length - bCount;
    const overallSig = bCount >= sCount ? 'B' : 'S';
    const liveVals = liveItems.map((x) => x && x.adjLivePct).filter(Number.isFinite);
    const avgLive = liveVals.length ? liveVals.reduce((a, b) => a + b, 0) / liveVals.length : null;
    const overallTag = overallSig === 'B'
      ? (avgLive != null && avgLive > 0.15 ? '上涨' : '震荡')
      : '下跌';
    const livePhase = String((v2 && v2.live && v2.live.phase) || '').toLowerCase();
    const isClosedZero = avgLive != null && Math.abs(avgLive) < 0.005 && (livePhase === 'post' || livePhase === 'closed' || livePhase === 'after');
    const overallSub = isClosedZero
      ? '已收市，等待明天10点揭榜'
      : `V2 实时均值 ${fmtPct(avgLive)}`;
    const heroBars = (qqqAnalog && qqqAnalog.bars && Array.isArray(qqqAnalog.bars.active) && qqqAnalog.bars.active.length)
      ? qqqAnalog.bars.active
      : (etfJson && Array.isArray(etfJson.qqqHist) ? etfJson.qqqHist : []);

    return {
      kicker: '模块 0 · 纳指 ETF 极简信号大屏',
      overall: { sig: overallSig, tag: overallTag, sub: overallSub, bars: heroBars, dec: 2 },
      cards,
    };
  }

  function buildM5Model(chandong, radar, state, analog) {
    // 1. 缠动买卖点
    const cd = chandong && (chandong.payload || chandong);
    const cdSigRaw = String(cd?.latestSignal?.type || cd?.signal?.type || cd?.currentSignal || '').toUpperCase();
    const cdIsSell = /^S$|^预S$|SELL|BEAR/.test(cdSigRaw);
    const cdCard = {
      title: '缠动买卖点',
      sig: cdIsSell ? 'S' : 'B',
      tag: cdIsSell ? `信号 ${cdSigRaw || 'S'}` : (cdSigRaw ? `信号 ${cdSigRaw} · 归 B` : '震荡归 B'),
      sub: cd?.latestSignal?.date ? `最近信号 ${cd.latestSignal.date}` : 'QQQ 日线结构信号',
    };

    // 2. M5+ 与撤退雷达
    const score = Number(radar?.totalScore ?? radar?.score);
    const radarSell = Number.isFinite(score) && score >= 60;
    const tier = state?.decision?.tier || state?.tier || '--';
    const m5Card = {
      title: 'M5+ 与撤退雷达',
      sig: radarSell ? 'S' : 'B',
      tag: radarSell ? '红灯警戒·防守' : '未触红线·归 B',
      sub: `撤退分 ${Number.isFinite(score) ? `${Math.round(score)}/100` : '--'} · M5+ ${tier}`,
    };

    // 3. QQQ 相似 K 线
    const v = analog && analog.verdict;
    const p50 = Number(v?.p50Pct ?? analog?.forecast?.stats?.p50Pct);
    const analogSell = v?.call === 'green' && Number.isFinite(p50) && p50 < -0.30;
    const analogCard = {
      title: 'QQQ 相似 K 线',
      sig: analogSell ? 'S' : 'B',
      tag: analogSell ? '历史偏绿·偏空' : (v?.call === 'red' ? '历史偏红·看涨' : '震荡归 B'),
      sub: `未来5日中枢 ${fmtPct(p50)} · 红涨 ${v?.redProbPct != null ? `${v.redProbPct}%` : '--'}`,
    };

    const cards = [cdCard, m5Card, analogCard];
    const bCount = cards.filter((c) => c.sig === 'B').length;
    const sCount = cards.length - bCount;
    const overallSig = bCount >= sCount ? 'B' : 'S';
    const qqqSpot = Number(analog?.spot ?? state?.qqq?.price ?? state?.qqqClose);
    const overallTag = overallSig === 'B'
      ? (bCount === 3 ? 'QQQ 策略综合 · 共振看涨' : 'QQQ 策略综合 · 震荡归 B')
      : 'QQQ 策略综合 · 偏空防守';
    const overallSub = `三维度 B:${bCount} / S:${sCount}${Number.isFinite(qqqSpot) ? ` · QQQ $${qqqSpot.toFixed(2)}` : ''}`;

    const heroBars = (analog && analog.bars && Array.isArray(analog.bars.active)) ? analog.bars.active : [];
    return {
      kicker: '模块 0 · QQQ 策略极简信号大屏',
      overall: { sig: overallSig, tag: overallTag, sub: overallSub, bars: heroBars, dec: 2 },
      cards,
    };
  }

  function highlightBsNums(text) {
    return esc(String(text || '')).replace(/([¥$]?[+-]?\d+(?:\.\d+)?(?:%|\/100)?)/g, '<span class="shbs-num">$1</span>');
  }

  function renderHtml(model, collapsed) {
    const ov = model.overall;
    const ovTone = ov.sig === 'B' ? 'is-buy' : 'is-sell';
    const ovCn = ov.sig === 'B' ? '买' : '卖';
    const heroKlineHtml = buildMiniKlineSvg(ov.bars, { w: 620, h: 195, dec: ov.dec });
    const cardsHtml = model.cards.map((c) => {
      const tone = c.sig === 'B' ? 'is-buy' : 'is-sell';
      const cn = c.sig === 'B' ? '买' : '卖';
      return `<div class="shbs-card ${tone}">
        <div class="shbs-card-top">
          <span class="shbs-card-title">${esc(c.title)}</span>
          <span class="shbs-card-tag">${esc(c.tag)}</span>
        </div>
        <div class="shbs-card-letter">${esc(c.sig)}<span class="shbs-letter-cn">${cn}</span></div>
        ${c.priceTxt ? `<div class="shbs-card-price">${esc(c.priceTxt)}</div>` : ''}
        <div class="shbs-card-sub">${highlightBsNums(c.sub)}</div>
      </div>`;
    }).join('');

    return `<div class="shbs-shell ${ovTone}${collapsed ? ' is-collapsed' : ' is-entering'}">
      <div class="shbs-bar">
        <span class="shbs-kicker">${esc(model.kicker)}</span>
        <div class="shbs-bar-actions">
          ${collapsed ? `<span class="shbs-mini-pill ${ovTone}">${esc(ov.sig)}${ovCn} · ${esc(ov.tag)}</span>` : '<button type="button" class="shbs-toggle" data-shbs-top>↑ 顶栏导航</button>'}
          <button type="button" class="shbs-toggle" data-shbs-toggle>${collapsed ? '展开模块 0' : '收起模块 0'}</button>
        </div>
      </div>
      <div class="shbs-body">
        <div class="shbs-hero ${ovTone}${heroKlineHtml ? ' has-kline' : ''}">
          <div class="shbs-hero-main">
            <div class="shbs-hero-letter">${esc(ov.sig)}<span class="shbs-letter-cn">${ovCn}</span></div>
            <div class="shbs-hero-tag">${esc(ov.tag)}</div>
            <div class="shbs-hero-sub">${highlightBsNums(ov.sub)}</div>
          </div>
          ${heroKlineHtml ? `<div class="shbs-hero-kline">${heroKlineHtml}</div>` : ''}
        </div>
        <div class="shbs-grid">${cardsHtml}</div>
        <button type="button" class="shbs-scroll-btn" data-shbs-scroll>↓ 下滑查看下方全部详细模块</button>
      </div>
    </div>`;
  }

  async function loadAndRender(host, mode) {
    const collapsed = isCollapsed(mode);
    let model;
    if (mode === 'etf') {
      const [etfJson, qqqAnalog] = await Promise.all([
        getJson('/api/etf'),
        getJson('/api/kline-analog?symbol=QQQ&window=30&horizon=5'),
      ]);
      model = buildEtfModel(etfJson, qqqAnalog);
    } else {
      const [chandong, radar, state, analog] = await Promise.all([
        getJson('/api/chandong?symbol=QQQ'),
        getJson('/api/retreat-radar'),
        getJson('/api/state'),
        getJson('/api/kline-analog?symbol=QQQ&window=30&horizon=5'),
      ]);
      model = buildM5Model(chandong, radar, state, analog);
    }
    host.innerHTML = renderHtml(model, collapsed);
    bindEvents(host, mode, model);
    if (!collapsed && !location.hash && !host._shbsAutoFocused) {
      host._shbsAutoFocused = true;
      setTimeout(() => {
        if (window.scrollY < 40 && !isCollapsed(mode)) {
          host.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 220);
    }
  }

  function bindEvents(host, mode, model) {
    const topBtn = host.querySelector('[data-shbs-top]');
    if (topBtn && !topBtn._shbsBound) {
      topBtn._shbsBound = true;
      topBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
    const toggleBtn = host.querySelector('[data-shbs-toggle]');
    if (toggleBtn && !toggleBtn._shbsBound) {
      toggleBtn._shbsBound = true;
      toggleBtn.addEventListener('click', () => {
        const next = !isCollapsed(mode);
        setCollapsed(mode, next);
        host.innerHTML = renderHtml(model, next);
        bindEvents(host, mode, model);
      });
    }
    const scrollBtn = host.querySelector('[data-shbs-scroll]');
    if (scrollBtn && !scrollBtn._shbsBound) {
      scrollBtn._shbsBound = true;
      scrollBtn.addEventListener('click', () => {
        const nextEl = host.nextElementSibling;
        if (nextEl && typeof nextEl.scrollIntoView === 'function') {
          nextEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          window.scrollBy({ top: window.innerHeight * 0.85, behavior: 'smooth' });
        }
      });
    }
  }

  function mount() {
    const mode = detectMode();
    if (!mode) return null;
    if (document.getElementById('siteHeroBsModule')) return document.getElementById('siteHeroBsModule');
    const container = document.querySelector('main') || document.querySelector('.main-wrap, .wrap, .page, .shell, .desk');
    if (!container) return null;
    const sec = document.createElement('div');
    sec.id = 'siteHeroBsModule';
    sec.className = 'shbs-root';
    sec.setAttribute('role', 'region');
    sec.setAttribute('aria-label', '模块 0 极简 B/S 信号大屏');
    sec.innerHTML = `<div class="shbs-shell is-loading"><div class="shbs-bar"><span class="shbs-kicker">模块 0 · 信号加载中…</span></div></div>`;
    container.insertBefore(sec, container.firstChild);
    loadAndRender(sec, mode);
    return sec;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mount, { once: true });
    } else {
      mount();
    }
  }

  window.SiteHeroBS = { mount };
})();
