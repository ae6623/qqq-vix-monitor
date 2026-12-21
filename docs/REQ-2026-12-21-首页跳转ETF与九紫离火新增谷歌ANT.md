# 需求记录：首页自动跳转纳指 ETF + 九紫离火新增谷歌与 Anthropic（ANT）

- 日期：2026-12-21
- 项目：美股波动率与 M5+ 策略监控看板 / 路由与九紫离火页（`/lihuo`）
- 状态：已实现

## 一、用户原始诉求

> 并且首页访问，要自动跳转到纳指etf的tab

> 你看看我们流动性监控里面有没有tga的监控，在九紫离火的这里，加上谷歌和ant

补充确认：用户明确 `ant` 即 Anthropic（Claude 所属公司），代码 `$ANT`。

## 二、问题根因

1. 根路径 `/` 此前在 `server.js` 内部映射为 `/vol.html`，用户打开首页进入的是波动率页而不是纳指 ETF。
2. 九紫离火「当令强弱监控」只有 6 只资产（NVDA/SOXX/TSLA/SMH/META/MSFT），缺少谷歌 Alphabet（GOOGL）与 Anthropic（ANT）；页面多处写死「六大」；`calcAssetScore` / `fetchWithFallback` 要求 ≥61 条日线，ANT 于 2026-11-19 上市，1 年内只有 21 个交易日，会被判为「数据暂缺」。
3. 流动性页已有 TGA 监控（`lib/liquidity.js` `WTREGEN` 核心指标行、周变化、`释放/抽水` 标签、Fed 净流动性公式），无需重复新增。

## 三、解决方案

### 1. 首页自动跳转纳指 ETF

- `server.js`：`/` 返回 `302 Location: /etf + 原 query`（保留 `?sharecode=` 等参数），不再映射到 `vol.html`；波动率页仍由 `/vol` 提供。
- 前端 `public/nav.js` 已有逻辑：`/etf` 在已保存主题为 V1–V5 时 `location.replace('/etf/<theme>')`，默认主题留在旧页。
- 波动率 Tab / 锚点 / 页内说明 / 模块下拉统一改为 `/vol`：`public/site-config.js`（`TABS` href + `RAILS['/vol']`）、`public/nav.js`（`PAGE_GLOSSARY['/vol']`）、`public/index.html`、`public/etf-themed/common-modules.js`、`public/site-analytics.js`。
- `scripts/verify-ui.js` 旧页矩阵路由 `/` 改为 `/vol`。

### 2. 九紫离火新增 GOOGL 与 ANT

- `lib/lihuo.js` `LIHUO_ASSETS` 扩为 8 只：追加 `GOOGL`（谷歌 Alphabet，木火）与 `ANT`（Anthropic，Claude 大模型，纯火）。
- 日线采集链路：东财 `push2his` 主源 → 新浪美股日 K（`US_MinKService.getDailyK`，ANT 首日至今 21 条可得）→ Yahoo chart（`fetchYahooOhlc` / curl 代理回退）→ 东财实时报价 `push2.eastmoney.com/api/qt/stock/get` 兜底；接受 ≥2 条记录，不再要求 61 条。
- `calcAssetScore`：不足 20 日的新股，20 日涨幅 / 相对 QQQ 返回 `null`，仅按可得的均线位置计分；前端 `pctStr(null)` 显示 `--`。
- 页面文案与网格：`public/lihuo.html` / `public/lihuo.js` / `public/site-config.js` 去掉「六大」写死，标题/均分/对比图标题按 `assets.length` 动态显示；`.lh-assets-grid` 改为 `repeat(auto-fit, minmax(240px, 1fr))`。

### 3. TGA 核对结论

流动性页 `/liquidity` 已包含 TGA 监控：核心指标表「财政部一般账户 TGA」（代码 `WTREGEN`，FRED 周频）、最新值/上周值/变化、`释放 / 抽水` 标签、展开历史曲线，并参与 `Fed 净流动性 = WALCL − TGA − RRP` 与顶部四层放水/收水判定。本次无需新增。

## 四、验收结果

- `curl -i http://127.0.0.1:8787/` → `HTTP/1.1 302 Found`、`Location: /etf`；带 `?sharecode=ABC` → `Location: /etf?sharecode=ABC`；`/vol` → `200 OK`。
- `/api/health` → `{"ok":true}`；`/api/lihuo?refresh=1` → `errors: []`，8 只资产：GOOGL 282.49（+0.92%，20日 +3.61%，离火分 56）、ANT 155.07（+12.78%，20日 +59.59%，离火分 90，21 条日线），`fireIndex=63`。
- Playwright + 本机 Chrome：
  - 打开 `http://127.0.0.1:8787/` 最终落在 `http://127.0.0.1:8787/etf/cyberhud`（已保存 V5 主题）。
  - `/lihuo` 桌面 1440×900 与手机 390×844：8 张卡片（NVDA/SOXX/TSLA/SMH/META/MSFT/GOOGL/ANT），`scrollWidth === clientWidth`（溢出 0px），console error 0 / pageerror 0。
  - 点击 ANT 卡片展开 K 线面板，标题「Anthropic（ANT · Claude 大模型 · 离火之灵）日线走势 离火分 90/100 离火均分 63/100 · 相对QQQ 20日 +54.5%」，SVG 正常渲染。
  - 点击顶部「波动率」Tab 跳转 `/vol`，标题「美股波动率实时监控」，无错误。
