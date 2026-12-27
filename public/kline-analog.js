/* 全站共享相似 K 线形态匹配、关键点位与 V2 15m 预测 K 图组件（第 38 号共享组件）
 * 统一服务 /m5 (QQQ 日K)、/etf (三 ETF 日K + V2 15m 预测K图) 及全部 5 套 /etf/* 主题页。
 * 严格遵循 A 股涨红 (--c-up) / 跌绿 (--c-down)，不重复定义 esc()。 */
(function () {
  'use strict';

  const D = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : null;
  const escapeHtml = (s) => (D && typeof D.esc === 'function' ? D.esc(s) : String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  async function fetchJson(url) {
    if (window.App && window.App.api && typeof window.App.api.getJson === 'function') {
      return window.App.api.getJson(url);
    }
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }

  function fmtPrice(v, currency) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    return currency === 'CNY' ? `¥${n.toFixed(3)}` : `$${n.toFixed(2)}`;
  }

  function fmtPct(v) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
  }

  function toneCls(v) {
    if (v == null || !Number.isFinite(Number(v))) return 'ka-muted';
    return Number(v) > 0 ? 'ka-up' : Number(v) < 0 ? 'ka-down' : 'ka-muted';
  }

  const DIR_UP_ARROW = '⬆️';
  const DIR_DOWN_ARROW = '⬇️';
  const ANALOG_UP_WORDS = new Set(['看涨', '看多', '多头', '做多', '突破', '站上', '上破', '主升浪']);
  const EXPLAIN_TOKEN_RE = /([$¥]\d+(?:\.\d+)?)|(空转多|多转空|向上突破|向下破位|向上|向下|看涨|看多|多头|做多|看跌|看空|空头|做空|突破|跌破|破位|站上|站回|下行|上破|下破|主升浪)/g;

  function withDirectionArrow(text) {
    const s = String(text || '');
    if (s.startsWith('向上')) return `${s} ${DIR_UP_ARROW}`;
    if (s.startsWith('向下')) return `${s} ${DIR_DOWN_ARROW}`;
    return s;
  }

  function biasToneClass(bias, statusLabel) {
    const s = String(statusLabel || '');
    if (s.startsWith('向上')) return 'ka-txt-up';
    if (s.startsWith('向下')) return 'ka-txt-down';
    if (bias === 'bullish') return 'ka-txt-up';
    if (bias === 'bearish') return 'ka-txt-down';
    return '';
  }

  function explainWordHtml(word) {
    if (word === '空转多') return '<span class="ka-txt-down">空</span>转<span class="ka-txt-up">多</span>';
    if (word === '多转空') return '<span class="ka-txt-up">多</span>转<span class="ka-txt-down">空</span>';
    const up = word.startsWith('向上') || ANALOG_UP_WORDS.has(word);
    const arrow = word.startsWith('向上') ? ` ${DIR_UP_ARROW}` : word.startsWith('向下') ? ` ${DIR_DOWN_ARROW}` : '';
    return `<span class="${up ? 'ka-txt-up' : 'ka-txt-down'}">${escapeHtml(word)}${arrow}</span>`;
  }

  function explainTextHtml(text) {
    const raw = String(text || '');
    if (!raw) return '';
    let out = '';
    let last = 0;
    raw.replace(EXPLAIN_TOKEN_RE, (match, price, word, offset) => {
      if (offset > last) out += escapeHtml(raw.slice(last, offset));
      if (price) out += `<span class="ka-txt-price">${escapeHtml(price)}</span>`;
      else if (word) out += explainWordHtml(word);
      last = offset + match.length;
      return match;
    });
    if (last < raw.length) out += escapeHtml(raw.slice(last));
    return out;
  }

  function clampNum(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  const DEFAULT_HORIZON = 5;
  const FIB_ORDER = ['0.382', '0.5', '0.618', '0.786', '1.272', '1.618'];

  function fibEntries(levels) {
    const all = levels && levels.fibAll;
    if (!all || typeof all !== 'object') return [];
    const out = [];
    for (const ratio of FIB_ORDER) {
      const price = Number(all[ratio]);
      if (Number.isFinite(price) && price > 0) out.push({ ratio, price, key: ratio === '0.618' });
    }
    return out;
  }

  function fibStripHtml(levels, currency) {
    const fibs = fibEntries(levels);
    if (!fibs.length) return '';
    return `<div class="ka-fib-strip" aria-label="斐波那契全档位">
      <span class="ka-fib-title">斐波那契档位</span>
      ${fibs.map((f) => `<span class="ka-fib-chip${f.key ? ' is-key' : ''}"><b>${escapeHtml(f.ratio)}</b><span>${fmtPrice(f.price, currency)}</span></span>`).join('')}
    </div>`;
  }

  function textWidthEstimate(text, fontSize) {
    let w = 0;
    for (const ch of String(text || '')) w += ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.58;
    return w;
  }

  /** 右侧水平线标签：普通标签使用语义颜色，斐波那契标签使用亮琥珀底 + 黑字胶囊 */
  function pushRightLabels(parts, labels, opts) {
    const { lineEnd, W, compact } = opts;
    const baseFs = compact ? 10 : 11;
    for (const lb of labels) {
      if (lb.hidden) continue;
      if (lb.chip) {
        const fs = compact ? 9.5 : 10.5;
        const tw = textWidthEstimate(lb.text, fs) + 8;
        const bx = Math.max(2, Math.min(lineEnd + 4, W - tw - 2));
        const bh = fs + 5;
        const by = lb.y - bh / 2;
        parts.push(`<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${tw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="var(--c-fib-bg)"/>`);
        parts.push(`<text x="${(bx + 4).toFixed(1)}" y="${(lb.y + fs * 0.35).toFixed(1)}" fill="var(--c-fib-ink)" font-size="${fs}" font-weight="700">${escapeHtml(lb.text)}</text>`);
        continue;
      }
      parts.push(`<text x="${(lineEnd + 6).toFixed(1)}" y="${(lb.y + 3.5).toFixed(1)}" fill="${lb.color}" font-size="${baseFs}" font-weight="600">${escapeHtml(lb.text)}</text>`);
    }
  }

  let clipSeq = 0;

  /** 缩放工具条复用共享 ChartZoom.toolbar（横/纵轴按钮与倍率单一来源，手势说明收敛在组件脚注） */
  function zoomToolbarHtml() {
    const CZ = typeof window !== 'undefined' ? window.ChartZoom : null;
    if (!CZ || typeof CZ.toolbar !== 'function') return '';
    return CZ.toolbar({
      toolsClass: 'ui-chart-tools ka-zoom-tools',
      hint: '',
      ariaLabel: '相似K线横轴缩放',
      yLegacy: false,
    });
  }

  /** 重绘/切换数据前释放旧图表上的缩放与时间轴监听，避免落到已移除节点上 */
  function disposeChart(host) {
    const oldBox = host && typeof host.querySelector === 'function' ? host.querySelector('.ka-chart-box') : null;
    if (!oldBox) return;
    const CZ = typeof window !== 'undefined' && window.ChartZoom;
    const TB = typeof window !== 'undefined' && window.ChartTimeBrush;
    if (CZ && typeof CZ.destroy === 'function') CZ.destroy(oldBox);
    if (TB && typeof TB.clear === 'function') TB.clear(oldBox);
  }

  /** 悬停准星图层（日 K 与 15m 预测 K 图共用单一来源：横竖双虚线 + 交点空心圆 + 纵横坐标浮标） */
  function hoverLayerSvg(mL, mT, plotW, plotH) {
    const x2 = (mL + plotW).toFixed(1);
    const y2 = (mT + plotH).toFixed(1);
    const yLblW = Math.max(40, mL - 4);
    return [
      `<line class="ka-cross-x" x1="0" y1="${mT}" x2="0" y2="${y2}" stroke="var(--c-muted)" stroke-opacity="0.78" stroke-dasharray="3 3" pointer-events="none" style="display:none"/>`,
      `<line class="ka-cross-y" x1="${mL}" y1="0" x2="${x2}" y2="0" stroke="var(--c-muted)" stroke-opacity="0.72" stroke-dasharray="3 3" pointer-events="none" style="display:none"/>`,
      `<circle class="ka-hover-dot" cx="0" cy="0" r="4.2" fill="var(--c-bg)" stroke="var(--c-text)" stroke-width="2" pointer-events="none" style="display:none"/>`,
      `<g class="ka-cross-ylbl" pointer-events="none" style="display:none"><rect x="1" y="-9" width="${yLblW}" height="18" rx="3" fill="var(--c-accent)"/><text x="${(yLblW / 2 + 1).toFixed(1)}" y="3.5" fill="var(--c-bg)" font-size="9.5" font-weight="700" text-anchor="middle"></text></g>`,
      `<g class="ka-cross-xlbl" pointer-events="none" style="display:none"><rect x="-34" y="0" width="68" height="17" rx="3" fill="var(--c-accent)"/><text x="0" y="12" fill="var(--c-bg)" font-size="9.5" font-weight="700" text-anchor="middle"></text></g>`,
      `<rect class="ka-hit" x="${mL}" y="${mT}" width="${plotW}" height="${plotH}" fill="transparent" pointer-events="all" style="cursor:crosshair"/>`,
    ].join('');
  }

  /** 日 K / 15m 共用悬停控制器：rAF 节流、鼠标 + 触摸、纵横坐标浮标与浮层四边翻转钳制 */
  function bindAnalogHover(box, opts) {
    const { W, H, mL, mT, plotW, plotH, resolve } = opts;
    const svg = box.querySelector('svg');
    const hit = svg && svg.querySelector('.ka-hit');
    const crossX = svg && svg.querySelector('.ka-cross-x');
    const crossY = svg && svg.querySelector('.ka-cross-y');
    const dot = svg && svg.querySelector('.ka-hover-dot');
    const yLbl = svg && svg.querySelector('.ka-cross-ylbl');
    const xLbl = svg && svg.querySelector('.ka-cross-xlbl');
    const tt = box.querySelector('.ka-tooltip');
    if (!svg || !hit || !crossX || !crossY || !dot || !tt) return;

    if (box._kaHoverAc) { try { box._kaHoverAc.abort(); } catch (e) { /* ignore */ } }
    const ac = new AbortController();
    box._kaHoverAc = ac;

    let rect = null;
    let boxRect = null;
    let raf = 0;
    let lastPt = null;
    const measure = () => {
      rect = svg.getBoundingClientRect();
      boxRect = box.getBoundingClientRect();
    };
    const hide = () => {
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      lastPt = null;
      crossX.style.display = 'none';
      crossY.style.display = 'none';
      dot.style.display = 'none';
      if (yLbl) yLbl.style.display = 'none';
      if (xLbl) xLbl.style.display = 'none';
      tt.hidden = true;
    };

    const render = () => {
      raf = 0;
      if (!lastPt || !rect || !boxRect || rect.width <= 0 || rect.height <= 0) return;
      if (box.classList && box.classList.contains('is-cz-panning')) {
        crossX.style.display = 'none';
        crossY.style.display = 'none';
        dot.style.display = 'none';
        if (yLbl) yLbl.style.display = 'none';
        if (xLbl) xLbl.style.display = 'none';
        tt.hidden = true;
        return;
      }
      const px = clampNum(((lastPt.x - rect.left) / rect.width) * W, mL, mL + plotW);
      const py = clampNum(((lastPt.y - rect.top) / rect.height) * H, mT, mT + plotH);
      const res = resolve(px, py);
      if (!res) { hide(); return; }
      const rawDotY = res.dotY;
      const dotInPlot = rawDotY != null && Number.isFinite(rawDotY) && rawDotY >= mT && rawDotY <= mT + plotH;
      const snapY = dotInPlot ? rawDotY : clampNum(py, mT, mT + plotH);
      const snapX = clampNum(res.snapX, mL, mL + plotW);
      crossX.setAttribute('x1', snapX.toFixed(1));
      crossX.setAttribute('x2', snapX.toFixed(1));
      crossX.style.display = '';
      crossY.setAttribute('y1', snapY.toFixed(1));
      crossY.setAttribute('y2', snapY.toFixed(1));
      crossY.style.display = '';
      if (dotInPlot) {
        dot.setAttribute('cx', snapX.toFixed(1));
        dot.setAttribute('cy', snapY.toFixed(1));
        dot.style.display = '';
      } else {
        dot.style.display = 'none';
      }
      if (yLbl && res.yLabel) {
        yLbl.setAttribute('transform', `translate(0, ${clampNum(snapY, mT + 9, mT + plotH - 9).toFixed(1)})`);
        yLbl.querySelector('text').textContent = res.yLabel;
        yLbl.style.display = '';
      } else if (yLbl) {
        yLbl.style.display = 'none';
      }
      if (xLbl && res.xLabel) {
        const cx = clampNum(snapX, mL + 34, mL + plotW - 34);
        xLbl.setAttribute('transform', `translate(${cx.toFixed(1)}, ${(mT + plotH + 3).toFixed(1)})`);
        xLbl.querySelector('text').textContent = res.xLabel;
        xLbl.style.display = '';
      } else if (xLbl) {
        xLbl.style.display = 'none';
      }
      tt.innerHTML = res.html;
      tt.hidden = false;
      const ttW = tt.offsetWidth || 180;
      const ttH = tt.offsetHeight || 72;
      const localX = lastPt.x - boxRect.left;
      const localY = lastPt.y - boxRect.top;
      let left = localX + 14;
      if (left + ttW > boxRect.width - 6) left = localX - ttW - 14;
      left = clampNum(left, 6, Math.max(6, boxRect.width - ttW - 6));
      let top = localY - ttH - 12;
      if (top < 6) top = localY + 16;
      if (top + ttH > boxRect.height - 6) top = boxRect.height - ttH - 6;
      top = clampNum(top, 6, Math.max(6, boxRect.height - ttH - 6));
      tt.style.left = `${left.toFixed(1)}px`;
      tt.style.top = `${top.toFixed(1)}px`;
    };

    const schedule = (x, y) => {
      if (!rect) measure();
      lastPt = { x, y };
      if (!raf) raf = requestAnimationFrame(render);
    };

    hit.addEventListener('pointerenter', measure);
    hit.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'touch') return;
      measure();
      schedule(ev.clientX, ev.clientY);
    });
    hit.addEventListener('pointermove', (ev) => {
      if (ev.pointerType === 'touch') return;
      schedule(ev.clientX, ev.clientY);
    });
    hit.addEventListener('pointerleave', (ev) => {
      if (ev.pointerType === 'touch') return;
      hide();
    });
    hit.addEventListener('pointercancel', hide);

    // 触控横向滑动读数（touch-action: pan-y 保留页面纵向滚动）
    let touchStart = null;
    hit.addEventListener('touchstart', (ev) => {
      const t = ev.touches && ev.touches[0];
      if (!t) return;
      touchStart = { x: t.clientX, y: t.clientY };
      measure();
      schedule(t.clientX, t.clientY);
    }, { passive: true });
    hit.addEventListener('touchmove', (ev) => {
      const t = ev.touches && ev.touches[0];
      if (!t) return;
      if (touchStart && Math.abs(t.clientX - touchStart.x) > Math.abs(t.clientY - touchStart.y) && Math.abs(t.clientX - touchStart.x) > 6 && ev.cancelable) {
        ev.preventDefault();
      }
      schedule(t.clientX, t.clientY);
    }, { passive: false });
    hit.addEventListener('touchend', () => { touchStart = null; hide(); }, { passive: true });
    hit.addEventListener('touchcancel', () => { touchStart = null; hide(); }, { passive: true });

    window.addEventListener('scroll', () => { rect = null; boxRect = null; hide(); }, { passive: true, signal: ac.signal });
    window.addEventListener('resize', () => { rect = null; boxRect = null; }, { passive: true, signal: ac.signal });
  }

  /** 一维纵向标签避让（优先级高者保留位置，放不下则标记 hidden） */
  function layoutRightLabels(items, minY, maxY, minGap) {
    const sorted = items.slice().sort((a, b) => a.priority - b.priority);
    const placed = [];
    for (const it of sorted) {
      let y = Math.max(minY, Math.min(maxY, it.rawY));
      let conflict = placed.some((p) => Math.abs(p.y - y) < minGap);
      if (conflict) {
        for (const delta of [minGap, -minGap, minGap * 1.6, -minGap * 1.6]) {
          const cand = Math.max(minY, Math.min(maxY, y + delta));
          if (!placed.some((p) => Math.abs(p.y - cand) < minGap)) {
            y = cand;
            conflict = false;
            break;
          }
        }
      }
      it.y = y;
      it.hidden = conflict;
      if (!conflict) placed.push(it);
    }
    return items;
  }

  function syncDualTopHeights() {
    const narrow = window.innerWidth <= 1100;
    document.querySelectorAll('.ka-dual-grid').forEach((grid) => {
      const tops = [...grid.querySelectorAll('.ka-pane-top')];
      tops.forEach((t) => { t.style.minHeight = ''; });
      if (narrow) return;
      if (tops.length >= 2) {
        // offsetHeight 为未受页面 zoom 影响的布局像素，与内联 min-height 口径一致
        const maxH = Math.max(...tops.map((t) => t.offsetHeight || 0));
        if (maxH > 0) tops.forEach((t) => { t.style.minHeight = `${maxH}px`; });
      }
      const hosts = [...grid.querySelectorAll('.ka-dual-daily')].filter((h) => h._kaData && Number.isFinite(h._kaNaturalH));
      if (hosts.length < 2) return;
      const targetH = Math.max(...hosts.map((h) => h._kaNaturalH));
      hosts.forEach((h) => {
        if (h._kaChartH !== targetH) renderDailySvg(h, h._kaData, { targetH });
      });
    });
  }

  /* ==================== 日 K 渲染（QQQ 与 ETF 共用） ==================== */

  function renderDailySvg(host, data, opts = {}) {
    const box = host.querySelector('.ka-chart-box');
    if (!box) return;
    let stage = box.querySelector('.ka-stage');
    if (!stage) {
      box.innerHTML = '<div class="ka-stage"></div><div class="ka-tooltip" hidden></div>';
      stage = box.querySelector('.ka-stage');
    }
    const W = Math.max(300, Math.round(box.clientWidth || 760));
    const compact = W < 560;
    const hasPremSub = !compact && !!(data.premiumSub && Array.isArray(data.premiumSub.history) && data.premiumSub.history.length);
    const subGap = hasPremSub ? 26 : 0;
    const subH = hasPremSub ? 82 : 0;
    const naturalH = (compact ? 270 : 320) + subGap + subH;
    const H = Math.max(naturalH, Math.round(Number(opts.targetH) || 0));
    const baseH = H - subGap - subH;
    host._kaNaturalH = naturalH;
    host._kaChartH = H;
    const mL = compact ? 46 : 56;
    const mR = compact ? 74 : 118;
    const mT = 18;
    const mB = 28;
    const plotW = W - mL - mR;
    const plotH = baseH - mT - mB;
    const subTop = mT + plotH + subGap;

    const ctxBars = (data.bars && data.bars.context) || [];
    const actBars = (data.bars && data.bars.active) || [];
    const allBars = ctxBars.concat(actBars);
    const nHist = allBars.length;
    if (!nHist) return;

    const fc = data.forecast || {};
    const jointPaths = data.premiumJoint && data.premiumJoint.paths;
    const paths = jointPaths || fc.paths || null;
    const nFut = paths && Array.isArray(paths.h) ? paths.h.length - 1 : 0;
    const futFrac = nFut > 0 ? (compact ? 0.24 : 0.28) : 0;
    const histFrac = 1 - futFrac;
    const unit = data.freq && data.freq !== '1d' ? '根' : '日';
    const CZ = (typeof window !== 'undefined' && window.ChartZoom) || null;
    const TB = (typeof window !== 'undefined' && window.ChartTimeBrush) || null;
    const total = nHist + nFut;
    const minPoints = Math.max(2, Math.min(total, compact ? 6 : 8));
    const baseKey = `ka-daily:${data.symbol || ''}:${data.freq || '1d'}:${nHist}:${nFut}:${allBars[0].date}:${allBars[nHist - 1].date}:${data.asOf || ''}`;
    const zst = CZ ? CZ.state(box) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    if (CZ && CZ.ensureBase(box, baseKey)) zst.yZoom = 1;
    const xv = CZ ? CZ.view(total, zst, minPoints) : { vs: 0, ve: total - 1, zoom: 1 };
    const maxZoom = CZ ? Math.max(1, total / minPoints) : 1;
    const boundaryU = (i) => {
      if (i <= 0) return 0;
      if (i >= total) return 1;
      if (nFut > 0 && i === nHist) return histFrac;
      if (i <= nHist) return (i / Math.max(1, nHist)) * histFrac;
      const h1 = i - nHist + 1;
      return histFrac + ((h1 - 0.5) / nFut) * futFrac;
    };
    const vU0 = boundaryU(xv.vs);
    const vU1 = Math.max(vU0 + 1e-6, boundaryU(xv.ve + 1));
    const xOfU = (u) => mL + ((u - vU0) / (vU1 - vU0)) * plotW;
    const histU = (idx) => ((idx + 0.5) / Math.max(1, nHist)) * histFrac;
    const xHist = (idx) => xOfU(histU(idx));
    const uNow = histFrac;
    const xNow = xOfU(uNow);
    const futU = (h) => histFrac + (nFut > 0 ? (h / nFut) * futFrac : 0);
    const xFut = (h) => xOfU(futU(h));
    const uVisible = (u) => u >= vU0 - 1e-6 && u <= vU1 + 1e-6;
    const futStartPx = xOfU(histFrac);
    const futEndPx = xOfU(1);

    // 计算 y 轴范围（只由 K 线 + 未来情景路径 + 核心支撑/压力/0.618 决定，量度目标超出不强拉 y 轴）
    let autoMin = Infinity;
    let autoMax = -Infinity;
    const extend = (v) => {
      if (Number.isFinite(v) && v > 0) {
        if (v < autoMin) autoMin = v;
        if (v > autoMax) autoMax = v;
      }
    };
    for (const b of allBars) { extend(b.low); extend(b.high); }
    if (paths) {
      for (const arr of [paths.up, paths.mid, paths.down, paths.bandLow, paths.bandHigh]) {
        for (const v of (arr || [])) extend(v);
      }
    }
    const lvItems = (data.levels && data.levels.items) || [];
    for (const lv of lvItems) {
      if (lv.key === 'measured') continue; // 理论量度目标不拉伸 y 轴
      if (Math.abs(lv.pct || 0) <= 15) extend(lv.price);
    }
    if (data.premiumOverlay && Number.isFinite(data.premiumOverlay.ceilingPrice)) {
      const cp = data.premiumOverlay.ceilingPrice;
      if (Math.abs((cp / data.spot - 1) * 100) <= 15) extend(cp);
    }
    const pad = Math.max((autoMax - autoMin) * 0.08, data.spot * 0.008);
    autoMin = Math.max(0.001, autoMin - pad);
    autoMax += pad;
    let minP = autoMin;
    let maxP = autoMax;
    const yZoom = CZ ? clampNum(Number(zst.yZoom) || 1, 1, CZ.MAX_ZOOM || 8) : 1;
    if (yZoom > 1.001) {
      const mid = (autoMin + autoMax) / 2;
      const half = (autoMax - autoMin) / 2 / yZoom;
      minP = Math.max(0.001, mid - half);
      maxP = mid + half;
    }
    const yOf = (p) => mT + ((maxP - p) / Math.max(maxP - minP, 1e-6)) * plotH;

    const clipId = `ka-clip-d-${++clipSeq}`;
    const parts = [];
    parts.push(`<svg class="ka-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(data.symbol)} 相似K线形态与未来推演">`);
    parts.push(`<defs><clipPath id="${clipId}"><rect x="${mL}" y="${mT}" width="${plotW}" height="${plotH}"/></clipPath></defs>`);

    // 背景网格（5 档）+ 左侧横向价格刻度
    for (let g = 0; g <= 4; g++) {
      const gy = mT + (plotH * g) / 4;
      const gp = maxP - ((maxP - minP) * g) / 4;
      parts.push(`<line x1="${mL}" y1="${gy.toFixed(1)}" x2="${(mL + plotW).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="var(--c-border)" stroke-opacity="0.35" stroke-width="1"/>`);
      parts.push(`<text x="${(mL - 5).toFixed(1)}" y="${(gy + 3.5).toFixed(1)}" fill="var(--c-muted)" font-size="${compact ? 9.5 : 10.5}" text-anchor="end">${escapeHtml(fmtPrice(gp, data.currency))}</text>`);
    }

    parts.push(`<g clip-path="url(#${clipId})">`);

    // 未来区底纹与分界竖虚线 + 顶部红涨绿跌预判角标
    if (nFut > 0) {
      const vd = data.verdict || null;
      const futCol = vd ? (vd.tone === 'up' ? 'var(--c-up)' : 'var(--c-down)') : 'var(--c-accent)';
      parts.push(`<rect x="${futStartPx.toFixed(1)}" y="${mT}" width="${Math.max(0, futEndPx - futStartPx).toFixed(1)}" height="${plotH}" fill="${futCol}" fill-opacity="0.045"/>`);
      if (uNow >= vU0 - 1e-6 && uNow <= vU1 + 1e-6) {
        parts.push(`<line x1="${xNow.toFixed(1)}" y1="${mT}" x2="${xNow.toFixed(1)}" y2="${(mT + plotH).toFixed(1)}" stroke="var(--c-muted)" stroke-opacity="0.45" stroke-dasharray="3 3" stroke-width="1"/>`);
      }
      if (vd) {
        const vx = (futStartPx + futEndPx) / 2;
        const vTxt = `${vd.shortBadge} ${fmtPct(vd.p50Pct)}`;
        parts.push(`<text x="${vx.toFixed(1)}" y="${(mT + 13).toFixed(1)}" fill="${futCol}" font-size="${compact ? 10 : 11}" font-weight="700" text-anchor="middle">${escapeHtml(vTxt)}</text>`);
      }
    }

    // 形态阴影多边形 + 几何趋势线 OR 经典反转形态轮廓折线 + 虚线颈线
    const pat = data.pattern;
    const dateIdxMap = new Map(allBars.map((b, i) => [b.date, i]));
    if (pat && pat.type !== 'none' && Array.isArray(pat.upper) && Array.isArray(pat.lower)) {
      const u0 = dateIdxMap.get(pat.upper[0].date);
      const u1 = dateIdxMap.get(pat.upper[1].date);
      const l0 = dateIdxMap.get(pat.lower[0].date);
      const l1 = dateIdxMap.get(pat.lower[1].date);
      if (u0 != null && u1 != null && l0 != null && l1 != null) {
        const poly = [
          `${xHist(u0).toFixed(1)},${yOf(pat.upper[0].price).toFixed(1)}`,
          `${xHist(u1).toFixed(1)},${yOf(pat.upper[1].price).toFixed(1)}`,
          `${xHist(l1).toFixed(1)},${yOf(pat.lower[1].price).toFixed(1)}`,
          `${xHist(l0).toFixed(1)},${yOf(pat.lower[0].price).toFixed(1)}`,
        ].join(' ');
        parts.push(`<polygon points="${poly}" fill="var(--c-text)" fill-opacity="0.08"/>`);
        parts.push(`<line x1="${xHist(u0).toFixed(1)}" y1="${yOf(pat.upper[0].price).toFixed(1)}" x2="${xHist(u1).toFixed(1)}" y2="${yOf(pat.upper[1].price).toFixed(1)}" stroke="var(--c-text)" stroke-width="1.8"/>`);
        parts.push(`<line x1="${xHist(l0).toFixed(1)}" y1="${yOf(pat.lower[0].price).toFixed(1)}" x2="${xHist(l1).toFixed(1)}" y2="${yOf(pat.lower[1].price).toFixed(1)}" stroke="var(--c-text)" stroke-width="1.8"/>`);
      }
    }
    if (pat && pat.type !== 'none' && Array.isArray(pat.neckline) && pat.neckline.length === 2) {
      const n0 = dateIdxMap.get(pat.neckline[0].date);
      const n1 = dateIdxMap.get(pat.neckline[1].date);
      if (n0 != null && n1 != null) {
        parts.push(`<line x1="${xHist(n0).toFixed(1)}" y1="${yOf(pat.neckline[0].price).toFixed(1)}" x2="${xHist(n1).toFixed(1)}" y2="${yOf(pat.neckline[1].price).toFixed(1)}" stroke="var(--c-muted)" stroke-width="1.4" stroke-dasharray="4 3"/>`);
      }
    }
    if (pat && pat.type !== 'none' && Array.isArray(pat.contour) && pat.contour.length >= 3) {
      const cPts = pat.contour
        .map((pt) => {
          const idx = dateIdxMap.get(pt.date);
          return idx != null ? `${xHist(idx).toFixed(1)},${yOf(pt.price).toFixed(1)}` : null;
        })
        .filter(Boolean);
      if (cPts.length >= 3) {
        parts.push(`<polyline points="${cPts.join(' ')}" fill="none" stroke="var(--c-text)" stroke-width="2" stroke-linejoin="round"/>`);
      }
    }

    // 历史 OHLC 蜡烛（前置淡化 opacity 0.35，活跃窗口 opacity 1；涨红跌绿）
    const barPx = (plotW * histFrac) / (Math.max(1e-6, vU1 - vU0) * Math.max(1, nHist));
    const candleW = Math.max(2, Math.min(14, barPx * 0.62));
    for (let i = 0; i < nHist; i++) {
      const b = allBars[i];
      const cx = xHist(i);
      const isUp = b.close >= b.open;
      const col = isUp ? 'var(--c-up)' : 'var(--c-down)';
      const op = i < ctxBars.length ? '0.34' : '0.96';
      const yH = yOf(b.high);
      const yL = yOf(b.low);
      const yO = yOf(b.open);
      const yC = yOf(b.close);
      const bodyTop = Math.min(yO, yC);
      const bodyH = Math.max(1.2, Math.abs(yO - yC));
      parts.push(`<line x1="${cx.toFixed(1)}" y1="${yH.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yL.toFixed(1)}" stroke="${col}" stroke-opacity="${op}" stroke-width="1.1"/>`);
      parts.push(`<rect x="${(cx - candleW / 2).toFixed(1)}" y="${bodyTop.toFixed(1)}" width="${candleW.toFixed(1)}" height="${bodyH.toFixed(1)}" rx="1" fill="${col}" fill-opacity="${op}"/>`);
    }

    // 形态拐点空心圆 + 拐点角色与价格标注（如 左肩 $647.05 / 头部 $606.23 / 右肩 $626.34）
    if (pat && pat.type !== 'none' && Array.isArray(pat.pivots)) {
      for (const pv of pat.pivots) {
        const idx = dateIdxMap.get(pv.date);
        if (idx == null) continue;
        const px = xHist(idx);
        const py = yOf(pv.price);
        parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="4" fill="var(--c-bg)" stroke="var(--c-text)" stroke-width="2"/>`);
        if (pv.tag) {
          const dy = pv.kind === 'L' ? 14 : -9;
          const lbl = `${pv.tag} ${fmtPrice(pv.price, data.currency)}`;
          parts.push(`<text x="${px.toFixed(1)}" y="${(py + dy).toFixed(1)}" fill="var(--c-text)" font-size="${compact ? 9.5 : 10.5}" font-weight="600" text-anchor="middle">${escapeHtml(lbl)}</text>`);
        }
      }
    }

    // 未来虚线走势（P25-P75 置信扇形带 + 向上/中枢/向下三虚线 + 形态理论走势虚线）
    const rightLabels = [];
    if (paths && nFut > 0) {
      const deg = !!fc.degraded;
      const lineOp = deg ? '0.72' : '1';
      const bandPts = [];
      for (let h = 0; h <= nFut; h++) bandPts.push(`${xFut(h).toFixed(1)},${yOf(paths.bandHigh[h]).toFixed(1)}`);
      for (let h = nFut; h >= 0; h--) bandPts.push(`${xFut(h).toFixed(1)},${yOf(paths.bandLow[h]).toFixed(1)}`);
      parts.push(`<polygon points="${bandPts.join(' ')}" fill="var(--c-accent)" fill-opacity="${deg ? '0.10' : '0.15'}"/>`);

      const mkPoly = (arr) => arr.map((v, h) => `${xFut(h).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');
      parts.push(`<polyline points="${mkPoly(paths.up)}" fill="none" stroke="var(--c-up)" stroke-opacity="${lineOp}" stroke-width="1.8" stroke-dasharray="5 4"/>`);
      parts.push(`<polyline points="${mkPoly(paths.mid)}" fill="none" stroke="var(--c-accent)" stroke-opacity="${lineOp}" stroke-width="2" stroke-dasharray="3 3"/>`);
      parts.push(`<polyline points="${mkPoly(paths.down)}" fill="none" stroke="var(--c-down)" stroke-opacity="${lineOp}" stroke-width="1.8" stroke-dasharray="5 4"/>`);

      // 形态理论走势虚线（如头肩底突破后的理论延伸虚线）
      if (pat && pat.type !== 'none' && Number.isFinite(pat.projectionTarget)) {
        const tgt = Math.max(minP, Math.min(maxP, pat.projectionTarget));
        const midX = xFut(Math.max(1, Math.round(nFut * 0.4)));
        const midP = pat.status === 'forming' && Number.isFinite(pat.necklineNow)
          ? Math.max(minP, Math.min(maxP, pat.necklineNow))
          : (data.spot + tgt) / 2;
        const patPts = `${xNow.toFixed(1)},${yOf(data.spot).toFixed(1)} ${midX.toFixed(1)},${yOf(midP).toFixed(1)} ${xFut(nFut).toFixed(1)},${yOf(tgt).toFixed(1)}`;
        parts.push(`<polyline points="${patPts}" fill="none" stroke="var(--c-warn)" stroke-width="2.1" stroke-dasharray="6 4"/>`);
        parts.push(`<circle cx="${xFut(nFut).toFixed(1)}" cy="${yOf(tgt).toFixed(1)}" r="3.2" fill="var(--c-warn)"/>`);
        if (uVisible(1)) rightLabels.push({ rawY: yOf(tgt), text: `${compact ? '目标' : '形态目标'} ${fmtPrice(pat.projectionTarget, data.currency)}`, color: 'var(--c-warn)', priority: 3 });
      }

      const endUp = paths.up[nFut];
      const endMid = paths.mid[nFut];
      const endDn = paths.down[nFut];
      if (uVisible(1)) {
        rightLabels.push({ rawY: yOf(endUp), text: `上 ${fmtPrice(endUp, data.currency)}`, color: 'var(--c-up)', priority: 4 });
        rightLabels.push({ rawY: yOf(endMid), text: `中 ${fmtPrice(endMid, data.currency)}`, color: 'var(--c-accent)', priority: 5 });
        rightLabels.push({ rawY: yOf(endDn), text: `下 ${fmtPrice(endDn, data.currency)}`, color: 'var(--c-down)', priority: 4 });
      }
    }

    // 关键水平参考虚线（压力 / 0.618 / 支撑 / 失效 / 溢价天花板）
    const lineStart = mL;
    const lineEnd = mL + plotW;
    const styleOf = (key) => {
      if (key === 'neckline') return { color: 'var(--c-text)', dash: '4 3', prio: 1, tag: '颈线' };
      if (key === 'fib618') return { color: 'var(--c-warn)', dash: '4 2', prio: 1, tag: '0.618' };
      if (key === 'resistance') return { color: 'var(--c-down)', dash: '4 4', prio: 2, tag: '压力' };
      if (key === 'support') return { color: 'var(--c-up)', dash: '4 4', prio: 2, tag: '支撑' };
      if (key === 'invalidation') return { color: 'var(--c-warn)', dash: '2 3', prio: 5, tag: '失效' };
      return { color: 'var(--c-muted)', dash: '3 4', prio: 6, tag: '目标' };
    };

    for (const lv of lvItems) {
      if (lv.key === 'fib618') continue;
      if (!Number.isFinite(lv.price)) continue;
      const st = styleOf(lv.key);
      if (lv.price < minP || lv.price > maxP) continue; // 超出 y 轴范围的理论量度值只在底部表显示
      const ly = yOf(lv.price);
      parts.push(`<line x1="${lineStart.toFixed(1)}" y1="${ly.toFixed(1)}" x2="${lineEnd.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="${st.color}" stroke-opacity="0.72" stroke-width="${lv.key === 'fib618' ? 1.5 : 1.1}" stroke-dasharray="${st.dash}"/>`);
      rightLabels.push({
        rawY: ly,
        text: compact ? fmtPrice(lv.price, data.currency) : `${st.tag} ${fmtPrice(lv.price, data.currency)}`,
        color: st.color,
        priority: st.prio,
      });
    }
    for (const fib of fibEntries(data.levels)) {
      if (fib.price < minP || fib.price > maxP) continue;
      const ly = yOf(fib.price);
      parts.push(`<line x1="${lineStart.toFixed(1)}" y1="${ly.toFixed(1)}" x2="${lineEnd.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="var(--c-warn)" stroke-opacity="0.78" stroke-width="${fib.key ? 1.5 : 1}" stroke-dasharray="${fib.key ? '4 2' : '3 3'}"/>`);
      rightLabels.push({
        rawY: ly,
        text: `${fib.ratio} ${fmtPrice(fib.price, data.currency)}`,
        color: 'var(--c-fib-ink)',
        priority: fib.key ? 1 : 3,
        chip: true,
      });
    }

    // ETF 溢价天花板警示线
    if (data.premiumOverlay && Number.isFinite(data.premiumOverlay.ceilingPrice)) {
      const cp = data.premiumOverlay.ceilingPrice;
      if (cp >= minP && cp <= maxP) {
        const ly = yOf(cp);
        parts.push(`<line x1="${lineStart.toFixed(1)}" y1="${ly.toFixed(1)}" x2="${lineEnd.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="var(--c-up)" stroke-opacity="0.85" stroke-width="1.3" stroke-dasharray="2 2"/>`);
        rightLabels.push({
          rawY: ly,
          text: compact ? `顶${data.premiumOverlay.ceiling}%` : `溢价顶 ${fmtPrice(cp, data.currency)}`,
          color: 'var(--c-up)',
          priority: 3,
        });
      }
    }

    // 当前价水平参考线 + 末点高亮圆点 + 最高优先级右侧标签（priority=0，永不被挤掉）
    const spotY = yOf(data.spot);
    const spotInPlot = Number.isFinite(spotY) && spotY >= mT && spotY <= mT + plotH;
    if (spotInPlot) {
      parts.push(`<line x1="${mL}" y1="${spotY.toFixed(1)}" x2="${(mL + plotW).toFixed(1)}" y2="${spotY.toFixed(1)}" stroke="var(--c-accent)" stroke-opacity="0.7" stroke-dasharray="2 3" stroke-width="1.2"/>`);
      if (uVisible(histU(nHist - 1))) {
        parts.push(`<circle cx="${xHist(nHist - 1).toFixed(1)}" cy="${spotY.toFixed(1)}" r="3.6" fill="var(--c-accent)" stroke="var(--c-bg)" stroke-width="1.5"/>`);
      }
      rightLabels.push({
        rawY: spotY,
        text: compact ? `现 ${fmtPrice(data.spot, data.currency)}` : `当前价 ${fmtPrice(data.spot, data.currency)}`,
        color: 'var(--c-accent)',
        priority: 0,
      });
    }

    parts.push('</g>');

    // 右侧标签防重叠绘制（仅显示当前纵轴可见范围内的标签）
    const visibleLabels = rightLabels.filter((lb) => Number.isFinite(lb.rawY) && lb.rawY >= mT - 1 && lb.rawY <= mT + plotH + 1);
    layoutRightLabels(visibleLabels, mT + 8, mT + plotH - 6, 15);
    pushRightLabels(parts, visibleLabels, { lineEnd, W, compact });

    // 动态时间轴：按可见区间选刻度、当前 K 线边界优先保留、未来区显示 +h 日
    const sharedUnit = unit;
    const axisY = mT + plotH;
    const tickY = axisY + 17;
    const maxTicks = Math.max(2, Math.min(9, Math.floor(plotW / (compact ? 54 : 68))));
    const tickCands = [];
    const histVisible = [];
    for (let i = 0; i < nHist; i++) {
      if (uVisible(histU(i))) histVisible.push(i);
    }
    if (histVisible.length) {
      const first = histVisible[0];
      const last = histVisible[histVisible.length - 1];
      const step = Math.max(1, Math.ceil((last - first + 1) / Math.max(1, maxTicks - 1)));
      const chosen = new Set();
      for (let i = first; i <= last; i += step) chosen.add(i);
      chosen.add(last);
      for (const i of chosen) {
        tickCands.push({ x: xHist(i), label: (allBars[i].date || '').slice(5), kind: 'hist', priority: 4 });
      }
    }
    if (uNow >= vU0 - 1e-6 && uNow <= vU1 + 1e-6) {
      const endDate = (actBars[actBars.length - 1]?.date || allBars[nHist - 1]?.date || '').slice(5);
      tickCands.push({ x: xNow, label: endDate, kind: 'now', priority: 0 });
    }
    if (nFut > 0) {
      const hVis = [];
      for (let h = 1; h <= nFut; h++) {
        if (uVisible(futU(h))) hVis.push(h);
      }
      if (hVis.length) {
        const stepF = Math.max(1, Math.ceil(hVis.length / Math.max(1, Math.min(3, maxTicks))));
        const chosenF = new Set();
        for (let k = 0; k < hVis.length; k += stepF) chosenF.add(hVis[k]);
        chosenF.add(hVis[hVis.length - 1]);
        for (const h of chosenF) {
          tickCands.push({ x: xFut(h), label: `+${h}${sharedUnit}`, kind: 'fut', priority: 3 });
        }
      }
    }
    tickCands.sort((a, b) => a.priority - b.priority || a.x - b.x);
    const minLabelGap = compact ? 42 : 58;
    const tickAccepted = [];
    for (const c of tickCands) {
      if (!Number.isFinite(c.x) || c.x < mL - 0.5 || c.x > mL + plotW + 0.5) continue;
      if (tickAccepted.some((a) => Math.abs(a.x - c.x) < minLabelGap)) continue;
      tickAccepted.push(c);
    }
    tickAccepted.sort((a, b) => a.x - b.x);
    parts.push(`<line x1="${mL}" y1="${axisY}" x2="${(mL + plotW).toFixed(1)}" y2="${axisY}" stroke="var(--c-border)" stroke-opacity="0.65" stroke-width="1"/>`);
    for (const tk of tickAccepted) {
      if (tk.kind !== 'now') {
        parts.push(`<line x1="${tk.x.toFixed(1)}" y1="${mT}" x2="${tk.x.toFixed(1)}" y2="${axisY}" stroke="var(--c-border)" stroke-opacity="0.16" stroke-width="1"/>`);
      }
      parts.push(`<line x1="${tk.x.toFixed(1)}" y1="${axisY}" x2="${tk.x.toFixed(1)}" y2="${(axisY + 4).toFixed(1)}" stroke="var(--c-muted)" stroke-opacity="0.7" stroke-width="1"/>`);
      const fill = tk.kind === 'now' ? 'var(--c-text)' : tk.kind === 'fut' ? 'var(--c-accent)' : 'var(--c-muted)';
      const weight = tk.kind === 'now' ? ' font-weight="600"' : '';
      let anchor = 'middle';
      let tx = tk.x;
      if (tk.x < mL + 24) { anchor = 'start'; tx = mL; }
      else if (tk.x > mL + plotW - 24) { anchor = 'end'; tx = mL + plotW; }
      parts.push(`<text x="${tx.toFixed(1)}" y="${tickY}" fill="${fill}" font-size="${compact ? 10 : 10.5}"${weight} text-anchor="${anchor}">${escapeHtml(tk.label)}</text>`);
    }

    // 桌面端同步溢价率副图带（与主图共享 X 轴与竖向十字准星，不压缩主图）
    const premByDate = new Map();
    if (data.premiumSub && Array.isArray(data.premiumSub.history)) {
      for (const p of data.premiumSub.history) premByDate.set(p.d, p);
    }
    if (hasPremSub) {
      const pSub = data.premiumSub;
      const pCor = pSub.corridor || {};
      const pFut = data.premiumJoint && data.premiumJoint.paths;
      let pMin = Infinity;
      let pMax = -Infinity;
      const extP = (v) => { if (Number.isFinite(v)) { if (v < pMin) pMin = v; if (v > pMax) pMax = v; } };
      for (const b of allBars) {
        const pr = premByDate.get(b.date);
        if (pr) extP(pr.prem);
      }
      if (pFut) {
        for (const v of (pFut.premLow || [])) extP(v);
        for (const v of (pFut.premHigh || [])) extP(v);
        for (const v of (pFut.premMid || [])) extP(v);
      }
      if (Number.isFinite(pCor.ceiling)) extP(pCor.ceiling);
      if (Number.isFinite(pCor.median)) extP(pCor.median);
      if (!Number.isFinite(pMin) || pMin >= pMax) { pMin = 0; pMax = 25; }
      const pPad = Math.max((pMax - pMin) * 0.14, 1.0);
      pMin -= pPad;
      pMax += pPad;
      const yPrem = (v) => subTop + ((pMax - v) / Math.max(pMax - pMin, 1e-6)) * subH;

      parts.push(`<line x1="${mL}" y1="${subTop - 1}" x2="${(mL + plotW).toFixed(1)}" y2="${subTop - 1}" stroke="var(--c-border)" stroke-opacity="0.55" stroke-width="1"/>`);
      parts.push(`<text x="${mL + 4}" y="${subTop + 11}" fill="var(--c-muted)" font-size="9.5" font-weight="600">同步溢价率副图（% · 走廊天花板/中枢 + 未来溢价推演）</text>`);
      for (const v of [pMax - pPad * 0.5, (pMax + pMin) / 2, pMin + pPad * 0.5]) {
        const py = yPrem(v);
        parts.push(`<line x1="${mL}" y1="${py.toFixed(1)}" x2="${(mL + plotW).toFixed(1)}" y2="${py.toFixed(1)}" stroke="var(--c-border)" stroke-opacity="0.22" stroke-width="1"/>`);
        parts.push(`<text x="${(mL - 5).toFixed(1)}" y="${(py + 3).toFixed(1)}" fill="var(--c-muted)" font-size="9" text-anchor="end">${v.toFixed(1)}%</text>`);
      }
      if (Number.isFinite(pCor.ceiling) && pCor.ceiling >= pMin && pCor.ceiling <= pMax) {
        const cy = yPrem(pCor.ceiling);
        parts.push(`<line x1="${mL}" y1="${cy.toFixed(1)}" x2="${(mL + plotW).toFixed(1)}" y2="${cy.toFixed(1)}" stroke="var(--c-up)" stroke-opacity="0.65" stroke-dasharray="3 3" stroke-width="1"/>`);
        parts.push(`<text x="${(mL + plotW + 4).toFixed(1)}" y="${(cy + 3).toFixed(1)}" fill="var(--c-up)" font-size="9.5">顶 ${pCor.ceiling}%</text>`);
      }
      if (Number.isFinite(pCor.median) && pCor.median >= pMin && pCor.median <= pMax) {
        const my = yPrem(pCor.median);
        parts.push(`<line x1="${mL}" y1="${my.toFixed(1)}" x2="${(mL + plotW).toFixed(1)}" y2="${my.toFixed(1)}" stroke="var(--c-down)" stroke-opacity="0.6" stroke-dasharray="3 3" stroke-width="1"/>`);
        parts.push(`<text x="${(mL + plotW + 4).toFixed(1)}" y="${(my + 3).toFixed(1)}" fill="var(--c-down)" font-size="9.5">枢 ${Number(pCor.median).toFixed(1)}%</text>`);
      }
      const histPts = [];
      const emaPts = [];
      for (let i = 0; i < nHist; i++) {
        const pr = premByDate.get(allBars[i].date);
        if (!pr) continue;
        const x = xHist(i);
        if (x < mL - 2 || x > mL + plotW + 2) continue;
        histPts.push(`${x.toFixed(1)},${yPrem(pr.prem).toFixed(1)}`);
        if (Number.isFinite(pr.ema3)) emaPts.push(`${x.toFixed(1)},${yPrem(pr.ema3).toFixed(1)}`);
      }
      if (histPts.length >= 2) {
        parts.push(`<polyline points="${histPts.join(' ')}" fill="none" stroke="var(--c-accent)" stroke-width="1.35" stroke-opacity="0.85"/>`);
      }
      if (emaPts.length >= 2) {
        parts.push(`<polyline points="${emaPts.join(' ')}" fill="none" stroke="var(--c-warn)" stroke-width="1.5"/>`);
      }
      if (pFut && nFut > 0 && Array.isArray(pFut.premMid)) {
        const bPts = [];
        for (let h = 0; h <= nFut; h++) bPts.push(`${xFut(h).toFixed(1)},${yPrem(pFut.premHigh[h]).toFixed(1)}`);
        for (let h = nFut; h >= 0; h--) bPts.push(`${xFut(h).toFixed(1)},${yPrem(pFut.premLow[h]).toFixed(1)}`);
        parts.push(`<polygon points="${bPts.join(' ')}" fill="var(--c-warn)" fill-opacity="0.14"/>`);
        const fPts = pFut.premMid.map((v, h) => `${xFut(h).toFixed(1)},${yPrem(v).toFixed(1)}`).join(' ');
        parts.push(`<polyline points="${fPts}" fill="none" stroke="var(--c-warn)" stroke-width="1.8" stroke-dasharray="4 3"/>`);
        const lastP = pFut.premMid[nFut];
        if (uVisible(1)) {
          parts.push(`<text x="${(mL + plotW + 4).toFixed(1)}" y="${(yPrem(lastP) + 3).toFixed(1)}" fill="var(--c-warn)" font-size="9.5" font-weight="700">预 ${lastP.toFixed(1)}%</text>`);
        }
      }
    }

    // 悬停准星、高亮点与命中热区（与 15m 共用 hoverLayerSvg / bindAnalogHover）
    const totalHoverH = hasPremSub ? (plotH + subGap + subH) : plotH;
    parts.push(hoverLayerSvg(mL, mT, plotW, totalHoverH));
    parts.push('</svg>');
    stage.innerHTML = parts.join('');

    box._kaGeom = { W, H, mL, mT, plotW, plotH: totalHoverH };
    bindAnalogHover(box, {
      W, H, mL, mT, plotW, plotH: totalHoverH,
      resolve(px) {
        const u = clampNum(vU0 + ((px - mL) / Math.max(plotW, 1)) * (vU1 - vU0), 0, 1);
        if (u <= uNow || !paths || !nFut) {
          const idx = Math.max(0, Math.min(nHist - 1, Math.floor((u / Math.max(histFrac, 1e-6)) * nHist)));
          const b = allBars[idx];
          if (!b) return null;
          const chg = b.open > 0 ? ((b.close / b.open) - 1) * 100 : 0;
          const amp = b.low > 0 ? ((b.high / b.low) - 1) * 100 : null;
          const pr = premByDate.get(b.date);
          const html = `<div class="ka-tt-title">${escapeHtml(b.date)}</div>`
            + `<div class="ka-tt-row"><span>开/收</span><b>${fmtPrice(b.open, data.currency)} / ${fmtPrice(b.close, data.currency)}</b></div>`
            + `<div class="ka-tt-row"><span>高/低</span><span>${fmtPrice(b.high, data.currency)} / ${fmtPrice(b.low, data.currency)}</span></div>`
            + `<div class="ka-tt-row"><span>日内</span><span class="${toneCls(chg)}">${fmtPct(chg)}</span></div>`
            + (amp != null ? `<div class="ka-tt-row"><span>振幅</span><span>${amp.toFixed(2)}%</span></div>` : '')
            + (pr ? `<div class="ka-tt-row"><span>动态溢价</span><b class="ka-warn">${pr.prem.toFixed(2)}%</b></div>` : '');
          return { snapX: xHist(idx), dotY: yOf(b.close), yLabel: fmtPrice(b.close, data.currency), xLabel: b.date.length >= 10 ? b.date.slice(5) : b.date, html };
        }
        const h = Math.max(1, Math.min(nFut, Math.round(((u - histFrac) / Math.max(futFrac, 1e-6)) * nFut)));
        const up = paths.up[h];
        const mid = paths.mid[h];
        const dn = paths.down[h];
        const bandLo = Array.isArray(paths.bandLow) ? paths.bandLow[h] : null;
        const bandHi = Array.isArray(paths.bandHigh) ? paths.bandHigh[h] : null;
        const pMid = jointPaths && Array.isArray(jointPaths.premMid) ? jointPaths.premMid[h] : null;
        const pDiff = (pMid != null && data.premiumJoint) ? (pMid - data.premiumJoint.currentPrem) : null;
        const html = `<div class="ka-tt-title">未来 +${h} ${sharedUnit}${jointPaths ? '联合推演' : '推演'}</div>`
          + `<div class="ka-tt-row"><span>向上情景</span><b class="ka-up">${fmtPrice(up, data.currency)} (${fmtPct((up / data.spot - 1) * 100)})</b></div>`
          + `<div class="ka-tt-row"><span>中枢 P50</span><b class="ka-accent">${fmtPrice(mid, data.currency)} (${fmtPct((mid / data.spot - 1) * 100)})</b></div>`
          + `<div class="ka-tt-row"><span>向下情景</span><b class="ka-down">${fmtPrice(dn, data.currency)} (${fmtPct((dn / data.spot - 1) * 100)})</b></div>`
          + (bandLo != null && bandHi != null
            ? `<div class="ka-tt-row"><span>P25–P75</span><span>${fmtPrice(bandLo, data.currency)} ~ ${fmtPrice(bandHi, data.currency)}</span></div>`
            : '')
          + (pMid != null
            ? `<div class="ka-tt-row"><span>预测溢价</span><b class="${toneCls(pDiff)}">${pMid.toFixed(2)}% (${pDiff >= 0 ? '+' : ''}${pDiff.toFixed(2)}pp)</b></div>`
            : '');
        return { snapX: xFut(h), dotY: yOf(mid), yLabel: fmtPrice(mid, data.currency), xLabel: `+${h}${sharedUnit}`, html };
      },
    });

    if (CZ) {
      CZ.bind(box, {
        controls: host.querySelector('.ka-zoom-tools') || box,
        hitSelector: '.ka-hit',
        baseKey,
        minPoints,
        maxZoom,
        getTotal: () => total,
        getFrac: (clientX) => {
          const g = box._kaGeom;
          const svgEl = box.querySelector('svg');
          if (!g || !svgEl) return 0.5;
          const r = svgEl.getBoundingClientRect();
          if (!(r.width > 0)) return 0.5;
          const px = ((clientX - r.left) / r.width) * g.W;
          return clampNum((px - g.mL) / Math.max(g.plotW, 1), 0, 1);
        },
        getPlotPx: () => {
          const g = box._kaGeom;
          const svgEl = box.querySelector('svg');
          if (!g || !svgEl) return 1;
          const r = svgEl.getBoundingClientRect();
          return Math.max(1, r.width > 0 ? g.plotW * (r.width / g.W) : g.plotW);
        },
        onChange: () => renderDailySvg(host, data, { targetH: H }),
      });
      CZ.sync(box);
    }
    if (TB && typeof TB.sync === 'function') {
      const brushEl = host.querySelector('.ka-timeline');
      if (brushEl) {
        const dates = allBars.map((b) => (b.date || '').slice(5));
        for (let h = 1; h <= nFut; h++) dates.push(`+${h}${sharedUnit}`);
        TB.sync(box, brushEl, {
          dates,
          minPoints,
          maxZoom,
          baseKey,
          onChange: () => renderDailySvg(host, data, { targetH: H }),
        });
      }
    }
  }

  function renderDailyCard(host, data, state, onControlChange) {
    const pat = data.pattern || {};
    const fc = data.forecast || {};
    const st = fc.stats || {};
    const cal = data.calibration || null;
    const isEtf = state.kind === 'etf';
    const unit = state.freq && state.freq !== '1d' ? '根' : '日';
    const freqLabels = { '1d': '日K', '15m': '15分', '30m': '30分', '60m': '1小时' };
    const badgeCls = pat.status === 'breakout_up' ? 'is-up' : pat.status === 'breakout_down' ? 'is-down' : pat.status === 'apex_near' ? 'is-warn' : '';
    const statusLabel = pat.statusLabel || '观察中';
    const patTone = biasToneClass(pat.bias);

    const codeSeg = isEtf ? `
      <div class="ka-seg" data-group="code">
        <span class="ka-seg-lbl">标的</span>
        ${[['513300', '513300 华夏'], ['513100', '513100 国泰'], ['159509', '159509 纳科']].map(([c, lb]) => (
          `<button type="button" class="ka-btn${state.code === c ? ' active' : ''}" data-code="${c}">${lb}</button>`
        )).join('')}
      </div>` : '';

    const freqSeg = `
      <div class="ka-seg" data-group="freq">
        <span class="ka-seg-lbl">周期</span>
        ${[['1d', '日K'], ['15m', '15分'], ['30m', '30分'], ['60m', '1小时']].map(([f, lb]) => (
          `<button type="button" class="ka-btn${state.freq === f ? ' active' : ''}" data-freq="${f}">${lb}</button>`
        )).join('')}
      </div>`;

    const winSeg = `
      <div class="ka-seg" data-group="window">
        <span class="ka-seg-lbl">窗口</span>
        ${[20, 30, 45].map((w) => `<button type="button" class="ka-btn${state.window === w ? ' active' : ''}" data-window="${w}">${w}${unit}</button>`).join('')}
      </div>`;

    const horSeg = `
      <div class="ka-seg" data-group="horizon">
        <span class="ka-seg-lbl">推演</span>
        ${[5, 10, 15, 20].map((h) => `<button type="button" class="ka-btn${state.horizon === h ? ' active' : ''}" data-horizon="${h}">${h}${unit}</button>`).join('')}
      </div>`;

    const premToggleSeg = (isEtf && state.freq === '1d') ? `
      <div class="ka-seg" data-group="prem">
        <button type="button" class="ka-btn ka-prem-toggle${state.withPremium ? ' active' : ''}" data-prem-toggle="1" title="方案α正交分解：母标资产趋势 × 溢价回归修正，并显示同步溢价副图">${state.withPremium ? '✓ 叠加溢价' : '+ 叠加溢价'}</button>
      </div>` : '';

    const pj = data.premiumJoint || null;
    const jointBarHtml = pj ? `
      <div class="ka-joint-bar is-${escapeHtml(pj.resonance?.tone || 'neutral')}">
        <span class="ka-joint-pill is-${escapeHtml(pj.resonance?.tone || 'neutral')}">${escapeHtml(pj.resonance?.label || '溢价叠加')}</span>
        <span class="ka-joint-formula"><b>${escapeHtml(pj.formulaText)}</b> · 溢价 ${pj.currentPrem}% → 预判 ${pj.predEndPrem}%（${pj.premDeltaPp >= 0 ? '+' : ''}${pj.premDeltaPp}pp）</span>
      </div>` : '';

    const edgeStr = st.edgePp != null ? `${st.edgePp >= 0 ? '+' : ''}${st.edgePp}pp` : '—';
    const notes = [];
    if (fc.degraded && fc.degradedReason) notes.push(fc.degradedReason);
    for (const n of (fc.notes || [])) notes.push(n);

    const levelsHtml = ((data.levels && data.levels.items) || []).map((lv) => `
      <div class="ka-level-row">
        <div class="ka-level-left">
          <span class="ka-level-name${lv.key === 'fib618' ? ' ka-warn' : ''}">${escapeHtml(lv.label)}</span>
          <span class="ka-level-src">${escapeHtml(lv.source || '')}</span>
        </div>
        <div class="ka-level-right">
          <span class="ka-level-pct ${toneCls(lv.pct)}">${fmtPct(lv.pct)}</span>
          <span class="ka-level-price">${fmtPrice(lv.price, data.currency)}</span>
        </div>
      </div>
    `).join('');

    const analogs = fc.analogs || [];
    const analogsHtml = analogs.length ? `
      <details class="ka-analogs-fold" open>
        <summary>▾ Top-${analogs.length} 历史最相似片段对照（${freqLabels[state.freq] || '日K'}样本池 ${data.samplePoolSize} ${unit} · 涨 ${st.upCount ?? 0} / 跌 ${st.downCount ?? 0}）</summary>
        <div class="ka-table-wrap">
          <table class="ka-table">
            <thead>
              <tr><th>#</th><th>历史区间</th><th>综合分</th><th>去趋势r</th><th>同体制</th><th>后5${unit}</th><th>后10${unit}</th><th>后${data.horizon}${unit}</th><th>最大回撤</th></tr>
            </thead>
            <tbody>
              ${analogs.map((a) => `
                <tr>
                  <td>${a.rank}</td>
                  <td>${escapeHtml(a.start)} ~ ${escapeHtml(a.end)}</td>
                  <td>${a.score}</td>
                  <td>${a.rDetr}</td>
                  <td>${a.sameRegime ? '✓' : '跨'}</td>
                  <td class="${toneCls(a.ret5)}">${fmtPct(a.ret5)}</td>
                  <td class="${toneCls(a.ret10)}">${fmtPct(a.ret10)}</td>
                  <td class="${toneCls(a.retH)}"><b>${fmtPct(a.retH)}</b></td>
                  <td class="ka-down">${fmtPct(a.maxDd)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </details>
    ` : '';

    const vd = data.verdict || (() => {
      const redP = Number.isFinite(st.upProbPct) ? Number(st.upProbPct) : 50;
      const grnP = Number(Math.max(0, 100 - redP).toFixed(1));
      const p50 = Number.isFinite(st.p50Pct) ? Number(st.p50Pct) : 0;
      const patLean = pat.bias === 'bullish' ? 18 : pat.bias === 'bearish' ? -18 : 0;
      const sc = (redP - 50) * 1.4 + Math.max(-25, Math.min(25, p50 * 6)) + patLean;
      const isRed = sc >= 0;
      const strong = Math.abs(sc) >= 12;
      return {
        call: strong ? (isRed ? 'red' : 'green') : (isRed ? 'tilt_red' : 'tilt_green'),
        tone: isRed ? 'up' : 'down',
        confidence: Math.abs(sc) >= 30 ? '高' : strong ? '中' : '低',
        badge: strong ? (isRed ? '预判偏红 ▲（看涨）' : '预判偏绿 ▼（看跌）') : (isRed ? '震荡略偏红 ▲' : '震荡略偏绿 ▼'),
        shortBadge: strong ? (isRed ? '预判偏红 ▲' : '预判偏绿 ▼') : (isRed ? '略偏红 ▲' : '略偏绿 ▼'),
        redProbPct: redP,
        greenProbPct: grnP,
        p50Pct: p50,
        horizonLabel: `未来${data.horizon}${unit}`,
        next1: {
          tone: p50 >= 0 ? 'up' : 'down',
          label: p50 >= 0 ? '偏收红 ▲' : '偏收绿 ▼',
          midPct: Number((p50 / Math.max(1, data.horizon || DEFAULT_HORIZON)).toFixed(2)),
        },
        summary: `综合形态与相似K中枢 ${fmtPct(p50)}（红涨 ${redP}% / 绿跌 ${grnP}%），接下来 ${data.horizon}${unit} ${strong ? (isRed ? '预判偏红 ▲（看涨）' : '预判偏绿 ▼（看跌）') : (isRed ? '震荡略偏红 ▲' : '震荡略偏绿 ▼')}。`,
      };
    })();
    const vdTone = vd.tone === 'down' ? 'down' : 'up';
    const heroMeta = [
      `<span class="ka-hero-price">当前价 <b>${fmtPrice(data.spot, data.currency)}</b></span>`,
      fc.regimeLabel ? `<span>${escapeHtml(fc.regimeLabel)}</span>` : '',
      data.adjust ? `<span>口径 ${escapeHtml(data.adjust)}</span>` : '',
      data.premiumOverlay ? `<span>实时溢价 ${data.premiumOverlay.premiumPct ?? '--'}%（天花板 ${data.premiumOverlay.ceiling}%）</span>` : '',
    ].filter(Boolean).join('');
    const heroRows = `
      <div class="ka-kv">
        <span class="ka-kv-label">红涨 / 绿跌概率</span>
        <span class="ka-kv-right ka-kv-prob" title="A股口径：红涨绿跌">
          <em class="ka-up">红涨 ${vd.redProbPct}%</em>
          <span class="ka-rg-meter"><i class="ka-rg-red" style="width:${Math.max(4, Math.min(96, vd.redProbPct))}%"></i><i class="ka-rg-green" style="width:${Math.max(4, Math.min(96, vd.greenProbPct))}%"></i></span>
          <em class="ka-down">绿跌 ${vd.greenProbPct}%</em>
        </span>
      </div>
      <div class="ka-kv">
        <span class="ka-kv-label">${data.horizon}${unit}中枢 · 区间（P25–P75）</span>
        <span class="ka-kv-right">
          <b class="${toneCls(st.p50Pct)}">${fmtPct(st.p50Pct)}</b>
          <em class="ka-muted">${fmtPct(st.p25Pct)} ~ ${fmtPct(st.p75Pct)}</em>
        </span>
      </div>
      <div class="ka-kv">
        <span class="ka-kv-label">历史样本 · 上涨概率</span>
        <span class="ka-kv-right">
          <b>${fc.hits ?? 0} 个<span class="ka-kv-sub">ESS ${fc.ess ?? 0}</span></b>
          <em class="${toneCls(st.edgePp)}">${st.upProbPct ?? '--'}%</em>
          <em class="ka-muted">基准 ${st.baseRate ?? '--'}% · 超额 ${edgeStr}</em>
        </span>
      </div>`;
    const heroFoot = `
      <span>下一${unit} <b class="${vd.next1.tone === 'up' ? 'ka-up' : 'ka-down'}">${escapeHtml(vd.next1.label)}</b>（${fmtPct(vd.next1.midPct)}）</span>
      <span>置信度 <b>${escapeHtml(vd.confidence)}</b></span>
      ${cal ? `<span>Walk-Forward 覆盖率 <b>${cal.coveragePct}%</b> · 命中 <b>${cal.hitPct}%</b>（基准 ${cal.baseHitPct}%）· MAE 比 <b>${cal.maeRatio}</b>${cal.weak ? ' <span class="ka-pill-warn">历史校验偏弱</span>' : ''}</span>` : ''}`;

    disposeChart(host);
    host.innerHTML = `
      <div class="ka-root">
        <div class="ka-pane-top">
          <div class="ka-hero is-${vdTone}">
            <div class="ka-hero-head">
              <div class="ka-hero-head-main">
                <div class="ka-hero-title">${escapeHtml(data.name || data.symbol)} · ${escapeHtml(freqLabels[state.freq] || '日K')} · ${escapeHtml(pat.label || '区间震荡')}</div>
                <div class="ka-hero-sub">
                  <b class="ka-hero-status ${badgeCls}">${escapeHtml(withDirectionArrow(statusLabel))}</b>
                  <span>${escapeHtml(pat.startDate || '')} – ${escapeHtml(pat.endDate || data.asOf || '')}</span>
                </div>
              </div>
              <span class="ka-hero-badge is-${vdTone}" title="${escapeHtml(vd.summary || '')}">${escapeHtml(vd.horizonLabel)} ${escapeHtml(vd.shortBadge)}</span>
            </div>
            <div class="ka-hero-meta">${heroMeta}</div>
            <div class="ka-hero-rows">${heroRows}</div>
            <div class="ka-hero-foot">${heroFoot}</div>
          </div>

          ${jointBarHtml}

          ${notes.length ? `<div class="ka-alert-bar">${notes.map(escapeHtml).join('；')}</div>` : ''}

          <div class="ka-controls">${codeSeg}${freqSeg}${winSeg}${horSeg}${premToggleSeg}</div>

          <div class="ka-legend-row">
            <span class="ka-legend-item"><i class="ka-swatch ka-swatch-up"></i>向上情景虚线</span>
            <span class="ka-legend-item"><i class="ka-swatch ka-swatch-mid"></i>中枢 P50 虚线</span>
            <span class="ka-legend-item"><i class="ka-swatch ka-swatch-down"></i>向下情景虚线</span>
            <span class="ka-legend-item"><i class="ka-swatch ka-swatch-pat"></i>形态理论推演虚线</span>
            <span class="ka-legend-item"><i class="ka-swatch ka-swatch-band"></i>P25–P75 置信带</span>
            <span class="ka-legend-item"><i class="ka-swatch ka-swatch-fib"></i>斐波那契 0.382 / 0.5 / 0.618 / 0.786（扩展 1.272 / 1.618）</span>
          </div>
        </div>

        <div class="ka-chart-toolbar">${zoomToolbarHtml()}</div>
        <div class="ka-chart-box"><div class="ka-stage"></div><div class="ka-tooltip" hidden></div></div>
        <div class="ka-timeline"></div>

        <div class="ka-pattern-explain">
          <div><b>形态图解（${patTone ? `<span class="${patTone}">${escapeHtml(pat.label || '区间震荡')}</span>` : escapeHtml(pat.label || '区间震荡')}）：</b>${explainTextHtml(pat.what || '已扫描 10 类经典技术形态。')}</div>
          ${pat.how ? `<div><b>本次判定依据：</b>${explainTextHtml(pat.how)}</div>` : ''}
          <div class="ka-cand-row">
            <span>已扫描 TV ${pat.scannedTypes || 19} 类形态（头肩底/顶·双/三重顶底·杯柄/倒杯柄·升降楔形·牛/熊旗·三角旗·三类三角·扩散喇叭·通道·矩形）</span>
            ${(pat.candidates || []).map((c) => {
              const chipTone = biasToneClass(c.bias, c.statusLabel);
              return `<span class="ka-cand-chip${chipTone ? ` ${chipTone}` : ''}">${escapeHtml(c.label)} · ${escapeHtml(withDirectionArrow(c.statusLabel))}</span>`;
            }).join('')}
          </div>
        </div>

        <div class="ka-levels-card">${levelsHtml}${fibStripHtml(data.levels, data.currency)}</div>
        ${analogsHtml}

        <div class="ka-foot-note">
          <span>ⓘ 悬停十字准星查看逐日 OHLC 与未来推演情景；滚轮缩放横轴、Shift+滚轮缩放纵轴、拖动平移，底部时间轴可拖动手柄/滑块调整区间；历史相似≠未来必然，仅作多空情景与关键点位参考（A 股涨红跌绿）。</span>
          <span>数据截止 ${escapeHtml(data.asOf || '--')}${data.stale ? ' · 缓存降级' : ''}</span>
        </div>
      </div>
    `;

    renderDailySvg(host, data);
    requestAnimationFrame(syncDualTopHeights);

    host.querySelectorAll('.ka-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.code) state.code = btn.dataset.code;
        if (btn.dataset.freq) state.freq = btn.dataset.freq;
        if (btn.dataset.window) state.window = Number(btn.dataset.window);
        if (btn.dataset.horizon) state.horizon = Number(btn.dataset.horizon);
        if (btn.dataset.premToggle) state.withPremium = !state.withPremium;
        onControlChange();
      });
    });
  }

  /* ==================== V2 每 15 分钟预测 K 图渲染（Phase 2B） ==================== */

  function render15mSvg(host, data, useAnchored) {
    const box = host.querySelector('.ka-chart-box');
    if (!box) return;
    let stage = box.querySelector('.ka-stage');
    if (!stage) {
      box.innerHTML = '<div class="ka-stage"></div><div class="ka-tooltip" hidden></div>';
      stage = box.querySelector('.ka-stage');
    }
    const W = Math.max(300, Math.round(box.clientWidth || 760));
    const compact = W < 560;
    const H = compact ? 270 : 320;
    const mL = 14;
    const mR = compact ? 74 : 108;
    const mT = 18;
    const mB = 28;
    const plotW = W - mL - mR;
    const plotH = H - mT - mB;

    const allSlots = [
      '09:45', '10:00', '10:15', '10:30', '10:45', '11:00', '11:15', '11:30',
      '13:15', '13:30', '13:45', '14:00', '14:15', '14:30', '14:45', '15:00',
    ];
    const slotIdx = new Map(allSlots.map((s, i) => [s, i]));
    const actualMap = new Map((data.slots || []).map((s) => [s.slot, s]));
    const fcList = (useAnchored && data.forecast && data.forecast.anchored)
      ? data.forecast.anchored
      : ((data.forecast && data.forecast.raw) || []);
    const fcMap = new Map(fcList.map((f) => [f.slot, f]));

    let autoMin = Infinity;
    let autoMax = -Infinity;
    const extend = (v) => {
      if (Number.isFinite(v) && v > 0) {
        if (v < autoMin) autoMin = v;
        if (v > autoMax) autoMax = v;
      }
    };
    for (const s of (data.slots || [])) {
      extend(s.low); extend(s.high); extend(s.price);
    }
    for (const f of fcList) {
      extend(f.low); extend(f.high); extend(f.bandLow); extend(f.bandHigh);
    }
    // V2 15:00 收盘区间误差棒
    let v2CloseLo = null;
    let v2CloseHi = null;
    let v2CloseMid = null;
    if (data.v2 && data.v2.available && data.prevClose > 0) {
      if (Number.isFinite(data.v2.closeLowPct)) v2CloseLo = data.prevClose * (1 + data.v2.closeLowPct / 100);
      if (Number.isFinite(data.v2.closeHighPct)) v2CloseHi = data.prevClose * (1 + data.v2.closeHighPct / 100);
      if (Number.isFinite(data.v2.adjClosePct)) v2CloseMid = data.prevClose * (1 + data.v2.adjClosePct / 100);
      extend(v2CloseLo); extend(v2CloseHi);
    }
    if (!Number.isFinite(autoMin)) {
      autoMin = (data.spot || 2) * 0.98;
      autoMax = (data.spot || 2) * 1.02;
    }
    const pad = Math.max((autoMax - autoMin) * 0.12, (data.spot || 2) * 0.004);
    autoMin = Math.max(0.001, autoMin - pad);
    autoMax += pad;

    const CZ = (typeof window !== 'undefined' && window.ChartZoom) || null;
    const TB = (typeof window !== 'undefined' && window.ChartTimeBrush) || null;
    const total = 16;
    const minPoints = Math.max(2, Math.min(total, compact ? 4 : 6));
    const baseKey = `ka-15m:${data.code || ''}:${data.tradeDate || ''}:${data.template || ''}:${useAnchored ? 1 : 0}:${data.prevClose || ''}:${(data.slots || []).length}:${fcList.length}`;
    const zst = CZ ? CZ.state(box) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    if (CZ && CZ.ensureBase(box, baseKey)) zst.yZoom = 1;
    const xv = CZ ? CZ.view(total, zst, minPoints) : { vs: 0, ve: total - 1, zoom: 1 };
    const maxZoom = CZ ? Math.max(1, total / minPoints) : 1;

    let minP = autoMin;
    let maxP = autoMax;
    const yZoom = CZ ? clampNum(Number(zst.yZoom) || 1, 1, CZ.MAX_ZOOM || 8) : 1;
    if (yZoom > 1.001) {
      const mid = (autoMin + autoMax) / 2;
      const half = (autoMax - autoMin) / 2 / yZoom;
      minP = Math.max(0.001, mid - half);
      maxP = mid + half;
    }

    const vU0 = xv.vs / total;
    const vU1 = Math.max(vU0 + 1e-6, (xv.ve + 1) / total);
    const xOfU = (u) => mL + ((u - vU0) / (vU1 - vU0)) * plotW;
    const xOf = (i) => xOfU((i + 0.5) / total);
    const uVisible = (u) => u >= vU0 - 1e-6 && u <= vU1 + 1e-6;
    const yOf = (p) => mT + ((maxP - p) / Math.max(maxP - minP, 1e-6)) * plotH;
    const slotPx = plotW / Math.max(1e-6, (vU1 - vU0) * total);
    const cw = Math.max(2, Math.min(14, slotPx * 0.56));
    const clipId = `ka-clip-m-${++clipSeq}`;

    const parts = [];
    parts.push(`<svg class="ka-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(data.code)} V2 15分钟预测K图">`);
    parts.push(`<defs><clipPath id="${clipId}"><rect x="${mL}" y="${mT}" width="${plotW}" height="${plotH}"/></clipPath></defs>`);
    for (let g = 0; g <= 4; g++) {
      const gy = mT + (plotH * g) / 4;
      parts.push(`<line x1="${mL}" y1="${gy.toFixed(1)}" x2="${(mL + plotW).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="var(--c-border)" stroke-opacity="0.35" stroke-width="1"/>`);
    }
    parts.push(`<g clip-path="url(#${clipId})">`);

    // 停牌槽位灰底（halt12 前 4 槽）
    if (data.template === 'halt12') {
      const hx0 = Math.max(mL, xOfU(0));
      const hx1 = Math.min(mL + plotW, xOfU(4 / total));
      if (hx1 > hx0) {
        parts.push(`<rect x="${hx0.toFixed(1)}" y="${mT}" width="${(hx1 - hx0).toFixed(1)}" height="${plotH}" fill="var(--c-muted)" fill-opacity="0.1"/>`);
        if (uVisible(2.5 / total)) {
          parts.push(`<text x="${clampNum(xOf(2), mL + 30, mL + plotW - 30).toFixed(1)}" y="${(mT + plotH / 2).toFixed(1)}" fill="var(--c-muted)" font-size="11" font-weight="600" text-anchor="middle">09:30–10:30 停牌</text>`);
        }
      }
    }

    // 预测置信带多边形
    if (fcList.length >= 2) {
      const hiPts = [];
      const loPts = [];
      for (const f of fcList) {
        const i = slotIdx.get(f.slot);
        if (i == null) continue;
        hiPts.push(`${xOf(i).toFixed(1)},${yOf(f.bandHigh).toFixed(1)}`);
        loPts.unshift(`${xOf(i).toFixed(1)},${yOf(f.bandLow).toFixed(1)}`);
      }
      if (hiPts.length >= 2) {
        parts.push(`<polygon points="${hiPts.concat(loPts).join(' ')}" fill="var(--c-accent)" fill-opacity="0.14"/>`);
        parts.push(`<polyline points="${hiPts.join(' ')}" fill="none" stroke="var(--c-up)" stroke-width="1.2" stroke-dasharray="4 3"/>`);
        parts.push(`<polyline points="${loPts.slice().reverse().join(' ')}" fill="none" stroke="var(--c-down)" stroke-width="1.2" stroke-dasharray="4 3"/>`);
      }
    }

    // 逐槽绘制实盘 K 线 / 进行中空心点 / 虚线预测蜡烛
    for (let i = 0; i < 16; i++) {
      const s = allSlots[i];
      const cx = xOf(i);
      const act = actualMap.get(s);
      const fc = fcMap.get(s);
      if (act && act.kind === 'actual') {
        const isUp = act.close >= act.open;
        const col = isUp ? 'var(--c-up)' : 'var(--c-down)';
        const top = Math.min(yOf(act.open), yOf(act.close));
        const bh = Math.max(1.5, Math.abs(yOf(act.open) - yOf(act.close)));
        parts.push(`<line x1="${cx.toFixed(1)}" y1="${yOf(act.high).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yOf(act.low).toFixed(1)}" stroke="${col}" stroke-width="1.2"/>`);
        parts.push(`<rect x="${(cx - cw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${cw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1" fill="${col}"/>`);
      } else if (act && act.kind === 'forming' && Number.isFinite(act.price)) {
        parts.push(`<circle cx="${cx.toFixed(1)}" cy="${yOf(act.price).toFixed(1)}" r="4" fill="var(--c-bg)" stroke="var(--c-accent)" stroke-width="2"/>`);
      } else if (fc) {
        const isUp = fc.close >= fc.open;
        const col = isUp ? 'var(--c-up)' : 'var(--c-down)';
        const top = Math.min(yOf(fc.open), yOf(fc.close));
        const bh = Math.max(2, Math.abs(yOf(fc.open) - yOf(fc.close)));
        parts.push(`<line x1="${cx.toFixed(1)}" y1="${yOf(fc.high).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${yOf(fc.low).toFixed(1)}" stroke="${col}" stroke-dasharray="2 2" stroke-width="1.2"/>`);
        parts.push(`<rect x="${(cx - cw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${cw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1" fill="var(--c-bg)" stroke="${col}" stroke-dasharray="3 2" stroke-width="1.3"/>`);
      }
    }

    // 15:00 处 V2 收盘目标误差棒
    const rightLabels = [];
    if (v2CloseLo != null && v2CloseHi != null) {
      const x15 = xOf(15) + cw * 0.7;
      parts.push(`<line x1="${x15.toFixed(1)}" y1="${yOf(v2CloseHi).toFixed(1)}" x2="${x15.toFixed(1)}" y2="${yOf(v2CloseLo).toFixed(1)}" stroke="var(--c-warn)" stroke-width="2.2"/>`);
      if (v2CloseMid != null && uVisible(15.5 / total)) {
        parts.push(`<circle cx="${x15.toFixed(1)}" cy="${yOf(v2CloseMid).toFixed(1)}" r="3.5" fill="var(--c-warn)"/>`);
        rightLabels.push({ rawY: yOf(v2CloseMid), text: `${compact ? 'V2' : 'V2收'} ¥${v2CloseMid.toFixed(3)}`, color: 'var(--c-warn)', priority: 1 });
      }
    }

    // 日内关键水平线（0.618 / 压力 / 支撑 / 溢价天花板）
    const lineEnd = mL + plotW;
    for (const lv of ((data.levels && data.levels.items) || [])) {
      if (!Number.isFinite(lv.price) || lv.price < minP || lv.price > maxP) continue;
      if (!['fib618', 'resistance', 'support'].includes(lv.key)) continue;
      if (lv.key === 'fib618') continue;
      const col = lv.key === 'resistance' ? 'var(--c-down)' : 'var(--c-up)';
      const ly = yOf(lv.price);
      parts.push(`<line x1="${mL}" y1="${ly.toFixed(1)}" x2="${lineEnd.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="${col}" stroke-opacity="0.6" stroke-dasharray="3 3" stroke-width="1"/>`);
      rightLabels.push({ rawY: ly, text: `${lv.label.slice(0, 2)} ¥${lv.price.toFixed(3)}`, color: col, priority: 3 });
    }
    for (const fib of fibEntries(data.levels)) {
      if (fib.price < minP || fib.price > maxP) continue;
      const ly = yOf(fib.price);
      parts.push(`<line x1="${mL}" y1="${ly.toFixed(1)}" x2="${lineEnd.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="var(--c-warn)" stroke-opacity="0.7" stroke-width="${fib.key ? 1.2 : 1}" stroke-dasharray="${fib.key ? '4 2' : '3 3'}"/>`);
      rightLabels.push({
        rawY: ly,
        text: `${fib.ratio} ¥${fib.price.toFixed(3)}`,
        color: 'var(--c-fib-ink)',
        priority: fib.key ? 2 : 4,
        chip: true,
      });
    }
    if (data.premiumOverlay && Number.isFinite(data.premiumOverlay.ceilingPrice)) {
      const cp = data.premiumOverlay.ceilingPrice;
      if (cp >= minP && cp <= maxP) {
        const ly = yOf(cp);
        parts.push(`<line x1="${mL}" y1="${ly.toFixed(1)}" x2="${lineEnd.toFixed(1)}" y2="${ly.toFixed(1)}" stroke="var(--c-up)" stroke-dasharray="2 2" stroke-width="1.2"/>`);
        rightLabels.push({ rawY: ly, text: `溢价顶 ¥${cp.toFixed(3)}`, color: 'var(--c-up)', priority: 2 });
      }
    }

    // 当前价水平线 + 高亮圆点 + 最高优先级标签（priority=0）
    if (Number.isFinite(data.spot) && data.spot > 0 && data.spot >= minP && data.spot <= maxP) {
      const sy = yOf(data.spot);
      parts.push(`<line x1="${mL}" y1="${sy.toFixed(1)}" x2="${lineEnd.toFixed(1)}" y2="${sy.toFixed(1)}" stroke="var(--c-accent)" stroke-opacity="0.75" stroke-dasharray="2 3" stroke-width="1.2"/>`);
      rightLabels.push({
        rawY: sy,
        text: compact ? `现 ¥${data.spot.toFixed(3)}` : `当前价 ¥${data.spot.toFixed(3)}`,
        color: 'var(--c-accent)',
        priority: 0,
      });
    }

    parts.push('</g>');

    const visibleLabels = rightLabels.filter((lb) => Number.isFinite(lb.rawY) && lb.rawY >= mT - 1 && lb.rawY <= mT + plotH + 1);
    layoutRightLabels(visibleLabels, mT + 8, mT + plotH - 6, 15);
    pushRightLabels(parts, visibleLabels, { lineEnd, W, compact });

    // 动态时间轴：按可见槽位生成 HH:MM 刻度、轴线与浅竖向网格
    const axisY = mT + plotH;
    const tickY = axisY + 17;
    const visSlots = [];
    for (let i = 0; i < total; i++) {
      if (uVisible((i + 0.5) / total)) visSlots.push(i);
    }
    const maxTicks = Math.max(2, Math.min(9, Math.floor(plotW / (compact ? 54 : 68))));
    const tStep = Math.max(1, Math.ceil(visSlots.length / Math.max(1, maxTicks)));
    const tSlots = [];
    for (let k = 0; k < visSlots.length; k += tStep) tSlots.push(visSlots[k]);
    const lastVis = visSlots[visSlots.length - 1];
    if (lastVis != null && !tSlots.includes(lastVis)) tSlots.push(lastVis);
    parts.push(`<line x1="${mL}" y1="${axisY.toFixed(1)}" x2="${(mL + plotW).toFixed(1)}" y2="${axisY.toFixed(1)}" stroke="var(--c-border)" stroke-width="1"/>`);
    for (const idx of tSlots) {
      const tx = xOf(idx);
      if (tx < mL - 1 || tx > mL + plotW + 1) continue;
      parts.push(`<line x1="${tx.toFixed(1)}" y1="${mT}" x2="${tx.toFixed(1)}" y2="${axisY.toFixed(1)}" stroke="var(--c-border)" stroke-opacity="0.16" stroke-width="1"/>`);
      parts.push(`<line x1="${tx.toFixed(1)}" y1="${axisY.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(axisY + 4).toFixed(1)}" stroke="var(--c-border)" stroke-width="1"/>`);
      const anchor = tx < mL + 20 ? 'start' : (tx > mL + plotW - 20 ? 'end' : 'middle');
      parts.push(`<text x="${tx.toFixed(1)}" y="${tickY}" fill="var(--c-muted)" font-size="10.5" text-anchor="${anchor}">${allSlots[idx]}</text>`);
    }
    // 悬停准星、高亮点与命中热区（与日 K 共用 hoverLayerSvg / bindAnalogHover）
    parts.push(hoverLayerSvg(mL, mT, plotW, plotH));
    parts.push('</svg>');
    stage.innerHTML = parts.join('');
    box._kaGeom = { W, H, mL, mT, plotW, plotH };

    const prevC = Number(data.prevClose) > 0 ? Number(data.prevClose) : null;
    bindAnalogHover(box, {
      W, H, mL, mT, plotW, plotH,
      resolve(px) {
        const u = clampNum(vU0 + ((px - mL) / Math.max(plotW, 1)) * (vU1 - vU0), 0, 1);
        const idx = Math.max(0, Math.min(total - 1, Math.floor(u * total)));
        const slot = allSlots[idx];
        const act = actualMap.get(slot);
        const fc = fcMap.get(slot);
        let html = '';
        let dotY = null;
        if (act && act.kind === 'halted') {
          html = `<div class="ka-tt-title">${slot} · 早盘临停</div><div class="ka-tt-row"><span>状态</span><span class="ka-muted">09:30–10:30 停牌</span></div>`;
        } else if (act && act.kind === 'actual') {
          const barChg = act.open > 0 ? ((act.close / act.open) - 1) * 100 : 0;
          const dayChg = prevC ? ((act.close / prevC) - 1) * 100 : null;
          dotY = yOf(act.close);
          html = `<div class="ka-tt-title">${escapeHtml(data.tradeDate || '')} ${slot}（实盘）</div>`
            + `<div class="ka-tt-row"><span>开 / 收</span><b>¥${act.open.toFixed(3)} / ¥${act.close.toFixed(3)}</b></div>`
            + `<div class="ka-tt-row"><span>高 / 低</span><span>¥${act.high.toFixed(3)} / ¥${act.low.toFixed(3)}</span></div>`
            + `<div class="ka-tt-row"><span>本根涨跌</span><b class="${toneCls(barChg)}">${fmtPct(barChg)}</b></div>`
            + (dayChg != null ? `<div class="ka-tt-row"><span>较昨收</span><b class="${toneCls(dayChg)}">${fmtPct(dayChg)}</b></div>` : '')
            + (act.volume != null ? `<div class="ka-tt-row"><span>成交量</span><span>${(act.volume / 1e4).toFixed(1)} 万股</span></div>` : '');
        } else if (act && act.kind === 'forming' && Number.isFinite(act.price)) {
          const dayChg = prevC ? ((act.price / prevC) - 1) * 100 : null;
          dotY = yOf(act.price);
          html = `<div class="ka-tt-title">${slot}（进行中）</div>`
            + `<div class="ka-tt-row"><span>当前价</span><b>¥${act.price.toFixed(3)}</b></div>`
            + (dayChg != null ? `<div class="ka-tt-row"><span>较昨收</span><b class="${toneCls(dayChg)}">${fmtPct(dayChg)}</b></div>` : '');
        } else if (fc) {
          const vsSpot = data.spot > 0 ? ((fc.close / data.spot) - 1) * 100 : 0;
          const dayChg = prevC ? ((fc.close / prevC) - 1) * 100 : null;
          dotY = yOf(fc.close);
          html = `<div class="ka-tt-title">${slot}（15m 预测）</div>`
            + `<div class="ka-tt-row"><span>预测开/收</span><b>¥${fc.open.toFixed(3)} / ¥${fc.close.toFixed(3)}</b></div>`
            + `<div class="ka-tt-row"><span>置信区间</span><span>¥${fc.bandLow.toFixed(3)} ~ ¥${fc.bandHigh.toFixed(3)}</span></div>`
            + `<div class="ka-tt-row"><span>较现价</span><b class="${toneCls(vsSpot)}">${fmtPct(vsSpot)}</b></div>`
            + (dayChg != null ? `<div class="ka-tt-row"><span>较昨收</span><b class="${toneCls(dayChg)}">${fmtPct(dayChg)}</b></div>` : '');
        } else {
          html = `<div class="ka-tt-title">${slot}</div><div class="ka-tt-row"><span>状态</span><span class="ka-muted">暂无数据</span></div>`;
        }
        return { snapX: xOf(idx), dotY, xLabel: slot, html };
      },
    });

    if (CZ) {
      CZ.bind(box, {
        controls: host.querySelector('.ka-zoom-tools') || box,
        hitSelector: '.ka-hit',
        baseKey,
        minPoints,
        maxZoom,
        getTotal: () => total,
        getFrac: (clientX) => {
          const g = box._kaGeom;
          const svgEl = box.querySelector('svg');
          if (!g || !svgEl) return 0.5;
          const r = svgEl.getBoundingClientRect();
          if (!(r.width > 0)) return 0.5;
          const px = ((clientX - r.left) / r.width) * g.W;
          return clampNum((px - g.mL) / Math.max(g.plotW, 1), 0, 1);
        },
        getPlotPx: () => {
          const g = box._kaGeom;
          const svgEl = box.querySelector('svg');
          if (!g || !svgEl) return 1;
          const r = svgEl.getBoundingClientRect();
          return Math.max(1, r.width > 0 ? g.plotW * (r.width / g.W) : g.plotW);
        },
        onChange: () => render15mSvg(host, data, useAnchored),
      });
      CZ.sync(box);
    }
    if (TB && typeof TB.sync === 'function') {
      const brushEl = host.querySelector('.ka-timeline');
      if (brushEl) {
        TB.sync(box, brushEl, {
          dates: allSlots.slice(),
          minPoints,
          maxZoom,
          baseKey,
          onChange: () => render15mSvg(host, data, useAnchored),
        });
      }
    }
  }

  async function render15m(container, opts = {}) {
    if (!container) return;
    const state = {
      code: opts.code || '513300',
      anchored: opts.anchored !== false,
    };
    const load = async (force = false) => {
      disposeChart(container);
      container.innerHTML = '<div class="ka-loading">正在加载 V2 每 15 分钟预测 K 图…</div>';
      try {
        const data = await fetchJson(`/api/etf/analog?code=${encodeURIComponent(state.code)}&mode=15m${force ? '&refresh=1' : ''}`);
        if (!data || !data.ok) throw new Error(data?.error || '15m 数据暂不可用');
        const fc = data.forecast || {};
        const canAnchor = !!(data.v2 && data.v2.available && fc.anchored);
        const useAnchored = canAnchor && state.anchored;
        const sessionLabels = {
          pre_open: '盘前推演',
          awaiting_resume: '10:30 临停待复牌',
          trading: '盘中实时',
          closed: '盘后完整复盘',
        };
        const codeLabels = { '513300': '华夏', '513100': '国泰', '159509': '纳科' };
        const sessionLabel = sessionLabels[data.sessionState] || data.sessionState || '';
        const templateLabel = data.template === 'halt12' ? '12槽停牌模板（10:45起）' : '16槽全天模板';
        const subWarns = [];
        if (data.usHolidayClosed) subWarns.push('<b class="ka-warn">美股休市 · 境内定价</b>');
        if (fc.divergenceAlert) subWarns.push(`<b class="ka-warn">形态与V2分歧 ${fc.divergencePct}%</b>`);

        const shadowRow = data.shadowSummary ? `
          <div class="ka-kv">
            <span class="ka-kv-label">Shadow 观测（${data.shadowSummary.days}日）</span>
            <span class="ka-kv-right">
              <b>方向命中 ${data.shadowSummary.dirHitPct}%</b>
              <em class="ka-muted">反事实 MAE ${data.shadowSummary.maeImprovePct >= 0 ? '-' : '+'}${Math.abs(data.shadowSummary.maeImprovePct)}%</em>
            </span>
          </div>` : '';
        const sampleRow = `
          <div class="ka-kv">
            <span class="ka-kv-label">相似历史日 · ESS</span>
            <span class="ka-kv-right">
              <b>${fc.hits ?? 0} / ${fc.historyDays ?? 0} 日</b>
              <em class="ka-muted">ESS ${fc.ess ?? 0}</em>
            </span>
          </div>`;

        const analogs15m = fc.analogs || [];
        const analogs15mHtml = analogs15m.length ? `
          <details class="ka-analogs-fold" open>
            <summary>▾ Top-${analogs15m.length} 历史最相似 15m 交易日对照（模板样本 ${fc.historyDays ?? 0} 日）</summary>
            <div class="ka-table-wrap">
              <table class="ka-table">
                <thead>
                  <tr><th>#</th><th>交易日</th><th>相似度</th><th>开盘跳空</th><th>当日涨跌</th><th>来源</th></tr>
                </thead>
                <tbody>
                  ${analogs15m.map((a) => `
                    <tr>
                      <td>${a.rank}</td>
                      <td>${escapeHtml(a.day)}</td>
                      <td>${a.score}</td>
                      <td class="${toneCls(a.openGapPct)}">${fmtPct(a.openGapPct)}</td>
                      <td class="${toneCls(a.dayRetPct)}"><b>${fmtPct(a.dayRetPct)}</b></td>
                      <td>${a.peer ? escapeHtml(a.peer) : '本标的'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </details>
        ` : '';

        const anchorCtrlHtml = canAnchor ? `
          <div class="ka-seg">
            <button type="button" class="ka-btn${useAnchored ? ' active' : ''}" data-15m-anchor="1">锚定 V2 目标</button>
            <button type="button" class="ka-btn${!useAnchored ? ' active' : ''}" data-15m-anchor="0">纯 15m 形态</button>
          </div>
        ` : (data.sessionState === 'closed'
          ? ''
          : '<span class="ka-pill-warn">V2 缓存暂不可用 · 纯形态</span>');

        const fcList15 = (useAnchored && fc.anchored) ? fc.anchored : (fc.raw || []);
        const lastFc15 = fcList15.length ? fcList15[fcList15.length - 1] : null;
        const dayRet15 = data.prevClose > 0 && data.spot > 0 ? ((data.spot / data.prevClose) - 1) * 100 : 0;
        let heroTone = 'up';
        let heroBadge = '';
        let verdictRow = '';
        let verdictFoot = '';
        if (data.sessionState === 'closed') {
          const isRed = dayRet15 >= 0;
          heroTone = isRed ? 'up' : 'down';
          heroBadge = `当日实盘 ${isRed ? '已收红 ▲' : '已收绿 ▼'}`;
          verdictRow = `
            <div class="ka-kv">
              <span class="ka-kv-label">当日涨跌 · 较昨收</span>
              <span class="ka-kv-right"><b class="${isRed ? 'ka-up' : 'ka-down'}">${fmtPct(dayRet15)}</b></span>
            </div>`;
          verdictFoot = '<span>已收盘 · 实盘完整复盘</span>';
        } else if (lastFc15 || fc.upProbPct != null) {
          const remPct = lastFc15 && data.spot > 0 ? ((lastFc15.close / data.spot) - 1) * 100 : 0;
          const redP = fc.upProbPct != null ? Number(fc.upProbPct) : (remPct >= 0 ? 55 : 45);
          const grnP = Number((100 - redP).toFixed(1));
          const isRed = remPct > 0 || (remPct === 0 && redP >= 50);
          heroTone = isRed ? 'up' : 'down';
          heroBadge = `剩余时段 ${isRed ? '预判偏红 ▲' : '预判偏绿 ▼'}`;
          verdictRow = `
            <div class="ka-kv">
              <span class="ka-kv-label">剩余时段收涨概率</span>
              <span class="ka-kv-right ka-kv-prob" title="A股口径：红涨绿跌">
                <em class="ka-up">红涨 ${redP}%</em>
                <span class="ka-rg-meter"><i class="ka-rg-red" style="width:${Math.max(4, Math.min(96, redP))}%"></i><i class="ka-rg-green" style="width:${Math.max(4, Math.min(96, grnP))}%"></i></span>
                <em class="ka-down">绿跌 ${grnP}%</em>
              </span>
            </div>`;
          verdictFoot = `<span>较现价预计 <b class="${isRed ? 'ka-up' : 'ka-down'}">${fmtPct(remPct)}</b></span>`;
        }
        const pooledFoot = fc.pooledPeers && fc.pooledPeers.length
          ? `<span class="ka-warn">已启用同指数互补池：${escapeHtml(fc.pooledPeers.join('、'))}</span>`
          : '';
        const heroMeta15 = [
          `<span class="ka-hero-price">当前价 <b>${fmtPrice(data.spot, 'CNY')}</b></span>`,
          `<span>较昨收 <b class="${toneCls(dayRet15)}">${fmtPct(dayRet15)}</b></span>`,
          data.prevClose > 0 ? `<span>昨收 ${fmtPrice(data.prevClose, 'CNY')}</span>` : '',
        ].filter(Boolean).join('');

        container.innerHTML = `
          <div class="ka-root">
            <div class="ka-pane-top">
              <div class="ka-hero is-${heroTone}">
                <div class="ka-hero-head">
                  <div class="ka-hero-head-main">
                    <div class="ka-hero-title">V2 15分钟预测 K 图 · ${escapeHtml(state.code)} ${escapeHtml(codeLabels[state.code] || '')}</div>
                    <div class="ka-hero-sub"><span>${escapeHtml(sessionLabel)} · ${escapeHtml(templateLabel)} · ${escapeHtml(data.tradeDate || '')}</span>${subWarns.length ? ` · ${subWarns.join(' · ')}` : ''}</div>
                  </div>
                  ${heroBadge ? `<span class="ka-hero-badge is-${heroTone}">${escapeHtml(heroBadge)}</span>` : ''}
                </div>
                <div class="ka-hero-meta">${heroMeta15}</div>
                <div class="ka-hero-rows">${verdictRow}${sampleRow}${shadowRow}</div>
                <div class="ka-hero-foot">${verdictFoot}${pooledFoot}</div>
              </div>
              ${fc.degraded && fc.degradedReason ? `<div class="ka-alert-bar">${escapeHtml(fc.degradedReason)}</div>` : ''}
              <div class="ka-controls">
                <div class="ka-seg">
                  ${[['513300', '513300 华夏'], ['513100', '513100 国泰'], ['159509', '159509 纳科']].map(([c, lb]) => (
                    `<button type="button" class="ka-btn${state.code === c ? ' active' : ''}" data-15m-code="${c}">${lb}</button>`
                  )).join('')}
                </div>
                ${anchorCtrlHtml}
              </div>
              <div class="ka-legend-row">
                <span class="ka-legend-item"><i class="ka-swatch ka-swatch-mid"></i>当前价参考线</span>
                <span class="ka-legend-item"><i class="ka-swatch ka-swatch-band"></i>剩余时段置信带</span>
                <span class="ka-legend-item"><i class="ka-swatch ka-swatch-fib"></i>斐波那契全档位 / V2 收盘区间</span>
              </div>
            </div>
            <div class="ka-chart-toolbar">${zoomToolbarHtml()}</div>
            <div class="ka-chart-box"><div class="ka-stage"></div><div class="ka-tooltip" hidden></div></div>
            <div class="ka-timeline"></div>
            <div class="ka-levels-card">
              ${((data.levels && data.levels.items) || []).slice(0, 4).map((lv) => `
                <div class="ka-level-row">
                  <div class="ka-level-left">
                    <span class="ka-level-name${lv.key === 'fib618' ? ' ka-warn' : ''}">${escapeHtml(lv.label)}</span>
                    <span class="ka-level-src">${escapeHtml(lv.source || '')}</span>
                  </div>
                  <div class="ka-level-right">
                    <span class="ka-level-pct ${toneCls(lv.pct)}">${fmtPct(lv.pct)}</span>
                    <span class="ka-level-price">${fmtPrice(lv.price, 'CNY')}</span>
                  </div>
                </div>
              `).join('')}
              ${fibStripHtml(data.levels, 'CNY')}
            </div>
            ${analogs15mHtml}
            <div class="ka-foot-note">
              <span>ⓘ 悬停十字准星查看各 15m 槽位涨跌与数值；滚轮缩放横轴、Shift+滚轮缩放纵轴、拖动平移，底部时间轴可拖动手柄/滑块调整区间；实心为已收线蜡烛，虚线空心为预测 K 线；15:00 琥珀竖线为 V2 收盘区间。</span>
              <span>最新棒 ${escapeHtml(data.dataQuality?.lastBar || '--')} · 剔除残缺日 ${data.dataQuality?.partialDays ?? 0}</span>
            </div>
          </div>
        `;
        render15mSvg(container, data, useAnchored);
        requestAnimationFrame(syncDualTopHeights);
        container._ka15mData = data;
        container._ka15mState = state;

        container.querySelectorAll('[data-15m-code]').forEach((b) => {
          b.addEventListener('click', () => { state.code = b.dataset['15mCode']; load(false); });
        });
        container.querySelectorAll('[data-15m-anchor]').forEach((b) => {
          b.addEventListener('click', () => {
            state.anchored = b.dataset['15mAnchor'] === '1';
            container.querySelectorAll('[data-15m-anchor]').forEach((x) => x.classList.toggle('active', x === b));
            render15mSvg(container, data, state.anchored);
          });
        });
      } catch (e) {
        container.innerHTML = `<div class="ka-error">15 分钟预测 K 图加载失败：${escapeHtml(e.message || e)}</div>`;
      }
    };
    container._kaReload = load;
    return load(false);
  }

  /* ==================== 视图 B：独立溢价走势相似 K 线详图（半参数 OU + 相似波段） ==================== */

  function renderPremiumSvg(host, data) {
    const box = host.querySelector('.ka-chart-box');
    if (!box) return;
    let stage = box.querySelector('.ka-stage');
    if (!stage) {
      box.innerHTML = '<div class="ka-stage"></div><div class="ka-tooltip" hidden></div>';
      stage = box.querySelector('.ka-stage');
    }
    const W = Math.max(300, Math.round(box.clientWidth || 760));
    const compact = W < 560;
    const H = compact ? 240 : 280;
    const mL = compact ? 44 : 52;
    const mR = compact ? 68 : 106;
    const mT = 18;
    const mB = 26;
    const plotW = W - mL - mR;
    const plotH = H - mT - mB;

    const hist = data.history || [];
    const nHist = hist.length;
    if (!nHist) return;
    const paths = data.paths || {};
    const nFut = Array.isArray(paths.h) ? paths.h.length - 1 : 0;
    const futFrac = nFut > 0 ? 0.25 : 0;
    const histW = plotW * (1 - futFrac);
    const futW = plotW * futFrac;
    const xHist = (i) => mL + ((i + 0.5) / nHist) * histW;
    const xNow = mL + histW;
    const xFut = (h) => (nFut > 0 ? xNow + (h / nFut) * futW : xNow);

    let minV = Infinity; let maxV = -Infinity;
    const ext = (v) => { if (Number.isFinite(v)) { if (v < minV) minV = v; if (v > maxV) maxV = v; } };
    for (const r of hist) { ext(r.prem); ext(r.ema3); }
    for (const arr of [paths.up, paths.mid, paths.down, paths.bandLow, paths.bandHigh]) {
      for (const v of (arr || [])) ext(v);
    }
    const cor = data.corridor || {};
    if (Number.isFinite(cor.ceiling)) ext(cor.ceiling);
    if (Number.isFinite(cor.median)) ext(cor.median);
    if (!Number.isFinite(minV) || minV >= maxV) { minV = 0; maxV = 25; }
    const pad = Math.max((maxV - minV) * 0.1, 1.0);
    minV -= pad; maxV += pad;
    const yOf = (v) => mT + ((maxV - v) / Math.max(maxV - minV, 1e-6)) * plotH;

    const parts = [`<svg class="ka-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(data.code)} 溢价走势相似推演">`];
    for (let g = 0; g <= 4; g++) {
      const gy = mT + (plotH * g) / 4;
      const gv = maxV - ((maxV - minV) * g) / 4;
      parts.push(`<line x1="${mL}" y1="${gy.toFixed(1)}" x2="${(mL + plotW).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="var(--c-border)" stroke-opacity="0.32" stroke-width="1"/>`);
      parts.push(`<text x="${(mL - 5).toFixed(1)}" y="${(gy + 3.5).toFixed(1)}" fill="var(--c-muted)" font-size="10" text-anchor="end">${gv.toFixed(1)}%</text>`);
    }
    // 走廊色带（warnLine ~ ceiling 警示带）
    if (Number.isFinite(cor.warnLine) && Number.isFinite(cor.ceiling)) {
      const yTop = yOf(Math.min(maxV, cor.ceiling));
      const yBot = yOf(Math.max(minV, cor.warnLine));
      if (yBot > yTop) {
        parts.push(`<rect x="${mL}" y="${yTop.toFixed(1)}" width="${plotW.toFixed(1)}" height="${(yBot - yTop).toFixed(1)}" fill="var(--c-up)" fill-opacity="0.06"/>`);
      }
    }
    // 未来区底纹 + 顶部红绿预判角标
    if (nFut > 0) {
      const vd = data.verdict || {};
      const col = vd.tone === 'up' ? 'var(--c-up)' : 'var(--c-down)';
      parts.push(`<rect x="${xNow.toFixed(1)}" y="${mT}" width="${futW.toFixed(1)}" height="${plotH}" fill="${col}" fill-opacity="0.05"/>`);
      parts.push(`<line x1="${xNow.toFixed(1)}" y1="${mT}" x2="${xNow.toFixed(1)}" y2="${(mT + plotH).toFixed(1)}" stroke="var(--c-muted)" stroke-dasharray="3 3" stroke-width="1"/>`);
      const vTxt = `${vd.shortBadge || ''} ${vd.deltaMidPp >= 0 ? '+' : ''}${vd.deltaMidPp}pp`;
      parts.push(`<text x="${(xNow + futW / 2).toFixed(1)}" y="${(mT + 13).toFixed(1)}" fill="${col}" font-size="10.5" font-weight="700" text-anchor="middle">${escapeHtml(vTxt)}</text>`);
    }
    // 水平参考线（天花板 / 0.618 / 中枢）
    const rightLabels = [];
    const addHLine = (val, text, color, dash, prio) => {
      if (!Number.isFinite(val) || val < minV || val > maxV) return;
      const ly = yOf(val);
      parts.push(`<line x1="${mL}" y1="${ly.toFixed(1)}" x2="${(mL + plotW).toFixed(1)}" y2="${ly.toFixed(1)}" stroke="${color}" stroke-opacity="0.7" stroke-dasharray="${dash}" stroke-width="1.2"/>`);
      rightLabels.push({ rawY: ly, text: `${text} ${val.toFixed(1)}%`, color, priority: prio });
    };
    addHLine(cor.ceiling, '天花板', 'var(--c-up)', '4 3', 1);
    addHLine(data.levels && data.levels.fib618, '0.618', 'var(--c-warn)', '4 2', 2);
    addHLine(cor.median, '中枢', 'var(--c-down)', '3 3', 3);

    // 历史收盘溢价折线 + 3日平滑趋势线
    const rawPts = hist.map((r, i) => `${xHist(i).toFixed(1)},${yOf(r.prem).toFixed(1)}`).join(' ');
    const emaPts = hist.map((r, i) => `${xHist(i).toFixed(1)},${yOf(r.ema3).toFixed(1)}`).join(' ');
    parts.push(`<polyline points="${rawPts}" fill="none" stroke="var(--c-accent)" stroke-width="1.6"/>`);
    parts.push(`<polyline points="${emaPts}" fill="none" stroke="var(--c-warn)" stroke-width="2"/>`);

    // 未来虚线走势（P25-P75 置信扇形带 + 上/中/下 + OU 基准）
    if (nFut > 0) {
      const bPts = [];
      for (let h = 0; h <= nFut; h++) bPts.push(`${xFut(h).toFixed(1)},${yOf(paths.bandHigh[h]).toFixed(1)}`);
      for (let h = nFut; h >= 0; h--) bPts.push(`${xFut(h).toFixed(1)},${yOf(paths.bandLow[h]).toFixed(1)}`);
      parts.push(`<polygon points="${bPts.join(' ')}" fill="var(--c-accent)" fill-opacity="0.14"/>`);
      const mkP = (arr) => arr.map((v, h) => `${xFut(h).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');
      parts.push(`<polyline points="${mkP(paths.up)}" fill="none" stroke="var(--c-up)" stroke-width="1.5" stroke-dasharray="5 4"/>`);
      parts.push(`<polyline points="${mkP(paths.mid)}" fill="none" stroke="var(--c-accent)" stroke-width="2" stroke-dasharray="3 3"/>`);
      parts.push(`<polyline points="${mkP(paths.down)}" fill="none" stroke="var(--c-down)" stroke-width="1.5" stroke-dasharray="5 4"/>`);
      rightLabels.push({ rawY: yOf(paths.mid[nFut]), text: `中枢 ${paths.mid[nFut].toFixed(1)}%`, color: 'var(--c-accent)', priority: 0 });
    }
    const lineEnd = mL + plotW;
    layoutRightLabels(rightLabels, mT + 8, mT + plotH - 6, 15);
    pushRightLabels(parts, rightLabels, { lineEnd, W, compact });

    // X 轴首尾与当前日期
    const axisY = mT + plotH;
    parts.push(`<line x1="${mL}" y1="${axisY}" x2="${lineEnd.toFixed(1)}" y2="${axisY}" stroke="var(--c-border)" stroke-width="1"/>`);
    parts.push(`<text x="${mL}" y="${axisY + 16}" fill="var(--c-muted)" font-size="10">${escapeHtml(hist[0].d.slice(5))}</text>`);
    parts.push(`<text x="${xNow.toFixed(1)}" y="${axisY + 16}" fill="var(--c-text)" font-size="10" font-weight="600" text-anchor="middle">${escapeHtml(hist[nHist - 1].d.slice(5))}</text>`);
    if (nFut > 0) parts.push(`<text x="${lineEnd.toFixed(1)}" y="${axisY + 16}" fill="var(--c-accent)" font-size="10" text-anchor="end">+${nFut}日(虚线)</text>`);
    parts.push(hoverLayerSvg(mL, mT, plotW, plotH));
    parts.push('</svg>');
    stage.innerHTML = parts.join('');

    bindAnalogHover(box, {
      W, H, mL, mT, plotW, plotH,
      resolve(px) {
        if (px <= xNow || !nFut) {
          const idx = Math.max(0, Math.min(nHist - 1, Math.floor(((px - mL) / Math.max(histW, 1)) * nHist)));
          const r = hist[idx];
          const html = `<div class="ka-tt-title">${escapeHtml(r.d)}</div>`
            + `<div class="ka-tt-row"><span>收盘溢价</span><b>${r.prem.toFixed(2)}%</b></div>`
            + `<div class="ka-tt-row"><span>3日平滑</span><span class="ka-warn">${r.ema3.toFixed(2)}%</span></div>`;
          return { snapX: xHist(idx), dotY: yOf(r.prem), yLabel: `${r.prem.toFixed(1)}%`, xLabel: r.d.slice(5), html };
        }
        const h = Math.max(1, Math.min(nFut, Math.round(((px - xNow) / Math.max(futW, 1)) * nFut)));
        const mid = paths.mid[h];
        const diff = mid - data.currentPrem;
        const imp = (diff / (100 + data.currentPrem)) * 100;
        const html = `<div class="ka-tt-title">未来 +${h} 日溢价推演</div>`
          + `<div class="ka-tt-row"><span>中枢溢价</span><b class="${toneCls(diff)}">${mid.toFixed(2)}% (${diff >= 0 ? '+' : ''}${diff.toFixed(2)}pp)</b></div>`
          + `<div class="ka-tt-row"><span>P25–P75</span><span>${paths.bandLow[h].toFixed(2)}% ~ ${paths.bandHigh[h].toFixed(2)}%</span></div>`
          + `<div class="ka-tt-row"><span>纯溢价价格冲击</span><b class="${toneCls(imp)}">${fmtPct(imp)}</b></div>`;
        return { snapX: xFut(h), dotY: yOf(mid), yLabel: `${mid.toFixed(1)}%`, xLabel: `+${h}日`, html };
      },
    });
  }

  async function renderPremium(container, opts = {}) {
    if (!container) return;
    const state = {
      code: opts.code || '513300',
      window: Number(opts.window || 10),
      horizon: Number(opts.horizon || DEFAULT_HORIZON),
    };
    const load = async (force = false) => {
      container.innerHTML = '<div class="ka-loading">正在计算纳指 ETF 溢价走势相似波段与 OU 回归…</div>';
      try {
        const data = await fetchJson(`/api/etf/premium-analog?code=${encodeURIComponent(state.code)}&window=${state.window}&horizon=${state.horizon}${force ? '&refresh=1' : ''}`);
        if (!data || !data.ok) throw new Error(data?.error || '溢价数据暂不可用');
        const vd = data.verdict || {};
        const k5 = data.kill5dCross || null;
        const tone = vd.tone === 'up' ? 'up' : 'down';
        const lvHtml = ((data.levels && data.levels.items) || []).map((lv) => `
          <div class="ka-level-row">
            <div class="ka-level-left">
              <span class="ka-level-name${lv.key === 'fib618' ? ' ka-warn' : ''}">${escapeHtml(lv.label)}</span>
              <span class="ka-level-src">${escapeHtml(lv.source || '')}</span>
            </div>
            <div class="ka-level-right">
              <span class="ka-level-pct ${toneCls(lv.diffPp)}">${lv.diffPp >= 0 ? '+' : ''}${lv.diffPp}pp（价${fmtPct(lv.priceImpactPct)}）</span>
              <span class="ka-level-price">${lv.value.toFixed(2)}%</span>
            </div>
          </div>`).join('');
        const analogs = data.analogs || [];
        const tblHtml = analogs.length ? `
          <details class="ka-analogs-fold" open>
            <summary>▾ Top-${analogs.length} 独立历史同区间溢价波段（样本池 ${data.samplePoolSize} 日 · 独立波段 ${data.independentEpisodes} 段 · ESS ${data.ess}${data.usedPeerPool ? ' · 含同指数互补' : ''}）</summary>
            <div class="ka-table-wrap">
              <table class="ka-table">
                <thead><tr><th>#</th><th>历史区间</th><th>起点溢价</th><th>综合分</th><th>来源</th><th>后3日Δ</th><th>后5日Δ</th><th>后${data.horizon}日Δ</th><th>最大回落</th></tr></thead>
                <tbody>
                  ${analogs.map((a) => `
                    <tr>
                      <td>${a.rank}</td>
                      <td>${escapeHtml(a.start)} ~ ${escapeHtml(a.end)}</td>
                      <td>${a.endPrem.toFixed(2)}%</td>
                      <td>${a.score}</td>
                      <td>${a.peer ? escapeHtml(a.peer) : '本标的'}</td>
                      <td class="${toneCls(a.delta3Pp)}">${a.delta3Pp != null ? `${a.delta3Pp >= 0 ? '+' : ''}${a.delta3Pp}pp` : '—'}</td>
                      <td class="${toneCls(a.delta5Pp)}">${a.delta5Pp != null ? `${a.delta5Pp >= 0 ? '+' : ''}${a.delta5Pp}pp` : '—'}</td>
                      <td class="${toneCls(a.deltaHPp)}"><b>${a.deltaHPp >= 0 ? '+' : ''}${a.deltaHPp}pp</b></td>
                      <td class="ka-down">${a.maxDropPp}pp</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </details>` : '';

        container.innerHTML = `
          <div class="ka-root">
            <div class="ka-hero is-${tone}">
              <div class="ka-hero-head">
                <div class="ka-hero-head-main">
                  <div class="ka-hero-title">${escapeHtml(data.name)} · 溢价走势相似推演（半参数 OU ${Math.round(data.blendWeights.ou * 100)}% + 相似波段 ${Math.round(data.blendWeights.analog * 100)}%）</div>
                  <div class="ka-hero-sub"><span>当前动态溢价 <b>${data.currentPrem.toFixed(2)}%</b> · 3日平滑 ${data.currentEma3.toFixed(2)}% · ${escapeHtml(data.regimeLabel)} · OU半衰期 ${data.ou.halfLifeDays}日</span></div>
                </div>
                <span class="ka-hero-badge is-${tone}">${escapeHtml(vd.horizonLabel)} ${escapeHtml(vd.badge)}</span>
              </div>
              <div class="ka-hero-rows">
                <div class="ka-kv">
                  <span class="ka-kv-label">红绿概率（A股口径：溢价扩张红 / 杀溢价绿）</span>
                  <span class="ka-kv-right">
                    <em class="ka-up">扩张 ${vd.expandProbPct}%</em>
                    <span class="ka-rg-meter"><i class="ka-rg-red" style="width:${Math.max(4, Math.min(96, vd.expandProbPct))}%"></i><i class="ka-rg-green" style="width:${Math.max(4, Math.min(96, vd.killProbPct))}%"></i></span>
                    <em class="ka-down">杀溢价 ${vd.killProbPct}%</em>
                  </span>
                </div>
                <div class="ka-kv">
                  <span class="ka-kv-label">${data.horizon}日中枢预判 · 隐含纯溢价价格冲击</span>
                  <span class="ka-kv-right">
                    <b class="${toneCls(vd.deltaMidPp)}">${vd.endMidPrem.toFixed(2)}%（${vd.deltaMidPp >= 0 ? '+' : ''}${vd.deltaMidPp}pp）</b>
                    <em class="${toneCls(vd.impliedPriceImpactPct)}">场内价冲击 ${fmtPct(vd.impliedPriceImpactPct)}</em>
                  </span>
                </div>
                <div class="ka-kv">
                  <span class="ka-kv-label">期间触及回落 ≥2pp · kill5d 交叉验证</span>
                  <span class="ka-kv-right">
                    <b class="ka-down">${vd.touchDrop2ppProbPct}%</b>
                    ${k5 && k5.hitRate2pp != null ? `<em class="ka-muted">kill5d ${k5.hitRate2pp}%（${k5.sampleDays}天）${k5.divergenceAlert ? ` · <span class="ka-pill-warn">分歧 ${k5.divergencePp}pp</span>` : ''}</em>` : ''}
                  </span>
                </div>
              </div>
            </div>
            <div class="ka-controls">
              <div class="ka-seg">
                <span class="ka-seg-lbl">标的</span>
                ${[['513300', '513300 华夏'], ['513100', '513100 国泰'], ['159509', '159509 纳科']].map(([c, lb]) => `<button type="button" class="ka-btn${state.code === c ? ' active' : ''}" data-prem-code="${c}">${lb}</button>`).join('')}
              </div>
              <div class="ka-seg">
                <span class="ka-seg-lbl">窗口</span>
                ${[5, 10, 15].map((w) => `<button type="button" class="ka-btn${state.window === w ? ' active' : ''}" data-prem-win="${w}">${w}日</button>`).join('')}
              </div>
              <div class="ka-seg">
                <span class="ka-seg-lbl">推演</span>
                ${[3, 5, 10].map((h) => `<button type="button" class="ka-btn${state.horizon === h ? ' active' : ''}" data-prem-hor="${h}">${h}日</button>`).join('')}
              </div>
            </div>
            <div class="ka-chart-box"><div class="ka-stage"></div><div class="ka-tooltip" hidden></div></div>
            <div class="ka-levels-card">${lvHtml}</div>
            ${tblHtml}
            <div class="ka-foot-note">
              <span>ⓘ 基于 3 日 EMA 平滑消除单日时区对齐噪音；收盘溢价折线 + 走廊色带，避免日频公允价值构造假影线。</span>
              <span>数据截止 ${escapeHtml(data.asOf || '--')}</span>
            </div>
          </div>`;
        renderPremiumSvg(container, data);
        container._kaPremData = data;
        container.querySelectorAll('[data-prem-code]').forEach((b) => b.addEventListener('click', () => { state.code = b.dataset.premCode; load(false); }));
        container.querySelectorAll('[data-prem-win]').forEach((b) => b.addEventListener('click', () => { state.window = Number(b.dataset.premWin); load(false); }));
        container.querySelectorAll('[data-prem-hor]').forEach((b) => b.addEventListener('click', () => { state.horizon = Number(b.dataset.premHor); load(false); }));
      } catch (e) {
        container.innerHTML = `<div class="ka-error">溢价走势相似分析加载失败：${escapeHtml(e.message || e)}</div>`;
      }
    };
    container._kaPremReload = load;
    return load(false);
  }

  /* ==================== 主挂载入口（/m5、/etf 与 5 套主题页） ==================== */

  function mount(host, opts = {}) {
    if (!host) return;
    const state = {
      kind: opts.kind === 'etf' ? 'etf' : 'qqq',
      symbol: opts.symbol || 'QQQ',
      code: opts.code || '513300',
      freq: opts.freq || '1d',
      window: Number(opts.window || 30),
      horizon: Number(opts.horizon || DEFAULT_HORIZON),
      withPremium: opts.kind === 'etf' ? (opts.withPremium !== false) : false,
    };
    const bodyEl = host.querySelector('.ka-mount-body') || host;
    let reqSeq = 0;
    const run = async (force = false) => {
      const seq = ++reqSeq;
      const existingRoot = bodyEl.querySelector('.ka-root');
      if (existingRoot) {
        existingRoot.classList.add('is-loading');
      } else {
        bodyEl.innerHTML = '<div class="ka-loading">正在计算历史相似 K 线形态与关键点位…</div>';
      }
      try {
        const wpQ = (state.kind === 'etf' && state.freq === '1d' && state.withPremium) ? '&withPremium=1' : '';
        const url = state.kind === 'etf'
          ? `/api/etf/analog?code=${encodeURIComponent(state.code)}&mode=daily&freq=${encodeURIComponent(state.freq)}&window=${state.window}&horizon=${state.horizon}${wpQ}${force ? '&refresh=1' : ''}`
          : `/api/kline-analog?symbol=${encodeURIComponent(state.symbol)}&freq=${encodeURIComponent(state.freq)}&window=${state.window}&horizon=${state.horizon}${force ? '&refresh=1' : ''}`;
        const data = await fetchJson(url);
        if (seq !== reqSeq) return;
        if (!data || !data.ok) throw new Error(data?.error || '数据暂不可用');
        host._kaData = data;
        host._kaState = state;
        renderDailyCard(bodyEl, data, state, () => run(false));
        const newRoot = bodyEl.querySelector('.ka-root');
        if (newRoot && existingRoot) newRoot.classList.add('ka-fade-in');
      } catch (e) {
        if (seq !== reqSeq) return;
        if (existingRoot) existingRoot.classList.remove('is-loading');
        else bodyEl.innerHTML = `<div class="ka-error">相似 K 线模块加载失败：${escapeHtml(e.message || e)}</div>`;
      }
    };
    host._kaRun = run;
    return run(!!opts.force);
  }

  /** 纳指 ETF 页左右双栏容器（同一组件复用：左=纳指 ETF 默认华夏 513300 + 溢价正交叠加；右=美股母标 QQQ；下方可折叠独立溢价详图） */
  function renderDualEtf(container, opts = {}) {
    if (!container) return;
    const code = opts.code || '513300';
    container.innerHTML = `
      <div class="ka-dual-grid">
        <div class="ka-dual-pane">
          <div class="ka-pane-kicker">LEFT · 纳指 ETF 相似 K 线与未来推演（默认华夏 513300 · 支持正交叠加溢价）</div>
          <div class="ka-dual-daily ka-dual-left"></div>
        </div>
        <div class="ka-dual-pane">
          <div class="ka-pane-kicker">RIGHT · QQQ 美股母标相似 K 线与未来推演（多周期可选）</div>
          <div class="ka-dual-daily ka-dual-right"></div>
        </div>
      </div>
      <details class="ka-prem-fold">
        <summary class="ka-prem-fold-sum">▾ 展开独立溢价走势相似 K 线与区间回归详情（默认华夏 513300 · 溢价走廊 + 半参数 OU/相似匹配）</summary>
        <div class="ka-prem-fold-body"></div>
      </details>
    `;
    const leftEl = container.querySelector('.ka-dual-left');
    const rightEl = container.querySelector('.ka-dual-right');
    const premDet = container.querySelector('.ka-prem-fold');
    const premBody = container.querySelector('.ka-prem-fold-body');
    mount(leftEl, { kind: 'etf', code, freq: '1d', withPremium: true });
    mount(rightEl, { kind: 'qqq', symbol: 'QQQ', freq: '1d' });
    if (premDet && premBody) {
      let loaded = false;
      premDet.addEventListener('toggle', () => {
        if (premDet.open && !loaded) {
          loaded = true;
          const activeCode = (leftEl._kaState && leftEl._kaState.code) || code;
          renderPremium(premBody, { code: activeCode, window: 10, horizon: 5 });
        } else if (premDet.open && premBody._kaPremData) {
          requestAnimationFrame(() => renderPremiumSvg(premBody, premBody._kaPremData));
        }
      });
    }
  }

  function mountTheme() {
    // 五套主题页已随 public/site-forecast.js V2 面板自动挂载左右双栏 renderDualEtf，不再重复创建独立底部模块
  }

  const API = {
    mount,
    mountTheme,
    render15m,
    renderPremium,
    renderDualEtf,
    refresh: (force) => {
      for (const id of ['m5KlineAnalog', 'etfAnalogBox']) {
        const el = document.getElementById(id);
        if (el && typeof el._kaRun === 'function') el._kaRun(!!force);
      }
      document.querySelectorAll('.ka-dual-daily, .cd-kline-analog').forEach((el) => {
        if (typeof el._kaRun === 'function') el._kaRun(!!force);
      });
      document.querySelectorAll('.ka-dual-15m').forEach((el) => {
        if (typeof el._kaReload === 'function') el._kaReload(!!force);
      });
    },
  };

  if (typeof window !== 'undefined') {
    window.SiteKlineAnalog = API;
    const boot = () => {
      const m5 = document.getElementById('m5KlineAnalog');
      if (m5) mount(m5, { kind: 'qqq', symbol: 'QQQ' });
      const etf = document.getElementById('etfAnalogBox');
      if (etf) mount(etf, { kind: 'etf', code: '513100' });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();

    let rAF = 0;
    const repaintAll = () => {
      for (const id of ['m5KlineAnalog', 'etfAnalogBox']) {
        const el = document.getElementById(id);
        if (el && el._kaData) renderDailySvg(el, el._kaData);
      }
      document.querySelectorAll('.ka-dual-daily, .cd-kline-analog').forEach((el) => {
        if (el._kaData) renderDailySvg(el, el._kaData);
      });
      document.querySelectorAll('.ka-dual-15m, .sfc-v2-15m-host').forEach((el) => {
        if (el._ka15mData) render15mSvg(el, el._ka15mData, el._ka15mState ? el._ka15mState.anchored : true);
      });
      syncDualTopHeights();
    };
    document.addEventListener('site:moduleexpand', () => requestAnimationFrame(repaintAll));
    window.addEventListener('resize', () => {
      if (rAF) return;
      rAF = requestAnimationFrame(() => {
        rAF = 0;
        repaintAll();
      });
    }, { passive: true });
  }
})();
