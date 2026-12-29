'use strict';

/**
 * 线上版本巡检与自动热更新自愈守护（零依赖、0 Token）：
 *   - 定期检查线上 /api/version，若发现容器重启退回 legacy 或 commit 落后于本地 main HEAD，
 *     自动调用 node scripts/deploy-live.js 将最新已推送的 main 热更新到线上。
 *
 * 用法：
 *   node scripts/watch-live-deploy.js --once             # 单次巡检（有漂移则自动补推）
 *   node scripts/watch-live-deploy.js                    # 常驻守护（默认每 300 秒巡检）
 *   node scripts/watch-live-deploy.js --interval=180     # 自定义巡检间隔（秒，最小 60）
 *   node scripts/watch-live-deploy.js --dry-run --once   # 仅检测不执行部署
 */

const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { curlGet, fetchGet } = require('../lib/http-client');

const ROOT = path.join(__dirname, '..');
const DEFAULT_BASE = (process.env.DEPLOY_BASE_URL || 'https://qqq-luoyu.app.workbuddy.host').replace(/\/+$/, '');
const DEFAULT_SHARECODE = process.env.DEPLOY_SHARECODE || '4YNRSKESKE';
const FAIL_COOLDOWN_MS = 180 * 1000;

function parseArgs(argv) {
  const out = { once: false, dryRun: false, intervalSec: 300, baseUrl: DEFAULT_BASE, sharecode: DEFAULT_SHARECODE };
  for (const a of argv) {
    if (a === '--once') out.once = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a.startsWith('--interval=')) out.intervalSec = Math.max(60, Number(a.slice(11)) || 300);
    else if (a.startsWith('--base=')) out.baseUrl = a.slice(7).replace(/\/+$/, '');
    else if (a.startsWith('--sharecode=')) out.sharecode = a.slice(12);
  }
  return out;
}

function nowTag() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19) + 'Z';
}

function getLocalGitInfo() {
  try {
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
    const status = execFileSync('git', ['status', '--porcelain', '-uno'], { cwd: ROOT, encoding: 'utf8' }).trim();
    return { ok: true, branch, head, dirtyTracked: status.length > 0 };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

async function fetchLiveVersion(baseUrl, sharecode) {
  const qs = sharecode ? `?sharecode=${encodeURIComponent(sharecode)}` : '';
  const url = `${baseUrl}/api/version${qs}`;
  let txt;
  try {
    txt = await curlGet(url, { timeout: 10 });
  } catch {
    txt = await fetchGet(url, { timeout: 10 });
  }
  return JSON.parse(String(txt || '').replace(/^\uFEFF/, ''));
}

let lastFailAt = 0;

async function checkOnce(opts) {
  const git = getLocalGitInfo();
  if (!git.ok) {
    console.error(`[watch-deploy ${nowTag()}] 读取本地 git 失败: ${git.error}`);
    return { ok: false, action: 'git_error' };
  }
  if (git.branch !== 'main') {
    console.log(`[watch-deploy ${nowTag()}] 当前分支 ${git.branch} 非 main，跳过自动补推`);
    return { ok: true, action: 'skip_branch' };
  }
  if (git.dirtyTracked) {
    console.log(`[watch-deploy ${nowTag()}] 本地有未提交改动，跳过自动补推`);
    return { ok: true, action: 'skip_dirty' };
  }

  let live;
  try {
    live = await fetchLiveVersion(opts.baseUrl, opts.sharecode);
  } catch (e) {
    console.warn(`[watch-deploy ${nowTag()}] 探测线上 /api/version 失败: ${e && e.message ? e.message : e}`);
    return { ok: false, action: 'probe_failed' };
  }

  const sameCommit = !!(live && live.ok && !live.legacy && live.commit && live.commit === git.head);
  if (sameCommit) {
    console.log(`[watch-deploy ${nowTag()}] OK 线上版本一致 commit=${git.head.slice(0, 7)} releaseId=${live.releaseId || '--'}`);
    return { ok: true, action: 'up_to_date', live };
  }

  const reason = live && live.legacy
    ? `线上退回 legacy（startedAt=${live.startedAt || '--'}）`
    : `线上 commit=${live && live.commit ? live.commit.slice(0, 7) : 'null'} ≠ 本地 ${git.head.slice(0, 7)}`;
  console.log(`[watch-deploy ${nowTag()}] 检测到漂移：${reason}`);

  if (opts.dryRun) {
    console.log(`[watch-deploy ${nowTag()}] --dry-run 模式，不执行补推`);
    return { ok: true, action: 'dry_run_drift', live };
  }

  const now = Date.now();
  if (lastFailAt && now - lastFailAt < FAIL_COOLDOWN_MS) {
    const waitSec = Math.ceil((FAIL_COOLDOWN_MS - (now - lastFailAt)) / 1000);
    console.warn(`[watch-deploy ${nowTag()}] 上次补推失败处于冷却期，${waitSec}s 后再试`);
    return { ok: false, action: 'cooldown' };
  }

  console.log(`[watch-deploy ${nowTag()}] 触发自动自愈：node scripts/deploy-live.js`);
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'deploy-live.js')], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  });
  if (res.status === 0) {
    lastFailAt = 0;
    console.log(`[watch-deploy ${nowTag()}] 自愈补推成功！`);
    return { ok: true, action: 'healed' };
  }
  lastFailAt = Date.now();
  console.error(`[watch-deploy ${nowTag()}] 自愈补推失败（exit=${res.status}），进入 ${FAIL_COOLDOWN_MS / 1000}s 冷却`);
  return { ok: false, action: 'heal_failed', exitCode: res.status };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.once) {
    const r = await checkOnce(opts);
    process.exit(r.ok ? 0 : 1);
    return;
  }
  console.log(`[watch-deploy ${nowTag()}] 启动常驻巡检守护 base=${opts.baseUrl} interval=${opts.intervalSec}s`);
  await checkOnce(opts);
  setInterval(() => {
    checkOnce(opts).catch((e) => console.error(`[watch-deploy ${nowTag()}] 巡检异常:`, e && e.message ? e.message : e));
  }, opts.intervalSec * 1000);
}

main();
