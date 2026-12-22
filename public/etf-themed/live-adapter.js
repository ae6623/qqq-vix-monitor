// Real-time data adapter for /data/public_etf.json, /data/public_vol.json, /data/public_m5.json
// Replaces static snapshot data with live server feeds + real statistics computed from 281-day history.
(function () {
  const SNAPSHOT_BACKUP = JSON.parse(JSON.stringify(window.ETF_DATA));
  window.ETF_SNAPSHOT_DATA = SNAPSHOT_BACKUP;
  window.ETF_DATA_MODE = "snapshot"; // "live" | "snapshot"
  window.ETF_LIVE_META = { ok: false, error: null, fetchedAt: null };
  let cacheHydrated = false;
  let cacheSkipUsed = false;

  const listeners = [];
  window.onEtfDataUpdated = function (fn) {
    if (typeof fn === "function") listeners.push(fn);
  };
  function notifyUpdated() {
    listeners.forEach(fn => { try { fn(window.ETF_DATA, window.ETF_DATA_MODE); } catch (e) { console.error(e); } });
    if (window.App && window.App.bus) {
      try { window.App.bus.emit('data:updated', { endpoint: '/data/public_etf.json', mode: window.ETF_DATA_MODE, meta: window.ETF_LIVE_META }); } catch (e) { /* ignore */ }
    }
  }

  function authHeaders() {
    const token = new URLSearchParams(location.search).get("token");
    return token ? { "X-TQQQ-Dashboard-Token": token } : {};
  }

  function fmtSignedPct(v, dec = 2) {
    if (v === null || v === undefined || Number.isNaN(v)) return "--";
    return (v >= 0 ? "+" : "") + v.toFixed(dec) + "%";
  }
  function fmtSignedPp(v, dec = 2) {
    if (v === null || v === undefined || Number.isNaN(v)) return "--";
    return (v >= 0 ? "+" : "") + v.toFixed(dec) + "pp";
  }
  function fmtYi(yuan) {
    if (yuan === null || yuan === undefined || Number.isNaN(yuan)) return "--";
    return (yuan / 1e8).toFixed(2) + " 亿";
  }
  function quantile(arr, q) {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const pos = (s.length - 1) * q;
    const lo = Math.floor(pos), hi = Math.ceil(pos);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
  }
  function mean(arr) {
    return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  }

  // Compute real historical conditional distributions, kill-5d levels, and post-drop 5d stats from 281d history
  function computeHistoryAnalytics(hist, livePremPct, subStatus) {
    const valid = hist.filter(h => h.premium !== null && h.premium !== undefined && h.close > 0);
    const n = valid.length;
    if (n < 15) return null;

    // Last 5 trading days premium trajectory (latest uses live IOPV premium)
    const last4 = valid.slice(-5, -1).map(h => ({ date: h.date.slice(5), val: +(h.premium * 100).toFixed(2) }));
    const todayDate = valid[n - 1].date.slice(5);
    const strip5d = [...last4, { date: todayDate, val: +livePremPct.toFixed(2) }];
    const chg5dPrem = strip5d.length >= 2 ? +(livePremPct - strip5d[0].val).toFixed(2) : 0;

    // Similar premium bucket: within +-3pp or top quartile if extreme
    let sim = [];
    for (let i = 0; i < n - 5; i++) {
      const p0 = valid[i].premium * 100;
      if (Math.abs(p0 - livePremPct) <= 3.0) {
        const fwd = valid.slice(i + 1, i + 6).map(x => x.premium * 100 - p0);
        const minChg = Math.min(...fwd);
        const maxChg = Math.max(...fwd);
        const end5 = fwd[4];
        sim.push({ p0, minChg, maxChg, end5, endVal: valid[i + 5].premium * 100 });
      }
    }
    if (sim.length < 8) {
      // Expand to top/similar range >= livePremPct - 6pp
      sim = [];
      const floor = Math.max(0, livePremPct - 6.0);
      for (let i = 0; i < n - 5; i++) {
        const p0 = valid[i].premium * 100;
        if (p0 >= floor) {
          const fwd = valid.slice(i + 1, i + 6).map(x => x.premium * 100 - p0);
          sim.push({ p0, minChg: Math.min(...fwd), maxChg: Math.max(...fwd), end5: fwd[4], endVal: valid[i + 5].premium * 100 });
        }
      }
    }
    const sn = Math.max(sim.length, 1);
    const cnt = pred => sim.filter(pred).length;
    const levels = [
      { label: `下探 ≤${(livePremPct - 1).toFixed(2)}% (-1pp)`, pct: +(cnt(x => x.minChg <= -1) / sn * 100).toFixed(1), count: `${cnt(x => x.minChg <= -1)}/${sim.length}`, dir: "down" },
      { label: `回落 ≤${(livePremPct - 2).toFixed(2)}% (-2pp)`, pct: +(cnt(x => x.minChg <= -2) / sn * 100).toFixed(1), count: `${cnt(x => x.minChg <= -2)}/${sim.length}`, dir: "down" },
      { label: `回落 ≤${(livePremPct - 3).toFixed(2)}% (-3pp)`, pct: +(cnt(x => x.minChg <= -3) / sn * 100).toFixed(1), count: `${cnt(x => x.minChg <= -3)}/${sim.length}`, dir: "down" },
      { label: `上冲 ≥${(livePremPct + 3).toFixed(2)}% (+3pp)`, pct: +(cnt(x => x.maxChg >= 3) / sn * 100).toFixed(1), count: `${cnt(x => x.maxChg >= 3)}/${sim.length}`, dir: "up" },
      { label: `上冲 ≥${(livePremPct + 5).toFixed(2)}% (+5pp)`, pct: +(cnt(x => x.maxChg >= 5) / sn * 100).toFixed(1), count: `${cnt(x => x.maxChg >= 5)}/${sim.length}`, dir: "up" }
    ];
    const dds = sim.map(x => Math.max(0, -x.minChg));
    const surges = sim.map(x => Math.max(0, x.maxChg));
    const ends = sim.map(x => x.endVal);

    // Post-drop 5d stats (single-day premium drop <= -2.0pp)
    const drops = [];
    for (let i = 1; i < n - 5; i++) {
      const dp = (valid[i].premium - valid[i - 1].premium) * 100;
      if (dp <= -2.0) {
        const ret5 = (valid[i + 5].close / valid[i].close - 1) * 100;
        const dPrem5 = (valid[i + 5].premium - valid[i].premium) * 100;
        drops.push({ ret5, dPrem5 });
      }
    }
    const postDrop5d = {
      count: drops.length,
      avg5d: drops.length ? fmtSignedPct(mean(drops.map(x => x.ret5))) : "0.00%",
      downPct: drops.length ? (drops.filter(x => x.ret5 < 0).length / drops.length * 100).toFixed(1) + "%" : "0.0%",
      deltaPrem: drops.length ? fmtSignedPp(mean(drops.map(x => x.dPrem5))) : "0.00pp"
    };

    // Factor conditional stats computed directly from 259d daily history
    function bucketRow(label, idxs) {
      if (!idxs.length) return [label, "0", "--", "--", "--"];
      const f1 = [], f3 = [], f5 = [];
      idxs.forEach(i => {
        const p0 = valid[i].premium * 100;
        if (i + 1 < n) f1.push(valid[i + 1].premium * 100 - p0);
        if (i + 3 < n) f3.push(valid[i + 3].premium * 100 - p0);
        if (i + 5 < n) f5.push(valid[i + 5].premium * 100 - p0);
      });
      const fmtCell = arr => arr.length
        ? `${fmtSignedPp(mean(arr))} (${Math.round(arr.filter(v => v < 0).length / arr.length * 100)}%降)`
        : "--";
      return [label, String(idxs.length), fmtCell(f1), fmtCell(f3), fmtCell(f5)];
    }

    const b0 = [], b1 = [], b2 = [], b3 = [];
    const mDn = [], mFlat = [], mUp = [];
    const qDn = [], qFlat = [], qUp = [];
    for (let i = 5; i < n - 5; i++) {
      const p = valid[i].premium * 100;
      if (p < 10) b0.push(i);
      else if (p < 20) b1.push(i);
      else if (p < 30) b2.push(i);
      else b3.push(i);

      const r5 = (valid[i].close / valid[i - 5].close - 1) * 100;
      if (r5 < -2) mDn.push(i);
      else if (r5 <= 2) mFlat.push(i);
      else mUp.push(i);

      if (valid[i].qqq && valid[i - 1].qqq) {
        const qr = (valid[i].qqq / valid[i - 1].qqq - 1) * 100;
        if (qr < -0.3) qDn.push(i);
        else if (qr <= 0.3) qFlat.push(i);
        else qUp.push(i);
      }
    }
    const curB = livePremPct < 10 ? 0 : (livePremPct < 20 ? 1 : (livePremPct < 30 ? 2 : 3));
    const curR5 = n >= 6 ? (valid[n - 1].close / valid[n - 6].close - 1) * 100 : 0;
    const curM = curR5 < -2 ? 0 : (curR5 <= 2 ? 1 : 2);
    const curQr = (n >= 2 && valid[n - 1].qqq && valid[n - 2].qqq) ? (valid[n - 1].qqq / valid[n - 2].qqq - 1) * 100 : 0;
    const curQ = curQr < -0.3 ? 0 : (curQr <= 0.3 ? 1 : 2);

    const premRows = [
      bucketRow("0~10%" + (curB === 0 ? " · 当前" : ""), b0),
      bucketRow("10~20%" + (curB === 1 ? " · 当前" : ""), b1),
      bucketRow("20~30%" + (curB === 2 ? " · 当前" : ""), b2),
      bucketRow("≥30%" + (curB === 3 ? " · 当前" : ""), b3)
    ].filter(r => r[1] !== "0");

    const factors = [
      { name: "溢价区间（实时259日统计）", rows: premRows },
      {
        name: "5日动量（实时历史统计）",
        rows: [
          bucketRow("跌 < -2%" + (curM === 0 ? " · 当前" : ""), mDn),
          bucketRow("震荡 ±2%" + (curM === 1 ? " · 当前" : ""), mFlat),
          bucketRow("涨 > +2%" + (curM === 2 ? " · 当前" : ""), mUp)
        ]
      },
      {
        name: "美股 QQQ 日涨跌（实时历史统计）",
        rows: [
          bucketRow("跌 < -0.3%" + (curQ === 0 ? " · 当前" : ""), qDn),
          bucketRow("震荡 ±0.3%" + (curQ === 1 ? " · 当前" : ""), qFlat),
          bucketRow("涨 > +0.3%" + (curQ === 2 ? " · 当前" : ""), qUp)
        ]
      }
    ];

    // 120-day percentile of livePremPct
    const last120 = valid.slice(-120).map(h => h.premium * 100);
    const pct120d = Math.round(last120.filter(v => v <= livePremPct).length / Math.max(last120.length, 1) * 100);

    return {
      strip5d,
      chg5dPrem,
      pct120d,
      levels,
      postDrop5d,
      factors,
      proof: {
        samples: sim.length,
        dropGe2: `${cnt(x => x.minChg <= -2)} 次（${(cnt(x => x.minChg <= -2) / sn * 100).toFixed(1)}%）`,
        dropGe35: `${cnt(x => x.minChg <= -3.5)} 次（${(cnt(x => x.minChg <= -3.5) / sn * 100).toFixed(1)}%）`,
        maxDD: `中位 ${quantile(dds, 0.5).toFixed(2)}pp / P90 ${quantile(dds, 0.9).toFixed(2)}pp / 最大 ${(Math.max(0, ...dds)).toFixed(2)}pp`,
        maxSurge: `中位 +${quantile(surges, 0.5).toFixed(2)}pp / 最大 +${(Math.max(0, ...surges)).toFixed(2)}pp`,
        post5dMedian: `${quantile(ends, 0.5).toFixed(2)}%（P25 ${quantile(ends, 0.25).toFixed(2)}% / P75 ${quantile(ends, 0.75).toFixed(2)}%）`,
        pathSimilar: `基于实时后端近 ${n} 个交易日样本直接重算（非静态写死数字）`,
        gating: `实时样本池 ${n} 日 · 相近溢价样本 ${sim.length} 条 · 历史频率口径（申赎状态：${subStatus}）`
      }
    };
  }

  function buildLiveDataset(etfJson, volJson, m5Json) {
    const out = JSON.parse(JSON.stringify(SNAPSHOT_BACKUP));
    const genStr = etfJson.generated_at || "";
    const genDate = genStr.slice(0, 10) || out.meta.date;
    const genTime = genStr.slice(11, 19) || out.meta.updatedAt;

    out.isLive = true;
    out.liveSourceLabel = "实时后端 (/data/public_etf.json · 腾讯实时 IOPV)";
    out.meta.date = genDate;
    out.meta.updatedAt = genTime;
    out.meta.refreshCadence = "服务端实时拉取";
    out.meta.sessionNote = `实时模式 · 腾讯 IOPV + 天天基金 F10 + Longbridge QQQ（更新 ${genTime}）`;

    // FX
    const fx = etfJson.fx || {};
    if (fx.price) {
      out.meta.usdCny = {
        value: Number(fx.price).toFixed(4),
        change: fx.change_1d != null ? fmtSignedPct(fx.change_1d * 100) : "20D " + fmtSignedPct((fx.change_20d || 0) * 100),
        change5d: fx.change_20d != null ? fmtSignedPct(fx.change_20d * 100) : "--",
        date: fx.fred_date || genDate,
        source: "FRED / public_etf.json"
      };
    }

    // QQQ from first ETF's history
    const firstHist = (etfJson.etfs && etfJson.etfs[0] && etfJson.etfs[0].history) || [];
    const qqqPoints = firstHist.filter(h => h.qqq != null);
    if (qqqPoints.length >= 2) {
      const qLast = qqqPoints[qqqPoints.length - 1].qqq;
      const qPrev = qqqPoints[qqqPoints.length - 2].qqq;
      const q1d = (qLast / qPrev - 1) * 100;
      const q20Base = qqqPoints[Math.max(0, qqqPoints.length - 21)].qqq;
      const q20d = (qLast / q20Base - 1) * 100;
      out.meta.qqq = {
        value: "$" + qLast.toFixed(2),
        change: fmtSignedPct(q1d),
        return20d: fmtSignedPct(q20d)
      };
      out.meta.qqqNote = `美股 QQQ 最新收盘 $${qLast.toFixed(2)}（1日 ${fmtSignedPct(q1d)} · 20日 ${fmtSignedPct(q20d)}）`;
    }

    // Real VIX / Fear & Greed / M5+ into Pinned Strategy banner
    const fg = volJson && volJson.fear_greed;
    const vm = volJson && volJson.vol_metrics;
    const ls = volJson && volJson.left_side_reference;
    const m5c = m5Json && m5Json.current;
    if (vm && vm.vix_live != null) {
      out.meta.nqFutures = {
        value: "VIX " + Number(vm.vix_live).toFixed(2),
        change: fg ? `CNN ${Math.round(fg.score)}` : "实时",
        vsOvernight: m5c ? (m5c.target || "QQQ") : ""
      };
    }
    if (ls || m5c) {
      const sigs = [];
      sigs.push({ label: "QQQ 1日", value: out.meta.qqq.change, tone: out.meta.qqq.change.startsWith("+") ? "up" : "down" });
      if (fg && fg.score != null) sigs.push({ label: `CNN ${fg.rating_cn || "恐慌指数"}`, value: String(Math.round(fg.score)), tone: fg.score <= 30 ? "warn" : "info" });
      if (vm && vm.vix_live != null) sigs.push({ label: "VIX 实时", value: Number(vm.vix_live).toFixed(2), tone: vm.vix_live >= 20 ? "warn" : "info" });
      out.pinnedStrategy = {
        badge: "实时联动策略",
        date: (m5c && m5c.latest_completed_us_trading_day) || genDate,
        signals: sigs,
        resonance: ls ? `左侧观察 ${ls.hits}/${ls.total}` : "M5+ 日终状态",
        action: m5c ? `M5+ 正式信号 · ${m5c.target}` : "M5+ 观察",
        allocation: m5c ? m5c.target_label : "100% QQQ"
      };
    }

    // Real 4-dim Verdict
    const v = etfJson.verdict;
    if (v) {
      out.verdict = {
        title: v.headline,
        score: v.score,
        maxScore: v.max_score || 4,
        tone: v.score <= -2 ? "danger" : (v.score <= 0 ? "warn" : "good"),
        summary: v.action,
        dimensions: (v.cards || []).map(c => ({
          label: c.name,
          status: c.status,
          value: c.value,
          sub: c.sub,
          tone: c.score < 0 ? "danger" : (c.score > 0 ? "good" : "warn")
        }))
      };
    }

    out.dataQualityWarning = `当前已直连实时后端（更新于 ${genDate} ${genTime}）：现价与实时参考净值 IOPV 来自腾讯财经（qt.gtimg.cn），官方净值与申赎状态来自天天基金 F10，历史走势与条件分布均基于实时 281 日序列现场计算。`;

    // Order ETFs as 513100, 513300, 159509
    const byCode = {};
    (etfJson.etfs || []).forEach(e => { byCode[e.code] = e; });
    const orderedCodes = ["513100", "513300", "159509"].filter(c => byCode[c]);

    const colorMap = { "513100": "#2563eb", "513300": "#7c3aed", "159509": "#d97706" };

    out.etfs = orderedCodes.map(code => {
      const live = byCode[code];
      const livePremPct = +(live.live_premium * 100).toFixed(2);
      const expostPremPct = +(live.expost_premium * 100).toFixed(2);
      const chgPct = +(live.change_pct * 100).toFixed(2);
      const hist = live.history || [];
      const calc = computeHistoryAnalytics(hist, livePremPct, live.sub_status || "场内买入");
      const kp = live.kill_premium_5d || {};
      const a5 = live.attribution_5d || {};
      const a20 = live.attribution_20d || {};

      const openPct = live.prev_close ? ((live.open / live.prev_close - 1) * 100) : 0;
      const hiPct = live.prev_close ? ((live.high / live.prev_close - 1) * 100) : 0;
      const loPct = live.prev_close ? ((live.low / live.prev_close - 1) * 100) : 0;
      const ampPct = live.prev_close ? ((live.high - live.low) / live.prev_close * 100) : 0;

      const probPct = kp.prob_drop_2pp != null ? Math.round(kp.prob_drop_2pp * 100) : (calc ? Math.round(calc.levels[1].pct) : 0);
      const sampleN = kp.sample_n || (calc ? calc.proof.samples : 0);
      const dropHits = Math.round(probPct / 100 * sampleN);

      const p25 = (-2.5 / (100 + livePremPct) * 100).toFixed(2) + "%";
      const p35 = (-3.5 / (100 + livePremPct) * 100).toFixed(2) + "%";

      return {
        code: live.code,
        name: live.name.replace(/\s+/g, ""),
        shortName: (live.short_name || live.name).replace(live.code, "").trim() || live.name,
        benchmark: live.benchmark,
        price: live.price,
        changePct: chgPct,
        open: live.open,
        high: live.high,
        low: live.low,
        prevClose: live.prev_close,
        quoteTime: live.quote_time || `${genDate} ${genTime}`,
        nav: live.official_nav,
        navDate: live.official_nav_date || genDate,
        officialPremium: expostPremPct,
        dynamicFairValue: live.iopv,
        fairValueBand: `IOPV ¥${Number(live.iopv).toFixed(4)}`,
        dynamicPremium: livePremPct,
        dynamicPremiumBand: `实时 IOPV ${fmtSignedPct(livePremPct)}`,
        pct120d: kp.percentile != null ? Math.round(kp.percentile * 100) : (calc ? calc.pct120d : 0),
        chg5dPremium: calc ? calc.chg5dPrem : 0,
        subStatus: live.sub_status || "场内买入",
        redeemStatus: live.red_status || "场内卖出",
        suspend30d: live.restricted_days_30 ?? 0,
        limit30d: 0,
        volumeText: fmtYi(live.turnover),
        avgVolume20dText: fmtYi(live.avg_turnover_20d),
        turnoverRate: live.turnover_rate != null ? (live.turnover_rate * 100).toFixed(2) + "%" : "--",
        volRatio: live.vol_ratio != null ? live.vol_ratio.toFixed(2) + "×" : "--",
        riskLabel: live.risk_label || "",
        color: colorMap[code] || live.color || "#2563eb",
        forecast: {
          openRange: `今开 ¥${live.open.toFixed(3)} (${fmtSignedPct(openPct)})`,
          openPremium: `昨收 ¥${live.prev_close.toFixed(3)}`,
          closeRange: `区间 ¥${live.low.toFixed(3)} ~ ¥${live.high.toFixed(3)}`,
          closeDelta: `振幅 ${ampPct.toFixed(2)}%`,
          closePremium: `高 ${fmtSignedPct(hiPct)} / 低 ${fmtSignedPct(loPct)}`,
          liveRange: `现价 ¥${live.price.toFixed(3)} (${fmtSignedPct(chgPct)})`,
          liveDeltaClose: `较 IOPV ${fmtSignedPct(livePremPct)}`,
          intraday10: { price: live.price.toFixed(3), pct: fmtSignedPct(chgPct) },
          verdict: live.risk_label || (livePremPct >= 20 ? "极高溢价 · 严防杀溢价" : "高溢价警戒 · 禁追高"),
          rationale: `实时行情（${(live.quote_time || genTime).slice(11)}）：现价 ¥${live.price.toFixed(3)}（${fmtSignedPct(chgPct)}），腾讯实时 IOPV ¥${live.iopv.toFixed(4)}，实时溢价 ${fmtSignedPct(livePremPct)}；近5日相对 QQQ 偏离 ${fmtSignedPct((a5.vs_qqq || 0) * 100)}。`
        },
        review1216: {
          oldRule: `5日归因 ${fmtSignedPct((a5.price_ret || 0) * 100)}`,
          actualOpen: `今开 ${fmtSignedPct(openPct)}`,
          actualClose: `现价 ${fmtSignedPct(chgPct)}`,
          actualPrice: `¥${live.price.toFixed(3)}`,
          dir5d: `20日 ${fmtSignedPct((a20.price_ret || 0) * 100)}`,
          liveSnap: `成交 ${fmtYi(live.turnover)}`,
          errPp: `量比 ${live.vol_ratio != null ? live.vol_ratio.toFixed(2) + "×" : "--"}`,
          dirOk: livePremPct < 20,
          rangeOk: livePremPct < 15
        },
        kill5d: {
          probPct,
          ci80: `1年分位 ${kp.percentile != null ? Math.round(kp.percentile * 100) : "--"}% · 5日均变 ${kp.avg_5d_chg_pp != null ? fmtSignedPp(kp.avg_5d_chg_pp) : "--"}`,
          confidence: sampleN >= 20 ? "高" : (sampleN >= 10 ? "中" : "低"),
          samples: `${dropHits} / ${sampleN}`,
          modelNote: `实时统计口径：${kp.bucket_label || "相近高溢价区间"}（样本 n=${sampleN}，5日最大杀溢价 ${kp.worst_5d_chg_pp != null ? kp.worst_5d_chg_pp.toFixed(2) + "pp" : "--"}，1年溢价范围 ${(kp.min * 100).toFixed(1)}% ~ ${(kp.max * 100).toFixed(1)}%）`,
          pressure25: p25,
          pressure35: p35,
          convergedTo: Math.max(0, livePremPct - 2.5).toFixed(2) + "%",
          strip5d: calc ? calc.strip5d : [],
          levels: calc ? calc.levels : [],
          drivers: [
            { tag: "分位", tone: (kp.percentile || 0) >= 0.8 ? "danger" : "neutral", text: `实时 IOPV 溢价 +${livePremPct.toFixed(2)}% 处于近 1 年 ${Math.round((kp.percentile || 0) * 100)}% 分位（均值 ${((kp.mean || 0) * 100).toFixed(2)}%）` },
            { tag: "5日归因", tone: (a5.premium_contrib || 0) > 0 ? "danger" : "good", text: `近 5 日价格 ${fmtSignedPct((a5.price_ret || 0) * 100)} = 净值 ${fmtSignedPct((a5.nav_ret || 0) * 100)} + 溢价贡献 ${fmtSignedPct((a5.premium_contrib || 0) * 100)}` },
            { tag: "申赎", tone: live.restricted_days_30 >= 15 ? "warn" : "good", text: `申购状态「${live.sub_status}」，近 30 日受限 ${live.restricted_days_30} 天，套利供给约束` },
            { tag: "交投", tone: "neutral", text: `今日成交 ${fmtYi(live.turnover)}（20日均 ${fmtYi(live.avg_turnover_20d)}），换手率 ${(live.turnover_rate * 100).toFixed(2)}%，量比 ${live.vol_ratio != null ? live.vol_ratio.toFixed(2) + "×" : "--"}` }
          ],
          proof: calc ? calc.proof : {
            samples: sampleN, dropGe2: `${dropHits} 次`, dropGe35: "--",
            maxDD: `最差 ${kp.worst_5d_chg_pp}pp`, maxSurge: "--", post5dMedian: "--",
            pathSimilar: "实时后端统计", gating: "实时历史统计"
          }
        },
        transmission: {
          benchmarkDelta: `5D QQQ ${fmtSignedPct((a5.qqq_ret || 0) * 100)}`,
          benchmarkSource: `${live.benchmark} · ${live.premium_source || "实时 IOPV"}`,
          fxDelta: fx.change_20d != null ? `20D ${fmtSignedPct(fx.change_20d * 100)}` : "--",
          futuresDelta: `20D QQQ ${fmtSignedPct((a20.qqq_ret || 0) * 100)}`,
          beta: `vsQQQ ${fmtSignedPct((a5.vs_qqq || 0) * 100)}`,
          expected: `5D溢价贡献 ${fmtSignedPct((a5.premium_contrib || 0) * 100)}`,
          attributionDate: `近 5 日 / 近 20 日归因`,
          priceChg: fmtSignedPct((a5.price_ret || 0) * 100),
          navChg: fmtSignedPct((a5.nav_ret || 0) * 100),
          premEffect: `${fmtSignedPct((a5.premium_contrib || 0) * 100)} (20D ${fmtSignedPct((a20.premium_contrib || 0) * 100)})`,
          residual: `vs QQQ ${fmtSignedPct((a5.vs_qqq || 0) * 100)}`
        },
        research: {
          oosAcc: `实时 ${hist.length} 日序列现场计算`,
          postDrop5d: calc ? calc.postDrop5d : { count: 0, avg5d: "--", downPct: "--", deltaPrem: "--" },
          factors: calc ? calc.factors : []
        },
        flowHistory: (live.flow_history || []).map(p => ({
          d: p.d,
          sharesYi: p.shares_yi,
          netSharesYi: p.net_shares_yi,
          netAmtYi: p.net_amt_yi,
          anomaly: !!p.anomaly
        })),
        flowSummary: {
          net5dAmtYi: live.net5d_amt_yi,
          net20dAmtYi: live.net20d_amt_yi,
          net5dIncomplete: !!live.net5d_incomplete,
          net20dIncomplete: !!live.net20d_incomplete,
          latestSharesYi: live.latest_shares_yi
        }
      };
    });

    // Live Switching Calc
    const sw = etfJson.switch_calc;
    if (sw && sw.available) {
      const highP = +(sw.dearer_premium * 100).toFixed(2);
      const lowP = +(sw.cheaper_premium * 100).toFixed(2);
      const spreadNum = +(sw.gross_spread * 100).toFixed(2);
      const fricNum = +(sw.friction * 100).toFixed(2);
      const netNum = +(sw.net_advantage * 100).toFixed(2);
      out.switching = {
        pair: `${sw.dearer_code} → ${sw.cheaper_code}（同基准 · 纳斯达克100）`,
        highPrem: highP.toFixed(2) + "%",
        lowPrem: lowP.toFixed(2) + "%",
        spread: spreadNum.toFixed(2) + "pp",
        spreadNum,
        roundTripCost: `${fricNum.toFixed(2)}%（默认双边佣金 + 滑点，下方可实时调整）`,
        netAdvantage: fmtSignedPp(netNum),
        breakeven: fricNum.toFixed(2) + "pp",
        warning: sw.note_159509 || out.switching.warning
      };
    } else {
      out.switching.spreadNum = 2.72;
    }

    // Build real aligned 281-day charts (full 1Y!)
    const baseHist = (byCode["513100"] && byCode["513100"].history) || firstHist;
    const maps = {};
    orderedCodes.forEach(c => {
      maps[c] = {};
      (byCode[c].history || []).forEach(h => { maps[c][h.date] = h; });
    });

    // 1) Raw close & QQQ series (so charts can dynamically re-baseline to 0% for ANY 1M/3M/6M/1Y slice!)
    const rawDates = baseHist.map(h => h.date.slice(5));
    const fullDates = baseHist.map(h => h.date);
    const rawClose = { QQQ: baseHist.map(h => h.qqq) };
    orderedCodes.forEach(c => {
      rawClose[c] = fullDates.map((d, i) => {
        const pt = maps[c][d];
        return pt ? pt.close : (i > 0 ? rawClose[c][i - 1] : null);
      });
    });
    // Default full normalizedReturn from start (for any legacy consumer)
    const normSeries = {};
    Object.keys(rawClose).forEach(k => {
      const base = rawClose[k].find(v => v != null && v > 0) || 1;
      normSeries[k] = rawClose[k].map(v => v != null ? +((v / base - 1) * 100).toFixed(2) : 0);
    });

    // 2) Premium series (only dates where all 3 ETFs have non-null premium; replace last point with live IOPV premium)
    const premDatesFull = fullDates.filter(d => orderedCodes.every(c => maps[c][d] && maps[c][d].premium != null));
    const premSeries = {};
    orderedCodes.forEach(c => {
      premSeries[c] = premDatesFull.map((d, idx) => {
        if (idx === premDatesFull.length - 1) return +(byCode[c].live_premium * 100).toFixed(2);
        return +(maps[c][d].premium * 100).toFixed(2);
      });
    });

    out.charts = {
      normalizedReturn: {
        dates: rawDates,
        fullDates,
        rawClose,
        series: normSeries
      },
      navPremium: {
        dates: premDatesFull.map(d => d.slice(5)),
        fullDates: premDatesFull,
        series: premSeries
      }
    };

    out.rollingEval = {
      sampleNote: `实时 281 日序列覆盖 ${fullDates[0] || ""} ~ ${fullDates[fullDates.length - 1] || ""}`,
      liveDirection: "实时 IOPV",
      liveCoverage: `${premDatesFull.length} 日溢价样本`,
      liveMae: `更新 ${genTime}`
    };

    return out;
  }

  // Helper for ALL 5 views: properly slice 1M (22d), 3M (63d), 6M (126d), 1Y (252d/all)
  // AND re-baseline normalizedReturn to 0.00% at the slice start!
  window.getChartSlice = function getChartSlice(metric, rangeKey) {
    const D = window.ETF_DATA;
    const src = metric === "premium" ? D.charts.navPremium : D.charts.normalizedReturn;
    const len = src.dates.length;
    const isDense = len > 40;
    const countMap = isDense
      ? { "1M": 22, "3M": 63, "6M": 126, "1Y": 260 }
      : { "1M": 4, "3M": 9, "6M": 19, "1Y": 19 };
    const take = Math.min(len, countMap[rangeKey] || len);
    const start = Math.max(0, len - take);
    const dates = src.dates.slice(start);
    const fullDates = src.fullDates ? src.fullDates.slice(start) : dates.map(d => "2026-" + d);
    const series = {};

    if (metric !== "premium" && src.rawClose) {
      Object.keys(src.rawClose).forEach(k => {
        const sub = src.rawClose[k].slice(start);
        const base = sub.find(v => v != null && v > 0) || 1;
        series[k] = sub.map(v => v != null ? +((v / base - 1) * 100).toFixed(2) : 0);
      });
    } else {
      Object.keys(src.series).forEach(k => {
        series[k] = src.series[k].slice(start);
      });
    }
    return { dates, fullDates, series, isLiveDense: isDense, totalPoints: len };
  };

  window.getLiveSpreadNum = function getLiveSpreadNum() {
    const sw = window.ETF_DATA && window.ETF_DATA.switching;
    if (sw && typeof sw.spreadNum === "number") return sw.spreadNum;
    const parsed = sw && parseFloat(sw.spread);
    return Number.isFinite(parsed) ? parsed : 2.72;
  };

  function applyBundledFeeds(reasonLabel) {
    const b = window.BUNDLED_LIVE_FEEDS;
    if (b && b.etf && b.etf.etfs) {
      const ds = buildLiveDataset(b.etf, b.vol || null, b.m5 || null);
      ds.isBundledOffline = true;
      ds.meta.refreshCadence = reasonLabel || "内置离线实盘数据";
      ds.meta.sessionNote = `${reasonLabel || "离线交付包"} · 腾讯 IOPV + 281日历史（数据时间 ${ds.meta.date} ${ds.meta.updatedAt}）`;
      ds.dataQualityWarning = `当前使用交付包内置真实行情数据（采集于 ${ds.meta.date} ${ds.meta.updatedAt}，含腾讯实时 IOPV、天天基金 F10 官方净值与 281 日历史序列，离线双击即可完整使用全部图表、条件统计与换仓测算）。部署到带 /data/public_etf.json 接口的服务器后将自动切换为在线实时刷新。`;
      window.ETF_DATA = ds;
      window.ETF_DATA_MODE = "live";
      window.ETF_LIVE_META = { ok: true, bundled: true, error: null, fetchedAt: ds.meta.updatedAt };
      notifyUpdated();
      return { ok: true, mode: "live", bundled: true, updatedAt: ds.meta.updatedAt + "（离线内置）" };
    }
    return null;
  }

  window.loadLiveEtfData = async function loadLiveEtfData(forceMode) {
    if (forceMode === "snapshot") {
      window.ETF_DATA = JSON.parse(JSON.stringify(SNAPSHOT_BACKUP));
      window.ETF_DATA.isLive = false;
      window.ETF_DATA.switching.spreadNum = 2.72;
      window.ETF_DATA_MODE = "snapshot";
      window.ETF_LIVE_META = { ok: false, error: null, fetchedAt: window.ETF_DATA.meta.updatedAt };
      notifyUpdated();
      return { ok: true, mode: "snapshot", updatedAt: window.ETF_DATA.meta.updatedAt };
    }

    // 首屏已由 EtfPackCache 缓存 hydrate：自动调用跳过网络，后续手动刷新仍回源
    if (cacheHydrated && forceMode !== "force" && forceMode !== "refresh" && !cacheSkipUsed) {
      cacheSkipUsed = true;
      return { ok: true, mode: "live", bundled: false, cached: true, updatedAt: window.ETF_DATA.meta.updatedAt };
    }

    // In local file:// mode, hydrate immediately from embedded real data with ZERO CORS console errors
    const apiBase = new URLSearchParams(location.search).get("api") || "";
    if (location.protocol === "file:" && !apiBase) {
      const applied = applyBundledFeeds("离线双击模式");
      if (applied) return applied;
    }

    try {
      const headers = authHeaders();
      const base = apiBase ? apiBase.replace(/\/+$/, "") : "/data";
      const [rEtf, rVol, rM5] = await Promise.allSettled([
        fetch(base + "/public_etf.json", { headers, cache: "no-store" }).then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }),
        fetch(base + "/public_vol.json", { headers, cache: "no-store" }).then(r => r.ok ? r.json() : null),
        fetch(base + "/public_m5.json", { headers, cache: "no-store" }).then(r => r.ok ? r.json() : null)
      ]);
      if (rEtf.status !== "fulfilled" || !rEtf.value || !rEtf.value.etfs) {
        throw new Error(rEtf.reason ? rEtf.reason.message : "public_etf.json unavailable");
      }
      const volJson = rVol.status === "fulfilled" ? rVol.value : null;
      const m5Json = rM5.status === "fulfilled" ? rM5.value : null;
      if (window.EtfPackCache && typeof window.EtfPackCache.setFeeds === "function") {
        try { window.EtfPackCache.setFeeds(rEtf.value, volJson, m5Json); } catch (e) {}
      }
      window.ETF_DATA = buildLiveDataset(rEtf.value, volJson, m5Json);
      window.ETF_DATA_MODE = "live";
      window.ETF_LIVE_META = { ok: true, bundled: false, error: null, fetchedAt: window.ETF_DATA.meta.updatedAt };
      cacheSkipUsed = true;
      notifyUpdated();
      return { ok: true, mode: "live", bundled: false, updatedAt: window.ETF_DATA.meta.updatedAt };
    } catch (err) {
      const applied = applyBundledFeeds("静态托管内置数据");
      if (applied) return applied;
      window.ETF_DATA = JSON.parse(JSON.stringify(SNAPSHOT_BACKUP));
      window.ETF_DATA.isLive = false;
      window.ETF_DATA.switching.spreadNum = 2.72;
      window.ETF_DATA_MODE = "snapshot";
      window.ETF_LIVE_META = { ok: false, error: err.message, fetchedAt: window.ETF_DATA.meta.updatedAt };
      notifyUpdated();
      return { ok: false, mode: "snapshot", error: err.message };
    }
  };

  // 主题页首屏同步使用 EtfPackCache 中的新鲜 feeds，避免切换/刷新时二次等待
  (function hydrateFeedsFromCache() {
    const cache = window.EtfPackCache;
    if (!cache || typeof cache.getFeeds !== "function") return;
    const rec = cache.getFeeds();
    if (!rec || !rec.value || !rec.value.etf || !rec.value.etf.etfs) return;
    try {
      const ds = buildLiveDataset(rec.value.etf, rec.value.vol, rec.value.m5);
      window.ETF_DATA = ds;
      window.ETF_DATA_MODE = "live";
      window.ETF_LIVE_META = { ok: true, bundled: false, error: null, fetchedAt: ds.meta.updatedAt, cached: true };
      cacheHydrated = true;
      notifyUpdated();
    } catch (e) {
      cacheHydrated = false;
    }
  })();
})();
