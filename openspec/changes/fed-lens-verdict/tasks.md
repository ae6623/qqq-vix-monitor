# 任务清单：顶部美联储放水/收水判定

## 1. 后端

- [x] `buildLens()`：数量方向 / 驱动源 / 资金价格 / 信用传导四层
- [x] 快照新增 `lens`（answer / tone / asOf / layers / note）
- [x] 净流动性最新与上期改为 WALCL 周三截面，`code` 标注「周三截面」
- [x] SOFR 行补 `digits: 2`，与 ticker 精度一致
- [x] 缺序列时输出「数据不足」，不硬编码答案

## 2. 前端

- [x] `<main>` 首块新增 `.lens-card`：答案徽章、四张小卡、结论句
- [x] `renderLens()` 渲染并接入 `render()`
- [x] 响应式：桌面 4 列 / ≤980px 2 列 / ≤560px 单列
- [x] 答案徽章与层状态按利好红、利空绿、混合灰、受阻琥珀着色

## 3. 规范与文档

- [x] `docs/README.md` 索引
- [x] `openspec/specs/ui-layout/spec.md` 区块顺序与判定口径
- [x] `openspec/specs/data-and-cache/spec.md` 净流动性周三截面说明

## 4. 验收

- [x] `/api/liquidity?refresh=1` errors=0，`lens` 四层齐全
- [x] 答案与四层数据一致：数量放水 + 信用受阻 →「数量放水 · 传导受阻」
- [x] 净流动性日期为周三；SOFR 表内 4.15% 与 ticker 一致
- [x] 桌面与 390×844 无横向溢出，console error = 0
- [x] 提交并 push main
