'use strict';

/**
 * 策略与风控 · 多策略回测与实盘加减仓引擎共享组件（window.SiteStrategyLab）
 * render(containerEl, data)：顶部实时决策总览、16 年策略库矩阵与可展开详情抽屉。
 * 所有交互为本地状态切换，零额外接口请求；所有动态文本经 esc() 转义。
 */
(function initSiteStrategyLab(global) {
  if (global.SiteStrategyLab) return;

  const D = global.AppDom || {};
  const esc = D.esc || function fallbackEsc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const STATES = new WeakMap();

  const ZONE_TONE = {
    BUY: 'up',
    SELL: 'down',
    NEAR_BUY: 'warn',
    NEAR_SELL: 'warn',
    HOLD_LONG: 'hold',
    HOLD_SHORT: 'hold',
    FLAT: 'flat',
  };

  const ZONE_TEXT = {
    BUY: '今日触发买入/加仓',
    SELL: '今日触发卖出/减仓',
    NEAR_BUY: '临界·接近加仓',
    NEAR_SELL: '临界·接近减仓',
    HOLD_LONG: '多头持仓不动',
    HOLD_SHORT: '空头持仓不动',
    FLAT: '空仓观望不动',
  };

  function isNum(v) {
    return v != null && Number.isFinite(Number(v));
  }

  function clampNum(v, lo, hi) {
    if (!isNum(v)) return lo;
    return Math.max(lo, Math.min(hi, Number(v)));
  }

  function dirCls(v) {
    if (!isNum(v) || Number(v) === 0) return '';
    return Number(v) > 0 ? 'sl-text-up' : 'sl-text-down';
  }

  function fmtPct1(v, signed) {
    if (!isNum(v)) return '—';
    const n = Number(v);
    const sign = signed && n > 0 ? '+' : '';
    return `${sign}${n.toFixed(1)}%`;
  }

  function fmtPctAbs(v) {
    if (!isNum(v)) return '—';
    return `${Math.abs(Number(v)).toFixed(1)}%`;
  }

  function fmtDist(v) {
    if (!isNum(v)) return '—';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  }

  function fmtPrice(v) {
    if (!isNum(v)) return '—';
    return `$${Number(v).toFixed(2)}`;
  }

  function fmtPos(v) {
    if (!isNum(v)) return '—';
    return `${Math.round(Number(v))}%`;
  }

  function fmtNum2(v) {
    if (!isNum(v)) return '—';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(2)}`;
  }

  function zoneTone(zone) {
    return ZONE_TONE[zone] || 'flat';
  }

  function zoneBadge(zone, label) {
    const tone = zoneTone(zone);
    const text = label || ZONE_TEXT[zone] || zone || '—';
    return `<span class="sl-zone sl-tone-${tone}">${esc(text)}</span>`;
  }

  function toneText(zone) {
    return `sl-text-${zoneTone(zone) === 'hold' || zoneTone(zone) === 'flat' ? 'flat' : zoneTone(zone)}`;
  }

  function strategySymbol(s, sym) {
    const d = s && s[sym];
    const live = d && d.live ? d.live : {};
    return {
      data: d || {},
      live,
      zone: live.zone || 'FLAT',
      zoneLabel: live.zoneLabel || ZONE_TEXT[live.zone] || '—',
    };
  }

  function levOk(st, s) {
    if (st.lev === 'nolev') return !s.leveraged;
    if (st.lev === 'lev_long') return !!s.leveraged && !s.allowShort;
    return true;
  }

  function isAction(s, sym) {
    const z = strategySymbol(s, sym).zone;
    return z === 'BUY' || z === 'SELL';
  }

  function isNear(s, sym) {
    const z = strategySymbol(s, sym).zone;
    return z === 'NEAR_BUY' || z === 'NEAR_SELL';
  }

  /* ---------------- 区域 A：实时决策总览 ---------------- */

  function indicatorStripHtml(bench) {
    const b = bench || {};
    const close = b.lastClose;
    const ma200 = b.ma200;
    const vsMa = isNum(close) && isNum(ma200)
      ? `${Number(close) >= Number(ma200) ? '高于' : '低于'} MA200 ${fmtPrice(ma200)}（${fmtDist((Number(close) / Number(ma200) - 1) * 100)}）`
      : '—';
    const prot = typeof b.aboveMa200 === 'boolean'
      ? `<span class="sl-prot ${b.aboveMa200 ? 'is-on' : 'is-off'}">${b.aboveMa200 ? '多头保护开启' : '多头保护关闭'}</span>`
      : '';
    const boll = clampNum(b.bollPosPct, 0, 100);
    const items = [
      {
        label: '现价 / 涨跌',
        val: `<span class="sl-ind-strong">${esc(fmtPrice(close))}</span> <span class="sl-ind-chg ${dirCls(b.chgPct)}">${esc(fmtPct1(b.chgPct, true))}</span>`,
        sub: `<span class="sl-muted">${esc('最新收盘价')}</span>`,
      },
      {
        label: '相对 MA200',
        val: esc(vsMa),
        sub: prot,
      },
      {
        label: '均线 MA5 / 20 / 50 / 100',
        val: `<span class="sl-ma-grid"><span>5 <b>${esc(fmtPrice(b.ma5))}</b></span><span>20 <b>${esc(fmtPrice(b.ma20))}</b></span><span>50 <b>${esc(fmtPrice(b.ma50))}</b></span><span>100 <b>${esc(fmtPrice(b.ma100))}</b></span></span>`,
        sub: '',
      },
      {
        label: 'RSI(9) / RSI(14) / Connors RSI(1)',
        val: `<span class="sl-rsi-grid"><span>RSI9 <b>${esc(isNum(b.rsi9) ? Number(b.rsi9).toFixed(1) : '—')}</b></span><span>RSI14 <b>${esc(isNum(b.rsi14) ? Number(b.rsi14).toFixed(1) : '—')}</b></span><span>RSI1 <b>${esc(isNum(b.rsi1) ? Number(b.rsi1).toFixed(1) : '—')}</b></span></span>`,
        sub: '',
      },
      {
        label: 'MACD(8,26) 柱状图',
        val: `<span class="sl-ind-strong ${dirCls(b.macdHist)}">${esc(fmtNum2(b.macdHist))}</span>`,
        sub: `<span class="sl-muted">DIF ${esc(fmtNum2(b.macdDif))} · DEA ${esc(fmtNum2(b.macdDea))}</span>`,
      },
      {
        label: '布林带(30,1.5) 位置%',
        val: `<span class="sl-ind-strong">${esc(isNum(b.bollPosPct) ? `${Math.round(Number(b.bollPosPct))}%` : '—')}</span>`,
        sub: `<span class="sl-mini-bar" aria-hidden="true"><span style="width:${boll.toFixed(1)}%"></span></span>`,
      },
    ];
    return `<div class="sl-ind">${items.map((it) => `<div class="sl-ind-item">
      <div class="sl-ind-label">${esc(it.label)}</div>
      <div class="sl-ind-val">${it.val}</div>
      ${it.sub ? `<div class="sl-ind-sub">${it.sub}</div>` : ''}
    </div>`).join('')}</div>`;
  }

  function actionListHtml(list, emptyText) {
    if (!Array.isArray(list) || !list.length) {
      return `<div class="sl-card-empty">${esc(emptyText)}</div>`;
    }
    return `<div class="sl-action-list">${list.map((it) => {
      const live = it || {};
      const change = `${fmtPos(live.prevPosPct)} → ${fmtPos(live.posPct)}`;
      return `<div class="sl-action-item">
        <div class="sl-action-top">
          <span class="sl-id sl-id-sm">${esc(live.id || '')}</span>
          <span class="sl-action-name">${esc(live.name || '')}</span>
        </div>
        <div class="sl-action-pos ${toneText(live.zone)}">${esc(change)} · ${esc(live.action || '')}</div>
        ${live.triggerHint ? `<div class="sl-action-hint">${esc(live.triggerHint)}</div>` : ''}
      </div>`;
    }).join('')}</div>`;
  }

  function nearListHtml(list) {
    if (!Array.isArray(list) || !list.length) {
      return '<div class="sl-card-empty">暂无临界预警：当前没有策略接近触发阈值</div>';
    }
    return `<div class="sl-action-list">${list.map((it) => {
      const dir = it.kind === 'buy' ? '接近加仓' : '接近减仓';
      const dirClsName = it.kind === 'buy' ? 'sl-text-up' : 'sl-text-down';
      return `<div class="sl-action-item">
        <div class="sl-action-top">
          <span class="sl-id sl-id-sm">${esc(it.id || '')}</span>
          <span class="sl-near-dir ${dirClsName}">${esc(dir)}</span>
          <span class="sl-near-price">触发 ${esc(fmtPrice(it.triggerPrice))}</span>
          ${isNum(it.distPct) ? `<span class="sl-near-dist">${esc(fmtDist(it.distPct))}</span>` : ''}
        </div>
        <div class="sl-action-name">${esc(it.name || '')}</div>
        ${it.triggerHint ? `<div class="sl-action-hint">${esc(it.triggerHint)}</div>` : ''}
      </div>`;
    }).join('')}</div>`;
  }

  function consensusHtml(action, st) {
    const a = action || {};
    const levMode = st && st.lev === 'lev_long' ? 'lev_long' : (st && st.lev === 'nolev' ? 'nolev' : 'all');
    const noLev = isNum(a.noLevConsensusPct) ? Number(a.noLevConsensusPct) : null;
    const lev = isNum(a.levConsensusPct) ? Number(a.levConsensusPct) : null;
    const levLong = isNum(a.levLongConsensusPct) ? Number(a.levLongConsensusPct) : null;
    const pctText = (v) => (v == null ? '—' : `${Math.round(v)}%`);
    const mainVal = levMode === 'lev_long' ? levLong : noLev;
    const barW = levMode === 'lev_long'
      ? clampNum(levLong, 0, 200) / 2
      : clampNum(noLev, 0, 100);
    const cap = levMode === 'lev_long' ? '杠杆做多（不做空）共识仓位' : '不加杠杆稳健共识仓位';
    let refRow;
    if (levMode === 'lev_long') {
      refRow = `<span>全部杠杆（含做空）参考仓位 <b class="${lev != null && lev < 0 ? 'sl-text-down' : 'sl-text-up'}">${esc(pctText(lev))}</b></span>`;
    } else if (levMode === 'all') {
      refRow = `<span>杠杆做多（不做空）参考仓位 <b class="sl-text-up">${esc(pctText(levLong))}</b></span>
        <span>放开杠杆（含做空）参考仓位 <b class="${lev != null && lev < 0 ? 'sl-text-down' : 'sl-text-up'}">${esc(pctText(lev))}</b></span>`;
    } else {
      refRow = `<span>放开杠杆参考仓位 <b class="${lev != null && lev < 0 ? 'sl-text-down' : 'sl-text-up'}">${esc(pctText(lev))}</b></span>`;
    }
    const verdict = (a.verdictByScope && a.verdictByScope[levMode]) || a.verdictText || '暂无结论';
    return `<div class="sl-consensus-main">
        <span class="sl-consensus-num">${esc(pctText(mainVal))}</span>
        <span class="sl-consensus-cap">${esc(cap)}</span>
      </div>
      <div class="sl-consensus-bar" aria-hidden="true"><span style="width:${barW.toFixed(1)}%"></span></div>
      <div class="sl-consensus-row">
        ${refRow}
        <span class="sl-risk-tag">高波动风险 · 仅供参考</span>
      </div>
      <div class="sl-verdict">${esc(verdict)}</div>`;
  }

  function decisionCardsHtml(st, sym, action) {
    const a = action || {};
    const buyNow = (Array.isArray(a.buyNow) ? a.buyNow : []).filter((x) => levOk(st, x));
    const sellNow = (Array.isArray(a.sellNow) ? a.sellNow : []).filter((x) => levOk(st, x));
    const nearBuy = (Array.isArray(a.nearBuy) ? a.nearBuy : []).map((x) => ({ ...x, kind: 'buy' }));
    const nearSell = (Array.isArray(a.nearSell) ? a.nearSell : []).map((x) => ({ ...x, kind: 'sell' }));
    const near = nearBuy.concat(nearSell)
      .filter((x) => levOk(st, x))
      .sort((x, y) => {
        const dx = isNum(x.distPct) ? Math.abs(Number(x.distPct)) : 999;
        const dy = isNum(y.distPct) ? Math.abs(Number(y.distPct)) : 999;
        return dx - dy;
      })
      .slice(0, 3);
    return `<div class="sl-cards">
      <div class="sl-card-box sl-card-buy">
        <div class="sl-card-head">
          <span class="sl-card-dot sl-dot-up" aria-hidden="true"></span>
          <span class="sl-card-title">今日可加仓 / 买入策略</span>
          <span class="sl-card-count">${buyNow.length}</span>
        </div>
        ${actionListHtml(buyNow, '今日无新增买入信号，不追高')}
      </div>
      <div class="sl-card-box sl-card-sell">
        <div class="sl-card-head">
          <span class="sl-card-dot sl-dot-down" aria-hidden="true"></span>
          <span class="sl-card-title">今日可减仓 / 卖出策略</span>
          <span class="sl-card-count">${sellNow.length}</span>
        </div>
        ${actionListHtml(sellNow, '今日无减仓 / 止损信号')}
      </div>
      <div class="sl-card-box sl-card-warn">
        <div class="sl-card-head">
          <span class="sl-card-dot sl-dot-warn" aria-hidden="true"></span>
          <span class="sl-card-title">临界预警 · 即将命中</span>
          <span class="sl-card-count">${near.length}</span>
        </div>
        ${nearListHtml(near)}
      </div>
      <div class="sl-card-box sl-card-consensus">
        <div class="sl-card-head">
          <span class="sl-card-dot sl-dot-sky" aria-hidden="true"></span>
          <span class="sl-card-title">策略共识目标仓位</span>
          <span class="sl-card-sym">${esc(sym.toUpperCase())}</span>
        </div>
        ${consensusHtml(a, st)}
      </div>
    </div>`;
  }

  /* ---------------- 区域 B / C：策略库与展开详情 ---------------- */

  function perfHtml(d, symLabel) {
    const x = d || {};
    const beat = isNum(x.beatYears) && isNum(x.totalYears)
      ? `${Math.round(Number(x.beatYears))}/${Math.round(Number(x.totalYears))}`
      : '—';
    const beatCls = isNum(x.beatYears) && isNum(x.totalYears) && Number(x.totalYears) > 0
      ? (Number(x.beatYears) * 2 >= Number(x.totalYears) ? 'sl-text-up' : 'sl-text-down')
      : 'sl-muted';
    return `<div class="sl-perf">
      <div class="sl-perf-sym">${esc(symLabel)}</div>
      <div class="sl-perf-top"><span class="sl-perf-beat ${beatCls}">跑赢 ${esc(beat)}</span><span class="sl-perf-dd">回撤 ${esc(fmtPctAbs(x.maxDrawdownPct))}</span></div>
      <div class="sl-perf-cum ${dirCls(x.cumReturnPct)}">累计 ${esc(fmtPct1(x.cumReturnPct, true))}</div>
    </div>`;
  }

  function oosBadge(pass) {
    const label = pass ? '通过' : '未通过';
    return `<span class="sl-oos ${pass ? 'is-pass' : 'is-fail'}" title="${label}" aria-label="${label}">${pass ? '✅' : '❌'}</span>`;
  }

  function oosHtml(d) {
    const x = d || {};
    const pass = x.oosPassed === true;
    return `<div class="sl-oos-wrap">
      ${oosBadge(pass)}
      <div class="sl-oos-sub">超额 ${esc(fmtPct1(x.oosExcessPct, true))}</div>
      <div class="sl-oos-sub">回撤 ${esc(fmtPctAbs(x.oosMaxDrawdownPct))}</div>
    </div>`;
  }

  function signalLine(symKey, s, activeSym) {
    const { live, zone } = strategySymbol(s, symKey);
    const strong = symKey === activeSym;
    const has = isNum(live.posPct) || live.action;
    return `<div class="sl-sig ${strong ? 'is-active' : ''}">
      <span class="sl-sig-sym">${esc(symKey.toUpperCase())}</span>
      <span class="sl-sig-pos ${toneText(zone)}">${esc(fmtPos(live.posPct))}</span>
      <span class="sl-sig-act ${toneText(zone)}">${esc(has ? (live.action || '—') : '—')}</span>
    </div>`;
  }

  function triggerCellHtml(s, live) {
    const hint = live.triggerHint || '—';
    const meta = [];
    if (isNum(live.triggerPrice)) meta.push(`触发 ${fmtPrice(live.triggerPrice)}`);
    if (isNum(live.distPct)) meta.push(`距触发 ${fmtDist(live.distPct)}`);
    return `<div class="sl-trigger-hint" title="${esc(hint)}">${esc(hint)}</div>
      <div class="sl-trigger-meta">
        ${meta.length ? `<span class="sl-trigger-meta-vals">${esc(meta.join(' · '))}</span>` : ''}
        <span class="sl-params">${esc(s.paramsSummary || '')}</span>
      </div>`;
  }

  function ruleChecksHtml(live) {
    const checks = Array.isArray(live.ruleChecks) ? live.ruleChecks : [];
    if (!checks.length) return '<div class="sl-muted sl-detail-note">暂无实时条件明细</div>';
    const states = {
      met: { cls: 'is-met', mark: '✓', label: '已满足' },
      confirmed: { cls: 'is-confirmed', mark: '✓', label: '已确认' },
      pending: { cls: 'is-pending', mark: '…', label: '确认中' },
      idle: { cls: 'is-idle', mark: '—', label: '维持中' },
      unmet: { cls: 'is-unmet', mark: '✗', label: '未满足' },
    };
    return `<div class="sl-checks">${checks.map((c) => {
      const met = c && c.met === true;
      const key = c && states[c.state] ? c.state : (met ? 'met' : 'unmet');
      const info = states[key];
      return `<div class="sl-check ${info.cls}">
        <span class="sl-check-mark" aria-hidden="true">${info.mark}</span>
        <span class="sl-check-text">${esc(c && c.text || '')}</span>
        <span class="sl-check-state">${info.label}</span>
      </div>`;
    }).join('')}</div>`;
  }

  function triggerPillsHtml(live) {
    const rows = [];
    if (isNum(live.buyTriggerPrice)) rows.push(['买入触发', fmtPrice(live.buyTriggerPrice), 'up']);
    if (isNum(live.sellTriggerPrice)) rows.push(['卖出触发', fmtPrice(live.sellTriggerPrice), 'down']);
    if (isNum(live.triggerPrice)
      && live.triggerPrice !== live.buyTriggerPrice
      && live.triggerPrice !== live.sellTriggerPrice) {
      rows.push(['最近触发', fmtPrice(live.triggerPrice), 'warn']);
    }
    if (!rows.length) return '<div class="sl-muted sl-detail-note">当前无待触发价位</div>';
    return `<div class="sl-trigger-pills">
      ${rows.map(([label, val, tone]) => `<span class="sl-tprice sl-tone-${tone}"><span class="sl-tprice-lbl">${esc(label)}</span><b>${esc(val)}</b></span>`).join('')}
      ${isNum(live.distPct) ? `<span class="sl-tprice-dist">距触发 ${esc(fmtDist(live.distPct))}</span>` : ''}
    </div>`;
  }

  function validationHtml(d, period) {
    const x = d || {};
    const p = period || {};
    const pass = x.oosPassed === true;
    return `<div class="sl-val-card">
        <div class="sl-val-title">训练期 ${esc(p.trainRange || '2021~2025')}</div>
        <div class="sl-val-main">策略累计 <b class="${dirCls(x.trainReturnPct)}">${esc(fmtPct1(x.trainReturnPct, true))}</b></div>
        <div class="sl-val-lines">
          <span>买入持有 ${esc(fmtPct1(x.trainBhReturnPct, true))}</span>
          <span>策略回撤 ${esc(fmtPctAbs(x.trainMaxDrawdownPct))}</span>
        </div>
      </div>
      <div class="sl-val-card">
        <div class="sl-val-title">样本外 ${esc(p.oosStart || '2026-01-01')} 至今 ${oosBadge(pass)}</div>
        <div class="sl-val-main">策略累计 <b class="${dirCls(x.oosReturnPct)}">${esc(fmtPct1(x.oosReturnPct, true))}</b></div>
        <div class="sl-val-lines">
          <span>买入持有 ${esc(fmtPct1(x.oosBhReturnPct, true))}</span>
          <span>超额 ${esc(fmtPct1(x.oosExcessPct, true))}</span>
          <span>策略回撤 ${esc(fmtPctAbs(x.oosMaxDrawdownPct))} / 买入持有 ${esc(fmtPctAbs(x.oosBhMaxDrawdownPct))}</span>
        </div>
      </div>`;
  }

  function yearlyToolsHtml(yearly, key, showAll) {
    const list = Array.isArray(yearly) ? yearly : [];
    if (!list.length) return '';
    const label = showAll ? '收起' : `展开全部 (${list.length})`;
    return `<button type="button" class="sl-yearly-toggle" data-sl-yearly-toggle="${esc(key)}" aria-expanded="${showAll ? 'true' : 'false'}">${esc(label)}</button>`;
  }

  function yearlyHtml(yearly, symLabel, showAll) {
    if (!Array.isArray(yearly) || !yearly.length) {
      return '<div class="sl-muted sl-detail-note">暂无逐年数据</div>';
    }
    const rows = showAll ? yearly : yearly.filter((y) => y && y.beat === true);
    if (!rows.length) {
      return '<div class="sl-muted sl-detail-note">暂无强于买入持有的年份，点击右上角「展开全部」查看全部年份</div>';
    }
    let maxAbs = 1;
    for (const y of rows) {
      maxAbs = Math.max(maxAbs, Math.abs(Number(y && y.stratPct) || 0), Math.abs(Number(y && y.bhPct) || 0));
    }
    const sym = symLabel || 'QQQ';
    return `<div class="sl-yearly-legend">
        <span><i class="sl-lg sl-lg-strat"></i>策略</span>
        <span><i class="sl-lg sl-lg-bh"></i>买入持有</span>
        <span class="sl-muted">✓ 跑赢 / ✗ 落后</span>
      </div>
      <div class="sl-yearly">
        <div class="sl-yr sl-yr-head" aria-hidden="true">
          <div></div>
          <div></div>
          <div class="sl-yr-vals"><span>全年 ${esc(sym)}</span><span>策略</span></div>
          <div></div>
        </div>
        ${rows.map((y) => {
          const sv = Number(y && y.stratPct) || 0;
          const bv = Number(y && y.bhPct) || 0;
          const sw = sv === 0 ? 0 : Math.max(Math.abs(sv) / maxAbs * 100, 2);
          const bw = bv === 0 ? 0 : Math.max(Math.abs(bv) / maxAbs * 100, 2);
          const beat = y && y.beat === true;
          const sTone = sv < 0 ? 'sl-bar-down' : 'sl-bar-up';
          return `<div class="sl-yr">
            <div class="sl-yr-year">${esc(y && y.year != null ? String(y.year) : '')}</div>
            <div class="sl-yr-bars">
              <div class="sl-yr-line"><span class="sl-yr-bar sl-yr-bar-strat ${sTone}" style="width:${sw.toFixed(1)}%"></span></div>
              <div class="sl-yr-line"><span class="sl-yr-bar sl-yr-bar-bh" style="width:${bw.toFixed(1)}%"></span></div>
            </div>
            <div class="sl-yr-vals">
              <span class="sl-muted">${esc(fmtPct1(bv, true))}</span>
              <span class="${sv > 0 ? 'sl-text-up' : sv < 0 ? 'sl-text-down' : 'sl-muted'}">${esc(fmtPct1(sv, true))}</span>
            </div>
            <div class="sl-yr-mark ${beat ? 'is-beat' : 'is-lose'}" title="${beat ? '跑赢买入持有' : '落后买入持有'}">${beat ? '✓' : '✗'}</div>
          </div>`;
        }).join('')}
      </div>`;
  }

  function detailHtml(s, sym, groupLabel, period, st) {
    const { data: d, live, zone, zoneLabel } = strategySymbol(s, sym);
    const symLabel = sym.toUpperCase();
    const positionLine = `${live.zoneLabel || zoneLabel} · 仓位 ${fmtPos(live.posPct)}（前值 ${fmtPos(live.prevPosPct)}）· ${live.action || '不动'}`;
    const yearlyKey = `${s.id}:${sym}`;
    const showAllYears = st.yearlyFull.has(yearlyKey);
    return `<div class="sl-detail" id="sl-detail-${esc(s.id)}">
      <div class="sl-detail-head">
        <div class="sl-detail-idwrap">
          <span class="sl-id ${s.recommended ? 'is-rec' : ''}">${esc(s.id)}</span>
          <span class="sl-detail-name">${esc(s.name || '')}</span>
          <span class="sl-detail-sym">${esc(symLabel)} · ${esc(groupLabel || '')}</span>
        </div>
        ${zoneBadge(zone, zoneLabel)}
      </div>
      <div class="sl-detail-grid">
        <div class="sl-detail-block">
          <div class="sl-block-title">规则与条件核对 · ${esc(symLabel)}</div>
          <ul class="sl-rules">${(Array.isArray(s.rules) ? s.rules : []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
          ${ruleChecksHtml(live)}
        </div>
        <div class="sl-detail-block">
          <div class="sl-block-title">精准触发价 · 当前模拟信号</div>
          <div class="sl-live-summary">${esc(positionLine)}</div>
          ${triggerPillsHtml(live)}
          <div class="sl-trigger-full">${esc(live.triggerHint || '暂无触发提示')}</div>
          <div class="sl-detail-note">触发价为按当前指标反推的下一交易日收盘参考价；切换顶部 QQQ / SPY 可查看另一标的。</div>
        </div>
        <div class="sl-detail-block sl-detail-wide">
          <div class="sl-block-title">训练期 vs 样本外校验 · ${esc(symLabel)}</div>
          <div class="sl-val-grid">${validationHtml(d, period)}</div>
        </div>
        <div class="sl-detail-block sl-detail-wide">
          <div class="sl-block-head">
            <div class="sl-block-title">逐年收益对比 · ${esc(period && period.startYear != null ? period.startYear : 2011)}–${esc(period && period.endYear != null ? period.endYear : 2026)}（策略 vs 买入持有）</div>
            ${yearlyToolsHtml(d.yearly, yearlyKey, showAllYears)}
          </div>
          ${yearlyHtml(d.yearly, symLabel, showAllYears)}
        </div>
      </div>
    </div>`;
  }

  function rowHtml(s, st, sym, groupLabel, period) {
    const { live, zone, zoneLabel } = strategySymbol(s, sym);
    const open = st.expanded.has(s.id);
    const d = s[sym] || {};
    const pass = d.oosPassed === true;
    const detailId = `sl-detail-${esc(s.id)}`;
    return `<div class="sl-item ${open ? 'is-open' : ''}">
      <div class="sl-row${pass ? ' is-pass' : ''}" role="button" tabindex="0" data-sl-id="${esc(s.id)}" aria-expanded="${open}" aria-controls="${detailId}" aria-label="${esc(`${s.id} ${s.name || ''}，点击展开或收起详情`)}">
        <div class="sl-cell sl-cell-main">
          <div class="sl-main-top">
            <span class="sl-id ${s.recommended ? 'is-rec' : ''}">${esc(s.id)}</span>
            ${s.leveraged ? '<span class="sl-lev-tag">杠杆</span>' : ''}
            ${s.recommended ? '<span class="sl-rec-tag">推荐</span>' : ''}
          </div>
          <div class="sl-name">${esc(s.name || '')}</div>
          <div class="sl-crit">${esc(s.criterion || '')}</div>
        </div>
        <div class="sl-cell sl-cell-qqq">${perfHtml(s.qqq, 'QQQ')}</div>
        <div class="sl-cell sl-cell-spy">${perfHtml(s.spy, 'SPY')}</div>
        <div class="sl-cell sl-cell-oos">${oosHtml(d)}</div>
        <div class="sl-cell sl-cell-zone">${zoneBadge(zone, zoneLabel)}</div>
        <div class="sl-cell sl-cell-sig">${signalLine('qqq', s, sym)}${signalLine('spy', s, sym)}</div>
        <div class="sl-cell sl-cell-trigger">${triggerCellHtml(s, live)}</div>
        <div class="sl-cell sl-cell-chev"><span class="sl-chev" aria-hidden="true">▸</span></div>
      </div>
      ${open ? detailHtml(s, sym, groupLabel, period, st) : ''}
    </div>`;
  }

  function libraryHtml(st, sym, data, strategies, groups) {
    const levSet = strategies.filter((s) => levOk(st, s));
    const list = groups.map((g) => {
      const all = strategies.filter((s) => s.group === g.id);
      if (!all.length) return null;
      let visible = all.filter((s) => levOk(st, s));
      if (st.pill === 'action') visible = visible.filter((s) => isAction(s, sym));
      else if (st.pill === 'near') visible = visible.filter((s) => isNear(s, sym));
      else if (st.pill === 'rec') visible = visible.filter((s) => s.recommended === true);
      if (!visible.length) return null;
      return `<div class="sl-group">
        <div class="sl-group-head">
          <span class="sl-group-label">${esc(g.label || g.id)}</span>
          <span class="sl-group-count">${visible.length}/${all.length} 条</span>
        </div>
        ${visible.map((s) => rowHtml(s, st, sym, g.label || g.id, data.period || {})).join('')}
      </div>`;
    }).filter(Boolean);
    if (!list.length) {
      return '<div class="sl-empty"><div class="sl-empty-title">当前筛选条件下没有匹配策略</div><div class="sl-empty-sub">切换筛选胶囊或顶部杠杆口径查看全部策略。</div></div>';
    }

    const counts = {
      all: levSet.length,
      action: levSet.filter((s) => isAction(s, sym)).length,
      near: levSet.filter((s) => isNear(s, sym)).length,
      nolev: strategies.filter((s) => !s.leveraged).length,
      rec: levSet.filter((s) => s.recommended === true).length,
    };
    const isAllActive = st.pill === 'all' && (st.lev === 'all' || st.lev === 'lev_long');
    const isNoLevActive = st.pill === 'all' && st.lev === 'nolev';
    const pills = [
      ['all', `全部 (${counts.all})`, isAllActive],
      ['action', `今日加减仓 (${counts.action})`, st.pill === 'action'],
      ['near', `临界预警 (${counts.near})`, st.pill === 'near'],
      ['nolev', `不加杠杆 (${counts.nolev})`, isNoLevActive],
      ['rec', `仅看推荐 (${counts.rec})`, st.pill === 'rec'],
    ];
    const bench = data.benchmarks || {};
    const qqqCum = bench.qqq && bench.qqq.cumReturnPct;
    const spyCum = bench.spy && bench.spy.cumReturnPct;
    const p = data.period || {};
    return `<div class="sl-sec-head">
        <div class="sl-sec-title">16 年研究策略库 · ${esc(p.startYear != null ? p.startYear : 2011)}–${esc(p.endYear != null ? p.endYear : 2026)}</div>
        <div class="sl-bench">同期买入持有累计：QQQ <b class="${dirCls(qqqCum)}">${esc(fmtPct1(qqqCum, true))}</b> · SPY <b class="${dirCls(spyCum)}">${esc(fmtPct1(spyCum, true))}</b> · 共 ${esc(p.years != null ? p.years : 16)} 年（${esc(p.startYear != null ? p.startYear : 2011)}–${esc(p.endYear != null ? p.endYear : 2026)}）· 点击任意行展开规则、逐年表现与反推触发价</div>
      </div>
      <div class="sl-pills" role="group" aria-label="策略筛选">
        ${pills.map(([key, label, active]) => `<button type="button" class="sl-pill ${active ? 'is-active' : ''}" data-sl-pill="${key}" aria-pressed="${active}">${esc(label)}</button>`).join('')}
      </div>
      <div class="sl-table">
        <div class="sl-thead" aria-hidden="true">
          <div>策略 · 挑选标准</div>
          <div>QQQ 跑赢 / 累计 / 回撤</div>
          <div>SPY 跑赢 / 累计 / 回撤</div>
          <div>样本外校验</div>
          <div>当前命中区间</div>
          <div>当前模拟信号<br>(QQQ / SPY)</div>
          <div>距触发差值与核心参数</div>
          <div></div>
        </div>
        ${list.join('')}
      </div>`;
  }

  /* ---------------- 总渲染 ---------------- */

  function rootHtml(st, data) {
    const d = data || {};
    if (d.available === false || !Array.isArray(d.strategies) || !d.strategies.length) {
      const msg = d.error ? String(d.error) : '接口暂未返回有效的多策略回测数据';
      return `<div class="sl-root">
        <div class="sl-empty">
          <div class="sl-empty-title">多策略回测数据暂不可用</div>
          <div class="sl-empty-sub">${esc(msg)}</div>
        </div>
      </div>`;
    }
    const sym = st.symbol === 'spy' ? 'spy' : 'qqq';
    const symLabel = sym.toUpperCase();
    const period = d.period || {};
    const bench = (d.benchmarks && d.benchmarks[sym]) || {};
    const action = (d.actionSummary && d.actionSummary[sym]) || {};
    const strategies = d.strategies;
    const groups = Array.isArray(d.groups) ? d.groups : [];
    const asOfText = d.asOf
      ? `截至 ${d.asOf}${d.intradayApplied ? '（盘中叠加最新价）' : '（收盘口径）'}`
      : '日期未知';
    const trainText = period.trainRange || period.oosStart
      ? `训练 ${period.trainRange || '—'} → 实盘检验 ${period.oosStart || '—'} 至今`
      : '';
    const errors = Array.isArray(d.errors) ? d.errors.filter(Boolean) : [];
    const notice = (d.stale || errors.length)
      ? `<div class="sl-notice" role="status">
          ${d.stale ? '<span class="sl-notice-tag">缓存快照</span>' : ''}
          <span>${esc(errors.length ? errors.join('；') : '上游数据暂不可用，当前展示上次缓存的回测快照。')}</span>
        </div>`
      : '';
    return `<div class="sl-root">
      ${notice}
      <div class="sl-top">
        <div class="sl-status">
          <span class="sl-badge ${d.intradayApplied ? 'is-live' : ''}">${esc(asOfText)}</span>
          ${trainText ? `<span class="sl-badge sl-badge-muted">${esc(trainText)}</span>` : ''}
          ${d.stale ? '<span class="sl-badge sl-badge-warn">数据降级 · stale</span>' : ''}
        </div>
        <div class="sl-controls">
          <div class="sl-seg" role="group" aria-label="标的切换">
            <button type="button" class="sl-seg-btn ${sym === 'qqq' ? 'is-active' : ''}" data-sl-sym="qqq" aria-pressed="${sym === 'qqq'}">QQQ</button>
            <button type="button" class="sl-seg-btn ${sym === 'spy' ? 'is-active' : ''}" data-sl-sym="spy" aria-pressed="${sym === 'spy'}">SPY</button>
          </div>
          <div class="sl-seg" role="group" aria-label="杠杆口径">
            <button type="button" class="sl-seg-btn ${st.lev === 'nolev' ? 'is-active' : ''}" data-sl-lev="nolev" aria-pressed="${st.lev === 'nolev'}">不加杠杆（稳健）</button>
            <button type="button" class="sl-seg-btn ${st.lev === 'lev_long' ? 'is-active' : ''}" data-sl-lev="lev_long" aria-pressed="${st.lev === 'lev_long'}">杠杆做多（不做空）</button>
            <button type="button" class="sl-seg-btn ${st.lev === 'all' ? 'is-active' : ''}" data-sl-lev="all" aria-pressed="${st.lev === 'all'}">全部（含杠杆做空）</button>
          </div>
        </div>
      </div>
      <div class="sl-overview">
        <div class="sl-eyebrow">REALTIME DECISION · 当前实时命中与加减仓决策</div>
        <div class="sl-overview-title">${esc(symLabel)} 当前指标读数与四格决策</div>
        ${indicatorStripHtml(bench)}
        ${decisionCardsHtml(st, sym, action)}
      </div>
      ${libraryHtml(st, sym, d, strategies, groups)}
    </div>`;
  }

  function renderRoot(container, st) {
    container.innerHTML = rootHtml(st, st.data);
  }

  function toggleRow(st, id) {
    if (!id) return;
    if (st.expanded.has(id)) st.expanded.delete(id);
    else st.expanded.add(id);
  }

  function onContainerClick(e) {
    const container = e.currentTarget;
    const st = STATES.get(container);
    if (!st) return;
    const target = e.target && e.target.closest ? e.target : null;
    if (!target) return;
    const symBtn = target.closest('[data-sl-sym]');
    if (symBtn) {
      const v = symBtn.getAttribute('data-sl-sym');
      if (v === 'qqq' || v === 'spy') {
        st.symbol = v;
        renderRoot(container, st);
      }
      return;
    }
    const levBtn = target.closest('[data-sl-lev]');
    if (levBtn) {
      const v = levBtn.getAttribute('data-sl-lev');
      if (v === 'nolev' || v === 'lev_long' || v === 'all') {
        st.lev = v;
        st.pill = 'all';
        renderRoot(container, st);
      }
      return;
    }
    const pillBtn = target.closest('[data-sl-pill]');
    if (pillBtn) {
      const v = pillBtn.getAttribute('data-sl-pill');
      if (v === 'all') {
        st.pill = 'all';
        if (st.lev === 'nolev') st.lev = 'all';
      } else if (v === 'nolev') {
        st.lev = 'nolev';
        st.pill = 'all';
      } else if (v === 'action' || v === 'near' || v === 'rec') {
        st.pill = v;
      }
      renderRoot(container, st);
      return;
    }
    const yearlyBtn = target.closest('[data-sl-yearly-toggle]');
    if (yearlyBtn) {
      const key = yearlyBtn.getAttribute('data-sl-yearly-toggle') || '';
      if (st.yearlyFull.has(key)) st.yearlyFull.delete(key);
      else st.yearlyFull.add(key);
      renderRoot(container, st);
      return;
    }
    const row = target.closest('.sl-row[data-sl-id]');
    if (row) {
      toggleRow(st, row.getAttribute('data-sl-id'));
      renderRoot(container, st);
    }
  }

  function onContainerKey(e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target && e.target.closest ? e.target : null;
    if (!target) return;
    const row = target.closest('.sl-row[data-sl-id]');
    if (!row || target !== row) return;
    e.preventDefault();
    const st = STATES.get(e.currentTarget);
    if (!st) return;
    toggleRow(st, row.getAttribute('data-sl-id'));
    renderRoot(e.currentTarget, st);
  }

  function ensureState(container) {
    let st = STATES.get(container);
    if (st) return st;
    st = {
      symbol: 'qqq',
      lev: 'lev_long',
      pill: 'all',
      expanded: new Set(),
      yearlyFull: new Set(),
      data: null,
    };
    STATES.set(container, st);
    container.addEventListener('click', onContainerClick);
    container.addEventListener('keydown', onContainerKey);
    return st;
  }

  function render(container, data) {
    if (!container) return;
    const st = ensureState(container);
    st.data = data || {};
    renderRoot(container, st);
  }

  global.SiteStrategyLab = { render };
})(window);
