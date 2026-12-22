'use strict';

/* 跨 Tab 复用面板：风格因子（/leading）、金融与 AI 动态（/vol）、CFTC 持仓（/flows）。
 * 数据来自 /api/institutional 快照，只做渲染与交互，不改动任何算法与接口字段。
 */
(function () {
  if (window.MarketPanels) return;
  const { $, esc, fmtNum, pctStr, toneCls, renderDetailChart } = window.UIKit;

  function fmtContracts(n) {
    if (n == null || Number.isNaN(n)) return '--';
    const k = n / 1000;
    return `${k > 0 ? '+' : ''}${fmtNum(k, 1)}K`;
  }

  function fmtRelTime(iso) {
    if (!iso) return '--';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '--';
    const diffMin = Math.round((Date.now() - ms) / 60000);
    if (diffMin < 1) return '刚刚';
    if (diffMin < 60) return `${diffMin} 分钟前`;
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24) return `${diffHr} 小时前`;
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /* -------- 风格因子面板 -------- */
  function mountStyle(root) {
    const host = typeof root === 'string' ? $(root) : root;
    let snapshot = null;
    let selected = null;
    let rangeMonths = 12;
    let overlayQQQ = true;
    try { overlayQQQ = localStorage.getItem('instOverlayQQQ') !== '0'; } catch { /* ignore */ }

    function insertDetail() {
      if (!host) return;
      host.querySelectorAll('.liq-detail-row').forEach((el) => el.remove());
      if (!selected || !snapshot) return;
      const item = (snapshot.factors || []).find((x) => x.key === selected);
      if (!item) return;
      const tr = host.querySelector(`tr.liq-row[data-factor="${selected}"]`);
      if (!tr) return;
      const ranges = [[3, '3M'], [6, '6M'], [12, '1Y'], [0, '全部']]
        .map(([r, label]) => `<button type="button" data-dr="${r}" class="${rangeMonths === r ? 'on' : ''}">${label}</button>`).join('');
      tr.insertAdjacentHTML('afterend', `<tr class="liq-detail-row"><td colspan="6">
        <div class="liq-detail">
          <div class="liq-detail-head">
            <div>
              <div class="liq-detail-title">${esc(item.label)} · 历史趋势</div>
              <div class="liq-detail-sub">${esc(item.category)} · ${esc(item.note)}</div>
            </div>
            <div class="liq-range">${ranges}</div>
          </div>
          <div class="ui-detail-chart-host"></div>
        </div>
      </td></tr>`);
      const chartHost = tr.nextElementSibling?.querySelector('.ui-detail-chart-host');
      renderDetailChart(chartHost, item, {
        rangeMonths,
        overlayQQQ,
        qqq: snapshot.qqq,
        digits: item.key === 'AIQ' ? 2 : 3,
      });
    }

    function render(s) {
      snapshot = s;
      const tbody = host && host.querySelector('#instFactorTable');
      if (!tbody) return;
      const rows = (s && s.factors) || [];
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="liq-loading">暂无风格因子数据</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map((it) => {
        const tCls = it.trendScore >= 2 ? 'up' : it.trendScore <= -2 ? 'down' : 'flat';
        const d = it.key === 'AIQ' ? 2 : 4;
        return `<tr class="liq-row${it.key === selected ? ' selected' : ''}" data-factor="${it.key}">
          <td class="liq-name"><span class="liq-caret">▸</span>${esc(it.label)}<div class="liq-code">${esc(it.asOf || '--')}</div></td>
          <td><span class="ui-cat-tag">${esc(it.category)}</span></td>
          <td><span class="liq-val">${fmtNum(it.close, d)}</span></td>
          <td><span class="liq-chg ${toneCls(it.chg5dPct)}">${pctStr(it.chg5dPct, 2)}</span> / <span class="liq-chg ${toneCls(it.chg20dPct)}">${pctStr(it.chg20dPct, 2)}</span></td>
          <td><span class="ui-verdict-pill ${tCls}">${esc(it.bias)} (${it.trendScore > 0 ? '+' : ''}${it.trendScore})</span></td>
          <td class="liq-note">${esc(it.note)}</td>
        </tr>`;
      }).join('');
      if (selected && !rows.some((x) => x.key === selected)) selected = null;
      insertDetail();
    }

    if (host) {
      host.addEventListener('click', (e) => {
        const drb = e.target.closest('.liq-range button[data-dr]');
        if (drb) {
          rangeMonths = Number(drb.dataset.dr);
          insertDetail();
          return;
        }
        const tr = e.target.closest('tr.liq-row[data-factor]');
        if (tr) {
          selected = selected === tr.dataset.factor ? null : tr.dataset.factor;
          host.querySelectorAll('tr.liq-row[data-factor]').forEach((row) => row.classList.toggle('selected', row.dataset.factor === selected));
          insertDetail();
        }
      });
    }

    return {
      render,
      setOverlay(v) { overlayQQQ = !!v; if (selected) insertDetail(); },
      repaint() { if (selected) insertDetail(); },
      getSnapshot() { return snapshot; },
    };
  }

  /* -------- 新闻动态面板 -------- */
  function mountNews(root) {
    const host = typeof root === 'string' ? $(root) : root;
    let snapshot = null;
    let filter = 'all';
    let selectedLink = null;

    function render(s) {
      snapshot = s;
      const el = host && host.querySelector('#instNewsList');
      if (!el) return;
      const all = ((s && s.news) || []).filter((n) => (n.contentZh || n.summaryZh || '').trim().length >= 15);
      const filtered = filter === 'all' ? all : all.filter((n) => n.category === filter);
      if (!filtered.length) {
        el.innerHTML = '<div class="liq-loading">暂无有正文内容的最新动态</div>';
        return;
      }
      el.innerHTML = filtered.map((n, idx) => {
        const catCls = n.category === 'AI' ? 'is-ai' : 'is-fin';
        const zhTitle = n.titleZh || n.title;
        const bodyZh = n.contentZh || n.summaryZh || '';
        const isOpen = selectedLink === n.link;
        const showOrig = n.title && n.title !== zhTitle;
        return `<div class="inst-news-item${isOpen ? ' open' : ''}" data-news="${esc(n.link)}" role="button" tabindex="0" aria-expanded="${isOpen ? 'true' : 'false'}">
          <div class="inst-news-top">
            <span class="inst-news-caret">${isOpen ? '▾' : '▸'}</span>
            <span class="inst-news-idx">${String(idx + 1).padStart(2, '0')}</span>
            <span class="inst-news-cat ${catCls}">${esc(n.category)}</span>
            <span class="inst-news-title">${esc(zhTitle)}</span>
            <span class="inst-news-meta">${esc(n.source)} · ${esc(fmtRelTime(n.publishedAt))}</span>
          </div>
          ${isOpen ? `<div class="inst-news-body">
            <div class="inst-news-content">${esc(bodyZh)}</div>
            ${showOrig ? `<div class="inst-news-orig">原文标题：${esc(n.title)}</div>` : ''}
            <div class="inst-news-actions">
              <a class="inst-news-ext" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">查看英文原文 ↗</a>
            </div>
          </div>` : ''}
        </div>`;
      }).join('');
    }

    if (host) {
      host.addEventListener('click', (e) => {
        const ntab = e.target.closest('#instNewsTabs button');
        if (ntab) {
          filter = ntab.dataset.cat;
          selectedLink = null;
          host.querySelectorAll('#instNewsTabs button').forEach((b) => b.classList.toggle('on', b === ntab));
          if (snapshot) render(snapshot);
          return;
        }
        if (e.target.closest('.inst-news-ext')) return;
        const row = e.target.closest('.inst-news-item');
        if (row) {
          selectedLink = selectedLink === row.dataset.news ? null : row.dataset.news;
          if (snapshot) render(snapshot);
        }
      });
    }

    return { render, getSnapshot() { return snapshot; } };
  }

  /* -------- CFTC 持仓面板 -------- */
  function mountCftc(root) {
    const host = typeof root === 'string' ? $(root) : root;
    let snapshot = null;
    let selected = null;
    let overlayQQQ = true;
    try { overlayQQQ = localStorage.getItem('instOverlayQQQ') !== '0'; } catch { /* ignore */ }

    function insertDetail() {
      if (!host) return;
      host.querySelectorAll('.liq-detail-row').forEach((el) => el.remove());
      if (!selected || !snapshot) return;
      const item = (snapshot.cot || []).find((x) => x.key === selected);
      if (!item) return;
      const tr = host.querySelector(`tr.liq-row[data-cot="${selected}"]`);
      if (!tr) return;
      tr.insertAdjacentHTML('afterend', `<tr class="liq-detail-row"><td colspan="5">
        <div class="liq-detail">
          <div class="liq-detail-head">
            <div>
              <div class="liq-detail-title">${esc(item.label)} · 对冲基金净头寸（千手）vs QQQ</div>
              <div class="liq-detail-sub">CFTC 周度 TFF 官方数据 · 资管净头寸 ${fmtContracts(item.amNet)} · 对冲基金净头寸 ${fmtContracts(item.lfNet)}</div>
            </div>
          </div>
          <div class="ui-detail-chart-host"></div>
        </div>
      </td></tr>`);
      const chartHost = tr.nextElementSibling?.querySelector('.ui-detail-chart-host');
      renderDetailChart(chartHost, { ...item, label: `${item.label} 对冲净头寸` }, {
        rangeMonths: 0,
        overlayQQQ,
        qqq: snapshot.qqq,
        digits: 1,
        unit: 'K手',
      });
    }

    function render(s) {
      snapshot = s;
      const tbody = host && host.querySelector('#instCotTable');
      if (!tbody) return;
      const chip = host.querySelector('#cotAsOfChip');
      if (chip) chip.textContent = `CFTC 报告截至 ${(s && s.cotAsOf) || '--'}`;
      const rows = (s && s.cot) || [];
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="liq-loading">CFTC 持仓暂缺</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map((c) => `
        <tr class="liq-row${c.key === selected ? ' selected' : ''}" data-cot="${c.key}">
          <td class="liq-name"><span class="liq-caret">▸</span>${esc(c.label)}<div class="liq-code">代码 ${esc(c.code)} · ${esc(c.asOf)}</div></td>
          <td>
            <span class="liq-val ${toneCls(c.amNet)}">${fmtContracts(c.amNet)}</span>
            <div class="inst-sub-line">周变 <b class="${toneCls(c.amChg1w)}">${fmtContracts(c.amChg1w)}</b> · 1Y分位 ${c.amPct1y}%</div>
          </td>
          <td>
            <span class="liq-val ${toneCls(c.lfNet)}">${fmtContracts(c.lfNet)}</span>
            <div class="inst-sub-line">周变 <b class="${toneCls(c.lfChg1w)}">${fmtContracts(c.lfChg1w)}</b> · 1Y分位 ${c.lfPct1y}%</div>
          </td>
          <td><span class="liq-val">${fmtNum(c.openInterest / 1000, 1)}K</span></td>
          <td class="liq-note">${esc(c.note)}</td>
        </tr>
      `).join('');
      if (selected && !rows.some((x) => x.key === selected)) selected = null;
      insertDetail();
    }

    if (host) {
      host.addEventListener('click', (e) => {
        const tr = e.target.closest('tr.liq-row[data-cot]');
        if (tr) {
          selected = selected === tr.dataset.cot ? null : tr.dataset.cot;
          host.querySelectorAll('tr.liq-row[data-cot]').forEach((row) => row.classList.toggle('selected', row.dataset.cot === selected));
          insertDetail();
        }
      });
    }

    return {
      render,
      setOverlay(v) { overlayQQQ = !!v; if (selected) insertDetail(); },
      repaint() { if (selected) insertDetail(); },
      getSnapshot() { return snapshot; },
    };
  }

  window.MarketPanels = { mountStyle, mountNews, mountCftc, fmtContracts };
})();
