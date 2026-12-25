'use strict';

/**
 * 策略与风控 · 上涨驱动力拆解（新增买盘 vs 空头回补）。
 *
 * 数据源：SPY（含 volume）/RSP/HYG/ARKK/XLP 近 60 自然日美股日线，
 * Yahoo Chart API → 东财 push2his（串行）→ 新浪美股日 K → SQLite 旧快照；
 * ^VIX 直接复用波动率模块已落库日线，TTL 过期或缺失时走 vol-core.loadDaily 刷新。
 * 6 条序列按交易日严格取交集，5/10/20 三窗口由纯函数一次算出。
 */

const db = require('./db');
const { MemCache } = require('./mem-cache');
const { curlGet } = require('./http-client');
const { loadDaily: volLoadDaily } = require('./vol-core');

const KV_KEY = 'rally-driver-v1';
const TTL_MS = 30 * 60 * 1000;
const WINDOWS = [5, 10, 20];
const MIN_ROWS = 25;
const YAHOO_RANGE = '3mo';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const SYMBOLS = [
  { key: 'spy', symbol: 'SPY', em: '107.SPY', needVol: true },
  { key: 'rsp', symbol: 'RSP', em: '107.RSP', needVol: false },
  { key: 'hyg', symbol: 'HYG', em: '107.HYG', needVol: false },
  { key: 'arkk', symbol: 'ARKK', em: '107.ARKK', needVol: false },
  { key: 'xlp', symbol: 'XLP', em: '107.XLP', needVol: false },
];
const SERIES_KEYS = ['spy', 'rsp', 'hyg', 'arkk', 'xlp', 'vix'];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
const r2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);

function shortErr(e) {
  const msg = String((e && e.message) || e || '未知错误').replace(/\s+/g, ' ').trim();
  return msg.length > 140 ? `${msg.slice(0, 137)}...` : msg;
}

function etDate(sec) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(sec * 1000));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function normalizeRows(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const date = String(row && row.date || '').slice(0, 10);
    const close = Number(row && row.close);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!Number.isFinite(close) || close <= 0) continue;
    const vol = Number(row.volume);
    map.set(date, {
      date,
      close,
      volume: Number.isFinite(vol) && vol > 0 ? vol : null,
    });
  }
  return Array.from(map.values()).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/* ---------------- 上游日线采集 ---------------- */

async function fetchYahooDaily(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${YAHOO_RANGE}&interval=1d`;
  const headers = { Accept: 'application/json,text/plain,*/*', Referer: 'https://finance.yahoo.com/' };
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let text;
    try {
      text = await curlGet(url, { timeout: 20, headers });
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      lastErr = new Error(/^\s*</.test(text)
        ? `Yahoo ${symbol} 返回 HTML（疑似被网络拦截）`
        : `Yahoo ${symbol} 返回非 JSON`);
      if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    const r = json && json.chart && json.chart.result && json.chart.result[0];
    if (!r) throw new Error(`Yahoo ${symbol} 无数据`);
    const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
    const rows = [];
    (r.timestamp || []).forEach((t, i) => {
      const close = q.close?.[i];
      const volume = q.volume?.[i];
      if (close == null || !Number.isFinite(Number(close)) || Number(close) <= 0) return;
      rows.push({ date: etDate(t), close: Number(close), volume: volume == null ? null : Number(volume) });
    });
    const normalized = normalizeRows(rows);
    if (!normalized.length) throw new Error(`Yahoo ${symbol} 无有效日线`);
    return normalized;
  }
  throw lastErr || new Error(`Yahoo ${symbol} 请求失败`);
}

let emChain = Promise.resolve();
function push2hisSerial(fn) {
  const run = emChain.then(fn, fn);
  emChain = run.catch(() => {});
  return run;
}

async function fetchEastmoneyDaily(secid, symbol) {
  const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}`
    + '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56&klt=101&fqt=1&end=20500101&lmt=60';
  const text = await curlGet(url, {
    timeout: 20,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://quote.eastmoney.com/' },
  });
  let json;
  try { json = JSON.parse(text); } catch {
    throw new Error(/^\s*</.test(text) ? `东财 ${symbol} 返回 HTML` : `东财 ${symbol} 返回非 JSON`);
  }
  const lines = json && json.data && json.data.klines;
  if (!Array.isArray(lines) || !lines.length) throw new Error(`东财 ${symbol} 无数据`);
  const rows = lines.map((line) => {
    const parts = String(line).split(',');
    return { date: parts[0], close: Number(parts[2]), volume: Number(parts[5]) };
  });
  const normalized = normalizeRows(rows);
  if (!normalized.length) throw new Error(`东财 ${symbol} 无有效日线`);
  return normalized;
}

async function fetchSinaDaily(symbol) {
  const url = `https://stock.finance.sina.com.cn/usstock/api/jsonp.php/var%20_x=/US_MinKService.getDailyK?symbol=${encodeURIComponent(symbol)}&___qn=3`;
  const text = await curlGet(url, {
    timeout: 20,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://finance.sina.com.cn' },
  });
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error(`新浪 ${symbol} 日线非 JSON`);
  let arr;
  try { arr = JSON.parse(text.slice(start, end + 1)); } catch {
    throw new Error(`新浪 ${symbol} 日线非 JSON`);
  }
  if (!Array.isArray(arr) || !arr.length) throw new Error(`新浪 ${symbol} 无数据`);
  const rows = arr.map((x) => ({ date: x.d, close: Number(x.c), volume: Number(x.v) }));
  const normalized = normalizeRows(rows);
  if (!normalized.length) throw new Error(`新浪 ${symbol} 无有效日线`);
  return normalized.slice(-90);
}

function validRows(rows, needVol) {
  if (!Array.isArray(rows) || rows.length < MIN_ROWS) return false;
  if (needVol && !rows.some((r) => Number.isFinite(r.volume) && r.volume > 0)) return false;
  return true;
}

async function fetchAllSeries(prevSeries) {
  const prev = prevSeries && typeof prevSeries === 'object' ? prevSeries : {};
  const errors = [];
  let stale = false;
  const series = {};

  // 主源 Yahoo 并发拉取（每标的内部 3 次退避），主源失败再串行走东财/新浪
  const yahoo = await Promise.all(SYMBOLS.map(async (meta) => {
    try {
      const rows = await fetchYahooDaily(meta.symbol);
      if (!validRows(rows, meta.needVol)) {
        throw new Error(meta.needVol ? '日线不足或缺成交量' : '日线不足');
      }
      return { rows };
    } catch (e) {
      return { error: e };
    }
  }));

  for (let i = 0; i < SYMBOLS.length; i++) {
    const meta = SYMBOLS[i];
    if (yahoo[i].rows) {
      series[meta.key] = yahoo[i].rows;
      continue;
    }
    let sourceErr = [];
    let rows = null;

    try {
      rows = await push2hisSerial(() => fetchEastmoneyDaily(meta.em, meta.symbol));
      if (!validRows(rows, meta.needVol)) throw new Error(meta.needVol ? '日线不足或缺成交量' : '日线不足');
    } catch (e) {
      sourceErr.push(`东财: ${shortErr(e)}`);
      rows = null;
    }
    if (!rows) {
      try {
        rows = await fetchSinaDaily(meta.symbol);
        if (!validRows(rows, meta.needVol)) throw new Error(meta.needVol ? '日线不足或缺成交量' : '日线不足');
      } catch (e) {
        sourceErr.push(`新浪: ${shortErr(e)}`);
        rows = null;
      }
    }

    if (rows) {
      series[meta.key] = rows;
      continue;
    }

    // 最后兜底：同标的旧快照日线
    const oldRows = Array.isArray(prev[meta.key]) ? normalizeRows(prev[meta.key]) : [];
    if (validRows(oldRows, meta.needVol)) {
      series[meta.key] = oldRows;
      stale = true;
      errors.push(`${meta.symbol}: 上游不可用，沿用上次缓存（Yahoo: ${shortErr(yahoo[i].error)}；${sourceErr.join('；')}）`);
    } else {
      throw new Error(`${meta.symbol} 日线不可用（Yahoo: ${shortErr(yahoo[i].error)}；${sourceErr.join('；')}）`);
    }
  }

  return { series, stale, errors };
}

async function fetchVixSeries(prevRows) {
  // 1) 优先复用波动率模块已落库的 ^VIX 日线；库内数据未过 12h TTL 时直接返回
  try {
    const cached = db.dailyGet('^VIX');
    const rows = normalizeRows(Object.entries((cached && cached.closes) || {}).map(([date, close]) => ({ date, close })));
    const fresh = cached && cached.fetchedAt && (Date.now() - cached.fetchedAt < 12 * 60 * 60 * 1000);
    if (rows.length >= MIN_ROWS && fresh) return { rows, stale: false };
  } catch { /* fall through */ }

  // 2) 本地过期或没有时复用波动率模块的加载入口（按自身 TTL 回源，失败返回旧库数据）
  let loadErr = null;
  try {
    const daily = await volLoadDaily('^VIX', { force: false });
    const rows = normalizeRows((daily.closes || []).map((x) => ({
      date: new Date(x.t * 1000).toISOString().slice(0, 10),
      close: x.v,
    })));
    if (rows.length >= MIN_ROWS) return { rows, stale: !!daily.stale };
    loadErr = new Error(`VIX 日线不足（${rows.length} 点）`);
  } catch (e) {
    loadErr = e;
  }

  // 3) 最后兜底：旧快照内 VIX 序列
  const oldRows = Array.isArray(prevRows) ? normalizeRows(prevRows) : [];
  if (oldRows.length >= MIN_ROWS) {
    return { rows: oldRows, stale: true, error: `VIX: ${shortErr(loadErr)}（沿用上次缓存）` };
  }
  throw new Error(`VIX 日线不可用（${shortErr(loadErr)}）`);
}

function alignSeries(series) {
  const maps = {};
  for (const key of SERIES_KEYS) {
    const rows = Array.isArray(series[key]) ? series[key] : [];
    maps[key] = new Map(rows.map((r) => [r.date, r]));
  }
  const dates = (series.spy || []).map((r) => r.date)
    .filter((d) => SERIES_KEYS.every((k) => maps[k].has(d)))
    .sort();
  const out = [];
  for (const d of dates) {
    const spy = maps.spy.get(d);
    const rsp = maps.rsp.get(d);
    const hyg = maps.hyg.get(d);
    const arkk = maps.arkk.get(d);
    const xlp = maps.xlp.get(d);
    const vix = maps.vix.get(d);
    if (![spy, rsp, hyg, arkk, xlp, vix].every((r) => r && Number.isFinite(r.close) && r.close > 0)) continue;
    out.push({
      date: d,
      spy: spy.close,
      spyVol: Number.isFinite(spy.volume) && spy.volume > 0 ? spy.volume : null,
      rsp: rsp.close,
      hyg: hyg.close,
      arkk: arkk.close,
      xlp: xlp.close,
      vix: vix.close,
    });
  }
  return out;
}

/* ---------------- 纯函数：5 维诊断 ---------------- */

/**
 * 根据对齐后的 6 条日线序列计算单个窗口 W (5/10/20) 的 5 维诊断与占比。
 * @param {Array<{date,spy,spyVol,rsp,hyg,arkk,xlp,vix}>} aligned
 * @param {number} win
 */
function computeWindowDiagnosis(aligned, win) {
  if (!Array.isArray(aligned) || aligned.length <= win) return null;
  const end = aligned[aligned.length - 1];
  const base = aligned[aligned.length - 1 - win];
  const slice = aligned.slice(aligned.length - win);

  const pct = (a, b) => (a > 0 && b > 0 ? r2(((a / b) - 1) * 100) : null);
  const spyPct = pct(end.spy, base.spy);
  const rspPct = pct(end.rsp, base.rsp);
  const hygPct = pct(end.hyg, base.hyg);
  const arkkPct = pct(end.arkk, base.arkk);
  const xlpPct = pct(end.xlp, base.xlp);
  const vixDelta = (Number.isFinite(end.vix) && Number.isFinite(base.vix))
    ? r2(end.vix - base.vix) : null;
  const vixPct = (Number.isFinite(end.vix) && Number.isFinite(base.vix) && base.vix > 0)
    ? r2(((end.vix / base.vix) - 1) * 100) : null;

  // 多窗口尺度校准：以 5 日窗口为基准按 sqrt(win / 5) 缩放广度/逼空/波动率阈值
  const wScale = Math.sqrt(Math.max(1, win) / 5);

  const breadthDiff = (rspPct != null && spyPct != null) ? r2(rspPct - spyPct) : null;
  const squeezeSpread = (arkkPct != null && rspPct != null) ? r2(arkkPct - rspPct) : null;
  const defDrain = xlpPct != null ? Math.max(0, -xlpPct) : 0;

  const vols = slice.map((x) => x.spyVol).filter((v) => Number.isFinite(v) && v > 0);
  const avgVol = vols.length ? vols.reduce((s, v) => s + v, 0) / vols.length : null;
  // 长窗口（10/20日）采用近 2~3 日均量平滑单日噪音；5日窗口保持末日留存
  const smoothDays = Math.min(3, Math.max(1, Math.floor(win / 5)));
  const recentVols = slice.slice(-smoothDays).map((x) => x.spyVol).filter((v) => Number.isFinite(v) && v > 0);
  const recentAvgVol = recentVols.length ? recentVols.reduce((s, v) => s + v, 0) / recentVols.length : null;
  const volRetention = (avgVol && recentAvgVol != null && recentAvgVol > 0)
    ? r2(recentAvgVol / avgVol) : null;

  const dims = [
    {
      id: 'breadth',
      name: '广度扩散 (RSP vs SPY)',
      weight: 0.26,
      rawValue: breadthDiff,
      rawText: breadthDiff != null ? `${breadthDiff >= 0 ? '+' : ''}${breadthDiff.toFixed(2)}%` : '—',
      sNew: breadthDiff != null ? clamp((breadthDiff + 2.8 * wScale) / (3.8 * wScale), 0, 1) : null,
      note: breadthDiff != null
        ? (breadthDiff < -1.0 * wScale ? `等权标普落后权重 ${breadthDiff.toFixed(2)}%，上涨集中在权重股` : '等权与权重同步扩散，广度健康')
        : '数据暂缺',
    },
    {
      id: 'credit',
      name: '信用债共振 (HYG)',
      weight: 0.24,
      rawValue: hygPct,
      rawText: hygPct != null ? `${hygPct >= 0 ? '+' : ''}${hygPct.toFixed(2)}%` : '—',
      sNew: (hygPct != null && spyPct != null)
        ? clamp(hygPct / Math.max(0.6 * wScale, 0.28 * Math.max(spyPct, 0.5)), 0, 1) : null,
      note: hygPct != null
        ? (hygPct < 0.3 * wScale
          ? (hygPct < 0
            ? `HYG ${hygPct >= 0 ? '+' : ''}${hygPct.toFixed(2)}%，信用市场走弱，风险偏好未扩张`
            : (spyPct > 1.0
              ? `HYG 仅 ${hygPct >= 0 ? '+' : ''}${hygPct.toFixed(2)}%，信用市场尚未确认风险扩张`
              : `HYG 仅 ${hygPct >= 0 ? '+' : ''}${hygPct.toFixed(2)}%，信用债弹性偏弱`))
          : '高收益债同步走强，风险偏好获验证')
        : '数据暂缺',
    },
    {
      id: 'squeeze',
      name: '逼空拥挤度 (ARKK / XLP)',
      weight: 0.20,
      rawValue: squeezeSpread,
      rawText: squeezeSpread != null ? `ARKK-RSP ${squeezeSpread >= 0 ? '+' : ''}${squeezeSpread.toFixed(2)}%` : '—',
      sNew: squeezeSpread != null
        ? 1 - clamp((Math.max(0, squeezeSpread - 0.8 * wScale) + 0.5 * defDrain) / (6.2 * wScale), 0, 1) : null,
      note: squeezeSpread != null
        ? (squeezeSpread >= 3.0 * wScale ? `高 Beta/高空仓代理超额 +${squeezeSpread.toFixed(2)}%，逼空与存量切仓特征明显` : '高弹性与防御板块轮动温和')
        : '数据暂缺',
    },
    {
      id: 'volume',
      name: '量价持续性 (SPY 成交量)',
      weight: 0.15,
      rawValue: volRetention,
      rawText: volRetention != null ? `留存 ${Math.round(volRetention * 100)}%` : '—',
      sNew: volRetention != null ? clamp((volRetention - 0.48) / 0.57, 0, 1) : null,
      note: volRetention != null
        ? (volRetention < 0.75 ? `${smoothDays > 1 ? `近 ${smoothDays} 日均量` : '最新日量能'}仅区间均量的 ${Math.round(volRetention * 100)}%，买盘衰减明显` : `${smoothDays > 1 ? `近 ${smoothDays} 日均量` : '最新日量能'}留存 ${Math.round(volRetention * 100)}%，承接稳定`)
        : '数据暂缺',
    },
    {
      id: 'vix_collapse',
      name: '波动率坍塌 (VIX)',
      weight: 0.15,
      rawValue: vixDelta,
      rawText: vixDelta != null ? `${vixDelta >= 0 ? '+' : ''}${vixDelta.toFixed(2)} 点${vixPct != null ? ` (${vixPct >= 0 ? '+' : ''}${vixPct.toFixed(1)}%)` : ''}` : '—',
      sNew: vixPct != null ? 1 - clamp((-vixPct - 3.2 * wScale) / (27.2 * wScale), 0, 1) : null,
      note: vixDelta != null
        ? ((vixPct != null && vixPct <= -12 * wScale) || vixDelta <= -3.0 * wScale ? `VIX 剧烈回落 ${vixDelta.toFixed(2)} 点（${vixPct != null ? vixPct.toFixed(1) + '%' : ''}），触发做市商与降波基金被动买盘` : '波动率变动温和，被动回补干扰低')
        : '数据暂缺',
    },
  ];

  const validDims = dims.filter((d) => d.sNew != null);
  const wSum = validDims.reduce((s, d) => s + d.weight, 0);
  const newBuyRaw = wSum > 0
    ? validDims.reduce((s, d) => s + d.weight * d.sNew, 0) / wSum
    : 0.5;
  const newBuyPct = r1(newBuyRaw * 100);
  const shortCoverPct = r1(100 - newBuyPct);

  const fmtS = (v) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
  const vixText = vixDelta != null ? `${vixDelta >= 0 ? '+' : ''}${vixDelta.toFixed(2)} 点` : '—';
  let regime = 'mixed';
  let label = '存量切仓与回补拉锯';
  let tone = 'sky';
  let summary = '';

  if (spyPct != null && spyPct <= -0.5) {
    regime = 'down_pressure';
    label = '回调抛压区间 · 观察承接';
    tone = 'down';
    summary = `近 ${win} 日 SPY 回调 ${Math.abs(spyPct).toFixed(2)}%，等权 RSP ${fmtS(rspPct)}、HYG ${fmtS(hygPct)}、VIX 变动 ${vixText}，当前处于调整消化期，待量能与信用债企稳确认。`;
  } else if (shortCoverPct >= 65) {
    regime = 'short_cover';
    label = '空头回补与机制性买盘主导';
    tone = 'warn';
    summary = `近 ${win} 日 SPY ${spyPct >= 0 ? '涨' : '跌'} ${fmtS(spyPct)}，但等权标普${breadthDiff != null && breadthDiff < 0 ? `落后 (${fmtS(breadthDiff)})` : `变动 (${fmtS(breadthDiff)})`}、HYG 信用债仅 ${fmtS(hygPct)}、VIX 变动 ${vixText}，主要由空头止损回补、降波被动买盘及存量切仓推动，真金白银广谱买盘尚未确认。`;
  } else if (shortCoverPct < 45) {
    regime = 'new_buying';
    label = '新增广谱买盘主导';
    tone = 'up';
    summary = `近 ${win} 日 SPY ${spyPct >= 0 ? '涨' : '跌'} ${fmtS(spyPct)}，等权 RSP (${fmtS(rspPct)}) 与高收益信用债 HYG (${fmtS(hygPct)}) 同步走强且量能留存 ${volRetention != null ? Math.round(volRetention * 100) + '%' : '—'}，确认由广谱新增买盘驱动。`;
  } else {
    summary = `近 ${win} 日 SPY 变动 ${fmtS(spyPct)}（RSP ${fmtS(rspPct)}、HYG ${fmtS(hygPct)}、ARKK ${fmtS(arkkPct)}），新增买盘与空头回补力量交织，建议结合后续量能留存观察。`;
  }

  return {
    windowDays: win,
    asOfDate: end.date,
    baseDate: base.date,
    regime,
    label,
    tone,
    shortCoverPct,
    newBuyPct,
    metrics: { spyPct, rspPct, hygPct, arkkPct, xlpPct, breadthDiff, squeezeSpread, volRetention, vixDelta },
    summary,
    dims: dims.map((d) => ({
      ...d,
      shortSharePct: d.sNew != null ? r1((1 - d.sNew) * 100) : null,
      newSharePct: d.sNew != null ? r1(d.sNew * 100) : null,
    })),
  };
}

/** 最近 count 个交易日 SPY 量价卡片数据 */
function buildRecentSpyCards(aligned, count = 6) {
  if (!Array.isArray(aligned) || aligned.length < 2) return [];
  const out = [];
  const start = Math.max(1, aligned.length - count);
  for (let i = start; i < aligned.length; i++) {
    const cur = aligned[i];
    const prev = aligned[i - 1];
    const chgPct = prev.spy > 0 ? r1(((cur.spy / prev.spy) - 1) * 100) : null;
    out.push({
      date: cur.date,
      md: cur.date.slice(5),
      close: r2(cur.spy),
      chgPct,
      volume: cur.spyVol,
      volText: Number.isFinite(cur.spyVol) ? `${Math.round(cur.spyVol / 1e6)}M` : '—',
    });
  }
  return out;
}

/* ---------------- 快照构建与缓存 ---------------- */

async function collect(prevSeries) {
  const now = Date.now();
  const fetched = await fetchAllSeries(prevSeries);
  let stale = fetched.stale;
  const errors = [...fetched.errors];

  const series = { ...fetched.series };
  const vixRes = await fetchVixSeries(prevSeries && prevSeries.vix);
  series.vix = vixRes.rows;
  if (vixRes.stale) stale = true;
  if (vixRes.error) errors.push(vixRes.error);

  const aligned = alignSeries(series);
  if (aligned.length < 6) {
    throw new Error(`6 条日线共同交易日不足（${aligned.length} 天）`);
  }

  const windows = {};
  for (const win of WINDOWS) {
    const diag = computeWindowDiagnosis(aligned, win);
    if (diag) windows[String(win)] = diag;
    else errors.push(`共同交易日不足 ${win + 1} 天，无法计算近 ${win} 日窗口`);
  }
  if (!Object.keys(windows).length) throw new Error('有效窗口为空');

  const defaultWindow = windows['5'] ? 5 : Number(Object.keys(windows)[0]);
  const snapshot = {
    asOf: aligned[aligned.length - 1].date,
    updatedAt: new Date(now).toISOString(),
    stale,
    defaultWindow,
    windows,
    recentSpyDays: buildRecentSpyCards(aligned, 6),
  };
  if (errors.length) snapshot.errors = errors;
  return { snapshot, series };
}

function readDisk() {
  try {
    const row = db.kvGet(KV_KEY);
    const val = row && row.value;
    if (!val || !val.snapshot || !val.snapshot.windows) return null;
    const at = Number(row.updatedAt) || Date.parse(val.snapshot.updatedAt) || 0;
    return { snapshot: val.snapshot, series: val.series || null, at: Number.isFinite(at) ? at : 0 };
  } catch {
    return null;
  }
}

function writeDisk(snapshot, series) {
  try { db.kvSet(KV_KEY, { snapshot, series }); } catch { /* ignore */ }
}

const cache = new MemCache('rally-driver', {
  ttl: TTL_MS,
  loader: async ({ force }) => {
    const disk = readDisk();
    if (!force && disk && Date.now() - disk.at < TTL_MS) {
      return disk.snapshot;
    }
    try {
      const { snapshot, series } = await collect(disk && disk.series);
      writeDisk(snapshot, series);
      return snapshot;
    } catch (e) {
      if (disk && disk.snapshot) {
        return {
          ...disk.snapshot,
          stale: true,
          errors: [...(disk.snapshot.errors || []), `上涨驱动力: ${shortErr(e)}（沿用上次缓存）`],
        };
      }
      throw e;
    }
  },
});

function warmupRallyDriver() {
  if (cache.has()) return true;
  const disk = readDisk();
  if (!disk || !disk.snapshot) return false;
  cache.value = disk.snapshot;
  cache.at = disk.at || Date.parse(disk.snapshot.updatedAt) || 0;
  return true;
}

async function getRallyDriver({ force = false } = {}) {
  if (!force) {
    if (!cache.has()) warmupRallyDriver();
    if (cache.has()) {
      const expired = Date.now() - cache.at >= TTL_MS;
      if (expired) cache.get({ force: false }).catch(() => {});
      return { ...cache.value, cached: true, stale: expired || !!cache.value.stale };
    }
  }
  const value = await cache.get({ force });
  return { ...value, cached: false, stale: !!value.stale };
}

module.exports = {
  getRallyDriver,
  warmupRallyDriver,
  collect,
  computeWindowDiagnosis,
  buildRecentSpyCards,
  alignSeries,
  KV_KEY,
  TTL_MS,
  WINDOWS,
};
