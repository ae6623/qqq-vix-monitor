// Lightweight, crisp, theme-aware interactive SVG chart engine (zero external dependencies)
(function () {
  function fmtPct(v, showPlus, unit) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    const s = v.toFixed(2) + (unit == null ? "%" : unit);
    return showPlus && v > 0 ? "+" + s : s;
  }

  window.renderLineChart = function renderLineChart(container, opts) {
    if (!container) return;
    const {
      dates,
      fullDates,
      seriesList, // [{ key, label, color, values, dashed? }]
      ySuffix = "%",
      showPlus = true,
      zeroLine = true,
      height = 248,
      theme = {
        grid: "rgba(148,163,184,0.14)",
        axis: "#64748b",
        tooltipBg: "#111827",
        tooltipBorder: "rgba(148,163,184,0.25)",
        tooltipText: "#f8fafc",
        crosshair: "rgba(148,163,184,0.35)"
      }
    } = opts;

    const allVals = [];
    seriesList.forEach(s => s.values.forEach(v => { if (typeof v === "number") allVals.push(v); }));
    if (!allVals.length) {
      container.innerHTML = `<div class="chart-empty">暂无足够历史数据</div>`;
      return;
    }

    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const pad = Math.max((rawMax - rawMin) * 0.12, 1);
    const minY = rawMin - pad;
    const maxY = rawMax + pad;

    const W = Math.max(container.clientWidth || 680, 320);
    const H = Math.max(height, 224);
    const M = { top: 16, right: 16, bottom: 28, left: 48 };
    const iw = W - M.left - M.right;
    const ih = H - M.top - M.bottom;

    const xOf = i => M.left + (dates.length <= 1 ? iw / 2 : (i / (dates.length - 1)) * iw);
    const yOf = v => M.top + ((maxY - v) / (maxY - minY)) * ih;

    // 5 horizontal ticks
    const yTicks = [];
    for (let k = 0; k <= 4; k++) {
      yTicks.push(minY + ((maxY - minY) * k) / 4);
    }

    const xTickCount = W < 440 ? 4 : 6;
    const xTickIndices = [];
    for (let k = 0; k < xTickCount; k++) {
      xTickIndices.push(Math.round((k / (xTickCount - 1)) * (dates.length - 1)));
    }

    let svg = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="折线趋势图">`;
    // Grid lines + Y labels
    yTicks.forEach(val => {
      const y = yOf(val).toFixed(1);
      svg += `<line x1="${M.left}" y1="${y}" x2="${W - M.right}" y2="${y}" stroke="${theme.grid}" stroke-width="1" />`;
      const txt = (showPlus && val > 0 ? "+" : "") + val.toFixed(1) + ySuffix;
      svg += `<text x="${M.left - 8}" y="${Number(y) + 4}" text-anchor="end" fill="${theme.axis}" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${txt}</text>`;
    });

    // Zero baseline if inside range
    if (zeroLine && minY < 0 && maxY > 0) {
      const zy = yOf(0).toFixed(1);
      svg += `<line x1="${M.left}" y1="${zy}" x2="${W - M.right}" y2="${zy}" stroke="${theme.axis}" stroke-opacity="0.45" stroke-dasharray="3 3" stroke-width="1" />`;
    }

    // X labels
    [...new Set(xTickIndices)].forEach(idx => {
      const x = xOf(idx).toFixed(1);
      svg += `<text x="${x}" y="${H - 8}" text-anchor="middle" fill="${theme.axis}" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${dates[idx]}</text>`;
    });

    // Series paths + end dots
    seriesList.forEach(s => {
      const pts = s.values.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
      svg += `<polyline fill="none" stroke="${s.color}" stroke-width="${s.dashed ? 1.6 : 2.1}" stroke-linejoin="round" stroke-linecap="round" ${s.dashed ? 'stroke-dasharray="5 4" opacity="0.82"' : ""} points="${pts}" />`;
      const lastIdx = s.values.length - 1;
      svg += `<circle cx="${xOf(lastIdx).toFixed(1)}" cy="${yOf(s.values[lastIdx]).toFixed(1)}" r="3.5" fill="${s.color}" />`;
    });

    // Interactive crosshair + overlay rect
    svg += `<line class="chart-crosshair" x1="0" y1="${M.top}" x2="0" y2="${H - M.bottom}" stroke="${theme.crosshair}" stroke-width="1" stroke-dasharray="3 3" style="display:none" />`;
    svg += `<g class="chart-hover-dots" style="display:none"></g>`;
    svg += `<rect class="chart-hit" x="${M.left}" y="${M.top}" width="${iw}" height="${ih}" fill="transparent" style="cursor:crosshair" />`;
    svg += `</svg>`;

    container.style.position = "relative";
    container.innerHTML = svg + `<div class="chart-tooltip" style="display:none;position:absolute;pointer-events:none;z-index:20;padding:8px 10px;border-radius:6px;font-size:12px;line-height:1.5;background:${theme.tooltipBg};border:1px solid ${theme.tooltipBorder};color:${theme.tooltipText};box-shadow:0 8px 24px rgba(0,0,0,0.18);min-width:142px;font-variant-numeric:tabular-nums;"></div>`;

    const hit = container.querySelector(".chart-hit");
    const crosshair = container.querySelector(".chart-crosshair");
    const dotsG = container.querySelector(".chart-hover-dots");
    const tip = container.querySelector(".chart-tooltip");

    function updateHover(clientX) {
      const rect = hit.getBoundingClientRect();
      const rel = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const idx = Math.round(rel * (dates.length - 1));
      const cx = xOf(idx);

      crosshair.setAttribute("x1", cx.toFixed(1));
      crosshair.setAttribute("x2", cx.toFixed(1));
      crosshair.style.display = "";

      let dotsHtml = "";
      const dateLabel = (fullDates && fullDates[idx]) ? fullDates[idx] : dates[idx];
      let tipHtml = `<div style="font-weight:600;margin-bottom:4px;opacity:0.78">${dateLabel}</div>`;
      seriesList.forEach(s => {
        const val = s.values[idx];
        const cy = yOf(val);
        dotsHtml += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="${s.color}" stroke="${theme.tooltipBg}" stroke-width="1.5" />`;
        tipHtml += `<div style="display:flex;justify-content:space-between;gap:12px;align-items:center">
          <span style="display:inline-flex;align-items:center;gap:6px"><i style="width:7px;height:7px;border-radius:50%;background:${s.color};display:inline-block"></i>${s.label}</span>
          <strong>${fmtPct(val, showPlus, ySuffix)}</strong>
        </div>`;
      });
      dotsG.innerHTML = dotsHtml;
      dotsG.style.display = "";

      tip.innerHTML = tipHtml;
      tip.style.display = "block";
      const leftPx = (cx / W) * container.clientWidth;
      const tipW = tip.offsetWidth || 156;
      const placeLeft = leftPx + tipW + 18 > container.clientWidth ? Math.max(8, leftPx - tipW - 12) : leftPx + 12;
      tip.style.left = placeLeft + "px";
      tip.style.top = "14px";
    }

    hit.addEventListener("mousemove", e => updateHover(e.clientX));
    hit.addEventListener("touchstart", e => { if (e.touches[0]) updateHover(e.touches[0].clientX); }, { passive: true });
    hit.addEventListener("touchmove", e => { if (e.touches[0]) updateHover(e.touches[0].clientX); }, { passive: true });
    hit.addEventListener("mouseleave", () => {
      crosshair.style.display = "none";
      dotsG.style.display = "none";
      tip.style.display = "none";
    });
  };
})();
