# 任务拆解：ui-layout-polish

## 阶段 1：区块重排

- [x] 1.1 `public/vol.html`：把 `<section class="card chart-card overlay-card">` 整块从 `vol-cards` 之后移动到 `fng-hero` 之后
- [x] 1.2 确认 `overlayRange` 按钮组、`overlayChart`、`overlayNote` 三个 id 仍唯一
- [x] 1.3 确认移动后 `renderCharts` 里的 `drawOverlay` 调用时机不受影响（依赖 id 而非 DOM 顺序）

## 阶段 2：历史对比紧凑化

- [x] 2.1 `public/vol.html`：删除 4 个 `.fng-row` 结构
- [x] 2.2 `public/vol.html`：在 `#fngChart` 之后新增 `.fng-compare` 容器，内含 4 个 `.fng-cell`，保留 `fngPrev` / `fngWeek` / `fngMonth` / `fngYear` 四个 id
- [x] 2.3 `public/vol.css`：删除 `.fng-row` 相关规则
- [x] 2.4 `public/vol.css`：新增 `.fng-compare`（4 列网格、1px 分隔）与 `.fng-cell`（基线对齐、数值加粗）
- [x] 2.5 `public/vol.css`：`@media (max-width: 640px)` 下 `.fng-compare` 改 `repeat(2, 1fr)`，同时收窄内边距和字号
- [x] 2.6 `public/vol.js`：`renderFearGreed` 中 4 个 id 的赋值逻辑保持 `分数 · 评级` 格式，并按评级着色

## 阶段 3：情绪图 tooltip 评级着色

- [x] 3.1 查证 CNN Fear & Greed 官方五档区间（0–24 / 25–44 / 45–55 / 56–75 / 76–100）
- [x] 3.2 校验 `ratingOf(score)` 的分档边界与官方一致
- [x] 3.3 `public/vol.js`：`drawLine` 的 fng 配置新增 `tipRating: (v) => ratingOf(v)`
- [x] 3.4 `public/vol.js`：`attachLineHover` 的 `render()` 增加 `g.cfg.tipRating` 分支，输出「分数（加粗）+ 评级胶囊」，整行同色
- [x] 3.5 `public/vol.js`：浮层加 `tt-fng` 类并写入 `--tt-accent`，让边框与日期标题跟随评级色
- [x] 3.6 `public/styles.css`：新增 `.tt-rated` / `.tt-badge` / `.tt-fng` 规则

## 阶段 4：卡片顺序

- [x] 4.1 `public/vol.js`：`renderCards` 的 `vcard(...)` 数组顺序改为 QQQ → SPY → VIX → VVIX → VXN → 期限结构
- [x] 4.2 确认 `volCards` 骨架占位 6 个 `sk-card` 数量匹配，切换时无抖动

## 阶段 5：验收

- [x] 5.1 启动本地服务（`node server.js`，端口 8787），确认 `/api/cache/stats` 返回 `db.mode=sqlite`
- [x] 5.2 Playwright 桌面视口 1440×1000 截图，检查区块顺序与无重叠
- [x] 5.3 情绪图 4 点采样（12% / 38% / 62% / 90% 横向位置），校验分数、评级、颜色三者一致
- [x] 5.4 读取 `#volCards .vc-name` 文本数组，校验顺序为 `QQQ, SPY, VIX, VVIX, VXN, 期限结构`
- [x] 5.5 手机视口 390×844 截图，校验对比条 2×2 且 `scrollWidth == clientWidth`
- [x] 5.6 收集 `pageerror` 与控制台 error，确认为空

## 阶段 6：文档与部署

- [x] 6.1 写 `docs/REQ-2026-12-11-UI布局与交互优化.md`
- [x] 6.2 写本 proposal 与 tasks
- [x] 6.3 发布上线并核对线上版本
