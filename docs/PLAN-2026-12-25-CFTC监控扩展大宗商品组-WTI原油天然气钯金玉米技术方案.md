# CFTC 全球资产投机资金持仓监控扩展「大宗商品组（WTI原油 / 天然气 / 钯金 / 玉米）」技术方案

- 日期：2026-12-25
- 状态：技术方案 + 落地 Agent 执行提示词（未修改任何业务代码）
- 目标位置：**资金流与仓位 Tab → 模块「CFTC | 全球资产投机资金持仓」**（直接复用并配置化扩展现有 `public/cftc-speculative.{js,css}`，严禁复制第二套 UI 组件）
- 架构原则：遵循 `AGENTS.md` 零 npm 依赖、单一事实来源、配置驱动扩展（后续再加黄金/白银/铜/外汇等只需追加配置项，不改核心渲染逻辑）

---

## 一、核心差异：TFF（金融组）vs Disaggregated（大宗商品组）

本次新增的 4 个大宗商品品种属于 CFTC 的 **Disaggregated Futures Only（分拆持仓报告）**，与已落地的 4 个金融品种（TFF Futures Only）在官方数据源与投机口径上存在明确区分：

| 维度 | 金融资产组（已上线） | 大宗商品组（本次新增） |
|---|---|---|
| **涵盖品种** | 纳斯达克100、标普500、BTC、10年期美债 | **WTI原油、天然气、钯金、玉米** |
| **CFTC 报告类型** | `TFF Futures Only`（Traders in Financial Futures） | **`Disaggregated Futures Only`** |
| **投机资金口径** | `Leveraged Funds`（杠杆基金） | **`Managed Money`（管理基金）** |
| **官方年度 ZIP URL** | `https://www.cftc.gov/files/dea/history/fut_fin_txt_<year>.zip` | **`https://www.cftc.gov/files/dea/history/fut_disagg_txt_<year>.zip`**（包内 `f_year.txt`） |
| **Socrata API 兜底** | `https://publicreporting.cftc.gov/resource/gpe5-46if.json` | **`https://publicreporting.cftc.gov/resource/72hh-3qpy.json`** |
| **CSV 多空字段名** | `Lev_Money_Positions_Long_All` / `Lev_Money_Positions_Short_All` | **`M_Money_Positions_Long_All`** / **`M_Money_Positions_Short_All`** |
| **5 年分位口径** | 股指跨 2023 合并口径暂缺，BTC/10Y 美债完整 | **全部 4 个大宗商品均完整支持 5 年分位（~260 周）** |

---

## 二、新增 4 品种配置表（CFTC Disaggregated 合约代码）

| 展示名称 | 英文 / 交易所副标 | CFTC 合约代码 (`CFTC_Contract_Market_Code`) | 5 年分位 | 特殊说明 |
|---|---|---|---|---|
| **WTI原油** | `WTI-PHYSICAL · NYMEX` | `067651`（`CRUDE OIL, LIGHT SWEET - NEW YORK MERCANTILE EXCHANGE`） | 完整 5 年 | 实体交割 WTI 轻质原油主合约 |
| **天然气** | `NAT GAS · NYMEX` | `023651`（`NAT GAS NYME - NEW YORK MERCANTILE EXCHANGE`） | 完整 5 年 | Henry Hub 物理交割主合约 |
| **钯金** | `PALLADIUM · NYMEX` | `075651`（`PALLADIUM - NEW YORK MERCANTILE EXCHANGE`） | 完整 5 年 | 贵金属高弹性品种（常触发近 5 年极低排名提示） |
| **玉米** | `CORN · CBOT` | `002602`（`CORN - CHICAGO BOARD OF TRADE`） | 完整 5 年 | 农产品核心通胀锚 |

> **统一数据字段**：`Report_Date_as_YYYY-MM-DD`（报告日）、`M_Money_Positions_Long_All`（多头）、`M_Money_Positions_Short_All`（空头）、`Open_Interest_All`（未平仓量）；恒等式 `net = long - short`、`dNet = dLong - dShort`。

---

## 三、服务端配置化扩展与分层缓存设计

1. **配置化资产注册表**：
   - 将金融组（`group: 'financial'`, `reportType: 'tff'`）与大宗商品组（`group: 'commodity'`, `reportType: 'disagg'`）统一收口到同一份资产配置数组 `CFTC_ASSETS`；
   - 复用现有 Node 22 原生 `zlib` ZIP 解压与 CSV 解析器，仅按 `reportType` 路由年度 ZIP URL、Socrata 兜底 URL 与多空列名，**严禁复制两套解析与指标计算代码**！
2. **分层 SQLite 缓存与 TTL（同步登记到 `openspec/specs/data-and-cache/spec.md`）**：
   - 历史已封账前 4 年 Disaggregated ZIP：`kv('cftc-disagg-year-<year>')`，**TTL = 30 天**（历史年份不可变，首次拉取后几乎零上游请求）；
   - 当年 Disaggregated ZIP 与聚合快照 `kv('cftc-speculative-v1')`：**TTL = 6 小时**，启动预热，失败降级返回旧数据标 `stale: true` 不抛 500；
   - 容错隔离：金融组与大宗商品组通过 `Promise.allSettled` 并行拉取，单组上游异常不影响另一组正常展示。
3. **向后兼容的 API 结构**：
   - 在现有 CFTC 投机持仓接口返回中保留 `items`（兼容旧调用方），新增 `groups` 数组：
     ```json
     {
       "asOf": "2026-12-21",
       "prevDate": "2026-12-16",
       "stale": false,
       "groups": [
         {
           "id": "financial",
           "label": "金融资产",
           "scopeNote": "口径：Leveraged Funds；股指跨 2023 口径调整不报五年分位；来源：U.S. CFTC · TFF Futures Only",
           "items": [ /* 纳指100 / 标普500 / BTC / 10年期美债 */ ]
         },
         {
           "id": "commodity",
           "label": "大宗商品",
           "scopeNote": "口径：WTI原油、天然气、钯金、玉米均采用 Managed Money；来源：U.S. CFTC · Disaggregated Futures Only",
           "items": [ /* WTI原油 / 天然气 / 钯金 / 玉米 */ ]
         }
       ],
       "items": [ /* 合并全量 8 标的，向后兼容 */ ]
     }
     ```

---

## 四、共享前端组件扩展（`public/cftc-speculative.{js,css}`）

- **零重复实现**：完全复用现有单卡渲染函数（头部 KPI + 自动增减仓结论 + 近 5 年极值排名 + `01 净头寸变化拆解`双向柱状图 + `02 持仓明细`表 + `03 最近 52 周净头寸`万手 SVG 折线图与 rAF hover 浮层）；
- **分组展示与筛选**：
  - 在模块顶部新增简洁分组切换胶囊：**`全部 (8)` / `金融资产 (4)` / `大宗商品 (4)`**（默认选中 `全部` 按两组分节展示，每组下方显示各自对应的 `scopeNote` 口径注脚，清晰区分 `Leveraged Funds · TFF` 与 `Managed Money · Disaggregated`）；
  - 响应式保持桌面 4 列 / 中屏 2×2 / 手机 390px 单列，全主题 `--cs-*` 语义 token 对比度 ≥ 4.5，零横向溢出。

---

## 五、直接发给落地 Agent 的执行提示词

```text
请先完整阅读 `AGENTS.md` 以及方案文档 `docs/PLAN-2026-12-25-CFTC监控扩展大宗商品组-WTI原油天然气钯金玉米技术方案.md`，严格按 AGENTS.md 9 步开发流程与 G1–G8 门槛，在现有「资金流与仓位」Tab 的 CFTC 投机持仓模块中扩展「大宗商品组（WTI原油 / 天然气 / 钯金 / 玉米）」（零 npm 依赖、复用现有组件禁止复制）：

1. **建档与 OpenSpec**：创建 `docs/REQ-2026-12-25-CFTC监控扩展大宗商品组.md` 与 `openspec/changes/cftc-speculative-commodities/{proposal,tasks}.md`；更新 `openspec/specs/data-and-cache/spec.md` 登记 `fut_disagg_txt_<year>.zip`（前 4 年 30 天缓存、当年 6h）与 Socrata `72hh-3qpy.json` 兜底口径。
2. **服务端配置化扩展**：
   - 在现有 CFTC 投机持仓后端模块中将标的抽为配置化数组 `CFTC_ASSETS`（`financial` 组 TFF · `Leveraged Funds` + `commodity` 组 Disaggregated · `Managed Money`）；
   - 复用现有 ZIP/CSV 解析与指标计算函数，新增 Disaggregated 年度 ZIP (`fut_disagg_txt_<year>.zip`) 与 Socrata (`72hh-3qpy.json`) 采集路径，提取 `067651`（WTI原油）、`023651`（天然气）、`075651`（钯金）、`002602`（玉米）近 5 年 `M_Money_Positions_Long_All / M_Money_Positions_Short_All / Open_Interest_All`；
   - 全部 4 个大宗商品开启 `hasFiveYearPct: true`（计算多头/空头/净头寸 5 年分位与近 5 年极值排名），API 输出 `groups`（`financial` / `commodity`）并向后兼容保留 `items`；两组 `Promise.allSettled` 容错隔离，失败返回 `stale: true` 不抛 500。
3. **共享前端组件扩展（`public/cftc-speculative.{js,css}`）**：
   - 复用现有单卡与 SVG 折线图渲染逻辑，顶部新增 `全部 / 金融资产 / 大宗商品` 分组切换胶囊，按组渲染 4 列卡片与对应口径注脚（TFF `Leveraged Funds` vs Disaggregated `Managed Money`），全主题 `--cs-*` token 适配且对比度 ≥ 4.5。
4. **单测与双视口实测验收**：
   - 编写/补充离线单测校验 Disaggregated CSV 字段解析、`dNet === dLong - dShort`、4 个大宗商品 5 年分位与极值排名、单组失败容错隔离；
   - 重启 `node server.js`，冒烟校验 `/api/health` 与接口返回的 8 标的真实数据；Playwright 实测「资金流与仓位」Tab 桌面 `1440×900` + 手机 `390×844`：0 console error、0 pageerror、0px 横向溢出、分组切换与 52 周折线悬停正常；
   - 回填验收数据、勾选 `tasks.md`、更新 `README.md` 与 `AGENTS.md` 当日单行摘要，语义化 commit 并推送到 `main`。
```
