# 需求记录：修复相似 K 线悬停准星不显示（未定义语义 token）

- 日期：2026-12-27
- 状态：已实现

## 一、用户原始诉求

> 竖线的问题怎么样了

> 你先把.env提交再部署上去不就行了

## 二、问题根因

1. 线上运行的是最新 `main`（`452915d`），`public/kline-analog.js` 与 `public/kline-analog.css` 与本地完全一致。
2. 悬停时 `.ka-cross-x` / `.ka-cross-y` 已从 `display:none` 切到 `display:inline`，但浏览器实测 `getComputedStyle(crossX).stroke === 'none'`、`crossY.stroke === 'none'`，因此横竖准星不可见。原因：SVG 属性写的是 `stroke="var(--c-text-muted)"`，而 `--c-text-muted` 从未在 `public/styles/tokens.css` 或任何主题 CSS 中定义；SVG 属性没有 CSS 的回退值，变量解析失败后 `stroke` 变成 `none`。
3. 同类缺陷：`--c-text-muted` 共 23 处（价格刻度、日期/时间轴标签、颈线、当前价竖线、停牌区底纹等）全部无颜色；`--c-surface-alt` 共 8 处未定义（CSS 中靠回退值幸免）。
4. 五主题页通过 `html[data-pack]` 使用 `--tc-*` 变量，但 `tokens.css` 没有把 `--c-*` 映射到 `--tc-*`，实测 `/etf/editorial`、`/etf/terminal`、`/etf/briefing`、`/etf/tqqq` 的 `--c-text/--c-bg/--c-muted/--c-border/--c-accent` 多为空，导致相似 K 线组件在主题页同样缺少描边/文字色。
5. `.env` 内含 `DEPLOY_TOKEN`、AI Key、企微 Webhook 等明文密钥，`.gitignore` 与 `lib/deploy/package-spec.js` 均明确禁止入库/打包；提交 `.env` 会永久泄漏密钥，且不会进入热更新归档，无法解决线上部署令牌配置问题。

## 三、解决方案

1. `public/kline-analog.js` 与 `public/kline-analog.css`：全部 `--c-text-muted` 改为 canonical `--c-muted`；全部 `--c-surface-alt` 改为 canonical `--c-surface-2`。
2. `public/styles/tokens.css` 增加五主题页 `html[data-pack]` 映射：`--c-bg/--c-surface/--c-surface-2/--c-surface-elev/--c-text/--c-muted/--c-muted-2/--c-border/--c-border-strong/--c-accent/--c-up/--c-down/--c-warn/--c-chart-grid/--c-chart-axis/--c-tooltip-bg` 指向既有 `--tc-*` 主题变量，不重复定义色值。
3. `openspec/specs/visual-design/spec.md` 沉淀约束：禁止引用未在 `tokens.css` 定义的 `--c-*`；SVG 属性使用语义 token 必须能解析；主题页语义 token 由 `html[data-pack]` 统一桥接。
4. `.env` 保持不入库；线上部署需在托管平台环境变量或设置面板配置 `DEPLOY_TOKEN`，本机 `.env` 仅用于本机发布脚本读取。

## 四、验收结果

- 静态检查：`grep` 确认 `--c-text-muted` / `--c-surface-alt` 在 `public/` 中 0 残留；`--c-*` 使用集合全部在 `tokens.css` 有定义。
- 架构门禁：`node scripts/lint-arch.js` OK（escDefs=1/1 important=487/487 hardcodedHex=2073/2073）。
- 离线单测：`scripts/test-component-library.js` 10/10、`scripts/test-kline-analog.js` 12/12。
- 接口冒烟：`/api/health` 200。
- 浏览器实测（Playwright + Chrome，headless）：
  - 桌面 1440×900 `/etf?theme=default` 展开 15m 预测 K 图悬停：`crossX/crossY stroke=rgb(138,153,181)`、`display=inline`、tooltip 可见，`overflow=0`、`errs=0`。
  - `/m5` 展开折叠区悬停：`stroke=rgb(148,163,184)`、tooltip 可见、`overflow=0`、`errs=0`。
  - 五主题页 `/etf/editorial`、`/etf/terminal`、`/etf/briefing`、`/etf/tqqq`、`/etf/cyberhud` 展开折叠区并稳定滚动后悬停：各页准星 `stroke` 分别取到 `rgb(85,89,99)`、`rgb(139,147,161)`、`rgb(71,84,103)`、`rgb(76,85,76)`、`rgb(148,163,184)`，tooltip 均可见、`overflow=0`、`errs=0`。
  - 移动端 390×844 `/etf?theme=default` 悬停：`stroke=rgb(138,153,181)`、tooltip 可见、`overflow=0`、`errs=0`。
- 未运行全量 `scripts/verify-ui.js`。
