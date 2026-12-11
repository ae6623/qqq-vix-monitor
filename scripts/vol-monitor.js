#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { collect, DATA_DIR, isMarketOpen } = require('../lib/vol-core');
const { logAlerts, readAlerts } = require('../lib/vol-alerts');

const SNAPSHOT = path.join(DATA_DIR, 'latest.json');

const LEVEL_COLOR = { critical: '\x1b[91m', warning: '\x1b[93m', info: '\x1b[96m' };
const RESET = '\x1b[0m';
const DIM = '\x1b[90m';
const OK = '\x1b[92m';

function fmt(n, d = 2, sign = false) {
  if (n == null || Number.isNaN(n)) return '--';
  const s = Number(n).toFixed(d);
  return sign && n > 0 ? '+' + s : s;
}

function pct(n) {
  if (n == null) return '--';
  return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
}

function readLatest() {
  try {
    return JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  } catch {
    return null;
  }
}

function printSnapshot(s) {
  if (!s) {
    console.log('暂无快照，先运行: node scripts/vol-monitor.js once');
    return;
  }
  const vix = s.spot['^VIX'] || {};
  const vvix = s.spot['^VVIX'] || {};
  const vxn = s.spot['^VXN'] || {};
  const t = s.term || {};
  const qqq = s.equity?.QQQ || {};
  const spy = s.equity?.SPY || {};

  console.log('');
  console.log('  美股波动率监控  ' + DIM + (s.asOf || s.generatedAt) + RESET + (s.marketOpen ? '  ' + OK + '● 盘中' + RESET : '  ' + DIM + '○ 休市' + RESET));
  console.log('  ' + '─'.repeat(66));
  console.log(`  VIX    ${fmt(vix.price)}   ${pct(vix.changePct)}   日振幅 ${fmt(vix.amplitudePct)}%   高/低 ${fmt(vix.high)} / ${fmt(vix.low)}`);
  console.log(`  VVIX   ${fmt(vvix.price)}  ${pct(vvix.changePct)}   日振幅 ${fmt(vvix.amplitudePct)}%`);
  console.log(`  VXN    ${fmt(vxn.price)}   ${pct(vxn.changePct)}   日振幅 ${fmt(vxn.amplitudePct)}%`);
  console.log('  ' + '─'.repeat(66));
  console.log(`  期限结构  VIX9D ${fmt(t.vix9d)}  VIX ${fmt(t.vix)}  VIX3M ${fmt(t.vix3m)}  VIX6M ${fmt(t.vix6m)}`);
  console.log(`  状态      ${termLabel(t.state)}   VIX/3M ${fmt(t.ratio3m, 3)}   现货升水 ${t.spotPremium ? LEVEL_COLOR.critical + '是（倒挂）' + RESET : OK + '否' + RESET}`);
  console.log('  ' + '─'.repeat(66));
  console.log(`  QQQ    ${fmt(qqq.price)}   ${pct(qqq.changePct)}   20日RV ${fmt(qqq.rv20)}%   日内RV ${fmt(qqq.rvIntraday?.annual)}%   量比 ${fmt(qqq.volumeRatio)}x`);
  console.log(`  SPY    ${fmt(spy.price)}   ${pct(spy.changePct)}   20日RV ${fmt(spy.rv20)}%   日内RV ${fmt(spy.rvIntraday?.annual)}%   量比 ${fmt(spy.volumeRatio)}x`);

  const alerts = s.alerts || [];
  console.log('  ' + '─'.repeat(66));
  if (!alerts.length) {
    console.log('  告警      ' + OK + '无触发，波动率处于常态' + RESET);
  } else {
    for (const a of alerts) {
      const c = LEVEL_COLOR[a.level] || '';
      console.log(`  ${c}[${a.level.toUpperCase()}]${RESET} ${a.title}`);
      console.log(`         ${DIM}${a.detail}${RESET}`);
    }
  }
  console.log('');
}

function termLabel(state) {
  return {
    contango: OK + '近低远高（正价差，常态）' + RESET,
    backwardation: LEVEL_COLOR.warning + '近高远低（倒挂，避险）' + RESET,
    'backwardation-severe': LEVEL_COLOR.critical + '深度倒挂（极端避险）' + RESET,
    mixed: '混合/平坦',
    unknown: '--',
  }[state] || state;
}

async function once(opts = {}) {
  const snap = await collect();
  const fired = logAlerts(snap);
  if (!opts.quiet) {
    printSnapshot(snap);
    if (fired.length) {
      console.log('  ' + LEVEL_COLOR.warning + `已写入 ${fired.length} 条新告警` + RESET + `  ${DIM}${path.relative(process.cwd(), path.join(DATA_DIR, 'alerts.jsonl'))}${RESET}`);
      console.log('');
    }
  }
  return { snapshot: snap, fired };
}

async function loop(intervalSec = 60) {
  console.log(`波动率监控已启动：每 ${intervalSec}s 拉取一次，Ctrl+C 退出`);
  let timer = null;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { snapshot, fired } = await once({ quiet: true });
      const vix = snapshot.spot['^VIX'] || {};
      const line = `[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] VIX ${fmt(vix.price)} ${pct(vix.changePct)} | VVIX ${fmt(snapshot.spot['^VVIX']?.price)} | 期限 ${snapshot.term.state} | QQQ ${fmt(snapshot.equity?.QQQ?.price)} ${pct(snapshot.equity?.QQQ?.changePct)}`;
      console.log(line);
      for (const a of fired) {
        const c = LEVEL_COLOR[a.level] || '';
        console.log(`  ${c}>>> ${a.title}${RESET} ${a.detail}`);
      }
    } catch (e) {
      console.log(`[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] 拉取失败: ${e.message}`);
    } finally {
      running = false;
      timer = setTimeout(tick, intervalSec * 1000);
    }
  };
  await tick();
  process.on('SIGINT', () => {
    clearTimeout(timer);
    console.log('\n已停止监控');
    process.exit(0);
  });
}

function printAlerts(limit = 20) {
  const rows = readAlerts(limit);
  if (!rows.length) {
    console.log('暂无告警记录');
    return;
  }
  console.log(`最近 ${rows.length} 条告警：`);
  for (const r of rows) {
    const c = LEVEL_COLOR[r.level] || '';
    console.log(`  ${c}[${r.level}]${RESET} ${r.at}  ${r.title}`);
    console.log(`      ${DIM}${r.detail}${RESET}`);
  }
}

function usage() {
  console.log(`
美股波动率监控

  node scripts/vol-monitor.js once       拉取一次并打印当前状态
  node scripts/vol-monitor.js watch      每分钟循环监控（默认 60s）
  node scripts/vol-monitor.js alerts     查看最近告警记录
  node scripts/vol-monitor.js show       显示最近一次快照（不联网）

可选：--interval=30 调整监控间隔（秒）
`);
}

async function main() {
  const cmd = process.argv[2] || 'show';
  const intervalArg = process.argv.find((a) => a.startsWith('--interval='));
  const interval = intervalArg ? Number(intervalArg.split('=')[1]) : 60;

  if (cmd === 'once') return once();
  if (cmd === 'watch') return loop(Number.isFinite(interval) && interval >= 10 ? interval : 60);
  if (cmd === 'alerts') return printAlerts(Number(process.argv[3]) || 20);
  if (cmd === 'show') return printSnapshot(readLatest());
  if (cmd === 'market') return console.log(isMarketOpen() ? '盘中' : '休市');
  return usage();
}

main().catch((e) => {
  console.error('执行失败:', e.message);
  process.exit(1);
});
