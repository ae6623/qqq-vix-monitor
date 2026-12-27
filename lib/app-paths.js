'use strict';

/* 共享目录解析：版本目录只放代码，data/ 与 .env 固定指向部署根共享目录。
 * 未设置 APP_DATA_DIR / APP_CONFIG_DIR 时回退到当前代码目录，保持 clone 即跑。 */

const path = require('path');

const CODE_ROOT = path.resolve(__dirname, '..');

function envDir(name, fallback) {
  const raw = process.env[name] != null ? String(process.env[name]).trim() : '';
  return raw ? path.resolve(raw) : path.resolve(fallback);
}

const DATA_DIR = envDir('APP_DATA_DIR', path.join(CODE_ROOT, 'data'));
const CONFIG_DIR = envDir('APP_CONFIG_DIR', CODE_ROOT);
const DEPLOY_DIR = path.join(DATA_DIR, 'deploy');

module.exports = { CODE_ROOT, DATA_DIR, CONFIG_DIR, DEPLOY_DIR };
