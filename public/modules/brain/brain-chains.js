/* 指标大脑泳道视图渲染器（public/modules/brain/brain-chains.js）
 * 渲染 QQQ 大盘 5 层预警地图与纳指三 ETF 4 层预警地图。
 */
(function () {
  'use strict';

  function renderChainLanes(chain) {
    const { escHtml, withShare, statusLabel } = window.BrainShared;
    if (!chain || !Array.isArray(chain.layers)) return '';
    const cols = chain.layers.length;
    const lanesHtml = chain.layers.map((layer, idx) => `
      <div class="ib-lane">
        <div class="ib-lane-head">
          <span class="ib-lane-title">${escHtml(layer.title)}</span>
          ${idx < cols - 1 ? '<span class="ib-lane-arrow" aria-hidden="true">→</span>' : '<span class="ib-lane-arrow">裁决</span>'}
        </div>
        ${(layer.nodes || []).map((n) => `
          <div class="ib-node is-${escHtml(n.status || 'ok')}">
            <div class="ib-node-top">
              <span class="ib-node-name" title="${escHtml(n.name)}">${escHtml(n.name)}</span>
              <span class="ib-badge is-${escHtml(n.status || 'ok')}">${escHtml(statusLabel(n.status))}</span>
            </div>
            <div class="ib-node-val">${escHtml(n.value)}</div>
            <div class="ib-node-rule">门禁：${escHtml(n.threshold)}</div>
            <div class="ib-node-links">
              <a class="ib-nav-link" href="${escHtml(withShare(n.navHref))}">导航原 Tab →</a>
              ${n.assetId ? `<button type="button" class="ib-trace-btn" data-ib-lineage="${escHtml(n.assetId)}">血缘溯源</button>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    `).join('');

    return `
      <div class="ib-verdict-banner is-${escHtml(chain.status || 'warn')}">
        <div>
          <div class="ib-verdict-title">${escHtml(chain.name)}：${escHtml(chain.verdict)}</div>
          <div class="ib-verdict-sub">纪律建议：${escHtml(chain.advice)}</div>
        </div>
        <span class="ib-badge is-${escHtml(chain.status || 'warn')}">${escHtml(statusLabel(chain.status))}</span>
      </div>
      <div class="ib-lanes" style="--ib-cols:${cols}">
        ${lanesHtml}
      </div>
    `;
  }

  window.BrainChains = { renderChainLanes };
})();
