/* 华尔街 CIO 决策台视图渲染器（public/modules/brain/brain-cio.js）
 * 渲染：四象限政体时钟、Vol-Target 统一配仓、5 暗线雷达、双向翻转、双杀压力测试与 6 项量化补盲雷达。
 */
(function () {
  'use strict';

  function renderCioDesk(data) {
    const { escHtml, withShare, statusLabel, fmtSignedPct } = window.BrainShared;
    const cio = data && data.cioDesk;
    if (!cio) return '<div class="ib-verdict-sub">华尔街 CIO 决策台数据暂缺</div>';
    const reg = cio.macroRegime || {};
    const dec = reg.decomposition || {};
    const alloc = cio.cioAllocation || {};
    const chains = Array.isArray(cio.contagionChains) ? cio.contagionChains : [];
    const play = cio.scenarioPlaybook || {};
    const qr = cio.quantRadar || {};

    const quadHtml = (reg.quadrants || []).map((q) => `
      <div class="ib-cio-quad${q.active ? ' is-active' : ''}">
        <div class="ib-cio-quad-title">${escHtml(q.label)}${q.active ? ' · 当前所处' : ''}</div>
        <div class="ib-node-rule">${escHtml(q.sub)}</div>
      </div>
    `).join('');

    const allocBreakHtml = (alloc.breakdown || []).map((b) => `
      <div class="ib-cio-kv">
        <span>${escHtml(b.source)}</span>
        <strong>${escHtml(b.raw)}</strong>
      </div>
    `).join('');

    const etfActHtml = (alloc.etfActions || []).map((e) => `
      <div class="ib-cio-etf-row is-${escHtml(e.tone || 'ok')}">
        <div class="ib-node-top">
          <span class="ib-node-name">${escHtml(e.name)} (${escHtml(e.code)})</span>
          <span class="ib-badge is-${escHtml(e.tone || 'ok')}">${e.premPct != null ? `+${e.premPct}%` : '--'}</span>
        </div>
        <div class="ib-node-rule">${escHtml(e.action)}</div>
      </div>
    `).join('');

    const chainsHtml = chains.map((c) => `
      <div class="ib-cio-chain is-${escHtml(c.status || 'ok')}">
        <div class="ib-node-top">
          <span class="ib-line-tag">${escHtml(c.tag)}</span>
          <span class="ib-badge is-${escHtml(c.status || 'ok')}">压力 ${escHtml(c.score)}/100</span>
        </div>
        <div class="ib-node-name" style="white-space:normal">${escHtml(c.name)}</div>
        <div class="ib-node-val">${escHtml(c.reading)}</div>
        <div class="ib-cio-mech">${escHtml(c.mechanism)}</div>
        <div class="ib-node-rule">监控翻转：${escHtml(c.triggerWatch)}</div>
        <div class="ib-node-links">
          <a class="ib-nav-link" href="${escHtml(withShare(c.navHref))}">导航原 Tab →</a>
          ${c.lineageAssetId ? `<button type="button" class="ib-trace-btn" data-ib-lineage="${escHtml(c.lineageAssetId)}">血缘溯源</button>` : ''}
        </div>
      </div>
    `).join('');

    const pivotHtml = (items, cls) => (items || []).map((p) => `
      <div class="ib-cio-pivot ${cls}">
        <div class="ib-node-top">
          <strong>${escHtml(p.title)}</strong>
          <a class="ib-nav-link" href="${escHtml(withShare(p.navHref))}">查看 →</a>
        </div>
        <div class="ib-cio-mech">${escHtml(p.condition)}</div>
        <div class="ib-node-rule">影响：${escHtml(p.impact)}</div>
      </div>
    `).join('');

    const qrCardsHtml = (qr.cards || []).map((c) => `
      <div class="ib-cio-chain is-${escHtml(c.status || 'ok')}">
        <div class="ib-node-top">
          <span class="ib-node-name" title="${escHtml(c.name)}">${escHtml(c.name)}</span>
          <span class="ib-badge is-${escHtml(c.status || 'ok')}">${escHtml(statusLabel(c.status))}</span>
        </div>
        <div class="ib-node-val">${escHtml(c.reading)}</div>
        <div class="ib-cio-mech">${escHtml(c.note)}</div>
        <div class="ib-node-links">
          <a class="ib-nav-link" href="${escHtml(withShare(c.navHref))}">导航原 Tab →</a>
          ${c.lineageAssetId ? `<button type="button" class="ib-trace-btn" data-ib-lineage="${escHtml(c.lineageAssetId)}">血缘溯源</button>` : ''}
        </div>
      </div>
    `).join('');

    const canariesHtml = (qr.crossAssetCanaries?.items || []).map((x) => {
      const chgCls = x.chg20Pct > 0 ? 'is-up' : x.chg20Pct < 0 ? 'is-down' : '';
      return `
        <a class="ib-canary-card is-${escHtml(x.status || 'ok')}" href="${escHtml(withShare(x.navHref))}">
          <div class="ib-node-top">
            <span class="ib-node-name">${escHtml(x.name)}</span>
            <span class="ib-badge is-${escHtml(x.status || 'ok')}">${escHtml(statusLabel(x.status))}</span>
          </div>
          <div class="ib-canary-nums">
            <span class="ib-mono">${escHtml(x.latest ?? '--')}</span>
            <span class="ib-mono ${chgCls}">20日 ${escHtml(fmtSignedPct(x.chg20Pct))}</span>
            <span class="ib-line-tag">Z ${escHtml(x.z252 != null ? `${x.z252 > 0 ? '+' : ''}${x.z252}` : '--')}</span>
          </div>
          <div class="ib-node-rule">${escHtml(x.desc)}</div>
        </a>
      `;
    }).join('');

    const stressRows = (play.stressMatrix || []).map((s) => {
      const cls = (v) => (v > 0 ? 'is-up' : v <= -8 ? 'is-down-deep' : 'is-down');
      return `
        <tr>
          <td><strong>${escHtml(s.name)}</strong><div class="ib-node-rule">${escHtml(s.catalyst)}</div></td>
          <td class="ib-mono">${escHtml(s.prob)}</td>
          <td class="ib-mono ${cls(s.qqqPct)}">${escHtml(fmtSignedPct(s.qqqPct))}</td>
          <td class="ib-mono ${cls(s.margin13xPct)}">${escHtml(fmtSignedPct(s.margin13xPct))}</td>
          <td class="ib-mono ${cls(s.etf513100Pct)}">${escHtml(fmtSignedPct(s.etf513100Pct))}</td>
          <td class="ib-mono ${cls(s.etf513300Pct)}">${escHtml(fmtSignedPct(s.etf513300Pct))}</td>
          <td class="ib-mono ${cls(s.etf159509Pct)}">${escHtml(fmtSignedPct(s.etf159509Pct))}</td>
          <td>${escHtml(s.note)}</td>
        </tr>
      `;
    }).join('');

    return `
      <div class="ib-verdict-banner is-${escHtml(reg.status || 'warn')}">
        <div>
          <div class="ib-verdict-title">华尔街 CIO 政体定调：${escHtml(reg.name)}（${escHtml(reg.enName)}）</div>
          <div class="ib-verdict-sub">${escHtml(dec.driverNote || '')} ｜ ${escHtml(reg.qqqBias || '')}</div>
        </div>
        <div class="ib-btns">
          <span class="ib-badge is-${escHtml(reg.status || 'warn')}">增长 ${escHtml(reg.growthScore)} · 利率压 ${escHtml(reg.ratePressureScore)}</span>
          <span class="ib-badge is-hit">CIO 纪律敞口 ${escHtml(alloc.recommendedUsBeta != null ? `${alloc.recommendedUsBeta.toFixed(2)}x` : '--')}</span>
        </div>
      </div>

      <div class="ib-cio-top-grid">
        <div class="ib-rpt-card">
          <div class="ib-verdict-title">① 宏观政体四象限时钟（Growth × Real Yield/Inflation）</div>
          <div class="ib-cio-quad-grid">${quadHtml}</div>
          <div class="ib-cio-metrics-bar">
            <span class="ib-line-tag">10Y ${escHtml(dec.us10y ?? '--')}%</span>
            <span class="ib-line-tag">TIPS实利 ${escHtml(dec.tips10y ?? '--')}%</span>
            <span class="ib-line-tag">BEI通胀 ${escHtml(dec.bei10y ?? '--')}%</span>
            <span class="ib-line-tag">2s10s ${escHtml(dec.spread2s10sBp ?? '--')}bp</span>
            <span class="ib-line-tag">HY ${escHtml(dec.hyOasBp ?? '--')}bp</span>
            <span class="ib-line-tag">CCC ${escHtml(dec.cccOasPct ?? '--')}%</span>
          </div>
          <div class="ib-cio-mech"><strong>政体战术：</strong>${escHtml(reg.playbook || '')}</div>
        </div>

        <div class="ib-rpt-card">
          <div class="ib-verdict-title">② 机构级多策略统一配仓合成器（Vol-Target + 撤退硬帽）</div>
          <div class="ib-cio-alloc-hero">
            <div class="ib-cio-alloc-kpi">
              <div class="ib-node-rule">美股账户纪律净敞口</div>
              <div class="ib-cio-big">${escHtml(alloc.recommendedUsBeta != null ? `${alloc.recommendedUsBeta.toFixed(2)}x` : '--')}</div>
            </div>
            <div class="ib-cio-alloc-kpi">
              <div class="ib-node-rule">Vol-Target 弹性参考</div>
              <div class="ib-cio-big is-muted">${escHtml(alloc.volTargetReferenceBeta != null ? `${alloc.volTargetReferenceBeta.toFixed(2)}x` : '--')}</div>
            </div>
            <div class="ib-cio-alloc-kpi">
              <div class="ib-node-rule">允许最大融资杠杆</div>
              <div class="ib-cio-big">${escHtml(alloc.maxLeverageAllowed != null ? `+${alloc.maxLeverageAllowed.toFixed(2)}x` : '0.00x')}</div>
            </div>
          </div>
          <div class="ib-cio-mech">${escHtml(alloc.usAccountDirective || '')}</div>
          <div class="ib-cio-kv-list">${allocBreakHtml}</div>
          <div class="ib-cio-etf-grid">${etfActHtml}</div>
        </div>
      </div>

      <div class="ib-rpt-card">
        <div class="ib-verdict-title">③ 华尔街五大跨市场暗线危机传导雷达（Cross-Asset Contagion）</div>
        <div class="ib-cio-chains-grid">${chainsHtml}</div>
      </div>

      <div class="ib-cio-pivots-grid">
        <div class="ib-rpt-card">
          <div class="ib-verdict-title">④-A 上行破局 & 美债轧空翻转条件（Bull Pivots）</div>
          <div class="ib-checklist">${pivotHtml(play.bullPivots, 'is-bull')}</div>
        </div>
        <div class="ib-rpt-card">
          <div class="ib-verdict-title">④-B 下行硬红线 & 危机升级条件（Bear Redlines）</div>
          <div class="ib-checklist">${pivotHtml(play.bearRedlines, 'is-bear')}</div>
        </div>
      </div>

      <div class="ib-rpt-card">
        <div class="ib-verdict-title">⑤ 实时四情景「现货 / 1.3x 融资 / 境内三 ETF 杀溢价双杀」压力测试矩阵</div>
        <div class="ib-node-rule">基准快照：QQQ $${escHtml(play.baseline?.qqqClose ?? '--')} · 513100 溢价 +${escHtml(play.baseline?.prem513100 ?? '--')}% · 513300 溢价 +${escHtml(play.baseline?.prem513300 ?? '--')}% · 159509 溢价 +${escHtml(play.baseline?.prem159509 ?? '--')}%</div>
        <div class="ib-table-wrap">
          <table class="ib-table">
            <thead>
              <tr>
                <th>情景与催化剂</th><th>概率</th><th>QQQ 现货</th><th>1.3x 融资</th>
                <th>513100</th><th>513300</th><th>159509</th><th>风险批注</th>
              </tr>
            </thead>
            <tbody>${stressRows}</tbody>
          </table>
        </div>
      </div>

      ${qrCardsHtml ? `
      <div class="ib-rpt-card">
        <div class="ib-verdict-title">⑥ 华尔街高级量化微结构补盲雷达（6 项机构缺失指标 · 物理日线底仓直算）</div>
        <div class="ib-node-rule">覆盖：股债动态相关性 Corr(QQQ,TLT) · Mag7 两两相关与离散度 · VXN/VIX9D 与 95% CVaR 肥尾 · TQQQ 3σ² 波动损耗与滑点 · O'Neil 25日机构派发日 · USD/JPY 及跨资产金丝雀</div>
        <div class="ib-cio-chains-grid">${qrCardsHtml}</div>
        ${canariesHtml ? `
        <div class="ib-node-rule" style="margin-top:6px">跨资产流动性金丝雀（物理日线补盲 · 20日变幅与 252日 Z-Score，点击直达原模块）：</div>
        <div class="ib-canary-grid">${canariesHtml}</div>
        ` : ''}
      </div>
      ` : ''}
    `;
  }

  window.BrainCio = { renderCioDesk };
})();
