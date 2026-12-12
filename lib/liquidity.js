'use strict';

/**
 * 全球美元流动性监控：美联储资产负债表 / TGA / 逆回购 / 回购利率 / 准备金。
 *
 * 数据源：
 *   - FRED API（需要 API key），周度与日度序列
 *   - Yahoo Finance 日线，美元指数 DX-Y.NYB
 *
 * 单位约定：金额全部换算成十亿美元（$B），利率为百分数，利差为基点（bp）。
 */

const { execFile } = require('child_process');
const { promisify } = require('util');
const db = require('./db');

const execFileAsync = promisify(execFile);

const KV_KEY = 'liquidity';
const IS_WIN = process.platform === 'win32';
const PROXY = process.env.HTTPS_PROXY || process.env.https_proxy
  || process.env.HTTP_PROXY || process.env.http_proxy
  || (IS_WIN ? 'http://127.0.0.1:7897' : '');

const FRED_KEY = process.env.FRED_API_KEY || 'e06586a4a27a2be580b741753e040b06';
const TTL_MS = 30 * 60 * 1000;

function round(n, d = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const p = Math.pow(10, d);
  return Math.round(n * p) / p;
}

async function curlGet(url, { timeout = 15, proxy } = {}) {
  if (!IS_WIN) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout * 1000);
    try {
      const res = await fetch(url, { signal: ac.signal, redirect: 'follow' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }
  const args = ['-sS', '--compressed', '-m', String(timeout),
    '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'];
  if (proxy) args.push('-x', proxy);
  args.push(url);
  const { stdout } = await execFileAsync('curl', args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  return stdout;
}

/** FRED 序列：返回按日期升序的 [{date, value}]，缺失值 "." 与 "." 后缀已剔除 */
async function fetchFred(seriesId, limit = 60) {
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}`
    + `&api_key=${FRED_KEY}&file_type=json&sort_order=desc&limit=${limit}`;
  const text = await curlGet(url, { timeout: 20 });
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('FRED 返回非 JSON：' + seriesId);
  }
  if (!Array.isArray(j.observations)) {
    throw new Error(`FRED ${seriesId} 无数据：${j.error_message || 'unknown'}`);
  }
  const today = new Date().toISOString().slice(0, 10);
  const out = [];
  for (const o of j.observations) {
    const v = Number(o.value);
    // IORB 等序列会预发布未来日期，截断到今天，避免利差对齐到未来日
    if (o.date > today) continue;
    if (o.value != null && o.value !== '.' && Number.isFinite(v)) out.push({ date: o.date, value: v });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** 序列 → 图表用历史点，按显示单位换算并保留指定小数位 */
function histOf(series, { scale = 1, digits = 2 } = {}) {
  return (series || []).map((p) => ({ d: p.date, v: round(p.value * scale, digits) }));
}

/** DXY：Yahoo chart 接口，1 年日线，收盘价 */
async function fetchDxy() {
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/DX-Y.NYB?range=1y&interval=1d';
  const headers = ['-H', 'Accept: application/json,text/plain,*/*', '-H', 'Referer: https://finance.yahoo.com/'];
  const args = headers;
  const text = IS_WIN
    ? await (async () => {
        const a = ['-sS', '--compressed', '-m', '20', '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'];
        if (PROXY) a.push('-x', PROXY);
        a.push(...args, url);
        const { stdout } = await execFileAsync('curl', a, { maxBuffer: 32 * 1024 * 1024, windowsHide: true });
        return stdout;
      })()
    : await curlGet(url, { timeout: 20 });
  const r = JSON.parse(text).chart?.result?.[0];
  if (!r) throw new Error('Yahoo DXY 无数据');
  const q = r.indicators?.quote?.[0]?.close || [];
  const rows = [];
  (r.timestamp || []).forEach((t, i) => {
    const v = q[i];
    if (v != null && Number.isFinite(v)) rows.push({ date: new Date(t * 1000).toISOString().slice(0, 10), value: v });
  });
  const meta = r.meta || {};
  if (Number.isFinite(meta.regularMarketPrice) && meta.regularMarketTime) {
    const d = new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10);
    if (rows.length && rows[rows.length - 1].date < d) rows.push({ date: d, value: meta.regularMarketPrice });
  }
  return rows;
}

/**
 * 取「最新」与「约一周前」两条观测。
 * weekly=true 时按 7 天前的最后一条（周度序列本身一周一条，取上一条即可）。
 */
function pickLatestTwo(series, daysBack = 7) {
  if (!series.length) return { curr: null, prev: null };
  const curr = series[series.length - 1];
  const cutoff = new Date(Date.parse(curr.date + 'T00:00:00Z') - daysBack * 86400000).toISOString().slice(0, 10);
  let prev = null;
  for (let i = series.length - 2; i >= 0; i--) {
    if (series[i].date <= cutoff) { prev = series[i]; break; }
  }
  if (!prev) prev = series.length > 1 ? series[series.length - 2] : null;
  return { curr, prev };
}

function valueOn(series, date) {
  if (!date) return null;
  let found = null;
  for (const s of series) {
    if (s.date <= date) found = s;
    else break;
  }
  return found;
}

/** 计算全部指标。任何单序列失败只影响对应行，不整体 500 */
async function collect() {
  const results = await Promise.allSettled([
    fetchFred('WALCL'),        // 美联储总资产，百万美元，周三
    fetchFred('WTREGEN'),      // 财政部一般账户，百万美元，周三
    fetchFred('RRPONTSYD', 260), // 隔夜逆回购，十亿美元，日度
    fetchFred('SOFR', 260),    // 有担保隔夜融资利率，%
    fetchFred('EFFR', 260),    // 联邦基金有效利率，%
    fetchFred('IORB', 260),    // 准备金余额利率，%
    fetchFred('WRESBAL'),      // 银行准备金，十亿美元，周三
    fetchFred('WSHOBL'),       // 美联储持有短期国债（Bills），百万美元，周三
    fetchFred('TLAACBW027SBOG'), // 商业银行总资产，十亿美元，周度
    fetchDxy(),
  ]);
  const [walcl, tga, rrp, sofr, effr, iorb, wresbal, tbills, bankAssets, dxy] = results.map((r) => {
    if (r.status === 'fulfilled') return r.value;
    return null;
  });
  const errors = results.map((r, i) => (r.status === 'rejected' ? `series#${i}: ${r.reason?.message || r.reason}` : null)).filter(Boolean);

  const rows = [];
  const add = (row) => { if (row && row.latest != null) rows.push(row); };

  // 1. 美联储资产负债表（百万 → $B）
  if (walcl && walcl.length) {
    const { curr, prev } = pickLatestTwo(walcl);
    add({
      group: 'core',
      key: 'walcl',
      name: '美联储资产负债表',
      code: 'WALCL',
      latest: round(curr.value / 1000, 1),
      latestDate: curr.date,
      prev: prev ? round(prev.value / 1000, 1) : null,
      prevDate: prev?.date || null,
      unit: 'B',
      change: prev ? round((curr.value - prev.value) / 1000, 1) : null,
      changeUnit: 'B',
      tag: prev ? (curr.value >= prev.value ? '扩表' : '缩表') : '',
      goodDirection: 1,
      hist: histOf(walcl, { scale: 1 / 1000, digits: 1 }),
    });
  }

  // 2. TGA（百万 → $B）
  if (tga && tga.length) {
    const { curr, prev } = pickLatestTwo(tga);
    add({
      group: 'core',
      key: 'tga',
      name: '财政部一般账户 TGA',
      code: 'WTREGEN',
      latest: round(curr.value / 1000, 1),
      latestDate: curr.date,
      prev: prev ? round(prev.value / 1000, 1) : null,
      prevDate: prev?.date || null,
      unit: 'B',
      change: prev ? round((curr.value - prev.value) / 1000, 1) : null,
      changeUnit: 'B',
      tag: prev ? (curr.value <= prev.value ? '释放' : '抽水') : '',
      goodDirection: -1,
      hist: histOf(tga, { scale: 1 / 1000, digits: 1 }),
    });
  }

  // 3. Fed 净流动性 = WALCL - TGA - RRP
  if (walcl && tga && rrp && walcl.length && tga.length && rrp.length) {
    const w = pickLatestTwo(walcl);
    const t = pickLatestTwo(tga);
    const r = pickLatestTwo(rrp, 7);
    if (w.curr && t.curr && r.curr) {
      const net = (d) => {
        const wv = valueOn(walcl, d), tv = valueOn(tga, d), rv = valueOn(rrp, d);
        if (!wv || !tv || !rv) return null;
        return wv.value / 1000 - tv.value / 1000 - rv.value;
      };
      const curr = net(r.curr.date);
      const prev = net(r.prev?.date || r.curr.date);
      add({
        group: 'core',
        key: 'net',
        name: 'Fed 净流动性',
        code: 'WALCL-TGA-RRP',
        formula: '资产负债表 - TGA - 逆回购',
        latest: round(curr, 1),
        latestDate: r.curr.date,
        prev: prev == null ? null : round(prev, 1),
        prevDate: r.prev?.date || null,
        unit: 'B',
        change: curr != null && prev != null ? round(curr - prev, 1) : null,
        changeUnit: 'B',
        changePct: curr != null && prev ? round((curr - prev) / prev * 100, 2) : null,
        tag: '',
        goodDirection: 1,
        hist: walcl.map((p) => {
          const tv = valueOn(tga, p.date), rv = valueOn(rrp, p.date);
          if (!tv || !rv) return null;
          return { d: p.date, v: round(p.value / 1000 - tv.value / 1000 - rv.value, 1) };
        }).filter(Boolean),
      });
    }
  }

  // 4. SOFR 水平
  if (sofr && sofr.length) {
    const { curr, prev } = pickLatestTwo(sofr);
    add({
      group: 'core',
      key: 'sofr',
      name: 'SOFR',
      code: 'SOFR',
      latest: round(curr.value, 2),
      latestDate: curr.date,
      prev: prev ? round(prev.value, 2) : null,
      prevDate: prev?.date || null,
      unit: '%',
      change: prev ? round((curr.value - prev.value) * 100, 0) : null,
      changeUnit: 'bp',
      goodDirection: -1,
      hist: histOf(sofr, { digits: 2 }),
    });
  }

  // 5/6. 利差（按同一天对齐，避免用不同日期的 SOFR 去减）
  const spread = (key, name, code, other) => {
    if (!sofr || !other || !sofr.length || !other.length) return;
    const dates = sofr.map((s) => s.date).filter((d) => valueOn(other, d)?.date === d);
    if (!dates.length) return;
    const currDate = dates[dates.length - 1];
    const prevDate = dates.length > 1 ? dates[Math.max(0, dates.length - 6)] : null;
    const at = (d) => (valueOn(sofr, d).value - valueOn(other, d).value) * 100;
    add({
      group: 'core',
      key,
      name,
      code,
      latest: round(at(currDate), 0),
      latestDate: currDate,
      prev: prevDate ? round(at(prevDate), 0) : null,
      prevDate,
      unit: 'bp',
      change: prevDate ? round(at(currDate) - at(prevDate), 0) : null,
      changeUnit: 'bp',
      goodDirection: -1,
      hist: dates.map((d) => ({ d, v: round(at(d), 0) })),
    });
  };
  spread('sofr_effr', 'SOFR - EFFR', '回购 / 联邦基金利差', effr);
  spread('sofr_iorb', 'SOFR - IORB', '回购 / 准备金利差', iorb);

  // 7. DXY
  if (dxy && dxy.length) {
    const { curr, prev } = pickLatestTwo(dxy);
    add({
      group: 'core',
      key: 'dxy',
      name: '美元指数 DXY',
      code: 'DX-Y.NYB',
      latest: round(curr.value, 2),
      latestDate: curr.date,
      prev: prev ? round(prev.value, 2) : null,
      prevDate: prev?.date || null,
      unit: '',
      change: prev ? round((curr.value - prev.value) / prev.value * 100, 2) : null,
      changeUnit: '%',
      goodDirection: -1,
      hist: histOf(dxy, { digits: 2 }),
    });
  }

  // 8. 银行准备金（十亿美元）
  if (wresbal && wresbal.length) {
    const { curr, prev } = pickLatestTwo(wresbal);
    add({
      group: 'reserve',
      key: 'wresbal',
      name: '银行准备金',
      code: 'WRESBAL · 周均',
      latest: round(curr.value / 1000, 1),
      latestDate: curr.date,
      prev: prev ? round(prev.value / 1000, 1) : null,
      prevDate: prev?.date || null,
      unit: 'B',
      change: prev ? round((curr.value - prev.value) / 1000, 1) : null,
      changeUnit: 'B',
      tag: curr.value / 1000 >= 2900 ? '高于 $2.9T 压力线' : '低于 $2.9T 压力线',
      goodDirection: 1,
      hist: histOf(wresbal, { scale: 1 / 1000, digits: 1 }),
    });
  }

  // 9. 美联储持有短期国债（Bills，百万 → $B）
  if (tbills && tbills.length) {
    const { curr, prev } = pickLatestTwo(tbills);
    add({
      group: 'reserve',
      key: 'tbills',
      name: 'Fed 持有 T-bills',
      code: 'WSHOBL · 面值',
      latest: round(curr.value / 1000, 2),
      latestDate: curr.date,
      prev: prev ? round(prev.value / 1000, 2) : null,
      prevDate: prev?.date || null,
      unit: 'B',
      change: prev ? round((curr.value - prev.value) / 1000, 2) : null,
      changeUnit: 'B',
      goodDirection: 1,
      hist: histOf(tbills, { scale: 1 / 1000, digits: 2 }),
    });
  }

  // 10. 准备金 / 银行总资产（WRESBAL 百万美元 → $B；H.8 总资产本身是 $B）
  if (wresbal && bankAssets && wresbal.length && bankAssets.length) {
    const dates = wresbal.map((s) => s.date).filter((d) => valueOn(bankAssets, d)?.date === d);
    if (dates.length) {
      const currDate = dates[dates.length - 1];
      const prevDate = dates.length > 1 ? dates[dates.length - 2] : null;
      const ratio = (d) => (valueOn(wresbal, d).value / 1000) / valueOn(bankAssets, d).value * 100;
      const curr = ratio(currDate);
      const prev = prevDate ? ratio(prevDate) : null;
      add({
        group: 'reserve',
        key: 'ratio',
        name: '准备金 / 银行资产',
        code: 'WRESBAL ÷ H.8 总资产',
        latest: round(curr, 1),
        latestDate: currDate,
        prev: prev == null ? null : round(prev, 1),
        prevDate,
        unit: '%',
        change: prev == null ? null : round(curr - prev, 1),
        changeUnit: 'pp',
        tag: curr >= 11 ? '均衡位约 11% 上方' : '低于均衡位 11%',
        goodDirection: 1,
        hist: dates.map((d) => ({ d, v: round(ratio(d), 1) })),
      });
    }
  }

  const asOfList = rows.map((r) => r.latestDate).filter(Boolean).sort();
  const snapshot = {
    generatedAt: new Date().toISOString(),
    asOf: asOfList.length ? asOfList[asOfList.length - 1] : null,
    rows,
    core: rows.filter((r) => r.group === 'core'),
    reserve: rows.filter((r) => r.group === 'reserve'),
    errors,
  };
  snapshot.rating = rate(snapshot);
  return snapshot;
}

/** 五档星级：扩表 + 净流动性回升 + 准备金高于压力线 + 利差收敛 + 美元不强 */
function rate(s) {
  const scoreOf = (key) => s.rows.find((r) => r.key === key);
  let score = 0;
  const reasons = [];
  const net = scoreOf('net');
  if (net && net.change != null) {
    if (net.change > 0) { score++; reasons.push('净流动性回升'); }
    else reasons.push('净流动性下降');
  }
  const wal = scoreOf('walcl');
  if (wal && wal.tag === '扩表') { score++; reasons.push('美联储扩表'); }
  const res = scoreOf('wresbal');
  if (res && res.latest != null && res.latest >= 2900) { score++; reasons.push('准备金高于压力线'); }
  const sp = scoreOf('sofr_iorb');
  if (sp && sp.latest != null && sp.latest <= 1) { score++; reasons.push('回购利差回归常态'); }
  const dxy = scoreOf('dxy');
  if (dxy && dxy.change != null && dxy.change <= 0.5) { score++; reasons.push('美元未走强'); }
  const stars = Math.max(1, Math.min(5, score));
  const cn = ['', '流动性紧缩', '流动性偏紧', '流动性中性', '流动性宽松', '流动性充裕'][stars];
  return { stars, cn, reasons };
}

function readCache() {
  const row = db.kvGet(KV_KEY);
  if (row && row.value && Array.isArray(row.value.rows)) {
    return { ...row.value, _at: row.updatedAt };
  }
  return null;
}

function writeCache(snap) {
  db.kvSet(KV_KEY, snap);
}

let mem = null;
let memAt = 0;
let inflight = null;

async function getLiquidity({ force = false } = {}) {
  if (!force && mem && Date.now() - memAt < TTL_MS) {
    return { ...mem, cached: true, stale: false };
  }
  if (!force) {
    const disk = readCache();
    if (disk && Date.now() - (disk._at || Date.parse(disk.generatedAt)) < TTL_MS) {
      mem = disk; memAt = disk._at || Date.parse(disk.generatedAt);
      return { ...disk, cached: true, stale: false };
    }
  }
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const snap = await collect();
      // 上游大面积失败时保留旧数据，标记 stale
      if (snap.rows.length < 5) {
        const old = mem || readCache();
        if (old) return { ...old, cached: true, stale: true, errors: snap.errors };
        throw new Error('可用数据不足：' + snap.errors.join('; '));
      }
      mem = snap; memAt = Date.now();
      writeCache(snap);
      return { ...snap, cached: false, stale: false };
    } catch (e) {
      const old = mem || readCache();
      if (old) return { ...old, cached: true, stale: true, errors: [String(e.message || e)] };
      throw e;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

module.exports = { getLiquidity, collect, KV_KEY };
