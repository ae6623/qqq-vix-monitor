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
  return Object.freeze({
    ok: true,
    name: manifest ? manifest.name : String(pkg.name || 'qqq-vix-monitor'),
    version: manifest ? manifest.version : String(pkg.version || '0.0.0'),
    releaseId: manifest ? manifest.releaseId : null,
    commit: manifest ? manifest.commit : null,
    legacy: !manifest,
    entry: manifest ? manifest.entry : 'server.js',
    builtAt: manifest ? manifest.builtAt : null,
    codeRoot: appPaths.CODE_ROOT,
    startedAt,
  });
}

const info = loadRuntimeInfo();

function get() {
  return info;
}

module.exports = { get, info };
