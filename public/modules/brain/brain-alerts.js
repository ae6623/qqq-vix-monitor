/* 大盘可回溯预警中心渲染器（public/modules/brain/brain-alerts.js）
 * 渲染带可回溯 evidenceChain[]、反向对冲提示与一键跳转/血缘/追问 AI 的大盘实时预警。
 */
(function () {
  'use strict';

  function renderMarketAlerts(host, data) {
    if (!host) return;
    const { escHtml, withShare, jumpToLineageAsset } = window.BrainShared;
    const alerts = Array.isArray(data && data.marketAlerts) ? data.marketAlerts : [];
    if (!alerts.length) {
      host.innerHTML = '<div class="ib-verdict-banner is-ok"><div class="ib-verdict-title">大盘与标的监测平稳：当前未触发 P0/P1 级别大盘预警</div></div>';
      return;
    }

    const circ = (n) => ('①②③④⑤⑥⑦⑧⑨⑩'[Number(n) - 1] || `#${n}`);
    host.innerHTML = `
      <div class="ib-alerts-wrap">
        ${alerts.map((al) => {
          const sevCls = `is-${String(al.severity || 'p2').toLowerCase()}`;
          const lineLabel = al.line === 'qqq' ? 'QQQ 预警链路' : al.line === 'etf' ? '纳指 ETF 预警链路' : '全站宏观共识';
          const stepsHtml = (al.evidenceChain || []).map((ev) => `
            <a class="ib-ev-step is-${escHtml(ev.status || 'ok')}" href="${escHtml(withShare(ev.navHref))}" title="点击直达原 Tab 模块复核">
              <div class="ib-ev-top">
                <span>${escHtml(circ(ev.step))} ${escHtml(ev.stage)}</span>
                <span>${escHtml(ev.contribution || '')}</span>
              </div>
              <div class="ib-ev-metric">${escHtml(ev.metric)}</div>
              <div class="ib-ev-val">${escHtml(ev.value)}</div>
              <div class="ib-node-rule">门禁：${escHtml(ev.rule)} · 点击直达 →</div>
            </a>
          `).join('');

          return `
            <article class="ib-alert-card ${sevCls}">
              <div class="ib-alert-head">
                <div>
                  <div class="ib-alert-pills">
                    <span class="ib-sev ${sevCls}">${escHtml(al.severity)}</span>
                    <span class="ib-line-tag">${escHtml(lineLabel)}</span>
                    <span class="ib-line-tag">大盘实时监测</span>
                  </div>
                  <h3 class="ib-alert-title">${escHtml(al.title)}</h3>
                  <div class="ib-alert-sum">${escHtml(al.summary)}</div>
                </div>
                <div class="ib-btns">
                  <a class="ib-btn is-primary" href="${escHtml(withShare(al.navHref))}">🗺 导航原模块 →</a>
                  ${al.lineageAssetId ? `<button type="button" class="ib-btn" data-ib-lineage="${escHtml(al.lineageAssetId)}">⛓ 定位数据血缘</button>` : ''}
                  <button type="button" class="ib-btn" data-ib-ask="${escHtml(`请结合证据链深度解读：${al.title}`)}">🧠 追问 AI 大脑</button>
                </div>
              </div>

              <div>
                <div class="ib-node-rule" style="margin-bottom:6px">可回溯推导链路（点击任一证据节点直达原 Tab 模块复核）：</div>
                <div class="ib-chain-grid">${stepsHtml}</div>
              </div>

              ${(al.counterEvidence && al.counterEvidence.length) ? `
                <div class="ib-counter-box"><strong>反向对冲/分歧提示：</strong>${escHtml(al.counterEvidence.join('；'))}</div>
              ` : ''}

              <div class="ib-actions-row">
                <div class="ib-action-text"><strong>纪律动作：</strong>${escHtml((al.recommendedActions || []).join('；'))}</div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;

    host.querySelectorAll('[data-ib-lineage]').forEach((btn) => {
      btn.addEventListener('click', () => jumpToLineageAsset(btn.getAttribute('data-ib-lineage')));
    });
    host.querySelectorAll('[data-ib-ask]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.getAttribute('data-ib-ask') || '';
        if (window.SiteAiDrawer && typeof window.SiteAiDrawer.open === 'function') {
          window.SiteAiDrawer.open('ask');
          setTimeout(() => {
            const inp = document.querySelector('#aiDrawerAskInput, [data-ai-ask-input]');
            if (inp) { inp.value = q; inp.focus(); }
          }, 180);
        }
      });
    });
  }

  window.BrainAlerts = { renderMarketAlerts };
})();
