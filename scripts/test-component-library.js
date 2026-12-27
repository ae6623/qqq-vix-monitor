'use strict';

/**
 * 组件库注册表、/api/components 接口、/api 页面壳层与页脚入口离线单测。
 * 运行：node scripts/test-component-library.js
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const library = require('../lib/component-library');
const { createComponentRoutes } = require('../server/routes/component-api');
const htmlShell = require('../server/html-shell');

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

function callRoute(route, method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method;
    req.url = urlPath;
    req.headers = { host: '127.0.0.1:8787' };
    const chunks = [];
    let status = 0;
    let headers = {};
    const res = {
      writeHead(s, h) { status = s; headers = h || {}; },
      end(c) {
        if (c != null) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_) { /* ignore */ }
        resolve({ status, headers, text, json });
      },
    };
    route.handleComponents(req, res, new URL(urlPath, 'http://127.0.0.1:8787'))
      .then((handled) => { if (handled === false) resolve({ status: 0, handled: false }); })
      .catch(reject);
  });
}

(async () => {
  await test('注册表必填字段、分类与唯一 ID 完整', () => {
    const data = library.buildComponentLibrary();
    assert.equal(data.ok, true);
    assert.equal(data.api, '/api/components');
    assert.equal(data.page.path, '/api');
    assert.equal(data.page.homeHref, '/etf');
    assert.equal(data.docsSource, 'openspec/specs/components/spec.md');
    assert.equal(data.pageCount, 18);
    assert.equal(data.categories.length, 5);
    assert.equal(data.components.length, 39);
    const ids = new Set();
    const cats = new Set(data.categories.map((c) => c.id));
    assert.equal(cats.size, 5);
    for (const cat of data.categories) {
      assert.ok(cat.label && cat.en && cat.desc, `分类 ${cat.id} 元数据不完整`);
      const actual = data.components.filter((c) => c.category === cat.id).length;
      assert.equal(cat.count, actual, `分类 ${cat.id} 计数不一致`);
    }
    for (const c of data.components) {
      assert.ok(c.id && /^[a-z0-9-]+$/.test(c.id), `组件 ID 非法：${c.id}`);
      assert.ok(!ids.has(c.id), `组件 ID 重复：${c.id}`);
      ids.add(c.id);
      assert.ok(c.name && c.en && c.summary && c.specRef, `组件 ${c.id} 名称/摘要/规范引用缺失`);
      assert.ok(cats.has(c.category), `组件 ${c.id} 分类未知：${c.category}`);
      assert.ok(Array.isArray(c.files) && c.files.length > 0, `组件 ${c.id} 缺少 files`);
      assert.ok(Array.isArray(c.spec) && c.spec.length > 0, `组件 ${c.id} 缺少规范要点`);
      assert.ok(Array.isArray(c.usage) && c.usage.length > 0, `组件 ${c.id} 缺少调用说明`);
      assert.ok(typeof c.example === 'string' && c.example.trim().length > 0, `组件 ${c.id} 缺少调用示例`);
      assert.ok(Array.isArray(c.pages), `组件 ${c.id} pages 必须为数组`);
      assert.ok(Array.isArray(c.tags) && c.tags.length > 0, `组件 ${c.id} 缺少标签`);
      assert.ok(c.scope, `组件 ${c.id} 缺少适用范围`);
      for (const f of c.files) {
        if (f.includes('*')) {
          const dir = path.dirname(f);
          const suffix = path.basename(f).replace(/^\*/, '');
          const absDir = path.join(ROOT, dir);
          assert.ok(fs.existsSync(absDir) && fs.readdirSync(absDir).some((n) => n.endsWith(suffix) || suffix === '.js'), `组件 ${c.id} 通配文件未命中：${f}`);
        } else {
          assert.ok(fs.existsSync(path.join(ROOT, f)), `组件 ${c.id} 文件不存在：${f}`);
        }
      }
    }
  });

  await test('相似 K 线共享组件默认推演周期为未来 5 日', () => {
    const ka = fs.readFileSync(path.join(ROOT, 'public', 'kline-analog.js'), 'utf8');
    assert.ok(ka.includes('const DEFAULT_HORIZON = 5;'), '相似 K 线应统一定义默认推演周期 5');
    assert.ok(ka.includes('horizon: Number(opts.horizon || DEFAULT_HORIZON)'), 'mount 与溢价模块应使用 DEFAULT_HORIZON');
    assert.ok(!/opts\.horizon \|\| 15/.test(ka), '相似 K 线不得再以 15 作为默认推演周期');
    const cd = fs.readFileSync(path.join(ROOT, 'public', 'chandong-signal.js'), 'utf8');
    assert.ok(cd.includes('horizon: prev.horizon,'), '长东信号应透传已选周期，未选时走共享默认 5');
    assert.ok(!/prev\.horizon \|\| 15/.test(cd), '长东信号不得保留 15 日回退默认');
    const cfg = require('../lib/strategies/kline-analog.config');
    assert.equal(cfg.daily.defaultHorizon, 5, '策略配置默认推演周期必须为 5 日');
    const core = require('../lib/strategies/kline-analog-core');
    assert.equal(core.CFG.daily.defaultHorizon, 5, '核心算法默认推演周期必须为 5 日');
    const service = fs.readFileSync(path.join(ROOT, 'lib', 'kline-analog.js'), 'utf8');
    assert.ok(!/horizon = 15/.test(service), '相似 K 线服务层不得保留 15 日默认');
    const routes = fs.readFileSync(path.join(ROOT, 'server', 'routes', 'market-api.js'), 'utf8');
    assert.ok(!/searchParams\.get\('horizon'\) \|\| 15/.test(routes), '相似 K 线接口不得保留 15 日回退');
    const strat = fs.readFileSync(path.join(ROOT, 'lib', 'strategies', 'kline-analog.js'), 'utf8');
    assert.ok(!/ctx\.horizon \|\| 15/.test(strat), '相似 K 线策略适配器不得保留 15 日默认');
    const cal = fs.readFileSync(path.join(ROOT, 'scripts', 'backtest-kline-analog.js'), 'utf8');
    assert.ok(!/horizon = 15/.test(cal), 'Walk-Forward 校准不得默认 15 日');
    const sched = fs.readFileSync(path.join(ROOT, 'server', 'scheduler.js'), 'utf8');
    assert.ok(!/runCalibration\('QQQ', 30, 15\)/.test(sched), '定时校准不得写死 15 日');
  });

  await test('相似 K 线解释语义着色、判定价格高亮与压力/支撑线配色', () => {
    const ka = fs.readFileSync(path.join(ROOT, 'public', 'kline-analog.js'), 'utf8');
    assert.ok(ka.includes("const DIR_UP_ARROW = '⬆️';") && ka.includes("const DIR_DOWN_ARROW = '⬇️';"), '缺少方向箭头常量');
    assert.ok(ka.includes('([$¥]\\d+(?:\\.\\d+)?)'), '缺少价格高亮匹配正则');
    assert.ok(ka.includes('class="ka-txt-price"'), '价格必须渲染为 .ka-txt-price 高亮');
    assert.ok(ka.includes('ka-txt-up') && ka.includes('ka-txt-down'), '缺少多空/方向语义类');
    assert.ok(ka.includes("if (word === '空转多')") && ka.includes("if (word === '多转空')"), '空转多/多转空需分别着色');
    assert.ok(ka.includes("if (key === 'resistance') return { color: 'var(--c-down)'"), '日 K 压力线必须为绿色 --c-down');
    assert.ok(ka.includes("if (key === 'support') return { color: 'var(--c-up)'"), '日 K 支撑线必须为红色 --c-up');
    assert.ok(ka.includes("const col = lv.key === 'resistance' ? 'var(--c-down)' : 'var(--c-up)';"), '15m 压力线必须为绿色、支撑线为红色');
    assert.ok(ka.includes('explainTextHtml(pat.what') && ka.includes('explainTextHtml(pat.how)'), '解释说明与判定依据必须经富文本渲染');
    assert.ok(ka.includes('biasToneClass(c.bias, c.statusLabel)'), '候选形态芯片必须按方向/多空着色');
    assert.ok(ka.includes('withDirectionArrow(statusLabel)'), '顶部状态必须追加方向箭头');
    const css = fs.readFileSync(path.join(ROOT, 'public', 'kline-analog.css'), 'utf8');
    assert.ok(css.includes('.ka-txt-up') && css.includes('.ka-txt-down'), '缺少语义着色样式');
    assert.ok(css.includes('.ka-txt-price') && css.includes('background: var(--c-fib-bg);') && css.includes('color: var(--c-fib-ink);'), '价格高亮必须复用斐波那契高对比语义 token');
    assert.ok(css.includes('.ka-cand-chip.ka-txt-up') && css.includes('.ka-cand-chip.ka-txt-down'), '候选芯片边框需跟随方向语义色');
  });

  await test('组件截图文件存在且注册路径合法', () => {
    const data = library.buildComponentLibrary();
    const withImages = data.components.filter((c) => c.image);
    assert.equal(withImages.length, 21);
    for (const c of withImages) {
      assert.ok(c.image.startsWith('/component-library/') && c.image.endsWith('.jpg'), `${c.id} 截图路径非法：${c.image}`);
      assert.ok(c.imageAlt, `${c.id} 缺少截图 alt`);
      const abs = path.join(ROOT, 'public', c.image.replace(/^\//, ''));
      assert.ok(fs.existsSync(abs), `${c.id} 截图不存在：${abs}`);
      assert.ok(fs.statSync(abs).size > 4000, `${c.id} 截图文件过小：${abs}`);
    }
    const noImages = data.components.filter((c) => !c.image);
    assert.equal(noImages.length, 18);
    for (const c of noImages) assert.ok(c.global, `${c.id} 无截图时应提供 global 代码入口`);
  });

  await test('注册表 JSON 缓存与加载顺序/铁律/维护流程存在', () => {
    const raw = library.getComponentLibraryJson();
    assert.equal(raw, library.getComponentLibraryJson(), 'JSON 响应应命中缓存');
    const data = JSON.parse(raw);
    assert.ok(data.generatedAt && !Number.isNaN(Date.parse(data.generatedAt)));
    assert.equal(data.loadingOrder.length, 5);
    assert.equal(data.rules.length, 5);
    assert.equal(data.maintenance.length, 4);
    assert.ok(data.updateHint.includes('lib/component-library.js'));
    assert.ok(data.components.some((c) => c.id === 'strategy-guide'));
    assert.ok(data.components.some((c) => c.id === 'strategy-contract'));
    assert.ok(data.components.some((c) => c.id === 'site-notice'));
    assert.ok(data.components.some((c) => c.id === 'site-view-prefs'));
  });

  await test('GET /api/components 返回 JSON，HEAD/405/未匹配路径行为正确', async () => {
    const route = createComponentRoutes();
    const get = await callRoute(route, 'GET', '/api/components');
    assert.equal(get.status, 200);
    assert.equal(get.headers['Content-Type'], 'application/json; charset=utf-8');
    assert.equal(get.headers['Cache-Control'], 'no-store');
    assert.equal(get.json.ok, true);
    assert.equal(get.json.components.length, 39);
    assert.equal(get.json.categories.length, 5);
    assert.equal(get.json.page.path, '/api');

    const head = await callRoute(route, 'HEAD', '/api/components');
    assert.equal(head.status, 200);
    assert.equal(head.text, '');
    assert.equal(head.headers['Content-Type'], 'application/json; charset=utf-8');

    const post = await callRoute(route, 'POST', '/api/components', {});
    assert.equal(post.status, 405);
    assert.equal(post.json.ok, false);

    const other = await callRoute(route, 'GET', '/api/other');
    assert.equal(other.handled, false);
    assert.equal(other.status, 0);
  });

  await test('api.html 页面壳层、加载顺序与无自动折叠容器', () => {
    const raw = fs.readFileSync(path.join(ROOT, 'public', 'api.html'), 'utf8');
    assert.ok(raw.includes('<!-- SHELL:HEAD -->') && raw.includes('<!-- SHELL:SCRIPTS -->'));
    assert.ok(raw.includes('<header class="topbar"></header>'));
    assert.ok(raw.includes('id="apiTicker"'));
    assert.ok(raw.includes('id="componentLibraryApp"'));
    assert.ok(raw.includes('id="clHero"') && raw.includes('id="clCatalog"') && raw.includes('id="clDocs"'));
    for (const id of ['clHero', 'clCatalog', 'clDocs']) {
      assert.ok(raw.includes(`id="${id}" class="card`) && raw.includes('data-no-fold'), `${id} 缺少 data-no-fold`);
    }
    assert.ok(/<div id="componentLibraryApp"[\s\S]*<section id="clHero"[\s\S]*<\/section>[\s\S]*<\/main>/.test(raw), 'section 必须包裹在 componentLibraryApp 容器内避免自动折叠');
    assert.ok(raw.includes('<noscript>') && raw.includes('/api/components'));

    const rendered = htmlShell.renderPage('api.html');
    assert.ok(!rendered.includes('<!-- SHELL:HEAD -->') && !rendered.includes('<!-- SHELL:SCRIPTS -->'));
    assert.ok(rendered.includes('/assets/bundle/core.css') && rendered.includes('/assets/bundle/theme-ui.css') && rendered.includes('/assets/bundle/core.js'), '合并模式应注入核心 bundle');
    assert.ok(rendered.includes('href="/component-library.css"') && rendered.includes('src="/component-library.js"'));
    assert.ok(rendered.indexOf('/component-library.css') < rendered.indexOf('/assets/bundle/theme-ui.css'), '页面私有 CSS 应在主题 CSS 之前');
    const prevBundle = process.env.NO_ASSET_BUNDLE;
    process.env.NO_ASSET_BUNDLE = '1';
    try {
      const unbundled = htmlShell.renderPage('api.html');
      const expectedCss = ['/styles/layers.css', '/styles/ui-primitives.css', '/themes.css', '/site-header.css', '/site-footer.css', '/strategy-guide.css', '/component-library.css'];
      const expectedJs = ['/core/app-runtime.js', '/core/ui-primitives.js', '/core/chart-time-brush.js', '/site-config.js', '/site-footer.js', '/nav.js', '/site-module-fold.js', '/strategy-guide.js', '/component-library.js'];
      for (const asset of expectedCss) assert.ok(unbundled.includes(`href="${asset}"`), `api.html 缺少样式 ${asset}`);
      for (const asset of expectedJs) assert.ok(unbundled.includes(`src="${asset}"`), `api.html 缺少脚本 ${asset}`);
    } finally {
      if (prevBundle == null) delete process.env.NO_ASSET_BUNDLE;
      else process.env.NO_ASSET_BUNDLE = prevBundle;
    }
  });

  await test('服务端路由与静态 MIME 已登记组件库页/接口/图片', () => {
    const pages = fs.readFileSync(path.join(ROOT, 'server', 'routes', 'pages.js'), 'utf8');
    assert.ok(pages.includes("url.pathname === '/api'") && pages.includes("serveShellPage(req, res, 'api.html')"));
    const server = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
    assert.ok(server.includes("require('./server/routes/component-api')"));
    assert.ok(server.includes('components.handleComponents'));
    assert.ok(server.indexOf('strategy.handleStrategy') < server.indexOf('components.handleComponents'));
    assert.ok(server.indexOf('components.handleComponents') < server.indexOf('market.handleMarket'));
    const middleware = fs.readFileSync(path.join(ROOT, 'server', 'middleware.js'), 'utf8');
    assert.ok(middleware.includes("'.jpg': 'image/jpeg'"));
    assert.ok(htmlShell.PAGE_SHELL['api.html'].css.includes('component-library.css'));
    assert.ok(htmlShell.PAGE_SHELL['api.html'].js.includes('component-library.js'));
  });

  await test('SITE_CONFIG.AUX_PAGES 与 nav 兜底支持 /api', () => {
    const code = fs.readFileSync(path.join(ROOT, 'public', 'site-config.js'), 'utf8');
    const sandbox = {};
    new Function('window', code)(sandbox);
    const cfg = sandbox.SITE_CONFIG;
    assert.ok(cfg && cfg.AUX_PAGES && cfg.AUX_PAGES['/api'], 'SITE_CONFIG 缺少 AUX_PAGES["/api"]');
    const aux = cfg.AUX_PAGES['/api'];
    assert.equal(aux.href, '/api');
    assert.equal(aux.showLive, false);
    assert.equal(aux.showRefresh, false);
    assert.equal(aux.tickerId, 'apiTicker');
    assert.equal(aux.tickerMarquee, false);
    assert.ok(cfg.ANALYTICS_MODULES.clHero && cfg.ANALYTICS_MODULES.clCatalog && cfg.ANALYTICS_MODULES.clDocs);

    const nav = fs.readFileSync(path.join(ROOT, 'public', 'nav.js'), 'utf8');
    assert.ok(nav.includes('CFG.AUX_PAGES'));
    assert.ok(nav.includes("curTab.showLive !== false"));
    assert.ok(nav.includes("curTab.showRefresh === false ? undefined : 'refreshBtn'"));
    assert.ok(nav.includes('curTab.tickerMarquee !== false'));
    new Function(nav);
  });

  await test('页脚包含分组后的策略说明与组件库入口且免责声明仍为最后子元素', () => {
    const footer = fs.readFileSync(path.join(ROOT, 'public', 'site-footer.js'), 'utf8');
    assert.ok(footer.includes('class="foot-guide-links"'));
    assert.ok(footer.includes('id="footStrategyGuide"'));
    assert.ok(footer.includes('id="footComponentLibrary"'));
    assert.ok(footer.includes('SiteQuery.append') && footer.includes("'/api'"));
    const tpl = footer.slice(footer.indexOf('<div class="site-foot-inner">'), footer.indexOf('</div>`;'));
    const order = ['id="appVer"', 'class="foot-guide-links"', 'id="footStrategyGuide"', 'id="footComponentLibrary"', 'id="visitCount"', 'id="topModule"', 'id="topTheme"'];
    let last = -1;
    for (const token of order) {
      const at = tpl.indexOf(token);
      assert.ok(at > last, `页脚顺序异常：${token}`);
      last = at;
    }
    assert.ok(tpl.lastIndexOf('${noticeHtml}') > tpl.lastIndexOf('id="topTheme"'), '免责声明必须为页脚最后一个子元素');
    assert.ok(footer.includes('id="footerNotice" role="note"'));
    const css = fs.readFileSync(path.join(ROOT, 'public', 'site-footer.css'), 'utf8');
    assert.ok(css.includes('.site-foot .foot-guide-links'));
    assert.ok(css.includes('.site-foot a.sg-entry'));
  });

  await test('页面脚本语法正确且不复用元数据硬编码', () => {
    const code = fs.readFileSync(path.join(ROOT, 'public', 'component-library.js'), 'utf8');
    new Function(code);
    assert.ok(code.includes("'/api/components'"));
    assert.ok(code.includes('SiteQuery.append'));
    assert.ok(code.includes('data-cl-cat') && code.includes('data-cl-reset') && code.includes('data-cl-retry'));
    assert.ok(code.includes('clHomeTop') && code.includes('clHomeBottom') && code.includes('clHomeDocs'));
    assert.ok(!/const\s+COMPONENTS\s*=/.test(code), '页面不得复制组件注册表');
    const css = fs.readFileSync(path.join(ROOT, 'public', 'component-library.css'), 'utf8');
    assert.ok(css.includes('.cl-app [hidden]'), '缺少 hidden 兜底规则');
    assert.ok(css.includes('@media (max-width: 900px)') && css.includes('@media (max-width: 640px)'));
  });

  await test('规范文档已登记组件库单一来源与 /api 清单', () => {
    const spec = fs.readFileSync(path.join(ROOT, 'openspec', 'specs', 'components', 'spec.md'), 'utf8');
    assert.ok(spec.includes('lib/component-library.js'), '组件规范缺少注册表来源');
    assert.ok(spec.includes('/api/components'), '组件规范缺少 JSON 接口');
    assert.ok(spec.includes('footComponentLibrary'), '组件规范缺少页脚组件库入口');
    assert.ok(spec.includes('18 页') || spec.includes('组件库页'), '组件规范缺少 18 页口径');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
})();
