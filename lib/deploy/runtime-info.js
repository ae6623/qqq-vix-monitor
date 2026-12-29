'use strict';

/* 进程内存版本信息：启动时读取本代码目录的 RELEASE.json 并常驻内存，/api/version 只读这里，避免误读已切换的磁盘指针。 */

const fs = require('fs');
const path = require('path');
const appPaths = require('../app-paths');
const spec = require('./package-spec');

function loadRuntimeInfo() {
  const startedAt = new Date().toISOString();
  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(appPaths.CODE_ROOT, 'package.json'), 'utf8'));
  } catch { /* ignore */ }
  let manifest = null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(appPaths.CODE_ROOT, 'RELEASE.json'), 'utf8'));
    const v = spec.validateManifest(raw);
    if (v.ok) manifest = v.manifest;
  } catch { /* ignore */ }
  // 平台上传部署没有 RELEASE.json（legacy），由部署准备脚本注入 BUILD_INFO.json 携带 commit/builtAt，
  // 让 /api/version 与右上角徽标能显示实际构建提交，避免把“非热更新目录”误标成“旧版”。
  let build = null;
  if (!manifest) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(appPaths.CODE_ROOT, 'BUILD_INFO.json'), 'utf8'));
      const commit = typeof raw.commit === 'string' && /^[0-9a-f]{7,40}$/i.test(raw.commit.trim()) ? raw.commit.trim().toLowerCase() : '';
      const builtAt = typeof raw.builtAt === 'string' ? raw.builtAt.trim().slice(0, 40) : '';
      if (commit) build = { commit, builtAt };
    } catch { /* ignore */ }
  }
  return Object.freeze({
    ok: true,
    name: manifest ? manifest.name : String(pkg.name || 'qqq-vix-monitor'),
    version: manifest ? manifest.version : String(pkg.version || '0.0.0'),
    releaseId: manifest ? manifest.releaseId : null,
    commit: manifest ? manifest.commit : (build ? build.commit : null),
    legacy: !manifest,
    entry: manifest ? manifest.entry : 'server.js',
    builtAt: manifest ? manifest.builtAt : (build ? (build.builtAt || null) : null),
    codeRoot: appPaths.CODE_ROOT,
    startedAt,
  });
}

const info = loadRuntimeInfo();

function get() {
  return info;
}

module.exports = { get, info };
