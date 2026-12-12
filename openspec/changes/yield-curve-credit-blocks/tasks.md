# 任务：收益率曲线 / 信贷周期 / 全行展开

## 一、后端数据

- [x] `fetchYahooChart(symbol)` 泛化，新增 `fetchMove()` 取 `^MOVE`
- [x] FRED 新增 `DGS1MO/6MO/1/2/5/30`、`DFII10`、`BAMLH0A0HYM2/BAMLH0A3HYC/BAMLC0A0CM`
- [x] `DGS3MO` / `DGS10` 观测扩到 260 条，供曲线与利差历史使用
- [x] `rateRow()` / `spreadSeries()` / `rawChange` 支持收益率、利差、OAS、MOVE 统一建模
- [x] 曲线 12 行：8 个期限 + 2Y–10Y / 5Y–10Y + TIPS + BEI
- [x] 信贷 4 行：HY / CCC / IG / MOVE
- [x] CDS 4 行 `❓` 占位，禁止人工快照
- [x] EURIBOR / 利差 / Buyback / 拍卖行补 `hist`
- [x] FRED 强制走代理、并发 3、失败重试 3 次
- [x] 快照新增 `curve / sovereign / credit / corpCds`
- [x] `/api/liquidity` 序列化结果缓存

## 二、前端

- [x] HTML 新增「美债收益率曲线」「信贷周期」两张卡片与两张 5 列 CDS 子表
- [x] `rowAttrs()` 统一 `liq-row` / `data-key` / `data-cols`
- [x] 顶部跨境 / 财政改用统一行模型，可点击
- [x] `allRows()` 汇总所有区块，刷新后保持展开
- [x] 展开区 colspan 跟随 `data-cols`
- [x] 无历史 / ❓ 行显示数据源缺口说明，不显示空图
- [x] 新增 27 个指标的 `LIQ_META` 与 `QQQ_IMPACT`
- [x] 「对 QQQ 的影响」整行浅蓝底 + 左蓝条高亮
- [x] CDS 子表列宽与手机端 min-width
- [x] 页脚数据来源与风险提示更新

## 三、验收

- [x] `?refresh=1` 返回 `errors: []`
- [x] 分段行数 cross 3 / fiscal 4 / curve 12 / sovereign 1 / credit 4 / corpCds 3
- [x] 连续两次接口 ~1.9ms（JSON 缓存）
- [x] 页面 5 卡、37 行、横向溢出 0
- [x] 逐块点击 8 个代表行均展开，colspan 4/5 正确
- [x] QQQ 行背景 / 左边框计算样式符合预期
- [x] 控制台 0 error / 0 warn

## 四、文档

- [x] `docs/REQ-2026-12-12-收益率曲线与信贷周期.md`
- [x] `openspec/specs/ui-layout/spec.md` 区块顺序、曲线/CDS 口径、全行展开与 QQQ 高亮
- [x] `openspec/specs/data-and-cache/spec.md` TTL、FRED 代理与重试、CDS 禁止人工录入、JSON 缓存
- [x] `docs/README.md` 索引
