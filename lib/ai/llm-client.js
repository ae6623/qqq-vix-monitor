'use strict';

/**
 * 极简零依赖 OpenAI-Compatible LLM 客户端：
 *   - 原生 fetch 直调 /chat/completions（兼容 DeepSeek / OpenAI / Gemini OpenAI 兼容层 / Ollama）
 *   - 内置超时、每日 Token 硬顶熔断、Function Calling 支持
 *   - 未配置 AI_API_KEY 或达到日预算上限时返回降级标记，绝不抛错阻断业务
 */

const config = require('../config');
const db = require('../db');

const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
const DEFAULT_MODEL = 'deepseek-chat';
const DEFAULT_DAILY_TOKEN_CAP = 120000;

function getLlmConfig(overrides = {}) {
  const baseUrl = String(overrides.baseUrl ?? config.getConfig('AI_BASE_URL') ?? DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  const apiKey = String(overrides.apiKey ?? config.getConfig('AI_API_KEY') ?? '').trim();
  const model = String(overrides.model ?? config.getConfig('AI_MODEL') ?? DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const rawCap = Number(overrides.dailyTokenCap ?? config.getConfig('AI_DAILY_TOKEN_CAP'));
  const dailyTokenCap = Number.isFinite(rawCap) && rawCap > 0 ? Math.round(rawCap) : DEFAULT_DAILY_TOKEN_CAP;
  const isLocalOllama = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(baseUrl);
  const configured = !!(apiKey || isLocalOllama);
  return { baseUrl, apiKey, model, dailyTokenCap, configured, isLocalOllama };
}

function getStatus(overrides = {}) {
  const cfg = getLlmConfig(overrides);
  const today = db.aiTokensToday();
  const capReached = cfg.dailyTokenCap > 0 && today.total >= cfg.dailyTokenCap;
  return {
    mode: cfg.configured && !capReached ? 'llm' : 'rule-fallback',
    configured: cfg.configured,
    capReached,
    model: cfg.configured ? cfg.model : 'rule-engine',
    baseUrl: cfg.baseUrl,
    tokensToday: today.total,
    runsToday: today.runs,
    dailyTokenCap: cfg.dailyTokenCap,
  };
}

function extractJsonObject(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  try { return JSON.parse(raw); } catch {}
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try { return JSON.parse(fenced[1].trim()); } catch {}
  }
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try { return JSON.parse(raw.slice(first, last + 1)); } catch {}
  }
  return null;
}

async function chatCompletion({ messages, tools = null, temperature = 0.2, timeoutMs = 25000, overrides = {}, fetchFn = null } = {}) {
  const cfg = getLlmConfig(overrides);
  if (!cfg.configured) {
    return { ok: false, fallbackReason: '未配置 AI_API_KEY，使用确定性规则引擎', model: 'rule-engine', tokensIn: 0, tokensOut: 0 };
  }
  const today = db.aiTokensToday();
  if (today.total >= cfg.dailyTokenCap) {
    return {
      ok: false,
      fallbackReason: `今日 Token 已达上限（${today.total}/${cfg.dailyTokenCap}），自动切换规则引擎`,
      model: 'rule-engine',
      tokensIn: 0,
      tokensOut: 0,
    };
  }

  const endpoint = `${cfg.baseUrl}/chat/completions`;
  const body = {
    model: cfg.model,
    messages,
    temperature,
  };
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const fn = fetchFn || fetch;
    const res = await fn(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        fallbackReason: `LLM HTTP ${res.status}: ${text.slice(0, 140)}`,
        model: cfg.model,
        tokensIn: 0,
        tokensOut: 0,
      };
    }
    const json = JSON.parse(text);
    const choice = json?.choices?.[0];
    const message = choice?.message || {};
    const usage = json?.usage || {};
    return {
      ok: true,
      model: json?.model || cfg.model,
      message,
      content: typeof message.content === 'string' ? message.content : '',
      toolCalls: Array.isArray(message.tool_calls) ? message.tool_calls : [],
      tokensIn: Number(usage.prompt_tokens) || 0,
      tokensOut: Number(usage.completion_tokens) || 0,
    };
  } catch (e) {
    return {
      ok: false,
      fallbackReason: `LLM 请求异常: ${String(e && (e.message || e)).slice(0, 140)}`,
      model: cfg.model,
      tokensIn: 0,
      tokensOut: 0,
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  getLlmConfig,
  getStatus,
  extractJsonObject,
  chatCompletion,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  DEFAULT_DAILY_TOKEN_CAP,
};
