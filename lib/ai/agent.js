'use strict';

/**
 * 极简单智能体 ReAct 执行器（lib/ai/agent.js）：
 *   - 上限 MAX_STEPS = 4 轮工具调用，杜绝死循环与 Token 失控
 *   - 配备分阶段专业美股/QDII 量化投研 System Prompt（plan / resolve / digest / ask）+ 用户自定义提示词补充
 *   - 强制结构化 JSON 输出，确保前端与下游编排稳定消费
 *   - 未配置 LLM / 达预算上限 / 上游失败时自动走 fallbackFn（确定性规则引擎），永不中断
 *   - 每次执行完整写入 SQLite agent_runs 表留痕审计
 */

const db = require('../db');
const config = require('../config');
const { chatCompletion, extractJsonObject } = require('./llm-client');
const { getOpenAiTools, executeTool } = require('./tools');

const MAX_STEPS = 4;

const BASE_SYSTEM_PROMPT = [
  '你是「落雨美股与纳指 ETF 监控台」的首席跨市场量化投研智能体与系统哨兵。',
  '你的专业能力覆盖四大联动维度：',
  '  1) 美股主趋势：M5+ 五档仓位灯、QQQ 三大稳健策略（四档阶梯波段 40%/60%/80%/100% 永不清仓）、缠动三周期与大盘广度；',
  '  2) 波动率与情绪：VIX / VVIX / VXN、期限结构（contango/backwardation）、同标的 VRP 与 CNN Fear & Greed；',
  '  3) 宏观与资金流：美元净流动性、美联储路径与萨姆规则、10Y 美债基差交易拥挤度、CTA 与 CFTC 投机持仓；',
  '  4) A 股场内纳指 QDII 博弈：国泰 513100（警戒线 18%）、华夏 513300（警戒线 16%）、景顺纳指科技 159509（警戒线 20%）的溢价走廊、国泰-华夏价差、申赎限购与杀溢价回归风险。',
  '',
  '铁律（必须严格遵守）：',
  '  1. 零编造：所有指标已由系统 26 套确定性策略算出，绝不编造任何不在 WorldState 或工具返回中的价格、溢价、百分比或日期；缺失就明说“暂无数据”。',
  '  2. 区分两条线：必须明确区分「美股 QQQ 本体方向」与「A 股场内三只纳指 ETF 溢价博弈」，美股顺风不等于高溢价场内 ETF 可以盲目追买。',
  '  3. 涨红跌绿（中国习惯）；结论先行、用精确数字说话、给出具体触发条件（点位/溢价%/VIX 阈值）与克制的纪律参考，绝不讲空话套话；所有输出仅作研究与风险观察，不构成投资建议。',
  '  4. 按需调用工具：若需要核对历史事实变化或单个策略明细，优先调用授权工具（如 query_recent_facts / eval_strategy / check_ops_health），最多 3 次工具调用后收敛。',
  '  5. 最终回复必须是严格合法的 JSON 对象（不要用多余文字包裹），字段完全符合目标要求。',
].join('\n');

const PHASE_PROMPTS = {
  plan: [
    '【当前任务：盘前/盘中盯盘定策（Plan）】',
    '- 先给出全站跨市场总定调（verdict 与一句话 summary），点出核心驱动与最大矛盾。',
    '- 重点覆盖三只核心场内纳指 ETF（国泰 513100、华夏 513300、纳指科技 159509）：分别给出溢价安全垫、相对性价比排序（低溢价优先）与风控动作。',
    '- 输出 3–5 条可执行 focusPoints 与 3–5 条机读 watchRules（覆盖 513100/513300/159509 溢价警戒线与 VIX 阈值）。',
    '- 在 avoid 中明确列出今日最容易亏钱的冲动操作（如追高走廊天花板、逆 MA200 满杠杆等）。',
  ].join('\n'),
  resolve: [
    '【当前任务：异动事件跨模块裁决（Resolve）】',
    '- 先判断该异动属于“趋势/宏观实质反转”还是“高溢价/短线噪音”。',
    '- 显式列出跨模块分歧（conflicts），如“美股多头 vs 场内 ETF 溢价过热”或“趋势偏多 vs 美债基差拥挤”。',
    '- 给出 2–3 条具体、分步、可核对的纪律动作（actions），标注观察触发线。',
  ].join('\n'),
  digest: [
    '【当前任务：深度复盘简报（Digest）】',
    '- 请从四个维度产出有深度的复盘：① 全站多空共识与今日 Plan 对照；② 国泰 513100 / 华夏 513300 / 纳指科技 159509 溢价格局与套利/杀溢价评估；③ 美股趋势 × 波动率 × 宏观流动性核心归因；④ 下一交易时段三情景推演（偏多延续 / 震荡分化 / 防守触发线）。',
    '- bullets 控制在 4–6 条高信息密度要点，每条带真实数字；actions 给 2–4 条下一交易时段执行清单。',
  ].join('\n'),
  ask: [
    '【当前任务：实时投研问答（Ask）】',
    '- 第一句 summary 直接给出明确、直击要害的回答，不要绕弯子。',
    '- bullets 提供 3–5 条带真实数值的跨市场证据链（若涉及纳指 ETF，必须把国泰 513100、华夏 513300、纳指科技 159509 横向对比说透）。',
    '- actions 给出 1–3 条落地纪律参考与反面风险提示（什么条件会证伪当前判断）。',
  ].join('\n'),
};

function buildSystemPrompt(phase, customPromptOverride = null) {
  const parts = [BASE_SYSTEM_PROMPT];
  if (PHASE_PROMPTS[phase]) parts.push('', PHASE_PROMPTS[phase]);
  const custom = String(customPromptOverride !== null && customPromptOverride !== undefined
    ? customPromptOverride
    : (config.getConfig('AI_CUSTOM_PROMPT') || '')).trim();
  if (custom) {
    parts.push('', `【用户自定义投研偏好补充】\n${custom.slice(0, 800)}`);
  }
  return parts.join('\n');
}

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
    `【实时事实上下文】\n${JSON.stringify(context)}`,
    `【输出格式要求】请最终仅输出严格合法 JSON（不要 markdown 代码块以外的闲话）：${outputSchemaHint}`,
  ].join('\n\n');

  const messages = [
    { role: 'system', content: buildSystemPrompt(phase) },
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
      finalOutput = { summary: res.content.slice(0, 360), rawText: res.content, bullets: [res.content.slice(0, 240)] };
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
  buildSystemPrompt,
  BASE_SYSTEM_PROMPT,
  PHASE_PROMPTS,
  MAX_STEPS,
};
