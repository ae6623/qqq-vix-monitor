# 提案：Tab 切换抖动修复（壳层就绪门）

- 日期：2026-12-21
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-21-Tab切换抖动修复.md`

## 为什么做

切换 Tab 时页面出现“一瞬间没样式、整体偏左再拉回”的闪烁抖动：旧页顶栏依赖底部 `nav.js` 加 `.site-header` 后才有样式，主题页公共壳层与模块折叠也在首屏后才注入。需要在共享层统一收敛，而不是逐页补丁。

## 设计决策

1. 在共享 `site-header.css` 增加 `html:not(.site-ready) body { visibility: hidden }` 就绪门，并带 3 秒 CSS 动画 failsafe 兜底（脚本异常也能显示）。
2. 在共享 `etf-node.js` 的 `DOMContentLoaded`（底部同步脚本全部执行完毕）统一加 `html.site-ready`，覆盖旧页 `nav.js` + 主题页 `theme-chrome.js` + 模块折叠。
3. 不修改各页 HTML 的结构性顶栏标记，避免 16 页重复补丁。

## 放弃的方案

- **逐页给静态 `<header>` 补 `site-header` class 并预写完整顶栏 DOM**：16 页复制公共模板，违反单一来源且主题页仍需底部 `theme-chrome.js` 注入整段壳层；放弃。
- **把底部脚本全部改 `defer` 或移到 `<head>`**：`nav.js`/`theme-chrome.js`/`etf-peers.js` 依赖页面主体 DOM 存在，移动后需改造全部页面脚本执行时机，风险大；放弃。
- **只对旧页加 gate、不管主题页**：主题页 CLS 更高（1.75），同样会闪；放弃。

## 风险与回滚

- 风险：脚本失败导致页面隐藏 → CSS 3 秒 failsafe 自动显示，仍可看到内容。
- 风险：首屏感知变慢（等待 DOMContentLoaded）→ 仅隐藏到同步脚本执行完，本地/线上均为毫秒级；优于未样式化闪动。
- 回滚：删除 `site-header.css` 就绪门规则与 `etf-node.js` 的 `site-ready` 标记即可。
