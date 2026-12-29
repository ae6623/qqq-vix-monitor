'use strict';

/* 旧页 HTML 壳层注入：按页面清单在返回 HTML 时注入统一的公共 <link>/<script>，
 * 页面 HTML 只保留 <!-- SHELL:HEAD --> / <!-- SHELL:SCRIPTS --> 占位与页面私有资源。
 * 输出与迁移前手写标签逐项一致（顺序、路径、async 属性），不改变页面 DOM 结构与脚本时序。
 */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { compressBody } = require('./middleware');
const layoutRegistry = require('../lib/layout-registry');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const ANALYTICS_CDN = '<script async src="https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-analytics@latest/lib/analytics.global.js"></script>';

const BASE_CSS = ['styles/layers.css', 'styles/tokens.css', 'styles/ui-primitives.css', 'styles.css', 'components.css', 'ui-chart.css', 'pin-banner.css', 'page-rail.css'];
const THEME_CSS = ['themes.css', 'site-header.css', 'site-settings.css', 'site-notice.css', 'site-view-prefs.css', 'site-footer.css', 'site-fold.css', 'strategy-guide.css', 'site-ai-drawer.css'];
const ETF_CSS = ['etf-peers.css'];
const BASE_JS = ['core/app-runtime.js', 'core/dom-utils.js', 'core/api-client.js', 'core/ui-primitives.js', 'core/svg-chart-kit.js', 'config/page-modules.js', 'chart-zoom.js', 'ui-kit.js', 'core/chart-time-brush.js', 'site-query.js', 'site-config.js', 'site-header.js', 'site-settings.js', 'site-notice.js', 'site-view-prefs.js', 'site-footer.js',
  'site-analytics.js', 'pin-banner.js', 'page-rail.js', 'nav.js', 'etf-node.js', 'site-module-fold.js', 'strategy-guide.js', 'site-ai-drawer.js'];

const PAGE_SHELL = {
  'etf.html': {
    etfPeers: true,
    css: ['vol.css', 'liquidity.css', 'etf.css', 'site-forecast.css', 'site-hero-bs.css', 'm5-masonry.css'],
    postThemeCss: ['etf-diff.css', 'etf-review.css', 'qqq-top3-strategy.css', 'kline-analog.css', 'etf-midterm.css'],
    preJs: ['etf-pack-cache.js'],
    js: ['site-hero-bs.js', 'site-masonry.js', 'etf-diff.js', 'kline-analog.js', 'site-forecast.js', 'etf-review.js', 'modules/etf/etf-format.js', 'modules/etf/etf-render.js', 'modules/etf/etf-forecast.js', 'modules/etf/etf-kill5d.js', 'modules/etf/etf-charts.js', 'etf.js', 'modules/etf-peers/peers-utils.js', 'etf-peers.js', 'qqq-top3-strategy.js', 'etf-midterm.js'],
  },
  'index.html': {
    css: ['vol.css', 'liquidity.css', 'leading.css', 'retreat-radar.css', 'rally-driver.css', 'strategy-lab.css', 'chandong-signal.css', 'kline-analog.css', 'market-panels.css', 'site-hero-bs.css', 'm5-masonry.css'],
    js: ['site-hero-bs.js', 'm5-masonry.js', 'retreat-radar.js', 'rally-driver.js', 'strategy-lab.js', 'chandong-signal.js', 'kline-analog.js', 'market-panels.js', 'leading.js', 'vol.js', 'app.js'],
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
    js: ['market-panels.js', 'leading.js', 'vol.js'],
  },
  'flows.html': {
    css: ['vol.css', 'liquidity.css', 'cta.css', 'market-panels.css', 'cftc-speculative.css'],
    js: ['market-panels.js', 'cta.js', 'cftc-speculative.js', 'flows.js'],
  },
  'liquidity.html': {
    css: ['vol.css', 'liquidity.css', 'fed.css', 'buybacks.css', 'cta.css', 'market-panels.css', 'cftc-speculative.css', 'commodities.css', 'm5-masonry.css'],
    js: ['site-masonry.js', 'liquidity.js', 'fed.js', 'buybacks.js', 'market-panels.js', 'cta.js', 'cftc-speculative.js', 'flows.js', 'commodities.js'],
  },
  'commodities.html': {
    css: ['vol.css', 'liquidity.css', 'commodities.css'],
    js: ['commodities.js'],
  },
  'lihuo.html': {
    css: ['vol.css', 'liquidity.css', 'lihuo.css', 'm5-masonry.css'],
    js: ['site-masonry.js', 'lihuo.js'],
  },
  'ashare.html': {
    css: ['vol.css', 'ashare.css', 'm5-masonry.css'],
    js: ['site-masonry.js', 'ashare.js'],
  },
  'factory.html': {
    css: ['vol.css', 'liquidity.css', 'indicator-brain.css', 'data-lineage-graph.css', 'factory.css', 'm5-masonry.css'],
    js: [
      'site-masonry.js',
      'modules/brain/brain-shared.js',
      'modules/brain/brain-chains.js',
      'modules/brain/brain-cio.js',
      'modules/brain/brain-report.js',
      'modules/brain/brain-alerts.js',
      'indicator-brain.js',
      'data-lineage-graph.js',
      'factory-3d.js',
      'factory.js',
    ],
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

function useAssetBundle() {
  return process.env.NO_ASSET_BUNDLE !== '1';
}

const bundleCache = new Map();

function getAssetBundle(name) {
  const def = BUNDLE_DEFS[name];
  if (!def) return null;
  let mtimeSig = '';
  for (const rel of def.files) {
    const full = path.join(PUBLIC_DIR, rel);
    const st = fs.statSync(full);
    mtimeSig += `${rel}:${st.size}:${Math.floor(st.mtimeMs)}|`;
  }
  const hit = bundleCache.get(name);
  if (hit && hit.mtimeSig === mtimeSig) return hit;

  const isJs = name.endsWith('.js');
  const parts = def.files.map((rel) => {
    const content = fs.readFileSync(path.join(PUBLIC_DIR, rel), 'utf8');
    return isJs
      ? `/* === ${rel} === */\n${content}\n;`
      : `/* === ${rel} === */\n${content}\n`;
  });
  const raw = Buffer.from(parts.join('\n'), 'utf8');
  const hash = crypto.createHash('sha1').update(raw).digest('hex').slice(0, 10);
  const entry = {
    name,
    type: def.type,
    mtimeSig,
    hash,
    etag: `W/"${hash}-${raw.length.toString(16)}"`,
    raw,
    br: compressBody(raw, 'br'),
    gzip: compressBody(raw, 'gzip'),
  };
  bundleCache.set(name, entry);
  return entry;
}

function bundleLink(name, prefix) {
  const b = getAssetBundle(name);
  return `<link rel="stylesheet" href="${prefix || '/'}assets/bundle/${name}?v=${b.hash}">`;
}

function bundleScript(name, prefix) {
  const b = getAssetBundle(name);
  return `<script src="${prefix || '/'}assets/bundle/${name}?v=${b.hash}"></script>`;
}

function buildHead(page) {
  const cfg = PAGE_SHELL[page];
  if (!cfg) return null;
  const prefix = cfg.prefix || '/';
  const bundled = useAssetBundle();
  const base = bundled ? [bundleLink('core.css', prefix)] : BASE_CSS.map((f) => linkTag(f, prefix));
  const pageCss = cfg.css.map((f) => linkTag(f, prefix));
  const theme = (bundled ? [bundleLink('theme-ui.css', prefix)] : THEME_CSS.map((f) => linkTag(f, prefix)))
    .concat(cfg.etfPeers ? ETF_CSS.map((f) => linkTag(f, prefix)) : []);
  const post = (cfg.postThemeCss || []).map((f) => linkTag(f, prefix));
  return `${base.join('\n')}\n${pageCss.join('\n')}\n${ANALYTICS_CDN}\n\n${theme.concat(post).join('\n')}`;
}

function buildScripts(page) {
  const cfg = PAGE_SHELL[page];
  if (!cfg) return null;
  const prefix = cfg.prefix || '/';
  const omit = new Set(cfg.omitJs || []);
  const bundled = useAssetBundle() && omit.size === 0;
  const pre = (cfg.preJs || []).map((f) => scriptTag(f, prefix));
  const base = bundled
    ? [bundleScript('core.js', prefix)]
    : BASE_JS.filter((f) => !omit.has(f)).map((f) => scriptTag(f, prefix));
  const pageJs = cfg.js.map((f) => scriptTag(f, prefix));
  return pre.concat(base, pageJs).join('\n');
}

const THEMED_COMMON_CSS = [
  'etf-themed/pack-overrides.css',
  'styles/layers.css',
  'styles/tokens.css',
  'styles/ui-primitives.css',
  'etf-themed/theme-chrome.css',
  'site-header.css',
  'site-settings.css',
  'site-notice.css',
  'site-view-prefs.css',
  'site-footer.css',
  'strategy-guide.css',
  'site-ai-drawer.css',
  'pin-banner.css',
  'page-rail.css',
  'site-chart.css',
  'ui-chart.css',
  'site-forecast.css',
  'etf-diff.css',
  'etf-review.css',
  'qqq-top3-strategy.css',
  'kline-analog.css',
  'etf-midterm.css',
  'site-fold.css',
  'etf-peers.css',
  'site-hero-bs.css',
];

const THEMED_PRE_JS = [
  'etf-pack-cache.js',
  'core/app-runtime.js',
  'core/dom-utils.js',
  'core/api-client.js',
  'core/ui-primitives.js',
  'core/svg-chart-kit.js',
  'config/page-modules.js',
  'etf-themed/data.js',
  'etf-themed/bundled-live-data.js',
  'etf-themed/live-adapter.js',
  'chart-zoom.js',
  'site-chart.js',
  'site-query.js',
  'etf-themed/common-modules.js',
  'etf-themed/theme-sync.js',
];

const THEMED_POST_JS = [
  'site-config.js',
  'site-header.js',
  'site-settings.js',
  'site-notice.js',
  'site-view-prefs.js',
  'site-footer.js',
  'site-analytics.js',
  'pin-banner.js',
  'page-rail.js',
  'etf-themed/theme-chrome.js',
  'etf-node.js',
  'etf-diff.js',
  'kline-analog.js',
  'site-forecast.js',
  'ui-kit.js',
  'core/chart-time-brush.js',
  'etf-review.js',
  'modules/etf-peers/peers-utils.js',
  'etf-peers.js',
  'site-module-fold.js',
  'strategy-guide.js',
  'site-ai-drawer.js',
  'qqq-top3-strategy.js',
  'etf-midterm.js',
  'site-hero-bs.js',
];

const THEMED_SHELL = {
  'v1-editorial.html': { css: 'etf-themed/packs/v1-editorial.css', js: 'etf-themed/packs/v1-editorial.js' },
  'v2-terminal.html': { css: 'etf-themed/packs/v2-terminal.css', js: 'etf-themed/packs/v2-terminal.js' },
  'v3-briefing.html': { css: 'etf-themed/packs/v3-briefing.css', js: 'etf-themed/packs/v3-briefing.js' },
  'v4-tqqq.html': { css: 'etf-themed/packs/v4-tqqq.css', js: 'etf-themed/packs/v4-tqqq.js' },
  'v5-cyberhud.html': { css: 'etf-themed/packs/v5-cyberhud.css', js: 'etf-themed/packs/v5-cyberhud.js' },
};

const BUNDLE_DEFS = {
  'core.css': { type: 'text/css; charset=utf-8', files: BASE_CSS },
  'theme-ui.css': { type: 'text/css; charset=utf-8', files: THEME_CSS },
  'core.js': { type: 'application/javascript; charset=utf-8', files: BASE_JS },
  'themed-common.css': { type: 'text/css; charset=utf-8', files: THEMED_COMMON_CSS },
  'themed-post.js': { type: 'application/javascript; charset=utf-8', files: THEMED_POST_JS },
};

function buildThemedHead(file) {
  const cfg = THEMED_SHELL[file];
  if (!cfg) return null;
  if (useAssetBundle()) {
    return [linkTag(cfg.css, '/'), bundleLink('themed-common.css', '/')].join('\n');
  }
  const list = [cfg.css].concat(THEMED_COMMON_CSS);
  return list.map((f) => linkTag(f, '/')).join('\n');
}

function buildThemedScripts(file) {
  const cfg = THEMED_SHELL[file];
  if (!cfg) return null;
  if (useAssetBundle()) {
    return THEMED_PRE_JS.map((f) => scriptTag(f, '/'))
      .concat([scriptTag(cfg.js, '/'), bundleScript('themed-post.js', '/')])
      .join('\n');
  }
  const list = THEMED_PRE_JS.concat([cfg.js], THEMED_POST_JS);
  return list.map((f) => scriptTag(f, '/')).join('\n');
}

function renderThemedPage(file) {
  const full = path.join(__dirname, '..', 'public', 'etf-themed', file);
  let html = fs.readFileSync(full, 'utf8');
  const head = buildThemedHead(file);
  const scripts = buildThemedScripts(file);
  const layoutScript = layoutRegistry.getInlineScript();
  if (head && html.includes('<!-- SHELL:HEAD -->')) html = html.replace('<!-- SHELL:HEAD -->', `${head}\n${layoutScript}`);
  if (scripts && html.includes('<!-- SHELL:SCRIPTS -->')) html = html.replace('<!-- SHELL:SCRIPTS -->', scripts);
  return html;
}

/* 读取旧页 HTML 并替换占位符；未命中占位符时原样返回。 */
function renderPage(page) {
  const file = path.join(__dirname, '..', 'public', page);
  let html = fs.readFileSync(file, 'utf8');
  const head = buildHead(page);
  const scripts = buildScripts(page);
  const layoutScript = layoutRegistry.getInlineScript();
  if (head && html.includes('<!-- SHELL:HEAD -->')) html = html.replace('<!-- SHELL:HEAD -->', `${head}\n${layoutScript}`);
  if (scripts && html.includes('<!-- SHELL:SCRIPTS -->')) html = html.replace('<!-- SHELL:SCRIPTS -->', scripts);
  return html;
}

module.exports = {
  PAGE_SHELL, THEMED_SHELL, BASE_CSS, THEME_CSS, BASE_JS,
  THEMED_COMMON_CSS, THEMED_PRE_JS, THEMED_POST_JS, BUNDLE_DEFS,
  getAssetBundle,
  buildHead, buildScripts, renderPage,
  buildThemedHead, buildThemedScripts, renderThemedPage,
};
