# 配对卡趋势换行与红绿配色（etf-pair-trend-colors）

- 状态：已实现

## 背景

配对卡「下一次相遇预测（OU）」与「相遇后趋势」的值列在左右两列布局下全部挤在右侧；趋势段整段同一色，无法一眼区分上行/下行（+/-）与红涨绿跌。

## 改动

- `public/etf-peers.js`：
  - `fitSeriesTrend` 返回预期幅度语义 tone（`expectedTone`：正 `up` / 负 `down` / 平 `flat`）。
  - `analyzePair` 额外返回结构化 `postTrend`：相对趋势文字、相对幅度与 tone，A/B 名称、方向、方向标签、预期幅度与 tone。
  - 配对卡「下一次相遇预测（OU）」拆为 ETA 行 + 概率行（`forecast-line` / `forecast-metric`）；「相遇后趋势」拆为相对趋势行 + A 行 + B 行（`trend-line`，方向与幅度带 `tone-up/tone-down/tone-flat`）；两行容器加 `stacked`。
- `public/etf-peers.css`：新增 `.etp-project-pair-row.stacked` 纵向布局、`.forecast-line/.forecast-metric`、`.trend-line`、`.tone-up/.tone-down/.tone-flat` 语义色（复用 `--etp-up` / `--etp-down` / `--etp-muted`），移除整段单色覆盖。
- `scripts/verify-ui.js`：断言每张配对卡两行 stacked、预测行 ≥1 个 `forecast-line`、趋势行 ≥3 个 `trend-line` 且含 tone 类。
- 规范同步：`etf-themed/spec.md`、`testing/spec.md`。

## 放弃的方案

1. **只改 CSS 强制每个字换行**：文本仍是一整串，日期/概率/各标的趋势没有语义分行，可读性不足；采用结构化 DOM 分行。
2. **纯靠正则给整段字符串上色**：需要在 HTML 字符串里重新解析名称/数值，脆弱且与 `analyzePair` 数据脱节；改为由 `analyzePair` 输出结构化字段，渲染层只负责转义和套 class。
3. **使用独立新色值**：违反 token 单一来源与红涨绿跌规范；直接复用 `--etp-up`（红）/`--etp-down`（绿）/`--etp-muted`，五主题自动适配。
4. **所有行都改成上下布局**：其余短字段（当前差距/追平估算/概率）左右两列已清晰，只对长文本两行改 stacked，避免卡片变长。

## 风险与回滚

- 风险：仅影响配对卡两行的 DOM 结构与 class；`postTrendText` 保留用于图表标记 tooltip，保持兼容。
- 回滚：还原 `render` 中两行 HTML、删除 `postTrend` 字段与新增 CSS 规则即可。

## 验收

见 REQ 文档第四节；`node scripts/verify-ui.js` 全矩阵 32/32 通过，桌面/手机实测颜色与换行。
