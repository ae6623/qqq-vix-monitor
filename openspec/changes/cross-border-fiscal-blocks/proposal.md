# 提案：跨境流动性与财政期限调节两块

- 状态：已实现
- 日期：2026-12-12

## 为什么做

用户提供了新的监控指标体系，要求在流动性页最上方增加两个块：

1. 跨境美元流动性（欧美短端 / 离岸溢价）：3M EURIBOR、欧美 3M 短端利差、美元便利收益；
2. 财政期限调节 · 买长卖短：长端 Buyback 规模、Buyback 期限分布、10Y 拍卖 Tail、10Y 拍卖 Indirect Bids。

同时修掉三处体验问题：页面宽度比其余两页窄、展开图没有鼠标滑动读数、展开解读缺少对 QQQ 的影响判断。

## 设计决策

- **数据源本地化、零依赖**：东财 EURIBOR、财政部 experimental API、TreasuryDirect TA_WS 均为 HTTPS JSON，沿用 `curlGet()`，不引入 npm 包。
- **利差同日配对**：EURIBOR 与 DGS3MO 只在同一天都有观测时相减，禁止跨日。
- **便利收益用状态行**：SOFR−EFFR 没有稳定公开的 convenience yield 序列，按参考文档以 >30bp 作为结构性收紧阈值，展示「已触发/未触发」，不伪造连续数值。
- **Tail 用 DGS10 近似 WI**：没有公开 when-issued 报价，用拍卖日 10Y 收盘价近似，页面明示「近似」，不伪装精确。
- **事件型数据最新/上一次**：Buyback 与拍卖不是日频序列，不提供曲线展开，只给最近两次；现金管理买回单独在含义列注明。
- **FRED 并发闸门**：新增 DGS3MO/DGS10 后共 12 条 FRED 序列，加入 4 路并发限制，避免成批超时回退 stale。
- **展开图交互复用既有模式**：直接照搬波动率页的十字线 + `.chart-tip` + rAF + rect 缓存 + touchmove 方案，不另造一套。
- **QQQ 影响按方向取文案**：`QQQ_IMPACT[key] = { up, down }`，随本次变化方向切换，避免静态一句话。

## 放弃的方案

| 方案 | 放弃原因 |
|---|---|
| EURIBOR 走 FRED / ECB SDW | FRED 无该日频序列（搜索计数 0）；ECB `FM.D.U2.EUR.RT.MM.EURIBOR3MD_.HSTA` 返回 404 |
| 拍卖走 Fiscal Data `auctions_query` | v1 数据滞后到 2026-10-22，v2 接口 404，无法支撑「最新一次拍卖」 |
| Buyback 走 Fiscal Data 数据集 | 公开数据集不含买回，v1/v2 全部 404；只能走 TreasuryDirect 页面用的 experimental 接口（公开只读头） |
| 精确 when-issued 报价 | 无免费公开源（DTCC/Markit/ICE 付费），改用 DGS10 收盘近似并明确标注 |
| 把新指标塞进核心表 | 语义与列口径不同（事件型/状态行），会破坏原有「最新/上周/变化」的一致性 |
| 给两个新块做独立历史曲线 | Buyback/拍卖是事件型，稀疏且不连续，画折线会误导；只给最近两次 |
| 用 `preserveAspectRatio="none"` 压扁图表 | SVG 文字会被纵向拉伸变形（既有踩坑），保持等比缩放 |
| 为 QQQ 影响新增表格列 | 展开区已有三段解读，新增第四段即可，列宽有限且手机上会挤爆 |

## 风险与回滚

- **东财接口变更**：`RPT_IMP_INTRESTRATEN` 若改版会导致 EURIBOR 缺失；该行单独缺失，不影响核心表，`errors` 可见。
- **财政部实验接口凭据轮换**：前端公开头若失效，Buyback 两行缺失；利差与拍卖不受影响。
- **DGS10 近似偏差**：12/08 实测 -3.3bp vs 参考 -0.9bp，方向（stop-through）一致；页面已标注近似。
- **回滚**：删除 `snapshot.cross/fiscal` 与顶部两张卡片即可，核心表逻辑零改动。
