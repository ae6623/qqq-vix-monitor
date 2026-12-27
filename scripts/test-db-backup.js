'use strict';

/* 离线单测：数据库持久快照（完整性/sha256/列表/保留策略）。
 * 运行：node scripts/test-db-backup.js；使用临时目录，不触碰仓库 data/。 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'qqq-db-backup-test-'));
process.env.APP_DATA_DIR = path.join(TMP_ROOT, 'data');
process.env.APP_CONFIG_DIR = path.join(TMP_ROOT, 'config');
fs.mkdirSync(process.env.APP_CONFIG_DIR, { recursive: true });

const db = require('../lib/db');
const backups = require('../lib/db-backup');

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

function clearSnapshots() {
  for (const name of fs.readdirSync(backups.SNAPSHOT_DIR)) {
    try { fs.unlinkSync(path.join(backups.SNAPSHOT_DIR, name)); } catch { /* ignore */ }
  }
}

function fakeSnapshot(name, createdAt, reason) {
  const file = path.join(backups.SNAPSHOT_DIR, name);
  fs.writeFileSync(file, 'sqlite-placeholder');
  fs.writeFileSync(file + '.json', JSON.stringify({
    name, size: 16, sha256: '0'.repeat(64), mode: 'vacuum', integrity: 'ok', reason, createdAt,
  }));
}

async function main() {
  db.init();
  db.kvSet('backup-test-key', { ok: true });
  fs.mkdirSync(backups.SNAPSHOT_DIR, { recursive: true });

  await test('createSnapshot 生成完整快照并写入元数据', () => {
    const snap = backups.createSnapshot('manual');
    assert.equal(snap.integrity, 'ok');
    assert.equal(snap.reason, 'manual');
    const file = path.join(backups.SNAPSHOT_DIR, snap.name);
    assert.ok(fs.existsSync(file));
    assert.ok(fs.existsSync(file + '.json'));
    assert.equal(backups.sha256File(file), snap.sha256);
    const listed = backups.listSnapshots().find((s) => s.name === snap.name);
    assert.ok(listed);
    assert.equal(listed.integrity, 'ok');
    assert.equal(listed.sha256, snap.sha256);
  });

  await test('resolveSnapshot 仅接受快照文件名', () => {
    const snap = backups.createSnapshot('manual');
    assert.equal(backups.resolveSnapshot(snap.name), path.join(backups.SNAPSHOT_DIR, snap.name));
    assert.equal(backups.resolveSnapshot('../dashboard.db'), null);
    assert.equal(backups.resolveSnapshot('package.json'), null);
    assert.equal(backups.resolveSnapshot(snap.name.replace('.db', '.db/../x')), null);
  });

  await test('自动快照同日去重且 hasAutoSnapshotForDay 正确', () => {
    clearSnapshots();
    const d = new Date();
    const dayKey = new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const a = backups.createSnapshot('scheduled');
    const b = backups.createSnapshot('scheduled');
    const sched = backups.listSnapshots().filter((s) => s.reason === 'scheduled');
    assert.equal(sched.length, 1);
    assert.equal(sched[0].name, b.name);
    assert.ok(a.name !== b.name);
    assert.equal(backups.hasAutoSnapshotForDay(b.createdAt.slice(0, 10)), true);
    assert.equal(backups.hasAutoSnapshotForDay(dayKey), true);
  });

  await test('保留策略：自动最多 7 份、同日去重、超 14 天清理、手动超 30 天清理', () => {
    clearSnapshots();
    for (let day = 1; day <= 10; day += 1) {
      const dd = String(day).padStart(2, '0');
      fakeSnapshot(`dashboard-202612${dd}T010000.db`, `2026-12-${dd}T01:00:00.000Z`, 'scheduled');
    }
    // 同日两份自动快照只留较新
    fakeSnapshot('dashboard-20261210T020000.db', '2026-12-10T02:00:00.000Z', 'scheduled');
    // 超 14 天自动快照
    fakeSnapshot('dashboard-20261101T010000.db', '2026-11-01T01:00:00.000Z', 'scheduled');
    // 手动快照：一份超 30 天、一份保留
    fakeSnapshot('dashboard-20261001T010000.db', '2026-10-01T01:00:00.000Z', 'manual');
    fakeSnapshot('dashboard-20261209T010000.db', '2026-12-09T01:00:00.000Z', 'manual');
    const now = Date.parse('2026-12-12T00:00:00.000Z');
    backups.pruneSnapshots(now);
    const list = backups.listSnapshots();
    const sched = list.filter((s) => s.reason === 'scheduled');
    assert.equal(sched.length, 7);
    assert.equal(sched[0].createdAt.slice(0, 10), '2026-12-10');
    assert.equal(sched[0].name, 'dashboard-20261210T020000.db');
    assert.ok(!list.some((s) => s.name === 'dashboard-20261101T010000.db'));
    assert.ok(!list.some((s) => s.name === 'dashboard-20261001T010000.db'));
    assert.ok(list.some((s) => s.name === 'dashboard-20261209T010000.db'));
  });

  await test('总保留上限 24 份，超出淘汰最旧快照', () => {
    clearSnapshots();
    for (let i = 0; i < 30; i += 1) {
      const day = String((i % 20) + 1).padStart(2, '0');
      const hour = String(Math.floor(i / 20) * 12 + 1).padStart(2, '0');
      fakeSnapshot(`dashboard-202612${day}T${hour}0000.db`, `2026-12-${day}T${hour}:00:00.000Z`, 'manual');
    }
    backups.pruneSnapshots(Date.parse('2026-12-20T00:00:00.000Z'));
    const list = backups.listSnapshots();
    assert.equal(list.length, 24);
    assert.equal(list[0].createdAt, '2026-12-20T01:00:00.000Z');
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
