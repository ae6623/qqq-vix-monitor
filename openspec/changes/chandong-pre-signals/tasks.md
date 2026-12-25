# Tasks：禅动系统补齐预B / 预S 一阶预警信号

## 阶段 1：建档与规范核对

- [x] 拉取最新 main（`git pull --rebase`，无冲突）
- [x] 阅读 `AGENTS.md`、方案文档与 `openspec/specs/{components,data-and-cache,ui-layout,testing}/spec.md`
- [x] 创建 REQ 与 `openspec/changes/chandong-pre-signals/{proposal,tasks}.md`
- [x] 实现后同步 `openspec/specs/{components,data-and-cache,ui-layout}/spec.md`

## 阶段 2：引擎与缓存

- [x] `lib/chandong-engine.js` 新增 `pre_buy/pre_sell` 标签、`tier/shortLabel`、方向元数据与因果触发逻辑（底/顶背离萌芽、红线防守、通道上下沿/超卖、高位力道衰减）
- [x] 同根 K 线 `strong > confirm > early` 互斥、4 根冷却、`pre_buy/pre_sell` 独立统计
- [x] 综合分最近 3 根微调 `+4/-5` 并暴露 `scoreAdjust`，`scoreTimeframe` 不重复计预警分
- [x] 风控审视与分批计划输出 `预B/预S` 提示文案
- [x] 回测 `byType`、信号流水、共振卡、扫描行（含 `latestSignal30m` 与买卖筛选归类）接入预信号
- [x] `lib/chandong.js` 升级 `ENGINE_VERSION=2` 并让单标/扫描缓存按版本失效

## 阶段 3：前端共享组件

- [x] `public/chandong-signal.css` 六个主题块新增 `--cd-pre-bg/--cd-pre-fg/--cd-pre-bd`，对比度 ≥ 4.5
- [x] 主图绘制 `预B`（low 下方）/`预S`（high 上方）中性胶囊，图例新增预警项，十字线读数中性徽章
- [x] 共振卡、信号流水、回测类型统计行、扫描雷达日线/30F 两列渲染 `预B/预S` 中性徽章
- [x] 扫描表 12 列适配，桌面全列可见、手机容器内滚动无页面横向溢出
- [x] 风控/计划卡片正常展示预信号文案，无页面特判或重复实现

## 阶段 4：测试与验收

- [x] `scripts/test-chandong-engine.js` 补充：因果截断、同根确认不叠加预信号、4 根冷却、回测含 `pre_buy/pre_sell`、评分微调、扫描 flags
- [x] 离线单测全部通过（`node scripts/test-chandong-engine.js`）
- [x] `/api/health` 与 `/api/chandong?symbol=QQQ` 冒烟，确认返回信号含 `pre_buy/pre_sell`（或对应可见样本）与页面一致
- [x] Playwright 桌面 1440×900 + 手机 390×844 实测：0 console error、0 pageerror、0 失败请求、0px 横向溢出、关键交互与六主题对比度
- [x] 回填 REQ 验收数据、勾选全部 tasks、proposal 状态改「已实现」
- [x] 更新 `docs/REQ` 索引、`docs/CHANGELOG.md`、`README.md` 与 `AGENTS.md` 2026-12-25 单行摘要
- [x] 清理临时脚本/产物，语义化 commit 并 push `main`
