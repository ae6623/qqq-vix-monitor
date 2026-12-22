    (function () {
      let D = window.ETF_DATA;
      let code = "513100";
      let killMode = "513100";
      let chartType = "premium";
      let chartRange = "6M";
      let showQqq = true;
      const visibleSeries = { "513100": true, "513300": true, "159509": true };
      let apiData = window.__etfApiData || null;

      function esc(v) {
        return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
      }
      function fmtSignedPctV(v) {
        if (v == null || !Number.isFinite(Number(v))) return "—";
        const n = Number(v);
        return (n >= 0 ? "+" : "") + n.toFixed(2) + "%";
      }

      function renderFunnel() {
        const box = document.getElementById("funnelBox");
        if (!box || !D || !D.etfs || !D.etfs.length) return;
        const e = D.etfs.find(x => x.code === code) || D.etfs[0];
        const k = e.kill5d || {};
        const sw = D.switching || {};
        const prem = e.dynamicPremium != null ? Number(e.dynamicPremium) : 0;
        const top = document.getElementById("funnelTop");
        const bot = document.getElementById("funnelBot");
        if (top) top.textContent = `${e.code} ${e.shortName} · 溢价 ${fmtSignedPctV(prem)}（1年 ${e.pct120d}% 分位）`;
        if (bot) bot.textContent = `5日杀溢价 ${k.probPct != null ? k.probPct + '%' : '--'} · 收敛目标 ${k.convergedTo || '--'} · 切换优势 ${sw.netAdvantage || '--'}`;
        const pCls = k.probPct >= 40 ? "#ef4444" : k.probPct >= 25 ? "#f59e0b" : "#22c55e";
        const layers = [
          {
            pts: "14,6 246,6 228,44 32,44", stroke: "#ef4444", fill: "rgba(239,68,68,0.20)",
            label: "① 当前实时溢价 · 历史分位", val: `${fmtSignedPctV(prem)} · 1年 ${e.pct120d}% 分位`, vColor: "#fca5a5",
            tip: `${e.code} 当前实时溢价 ${fmtSignedPctV(prem)}（官方 ${fmtSignedPctV(e.officialPremium)}），近1年 ${e.pct120d}% 分位`,
          },
          {
            pts: "36,50 224,50 206,88 54,88", stroke: "#f59e0b", fill: "rgba(245,158,11,0.18)",
            label: "② 5日杀溢价概率 · 样本命中", val: `${k.probPct != null ? k.probPct + '%' : '--'}${k.samples ? ' · ' + k.samples : ''}`, vColor: pCls,
            tip: `未来5日任一交易日动态溢价下降≥2.5pp 的历史概率 ${k.probPct != null ? k.probPct + '%' : '--'}（样本 ${k.samples || '--'}）`,
          },
          {
            pts: "58,94 202,94 184,132 76,132", stroke: "#22d3ee", fill: "rgba(34,211,238,0.16)",
            label: "③ 压力位 · 收敛目标溢价", val: `压力 ${k.pressure25 || '--'} → ${k.convergedTo || '--'}`, vColor: "#67e8f9",
            tip: `杀 2.5pp 对应股价压力 ${k.pressure25 || '--'}，溢价收敛目标 ${k.convergedTo || '--'}`,
          },
          {
            pts: "80,138 180,138 162,176 98,176", stroke: "#22c55e", fill: "rgba(34,197,94,0.18)",
            label: "④ 扣费切换净优势", val: `${sw.netAdvantage || '--'}`, vColor: "#86efac",
            tip: `同基准切换 ${sw.pair || '--'}：扣费净优势 ${sw.netAdvantage || '--'}，溢价差 ${sw.spread || '--'}`,
          },
        ];
        window.SiteChart.funnel(box, {
          ariaLabel: "溢价收敛漏斗",
          layers,
          note: `${e.code} ${e.shortName} · ${e.subStatus || ''} · 实时口径 ${D.isLive ? 'IOPV' : '快照'}`,
          formatTip: (li) => {
            const l = layers[li];
            if (!l) return "";
            return `<div class="t-title">${esc(l.label)}</div><div>${esc(l.val)}</div><div class="t-note">${esc(l.tip)}</div>`;
          },
        });
      }

      function renderLiveReview(rv) {
        if (!rv) return;
        const rt = rv.realtime || {};
        const items = Array.isArray(rv.items) ? rv.items : [];
        const hitTxt = `${rv.hitCount ?? 0}/${rv.totalCount ?? 0}`;
        const dirTxt = rt.available ? `${rt.dirHitCount ?? 0}/${rt.dirTotalCount ?? 0}` : "—";
        const rangeTxt = rt.available ? `${rt.rangeHitCount ?? 0}/${rt.rangeTotalCount ?? 0}` : "—";
        const maeTxt = rt.available && rt.avgAbsErr != null ? `${Number(rt.avgAbsErr).toFixed(2)}pp` : "—";
        const nr = document.getElementById("nodeReview");
        if (nr) nr.innerHTML = `
          <div class="nc-head"><span class="nc-num">05 · 每日复盘</span><span class="badge b-down">${esc(rv.cnDate || "")} 实时</span></div>
          <div class="nc-name">${esc(rv.cnDate || "")} 实盘校验 · 美股 ${esc(rv.usDate || "")}</div>
          <div class="nc-val tnum c-down">开盘 ${hitTxt} <span style="font-size:11px;color:var(--muted);font-weight:500;">· 实时方向 ${dirTxt}</span></div>
          <div class="nc-sub tnum">实时区间 ${rangeTxt} · MAE ${maeTxt} · 美股 ${fmtSignedPctV(rv.usChgPct)}</div>
        `;
        const title = document.getElementById("fcReviewTitle");
        const badge = document.getElementById("fcReviewBadge");
        const sub = document.getElementById("fcReviewSub");
        if (title) title.textContent = `每日复盘 · ${rv.cnDate || ""} 收盘对比美股 ${rv.usDate || ""}`;
        if (badge) badge.textContent = `开盘 ${hitTxt} · 实时方向 ${dirTxt} · 区间 ${rangeTxt}`;
        if (sub) sub.textContent = `实时预判 MAE ${maeTxt}${rt.capturedAt ? " · 快照 " + String(rt.capturedAt).slice(11, 16) : ""} · 美股 ${rv.usDate || ""} ${fmtSignedPctV(rv.usChgPct)}`;
        const box = document.getElementById("fcReviewBox");
        const thead = box && box.querySelector("thead");
        if (thead) thead.innerHTML = `<tr><th>标的</th><th>预判方向</th><th>实盘 开 / 收盘</th><th>实时预判区间</th><th class="r">命中 / 误差</th></tr>`;
        const tbody = document.getElementById("reviewTbody");
        if (tbody) tbody.innerHTML = items.map((it) => {
          const art = it.realtime || {};
          const fmtP = (v) => (v == null ? "—" : fmtSignedPctV(v));
          const withPrice = (pct, price) => `${fmtP(pct)}${price != null ? `<span class="c-dim" style="font-size:10.5px;"> ¥${Number(price).toFixed(3)}</span>` : ""}`;
          const range = art.predLowPct != null && art.predHighPct != null ? `${fmtP(art.predLowPct)} ~ ${fmtP(art.predHighPct)}` : "—";
          const dirTag = art.dirHit == null ? "" : `<span class="badge ${art.dirHit ? "b-down" : "b-up"}">方向${art.dirHit ? "✓" : "✗"}</span>`;
          const rgTag = art.rangeHit == null ? "" : `<span class="badge ${art.rangeHit ? "b-down" : "b-up"}">区间${art.rangeHit ? "✓" : "✗"}</span>`;
          const errTxt = art.absErr != null ? `${Number(art.absErr).toFixed(2)}pp` : (it.openAbsErr != null ? `${Number(it.openAbsErr).toFixed(2)}pp` : "—");
          return `<tr>
            <td><strong>${esc(it.code)}</strong> ${esc(it.shortName)}</td>
            <td>${esc(it.predDir || "—")}<div class="c-dim" style="font-size:10.5px;">${it.dirHit ? "开盘命中" : "开盘偏离"}</div></td>
            <td>${withPrice(it.actualOpenPct, it.actualOpenPrice)} / ${withPrice(it.actualClosePct, it.actualClosePrice)}</td>
            <td>${range}</td>
            <td class="r">${dirTag}${rgTag}<div class="c-dim" style="font-size:10.5px;">误差 ${errTxt}</div></td>
          </tr>`;
        }).join("") || `<tr><td colspan="5" class="c-dim" style="text-align:center;padding:12px;">暂无复盘明细</td></tr>`;
      }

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

      function renderHudAndStatic() {
        const dot = document.getElementById("feedDot");
        if (dot) dot.style.background = D.isLive ? "#22c55e" : "#f59e0b";
        document.getElementById("feedLabel").textContent = D.isLive
          ? `${D.isBundledOffline ? "BUNDLE · 交付包内置实盘数据 (腾讯 IOPV + 281日)" : "LIVE · 实时服务端 (/data/public_etf.json · 腾讯实时 IOPV)"} · 数据时间 ${D.meta.updatedAt}`
          : `SNAPSHOT · 落雨静态快照模式 (10:30 示范) · 更新 ${D.meta.updatedAt}`;
        document.getElementById("srcSelect").value = D.isLive ? "live" : "snapshot";

        const v = D.verdict;
        const ps = D.pinnedStrategy;
        const sw = D.switching;

        document.getElementById("ctrlKpis").innerHTML = `
          <span>综合得分<strong class="${v.tone === 'danger' ? 'c-up' : 'c-gold'}">${v.score} / ${v.maxScore}</strong></span>
          <span>策略联动<strong class="c-cyan">${ps.resonance}</strong></span>
          <span>同源切换<strong class="c-down">${sw.netAdvantage}</strong></span>
        `;

        // 1. Live Animated Ticker Track
        const cMap = { "513100": "c-cyan", "513300": "c-down", "159509": "c-gold" };
        const tickerItems = [
          `<span class="tk-item"><span class="c-muted">${D.isLive ? "VIX / CNN" : "NQ=F"}</span><strong>${D.meta.nqFutures.value}</strong><span class="c-up">${D.meta.nqFutures.change}</span></span>`,
          `<span class="tk-item"><span class="c-muted">美股 QQQ</span><strong>${D.meta.qqq.value}</strong><span class="c-up">${D.meta.qqq.change}</span></span>`,
          `<span class="tk-item"><span class="c-muted">USD/CNY</span><strong>${D.meta.usdCny.value}</strong><span class="c-up">${D.meta.usdCny.change}</span></span>`,
          ...D.etfs.map(e => `<span class="tk-item"><span class="${cMap[e.code] || 'c-cyan'}">${e.code} ${e.shortName}</span><strong>¥${e.price.toFixed(3)}</strong><span class="${e.changePct >= 0 ? 'c-up' : 'c-down'}">${fmtChg(e.changePct)}</span><span class="c-up">${D.isLive ? 'IOPV溢价' : '动态'} +${e.dynamicPremium.toFixed(2)}% / 官方 +${e.officialPremium.toFixed(2)}%</span></span>`)
        ].join("");
        document.getElementById("tickerTrack").innerHTML = tickerItems + tickerItems;

        // Zone 1 Sphere text + benchStrip
        document.getElementById("sphDate").textContent = `${ps.date} · ${ps.badge}`;
        const mRatio = (ps.resonance || "").match(/(\d+)\s*\/\s*(\d+)/);
        const rA = mRatio ? mRatio[1] : String(Math.abs(v.score));
        const rB = mRatio ? mRatio[2] : String(v.maxScore);
        document.getElementById("sphRatio").innerHTML = `<tspan fill="#f59e0b">${rA}</tspan><tspan fill="#64748b" font-size="22"> / </tspan><tspan fill="#22d3ee">${rB}</tspan>`;
        document.getElementById("sphAction").textContent = ps.action;
        document.getElementById("sphAlloc").textContent = ps.allocation;
        document.getElementById("benchStrip").innerHTML = [
          `<span>QQQ<strong class="c-up">${D.meta.qqq.change}</strong></span>`,
          ...ps.signals.slice(1, 3).map(s => `<span>${s.label.slice(0, 4)}<strong class="c-gold">${s.value}</strong></span>`),
          `<span>FX<strong>${D.meta.usdCny.value}</strong></span>`
        ].join("");

        // Zone 2 Live funnel
        renderFunnel();

        // Zone 3 Constellation nodes
        const numMap = { "513100": "01", "513300": "02", "159509": "03" };
        D.etfs.forEach(e => {
          const el = document.getElementById("node" + e.code);
          if (!el) return;
          el.classList.toggle("active", e.code === code);
          el.innerHTML = `
            <div class="nc-head"><span class="nc-num">${numMap[e.code]} · ${e.code}</span><span class="badge ${e.subStatus.includes('暂停') ? 'b-up' : 'b-gold'}">${e.subStatus}</span></div>
            <div class="nc-name">${e.name} <span class="tnum ${e.changePct >= 0 ? 'c-up' : 'c-down'}" style="font-size:11.5px;margin-left:4px;">¥${e.price.toFixed(3)} (${fmtChg(e.changePct)})</span></div>
            <div class="nc-val tnum c-up">+${e.dynamicPremium.toFixed(2)}% <span style="font-size:11px;color:var(--muted);font-weight:500;">${D.isLive ? '实时IOPV' : '动态'} (官方 +${e.officialPremium.toFixed(2)}%)</span></div>
            <div class="nc-sub tnum">5日杀溢价 ${e.kill5d.probPct}% · 1年 ${e.pct120d}%分位 · 成交 ${e.volumeText}</div>
          `;
        });
        document.getElementById("hubCore").innerHTML = `
          <span style="font-size:11px;color:#fbbf24;font-weight:700;">今日主线</span>
          <strong style="font-size:14px;color:#fff;margin:3px 0 2px;text-align:center;">${v.title.split("·")[0].trim()}</strong>
          <span style="font-size:12px;color:#22d3ee;font-weight:700;">风控 ${v.score} / ${v.maxScore}</span>
          <span style="font-size:10.5px;color:#94a3b8;margin-top:2px;">${D.isBundledOffline ? "离线内置" : (D.isLive ? "LIVE 实盘" : "静态快照")}</span>
        `;
        document.getElementById("nodeSwitch").innerHTML = `
          <div class="nc-head"><span class="nc-num">04 · 同源套利</span><span class="badge b-down">可切换</span></div>
          <div class="nc-name">${sw.pair.split("（")[0]}</div>
          <div class="nc-val tnum c-down">${sw.netAdvantage} <span style="font-size:11px;color:var(--muted);font-weight:500;">扣费净优势</span></div>
          <div class="nc-sub tnum">${sw.highPrem} vs ${sw.lowPrem} · 溢价差 ${sw.spread}</div>
        `;
        if (apiData && apiData.review) {
          renderLiveReview(apiData.review);
        } else {
          document.getElementById("nodeReview").innerHTML = `
            <div class="nc-head"><span class="nc-num">05 · 每日复盘</span><span class="badge b-gold">加载中</span></div>
            <div class="nc-name">${esc(D.meta.date)} 实盘校验</div>
            <div class="nc-val tnum c-gold">-- / -- <span style="font-size:11px;color:var(--muted);font-weight:500;">实时预判</span></div>
            <div class="nc-sub tnum">等待 /api/etf review 数据…</div>
          `;
        }
        document.getElementById("thesisBar").innerHTML = `
          <div><strong class="c-gold">${ps.badge} (${ps.resonance})：</strong>${ps.date} ${ps.signals.map(s => `${s.label} <strong class="${s.tone === 'up' ? 'c-up' : 'c-gold'}">${s.value}</strong>`).join(" + ")} → <strong class="c-cyan">${ps.action}（${ps.allocation}）</strong></div>
          <div><strong class="c-cyan">盘面纪律：</strong>高溢价叠加申赎受限，严防冲高回吐；同基准优先看 <strong>${sw.pair.split("（")[0]}</strong></div>
        `;

        // 2. Verdict
        document.getElementById("verdictBadges").innerHTML = `
          <span class="badge b-gold">${v.title}</span>
          <span class="badge b-up tnum">综合得分 ${v.score} / ${v.maxScore}</span>
        `;
        document.getElementById("verdict4").innerHTML = v.dimensions.map(d => {
          const cls = d.tone === "danger" ? "c-up" : d.tone === "warn" ? "c-gold" : d.tone === "good" ? "c-down" : "";
          const bCls = d.tone === "danger" ? "b-up" : d.tone === "warn" ? "b-gold" : d.tone === "good" ? "b-down" : "b-muted";
          return `<div class="v4-cell">
            <div class="v4-k"><span>${d.label}</span><span class="badge ${bCls}">${d.status}</span></div>
            <div class="v4-v ${cls}">${d.value}</div>
            <div class="v4-s">${d.sub}</div>
          </div>`;
        }).join("");
        document.getElementById("verdictCallout").textContent = v.summary;
        document.getElementById("iopvBadge").textContent = D.isLive ? "实时 IOPV 有效性：3 / 3 只（腾讯财经）" : "实时 IOPV 有效性：0 / 3 只（静态快照）";
        document.getElementById("iopvBadge").className = D.isLive ? "c-down" : "c-gold";

        // 3. Matrix + Intraday + Review
        const e0 = D.etfs[0], e1 = D.etfs[1], e2 = D.etfs[2];
        document.getElementById("fcMainTitle").textContent = D.isLive ? "盘中实时量价 · IOPV 定位与 5日/20日收益复盘" : "今日开盘 / 收盘 / 实时预判 · 09:00–15:00 轨迹 · 昨日复盘";
        document.getElementById("fcMainSub").textContent = D.isLive
          ? `实时直连 /data/public_etf.json（更新 ${D.meta.date} ${D.meta.updatedAt}）· QQQ ${D.meta.qqq.value} (${D.meta.qqq.change}) · USD/CNY ${D.meta.usdCny.value}`
          : `落雨静态快照（10:30:11）· QQQ ${D.meta.qqq.value} (${D.meta.qqq.change}) · 昨日复盘开盘 3/3、实时 3/3 命中`;

        document.getElementById("fcMatrixTableWrap").innerHTML = `
          <table class="hud-tbl tnum">
            <thead>
              <tr>
                <th>维度</th>
                <th>说明 / 口径</th>
                <th class="r">国泰纳指 513100</th>
                <th class="r">华夏纳指 513300</th>
                <th class="r">纳指科技 159509</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><span class="badge b-gold">${D.isLive ? "今开 / 昨收" : "开盘预判 (09:30)"}</span></td>
                <td>${D.isLive ? "腾讯实时开盘价与昨收对比" : "隔夜 QQQ 驱动开盘区间"}</td>
                <td class="r"><strong class="c-up">${e0.forecast.openRange}</strong><div class="c-dim" style="font-size:11px;">${e0.forecast.openPremium}</div></td>
                <td class="r"><strong class="c-up">${e1.forecast.openRange}</strong><div class="c-dim" style="font-size:11px;">${e1.forecast.openPremium}</div></td>
                <td class="r"><strong class="c-up">${e2.forecast.openRange}</strong><div class="c-dim" style="font-size:11px;">${e2.forecast.openPremium}</div></td>
              </tr>
              <tr>
                <td><span class="badge b-cyan">${D.isLive ? "日内最高 / 最低" : "收盘预判 (15:00)"}</span></td>
                <td>${D.isLive ? "实时盘中振幅区间" : "高溢价获利盘压制区间"}</td>
                <td class="r"><strong class="c-up">${e0.forecast.closeRange}</strong><div class="c-down" style="font-size:11px;">${e0.forecast.closeDelta} · ${e0.forecast.closePremium}</div></td>
                <td class="r"><strong class="c-up">${e1.forecast.closeRange}</strong><div class="c-down" style="font-size:11px;">${e1.forecast.closeDelta} · ${e1.forecast.closePremium}</div></td>
                <td class="r"><strong class="c-up">${e2.forecast.closeRange}</strong><div class="c-down" style="font-size:11px;">${e2.forecast.closeDelta} · ${e2.forecast.closePremium}</div></td>
              </tr>
              <tr>
                <td><span class="badge b-down">${D.isLive ? "当前实价 / IOPV" : "实时预判 (10:30)"}</span></td>
                <td>${D.isLive ? `实时价差定位（${D.meta.updatedAt}）` : "盘中最新预测区间"}</td>
                <td class="r"><strong class="c-up">${e0.forecast.liveRange}</strong><div class="c-muted" style="font-size:11px;">${e0.forecast.liveDeltaClose}</div></td>
                <td class="r"><strong class="c-up">${e1.forecast.liveRange}</strong><div class="c-muted" style="font-size:11px;">${e1.forecast.liveDeltaClose}</div></td>
                <td class="r"><strong class="c-up">${e2.forecast.liveRange}</strong><div class="c-muted" style="font-size:11px;">${e2.forecast.liveDeltaClose}</div></td>
              </tr>
            </tbody>
          </table>
        `;

        document.getElementById("perEtfForecastCards").innerHTML = D.etfs.map(e => `
          <div class="sub-panel tnum">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <strong>${e.code} ${e.shortName}</strong>
              <span class="badge b-gold">${e.forecast.verdict}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px;gap:6px;flex-wrap:wrap;">
              <span>${e.forecast.openRange}</span>
              <span class="c-up">溢价 +${e.dynamicPremium.toFixed(2)}%</span>
            </div>
            <div style="font-size:12px;color:var(--muted);line-height:1.55;">${e.forecast.rationale}</div>
          </div>
        `).join("");

        document.getElementById("fcIntradayBox").innerHTML = window.renderIntradayForecastSvg({ dark: true });
        if (!apiData || !apiData.review) {
          document.getElementById("fcReviewTitle").textContent = "每日复盘 · 加载中";
          document.getElementById("fcReviewBadge").textContent = "实时数据";
          document.getElementById("fcReviewSub").textContent = "正在从 /api/etf 获取当日复盘数据…";
          document.getElementById("reviewTbody").innerHTML = `<tr><td colspan="5" class="c-dim" style="text-align:center;padding:14px;">加载实时复盘数据…</td></tr>`;
        }

        // 5. Fair Value & Attribution
        document.getElementById("fvSub").textContent = `三只标的完整拆解：${D.isLive ? "腾讯实时 IOPV" : "动态公允估算"} + 官方净值 + USD/CNY (${D.meta.usdCny.value} · ${D.meta.usdCny.change})`;
        document.getElementById("fvBadge").textContent = D.isLive ? "腾讯实时 IOPV · 5D/20D 归因" : "rolling_60d_cov · 快照";
        document.getElementById("fairValueGrid").innerHTML = D.etfs.map(e => {
          const t = e.transmission;
          return `<div class="sub-panel tnum" style="display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>${e.code} ${e.shortName}</strong>
              <span class="badge ${D.isLive ? 'b-down' : 'b-muted'}">${D.isLive ? '实时 IOPV' : '估算锚'}</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding-bottom:10px;border-bottom:1px solid var(--border);">
              <div><div class="c-dim" style="font-size:11px;">${D.isLive ? '实时 IOPV' : '动态公允'}</div><strong style="font-size:16px;">¥${e.dynamicFairValue.toFixed(4)}</strong><div class="c-dim" style="font-size:10.5px;">${e.fairValueBand}</div></div>
              <div><div class="c-dim" style="font-size:11px;">实时溢价</div><strong class="c-up" style="font-size:16px;">+${e.dynamicPremium.toFixed(2)}%</strong><div class="c-dim" style="font-size:10.5px;">官方 +${e.officialPremium.toFixed(2)}%</div></div>
              <div><div class="c-dim" style="font-size:11px;">官方净值</div><strong style="font-size:16px;">¥${e.nav.toFixed(4)}</strong><div class="c-dim" style="font-size:10.5px;">${e.navDate}</div></div>
            </div>
            <div style="font-size:12px;color:var(--muted);line-height:1.6;">
              <div><strong class="c-cyan">基准与溢价：</strong><strong class="c-up">${t.benchmarkDelta}</strong> · <strong class="c-up">${t.futuresDelta}</strong> · ${t.beta} → <strong class="c-up">${t.expected}</strong></div>
              <div style="margin-top:4px;"><strong class="c-gold">${t.attributionDate}：</strong>价格 <strong>${t.priceChg}</strong> = 净值 ${t.navChg} + 溢价 <strong>${t.premEffect}</strong></div>
              <div style="margin-top:4px;font-size:11px;color:var(--dim);">${t.benchmarkSource} · 汇率 ${t.fxDelta}</div>
            </div>
          </div>`;
        }).join("");

        // 7B. Rolling + Switching
        document.getElementById("v5RollingBox").innerHTML = window.renderRollingStatsHtml({ border: "rgba(148,163,184,0.18)", muted: "#94a3b8", up: "#ef4444", down: "#22c55e" });
        document.getElementById("v5SwitchPairBadge").textContent = `同基准：${sw.pair.split("（")[0]}`;
        document.getElementById("v5SwitchHigh").textContent = "+" + sw.highPrem;
        document.getElementById("v5SwitchLow").textContent = "+" + sw.lowPrem;
        document.getElementById("v5SwitchSpread").textContent = sw.spread;
        document.getElementById("v5SwitchWarn").textContent = "注：" + sw.warning;
        updateFee(document.getElementById("feeInput").value);

        // 8. 8-Column Summary Table + Data Quality + Glossary + Footer
        document.getElementById("v5SummaryNote").textContent = `官方净值 ${e0.navDate} · 实时行情 ${D.meta.updatedAt}`;
        document.getElementById("summary8Body").innerHTML = D.etfs.map(e => `
          <tr class="clickable ${e.code === code ? 'hi' : ''}" data-code="${e.code}">
            <td><strong>${e.name}</strong> <span class="mono c-cyan">${e.code}</span><div class="c-dim" style="font-size:11px;">${e.benchmark}</div></td>
            <td class="r"><strong>¥${e.price.toFixed(3)}</strong><div class="${e.changePct >= 0 ? 'c-up' : 'c-down'}" style="font-size:11px;">${fmtChg(e.changePct)}</div></td>
            <td class="r"><strong class="${D.isLive ? 'c-cyan' : 'c-dim'}">${D.isLive ? '¥' + e.dynamicFairValue.toFixed(4) : 'IOPV 缺失'}</strong><div style="font-size:11.5px;">净值 ¥${e.nav.toFixed(4)}</div></td>
            <td class="r"><strong class="c-up">+${e.dynamicPremium.toFixed(2)}%</strong><div class="c-dim" style="font-size:11px;">官方 +${e.officialPremium.toFixed(2)}%</div></td>
            <td class="r">${e.volumeText}<div class="c-dim" style="font-size:11px;">20日均 ${e.avgVolume20dText || '--'}</div></td>
            <td class="r">${e.turnoverRate}<div class="c-dim" style="font-size:11px;">量比 ${e.volRatio}</div></td>
            <td><span class="badge ${e.subStatus.includes('暂停') ? 'b-up' : 'b-gold'}">${e.subStatus}</span></td>
            <td>${e.redeemStatus}<div class="c-dim" style="font-size:11px;">近30日受限 ${e.suspend30d}天</div></td>
          </tr>
        `).join("");
        document.querySelectorAll("#summary8Body tr[data-code]").forEach(r => r.onclick = () => selectEtf(r.dataset.code));

        document.getElementById("dataQualityBanner").innerHTML = `<strong>数据来源与口径：</strong>${D.dataQualityWarning}`;
        document.getElementById("glossaryCards").innerHTML = D.glossary.map(g => `
          <div class="sub-panel">
            <strong class="c-gold" style="font-size:13px;">${g.title}</strong>
            <p style="margin:6px 0 0;font-size:12px;color:var(--muted);line-height:1.6;">${g.body}</p>
          </div>
        `).join("");
        document.getElementById("v5Footer").textContent = `落雨 · 纳指 ETF 监控大盘（V5 赛博价值完整版） · ${D.isLive ? "实时后端 /data/public_etf.json" : "离线静态快照"} · ${D.meta.date} ${D.meta.updatedAt} · 仅供研究，不构成投资建议`;
      }

      function renderKillCardHtml(e, compact) {
        const k = e.kill5d;
        const pCls = k.probPct >= 40 ? "c-up" : k.probPct >= 25 ? "c-gold" : "c-down";
        if (compact) {
          return `<div class="sub-panel tnum" style="display:flex;flex-direction:column;gap:10px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>${e.code} ${e.shortName}</strong>
              <span class="badge ${e.subStatus.includes('暂停') ? 'b-up' : 'b-gold'}">${e.subStatus}</span>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:baseline;">
              <span class="${pCls}" style="font-size:32px;font-weight:900;line-height:1;">${k.probPct}%</span>
              <span class="c-muted" style="font-size:12px;">样本 ${k.samples}</span>
            </div>
            <div style="font-size:12px;color:var(--muted);">实时溢价 <strong class="c-up">+${e.dynamicPremium.toFixed(2)}%</strong>（1年 ${e.pct120d}%分位）· 杀2.5pp冲击 <strong class="c-down">${k.pressure25}</strong></div>
            <div>
              ${k.levels.map(lv => `
                <div class="lv-bar-row" style="grid-template-columns:138px 1fr 56px;font-size:11.5px;margin-bottom:6px;">
                  <span class="c-muted">${lv.label}</span>
                  <div class="lv-bg"><div class="lv-fg" style="width:${Math.max(lv.pct,2)}%;background:${lv.dir === 'down' ? 'var(--down)' : 'var(--up)'};"></div></div>
                  <strong style="text-align:right;">${lv.pct.toFixed(1)}%</strong>
                </div>
              `).join("")}
            </div>
            <div class="strip-5d">
              ${k.strip5d.map(s => `<div><div class="c-dim" style="font-size:10.5px;">${s.date}</div><strong style="font-size:11.5px;">${s.val.toFixed(1)}%</strong></div>`).join("")}
            </div>
            <div style="font-size:11.5px;color:var(--muted);line-height:1.55;">
              ${k.drivers.slice(0,2).map(dr => `<div><strong class="${dr.tone === 'danger' ? 'c-up' : dr.tone === 'good' ? 'c-down' : 'c-gold'}">[${dr.tag}]</strong> ${dr.text}</div>`).join("")}
            </div>
            <div style="font-size:11px;color:var(--dim);border-top:1px solid var(--border);padding-top:8px;">回测：${k.proof.dropGe2} · 最大回撤 ${k.proof.maxDD}</div>
          </div>`;
        }

        return `
          <div class="grid-2">
            <div class="sub-panel tnum">
              <div class="metric-3">
                <div>
                  <div class="m3-k">5日杀溢价 ≥2pp 概率</div>
                  <div class="m3-v ${pCls}" style="font-size:32px;">${k.probPct}%</div>
                  <div class="m3-s">${k.ci80} · 置信度 ${k.confidence}</div>
                </div>
                <div>
                  <div class="m3-k">实时溢价 / 1年分位</div>
                  <div class="m3-v c-up">+${e.dynamicPremium.toFixed(2)}%</div>
                  <div class="m3-s">${e.pct120d}% 分位 · 近5日 ${e.chg5dPremium >= 0 ? '+' : ''}${e.chg5dPremium.toFixed(2)}pp</div>
                </div>
                <div>
                  <div class="m3-k">若杀 2.5pp / 3.5pp 冲击</div>
                  <div class="m3-v c-down">${k.pressure25}</div>
                  <div class="m3-s">3.5pp 对应 ${k.pressure35} · 收敛至 ${k.convergedTo}</div>
                </div>
              </div>
              <div style="font-size:12px;color:var(--muted);margin-bottom:10px;">${k.modelNote}</div>
              <div style="font-size:12px;font-weight:700;color:var(--text);margin-bottom:8px;">Probability to Levels · 未来 5 日触及各溢价档位</div>
              ${k.levels.map(lv => `
                <div class="lv-bar-row">
                  <span class="c-muted">${lv.label}</span>
                  <div class="lv-bg"><div class="lv-fg" style="width:${Math.max(lv.pct,2)}%;background:${lv.dir === 'down' ? 'var(--down)' : 'var(--up)'};"></div></div>
                  <strong style="text-align:right;">${lv.pct.toFixed(1)}% <span class="c-dim" style="font-weight:400;font-size:11px;">(${lv.count})</span></strong>
                </div>
              `).join("")}
              <div style="font-size:12px;color:var(--muted);margin-top:12px;font-weight:600;">近 5 日溢价轨迹</div>
              <div class="strip-5d">
                ${k.strip5d.map(s => `<div><div class="c-dim" style="font-size:11px;">${s.date}</div><strong style="font-size:12.5px;">${s.val.toFixed(2)}%</strong></div>`).join("")}
              </div>
            </div>

            <div class="sub-panel" style="display:flex;flex-direction:column;gap:12px;">
              <div>
                <strong style="font-size:13.5px;">Why Now · 驱动与缓冲因子</strong>
                <div style="margin-top:8px;display:flex;flex-direction:column;gap:7px;font-size:12.5px;color:#cbd5e1;">
                  ${k.drivers.map(dr => `<div><span class="badge ${dr.tone === 'danger' ? 'b-up' : dr.tone === 'good' ? 'b-down' : 'b-muted'}" style="margin-right:7px;">${dr.tag}</span>${dr.text}</div>`).join("")}
                </div>
              </div>
              <div style="border-top:1px solid var(--border);padding-top:10px;font-size:12.5px;color:var(--muted);line-height:1.65;" class="tnum">
                <strong style="color:var(--text);">Historical Proof · 历史相似场景与回撤（${k.proof.samples} 条样本）</strong>
                <div style="margin-top:4px;">· 回落 ≥2pp：<strong>${k.proof.dropGe2}</strong> ｜ 回落 ≥3.5pp：<strong>${k.proof.dropGe35}</strong></div>
                <div>· 5 日最大回撤：<strong>${k.proof.maxDD}</strong></div>
                <div>· 5 日最大上冲：<strong>${k.proof.maxSurge}</strong> ｜ 5 日后中位溢价：<strong>${k.proof.post5dMedian}</strong></div>
                <div>· ${k.proof.pathSimilar}</div>
              </div>
              <div style="border-top:1px solid var(--border);padding-top:10px;font-size:12px;line-height:1.6;">
                <div><strong class="c-up">触发风险条件：</strong><span class="c-muted">${D.sharedRules.trigger}</span></div>
                <div style="margin-top:4px;"><strong class="c-down">风险缓解条件：</strong><span class="c-muted">${D.sharedRules.mitigation}</span></div>
                <div style="margin-top:6px;color:var(--dim);">统计口径：${k.proof.gating}</div>
              </div>
            </div>
          </div>
        `;
      }

      function renderKillSection() {
        const body = document.getElementById("killBody");
        if (killMode === "ALL") {
          document.getElementById("killHeading").textContent = "5 日杀溢价评估 · 三标的并排全景对比";
          body.innerHTML = `<div class="grid-3">${D.etfs.map(e => renderKillCardHtml(e, true)).join("")}</div>`;
        } else {
          const e = D.etfs.find(x => x.code === killMode) || D.etfs[0];
          document.getElementById("killHeading").textContent = `5 日杀溢价评估 · ${e.code} ${e.shortName}（${e.subStatus}）`;
          body.innerHTML = renderKillCardHtml(e, false);
        }
      }

      function renderCharts() {
        const box = document.getElementById("mainChartBox");
        const toggles = document.getElementById("chartSeriesToggles");
        const rangeSeg = document.getElementById("chartRangeSeg");
        rangeSeg.style.display = chartType === "flow" ? "none" : "inline-flex";

        if (chartType === "flow") {
          const flowDefs = [
            { key: "513100", label: "513100 国泰纳指", color: "#22d3ee" },
            { key: "513300", label: "513300 华夏纳指", color: "#22c55e" },
            { key: "159509", label: "159509 纳指科技", color: "#f59e0b" }
          ];
          const flows = flowDefs.map(d => {
            const etf = D.etfs.find(x => x.code === d.key);
            const list = (etf && Array.isArray(etf.flowHistory) ? etf.flowHistory : [])
              .filter(p => p && p.d && p.netAmtYi != null && Number.isFinite(Number(p.netAmtYi)));
            return { ...d, list };
          }).filter(f => f.list.length);
          if (!flows.length) {
            toggles.innerHTML = `<span class="c-muted">场内净申购 / 净赎回资金流（亿元）</span>`;
            box.innerHTML = `<div class="chart-empty"><strong>暂无足够历史资金流数据</strong><span>交易所未公开单日 PCF 净申赎明细，已优雅收敛为空状态。</span></div>`;
            return;
          }
          const commonDates = flows[0].list.map(p => p.d)
            .filter(d => flows.every(f => f.list.some(p => p.d === d)))
            .sort();
          const maps = {};
          flows.forEach(f => { maps[f.key] = {}; f.list.forEach(p => { maps[f.key][p.d] = Number(p.netAmtYi); }); });
          flows.forEach(f => { if (visibleSeries[f.key] === undefined) visibleSeries[f.key] = true; });
          const active = flows.filter(f => visibleSeries[f.key]);
          const use = active.length ? active : flows;
          if (!active.length) flows.forEach(f => { visibleSeries[f.key] = true; });
          toggles.innerHTML = flows.map(d => `
            <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;opacity:${visibleSeries[d.key] ? 1 : 0.4};">
              <input type="checkbox" data-ser="${d.key}" ${visibleSeries[d.key] ? "checked" : ""} style="accent-color:${d.color};" />
              <i style="width:10px;height:3px;background:${d.color};display:inline-block;"></i>
              <span>${d.label}</span>
            </label>
          `).join("") + `<span class="c-muted tnum" style="margin-left:auto;font-size:12px;">近 ${commonDates.length} 交易日 · 单位 亿元（估算）</span>`;
          toggles.querySelectorAll("input[data-ser]").forEach(chk => {
            chk.onchange = () => {
              visibleSeries[chk.dataset.ser] = chk.checked;
              if (!flows.some(f => visibleSeries[f.key])) { visibleSeries[chk.dataset.ser] = true; chk.checked = true; }
              renderCharts();
            };
          });
          const list = use.map(f => ({ ...f, values: commonDates.map(d => +maps[f.key][d].toFixed(3)) }));
          const slice = { dates: commonDates.map(d => d.slice(5)), fullDates: commonDates, series: maps };
          window.SiteChart.line(box, {
            dates: slice.dates, fullDates: slice.fullDates, seriesList: list,
            showPlus: true, zeroLine: true, ySuffix: " 亿"
          });
          return;
        }

        const isPrem = chartType === "premium";
        const slice = window.getChartSlice(isPrem ? "premium" : "return", chartRange);
        const defs = [
          { key: "513100", label: "513100 国泰纳指", color: "#22d3ee" },
          { key: "513300", label: "513300 华夏纳指", color: "#22c55e" },
          { key: "159509", label: "159509 纳指科技", color: "#f59e0b" }
        ];
        const list = defs.filter(d => visibleSeries[d.key]).map(d => ({ ...d, values: slice.series[d.key] }));
        if (!isPrem && showQqq && slice.series["QQQ"]) {
          list.push({ key: "QQQ", label: "QQQ 基准 (虚线)", color: "#94a3b8", values: slice.series["QQQ"], dashed: true });
        }

        toggles.innerHTML = defs.map(d => `
          <label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;opacity:${visibleSeries[d.key] ? 1 : 0.4};">
            <input type="checkbox" data-ser="${d.key}" ${visibleSeries[d.key] ? "checked" : ""} style="accent-color:${d.color};" />
            <i style="width:10px;height:3px;background:${d.color};display:inline-block;"></i>
            <span>${d.label}</span>
          </label>
        `).join("") + `<span class="c-muted tnum" style="margin-left:auto;font-size:12px;">${chartRange} · ${slice.dates.length} 交易日${!isPrem ? ` · QQQ ${showQqq ? "已叠加" : "已隐藏"}` : ""}</span>`;

        toggles.querySelectorAll("input[data-ser]").forEach(chk => {
          chk.onchange = () => {
            visibleSeries[chk.dataset.ser] = chk.checked;
            if (!Object.values(visibleSeries).some(Boolean)) { visibleSeries[chk.dataset.ser] = true; chk.checked = true; }
            renderCharts();
          };
        });

        window.SiteChart.line(box, { dates: slice.dates, fullDates: slice.fullDates, seriesList: list, showPlus: true, zeroLine: !isPrem });
      }

      function parseFactorNum(v) {
        if (v == null) return null;
        const str = String(v);
        if (!str.trim() || str.trim() === '—' || str.trim() === '-') return null;
        const m = str.match(/([+-]?\d+(?:\.\d+)?)\s*pp/);
        if (m) return parseFloat(m[1]);
        const m2 = str.match(/[+-]?\d+(?:\.\d+)?/);
        return m2 ? parseFloat(m2[0]) : null;
      }

      const FACTOR_SERIES = [
        { name: '次日Δ', color: '#22d3ee' },
        { name: '3日Δ', color: '#a78bfa' },
        { name: '5日Δ', color: '#f59e0b' },
      ];

      const factorLegendHtml = () => FACTOR_SERIES.map(s => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('') + '<em>未来 Δ 溢价中位（pp）</em>';

      function paintFactorCharts() {
        const host = document.getElementById("factorGrid");
        if (!host || !D || !D.etfs) return;
        const e = D.etfs.find(x => x.code === code) || D.etfs[0];
        if (!e || !e.research || !Array.isArray(e.research.factors)) return;
        host.querySelectorAll(".f-box").forEach((box, i) => {
          const f = e.research.factors[i];
          const svgHost = box.querySelector(".v5-factor-svg");
          if (!f || !svgHost) return;
          const w = Math.max(240, Math.round(svgHost.clientWidth || 460));
          if (svgHost.dataset.w === String(w) && svgHost.dataset.code === code) return;
          svgHost.dataset.w = String(w);
          svgHost.dataset.code = code;
          const groups = (f.rows || []).map(r => ({
            label: String(r[0] || ''),
            values: [parseFactorNum(r[2]), parseFactorNum(r[3]), parseFactorNum(r[4])],
          }));
          window.SiteChart.bars(svgHost, {
            ariaLabel: `${f.name} 条件统计柱状图`,
            series: FACTOR_SERIES,
            groups,
            formatTip: (gi) => {
              const r = (f.rows || [])[gi];
              if (!r) return "";
              return `<div class="t-title">${esc(f.name)} · ${esc(r[0])} · 样本 ${esc(r[1])}</div>`
                + FACTOR_SERIES.map((s, si) => `<div class="t-row"><span><i style="background:${s.color}"></i>${s.name}</span><strong>${esc(r[2 + si] == null ? '—' : r[2 + si])}</strong></div>`).join("");
            },
          });
        });
      }

      function renderFactors() {
        const e = D.etfs.find(x => x.code === code) || D.etfs[0];
        document.getElementById("researchTitle").textContent = `历史条件统计 · 急降5日表现 · 同类切换成本（${e.code} ${e.shortName}）`;
        document.getElementById("researchSub").textContent = `${e.research.oosAcc} · 点击上方标的随时切换统计`;
        document.getElementById("factorGrid").innerHTML = e.research.factors.map(f => `
          <div class="f-box">
            <h4>${e.code} · ${f.name}</h4>
            <div class="v5-factor-chart">
              <div class="v5-factor-legend">${factorLegendHtml()}</div>
              <div class="v5-factor-svg"></div>
            </div>
            <table class="tnum">
              <thead><tr><th>分桶</th><th>样本</th><th>次日Δ</th><th>3日Δ</th><th>5日Δ</th></tr></thead>
              <tbody>
                ${f.rows.map(r => `<tr class="${r[0].includes('当前') ? 'hi' : ''}"><td><strong>${r[0]}</strong></td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td></tr>`).join("")}
              </tbody>
            </table>
          </div>
        `).join("");
        paintFactorCharts();
      }

      function updateFee(val) {
        const fee = parseFloat(val);
        const s = window.getLiveSpreadNum();
        const net = Number.isFinite(fee) ? (s - fee) : (s - 0.10);
        const el = document.getElementById("netEdgeVal");
        el.textContent = (net >= 0 ? "+" : "") + net.toFixed(2) + "pp";
        el.style.color = net >= 0 ? "var(--down)" : "var(--up)";
      }

      function renderAll() {
        D = window.ETF_DATA;
        renderHudAndStatic();
        renderFunnel();
        renderKillSection();
        renderCharts();
        renderFactors();
      }

      function selectEtf(c) {
        code = c;
        if (killMode !== "ALL") killMode = c;
        document.querySelectorAll("#constellation .node-card[data-code]").forEach(n => n.classList.toggle("active", n.dataset.code === c));
        document.querySelectorAll("#killEtfSeg button").forEach(b => b.classList.toggle("active", b.dataset.code === killMode));
        document.querySelectorAll("#researchEtfSeg button").forEach(b => b.classList.toggle("active", b.dataset.code === c));
        document.querySelectorAll("#summary8Body tr[data-code]").forEach(r => r.classList.toggle("hi", r.dataset.code === c));
        renderFunnel();
        renderKillSection();
        renderFactors();
      }

      document.querySelectorAll("#constellation .node-card[data-code]").forEach(n => n.onclick = () => selectEtf(n.dataset.code));
      document.querySelectorAll("#killEtfSeg button").forEach(b => {
        b.onclick = () => {
          killMode = b.dataset.code;
          if (killMode !== "ALL") code = killMode;
          document.querySelectorAll("#killEtfSeg button").forEach(x => x.classList.toggle("active", x.dataset.code === killMode));
          if (killMode !== "ALL") selectEtf(killMode);
          else renderKillSection();
        };
      });
      document.querySelectorAll("#researchEtfSeg button").forEach(b => b.onclick = () => selectEtf(b.dataset.code));

      document.querySelectorAll("#forecastTabSeg button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#forecastTabSeg button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          const ft = b.dataset.ft;
          document.getElementById("fcBlockMatrix").style.display = (ft === "all" || ft === "matrix") ? "" : "none";
          document.getElementById("fcBlockBottom").style.display = (ft === "all" || ft === "intraday" || ft === "review") ? "" : "none";
          document.getElementById("fcIntradayBox").style.display = (ft === "all" || ft === "intraday") ? "" : "none";
          document.getElementById("fcReviewBox").style.display = (ft === "all" || ft === "review") ? "" : "none";
        };
      });

      document.querySelectorAll("#chartTypeSeg button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#chartTypeSeg button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          chartType = b.dataset.t;
          renderCharts();
        };
      });
      document.querySelectorAll("#chartRangeSeg button").forEach(b => {
        b.onclick = () => {
          document.querySelectorAll("#chartRangeSeg button").forEach(x => x.classList.remove("active"));
          b.classList.add("active");
          chartRange = b.dataset.r;
          renderCharts();
        };
      });

      document.getElementById("feeInput").addEventListener("input", e => {
        document.getElementById("modalFeeInput").value = e.target.value;
        updateFee(e.target.value);
      });
      document.getElementById("modalFeeInput").addEventListener("input", e => {
        document.getElementById("feeInput").value = e.target.value;
        updateFee(e.target.value);
      });

      function setColorMode(isUs) {
        document.body.classList.toggle("us-colors", isUs);
        document.getElementById("colorModeBtn").textContent = isUs ? "配色：绿涨红跌" : "配色：红涨绿跌";
        document.getElementById("modalColorSel").value = isUs ? "us" : "cn";
      }
      document.getElementById("colorModeBtn").onclick = () => {
        const next = !document.body.classList.contains("us-colors");
        setColorMode(next);
        toast("已切换为" + (next ? "美股绿涨红跌" : "A 股红涨绿跌"));
      };
      document.getElementById("modalColorSel").onchange = e => setColorMode(e.target.value === "us");

      document.getElementById("modalMotionSel").onchange = e => {
        const off = e.target.value === "off";
        document.querySelectorAll(".orbit-cw,.orbit-ccw,.orbit-const,.flow-line,.flow-line-rev,.p-up-1,.p-up-2,.p-up-3,.p-dn-1,.p-dn-2,.p-dn-3,.ticker-track,.hub-core,.waist-shimmer")
          .forEach(el => { el.style.animationPlayState = off ? "paused" : "running"; });
        toast(off ? "已切换为静态低耗模式" : "已开启实时视觉动效");
      };

      document.getElementById("qqqBtn").onclick = function () {
        showQqq = !showQqq;
        this.textContent = "QQQ 叠加: " + (showQqq ? "开" : "关");
        renderCharts();
        toast("QQQ 基准叠加已" + (showQqq ? "开启" : "关闭"));
      };

      // Real Data-Source Switcher (actually fetches live vs switches to snapshot & re-renders entire HUD!)
      document.getElementById("srcSelect").onchange = async function () {
        const mode = this.value;
        const res = await window.loadLiveEtfData(mode);
        toast(mode === "live"
          ? (res.ok ? `已切回实时服务端（${res.updatedAt}）` : `实时接口暂不可达，保持快照`)
          : "已切换至落雨静态快照模式（含 10:30 开收盘预测示范）");
      };

      window.bindModuleDropdown(document.getElementById("moreModulesBtn"), { dark: true });

      document.getElementById("nodeSwitch").onclick = () => document.getElementById("sec-research").scrollIntoView({ behavior: "smooth" });
      document.getElementById("nodeReview").onclick = () => document.getElementById("sec-forecast").scrollIntoView({ behavior: "smooth" });

      const modal = document.getElementById("settingsModal");
      document.getElementById("settingsBtn").onclick = () => modal.classList.add("open");
      document.getElementById("closeModalBtn").onclick = () => modal.classList.remove("open");
      modal.onclick = e => { if (e.target === modal) modal.classList.remove("open"); };

      document.getElementById("refreshBtn").onclick = async () => {
        const btn = document.getElementById("refreshBtn");
        btn.disabled = true;
        const res = await window.loadLiveEtfData("live");
        btn.disabled = false;
        const sh = document.getElementById("mainShell");
        sh.classList.remove("flash-update");
        void sh.offsetWidth;
        sh.classList.add("flash-update");
        toast(res.ok ? `已拉取实时数据（${res.updatedAt}）` : `实时接口不可达，保持快照`);
      };

      let factorResizeRaf = 0;
      window.addEventListener("resize", () => {
        renderCharts();
        if (factorResizeRaf) return;
        factorResizeRaf = requestAnimationFrame(() => {
          factorResizeRaf = 0;
          paintFactorCharts();
        });
      });
      window.addEventListener("etf-api-data", (ev) => {
        const data = ev && ev.detail;
        if (!data) return;
        apiData = data;
        if (data.review) renderLiveReview(data.review);
      });
      window.addEventListener("load", () => {
        if (!apiData && window.__etfApiData) {
          apiData = window.__etfApiData;
          if (apiData.review) renderLiveReview(apiData.review);
        }
      });
      window.onEtfDataUpdated(renderAll);

      renderAll();
      window.loadLiveEtfData("live");
    })();
  