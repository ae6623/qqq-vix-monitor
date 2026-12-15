'use strict';

/**
 * 英译中：百度翻译开放平台「通用文本翻译 API」（不是大模型翻译）。
 *
 * 踩坑记录（勿改）：
 *   - Google translate.googleapis.com / translate.google.com、MyMemory、Bing ttranslatev3
 *     在云端沙箱机房出口 IP 被针对性封禁：Google 429、Bing 401 {"ShowCaptcha":false}、
 *     MyMemory 当日额度耗尽；本地走 Clash 代理才通。
 *   - 百度「大模型文本翻译」(ait/api/aiTextTranslate) 需单独开通，未开通返回
 *     5203 "大模型文本翻译服务未开通"——本账号没开，别再切回去。
 *   - 百度「通用文本翻译」(api/trans/vip/translate) 本账号已开通，国内直连、
 *     不封机房 IP，实测可用。鉴权是 APPID + 密钥 + MD5 签名，不是 Bearer。
 *
 * 接口要点：
 *   - GET/POST https://fanyi-api.baidu.com/api/trans/vip/translate
 *   - 参数 q / from / to / appid / salt / sign
 *   - sign = MD5(appid + q + salt + 密钥)
 *   - 单次 q 上限 6000 字节；标准版 QPS=1，故全局串行队列 + 最小间隔，撞 54003 退避重试。
 *
 * 凭据：运行时从集中配置读取（设置面板 / .env / SQLite），代码中不保留默认密钥。
 *   BAIDU_TRANSLATE_APPID / BAIDU_TRANSLATE_SECRET
 */

const crypto = require('crypto');
const config = require('./config');

const ENDPOINT = 'https://fanyi-api.baidu.com/api/trans/vip/translate';
const MAX_BYTES = 5000; // 官方上限 6000 字节，留余量
const MIN_GAP_MS = 260; // 全局请求最小间隔，规避 QPS 限制

const hasZh = (s) => /[\u4e00-\u9fa5]/.test(String(s || ''));
const byteLen = (s) => Buffer.byteLength(String(s || ''), 'utf8');

/** 按句子边界切块，单块不超过 MAX_BYTES */
function splitChunks(text) {
  if (byteLen(text) <= MAX_BYTES) return [text];
  const chunks = [];
  const sentences = String(text).split(/(?<=[.!?。！？])\s+/);
  let buf = '';
  for (const sent of sentences) {
    if (!sent) continue;
    if (byteLen(sent) > MAX_BYTES) {
      if (buf) { chunks.push(buf); buf = ''; }
      let part = '';
      for (const ch of sent) {
        if (byteLen(part + ch) > MAX_BYTES) { chunks.push(part); part = ''; }
        part += ch;
      }
      if (part) chunks.push(part);
      continue;
    }
    if (byteLen(buf ? buf + ' ' + sent : sent) > MAX_BYTES) {
      if (buf) chunks.push(buf);
      buf = sent;
    } else {
      buf = buf ? buf + ' ' + sent : sent;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

/** 全局串行队列：所有请求排队，间隔至少 MIN_GAP_MS */
let queueTail = Promise.resolve();
let lastCallAt = 0;
function enqueue(fn) {
  const p = queueTail.then(async () => {
    const wait = MIN_GAP_MS - (Date.now() - lastCallAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCallAt = Date.now();
    return fn();
  });
  queueTail = p.catch(() => {});
  return p;
}

/** 调一次通用翻译接口 */
async function callOnce(text) {
  const appid = config.getConfig('BAIDU_TRANSLATE_APPID');
  const secret = config.getConfig('BAIDU_TRANSLATE_SECRET');
  const salt = String(Date.now()) + String(Math.floor(Math.random() * 100000));
  const sign = crypto.createHash('md5').update(appid + text + salt + secret).digest('hex');
  const body = new URLSearchParams({
    q: text, from: 'en', to: 'zh', appid, salt, sign,
  });
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(20000),
  });
  const raw = await res.text();
  let json;
  try { json = JSON.parse(raw); } catch { return { ok: false, reason: 'non-json', body: raw.slice(0, 120) }; }

  if (Array.isArray(json.trans_result) && json.trans_result.length) {
    const out = json.trans_result.map((x) => x && x.dst).filter(Boolean).join('\n').trim();
    if (out && hasZh(out)) return { ok: true, text: out };
    return { ok: false, reason: 'no-zh', body: out.slice(0, 120) };
  }
  return {
    ok: false,
    code: json.error_code,
    reason: json.error_msg || 'api-error',
    body: raw.slice(0, 160),
  };
}

/** 带退避的翻译调用：54003 频率受限时等待重试 */
async function callBaidu(text) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await enqueue(() => callOnce(text));
    if (r.ok) return r;
    if (String(r.code) === '54003' && attempt < 2) {
      await new Promise((res) => setTimeout(res, 1300 * (attempt + 1)));
      continue;
    }
    return r;
  }
  return { ok: false, reason: 'retry-exhausted' };
}

let lastErr = null;
function getLastError() { return lastErr; }

/**
 * 英译中主入口。
 * @param {string} text 英文原文
 * @returns {Promise<string|null>} 中文译文；失败返回 null（调用方保留旧值，绝不覆盖成英文）
 */
async function translateEnToZh(text) {
  const src = String(text || '').trim();
  if (!src) return null;
  if (hasZh(src) && !/[a-zA-Z]{20,}/.test(src)) return src; // 已是中文
  if (!config.getConfig('BAIDU_TRANSLATE_APPID') || !config.getConfig('BAIDU_TRANSLATE_SECRET')) {
    lastErr = 'missing-credentials';
    return null;
  }

  const chunks = splitChunks(src);
  const parts = [];
  for (const c of chunks) {
    const r = await callBaidu(c);
    if (!r.ok) {
      lastErr = `${r.code || ''} ${r.reason || ''}`.trim();
      return null; // 保留旧中文，不产出半截译文
    }
    parts.push(r.text);
  }
  const joined = parts.join(' ').trim();
  lastErr = null;
  return hasZh(joined) ? joined : null;
}

module.exports = { translateEnToZh, getLastError };
