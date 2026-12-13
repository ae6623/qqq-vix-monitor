'use strict';

/**
 * 英译中：百度大模型文本翻译 API。
 *
 * 选择它的原因（踩坑记录，勿改）：
 *   - Google translate.googleapis.com / translate.google.com、MyMemory、Bing ttranslatev3 等
 *     免费翻译服务，在云端沙箱（机房出口 IP）被**针对性封禁**：Google 429、Bing 401
 *     {"ShowCaptcha":false}、MyMemory 提示当日免费额度耗尽，本地因走 Clash 代理才通。
 *   - 百度翻译开放平台国内直连、不封机房 IP，按字符计费，额度可控。
 *
 * 接口要点：
 *   - POST https://fanyi-api.baidu.com/ait/api/aiTextTranslate
 *   - 鉴权：Authorization: Bearer <API Key>（API Key 方式无需 MD5 签名）
 *   - 请求体必须带 appid，否则报 54000 "appid is empty"
 *   - 单次 q 上限 6000 字符；QPS 有限制，故并发控制在 2 路
 *
 * 凭据：优先读环境变量，缺失时用内置默认值（与 lib/liquidity.js 的 FRED_API_KEY 同风格），
 *      保证部署到云端无需额外配置环境变量即可工作。
 *   BAIDU_TRANSLATE_APPID / BAIDU_TRANSLATE_KEY
 */

const APPID = process.env.BAIDU_TRANSLATE_APPID || '20190715000318058';
const API_KEY = process.env.BAIDU_TRANSLATE_KEY || 'pblz_dcf8gse3rnvhiued6kb0';

const ENDPOINT = 'https://fanyi-api.baidu.com/ait/api/aiTextTranslate';
const MAX_LEN = 1800; // 官方建议单次 ≤2000 字符，留余量
const hasZh = (s) => /[\u4e00-\u9fa5]/.test(String(s || ''));

/** 按句子边界切块，避免单次超限 */
function splitChunks(text) {
  if (text.length <= MAX_LEN) return [text];
  const chunks = [];
  const sentences = text.split(/(?<=[.!?。！？])\s+/);
  let buf = '';
  for (const s of sentences) {
    if (!s) continue;
    if (s.length > MAX_LEN) {
      if (buf) { chunks.push(buf); buf = ''; }
      for (let i = 0; i < s.length; i += MAX_LEN) chunks.push(s.slice(i, i + MAX_LEN));
      continue;
    }
    if ((buf + ' ' + s).trim().length > MAX_LEN) {
      if (buf) chunks.push(buf);
      buf = s;
    } else {
      buf = buf ? buf + ' ' + s : s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

/** 调一次接口 */
async function callBaidu(text) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + API_KEY,
    },
    body: JSON.stringify({ appid: APPID, from: 'en', to: 'zh', q: text, model_type: 'llm' }),
    signal: AbortSignal.timeout(25000),
  });

  const raw = await res.text();
  let json;
  try { json = JSON.parse(raw); } catch { return { ok: false, reason: 'non-json', body: raw.slice(0, 120) }; }

  // 成功：{ trans_result: [{ src, dst }] }
  if (Array.isArray(json.trans_result) && json.trans_result.length) {
    const out = json.trans_result.map((x) => x && x.dst).filter(Boolean).join('\n').trim();
    if (out && hasZh(out)) return { ok: true, text: out };
    return { ok: false, reason: 'no-zh', body: out.slice(0, 120) };
  }
  // 失败：{ error_code, error_msg }
  return { ok: false, code: json.error_code, reason: json.error_msg || 'api-error', body: raw.slice(0, 160) };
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
  if (!APPID || !API_KEY) { lastErr = 'missing-credentials'; return null; }

  const chunks = splitChunks(src);
  const parts = [];
  for (const c of chunks) {
    // 逐块串行，避免触发 QPS 限制
    const r = await callBaidu(c);
    if (!r.ok) {
      lastErr = `${r.code || ''} ${r.reason || ''}`.trim();
      // 频率受限 / 余额不足 / 服务未开通，直接放弃本次，保留旧中文
      return null;
    }
    parts.push(r.text);
  }
  const joined = parts.join(' ').trim();
  lastErr = null;
  return hasZh(joined) ? joined : null;
}

module.exports = { translateEnToZh, getLastError };
