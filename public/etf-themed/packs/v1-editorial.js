    (function () {
      let D = window.ETF_DATA;
      let selectedCode = "513100";
      let killAllMode = true;
      let activeChart = "premium";
      let activeRange = "6M";
      let showQqq = true;

      function toast(msg) {
        const el = document.getElementById("toast");
        el.textContent = msg;
        el.classList.add("show");
        clearTimeout(el._t);
        el._t = setTimeout(() => el.classList.remove("show"), 2200);
      }

      function premTint(val) {
        if (val >= 30) return "background:#cf1322;color:#fff;";
        if (val >= 20) return "background:#ffccc7;color:#820014;";
        if (val >= 15) return "background:#fff1f0;color:#cf1322;";
        return "background:#f6ffed;color:#389e0d;";
      }
      function probTint(val) {
        if (val >= 40) return "background:#fff1f0;color:#cf1322;";
        if (val >= 25) return "background:#fffbe6;color:#ad6800;";
        return "background:#f6ffed;color:#389e0d;";
      }
      function fmtChg(v) {
        const n = Number(v || 0);
        return (n > 0 ? "+" : "") + n.toFixed(2) + "%";
      }

      function renderHeaderAndStatic() {
        const modeTag = D.isBundledOffline ? "离线内置" : (D.isLive ? "LIVE 实时" : "静态快照");
        document.getElementById("v1SbFresh").innerHTML = `<span class="fresh-dot" style="background:${D.isLive ? "#12b76a" : "#f59e0b"}"></span>${modeTag} · ${D.meta.updatedAt}`;
        document.getElementById("v1Cadence").textContent = D.isBundledOffline ? `交付包内置 281 日实盘数据` : (D.isLive ? `已直连 /data/public_etf.json` : `静态快照模式`);
        document.getElementById("v1HeroKicker").innerHTML = `<span>${D.meta.sessionNote}</span> · <span>USD/CNY <strong class="tnum">${D.meta.usdCny.value} (${D.meta.usdCny.change})</strong></span> · <span>美股 QQQ <strong>${D.meta.qqq.value} (${D.meta.qqq.change})</strong></span>`;

        const vCls = D.verdict.tone === "danger" ? "up" : D.verdict.tone === "warn" ? "warn" : "down";
        document.getElementById("v1HeroBadges").innerHTML = `
          <div class="hero-pill"><span class="hp-lbl">综合判定</span><span class="hp-val ${vCls}">${D.verdict.title.split("·")[0].trim()} (${D.verdict.score}/${D.verdict.maxScore})</span></div>
          <div class="hero-pill"><span class="hp-lbl">${D.isLive ? "VIX / CNN" : "NQ=F 期货"}</span><span class="hp-val up">${D.meta.nqFutures.value} (${D.meta.nqFutures.change})</span></div>
          ${D.etfs.map(e => `<div class="hero-pill"><span class="hp-lbl">${e.code} ${D.isLive ? "实时IOPV溢价" : "动态溢价"}</span><span class="hp-val up">+${e.dynamicPremium.toFixed(2)}%</span></div>`).join("")}
        `;

        const ps = D.pinnedStrategy;
        document.getElementById("v1StrategyBar").innerHTML = `
          <div>
            <span class="strategy-tag">${ps.badge} · ${ps.resonance}</span>
            <span>${ps.date} ${ps.signals.map(s => `${s.label} <strong class="${s.tone === "up" ? "c-up" : s.tone === "warn" ? "c-warn" : ""} tnum">${s.value}</strong>`).join(" + ")}</span>
          </div>
          <div style="font-weight:700;color:var(--accent);white-space:nowrap;">${ps.action}（${ps.allocation}）</div>
        `;

        document.getElementById("verdictSummary").textContent = D.verdict.summary;
        document.getElementById("verdictStrip").innerHTML = D.verdict.dimensions.map(d => {
          const cls = d.tone === "danger" ? "c-up" : d.tone === "warn" ? "c-warn" : d.tone === "good" ? "c-down" : "";
          return `<div class="metric-row">
            <div class="metric-label">${d.label}</div>
            <div class="metric-val tnum ${cls}">${d.value}</div>
            <div class="metric-note">${d.status} · ${d.sub}</div>
          </div>`;
        }).join("");

        document.getElementById("dataQualityBox").innerHTML = `<p style="margin:0;">${D.dataQualityWarning}</p>`;
        document.getElementById("v1FairFxNote").textContent = `USD/CNY ${D.meta.usdCny.value} (${D.meta.usdCny.change}) · ${D.isLive ? "实时腾讯 IOPV + 5D/20D 归因" : "滚动 60 日 Beta 传导"}`;

        document.getElementById("forecastBody").innerHTML = D.etfs.map(e => `
          <tr>
            <td><strong>${e.shortName}</strong><span class="ticker-code">${e.code}</span></td>
            <td><span style="font-weight:600;color:var(--warn);">${e.forecast.verdict}</span><div style="font-size:12px;color:var(--gray);max-width:340px;">${e.forecast.rationale}</div></td>
            <td class="num"><strong class="c-up">${e.forecast.openRange}</strong><div style="font-size:12px;color:var(--gray);">${e.forecast.openPremium}</div></td>
            <td class="num"><strong class="c-up">${e.forecast.closeRange}</strong><div style="font-size:12px;color:var(--down);">${e.forecast.closeDelta}</div></td>
            <td class="num"><strong class="c-up">${e.forecast.liveRange}</strong><div style="font-size:12px;color:var(--gray);">${e.forecast.liveDeltaClose}</div></td>
            <td class="num">¥${e.forecast.intraday10.price}<div style="font-size:12px;color:var(--up);">${e.forecast.intraday10.pct}</div></td>
          </tr>
        `).join("");

        document.getElementById("reviewBody").innerHTML = D.etfs.map(e => `
          <tr>
            <td><strong>${e.shortName}</strong><span class="ticker-code">${e.code}</span></td>
            <td>${e.review1216.oldRule} <span class="c-muted">(${e.review1216.dir5d})</span></td>
            <td class="num">${e.review1216.actualOpen} / ${e.review1216.actualClose}</td>
            <td class="num">${e.review1216.liveSnap}</td>
            <td class="num">${e.review1216.errPp}</td>
            <td><span class="status-badge ${e.review1216.rangeOk ? 'badge-good' : 'badge-warn'}">${D.isLive ? e.forecast.verdict : (e.review1216.dirOk ? '方向命中' : '偏差')}</span></td>
          </tr>
        `).join("");

        document.getElementById("fairValueBody").innerHTML = D.etfs.map(e => `
          <tr>
            <td><strong>${e.shortName}</strong><span class="ticker-code">${e.code}</span></td>
            <td class="num"><strong>¥${e.dynamicFairValue.toFixed(4)}</strong><div style="font-size:12px;color:var(--gray);">${e.fairValueBand}</div></td>
            <td class="num"><strong class="c-up">+${e.dynamicPremium.toFixed(2)}%</strong><div style="font-size:12px;color:var(--gray);">${e.dynamicPremiumBand}</div></td>
            <td class="num"><span class="c-up">${e.transmission.benchmarkDelta}</span> / <span class="c-up">${e.transmission.futuresDelta}</span><div style="font-size:12px;color:var(--gray);">${e.transmission.benchmarkSource}</div></td>
            <td class="num">${e.transmission.beta} · <strong class="c-up">${e.transmission.expected}</strong></td>
            <td class="num">${e.transmission.priceChg} = ${e.transmission.navChg} + <strong>${e.transmission.premEffect.split(' ')[0]}</strong><div style="font-size:12px;color:var(--gray);">${e.transmission.residual}</div></td>
          </tr>
        `).join("");

        const sw = D.switching;
        document.getElementById("v1SwitchPair").textContent = `同类切换测算（${sw.pair}）：`;
        document.getElementById("v1SpreadVal").textContent = sw.spread;
        document.getElementById("v1SpreadDetail").textContent = `${sw.highPrem} vs ${sw.lowPrem}`;
        document.getElementById("v1SwitchWarn").textContent = sw.warning;
        updateV1Fee();

        document.getElementById("v1IntradayBox").innerHTML = window.renderIntradayForecastSvg({ dark: false });
        document.getElementById("v1RollingStats").innerHTML = window.renderRollingStatsHtml({ border: "#8b92a0", muted: "#555963", up: "#cf1322", down: "#389e0d" });

        document.getElementById("glossaryBody").innerHTML = `
          <p style="margin:0 0 10px;"><strong>数据覆盖与评估（${D.rollingEval.sampleNote}）：</strong>${D.rollingEval.liveDirection} · ${D.rollingEval.liveCoverage} · ${D.rollingEval.liveMae}。</p>
          ${D.glossary.map(g => `<p style="margin:0 0 8px;"><strong>${g.title}：</strong>${g.body}</p>`).join("")}
        `;
        document.getElementById("v1Footer").textContent = `落雨 · 纳指 ETF 监控（V1 研究年鉴风） · ${D.isLive ? "实时服务端数据" : "离线静态快照"} ${D.meta.date} ${D.meta.updatedAt} · 仅供量化研究，不构成投资建议`;
      }

      function renderWatchlist() {
        const tbody = document.getElementById("watchlistBody");
        tbody.innerHTML = D.etfs.map(e => {
          const sel = e.code === selectedCode ? "selected row-highlight" : "";
          const subBadge = e.subStatus.includes("暂停") ? "badge-danger" : "badge-warn";
          const chgCls = e.changePct > 0 ? "c-up" : e.changePct < 0 ? "c-down" : "c-muted";
          return `<tr class="clickable ${sel}" data-code="${e.code}">
            <td><strong>${e.name}</strong><span class="ticker-code">${e.code}</span><div style="font-size:12px;color:var(--gray);">${e.benchmark} · 成交 ${e.volumeText}</div></td>
            <td class="num"><strong>¥${e.price.toFixed(3)}</strong><div style="font-size:12px;" class="${chgCls}">${fmtChg(e.changePct)}</div></td>
            <td class="num">¥${e.nav.toFixed(3)}<div style="font-size:11.5px;color:var(--gray);">IOPV ¥${e.dynamicFairValue.toFixed(3)}</div></td>
            <td class="num"><span class="hm-cell" style="${premTint(e.officialPremium)}">+${e.officialPremium.toFixed(2)}%</span></td>
            <td class="num"><span class="hm-cell" style="${premTint(e.dynamicPremium)}">+${e.dynamicPremium.toFixed(2)}%</span></td>
            <td class="num">${e.pct120d}%</td>
            <td class="num"><span class="hm-cell" style="${probTint(e.kill5d.probPct)}">${e.kill5d.probPct}%</span></td>
            <td><span class="status-badge ${subBadge}">${e.subStatus}</span></td>
            <td class="num">${e.suspend30d} 天</td>
          </tr>`;
        }).join("");

        tbody.querySelectorAll("tr[data-code]").forEach(tr => {
          tr.addEventListener("click", () => setSelectedEtf(tr.dataset.code));
        });
      }

      function renderKillAll() {
        document.getElementById("killEtfTitle").textContent = "三只标的并排全景对比";
        document.getElementById("killContent").style.gridTemplateColumns = "repeat(auto-fit, minmax(300px, 1fr))";
        document.getElementById("killContent").innerHTML = D.etfs.map(e => {
          const k = e.kill5d;
          const pCls = k.probPct >= 40 ? "c-up" : k.probPct >= 25 ? "c-warn" : "c-down";
          return `<div class="kpi-box tnum">
            <div style="display:flex;justify-content:space-between;align-items:center;"><strong>${e.code} ${e.shortName}</strong><span class="status-badge ${e.subStatus.includes('暂停')?'badge-danger':'badge-warn'}">${e.subStatus}</span></div>
            <div class="kpi-big ${pCls}" style="font-size:34px;">${k.probPct}%</div>
            <div style="font-size:12px;color:var(--gray);">${k.ci80} · 样本 ${k.samples} · 溢价 +${e.dynamicPremium.toFixed(2)}%</div>
            <div class="prob-bars" style="margin-top:10px;">
              ${k.levels.map(lv => `<div class="prob-bar-row" style="grid-template-columns:138px 1fr 56px;font-size:12px;"><span>${lv.label}</span><div class="prob-track"><div class="prob-fill ${lv.dir}" style="width:${Math.max(lv.pct,2)}%"></div></div><strong style="text-align:right;">${lv.pct.toFixed(1)}%</strong></div>`).join("")}
            </div>
            <div style="margin-top:10px;font-size:12px;color:var(--gray);border-top:1px solid var(--border);padding-top:8px;">回测：${k.proof.dropGe2} · 最大回撤 ${k.proof.maxDD}</div>
          </div>`;
        }).join("");
      }

      function renderSelectedEtf() {
        const e = D.etfs.find(x => x.code === selectedCode) || D.etfs[0];
        if (killAllMode) {
          renderKillAll();
        } else {
          document.getElementById("killContent").style.gridTemplateColumns = "";
          document.getElementById("killEtfTitle").textContent = `${e.code} ${e.shortName}`;
          const k = e.kill5d;
          const probColor = k.probPct >= 40 ? "c-up" : k.probPct >= 25 ? "c-warn" : "c-down";
          document.getElementById("killContent").innerHTML = `
            <div class="kpi-box">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-size:13px;font-weight:600;color:var(--gray);">5 日杀溢价概率 (≥2pp)</span>
                <span class="status-badge badge-neutral">置信度 · ${k.confidence}</span>
              </div>
              <div class="kpi-big tnum ${probColor}">${k.probPct}%</div>
              <div style="font-size:12.5px;color:var(--gray);" class="tnum">${k.ci80} · 相似样本 ${k.samples}</div>
              <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);font-size:13px;display:grid;grid-template-columns:1fr 1fr;gap:8px;" class="tnum">
                <div><div class="c-muted" style="font-size:12px;">当前实时溢价</div><strong>+${e.dynamicPremium.toFixed(2)}%</strong></div>
                <div><div class="c-muted" style="font-size:12px;">近 5 日变化</div><strong class="${e.chg5dPremium >= 0 ? 'c-up' : 'c-down'}">${e.chg5dPremium >= 0 ? '+' : ''}${e.chg5dPremium.toFixed(2)}pp</strong></div>
                <div><div class="c-muted" style="font-size:12px;">若杀 2.5pp 价格冲击</div><strong class="c-down">${k.pressure25}</strong></div>
                <div><div class="c-muted" style="font-size:12px;">若杀 3.5pp 价格冲击</div><strong class="c-down">${k.pressure35}</strong></div>
              </div>
              <div style="margin-top:14px;font-size:12px;color:var(--gray);font-weight:600;">近 5 日溢价轨迹</div>
              <div class="strip-5d tnum">
                ${k.strip5d.map(s => `<div class="strip-cell"><div class="sc-d">${s.date}</div><div class="sc-v">${s.val.toFixed(1)}%</div></div>`).join("")}
              </div>
            </div>

            <div class="kpi-box">
              <div style="font-size:14px;font-weight:700;margin-bottom:4px;">未来 5 日触及各溢价档位概率</div>
              <div style="font-size:12.5px;color:var(--gray);">${k.modelNote}</div>
              <div class="prob-bars tnum">
                ${k.levels.map(lv => `
                  <div class="prob-bar-row">
                    <span>${lv.label}</span>
                    <div class="prob-track"><div class="prob-fill ${lv.dir}" style="width:${Math.max(lv.pct, 2)}%"></div></div>
                    <strong style="text-align:right;">${lv.pct.toFixed(1)}% <span class="c-muted" style="font-weight:400;font-size:11.5px;">(${lv.count})</span></strong>
                  </div>
                `).join("")}
              </div>
              <div style="margin-top:20px;padding-top:14px;border-top:1px solid var(--border);">
                <div style="font-size:14px;font-weight:700;">核心驱动与缓冲因子（Why Now）</div>
                <ul class="driver-list">
                  ${k.drivers.map(dr => {
                    const cls = dr.tone === "danger" ? "badge-danger" : dr.tone === "good" ? "badge-good" : "badge-neutral";
                    return `<li><span class="d-tag ${cls}">${dr.tag}</span><span>${dr.text}</span></li>`;
                  }).join("")}
                </ul>
              </div>
            </div>
          `;
        }

        const k = e.kill5d;
        document.getElementById("killNotes").innerHTML = `
          <p style="margin:0 0 8px;"><strong>历史相似样本证据（${k.proof.samples} 条）：</strong>回落 ≥2pp 发生 ${k.proof.dropGe2}，回落 ≥3.5pp 发生 ${k.proof.dropGe35}；最大回撤 ${k.proof.maxDD}；最大上冲 ${k.proof.maxSurge}；5 日后中位溢价 ${k.proof.post5dMedian}。</p>
          <p style="margin:0 0 8px;"><strong>路径与样本口径：</strong>${k.proof.pathSimilar}</p>
          <p style="margin:0 0 8px;"><strong>触发风险条件：</strong>${D.sharedRules.trigger} ｜ <strong>缓解条件：</strong>${D.sharedRules.mitigation}</p>
          <p style="margin:0;color:var(--gray);"><strong>模型说明：</strong>${k.proof.gating}</p>
        `;

        document.getElementById("researchFactors").innerHTML = e.research.factors.map(f => `
          <div class="factor-box">
            <h4>${e.code} · ${f.name} <span style="float:right;font-weight:400;color:var(--gray);font-size:12px;">${e.research.oosAcc}</span></h4>
            <table class="tnum">
              <thead><tr><th>分桶</th><th>样本</th><th>次日Δ溢价</th><th>3日Δ溢价</th><th>5日Δ溢价</th></tr></thead>
              <tbody>
                ${f.rows.map(r => `<tr class="${r[0].includes('当前') ? 'row-highlight' : ''}"><td><strong>${r[0]}</strong></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        `).join("");
      }

      function renderActiveChart() {
        const box = document.getElementById("mainChartBox");
        const legend = document.getElementById("chartLegend");

        if (activeChart === "flow") {
          legend.innerHTML = `<span class="c-muted">场内净申购 / 净赎回估算（亿元）</span>`;
          box.innerHTML = `<div class="chart-empty"><strong>暂无足够历史资金流数据</strong><span>当前标的申赎受限且交易所 PCF 净申赎明细未公开返回，已自动收敛为空状态。</span></div>`;
          return;
        }

        const slice = window.getChartSlice(activeChart, activeRange);
        const list = [
          { key: "513100", label: "513100 国泰纳指", color: "#4758e0", values: slice.series["513100"] },
          { key: "513300", label: "513300 华夏纳指", color: "#0d9488", values: slice.series["513300"] },
          { key: "159509", label: "159509 纳指科技", color: "#cf1322", values: slice.series["159509"] }
        ];
        if (activeChart === "return" && showQqq && slice.series["QQQ"]) {
          list.push({ key: "QQQ", label: "QQQ 基准(虚线)", color: "#6b7280", values: slice.series["QQQ"], dashed: true });
        }
        legend.innerHTML = list.map(s => `<span class="legend-item"><i class="legend-dot" style="background:${s.color}"></i>${s.label}</span>`).join("") +
          `<span class="c-muted tnum" style="margin-left:auto;font-size:12px;">${activeRange} · ${slice.dates.length} 交易日</span>` +
          (activeChart === "return" ? `<button class="copy-anchor" id="toggleQqqBtn">${showQqq ? "隐藏" : "叠加"} QQQ</button>` : "");
        if (document.getElementById("toggleQqqBtn")) {
          document.getElementById("toggleQqqBtn").onclick = () => { showQqq = !showQqq; renderActiveChart(); };
        }
        window.SiteChart.line(box, { dates: slice.dates, fullDates: slice.fullDates, seriesList: list, showPlus: true, zeroLine: activeChart === "return" });
      }

      function updateV1Fee() {
        const v = parseFloat(document.getElementById("v1FeeInput").value);
        const spread = window.getLiveSpreadNum();
        const net = Number.isFinite(v) ? (spread - v) : (spread - 0.10);
        const el = document.getElementById("v1NetEdge");
        el.textContent = (net >= 0 ? "+" : "") + net.toFixed(2) + "pp";
        el.className = (net >= 0 ? "c-down" : "c-up") + " tnum";
      }

      function renderAll() {
        D = window.ETF_DATA;
        renderHeaderAndStatic();
        renderWatchlist();
        renderSelectedEtf();
        renderActiveChart();
      }

      function setSelectedEtf(code) {
        selectedCode = code;
        killAllMode = false;
        document.querySelectorAll("#globalEtfSwitch button, .etf-local-switch button").forEach(b => {
          b.classList.toggle("active", b.dataset.code === code);
        });
        renderWatchlist();
        renderSelectedEtf();
      }

      document.querySelectorAll("#globalEtfSwitch button, .etf-local-switch button:not(#v1KillAllBtn)").forEach(b => {
        b.addEventListener("click", () => setSelectedEtf(b.dataset.code));
      });
      document.getElementById("v1KillAllBtn").addEventListener("click", () => {
        killAllMode = true;
        document.querySelectorAll(".etf-local-switch button").forEach(b => b.classList.toggle("active", b.dataset.code === "ALL"));
        renderKillAll();
      });

      document.querySelectorAll("#forecastViewTabs button").forEach(b => {
        b.addEventListener("click", () => {
          document.querySelectorAll("#forecastViewTabs button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          document.getElementById("forecastMatrixWrap").style.display = b.dataset.tab === "matrix" ? "" : "none";
          document.getElementById("forecastReviewWrap").style.display = b.dataset.tab === "review" ? "" : "none";
        });
      });

      document.querySelectorAll("#chartTypeTabs button").forEach(b => {
        b.addEventListener("click", () => {
          document.querySelectorAll("#chartTypeTabs button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          activeChart = b.dataset.chart;
          renderActiveChart();
        });
      });
      document.querySelectorAll("#chartRangeTabs button").forEach(b => {
        b.addEventListener("click", () => {
          document.querySelectorAll("#chartRangeTabs button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          activeRange = b.dataset.range;
          renderActiveChart();
        });
      });

      document.querySelectorAll(".copy-anchor").forEach(btn => {
        btn.addEventListener("click", () => {
          const url = location.origin + location.pathname + location.search + btn.dataset.anchor;
          location.hash = btn.dataset.anchor;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(url).then(() => toast("已复制链接 " + btn.dataset.anchor)).catch(() => toast("已定位至 " + btn.dataset.anchor));
          } else {
            toast("已定位至 " + btn.dataset.anchor);
          }
        });
      });

      document.getElementById("btnRefresh").addEventListener("click", async () => {
        const btn = document.getElementById("btnRefresh");
        btn.disabled = true;
        const res = await window.loadLiveEtfData("live");
        btn.disabled = false;
        window.flashRefresh(document.querySelector(".main-wrap"));
        toast(res.ok ? `已拉取实时数据（${res.updatedAt}）` : `实时接口暂不可达，已保持快照（${res.error || ""}）`);
      });

      window.bindModuleDropdown(document.getElementById("btnMoreModules"), { dark: false });
      document.getElementById("v1FeeInput").addEventListener("input", updateV1Fee);

      const sidebar = document.getElementById("sidebar");
      document.getElementById("btnMenu").addEventListener("click", () => sidebar.classList.toggle("open"));
      sidebar.querySelectorAll(".sb-link").forEach(a => {
        a.addEventListener("click", () => {
          sidebar.querySelectorAll(".sb-link").forEach(x => x.classList.remove("active"));
          a.classList.add("active");
          sidebar.classList.remove("open");
        });
      });

      window.addEventListener("resize", () => renderActiveChart());
      window.onEtfDataUpdated(renderAll);

      renderAll();
      window.loadLiveEtfData("live");
    })();
  