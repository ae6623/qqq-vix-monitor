# 引导动效结束后平滑滚动定位到模块 ②

- 状态：已实现
- 日期：2026-12-21
- 关联 REQ：`docs/REQ-2026-12-21-开盘动效后定位模块2.md`

## 为什么做

纳指 ETF 旧页打开后的引导动效（① 折叠 → ② 展开）结束后，页面仍停留在顶部，模块 ② 只露出上半部分，用户需要手动滚动才能查看完整的夜盘双擎预判。希望在动效结束的瞬间用平滑滚动自动把模块 ② 定位到视口顶部。

## 设计决策

1. 定位逻辑放在共享 `public/site-forecast.js` 的 `playNodeIntro()` 结束点（② 展开动画 `done` 回调），不改动 `etf.js` 与页面结构。
2. 新增 `scrollToPanel(el, behavior)` 辅助函数：按 `rect.top + scrollY - stickyHeaderHeight` 计算目标位置，通过 `window.scrollTo({ top, behavior })` 平滑滚动；`behavior='auto'` 用于 reduced-motion 与回退分支。
3. 仅扣除 `position: sticky` 的 `.topbar.site-header` 高度（旧页 cyberhud 主题吸顶），普通相对定位顶栏不扣偏移，避免定位后标题上方出现大片空白。
4. 平滑滚动使用浏览器原生 `behavior:'smooth'`，与全站已有 `scrollIntoView({ behavior:'smooth' })` 约定一致，减少自造动画与布局抖动。
5. 定位在 `_sfcIntroRunning = false` 之后触发，随后 `EtfNode` 联动展开 ③ 不影响 ② 在视口中的位置（③ 位于 ② 下方）。

## 放弃的方案

- **在 `etf.js` 中单独监听并滚动**：只覆盖旧页，且需要重复引入引导完成时机的判断；`site-forecast.js` 已有完整的引导回调，放这里单一来源。
- **使用 `p2.scrollIntoView()`**：缺少 sticky 顶栏偏移控制，cyberhud 主题下 ② 标题会被顶栏遮住；也无法区分 reduced-motion 的瞬时定位。
- **自写 requestAnimationFrame 滚动曲线**：增加维护成本，原生平滑滚动已满足“用动效向上滑动”的观感，并自动尊重系统动效偏好。
- **在引导开始前先滚动**：用户还没看到 ① 折叠与 ② 展开的过程，违背本次动效展示目的。

## 风险

- 用户在引导期间主动滚动时，结束瞬间仍会被自动定位到 ②；这是需求要求的自动行为，后续若需可加“用户交互后不再抢滚动”的开关。
- 极短页面（内容不足一屏）目标位置会被浏览器钳制为最大滚动位置，此时 ② 仍尽量靠上。

## 回滚

删除 `scrollToPanel()` 及 `playNodeIntro()` 中的三处调用即可，无数据结构与样式变更。
