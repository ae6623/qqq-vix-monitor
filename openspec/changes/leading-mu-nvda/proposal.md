# Proposal：纳指监控半导体模块增加 MU/英伟达联动与 Mag7 增加 MU（leading-mu-nvda）

- 状态：已实现
- 日期：2026-12-17

## 为什么做

用户需要在「半导体先锋 · SOXX 与 SOXL 联动」里看到美光 MU、英伟达 NVDA 与 SOXX/SOXL 的联动关系，并在「科技七巨头（Mag7）趋势站位」里增加美光 MU，用于观察存储/算力主线与半导体板块、纳指权重的相对强弱。

## 设计决策

- 复用既有 `/api/leading` 30 分钟快照与 Yahoo 日线采集：`SYMBOLS` 增加 `MU`（`NVDA` 已在列表但仅用于 Mag7，本次同时纳入半导体模块分析），不新增接口、不新增 TTL，失败降级旧快照逻辑不变。
- 半导体模块：
  - `semi.cards` 增加 MU、NVDA 两张标准指标卡（使用现有 `analyzeSeries` 口径，顺序 SOXX/SOXL/SMH/MU/NVDA/QQQ），前端 6 卡网格。
  - 新增 `semi.linkage`：对 MU、NVDA 分别计算与 SOXX、SOXL 的 60 日同日收益相关系数，以及 5 日/20 日相对 SOXX 超额收益，前端在半导体模块内单独渲染「成分股联动」区域和归一化折线（与 SOXX/SOXL/QQQ 同图叠加）。
- Mag7：`MAG7` 数组追加 `{ symbol: 'MU', name: '美光' }`，共 8 只；指标计数与规则阈值按 `mag7.length` 动态化（`ceil(N*0.7)` 判共振、`floor(N*0.3)` 判掉队；MA60 同理展示），页面标题保留 Mag7 并标注「含美光 MU（8 只）」。
- 采集修复：排查接口挂起时发现 `lib/liquidity.js` 的 `curlGet` 直连回退仍被 curl 隐式继承的 `HTTPS_PROXY` 走代理，导致 FRED 超时；直连参数插入 `--noproxy '*'` 后恢复。

## 放弃的方案

1. **新增独立接口 `/api/leading/linkage`**：同一份日线数据被重复采集/缓存，违反缓存单一来源；直接扩展既有快照返回最省资源。
2. **只改前端用已有 SOXX/NVDA 数据硬拼 MU**：MU 日线未采集，前端无法凭空计算；必须在后端采集并派生。
3. **把 MU 从 Mag7 数组中拆出单独数组**：用户明确要求在「Mag7 趋势站位」模块里展示，拆开会形成两套渲染与计数逻辑；直接追加进 `MAG7` 并动态分母。
4. **相关系数用价格水平相关**：价格趋势相关会因同涨同跌虚高，采用 60 日同日收益率 Pearson 相关系数（与现有 `sameDayCorr60` 同口径）。

## 风险与回滚

- 风险：Yahoo 新增 MU 采集失败导致快照整体失败。现有 `collect()` 逐标的收集错误，仅核心 `QQQ/SOXX/SOXL` 缺失才抛错；MU/NVDA 缺失时卡片/联动自动过滤，不影响核心模块。
- 风险：Mag7 阈值口径变化影响预判。按 8 只比例调整并同步规则文案；验收对比接口数值与页面一致。
- 回滚：revert 本 change 提交即可，缓存键未变更，旧快照仍可读。

## 验收命令

```bash
node server.js
curl -s http://127.0.0.1:8787/api/leading
node scripts/verify-ui.js --base=http://127.0.0.1:8787
```
