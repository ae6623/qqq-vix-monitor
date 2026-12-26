'use strict';

// 实时 IOPV 可接受的来源：东财主源与腾讯行情兜底；官方净值回退（nav_fallback）/缺失不算实时 IOPV。
const LIVE_IOPV_SOURCES = new Set(['eastmoney', 'tencent']);

function isLiveIopvSource(source) {
  return LIVE_IOPV_SOURCES.has(String(source || ''));
}

module.exports = { LIVE_IOPV_SOURCES, isLiveIopvSource };
