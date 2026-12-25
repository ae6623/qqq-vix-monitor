'use strict';

/* A股监控页：嵌入外部 A队监控（iframe）；本脚本只维护顶栏状态、页脚时间与刷新重载，不读取 iframe 内部。 */
(function () {
  const $ = (id) => document.getElementById(id);
  const FRAME_BASE = 'https://luoyu-a.app.workbuddy.host/?sharecode=HQUSE3JWOA';

  function clockText() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function setStatus(ok, msg) {
    const pill = $('livePill');
    const txt = $('liveText');
    const asof = $('asof');
    const foot = $('ashareFoot');
    const wrap = $('ashareFrameWrap');
    if (pill) pill.classList.toggle('stale', !ok);
    if (wrap) wrap.classList.toggle('is-loading', !ok);
    if (txt) txt.textContent = ok ? '嵌入页 · A队监控' : (msg || '嵌入页加载异常');
    if (asof) asof.textContent = '更新 ' + clockText();
    if (foot) foot.textContent = `嵌入来源：luoyu-a.app.workbuddy.host · ${ok ? '已加载' : '加载中/异常，可点刷新重试'} · 数据口径以嵌入页说明为准`;
  }

  function frameUrl() {
    const u = new URL(FRAME_BASE);
    u.searchParams.set('_ts', String(Date.now()));
    return u.toString();
  }

  const frame = $('ashareFrame');
  if (frame) {
    frame.addEventListener('load', () => setStatus(true));
    frame.addEventListener('error', () => setStatus(false, '嵌入页加载失败'));
    setTimeout(() => {
      const wrap = $('ashareFrameWrap');
      if (wrap && wrap.classList.contains('is-loading')) setStatus(true);
    }, 6000);
  }
  setStatus(false, '连接中');

  const btn = $('refreshBtn');
  if (btn && frame) {
    btn.addEventListener('click', () => {
      btn.classList.add('spin');
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        try { btn.classList.remove('spin'); } catch (e) { /* ignore */ }
        setStatus(true);
      };
      frame.addEventListener('load', finish, { once: true });
      try {
        frame.src = frameUrl();
      } catch (e) { finish(); }
      setStatus(false, '正在重新加载嵌入页');
      setTimeout(finish, 8000);
    });
  }
})();
