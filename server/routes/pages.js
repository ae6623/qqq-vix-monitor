'use strict';

/* 页面、旧路由 302、主题页、/data/public_*.json 桥接与静态资源兜底（原样搬移自 server.js）。 */

const path = require('path');
const { getPackFeedsJson } = require('../../lib/etf-pack-feed');
const { etagOf, send, serveFile } = require('../middleware');
const { PAGE_SHELL, renderPage } = require('../html-shell');

function serveShellPage(req, res, page) {
  let html;
  try {
    html = renderPage(page);
  } catch (e) {
    return send(res, 404, 'not found', 'text/plain');
  }
  const etag = etagOf(html);
  const inm = req && req.headers ? req.headers['if-none-match'] : '';
  if (inm && String(inm).split(',').map((x) => x.trim()).includes(etag)) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' });
    return res.end();
  }
  return send(res, 200, html, 'text/html; charset=utf-8', { ETag: etag, 'Cache-Control': 'no-cache' });
}

function createPagesRoutes(ctx) {
  const { PUBLIC_DIR } = ctx;

  async function handlePages(req, res, url) {
    if (url.pathname === '/') {
      res.writeHead(302, { Location: '/etf' + (url.search || ''), 'Cache-Control': 'no-store' });
      return res.end();
    }

    if (url.pathname === '/vol' || url.pathname === '/vol/') {
      return serveShellPage(req, res, 'vol.html');
    }

    if (url.pathname === '/m5' || url.pathname === '/m5/') {
      return serveShellPage(req, res, 'index.html');
    }

    if (url.pathname === '/liquidity' || url.pathname === '/liquidity/') {
      return serveShellPage(req, res, 'liquidity.html');
    }

    if (url.pathname === '/flows' || url.pathname === '/flows/') {
      return serveShellPage(req, res, 'flows.html');
    }

    // 旧 Tab 路由兼容：保留 query，跳到新 Tab 对应折叠节点
    const LEGACY_TAB_REDIRECTS = {
      '/cta': '/flows',
      '/cta/': '/flows',
      '/institutional': '/flows#cftc',
      '/institutional/': '/flows#cftc',
      '/fed': '/liquidity#fed',
      '/fed/': '/liquidity#fed',
      '/buybacks': '/liquidity#buybacks',
      '/buybacks/': '/liquidity#buybacks',
    };
    if (LEGACY_TAB_REDIRECTS[url.pathname]) {
      res.writeHead(302, { Location: LEGACY_TAB_REDIRECTS[url.pathname] + (url.search || ''), 'Cache-Control': 'no-store' });
      return res.end();
    }

    if (url.pathname === '/leading' || url.pathname === '/leading/') {
      return serveShellPage(req, res, 'leading.html');
    }

    if (url.pathname === '/commodities' || url.pathname === '/commodities/') {
      return serveShellPage(req, res, 'commodities.html');
    }

    if (url.pathname === '/etf' || url.pathname === '/etf/') {
      return serveShellPage(req, res, 'etf.html');
    }

    const ETF_THEME_PAGES = {
      '/etf/editorial': 'v1-editorial.html',
      '/etf/terminal': 'v2-terminal.html',
      '/etf/briefing': 'v3-briefing.html',
      '/etf/tqqq': 'v4-tqqq.html',
      '/etf/cyberhud': 'v5-cyberhud.html',
    };
    if (ETF_THEME_PAGES[url.pathname]) {
      return serveFile(req, res, path.join(PUBLIC_DIR, 'etf-themed', ETF_THEME_PAGES[url.pathname]));
    }

    if (url.pathname === '/data/public_etf.json'
      || url.pathname === '/data/public_vol.json'
      || url.pathname === '/data/public_m5.json') {
      const feeds = getPackFeedsJson();
      if (!feeds) return send(res, 404, JSON.stringify({ error: 'etf cache not ready' }));
      const which = url.pathname.endsWith('public_etf.json') ? 'etf'
        : url.pathname.endsWith('public_vol.json') ? 'vol' : 'm5';
      const etag = etagOf(`${feeds.key}|${which}|${feeds[which].length}`);
      const inm = req.headers['if-none-match'] || '';
      if (inm && String(inm).split(',').map((x) => x.trim()).includes(etag)) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' });
        return res.end();
      }
      return send(res, 200, feeds[which], 'application/json; charset=utf-8', { ETag: etag, 'Cache-Control': 'no-cache' });
    }

    if (url.pathname === '/lihuo' || url.pathname === '/lihuo/') {
      return serveShellPage(req, res, 'lihuo.html');
    }

    if (url.pathname === '/ashare' || url.pathname === '/ashare/') {
      return serveShellPage(req, res, 'ashare.html');
    }

    let pathname = decodeURIComponent(url.pathname);
    const filePath = path.join(PUBLIC_DIR, pathname);
    if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
      return send(res, 403, 'forbidden', 'text/plain');
    }
    return serveFile(req, res, filePath);
  }

  return { handlePages };
}

module.exports = { createPagesRoutes };
