// QQQ 三大稳健策略组件（共享：旧页 /etf 与五风格主题页；挂在模块 1 下方、中期选举之前）。
// 数据只读 /api/qqq-top3-strategy；手写 SVG，配色只走 qqq-top3-strategy.css 的 --q3s-* token。
(function () {
  'use strict';

  const TITLE = 'QQQ 三大稳健策略：超级趋势 / 50-20 均线 / 海龟突破';
  const DESC = '近 2 年 QQQ 走势、三策略触发点位与可执行仓位计划';
  const COST_KEY = '__qqq_top3_cost_v1';
  const RANGES = [['6M', '6M', 126], ['1Y', '1Y', 252], ['2Y', '2Y', 504]];
  const LAYERS = [
    ['supertrend', '超级趋势线'],
    ['ma', 'MA50 / MA20'],
    ['turtle', '海龟通道'],
    ['signals', '加减仓信号'],
  ];
  const STRATS = ['supertrend', 'ma50_20', 'turtle'];
  const STAT_KEYS = ['annualized', 'maxDrawdown', 'calmar', 'beatYears'];
  const STAT_HEAD = ['年化', '最大回撤', '年化÷回撤', '跑赢年数'];
  const DISCLAIMER = '以上为近期样本的净值与回撤对照，未计交易税费与滑点；策略信号与仓位计划仅供参考，不构成投资建议';

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(d)}%`);
  const ratio = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(d));
  const dateShort = (s) => String(s || '').replace(/^\d{4}-/, '');
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const toneOf = (v) => (v == null || !Number.isFinite(Number(v)) || Math.abs(Number(v)) < 0.005 ? 'flat' : Number(v) > 0 ? 'up' : 'down');
  const signalLabel = (sig) => (sig === 'long' || sig === 1 ? '看多' : '看空');
  const SOURCE_LABEL = { tencent: '腾讯', sina: '新浪', yahoo: 'Yahoo', eastmoney: '东方财富', sqlite: 'SQLite' };
  const sourceLabel = (s) => String(s || 'tencent').split('+').map((x) => SOURCE_LABEL[x] || x).join(' + ');

  function readCost() {
    try {
      const raw = Number(localStorage.getItem(COST_KEY));
      return Number.isFinite(raw) && raw > 0 ? raw : null;
    } catch (e) { return null; }
  }
  function saveCost(v) {
    try { localStorage.setItem(COST_KEY, String(v)); } catch (e) { /* ignore */ }
  }

  function initState(host, data) {
    const saved = readCost();
    host._q3sState = {
      view: 'trend',
      range: '1Y',
      layers: { supertrend: true, ma: true, turtle: true, signals: true },
      cost: saved || (data && data.positionPlan && data.positionPlan.defaultCost) || (data && data.latest && data.latest.close) || 0,
      costTouched: !!saved,
    };
  }

  function trendSlice(data, range) {
    const w = data && data.chart && data.chart.window2y;
    if (!w || !Array.isArray(w.dates) || !w.dates.length) return null;
    const def = RANGES.find((r) => r[0] === range) || RANGES[1];
    const n = w.dates.length;
    const start = Math.max(0, n - def[2]);
    const sl = (arr) => (Array.isArray(arr) ? arr.slice(start) : null);
    const states = {};
    for (const k of STRATS) {
      const st = (w.states && w.states[k]) || {};
      states[k] = {
        signal: sl(st.signal),
        exposure: sl(st.exposure),
      };
    }
    const signals = {};
    for (const k of STRATS) {
      const list = (w.signals && w.signals[k]) || [];
      signals[k] = list.filter((x) => x.i >= start).map((x) => ({ ...x, i: x.i - start }));
    }
    return {
      dates: sl(w.dates), close: sl(w.close), ma20: sl(w.ma20), ma50: sl(w.ma50), ma200: sl(w.ma200),
      supertrend: sl(w.supertrend), donchian10H: sl(w.donchian10H), donchian5L: sl(w.donchian5L),
      states, signals, levels: w.levels || (data.chart && data.chart.levels) || {},
      start,
    };
  }

  function renderTop(data) {
    const lat = data.latest;
    const cards = STRATS.map((k) => {
      const s = lat.strategies[k];
      const trig = s.nextTrigger || {};
      let lines = [];
      if (k === 'supertrend') {
        lines = [
          `<div class="q3s-kv"><span>翻转触发价</span><b class="q3s-sky">$${esc(num(trig.flipPrice, 2))}</b><em class="${toneOf(trig.flipDistancePct)}">${esc(pct(trig.flipDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>连续确认</span><b>${esc(String(trig.streakDays ?? s.streakDays ?? '—'))} 天${esc(signalLabel(trig.confirmedDir || s.signal))}</b></div>`,
          `<div class="q3s-kv"><span>当前口径</span><span>${esc((trig.rawDir || s.rawSignal) === 'long' ? '原始向上' : '原始向下')} / ${esc(signalLabel(trig.confirmedDir || s.signal))}</span></div>`,
        ];
      } else if (k === 'ma50_20') {
        lines = [
          `<div class="q3s-kv"><span>看多站上 MA50</span><b class="q3s-amber">$${esc(num(trig.longPrice, 2))}</b><em class="${toneOf(trig.longDistancePct)}">${esc(pct(trig.longDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>看空跌破 MA20</span><b class="q3s-amber2">$${esc(num(trig.shortPrice, 2))}</b><em class="${toneOf(trig.shortDistancePct)}">${esc(pct(trig.shortDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>均线位置</span><span>MA50 $${esc(num(trig.ma50, 2))} · MA20 $${esc(num(trig.ma20, 2))}</span></div>`,
        ];
      } else {
        lines = [
          `<div class="q3s-kv"><span>突破 10 日高</span><b class="q3s-purple">$${esc(num(trig.breakoutPrice, 2))}</b><em class="${toneOf(trig.breakoutDistancePct)}">${esc(pct(trig.breakoutDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>防守 5 日低</span><b class="q3s-cyan">$${esc(num(trig.exitPrice, 2))}</b><em class="${toneOf(trig.exitDistancePct)}">${esc(pct(trig.exitDistancePct))}</em></div>`,
          `<div class="q3s-kv"><span>2ATR 止损</span><b class="q3s-down">$${esc(num(trig.stopPrice, 2))}</b><em class="${toneOf(trig.stopDistancePct)}">${esc(pct(trig.stopDistancePct))}</em></div>`,
        ];
      }
      const sigTone = s.signal === 'long' ? 'long' : 'short';
      return `<article class="q3s-card q3s-card-${esc(k)}" data-q3s-card="${esc(k)}">
        <div class="q3s-card-head">
          <div><h4>${esc(s.name || k)}</h4><span class="q3s-card-reason">${esc(s.reason || '')}</span></div>
          <span class="q3s-badge q3s-badge-${esc(sigTone)}">${esc(s.badge || signalLabel(s.signal))}</span>
        </div>
        <div class="q3s-card-meta">
          <span>建议仓位 <b>${esc(String(s.positionPct ?? '—'))}%</b></span>
          <span>持仓成本 <b>$${esc(num(s.cost, 2))}</b></span>
        </div>
        <div class="q3s-card-lines">${lines.join('')}</div>
      </article>`;
    }).join('');

    return `<div class="q3s-top">
      <div class="q3s-top-meta">
        <div class="q3s-top-title"><span class="q3s-dot"></span>QQQ 最新收盘 <b>$${esc(num(lat.close, 2))}</b>
          <em class="${toneOf(lat.chgPct)}">${esc(pct(lat.chgPct))}</em>
          <span class="q3s-muted">${esc(lat.date || data.asOf || '')}</span>
        </div>
        <div class="q3s-top-sub">MA200 防线 <b>$${esc(num(lat.ma200, 2))}</b>（距现价 ${esc(pct(lat.ma200DistancePct))}） · 数据源 ${esc(sourceLabel(data.source))}${data.stale ? ' · 缓存兜底' : ''}</div>
      </div>
      <div class="q3s-cards">${cards}</div>
    </div>`;
  }

  function renderLayerBoxes(state) {
    return LAYERS.map(([k, label]) => `<label class="q3s-layer"><input type="checkbox" data-q3s-layer="${esc(k)}"${state.layers[k] ? ' checked' : ''}><span>${esc(label)}</span></label>`).join('');
  }

  function renderTrendPanel(data, state) {
    const w = data.chart && data.chart.window2y;
    const rangeTabs = RANGES.map(([k, label]) => `<button type="button" class="q3s-tab${state.range === k ? ' active' : ''}" data-q3s-range="${esc(k)}">${esc(label)}</button>`).join('');
    const L = state.layers || {};
    const legend = [
      ['close', 'QQQ 收盘', true], ['ma200', 'MA200 防线', true],
      ['st', '超级趋势线', L.supertrend], ['ma50', 'MA50', L.ma], ['ma20', 'MA20', L.ma],
      ['t10', '海龟 10H', L.turtle], ['t5', '海龟 5L', L.turtle],
    ].filter((x) => x[2]).map((x) => `<span class="q3s-lg-item"><i class="q3s-swatch q3s-sw-${esc(x[0])}"></i>${esc(x[1])}</span>`).join('');
    return `<div class="q3s-view-panel${state.view === 'trend' ? ' active' : ''}" data-q3s-panel="trend">
      <div class="q3s-panel-head">
        <div class="q3s-panel-title">QQQ 走势与三策略预测点位图 <span class="q3s-muted">（${esc((w && w.dates && w.dates[0]) || '')} 至 ${esc((w && w.dates && w.dates[w.dates.length - 1]) || '')} · 右侧虚线为下一交易日触发/防线参考）</span></div>
      </div>
      <div class="q3s-controls">
        <div class="q3s-seg" role="tablist" aria-label="走势时间范围">${rangeTabs}</div>
        <div class="q3s-layers">${renderLayerBoxes(state)}</div>
      </div>
      <div class="q3s-legend q3s-trend-legend">${legend}</div>
      <div class="q3s-chart-wrap q3s-trend-wrap" data-q3s-wrap="trend">
        <div class="q3s-chart-stage" data-q3s-stage></div>
        <div class="q3s-tip" data-q3s-tip hidden></div>
      </div>
      <div class="q3s-readout" data-q3s-readout="trend">悬停图表查看当日收盘、三策略状态与触发点位</div>
    </div>`;
  }

  function renderPerfPanel(data, state) {
    const bt = data.backtest || {};
    const head = STAT_HEAD.map((h) => `<th>${esc(h)}</th>`).join('');
    const row = (name, cls, stats) => {
      const st = stats || {};
      const cells = STAT_KEYS.map((k) => {
        if (k === 'annualized') return `<td>${esc(pct(st[k] == null ? null : st[k] * 100))}</td>`;
        if (k === 'maxDrawdown') return `<td>${esc(pct(st[k] == null ? null : st[k] * 100))}</td>`;
        if (k === 'calmar') return `<td>${esc(ratio(st[k], 2))}</td>`;
        return `<td>${esc(st[k] == null ? '—' : String(st[k]))}</td>`;
      }).join('');
      return `<tr class="q3s-stat-row ${esc(cls)}"><td class="q3s-stat-name"><span class="q3s-swatch q3s-sw-${esc(cls)}"></span>${esc(name)}</td>${cells}</tr>`;
    };
    const rows = [];
    if (bt.buyHold) rows.push(row(bt.buyHold.name || '一直拿着 QQQ', 'bh', bt.buyHold.stats));
    for (const k of STRATS) {
      const s = bt.strategies && bt.strategies[k];
      if (s) rows.push(row(s.name || k, k, s.stats));
    }
    const first = bt.dates && bt.dates[0];
    const last = bt.dates && bt.dates[bt.dates.length - 1];
    return `<div class="q3s-view-panel${state.view === 'perf' ? ' active' : ''}" data-q3s-panel="perf">
      <div class="q3s-panel-head">
        <div class="q3s-panel-title">净值与回撤对照 <span class="q3s-muted">（近端样本 ${esc(first || '')} 至 ${esc(last || '')} · 上图为对数净值「1 元变成多少」）</span></div>
      </div>
      <div class="q3s-chart-wrap q3s-perf-wrap" data-q3s-wrap="perf">
        <div class="q3s-chart-stage" data-q3s-stage></div>
        <div class="q3s-tip" data-q3s-tip hidden></div>
      </div>
      <div class="q3s-readout" data-q3s-readout="perf">悬停图表查看各策略净值与回撤</div>
      <div class="q3s-stat-table"><table><thead><tr><th>口径</th>${head}</tr></thead><tbody>${rows.join('')}</tbody></table></div>
      <div class="q3s-note">近期样本周频净值对照，未计交易税费与滑点；仅供参考。</div>
    </div>`;
  }

  function planBodyHtml(data, cost) {
    const lat = data.latest;
    const close = Number(lat.close);
    const c = Number(cost) > 0 ? Number(cost) : Number(data.positionPlan && data.positionPlan.defaultCost) || close;
    const pp = data.positionPlan || {};
    const takeMul = Number(pp.takeProfitMul) || 1.2;
    const coverMul = Number(pp.coverMul) || 0.95;
    const costTake = c * takeMul;
    const costCover = c * coverMul;
    const ma200 = Number(lat.ma200);
    const distTo = (p) => (p > 0 && close > 0 ? pct((p / close - 1) * 100) : '—');
    const toneTo = (p) => (p > 0 && close > 0 ? toneOf((p / close - 1) * 100) : 'flat');
    const st = lat.strategies.supertrend || {};
    const ma = lat.strategies.ma50_20 || {};
    const tu = lat.strategies.turtle || {};
    const stT = st.nextTrigger || {};
    const maT = ma.nextTrigger || {};
    const tuT = tu.nextTrigger || {};

    const planCards = [
      {
        key: 'supertrend', name: '超级趋势', s: st,
        add: `收盘翻转向上 / 触发价 $${num(stT.flipPrice, 2)}（${distTo(stT.flipPrice)}）`,
        reduce: `收盘跌破翻转价 $${num(stT.flipPrice, 2)}（${distTo(stT.flipPrice)}）`,
        extra: `原始方向 ${esc((stT.rawDir || st.rawSignal) === 'long' ? '向上' : '向下')} · 已连续确认 ${esc(String(stT.streakDays ?? st.streakDays ?? '—'))} 天（需连续 3 天）`,
      },
      {
        key: 'ma50_20', name: '50-20 均线', s: ma,
        add: `收盘站上 MA50 $${num(maT.longPrice, 2)}（${distTo(maT.longPrice)}）`,
        reduce: `收盘跌破 MA20 $${num(maT.shortPrice, 2)}（${distTo(maT.shortPrice)}）`,
        extra: `MA50 $${num(maT.ma50, 2)} · MA20 $${num(maT.ma20, 2)}；止盈后需等下一次新看多信号再补仓`,
      },
      {
        key: 'turtle', name: '海龟突破', s: tu,
        add: `突破 10 日高 $${num(tuT.breakoutPrice, 2)}（${distTo(tuT.breakoutPrice)}，周五收盘确认）`,
        reduce: `跌破 5 日低 $${num(tuT.exitPrice, 2)}（${distTo(tuT.exitPrice)}）或 2ATR 止损 $${num(tuT.stopPrice, 2)}（${distTo(tuT.stopPrice)}）`,
        extra: `下次周度检查 ${esc(tuT.nextCheckDate || '—')} · 最新建仓成本 $${num(tu.cost, 2)}`,
      },
    ];
    const cards = planCards.map((x) => {
      const s = x.s || {};
      return `<article class="q3s-plan-card">
        <div class="q3s-plan-card-head"><h4>${esc(x.name)}</h4><span class="q3s-badge q3s-badge-${s.signal === 'long' ? 'long' : 'short'}">${esc(s.badge || '')}</span></div>
        <div class="q3s-plan-status">当前仓位 <b>${esc(String(s.positionPct ?? '—'))}%</b> · 成本 <b>$${num(s.cost, 2)}</b></div>
        <div class="q3s-plan-row q3s-plan-add"><span>加至满仓</span><b>${esc(x.add)}</b></div>
        <div class="q3s-plan-row q3s-plan-reduce"><span>减至半仓</span><b>${esc(x.reduce)}</b></div>
        <div class="q3s-plan-extra">${esc(x.extra)}</div>
      </article>`;
    }).join('');

    const fullCount = STRATS.filter((k) => Number(lat.strategies[k] && lat.strategies[k].positionPct) >= 75).length;
    const halfCount = STRATS.length - fullCount;
    const addPts = [
      { name: '超趋翻转价', p: stT.flipPrice }, { name: 'MA50', p: maT.longPrice },
      { name: '海龟10H', p: tuT.breakoutPrice }, { name: '成本×0.95', p: costCover },
    ].filter((x) => Number.isFinite(Number(x.p)));
    const redPts = [
      { name: '超趋翻转价', p: stT.flipPrice }, { name: 'MA20', p: maT.shortPrice },
      { name: '海龟5L', p: tuT.exitPrice }, { name: '成本×1.20', p: costTake },
      { name: 'MA200防线', p: ma200 },
    ].filter((x) => Number.isFinite(Number(x.p)));
    const sortByDist = (arr) => arr.slice().sort((a, b) => Math.abs(Number(a.p) / close - 1) - Math.abs(Number(b.p) / close - 1));
    const nearestAdd = sortByDist(addPts)[0];
    const nearestRed = sortByDist(redPts)[0];
    const maAbove = Number.isFinite(ma200) && close >= ma200;

    return `
      <div class="q3s-plan-grid">
        ${cards}
        <article class="q3s-plan-card q3s-plan-shared">
          <div class="q3s-plan-card-head"><h4>通用成本纪律（三策略共用）</h4><span class="q3s-pill">成本 $${esc(num(c, 2))}</span></div>
          <div class="q3s-plan-row q3s-plan-add"><span>成本 -5% 补至满仓</span><b>$${esc(num(costCover, 2))}（${esc(distTo(costCover))}）</b></div>
          <div class="q3s-plan-row q3s-plan-reduce"><span>成本 +20% 止盈减半</span><b>$${esc(num(costTake, 2))}（${esc(distTo(costTake))}）</b></div>
          <div class="q3s-plan-row q3s-plan-ma200"><span>MA200 防线</span><b>$${esc(num(ma200, 2))}（${esc(distTo(ma200))}）</b></div>
          <div class="q3s-plan-extra q3s-plan-emph">只要收盘在 MA200 上方，即使策略看空也坚决不卖${maAbove ? `；当前收盘 $${num(close, 2)} 在 MA200 上方` : `；当前收盘 $${num(close, 2)} 低于 MA200（${distTo(ma200)}），仅当策略看空时触发减半`}</div>
        </article>
      </div>
      <div class="q3s-consensus">
        <div><span>当前共识</span><b>${fullCount}/3 满仓看多${halfCount ? ` · ${halfCount}/3 半仓` : ''} · 收盘${maAbove ? '站上' : '低于'} MA200 ${distTo(ma200)}</b></div>
        <div><span>最近加仓触发</span><b>${nearestAdd ? `${esc(nearestAdd.name)} $${num(nearestAdd.p, 2)}（${distTo(nearestAdd.p)}）` : '—'}</b></div>
        <div><span>最近减仓触发</span><b>${nearestRed ? `${esc(nearestRed.name)} $${num(nearestRed.p, 2)}（${distTo(nearestRed.p)}）` : '—'}</b></div>
      </div>`;
  }

  function renderPlanPanel(data, state) {
    const defCost = data.positionPlan && data.positionPlan.defaultCost;
    return `<section class="q3s-plan-panel" aria-label="仓位加仓减仓计划">
      <div class="q3s-panel-head">
        <div class="q3s-panel-title">仓位加仓 / 减仓计划点 <span class="q3s-muted">（输入你的 QQQ 持仓成本价，实时重算各触发价；默认取三策略建仓均价）</span></div>
      </div>
      <div class="q3s-plan-head">
        <label class="q3s-cost-label" for="q3sCostInput">我的 QQQ 持仓成本价</label>
        <div class="q3s-cost-input-wrap"><span>$</span><input id="q3sCostInput" type="number" inputmode="decimal" min="0" step="0.01" data-q3s-cost value="${esc(Number(state.cost || 0).toFixed(2))}" aria-label="QQQ 持仓成本价"><button type="button" class="q3s-reset-cost" data-q3s-cost-reset>恢复默认</button></div>
        <span class="q3s-cost-meta">默认成本 $${esc(num(defCost, 2))} · 现价 $${esc(num(data.latest.close, 2))}</span>
      </div>
      <div class="q3s-plan-body" data-q3s-plan-body>${planBodyHtml(data, state.cost)}</div>
      <div class="q3s-disclaimer">${esc(DISCLAIMER)}</div>
    </section>`;
  }

  function renderInner(data, state) {
    return `<div class="q3s-inner">
      ${renderTop(data)}
      <div class="q3s-chart-panel">
        <div class="q3s-view-tabs" role="tablist" aria-label="图表视图">
          <button type="button" class="q3s-vtab${state.view === 'trend' ? ' active' : ''}" data-q3s-view="trend">走势与预测点位图</button>
          <button type="button" class="q3s-vtab${state.view === 'perf' ? ' active' : ''}" data-q3s-view="perf">净值与回撤对比</button>
        </div>
        ${renderTrendPanel(data, state)}
        ${renderPerfPanel(data, state)}
      </div>
      ${renderPlanPanel(data, state)}
    </div>`;
  }

  function render(host) {
    if (!host || !host._q3sData) return;
    const data = host._q3sData;
    const state = host._q3sState;
    const onTheme = !!document.documentElement.dataset.pack;
    let wrap;
    if (!onTheme) {
      const prev = host.querySelector('#qqqTop3StrategyCard');
      const wasOpen = !!(prev && prev.open);
      const sum = window.EtfNode
        ? window.EtfNode.summaryHtml('⑥', TITLE, {
          pillHtml: `<span class="q3s-pill">${esc(state.view === 'trend' ? `${state.range} · 点位` : '净值对照')}</span>`,
          subHtml: `<span class="etp-node-sub">${esc(DESC)}</span>`,
        })
        : `<span class="etp-node-title">${esc(TITLE)}</span>`;
      host.innerHTML = `<details class="etp-fold etp-node-fold etf-page-node q3s-node" id="qqqTop3StrategyCard"${wasOpen ? ' open' : ''}>
        <summary class="etp-fold-summary">${sum}</summary>
        <div class="etp-fold-body etf-page-node-body">${renderInner(data, state)}</div>
      </details>`;
      wrap = host.querySelector('#qqqTop3StrategyCard');
    } else {
      host.innerHTML = `<div class="q3s-node q3s-theme-node">${renderInner(data, state)}</div>`;
      wrap = host.querySelector('.q3s-theme-node');
    }
    if (!wrap) return;
    requestAnimationFrame(() => {
      if (state.view === 'trend') paintTrend(host);
      else paintPerf(host);
    });
  }

  // ---------- SVG helpers ----------
  function xAxisTicks(dates, W, padL, padR) {
    const n = dates.length;
    if (!n) return [];
    const count = W < 560 ? 4 : 6;
    const out = [];
    for (let k = 0; k < count; k++) {
      const idx = count === 1 ? 0 : Math.round((k * (n - 1)) / (count - 1));
      if (out.length && out[out.length - 1].idx === idx) continue;
      out.push({ idx, label: dates[idx] });
    }
    return out;
  }

  function antiOverlapLabels(items, top, bottom, minGap) {
    const list = items.slice().sort((a, b) => a.y - b.y);
    let prev = top - minGap;
    for (const it of list) {
      if (it.y < prev + minGap) it.y = prev + minGap;
      prev = it.y;
    }
    let next = bottom + minGap;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].y > next - minGap) list[i].y = next - minGap;
      next = list[i].y;
    }
    for (const it of list) it.y = clamp(it.y, top, bottom);
    return list;
  }

  function bindHover(host) {
    if (host._q3sHoverBound) return;
    host._q3sHoverBound = true;
    host.addEventListener('pointermove', (ev) => {
      const wrap = ev.target.closest && ev.target.closest('.q3s-chart-wrap');
      if (!wrap || typeof wrap._q3sMove !== 'function') return;
      const rect = wrap._q3sRect || (wrap._q3sRect = wrap.getBoundingClientRect());
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      if (wrap._q3sRaf) return;
      wrap._q3sRaf = requestAnimationFrame(() => {
        wrap._q3sRaf = 0;
        wrap._q3sMove(px, py);
      });
    }, { passive: true });
    host.addEventListener('pointerleave', (ev) => {
      const wrap = ev.target.closest && ev.target.closest('.q3s-chart-wrap');
      if (wrap && typeof wrap._q3sLeave === 'function') wrap._q3sLeave();
    }, { passive: true });
    host.addEventListener('pointerout', (ev) => {
      const wrap = ev.target.closest && ev.target.closest('.q3s-chart-wrap');
      if (!wrap) return;
      const to = ev.relatedTarget;
      if (to && wrap.contains(to)) return;
      if (typeof wrap._q3sLeave === 'function') wrap._q3sLeave();
    }, { passive: true });
    const clearRects = () => {
      for (const w of host.querySelectorAll('.q3s-chart-wrap')) w._q3sRect = null;
    };
    host.addEventListener('pointerenter', clearRects, true);
    window.addEventListener('scroll', clearRects, { passive: true, capture: true });
  }

  function bind(host) {
    if (host._q3sBound) return;
    host._q3sBound = true;
    bindHover(host);
    host.addEventListener('click', (ev) => {
      const state = host._q3sState;
      if (!state || !host._q3sData) return;
      const vt = ev.target.closest('[data-q3s-view]');
      if (vt) {
        const v = vt.getAttribute('data-q3s-view');
        if (v && v !== state.view) { state.view = v; render(host); }
        return;
      }
      const rt = ev.target.closest('[data-q3s-range]');
      if (rt) {
        const r = rt.getAttribute('data-q3s-range');
        if (r && r !== state.range) { state.range = r; render(host); }
        return;
      }
      const reset = ev.target.closest('[data-q3s-cost-reset]');
      if (reset) {
        const pp = host._q3sData.positionPlan || {};
        state.cost = Number(pp.defaultCost) || Number(host._q3sData.latest && host._q3sData.latest.close) || 0;
        state.costTouched = false;
        try { localStorage.removeItem(COST_KEY); } catch (e) { /* ignore */ }
        const input = host.querySelector('[data-q3s-cost]');
        if (input) input.value = Number(state.cost).toFixed(2);
        const body = host.querySelector('[data-q3s-plan-body]');
        if (body) body.innerHTML = planBodyHtml(host._q3sData, state.cost);
      }
    });
    host.addEventListener('change', (ev) => {
      const cb = ev.target.closest && ev.target.closest('[data-q3s-layer]');
      if (!cb) return;
      const state = host._q3sState;
      if (!state) return;
      state.layers[cb.getAttribute('data-q3s-layer')] = !!cb.checked;
      paintTrend(host);
    });
    host.addEventListener('input', (ev) => {
      const input = ev.target.closest && ev.target.closest('[data-q3s-cost]');
      if (!input) return;
      const state = host._q3sState;
      if (!state || !host._q3sData) return;
      const v = Number(String(input.value || '').replace(/,/g, ''));
      if (!Number.isFinite(v) || v <= 0) return;
      state.cost = v;
      state.costTouched = true;
      saveCost(v);
      const body = host.querySelector('[data-q3s-plan-body]');
      if (body) body.innerHTML = planBodyHtml(host._q3sData, v);
    });
    host.addEventListener('toggle', (ev) => {
      const t = ev.target;
      if (t && t.id === 'qqqTop3StrategyCard' && t.open) requestAnimationFrame(() => {
        if (host._q3sState && host._q3sState.view === 'trend') paintTrend(host);
        else paintPerf(host);
      });
    }, true);
  }

  function paintTrend(host) {
    const data = host && host._q3sData;
    const state = host && host._q3sState;
    const wrap = host && host.querySelector('[data-q3s-wrap="trend"]');
    if (!data || !state || !wrap) return;
    const stage = wrap.querySelector('[data-q3s-stage]');
    if (!stage) return;
    const model = trendSlice(data, state.range);
    if (!model || !model.dates || !model.dates.length) {
      stage.innerHTML = '<div class="q3s-empty">暂无 QQQ 走势数据</div>';
      return;
    }
    const CZ = window.ChartZoom;
    const baseKey = `trend|${state.range}|${model.dates.length}|${data.asOf}`;
    if (CZ) CZ.ensureBase(wrap, baseKey);
    const czState = CZ ? CZ.state(wrap) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    const xView = CZ ? CZ.view(model.dates.length, czState, 6) : { vs: 0, ve: model.dates.length - 1, span: model.dates.length, zoom: 1 };
    const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
    const vStart = xView.vs;
    const vEnd = xView.ve;
    const W = Math.max(300, Math.floor(stage.clientWidth || wrap.clientWidth || 860));
    const compact = W < 560;
    const padL = compact ? 40 : 52;
    const padR = compact ? 96 : 128;
    const padT = compact ? 24 : 28;
    const padB = compact ? 28 : 32;
    const plotW = Math.max(80, W - padL - padR);
    const basePlotH = compact ? 220 : 310;
    const plotH = Math.round(basePlotH * yZoom);
    const H = padT + padB + plotH;

    const slice = (arr) => (Array.isArray(arr) ? arr.slice(vStart, vEnd + 1) : []);
    const visDates = slice(model.dates);
    const visClose = slice(model.close);
    const visMa200 = slice(model.ma200);
    const layers = state.layers || {};
    const visSt = layers.supertrend ? slice(model.supertrend) : [];
    const visMa50 = layers.ma ? slice(model.ma50) : [];
    const visMa20 = layers.ma ? slice(model.ma20) : [];
    const visT10 = layers.turtle ? slice(model.donchian10H) : [];
    const visT5 = layers.turtle ? slice(model.donchian5L) : [];
    const levels = model.levels || {};
    const levelDefs = [
      { key: 'supertrendFlip', text: `超趋翻转 $${num(levels.supertrendFlip, 2)}`, val: levels.supertrendFlip, cls: 'lv-st' },
      { key: 'ma50', text: `MA50 $${num(levels.ma50, 2)}`, val: levels.ma50, cls: 'lv-ma50' },
      { key: 'ma20', text: `MA20 $${num(levels.ma20, 2)}`, val: levels.ma20, cls: 'lv-ma20' },
      { key: 'turtle10H', text: `海龟10H $${num(levels.turtle10H, 2)}`, val: levels.turtle10H, cls: 'lv-t10' },
      { key: 'turtle5L', text: `海龟5L $${num(levels.turtle5L, 2)}`, val: levels.turtle5L, cls: 'lv-t5' },
      { key: 'ma200', text: `MA200 防线 $${num(levels.ma200, 2)}`, val: levels.ma200, cls: 'lv-ma200' },
    ].filter((x) => Number.isFinite(Number(x.val)) && Number(x.val) > 0);

    const vals = [];
    for (const arr of [visClose, visMa200, visSt, visMa50, visMa20, visT10, visT5]) {
      for (const v of arr) if (Number.isFinite(Number(v)) && Number(v) > 0) vals.push(Number(v));
    }
    for (const lv of levelDefs) vals.push(Number(lv.val));
    if (!vals.length) {
      stage.innerHTML = '<div class="q3s-empty">暂无有效点位数据</div>';
      return;
    }
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const span = Math.max(0.01, hi - lo);
    lo -= span * 0.06; hi += span * 0.06;
    const yOf = (v) => padT + ((hi - v) / (hi - lo)) * plotH;
    const stepV = Math.max(1, vEnd - vStart);
    const xOf = (i) => padL + ((i - vStart) / stepV) * plotW;

    const pathOf = (arr, startIdx = vStart) => {
      let d = '';
      let open = false;
      for (let j = 0; j < arr.length; j++) {
        const v = arr[j];
        const idx = startIdx + j;
        if (idx < vStart || idx > vEnd) continue;
        if (!Number.isFinite(Number(v)) || Number(v) <= 0) { open = false; continue; }
        const x = xOf(idx).toFixed(1);
        const y = yOf(Number(v)).toFixed(1);
        d += `${open ? 'L' : 'M'}${x},${y}`;
        open = true;
      }
      return d;
    };

    // 水平网格 + y 轴刻度
    let grid = '';
    const yTicks = compact ? 4 : 5;
    for (let k = 0; k <= yTicks; k++) {
      const v = lo + ((hi - lo) * k) / yTicks;
      const y = yOf(v).toFixed(1);
      grid += `<line class="q3s-grid" x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}"/>`;
      grid += `<text class="q3s-axis-y" x="${padL - 6}" y="${y}" text-anchor="end" dominant-baseline="middle">$${esc(v.toFixed(v > 100 ? 0 : 2))}</text>`;
    }

    // 右侧触发虚线 + 防重叠标签
    const labelItems = levelDefs.map((lv) => {
      const y = clamp(yOf(Number(lv.val)), padT + 6, padT + plotH - 6);
      return { ...lv, y };
    });
    const placed = antiOverlapLabels(labelItems, padT + 8, padT + plotH - 8, compact ? 12 : 14);
    let levelSvg = '';
    for (const lv of placed) {
      const y = clamp(yOf(Number(lv.val)), padT, padT + plotH);
      levelSvg += `<line class="q3s-level ${esc(lv.cls)}" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>`;
      levelSvg += `<text class="q3s-level-label ${esc(lv.cls)}" x="${W - padR + 6}" y="${lv.y.toFixed(1)}" text-anchor="start" dominant-baseline="middle">${esc(lv.text)}</text>`;
    }

    // 主线
    let lines = '';
    const addLine = (arr, cls, startIdx = vStart) => {
      const d = pathOf(arr, startIdx);
      if (d) lines += `<path class="q3s-line ${cls}" d="${d}"/>`;
    };
    if (layers.turtle) {
      addLine(visT10, 'q3s-t10');
      addLine(visT5, 'q3s-t5');
    }
    addLine(visMa200, 'q3s-ma200');
    if (layers.ma) {
      addLine(visMa50, 'q3s-ma50');
      addLine(visMa20, 'q3s-ma20');
    }
    if (layers.supertrend) addLine(visSt, 'q3s-st');
    addLine(visClose, 'q3s-close');

    // 历史加/减仓标记
    let sigSvg = '';
    if (layers.signals) {
      const kindOffset = { supertrend: -7, ma50_20: 0, turtle: 7 };
      for (const k of STRATS) {
        const list = (model.signals && model.signals[k]) || [];
        for (const sig of list) {
          if (sig.i < vStart || sig.i > vEnd) continue;
          const price = Number(sig.price);
          if (!Number.isFinite(price) || price <= 0) continue;
          const x = xOf(sig.i);
          const y = yOf(price) + (kindOffset[k] || 0);
          if (sig.action === 'add') {
            sigSvg += `<path class="q3s-sig q3s-sig-add q3s-sig-${esc(k)}" d="M${x.toFixed(1)},${(y - 5).toFixed(1)} l4.5,6.5 h-9 z"/>`;
          } else if (sig.action === 'reduce') {
            sigSvg += `<path class="q3s-sig q3s-sig-reduce q3s-sig-${esc(k)}" d="M${x.toFixed(1)},${(y + 5).toFixed(1)} l4.5,-6.5 h-9 z"/>`;
          }
        }
      }
    }

    // x 轴日期刻度
    const xt = xAxisTicks(visDates, W, padL, padR);
    let xTicks = '';
    for (const t of xt) {
      const x = xOf(vStart + t.idx).toFixed(1);
      xTicks += `<line class="q3s-grid-v" x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}"/>`;
      xTicks += `<text class="q3s-axis-x" x="${x}" y="${H - 8}" text-anchor="middle">${esc(dateShort(t.label))}</text>`;
    }

    const svg = `<svg class="q3s-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="QQQ 走势与三策略预测点位图">
      <g class="q3s-grid-layer">${grid}${xTicks}</g>
      <g class="q3s-level-layer">${levelSvg}</g>
      <g class="q3s-line-layer">${lines}</g>
      <g class="q3s-sig-layer">${sigSvg}</g>
      <line class="q3s-cross" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" style="display:none"/>
      <circle class="q3s-cross-dot" cx="0" cy="0" r="3.5" style="display:none"/>
      <rect class="q3s-plot-hit" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="transparent"/>
    </svg>`;
    const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
    stage.innerHTML = `${toolbarHtml}${svg}`;
    wrap._q3sGeom = {
      W, H, padL, padT, plotW, plotH, vStart, vEnd, xt, yOf, xOf,
      visDates, visClose, states: model.states, model, levels, levelDefs, compact,
    };
    wrap._q3sRect = null;
    const readout = host.querySelector('[data-q3s-readout="trend"]');
    if (readout) readout.textContent = '悬停图表查看当日收盘、三策略状态与触发点位';

    wrap._q3sMove = (px, py) => {
      const g = wrap._q3sGeom;
      if (!g || !g.visDates.length) return;
      const svgEl = stage.querySelector('svg.q3s-svg');
      if (!svgEl) return;
      const x = clamp(px, g.padL, g.padL + g.plotW);
      const idx = clamp(Math.round(g.vStart + ((x - g.padL) / g.plotW) * Math.max(1, g.vEnd - g.vStart)), g.vStart, g.vEnd);
      const local = idx - g.vStart;
      const date = g.visDates[local];
      const closeVal = g.visClose[local];
      if (date == null || !Number.isFinite(Number(closeVal))) return;
      const xx = g.xOf(idx);
      const yy = g.yOf(Number(closeVal));
      const cross = svgEl.querySelector('.q3s-cross');
      const dot = svgEl.querySelector('.q3s-cross-dot');
      if (cross) { cross.setAttribute('x1', xx.toFixed(1)); cross.setAttribute('x2', xx.toFixed(1)); cross.style.display = ''; }
      if (dot) { dot.setAttribute('cx', xx.toFixed(1)); dot.setAttribute('cy', yy.toFixed(1)); dot.style.display = ''; }
      const stBits = STRATS.map((k) => {
        const st = g.states[k] || {};
        const sig = st.signal && st.signal[local];
        const exp = st.exposure && st.exposure[local];
        const nm = k === 'supertrend' ? '超趋' : k === 'ma50_20' ? '均线' : '海龟';
        return `<span class="q3s-tip-item"><i>${nm}</i>${esc(sig === 1 || sig === 'long' ? '看多' : '看空')} · ${exp != null ? Math.round(Number(exp)) + '%' : '—'}</span>`;
      }).join('');
      const tip = wrap.querySelector('[data-q3s-tip]');
      if (tip) {
        tip.hidden = false;
        tip.innerHTML = `<div class="q3s-tip-head"><b>${esc(date)}</b><span>QQQ $${esc(num(closeVal, 2))}</span></div>
          <div class="q3s-tip-grid">${stBits}</div>
          <div class="q3s-tip-foot">翻转 $${esc(num(g.levels.supertrendFlip, 2))} · MA50 $${esc(num(g.levels.ma50, 2))} · 10H $${esc(num(g.levels.turtle10H, 2))} · MA200 $${esc(num(g.levels.ma200, 2))}</div>`;
        const left = clamp(px + 12, 4, Math.max(4, g.W - (g.compact ? 190 : 250)));
        tip.style.left = `${left}px`;
        tip.style.top = `${Math.max(4, Math.min(py - 10, g.H - (g.compact ? 92 : 84)))}px`;
      }
      const read = host.querySelector('[data-q3s-readout="trend"]');
      if (read) read.innerHTML = `<span class="q3s-rd-date">${esc(date)}</span><span>QQQ <b>$${esc(num(closeVal, 2))}</b></span>${stBits}`;
    };
    wrap._q3sLeave = () => {
      const svgEl = stage.querySelector('svg.q3s-svg');
      if (svgEl) {
        for (const sel of ['.q3s-cross', '.q3s-cross-dot']) {
          const el = svgEl.querySelector(sel);
          if (el) el.style.display = 'none';
        }
      }
      const tip = wrap.querySelector('[data-q3s-tip]');
      if (tip) tip.hidden = true;
    };
    if (CZ) {
      CZ.bind(wrap, {
        svgSelector: 'svg.q3s-svg',
        hitSelector: '.q3s-plot-hit',
        getTotal: () => model.dates.length,
        minPoints: 6,
        onChange: () => paintTrend(host),
      });
    }
  }

  function paintPerf(host) {
    const data = host && host._q3sData;
    const state = host && host._q3sState;
    const wrap = host && host.querySelector('[data-q3s-wrap="perf"]');
    if (!data || !state || !wrap) return;
    const stage = wrap.querySelector('[data-q3s-stage]');
    if (!stage) return;
    const bt = data.backtest;
    if (!bt || !Array.isArray(bt.dates) || !bt.dates.length) {
      stage.innerHTML = '<div class="q3s-empty">暂无净值对比数据</div>';
      return;
    }
    const CZ = window.ChartZoom;
    const baseKey = `perf|${bt.dates.length}|${bt.dates[bt.dates.length - 1]}`;
    if (CZ) CZ.ensureBase(wrap, baseKey);
    const czState = CZ ? CZ.state(wrap) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    const xView = CZ ? CZ.view(bt.dates.length, czState, 6) : { vs: 0, ve: bt.dates.length - 1 };
    const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
    const vStart = xView.vs;
    const vEnd = xView.ve;
    const W = Math.max(300, Math.floor(stage.clientWidth || wrap.clientWidth || 860));
    const compact = W < 560;
    const padL = compact ? 42 : 54;
    const padR = compact ? 14 : 20;
    const padT = compact ? 18 : 22;
    const padB = compact ? 24 : 28;
    const plotW = Math.max(80, W - padL - padR);
    const upperH = Math.round((compact ? 150 : 215) * yZoom);
    const lowerH = Math.round((compact ? 78 : 108) * yZoom);
    const gap = compact ? 20 : 26;
    const H = padT + upperH + gap + lowerH + padB;
    const lowerTop = padT + upperH + gap;

    const series = [];
    if (bt.buyHold) series.push({ key: 'bh', name: bt.buyHold.name || '一直拿着 QQQ', nav: bt.buyHold.nav || [], dd: bt.buyHold.drawdown || [] });
    for (const k of STRATS) {
      const s = bt.strategies && bt.strategies[k];
      if (s) series.push({ key: k, name: s.name || k, nav: s.nav || [], dd: s.drawdown || [] });
    }
    if (!series.length) { stage.innerHTML = '<div class="q3s-empty">暂无净值对比数据</div>'; return; }
    const slice = (arr) => (Array.isArray(arr) ? arr.slice(vStart, vEnd + 1) : []);
    const visDates = slice(bt.dates);
    const navVals = [];
    let maxDd = 0;
    for (const s of series) {
      s.vNav = slice(s.nav);
      s.vDd = slice(s.dd);
      for (const v of s.vNav) if (Number.isFinite(Number(v)) && Number(v) > 0) navVals.push(Number(v));
      for (const v of s.vDd) if (Number.isFinite(Number(v))) maxDd = Math.max(maxDd, Math.abs(Number(v)));
    }
    if (!navVals.length) { stage.innerHTML = '<div class="q3s-empty">暂无净值数据</div>'; return; }
    let lo = Math.min(...navVals);
    let hi = Math.max(...navVals);
    if (hi <= lo) { hi = lo * 1.02; lo *= 0.98; }
    const logLo = Math.log10(lo);
    const logHi = Math.log10(hi);
    const yNav = (v) => padT + ((logHi - Math.log10(Number(v))) / (logHi - logLo)) * upperH;
    const yDd = (dd) => lowerTop + (Math.min(1, Math.abs(Number(dd)) / Math.max(0.01, maxDd))) * lowerH;
    const stepV = Math.max(1, vEnd - vStart);
    const xOf = (i) => padL + ((i - vStart) / stepV) * plotW;

    let grid = '';
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const logv = logLo + (logHi - logLo) * (1 - t);
      const v = Math.pow(10, logv);
      const y = padT + t * upperH;
      grid += `<line class="q3s-grid" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>`;
      grid += `<text class="q3s-axis-y" x="${padL - 6}" y="${y.toFixed(1)}" text-anchor="end" dominant-baseline="middle">$${esc(v.toFixed(v >= 10 ? 1 : 2))}</text>`;
    }
    for (let k = 0; k <= 2; k++) {
      const dd = (maxDd * (1 - k / 2));
      const y = lowerTop + (k / 2) * lowerH;
      grid += `<line class="q3s-grid" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>`;
      grid += `<text class="q3s-axis-y" x="${padL - 6}" y="${y.toFixed(1)}" text-anchor="end" dominant-baseline="middle">${esc(dd <= 0.0001 ? '0%' : `-${(dd * 100).toFixed(0)}%`)}</text>`;
    }
    grid += `<text class="q3s-panel-sub" x="${padL}" y="${padT - 5}">对数净值（1 元变成多少）</text>`;
    grid += `<text class="q3s-panel-sub" x="${padL}" y="${lowerTop - 5}">水下回撤</text>`;

    let paths = '';
    for (const s of series) {
      let d = '';
      let fill = '';
      let open = false;
      s.vNav.forEach((v, j) => {
        if (!Number.isFinite(Number(v)) || Number(v) <= 0) { open = false; return; }
        const x = xOf(vStart + j).toFixed(1);
        const y = yNav(v).toFixed(1);
        d += `${open ? 'L' : 'M'}${x},${y}`;
        open = true;
      });
      if (d) paths += `<path class="q3s-nav-line q3s-nav-${esc(s.key)}" d="${d}"/>`;
      let ddOpen = false;
      s.vDd.forEach((v, j) => {
        if (!Number.isFinite(Number(v))) { ddOpen = false; return; }
        const x = xOf(vStart + j).toFixed(1);
        const y = yDd(v).toFixed(1);
        fill += `${ddOpen ? 'L' : 'M'}${x},${y}`;
        ddOpen = true;
      });
      if (fill) {
        if (s.key === 'bh') {
          const firstX = xOf(vStart).toFixed(1);
          const lastX = xOf(vEnd).toFixed(1);
          paths += `<path class="q3s-dd-area q3s-dd-area-bh" d="${fill}L${lastX},${lowerTop}L${firstX},${lowerTop}Z"/>`;
        }
        paths += `<path class="q3s-dd-line q3s-dd-${esc(s.key)}" d="${fill}"/>`;
      }
    }

    const xt = xAxisTicks(visDates, W, padL, padR);
    let xTicks = '';
    for (const t of xt) {
      if (t.idx < 0 || t.idx >= visDates.length) continue;
      const x = xOf(vStart + t.idx).toFixed(1);
      xTicks += `<line class="q3s-grid-v" x1="${x}" y1="${padT}" x2="${x}" y2="${lowerTop + lowerH}"/>`;
      xTicks += `<text class="q3s-axis-x" x="${x}" y="${H - 6}" text-anchor="middle">${esc(dateShort(t.label))}</text>`;
    }

    let legend = `<div class="q3s-legend">${series.map((s) => `<span class="q3s-lg-item"><i class="q3s-swatch q3s-sw-${esc(s.key)}"></i>${esc(s.name)}</span>`).join('')}</div>`;
    const svg = `<svg class="q3s-svg q3s-perf-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="三策略净值与回撤对比图">
      <g>${grid}${xTicks}</g>
      <g>${paths}</g>
      <line class="q3s-cross" x1="0" y1="${padT}" x2="0" y2="${lowerTop + lowerH}" style="display:none"/>
      <circle class="q3s-cross-dot" cx="0" cy="0" r="3.5" style="display:none"/>
      <rect class="q3s-plot-hit" x="${padL}" y="${padT}" width="${plotW}" height="${upperH + gap + lowerH}" fill="transparent"/>
    </svg>`;
    const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
    stage.innerHTML = `${toolbarHtml}${legend}${svg}`;
    wrap._q3sGeom = { W, H, padL, padT, plotW, upperH, lowerH, lowerTop, vStart, vEnd, visDates, series };
    wrap._q3sRect = null;
    const readout = host.querySelector('[data-q3s-readout="perf"]');
    if (readout) readout.textContent = '悬停图表查看各策略净值与回撤';

    wrap._q3sMove = (px, py) => {
      const g = wrap._q3sGeom;
      if (!g || !g.visDates.length) return;
      const svgEl = stage.querySelector('svg.q3s-perf-svg');
      if (!svgEl) return;
      const x = clamp(px, g.padL, g.padL + g.plotW);
      const idx = clamp(Math.round(g.vStart + ((x - g.padL) / g.plotW) * Math.max(1, g.vEnd - g.vStart)), g.vStart, g.vEnd);
      const local = idx - g.vStart;
      const date = g.visDates[local];
      if (!date) return;
      const xx = g.padL + ((idx - g.vStart) / Math.max(1, g.vEnd - g.vStart)) * g.plotW;
      const cross = svgEl.querySelector('.q3s-cross');
      const dot = svgEl.querySelector('.q3s-cross-dot');
      if (cross) { cross.setAttribute('x1', xx.toFixed(1)); cross.setAttribute('x2', xx.toFixed(1)); cross.style.display = ''; }
      const firstS = g.series[0];
      if (dot && firstS && firstS.vNav && Number.isFinite(Number(firstS.vNav[local]))) {
        const y = padT + ((logHi - Math.log10(Number(firstS.vNav[local]))) / (logHi - logLo)) * upperH;
        dot.setAttribute('cx', xx.toFixed(1)); dot.setAttribute('cy', y.toFixed(1)); dot.style.display = '';
      }
      const bits = g.series.map((s) => {
        const nav = s.vNav && s.vNav[local];
        const dd = s.vDd && s.vDd[local];
        return `<span class="q3s-tip-item q3s-tip-${esc(s.key)}"><i class="q3s-swatch q3s-sw-${esc(s.key)}"></i>${esc(s.name)}：$${esc(num(nav, 2))} / ${esc(pct(dd == null ? null : dd * 100, 1))}</span>`;
      }).join('');
      const tip = wrap.querySelector('[data-q3s-tip]');
      if (tip) {
        tip.hidden = false;
        tip.innerHTML = `<div class="q3s-tip-head"><b>${esc(date)}</b></div><div class="q3s-tip-grid">${bits}</div>`;
        tip.style.left = `${clamp(px + 12, 4, Math.max(4, g.W - (g.compact ? 200 : 280)))}px`;
        tip.style.top = `${clamp(py + 8, 4, Math.max(4, g.H - 120))}px`;
      }
      const read = host.querySelector('[data-q3s-readout="perf"]');
      if (read) read.innerHTML = `<span class="q3s-rd-date">${esc(date)}</span>${bits}`;
    };
    wrap._q3sLeave = () => {
      const svgEl = stage.querySelector('svg.q3s-perf-svg');
      if (svgEl) for (const sel of ['.q3s-cross', '.q3s-cross-dot']) {
        const el = svgEl.querySelector(sel);
        if (el) el.style.display = 'none';
      }
      const tip = wrap.querySelector('[data-q3s-tip]');
      if (tip) tip.hidden = true;
    };
    if (CZ) {
      CZ.bind(wrap, {
        svgSelector: 'svg.q3s-perf-svg',
        hitSelector: '.q3s-plot-hit',
        getTotal: () => bt.dates.length,
        minPoints: 6,
        onChange: () => paintPerf(host),
      });
    }
  }

  function mount(host, opts) {
    if (!host) return;
    if (host._q3sMounted) return;
    host._q3sMounted = true;
    host._q3sOpts = opts || {};
    if (!opts || !opts.keepData) {
      host.innerHTML = '<div class="q3s-loading">正在加载 QQQ 三大稳健策略…</div>';
    }
    bind(host);
    const run = async (force) => {
      const id = (host._q3sReqId || 0) + 1;
      host._q3sReqId = id;
      try {
        const res = await fetch('/api/qqq-top3-strategy' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        if (json.error) throw new Error(json.error);
        if (id !== host._q3sReqId) return;
        host._q3sData = json;
        if (!host._q3sState) initState(host, json);
        else if (!host._q3sState.costTouched) host._q3sState.cost = Number(json.positionPlan && json.positionPlan.defaultCost) || host._q3sState.cost;
        render(host);
      } catch (e) {
        if (id !== host._q3sReqId) return;
        if (host._q3sData) render(host);
        else host.innerHTML = `<div class="q3s-empty">QQQ 三大稳健策略数据加载失败：${esc(e.message || e)}</div>`;
      }
    };
    host._q3sRun = run;
    run(false);
  }

  function mountTheme() {
    if (!document.documentElement.dataset.pack) return;
    const sec = document.getElementById('sec-forecast');
    const fcMod = document.getElementById('etfForecastModule');
    const anchor = fcMod || sec;
    if (!anchor) return;
    let box = document.getElementById('qqqTop3StrategyThemeBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'qqqTop3StrategyThemeBox';
      box.className = 'q3s-theme-box etp-chart-scope';
      const fold = anchor.closest ? anchor.closest('details.site-fold-node') : null;
      if (fold && fold.parentElement) fold.parentElement.insertBefore(box, fold.nextSibling);
      else if (anchor.parentElement) anchor.parentElement.insertBefore(box, anchor.nextSibling);
      else anchor.appendChild(box);
    }
    if (window.EtfMidterm && typeof window.EtfMidterm._placeAfterQqq === 'function') {
      try { window.EtfMidterm._placeAfterQqq(box); } catch (e) { /* ignore */ }
    }
    mount(box, { node: true });
  }

  window.SiteQqqTop3Strategy = {
    render: (containerEl, data) => {
      if (!containerEl) return;
      bind(containerEl);
      containerEl._q3sData = data;
      if (!containerEl._q3sState) initState(containerEl, data);
      render(containerEl);
    },
    mount,
    mountTheme,
    repaint: () => {
      const host = document.getElementById('qqqTop3StrategyBox') || document.getElementById('qqqTop3StrategyThemeBox');
      if (!host || !host._q3sData) return;
      if (host._q3sState.view === 'trend') paintTrend(host);
      else paintPerf(host);
    },
    refresh: (force) => {
      const host = document.getElementById('qqqTop3StrategyBox') || document.getElementById('qqqTop3StrategyThemeBox');
      if (host && typeof host._q3sRun === 'function') return host._q3sRun(!!force);
      return null;
    },
  };

  function boot() {
    if (document.getElementById('qqqTop3StrategyBox')) mount(document.getElementById('qqqTop3StrategyBox'));
    if (document.documentElement.dataset.pack) mountTheme();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  let roRaf = 0;
  window.addEventListener('resize', () => {
    if (roRaf) return;
    roRaf = requestAnimationFrame(() => {
      roRaf = 0;
      const host = document.getElementById('qqqTop3StrategyBox') || document.getElementById('qqqTop3StrategyThemeBox');
      if (!host || !host._q3sData) return;
      for (const w of host.querySelectorAll('.q3s-chart-wrap')) w._q3sRect = null;
      if (host._q3sState.view === 'trend') paintTrend(host);
      else paintPerf(host);
    });
  }, { passive: true });
})();
