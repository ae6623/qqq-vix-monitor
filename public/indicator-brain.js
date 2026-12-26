/* 共享组件：AI-Native 指标大脑活地图、大盘可回溯预警中心与报表大脑（SiteIndicatorBrain）
 * 消费 GET /api/ai/brain/overview 与 POST /api/ai/brain/report/push
 */
(function () {
  'use strict';

  const escHtml = (s) => (window.App && window.App.dom ? window.App.dom.esc(s) : String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;'));

  function withShare(href) {
    if (!href) return '#';
    if (window.SiteQuery && typeof window.SiteQuery.append === 'function') {
      return window.SiteQuery.append(href);
    }
    return href;
  }

  function statusLabel(st) {
    if (st === 'hit') return '警戒/触发';
    if (st === 'warn') return '临界观察';
    if (st === 'missing') return '数据欠缺';
    return '正常安全';
  }

  function jumpToLineageAsset(assetId) {
    if (!assetId) return;
    const sec = document.getElementById('facLineageSection');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      const node = document.querySelector(`#facLineageBody [data-dlg-node="${assetId}"]`);
      if (node) node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }, 350);
  }

  function renderChainLanes(chain) {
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

  function renderReportBrain(data, toastMsg) {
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

  function renderMarketAlerts(host, data) {
    if (!host) return;
    const alerts = Array.isArray(data && data.marketAlerts) ? data.marketAlerts : [];
    if (!alerts.length) {
      host.innerHTML = '<div class="ib-verdict-banner is-ok"><div class="ib-verdict-title">大盘与标的监测平稳：当前未触发 P0/P1 级别大盘预警</div></div>';
      return;
    }

    host.innerHTML = `
      <div class="ib-alerts-wrap">
        ${alerts.map((al) => {
          const sevCls = `is-${String(al.severity || 'p2').toLowerCase()}`;
          const lineLabel = al.line === 'qqq' ? 'QQQ 预警链路' : al.line === 'etf' ? '纳指 ETF 预警链路' : '全站宏观共识';
          const circ = (n) => ('①②③④⑤⑥⑦⑧⑨⑩'[Number(n) - 1] || `#${n}`);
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

  let state = { data: null, activeTab: 'qqq', toast: '', mapHost: null, alertsHost: null };

  function paint() {
    if (!state.data) return;
    const host = state.mapHost;
    if (host) {
      const sum = state.data.summary || {};
      const bodyHtml = state.activeTab === 'qqq'
        ? renderChainLanes(state.data.qqqChain)
        : state.activeTab === 'etf'
          ? renderChainLanes(state.data.etfChain)
          : renderReportBrain(state.data, state.toast);

      host.innerHTML = `
        <div class="ib-root">
          <div class="ib-bar">
            <div class="ib-tabs" role="tablist">
              <button type="button" class="ib-tab${state.activeTab === 'qqq' ? ' is-active' : ''}" data-ib-tab="qqq">🧭 QQQ 大盘 5 层预警地图</button>
              <button type="button" class="ib-tab${state.activeTab === 'etf' ? ' is-active' : ''}" data-ib-tab="etf">📈 纳指三 ETF 4 层预警地图</button>
              <button type="button" class="ib-tab${state.activeTab === 'report' ? ' is-active' : ''}" data-ib-tab="report">📊 报表大脑 · 今日投研总报</button>
            </div>
            <div class="ib-btns">
              <span class="ib-line-tag">撤退雷达 ${escHtml(sum.retreatScore ?? '--')}/100</span>
              <span class="ib-line-tag">大盘预警 P0:${escHtml(sum.p0Alerts || 0)} · P1:${escHtml(sum.p1Alerts || 0)}</span>
            </div>
          </div>
          ${bodyHtml}
        </div>
      `;

      host.querySelectorAll('[data-ib-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.activeTab = btn.getAttribute('data-ib-tab') || 'qqq';
          state.toast = '';
          paint();
        });
      });
      host.querySelectorAll('[data-ib-lineage]').forEach((btn) => {
        btn.addEventListener('click', () => jumpToLineageAsset(btn.getAttribute('data-ib-lineage')));
      });
      const copyBtn = host.querySelector('[data-ib-copy-md]');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(state.data.executiveReport?.markdown || '');
            state.toast = '已复制 Markdown 投研总报到剪贴板！';
          } catch {
            state.toast = '浏览器限制剪贴板写入，可通过 GET /api/ai/brain/report 获取 Markdown。';
          }
          paint();
        });
      }
      const pushBtn = host.querySelector('[data-ib-push-wecom]');
      if (pushBtn) {
        pushBtn.addEventListener('click', async () => {
          pushBtn.disabled = true;
          try {
            const res = await fetch('/api/ai/brain/report/push', { method: 'POST' });
            const j = await res.json();
            state.toast = j.ok ? '已成功推送至企业微信群！' : `推送未发送：${j.pushRes?.reason || j.error || '请先在 AI 哨兵配置企微 Webhook'}`;
          } catch (e) {
            state.toast = `推送异常：${e.message}`;
          }
          paint();
        });
      }
    }

    if (state.alertsHost) {
      renderMarketAlerts(state.alertsHost, state.data);
    }
  }

  async function refresh() {
    try {
      const res = await fetch('/api/ai/brain/overview', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.data = await res.json();
      paint();
    } catch (e) {
      if (state.mapHost) {
        state.mapHost.innerHTML = `<div class="ib-verdict-sub">指标大脑加载失败：${escHtml(e.message)}</div>`;
      }
    }
  }

  function mount({ mapHost, alertsHost }) {
    state.mapHost = mapHost || null;
    state.alertsHost = alertsHost || null;
    refresh();
  }

  window.SiteIndicatorBrain = { mount, refresh };
})();
