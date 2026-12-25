# Tasks：策略与风控模块 2 复刻「禅动 · 美股买卖点分析系统」

## 阶段 1：建档与规范

- [x] 阅读 PLAN 文档与 `AGENTS.md` 开发流程/发布门槛
- [x] 创建 `docs/REQ-2026-12-25-策略与风控模块2禅动买卖点系统.md`
- [x] 创建 `openspec/changes/strategy-chandong-signal/{proposal,tasks}.md`
- [x] 在 `openspec/specs/data-and-cache/spec.md` 登记 `chandong-sym-*`、`chandong-scanner-v1`（TTL 15 分钟）与数据源兜底
- [x] 在 `openspec/specs/components/spec.md` 登记 `public/chandong-signal.{js,css}` 与加载顺序
- [x] 更新 `openspec/specs/ui-layout/spec.md` `/m5` 模块顺序表（新增模块 2）

## 阶段 2：服务端引擎与采集

- [x] 新增 `lib/chandong-engine.js`：EMA8/21、主力红线、60 根对数回归通道、因果缠论中枢、24 档筹码峰、买卖力道与背离、三阶买卖点 B1/B2/B3/S1/S2/S3、三周期共振与 0–100 综合分、杠杆仓位折扣、风控排雷、分批计划、点位天梯、2 年 5/10/20 根回测、扫描行摘要
- [x] 新增 `lib/chandong.js`：日线 2 年多源兜底、周线自然周聚合、30m 采集与降级、SQLite kv + 内存 LRU 40 缓存（15 分钟）、单飞、扫描 3 路并发闸门与 `stale` 回退、16 只配置
- [x] `server/routes/vol-m5-api.js` 注册 `GET /api/chandong?symbol=...` 与 `GET /api/chandong/scan?symbols=...`（兼容 `force=1` 与 `refresh=1`）
- [x] `server/scheduler.js` 接入预热与后台刷新

## 阶段 3：前端共享组件与挂载

- [x] 新增 `public/chandong-signal.css`：全主题 `--cd-*` token（默认暗色 + 五主题 + 五 data-pack），响应式 1440/390 无溢出
- [x] 新增 `public/chandong-signal.js`：5 大区块、顶部搜索/快捷条/强制刷新/雷达锚点、定调卡/圆环/KPI/共振矩阵、主副图 canvas + 6 图层 + 65/110/160 缩放 + rAF 十字准线、双栏拆解（风控/分批计划/点位天梯/回测/信号流水）、全池雷达（16 只 + localStorage 观察池 + 5 筛选 + 11 列 + 点击行加载）
- [x] `public/index.html` 模块 2 插入 `#m5ChandongSignal`、`public/app.js` 加载/刷新/扫描/模块展开重绘、`server/html-shell.js` 加载顺序、`public/site-config.js` RAILS 与 ANALYTICS、`public/nav.js` 页底口径

## 阶段 4：测试与验收

- [x] 新增 `scripts/test-chandong-engine.js` 离线单测：因果截断、六类买卖点、背离、杠杆仓位折扣、回测统计
- [x] 运行单测全部通过
- [x] 启动服务冒烟 `/api/health`、`/api/chandong?symbol=QQQ`、`/api/chandong/scan` 与页面数值一致
- [x] Playwright 桌面 1440×900 + 手机 390×844：0 console error / 0 pageerror / 0 失败请求 / 0px 横向溢出；标的/周期/图层开关/缩放/十字线/观测池/筛选/点击行交互通过
- [x] 六主题对比度实测 ≥ 4.5，尺寸/溢出/悬停等验收数字写入 REQ

## 阶段 5：文档、提交与推送

- [x] 回填 `docs/REQ-...` 验收结果，proposal 状态改为已实现并补落地结果，tasks 全勾
- [x] 更新 `docs/README.md` 索引、`docs/CHANGELOG.md`、`README.md`、`AGENTS.md` 2026-12-25 单行摘要（合并禅动模块）
- [x] `git status`/`git diff --check` 卫生检查，语义化 commit 并 push `main`
