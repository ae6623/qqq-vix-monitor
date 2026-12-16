'use strict';

/** 到下一个对齐到 stepMs 自然刻度的延迟（毫秒） */
function nextAlignedDelay(stepMs, now = Date.now()) {
  const step = Number(stepMs);
  if (!Number.isFinite(step) || step <= 0) throw new Error('stepMs must be positive');
  const next = (Math.floor(now / step) + 1) * step;
  return next - now;
}

/** 按自然刻度递归调度；fn 抛错或 reject 不阻断下一轮 */
function scheduleAligned(fn, stepMs) {
  const timer = setTimeout(() => {
    try {
      Promise.resolve(fn()).catch(() => {});
    } catch { /* ignore */ }
    scheduleAligned(fn, stepMs);
  }, nextAlignedDelay(stepMs));
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

module.exports = { nextAlignedDelay, scheduleAligned };
