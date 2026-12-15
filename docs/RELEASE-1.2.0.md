# Release 1.2.0

- 发布日期：2026-12-15
- 版本：`v1.2.0`（`package.json` 版本同步为 `1.2.0`，页脚 `APP_VERSION` 同步为 `v1.2.0`）
- 在线演示：https://luoyu.app.workbuddy.host/?sharecode=OAILIT5XPP
- 源码：https://github.com/ae6623/qqq-vix-monitor/tree/v1.2.0

## 这个版本包含什么

从 Release 1.1 的两页（波动率总览 + M5+ 策略）扩展为 **11 个模块** 的全站监控台，并补齐全站设置、配置持久化与数据缓存。

### 模块

1. **波动率总览（`/`）**：CNN 恐惧贪婪指数、VIX × QQQ 双轴叠加、关键报价卡、VIX 期限结构、日内分钟线、告警规则
2. **M5+ 策略看板（`/m5`）**：2 技术灯 + 3 宏观灯、左侧试仓共振、五档仓位、收盘核对清单、自动价位与模拟账本
3. **纳指先行监控（`/leading`）**：四维先行预判、SOXX/SOXL 半导体联动、市场广度、跨市场先行与估值压制、Mag7 站位
4. **纳指 ETF 监控（`/etf`）**：513100 / 513300 / 159509 溢价/申赎/拥挤度综合判定；开盘/收盘/实时预判表与复盘；5 日杀溢价评估卡（动态公允价值、逻辑回归门控 + 历史类比回测概率、目标价位、最大回撤与路径相似）；动态公允价值/传导/归因分析；条件统计与替代 ETF 研究
5. **机构持仓（`/institutional`）**：CFTC 官方周度 TFF 持仓、Smart Money 风格因子、36 条金融/AI 动态（原文正文 + 中文翻译 + 自动补译）
6. **全球流动性（`/liquidity`）**：美联储放水/收水四层判定、指标行展开历史曲线与 QQQ 叠加、美债收益率曲线、信贷周期与 CDS、美元/日元套息、跨境美元与财政期限调节
7. **CTA 动量（`/cta`）**：CTA 多空趋势判定、跨资产趋势温度、7 品种趋势分/突破/波动目标仓位/流向、权益 CTA × QQQ 四象限联动
8. **大宗商品（`/commodities`）**：通胀/避险/景气四维锚、跨资产归一化走势、金银比/金油比/铜金比/裂解价差、监控表
9. **美联储（`/fed`）**：降息/加息路径预判、ZQ=F 期货定价与短端曲线、双重使命（通胀/就业）明细
10. **美债回购（`/buybacks`）**：财政部 Buybacks 长端托底判定、累计买回 vs QQQ、期限桶统计、近期操作、美债基差套利利差对 QQQ 影响
11. **九紫离火（`/lihuo`）**：五行强弱趋势与雷达图、水命 × 离火运四维断卦、农历干支与择时、六大离火资产 K 线与相对强弱（命理研究模块）

### 工程与配置

- 零 npm 依赖，Node.js 22+ 直接运行（内置 `node:sqlite`）
- 三层缓存（内存 + SQLite + 上游）+ single-flight + stale-while-revalidate + 启动预热
- 全站设置面板：FRED / 财政部 / 百度翻译凭据与端口/主机/代理配置；分组保存、自动备份恢复、导出/导入 JSON、网页触发重启与失败回滚
- 多源容错：东财 / 腾讯 / 新浪 / Yahoo / FRED / CFTC / 财政部 / 多源 RSS 逐级兜底；上游失败返回旧数据并标 `stale: true`
- 全站公共 `nav.js` / `ui-kit.js`、统一页脚版本号、底部指标说明、跑马灯与移动端适配
- 需求文档、openspec 规范与 11 张 1440×900 真实截图（`docs/screenshots/`）

### 品牌

- 顶栏「落雨」Logo（`public/logo.png`）+ 金色圆点，全站 11 页统一

## 发布包

| 文件 | 内容 |
|---|---|
| `qqq-vix-monitor-1.2.0.tar.gz` | 完整源码（含 `data/seed/`、docs、openspec、screenshots） |
| `qqq-vix-monitor-1.2.0.zip` | 同上，Windows 方便解压 |
| `qqq-vix-monitor-1.2.0-full.tar.gz` | **含 DB/配置的脱敏完整包**（见下） |
| `qqq-vix-monitor-1.2.0-full.zip` | 同上，Windows 方便解压 |
| `SHASUMS256.txt` | 以上资产的 SHA-256 校验值 |

### 脱敏完整包内容

在完整源码基础上额外包含：

- `data/dashboard.db`：已执行 `PRAGMA wal_checkpoint(TRUNCATE)` 的 SQLite 主库（含全部模块缓存快照、日线、ETF 每日/预判快照等）
- `data/state-cache.json`、`data/kv/`、`data/vol/`、`data/raw-*.txt`
- `data/config-history/`：配置成功快照（**真实密钥已置空**，保留结构与运行参数）
- `.env`：保留 PORT / HOST / HTTPS_PROXY 运行项，**所有数据源与翻译密钥置空**；同时附 `.env.example`
- `data/seed/`：只读种子基线
- 不含 `*.db-wal`、`*.db-shm`、日志与调试截图

> 安全说明：GitHub Release 为公开资产。真实密钥不会出现在公开包中，首次启动后请在页面右上角「设置」补填密钥，或使用自己的 `.env`。含真实密钥的本机完整包仅保留在发布机本地，未上传。

## 快速开始

```bash
# 解压源码包或脱敏完整包后
node server.js
# 打开 http://localhost:8787/
```

要求 Node.js **22+**。脱敏完整包解压即可看到已有缓存数据；联网并补填密钥后自动更新。源码包首次启动会从 `data/seed/` 自动恢复基线。

## 校验

- `git tag v1.2.0` 指向发布提交
- Release 资产同时提供 tar.gz / zip 与 `SHASUMS256.txt`
- 脱敏完整包已做真实密钥全文件扫描（零命中）与解压启动 `/api/health` 冒烟
- `data/dashboard.db` 打包前已 `PRAGMA integrity_check` 通过

## 文档地图

- 协作契约：[`../AGENTS.md`](../AGENTS.md)
- 需求记录：[`./README.md`](./README.md)
- Release 1.1：[`./RELEASE-1.1.md`](./RELEASE-1.1.md)
- 变更提案与规范：[`../openspec/README.md`](../openspec/README.md)
