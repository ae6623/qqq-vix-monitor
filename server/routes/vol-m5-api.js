'use strict';

/* 波动率与 M5 接口（原样搬移自 server.js）：/api/fear-greed、/api/vol/*、/api/state。 */

const { fetchFearGreed, RATING_CN } = require('../../lib/fear-greed');
const { readAlerts: volReadAlerts } = require('../../lib/vol-alerts');
const { getRallyDriver } = require('../../lib/rally-driver');
const { getStrategyLab } = require('../../lib/strategy-lab');
const { getChandong, getChandongScan, getChandongBreadth } = require('../../lib/chandong');
const { applyMarketBreadth } = require('../../lib/chandong-engine');
const { buildRetreatRadar } = require('../../lib/strategies/retreat-radar');
const { getRetailSentiment } = require('../../lib/retail-sentiment');
const apiCache = require('../../lib/api-cache');
const { send } = require('../middleware');

function createVolM5Routes(ctx) {
  const { getState } = ctx;
  const { getVolState, getFearGreed, getOverlay, volStateJson } = apiCache;

  async function handleVolM5(req, res, url) {
    if (url.pathname === '/api/fear-greed') {
      try {
        const fg = await getFearGreed({ force: url.searchParams.get('refresh') === '1' });
        return send(res, 200, JSON.stringify({ ...fg, ratingCn: RATING_CN[fg.rating] || fg.rating }));
      } catch (e) {
        // 拿不到就返回 200 + available:false，避免前端控制台刷 500
        return send(res, 200, JSON.stringify({ available: false, error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/vol/state') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        if (!force) {
          // 快路径：内存命中直接吐字符串，不再拼装/序列化
          const raw = volStateJson();
          if (raw) {
            send(res, 200, raw);
            return;
          }
        }
        const snap = await getVolState({ force });
        const fg = await getFearGreed().catch(() => null);
        return send(res, 200, JSON.stringify({ ...snap, fearGreed: fg ? { ...fg, ratingCn: RATING_CN[fg.rating] || fg.rating } : null }));
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e) }));
      }
    }

    if (url.pathname === '/api/vol/overlay') {
      try {
        const days = Math.min(400, Math.max(30, Number(url.searchParams.get('days')) || 180));
        const out = await getOverlay(days, { force: url.searchParams.get('refresh') === '1' });
        return send(res, 200, JSON.stringify(out));
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
      }
    }

    if (url.pathname === '/api/vol/alerts') {
      const limit = Number(url.searchParams.get('limit')) || 30;
      return send(res, 200, JSON.stringify({ alerts: volReadAlerts(limit) }));
    }

    if (url.pathname === '/api/rally-driver') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getRallyDriver({ force });
        return send(res, 200, JSON.stringify(out));
      } catch (e) {
        const error = String((e && e.message) || e || 'unknown').replace(/\s+/g, ' ').slice(0, 160);
        return send(res, 200, JSON.stringify({ available: false, stale: true, error }));
      }
    }

    if (url.pathname === '/api/strategy-lab') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const out = await getStrategyLab({ force });
        return send(res, 200, JSON.stringify(out));
      } catch (e) {
        const error = String((e && e.message) || e || 'unknown').replace(/\s+/g, ' ').slice(0, 160);
        return send(res, 200, JSON.stringify({ available: false, stale: true, error }));
      }
    }

    if (url.pathname === '/api/chandong') {
      try {
        const symbol = url.searchParams.get('symbol') || 'QQQ';
        const force = url.searchParams.get('refresh') === '1' || url.searchParams.get('force') === '1';
        const [out, breadth] = await Promise.all([
          getChandong({ symbol, force }),
          getChandongBreadth({ force, allowStale: !force }).catch((err) => {
            const error = String((err && err.message) || err || 'unknown').replace(/\s+/g, ' ').slice(0, 160);
            return { available: false, stale: true, error };
          }),
        ]);
        const applied = out && out.available !== false ? applyMarketBreadth(out, breadth) : out;
        return send(res, 200, JSON.stringify({ ...applied, marketBreadth: breadth }));
      } catch (e) {
        const error = String((e && e.message) || e || 'unknown').replace(/\s+/g, ' ').slice(0, 160);
        return send(res, 200, JSON.stringify({ available: false, stale: true, error }));
      }
    }

    if (url.pathname === '/api/chandong/scan') {
      try {
        const symbols = url.searchParams.get('symbols') || '';
        const force = url.searchParams.get('refresh') === '1' || url.searchParams.get('force') === '1';
        const out = await getChandongScan({ symbols, force });
        return send(res, 200, JSON.stringify(out));
      } catch (e) {
        const error = String((e && e.message) || e || 'unknown').replace(/\s+/g, ' ').slice(0, 160);
        return send(res, 200, JSON.stringify({ available: false, stale: true, rows: [], error }));
      }
    }

    if (url.pathname === '/api/retreat-radar') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const userConfig = {};
        if (url.searchParams.has('margin')) userConfig.marginRatioPct = url.searchParams.get('margin');
        if (url.searchParams.has('leverage')) userConfig.leverageX = url.searchParams.get('leverage');
        // 境内直连东财股吧 30m SWR 缓存 + CNN Fear&Greed（若旧缓存缺 putCall 则后台/强制补齐）
        const [retail, fgNow] = await Promise.all([
          getRetailSentiment({ force }).catch(() => null),
          getFearGreed({ force }).catch(() => null),
        ]);
        let fgFinal = fgNow;
        if (fgNow && !fgNow.putCall && !force) {
          fgFinal = await getFearGreed({ force: true }).catch(() => fgNow);
        }
        const out = buildRetreatRadar({
          userConfig,
          sources: {
            retail: retail || undefined,
            fg: fgFinal || undefined,
          },
        });
        return send(res, 200, JSON.stringify(out));
      } catch (e) {
        const error = String((e && e.message) || e || 'unknown').replace(/\s+/g, ' ').slice(0, 160);
        return send(res, 200, JSON.stringify({ available: false, stale: true, error }));
      }
    }

    if (url.pathname === '/api/state') {
      const force = url.searchParams.get('refresh') === '1';
      try {
        const state = await getState(force);
        return send(res, 200, JSON.stringify(state));
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: String(e) }));
      }
    }

    return false;
  }

  return { handleVolM5 };
}

module.exports = { createVolM5Routes };
