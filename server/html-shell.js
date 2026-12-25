'use strict';

/* 旧页 HTML 壳层注入：按页面清单在返回 HTML 时注入统一的公共 <link>/<script>，
 * 页面 HTML 只保留 <!-- SHELL:HEAD --> / <!-- SHELL:SCRIPTS --> 占位与页面私有资源。
 * 输出与迁移前手写标签逐项一致（顺序、路径、async 属性），不改变页面 DOM 结构与脚本时序。
 */

const path = require('path');
const fs = require('fs');

const ANALYTICS_CDN = '<script async src="https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-analytics@latest/lib/analytics.global.js"></script>';

const BASE_CSS = ['styles/layers.css', 'styles/tokens.css', 'styles.css', 'components.css', 'ui-chart.css', 'pin-banner.css', 'page-rail.css'];
const THEME_CSS = ['themes.css', 'site-header.css', 'site-settings.css', 'site-footer.css', 'site-fold.css', 'strategy-guide.css'];
const ETF_CSS = ['etf-peers.css'];
const BASE_JS = ['core/app-runtime.js', 'core/dom-utils.js', 'core/api-client.js', 'chart-zoom.js', 'ui-kit.js', 'site-query.js', 'site-config.js', 'site-header.js', 'site-settings.js', 'site-footer.js',
  'site-analytics.js', 'pin-banner.js', 'page-rail.js', 'nav.js', 'etf-node.js', 'site-module-fold.js', 'strategy-guide.js'];

const PAGE_SHELL = {
  'etf.html': {
    etfPeers: true,
    css: ['vol.css', 'liquidity.css', 'etf.css', 'site-forecast.css'],
    postThemeCss: ['etf-diff.css', 'etf-review.css', 'qqq-top3-strategy.css', 'etf-midterm.css'],
    preJs: ['etf-pack-cache.js'],
    js: ['etf-diff.js', 'site-forecast.js', 'etf-review.js', 'modules/etf/etf-format.js', 'modules/etf/etf-render.js', 'modules/etf/etf-forecast.js', 'modules/etf/etf-kill5d.js', 'modules/etf/etf-charts.js', 'etf.js', 'modules/etf-peers/peers-utils.js', 'etf-peers.js', 'qqq-top3-strategy.js', 'etf-midterm.js'],
  },
  'index.html': {
    css: ['rally-driver.css', 'strategy-lab.css', 'chandong-signal.css', 'market-panels.css'],
    js: ['rally-driver.js', 'strategy-lab.js', 'chandong-signal.js', 'app.js'],
  },
  'vol.html': {
    css: ['vol.css', 'market-panels.css'],
    js: ['market-panels.js', 'vol.js'],
  },
  'api.html': {
    css: ['component-library.css'],
    js: ['component-library.js'],
  },
  'leading.html': {
    css: ['vol.css', 'liquidity.css', 'leading.css', 'market-panels.css'],
    js: ['market-panels.js', 'leading.js'],
  },
  'flows.html': {
    css: ['vol.css', 'liquidity.css', 'cta.css', 'market-panels.css', 'cftc-speculative.css'],
    js: ['market-panels.js', 'cta.js', 'cftc-speculative.js', 'flows.js'],
  },
  'liquidity.html': {
    css: ['vol.css', 'liquidity.css', 'fed.css', 'buybacks.css'],
    js: ['liquidity.js', 'fed.js', 'buybacks.js'],
  },
  'commodities.html': {
    css: ['vol.css', 'liquidity.css', 'commodities.css'],
    js: ['commodities.js'],
  },
  'lihuo.html': {
    css: ['vol.css', 'liquidity.css', 'lihuo.css'],
    js: ['lihuo.js'],
  },
  'ashare.html': {
    css: ['vol.css', 'ashare.css'],
    js: ['ashare.js'],
  },
};

function linkTag(href, prefix) {
  const p = prefix || '/';
  return `<link rel="stylesheet" href="${p}${href}">`;
}
function scriptTag(src, prefix) {
  const p = prefix || '/';
  return `<script src="${p}${src}"></script>`;
}

function buildHead(page) {
  const cfg = PAGE_SHELL[page];
  if (!cfg) return null;
  const prefix = cfg.prefix || '/';
  const base = BASE_CSS.map((f) => linkTag(f, prefix));
  const pageCss = cfg.css.map((f) => linkTag(f, prefix));
  const theme = THEME_CSS.concat(cfg.etfPeers ? ETF_CSS : []).map((f) => linkTag(f, prefix));
  const post = (cfg.postThemeCss || []).map((f) => linkTag(f, prefix));
  return `${base.join('\n')}\n${pageCss.join('\n')}\n${ANALYTICS_CDN}\n\n${theme.concat(post).join('\n')}`;
}

function buildScripts(page) {
  const cfg = PAGE_SHELL[page];
  if (!cfg) return null;
  const prefix = cfg.prefix || '/';
  const omit = new Set(cfg.omitJs || []);
  const list = (cfg.preJs || []).concat(BASE_JS.filter((f) => !omit.has(f)), cfg.js);
  return list.map((f) => scriptTag(f, prefix)).join('\n');
}

/* 读取旧页 HTML 并替换占位符；未命中占位符时原样返回。 */
function renderPage(page) {
  const file = path.join(__dirname, '..', 'public', page);
  let html = fs.readFileSync(file, 'utf8');
  const head = buildHead(page);
  const scripts = buildScripts(page);
  if (head && html.includes('<!-- SHELL:HEAD -->')) html = html.replace('<!-- SHELL:HEAD -->', head);
  if (scripts && html.includes('<!-- SHELL:SCRIPTS -->')) html = html.replace('<!-- SHELL:SCRIPTS -->', scripts);
  return html;
}

module.exports = { PAGE_SHELL, buildHead, buildScripts, renderPage };
