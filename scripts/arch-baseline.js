'use strict';

/* 架构重构基线契约快照：抓取页面路由、/api/* 与 /data/public_*.json 的状态码与 JSON schema，
 * 用于重构前后 diff 证明接口契约零变化。用法：
 *   node scripts/arch-baseline.js --base=http://127.0.0.1:8787 --out=tmp/arch-baseline/after.json
 */

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const getArg = (name, def) => {
  const hit = args.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : def;
};
const BASE = getArg('base', 'http://127.0.0.1:8787').replace(/\/+$/, '');
const OUT = getArg('out', '');

const API_ROUTES = [
  '/api/health',
  '/api/cache/stats',
  '/api/state',
  '/api/fear-greed',
  '/api/vol/state',
  '/api/vol/overlay?days=30',
  '/api/vol/alerts?limit=3',
  '/api/liquidity',
  '/api/cta',
  '/api/leading',
  '/api/commodities',
  '/api/fed',
  '/api/institutional',
  '/api/buybacks',
  '/api/etf',
  '/api/etf-midterm',
  '/api/lihuo',
  '/api/config',
  '/api/config/backup',
  '/api/restart/status',
  '/api/analytics/count',
  '/api/analytics/summary?days=1&recent=5',
];

const PAGE_ROUTES = [
  '/',
  '/etf',
  '/m5',
  '/vol',
  '/leading',
  '/flows',
  '/liquidity',
  '/commodities',
  '/lihuo',
  '/institutional',
  '/cta',
  '/fed',
  '/buybacks',
  '/etf/editorial',
  '/etf/terminal',
  '/etf/briefing',
  '/etf/tqqq',
  '/etf/cyberhud',
  '/data/public_etf.json',
  '/data/public_vol.json',
  '/data/public_m5.json',
];

function schemaOf(v, depth = 0) {
  if (v === null) return 'null';
  if (Array.isArray(v)) {
    if (!v.length) return 'array<empty>';
    if (depth >= 4) return 'array<...>';
    const item = schemaOf(v[0], depth + 1);
    return `array<${item}>`;
  }
  const t = typeof v;
  if (t === 'object') {
    if (depth >= 4) return 'object{...}';
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = schemaOf(v[k], depth + 1);
    return out;
  }
  return t;
}

async function probe(url) {
  const res = await fetch(BASE + url, { redirect: 'manual' });
  const ct = res.headers.get('content-type') || '';
  const cc = res.headers.get('cache-control') || '';
  const etag = res.headers.get('etag') || '';
  const out = {
    status: res.status,
    contentType: ct.split(';')[0],
    cacheControl: cc,
    location: res.headers.get('location') || '',
    hasEtag: !!etag,
  };
  if (res.status === 304 || res.status === 302 || res.status === 404 || res.status === 403) {
    return out;
  }
  if (ct.includes('json')) {
    try {
      const text = await res.text();
      const j = JSON.parse(text);
      out.schema = schemaOf(j);
    } catch (e) {
      out.jsonError = String(e.message || e);
    }
  } else if (ct.includes('html')) {
    const text = await res.text();
    out.bytes = text.length;
  }
  return out;
}

(async () => {
  const report = { base: BASE, capturedAt: new Date().toISOString(), routes: {} };
  for (const r of API_ROUTES.concat(PAGE_ROUTES)) {
    try {
      report.routes[r] = await probe(r);
    } catch (e) {
      report.routes[r] = { error: String(e.message || e) };
    }
  }
  if (OUT) {
    const file = path.resolve(OUT);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    console.log('baseline written:', file);
  } else {
    console.log(JSON.stringify(report, null, 2));
  }
})();
