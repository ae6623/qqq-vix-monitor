# tasks：收盘核对清单卡片信息增强

## 阶段一：服务端字段

- [x] `market.qqq` 增加 `maNext`、`maNextGapPct`（200 日滚动均线次日值）
- [x] `macro.dff / baa / dfii10` 增加 `obsDate`（FRED 序列最后一行日期）
- [x] FALLBACK 状态补齐 `maNext: null`、`obsDate: ''`
- [x] `curl /api/state?refresh=1` 验证新字段返回正确

## 阶段二：前端卡片

- [x] `lightRow()` 统一「徽章 + 大值 + 明细行」结构
- [x] 技术灯 1：跌破/站上 + 均线/明晚线点位与百分比
- [x] 技术灯 2：超限/合规 + 风控上限 + 高波动关闭杠杆
- [x] 宏观三灯：红灯/绿灯 + 63 日变化与阈值 + 观测日期
- [x] 标题 eyebrow 改为「五维信号灯 · SIGNAL LIGHTS」，计分「技术 X/2 · 宏观 Y/3」
- [x] 徽章配色（红=fail / 绿=ok）与灯泡状态一致

## 阶段三：验收

- [x] 桌面 1440×900：无横向溢出，5 卡片徽章 `[跌破,超限,红灯,绿灯,红灯]`
- [x] 手机 390×844：无横向溢出
- [x] 控制台零 error
- [x] 补齐 `docs/REQ-2026-12-11-收盘核对清单卡片增强.md`
