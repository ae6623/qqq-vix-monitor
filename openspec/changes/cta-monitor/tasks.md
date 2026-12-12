# CTA 动量监控 · 任务清单

## 阶段一：采集与派生

- [x] 新建 `lib/cta.js`：7 个品种 + QQQ + FRED HY OAS / DGS10 采集
- [x] 趋势分（MA20/60/120）、20/55 日突破、ATR20、年化波动、波动权重、5 日涨跌、距 MA60
- [x] summary：avgTrendScore / longs / shorts / neutrals / 突破计数 / regime + regimeNote
- [x] 缓存：mem + kv + inflight + TTL 30 分钟，失败回退 stale
- [x] Yahoo 走本机代理 + 3 次退避重试，非 JSON 显式报错

## 阶段二：接口与路由

- [x] `server.js` 引入 `getCta`，新增 `/api/cta`（支持 `?refresh=1`）
- [x] 响应体 JSON 字符串缓存（key 含 generatedAt/cached/stale/errors）
- [x] `/cta` 静态路由指向 `public/cta.html`
- [x] 启动 6s 预热 + 30 分钟定时强制刷新

## 阶段三：前端

- [x] `cta.html`：topbar / 4 tab 导航 / 趋势温度卡 / 6 列品种表 / 页脚
- [x] `cta.css`：趋势卡、统计格、表格列宽、bias/score/突破配色、手机断点
- [x] `cta.js`：趋势卡、ticker、表格、行展开、价格 + MA20/60/120 图表、QQQ 右轴、hover
- [x] 顶栏 QQQ 开关默认开，`localStorage.ctaOverlayQQQ` 持久化
- [x] 三页导航追加「CTA 动量」，`nav.js` 保留 sharecode

## 阶段四：验收

- [x] `/api/cta?refresh=1` errors=0，7 个品种，qqq 320 点
- [x] 数值手算核对：趋势分与均线位置一致；权重落在 0.2–1.5
- [x] 展开图含收盘 + 三条均线 + QQQ 累计线，图例/浮层正常
- [x] 区间切换、QQQ 开关关闭/恢复
- [x] 桌面与 390 宽无横向溢出；console error = 0
- [x] 导航 href 保留 `?sharecode=`

## 阶段五：文档

- [x] `docs/REQ-2026-12-12-CTA动量监控.md`
- [x] `docs/README.md` 登记
- [x] `openspec/specs/data-and-cache/spec.md` 登记 CTA TTL 与 Yahoo/FRED 约定
- [x] `openspec/specs/ui-layout/spec.md` 导航与 CTA 页规范
