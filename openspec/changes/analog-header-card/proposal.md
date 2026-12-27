# OpenSpec Proposal: `analog-header-card`

- 状态：已实现
- 日期：2026-12-27
- 关联需求：`docs/REQ-2026-12-27-相似K线头部状态卡重做.md`

## 背景与问题

相似 K 线组件顶部当前由 `.ka-head`（标题/副行/控件同排）+ `.ka-verdict-bar`（胶囊/置信度/概率条/长摘要）+ `.ka-meta-strip`（4 张指标卡）+ `.ka-alert-bar` + `.ka-legend-row` 组成。信息总量多、容器层级多、控件与标题混排，用户认为与改动前无差别、仍显杂乱，并提出改为「超级趋势」状态卡（图 1）的简洁样式：单卡片、左侧色条、标题/说明、右上实心胶囊、少量标签-数值行。

## 方案

1. 顶部改为单一 `.ka-hero` 状态卡：
   - 标题行：`名称 · 周期 · 形态` + 副行 `状态 · 日期区间`；右上角实心方向胶囊。
   - 元信息行：现价、体制、口径、溢价；数值加粗等宽。
   - 3 行键值：红绿概率（带双向概率条）、中枢/区间、历史样本/上涨概率（vs 基准/超额）。
   - 脚注行：下一日方向幅度、置信度、Walk-Forward 摘要。
2. 控件组移出标题行，独立 `.ka-controls` 行（位于状态卡/警告条下方），移动端横向滚动。
3. 删除重复摘要与旧的 verdict/meta-card 结构，警告条与图例保留为轻量辅助行。
4. 15m 预测 K 图头部使用同一 `.ka-hero` 结构与样式。
5. 修改文件：`public/kline-analog.js`、`public/kline-analog.css`、`openspec/specs/components/spec.md`、`openspec/specs/visual-design/spec.md`、`README.md`、`AGENTS.md`、`docs/CHANGELOG.md`、新增 `docs/REQ-*.md` 与本 change 文档。
6. 不改动数据接口、缩放/时间轴/悬停逻辑、移动端 `--ka-bleed-x` 加宽规则。

## 放弃的方案

1. **在现有 `.ka-verdict-bar` / `.ka-meta-strip` 上继续调间距和配色**：用户已明确表示看不出变化，问题在信息架构而非细节样式，继续微调无法解决。
2. **直接内嵌复用 `qqq-top3-strategy` 的 `.q3s-card` 组件**：该组件与本组件分属不同数据域且依赖 `--q3s-*` 私有 token，跨组件复用需要改公共契约，收益低于在 `kline-analog` 内用全站语义 token 实现同构状态卡。
3. **把指标全部折叠进 `details`**：核心结论（概率/中枢/样本）是用户首屏要看的，折叠会增加一次点击；采用 3 行键值而非折叠。
4. **取消控件或改为下拉框**：周期/窗口/推演是高频切换项，下拉框增加交互成本且会改变既有事件绑定；仅将其移出标题行。
5. **保留长摘要段落**：摘要与概率/中枢/样本数值完全重复，删除以降低密度，完整说明仍可在形态图解与脚注查看。

## 风险与回滚

- 风险：CSS 旧类名（`.ka-verdict-bar`、`.ka-meta-strip` 等）若在别处被引用会丢样式。已 grep 全仓库确认仅 `public/kline-analog.js` 使用。
- 风险：双栏 `.ka-pane-top` 的 `min-height: 156px` 是旧布局常量，需要随新卡片调整，避免空白或左右错位。
- 回滚：改动集中在 `public/kline-analog.{js,css}` 与文档/规范，可单独 revert；服务端零改动。
