    (function () {
      let D = window.ETF_DATA;
      let code = "513100";
      let fMode = "today";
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

      function renderHeroAndChrome() {
        document.getElementById("v4BrandMeta").textContent = `${D.isBundledOffline ? "离线内置" : (D.isLive ? "LIVE 实时" : "静态快照")} ${D.meta.date} ${D.meta.updatedAt} · 513100 / 513300 / 159509`;
        document.getElementById("v4ForecastBadge").textContent = D.isLive ? `实时腾讯 IOPV · ${D.meta.updatedAt}` : `快照 · 昨日复盘 3/3 命中`;

        const v = D.verdict;
        const ps = D.pinnedStrategy;
        const sw = D.switching;
        const e1 = D.etfs[0], e2 = D.etfs[1], e3 = D.etfs[2];
        const avgPct = Math.round(((e1.pct120d + e2.pct120d + e3.pct120d) / 3));
        const spreadPct = Math.min(95, Math.max(15, window.getLiveSpreadNum() * 25));

        document.getElementById("sec-now").innerHTML = `
          <div class="decision-ribbon">
            <span class="ribbon-left">NOW · ${D.meta.date} · 场内纳指 QDII 溢价与配置决策</span>
            <span class="official-chip"><i class="official-dot" style="background:${D.isLive ? '#18b87c' : '#111510'}"></i>${D.isBundledOffline ? '离线内置实盘数据' : (D.isLive ? 'LIVE 实时服务端' : '静态快照')} · ${D.meta.updatedAt}</span>
          </div>
          <div class="decision-main">
            <div>
              <div class="kicker-en">WHAT TO DO NOW</div>
              <span class="action-state">${v.title} · 得分 ${v.score} / ${v.maxScore}</span>
              <h1 class="action-title">${v.title.split("·")[0].trim()}</h1>
              <p class="action-copy">${v.summary} 同基准持仓可优先评估 <strong>${sw.pair.split("（")[0]} 净切换优势 ${sw.netAdvantage}</strong>。</p>
            </div>
            <div class="target-block">
              <div class="target-lbl">${ps.badge} · ${ps.resonance}</div>
              <div class="target-val">${ps.action}</div>
              <div class="num" style="font-size:15px;color:var(--blue);margin-bottom:6px;">${ps.allocation}</div>
              <div class="target-sub">${ps.signals.map(s => `${s.label} ${s.value}`).join(" · ")}（${ps.date}）</div>
            </div>
          </div>
          <div class="condition-grid">
            <div class="cond-cell">
              <div class="cond-top">
                <span class="cond-name">溢价水位 · 三标的实时溢价 / 1年分位</span>
                <span class="cond-status c-up">${v.dimensions[0] ? v.dimensions[0].status : '高溢价警戒'}</span>
              </div>
              <div class="cond-val num c-up">${e1.dynamicPremium.toFixed(2)}% / ${e2.dynamicPremium.toFixed(2)}% / ${e3.dynamicPremium.toFixed(2)}%</div>
              <div class="cond-note">${e1.code} ${e1.pct120d}%分位 · ${e2.code} ${e2.pct120d}%分位 · ${e3.code} ${e3.pct120d}%分位。</div>
              <div class="bullet">
                <div class="bullet-fill" style="width:${Math.min(100, avgPct)}%;background:var(--ink);"></div>
                <div class="bullet-tick" style="left:60%;" title="警戒线"></div>
              </div>
            </div>
            <div class="cond-cell">
              <div class="cond-top">
                <span class="cond-name">套利与切换雷达 · 一级通道 / 同基准溢价差</span>
                <span class="cond-status c-down">切换空间 ${sw.netAdvantage}</span>
              </div>
              <div class="cond-val num">${v.dimensions[1] ? v.dimensions[1].value : `${e1.subStatus}`}</div>
              <div class="cond-note">${sw.pair.split("（")[0]}（${sw.highPrem} vs ${sw.lowPrem}）扣除摩擦成本后净优势 ${sw.netAdvantage}。</div>
              <div class="bullet">
                <div class="bullet-fill" style="width:${spreadPct}%;background:#087a52;"></div>
                <div class="bullet-tick" style="left:20%;" title="盈亏平衡"></div>
              </div>
            </div>
          </div>
          <div class="execution-strip">
            <div class="exec-col">
              <div class="exec-k">US BENCHMARK · QQQ</div>
              <div class="exec-v num">${D.meta.qqq.value} <span class="pos">${D.meta.qqq.change}</span></div>
              <div class="exec-s">近 20 日 ${D.meta.qqq.return20d} · ${v.dimensions[3] ? v.dimensions[3].sub : ''}</div>
            </div>
            <div class="exec-col">
              <div class="exec-k">${D.isLive ? 'VOLATILITY · VIX / CNN' : 'US FUTURES · NQ=F'}</div>
              <div class="exec-v num">${D.meta.nqFutures.value} <span class="pos">${D.meta.nqFutures.change}</span></div>
              <div class="exec-s">${D.isLive ? `M5+ 正式信号：${ps.allocation}` : `较隔夜预期 ${D.meta.nqFutures.vsOvernight}`}</div>
            </div>
            <div class="exec-col">
              <div class="exec-k">FX &amp; DATA SOURCE · USD/CNY</div>
              <div class="exec-v num">${D.meta.usdCny.value} <span class="pos">${D.meta.usdCny.change}</span></div>
              <div class="exec-s">${D.isLive ? '实时腾讯 IOPV + 天天基金 F10 + Longbridge QQQ' : '离线快照模式（点击右上刷新拉取实时）'}</div>
            </div>
          </div>
        `;

        document.getElementById("v4SwitchPair").textContent = `同源切换成本测算（${sw.pair.split("（")[0]}）：`;
        document.getElementById("v4SpreadVal").textContent = sw.spread;
        document.getElementById("v4SwitchWarn").textContent = sw.warning;
        updateV4Fee();

        document.getElementById("v4IntradayBox").innerHTML = window.renderIntradayForecastSvg({ dark: false });
        document.getElementById("v4RollingStats").innerHTML = window.renderRollingStatsHtml({ border: "#d5dbd1", muted: "#687168", up: "#d9434f", down: "#087a52" });
        document.getElementById("v4FullVolTable").innerHTML = `<table class="ledger-table">
          <thead><tr><th>交投申赎明细（全表）</th><th class="r">现价 / 净值</th><th class="r">成交额 / 20日均</th><th class="r">换手 / 量比</th><th>申购状态</th><th>赎回 / 近30日受限</th></tr></thead>
          <tbody>${D.etfs.map(e => `<tr>
            <td><strong>${e.name}</strong> <span class="num c-muted">${e.code}</span></td>
            <td class="r num">¥${e.price.toFixed(3)} / ¥${e.nav.toFixed(3)}</td>
            <td class="r num">${e.volumeText} / ${e.avgVolume20dText || "--"}</td>
            <td class="r num">${e.turnoverRate} / ${e.volRatio}</td>
            <td><strong class="${e.subStatus.includes('暂停')?'c-up':'c-orange'}">${e.subStatus}</strong></td>
            <td class="c-muted">${e.redeemStatus} · 受限 ${e.suspend30d} 天</td>
          </tr>`).join("")}</tbody>
        </table>`;
      }

      function renderProofStrip() {
        const accentMap = { "513100": "#1d67b5", "513300": "#087a52", "159509": "#d9434f" };
        document.getElementById("v4ProofStrip").innerHTML = D.etfs.map(e => `
          <div class="proof-cell ${e.code === code ? 'selected' : ''}" data-code="${e.code}">
            <div class="proof-top">
              <span class="proof-name">${e.shortName}</span>
              <span class="proof-code">${e.code} · ${e.subStatus}</span>
            </div>
            <div class="proof-big num" style="color:${accentMap[e.code]};">+${e.dynamicPremium.toFixed(2)}%</div>
            <div class="proof-meta">
              <span>现价 ¥${e.price.toFixed(3)} (${fmtChg(e.changePct)}) · IOPV ¥${e.dynamicFairValue.toFixed(3)}</span>
              <span class="num" style="color:${e.kill5d.probPct >= 40 ? 'var(--red)' : 'var(--ink)'};">杀溢价 ${e.kill5d.probPct}%</span>
            </div>
          </div>
        `).join("");

        document.querySelectorAll("#v4ProofStrip .proof-cell").forEach(el => {
          el.onclick = () => selectEtf(el.dataset.code);
        });
      }

      function renderForecast() {
        const wrap = document.getElementById("v4ForecastTable");
        if (fMode === "today") {
          wrap.innerHTML = `<table class="ledger-table">
            <thead>
              <tr>
                <th>标的 / 基准</th>
                <th class="r">现价 / 涨跌</th>
                <th class="r">IOPV / 净值</th>
                <th class="r">1年分位</th>
                <th class="r">${D.isLive ? '今开 / 昨收' : '开盘预判'}</th>
                <th class="r">${D.isLive ? '日内振幅区间' : '收盘预判'}</th>
                <th class="r">${D.isLive ? '成交 / 量比' : '10:00 预测点'}</th>
                <th>风控定调</th>
              </tr>
            </thead>
            <tbody>
              ${D.etfs.map(e => `<tr class="${e.code === code ? 'hi' : ''}" style="cursor:pointer;" data-code="${e.code}">
                <td><strong>${e.shortName}</strong> <span class="num c-muted">${e.code}</span></td>
                <td class="r num">¥${e.price.toFixed(3)} <span class="${e.changePct >= 0 ? 'c-up' : 'c-down'}">${fmtChg(e.changePct)}</span></td>
                <td class="r num">¥${e.dynamicFairValue.toFixed(4)} <span class="c-muted">/ ${e.nav.toFixed(3)}</span></td>
                <td class="r num">${e.pct120d}%</td>
                <td class="r num heat-up">${e.forecast.openRange}</td>
                <td class="r num">${e.forecast.closeRange} <span class="c-down">(${e.forecast.closeDelta})</span></td>
                <td class="r num">${D.isLive ? `${e.volumeText} <span class="c-muted">${e.volRatio}</span>` : `¥${e.forecast.intraday10.price} <span class="c-up">${e.forecast.intraday10.pct}</span>`}</td>
                <td>${e.forecast.verdict}</td>
              </tr>`).join("")}
            </tbody>
          </table>`;
          wrap.querySelectorAll("tr[data-code]").forEach(r => r.onclick = () => selectEtf(r.dataset.code));
        } else {
          wrap.innerHTML = `<table class="ledger-table">
            <thead>
              <tr><th>标的</th><th>5日 / 20日走势</th><th class="r">今开 / 现价</th><th class="r">成交 / 快照</th><th class="r">量比 / 误差</th><th>状态</th></tr>
            </thead>
            <tbody>
              ${D.etfs.map(e => `<tr>
                <td><strong>${e.shortName}</strong> <span class="num c-muted">${e.code}</span></td>
                <td>${e.review1216.oldRule} (${e.review1216.dir5d})</td>
                <td class="r num">${e.review1216.actualOpen} / ${e.review1216.actualClose}</td>
                <td class="r num">${e.review1216.liveSnap}</td>
                <td class="r num">${e.review1216.errPp}</td>
                <td><strong class="${e.review1216.rangeOk ? 'c-down' : 'c-orange'}">${D.isLive ? e.forecast.verdict : (e.review1216.rangeOk ? '方向+区间双命中' : '方向命中·区间略偏')}</strong></td>
              </tr>`).join("")}
            </tbody>
          </table>`;
        }
      }

      function renderDeep() {
        const e = D.etfs.find(x => x.code === code) || D.etfs[0];
        const k = e.kill5d;
        const t = e.transmission;

        document.getElementById("v4KillTitle").textContent = `5 日杀溢价评估 · ${e.code} ${e.shortName}`;
        document.getElementById("v4RuleTitle").textContent = `历史条件统计与风控规则 · ${e.code} ${e.shortName}`;

        document.getElementById("v4KillSplit").innerHTML = `
          <div class="ls-pane">
            <div style="display:flex;justify-content:space-between;align-items:baseline;">
              <span class="kicker-en">5D COMPRESSION PROBABILITY</span>
              <span class="num c-muted" style="font-size:12px;">样本 ${k.samples} · ${k.ci80}</span>
            </div>
            <div class="num" style="font-size:42px;line-height:1.05;margin:6px 0;color:${k.probPct >= 40 ? 'var(--red)' : k.probPct >= 25 ? 'var(--orange)' : 'var(--green)'};">${k.probPct}%</div>
            <div style="font-size:12.5px;color:var(--ink-soft);font-weight:600;">${k.modelNote}</div>

            <div class="rolling-facts">
              <div class="rf-cell"><div class="rf-k">当前实时溢价</div><div class="rf-v num c-up">+${e.dynamicPremium.toFixed(2)}%</div></div>
              <div class="rf-cell"><div class="rf-k">近 5 日溢价变动</div><div class="rf-v num ${e.chg5dPremium >= 0 ? 'c-up' : 'c-down'}">${e.chg5dPremium >= 0 ? '+' : ''}${e.chg5dPremium.toFixed(2)}pp</div></div>
              <div class="rf-cell"><div class="rf-k">若杀 2.5pp 价格冲击</div><div class="rf-v num c-down">${k.pressure25}</div></div>
              <div class="rf-cell"><div class="rf-k">5 日后历史中位溢价</div><div class="rf-v num">${k.proof.post5dMedian.split('（')[0]}</div></div>
            </div>
          </div>

          <div class="ls-pane">
            <div class="kicker-en" style="margin-bottom:10px;">PROBABILITY TO LEVELS · 未来 5 日触及档位</div>
            ${k.levels.map(lv => `
              <div class="lv-row">
                <span>${lv.label}</span>
                <div class="lv-bar"><div class="lv-fill ${lv.dir}" style="width:${Math.max(lv.pct, 2)}%"></div></div>
                <span class="num" style="text-align:right;">${lv.pct.toFixed(1)}%</span>
              </div>
            `).join("")}

            <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line);font-size:12.5px;">
              <div class="kicker-en" style="margin-bottom:6px;">WHY NOW · 驱动因子</div>
              ${k.drivers.map(dr => `<div style="margin-bottom:5px;font-weight:600;"><strong class="${dr.tone === 'danger' ? 'c-up' : dr.tone === 'good' ? 'c-down' : 'c-blue'}">[${dr.tag}]</strong> ${dr.text}</div>`).join("")}
            </div>
          </div>
        `;

        document.getElementById("v4BrokerPanel").innerHTML = `
          <div class="bp-head">
            <div>
              <span style="font-family:var(--number);font-size:10.5px;font-weight:900;color:var(--ink);letter-spacing:0.08em;">FAIR VALUE &amp; ATTRIBUTION · 实时公允与收益归因</span>
              <span style="margin-left:10px;font-size:12px;color:var(--muted);">${e.code} ${e.shortName} · ${t.benchmarkSource}</span>
            </div>
            <span style="font-size:12px;color:var(--green);font-weight:800;">${t.beta}</span>
          </div>
          <div class="bp-grid">
            <div><div class="bp-k">${D.isLive ? '实时参考净值 IOPV' : '动态公允估算'}</div><div class="bp-v num">¥${e.dynamicFairValue.toFixed(4)}</div><div class="bp-s">${e.fairValueBand}</div></div>
            <div><div class="bp-k">基准收益与溢价贡献</div><div class="bp-v num" style="color:var(--red);">${t.expected}</div><div class="bp-s">${t.benchmarkDelta} · ${t.futuresDelta}</div></div>
            <div><div class="bp-k">${t.attributionDate}</div><div class="bp-v num">${t.priceChg}</div><div class="bp-s">净值 ${t.navChg} + 溢价 ${t.premEffect.split(' ')[0]}</div></div>
            <div><div class="bp-k">历史类比最大回撤</div><div class="bp-v num" style="color:var(--green);">${k.proof.maxDD.split(' / ')[0]}</div><div class="bp-s">${k.proof.maxDD.split(' / ')[1] || ''}</div></div>
          </div>
        `;

        document.getElementById("v4FactorGrid").innerHTML = e.research.factors.map(f => `
          <div class="rule-cell">
            <h4>${f.name}</h4>
            <table class="ledger-table" style="min-width:0;font-size:12px;">
              <thead><tr><th>分桶</th><th class="r">样本</th><th class="r">次日Δ</th><th class="r">3日Δ</th><th class="r">5日Δ</th></tr></thead>
              <tbody>
                ${f.rows.map(r => `<tr class="${r[0].includes('当前') ? 'hi' : ''}"><td><strong>${r[0]}</strong></td><td class="r num">${r[1]}</td><td class="r num">${r[2]}</td><td class="r num">${r[3]}</td><td class="r num">${r[4]}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        `).join("");

        document.getElementById("v4RuleFooter").innerHTML = `
          <div><strong>触发杀溢价条件：</strong>${D.sharedRules.trigger}</div>
          <div style="margin-top:4px;"><strong>溢价缓冲条件：</strong>${D.sharedRules.mitigation} ｜ <strong>数据口径：</strong>${k.proof.gating}</div>
        `;
      }

      function renderChart() {
        const box = document.getElementById("v4ChartBox");
        const legend = document.getElementById("v4ChartLegend");
        if (cType === "flow") {
          box.innerHTML = `<div class="chart-empty"><strong>暂无足够历史申赎资金流数据</strong><span>交易所未公开单日 PCF 净申赎明细。</span></div>`;
          legend.innerHTML = `<span>净申赎资金流（亿元） · 空状态收敛</span>`;
          return;
        }
        const isPrem = cType === "premium";
        const slice = window.getChartSlice(isPrem ? "premium" : "return", cRange);
        const list = [
          { key: "513100", label: "513100 国泰纳指", color: "#1d67b5", values: slice.series["513100"] },
          { key: "513300", label: "513300 华夏纳指", color: "#087a52", values: slice.series["513300"] },
          { key: "159509", label: "159509 纳指科技", color: "#d9434f", values: slice.series["159509"] }
        ];
        if (!isPrem && slice.series["QQQ"]) list.push({ key: "QQQ", label: "QQQ 基准(虚线)", color: "#111510", values: slice.series["QQQ"], dashed: true });
        window.SiteChart.line(box, { dates: slice.dates, fullDates: slice.fullDates, seriesList: list, showPlus: true, zeroLine: !isPrem });
        legend.innerHTML = list.map(s => `<span style="display:inline-flex;align-items:center;gap:6px;"><i style="width:14px;height:3px;background:${s.color};display:inline-block;"></i>${s.label}</span>`).join("") +
          `<span class="c-muted num" style="margin-left:auto;">${cRange} · ${slice.dates.length} 交易日</span>`;
      }

      function updateV4Fee() {
        const v = parseFloat(document.getElementById("v4FeeInput").value);
        const s = window.getLiveSpreadNum();
        const net = Number.isFinite(v) ? (s - v) : (s - 0.10);
        const el = document.getElementById("v4NetEdge");
        el.textContent = (net >= 0 ? "+" : "") + net.toFixed(2) + "pp";
        el.className = "num " + (net >= 0 ? "c-down" : "c-up");
      }

      function renderAll() {
        D = window.ETF_DATA;
        renderHeroAndChrome();
        renderProofStrip();
        renderForecast();
        renderDeep();
        renderChart();
      }

      function selectEtf(c) {
        code = c;
        document.querySelectorAll("#v4EtfSeg button").forEach(b => b.classList.toggle("active", b.dataset.code === c));
        renderProofStrip();
        renderForecast();
        renderDeep();
      }

      document.querySelectorAll("#v4EtfSeg button").forEach(b => b.onclick = () => selectEtf(b.dataset.code));
      document.querySelectorAll("#v4ForecastSeg button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#v4ForecastSeg button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          fMode = b.dataset.m;
          renderForecast();
        };
      });
      document.querySelectorAll("#v4ChartType button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#v4ChartType button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          cType = b.dataset.t;
          renderChart();
        };
      });
      document.querySelectorAll("#v4ChartRange button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#v4ChartRange button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          cRange = b.dataset.r;
          renderChart();
        };
      });
      document.querySelectorAll("#bottomNav a").forEach(a => {
        a.onclick = () => {
          document.querySelectorAll("#bottomNav a").forEach(x => x.classList.remove("active"));
          a.classList.add("active");
        };
      });
      document.getElementById("btnRefresh").onclick = async () => {
        const btn = document.getElementById("btnRefresh");
        btn.disabled = true;
        const res = await window.loadLiveEtfData("live");
        btn.disabled = false;
        window.flashRefresh(document.querySelector(".wrap"));
        toast(res.ok ? `已拉取实时数据（${res.updatedAt}）` : `实时接口暂不可达，保持静态快照`);
      };
      window.bindModuleDropdown(document.getElementById("v4ModsBtn"), { dark: false });
      document.getElementById("v4FeeInput").addEventListener("input", updateV4Fee);
      window.addEventListener("resize", () => renderChart());
      window.onEtfDataUpdated(renderAll);

      renderAll();
      window.loadLiveEtfData("live");
    })();
  