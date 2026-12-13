# 任务拆解：mobile-and-tone-polish

## 阶段 1：移动端密度挤压

- [x] 1.1 `public/etf.css`：`@media (max-width: 768px)` 下 `.etf-pin-row` 改 `flex-direction: column; align-items: flex-start; gap: 6px`
- [x] 1.2 `public/etf.css`：`@media (max-width: 560px)` 下 `.etf-fc-dual` 改 `grid-template-columns: 1fr`
- [x] 1.3 `public/commodities.css`：`@media (max-width: 640px)` 下 `.comm-perf-grid` 字号 10px、列间距 6px
- [x] 1.4 `public/app.js`：m5 档位表头第 4 格 `<span>当前</span>` → `<span class="now">当前</span>`
- [x] 1.5 `public/etf.css` + `public/etf.js`：预判条改单行 `nowrap`，溢出时双份 `.pin-copy` 无缝横向滚动（45px/s、悬停暂停、内容未变不重绘）
- [x] 1.6 否决项记录：整组禁折行（`.pin-it`）与卡片网格两种方案均被用户否决，已写入 REQ 与 proposal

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
