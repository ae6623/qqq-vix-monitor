'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const config = require('./config');
const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data', 'vol');
const IS_WIN = process.platform === 'win32';
// 代理只认显式配置：服务端可能部署在访问不到本机 127.0.0.1 的机器上
const PROXY = config.getConfig('HTTPS_PROXY')
  || process.env.HTTPS_PROXY || process.env.https_proxy
  || process.env.HTTP_PROXY || process.env.http_proxy
  || '';

const SYMBOLS = ['^VIX', '^VVIX', '^VXN', '^VIX9D', '^VIX3M', '^VIX6M', 'QQQ', 'SPY'];

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return 'upstream'; }
}

async function curlExec(args) {
  try {
    const { stdout } = await execFileAsync('curl', args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true });
    return stdout;
  } catch (e) {
    // execFile 的 message 带整条 curl 命令，只保留退出码，避免长文本进入页面
    throw new Error(e.code != null ? `curl ${e.code}` : '网络连接失败');
  }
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
  const base = ['-sS', '-4', '--compressed', '-m', String(timeout), '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'];
  for (const h of headers || []) base.push('-H', h);
  const run = (p) => curlExec(p ? [...base, '-x', p, url] : [...base, url]);
  try {
    return await run(proxy);
  } catch (e) {
    if (!proxy) throw new Error(`${hostOf(url)} ${e.message}`);
    try {
      return await run(undefined);
    } catch (e2) {
      throw new Error(`${hostOf(url)} ${e2.message}（代理 ${proxy} 与直连均失败）`);
    }
  }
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
  // curlGet 内部：配置了代理先走代理，失败自动回退直连
  return validateJson(await curlGet(url, { proxy: PROXY || undefined, timeout: 20, headers }));
}

async function fetchChart(symbol, range = '2y', interval = '1d') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}`;
  const headers = ['Accept: application/json,text/plain,*/*', 'Referer: https://finance.yahoo.com/'];
  return validateJson(await curlGet(url, { proxy: PROXY || undefined, timeout: 20, headers }));
}

async function fetchDaily(symbol) {
  return fetchChart(symbol, '2y', '1d');
}

module.exports = {
  ROOT, DATA_DIR, PROXY, SYMBOLS,
  ensureDir, curlGet, fetchSpark, fetchChart, fetchDaily,
};
