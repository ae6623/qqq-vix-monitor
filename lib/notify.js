'use strict';

/**
 * 零依赖多通道 Webhook 推送器（自动识别飞书 / 企业微信 / 钉钉 / Telegram / 通用 JSON）。
 * 配置项：NOTIFY_WEBHOOK_URL（经 lib/config.js 设置面板管理）；留空时静默跳过并标记 skipped。
 */

const config = require('./config');

function detectChannel(url) {
  const s = String(url || '');
  if (/open\.feishu\.cn|open\.larksuite\.com/i.test(s)) return 'feishu';
  if (/qyapi\.weixin\.qq\.com/i.test(s)) return 'wecom';
  if (/oapi\.dingtalk\.com/i.test(s)) return 'dingtalk';
  if (/api\.telegram\.org/i.test(s)) return 'telegram';
  return 'generic';
}

function buildPayload(channel, { severity = 'P1', title = '', bullets = [], footer = '' } = {}) {
  const tag = severity === 'P0' ? '🚨 [P0 急报]' : severity === 'P1' ? '⚡ [P1 提醒]' : '📌 [AI 简报]';
  const head = `${tag} ${title}`.trim();
  const lines = [head, ...(Array.isArray(bullets) ? bullets.map((b) => `• ${b}`) : [])];
  if (footer) lines.push(`— ${footer}`);
  const text = lines.join('\n');

  if (channel === 'feishu') {
    return { msg_type: 'text', content: { text } };
  }
  if (channel === 'wecom') {
    return { msgtype: 'markdown', markdown: { content: `**${head}**\n${(bullets || []).map((b) => `> ${b}`).join('\n')}${footer ? `\n\n<font color="comment">${footer}</font>` : ''}` } };
  }
  if (channel === 'dingtalk') {
    return { msgtype: 'markdown', markdown: { title: head, text: `### ${head}\n\n${(bullets || []).map((b) => `- ${b}`).join('\n')}${footer ? `\n\n> ${footer}` : ''}` } };
  }
  if (channel === 'telegram') {
    return { text, disable_web_page_preview: true };
  }
  return { severity, title, bullets, text, footer, ts: new Date().toISOString() };
}

async function sendNotification(msg, opts = {}) {
  const url = String(opts.webhookUrl || config.getConfig('NOTIFY_WEBHOOK_URL') || '').trim();
  if (!url) {
    return { ok: false, skipped: true, reason: '未配置 NOTIFY_WEBHOOK_URL（可在设置面板填写飞书/企微/钉钉/Telegram Webhook）' };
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
    return { ok: res.ok, status: res.status, channel, response: text.slice(0, 200) };
  } catch (e) {
    return { ok: false, channel, error: String(e && (e.message || e)) };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  detectChannel,
  buildPayload,
  sendNotification,
};
