'use strict';

// 中国 A 股（上交所 / 深交所）2024–2027 法定节假日休市表（仅列周一至周五休市日；周末 A 股恒休市，即使国务院调休补班亦不开市）
const CN_HOLIDAY_LIST = [
  // 2024
  '2024-01-01',
  '2024-02-09', '2024-02-12', '2024-02-13', '2024-02-14', '2024-02-15', '2024-02-16',
  '2024-04-04', '2024-04-05',
  '2024-05-01', '2024-05-02', '2024-05-03',
  '2024-06-10',
  '2024-09-16', '2024-09-17',
  '2024-10-01', '2024-10-02', '2024-10-03', '2024-10-04', '2024-10-07',
  // 2025
  '2025-01-01',
  '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31', '2025-02-03', '2025-02-04',
  '2025-04-04',
  '2025-05-01', '2025-05-02', '2025-05-05',
  '2025-05-30', '2025-06-02',
  '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-06', '2025-10-07', '2025-10-08',
  // 2026
  '2026-01-01', '2026-01-02',
  '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-23',
  '2026-04-06',
  '2026-05-01', '2026-05-04', '2026-05-05',
  '2026-06-19',
  '2026-09-25',
  '2026-10-01', '2026-10-02', '2026-10-05', '2026-10-06', '2026-10-07',
  // 2027
  '2027-01-01',
  '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12',
  '2027-04-05',
  '2027-05-03', '2027-05-04', '2027-05-05',
  '2027-06-09',
  '2027-09-15',
  '2027-10-01', '2027-10-04', '2027-10-05', '2027-10-06', '2027-10-07',
];

const CN_HOLIDAYS = new Set(CN_HOLIDAY_LIST);

function parseYmdUtc(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) return null;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function formatYmdUtc(dt) {
  return dt.toISOString().slice(0, 10);
}

function isCnTradingDay(dateStr) {
  const dt = parseYmdUtc(dateStr);
  if (!dt) return false;
  const dow = dt.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !CN_HOLIDAYS.has(formatYmdUtc(dt));
}

function nextCnTradingDates(lastDateStr, count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!n) return [];
  const dt = parseYmdUtc(lastDateStr);
  if (!dt) {
    return Array.from({ length: n }, (_, k) => `T+${k + 1}`);
  }
  const out = [];
  let guard = 0;
  while (out.length < n && guard < n * 10 + 60) {
    guard++;
    dt.setUTCDate(dt.getUTCDate() + 1);
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const ymd = formatYmdUtc(dt);
    if (CN_HOLIDAYS.has(ymd)) continue;
    out.push(ymd);
  }
  return out;
}

function prevCnTradingDate(dateStr) {
  const dt = parseYmdUtc(dateStr);
  if (!dt) return null;
  let guard = 0;
  while (guard < 60) {
    guard++;
    dt.setUTCDate(dt.getUTCDate() - 1);
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const ymd = formatYmdUtc(dt);
    if (CN_HOLIDAYS.has(ymd)) continue;
    return ymd;
  }
  return null;
}

function tradingDayGap(fromDateStr, toDateStr) {
  const a = parseYmdUtc(fromDateStr);
  const b = parseYmdUtc(toDateStr);
  if (!a || !b) return null;
  if (a.getTime() === b.getTime()) return 0;
  const sign = b.getTime() > a.getTime() ? 1 : -1;
  const cur = new Date(Math.min(a.getTime(), b.getTime()));
  const endMs = Math.max(a.getTime(), b.getTime());
  let days = 0;
  let guard = 0;
  while (cur.getTime() < endMs && guard < 4000) {
    guard++;
    cur.setUTCDate(cur.getUTCDate() + 1);
    const dow = cur.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    if (!CN_HOLIDAYS.has(formatYmdUtc(cur))) days++;
  }
  return sign * days;
}

module.exports = {
  CN_HOLIDAY_LIST,
  CN_HOLIDAYS,
  isCnTradingDay,
  prevCnTradingDate,
  nextCnTradingDates,
  tradingDayGap,
};
