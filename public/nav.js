'use strict';

/**
 * 全站统一顶部 + 底部组件（Header + Nav + 页脚版本号 + 页面指标插槽，单一事实来源）
 * 新增/调整 Tab 或修改公共结构只需改本文件：
 *   1. 统一渲染 <header class="topbar">（品牌、标题/副标题、状态灯、更新时间、可选 QQQ 叠加开关、刷新按钮）
 *   2. 统一渲染 <nav class="top-nav ticker-nav"> 并保留右侧页面指标插槽（各页面 JS 自行注入）
 *   3. 统一渲染页面底部 <footer class="site-foot">（部署版本号），所有页面自动显示
 *   4. 内置 ?sharecode= 持久化 + 点击兜底 + 移动端激活 Tab 自动居中滚动
 */
(() => {
  const APP_VERSION = 'v1.2.0 · 2026-12-15 · Release 1.2.0（全站 11 模块）';

  // 0. 全站主题切换（纯展示层：只改 html[data-theme] 与 localStorage，不触碰业务逻辑）
  const THEMES = [
    { id: 'default', name: '默认暗色', hint: '原始星空布局' },
    { id: 'editorial', name: 'V1 研究年鉴', hint: '白底年报风 · 细线分栏' },
    { id: 'terminal', name: 'V2 精密终端', hint: 'Linear 哑光黑 · 数据密表' },
    { id: 'briefing', name: 'V3 私财简报', hint: '暖纸衬线 · 投行研报' },
    { id: 'tqqq', name: 'V4 TQQQ 十年', hint: '酸黄顶带 · 黑框硬阴影' },
    { id: 'cyberhud', name: 'V5 赛博 HUD', hint: '深空金边 · 发光面板' },
  ];
  const THEME_KEY = '__dashboard_theme';
  const DEFAULT_THEME = 'cyberhud';
  const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES.find((t) => t.id === DEFAULT_THEME) || THEMES[0];
  const applyTheme = (id) => {
    const t = themeById(id);
    if (t.id === 'default') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.dataset.theme = t.id;
    return t;
  };
  const PACK_THEME_PATHS = {
    editorial: '/etf/editorial',
    terminal: '/etf/terminal',
    briefing: '/etf/briefing',
    tqqq: '/etf/tqqq',
    cyberhud: '/etf/cyberhud',
  };
  let curTheme = THEMES[0];
  let qTheme = '';
  try {
    qTheme = new URLSearchParams(location.search).get('theme') || '';
    const saved = qTheme || localStorage.getItem(THEME_KEY);
    if (qTheme) localStorage.setItem(THEME_KEY, qTheme);
    curTheme = applyTheme(saved || DEFAULT_THEME);
  } catch { curTheme = applyTheme(DEFAULT_THEME); }
  const normPathForTheme = (p) => String(p || '/').replace(/\/+$/, '') || '/';
  const onOldEtfPage = normPathForTheme(location.pathname) === '/etf';
  if (onOldEtfPage && PACK_THEME_PATHS[curTheme.id]) {
    const q = new URLSearchParams(location.search);
    q.delete('theme');
    const qsLeft = q.toString();
    location.replace(PACK_THEME_PATHS[curTheme.id] + (qsLeft ? '?' + qsLeft : '') + location.hash);
    return;
  }

  const TABS = [
    {
      href: '/etf', label: '纳指ETF', aliases: ['/etf.html'],
      title: '纳指 ETF', titleSub: '溢价与申赎监控',
      sub: '国泰 513100 · 华夏 513300 · 景顺纳指科技 159509 · 实时溢价 / 申赎限购 / 成交拥挤度 / QQQ 叠加',
      hasQqq: true, tickerId: 'etfTicker',
    },
    {
      href: '/leading', label: '纳指监控', aliases: ['/leading.html'],
      title: '纳指', titleSub: '先行监控',
      sub: '半导体先行 · 市场广度 · 信用利差 · 美元/实际利率',
      hasQqq: true, tickerId: 'leadingTicker',
    },
    {
      href: '/institutional', label: '机构', aliases: ['/institutional.html'],
      title: '机构持仓', titleSub: 'Smart Money',
      sub: 'CFTC 官方周度 TFF 持仓 · 7 大机构风格因子 · 36 条金融/AI 动态',
      hasQqq: true, tickerId: 'instTicker',
    },
    {
      href: '/', label: '波动率', aliases: ['/vol', '/vol.html'],
      title: '波动率', titleSub: '实时监控',
      sub: 'CNN 市场情绪 · VIX / VVIX / VXN · 期限结构 · QQQ 日内',
      hasQqq: false, tickerId: 'volTicker',
    },
    {
      href: '/m5', label: 'M5+ 策略', aliases: ['/index.html'],
      title: 'M5+ 策略', titleSub: '风控看板',
      sub: '2 技术灯 + 3 宏观灯 + 左侧试仓 · 五档仓位 · 利润安全池',
      hasQqq: false, tickerId: 'ticker', tickerClass: 'ticker-items',
    },
    {
      href: '/liquidity', label: '全球流动性', aliases: ['/liquidity.html'],
      title: '全球流动性', titleSub: '宏观监控',
      sub: '美联储净流动性 · SOFR / TGA / ON RRP · 美债收益率曲线 · 信用利差',
      hasQqq: true, tickerId: 'liqTicker',
    },
    {
      href: '/cta', label: 'CTA 动量', aliases: ['/cta.html'],
      title: 'CTA 动量', titleSub: '监控',
      sub: '趋势分 · 突破通道 · 波动目标仓位 · 跨资产',
      hasQqq: true, tickerId: 'ctaTicker',
    },
    {
      href: '/commodities', label: '大宗', aliases: ['/commodities.html'],
      title: '大宗商品', titleSub: '贵金属监控',
      sub: '原油 · 黄金 · 白银 · 铜 · 裂解价差与 QQQ 相关性',
      hasQqq: true, tickerId: 'commTicker',
    },
    {
      href: '/fed', label: '美联储', aliases: ['/fed.html'],
      title: '美联储', titleSub: '利率监控',
      sub: '降息/加息期货定价 · 2Y−EFFR 利差 · 短端预期曲线 · 双重使命（PCE & 就业）',
      hasQqq: true, tickerId: 'fedTicker',
    },
    {
      href: '/buybacks', label: '美债回购', aliases: ['/buybacks.html'],
      title: '美债回购', titleSub: '长端监控',
      sub: '美国财政部 Buybacks · 流动性支持 vs 现金管理 · 10Y–30Y 长端托底 · 一级交易商抛压',
      hasQqq: true, tickerId: 'bbTicker',
    },
    {
      href: '/lihuo', label: '九紫离火', aliases: ['/lihuo.html'],
      title: '九紫离火', titleSub: '水命专属监控',
      sub: '下元九运离卦 ☲ · 坎水命格水火既济择日 · 今日农历干支与黄道吉时 · 六大离火资产强弱',
      hasQqq: true, tickerId: 'lihuoTicker',
    },
  ];

  const SS_KEY = '__dashboard_share_qs';
  let qs = location.search || '';
  try {
    if (qs && /[?&]sharecode=/i.test(qs)) {
      sessionStorage.setItem(SS_KEY, qs);
    } else if (!qs) {
      const saved = sessionStorage.getItem(SS_KEY);
      if (saved && /[?&]sharecode=/i.test(saved)) {
        qs = saved;
        try {
          history.replaceState(null, '', location.pathname + qs + location.hash);
        } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }

  const normPath = (p) => {
    const s = String(p || '/').replace(/\/+$/, '');
    return s || '/';
  };
  const curPath = normPath(location.pathname);

  const isActiveTab = (tab) => {
    if (normPath(tab.href) === curPath) return true;
    return Array.isArray(tab.aliases) && tab.aliases.some((a) => normPath(a) === curPath);
  };

  const curTab = TABS.find(isActiveTab) || TABS[0];

  // 1. 统一渲染顶部 <header class="topbar">
  const header = document.querySelector('header.topbar');
  if (header) {
    const qqqBtn = curTab.hasQqq
      ? `<button class="qqq-toggle" id="qqqToggle" type="button" aria-pressed="true" title="在展开图中叠加 QQQ 累计涨跌（右轴）">
          <span class="qqq-toggle-track"><span class="qqq-toggle-knob"></span></span>
          <span>QQQ 叠加</span>
        </button>`
      : '';
    header.innerHTML = `
      <div class="brand">
        <img class="brand-mark brand-logo" src="/logo.png" alt="落雨" width="46" height="46">
        <div>
          <h1><span class="brand-site">落雨</span><span class="brand-dot"></span>${curTab.title} <span>${curTab.titleSub}</span></h1>
          <p class="brand-sub">${curTab.sub}</p>
        </div>
      </div>
      <div class="top-actions">
        <div class="live-pill" id="livePill"><span class="dot"></span><span id="liveText">连接中</span></div>
        <div class="asof" id="asof">--</div>
        ${qqqBtn}
        <button class="refresh-btn cfg-btn" id="cfgBtn" type="button" title="设置 API Key 与运行配置（脱敏显示，可显示/修改）" aria-label="设置">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.54a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.65a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.46 9c.14.38.4.7.74.93.3.19.65.29 1 .29H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <span class="cfg-btn-label">设置</span>
        </button>
        <button class="refresh-btn" id="refreshBtn" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          刷新
        </button>
        <label class="theme-select-wrap" title="界面主题（整页样式随主题切换）">
          <span class="theme-select-label" aria-hidden="true">主题</span>
          <select class="theme-select" id="themeSelect" aria-label="界面主题">
            ${THEMES.map((t) => `<option value="${t.id}"${t.id === curTheme.id ? ' selected' : ''}>${t.name}</option>`).join('')}
          </select>
        </label>
      </div>
    `;
    const themeSelect = header.querySelector('#themeSelect');
    if (themeSelect) {
      themeSelect.addEventListener('change', () => {
        curTheme = applyTheme(themeSelect.value);
        try { localStorage.setItem(THEME_KEY, curTheme.id); } catch { /* ignore */ }
        themeSelect.blur();
        if (onOldEtfPage && PACK_THEME_PATHS[curTheme.id]) {
          const q = new URLSearchParams(location.search);
          q.delete('theme');
          const qsLeft = q.toString();
          location.href = PACK_THEME_PATHS[curTheme.id] + (qsLeft ? '?' + qsLeft : '') + location.hash;
        }
      });
    }
  }

  // 2. 页面底部统一页脚：部署版本号（所有页面自动显示，禁止各页手写）
  const siteFoot = document.createElement('footer');
  siteFoot.className = 'site-foot';
  siteFoot.innerHTML = `<span class="ver-pill" id="appVer" title="当前部署版本">${APP_VERSION}</span>`;
  document.body.appendChild(siteFoot);

  // 2.5 全站设置面板：按分组块整体保存 + 自动备份 + 重启失败回滚
  (function initConfigPanel() {
    const cfgBtn = document.getElementById('cfgBtn');
    if (!cfgBtn) return;
    const esc = (s) => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const SRC_LABEL = { db: 'SQLite', '.env': '.env', env: '环境变量', unset: '未配置' };
    const modal = document.createElement('div');
    modal.className = 'cfg-modal';
    modal.id = 'cfgModal';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="cfg-mask" data-close="1"></div>
      <div class="cfg-dialog" role="dialog" aria-modal="true" aria-labelledby="cfgTitle">
        <div class="cfg-head">
          <div>
            <div class="eyebrow">SYSTEM SETTINGS · API KEYS &amp; RUNTIME</div>
            <h2 id="cfgTitle">系统设置 <span>API Key 与运行配置</span></h2>
            <p class="cfg-sub">按分组整块保存：先自动备份当前配置再写入 SQLite 与本地 <code>.env</code>；需重启项保存后由服务端验证新进程启动，失败自动回滚旧配置。始终保留「上次成功 + 本次成功」2 份历史配置。敏感项默认脱敏，点「编辑本组」可查看并修改完整内容。</p>
            <p class="cfg-deploy-note">重新部署会重建运行时文件（SQLite / <code>.env</code> / 历史快照），已保存配置可能被清空。本浏览器会自动备份当前配置，并在新部署页面加载时恢复缺失的数据源凭据 / 翻译服务项（不自动改端口等需重启项、不覆盖已有值）。跨设备或长期部署请使用「导出备份 / 导入备份」（含明文，勿分享或提交仓库），或把凭据配置到平台环境变量。</p>
          </div>
          <button class="cfg-x" type="button" data-close="1" aria-label="关闭">✕</button>
        </div>
        <div class="cfg-body" id="cfgBody"><div class="cfg-loading">加载配置中…</div></div>
        <div class="cfg-foot">
          <span class="cfg-toast" id="cfgToast" hidden></span>
          <span class="cfg-foot-note">配置文件：<code>.env</code> · 占位样式见 <code>.env.example</code></span>
          <span class="cfg-history" id="cfgHistory"></span>
          <span class="cfg-foot-acts">
            <button class="cfg-backup-btn" id="cfgExportBtn" type="button" title="下载当前配置备份 JSON（含明文密钥，勿分享或提交仓库）">导出备份</button>
            <button class="cfg-backup-btn" id="cfgImportBtn" type="button" title="从备份 JSON 导入并保存配置（含需重启项时自动重启验证）">导入备份</button>
            <input id="cfgImportFile" type="file" accept="application/json,.json" hidden>
            <button class="cfg-restart-btn" id="cfgRestartBtn" type="button" title="重启 Node 服务进程，使端口 / 监听地址 / 代理等配置生效">重启服务</button>
          </span>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    const bodyEl = modal.querySelector('#cfgBody');
    const toastEl = modal.querySelector('#cfgToast');
    const restartBtn = modal.querySelector('#cfgRestartBtn');
    const exportBtn = modal.querySelector('#cfgExportBtn');
    const importBtn = modal.querySelector('#cfgImportBtn');
    const importFile = modal.querySelector('#cfgImportFile');
    const histEl = modal.querySelector('#cfgHistory');
    const BACKUP_KEY = '__luoyu_cfg_backup_v1';
    let items = [];
    let statusInfo = null;
    const revealed = {};
    let editingGroup = null;
    let toastTimer = null;
    let restarting = false;
    let pendingRestoreNotice = 0;

    const showToast = (msg, ok = true) => {
      toastEl.textContent = msg;
      toastEl.className = 'cfg-toast ' + (ok ? 'ok' : 'err');
      toastEl.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, 5000);
    };

    const fmtAt = (iso) => {
      if (!iso) return '—';
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '—';
      const p = (n) => String(n).padStart(2, '0');
      return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    };

    const renderStatus = () => {
      if (!histEl) return;
      const hist = (statusInfo && statusInfo.history) || {};
      const parts = [];
      if (hist.previous) parts.push(`上次成功 ${fmtAt(hist.previous.at)}`);
      if (hist.current) parts.push(`本次成功 ${fmtAt(hist.current.at)}`);
      let text = parts.length ? `历史配置：${parts.join(' · ')}` : '历史配置：尚无成功快照';
      const st = statusInfo && statusInfo.restart;
      if (st && st.rolledBack && st.status === 'rolled-back') text += ' · 上次重启已回滚';
      histEl.textContent = text;
    };

    const readLocalBackup = () => {
      try {
        const raw = localStorage.getItem(BACKUP_KEY);
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (!data || typeof data.values !== 'object' || !data.values) return null;
        return data;
      } catch { return null; }
    };
    const writeLocalBackup = (values) => {
      try {
        if (!values || !Object.keys(values).length) {
          localStorage.removeItem(BACKUP_KEY);
        } else {
          localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: Date.now(), values }));
        }
      } catch { /* 隐身模式等 localStorage 不可用：忽略，导出/导入仍可用 */ }
    };
    const fetchServerBackup = async () => {
      const r = await fetch('/api/config/backup', { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
      return data;
    };
    const syncLocalBackup = async () => {
      try {
        const data = await fetchServerBackup();
        writeLocalBackup(data.values || {});
      } catch { /* ignore */ }
    };

    // 模拟重新部署后页面加载：从本浏览器备份恢复服务端缺失的非重启项（不覆盖已有值/平台环境变量）
    const autoRestoreFromBackup = async () => {
      const local = readLocalBackup();
      if (!local || !Object.keys(local.values).length) return 0;
      try {
        const r = await fetch('/api/config', { cache: 'no-store' });
        const data = await r.json();
        if (!r.ok || !Array.isArray(data.items)) return 0;
        const schema = new Map(data.items.map((it) => [it.key, it]));
        const updates = {};
        for (const [k, v] of Object.entries(local.values)) {
          const it = schema.get(k);
          if (!it || it.restart || it.hasValue) continue;
          const val = String(v == null ? '' : v).trim();
          if (val) updates[k] = val;
        }
        if (!Object.keys(updates).length) return 0;
        const pr = await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ updates }),
        });
        const pd = await pr.json();
        if (!pr.ok || pd.needsRestart) return 0;
        return Array.isArray(pd.saved) ? pd.saved.length : Object.keys(updates).length;
      } catch { return 0; }
    };

    const fetchWithTimeout = (url, opts = {}, ms = 1500) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), ms);
      return fetch(url, { ...opts, signal: ctrl.signal }).finally(() => clearTimeout(timer));
    };

    // 重启等待：轮询 /api/health 直到 pid 变化（支持改端口时同时探测新旧端口）→ 读取回滚结果 → 刷新
    const waitRestartAndReload = async ({ label = '', autoStarted = false, pid = null, base = null } = {}) => {
      if (restarting) return;
      restarting = true;
      if (restartBtn) restartBtn.disabled = true;
      try {
        let oldPid = pid;
        if (!autoStarted) {
          const r = await fetch('/api/restart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error((d && d.error) || ('HTTP ' + r.status));
          oldPid = d.pid;
          if (restartBtn) restartBtn.textContent = '重启中…';
          showToast(`正在重启服务（旧 pid ${oldPid}）…`, true);
        } else {
          if (restartBtn) restartBtn.textContent = '重启中…';
          showToast(`${label ? label + '，' : ''}正在验证新进程并重启服务（旧 pid ${oldPid || '?'}）…`, true);
        }
        const oldOrigin = location.origin;
        const primaryBase = base || oldOrigin;
        const bases = primaryBase === oldOrigin ? [oldOrigin] : [primaryBase, oldOrigin];
        const started = Date.now();
        const poll = async () => {
          if (Date.now() - started > 45000) throw new Error('等待新进程超时，请刷新页面或手动重启');
          await new Promise((resolve) => setTimeout(resolve, 700));
          for (const b of bases) {
            try {
              const hr = await fetchWithTimeout(b + '/api/health', { cache: 'no-store' }, 1500);
              const h = await hr.json();
              if (!(hr.ok && h && h.ok && oldPid && h.pid && h.pid !== oldPid)) continue;
              let st = null;
              try {
                const sr = await fetchWithTimeout(b + '/api/restart/status', { cache: 'no-store' }, 2000);
                st = await sr.json();
              } catch { /* ignore */ }
              const rolledBack = !!(st && st.rolledBack);
              const msg = (st && st.message) || '';
              const finalBase = rolledBack && bases.includes(oldOrigin) ? oldOrigin : b;
              if (rolledBack) {
                showToast(`新配置启动失败，已自动回滚上次成功配置：${msg}`, false);
              } else {
                showToast(`服务已重启（新 pid ${h.pid}），正在刷新页面…`, true);
              }
              const delay = rolledBack ? 1400 : 450;
              setTimeout(() => {
                const u = new URL(location.href);
                const target = new URL(finalBase);
                u.protocol = target.protocol;
                u.host = target.host;
                const q = new URLSearchParams(u.search);
                q.set('cfg_after', '1');
                if (rolledBack) {
                  q.set('cfg_rollback', '1');
                  q.set('cfg_msg', msg);
                }
                u.search = q.toString();
                location.replace(u.toString());
              }, delay);
              return;
            } catch { /* 旧进程退出 / 新进程尚未监听，换下一个地址继续轮询 */ }
          }
          return poll();
        };
        await poll();
      } catch (e) {
        restarting = false;
        if (restartBtn) { restartBtn.disabled = false; restartBtn.textContent = '重启服务'; }
        showToast('重启/验证失败：' + (e.message || e) + '（请手动重启服务）', false);
      }
    };
    if (restartBtn) restartBtn.addEventListener('click', () => waitRestartAndReload({ autoStarted: false }));

    const displayValue = (it) => (it.secret ? (revealed[it.key] || it.value || it.masked || '') : (it.value || ''));

    const groupItems = (list) => {
      const groups = [];
      const map = new Map();
      for (const it of list || []) {
        const g = it.group || '其他';
        if (!map.has(g)) { map.set(g, []); groups.push([g, map.get(g)]); }
        map.get(g).push(it);
      }
      return groups;
    };

    const rowHtml = (it, isEditing) => {
      const isRevealed = Object.prototype.hasOwnProperty.call(revealed, it.key);
      const srcCls = 'src-' + String(it.source || 'unset').replace(/[^a-z]/gi, '');
      const inputType = (it.secret && !isRevealed && !isEditing) ? 'password' : 'text';
      const val = isEditing
        ? (Object.prototype.hasOwnProperty.call(revealed, it.key) ? revealed[it.key] : (it.value || ''))
        : displayValue(it);
      return `
        <div class="cfg-row${isEditing ? ' editing' : ''}" data-key="${esc(it.key)}">
          <div class="cfg-row-head">
            <div class="cfg-label">
              ${esc(it.label)}
              <span class="cfg-src ${srcCls}">${esc(SRC_LABEL[it.source] || it.source || '未配置')}</span>
              ${it.restart ? '<span class="cfg-restart">需重启</span>' : ''}
              ${it.secret ? '<span class="cfg-secret-tag">敏感</span>' : ''}
            </div>
            <div class="cfg-hint">${esc(it.hint || '')} · <code>${esc(it.key)}</code></div>
          </div>
          <div class="cfg-field">
            <input class="cfg-input" type="${inputType}" value="${esc(val)}" autocomplete="off" spellcheck="false" placeholder="${it.hasValue ? '' : (it.key === 'HTTPS_PROXY' ? '留空 = 全部直连' : '未配置')}" ${isEditing ? '' : 'readonly'}>
            ${isEditing ? '' : `<button class="cfg-act cfg-show" type="button">${isRevealed ? '隐藏' : '显示'}</button>`}
          </div>
        </div>`;
    };

    const render = () => {
      if (!items.length) {
        bodyEl.innerHTML = '<div class="cfg-loading">暂无配置项</div>';
        renderStatus();
        return;
      }
      bodyEl.innerHTML = groupItems(items).map(([g, list]) => {
        const isEditing = editingGroup === g;
        const hasRestart = list.some((it) => it.restart);
        return `
        <div class="cfg-group${isEditing ? ' editing' : ''}" data-group="${esc(g)}">
          <div class="cfg-group-head">
            <div class="cfg-group-main">
              <div class="cfg-group-title">${esc(g)}</div>
              <div class="cfg-group-note">${hasRestart ? '整组保存后统一验证重启，失败自动回滚' : '整组修改后一次保存'}</div>
            </div>
            <div class="cfg-group-acts">
              ${isEditing
                ? '<button class="cfg-block-btn cfg-block-save" type="button">保存本组</button><button class="cfg-block-btn cfg-block-cancel" type="button">取消</button>'
                : '<button class="cfg-block-btn cfg-block-edit" type="button">编辑本组</button>'}
            </div>
          </div>
          ${list.map((it) => rowHtml(it, isEditing)).join('')}
        </div>`;
      }).join('');
      renderStatus();
    };

    const fetchList = async () => {
      const r = await fetch('/api/config', { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
      items = Array.isArray(data.items) ? data.items : [];
      statusInfo = data.status || null;
      render();
    };

    const open = () => {
      modal.hidden = false;
      document.body.classList.add('cfg-open');
      toastEl.hidden = true;
      editingGroup = null;
      bodyEl.innerHTML = '<div class="cfg-loading">加载配置中…</div>';
      fetchList().then(() => {
        syncLocalBackup();
        if (pendingRestoreNotice > 0) {
          showToast(`已从本浏览器备份自动恢复 ${pendingRestoreNotice} 项缺失配置`, true);
          pendingRestoreNotice = 0;
        }
      }).catch((e) => {
        bodyEl.innerHTML = `<div class="cfg-loading err">加载失败：${esc(e.message || e)}</div>`;
      });
    };
    const close = () => {
      modal.hidden = true;
      editingGroup = null;
      document.body.classList.remove('cfg-open');
    };

    cfgBtn.addEventListener('click', open);
    modal.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { close(); return; }
      const groupEl = e.target.closest('.cfg-group');
      const row = e.target.closest('.cfg-row');

      if (row && e.target.closest('.cfg-show')) {
        const key = row.dataset.key;
        if (Object.prototype.hasOwnProperty.call(revealed, key)) {
          delete revealed[key];
          render();
          return;
        }
        fetch('/api/config?reveal=' + encodeURIComponent(key), { cache: 'no-store' })
          .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
          .then(({ ok, d }) => {
            if (!ok) throw new Error((d && d.error) || '读取失败');
            revealed[key] = d.value != null ? String(d.value) : '';
            render();
          })
          .catch((err) => showToast('读取失败：' + (err.message || err), false));
        return;
      }
      if (!groupEl) return;
      const group = groupEl.dataset.group;
      const groupList = items.filter((it) => (it.group || '其他') === group);

      if (e.target.closest('.cfg-block-edit')) {
        const secretKeys = groupList.filter((it) => it.secret && !Object.prototype.hasOwnProperty.call(revealed, it.key)).map((it) => it.key);
        Promise.all(secretKeys.map((k) => fetch('/api/config?reveal=' + encodeURIComponent(k), { cache: 'no-store' })
          .then((r) => r.json().then((d) => ({ ok: r.ok, d, k })))))
          .then((arr) => {
            for (const x of arr) {
              if (!x.ok) throw new Error((x.d && x.d.error) || ('读取 ' + x.k + ' 失败'));
              revealed[x.k] = x.d.value != null ? String(x.d.value) : '';
            }
            editingGroup = group;
            render();
            const first = bodyEl.querySelector('.cfg-group[data-group="' + CSS.escape(group) + '"] .cfg-input');
            if (first) first.focus();
          })
          .catch((err) => showToast('读取完整配置失败：' + (err.message || err), false));
        return;
      }

      if (e.target.closest('.cfg-block-cancel')) {
        for (const it of groupList) {
          if (it.secret) delete revealed[it.key];
        }
        editingGroup = null;
        render();
        return;
      }

      if (e.target.closest('.cfg-block-save')) {
        const btn = e.target.closest('.cfg-block-save');
        const updates = {};
        for (const it of groupList) {
          const input = groupEl.querySelector('.cfg-row[data-key="' + CSS.escape(it.key) + '"] .cfg-input');
          if (input) updates[it.key] = input.value.trim();
        }
        if (!Object.keys(updates).length) return;
        let targetBase = location.origin;
        if (groupList.some((it) => it.key === 'PORT')) {
          const desiredPort = String(updates.PORT || '8787').trim() || '8787';
          try {
            const u = new URL(location.href);
            u.port = desiredPort;
            targetBase = u.origin;
          } catch { /* ignore */ }
        }
        btn.disabled = true;
        fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ group, updates }),
        }).then((r) => r.json().then((d) => ({ ok: r.ok, d })))
          .then(async ({ ok, d }) => {
            if (!ok) throw new Error((d && d.error) || '保存失败');
            items = Array.isArray(d.items) ? d.items : items;
            statusInfo = d.status || statusInfo;
            editingGroup = null;
            for (const it of groupList) delete revealed[it.key];
            render();
            // 清空或修改某项后同步浏览器备份，避免下次部署把已清空项错误恢复
            await syncLocalBackup();
            if (d.unchanged) {
              showToast(`「${group}」配置无变化`, true);
              return;
            }
            if (d.needsRestart) {
              waitRestartAndReload({ label: `「${group}」已整体保存`, autoStarted: true, pid: d.pid, base: targetBase });
              return;
            }
            showToast(`已整体保存「${group}」，正在刷新页面…`, true);
            setTimeout(() => {
              const u = new URL(location.href);
              const q = new URLSearchParams(u.search);
              q.set('cfg_after', '1');
              u.search = q.toString();
              location.replace(u.toString());
            }, 900);
          })
          .catch((err) => {
            btn.disabled = false;
            showToast('保存失败：' + (err.message || err), false);
          });
      }
    });

    if (exportBtn) exportBtn.addEventListener('click', async () => {
      exportBtn.disabled = true;
      try {
        const data = await fetchServerBackup();
        const values = data.values || {};
        writeLocalBackup(values);
        const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), values }, null, 2);
        const now = new Date();
        const p = (n) => String(n).padStart(2, '0');
        const fname = `luoyu-config-backup-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}.json`;
        const blob = new Blob([payload], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fname;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast(`已导出 ${Object.keys(values).length} 项配置（含明文密钥，请勿分享或提交仓库）`, true);
      } catch (e) {
        showToast('导出失败：' + (e.message || e), false);
      } finally {
        exportBtn.disabled = false;
      }
    });

    if (importBtn && importFile) {
      importBtn.addEventListener('click', () => {
        importFile.value = '';
        importFile.click();
      });
      importFile.addEventListener('change', async () => {
        const file = importFile.files && importFile.files[0];
        if (!file) return;
        importBtn.disabled = true;
        try {
          const text = await file.text();
          let parsed;
          try { parsed = JSON.parse(text); } catch { throw new Error('备份文件不是合法 JSON'); }
          const src = parsed && typeof parsed === 'object' && parsed.values && typeof parsed.values === 'object' ? parsed.values : parsed;
          if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('备份文件缺少 values 对象');
          if (!items.length) await fetchList();
          const schema = new Map(items.map((it) => [it.key, it]));
          const updates = {};
          let skipped = 0;
          for (const [k, v] of Object.entries(src)) {
            const it = schema.get(k);
            if (!it) { skipped++; continue; }
            const val = String(v == null ? '' : v).trim();
            if (!val) { skipped++; continue; }
            updates[k] = val;
          }
          if (!Object.keys(updates).length) throw new Error('备份文件没有可导入的有效配置项');
          let targetBase = location.origin;
          if (Object.prototype.hasOwnProperty.call(updates, 'PORT')) {
            const desiredPort = String(updates.PORT || '8787').trim() || '8787';
            try {
              const u = new URL(location.href);
              u.port = desiredPort;
              targetBase = u.origin;
            } catch { /* ignore */ }
          }
          const r = await fetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ updates }),
          });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error((d && d.error) || '保存失败');
          items = Array.isArray(d.items) ? d.items : items;
          statusInfo = d.status || statusInfo;
          editingGroup = null;
          render();
          await syncLocalBackup();
          if (d.unchanged) {
            showToast('导入内容与当前配置一致', true);
            return;
          }
          const n = Array.isArray(d.saved) ? d.saved.length : Object.keys(updates).length;
          if (d.needsRestart) {
            waitRestartAndReload({ label: `已导入 ${n} 项配置`, autoStarted: true, pid: d.pid, base: targetBase });
            return;
          }
          showToast(`已导入并保存 ${n} 项配置${skipped ? `（忽略 ${skipped} 项无效/未知项）` : ''}，正在刷新页面…`, true);
          setTimeout(() => {
            const u = new URL(location.href);
            const q = new URLSearchParams(u.search);
            q.set('cfg_after', '1');
            u.search = q.toString();
            location.replace(u.toString());
          }, 900);
        } catch (e) {
          showToast('导入失败：' + (e.message || e), false);
        } finally {
          importBtn.disabled = false;
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.hidden) close();
    });

    autoRestoreFromBackup().then((n) => {
      if (!n) return;
      pendingRestoreNotice = n;
      if (!modal.hidden) {
        pendingRestoreNotice = 0;
        fetchList().catch(() => {}).finally(() => showToast(`已从本浏览器备份自动恢复 ${n} 项缺失配置`, true));
      }
    });
  })();

  // 保存/重启后已自动 reload，这里触发一次「刷新」按钮强制回源；回滚时刷新后自动打开设置面板提示
  const handleConfigLoadState = () => {
    try {
      let needRefresh = false;
      let rollbackInfo = null;
      const q = new URLSearchParams(location.search);
      if (q.get('cfg_after') === '1') {
        needRefresh = true;
        if (q.get('cfg_rollback') === '1') rollbackInfo = { rolledBack: true, message: q.get('cfg_msg') || '' };
        q.delete('cfg_after');
        q.delete('cfg_rollback');
        q.delete('cfg_msg');
        const qs = q.toString();
        try { history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch { /* ignore */ }
      }
      if (needRefresh) {
        let tries = 0;
        const triggerRefresh = () => {
          const rb = document.getElementById('refreshBtn');
          if (rb && !rb.disabled) { rb.click(); return; }
          if (tries++ < 80) setTimeout(triggerRefresh, 250);
        };
        setTimeout(triggerRefresh, 300);
      }
      if (rollbackInfo) {
        setTimeout(() => {
          const cb = document.getElementById('cfgBtn');
          if (cb) cb.click();
          setTimeout(() => {
            const t = document.getElementById('cfgToast');
            if (t) {
              t.textContent = '新配置启动失败，已自动回滚上次成功配置' + (rollbackInfo.message ? '：' + rollbackInfo.message : '');
              t.className = 'cfg-toast err';
              t.hidden = false;
            }
          }, 500);
        }, 300);
      }
    } catch { /* ignore */ }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', handleConfigLoadState, { once: true });
  else handleConfigLoadState();

  // 3. 统一渲染 <nav class="top-nav ticker-nav">，并确保右侧页面指标插槽存在
  const ticker = document.querySelector('.ticker');
  const nav = document.querySelector('.top-nav.ticker-nav') || document.querySelector('.top-nav');
  if (!nav) return;

  nav.innerHTML = TABS.map((tab) => {
    const href = tab.href + (qs || '');
    const cls = tab === curTab ? ' class="active"' : '';
    return `<a href="${href}"${cls}>${tab.label}</a>`;
  }).join('');

  if (ticker && curTab.tickerId && !document.getElementById(curTab.tickerId)) {
    const slot = document.createElement('div');
    slot.className = curTab.tickerClass || 'vol-ticker';
    slot.id = curTab.tickerId;
    ticker.appendChild(slot);
  }

  // 右侧实时行情条：自动包裹为无缝交易所跑马灯（悬停暂停）
  const tickerEl = curTab.tickerId ? document.getElementById(curTab.tickerId) : null;
  if (tickerEl && tickerEl.classList.contains('vol-ticker')) {
    let wrapping = false;
    const wrapMarquee = () => {
      if (wrapping) return;
      if (!tickerEl.children.length || tickerEl.querySelector('.ui-marquee-track') || tickerEl.querySelector('.sk')) return;
      wrapping = true;
      const html = tickerEl.innerHTML;
      tickerEl.innerHTML = `<div class="ui-marquee-track">${html}${html}</div>`;
      wrapping = false;
    };
    wrapMarquee();
    new MutationObserver(wrapMarquee).observe(tickerEl, { childList: true });
  }

  // 点击捕获阶段兜底：确保任何时候切 Tab 都带上最新查询参数
  nav.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="/"]') : null;
    if (!a) return;
    const activeQs = location.search || qs;
    if (!activeQs) return;
    const url = new URL(a.getAttribute('href'), location.origin);
    if (url.search !== activeQs) {
      url.search = activeQs;
      a.setAttribute('href', url.pathname + url.search);
    }
  }, true);

  const syncFade = () => {
    const maxScroll = nav.scrollWidth - nav.clientWidth;
    if (maxScroll <= 2) {
      nav.classList.remove('can-scroll-left', 'can-scroll-right');
      return;
    }
    nav.classList.toggle('can-scroll-left', nav.scrollLeft > 4);
    nav.classList.toggle('can-scroll-right', nav.scrollLeft < maxScroll - 4);
  };

  const active = nav.querySelector('a.active');
  if (active) {
    requestAnimationFrame(() => {
      try {
        active.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' });
      } catch {
        const targetLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
        nav.scrollLeft = Math.max(0, targetLeft);
      }
      syncFade();
    });
  } else {
    syncFade();
  }

  nav.addEventListener('scroll', syncFade, { passive: true });
  window.addEventListener('resize', syncFade, { passive: true });

  // 4. 全站统一置顶策略消息组件（位于 .ticker / nav 正下方）
  if (ticker && !document.getElementById('globalPinBanner')) {
    const pin = document.createElement('section');
    pin.id = 'globalPinBanner';
    pin.className = 'card global-pin-banner';
    pin.innerHTML = '<span class="pin-tag">策略置顶</span><div class="pin-text">正在同步最新 M5+ 策略共振公式…</div>';
    ticker.insertAdjacentElement('afterend', pin);

    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (!s || !s.signal) return;
        const sig = s.signal;
        const tier = (s.tiers && s.tiers[sig.tier]) || { name: sig.tierName || '--', alloc: sig.target || '--', color: '#a78bfa' };
        const color = tier.color || '#a78bfa';
        const m = sig.momentum;
        const asOfDate = (s.asOf && s.asOf.qqq) || '--';
        const d1 = m ? `${m.chg1dPct >= 0 ? '+' : ''}${m.chg1dPct.toFixed(2)}%` : '--';
        const d1Cls = m && m.chg1dPct >= 0 ? 'up' : 'down';
        const fngTxt = m && m.fngScore != null ? Math.round(m.fngScore) : '--';
        const vixTxt = m && m.vixRatio3m != null ? m.vixRatio3m.toFixed(3) : '--';
        const qqq = (s.market && s.market.qqq) || {};
        const qPri = qqq.adjClose != null && Number.isFinite(Number(qqq.adjClose)) ? Number(qqq.adjClose) : null;
        const fmtMa = (v) => (v == null || !Number.isFinite(Number(v)) ? '--' : Number(v).toFixed(2));
        const maGapTxt = (v) => {
          if (qPri == null || v == null || !Number.isFinite(Number(v))) return '--';
          const diff = Number(v) - qPri;
          const pct = (diff / qPri) * 100;
          if (Math.abs(diff) < 0.005) return '持平';
          if (diff > 0) return `还差 ${diff.toFixed(2)} 点（+${pct.toFixed(1)}%）`;
          return `高出 ${Math.abs(diff).toFixed(2)} 点（${pct.toFixed(1)}%）`;
        };
        const qqqPrefix = `QQQ 现价 <span class="pin-num accent">${fmtMa(qPri)}</span> · 200日线 <span class="pin-num sky">${fmtMa(qqq.ma200)}</span>（${maGapTxt(qqq.ma200)}） · 250日线 <span class="pin-num sky">${fmtMa(qqq.ma250)}</span>（${maGapTxt(qqq.ma250)}） · `;
        let formulaHtml = '';
        if (sig.tier === 4 && m) {
          formulaHtml = `<b>${asOfDate}</b> ${qqqPrefix}QQQ 反弹 <span class="pin-num ${d1Cls}">${d1}</span> + CNN 极度恐慌 <span class="pin-num warn">${fngTxt}</span> + VIX 期限正价差 <span class="pin-num sky">${vixTxt}</span>，<b>${m.tacticalHits} 项共振</b>（<span class="pin-num accent">${m.tacticalHits}/3</span>）→ 输出 <span class="pin-tier" style="color:${color};border-color:${color}66;background:${color}1f">档位 4 · ${tier.name}（${tier.alloc}）</span>`;
        } else {
          formulaHtml = `<b>${asOfDate}</b> ${qqqPrefix}技术灯 <span class="pin-num sky">${sig.techCount}/2</span> + 宏观灯 <span class="pin-num warn">${sig.macroCount}/3</span> + QQQ 1日 <span class="pin-num ${d1Cls}">${d1}</span> → 输出 <span class="pin-tier" style="color:${color};border-color:${color}66;background:${color}1f">档位 ${sig.tier} · ${tier.name}（${tier.alloc}）</span>`;
        }
        pin.innerHTML = `<span class="pin-tag">策略置顶</span><div class="pin-text">${formulaHtml}</div>`;
        if (window.UIKit && window.UIKit.mountPinMarquee) {
          window.UIKit.mountPinMarquee(pin.querySelector('.pin-text'), formulaHtml);
        }
      })
      .catch(() => {});
  }

  // 4. 全站统一底部：页面专属指标说明与口径插槽（组件外壳统一，内容按当前页注入，亦支持 window.setPageGlossary 动态注入）
  const PAGE_GLOSSARY = {
    '/leading': [
      { k: '半导体先行（SOXX / SOXL）', v: 'SOXX（1x）代表费城半导体真实趋势，SOXL（3x）用于观察杠杆资金情绪与波动损耗；半导体往往领先 QQQ 1–5 个交易日拐头。' },
      { k: '内部广度（QQQE / XLY / XLP）', v: 'QQQE/QQQ 走强代表等权中小科技跟涨、上涨健康；XLY/XLP 走强代表可选消费领先必选消费，风险偏好扩张。' },
      { k: '跨市场先行（HYG/LQD · 铜金比）', v: '高收益债相对投资级债（HYG/LQD）与铜金比同步走强，代表信用利差收窄与经济预期改善，利好纳指估值。' },
    ],
    '/etf': [
      { k: '场内溢价率 & 杀溢价风险', v: '溢价率 = (场内现价/IOPV − 1)。当溢价 >10% 且暂停申购时，场内筹码稀缺易放大波动；一旦美股回落或额度放开，易触发「净值跌+杀溢价」双杀。' },
      { k: '00:00 / 09:00 预判与 NQ=F 增量', v: '开盘预判结合隔夜 QQQ×Beta、前日超跌修复与高溢价弹性；实时预判取 NQ=F 相对隔夜 QQQ 的增量预期差（nqDelta），再乘以量比与高溢价阻尼系数。' },
      { k: '每日净申购 / 净赎回资金流', v: '由东财每日成交量与换手率反推流通总份额，相邻两日份额差值×收盘价即为每日净申购（红柱）/ 净赎回（绿柱）亿元。' },
    ],
    '/institutional': [
      { k: 'CFTC TFF 真实持仓', v: '每周五公布周二截面：Asset Managers（养老金/共同基金长线）与 Leveraged Funds（对冲基金/CTA 趋势盘）净多头及 1 年分位。' },
      { k: 'Smart Money 7 大风格因子', v: '涵盖科技/公用事业（XLK/XLU）、高Beta/低波（SPHB/SPLV）、动量、质量、等权、信用利差与 AIQ，识别机构是在进攻还是防御。' },
      { k: '金融与 AI 实时动态', v: '聚合海外主流财经与 AI 源，自动过滤无正文条目并直译中文，点开行即可内联阅读。' },
    ],
    '/': [
      { k: 'VIX / VVIX / VXN', v: 'VIX 为标普 500 隐含波动率，VXN 为纳指 100 波动率，VVIX 为「波动率的波动率」；VVIX 领先飙升常预示剧烈震荡。' },
      { k: 'VIX 期限结构（VIX / VIX3M）', v: '比值 < 1.0 为正价差（远月高于近月），代表市场恐慌可控；≥ 1.0 为倒挂，代表短期突发风险。' },
      { k: 'CNN Fear & Greed 情绪', v: '0–25 为极度恐慌，75–100 为极度贪婪；极端恐慌叠加 VIX 正价差往往对应阶段性左侧买点。' },
    ],
    '/m5': [
      { k: 'M5+ 五档风控阶梯', v: 'MA200 下方或 TQQQ 30 日波动率 >90% 时严禁碰 3x 杠杆；当未达顺势条件但满足 QQQ 反弹+极度恐慌+VIX 正价差共振时，触发档位 4「左侧试仓」（30% QQQ + 70% SGOV）。' },
      { k: '目标仓位与调仓指令', v: '目标仓位条按真实权重比例渲染，对照当前持仓决定次日美股开盘是否调仓及对应股数。' },
      { k: '利润安全池（40% 抽水 / -40% 补仓）', v: '净值达 1.5 倍基准时抽取盈利的 40% 锁入短债池；从峰值回撤 40% 时全额补回，避免低位割肉。' },
    ],
    '/liquidity': [
      { k: '美联储净流动性（WALCL − TGA − RRP）', v: '美联储总资产减去财政部一般账户（TGA）与隔夜逆回购（ON RRP），是美元体系最核心的增量流动性水龙头。' },
      { k: 'SOFR − IORB 与信用利差', v: 'SOFR 相对准备金利率（IORB）利差飙升代表银行间资金趋紧；HY OAS 高收益债利差走阔预示风险资产承压。' },
      { k: '美日利差套利（Carry Trade）', v: '美日 2Y/10Y 利差收窄叠加 USD/JPY 急跌，易引发日元套息平仓潮，短期冲击纳指流动性。' },
    ],
    '/cta': [
      { k: 'CTA 趋势分与突破通道', v: '综合多周期均线与 20 日唐奇安通道突破判断多头（红）/ 空头（绿），正分偏多、负分偏空。' },
      { k: '波动率目标仓位与流向', v: 'CTA 按年化波动率倒数分配仓位，波动率骤升会触发机械式减仓；5 日流向预估资金增减方向。' },
      { k: '跨资产联动', v: '覆盖股指（ES/NQ）、美债（ZB）、原油（CL）、黄金（GC）、美元（DXY）与日元（JPY），识别系统性共振。' },
    ],
    '/commodities': [
      { k: '大宗与纳指（QQQ）传导', v: '原油与裂解价差反映通胀与能源成本压力；铜金比反映全球工业景气度，是美股盈利与利率预期的重要锚。' },
      { k: '关键比值（金银比 / 金油比 / 铜金比）', v: '结合 2 年分位与 Z-Score 判断极端偏离，辅助识别避险情绪与周期切换。' },
      { k: '52 周区间与 RSI(14)', v: '展示各品种当前价格所处 52 周分位及 14 日超买（≥70）/ 超卖（≤30）状态。' },
    ],
    '/fed': [
      { k: 'ZQ=F 期货隐含利率与降息定价', v: '由联邦基金利率期货反推市场对未来议息会议的降息/加息概率与基点预期。' },
      { k: '2Y − EFFR 利差与短端预期曲线', v: '2 年期美债收益率显著低于 EFFR 基准时，代表市场已抢跑定价降息周期。' },
      { k: '美联储双重使命（PCE / CPI / 非农）', v: '追踪核心 PCE、CPI、非农就业与失业率，判断通胀粘性与就业降温是否支撑宽松路径。' },
    ],
    '/buybacks': [
      { k: '流动性支持 vs 现金管理', v: 'Liquidity Support 定向回购老券（尤其 10Y–30Y 长端）以压降期限溢价；Cash Management 用于平滑税季前后国库券供给波动。' },
      { k: 'Offer/Max（一级交易商抛压）', v: '报价总额 / 财政部买回上限倍数。≥4× 说明交易商库存积压、抛压偏重；≤2.5× 说明筹码稳定。' },
      { k: '对纳指（QQQ）的传导逻辑', v: '长端买回放量 + 成交率稳健有助于稳住 10Y/30Y 利率，从而护航长久期科技股估值分母。' },
    ],
    '/lihuo': [
      { k: '九紫离火与水命（离火分 0–100）', v: '水命（坎水）水克火为财：离火分高代表 AI/芯片等离火财气旺，并非对水不好；仅在「火极旺 + 火燥日无金水护身」时防「财多身弱」追高，逢金生水/水助水日反而是借势取财良机。' },
      { k: '水火既济 vs 火水未济', v: '「水火既济」指水（仓位/现金/风控）能驾驭离火行情；「火水未济」指火燥脱离均线，宜留足 SGOV 现金（金生水）润局等待回调。' },
      { k: '五行雷达图与黄道吉时', v: '五角星展示火（NVDA）、木（META）、金（SMH）、土（TSLA）、水（QQQ）实时强弱；申酉金时（15–19点）宜复盘，亥水时（21–23点）恰逢美股开盘最利水命出手。' },
    ],
  };

  const mainEl = document.querySelector('main');
  const renderGlossary = (title, items) => {
    if (!mainEl) return;
    let sec = document.getElementById('globalGlossary');
    if (!sec) {
      sec = document.createElement('section');
      sec.id = 'globalGlossary';
      sec.className = 'global-glossary';
      mainEl.appendChild(sec);
    }
    sec.innerHTML = `
      <div class="global-glossary-head">
        <h3>${title || `${curTab.label} · 指标口径与分析说明`}</h3>
        <span>本页专属口径</span>
      </div>
      <div class="global-glossary-grid">
        ${(items || []).map((g) => `<div class="gg-item"><b>${g.k}</b><p>${g.v}</p></div>`).join('')}
      </div>
    `;
  };
  window.setPageGlossary = (title, items) => renderGlossary(title, items);
  if (mainEl && PAGE_GLOSSARY[curTab.href]) {
    renderGlossary(`${curTab.label} · 指标口径与分析说明`, PAGE_GLOSSARY[curTab.href]);
  }

  // 首页/旧页加载完成后空闲预取主题页数据（feeds + /api/etf）写入 EtfPackCache
  const scheduleIdle = (fn) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn, { timeout: 2500 });
    else window.setTimeout(fn, 1200);
  };
  const warmPackCache = () => {
    const run = () => {
      try {
        if (window.EtfPackCache && typeof window.EtfPackCache.warmAll === 'function') {
          window.EtfPackCache.warmAll().catch(() => {});
        }
      } catch (e) {}
    };
    if (window.EtfPackCache) { scheduleIdle(run); return; }
    const sc = document.createElement('script');
    sc.src = '/etf-pack-cache.js';
    sc.async = true;
    sc.onload = () => scheduleIdle(run);
    document.head.appendChild(sc);
  };
  if (document.readyState === 'complete') scheduleIdle(warmPackCache);
  else window.addEventListener('load', () => scheduleIdle(warmPackCache), { once: true });
})();
