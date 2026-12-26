/* 3D 生产工厂与 AI 核心大脑可视化引擎（window.Factory3D）：
 *   - 优先动态加载 Three.js (WebGL) 渲染真 3D 立体工位、发光管道、脉冲数据包与全息 AI 大脑
 *   - 首帧即时启动零依赖 3D 透视投影 Canvas 引擎（若离线或无 WebGL 则无缝常驻，零报错、不白屏）
 *   - 支持：鼠标拖动旋转视角、滚轮缩放、点击 3D 工位选中、镜头平滑飞行聚焦、全链路流转演示 */
(function () {
  'use strict';
  if (window.Factory3D) return;

  const THREE_CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js';

  // 8 座工位在 3D 工厂车间中的空间布局（S 型双排产线 + 中央抬升 AI 核心大脑）
  const NODE_POS = {
    sources:     [-10.2, 0.0, -4.0],
    warehouse:   [ -5.0, 0.0, -4.0],
    strategies:  [  0.4, 0.0, -4.0],
    etf_line:    [  5.8, 0.0, -4.0],
    world_state: [  9.4, 0.2,  0.2],
    sentinel:    [  5.0, 0.0,  4.2],
    brain:       [ -1.2, 0.6,  4.4],
    output:      [ -8.2, 0.0,  4.0],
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

  // 闭环反馈管线：AI 大脑工程自愈回流到底仓；WorldState 直连大脑实时问答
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
      grid: 'rgba(56, 189, 248, 0.14)',
    };
  }

  function toneColor(tone, pal) {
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

  function loadThree(timeoutMs = 3500) {
    if (window.THREE) return Promise.resolve(window.THREE);
    if (!hasWebGL()) return Promise.resolve(null);
    if (typeof location !== 'undefined' && /[?&]renderer=2d\b/.test(location.search)) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      const timer = setTimeout(() => finish(null), timeoutMs);
      const s = document.createElement('script');
      s.src = THREE_CDN;
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.onload = () => { clearTimeout(timer); finish(window.THREE || null); };
      s.onerror = () => { clearTimeout(timer); finish(null); };
      document.head.appendChild(s);
    });
  }

  /* ---------------- 引擎 A：零依赖 3D 透视投影 Canvas 引擎（瞬时启动 & 离线兜底） ---------------- */
  function createCanvas3DEngine(host, state, callbacks) {
    const canvas = document.createElement('canvas');
    canvas.className = 'fac-3d-canvas';
    host.innerHTML = '';
    host.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    const cam = {
      yaw: -0.28,
      pitch: 0.54,
      dist: 26,
      targetX: 0,
      targetY: 0,
      targetZ: 0,
      goalYaw: -0.28,
      goalPitch: 0.54,
      goalDist: 26,
      goalTx: 0,
      goalTy: 0,
      goalTz: 0,
    };

    let width = 800;
    let height = 420;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let rafId = 0;
    let destroyed = false;
    let screenHits = [];

    function resize() {
      const rect = host.getBoundingClientRect();
      width = Math.max(300, Math.round(rect.width || 800));
      height = Math.max(300, Math.round(rect.height || 420));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    function project(wx, wy, wz) {
      const dx = wx - cam.targetX;
      const dy = wy - cam.targetY;
      const dz = wz - cam.targetZ;
      const cy = Math.cos(cam.yaw);
      const sy = Math.sin(cam.yaw);
      const rx = dx * cy - dz * sy;
      const rz = dx * sy + dz * cy;
      const cp = Math.cos(cam.pitch);
      const sp = Math.sin(cam.pitch);
      const ry = dy * cp - rz * sp;
      const rz2 = dy * sp + rz * cp + cam.dist;
      const fov = Math.min(width, height) * 1.12;
      const scale = fov / Math.max(2, rz2);
      return {
        x: width * 0.5 + rx * scale,
        y: height * 0.52 - ry * scale,
        z: rz2,
        scale,
      };
    }

    function drawBox3D(cx, cy, cz, sx, sy, sz, fillTop, fillSide, strokeCol) {
      const hx = sx / 2;
      const hz = sz / 2;
      const b0 = project(cx - hx, cy, cz - hz);
      const b1 = project(cx + hx, cy, cz - hz);
      const b2 = project(cx + hx, cy, cz + hz);
      const b3 = project(cx - hx, cy, cz + hz);
      const t0 = project(cx - hx, cy + sy, cz - hz);
      const t1 = project(cx + hx, cy + sy, cz - hz);
      const t2 = project(cx + hx, cy + sy, cz + hz);
      const t3 = project(cx - hx, cy + sy, cz + hz);

      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1;
      const faces = [
        [b0, b1, t1, t0],
        [b1, b2, t2, t1],
        [b2, b3, t3, t2],
        [b3, b0, t0, t3],
      ];
      ctx.fillStyle = fillSide;
      for (const f of faces) {
        ctx.beginPath();
        ctx.moveTo(f[0].x, f[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(f[i].x, f[i].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = fillTop;
      ctx.beginPath();
      ctx.moveTo(t0.x, t0.y);
      ctx.lineTo(t1.x, t1.y);
      ctx.lineTo(t2.x, t2.y);
      ctx.lineTo(t3.x, t3.y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    function renderFrame(t) {
      if (destroyed) return;
      rafId = requestAnimationFrame(renderFrame);
      const sec = t * 0.001;
      // 平滑相机插值
      cam.yaw += (cam.goalYaw - cam.yaw) * 0.08;
      cam.pitch += (cam.goalPitch - cam.pitch) * 0.08;
      cam.dist += (cam.goalDist - cam.dist) * 0.08;
      cam.targetX += (cam.goalTx - cam.targetX) * 0.08;
      cam.targetY += (cam.goalTy - cam.targetY) * 0.08;
      cam.targetZ += (cam.goalTz - cam.targetZ) * 0.08;
      if (!dragging && state.autoRotate) cam.goalYaw += 0.0014;

      const pal = readThemePalette();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // 深空背景光晕
      const grad = ctx.createRadialGradient(width * 0.5, height * 0.45, 20, width * 0.5, height * 0.5, width * 0.65);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.10)');
      grad.addColorStop(1, 'rgba(2, 6, 23, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // 3D 工厂地板网格
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      for (let gx = -13; gx <= 13; gx += 2.6) {
        const a = project(gx, -0.1, -7.5);
        const b = project(gx, -0.1, 7.5);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (let gz = -7.5; gz <= 7.5; gz += 2.5) {
        const a = project(-13, -0.1, gz);
        const b = project(13, -0.1, gz);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // 反馈回流虚线管（自愈 & 事实直连）
      ctx.save();
      ctx.setLineDash([5, 5]);
      for (const [fromId, toId] of FEEDBACK_LINKS) {
        const pA = NODE_POS[fromId];
        const pB = NODE_POS[toId];
        if (!pA || !pB) continue;
        const a = project(pA[0], pA[1] + 1.1, pA[2]);
        const m = project((pA[0] + pB[0]) / 2, 3.2, (pA[2] + pB[2]) / 2);
        const b = project(pB[0], pB[1] + 1.1, pB[2]);
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.42)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(m.x, m.y, b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();

      // 主生产管道 + 流动数据包光球
      for (let li = 0; li < MAIN_LINKS.length; li++) {
        const [fromId, toId] = MAIN_LINKS[li];
        const pA = NODE_POS[fromId];
        const pB = NODE_POS[toId];
        const isLit = state.activeId === fromId || state.activeId === toId;
        const a = project(pA[0], pA[1] + 0.55, pA[2]);
        const b = project(pB[0], pB[1] + 0.55, pB[2]);
        ctx.strokeStyle = isLit ? pal.accent : 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = isLit ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        // 流动光球（2 颗交错脉冲）
        for (let k = 0; k < 2; k++) {
          const prog = (sec * (state.demoPlaying ? 0.85 : 0.42) + li * 0.17 + k * 0.5) % 1;
          const px = pA[0] + (pB[0] - pA[0]) * prog;
          const py = pA[1] + (pB[1] - pA[1]) * prog + 0.55 + Math.sin(prog * Math.PI) * 0.35;
          const pz = pA[2] + (pB[2] - pA[2]) * prog;
          const sp = project(px, py, pz);
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, isLit ? 4.4 : 3.2, 0, Math.PI * 2);
          ctx.fillStyle = isLit ? pal.up : pal.accent;
          ctx.fill();
        }
      }

      // 按深度从远到近排序绘制 8 座立体工位
      const stages = (state.stages || []).map((st) => {
        const pos = NODE_POS[st.id] || [0, 0, 0];
        const pr = project(pos[0], pos[1] + 0.8, pos[2]);
        return { st, pos, pr };
      }).sort((a, b) => b.pr.z - a.pr.z);

      screenHits = [];
      for (const { st, pos, pr } of stages) {
        const active = st.id === state.activeId;
        const col = toneColor(st.status?.tone, pal);
        const h = st.id === 'brain' ? 2.5 : st.id === 'etf_line' ? 2.1 : 1.7;
        const pulse = active ? (Math.sin(sec * 5) * 0.18 + 1.08) : 1;

        // 底座 + 主塔体
        drawBox3D(pos[0], pos[1], pos[2], 2.5, 0.35, 2.5, 'rgba(30, 41, 59, 0.9)', 'rgba(15, 23, 42, 0.92)', active ? pal.accent : 'rgba(148, 163, 184, 0.35)');
        if (st.id === 'etf_line') {
          // 纳指三 ETF 三根独立柱体（国泰/华夏/纳指科技）
          drawBox3D(pos[0] - 0.65, pos[1] + 0.35, pos[2], 0.48, 1.55, 0.65, col, 'rgba(30, 41, 59, 0.85)', col);
          drawBox3D(pos[0], pos[1] + 0.35, pos[2], 0.48, 1.25, 0.65, pal.down, 'rgba(30, 41, 59, 0.85)', pal.down);
          drawBox3D(pos[0] + 0.65, pos[1] + 0.35, pos[2], 0.48, 1.75, 0.65, pal.warn, 'rgba(30, 41, 59, 0.85)', pal.warn);
        } else if (st.id === 'brain') {
          // 全息 AI 大脑核心球体 + 轨道光环
          const core = project(pos[0], pos[1] + 1.7 + Math.sin(sec * 2.4) * 0.15, pos[2]);
          const rad = Math.max(12, 1.05 * core.scale * pulse);
          ctx.save();
          ctx.beginPath();
          ctx.arc(core.x, core.y, rad * 1.45, 0, Math.PI * 2);
          ctx.strokeStyle = active ? pal.up : pal.accent;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([4, 4]);
          ctx.stroke();
          ctx.setLineDash([]);
          const bg = ctx.createRadialGradient(core.x - rad * 0.3, core.y - rad * 0.3, 2, core.x, core.y, rad);
          bg.addColorStop(0, pal.accent);
          bg.addColorStop(1, 'rgba(15, 23, 42, 0.92)');
          ctx.beginPath();
          ctx.arc(core.x, core.y, rad, 0, Math.PI * 2);
          ctx.fillStyle = bg;
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        } else {
          drawBox3D(pos[0], pos[1] + 0.35, pos[2], 1.55, h * pulse, 1.55, col, 'rgba(15, 23, 42, 0.86)', active ? pal.text : col);
        }

        // 顶部浮动铭牌
        const labelPt = project(pos[0], pos[1] + h + 1.15, pos[2]);
        const title = `${st.idx}. ${st.shortName || st.name}`;
        ctx.font = `700 ${active ? 12 : 11}px system-ui, -apple-system, sans-serif`;
        const tw = ctx.measureText(title).width;
        const bx = labelPt.x - tw / 2 - 8;
        const by = labelPt.y - 12;
        ctx.fillStyle = active ? 'rgba(14, 165, 233, 0.28)' : 'rgba(15, 23, 42, 0.84)';
        ctx.strokeStyle = active ? pal.accent : col;
        ctx.lineWidth = active ? 1.6 : 1;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(bx, by, tw + 16, 22, 6) : ctx.rect(bx, by, tw + 16, 22);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = pal.text;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(title, labelPt.x, by + 11);

        screenHits.push({ id: st.id, x: pr.x, y: pr.y, lx: labelPt.x, ly: by + 11, r: Math.max(28, 2.2 * pr.scale) });
      }
    }

    function onPointerDown(e) {
      dragging = true;
      moved = false;
      lastX = e.clientX;
      lastY = e.clientY;
    }
    function onPointerMove(e) {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      cam.goalYaw += dx * 0.0065;
      cam.goalPitch = Math.max(0.18, Math.min(1.22, cam.goalPitch + dy * 0.0055));
      lastX = e.clientX;
      lastY = e.clientY;
    }
    function onPointerUp(e) {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        let hit = null;
        let best = Infinity;
        for (const h of screenHits) {
          const d1 = Math.hypot(x - h.x, y - h.y);
          const d2 = Math.hypot(x - h.lx, y - h.ly);
          const d = Math.min(d1, d2);
          if (d < h.r && d < best) { best = d; hit = h.id; }
        }
        if (hit && callbacks.onSelect) callbacks.onSelect(hit);
      }
    }
    function onWheel(e) {
      e.preventDefault();
      cam.goalDist = Math.max(12, Math.min(40, cam.goalDist + Math.sign(e.deltaY) * 1.8));
    }

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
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
        cam.goalTx = p[0] * 0.55;
        cam.goalTy = p[1];
        cam.goalTz = p[2] * 0.55;
        cam.goalDist = 20;
      },
      setPreset(name) {
        if (name === 'warehouse') {
          cam.goalTx = -5.5; cam.goalTy = 0; cam.goalTz = -3.2; cam.goalYaw = -0.35; cam.goalPitch = 0.48; cam.goalDist = 17;
        } else if (name === 'brain') {
          cam.goalTx = -0.8; cam.goalTy = 0.6; cam.goalTz = 3.5; cam.goalYaw = 0.25; cam.goalPitch = 0.46; cam.goalDist = 16;
        } else {
          cam.goalTx = 0; cam.goalTy = 0; cam.goalTz = 0; cam.goalYaw = -0.28; cam.goalPitch = 0.54; cam.goalDist = 26;
        }
      },
      update() {},
      destroy() {
        destroyed = true;
        cancelAnimationFrame(rafId);
        ro.disconnect();
        canvas.removeEventListener('pointerdown', onPointerDown);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('wheel', onWheel);
      },
    };
  }

  /* ---------------- 引擎 B：Three.js 真 WebGL 3D 工厂引擎 ---------------- */
  function createThreeEngine(THREE, host, state, callbacks) {
    const rect = host.getBoundingClientRect();
    let width = Math.max(300, Math.round(rect.width || 800));
    let height = Math.max(300, Math.round(rect.height || 420));
    const pal = readThemePalette();

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x070d1a, 0.018);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 140);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.className = 'fac-3d-canvas';

    // 浮层标签容器（HTML 投影，保证中文清晰锐利且可点击）
    host.innerHTML = '';
    host.appendChild(renderer.domElement);
    const labelLayer = document.createElement('div');
    labelLayer.className = 'fac-3d-labels';
    host.appendChild(labelLayer);

    // 灯光系统
    scene.add(new THREE.AmbientLight(0xbcd4ff, 0.72));
    const keyLight = new THREE.DirectionalLight(0xffffff, 0.95);
    keyLight.position.set(14, 22, 16);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0x38bdf8, 2.2, 42);
    rimLight.position.set(-10, 8, -8);
    scene.add(rimLight);
    const brainLight = new THREE.PointLight(0xf87171, 1.8, 24);
    brainLight.position.set(-1.2, 4.5, 4.4);
    scene.add(brainLight);

    // 工厂网格地台
    const grid = new THREE.GridHelper(32, 24, 0x38bdf8, 0x1e293b);
    grid.position.y = -0.05;
    grid.material.opacity = 0.35;
    grid.material.transparent = true;
    scene.add(grid);

    const floorGeo = new THREE.PlaneGeometry(34, 22);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.85, metalness: 0.25, transparent: true, opacity: 0.72 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.08;
    scene.add(floor);

    const parseColor = (cssHex) => {
      try { return new THREE.Color(cssHex); } catch { return new THREE.Color(0x38bdf8); }
    };

    // 构建 8 座特色 3D 工位
    const stationGroups = new Map();
    const clickMeshes = [];
    const labelEls = new Map();
    const orbitRings = [];

    function buildStations() {
      labelLayer.innerHTML = '';
      for (const st of state.stages || []) {
        const pos = NODE_POS[st.id] || [0, 0, 0];
        const col = parseColor(toneColor(st.status?.tone, pal));
        const g = new THREE.Group();
        g.position.set(pos[0], pos[1], pos[2]);

        // 统一工业基座
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(2.7, 0.36, 2.7),
          new THREE.MeshStandardMaterial({ color: 0x131d31, roughness: 0.5, metalness: 0.65 })
        );
        base.position.y = 0.18;
        base.userData.stageId = st.id;
        g.add(base);
        clickMeshes.push(base);

        // 发光状态环
        const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.82 });
        const ring = new THREE.Mesh(new THREE.RingGeometry(1.42, 1.62, 32), ringMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.38;
        g.add(ring);

        let heroMesh;
        if (st.id === 'sources') {
          // 信号采集塔
          heroMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(0.35, 0.72, 2.1, 8),
            new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.28, metalness: 0.6, roughness: 0.3 })
          );
          heroMesh.position.y = 1.42;
          g.add(heroMesh);
          const dish = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.06, 10, 28), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
          dish.position.y = 2.15;
          dish.rotation.x = Math.PI / 2.4;
          g.add(dish);
          orbitRings.push({ mesh: dish, speed: 1.2, axis: 'z' });
        } else if (st.id === 'warehouse') {
          // SQLite 多层冷库圆柱仓
          heroMesh = new THREE.Group();
          for (let i = 0; i < 3; i++) {
            const cyl = new THREE.Mesh(
              new THREE.CylinderGeometry(0.95, 0.95, 0.45, 24),
              new THREE.MeshStandardMaterial({ color: 0x1e293b, emissive: col, emissiveIntensity: 0.22 + i * 0.08, metalness: 0.5, roughness: 0.35 })
            );
            cyl.position.y = 0.65 + i * 0.58;
            cyl.userData.stageId = st.id;
            heroMesh.add(cyl);
            clickMeshes.push(cyl);
          }
          g.add(heroMesh);
        } else if (st.id === 'etf_line') {
          // 纳指三 ETF 三连柱（513100 国泰 / 513300 华夏 / 159509 纳指科技）
          heroMesh = new THREE.Group();
          const cols = [parseColor(pal.up), parseColor(pal.down), parseColor(pal.warn)];
          const hs = [1.85, 1.45, 2.05];
          [-0.72, 0, 0.72].forEach((ox, idx) => {
            const bar = new THREE.Mesh(
              new THREE.BoxGeometry(0.52, hs[idx], 0.68),
              new THREE.MeshStandardMaterial({ color: cols[idx], emissive: cols[idx], emissiveIntensity: 0.28, roughness: 0.35, metalness: 0.4 })
            );
            bar.position.set(ox, 0.36 + hs[idx] / 2, 0);
            bar.userData.stageId = st.id;
            heroMesh.add(bar);
            clickMeshes.push(bar);
          });
          g.add(heroMesh);
        } else if (st.id === 'world_state') {
          // 2KB 晶体压缩核心
          heroMesh = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.95, 0),
            new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.4, metalness: 0.7, roughness: 0.2 })
          );
          heroMesh.position.y = 1.65;
          g.add(heroMesh);
          orbitRings.push({ mesh: heroMesh, speed: 0.9, axis: 'y' });
        } else if (st.id === 'sentinel') {
          // 0-Token 激光质检扫描门
          heroMesh = new THREE.Mesh(
            new THREE.TorusGeometry(0.98, 0.16, 14, 32),
            new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.42, metalness: 0.6, roughness: 0.25 })
          );
          heroMesh.position.y = 1.55;
          g.add(heroMesh);
          orbitRings.push({ mesh: heroMesh, speed: 0.75, axis: 'y' });
        } else if (st.id === 'brain') {
          // 全息 AI 核心大脑（二十面体神经核 + 双轨道光环）
          heroMesh = new THREE.Mesh(
            new THREE.IcosahedronGeometry(1.18, 1),
            new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: col, emissiveIntensity: 0.55, wireframe: false, metalness: 0.55, roughness: 0.2 })
          );
          heroMesh.position.y = 2.05;
          g.add(heroMesh);
          const wire = new THREE.Mesh(
            new THREE.IcosahedronGeometry(1.36, 1),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true, transparent: true, opacity: 0.35 })
          );
          wire.position.y = 2.05;
          g.add(wire);
          const r1 = new THREE.Mesh(new THREE.TorusGeometry(1.82, 0.05, 8, 40), new THREE.MeshBasicMaterial({ color: col }));
          r1.position.y = 2.05;
          r1.rotation.x = Math.PI / 3;
          g.add(r1);
          orbitRings.push({ mesh: wire, speed: 0.45, axis: 'y' });
          orbitRings.push({ mesh: r1, speed: -0.9, axis: 'z' });
        } else {
          // 算力车间 / 企微发运塔
          heroMesh = new THREE.Mesh(
            new THREE.BoxGeometry(1.45, 1.75, 1.45),
            new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.3, metalness: 0.55, roughness: 0.32 })
          );
          heroMesh.position.y = 1.25;
          g.add(heroMesh);
        }

        if (heroMesh && heroMesh.isMesh) {
          heroMesh.userData.stageId = st.id;
          clickMeshes.push(heroMesh);
        }

        scene.add(g);
        stationGroups.set(st.id, { group: g, ring, ringMat, stage: st, baseY: pos[1] });

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fac-3d-tag';
        btn.setAttribute('data-stage-tag', st.id);
        btn.textContent = `${st.idx}. ${st.shortName || st.name}`;
        btn.addEventListener('click', () => { if (callbacks.onSelect) callbacks.onSelect(st.id); });
        labelLayer.appendChild(btn);
        labelEls.set(st.id, btn);
      }
    }
    buildStations();

    // 管道曲线与脉冲数据包光球
    const packets = [];
    const pipeEntries = [];

    function addPipe(fromId, toId, isFeedback) {
      const a = NODE_POS[fromId];
      const b = NODE_POS[toId];
      if (!a || !b) return;
      const vA = new THREE.Vector3(a[0], a[1] + (isFeedback ? 1.2 : 0.48), a[2]);
      const vB = new THREE.Vector3(b[0], b[1] + (isFeedback ? 1.2 : 0.48), b[2]);
      const mid = vA.clone().lerp(vB, 0.5);
      mid.y += isFeedback ? 2.6 : 0.38;
      const curve = new THREE.QuadraticBezierCurve3(vA, mid, vB);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, isFeedback ? 0.055 : 0.11, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: isFeedback ? 0x34d399 : 0x38bdf8,
        transparent: true,
        opacity: isFeedback ? 0.36 : 0.58,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      scene.add(tube);
      pipeEntries.push({ fromId, toId, tubeMat, isFeedback });

      const pktCount = isFeedback ? 1 : 2;
      for (let i = 0; i < pktCount; i++) {
        const pkt = new THREE.Mesh(
          new THREE.SphereGeometry(isFeedback ? 0.16 : 0.22, 12, 12),
          new THREE.MeshBasicMaterial({ color: isFeedback ? 0x34d399 : 0xf87171 })
        );
        scene.add(pkt);
        packets.push({ mesh: pkt, curve, offset: i * 0.5 + Math.random() * 0.2, speed: isFeedback ? 0.24 : 0.42, fromId, toId });
      }
    }
    MAIN_LINKS.forEach(([a, b]) => addPipe(a, b, false));
    FEEDBACK_LINKS.forEach(([a, b]) => addPipe(a, b, true));

    // 轨道相机状态
    const cam = {
      yaw: -0.26, pitch: 0.52, dist: 25,
      tx: 0, ty: 0.4, tz: 0,
      goalYaw: -0.26, goalPitch: 0.52, goalDist: 25,
      goalTx: 0, goalTy: 0.4, goalTz: 0,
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

    function onPointerDown(e) {
      dragging = true;
      moved = false;
      lastX = e.clientX;
      lastY = e.clientY;
    }
    function onPointerMove(e) {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
      cam.goalYaw -= dx * 0.0065;
      cam.goalPitch = Math.max(0.18, Math.min(1.28, cam.goalPitch + dy * 0.0055));
      lastX = e.clientX;
      lastY = e.clientY;
    }
    function onPointerUp(e) {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        const r = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
        pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(clickMeshes, false);
        if (hits.length && hits[0].object?.userData?.stageId && callbacks.onSelect) {
          callbacks.onSelect(hits[0].object.userData.stageId);
        }
      }
    }
    function onWheel(e) {
      e.preventDefault();
      cam.goalDist = Math.max(12, Math.min(40, cam.goalDist + Math.sign(e.deltaY) * 1.8));
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      const r = host.getBoundingClientRect();
      width = Math.max(300, Math.round(r.width || 800));
      height = Math.max(300, Math.round(r.height || 420));
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    ro.observe(host);

    function animate(t) {
      if (destroyed) return;
      rafId = requestAnimationFrame(animate);
      const sec = t * 0.001;

      cam.yaw += (cam.goalYaw - cam.yaw) * 0.08;
      cam.pitch += (cam.goalPitch - cam.pitch) * 0.08;
      cam.dist += (cam.goalDist - cam.dist) * 0.08;
      cam.tx += (cam.goalTx - cam.tx) * 0.08;
      cam.ty += (cam.goalTy - cam.ty) * 0.08;
      cam.tz += (cam.goalTz - cam.tz) * 0.08;
      if (!dragging && state.autoRotate) cam.goalYaw += 0.0012;

      camera.position.set(
        cam.tx + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist,
        cam.ty + Math.sin(cam.pitch) * cam.dist,
        cam.tz + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist
      );
      camera.lookAt(cam.tx, cam.ty, cam.tz);

      for (const o of orbitRings) {
        o.mesh.rotation[o.axis] = sec * o.speed;
      }

      const speedMul = state.demoPlaying ? 1.85 : 1.0;
      for (const p of packets) {
        const u = (sec * p.speed * speedMul + p.offset) % 1;
        p.curve.getPointAt(u, p.mesh.position);
        const lit = state.activeId === p.fromId || state.activeId === p.toId;
        p.mesh.scale.setScalar(lit ? 1.35 : 0.92);
      }

      for (const pe of pipeEntries) {
        if (pe.isFeedback) continue;
        const lit = state.activeId === pe.fromId || state.activeId === pe.toId;
        pe.tubeMat.opacity = lit ? 0.95 : 0.42;
      }

      // 更新高亮状态与 2D 铭牌投影
      for (const [id, entry] of stationGroups.entries()) {
        const active = id === state.activeId;
        const pulse = active ? 1.12 + Math.sin(sec * 5) * 0.08 : 1.0;
        entry.ring.scale.setScalar(pulse);
        entry.ringMat.opacity = active ? 1.0 : 0.55;

        const el = labelEls.get(id);
        if (el) {
          projVec.set(entry.group.position.x, entry.group.position.y + (id === 'brain' ? 3.8 : 2.85), entry.group.position.z);
          projVec.project(camera);
          const x = (projVec.x * 0.5 + 0.5) * width;
          const y = (-projVec.y * 0.5 + 0.5) * height;
          el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
          el.classList.toggle('is-active', active);
          el.hidden = projVec.z > 1;
        }
      }

      renderer.render(scene, camera);
    }
    rafId = requestAnimationFrame(animate);

    return {
      engineName: 'Three.js WebGL 3D',
      focusStage(id) {
        const p = NODE_POS[id];
        if (!p) return;
        cam.goalTx = p[0] * 0.55;
        cam.goalTy = p[1] + 0.6;
        cam.goalTz = p[2] * 0.55;
        cam.goalDist = 18.5;
      },
      setPreset(name) {
        if (name === 'warehouse') {
          cam.goalTx = -5.5; cam.goalTy = 0.4; cam.goalTz = -3.2; cam.goalYaw = -0.35; cam.goalPitch = 0.46; cam.goalDist = 16;
        } else if (name === 'brain') {
          cam.goalTx = -0.8; cam.goalTy = 1.0; cam.goalTz = 3.5; cam.goalYaw = 0.25; cam.goalPitch = 0.44; cam.goalDist = 15;
        } else {
          cam.goalTx = 0; cam.goalTy = 0.4; cam.goalTz = 0; cam.goalYaw = -0.26; cam.goalPitch = 0.52; cam.goalDist = 25;
        }
      },
      update() {},
      destroy() {
        destroyed = true;
        cancelAnimationFrame(rafId);
        ro.disconnect();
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

    // 首帧立即启动零依赖 3D Canvas（0 延迟无白屏）
    let engine = createCanvas3DEngine(host, state, callbacks);
    if (callbacks.onEngineReady) callbacks.onEngineReady(engine.engineName);

    // 异步检测并热升级至 Three.js WebGL 3D 引擎
    let destroyed = false;
    loadThree().then((THREE) => {
      if (destroyed || !THREE) return;
      try {
        const next = createThreeEngine(THREE, host, state, callbacks);
        engine.destroy();
        engine = next;
        if (callbacks.onEngineReady) callbacks.onEngineReady(engine.engineName);
      } catch {
        // WebGL 初始化异常时保持零依赖 3D Canvas 稳定运行
      }
    });

    return {
      setStages(stages) {
        state.stages = Array.isArray(stages) ? stages : [];
        engine.update();
      },
      setActive(id, shouldFocus = true) {
        state.activeId = id;
        if (shouldFocus) engine.focusStage(id);
      },
      setAutoRotate(flag) {
        state.autoRotate = !!flag;
      },
      setDemoPlaying(flag) {
        state.demoPlaying = !!flag;
      },
      setPreset(name) {
        engine.setPreset(name);
      },
      destroy() {
        destroyed = true;
        engine.destroy();
      },
    };
  }

  window.Factory3D = { mount, NODE_POS, MAIN_LINKS, FEEDBACK_LINKS };
})();
