# ETF 预判与每日复盘模块整体移至页面最上方

- 状态：已实现
- change-id：`etf-forecast-top`
- 需求文档：`docs/REQ-2026-12-16-ETF预判每日复盘移至页面最上方.md`
- 涉及文件：`public/etf.html`、`openspec/specs/ui-layout/spec.md`

## 为什么做

用户进入纳指 ETF 页首屏先看到四维综合判定卡，预判与每日复盘模块在下方，移动端需要下滑才能看到。需要把预判与每日复盘整体移到最上面，一进来就能看到。

## 设计决策

- 在 `public/etf.html` 中把整个 `.etf-forecast-card`（包含预判表格、每日复盘、分标的区间预判）移到 `.ui-verdict-card` 之前、错误/数据质量提示横幅之后。
- 保留错误横幅在最前，异常时仍能第一时间提示；保留预判卡内部三块顺序和全部元素 id，JS 不改。
- 在 `openspec/specs/ui-layout/spec.md` 记录首屏模块顺序约定，防止后续回退。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 只移动预判表格，不移动整个模块 | 用户要求「预判和每日复盘模块整体」上移，拆开会破坏刚确认的「表格 → 每日复盘 → 分标的卡片」顺序 |
| 用 CSS `order` 调整视觉顺序 | 会保留旧 DOM 顺序，导致移动端/读屏与视觉不一致；直接改 HTML 更干净 |
| 把模块放进 header/topbar | 顶部导航和行情条是全站共用组件，塞入页面业务模块会破坏公共布局 |
| 用 JS 动态把节点 prepend 到 main | 静态结构即可满足，无需引入运行时 DOM 搬迁逻辑 |

## 风险

- 仅调整静态 DOM 顺序，无接口/数据/算法变化；四维综合判定卡下移，原有锚点或测试选择器按 id/class 定位不受影响。

## 回滚

把 `public/etf.html` 中 `.etf-forecast-card` 移回 `.ui-verdict-card` 之后，并还原 `openspec/specs/ui-layout/spec.md` 的模块顺序说明即可。
