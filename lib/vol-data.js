'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data', 'vol');
const IS_WIN = process.platform === 'win32';
const PROXY = process.env.HTTPS_PROXY || process.env.https_proxy
  || process.env.HTTP_PROXY || process.env.http_proxy
  || (IS_WIN ? 'http://127.0.0.1:7897' : '');

const SYMBOLS = ['^VIX', '^VVIX', '^VXN', '^VIX9D', '^VIX3M', '^VIX6M', 'QQQ', 'SPY'];

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

async function curlGet(url, { timeout = 20, proxy, headers } = {}) {
  // Cloud sandbox: Node built-in fetch, no curl binary / local proxy needed.
  if (!IS_WIN) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout * 1000);
    try {
      const hdrs = {};
      for (const h of headers || []) {
        const i = h.indexOf(':');
        if (i > 0) hdrs[h.slice(0, i).trim()] = h.slice(i + 1).trim();
      }
      const res = await fetch(url, { headers: hdrs, signal: ac.signal, redirect: 'follow' });
      if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }
  const args = ['-sS', '--compressed', '-m', String(timeout), '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'];
  if (proxy) args.push('-x', proxy);
  for (const h of headers || []) args.push('-H', h);
  args.push(url);
  const { stdout } = await execFileAsync('curl', args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  return stdout;
}

function validateJson(text) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('non-JSON response (likely rate limit)');
  }
  return j;
}

async function fetchSpark(symbols = SYMBOLS) {
  const url = `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${encodeURIComponent(symbols.join(','))}&range=1d&interval=1m`;
  const headers = ['Accept: application/json,text/plain,*/*', 'Referer: https://finance.yahoo.com/'];
  let lastErr;
  for (const proxy of [PROXY, undefined]) {
    try {
      return validateJson(await curlGet(url, { proxy, timeout: 20, headers }));
    } catch (e) {
      lastErr = e;
      // 429 限流：换代理/直连都没用，立刻失败，别让首屏干等
      if (/429|rate limit/i.test(e.message || '')) break;
    }
  }
  throw lastErr;
}

async function fetchChart(symbol, range = '2y', interval = '1d') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`;
  const headers = ['Accept: application/json,text/plain,*/*', 'Referer: https://finance.yahoo.com/'];
  let lastErr;
  for (const proxy of [PROXY, undefined]) {
    try {
      return validateJson(await curlGet(url, { proxy, timeout: 20, headers }));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function fetchDaily(symbol) {
  return fetchChart(symbol, '2y', '1d');
}

module.exports = {
  ROOT, DATA_DIR, PROXY, SYMBOLS,
  ensureDir, curlGet, fetchSpark, fetchChart, fetchDaily,
};
