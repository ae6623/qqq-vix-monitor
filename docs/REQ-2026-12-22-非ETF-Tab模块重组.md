# 需求记录：非 ETF Tab 信息架构与模块重组（分析师视角）

- 日期：2026-12-22
- 状态：已实现

## 一、用户原始诉求

> 干完了，先挪tab下的模块，再做架构的重构开发

（配套方案：`docs/ARCH-2026-12-22-分析师视角Tab模块重组方案.md`；本需求只做 Tab 模块重组，纳指 ETF 与五风格主题页保持 100% 不动，不改任何算法与 `/api/*` 接口契约。）

## 二、问题根因

当前 10 个非 ETF Tab 按数据源/开发顺序堆叠，与买方分析师投研决策链不一致：
1. 宏观流动性被拆在 `/fed`、`/liquidity`、`/buybacks` 三页；
2. 波动率/情绪在 `/vol`，而 M5+ 五盏灯、仓位与安全池在 `/m5`，盘前需要来回切换；
3. 机构持仓（CFTC + 风格因子 + 新闻）与 CTA 动量分属 `/institutional`、`/cta`，页面体量小且同属 Positioning & Flows；
4. 风格因子属于股市内部结构，却藏在机构页；新闻属于情绪催化剂，也藏在机构页底部；
5. 大宗商品定位独立但应紧跟流动性之后；九紫离火应固定在末端。

## 三、解决方案

按方案收敛为 8 个 Tab（保留 `/etf` 首位且不动）：
1. `/etf` 纳指 ETF（冻结）
2. `/m5` 策略与风控：新增「波动率核心告警摘要」模块（复用 `/api/vol/alerts`），置于五盏灯上方
3. `/vol` 波动率与情绪：迁入原 `/institutional` 的「最新金融与 AI 动态」新闻模块
4. `/leading` 纳指先行与结构：迁入原 `/institutional` 的「机构风格与 Smart Money 因子」模块
5. `/flows` 资金流与仓位（新）：合并原 `/cta`（① 趋势总览、② 跨资产与品种信号）+ 原 `/institutional` 的 CFTC 持仓（③）
6. `/liquidity` 美元流动性与利率：整合原 `/fed` + `/liquidity` + `/buybacks` 为编号折叠节点（① 美联储路径与双重使命、② 全球美元流动性核心指标、③ 跨境资金与财政/日元套息、④ 美债回购传导与期限结构）
7. `/commodities` 宏观大宗定价（保留）
8. `/lihuo` 九紫离火（保留，固定末端）

旧路由兼容：
- `/institutional` → 302 `/flows#cftc`（保留 query）
- `/cta` → 302 `/flows`（保留 query）
- `/fed` → 302 `/liquidity#fed`（保留 query）
- `/buybacks` → 302 `/liquidity#buybacks`（保留 query）
- 旧 `/liquidity` 页面继续可用，hash 自动展开对应折叠节点。

共享组件与单一事实来源：
- 新增 `public/market-panels.js` + `public/market-panels.css`：统一承载「风格因子」「新闻动态」「CFTC 持仓」三个可挂载面板，消除 `/institutional` 与迁移后页面的重复实现；`institutional.html/js/css` 不再作为独立页面，旧路由由服务端 302。
- `site-config.js` 的 `TABS`、`RAILS`、`ANALYTICS_MODULES` 为唯一导航配置源；`nav.js`、`page-rail.js` 自动生效。
- 原有 `localStorage` key（`instOverlayQQQ`、`ctaOverlayQQQ`、`fedOverlayQQQ`、`liqOverlayQQQ` 等）保持不变。
- 所有 `/api/*` 接口 URL 与返回结构保持不变；只改前端模块归属与路由跳转。

## 四、验收结果

1. **导航与路由**（`PORT=8799 node server.js` 实测）：
   - 8 个 Tab 顺序：纳指ETF / 策略与风控 / 波动率与情绪 / 纳指先行与结构 / 资金流与仓位 / 美元流动性与利率 / 宏观大宗定价 / 九紫离火；`/etf`、`/m5`、`/vol`、`/leading`、`/flows`、`/liquidity`、`/commodities`、`/lihuo` 全部 200。
   - 旧路由 302（保留 query）：`/institutional` → `/flows#cftc`、`/cta` → `/flows`、`/fed` → `/liquidity#fed`、`/buybacks` → `/liquidity#buybacks`。
2. **模块迁移**（Playwright + 本机 Chrome，1440×900，每页 networkidle 后 1.2s）：
   - `/leading`：5 个折叠节点（含 `#leadStyle`），风格因子 7 行，点击行展开明细 1 条 + 折线图 1 张；0 console error / 0 pageerror。
   - `/vol`：9 个折叠节点（含 `#volNews`），新闻 36 条，点击首条展开正文 1 条；0 error。
   - `/m5`：8 个折叠节点（含 `#m5VolAlerts`），告警摘要 5 条（当前无告警时显示空态文案）；0 error。
   - `/flows`：4 个折叠节点（`ctaVerdict/ctaRegime/ctaSignals/cftc`），CFTC 4 行，点击行展开明细 1 条 + 图 1 张；0 error。
   - `/liquidity`：9 个折叠节点（含 `#fed`、`#buybacks`），流动性行 6、美联储表 13 行、回购 KPI 4 张；点击美联储行展开明细 + 图、点击回购 KPI 展开周期图并绘制累计图；0 error。
   - `/commodities`、`/lihuo`：导航 8 Tab、折叠节点正常、0 error。
3. **Hash 自动展开**：`/liquidity#fed`、`/liquidity#buybacks`、`/flows#cftc` 对应折叠节点均 `open=true` 且无报错。
4. **响应式**：桌面 1440×900 与手机 390×844 全部 7 个非 ETF 页面 `scrollWidth - clientWidth = 0`（无横向溢出），控制台 0 error / 0 pageerror。
5. **接口**：24 个 `/api/*` 接口未改动（仅新增 `/api/db/backup`）；`/api/health` 200。
6. **文档**：`openspec/specs/ui-layout/spec.md`、`openspec/specs/components/spec.md` 已沉淀 8 Tab 导航、旧路由兼容与跨 Tab 复用面板；`AGENTS.md` / `README.md` 更新说明行已追加。
