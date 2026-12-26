'use strict';

/**
 * 统一决策事实快照（WorldState）与零 Token 状态变化检测（diffFacts）：
 *   - buildWorldState()：纯本地读 SQLite kv + cache-registry + market-hub（零网络请求、毫秒级），
 *     将全站数 MB 原始缓存压缩为 ~2KB 结构化信号事实；
 *   - diffFacts(prev, curr, dailyPlan)：纯 JS 0 Token 哨兵，精准识别交易信号跃迁、策略冲突、
 *     Plan 动态阈值命中与工程数据源陈旧/连续故障。
 */

const crypto = require('crypto');
const db = require('../db');
const cacheRegistry = require('../cache-registry');
const marketHub = require('./market-hub');
const { evaluateStrategy } = require('../strategies');
const { premiumCorridors } = require('../etf-v2-factors.config');

function r2(n) {
  return Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null;
}

function readKv(key) {
  try {
    const row = db.kvGet(key);
    return row && row.value != null ? row.value : null;
  } catch {
    return null;
  }
}

function detectSession(nowMs = Date.now()) {
  const bjt = new Date(nowMs + 8 * 3600 * 1000);
  const dow = bjt.getUTCDay();
  const mins = bjt.getUTCHours() * 60 + bjt.getUTCMinutes();
  if (dow === 0 || dow === 6) return 'weekend';
  if (mins >= 9 * 60 + 15 && mins < 11 * 60 + 35) return 'cn_am';
  if (mins >= 13 * 60 && mins <= 15 * 60 + 5) return 'cn_pm';
  if (mins >= 21 * 60 + 15 || mins < 4 * 60 + 15) return 'us_live';
  if (mins >= 15 * 60 + 5 && mins < 21 * 60 + 15) return 'inter_session';
  return 'pre_cn';
}

function toneToSignal(tone) {
  if (tone === 'up') return 'bullish';
  if (tone === 'down') return 'bearish';
  return 'neutral';
}

/** 从全站持久化快照组装 ~2KB 统一决策事实（支持注入 overrides 方便离线测试） */
function buildWorldState({ now = Date.now(), overrides = null } = {}) {
  const get = (key) => (overrides && Object.prototype.hasOwnProperty.call(overrides, key) ? overrides[key] : readKv(key));

  const m5 = get('m5-state');
  const q3 = get('qqq-top3-strategy-v8') || get('qqq-top3-strategy');
  const etf = get('etf');
  const vol = get('vol-snapshot');
  const fng = get('fear-greed');
  const cdQqqRaw = get('chandong-sym-QQQ') || get('chandong-QQQ');
  const cdQqq = cdQqqRaw?.payload || cdQqqRaw;
  const cdBreadth = get('chandong-breadth-v1') || get('chandong-breadth');
  const cta = get('cta');
  const leading = get('leading');
  const liq = get('liquidity');
  const fed = get('fed');
  const bb = get('buybacks');
  const comm = get('commodities');
  const rally = get('rally-driver-v1');

  const cacheSum = overrides?.cacheSummary || cacheRegistry.summary();
  const srcHealth = overrides?.sourceHealth || marketHub.getSourceHealth();

  const session = detectSession(now);
  const isQuietSession = session === 'weekend' || session === 'pre_cn';

  // 挑出超过有效阈值的陈旧核心模块（m5-state TTL 仅 2m，需按交易时段放宽防假陈旧）
  const CORE_WATCH_KEYS = new Set(['m5-state', 'etf', 'vol-snapshot', 'liquidity', 'fed', 'buybacks', 'cta', 'leading', 'commodities']);
  function effectiveStaleLimitMs(m) {
    const base = m.ttlMs ? m.ttlMs * 2.5 : null;
    if (!base) return null;
    if (m.key === 'm5-state') {
      // M5+ TTL 2m 过短（5m 即报警），交易时段至少 15m、休市/周末放宽至 2h
      return isQuietSession ? 2 * 3600 * 1000 : Math.max(base, 15 * 60 * 1000);
    }
    return base;
  }

  const staleCoreModules = (cacheSum.modules || [])
    .filter((m) => {
      if (!CORE_WATCH_KEYS.has(m.key)) return false;
      if (!m.has) return true;
      const limitMs = effectiveStaleLimitMs(m);
      return limitMs != null && m.ageMs != null && m.ageMs > limitMs;
    })
    .map((m) => ({
      key: m.key,
      label: m.label,
      has: m.has,
      ageMin: m.ageMs != null ? Math.round(m.ageMs / 60000) : null,
      ttlMin: m.ttlMs != null ? Math.round(m.ttlMs / 60000) : null,
    }));

  const coreSignals = {};

  // 1. M5+ 五档仓位
  if (m5 && m5.signal) {
    const s = m5.signal;
    const ev = evaluateStrategy('m5_tier', {
      state: { t1: s.t1, t2: s.t2, m1: s.m1, m2: s.m2, m3: s.m3, tacticalHits: m5.momentum?.tacticalHits || 0, asOf: m5.asOf?.qqq },
    });
    coreSignals.m5_tier = {
      signal: ev.ok ? ev.signal : (s.tier <= 3 ? 'bullish' : s.tier === 4 ? 'neutral' : 'bearish'),
      tier: s.tier,
      tierName: s.tierName || null,
      target: s.target || null,
      exposure: ev.ok ? ev.exposure : null,
      qqqBeta: ev.ok ? ev.metrics?.qqqEquivalentBeta : null,
      qqqClose: r2(m5.market?.qqq?.close),
      qqqMa200: r2(m5.market?.qqq?.ma200),
      tqqqVol30: r2(m5.market?.tqqq?.vol30),
    };
  }

  // 2. QQQ 三大稳健策略（四档阶梯波段）
  if (q3 && q3.latest && q3.latest.strategies) {
    const st = q3.latest.strategies;
    const exps = {
      supertrend: st.supertrend?.positionPct ?? null,
      ma50_20: st.ma50_20?.positionPct ?? null,
      turtle: st.turtle?.positionPct ?? null,
    };
    const vals = Object.values(exps).filter((v) => v != null);
    const avgExp = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    const bullCnt = ['supertrend', 'ma50_20', 'turtle'].filter((k) => st[k]?.signal === 'long').length;
    const bearCnt = ['supertrend', 'ma50_20', 'turtle'].filter((k) => st[k]?.signal === 'short').length;
    coreSignals.qqq_top3 = {
      signal: bullCnt >= 2 ? 'bullish' : bearCnt >= 2 ? 'bearish' : 'neutral',
      avgExposurePct: avgExp,
      exposures: exps,
      resonance: bullCnt === 3 ? '3/3_buy' : bearCnt === 3 ? '3/3_sell' : bullCnt === 2 ? '2/3_buy' : bearCnt === 2 ? '2/3_sell' : 'split',
      regime: q3.regime?.key || null,
      close: r2(q3.latest.close),
      ma20: r2(q3.latest.ma20),
    };
  }

const ETF_WATCH_META = [
  { code: '513100', shortName: '国泰纳指', fullName: '国泰纳指ETF', defaultWarn: 18 },
  { code: '513300', shortName: '华夏纳指', fullName: '华夏纳指ETF', defaultWarn: 16 },
  { code: '159509', shortName: '纳指科技', fullName: '景顺纳指科技ETF', defaultWarn: 20 },
];

  // 3. 纳指 ETF 三标的（国泰 513100 / 华夏 513300 / 纳指科技 159509）溢价与 V2 预判（严格只读，不动 V1）
  if (etf && Array.isArray(etf.etfs)) {
    const byCode = {};
    const ceilingHits = [];
    const rawMap = new Map(etf.etfs.filter((x) => x && x.code).map((x) => [x.code, x]));
    const codes = Array.from(new Set([...ETF_WATCH_META.map((m) => m.code), ...rawMap.keys()]));
    for (const code of codes) {
      const e = rawMap.get(code);
      const meta = ETF_WATCH_META.find((m) => m.code === code);
      const corr = premiumCorridors && premiumCorridors[code];
      const warnLine = corr?.warnLine ?? meta?.defaultWarn ?? 18;
      if (!e) {
        if (meta) {
          byCode[code] = {
            code,
            name: meta.shortName,
            price: null,
            chgPct: null,
            premPct: null,
            warnLine,
            headroomPct: null,
            ceilingHit: false,
            sgState: null,
            v2ClosePct: null,
            v2OpenPct: null,
          };
        }
        continue;
      }
      const v2Item = (etf.forecastV2?.items || []).find((x) => x.code === code);
      const rawPrem = e.premiumPct != null ? e.premiumPct : (e.navPremiumPct != null ? e.navPremiumPct : v2Item?.premiumPct);
      const premPct = r2(rawPrem);
      const premSource = e.premiumPct != null ? 'iopv' : (e.navPremiumPct != null ? 'nav' : (v2Item?.premiumPct != null ? 'v2' : null));
      const headroomPct = premPct != null ? r2(warnLine - premPct) : null;
      const ceilingHit = premPct != null && premPct >= warnLine;
      if (ceilingHit) ceilingHits.push({ code, name: meta?.shortName || code, premPct, warnLine });
      byCode[code] = {
        code,
        name: meta?.shortName || e.name || code,
        price: r2(e.price),
        chgPct: r2(e.chgPct),
        premPct,
        premSource,
        warnLine,
        headroomPct,
        ceilingHit,
        sgState: e.sgState || null,
        v2ClosePct: r2(v2Item?.adjClosePct),
        v2OpenPct: r2(v2Item?.adjEstPct),
      };
    }
    const p100 = byCode['513100']?.premPct;
    const p300 = byCode['513300']?.premPct;
    const cathayHuaxiaSpread = (p100 != null && p300 != null) ? r2(p100 - p300) : null;
    const ranked = ETF_WATCH_META
      .map((m) => byCode[m.code])
      .filter((x) => x && x.premPct != null)
      .sort((a, b) => a.premPct - b.premPct);
    coreSignals.etf = {
      signal: toneToSignal(etf.verdict?.tone),
      verdict: etf.verdict?.label || null,
      score: etf.verdict?.score ?? null,
      cathayHuaxiaSpread,
      lowestPremCode: ranked[0]?.code || null,
      ceilingHits,
      items: byCode,
    };
  }

  // 4. 波动率与情绪
  if (vol && vol.verdict) {
    coreSignals.vol_regime = {
      signal: toneToSignal(vol.verdict.tone),
      answer: vol.verdict.answer,
      risk: vol.verdict.risk ?? null,
      vix: r2(vol.spot?.['^VIX']?.price),
      vvix: r2(vol.spot?.['^VVIX']?.price),
      vxn: r2(vol.spot?.['^VXN']?.price),
      termState: vol.term?.state || null,
      ratio3m: vol.term?.ratio3m ?? null,
      vrpQqq: vol.verdict.vrpQqq ?? null,
      fngScore: fng?.score != null ? Math.round(fng.score) : null,
      alertCount: Array.isArray(vol.alerts) ? vol.alerts.length : 0,
    };
  }

  // 5. 量化缠动（QQQ）与大盘广度
  if (cdQqq) {
    const cdScore = cdQqq.score ?? cdQqq.summary?.score ?? null;
    const cdStance = cdQqq.verdict || cdQqq.summary?.stance || null;
    const sigList = Array.isArray(cdQqq.signalsRecent) ? cdQqq.signalsRecent : (Array.isArray(cdQqq.recentSignals) ? cdQqq.recentSignals : []);
    const latestSig = sigList.length ? sigList[0] : null;
    coreSignals.chandong_qqq = {
      signal: cdScore != null ? (cdScore >= 62 ? 'bullish' : cdScore <= 38 ? 'bearish' : 'neutral') : 'neutral',
      score: cdScore,
      stance: cdStance,
      latestTag: latestSig?.shortLabel || latestSig?.tag || latestSig?.type || null,
      latestDate: latestSig?.date || null,
      breadthWarn: !!(cdBreadth && (cdBreadth.spx?.turningDown || cdBreadth.ndx?.turningDown)),
    };
  }

  // 6. CTA 跨资产趋势
  if (cta && cta.trendJudgment) {
    coreSignals.cta_trend = {
      signal: toneToSignal(cta.trendJudgment.tone),
      verdict: cta.trendJudgment.verdict,
      dirScore: cta.trendJudgment.dirScore ?? null,
      riskAlignedAvgScore: cta.trendJudgment.riskAlignedAvgScore ?? null,
      equityFlow5d: cta.summary?.equityFlow5d ?? null,
    };
  }

  // 7. 纳指先行
  if (leading && leading.verdict) {
    coreSignals.leading_qqq = {
      signal: toneToSignal(leading.verdict.tone),
      verdict: leading.verdict.verdict,
      score: leading.verdict.score ?? null,
      semiSignal: leading.semi?.signal || null,
    };
  }

  // 8. 全球美元流动性
  if (liq && liq.lens) {
    coreSignals.liquidity_lens = {
      signal: toneToSignal(liq.lens.tone),
      answer: liq.lens.answer,
      stars: liq.rating?.stars ?? null,
      ratingCn: liq.rating?.cn || null,
    };
  }

  // 9. 美联储与萨姆规则
  if (fed && fed.verdict) {
    coreSignals.fed_policy = {
      signal: toneToSignal(fed.verdict.tone),
      verdict: fed.verdict.verdict,
      cutBias: fed.verdict.cutBias ?? null,
      sahmTriggered: !!fed.verdict.sahmTriggered,
      sahmValue: fed.verdict.sahm?.value ?? fed.policy?.sahm?.value ?? null,
    };
  }

  // 10. 美债回购与基差交易压力
  if (bb && bb.basisTrade) {
    const bt = bb.basisTrade;
    const btTone = bt.tone === 'down' || bt.conclusion?.tone === 'down'
      ? 'down'
      : (bt.tone === 'up' || bt.conclusion?.tone === 'up' ? 'up' : 'warn');
    coreSignals.treasury_basis = {
      signal: toneToSignal(btTone),
      label: bt.label,
      crowdedShort: !!bt.crowdedShort,
      shortCrowdPct: bt.shortCrowdPct ?? null,
      netPctOi: bt.netPctOi ?? null,
      buybackVerdict: bb.verdict?.label || null,
    };
  }

  // 11. 大宗宏观定价
  if (comm && comm.verdict) {
    coreSignals.commodities = {
      signal: toneToSignal(comm.verdict.tone),
      verdict: comm.verdict.verdict,
      netScore: comm.verdict.netScore ?? null,
    };
  }

  // 12. 上涨驱动力（5日窗口；兼容 { snapshot: { windows } } 与平铺格式）
  const rallySnap = rally?.snapshot || rally;
  if (rallySnap && rallySnap.windows && rallySnap.windows['5']) {
    const w5 = rallySnap.windows['5'];
    coreSignals.rally_driver = {
      signal: w5.regime === 'new_buying' ? 'bullish' : w5.regime === 'down_pressure' ? 'bearish' : 'neutral',
      regime: w5.regime,
      label: w5.label,
      newBuyPct: w5.newBuyPct,
      shortCoverPct: w5.shortCoverPct,
    };
  }

  const allSigs = Object.values(coreSignals).map((x) => x.signal).filter(Boolean);
  const bullish = allSigs.filter((s) => s === 'bullish').length;
  const bearish = allSigs.filter((s) => s === 'bearish').length;
  const neutral = allSigs.filter((s) => s === 'neutral').length;
  const totalSig = allSigs.length || 1;
  // 冲突度：多空同时显著存在时趋近 1（2 * min(bull, bear) / total）
  const conflictScore = r2((2 * Math.min(bullish, bearish)) / totalSig);

  const bjt = new Date(now + 8 * 3600 * 1000);
  const asOf = bjt.toISOString().replace('Z', '+08:00');
  const day = asOf.slice(0, 10);

  const hashPayload = JSON.stringify({
    coreSignals,
    staleKeys: staleCoreModules.map((x) => x.key),
    degradedSources: (srcHealth.degraded || []).map((x) => x.source),
  });
  const stateHash = crypto.createHash('sha1').update(hashPayload).digest('hex').slice(0, 12);

  return {
    ts: now,
    day,
    asOf,
    session: detectSession(now),
    stateHash,
    opsHealth: {
      totalCaches: cacheSum.total,
      presentCaches: cacheSum.present,
      freshCaches: cacheSum.fresh,
      missingCaches: cacheSum.missing || [],
      staleCoreModules,
      degradedSources: (srcHealth.degraded || []).map((x) => ({
        source: x.source, failStreak: x.failStreak, lastError: x.lastError,
      })),
    },
    coreSignals,
    consensus: { bullish, neutral, bearish, total: allSigs.length, conflictScore },
  };
}

/**
 * 纯函数 0 Token 哨兵：比对 prev vs curr WorldState（并检查当日 Plan 动态阈值），返回触发事件列表。
 * 事件严重度：P0（立即推送+裁决）、P1（智能研判+记日报）、P2（观察/静默自愈）。
 */
function diffFacts(prev, curr, dailyPlan = null) {
  const events = [];
  if (!curr || !curr.coreSignals) return events;
  const p = prev?.coreSignals || {};
  const c = curr.coreSignals;

  const push = (kind, severity, dedupKey, title, payload = {}) => {
    events.push({ ts: curr.ts, day: curr.day, kind, severity, dedupKey, title, payload });
  };

  // 1. M5+ 档位切换
  if (c.m5_tier && p.m5_tier && c.m5_tier.tier !== p.m5_tier.tier) {
    const dir = c.m5_tier.tier < p.m5_tier.tier ? '升级进攻' : '降档防守';
    push(
      'signal',
      'P0',
      `m5:tier:${c.m5_tier.tier}`,
      `M5+ 仓位换档：第 ${p.m5_tier.tier} 档 → 第 ${c.m5_tier.tier} 档「${c.m5_tier.tierName || ''}」（${dir}）`,
      { prev: p.m5_tier, curr: c.m5_tier }
    );
  }

  // 2. QQQ 三策略共振变化
  if (c.qqq_top3 && p.qqq_top3 && c.qqq_top3.resonance !== p.qqq_top3.resonance
    && (c.qqq_top3.resonance.startsWith('2/3') || c.qqq_top3.resonance.startsWith('3/3'))) {
    const sev = c.qqq_top3.resonance.startsWith('3/3') ? 'P0' : 'P1';
    push(
      'signal',
      sev,
      `qqq_top3:${c.qqq_top3.resonance}`,
      `QQQ 三策略共振触发：${p.qqq_top3.resonance} → ${c.qqq_top3.resonance}（均仓 ${c.qqq_top3.avgExposurePct}%）`,
      { prev: p.qqq_top3, curr: c.qqq_top3 }
    );
  }

  // 3. 纳指 ETF 三标的溢价击穿走廊天花板 & 国泰-华夏异常价差
  if (c.etf && Array.isArray(c.etf.ceilingHits) && c.etf.ceilingHits.length) {
    const prevHitCodes = new Set((p.etf?.ceilingHits || []).map((x) => x.code));
    const newlyHit = c.etf.ceilingHits.filter((x) => !prevHitCodes.has(x.code));
    if (newlyHit.length || !prev) {
      const target = newlyHit.length ? newlyHit : c.etf.ceilingHits;
      push(
        'risk',
        'P0',
        `etf:ceiling:${target.map((x) => x.code).sort().join(',')}`,
        `纳指 ETF 溢价触发走廊警戒：${target.map((x) => `${x.name || x.code}(${x.code}) ${x.premPct}%≥${x.warnLine}%`).join('、')}`,
        { ceilingHits: target, etf: c.etf }
      );
    }
  }
  if (c.etf?.cathayHuaxiaSpread != null && Math.abs(c.etf.cathayHuaxiaSpread) >= 3.0) {
    const prevSp = p.etf?.cathayHuaxiaSpread;
    if (prevSp == null || Math.abs(prevSp) < 3.0) {
      push(
        'risk',
        'P1',
        `etf:spread_513100_513300:${c.etf.cathayHuaxiaSpread > 0 ? 'high' : 'low'}`,
        `国泰(513100) 与 华夏(513300) 溢价差拉大至 ${c.etf.cathayHuaxiaSpread > 0 ? '+' : ''}${c.etf.cathayHuaxiaSpread}%，关注高切低套利回归`,
        { spread: c.etf.cathayHuaxiaSpread, items: c.etf.items }
      );
    }
  }

  // 4. 波动率倒挂 / 恐慌 / VVIX 抬升
  if (c.vol_regime) {
    const isBack = c.vol_regime.termState && c.vol_regime.termState.startsWith('backwardation');
    const wasBack = p.vol_regime?.termState && p.vol_regime.termState.startsWith('backwardation');
    if (isBack && !wasBack) {
      push(
        'risk',
        'P0',
        `vol:backwardation:${c.vol_regime.termState}`,
        `波动率期限结构倒挂：VIX ${c.vol_regime.vix} / 3M 比值 ${c.vol_regime.ratio3m}`,
        { vol: c.vol_regime }
      );
    } else if (c.vol_regime.vix != null && c.vol_regime.vix >= 25 && (p.vol_regime?.vix == null || p.vol_regime.vix < 25)) {
      push(
        'risk',
        c.vol_regime.vix >= 30 ? 'P0' : 'P1',
        `vol:vix_high:${Math.floor(c.vol_regime.vix / 5) * 5}`,
        `VIX 突破警戒线：现报 ${c.vol_regime.vix}（VVIX ${c.vol_regime.vvix ?? '--'}）`,
        { vol: c.vol_regime }
      );
    }
  }

  // 5. 萨姆规则衰退预警 / 美债基差去杠杆告警
  if (c.fed_policy?.sahmTriggered && !p.fed_policy?.sahmTriggered) {
    push(
      'macro',
      'P0',
      'fed:sahm_triggered',
      `萨姆规则触发衰退式降息预警（Sahm ${c.fed_policy.sahmValue ?? '>=0.50'}pp）`,
      { fed: c.fed_policy }
    );
  }
  if (c.treasury_basis?.signal === 'bearish' && p.treasury_basis?.signal !== 'bearish') {
    push(
      'macro',
      'P0',
      'basis:bearish',
      `10Y 美债基差套利进入去杠杆/估值杀逆风区（空头拥挤 ${c.treasury_basis.shortCrowdPct ?? '--'}%）`,
      { basis: c.treasury_basis }
    );
  }

  // 6. 跨策略严重冲突（多空同时 ≥ 3 且冲突度 ≥ 0.5）
  if (curr.consensus.bullish >= 3 && curr.consensus.bearish >= 3 && curr.consensus.conflictScore >= 0.5) {
    const prevConflict = prev?.consensus?.conflictScore || 0;
    if (prevConflict < 0.5) {
      push(
        'conflict',
        'P1',
        `consensus:conflict:${curr.day}`,
        `跨模块策略严重分歧（多 ${curr.consensus.bullish} / 中 ${curr.consensus.neutral} / 空 ${curr.consensus.bearish}），需 AI 裁决`,
        { consensus: curr.consensus }
      );
    }
  }

  // 7. 当日 Plan 动态关注规则命中（支持 dot-path 数值比较）
  const watchRules = Array.isArray(dailyPlan?.watchRules) ? dailyPlan.watchRules : [];
  for (const rule of watchRules) {
    if (!rule || !rule.path || !rule.op || !Number.isFinite(Number(rule.value))) continue;
    const val = String(rule.path).split('.').reduce((acc, k) => (acc && typeof acc === 'object' ? acc[k] : undefined), curr);
    if (!Number.isFinite(Number(val))) continue;
    const nVal = Number(val);
    const th = Number(rule.value);
    const hit = (rule.op === '>=' && nVal >= th)
      || (rule.op === '<=' && nVal <= th)
      || (rule.op === '>' && nVal > th)
      || (rule.op === '<' && nVal < th);
    if (hit) {
      push(
        'plan_trigger',
        rule.severity || 'P1',
        `plan:${rule.path}:${rule.op}:${th}`,
        `命中今日盯盘计划：${rule.label || rule.path}（当前 ${nVal} ${rule.op} ${th}）`,
        { rule, actual: nVal }
      );
    }
  }

  // 8. 工程与数据源健康事件（优先自动自愈，不直接骚扰人）
  for (const staleMod of curr.opsHealth?.staleCoreModules || []) {
    push(
      'ops',
      staleMod.has ? 'P2' : 'P1',
      `ops:stale:${staleMod.key}`,
      `核心缓存异常：${staleMod.label}（${staleMod.has ? `已陈旧 ${staleMod.ageMin} 分钟` : '缺失'}）`,
      { moduleKey: staleMod.key, staleMod }
    );
  }
  for (const src of curr.opsHealth?.degradedSources || []) {
    push(
      'ops',
      'P2',
      `ops:source:${src.source}`,
      `上游数据源连续失败 ${src.failStreak} 次：${src.source}（${src.lastError}）`,
      { source: src.source, failStreak: src.failStreak, lastError: src.lastError }
    );
  }

  return events;
}

module.exports = {
  buildWorldState,
  diffFacts,
  detectSession,
};
