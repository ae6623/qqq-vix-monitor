# 任务清单：QQQ 三策略信号归属标注与左侧防洗盘

## 阶段 1：文档与规范

- [x] 读方案文档、现有组件/测试与相关 specs
- [x] 编写 `docs/REQ-2026-12-25-QQQ三策略折线图信号标注与防洗盘优化.md`
- [x] 编写 `openspec/changes/qqq-top3-signal-attribution/{proposal,tasks}.md`

## 阶段 2：后端计算层

- [x] `buildChartData` 信号附加 `strategyKey / strategyShort / action(buy|sell) / targetPos / belowMa200`
- [x] 新增纯函数 `buildRegime` 三态判定并在 `buildSnapshot` 输出 `regime`
- [x] `getQqqTop3Strategy` 对旧缓存载荷纯派生补齐 `regime` 与信号归属字段
- [x] 原 `simulateStrategy` / 回测公式与数值零改动

## 阶段 3：前端共享组件与样式

- [x] 纯函数：`groupSignals` / `signalGroupLabel` / `layoutSignalLabels`（浏览器与 Node 单测共用）
- [x] `paintTrend` 合并标记（单策略 / 2/3 共振 / 3/3 全共振光环）、相邻标签错位与细引线、策略筛选淡化 `opacity: 0.15`
- [x] 图表标题下方渲染「反弹 vs 反转」状态栏（三态文案 + 关键点位，移动端换行）
- [x] Tooltip 顶部当日触发事件、三策略并列状态、MA200 下方减半柔和纪律提示
- [x] 仓位计划区新增紧凑「左侧防洗盘对照卡」：右侧纪律兜底 + 只读 localStorage 禅动快照 + 无缓存静态跳转链接
- [x] 新增 `--q3s-*` token 与样式，覆盖默认暗色 / 旧页浅色 / V1–V5 五主题，无硬编码颜色到 JS

## 阶段 4：测试与验收

- [x] 新增单测：`regime` 三态、同日多策略合并、单策略标签、相邻标签错位引线（含按实际宽高的 4 标签碰撞用例）
- [x] 新增回归锁：flat 260 / cycle 520 三策略 + 买入持有周频 nav/drawdown SHA-256 与统计值 100% 不变
- [x] `node scripts/test-qqq-top3-strategy.js` 全通过（18/18）、`node --check` 通过
- [x] 接口冒烟 `/api/health` 200，`/api/qqq-top3-strategy` 字段与页面一致、回测数值与改动前一致
- [x] Playwright 浏览器实测旧页 `/etf?theme=default` 与至少一个主题页，桌面 1440×900 + 手机 390×844：0 console error / 0 pageerror / 0 失败请求、无横向溢出、标签无重叠、策略筛选淡化、状态栏、悬停浮层、左侧对照卡（有缓存 + 无缓存）全部验证
- [x] 将实测数字写入 REQ 验收结果

## 阶段 5：收尾与提交

- [x] 更新 specs（etf-themed / components / ui-layout / visual-design）沉淀长期约束
- [x] 更新 `README.md`、`AGENTS.md` 2026-12-25 单行摘要与 `docs/CHANGELOG.md` 细节
- [x] 勾选全部 tasks、proposal 状态改「已实现」、清理临时文件
- [x] 语义化 commit 并 push（不 force、不跳 hooks）
