'use strict';

/* 本机部署验活：/api/health 连续通过 + 运行进程 /api/version 内存版本与归档一致。 */

const http = require('http');

function requestLocal(port, host, urlPath, timeoutMs = 2500) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    let req;
    try {
      req = http.request({
        host,
        port,
        path: urlPath,
        method: 'GET',
        timeout: timeoutMs,
        headers: { accept: 'application/json' },
      }, (res) => {
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total <= 64 * 1024) chunks.push(c);
        });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* ignore */ }
          done({ ok: res.statusCode === 200, status: res.statusCode, json });
        });
        res.on('error', () => done({ ok: false, status: 0, json: null }));
      });
    } catch (e) {
      return done({ ok: false, status: 0, json: null, error: e && e.message });
    }
    req.on('timeout', () => { try { req.destroy(); } catch { /* ignore */ } done({ ok: false, status: 0, json: null, error: 'timeout' }); });
    req.on('error', (e) => done({ ok: false, status: 0, json: null, error: e && e.message }));
    req.end();
  });
}

function probeHost(bindHost) {
  const h = String(bindHost || '').trim();
  if (!h || h === '0.0.0.0') return '127.0.0.1';
  if (h === '::' || h === '[::]') return '::1';
  return h;
}

function versionMatches(json, expected = {}) {
  if (!json || json.ok !== true) return false;
  const expRelease = expected.releaseId || null;
  if (expRelease) {
    if (json.releaseId !== expRelease) return false;
    if (expected.commit && json.commit !== expected.commit) return false;
    return true;
  }
  if (expected.requireLegacy) return json.legacy === true && !json.releaseId;
  if (expected.commit && json.commit !== expected.commit) return false;
  return true;
}

async function verifyRelease({ port, bindHost = '0.0.0.0', expected = {}, attempts = 3, intervalMs = 1000, initialDelayMs = 300, timeoutMs = 2500 }) {
  const host = probeHost(bindHost);
  const healthCodes = [];
  const checks = { health: 0, healthyAttempts: 0, versionMatch: false, expectedReleaseId: expected.releaseId || null, expectedCommit: expected.commit || null, version: null };
  if (initialDelayMs > 0) await new Promise((r) => setTimeout(r, initialDelayMs));
  for (let i = 0; i < attempts; i++) {
    const h = await requestLocal(port, host, '/api/health', timeoutMs);
    healthCodes.push(h.status || 0);
    checks.health = h.status || 0;
    const v = await requestLocal(port, host, '/api/version', timeoutMs);
    if (v.json) checks.version = { releaseId: v.json.releaseId ?? null, commit: v.json.commit ?? null, legacy: !!v.json.legacy, version: v.json.version || null };
    const healthy = h.ok && h.json && h.json.ok === true;
    const matched = v.ok && versionMatches(v.json, expected);
    checks.versionMatch = !!matched;
    if (healthy && matched) {
      checks.healthyAttempts += 1;
      if (checks.healthyAttempts >= attempts) {
        checks.healthCodes = healthCodes;
        return { ok: true, checks };
      }
    } else {
      checks.healthyAttempts = 0;
    }
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, intervalMs));
  }
  checks.healthCodes = healthCodes;
  return { ok: false, checks, error: checks.versionMatch ? '健康探活未连续通过' : '版本握手不一致' };
}

module.exports = { requestLocal, probeHost, versionMatches, verifyRelease };
