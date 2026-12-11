# Release 1.0.0

- 发布日期：2026-12-11
- 版本：`v1.0.0`（`package.json` 版本同步为 `1.0.0`）
- 在线演示：https://luoyu.app.workbuddy.host/?sharecode=OAILIT5XPP
- 源码：https://github.com/ae6623/qqq-vix-monitor/tree/v1.0.0

## 这个版本包含什么

首个正式发布版本，包含波动率总览与 M5+ 策略两个页面，以及配套的协作文档体系。

### 功能

- **波动率总览（`/`）**：CNN 恐惧贪婪指数仪表盘 + 120 天走势（悬停按五档评级着色）、VIX × QQQ 双轴叠加、QQQ/SPY/VIX/VVIX/VXN/期限结构六张报价卡、日内分钟线、告警与规则
- **M5+ 策略（`/m5`）**：2 技术灯 + 3 宏观灯四档仓位信号、收盘核对清单（徽章 + 大值 + 明细三层结构、明晚线、FRED 观测日期）
- **数据源**：Yahoo Finance（QQQ/SPY/TQQQ/SGOV/^VIX）、CNN Fear & Greed、FRED（DFF/BAA10Y/DFII10）

### 工程

- 零 npm 依赖，Node.js 22+ 直接运行，用到内置 `node:sqlite`
- SQLite 持久化 + 内存缓存 + single-flight + stale-while-revalidate，首屏 0.83s、接口 1–4ms
- 分层 TTL（波动率 30 分钟 / 情绪 10 分钟 / 日线 12 小时 / 分钟线 30 分钟 / M5+ 状态 2 分钟）
- IP 限流 + 并发上限，防 DDOS
- `data/seed/` 只读数据基线，首次部署缺失时自动恢复，不联网也有真实数据

### 品牌

- 顶栏落雨 Logo（`public/logo.png`，取自 reader.js-dev.cn favicon）+ 金色圆点，桌面/手机两页统一

## 发布包

| 文件 | 内容 |
|---|---|
| `qqq-vix-monitor-1.0.0.tar.gz` | 完整源码（含 `data/seed/` 种子基线、docs、openspec） |
| `qqq-vix-monitor-1.0.0.zip` | 同上，Windows 方便解压 |

包内**不含**运行时产物（`dashboard.db`、`raw-*.txt`、`state-cache.json`、调试截图），首次启动会从种子基线自动恢复。

## 快速开始

```bash
# 解压后
node server.js
# 打开 http://localhost:8787/  （波动率总览）
# 打开 http://localhost:8787/m5 （M5+ 策略）
```

要求 Node.js **22+**（`node:sqlite` 需要 22 及以上）。不会联网也能显示种子数据；联网后自动更新。

## 校验

- `git tag v1.0.0` 指向 `5f8cd25` 之后的发布提交
- Release 仅提供源码包，无构建产物（项目本身无构建步骤）
- 打包清单经 `git archive` 导出，只含版本控制内的文件

## 文档地图

- 协作契约：[`../AGENTS.md`](../AGENTS.md)
- 需求记录：[`./README.md`](./README.md)
- 变更提案与规范：[`../openspec/README.md`](../openspec/README.md)
