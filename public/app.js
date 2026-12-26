'use strict';

const $ = (id) => document.getElementById(id);

const COLORS = {
  sky: '#38bdf8',
  amber: '#f59e0b',
  violet: '#a78bfa',
  emerald: '#22c55e',
  rose: '#ef4444',
  pink: '#f472b6',
  muted: '#64748b',
};

let currentState = null;
const chartRegistry = new Map();

const fmtMoney = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const fmtPrice = (n) => '$' + (Number(n) || 0).toFixed(2);
const fmtSigned = (n, d = 2) => {
  const v = Number(n) || 0;
  return (v > 0 ? '+' : '') + v.toFixed(d);
};
const fmtPct = (n, d = 2) => fmtSigned(n, d) + '%';
const fmtPp = (n) => fmtSigned(n, 2) + 'pp';
const clsOf = (n) => (Number(n) > 0 ? 'up' : Number(n) < 0 ? 'down' : 'flat');
const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');
function timeLabel(iso) {
  if (!iso) return '--';
  const d = new Date(iso);
  return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

function setLive(stale, refreshing) {
  const pill = $('livePill');
  const text = $('liveText');
  pill.classList.toggle('stale', !!stale);
  if (refreshing) text.textContent = '缓存已出 · 后台刷新中';
  else text.textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
}

function showError(msg) {
  let el = document.querySelector('.error-banner');
  if (!el) {
    el = document.createElement('div');
    el.className = 'error-banner';
    document.querySelector('.wrap').prepend(el);
  }
  if (!msg) {
    el.classList.remove('show');
    el.textContent = '';
    return;
  }
  el.classList.add('show');
  el.textContent = msg;
}

function renderTicker(s) {
  const items = [
    ['QQQ', s.quote.QQQ],
    ['TQQQ', s.quote.TQQQ],
    ['SGOV', s.quote.SGOV],
  ];
  $('ticker').innerHTML = items.map(([sym, q]) => `
    <div class="tick">
      <span class="sym">${sym}</span>
      <span class="px">${fmtPrice(q.price)}</span>
      <span class="chg ${clsOf(q.changePct)}">${fmtPct(q.changePct)}</span>
    </div>
  `).join('');
}

function renderVerdict(s) {
  const sig = s.signal;
  const tier = s.tiers[sig.tier] || { name: sig.tierName || '--', alloc: sig.target || '--', note: '', color: '#94a3b8' };
  const colorMap = { 1: '#f87171', 2: '#38bdf8', 3: '#f59e0b', 4: '#a78bfa', 5: '#34d399' };
  const color = tier.color || colorMap[sig.tier] || '#94a3b8';

  $('tierNum').textContent = sig.tier;
  $('tierNum').style.background = `linear-gradient(180deg, #fff, ${color})`;
  $('tierNum').style.webkitBackgroundClip = 'text';
  $('tierName').textContent = tier.name;
  $('tierAlloc').textContent = tier.alloc + (tier.note ? ' · ' + tier.note : '');

  const badge = $('tierBadge');
  badge.textContent = '档位 ' + sig.tier;
  badge.style.color = color;
  badge.style.borderColor = color + '59';
  badge.style.background = color + '1f';

  $('actionValue').textContent = sig.unchanged ? '按兵不动' : `次日开盘：调仓至 ${tier.alloc}`;

  const posLabel = { SGOV: 'SGOV 短债', QQQ: 'QQQ', TQQQ: 'TQQQ' }[s.ledger.position] || s.ledger.position;
  if (sig.unchanged) {
    $('actionSub').textContent = `当前持有 100% ${posLabel}，今晚美股开盘无需操作；收盘后重新核对五盏灯与战术因子。`;
  } else if (sig.targetPosition === 'MIX_30_70') {
    const q30 = s.levels.shares.qqq30 || Math.floor((s.ledger.equity * 0.3) / (s.quote?.QQQ?.price || 600));
    const s70 = s.levels.shares.sgov70 || Math.floor((s.ledger.equity * 0.7) / (s.quote?.SGOV?.price || 100));
    $('actionSub').textContent = `从 ${posLabel} 调仓为 30% QQQ（约 ${q30.toLocaleString('en-US')} 股）+ 70% SGOV（约 ${s70.toLocaleString('en-US')} 股），次日开盘人工执行。`;
  } else {
    let shares = s.levels.shares.sgov;
    if (sig.targetPosition === 'QQQ') shares = s.levels.shares.qqq;
    if (sig.targetPosition === 'TQQQ') shares = sig.tier === 1 ? s.levels.shares.tqqq15x : s.levels.shares.tqqq;
    $('actionSub').textContent = `卖出 ${posLabel} → 买入 ${tier.alloc}，按当前净值约 ${shares.toLocaleString('en-US')} 股，次日开盘人工执行。`;
  }

  // 按真实权重渲染堆叠目标仓位条
  const alloc = sig.allocation || (
    sig.targetPosition === 'SGOV' ? { qqqPct: 0, tqqqPct: 0, sgovPct: 100 }
      : sig.targetPosition === 'QQQ' ? { qqqPct: 100, tqqqPct: 0, sgovPct: 0 }
      : { qqqPct: 0, tqqqPct: sig.tier === 1 ? 150 : 100, sgovPct: 0 }
  );
  const segs = [];
  if (alloc.tqqqPct > 0) segs.push({ cls: 'tqqq', label: `TQQQ ${alloc.tqqqPct}%`, w: Math.min(100, alloc.tqqqPct) });
  if (alloc.qqqPct > 0) segs.push({ cls: 'qqq', label: `QQQ ${alloc.qqqPct}%`, w: alloc.qqqPct });
  if (alloc.sgovPct > 0) segs.push({ cls: 'sgov', label: `SGOV ${alloc.sgovPct}%`, w: alloc.sgovPct });
  const posBar = $('posBar');
  if (posBar) {
    posBar.innerHTML = segs.map((sg) =>
      `<div class="pos-seg-fill ${sg.cls}" style="width:${sg.w}%">${sg.label}</div>`
    ).join('');
  }
  $('posValue').textContent = tier.alloc;

  // 短期动量与战术因子诊断条
  const momEl = $('m5MomentumRow');
  const m = sig.momentum;
  if (momEl && m) {
    const c1 = m.chg1dPct >= 0 ? 'up' : 'down';
    const c5 = m.chg5dPct >= 0 ? 'up' : 'down';
    momEl.innerHTML = [
      `<span class="mom-pill">QQQ 1日 <b class="${c1}">${m.chg1dPct >= 0 ? '+' : ''}${m.chg1dPct.toFixed(2)}%</b></span>`,
      `<span class="mom-pill">5日 <b class="${c5}">${m.chg5dPct >= 0 ? '+' : ''}${m.chg5dPct.toFixed(2)}%</b></span>`,
      m.rsi14 != null ? `<span class="mom-pill">RSI(14) <b>${m.rsi14.toFixed(1)}</b></span>` : '',
      m.vsMa20Pct != null ? `<span class="mom-pill">距MA20 <b class="${m.vsMa20Pct >= 0 ? 'up' : 'down'}">${m.vsMa20Pct >= 0 ? '+' : ''}${m.vsMa20Pct.toFixed(1)}%</b></span>` : '',
      `<span class="mom-pill">左侧试仓共振 <b>${m.tacticalHits}/3</b></span>`,
    ].filter(Boolean).join('');
  }

  $('chipTech').textContent = `技术 ${sig.techCount}/2`;
  $('chipMacro').textContent = `宏观 ${sig.macroCount}/3`;
  $('chipTech').className = 'mini-chip ' + (sig.techCount === 2 ? 'ok' : 'warn');
  $('chipMacro').className = 'mini-chip ' + (sig.macroCount >= 2 ? 'ok' : 'warn');
  $('chipGuard').textContent = sig.tier === 5 ? '防守模式' : sig.tier === 4 ? '左侧试仓' : sig.tier === 3 ? '顺势持股' : '进攻模式';
  $('chipGuard').className = 'mini-chip ' + (sig.tier >= 5 ? 'warn' : 'ok');
  const scoreEl = $('chipScore');
  if (scoreEl) {
    const sc = sig.convictionScore != null ? sig.convictionScore : '--';
    scoreEl.textContent = `进攻分 ${sc}/100`;
    scoreEl.className = 'mini-chip ' + (sc >= 60 ? 'ok' : 'warn');
  }
  const reasonEl = $('verdictReason');
  if (reasonEl) {
    if (sig.whyAction) {
      reasonEl.textContent = `分析师判定：${sig.whyAction}`;
    } else {
      const tLabel = sig.techCount === 2 ? '趋势全亮（双均线确认）' : sig.techCount === 1 ? '趋势分化（1/2 亮灯）' : '趋势偏弱（0/2 亮灯）';
      const mLabel = sig.macroCount >= 2 ? `宏观友好（${sig.macroCount}/3 亮灯）` : `宏观偏紧（${sig.macroCount}/3 亮灯）`;
      reasonEl.textContent = `判定依据：${tLabel} + ${mLabel} → 对应档位 ${sig.tier}（${tier.name} · ${tier.alloc}）。`;
    }
  }

  // 顶部策略公式置顶条（高亮日期、关键数字与输出档位）
  const pinEl = $('m5PinBanner');
  if (pinEl) {
    const asOfDate = s.asOf?.qqq || '--';
    const d1 = m ? `${m.chg1dPct >= 0 ? '+' : ''}${m.chg1dPct.toFixed(2)}%` : '--';
    const d1Cls = m && m.chg1dPct >= 0 ? 'up' : 'down';
    const fngTxt = m && m.fngScore != null ? Math.round(m.fngScore) : '--';
    const vixTxt = m && m.vixRatio3m != null ? m.vixRatio3m.toFixed(3) : '--';
    let formulaHtml = '';
    if (sig.tier === 4 && m) {
      formulaHtml = `<b>${esc(asOfDate)}</b> QQQ 反弹 <span class="pin-num ${d1Cls}">${d1}</span> + CNN 极度恐慌 <span class="pin-num warn">${fngTxt}</span> + VIX 期限正价差 <span class="pin-num sky">${vixTxt}</span>，<b>${m.tacticalHits} 项共振</b>（<span class="pin-num accent">${m.tacticalHits}/3</span>）→ 输出 <span class="pin-tier" style="color:${color};border-color:${color}66;background:${color}1f">档位 4 · ${esc(tier.name)}（${esc(tier.alloc)}）</span>`;
    } else {
      formulaHtml = `<b>${esc(asOfDate)}</b> 技术灯 <span class="pin-num sky">${sig.techCount}/2</span> + 宏观灯 <span class="pin-num warn">${sig.macroCount}/3</span> + QQQ 1日 <span class="pin-num ${d1Cls}">${d1}</span> → 输出 <span class="pin-tier" style="color:${color};border-color:${color}66;background:${color}1f">档位 ${sig.tier} · ${esc(tier.name)}（${esc(tier.alloc)}）</span>`;
    }
    pinEl.innerHTML = `<span class="pin-tag">策略置顶</span><div class="pin-text">${formulaHtml}</div>`;
  }
}

const BULB_SVG = '<svg class="bulb" viewBox="0 0 24 24" aria-hidden="true">'
  + '<path class="bulb-glass" d="M12 2.6a6.6 6.6 0 0 0-3.9 11.93c.5.36.8.93.8 1.55V17a1 1 0 0 0 1 1h4.2a1 1 0 0 0 1-1v-.92c0-.62.3-1.19.8-1.55A6.6 6.6 0 0 0 12 2.6Z"/>'
  + '<path class="bulb-base" d="M9.6 20h4.8M10.3 22h3.4"/></svg>';

function lightRow(green, name, badgeFail, badgeOk, value, subs) {
  return `
    <div class="light ${green ? 'on' : 'off'}">
      ${BULB_SVG}
      <div class="light-main">
        <div class="light-head">
          <span class="light-name">${esc(name)}</span>
          <span class="light-badge ${green ? 'ok' : 'fail'}">${green ? badgeOk : badgeFail}</span>
        </div>
        <div class="light-value">${esc(value)}</div>
        ${subs.map((t) => `<div class="light-detail">${esc(t)}</div>`).join('')}
      </div>
    </div>`;
}

function renderLights(s) {
  const q = s.market.qqq;
  const v = s.market.tqqq;
  const dff = s.macro.dff;
  const baa = s.macro.baa;
  const dfii = s.macro.dfii10;
  const maGapPct = q.ma200 ? (q.adjClose / q.ma200 - 1) * 100 : null;

  const rows = [
    lightRow(
      s.signal.t1, '技术灯 1 · QQQ vs MA200', '跌破', '站上', fmtPrice(q.adjClose),
      [
        `200 日均线 ${fmtPrice(q.ma200)}（${fmtPct(maGapPct, 1)}）`,
        q.maNext != null ? `明晚线 ${fmtPrice(q.maNext)}（${fmtPct(q.maNextGapPct, 1)}）` : '明晚线 —',
      ],
    ),
    lightRow(
      s.signal.t2, '技术灯 2 · TQQQ 30 日波动', '超限', '合规', `${v.vol30.toFixed(1)}%`,
      [
        `风控上限 ${v.volLimit}%`,
        s.signal.t2 ? '波动可控，允许加杠杆' : '高波动，关闭杠杆',
      ],
    ),
    lightRow(
      s.signal.m1, '宏观灯 1 · 政策利率 DFF', '红灯', '绿灯', `${dff.value.toFixed(2)}%`,
      [
        `63 日 ${fmtPp(dff.change)}（≤+${dff.limit.toFixed(2)}）`,
        `观测 ${dff.obsDate || s.asOf.fred}`,
      ],
    ),
    lightRow(
      s.signal.m2, '宏观灯 2 · 信用利差 BAA', '红灯', '绿灯', `${baa.value.toFixed(2)}%`,
      [
        `63 日 ${fmtPp(baa.change)}（≤+${baa.limit.toFixed(2)}）· 水平 <${baa.levelLimit.toFixed(2)}%`,
        `观测 ${baa.obsDate || s.asOf.fred}`,
      ],
    ),
    lightRow(
      s.signal.m3, '宏观灯 3 · 10Y 实际利率', '红灯', '绿灯', `${dfii.value.toFixed(2)}%`,
      [
        `63 日 ${fmtPp(dfii.change)}（≤+${dfii.limit.toFixed(2)}）`,
        `观测 ${dfii.obsDate || s.asOf.fred}`,
      ],
    ),
  ];
  $('lightList').innerHTML = rows.join('');
  const techOn = [s.signal.t1, s.signal.t2].filter(Boolean).length;
  const macroOn = [s.signal.m1, s.signal.m2, s.signal.m3].filter(Boolean).length;
  $('lightScore').textContent = `技术 ${techOn}/2 · 宏观 ${macroOn}/3`;
}

function levelRow(sym, side, sideCls, trigger, now, gap) {
  return `
    <div class="level-row">
      <span class="sym">${sym}</span>
      <span class="side ${sideCls}">${side}</span>
      <span class="trigger">${trigger}</span>
      <span class="now">${now}</span>
      <span class="gap">${gap}</span>
    </div>`;
}

function renderLevels(s) {
  const L = s.levels;
  const q = s.market.qqq;
  const v = s.market.tqqq;
  const sig = s.signal;
  const m = sig.momentum || {};
  const q30Shares = L.shares.qqq30 || Math.floor((s.ledger.equity * 0.3) / (q.close || 600));
  const rows = [
    `<div class="level-row head"><span>标的</span><span>方向</span><span>触发条件</span><span class="now">当前</span><span>距离</span></div>`,
    levelRow('QQQ 30%', sig.tier === 4 ? '已触发' : '试仓', sig.tier === 4 ? 'buy' : 'off', '左侧共振 ≥2/3（反弹/恐慌/VIX正价差）', `共振 ${m.tacticalHits ?? '--'}/3`, sig.tier === 4 ? '档位 4' : '待触发'),
    levelRow('QQQ 100%', sig.tier === 3 ? '已触发' : '加满', sig.tier <= 3 ? 'buy' : 'off', `收盘 ≥ ${fmtPrice(L.qqqEntry)} 或宏观 ≥2/3`, fmtPrice(q.close), q.distancePct > 0 ? `+${q.distancePct.toFixed(1)}%` : '已站上'),
    levelRow('QQQ 清仓', '卖出', 'sell', `收盘 < ${fmtPrice(L.qqqExit)} 且宏观 ≤1/3 且无共振`, '—', '档位 5'),
    levelRow('TQQQ', '杠杆', v.vol30 <= L.tqqqVolLimit && sig.tier <= 2 ? 'buy' : 'off', `波动率 ≤ ${L.tqqqVolLimit}% 且档位 1/2`, `${v.vol30.toFixed(1)}%`, L.volGap > 0 ? `差 ${L.volGap.toFixed(1)}pp` : '已达标'),
    levelRow('SGOV', sig.tier === 5 ? '100%持有' : sig.tier === 4 ? '70%底仓' : '待命', sig.tier >= 4 ? 'hold' : 'off', '档位 4 (70%) / 档位 5 (100%)', fmtPrice(s.quote.SGOV.price), sig.tier === 5 ? '彻底防守' : sig.tier === 4 ? '试仓底仓' : '待命'),
    levelRow('安全池', '抽取', 'sell', `净值 ≥ ${fmtMoney(L.profitTakeEquity)}`, fmtMoney(s.ledger.equity), `+${((L.profitTakeEquity / s.ledger.equity - 1) * 100).toFixed(1)}%`),
    levelRow('安全池', '补仓', 'buy', `净值 ≤ ${fmtMoney(L.refillEquity)}`, fmtMoney(s.ledger.equity), `需再跌 ${((1 - L.refillEquity / s.ledger.equity) * 100).toFixed(1)}%`),
  ];
  $('levelsTable').innerHTML = rows.join('');

  const nowProfit = Math.max(0, (s.ledger.equity - s.ledger.baseline) * s.config.profitTakeShare);
  $('levelCallouts').innerHTML = `
    <div class="callout">
      <div class="k">按净值可买（QQQ 30% / 100% / TQQQ）</div>
      <div class="v">${q30Shares.toLocaleString('en-US')} / ${s.levels.shares.qqq.toLocaleString('en-US')} / ${s.levels.shares.tqqq.toLocaleString('en-US')}</div>
      <div class="s">股数按最新收盘价折算</div>
    </div>
    <div class="callout">
      <div class="k">若此刻触发抽水</div>
      <div class="v">${fmtMoney(nowProfit)}</div>
      <div class="s">盈利的 ${(s.config.profitTakeShare * 100).toFixed(0)}% 转入短债池</div>
    </div>
    <div class="callout">
      <div class="k">现金每天利息</div>
      <div class="v">≈ ${fmtMoney(s.ledger.dailyCarry)}</div>
      <div class="s">${s.ledger.carryYield.toFixed(2)}% 年化 · SGOV 计息</div>
    </div>`;
}

function renderLedger(s) {
  const l = s.ledger;
  $('equity').textContent = fmtMoney(l.equity);
  $('pnl').innerHTML = `<span class="${clsOf(l.pnl)}">${fmtMoney(l.pnl)}（${fmtPct(l.pnlPct)}）</span>`;
  $('pool').textContent = fmtMoney(l.pool);
  $('carry').innerHTML = `<span class="up">+${fmtMoney(l.dailyCarry)}/日</span> · 短债计息`;
  $('ledgerAsOf').textContent = '净值截至 ' + (s.asOf.equity || '--');

  const pt = Math.min(100, Math.max(0, l.progressToProfitTake * 100));
  $('ptPct').textContent = pt.toFixed(1) + '%';
  $('ptBar').style.width = pt + '%';
  $('ptFoot').textContent = `还差 ${fmtMoney(Math.max(0, s.levels.profitTakeEquity - l.equity))}（+${((s.levels.profitTakeEquity / l.equity - 1) * 100).toFixed(1)}%）触发首次抽水`;

  const rf = Math.min(100, Math.max(0, l.progressAboveRefill * 100));
  $('rfPct').textContent = rf.toFixed(1) + '%';
  $('rfBar').style.width = rf + '%';
  $('rfFoot').textContent = l.pool > 0
    ? `池内 ${fmtMoney(l.pool)} 可补；净值再跌 ${(100 - rf).toFixed(1)}% 触发`
    : `池内暂为 $0；净值跌到 ${fmtMoney(s.levels.refillEquity)} 且池内有钱才会补仓`;

  $('peak').textContent = fmtMoney(l.peak);
  $('drawdown').innerHTML = `<span class="${clsOf(l.drawdownFromPeak)}">${fmtPct(l.drawdownFromPeak)}</span>`;
  $('monthly').textContent = fmtMoney(s.levels.monthlyAmount);
  $('nextWithdraw').textContent = s.levels.nextWithdrawDate;
}

function macroState(elId, green) {
  const el = $(elId);
  el.textContent = green ? '亮' : '灭';
  el.className = 'macro-state ' + (green ? 'on' : 'off');
}

function renderMacroNotes(s) {
  const d = s.macro.dff;
  const b = s.macro.baa;
  const f = s.macro.dfii10;
  macroState('m1State', d.green);
  macroState('m2State', b.green);
  macroState('m3State', f.green);

  $('dffNote').innerHTML = `最新 <b>${d.value.toFixed(2)}%</b> · 63 日 ${fmtPp(d.change)}（基准 ${d.base.toFixed(2)}%） · 红线 ≤ +0.25pp`;
  $('baaNote').innerHTML = `利差 <b>${b.value.toFixed(2)}%</b> · 63 日 ${fmtPp(b.change)} · 红线 ≤ +0.50pp / 3.00%`;
  $('dfiiNote').innerHTML = `最新 <b>${f.value.toFixed(2)}%</b> · 63 日 ${fmtPp(f.change)}（基准 ${f.base.toFixed(2)}%） · 红线 ≤ +0.35pp`;
}

function renderPaths(s) {
  const icons = ['A', 'B', 'C', 'D'];
  $('paths').innerHTML = s.signal.paths.map((p, i) => `
    <div class="path ${p.active ? 'active' : ''}">
      <div class="path-icon">${icons[i] || '·'}</div>
      <div>
        <div class="path-title">${esc(p.title)}</div>
        <div class="path-detail">${esc(p.detail)}</div>
        <div class="path-result">${esc(p.result)}</div>
      </div>
    </div>
  `).join('');
}

function renderTiers(s) {
  const conds = {
    1: '技术 2/2 + 宏观 3/3',
    2: '技术 2/2 + 宏观 2/3',
    3: 'QQQ 站上 200 日线 或 宏观 ≥2/3',
    4: '未达顺势，但满足短期反弹/恐慌/VIX正价差共振',
    5: 'QQQ 跌破 200 日线 且 宏观 ≤1/3 且无左侧共振',
  };
  const colors = { 1: '#f87171', 2: '#38bdf8', 3: '#f59e0b', 4: '#a78bfa', 5: '#34d399' };
  $('tierLadder').innerHTML = [1, 2, 3, 4, 5].filter((id) => s.tiers[id]).map((id) => {
    const t = s.tiers[id];
    const active = s.signal.tier === id;
    return `
      <div class="tier-card ${active ? 'active' : ''}" style="${active ? `border-color:${colors[id]}66;box-shadow:0 0 0 1px ${colors[id]}22` : ''}">
        ${active ? '<span class="t-now" style="color:' + colors[id] + ';background:' + colors[id] + '1f;border-color:' + colors[id] + '55">当前</span>' : ''}
        <div class="t-id">档位 ${id}</div>
        <div class="t-name" style="color:${colors[id]}">${esc(t.name)}</div>
        <div class="t-alloc" style="color:${colors[id]}">${esc(t.alloc)}</div>
        <div class="t-note">${esc(t.note)}</div>
        <div class="t-cond">${esc(conds[id])}</div>
      </div>`;
  }).join('');
}

function chartTooltip(el, cfg, index, geom) {
  const tip = el.querySelector('.chart-tip');
  if (!tip) return;
  const first = cfg.series[0];
  const n = first.data.length;
  const i = Math.max(0, Math.min(n - 1, index));
  const date = first.data[i].d;
  const rowsHtml = cfg.series.map((se) => {
    const p = se.data[i];
    if (!p || p.v == null) return '';
    return `<div class="tt-row"><span class="tt-dot" style="background:${se.color}"></span>${esc(se.name)}：${cfg.yFmt(p.v)}</div>`;
  }).join('');
  tip.innerHTML = `<div class="tt-date">${date}</div>${rowsHtml}`;
  tip.classList.add('show');
  const rect = el.getBoundingClientRect();
  const g = geom || el._chartGeom || {};
  const frac = g.vs != null ? (i - g.vs) / Math.max(1, g.ve - g.vs) : i / Math.max(1, n - 1);
  const x = frac * (rect.width - 56 - 14) + 56;
  const vals = cfg.series.map((se) => (se.data[i] && se.data[i].v != null ? se.data[i].v : null)).filter((v) => v != null);
  const y = vals.length ? Math.max(40, Math.min(rect.height - 20, rect.height * 0.35)) : rect.height * 0.35;
  tip.style.left = x + 'px';
  tip.style.top = y + 'px';
}

function drawChart(el, cfg) {
  const CZ = window.ChartZoom;
  const rect = el.getBoundingClientRect();
  const W = Math.max(260, rect.width);
  if (!el._czBaseH) el._czBaseH = Math.max(120, rect.height || 180);
  const baseH = el._czBaseH;
  const pad = { l: 56, r: 14, t: 16, b: 26 };

  const allSeries = cfg.series.filter((s) => s.data && s.data.length);
  if (!allSeries.length) {
    el.innerHTML = '<div style="height:100%;display:grid;place-items:center;color:#64748b;font-size:12px">暂无图表数据（离线快照）</div>';
    return;
  }
  const n = allSeries[0].data.length;
  const baseKey = `app:${cfg.id}:${n}:${allSeries[0].data[0]?.d || ''}:${allSeries[0].data[n - 1]?.d || ''}`;
  const czState = CZ ? CZ.state(el) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
  if (CZ) CZ.ensureBase(el, baseKey);
  const mp = 6;
  const xView = CZ ? CZ.view(n, czState, mp) : { vs: 0, ve: n - 1, span: n, zoom: 1 };
  const vs = xView.vs;
  const ve = xView.ve;
  const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
  const H = Math.round(pad.t + pad.b + Math.max(40, baseH - pad.t - pad.b) * yZoom);
  el.style.height = H + 'px';
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;

  const values = [];
  allSeries.forEach((s) => s.data.forEach((p, i) => { if (i >= vs && i <= ve && p.v != null) values.push(p.v); }));
  (cfg.refLines || []).forEach((r) => values.push(r.y));
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const range = max - min;
  min -= range * 0.08;
  max += range * 0.08;

  const X = (i) => pad.l + ((i - vs) / Math.max(1, ve - vs)) * plotW;
  const Y = (v) => pad.t + (1 - (v - min) / (max - min)) * plotH;

  const parts = [];
  parts.push(`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">`);
  parts.push(`<defs>
    <linearGradient id="area-${cfg.id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${allSeries[0].color}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${allSeries[0].color}" stop-opacity="0"/>
    </linearGradient>
  </defs>`);

  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const v = min + ((max - min) * i) / ticks;
    const y = Y(v);
    parts.push(`<line class="grid-line" x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}"/>`);
    parts.push(`<text class="axis-label" x="${pad.l - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end">${cfg.yFmt(v)}</text>`);
  }

  const xTicks = 5;
  for (let i = 0; i < xTicks; i++) {
    const idx = Math.round(vs + (i / (xTicks - 1)) * (ve - vs));
    const d = allSeries[0].data[idx] && allSeries[0].data[idx].d;
    if (!d) continue;
    parts.push(`<text class="axis-label" x="${X(idx).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === xTicks - 1 ? 'end' : 'middle'}">${d.slice(5)}</text>`);
  }

  (cfg.refLines || []).forEach((r) => {
    if (r.y < min || r.y > max) return;
    const y = Y(r.y);
    parts.push(`<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" stroke="${r.color}" stroke-width="1.2" stroke-dasharray="5 4" opacity="0.85"/>`);
    parts.push(`<text class="thr-label" x="${W - pad.r - 2}" y="${(y - 5).toFixed(1)}" text-anchor="end" fill="${r.color}">${esc(r.label)}</text>`);
  });

  allSeries.forEach((se, si) => {
    let path = '';
    let started = false;
    let firstX = null;
    let lastX = null;
    se.data.forEach((p, i) => {
      if (i < vs || i > ve) { started = false; return; }
      if (p.v == null) { started = false; return; }
      const x = X(i).toFixed(1);
      const y = Y(p.v).toFixed(1);
      path += (started ? 'L' : 'M') + x + ' ' + y + ' ';
      if (!started) { firstX = x; started = true; }
      lastX = x;
    });
    if (si === 0 && path && firstX != null && lastX != null) {
      const baseY = Y(min).toFixed(1);
      const area = path + `L${lastX} ${baseY} L${firstX} ${baseY} Z`;
      parts.push(`<path d="${area}" fill="url(#area-${cfg.id})" stroke="none"/>`);
    }
    if (path) {
      parts.push(`<path d="${path}" fill="none" stroke="${se.color}" stroke-width="${se.width || 2}" stroke-linejoin="round" stroke-linecap="round" ${se.dash ? 'stroke-dasharray="5 4"' : ''}/>`);
    }
  });

  parts.push(`<line id="xh-${cfg.id}" x1="0" y1="${pad.t}" x2="0" y2="${H - pad.b}" stroke="#94a3b8" stroke-width="1" opacity="0"/>`);
  parts.push(`<rect id="hit-${cfg.id}" x="${pad.l}" y="${pad.t}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>`);
  parts.push('</svg>');
  parts.push('<div class="chart-tip"></div>');

  el.innerHTML = parts.join('');
  el._chartCfg = cfg;
  const geom = { pad, W, H, n, plotW, vs, ve, X };
  el._chartGeom = geom;

  const hit = el.querySelector(`#hit-${cfg.id}`);
  const xh = el.querySelector(`#xh-${cfg.id}`);
  const tip = el.querySelector('.chart-tip');
  if (hit) {
    hit.addEventListener('mousemove', (e) => {
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const visIdx = Math.round(((x - pad.l) / plotW) * (ve - vs));
      const idx = Math.max(vs, Math.min(ve, vs + visIdx));
      const sx = X(idx);
      if (xh) {
        xh.setAttribute('x1', sx.toFixed(1));
        xh.setAttribute('x2', sx.toFixed(1));
        xh.setAttribute('opacity', '0.4');
      }
      chartTooltip(el, cfg, idx, geom);
    });
    hit.addEventListener('mouseleave', () => {
      if (xh) xh.setAttribute('opacity', '0');
      if (tip) tip.classList.remove('show');
    });
  }
  if (CZ) {
    const bar = CZ.mountBar(el, { showX: true, showY: true });
    CZ.bind(el, {
      controls: bar,
      svgSelector: 'svg',
      hitSelector: `#hit-${cfg.id}`,
      getTotal: () => n,
      minPoints: mp,
      onChange: () => drawChart(el, cfg),
    });
  }
}

const formatPrice = (v) => '$' + Number(v).toFixed(0);
const formatVol = (v) => Number(v).toFixed(0) + '%';
const formatPp = (v) => (Number(v) >= 0 ? '+' : '') + Number(v).toFixed(2);

function renderCharts(s) {
  chartRegistry.clear();

  const qqqEl = $('qqqChart');
  drawChart(qqqEl, {
    id: 'qqq',
    series: [
      { name: 'QQQ', color: COLORS.sky, data: s.market.qqq.series, width: 2.2 },
      { name: '200DMA', color: COLORS.amber, data: s.market.qqq.series.map((p) => ({ d: p.d, v: p.ma })), width: 1.6, dash: true },
    ],
    refLines: [{ y: s.levels.qqqEntry, color: COLORS.rose, label: '触发 ' + fmtPrice(s.levels.qqqEntry) }],
    yFmt: formatPrice,
  });
  chartRegistry.set('qqq', qqqEl);

  const volEl = $('volChart');
  drawChart(volEl, {
    id: 'vol',
    series: [{ name: '30D 波动率', color: COLORS.violet, data: s.market.tqqq.series, width: 2.2 }],
    refLines: [{ y: s.levels.tqqqVolLimit, color: COLORS.rose, label: '上限 ' + s.levels.tqqqVolLimit + '%' }],
    yFmt: formatVol,
  });
  chartRegistry.set('vol', volEl);

  const macroCfg = [
    ['dffChart', 'dff', s.macro.dff, COLORS.sky],
    ['baaChart', 'baa', s.macro.baa, COLORS.emerald],
    ['dfiiChart', 'dfii', s.macro.dfii10, COLORS.pink],
  ];
  macroCfg.forEach(([elId, id, m, color]) => {
    const el = $(elId);
    drawChart(el, {
      id,
      series: [{ name: m === s.macro.baa ? 'BAA 变化' : id.toUpperCase() + ' 变化', color, data: m.series, width: 2 }],
      refLines: [{ y: m.limit, color: COLORS.rose, label: '红线 +' + m.limit.toFixed(2) + 'pp' }],
      yFmt: formatPp,
    });
    chartRegistry.set(id, el);
  });
}

function renderAll(s) {
  currentState = s;
  setLive(s.stale, s.refreshing);
  if (s.stale && !s.refreshing) {
    showError(`数据源降级，正在使用最近一次成功数据：${(s.errors || []).join('; ') || '网络暂不可用'}`);
  } else {
    showError('');
  }
  $('asof').textContent = `行情 ${s.asOf.qqq} 收盘 · 宏观 ${s.asOf.fred} · ${window.SiteHeader.formatAsof(s.generatedAt)}`;
  $('footTime').textContent = '服务端生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });

  renderTicker(s);
  renderVerdict(s);
  renderLights(s);
  renderLevels(s);
  renderLedger(s);
  renderMacroNotes(s);
  renderCharts(s);
  renderPaths(s);
  renderTiers(s);
}

let retryTimer = null;
let retryCount = 0;

function pulseTone(score) {
  if (score == null) return { cn: '--', color: '#94a3b8' };
  if (score <= 24) return { cn: '极度恐惧', color: '#ef4444' };
  if (score <= 44) return { cn: '恐惧', color: '#f97316' };
  if (score <= 55) return { cn: '中性', color: '#94a3b8' };
  if (score <= 75) return { cn: '贪婪', color: '#22c55e' };
  return { cn: '极度贪婪', color: '#16a34a' };
}

function drawPulseGauge(score) {
  const svg = $('m5FngGauge');
  if (!svg) return;
  const cx = 110, cy = 104, rO = 92, rI = 66;
  const pol = (r, a) => { const t = (a * Math.PI) / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; };
  const seg = (a0, a1, c) => {
    const [x0, y0] = pol(rO, a0), [x1, y1] = pol(rO, a1), [x2, y2] = pol(rI, a1), [x3, y3] = pol(rI, a0);
    return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} A${rO} ${rO} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)} A${rI} ${rI} 0 0 0 ${x3.toFixed(1)} ${y3.toFixed(1)} Z" fill="${c}" opacity="0.28"/>`;
  };
  const color = pulseTone(score).color;
  const zones = [[180, 216, '#ef4444'], [216, 252, '#f97316'], [252, 288, '#94a3b8'], [288, 324, '#22c55e'], [324, 360, '#16a34a']];
  const v = Math.max(0, Math.min(100, score == null ? 50 : score));
  const ang = 180 + (v / 100) * 180;
  const [tx, ty] = pol(rO - 6, ang), [bx, by] = pol(rI + 10, ang);
  const parts = [
    `<defs><radialGradient id="pgGlow"><stop offset="0%" stop-color="${color}" stop-opacity="0.3"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></radialGradient></defs>`,
    `<circle cx="${cx}" cy="${cy}" r="82" fill="url(#pgGlow)"/>`,
    ...zones.map(([a0, a1, c]) => seg(a0, a1, c)),
    `<line x1="${bx.toFixed(1)}" y1="${by.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#e2e8f0" stroke-width="4" stroke-linecap="round"/>`,
    `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="6" fill="#0b1220" stroke="#e2e8f0" stroke-width="2"/>`,
  ];
  svg.innerHTML = parts.join('');
}

function renderPulseFng(f) {
  const score = f?.score != null ? Number(f.score) : null;
  const tone = f?.ratingCn ? { cn: f.ratingCn, color: pulseTone(score).color } : pulseTone(score);
  $('m5FngScore').textContent = score == null ? '--' : Math.round(score);
  $('m5FngScore').style.color = tone.color;
  $('m5FngRating').textContent = tone.cn;
  $('m5FngRating').style.color = tone.color;
  const sub = [];
  if (f?.previousClose != null) sub.push('前收 ' + Math.round(f.previousClose));
  if (f?.previousWeek != null) sub.push('一周 ' + Math.round(f.previousWeek));
  if (f?.timestamp) sub.push(new Date(f.timestamp).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }));
  $('m5FngSub').textContent = sub.join(' · ') || '--';
  drawPulseGauge(score);
}

const TERM_LABEL = { contango: '正价差', backwardation: '倒挂', 'backwardation-severe': '深度倒挂', mixed: '平坦', unknown: '--' };

function renderPulseVol(s) {
  const v = s.spot || {};
  const t = s.term || {};
  const stat = (name, value, sub, tone) =>
    `<div class="pstat"><div class="n">${name}</div><div class="v">${value}</div><div class="c ${tone || ''}">${sub}</div></div>`;
  const volStat = (name, q) => {
    const chg = q?.changePct;
    return stat(name, q?.price == null ? '--' : Number(q.price).toFixed(2), chg == null ? '--' : fmtPct(chg), chg == null ? '' : chg >= 0 ? 'tkr-up' : 'tkr-down');
  };
  $('m5VolStats').innerHTML = [
    volStat('VIX', v['^VIX']),
    volStat('VVIX', v['^VVIX']),
    volStat('VXN', v['^VXN']),
    stat('期限结构', TERM_LABEL[t.state] || '--', t.ratio3m == null ? '--' : 'VIX/3M ' + Number(t.ratio3m).toFixed(3), t.spotPremium ? 'tkr-up' : 'tkr-down'),
  ].join('');
}

async function loadPulse() {
  const get = (url) => fetch(url, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const [fg, vs] = await Promise.all([get('/api/fear-greed'), get('/api/vol/state')]);
  if (fg && fg.score != null) renderPulseFng(fg);
  else $('m5FngRating').textContent = '暂不可用';
  if (vs) renderPulseVol(vs);
}

async function loadVolAlerts() {
  const box = $('m5AlertNow');
  if (!box) return;
  try {
    const r = await fetch('/api/vol/alerts?limit=12', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const alerts = Array.isArray(d.alerts) ? d.alerts.slice(-6).reverse() : [];
    if (!alerts.length) {
      box.innerHTML = '<div class="alert-none">当前无波动率告警：VIX 涨幅、绝对水平、期限结构、放量反弹均未触发</div>';
      return;
    }
    box.innerHTML = alerts.map((a) => {
      const lv = a.level === 'critical' ? 'critical' : a.level === 'warning' ? 'warning' : 'info';
      const icon = lv === 'critical' ? '!!' : lv === 'warning' ? '!' : 'i';
      const at = a.at ? new Date(a.at).toLocaleString('zh-CN', { hour12: false }) : '';
      return `<div class="m5-alert-row ${lv}">
        <div class="m5-alert-icon">${icon}</div>
        <div>
          <div class="m5-alert-title">${esc(a.title || '')}</div>
          <div class="m5-alert-detail">${esc(a.detail || '')}${at ? ` · ${esc(at)}` : ''}</div>
        </div>
      </div>`;
    }).join('');
  } catch {
    box.innerHTML = '<div class="alert-none">告警数据暂不可用</div>';
  }
}

let rallyDriverCache = null;

async function loadRallyDriver(force) {
  const host = $('m5RallyDriverBody');
  if (!host || !window.SiteRallyDriver) return;
  try {
    const res = await fetch('/api/rally-driver' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data && data.windows) {
      rallyDriverCache = data;
      window.SiteRallyDriver.render(host, data);
      return;
    }
    if (rallyDriverCache) {
      window.SiteRallyDriver.render(host, {
        ...rallyDriverCache,
        stale: true,
        errors: data && data.error ? [String(data.error)] : rallyDriverCache.errors,
      });
      return;
    }
    window.SiteRallyDriver.render(host, data || { error: '数据暂不可用' });
  } catch (e) {
    if (rallyDriverCache) {
      window.SiteRallyDriver.render(host, { ...rallyDriverCache, stale: true });
    } else {
      window.SiteRallyDriver.render(host, { error: '无法连接上涨驱动力接口：' + e.message });
    }
  }
}

let retreatRadarCache = null;

async function loadRetreatRadar(force) {
  const host = $('m5RetreatRadarBody');
  if (!host || !window.SiteRetreatRadar) return;
  try {
    const res = await fetch('/api/retreat-radar' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data && data.available !== false && Array.isArray(data.dimensions)) {
      retreatRadarCache = data;
      window.SiteRetreatRadar.render(host, data);
      return;
    }
    if (retreatRadarCache) {
      window.SiteRetreatRadar.render(host, { ...retreatRadarCache, stale: true });
      return;
    }
    window.SiteRetreatRadar.render(host, data || { available: false, error: '数据暂不可用' });
  } catch (e) {
    if (retreatRadarCache) {
      window.SiteRetreatRadar.render(host, { ...retreatRadarCache, stale: true });
    } else {
      window.SiteRetreatRadar.render(host, { available: false, error: '无法连接撤退雷达接口：' + e.message });
    }
  }
}

let strategyLabCache = null;

async function loadStrategyLab(force) {
  const host = $('m5StrategyLabBody');
  if (!host || !window.SiteStrategyLab) return;
  try {
    const res = await fetch('/api/strategy-lab' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    if (data && Array.isArray(data.strategies)) {
      strategyLabCache = data;
      window.SiteStrategyLab.render(host, data);
      return;
    }
    if (strategyLabCache) {
      window.SiteStrategyLab.render(host, {
        ...strategyLabCache,
        stale: true,
        errors: data && data.error ? [String(data.error)] : strategyLabCache.errors,
      });
      return;
    }
    window.SiteStrategyLab.render(host, data || { available: false, error: '数据暂不可用' });
  } catch (e) {
    if (strategyLabCache) {
      window.SiteStrategyLab.render(host, { ...strategyLabCache, stale: true });
    } else {
      window.SiteStrategyLab.render(host, { available: false, error: '无法连接多策略回测接口：' + e.message });
    }
  }
}

let chandongSymbol = 'QQQ';
let chandongSeq = 0;
const chandongCache = new Map();
const CHANDONG_SNAPSHOT_KEY = 'chandong-snapshot-v1';

function readChandongSnapshot(symbol) {
  try {
    const raw = window.localStorage.getItem(CHANDONG_SNAPSHOT_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || saved.symbol !== symbol || !saved.data || saved.data.available === false) return null;
    const dataSym = String(saved.data.symbol || '').toUpperCase();
    if (dataSym && dataSym !== symbol) return null;
    return saved.data;
  } catch {
    return null;
  }
}

function writeChandongSnapshot(symbol, data) {
  try {
    if (!data || data.available === false || !data.charts) return;
    window.localStorage.setItem(CHANDONG_SNAPSHOT_KEY, JSON.stringify({ symbol, savedAt: Date.now(), data }));
  } catch { /* 隐私模式或配额不足时忽略 */ }
}

async function fetchChandong(symbol, force) {
  const res = await fetch('/api/chandong?symbol=' + encodeURIComponent(symbol) + (force ? '&refresh=1' : ''), { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function fetchChandongScan(symbols, force) {
  const list = Array.isArray(symbols) && symbols.length ? '?symbols=' + encodeURIComponent(symbols.join(',')) : '';
  let url = '/api/chandong/scan';
  if (list) url += list + (force ? '&refresh=1' : '');
  else if (force) url += '?refresh=1';
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

const chandongOptions = {
  onSymbol: (symbol, force) => loadChandong(symbol, force),
  onScan: (symbols, force) => fetchChandongScan(symbols, force),
};

async function loadChandong(symbol, force) {
  const host = $('m5ChandongSignalBody');
  if (!host || !window.SiteChandongSignal) return;
  const sym = String(symbol || chandongSymbol || 'QQQ').trim().toUpperCase() || 'QQQ';
  chandongSymbol = sym;
  const seq = ++chandongSeq;
  if (!chandongCache.has(sym)) {
    const localCached = readChandongSnapshot(sym);
    if (localCached) {
      chandongCache.set(sym, localCached);
      window.SiteChandongSignal.render(host, localCached, chandongOptions);
    }
  }
  try {
    const data = await fetchChandong(sym, force);
    if (seq !== chandongSeq) return data;
    if (data && data.available !== false) {
      chandongCache.set(sym, data);
      writeChandongSnapshot(sym, data);
      window.SiteChandongSignal.render(host, data, chandongOptions);
      return data;
    }
    const cached = chandongCache.get(sym);
    if (cached) {
      const fallback = { ...cached, stale: true, errors: data && data.error ? [String(data.error)] : cached.errors };
      window.SiteChandongSignal.render(host, fallback, chandongOptions);
      return fallback;
    }
    window.SiteChandongSignal.render(host, data && typeof data === 'object' ? data : { available: false, error: '数据暂不可用' }, chandongOptions);
    return data;
  } catch (e) {
    if (seq !== chandongSeq) return null;
    const cached = chandongCache.get(sym);
    if (cached) {
      const fallback = { ...cached, stale: true, errors: ['无法连接量化接口：' + e.message] };
      window.SiteChandongSignal.render(host, fallback, chandongOptions);
      return fallback;
    }
    const err = { available: false, error: '无法连接量化买卖点接口：' + e.message };
    window.SiteChandongSignal.render(host, err, chandongOptions);
    return err;
  }
}

async function load(force) {
  const btn = $('refreshBtn');
  btn.classList.add('loading');
  try {
    const res = await fetch('/api/state' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    renderAll(data);

    const pending = data.fromCache || data.refreshing || data.refreshTimeout;
    if (pending && retryCount < 6) {
      retryCount += 1;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => load(false), 9000);
    } else if (!pending) {
      retryCount = 0;
      clearTimeout(retryTimer);
    }
  } catch (e) {
    setLive(true);
    $('liveText').textContent = '连接失败';
    showError('无法连接策略服务：' + e.message + '。请确认 node server.js 正在运行。');
  } finally {
    btn.classList.remove('loading');
  }
}

$('refreshBtn').addEventListener('click', () => { load(true); loadPulse(); loadRetreatRadar(true); loadVolAlerts(); loadRallyDriver(true); loadStrategyLab(true); loadChandong(chandongSymbol, true); });

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!currentState) return;
    renderCharts(currentState);
  }, 180);
});

document.addEventListener('site:moduleexpand', (e) => {
  const id = e.detail && e.detail.id;
  if (id === 'm5ChandongSignal') {
    const host = $('m5ChandongSignalBody');
    if (host && window.SiteChandongSignal) window.SiteChandongSignal.redraw(host);
    return;
  }
  if (!currentState || (id !== 'm5Charts' && id !== 'm5Macro')) return;
  renderCharts(currentState);
});

load(false);
loadPulse();
loadRetreatRadar(false);
loadVolAlerts();
loadRallyDriver(false);
loadStrategyLab(false);
loadChandong('QQQ', false);
// 每 30 分钟强制回源一次，拉 QQQ 最新价（?refresh=1 忽略 raw 缓存直连上游）
setInterval(() => { load(true); loadPulse(); loadRetreatRadar(true); loadVolAlerts(); loadRallyDriver(true); loadStrategyLab(true); loadChandong(chandongSymbol, true); }, 30 * 60 * 1000);
