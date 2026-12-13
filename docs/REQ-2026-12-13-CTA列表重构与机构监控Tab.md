# 需求记录：CTA 列表统一组件重构 + 新增「机构」监控与金融/AI 动态 Tab

- 日期：2026-12-13
- 项目：美股波动率与 M5+ 策略监控看板
- 状态：已实现

## 一、用户原始诉求

> CTA Tab里的列表没有用到你的新组件，移动端看着不是列表，你再排查修复一遍，之后再创建新Tab叫机构(放在第二位)，以你专业分析师视角，看看能不能抓一波机构的指标，同时在机构Tab里面抓取20条最新金融和ai动态。

## 二、问题根因

1. **CTA Tab 列表与图表未接入公共组件**：
   - `public/cta.css` 仍保留历史 `@media (max-width: 640px)` 规则，将 `.cta-table` 拆成 2 列网格卡片，导致移动端看起来不是标准数据列表，与其他 Tab 的统一横向滚动表格不一致；且 `cta.css` 内仍有重复的 `.cta-verdict-*` 定义。
   - `public/cta.js` 展开明细的走势图仍使用旧的手写 `chartSvg` + `attachChartHover`，未复用 `UIKit.renderDetailChart()`。
2. **缺少机构真实持仓、风格配置与实时资讯聚合视角**：
   - 看板尚无 CFTC 官方周度机构持仓（Asset Managers 与 Leveraged Funds 真实多空净头寸）、机构风格因子（动量/高质量/防御进攻切换/AI 主题资金）以及实时金融 & AI 动态聚合流。

## 三、解决方案

### 1. CTA Tab 全面接入公共组件（`public/cta.css` / `public/cta.js`）
- 移除 `public/cta.css` 中重复的判定卡样式及 `@media (max-width: 640px)` 卡片覆盖，显式分配 `.liq-table.cta-table` 的 7 列宽度并保留 `.liq-table-wrap` 标准横向滚动数据列表，确保桌面与移动端均为统一列表形态。
- 将 `public/cta.js` 的行展开图表切换至 `UIKit.renderDetailChart()`（支持 MA20/60/120、右轴 QQQ 叠加及鼠标/触摸十字准星滑动）。

### 2. 新增第 2 位 Tab「机构」（`/institutional`）
- **导航顺序更新为 8-Tab**：
  `纳指监控（/leading） → 机构（/institutional） → 波动率（/） → M5+ 策略（/m5） → 全球流动性（/liquidity） → CTA 动量（/cta） → 大宗（/commodities） → 美联储（/fed）`
- **服务端 `lib/institutional.js`**（30 分钟 TTL，SQLite `kv('institutional')` + 内存 + `instJson` 序列化缓存 + 启动 10 秒预热）：
  1. **CFTC 官方周度 TFF 机构持仓报告**（`publicreporting.cftc.gov/resource/gpe5-46if.json`）：抓取 `纳指 100 E-Mini (209742)`、`标普 500 E-Mini (13874A)`、`美债 10Y (043602)`、`VIX 期货 (1170E1)` 近 52 周数据，计算 **资管机构（Asset Managers）** 与 **对冲基金（Leveraged Funds）** 的净头寸、周变化与 1 年分位（%）。
  2. **机构风格与 Smart Money 因子监控**（Yahoo 2 年日线）：`XLK/XLU`（科技进攻 vs 公用防御）、`SPLV/SPHB`（低波防御 vs 高贝塔）、`MTUM/SPY`（动量因子）、`QUAL/SPY`（高质量因子）、`RSP/SPY`（等权抱团度）、`HYG/IEF`（信用偏好）、`AIQ`（AI 主题机构资金）。
  3. **四维机构态度判定 `buildInstVerdict()`**：综合 CFTC 纳指资管仓位、对冲基金周度动向、机构进攻/防御风格、信用与 AI 资金偏好输出结论。
  4. **20 条最新金融 & AI 动态**：聚合 Yahoo Finance 财经 RSS、CNBC Finance RSS、TechCrunch AI RSS、VentureBeat AI RSS（4 路并发 + XML 解析 + 去重按发布时间倒序取 20 条，标注「金融」/「AI」分类标签与发布时间）。
- **前端 `public/institutional.html` / `js` / `css`**：
  - 复用 `components.css` 与 `UIKit.renderVerdictCard()` / `UIKit.renderDetailChart()`。
  - 模块顺序：顶部四维机构判定卡 → CFTC 官方机构真实持仓表（4 合约，点击展开近 52 周净头寸走势与 QQQ 叠加）→ 机构风格与 Smart Money 因子表（点击展开历史走势）→ 20 条最新金融 & AI 动态（支持「全部 / 金融 / AI」一键筛选）。

## 四、验收结果

- 接口冒烟（`/api/institutional`）：`errors: []`，`cotAsOf: 2026-12-08`，`asOf: 2026-12-11`：
  - CFTC 官方 4 大合约全量返回（`NQ_COT` 资管净多 `+81.6K` / 对冲基金周回补 `+17.2K`、`ES_COT`、`ZN_COT`、`VIX_COT`）
  - 7 个 Smart Money 因子完整输出；20 条最新动态（金融 10 条 + AI 10 条）完整聚合
- 浏览器双端验收（`http://127.0.0.1:8787`）：
  - **`/cta`**：手机端（390×844）`.cta-table thead` 可见（标准横向滚动列表，不再退化为卡片），`0px` 页面级横向溢出；桌面端点击首行展开使用 `UIKit.renderDetailChart()` 渲染且悬停正常触发 `.chart-tip.show`；双端 `0` console error。
  - **`/institutional`**：8-Tab 导航顺序正确（`机构` 位于第二位）；CFTC 表 4 行、因子表 7 行、金融/AI 动态 20 条，点击「金融 / AI / 全部」筛选结果分别为 `10 / 10 / 20`；点击 CFTC 首行展开走势图悬停正常；双端 `0` console error、`0px` 页面级横向溢出。
