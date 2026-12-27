'use strict';

/* 市场数据域接口（原样搬移自 server.js）：流动性/CTA/先行/大宗/美联储/机构/回购/ETF/中期选举/离火。
 * 每个接口的 force、缓存 key 指纹、错误体与响应头口径保持 100% 不变。 */

const { getLiquidity } = require('../../lib/liquidity');
const { getCta } = require('../../lib/cta');
const { getLeading } = require('../../lib/leading');
const { getCommodities } = require('../../lib/commodities');
const { getFed } = require('../../lib/fed');
const { getInstitutional } = require('../../lib/institutional');
const { getBuybacks } = require('../../lib/buybacks');
const { getCftcSpeculative, SCOPE: CFTC_SPEC_SCOPE } = require('../../lib/cftc-speculative');
const { getEtf } = require('../../lib/etf');
const { getEtfMidterm } = require('../../lib/etf-midterm');
const { getQqqTop3Strategy } = require('../../lib/qqq-top3-strategy');
const { getKlineAnalog, getEtfAnalog } = require('../../lib/kline-analog');
const { getPremiumAnalog } = require('../../lib/premium-analog');
const KA_CFG = require('../../lib/strategies/kline-analog.config');
const { getLihuo } = require('../../lib/lihuo');
const { send } = require('../middleware');

let liqJson = { key: '', body: '' };
let ctaJson = { key: '', body: '' };
let leadingJson = { key: '', body: '' };
let commJson = { key: '', body: '' };
let fedJson = { key: '', body: '' };
let instJson = { key: '', body: '' };
let buybacksJson = { key: '', body: '' };
let cftcSpecJson = { key: '', body: '' };
let etfJson = { key: '', body: '' };
let etfMidtermJson = { key: '', body: '' };
let qqqTop3Json = { key: '', body: '' };
let lihuoJson = { key: '', body: '' };

function createMarketRoutes() {
  async function handleMarket(req, res, url) {
    if (url.pathname === '/api/liquidity') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getLiquidity({ force });
        const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
        if (liqJson.key !== key) liqJson = { key, body: JSON.stringify(out) };
        return send(res, 200, liqJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/cta') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getCta({ force });
        const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
        if (ctaJson.key !== key) ctaJson = { key, body: JSON.stringify(out) };
        return send(res, 200, ctaJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/leading') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getLeading({ force });
        const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
        if (leadingJson.key !== key) leadingJson = { key, body: JSON.stringify(out) };
        return send(res, 200, leadingJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/commodities') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getCommodities({ force });
        const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
        if (commJson.key !== key) commJson = { key, body: JSON.stringify(out) };
        return send(res, 200, commJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/fed') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getFed({ force });
        const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
        if (fedJson.key !== key) fedJson = { key, body: JSON.stringify(out) };
        return send(res, 200, fedJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/institutional') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getInstitutional({ force });
        // 指纹需包含新闻译文状态，否则缓存自愈补译后 body 仍是旧的
        const newsZh = (out.news || []).reduce(
          (n, it) => n + (/[\u4e00-\u9fa5]/.test(String(it.titleZh || '')) ? 1 : 0), 0);
        const newsLen = (out.news || []).reduce(
          (n, it) => n + String(it.contentZh || '').length, 0);
        const key = `${out.generatedAt}|${out.cached}|${out.stale}|${out.newsVersion || 0}|${newsZh}|${newsLen}|${(out.errors || []).join(';')}`;
        if (instJson.key !== key) instJson = { key, body: JSON.stringify(out) };
        return send(res, 200, instJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }
    if (url.pathname === '/api/cftc-speculative') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getCftcSpeculative({ force });
        const groupSig = (out.groups || []).map((g) => `${g.id}:${(g.items || []).length}`).join(',');
        const key = `${out.updatedAt}|${out.asOf}|${out.prevDate}|${out.cached}|${out.stale}|${groupSig}|${(out.errors || []).join(';')}`;
        if (cftcSpecJson.key !== key) cftcSpecJson = { key, body: JSON.stringify(out) };
        return send(res, 200, cftcSpecJson.body);
      } catch (e) {
        const out = {
          asOf: null,
          prevDate: null,
          scope: CFTC_SPEC_SCOPE,
          stale: true,
          updatedAt: new Date().toISOString(),
          groups: [],
          items: [],
          errors: [String(e.message || e)],
        };
        return send(res, 200, JSON.stringify(out));
      }
    }
    if (url.pathname === '/api/buybacks') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getBuybacks({ force });
        const key = `${out.updatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
        if (buybacksJson.key !== key) buybacksJson = { key, body: JSON.stringify(out) };
        return send(res, 200, buybacksJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/etf') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getEtf({ force });
        const key = `${out.updatedAt}|${out.cached}|${out.stale}|${out.nasdaqEtfs?.stale ? 'p' : 'o'}|${(out.errors || []).join(';')}`;
        if (etfJson.key !== key) etfJson = { key, body: JSON.stringify(out) };
        return send(res, 200, etfJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/etf-midterm') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getEtfMidterm({ force });
        const key = `${out.updatedAt}|${out.cached}|${out.stale}|${out.asOf}|${(out.errors || []).join(';')}`;
        if (etfMidtermJson.key !== key) etfMidtermJson = { key, body: JSON.stringify(out) };
        return send(res, 200, etfMidtermJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/qqq-top3-strategy') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getQqqTop3Strategy({ force });
        const key = `${out.updatedAt}|${out.cached}|${out.stale}|${out.asOf}|${out.source}|${(out.errors || []).join(';')}`;
        if (qqqTop3Json.key !== key) qqqTop3Json = { key, body: JSON.stringify(out) };
        return send(res, 200, qqqTop3Json.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/kline-analog') {
      try {
        const symbol = url.searchParams.get('symbol') || 'QQQ';
        const freq = url.searchParams.get('freq') || '1d';
        const window = Number(url.searchParams.get('window') || 30);
        const horizon = Number(url.searchParams.get('horizon') || KA_CFG.daily.defaultHorizon);
        const force = url.searchParams.get('refresh') === '1';
        const out = await getKlineAnalog({ symbol, freq, window, horizon, force });
        return send(res, 200, JSON.stringify(out));
      } catch (e) {
        return send(res, 500, JSON.stringify({ ok: false, error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/etf/premium-analog') {
      try {
        const code = url.searchParams.get('code') || '513300';
        const window = Number(url.searchParams.get('window') || 10);
        const horizon = Number(url.searchParams.get('horizon') || 5);
        const force = url.searchParams.get('refresh') === '1';
        const out = await getPremiumAnalog({ code, window, horizon, force });
        return send(res, 200, JSON.stringify(out));
      } catch (e) {
        return send(res, 500, JSON.stringify({ ok: false, error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/etf/analog') {
      try {
        const code = url.searchParams.get('code') || '513300';
        const mode = url.searchParams.get('mode') || 'daily';
        const freq = url.searchParams.get('freq') || '1d';
        const window = Number(url.searchParams.get('window') || 30);
        const horizon = Number(url.searchParams.get('horizon') || KA_CFG.daily.defaultHorizon);
        const withPremium = url.searchParams.get('withPremium') === '1';
        const force = url.searchParams.get('refresh') === '1';
        const out = await getEtfAnalog({ code, mode, freq, window, horizon, withPremium, force });
        return send(res, 200, JSON.stringify(out));
      } catch (e) {
        return send(res, 500, JSON.stringify({ ok: false, error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/lihuo') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getLihuo({ force });
        const key = `${out.updatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
        if (lihuoJson.key !== key) lihuoJson = { key, body: JSON.stringify(out) };
        return send(res, 200, lihuoJson.body);
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    return false;
  }

  return { handleMarket };
}

module.exports = { createMarketRoutes };
