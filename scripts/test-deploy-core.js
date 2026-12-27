'use strict';

/* 离线单测：部署制品校验（tar/白名单/上传/清单/状态机/幂等/回滚）与数据库快照。
 * 全程使用临时 APP_DATA_DIR / APP_CONFIG_DIR，不触碰仓库 data/ 与 .env。 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { Readable } = require('stream');
const assert = require('node:assert/strict');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'qqq-deploy-test-'));
process.env.APP_DATA_DIR = path.join(TMP_ROOT, 'data');
process.env.APP_CONFIG_DIR = path.join(TMP_ROOT, 'config');
fs.mkdirSync(process.env.APP_CONFIG_DIR, { recursive: true });

const spec = require('../lib/deploy/package-spec');
const tar = require('../lib/deploy/tar');
const upload = require('../lib/deploy/upload');
const manager = require('../lib/deploy/manager');
const runtimeInfo = require('../lib/deploy/runtime-info');
const dbBackup = require('../lib/db-backup');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function fakeReq(buf, headers = {}) {
  const r = new Readable({
    read() {
      this.push(buf);
      this.push(null);
    },
  });
  r.headers = headers;
  r.method = 'POST';
  return r;
}

function fakeReqChunked(buf, headers = {}, chunkSize = 7) {
  const chunks = [];
  for (let i = 0; i < buf.length; i += chunkSize) chunks.push(buf.subarray(i, i + chunkSize));
  let idx = 0;
  const r = new Readable({
    read() {
      if (idx < chunks.length) this.push(chunks[idx++]);
      else this.push(null);
    },
  });
  r.headers = headers;
  r.method = 'POST';
  return r;
}

function makeGz(releaseId, commit = 'abcdef1', extraFiles = []) {
  const manifest = {
    name: 'qqq-vix-monitor',
    version: '1.2.0-test',
    releaseId,
    commit,
    entry: 'server.js',
    builtAt: new Date().toISOString(),
    fileCount: 4,
  };
  const files = [
    { path: 'RELEASE.json', data: Buffer.from(JSON.stringify(manifest)) },
    { path: 'package.json', data: Buffer.from(JSON.stringify({ name: 'qqq-vix-monitor', version: '1.2.0-test' })) },
    { path: 'server.js', data: Buffer.from("'use strict'; console.log('stub');\n") },
    { path: 'lib/a.js', data: Buffer.from("'use strict'; module.exports = 1;\n") },
    ...extraFiles,
  ];
  return { manifest, gz: zlib.gzipSync(tar.packTar(files)) };
}

function rawTarEntry(name, content = '', typeflag = '0') {
  const BLOCK = 512;
  const data = Buffer.from(content);
  const h = Buffer.alloc(BLOCK, 0);
  h.write(name, 0, 100, 'utf8');
  h.write('0000644\0', 100, 8, 'ascii');
  h.write('0000000\0', 108, 8, 'ascii');
  h.write('0000000\0', 116, 8, 'ascii');
  h.write((data.length.toString(8).padStart(11, '0') + '\0'), 124, 12, 'ascii');
  h.write('00000000000\0', 136, 12, 'ascii');
  h.fill(0x20, 148, 156);
  h.write(typeflag, 156, 1, 'ascii');
  h.write('ustar\0', 257, 6, 'ascii');
  h.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (let i = 0; i < BLOCK; i += 1) sum += h[i];
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  const pad = (BLOCK - (data.length % BLOCK)) % BLOCK;
  return Buffer.concat([h, data, Buffer.alloc(pad, 0), Buffer.alloc(BLOCK * 2, 0)]);
}

const results = [];
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    results.push({ ok: true, name });
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (e) {
    results.push({ ok: false, name, error: e });
    console.log(`  FAIL  ${name}\n        ${e && e.message ? e.message : e}`);
  }
}

async function main() {
  console.log('[1] tar 与制品校验');

  await test('packTar/inspectArchive 正常归档并还原清单', () => {
    const { manifest, gz } = makeGz('20261227-000000-abcdef1-123456');
    const file = path.join(TMP_ROOT, 'ok.tgz');
    fs.writeFileSync(file, gz);
    const out = tar.inspectArchive(file);
    assert.equal(out.manifest.releaseId, manifest.releaseId);
    assert.equal(out.manifest.version, '1.2.0-test');
    assert.equal(out.entries.length, 4);
  });

  await test('拒绝路径穿越条目', () => {
    const raw = zlib.gzipSync(rawTarEntry('../evil.js', 'bad'));
    const file = path.join(TMP_ROOT, 'trav.tgz');
    fs.writeFileSync(file, raw);
    assert.throws(() => tar.inspectArchive(file), /非法路径|路径|穿越/);
  });

  await test('拒绝符号链接条目', () => {
    const raw = zlib.gzipSync(rawTarEntry('lib/link.js', '', '2'));
    const file = path.join(TMP_ROOT, 'symlink.tgz');
    fs.writeFileSync(file, raw);
    assert.throws(() => tar.inspectArchive(file), /链接|类型|非法/);
  });

  await test('拒绝白名单外路径', () => {
    const raw = rawTarEntry('data/dashboard.db', 'x');
    assert.throws(() => tar.parseTar(raw), /白名单|路径/);
    const secret = rawTarEntry('public/.env', 'SECRET=1');
    assert.throws(() => tar.parseTar(secret), /白名单|路径/);
  });

  await test('允许 lib/data 代码目录且继续拒绝根 data 目录', () => {
    assert.equal(spec.isAllowedPath('lib/data/market-hub.js'), true);
    assert.equal(spec.isAllowedPath('data/dashboard.db'), false);
    const packed = zlib.gzipSync(tar.packTar([
      { path: 'RELEASE.json', data: Buffer.from(JSON.stringify({ name: 'x', version: '1', releaseId: '20261227-000000-abcdef1-123456', commit: 'abcdef1', entry: 'server.js', builtAt: new Date().toISOString() })) },
      { path: 'package.json', data: Buffer.from('{}') },
      { path: 'server.js', data: Buffer.from('x') },
      { path: 'lib/data/market-hub.js', data: Buffer.from('x') },
    ]));
    const file = path.join(TMP_ROOT, 'libdata.tgz');
    fs.writeFileSync(file, packed);
    const out = tar.inspectArchive(file);
    assert.ok(out.entries.some((e) => e.path === 'lib/data/market-hub.js'));
  });

  await test('拒绝清单缺失或非法 releaseId', () => {
    const bad = zlib.gzipSync(tar.packTar([
      { path: 'RELEASE.json', data: Buffer.from(JSON.stringify({ name: 'x', version: '1', releaseId: 'bad', commit: 'abcdef1', entry: 'server.js', builtAt: new Date().toISOString() })) },
      { path: 'package.json', data: Buffer.from('{}') },
      { path: 'server.js', data: Buffer.from('x') },
    ]));
    const file = path.join(TMP_ROOT, 'badmanifest.tgz');
    fs.writeFileSync(file, bad);
    assert.throws(() => tar.inspectArchive(file), /releaseId/);
  });

  console.log('[2] 上传接收');

  const incoming = path.join(TMP_ROOT, 'incoming');
  fs.mkdirSync(incoming, { recursive: true });

  await test('原始二进制上传：sha256 正确落盘并写 meta', async () => {
    const { manifest, gz } = makeGz('20261227-010000-abcdef1-111111');
    const hash = sha256(gz);
    const req = fakeReq(gz, {
      'content-type': 'application/gzip',
      'x-release-id': manifest.releaseId,
      'x-checksum-sha256': hash,
    });
    const out = await upload.receiveUpload(req, { incomingDir: incoming });
    assert.equal(out.releaseId, manifest.releaseId);
    assert.equal(out.sha256, hash);
    assert.ok(fs.existsSync(path.join(incoming, `${out.uploadId}.tgz`)));
    assert.ok(fs.existsSync(path.join(incoming, `${out.uploadId}.json`)));
  });

  await test('上传 sha256 不匹配被拒绝且不留残片', async () => {
    const { manifest, gz } = makeGz('20261227-010001-abcdef1-222222');
    const req = fakeReq(gz, {
      'content-type': 'application/gzip',
      'x-release-id': manifest.releaseId,
      'x-checksum-sha256': '0'.repeat(64),
    });
    await assert.rejects(() => upload.receiveUpload(req, { incomingDir: incoming }), /sha256/);
    const parts = fs.readdirSync(incoming).filter((n) => n.endsWith('.part'));
    assert.equal(parts.length, 0);
  });

  await test('multipart 上传：file + releaseId + sha256', async () => {
    const { manifest, gz } = makeGz('20261227-010002-abcdef1-333333');
    const hash = sha256(gz);
    const boundary = '----testboundary123';
    const head = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="releaseId"\r\n\r\n${manifest.releaseId}\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="sha256"\r\n\r\n${hash}\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="app.tgz"\r\nContent-Type: application/gzip\r\n\r\n`,
    );
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const body = Buffer.concat([head, gz, tail]);
    const req = fakeReqChunked(body, { 'content-type': `multipart/form-data; boundary=${boundary}` });
    const out = await upload.receiveUpload(req, { incomingDir: incoming });
    assert.equal(out.releaseId, manifest.releaseId);
    assert.equal(out.sha256, hash);
  });

  await test('cleanupIncoming 清理过期上传并保护指定 uploadId', () => {
    const dir = path.join(TMP_ROOT, 'incoming-clean');
    fs.mkdirSync(dir, { recursive: true });
    const old = path.join(dir, 'up_20260101T000000000Z_aaaaaaaaaaaaaaaa.tgz');
    const oldJson = `${old}.json`;
    const prot = path.join(dir, 'up_20260101T000000000Z_bbbbbbbbbbbbbbbb.tgz');
    const part = path.join(dir, 'up_20261227T000000000Z_cccccccccccccccc.tgz.part');
    for (const f of [old, oldJson, prot, part]) fs.writeFileSync(f, 'x');
    const stale = Date.now() - 48 * 3600 * 1000;
    fs.utimesSync(old, new Date(stale), new Date(stale));
    fs.utimesSync(oldJson, new Date(stale), new Date(stale));
    fs.utimesSync(prot, new Date(stale), new Date(stale));
    fs.utimesSync(part, new Date(stale), new Date(stale));
    const removed = upload.cleanupIncoming(dir, 'up_20260101T000000000Z_bbbbbbbbbbbbbbbb');
    assert.ok(removed >= 2);
    assert.ok(fs.existsSync(prot));
    assert.ok(!fs.existsSync(old));
    assert.ok(!fs.existsSync(part));
  });

  console.log('[3] 部署管理与状态机');

  await test('deploy check 预检返回文件数与大小且不落盘版本目录', async () => {
    manager.ensureState();
    const before = manager.readLast().phase;
    const { manifest, gz } = makeGz('20261227-020000-abcdef1-aaaaaa');
    const req = fakeReq(gz, { 'content-type': 'application/gzip', 'x-release-id': manifest.releaseId, 'x-checksum-sha256': sha256(gz) });
    const up = await upload.receiveUpload(req, { incomingDir: manager.INCOMING_DIR });
    const out = manager.deploy({ uploadId: up.uploadId, sha256: up.sha256, check: true }, { runtimeInfo: runtimeInfo.get() });
    assert.equal(out.status, 200);
    assert.equal(out.body.dry, true);
    assert.equal(out.body.checks.fileCount, 4);
    assert.ok(out.body.checks.totalBytes > 0);
    assert.equal(fs.existsSync(path.join(manager.RELEASES_DIR, manifest.releaseId)), false);
    assert.equal(manager.readLast().phase, before);
  });

  let firstUp;
  let firstManifest;
  await test('deploy 受理 202：提取不可变版本目录、切 active 指针、部署前 DB 快照', async () => {
    const { manifest, gz } = makeGz('20261227-021000-abcdef1-bbbbbb');
    firstManifest = manifest;
    const req = fakeReq(gz, { 'content-type': 'application/gzip', 'x-release-id': manifest.releaseId, 'x-checksum-sha256': sha256(gz) });
    firstUp = await upload.receiveUpload(req, { incomingDir: manager.INCOMING_DIR });
    const out = manager.deploy({ uploadId: firstUp.uploadId, sha256: firstUp.sha256, actor: 'tester' }, { runtimeInfo: runtimeInfo.get() });
    assert.equal(out.status, 202);
    assert.equal(out.body.phase, 'accepted');
    assert.ok(out.restartContext && out.restartContext.kind === 'deploy');
    const dir = path.join(manager.RELEASES_DIR, manifest.releaseId);
    assert.ok(fs.existsSync(path.join(dir, 'server.js')));
    assert.equal(manager.getActive().releaseId, manifest.releaseId);
    const last = manager.readLast();
    assert.equal(last.phase, 'accepted');
    assert.ok(last.preDeployBackup);
    assert.ok(fs.existsSync(path.join(dbBackup.SNAPSHOT_DIR, last.preDeployBackup)));
  });

  await test('在途部署重复同包返回 202 duplicate，不同包返回 409 running', async () => {
    const same = manager.deploy({ uploadId: firstUp.uploadId, sha256: firstUp.sha256 }, { runtimeInfo: runtimeInfo.get() });
    assert.equal(same.status, 202);
    assert.equal(same.body.duplicate, true);
    const other = makeGz('20261227-021001-abcdef1-cccccc');
    const req = fakeReq(other.gz, { 'content-type': 'application/gzip', 'x-release-id': other.manifest.releaseId, 'x-checksum-sha256': sha256(other.gz) });
    const up = await upload.receiveUpload(req, { incomingDir: manager.INCOMING_DIR });
    const denied = manager.deploy({ uploadId: up.uploadId, sha256: up.sha256 }, { runtimeInfo: runtimeInfo.get() });
    assert.equal(denied.status, 409);
    assert.equal(denied.body.reason, 'running');
  });

  await test('部署成功标记 ok，同归档再次部署被幂等跳过', () => {
    manager.finishDeployOk({ healthyAttempts: 3, versionMatch: true }, { newPid: 999 });
    const last = manager.readLast();
    assert.equal(last.phase, 'ok');
    assert.equal(last.ok, true);
    assert.equal(last.checks.healthyAttempts, 3);
    const again = manager.deploy({ uploadId: firstUp.uploadId, sha256: firstUp.sha256 }, { runtimeInfo: runtimeInfo.get() });
    assert.equal(again.status, 200);
    assert.equal(again.body.skipped, true);
    assert.equal(again.body.reason, 'same_artifact');
  });

  await test('重启进行中返回 409 busy', async () => {
    const { manifest, gz } = makeGz('20261227-022000-abcdef1-dddddd');
    const req = fakeReq(gz, { 'content-type': 'application/gzip', 'x-release-id': manifest.releaseId, 'x-checksum-sha256': sha256(gz) });
    const up = await upload.receiveUpload(req, { incomingDir: manager.INCOMING_DIR });
    const out = manager.deploy({ uploadId: up.uploadId, sha256: up.sha256 }, { runtimeInfo: runtimeInfo.get(), restart: { inProgress: true, scheduled: false } });
    assert.equal(out.status, 409);
    assert.equal(out.body.reason, 'busy');
  });

  await test('sha256 与上传制品不一致返回 400', () => {
    const out = manager.deploy({ uploadId: firstUp.uploadId, sha256: 'f'.repeat(64) }, { runtimeInfo: runtimeInfo.get() });
    assert.equal(out.status, 400);
    assert.equal(out.body.reason, 'sha256_mismatch');
  });

  await test('手工回滚到 legacy 根目录并标记成功', () => {
    const rb = manager.rollback({ actor: 'tester' }, { runtimeInfo: runtimeInfo.get() });
    assert.equal(rb.status, 202);
    assert.equal(rb.restartContext.kind, 'rollback');
    assert.equal(manager.getActive().legacy, true);
    manager.finishManualRollbackOk({ healthyAttempts: 3 });
    const last = manager.readLast();
    assert.equal(last.phase, 'rolled_back');
    assert.equal(last.ok, true);
  });

  await test('新版本失败后 restoreActive(previous) 回到上一版本并记录 rolled_back', async () => {
    const { manifest, gz } = makeGz('20261227-023000-abcdef1-eeeeee');
    const req = fakeReq(gz, { 'content-type': 'application/gzip', 'x-release-id': manifest.releaseId, 'x-checksum-sha256': sha256(gz) });
    const up = await upload.receiveUpload(req, { incomingDir: manager.INCOMING_DIR });
    const out = manager.deploy({ uploadId: up.uploadId, sha256: up.sha256 }, { runtimeInfo: runtimeInfo.get() });
    assert.equal(out.status, 202);
    const prev = out.restartContext.previous;
    manager.restoreActive(prev);
    manager.finishDeployRolledBack('新进程退出', { healthyAttempts: 0 });
    const last = manager.readLast();
    assert.equal(last.phase, 'rolled_back');
    assert.equal(last.ok, false);
    assert.equal(last.error, '新进程退出');
    assert.equal(manager.getActive().legacy, true);
    const hist = manager.readHistory().find((h) => h.releaseId === manifest.releaseId);
    assert.ok(hist && hist.phase === 'rolled_back');
  });

  await test('status 汇总运行信息与历史', () => {
    const st = manager.status({ runtimeInfo: runtimeInfo.get() });
    assert.equal(st.ok, true);
    assert.equal(st.legacy, true);
    assert.ok(Array.isArray(st.history));
    assert.ok(st.active && typeof st.active.legacy === 'boolean');
  });

  console.log('[4] 数据库持久快照');

  await test('createSnapshot 生成完整性 ok 的快照、元数据与 sha256', () => {
    const snap = dbBackup.createSnapshot('manual');
    assert.equal(snap.integrity, 'ok');
    assert.equal(snap.reason, 'manual');
    assert.ok(snap.size > 0);
    const file = path.join(dbBackup.SNAPSHOT_DIR, snap.name);
    assert.ok(fs.existsSync(file));
    assert.equal(dbBackup.sha256File(file), snap.sha256);
    const list = dbBackup.listSnapshots();
    assert.ok(list.some((s) => s.name === snap.name));
    assert.equal(dbBackup.resolveSnapshot(snap.name), file);
    assert.equal(dbBackup.resolveSnapshot('../package.json'), null);
  });

  await test('自动快照同日去重且 pre-deploy 快照可列出', () => {
    const a = dbBackup.createSnapshot('scheduled');
    const b = dbBackup.createSnapshot('scheduled');
    assert.notEqual(a.name, b.name);
    const list = dbBackup.listSnapshots();
    const sched = list.filter((s) => s.reason.startsWith('scheduled'));
    assert.equal(sched.length, 1);
    assert.equal(sched[0].name, b.name);
    assert.ok(list.some((s) => s.reason.startsWith('pre-deploy:') || s.reason === 'manual'));
  });
}

main().then(() => {
  console.log(`\n${passed}/${results.length} passed`);
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch { /* ignore */ }
  if (passed !== results.length) process.exit(1);
}).catch((e) => {
  console.error(e);
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(1);
});
