'use strict';

/**
 * 策略与风控 · 上涨驱动力拆解共享组件（window.SiteRallyDriver）
 * render(containerEl, data)：三窗口本地切换、红涨绿跌、双色占比条、6 格量价卡与 5 维折叠明细。
 */
(function initSiteRallyDriver(global) {
  if (global.SiteRallyDriver) return;

  const WINDOWS = [5, 10, 20];
  const stateMap = new WeakMap();
  const D = global.AppDom || {};

  const esc = D.esc || function fallbackEsc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  };

  function isNum(v) {
    return v != null && Number.isFinite(Number(v));
  }

  function pct2(v) {
    if (!isNum(v)) return '—';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  }

  function pct1(v) {
    if (!isNum(v)) return '—';
    return `${Number(v).toFixed(1)}%`;
  }

  function chgPct(v) {
    if (!isNum(v)) return '—';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
  }

  function dirCls(v) {
    if (!isNum(v) || Number(v) === 0) return 'rd-flat';
    return Number(v) > 0 ? 'rd-up' : 'rd-down';
  }

  function availableWindows(data) {
    if (!data || !data.windows) return [];
    return WINDOWS.filter((w) => data.windows[String(w)]);
  }

  function pickWindow(data, st) {
    const avail = availableWindows(data);
    if (!avail.length) return null;
    if (avail.includes(st.win)) return st.win;
    const def = Number(data.defaultWindow);
    return avail.includes(def) ? def : avail[0];
  }

  function chipHtml(sym, key, metrics) {
    const v = metrics ? metrics[key] : null;
    return `<span class="rd-chip"><span class="rd-chip-sym">${esc(sym)}</span><span class="rd-chip-val ${dirCls(v)}">${esc(pct2(v))}</span></span>`;
  }

  function dimsHtml(dims) {
    if (!Array.isArray(dims) || !dims.length) {
      return '<div class="rd-empty-sub">暂无维度明细</div>';
    }
    return dims.map((dim) => {
      const sNew = isNum(dim.sNew) ? Math.max(0, Math.min(1, Number(dim.sNew))) : null;
      const fill = sNew == null ? 0 : Math.round(sNew * 100);
      const scoreText = sNew == null ? '—' : `${Math.round(sNew * 100)}%`;
      const weightPct = Math.round((Number(dim.weight) || 0) * 100);
      const shortText = isNum(dim.shortSharePct) ? pct1(dim.shortSharePct) : '—';
      const newText = isNum(dim.newSharePct) ? pct1(dim.newSharePct) : '—';
      return `<div class="rd-dim" data-rd-dim="${esc(dim.id || '')}">
        <div class="rd-dim-head">
          <div class="rd-dim-title">
            <span class="rd-dim-name">${esc(dim.name || '—')}</span>
            <span class="rd-dim-raw">${esc(dim.rawText || '—')}</span>
          </div>
          <span class="rd-dim-score${sNew == null ? ' rd-flat' : ''}">新增确认 ${esc(scoreText)}</span>
        </div>
        <div class="rd-dim-track" aria-hidden="true"><span class="rd-dim-fill" style="width:${fill}%"></span></div>
        <div class="rd-dim-meta">
          <span>权重 ${weightPct}%</span>
          <span>空头回补 ${esc(shortText)}</span>
          <span>新增买盘 ${esc(newText)}</span>
        </div>
        <div class="rd-dim-note">${esc(dim.note || '数据暂缺')}</div>
      </div>`;
    }).join('');
  }

  function cardsHtml(cards) {
    if (!Array.isArray(cards) || !cards.length) {
      return '<div class="rd-empty-sub">暂无逐日量价数据</div>';
    }
    return cards.map((c) => {
      const md = c && (c.md || String(c.date || '').slice(5)) || '—';
      const v = c && c.chgPct;
      const closeTitle = c && isNum(c.close) ? ` title="SPY 收盘 ${esc(Number(c.close).toFixed(2))}"` : '';
      return `<div class="rd-day"${closeTitle}>
        <div class="rd-day-date">${esc(md)}</div>
        <div class="rd-day-chg ${dirCls(v)}">${esc(chgPct(v))}</div>
        <div class="rd-day-vol">成交量 ${esc(c && c.volText || '—')}</div>
      </div>`;
    }).join('');
  }

  function windowBodyHtml(diag, data, detailOpen) {
    const metrics = diag.metrics || {};
    const shortPct = isNum(diag.shortCoverPct) ? Number(diag.shortCoverPct) : null;
    const newPct = isNum(diag.newBuyPct) ? Number(diag.newBuyPct) : null;
    const shortW = Math.max(0, Math.min(100, shortPct == null ? 0 : shortPct));
    const newW = Math.max(0, Math.min(100, newPct == null ? 0 : newPct));
    const tone = ['warn', 'sky', 'up', 'down'].includes(diag.tone) ? diag.tone : 'sky';
    const shortText = pct1(shortPct);
    const newText = pct1(newPct);
    const winDays = Number(diag.windowDays) || '';
    return `<div class="rd-diagnosis">
      <div class="rd-core">
        <div class="rd-verdict rd-tone-${tone}">${esc(diag.label || '—')}</div>
        <div class="rd-chips">
          ${chipHtml('SPY', 'spyPct', metrics)}
          ${chipHtml('RSP', 'rspPct', metrics)}
          ${chipHtml('HYG', 'hygPct', metrics)}
          ${chipHtml('ARKK', 'arkkPct', metrics)}
        </div>
      </div>
      <p class="rd-summary">${esc(diag.summary || '—')}</p>
      <div class="rd-bar-head">
        <span class="rd-bar-label rd-bar-label-short">空头回补 / 机制性买盘 <b>${esc(shortText)}</b></span>
        <span class="rd-bar-label rd-bar-label-new">新增买方力量 <b>${esc(newText)}</b></span>
      </div>
      <div class="rd-bar" role="img" aria-label="空头回补与机制性买盘 ${esc(shortText)}，新增买方力量 ${esc(newText)}">
        <span class="rd-bar-short" style="width:${shortW}%"></span>
        <span class="rd-bar-new" style="width:${newW}%"></span>
      </div>
      <div class="rd-bar-foot">占比按可用维度权重自动归一化，合计恒为 100.0%</div>
    </div>
    <div class="rd-cards-head">
      <span class="rd-sec-title">最近 6 个交易日 SPY 量价</span>
      <span class="rd-sec-hint">红涨绿跌 · 成交量由当日 SPY 日线换算</span>
    </div>
    <div class="rd-cards">${cardsHtml(data && data.recentSpyDays)}</div>
    <details class="rd-detail"${detailOpen ? ' open' : ''}>
      <summary>
        <span class="rd-detail-title">5 维量化诊断拆解</span>
        <span class="rd-detail-hint">近 ${esc(winDays)} 日 · 原始指标 / 权重 / 贡献方向</span>
      </summary>
      <div class="rd-dims">${dimsHtml(diag.dims)}</div>
    </details>`;
  }

  function paint(containerEl, st) {
    const data = st.data;
    const win = st.win;
    const diag = data.windows[String(win)];
    if (!diag) {
      paintEmpty(containerEl, { error: '缺少可用窗口' }, st);
      return;
    }
    const avail = availableWindows(data);
    const buttons = WINDOWS.map((w) => {
      const exists = avail.includes(w);
      const active = w === win;
      return `<button type="button" class="rd-win${active ? ' active' : ''}" data-rd-win="${w}" aria-pressed="${active}"${exists ? '' : ' disabled'}>近${w}日</button>`;
    }).join('');
    const errors = Array.isArray(data.errors) ? data.errors : [];
    const staleTitle = errors.length ? ` title="${esc(errors.join('；'))}"` : '';
    const staleBadge = data.stale ? `<span class="rd-flag rd-stale"${staleTitle}>缓存数据</span>` : '';
    const updatedTitle = data.updatedAt ? ` title="服务端更新：${esc(data.updatedAt)}"` : '';
    containerEl.innerHTML = `<div class="rd-root">
      <div class="rd-top">
        <div class="rd-status">
          <span class="rd-asof"${updatedTitle}>截至收盘 <b>${esc(data.asOf || '—')}</b></span>
          ${staleBadge}
        </div>
        <div class="rd-windows" role="group" aria-label="诊断窗口">${buttons}</div>
      </div>
      <div class="rd-window-slot">${windowBodyHtml(diag, data, st.detailOpen)}</div>
    </div>`;

    const detail = containerEl.querySelector('.rd-detail');
    if (detail) {
      detail.addEventListener('toggle', () => { st.detailOpen = !!detail.open; });
    }
  }

  function paintEmpty(containerEl, data, st) {
    const msg = data && data.error ? String(data.error) : '上涨驱动力数据暂不可用';
    containerEl.innerHTML = `<div class="rd-root">
      <div class="rd-empty">
        <div class="rd-empty-title">上涨驱动力拆解暂不可用</div>
        <div class="rd-empty-sub">${esc(msg)}</div>
      </div>
    </div>`;
    if (st) st.data = null;
  }

  function bindEvents(containerEl) {
    if (containerEl.__rdBound) return;
    containerEl.__rdBound = true;
    containerEl.addEventListener('click', (e) => {
      const target = e.target && e.target.closest ? e.target.closest('[data-rd-win]') : null;
      if (!target || target.disabled) return;
      const st = stateMap.get(containerEl);
      if (!st || !st.data || !st.data.windows) return;
      const win = Number(target.getAttribute('data-rd-win'));
      if (!st.data.windows[String(win)] || st.win === win) return;
      st.win = win;
      paint(containerEl, st);
    });
  }

  function render(containerEl, data) {
    if (!containerEl) return;
    let st = stateMap.get(containerEl);
    if (!st) {
      st = { win: null, detailOpen: false };
      stateMap.set(containerEl, st);
    }
    bindEvents(containerEl);
    if (!data || !data.windows || !availableWindows(data).length) {
      paintEmpty(containerEl, data, st);
      return;
    }
    st.data = data;
    st.win = pickWindow(data, st);
    paint(containerEl, st);
  }

  global.SiteRallyDriver = { render };
})(window);
