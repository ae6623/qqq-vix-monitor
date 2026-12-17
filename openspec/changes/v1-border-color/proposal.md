# V1 区块边框统一灰色与单一 token 重构

- 状态：已实现
- 日期：2026-12-18

## 为什么做

用户反馈 V1 研究年鉴主题区块间黑线太丑，先试蓝线被否，明确要求上下左右边框统一改成图2 的灰色；同时指出边框色硬编码散落在几十条规则里，改一个颜色要改很多行，要求收敛成一处可改的 token。

## 设计决策

- 在 `public/site-header.css` 定义唯一 token `html[data-theme="editorial"] { --v1-border: #8b92a0; }`（全部 16 页都加载该文件，旧页与主题页共用）。
- `themes.css` V1 区块的 `--line/--line-strong` 与所有中性边框（卡片上下 2px/3px 主线、`.card-head`、`th`、`.level-row.head`、结论卡/`.pulse` 顶线、页脚顶线、内部结构、表格、弹层等）改为 `var(--v1-border, #8b92a0)`；`site-header.css` V1 顶栏/第二行/控件边框同步；五主题页相关 token（`theme-chrome.css`、`etf-forecast.css`、`etf-peers.css`、`v1-editorial.html`）全部引用同一变量。
- 保留语义色：`action-box` 左侧红条与 `.ui-verdict-summary` 左侧蓝条不属于中性边框，不改色。
- 颜色统一用 `#8b92a0`（图2 灰框同色），不再区分上下深灰主线与内部灰框，层级通过线宽（2px/3px vs 1px）维持。

## 放弃的方案

- 继续在 `themes.css` 每条规则硬编码颜色（包括 `#1a1a1a` 黑线、`#4b5563` 深灰、`#4758e0` 蓝线）：前两者分别被反馈太丑/仍像黑线，蓝色被用户明确否定，且硬编码导致每次改色都要全量替换。
- 为 V1 主题页单独再写一套色值：会与旧页漂移；改为主题页 token 引用同一 `--v1-border`。
- 减弱线宽或删除分隔线：用户要求的是换颜色，不是取消区块分隔。

## 风险与回滚

- 风险：低。仅颜色与变量引用变化；`--v1-border` 缺失时有 `#8b92a0` 兜底。
- 回滚：还原 `public/themes.css`、`public/site-header.css`、`public/etf-themed/{theme-chrome.css,etf-forecast.css,v1-editorial.html}`、`public/etf-peers.css` 本次提交。
