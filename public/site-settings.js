// 全站共享设置面板组件：旧页（nav.js）与五风格主题页（theme-chrome.js）共用同一 #cfgModal 实现。
(function () {
  'use strict';

  function mount(cfgBtn) {
    if (!cfgBtn || cfgBtn.dataset.siteSettingsMounted === '1') return false;
    if (document.getElementById('cfgModal')) return false;
    cfgBtn.dataset.siteSettingsMounted = '1';
    const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');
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
            <div class="cfg-eyebrow">SYSTEM SETTINGS · API KEYS &amp; RUNTIME</div>
            <h2 id="cfgTitle">系统设置 <span>API Key 与运行配置</span></h2>
            <p class="cfg-sub">按分组整块保存：先自动备份当前配置再写入 SQLite 与本地 <code>.env</code>；需重启项保存后由服务端验证新进程启动，失败自动回滚旧配置。始终保留「上次成功 + 本次成功」2 份历史配置。敏感项默认脱敏；写入型密钥（如热更新部署令牌）保存后仅显示掩码、不可查看明文，只能重新输入覆盖。</p>
            <p class="cfg-deploy-note">重新部署会重建运行时文件（SQLite / <code>.env</code> / 历史快照），已保存配置可能被清空。本浏览器会自动备份当前配置，并在新部署页面加载时恢复缺失的数据源凭据 / 翻译服务项（不自动改端口等需重启项、不覆盖已有值）。跨设备或长期部署请使用「导出备份 / 导入备份」（含明文，勿分享或提交仓库），或把凭据配置到平台环境变量。</p>
            <div class="cfg-tabs" role="tablist">
              <button type="button" class="cfg-tab-btn is-active" data-cfg-tab="config" role="tab" aria-selected="true">API Key 与运行配置</button>
              <button type="button" class="cfg-tab-btn" data-cfg-tab="layout" role="tab" aria-selected="false">Tab 与模块排序</button>
            </div>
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
    let activeTab = 'config';
    let layoutDraft = null;
    let selectedTabCode = '';
    let layoutDirty = false;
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

    const displayValue = (it) => {
      if (it.writeOnly) return it.masked || '••••••••';
      return it.secret ? (revealed[it.key] || it.value || it.masked || '') : (it.value || '');
    };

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
      const isWriteOnly = !!it.writeOnly;
      const isRevealed = !isWriteOnly && Object.prototype.hasOwnProperty.call(revealed, it.key);
      const srcCls = 'src-' + String(it.source || 'unset').replace(/[^a-z]/gi, '');
      const inputType = (isWriteOnly || (it.secret && !isRevealed && !isEditing)) ? 'password' : 'text';
      const val = isEditing
        ? (isWriteOnly ? '' : (Object.prototype.hasOwnProperty.call(revealed, it.key) ? revealed[it.key] : (it.value || '')))
        : displayValue(it);
      const placeholder = isWriteOnly && it.hasValue
        ? '已保存（不可查看），留空保持不变；输入新值覆盖'
        : (it.hasValue ? '' : (it.key === 'HTTPS_PROXY' ? '留空 = 全部直连' : '未配置'));
      const ro = isEditing ? '' : 'readonly';
      const field = it.multiline
        ? `<textarea class="cfg-input cfg-textarea" rows="4" autocomplete="off" spellcheck="false" placeholder="${esc(placeholder)}" ${ro}>${esc(val)}</textarea>`
        : `<input class="cfg-input" type="${inputType}" value="${esc(val)}" autocomplete="off" spellcheck="false" placeholder="${esc(placeholder)}" ${ro}>`;
      return `
        <div class="cfg-row${isEditing ? ' editing' : ''}" data-key="${esc(it.key)}">
          <div class="cfg-row-head">
            <div class="cfg-label">
              ${esc(it.label)}
              <span class="cfg-src ${srcCls}">${esc(SRC_LABEL[it.source] || it.source || '未配置')}</span>
              ${it.restart ? '<span class="cfg-restart">需重启</span>' : ''}
              ${it.secret ? '<span class="cfg-secret-tag">敏感</span>' : ''}
              ${isWriteOnly ? '<span class="cfg-secret-tag" title="保存后不可查看明文">仅写</span>' : ''}
            </div>
            <div class="cfg-hint">${esc(it.hint || '')} · <code>${esc(it.key)}</code></div>
          </div>
          <div class="cfg-field">
            ${field}
            ${(isEditing || it.multiline || isWriteOnly) ? '' : `<button class="cfg-act cfg-show" type="button">${isRevealed ? '隐藏' : '显示'}</button>`}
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

    const reindexList = (arr) => {
      arr.forEach((it, idx) => { it.index = idx + 1; });
    };

    const moveItem = (arr, idx, delta) => {
      const next = idx + delta;
      if (next < 0 || next >= arr.length) return false;
      const [item] = arr.splice(idx, 1);
      arr.splice(next, 0, item);
      reindexList(arr);
      return true;
    };

    const moveToTop = (arr, idx) => {
      if (idx <= 0 || idx >= arr.length) return false;
      const [item] = arr.splice(idx, 1);
      arr.unshift(item);
      reindexList(arr);
      return true;
    };

    const syncTabButtons = () => {
      modal.querySelectorAll('.cfg-tab-btn').forEach((btn) => {
        const isAct = btn.dataset.cfgTab === activeTab;
        btn.classList.toggle('is-active', isAct);
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      });
    };

    const renderLayout = () => {
      if (!layoutDraft || !Array.isArray(layoutDraft.tabs)) {
        bodyEl.innerHTML = '<div class="cfg-loading">加载 Tab 与模块定义中…</div>';
        return;
      }
      const tabs = layoutDraft.tabs;
      if (!selectedTabCode || !tabs.some((t) => t.tabCode === selectedTabCode)) {
        const cur = window.SITE_CONFIG && typeof window.SITE_CONFIG.getTabLayout === 'function'
          ? window.SITE_CONFIG.getTabLayout(location.pathname)
          : null;
        selectedTabCode = (cur && cur.tabCode) || (tabs[0] && tabs[0].tabCode) || '';
      }
      const activeTabObj = tabs.find((t) => t.tabCode === selectedTabCode) || tabs[0];
      const mods = (activeTabObj && Array.isArray(activeTabObj.modules)) ? activeTabObj.modules : [];
      const badgeText = layoutDirty
        ? '有未保存修改'
        : (layoutDraft.customized ? `已自定义 · ${fmtAt(layoutDraft.updatedAt)}` : '默认排序');

      const tabRowsHtml = tabs.map((t, i) => {
        const isSel = activeTabObj && t.tabCode === activeTabObj.tabCode;
        const dsText = (t.dataSources || []).map((d) => d.api).filter(Boolean).join(' · ') || '—';
        return `
          <div class="cfg-lo-row${isSel ? ' is-selected' : ''}" data-lo-tab-idx="${i}" data-lo-tab-code="${esc(t.tabCode)}">
            <span class="cfg-lo-idx">#${t.index}</span>
            <div class="cfg-lo-main">
              <div class="cfg-lo-line">
                <input class="cfg-lo-input" type="text" value="${esc(t.tabName)}" data-lo-tab-name="${esc(t.tabCode)}" aria-label="Tab 名称" maxlength="24">
                <span class="cfg-lo-meta"><code>TabId: ${esc(t.tabId)}</code> · <code>TabCode: ${esc(t.tabCode)}</code> · <code>${esc(t.href)}</code></span>
              </div>
              <div class="cfg-lo-ds">数据源：${esc(dsText)}</div>
            </div>
            <div class="cfg-lo-acts">
              <button type="button" class="cfg-lo-btn" data-tab-move="-1"${i === 0 ? ' disabled' : ''} title="上移">↑</button>
              <button type="button" class="cfg-lo-btn" data-tab-move="1"${i === tabs.length - 1 ? ' disabled' : ''} title="下移">↓</button>
              <button type="button" class="cfg-lo-btn" data-tab-top="1"${i === 0 ? ' disabled' : ''} title="置顶">置顶</button>
              <button type="button" class="cfg-lo-btn cfg-lo-pick${isSel ? ' is-active' : ''}" data-tab-select="${esc(t.tabCode)}">模块 (${(t.modules || []).length})</button>
            </div>
          </div>`;
      }).join('');

      const modRowsHtml = mods.length ? mods.map((m, i) => {
        const ds = m.dataSource || {};
        const dsLine = [ds.api, ds.source].filter(Boolean).join(' · ') || '—';
        return `
          <div class="cfg-lo-row" data-lo-mod-idx="${i}" data-lo-mod-id="${esc(m.moduleId)}">
            <span class="cfg-lo-idx">#${m.index}</span>
            <div class="cfg-lo-main">
              <div class="cfg-lo-line">
                <input class="cfg-lo-input cfg-lo-input-wide" type="text" value="${esc(m.moduleName)}" data-lo-mod-name="${esc(m.moduleId)}" aria-label="模块名称" maxlength="60">
                <span class="cfg-lo-meta"><code>ModuleId: ${esc(m.moduleId)}</code> · <code>ModuleCode: ${esc(m.moduleCode)}</code></span>
              </div>
              <div class="cfg-lo-ds">数据源：${esc(dsLine)}</div>
            </div>
            <div class="cfg-lo-acts">
              <button type="button" class="cfg-lo-btn" data-mod-move="-1"${i === 0 ? ' disabled' : ''} title="上移">↑</button>
              <button type="button" class="cfg-lo-btn" data-mod-move="1"${i === mods.length - 1 ? ' disabled' : ''} title="下移">↓</button>
              <button type="button" class="cfg-lo-btn" data-mod-top="1"${i === 0 ? ' disabled' : ''} title="置顶">置顶</button>
            </div>
          </div>`;
      }).join('') : '<div class="cfg-loading">当前 Tab 暂无可排序模块</div>';

      bodyEl.innerHTML = `
        <div class="cfg-lo-wrap">
          <div class="cfg-lo-bar">
            <div class="cfg-lo-bar-info">
              <b>全站 Tab 与模块定义 · 动态排序</b>
              <span class="cfg-lo-status${layoutDirty ? ' is-dirty' : ''}">${esc(badgeText)}</span>
            </div>
            <div class="cfg-lo-bar-acts">
              <button type="button" class="cfg-block-btn cfg-block-save" data-lo-save="1">保存布局并刷新缓存</button>
              <button type="button" class="cfg-block-btn cfg-block-cancel" data-lo-reset="1">恢复默认排序</button>
            </div>
          </div>
          <div class="cfg-lo-section">
            <div class="cfg-lo-sec-head">
              <span>1. Tab 定义与排序（共 ${tabs.length} 个 · 调整顶部导航顺序与名称）</span>
              <span class="cfg-lo-hint">点击「模块 (N)」切换下方对应 Tab 的模块列表</span>
            </div>
            <div class="cfg-lo-list">${tabRowsHtml}</div>
          </div>
          <div class="cfg-lo-section">
            <div class="cfg-lo-sec-head">
              <span>2.「${esc(activeTabObj ? activeTabObj.tabName : '')}」Tab 内模块定义与排序（共 ${mods.length} 个）</span>
              <span class="cfg-lo-hint">保存后写入 SQLite 并刷新服务端缓存，页面首屏直读 DB 缓存并自动重排 ①②③…</span>
            </div>
            <div class="cfg-lo-list">${modRowsHtml}</div>
          </div>
        </div>
      `;
    };

    const fetchLayout = async (force = false) => {
      const r = await fetch('/api/layout' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok || !data || !data.layout) throw new Error((data && data.error) || ('HTTP ' + r.status));
      layoutDraft = JSON.parse(JSON.stringify(data.layout));
      layoutDirty = false;
      if (activeTab === 'layout') renderLayout();
    };

    const fetchList = async () => {
      const r = await fetch('/api/config', { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
      items = Array.isArray(data.items) ? data.items : [];
      statusInfo = data.status || null;
      if (activeTab === 'config') render();
    };

    const open = () => {
      modal.hidden = false;
      document.body.classList.add('cfg-open');
      toastEl.hidden = true;
      editingGroup = null;
      syncTabButtons();
      bodyEl.innerHTML = '<div class="cfg-loading">加载配置中…</div>';
      if (activeTab === 'layout') {
        fetchLayout(false).catch((e) => {
          bodyEl.innerHTML = `<div class="cfg-loading err">加载失败：${esc(e.message || e)}</div>`;
        });
      } else {
        fetchList().then(() => {
          syncLocalBackup();
          if (pendingRestoreNotice > 0) {
            showToast(`已从本浏览器备份自动恢复 ${pendingRestoreNotice} 项缺失配置`, true);
            pendingRestoreNotice = 0;
          }
        }).catch((e) => {
          bodyEl.innerHTML = `<div class="cfg-loading err">加载失败：${esc(e.message || e)}</div>`;
        });
      }
    };
    const close = () => {
      modal.hidden = true;
      editingGroup = null;
      document.body.classList.remove('cfg-open');
    };

    cfgBtn.addEventListener('click', open);
    modal.addEventListener('input', (e) => {
      if (activeTab !== 'layout' || !layoutDraft) return;
      const tabInp = e.target.closest('[data-lo-tab-name]');
      if (tabInp) {
        const t = layoutDraft.tabs.find((x) => x.tabCode === tabInp.dataset.loTabName);
        if (t) { t.tabName = tabInp.value; layoutDirty = true; }
        return;
      }
      const modInp = e.target.closest('[data-lo-mod-name]');
      if (modInp) {
        const tabObj = layoutDraft.tabs.find((x) => x.tabCode === selectedTabCode);
        const m = tabObj && (tabObj.modules || []).find((x) => x.moduleId === modInp.dataset.loModName);
        if (m) { m.moduleName = modInp.value; layoutDirty = true; }
      }
    });

    modal.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { close(); return; }
      const tabSwitch = e.target.closest('.cfg-tab-btn');
      if (tabSwitch && tabSwitch.dataset.cfgTab) {
        const next = tabSwitch.dataset.cfgTab;
        if (next === activeTab) return;
        activeTab = next;
        syncTabButtons();
        if (activeTab === 'layout') {
          if (layoutDraft) renderLayout();
          else {
            bodyEl.innerHTML = '<div class="cfg-loading">加载 Tab 与模块定义中…</div>';
            fetchLayout(false).catch((err) => { bodyEl.innerHTML = `<div class="cfg-loading err">加载失败：${esc(err.message || err)}</div>`; });
          }
        } else {
          if (items.length) render();
          else {
            bodyEl.innerHTML = '<div class="cfg-loading">加载配置中…</div>';
            fetchList().catch((err) => { bodyEl.innerHTML = `<div class="cfg-loading err">加载失败：${esc(err.message || err)}</div>`; });
          }
        }
        return;
      }

      if (activeTab === 'layout' && layoutDraft) {
        const saveBtn = e.target.closest('[data-lo-save]');
        if (saveBtn) {
          saveBtn.disabled = true;
          fetch('/api/layout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tabs: layoutDraft.tabs }),
          })
            .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
            .then(({ ok, d }) => {
              if (!ok || !d || !d.layout) throw new Error((d && d.error) || '保存失败');
              layoutDraft = JSON.parse(JSON.stringify(d.layout));
              layoutDirty = false;
              if (window.SITE_CONFIG && typeof window.SITE_CONFIG.applyLayout === 'function') {
                window.SITE_CONFIG.applyLayout(d.layout);
              }
              renderLayout();
              showToast('已保存 Tab 与模块排序至 SQLite 并刷新缓存，当前页面已热生效', true);
            })
            .catch((err) => {
              saveBtn.disabled = false;
              showToast('保存布局失败：' + (err.message || err), false);
            });
          return;
        }
        const resetBtn = e.target.closest('[data-lo-reset]');
        if (resetBtn) {
          resetBtn.disabled = true;
          fetch('/api/layout/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
            .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
            .then(({ ok, d }) => {
              if (!ok || !d || !d.layout) throw new Error((d && d.error) || '重置失败');
              layoutDraft = JSON.parse(JSON.stringify(d.layout));
              layoutDirty = false;
              if (window.SITE_CONFIG && typeof window.SITE_CONFIG.applyLayout === 'function') {
                window.SITE_CONFIG.applyLayout(d.layout);
              }
              renderLayout();
              showToast('已恢复默认 Tab 与模块排序并刷新缓存', true);
            })
            .catch((err) => {
              resetBtn.disabled = false;
              showToast('恢复默认失败：' + (err.message || err), false);
            });
          return;
        }
        const pickTab = e.target.closest('[data-tab-select]');
        if (pickTab) {
          selectedTabCode = pickTab.dataset.tabSelect;
          renderLayout();
          return;
        }
        const tabRow = e.target.closest('[data-lo-tab-idx]');
        if (tabRow) {
          const idx = Number(tabRow.dataset.loTabIdx);
          const mv = e.target.closest('[data-tab-move]');
          if (mv && moveItem(layoutDraft.tabs, idx, Number(mv.dataset.tabMove))) {
            layoutDirty = true;
            renderLayout();
            return;
          }
          if (e.target.closest('[data-tab-top]') && moveToTop(layoutDraft.tabs, idx)) {
            layoutDirty = true;
            renderLayout();
            return;
          }
        }
        const modRow = e.target.closest('[data-lo-mod-idx]');
        if (modRow) {
          const tabObj = layoutDraft.tabs.find((x) => x.tabCode === selectedTabCode);
          const mods = tabObj && tabObj.modules;
          const idx = Number(modRow.dataset.loModIdx);
          const mv = e.target.closest('[data-mod-move]');
          if (mods && mv && moveItem(mods, idx, Number(mv.dataset.modMove))) {
            layoutDirty = true;
            renderLayout();
            return;
          }
          if (mods && e.target.closest('[data-mod-top]') && moveToTop(mods, idx)) {
            layoutDirty = true;
            renderLayout();
            return;
          }
        }
        return;
      }

      const groupEl = e.target.closest('.cfg-group');
      const row = e.target.closest('.cfg-row');

      if (row && e.target.closest('.cfg-show')) {
        const key = row.dataset.key;
        const item = items.find((it) => it.key === key);
        if (item && item.writeOnly) return;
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
        const secretKeys = groupList.filter((it) => it.secret && !it.writeOnly && !Object.prototype.hasOwnProperty.call(revealed, it.key)).map((it) => it.key);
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
          if (!input) continue;
          const val = input.value.trim();
          // 只写型密钥保存后不可回显，留空表示保持当前值，输入新值才覆盖
          if (it.writeOnly && !val) continue;
          updates[it.key] = val;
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
    return true;
  }

  function runAfterConfigLoad(opts) {
    const o = opts || {};
    const refreshId = o.refreshId || 'refreshBtn';
    const cfgId = o.cfgId || 'cfgBtn';
    const run = () => {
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
            const rb = document.getElementById(refreshId);
            if (rb && !rb.disabled) { rb.click(); return; }
            if (tries++ < 80) setTimeout(triggerRefresh, 250);
          };
          setTimeout(triggerRefresh, 300);
        }
        if (rollbackInfo) {
          setTimeout(() => {
            const cb = document.getElementById(cfgId);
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
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
    else run();
  }

  window.SiteSettings = { mount, runAfterConfigLoad };
})();
