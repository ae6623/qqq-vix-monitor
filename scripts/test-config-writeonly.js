'use strict';

/* 离线单测：DEPLOY_TOKEN 为 writeOnly 密钥，仅写 .env，不写 SQLite/备份，任何列表与 reveal 都不返回明文。 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'qqq-config-writeonly-'));
process.env.APP_DATA_DIR = path.join(TMP_ROOT, 'data');
process.env.APP_CONFIG_DIR = path.join(TMP_ROOT, 'config');
fs.mkdirSync(process.env.APP_CONFIG_DIR, { recursive: true });
delete process.env.DEPLOY_TOKEN;

const config = require('../lib/config');
const db = require('../lib/db');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

try {
  const token = 'dep_tok_offline_0123456789abcdef';
  const next = 'dep_tok_rotated_fedcba9876543210';

  check('初始状态 DEPLOY_TOKEN 标记 writeOnly 且不暴露明文', () => {
    const item = config.listConfig().find((it) => it.key === 'DEPLOY_TOKEN');
    assert.ok(item);
    assert.equal(item.writeOnly, true);
    assert.equal(item.noDb, true);
    assert.equal(item.secret, true);
    assert.equal(item.hasValue, false);
    const revealed = config.revealConfig('DEPLOY_TOKEN');
    assert.equal(revealed.writeOnly, true);
    assert.equal(revealed.value, '');
  });

  check('保存后写入 .env 与内存，不写 SQLite', () => {
    const saved = config.saveConfigBatch({ DEPLOY_TOKEN: token }, { group: '数据备份' });
    assert.deepEqual(saved.saved, ['DEPLOY_TOKEN']);
    assert.equal(saved.needsRestart, false);
    assert.equal(config.getConfig('DEPLOY_TOKEN'), token);
    const envText = fs.readFileSync(path.join(process.env.APP_CONFIG_DIR, '.env'), 'utf8');
    assert.ok(envText.includes(token));
    const rawDb = db.kvGet('app-config');
    const dbObj = rawDb && rawDb.value && typeof rawDb.value === 'object' ? rawDb.value : {};
    assert.equal(Object.prototype.hasOwnProperty.call(dbObj, 'DEPLOY_TOKEN'), false);
    assert.equal(JSON.stringify(dbObj).includes(token), false);
  });

  check('列表、批量 reveal 与单项 reveal 均不返回明文', () => {
    const item = config.listConfig().find((it) => it.key === 'DEPLOY_TOKEN');
    assert.equal(item.hasValue, true);
    assert.equal(item.writeOnly, true);
    assert.equal(item.source, '.env');
    assert.equal(item.value, '••••••••');
    assert.equal(item.masked, '••••••••');
    assert.equal(item.value.includes(token), false);
    const all = config.listConfig({ reveal: true });
    assert.equal(JSON.stringify(all).includes(token), false);
    assert.equal(config.revealConfig('DEPLOY_TOKEN').value, '');
  });

  check('配置备份不含 DEPLOY_TOKEN 明文或键名', () => {
    const backup = config.backupConfig();
    assert.equal(Object.prototype.hasOwnProperty.call(backup.values, 'DEPLOY_TOKEN'), false);
    assert.equal(JSON.stringify(backup).includes(token), false);
  });

  check('覆盖写入后仍保持只写脱敏，其它普通敏感项 reveal 行为不变', () => {
    const saved = config.saveConfigBatch({ DEPLOY_TOKEN: next }, { group: '数据备份' });
    assert.deepEqual(saved.saved, ['DEPLOY_TOKEN']);
    assert.equal(config.getConfig('DEPLOY_TOKEN'), next);
    const item = config.listConfig().find((it) => it.key === 'DEPLOY_TOKEN');
    assert.equal(item.masked, '••••••••');
    assert.equal(config.revealConfig('DEPLOY_TOKEN').value, '');
    const fred = config.revealConfig('FRED_API_KEY');
    assert.equal(fred.writeOnly, false);
  });

  console.log(`\n${passed}/5 passed`);
} finally {
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch { /* ignore */ }
}
