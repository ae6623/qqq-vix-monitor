'use strict';

/**
 * 极简单智能体 ReAct 执行器（lib/ai/agent.js）：
 *   - 上限 MAX_STEPS = 4 轮工具调用，杜绝死循环与 Token 失控
 *   - 强制结构化 JSON 输出，确保前端与下游编排稳定消费
 *   - 无 AI_API_KEY / 达预算上限 / 上游失败时自动走 fallbackFn（确定性规则引擎），永不中断
 *   - 每次执行完整写入 SQLite agent_runs 表留痕审计
 */

const db = require('../db');
const { chatCompletion, extractJsonObject } = require('./llm-client');
const { getOpenAiTools, executeTool } = require('./tools');

const MAX_STEPS = 4;

const SYSTEM_PROMPT = [
  '你是「落雨美股与纳指 ETF 监控系统」的 AI-Native 首席量化哨兵与运维智能体。',
  '核心原则：',
  '1. 所有数学与策略指标已由系统 26 套确定性策略算出，你绝不编造数字，一切以 WorldState 与工具返回为准。',
  '2. 涨红跌绿（中国投资者习惯）；纳指 ETF 需重点关注溢价走廊与美股休市/停牌风险；绝不构成投资建议，只给风险观察与纪律参考。',
  '3. 语言精炼、直接、有结论，避免空话套话。',
  '4. 最终回复必须是一个合法 JSON 对象（不要额外废话），严格包含所要求的字段。',
].join('\n');

async function runAgent({
  phase = 'resolve',
  goal = '',
  context = {},
  outputSchemaHint = '{"summary":"一句话结论","verdict":"偏多/中性/防守","conflicts":[],"actions":[],"bullets":[]}',
  allowedTools = null,
  triggerEventId = null,
  fallbackFn = null,
  runtime = {},
  llmOverrides = {},
  fetchFn = null,
  persist = true,
} = {}) {
  const t0 = Date.now();
  const steps = [];
  let totalIn = 0;
  let totalOut = 0;
  let usedModel = 'rule-engine';
  let finalOutput = null;
  let fallbackReason = null;

  const userPrompt = [
    `【阶段】${phase}`,
    `【目标】${goal}`,
    `【上下文】\n${JSON.stringify(context)}`,
    `【输出格式要求】请最终仅输出严格 JSON：${outputSchemaHint}`,
  ].join('\n\n');

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userPrompt },
  ];
  const openAiTools = getOpenAiTools(allowedTools);

  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await chatCompletion({
      messages,
      tools: openAiTools,
      overrides: llmOverrides,
      fetchFn,
    });
    totalIn += res.tokensIn || 0;
    totalOut += res.tokensOut || 0;

    if (!res.ok) {
      fallbackReason = res.fallbackReason || 'LLM 不可用';
      break;
    }
    usedModel = res.model || usedModel;

    if (Array.isArray(res.toolCalls) && res.toolCalls.length > 0 && step < MAX_STEPS - 1) {
      messages.push({
        role: 'assistant',
        content: res.content || '',
        tool_calls: res.toolCalls,
      });
      for (const tc of res.toolCalls) {
        const fnName = tc?.function?.name || '';
        const fnArgs = tc?.function?.arguments || '{}';
        const toolResult = await executeTool(fnName, fnArgs, runtime);
        const resultStr = JSON.stringify(toolResult).slice(0, 3000);
        steps.push({ step: step + 1, tool: fnName, args: fnArgs, ok: toolResult?.ok !== false });
        messages.push({
          role: 'tool',
          tool_call_id: tc.id || `call_${step}_${fnName}`,
          name: fnName,
          content: resultStr,
        });
      }
      continue;
    }

    const parsed = extractJsonObject(res.content);
    if (parsed && typeof parsed === 'object') {
      finalOutput = parsed;
    } else if (res.content) {
      finalOutput = { summary: res.content.slice(0, 300), rawText: res.content, bullets: [res.content.slice(0, 200)] };
    }
    break;
  }

  let mode = 'llm';
  if (!finalOutput) {
    mode = 'rule-fallback';
    usedModel = 'rule-engine';
    finalOutput = typeof fallbackFn === 'function'
      ? await fallbackFn({ phase, goal, context, fallbackReason })
      : { summary: fallbackReason || '已切回规则引擎完成处理', verdict: '中性观察', bullets: [], actions: [] };
    if (fallbackReason && !finalOutput.fallbackReason) {
      finalOutput.fallbackReason = fallbackReason;
    }
  }

  const durationMs = Date.now() - t0;
  const runRecord = {
    ts: Date.now(),
    phase,
    triggerEventId,
    model: usedModel,
    tokensIn: totalIn,
    tokensOut: totalOut,
    steps,
    output: finalOutput,
    durationMs,
  };
  const runId = persist ? db.aiRunSave(runRecord) : 0;

  return {
    ok: true,
    runId,
    mode,
    model: usedModel,
    tokensIn: totalIn,
    tokensOut: totalOut,
    steps,
    durationMs,
    output: finalOutput,
  };
}

module.exports = {
  runAgent,
  MAX_STEPS,
};
