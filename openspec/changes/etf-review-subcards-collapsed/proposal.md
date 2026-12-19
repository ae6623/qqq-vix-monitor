# 分标的开盘 / 收盘区间预判并入每日复盘折叠区

- 状态：已实现
- 需求文档：`docs/REQ-2026-12-19-纳指ETF分标的区间预判并入复盘折叠.md`

## 为什么做

2026-12-18 每日复盘默认折叠后，预判大模块内分标的开盘 / 收盘区间预判（`#etfFcGrid`）仍作为独立区块常显，桌面约 172px、手机约 894px，继续拉长首屏；用户要求把它也放进每日复盘折叠区，随详情一起展开/收起。

## 方案

- `public/etf.html` 移除静态 `.etf-sub-block.etf-sub-cards`（含 `#etfFcGrid` 占位）。
- `public/etf.js` `renderForecast` 生成 `subCardsHtml`（`.etf-sub-block.etf-sub-cards.etf-rv-subcards` + `.etf-sub-label` + `#etfFcGrid` + 卡片），注入 `<details class="etf-rv-collapse">` 展开区 `.etf-rv-body` 的复盘卡之后；无复盘数据兜底分支同样包含，保证 `#etfFcGrid` 始终存在；展开态写回沿用已有逻辑。
- `public/etf.css` 新增 `.etf-rv-subcards`：去掉子块底色/边框/圆角，仅保留上虚线分隔与间距。
- 共享组件判断：子卡仅旧默认页一处消费，不新增共享组件；颜色与分隔样式沿用现有变量口径。

## 放弃的方案

| 方案 | 放弃原因 |
|---|---|
| 保留静态 `#etfFcGrid`，用 CSS 按 `details[open]` 显隐 | 需要额外选择器和两个状态分支，不如把 DOM 放进 `<details>` 让浏览器原生裁剪 |
| 给分标的预判单独再做一层 `<details>` | 首屏出现两个折叠条，噪音更大；用户要求并入每日复盘折叠 |
| 删除分标的区间预判 | 信息仍有效，只是默认折叠 |

## 风险与回滚

- 风险：无复盘数据时 `rv.items` 为空走兜底分支，已同样包含子卡，`#etfFcGrid` 不会缺失；已实测两视口折叠/展开正常。
- 回滚：`git revert` 本提交即可恢复独立子块布局。
