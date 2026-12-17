// 全站统一「策略置顶」条组件（单一来源）。
// 旧页（nav.js）与五风格主题页（theme-chrome.js）只负责提供容器，数据、格式化与跑马灯均由本组件完成。
(function () {
  'use strict';

  const PIN_GAP = 32;
  const PIN_SPEED = 45; // px/s
  const PLACEHOLDER = '正在同步最新 M5+ 策略共振公式…';

  const fmt = (v) => (v == null || !Number.isFinite(Number(v)) ? '--' : Number(v).toFixed(2));

  function maGapTxt(qPri, v) {
    if (qPri == null || v == null || !Number.isFinite(Number(v))) return '--';
    const diff = Number(v) - qPri;
    const pct = (diff / qPri) * 100;
    if (Math.abs(diff) < 0.005) return '持平';
    const pctTxt = `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
    const pctHtml = `<span class="pin-pct ${pct >= 0 ? 'pos' : 'neg'}">${pctTxt}</span>`;
    if (diff > 0) return `还差 ${diff.toFixed(2)} / ${pctHtml}`;
    return `高出 ${Math.abs(diff).toFixed(2)} / ${pctHtml}`;
  }

  function renderFormula(s, variant) {
    if (!s || !s.signal) return '';
    const sig = s.signal;
    const tier = (s.tiers && s.tiers[sig.tier]) || { name: sig.tierName || '--', alloc: sig.target || '--' };
    const m = sig.momentum;
    const asOfDate = (s.asOf && s.asOf.qqq) || '--';
    const d1 = m ? `${m.chg1dPct >= 0 ? '+' : ''}${m.chg1dPct.toFixed(2)}%` : '--';
    const d1Cls = m && m.chg1dPct >= 0 ? 'up' : 'down';
    const fngTxt = m && m.fngScore != null ? Math.round(m.fngScore) : '--';
    const vixTxt = m && m.vixRatio3m != null ? m.vixRatio3m.toFixed(3) : '--';
    const qqq = (s.market && s.market.qqq) || {};
    const qPri = qqq.adjClose != null && Number.isFinite(Number(qqq.adjClose)) ? Number(qqq.adjClose) : null;
    const qqqPrefix = `QQQ 现价 <span class="pin-num accent">${fmt(qPri)}</span> · 200日线 <span class="pin-num sky">${fmt(qqq.ma200)}</span>（${maGapTxt(qPri, qqq.ma200)}）· 250日线 <span class="pin-num sky">${fmt(qqq.ma250)}</span>（${maGapTxt(qPri, qqq.ma250)}）· `;
    const tierStyle = variant === 'legacy' && tier.color
      ? ` style="color:${tier.color};border-color:${tier.color}66;background:${tier.color}1f"`
      : '';
    if (sig.tier === 4 && m) {
      return `<b>${asOfDate}</b> ${qqqPrefix}反弹 <span class="pin-num ${d1Cls}">${d1}</span> + CNN 恐慌 <span class="pin-num warn">${fngTxt}</span> + VIX 正价差 <span class="pin-num sky">${vixTxt}</span>，<b>${m.tacticalHits}/3 共振</b> → <span class="pin-tier"${tierStyle}>档位 4 · ${tier.name}（${tier.alloc}）</span>`;
    }
    return `<b>${asOfDate}</b> ${qqqPrefix}技术灯 <span class="pin-num sky">${sig.techCount}/2</span> + 宏观灯 <span class="pin-num warn">${sig.macroCount}/3</span> + QQQ 1日 <span class="pin-num ${d1Cls}">${d1}</span> → <span class="pin-tier"${tierStyle}>档位 ${sig.tier} · ${tier.name}（${tier.alloc}）</span>`;
  }

  function applyMarquee(el) {
    if (el.dataset.pinRaw == null) el.dataset.pinRaw = el.innerHTML;
    const raw = el.dataset.pinRaw;
    const box = el.clientWidth;
    if (!box) return;
    const copy = el.querySelector(':scope > .pin-track > .pin-copy');
    const w = copy ? copy.offsetWidth - PIN_GAP : el.scrollWidth;
    if (w > box + 1 && !copy) {
      el.innerHTML = `<span class="pin-track"><span class="pin-copy">${raw}</span><span class="pin-copy" aria-hidden="true">${raw}</span></span>`;
      el.style.setProperty('--pin-dur', `${Math.max(14, Math.round((w + PIN_GAP) / PIN_SPEED))}s`);
    } else if (w <= box + 1 && copy) {
      el.innerHTML = raw;
      el.style.removeProperty('--pin-dur');
    }
  }

  function mountMarquee(el, html) {
    if (!el) return;
    el.classList.add('pin-marquee-host');
    if (html != null) {
      el.dataset.pinRaw = html;
      el.innerHTML = html;
      el.style.removeProperty('--pin-dur');
    }
    if (!el.__pinRO && typeof ResizeObserver === 'function') {
      el.__pinRO = new ResizeObserver(() => applyMarquee(el));
      el.__pinRO.observe(el);
    }
    applyMarquee(el);
  }

  function render(el, html, variant) {
    const tag = `<span class="pin-tag">策略置顶</span><div class="pin-text">${html}</div>`;
    el.innerHTML = tag;
    mountMarquee(el.querySelector('.pin-text'), html);
  }

  function mount(el, opts) {
    if (!el) return;
    const variant = (opts && opts.variant) || 'legacy';
    el.innerHTML = `<span class="pin-tag">策略置顶</span><div class="pin-text">${PLACEHOLDER}</div>`;
    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (!s || !s.signal) { render(el, '策略数据暂不可用', variant); return; }
        render(el, renderFormula(s, variant), variant);
      })
      .catch(() => { render(el, '策略数据暂不可用', variant); });
  }

  window.SitePinBanner = { mount, renderFormula, mountMarquee };
})();
