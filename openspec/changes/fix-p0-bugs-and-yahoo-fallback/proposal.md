# Proposal: 全站 P0 真 Bug 修复与五大 Tab 数据源去 Yahoo 单点拦截升级

- **Change ID**: `fix-p0-bugs-and-yahoo-fallback`
- **日期**: 2026-12-26
- **状态**: 已实现

## 一、背景与目标

对全站 10 个 Tab 做实盘数据巡检后，一次性根治：
1. `rally-driver-v1` 与 `chandong-sym-QQQ` 解包路径错误导致的 `WorldState` 与大脑漏读/漏报（84% 伪反弹预警未触发）；
2. `lib/qqq-top3-strategy.js` 使用对象 `last` 索引数组导致的 `longCount === 0` 与 `MA20（—）` Bug；
3. `institutional` / `liquidity` / `fed` / `buybacks` / `cta` / `commodities` 裸调 Yahoo 被 HTML 拦截导致的 30+ 报错与 `USD/JPY ❓`、`DXY --` 缺数。

## 二、核心设计决策

1. **多源降级统一收口到 `lib/data/market-hub.js`**：美股与外汇/美元指数/美债代理统一下沉到 `market-hub` 与 `liquidity.js` 单一适配函数，禁止各业务模块散落写死爬虫。
2. **严守纳指 ETF V1 冻结红线**：本次完全不触碰 V1 预测核心算法。

## 三、放弃的方案与理由

1. **方案 B：在前端页面隐藏报错和 `--`/`❓`**
   - **放弃理由**：掩耳盗铃，违背诚实数据口径；应从服务端数据源彻底切到境内可直连的腾讯/新浪/FRED 官方多源。
2. **方案 C：给每个业务模块各自写一份 FRED/腾讯抓取函数**
   - **放弃理由**：违反 `AGENTS.md` 单一事实来源铁律，会产生多份重复实现；统一复用 `marketHub.getDailyBars` 与 `fetchFred`。

## 四、风险与回滚

- **风险**：FRED `DTWEXBGS`（广义贸易加权美元指数，约 ~120–130）与 ICE `DXY`（约 ~100–110）绝对点位有 ~15% 尺度差，但 20日/周变幅方向高度一致（相关度 > 0.92）。标注来源 `FRED DTWEXBGS (DXY代理)` 保持诚实口径，且仅作为 Yahoo `DX-Y.NYB` 不可用时的兜底。
- **回滚**：单 commit 原子回滚。
