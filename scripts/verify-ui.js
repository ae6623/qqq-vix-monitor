'use strict';

/**
 * 全站 UI 发布门槛回归脚本（不进入 package.json 依赖，Playwright 使用本机全局安装）。
 * 用法：
 *   node scripts/verify-ui.js
 *   node scripts/verify-ui.js --base=http://127.0.0.1:8787 --shots=tmp/shots --only=etf
 * 退出码 0 = 全部断言通过；非 0 = 有失败项（禁止提交/推送）。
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
const ONLY = getArg('only', '');
const SHOTS = getArg('shots', '');

// 顺序很重要：先访问旧页 /etf?theme=default 把 localStorage 主题置为 default，避免旧 /etf 被重定向到主题页。
const ROUTES = [
  ['/etf?theme=default', 'legacy'],
  ['/leading', 'legacy'],
  ['/vol', 'legacy'],
  ['/m5', 'legacy'],
  ['/liquidity', 'legacy'],
  ['/flows', 'legacy'],
  ['/commodities', 'legacy'],
  ['/lihuo', 'legacy'],
  ['/ashare', 'legacy'],
  ['/etf/editorial', 'theme'],
  ['/etf/terminal', 'theme'],
  ['/etf/briefing', 'theme'],
  ['/etf/tqqq', 'theme'],
  ['/etf/cyberhud', 'theme'],
];

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
];

const routes = ROUTES.filter(([r]) => !ONLY || r.includes(ONLY));
const VERSION_RE = /v\d+\.\d+\.\d+/;

async function verifyOne(browser, route, kind, vp, shotsDir) {
  const errors = [];
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    isMobile: vp.name === 'mobile',
    hasTouch: vp.name === 'mobile',
  });
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push('console: ' + msg.text()); });
  page.on('pageerror', (err) => errors.push('pageerror: ' + (err && err.message ? err.message : String(err))));
  page.on('requestfailed', (req) => errors.push('requestfailed: ' + req.url() + ' ' + ((req.failure() && req.failure().errorText) || '')));
  page.on('response', (res) => { if (res.status() >= 400) errors.push('http ' + res.status() + ': ' + res.url()); });

  const url = BASE + route;
  let info = null;
  let loadErr = '';
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    await page.waitForFunction(() => {
      const pin = document.querySelector('#globalPinBanner');
      if (!pin) return false;
      const t = pin.textContent || '';
      return t.includes('200日线') || t.includes('策略数据暂不可用');
    }, { timeout: 20000 }).catch(() => {});
    await page.waitForFunction(() => {
      const el = document.querySelector('#tcLiveText, #liveText');
      return !!(el && el.textContent && el.textContent.trim() !== '连接中');
    }, { timeout: 6000 }).catch(() => {});
    await page.waitForFunction(() => {
      const el = document.getElementById('visitCount');
      const top = document.getElementById('topTheme');
      const mod = document.getElementById('topModule');
      return !!(el && /访问次数：\d+/.test(el.textContent || '')
        && top && !/--/.test(top.textContent || '')
        && mod && !/--/.test(mod.textContent || ''));
    }, { timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(600);
    info = await page.evaluate(({ kind }) => {
      const de = document.documentElement;
      const pinAll = document.querySelectorAll('#globalPinBanner');
      const pin = pinAll[0];
      const pinStyle = pin ? getComputedStyle(pin) : null;
      const pinText = pin ? pin.querySelector('.pin-text') : null;
      const pinTrack = pinText ? pinText.querySelector(':scope > .pin-track') : null;
      const nav = document.querySelector('.tc-nav') || document.querySelector('.top-nav');
      const navLinks = nav ? Array.from(nav.querySelectorAll('a')).filter((a) => a.getClientRects().length).length : 0;
      const footer = document.querySelector('#tcFooter, footer.site-foot, .site-foot');
      const footerText = footer ? footer.textContent : '';
      const visitCountEl = document.getElementById('visitCount');
      const visitCountText = visitCountEl ? (visitCountEl.textContent || '').trim() : '';
      const topThemeEl = document.getElementById('topTheme');
      const topThemeText = topThemeEl ? (topThemeEl.textContent || '').trim() : '';
      const topModuleEl = document.getElementById('topModule');
      const topModuleText = topModuleEl ? (topModuleEl.textContent || '').trim() : '';
      const footerNoticeEl = document.getElementById('footerNotice');
      const footerNoticeText = footerNoticeEl ? (footerNoticeEl.textContent || '').trim() : '';
      const footerInner = footer ? footer.querySelector('.site-foot-inner') : null;
      const footerNoticeLast = !!(footerInner && footerInner.lastElementChild === footerNoticeEl);
      const onlineEl = visitCountEl ? visitCountEl.querySelector('.visit-online') : null;
      const onlineColor = onlineEl ? getComputedStyle(onlineEl).color : '';
      const onlineWeight = onlineEl ? getComputedStyle(onlineEl).fontWeight : '';
      const visitColor = visitCountEl ? getComputedStyle(visitCountEl).color : '';
      const themeSel = document.querySelector('#tcThemeSelect');
      const forecast = document.querySelector('#etfForecastModule');
      const legacyForecast = document.querySelector('.etf-forecast-card');
      const sfcHost = legacyForecast || forecast;
      const sfcHist = sfcHost ? sfcHost.querySelector('.sfc-history') : null;
      const sfcSummary = sfcHist ? sfcHist.querySelector('.sfc-hist-summary') : null;
      const sfcBasis = sfcHost ? sfcHost.querySelector('.sfc-basis') : null;
      const sfcChart = sfcHost ? sfcHost.querySelector('.sfc-chart') : null;
      const sfcOverflow = [sfcHost, sfcHist, sfcChart].filter(Boolean).reduce((mx, el) => Math.max(mx, el.scrollWidth - el.clientWidth), 0);
      const sfcFirst = !!(forecast && forecast.parentElement && forecast.parentElement.firstElementChild === forecast);
      const peers = document.querySelector('#etfPeersModule');
      const peerPicker = peers ? peers.querySelector('#etpChartPicker') : null;
      const peerPickSummary = peerPicker ? peerPicker.querySelector('#etpPickSummary') : null;
      const peerPickSummaryText = peerPickSummary ? (peerPickSummary.textContent || '').trim() : '';
      const peerPickInputs = peerPicker ? peerPicker.querySelectorAll('input[data-etp-pick]').length : 0;
      const peerPickChecked = peerPicker ? peerPicker.querySelectorAll('input[data-etp-pick]:checked').length : 0;
      const peerPickCores = peerPicker ? peerPicker.querySelectorAll('.etp-pick-item.core').length : 0;
      const projPicker = peers ? peers.querySelector('#etpProjPicker') : null;
      const projPickSummary = projPicker ? projPicker.querySelector('#etpProjPickSummary') : null;
      const projPickSummaryText = projPickSummary ? (projPickSummary.textContent || '').trim() : '';
      const projPickInputs = projPicker ? projPicker.querySelectorAll('input[data-etp-pick]').length : 0;
      const projPickChecked = projPicker ? projPicker.querySelectorAll('input[data-etp-pick]:checked').length : 0;
      const projPickCores = projPicker ? projPicker.querySelectorAll('.etp-pick-item.core').length : 0;
      const peerChartSvg = peers ? peers.querySelector('#etpChartBody .ui-chart-svg') : null;
      const peerChartLines = peers ? peers.querySelectorAll('#etpChartBody .ui-chart-line').length : 0;
      const peerBrush = peers ? peers.querySelector('.ui-brush') : null;
      const peerBrushStart = peerBrush && peerBrush.querySelector('.ui-brush-start') ? (peerBrush.querySelector('.ui-brush-start').textContent || '').trim() : '';
      const peerBrushEnd = peerBrush && peerBrush.querySelector('.ui-brush-end') ? (peerBrush.querySelector('.ui-brush-end').textContent || '').trim() : '';
      const peerRangeBtns = peers ? peers.querySelectorAll('#etpChartRange button[data-etp-range]').length : 0;
      const peerRangeActive = peers ? peers.querySelector('#etpChartRange button[data-etp-range].on') : null;
      const peerRangeActiveText = peerRangeActive ? (peerRangeActive.textContent || '').trim() : '';
      const peerZoomBtns = peers ? peers.querySelectorAll('[data-ui-zoom]').length : 0;
      const peerZoomVal = peers ? peers.querySelector('.ui-zoom-val') : null;
      const peerZoomValText = peerZoomVal ? (peerZoomVal.textContent || '').trim() : '';
      const peerChartSub = peers ? peers.querySelector('#etpChartSub') : null;
      const peerChartSubText = peerChartSub ? (peerChartSub.textContent || '').trim() : '';
      const peerProject = peers ? peers.querySelector('#etpProject') : null;
      const peerProjectBody = peers ? peers.querySelector('#etpProjectBody') : null;
      const peerProjectSub = peers ? peers.querySelector('#etpProjectSub') : null;
      const peerProjectSubText = peerProjectSub ? (peerProjectSub.textContent || '').trim() : '';
      const peerProjectSvg = peerProjectBody ? peerProjectBody.querySelector('.etp-proj-svg') : null;
      const peerProjectLines = peerProjectBody ? peerProjectBody.querySelectorAll('.etp-proj-line').length : 0;
      const peerProjectTrends = peers ? peers.querySelectorAll('#etpProjectTrends .etp-project-trend').length : 0;
      const peerProjectPairs = peers ? peers.querySelectorAll('#etpProjectPairs .etp-project-pair').length : 0;
      const peerProjectPairText = peers ? Array.from(peers.querySelectorAll('#etpProjectPairs .etp-project-pair')).map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim()) : [];
      const peerProjectPairLayout = peers ? Array.from(peers.querySelectorAll('#etpProjectPairs .etp-project-pair')).map((pair) => {
        const stacked = Array.from(pair.querySelectorAll('.etp-project-pair-row.stacked'));
        const forecastV = pair.querySelector('.etp-project-pair-row.stacked .v.forecast');
        const trendV = pair.querySelector('.etp-project-pair-row.stacked .v.trend');
        const tones = Array.from(pair.querySelectorAll('.v.trend .tone-up, .v.trend .tone-down, .v.trend .tone-flat'));
        return {
          stacked: stacked.length,
          stackedCol: stacked.length >= 2 && stacked.every((el) => getComputedStyle(el).flexDirection === 'column'),
          forecastLines: forecastV ? forecastV.querySelectorAll('.forecast-line').length : 0,
          trendLines: trendV ? trendV.querySelectorAll('.trend-line').length : 0,
          tones: tones.length,
          toneColors: tones.map((el) => getComputedStyle(el).color),
        };
      }) : [];
      let peerPairToneProbe = null;
      const firstTrendV = peers ? peers.querySelector('#etpProjectPairs .etp-project-pair .v.trend') : null;
      if (firstTrendV) {
        const makeProbe = (cls) => {
          const el = document.createElement('span');
          el.className = cls;
          el.style.display = 'none';
          firstTrendV.appendChild(el);
          const color = getComputedStyle(el).color;
          el.remove();
          return color;
        };
        peerPairToneProbe = { up: makeProbe('tone-up'), down: makeProbe('tone-down'), flat: makeProbe('tone-flat') };
      }
      const peerProjectMarkers = peerProjectBody ? Array.from(peerProjectBody.querySelectorAll('.etp-proj-marker')) : [];
      const peerProjectMarkerCount = peerProjectMarkers.length;
      const peerProjectMarkerLineCount = peerProjectBody ? peerProjectBody.querySelectorAll('.etp-proj-marker-line').length : 0;
      const peerProjectMarkerTexts = peerProjectMarkers.map((el) => (el.querySelector('.etp-proj-marker-text')?.textContent || '').trim());
      const peerProjectPivotInlineBad = peerProjectMarkers.filter((el) => /etp-proj-marker-(bottom|top)/.test(el.getAttribute('class') || '')).map((el) => (el.querySelector('.etp-proj-marker-text')?.textContent || '').trim()).filter((t) => !/[（(]/.test(t) || /σ/.test(t) || /后续震荡/.test(t));
      const peerProjectCrossInlineBad = peerProjectMarkers.filter((el) => /etp-proj-marker-cross/.test(el.getAttribute('class') || '')).map((el) => (el.querySelector('.etp-proj-marker-text')?.textContent || '').trim()).filter((t) => !/[（(].*[）)]/.test(t) || /后续震荡/.test(t));
      const peerProjectForecastInlineBad = peerProjectMarkers.filter((el) => /etp-proj-marker-forecast/.test(el.getAttribute('class') || '')).map((el) => (el.querySelector('.etp-proj-marker-text')?.textContent || '').trim()).filter((t) => !/[（(].*\d+个?交易?日.*\d+%/.test(t));
      const peerProjectLatestMarkerCount = peerProjectMarkers.filter((el) => /etp-proj-marker-signal/.test(el.getAttribute('class') || '')).length;
      const peerProjectSignalTexts = peerProjectMarkers.filter((el) => /etp-proj-marker-signal/.test(el.getAttribute('class') || '')).map((el) => (el.querySelector('.etp-proj-marker-text')?.textContent || '').trim());
      const peerProjectDedicated = !!peerProjectBody && !!peerProjectBody.querySelector('.etp-proj-svg') && !peerProjectBody.querySelector('.ui-chart-svg');
      const peerProjectHighlightRows = peers ? Array.from(peers.querySelectorAll('#etpProjectPairs .etp-project-pair-row.is-highlight')) : [];
      const peerProjectHighlightSty = peerProjectHighlightRows.length ? getComputedStyle(peerProjectHighlightRows[0]) : null;
      const peerProjectHighlightOk = peerProjectHighlightRows.length >= 2 * Math.max(1, peerProjectPairLayout.length) && !!peerProjectHighlightSty && peerProjectHighlightSty.borderLeftWidth !== '0px' && peerProjectHighlightSty.backgroundColor !== 'rgba(0, 0, 0, 0)';
      const peerProjectMarkerLineEl = peerProjectBody && peerProjectBody.querySelector('.etp-proj-marker-line') ? peerProjectBody.querySelector('.etp-proj-marker-line') : null;
      const peerProjectMarkerLineStyle = peerProjectMarkerLineEl ? {
        width: getComputedStyle(peerProjectMarkerLineEl).strokeWidth,
        dash: getComputedStyle(peerProjectMarkerLineEl).strokeDasharray,
        opacity: Number(getComputedStyle(peerProjectMarkerLineEl).opacity),
      } : null;
      const peerMetricActive = peers && peers.querySelector('.etp-chart-tab.on') ? (peers.querySelector('.etp-chart-tab.on').textContent || '').trim() : '';
      const peerProjectMarkerKinds = Array.from(new Set(peerProjectMarkers.map((el) => (el.getAttribute('class') || '').replace(/.*etp-proj-marker-/, ''))));
      const peerProjectMarkerSpanCount = peerProjectBody ? peerProjectBody.querySelectorAll('.etp-proj-marker[data-span="1"]').length : 0;
      const peerProjectNonCrossCount = peerProjectMarkers.filter((el) => /etp-proj-marker-(bottom|top)/.test(el.getAttribute('class') || '')).length;
      const peerProjectCrossCount = peerProjectMarkers.filter((el) => /etp-proj-marker-cross/.test(el.getAttribute('class') || '')).length;
      const peerProjectForecastMarkerCount = peerProjectMarkers.filter((el) => /etp-proj-marker-forecast/.test(el.getAttribute('class') || '')).length;
      const peerProjectOuLines = peerProjectBody ? Array.from(peerProjectBody.querySelectorAll('.etp-proj-line')).filter((el) => /~ou$/.test(el.getAttribute('data-key') || '')) : [];
      const peerProjectOuDashed = peerProjectOuLines.length >= 2 && peerProjectOuLines.every((el) => el.getAttribute('stroke-dasharray') === '5 4' && el.getAttribute('opacity') === '0.8');
      const peerProjectForecastBand = peerProjectBody ? !!peerProjectBody.querySelector('.etp-proj-forecast-band') : false;
      const peerProjectForecastLabel = peerProjectBody && peerProjectBody.querySelector('.etp-proj-forecast-label') ? (peerProjectBody.querySelector('.etp-proj-forecast-label').textContent || '').trim() : '';
      const peerProjectForecastText = peers && peers.querySelector('#etpProjForecast') ? (peers.querySelector('#etpProjForecast').textContent || '').trim() : '';
      const peerProjectHit = peerProjectBody ? peerProjectBody.querySelector('.etp-proj-hit') : null;
      const peerProjectMarkerAboveHit = !!(peerProjectHit && peerProjectMarkers[0] && (peerProjectHit.compareDocumentPosition(peerProjectMarkers[0]) & 4));
      const peerProjectFocus = peers ? peers.querySelector('#etpProjFocus') : null;
      const peerProjectFocusOptions = peerProjectFocus ? peerProjectFocus.options.length : 0;
      const peerProjectFocusValue = peerProjectFocus ? peerProjectFocus.value : null;
      const peerProjectFocusHasAll = peerProjectFocus ? Array.from(peerProjectFocus.options).some((o) => /全部配对/.test(o.textContent || '')) : false;
      const peerProjectHasRecentSignalText = peers ? /最近信号/.test(peers.textContent || '') : false;
      const peerProjectFootText = peers && peers.querySelector('#etpProject .etp-project-foot') ? (peers.querySelector('#etpProject .etp-project-foot').textContent || '').trim() : '';
      const peerProjectOverflow = [peerProject, peerProjectBody].filter(Boolean).reduce((mx, el) => Math.max(mx, el.scrollWidth - el.clientWidth), 0);
      const tcTop = document.querySelector('#tcTopbar');
      const rail = document.querySelector('#pageRail');
      const subnav = document.querySelector('#tcTopbar .tc-subnav');
      const mobileRail = document.querySelector('.page-rail-mobile');
      const vis = (sel) => !!sel && !!sel.getClientRects().length && getComputedStyle(sel).display !== 'none' && getComputedStyle(sel).visibility !== 'hidden';
      const railRect = rail ? rail.getBoundingClientRect() : null;
      const railBg = rail ? getComputedStyle(rail).backgroundColor : null;
      const railLinks = rail ? Array.from(rail.querySelectorAll('a')).filter((a) => a.getClientRects().length).length : 0;
      const railIcons = rail ? Array.from(rail.querySelectorAll('a svg')).filter((s) => s.getClientRects().length) : [];
      const railIconUnique = new Set(railIcons.map((s) => s.innerHTML)).size;
      const railMissingTargets = rail ? Array.from(rail.querySelectorAll('a')).map((a) => a.getAttribute('href') || '').filter((h) => h.startsWith('#') && !document.getElementById(h.slice(1))) : [];
      const mobileRailLinks = mobileRail ? Array.from(mobileRail.querySelectorAll('a')).filter((a) => a.getClientRects().length).length : 0;
      const chartIssues = [];
      document.querySelectorAll('svg.chart-svg, .sc-bars-svg, .sc-funnel-svg').forEach((svg) => {
        const r = svg.getBoundingClientRect();
        const vb = (svg.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
        if (!(r.width > 0 && r.height > 0 && vb.length === 4 && vb[2] > 0 && vb[3] > 0)) return;
        const ratioX = r.width / vb[2];
        const strict = svg.matches('.chart-svg, .sc-bars-svg');
        if (strict && (Math.abs(ratioX - 1) > 0.02 || Math.abs(r.height / vb[3] - 1) > 0.02)) {
          chartIssues.push(`${svg.getAttribute('class') || 'svg'} viewBox 缩放 ${ratioX.toFixed(2)}x`);
        }
        const t = svg.querySelector('text');
        if (t) {
          const fs = parseFloat(getComputedStyle(t).fontSize || '0');
          if (fs * ratioX > 13.5) chartIssues.push(`${svg.getAttribute('class') || 'svg'} 字号放大至 ${(fs * ratioX).toFixed(1)}px`);
        }
      });
      const toc = (sel) => (sel ? Math.round(sel.getBoundingClientRect().height || 0) : null);
      const actionBar = document.querySelector('.site-header .top-actions');
      const actionKids = actionBar ? Array.from(actionBar.children).filter((el) => vis(el) && getComputedStyle(el).position !== 'absolute') : [];
      const asofEl = document.querySelector('#tcAsof, #asof');
      const asofText = asofEl ? (asofEl.textContent || '').trim() : '';
      const asofCs = asofEl ? getComputedStyle(asofEl) : null;
      const isTranspC = (c) => !!c && (c === 'transparent' || c.replace(/\s+/g, ' ') === 'rgba(0, 0, 0, 0)');
      const asofPlain = !!(asofCs && isTranspC(asofCs.backgroundColor) && (asofCs.borderTopWidth === '0px' || isTranspC(asofCs.borderTopColor)));
      const actionRects = actionKids.map((el) => el.getBoundingClientRect());
      const actionRightGap = actionBar && actionRects.length ? Math.round(actionBar.getBoundingClientRect().right - actionRects[actionRects.length - 1].right) : null;
      const actionGaps = actionRects.slice(1).map((r, i) => Math.round((r.left - actionRects[i].right) * 10) / 10);
      const actionGapSpread = actionGaps.length > 1 ? Math.round((Math.max(...actionGaps) - Math.min(...actionGaps)) * 10) / 10 : 0;
      const liveFirst = !!(actionKids[0] && actionKids[0].classList.contains('live-pill'));
      const liveLeftGap = liveFirst ? Math.round(actionRects[0].left - actionBar.getBoundingClientRect().left) : null;
      const controlRects = liveFirst ? actionRects.slice(1) : actionRects;
      const controlGaps = controlRects.slice(1).map((r, i) => Math.round((r.left - controlRects[i].right) * 10) / 10);
      const actionControlGapSpread = controlGaps.length > 1 ? Math.round((Math.max(...controlGaps) - Math.min(...controlGaps)) * 10) / 10 : 0;
      const actionHeights = actionRects.map((r) => Math.round(r.height));
      const topTitleEl = document.querySelector('.site-header .brand-logo');
      const topTitle = topTitleEl ? (topTitleEl.getAttribute('alt') || '').replace(/\s+/g, ' ').trim() : '';
      const actionKinds = {
        live: !!(actionBar && actionBar.querySelector('.live-pill')),
        qqq: !!(actionBar && actionBar.querySelector('.qqq-toggle')),
        cfg: !!(actionBar && actionBar.querySelector('.cfg-btn')),
        refresh: !!(actionBar && actionBar.querySelector('.refresh-btn:not(.cfg-btn)')),
        theme: !!(actionBar && actionBar.querySelector('.theme-select-wrap')),
      };
      const liveTextEl = document.querySelector('#tcLiveText, #liveText');
      const liveText = liveTextEl ? (liveTextEl.textContent || '').trim() : '';
      const liveTextOverflow = liveTextEl && vis(liveTextEl) ? liveTextEl.scrollWidth - liveTextEl.clientWidth : 0;
      const livePillEl = actionBar ? actionBar.querySelector('.live-pill') : null;
      const livePillCs = livePillEl ? getComputedStyle(livePillEl) : null;
      const isTransp = (c) => !!c && (c === 'transparent' || c.replace(/s+/g, ' ') === 'rgba(0, 0, 0, 0)');
      const livePillTransparent = !!(livePillCs && isTransp(livePillCs.backgroundColor) && isTransp(livePillCs.borderTopColor));
      const idCounts = {};
      document.querySelectorAll('[id]').forEach((el) => { idCounts[el.id] = (idCounts[el.id] || 0) + 1; });
      const dupIds = Object.keys(idCounts).filter((k) => idCounts[k] > 1);
      const parseVB = (el) => {
        const vb = el ? (el.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number) : [];
        return { w: vb[2] || 0, h: vb[3] || 0 };
      };
      const clipBounds = (svg) => {
        const rect = svg ? svg.querySelector('defs rect') : null;
        const top = rect ? Number(rect.getAttribute('y')) : 0;
        const bottom = rect ? top + Number(rect.getAttribute('height')) : 0;
        return { top, bottom };
      };
      let zoomTest = null;
      const zoomHost = peers ? peers.querySelector('#etpChartBody') : null;
      if (zoomHost) {
        const svg0 = zoomHost.querySelector('.ui-chart-svg');
        const inBtn = zoomHost.querySelector('[data-ui-zoom="in"]');
        if (svg0 && inBtn) {
          const base = parseVB(svg0);
          const cb0 = clipBounds(svg0);
          inBtn.click();
          const svg1 = zoomHost.querySelector('.ui-chart-svg');
          const zoomed = parseVB(svg1);
          const cb1 = clipBounds(svg1);
          let inBounds = true;
          let pathCount = 0;
          if (svg1) {
            svg1.querySelectorAll('.ui-chart-line').forEach((path) => {
              pathCount++;
              const d = path.getAttribute('d') || '';
              const re = /[ML]\s*-?[\d.]+[ ,]-?[\d.]+/g;
              let m;
              while ((m = re.exec(d))) {
                const y = Number(m[0].split(/[ ,]/).pop());
                if (!Number.isFinite(y)) continue;
                if (y < cb1.top - 1 || y > cb1.bottom + 1) inBounds = false;
              }
            });
          }
          const zoomValAfter = zoomHost.querySelector('.ui-zoom-val');
          const zoomValAfterText = zoomValAfter ? (zoomValAfter.textContent || '').trim() : '';
          const resetBtn = zoomHost.querySelector('[data-ui-zoom="reset"]');
          if (resetBtn) resetBtn.click();
          const svg2 = zoomHost.querySelector('.ui-chart-svg');
          const reset = parseVB(svg2);
          const resetValEl = zoomHost.querySelector('.ui-zoom-val');
          const resetValText = resetValEl ? (resetValEl.textContent || '').trim() : '';
          zoomTest = {
            baseH: base.h,
            zoomedH: zoomed.h,
            plotRatio: Math.round((Math.max(1, cb1.bottom - cb1.top) / Math.max(1, cb0.bottom - cb0.top)) * 1000) / 1000,
            zoomValAfterText,
            clipTop: cb1.top,
            clipBottom: Math.round(cb1.bottom * 10) / 10,
            inBounds,
            pathCount,
            resetH: reset.h,
            resetValText,
          };
        }
      }
      return {
        siteHeaderReady: !!(window.SiteHeader && typeof window.SiteHeader.topbarHtml === 'function'),
        analyticsReady: !!(window.SiteAnalytics && typeof window.SiteAnalytics.track === 'function' && /^[A-Za-z0-9_.:-]{6,64}$/.test(window.SiteAnalytics.visitorId || '')),
        topTitle,
        actionCount: actionKids.length,
        actionKinds,
        liveText,
        visitCountText,
        topThemeText,
        topModuleText,
        footerNoticeText,
        footerNoticeLast,
        onlineColor,
        onlineWeight,
        visitColor,
        asofText,
        asofPlain,
        dupIds,
        hasCfgModal: !!document.getElementById('cfgModal'),
        actionRightGap,
        actionGapSpread,
        actionControlGapSpread,
        liveLeftGap,
        liveTextOverflow,
        livePillTransparent,
        actionHeights,
        scrollWidth: de.scrollWidth,
        clientWidth: de.clientWidth,
        chartCompReady: !!(window.SiteChart && typeof window.SiteChart.line === 'function' && typeof window.SiteChart.bars === 'function' && typeof window.SiteChart.funnel === 'function' && typeof window.SiteChart.tip === 'function'),
        legacyChartFn: typeof window.renderLineChart === 'function',
        legacyChartNodes: document.querySelectorAll('.v5-chart-tip, .v5-bar-slot, .funnel-hit, .funnel-svg').length,
        siteChartCount: document.querySelectorAll('svg.chart-svg, svg.sc-bars-svg, svg.sc-funnel-svg').length,
        pinCount: pinAll.length,
        pinVisible: !!pin && !!pin.getClientRects().length && pinStyle.display !== 'none' && pinStyle.visibility !== 'hidden',
        pinText: pin ? (pin.textContent || '').trim().slice(0, 600) : '',
        pinHasTrack: !!pinTrack,
        pinTextOverflow: pinText ? pinText.scrollWidth - pinText.clientWidth : null,
        pinHeight: toc(pin),
        navLinks,
        hasFooter: !!footer,
        footerHasVersion: /v\d+\.\d+\.\d+/.test(footerText),
        hasThemeSelect: !!themeSel,
        themeSelectValue: themeSel ? themeSel.value : null,
        hasForecast: !!forecast && !!forecast.getClientRects().length,
        hasLegacyForecast: !!legacyForecast && !!legacyForecast.getClientRects().length,
        sfcHistOpen: !!sfcHist && sfcHist.hasAttribute('open') && vis(sfcHist),
        sfcHistText: sfcSummary ? (sfcSummary.textContent || '').trim() : '',
        sfcBasisText: sfcBasis ? (sfcBasis.textContent || '').trim() : '',
        sfcOverflow,
        sfcFirst,
        hasPeers: !!peers && !!peers.getClientRects().length,
        hasPeerPicker: !!peerPicker,
        peerPickSummaryText,
        peerPickInputs,
        peerPickChecked,
        peerPickCores,
        hasProjPicker: !!projPicker,
        projPickSummaryText,
        projPickInputs,
        projPickChecked,
        projPickCores,
        hasPeerChart: !!peerChartSvg,
        peerChartLines,
        hasPeerBrush: !!peerBrush,
        peerBrushStart,
        peerBrushEnd,
        peerRangeBtns,
        peerRangeActiveText,
        peerZoomBtns,
        peerZoomValText,
        zoomTest,
        peerChartSubText,
        hasPeerProject: !!peerProject && peerProject.getClientRects().length > 0 && getComputedStyle(peerProject).display !== 'none' && !peerProject.hidden,
        peerProjectSubText,
        peerProjectSvg: !!peerProjectSvg,
        peerProjectLines,
        peerProjectTrends,
        peerProjectPairs,
        peerProjectPairText,
        peerProjectPairLayout,
        peerPairToneProbe,
        peerMetricActive,
        peerProjectMarkerCount,
        peerProjectMarkerLineCount,
        peerProjectMarkerTexts,
        peerProjectPivotInlineBad,
        peerProjectCrossInlineBad,
        peerProjectForecastInlineBad,
        peerProjectMarkerLineStyle,
        peerProjectLatestMarkerCount,
        peerProjectSignalTexts,
        peerProjectDedicated,
        peerProjectHighlightCount: peerProjectHighlightRows.length,
        peerProjectHighlightOk,
        peerProjectMarkerKinds,
        peerProjectMarkerSpanCount,
        peerProjectNonCrossCount,
        peerProjectCrossCount,
        peerProjectForecastMarkerCount,
        peerProjectOuLines: peerProjectOuLines.length,
        peerProjectOuDashed,
        peerProjectForecastBand,
        peerProjectForecastLabel,
        peerProjectForecastText,
        peerProjectMarkerAboveHit,
        peerProjectFocusOptions,
        peerProjectFocusValue,
        peerProjectFocusHasAll,
        peerProjectHasRecentSignalText,
        peerProjectFootText,
        peerProjectOverflow,
        hasTcTopbar: !!tcTop,
        railVisible: vis(rail),
        railLeft: railRect ? Math.round(railRect.left) : null,
        railWidth: railRect ? Math.round(railRect.width) : null,
        railBg,
        railLinks,
        railIconUnique,
        railMissingTargets,
        chartIssues,
        mobileRailVisible: vis(mobileRail),
        mobileRailLinks,
        subnavVisible: vis(subnav),
        isThemePage: kind === 'theme',
      };
    }, { kind });
    if (route.startsWith('/etf') && info && info.peerProjectSvg) {
      info.xZoomTest = await page.evaluate(async () => {
        const body = document.querySelector('#etpProjectBody');
        if (!body) return null;
        const read = () => {
          const svg = body.querySelector('.etp-proj-svg');
          const ticks = svg ? Array.from(svg.querySelectorAll('.etp-proj-xtick')).map((el) => (el.textContent || '').trim()) : [];
          const resetBtn = body.querySelector('[data-etp-proj-xzoom="reset"]');
          const val = resetBtn && resetBtn.nextElementSibling ? (resetBtn.nextElementSibling.textContent || '').trim() : '';
          const paths = svg ? Array.from(svg.querySelectorAll('.etp-proj-line')).map((el) => el.getAttribute('d') || '') : [];
          return { ticks, val, btns: body.querySelectorAll('[data-etp-proj-xzoom]').length, path: paths[0] || '' };
        };
        const before = read();
        const btnIn = body.querySelector('[data-etp-proj-xzoom="in"]');
        if (!btnIn) return { ok: false, before };
        btnIn.click();
        await new Promise((r) => setTimeout(r, 120));
        const zoomed = read();
        const btnReset = body.querySelector('[data-etp-proj-xzoom="reset"]');
        if (btnReset) btnReset.click();
        await new Promise((r) => setTimeout(r, 120));
        const reset = read();
        let wheelOk = false;
        const svg = body.querySelector('.etp-proj-svg');
        if (svg) {
          const r = svg.getBoundingClientRect();
          const ev = new WheelEvent('wheel', { deltaY: -240, clientX: r.left + r.width * 0.5, clientY: r.top + r.height * 0.5, bubbles: true, cancelable: true });
          svg.dispatchEvent(ev);
          await new Promise((res) => setTimeout(res, 120));
          const afterWheel = read();
          wheelOk = afterWheel.val !== '×1' && afterWheel.path !== reset.path;
          const rb = body.querySelector('[data-etp-proj-xzoom="reset"]');
          if (rb) rb.click();
          await new Promise((res) => setTimeout(res, 120));
        }
        return { ok: true, before, zoomed, reset, wheelOk };
      }).catch(() => null);
    }
    if (route.startsWith('/etf') && info && info.peerProjectFocusOptions > 1) {
      info.focusTest = await page.evaluate(async () => {
        const sel = document.querySelector('#etpProjFocus');
        const read = () => {
          const body = document.querySelector('#etpProjectBody');
          const markers = body ? Array.from(body.querySelectorAll('.etp-proj-marker')) : [];
          return {
            count: markers.length,
            texts: markers.map((el) => (el.querySelector('.etp-proj-marker-text')?.textContent || '').trim()),
            lines: body ? body.querySelectorAll('.etp-proj-marker-line').length : 0,
            spans: markers.filter((el) => el.getAttribute('data-span') === '1').length,
            nonCross: markers.filter((el) => /etp-proj-marker-(bottom|top)/.test(el.getAttribute('class') || '')).length,
            pivots: markers.filter((el) => /etp-proj-marker-(bottom|top)/.test(el.getAttribute('class') || '')).length,
            crosses: markers.filter((el) => /etp-proj-marker-cross/.test(el.getAttribute('class') || '')).length,
            forecasts: markers.filter((el) => /etp-proj-marker-forecast/.test(el.getAttribute('class') || '')).length,
            ou: body ? Array.from(body.querySelectorAll('.etp-proj-line')).filter((el) => /~ou$/.test(el.getAttribute('data-key') || '')).length : 0,
            band: body ? !!body.querySelector('.etp-proj-forecast-band') : false,
            forecast: (document.querySelector('#etpProjForecast')?.textContent || '').trim(),
            sub: (document.querySelector('#etpProjectSub')?.textContent || '').trim(),
          };
        };
        const before = read();
        if (!sel || sel.options.length < 2) return { ok: false, before };
        sel.value = sel.options[1].value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 120));
        const focused = read();
        sel.value = sel.options[0].value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 120));
        const restored = read();
        return { ok: true, before, focused, restored };
      }).catch(() => null);
    }

    if (info) {
      info.sharedZoom = await page.evaluate(async (route) => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const issues = [];
        const tested = [];
        const getBars = () => Array.from(document.querySelectorAll('[data-cz-tools]'));
        const scopeOf = (bar) => {
          if (!bar) return null;
          if (bar.nextElementSibling && bar.nextElementSibling.querySelector && bar.nextElementSibling.querySelector('svg')) return bar.nextElementSibling;
          const parent = bar.parentElement;
          if (parent && parent.querySelector('svg')) return parent;
          if (parent && parent.parentElement && parent.parentElement.querySelector('svg')) return parent.parentElement;
          return parent;
        };
        const testBar = async (ti, label) => {
          const rec = { id: '', fails: [] };
          const bar0 = getBars()[ti];
          if (!bar0) return;
          rec.id = (bar0.closest('[id]') || {}).id || '';
          if (bar0.querySelectorAll('[data-cz-x]').length < 3 || bar0.querySelectorAll('[data-cz-y]').length < 3) {
            rec.fails.push('缺横/纵轴缩放按钮');
          }
          const read = () => {
            const bar = getBars()[ti];
            const scope = bar ? scopeOf(bar) : null;
            const svg = scope ? scope.querySelector('svg') : null;
            if (!bar || !svg) return { missing: true, xval: '', yval: '', h: 0, d: '', labels: '' };
            const r = svg.getBoundingClientRect();
            return {
              xval: (bar.querySelector('[data-cz-val="x"]')?.textContent || '').trim(),
              yval: (bar.querySelector('[data-cz-val="y"]')?.textContent || '').trim(),
              h: Math.round(r.height),
              vb: svg.getAttribute('viewBox') || '',
              d: Array.from(svg.querySelectorAll('path, polyline')).map((el) => (el.getAttribute('d') || el.getAttribute('points') || '').slice(0, 220)).join('|'),
              labels: Array.from(svg.querySelectorAll('text')).map((el) => el.textContent.trim()).join(','),
            };
          };
          const s0 = read();
          if (s0.missing) { issues.push(`${label} 工具栏#${ti} 未找到图表 SVG`); return; }
          getBars()[ti].querySelector('[data-cz-x="in"]').click(); await sleep(140);
          const s1 = read();
          if (s1.xval === '×1' || (s1.d === s0.d && s1.labels === s0.labels)) rec.fails.push('横轴 + 未缩放');
          getBars()[ti].querySelector('[data-cz-x="reset"]').click(); await sleep(140);
          const s2 = read();
          if (s2.xval !== '×1' || s2.d !== s0.d || s2.labels !== s0.labels) rec.fails.push('横轴重置未恢复');
          getBars()[ti].querySelector('[data-cz-y="in"]').click(); await sleep(140);
          const s3 = read();
          if (s3.yval === '×1' || !(s3.h > s0.h + 5)) rec.fails.push(`纵轴 + 未加高 h=${s0.h}->${s3.h}`);
          getBars()[ti].querySelector('[data-cz-y="reset"]').click(); await sleep(140);
          const s4 = read();
          if (s4.yval !== '×1' || Math.abs(s4.h - s0.h) > 2) rec.fails.push(`纵轴重置未恢复 h=${s0.h}->${s4.h}`);
          const svgW = scopeOf(getBars()[ti]).querySelector('svg');
          const rw = svgW.getBoundingClientRect();
          svgW.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, clientX: rw.left + rw.width / 2, clientY: rw.top + rw.height / 2, bubbles: true, cancelable: true }));
          await sleep(170);
          const s5 = read();
          if (s5.xval === '×1' || (s5.d === s0.d && s5.labels === s0.labels)) rec.fails.push('滚轮横轴缩放未生效');
          const svgD = scopeOf(getBars()[ti]).querySelector('svg');
          const rd = svgD.getBoundingClientRect();
          const cx = rd.left + rd.width * 0.65, cy = rd.top + rd.height * 0.5;
          const tx = rd.left + rd.width * 0.25;
          svgD.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 7, pointerType: 'mouse', clientX: cx, clientY: cy }));
          window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, button: 0, pointerId: 7, pointerType: 'mouse', clientX: tx, clientY: cy }));
          window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, pointerId: 7, pointerType: 'mouse', clientX: tx, clientY: cy }));
          await sleep(170);
          const s6 = read();
          if (s6.d === s5.d && s6.labels === s5.labels) rec.fails.push('放大后拖动平移未生效');
          const svgR = scopeOf(getBars()[ti]).querySelector('svg');
          const rr = svgR.getBoundingClientRect();
          svgR.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: rr.left + rr.width / 2, clientY: rr.top + rr.height / 2 }));
          await sleep(170);
          const s7 = read();
          if (s7.xval !== '×1' || s7.d !== s0.d || s7.labels !== s0.labels) rec.fails.push('双击未重置横轴');
          const svgY = scopeOf(getBars()[ti]).querySelector('svg');
          const ry = svgY.getBoundingClientRect();
          svgY.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, shiftKey: true, clientX: ry.left + ry.width / 2, clientY: ry.top + ry.height / 2, bubbles: true, cancelable: true }));
          await sleep(170);
          const s8 = read();
          if (s8.yval === '×1' || !(s8.h > s0.h + 5)) rec.fails.push('Shift+滚轮纵轴缩放未生效');
          const yr = getBars()[ti].querySelector('[data-cz-y="reset"]');
          if (yr) yr.click(); await sleep(120);
          if (rec.fails.length) issues.push(`${label} 工具栏#${ti}(${rec.id}): ${rec.fails.join('; ')}`);
          tested.push(rec);
        };
        let filter = null;
        let maxCount = route.startsWith('/etf') ? 3 : 2;
        if (route === '/liquidity' || route === '/flows') {
          const row = document.querySelector('tr.liq-row');
          if (row) { row.click(); await sleep(450); }
          filter = '.liq-detail-row';
          maxCount = 1;
        }
        if (route === '/liquidity') {
          const card = document.querySelector('.bb-kpi-card[data-kpi="2"]');
          if (card) { card.click(); await sleep(450); }
          if (!filter) { filter = '#periodicChartWrap'; maxCount = 1; }
        }
        const picked = getBars().map((b, i) => ({ b, i }))
          .filter(({ b }) => b.offsetParent !== null && (!filter || b.closest(filter)))
          .slice(0, maxCount);
        if (!picked.length && route !== '/flows' && route !== '/ashare') issues.push(`未找到可缩放折线图工具栏 ${route}`);
        for (const { i } of picked) await testBar(i, route);
        if (route === '/liquidity') {
          const k1 = document.querySelector('.bb-kpi-card[data-kpi="1"]');
          if (k1) { k1.click(); await sleep(350); }
          if (document.querySelector('#periodicChartWrap [data-cz-tools]')) issues.push('buybacks 柱状图模式不应保留折线缩放工具栏');
          const k2 = document.querySelector('.bb-kpi-card[data-kpi="2"]');
          if (k2) { k2.click(); await sleep(350); }
          if (!document.querySelector('#periodicChartWrap [data-cz-tools]')) issues.push('buybacks 柱状图切回折线图后缺缩放工具栏');
          const closeBtn = document.querySelector('#periodicClose');
          if (closeBtn) closeBtn.click();
        }
        if (route === '/liquidity' || route === '/flows') {
          const rangeBtn = document.querySelector('.liq-detail-row .liq-range button');
          if (rangeBtn) {
            rangeBtn.click(); await sleep(400);
            const bar = document.querySelector('.liq-detail-row [data-cz-tools]');
            if (!bar || bar.querySelectorAll('[data-cz-x]').length < 3 || bar.querySelectorAll('[data-cz-y]').length < 3) {
              issues.push(`${route} 切换区间后详情折线图缺缩放工具栏`);
            }
          }
        }
        return { count: tested.length, tested, issues };
      }, route).catch((e) => ({ count: 0, issues: ['sharedZoom evaluate: ' + (e && e.message ? e.message : String(e))] }));
    }
  } catch (e) {
    loadErr = 'load: ' + (e && e.message ? e.message : String(e));
  }

  if (info && SHOTS) {
    const file = path.join(SHOTS, `${kind}-${route.replace(/[^a-z0-9]+/gi, '_') || 'root'}-${vp.name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
  }
  await context.close();

  const fails = [];
  if (loadErr) fails.push(loadErr);
  if (info) {
    if (info.scrollWidth > info.clientWidth + 1) fails.push(`横向溢出 ${info.scrollWidth}>${info.clientWidth}`);
    if (info.pinCount !== 1) fails.push(`#globalPinBanner 数量=${info.pinCount}`);
    if (!info.pinVisible) fails.push('置顶条不可见');
    for (const kw of ['策略置顶', 'QQQ 现价', '200日线', '250日线']) {
      if (!info.pinText.includes(kw)) fails.push(`置顶条缺「${kw}」`);
    }
    if (/正在同步|策略数据暂不可用/.test(info.pinText)) fails.push('置顶条停留在占位/不可用');
    if (info.navLinks < 9) fails.push(`导航 Tab 可见数=${info.navLinks}`);
    if (!info.hasFooter || !info.footerHasVersion) fails.push('页脚缺统一版本号');
    if (!/访问次数：\d+ · 访问人数：\d+ · 当前在线：\d+/.test(info.visitCountText || '')) {
      fails.push('页脚访问统计缺失/格式异常: ' + (info.visitCountText || '空'));
    }
    if (!/^最受欢迎的主题：(暂无|\S.*)$/.test(info.topThemeText || '') || /（\d+ 次）/.test(info.topThemeText || '')) {
      fails.push('页脚最受欢迎的主题缺失/格式异常: ' + (info.topThemeText || '空'));
    }
    if (!/^最受欢迎的模块：(暂无|\S.*（(?:[^\s（）]+ · )?点击率 \d+(?:\.\d+)?%）)$/.test(info.topModuleText || '')) {
      fails.push('页脚最受欢迎的模块缺失/格式异常: ' + (info.topModuleText || '空'));
    }
    if (!/本站仅作为个人风险观察专用，所有指标与信号仅供参考与记录，不构成任何投资建议。九紫离火模块为命理研究与娱乐模块，同样不构成投资建议/.test(info.footerNoticeText || '')) {
      fails.push('页脚底部免责声明缺失: ' + (info.footerNoticeText || '空'));
    }
    if (!info.footerNoticeLast) fails.push('页脚免责声明未位于最下方');
    if (!info.onlineColor || info.onlineColor === info.visitColor || Number(info.onlineWeight) < 600) {
      fails.push('页脚当前在线未高亮: color=' + (info.onlineColor || '') + ' weight=' + (info.onlineWeight || ''));
    }
    if (info.sharedZoom) {
      if (info.sharedZoom.issues && info.sharedZoom.issues.length) fails.push(...info.sharedZoom.issues);
      if (route !== '/flows' && route !== '/ashare' && info.sharedZoom.count < 1) fails.push(`共享折线缩放断言未覆盖任何图表: ${route}`);
    } else {
      fails.push('共享折线缩放断言未执行');
    }
    if (!info.siteHeaderReady) fails.push('未加载共享 SiteHeader 顶部组件');
    if (!info.analyticsReady) fails.push('未加载共享 SiteAnalytics 埋点组件');
    if (/溢价与申赎监控/.test(info.topTitle)) fails.push('顶部标题仍含「溢价与申赎监控」');
    if (route.startsWith('/etf') && !/纳指 ETF/.test(info.topTitle)) fails.push(`纳指 ETF 顶部标题异常: ${info.topTitle}`);
    if (info.actionCount < 1) fails.push('顶部操作栏无可见控件');
    const ak = info.actionKinds || {};
    for (const k of ['live', 'cfg', 'refresh', 'theme']) {
      if (!ak[k]) fails.push('顶部操作栏缺少控件: ' + k);
    }
    if (route.startsWith('/etf') && !ak.qqq) fails.push('纳指 ETF/主题页顶部操作栏缺 QQQ 开关');
    if (!info.hasCfgModal) fails.push('未挂载共享设置面板 #cfgModal');
    if (!info.liveText || info.liveText === '连接中') fails.push('顶部 LIVE 状态未更新: ' + (info.liveText || '空'));
    if (vp.name === 'desktop') {
      if (!/\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/.test(info.asofText)) fails.push('顶部更新时间缺日期/时间: ' + (info.asofText || '空'));
      if (!info.asofPlain) fails.push('顶部更新时间仍带边框/底色');
    }
    if (info.dupIds && info.dupIds.length) fails.push('页面存在重复 id: ' + info.dupIds.slice(0, 5).join(','));
    if (info.actionRightGap != null && Math.abs(info.actionRightGap) > 1) fails.push(`顶部操作栏未贴右对齐 gap=${info.actionRightGap}px`);
    if (vp.name === 'desktop' && info.actionGapSpread != null && info.actionGapSpread > 1) fails.push(`顶部操作栏控件间距不均 spread=${info.actionGapSpread}px`);
    if (vp.name === 'mobile') {
      if (info.actionControlGapSpread != null && info.actionControlGapSpread > 1) fails.push(`手机顶部操作栏右侧按钮间距不均 spread=${info.actionControlGapSpread}px`);
      if (info.liveLeftGap != null && Math.abs(info.liveLeftGap) > 1) fails.push(`手机 LIVE 状态未贴左对齐 gap=${info.liveLeftGap}px`);
      if (info.liveTextOverflow > 1) fails.push(`手机 LIVE 状态文案被截断 ${info.liveTextOverflow}px`);
      if (!info.livePillTransparent) fails.push('手机 LIVE 状态仍带胶囊底色/边框');
      if (info.actionHeights.some((h) => Math.abs(h - 32) > 1)) fails.push(`手机顶部操作栏控件高度不一致 [${info.actionHeights.join(',')}]`);
    }
    if (vp.name === 'desktop') {
      if (info.pinHasTrack) fails.push('桌面 1440 置顶条触发跑马灯');
      if (info.pinTextOverflow != null && info.pinTextOverflow > 1) fails.push(`桌面 1440 置顶条被裁切 ${info.pinTextOverflow}px`);
    }
    if (info.chartIssues && info.chartIssues.length) fails.push(...info.chartIssues);
    if (route.startsWith('/etf')) {
      if (!info.sfcHistOpen) fails.push('实时预判历史未展开/不可见（9点前后都必须显示）');
      if (info.sfcHistOpen && !/\d{4}-\d{2}-\d{2}/.test(info.sfcHistText)) fails.push('实时预判历史缺日期');
      if (!/\d{4}-\d{2}-\d{2}/.test(info.sfcBasisText)) fails.push('预判行缺日期');
      if (info.sfcOverflow > 1) fails.push(`预判模块横向溢出 ${info.sfcOverflow}px`);
    }
    if (kind === 'theme') {
      if (!info.chartCompReady) fails.push('主题页未加载 SiteChart 共享图表组件');
      if (info.legacyChartFn) fails.push('主题页仍暴露旧 renderLineChart');
      if (info.legacyChartNodes > 0) fails.push(`主题页残留旧图表节点 ${info.legacyChartNodes}`);
      if (info.siteChartCount < 1) fails.push('主题页未渲染任何 SiteChart 图表');
    }
    if (kind === 'theme') {
      if (!info.isThemePage) fails.push('主题页缺 #tcTopbar');
      if (!info.hasThemeSelect) fails.push('主题页缺主题下拉 #tcThemeSelect');
      if (!info.hasForecast) fails.push('主题页缺 #etfForecastModule');
      if (!info.sfcFirst) fails.push('主题页预判模块未排在首个模块位');
      if (!info.hasPeers) fails.push('主题页缺 #etfPeersModule');
      if (!info.hasPeerPicker) fails.push('主题页缺走势图标的筛选 #etpChartPicker');
      if (info.peerPickSummaryText !== `选择显示标的：已选 ${info.peerPickChecked}/${info.peerPickInputs}`) fails.push('主题页走势图筛选摘要格式异常: ' + (info.peerPickSummaryText || '空'));
      if (info.peerPickInputs < 10 || info.peerPickCores < 2 || info.peerPickChecked !== info.peerPickCores) fails.push(`主题页走势图默认应仅勾选核心标的 core=${info.peerPickCores} checked=${info.peerPickChecked}/${info.peerPickInputs}`);
      if (!info.hasProjPicker) fails.push('主题页预测图缺独立标的筛选 #etpProjPicker');
      if (info.projPickSummaryText !== `选择显示标的：已选 ${info.projPickChecked}/${info.projPickInputs}`) fails.push('主题页预测图筛选摘要格式异常: ' + (info.projPickSummaryText || '空'));
      if (info.projPickInputs < 10 || info.projPickCores < 2 || info.projPickChecked !== info.projPickCores) fails.push(`主题页预测图默认应仅勾选核心标的 core=${info.projPickCores} checked=${info.projPickChecked}/${info.projPickInputs}`);
      if (!info.hasPeerChart) fails.push('主题页走势图未复用共享 UIKit 对比图组件 .ui-chart-svg');
      if (info.peerChartLines < 2 || info.peerChartLines !== info.peerPickChecked) fails.push(`主题页走势图默认折线数量应等于已选核心数 ${info.peerChartLines}/${info.peerPickChecked}`);
      if (!info.hasPeerBrush) fails.push('主题页缺共享组件底部时间轴滑块 .ui-brush');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(info.peerBrushStart || '') || !/^\d{4}-\d{2}-\d{2}$/.test(info.peerBrushEnd || '')) fails.push('主题页时间轴滑块日期异常: ' + (info.peerBrushStart || '空') + ' ~ ' + (info.peerBrushEnd || '空'));
      if (info.peerRangeBtns !== 4) fails.push('主题页日期范围快捷按钮数量异常 ' + info.peerRangeBtns);
      if (info.peerRangeActiveText !== '全部') fails.push('主题页默认日期范围应为全部: ' + (info.peerRangeActiveText || '空'));
      if (!/显示 250\/250 个交易日/.test(info.peerChartSubText || '')) fails.push('主题页走势图未显示 250 个交易日: ' + (info.peerChartSubText || '空'));
      if (info.peerZoomBtns < 3) fails.push('主题页纵轴缩放按钮不足 ' + info.peerZoomBtns);
      if (!/^×\d+(\.\d+)?$/.test(info.peerZoomValText || '')) fails.push('主题页纵轴缩放倍率异常: ' + (info.peerZoomValText || '空'));
      if (!info.zoomTest || info.zoomTest.zoomValAfterText !== '×1.5' || !(info.zoomTest.zoomedH > info.zoomTest.baseH + 20)
        || Math.abs(info.zoomTest.plotRatio - 1.5) > 0.03 || !info.zoomTest.inBounds || info.zoomTest.pathCount < 2
        || info.zoomTest.resetH !== info.zoomTest.baseH || info.zoomTest.resetValText !== '×1') {
        fails.push('主题页纵轴缩放画布自适应/折线不裁切断言失败: ' + JSON.stringify(info.zoomTest || null));
      }
      if (!info.hasPeerProject) fails.push('主题页缺多标的追赶与交叉预测区 #etpProject');
      if (!info.peerProjectSvg || !info.peerProjectDedicated) fails.push('主题页预测图未使用专用组件 .etp-proj-svg（不得复用共享 UIKit 对比图）');
      if (info.peerProjectLines < 2) fails.push('主题页预测图折线数量异常 ' + info.peerProjectLines);
      if (info.peerProjectTrends !== info.projPickChecked) fails.push(`主题页预测趋势卡数量应等于预测图已选核心数 ${info.peerProjectTrends}/${info.projPickChecked}`);
      if (!info.peerProjectPairs) fails.push('主题页缺两两追赶预测卡 #etpProjectPairs');
      if (info.peerProjectPairText.some((t) => !/当前差距/.test(t) || !/追平估算/.test(t) || !/未来 20 日再相遇概率/.test(t) || !/相遇后趋势/.test(t) || !/(触底|触顶|相遇|区间内暂无信号)/.test(t))) {
        fails.push('主题页两两预测卡缺当前差距/追平估算/再相遇概率/相遇后趋势/事件字段');
      }
      if (!info.peerProjectPairLayout.length || info.peerProjectPairLayout.some((p) => p.stacked < 2 || !p.stackedCol || p.forecastLines < 1 || p.trendLines < 3 || p.tones < 3)) {
        fails.push('主题页两两预测卡下一次相遇/相遇后趋势未纵向分行或趋势语义色缺失: ' + JSON.stringify(info.peerProjectPairLayout));
      }
      if (!info.peerPairToneProbe || info.peerPairToneProbe.up === info.peerPairToneProbe.down || info.peerPairToneProbe.up === info.peerPairToneProbe.flat || info.peerPairToneProbe.down === info.peerPairToneProbe.flat) {
        fails.push('主题页配对卡趋势红涨绿跌语义色未区分: ' + JSON.stringify(info.peerPairToneProbe || null));
      }
      if (info.peerMetricActive !== '日内涨幅') fails.push('主题页走势图默认指标应为日内涨幅，实际: ' + (info.peerMetricActive || '空'));
      if (info.peerProjectMarkerCount < 1) fails.push('主题页预测图缺触底/触顶/相遇/最新点位标记 .etp-proj-marker');
      if (info.peerProjectMarkerLineCount < info.peerProjectMarkerCount) fails.push(`主题页预测图标记缺日期虚线 .etp-proj-marker-line ${info.peerProjectMarkerLineCount}/${info.peerProjectMarkerCount}`);
      if (info.peerProjectPivotInlineBad.length) fails.push('主题页触底/触顶点位文案未直接内联价差或仍含σ/后续震荡: ' + info.peerProjectPivotInlineBad.join(' | '));
      if (info.peerProjectCrossInlineBad.length) fails.push('主题页相遇点位文案未直接内联价差或仍含后续震荡: ' + info.peerProjectCrossInlineBad.join(' | '));
      if (info.peerProjectForecastInlineBad.length) fails.push('主题页预计相遇点位文案未直接内联周期/概率: ' + info.peerProjectForecastInlineBad.join(' | '));
      if (!info.peerProjectMarkerLineStyle || Math.abs(info.peerProjectMarkerLineStyle.width - 1.6) > 0.2 || !/^5(?:px)?[,\s]+4(?:px)?$/.test(info.peerProjectMarkerLineStyle.dash || '') || info.peerProjectMarkerLineStyle.opacity < 0.8) fails.push('主题页预测图竖线应为更明显的虚线(5 4, 1.6, ≥0.8): ' + JSON.stringify(info.peerProjectMarkerLineStyle || null));
      if (!info.peerProjectMarkerKinds.some((k) => /^(bottom|top|cross)$/.test(k))) fails.push('主题页预测图标记类型异常: ' + info.peerProjectMarkerKinds.join(','));
      if (!info.peerProjectMarkerKinds.includes('signal') || info.peerProjectLatestMarkerCount < 1) fails.push('主题页预测图缺最新点位标记(.etp-proj-marker-signal): ' + info.peerProjectMarkerKinds.join(','));
      if (!info.peerProjectSignalTexts.every((t) => /[（(].*[）)]/.test(t) && !/最近信号/.test(t))) fails.push('主题页最新点位标记文案异常: ' + JSON.stringify(info.peerProjectSignalTexts));
      if (!info.peerProjectHighlightOk) fails.push(`主题页配对卡下一次相遇预测(OU)/相遇后趋势未高亮: ${JSON.stringify({count: info.peerProjectHighlightCount, ok: info.peerProjectHighlightOk})}`);
      if (info.peerProjectMarkerSpanCount < info.peerProjectNonCrossCount) fails.push(`主题页预测图 A-B 价差连线 .etp-proj-marker-span 数量异常 ${info.peerProjectMarkerSpanCount}/${info.peerProjectNonCrossCount}`);
      if (info.peerProjectCrossCount > 4) fails.push('主题页聚焦配对关键相遇标记应 ≤4，实际 ' + info.peerProjectCrossCount);
      if (info.peerProjectForecastMarkerCount > 1) fails.push('主题页预测图预计相遇标记数量异常 ' + info.peerProjectForecastMarkerCount);
      if (!info.peerProjectMarkerAboveHit) fails.push('主题页预测图标记未位于命中层之上，无法悬停显示价差连线/提示');
      if (!info.peerProjectFocusOptions || info.peerProjectFocusOptions < 1) fails.push('主题页预测区缺标记聚焦配对下拉 #etpProjFocus 或无配对选项');
      if (!info.peerProjectFocusValue || info.peerProjectFocusHasAll) fails.push('主题页标记聚焦默认应为首个配对且不应含全部配对选项: ' + JSON.stringify({ value: info.peerProjectFocusValue, hasAll: info.peerProjectFocusHasAll }));
      if (info.peerProjectHasRecentSignalText) fails.push('主题页预测区仍含多余文案「最近信号」');
      if (!/OU 均值回归预测区（非历史数据）/.test(info.peerProjectForecastText || '')) fails.push('主题页预测区缺 OU 预测摘要条/非历史数据标注');
      if (!info.peerProjectForecastBand || !/OU 均值回归预测区（非历史数据）/.test(info.peerProjectForecastLabel || '')) fails.push('主题页预测图缺 OU 预测区背景或顶部标签');
      if (!info.peerProjectOuDashed || info.peerProjectOuLines < 2) fails.push('主题页预测图缺 OU 均值回归虚线路径（需 ≥2 条 stroke-dasharray="5 4" opacity=0.8）');
      if (!info.xZoomTest || !info.xZoomTest.ok || info.xZoomTest.before.val !== '×1' || info.xZoomTest.before.btns < 3
        || info.xZoomTest.zoomed.val === '×1' || info.xZoomTest.zoomed.path === info.xZoomTest.before.path
        || info.xZoomTest.reset.val !== '×1' || info.xZoomTest.reset.path !== info.xZoomTest.before.path
        || !info.xZoomTest.wheelOk) {
        fails.push('预测图横轴缩放手势/按钮断言失败: ' + JSON.stringify(info.xZoomTest || null));
      }
      if (!info.focusTest || !info.focusTest.ok || !info.focusTest.focused || !info.focusTest.restored
        || info.focusTest.focused.pivots < 1 || info.focusTest.focused.pivots > 12 || info.focusTest.focused.crosses > 4
        || info.focusTest.focused.forecasts > 1
        || info.focusTest.focused.nonCross < 1
        || info.focusTest.focused.lines < info.focusTest.focused.count || info.focusTest.focused.spans < info.focusTest.focused.nonCross
        || !info.focusTest.focused.texts.every((t) => /触底|触顶|相遇/.test(t))
        || !/标记聚焦单对/.test(info.focusTest.focused.sub || '')
        || info.focusTest.before.ou < 2 || !info.focusTest.before.band
        || info.focusTest.restored.ou < 2 || !info.focusTest.restored.band
        || !/OU 均值回归预测区（非历史数据）/.test(info.focusTest.focused.forecast || '')
        || info.focusTest.restored.count !== info.focusTest.before.count || !/标记聚焦单对/.test(info.focusTest.before.sub || '') || !/标记聚焦单对/.test(info.focusTest.restored.sub || '')) {
        fails.push('主题页标记聚焦交互断言失败: ' + JSON.stringify(info.focusTest || null));
      }
      if (!/触底/.test(info.peerProjectFootText || '') || !/触顶/.test(info.peerProjectFootText || '') || !/不构成任何投资建议/.test(info.peerProjectFootText || '')) fails.push('主题页预测区口径说明缺触底/触顶/免责声明');
      if (!/未来 20 个工作日推算/.test(info.peerProjectSubText || '')) fails.push('主题页预测区副标题缺未来 20 个工作日推算');
      if (info.peerProjectOverflow > 1) fails.push('主题页预测区横向溢出 ' + info.peerProjectOverflow + 'px');
      if (vp.name === 'desktop') {
        if (!info.railVisible) fails.push('桌面主题页缺左侧页内导航 #pageRail');
        if (info.subnavVisible) fails.push('桌面主题页顶部 .tc-subnav 未隐藏');
        if (info.railLeft == null || info.railLeft < 0) fails.push('桌面页内导航左侧位置异常');
        if (info.railLinks < 3) fails.push('桌面主题页页内导航锚点不足 ' + info.railLinks);
        if (info.railIconUnique !== info.railLinks) fails.push(`桌面主题页页内导航图标重复 ${info.railIconUnique}/${info.railLinks}`);
        if (info.railMissingTargets.length) fails.push('桌面主题页页内导航目标缺失: ' + info.railMissingTargets.join(','));
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(info.railBg || '');
        const lightPack = /\/etf\/(editorial|briefing|tqqq)/.test(route);
        if (!m) fails.push('桌面主题页 rail 无背景色');
        else if (lightPack && !(+m[1] >= 240 && +m[2] >= 240 && +m[3] >= 240)) fails.push('浅色主题页 rail 应为浅色透明框: ' + info.railBg);
        else if (!lightPack && !(+m[1] <= 45 && +m[2] <= 45 && +m[3] <= 45)) fails.push('深色主题页 rail 应为深色玻璃: ' + info.railBg);
      } else {
        if (info.railVisible) fails.push('手机主题页不应显示左侧 #pageRail');
        if (!info.subnavVisible) fails.push('手机主题页缺顶部 .tc-subnav');
      }
    } else if (route.startsWith('/etf')) {
      if (!info.hasLegacyForecast) fails.push('ETF 旧页缺 .etf-forecast-card');
      if (!info.hasPeers) fails.push('ETF 旧页缺 #etfPeersModule');
      if (!info.hasPeerPicker) fails.push('ETF 旧页缺走势图标的筛选 #etpChartPicker');
      if (info.peerPickSummaryText !== `选择显示标的：已选 ${info.peerPickChecked}/${info.peerPickInputs}`) fails.push('ETF 旧页走势图筛选摘要格式异常: ' + (info.peerPickSummaryText || '空'));
      if (info.peerPickInputs < 10 || info.peerPickCores < 2 || info.peerPickChecked !== info.peerPickCores) fails.push(`ETF 旧页走势图默认应仅勾选核心标的 core=${info.peerPickCores} checked=${info.peerPickChecked}/${info.peerPickInputs}`);
      if (!info.hasProjPicker) fails.push('ETF 旧页预测图缺独立标的筛选 #etpProjPicker');
      if (info.projPickSummaryText !== `选择显示标的：已选 ${info.projPickChecked}/${info.projPickInputs}`) fails.push('ETF 旧页预测图筛选摘要格式异常: ' + (info.projPickSummaryText || '空'));
      if (info.projPickInputs < 10 || info.projPickCores < 2 || info.projPickChecked !== info.projPickCores) fails.push(`ETF 旧页预测图默认应仅勾选核心标的 core=${info.projPickCores} checked=${info.projPickChecked}/${info.projPickInputs}`);
      if (!info.hasPeerChart) fails.push('ETF 旧页走势图未复用共享 UIKit 对比图组件 .ui-chart-svg');
      if (info.peerChartLines < 2 || info.peerChartLines !== info.peerPickChecked) fails.push(`ETF 旧页走势图默认折线数量应等于已选核心数 ${info.peerChartLines}/${info.peerPickChecked}`);
      if (!info.hasPeerBrush) fails.push('ETF 旧页缺共享组件底部时间轴滑块 .ui-brush');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(info.peerBrushStart || '') || !/^\d{4}-\d{2}-\d{2}$/.test(info.peerBrushEnd || '')) fails.push('ETF 旧页时间轴滑块日期异常: ' + (info.peerBrushStart || '空') + ' ~ ' + (info.peerBrushEnd || '空'));
      if (info.peerRangeBtns !== 4) fails.push('ETF 旧页日期范围快捷按钮数量异常 ' + info.peerRangeBtns);
      if (info.peerRangeActiveText !== '全部') fails.push('ETF 旧页默认日期范围应为全部: ' + (info.peerRangeActiveText || '空'));
      if (!/显示 250\/250 个交易日/.test(info.peerChartSubText || '')) fails.push('ETF 旧页走势图未显示 250 个交易日: ' + (info.peerChartSubText || '空'));
      if (info.peerZoomBtns < 3) fails.push('ETF 旧页纵轴缩放按钮不足 ' + info.peerZoomBtns);
      if (!/^×\d+(\.\d+)?$/.test(info.peerZoomValText || '')) fails.push('ETF 旧页纵轴缩放倍率异常: ' + (info.peerZoomValText || '空'));
      if (!info.zoomTest || info.zoomTest.zoomValAfterText !== '×1.5' || !(info.zoomTest.zoomedH > info.zoomTest.baseH + 20)
        || Math.abs(info.zoomTest.plotRatio - 1.5) > 0.03 || !info.zoomTest.inBounds || info.zoomTest.pathCount < 2
        || info.zoomTest.resetH !== info.zoomTest.baseH || info.zoomTest.resetValText !== '×1') {
        fails.push('ETF 旧页纵轴缩放画布自适应/折线不裁切断言失败: ' + JSON.stringify(info.zoomTest || null));
      }
      if (!info.hasPeerProject) fails.push('ETF 旧页缺多标的追赶与交叉预测区 #etpProject');
      if (!info.peerProjectSvg || !info.peerProjectDedicated) fails.push('ETF 旧页预测图未使用专用组件 .etp-proj-svg（不得复用共享 UIKit 对比图）');
      if (info.peerProjectLines < 2) fails.push('ETF 旧页预测图折线数量异常 ' + info.peerProjectLines);
      if (info.peerProjectTrends !== info.projPickChecked) fails.push(`ETF 旧页预测趋势卡数量应等于预测图已选核心数 ${info.peerProjectTrends}/${info.projPickChecked}`);
      if (!info.peerProjectPairs) fails.push('ETF 旧页缺两两追赶预测卡 #etpProjectPairs');
      if (info.peerProjectPairText.some((t) => !/当前差距/.test(t) || !/追平估算/.test(t) || !/未来 20 日再相遇概率/.test(t) || !/相遇后趋势/.test(t) || !/(触底|触顶|相遇|区间内暂无信号)/.test(t))) {
        fails.push('ETF 旧页两两预测卡缺当前差距/追平估算/再相遇概率/相遇后趋势/事件字段');
      }
      if (!info.peerProjectPairLayout.length || info.peerProjectPairLayout.some((p) => p.stacked < 2 || !p.stackedCol || p.forecastLines < 1 || p.trendLines < 3 || p.tones < 3)) {
        fails.push('ETF 旧页两两预测卡下一次相遇/相遇后趋势未纵向分行或趋势语义色缺失: ' + JSON.stringify(info.peerProjectPairLayout));
      }
      if (!info.peerPairToneProbe || info.peerPairToneProbe.up === info.peerPairToneProbe.down || info.peerPairToneProbe.up === info.peerPairToneProbe.flat || info.peerPairToneProbe.down === info.peerPairToneProbe.flat) {
        fails.push('ETF 旧页配对卡趋势红涨绿跌语义色未区分: ' + JSON.stringify(info.peerPairToneProbe || null));
      }
      if (info.peerMetricActive !== '日内涨幅') fails.push('ETF 旧页走势图默认指标应为日内涨幅，实际: ' + (info.peerMetricActive || '空'));
      if (info.peerProjectMarkerCount < 1) fails.push('ETF 旧页预测图缺触底/触顶/相遇/最新点位标记 .etp-proj-marker');
      if (info.peerProjectMarkerLineCount < info.peerProjectMarkerCount) fails.push(`ETF 旧页预测图标记缺日期虚线 .etp-proj-marker-line ${info.peerProjectMarkerLineCount}/${info.peerProjectMarkerCount}`);
      if (info.peerProjectPivotInlineBad.length) fails.push('ETF 旧页触底/触顶点位文案未直接内联价差或仍含σ/后续震荡: ' + info.peerProjectPivotInlineBad.join(' | '));
      if (info.peerProjectCrossInlineBad.length) fails.push('ETF 旧页相遇点位文案未直接内联价差或仍含后续震荡: ' + info.peerProjectCrossInlineBad.join(' | '));
      if (info.peerProjectForecastInlineBad.length) fails.push('ETF 旧页预计相遇点位文案未直接内联周期/概率: ' + info.peerProjectForecastInlineBad.join(' | '));
      if (!info.peerProjectMarkerLineStyle || Math.abs(info.peerProjectMarkerLineStyle.width - 1.6) > 0.2 || !/^5(?:px)?[,\s]+4(?:px)?$/.test(info.peerProjectMarkerLineStyle.dash || '') || info.peerProjectMarkerLineStyle.opacity < 0.8) fails.push('ETF 旧页预测图竖线应为更明显的虚线(5 4, 1.6, ≥0.8): ' + JSON.stringify(info.peerProjectMarkerLineStyle || null));
      if (!info.peerProjectMarkerKinds.some((k) => /^(bottom|top|cross)$/.test(k))) fails.push('ETF 旧页预测图标记类型异常: ' + info.peerProjectMarkerKinds.join(','));
      if (!info.peerProjectMarkerKinds.includes('signal') || info.peerProjectLatestMarkerCount < 1) fails.push('ETF 旧页预测图缺最新点位标记(.etp-proj-marker-signal): ' + info.peerProjectMarkerKinds.join(','));
      if (!info.peerProjectSignalTexts.every((t) => /[（(].*[）)]/.test(t) && !/最近信号/.test(t))) fails.push('ETF 旧页最新点位标记文案异常: ' + JSON.stringify(info.peerProjectSignalTexts));
      if (!info.peerProjectHighlightOk) fails.push(`ETF 旧页配对卡下一次相遇预测(OU)/相遇后趋势未高亮: ${JSON.stringify({count: info.peerProjectHighlightCount, ok: info.peerProjectHighlightOk})}`);
      if (info.peerProjectMarkerSpanCount < info.peerProjectNonCrossCount) fails.push(`ETF 旧页预测图 A-B 价差连线 .etp-proj-marker-span 数量异常 ${info.peerProjectMarkerSpanCount}/${info.peerProjectNonCrossCount}`);
      if (info.peerProjectCrossCount > 4) fails.push('ETF 旧页聚焦配对关键相遇标记应 ≤4，实际 ' + info.peerProjectCrossCount);
      if (info.peerProjectForecastMarkerCount > 1) fails.push('ETF 旧页预测图预计相遇标记数量异常 ' + info.peerProjectForecastMarkerCount);
      if (!info.peerProjectMarkerAboveHit) fails.push('ETF 旧页预测图标记未位于命中层之上，无法悬停显示价差连线/提示');
      if (!info.peerProjectFocusOptions || info.peerProjectFocusOptions < 1) fails.push('ETF 旧页预测区缺标记聚焦配对下拉 #etpProjFocus 或无配对选项');
      if (!info.peerProjectFocusValue || info.peerProjectFocusHasAll) fails.push('ETF 旧页标记聚焦默认应为首个配对且不应含全部配对选项: ' + JSON.stringify({ value: info.peerProjectFocusValue, hasAll: info.peerProjectFocusHasAll }));
      if (info.peerProjectHasRecentSignalText) fails.push('ETF 旧页预测区仍含多余文案「最近信号」');
      if (!/OU 均值回归预测区（非历史数据）/.test(info.peerProjectForecastText || '')) fails.push('ETF 旧页预测区缺 OU 预测摘要条/非历史数据标注');
      if (!info.peerProjectForecastBand || !/OU 均值回归预测区（非历史数据）/.test(info.peerProjectForecastLabel || '')) fails.push('ETF 旧页预测图缺 OU 预测区背景或顶部标签');
      if (!info.peerProjectOuDashed || info.peerProjectOuLines < 2) fails.push('ETF 旧页预测图缺 OU 均值回归虚线路径（需 ≥2 条 stroke-dasharray="5 4" opacity=0.8）');
      if (!info.xZoomTest || !info.xZoomTest.ok || info.xZoomTest.before.val !== '×1' || info.xZoomTest.before.btns < 3
        || info.xZoomTest.zoomed.val === '×1' || info.xZoomTest.zoomed.path === info.xZoomTest.before.path
        || info.xZoomTest.reset.val !== '×1' || info.xZoomTest.reset.path !== info.xZoomTest.before.path
        || !info.xZoomTest.wheelOk) {
        fails.push('预测图横轴缩放手势/按钮断言失败: ' + JSON.stringify(info.xZoomTest || null));
      }
      if (!info.focusTest || !info.focusTest.ok || !info.focusTest.focused || !info.focusTest.restored
        || info.focusTest.focused.pivots < 1 || info.focusTest.focused.pivots > 12 || info.focusTest.focused.crosses > 4
        || info.focusTest.focused.forecasts > 1
        || info.focusTest.focused.nonCross < 1
        || info.focusTest.focused.lines < info.focusTest.focused.count || info.focusTest.focused.spans < info.focusTest.focused.nonCross
        || !info.focusTest.focused.texts.every((t) => /触底|触顶|相遇/.test(t))
        || !/标记聚焦单对/.test(info.focusTest.focused.sub || '')
        || info.focusTest.before.ou < 2 || !info.focusTest.before.band
        || info.focusTest.restored.ou < 2 || !info.focusTest.restored.band
        || !/OU 均值回归预测区（非历史数据）/.test(info.focusTest.focused.forecast || '')
        || info.focusTest.restored.count !== info.focusTest.before.count || !/标记聚焦单对/.test(info.focusTest.before.sub || '') || !/标记聚焦单对/.test(info.focusTest.restored.sub || '')) {
        fails.push('ETF 旧页标记聚焦交互断言失败: ' + JSON.stringify(info.focusTest || null));
      }
      if (!/触底/.test(info.peerProjectFootText || '') || !/触顶/.test(info.peerProjectFootText || '') || !/不构成任何投资建议/.test(info.peerProjectFootText || '')) fails.push('ETF 旧页预测区口径说明缺触底/触顶/免责声明');
      if (!/未来 20 个工作日推算/.test(info.peerProjectSubText || '')) fails.push('ETF 旧页预测区副标题缺未来 20 个工作日推算');
      if (info.peerProjectOverflow > 1) fails.push('ETF 旧页预测区横向溢出 ' + info.peerProjectOverflow + 'px');
      if (vp.name === 'desktop') {
        if (!info.railVisible) fails.push('桌面旧页缺左侧页内导航 #pageRail');
        if (info.railLeft == null || info.railLeft < 0) fails.push('桌面旧页页内导航左侧位置异常');
        if (info.railLinks < 3) fails.push('桌面旧页页内导航锚点不足 ' + info.railLinks);
        if (info.railIconUnique !== info.railLinks) fails.push(`桌面旧页页内导航图标重复 ${info.railIconUnique}/${info.railLinks}`);
        if (info.railMissingTargets.length) fails.push('桌面旧页页内导航目标缺失: ' + info.railMissingTargets.join(','));
        if (info.mobileRailVisible) fails.push('桌面旧页不应显示顶部 .page-rail-mobile');
      } else {
        if (info.railVisible) fails.push('手机旧页不应显示左侧 #pageRail');
        if (!info.mobileRailVisible) fails.push('手机旧页缺顶部 .page-rail-mobile');
        if (info.mobileRailLinks < 3) fails.push('手机旧页锚点不足 ' + info.mobileRailLinks);
      }
    } else {
      if (vp.name === 'desktop') {
        if (!info.railVisible) fails.push('桌面旧页缺左侧页内导航 #pageRail');
        if (info.railLeft == null || info.railLeft < 0) fails.push('桌面旧页页内导航左侧位置异常');
        if (info.railLinks < 3) fails.push('桌面旧页页内导航锚点不足 ' + info.railLinks);
        if (info.railIconUnique !== info.railLinks) fails.push(`桌面旧页页内导航图标重复 ${info.railIconUnique}/${info.railLinks}`);
        if (info.railMissingTargets.length) fails.push('桌面旧页页内导航目标缺失: ' + info.railMissingTargets.join(','));
        if (info.mobileRailVisible) fails.push('桌面旧页不应显示顶部 .page-rail-mobile');
      } else {
        if (info.railVisible) fails.push('手机旧页不应显示左侧 #pageRail');
        if (!info.mobileRailVisible) fails.push('手机旧页缺顶部 .page-rail-mobile');
        if (info.mobileRailLinks < 3) fails.push('手机旧页锚点不足 ' + info.mobileRailLinks);
      }
    }
  }
  if (errors.length) {
    const uniq = Array.from(new Set(errors));
    fails.push(...uniq.slice(0, 6));
  }
  return { route, kind, vp: vp.name, info, fails };
}

(async () => {
  const { chromium } = loadPlaywright();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let total = 0;
  let failed = 0;
  const allFails = [];
  try {
    for (const vp of VIEWPORTS) {
      for (const [route, kind] of routes) {
        const r = await verifyOne(browser, route, kind, vp, SHOTS);
        total++;
        const n = r.info ? `nav=${r.info.navLinks} pinH=${r.info.pinHeight} track=${r.info.pinHasTrack} overflow=${r.info.pinTextOverflow} rail=${r.info.railVisible}/${r.info.railLinks} railW=${r.info.railWidth} mrail=${r.info.mobileRailVisible}/${r.info.mobileRailLinks} subnav=${r.info.subnavVisible}` : '';
        if (r.fails.length) {
          failed++;
          console.log(`FAIL [${vp.name}] ${route}  ${n}`);
          r.fails.forEach((f) => console.log('   - ' + f));
          allFails.push({ ...r, vpInfo: n });
        } else {
          console.log(`PASS [${vp.name}] ${route}  ${n}`);
        }
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`\nSUMMARY total=${total} failed=${failed}`);
  if (failed) process.exitCode = 1;
})().catch((e) => {
  console.error('verify-ui fatal:', e && e.message ? e.message : e);
  process.exitCode = 2;
});
