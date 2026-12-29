/* 共享业务组件：本次反弹撤退雷达（SiteRetreatRadar）
 * 挂载于策略与风控模块 ③（#m5RetreatRadarBody），支持个人两融维保/杠杆本地配置与全维度诚实缺数展示。
 */
(function () {
  'use strict';

  const STORAGE_KEY = '__retreat_radar_user_v2';
  const escHtml = (s) => (window.App && window.App.dom ? window.App.dom.esc(s) : String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;'));

  function toNumOrNull(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function loadUserConfig(serverDefaults) {
    const base = {
      marginRatioPct: toNumOrNull(serverDefaults && serverDefaults.marginRatioPct),
      leverageX: toNumOrNull(serverDefaults && serverDefaults.leverageX),
    };
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return base;
      const m = toNumOrNull(saved.marginRatioPct);
      const l = toNumOrNull(saved.leverageX);
      return {
        marginRatioPct: m !== null ? Math.max(100, Math.min(999, m)) : base.marginRatioPct,
        leverageX: l !== null ? Math.max(0.5, Math.min(3.0, l)) : base.leverageX,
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
   * 仅基于用户主动填写的个人两融维保/杠杆（localStorage）重算第 4 维与总分；
   * 未填写时诚实保持 status: 'unconfigured'，绝不编造假账户数值。
   */
  function applyUserConfig(baseData, userCfg) {
    const data = JSON.parse(JSON.stringify(baseData));
    const cfg = loadUserConfig(userCfg || data.userConfig);
    data.userConfig = cfg;

    const dims = Array.isArray(data.dimensions) ? data.dimensions : [];
    const dim4 = dims.find((d) => d.id === 'premium_account');

    if (dim4 && Array.isArray(dim4.items)) {
      const mItem = dim4.items.find((i) => i.id === 'margin_ratio');
      if (mItem) {
        if (cfg.marginRatioPct !== null) {
          if (cfg.marginRatioPct < 220) { mItem.points = 4; mItem.status = 'hit'; }
          else if (cfg.marginRatioPct < 260) { mItem.points = 2; mItem.status = 'warn'; }
          else { mItem.points = 0; mItem.status = 'safe'; }
          mItem.reading = `维保 ${cfg.marginRatioPct.toFixed(1)}%${cfg.leverageX !== null ? ` / 杠杆 ${cfg.leverageX.toFixed(2)}x` : ''}`;
        } else {
          mItem.points = 0;
          mItem.status = 'unconfigured';
          mItem.reading = '未填写（点右上角配置）';
        }
      }
      dim4.score = dim4.items.reduce((a, b) => a + b.points, 0);
      dim4.hitCount = dim4.items.filter((i) => i.status === 'hit').length;
      dim4.warnCount = dim4.items.filter((i) => i.status === 'warn').length;
      dim4.missingCount = dim4.items.filter((i) => i.status === 'missing' || i.status === 'unconfigured').length;
      const r4 = dim4.maxScore > 0 ? dim4.score / dim4.maxScore : 0;
      dim4.tone = r4 >= 0.6 ? 'danger' : r4 >= 0.35 ? 'warn' : 'ok';
      const premItem = dim4.items.find((i) => i.id === 'etf_premium');
      const premHot = premItem && premItem.points >= 6;
      dim4.badge = `${dim4.hitCount}/${dim4.totalCount} 符合 · ${premHot ? '溢价适合还融' : (mItem && mItem.points > 0 ? '维保预警' : '结构平稳')}`;
      dim4.note = cfg.marginRatioPct === null
        ? (premHot ? '个人两融未配置 · 高溢价提供减融窗口' : '个人两融未配置（点右上角填写）')
        : mItem && mItem.points > 0
          ? `维保 ${cfg.marginRatioPct.toFixed(1)}% 偏紧 · 优先压缩融资敞口`
          : `两融维保 ${cfg.marginRatioPct.toFixed(1)}% 安全 · ${premHot ? '高溢价提供减融红利' : '结构平稳'}`;
    }

    data.rawScore = dims.reduce((a, d) => a + d.score, 0);
    data.redlineTriggered = Array.isArray(data.hardRedlines) && data.hardRedlines.some((r) => r.triggered);
    data.totalScore = data.redlineTriggered ? Math.max(data.rawScore, 60) : data.rawScore;
    data.triggeredCount = dims.reduce((a, d) => a + d.hitCount, 0);
    data.missingCount = dims.reduce((a, d) => a + (d.missingCount || 0), 0);
    data.gapToRedline = Math.max(0, 60 - data.totalScore);
    data.tier = resolveTier(data.tiers, data.totalScore);

    data.alertPill = data.totalScore >= 60
      ? (data.redlineTriggered && data.rawScore < 60 ? '触发硬红线 · 已强制破 60 分' : `已突破 60 分清融红线 (+${data.totalScore - 60} 分)`)
      : `距 60 分清融红线仅差 ${data.gapToRedline} 分`;

    const premText = dim4 && dim4.items && dim4.items[0] && dim4.items[0].points >= 6 ? '高溢价 ' : '';
    const levPhrase = cfg.leverageX !== null ? `从 ${cfg.leverageX.toFixed(2)}x 压至` : '压至';
    if (data.tier.id === 'black') {
      data.headline = '极度警戒 · 彻底清融并启动防守对冲';
      data.advice = `当前风险分 ${data.totalScore} 分已进入黑灯区，立即将融资杠杆${levPhrase} ≤1.0x 并酌情切换 20–30% 仓位至短债/现金。`;
    } else if (data.tier.id === 'red') {
      data.headline = '红灯触发 · 逢反弹清零融资，严守 1x 底仓';
      data.advice = `风险分 ${data.totalScore} 分${data.redlineTriggered ? '（触发清融硬红线）' : '已跨过 60 分红线'}，严格执行只清融资、不动 1x 底仓，把杠杆${levPhrase} 1.00x。`;
    } else if (data.tier.id === 'amber') {
      data.headline = '偏高警戒 · 趁反弹高溢价压降融资，绝不卖 1x 底仓';
      data.advice = `1x 底仓不动，趁反弹 + 513300 ${premText}分批卖券还款，把杠杆${levPhrase} ≤1.15x（距 60 分清融红线仅差 ${data.gapToRedline} 分）。`;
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

  function renderRiskMeter(data) {
    const dims = data.dimensions || [];
    const score = Math.max(0, Math.min(100, Number(data.totalScore) || 0));
    const tierTone = (data.tier && data.tier.tone) || 'warn';
    const tierPill = (data.tier && data.tier.pill) || '橙灯 · 压降融资';
    const subParts = [`5 维 · ${data.triggeredCount}/${data.totalConditions} 条件触发`];
    if (data.missingCount > 0) subParts.push(`${data.missingCount} 项待配/缺数`);

    const chipsHtml = dims.map((d) => {
      const pct = d.maxScore > 0 ? Math.max(0, Math.min(100, Math.round((d.score / d.maxScore) * 100))) : 0;
      const tone = d.tone || 'warn';
      const shortName = String(d.name || '').replace(/（.*?）/g, '').slice(0, 6);
      return `
        <div class="rr-meter-chip is-${escHtml(tone)}">
          <div class="rr-meter-chip-top">
            <span class="rr-meter-chip-name">${escHtml(shortName)}</span>
            <span class="rr-meter-chip-val"><strong>${escHtml(d.score)}</strong>/${escHtml(d.maxScore)}</span>
          </div>
          <div class="rr-meter-chip-bar"><i style="width:${pct}%"></i></div>
        </div>
      `;
    }).join('');

    return `
      <div class="rr-meter-panel is-${escHtml(tierTone)}">
        <div class="rr-meter-left">
          <div class="rr-meter-eyebrow">加权撤退警报分</div>
          <div class="rr-meter-score-line">
            <span class="rr-meter-num">${escHtml(data.totalScore)}</span>
            <span class="rr-meter-den">/100</span>
            <span class="rr-gauge-pill is-${escHtml(tierTone)}">● ${escHtml(tierPill)}</span>
          </div>
          <div class="rr-meter-sub">${escHtml(subParts.join(' · '))}</div>
        </div>
        <div class="rr-meter-right">
          <div class="rr-thermo-wrap" aria-label="撤退雷达总分 ${escHtml(data.totalScore)} / 100">
            <div class="rr-thermo-zones">
              <span class="rr-tz is-ok" style="width:35%">安全 0–34</span>
              <span class="rr-tz is-warn" style="width:25%">警戒 35–59</span>
              <span class="rr-tz is-danger" style="width:20%">红灯 60–79</span>
              <span class="rr-tz is-critical" style="width:20%">清融 80+</span>
            </div>
            <div class="rr-thermo-track">
              <div class="rr-thermo-fill is-${escHtml(tierTone)}" style="width:${score}%"></div>
              <span class="rr-thermo-tick" style="left:35%"></span>
              <span class="rr-thermo-tick is-redline" style="left:60%"></span>
              <span class="rr-thermo-tick" style="left:80%"></span>
              <span class="rr-thermo-pin is-${escHtml(tierTone)}" style="left:${score}%"></span>
            </div>
          </div>
          <div class="rr-meter-chips">${chipsHtml}</div>
        </div>
      </div>
    `;
  }

  function renderConditionRow(item) {
    const status = item.status || 'missing';
    let tagText = '✕ 未触发';
    if (status === 'hit') tagText = '✓ 符合';
    else if (status === 'warn') tagText = `△ ${item.statusLabel || '临界'}`;
    else if (status === 'missing') tagText = '◌ 数据欠缺';
    else if (status === 'unconfigured') tagText = '◌ 未配置';

    const ptsText = status === 'missing' || status === 'unconfigured' ? '暂不计分' : `+${item.points}分`;
    return `
      <div class="rr-cond-row is-${escHtml(status)}">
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
    const pct = dim.maxScore > 0 ? Math.max(0, Math.min(100, Math.round((dim.score / dim.maxScore) * 100))) : 0;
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
        <div class="rr-dim-progress"><i class="is-${escHtml(tone)}" style="width:${pct}%"></i></div>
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
              <span class="rr-legend-item"><span class="rr-dot rr-dot-hit"></span>符合撤退</span>
              <span class="rr-legend-item"><span class="rr-dot rr-dot-warn"></span>临界观察</span>
              <span class="rr-legend-item"><span class="rr-dot rr-dot-safe"></span>未触发</span>
              <span class="rr-legend-item"><span class="rr-dot rr-dot-missing"></span>缺数/未配</span>
            </div>
            <button type="button" class="rr-param-btn" data-rr-toggle aria-expanded="${paramsOpen ? 'true' : 'false'}">
              ⚙ 个人账户参数
            </button>
          </div>
        </div>

        <div class="rr-params" data-rr-params${paramsOpen ? '' : ' hidden'}>
          <div class="rr-field">
            <label for="rrMarginInput">两融维保比例 (%) · 仅存本机浏览器</label>
            <input id="rrMarginInput" type="number" step="0.1" min="100" max="999" placeholder="未配置（如 320.0）" value="${cfg.marginRatioPct !== null ? escHtml(cfg.marginRatioPct) : ''}">
          </div>
          <div class="rr-field">
            <label for="rrLevInput">当前账户杠杆 (x) · 选填</label>
            <input id="rrLevInput" type="number" step="0.01" min="0.5" max="3.0" placeholder="未配置（如 1.30）" value="${cfg.leverageX !== null ? escHtml(cfg.leverageX) : ''}">
          </div>
          <button type="button" class="rr-param-reset" data-rr-reset>清除配置</button>
        </div>

        <div class="rr-matrix-wrap">
          ${renderRiskMeter(data)}
          <div class="rr-matrix-grid">
            ${[bySlot.top, bySlot['mid-left'], bySlot['mid-right'], bySlot['bot-left'], bySlot['bot-right']].filter(Boolean).map(renderDimensionCard).join('')}
          </div>
        </div>

        ${renderFooter(data)}
      </div>
    `;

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
      const nextCfg = {
        marginRatioPct: toNumOrNull(mEl ? mEl.value : null),
        leverageX: toNumOrNull(lEl ? lEl.value : null),
      };
      if (nextCfg.marginRatioPct === null && nextCfg.leverageX === null) clearUserConfig();
      else saveUserConfig(nextCfg);
      render(host, rawData);
    };

    for (const sel of ['#rrMarginInput', '#rrLevInput']) {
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
