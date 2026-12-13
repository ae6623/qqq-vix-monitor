'use strict';

/**
 * 英译中：Bing 翻译（cn.bing.com）为主源。
 *
 * 为什么选它（而不是 Google / MyMemory）：
 *   - Google translate.googleapis.com 在**无代理的国内/云端环境不可达**，只有本地挂了代理才通，
 *     线上环境没有代理，直接废掉。
 *   - MyMemory 免费版按 **IP 每日配额**，云端沙箱是共享出口 IP，配额几乎天天被打满（429），
 *     返回 "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY"。
 *   - Bing 翻译（cn.bing.com/ttranslatev3）国内直连可达、无需 API Key、单次可翻 500+ 字符，
 *     令牌（IG + abusePreventionHelper）从页面抓取，1 小时内可反复复用。
 *
 * 实现要点（踩过的坑，别改）：
 *   1. **UA 必须与抓令牌时完全一致**，否则接口返回 401 且只给 {"ShowCaptcha":false}。
 *   2. 必须带 `Referer: https://cn.bing.com/translator` 和 `Origin: https://cn.bing.com`。
 *   3. 令牌失效（401 / ShowCaptcha）时**自动重取一次**，重取后仍失败才放弃。
 *   4. 一律用 Node 原生 fetch，**不走代理环境变量**，保证本地/云端行为一致。
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const HOME = 'https://cn.bing.com/translator';
const MAX_LEN = 480; // 超长文本自动截断，避免被拒

const hasZh = (s) => /[\u4e00-\u9fa5]/.test(String(s || ''));

let tokenCache = null; // { ig, key, token, at, cookie }
let tokenInflight = null;

/** 从 Bing 翻译页抓取一次性令牌 */
async function fetchToken() {
  const res = await fetch(HOME, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error('Bing 页面 HTTP ' + res.status);
  const html = await res.text();

  const ig = /IG:"([^"]+)"/.exec(html);
  const abp = /params_AbusePreventionHelper\s*=\s*\[(\d+),\s*"([^"]+)"/.exec(html);
  if (!ig || !abp) throw new Error('Bing 令牌解析失败');

  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  const cookie = cookies.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');

  return { ig: ig[1], key: abp[1], token: abp[2], at: Date.now(), cookie };
}

function getToken(force) {
  const TTL = 50 * 60 * 1000; // Bing 令牌 1 小时有效，留 10 分钟余量
  if (!force && tokenCache && Date.now() - tokenCache.at < TTL) return Promise.resolve(tokenCache);
  if (tokenInflight) return tokenInflight;
  tokenInflight = fetchToken()
    .then((t) => { tokenCache = t; return t; })
    .finally(() => { tokenInflight = null; });
  return tokenInflight;
}

/** 调一次 Bing 接口；返回中文文本或 null */
async function callBing(text, tk) {
  const body = new URLSearchParams({
    fromLang: 'auto-detect',
    to: 'zh-Hans',
    text,
    token: tk.token,
    key: tk.key,
  });
  const url = `https://cn.bing.com/ttranslatev3?isVertical=1&IG=${encodeURIComponent(tk.ig)}&IID=translator.5023.1`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      Referer: HOME,
      Origin: 'https://cn.bing.com',
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(tk.cookie ? { Cookie: tk.cookie } : {}),
    },
    body: body.toString(),
  });

  const raw = await res.text();
  if (!res.ok) return { ok: false, reason: 'HTTP ' + res.status, body: raw.slice(0, 120) };

  let json;
  try { json = JSON.parse(raw); } catch { return { ok: false, reason: 'non-json', body: raw.slice(0, 120) }; }
  if (Array.isArray(json) && json[0] && Array.isArray(json[0].translations)) {
    const out = json[0].translations.map((x) => x && x.text).filter(Boolean).join('').trim();
    if (out && hasZh(out)) return { ok: true, text: out };
    return { ok: false, reason: 'no-zh', body: out.slice(0, 120) };
  }
  // {"ShowCaptcha":false} / {"statusCode":401} 等
  return { ok: false, reason: 'api-error', body: raw.slice(0, 160) };
}

/**
 * 按句子边界切块，尽量每块不超过 MAX_LEN。
 * 保证长正文不被硬截断丢内容。
 */
function splitChunks(text) {
  if (text.length <= MAX_LEN) return [text];
  const chunks = [];
  const sentences = text.split(/(?<=[.!?。！？])\s+/);
  let buf = '';
  for (const s of sentences) {
    if (!s) continue;
    if (s.length > MAX_LEN) {
      if (buf) { chunks.push(buf); buf = ''; }
      // 超长单句只能硬切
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

/** 翻译单块（内部带一次令牌重取） */
async function translateChunk(chunk) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const tk = await getToken(attempt > 0);
      const r = await callBing(chunk, tk);
      if (r.ok) return r.text;
      if (attempt === 0) { tokenCache = null; continue; }
      return null;
    } catch {
      if (attempt === 0) { tokenCache = null; continue; }
      return null;
    }
  }
  return null;
}

/**
 * 英译中主入口。
 * @param {string} text 英文原文
 * @returns {Promise<string|null>} 中文译文；失败返回 null（调用方负责保留旧值）
 */
async function translateEnToZh(text) {
  const src = String(text || '').trim();
  if (!src) return null;
  if (hasZh(src) && !/[a-zA-Z]{20,}/.test(src)) return src; // 已是中文

  const chunks = splitChunks(src);
  // 块内并发，避免长正文串行等待
  const parts = await Promise.all(chunks.map((c) => translateChunk(c)));
  if (parts.some((p) => !p)) return null; // 任一块失败视为整体失败，保留旧译文
  const joined = parts.join(' ').trim();
  return hasZh(joined) ? joined : null;
}

module.exports = { translateEnToZh };
