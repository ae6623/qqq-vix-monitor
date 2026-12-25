'use strict';

(function () {
  const { $ } = window.UIKit;
  const EtfRender = window.EtfRender;
  const EtfForecast = window.EtfForecast;
  const EtfKill5d = window.EtfKill5d;
  const EtfCharts = window.EtfCharts;

  // nav.js 会把页面口径说明追加到 main 末尾；质量提示固定全页最下方，算法说明固定其正上方
  const qualityBanner = $('etfQualityBanner');
  const algoDoc = $('etfAlgoDoc');
  if (qualityBanner && qualityBanner.parentElement) {
    const parent = qualityBanner.parentElement;
    parent.appendChild(qualityBanner);
    if (algoDoc && algoDoc.parentElement === parent) parent.insertBefore(algoDoc, qualityBanner);
  }

  let state = null;
  let compareMonths = 6;
  let premCodes = new Set(['513100', '513300', '159509']);
  let premMonths = 6;
  let flowCodes = new Set(['513100', '513300', '159509']);
  let flowMonths = 6;
  let activeCardCode = null;
  let klineMonths = 6;
  let activeSrCode = '513100';
  let showQqq = true;

  const renderTicker = EtfRender.renderTicker;
  const renderVerdict = EtfRender.renderVerdict;
  const renderForecast = EtfForecast.renderForecast;
  const renderAnalytics = EtfRender.renderAnalytics;
  const renderResearch = EtfRender.renderResearch;
  const renderKill5d = EtfKill5d.render;

  function renderCards(etfs) {
    EtfRender.renderCards(etfs, activeCardCode);
  }
  function renderTable(etfs) {
    EtfRender.renderTable(etfs, activeSrCode);
  }
  function renderKlinePanel() {
    EtfCharts.renderKlinePanel({ state, activeCardCode, klineMonths, showQqq });
  }
  function renderCompare() {
    EtfCharts.renderCompare(state, showQqq, compareMonths);
  }
  function renderPremChart(customRange = null) {
    EtfCharts.renderPremChart({ state, premCodes, premMonths, customRange, showQqq, qqqHist: state ? state.qqqHist : null });
  }
  function renderFlowCompareChart(customRange = null) {
    EtfCharts.renderFlowCompareChart({ state, flowCodes, flowMonths, customRange, showQqq, qqqHist: state ? state.qqqHist : null });
  }
  function renderSrPanel() {
    EtfCharts.renderSrPanel(state, activeSrCode);
  }

  function renderAll(data) {
    state = data;
    const livePill = $('livePill');
    const liveText = $('liveText');
    if (livePill && liveText) {
      livePill.className = data.stale ? 'live-pill stale' : 'live-pill ok';
      liveText.textContent = data.stale ? '缓存回退' : 'LIVE · 15 分钟更新';
    }
    if (data.updatedAt && $('asof')) {
      $('asof').textContent = window.SiteHeader.formatAsof(new Date(data.updatedAt));
    }
    const errBanner = $('errBanner');
    if (errBanner) {
      if (Array.isArray(data.errors) && data.errors.length) {
        errBanner.hidden = false;
        errBanner.textContent = '部分数据源异常：' + data.errors.join(' | ');
      } else {
        errBanner.hidden = true;
      }
    }
    const qBanner = $('etfQualityBanner');
    if (qBanner) {
      const warns = (data.etfs || []).filter((e) => (e.quality?.warnings || []).length)
        .map((e) => `${e.code} ${e.shortName}：${e.quality.warnings.join('；')}`);
      if (warns.length) {
        qBanner.hidden = false;
        qBanner.textContent = '数据质量提示：' + warns.join(' | ');
      } else {
        qBanner.hidden = true;
      }
    }
    renderTicker(data.etfs || [], data.forecast?.live);
    renderVerdict(data.verdict);
    renderForecast(data.forecast, data.review, data.etfs || [], data.forecastV2, data.updatedAt);
    renderKill5d(data.analytics);
    renderAnalytics(data.analytics);
    renderResearch(data.research);
    renderCards(data.etfs || []);
    renderKlinePanel();
    renderCompare();
    renderPremChart();
    renderFlowCompareChart();
    renderTable(data.etfs || []);
    renderSrPanel();
    if (typeof window.refreshEtfPeers === 'function') window.refreshEtfPeers(false, data);
    if (window.App && window.App.bus) {
      window.App.bus.emit('data:updated', { endpoint: '/api/etf', source: 'etf-page', stale: !!data.stale });
    }
  }

  async function load(force = false) {
    const btn = $('refreshBtn');
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/etf' + (force ? '?refresh=1' : ''));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      if (!force && window.EtfPackCache && typeof window.EtfPackCache.setApi === 'function') {
        try { window.EtfPackCache.setApi(data); } catch (e) {}
      }
      renderAll(data);
      if (force && window.SiteQqqTop3Strategy && typeof window.SiteQqqTop3Strategy.refresh === 'function') {
        try { await window.SiteQqqTop3Strategy.refresh(true); } catch (e) {}
      }
      if (force && window.EtfMidterm && typeof window.EtfMidterm.refresh === 'function') {
        try { await window.EtfMidterm.refresh(true); } catch (e) {}
      }
      return data;
    } catch (e) {
      const errBanner = $('errBanner');
      if (errBanner) { errBanner.hidden = false; errBanner.textContent = '加载失败：' + (e.message || e); }
      return null;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  if ($('refreshBtn')) $('refreshBtn').addEventListener('click', () => load(true));
  if ($('qqqToggle')) {
    $('qqqToggle').addEventListener('click', () => {
      showQqq = !showQqq;
      $('qqqToggle').setAttribute('aria-pressed', String(showQqq));
      renderKlinePanel();
      renderCompare();
      renderPremChart();
      renderFlowCompareChart();
    });
  }
  $('etfCardsGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.etf-card[data-code]');
    if (!card) return;
    const code = card.dataset.code;
    activeCardCode = activeCardCode === code ? null : code;
    if (state) renderCards(state.etfs || []);
    renderKlinePanel();
  });
  $('etfKlineClose').addEventListener('click', () => {
    activeCardCode = null;
    if (state) renderCards(state.etfs || []);
    renderKlinePanel();
  });
  $('etfKlineRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    klineMonths = Number(b.dataset.m) || 0;
    $('etfKlineRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderKlinePanel();
  });
  $('etfCompareRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    compareMonths = Number(b.dataset.m) || 0;
    $('etfCompareRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderCompare();
  });
  const toggleMulti = (set, container, cb) => {
    container.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-code]');
      if (!b) return;
      const code = b.dataset.code;
      if (set.has(code)) {
        if (set.size <= 1) return; // 至少保留 1 个
        set.delete(code);
      } else {
        set.add(code);
      }
      container.querySelectorAll('button[data-code]').forEach((x) => {
        x.classList.toggle('active', set.has(x.dataset.code));
      });
      cb();
    });
  };
  toggleMulti(premCodes, $('etfPremCode'), () => renderPremChart());
  toggleMulti(flowCodes, $('etfFlowCode'), () => renderFlowCompareChart());
  $('etfFlowRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    flowMonths = Number(b.dataset.m) || 0;
    $('etfFlowRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderFlowCompareChart();
  });
  $('etfPremRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    premMonths = Number(b.dataset.m) || 0;
    $('etfPremRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderPremChart();
  });
  $('etfTableBody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-code]');
    if (!tr) return;
    const code = tr.dataset.code;
    activeSrCode = activeSrCode === code ? null : code;
    if (state) renderTable(state.etfs || []);
    renderSrPanel();
  });
  $('etfSrClose').addEventListener('click', () => {
    activeSrCode = null;
    if (state) renderTable(state.etfs || []);
    renderSrPanel();
  });

  document.addEventListener('toggle', (ev) => {
    const t = ev.target;
    if (!t || t.tagName !== 'DETAILS' || !t.id || !t.open) return;
    if (t.id === 'etfKillCard') {
      EtfKill5d.schedulePaint();
    } else if (t.id === 'etfAnalyticsCard') {
      if (state && state.analytics) renderAnalytics(state.analytics);
    } else if (t.id === 'etfResearchCard') {
      if (state && state.research) renderResearch(state.research);
    } else if (t.id === 'etfCompareSection') {
      renderCompare();
    } else if (t.id === 'etfPremCard') {
      renderPremChart();
    } else if (t.id === 'etfFlowCard') {
      renderFlowCompareChart();
    } else if (t.id === 'etfVolumeCard') {
      if (state) renderTable(state.etfs || []);
      renderSrPanel();
    } else if (t.id === 'etfPeersCard') {
      if (typeof window.repaintEtfPeers === 'function') window.repaintEtfPeers();
    } else if (t.id === 'qqqTop3StrategyCard') {
      if (window.SiteQqqTop3Strategy && typeof window.SiteQqqTop3Strategy.repaint === 'function') window.SiteQqqTop3Strategy.repaint();
    } else if (t.id === 'etfMidtermCard') {
      if (window.EtfMidterm && typeof window.EtfMidterm.repaint === 'function') window.EtfMidterm.repaint();
    }
  }, true);


  // 整点对齐自动刷新：每小时 :00/:15/:30/:45 后 15 秒拉取，避开服务端采集窗口
  const REFRESH_STEP_MS = 15 * 60 * 1000;
  const REFRESH_OFFSET_MS = 15 * 1000;
  let refreshTimer = null;
  async function refreshFromSchedule(attempt = 0) {
    const data = await load(false);
    const stale = !data || data.stale || !data.updatedAt;
    if (stale && attempt < 3) {
      await new Promise((r) => setTimeout(r, 10 * 1000));
      return refreshFromSchedule(attempt + 1);
    }
    return data;
  }
  function scheduleNextRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    const now = Date.now();
    const next = (Math.floor(now / REFRESH_STEP_MS) + 1) * REFRESH_STEP_MS + REFRESH_OFFSET_MS;
    refreshTimer = setTimeout(async () => {
      await refreshFromSchedule();
      scheduleNextRefresh();
    }, Math.max(0, next - now));
  }
  if (window.App && window.App.registry) {
    window.App.registry.register('etf-page', {
      repaint(reason) {
        if (!state) return;
        if (reason === 'viewport:resized') {
          renderKlinePanel();
          renderCompare();
          renderPremChart();
          renderFlowCompareChart();
          renderSrPanel();
        }
      },
    });
  }

  refreshFromSchedule().finally(scheduleNextRefresh);
})();
