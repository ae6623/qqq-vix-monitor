# 主题页二次优化：默认 V5、漏斗/复盘/研究图表、资金流修复与 M5+ 图表等宽

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-17-主题页二次优化.md`
- 关联 change-id：`theme-ux-round2`

## 一、为什么做

用户反馈 6 项体验/数据问题：网页进入默认应切到 V5 主题；V5 顶部漏斗图只是静态装饰、无业务信息；每日复盘仍显示旧的 `3/3` 与旧日期且样式丑；研究模块（历史条件统计/滚动回测/替代 ETF 对比）只有表格没有图；场内成交拥挤度与申赎资金流图表为空；M5+ 策略页两个图表区块不等宽。均需保持零依赖架构与既有数据口径。

## 二、设计决策

1. **默认主题在 `nav.js` 层解决**：缺省回退 `cyberhud`，`?theme=default` 与已保存的 `localStorage` 仍优先；`theme-sync.js` 不再在非主题路径写 `default`，避免访问任意旧页覆盖选择。
2. **资金流根因在腾讯 K 线接口升级**：东财日 K 被重置时改走 `newfqkline/get`，它返回换手率与成交额列，`lib/tencent-kline.js` 解析后 `sharesYi/amtYi` 恢复，`flowHist` 自动生成；默认页默认选中 513100 展示资金流柱状图；数据桥只读导出 `flow_history`，V5 flow 页签用真实折线图。
3. **复盘卡与图表全部手写 SVG + 原生 `<title>`**：不引入图表库；复盘由共享 `etf-forecast.js` 生成卡片，旧页同结构独立实现（类名前缀隔离）；V5 通过 `etf-api-data` 事件复用同一份 `/api/etf`，不重复请求；V1–V4 隐藏旧静态复盘 Tab。
4. **V5 漏斗数据化**：保留漏斗视觉但每层显示真实数值（当前溢价/分位、5 日杀溢价概率与样本、压力位/收敛目标、扣费切换优势），随选中标的切换。
5. **研究图表只在有数据时绘制**：空样本/缺失值不补 0，保留表格与原有文案、ID，避免破坏既有验收与脚本。

## 三、放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 通过服务端 302 把 `/` 重定向到 V5 | 只是样式主题而非独立 URL，重定向会破坏原有路由/分享码；在 `nav.js` 层切换 `data-theme` 可让全站旧页统一采用 V5，而 `/etf` 继续走现有主题页跳转 |
| 继续等待东财 K 线恢复再展示资金流 | 东财 `push2his` 当前持续 TLS 重置，依赖它会让资金流长期空白；腾讯新接口已带换手率/成交额，可立即恢复 |
| 用虚拟/示例数据填充资金流图 | 违背数据真实性约定，且会误导申赎判断；只使用可推导的真实份额估算 |
| 用 Canvas/ECharts 重写图表 | 项目禁止第三方依赖且现有图表均为手写 SVG；新增简单分组柱状图用 SVG 更轻量、可随主题配色 |
| 修改 V1–V4 旧静态复盘表格数据源 | 四套交付包页面各自维护旧 DOM/字段，改造成本高；公共预测模块已含实时复盘，隐藏旧 Tab 统一走公共卡片最小改动 |
| 复盘继续用 chip 只改颜色 | 用户要求「换个样式」且信息难读；改为 KPI + 卡片布局才解决可读性 |

## 四、风险与回滚

- **风险 1**：腾讯 `newfqkline/get` 字段顺序变化导致换手率/成交额解析错误 → 解析做数值合法性校验，异常时降级为 `null`，不阻塞 K 线。
- **风险 2**：默认主题改为 V5 影响旧页面样式预期 → 显式 `?theme=default` 与主题下拉「默认暗色」仍可用，已保存主题不覆盖。
- **风险 3**：V5 事件监听在 `etf-forecast.js` 之前/之后加载顺序差异 → 同时检查 `window.__etfApiData` 兜底。
- **风险 4**：复盘卡/研究图表在 390px 移动端溢出 → 卡片 `min-width:0`、栅格 `auto-fit/minmax`、SVG `width:100%`，验收检查 `scrollWidth === clientWidth`。
- **回滚**：按默认主题、V5 漏斗/复盘、研究图表、资金流、M5+ 宽度分 commit 提交，可单独 `git revert`；数据桥新增字段为只读可选字段，旧前端忽略。

## 五、范围（改动文件）

- `public/nav.js`、`public/etf-themed/theme-sync.js`、`public/etf-themed/theme-chrome.js`
- `public/etf-themed/v5-cyberhud.html`
- `public/etf-themed/etf-forecast.js`、`public/etf-themed/etf-forecast.css`
- `public/etf.js`、`public/etf.css`
- `public/etf-themed/common-modules.js`
- `lib/tencent-kline.js`、`lib/etf-pack-feed.js`、`public/etf-themed/live-adapter.js`
- `public/styles.css`
- 文档/spec：`docs/REQ-2026-12-17-主题页二次优化.md`、`openspec/changes/theme-ux-round2/*`、`openspec/specs/etf-themed/spec.md`、`openspec/specs/data-and-cache/spec.md`、`README.md`、`AGENTS.md`
