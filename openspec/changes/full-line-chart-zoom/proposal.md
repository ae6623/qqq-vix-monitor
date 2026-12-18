# Proposal：全站折线图复用横竖缩放 + 鼠标/手势缩放

- 日期：2026-12-18
- 状态：已实现

## 为什么做

纳指 ETF 预测图验证过的横轴/纵轴缩放（滚轮、拖动、双指捏合、双击重置、工具栏按钮）体验良好，用户要求复用到全站其他所有折线图。当前各图实现分散，只有预测图与 compare 图有纵轴缩放，没有横轴放大/平移。

## 设计决策

- **新增共享组件 `public/chart-zoom.js`（`window.ChartZoom`）**：统一管理每个图表宿主（host）的 `xZoom / xCenter / yZoom` 状态、视窗计算（`view(total, state, minPoints)`）、锚点缩放（`applyX`）、工具栏模板（横轴 − / 重置 / ＋ ×N 与纵轴 − / 重置 / ＋ ×N）、事件绑定（滚轮 / ctrl+滚轮 / Shift+滚轮纵轴、鼠标拖动平移、双击重置、触屏双指捏合与单指平移、按钮）与工具栏数值同步。
- **组件独立于 UIKit**：主题页在加载 `site-chart.js` 时 `ui-kit.js` 尚未加载，因此 `chart-zoom.js` 必须是独立脚本并在全部 16 页更早加载（旧页在 `ui-kit.js` 之前，主题页在 `site-chart.js` 之前）；CSS 统一沉淀到已全站加载的 `public/ui-chart.css`。
- **横轴缩放作用域 = 当前基础窗口**：range 按钮/时间轴滑块/数据变化切换基础窗口时通过 baseKey 自动重置横轴缩放；缩放本身不触发数据请求、不重建筛选器/卡片，只重绘图表；UIKit compare 的 brush 在缩放重绘时保留（`showBrush:false`）。
- **纵轴缩放统一为画布自适应加高**：`H = T + B + plotH * yZoom`，保留全量 y 值域，折线不裁切，与预测图/compare 现有行为一致。
- **预测图收敛到共享组件**：`etf-peers.js` 预测图改用 `ChartZoom` 的状态/视窗/手势，同时保留既有 `[data-etp-proj-xzoom]` / `[data-etp-proj-zoom]` 类名与全部既有断言。
- **兼容既有验证选择器**：工具栏纵轴按钮保留 `data-ui-zoom="in|out|reset"` 与 `.ui-zoom-val`，横轴按钮使用 `data-cz-x="in|out|reset"` 与 `data-cz-val="x"`；旧有 `zoomTest` 选择器同步升级为按 `data-cz-val` 定位纵轴。

## 放弃的方案

- **给每个页面/图表复制一份手势代码**：重复实现且后续修 bug 需逐处同步，违反组件单一来源铁律。
- **把 ChartZoom 挂进 UIKit**：主题页 inline 脚本在 `ui-kit.js` 加载前就调用 `SiteChart.line`，会拿到未定义 `ChartZoom`。
- **用 CSS `transform` / 改 `viewBox` 缩放 SVG**：文字、刻度、标记会被拉伸变形，横轴缩放无法只裁剪数据区。
- **滚轮同时缩放 x 和 y**：用户无法分别控制；采用滚轮=横轴（ctrl+滚轮兼容触控板捏合），Shift+滚轮=纵轴，与预测图一致。
- **每次缩放全量重绘整块业务模块（含配对卡/列表/筛选器）**：性能差且丢失交互状态；只重绘图表宿主。

## 风险与回滚

- 风险：滚轮在图表上拦截页面滚动；基础倍率向下滚动时放行页面滚动，避免卡住页面。
- 风险：固定高度图表（`app.js`/`vol.js`）纵轴加高需要临时 inline height（基础高度 × yZoom），窗口 resize 时需按基础高度重算。
- 已落地补充：拖拽平移按 `view().span` 点数计算并修正 `maxStart=total-span`；`site-forecast` 在历史时段稀疏、当前视窗无有效数据时回退基准横轴视窗并重置倍率，避免折线空白；`verify-ui.js` 新增全站 `sharedZoom` 审计（x/y 按钮、滚轮、Shift+滚轮、拖动、双击重置、buybacks 柱状清理、liquidity/cta 区间切换）32/32 通过。
- 回滚：移除 `public/chart-zoom.js` 与各页 script 引用及 `ui-chart.css` 新增样式，还原各图表渲染函数中的视窗/工具栏调用；同步回退 `scripts/verify-ui.js` 新增断言与 specs/README/AGENTS 行。
