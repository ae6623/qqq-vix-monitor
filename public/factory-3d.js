/* 3D 生产工厂与 AI 核心大脑数字孪生引擎（window.Factory3D）：
 *   - Three.js WebGL 工业级全息数字孪生场景：程序化电路底板纹理、服务器机柜 LED 纹理、
 *     加性体积光晕精灵（Additive Bloom Sprite）、8 座精细多部件工业建筑模型、
 *     双轨光纤输送管线与彗星尾迹数据包、扫描激光门、全息神经中枢大脑与环境粒子尘埃
 *   - 首帧即时启动零依赖 3D 透视投影 Canvas 引擎（离线或无 WebGL 时无缝常驻，零报错） */
(function () {
  'use strict';
  if (window.Factory3D) return;

  const THREE_CDNS = [
    'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js',
    'https://cdn.bootcdn.net/ajax/libs/three.js/0.160.0/three.min.js',
  ];

  // 紧凑饱满的 8 工位双层马蹄形产线布局（前后纵深错位防遮挡，居中抬升 AI 核心大脑）
  const NODE_POS = {
    sources:     [-8.2, 0.0, -3.8],
    warehouse:   [-3.4, 0.0, -4.3],
    strategies:  [ 1.6, 0.0, -4.3],
    etf_line:    [ 6.4, 0.0, -3.5],
    world_state: [ 8.6, 0.0,  0.8],
    sentinel:    [ 4.6, 0.0,  4.0],
    brain:       [-0.8, 0.35, 3.3],
    output:      [-6.8, 0.0,  3.5],
  };

  const MAIN_LINKS = [
    ['sources', 'warehouse'],
    ['warehouse', 'strategies'],
    ['strategies', 'etf_line'],
    ['etf_line', 'world_state'],
    ['world_state', 'sentinel'],
    ['sentinel', 'brain'],
    ['brain', 'output'],
  ];

  const FEEDBACK_LINKS = [
    ['brain', 'warehouse'],
    ['world_state', 'brain'],
  ];

  function readThemePalette() {
    const cs = getComputedStyle(document.documentElement);
    const pick = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
    return {
      bg: pick('--c-bg', '#070c18'),
      up: pick('--c-up', '#f87171'),
      down: pick('--c-down', '#34d399'),
      warn: pick('--c-warn', '#f5b942'),
      accent: pick('--c-accent', '#38bdf8'),
      text: pick('--c-text', '#e2e8f0'),
      muted: pick('--c-muted', '#94a3b8'),
    };
  }

  function toneHex(tone) {
    if (tone === 'up') return 0xf87171;
    if (tone === 'warn') return 0xf5b942;
    if (tone === 'accent') return 0x38bdf8;
    if (tone === 'down') return 0x34d399;
    return 0x64748b;
  }

  function toneCss(tone, pal) {
    if (tone === 'up') return pal.up;
    if (tone === 'warn') return pal.warn;
    if (tone === 'accent') return pal.accent;
    if (tone === 'down') return pal.down;
    return pal.muted;
  }

  function hasWebGL() {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
    } catch {
      return false;
    }
  }

  function loadScriptUrl(url, timeoutMs) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      const timer = setTimeout(() => finish(null), timeoutMs);
      const s = document.createElement('script');
      s.src = url;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.onload = () => { clearTimeout(timer); finish(window.THREE || null); };
      s.onerror = () => { clearTimeout(timer); finish(null); };
      document.head.appendChild(s);
    });
  }

  async function loadThree(timeoutMs = 5500) {
    if (window.THREE) return window.THREE;
    if (!hasWebGL()) return null;
    if (typeof location !== 'undefined' && /[?&]renderer=2d\b/.test(location.search)) {
      return null;
    }
    for (const url of THREE_CDNS) {
      const lib = await loadScriptUrl(url, timeoutMs);
      if (lib) return lib;
    }
    return null;
  }

  /* ---------------- 程序化工业纹理生成器（零外部图片依赖） ---------------- */

  function makeGlowTexture(THREE, r, g, b) {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, `rgba(${r},${g},${b},1)`);
    grad.addColorStop(0.22, `rgba(${r},${g},${b},0.62)`);
    grad.addColorStop(0.55, `rgba(${r},${g},${b},0.16)`);
    grad.addColorStop(1.0, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function makeCyberFloorTexture(THREE) {
    const W = 1024;
    const H = 640;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');

    // 深空金属底板渐变
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.52, 40, W * 0.5, H * 0.5, W * 0.58);
    bg.addColorStop(0, '#0d182d');
    bg.addColorStop(0.65, '#08101f');
    bg.addColorStop(1, '#040812');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 细密工业蓝图网格
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.065)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 32) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y <= H; y += 32) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // 主扇区粗线与十字刻度
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.lineWidth = 1.2;
    for (let x = 0; x <= W; x += 128) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y <= H; y += 128) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // 三大区域底板框线
    const drawZone = (x, y, w, h, label, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.font = '700 13px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(label, x + 10, y + 18);
    };
    drawZone(96, 84, 340, 178, 'ZONE 01 // DATA WAREHOUSE', 'rgba(56, 189, 248, 0.36)');
    drawZone(454, 84, 444, 178, 'ZONE 02 // QUANT & ETF FORGE', 'rgba(52, 211, 153, 0.34)');
    drawZone(180, 326, 680, 224, 'ZONE 03 // AI SENTINEL CORE & WECOM DISPATCH', 'rgba(248, 113, 113, 0.34)');

    // AI 大脑中枢同心雷达圆环
    const bx = W * 0.48;
    const by = H * 0.66;
    [52, 92, 134].forEach((r, idx) => {
      ctx.beginPath();
      ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.strokeStyle = idx === 0 ? 'rgba(56, 189, 248, 0.42)' : 'rgba(56, 189, 248, 0.16)';
      ctx.lineWidth = idx === 0 ? 1.8 : 1;
      ctx.stroke();
    });

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  function makeRackTexture(THREE, accentHexStr) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0c1526';
    ctx.fillRect(0, 0, 128, 256);

    for (let row = 0; row < 10; row++) {
      const y = 10 + row * 24;
      ctx.fillStyle = '#152238';
      ctx.fillRect(10, y, 108, 17);
      // 散热槽
      ctx.fillStyle = '#070d19';
      ctx.fillRect(16, y + 5, 58, 7);
      // 状态 LED 灯珠
      ctx.fillStyle = row % 3 === 0 ? accentHexStr : '#38bdf8';
      ctx.fillRect(84, y + 6, 8, 5);
      ctx.fillStyle = row % 2 === 0 ? '#34d399' : '#f5b942';
      ctx.fillRect(98, y + 6, 8, 5);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  /* ---------------- 引擎 A：零依赖 3D 透视投影 Canvas 引擎（瞬时启动 & 离线兜底） ---------------- */
  function createCanvas3DEngine(host, state, callbacks) {
    const canvas = document.createElement('canvas');
    canvas.className = 'fac-3d-canvas';
    host.innerHTML = '';
    host.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    const cam = {
      yaw: -0.22, pitch: 0.48, dist: 19.5,
      tx: 0, ty: 0.2, tz: 0,
      goalYaw: -0.22, goalPitch: 0.48, goalDist: 19.5,
      goalTx: 0, goalTy: 0.2, goalTz: 0,
    };

    let width = 800;
    let height = 460;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let rafId = 0;
    let destroyed = false;
    let inViewport = true;
    let lastFrameMs = 0;
    let hits = [];

    function resize() {
      const rect = host.getBoundingClientRect();
      width = Math.max(300, Math.round(rect.width || 800));
      height = Math.max(320, Math.round(rect.height || 460));
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    function project(wx, wy, wz) {
      const dx = wx - cam.tx;
      const dy = wy - cam.ty;
      const dz = wz - cam.tz;
      const cy = Math.cos(cam.yaw);
      const sy = Math.sin(cam.yaw);
      const rx = dx * cy - dz * sy;
      const rz = dx * sy + dz * cy;
      const cp = Math.cos(cam.pitch);
      const sp = Math.sin(cam.pitch);
      const ry = dy * cp - rz * sp;
      const rz2 = dy * sp + rz * cp + cam.dist;
      const fov = Math.min(width, height) * 1.18;
      const scale = fov / Math.max(2, rz2);
      return { x: width * 0.5 + rx * scale, y: height * 0.54 - ry * scale, z: rz2, scale };
    }

    function drawPoly(pts, fill, stroke, lw = 1) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    }

    function drawExtrudedBox(cx, cy, cz, sx, sy, sz, accent, active) {
      const hx = sx * 0.5; const hz = sz * 0.5;
      const corners = [
        [-hx, 0, -hz], [hx, 0, -hz], [hx, 0, hz], [-hx, 0, hz],
        [-hx, sy, -hz], [hx, sy, -hz], [hx, sy, hz], [-hx, sy, hz],
      ].map(([ox, oy, oz]) => project(cx + ox, cy + oy, cz + oz));

      const faces = [
        { idx: [0, 1, 5, 4], shade: 'rgba(14, 26, 46, 0.94)' },
        { idx: [1, 2, 6, 5], shade: 'rgba(20, 38, 66, 0.94)' },
        { idx: [2, 3, 7, 6], shade: 'rgba(11, 22, 40, 0.94)' },
        { idx: [3, 0, 4, 7], shade: 'rgba(17, 32, 56, 0.94)' },
        { idx: [4, 5, 6, 7], shade: active ? 'rgba(56, 189, 248, 0.42)' : 'rgba(30, 56, 92, 0.92)' },
      ].map((f) => ({
        ...f,
        pts: f.idx.map((i) => corners[i]),
        avgZ: f.idx.reduce((s, i) => s + corners[i].z, 0) / 4,
      })).sort((a, b) => b.avgZ - a.avgZ);

      for (const f of faces) {
        drawPoly(f.pts, f.shade, active ? '#38bdf8' : accent, active ? 1.5 : 1.0);
      }
      // 机柜发光横条
      for (let lvl = 0.28; lvl <= 0.78; lvl += 0.24) {
        const l1 = project(cx - hx * 0.72, cy + sy * lvl, cz + hz + 0.02);
        const l2 = project(cx + hx * 0.72, cy + sy * lvl, cz + hz + 0.02);
        ctx.strokeStyle = accent;
        ctx.lineWidth = Math.max(1.5, l1.scale * 0.07);
        ctx.beginPath(); ctx.moveTo(l1.x, l1.y); ctx.lineTo(l2.x, l2.y); ctx.stroke();
      }
    }

    function drawCylinderTower(cx, cy, cz, rad, h, accent, active) {
      const segs = 10;
      const bot = []; const top = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        bot.push(project(cx + Math.cos(a) * rad, cy, cz + Math.sin(a) * rad));
        top.push(project(cx + Math.cos(a) * rad, cy + h, cz + Math.sin(a) * rad));
      }
      const quads = [];
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        const avgZ = (bot[i].z + bot[j].z + top[i].z + top[j].z) / 4;
        quads.push({ pts: [bot[i], bot[j], top[j], top[i]], avgZ, lit: i % 2 === 0 });
      }
      quads.sort((a, b) => b.avgZ - a.avgZ);
      for (const q of quads) {
        drawPoly(q.pts, q.lit ? 'rgba(18, 36, 62, 0.92)' : 'rgba(11, 23, 42, 0.92)', 'rgba(56, 189, 248, 0.35)', 0.8);
      }
      drawPoly(top, active ? 'rgba(56, 189, 248, 0.45)' : 'rgba(26, 48, 82, 0.94)', active ? '#38bdf8' : accent, active ? 1.8 : 1.2);
    }

    function drawPedestal(cx, cy, cz, rad, col, active) {
      const segs = 8;
      const ring = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2 + Math.PI / 8;
        ring.push(project(cx + Math.cos(a) * rad, cy + 0.03, cz + Math.sin(a) * rad));
      }
      drawPoly(ring, active ? 'rgba(56, 189, 248, 0.24)' : 'rgba(15, 28, 52, 0.72)', active ? '#38bdf8' : col, active ? 2.0 : 1.1);
    }

    function drawBrainCore(cx, cy, cz, sec, accent, active) {
      drawPedestal(cx, cy - 0.32, cz, 1.55, accent, active);
      const center = project(cx, cy + 1.05, cz);
      const r = Math.max(20, 1.05 * center.scale);
      const glow = ctx.createRadialGradient(center.x, center.y, 2, center.x, center.y, r * 2.1);
      glow.addColorStop(0, 'rgba(56, 189, 248, 0.65)');
      glow.addColorStop(0.45, 'rgba(52, 211, 153, 0.24)');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(center.x, center.y, r * 2.1, 0, Math.PI * 2); ctx.fill();

      // 立体球体核心
      const sph = ctx.createRadialGradient(center.x - r * 0.3, center.y - r * 0.3, r * 0.1, center.x, center.y, r);
      sph.addColorStop(0, '#7dd3fc');
      sph.addColorStop(0.5, '#0ea5e9');
      sph.addColorStop(1, '#082f49');
      ctx.fillStyle = sph;
      ctx.beginPath(); ctx.arc(center.x, center.y, r, 0, Math.PI * 2); ctx.fill();

      // 两条倾斜旋转轨道环
      for (const tilt of [0.42, -0.52]) {
        ctx.beginPath();
        for (let i = 0; i <= 32; i++) {
          const a = (i / 32) * Math.PI * 2 + sec * (tilt > 0 ? 0.9 : -0.7);
          const ox = Math.cos(a) * 1.48;
          const oz = Math.sin(a) * 1.48;
          const oy = Math.sin(a) * Math.sin(tilt) * 0.85;
          const pt = project(cx + ox, cy + 1.05 + oy, cz + oz);
          if (i === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
        }
        ctx.strokeStyle = tilt > 0 ? 'rgba(56, 189, 248, 0.85)' : 'rgba(52, 211, 153, 0.75)';
        ctx.lineWidth = active ? 2.0 : 1.4;
        ctx.stroke();
      }
    }

    function renderFrame(t) {
      if (destroyed) return;
      rafId = requestAnimationFrame(renderFrame);
      if (!inViewport || document.hidden) return;
      if (t - lastFrameMs < 32) return; // 限帧 30fps，大幅降低超宽屏主线程占用
      lastFrameMs = t;

      const sec = t * 0.001;
      cam.yaw += (cam.goalYaw - cam.yaw) * 0.09;
      cam.pitch += (cam.goalPitch - cam.pitch) * 0.09;
      cam.dist += (cam.goalDist - cam.dist) * 0.09;
      cam.tx += (cam.goalTx - cam.tx) * 0.09;
      cam.ty += (cam.goalTy - cam.ty) * 0.09;
      cam.tz += (cam.goalTz - cam.tz) * 0.09;
      if (!dragging && state.autoRotate) cam.goalYaw += 0.0014;

      const pal = readThemePalette();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bg = ctx.createRadialGradient(width * 0.5, height * 0.48, 30, width * 0.5, height * 0.5, width * 0.65);
      bg.addColorStop(0, '#0d1a31');
      bg.addColorStop(1, '#050a14');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // 网格底板
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.11)';
      ctx.lineWidth = 1;
      for (let gx = -10; gx <= 10; gx += 2) {
        const a = project(gx, -0.05, -6);
        const b = project(gx, -0.05, 6);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (let gz = -6; gz <= 6; gz += 2) {
        const a = project(-10, -0.05, gz);
        const b = project(10, -0.05, gz);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }

      // 回流虚线管道（大脑 → 底仓自愈）
      ctx.setLineDash([5, 5]);
      for (const [f, to] of FEEDBACK_LINKS) {
        const a = NODE_POS[f]; const b = NODE_POS[to];
        const pa = project(a[0], a[1] + 0.35, a[2]);
        const pb = project(b[0], b[1] + 0.35, b[2]);
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.48)';
        ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      }
      ctx.setLineDash([]);

      // 主链路光纤管道 + 流动数据包
      for (let i = 0; i < MAIN_LINKS.length; i++) {
        const [f, to] = MAIN_LINKS[i];
        const a = NODE_POS[f];
        const b = NODE_POS[to];
        const lit = state.activeId === f || state.activeId === to;
        const pa = project(a[0], a[1] + 0.45, a[2]);
        const pb = project(b[0], b[1] + 0.45, b[2]);
        ctx.strokeStyle = lit ? pal.accent : 'rgba(56, 189, 248, 0.38)';
        ctx.lineWidth = lit ? 2.6 : 1.6;
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
        const u = (sec * (state.demoPlaying ? 0.85 : 0.42) + i * 0.15) % 1;
        const pp = project(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + 0.48, a[2] + (b[2] - a[2]) * u);
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, lit ? 4.5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = pal.accent;
        ctx.fill();
      }

      hits = [];
      const labels = [];
      const sorted = (state.stages || []).map((st) => {
        const pos = NODE_POS[st.id] || [0, 0, 0];
        return { st, pos, pr: project(pos[0], pos[1] + 0.9, pos[2]) };
      }).sort((a, b) => b.pr.z - a.pr.z);

      for (const { st, pos, pr } of sorted) {
        const active = st.id === state.activeId;
        const col = toneCss(st.status?.tone, pal);
        if (st.id === 'brain') {
          drawBrainCore(pos[0], pos[1], pos[2], sec, col, active);
        } else if (st.id === 'warehouse' || st.id === 'sources') {
          drawPedestal(pos[0], pos[1], pos[2], 1.25, col, active);
          drawCylinderTower(pos[0], pos[1] + 0.05, pos[2], 0.72, st.id === 'warehouse' ? 1.85 : 1.45, col, active);
        } else {
          drawPedestal(pos[0], pos[1], pos[2], 1.2, col, active);
          drawExtrudedBox(pos[0], pos[1] + 0.05, pos[2], 1.35, st.id === 'strategies' || st.id === 'etf_line' ? 1.75 : 1.4, 1.15, col, active);
        }
        const topPt = project(pos[0], pos[1] + (st.id === 'brain' ? 2.55 : 2.15), pos[2]);
        labels.push({ x: topPt.x, y: topPt.y, text: `0${st.idx} ${st.shortName || st.name}`, active, col });
        hits.push({ id: st.id, x: pr.x, y: pr.y, r: Math.max(30, 1.35 * pr.scale) });
      }

      // 铭牌防遮挡绘制
      for (const lb of labels) {
        ctx.font = '700 11px system-ui, sans-serif';
        const tw = ctx.measureText(lb.text).width + 14;
        ctx.fillStyle = lb.active ? 'rgba(14, 42, 74, 0.94)' : 'rgba(9, 17, 32, 0.86)';
        ctx.strokeStyle = lb.active ? pal.accent : lb.col;
        ctx.lineWidth = lb.active ? 1.4 : 1;
        ctx.beginPath();
        ctx.roundRect(lb.x - tw / 2, lb.y - 18, tw, 20, 6);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = pal.text;
        ctx.textAlign = 'center';
        ctx.fillText(lb.text, lb.x, lb.y - 4);
      }
    }

    const io = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => { inViewport = !!(entries[0] && entries[0].isIntersecting); }, { threshold: 0.05 })
      : null;
    if (io) io.observe(host);

    function onDown(e) { dragging = true; moved = false; lastX = e.clientX; lastY = e.clientY; }
    function onMove(e) {
      if (!dragging) return;
      const dx = e.clientX - lastX; const dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      cam.goalYaw += dx * 0.0065;
      cam.goalPitch = Math.max(0.2, Math.min(1.18, cam.goalPitch + dy * 0.0055));
      lastX = e.clientX; lastY = e.clientY;
    }
    function onUp(e) {
      if (!dragging) return;
      dragging = false;
      if (!moved && callbacks.onSelect) {
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left; const y = e.clientY - rect.top;
        for (const h of hits) {
          if (Math.hypot(x - h.x, y - h.y) < h.r) { callbacks.onSelect(h.id); break; }
        }
      }
    }
    function onWheel(e) {
      e.preventDefault();
      cam.goalDist = Math.max(10, Math.min(32, cam.goalDist + Math.sign(e.deltaY) * 1.5));
    }

    canvas.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();
    rafId = requestAnimationFrame(renderFrame);

    return {
      engineName: '3D-Canvas（零依赖透视引擎）',
      focusStage(id) {
        const p = NODE_POS[id];
        if (!p) return;
        cam.goalTx = p[0] * 0.52; cam.goalTy = p[1] + 0.3; cam.goalTz = p[2] * 0.52; cam.goalDist = 14.5;
      },
      setPreset(name) {
        if (name === 'warehouse') { cam.goalTx = -4.8; cam.goalTy = 0.2; cam.goalTz = -3.0; cam.goalYaw = -0.3; cam.goalPitch = 0.42; cam.goalDist = 12.5; }
        else if (name === 'brain') { cam.goalTx = -0.5; cam.goalTy = 0.7; cam.goalTz = 2.6; cam.goalYaw = 0.22; cam.goalPitch = 0.38; cam.goalDist = 11.5; }
        else { cam.goalTx = 0; cam.goalTy = 0.2; cam.goalTz = 0; cam.goalYaw = -0.22; cam.goalPitch = 0.48; cam.goalDist = 19.5; }
      },
      update() {},
      destroy() {
        destroyed = true; cancelAnimationFrame(rafId); ro.disconnect(); if (io) io.disconnect();
        canvas.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('wheel', onWheel);
      },
    };
  }

  /* ---------------- 引擎 B：Three.js 工业全息数字孪生 WebGL 3D 引擎 ---------------- */
  function createThreeEngine(THREE, host, state, callbacks) {
    const rect = host.getBoundingClientRect();
    let width = Math.max(300, Math.round(rect.width || 800));
    let height = Math.max(340, Math.round(rect.height || 460));

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x050a16, 0.022);

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 140);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.className = 'fac-3d-canvas';

    host.innerHTML = '';
    host.appendChild(renderer.domElement);
    const labelLayer = document.createElement('div');
    labelLayer.className = 'fac-3d-labels';
    host.appendChild(labelLayer);

    // 专业三点式科技布光
    scene.add(new THREE.HemisphereLight(0x8ec5ff, 0x0b1224, 0.85));
    const keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.25);
    keyLight.position.set(12, 20, 12);
    scene.add(keyLight);
    const fillCyan = new THREE.PointLight(0x38bdf8, 2.8, 32);
    fillCyan.position.set(-7, 6.5, -5);
    scene.add(fillCyan);
    const brainGlowLight = new THREE.PointLight(0x34d399, 2.4, 22);
    brainGlowLight.position.set(-0.6, 4.2, 2.8);
    scene.add(brainGlowLight);
    const rimCoral = new THREE.PointLight(0xf87171, 1.5, 24);
    rimCoral.position.set(8, 5, 4);
    scene.add(rimCoral);

    // 程序化发光精灵贴图（软体积泛光）
    const glowCyan = makeGlowTexture(THREE, 56, 189, 248);
    const glowGreen = makeGlowTexture(THREE, 52, 211, 153);
    const glowRed = makeGlowTexture(THREE, 248, 113, 113);
    const glowAmber = makeGlowTexture(THREE, 245, 185, 66);
    const pickGlowTex = (tone) => (tone === 'up' ? glowRed : tone === 'warn' ? glowAmber : tone === 'down' ? glowGreen : glowCyan);

    function addHaloSprite(parent, tex, scale, y, opacity = 0.75) {
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.scale.set(scale, scale, 1);
      sp.position.y = y;
      parent.add(sp);
      return sp;
    }

    // 赛博工业蓝图地板（程序化电路与分区标线）
    const floorTex = makeCyberFloorTexture(THREE);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 16.2),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.55,
        metalness: 0.35,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    scene.add(floor);

    // 精致外围发光边框
    const borderEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(26, 0.04, 16.2)),
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.32 })
    );
    borderEdges.position.y = -0.02;
    scene.add(borderEdges);

    // 空间微尘粒子场（营造深空纵深感）
    const dustCount = 220;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 26;
      dustPos[i * 3 + 1] = 0.4 + Math.random() * 8.5;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 16;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0x7dd3fc,
        size: 0.09,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    scene.add(dustPoints);

    // 公共材质池（暗黑钛金属 + 磨砂玻璃 + 发光边线）
    const matTitanium = new THREE.MeshStandardMaterial({ color: 0x111c32, metalness: 0.78, roughness: 0.28 });
    const matDarkFrame = new THREE.MeshStandardMaterial({ color: 0x1a2842, metalness: 0.7, roughness: 0.32 });
    const matGlass = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      metalness: 0.1,
      roughness: 0.12,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    const rackTexCyan = makeRackTexture(THREE, '#38bdf8');
    const rackTexGreen = makeRackTexture(THREE, '#34d399');

    function addWireEdges(parent, geo, color, opacity = 0.72, pos = null) {
      const line = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color, transparent: true, opacity })
      );
      if (pos) line.position.set(pos[0], pos[1], pos[2]);
      parent.add(line);
      return line;
    }

    function createPlinth(g, stageId, accentHex, radius = 1.48) {
      // 八角工业钛金底座 + 发光切边
      const baseGeo = new THREE.CylinderGeometry(radius * 0.92, radius, 0.26, 8);
      const base = new THREE.Mesh(baseGeo, matTitanium);
      base.position.y = 0.13;
      base.userData.stageId = stageId;
      g.add(base);
      clickMeshes.push(base);
      addWireEdges(g, baseGeo, accentHex, 0.45, [0, 0.13, 0]);

      // 内嵌发光状态环
      const ringMat = new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.98, radius * 1.12, 40), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.03;
      g.add(ring);

      // 选中态垂直全息光束（默认隐藏，选中高亮）
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.85, radius * 0.95, 3.6, 24, 1, true), beamMat);
      beam.position.y = 1.9;
      g.add(beam);

      return { ring, ringMat, beamMat };
    }

    const stationMap = new Map();
    const clickMeshes = [];
    const labelEls = new Map();
    const animators = [];

    // 构造 8 座精细多部件建筑模型
    for (const st of state.stages || []) {
      const pos = NODE_POS[st.id] || [0, 0, 0];
      const accent = toneHex(st.status?.tone);
      const g = new THREE.Group();
      g.position.set(pos[0], pos[1], pos[2]);

      const isBrain = st.id === 'brain';
      const { ring, ringMat, beamMat } = createPlinth(g, st.id, accent, isBrain ? 2.05 : 1.45);
      let labelHeight = 2.85;

      if (st.id === 'sources') {
        // 1. 多源遥测信号阵列塔：主塔架 + 3 面抛物雷达碟 + 脉冲扩散波环
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.36, 1.95, 6), matDarkFrame);
        mast.position.y = 1.2;
        mast.userData.stageId = st.id;
        g.add(mast);
        clickMeshes.push(mast);
        addWireEdges(g, new THREE.CylinderGeometry(0.14, 0.36, 1.95, 6), 0x38bdf8, 0.55, [0, 1.2, 0]);

        const dishGroup = new THREE.Group();
        dishGroup.position.y = 1.65;
        for (let i = 0; i < 3; i++) {
          const ang = (i * Math.PI * 2) / 3;
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, 0.08), matDarkFrame);
          arm.position.set(Math.cos(ang) * 0.38, 0, Math.sin(ang) * 0.38);
          arm.rotation.y = -ang;
          dishGroup.add(arm);
          const dish = new THREE.Mesh(
            new THREE.CylinderGeometry(0.32, 0.08, 0.14, 16),
            new THREE.MeshStandardMaterial({ color: 0x1e293b, emissive: accent, emissiveIntensity: 0.45, metalness: 0.6, roughness: 0.25 })
          );
          dish.position.set(Math.cos(ang) * 0.72, 0.14, Math.sin(ang) * 0.72);
          dish.rotation.z = 0.55;
          dish.rotation.y = -ang;
          dishGroup.add(dish);
        }
        g.add(dishGroup);
        const wave = new THREE.Mesh(
          new THREE.RingGeometry(0.35, 0.44, 32),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.7, side: THREE.DoubleSide })
        );
        wave.rotation.x = -Math.PI / 2;
        wave.position.y = 2.25;
        g.add(wave);
        addHaloSprite(g, glowCyan, 2.2, 2.2, 0.68);
        animators.push((sec) => {
          dishGroup.rotation.y = sec * 0.55;
          const p = (sec * 0.7) % 1;
          wave.scale.setScalar(0.5 + p * 2.4);
          wave.material.opacity = (1 - p) * 0.65;
        });
      } else if (st.id === 'warehouse') {
        // 2. SQLite 数据底仓：三联服务器机柜（LED 纹理）+ 透明冷库玻璃外壳 + 发光顶部散热环
        const rackMat = new THREE.MeshStandardMaterial({
          map: rackTexCyan,
          emissiveMap: rackTexCyan,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.55,
          roughness: 0.4,
          metalness: 0.5,
        });
        [-0.56, 0, 0.56].forEach((ox, idx) => {
          const h = idx === 1 ? 1.72 : 1.48;
          const rack = new THREE.Mesh(new THREE.BoxGeometry(0.42, h, 0.85), rackMat);
          rack.position.set(ox, 0.26 + h / 2, 0);
          rack.userData.stageId = st.id;
          g.add(rack);
          clickMeshes.push(rack);
        });
        const glassGeo = new THREE.BoxGeometry(1.96, 1.95, 1.32);
        const glass = new THREE.Mesh(glassGeo, matGlass);
        glass.position.y = 1.24;
        glass.userData.stageId = st.id;
        g.add(glass);
        clickMeshes.push(glass);
        addWireEdges(g, glassGeo, accent, 0.65, [0, 1.24, 0]);
        addHaloSprite(g, pickGlowTex(st.status?.tone), 2.5, 1.3, 0.55);
      } else if (st.id === 'strategies') {
        // 3. 26 策略量子算力车间：2×2×2 发光算力核矩阵 + 金属外骨框架 + 双反旋精度环
        const coreGroup = new THREE.Group();
        coreGroup.position.y = 1.25;
        const unitGeo = new THREE.BoxGeometry(0.36, 0.36, 0.36);
        const unitMat = new THREE.MeshStandardMaterial({
          map: rackTexGreen,
          emissive: 0x34d399,
          emissiveIntensity: 0.52,
          metalness: 0.55,
          roughness: 0.25,
        });
        for (const ox of [-0.36, 0.36]) {
          for (const oy of [-0.36, 0.36]) {
            for (const oz of [-0.36, 0.36]) {
              const cube = new THREE.Mesh(unitGeo, unitMat);
              cube.position.set(ox, oy, oz);
              cube.userData.stageId = st.id;
              coreGroup.add(cube);
              clickMeshes.push(cube);
            }
          }
        }
        g.add(coreGroup);
        const cageGeo = new THREE.BoxGeometry(1.56, 1.56, 1.56);
        addWireEdges(g, cageGeo, 0x38bdf8, 0.55, [0, 1.25, 0]);
        const ringA = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.03, 8, 36), new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.72 }));
        ringA.position.y = 1.25;
        ringA.rotation.x = Math.PI / 2.2;
        g.add(ringA);
        addHaloSprite(g, glowGreen, 2.7, 1.25, 0.52);
        animators.push((sec) => {
          coreGroup.rotation.y = sec * 0.4;
          ringA.rotation.z = -sec * 0.75;
        });
      } else if (st.id === 'etf_line') {
        // 4. 纳指三 ETF 专线：透明展柜内 3 根晶体柱（513100/513300/159509 动态高度）+ 顶部红色溢价警戒激光面
        const items = st.outputJson?.items || [];
        const cols = [0xf87171, 0x34d399, 0xf5b942];
        [-0.58, 0, 0.58].forEach((ox, idx) => {
          const prem = items[idx]?.premPct;
          const warn = items[idx]?.warnLine || 18;
          const ratio = prem != null ? Math.max(0.28, Math.min(1.18, prem / warn)) : (0.55 + idx * 0.14);
          const h = 0.45 + ratio * 1.35;
          const barGeo = new THREE.BoxGeometry(0.4, h, 0.5);
          const barMat = new THREE.MeshStandardMaterial({
            color: cols[idx],
            emissive: cols[idx],
            emissiveIntensity: 0.5,
            metalness: 0.35,
            roughness: 0.22,
          });
          const bar = new THREE.Mesh(barGeo, barMat);
          bar.position.set(ox, 0.26 + h / 2, 0);
          bar.userData.stageId = st.id;
          g.add(bar);
          clickMeshes.push(bar);
          addWireEdges(g, barGeo, 0xffffff, 0.35, [ox, 0.26 + h / 2, 0]);
        });
        // 红色溢价走廊警戒面
        const ceilingPlane = new THREE.Mesh(
          new THREE.PlaneGeometry(1.9, 1.05),
          new THREE.MeshBasicMaterial({ color: 0xf87171, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
        );
        ceilingPlane.rotation.x = -Math.PI / 2;
        ceilingPlane.position.y = 1.85;
        g.add(ceilingPlane);
        const boxGeo = new THREE.BoxGeometry(2.0, 2.0, 1.15);
        addWireEdges(g, boxGeo, 0x38bdf8, 0.45, [0, 1.26, 0]);
        addHaloSprite(g, glowAmber, 2.4, 1.3, 0.48);
      } else if (st.id === 'world_state') {
        // 5. WorldState 2KB 压缩舱：上下磁约束环 + 悬浮发光晶体核 + 6 颗环绕压缩微粒
        const capTop = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.055, 10, 32), matDarkFrame);
        capTop.rotation.x = Math.PI / 2; capTop.position.y = 2.0; g.add(capTop);
        const capBot = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.055, 10, 32), matDarkFrame);
        capBot.rotation.x = Math.PI / 2; capBot.position.y = 0.55; g.add(capBot);
        const crystalGeo = new THREE.OctahedronGeometry(0.68, 0);
        const crystal = new THREE.Mesh(
          crystalGeo,
          new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: accent, emissiveIntensity: 0.7, metalness: 0.65, roughness: 0.15 })
        );
        crystal.position.y = 1.28;
        crystal.userData.stageId = st.id;
        g.add(crystal);
        clickMeshes.push(crystal);
        addWireEdges(g, crystalGeo, 0xe0f2fe, 0.6, [0, 1.28, 0]);
        const shards = new THREE.Group();
        shards.position.y = 1.28;
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI * 2) / 6;
          const sh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
          sh.position.set(Math.cos(a) * 0.98, Math.sin(a * 2) * 0.25, Math.sin(a) * 0.98);
          shards.add(sh);
        }
        g.add(shards);
        addHaloSprite(g, glowCyan, 2.8, 1.28, 0.68);
        animators.push((sec) => {
          crystal.rotation.y = sec * 0.85;
          crystal.position.y = 1.28 + Math.sin(sec * 2.4) * 0.1;
          shards.rotation.y = -sec * 1.1;
        });
      } else if (st.id === 'sentinel') {
        // 6. 0-Token 激光质检扫描门：工业双柱龙门架 + 上下往复扫描激光面
        [-0.85, 0.85].forEach((ox) => {
          const pil = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.05, 0.42), matDarkFrame);
          pil.position.set(ox, 1.28, 0);
          pil.userData.stageId = st.id;
          g.add(pil);
          clickMeshes.push(pil);
          addWireEdges(g, new THREE.BoxGeometry(0.28, 2.05, 0.42), accent, 0.65, [ox, 1.28, 0]);
        });
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.24, 0.46), matDarkFrame);
        topBar.position.y = 2.26;
        g.add(topBar);
        addWireEdges(g, new THREE.BoxGeometry(2.05, 0.24, 0.46), accent, 0.7, [0, 2.26, 0]);
        const laser = new THREE.Mesh(
          new THREE.PlaneGeometry(1.42, 0.18),
          new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false })
        );
        laser.position.y = 1.25;
        g.add(laser);
        addHaloSprite(g, pickGlowTex(st.status?.tone), 2.5, 1.35, 0.55);
        animators.push((sec) => {
          laser.position.y = 1.28 + Math.sin(sec * 2.8) * 0.72;
        });
      } else if (isBrain) {
        // 7. AI 核心大脑中枢（全场视觉主角）：双层高台 + 全息神经核 + 24 突触光点 + 三轴陀螺光环 + 上升光锥
        labelHeight = 4.15;
        const innerStep = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.62, 0.28, 12), matDarkFrame);
        innerStep.position.y = 0.4;
        g.add(innerStep);
        addWireEdges(g, new THREE.CylinderGeometry(1.42, 1.62, 0.28, 12), 0x38bdf8, 0.65, [0, 0.4, 0]);

        // 上升全息光锥
        const cone = new THREE.Mesh(
          new THREE.CylinderGeometry(1.35, 0.65, 2.6, 28, 1, true),
          new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false })
        );
        cone.position.y = 1.8;
        g.add(cone);

        // 内核 + 外神经线框 + 突触光点
        const brainGroup = new THREE.Group();
        brainGroup.position.y = 2.15;
        const coreSphere = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.92, 2),
          new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x38bdf8, emissiveIntensity: 0.85, metalness: 0.4, roughness: 0.2 })
        );
        coreSphere.userData.stageId = st.id;
        brainGroup.add(coreSphere);
        clickMeshes.push(coreSphere);

        const netSphere = new THREE.Mesh(
          new THREE.IcosahedronGeometry(1.18, 1),
          new THREE.MeshBasicMaterial({ color: 0x7dd3fc, wireframe: true, transparent: true, opacity: 0.48 })
        );
        brainGroup.add(netSphere);

        // 突触节点光粒
        const vPos = netSphere.geometry.attributes.position;
        const synMat = new THREE.MeshBasicMaterial({ color: 0x34d399 });
        const synGeo = new THREE.SphereGeometry(0.055, 8, 8);
        const seen = new Set();
        for (let i = 0; i < vPos.count; i++) {
          const vx = vPos.getX(i); const vy = vPos.getY(i); const vz = vPos.getZ(i);
          const key = `${vx.toFixed(2)},${vy.toFixed(2)},${vz.toFixed(2)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const dot = new THREE.Mesh(synGeo, synMat);
          dot.position.set(vx, vy, vz);
          brainGroup.add(dot);
        }
        g.add(brainGroup);

        // 三轴全息陀螺轨道环
        const gyro1 = new THREE.Mesh(new THREE.TorusGeometry(1.62, 0.032, 8, 48), new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 }));
        gyro1.position.y = 2.15; gyro1.rotation.x = Math.PI / 2.6; g.add(gyro1);
        const gyro2 = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.72 }));
        gyro2.position.y = 2.15; gyro2.rotation.y = Math.PI / 3; gyro2.rotation.x = -Math.PI / 3; g.add(gyro2);
        const gyro3 = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.02, 8, 48), new THREE.MeshBasicMaterial({ color: 0xf87171, transparent: true, opacity: 0.45 }));
        gyro3.position.y = 2.15; gyro3.rotation.x = Math.PI / 2; g.add(gyro3);

        addHaloSprite(g, glowCyan, 5.2, 2.15, 0.82);
        addHaloSprite(g, glowGreen, 3.2, 2.15, 0.45);
        animators.push((sec) => {
          brainGroup.rotation.y = sec * 0.45;
          brainGroup.position.y = 2.15 + Math.sin(sec * 2.0) * 0.12;
          gyro1.rotation.z = sec * 0.65;
          gyro2.rotation.z = -sec * 0.48;
          gyro3.rotation.z = sec * 0.28;
        });
      } else {
        // 8. 企微发运通信塔：分层锥体发射塔 + 3 道上升脉冲广播环
        const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.82, 0.75, 8), matDarkFrame);
        tier1.position.y = 0.64; tier1.userData.stageId = st.id; g.add(tier1); clickMeshes.push(tier1);
        addWireEdges(g, new THREE.CylinderGeometry(0.55, 0.82, 0.75, 8), accent, 0.55, [0, 0.64, 0]);
        const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.48, 0.95, 8), matDarkFrame);
        tier2.position.y = 1.48; tier2.userData.stageId = st.id; g.add(tier2); clickMeshes.push(tier2);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), new THREE.MeshBasicMaterial({ color: accent }));
        tip.position.y = 2.12; g.add(tip);
        const rings = [0, 1, 2].map(() => {
          const rg = new THREE.Mesh(
            new THREE.TorusGeometry(0.45, 0.03, 8, 28),
            new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.7 })
          );
          rg.rotation.x = Math.PI / 2;
          g.add(rg);
          return rg;
        });
        addHaloSprite(g, pickGlowTex(st.status?.tone), 2.5, 2.05, 0.65);
        animators.push((sec) => {
          rings.forEach((rg, idx) => {
            const p = (sec * 0.55 + idx * 0.33) % 1;
            rg.position.y = 0.7 + p * 1.7;
            rg.scale.setScalar(0.75 + p * 1.1);
            rg.material.opacity = (1 - p) * 0.75;
          });
        });
      }

      scene.add(g);
      stationMap.set(st.id, { group: g, ring, ringMat, beamMat, stage: st, labelHeight });

      // 玻璃态遥测浮标（含状态灯 + 编号 + 简称 + 实时核心指标）
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fac-3d-tag';
      btn.setAttribute('data-stage-tag', st.id);
      const dotCls = st.status?.tone === 'up' ? 'is-up' : st.status?.tone === 'warn' ? 'is-warn' : st.status?.tone === 'accent' ? 'is-accent' : 'is-down';
      btn.innerHTML = `<span class="fac-tag-dot ${dotCls}"></span><span class="fac-tag-idx">0${st.idx}</span><span class="fac-tag-name">${st.shortName || st.name}</span>${st.badgeMetric ? `<span class="fac-tag-val">${st.badgeMetric}</span>` : ''}`;
      btn.addEventListener('click', () => { if (callbacks.onSelect) callbacks.onSelect(st.id); });
      labelLayer.appendChild(btn);
      labelEls.set(st.id, btn);
    }

    // 光纤主管道 + 彗星光晕数据包（主球 + 软体积光晕 + 尾迹）
    const packets = [];
    const pipeEntries = [];

    function addConduit(fromId, toId, isFeedback) {
      const a = NODE_POS[fromId];
      const b = NODE_POS[toId];
      if (!a || !b) return;
      const vA = new THREE.Vector3(a[0], a[1] + (isFeedback ? 1.15 : 0.32), a[2]);
      const vB = new THREE.Vector3(b[0], b[1] + (isFeedback ? 1.15 : 0.32), b[2]);
      const mid = vA.clone().lerp(vB, 0.5);
      mid.y += isFeedback ? 2.25 : 0.14;
      const curve = new THREE.QuadraticBezierCurve3(vA, mid, vB);

      // 外层透明玻璃导管 + 内层细光纤核心
      const outerMat = new THREE.MeshBasicMaterial({
        color: isFeedback ? 0x34d399 : 0x38bdf8,
        transparent: true,
        opacity: isFeedback ? 0.18 : 0.24,
      });
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, isFeedback ? 0.06 : 0.13, 8, false), outerMat));
      const coreMat = new THREE.MeshBasicMaterial({
        color: isFeedback ? 0x34d399 : 0x7dd3fc,
        transparent: true,
        opacity: isFeedback ? 0.48 : 0.72,
      });
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, isFeedback ? 0.022 : 0.036, 6, false), coreMat));
      pipeEntries.push({ fromId, toId, coreMat, outerMat, isFeedback });

      const count = isFeedback ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const grp = new THREE.Group();
        const head = new THREE.Mesh(
          new THREE.SphereGeometry(isFeedback ? 0.09 : 0.12, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xffffff })
        );
        grp.add(head);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: isFeedback ? glowGreen : glowCyan,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }));
        halo.scale.set(isFeedback ? 0.75 : 1.05, isFeedback ? 0.75 : 1.05, 1);
        grp.add(halo);
        scene.add(grp);
        packets.push({ grp, curve, offset: i * 0.5 + (fromId.length * 0.07) % 0.4, speed: isFeedback ? 0.24 : 0.36, fromId, toId });
      }
    }
    MAIN_LINKS.forEach(([a, b]) => addConduit(a, b, false));
    FEEDBACK_LINKS.forEach(([a, b]) => addConduit(a, b, true));

    // 饱满近景视角（整座工厂充满画面）
    const cam = {
      yaw: -0.2, pitch: 0.46, dist: 18.8,
      tx: 0.2, ty: 0.5, tz: 0.1,
      goalYaw: -0.2, goalPitch: 0.46, goalDist: 18.8,
      goalTx: 0.2, goalTy: 0.5, goalTz: 0.1,
    };
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let rafId = 0;
    let destroyed = false;
    const projVec = new THREE.Vector3();

    function onPointerDown(e) { dragging = true; moved = false; lastX = e.clientX; lastY = e.clientY; }
    function onPointerMove(e) {
      if (!dragging) return;
      const dx = e.clientX - lastX; const dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      cam.goalYaw -= dx * 0.006;
      cam.goalPitch = Math.max(0.18, Math.min(1.22, cam.goalPitch + dy * 0.005));
      lastX = e.clientX; lastY = e.clientY;
    }
    function onPointerUp(e) {
      if (!dragging) return;
      dragging = false;
      if (!moved && callbacks.onSelect) {
        const r = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(clickMeshes, false);
        if (hits.length && hits[0].object?.userData?.stageId) {
          callbacks.onSelect(hits[0].object.userData.stageId);
        }
      }
    }
    function onWheel(e) {
      e.preventDefault();
      cam.goalDist = Math.max(10.5, Math.min(30, cam.goalDist + Math.sign(e.deltaY) * 1.4));
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect();
      width = Math.max(300, Math.round(r.width || 800));
      height = Math.max(320, Math.round(r.height || 460));
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    ro.observe(host);

    let inViewport = true;
    const io = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver((entries) => { inViewport = !!(entries[0] && entries[0].isIntersecting); }, { threshold: 0.05 })
      : null;
    if (io) io.observe(host);

    function animate(t) {
      if (destroyed) return;
      rafId = requestAnimationFrame(animate);
      if (!inViewport || document.hidden) return;
      const sec = t * 0.001;

      cam.yaw += (cam.goalYaw - cam.yaw) * 0.08;
      cam.pitch += (cam.goalPitch - cam.pitch) * 0.08;
      cam.dist += (cam.goalDist - cam.dist) * 0.08;
      cam.tx += (cam.goalTx - cam.tx) * 0.08;
      cam.ty += (cam.goalTy - cam.ty) * 0.08;
      cam.tz += (cam.goalTz - cam.tz) * 0.08;
      if (!dragging && state.autoRotate) cam.goalYaw += 0.0011;

      camera.position.set(
        cam.tx + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist,
        cam.ty + Math.sin(cam.pitch) * cam.dist,
        cam.tz + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist
      );
      camera.lookAt(cam.tx, cam.ty, cam.tz);

      dustPoints.rotation.y = sec * 0.025;
      for (const fn of animators) fn(sec);

      const speedMul = state.demoPlaying ? 2.1 : 1.0;
      for (const p of packets) {
        const u = (sec * p.speed * speedMul + p.offset) % 1;
        p.curve.getPointAt(u, p.grp.position);
        const lit = state.activeId === p.fromId || state.activeId === p.toId;
        p.grp.scale.setScalar(lit ? 1.4 : 0.95);
      }

      for (const pe of pipeEntries) {
        if (pe.isFeedback) continue;
        const lit = state.activeId === pe.fromId || state.activeId === pe.toId;
        pe.coreMat.opacity = lit ? 1.0 : 0.48;
        pe.outerMat.opacity = lit ? 0.36 : 0.16;
      }

      const projectedLabels = [];
      for (const [id, entry] of stationMap.entries()) {
        const active = id === state.activeId;
        const pulse = active ? 1.12 + Math.sin(sec * 5) * 0.07 : 1.0;
        entry.ring.scale.setScalar(pulse);
        entry.ringMat.opacity = active ? 1.0 : 0.55;
        entry.beamMat.opacity = active ? (0.12 + Math.sin(sec * 4) * 0.04) : 0;

        const el = labelEls.get(id);
        if (el) {
          projVec.set(entry.group.position.x, entry.group.position.y + entry.labelHeight, entry.group.position.z);
          projVec.project(camera);
          const x = (projVec.x * 0.5 + 0.5) * width;
          const y = (-projVec.y * 0.5 + 0.5) * height;
          el.classList.toggle('is-active', active);
          el.hidden = projVec.z > 1;
          if (!el.hidden) projectedLabels.push({ el, x, y, z: projVec.z });
        }
      }

      // 2D 浮标防遮挡微调（按屏幕 Y 排序，碰撞自动错开 28px）
      projectedLabels.sort((a, b) => a.y - b.y);
      for (let i = 0; i < projectedLabels.length; i++) {
        for (let j = i + 1; j < projectedLabels.length; j++) {
          const a = projectedLabels[i];
          const b = projectedLabels[j];
          if (Math.abs(a.x - b.x) < 138 && Math.abs(a.y - b.y) < 28) {
            const shift = (28 - Math.abs(a.y - b.y)) * 0.55;
            a.y = Math.max(18, a.y - shift);
            b.y = Math.min(height - 18, b.y + shift);
          }
        }
      }
      for (const item of projectedLabels) {
        item.el.style.transform = `translate(-50%, -50%) translate(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px)`;
      }

      renderer.render(scene, camera);
    }
    rafId = requestAnimationFrame(animate);

    return {
      engineName: 'Three.js WebGL 3D',
      focusStage(id) {
        const p = NODE_POS[id];
        if (!p) return;
        cam.goalTx = p[0] * 0.52;
        cam.goalTy = p[1] + 0.65;
        cam.goalTz = p[2] * 0.52;
        cam.goalDist = 13.8;
      },
      setPreset(name) {
        if (name === 'warehouse') {
          cam.goalTx = -4.6; cam.goalTy = 0.5; cam.goalTz = -3.0; cam.goalYaw = -0.32; cam.goalPitch = 0.42; cam.goalDist = 12.2;
        } else if (name === 'brain') {
          cam.goalTx = -0.6; cam.goalTy = 1.2; cam.goalTz = 2.6; cam.goalYaw = 0.24; cam.goalPitch = 0.36; cam.goalDist = 11.2;
        } else {
          cam.goalTx = 0.2; cam.goalTy = 0.5; cam.goalTz = 0.1; cam.goalYaw = -0.2; cam.goalPitch = 0.46; cam.goalDist = 18.8;
        }
      },
      update() {},
      destroy() {
        destroyed = true;
        cancelAnimationFrame(rafId);
        ro.disconnect();
        if (io) io.disconnect();
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('wheel', onWheel);
        renderer.dispose();
      },
    };
  }

  function mount(host, opts = {}) {
    const state = {
      stages: Array.isArray(opts.stages) ? opts.stages : [],
      activeId: opts.activeId || (opts.stages?.[0]?.id || 'sources'),
      autoRotate: opts.autoRotate !== false,
      demoPlaying: false,
    };
    const callbacks = { onSelect: opts.onSelect || null, onEngineReady: opts.onEngineReady || null };

    let engine = createCanvas3DEngine(host, state, callbacks);
    if (callbacks.onEngineReady) callbacks.onEngineReady(engine.engineName);

    let destroyed = false;
    loadThree().then((THREE) => {
      if (destroyed || !THREE) return;
      try {
        const next = createThreeEngine(THREE, host, state, callbacks);
        engine.destroy();
        engine = next;
        if (callbacks.onEngineReady) callbacks.onEngineReady(engine.engineName);
      } catch {
        // 保持 3D Canvas 兜底
      }
    });

    return {
      setStages(stages) { state.stages = Array.isArray(stages) ? stages : []; engine.update(); },
      setActive(id, shouldFocus = true) { state.activeId = id; if (shouldFocus) engine.focusStage(id); },
      setAutoRotate(flag) { state.autoRotate = !!flag; },
      setDemoPlaying(flag) { state.demoPlaying = !!flag; },
      setPreset(name) { engine.setPreset(name); },
      destroy() { destroyed = true; engine.destroy(); },
    };
  }

  window.Factory3D = { mount, NODE_POS, MAIN_LINKS, FEEDBACK_LINKS };
})();
