// V1 / V2 预判与现价差异对照组件（共享：旧页 /etf，可扩展主题页）。
// 数据只读 /api/etf 的 forecast / forecastV2 / etfs / review；图表为手写 SVG，配色只走 etf-diff.css 的 --ed-* token。
(function () {
  'use strict';

  const TITLE = 'V1 / V2 预判与现价差异对照';
  const SCENARIOS = [
    { key: 'open', label: '开盘预判', hint: '09:30', full: '开盘预判' },
    { key: 'close', label: '收盘预判', hint: '15:00', full: '收盘预判' },
    { key: 'live', label: '实时预判', hint: '盘中', full: '盘中实时预判' },
  ];
  let lastModel = null;

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const toNum = (v) => {
    if (v == null || v === '') return NaN;
    const n = Number(v);
    return Number.isFinite(n) ? n : NaN;
  };
  const SITE_CFG = window.SITE_CONFIG;
  const slotMinutes = (s) => SITE_CFG.forecastSlotMinutes(s);
  const slotLabel = (s) => SITE_CFG.forecastSlotLabel(s);
  const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  const signedNum = (v) => (Math.abs(v) < 0.005 ? 0 : v);
  const pctText = (v) => {
    if (!Number.isFinite(v)) return '—';
    const x = signedNum(v);
    return `${x >= 0 ? '+' : ''}${x.toFixed(2)}%`;
  };
  const signedPp = (v) => {
    if (!Number.isFinite(v)) return '—';
    const x = signedNum(v);
    return `${x >= 0 ? '+' : ''}${x.toFixed(2)}pp`;
  };
  const ppAbs = (v) => (Number.isFinite(v) ? `${v.toFixed(2)}pp` : '—');
  const priceText = (v) => (Number.isFinite(v) ? `¥${v.toFixed(3)}` : '—');
  const toneClass = (v) => {
    if (!Number.isFinite(v) || Math.abs(v) < 0.005) return 'flat';
    return v > 0 ? 'up' : 'down';
  };
  const svgToneClass = (v) => {
    const t = toneClass(v);
    return t === 'up' ? 'ed-svg-up' : t === 'down' ? 'ed-svg-down' : 'ed-svg-flat';
  };

  const fmtClock = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Shanghai' });
  };
  const fmtStamp = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' });
  };

  function rangeOf(loRaw, hiRaw, midRaw) {
    let lo = toNum(loRaw);
    let hi = toNum(hiRaw);
    let mid = toNum(midRaw);
    if (!Number.isFinite(lo)) lo = null;
    if (!Number.isFinite(hi)) hi = null;
    if (!Number.isFinite(mid)) mid = null;
    if (lo != null && hi != null && lo > hi) { const t = lo; lo = hi; hi = t; }
    if (mid == null && lo != null && hi != null) mid = (lo + hi) / 2;
    if (lo == null && mid != null && hi != null) lo = Math.min(mid, hi);
    if (hi == null && mid != null && lo != null) hi = Math.max(mid, lo);
    if (lo == null && mid != null) lo = mid;
    if (hi == null && mid != null) hi = mid;
    if (mid == null && lo != null && hi != null) mid = (lo + hi) / 2;
    if (lo == null || hi == null || mid == null) return null;
    return { lo, hi, mid };
  }

  function rangeText(r) {
    if (!r) return '—';
    if (r.lo != null && r.hi != null) {
      if (Math.abs(r.hi - r.lo) < 0.005) return pctText(r.lo);
      return `${pctText(r.lo)} ~ ${pctText(r.hi)}`;
    }
    return pctText(r.mid);
  }

  function buildRows(fc, fcV2, etfs) {
    const items = fc && Array.isArray(fc.items) ? fc.items : [];
    const v2ByCode = new Map(((fcV2 && fcV2.items) || []).map((x) => [x.code, x]));
    const v1Live = new Map((((fc.live && fc.live.items) || [])).map((x) => [x.code, x]));
    const v2Live = new Map((((fcV2 && fcV2.live && fcV2.live.items) || [])).map((x) => [x.code, x]));
    const etfByCode = new Map((etfs || []).map((x) => [x.code, x]));
    const livePhase = (fc.live && fc.live.phaseLabel) || '盘中';
    const rows = [];

    for (const it of items) {
      if (!it || !it.code) continue;
      const code = it.code;
      const e = etfByCode.get(code) || {};
      const v2 = v2ByCode.get(code) || null;
      const spot = Number.isFinite(toNum(e.chgPct)) ? toNum(e.chgPct) : null;
      const price = Number.isFinite(toNum(e.price)) ? toNum(e.price) : null;
      const name = it.shortName || e.shortName || code;
      const l1 = v1Live.get(code) || null;
      const l2 = v2Live.get(code) || null;

      const pushRow = (scenario, hint, v1Range, v2Range, v2Meta) => {
        if (!v1Range && !v2Range) return;
        const row = {
          code,
          name,
          scenario,
          scenarioLabel: (SCENARIOS.find((s) => s.key === scenario) || {}).label || scenario,
          timeLabel: hint,
          spot,
          price,
          v1: v1Range,
          v2: v2Range,
          v2Halted: !!(v2Meta && v2Meta.halted),
          v2HaltLabel: (v2Meta && v2Meta.haltLabel) || '',
        };
        row.diff = row.v1 && row.v2 ? round2(row.v2.mid - row.v1.mid) : null;
        row.v1Err = row.v1 && spot != null ? round2(Math.abs(row.v1.mid - spot)) : null;
        row.v2Err = row.v2 && spot != null ? round2(Math.abs(row.v2.mid - spot)) : null;
        row.v1In = row.v1 && spot != null
          ? (spot >= row.v1.lo - 0.005 && spot <= row.v1.hi + 0.005) : null;
        row.v2In = row.v2 && spot != null
          ? (spot >= row.v2.lo - 0.005 && spot <= row.v2.hi + 0.005) : null;
        if (row.v1Err != null && row.v2Err != null) {
          const d = round2(row.v1Err - row.v2Err);
          row.winner = Math.abs(d) < 0.005 ? 'tie' : d < 0 ? 'v1' : 'v2';
        } else if (row.v1Err != null) row.winner = 'v1';
        else if (row.v2Err != null) row.winner = 'v2';
        else row.winner = null;
        rows.push(row);
      };

      pushRow('open', '09:30',
        rangeOf(it.estLowPct, it.estHighPct, it.adjEstPct),
        v2 ? rangeOf(v2.estLowPct, v2.estHighPct, v2.adjEstPct) : null,
        v2);
      pushRow('close', '15:00',
        rangeOf(it.closeLowPct, it.closeHighPct, it.adjClosePct),
        v2 ? rangeOf(v2.closeLowPct, v2.closeHighPct, v2.adjClosePct) : null,
        v2);
      if (l1 || l2) {
        pushRow('live', livePhase,
          l1 ? rangeOf(l1.liveLowPct, l1.liveHighPct, l1.adjLivePct) : null,
          l2 ? rangeOf(l2.liveLowPct, l2.liveHighPct, l2.adjLivePct) : null,
          l2 ? Object.assign({}, v2 || {}, l2) : null);
      }
    }
    return rows;
  }

  function summarize(rows, scenario) {
    const list = rows.filter((r) => r.scenario === scenario);
    const counts = { v1: 0, v2: 0, tie: 0 };
    let v1OwnSum = 0, v1OwnN = 0, v2OwnSum = 0, v2OwnN = 0;
    let pairV1 = 0, pairV2 = 0, pairN = 0;
    let v1In = 0, v1InN = 0, v2In = 0, v2InN = 0;
    for (const r of list) {
      if (r.winner && counts[r.winner] != null) counts[r.winner]++;
      if (r.v1Err != null) { v1OwnSum += r.v1Err; v1OwnN++; }
      if (r.v2Err != null) { v2OwnSum += r.v2Err; v2OwnN++; }
      if (r.v1Err != null && r.v2Err != null) {
        pairV1 += r.v1Err;
        pairV2 += r.v2Err;
        pairN++;
      }
      if (r.v1In != null) { v1InN++; if (r.v1In) v1In++; }
      if (r.v2In != null) { v2InN++; if (r.v2In) v2In++; }
    }
    return {
      total: list.filter((r) => r.winner).length,
      counts,
      v1Avg: pairN ? round2(pairV1 / pairN) : (v1OwnN ? round2(v1OwnSum / v1OwnN) : null),
      v2Avg: pairN ? round2(pairV2 / pairN) : (v2OwnN ? round2(v2OwnSum / v2OwnN) : null),
      v1In, v1InN, v2In, v2InN,
    };
  }

  function decideWinner(v1Avg, v2Avg) {
    if (v1Avg == null && v2Avg == null) return null;
    if (v1Avg == null) return 'v2';
    if (v2Avg == null) return 'v1';
    const d = round2(v1Avg - v2Avg);
    if (Math.abs(d) < 0.005) return 'tie';
    return d < 0 ? 'v1' : 'v2';
  }

  function buildModel(fc, fcV2, etfs, updatedAt) {
    const rows = buildRows(fc, fcV2, etfs);
    const summaries = {
      open: summarize(rows, 'open'),
      close: summarize(rows, 'close'),
      live: summarize(rows, 'live'),
    };
    let primaryKey = 'open';
    if (summaries.live.v1Avg != null || summaries.live.v2Avg != null) primaryKey = 'live';
    else if (summaries.close.v1Avg != null || summaries.close.v2Avg != null) primaryKey = 'close';
    const primary = summaries[primaryKey];
    const primaryWinner = decideWinner(primary.v1Avg, primary.v2Avg);

    const diffs = rows.filter((r) => r.diff != null);
    const avgAbsDiff = diffs.length
      ? round2(diffs.reduce((a, r) => a + Math.abs(r.diff), 0) / diffs.length) : null;
    let maxAbsDiff = null;
    let maxDiffRow = null;
    for (const r of diffs) {
      const a = Math.abs(r.diff);
      if (maxAbsDiff == null || a > maxAbsDiff) { maxAbsDiff = a; maxDiffRow = r; }
    }
    const inRows = rows;
    const v1In = inRows.filter((r) => r.v1In === true).length;
    const v1InN = inRows.filter((r) => r.v1In != null).length;
    const v2In = inRows.filter((r) => r.v2In === true).length;
    const v2InN = inRows.filter((r) => r.v2In != null).length;

    const quoteMs = (etfs || [])
      .map((e) => e && e.quality && e.quality.quoteAt ? Date.parse(e.quality.quoteAt) : NaN)
      .filter((n) => Number.isFinite(n));
    const quoteAt = quoteMs.length ? new Date(Math.max(...quoteMs)).toISOString() : null;
    const srcRaw = ((etfs || []).find((e) => e && e.quality && e.quality.quoteSource) || {}).quality;
    const srcName = srcRaw ? ({ eastmoney: '东方财富', tencent: '腾讯' }[srcRaw.quoteSource] || srcRaw.quoteSource) : '';

    return {
      rows, summaries, primaryKey, primary, primaryWinner,
      avgAbsDiff, maxAbsDiff, maxDiffRow, diffCount: diffs.length,
      v1In, v1InN, v2In, v2InN,
      quoteAt, quoteClock: fmtClock(quoteAt), quoteStamp: fmtStamp(updatedAt), srcName,
    };
  }

  function winnerPill(winner) {
    if (winner === 'v1') return { cls: 'ed-pill-v1', text: 'V1 更贴近现价' };
    if (winner === 'v2') return { cls: 'ed-pill-v2', text: 'V2 更贴近现价' };
    if (winner === 'tie') return { cls: 'ed-pill-tie', text: 'V1 / V2 接近' };
    return { cls: 'ed-pill-tie', text: '数据不足' };
  }

  function winnerLabel(w) {
    return w === 'v1' ? 'V1 更近' : w === 'v2' ? 'V2 更近' : w === 'tie' ? '持平' : '—';
  }

  function rowDesc(row) {
    const v1 = row.v1 ? `V1 ${pctText(row.v1.mid)}（区间 ${rangeText(row.v1)}）` : 'V1 —';
    const v2 = row.v2 ? `V2 ${pctText(row.v2.mid)}（区间 ${rangeText(row.v2)}）` : 'V2 —';
    const diff = row.diff != null ? signedPp(row.diff) : '—';
    const spot = row.spot != null
      ? `${row.price != null ? `${priceText(row.price)} ` : ''}${pctText(row.spot)}` : '—';
    const e1 = row.v1Err != null
      ? `${row.v1Err.toFixed(2)}pp${row.v1In == null ? '' : row.v1In ? '（区间内）' : '（区间外）'}` : '—';
    const e2 = row.v2Err != null
      ? `${row.v2Err.toFixed(2)}pp${row.v2In == null ? '' : row.v2In ? '（区间内）' : '（区间外）'}` : '—';
    return `${row.code} ${row.name} · ${row.scenarioLabel}（${row.timeLabel}）｜${v1}｜${v2}｜V2−V1 ${diff}｜现价 ${spot}｜偏差 V1 ${e1} · V2 ${e2}｜${winnerLabel(row.winner)}`;
  }

  function fcCell(r, row, isV2) {
    if (!r) return '<span class="ed-na">—</span>';
    const main = `<div class="ed-fc-main ${toneClass(r.mid)}">${pctText(r.mid)}</div>`;
    const range = r.lo != null && r.hi != null ? `<div class="ed-fc-range">区间 ${rangeText(r)}</div>` : '';
    const halt = isV2 && row.v2Halted
      ? `<div><span class="ed-halt">停牌锁定${row.v2HaltLabel ? ` · ${esc(row.v2HaltLabel)}` : ''}</span></div>` : '';
    return main + range + halt;
  }

  function devCell(err, inside) {
    if (err == null) return '<span class="ed-na">—</span>';
    const tag = inside == null ? ''
      : `<span class="ed-in ${inside ? 'in' : 'out'}">${inside ? '区间内' : '区间外'}</span>`;
    return `<div class="ed-dev">${err.toFixed(2)}pp</div>${tag}`;
  }

  function renderSummaryHtml(model) {
    const p = model.primary;
    const w = winnerPill(model.primaryWinner);
    const scopeLabel = (SCENARIOS.find((s) => s.key === model.primaryKey) || {}).full || '实时预判';
    const wins = model.primaryWinner === 'v1' || model.primaryWinner === 'v2' ? w.text : w.text;
    const winCls = model.primaryWinner === 'v1' || model.primaryWinner === 'v2' ? `ed-${model.primaryWinner}` : 'ed-flat';

    const kpis = `<div class="ed-kpis">
      <div class="ed-kpi">
        <span class="k">当前更贴近现价（按${esc(scopeLabel)} ${p.total} 项 · 平均绝对偏差）</span>
        <div class="v ${winCls}">${esc(wins)}</div>
        <div class="sub">平均偏差 <b>V1 ${ppAbs(p.v1Avg)}</b> · <b>V2 ${ppAbs(p.v2Avg)}</b> · 胜出 V1 ${p.counts.v1} / V2 ${p.counts.v2} / 平 ${p.counts.tie}</div>
      </div>
      <div class="ed-kpi">
        <span class="k">V1 与 V2 预判差异（中枢 · V2−V1）</span>
        <div class="v">${model.avgAbsDiff != null ? `均 ${model.avgAbsDiff.toFixed(2)}pp` : '—'}</div>
        <div class="sub">${model.maxAbsDiff != null
          ? `最大 <b>${model.maxAbsDiff.toFixed(2)}pp</b>${model.maxDiffRow ? `（${esc(model.maxDiffRow.code)} ${esc(model.maxDiffRow.scenarioLabel)}）` : ''} · 共 ${model.diffCount} 项`
          : '暂无可比预判'}</div>
      </div>
      <div class="ed-kpi">
        <span class="k">现价落在预判区间内（命中）</span>
        <div class="v">V1 ${model.v1In}/${model.v1InN} · V2 ${model.v2In}/${model.v2InN}</div>
        <div class="sub">区间内 = 现价涨跌幅处于预判区间 · 行情 <b>${esc(model.quoteClock || '—')}</b> 北京时间${model.srcName ? `（${esc(model.srcName)}）` : ''}</div>
      </div>
    </div>`;

    const chips = SCENARIOS.map((s) => {
      const sum = model.summaries[s.key];
      const isPrimary = s.key === model.primaryKey;
      if (s.key === 'live' && sum.total === 0 && sum.v1Avg == null && sum.v2Avg == null) {
        return `<span class="ed-scenario${isPrimary ? ' is-primary' : ''}"><b>${esc(s.label)}</b><span>当前无盘中实时快照</span></span>`;
      }
      const body = sum.v1Avg != null || sum.v2Avg != null
        ? `均差 V1 ${ppAbs(sum.v1Avg)} · V2 ${ppAbs(sum.v2Avg)} · 胜 V1 ${sum.counts.v1} / V2 ${sum.counts.v2} / 平 ${sum.counts.tie}`
        : '无可用对照';
      return `<span class="ed-scenario${isPrimary ? ' is-primary' : ''}"><b>${esc(s.label)}${isPrimary ? ' · 主判定' : ''}</b><span>${esc(body)}</span></span>`;
    }).join('');

    return { kpis, chips };
  }

  function fmtHistRate(rate, hits, total) {
    if (rate == null || !Number.isFinite(rate)) return '—';
    return hits != null && total != null ? `${rate.toFixed(0)}%（${hits}/${total}）` : `${rate.toFixed(0)}%`;
  }

  function histScenarioHtml(label, data) {
    if (!data || data.v1Mae == null || data.v2Mae == null) {
      return `<div class="ed-hist-row"><span class="ed-hist-sc">${esc(label)}</span><span class="ed-hist-none">暂无同口径样本</span></div>`;
    }
    const winner = decideWinner(data.v1Mae, data.v2Mae);
    const wTxt = winner === 'v1' ? 'V1 更准' : winner === 'v2' ? 'V2 更准' : '持平';
    const wins = data.wins || {};
    return `<div class="ed-hist-row">
      <span class="ed-hist-sc"><b>${esc(label)}</b><small>${data.samples != null ? `${data.samples} 组样本` : ''}${wins.v1 != null ? ` · 胜 V1 ${wins.v1} / V2 ${wins.v2} / 平 ${wins.tie}` : ''}</small></span>
      <span class="ed-hist-side ed-hist-v1"><em>V1</em><b>${ppAbs(data.v1Mae)}</b><small>方向 ${fmtHistRate(data.v1DirRate, data.v1DirHits, data.v1DirTotal)} · 区间 ${fmtHistRate(data.v1RangeRate, data.v1RangeHits, data.v1RangeTotal)}</small></span>
      <span class="ed-hist-vs">vs</span>
      <span class="ed-hist-side ed-hist-v2"><em>V2</em><b>${ppAbs(data.v2Mae)}</b><small>方向 ${fmtHistRate(data.v2DirRate, data.v2DirHits, data.v2DirTotal)} · 区间 ${fmtHistRate(data.v2RangeRate, data.v2RangeHits, data.v2RangeTotal)}</small></span>
      <span class="ed-win ed-win-${winner}">${wTxt}</span>
    </div>`;
  }

  function histDayCell(m) {
    if (!m || m.v1Mae == null || m.v2Mae == null) return '<td><span class="ed-na">—</span></td>';
    return `<td><span class="ed-hist-cell"><b><i class="ed-hv1">V1</i> ${m.v1Mae.toFixed(2)} <i class="ed-hsep">/</i> <i class="ed-hv2">V2</i> ${m.v2Mae.toFixed(2)}</b><span class="ed-win ed-win-${m.winner}">${winnerLabel(m.winner)}</span></span></td>`;
  }

  function renderHistoryHtml(hist) {
    const head = `<div class="ed-group-head">
      <span class="ed-group-tag ed-tag-hist">历史累计对照（已收盘日同口径交集）</span>
      <span class="ed-group-note">仅统计 V1/V2 共同有快照的已收盘交易日，按各自盘前快照/收盘前最新快照评估</span>
    </div>`;
    if (!hist) {
      return `<div class="ed-group ed-hist-group">${head}<div class="ed-hist-empty">暂无历史对比数据</div></div>`;
    }
    const n = Number(hist.overlapDays) || 0;
    const suff = !!hist.sufficient;
    const badge = `<span class="ed-hist-badge ${suff ? 'ready' : 'accum'}">${suff ? '样本充足' : '样本累积中'} · 共同样本 ${n} 日${suff ? '' : '（&lt;20 日仅供参考）'}</span>`;
    const rows = [
      histScenarioHtml('开盘预判', hist.open),
      histScenarioHtml('收盘预判', hist.close),
      histScenarioHtml('实时预判', hist.realtime),
    ].join('');
    const daily = Array.isArray(hist.daily) ? hist.daily : [];
    let dailyHtml = '';
    if (daily.length >= 2) {
      const rowsHtml = daily.map((d) => `<tr>
        <td><b>${esc(d.date)}</b></td>
        ${histDayCell(d.open)}
        ${histDayCell(d.close)}
        ${histDayCell(d.realtime)}
      </tr>`).join('');
      dailyHtml = `<details class="ed-hist-daily">
        <summary>按日回溯（最近 ${daily.length} 个共同交易日 · 新→旧）</summary>
        <div class="ed-hist-table-wrap">
          <table class="ed-hist-table" aria-label="V1 / V2 共同交易日逐日回溯">
            <thead><tr><th>交易日</th><th>开盘偏差（V1 / V2）</th><th>收盘偏差（V1 / V2）</th><th>实时偏差（V1 / V2）</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <div class="ed-hist-daily-note">偏差为当日各标的平均绝对误差（pp），四舍五入到 0.01pp 较小者胜，相等记平；V2 缺少盘前快照的交易日对应场景记「—」，不伪造历史。</div>
      </details>`;
    }
    return `<div class="ed-group ed-hist-group">
      ${head}
      <div class="ed-hist-badge-row">${badge}</div>
      <div class="ed-hist-rows">${rows}</div>
      ${dailyHtml}
    </div>`;
  }

  function renderTableHtml(model) {
    const rowsHtml = model.rows.map((row, i) => {
      const first = i === 0 || model.rows[i - 1].code !== row.code;
      const prevSame = i > 0 && model.rows[i - 1].code === row.code;
      const spotTxt = row.spot != null ? pctText(row.spot) : '—';
      const price = row.price != null ? priceText(row.price) : '';
      const diffHtml = row.diff != null
        ? `<span class="ed-diff ${toneClass(row.diff)}">${signedPp(row.diff)}</span>`
        : '<span class="ed-na">—</span>';
      const winHtml = row.winner
        ? `<span class="ed-win ed-win-${row.winner}">${winnerLabel(row.winner)}</span>`
        : '<span class="ed-na">—</span>';
      const winTitle = row.v1Err != null || row.v2Err != null
        ? ` title="V1 偏差 ${row.v1Err != null ? row.v1Err.toFixed(2) + 'pp' : '—'} · V2 偏差 ${row.v2Err != null ? row.v2Err.toFixed(2) + 'pp' : '—'}"`
        : '';
      return `<tr class="${first && prevSame === false && i > 0 ? 'ed-row-first' : ''}">
        <td><div class="ed-code">${esc(row.code)}<small>${esc(row.name)}</small></div></td>
        <td><div class="ed-scene"><b>${esc(row.scenarioLabel)}</b><small>${esc(row.timeLabel)}</small></div></td>
        <td>${fcCell(row.v1, row, false)}</td>
        <td>${fcCell(row.v2, row, true)}</td>
        <td>${diffHtml}</td>
        <td><div class="ed-spot-p">${price ? esc(price) : '—'}</div><div class="ed-spot-c ${toneClass(row.spot)}">${spotTxt}</div></td>
        <td>${devCell(row.v1Err, row.v1In)}</td>
        <td>${devCell(row.v2Err, row.v2In)}</td>
        <td><span${winTitle}>${winHtml}</span></td>
      </tr>`;
    }).join('');

    return `<div class="ed-table-wrap">
      <table class="ed-table" aria-label="V1 / V2 预判与现价差异对照表">
        <thead>
          <tr>
            <th>标的</th>
            <th>场景</th>
            <th><span class="ed-th-v1">V1 预判</span></th>
            <th><span class="ed-th-v2">V2 预判</span></th>
            <th>V2−V1</th>
            <th>现价</th>
            <th>V1 偏差</th>
            <th>V2 偏差</th>
            <th>更贴近现价</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;
  }

  // ===== SVG 工具 =====
  function niceStep(span, target) {
    if (!(span > 0)) return 1;
    const raw = span / Math.max(1, target);
    const pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    const n = raw / pow;
    let mult;
    if (n <= 1) mult = 1;
    else if (n <= 2) mult = 2;
    else if (n <= 2.5) mult = 2.5;
    else if (n <= 5) mult = 5;
    else mult = 10;
    return mult * pow;
  }

  function makeTicks(lo, hi, target) {
    const span = hi - lo;
    const step = niceStep(span, target);
    const start = Math.ceil((lo - 1e-9) / step) * step;
    const ticks = [];
    for (let v = start; v <= hi + step * 0.25 + 1e-9; v += step) {
      const rv = Math.round(v * 1000) / 1000;
      if (rv >= lo - 1e-9 && rv <= hi + 1e-9) ticks.push(rv);
    }
    if (!ticks.length) ticks.push(lo, hi);
    return { ticks, step };
  }

  function groupRows(rows) {
    const groups = [];
    const map = new Map();
    rows.forEach((row, index) => {
      let g = map.get(row.code);
      if (!g) {
        g = { code: row.code, name: row.name, rows: [] };
        map.set(row.code, g);
        groups.push(g);
      }
      g.rows.push({ row, index });
    });
    return groups;
  }

  function tickDecimals(step) {
    if (step >= 1) return 0;
    if (step >= 0.5) return 1;
    return 2;
  }

  function liveMid(it) {
    if (!it) return null;
    const adj = toNum(it.adjLivePct);
    if (Number.isFinite(adj)) return adj;
    const lo = toNum(it.liveLowPct);
    const hi = toNum(it.liveHighPct);
    if (Number.isFinite(lo) && Number.isFinite(hi)) return (lo + hi) / 2;
    return null;
  }

  function pointPrice(row, pct) {
    if (!row || row.prevClose == null || !Number.isFinite(pct)) return null;
    return row.prevClose * (1 + pct / 100);
  }

  function livePctText(row, pct) {
    if (!Number.isFinite(pct)) return '—';
    const pp = pointPrice(row, pct);
    return `${pctText(pct)}${pp != null ? `（${priceText(pp)}）` : ''}`;
  }

  function buildLiveModel(fc, fcV2, etfs, primaryRows) {
    const etfByCode = new Map((etfs || []).map((e) => [e.code, e]));
    const h1 = (fc && fc.liveHistory) || {};
    const h2 = (fcV2 && fcV2.liveHistory) || {};
    const rawHours = [...(Array.isArray(h1.hours) ? h1.hours : []), ...(Array.isArray(h2.hours) ? h2.hours : [])];
    const hours = Array.from(new Set(rawHours.map((x) => String(x)))).filter((h) => h !== '09').sort((a, b) => slotMinutes(a) - slotMinutes(b));
    const byHour1 = new Map((Array.isArray(h1.items) ? h1.items : []).map((x) => [String(x.hour), x]));
    const byHour2 = new Map((Array.isArray(h2.items) ? h2.items : []).map((x) => [String(x.hour), x]));
    const codes = [];
    const pushCode = (x) => { if (x && x.code && !codes.includes(x.code)) codes.push(x.code); };
    for (const it of (fc && fc.items) || []) pushCode(it);
    for (const x of (Array.isArray(h1.items) ? h1.items : [])) for (const it of (x.items || [])) pushCode(it);
    for (const x of (Array.isArray(h2.items) ? h2.items : [])) for (const it of (x.items || [])) pushCode(it);
    const primaryByCode = new Map((primaryRows || []).map((r) => [r.code, r]));

    const rows = codes.map((code) => {
      const e = etfByCode.get(code) || {};
      const first = (Array.isArray(h1.items) ? h1.items : []).map((x) => (x.items || []).find((it) => it.code === code)).find(Boolean)
        || (Array.isArray(h2.items) ? h2.items : []).map((x) => (x.items || []).find((it) => it.code === code)).find(Boolean)
        || (fc && fc.items || []).find((it) => it.code === code)
        || {};
      const name = first.shortName || e.shortName || code;
      const pts = hours.map((h) => {
        const it1 = ((byHour1.get(h) || {}).items || []).find((it) => it.code === code) || null;
        const it2 = ((byHour2.get(h) || {}).items || []).find((it) => it.code === code) || null;
        return {
          h,
          v1: liveMid(it1),
          v2: liveMid(it2),
          v1Halted: !!(it1 && (it1.halted || it1.anchor === 'halted')),
          v2Halted: !!(it2 && (it2.halted || it2.anchor === 'halted')),
        };
      });
      const l1 = ((fc && fc.live && fc.live.items) || []).find((it) => it.code === code) || null;
      const l2 = ((fcV2 && fcV2.live && fcV2.live.items) || []).find((it) => it.code === code) || null;
      const curV1 = liveMid(l1);
      const curV2 = liveMid(l2);
      const spot = Number.isFinite(toNum(e.chgPct)) ? toNum(e.chgPct) : null;
      const price = Number.isFinite(toNum(e.price)) ? toNum(e.price) : null;
      const prevClose = price != null && spot != null && Math.abs(1 + spot / 100) > 1e-9 ? price / (1 + spot / 100) : null;
      const base = primaryByCode.get(code) || {};
      const lastWith = (key) => { for (let i = pts.length - 1; i >= 0; i--) if (pts[i][key] != null) return pts[i][key]; return null; };
      const lastV1 = curV1 != null ? curV1 : lastWith('v1');
      const lastV2 = curV2 != null ? curV2 : lastWith('v2');
      const phaseLabel = (fc && fc.live && fc.live.phaseLabel) || '盘中';
      const phaseLabel2 = (fcV2 && fcV2.live && fcV2.live.phaseLabel) || phaseLabel;
      return {
        code, name, price, spot, prevClose, pts, curV1, curV2,
        hasCurV1: l1 != null && liveMid(l1) != null,
        hasCurV2: l2 != null && liveMid(l2) != null,
        phaseLabel, phaseLabel2,
        lastV1, lastV2,
        v1Err: lastV1 != null && spot != null ? round2(Math.abs(lastV1 - spot)) : null,
        v2Err: lastV2 != null && spot != null ? round2(Math.abs(lastV2 - spot)) : null,
        winner: base.winner != null ? base.winner : null,
      };
    });
    const date = h1.tradeDate || h2.tradeDate || (fc && fc.snapshot && fc.snapshot.tradeDate) || '';
    const prev = !!(h1.isPreviousDay || h1.fallback || h2.isPreviousDay || h2.fallback);
    let count1 = 0, count2 = 0;
    for (const h of hours) {
      for (const code of codes) {
        if ((((byHour1.get(h) || {}).items || []).find((it) => it.code === code)) && liveMid(((byHour1.get(h) || {}).items || []).find((it) => it.code === code)) != null) count1++;
        if ((((byHour2.get(h) || {}).items || []).find((it) => it.code === code)) && liveMid(((byHour2.get(h) || {}).items || []).find((it) => it.code === code)) != null) count2++;
      }
    }
    return { hours, rows, date, prev, phaseLabel: (fc && fc.live && fc.live.phaseLabel) || '盘中', count: [count1, count2] };
  }

  function livePointDesc(row, h) {
    const p = row.pts.find((x) => x.h === h);
    if (!p) return '';
    const parts = [`${row.code} ${row.name} · ${slotLabel(h)}`];
    parts.push(`V1 ${p.v1 != null ? livePctText(row, p.v1) : '—'}${p.v1Halted ? '（停牌锁定）' : ''}`);
    parts.push(`V2 ${p.v2 != null ? livePctText(row, p.v2) : '—'}${p.v2Halted ? '（停牌锁定）' : ''}`);
    if (p.v1 != null && p.v2 != null) parts.push(`V2−V1 ${signedPp(round2(p.v2 - p.v1))}`);
    if (row.price != null || row.spot != null) parts.push(`现价 ${row.price != null ? priceText(row.price) + ' ' : ''}${row.spot != null ? pctText(row.spot) : ''}`);
    if (row.v1Err != null || row.v2Err != null) parts.push(`当前偏差 V1 ${row.v1Err != null ? row.v1Err.toFixed(2) + 'pp' : '—'} · V2 ${row.v2Err != null ? row.v2Err.toFixed(2) + 'pp' : '—'}${row.winner ? `（${winnerLabel(row.winner)}）` : ''}`);
    return parts.join('｜');
  }

  function renderLiveChart(live, W) {
    if (!live || !live.rows.length || !live.hours.length) {
      return '<div class="ed-chart-empty">暂无盘中实时预判历史（10:00 起每半小时自动记录），当前仅展示表格与区间/偏差图。</div>';
    }
    const compact = W < 720;
    const padL = compact ? 50 : 58;
    const padR = compact ? 14 : 108;
    const padT = 18;
    const padB = 34;
    const rowH = compact ? 154 : 148;
    const plotW = Math.max(140, W - padL - padR);
    const slots = live.hours.length;
    const hourIdx = new Map(live.hours.map((h, i) => [h, i]));
    const xOf = (i) => padL + (slots <= 1 ? plotW / 2 : (i / (slots - 1)) * plotW);
    const H = padT + rowH * live.rows.length + padB;
    const fsLabel = compact ? 8.5 : 9.5;
    const charFactor = (ch) => {
      if (ch === ' ') return 0.34;
      if ('.,:ilI'.includes(ch)) return 0.34;
      if ('+-¥%'.includes(ch)) return 0.62;
      return 0.6;
    };
    const textW = (s) => {
      let w = 0;
      for (const ch of String(s)) w += charFactor(ch);
      return w * fsLabel + 2;
    };
    const rectsHit = (a, b, pad = 2) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad
      && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
    const parts = [];
    parts.push(`<svg class="ed-chart-svg ed-live-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="实时预判 V1 与 V2 逐小时点位及现价折线对照，各点位直标价格与涨跌幅">`);
    live.rows.forEach((row, ri) => {
      const top = padT + ri * rowH;
      const headY = top + 13;
      const plotTop = compact ? top + 40 : top + 26;
      const plotH = compact ? rowH - 56 : rowH - 42;
      const plotBottom = plotTop + plotH;
      const vals = [];
      for (const p of row.pts) {
        if (p.v1 != null) vals.push(p.v1);
        if (p.v2 != null) vals.push(p.v2);
      }
      if (row.spot != null) vals.push(row.spot);
      if (!vals.length) return;
      let lo = Math.min(...vals), hi = Math.max(...vals);
      if (hi - lo < 0.4) { const c = (hi + lo) / 2; lo = c - 0.2; hi = c + 0.2; }
      const pad = (hi - lo) * 0.18;
      lo -= pad; hi += pad;
      const yOf = (v) => plotTop + plotH * (1 - (v - lo) / (hi - lo));
      const yTicks = [lo, (lo + hi) / 2, hi];
      const grid = yTicks.map((v, gi) => {
        const y = yOf(v).toFixed(1);
        return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="ed-svg-grid"/>`
          + (gi !== 1 || compact ? `<text x="${padL - 5}" y="${(Number(y) + 3.2).toFixed(1)}" text-anchor="end" class="ed-svg-tick">${v.toFixed(2)}%</text>` : '');
      }).join('');
      const spotLine = row.spot != null
        ? `<line x1="${padL}" y1="${yOf(row.spot).toFixed(1)}" x2="${W - padR}" y2="${yOf(row.spot).toFixed(1)}" class="ed-live-spot-line"/>`
        : '';
      const lineOf = (key, cls) => {
        const coords = row.pts.map((p) => p[key] != null ? `${xOf(hourIdx.get(p.h)).toFixed(1)},${yOf(p[key]).toFixed(1)}` : null).filter(Boolean);
        return coords.length >= 2 ? `<polyline points="${coords.join(' ')}" class="${cls}"/>` : '';
      };
      parts.push(`<g class="ed-live-group" data-code="${esc(row.code)}">`);
      const priceTxt = row.price != null ? `${priceText(row.price)} ` : '';
      const spotTxt = row.spot != null ? pctText(row.spot) : '—';
      parts.push(`<text x="${padL}" y="${headY}" class="ed-svg-group">${esc(`${row.code} ${row.name}`)}</text>`);
      if (compact) {
        parts.push(`<text x="${W - padR}" y="${headY}" text-anchor="end" class="ed-live-sum">现价 <tspan class="${svgToneClass(row.spot)}">${esc(`${priceTxt}${spotTxt}`)}</tspan></text>`);
      } else {
        parts.push(`<text x="${padL + 150}" y="${headY}" class="ed-live-sum">现价 <tspan class="${svgToneClass(row.spot)}">${esc(`${priceTxt}${spotTxt}`)}</tspan></text>`);
      }
      if (row.lastV1 != null || row.lastV2 != null) {
        const l1 = row.lastV1 != null ? `V1 ${pctText(row.lastV1)}${row.v1Err != null ? ` (${row.v1Err.toFixed(2)}pp)` : ''}` : '';
        const l2 = row.lastV2 != null ? `V2 ${pctText(row.lastV2)}${row.v2Err != null ? ` (${row.v2Err.toFixed(2)}pp)` : ''}` : '';
        if (compact) {
          parts.push(`<text x="${padL}" y="${headY + 14}" class="ed-live-sum">${esc([l1, l2].filter(Boolean).join(' · '))}</text>`);
        } else {
          parts.push(`<text x="${W - padR}" y="${headY}" text-anchor="end" class="ed-live-sum">${esc([l1, l2].filter(Boolean).join(' · '))}</text>`);
        }
      }
      parts.push(grid, spotLine);
      // 现价菱形（右侧）
      if (row.spot != null) {
        const sy = yOf(row.spot).toFixed(1);
        parts.push(`<path d="M ${W - padR + 7} ${Number(sy) - 4} L ${W - padR + 11} ${sy} L ${W - padR + 7} ${Number(sy) + 4} L ${W - padR + 3} ${sy} Z" class="ed-live-spot-dot"/>`);
        if (!compact) parts.push(`<text x="${W - padR + 14}" y="${(Number(sy) + 3.2).toFixed(1)}" class="ed-live-label ${row.spot > 0 ? 'ed-svg-up' : row.spot < 0 ? 'ed-svg-down' : 'ed-svg-flat'}">现价 ${esc(spotTxt)}</text>`);
      }
      parts.push(`<line x1="${padL}" y1="${plotTop}" x2="${padL}" y2="${plotBottom}" class="ed-svg-grid"/>`);
      parts.push(lineOf('v1', 'ed-live-line-v1'), lineOf('v2', 'ed-live-line-v2'));
      row.pts.forEach((p) => {
        const cx = xOf(hourIdx.get(p.h)).toFixed(1);
        if (p.v1 != null) parts.push(`<circle cx="${cx}" cy="${yOf(p.v1).toFixed(1)}" r="3.4" class="ed-live-dot-v1"><title>${esc(`${row.code} ${row.name} ${slotLabel(p.h)} V1 ${livePctText(row, p.v1)}${p.v1Halted ? '（停牌锁定）' : ''}`)}</title></circle>`);
        if (p.v2 != null) {
          const cy = Number(yOf(p.v2).toFixed(1));
          parts.push(`<path d="M ${cx} ${(cy - 4).toFixed(1)} L ${Number(cx) + 4} ${cy.toFixed(1)} L ${cx} ${(cy + 4).toFixed(1)} L ${Number(cx) - 4} ${cy.toFixed(1)} Z" class="ed-live-dot-v2"><title>${esc(`${row.code} ${row.name} ${slotLabel(p.h)} V2 ${livePctText(row, p.v2)}${p.v2Halted ? '（停牌锁定）' : ''}`)}</title></path>`);
        }
      });
      // 时间刻度
      live.hours.forEach((h, i) => {
        parts.push(`<line x1="${xOf(i).toFixed(1)}" y1="${plotTop}" x2="${xOf(i).toFixed(1)}" y2="${plotBottom}" class="ed-svg-grid" opacity="0.45"/>`);
        if (!compact || i === 0 || i === slots - 1 || i === Math.floor(slots / 2)) {
          parts.push(`<text x="${xOf(i).toFixed(1)}" y="${H - 12}" text-anchor="middle" class="ed-svg-tick">${esc(slotLabel(h))}</text>`);
        }
      });
      // 各点位直标版本 / 价格 / 涨跌幅（版本色 + 涨跌红绿），自动避让不重叠
      const placed = [];
      const yMin = compact ? top + 32 : top + 17;
      const yMax = plotBottom + 10;
      const labelsSvg = [];
      const fits = (r) => r.x >= 2 && r.x + r.w <= W - 2 && r.y >= yMin && r.y + r.h <= yMax
        && !placed.some((q) => rectsHit(r, q));
      const labelStep = compact ? 1 : (slots > 6 ? 2 : 1);
      const compactLabelIdx = new Set();
      if (compact) {
        const n = Math.min(slots, slots <= 5 ? slots : 4);
        for (let k = 0; k < n; k++) {
          compactLabelIdx.add(Math.round(k * (slots - 1) / Math.max(1, n - 1)));
        }
      }
      live.hours.forEach((h, i) => {
        const p = row.pts[i];
        if (!p) return;
        if (compact) {
          if (!compactLabelIdx.has(i)) return;
        } else if (labelStep > 1 && i % labelStep !== 0 && i !== slots - 1) return;
        const px = xOf(i);
        const entries = [];
        const collect = (key, pct, halted) => {
          if (pct == null) return;
          entries.push({ key, pct, halted, py: yOf(pct), price: pointPrice(row, pct) });
        };
        collect('v1', p.v1, p.v1Halted);
        collect('v2', p.v2, p.v2Halted);
        entries.sort((a, b) => b.pct - a.pct);
        for (const ent of entries) {
          const ver = ent.key === 'v1' ? 'V1' : 'V2';
          const clsVer = ent.key === 'v1' ? 'ed-live-label-v1' : 'ed-live-label-v2';
          const tone = svgToneClass(ent.pct);
          const pctTxt = pctText(ent.pct);
          const priceTxt = ent.price != null ? priceText(ent.price) : '';
          if (compact) {
            const line1 = priceTxt ? `${ver} ${priceTxt}` : ver;
            const tw = Math.max(textW(line1), textW(pctTxt));
            const lineGap = 13;
            const th = 25;
            const cx0 = Math.max(padL + tw / 2 + 1, Math.min(W - padR - tw / 2 - 1, px));
            const baseLo = yMin + 10;
            const baseHi = yMax - th;
            const ideal = Math.max(baseLo, Math.min(baseHi, ent.py - 18));
            const ys = [ideal];
            for (let by = baseLo; by <= baseHi; by += 4) ys.push(by);
            ys.sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal));
            const xs = [cx0, Math.max(tw / 2 + 2, cx0 - tw * 0.55), Math.min(W - 2 - tw / 2, cx0 + tw * 0.55)];
            let chosen = null;
            outer: for (const cx of xs) {
              for (const baseY of ys) {
                const rect = { x: cx - tw / 2, y: baseY - 10, w: tw, h: th };
                if (fits(rect)) { chosen = { cx, baseY, rect }; break outer; }
              }
            }
            if (!chosen) {
              const baseY = ideal;
              chosen = { cx: cx0, baseY, rect: { x: cx0 - tw / 2, y: baseY - 10, w: tw, h: th } };
            }
            placed.push(chosen.rect);
            labelsSvg.push(`<text x="${chosen.cx.toFixed(1)}" y="${chosen.baseY.toFixed(1)}" text-anchor="middle" class="ed-live-label ed-live-pt-sm ${clsVer}">${esc(line1)}</text>`);
            labelsSvg.push(`<text x="${chosen.cx.toFixed(1)}" y="${(chosen.baseY + lineGap).toFixed(1)}" text-anchor="middle" class="ed-live-label ed-live-pt-sm ${tone}">${esc(pctTxt)}</text>`);
          } else {
            const pre = priceTxt ? `${ver} ${priceTxt}` : ver;
            const tw = textW(pre + ' ' + pctTxt);
            const th = 13;
            const gap = 7;
            const side = ent.key === 'v1'
              ? [['end', px - gap], ['start', px + gap]]
              : [['start', px + gap], ['end', px - gap]];
            const cand = [];
            for (const [anchor, tx] of side) cand.push([anchor, tx, ent.py - 8]);
            for (const [anchor, tx] of side) cand.push([anchor, tx, ent.py + 16]);
            for (const dy of [-21, 29, -34, 42, -47, 55]) {
              for (const [anchor, tx] of side) cand.push([anchor, tx, ent.py + dy]);
            }
            for (const dy of [-8, 16]) cand.push(['middle', px, ent.py + dy]);
            let chosen = null;
            for (const [anchor, tx, ly] of cand) {
              const x = anchor === 'start' ? tx : anchor === 'end' ? tx - tw : tx - tw / 2;
              const rect = { x, y: ly - 8, w: tw, h: th };
              if (fits(rect)) { chosen = { anchor, tx, ly, rect }; break; }
            }
            if (!chosen) {
              const [anchor, tx] = side[0];
              const ly = ent.py - 8;
              const x = anchor === 'start' ? tx : tx - tw;
              chosen = { anchor, tx, ly, rect: { x, y: ly - 8, w: tw, h: th } };
            }
            placed.push(chosen.rect);
            labelsSvg.push(`<text x="${chosen.tx.toFixed(1)}" y="${chosen.ly.toFixed(1)}" text-anchor="${chosen.anchor}" class="ed-live-label ${clsVer}">${esc(pre)}<tspan class="${tone}"> ${esc(pctTxt)}</tspan></text>`);
          }
        }
      });
      for (const s of labelsSvg) parts.push(s);
      // 悬停热区
      const hw = slots > 1 ? plotW / (slots - 1) : plotW;
      live.hours.forEach((h, i) => {
        const p = row.pts[i];
        if (!p) return;
        const xCenter = xOf(i);
        const rx = Math.max(padL, xCenter - hw / 2);
        const rw = Math.min(W - padR, xCenter + hw / 2) - rx;
        parts.push(`<rect x="${rx.toFixed(1)}" y="${plotTop}" width="${Math.max(4, rw).toFixed(1)}" height="${plotH}" class="ed-row-hit" data-ed-live="${ri}:${i}"><title>${esc(livePointDesc(row, p.h))}</title></rect>`);
      });
      parts.push('</g>');
    });
    parts.push('</svg>');
    return parts.join('');
  }

  function renderRangeChart(model, W) {
    const rows = model.rows;
    if (!rows.length) return '<div class="ed-chart-empty">暂无可对照预判</div>';
    const compact = W < 520;
    const padL = compact ? 116 : 170;
    const padR = compact ? 14 : 18;
    const padT = 8;
    const padB = 28;
    const rowH = 42;
    const v1Lane = 9.5;
    const v2Lane = 30.5;

    let vMin = Infinity;
    let vMax = -Infinity;
    for (const r of rows) {
      for (const rr of [r.v1, r.v2]) {
        if (!rr) continue;
        if (Number.isFinite(rr.lo)) { vMin = Math.min(vMin, rr.lo); vMax = Math.max(vMax, rr.hi); }
        if (Number.isFinite(rr.mid)) { vMin = Math.min(vMin, rr.mid); vMax = Math.max(vMax, rr.mid); }
      }
      if (r.spot != null) { vMin = Math.min(vMin, r.spot); vMax = Math.max(vMax, r.spot); }
    }
    if (!Number.isFinite(vMin) || !Number.isFinite(vMax)) { vMin = -1; vMax = 1; }
    if (vMax - vMin < 0.5) {
      const c = (vMin + vMax) / 2;
      vMin = c - 0.5;
      vMax = c + 0.5;
    }
    const pad = Math.max(0.25, (vMax - vMin) * 0.08);
    let domLo = Math.floor((vMin - pad) * 2) / 2;
    let domHi = Math.ceil((vMax + pad) * 2) / 2;
    if (domHi <= domLo) domHi = domLo + 1;
    const xOf = (v) => padL + ((v - domLo) / (domHi - domLo)) * (W - padL - padR);

    const groups = groupRows(rows);
    let y = padT;
    const geoms = groups.map((g) => {
      const top = y;
      const headY = y;
      y += 24;
      const rowGeoms = g.rows.map(({ row, index }) => {
        const ry = y;
        y += rowH;
        return { row, index, y: ry };
      });
      const bottom = y;
      y += 12;
      return { g, top, headY, rowGeoms, bottom };
    });
    const plotTop = padT;
    const plotBottom = Math.max(padT + 20, y - 12);
    const H = plotBottom + padB;
    const tickInfo = makeTicks(domLo, domHi, compact ? 4 : 6);
    const tDec = tickDecimals(tickInfo.step);
    const sceneX = padL - 32;
    const laneX = padL - 5;
    const clampX = (x, anchor) => {
      const min = padL + (anchor === 'end' ? 28 : 6);
      const max = W - padR - (anchor === 'end' ? 4 : 28);
      return Math.max(min, Math.min(max, x));
    };

    const parts = [];
    parts.push(`<svg class="ed-chart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="V1 与 V2 预判区间及现价对照图，V1 为实心圆点、V2 为斜纹区间与菱形点，红涨绿跌">`);
    parts.push('<defs><pattern id="edDiffHatchV2" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" class="ed-svg-hatch-bg"/><line x1="0" y1="0" x2="0" y2="6" class="ed-svg-hatch-line"/></pattern></defs>');

    for (const t of tickInfo.ticks) {
      const tx = xOf(t);
      parts.push(`<line x1="${tx.toFixed(1)}" y1="${plotTop}" x2="${tx.toFixed(1)}" y2="${plotBottom}" class="ed-svg-grid"/>`);
      const anchor = tx > W - 22 ? 'end' : tx < 22 ? 'start' : 'middle';
      parts.push(`<text x="${tx.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" class="ed-svg-tick">${t.toFixed(tDec)}%</text>`);
    }
    if (domLo < 0 && domHi > 0) {
      const zx = xOf(0);
      parts.push(`<line x1="${zx.toFixed(1)}" y1="${plotTop}" x2="${zx.toFixed(1)}" y2="${plotBottom}" class="ed-svg-zero"/>`);
    }

    for (const geom of geoms) {
      const first = geom.g.rows[0].row;
      parts.push('<g class="ed-row-group">');
      parts.push(`<text x="4" y="${geom.headY + 15}" class="ed-svg-group">${esc(`${first.code} ${first.name}`)}</text>`);
      const spotTxt = first.spot != null
        ? `现价 ${first.price != null ? `${priceText(first.price)} ` : ''}${pctText(first.spot)}`
        : '现价 —';
      const spotCls = first.spot != null ? svgToneClass(first.spot) : 'ed-svg-na';
      parts.push(`<text x="${W - padR}" y="${geom.headY + 15}" text-anchor="end" class="ed-svg-spot-label ${spotCls}">${esc(spotTxt)}</text>`);
      if (first.spot != null) {
        const sx = xOf(first.spot).toFixed(1);
        parts.push(`<line x1="${sx}" y1="${geom.headY + 18}" x2="${sx}" y2="${geom.bottom - 2}" class="ed-svg-spot-line"/>`);
        parts.push(`<path d="M ${Number(sx) - 3.5} ${geom.headY + 17} L ${Number(sx) + 3.5} ${geom.headY + 17} L ${sx} ${geom.headY + 22} Z" class="ed-svg-spot-mark"/>`);
      }
      for (const rg of geom.rowGeoms) {
        const row = rg.row;
        const ry = rg.y;
        parts.push(`<text x="${sceneX}" y="${ry + 15}" text-anchor="end" class="ed-svg-scene">${esc(row.scenarioLabel)}</text>`);
        parts.push(`<text x="${sceneX}" y="${ry + 29}" text-anchor="end" class="ed-svg-time">${esc(row.timeLabel)}</text>`);
        parts.push(`<text x="${laneX}" y="${ry + v1Lane + 3.5}" text-anchor="end" class="ed-svg-lane ed-svg-lane-v1">V1</text>`);
        parts.push(`<text x="${laneX}" y="${ry + v2Lane + 3.5}" text-anchor="end" class="ed-svg-lane ed-svg-lane-v2">V2</text>`);

        const xV1 = row.v1 ? xOf(row.v1.mid) : null;
        const xV2 = row.v2 ? xOf(row.v2.mid) : null;
        if (row.v1) {
          const x1 = xOf(row.v1.lo);
          const x2 = xOf(row.v1.hi);
          parts.push(`<rect x="${x1.toFixed(1)}" y="${(ry + v1Lane - 5.5).toFixed(1)}" width="${Math.max(4, x2 - x1).toFixed(1)}" height="11" rx="4" class="ed-svg-band-v1"/>`);
        } else {
          parts.push(`<text x="${padL + 4}" y="${ry + v1Lane + 3}" class="ed-svg-na">V1 —</text>`);
        }
        if (row.v2) {
          const x1 = xOf(row.v2.lo);
          const x2 = xOf(row.v2.hi);
          parts.push(`<rect x="${x1.toFixed(1)}" y="${(ry + v2Lane - 5.5).toFixed(1)}" width="${Math.max(4, x2 - x1).toFixed(1)}" height="11" rx="4" class="ed-svg-band-v2"/>`);
        } else {
          parts.push(`<text x="${padL + 4}" y="${ry + v2Lane + 3}" class="ed-svg-na">V2 —</text>`);
        }
        if (xV1 != null && xV2 != null) {
          parts.push(`<line x1="${xV1.toFixed(1)}" y1="${(ry + v1Lane).toFixed(1)}" x2="${xV2.toFixed(1)}" y2="${(ry + v2Lane).toFixed(1)}" class="ed-svg-link"/>`);
        }
        if (xV1 != null) {
          parts.push(`<circle cx="${xV1.toFixed(1)}" cy="${(ry + v1Lane).toFixed(1)}" r="4.2" class="ed-svg-mid-v1"/>`);
        }
        if (xV2 != null) {
          const cx = Number(xV2.toFixed(1));
          const cy = Number((ry + v2Lane).toFixed(1));
          parts.push(`<path d="M ${cx} ${cy - 4.6} L ${cx + 4.6} ${cy} L ${cx} ${cy + 4.6} L ${cx - 4.6} ${cy} Z" class="ed-svg-mid-v2"/>`);
        }
        if (!compact && xV1 != null && xV2 != null && row.diff != null) {
          const anchorX = Math.max(xV1, xV2) + 7;
          const useEnd = anchorX > W - padR - 34;
          const tx = clampX(useEnd ? Math.min(xV1, xV2) - 7 : anchorX, useEnd ? 'end' : 'start');
          const diffCls = row.diff > 0.005 ? 'ed-svg-up' : row.diff < -0.005 ? 'ed-svg-down' : 'ed-svg-flat';
          parts.push(`<text x="${tx.toFixed(1)}" y="${(ry + 23.5).toFixed(1)}" text-anchor="${useEnd ? 'end' : 'start'}" class="ed-svg-diff ${diffCls}">${esc(signedPp(row.diff))}</text>`);
        }
        if (row.spot != null) {
          const sx = Number(xOf(row.spot).toFixed(1));
          const sy = ry + 20.5;
          parts.push(`<path d="M ${sx} ${sy - 4} L ${sx + 4} ${sy} L ${sx} ${sy + 4} L ${sx - 4} ${sy} Z" class="ed-svg-spot-mark"/>`);
        }
        parts.push(`<rect x="${padL}" y="${ry}" width="${W - padL - padR}" height="${rowH}" class="ed-row-hit" data-ed-row="${rg.index}"><title>${esc(rowDesc(row))}</title></rect>`);
      }
      parts.push('</g>');
    }
    parts.push('</svg>');
    return parts.join('');
  }

  function renderDevChart(model, W) {
    const rows = model.rows;
    if (!rows.length) return '<div class="ed-chart-empty">暂无可对照预判</div>';
    const compact = W < 520;
    const padL = compact ? 100 : 128;
    const padR = compact ? 44 : 54;
    const padT = 8;
    const padB = 28;
    const rowH = 36;

    let maxVal = 0;
    for (const r of rows) {
      if (r.v1Err != null) maxVal = Math.max(maxVal, r.v1Err);
      if (r.v2Err != null) maxVal = Math.max(maxVal, r.v2Err);
    }
    const step = niceStep(Math.max(maxVal, 0.2), compact ? 4 : 5);
    const domMax = Math.max(step, Math.ceil((maxVal + step * 0.02) / step) * step);
    const ticks = [];
    for (let v = 0; v <= domMax + step * 1e-6; v += step) ticks.push(Math.round(v * 1000) / 1000);
    const tDec = tickDecimals(step);
    const xOf = (v) => padL + (v / domMax) * (W - padL - padR);

    const groups = groupRows(rows);
    let y = padT;
    const geoms = groups.map((g) => {
      const headY = y;
      y += 22;
      const rowGeoms = g.rows.map(({ row, index }) => {
        const ry = y;
        y += rowH;
        return { row, index, y: ry };
      });
      const bottom = y;
      y += 10;
      return { g, headY, rowGeoms, bottom };
    });
    const plotTop = padT;
    const plotBottom = Math.max(padT + 20, y - 10);
    const H = plotBottom + padB;
    const sceneX = padL - 30;
    const laneX = padL - 5;

    const parts = [];
    parts.push(`<svg class="ed-chart-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="V1 与 V2 预判中枢相对现价绝对偏差横向条形图，每行上条为 V1、下条为 V2，越短越贴近现价">`);

    for (const t of ticks) {
      const tx = xOf(t);
      parts.push(`<line x1="${tx.toFixed(1)}" y1="${plotTop}" x2="${tx.toFixed(1)}" y2="${plotBottom}" class="ed-svg-${t === 0 ? 'zero' : 'grid'}"/>`);
      const anchor = tx > W - 22 ? 'end' : tx < 22 ? 'start' : 'middle';
      parts.push(`<text x="${tx.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}" class="ed-svg-tick">${t.toFixed(tDec)}</text>`);
    }

    for (const geom of geoms) {
      const first = geom.g.rows[0].row;
      parts.push('<g class="ed-row-group">');
      parts.push(`<text x="4" y="${geom.headY + 13}" class="ed-svg-group">${esc(`${first.code} ${first.name}`)}</text>`);
      for (const rg of geom.rowGeoms) {
        const row = rg.row;
        const ry = rg.y;
        parts.push(`<text x="${sceneX}" y="${ry + 14}" text-anchor="end" class="ed-svg-scene">${esc(row.scenarioLabel)}</text>`);
        parts.push(`<text x="${sceneX}" y="${ry + 28}" text-anchor="end" class="ed-svg-time">${esc(row.timeLabel)}</text>`);
        parts.push(`<text x="${laneX}" y="${ry + 14}" text-anchor="end" class="ed-svg-lane ed-svg-lane-v1">V1</text>`);
        parts.push(`<text x="${laneX}" y="${ry + 30}" text-anchor="end" class="ed-svg-lane ed-svg-lane-v2">V2</text>`);
        const drawBar = (err, by, cls, state) => {
          if (err == null) {
            parts.push(`<text x="${padL + 4}" y="${by + 8}" class="ed-svg-na">—</text>`);
            return;
          }
          const w = Math.max(1.5, xOf(err) - padL);
          const stateCls = state ? ` is-${state}` : '';
          parts.push(`<rect x="${padL}" y="${by}" width="${w.toFixed(1)}" height="11" rx="3" class="${cls}${stateCls}"/>`);
          parts.push(`<text x="${(padL + w + 5).toFixed(1)}" y="${by + 8.5}" class="ed-svg-val${stateCls}">${err.toFixed(2)}</text>`);
        };
        const v1State = row.winner === 'v1' ? 'win' : row.winner === 'v2' ? 'lose' : '';
        const v2State = row.winner === 'v2' ? 'win' : row.winner === 'v1' ? 'lose' : '';
        drawBar(row.v1Err, ry + 5, 'ed-svg-bar-v1', v1State);
        drawBar(row.v2Err, ry + 21, 'ed-svg-bar-v2', v2State);
        parts.push(`<rect x="${padL}" y="${ry}" width="${W - padL - padR}" height="${rowH}" class="ed-row-hit" data-ed-row="${rg.index}"><title>${esc(rowDesc(row))}</title></rect>`);
      }
      parts.push('</g>');
    }
    parts.push('</svg>');
    return parts.join('');
  }

  function paintCharts() {
    if (!lastModel) return;
    const card = document.getElementById('etfDiffCard');
    if (!card || !card.open) return;
    const liveWrap = document.getElementById('etfDiffLiveWrap');
    const rangeWrap = document.getElementById('etfDiffRangeWrap');
    const devWrap = document.getElementById('etfDiffDevWrap');
    if (!rangeWrap || !devWrap) return;
    const body = card.querySelector(':scope > .etp-fold-body');
    const cs = getComputedStyle(rangeWrap);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const inner = rangeWrap.clientWidth ? rangeWrap.clientWidth - padX : ((body && body.clientWidth) || 960);
    const W = Math.max(300, Math.floor(inner));
    if (liveWrap) {
      const lcs = getComputedStyle(liveWrap);
      const lpad = (parseFloat(lcs.paddingLeft) || 0) + (parseFloat(lcs.paddingRight) || 0);
      const linner = liveWrap.clientWidth ? liveWrap.clientWidth - lpad : inner;
      liveWrap.innerHTML = renderLiveChart(lastModel.live, Math.max(300, Math.floor(linner)));
    }
    rangeWrap.innerHTML = renderRangeChart(lastModel, W);
    devWrap.innerHTML = renderDevChart(lastModel, W);
  }

  const READOUT_DEFAULT = '悬停图中任一行或实时点位查看该场景的 V1 / V2 / 现价与偏差明细';
  let hoverLast = null;
  function bindHover(host) {
    if (!host || host.dataset.edHoverBound === '1') return;
    host.dataset.edHoverBound = '1';
    host.addEventListener('pointermove', (ev) => {
      const out = document.getElementById('etfDiffReadout');
      if (!out) return;
      const liveHit = ev.target && ev.target.closest ? ev.target.closest('[data-ed-live]') : null;
      if (liveHit) {
        const [ri, pi] = String(liveHit.getAttribute('data-ed-live')).split(':').map(Number);
        const lr = lastModel && lastModel.live && lastModel.live.rows[ri];
        const p = lr && lr.pts[pi];
        if (p) {
          const key = `live:${ri}:${p.h}`;
          if (key === hoverLast) return;
          hoverLast = key;
          out.textContent = livePointDesc(lr, p.h);
        }
        return;
      }
      const hit = ev.target && ev.target.closest ? ev.target.closest('[data-ed-row]') : null;
      if (!hit) return;
      const idx = Number(hit.getAttribute('data-ed-row'));
      const key = `row:${idx}`;
      if (key === hoverLast) return;
      hoverLast = key;
      const row = lastModel && lastModel.rows[idx];
      if (row) out.textContent = rowDesc(row);
    });
    host.addEventListener('pointerleave', () => {
      hoverLast = null;
      const out = document.getElementById('etfDiffReadout');
      if (out) out.textContent = READOUT_DEFAULT;
    });
  }

  function render(host, payload, opts) {
    if (!host) return;
    const data = payload || {};
    const fc = data.forecast;
    const fcV2 = data.forecastV2 || null;
    const etfs = Array.isArray(data.etfs) ? data.etfs : [];
    const hist = (data.review && data.review.compareHistory) || data.compareHistory || null;
    const nodeIdx = (opts && opts.idx) || '④';
    if (!fc || !Array.isArray(fc.items) || !fc.items.length) {
      lastModel = null;
      host.innerHTML = '';
      return;
    }
    const model = buildModel(fc, fcV2, etfs, data.updatedAt);
    model.live = buildLiveModel(fc, fcV2, etfs, model.rows);
    lastModel = model;
    const prev = host.querySelector('#etfDiffCard');
    const wasOpen = !!(prev && prev.open);

    const pill = winnerPill(model.primaryWinner);
    const p = model.primary;
    const histTag = hist && Number(hist.overlapDays) > 0
      ? ` · 历史共同样本 ${Number(hist.overlapDays)} 日${hist.sufficient ? '' : '（累积中）'}`
      : '';
    const summarySub = `平均偏差 V1 ${ppAbs(p.v1Avg)} · V2 ${ppAbs(p.v2Avg)} · 平均 |V2−V1| ${model.avgAbsDiff != null ? `${model.avgAbsDiff.toFixed(2)}pp` : '—'} · 区间命中 V1 ${model.v1In}/${model.v1InN} · V2 ${model.v2In}/${model.v2InN} · 行情 ${model.quoteClock || '—'}${histTag}`;
    const summary = window.EtfNode
      ? window.EtfNode.summaryHtml(nodeIdx, TITLE, {
        pillHtml: `<span class="ed-pill ${pill.cls}">${esc(pill.text)}</span>`,
        subHtml: `<span class="etp-node-sub">${esc(summarySub)}</span>`,
      })
      : `<span class="etp-node-title">${esc(TITLE)}</span>`;

    const { kpis, chips } = renderSummaryHtml(model);
    const historyHtml = renderHistoryHtml(hist);
    const table = renderTableHtml(model);
    const quoteFoot = [
      model.quoteClock ? `现价行情时间 ${esc(model.quoteClock)} 北京时间${model.srcName ? `（${esc(model.srcName)}）` : ''}` : '现价行情时间 —',
      model.quoteStamp ? `接口快照 ${esc(model.quoteStamp)}` : '',
    ].filter(Boolean).join(' · ');

    host.innerHTML = `
      <details class="etp-fold etp-node-fold etf-page-node etf-diff-node" id="etfDiffCard"${wasOpen ? ' open' : ''}>
        <summary class="etp-fold-summary">${summary}</summary>
        <div class="etp-fold-body etf-page-node-body">
          <div class="etf-diff" id="etfDiffContent">
            <div class="ed-block ed-live-block">
              <div class="ed-block-head">
                <h3>图 0 · 实时预判点位 V1 / V2 折线对照${model.live.date ? `（${esc(model.live.date)}${model.live.prev ? ' · 上一交易日' : ''}）` : ''}</h3>
                <span class="ed-legend">
                  <span class="ed-lg"><i class="ed-sw ed-sw-line-v1"></i>V1 实时点位（实线 + 圆点）</span>
                  <span class="ed-lg"><i class="ed-sw ed-sw-line-v2"></i>V2 实时点位（虚线 + 菱形）</span>
                  <span class="ed-lg"><i class="ed-sw ed-sw-spot"></i>现价涨跌幅</span>
                  <span class="ed-us">按标的分面板 · 纵轴为该标的预判/现价涨跌幅（%）· 各点位直标价格与涨跌 · 红涨绿跌 · 10:00 → 15:00（整点 / 半点）</span>
                </span>
              </div>
              <div class="ed-chart-wrap" id="etfDiffLiveWrap"><div class="ed-chart-empty">展开并绘制实时折线…</div></div>
              <div class="ed-block-note ed-live-note">V1 取自 forecast.liveHistory、V2 取自 forecastV2.liveHistory；整点与半点均采集（每半小时首个快照冻结），密集点位自动抽稀价格标注，悬停每个点位仍可查看版本价格 / 涨跌与 V2−V1 差；每行右上直标最新 V1 / V2 及与现价的绝对偏差，右侧菱形标出当前现价涨跌幅。</div>
            </div>
            <div class="ed-group ed-now-group">
              <div class="ed-group-head">
                <span class="ed-group-tag ed-tag-now">即时贴近度（盘中动态）</span>
                <span class="ed-group-note">按当前现价距离计算，仅反映此刻，非历史胜率</span>
              </div>
              ${kpis}
              <div class="ed-scenarios" aria-label="分场景即时胜负摘要">${chips}</div>
            </div>
            ${historyHtml}
            <div class="ed-block">
              <div class="ed-block-head">
                <h3>三场景差异对照表（V1 / V2 / 现价）</h3>
                <span class="ed-block-note">V2−V1 = V2 中枢 − V1 中枢 · 偏差越小越贴近现价 · 窄屏可左右滑动查看全部 9 列</span>
              </div>
              ${table}
            </div>
            <div class="ed-block">
              <div class="ed-block-head">
                <h3>图 1 · V1 / V2 预判区间与现价对照</h3>
                <span class="ed-legend">
                  <span class="ed-lg"><i class="ed-sw ed-sw-solid-v1"></i>V1 区间（实心 + 圆点）</span>
                  <span class="ed-lg"><i class="ed-sw ed-sw-hatch-v2"></i>V2 区间（斜纹 + 菱形）</span>
                  <span class="ed-lg"><i class="ed-sw ed-sw-spot"></i>现价</span>
                  <span class="ed-lg"><i class="ed-sw ed-sw-link"></i>行间连线标注 V2−V1</span>
                </span>
              </div>
              <div class="ed-chart-wrap" id="etfDiffRangeWrap"><div class="ed-chart-empty">展开并绘制图表…</div></div>
            </div>
            <div class="ed-block">
              <div class="ed-block-head">
                <h3>图 2 · 预判中枢与现价偏差（pp，越小越贴近现价）</h3>
                <span class="ed-legend">
                  <span class="ed-lg"><i class="ed-sw ed-sw-v1"></i>V1 偏差</span>
                  <span class="ed-lg"><i class="ed-sw ed-sw-v2"></i>V2 偏差</span>
                  <span class="ed-lg">描边加粗 = 该场景更贴近现价</span>
                </span>
              </div>
              <div class="ed-chart-wrap" id="etfDiffDevWrap"><div class="ed-chart-empty">展开并绘制图表…</div></div>
              <div class="ed-readout" id="etfDiffReadout">${READOUT_DEFAULT}</div>
            </div>
            <div class="ed-footnote">
              <b>口径：</b>V2−V1 = V2 预判中枢 − V1 预判中枢（pp，正红负绿）；偏差 = |预判中枢 − 现价涨跌幅|（pp），四舍五入到 0.01pp 相等记「持平」；区间命中 = 现价涨跌幅位于预判区间内；预判中枢优先取模型调整值，缺失时取区间中点。<br>
              <b>「谁更准」：</b>上方分为两组——「即时贴近度」按当前现价距离计算（主判定优先盘中实时预判行，无实时快照时退回收盘预判并在场景标签中标注「主判定」），不是历史胜率；「历史累计对照」读取 review.compareHistory，仅按 V1/V2 共同有快照的已收盘交易日交集计算，共同样本 &lt;20 日标「样本累积中」仅供参考。<br>
              <b>数据：</b>${quoteFoot} · 实时折线取 forecast / forecastV2 的 liveHistory 与 live.items，区间与偏差对照取 forecast / forecastV2 / etfs，历史对照取 review.compareHistory，随 15 分钟快照刷新。
            </div>
          </div>
        </div>
      </details>`;

    bindHover(host);
    if (wasOpen) paintCharts();
  }

  document.addEventListener('toggle', (ev) => {
    const t = ev.target;
    if (!t || t.id !== 'etfDiffCard' || !t.open) return;
    paintCharts();
  }, true);

  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      paintCharts();
    });
  });

  function themeIdx() {
    const fn = window.SiteForecast && window.SiteForecast.themePrefix;
    const prefix = typeof fn === 'function' ? fn() : '';
    if (!prefix) return '④';
    return window.EtfNode ? window.EtfNode.formatIdx('3', prefix) : `${prefix}-3`;
  }

  function renderTheme(payload) {
    if (!document.documentElement.dataset.pack) return;
    let host = document.getElementById('etfDiffThemeBox');
    if (!host) {
      const root = document.getElementById('etfForecastModule');
      if (!root) return;
      host = document.createElement('div');
      host.id = 'etfDiffThemeBox';
      host.className = 'etf-diff-box etf-diff-theme-box';
      const review = document.getElementById('etfReviewThemeBox');
      if (review && review.parentNode === root) root.insertBefore(host, review);
      else root.appendChild(host);
    }
    render(host, payload || window.__etfApiData, { idx: themeIdx() });
  }

  window.addEventListener('etf-api-data', (ev) => {
    if (!document.documentElement.dataset.pack) return;
    renderTheme(ev.detail || window.__etfApiData);
  });

  window.EtfDiff = { render, renderTheme, repaint: paintCharts };
})();
