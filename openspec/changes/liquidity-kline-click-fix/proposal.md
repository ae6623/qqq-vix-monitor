# 全球流动性全模块可点击展开 K 线

- 状态：已实现

## 为什么做

`/liquidity` 页面所有指标行点击后都没有反应，无法展开历史曲线。

## 根因

`public/liquidity.js` `chartGeom()` 引用了未定义变量 `wrap`（`wrap.clientWidth`），点击任意 `.liq-row` 时 `insertDetail → detailHtml → chartSvg → chartGeom` 抛 `ReferenceError: wrap is not defined`，详情行无法插入。`public/cta.js` 也存在同款未定义引用。

## 方案

- 在 `liquidity.js` 增加 `chartWidth()`：从 `main.wrap` 读取容器宽度并设下限 640；`chartGeom` 使用它，渲染与 hover 保持一致。
- `cta.js` 的 `chartGeom` 同样改为读取 `main.wrap` 宽度（防御性修复）。
- 为唯一没有历史的 `carry_signal` 文本行合成 Carry 张力分序列（美日 2Y 利差 5 日变化 bp + USD/JPY 5 日变化%×10），让所有模块都能展开 K 线。

## 放弃的方案

- **放弃整体替换成 `UIKit.renderDetailChart`**：流动性详情图带 QQQ + 个股双叠加，现有自定义 SVG 更完整，替换会丢功能。
- **放弃只给 `chartGeom` 传固定 640 宽度**：桌面大屏图会被拉伸模糊，读取容器宽度更自然。
- **放弃给 `carry_signal` 保持无图**：用户明确要求每个模块都能产出 K 线，合成派生序列可满足且口径透明写入 note。

## 风险与回滚

- 容器宽度变化（窗口缩放）后重新点击会按新宽度重绘；旧详情行会被 `insertDetail` 清理。
- 回滚：还原 `chartGeom` 宽度来源与 `carry_signal hist` 即可。

## 验收

- 桌面/移动点击每一行（含 carry_signal）均出现 `.liq-detail-row svg`，无 console error。
- 切换周期按钮与 QQQ 叠加正常重绘。
