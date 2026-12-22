    (function () {
      let D = window.ETF_DATA;
      let code = "513100";
      let matMode = "today";
      let cType = "premium";
      let cRange = "6M";

      function toast(msg) {
        const el = document.getElementById("toast");
        el.textContent = msg;
        el.classList.add("show");
        clearTimeout(el._t);
        el._t = setTimeout(() => el.classList.remove("show"), 2200);
      }
      function fmtChg(v) {
        const n = Number(v || 0);
        return (n > 0 ? "+" : "") + n.toFixed(2) + "%";
      }

      function renderHeaderAndLead() {
        document.getElementById("v3Edition").textContent = `${D.meta.date} · ${D.isBundledOffline ? "离线内置数据" : (D.isLive ? "LIVE 实时" : "静态快照")} ${D.meta.updatedAt}`;
        const topMeta = document.getElementById("v3TopMeta");
        topMeta.innerHTML = `
          <span>${D.isLive ? "VIX/CNN" : "NQ=F"} <strong class="c-up">${D.meta.nqFutures.value} (${D.meta.nqFutures.change})</strong></span>
          <span>QQQ <strong class="c-up">${D.meta.qqq.value} (${D.meta.qqq.change})</strong></span>
          <button class="mh-btn" id="btnRefresh">刷新实时数据</button>
        `;
        document.getElementById("btnRefresh").onclick = handleRefresh;
        document.getElementById("v3Fx").innerHTML = `USD/CNY <strong>${D.meta.usdCny.value}</strong> <span class="c-up">${D.meta.usdCny.change}</span>`;

        const v = D.verdict;
        const ps = D.pinnedStrategy;
        const vTagCls = v.tone === "danger" ? "tag-up" : v.tone === "warn" ? "tag-warn" : "tag-down";
        document.getElementById("v3Kicker").innerHTML = `<span>今日风控定调</span> · <span class="tag ${vTagCls} tnum">综合得分 ${v.score} / ${v.maxScore}</span>`;
        document.getElementById("v3Headline").textContent = `${v.title}：${D.isLive ? "实时 IOPV 监控直连，严防高溢价回吐风险" : "美股隔夜大涨触发高开，高溢价区谨防盘中回吐"}`;
        document.getElementById("leadSummary").textContent = v.summary;

        document.getElementById("v3StrategyMemo").innerHTML = `
          <div>
            <div style="font-size:12px;font-weight:700;color:var(--accent-blue);margin-bottom:2px;">${ps.badge} · ${ps.date} · ${ps.resonance}</div>
            <div style="font-size:13.5px;" class="tnum">${ps.signals.map(s => `${s.label} <strong class="${s.tone === "up" ? "c-up" : s.tone === "warn" ? "c-warn" : ""}">${s.value}</strong>`).join(" · ")}</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:15px;font-weight:700;color:var(--ink);">${ps.action}</div>
            <div class="mono" style="font-size:12.5px;color:var(--accent-blue);">${ps.allocation}</div>
          </div>
        `;

        document.getElementById("dim4").innerHTML = v.dimensions.map(d => {
          const cls = d.tone === "danger" ? "c-up" : d.tone === "warn" ? "c-warn" : d.tone === "good" ? "c-down" : "";
          return `<div class="dim-item">
            <div class="dl">${d.label}</div>
            <div class="dv ${cls}">${d.value}</div>
            <div class="ds">${d.status}</div>
          </div>`;
        }).join("");
        document.getElementById("v3WarnStrip").innerHTML = `<strong>数据口径：</strong>${D.dataQualityWarning}`;

        const sw = D.switching;
        document.getElementById("v3SwitchPair").textContent = sw.pair;
        document.getElementById("v3HighPrem").textContent = "+" + sw.highPrem;
        document.getElementById("v3LowPrem").textContent = "+" + sw.lowPrem;
        document.getElementById("v3SpreadVal").textContent = sw.spread;
        document.getElementById("v3SwitchWarn").textContent = sw.warning;
        updateV3Fee();

        document.getElementById("v3IntradayBox").innerHTML = window.renderIntradayForecastSvg({ dark: false });
        document.getElementById("v3RollingStats").innerHTML = window.renderRollingStatsHtml({ border: "#e2ddd2", muted: "#475467", up: "#b83b28", down: "#1d6f42" });
        document.getElementById("v3FullVolTable").innerHTML = `<table class="ed-table tnum">
          <thead><tr><th>标的</th><th class="num">现价 / 净值</th><th class="num">成交额 / 20日均</th><th class="num">换手 / 量比</th><th>申购状态</th><th>赎回 / 近30日受限</th></tr></thead>
          <tbody>${D.etfs.map(e => `<tr>
            <td><strong>${e.name}</strong> <span class="mono c-muted">${e.code}</span></td>
            <td class="num">¥${e.price.toFixed(3)} / ¥${e.nav.toFixed(3)}</td>
            <td class="num">${e.volumeText} / ${e.avgVolume20dText || "--"}</td>
            <td class="num">${e.turnoverRate} / ${e.volRatio}</td>
            <td><span class="tag ${e.subStatus.includes('暂停')?'tag-up':'tag-warn'}">${e.subStatus}</span></td>
            <td class="c-muted">${e.redeemStatus} · 受限 ${e.suspend30d} 天</td>
          </tr>`).join("")}</tbody>
        </table>`;
        document.getElementById("appendixGlossary").innerHTML = `
          <p style="margin:0 0 8px;"><strong>数据覆盖（${D.rollingEval.sampleNote}）：</strong>${D.rollingEval.liveDirection} · ${D.rollingEval.liveCoverage} · ${D.rollingEval.liveMae}。</p>
          ${D.glossary.map(g => `<p style="margin:0 0 8px;"><strong>${g.title}：</strong>${g.body}</p>`).join("")}
        `;
      }

      function renderScorecard() {
        document.getElementById("scorecardList").innerHTML = D.etfs.map(e => {
          const pctW = Math.min(100, (e.dynamicPremium / 45) * 100);
          return `<div class="sc-row ${e.code === code ? 'active' : ''}" data-code="${e.code}">
            <div class="sc-top">
              <div><strong>${e.shortName}</strong> <span class="mono c-muted" style="font-size:12px;">${e.code}</span></div>
              <span class="tag ${e.subStatus.includes('暂停') ? 'tag-up' : 'tag-warn'}">${e.subStatus}</span>
            </div>
            <div class="sc-nums tnum">
              <span>${D.isLive ? "实时溢价" : "动态溢价"} <strong class="c-up">+${e.dynamicPremium.toFixed(2)}%</strong></span>
              <span>5日杀溢价 <strong>${e.kill5d.probPct}%</strong></span>
            </div>
            <div class="sc-bar"><div class="sc-bar-fill" style="width:${pctW}%"></div></div>
          </div>`;
        }).join("");

        document.querySelectorAll("#scorecardList .sc-row").forEach(el => {
          el.onclick = () => selectEtf(el.dataset.code);
        });
      }

      function renderMatrix() {
        const wrap = document.getElementById("matrixTableWrap");
        if (matMode === "today") {
          wrap.innerHTML = `<table class="ed-table tnum">
            <thead>
              <tr>
                <th>标的 / 基准</th>
                <th class="num">现价 / 涨跌</th>
                <th class="num">实时溢价 (1年分位)</th>
                <th class="num">${D.isLive ? "今开 / 昨收" : "开盘预判 (09:30)"}</th>
                <th class="num">${D.isLive ? "日内区间 / 振幅" : "收盘预判 (15:00)"}</th>
                <th class="num">${D.isLive ? "成交额 / 量比" : "10:00 实时预测"}</th>
                <th>申赎状态</th>
              </tr>
            </thead>
            <tbody>
              ${D.etfs.map(e => `<tr class="${e.code === code ? 'sel' : ''}" style="cursor:pointer;" data-code="${e.code}">
                <td><strong>${e.name}</strong> <span class="mono c-muted" style="font-size:12px;">${e.code}</span><div class="c-muted" style="font-size:12px;">${e.benchmark}</div></td>
                <td class="num"><strong>¥${e.price.toFixed(3)}</strong><div class="${e.changePct >= 0 ? 'c-up' : 'c-down'}" style="font-size:12px;">${fmtChg(e.changePct)} · NAV ¥${e.nav.toFixed(3)}</div></td>
                <td class="num"><strong class="c-up">+${e.dynamicPremium.toFixed(2)}%</strong><div class="c-muted" style="font-size:12px;">${e.pct120d}% 分位 · 官方 +${e.officialPremium.toFixed(2)}%</div></td>
                <td class="num"><strong class="c-up">${e.forecast.openRange}</strong><div class="c-muted" style="font-size:12px;">${e.forecast.openPremium}</div></td>
                <td class="num"><strong class="c-up">${e.forecast.closeRange}</strong><div class="c-down" style="font-size:12px;">${e.forecast.closeDelta}</div></td>
                <td class="num">${D.isLive ? `${e.volumeText}<div class="c-muted" style="font-size:12px;">量比 ${e.volRatio}</div>` : `¥${e.forecast.intraday10.price}<div class="c-up" style="font-size:12px;">${e.forecast.intraday10.pct}</div>`}</td>
                <td><span class="tag ${e.subStatus.includes('暂停') ? 'tag-up' : 'tag-warn'}">${e.subStatus}</span></td>
              </tr>`).join("")}
            </tbody>
          </table>`;
          wrap.querySelectorAll("tr[data-code]").forEach(r => r.onclick = () => selectEtf(r.dataset.code));
        } else {
          wrap.innerHTML = `<table class="ed-table tnum">
            <thead>
              <tr><th>标的</th><th>5日 / 20日走势</th><th class="num">今开 / 现价</th><th class="num">成交 / 快照</th><th class="num">量比 / 误差</th><th>状态</th></tr>
            </thead>
            <tbody>
              ${D.etfs.map(e => `<tr>
                <td><strong>${e.shortName}</strong> <span class="mono c-muted">${e.code}</span></td>
                <td>${e.review1216.oldRule} (${e.review1216.dir5d})</td>
                <td class="num">${e.review1216.actualOpen} / ${e.review1216.actualClose}</td>
                <td class="num">${e.review1216.liveSnap}</td>
                <td class="num">${e.review1216.errPp}</td>
                <td><span class="tag ${e.review1216.rangeOk ? 'tag-down' : 'tag-warn'}">${D.isLive ? e.forecast.verdict : (e.review1216.rangeOk ? '方向与区间均命中' : '方向命中·区间略偏')}</span></td>
              </tr>`).join("")}
            </tbody>
          </table>`;
        }
      }

      function renderDeep() {
        const e = D.etfs.find(x => x.code === code) || D.etfs[0];
        const k = e.kill5d;
        const t = e.transmission;
        document.getElementById("deepTitle").textContent = `单标的深度拆解 · ${e.code} ${e.shortName}`;

        document.getElementById("deepGrid").innerHTML = `
          <div>
            <div class="waterfall tnum">
              <div style="display:flex;justify-content:space-between;align-items:baseline;">
                <strong style="font-size:14px;">公允锚点与溢价瀑布</strong>
                <span class="c-muted" style="font-size:12px;">${t.beta} · <strong class="c-up">${t.expected}</strong></span>
              </div>
              <div class="wf-steps">
                <div class="wf-box"><div class="wl">1. 官方净值 (${e.navDate.slice(5)})</div><div class="wv">¥${e.nav.toFixed(4)}</div><div class="ws">${t.benchmarkDelta}</div></div>
                <div class="wf-box"><div class="wl">2. ${D.isLive ? "实时 IOPV" : "动态公允"}</div><div class="wv">¥${e.dynamicFairValue.toFixed(4)}</div><div class="ws">${e.fairValueBand}</div></div>
                <div class="wf-box" style="border-color:rgba(184,59,40,0.35);background:var(--up-bg);"><div class="wl c-up">3. 场内现价 / 溢价</div><div class="wv c-up">+${e.dynamicPremium.toFixed(2)}%</div><div class="ws">现价 ¥${e.price.toFixed(3)} (${fmtChg(e.changePct)})</div></div>
              </div>
              <div style="margin-top:10px;font-size:12.5px;color:var(--ink-2);">
                <strong>${t.attributionDate}：</strong>价格 ${t.priceChg} = 净值 ${t.navChg} + 溢价效应 <strong>${t.premEffect}</strong>（${t.residual}）
              </div>
            </div>

            <div style="border:1px solid var(--rule);border-radius:5px;padding:16px 18px;">
              <strong style="font-size:14px;">Why Now · 驱动与缓冲因子</strong>
              <ul style="list-style:none;padding:0;margin:10px 0 0;display:flex;flex-direction:column;gap:8px;font-size:13.5px;">
                ${k.drivers.map(dr => {
                  const tc = dr.tone === "danger" ? "tag-up" : dr.tone === "good" ? "tag-down" : "tag-ink";
                  return `<li style="display:flex;gap:10px;align-items:baseline;"><span class="tag ${tc}">${dr.tag}</span><span>${dr.text}</span></li>`;
                }).join("")}
              </ul>
              <p style="margin:12px 0 0;padding-top:10px;border-top:1px solid var(--rule);font-size:12.5px;color:var(--ink-2);">
                <strong>实时诊断：</strong>${e.forecast.rationale}
              </p>
            </div>
          </div>

          <div style="border:1px solid var(--rule);border-radius:5px;padding:18px 20px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:14px;">
              <div>
                <div class="c-muted" style="font-size:12.5px;">未来 5 日杀溢价 ≥2.0pp 概率</div>
                <div class="tnum serif" style="font-size:38px;font-weight:700;line-height:1.1;color:${k.probPct >= 40 ? 'var(--up)' : k.probPct >= 25 ? 'var(--warn)' : 'var(--down)'};">${k.probPct}%</div>
                <div class="c-muted tnum" style="font-size:12.5px;">${k.ci80} · 相似样本 ${k.samples}</div>
              </div>
              <div style="text-align:right;font-size:12.5px;" class="tnum">
                <div>若杀 2.5pp 冲击 <strong class="c-down">${k.pressure25}</strong></div>
                <div>若杀 3.5pp 冲击 <strong class="c-down">${k.pressure35}</strong></div>
                <div class="c-muted">近 5 日溢价变动 ${e.chg5dPremium >= 0 ? '+' : ''}${e.chg5dPremium.toFixed(2)}pp</div>
              </div>
            </div>

            <div class="tnum">
              ${k.levels.map(lv => `
                <div class="prob-row">
                  <span>${lv.label}</span>
                  <div class="p-track"><div class="p-fill ${lv.dir}" style="width:${Math.max(lv.pct, 2)}%"></div></div>
                  <strong style="text-align:right;">${lv.pct.toFixed(1)}% <span class="c-muted" style="font-weight:400;font-size:11.5px;">(${lv.count})</span></strong>
                </div>
              `).join("")}
            </div>

            <div style="margin-top:12px;font-size:12px;color:var(--ink-3);font-weight:600;">近 5 个交易日溢价走势</div>
            <div class="strip5 tnum">
              ${k.strip5d.map(s => `<div><div class="c-muted" style="font-size:11.5px;">${s.date}</div><strong style="font-size:13px;">${s.val.toFixed(1)}%</strong></div>`).join("")}
            </div>

            <details class="ed-details">
              <summary>历史类比回测详情与口径说明</summary>
              <div style="margin-top:8px;font-size:12.5px;color:var(--ink-2);">
                <p style="margin:0 0 6px;">样本 ${k.proof.samples} 条：回落 ≥2pp ${k.proof.dropGe2} · 最大回撤 ${k.proof.maxDD} · 5 日后中位溢价 ${k.proof.post5dMedian}。</p>
                <p style="margin:0;color:var(--ink-3);">${k.proof.gating}</p>
              </div>
            </details>
          </div>
        `;

        document.getElementById("factorSummary").textContent = `展开 / 收起当前标的（${e.code} ${e.shortName}）历史条件分布表 · ${e.research.oosAcc}`;
        document.getElementById("appendixFactors").innerHTML = e.research.factors.map(f => `
          <div class="f-card">
            <h4>${f.name}</h4>
            <table class="tnum">
              <thead><tr><th>分桶</th><th>样本</th><th>次日Δ</th><th>3日Δ</th><th>5日Δ</th></tr></thead>
              <tbody>
                ${f.rows.map(r => `<tr class="${r[0].includes('当前') ? 'hi' : ''}"><td><strong>${r[0]}</strong></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        `).join("");
      }

      function renderChart() {
        const box = document.getElementById("briefChart");
        const legend = document.getElementById("chartLegend");
        if (cType === "flow") {
          legend.innerHTML = `<span class="c-muted">场内净申赎资金流（亿元）</span>`;
          box.innerHTML = `<div class="chart-empty"><strong>暂无足够历史资金流数据</strong><span>交易所未公开单日 PCF 净申赎明细，已收敛为空状态。</span></div>`;
          return;
        }
        const isPrem = cType === "premium";
        const slice = window.getChartSlice(isPrem ? "premium" : "return", cRange);
        const list = [
          { key: "513100", label: "513100 国泰纳指", color: "#23468c", values: slice.series["513100"] },
          { key: "513300", label: "513300 华夏纳指", color: "#1d6f42", values: slice.series["513300"] },
          { key: "159509", label: "159509 纳指科技", color: "#b83b28", values: slice.series["159509"] }
        ];
        if (!isPrem && slice.series["QQQ"]) list.push({ key: "QQQ", label: "QQQ 基准(虚线)", color: "#78716c", values: slice.series["QQQ"], dashed: true });
        legend.innerHTML = list.map(s => `<span style="display:inline-flex;align-items:center;gap:6px;"><i style="width:10px;height:3px;background:${s.color};display:inline-block;"></i>${s.label}</span>`).join("") +
          `<span class="c-muted tnum" style="margin-left:auto;">${cRange} · ${slice.dates.length} 交易日</span>`;
        window.SiteChart.line(box, { dates: slice.dates, fullDates: slice.fullDates, seriesList: list, showPlus: true, zeroLine: !isPrem });
      }

      function updateV3Fee() {
        const fee = parseFloat(document.getElementById("feeInput").value);
        const spread = window.getLiveSpreadNum();
        const net = Number.isFinite(fee) ? (spread - fee) : (spread - 0.10);
        const el = document.getElementById("netEdgeVal");
        el.textContent = (net >= 0 ? "+" : "") + net.toFixed(2) + "pp";
        el.style.color = net >= 0 ? "var(--down)" : "var(--up)";
      }

      function renderAll() {
        D = window.ETF_DATA;
        renderHeaderAndLead();
        renderScorecard();
        renderMatrix();
        renderDeep();
        renderChart();
      }

      async function handleRefresh() {
        const btn = document.getElementById("btnRefresh");
        if (btn) btn.disabled = true;
        const res = await window.loadLiveEtfData("live");
        if (btn) btn.disabled = false;
        window.flashRefresh(document.querySelector(".page"));
        toast(res.ok ? `已拉取实时数据（${res.updatedAt}）` : `实时接口暂不可达，保持静态快照`);
      }

      function selectEtf(c) {
        code = c;
        document.querySelectorAll("#etfSwitch button").forEach(b => b.classList.toggle("active", b.dataset.code === c));
        renderScorecard();
        renderMatrix();
        renderDeep();
      }

      document.getElementById("feeInput").addEventListener("input", updateV3Fee);
      document.querySelectorAll("#etfSwitch button").forEach(b => b.onclick = () => selectEtf(b.dataset.code));
      document.querySelectorAll("#matMode button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#matMode button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          matMode = b.dataset.m;
          renderMatrix();
        };
      });
      document.querySelectorAll("#cType button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#cType button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          cType = b.dataset.t;
          renderChart();
        };
      });
      document.querySelectorAll("#cRange button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#cRange button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          cRange = b.dataset.r;
          renderChart();
        };
      });

      window.bindModuleDropdown(document.getElementById("btnMore"), { dark: false });
      window.addEventListener("resize", () => renderChart());
      window.onEtfDataUpdated(renderAll);

      renderAll();
      window.loadLiveEtfData("live");
    })();
  