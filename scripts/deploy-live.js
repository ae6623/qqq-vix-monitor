'use strict';

/* 一键热更新部署入口：从项目配置（进程环境变量 / 本机 .env）读取 DEPLOY_TOKEN，
 * 预检线上路径令牌接口后调用 scripts/release.js 完成打包、上传、重启握手与自动回滚。
 * 令牌不出现在命令行参数、仓库文件与输出中。 */

const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_URL = 'https://qqq-luoyu.app.workbuddy.host/etf?sharecode=4YNRSKESKE';

function printHelp() {
  console.log(`用法: node scripts/deploy-live.js [options]
  --url <url>         目标地址（默认 ${DEFAULT_URL}）
  --sharecode <code>  分享网关参数（默认取 URL 查询串或 DEPLOY_SHARECODE）
  --check             只上传并做预检，不切换版本
  --force             忽略同包/同提交幂等跳过（不推荐生产使用）
  --actor <name>      审计操作者
  -h, --help          显示帮助

令牌自动从项目配置（DEPLOY_TOKEN，进程环境变量或 .env）读取，不接受 --token 参数。`);
}

function parseArgs(argv) {
  const out = {
    url: DEFAULT_URL,
    sharecode: '',
    forward: [],
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '-h' || a === '--help') out.help = true;
    else if (a === '--url') out.url = argv[++i] || out.url;
    else if (a === '--sharecode') {
      out.sharecode = argv[++i] || '';
      out.forward.push('--sharecode', out.sharecode);
    } else if (a === '--check' || a === '--force') {
      out.forward.push(a);
    } else if (a === '--actor') {
      const v = argv[++i];
      if (v == null) throw new Error('--actor 缺少参数值');
      out.forward.push(a, v);
    } else if (a === '--token' || a === '--skip-git-check') {
      throw new Error(a + ' 禁止通过本脚本传入，请使用环境变量并在提交后部署');
    } else {
      throw new Error('未知参数: ' + a);
    }
  }
  return out;
}

function isPlatformHost(origin) {
  try {
    return new URL(origin).hostname.toLowerCase().endsWith('.app.workbuddy.host');
  } catch {
    return false;
  }
}

function parseTarget(raw, shareOverride) {
  let u;
  try { u = new URL(String(raw || '')); } catch { u = new URL('http://' + String(raw || '')); }
  const sharecode = String(shareOverride || u.searchParams.get('sharecode') || process.env.DEPLOY_SHARECODE || '').trim();
  return { origin: u.origin, sharecode };
}

function readToken() {
  const config = require(path.join(ROOT, 'lib', 'config.js'));
  const token = String(config.getConfig('DEPLOY_TOKEN') || '').trim();
  if (!token) {
    throw new Error(
      '未找到 DEPLOY_TOKEN。请在站点右上角「设置 → 数据备份 → 热更新部署令牌」输入并保存（仅写密钥，写入本机 .env），或配置进程环境变量 DEPLOY_TOKEN 后重试。'
    );
  }
  return token;
}

async function preflight(target, token) {
  const pathToken = require(path.join(ROOT, 'lib', 'deploy', 'path-token.js'));
  const u = new URL(pathToken.rewriteAdminPath('/api/admin/deploy/status', token), target.origin);
  if (target.sharecode) u.searchParams.set('sharecode', target.sharecode);
  let res;
  try {
    res = await fetch(u, { signal: AbortSignal.timeout(15000) });
  } catch (e) {
    throw new Error('无法连接线上部署状态接口：' + (e && e.message ? e.message : e));
  }
  let body = null;
  try { body = await res.json(); } catch { /* ignore */ }
  if (res.status === 404) throw new Error('线上尚未支持路径令牌部署接口（404）：请先由平台用最新 main 部署一次完成自举');
  if (res.status === 503) throw new Error('线上部署接口未启用（503）：请确认线上已保存 DEPLOY_TOKEN');
  if (res.status === 401) throw new Error('线上拒绝了本机部署令牌（401）：本机配置的令牌与线上不一致，请在线上覆盖保存为同一个值');
  if (res.status === 403) throw new Error('线上网关拒绝（403）：目标地址缺少或错误 sharecode');
  if (res.status !== 200) throw new Error(`线上部署状态接口异常 HTTP ${res.status}${body && body.error ? '：' + body.error : ''}`);
  console.log(`[deploy] 路径令牌线上鉴权通过（当前 phase=${body && body.phase ? body.phase : 'unknown'} supervised=${body && body.supervised ? 'true' : 'false'}）`);
  return body || {};
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { printHelp(); return 0; }
  const releaseScript = path.join(ROOT, 'scripts', 'release.js');
  const token = readToken();
  const target = parseTarget(args.url, args.sharecode);
  const pre = await preflight(target, token);
  if (isPlatformHost(target.origin) && !(pre && pre.supervised)) {
    throw new Error('平台托管实例（*.app.workbuddy.host）未启用监管进程（watchdog），不支持热更新重启：旧进程退出会被平台回收容器，应用层会整体卡死。请先用平台重新部署带 watchdog 的版本，或继续使用平台重新部署发布。');
  }

  const childArgs = [releaseScript, '--url', args.url, '--path-token', ...args.forward];
  const r = spawnSync(process.execPath, childArgs, {
    cwd: ROOT,
    env: { ...process.env, DEPLOY_TOKEN: token },
    stdio: 'inherit',
    windowsHide: true,
  });
  if (r.error) throw r.error;
  return r.status == null ? 1 : r.status;
}

main().then((code) => {
  process.exitCode = code;
}).catch((e) => {
  console.error('[deploy] ' + (e && e.message ? e.message : e));
  process.exitCode = 1;
});
