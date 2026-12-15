# 需求记录：README 补全全站模块介绍、截图与更新说明倒序

- 日期：2026-12-15
- 状态：已实现

## 一、用户原始诉求

> 补充readme内容，已经比第一版增加了很多东西，各个模块和介绍截图都放进去

> 更新说明，时间倒序

## 二、问题根因

- 根目录 `README.md` 仍停留在第一版「两页效果」（波动率总览 + M5+ 策略）描述，架构、接口、数据来源也只覆盖最初容量；实际站点已扩展到 11 个模块。
- `docs/screenshots/` 只有 `01-volatility-overview.png` 与 `02-m5-strategy.png` 两张旧截图，其余模块没有介绍配图。
- `AGENTS.md` / `README.md` 的「更新说明（精简版）」按日期正序排列，最新迭代在表格底部，查看不便。

## 三、解决方案

- 用本地 `node server.js` + Playwright（本机 Chrome，无头）以 1440×900 视口逐页采集 11 个模块真实截图到 `docs/screenshots/`：
  - `01-volatility-overview.png`、`02-m5-strategy.png`、`03-leading-monitor.png`、`04-nasdaq-etf.png`、`05-institutional.png`、`06-global-liquidity.png`、`07-cta-momentum.png`、`08-commodities.png`、`09-fed-rate-path.png`、`10-treasury-buybacks.png`、`11-lihuo.png`。
- 重写 `README.md`：
  - 新增「全站模块一览」（11 个路由与定位）；
  - 新增「模块介绍与截图」逐模块放图并列出核心功能；
  - 更新架构图与 `lib/` 模块清单、缓存分层、完整 API 路由、数据来源表、项目结构；
  - 版本徽标更新为 v1.16.0。
- `README.md` 与 `AGENTS.md` 的「更新说明（精简版）」改为按日期倒序（最新在上），并明确后续每次迭代在表格顶部追加。
- 无运行时代码改动，保持零第三方依赖；不提交运行时临时文件。

## 四、验收结果

- 11 张截图均存在且为真实页面 1440×900（1440×900 视口采集，File 大小 300KB–500KB）；README 内 11 个相对图片链接全部存在。
- 截图采集脚本反馈各页 `.liq-loading=0`、console pageerror 0；`/`、`/m5`、`/leading`、`/etf`、`/institutional`、`/liquidity`、`/cta`、`/commodities`、`/fed`、`/buybacks` 在 1440 视口 `scrollWidth === clientWidth`（1440）；`/lihuo` 存在原有跑马灯轨道 24px 溢出（非本次文档改动引入，本次不扩大范围修复）。
- 表格顺序确认：`README.md` 与 `AGENTS.md` 的 2026-12-15 行均位于 2026-12-14 之前，最新在上。
- 无代码变更，未引入 npm 依赖 / 构建工具。
