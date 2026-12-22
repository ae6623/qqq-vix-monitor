    (function () {
      let D = window.ETF_DATA;
      let code = "513100";
      let pane = "chart-prem";
      let range = "6M";
      let showQqq = true;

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

      function renderHeaderAndL1() {
        document.getElementById("v2LiveChip").innerHTML = `<i class="live-dot" style="background:${D.isLive ? "#12b76a" : "#f59e0b"}"></i>${D.isBundledOffline ? "离线内置" : (D.isLive ? "LIVE" : "快照")} ${D.meta.updatedAt}`;
        document.getElementById("v2FxNote").textContent = `USD/CNY ${D.meta.usdCny.value} (${D.meta.usdCny.change})`;
        document.getElementById("v2WatchNote").textContent = D.isLive
          ? `实时腾讯 IOPV 行情（${D.meta.updatedAt}）· 点击任意行切换单标的深度诊断`
          : `静态快照（${D.meta.updatedAt}）· 点击刷新尝试拉取实时后端`;

        document.getElementById("v2Tape").innerHTML = `
          <span class="tape-item"><span class="dim">${D.isLive ? "VIX / CNN" : "NQ=F"}</span><strong>${D.meta.nqFutures.value}</strong><span class="up">${D.meta.nqFutures.change}</span></span>
          <span class="tape-sep"></span>
          <span class="tape-item"><span class="dim">QQQ 收盘</span><strong>${D.meta.qqq.value}</strong><span class="up">${D.meta.qqq.change}</span></span>
          <span class="tape-sep"></span>
          <span class="tape-item"><span class="dim">USD/CNY</span><strong>${D.meta.usdCny.value}</strong><span class="up">${D.meta.usdCny.change}</span></span>
          ${D.etfs.map(e => `<span class="tape-sep"></span><span class="tape-item"><span class="dim">${e.code}</span><strong>¥${e.price.toFixed(3)}</strong><span class="${e.changePct >= 0 ? 'up' : 'down'}">${fmtChg(e.changePct)}</span><span class="up">溢价 +${e.dynamicPremium.toFixed(2)}%</span></span>`).join("")}
        `;

        const v = D.verdict;
        const ps = D.pinnedStrategy;
        const vCls = v.tone === "danger" ? "danger" : v.tone === "warn" ? "warn" : "good";
        document.getElementById("v2L1Strip").innerHTML = `
          <div class="l1-left">
            <div class="l1-top">
              <h1 class="l1-title">
                综合判定：${v.title}
                <span class="dot-tag ${vCls} tnum">得分 ${v.score} / ${v.maxScore}</span>
              </h1>
              <span class="dot-tag ${D.isLive ? 'good' : 'warn'}">${D.isBundledOffline ? '交付包内置 IOPV · 离线可用' : (D.isLive ? '腾讯实时 IOPV 已直连' : '静态快照模式')}</span>
            </div>
            <div class="l1-kpis tnum">
              ${v.dimensions.map(d => {
                const c = d.tone === "danger" ? "up" : d.tone === "good" ? "down" : d.tone === "warn" ? "warn" : "";
                return `<div><div class="l1-kpi-lbl">${d.label}</div><div class="l1-kpi-val ${c}">${d.value}</div><div class="l1-kpi-sub">${d.status} · ${d.sub}</div></div>`;
              }).join("")}
            </div>
          </div>
          <div class="l1-right">
            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
                <span class="dot-tag accent">${ps.badge} · ${ps.resonance}</span>
                <span class="dim tnum" style="font-size:12px;">信号日 ${ps.date}</span>
              </div>
              <div class="strat-action">
                <span>${ps.action}</span>
                <span class="mono" style="font-size:13px;color:#93c5fd;">${ps.allocation}</span>
              </div>
              <div class="strat-signals tnum" style="margin-top:8px;">
                ${ps.signals.map(s => `<span>${s.label} <strong class="${s.tone === 'up' ? 'up' : s.tone === 'warn' ? 'warn' : ''}">${s.value}</strong></span>`).join("")}
              </div>
            </div>
            <div class="data-warn-inline"><span>${D.dataQualityWarning}</span></div>
          </div>
        `;
      }

      function renderMaster() {
        const tbody = document.getElementById("masterBody");
        tbody.innerHTML = D.etfs.map(e => {
          const active = e.code === code ? "active-row" : "";
          const kCls = e.kill5d.probPct >= 40 ? "up" : e.kill5d.probPct >= 25 ? "warn" : "down";
          const subTag = e.subStatus.includes("暂停") ? "danger" : "warn";
          const chgCls = e.changePct > 0 ? "up" : e.changePct < 0 ? "down" : "dim";
          return `<tr class="selectable ${active}" data-code="${e.code}">
            <td><strong class="mono">${e.code}</strong> <span style="margin-left:6px;font-weight:600;">${e.shortName}</span><div class="dim" style="font-size:11.5px;">${e.benchmark} · 成交 ${e.volumeText}</div></td>
            <td class="num"><strong>${e.price.toFixed(3)}</strong><div class="${chgCls}" style="font-size:11.5px;">${fmtChg(e.changePct)}</div></td>
            <td class="num">${e.dynamicFairValue.toFixed(4)}<div class="dim" style="font-size:11.5px;">净值 ${e.nav.toFixed(3)}</div></td>
            <td class="num"><strong class="up">+${e.dynamicPremium.toFixed(2)}%</strong><div class="dim" style="font-size:11.5px;">1年 ${e.pct120d}%分位</div></td>
            <td class="num muted">+${e.officialPremium.toFixed(2)}%</td>
            <td class="num"><strong class="${kCls}">${e.kill5d.probPct}%</strong><div class="dim" style="font-size:11.5px;">样本 ${e.kill5d.samples}</div></td>
            <td class="num up">${e.forecast.openRange}</td>
            <td class="num up">${e.forecast.closeRange}<div class="down" style="font-size:11.5px;">${e.forecast.closeDelta}</div></td>
            <td class="num">${e.forecast.intraday10.price}<div class="up" style="font-size:11.5px;">${e.forecast.intraday10.pct}</div></td>
            <td><span class="dot-tag ${subTag}">${e.subStatus}</span></td>
          </tr>`;
        }).join("");

        tbody.querySelectorAll("tr[data-code]").forEach(tr => {
          tr.onclick = () => selectEtf(tr.dataset.code);
        });
      }

      function renderInspector() {
        const e = D.etfs.find(x => x.code === code) || D.etfs[0];
        const k = e.kill5d;
        const t = e.transmission;
        const kCls = k.probPct >= 40 ? "up" : k.probPct >= 25 ? "warn" : "down";

        document.getElementById("inspKillTitle").textContent = `5 日杀溢价评估 · ${e.code} ${e.shortName}`;
        document.getElementById("inspKillBody").innerHTML = `
          <div class="kv-row tnum">
            <div>
              <div class="kv-lbl">5 日杀溢价 ≥2pp 概率</div>
              <div class="kv-val ${kCls}">${k.probPct}%</div>
              <div class="kv-sub">${k.ci80} · 样本 ${k.samples}</div>
            </div>
            <div>
              <div class="kv-lbl">实时溢价 / 5日变动</div>
              <div class="kv-val up">+${e.dynamicPremium.toFixed(2)}%</div>
              <div class="kv-sub ${e.chg5dPremium >= 0 ? 'up' : 'down'}">近 5 日 ${e.chg5dPremium >= 0 ? '+' : ''}${e.chg5dPremium.toFixed(2)}pp</div>
            </div>
            <div>
              <div class="kv-lbl">若杀 2.5pp / 3.5pp 冲击</div>
              <div class="kv-val down">${k.pressure25}</div>
              <div class="kv-sub">3.5pp 对应 ${k.pressure35}</div>
            </div>
          </div>

          <div class="tnum">
            ${k.levels.map(lv => `
              <div class="level-bar-row">
                <span class="muted">${lv.label}</span>
                <div class="bar-bg"><div class="bar-fg ${lv.dir}" style="width:${Math.max(lv.pct, 2)}%"></div></div>
                <strong style="text-align:right;">${lv.pct.toFixed(1)}%</strong>
              </div>
            `).join("")}
          </div>

          <div class="mini-5d tnum">
            ${k.strip5d.map(s => `<div class="mini-5d-cell"><div class="d">${s.date}</div><div class="v">${s.val.toFixed(2)}%</div></div>`).join("")}
          </div>

          <details class="term-details">
            <summary>查看历史回测证据与模型口径详情</summary>
            <p style="margin:8px 0 6px;">相似样本 ${k.proof.samples} 条：回落 ≥2pp ${k.proof.dropGe2}，最大回撤 ${k.proof.maxDD}，最大上冲 ${k.proof.maxSurge}，5 日后中位溢价 ${k.proof.post5dMedian}。</p>
            <p style="margin:0;color:var(--text-3);">${k.proof.gating}</p>
          </details>
        `;

        document.getElementById("inspAttrTitle").textContent = `公允锚点与驱动因子 · ${e.code} ${e.shortName}`;
        document.getElementById("inspAttrBody").innerHTML = `
          <div class="kv-row tnum">
            <div>
              <div class="kv-lbl">${D.isLive ? "实时参考净值 IOPV" : "动态公允估算"}</div>
              <div class="kv-val">¥${e.dynamicFairValue.toFixed(4)}</div>
              <div class="kv-sub">${e.fairValueBand}</div>
            </div>
            <div>
              <div class="kv-lbl">基准传导 (${t.beta})</div>
              <div class="kv-val up">${t.expected}</div>
              <div class="kv-sub">${t.benchmarkDelta} · ${t.futuresDelta}</div>
            </div>
            <div>
              <div class="kv-lbl">${t.attributionDate}</div>
              <div class="kv-val">${t.priceChg}</div>
              <div class="kv-sub">净值 ${t.navChg} + 溢价 ${t.premEffect.split(' ')[0]}</div>
            </div>
          </div>

          <div style="font-size:12.5px;font-weight:600;color:var(--text);margin-bottom:4px;">Why Now · 核心驱动与缓冲</div>
          <ul class="driver-ul">
            ${k.drivers.map(dr => {
              const cls = dr.tone === "danger" ? "danger" : dr.tone === "good" ? "good" : "neutral";
              return `<li><span class="dot-tag ${cls}">${dr.tag}</span><span>${dr.text}</span></li>`;
            }).join("")}
          </ul>

          <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);font-size:12.5px;color:var(--text-2);">
            <div><strong class="up">触发杀溢价：</strong>${D.sharedRules.trigger}</div>
            <div style="margin-top:4px;"><strong class="down">溢价缓冲项：</strong>${D.sharedRules.mitigation}</div>
          </div>
        `;
      }

      function renderDock() {
        const body = document.getElementById("dockBody");
        const rangeSeg = document.getElementById("rangeSeg");
        rangeSeg.style.display = pane.startsWith("chart-") && pane !== "chart-flow" ? "inline-flex" : "none";

        if (pane === "chart-prem" || pane === "chart-ret") {
          const isPrem = pane === "chart-prem";
          const slice = window.getChartSlice(isPrem ? "premium" : "return", range);
          const list = [
            { key: "513100", label: "513100 国泰纳指", color: "#3b82f6", values: slice.series["513100"] },
            { key: "513300", label: "513300 华夏纳指", color: "#12b76a", values: slice.series["513300"] },
            { key: "159509", label: "159509 纳指科技", color: "#f79009", values: slice.series["159509"] }
          ];
          if (!isPrem && showQqq && slice.series["QQQ"]) {
            list.push({ key: "QQQ", label: "QQQ 基准", color: "#9ca3af", values: slice.series["QQQ"], dashed: true });
          }
          body.innerHTML = `
            <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:10px;font-size:12px;color:var(--text-2);">
              ${list.map(s => `<span style="display:inline-flex;align-items:center;gap:6px;"><i style="width:10px;height:2.5px;background:${s.color};display:inline-block;"></i>${s.label}</span>`).join("")}
              <span class="dim tnum" style="margin-left:auto;">${range} · ${slice.dates.length} 交易日</span>
            </div>
            <div id="termChart"></div>
          `;
          window.SiteChart.line(document.getElementById("termChart"), { dates: slice.dates, fullDates: slice.fullDates, seriesList: list, showPlus: true, zeroLine: !isPrem });
        } else if (pane === "chart-flow") {
          body.innerHTML = `<div class="chart-empty"><strong>暂无足够历史申赎资金流数据</strong><span>当前标的申赎受限且交易所 PCF 净申赎明细未公开，已收敛为空状态。</span></div>`;
        } else if (pane === "factors") {
          const e = D.etfs.find(x => x.code === code) || D.etfs[0];
          body.innerHTML = `
            <div style="font-size:12.5px;color:var(--text-2);margin-bottom:12px;">当前展示 <strong style="color:var(--text);">${e.code} ${e.shortName}</strong> 条件统计（${e.research.oosAcc}；点击上方总表行切换标的）</div>
            <div class="factor-grid">
              ${e.research.factors.map(f => `
                <div class="factor-panel">
                  <h4>${f.name}</h4>
                  <table class="tnum">
                    <thead><tr><th>条件分桶</th><th>样本</th><th>次日Δ</th><th>3日Δ</th><th>5日Δ</th></tr></thead>
                    <tbody>
                      ${f.rows.map(r => `<tr class="${r[0].includes('当前') ? 'curr-bucket' : ''}"><td><strong>${r[0]}</strong></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td></tr>`).join("")}
                    </tbody>
                  </table>
                </div>
              `).join("")}
            </div>
          `;
        } else if (pane === "intraday") {
          body.innerHTML = window.renderIntradayForecastSvg({ dark: true }) + `
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-top:12px;">
              ${D.etfs.map(e => `<div style="border:1px solid var(--border);border-radius:6px;padding:10px 12px;font-size:12px;">
                <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><strong>${e.code} ${e.shortName}</strong><span class="warn">${e.forecast.verdict}</span></div>
                <div class="muted">${e.forecast.rationale}</div>
              </div>`).join("")}
            </div>`;
        } else if (pane === "switch") {
          const sw = D.switching;
          const spread = window.getLiveSpreadNum();
          body.innerHTML = `
            <div class="kv-row tnum">
              <div><div class="kv-lbl">同基准可切换对</div><div class="kv-val" style="font-size:18px;">${sw.pair.split("（")[0]}</div><div class="kv-sub">${sw.highPrem} vs ${sw.lowPrem} · 溢价差 ${sw.spread}</div></div>
              <div><div class="kv-lbl">双边佣金+滑点 (%)</div><input id="v2FeeInput" type="number" step="0.02" min="0" max="2" value="0.10" style="margin-top:4px;width:86px;padding:4px 8px;border-radius:5px;border:1px solid var(--border-strong);background:var(--canvas);color:#fff;font-family:var(--font-mono);font-size:14px;" /><div class="kv-sub">${sw.roundTripCost}</div></div>
              <div><div class="kv-lbl">扣成本净溢价优势</div><div id="v2NetEdge" class="kv-val down">${sw.netAdvantage}</div><div class="kv-sub">实时溢价差 ${spread.toFixed(2)}pp</div></div>
            </div>
            <div style="margin-bottom:12px;">${window.renderRollingStatsHtml({ border: "rgba(255,255,255,0.08)", muted: "#a5adbd", up: "#f04438", down: "#12b76a" })}</div>
            <div style="font-size:12.5px;color:var(--warn);">${sw.warning}</div>
          `;
          document.getElementById("v2FeeInput").oninput = function () {
            const v = parseFloat(this.value);
            const s = window.getLiveSpreadNum();
            const net = Number.isFinite(v) ? (s - v) : (s - 0.10);
            const el = document.getElementById("v2NetEdge");
            el.textContent = (net >= 0 ? "+" : "") + net.toFixed(2) + "pp";
            el.className = "kv-val " + (net >= 0 ? "down" : "up");
          };
        } else if (pane === "glossary") {
          body.innerHTML = `
            <div class="tbl-scroll" style="margin-bottom:14px;">
              <table class="term-table tnum" style="min-width:740px;">
                <thead><tr><th>标的</th><th class="num">现价 / 净值</th><th class="num">成交额 / 20日均</th><th class="num">换手 / 量比</th><th>申购状态</th><th>赎回 / 近30日受限</th></tr></thead>
                <tbody>
                  ${D.etfs.map(e => `<tr>
                    <td><strong class="mono">${e.code}</strong> ${e.name}</td>
                    <td class="num">¥${e.price.toFixed(3)} / ¥${e.nav.toFixed(3)}</td>
                    <td class="num">${e.volumeText} / ${e.avgVolume20dText || "--"}</td>
                    <td class="num">${e.turnoverRate} / ${e.volRatio}</td>
                    <td><span class="dot-tag ${e.subStatus.includes('暂停')?'danger':'warn'}">${e.subStatus}</span></td>
                    <td class="muted">${e.redeemStatus} · 受限 ${e.suspend30d} 天</td>
                  </tr>`).join("")}
                </tbody>
              </table>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;font-size:12.5px;">
              ${D.glossary.map(g => `<div style="border:1px solid var(--border);border-radius:6px;padding:10px 12px;"><strong>${g.title}</strong><div class="muted" style="margin-top:4px;">${g.body}</div></div>`).join("")}
            </div>
          `;
        } else if (pane === "review") {
          body.innerHTML = `
            <div style="font-size:12.5px;color:var(--text-2);margin-bottom:10px;">${D.isLive ? "实时 5日 / 20日收益与盘中量价明细（来源：/data/public_etf.json）" : "2026-12-16 实盘复盘快照"}</div>
            <div class="tbl-scroll">
              <table class="term-table tnum" style="min-width:600px;">
                <thead><tr><th>标的</th><th>5日 / 20日走势</th><th class="num">今开 / 现价</th><th class="num">成交 / 快照</th><th class="num">量比 / 误差</th><th>状态</th></tr></thead>
                <tbody>
                  ${D.etfs.map(e => `<tr>
                    <td><strong class="mono">${e.code}</strong> ${e.shortName}</td>
                    <td class="muted">${e.review1216.oldRule} (${e.review1216.dir5d})</td>
                    <td class="num">${e.review1216.actualOpen} / ${e.review1216.actualClose}</td>
                    <td class="num">${e.review1216.liveSnap}</td>
                    <td class="num">${e.review1216.errPp}</td>
                    <td><span class="dot-tag ${e.review1216.rangeOk ? 'good' : 'warn'}">${D.isLive ? e.forecast.verdict : (e.review1216.rangeOk ? '方向+区间命中' : '方向命中·区间略偏')}</span></td>
                  </tr>`).join("")}
                </tbody>
              </table>
            </div>
          `;
        }
      }

      function renderAll() {
        D = window.ETF_DATA;
        renderHeaderAndL1();
        renderMaster();
        renderInspector();
        renderDock();
      }

      function selectEtf(c) {
        code = c;
        document.querySelectorAll("#inspSwitch button").forEach(b => b.classList.toggle("active", b.dataset.code === c));
        renderMaster();
        renderInspector();
        if (pane === "factors") renderDock();
      }

      document.querySelectorAll("#inspSwitch button").forEach(b => b.onclick = () => selectEtf(b.dataset.code));
      document.querySelectorAll("#dockTabs button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#dockTabs button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          pane = b.dataset.pane;
          renderDock();
        };
      });
      document.querySelectorAll("#rangeSeg button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#rangeSeg button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          range = b.dataset.range;
          renderDock();
        };
      });
      document.getElementById("qqqToggleBtn").onclick = function () {
        showQqq = !showQqq;
        this.textContent = "QQQ 叠加: " + (showQqq ? "开" : "关");
        if (pane === "chart-ret") renderDock();
        else toast("QQQ 基准线已" + (showQqq ? "开启" : "关闭") + "（切到「归一化涨跌」可见）");
      };
      document.getElementById("refreshBtn").onclick = async () => {
        const btn = document.getElementById("refreshBtn");
        btn.disabled = true;
        const res = await window.loadLiveEtfData("live");
        btn.disabled = false;
        window.flashRefresh(document.querySelector(".desk"));
        toast(res.ok ? `已拉取实时数据：${res.updatedAt}` : `实时接口不可达，已保持快照`);
      };
      window.bindModuleDropdown(document.getElementById("moreNavBtn"), { dark: true });
      window.addEventListener("resize", () => { if (pane.startsWith("chart-")) renderDock(); });
      window.onEtfDataUpdated(renderAll);

      renderAll();
      window.loadLiveEtfData("live");
    })();
  