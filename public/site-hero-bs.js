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

  function buildEtfModel(etfJson) {
    const v2 = etfJson && etfJson.forecastV2;
    const items = (v2 && Array.isArray(v2.items)) ? v2.items : [];
    const liveItems = (v2 && v2.live && Array.isArray(v2.live.items)) ? v2.live.items : [];
    const codes = ['513100', '513300', '159509'];
    const fallbackNames = { '513100': '国泰纳指', '513300': '华夏纳指', '159509': '纳指科技' };

    const cards = codes.map((code) => {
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
      const sub = `V2 实时 ${fmtPct(pct)} · 溢价 ${prem != null ? `${prem.toFixed(2)}%` : '--'}`;
      return {
        title: `${code} ${it.shortName || fallbackNames[code]}`,
        sig,
        tag,
        sub,
      };
    });

    const bCount = cards.filter((c) => c.sig === 'B').length;
    const sCount = cards.length - bCount;
    const overallSig = bCount >= sCount ? 'B' : 'S';
    const liveVals = liveItems.map((x) => x && x.adjLivePct).filter(Number.isFinite);
    const avgLive = liveVals.length ? liveVals.reduce((a, b) => a + b, 0) / liveVals.length : null;
    const overallTag = overallSig === 'B'
      ? (avgLive != null && avgLive > 0.15 ? '纳指 ETF 综合 · 偏多看涨' : '纳指 ETF 综合 · 震荡归 B')
      : '纳指 ETF 综合 · 偏空防守';
    const overallSub = `三标的 B:${bCount} / S:${sCount} · V2 实时均值 ${fmtPct(avgLive)}`;

    return {
      kicker: '模块 0 · 纳指 ETF 极简信号大屏',
      overall: { sig: overallSig, tag: overallTag, sub: overallSub },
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

    return {
      kicker: '模块 0 · QQQ 策略极简信号大屏',
      overall: { sig: overallSig, tag: overallTag, sub: overallSub },
      cards,
    };
  }

  function renderHtml(model, collapsed) {
    const ov = model.overall;
    const ovTone = ov.sig === 'B' ? 'is-buy' : 'is-sell';
    const ovCn = ov.sig === 'B' ? '买' : '卖';
    const cardsHtml = model.cards.map((c) => {
      const tone = c.sig === 'B' ? 'is-buy' : 'is-sell';
      const cn = c.sig === 'B' ? '买' : '卖';
      return `<div class="shbs-card ${tone}">
        <div class="shbs-card-top">
          <span class="shbs-card-title">${esc(c.title)}</span>
          <span class="shbs-card-tag">${esc(c.tag)}</span>
        </div>
        <div class="shbs-card-letter">${esc(c.sig)}<span class="shbs-letter-cn">${cn}</span></div>
        <div class="shbs-card-sub">${esc(c.sub)}</div>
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
        <div class="shbs-hero ${ovTone}">
          <div class="shbs-hero-letter">${esc(ov.sig)}<span class="shbs-letter-cn">${ovCn}</span></div>
          <div class="shbs-hero-tag">${esc(ov.tag)}</div>
          <div class="shbs-hero-sub">${esc(ov.sub)}</div>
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
      const etfJson = await getJson('/api/etf');
      model = buildEtfModel(etfJson);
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
