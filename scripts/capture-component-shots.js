'use strict';

/**
 * 组件库真实截图采集脚本（开发/维护用，不参与运行时，不引入 package.json 依赖）。
 * 用法：node scripts/capture-component-shots.js [--base=http://127.0.0.1:8787] [--out=public/component-library] [--only=name1,name2]
 * 依赖本机全局 Playwright 与 Chrome；输出视口或元素 JPEG，由 lib/component-library.js 引用。
 * 约定：reducedMotion 关闭预判引导自动滚动；等待数据就绪并展开目标所在折叠层级后再截图。
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function loadPlaywright() {
  const candidates = [];
  if (process.env.PLAYWRIGHT_PATH) candidates.push(process.env.PLAYWRIGHT_PATH);
  candidates.push('playwright');
  try {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    candidates.push(path.join(globalRoot, '@playwright/cli/node_modules/playwright'));
    candidates.push(path.join(globalRoot, 'playwright'));
  } catch (e) { /* ignore */ }
  candidates.push('C:/Users/ROG/AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/playwright');
  for (const c of candidates) {
    try {
      const m = require(c);
      if (m && m.chromium) return m;
    } catch (e) { /* try next */ }
  }
  throw new Error('未找到 Playwright：请全局安装或设置 PLAYWRIGHT_PATH');
}

const args = process.argv.slice(2);
const getArg = (name, def) => {
  const hit = args.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : def;
};
const BASE = getArg('base', 'http://127.0.0.1:8787').replace(/\/+$/, '');
const OUT = path.resolve(getArg('out', path.join(__dirname, '..', 'public', 'component-library')));
const ONLY = getArg('only', '').split(',').map((s) => s.trim()).filter(Boolean);
const VIEWPORT = { width: 1440, height: 900 };
const WIDE_VIEWPORT = { width: 720, height: 900 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const forecastReady = () => !!document.querySelector('#etfForecastMain .sfc-node-fold') && !document.querySelector('#etfForecastMain .sfc-loading');

const SHOTS = [
  {
    name: 'site-header', url: '/etf?theme=default', type: 'top', height: 640, wait: 1700,
    ready: forecastReady,
  },
  {
    name: 'pin-banner', url: '/etf?theme=default', type: 'element', selector: '#globalPinBanner',
    viewport: WIDE_VIEWPORT, wait: 1600,
    ready: () => {
      const el = document.querySelector('#globalPinBanner');
      return !!el && el.innerText.trim().length > 10;
    },
  },
  {
    name: 'page-rail', url: '/etf?theme=default', type: 'rail', selector: '#pageRail', wait: 1400,
    ready: () => !!document.querySelector('#pageRail a'),
  },
  {
    name: 'site-footer', url: '/etf?theme=default', type: 'element', selector: '#tcFooter',
    viewport: WIDE_VIEWPORT, wait: 1800,
    ready: () => !!document.querySelector('#footComponentLibrary') && !!document.querySelector('#tcFooter'),
  },
  {
    name: 'site-settings', url: '/etf?theme=default', type: 'element', selector: '#cfgModal', wait: 1400,
    before: async (page) => { await page.click('#cfgBtn'); await sleep(500); },
  },
  {
    name: 'site-notice', url: '/etf?theme=default', type: 'element', selector: '#siteNoticeModal .sn-dialog', wait: 1200,
    beforeGoto: async (page) => {
      await page.route('**/api/site-notice', (route) => route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({
          text: '看板正在例行维护升级，部分数据可能短暂延迟。\n请稍后刷新页面，或查看部署进度说明。',
          url: 'https://example.com/deploy-status',
          enabled: true,
        }),
      }));
    },
    ready: () => {
      const el = document.querySelector('#siteNoticeModal');
      return !!el && !el.hidden && !!el.querySelector('.sn-ok');
    },
  },
  {
    name: 'strategy-guide', url: '/etf?theme=default', type: 'element', selector: '#strategyGuideModal .sg-dialog', wait: 1400,
    before: async (page) => {
      await page.click('#footStrategyGuide');
      await page.waitForSelector('#strategyGuideModal.is-open .sg-card', { timeout: 8000 }).catch(() => {});
      await sleep(600);
    },
  },
  {
    name: 'fold-node', url: '/etf?theme=default', type: 'viewport', selector: '#etfVerdictCard',
    keepClosed: true, wait: 1600, ready: forecastReady,
  },
  {
    name: 'site-forecast', url: '/etf?theme=default', type: 'viewport', selector: '#etfForecastModule',
    wait: 900, ready: forecastReady,
  },
  {
    name: 'etf-diff', url: '/etf?theme=default', type: 'viewport', selector: '#etfDiffCard',
    waitFor: '#etfDiffCard', wait: 1000,
  },
  {
    name: 'etf-review', url: '/etf?theme=default', type: 'viewport', selector: '#etfReviewFold',
    waitFor: '#etfReviewFold', wait: 900,
  },
  {
    name: 'qqq-top3-strategy', url: '/etf?theme=default', type: 'viewport', selector: '#qqqTop3StrategyBox',
    wait: 1000, ready: () => !!document.querySelector('#qqqTop3StrategyBox .q3s-top'),
  },
  {
    name: 'etf-midterm', url: '/etf?theme=default', type: 'viewport', selector: '#etfMidtermBox',
    wait: 900, ready: () => !!document.querySelector('#etfMidtermBox #etfMidtermContent'),
  },
  {
    name: 'etf-peers', url: '/etf?theme=default', type: 'viewport', selector: '#etfPeersModule',
    wait: 1200,
    openInner: '#etfPeersModule details.etp-fold',
    ready: () => {
      const el = document.querySelector('#etfPeersModule');
      return !!el && !!el.querySelector('.etp-head') && !el.querySelector('.etp-loading');
    },
  },
  {
    name: 'site-chart', url: '/vol', type: 'viewport', selector: '#fngHero', wait: 1600,
    ready: () => {
      const el = document.querySelector('#fngHero');
      return !!el && el.innerText.trim().length > 20;
    },
  },
  {
    name: 'market-panels', url: '/leading', type: 'viewport', selector: '#leadStyle', wait: 1000,
    ready: () => !!document.querySelector('#leadStyle #instFactorTable tr.liq-row'),
  },
  {
    name: 'cftc-speculative', url: '/flows', type: 'viewport', selector: '#cftcSpeculative', wait: 1000,
    ready: () => !!document.querySelector('#cftcSpecRoot .cs-root .cs-card'),
  },
  {
    name: 'chandong-signal', url: '/m5', type: 'viewport', selector: '#m5ChandongSignal',
    wait: 1000,
    ready: () => !!document.querySelector('#m5ChandongSignalBody .cd-root:not(.is-loading) .cd-kpis'),
  },
  {
    name: 'strategy-lab', url: '/m5', type: 'viewport', selector: '#m5StrategyLab', wait: 1000,
    ready: () => {
      const body = document.querySelector('#m5StrategyLabBody');
      return !!body && !!body.querySelector('.sl-root') && !/加载中/.test(body.innerText || '');
    },
  },
  {
    name: 'rally-driver', url: '/m5', type: 'viewport', selector: '#m5RallyDriver', wait: 1000,
    ready: () => {
      const body = document.querySelector('#m5RallyDriverBody');
      return !!body && !!body.querySelector('.rd-root .rd-cards') && !/加载中/.test(body.innerText || '');
    },
  },
  {
    name: 'theme-chrome', url: '/etf/cyberhud', type: 'top', height: 640, wait: 2200, theme: 'pack',
  },
];

async function resetTop(page) {
  await page.evaluate(() => {
    try { document.documentElement.style.scrollBehavior = 'auto'; } catch (e) { /* ignore */ }
    window.scrollTo(0, 0);
  });
  await sleep(400);
}

async function openFor(page, selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return;
    const list = [];
    if (el.tagName === 'DETAILS') list.push(el);
    let p = el.parentElement;
    while (p) {
      if (p.tagName === 'DETAILS') list.push(p);
      p = p.parentElement;
    }
    list.reverse();
    for (const det of list) {
      if (!det.open) {
        det.open = true;
        try { det.dispatchEvent(new Event('toggle', { bubbles: true })); } catch (e) { /* ignore */ }
      }
      try { document.dispatchEvent(new CustomEvent('site:foldopen', { detail: { details: det } })); } catch (e) { /* ignore */ }
    }
  }, selector);
  await sleep(450);
}

async function scrollToTarget(page, selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return;
    try { document.documentElement.style.scrollBehavior = 'auto'; } catch (e) { /* ignore */ }
    const prev = parseFloat(getComputedStyle(document.body).paddingBottom) || 0;
    if (prev < 600) document.body.style.paddingBottom = (prev + 600) + 'px';
    const y = el.getBoundingClientRect().top + window.scrollY - 10;
    window.scrollTo(0, Math.max(0, y));
  }, selector);
  await sleep(450);
}

(async () => {
  const { chromium } = loadPlaywright();
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const failed = [];
  const shots = ONLY.length ? SHOTS.filter((s) => ONLY.includes(s.name)) : SHOTS;
  if (!shots.length) {
    console.error('[capture] --only 未命中任何截图：' + ONLY.join(','));
    process.exit(1);
  }
  for (const shot of shots) {
    const vp = shot.viewport || VIEWPORT;
    const context = await browser.newContext({
      viewport: vp,
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    if (shot.theme !== 'pack') {
      await context.addInitScript(() => { try { localStorage.setItem('__dashboard_theme', 'default'); } catch (e) { /* ignore */ } });
    }
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e && e.message ? e.message : e)));
    try {
      if (shot.beforeGoto) await shot.beforeGoto(page);
      await page.goto(BASE + shot.url, { waitUntil: 'load', timeout: 45000 });
      if (shot.waitFor) await page.waitForSelector(shot.waitFor, { timeout: 15000 });
      if (shot.ready) await page.waitForFunction(shot.ready, null, { timeout: 20000 });
      await sleep(shot.wait || 1200);
      if (shot.type === 'viewport' && !shot.keepClosed) await openFor(page, shot.selector);
      if (shot.openInner) await openFor(page, shot.openInner);
      if (shot.before) await shot.before(page);
      if (shot.afterWait) await sleep(shot.afterWait);

      const file = path.join(OUT, shot.name + '.jpg');
      if (shot.type === 'element') {
        const loc = page.locator(shot.selector).first();
        await loc.scrollIntoViewIfNeeded().catch(() => {});
        await sleep(300);
        await loc.screenshot({ path: file, type: 'jpeg', quality: 84 });
      } else if (shot.type === 'rail') {
        await resetTop(page);
        const box = await page.locator(shot.selector).first().boundingBox();
        if (!box) throw new Error('selector not visible: ' + shot.selector);
        const x = Math.max(0, box.x - 10);
        const y = Math.max(0, box.y - 22);
        const width = Math.min(vp.width - x, 640);
        const height = Math.min(vp.height - y, 460);
        await page.screenshot({ path: file, type: 'jpeg', quality: 84, clip: { x, y, width, height } });
      } else if (shot.type === 'top') {
        await resetTop(page);
        await page.screenshot({ path: file, type: 'jpeg', quality: 84, clip: { x: 0, y: 0, width: vp.width, height: Math.min(shot.height || 640, vp.height) } });
      } else {
        const loc = page.locator(shot.selector).first();
        const count = await loc.count();
        if (!count) throw new Error('selector not found: ' + shot.selector);
        await scrollToTarget(page, shot.selector);
        await page.screenshot({ path: file, type: 'jpeg', quality: 84 });
      }
      const st = fs.statSync(file);
      console.log(`[shot] ${shot.name}.jpg ${Math.round(st.size / 1024)}KB${errors.length ? ' errors=' + errors.join(' | ') : ''}`);
    } catch (e) {
      failed.push(`${shot.name}: ${e && e.message ? e.message : e}`);
      console.error(`[fail] ${shot.name}: ${e && e.message ? e.message : e}`);
    }
    await context.close();
  }
  await browser.close();
  if (failed.length) {
    console.error(`[capture] ${failed.length} failed`);
    process.exit(1);
  }
  console.log(`[capture] done ${shots.length} shots -> ${OUT}`);
})();
