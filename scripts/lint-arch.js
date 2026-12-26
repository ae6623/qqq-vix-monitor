'use strict';

/* 零依赖架构静态门禁：校验壳层统一接入、重复 esc() / !important / 硬编码 Hex 基线不增。 */

const fs = require('fs');
const path = require('path');
const { PAGE_SHELL, THEMED_SHELL, renderPage, renderThemedPage } = require('../server/html-shell');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

const BASELINE = {
  maxEscDefs: 1,
  maxImportant: 487,
  maxHardcodedHex: 2073,
};

const errors = [];
const warnings = [];

function walk(dir, ext, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory() && ent.name === 'vendor') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, ext, out);
    else if (ent.isFile() && full.endsWith(ext)) out.push(full);
  }
  return out;
}

// 1. 校验 10 个旧页全部接入 html-shell 占位
for (const page of Object.keys(PAGE_SHELL)) {
  const file = path.join(PUBLIC_DIR, page);
  const raw = fs.readFileSync(file, 'utf8');
  if (!raw.includes('<!-- SHELL:HEAD -->') || !raw.includes('<!-- SHELL:SCRIPTS -->')) {
    errors.push(`旧页未接入 html-shell 占位: public/${page}`);
  }
  const rendered = renderPage(page);
  if (rendered.includes('<!-- SHELL:HEAD -->') || rendered.includes('<!-- SHELL:SCRIPTS -->')) {
    errors.push(`旧页壳层渲染未替换占位: public/${page}`);
  }
}

// 2. 校验 5 套主题页全部接入 html-shell 占位
for (const file of Object.keys(THEMED_SHELL)) {
  const full = path.join(PUBLIC_DIR, 'etf-themed', file);
  const raw = fs.readFileSync(full, 'utf8');
  if (!raw.includes('<!-- SHELL:HEAD -->') || !raw.includes('<!-- SHELL:SCRIPTS -->')) {
    errors.push(`主题页未接入 html-shell 占位: public/etf-themed/${file}`);
  }
  const rendered = renderThemedPage(file);
  if (rendered.includes('<!-- SHELL:HEAD -->') || rendered.includes('<!-- SHELL:SCRIPTS -->')) {
    errors.push(`主题页壳层渲染未替换占位: public/etf-themed/${file}`);
  }
}

// 3. 统计前端重复 esc()、!important 与硬编码 Hex
const jsFiles = walk(PUBLIC_DIR, '.js').filter((f) => !f.endsWith('bundled-live-data.js'));
const cssFiles = walk(PUBLIC_DIR, '.css');

let escDefs = 0;
for (const f of jsFiles) {
  const txt = fs.readFileSync(f, 'utf8');
  const m = txt.match(/\b(?:function\s+esc\s*\(|(?:const|let|var)\s+esc\s*=)/g);
  if (m) escDefs += m.length;
}

let importantCount = 0;
let hardcodedHex = 0;
for (const f of cssFiles) {
  const txt = fs.readFileSync(f, 'utf8');
  const imp = txt.match(/!important/g);
  if (imp) importantCount += imp.length;
  const base = path.basename(f);
  if (base !== 'tokens.css' && base !== 'themes.css') {
    const hex = txt.match(/#[0-9a-fA-F]{3,6}\b/g);
    if (hex) hardcodedHex += hex.length;
  }
}

if (escDefs > BASELINE.maxEscDefs) {
  errors.push(`esc() 重复定义数 ${escDefs} 超过基线上限 ${BASELINE.maxEscDefs}，请复用 window.App.dom.esc`);
}
if (importantCount > BASELINE.maxImportant) {
  errors.push(`CSS !important 数量 ${importantCount} 超过基线上限 ${BASELINE.maxImportant}`);
}
if (hardcodedHex > BASELINE.maxHardcodedHex) {
  errors.push(`业务 CSS 硬编码 Hex 数量 ${hardcodedHex} 超过基线上限 ${BASELINE.maxHardcodedHex}`);
}

// 4. 声明式数据资产目录 DAG 无环校验
try {
  const dataCatalog = require('../lib/data/catalog');
  const dag = dataCatalog.validateDag();
  if (!dag.ok) {
    errors.push(`DataCatalog DAG 校验失败: ${dag.errors.join('; ')}`);
  }
} catch (e) {
  errors.push(`DataCatalog 加载失败: ${e.message}`);
}

console.log(`[lint-arch] pages=${Object.keys(PAGE_SHELL).length} themed=${Object.keys(THEMED_SHELL).length} js=${jsFiles.length} css=${cssFiles.length}`);
console.log(`[lint-arch] escDefs=${escDefs}/${BASELINE.maxEscDefs} important=${importantCount}/${BASELINE.maxImportant} hardcodedHex=${hardcodedHex}/${BASELINE.maxHardcodedHex}`);

if (warnings.length) {
  console.warn('[lint-arch] warnings:\n  ' + warnings.join('\n  '));
}
if (errors.length) {
  console.error('[lint-arch] FAIL:\n  ' + errors.join('\n  '));
  process.exit(1);
}
console.log('[lint-arch] OK');
