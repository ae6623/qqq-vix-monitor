'use strict';

/**
 * 简易防刷限流：按 IP 计数，滑动窗口。
 * 不做复杂实现 —— 目标是防止有人写脚本狂刷接口把上游打穿。
 */

const WINDOW_MS = 60 * 1000;      // 1 分钟窗口
const MAX_REQ = 300;              // 每 IP 每分钟 300 次（页面正常用 < 10 次）
const MAX_CONCURRENT = 100;       // 同时处理的请求上限

const hits = new Map();           // ip -> { count, resetAt }
let concurrent = 0;
let blocked = 0;

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function prune(now) {
  if (hits.size < 5000) return;
  for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
}

/**
 * @returns {null|{status:number, body:string, retryAfter:number}} null 表示放行
 */
function check(req, url) {
  const now = Date.now();
  const ip = clientIp(req);
  let rec = hits.get(ip);
  if (!rec || rec.resetAt <= now) {
    rec = { count: 0, resetAt: now + WINDOW_MS };
    hits.set(ip, rec);
  }
  rec.count += 1;
  prune(now);

  if (rec.count > MAX_REQ) {
    blocked += 1;
    return {
      status: 429,
      body: JSON.stringify({ error: '请求过于频繁，请稍后再试', retryAfter: Math.ceil((rec.resetAt - now) / 1000) }),
      retryAfter: Math.ceil((rec.resetAt - now) / 1000),
    };
  }
  if (concurrent >= MAX_CONCURRENT) {
    blocked += 1;
    return { status: 503, body: JSON.stringify({ error: '服务繁忙，请稍后再试' }), retryAfter: 2 };
  }
  return null;
}

function acquire() { concurrent += 1; }
function release() { concurrent = Math.max(0, concurrent - 1); }

function stats() {
  return { ips: hits.size, concurrent, blocked, maxPerMin: MAX_REQ };
}

module.exports = { check, acquire, release, stats, clientIp };
