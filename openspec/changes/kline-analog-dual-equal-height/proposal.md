# proposal：相似 K 线双栏模块高度自适应等高

- 日期：2026-12-27
- 状态：已实现
- 关联 REQ：`docs/REQ-2026-12-27-相似K线双栏等高.md`

## 为什么做

用户反馈左右两个“相似 K 线形态匹配与未来推演”模块高度不一致，要求高度自适应保持等高。

## 设计决策

1. **共享单点修复**：只改 `public/kline-analog.js` 的 `syncDualTopHeights()` 与 `renderDailySvg()`，所有使用 `renderDualEtf` 的默认 `/etf` 与五主题页自动生效，不改页面/主题 CSS。
2. **顶部等高口径统一**：改用未受 `html { zoom: 0.8 }` 影响的 `offsetHeight`（布局像素）计算最大高度后写 `min-height`，消除原 `getBoundingClientRect().height`（缩放后像素）被当作布局像素导致的失效。
3. **图表等高由渲染高度对齐**：`renderDailySvg(host, data, { targetH })` 接收目标 SVG 总高，按 `naturalH = base + subGap + subH` 保留自然高度，取双栏 `max(naturalH)` 作为统一总高；主图 `baseH = H - subGap - subH` 自适应增高，溢价副图坐标与悬停热区随 `H` 重算，避免用 CSS `height:100%` 拉伸 SVG 造成比例变形或裁剪。
4. **交互重绘保持目标**：缩放/时间轴回调保留 `targetH: H`；`syncDualTopHeights()` 以 `_kaNaturalH/_kaChartH` 比较，仅在对齐变化时重绘对应栏，重绘后再同步因相等而终止，无循环。
5. **响应式边界**：仅 `window.innerWidth > 1100`（左右并排布局）执行等高；≤1100px 单列堆叠保持各模块自然高度，不强制等高也不写死 `min-height`。

## 放弃的方案

- **方案 A：仅用 CSS Grid `align-items: stretch` 拉伸外框**
  - 放弃理由：外框虽等高，但顶部卡片、图表与底部脚注错位，右栏脚注下方留约 164px 空白，用户看到的“两个模块高度不一致”仍在。
- **方案 B：CSS 给 `.ka-chart-box` 设 `min-height` 并让 SVG `height: 100%`**
  - 放弃理由：SVG `viewBox` 比例与容器不一致会产生留白/拉伸，且 `plotH`、溢价副图坐标与悬停热区仍按旧高度计算，交互错位；必须在渲染时按目标高度重算。
- **方案 C：固定所有双栏图表为 428px 或固定左右模块高度**
  - 放弃理由：违反“自适应”，关闭溢价副图、切换周期、移动端或不同内容长度时会留下空白/裁切。
- **方案 D：逐主题/逐页面加高度补丁（如只调整 cyberhud）**
  - 放弃理由：违反共享组件单一来源，默认 ETF 与其余四主题页仍不一致，后续新增主题会回退。

## 风险与回滚

- 风险：页面缩放（默认 80%）下若混用视觉像素与布局像素仍会导致 1px 内误差；已统一使用 `offsetHeight`/`clientWidth` 布局像素并实测六路由。
- 风险：双向重绘循环；已通过 `_kaChartH !== targetH` 守卫，重绘后同步在相等时直接返回。
- 风险：缩放/时间轴交互丢失 `targetH`；已把 `targetH: H` 写入两处 `onChange` 回调并实测放大/重置后仍等高。
- 回滚：仅涉及 `public/kline-analog.js`（约 30 行）与规范/文档，可整体 revert，无数据/接口变更。

## 验收要点

- 桌面 1440×900 默认 ETF 与五主题页：左右 `.ka-dual-pane`、顶部 `.ka-pane-top`、图表 `.ka-chart-box`/`.ka-svg` 高度逐项相等（差值 ≤1px），底部无可见空白，`scrollWidth === clientWidth`。
- 关闭/重新开启叠加溢价、横轴缩放与重置、悬停读数后仍保持等高与交互正常。
- 手机 390×844 单列自然堆叠、无 `min-height` 写死、无横向溢出、0 console error / 0 pageerror / 0 失败请求。
- `node scripts/lint-arch.js` 与 `node scripts/test-kline-analog.js` 通过，无新增硬编码 Hex / `!important`。
