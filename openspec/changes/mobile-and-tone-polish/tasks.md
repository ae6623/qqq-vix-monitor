# 任务拆解：mobile-and-tone-polish

## 阶段 1：移动端密度挤压

- [x] 1.1 `public/etf.css`：`@media (max-width: 768px)` 下 `.etf-pin-row` 改 `flex-direction: column; align-items: flex-start; gap: 6px`
- [x] 1.2 `public/etf.css`：`@media (max-width: 560px)` 下 `.etf-fc-dual` 改 `grid-template-columns: 1fr`
- [x] 1.3 `public/commodities.css`：`@media (max-width: 640px)` 下 `.comm-perf-grid` 字号 10px、列间距 6px
- [x] 1.4 `public/app.js`：m5 档位表头第 4 格 `<span>当前</span>` → `<span class="now">当前</span>`
- [x] 1.5 `public/etf.css` + `public/etf.js`：预判条改单行 `nowrap`，溢出时双份 `.pin-copy` 无缝横向滚动（45px/s、悬停暂停、内容未变不重绘）
- [x] 1.6 否决项记录：整组禁折行（`.pin-it`）与卡片网格两种方案均被用户否决，已写入 REQ 与 proposal
- [x] 1.7 `public/ui-kit.js`：把预判条跑马灯抽成共享 `UIKit.mountPinMarquee(el, html)`（`data-pin-raw` 缓存、`:scope > .pin-track > .pin-copy` 测宽、45px/s、`ResizeObserver` 实时静态/滚动切换）
- [x] 1.8 `public/nav.js`：全站「策略置顶」横幅 `#globalPinBanner` 内容写入后调 `mountPinMarquee`；`public/components.css` 新增通用 `.pin-marquee-host/.pin-track/.pin-copy/@keyframes ui-pin-marquee`
- [x] 1.9 `public/components.css`：`≤640px` 横幅降为纵向时 `.pin-text` 用 `flex: 0 0 auto; width: 100%`（`flex:1 1 0` 在纵向主轴会把高度压成 0，文字被裁掉）
- [x] 1.10 `public/liquidity.html`：补 `<script src="/ui-kit.js">`（该页原先未加载 ui-kit）

## 阶段 2：跑马灯文字样式统一

- [x] 2.1 `public/buybacks.js`：`renderTicker` 改 `tkr-item` + `b` + `tkr-chg` 结构
- [x] 2.2 `public/buybacks.js`：`近30日` 按 `last30dB - prev30dB` 染色；`30Y美债` 的 20 日 bp 变化染色
- [x] 2.3 `public/cta.js`：跑马灯 `20日突破` 的 `↑N` / `↓N` 分别包 `tkr-up` / `tkr-down`
- [x] 2.4 `public/cta.js`：跑马灯 `平均趋势分` 数字加 `scoreTone`
- [x] 2.5 `public/cta.js`：突破通道卡片副标题 `55日 ↑N · ↓N` 包 `up` / `down`
- [x] 2.6 `public/fed.js`：跑马灯 `ZQ隐含` 的 bp 变化按正负染色
- [x] 2.7 `public/commodities.js`：跑马灯铜补 `20日 x%` 染色

## 阶段 3：验收

- [x] 3.1 390px 视口截图核对：etf 预判条、etf 双栏框、commodities 小格、m5 表头
- [x] 3.2 跑马灯 HTML 核对：buybacks / cta / fed / commodities 染色 class 正确
- [x] 3.3 10 页 × 9 宽度复扫：`scrollWidth === clientWidth`、0 console error
- [x] 3.4 1440px 桌面视口回归：预判条仍为并排结构
- [x] 3.5 回填 `docs/REQ-2026-12-14-移动端挤压与红涨绿跌文字样式全站统一.md` 验收结果
- [x] 3.6 策略置顶横幅 10 页 × 1440/390：宽屏 `tracks=0` 静态、窄屏 `tracks=1` 滚动、单行 27px、`scrollWidth === clientWidth`、0 console error
- [x] 3.7 波动率页实时缩放 1440→1000→800→1440：横幅 track 数 0/1/1/0，`ResizeObserver` 生效
- [x] 3.8 ETF 预判条改用 `UIKit.mountPinMarquee` 后 950/1440/390 行为与改动前一致（静态/滚动按内容宽度切换）
