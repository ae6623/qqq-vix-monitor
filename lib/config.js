'use strict';

/**
 * 集中配置：.env 文件 + SQLite kv('app-config') 双层存储。
 *   - 代码里不再保留任何真实密钥默认值
 *   - 面板保存时同时写 DB 与 .env，并即时更新 process.env
 *   - GET /api/config 默认脱敏，按 key reveal 才返回明文
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const KV_KEY = 'app-config';

const SCHEMA = [
  {
    key: 'FRED_API_KEY', label: 'FRED API Key', group: '数据源凭据', secret: true,
    hint: 'St. Louis Fed 经济数据 API key（流动性 / 回购 / 美联储等 FRED 序列）',
  },
  {
    key: 'TREASURY_API_CLIENT_ID', label: '财政部 Buybacks Client ID', group: '数据源凭据', secret: true,
    hint: 'api.fiscal.treasury.gov 只读凭据 client_id（回购页 + 流动性页）',
  },
  {
    key: 'TREASURY_API_CLIENT_SECRET', label: '财政部 Buybacks Client Secret', group: '数据源凭据', secret: true,
    hint: 'api.fiscal.treasury.gov 只读凭据 client_secret',
  },
  {
    key: 'BAIDU_TRANSLATE_APPID', label: '百度翻译 APPID', group: '翻译服务', secret: true,
    hint: '百度通用文本翻译 APPID（机构页新闻直译中文）',
  },
  {
    key: 'BAIDU_TRANSLATE_SECRET', label: '百度翻译密钥', group: '翻译服务', secret: true,
    hint: '百度通用文本翻译密钥（用于 MD5 签名）',
  },
  {
    key: 'PORT', label: '服务端口', group: '服务运行（修改后需重启）', secret: false, restart: true,
    hint: '默认 8787', defaultHint: '8787',
  },
  {
    key: 'HOST', label: '监听地址', group: '服务运行（修改后需重启）', secret: false, restart: true,
    hint: '默认 0.0.0.0', defaultHint: '0.0.0.0',
  },
  {
    key: 'HTTPS_PROXY', label: '上游 HTTPS 代理', group: '服务运行（修改后需重启）', secret: true, restart: true,
    hint: '留空表示全部直连；请勿填写部署机访问不到的本机回环代理',
  },
];
const SCHEMA_MAP = new Map(SCHEMA.map((s) => [s.key, s]));

function parseEnv(text) {
  const map = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trim();
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    map[key] = val;
  }
  return map;
}

function readEnvFile() {
  try {
    if (!fs.existsSync(ENV_FILE)) return {};
    return parseEnv(fs.readFileSync(ENV_FILE, 'utf8'));
  } catch {
    return {};
  }
}

let fileEnv = readEnvFile();

// 启动早期把 .env 注入进程环境（OS 已显式设置的变量优先）
for (const [k, v] of Object.entries(fileEnv)) {
  if (process.env[k] == null || process.env[k] === '') process.env[k] = v;
}

let dbCache = null;
let dbEnabled = false;

/** 必须由 server.js 在 ensureDirs()（种子恢复）之后调用，避免过早创建空库 */
function enableDb() {
  dbEnabled = true;
}

function loadDbCache() {
  if (!dbEnabled) return {};
  if (dbCache) return dbCache;
  try {
    const db = require('./db');
    const row = db.kvGet(KV_KEY);
    dbCache = row && row.value && typeof row.value === 'object' ? { ...row.value } : {};
  } catch {
    dbCache = {};
  }
  return dbCache;
}

function getConfig(key) {
  const k = String(key || '');
  if (!SCHEMA_MAP.has(k)) return '';
  const dbc = loadDbCache();
  if (Object.prototype.hasOwnProperty.call(dbc, k)) return String(dbc[k] ?? '');
  if (fileEnv[k] != null && fileEnv[k] !== '') return String(fileEnv[k]);
  if (process.env[k] != null && process.env[k] !== '') return String(process.env[k]);
  return '';
}

function getAny(keys, fallback = '') {
  for (const k of keys) {
    const v = getConfig(k);
    if (v) return v;
  }
  return fallback;
}

function maskValue(v) {
  const s = String(v || '');
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return `${s.slice(0, 3)}••••••${s.slice(-2)}`;
}

function sourceOf(key) {
  const dbc = loadDbCache();
  if (Object.prototype.hasOwnProperty.call(dbc, key)) return 'db';
  if (fileEnv[key] != null && fileEnv[key] !== '') return '.env';
  if (process.env[key] != null && process.env[key] !== '') return 'env';
  return 'unset';
}

function listConfig({ revealKey = null, reveal = false } = {}) {
  return SCHEMA.map((s) => {
    const val = getConfig(s.key);
    const showFull = (reveal && !revealKey) || (revealKey && revealKey === s.key);
    const out = {
      key: s.key,
      label: s.label,
      group: s.group,
      secret: !!s.secret,
      restart: !!s.restart,
      hint: s.hint || '',
      hasValue: !!val,
      source: sourceOf(s.key),
      value: val ? (s.secret && !showFull ? maskValue(val) : val) : '',
      masked: s.secret ? (val ? maskValue(val) : '') : val,
    };
    return out;
  });
}

function revealConfig(key) {
  if (!SCHEMA_MAP.has(key)) return null;
  return { key, value: getConfig(key), secret: !!SCHEMA_MAP.get(key).secret };
}

function writeEnvFile(map) {
  const lines = [
    '# 落雨看板运行配置（由设置面板维护，请勿提交到 git）',
    '# 敏感项在面板中默认脱敏显示；占位样式见 .env.example',
    '',
  ];
  const written = new Set();
  for (const s of SCHEMA) {
    const v = map[s.key];
    const empty = v == null || v === '';
    if (s.group) {
      const prevGroup = lines._lastGroup;
      if (prevGroup !== s.group) {
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        lines.push(`# ---- ${s.group} ----`);
        lines._lastGroup = s.group;
      }
    }
    const needQuote = /[\s#"'`]/.test(String(v || ''));
    const valStr = empty ? '' : (needQuote ? `"${String(v).replace(/"/g, '\\"')}"` : String(v));
    lines.push(`${s.key}=${valStr}`);
    written.add(s.key);
  }
  const extras = Object.keys(map).filter((k) => !written.has(k) && map[k] != null && map[k] !== '');
  if (extras.length) {
    lines.push('', '# ---- 其他 ----');
    for (const k of extras) lines.push(`${k}=${String(map[k])}`);
  }
  delete lines._lastGroup;
  fs.writeFileSync(ENV_FILE, lines.join('\n') + '\n', 'utf8');
}

function saveConfig(updates) {
  const dbc = { ...loadDbCache() };
  const nextFile = { ...fileEnv };
  const saved = [];
  for (const [k, raw] of Object.entries(updates || {})) {
    if (!SCHEMA_MAP.has(k)) continue;
    const val = String(raw == null ? '' : raw).trim();
    if (val === '') {
      delete dbc[k];
      delete nextFile[k];
      delete process.env[k];
    } else {
      dbc[k] = val;
      nextFile[k] = val;
      process.env[k] = val;
    }
    saved.push(k);
  }
  if (!saved.length) throw new Error('没有可保存的配置项');
  dbCache = dbc;
  try {
    const db = require('./db');
    db.kvSet(KV_KEY, dbc);
  } catch { /* DB 失败仍写 .env */ }
  fileEnv = nextFile;
  writeEnvFile(nextFile);
  return saved;
}

module.exports = {
  SCHEMA, ENV_FILE, KV_KEY,
  enableDb, getConfig, getAny, listConfig, revealConfig, saveConfig, maskValue,
};
