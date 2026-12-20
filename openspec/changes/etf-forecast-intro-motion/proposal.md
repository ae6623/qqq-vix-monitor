# 提案：纳指 ETF 预判 V1 折叠 → V2 展开引导动效

- 日期：2026-12-21
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-21-预判V1折叠V2展开动效.md`

## 为什么做

旧页 ① 经典预判模型 V1 固定常显、② 夜盘双擎 V2 默认收起，页面打开时状态切换生硬，没有过渡。用户要求页面打开后先让 V1 缓慢折叠、再缓慢展开 V2，形成清晰的版本切换引导。

## 设计决策

1. **放在共享预判组件内部**：动画与引导状态全部封装在 `public/site-forecast.js`（`animateNodeFold / playNodeIntro`），旧页只需传入 `opts.nodes`；不新增独立脚本，也不在页面写定时器。
2. **用 Web Animations API 而非 CSS keyframes**：折叠/展开需要按当前内容真实高度计算（桌面/手机/历史记录展开状态高度不同），WAAPI 基于实时 `getBoundingClientRect` 动画高度、内边距与透明度，结束后清理内联样式恢复自适应高度。
3. **节点状态沿用 `_sfcOpen`**：动画结束写回 `p1._sfcOpen = false / p2._sfcOpen = true`，15 分钟刷新重建 DOM 后仍保持终态；之后用户手动折叠/展开由既有 `toggle` 监听维护。
4. **只播放一次 + 可访问性**：`introPlayed` / `_sfcIntroDone` 防止重绘重复播放，`_sfcIntroRunning` 防止动画期间刷新重建 DOM；`prefers-reduced-motion: reduce` 直接落到终态。
5. **卡片状态平滑过渡**：`.sfc-node-fold` 的边框/背景/阴影与 summary、编号、提示、箭头增加 0.45s CSS 过渡，配合 `open` 状态切换。

## 放弃的方案

- **用 CSS `@keyframes` 固定高度折叠/展开**：预判表与历史区高度随视口、数据行和 `sfc-history` 展开态变化，固定高度会裁切或留白；放弃。
- **拦截 summary 点击用 JS 手动控制 `open` 做动画**：需要接管键盘/可访问性和所有折叠逻辑，超出本次需求且易与 `toggle` 状态回写冲突；引导动效只在程序化切换时用 WAAPI，用户交互仍走原生 `<details>`；放弃。
- **把 V1 继续保留 `.etp-node-static` 并只做视觉缩放**：静态节点没有闭合态样式与重新打开入口，无法真正「缓慢折叠」；转成标准折叠节点后可自然展开/收起，也保持节点样式统一；放弃。
- **在 `etf.js` 页面层写动画**：会与 `SiteForecast` 内部重绘和 `_sfcOpen` 状态不同步，且主题页不能复用；放弃。

## 风险与回滚

- 风险：动画期间 15 分钟刷新或重绘覆盖 DOM → `_sfcIntroRunning` 跳过重入，下一轮刷新仍从 `_sfcOpen` 重建。
- 风险：老浏览器不支持 WAAPI → `typeof body.animate !== 'function'` 时直接切换 `det.open`，功能不受影响。
- 回滚：`site-forecast.js` 引导函数 + `etf.js` 去掉 `staticOpen` + `etf-peers.css` 过渡 + 规范与文档。
