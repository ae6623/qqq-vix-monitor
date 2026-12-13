'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  let state = null;
  let tfDays = 365;
  let showQqq = true;
  let opsFilter = 'all';

  function fmtB(v) {
    return v == null || !Number.isFinite(v) ? '—' : `$${v.toFixed(2)}B`;
  }

  function fmtPct(v) {
    return v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(1)}%`;
  }

  function fmtX(v) {
    return v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(2)}×`;
  }

  function renderTicker(s) {
    const el = $('bbTicker');
    if (!el) return;
    const d30 = s.dgs30;
    const y30Text = d30 && d30.latest != null
      ? `${d30.latest.toFixed(2)}%${d30.d20bp != null ? ` (${d30.d20bp >= 0 ? '+' : ''}${d30.d20bp}bp)` : ''}`
      : '—';
    el.innerHTML = [
      `<span><b>累计买回</b> ${esc(fmtB(s.totalAcceptedB))}</span>`,
      `<span><b>近30日</b> ${esc(fmtB(s.last30dB))} (${s.last30dOps || 0}次)</span>`,
      `<span><b>长端占比</b> ${esc(fmtPct(s.longEndSharePct))}</span>`,
      `<span><b>30Y美债</b> ${esc(y30Text)}</span>`,
    ].join('');
  }

  function renderVerdict(v) {
    if (!window.UIKit || !UIKit.renderVerdictCard) return;
    const data = v ? {
      verdict: v.label,
      tone: v.tone,
      summary: v.summary,
      indicators: (v.dims || []).map((d) => ({
        title: d.name,
        status: d.conclusion,
        tone: d.tone,
        metric: d.value,
        rule: d.detail,
      })),
    } : null;
    UIKit.renderVerdictCard({
      badgeId: 'bbBadge',
      scoreId: 'bbScore',
      gridId: 'bbGrid',
      summaryId: 'bbSummary',
      prefix: 'ui-verdict',
      data,
      scoreText: v ? `综合得分 ${v.score >= 0 ? '+' : ''}${v.score} / 4` : '--',
    });
  }

  function renderKpis(s) {
    const cards = [
      {
        label: '近2年累计买回总额',
        val: fmtB(s.totalAcceptedB),
        sub: `共 ${s.totalOps} 次 · 流动性支持 ${fmtB(s.liqSupportB)} (${s.liqSupportOps}次) · 现金管理 ${fmtB(s.cashMgmtB)} (${s.cashMgmtOps}次)`,
      },
      {
        label: '近30日买回金额',
        val: fmtB(s.last30dB),
        sub: `${s.last30dOps} 次操作 · 前30日 ${fmtB(s.prev30dB)}`,
      },
      {
        label: '长端 (10Y–30Y) 买回占比',
        val: fmtPct(s.longEndSharePct),
        sub: `长端累计 ${fmtB(s.longEndB)} · 最新操作日 ${s.latestDate || '—'}`,
      },
      {
        label: '近10次均 Offer/Max',
        val: fmtX(s.avgOfferToMax),
        sub: `平均成交率 ${fmtPct(s.avgFillPct)} · 10Y ${s.dgs10?.latest != null ? s.dgs10.latest.toFixed(2) + '%' : '—'} / 30Y ${s.dgs30?.latest != null ? s.dgs30.latest.toFixed(2) + '%' : '—'}`,
      },
    ];
    $('kpiGrid').innerHTML = cards.map((c) => `
      <div class="bb-kpi-card">
        <div class="bb-kpi-label">${esc(c.label)}</div>
        <div class="bb-kpi-val">${esc(c.val)}</div>
        <div class="bb-kpi-sub">${esc(c.sub)}</div>
      </div>
    `).join('');
  }

  function renderChart() {
    const wrap = $('cumChartWrap');
    if (!state || !Array.isArray(state.cumHist) || !state.cumHist.length) {
      wrap.innerHTML = '<p style="color:#94a3b8;padding:24px 0;">暂无累计买回历史数据</p>';
      return;
    }
    let series = state.cumHist;
    if (tfDays > 0) {
      const cutoff = new Date(Date.now() - tfDays * 86400000).toISOString().slice(0, 10);
      const filtered = series.filter((p) => p.d >= cutoff);
      if (filtered.length >= 2) series = filtered;
    }
    const qqqOverlay = showQqq && Array.isArray(state.qqqHist) && state.qqqHist.length
      ? state.qqqHist
      : null;

    if (window.UIKit && UIKit.renderDetailChart) {
      UIKit.renderDetailChart(wrap, {
        hist: series,
        unit: '$B',
        label: '累计买回',
        color: '#38bdf8',
        overlay: qqqOverlay,
        overlayLabel: 'QQQ',
        overlayColor: '#f5b942',
        height: 250,
      });
    }
  }

  function renderBuckets(buckets) {
    const body = $('bucketsBody');
    if (!Array.isArray(buckets) || !buckets.length) {
      body.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#94a3b8;">暂无期限桶数据</td></tr>';
      return;
    }
    body.innerHTML = buckets.map((b) => {
      const tag = b.isLongEnd ? ' <span class="bb-tag bb-tag-long">长端</span>' : '';
      const otmCls = b.avgOfferToMax != null ? (b.avgOfferToMax >= 4 ? 'bb-down' : b.avgOfferToMax <= 2.5 ? 'bb-up' : '') : '';
      return `
        <tr>
          <td><strong>${esc(b.bucket)}</strong>${tag}</td>
          <td>${esc(b.securityType)}</td>
          <td>${b.ops}</td>
          <td><strong>${fmtB(b.totalB)}</strong></td>
          <td>${fmtPct(b.sharePct)}</td>
          <td>${fmtPct(b.avgFillPct)}</td>
          <td class="${otmCls}">${fmtX(b.avgOfferToMax)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderOps() {
    const body = $('opsBody');
    if (!state || !Array.isArray(state.operations)) return;
    const rows = state.operations.filter((o) => {
      if (opsFilter === 'liq') return /Liquidity/i.test(o.type);
      if (opsFilter === 'cash') return /Cash/i.test(o.type);
      if (opsFilter === 'long') return o.isLongEnd;
      return true;
    });
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#94a3b8;">当前筛选条件下无记录</td></tr>';
      return;
    }
    body.innerHTML = rows.map((o) => {
      const isLiq = /Liquidity/i.test(o.type);
      const typeTag = isLiq
        ? '<span class="bb-tag bb-tag-liq">流动性支持</span>'
        : '<span class="bb-tag bb-tag-cash">现金管理</span>';
      const longTag = o.isLongEnd ? ' <span class="bb-tag bb-tag-long">长端</span>' : '';
      const otmCls = o.offerToMax != null ? (o.offerToMax >= 4 ? 'bb-down' : o.offerToMax <= 2.5 ? 'bb-up' : '') : '';
      return `
        <tr>
          <td>${esc(o.date)}</td>
          <td>${typeTag}</td>
          <td>${esc(o.bucket)}${longTag}</td>
          <td>${fmtB(o.maxB)}</td>
          <td>${fmtB(o.offeredB)}</td>
          <td><strong>${fmtB(o.acceptedB)}</strong></td>
          <td>${fmtPct(o.fillPct)}</td>
          <td class="${otmCls}">${fmtX(o.offerToMax)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderAll(data) {
    state = data;
    const livePill = $('livePill');
    const liveText = $('liveText');
    if (data.stale) {
      livePill.className = 'live-pill stale';
      liveText.textContent = '缓存回退';
    } else {
      livePill.className = 'live-pill ok';
      liveText.textContent = data.cached ? '缓存命中' : '实时';
    }
    if (data.updatedAt) {
      const d = new Date(data.updatedAt);
      $('asof').textContent = `更新 ${d.toLocaleTimeString('zh-CN', { hour12: false })}`;
    }
    const errBanner = $('errBanner');
    if (Array.isArray(data.errors) && data.errors.length) {
      errBanner.hidden = false;
      errBanner.textContent = '部分数据源异常：' + data.errors.join(' | ');
    } else {
      errBanner.hidden = true;
    }

    renderTicker(data.summary || {});
    renderVerdict(data.verdict);
    renderKpis(data.summary || {});
    renderChart();
    renderBuckets(data.buckets || []);
    renderOps();
  }

  async function load(force = false) {
    const btn = $('refreshBtn');
    btn.disabled = true;
    try {
      const res = await fetch('/api/buybacks' + (force ? '?refresh=1' : ''));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      renderAll(data);
    } catch (e) {
      const errBanner = $('errBanner');
      errBanner.hidden = false;
      errBanner.textContent = '加载失败：' + (e.message || e);
      $('liveText').textContent = '异常';
    } finally {
      btn.disabled = false;
    }
  }

  // 事件绑定
  $('refreshBtn').addEventListener('click', () => load(true));

  const qqqToggle = $('qqqToggle');
  qqqToggle.addEventListener('click', () => {
    showQqq = !showQqq;
    qqqToggle.setAttribute('aria-pressed', String(showQqq));
    renderChart();
  });

  $('tfGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-days]');
    if (!btn) return;
    tfDays = Number(btn.dataset.days) || 0;
    $('tfGroup').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
    renderChart();
  });

  $('opsFilterGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    opsFilter = btn.dataset.filter || 'all';
    $('opsFilterGroup').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
    renderOps();
  });

  load(false);
})();
