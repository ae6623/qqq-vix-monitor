# Proposal: 工厂大脑指标预警与技术运维双模块拆分及全自动拉新自愈

- **Change ID**: `brain-alerts-ops-split-autoheal`
- **日期**: 2026-12-26
- **状态**: 已实现

## 一、背景与目标

解决用户对工厂大脑的两点核心痛点：
1. 技术问题（`ops` 缓存陈旧/数据源降级）与大盘业务指标预警（`risk`/`signal`/`conflict`/`plan_trigger`）混在同一区域导致交易信噪比低；
2. 陈旧缓存出现后不应等人工手动点击「一键自愈刷新」，服务端应第一时间后台自动拉取最新数据并自动归档，同时消除服务刚启动 22s 时误报「已陈旧 8333 分钟」的冷启动噪音。

## 二、核心设计决策

1. **非阻塞全自动主动拉新（Proactive Auto-Heal）**：在 `lib/ai/autopilot.js` 实现带 5 分钟单模块冷却 + Single-Flight 的 `triggerProactiveAutoHeal()`，巡检和页面访问均自动后台拉新，前端展示全自动状态并在拉新中自动静默刷新一次，无需人工介入。
2. **业务预警与技术运维物理分栏**：`/factory` 拆为 `#facAlertsSection`（纯大盘指标预警）与 `#facOpsSection`（纯技术运维自愈），历史已自愈记录默认折叠收纳。
3. **100% 向后兼容**：`buildFactoryState()` 保留 `alerts` 全量字段供既有单测消费，同时新增 `marketEventAlerts`、`opsAlerts`、`opsAutoHeal`。

## 三、放弃的方案与理由

1. **方案 B：在 GET `/api/ai/factory` 请求里同步 `await` 拉完所有陈旧缓存再返回**
   - **放弃理由**：多个外部数据源同步拉取需 5–20 秒，会严重拖慢首屏体验；采用 fire-and-forget 后台非阻塞拉新 + 前端状态条提示与 8s 自动静默复刷兼顾首屏毫秒响应与全自动体验。
2. **方案 C：直接删掉技术运维告警展示**
   - **放弃理由**：当某个上游源真正连续多次拉新失败时仍需可观测性，将其独立为「技术链路与全自动自愈中心」并默认折叠历史已自愈记录是最平衡的架构。

## 四、风险与回滚

- **风险**：高频访问 `/api/ai/factory` 可能反复触发拉新导致上游限流。通过每模块 5 分钟 `lastAutoHealAt` 冷却 + `inflightAutoHeals` 去重集合严格限频，绝不产生上游风暴。
- **回滚**：单 commit 原子回滚。
