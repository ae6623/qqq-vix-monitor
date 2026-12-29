'use strict';

/* 版本化部署管理：上传校验、不可变版本目录、原子指针切换、幂等/繁忙门、审计与状态机。 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const appPaths = require('../app-paths');
const spec = require('./package-spec');
const tar = require('./tar');
const dbBackup = require('../db-backup');
const runtimeInfoMod = require('./runtime-info');

const DEPLOY_DIR = appPaths.DEPLOY_DIR;
const INCOMING_DIR = path.join(DEPLOY_DIR, 'incoming');
const RELEASES_DIR = path.join(DEPLOY_DIR, 'releases');
const TMP_DIR = path.join(DEPLOY_DIR, 'tmp');
const STATE_DIR = path.join(DEPLOY_DIR, 'state');
const ACTIVE_FILE = path.join(STATE_DIR, 'active.json');
const PREVIOUS_FILE = path.join(STATE_DIR, 'previous.json');
const LAST_FILE = path.join(STATE_DIR, 'last.json');
const HISTORY_FILE = path.join(STATE_DIR, 'history.json');
const AUDIT_FILE = path.join(STATE_DIR, 'audit.log');
const META_FILE = path.join(STATE_DIR, 'meta.json');

const IN_PROGRESS = new Set(['accepted', 'switching', 'verifying']);
const IN_FLIGHT_MS = 15 * 60 * 1000;
const BOOT_RECONCILE_GRACE_MS = 30 * 1000;
const KEEP_RELEASES = 5;

function ensureDirs() {
  for (const d of [DEPLOY_DIR, INCOMING_DIR, RELEASES_DIR, TMP_DIR, STATE_DIR]) {
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
  }
}

function readJson(file, def = null) {
  try {
    if (!fs.existsSync(file)) return def;
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'));
    return obj && typeof obj === 'object' ? obj : def;
  } catch {
    return def;
  }
}

function writeJsonAtomic(file, obj) {
  ensureDirs();
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { encoding: 'utf8', mode: 0o600 });
  try {
    fs.renameSync(tmp, file);
  } catch {
    try { fs.unlinkSync(file); } catch { /* ignore */ }
    fs.renameSync(tmp, file);
  }
}

function nowIso() { return new Date().toISOString(); }

function appendAudit(event) {
  try {
    ensureDirs();
    const line = JSON.stringify({ ts: nowIso(), ...event }) + '\n';
    fs.appendFileSync(AUDIT_FILE, line, { encoding: 'utf8', mode: 0o600 });
  } catch { /* ignore */ }
}

function ensureState() {
  ensureDirs();
  const codeRoot = appPaths.CODE_ROOT;
  let meta = readJson(META_FILE, null);
  if (!meta || !meta.legacyRoot) {
    meta = { legacyRoot: codeRoot, createdAt: nowIso() };
    writeJsonAtomic(META_FILE, meta);
  }
  let active = readJson(ACTIVE_FILE, null);
  if (!active || !active.codeRoot || !fs.existsSync(path.join(active.codeRoot, 'server.js'))) {
    const fallbackRoot = meta.legacyRoot && fs.existsSync(path.join(meta.legacyRoot, 'server.js'))
      ? meta.legacyRoot
      : codeRoot;
    active = {
      codeRoot: fallbackRoot,
      releaseId: null,
      commit: null,
      legacy: true,
      activatedAt: nowIso(),
    };
    writeJsonAtomic(ACTIVE_FILE, active);
  }
  return active;
}

function getActive() {
  return ensureState();
}

function getPrevious() {
  ensureState();
  return readJson(PREVIOUS_FILE, null);
}

function getLegacyRoot() {
  ensureState();
  const meta = readJson(META_FILE, {});
  return meta && meta.legacyRoot ? meta.legacyRoot : appPaths.CODE_ROOT;
}

function getActiveCodeRoot() {
  return getActive().codeRoot;
}

function readLast() {
  ensureState();
  return readJson(LAST_FILE, { phase: 'idle', ok: false });
}

function writeLast(obj) {
  ensureDirs();
  writeJsonAtomic(LAST_FILE, obj);
  return obj;
}

function patchLast(patch) {
  const cur = readLast();
  const next = { ...cur, ...patch, updatedAt: nowIso() };
  return writeLast(next);
}

function readHistory() {
  const arr = readJson(HISTORY_FILE, []);
  return Array.isArray(arr) ? arr : [];
}

function recordHistory(entry) {
  const list = readHistory();
  const key = entry.releaseId || entry.uploadId || '';
  const idx = list.findIndex((x) => (entry.releaseId && x.releaseId === entry.releaseId) || (entry.uploadId && x.uploadId === entry.uploadId));
  const rec = { ...(idx >= 0 ? list[idx] : {}), ...entry, at: entry.at || nowIso() };
  if (idx >= 0) list[idx] = rec;
  else list.unshift(rec);
  writeJsonAtomic(HISTORY_FILE, list.slice(0, 80));
  return rec;
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function reject(status, phase, reason, message) {
  return { status, body: { ok: false, phase, reason, message } };
}

function normalizeActor(v) {
  const s = String(v || '').trim().replace(/[^\w.@:-]/g, '').slice(0, 48);
  return s || 'unknown';
}

function isInProgressFresh(last) {
  if (!last || !IN_PROGRESS.has(last.phase)) return false;
  const t = Date.parse(last.at || last.updatedAt || '');
  return Number.isFinite(t) && Date.now() - t < IN_FLIGHT_MS;
}

function deploy(input, ctx = {}) {
  ensureState();
  const runtimeInfo = ctx.runtimeInfo || runtimeInfoMod.get();
  const restart = ctx.restart || null;
  const uploadId = String(input && input.uploadId || '').trim();
  const sha = String(input && input.sha256 || '').trim().toLowerCase();
  const force = !!(input && input.force);
  const check = !!(input && input.check);
  const actor = normalizeActor(input && input.actor);

  if (restart && (restart.inProgress || restart.scheduled)) return reject(409, 'rejected', 'busy', '已有重启/部署在进行中');
  const curLast = readLast();
  if (isInProgressFresh(curLast)) {
    if (!force && curLast.sha256 === sha && curLast.uploadId === uploadId) {
      return {
        status: 202,
        body: { ok: true, accepted: true, duplicate: true, phase: curLast.phase || 'accepted', reason: 'in_flight', message: '同包部署已受理，复用当前流程' },
      };
    }
    return reject(409, 'rejected', 'running', '已有部署在进行中');
  }
  if (!spec.isUploadId(uploadId)) return reject(400, 'rejected', 'invalid_upload_id', 'uploadId 非法');
  if (!spec.isSha256(sha)) return reject(400, 'rejected', 'invalid_sha256', 'sha256 必须为 64 位小写十六进制');

  const metaFile = path.join(INCOMING_DIR, `${uploadId}.json`);
  const archive = path.join(INCOMING_DIR, `${uploadId}.tgz`);
  const meta = readJson(metaFile, null);
  if (!meta || !fs.existsSync(archive)) return reject(400, 'rejected', 'artifact_missing', '上传制品不存在或已过期');
  if (String(meta.sha256 || '') !== sha) return reject(400, 'rejected', 'sha256_mismatch', 'sha256 与上传制品不一致');
  let actual = '';
  try { actual = sha256File(archive); } catch (e) {
    return reject(500, 'rejected', 'artifact_read_failed', '读取归档失败: ' + (e && e.message ? e.message : e));
  }
  if (actual !== sha) return reject(400, 'rejected', 'sha256_mismatch', '归档磁盘校验和不匹配');
  let inspected;
  try {
    inspected = tar.inspectArchive(archive);
  } catch (e) {
    return reject(400, 'rejected', 'invalid_archive', e && e.message ? e.message : String(e));
  }
  const manifest = inspected.manifest;
  if (meta.releaseId !== manifest.releaseId) return reject(400, 'rejected', 'release_id_mismatch', 'releaseId 与归档清单不一致');

  const active = getActive();
  const history = readHistory();

  if (!force && !check) {
    if (curLast && curLast.phase === 'ok' && curLast.ok !== false && curLast.sha256 === sha) {
      return { status: 200, body: { ok: true, skipped: true, phase: 'ok', reason: 'same_artifact', message: '同一归档已部署成功，跳过重复部署' } };
    }
    if (runtimeInfo && !runtimeInfo.legacy && (manifest.releaseId === runtimeInfo.releaseId || (manifest.commit && manifest.commit === runtimeInfo.commit && runtimeInfo.releaseId))) {
      return { status: 200, body: { ok: true, skipped: true, phase: 'ok', reason: 'same_commit', message: '归档与当前运行版本一致，跳过部署（应急可用 force=true）' } };
    }
    if (history.some((h) => h.sha256 === sha && h.phase === 'ok' && h.ok !== false)) {
      const isCurrent = runtimeInfo && !runtimeInfo.legacy && (manifest.releaseId === runtimeInfo.releaseId || manifest.commit === runtimeInfo.commit);
      if (!isCurrent) {
        return reject(409, 'rejected', 'stale_artifact', '旧归档已被更新发布取代，拒绝降级重放；需要回退请使用 deploy/rollback');
      }
    }
  }

  const targetDir = path.join(RELEASES_DIR, manifest.releaseId);
  if (fs.existsSync(targetDir)) return reject(409, 'rejected', 'release_exists', 'releaseId 已存在，禁止复用：' + manifest.releaseId);

  if (!force && !check && typeof ctx.isBusy === 'function' && ctx.isBusy()) {
    return reject(409, 'busy', 'busy', '当前有任务/重启正在进行，稍后再试');
  }

  const totalBytes = inspected.entries.reduce((a, e) => a + e.size, 0);
  if (check) {
    return {
      status: 200,
      body: {
        ok: true,
        dry: true,
        checks: {
          releaseId: manifest.releaseId,
          commit: manifest.commit,
          version: manifest.version,
          fileCount: inspected.entries.length,
          totalBytes,
          archiveSize: meta.size,
          sha256: sha,
          fromReleaseId: active.releaseId || null,
          files: inspected.entries.map((e) => e.path),
        },
      },
    };
  }

  const tmpRoot = fs.mkdtempSync(path.join(TMP_DIR, 'extract-'));
  let extracted;
  try {
    extracted = tar.extractArchive(archive, tmpRoot);
  } catch (e) {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    return reject(400, 'rejected', 'extract_failed', e && e.message ? e.message : String(e));
  }
  let preBackup = null;
  try {
    preBackup = dbBackup.createSnapshot(`pre-deploy:${manifest.releaseId}`);
  } catch (e) {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    return reject(500, 'rejected', 'pre_deploy_backup_failed', '部署前数据库备份失败: ' + (e && e.message ? e.message : e));
  }
  try {
    if (fs.existsSync(targetDir)) throw new Error('releaseId 已存在');
    fs.renameSync(tmpRoot, targetDir);
  } catch (e) {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }
    return reject(409, 'rejected', 'release_exists', e && e.message ? e.message : String(e));
  }

  const previous = { ...active };
  writeJsonAtomic(PREVIOUS_FILE, previous);
  const nextActive = {
    codeRoot: targetDir,
    releaseId: manifest.releaseId,
    commit: manifest.commit,
    legacy: false,
    version: manifest.version,
    uploadId,
    activatedAt: nowIso(),
  };
  writeJsonAtomic(ACTIVE_FILE, nextActive);
  const at = nowIso();
  const last = writeLast({
    kind: 'deploy',
    uploadId,
    sha256: sha,
    phase: 'accepted',
    ok: false,
    releaseId: manifest.releaseId,
    commit: manifest.commit,
    version: manifest.version,
    actor,
    at,
    updatedAt: at,
    fromReleaseId: active.releaseId || null,
    fromCodeRoot: active.codeRoot,
    archiveSize: meta.size,
    fileCount: inspected.entries.length,
    totalBytes,
    preDeployBackup: preBackup ? preBackup.name : null,
    error: null,
  });
  recordHistory({ releaseId: manifest.releaseId, commit: manifest.commit, sha256: sha, phase: 'accepted', ok: false, actor, at });
  appendAudit({ actor, action: 'deploy_accepted', uploadId, sha256: sha, releaseId: manifest.releaseId, commit: manifest.commit, result: 'accepted' });
  return {
    status: 202,
    body: {
      ok: true,
      accepted: true,
      phase: 'accepted',
      package: { releaseId: manifest.releaseId, commit: manifest.commit, sha256: sha, fileCount: inspected.entries.length },
      message: '已开始部署',
      poll: '/api/admin/deploy/status',
    },
    restartContext: {
      kind: 'deploy',
      releaseId: manifest.releaseId,
      commit: manifest.commit,
      uploadId,
      sha256: sha,
      previous,
      actor,
      lastAt: last.at,
    },
  };
}

function rollback(input, ctx = {}) {
  ensureState();
  const restart = ctx.restart || null;
  if (restart && (restart.inProgress || restart.scheduled)) return reject(409, 'rejected', 'busy', '已有重启/部署在进行中');
  const curLast = readLast();
  if (isInProgressFresh(curLast)) return reject(409, 'rejected', 'running', '已有部署/回滚在进行中');
  const actor = normalizeActor(input && input.actor);
  const active = getActive();
  let target = null;
  const wanted = String(input && input.releaseId || '').trim();
  if (wanted) {
    if (!spec.isReleaseId(wanted)) return reject(400, 'rejected', 'invalid_release_id', 'releaseId 非法');
    const dir = path.join(RELEASES_DIR, wanted);
    if (!fs.existsSync(path.join(dir, 'server.js'))) return reject(400, 'rejected', 'release_not_found', '指定历史版本不存在');
    const hist = readHistory().find((h) => h.releaseId === wanted && h.phase === 'ok' && h.ok !== false);
    if (!hist) return reject(400, 'rejected', 'release_not_verified', '指定版本不在已验活历史中');
    target = { codeRoot: dir, releaseId: wanted, commit: hist.commit || null, legacy: false, version: hist.version || null };
  } else {
    const prev = getPrevious();
    if (!prev || !prev.codeRoot || !fs.existsSync(path.join(prev.codeRoot, 'server.js'))) {
      return reject(400, 'rejected', 'no_previous_release', '没有可回滚的上一版本');
    }
    target = { ...prev };
  }
  const same = (target.releaseId || null) === (active.releaseId || null) && target.codeRoot === active.codeRoot;
  if (same) return reject(400, 'rejected', 'same_release', '目标版本与当前运行版本相同');
  const previousForRollback = { ...active };
  writeJsonAtomic(PREVIOUS_FILE, previousForRollback);
  writeJsonAtomic(ACTIVE_FILE, {
    codeRoot: target.codeRoot,
    releaseId: target.releaseId || null,
    commit: target.commit || null,
    legacy: !!target.legacy,
    version: target.version || null,
    activatedAt: nowIso(),
    manualRollback: true,
  });
  const at = nowIso();
  writeLast({
    kind: 'rollback',
    phase: 'accepted',
    ok: false,
    reason: wanted ? 'manual_rollback_specific' : 'manual_rollback',
    releaseId: target.releaseId || null,
    commit: target.commit || null,
    actor,
    at,
    updatedAt: at,
    fromReleaseId: active.releaseId || null,
    fromCodeRoot: active.codeRoot,
    targetReleaseId: target.releaseId || null,
    error: null,
  });
  appendAudit({ actor, action: 'rollback_accepted', releaseId: target.releaseId || null, fromReleaseId: active.releaseId || null, result: 'accepted' });
  return {
    status: 202,
    body: {
      ok: true,
      accepted: true,
      phase: 'accepted',
      previousReleaseId: active.releaseId || null,
      targetReleaseId: target.releaseId || null,
      message: '已切回目标版本并开始重启校验',
    },
    restartContext: {
      kind: 'rollback',
      releaseId: target.releaseId || null,
      commit: target.commit || null,
      target,
      from: previousForRollback,
      actor,
    },
  };
}

function markPhase(phase, patch = {}) {
  return patchLast({ phase, ...patch });
}

function finishDeployOk(checks, extra = {}) {
  const last = readLast();
  const next = patchLast({ phase: 'ok', ok: true, error: null, checks, finishedAt: nowIso(), ...extra });
  recordHistory({
    releaseId: next.releaseId,
    uploadId: next.uploadId,
    commit: next.commit,
    sha256: next.sha256,
    phase: 'ok',
    ok: true,
    version: next.version || null,
    actor: next.actor,
    at: next.at,
    finishedAt: next.finishedAt,
  });
  appendAudit({ actor: next.actor, action: 'deploy_ok', uploadId: next.uploadId, sha256: next.sha256, releaseId: next.releaseId, commit: next.commit, result: 'ok' });
  pruneReleases();
  return next;
}

function finishDeployRolledBack(error, checks = {}) {
  const last = readLast();
  const next = patchLast({ phase: 'rolled_back', ok: false, error: String(error || '新版本验活失败'), checks, reason: 'auto_rollback', finishedAt: nowIso() });
  if (last.releaseId) {
    recordHistory({ releaseId: last.releaseId, phase: 'rolled_back', ok: false, error: String(error || ''), sha256: last.sha256, commit: last.commit });
  }
  appendAudit({ actor: last.actor, action: 'deploy_rolled_back', uploadId: last.uploadId, sha256: last.sha256, releaseId: last.releaseId, commit: last.commit, result: 'rolled_back', reason: String(error || '') });
  return next;
}

function finishDeployFailed(error, checks = {}) {
  const last = readLast();
  const next = patchLast({ phase: 'failed', ok: false, error: String(error || '部署失败'), checks, finishedAt: nowIso() });
  if (last.releaseId) {
    recordHistory({ releaseId: last.releaseId, phase: 'failed', ok: false, error: String(error || '') });
  }
  appendAudit({ actor: last.actor, action: 'deploy_failed', uploadId: last.uploadId, sha256: last.sha256, releaseId: last.releaseId, commit: last.commit, result: 'failed', reason: String(error || '') });
  return next;
}

function finishManualRollbackOk(checks = {}) {
  const last = readLast();
  const next = patchLast({ phase: 'rolled_back', ok: true, error: null, reason: last.reason || 'manual_rollback', checks, finishedAt: nowIso() });
  recordHistory({
    releaseId: next.releaseId,
    commit: next.commit,
    phase: 'rolled_back',
    ok: true,
    reason: next.reason,
    actor: next.actor,
    at: next.at,
    finishedAt: next.finishedAt,
  });
  appendAudit({ actor: next.actor, action: 'rollback_ok', releaseId: next.releaseId, fromReleaseId: next.fromReleaseId, result: 'rolled_back' });
  return next;
}

function finishManualRollbackFailed(error, checks = {}) {
  const last = readLast();
  const next = patchLast({ phase: 'rolled_back', ok: false, error: String(error || '手动回滚目标验活失败'), reason: 'manual_rollback_failed', checks, finishedAt: nowIso() });
  appendAudit({ actor: last.actor, action: 'rollback_failed', releaseId: last.releaseId, fromReleaseId: last.fromReleaseId, result: 'failed', reason: String(error || '') });
  return next;
}

function restoreActive(pointer) {
  if (!pointer || !pointer.codeRoot) return false;
  writeJsonAtomic(ACTIVE_FILE, {
    codeRoot: pointer.codeRoot,
    releaseId: pointer.releaseId || null,
    commit: pointer.commit || null,
    legacy: !!pointer.legacy,
    version: pointer.version || null,
    activatedAt: nowIso(),
    restored: true,
  });
  return true;
}

function pruneReleases() {
  try {
    const active = getActive();
    const prev = getPrevious();
    const protect = new Set([active.codeRoot, prev && prev.codeRoot].filter(Boolean));
    const entries = fs.readdirSync(RELEASES_DIR, { withFileTypes: true }).filter((e) => e.isDirectory());
    const withTime = entries.map((e) => {
      const full = path.join(RELEASES_DIR, e.name);
      let mt = 0;
      try { mt = fs.statSync(full).mtimeMs; } catch { /* ignore */ }
      return { full, mt };
    }).sort((a, b) => b.mt - a.mt);
    let kept = 0;
    for (const item of withTime) {
      if (protect.has(item.full)) { kept += 1; continue; }
      if (kept < KEEP_RELEASES) { kept += 1; continue; }
      try { fs.rmSync(item.full, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

function reconcileBoot(runtimeInfo = runtimeInfoMod.get()) {
  const last = readLast();
  if (!last || !IN_PROGRESS.has(last.phase)) return;
  const t = Date.parse(last.updatedAt || last.at || '');
  if (Number.isFinite(t) && Date.now() - t < BOOT_RECONCILE_GRACE_MS) return;
  const cur = runtimeInfo;
  if (!cur) return;
  if (last.kind === 'rollback') {
    if ((cur.releaseId || null) === (last.releaseId || null)) {
      patchLast({ phase: 'rolled_back', ok: true, reason: last.reason || 'manual_rollback', finishedAt: nowIso(), checks: { reconciledOnBoot: true, versionMatch: true } });
      recordHistory({ releaseId: last.releaseId, commit: last.commit, phase: 'rolled_back', ok: true, reason: last.reason, actor: last.actor, at: last.at });
    }
    return;
  }
  if (last.releaseId && cur.releaseId === last.releaseId) {
    patchLast({ phase: 'ok', ok: true, error: null, finishedAt: nowIso(), checks: { reconciledOnBoot: true, versionMatch: true } });
    recordHistory({
      releaseId: last.releaseId,
      uploadId: last.uploadId,
      commit: last.commit,
      sha256: last.sha256,
      phase: 'ok',
      ok: true,
      version: last.version || null,
      actor: last.actor,
      at: last.at,
      finishedAt: nowIso(),
    });
  }
}

function status(ctx = {}) {
  ensureState();
  const runtimeInfo = ctx.runtimeInfo || runtimeInfoMod.get();
  const last = readLast();
  const active = getActive();
  const prev = getPrevious();
  return {
    ok: true,
    phase: last.phase || 'idle',
    source: last.uploadId || null,
    error: last.error || null,
    running: isInProgressFresh(last),
    busy: typeof ctx.isBusy === 'function' ? !!ctx.isBusy() : false,
    engine_commit: runtimeInfo.commit || null,
    engine_releaseId: runtimeInfo.releaseId || null,
    legacy: !!runtimeInfo.legacy,
    platformManaged: !!runtimeInfo.platformManaged,
    supervised: !!runtimeInfo.supervised,
    releaseId: runtimeInfo.releaseId || null,
    version: runtimeInfo.version || null,
    active: { releaseId: active.releaseId || null, commit: active.commit || null, legacy: !!active.legacy },
    previous: prev ? { releaseId: prev.releaseId || null, commit: prev.commit || null, legacy: !!prev.legacy } : null,
    last,
    checks: last.checks || null,
    history: readHistory().slice(0, 10),
  };
}

function listUploads() {
  ensureDirs();
  const out = [];
  try {
    for (const n of fs.readdirSync(INCOMING_DIR)) {
      if (!n.endsWith('.json')) continue;
      const meta = readJson(path.join(INCOMING_DIR, n), null);
      if (meta) out.push(meta);
    }
  } catch { /* ignore */ }
  return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

module.exports = {
  DEPLOY_DIR,
  INCOMING_DIR,
  RELEASES_DIR,
  TMP_DIR,
  STATE_DIR,
  getActive,
  getPrevious,
  getLegacyRoot,
  getActiveCodeRoot,
  ensureState,
  readLast,
  readHistory,
  deploy,
  rollback,
  markPhase,
  finishDeployOk,
  finishDeployRolledBack,
  finishDeployFailed,
  finishManualRollbackOk,
  finishManualRollbackFailed,
  restoreActive,
  reconcileBoot,
  status,
  pruneReleases,
  listUploads,
  appendAudit,
};
