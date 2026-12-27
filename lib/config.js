'use strict';

/**
 * 集中配置：.env 文件 + SQLite kv('app-config') 双层存储。
 *   - 代码里不再保留任何真实密钥默认值
 *   - 面板按分组整体保存：先写 pending 备份快照，再原子写入 DB 与 .env
 *   - 成功配置快照固定保留 2 份：prev-success（上次成功）+ current-success（本次成功）
 *   - 新配置启动失败时由 server.js 调用 rollbackPending 还原 SQLite + .env + 进程环境
 *   - GET /api/config 默认脱敏，按 key reveal 才返回明文；writeOnly 密钥永不返回明文
 */

const fs = require('fs');
const path = require('path');
const appPaths = require('./app-paths');

const ENV_FILE = path.join(appPaths.CONFIG_DIR, '.env');
const KV_KEY = 'app-config';
const HISTORY_DIR = path.join(appPaths.DATA_DIR, 'config-history');
const CURRENT_FILE = path.join(HISTORY_DIR, 'current-success.json');
const PREV_FILE = path.join(HISTORY_DIR, 'prev-success.json');
const PENDING_FILE = path.join(HISTORY_DIR, 'pending.json');
const STATE_FILE = path.join(HISTORY_DIR, 'restart-state.json');

const AI_CONFIG_GROUP = 'AI 哨兵与企业微信推送';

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
  {
    key: 'DB_BACKUP_TOKEN', label: '数据库备份令牌', group: '数据备份', secret: true, restart: false,
    hint: '用于 GET /api/db/backup 与 /api/db/backups 列表/下载；留空则关闭备份接口；请设置足够长的随机串',
  },
  {
    key: 'DEPLOY_TOKEN', label: '热更新部署令牌', group: '数据备份', secret: true, restart: false, noDb: true, writeOnly: true,
    hint: '用于 POST /api/admin/artifacts、/api/admin/deploy 等部署接口（仅存本机 .env，绝不入库；保存后不可查看明文，仅支持重新输入覆盖）；留空即关闭部署接口；请设置足够长的随机串',
  },
  {
    key: 'SITE_NOTICE_TEXT', label: '信息提示内容', group: '全局信息提示', secret: false, restart: false, multiline: true,
    hint: '一段提示文案；非空时所有页面整屏弹出可关闭提示框，留空即关闭全站提示',
  },
  {
    key: 'SITE_NOTICE_URL', label: '信息提示网址', group: '全局信息提示', secret: false, restart: false,
    hint: '可选，支持 http:// 或 https://（或站内 / 路径）；弹框内网址可点击并在当前页跳转',
  },
  {
    key: 'WECOM_WEBHOOK_URL', label: '企业微信机器人 Webhook', group: AI_CONFIG_GROUP, secret: true, restart: false, noDb: true,
    hint: '首选 IM 通道：企业微信群机器人地址 https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...（仅存本机 .env，绝不入库）',
  },
  {
    key: 'NOTIFY_WEBHOOK_URL', label: '备用 IM Webhook（兼容）', group: AI_CONFIG_GROUP, secret: true, restart: false, noDb: true,
    hint: '可选备用通道（兼容飞书 / 钉钉 / Telegram）；已配置企业微信时优先企微（仅存本机 .env，绝不入库）',
  },
  {
    key: 'AI_API_KEY', label: 'DeepSeek / LLM API Key（留空关闭）', group: AI_CONFIG_GROUP, secret: true, restart: false, noDb: true,
    hint: '留空即关闭 LLM（零 Token 规则哨兵运行）；填入 DeepSeek Key 自动直连 DeepSeek（仅存本机 .env，绝不入库）',
  },
  {
    key: 'AI_BASE_URL', label: 'LLM 渠道 Base URL（默认 DeepSeek）', group: AI_CONFIG_GROUP, secret: false, restart: false, noDb: true,
    hint: '填了 Key 但此项留空时默认走 DeepSeek（https://api.deepseek.com/v1）；也可改其它 OpenAI 兼容渠道或本机 Ollama',
    defaultHint: 'https://api.deepseek.com/v1',
  },
  {
    key: 'AI_MODEL', label: 'LLM 模型名称（默认 deepseek-chat）', group: AI_CONFIG_GROUP, secret: false, restart: false, noDb: true,
    hint: '填了 Key 但此项留空时默认 deepseek-chat（也支持 deepseek-reasoner / gpt-4o-mini / qwen2.5 等）',
    defaultHint: 'deepseek-chat',
  },
  {
    key: 'AI_DAILY_TOKEN_CAP', label: '每日 Token 预算上限', group: AI_CONFIG_GROUP, secret: false, restart: false, noDb: true,
    hint: '启用 LLM 后的日预算硬顶，达上限自动切回规则模式（默认 120000）',
    defaultHint: '120000',
  },
  {
    key: 'AI_CUSTOM_PROMPT', label: '智能体自定义提示词补充（选填）', group: AI_CONFIG_GROUP, secret: false, restart: false, noDb: true,
    hint: '可选追加到 LLM System Prompt 末尾，用于指定你的风险偏好、持仓关注点或输出风格（仅存本机 .env，不入库）',
  },
];
const SCHEMA_MAP = new Map(SCHEMA.map((s) => [s.key, s]));

function decodeEnvValue(key, raw) {
  const schema = SCHEMA_MAP.get(key);
  if (!(schema && schema.multiline)) return raw;
  return raw.replace(/\\(\\|n|")/g, (m, ch) => (ch === 'n' ? '\n' : ch));
}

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
      val = decodeEnvValue(key, val.slice(1, -1));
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

function readEnvRaw() {
  try {
    if (!fs.existsSync(ENV_FILE)) return '';
    return fs.readFileSync(ENV_FILE, 'utf8');
  } catch {
    return '';
  }
}

let fileEnv = readEnvFile();

// 启动早期把 .env 注入进程环境（OS 已显式设置的变量优先）
for (const [k, v] of Object.entries(fileEnv)) {
  if (process.env[k] == null || process.env[k] === '') process.env[k] = v;
}

let dbCache = null;
let dbEnabled = false;

function isNoDbKey(k) {
  const s = SCHEMA_MAP.get(k);
  return !!(s && s.noDb);
}

/** 清理 SQLite 中误存的 noDb 敏感项，确保开源 DB/备份零敏感密钥残留 */
function scrubNoDbFromDb() {
  if (!dbEnabled) return false;
  try {
    const db = require('./db');
    const row = db.kvGet(KV_KEY);
    if (!row || !row.value || typeof row.value !== 'object') return false;
    const next = { ...row.value };
    let changed = false;
    for (const s of SCHEMA) {
      if (s.noDb && Object.prototype.hasOwnProperty.call(next, s.key)) {
        delete next[s.key];
        changed = true;
      }
    }
    if (changed) {
      db.kvSet(KV_KEY, next);
      dbCache = next;
    }
    return changed;
  } catch {
    return false;
  }
}

/** 必须由 server.js 在 ensureDirs()（种子恢复）之后调用，避免过早创建空库 */
function enableDb() {
  dbEnabled = true;
  scrubNoDbFromDb();
}

function loadDbCache() {
  if (!dbEnabled) return {};
  if (dbCache) return dbCache;
  try {
    const db = require('./db');
    const row = db.kvGet(KV_KEY);
    const raw = row && row.value && typeof row.value === 'object' ? { ...row.value } : {};
    for (const s of SCHEMA) {
      if (s.noDb) delete raw[s.key];
    }
    dbCache = raw;
  } catch {
    dbCache = {};
  }
  return dbCache;
}

function getConfig(key) {
  const k = String(key || '');
  const schema = SCHEMA_MAP.get(k);
  if (!schema) return '';
  // noDb 敏感配置严禁读取 SQLite，仅读本机 .env（已 gitignore）与进程环境变量
  if (!schema.noDb) {
    const dbc = loadDbCache();
    if (Object.prototype.hasOwnProperty.call(dbc, k)) return String(dbc[k] ?? '');
  }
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
  if (!isNoDbKey(key)) {
    const dbc = loadDbCache();
    if (Object.prototype.hasOwnProperty.call(dbc, key)) return 'db';
  }
  if (fileEnv[key] != null && fileEnv[key] !== '') return '.env';
  if (process.env[key] != null && process.env[key] !== '') return 'env';
  return 'unset';
}

function listConfig({ revealKey = null, reveal = false, group = null } = {}) {
  const items = group ? SCHEMA.filter((s) => s.group === group) : SCHEMA;
  return items.map((s) => {
    const val = getConfig(s.key);
    const showFull = !s.writeOnly && ((reveal && !revealKey) || (revealKey && revealKey === s.key));
    const maskedVal = val ? (s.writeOnly ? '••••••••' : maskValue(val)) : '';
    const out = {
      key: s.key,
      label: s.label,
      group: s.group,
      secret: !!s.secret,
      restart: !!s.restart,
      noDb: !!s.noDb,
      writeOnly: !!s.writeOnly,
      multiline: !!s.multiline,
      storage: s.noDb ? '仅 .env / 环境变量（不入库）' : 'SQLite + .env',
      hint: s.hint || '',
      defaultHint: s.defaultHint || '',
      hasValue: !!val,
      source: sourceOf(s.key),
      value: val ? (s.secret && !showFull ? maskedVal : val) : '',
      masked: s.secret ? maskedVal : val,
    };
    return out;
  });
}

function revealConfig(key) {
  const schema = SCHEMA_MAP.get(key);
  if (!schema) return null;
  if (schema.writeOnly) return { key, value: '', secret: !!schema.secret, writeOnly: true };
  return { key, value: getConfig(key), secret: !!schema.secret, writeOnly: false };
}

/** 导出当前实例非 noDb 配置供设置面板备份/导出（AI/IM 敏感密钥严禁导出到浏览器备份） */
function backupConfig() {
  const values = {};
  for (const s of SCHEMA) {
    if (s.noDb) continue;
    const v = getConfig(s.key);
    if (v) values[s.key] = v;
  }
  return { version: 1, exportedAt: new Date().toISOString(), values };
}

// ---------------- 快照与历史 ----------------

function ensureHistoryDir() {
  try { fs.mkdirSync(HISTORY_DIR, { recursive: true }); } catch { /* ignore */ }
}

function readJson(file) {
  try {
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

function writeJsonAtomic(file, obj) {
  const dir = path.dirname(file);
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
  const text = JSON.stringify(obj, null, 2);
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.renameSync(tmp, file);
  } catch {
    try { fs.unlinkSync(file); } catch { /* ignore */ }
    fs.renameSync(tmp, file);
  }
}

function writeEnvTextRaw(text) {
  const tmp = `${ENV_FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.renameSync(tmp, ENV_FILE);
  } catch {
    try { fs.unlinkSync(ENV_FILE); } catch { /* ignore */ }
    fs.renameSync(tmp, ENV_FILE);
  }
}

function renderEnvText(map) {
  const lines = [
    '# 落雨看板运行配置（由设置面板维护，请勿提交到 git）',
    '# 敏感项在面板中默认脱敏显示；占位样式见 .env.example',
    '',
  ];
  const written = new Set();
  let prevGroup = null;
  for (const s of SCHEMA) {
    const v = map[s.key];
    const empty = v == null || v === '';
    if (s.group && prevGroup !== s.group) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      lines.push(`# ---- ${s.group} ----`);
      prevGroup = s.group;
    }
    const needQuote = /[\s#"'`]/.test(String(v || '')) || !!(s.multiline && v != null && String(v) !== '');
    let valStr = '';
    if (!empty) {
      const text = String(v);
      const encoded = s.multiline
        ? text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r\n?/g, '\n').replace(/\n/g, '\\n')
        : text.replace(/"/g, '\\"');
      valStr = needQuote ? `"${encoded}"` : text;
    }
    lines.push(`${s.key}=${valStr}`);
    written.add(s.key);
  }
  const extras = Object.keys(map).filter((k) => !written.has(k) && map[k] != null && map[k] !== '');
  if (extras.length) {
    lines.push('', '# ---- 其他 ----');
    for (const k of extras) lines.push(`${k}=${String(map[k])}`);
  }
  return lines.join('\n') + '\n';
}

function writeEnvFile(map) {
  writeEnvTextRaw(renderEnvText(map));
}

function activeSnapshot(savedKeys) {
  const dbc = loadDbCache();
  const values = {};
  const procEnv = {};
  for (const s of SCHEMA) {
    if (s.noDb) continue;
    values[s.key] = getConfig(s.key);
    procEnv[s.key] = process.env[s.key] == null ? null : String(process.env[s.key]);
  }
  const safeDb = { ...dbc };
  for (const s of SCHEMA) {
    if (s.noDb) delete safeDb[s.key];
  }
  // 历史快照不落盘 noDb 敏感项的明文
  const envMap = {};
  for (const [k, v] of Object.entries(fileEnv)) {
    if (!isNoDbKey(k)) envMap[k] = v;
  }
  return {
    at: new Date().toISOString(),
    savedKeys: Array.isArray(savedKeys) ? savedKeys : [],
    values,
    db: safeDb,
    envRaw: Object.keys(envMap).length ? renderEnvText(envMap) : '',
    procEnv,
  };
}

function sameValues(a, b) {
  if (!a || !b) return false;
  const av = a.values || {};
  const bv = b.values || {};
  for (const s of SCHEMA) {
    if (String(av[s.key] ?? '') !== String(bv[s.key] ?? '')) return false;
  }
  return true;
}

/** 保留 2 份成功配置：配置值变化时 prev ← 旧 current，current ← 新快照；值相同只刷新 current 时间 */
function rotateHistory(after) {
  ensureHistoryDir();
  const cur = readJson(CURRENT_FILE);
  if (!cur) {
    writeJsonAtomic(CURRENT_FILE, after);
    return true;
  }
  if (sameValues(cur, after)) {
    writeJsonAtomic(CURRENT_FILE, after);
    return false;
  }
  writeJsonAtomic(PREV_FILE, cur);
  writeJsonAtomic(CURRENT_FILE, after);
  return true;
}

function applySnapshot(snap) {
  if (!snap || typeof snap !== 'object') throw new Error('配置快照为空');
  const db = snap.db && typeof snap.db === 'object' ? { ...snap.db } : {};
  dbCache = db;
  try {
    const dbmod = require('./db');
    dbmod.kvSet(KV_KEY, db);
  } catch (e) {
    console.warn('[config] 还原 SQLite 配置失败:', e && (e.message || e));
  }
  const raw = typeof snap.envRaw === 'string' ? snap.envRaw : '';
  if (raw) {
    writeEnvTextRaw(raw);
    fileEnv = parseEnv(raw);
  } else {
    try { if (fs.existsSync(ENV_FILE)) fs.unlinkSync(ENV_FILE); } catch { /* ignore */ }
    fileEnv = {};
  }
  if (snap.procEnv && typeof snap.procEnv === 'object') {
    for (const s of SCHEMA) {
      const v = snap.procEnv[s.key];
      if (v == null) delete process.env[s.key];
      else process.env[s.key] = String(v);
    }
  } else {
    for (const s of SCHEMA) {
      delete process.env[s.key];
      const v = getConfig(s.key);
      if (v) process.env[s.key] = v;
    }
  }
  return true;
}

function writePending(pending) {
  ensureHistoryDir();
  writeJsonAtomic(PENDING_FILE, pending);
}

function getPending() {
  const p = readJson(PENDING_FILE);
  return p && p.before ? p : null;
}

function clearPending() {
  try {
    if (fs.existsSync(PENDING_FILE)) fs.unlinkSync(PENDING_FILE);
  } catch { /* ignore */ }
}

function writeRestartState(state) {
  ensureHistoryDir();
  writeJsonAtomic(STATE_FILE, {
    status: 'idle',
    rolledBack: false,
    message: '',
    ...state,
    at: state && state.at ? state.at : new Date().toISOString(),
  });
}

function getRestartState() {
  return readJson(STATE_FILE) || { status: 'idle', rolledBack: false, message: '' };
}

/** 手动重启：无 pending 时以当前生效配置建一份 before 快照，供启动失败回滚 */
function preparePendingRestart({ reason = 'manual', oldPid = process.pid } = {}) {
  const existing = getPending();
  if (existing) return existing;
  const before = activeSnapshot([]);
  const pending = {
    before,
    savedKeys: [],
    oldPid,
    reason,
    at: new Date().toISOString(),
  };
  writePending(pending);
  return pending;
}

function markRestartStarting({ oldPid = process.pid, savedKeys = [], reason = 'manual' } = {}) {
  writeRestartState({
    status: 'starting',
    rolledBack: false,
    oldPid,
    savedKeys,
    reason,
    message: '新配置已保存，正在验证并重启服务',
  });
}

/** 新进程握手就绪：确认新配置成功，轮换 2 份成功快照并清理 pending */
function commitBootSuccess(pid) {
  const p = getPending();
  const after = activeSnapshot(p && Array.isArray(p.savedKeys) ? p.savedKeys : []);
  const rotated = rotateHistory(after);
  clearPending();
  const state = {
    status: 'ok',
    rolledBack: false,
    pid: pid || process.pid,
    message: '',
    savedKeys: p && Array.isArray(p.savedKeys) ? p.savedKeys : [],
  };
  writeRestartState(state);
  return { rotated, savedKeys: state.savedKeys };
}

/** 新配置启动失败：还原保存前快照，成功历史保持不变 */
function rollbackPending(reason) {
  const p = getPending();
  const message = reason || '新配置启动失败';
  if (!p) {
    writeRestartState({ status: 'failed', rolledBack: false, pid: null, message });
    return null;
  }
  applySnapshot(p.before);
  clearPending();
  writeRestartState({
    status: 'rolled-back',
    rolledBack: true,
    pid: null,
    oldPid: p.oldPid || null,
    savedKeys: Array.isArray(p.savedKeys) ? p.savedKeys : [],
    message,
  });
  return p;
}

function rollbackBooted(pid, reason) {
  const prev = getRestartState();
  writeRestartState({
    ...prev,
    status: 'rolled-back',
    rolledBack: true,
    pid: pid || process.pid,
    message: reason || prev.message || '新配置启动失败，已回滚上次成功配置',
  });
}

function snapshotMeta(s) {
  if (!s) return null;
  return {
    at: s.at || null,
    savedKeys: Array.isArray(s.savedKeys) ? s.savedKeys : [],
  };
}

function configStatus() {
  const cur = readJson(CURRENT_FILE);
  const prev = readJson(PREV_FILE);
  const pending = getPending();
  return {
    history: {
      previous: snapshotMeta(prev),
      current: snapshotMeta(cur),
    },
    pending: !!pending,
    restart: getRestartState(),
  };
}

// ---------------- 保存 ----------------

function normalizeNoticeUrl(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  let u;
  try { u = new URL(s); } catch { throw new Error('信息提示网址格式不合法（示例：https://example.com）'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('信息提示网址仅支持 http:// 或 https://');
  }
  return s;
}

function getSiteNotice() {
  const text = getConfig('SITE_NOTICE_TEXT').trim();
  let url = '';
  const rawUrl = getConfig('SITE_NOTICE_URL').trim();
  if (rawUrl) {
    try { url = normalizeNoticeUrl(rawUrl); } catch { url = ''; }
  }
  return { text, url, enabled: !!text };
}

function normalizeUpdates(updates, group) {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    throw new Error('缺少配置项');
  }
  const keys = Object.keys(updates);
  if (!keys.length) throw new Error('没有可保存的配置项');
  const clean = {};
  for (const k of keys) {
    const schema = SCHEMA_MAP.get(k);
    if (!schema) throw new Error('未知配置项: ' + k);
    if (group && schema.group !== group) throw new Error('配置项不属于该分组: ' + k);
    let val = String(updates[k] == null ? '' : updates[k]).trim();
    if (schema.multiline) val = val.replace(/\r\n?/g, '\n');
    if (k === 'PORT' && val !== '') {
      if (!/^\d+$/.test(val) || Number(val) < 1 || Number(val) > 65535) {
        throw new Error('服务端口必须是 1–65535 的整数');
      }
    } else if (k === 'HOST' && val !== '') {
      if (val.length > 253 || !/^[A-Za-z0-9.\-:\[\]_]+$/.test(val)) {
        throw new Error('监听地址格式不合法（示例：0.0.0.0、127.0.0.1）');
      }
    } else if (k === 'HTTPS_PROXY' && val !== '') {
      let u;
      try { u = new URL(val); } catch { throw new Error('代理地址格式不合法（示例：http://127.0.0.1:7890）'); }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        throw new Error('代理地址仅支持 http:// 或 https://');
      }
    } else if (k === 'SITE_NOTICE_URL' && val !== '') {
      val = normalizeNoticeUrl(val);
    }
    clean[k] = val;
  }
  return clean;
}

/**
 * 按组批量保存：
 *   校验 → 对比当前有效值 → 写 pending(before 快照) → 写入 DB/.env/process.env
 *   - 无需重启：立即轮换成功历史
 *   - 需要重启：pending 留给 server.js 握手验证，成功后由 commitBootSuccess 轮换，失败由 rollbackPending 还原
 */
function saveConfigBatch(updates, { group = null, reason = 'config-save' } = {}) {
  const clean = normalizeUpdates(updates, group);
  const changedKeys = [];
  for (const [k, val] of Object.entries(clean)) {
    if (getConfig(k) !== val) changedKeys.push(k);
  }
  if (!changedKeys.length) {
    return { saved: [], unchanged: true, needsRestart: false, group: group || null };
  }
  const allNoDb = changedKeys.every((k) => isNoDbKey(k));
  const needsRestart = changedKeys.some((k) => SCHEMA_MAP.get(k).restart);
  const before = allNoDb ? null : activeSnapshot([]);
  const savedAt = new Date().toISOString();
  if (needsRestart) {
    writePending({
      before,
      savedKeys: changedKeys,
      oldPid: process.pid,
      reason,
      group: group || null,
      at: savedAt,
    });
  }
  try {
    const dbc = { ...loadDbCache() };
    const nextFile = { ...fileEnv };
    let dbTouched = false;
    for (const k of changedKeys) {
      const val = clean[k];
      const noDb = isNoDbKey(k);
      if (noDb) {
        // 严禁写入 SQLite；若历史库里存在残留则一并清除
        if (Object.prototype.hasOwnProperty.call(dbc, k)) {
          delete dbc[k];
          dbTouched = true;
        }
      } else {
        if (val === '') delete dbc[k];
        else dbc[k] = val;
        dbTouched = true;
      }
      if (val === '') {
        delete nextFile[k];
        delete process.env[k];
      } else {
        nextFile[k] = val;
        process.env[k] = val;
      }
    }
    if (dbTouched) {
      try {
        const db = require('./db');
        db.kvSet(KV_KEY, dbc);
      } catch { /* DB 失败仍写 .env */ }
      dbCache = dbc;
    }
    writeEnvFile(nextFile);
    fileEnv = nextFile;
  } catch (e) {
    if (before) {
      try { applySnapshot(before); } catch { /* ignore */ }
    }
    if (needsRestart) clearPending();
    throw e;
  }
  if (needsRestart) {
    writeRestartState({
      status: 'pending',
      rolledBack: false,
      oldPid: process.pid,
      savedKeys: changedKeys,
      message: '新配置已保存，等待重启验证',
    });
  } else if (!allNoDb) {
    rotateHistory(activeSnapshot(changedKeys));
  }
  return { saved: changedKeys, unchanged: false, needsRestart, noDb: allNoDb, group: group || null };
}

function saveConfig(updates) {
  return saveConfigBatch(updates).saved;
}

module.exports = {
  SCHEMA, AI_CONFIG_GROUP, ENV_FILE, KV_KEY, HISTORY_DIR,
  enableDb, scrubNoDbFromDb, isNoDbKey, getConfig, getAny, listConfig, revealConfig, backupConfig, saveConfig, saveConfigBatch, maskValue,
  getSiteNotice, normalizeNoticeUrl, parseEnv, renderEnvText,
  activeSnapshot, applySnapshot, getPending, preparePendingRestart, markRestartStarting,
  commitBootSuccess, rollbackPending, rollbackBooted, configStatus, getRestartState,
};
