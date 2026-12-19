# 任务清单：纳指 ETF 价格预测 V2 升级（etf-forecast-v2）

详细技术规格、接口字段映射与数学公式以 `docs/REQ-2026-12-20-纳指ETF价格预测V2升级方案.md` 为准。每完成一项立即勾选。

## 阶段一：准备工作与规范核对
- [x] 执行 `git pull --rebase` 确认工作区干净
- [x] 阅读 `docs/REQ-2026-12-20-纳指ETF价格预测V2升级方案.md`、`openspec/specs/components/spec.md`、`openspec/specs/etf-themed/spec.md`、`openspec/specs/visual-design/spec.md`

## 阶段二：服务端数据源采集与停牌检测（`lib/etf.js`）
- [x] 扩展 `fetchEastmoneySpot()` 请求 `fields` 增加 `f292` 交易状态码（不影响 V1 现有字段）
- [x] 实现 `fetchNq00yQuote(usCloseBjtStr)`：东财 `103.NQ00Y` `stock/get` 实时价 + `trends2` 美股常规收盘时刻（取自 `105.QQQ` `f80`）分钟锚点计算盘后纯增量 `postUsCloseDeltaPct`，失败回退新浪 `hf_NQ`
- [x] 实现 `fetchQqqExtendedQuote()`：新浪 `usr_qqq` 主源（提取 `f[1]/f[21]/f[22]/f[24]/f[26]/f[27]/f[28]/f[37]` 并识别 `post/overnight/pre/regular` 时段）+ 腾讯 `usQQQ` 扩展盘口中间价兜底
- [x] 实现 `fetchEastmoneyIntradayTrends(secid)`（工作日 `09:30` 后拉取 3 只核心 ETF 当日 1 分钟分时）与 `etf-intraday-ticks-v2` 本地盘中快照缓冲
- [x] 实现 `detectEtfHalt(...)` 四级停牌判定（H1 交易所状态位 / H2 跨日日 K 滞后 / H3 连续 $\ge 15$ 分钟零成交横线 / H4 快照差分兜底）及复牌自动解锁逻辑

## 阶段三：服务端 V2 预测模型与独立快照（`lib/etf.js`）
- [x] 实现 `buildForecastV2(...)`：
  - [x] QQQ 夜盘增量与 `NQ00Y` 盘后增量按新鲜度 + 成交量动态加权融合（含 `>0.80%` 薄盘口分歧毛刺保护）
  - [x] 60 日实测贝叶斯收缩 Beta + `USD/CNY` 汇率联动 + 盘前快照冻结（防止盘中篡改当日开盘预判基准）
  - [x] 动态溢价 `premiumZ60` 连续弹性与日内 OU 均值回归收盘修正
  - [x] 盘中 $p^{0.85}$ 实价锚定与 $\sqrt{1-p}$ 波动锥区间收敛
  - [x] 停牌标的短路锁定：停牌期间预测结果直接锁定为停牌价 / `haltChgPct`（理论值存入 `shadow*`）
- [x] 实现 `etf-forecast-snapshots-v2` 与 `etf-live-hourly-v2`（10:00–15:00 小时历史，9 点前自动回退上一交易日 V2 历史）独立落库
- [x] 在 `collect()` 返回值中并列挂载 `forecastV2`，确认原 `forecast`（V1）输出字节级兼容不退化

## 阶段四：前端共享组件双面板升级（`public/site-forecast.{js,css}` & `public/etf.js`）
- [x] 重构 `public/site-forecast.js`：将单面板渲染抽为内部 `renderPanel(panelEl, fc, etfs, panelOpts)`，在同一容器内持久化渲染 `V1`（上）与 `V2`（下）两个 `.sfc-panel[data-sfc-ver]`，各自独立绑定 `ChartZoom` 与 `<details>` 状态，零重复 `id`
- [x] 实现 V2 专属头部徽标栏（`V1` / `V2` 标注 + QQQ 夜盘 / `NQ00Y` 实时状态胶囊）、V2 依据列文案及停牌单元格 `.sfc-num.halted` + `停牌锁定` 胶囊展示；`refreshEtfForecast` 签名纳入 `data.forecastV2`
- [x] 更新 `public/site-forecast.css`：补齐 `.sfc-panel`、`.sfc-ver-bar`、`.sfc-ver-badge.{v1,v2}`、`.sfc-halt-pill` 及全主题 `--sfc-v1-* / --sfc-v2-* / --sfc-halt-*` 变量（浅色主题对比度 ≥ 4.5，V4 `tqqq` 纯黑白灰零黄色）
- [x] 更新 `public/etf.js`：`renderForecast` 透传 `forecastV2`；每日复盘折叠区内 `#etfFcGrid` 分标的卡片补充 V2 区间/停牌锁定对照行

## 阶段五：测试验收、沉淀规范与提交（G1–G8）
- [x] 运行 `node -e` 纯函数单测验证双擎融合与停牌 4 大场景（全天停牌 / 早盘临停后复牌 / 盘中临停 / 活跃横盘不误判）
- [x] 启动本地服务验证 `/api/health` 与 `/api/etf`（`forecast` 与 `forecastV2` 字段完整、无 `NaN`）
- [x] 使用 Playwright 实测全部 6 条 ETF 路由（`/etf?theme=default` + 5 主题页）× 桌面 `1440×900` / 手机 `390×844`：0 console error、0 pageerror、0 重复 ID、0 横向溢出、V1/V2 缩放互不干扰、停牌模拟渲染正常
- [x] 将实测验收数据回填至 `docs/REQ-2026-12-20-纳指ETF价格预测V2升级方案.md` 第四节，状态改为「已实现」
- [x] 更新 `openspec/specs/data-and-cache/spec.md`、`openspec/specs/components/spec.md`、`openspec/specs/etf-themed/spec.md`，以及 `README.md` 和 `AGENTS.md` 更新说明表（同日仅一行）
- [x] 检查 `git status` 无临时/运行时文件，按语义化 commit 提交并推送
