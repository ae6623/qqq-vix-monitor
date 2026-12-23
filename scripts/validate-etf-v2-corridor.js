'use strict';

/**
 * 120 日溢价走廊历史校验（只读 backup DB）
 * 运行：node scripts/validate-etf-v2-corridor.js
 */

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { premiumCorridors, peerSpreadCorridor } = require('../lib/etf-v2-factors.config');

const DB_PATH = path.join(__dirname, '..', 'data', 'backup-live', 'dashboard-online-20261223.db');
const CODES = ['513100', '513300', '159509'];

function r2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}
function median(arr) {
  const a = arr.filter(Number.isFinite).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
function pct(a, p) {
  const arr = a.filter(Number.isFinite).slice().sort((x, y) => x - y);
  if (!arr.length) return null;
  return arr[Math.min(arr.length - 1, Math.floor((arr.length - 1) * p))];
}

function loadBackup() {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const read = (key) => JSON.parse(db.prepare('select payload from kv where key=?').get(key).payload);
  const payload = read('etf');
  db.close();
  return payload;
}

function qqqReturnForBjtDate(qqqHist, bjtDate) {
  const rows = (qqqHist || []).filter((r) => r && r.d && Number.isFinite(Number(r.v)) && r.d < bjtDate);
  if (rows.length < 2) return null;
  const cur = Number(rows[rows.length - 1].v);
  const prev = Number(rows[rows.length - 2].v);
  if (!(prev > 0)) return null;
  return ((cur / prev) - 1) * 100;
}

function etfReturnByDate(etf) {
  const hist = (etf?.hist || []).filter((r) => r && r.d && Number.isFinite(Number(r.v)));
  const out = new Map();
  for (let i = 1; i < hist.length; i++) {
    const prev = Number(hist[i - 1].v);
    if (!(prev > 0)) continue;
    out.set(hist[i].d, ((Number(hist[i].v) / prev) - 1) * 100);
  }
  return out;
}

function calcForward(premHist, horizon) {
  const out = [];
  for (let i = 0; i < premHist.length - horizon; i++) {
    out.push(premHist[i + horizon].v - premHist[i].v);
  }
  return out;
}

function main() {
  const payload = loadBackup();
  const anByCode = new Map((payload.analytics?.items || []).map((x) => [x.code, x]));
  const etfsByCode = new Map((payload.etfs || []).map((x) => [x.code, x]));
  let failed = 0;

  console.log('=== 120 日溢价走廊校验（backup 2026-12-23，dynPremHist） ===');
  for (const code of CODES) {
    const cfg = premiumCorridors[code];
    const an = anByCode.get(code) || {};
    const prem = (an.dynPremHist || [])
      .filter((r) => r && r.d && Number.isFinite(Number(r.v)))
      .map((r) => ({ d: r.d, v: Number(r.v) }));
    const vals = prem.map((r) => r.v);
    const med = median(vals);
    const p90 = pct(vals, 0.9);
    const hit = [];
    for (let i = 0; i < prem.length - 1; i++) {
      if (prem[i].v >= cfg.ceiling) hit.push(prem[i + 1].v - prem[i].v);
    }
    const dropProb = hit.length ? Math.round((hit.filter((v) => v < 0).length / hit.length) * 100) : null;
    const hitMed = hit.length ? median(hit) : null;
    const hit5 = [];
    for (let i = 0; i < prem.length - 5; i++) {
      if (prem[i].v >= cfg.ceiling) hit5.push(prem[i + 5].v - prem[i].v);
    }
    const drop5Prob = hit5.length ? Math.round((hit5.filter((v) => v < 0).length / hit5.length) * 100) : null;

    const etf = etfsByCode.get(code) || {};
    const etfRet = etfReturnByDate(etf);
    const highEx = { up: [], down: [] };
    let qqqUpN = 0, qqqDownN = 0;
    for (const r of prem) {
      if (r.v < cfg.warnLine) continue;
      const qr = qqqReturnForBjtDate(payload.qqqHist, r.d);
      const er = etfRet.get(r.d);
      if (!Number.isFinite(qr) || !Number.isFinite(er)) continue;
      if (qr >= 0.3) { highEx.up.push(er - qr); qqqUpN++; }
      else if (qr <= -0.3) { highEx.down.push(er - qr); qqqDownN++; }
    }
    const okCeil = hit.length > 0 && hitMed < 0 && (dropProb ?? 0) >= 60;
    if (!okCeil) failed++;
    console.log(`\n[${code}] 样本 ${prem.length} 日 | 中位 ${r2(med)}% / P90 ${r2(p90)}% | 配置 median ${cfg.median}% ceiling ${cfg.ceiling}% warn ${cfg.warnLine}%`);
    console.log(`  触天花板(≥${cfg.ceiling}%) T+1: N=${hit.length} 回落概率 ${dropProb ?? '--'}% (配置 ${cfg.breachDropProbPct}%) 中位变化 ${hitMed == null ? '--' : hitMed.toFixed(2) + 'pp'} → 杀回目标 ${cfg.targetAfterKill}%`);
    console.log(`  触天花板 T+5: N=${hit5.length} 回落概率 ${drop5Prob ?? '--'}%${okCeil ? ' | PASS' : ' | FAIL'}`);
    console.log(`  高溢价(≥${cfg.warnLine}%) 相对 QQQ 超额: QQQ上涨 N=${qqqUpN} 均值 ${highEx.up.length ? (highEx.up.reduce((s, v) => s + v, 0) / highEx.up.length).toFixed(2) : '--'}pp | QQQ下跌 N=${qqqDownN} 均值 ${highEx.down.length ? (highEx.down.reduce((s, v) => s + v, 0) / highEx.down.length).toFixed(2) : '--'}pp`);
  }

  const p100 = new Map(((anByCode.get('513100') || {}).dynPremHist || []).map((r) => [r.d, Number(r.v)]));
  const p300 = new Map(((anByCode.get('513300') || {}).dynPremHist || []).map((r) => [r.d, Number(r.v)]));
  const spreads = [];
  for (const [d, v100] of p100.entries()) {
    if (!p300.has(d)) continue;
    const s = v100 - p300.get(d);
    if (Number.isFinite(s)) spreads.push(s);
  }
  const spreadMed = median(spreads);
  const spreadMin = Math.min(...spreads);
  const spreadMax = Math.max(...spreads);
  const negSpread = spreads.filter((v) => v < 0).length;
  console.log(`\n[价差 513100-513300] N=${spreads.length} | 中位 ${r2(spreadMed)}pp / 最小 ${r2(spreadMin)}pp / 最大 ${r2(spreadMax)}pp / 倒挂 ${negSpread} 日 | 配置中枢 ${peerSpreadCorridor.fairSpreadPp}pp 区间 [${peerSpreadCorridor.loBandPp}, ${peerSpreadCorridor.hiBandPp}]`);
  if (!(Math.abs(spreadMed - peerSpreadCorridor.fairSpreadPp) <= 0.5 && negSpread === 0)) failed++;
  console.log(failed ? `\n结论：${failed} 项校验未通过` : '\n结论：120 日走廊校验全部通过');
  if (failed) process.exit(1);
}

main();
