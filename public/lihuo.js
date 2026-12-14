'use strict';

(function () {
  const { $, esc, pctStr, toneCls, renderVerdictCard, renderCompareChart, renderDetailChart } = window.UIKit;

  let state = null;
  let activeSymbol = null;
  let klineMonths = 6;
  let compareMonths = 6;
  let wxMonths = 6;
  let showQqq = true;

  function renderTicker(s) {
    const el = $('lihuoTicker');
    if (!el || !s) return;
    const a = s.almanac || {};
    const parts = [
      `<span><b>九紫离火指数</b> <em class="${s.fireIndex >= 65 ? 'up' : s.fireIndex < 45 ? 'down' : 'warn'}">${s.fireIndex ?? '--'}/100</em></span>`,
      `<span><b>今日干支</b> ${esc(a.dayGz || '--')}日 (${esc(a.jianchu || '--')})</span>`,
      `<span><b>水命断语</b> <em class="${a.luckTone || 'warn'}">${esc(a.waterRelation || '--')}</em></span>`,
    ];
    for (const it of (s.assets || []).slice(0, 3)) {
      parts.push(`<span><b>${esc(it.symbol)}</b> $${it.price != null ? it.price.toFixed(2) : '--'} <em class="${toneCls(it.chg1dPct)}">${pctStr(it.chg1dPct, 2)}</em></span>`);
    }
    el.innerHTML = parts.join('');
  }

  function renderWuxingChart() {
    const pillsEl = $('lhWxPills');
    const wrap = $('lhWxChartWrap');
    if (!state || !wrap) return;
    const list = state.wuxingSeries || [];
    if (pillsEl) {
      pillsEl.innerHTML = list.map((w) =>
        `<span class="lh-wx-pill" style="border-color:${w.color}55;background:${w.color}14"><i style="background:${w.color}"></i><b>${esc(w.label)}</b> <em>${w.score}/100</em></span>`
      ).join('');
    }
    const valid = list.filter((w) => Array.isArray(w.hist) && w.hist.length >= 2).map((w) => ({
      key: w.key,
      label: w.label,
      shortLabel: w.shortLabel,
      color: w.color,
      width: w.key === '火' || w.key === '水' ? 2.1 : 1.6,
      prefix: '$',
      hist: w.hist,
    }));
    renderCompareChart(wrap, valid, {
      rangeMonths: wxMonths,
      H: 240,
      showLegend: true,
      ariaLabel: '九紫离火对水木金火土五行强弱趋势图',
    });
  }

  function renderVerdict(v) {
    const data = v ? {
      verdict: v.label,
      tone: v.tone,
      conclusion: v.summary,
      indicators: (v.dims || []).map((d) => ({
        title: d.name,
        status: d.conclusion,
        tone: d.tone,
        metric: d.value,
        rule: d.detail,
      })),
    } : null;
    renderVerdictCard({
      badgeId: 'lhBadge',
      scoreId: 'lhScore',
      gridId: 'lhGrid',
      summaryId: 'lhSummary',
      prefix: 'ui-verdict',
      data,
      scoreText: v ? `离火指数 ${v.fireIndex} / 100 · ${v.hexagram}` : '--',
    });
  }

  function renderAlmanac(a, next5) {
    const badge = $('lhAlmBadge');
    const grid = $('lhAlmGrid');
    const strip = $('lh5DayStrip');
    if (!a || !grid) return;
    if (badge) {
      badge.className = `lh-alm-badge ${a.luckTone || 'warn'}`;
      badge.textContent = `${a.jianchu} · ${a.luckLevel}`;
    }
    grid.innerHTML = `
      <div class="lh-alm-box">
        <div class="lh-alm-k">今日公历 / 阴历干支</div>
        <div class="lh-alm-v">${esc(a.lunarText)}</div>
        <div class="lh-alm-sub">${esc(a.solarStr)} · <b>${esc(a.yearGz)}年(${esc(a.yearWx)})</b> · <b>${esc(a.dayGz)}日(${esc(a.dayWx + a.branchWx)})</b> · ${a.isHuangdao ? '黄道吉日' : '黑道平守'}</div>
      </div>
      <div class="lh-alm-box">
        <div class="lh-alm-k">水命（坎水 ☵）今日宜忌</div>
        <div class="lh-yiji">
          ${(a.yi || []).map((x) => `<span class="lh-pill yi">宜：${esc(x)}</span>`).join('')}
          ${(a.ji || []).map((x) => `<span class="lh-pill ji">忌：${esc(x)}</span>`).join('')}
        </div>
        <div class="lh-alm-sub">${esc(a.advice)}</div>
      </div>
      <div class="lh-alm-box">
        <div class="lh-alm-k">水命黄道吉时（金水旺时 · 美股联动）</div>
        <div class="lh-hours">
          ${(a.auspiciousHours || []).map((h) => `<div><b>${esc(h.name)}</b>（${esc(h.wx)}）：${esc(h.note)}</div>`).join('')}
        </div>
      </div>
    `;
    if (strip && Array.isArray(next5)) {
      strip.innerHTML = next5.map((d, idx) => `
        <div class="lh-day-item${idx === 0 ? ' today' : ''}">
          <div class="lh-day-top"><span>${idx === 0 ? '今日' : d.solarStr.slice(5)} · ${esc(d.dayGz)}</span><span class="${d.luckTone}">${esc(d.jianchu)}</span></div>
          <div class="lh-day-rel">${esc(d.waterRelation)}</div>
        </div>
      `).join('');
    }
  }

  function renderAssets(assets) {
    const grid = $('lhAssetsGrid');
    if (!grid || !Array.isArray(assets)) return;
    grid.innerHTML = assets.map((a) => {
      const isAct = activeSymbol === a.symbol;
      return `
        <div class="lh-asset-card${isAct ? ' active' : ''}" data-sym="${esc(a.symbol)}" title="点击展开/收起 K 线图">
          <div class="lh-asset-head">
            <div>
              <div class="lh-asset-name">${esc(a.name)} <span style="font-size:12px;color:#94a3b8">${esc(a.symbol)}</span></div>
              <div class="lh-asset-pillar">${esc(a.pillar)} · 五行属${esc(a.element)}</div>
            </div>
            <span class="lh-score-pill ${a.tone}">离火分 ${a.score}</span>
          </div>
          <div class="lh-bar-track"><div class="lh-bar-fill" style="width:${a.score}%;background:${a.color}"></div></div>
          <div class="lh-asset-price-row">
            <span class="lh-asset-price">$${a.price != null ? a.price.toFixed(2) : '--'}</span>
            <span class="lh-asset-chg ${toneCls(a.chg1dPct)}">${pctStr(a.chg1dPct, 2)}</span>
            <span class="lh-kline-hint">${isAct ? '收起 K 线 ▴' : '点开看 K 线 ▾'}</span>
          </div>
          <div class="lh-asset-foot">
            <span>20日 <b class="${toneCls(a.chg20dPct)}">${pctStr(a.chg20dPct, 1)}</b></span>
            <span>相对QQQ <b class="${toneCls(a.relQqq20dPct)}">${pctStr(a.relQqq20dPct, 1)}</b></span>
            <span>${esc(a.status)}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderKlinePanel() {
    const panel = $('lhKlinePanel');
    const wrap = $('lhKlineWrap');
    const title = $('lhKlineTitle');
    if (!panel || !wrap) return;
    panel.hidden = !activeSymbol;
    if (!activeSymbol || !state) return;
    const target = (state.assets || []).find((a) => a.symbol === activeSymbol);
    if (!target || !Array.isArray(target.hist) || target.hist.length < 2) {
      wrap.innerHTML = '<div class="liq-chart-empty">暂无 K 线历史数据</div>';
      return;
    }
    if (title) title.textContent = `${target.name}（${target.symbol} · ${target.pillar}）日线走势`;
    renderDetailChart(
      wrap,
      { label: `${target.symbol} ${target.name}`, hist: target.hist },
      {
        rangeMonths: klineMonths,
        overlayQQQ: showQqq,
        qqq: showQqq ? (state.qqqHist || null) : null,
        unit: '',
        digits: 2,
        showDailyChg: true,
        height: 250,
      }
    );
  }

  function renderCompare() {
    const wrap = $('lhCompareWrap');
    const titleEl = $('lhCompareTitle');
    if (titleEl) titleEl.textContent = showQqq ? '离火六大支柱 vs QQQ 归一化强弱对比' : '离火六大支柱归一化强弱对比';
    if (!state || !wrap) return;
    const series = [];
    if (showQqq && Array.isArray(state.qqqHist) && state.qqqHist.length >= 2) {
      series.push({ key: 'QQQ', label: 'QQQ（纳指100）', shortLabel: 'QQQ', color: '#ffffff', width: 2.0, dash: '4 2', prefix: '$', hist: state.qqqHist });
    }
    for (const a of state.assets || []) {
      if (Array.isArray(a.hist) && a.hist.length >= 2) {
        series.push({ key: a.symbol, label: `${a.symbol} ${a.name}`, shortLabel: a.symbol, color: a.color, width: 1.7, prefix: '$', hist: a.hist });
      }
    }
    renderCompareChart(wrap, series, {
      rangeMonths: compareMonths,
      H: 250,
      showLegend: true,
      ariaLabel: '九紫离火六大核心资产归一化强弱对比',
    });
  }

  function renderAll(data) {
    state = data;
    const livePill = $('livePill');
    const liveText = $('liveText');
    if (livePill && liveText) {
      livePill.className = data.stale ? 'live-pill stale' : 'live-pill ok';
      liveText.textContent = data.stale ? '缓存回退' : (data.cached ? '缓存命中' : '实时');
    }
    if (data.updatedAt && $('asof')) {
      $('asof').textContent = `更新 ${new Date(data.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}`;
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
    renderTicker(data);
    renderWuxingChart();
    renderVerdict(data.verdict);
    renderAlmanac(data.almanac, data.next5Days);
    renderAssets(data.assets || []);
    renderKlinePanel();
    renderCompare();
  }

  async function load(force = false) {
    const btn = $('refreshBtn');
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/lihuo' + (force ? '?refresh=1' : ''));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      renderAll(data);
    } catch (e) {
      const errBanner = $('errBanner');
      if (errBanner) { errBanner.hidden = false; errBanner.textContent = '加载失败：' + (e.message || e); }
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
    });
  }
  $('lhAssetsGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.lh-asset-card[data-sym]');
    if (!card) return;
    const sym = card.dataset.sym;
    activeSymbol = activeSymbol === sym ? null : sym;
    if (state) renderAssets(state.assets || []);
    renderKlinePanel();
  });
  $('lhKlineClose').addEventListener('click', () => {
    activeSymbol = null;
    if (state) renderAssets(state.assets || []);
    renderKlinePanel();
  });
  $('lhKlineRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    klineMonths = Number(b.dataset.m) || 0;
    $('lhKlineRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderKlinePanel();
  });
  $('lhCompareRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    compareMonths = Number(b.dataset.m) || 0;
    $('lhCompareRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderCompare();
  });
  $('lhWxRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    wxMonths = Number(b.dataset.m) || 0;
    $('lhWxRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderWuxingChart();
  });

  load(false);
})();
