# Release 1.3.0

- 发布日期：2026-12-29
- 版本：`v1.3.0`（`package.json` 同步为 `1.3.0`，全站 `APP_VERSION` 同步为 `v1.3.0`）
- 在线演示：https://qqq-luoyu.app.workbuddy.host/?sharecode=4YNRSKESKE
- 源码：https://github.com/ae6623/qqq-vix-monitor/tree/v1.3.0

## 这个版本包含什么

自 Release 1.2.0 以来累计 300+ 提交，覆盖架构重构、模块重组、策略与数据源修复、部署运维能力。

### 架构与全站体验

- 服务端分层重构：统一数据底座（`lib/data/*`）、统一策略层（`lib/strategies/*`）、统一 HTTP 客户端与缓存层；前端统一 `window.App` 运行时（DOM / API / 事件总线 / UI 原语 / SVG 图表 / 时间轴缩放）。
- 零构建资产包与统一壳层：旧页与五主题页共用共享壳层、39 个共享组件、Brotli/Gzip 与 ETag 缓存；共享顶栏精简为纯 Logo + 右上角版本徽标，新增 Aa 视图偏好与共享页脚数据源状态点。
- 导航与模块重组：全站按分析师视角收敛 Tab 与模块，`/m5` 策略风控升级为 6 组瀑布流卡片与首屏模块 0 红/绿 B/S 信号大屏；新增 A股监控 Tab（iframe 嵌入）。
- 视觉与主题统一：涨红跌绿、语义 Token 化、五风格主题页一致性、桌面 1440 / 手机 390 响应式与对比度治理。

### 策略与数据

- 相似 K 线形态匹配与关键点位推演：全站共享日 K / 15m 模块、默认未来 5 日、解释语义着色、压力绿/支撑红线、横纵缩放与时间轴；修复三只纳指 ETF 日线收盘后不更新（curl 优先、交易日 15:05 新鲜度、腾讯失败新浪兜底、stale 60 秒短重试）。
- 纳指 ETF 预判与策略：V2 盘前实时预判、休市日境内定价、溢价走势半参数 OU 与相似波段引擎、QQQ 三大稳健策略四档阶梯波段、多策略回测与实盘加减仓引擎。
- 策略与风控：禅动美股买卖点系统（预 B / 预 S / 确认信号、大盘买卖力道 2.0）、16 年策略回测库、全池扫描与风控计划。
- 数据源与 AI 运维：PL/PA 期货改用腾讯源并归档旧告警；QQQ 扩展时段新增 Webull/CNBC 免登备源；AI 哨兵（DeepSeek 可选、未配即关闭零 Token）、企业微信推送、数据源自愈与失败恢复。

### 部署与备份

- 接口推送式热更新部署与失败自动回滚、平台托管 watchdog 与零 Token 线上版本自愈巡检。
- 数据库持久快照（部署前自动、每日定时、手动触发、保留策略与下载校验）。
- 仓库内置一键部署命令 `node scripts/deploy-live.js` 与 Gemini 部署 skill（令牌自动从环境/本机配置读取，不入库、不打印）。

## 发布包

| 文件 | 内容 |
|---|---|
| `qqq-vix-monitor-1.3.0.tar.gz` | 完整源码（含 `data/seed/` 种子基线、docs、openspec） |
| `qqq-vix-monitor-1.3.0.zip` | 同上，Windows 方便解压 |
| `SHASUMS256.txt` | 以上资产的 SHA-256 校验值 |

发布包由 `git archive v1.3.0` 导出，仅含版本控制内文件；**不含** `.env`、`data/dashboard.db`、运行时缓存、日志与真实密钥。首次启动会自动从只读种子 `data/seed/` 恢复基线数据。

## 快速开始

```bash
# 解压源码包后
node server.js
# 打开 http://localhost:8787/
```

要求 Node.js **22+**，零第三方依赖，无需构建。

## 校验

- `git tag v1.3.0` 指向发布提交
- Release 资产提供 tar.gz / zip 与 `SHASUMS256.txt`
- 源码包解压后以临时端口启动，`/api/health` 返回 200

## 文档地图

- 协作契约：[`../AGENTS.md`](../AGENTS.md)
- 需求记录：[`./README.md`](./README.md)
- Release 1.2：[`./RELEASE-1.2.0.md`](./RELEASE-1.2.0.md)
- 变更提案与规范：[`../openspec/README.md`](../openspec/README.md)
