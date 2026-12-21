'use strict';

(function () {
  const { $, esc, pctStr, toneCls, renderVerdictCard, renderCompareChart, renderDetailChart } = window.UIKit;

  let state = null;
  let activeSymbol = null;
  let klineMonths = 6;
  let compareMonths = 6;
  let wxMonths = 6;
  let showQqq = true;

  function renderTicker(s) {
    const el = $('lihuoTicker');
    if (!el || !s) return;
    const a = s.almanac || {};
    const parts = [
      `<span><b>九紫离火指数</b> <em class="${s.fireIndex >= 65 ? 'up' : s.fireIndex < 45 ? 'down' : 'warn'}">${s.fireIndex ?? '--'}/100</em></span>`,
      `<span><b>今日干支</b> ${esc(a.dayGz || '--')}日 (${esc(a.jianchu || '--')})</span>`,
      `<span><b>水命断语</b> <em class="${a.luckTone || 'warn'}">${esc(a.waterRelation || '--')}</em></span>`,
    ];
    for (const it of (s.assets || []).slice(0, 3)) {
      parts.push(`<span><b>${esc(it.symbol)}</b> $${it.price != null ? it.price.toFixed(2) : '--'} <em class="${toneCls(it.chg1dPct)}">${pctStr(it.chg1dPct, 2)}</em></span>`);
    }
    el.innerHTML = parts.join('');
  }

  function renderWuxingChart() {
    const pillsEl = $('lhWxPills');
    const wrap = $('lhWxChartWrap');
    if (!state || !wrap) return;
    const list = state.wuxingSeries || [];
    if (pillsEl) {
      pillsEl.innerHTML = list.map((w) =>
        `<span class="lh-wx-pill" style="border-color:${w.color}55;background:${w.color}14"><i style="background:${w.color}"></i><b>${esc(w.label)}</b> <em>${w.score}/100</em></span>`
      ).join('');
    }
    const valid = list.filter((w) => Array.isArray(w.hist) && w.hist.length >= 2).map((w) => ({
      key: w.key,
      label: w.label,
      shortLabel: w.shortLabel,
      color: w.color,
      width: w.key === '火' || w.key === '水' ? 2.1 : 1.6,
      prefix: '$',
      hist: w.hist,
    }));
    renderCompareChart(wrap, valid, {
      rangeMonths: wxMonths,
      H: 240,
      showLegend: true,
      ariaLabel: '九紫离火对水木金火土五行强弱趋势图',
    });

    // 五行五角星雷达图（中心：九紫离火）
    const radarWrap = $('lhRadarWrap');
    if (radarWrap && list.length === 5) {
      const order = ['火', '土', '金', '水', '木'];
      const ordered = order.map((k) => list.find((x) => x.key === k) || { key: k, score: 50, color: '#94a3b8' });
      const W = 400, H = 290, cx = 200, cy = 148, R = 102;
      const pt = (idx, ratio) => {
        const ang = (-90 + idx * 72) * (Math.PI / 180);
        return [cx + R * ratio * Math.cos(ang), cy + R * ratio * Math.sin(ang)];
      };
      const rings = [0.33, 0.66, 1.0].map((r) => {
        const pts = [0, 1, 2, 3, 4].map((i) => pt(i, r).map((v) => v.toFixed(1)).join(',')).join(' ');
        return `<polygon points="${pts}" fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`;
      }).join('');
      const spokes = [0, 1, 2, 3, 4].map((i) => {
        const [x, y] = pt(i, 1);
        return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.18)" stroke-width="1"/>`;
      }).join('');
      const dataPts = ordered.map((w, i) => pt(i, Math.max(0.12, (w.score || 0) / 100)).map((v) => v.toFixed(1)).join(',')).join(' ');
      const dotsAndLabels = ordered.map((w, i) => {
        const [dx, dy] = pt(i, Math.max(0.12, (w.score || 0) / 100));
        const [lx, ly] = pt(i, 1.24);
        return `<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="4.5" fill="${w.color}" stroke="#0b1220" stroke-width="1.5"/>`
          + `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="middle" fill="${w.color}" font-size="13" font-weight="700">${esc(w.key)} ${w.score}</text>`;
      }).join('');

      const strongest = [...ordered].sort((a, b) => b.score - a.score)[0];
      const favorMap = {
        '火': 'AI 算力 / 芯片（离火主升，水命顺势取财）',
        '木': 'AI 视觉 / 成长传媒（木生火，利好纳指成长与内容应用）',
        '金': '硬件 / 半导体设备（金生水，最利水命身旺取财）',
        '土': '电车 / 实业基建（土克水，水命宜控仓稳守）',
        '水': '纳指大盘 / 现金流（水旺助身，水火既济最稳健）',
      };

      radarWrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="金木水火土五行雷达图">
        ${rings}
        ${spokes}
        <polygon points="${dataPts}" fill="rgba(248,113,113,0.22)" stroke="#f87171" stroke-width="2.2" stroke-linejoin="round"/>
        ${dotsAndLabels}
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#f1f5f9" font-size="14" font-weight="700">九紫离火</text>
        <text x="${cx}" y="${cy + 15}" text-anchor="middle" fill="#c4b5fd" font-size="12" font-weight="600">${state.fireIndex ?? '--'}/100</text>
      </svg>
      <div class="lh-radar-note">当前 <b style="color:${strongest.color}">${esc(strongest.key)}（${strongest.score}/100）</b> 最突出，区块向「${esc(strongest.key)}」延伸 → 利好：<b>${favorMap[strongest.key] || '--'}</b></div>`;
    }
  }

  const TERM_TIPS = {
    '水助水 · 比劫帮身': '水日遇水命，如同朋友/同辈相助，自身能量充足，能稳稳驾驭离火行情（水火既济），适合顺势持股或分批低吸。',
    '金生水 · 印星护身': '金能生水，代表有贵人/现金流/防御垫护身，水命身旺可担大财，是逢低布局 AI/半导体的上佳吉日。',
    '火旺耗水 · 财多身弱': '火势过猛会蒸发消耗水气，代表行情过热追高容易被套（财多身弱），宜留足现金/SGOV 控仓防回撤。',
    '土克水 · 官杀压身': '土来克水，代表盘面易受政策/情绪压制而反复震荡，宜以守为攻、轻仓观察。',
    '水生木 · 食伤生财': '水生木、木再生火，代表资金通过成长/传媒分支间接联动离火，适合轻仓波段、快进快出。',
    '火气休囚': '离火板块当前普遍低于均线、动能偏弱，代表火运暂时休整，不宜重仓追涨，宜等企稳。',
    '火运当令': '离火板块处于强势主升期，AI/芯片领涨，水命可借势取财。',
    '离火暂歇 · 坎水蓄势待发': '离火指数偏低而水命得助，宜留足现金（SGOV）蓄势，分批轻仓低吸核心龙头。',
    '水火既济 · 稳中求财': '水能驾驭火、仓位与风控平衡，进退有度，适合稳健配置。',
    '亥水当令助水命': '21:00–23:00 为亥水时，恰逢美股开盘，五行水气最旺，最利水命投资者冷静下单。',
  };

  function renderVerdict(v) {
    const data = v ? {
      verdict: v.label,
      tone: v.tone,
      conclusion: v.summary,
      indicators: (v.dims || []).map((d) => ({
        title: d.name,
        status: d.conclusion,
        tone: d.tone,
        metric: d.value,
        rule: d.detail,
      })),
    } : null;
    renderVerdictCard({
      badgeId: 'lhBadge',
      scoreId: 'lhScore',
      gridId: 'lhGrid',
      summaryId: 'lhSummary',
      prefix: 'ui-verdict',
      data,
      scoreText: v ? `离火指数 ${v.fireIndex} / 100 · ${v.hexagram}` : '--',
    });
    // 为命理专业词挂上虚线下划线 + 纯 CSS 悬停浮层（不弹框）
    const grid = $('lhGrid');
    if (grid) {
      grid.querySelectorAll('.ui-verdict-pill').forEach((pill) => {
        const txt = pill.textContent.trim();
        if (TERM_TIPS[txt]) {
          pill.setAttribute('data-tip', TERM_TIPS[txt]);
          pill.setAttribute('tabindex', '0');
          pill.classList.add('lh-has-tip');
          const rect = pill.getBoundingClientRect();
          if (window.innerWidth - rect.right < 130) pill.classList.add('lh-tip-left');
          else if (rect.left < 130) pill.classList.add('lh-tip-right');
        }
      });
    }
  }

  function renderAlmanac(a, next5) {
    const badge = $('lhAlmBadge');
    const grid = $('lhAlmGrid');
    const strip = $('lh5DayStrip');
    if (!a || !grid) return;
    if (badge) {
      badge.className = `lh-alm-badge ${a.luckTone || 'warn'}`;
      badge.textContent = `${a.jianchu} · ${a.luckLevel}`;
    }
    grid.innerHTML = `
      <div class="lh-alm-box">
        <div class="lh-alm-k">今日公历 / 阴历干支</div>
        <div class="lh-alm-v">${esc(a.lunarText)}</div>
        <div class="lh-alm-sub">${esc(a.solarStr)} · <b>${esc(a.yearGz)}年(${esc(a.yearWx)})</b> · <b>${esc(a.dayGz)}日(${esc(a.dayWx + a.branchWx)})</b> · ${a.isHuangdao ? '黄道吉日' : '黑道平守'}</div>
      </div>
      <div class="lh-alm-box">
        <div class="lh-alm-k">水命（坎水 ☵）今日宜忌</div>
        <div class="lh-yiji">
          ${(a.yi || []).map((x) => `<span class="lh-pill yi">宜：${esc(x)}</span>`).join('')}
          ${(a.ji || []).map((x) => `<span class="lh-pill ji">忌：${esc(x)}</span>`).join('')}
        </div>
        <div class="lh-alm-sub">${esc(a.advice)}</div>
      </div>
      <div class="lh-alm-box">
        <div class="lh-alm-k">水命黄道吉时（金水旺时 · 美股联动）</div>
        <div class="lh-hours">
          ${(a.auspiciousHours || []).map((h) => `<div><b>${esc(h.name)}</b>（${esc(h.wx)}）：${esc(h.note)}</div>`).join('')}
        </div>
      </div>
    `;
    if (strip && Array.isArray(next5)) {
      strip.innerHTML = next5.map((d, idx) => `
        <div class="lh-day-item${idx === 0 ? ' today' : ''}">
          <div class="lh-day-top"><span>${idx === 0 ? '今日' : d.solarStr.slice(5)} · ${esc(d.dayGz)}</span><span class="${d.luckTone}">${esc(d.jianchu)}</span></div>
          <div class="lh-day-rel">${esc(d.waterRelation)}</div>
        </div>
      `).join('');
    }
  }

  function renderAssets(assets) {
    const grid = $('lhAssetsGrid');
    if (!grid || !Array.isArray(assets)) return;
    grid.innerHTML = assets.map((a) => {
      const isAct = activeSymbol === a.symbol;
      return `
        <div class="lh-asset-card${isAct ? ' active' : ''}" data-sym="${esc(a.symbol)}" title="点击展开/收起 K 线图">
          <div class="lh-asset-head">
            <div>
              <div class="lh-asset-name">${esc(a.name)} <span style="font-size:12px;color:#94a3b8">${esc(a.symbol)}</span></div>
              <div class="lh-asset-pillar">${esc(a.pillar)} · 五行属${esc(a.element)}</div>
            </div>
            <span class="lh-score-pill ${a.tone}">离火分 ${a.score}</span>
          </div>
          <div class="lh-bar-track"><div class="lh-bar-fill" style="width:${a.score}%;background:${a.color}"></div></div>
          <div class="lh-asset-price-row">
            <span class="lh-asset-price">$${a.price != null ? a.price.toFixed(2) : '--'}</span>
            <span class="lh-asset-chg ${toneCls(a.chg1dPct)}">${pctStr(a.chg1dPct, 2)}</span>
            <span class="lh-kline-hint">${isAct ? '收起 K 线 ▴' : '点开看 K 线 ▾'}</span>
          </div>
          <div class="lh-asset-foot">
            <span>20日 <b class="${toneCls(a.chg20dPct)}">${pctStr(a.chg20dPct, 1)}</b></span>
            <span>相对QQQ <b class="${toneCls(a.relQqq20dPct)}">${pctStr(a.relQqq20dPct, 1)}</b></span>
            <span>${esc(a.status)}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderKlinePanel() {
    const panel = $('lhKlinePanel');
    const wrap = $('lhKlineWrap');
    const title = $('lhKlineTitle');
    if (!panel || !wrap) return;
    panel.hidden = !activeSymbol;
    if (!activeSymbol || !state) return;
    const target = (state.assets || []).find((a) => a.symbol === activeSymbol);
    if (!target || !Array.isArray(target.hist) || target.hist.length < 2) {
      wrap.innerHTML = '<div class="liq-chart-empty">暂无 K 线历史数据</div>';
      return;
    }
    if (title) {
      const relTxt = target.relQqq20dPct != null ? pctStr(target.relQqq20dPct, 1) : '--';
      title.innerHTML = `${esc(target.name)}（${esc(target.symbol)} · ${esc(target.pillar)}）日线走势`
        + ` <span class="lh-score-pill ${target.tone}" style="margin-left:8px;vertical-align:middle">离火分 ${target.score}/100</span>`
        + ` <span style="font-size:12px;font-weight:500;color:#94a3b8;margin-left:6px">离火均分 ${state.fireIndex ?? '--'}/100 · 相对QQQ 20日 <b class="${toneCls(target.relQqq20dPct)}">${relTxt}</b></span>`;
    }
    const histWithScore = target.hist.map((p, i, arr) => {
      let sc = 50;
      if (p.m20 != null) sc += p.v > p.m20 ? 15 : -12;
      if (p.m60 != null) sc += p.v > p.m60 ? 15 : -12;
      if (i >= 20 && arr[i - 20]?.v > 0) {
        const chg20 = ((p.v / arr[i - 20].v) - 1) * 100;
        sc += Math.max(-15, Math.min(15, chg20 * 1.1));
      }
      sc = Math.max(5, Math.min(98, Math.round(sc)));
      const col = sc >= 68 ? '#f87171' : sc < 45 ? '#34d399' : '#f5b942';
      return { ...p, extra: `<span class="tt-dot" style="background:${col}"></span>当日离火分：<b style="color:${col}">${sc}/100</b>` };
    });
    renderDetailChart(
      wrap,
      { label: `${target.symbol} ${target.name}`, hist: histWithScore },
      {
        rangeMonths: klineMonths,
        overlayQQQ: showQqq,
        qqq: showQqq ? (state.qqqHist || null) : null,
        unit: '',
        digits: 2,
        showDailyChg: true,
        height: 250,
      }
    );
  }

  function renderCompare() {
    const wrap = $('lhCompareWrap');
    const titleEl = $('lhCompareTitle');
    const n = (state && Array.isArray(state.assets)) ? state.assets.length : 0;
    if (titleEl) titleEl.textContent = showQqq ? `离火${n ? ` ${n} 大` : ''}支柱 vs QQQ 归一化强弱对比` : `离火${n ? ` ${n} 大` : ''}支柱归一化强弱对比`;
    if (!state || !wrap) return;
    const series = [];
    if (showQqq && Array.isArray(state.qqqHist) && state.qqqHist.length >= 2) {
      series.push({ key: 'QQQ', label: 'QQQ（纳指100）', shortLabel: 'QQQ', color: '#ffffff', width: 2.0, dash: '4 2', prefix: '$', hist: state.qqqHist });
    }
    for (const a of state.assets || []) {
      if (Array.isArray(a.hist) && a.hist.length >= 2) {
        series.push({ key: a.symbol, label: `${a.symbol} ${a.name}`, shortLabel: a.symbol, color: a.color, width: 1.7, prefix: '$', hist: a.hist });
      }
    }
    renderCompareChart(wrap, series, {
      rangeMonths: compareMonths,
      H: 250,
      showLegend: true,
      ariaLabel: '九紫离火核心资产归一化强弱对比',
    });
  }

  function renderAll(data) {
    state = data;
    const livePill = $('livePill');
    const liveText = $('liveText');
    if (livePill && liveText) {
      livePill.className = data.stale ? 'live-pill stale' : 'live-pill ok';
      liveText.textContent = data.stale ? '缓存回退' : (data.cached ? '缓存命中' : '实时');
    }
    if (data.updatedAt && $('asof')) {
      $('asof').textContent = window.SiteHeader.formatAsof(new Date(data.updatedAt));
    }
    const errBanner = $('errBanner');
    if (errBanner) {
      if (Array.isArray(data.errors) && data.errors.length) {
        errBanner.hidden = false;
        errBanner.textContent = '部分数据源异常：' + data.errors.join(' | ');
      } else {
        errBanner.hidden = true;
      }
    }
    renderTicker(data);
    renderWuxingChart();
    renderVerdict(data.verdict);
    renderAlmanac(data.almanac, data.next5Days);
    renderAssets(data.assets || []);
    renderKlinePanel();
    renderCompare();
  }

  async function load(force = false) {
    const btn = $('refreshBtn');
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/lihuo' + (force ? '?refresh=1' : ''));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      renderAll(data);
    } catch (e) {
      const errBanner = $('errBanner');
      if (errBanner) { errBanner.hidden = false; errBanner.textContent = '加载失败：' + (e.message || e); }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  if ($('refreshBtn')) $('refreshBtn').addEventListener('click', () => load(true));
  if ($('qqqToggle')) {
    $('qqqToggle').addEventListener('click', () => {
      showQqq = !showQqq;
      $('qqqToggle').setAttribute('aria-pressed', String(showQqq));
      renderKlinePanel();
      renderCompare();
    });
  }
  $('lhAssetsGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.lh-asset-card[data-sym]');
    if (!card) return;
    const sym = card.dataset.sym;
    activeSymbol = activeSymbol === sym ? null : sym;
    if (state) renderAssets(state.assets || []);
    renderKlinePanel();
  });
  $('lhKlineClose').addEventListener('click', () => {
    activeSymbol = null;
    if (state) renderAssets(state.assets || []);
    renderKlinePanel();
  });
  $('lhKlineRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    klineMonths = Number(b.dataset.m) || 0;
    $('lhKlineRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderKlinePanel();
  });
  $('lhCompareRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    compareMonths = Number(b.dataset.m) || 0;
    $('lhCompareRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderCompare();
  });
  $('lhWxRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    wxMonths = Number(b.dataset.m) || 0;
    $('lhWxRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderWuxingChart();
  });

  if (typeof window.setPageGlossary === 'function') {
    window.setPageGlossary('九紫离火 · 五行生克与卦象枚举词典（确定性算法 · 非随机）', [
      { k: '算法原理（零 LLM / 确定性推演）', v: '每日由公历锚点精确推算天干地支与建除十二神，结合离火核心美股（NVDA/SOXX/TSLA/SMH/META/MSFT/GOOGL/ANT）相对 MA20/MA60 与 QQQ 的量化强弱分（0–100），按固定生克规则映射输出，每天自动更新。ANT（Anthropic）上市不足 20 个交易日时 20 日涨幅/相对 QQQ 暂缺，仅按可得的均线位置计分。' },
      { k: '水助水 · 比劫帮身 / 金生水 · 印星护身', v: '日干支属水或金时触发。水命自身能量充足或得印星护身，能稳健驾驭离火行情（水火既济），是分批低吸或顺势持股的有利窗口。' },
      { k: '火旺耗水 · 财多身弱 / 土克水 · 官杀压身', v: '日干支属火或土时触发。火旺易熬干坎水、土旺易克水压盘，代表追高易被套或震荡加剧，宜留足 SGOV 现金（金生水）控仓防守。' },
      { k: '水生木 · 食伤生财', v: '日干支属木时触发。水生木、木生火，代表资金通过成长/传媒分支间接联动离火，适合轻仓波段、见好就收。' },
      { k: '离火强弱分（火气休囚 vs 火运当令）', v: '离火总指数 <45 为「火气休囚」（板块低于均线、宜蓄势低吸）；45–64 为「温和震荡」；≥65 为「火运当令」（主升浪，水命顺势取财）。' },
      { k: '水火既济 vs 火水未济 vs 坎为水', v: '「水火既济」= 仓位与行情匹配、稳中求财；「火水未济」= 火过燥防追高回撤；「坎为水（离火暂歇）」= 离火休整、坎水留现金蓄势待发。' },
    ]);
  }

  document.addEventListener('site:moduleexpand', (e) => {
    const id = e.detail && e.detail.id;
    if (!state) return;
    if (id === 'lhWuxing') renderWuxingChart();
    else if (id === 'lhMonitor') renderKlinePanel();
    else if (id === 'lhCompare') renderCompare();
  });

  load(false);
})();
