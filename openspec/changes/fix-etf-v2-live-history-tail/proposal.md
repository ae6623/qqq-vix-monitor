# Proposal：纳指 ETF V2 实时预判历史补齐收盘尾段

- change-id：`fix-etf-v2-live-history-tail`
- 日期：2026-12-25
- 状态：已实现

## 为什么做

用户反馈 `/etf` 的 V2 实时预判历史缺少后半截，而 V1 有完整的 15:00 预测点与「收盘」虚线尾段（菱形收盘点 + 右侧收盘价标签）。排查确认 V1/V2 共用前端图表，但：

- 后端 V2 的 15:00 历史槽缺少 V1 已有的日快照兜底，且 V2 `legacy-slot` 补全顺序先于直接采集；
- 前端实际收盘价按版本各自从本版本 `live.items[].anchor === 'close'` 解析，V2 锚点缺失时不会复用 V1 已确认的实际收盘价。

## 设计决策

1. **后端抽共享 helper** `pickPreCloseHistoryLive`：把「缓存非 post 实时预判 → 已采集 10:00–14:30 槽位倒序 → 当日 `late/pm/mid/open/pre/night` 快照」收敛为单一实现，V1/V2 的 15:00 分支共同调用，杜绝两套回退链继续漂移。
2. **对齐 V2 采集顺序**：V2 改为先直接采集 / 生成 15:00 槽，再用 `etf-forecast-snapshots-v2` 补齐缺失槽位（`source: 'legacy-slot'`），与 V1 一致；仍遵守不推算、不补造、已有槽位不覆盖。
3. **前端共享实际收盘价**：实际收盘价是版本无关事实。抽取 `liveCloseByCode` / `histCloseByCode`，`renderPanel` 接收 `peerFc`，按标的合并优先级为「本版本 live close → 另一版本同日非回退 live close（`snapshot.tradeDate` 匹配）→ `etfs[].hist` 当日行」，逐标的补齐缺失项；回退上一交易日时禁止使用当日 live close。
4. **不改历史图表组件结构**：仍复用唯一 `buildHistoryChart` 与共享 `ChartZoom`，不新增第二套图表或主题特判；不补造缺失预测点。

## 放弃的方案

- **放弃在 V2 历史中直接复制 V1 的 15:00 预判数值**：V1/V2 模型口径不同，复制会把 V1 预测伪装成 V2 预测，违背双版本独立记录的历史事实；V2 只应对自己的 15:00 槽做真实来源兜底。
- **放弃前端用 `etfs[].price/chgPct` 收盘后强当日线收盘**：盘中或数据滞后时 `price/chgPct` 可能是实时价而非收盘价，会把非收盘价画成「收盘」尾段；仅接受 `anchor === 'close'` 与 `etfs[].hist` 当日行。
- **放弃让 V2 图表在无实际收盘数据时伪造尾段**：无真实收盘锚点与日线行时保持原行为（不追加「收盘」槽），避免误导。
- **放弃逐页/逐主题打补丁**：旧页与五主题页均共用 `public/site-forecast.js`，只改共享组件与后端 `lib/etf.js`，不新增页面特判。

## 风险与回滚

- 风险：后端 helper 顺序合并后，若 `prevCache` 中已是 `post` 会继续回退到已采集槽位 / 日快照，不会把实际收盘当预测；前端 peer 收盘价仅在同一 `histDate`、非回退且对方 `snapshot.tradeDate` 匹配时复用，避免跨日污染。
- 回滚：恢复 `lib/etf.js` V2 15:00 分支与 `legacy-slot` 位置，移除 `public/site-forecast.js` 的 `peerFc` 与 `liveCloseByCode`/`histCloseByCode` 共享逻辑即可。

## 验收

- `/api/health` 200，`/api/etf` V1/V2 `liveHistory.hours` 均为 11 槽；本地实测 V1/V2 均 `hours=11`、`items=7`（含 `15`）且收盘锚点一致。
- Playwright 真实页面（7/11）+ 全 11 槽夹具（11/11）：V1/V2 均渲染 15:00 与「收盘」尾段（虚线 `.sfc-chart-close-line`×3、菱形 `.sfc-chart-close-dot`×3、桌面右侧标签 `.sfc-chart-close-label`×3），夹具下 V2 历史 summary 显示 `已记录 11/11`。
- 合成 V2 无 `anchor=close`、V1 有 `anchor=close` 且无当日 hist 行的场景：V2 仍显示 3 组收盘线/点/桌面标签（验证共享收盘价修复）。
- 桌面 1440×900 与手机 390×844：0 console error / 0 pageerror / 0 失败请求、`scrollWidth-clientWidth=0`；展开/收起、悬停 tooltip 与缩放/重置（`×1 → ×1.5 → ×1`）实测正常。
- 旧页与五主题页（cyberhud / paper / terminal / aurora / minimal）V2 历史均含 15:00 与「收盘」尾段（11/11、33 点、3 组收盘线/点/标签），0 error/0 溢出；未运行全量 `scripts/verify-ui.js`。
