'use strict';

/**
 * 极简零依赖 OpenAI-Compatible LLM 客户端（DeepSeek 开箱即用，不配置即关闭）：
 *   - 不配 AI_API_KEY（且未显式配本机 Ollama 地址+模型）即等同关闭 LLM，零网络请求、零 Token 走确定性规则引擎
 *   - 只要填入 DeepSeek 的 AI_API_KEY，即使 AI_BASE_URL / AI_MODEL 留空也默认直连 DeepSeek (deepseek-chat)
 *   - 兼容 deepseek-chat（支持 Function Calling）、deepseek-reasoner 以及任意 OpenAI 兼容渠道 / Ollama
 *   - 内置超时、每日 Token 硬顶熔断、连通性探活（testConnection），异常自动回退规则模式
 */

const config = require('../config');
const db = require('../db');

const DEFAULT_BASE_URL = 'https://api.deepseek.com/v1';
const DEFAULT_MODEL = 'deepseek-chat';
const DEFAULT_DAILY_TOKEN_CAP = 120000;

function detectProvider(baseUrl) {
  const s = String(baseUrl || '');
  if (!s) return 'unconfigured';
  if (/api\.deepseek\.com/i.test(s)) return 'deepseek';
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(s)) return 'ollama';
  if (/api\.openai\.com/i.test(s)) return 'openai';
  if (/generativelanguage\.googleapis\.com/i.test(s)) return 'gemini';
  return 'openai-compatible';
}

function getLlmConfig(overrides = {}) {
  const rawBaseUrl = String(overrides.baseUrl !== undefined ? overrides.baseUrl : (config.getConfig('AI_BASE_URL') ?? '')).trim().replace(/\/+$/, '');
  const rawModel = String(overrides.model !== undefined ? overrides.model : (config.getConfig('AI_MODEL') ?? '')).trim();
  const apiKey = String(overrides.apiKey !== undefined ? overrides.apiKey : (config.getConfig('AI_API_KEY') ?? '')).trim();
  const rawCap = Number(overrides.dailyTokenCap ?? config.getConfig('AI_DAILY_TOKEN_CAP'));
  const dailyTokenCap = Number.isFinite(rawCap) && rawCap > 0 ? Math.round(rawCap) : DEFAULT_DAILY_TOKEN_CAP;

  const isLocalOllama = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(rawBaseUrl);
  // 规则：填了 AI_API_KEY 即默认打通 DeepSeek（或所填渠道）；未填 Key 仅当显式配了本机 Ollama 地址+模型才开启；其余一律关闭 LLM
  const configured = !!(apiKey || (isLocalOllama && rawModel));
  const baseUrl = configured ? (rawBaseUrl || DEFAULT_BASE_URL) : '';
  const model = configured ? (rawModel || DEFAULT_MODEL) : '';
  const provider = configured ? detectProvider(baseUrl) : 'unconfigured';
  return { baseUrl, apiKey, model, provider, dailyTokenCap, configured, isLocalOllama };
}

function getStatus(overrides = {}) {
  const cfg = getLlmConfig(overrides);
  const today = db.aiTokensToday();
  const capReached = cfg.dailyTokenCap > 0 && today.total >= cfg.dailyTokenCap;
  const active = cfg.configured && !capReached;
  return {
    mode: active ? 'llm' : 'rule-fallback',
    configured: cfg.configured,
    provider: cfg.provider,
    capReached,
    model: active ? cfg.model : 'rule-engine',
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

async function chatCompletion({ messages, tools = null, temperature = 0.2, maxTokens = null, timeoutMs = 25000, overrides = {}, fetchFn = null } = {}) {
  const cfg = getLlmConfig(overrides);
  if (!cfg.configured) {
    return {
      ok: false,
      fallbackReason: '未配置 LLM 渠道/密钥，LLM 已关闭（零 Token 规则引擎运行）',
      model: 'rule-engine',
      tokensIn: 0,
      tokensOut: 0,
    };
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

  const isReasoner = /reasoner/i.test(cfg.model);
  const endpoint = `${cfg.baseUrl}/chat/completions`;
  const body = {
    model: cfg.model,
    messages,
  };
  if (!isReasoner && temperature !== null && temperature !== undefined) {
    body.temperature = temperature;
  }
  if (Number.isFinite(Number(maxTokens)) && Number(maxTokens) > 0) {
    body.max_tokens = Math.round(Number(maxTokens));
  }
  if (!isReasoner && Array.isArray(tools) && tools.length) {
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
      let detail = text.slice(0, 160);
      try {
        const errJson = JSON.parse(text);
        if (errJson?.error?.message) detail = String(errJson.error.message).slice(0, 160);
      } catch {}
      return {
        ok: false,
        status: res.status,
        fallbackReason: `LLM HTTP ${res.status}: ${detail}`,
        model: cfg.model,
        tokensIn: 0,
        tokensOut: 0,
      };
    }
    const json = JSON.parse(text);
    const choice = json?.choices?.[0];
    const message = choice?.message || {};
    const usage = json?.usage || {};
    const content = typeof message.content === 'string' && message.content
      ? message.content
      : (typeof message.reasoning_content === 'string' ? message.reasoning_content : '');
    return {
      ok: true,
      provider: cfg.provider,
      model: json?.model || cfg.model,
      message,
      content,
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

async function testConnection({ overrides = {}, fetchFn = null } = {}) {
  const cfg = getLlmConfig(overrides);
  if (!cfg.configured) {
    return {
      ok: false,
      skipped: true,
      provider: 'unconfigured',
      reason: '尚未配置 AI_API_KEY（在顶栏「设置」填入 DeepSeek API Key 即可一键打通，留空则保持关闭零 Token）',
    };
  }
  const t0 = Date.now();
  const res = await chatCompletion({
    messages: [{ role: 'user', content: '仅回复 OK' }],
    temperature: 0,
    maxTokens: 16,
    timeoutMs: 15000,
    overrides,
    fetchFn,
  });
  const durationMs = Date.now() - t0;
  if (!res.ok) {
    return {
      ok: false,
      provider: cfg.provider,
      model: cfg.model,
      baseUrl: cfg.baseUrl,
      durationMs,
      error: res.fallbackReason,
    };
  }
  return {
    ok: true,
    provider: cfg.provider,
    model: res.model,
    baseUrl: cfg.baseUrl,
    reply: String(res.content || '').trim().slice(0, 40),
    tokensIn: res.tokensIn,
    tokensOut: res.tokensOut,
    durationMs,
  };
}

module.exports = {
  detectProvider,
  getLlmConfig,
  getStatus,
  extractJsonObject,
  chatCompletion,
  testConnection,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  DEFAULT_DAILY_TOKEN_CAP,
};
