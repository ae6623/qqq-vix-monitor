/* 报表大脑视图渲染器（public/modules/brain/brain-report.js）
 * 渲染五维风险雷达总表、今日操盘纪律清单、一键复制 Markdown 与企微推送。
 */
(function () {
  'use strict';

  function renderReportBrain(data, toastMsg) {
    const { escHtml, withShare } = window.BrainShared;
    const rpt = data && data.executiveReport;
    if (!rpt) return '<div class="ib-verdict-sub">报表大脑数据暂缺</div>';
    const rowsHtml = (rpt.scoreRows || []).map((r) => `
      <tr>
        <td><strong>${escHtml(r.dimension)}</strong> (${escHtml(r.weightPct)}%)</td>
        <td style="font-family:var(--font-mono)"><strong>${escHtml(r.score)}</strong>/${escHtml(r.maxScore)}</td>
        <td><span class="ib-badge is-${r.tone === 'danger' ? 'hit' : r.tone === 'warn' ? 'warn' : 'ok'}">${escHtml(r.badge)}</span></td>
        <td>${escHtml(r.note)}</td>
      </tr>
    `).join('');

    const checksHtml = (rpt.actionChecklist || []).map((c) => `
      <div class="ib-check-item">
        <div>
          <span class="ib-sev is-${escHtml(String(c.severity || 'p2').toLowerCase())}">${escHtml(c.severity)}</span>
          <span class="ib-line-tag">${escHtml(c.line)}</span>
          <span style="margin-left:6px">${escHtml(c.action)}</span>
        </div>
        <a class="ib-nav-link" href="${escHtml(withShare(c.navHref))}">前往 →</a>
      </div>
    `).join('');

    return `
      <div class="ib-verdict-banner is-${escHtml(data.summary?.qqqStatus || 'warn')}">
        <div>
          <div class="ib-verdict-title">报表大脑 · ${escHtml(rpt.day)} 全站投研决策总报</div>
          <div class="ib-verdict-sub">QQQ：${escHtml(rpt.headline)} ｜ 三 ETF：${escHtml(rpt.etfHeadline)} ｜ 共识 多${escHtml(rpt.consensus?.bullish)}/中${escHtml(rpt.consensus?.neutral)}/空${escHtml(rpt.consensus?.bearish)}</div>
        </div>
        <div class="ib-btns">
          <button type="button" class="ib-btn is-primary" data-ib-copy-md>📋 复制 Markdown 研报</button>
          <button type="button" class="ib-btn" data-ib-push-wecom>📨 推送企业微信</button>
        </div>
      </div>
      ${toastMsg ? `<div class="ib-toast">${escHtml(toastMsg)}</div>` : ''}
      <div class="ib-report-grid">
        <div class="ib-rpt-card">
          <div class="ib-verdict-title">五维风险雷达总表（撤退总分 ${escHtml(rpt.retreatScore ?? '--')}/100）</div>
          <div class="ib-table-wrap">
            <table class="ib-table">
              <thead><tr><th>维度</th><th>风险分</th><th>实时状态</th><th>研判说明</th></tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
        <div class="ib-rpt-card">
          <div class="ib-verdict-title">今日操盘纪律清单（大盘预警 P0:${escHtml(rpt.alertCounts?.p0 || 0)} · P1:${escHtml(rpt.alertCounts?.p1 || 0)}）</div>
          <div class="ib-checklist">${checksHtml}</div>
        </div>
      </div>
    `;
  }

  window.BrainReport = { renderReportBrain };
})();
