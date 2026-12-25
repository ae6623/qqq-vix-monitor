'use strict';

/* 离线单测：全站通用 UI 复合原语组件（UiPrimitives） */
const assert = require('assert');
const ui = require('../public/core/ui-primitives');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

test('stateBox 支持 loading / empty / error 与 XSS 转义', () => {
  const ld = ui.stateBox('loading', '正在拉取 <QQQ>');
  assert.ok(ld.includes('is-loading') && ld.includes('uip-spin') && ld.includes('&lt;QQQ&gt;'));
  const er = ui.stateBox('error', '上游超时', { retryAttr: 'data-retry="1"', retryLabel: '重试' });
  assert.ok(er.includes('role="alert"') && er.includes('data-retry="1"') && er.includes('重试'));
});

test('pillGroup 渲染激活态与计数徽标', () => {
  const html = ui.pillGroup([
    { id: 'all', label: '全部', count: 16 },
    { id: 'buy', label: '买点', count: 3 },
  ], 'buy', { label: '筛选', attr: 'data-f' });
  assert.ok(html.includes('data-f="buy" aria-pressed="true"') && html.includes('(16)'));
});

test('kpiStrip 渲染涨红跌绿语义色', () => {
  const html = ui.kpiStrip([
    { label: 'QQQ', value: '+1.52%', tone: 'up', sub: '收盘' },
    { label: 'VIX', value: '-4.2%', tone: 'down' },
  ]);
  assert.ok(html.includes('uip-kpi is-up') && html.includes('uip-kpi is-down'));
});

test('termTip 渲染虚线悬浮提示并转义属性', () => {
  const html = ui.termTip('基差交易', '现货做多 + 期货做空 "Basis"');
  assert.ok(html.includes('class="uip-term"') && html.includes('&quot;Basis&quot;'));
});

console.log(`\nUiPrimitives tests: ${passed}/${passed} passed`);
