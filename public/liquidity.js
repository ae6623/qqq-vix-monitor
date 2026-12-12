'use strict';

const $ = (id) => document.getElementById(id);

const fmtDate = (d) => {
  if (!d) return '';
  const [, m, day] = d.split('-');
  return `${Number(m)}/${Number(day)}`;
};

function fmtNum(n, d = 2) {
  if (n == null || Number.isNaN(n)) return '--';
  return Number(n).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function valueStr(row, v) {
  if (v == null) return '--';
  const d = row.digits;
  if (row.unit === 'B') return `$${fmtNum(v, d ?? 1)}B`;
  if (row.unit === '%') return `${fmtNum(v, d ?? 1)}%`;
  if (row.unit === 'bp') return `${v > 0 ? '+' : ''}${fmtNum(v, d ?? 0)}bp`;
  return fmtNum(v, d ?? 2);
}

function fmtValue(row) {
  return valueStr(row, row.latest);
}

function changeText(row) {
  if (row.change == null) return '--';
  const v = row.change;
  const sign = v > 0 ? '+' : '';
  if (row.changeUnit === 'B') return `${v > 0 ? '+' : '-'}$${fmtNum(Math.abs(v), row.changeDigits ?? 1)}B`;
  if (row.changeUnit === 'bp') return `${sign}${fmtNum(v, row.changeDigits ?? 0)}bp`;
  if (row.changeUnit === 'pp') return `${sign}${fmtNum(v, row.changeDigits ?? 1)}pp`;
  if (row.changeUnit === '%') return `${sign}${fmtNum(v, 2)}%`;
  return `${sign}${fmtNum(v, 2)}`;
}

function fmtChange(row) {
  if (row.change == null) return '<span class="liq-flat">--</span>';
  const tone = row.change > 0 ? 'up' : row.change < 0 ? 'down' : '';
  const extra = row.tag ? `（${row.tag}）` : (row.changePct != null ? `（${row.changePct > 0 ? '+' : ''}${row.changePct.toFixed(2)}%）` : '');
  return `<span class="liq-chg ${tone}">${changeText(row)}${extra}</span>`;
}

/* ---------------- 行点击展开：历史曲线 + 变化解读 ---------------- */

const LIQ_META = {
  walcl: {
    unit: '单位 $B',
    what: '美联储持有的证券总规模，是美元基础货币的总闸门。',
    up: '扩表意味着买入证券、向银行体系注入准备金，流动性增加。',
    down: '缩表意味着到期不续作、回笼准备金，流动性收紧。',
    impact: '持续扩表利多风险资产估值与美债；缩表则抬高实际利率，对高估值成长股和信用债最不友好。',
  },
  tga: {
    unit: '单位 $B',
    what: '美国财政部在美联储的现金账户，相当于财政部的“钱包”。',
    up: 'TGA 上升＝财政部发债把现金从银行体系抽走（抽水）。',
    down: 'TGA 下降＝财政部把钱花出去，现金回流银行体系（释放）。',
    impact: 'TGA 抽水会直接抵消扩表效果、收紧银行准备金；TGA 释放则是隐性宽松，常与风险资产反弹同步。',
  },
  net: {
    unit: '单位 $B',
    what: 'WALCL − TGA − RRP，衡量真正留在银行体系里的“净”流动性。',
    up: '净流动性回升＝银行体系可用资金变多。',
    down: '净流动性下降＝资金被财政或逆回购抽走。',
    impact: '历史上净流动性与标普 500 同向：回升期风险资产顺风、信用利差收窄；持续下降则估值承压，波动率易放大。',
  },
  sofr: {
    unit: '单位 %',
    what: '以国债为抵押的隔夜融资利率，是货币市场资金的“批发价”。',
    up: 'SOFR 上升＝融资成本抬高，回购市场趋紧。',
    down: 'SOFR 下降＝资金面转松，融资更容易。',
    impact: 'SOFR 快速上行往往先于股市波动放大；若持续高于准备金利率，说明银行间资金开始紧张。',
  },
  sofr_effr: {
    unit: '单位 bp',
    what: 'SOFR 相对联邦基金有效利率（EFFR）的溢价。',
    up: '溢价扩大＝非银机构融资更贵、抵押品相对稀缺。',
    down: '溢价收窄回 0 附近＝回购市场恢复正常。',
    impact: '溢价持续走阔是货币市场摩擦的早期信号，极端时会迫使美联储增加流动性工具。',
  },
  sofr_iorb: {
    unit: '单位 bp',
    what: 'SOFR 相对准备金余额利率（IORB）的利差，是准备金是否充足的温度计。',
    up: '利差转正并扩大＝银行间资金紧、准备金接近稀缺。',
    down: '利差在 0 附近或为负＝准备金充裕，资金面平稳。',
    impact: '这是判断“准备金稀缺”最灵敏的指标；持续为正往往预示回购利率跳升，需要关注美联储是否放缓缩表或重启购债。',
  },
  dxy: {
    unit: '指数点',
    what: '美元对一篮子主要货币的汇率指数。',
    up: '美元走强＝全球美元条件收紧。',
    down: '美元走弱＝金融条件放松。',
    impact: '美元走强会压制新兴市场货币、大宗商品与跨国企业盈利；走弱则相反，通常利多非美资产与黄金。',
  },
  wresbal: {
    unit: '单位 $B',
    what: '银行体系存放在美联储的准备金（周均），是回购市场的缓冲垫。',
    up: '准备金回升＝缓冲变厚，货币市场抗冲击能力增强。',
    down: '准备金下降＝缓冲变薄，接近 $2.9T 压力线时回购市场易出事故。',
    impact: '2019 年 9 月回购危机的起点就是准备金跌破当时估算的充足水平；跌破压力线后 SOFR 跳升的概率显著上升。',
  },
  tbills: {
    unit: '单位 $B',
    what: '美联储持有的短期国债（Bills）面值，是 RMP 时期的主要操作工具。',
    up: '增持 Bills＝向市场投放准备金，效果接近准 QE。',
    down: '持有量下降＝到期回笼，准备金减少。',
    impact: 'Bills 增持是“隐性宽松”的直接证据，通常伴随准备金回升；停止增持则意味着流动性投放告一段落。',
  },
  ratio: {
    unit: '单位 %',
    what: '准备金 ÷ 商业银行总资产，衡量准备金相对经济规模的厚度。',
    up: '比率回升＝准备金缓冲相对变厚。',
    down: '比率下降＝缓冲变薄，对流动性冲击更敏感。',
    impact: '市场普遍把约 11% 视为“充足”与“稀缺”的分界；长期低于该位意味着同样的资金波动会引发更大的利率波动。',
  },
};

/* 按本次变化方向给出对 QQQ 的影响判断 */
const QQQ_IMPACT = {
  walcl: {
    up: '扩表通过压低实际利率与抬升风险偏好利多 QQQ，回撤通常更浅。',
    down: '缩表抬高实际利率，QQQ 这类高久期成长资产估值端承压，回撤易被放大。',
  },
  tga: {
    up: 'TGA 抽水收紧银行准备金，QQQ 短线承压，反弹持续性偏弱。',
    down: 'TGA 释放相当于隐性宽松，QQQ 往往获得估值支撑。',
  },
  net: {
    up: '净流动性回升期，QQQ 历史上多为顺风，反弹弹性更大。',
    down: '净流动性下降时 QQQ 波动放大，追高胜率偏低。',
  },
  sofr: {
    up: '融资成本抬升先打击高估值成长，QQQ 的波动率容易被放大。',
    down: '资金面转松，QQQ 的估值压力随之缓解。',
  },
  sofr_effr: {
    up: '回购摩擦升温、风险偏好受压，QQQ 短线偏弱。',
    down: '回购利差回归常态，对 QQQ 偏中性略多。',
  },
  sofr_iorb: {
    up: '准备金趋紧信号出现，QQQ 对流动性冲击更敏感。',
    down: '准备金充裕，QQQ 面临的流动性尾部风险较低。',
  },
  dxy: {
    up: '美元走强收紧全球金融条件，QQQ 的海外收入与估值同时承压。',
    down: '美元走弱放松金融条件，QQQ 通常受益。',
  },
  wresbal: {
    up: '准备金缓冲变厚，QQQ 面临的流动性冲击风险下降。',
    down: '缓冲变薄，一旦回购异动，QQQ 的回撤会被放大。',
  },
  tbills: {
    up: '增持 Bills 近似隐性宽松，对 QQQ 估值偏多。',
    down: '流动性投放停摆，QQQ 少了一层支撑。',
  },
  ratio: {
    up: '准备金厚度回升，QQQ 的系统性流动性风险偏低。',
    down: '准备金相对变薄，QQQ 对资金面波动更脆弱。',
  },
};

let snapshot = null;
let selectedKey = null;
let rangeMonths = 12;

function rowHtml(row) {
  const sub = row.formula ? `<div class="liq-sub">${row.formula}</div>` : '';
  return `<tr class="liq-row${row.key === selectedKey ? ' selected' : ''}" data-key="${row.key}">
    <td class="liq-name"><span class="liq-caret">▸</span>${row.name}${sub}<div class="liq-code">${row.code}</div></td>
    <td><span class="liq-val">${fmtValue(row)}</span> <span class="liq-date">(${fmtDate(row.latestDate)})</span></td>
    <td><span class="liq-val prev">${row.prev == null ? '--' : fmtValue({ ...row, latest: row.prev })}</span> <span class="liq-date">(${fmtDate(row.prevDate)})</span></td>
    <td>${fmtChange(row)}</td>
  </tr>`;
}

/* 顶部两个块：无展开、无图，文本行用 latestText/prevText */
function valueCell(row, field) {
  if (row.text) {
    const t = field === 'latest' ? row.latestText : row.prevText;
    return `<span class="liq-text">${t || '--'}</span>`;
  }
  const v = field === 'latest' ? row.latest : row.prev;
  if (v == null) return '<span class="liq-flat">--</span>';
  const str = valueStr(row, v);
  if (field === 'latest') {
    const tone = row.unit === 'bp' && v !== 0 ? (v > 0 ? 'up' : 'down') : '';
    return `<span class="liq-val${tone ? ' ' + tone : ''}">${str}</span> <span class="liq-date">(${fmtDate(row.latestDate)})</span>`;
  }
  return `<span class="liq-val prev">${str}</span> <span class="liq-date">(${fmtDate(row.prevDate)})</span>`;
}

function simpleRow(row) {
  const sub = row.formula ? `<div class="liq-sub">${row.formula}</div>` : '';
  const last = row.note ? `<span class="liq-note">${row.note}</span>` : fmtChange(row);
  return `<tr>
    <td class="liq-name">${row.name}${sub}<div class="liq-code">${row.code}</div></td>
    <td>${valueCell(row, 'latest')}</td>
    <td>${valueCell(row, 'prev')}</td>
    <td>${last}</td>
  </tr>`;
}

function renderCross(rows) {
  const el = $('crossTable');
  if (!el) return;
  el.innerHTML = rows.length ? rows.map(simpleRow).join('') : '<tr><td colspan="4" class="liq-loading">暂无数据</td></tr>';
}

function renderFiscal(rows) {
  const el = $('fiscalTable');
  if (!el) return;
  el.innerHTML = rows.length ? rows.map(simpleRow).join('') : '<tr><td colspan="4" class="liq-loading">暂无数据</td></tr>';
}

function renderTicker(s) {
  const el = $('liqTicker');
  if (!el) return;
  const item = (label, row, digits, unit) => {
    if (!row || row.latest == null) return '';
    const chg = row.change;
    const tone = chg == null ? '' : (chg > 0 ? 'tkr-up' : chg < 0 ? 'tkr-down' : '');
    const v = row.unit === 'B' ? `$${fmtNum(row.latest, 1)}B` : row.unit === '%' ? `${fmtNum(row.latest, digits)}%` : fmtNum(row.latest, digits);
    return `<span class="tkr-item">${label} <b>${v}</b> <span class="tkr-chg ${tone}">${chg == null ? '--' : (chg > 0 ? '+' : '') + fmtNum(chg, unit === 'bp' ? 0 : 2) + (row.changeUnit || '')}</span></span>`;
  };
  const find = (k) => s.rows.find((r) => r.key === k);
  const parts = [
    item('净流动性', find('net'), 1, 'B'),
    item('DXY', find('dxy'), 2, ''),
    item('准备金', find('wresbal'), 1, 'B'),
    item('SOFR', find('sofr'), 2, '%'),
  ].filter(Boolean);
  el.innerHTML = parts.join('');
}

function renderRating(r) {
  const el = $('liqRating');
  if (!el) return;
  const stars = r?.stars || 0;
  const gold = '★'.repeat(stars);
  const gray = '☆'.repeat(5 - stars);
  el.innerHTML = `<span class="stars"><b>${gold}</b>${gray}</span><span class="liq-rating-cn">${r?.cn || '--'}</span>`;
}

/* -------- 图表 -------- */

function axisNum(v) {
  const a = Math.abs(v);
  if (a >= 1000) return Math.round(v).toLocaleString('zh-CN');
  if (a >= 100) return Number(v).toFixed(1);
  return Number(v).toFixed(2);
}

function chartGeom(row) {
  const hist = (row.hist || []).filter((p) => p && p.d != null && Number.isFinite(p.v));
  if (hist.length < 2) return null;
  const last = Date.parse(hist[hist.length - 1].d + 'T00:00:00Z');
  const from = rangeMonths ? last - rangeMonths * 30.44 * 86400000 : -Infinity;
  let pts = hist.filter((p) => Date.parse(p.d + 'T00:00:00Z') >= from);
  if (pts.length < 2) pts = hist.slice(-2);

  const W = 640, H = 220, L = 64, R = 18, T = 14, B = 28;
  const t0 = Date.parse(pts[0].d + 'T00:00:00Z');
  const t1 = Date.parse(pts[pts.length - 1].d + 'T00:00:00Z');
  let min = Math.min(...pts.map((p) => p.v));
  let max = Math.max(...pts.map((p) => p.v));
  if (max === min) { max += 1; min -= 1; }
  const pad = (max - min) * 0.08;
  min -= pad; max += pad;

  const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  return { pts, W, H, L, R, T, B, t0, t1, min, max, X, Y };
}

function chartSvg(row) {
  const g = chartGeom(row);
  if (!g) return '<div class="liq-chart-empty">暂无足够历史数据</div>';
  const { pts, W, H, L, R, T, B, t0, t1, min, max, X, Y } = g;

  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const area = `${line} L${X(t1).toFixed(1)},${H - B} L${X(t0).toFixed(1)},${H - B} Z`;
  const grids = [max, (max + min) / 2, min].map((v) => {
    const y = Y(v).toFixed(1);
    return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
      <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${axisNum(v)}</text>`;
  }).join('');
  const xl = pts[0].d.slice(0, 7), xr = pts[pts.length - 1].d.slice(0, 7);
  const lp = pts[pts.length - 1];
  const tone = row.change == null ? '#38bdf8' : (row.change > 0 ? '#f87171' : '#34d399');
  return `<div class="liq-chart-box">
  <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${row.name} 历史曲线">
    <defs><linearGradient id="lg-${row.key}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity=".22"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
    </linearGradient></defs>
    ${grids}
    <path d="${area}" fill="url(#lg-${row.key})"/>
    <path d="${line}" class="liq-chart-line"/>
    <circle cx="${X(t1).toFixed(1)}" cy="${Y(lp.v).toFixed(1)}" r="3.5" fill="${tone}"/>
    <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${xl}</text>
    <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${xr}</text>
    <text x="${W - R}" y="${Math.max(14, Y(lp.v) - 9).toFixed(1)}" text-anchor="end" class="liq-chart-last">${axisNum(lp.v)}</text>
    <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
    <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
  </svg>
  <div class="chart-tip"></div>
</div>`;
}

/* 悬浮/拖动读数：与其他页图表同一套十字线 + 浮层 */
function attachChartHover(box, row) {
  const svg = box.querySelector('svg');
  const hit = box.querySelector('.liq-hit');
  const guide = box.querySelector('.liq-chart-guide');
  const tip = box.querySelector('.chart-tip');
  const g = chartGeom(row);
  if (!svg || !hit || !guide || !tip || !g) return;

  let rect = null;
  const refreshRect = () => { rect = svg.getBoundingClientRect(); };
  refreshRect();
  window.addEventListener('scroll', refreshRect, { passive: true });
  window.addEventListener('resize', refreshRect);
  svg.addEventListener('mouseenter', refreshRect);

  const xs = g.pts.map((p) => g.X(Date.parse(p.d + 'T00:00:00Z')));
  let tipW = 150;
  let lastKey = '';
  let rafId = 0;
  let pendingX = 0;
  let pendingY = 0;

  const render = () => {
    rafId = 0;
    if (!rect || !rect.width) return;
    const mx = (pendingX - rect.left) * (g.W / rect.width);
    let lo = 0, hi = xs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] < mx) lo = mid + 1;
      else hi = mid;
    }
    let i = lo;
    if (i > 0 && Math.abs(xs[i - 1] - mx) < Math.abs(xs[i] - mx)) i--;

    const p = g.pts[i];
    const sx = xs[i];
    guide.setAttribute('x1', sx.toFixed(1));
    guide.setAttribute('x2', sx.toFixed(1));
    guide.setAttribute('opacity', '0.5');

    const key = p.d + '|' + p.v;
    if (key !== lastKey) {
      lastKey = key;
      const prev = i > 0 ? g.pts[i - 1] : null;
      let extra = '';
      if (prev && Number.isFinite(prev.v)) {
        const diff = p.v - prev.v;
        const col = diff >= 0 ? '#f87171' : '#34d399';
        const unit = row.unit === '%' ? 'pp' : row.unit;
        extra = `<span style="color:${col};margin-left:6px">${diff >= 0 ? '+' : '−'}${fmtNum(Math.abs(diff), 2)}${unit}</span>`;
      }
      tip.innerHTML = `<div class="tt-date">${p.d}</div>
        <div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>${row.name}：${valueStr(row, p.v)}${extra}</div>`;
      tipW = tip.offsetWidth || 150;
    }
    tip.classList.add('show');

    const leftPx = (sx / g.W) * rect.width;
    tip.style.left = Math.max(tipW / 2 + 2, Math.min(rect.width - tipW / 2 - 2, leftPx)) + 'px';
    tip.style.top = Math.max(34, Math.min(rect.height - 8, pendingY - rect.top - 8)) + 'px';
  };

  const schedule = (clientX, clientY) => {
    pendingX = clientX;
    pendingY = clientY;
    if (rafId) return;
    rafId = requestAnimationFrame(render);
  };

  const hide = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    guide.setAttribute('opacity', '0');
    tip.classList.remove('show');
  };

  hit.addEventListener('mousemove', (ev) => schedule(ev.clientX, ev.clientY), { passive: true });
  hit.addEventListener('mouseleave', hide);

  let touchStart = null;
  hit.addEventListener('touchstart', (ev) => {
    const t = ev.touches[0];
    if (!t) return;
    touchStart = { x: t.clientX, y: t.clientY };
    refreshRect();
    schedule(t.clientX, t.clientY);
  }, { passive: true });
  hit.addEventListener('touchmove', (ev) => {
    const t = ev.touches[0];
    if (!t || !touchStart) return;
    const dx = Math.abs(t.clientX - touchStart.x);
    const dy = Math.abs(t.clientY - touchStart.y);
    if (dx > dy && dx > 6) ev.preventDefault();
    schedule(t.clientX, t.clientY);
  }, { passive: false });
  hit.addEventListener('touchend', () => { touchStart = null; hide(); }, { passive: true });
  hit.addEventListener('touchcancel', () => { touchStart = null; hide(); }, { passive: true });
}

function qqqImpact(row) {
  const q = QQQ_IMPACT[row.key];
  if (!q) return '--';
  if (row.change == null) return '变化数据缺失，暂不下方向判断。';
  if (row.change > 0) return q.up;
  if (row.change < 0) return q.down;
  return '与上周持平，对 QQQ 的方向性影响有限。';
}

function detailHtml(row) {
  const meta = LIQ_META[row.key] || {};
  const dir = row.change == null ? '本次变化数据缺失。'
    : row.change > 0 ? meta.up
    : row.change < 0 ? meta.down
    : '与上周基本持平。';
  const tone = row.change == null ? '' : (row.change > 0 ? 'up' : row.change < 0 ? 'down' : '');
  const ranges = [[3, '3M'], [6, '6M'], [12, '1Y'], [0, '全部']]
    .map(([r, label]) => `<button type="button" data-r="${r}" class="${rangeMonths === r ? 'on' : ''}">${label}</button>`).join('');
  return `<tr class="liq-detail-row"><td colspan="4">
    <div class="liq-detail">
      <div class="liq-detail-head">
        <div>
          <div class="liq-detail-title">${row.name} · 历史曲线</div>
          <div class="liq-detail-sub">${meta.unit || ''} · 数据源 ${row.code}</div>
        </div>
        <div class="liq-range">${ranges}</div>
      </div>
      ${chartSvg(row)}
      <div class="liq-insight">
        <div class="liq-insight-now">本次变化：最新 <b>${fmtValue(row)}</b>（${fmtDate(row.latestDate)}），较上周 <span class="liq-chg ${tone}">${changeText(row)}</span>。${dir || ''}</div>
        <p><b>指标含义</b>${meta.what || '--'}</p>
        <p><b>会导致什么</b>${meta.impact || '--'}</p>
        <p><b>对 QQQ 的影响</b>${qqqImpact(row)}</p>
      </div>
    </div>
  </td></tr>`;
}

function insertDetail() {
  document.querySelectorAll('.liq-detail-row').forEach((el) => el.remove());
  if (!selectedKey || !snapshot) return;
  const row = snapshot.rows.find((r) => r.key === selectedKey);
  if (!row) return;
  const tr = document.querySelector(`tr.liq-row[data-key="${selectedKey}"]`);
  if (!tr) return;
  tr.insertAdjacentHTML('afterend', detailHtml(row));
  const box = tr.nextElementSibling?.querySelector('.liq-chart-box');
  if (box) attachChartHover(box, row);
}

function selectRow(key) {
  selectedKey = selectedKey === key ? null : key;
  document.querySelectorAll('tr.liq-row').forEach((tr) => {
    tr.classList.toggle('selected', tr.dataset.key === selectedKey);
  });
  insertDetail();
}

function render(s) {
  snapshot = s;
  if (s.rows) {
    renderCross(s.cross || []);
    renderFiscal(s.fiscal || []);
    $('coreTable').innerHTML = s.core.map(rowHtml).join('');
    $('reserveTable').innerHTML = s.reserve.map(rowHtml).join('');
    renderTicker(s);
    renderRating(s.rating);
    if (selectedKey && !s.rows.some((r) => r.key === selectedKey)) selectedKey = null;
    insertDetail();
  }
  const stale = s.stale;
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = stale ? '缓存 · ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false }) : 'FRED 快照 · 数据截至 ' + (s.asOf || '--');
  $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });
}

async function load(force) {
  try {
    const r = await fetch('/api/liquidity' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    const s = await r.json();
    if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
    render(s);
  } catch (e) {
    $('livePill').classList.add('stale');
    $('liveText').textContent = '连接失败';
    $('asof').textContent = String(e.message || e);
  }
}

document.addEventListener('click', (e) => {
  const rb = e.target.closest('.liq-range button');
  if (rb) {
    rangeMonths = Number(rb.dataset.r);
    insertDetail();
    return;
  }
  const tr = e.target.closest('tr.liq-row');
  if (tr) selectRow(tr.dataset.key);
});

$('refreshBtn').addEventListener('click', () => {
  $('refreshBtn').classList.add('spin');
  load(true).finally(() => $('refreshBtn').classList.remove('spin'));
});

load(false);
setInterval(() => load(false), 10 * 60 * 1000);
