# 任务清单：多标的追赶与交叉预测算法重构与未来一周点位预测（etf-peers-projection-v2）

每完成一项立即勾选。

## 阶段一：规范先行与方案文档
- [x] 执行 `git pull --rebase` 并完整审阅 `docs/多标的追赶与交叉预测模块.md` 与示例 SVG
- [x] 编写 `docs/REQ-2026-12-20-多标的追赶与交叉预测算法重构与未来一周预测.md`（含可识别性矩阵、数学规格、编码提示词）
- [x] 编写 `openspec/changes/etf-peers-projection-v2/{proposal,tasks}.md`（含放弃的方案）
- [x] 先行更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/etf-themed/spec.md` 中冲突的旧公式与 `hist` OHLC 契约

## 阶段二：服务端数据底座与校准预测引擎（D1 + D2）
- [x] 新建 `lib/cn-calendar.js`：实现 2024–2027 中国 A 股法定节假日日历、`isCnTradingDay`、`nextCnTradingDates`、`tradingDayGap`
- [x] 新建 `lib/etf-projection.js`：
  - [x] Garman-Klass OHLC + 隔夜跳空 EWMA 时变波动率与指数分组（NDX / NDXT）经验贝叶斯收缩漂移
  - [x] 640 日 Walk-Forward 样本外 Split-Conformal 分位数校准（输出 `T+1..T+5` 逐日 `q10/q50/q90`、`chgLowPct/chgHighPct`、`upProb` 及回测 `coverage80 / brier / ece / maeImprovePct`）
  - [x] 3 日 Embargo 无前视今日阶段顶底逻辑回归概率（`topProb / bottomProb`）、收盘/盘中交叉概率与真实溢价波动状态
  - [x] 分层收缩 AR(1)/OU + 800 对偶路径 Brownian Bridge 首达交叉概率引擎（输出 `pairs[]` 与 `weekForecast` 完整契约，含缺失数据降级兜底）
- [x] 升级 `lib/etf-peers.js`（及 `lib/etf.js` 外生参数透传）：拉取 640 日腾讯日 K、在 `nasdaqEtfs.hist` 保留 `o/h/l` OHLC（维持 250 日主图窗口）、每日 15:00 落库真实 IOPV 收盘溢价 `etf-peers-iopv-close-v1`、输出 `nasdaqEtfs.projection`

## 阶段三：前端算法统一与未来一周预测图/列表渲染
- [x] 升级 `public/etf-peers.js` 核心算法：
  - [x] 接入 A 股法定节假日日历替换纯周末 `nextBusinessDates`
  - [x] 将 `detectPairEvents` 改为对称的两两价差去趋势残差 ZigZag（交换 A/B 拐点日期不变）
  - [x] 升级 `predictPairTrajectory` 与 `analyzePair`：修复 `phi <= 0.05` 误判发散、引入分层收缩 + 对偶 Brownian Bridge 首达模拟、统一配对卡「追平估算 / 20日再相遇概率 / 下一次相遇预测」单一数据源，修复 `-0.00pp` 负零与硬编码颜色
- [x] 在 `#etpProject` 内新增渲染 `#etpWeekForecast`（严格对齐示例 SVG 与 7.2.1 / 9.7 要求）：
  - [x] 已选标的未来 5 个交易日价格扇形小图（`T` 锚点、`q50` 折线、`q10–q90` 80% 区间阴影带、逐日点位与 `涨 XX%`、悬停 `[预测]` Tooltip）
  - [x] 聚焦配对未来 5 日首次交叉概率柱状图（当日 + 累计）与右侧周五目标点位 / 今日顶底交叉诊断 / 样本外校准指标面板
  - [x] 底部固定核心 3 只（513100 / 513300 / 159509）未来 5 日逐日预测列表（点位 / 80% 区间 / 当日涨跌范围 / 上涨概率 + 周五汇总，与扇形图及 Tooltip 严格同源，空数据优雅降级不空白）
  - [x] 同步更新 `.etp-project-foot` 口径声明，使其与真实运行代码 100% 一致
- [x] 更新 `public/etf-peers.css`：新增 `.etp-week-*` 桌面/手机响应式布局与全主题（默认暗色 + V1–V5，含浅色对比度 ≥ 4.5、V4 纯黑白灰零黄色）样式
- [x] 为核心列表新增点击展开/聚焦未来一周预测折线图 `#etpWeekChartPanel`（标题与单元格点击、图例聚焦、锚点/预测 Tooltip、单标的降级与 `projection` 缺失兜底、指标切换后状态保持）

## 阶段四：回测验证、浏览器双视口实测与发布门槛（G1–G8）
- [x] 运行 640 日真实数据 Walk-Forward 样本外回测与单测（校验对称性、零前视、节假日跳过、80% 区间覆盖率 75%–85%、Brier 优于/不劣于基线、空数据降级不报错）
- [x] 重启本地服务验证 `/api/health` 与 `/api/etf`（`nasdaqEtfs.hist.byCode[*].o/h/l` 与 `nasdaqEtfs.projection.weekForecast` 完整无 `NaN`）
- [x] 使用 Playwright 实测全部 6 条 ETF 路由 × 桌面 `1440×900` / 手机 `390×844`（含既有 `#etpProject` 回归断言 + 未来一周 15 点扇形图 + 15 格核心列表同源一致性 + 空数据注入降级测试 + 0 溢出 + 0 console error；另含单标的降级 2 例与 `projection` 缺失兜底 2 例，合计 16/16 通过）
- [x] 回填实测回测数据与浏览器验收表至 `REQ`，勾选全部 `tasks.md`，更新 `README.md` 与 `AGENTS.md` 同日单行摘要，语义化 commit 并 push
