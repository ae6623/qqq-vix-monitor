# 任务：策略与风控新增上涨驱动力拆解模块

## 文档与规范

- [x] REQ `docs/REQ-2026-12-23-策略与风控上涨驱动力拆解.md` 完成并回填实测验收
- [x] `openspec/changes/strategy-rally-driver/{proposal,tasks}.md` 建立
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 登记 `rally-driver-v1`（TTL 30 分钟、多源兜底链、VIX 复用、失败 stale）
- [x] 更新 `openspec/specs/components/spec.md` 登记 `public/rally-driver.{js,css}` 组件契约与 `/m5` 加载顺序
- [x] 更新 `openspec/specs/ui-layout/spec.md` 更新 `/m5` 区块顺序（新模块为第 3，后续顺延）
- [x] 更新 `docs/README.md`、`docs/CHANGELOG.md`、`README.md` / `AGENTS.md` 顶部 2026-12-23 摘要行

## 服务端实现

- [x] 新增 `lib/rally-driver.js`：多源采集（Yahoo→东财串行→新浪→旧快照）、VIX 复用、严格日期交集对齐
- [x] 实现 `computeWindowDiagnosis(aligned, win)` 与 `buildRecentSpyCards(aligned, count=6)`（5 维公式、三窗口、下跌防呆、权重归一化）
- [x] 实现 `kv('rally-driver-v1')` 内存 + SQLite 双层 30 分钟缓存、`warmupRallyDriver`、`getRallyDriver`（force/stale/旧序列回退）
- [x] 在 `server/routes/vol-m5-api.js` 新增 `GET /api/rally-driver`（不直接采集、失败不抛 500）
- [x] 在 `server/scheduler.js` 接入启动预热、延迟后台刷新与每 30 分钟刷新

## 前端实现

- [x] 新增 `public/rally-driver.js` 暴露 `window.SiteRallyDriver.render(containerEl, data)`
- [x] 新增 `public/rally-driver.css` 定义 `--rd-*` token（默认暗色 + 五套主题）与桌面 3×2 / 手机 2×3 响应式、对比度 ≥ 4.5
- [x] `public/index.html` 在 `#m5VolAlerts` 后新增 `#m5RallyDriver`（编号自动为 ③，原 `#m5Hero` 变 ④）
- [x] 更新 `public/site-config.js` 的 `RAILS['/m5']` 与 `ANALYTICS_MODULES`
- [x] 更新 `server/html-shell.js` 的 `PAGE_SHELL['index.html']` 加载 `rally-driver.{css,js}`
- [x] 更新 `public/app.js` 首次加载、刷新按钮、30 分钟定时调用 `loadRallyDriver`

## 测试与验收

- [x] 新增 `scripts/test-rally-driver.js`：空头回补主导、新增买盘主导、下跌防呆、单维缺失重归一化、6 格卡与三窗口闭合
- [x] `node --check` 与 `node scripts/test-rally-driver.js` 全部通过
- [x] 隔离端口起服务，`/api/health` 200，`/api/rally-driver` 字段/三窗口/占比闭合/日期交集与页面一致
- [x] Playwright 实测 `/m5` 桌面 1440×900 + 手机 390×844：0 console error / 0 pageerror / 0 失败请求、无横向溢出、窗口切换与 5 维折叠交互正常、新模块编号 ③ 且原策略顺延 ④
- [x] 抽查主题（默认 + 浅色/深色）对比度与响应式；默认不跑 `scripts/verify-ui.js`
- [x] 发布门槛 G1–G8 自检，语义化 commit 并 push origin main（不 force、不跳 hook）
