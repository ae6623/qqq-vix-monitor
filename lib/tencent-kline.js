'use strict';

// 腾讯日 K 共享采集：核心 ETF 与全市场对比共用同一条串行队列，
// 避免并发触发腾讯 HTML 拦截页（串行 300ms 间隔 + 单只失败退避重试一次）。

const { curlGet } = require('./liquidity');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

/** 东财 secid → 腾讯代码：1.513100 → sh513100，0.159509 → sz159509 */
function tencentCode(secid) {
  const [market, code] = String(secid).split('.');
  return (market === '1' ? 'sh' : 'sz') + code;
}

async function fetchText(url, referer) {
  const text = await curlGet(url, {
    timeout: 12,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: referer },
  });
  // 腾讯偶发返回 HTML 拦截/验证页，报错里不能带整页 HTML
  if (/^\s*</.test(text)) throw new Error('返回 HTML 拦截页');
  return text;
}

let tcChain = Promise.resolve();
function tencentSerial(fn) {
  const run = tcChain
    .then(() => new Promise((r) => setTimeout(r, 300)))
    .then(fn);
  tcChain = run.catch(() => {});
  return run;
}

function parseTencentKline(text, sym) {
  const j = JSON.parse(text);
  const arr = j?.data?.[sym]?.qfqday || j?.data?.[sym]?.day || [];
  if (!Array.isArray(arr) || !arr.length) throw new Error(`腾讯K线无数据(${sym})`);
  // newfqkline 行格式：[date, open, close, high, low, volLots, {}, turnoverRate(%), amount(万元), ...]
  // 旧格式只有前 6 列，缺失列降级为 null，由上游派生逻辑做空值保护
  return arr.map((r) => {
    const volLots = Number(r[5]);
    const trRaw = Number(r[7]);
    const amtRaw = Number(r[8]);
    const turnoverRate = Number.isFinite(trRaw) && trRaw > 0 ? trRaw : null;
    const amtYi = Number.isFinite(amtRaw) && amtRaw > 0 ? amtRaw / 1e4 : null;
    const sharesYi = turnoverRate != null && volLots > 0
      ? (volLots * 100) / (turnoverRate / 100) / 1e8
      : null;
    return {
      d: r[0],
      open: Number(r[1]),
      v: Number(r[2]),
      high: Number(r[3]),
      low: Number(r[4]),
      volLots,
      amtYi,
      turnoverRate,
      sharesYi,
    };
  }).filter((x) => x.d && Number.isFinite(x.v));
}

async function fetchTencentKline(secid, limit = 320) {
  const sym = tencentCode(secid);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await tencentSerial(async () => {
        const text = await fetchText(
          `https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=${sym},day,,,${limit},qfq`,
          'https://gu.qq.com/',
        );
        return parseTencentKline(text, sym);
      });
    } catch (e) {
      lastErr = e;
      if (attempt < 1) await new Promise((r) => setTimeout(r, 700));
    }
  }
  throw lastErr;
}

module.exports = { tencentCode, fetchTencentKline };
