'use strict';

/**
 * 种子数据恢复：首次部署（或误删本地数据）时，从 data/seed/ 复制一份基线，
 * 让页面立刻有真实数据可渲染，不必等上游抓取成功。
 *
 * 核心原则：**缺失才复制，存在绝不覆盖。**
 *   - 运行时文件被上游新数据覆盖后，种子保持原样
 *   - 删掉 data/dashboard.db 重启，会重新拿回种子基线
 *
 * 详见 data/seed/README.md
 */

const fs = require('fs');
const path = require('path');
const appPaths = require('./app-paths');

const DATA_DIR = appPaths.DATA_DIR;
const SEED_DIR = path.join(DATA_DIR, 'seed');
const SEED_VOL_DIR = path.join(SEED_DIR, 'vol');
const VOL_DIR = path.join(DATA_DIR, 'vol');

function copyIfMissing(from, to, label) {
  try {
    if (fs.existsSync(to)) return false;
    if (!fs.existsSync(from)) return false;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    console.log('[seed] 已恢复', label || path.basename(to));
    return true;
  } catch (e) {
    console.warn('[seed] 恢复失败', label || path.basename(to), e.message);
    return false;
  }
}

function listFiles(dir, filter) {
  try {
    return fs.readdirSync(dir).filter(filter);
  } catch {
    return [];
  }
}

/**
 * 把种子数据补到运行时目录。同步执行，必须在 db.init() 之前调用。
 * @returns {{db:boolean, raw:number, vol:number, skipped:boolean}}
 */
function restore() {
  const result = { db: false, raw: 0, vol: 0, skipped: false };

  if (!fs.existsSync(SEED_DIR)) {
    result.skipped = true;
    return result;
  }

  // 1. SQLite 基线
  result.db = copyIfMissing(
    path.join(SEED_DIR, 'base.db'),
    path.join(DATA_DIR, 'dashboard.db'),
    'dashboard.db（种子基线）'
  );

  // 2. 上游原始响应（M5+ 页的 2 年日线与 FRED 序列）
  for (const f of listFiles(SEED_DIR, (n) => /^raw-.*\.txt$/.test(n))) {
    if (copyIfMissing(path.join(SEED_DIR, f), path.join(DATA_DIR, f), f)) result.raw++;
  }

  // 3. 波动率历史（叠加图 + 情绪指数 + 快照）
  for (const f of listFiles(SEED_VOL_DIR, (n) => /\.json$/.test(n))) {
    if (copyIfMissing(path.join(SEED_VOL_DIR, f), path.join(VOL_DIR, f), 'vol/' + f)) result.vol++;
  }

  return result;
}

module.exports = { restore, SEED_DIR, DATA_DIR };
