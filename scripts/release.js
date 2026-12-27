'use strict';

/* 发布客户端：打包当前代码为 tar.gz，经接口上传并触发热更新部署（自动验活/失败自动回滚）。
 * 零依赖，仅使用 Node 22 内置 fetch / zlib / child_process。
 * 用法：
 *   DEPLOY_TOKEN=xxx node scripts/release.js [--url http://127.0.0.1:8787] [--path-token] [--check] [--force] [--skip-git-check]
 *   node scripts/release.js --pack-only --out data/app.tgz [--skip-git-check]
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const appPaths = require('../lib/app-paths');
const spec = require('../lib/deploy/package-spec');
const pathToken = require('../lib/deploy/path-token');
const tar = require('../lib/deploy/tar');

const ROOT = appPaths.CODE_ROOT;

function parseArgs(argv) {
  const out = {
    url: process.env.DEPLOY_URL || 'http://127.0.0.1:8787',
    token: process.env.DEPLOY_TOKEN || '',
    sharecode: process.env.DEPLOY_SHARECODE || '',
    pathToken: /^(1|true|yes)$/i.test(String(process.env.DEPLOY_PATH_TOKEN || '')),
    check: false,
    force: false,
    skipGitCheck: false,
    packOnly: false,
    out: '',
    actor: '',
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--url') out.url = argv[++i] || out.url;
    else if (a === '--token') out.token = argv[++i] || '';
    else if (a === '--sharecode') out.sharecode = argv[++i] || '';
    else if (a === '--path-token') out.pathToken = true;
    else if (a === '--check') out.check = true;
    else if (a === '--force') out.force = true;
    else if (a === '--skip-git-check') out.skipGitCheck = true;
    else if (a === '--pack-only') out.packOnly = true;
    else if (a === '--out') out.out = argv[++i] || '';
    else if (a === '--actor') out.actor = argv[++i] || '';
    else if (a === '-h' || a === '--help') out.help = true;
    else throw new Error('未知参数: ' + a);
  }
  const raw = String(out.url || '').trim();
  try {
    const parsed = new URL(raw);
    out.url = parsed.origin;
    if (!out.sharecode) out.sharecode = parsed.searchParams.get('sharecode') || '';
  } catch {
    out.url = raw.replace(/\/+$/, '');
  }
  out.sharecode = String(out.sharecode || '').trim();
  return out;
}

function apiUrl(options, pathname) {
  const route = options.pathToken ? pathToken.rewriteAdminPath(pathname, options.token) : pathname;
  const u = new URL(route, options.url);
  if (options.sharecode) u.searchParams.set('sharecode', options.sharecode);
  return u.toString();
}

function authHeaders(options, extra = {}) {
  if (options.pathToken) return { ...extra };
  return { Authorization: `Bearer ${options.token}`, ...extra };
}

function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  return { ok: r.status === 0, stdout: String(r.stdout || '').trim(), stderr: String(r.stderr || '').trim() };
}

function checkGit() {
  const status = git(['status', '--porcelain']);
  if (!status.ok) return { ok: false, error: '无法执行 git status: ' + status.stderr };
  if (status.stdout) {
    return { ok: false, error: '工作区不干净（请先提交或暂存后再发布）：\n' + status.stdout };
  }
  const behind = git(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}']);
  if (behind.ok) {
    const parts = behind.stdout.split(/\s+/).map((n) => Number(n) || 0);
    if (parts[1] > 0) return { ok: false, error: `当前分支落后远端 ${parts[1]} 个提交，请先 git pull --rebase` };
  }
  return { ok: true };
}

function readPackage() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')); } catch { return {}; }
}

function walkDir(relDir, acc, ignore) {
  const absDir = path.join(ROOT, relDir);
  let entries = [];
  try { entries = fs.readdirSync(absDir, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (ent.isSymbolicLink()) continue;
    const rel = relDir + '/' + ent.name;
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === '.git') continue;
      walkDir(rel, acc, ignore);
    } else if (ent.isFile()) {
      collectFile(rel, acc, ignore);
    }
  }
}

function collectFile(rel, acc, ignore) {
  const p = rel.replace(/\\/g, '/');
  if (!spec.isAllowedPath(p)) { ignore.push(p); return; }
  const abs = path.join(ROOT, ...p.split('/'));
  let st;
  try { st = fs.statSync(abs); } catch { return; }
  if (!st.isFile()) return;
  if (st.size > spec.LIMITS.maxFileBytes) throw new Error(`文件超过单文件上限: ${p} (${st.size} bytes)`);
  const data = fs.readFileSync(abs);
  if (acc.totalBytes + data.length > spec.LIMITS.maxExtractedBytes) throw new Error('代码总大小超过解压上限');
  acc.totalBytes += data.length;
  acc.files.push({ path: p, data });
  if (acc.files.length > spec.LIMITS.maxFiles) throw new Error('文件数超过上限');
}

function collectFiles() {
  const acc = { files: [], totalBytes: 0 };
  const ignore = [];
  for (const exact of spec.ALLOWED_EXACT) {
    if (exact === 'RELEASE.json') continue;
    if (fs.existsSync(path.join(ROOT, ...exact.split('/')))) collectFile(exact, acc, ignore);
  }
  for (const prefix of spec.ALLOWED_PREFIXES) walkDir(prefix.slice(0, -1), acc, ignore);
  return { files: acc.files, totalBytes: acc.totalBytes, ignored: ignore };
}

function buildArchive(options) {
  const pkg = readPackage();
  const rev = git(['rev-parse', 'HEAD']);
  const commit = rev.ok && spec.isCommit(rev.stdout.toLowerCase()) ? rev.stdout.toLowerCase() : '';
  if (!options.skipGitCheck && !commit) throw new Error('无法读取 git commit');
  const releaseId = spec.makeReleaseId(commit);
  const collected = collectFiles();
  const manifest = {
    name: String(pkg.name || 'qqq-vix-monitor'),
    version: String(pkg.version || '0.0.0'),
    releaseId,
    commit: commit || '0000000',
    entry: 'server.js',
    builtAt: new Date().toISOString(),
    node: process.version,
    fileCount: collected.files.length + 1,
  };
  const files = [{ path: 'RELEASE.json', data: Buffer.from(JSON.stringify(manifest, null, 2)) }, ...collected.files];
  const tarBuf = tar.packTar(files);
  const gz = zlib.gzipSync(tarBuf, { level: 9 });
  if (gz.length > spec.LIMITS.maxArchiveBytes) throw new Error('归档体积超过上限: ' + gz.length);
  const sha256 = crypto.createHash('sha256').update(gz).digest('hex');
  return { manifest, files: files.length, rawBytes: collected.totalBytes, gz, sha256, ignored: collected.ignored };
}

async function requestJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  return { status: res.status, json, text };
}

function buildMultipart(built) {
  const boundary = '----qqqrelease' + crypto.randomBytes(12).toString('hex');
  const field = (name, value) => Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
  );
  const fileHead = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="app-${built.manifest.releaseId}.tgz"\r\n`
    + 'Content-Type: application/gzip\r\n\r\n'
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    boundary,
    body: Buffer.concat([
      field('releaseId', built.manifest.releaseId),
      field('sha256', built.sha256),
      fileHead,
      built.gz,
      tail,
    ]),
  };
}

async function uploadArtifact(options, built) {
  let headers;
  let body;
  if (options.pathToken) {
    const mp = buildMultipart(built);
    headers = authHeaders(options, { 'Content-Type': `multipart/form-data; boundary=${mp.boundary}` });
    body = mp.body;
  } else {
    headers = authHeaders(options, {
      'Content-Type': 'application/gzip',
      'X-Deploy-Release-Id': built.manifest.releaseId,
      'X-Release-Id': built.manifest.releaseId,
      'X-Checksum-Sha256': built.sha256,
    });
    body = built.gz;
  }
  const res = await requestJson(apiUrl(options, '/api/admin/artifacts'), {
    method: 'POST',
    headers,
    body,
  });
  if (res.status !== 201 || !res.json || !res.json.ok) {
    throw new Error(`上传失败 HTTP ${res.status}: ${res.json && res.json.error ? res.json.error : res.text.slice(0, 300)}`);
  }
  return res.json;
}

async function pollDeploy(options, built, timeoutMs = 120000) {
  const started = Date.now();
  let lastPhase = '';
  let lastBody = null;
  while (Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, 1000));
    let st;
    try {
      st = await requestJson(apiUrl(options, '/api/admin/deploy/status'), { headers: authHeaders(options) });
    } catch (e) {
      if (!lastPhase) lastPhase = 'restarting';
      process.stdout.write('.');
      continue;
    }
    if (st.status !== 200 || !st.json) {
      process.stdout.write('.');
      continue;
    }
    const body = st.json;
    lastBody = body;
    const phase = String(body.phase || '');
    if (phase !== lastPhase) {
      lastPhase = phase;
      console.log(`\n[release] 部署阶段: ${phase}${body.error ? ' error=' + body.error : ''}`);
    }
    if (phase === 'ok' && body.last && body.last.ok === true) {
      let ver = null;
      try { ver = await requestJson(apiUrl(options, '/api/version')); } catch { /* ignore */ }
      const got = ver && ver.json ? ver.json.releaseId : null;
      if (got === built.manifest.releaseId) return { ok: true, phase, body, version: ver.json };
      // 新版本尚未接替请求时继续等待
      process.stdout.write('.');
      continue;
    }
    if (phase === 'rolled_back' || phase === 'failed' || phase === 'rejected') {
      return { ok: false, phase, body };
    }
  }
  return { ok: false, phase: lastPhase || 'timeout', body: lastBody, timeout: true };
}

function printHelp() {
  console.log(`用法: node scripts/release.js [options]
  --url <url>         服务地址，支持页面/带 sharecode 的 URL，默认 DEPLOY_URL 或 http://127.0.0.1:8787
  --token <token>     部署令牌，默认环境变量 DEPLOY_TOKEN
  --path-token        将令牌放入 /api/admin/t/<token>/... 路径并省略 Authorization（适配剥离请求头的网关）
  --sharecode <code>  待分享网关参数，默认取环境变量 DEPLOY_SHARECODE 或 --url 查询串
  --check             只上传并做预检（不切换、不重启）
  --force             忽略同包/同提交幂等跳过与繁忙门
  --skip-git-check    跳过工作区干净与落后远端检查（仅本地测试）
  --pack-only         只生成归档文件
  --out <file>        --pack-only 输出路径
  --actor <name>      记录到审计的操作者
  -h, --help          显示帮助`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) { printHelp(); return 0; }

  if (!options.skipGitCheck) {
    const g = checkGit();
    if (!g.ok) {
      console.error('[release] 发布前检查失败：' + g.error);
      return 1;
    }
  }

  const built = buildArchive(options);
  console.log(`[release] 已打包 releaseId=${built.manifest.releaseId} commit=${built.manifest.commit.slice(0, 7)} files=${built.files} raw=${built.rawBytes}B gz=${built.gz.length}B sha256=${built.sha256.slice(0, 12)}…`);
  if (built.ignored.length) console.log(`[release] 已跳过不允许发布文件 ${built.ignored.length} 个`);

  if (options.packOnly) {
    const target = path.resolve(options.out || path.join(appPaths.DATA_DIR, 'deploy', 'out', `app-${built.manifest.releaseId}.tgz`));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, built.gz);
    console.log(`[release] 归档已写入 ${target}`);
    return 0;
  }

  if (!options.token) {
    console.error('[release] 缺少 DEPLOY_TOKEN（请通过环境变量或 --token 提供）');
    return 1;
  }
  if (!options.url) {
    console.error('[release] 缺少服务地址 --url');
    return 1;
  }

  const up = await uploadArtifact(options, built);
  console.log(`[release] 上传成功 uploadId=${up.uploadId}`);
  const payload = {
    uploadId: up.uploadId,
    sha256: built.sha256,
    check: options.check,
    force: options.force,
    actor: options.actor || 'release-script',
  };
  const dep = await requestJson(apiUrl(options, '/api/admin/deploy'), {
    method: 'POST',
    headers: authHeaders(options, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (dep.status !== 202 && dep.status !== 200) {
    console.error(`[release] 部署受理失败 HTTP ${dep.status}: ${dep.json && dep.json.error ? dep.json.error : dep.text.slice(0, 300)}`);
    return 1;
  }
  if (options.check) {
    console.log('[release] 预检通过：' + JSON.stringify(dep.json, null, 2));
    return 0;
  }
  if (dep.status === 200 && dep.json && dep.json.skipped) {
    console.log(`[release] 跳过部署：${dep.json.reason || ''} ${dep.json.message || ''}`);
    return 0;
  }
  if (dep.json && dep.json.duplicate) {
    console.log('[release] 同包部署已在进行中，等待其完成…');
  } else {
    console.log(`[release] 部署已受理 releaseId=${built.manifest.releaseId}，等待验活/自动回滚结果…`);
  }
  const result = await pollDeploy(options, built);
  if (result.ok) {
    console.log(`[release] 部署成功 releaseId=${result.version.releaseId} version=${result.version.version} pid=${result.body.last && result.body.last.newPid ? result.body.last.newPid : '?'}`);
    return 0;
  }
  console.error(`[release] 部署未成功 phase=${result.phase}${result.timeout ? ' (等待超时)' : ''}${result.body && result.body.error ? ' error=' + result.body.error : ''}`);
  if (result.body && result.body.last) {
    console.error('[release] 最后状态: ' + JSON.stringify(result.body.last, null, 2));
  }
  return 2;
}

main().then((code) => {
  process.exitCode = code;
}).catch((e) => {
  console.error('[release] 失败:', e && e.message ? e.message : e);
  process.exitCode = 1;
});
