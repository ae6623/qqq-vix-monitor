'use strict';

/**
 * CFTC TFF（Traders in Financial Futures）持仓读取。
 *
 * 首选 CFTC 官方年度 ZIP（fut_fin_txt_<year>.zip），Socrata 公共 API 仅作兜底：
 * Socrata 在本地与云端出口会返回 403 HTML，不能再当主数据源。
 */

const { execFile } = require('child_process');
const { promisify } = require('util');
const zlib = require('zlib');

const execFileAsync = promisify(execFile);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const CACHE_TTL_MS = 60 * 60 * 1000;
const MAX_WEEKS = 55;

let cache = null; // { at, rowsByCode: Map<code, Array<{d, amLong, amShort, lfLong, lfShort, oi}>> }
let inflight = null; // { promise, codes:Set }

async function fetchBuffer(url, timeout = 30) {
  try {
    const { stdout } = await execFileAsync('curl', [
      '-sS', '-L', '-4', '--compressed', '-m', String(timeout), '-A', UA, url,
    ], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
    if (!stdout || !stdout.length) throw new Error('empty response');
    return Buffer.from(stdout);
  } catch (e) {
    if (e && e.code !== 'ENOENT') {
      throw new Error(e.code != null ? `curl ${e.code}` : String(e.message || e));
    }
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout * 1000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ac.signal, redirect: 'follow' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

/** 从 ZIP 中解出第一个 .txt 文件内容（支持 store / deflate） */
function unzipFirstTxt(buf) {
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP 缺少中央目录');
  const entries = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < entries; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) throw new Error('ZIP 中央目录损坏');
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    off += 46 + nameLen + extraLen + commentLen;
    if (!/\.txt$/i.test(name)) continue;
    if (buf.readUInt32LE(localOff) !== 0x04034b50) throw new Error('ZIP 本地头损坏');
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const data = buf.slice(dataStart, dataStart + compSize);
    if (method === 0) return data.toString('utf8');
    if (method === 8) return zlib.inflateRawSync(data).toString('utf8');
    throw new Error('不支持的 ZIP 压缩方式 ' + method);
  }
  throw new Error('ZIP 内没有 txt 文件');
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; }
        else quoted = false;
      } else cur += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const normHeader = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function parseFinFutTxt(text) {
  const lines = String(text || '').split(/\r?\n/);
  if (!lines.length) return [];
  const header = parseCsvLine(lines[0]).map(normHeader);
  const idx = (name) => header.indexOf(name);
  const iDate = idx('report_date_as_yyyy_mm_dd');
  const iCode = idx('cftc_contract_market_code');
  const iOi = idx('open_interest_all');
  const iAmL = idx('asset_mgr_positions_long_all');
  const iAmS = idx('asset_mgr_positions_short_all');
  const iLfL = idx('lev_money_positions_long_all');
  const iLfS = idx('lev_money_positions_short_all');
  if (iDate < 0 || iCode < 0) throw new Error('CFTC CSV 缺少关键列');

  const out = [];
  for (let li = 1; li < lines.length; li++) {
    const line = lines[li];
    if (!line) continue;
    const cols = parseCsvLine(line);
    const code = String(cols[iCode] || '').trim();
    const d = String(cols[iDate] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const num = (i) => (i >= 0 ? Number(String(cols[i] || '').replace(/,/g, '').trim()) || 0 : 0);
    out.push({
      code,
      d,
      amLong: num(iAmL),
      amShort: num(iAmS),
      lfLong: num(iLfL),
      lfShort: num(iLfS),
      oi: num(iOi),
    });
  }
  return out;
}

async function fetchZipYear(year) {
  try {
    return await fetchZipYearStrict(year);
  } catch {
    return [];
  }
}

/** 严格版年度 ZIP 读取：失败抛错，供 5 年历史分片缓存判断是否沿用旧值 */
async function fetchZipYearStrict(year, timeout = 30) {
  const url = `https://www.cftc.gov/files/dea/history/fut_fin_txt_${year}.zip`;
  const buf = await fetchBuffer(url, timeout);
  return parseFinFutTxt(unzipFirstTxt(buf));
}

/** 兜底：Socrata JSON API（部分网络出口可用） */
async function fetchSocrata(code, limit = MAX_WEEKS) {
  const url = `https://publicreporting.cftc.gov/resource/gpe5-46if.json?%24limit=${encodeURIComponent(limit)}&%24order=report_date_as_yyyy_mm_dd%20DESC&cftc_contract_market_code=${encodeURIComponent(code)}`;
  const buf = await fetchBuffer(url, 18);
  const arr = JSON.parse(buf.toString('utf8'));
  if (!Array.isArray(arr) || !arr.length) return [];
  return arr.map((r) => ({
    code,
    d: String(r.report_date_as_yyyy_mm_dd || '').slice(0, 10),
    amLong: Number(r.asset_mgr_positions_long || 0),
    amShort: Number(r.asset_mgr_positions_short || 0),
    lfLong: Number(r.lev_money_positions_long || 0),
    lfShort: Number(r.lev_money_positions_short || 0),
    oi: Number(r.open_interest_all || 0),
  })).filter((r) => r.d);
}

async function loadAll(codes) {
  const y = new Date().getFullYear();
  const [cur, prev] = await Promise.all([fetchZipYear(y), fetchZipYear(y - 1)]);
  const all = [...prev, ...cur];
  const byCode = new Map();
  for (const r of all) {
    if (!codes.has(r.code)) continue;
    if (!byCode.has(r.code)) byCode.set(r.code, new Map());
    byCode.get(r.code).set(r.d, r); // 同日期去重（年度文件偶有重复日期行）
  }
  const out = new Map();
  for (const code of codes) {
    const m = byCode.get(code);
    if (!m) continue;
    const rows = [...m.values()].sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-MAX_WEEKS);
    if (rows.length >= 2) out.set(code, rows);
  }
  return out;
}

/** 返回指定合约的周度持仓（按日期升序，最多 55 周）；带 1 小时内存缓存 */
async function getContracts(codes) {
  const wanted = [...new Set((codes || []).map(String))];
  if (!wanted.length) return new Map();
  const fresh = () => cache && Date.now() - cache.at < CACHE_TTL_MS;
  const covered = () => fresh() && wanted.every((c) => cache.rowsByCode.has(c));
  if (covered()) {
    return new Map(wanted.map((c) => [c, cache.rowsByCode.get(c)]));
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!inflight) {
      const loadCodes = new Set(wanted);
      if (fresh()) for (const k of cache.rowsByCode.keys()) loadCodes.add(k);
      const cur = { codes: loadCodes, promise: null };
      cur.promise = loadAll(loadCodes).then((got) => {
        if (got.size) {
          const merged = fresh() ? new Map(cache.rowsByCode) : new Map();
          for (const [k, v] of got) merged.set(k, v);
          cache = { at: Date.now(), rowsByCode: merged };
        }
        return got;
      }).finally(() => { if (inflight === cur) inflight = null; });
      inflight = cur;
    } else {
      for (const c of wanted) inflight.codes.add(c);
    }
    await inflight.promise.catch(() => null);
    if (covered()) break;
  }
  const result = new Map();
  for (const c of wanted) {
    let rows = fresh() ? cache.rowsByCode.get(c) : null;
    if (!rows || rows.length < 2) {
      try {
        rows = (await fetchSocrata(c)).sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-MAX_WEEKS);
      } catch { rows = null; }
    }
    if (rows && rows.length >= 2) result.set(c, rows);
  }
  return result;
}

/** 单个合约，返回按日期升序的原始持仓数组（含 asOf 方便调用方） */
async function getContract(code) {
  const m = await getContracts([code]);
  return m.get(String(code)) || null;
}

module.exports = {
  getContract,
  getContracts,
  parseFinFutTxt,
  unzipFirstTxt,
  fetchZipYearStrict,
  fetchSocrata,
};
