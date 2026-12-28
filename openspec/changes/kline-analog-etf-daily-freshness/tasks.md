# tasks：相似 K 线 ETF 日线收盘未更新

## 文档与基线
- [x] `git pull --rebase` 同步基线，确认无冲突
- [x] 编写 `docs/REQ-2026-12-28-相似K线ETF日线收盘未更新.md`
- [x] 编写 `openspec/changes/kline-analog-etf-daily-freshness/{proposal,tasks}.md`
- [x] 排查线上/上游/本地数据，确认根因（抓取通道 HTML 未回退、新浪兜底被已有数据跳过、6 小时窗口不看交易日、stale 缓存 30 分钟）

## 实现
- [x] `lib/kline-analog.js` `fetchText()` 改为 curl 优先并拒绝 HTML/空响应，失败再降级 fetch
- [x] 新增 `expectedLatestCnDailyDate()` 与 `deriveEtfAdjust()`，`ensureEtfDailyBars()` 按期望交易日判定新鲜度并在落后时重抓
- [x] 腾讯失败/空行时始终尝试新浪兜底，qfq 历史下仅追加新交易日行，避免覆盖复权历史
- [x] `getEtfAnalog()` / `getKlineAnalog()` 对 `stale:true` 缓存使用 60 秒短 TTL
- [x] `scripts/test-kline-analog.js` 增加交易日与复权口径单测

## 测试与验收
- [x] `node --check`、`node scripts/lint-arch.js`、`node scripts/test-kline-analog.js`、`node scripts/test-component-library.js` 通过
- [x] 本地接口验证 513300 返回 `asOf=2026-12-28`、`spot=2.723`、`stale=false`
- [x] 线上部署后验证 513300/513100/159509 均更新至 2026-12-28 且 QQQ 口径正常
- [x] 实测数据写入 REQ，勾选全部 tasks，proposal/REQ 状态改为已实现

## 文档与发布
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 相似 K 线日线缓存条目
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-28 精简行与 `docs/CHANGELOG.md`
- [x] 语义化 commit、push main
