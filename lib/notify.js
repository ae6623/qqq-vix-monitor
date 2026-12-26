'use strict';

/**
 * 零依赖 IM Webhook 推送器（企业微信首选，兼容飞书 / 钉钉 / Telegram / 通用 JSON）：
 *   - 优先读取 WECOM_WEBHOOK_URL（企业微信群机器人），其次回退 NOTIFY_WEBHOOK_URL
 *   - 严格校验企业微信响应 JSON 的 errcode === 0（企微失败时 HTTP 仍为 200）
 *   - 企微 Markdown 严格截断在 3800 字节内（企微官方上限 4096 字节）
 */

const config = require('./config');

const CHANNEL_LABELS = {
  wecom: '企业微信',
  feishu: '飞书',
  dingtalk: '钉钉',
  telegram: 'Telegram',
  generic: '通用 Webhook',
  unconfigured: '未配置',
};

function detectChannel(url) {
  const s = String(url || '');
  if (/qyapi\.weixin\.qq\.com/i.test(s)) return 'wecom';
  if (/open\.feishu\.cn|open\.larksuite\.com/i.test(s)) return 'feishu';
  if (/oapi\.dingtalk\.com/i.test(s)) return 'dingtalk';
  if (/api\.telegram\.org/i.test(s)) return 'telegram';
  return 'generic';
}

function resolveWebhook(opts = {}) {
  if (opts.webhookUrl) {
    const url = String(opts.webhookUrl).trim();
    return { url, sourceKey: 'override' };
  }
  const wecom = String(config.getConfig('WECOM_WEBHOOK_URL') || '').trim();
  if (wecom) return { url: wecom, sourceKey: 'WECOM_WEBHOOK_URL' };
  const legacy = String(config.getConfig('NOTIFY_WEBHOOK_URL') || '').trim();
  if (legacy) return { url: legacy, sourceKey: 'NOTIFY_WEBHOOK_URL' };
  return { url: '', sourceKey: '' };
}

function getNotifyStatus(opts = {}) {
  const { url, sourceKey } = resolveWebhook(opts);
  if (!url) {
    return { configured: false, channel: 'unconfigured', channelLabel: CHANNEL_LABELS.unconfigured, sourceKey: '' };
  }
  const channel = detectChannel(url);
  return {
    configured: true,
    channel,
    channelLabel: CHANNEL_LABELS[channel] || CHANNEL_LABELS.generic,
    sourceKey,
  };
}

function truncateUtf8(str, maxBytes) {
  const s = String(str || '');
  if (Buffer.byteLength(s, 'utf8') <= maxBytes) return s;
  let end = s.length;
  while (end > 0 && Buffer.byteLength(s.slice(0, end), 'utf8') > maxBytes - 6) {
    end -= 16;
  }
  return `${s.slice(0, Math.max(0, end))}…`;
}

function buildPayload(channel, { severity = 'P1', title = '', bullets = [], footer = '' } = {}) {
  const tag = severity === 'P0' ? '🚨 [P0 急报]' : severity === 'P1' ? '⚡ [P1 提醒]' : '📌 [AI 简报]';
  const head = `${tag} ${title}`.trim();
  const cleanBullets = Array.isArray(bullets) ? bullets.filter(Boolean).map((b) => String(b).trim()) : [];
  const lines = [head, ...cleanBullets.map((b) => `• ${b}`)];
  if (footer) lines.push(`— ${footer}`);
  const text = lines.join('\n');

  if (channel === 'wecom') {
    const color = severity === 'P0' || severity === 'P1' ? 'warning' : 'info';
    const mdLines = [
      `<font color="${color}">**${head}**</font>`,
      ...cleanBullets.map((b) => `> ${b}`),
    ];
    if (footer) mdLines.push('', `<font color="comment">${footer}</font>`);
    return {
      msgtype: 'markdown',
      markdown: { content: truncateUtf8(mdLines.join('\n'), 3800) },
    };
  }
  if (channel === 'feishu') {
    return { msg_type: 'text', content: { text } };
  }
  if (channel === 'dingtalk') {
    return {
      msgtype: 'markdown',
      markdown: {
        title: head,
        text: `### ${head}\n\n${cleanBullets.map((b) => `- ${b}`).join('\n')}${footer ? `\n\n> ${footer}` : ''}`,
      },
    };
  }
  if (channel === 'telegram') {
    return { text, disable_web_page_preview: true };
  }
  return { severity, title, bullets: cleanBullets, text, footer, ts: new Date().toISOString() };
}

async function sendNotification(msg, opts = {}) {
  const { url, sourceKey } = resolveWebhook(opts);
  if (!url) {
    return {
      ok: false,
      skipped: true,
      channel: 'unconfigured',
      reason: '未配置企业微信 Webhook（请在右上角「设置」填写 WECOM_WEBHOOK_URL）',
    };
  }
  const channel = detectChannel(url);
  const body = buildPayload(channel, msg);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), Number(opts.timeoutMs) || 8000);
  try {
    const fetchFn = opts.fetchFn || fetch;
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    const text = await res.text().catch(() => '');
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    // 企业微信 / 钉钉在业务失败时 HTTP 仍可能返回 200，需严格检查 errcode === 0
    if ((channel === 'wecom' || channel === 'dingtalk') && parsed && typeof parsed.errcode === 'number' && parsed.errcode !== 0) {
      return {
        ok: false,
        status: res.status,
        channel,
        sourceKey,
        errcode: parsed.errcode,
        error: `${CHANNEL_LABELS[channel]}返回错误 (${parsed.errcode}): ${parsed.errmsg || '未知错误'}`,
        response: text.slice(0, 200),
      };
    }
    return { ok: res.ok, status: res.status, channel, sourceKey, response: text.slice(0, 200) };
  } catch (e) {
    return { ok: false, channel, sourceKey, error: String(e && (e.message || e)) };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  detectChannel,
  resolveWebhook,
  getNotifyStatus,
  buildPayload,
  sendNotification,
};
