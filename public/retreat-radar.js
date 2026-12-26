/* 共享业务组件：本次反弹撤退雷达（SiteRetreatRadar）
 * 挂载于策略与风控模块 ②（#m5RetreatRadarBody），支持本地账户/情绪参数实时联动重算。
 */
(function () {
  'use strict';

  const STORAGE_KEY = '__retreat_radar_user_v1';
  const escHtml = (s) => (window.App && window.App.dom ? window.App.dom.esc(s) : String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;'));

  function loadUserConfig(serverDefaults) {
    const base = {
      marginRatioPct: serverDefaults && Number.isFinite(Number(serverDefaults.marginRatioPct)) ? Number(serverDefaults.marginRatioPct) : 413.7,
      leverageX: serverDefaults && Number.isFinite(Number(serverDefaults.leverageX)) ? Number(serverDefaults.leverageX) : 1.32,
      thanksLevel: serverDefaults && Number.isFinite(Number(serverDefaults.thanksLevel)) ? Number(serverDefaults.thanksLevel) : 0,
      bragLevel: serverDefaults && Number.isFinite(Number(serverDefaults.bragLevel)) ? Number(serverDefaults.bragLevel) : 0,
    };
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return base;
      return {
        marginRatioPct: Number.isFinite(Number(saved.marginRatioPct)) ? Math.max(100, Math.min(999, Number(saved.marginRatioPct))) : base.marginRatioPct,
        leverageX: Number.isFinite(Number(saved.leverageX)) ? Math.max(0.5, Math.min(3.0, Number(saved.leverageX))) : base.leverageX,
        thanksLevel: Number(saved.thanksLevel) >= 3 ? 3 : Number(saved.thanksLevel) >= 1 ? 1 : 0,
        bragLevel: Number(saved.bragLevel) >= 3 ? 3 : Number(saved.bragLevel) >= 1 ? 1 : 0,
      };
    } catch {
      return base;
    }
  }

  function saveUserConfig(cfg) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch { /* 隐私模式忽略 */ }
  }

  function clearUserConfig() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch { /* ignore */ }
  }

  function resolveTier(tiers, score) {
    const list = Array.isArray(tiers) ? tiers : [];
    for (const t of list) {
      if (score >= t.min && score <= t.max) return t;
    }
    return list[list.length - 1] || { id: 'amber', name: '橙灯压融', pill: '橙灯 · 压降融资', tone: 'warn' };
  }

  /**
   * 结合本地可调参数（两融维保、杠杆、社群感恩/晒单）实时重算第 4、5 维、总分、硬红线与实盘建议
   */
  function applyUserConfig(baseData, userCfg) {
    const data = JSON.parse(JSON.stringify(baseData));
    const cfg = loadUserConfig(userCfg || data.userConfig);
    data.userConfig = cfg;

    const dims = Array.isArray(data.dimensions) ? data.dimensions : [];
    const dim4 = dims.find((d) => d.id === 'premium_account');
    const dim5 = dims.find((d) => d.id === 'sentiment');

    if (dim4 && Array.isArray(dim4.items)) {
      const mItem = dim4.items.find((i) => i.id === 'margin_ratio');
      if (mItem) {
        if (cfg.marginRatioPct < 220) { mItem.points = 4; mItem.status = 'hit'; }
        else if (cfg.marginRatioPct < 260) { mItem.points = 2; mItem.status = 'warn'; }
        else { mItem.points = 0; mItem.status = 'safe'; }
        mItem.reading = `维保 ${cfg.marginRatioPct.toFixed(1)}% / 杠杆 ${cfg.leverageX.toFixed(2)}x`;
      }
      dim4.score = dim4.items.reduce((a, b) => a + b.points, 0);
      dim4.hitCount = dim4.items.filter((i) => i.status === 'hit').length;
      dim4.warnCount = dim4.items.filter((i) => i.status === 'warn').length;
      const r4 = dim4.maxScore > 0 ? dim4.score / dim4.maxScore : 0;
      dim4.tone = r4 >= 0.6 ? 'danger' : r4 >= 0.35 ? 'warn' : 'ok';
      const premItem = dim4.items.find((i) => i.id === 'etf_premium');
      const premHot = premItem && premItem.points >= 6;
      dim4.badge = `${dim4.hitCount}/${dim4.totalCount} 符合 · ${premHot ? '溢价适合还融' : (mItem && mItem.points > 0 ? '维保预警' : '结构平稳')}`;
      dim4.note = mItem && mItem.points > 0
        ? `维保 ${cfg.marginRatioPct.toFixed(1)}% 偏紧 · 优先压缩融资敞口`
        : premHot
          ? `两融维保 ${cfg.marginRatioPct.toFixed(1)}% 安全 · 高溢价提供减融红利`
          : `维保 ${cfg.marginRatioPct.toFixed(1)}% 安全 · 场内溢价与仓位平稳`;
    }

    if (dim5 && Array.isArray(dim5.items)) {
      const tItem = dim5.items.find((i) => i.id === 'community_thanks');
      const bItem = dim5.items.find((i) => i.id === 'community_brag');
      if (tItem) {
        tItem.points = cfg.thanksLevel;
        tItem.status = cfg.thanksLevel >= 3 ? 'hit' : cfg.thanksLevel >= 1 ? 'warn' : 'safe';
        tItem.reading = cfg.thanksLevel >= 3 ? '高位集中爆发 (>1.5%)' : cfg.thanksLevel >= 1 ? '情绪升温 · 临界观察' : '未见顶狂热 · 偏温和';
      }
      if (bItem) {
        bItem.points = cfg.bragLevel;
        bItem.status = cfg.bragLevel >= 3 ? 'hit' : cfg.bragLevel >= 1 ? 'warn' : 'safe';
        bItem.reading = cfg.bragLevel >= 3 ? '高位晒单集中爆发' : cfg.bragLevel >= 1 ? '局部躁动 · 临界观察' : '氛围仍偏谨慎';
      }
      dim5.score = dim5.items.reduce((a, b) => a + b.points, 0);
      dim5.hitCount = dim5.items.filter((i) => i.status === 'hit').length;
      dim5.warnCount = dim5.items.filter((i) => i.status === 'warn').length;
      const r5 = dim5.maxScore > 0 ? dim5.score / dim5.maxScore : 0;
      dim5.tone = r5 >= 0.6 ? 'danger' : r5 >= 0.35 ? 'warn' : 'ok';
      dim5.badge = `${dim5.hitCount}/${dim5.totalCount} 符合 · ${dim5.hitCount > 0 ? '情绪偏热' : '尚未见顶狂热'}`;
    }

    // 重算红线 #3（若溢价 > 20% 且社群爆发则触发）
    const rl3 = Array.isArray(data.hardRedlines) ? data.hardRedlines.find((r) => r.index === 3) : null;
    if (rl3 && !rl3.triggered && (cfg.thanksLevel >= 3 || cfg.bragLevel >= 3)) {
      const m = String(rl3.liveNote || '').match(/溢价\s*\+?([\d.]+)%/);
      const premVal = m ? Number(m[1]) : 0;
      if (premVal > 20) rl3.triggered = true;
    }

    data.rawScore = dims.reduce((a, d) => a + d.score, 0);
    data.redlineTriggered = Array.isArray(data.hardRedlines) && data.hardRedlines.some((r) => r.triggered);
    data.totalScore = data.redlineTriggered ? Math.max(data.rawScore, 60) : data.rawScore;
    data.triggeredCount = dims.reduce((a, d) => a + d.hitCount, 0);
    data.gapToRedline = Math.max(0, 60 - data.totalScore);
    data.tier = resolveTier(data.tiers, data.totalScore);

    data.alertPill = data.totalScore >= 60
      ? (data.redlineTriggered && data.rawScore < 60 ? '触发硬红线 · 已强制破 60 分' : `已突破 60 分清融红线 (+${data.totalScore - 60} 分)`)
      : `距 60 分清融红线仅差 ${data.gapToRedline} 分`;

    const premText = dim4 && dim4.items && dim4.items[0] && dim4.items[0].points >= 6 ? '高溢价 ' : '';
    if (data.tier.id === 'black') {
      data.headline = '极度警戒 · 彻底清融并启动防守对冲';
      data.advice = `当前风险分 ${data.totalScore} 分已进入黑灯区，立即将杠杆从 ${cfg.leverageX.toFixed(2)}x 清零至 ≤1.0x 并酌情切换 20–30% 仓位至短债/现金。`;
    } else if (data.tier.id === 'red') {
      data.headline = '红灯触发 · 逢反弹清零融资，严守 1x 底仓';
      data.advice = `风险分 ${data.totalScore} 分${data.redlineTriggered ? '（触发清融硬红线）' : '已跨过 60 分红线'}，严格执行只清融资、不动 1x 底仓，把杠杆从 ${cfg.leverageX.toFixed(2)}x 压至 1.00x。`;
    } else if (data.tier.id === 'amber') {
      data.headline = '偏高警戒 · 趁反弹高溢价压降融资，绝不卖 1x 底仓';
      data.advice = `1x 底仓不动，趁反弹 + 513300 ${premText}分批卖券还款，把杠杆从 ${cfg.leverageX.toFixed(2)}x 压至 ≤1.15x（距 60 分清融红线仅差 ${data.gapToRedline} 分）。`;
    } else {
      data.headline = '安全进攻区 · 宏观与趋势共振，稳持底仓顺势进攻';
      data.advice = `当前风险分仅 ${data.totalScore} 分处于绿灯区，稳持 1x 底仓并可按纪律保持 1.3–1.8x 进攻弹性，紧盯 60 分清融红线。`;
    }
    return data;
  }

  function polarToCartesian(cx, cy, r, deg) {
    const rad = ((deg - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function describeArc(cx, cy, r, startDeg, endDeg) {
    const start = polarToCartesian(cx, cy, r, startDeg);
    const end = polarToCartesian(cx, cy, r, endDeg);
    const sweep = Math.max(0.1, endDeg - startDeg);
    const largeArc = sweep > 180 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  }

  function renderGaugeSvg(data) {
    // 5 个扇区按顺时针分布：顶(宏观30%) -> 右(微观20%) -> 右下(情绪10%) -> 左下(溢价15%) -> 左(技术25%)
    const byId = Object.create(null);
    for (const d of data.dimensions || []) byId[d.id] = d;
    const order = ['macro', 'micro', 'sentiment', 'premium_account', 'trend'];
    const gapDeg = 6;
    const usableDeg = 360 - gapDeg * order.length;
    let cursor = -54; // 让 30% 宏观扇区居中在正上方 (-54° 到 +54°)
    const cx = 109;
    const cy = 109;
    const r = 92;

    const bgPaths = [];
    const valPaths = [];
    for (const id of order) {
      const dim = byId[id];
      const w = dim ? dim.weightPct : 20;
      const span = (usableDeg * w) / 100;
      const startDeg = cursor;
      const endDeg = cursor + span;
      bgPaths.push(`<path class="rr-arc-bg" d="${describeArc(cx, cy, r, startDeg, endDeg)}"></path>`);
      const pct = dim && dim.maxScore > 0 ? Math.max(0, Math.min(1, dim.score / dim.maxScore)) : 0;
      if (pct > 0.02) {
        const valEnd = startDeg + Math.max(2, span * pct);
        const tone = dim ? dim.tone : 'warn';
        valPaths.push(`<path class="rr-arc-val is-${escHtml(tone)}" d="${describeArc(cx, cy, r, startDeg, valEnd)}"></path>`);
      }
      cursor = endDeg + gapDeg;
    }

    const tierTone = (data.tier && data.tier.tone) || 'warn';
    const tierPill = (data.tier && data.tier.pill) || '橙灯 · 压降融资';

    return `
      <div class="rr-gauge-wrap">
        <svg class="rr-gauge-svg" viewBox="0 0 218 218" aria-label="撤退雷达总分 ${escHtml(data.totalScore)} / 100">
          <circle class="rr-gauge-inner" cx="${cx}" cy="${cy}" r="76"></circle>
          ${bgPaths.join('')}
          ${valPaths.join('')}
        </svg>
        <div class="rr-gauge-center">
          <div class="rr-gauge-label">加权撤退警报分</div>
          <div class="rr-gauge-score">
            <span class="rr-gauge-num">${escHtml(data.totalScore)}</span>
            <span class="rr-gauge-den">/100</span>
          </div>
          <div class="rr-gauge-pill is-${escHtml(tierTone)}">● ${escHtml(tierPill)}</div>
          <div class="rr-gauge-sub">5 维 · ${escHtml(data.triggeredCount)}/${escHtml(data.totalConditions)} 条件已触发</div>
        </div>
      </div>
    `;
  }

  function renderConditionRow(item) {
    const status = item.status || 'safe';
    const tagText = status === 'hit'
      ? '✓ 符合'
      : status === 'warn'
        ? `△ ${item.statusLabel || '临界'}`
        : '✕ 未触发';
    const ptsText = `+${item.points}分`;
    return `
      <div class="rr-cond-row">
        <span class="rr-cond-tag is-${escHtml(status)}">${escHtml(tagText)}</span>
        <span class="rr-cond-title" title="${escHtml(item.title)}">${escHtml(item.title)}</span>
        <span class="rr-cond-val">
          <span>${escHtml(item.reading)}</span>
          <span>·</span>
          <span class="rr-cond-pts is-${escHtml(status)}">${escHtml(ptsText)}</span>
        </span>
      </div>
    `;
  }

  function renderDimensionCard(dim) {
    if (!dim) return '';
    const tone = dim.tone || 'warn';
    return `
      <article class="rr-dim-card is-${escHtml(tone)}" data-dim="${escHtml(dim.id)}">
        <div class="rr-dim-top">
          <div class="rr-dim-title-wrap">
            <span class="rr-dim-weight">权重 ${escHtml(dim.weightPct)}%</span>
            <h3 class="rr-dim-name">${escHtml(dim.name)}</h3>
          </div>
          <span class="rr-dim-badge">${escHtml(dim.badge)}</span>
        </div>
        <div class="rr-dim-score-row">
          <div class="rr-dim-score">
            <strong>${escHtml(dim.score)}</strong>
            <span>/ ${escHtml(dim.maxScore)} 风险分</span>
          </div>
          <div class="rr-dim-note">${escHtml(dim.note)}</div>
        </div>
        <div class="rr-dim-list">
          ${(dim.items || []).map(renderConditionRow).join('')}
        </div>
      </article>
    `;
  }

  function renderFooter(data) {
    const tierId = data.tier ? data.tier.id : 'amber';
    const tierTone = data.tier ? data.tier.tone : 'warn';
    const ladderHtml = (data.tiers || []).map((t) => `
      <div class="rr-tier-box is-${escHtml(t.tone)}${t.id === tierId ? ' is-active' : ''}">
        <div class="rr-tier-name">${escHtml(t.shortName)}</div>
        <div class="rr-tier-meta">${escHtml(t.range)} · ${escHtml(t.leverageHint)}</div>
      </div>
    `).join('');

    const pointerText = data.totalScore >= 60
      ? `▲ 今日 ${data.totalScore} 分 · 已触发红线 / 严守清融纪律`
      : `▲ 今日 ${data.totalScore} 分 · 距 60 分红线仅 ${data.gapToRedline} 分`;

    const redlinesHtml = (data.hardRedlines || []).map((r) => {
      const stateCls = r.triggered ? 'is-triggered' : r.near ? 'is-near' : 'is-safe';
      const stateText = r.triggered ? '已触发' : r.near ? '临界关注' : '未触发';
      return `
        <div class="rr-redline-item${r.triggered ? ' is-triggered' : ''}">
          <span class="rr-redline-idx">${escHtml(r.index)}</span>
          <div class="rr-redline-body">
            <div class="rr-redline-text"><strong>${escHtml(r.title)}：</strong>${escHtml(r.rule)}</div>
            <div class="rr-redline-meta">
              <span>${escHtml(r.liveNote)}</span>
              <span class="rr-redline-state ${stateCls}">${stateText}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');

    const bt = data.backtest || {};
    const safeRate = Number.isFinite(bt.safeWinRatePct) ? `${bt.safeWinRatePct.toFixed(1)}%` : '--';
    const safeSub = bt.available && bt.safeTotal
      ? `${bt.safeWins}/${bt.safeTotal} 真反转 · 均涨 ${bt.safeAvgGainPct >= 0 ? '+' : ''}${bt.safeAvgGainPct}%`
      : '样本不足';
    const redRate = Number.isFinite(bt.redAvoidRatePct) ? `${bt.redAvoidRatePct.toFixed(1)}%` : '--';
    const redSub = bt.available && bt.redAvoidTotal
      ? `${bt.redAvoidHits}/${bt.redAvoidTotal} 真二次探底 · 均跌 ${bt.redAvgDipPct}%`
      : '样本不足';
    const mddVal = Number.isFinite(bt.dynamicMddPct) ? `${bt.dynamicMddPct.toFixed(1)}%` : '--';
    const mddSub = Number.isFinite(bt.static18xMddPct) ? `对比 1.8x 死扛 ${bt.static18xMddPct.toFixed(1)}%` : '日线统计中';
    const calmarVal = Number.isFinite(bt.static18xCalmar) && Number.isFinite(bt.dynamicCalmar)
      ? `${bt.static18xCalmar.toFixed(2)}→${bt.dynamicCalmar.toFixed(2)}`
      : '--';
    const calmarSub = Number.isFinite(bt.dynamicCagrPct) && Number.isFinite(bt.base1xCagrPct)
      ? `年化 +${bt.dynamicCagrPct.toFixed(1)}% vs 1x +${bt.base1xCagrPct.toFixed(1)}%`
      : '日线统计中';

    return `
      <div class="rr-footer-grid">
        <section class="rr-foot-card">
          <div class="rr-foot-head">
            <h3 class="rr-foot-title">四档加权行动阶梯（只调杠杆，轻不动 1x 底仓）</h3>
            <span class="rr-foot-sub">当前落点：${escHtml(data.totalScore)} 分</span>
          </div>
          <div class="rr-ladder">${ladderHtml}</div>
          <div class="rr-ladder-pointer is-${escHtml(tierTone)}">${escHtml(pointerText)}</div>
          <div class="rr-advice-box is-${escHtml(tierTone)}">
            <strong>实盘建议：</strong>${escHtml(data.advice)}
          </div>
        </section>

        <section class="rr-foot-card">
          <div class="rr-foot-head">
            <h3 class="rr-foot-title">本次反弹「明确撤退 / 清零融资」三条硬红线</h3>
            <span class="rr-foot-sub">触发任一条即破 60 分</span>
          </div>
          <div class="rr-redlines">${redlinesHtml}</div>
        </section>

        <section class="rr-foot-card">
          <div class="rr-foot-head">
            <h3 class="rr-foot-title">${escHtml(bt.years || 9)} 年历史反弹实测（${escHtml(bt.yearSpan || '2017–2026')}）</h3>
            <span class="rr-foot-sub">${escHtml(bt.sampleCount || 0)} 次大跌后反弹样本</span>
          </div>
          <div class="rr-bt-grid">
            <div class="rr-bt-cell">
              <span class="rr-bt-k">安全区 (&lt;35分) 胜率</span>
              <span class="rr-bt-v is-ok">${escHtml(safeRate)}</span>
              <span class="rr-bt-sub">${escHtml(safeSub)}</span>
            </div>
            <div class="rr-bt-cell">
              <span class="rr-bt-k">红灯 (≥60分) 避坑率</span>
              <span class="rr-bt-v is-danger">${escHtml(redRate)}</span>
              <span class="rr-bt-sub">${escHtml(redSub)}</span>
            </div>
            <div class="rr-bt-cell">
              <span class="rr-bt-k">${escHtml(bt.years || 9)}年最大回撤对比</span>
              <span class="rr-bt-v is-accent">${escHtml(mddVal)}</span>
              <span class="rr-bt-sub">${escHtml(mddSub)}</span>
            </div>
            <div class="rr-bt-cell">
              <span class="rr-bt-k">${escHtml(bt.years || 9)}年卡玛比率跃升</span>
              <span class="rr-bt-v is-ok">${escHtml(calmarVal)}</span>
              <span class="rr-bt-sub">${escHtml(calmarSub)}</span>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  function render(host, rawData) {
    if (!host) return;
    if (!rawData || rawData.available === false) {
      host.innerHTML = `
        <div class="rr-root">
          <div class="rr-empty">
            <div class="rr-empty-title">本次反弹撤退雷达暂不可用</div>
            <div class="rr-empty-sub">${escHtml((rawData && rawData.error) || '本地缓存尚未就绪，请点击顶部刷新按钮重新拉取数据')}</div>
          </div>
        </div>
      `;
      return;
    }

    const paramsOpen = host.dataset.rrParamsOpen === '1';
    const data = applyUserConfig(rawData);
    const snap = data.snapshotSummary || {};
    const tierTone = (data.tier && data.tier.tone) || 'warn';
    const snapMeta = [
      `实盘快照 ${data.asOf && data.asOf.snapshot ? data.asOf.snapshot : '--'}`,
      `(美股 ${data.asOf && data.asOf.us ? data.asOf.us.slice(5) : '--'} · A股 ${data.asOf && data.asOf.cn ? data.asOf.cn.slice(5) : '--'})`,
      Number.isFinite(snap.qqqClose) ? `QQQ $${snap.qqqClose.toFixed(2)}` : null,
      Number.isFinite(snap.recentReboundPct) ? `(自 ${snap.recentLowDate || '低点'} 反弹 +${snap.recentReboundPct.toFixed(1)}%，距前高 ${snap.distFromHighPct.toFixed(1)}%)` : null,
    ].filter(Boolean).join(' · ');

    const bySlot = Object.create(null);
    for (const d of data.dimensions || []) bySlot[d.slot] = d;
    const cfg = data.userConfig || {};

    host.innerHTML = `
      <div class="rr-root">
        <div class="rr-head">
          <div class="rr-head-left">
            <div class="rr-eyebrow">
              <span class="rr-eyebrow-dot is-${escHtml(tierTone)}"></span>
              <span>REBOUND RETREAT RADAR · 多维加权撤退判定 · ${escHtml(snapMeta)}</span>
            </div>
            <div class="rr-title-row">
              <h2 class="rr-title">本次反弹撤退雷达：${escHtml(data.headline)}</h2>
              <span class="rr-alert-pill is-${escHtml(tierTone)}">${escHtml(data.alertPill)}</span>
            </div>
          </div>
          <div class="rr-head-right">
            <div class="rr-legend" aria-label="状态图例">
              <span class="rr-legend-item"><span class="rr-dot rr-dot-hit"></span>符合撤退条件</span>
              <span class="rr-legend-item"><span class="rr-dot rr-dot-warn"></span>临界观察</span>
              <span class="rr-legend-item"><span class="rr-dot rr-dot-safe"></span>未触发/安全</span>
            </div>
            <button type="button" class="rr-param-btn" data-rr-toggle aria-expanded="${paramsOpen ? 'true' : 'false'}">
              ⚙ 账户/情绪参数
            </button>
          </div>
        </div>

        <div class="rr-params" data-rr-params${paramsOpen ? '' : ' hidden'}>
          <div class="rr-field">
            <label for="rrMarginInput">两融维保比例 (%)</label>
            <input id="rrMarginInput" type="number" step="0.1" min="100" max="999" value="${escHtml(cfg.marginRatioPct)}">
          </div>
          <div class="rr-field">
            <label for="rrLevInput">当前账户杠杆 (x)</label>
            <input id="rrLevInput" type="number" step="0.01" min="0.5" max="3.0" value="${escHtml(cfg.leverageX)}">
          </div>
          <div class="rr-field">
            <label for="rrThanksSelect">社群高位「感恩潮」</label>
            <select id="rrThanksSelect">
              <option value="0"${cfg.thanksLevel === 0 ? ' selected' : ''}>未触发 (+0分)</option>
              <option value="1"${cfg.thanksLevel === 1 ? ' selected' : ''}>临界升温 (+1分)</option>
              <option value="3"${cfg.thanksLevel === 3 ? ' selected' : ''}>高位爆发 (+3分)</option>
            </select>
          </div>
          <div class="rr-field">
            <label for="rrBragSelect">高位「晒翻倍 / 嘲讽踏空」</label>
            <select id="rrBragSelect">
              <option value="0"${cfg.bragLevel === 0 ? ' selected' : ''}>未触发 (+0分)</option>
              <option value="1"${cfg.bragLevel === 1 ? ' selected' : ''}>局部躁动 (+1分)</option>
              <option value="3"${cfg.bragLevel === 3 ? ' selected' : ''}>集中爆发 (+3分)</option>
            </select>
          </div>
          <button type="button" class="rr-param-reset" data-rr-reset>恢复默认</button>
        </div>

        <div class="rr-radial">
          <div class="rr-row-top">
            ${renderDimensionCard(bySlot.top)}
          </div>
          <div class="rr-stem-top" aria-hidden="true"></div>
          <div class="rr-row-mid">
            <div class="rr-mid-left">${renderDimensionCard(bySlot['mid-left'])}</div>
            <div class="rr-hub">${renderGaugeSvg(data)}</div>
            <div class="rr-mid-right">${renderDimensionCard(bySlot['mid-right'])}</div>
          </div>
          <div class="rr-branch-bottom" aria-hidden="true"></div>
          <div class="rr-row-bot">
            ${renderDimensionCard(bySlot['bot-left'])}
            ${renderDimensionCard(bySlot['bot-right'])}
          </div>
        </div>

        ${renderFooter(data)}
      </div>
    `;

    // 绑定参数开关与本地实时重算事件
    const toggleBtn = host.querySelector('[data-rr-toggle]');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const nextOpen = host.dataset.rrParamsOpen !== '1';
        host.dataset.rrParamsOpen = nextOpen ? '1' : '0';
        const panel = host.querySelector('[data-rr-params]');
        if (panel) panel.hidden = !nextOpen;
        toggleBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      });
    }

    const syncFromInputs = () => {
      const mEl = host.querySelector('#rrMarginInput');
      const lEl = host.querySelector('#rrLevInput');
      const tEl = host.querySelector('#rrThanksSelect');
      const bEl = host.querySelector('#rrBragSelect');
      const nextCfg = {
        marginRatioPct: Number(mEl ? mEl.value : cfg.marginRatioPct),
        leverageX: Number(lEl ? lEl.value : cfg.leverageX),
        thanksLevel: Number(tEl ? tEl.value : cfg.thanksLevel),
        bragLevel: Number(bEl ? bEl.value : cfg.bragLevel),
      };
      saveUserConfig(nextCfg);
      render(host, rawData);
    };

    for (const sel of ['#rrMarginInput', '#rrLevInput', '#rrThanksSelect', '#rrBragSelect']) {
      const el = host.querySelector(sel);
      if (el) el.addEventListener('change', syncFromInputs);
    }

    const resetBtn = host.querySelector('[data-rr-reset]');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        clearUserConfig();
        render(host, rawData);
      });
    }
  }

  window.SiteRetreatRadar = {
    STORAGE_KEY,
    applyUserConfig,
    render,
  };
})();
