/* 全站共享信息提示弹框（SiteNotice，唯一实现）：文案非空时由 /api/site-notice 驱动整屏弹出。 */
(function () {
  'use strict';
  if (window.__siteNoticeReady) return;
  window.__siteNoticeReady = true;

  const SOURCE = '/api/site-notice';
  let modal = null;
  let textEl = null;
  let urlRow = null;
  let urlEl = null;
  let lastFocus = null;

  function normalizeNoticeUrl(raw) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    if (s.charAt(0) === '/' && s.charAt(1) !== '/') {
      try {
        const u = new URL(s, 'http://localhost');
        return (u.protocol === 'http:' || u.protocol === 'https:') ? s : '';
      } catch { return ''; }
    }
    if (!/^https?:\/\//i.test(s)) return '';
    try {
      const u = new URL(s);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? s : '';
    } catch { return ''; }
  }

  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'sn-modal';
    modal.id = 'siteNoticeModal';
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    modal.innerHTML = `
      <div class="sn-mask" data-sn-close="1"></div>
      <div class="sn-dialog" role="alertdialog" aria-modal="true" aria-labelledby="siteNoticeTitle" aria-describedby="siteNoticeText">
        <button type="button" class="sn-close" data-sn-close="1" aria-label="关闭提示">✕</button>
        <div class="sn-head">
          <div class="sn-icon" aria-hidden="true">!</div>
          <div>
            <div class="sn-eyebrow">SITE NOTICE · 全站提示</div>
            <h2 class="sn-title" id="siteNoticeTitle">重要提示</h2>
          </div>
        </div>
        <div class="sn-text" id="siteNoticeText"></div>
        <div class="sn-url-row" id="siteNoticeUrlRow" hidden>
          <span class="sn-url-label">相关链接（点击后在当前页打开）</span>
          <a class="sn-url" id="siteNoticeUrl" target="_self" rel="noopener noreferrer"></a>
        </div>
        <div class="sn-foot">
          <button type="button" class="sn-ok" data-sn-close="1">我知道了，关闭</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    textEl = modal.querySelector('#siteNoticeText');
    urlRow = modal.querySelector('#siteNoticeUrlRow');
    urlEl = modal.querySelector('#siteNoticeUrl');

    modal.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('[data-sn-close]')) close();
    });
    document.addEventListener('keydown', (e) => {
      if (!modal || modal.hidden) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key === 'Tab') {
        const items = modal.querySelectorAll('button:not([disabled]), a[href]');
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    return modal;
  }

  function show(notice) {
    const text = String(notice && notice.text != null ? notice.text : '').trim();
    if (!text) {
      close();
      return;
    }
    const wasHidden = !modal || modal.hidden;
    ensureModal();
    textEl.textContent = text;
    const url = normalizeNoticeUrl(notice && notice.url);
    if (url) {
      urlEl.href = url;
      urlEl.textContent = url;
      urlRow.hidden = false;
    } else {
      urlEl.removeAttribute('href');
      urlEl.textContent = '';
      urlRow.hidden = true;
    }
    if (wasHidden) lastFocus = document.activeElement;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('site-notice-open');
    if (wasHidden) {
      requestAnimationFrame(() => {
        const ok = modal.querySelector('.sn-ok');
        if (ok) ok.focus();
      });
    }
  }

  function close() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    textEl.textContent = '';
    urlEl.removeAttribute('href');
    urlEl.textContent = '';
    urlRow.hidden = true;
    document.body.classList.remove('site-notice-open');
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus(); } catch { /* ignore */ }
    }
    lastFocus = null;
  }

  async function refresh() {
    let timer = null;
    let ctrl = null;
    try {
      if (typeof AbortController !== 'undefined') {
        ctrl = new AbortController();
        timer = setTimeout(() => ctrl.abort(), 8000);
      }
      const res = await fetch(SOURCE, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) return;
      const data = await res.json();
      if (data && String(data.text || '').trim()) show(data);
      else close();
    } catch { /* 静默失败：不阻断页面 */ }
    finally {
      if (timer) clearTimeout(timer);
    }
  }

  window.SiteNotice = { refresh, open: show, close, _test: { normalizeNoticeUrl } };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { refresh(); }, { once: true });
    else refresh();
  }
})();
