'use strict';

/* 页面、旧路由 302、主题页、/data/public_*.json 桥接与静态资源兜底（原样搬移自 server.js）。 */

const path = require('path');
const { getPackFeedsJson } = require('../../lib/etf-pack-feed');
const { etagOf, send, sendCompressed, pickEncoding, serveFile } = require('../middleware');
const { PAGE_SHELL, THEMED_SHELL, getAssetBundle, renderPage, renderThemedPage } = require('../html-shell');

function serveHtmlString(req, res, html) {
  const etag = etagOf(html);
  const inm = req && req.headers ? req.headers['if-none-match'] : '';
  if (inm && String(inm).split(',').map((x) => x.trim()).includes(etag)) {
    res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' });
    return res.end();
  }
  return sendCompressed(req, res, 200, html, 'text/html; charset=utf-8', { ETag: etag, 'Cache-Control': 'no-cache' });
}

function serveShellPage(req, res, page) {
  let html;
  try {
    html = renderPage(page);
  } catch (e) {
    return send(res, 404, 'not found', 'text/plain');
  }
  return serveHtmlString(req, res, html);
}

function serveThemedPage(req, res, file) {
  let html;
  try {
    html = renderThemedPage(file);
  } catch (e) {
    return send(res, 404, 'not found', 'text/plain');
  }
  return serveHtmlString(req, res, html);
}

// 线上网关会剥离 302 Location 中的 sharecode，站内路由跳转改由浏览器保留 query/hash 后再跳。
function sendClientRedirect(res, targetPath, targetHash) {
  const hash = targetHash || '';
  const dest = JSON.stringify(targetPath) + ' + location.search + ' + JSON.stringify(hash) + (hash ? '' : ' + location.hash');
  const html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="robots" content="noindex"><title>跳转中…</title></head><body>'
    + `<script>location.replace(${dest});</script>`
    + `<noscript><a href="${targetPath}${hash}">继续访问</a></noscript>`
    + '</body></html>';
  return send(res, 200, html, 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
}

function createPagesRoutes(ctx) {
  const { PUBLIC_DIR } = ctx;

  async function handlePages(req, res, url) {
    if (url.pathname.startsWith('/assets/bundle/')) {
      const name = url.pathname.slice('/assets/bundle/'.length);
      const bundle = getAssetBundle(name);
      if (!bundle) return send(res, 404, 'not found', 'text/plain');
      const inm = req && req.headers ? req.headers['if-none-match'] : '';
      const cacheControl = url.searchParams.get('v') === bundle.hash
        ? 'public, max-age=31536000, immutable'
        : 'no-cache';
      if (inm && String(inm).split(',').map((x) => x.trim()).includes(bundle.etag)) {
        res.writeHead(304, { ETag: bundle.etag, 'Cache-Control': cacheControl, Vary: 'Accept-Encoding' });
        return res.end();
      }
      const enc = pickEncoding(req);
      const body = enc === 'br' ? bundle.br : enc === 'gzip' ? bundle.gzip : bundle.raw;
      const headers = {
        'Content-Type': bundle.type,
        'Cache-Control': cacheControl,
        ETag: bundle.etag,
        Vary: 'Accept-Encoding',
        'Content-Length': body.length,
      };
      if (enc) headers['Content-Encoding'] = enc;
      res.writeHead(200, headers);
      return res.end(body);
    }

    if (url.pathname === '/') {
      return sendClientRedirect(res, '/etf', '');
    }

    if (url.pathname === '/vol' || url.pathname === '/vol/') {
      return sendClientRedirect(res, '/m5', '#volVerdictCard');
    }

    if (url.pathname === '/api' || url.pathname === '/api/') {
      return serveShellPage(req, res, 'api.html');
    }

    if (url.pathname === '/m5' || url.pathname === '/m5/') {
      return serveShellPage(req, res, 'index.html');
    }

    if (url.pathname === '/liquidity' || url.pathname === '/liquidity/') {
      return serveShellPage(req, res, 'liquidity.html');
    }

    if (url.pathname === '/flows' || url.pathname === '/flows/') {
      return sendClientRedirect(res, '/liquidity', '#ctaVerdict');
    }

    // 旧 Tab 路由兼容：客户端跳转保留 query，并落到新 Tab 对应折叠节点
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
      const [targetPath, targetHash = ''] = LEGACY_TAB_REDIRECTS[url.pathname].split('#');
      return sendClientRedirect(res, targetPath, targetHash ? '#' + targetHash : '');
    }

    if (url.pathname === '/leading' || url.pathname === '/leading/') {
      return sendClientRedirect(res, '/m5', '#leadVerdict');
    }

    if (url.pathname === '/commodities' || url.pathname === '/commodities/') {
      return sendClientRedirect(res, '/liquidity', '#commVerdict');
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
      return serveThemedPage(req, res, ETF_THEME_PAGES[url.pathname]);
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

    if (url.pathname === '/factory' || url.pathname === '/factory/') {
      return serveShellPage(req, res, 'factory.html');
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
