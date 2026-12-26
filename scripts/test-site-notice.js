'use strict';

/**
 * 全站信息提示弹框与配置离线单测。
 * 运行：node scripts/test-site-notice.js
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const config = require('../lib/config');
const htmlShell = require('../server/html-shell');
const { createOpsRoutes } = require('../server/routes/ops-api');

const ROOT = path.join(__dirname, '..');
const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 5).join('\n      ') : e}`);
  }
}

function callRoute(route, method, urlPath) {
  return new Promise((resolve, reject) => {
    const req = { method, url: urlPath, headers: { host: '127.0.0.1:8787' } };
    let status = 0;
    let headers = {};
    let text = '';
    const res = {
      writeHead(s, h) { status = s; headers = h || {}; },
      end(c) { if (c != null) text += Buffer.isBuffer(c) ? c.toString('utf8') : String(c); resolve({ status, headers, text }); },
    };
    route.handleOps(req, res, new URL(urlPath, 'http://127.0.0.1:8787')).catch(reject);
  });
}

(async () => {
  await test('配置 SCHEMA 登记全局信息提示分组与多行标记', () => {
    const items = config.listConfig();
    const text = items.find((it) => it.key === 'SITE_NOTICE_TEXT');
    const url = items.find((it) => it.key === 'SITE_NOTICE_URL');
    assert.ok(text && url, '缺少 SITE_NOTICE_TEXT / SITE_NOTICE_URL');
    assert.equal(text.group, '全局信息提示');
    assert.equal(url.group, '全局信息提示');
    assert.equal(text.multiline, true);
    assert.equal(url.multiline, false);
    assert.equal(text.secret, false);
    assert.equal(text.restart, false);
    assert.equal(url.secret, false);
    assert.equal(url.restart, false);
    const notice = config.getSiteNotice();
    assert.deepEqual(Object.keys(notice).sort(), ['enabled', 'text', 'url']);
    assert.equal(notice.enabled, !!notice.text);
  });

  await test('normalizeNoticeUrl 仅接受 http(s) 与站内根路径', () => {
    assert.equal(config.normalizeNoticeUrl(''), '');
    assert.equal(config.normalizeNoticeUrl('   '), '');
    assert.equal(config.normalizeNoticeUrl('https://example.com/status?x=1#top'), 'https://example.com/status?x=1#top');
    assert.equal(config.normalizeNoticeUrl('http://127.0.0.1:8787/etf'), 'http://127.0.0.1:8787/etf');
    assert.equal(config.normalizeNoticeUrl('/etf'), '/etf');
    assert.equal(config.normalizeNoticeUrl('/foo?x=1#y'), '/foo?x=1#y');
    for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'ftp://example.com/x', '//evil.example/x', 'not a url']) {
      assert.throws(() => config.normalizeNoticeUrl(bad), /信息提示网址/, `应拒绝 ${bad}`);
    }
  });

  await test('多行 SITE_NOTICE_TEXT 在 .env 中可安全往返且不影响普通配置', () => {
    const text = '第一行提示\n第二行 "带引号" 与 \\ 反斜杠 #井号\n第三行';
    const map = {
      SITE_NOTICE_TEXT: text,
      SITE_NOTICE_URL: 'https://example.com/deploy?x=1&y=2',
      PORT: '8787',
      AI_CUSTOM_PROMPT: 'keep literal \\n here',
      UNKNOWN_EXTRA: 'keep-me',
    };
    const rendered = config.renderEnvText(map);
    assert.ok(rendered.includes('SITE_NOTICE_TEXT="第一行提示\\n第二行 \\"带引号\\" 与 \\\\ 反斜杠 #井号\\n第三行"'));
    const parsed = config.parseEnv(rendered);
    assert.equal(parsed.SITE_NOTICE_TEXT, text);
    assert.equal(parsed.SITE_NOTICE_URL, map.SITE_NOTICE_URL);
    assert.equal(parsed.PORT, '8787');
    assert.equal(parsed.AI_CUSTOM_PROMPT, 'keep literal \\n here');
    assert.equal(parsed.UNKNOWN_EXTRA, 'keep-me');
  });

  await test('前端 SiteNotice 网址校验与弹框静态契约', () => {
    const code = fs.readFileSync(path.join(ROOT, 'public', 'site-notice.js'), 'utf8');
    const sandbox = {};
    new Function('window', code)(sandbox);
    assert.ok(sandbox.SiteNotice && typeof sandbox.SiteNotice.refresh === 'function');
    assert.ok(typeof sandbox.SiteNotice.open === 'function' && typeof sandbox.SiteNotice.close === 'function');
    const norm = sandbox.SiteNotice._test && sandbox.SiteNotice._test.normalizeNoticeUrl;
    assert.equal(typeof norm, 'function');
    assert.equal(norm('https://example.com/a?b=1'), 'https://example.com/a?b=1');
    assert.equal(norm('http://127.0.0.1:8787/etf'), 'http://127.0.0.1:8787/etf');
    assert.equal(norm('/etf'), '/etf');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://example.com', '//evil.example/x', '']) {
      assert.equal(norm(bad), '', `前端应拒绝 ${bad}`);
    }
    assert.ok(code.includes("fetch(SOURCE"), '应请求 /api/site-notice');
    assert.ok(code.includes('textContent'), '文案必须用 textContent 防注入');
    assert.ok(code.includes('target="_self"'), '链接必须在当前页跳转');
    assert.ok(code.includes('aria-modal="true"') && code.includes('role="alertdialog"'));
    assert.ok(code.includes("'Escape'"));
    assert.ok(code.includes('site-notice-open'));
    const css = fs.readFileSync(path.join(ROOT, 'public', 'site-notice.css'), 'utf8');
    assert.ok(!/!important/.test(css), 'site-notice.css 禁止 !important');
    assert.ok(!/#[0-9a-fA-F]{3,6}\b/.test(css), 'site-notice.css 禁止硬编码 Hex');
    assert.ok(css.includes('z-index: 1500') && css.includes('@media (max-width: 640px)'));
  });

  await test('共享壳层将 SiteNotice 注入全部旧页与五主题页', () => {
    assert.ok(htmlShell.THEME_CSS.includes('site-notice.css'));
    assert.ok(htmlShell.BASE_JS.includes('site-notice.js'));
    assert.ok(htmlShell.THEMED_COMMON_CSS.includes('site-notice.css'));
    assert.ok(htmlShell.THEMED_POST_JS.includes('site-notice.js'));
    assert.ok(htmlShell.THEME_CSS.indexOf('site-notice.css') === htmlShell.THEME_CSS.indexOf('site-settings.css') + 1);
    assert.ok(htmlShell.BASE_JS.indexOf('site-notice.js') === htmlShell.BASE_JS.indexOf('site-settings.js') + 1);
    assert.ok(htmlShell.THEMED_COMMON_CSS.indexOf('site-notice.css') === htmlShell.THEMED_COMMON_CSS.indexOf('site-settings.css') + 1);
    assert.ok(htmlShell.THEMED_POST_JS.indexOf('site-notice.js') === htmlShell.THEMED_POST_JS.indexOf('site-settings.js') + 1);
    const prev = process.env.NO_ASSET_BUNDLE;
    process.env.NO_ASSET_BUNDLE = '1';
    try {
      const legacy = htmlShell.renderPage('etf.html');
      assert.ok(legacy.includes('href="/site-notice.css"') && legacy.includes('src="/site-notice.js"'));
      assert.ok(legacy.indexOf('src="/site-settings.js"') < legacy.indexOf('src="/site-notice.js"'));
      const api = htmlShell.renderPage('api.html');
      assert.ok(api.includes('href="/site-notice.css"') && api.includes('src="/site-notice.js"'));
      const themed = htmlShell.renderThemedPage('v5-cyberhud.html');
      assert.ok(themed.includes('href="/site-notice.css"') && themed.includes('src="/site-notice.js"'));
    } finally {
      if (prev == null) delete process.env.NO_ASSET_BUNDLE;
      else process.env.NO_ASSET_BUNDLE = prev;
    }
    const bundledLegacy = htmlShell.renderPage('etf.html');
    assert.ok(bundledLegacy.includes('/assets/bundle/theme-ui.css') && bundledLegacy.includes('/assets/bundle/core.js'));
    const bundledThemed = htmlShell.renderThemedPage('v5-cyberhud.html');
    assert.ok(bundledThemed.includes('/assets/bundle/themed-common.css') && bundledThemed.includes('/assets/bundle/themed-post.js'));
    const bundle = htmlShell.getAssetBundle('theme-ui.css');
    assert.ok(bundle.raw.toString('utf8').includes('=== site-notice.css ==='));
    const jsBundle = htmlShell.getAssetBundle('core.js');
    assert.ok(jsBundle.raw.toString('utf8').includes('=== site-notice.js ==='));
    const themedJs = htmlShell.getAssetBundle('themed-post.js');
    assert.ok(themedJs.raw.toString('utf8').includes('=== site-notice.js ==='));
  });

  await test('GET /api/site-notice 只返回提示字段并禁用缓存，POST 返回 405', async () => {
    const route = createOpsRoutes({
      getMemoryInfo: () => ({ cacheAgeMs: 1 }),
      cacheStats: () => ({}),
      restart: { inProgress: false, scheduled: false, lastAt: 0 },
      scheduleRestart() {},
    });
    const orig = config.getSiteNotice;
    config.getSiteNotice = () => ({ text: '维护中\n请稍后', url: 'https://example.com/status', enabled: true });
    try {
      const res = await callRoute(route, 'GET', '/api/site-notice');
      assert.equal(res.status, 200);
      assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8');
      assert.equal(res.headers['Cache-Control'], 'no-store');
      assert.deepEqual(JSON.parse(res.text), { text: '维护中\n请稍后', url: 'https://example.com/status', enabled: true });
    } finally {
      config.getSiteNotice = orig;
    }
    const empty = await callRoute(route, 'GET', '/api/site-notice');
    assert.equal(empty.status, 200);
    const emptyBody = JSON.parse(empty.text);
    assert.deepEqual(Object.keys(emptyBody).sort(), ['enabled', 'text', 'url']);
    assert.equal(emptyBody.enabled, !!emptyBody.text);
    const post = await callRoute(route, 'POST', '/api/site-notice');
    assert.equal(post.status, 405);
  });

  await test('设置面板与样式支持 multiline 文本域', () => {
    const js = fs.readFileSync(path.join(ROOT, 'public', 'site-settings.js'), 'utf8');
    assert.ok(js.includes('it.multiline') && js.includes('<textarea class="cfg-input cfg-textarea"'));
    const css = fs.readFileSync(path.join(ROOT, 'public', 'site-settings.css'), 'utf8');
    assert.ok(css.includes('.cfg-textarea'));
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
})();
