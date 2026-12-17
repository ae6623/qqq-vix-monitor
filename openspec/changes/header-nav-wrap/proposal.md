# proposal：header-nav-wrap（顶部导航与页内锚点窄屏换行）

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-17-顶部导航换行.md`

## 为什么做

用户反馈纳指 ETF 及其他 Tab 顶部导航在窗口变窄时样式错乱、Tab 被裁切，需要换行而不是横向裁掉。旧页 `.top-nav`/`.ticker-nav` 与主题页 `.tc-nav`/`.tc-subnav` 均为单行 flex + `overflow-x: auto`，11 个 Tab 放不下时右侧内容不可见；v4 主题激活 Tab 的边框/阴影还会引起切换时高度跳动。

## 设计决策

1. **允许 flex 换行而非横向滚动**：`.top-nav` / `.ticker-nav` / `.tc-nav` / `.tc-subnav` 全部加 `flex-wrap: wrap`，移除 `overflow-x: auto` 裁切；Tab 自身 `flex: none; white-space: nowrap`，只在 Tab 之间换行，不拆字。
2. **移动端保持「导航在上、行情在下」**：≤768px `.ticker` 仍纵向排布，导航独占整宽并换行铺开；行情条保持横向滚动，不挤压 Tab。
3. **v4 激活态不跳行**：非激活态 Tab 也保留 `1.5px transparent` 边框与一致 padding，激活只改边框色/阴影。
4. **锚点偏移自适应**：沿用 `theme-chrome.js` 的 `ResizeObserver` → `--tc-h` 同步，导航换行后页面内锚点滚动留白自动加大，不需硬编码高度。

## 放弃的方案

- **保留单行横向滚动 + 渐隐遮罩**：旧 CSS 已有 `.can-scroll-left/right` 遮罩，但用户明确要求「需要换行」，且裁切/隐藏让用户看不到全部 Tab，手机和中等宽度桌面都不直观。
- **缩小字号强行塞进单行**：11 个 Tab 在 900px 以下字号需压到 9px 以下，浅色主题下对比度与可点击面积都不达标。
- **只改主题页不改旧页**：用户明确提到「纳指etf 和 其他tab」，旧页（`/leading` 等）同样存在裁切，需同步处理。

## 风险

- 顶部导航换行后壳层高度增加（手机主题页约 230px），首屏内容下移；已通过 `--tc-h` 同步锚点偏移，截图确认布局正常。
- 主题页 `.tc-inner` 在旧宽度下可能三行；仅影响视觉密度，不影响交互与溢出。

## 回滚

撤销 `public/styles.css`、`public/components.css`、`public/vol.css`、`public/etf-themed/theme-chrome.css` 四处换行相关改动即可恢复原单行布局。
