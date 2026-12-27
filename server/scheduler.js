'use strict';

/* 启动预热与定时刷新编排（原样搬移自 server.js）：TTL、延迟、顺序与日志保持 100% 不变。 */

const path = require('path');
const apiCache = require('../lib/api-cache');
const { collect: collectVol, DATA_DIR: VOL_DIR, loadDaily: volLoadDaily } = require('../lib/vol-core');
const { logAlerts: volLogAlerts, warmupAlerts } = require('../lib/vol-alerts');
const { getLiquidity, warmupLiquidity } = require('../lib/liquidity');
const { getCta, warmupCta } = require('../lib/cta');
const { getLeading, warmupLeading } = require('../lib/leading');
const { getCommodities, warmupCommodities } = require('../lib/commodities');
const { getFed, warmupFed } = require('../lib/fed');
const { getInstitutional, warmupInstitutional } = require('../lib/institutional');
const { getBuybacks, warmupBuybacks } = require('../lib/buybacks');
const { getEtf, warmupEtf, TTL_MS: ETF_REFRESH_MS } = require('../lib/etf');
const { getEtfMidterm, warmupEtfMidterm } = require('../lib/etf-midterm');
const { getQqqTop3Strategy, warmupQqqTop3Strategy } = require('../lib/qqq-top3-strategy');
const { refreshAllEtf15m } = require('../lib/kline-analog');
const { runCalibration } = require('../scripts/backtest-kline-analog');
const { getPackFeedsJson } = require('../lib/etf-pack-feed');
const { scheduleAligned } = require('../lib/schedule');
const { getLihuo, warmupLihuo } = require('../lib/lihuo');
const { getRallyDriver, warmupRallyDriver } = require('../lib/rally-driver');
const { getStrategyLab, warmupStrategyLab } = require('../lib/strategy-lab');
const { getCftcSpeculative, warmupCftcSpeculative } = require('../lib/cftc-speculative');
const { getChandong, getChandongScan, warmupChandong } = require('../lib/chandong');
const { warmLocalHistories } = require('../lib/local-history');
const { renormalizeAll } = require('../lib/kv-cache');
const db = require('../lib/db');
const dbBackup = require('../lib/db-backup');
const dataBus = require('../lib/data/data-bus');
const aiAutopilot = require('../lib/ai/autopilot');
const { getVolState, getFearGreed, getOverlay, stats: cacheStats, warmup: cacheWarmup } = apiCache;

function startScheduler({ DATA_DIR, warmFromDisk, getState, refreshNow }) {
  /* ---------------- 启动即构建缓存 ---------------- */
  // 0. M5+ 页：先把上次落盘的状态灌进内存，首访不等网络；无缓存则立即用本地原始文件初始化
  const m5Warmed = warmFromDisk();
  console.log(`[cache] M5+ 状态预热=${m5Warmed ? 'yes' : 'no'}`);
  if (!m5Warmed && typeof getState === 'function') {
    Promise.resolve(getState(false))
      .then(() => console.log('[cache] M5+ 状态已初始化并写入 SQLite'))
      .catch((e) => console.warn('[cache] M5+ 状态初始化失败:', e && e.message ? e.message : e));
  }

  // 0b. 波动率告警：文件/ SQLite 二选一预热，缺失时初始化空记录入 kv
  const alertWarm = warmupAlerts();
  console.log(`[cache] 波动率告警预热=yes count=${alertWarm.count} source=${alertWarm.source}`);

  // 0c. 本地历史单一来源：先合并本地快照与 daily_closes，缺标的再用腾讯美股日线初始化
  const localHistoryReady = warmLocalHistories()
    .then((report) => {
      const part = Object.entries(report)
        .map(([sym, r]) => `${sym}:${r.count}/${r.source}${r.error ? '(err)' : ''}`)
        .join(' ');
      console.log(`[cache] 本地历史预热完成 ${part}`);
      const changed = renormalizeAll();
      if (changed.length) console.log(`[cache] 本地历史补齐重规范化: ${changed.join(',')}`);
      return report;
    })
    .catch((e) => {
      console.warn('[cache] 本地历史预热异常:', e && e.message ? e.message : e);
      return {};
    });

  // 0d. 各模块 SQLite 磁盘快照预热（0ms，不碰网络；空字段由本地历史在 normalize 中补齐）
  const warmed = {
    流动性: warmupLiquidity(),
    CTA: warmupCta(),
    纳指先行: warmupLeading(),
    大宗商品: warmupCommodities(),
    美联储: warmupFed(),
    机构持仓: warmupInstitutional(),
  };
  console.log(`[cache] 模块 SQLite 预热 ${Object.entries(warmed).map(([k, v]) => `${k}=${v ? 'yes' : 'no'}`).join(' ')}`);

  // 0e. 物理底仓一次性本地回填（0ms，零外部请求，将既有本地 QQQ/VIX/宏观历史收口入 market_bars & macro_series）
  try {
    const bf = dataBus.backfillPhysicalCore();
    const barCnt = Object.values(bf.bars || {}).reduce((a, b) => a + b, 0);
    const macCnt = Object.values(bf.macro || {}).reduce((a, b) => a + b, 0);
    if (barCnt || macCnt) console.log(`[data-core] 物理底仓本地回填完成 bars=${barCnt} macro=${macCnt}`);
  } catch (e) {
    console.warn('[data-core] 物理底仓回填异常:', e && e.message ? e.message : e);
  }

  // 1. 先把库里已有的数据灌进内存（毫秒级，不碰网络）
  cacheWarmup()
    .then(() => {
      const st = cacheStats();
      console.log(`[cache] 预热完成 vol=${st.vol.has ? 'yes' : 'no'} fng=${st.fng.has ? 'yes' : 'no'} db=${st.db.mode}`);
    })
    .catch((e) => console.warn('[cache] 预热失败:', e.message));

  // 2. 波动率快照：启动 3 秒后刷一次，之后每 30 分钟一次
  const VOL_REFRESH_MS = 30 * 60 * 1000;
  function refreshVol() {
    return getVolState({ force: true })
      .then((s) => {
        const fired = volLogAlerts(s);
        if (fired && fired.length) console.log(`[vol] 触发 ${fired.length} 条告警`);
      })
      .catch((e) => console.warn('[vol] 刷新失败:', e.message));
  }
  setTimeout(refreshVol, 3000);
  setInterval(refreshVol, VOL_REFRESH_MS);

  // 3. 情绪指数：TTL 10 分钟，每 5 分钟刷新一次，避免单次上游失败或时钟漂移导致超过 10 分钟陈旧
  const FNG_REFRESH_MS = 5 * 60 * 1000;
  function refreshFng() {
    return getFearGreed({ force: true }).catch((e) => console.warn('[fng] 刷新失败:', e.message));
  }
  setTimeout(refreshFng, 1000);
  setInterval(refreshFng, FNG_REFRESH_MS);

  // 3b. M5+ 决策状态：TTL 2 分钟，每 2 分钟触发一次后台刷新，避免无访问时超过陈旧阈值
  const M5_REFRESH_MS = 2 * 60 * 1000;
  function refreshM5() {
    if (typeof refreshNow === 'function') {
      return Promise.resolve(refreshNow(false)).catch((e) => console.warn('[m5] 后台刷新失败:', e.message));
    }
    if (typeof getState !== 'function') return Promise.resolve();
    return Promise.resolve(getState(false)).catch((e) => console.warn('[m5] 后台刷新失败:', e.message));
  }
  setTimeout(refreshM5, 15000);
  setInterval(refreshM5, M5_REFRESH_MS);

  // 4. 日线叠加图：启动即从库构建（warmup 已做），12 小时后再回源补最新日线
  const OVERLAY_REFRESH_MS = 12 * 3600 * 1000;
  function refreshOverlay() {
    // 日线按天变，12 小时内库里就是最新的，不需要 force
    return Promise.all([126, 252].map((d) => getOverlay(d).catch(() => {})));
  }
  setTimeout(refreshOverlay, 30000);
  setInterval(refreshOverlay, OVERLAY_REFRESH_MS);

  // 5. 全球流动性：启动 5 秒后刷一次，之后每 30 分钟一次（刷新前等待本地历史就绪）
  const LIQ_REFRESH_MS = 30 * 60 * 1000;
  function refreshLiquidity() {
    return localHistoryReady
      .then(() => getLiquidity({ force: true }))
      .catch((e) => console.warn('[liquidity] 刷新失败:', e.message));
  }
  setTimeout(refreshLiquidity, 5000);
  setInterval(refreshLiquidity, LIQ_REFRESH_MS);

  // 6. CTA 监控：启动 6 秒后刷一次，之后每 30 分钟一次
  const CTA_REFRESH_MS = 30 * 60 * 1000;
  function refreshCta() {
    return localHistoryReady
      .then(() => getCta({ force: true }))
      .catch((e) => console.warn('[cta] 刷新失败:', e.message));
  }
  setTimeout(refreshCta, 6000);
  setInterval(refreshCta, CTA_REFRESH_MS);

  // 7. 纳指监控：启动 7 秒后刷一次，之后每 30 分钟一次
  const LEADING_REFRESH_MS = 30 * 60 * 1000;
  function refreshLeading() {
    return localHistoryReady
      .then(() => getLeading({ force: true }))
      .catch((e) => console.warn('[leading] 刷新失败:', e.message));
  }
  setTimeout(refreshLeading, 7000);
  setInterval(refreshLeading, LEADING_REFRESH_MS);

  // 8. 大宗与纳指叠加：启动 8 秒后刷一次，之后每 30 分钟一次
  const COMM_REFRESH_MS = 30 * 60 * 1000;
  function refreshCommodities() {
    return localHistoryReady
      .then(() => getCommodities({ force: true }))
      .catch((e) => console.warn('[commodities] 刷新失败:', e.message));
  }
  setTimeout(refreshCommodities, 8000);
  setInterval(refreshCommodities, COMM_REFRESH_MS);

  // 9. 美联储降息/加息监控：启动 9 秒后刷一次，之后每 30 分钟一次
  const FED_REFRESH_MS = 30 * 60 * 1000;
  function refreshFed() {
    return localHistoryReady
      .then(() => getFed({ force: true }))
      .catch((e) => console.warn('[fed] 刷新失败:', e.message));
  }
  setTimeout(refreshFed, 9000);
  setInterval(refreshFed, FED_REFRESH_MS);

  // 10. 机构持仓与金融/AI动态：启动 10 秒后刷一次，之后每 30 分钟一次
  const INST_REFRESH_MS = 30 * 60 * 1000;
  function refreshInst() {
    return localHistoryReady
      .then(() => getInstitutional({ force: true }))
      .catch((e) => console.warn('[institutional] 刷新失败:', e.message));
  }
  setTimeout(refreshInst, 10000);
  setInterval(refreshInst, INST_REFRESH_MS);

  // 11. 美债回购长端监控：启动即从 SQLite 预热内存（0ms），无缓存时立即后台采集，之后每 30 分钟一次
  const BUYBACKS_REFRESH_MS = 30 * 60 * 1000;
  function refreshBuybacks() {
    return localHistoryReady
      .then(() => getBuybacks({ force: true }))
      .catch((e) => console.warn('[buybacks] 刷新失败:', e.message));
  }
  const bbWarmed = warmupBuybacks();
  console.log(`[cache] 美债回购 SQLite 预热=${bbWarmed ? 'yes' : 'no'}`);
  setTimeout(refreshBuybacks, bbWarmed ? 11000 : 1000);
  setInterval(refreshBuybacks, BUYBACKS_REFRESH_MS);

  // 12. 纳指 ETF 监控（513100/513300/159509）：启动即从 SQLite 预热，之后按整点刻度每 15 分钟一次
  // 每个 :00/:15/:30/:45 刻度全量刷新：09:00 更新开盘/收盘/实时预判，之后每 15 分钟更新实时预判
  function refreshEtf() {
    return getEtf({ force: true }).catch((e) => console.warn('[etf] 刷新失败:', e.message));
  }
  const etfWarmed = warmupEtf();
  console.log(`[cache] 纳指ETF SQLite 预热=${etfWarmed ? 'yes' : 'no'}`);
  try {
    const preFeeds = getPackFeedsJson();
    console.log(`[cache] 主题页 feeds 预热=${preFeeds ? 'yes' : 'no'}`);
  } catch (e) { /* ignore */ }
  setTimeout(refreshEtf, etfWarmed ? 12000 : 1500);
  scheduleAligned(refreshEtf, ETF_REFRESH_MS);

  // 12b. 中期选举走势对比日线（标普 500 / QQQ 2018+）：启动读缓存，12 小时刷新一次
  const etfMidtermWarmed = warmupEtfMidterm();
  console.log(`[cache] 中期选举走势 SQLite 预热=${etfMidtermWarmed ? 'yes' : 'no'}`);
  setTimeout(() => getEtfMidterm({ force: false }).catch((e) => console.warn('[etf-midterm] 刷新失败:', e.message)), etfMidtermWarmed ? 20000 : 2500);
  setInterval(() => getEtfMidterm({ force: true }).catch((e) => console.warn('[etf-midterm] 刷新失败:', e.message)), 12 * 3600 * 1000);

  // 12c. QQQ 三大稳健策略（近 2 年走势 + 当前触发点位）：启动读缓存，60 分钟刷新一次
  const qqq3Warmed = warmupQqqTop3Strategy();
  console.log(`[cache] QQQ 三策略 SQLite 预热=${qqq3Warmed ? 'yes' : 'no'}`);
  setTimeout(() => getQqqTop3Strategy({ force: false }).catch((e) => console.warn('[qqq-top3-strategy] 刷新失败:', e.message)), qqq3Warmed ? 21000 : 3000);
  setInterval(() => getQqqTop3Strategy({ force: true }).catch((e) => console.warn('[qqq-top3-strategy] 刷新失败:', e.message)), 60 * 60 * 1000);

  // 13. 九紫离火监控（水命专属）：启动即从 SQLite 预热，之后每 30 分钟一次
  const LIHUO_REFRESH_MS = 30 * 60 * 1000;
  function refreshLihuo() {
    return localHistoryReady
      .then(() => getLihuo({ force: true }))
      .catch((e) => console.warn('[lihuo] 刷新失败:', e.message));
  }
  const lihuoWarmed = warmupLihuo();
  console.log(`[cache] 九紫离火 SQLite 预热=${lihuoWarmed ? 'yes' : 'no'}`);
  setTimeout(refreshLihuo, lihuoWarmed ? 13000 : 2000);
  setInterval(refreshLihuo, LIHUO_REFRESH_MS);

  // 14. 上涨驱动力拆解（/m5 模块 3）：启动即读 SQLite 预热，后台刷新，之后每 30 分钟一次
  const RALLY_REFRESH_MS = 30 * 60 * 1000;
  function refreshRallyDriver() {
    return getRallyDriver({ force: true }).catch((e) => console.warn('[rally-driver] 刷新失败:', e.message));
  }
  const rallyWarmed = warmupRallyDriver();
  console.log(`[cache] 上涨驱动力 SQLite 预热=${rallyWarmed ? 'yes' : 'no'}`);
  setTimeout(refreshRallyDriver, rallyWarmed ? 14000 : 17000);
  setInterval(refreshRallyDriver, RALLY_REFRESH_MS);

  // 15. 多策略回测与实盘加减仓引擎（/m5 模块 2）：启动即读 SQLite 预热，后台刷新，之后每 30 分钟一次
  const STRATEGY_LAB_REFRESH_MS = 30 * 60 * 1000;
  function refreshStrategyLab() {
    return getStrategyLab({ force: true }).catch((e) => console.warn('[strategy-lab] 刷新失败:', e.message));
  }
  const labWarmed = warmupStrategyLab();
  console.log(`[cache] 多策略回测 SQLite 预热=${labWarmed ? 'yes' : 'no'}`);
  setTimeout(refreshStrategyLab, labWarmed ? 15000 : 18000);
  setInterval(refreshStrategyLab, STRATEGY_LAB_REFRESH_MS);

  // 16. CFTC 全球资产投机资金持仓（/flows 模块 5）：启动即读 SQLite 预热，后台刷当年 ZIP，之后每 6 小时一次
  const CFTC_SPEC_REFRESH_MS = 6 * 60 * 60 * 1000;
  function refreshCftcSpeculative() {
    return getCftcSpeculative({ force: true }).catch((e) => console.warn('[cftc-speculative] 刷新失败:', e.message));
  }
  const cftcSpecWarmed = warmupCftcSpeculative();
  console.log(`[cache] CFTC 投机持仓 SQLite 预热=${cftcSpecWarmed ? 'yes' : 'no'}`);
  setTimeout(refreshCftcSpeculative, cftcSpecWarmed ? 16000 : 19000);
  setInterval(refreshCftcSpeculative, CFTC_SPEC_REFRESH_MS);

  // 17. 量化 · 美股买卖点分析（/m5 模块 2）：启动读 SQLite 预热，后台刷新 QQQ 与全池扫描，之后每 15 分钟一次
  const CHANDONG_REFRESH_MS = 15 * 60 * 1000;
  function refreshChandong() {
    return localHistoryReady
      .then(() => getChandong({ symbol: 'QQQ', force: true }))
      .then(() => getChandongScan({ force: false }))
      .then((out) => {
        if (out && out.rows) console.log(`[chandong] 全池扫描 ${out.rows.length} 只 cached=${out.cached ? 'yes' : 'no'} stale=${out.stale ? 'yes' : 'no'}`);
      })
      .catch((e) => console.warn('[chandong] 刷新失败:', e && e.message ? e.message : e));
  }
  const cdWarmed = warmupChandong();
  console.log(`[cache] 量化买卖点 SQLite 预热=${cdWarmed ? 'yes' : 'no'}`);
  setTimeout(refreshChandong, cdWarmed ? 17000 : 20000);
  setInterval(refreshChandong, CHANDONG_REFRESH_MS);

  // 18. AI-Native 哨兵全链路闭环（每 10 分钟 0 Token Diff 巡检 + 08:30/21:00 Plan + 15:15/05:30 Digest + 自动自愈）
  const AI_HEARTBEAT_MS = 10 * 60 * 1000;
  function runAiHeartbeat() {
    return aiAutopilot.scheduledHeartbeat()
      .then((res) => {
        if (res?.monitor?.triggeredCount > 0) {
          console.log(`[ai-autopilot] 触发 ${res.monitor.triggeredCount} 条新事件（自愈/裁决 ${res.monitor.resolutions?.length || 0}）`);
        }
      })
      .catch((e) => console.warn('[ai-autopilot] 心跳异常:', e && e.message ? e.message : e));
  }
  // 启动后延迟 65 秒再跑首次 AI 巡检，待 5s–20s 预热刷新全部落库，杜绝冷启动瞬间误报「已陈旧 8333 分钟」
  setTimeout(runAiHeartbeat, 65000);
  setInterval(runAiHeartbeat, AI_HEARTBEAT_MS);
  setInterval(() => { try { db.aiPrune(90); } catch {} }, 24 * 3600 * 1000);

  // 19. 相似 K 线 15m 增量拉取（A 股盘中每 15 分钟）与每日 Walk-Forward 校准
  setTimeout(() => {
    refreshAllEtf15m({ backfill: false }).catch((e) => console.warn('[kline-analog] 15m 预热失败:', e.message));
  }, 24000);
  setInterval(() => {
    const bjt = new Date(Date.now() + 8 * 3600 * 1000);
    const dow = bjt.getUTCDay();
    const min = bjt.getUTCHours() * 60 + bjt.getUTCMinutes();
    if (dow >= 1 && dow <= 5 && min >= 570 && min <= 905) {
      refreshAllEtf15m({ backfill: false }).catch((e) => console.warn('[kline-analog] 15m 增量失败:', e.message));
    }
  }, 15 * 60 * 1000);
  setTimeout(() => {
    try { runCalibration('QQQ', 30, 15); } catch {}
  }, 35000);
  setInterval(() => {
    try { runCalibration('QQQ', 30, 15); } catch {}
  }, 24 * 3600 * 1000);

  // 20. 每日 23:50 后（北京时间）自动生成 1 份数据库持久快照，独立于 7 天清理的临时备份目录
  const DB_SNAPSHOT_CHECK_MS = 5 * 60 * 1000;
  function maybeDailyDbSnapshot() {
    try {
      const bjt = new Date(Date.now() + 8 * 3600 * 1000);
      const hhmm = bjt.getUTCHours() * 60 + bjt.getUTCMinutes();
      if (hhmm < 23 * 60 + 50) return;
      const dayKey = bjt.toISOString().slice(0, 10);
      if (dbBackup.hasAutoSnapshotForDay(dayKey)) return;
      const snap = dbBackup.createSnapshot('scheduled');
      console.log(`[db-backup] 每日自动快照完成 name=${snap.name} size=${snap.size}`);
    } catch (e) {
      console.warn('[db-backup] 每日自动快照失败:', e && e.message ? e.message : e);
    }
  }
  setTimeout(maybeDailyDbSnapshot, 90000);
  setInterval(maybeDailyDbSnapshot, DB_SNAPSHOT_CHECK_MS);
}

module.exports = { startScheduler };
