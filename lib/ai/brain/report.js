'use strict';

/**
 * 报表大脑子模块（lib/ai/brain/report.js）
 * 汇总宏观政体、CIO 配仓、6 项量化微结构补盲、五维撤退雷达与大盘预警，生成结构化总报与 Markdown。
 */

function buildExecutiveReport({ qqqChain, etfChain, marketAlerts, radar, world, cioDesk }) {
  const cons = world?.consensus || { bullish: 0, neutral: 0, bearish: 0, conflictScore: 0 };
  const p0 = marketAlerts.filter((a) => a.severity === 'P0');
  const p1 = marketAlerts.filter((a) => a.severity === 'P1');
  const dims = Array.isArray(radar?.dimensions) ? radar.dimensions : [];

  const scoreRows = dims.map((d) => ({
    dimension: d.name,
    weightPct: d.weightPct,
    score: d.score,
    maxScore: d.maxScore,
    tone: d.tone,
    badge: d.badge,
    note: d.note,
  }));

  const actionChecklist = [];
  for (const a of marketAlerts.slice(0, 4)) {
    if (a.recommendedActions && a.recommendedActions[0]) {
      actionChecklist.push({
        severity: a.severity,
        line: a.line.toUpperCase(),
        action: a.recommendedActions[0],
        navHref: a.navHref,
      });
    }
  }
  if (!actionChecklist.length) {
    actionChecklist.push({
      severity: 'OK',
      line: 'ALL',
      action: '当前全站大盘与 ETF 未触发高危红线，维持既定 M5+ 与 QQQ 三策略纪律仓位。',
      navHref: '/m5',
    });
  }

  const day = world?.day || new Date().toISOString().slice(0, 10);
  const regime = cioDesk?.macroRegime;
  const alloc = cioDesk?.cioAllocation;
  const qRadar = cioDesk?.quantRadar;
  const stressHits = (cioDesk?.contagionChains || []).filter((c) => c.status === 'hit' || c.status === 'warn');

  const mdLines = [
    `# 落雨 AI 工厂大脑 · 投研决策总报（${day}）`,
    '',
    `- **宏观政体象限**：${regime ? `${regime.name}（增长 ${regime.growthScore} / 利率压 ${regime.ratePressureScore}）` : '--'}`,
    `- **CIO 统一配仓**：美股纪律敞口 **${alloc ? `${alloc.recommendedUsBeta.toFixed(2)}x` : '--'}**（Vol-Target 弹性参考 ${alloc ? `${alloc.volTargetReferenceBeta.toFixed(2)}x` : '--'} · ${alloc?.radarCapLabel || '--'}）`,
    `- **QQQ 总定调**：${qqqChain.verdict}（撤退雷达 **${radar?.totalScore ?? '--'}/100** · ${radar?.tier?.pill || '--'}）`,
    `- **纳指三 ETF 定调**：${etfChain.verdict}`,
    `- **全站策略共识**：多 ${cons.bullish} / 中 ${cons.neutral} / 空 ${cons.bearish}（冲突度 ${cons.conflictScore}）`,
    `- **实时大盘预警**：P0 高危 ${p0.length} 条 · P1 重点 ${p1.length} 条 · 共 ${marketAlerts.length} 条`,
    '',
    '## 一、华尔街 CIO 宏观拆解与跨市场暗线',
    ...(regime ? [`- **利率拆解**：${regime.decomposition.driverNote}`, `- **政体战术**：${regime.playbook}`] : []),
    ...(alloc ? [`- **美股账户指令**：${alloc.usAccountDirective}`] : []),
    ...stressHits.map((c) => `- **[${c.status === 'hit' ? '高危暗线' : '观察暗线'} ${c.score}/100] ${c.name}**：${c.reading}`),
    ...(qRadar && Array.isArray(qRadar.cards) ? [
      '',
      '### 华尔街量化微结构补盲（物理日线底仓直算）',
      ...qRadar.cards.map((c) => `- **${c.name}**（${c.status}）：${c.reading}`),
    ] : []),
    '',
    '## 二、五维风险雷达总表',
    '| 维度 | 权重 | 风险分 | 实时状态 | 一句话研判 |',
    '|---|---:|---:|---|---|',
    ...scoreRows.map((r) => `| ${r.dimension} | ${r.weightPct}% | ${r.score}/${r.maxScore} | ${r.badge} | ${r.note} |`),
    '',
    '## 三、大盘与标的预警及核心证据链',
    ...(marketAlerts.length
      ? marketAlerts.flatMap((a) => [
          `### [${a.severity}] ${a.title}`,
          `- 摘要：${a.summary}`,
          ...a.evidenceChain.slice(0, 5).map((e) => `  - 证据 ${e.step}（${e.stage}）：${e.metric} = **${e.value}**（门禁 ${e.rule} · ${e.contribution}）`),
          `- 建议动作：${(a.recommendedActions || [])[0] || '--'}`,
          '',
        ])
      : ['- 当前无触发大盘高危预警。', '']),
    '## 四、今日操盘纪律清单',
    ...actionChecklist.map((c, idx) => `${idx + 1}. **[${c.severity} · ${c.line}]** ${c.action}`),
  ];

  return {
    day,
    generatedAt: new Date().toISOString(),
    headline: qqqChain.verdict,
    etfHeadline: etfChain.verdict,
    retreatScore: radar?.totalScore ?? null,
    retreatTier: radar?.tier?.pill || '--',
    consensus: cons,
    alertCounts: { p0: p0.length, p1: p1.length, total: marketAlerts.length },
    scoreRows,
    actionChecklist,
    markdown: mdLines.join('\n'),
  };
}

module.exports = { buildExecutiveReport };
