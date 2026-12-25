'use strict';

/**
 * 全站统一上游 HTTP 采集客户端（零依赖）：
 * 优先使用本机 curl（-4 规避 IPv6 断连、避免 CDN/WAF 拦截 Node TLS 指纹），
 * 容器缺失 curl（ENOENT）自动降级 Node 原生 fetch；显式代理失败时自动回退直连。
 */

const { execFile } = require('child_process');
const { promisify } = require('util');
const config = require('./config');

const execFileAsync = promisify(execFile);

const PROXY = config.getConfig('HTTPS_PROXY')
  || process.env.HTTPS_PROXY || process.env.https_proxy
  || process.env.HTTP_PROXY || process.env.http_proxy
  || '';

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return 'upstream'; }
}

async function curlExec(args) {
  try {
    const { stdout } = await execFileAsync('curl', args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true });
    return stdout;
  } catch (e) {
    const err = new Error(e.code != null ? `curl ${e.code}` : '网络连接失败');
    if (e.code === 'ENOENT') err.code = 'ENOENT';
    throw err;
  }
}

function buildCurlArgs(url, { timeout, proxy, headers }) {
  const args = ['-sS', '-4', '--compressed', '-m', String(timeout),
    '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'];
  if (proxy) args.push('-x', proxy);
  for (const [k, v] of Object.entries(headers || {})) args.push('-H', `${k}: ${v}`);
  args.push(url);
  return args;
}

async function fetchGet(url, { timeout = 15, headers } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout * 1000);
  try {
    const res = await fetch(url, { signal: ac.signal, redirect: 'follow', headers: headers || {} });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function curlGet(url, { timeout = 15, proxy, headers } = {}) {
  try {
    return await curlExec(buildCurlArgs(url, { timeout, proxy, headers }));
  } catch (e) {
    if (e.code === 'ENOENT') return fetchGet(url, { timeout, headers });
    if (!proxy) throw new Error(`${hostOf(url)} ${e.message}`);
    try {
      const directArgs = buildCurlArgs(url, { timeout, proxy: undefined, headers });
      directArgs.splice(1, 0, '--noproxy', '*');
      return await curlExec(directArgs);
    } catch (e2) {
      if (e2.code === 'ENOENT') return fetchGet(url, { timeout, headers });
      throw new Error(`${hostOf(url)} ${e2.message}（代理 ${proxy} 与直连均失败）`);
    }
  }
}

module.exports = { PROXY, hostOf, buildCurlArgs, fetchGet, curlGet };
