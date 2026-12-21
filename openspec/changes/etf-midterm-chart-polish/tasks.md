# 任务清单：中期选举对比图标注重构、默认双标的与共享缩放时间轴

## 阶段一：默认双选与状态键

- [x] `DEFAULT = ['qqq', 'spx']`，`activeKeys()` 兜底返回双选，摘要副标题改为「默认 QQQ + 标普 500」
- [x] 本地状态键升级为 `__etf_midterm_ui_v2`（旧 v1 单 QQQ 缓存不迁移）

## 阶段二：全标标注、防重叠与读数高亮

- [x] 2018 历史线为每个已选标的生成低点回撤 / 修复两行标注并按线色着色（`.mt-anno.mt-c-*`）
- [x] 2026 当前线为每个已选标的生成末端价格标签，按 y 推开并与标注块跨类避让，错位时绘制 `.mt-leader` 虚线引线
- [x] 悬停读数条改为 `.mt-rd-*` 胶囊式颜色高亮 + 窄屏换行

## 阶段三：接入共享 ChartZoom 与时间轴刷选带

- [x] `paintChart()` 改为持久 `.mt-stage` + `.mt-brush` 分层，避免刷选拖动时重建 DOM
- [x] 接入 `ChartZoom.toolbar/bind/ensureBase/view/state` 与 `.mt-plot-hit` 全绘图区热区矩形
- [x] 接入 `UIKit.mountTimeBrush`，刷选区间纳入 `baseKey`，变化时重置横轴缩放
- [x] 纵轴缩放按共享约定加高 SVG；横轴缩放按可见区间重算 y 值域/刻度/热区/标注/末端标签
- [x] 悬停十字线按 `wrap._mtView` 与当前可视区间定位
- [x] `etf-midterm.css` 补充 `.mt-stage/.mt-brush` 与平移光标规则，颜色走 `--ui-chart-*` token

## 阶段四：文档、规范与验收

- [x] 编写 `docs/REQ-2026-12-21-中期选举对比图标注配色与共享缩放时间轴.md` 并登记 `docs/README.md`
- [x] 更新 `openspec/specs/components/spec.md` 中期选举组件条目（默认双选、全标标注防重叠、读数胶囊、共享 ChartZoom + mountTimeBrush）
- [x] 更新 `openspec/specs/etf-themed/spec.md` 与 `openspec/specs/ui-layout/spec.md` 中期选举模块约束
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-21 更新说明行
- [x] Playwright + 本机 Chrome 实测桌面 1440×900 / 手机 390×844 / 主题页：默认双选、横轴 ×2、纵轴 ×1.5、滚轮、双击重置、刷选拖拽、单标的切换与悬停读数（数字见 REQ 第四节）
