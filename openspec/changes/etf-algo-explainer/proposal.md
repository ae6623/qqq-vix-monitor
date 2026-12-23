# 变更提案：纳指 ETF 底部 V1 / V2 实时预判算法说明

- change-id：`etf-algo-explainer`
- 日期：2026-12-23
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-23-纳指ETF底部V1V2实时预判算法说明.md`

## 一、为什么做

旧页 `/etf` 的 V1/V2 实时预判算法缺少集中说明，用户需要滚到底部、在数据质量提示正上方看到算法解释与昨日整点真实数据举例。本次仅新增只读展示，不改变任何预判计算与接口。

## 二、设计决策

- 只在旧页 `/etf` 的 `#etfQualityBanner` 正上方新增 `#etfAlgoDoc`；不放入五主题页。
- 渲染逻辑放在共享组件 `site-forecast.js`（新增 `SiteForecast.renderAlgoDoc`），样式放共享 `site-forecast.css` 并复用 `--sfc-*` token；仅旧页调用，主题页不挂载，避免重复实现。
- 示例数据动态读取 `forecast.liveHistory` / `forecastV2.liveHistory`，只展示已采集的整点槽位，缺失时点显示 `—`、不补造；昨日日期以历史对象 `tradeDate` 为准。
- `etf.js` 在移动 `#etfQualityBanner` 到 `main` 末尾后，把 `#etfAlgoDoc` 插到其正前方，保证无论口径说明何时注入，算法说明始终紧贴数据质量提示上方。

## 三、放弃的方案

1. **只写进 `nav.js` 的 `PAGE_GLOSSARY`**：放弃。该模块位于 `main` 末尾且被质量提示移动影响，无法固定在 `#etfQualityBanner` 正上方，也容纳不下逐时点示例表。
2. **五个主题页一起加**：放弃。用户明确限定只放在纳指 ETF 底部数据质量提示之上。
3. **写静态示例数字**：放弃。静态数字会随交易日过期；改为从 `/api/etf` 的 `liveHistory` 动态渲染。
4. **在 `etf.html` 写死算法说明 HTML**：放弃。V1/V2 算法和示例数据强依赖接口字段，硬编码会与共享预判组件漂移；放共享组件单一来源。

## 四、风险与回滚

- 风险：`etf.js` 中调整 `#etfAlgoDoc` 位置可能影响 `#globalGlossary` 顺序。缓解：只在 `#etfQualityBanner` 正前插入算法说明，口径说明仍在其上方。
- 风险：历史数据为空或只有半点槽位时示例为空。缓解：整点过滤后为空时展示明确提示文案，不影响主预判面板。
- 回滚：删除 `#etfAlgoDoc` 节点与 `renderAlgoDoc` 调用/样式即可，纯展示改动，无运行时副作用。

## 五、验收

- 双视口（1440×900 / 390×844）打开 `/etf`：0 console error / 0 pageerror、无横向溢出；`#etfAlgoDoc` 紧邻 `#etfQualityBanner` 上方；页面示例数字与 `/api/etf` 的 2026-12-22 整点快照逐项一致。
