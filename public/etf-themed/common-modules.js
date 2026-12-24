// Shared real-data interactive modules & tasteful motion utilities for V1–V5
(function () {
  const style = document.createElement("style");
  style.textContent = `
    @keyframes livePulseDot { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.4; transform: scale(1.38); } }
    @keyframes barGrowIn { from { transform: scaleX(0); } to { transform: scaleX(1); } }
    @keyframes panelRefresh { 0% { opacity: 0.58; } 100% { opacity: 1; } }
    .fresh-dot, .live-dot, .official-dot { animation: livePulseDot 2.2s ease-in-out infinite; }
    .prob-fill, .bar-fg, .p-fill, .lv-fill, .bullet-fill, .sc-bar-fill {
      transform-origin: left center;
      animation: barGrowIn 520ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .panel-flash { animation: panelRefresh 360ms ease; }
    .mod-dd-menu {
      display: none; position: fixed; z-index: 260;
      min-width: 256px; padding: 10px; border-radius: 8px;
      box-shadow: 0 14px 36px rgba(0,0,0,0.24);
    }
    .mod-dd-menu.open { display: block; }
    .mod-dd-sec {
      font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em;
      text-transform: uppercase; opacity: 0.65; margin: 2px 0 6px 4px;
    }
    .mod-dd-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
    .mod-dd-menu a {
      display: flex; align-items: center; justify-content: space-between; gap: 4px;
      padding: 6px 8px; border-radius: 5px; font-size: 12px;
      text-decoration: none; white-space: nowrap; font-family: inherit;
    }
    .mod-dd-div { height: 1px; margin: 8px 0; opacity: 0.16; background: currentColor; }
    @media (prefers-reduced-motion: reduce) {
      .fresh-dot, .live-dot, .official-dot, .prob-fill, .bar-fg, .p-fill, .lv-fill, .bullet-fill, .sc-bar-fill { animation: none !important; }
    }
  `;
  document.head.appendChild(style);

  function withToken(path) {
    if (window.SiteQuery && typeof window.SiteQuery.append === "function") return window.SiteQuery.append(path);
    const token = new URLSearchParams(location.search).get("token");
    if (!token) return path;
    const [base, hash] = path.split("#");
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}token=${encodeURIComponent(token)}${hash ? "#" + hash : ""}`;
  }

  // Real clickable module navigation menu (zero fake toasts!)
  window.bindModuleDropdown = function bindModuleDropdown(triggerEl, opts) {
    if (!triggerEl) return;
    const isDark = !!(opts && opts.dark);
    const isFile = location.protocol === "file:";
    const localMods = isFile ? [
      { label: "五风格总览页", href: "index.html" },
      { label: "V1 研究年鉴风", href: "v1-editorial.html" },
      { label: "V2 精密终端风", href: "v2-terminal.html" },
      { label: "V3 财富简报风", href: "v3-briefing.html" },
      { label: "V4 TQQQ量化风", href: "v4-tqqq.html" },
      { label: "V5 赛博视觉版", href: "v5-cyberhud.html" }
    ] : [
      { label: "五风格总览页", href: withToken("/etf?theme=default") },
      { label: "V1 研究年鉴风", href: withToken("/etf/editorial") },
      { label: "V2 精密终端风", href: withToken("/etf/terminal") },
      { label: "V3 财富简报风", href: withToken("/etf/briefing") },
      { label: "V4 TQQQ量化风", href: withToken("/etf/tqqq") },
      { label: "V5 赛博视觉版", href: withToken("/etf/cyberhud") }
    ];
    const extMods = isFile ? [
      { label: "综合判定", href: "#sec-verdict" },
      { label: "5日杀溢价", href: "#sec-kill5d" },
      { label: "历史走势图", href: "#sec-charts" },
      { label: "因子与切换", href: "#sec-research" }
    ] : [
      { label: "M5+ 策略净值", href: withToken("/m5") },
      { label: "波动率与情绪", href: withToken("/vol") },
      { label: "先行与流动性", href: withToken("/leading") },
      { label: "原版场内 ETF", href: withToken("/etf?theme=default") }
    ];

    const menu = document.createElement("div");
    menu.className = "mod-dd-menu";
    menu.style.background = isDark ? "#141821" : "#ffffff";
    menu.style.color = isDark ? "#d1d5db" : "#222922";
    menu.style.border = isDark ? "1px solid rgba(255,255,255,0.16)" : "1px solid #d5dbd1";

    const linkStyle = `color:${isDark ? "#e2e8f0" : "#1f2937"};`;
    menu.innerHTML = `
      <div class="mod-dd-sec">五套交付风格直达</div>
      <div class="mod-dd-grid">
        ${localMods.map(m => `<a href="${m.href}" style="${linkStyle}">${m.label}</a>`).join("")}
      </div>
      <div class="mod-dd-div"></div>
      <div class="mod-dd-sec">${isFile ? "当前页快捷定位" : "服务端联动模块"}</div>
      <div class="mod-dd-grid">
        ${extMods.map(m => `<a href="${m.href}" style="${linkStyle}">${m.label}</a>`).join("")}
      </div>
    `;
    document.body.appendChild(menu);
    if (window.SiteQuery && typeof window.SiteQuery.apply === "function") window.SiteQuery.apply(menu);

    menu.querySelectorAll("a").forEach(a => {
      a.onmouseenter = () => { a.style.background = isDark ? "rgba(255,255,255,0.09)" : "#f2f4f8"; };
      a.onmouseleave = () => { a.style.background = "transparent"; };
      a.addEventListener("click", () => menu.classList.remove("open"));
    });

    triggerEl.addEventListener("click", e => {
      e.stopPropagation();
      const rect = triggerEl.getBoundingClientRect();
      menu.style.top = Math.min(window.innerHeight - 230, rect.bottom + 6) + "px";
      menu.style.left = Math.max(10, Math.min(window.innerWidth - 270, rect.left)) + "px";
      menu.classList.toggle("open");
    });
    document.addEventListener("click", () => menu.classList.remove("open"));
  };

  // Dynamic Real Intraday Range + IOPV Bar SVG (switches automatically between live OHLC & snapshot)
  window.renderIntradayForecastSvg = function renderIntradayForecastSvg(opts) {
    const D = window.ETF_DATA;
    const dark = !!(opts && opts.dark);
    const grid = dark ? "rgba(255,255,255,0.09)" : "#e8eaef";
    const axis = dark ? "#8b949e" : "#6b7280";
    const text = dark ? "#e5e7eb" : "#1f2937";
    const c1 = dark ? "#38bdf8" : "#4758e0";
    const c2 = dark ? "#22c55e" : "#087a52";
    const c3 = dark ? "#f59e0b" : "#cf1322";
    const colors = { "513100": c1, "513300": c2, "159509": c3 };

    if (D && D.isLive) {
      const rows = D.etfs.map((e, i) => {
        const prev = e.prevClose || e.price;
        const loPct = ((e.low / prev) - 1) * 100;
        const hiPct = ((e.high / prev) - 1) * 100;
        const opPct = ((e.open / prev) - 1) * 100;
        const curPct = e.changePct;
        return { e, loPct, hiPct, opPct, curPct, y: 34 + i * 44, col: colors[e.code] || c1 };
      });
      const allP = rows.flatMap(r => [r.loPct, r.hiPct, r.opPct, r.curPct, 0]);
      let minP = Math.min(...allP) - 0.35;
      let maxP = Math.max(...allP) + 0.35;
      if (maxP - minP < 1.0) maxP = minP + 1.0;
      // 0% 虚线距左右刻度至少 86px，避免「昨收 0%」与两端最小/最大百分比标签重叠
      const EDGE_GAP = 86;
      if (minP < 0 && maxP > 0) {
        if ((-minP / (maxP - minP)) * 352 < EDGE_GAP) minP = -(EDGE_GAP / (352 - EDGE_GAP)) * maxP;
        if ((maxP / (maxP - minP)) * 352 < EDGE_GAP) maxP = (EDGE_GAP / (352 - EDGE_GAP)) * (-minP);
      }
      const span = Math.max(maxP - minP, 1.0);
      const xOf = p => 126 + ((p - minP) / span) * 352;
      const xZero = xOf(0).toFixed(1);

      return `
        <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:6px;font-size:12.5px;">
          <strong>今日实时盘中波动与 IOPV 定位（腾讯实时行情 · ${D.meta.updatedAt}）</strong>
          <span style="color:${axis};font-variant-numeric:tabular-nums;">虚线 = 昨收 0% · 色条 = 日内最低~最高 · 圆点 = 当前实价</span>
        </div>
        <svg viewBox="0 0 640 158" width="100%" height="158" role="img" aria-label="今日实时盘中涨跌区间">
          <line x1="126" y1="12" x2="478" y2="12" stroke="${grid}"/>
          <line x1="126" y1="132" x2="478" y2="132" stroke="${grid}"/>
          <line x1="${xZero}" y1="10" x2="${xZero}" y2="136" stroke="${axis}" stroke-dasharray="3 3" opacity="0.65"/>
          <text x="${xZero}" y="150" text-anchor="middle" fill="${axis}" font-size="10.5" font-family="ui-monospace">昨收 0%</text>
          <text x="126" y="150" text-anchor="start" fill="${axis}" font-size="10.5" font-family="ui-monospace">${minP.toFixed(2)}%</text>
          <text x="478" y="150" text-anchor="end" fill="${axis}" font-size="10.5" font-family="ui-monospace">${maxP >= 0 ? "+" : ""}${maxP.toFixed(2)}%</text>
          ${rows.map(r => {
            const xLo = xOf(r.loPct), xHi = xOf(r.hiPct), xCur = xOf(r.curPct), xOp = xOf(r.opPct);
            const barW = Math.max(6, xHi - xLo);
            return `
              <text x="8" y="${r.y + 4}" fill="${text}" font-size="12" font-weight="700" font-family="ui-monospace">${r.e.code} ${r.e.shortName}</text>
              <line x1="126" y1="${r.y}" x2="478" y2="${r.y}" stroke="${grid}" stroke-width="1"/>
              <rect x="${xLo.toFixed(1)}" y="${r.y - 5}" width="${barW.toFixed(1)}" height="10" rx="5" fill="${r.col}" opacity="0.28"/>
              <line x1="${xOp.toFixed(1)}" y1="${r.y - 7}" x2="${xOp.toFixed(1)}" y2="${r.y + 7}" stroke="${r.col}" stroke-width="2" opacity="0.8"/>
              <circle cx="${xCur.toFixed(1)}" cy="${r.y}" r="5.5" fill="${r.col}" stroke="${dark ? "#0f172a" : "#ffffff"}" stroke-width="1.6"/>
              <text x="490" y="${r.y + 4}" fill="${r.col}" font-size="11.5" font-weight="700" font-family="ui-monospace">¥${r.e.price.toFixed(3)} (${r.curPct >= 0 ? "+" : ""}${r.curPct.toFixed(2)}%) · IOPV ¥${r.e.dynamicFairValue.toFixed(3)}</text>
            `;
          }).join("")}
        </svg>
      `;
    }

    // Snapshot fallback
    const bgDot = dark ? "#111318" : "#ffffff";
    return `
      <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:6px;font-size:12.5px;">
        <strong>实时预判历史 · 09:00–15:00（离线静态快照 · 10:00）</strong>
        <span style="color:${axis};font-variant-numeric:tabular-nums;">513100 预测 2.119 (+1.74%) · 513300 预测 2.580 (+1.57%) · 159509 预测 2.617 (+1.35%)</span>
      </div>
      <svg viewBox="0 0 640 162" width="100%" height="162" role="img" aria-label="09:00至15:00快照预判点位">
        <line x1="48" y1="18" x2="622" y2="18" stroke="${grid}"/>
        <line x1="48" y1="56" x2="622" y2="56" stroke="${grid}"/>
        <line x1="48" y1="94" x2="622" y2="94" stroke="${grid}"/>
        <line x1="48" y1="132" x2="622" y2="132" stroke="${grid}"/>
        <text x="42" y="22" text-anchor="end" fill="${axis}" font-size="10.5" font-family="ui-monospace">+1.81%</text>
        <text x="42" y="60" text-anchor="end" fill="${axis}" font-size="10.5" font-family="ui-monospace">+1.64%</text>
        <text x="42" y="98" text-anchor="end" fill="${axis}" font-size="10.5" font-family="ui-monospace">+1.46%</text>
        <text x="42" y="136" text-anchor="end" fill="${axis}" font-size="10.5" font-family="ui-monospace">+1.28%</text>
        <line x1="144" y1="14" x2="144" y2="136" stroke="${c3}" stroke-opacity="0.4" stroke-dasharray="3 3"/>
        <circle cx="144" cy="34" r="5" fill="${c1}" stroke="${bgDot}" stroke-width="1.6"/>
        <text x="155" y="38" fill="${c1}" font-size="11.5" font-weight="700" font-family="ui-monospace">513100 · ¥2.119 (+1.74%)</text>
        <circle cx="144" cy="72" r="5" fill="${c2}" stroke="${bgDot}" stroke-width="1.6"/>
        <text x="155" y="76" fill="${c2}" font-size="11.5" font-weight="700" font-family="ui-monospace">513300 · ¥2.580 (+1.57%)</text>
        <circle cx="144" cy="118" r="5" fill="${c3}" stroke="${bgDot}" stroke-width="1.6"/>
        <text x="155" y="122" fill="${c3}" font-size="11.5" font-weight="700" font-family="ui-monospace">159509 · ¥2.617 (+1.35%)</text>
        <text x="48" y="152" text-anchor="middle" fill="${axis}" font-size="10.5" font-family="ui-monospace">09:00</text>
        <text x="144" y="152" text-anchor="middle" fill="${c1}" font-size="10.5" font-weight="700" font-family="ui-monospace">10:00</text>
        <text x="240" y="152" text-anchor="middle" fill="${axis}" font-size="10.5" font-family="ui-monospace">11:00</text>
        <text x="336" y="152" text-anchor="middle" fill="${axis}" font-size="10.5" font-family="ui-monospace">12:00</text>
        <text x="432" y="152" text-anchor="middle" fill="${axis}" font-size="10.5" font-family="ui-monospace">13:00</text>
        <text x="528" y="152" text-anchor="middle" fill="${axis}" font-size="10.5" font-family="ui-monospace">14:00</text>
        <text x="622" y="152" text-anchor="middle" fill="${axis}" font-size="10.5" font-family="ui-monospace">15:00</text>
      </svg>
    `;
  };

  // Dynamic Post-Drop 5D Stats & Rolling Coverage HTML (always reads live window.ETF_DATA!)
  window.renderRollingStatsHtml = function renderRollingStatsHtml(opts) {
    const D = window.ETF_DATA;
    const border = (opts && opts.border) || "#e5e7eb";
    const muted = (opts && opts.muted) || "#6b7280";
    const up = (opts && opts.up) || "#cf1322";
    const down = (opts && opts.down) || "#389e0d";
    const re = (D && D.rollingEval) || {};
    const etfs = (D && D.etfs) || [];
    return `
      <div style="border:1px solid ${border};border-radius:8px;padding:14px 16px;font-size:12.5px;font-variant-numeric:tabular-nums;">
        <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <strong>单日溢价急降（≤-2pp）后 5 日实盘统计${D && D.isLive ? " · 实时259日重算" : " · 快照"}</strong>
          <span style="color:${muted};">${re.sampleNote || ""} · <strong style="color:${down}">${re.liveDirection || ""}</strong> · ${re.liveCoverage || ""} · ${re.liveMae || ""}</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;color:${muted};">
          ${etfs.map(e => {
            const p = e.research.postDrop5d || {};
            return `<div style="border-top:1px solid ${border};padding-top:8px;"><strong>${e.code}（急降≥2pp共 ${p.count} 次）</strong>：后5日均涨 <strong style="color:${up}">${p.avg5d}</strong> · 下跌占比 ${p.downPct} · Δ溢价 ${p.deltaPrem}</div>`;
          }).join("")}
        </div>
        ${(() => {
          const esc2 = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
          const num = (v) => { const m = String(v == null ? "" : v).replace(/,/g, "").match(/[-+]?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null; };
          const rows = etfs.map(e => {
            const p = e.research.postDrop5d || {};
            return { code: e.code || e.shortName || "", count: p.count, avg: num(p.avg5d), down: num(p.downPct) };
          }).filter(r => r.avg != null || r.down != null);
          if (!rows.length) return "";
          const makeChart = (title, key, unit, colorFn) => {
            const vals = rows.map(r => r[key]).filter(v => v != null && Number.isFinite(v));
            if (!vals.length) return "";
            const W = 300, H = 150, mL = 38, mR = 10, mT = 22, mB = 30;
            const pw = W - mL - mR, ph = H - mT - mB;
            let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
            if (hi === lo) hi = lo + 1;
            const pad = (hi - lo) * 0.14; hi += pad; if (lo < 0) lo -= pad;
            const yOf = (v) => mT + ph * (1 - (v - lo) / (hi - lo));
            const zy = yOf(0);
            const step = pw / rows.length;
            const bw = Math.max(10, Math.min(34, step * 0.46));
            let out = `<div style="min-width:0;"><div style="font-size:11.5px;color:${muted};margin:10px 0 3px;font-weight:600;">${esc2(title)}</div>`
              + `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc2(title)}" style="display:block;max-width:100%;">`;
            [lo, 0, hi].forEach((tv) => {
              const y = yOf(tv);
              if (tv === 0 || (lo < 0 && hi > 0)) out += `<line x1="${mL}" x2="${W - mR}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${border}" stroke-dasharray="${tv === 0 ? "" : "3 3"}"/>`;
              out += `<text x="${mL - 5}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="${muted}" font-size="9">${tv.toFixed(1)}</text>`;
            });
            rows.forEach((r, i) => {
              const v = r[key];
              const cx = mL + step * (i + 0.5);
              if (v != null && Number.isFinite(v)) {
                const y = v >= 0 ? yOf(v) : zy;
                const h = Math.max(1.5, Math.abs(yOf(v) - zy));
                const col = colorFn(v);
                out += `<g><title>${esc2(`${title} · ${r.code}: ${v >= 0 ? "+" : ""}${v.toFixed(2)}${unit}`)}</title>`
                  + `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${col}" fill-opacity="0.88"/>`
                  + `<text x="${cx.toFixed(1)}" y="${(v >= 0 ? y - 4 : y + h + 11).toFixed(1)}" text-anchor="middle" fill="${col}" font-size="10" font-family="ui-monospace,monospace">${v >= 0 ? "+" : ""}${v.toFixed(2)}${unit}</text></g>`;
              } else {
                out += `<text x="${cx.toFixed(1)}" y="${(zy - 4).toFixed(1)}" text-anchor="middle" fill="${muted}" font-size="10">—</text>`;
              }
              out += `<text x="${cx.toFixed(1)}" y="${H - 9}" text-anchor="middle" fill="${muted}" font-size="10">${esc2(r.code)}</text>`;
            });
            out += "</svg></div>";
            return out;
          };
          const c1 = makeChart("急降后 5 日平均涨幅（%）", "avg", "%", (v) => (v >= 0 ? up : down));
          const c2 = makeChart("急降后 5 日下跌占比（%）", "down", "%", () => "#d97706");
          if (!c1 && !c2) return "";
          return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin-top:10px;">${c1}${c2}</div>`;
        })()}
      </div>
    `;
  };

  window.flashRefresh = function flashRefresh(el) {
    if (!el) return;
    el.classList.remove("panel-flash");
    void el.offsetWidth;
    el.classList.add("panel-flash");
  };
})();
